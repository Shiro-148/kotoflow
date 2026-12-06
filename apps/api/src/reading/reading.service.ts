import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma, ReadingArticle } from '@prisma/client';
import { getInternalApiKey } from '../auth/auth-secrets';
import { computeNextStreak, getLocalDateForDb } from '../common/date.util';
import { ApiException } from '../common/http-exception.filter';
import { PrismaService } from '../prisma/prisma.service';
import {
  AnalyzeReadingResponseDto,
  AnalyzeTextDto,
  CompleteArticleResponseDto,
  ListArticlesQueryDto,
  LogShadowingDto,
  LogShadowingResponseDto,
  ReadingAnalyzedToken,
  ReadingArticleDetailDto,
  ReadingArticleSummaryDto,
  ReadingContentFormat,
  ReadingJlptLevel,
  ReadingRubySegment,
  ReadingSentenceDto,
  ReadingShadowingMode,
  ReadingUserProgressDto,
  ShadowingStatsDto,
} from './dto/reading.dto';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LEVEL_RANK: Record<string, number> = {
  N5: 1,
  N4: 2,
  N3: 3,
  N2: 4,
  N1: 5,
};

const VALID_JLPT = new Set<string>(['N5', 'N4', 'N3', 'N2', 'N1']);
const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';
const ARTICLE_COMPLETE_XP_FIRST = 25;
const ARTICLE_COMPLETE_XP_REPEAT = 5;
const SHADOWING_MAX_XP_PER_SESSION = 30;
const SHADOWING_MIN_XP_PER_SESSION = 5;
const SHADOWING_DAILY_XP_CAP = 150;
const SHADOWING_MAX_DURATION_SECONDS = 1800;
const SHADOWING_MAX_SENTENCES_PER_SESSION = 200;
const NLP_TIMEOUT_MS = 15_000;
const GUEST_PREVIEW_ARTICLE_LIMIT = 24;
const GUEST_PREVIEW_SENTENCE_COUNT = 3;
const GUEST_PREVIEW_RAW_CHARS = 180;
const GUEST_PREVIEW_FALLBACK_TOKEN_LIMIT = 40;
const MAX_READING_LIST_PAGE = 100;
const MAX_READING_LIST_LIMIT = 100;

interface LazyHydrationResult {
  article: ReadingArticle;
  sentences: ReadingSentenceDto[];
  tokens: ReadingAnalyzedToken[];
}

function getTimezoneOffsetMs(timezone: string, refDate: Date): number {
  const tz = timezone || DEFAULT_TIMEZONE;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(refDate);

    const getPart = (type: string) =>
      Number(parts.find((p) => p.type === type)?.value ?? 0);
    const hour = getPart('hour');
    const localAsUtc = Date.UTC(
      getPart('year'),
      getPart('month') - 1,
      getPart('day'),
      hour === 24 ? 0 : hour,
      getPart('minute'),
      getPart('second'),
    );
    return localAsUtc - refDate.getTime();
  } catch {
    return 7 * 60 * 60 * 1000;
  }
}

function getStartOfLocalDayUtc(timezone: string, now: Date): Date {
  const localMidnightUtc = getLocalDateForDb(timezone, now);
  const offsetMs = getTimezoneOffsetMs(timezone, localMidnightUtc);
  return new Date(localMidnightUtc.getTime() - offsetMs);
}

interface FastApiRawToken {
  surface?: string;
  lemma?: string;
  reading?: string;
  pos?: string;
  jlpt_level?: string | null;
  dict_entry_id?: string | null;
  ruby_segments?: Array<{ text?: string; furigana?: string | null }>;
}

interface FastApiRawSentence {
  index?: number;
  text?: string;
  speaker?: string | null;
  meaning_vi?: string | null;
  start_ms?: number | null;
  end_ms?: number | null;
  tokens?: FastApiRawToken[];
}

interface FastApiAnalyzeResponse {
  target_level?: string;
  sentences?: FastApiRawSentence[];
  word_count?: number;
}

@Injectable()
export class ReadingService {
  private readonly logger = new Logger(ReadingService.name);
  private readonly hydrationLocks = new Map<
    string,
    Promise<LazyHydrationResult | null>
  >();

  constructor(private readonly prisma: PrismaService) {}

  private getAiNlpUrl(): string {
    return (process.env.AI_NLP_URL || 'http://localhost:8000').replace(
      /\/+$/,
      '',
    );
  }

  async listArticles(
    query: ListArticlesQueryDto,
    userId?: string,
  ): Promise<{
    items: ReadingArticleSummaryDto[];
    meta: {
      total: number;
      page?: number;
      limit?: number;
      isPreview?: boolean;
    };
  }> {
    const where: Prisma.ReadingArticleWhereInput = {
      isPublished: true,
      ...(query.level ? { jlptLevel: query.level } : {}),
      ...(query.topic ? { topic: query.topic.trim() } : {}),
      ...(query.format ? { contentFormat: query.format } : {}),
    };

    // Explicit select excludes heavy tokensJson, sentencesJson, and rawContent blobs
    const allArticles = await this.prisma.readingArticle.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }],
      select: {
        id: true,
        title: true,
        titleVi: true,
        jlptLevel: true,
        topic: true,
        contentFormat: true,
        audioUrl: true,
        wordCount: true,
        createdAt: true,
      },
    });

    allArticles.sort((a, b) => {
      const levelDiff =
        (LEVEL_RANK[this.normalizeJlptLevel(a.jlptLevel)] ?? 99) -
        (LEVEL_RANK[this.normalizeJlptLevel(b.jlptLevel)] ?? 99);
      if (levelDiff !== 0) return levelDiff;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });

    // Guests only receive a bounded preview pool (max 24 articles, no audioUrl)
    const accessibleArticles = userId
      ? allArticles
      : allArticles.slice(0, GUEST_PREVIEW_ARTICLE_LIMIT);

    const hasPagination =
      query.page !== undefined || query.limit !== undefined;
    const page = Math.min(MAX_READING_LIST_PAGE, Math.max(1, query.page ?? 1));
    const requestedLimit = Math.min(
      MAX_READING_LIST_LIMIT,
      Math.max(1, query.limit ?? GUEST_PREVIEW_ARTICLE_LIMIT),
    );
    const effectiveLimit = userId
      ? requestedLimit
      : Math.min(GUEST_PREVIEW_ARTICLE_LIMIT, requestedLimit);

    const articles = hasPagination
      ? accessibleArticles.slice((page - 1) * effectiveLimit, page * effectiveLimit)
      : accessibleArticles;

    const articleIds = articles.map((a) => a.id);
    const sentenceMetaMap = new Map<
      string,
      { sentenceCount: number; durationMs: number | null }
    >();
    const progressMap = new Map<string, ReadingUserProgressDto>();

    if (articleIds.length > 0) {
      const [sentenceMetaRows, progressRows] = await Promise.all([
        this.prisma.$queryRaw<
          Array<{
            id: string;
            sentence_count: number;
            duration_ms: number | null;
          }>
        >(Prisma.sql`
          SELECT
            ra.id::text AS id,
            CASE
              WHEN jsonb_typeof(ra.sentences_json) = 'array'
                THEN jsonb_array_length(ra.sentences_json)
              ELSE 0
            END::int AS sentence_count,
            CASE
              WHEN jsonb_typeof(ra.sentences_json) = 'array' THEN (
                SELECT MAX((elem->>'end_ms')::double precision)
                FROM jsonb_array_elements(ra.sentences_json) AS elem
                WHERE jsonb_typeof(elem->'end_ms') = 'number'
              )
              ELSE NULL
            END AS duration_ms
          FROM reading_articles ra
          WHERE ra.id = ANY(${articleIds}::uuid[])
        `),
        userId
          ? this.prisma.userReadingProgress.findMany({
              where: {
                userId,
                articleId: { in: articleIds },
              },
              select: {
                articleId: true,
                status: true,
                savedWordsCount: true,
                lastPositionMs: true,
                shadowingCount: true,
                completedAt: true,
              },
            })
          : Promise.resolve([]),
      ]);

      for (const row of sentenceMetaRows) {
        const rawDur = row.duration_ms;
        const durationMs =
          rawDur != null && Number.isFinite(Number(rawDur))
            ? Math.round(Number(rawDur))
            : null;
        sentenceMetaMap.set(row.id, {
          sentenceCount: Number(row.sentence_count) || 0,
          durationMs,
        });
      }

      for (const row of progressRows) {
        progressMap.set(row.articleId, this.serializeProgress(row));
      }
    }

    const mapped: ReadingArticleSummaryDto[] = articles.map((article) => {
      const meta = sentenceMetaMap.get(article.id);
      const progress = userId
        ? (progressMap.get(article.id) ?? {
            status: 'not_started' as const,
            savedWordsCount: 0,
            lastPositionMs: 0,
            shadowingCount: 0,
            completedAt: null,
          })
        : null;

      return {
        id: article.id,
        title: article.title,
        titleVi: article.titleVi,
        jlptLevel: this.normalizeJlptLevel(article.jlptLevel),
        topic: article.topic,
        contentFormat: this.normalizeContentFormat(article.contentFormat),
        audioUrl: userId ? article.audioUrl : null,
        wordCount: article.wordCount,
        sentenceCount: meta?.sentenceCount ?? 0,
        durationMs: userId ? (meta?.durationMs ?? null) : null,
        createdAt: article.createdAt.toISOString(),
        userProgress: progress,
      };
    });

    return {
      items: mapped,
      meta: {
        total: accessibleArticles.length,
        ...(hasPagination ? { page, limit: effectiveLimit } : {}),
        ...(!userId ? { isPreview: true } : {}),
      },
    };
  }

  async getArticle(
    articleId: string,
    userId?: string,
  ): Promise<ReadingArticleDetailDto> {
    if (!UUID_REGEX.test(articleId)) {
      throw new ApiException(
        'READING_NOT_FOUND',
        'ID bài đọc không hợp lệ',
        HttpStatus.NOT_FOUND,
      );
    }

    const [initialArticle, existingProgress] = await Promise.all([
      this.prisma.readingArticle.findUnique({
        where: { id: articleId },
      }),
      userId
        ? this.prisma.userReadingProgress.findUnique({
            where: { userId_articleId: { userId, articleId } },
            select: {
              status: true,
              savedWordsCount: true,
              lastPositionMs: true,
              shadowingCount: true,
              completedAt: true,
            },
          })
        : Promise.resolve(null),
    ]);

    let article = initialArticle;

    if (!article || !article.isPublished) {
      throw new ApiException(
        'READING_NOT_FOUND',
        'Không tìm thấy bài đọc',
        HttpStatus.NOT_FOUND,
      );
    }

    let sentences = this.parseSentencesJson(article.sentencesJson);
    let tokens = this.parseTokensJson(article.tokensJson);

    const needsLazyAnalysis =
      tokens.length === 0 ||
      sentences.length === 0 ||
      sentences.some((s) => !Array.isArray(s.tokens) || s.tokens.length === 0);

    // Never trigger SudachiPy NLP + DB hydration writes for unauthenticated requests
    if (userId && needsLazyAnalysis) {
      const hydrated = await this.tryLazyHydrateArticleDeduped(
        article,
        sentences,
      );
      if (hydrated) {
        article = hydrated.article;
        sentences = hydrated.sentences;
        tokens = hydrated.tokens;
      }
    }

    if (!userId) {
      const previewSentences = sentences.slice(0, GUEST_PREVIEW_SENTENCE_COUNT);
      const sentenceTokens = previewSentences.flatMap((s) =>
        Array.isArray(s.tokens) ? s.tokens : [],
      );
      const previewTokens =
        sentenceTokens.length > 0
          ? sentenceTokens
          : tokens.slice(0, GUEST_PREVIEW_FALLBACK_TOKEN_LIMIT);

      const previewSourceText =
        previewSentences.length > 0
          ? previewSentences.map((s) => s.text).join('\n')
          : article.rawContent;
      const previewRawContent =
        previewSourceText.length > GUEST_PREVIEW_RAW_CHARS
          ? `${previewSourceText.slice(0, GUEST_PREVIEW_RAW_CHARS).trimEnd()}…`
          : previewSourceText;

      return {
        id: article.id,
        title: article.title,
        titleVi: article.titleVi,
        jlptLevel: this.normalizeJlptLevel(article.jlptLevel),
        topic: article.topic,
        contentFormat: this.normalizeContentFormat(article.contentFormat),
        rawContent: previewRawContent,
        tokensJson: previewTokens,
        sentencesJson: previewSentences,
        audioUrl: null,
        wordCount: article.wordCount,
        durationMs: null,
        createdAt: article.createdAt.toISOString(),
        userProgress: null,
        isPreview: true,
      };
    }

    const userProgress: ReadingUserProgressDto = existingProgress
      ? this.serializeProgress(existingProgress)
      : {
          status: 'not_started',
          savedWordsCount: 0,
          lastPositionMs: 0,
          shadowingCount: 0,
          completedAt: null,
        };

    return {
      id: article.id,
      title: article.title,
      titleVi: article.titleVi,
      jlptLevel: this.normalizeJlptLevel(article.jlptLevel),
      topic: article.topic,
      contentFormat: this.normalizeContentFormat(article.contentFormat),
      rawContent: article.rawContent,
      tokensJson: tokens,
      sentencesJson: sentences,
      audioUrl: article.audioUrl,
      wordCount: article.wordCount,
      durationMs: this.computeDurationMs(sentences),
      createdAt: article.createdAt.toISOString(),
      userProgress,
      isPreview: false,
    };
  }

  async analyzeText(dto: AnalyzeTextDto): Promise<AnalyzeReadingResponseDto> {
    const text = dto.text.trim();
    if (!text) {
      throw new ApiException(
        'VALIDATION_ERROR',
        'Nội dung văn bản không được để trống',
        HttpStatus.BAD_REQUEST,
      );
    }
    const targetLevel: ReadingJlptLevel = dto.targetLevel ?? 'N5';

    const rawResult = await this.callFastApiAnalyze(text, targetLevel);
    const sentences = await this.enrichSentences(rawResult.sentences ?? []);
    const wordCount =
      typeof rawResult.word_count === 'number' && rawResult.word_count > 0
        ? rawResult.word_count
        : this.countWords(sentences);

    return {
      targetLevel,
      sentences,
      wordCount,
    };
  }

  async completeArticle(
    articleId: string,
    userId: string,
  ): Promise<CompleteArticleResponseDto> {
    if (!UUID_REGEX.test(articleId)) {
      throw new ApiException(
        'READING_NOT_FOUND',
        'ID bài đọc không hợp lệ',
        HttpStatus.NOT_FOUND,
      );
    }

    const article = await this.prisma.readingArticle.findUnique({
      where: { id: articleId },
      select: { id: true, isPublished: true },
    });

    if (!article || !article.isPublished) {
      throw new ApiException(
        'READING_NOT_FOUND',
        'Không tìm thấy bài đọc',
        HttpStatus.NOT_FOUND,
      );
    }

    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      // Ensure row exists and acquire row-level lock to prevent concurrent first-completion races
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO user_reading_progress (user_id, article_id, status)
        VALUES (${userId}::uuid, ${articleId}::uuid, 'started')
        ON CONFLICT (user_id, article_id) DO NOTHING
      `);

      const lockedRows = await tx.$queryRaw<
        Array<{ status: string; completed_at: Date | null }>
      >(Prisma.sql`
        SELECT status, completed_at
        FROM user_reading_progress
        WHERE user_id = ${userId}::uuid AND article_id = ${articleId}::uuid
        FOR UPDATE
      `);

      const existingProgress = lockedRows[0] ?? null;
      const alreadyCompleted = existingProgress?.status === 'completed';

      const updatedProgress = await tx.userReadingProgress.update({
        where: { userId_articleId: { userId, articleId } },
        data: {
          status: 'completed',
          completedAt: existingProgress?.completed_at ?? now,
        },
      });

      const profile =
        (await tx.userProfile.findUnique({ where: { userId } })) ??
        (await tx.userProfile.create({
          data: {
            userId,
            displayName: 'Người học KotoFlow',
            timezone: DEFAULT_TIMEZONE,
          },
        }));

      const todayDate = getLocalDateForDb(profile.timezone, now);
      let xpEarned = ARTICLE_COMPLETE_XP_FIRST;
      if (alreadyCompleted) {
        const startOfTodayUtc = getStartOfLocalDayUtc(profile.timezone, now);
        const alreadyRewardedToday = await tx.xpTransaction.findFirst({
          where: {
            userId,
            sourceType: 'reading',
            sourceId: articleId,
            createdAt: { gte: startOfTodayUtc },
          },
          select: { id: true },
        });
        xpEarned = alreadyRewardedToday ? 0 : ARTICLE_COMPLETE_XP_REPEAT;
      }

      let totalXp = profile.totalXp;
      let streakUpdated = false;
      let currentStreak = profile.currentStreak;
      let longestStreak = profile.longestStreak;

      if (xpEarned > 0) {
        const streak = computeNextStreak({
          lastStudyDate: profile.lastStudyDate,
          currentStreak: profile.currentStreak,
          longestStreak: profile.longestStreak,
          streakFreezeCount: profile.streakFreezeCount,
          todayDate,
        });

        const updatedProfile = await tx.userProfile.update({
          where: { userId },
          data: {
            totalXp: { increment: xpEarned },
            currentStreak: streak.currentStreak,
            longestStreak: streak.longestStreak,
            streakFreezeCount: streak.streakFreezeCount,
            lastStudyDate: streak.lastStudyDate,
          },
        });

        await tx.dailyActivityLog.upsert({
          where: {
            userId_activityDate: { userId, activityDate: todayDate },
          },
          update: {
            articlesRead: alreadyCompleted ? undefined : { increment: 1 },
            xpEarned: { increment: xpEarned },
          },
          create: {
            userId,
            activityDate: todayDate,
            articlesRead: alreadyCompleted ? 0 : 1,
            xpEarned,
          },
        });

        await tx.xpTransaction.create({
          data: {
            userId,
            sourceType: 'reading',
            sourceId: articleId,
            xpAmount: xpEarned,
          },
        });

        totalXp = updatedProfile.totalXp;
        streakUpdated = streak.streakUpdated;
        currentStreak = streak.currentStreak;
        longestStreak = streak.longestStreak;
      }

      if (!alreadyCompleted) {
        await this.incrementDailyQuests(tx, userId, 'reading', 1, todayDate);
      }

      return {
        articleId,
        status: 'completed' as const,
        alreadyCompleted,
        completedAt: (updatedProgress.completedAt ?? now).toISOString(),
        userProgress: this.serializeProgress(updatedProgress),
        gamification: {
          xpEarned,
          totalXp,
          streakUpdated,
          currentStreak,
          longestStreak,
        },
      };
    });
  }

  async logShadowing(
    articleId: string,
    userId: string,
    dto: LogShadowingDto,
  ): Promise<LogShadowingResponseDto> {
    if (!UUID_REGEX.test(articleId)) {
      throw new ApiException(
        'READING_NOT_FOUND',
        'ID bài đọc không hợp lệ',
        HttpStatus.NOT_FOUND,
      );
    }

    const article = await this.prisma.readingArticle.findUnique({
      where: { id: articleId },
      select: { id: true, isPublished: true },
    });

    if (!article || !article.isPublished) {
      throw new ApiException(
        'READING_NOT_FOUND',
        'Không tìm thấy bài đọc',
        HttpStatus.NOT_FOUND,
      );
    }

    const now = new Date();
    const playbackRate = dto.playbackRate ?? 1.0;
    const transcriptMatchAvg =
      typeof dto.transcriptMatchAvg === 'number'
        ? Math.round(dto.transcriptMatchAvg * 1000) / 1000
        : null;

    // Cap per-log practice duration & sentences to realistic bounds
    const durationSeconds = Math.min(
      SHADOWING_MAX_DURATION_SECONDS,
      Math.max(1, dto.durationSeconds),
    );
    const sentencesPracticed = Math.min(
      SHADOWING_MAX_SENTENCES_PER_SESSION,
      Math.max(0, dto.sentencesPracticed),
    );

    // Award XP proportional to practice duration & sentences, capped at 30 XP/session
    const rawXp =
      Math.round(durationSeconds / 12) + sentencesPracticed * 2;
    const sessionXp = Math.min(
      SHADOWING_MAX_XP_PER_SESSION,
      Math.max(SHADOWING_MIN_XP_PER_SESSION, rawXp),
    );

    return this.prisma.$transaction(async (tx) => {
      // Ensure profile exists and lock user_profiles row so daily XP cap is race-free
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO user_profiles (user_id, display_name, timezone)
        VALUES (${userId}::uuid, 'Người học KotoFlow', ${DEFAULT_TIMEZONE})
        ON CONFLICT (user_id) DO NOTHING
      `);

      await tx.$queryRaw(Prisma.sql`
        SELECT user_id
        FROM user_profiles
        WHERE user_id = ${userId}::uuid
        FOR UPDATE
      `);

      const profile = await tx.userProfile.findUniqueOrThrow({
        where: { userId },
      });

      const createdLog = await tx.shadowingLog.create({
        data: {
          userId,
          articleId,
          mode: dto.mode,
          playbackRate,
          sentencesPracticed,
          durationSeconds,
          transcriptMatchAvg,
          practicedAt: now,
        },
      });

      const existingProgress = await tx.userReadingProgress.findUnique({
        where: { userId_articleId: { userId, articleId } },
      });

      const updatedProgress = await tx.userReadingProgress.upsert({
        where: { userId_articleId: { userId, articleId } },
        update: {
          shadowingCount: { increment: 1 },
          ...(typeof dto.lastPositionMs === 'number'
            ? { lastPositionMs: dto.lastPositionMs }
            : {}),
        },
        create: {
          userId,
          articleId,
          status: existingProgress?.status ?? 'started',
          shadowingCount: 1,
          lastPositionMs: dto.lastPositionMs ?? 0,
        },
      });

      const todayDate = getLocalDateForDb(profile.timezone, now);
      const startOfTodayUtc = getStartOfLocalDayUtc(profile.timezone, now);

      const todayShadowingXpAgg = await tx.xpTransaction.aggregate({
        where: {
          userId,
          sourceType: 'shadowing',
          createdAt: { gte: startOfTodayUtc },
        },
        _sum: { xpAmount: true },
      });

      const shadowingXpToday = todayShadowingXpAgg._sum.xpAmount ?? 0;
      const remainingDailyXp = Math.max(
        0,
        SHADOWING_DAILY_XP_CAP - shadowingXpToday,
      );
      const xpEarned = Math.min(sessionXp, remainingDailyXp);

      const streak = computeNextStreak({
        lastStudyDate: profile.lastStudyDate,
        currentStreak: profile.currentStreak,
        longestStreak: profile.longestStreak,
        streakFreezeCount: profile.streakFreezeCount,
        todayDate,
      });

      const updatedProfile = await tx.userProfile.update({
        where: { userId },
        data: {
          ...(xpEarned > 0 ? { totalXp: { increment: xpEarned } } : {}),
          currentStreak: streak.currentStreak,
          longestStreak: streak.longestStreak,
          streakFreezeCount: streak.streakFreezeCount,
          lastStudyDate: streak.lastStudyDate,
        },
      });

      await tx.dailyActivityLog.upsert({
        where: {
          userId_activityDate: { userId, activityDate: todayDate },
        },
        update: {
          shadowingSeconds: { increment: durationSeconds },
          studySeconds: { increment: durationSeconds },
          ...(xpEarned > 0 ? { xpEarned: { increment: xpEarned } } : {}),
        },
        create: {
          userId,
          activityDate: todayDate,
          shadowingSeconds: durationSeconds,
          studySeconds: durationSeconds,
          xpEarned,
        },
      });

      if (xpEarned > 0) {
        await tx.xpTransaction.create({
          data: {
            userId,
            sourceType: 'shadowing',
            sourceId: createdLog.id.toString(),
            xpAmount: xpEarned,
          },
        });
      }

      // daily_shadowing_180 tracks seconds practiced (targetCount = 180s = 3 mins)
      await this.incrementDailyQuests(
        tx,
        userId,
        'shadowing',
        durationSeconds,
        todayDate,
      );

      return {
        log: {
          id: createdLog.id.toString(),
          articleId: createdLog.articleId,
          mode: createdLog.mode as ReadingShadowingMode,
          playbackRate: createdLog.playbackRate,
          sentencesPracticed: createdLog.sentencesPracticed,
          durationSeconds: createdLog.durationSeconds,
          transcriptMatchAvg: createdLog.transcriptMatchAvg,
          practicedAt: createdLog.practicedAt.toISOString(),
        },
        userProgress: this.serializeProgress(updatedProgress),
        gamification: {
          xpEarned,
          totalXp: updatedProfile.totalXp,
          streakUpdated: streak.streakUpdated,
          currentStreak: streak.currentStreak,
          longestStreak: streak.longestStreak,
        },
      };
    });
  }

  async getShadowingStats(userId: string): Promise<ShadowingStatsDto> {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [overallAgg, weeklyAgg, levelRows, recentRows] = await Promise.all([
      this.prisma.shadowingLog.aggregate({
        where: { userId },
        _count: { _all: true },
        _sum: {
          durationSeconds: true,
          sentencesPracticed: true,
        },
        _avg: {
          transcriptMatchAvg: true,
        },
      }),
      this.prisma.shadowingLog.aggregate({
        where: {
          userId,
          practicedAt: { gte: sevenDaysAgo },
        },
        _count: { _all: true },
        _sum: {
          durationSeconds: true,
        },
      }),
      this.prisma.$queryRaw<
        Array<{
          jlpt_level: string;
          sessions: number;
          duration_seconds: number;
        }>
      >(Prisma.sql`
        SELECT
          ra.jlpt_level AS jlpt_level,
          COUNT(*)::int AS sessions,
          COALESCE(SUM(sl.duration_seconds), 0)::int AS duration_seconds
        FROM shadowing_logs sl
        INNER JOIN reading_articles ra ON ra.id = sl.article_id
        WHERE sl.user_id = ${userId}::uuid
        GROUP BY ra.jlpt_level
      `),
      this.prisma.shadowingLog.findMany({
        where: { userId },
        orderBy: { practicedAt: 'desc' },
        take: 10,
        include: {
          article: {
            select: {
              id: true,
              title: true,
              titleVi: true,
              jlptLevel: true,
              contentFormat: true,
            },
          },
        },
      }),
    ]);

    const byLevel: ShadowingStatsDto['byLevel'] = {
      N5: { sessions: 0, durationSeconds: 0 },
      N4: { sessions: 0, durationSeconds: 0 },
      N3: { sessions: 0, durationSeconds: 0 },
      N2: { sessions: 0, durationSeconds: 0 },
    };

    for (const row of levelRows) {
      const lvl = this.normalizeJlptLevel(row.jlpt_level);
      byLevel[lvl].sessions += Number(row.sessions) || 0;
      byLevel[lvl].durationSeconds += Number(row.duration_seconds) || 0;
    }

    const recentLogs = recentRows.map((log) => ({
      id: log.id.toString(),
      articleId: log.articleId,
      mode: log.mode as ReadingShadowingMode,
      playbackRate: log.playbackRate,
      sentencesPracticed: log.sentencesPracticed,
      durationSeconds: log.durationSeconds,
      transcriptMatchAvg: log.transcriptMatchAvg,
      practicedAt: log.practicedAt.toISOString(),
      article: {
        id: log.article.id,
        title: log.article.title,
        titleVi: log.article.titleVi,
        jlptLevel: this.normalizeJlptLevel(log.article.jlptLevel),
        contentFormat: this.normalizeContentFormat(log.article.contentFormat),
      },
    }));

    const avgMatch = overallAgg._avg.transcriptMatchAvg;

    return {
      totalSessions: overallAgg._count._all,
      totalDurationSeconds: overallAgg._sum.durationSeconds ?? 0,
      totalSentencesPracticed: overallAgg._sum.sentencesPracticed ?? 0,
      avgTranscriptMatch:
        typeof avgMatch === 'number' ? Math.round(avgMatch * 1000) / 1000 : null,
      weeklyDurationSeconds: weeklyAgg._sum.durationSeconds ?? 0,
      weeklySessions: weeklyAgg._count._all,
      byLevel,
      recentLogs,
    };
  }

  private tryLazyHydrateArticleDeduped(
    article: {
      id: string;
      jlptLevel: string;
      rawContent: string;
      wordCount: number;
    },
    existingSentences: ReadingSentenceDto[],
  ): Promise<LazyHydrationResult | null> {
    const inFlight = this.hydrationLocks.get(article.id);
    if (inFlight) {
      return inFlight;
    }

    const promise = this.tryLazyHydrateArticle(
      article,
      existingSentences,
    ).finally(() => {
      this.hydrationLocks.delete(article.id);
    });
    this.hydrationLocks.set(article.id, promise);
    return promise;
  }

  private async tryLazyHydrateArticle(
    article: {
      id: string;
      jlptLevel: string;
      rawContent: string;
      wordCount: number;
    },
    existingSentences: ReadingSentenceDto[],
  ): Promise<LazyHydrationResult | null> {
    const targetLevel = this.normalizeJlptLevel(article.jlptLevel);

    try {
      let analyzedSentences: ReadingSentenceDto[] = [];

      if (existingSentences.length > 0) {
        const joinedText = existingSentences.map((s) => s.text).join('\n');
        const batchRes = await this.callFastApiAnalyze(
          joinedText,
          targetLevel,
          true,
        );
        const batchRaw = batchRes.sentences ?? [];

        if (batchRaw.length === existingSentences.length) {
          const enrichedBatch = await this.enrichSentences(batchRaw);
          analyzedSentences = existingSentences.map((orig, idx) => ({
            index: idx,
            text: orig.text,
            meaning_vi: orig.meaning_vi ?? enrichedBatch[idx].meaning_vi ?? null,
            speaker: orig.speaker ?? enrichedBatch[idx].speaker ?? null,
            start_ms: orig.start_ms,
            end_ms: orig.end_ms,
            tokens: enrichedBatch[idx].tokens,
          }));
        } else {
          // Analyze each sentence individually so we never lose meaning_vi / timestamps
          const perSentence: FastApiRawSentence[] = [];
          for (let idx = 0; idx < existingSentences.length; idx += 1) {
            const orig = existingSentences[idx];
            const res = await this.callFastApiAnalyze(
              orig.text,
              targetLevel,
              true,
            );
            const combinedTokens = (res.sentences ?? []).flatMap(
              (s) => s.tokens ?? [],
            );
            perSentence.push({
              index: idx,
              text: orig.text,
              meaning_vi: orig.meaning_vi,
              speaker: orig.speaker ?? res.sentences?.[0]?.speaker ?? null,
              start_ms: orig.start_ms,
              end_ms: orig.end_ms,
              tokens: combinedTokens,
            });
          }
          analyzedSentences = await this.enrichSentences(perSentence);
        }
      } else {
        const res = await this.callFastApiAnalyze(
          article.rawContent,
          targetLevel,
          true,
        );
        analyzedSentences = await this.enrichSentences(res.sentences ?? []);
      }

      if (analyzedSentences.length === 0) {
        return null;
      }

      const flattenedTokens = analyzedSentences.flatMap((s) => s.tokens);
      const wordCount = this.countWords(analyzedSentences);

      const updatedArticle = await this.prisma.readingArticle.update({
        where: { id: article.id },
        data: {
          tokensJson: flattenedTokens as unknown as Prisma.InputJsonValue,
          sentencesJson: analyzedSentences as unknown as Prisma.InputJsonValue,
          wordCount: wordCount > 0 ? wordCount : article.wordCount,
        },
      });

      return {
        article: updatedArticle,
        sentences: analyzedSentences,
        tokens: flattenedTokens,
      };
    } catch (err) {
      this.logger.warn(
        `Lazy NLP analysis skipped for article ${article.id}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return null;
    }
  }

  private async callFastApiAnalyze(
    text: string,
    targetLevel: ReadingJlptLevel,
    silent = false,
  ): Promise<FastApiAnalyzeResponse> {
    const url = `${this.getAiNlpUrl()}/internal/nlp/analyze`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-API-Key': getInternalApiKey(),
        },
        body: JSON.stringify({
          text,
          target_level: targetLevel,
        }),
        signal: AbortSignal.timeout(NLP_TIMEOUT_MS),
      });

      if (!response.ok) {
        const bodyText = await response.text().catch(() => '');
        throw new Error(`FastAPI HTTP ${response.status}: ${bodyText}`);
      }

      return (await response.json()) as FastApiAnalyzeResponse;
    } catch (err) {
      if (silent) {
        throw err;
      }
      this.logger.error(
        `FastAPI NLP analyze failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      throw new ApiException(
        'NLP_SERVICE_UNAVAILABLE',
        'Dịch vụ phân tích tiếng Nhật (NLP) tạm thời gián đoạn. Vui lòng thử lại sau.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  async enrichSentences(
    rawSentences: FastApiRawSentence[],
  ): Promise<ReadingSentenceDto[]> {
    const candidateTerms = new Set<string>();
    for (const sentence of rawSentences) {
      for (const token of sentence.tokens ?? []) {
        if (token.pos === 'punctuation') continue;
        if (token.lemma?.trim()) candidateTerms.add(token.lemma.trim());
        if (token.surface?.trim()) candidateTerms.add(token.surface.trim());
        if (token.reading?.trim()) candidateTerms.add(token.reading.trim());
      }
    }

    const terms = Array.from(candidateTerms);
    const byLemma = new Map<
      string,
      { id: string; jlptLevel: string | null }
    >();
    const byReading = new Map<
      string,
      { id: string; jlptLevel: string | null }
    >();

    if (terms.length > 0) {
      const dictRows = await this.prisma.dictEntry.findMany({
        where: {
          OR: [{ lemma: { in: terms } }, { reading: { in: terms } }],
        },
        select: {
          id: true,
          lemma: true,
          reading: true,
          jlptLevel: true,
          frequencyRank: true,
        },
        orderBy: [{ frequencyRank: 'asc' }],
      });

      for (const row of dictRows) {
        if (!byLemma.has(row.lemma)) {
          byLemma.set(row.lemma, { id: row.id, jlptLevel: row.jlptLevel });
        }
        if (row.reading && !byReading.has(row.reading)) {
          byReading.set(row.reading, { id: row.id, jlptLevel: row.jlptLevel });
        }
      }
    }

    return rawSentences.map((s, idx) => {
      const tokens: ReadingAnalyzedToken[] = (s.tokens ?? []).map((t) => {
        const surface = String(t.surface ?? '');
        const lemma = String(t.lemma ?? surface);
        const reading = String(t.reading ?? surface);
        const pos = String(t.pos ?? 'other');

        const dictMatch =
          pos !== 'punctuation'
            ? (byLemma.get(lemma) ??
              byLemma.get(surface) ??
              byReading.get(reading) ??
              null)
            : null;

        const rawJlpt = dictMatch?.jlptLevel ?? t.jlpt_level ?? null;
        const jlpt_level =
          rawJlpt && VALID_JLPT.has(rawJlpt)
            ? (rawJlpt as ReadingJlptLevel | 'N1')
            : null;

        const ruby_segments: ReadingRubySegment[] =
          Array.isArray(t.ruby_segments) && t.ruby_segments.length > 0
            ? t.ruby_segments.map((seg) => ({
                text: String(seg.text ?? ''),
                furigana:
                  typeof seg.furigana === 'string' && seg.furigana.length > 0
                    ? seg.furigana
                    : null,
              }))
            : [{ text: surface, furigana: null }];

        return {
          surface,
          lemma,
          reading,
          pos,
          jlpt_level,
          dict_entry_id: dictMatch?.id ?? t.dict_entry_id ?? null,
          ruby_segments,
        };
      });

      return {
        index: typeof s.index === 'number' ? s.index : idx,
        text: String(s.text ?? ''),
        meaning_vi: typeof s.meaning_vi === 'string' ? s.meaning_vi : null,
        speaker: typeof s.speaker === 'string' ? s.speaker : null,
        start_ms: typeof s.start_ms === 'number' ? s.start_ms : null,
        end_ms: typeof s.end_ms === 'number' ? s.end_ms : null,
        tokens,
      };
    });
  }

  private async incrementDailyQuests(
    tx: Prisma.TransactionClient,
    userId: string,
    metricType: string,
    delta: number,
    todayDate: Date,
  ) {
    if (delta <= 0) return;

    const quests = await tx.questDefinition.findMany({
      where: { metricType, isActive: true },
    });

    for (const quest of quests) {
      const existing = await tx.userDailyQuest.findUnique({
        where: {
          userId_questId_questDate: {
            userId,
            questId: quest.id,
            questDate: todayDate,
          },
        },
      });

      if (existing) {
        const nextProgress = existing.progressCount + delta;
        await tx.userDailyQuest.update({
          where: { id: existing.id },
          data: {
            progressCount: nextProgress,
            isCompleted:
              existing.isCompleted || nextProgress >= quest.targetCount,
          },
        });
      } else {
        await tx.userDailyQuest.create({
          data: {
            userId,
            questId: quest.id,
            questDate: todayDate,
            progressCount: delta,
            isCompleted: delta >= quest.targetCount,
          },
        });
      }
    }
  }

  private serializeProgress(row: {
    status: string;
    savedWordsCount: number;
    lastPositionMs: number;
    shadowingCount: number;
    completedAt: Date | null;
  }): ReadingUserProgressDto {
    const status =
      row.status === 'completed'
        ? 'completed'
        : row.status === 'started'
          ? 'started'
          : 'not_started';
    return {
      status,
      savedWordsCount: row.savedWordsCount,
      lastPositionMs: row.lastPositionMs,
      shadowingCount: row.shadowingCount,
      completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    };
  }

  private parseSentencesJson(raw: unknown): ReadingSentenceDto[] {
    if (!Array.isArray(raw)) return [];
    return raw.map((item, idx) => {
      const obj = (item ?? {}) as Record<string, unknown>;
      return {
        index: typeof obj.index === 'number' ? obj.index : idx,
        text: typeof obj.text === 'string' ? obj.text : '',
        meaning_vi:
          typeof obj.meaning_vi === 'string' ? obj.meaning_vi : null,
        speaker: typeof obj.speaker === 'string' ? obj.speaker : null,
        start_ms: typeof obj.start_ms === 'number' ? obj.start_ms : null,
        end_ms: typeof obj.end_ms === 'number' ? obj.end_ms : null,
        tokens: this.parseTokensJson(obj.tokens),
      };
    });
  }

  private parseTokensJson(raw: unknown): ReadingAnalyzedToken[] {
    if (!Array.isArray(raw)) return [];
    return raw.map((item) => {
      const obj = (item ?? {}) as Record<string, unknown>;
      const surface = typeof obj.surface === 'string' ? obj.surface : '';
      const rawSegments = Array.isArray(obj.ruby_segments)
        ? obj.ruby_segments
        : [];
      const ruby_segments: ReadingRubySegment[] =
        rawSegments.length > 0
          ? rawSegments.map((seg) => {
              const s = (seg ?? {}) as Record<string, unknown>;
              return {
                text: typeof s.text === 'string' ? s.text : '',
                furigana:
                  typeof s.furigana === 'string' && s.furigana.length > 0
                    ? s.furigana
                    : null,
              };
            })
          : [{ text: surface, furigana: null }];

      const rawJlpt =
        typeof obj.jlpt_level === 'string' ? obj.jlpt_level : null;
      return {
        surface,
        lemma: typeof obj.lemma === 'string' ? obj.lemma : surface,
        reading: typeof obj.reading === 'string' ? obj.reading : surface,
        pos: typeof obj.pos === 'string' ? obj.pos : 'other',
        jlpt_level:
          rawJlpt && VALID_JLPT.has(rawJlpt)
            ? (rawJlpt as ReadingJlptLevel | 'N1')
            : null,
        dict_entry_id:
          typeof obj.dict_entry_id === 'string' ? obj.dict_entry_id : null,
        ruby_segments,
      };
    });
  }

  private computeDurationMs(sentences: ReadingSentenceDto[]): number | null {
    let maxEnd: number | null = null;
    for (const s of sentences) {
      if (typeof s.end_ms === 'number' && (maxEnd === null || s.end_ms > maxEnd)) {
        maxEnd = s.end_ms;
      }
    }
    return maxEnd;
  }

  private countWords(sentences: ReadingSentenceDto[]): number {
    let count = 0;
    for (const s of sentences) {
      for (const t of s.tokens) {
        if (t.pos !== 'punctuation' && t.surface.trim().length > 0) {
          count += 1;
        }
      }
    }
    return count;
  }

  private normalizeJlptLevel(level: string): ReadingJlptLevel {
    if (level === 'N5' || level === 'N4' || level === 'N3' || level === 'N2') {
      return level;
    }
    return 'N5';
  }

  private normalizeContentFormat(format: string): ReadingContentFormat {
    return format === 'dialogue' ? 'dialogue' : 'article';
  }
}
