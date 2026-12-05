import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, SrsCard, SrsDeck } from '@prisma/client';
import type { SrsCardState } from '@kotoflow/shared-types';
import { computeNextStreak, getDateStringInTimezone, getLocalDateForDb } from '../common/date.util';
import { ApiException } from '../common/http-exception.filter';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateCardDto,
  CreateDeckDto,
  GetDueCardsQueryDto,
  ListCardsQueryDto,
  ReviewCardDto,
  UpdateCardDto,
} from './dto/srs.dto';
import {
  DEFAULT_REQUEST_RETENTION,
  FsrsEngine,
  IntervalPreviewMap,
  clampRequestRetention,
} from './fsrs.engine';
import { SrsRedisService } from './srs-redis.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_DUE_LIMIT = 30;
const DEFAULT_DAILY_NEW_CARDS = 15;
const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';
const MAX_SINGLE_CARD_STUDY_SECONDS = 300;

export interface SerializedSrsCard {
  id: string;
  deckId: string;
  sourceType: string;
  sourceRefId: string | null;
  frontText: string;
  reading: string | null;
  meaningVi: string;
  contextSentence: string | null;
  audioUrl: string | null;
  tags: string[];
  state: SrsCardState;
  due: string;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  lastReview: string | null;
  isLeech: boolean;
  isSuspended: boolean;
  createdAt: string;
  intervalPreviews?: IntervalPreviewMap;
}

export interface ReviewResponsePayload {
  cardId: string;
  stateAfter: SrsCardState;
  nextDue: string;
  scheduledDays: number;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  isLeech: boolean;
  gamification: {
    xpEarned: number;
    streakUpdated: boolean;
    currentStreak: number;
    totalXp: number;
  };
}

function isValidUuid(id: string): boolean {
  return UUID_REGEX.test(id);
}

export function normalizeCardTags(raw?: string[]): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const cleaned = String(item ?? '').trim().slice(0, 60);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= 20) break;
  }
  return out;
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

    const getPart = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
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

function getStartOfLocalDayUtc(timezone: string, now: Date, dayOffset = 0): Date {
  const localMidnightUtc = getLocalDateForDb(timezone, now);
  const targetLocalMidnightUtc = new Date(
    localMidnightUtc.getTime() + dayOffset * 24 * 60 * 60 * 1000,
  );
  const offsetMs = getTimezoneOffsetMs(timezone, targetLocalMidnightUtc);
  return new Date(targetLocalMidnightUtc.getTime() - offsetMs);
}

function formatForecastLabelVi(dateStr: string, dayOffset: number): string {
  if (dayOffset === 0) return 'Hôm nay';
  if (dayOffset === 1) return 'Ngày mai';
  const [, month, day] = dateStr.split('-');
  return `${day}/${month}`;
}

function serializeCard(
  card: SrsCard,
  intervalPreviews?: IntervalPreviewMap,
): SerializedSrsCard {
  return {
    id: card.id,
    deckId: card.deckId,
    sourceType: card.sourceType,
    sourceRefId: card.sourceRefId,
    frontText: card.frontText,
    reading: card.reading,
    meaningVi: card.meaningVi,
    contextSentence: card.contextSentence,
    audioUrl: card.audioUrl,
    tags: card.tags ?? [],
    state: card.state as SrsCardState,
    due: card.due.toISOString(),
    stability: Number(card.stability.toFixed(4)),
    difficulty: Number(card.difficulty.toFixed(4)),
    elapsedDays: card.elapsedDays,
    scheduledDays: card.scheduledDays,
    reps: card.reps,
    lapses: card.lapses,
    lastReview: card.lastReview ? card.lastReview.toISOString() : null,
    isLeech: card.isLeech,
    isSuspended: card.isSuspended,
    createdAt: card.createdAt.toISOString(),
    ...(intervalPreviews ? { intervalPreviews } : {}),
  };
}

@Injectable()
export class SrsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly fsrsEngine: FsrsEngine,
    private readonly redis: SrsRedisService,
  ) {}

  async ensureDefaultDeck(userId: string) {
    const existingDefault = await this.prisma.srsDeck.findFirst({
      where: { userId, isDefault: true },
      orderBy: { createdAt: 'asc' },
    });
    if (existingDefault) return existingDefault;

    const firstDeck = await this.prisma.srsDeck.findFirst({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    if (firstDeck) return firstDeck;

    return this.prisma.srsDeck.create({
      data: {
        userId,
        name: 'Bộ thẻ chính JLPT N5–N2',
        isDefault: true,
        requestRetention: DEFAULT_REQUEST_RETENTION,
      },
    });
  }

  async findOrCreateExamNotesDeck(
    userId: string,
    exam: { id: string; title: string; slug?: string | null },
    customName?: string,
  ): Promise<{ deck: SrsDeck; created: boolean }> {
    const trimmedCustom = customName?.trim()
      ? customName.trim().slice(0, 120)
      : null;

    const existing = await this.prisma.srsDeck.findFirst({
      where: {
        userId,
        sourceType: 'exam_notes',
        sourceRefId: exam.id,
      },
      orderBy: { createdAt: 'asc' },
    });

    if (existing) {
      if (trimmedCustom && trimmedCustom !== existing.name) {
        const updated = await this.prisma.srsDeck.update({
          where: { id: existing.id },
          data: { name: trimmedCustom },
        });
        return { deck: updated, created: false };
      }
      return { deck: existing, created: false };
    }

    // Ensure the user has a primary default deck before creating a secondary exam deck
    await this.ensureDefaultDeck(userId);

    const defaultName = `Sổ từ: ${exam.title}`.slice(0, 120);
    const deck = await this.prisma.srsDeck.create({
      data: {
        userId,
        name: trimmedCustom || defaultName,
        isDefault: false,
        requestRetention: DEFAULT_REQUEST_RETENTION,
        sourceType: 'exam_notes',
        sourceRefId: exam.id,
      },
    });

    return { deck, created: true };
  }

  async findExamNotesDeckSummary(
    userId: string,
    examId: string,
  ): Promise<{
    id: string;
    name: string;
    cardCount: number;
    dueCount: number;
  } | null> {
    const deck = await this.prisma.srsDeck.findFirst({
      where: {
        userId,
        sourceType: 'exam_notes',
        sourceRefId: examId,
      },
      orderBy: { createdAt: 'asc' },
      include: {
        _count: { select: { cards: true } },
      },
    });

    if (!deck) return null;

    const now = new Date();
    const dueCount = await this.prisma.srsCard.count({
      where: {
        userId,
        deckId: deck.id,
        isSuspended: false,
        OR: [{ state: 0 }, { state: { in: [1, 2, 3] }, due: { lte: now } }],
      },
    });

    return {
      id: deck.id,
      name: deck.name,
      cardCount: deck._count.cards,
      dueCount,
    };
  }

  private async getUserStudyContext(userId: string) {
    const profile = await this.prisma.userProfile.findUnique({
      where: { userId },
      select: {
        dailyNewCards: true,
        timezone: true,
        totalXp: true,
        currentStreak: true,
        longestStreak: true,
        streakFreezeCount: true,
        lastStudyDate: true,
      },
    });

    return {
      dailyNewCards: profile?.dailyNewCards ?? DEFAULT_DAILY_NEW_CARDS,
      timezone: profile?.timezone || DEFAULT_TIMEZONE,
      profile,
    };
  }

  async listDecks(userId: string) {
    await this.ensureDefaultDeck(userId);
    const now = new Date();

    const [decks, dueCountsRaw] = await Promise.all([
      this.prisma.srsDeck.findMany({
        where: { userId },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        include: {
          _count: { select: { cards: true } },
        },
      }),
      this.prisma.srsCard.groupBy({
        by: ['deckId'],
        where: {
          userId,
          isSuspended: false,
          OR: [{ state: 0 }, { state: { in: [1, 2, 3] }, due: { lte: now } }],
        },
        _count: { _all: true },
      }),
    ]);

    const dueCountByDeck = new Map<string, number>(
      dueCountsRaw.map((row) => [row.deckId, row._count._all]),
    );

    return decks.map((deck) => ({
      id: deck.id,
      name: deck.name,
      isDefault: deck.isDefault,
      requestRetention: Number(deck.requestRetention.toFixed(2)),
      sourceType: deck.sourceType,
      sourceRefId: deck.sourceRefId,
      createdAt: deck.createdAt.toISOString(),
      cardCount: deck._count.cards,
      dueCount: dueCountByDeck.get(deck.id) ?? 0,
      _count: deck._count,
    }));
  }

  async createDeck(userId: string, dto: CreateDeckDto) {
    const existingCount = await this.prisma.srsDeck.count({ where: { userId } });
    const retention = clampRequestRetention(dto.requestRetention);

    const deck = await this.prisma.srsDeck.create({
      data: {
        userId,
        name: dto.name.trim(),
        isDefault: existingCount === 0,
        requestRetention: retention,
      },
    });

    return {
      id: deck.id,
      name: deck.name,
      isDefault: deck.isDefault,
      requestRetention: Number(deck.requestRetention.toFixed(2)),
      sourceType: deck.sourceType,
      sourceRefId: deck.sourceRefId,
      createdAt: deck.createdAt.toISOString(),
      cardCount: 0,
      dueCount: 0,
      _count: { cards: 0 },
    };
  }

  async getDueQueue(userId: string, query: GetDueCardsQueryDto) {
    const now = new Date();
    const limit = query.limit ?? DEFAULT_DUE_LIMIT;

    if (query.deckId) {
      const deck = await this.prisma.srsDeck.findFirst({
        where: { id: query.deckId, userId },
        select: { id: true },
      });
      if (!deck) {
        throw new ApiException(
          'SRS_001',
          'Không tìm thấy bộ thẻ hoặc bộ thẻ không thuộc người dùng',
          HttpStatus.NOT_FOUND,
        );
      }
    }

    const { dailyNewCards, timezone } = await this.getUserStudyContext(userId);
    const startOfTodayUtc = getStartOfLocalDayUtc(timezone, now, 0);

    const baseWhere: Prisma.SrsCardWhereInput = {
      userId,
      isSuspended: false,
      ...(query.deckId ? { deckId: query.deckId } : {}),
      ...(query.tag?.trim() ? { tags: { has: query.tag.trim() } } : {}),
      ...(query.sourceType?.trim()
        ? { sourceType: query.sourceType.trim() }
        : {}),
    };

    const [newReviewedToday, learningAndRelearningCards, reviewCards] = await Promise.all([
      this.prisma.srsReviewLog.count({
        where: {
          userId,
          stateBefore: 0,
          reviewedAt: { gte: startOfTodayUtc },
        },
      }),
      this.prisma.srsCard.findMany({
        where: {
          ...baseWhere,
          state: { in: [1, 3] },
          due: { lte: now },
        },
        orderBy: { due: 'asc' },
        include: { deck: { select: { requestRetention: true } } },
      }),
      this.prisma.srsCard.findMany({
        where: {
          ...baseWhere,
          state: 2,
          due: { lte: now },
        },
        orderBy: { due: 'asc' },
        include: { deck: { select: { requestRetention: true } } },
      }),
    ]);

    const globalNewRemainingToday = Math.max(0, dailyNewCards - newReviewedToday);
    const effectiveNewTake = query.ignoreNewLimit
      ? limit
      : globalNewRemainingToday;

    const newCards =
      effectiveNewTake > 0
        ? await this.prisma.srsCard.findMany({
            where: {
              ...baseWhere,
              state: 0,
            },
            orderBy: { createdAt: 'asc' },
            take: effectiveNewTake,
            include: { deck: { select: { requestRetention: true } } },
          })
        : [];

    const newRemainingToday = query.ignoreNewLimit
      ? Math.max(globalNewRemainingToday, newCards.length)
      : globalNewRemainingToday;

    // Priority order: due Learning/Relearning -> due Review -> capped New
    const combined = [...learningAndRelearningCards, ...reviewCards, ...newCards];
    const sliced = combined.slice(0, limit);

    const cards = sliced.map((cardWithDeck) => {
      const { deck, ...card } = cardWithDeck;
      const previews = this.fsrsEngine.previewIntervals(card, deck.requestRetention, now);
      return serializeCard(card, previews);
    });

    const learningCount = learningAndRelearningCards.filter((c) => c.state === 1).length;
    const relearningCount = learningAndRelearningCards.filter((c) => c.state === 3).length;
    const reviewCount = reviewCards.length;
    const newCount = newCards.length;

    return {
      cards,
      counts: {
        total: cards.length,
        learning: learningCount,
        relearning: relearningCount,
        review: reviewCount,
        new: newCount,
      },
      summary: {
        totalDue: combined.length,
        newRemainingToday,
        learningCount: learningCount + relearningCount,
        reviewCount,
        newCount,
      },
    };
  }

  async createCard(userId: string, dto: CreateCardDto) {
    let targetDeckId = dto.deckId;

    if (targetDeckId) {
      const deck = await this.prisma.srsDeck.findFirst({
        where: { id: targetDeckId, userId },
        select: { id: true },
      });
      if (!deck) {
        throw new ApiException(
          'SRS_001',
          'Không tìm thấy bộ thẻ hoặc bộ thẻ không thuộc người dùng',
          HttpStatus.NOT_FOUND,
        );
      }
    } else {
      const defaultDeck = await this.ensureDefaultDeck(userId);
      targetDeckId = defaultDeck.id;
    }

    const sourceType = (dto.sourceType || 'custom').trim();
    const sourceRefId = dto.sourceRefId?.trim() ? dto.sourceRefId.trim() : null;

    if (sourceRefId) {
      const duplicate = await this.prisma.srsCard.findFirst({
        where: {
          userId,
          sourceType,
          sourceRefId,
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new ApiException(
          'SRS_002',
          'Thẻ đã tồn tại trong bộ ôn tập',
          HttpStatus.CONFLICT,
          { existingCardId: duplicate.id },
        );
      }
    }

    try {
      const created = await this.prisma.srsCard.create({
        data: {
          userId,
          deckId: targetDeckId,
          sourceType,
          sourceRefId,
          frontText: dto.frontText.trim(),
          reading: dto.reading?.trim() || null,
          meaningVi: dto.meaningVi.trim(),
          contextSentence: dto.contextSentence?.trim() || null,
          audioUrl: dto.audioUrl?.trim() || null,
          tags: normalizeCardTags(dto.tags),
          state: 0,
          due: new Date(),
        },
      });

      return serializeCard(created);
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ApiException(
          'SRS_002',
          'Thẻ đã tồn tại trong bộ ôn tập',
          HttpStatus.CONFLICT,
        );
      }
      throw err;
    }
  }

  async reviewCard(
    userId: string,
    cardId: string,
    dto: ReviewCardDto,
    idempotencyKey?: string,
  ): Promise<ReviewResponsePayload> {
    if (!isValidUuid(cardId)) {
      throw new ApiException(
        'SRS_001',
        'Không tìm thấy thẻ hoặc thẻ không thuộc người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    const normalizedIdemKey = idempotencyKey?.trim();
    if (normalizedIdemKey) {
      const cached = await this.redis.getIdempotent<ReviewResponsePayload>(
        userId,
        normalizedIdemKey,
      );
      if (cached) {
        return cached;
      }
    }

    const cardWithDeck = await this.prisma.srsCard.findFirst({
      where: { id: cardId, userId },
      include: {
        deck: { select: { requestRetention: true } },
      },
    });

    if (!cardWithDeck) {
      throw new ApiException(
        'SRS_001',
        'Không tìm thấy thẻ hoặc thẻ không thuộc người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    const now = new Date();
    const scheduled = this.fsrsEngine.scheduleReview(
      cardWithDeck,
      dto.rating,
      cardWithDeck.deck.requestRetention,
      now,
    );

    const xpEarned = dto.rating >= 2 ? 5 : 2;
    const rawDurationMs = dto.durationMs ?? null;
    const studySeconds = Math.min(
      MAX_SINGLE_CARD_STUDY_SECONDS,
      Math.max(1, Math.round((rawDurationMs ?? 3000) / 1000)),
    );

    const txResult = await this.prisma.$transaction(async (tx) => {
      // 1. Update SRS card with FSRS-5 state
      const updatedCard = await tx.srsCard.update({
        where: { id: cardWithDeck.id },
        data: {
          state: scheduled.stateAfter,
          due: scheduled.due,
          stability: scheduled.stabilityAfter,
          difficulty: scheduled.difficultyAfter,
          elapsedDays: scheduled.elapsedDays,
          scheduledDays: scheduled.scheduledDays,
          reps: scheduled.reps,
          lapses: scheduled.lapses,
          lastReview: scheduled.lastReview,
          isLeech: scheduled.isLeech,
        },
      });

      // 2. Append immutable review audit log
      const reviewLog = await tx.srsReviewLog.create({
        data: {
          cardId: cardWithDeck.id,
          userId,
          rating: dto.rating,
          reviewDurationMs: rawDurationMs,
          stateBefore: scheduled.stateBefore,
          stateAfter: scheduled.stateAfter,
          stabilityBefore: scheduled.stabilityBefore,
          stabilityAfter: scheduled.stabilityAfter,
          difficultyBefore: scheduled.difficultyBefore,
          difficultyAfter: scheduled.difficultyAfter,
          elapsedDays: scheduled.elapsedDays,
          scheduledDays: scheduled.scheduledDays,
          reviewedAt: now,
        },
      });

      // 3. Load or initialize user profile and compute timezone-aware streak
      const existingProfile = await tx.userProfile.findUnique({
        where: { userId },
      });

      const timezone = existingProfile?.timezone || DEFAULT_TIMEZONE;
      const todayDate = getLocalDateForDb(timezone, now);

      const streak = computeNextStreak({
        lastStudyDate: existingProfile?.lastStudyDate ?? null,
        currentStreak: existingProfile?.currentStreak ?? 0,
        longestStreak: existingProfile?.longestStreak ?? 0,
        streakFreezeCount: existingProfile?.streakFreezeCount ?? 1,
        todayDate,
      });

      const updatedProfile = existingProfile
        ? await tx.userProfile.update({
            where: { userId },
            data: {
              totalXp: { increment: xpEarned },
              currentStreak: streak.currentStreak,
              longestStreak: streak.longestStreak,
              streakFreezeCount: streak.streakFreezeCount,
              lastStudyDate: streak.lastStudyDate,
            },
          })
        : await tx.userProfile.create({
            data: {
              userId,
              displayName: 'Người học KotoFlow',
              timezone,
              totalXp: xpEarned,
              currentStreak: streak.currentStreak,
              longestStreak: streak.longestStreak,
              streakFreezeCount: streak.streakFreezeCount,
              lastStudyDate: streak.lastStudyDate,
            },
          });

      // 4. Upsert daily_activity_logs
      await tx.dailyActivityLog.upsert({
        where: {
          userId_activityDate: {
            userId,
            activityDate: todayDate,
          },
        },
        create: {
          userId,
          activityDate: todayDate,
          reviewsCount: 1,
          xpEarned,
          studySeconds,
        },
        update: {
          reviewsCount: { increment: 1 },
          xpEarned: { increment: xpEarned },
          studySeconds: { increment: studySeconds },
        },
      });

      // 5. Append immutable XP transaction
      await tx.xpTransaction.create({
        data: {
          userId,
          sourceType: 'srs',
          sourceId: reviewLog.id.toString(),
          xpAmount: xpEarned,
        },
      });

      // 6. Increment active srs_reviews daily quests
      const activeSrsQuests = await tx.questDefinition.findMany({
        where: {
          metricType: 'srs_reviews',
          isActive: true,
        },
      });

      for (const quest of activeSrsQuests) {
        const userQuest = await tx.userDailyQuest.findUnique({
          where: {
            userId_questId_questDate: {
              userId,
              questId: quest.id,
              questDate: todayDate,
            },
          },
        });

        if (userQuest) {
          const nextProgress = userQuest.progressCount + 1;
          await tx.userDailyQuest.update({
            where: { id: userQuest.id },
            data: {
              progressCount: nextProgress,
              isCompleted: userQuest.isCompleted || nextProgress >= quest.targetCount,
            },
          });
        } else {
          await tx.userDailyQuest.create({
            data: {
              userId,
              questId: quest.id,
              questDate: todayDate,
              progressCount: 1,
              isCompleted: 1 >= quest.targetCount,
            },
          });
        }
      }

      return {
        cardId: updatedCard.id,
        stateAfter: updatedCard.state as SrsCardState,
        nextDue: updatedCard.due.toISOString(),
        scheduledDays: updatedCard.scheduledDays,
        stability: Number(updatedCard.stability.toFixed(4)),
        difficulty: Number(updatedCard.difficulty.toFixed(4)),
        reps: updatedCard.reps,
        lapses: updatedCard.lapses,
        isLeech: updatedCard.isLeech,
        gamification: {
          xpEarned,
          streakUpdated: streak.streakUpdated,
          currentStreak: streak.currentStreak,
          totalXp: updatedProfile.totalXp,
        },
      };
    });

    if (normalizedIdemKey) {
      await this.redis.setIdempotent(userId, normalizedIdemKey, txResult);
    }

    return txResult;
  }

  async listCards(userId: string, query: ListCardsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const now = new Date();

    const andFilters: Prisma.SrsCardWhereInput[] = [{ userId }];

    if (query.deckId) {
      andFilters.push({ deckId: query.deckId });
    }
    if (query.state !== undefined) {
      andFilters.push({ state: query.state });
    }
    if (query.leech !== undefined) {
      andFilters.push({ isLeech: query.leech });
    }
    if (query.suspended !== undefined) {
      andFilters.push({ isSuspended: query.suspended });
    }
    if (query.dueOnly) {
      andFilters.push({
        isSuspended: false,
        OR: [{ state: 0 }, { state: { in: [1, 2, 3] }, due: { lte: now } }],
      });
    }
    if (query.tag?.trim()) {
      andFilters.push({ tags: { has: query.tag.trim() } });
    }
    if (query.sourceType?.trim()) {
      andFilters.push({ sourceType: query.sourceType.trim() });
    }
    if (query.q?.trim()) {
      const keyword = query.q.trim();
      andFilters.push({
        OR: [
          { frontText: { contains: keyword, mode: 'insensitive' } },
          { reading: { contains: keyword, mode: 'insensitive' } },
          { meaningVi: { contains: keyword, mode: 'insensitive' } },
          { contextSentence: { contains: keyword, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.SrsCardWhereInput = { AND: andFilters };

    const [cards, total] = await Promise.all([
      this.prisma.srsCard.findMany({
        where,
        orderBy: [{ isSuspended: 'asc' }, { due: 'asc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.srsCard.count({ where }),
    ]);

    return {
      cards: cards.map((card) => serializeCard(card)),
      meta: {
        page,
        limit,
        total,
      },
    };
  }

  async updateCard(userId: string, cardId: string, dto: UpdateCardDto) {
    if (!isValidUuid(cardId)) {
      throw new ApiException(
        'SRS_001',
        'Không tìm thấy thẻ hoặc thẻ không thuộc người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    const existing = await this.prisma.srsCard.findFirst({
      where: { id: cardId, userId },
      select: { id: true },
    });

    if (!existing) {
      throw new ApiException(
        'SRS_001',
        'Không tìm thấy thẻ hoặc thẻ không thuộc người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    if (dto.deckId) {
      const targetDeck = await this.prisma.srsDeck.findFirst({
        where: { id: dto.deckId, userId },
        select: { id: true },
      });
      if (!targetDeck) {
        throw new ApiException(
          'SRS_001',
          'Không tìm thấy bộ thẻ hoặc bộ thẻ không thuộc người dùng',
          HttpStatus.NOT_FOUND,
        );
      }
    }

    const data: Prisma.SrsCardUpdateInput = {};
    if (dto.frontText !== undefined) data.frontText = dto.frontText.trim();
    if (dto.reading !== undefined) {
      data.reading = dto.reading === null ? null : dto.reading.trim() || null;
    }
    if (dto.meaningVi !== undefined) data.meaningVi = dto.meaningVi.trim();
    if (dto.contextSentence !== undefined) {
      data.contextSentence =
        dto.contextSentence === null ? null : dto.contextSentence.trim() || null;
    }
    if (dto.audioUrl !== undefined) {
      data.audioUrl = dto.audioUrl === null ? null : dto.audioUrl.trim() || null;
    }
    if (dto.isSuspended !== undefined) data.isSuspended = dto.isSuspended;
    if (dto.deckId !== undefined) data.deck = { connect: { id: dto.deckId } };
    if (dto.tags !== undefined) data.tags = normalizeCardTags(dto.tags);

    const updated = await this.prisma.srsCard.update({
      where: { id: existing.id },
      data,
    });

    return serializeCard(updated);
  }

  async deleteCard(userId: string, cardId: string) {
    if (!isValidUuid(cardId)) {
      throw new ApiException(
        'SRS_001',
        'Không tìm thấy thẻ hoặc thẻ không thuộc người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    const existing = await this.prisma.srsCard.findFirst({
      where: { id: cardId, userId },
      select: { id: true },
    });

    if (!existing) {
      throw new ApiException(
        'SRS_001',
        'Không tìm thấy thẻ hoặc thẻ không thuộc người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.prisma.srsCard.delete({
      where: { id: existing.id },
    });

    return { deleted: true, id: existing.id };
  }

  async getStats(userId: string) {
    const now = new Date();
    const { dailyNewCards, timezone } = await this.getUserStudyContext(userId);
    const startOfTodayUtc = getStartOfLocalDayUtc(timezone, now, 0);
    const endOfForecastUtc = getStartOfLocalDayUtc(timezone, now, 7);

    const [
      stateGroups,
      leechCount,
      suspendedCount,
      dueReviewOrLearningCount,
      activeNewCardsCount,
      newReviewedToday,
      reviewedToday,
      totalReviewStateLogs,
      passedReviewStateLogs,
      forecastCandidates,
      decks,
    ] = await Promise.all([
      this.prisma.srsCard.groupBy({
        by: ['state'],
        where: { userId },
        _count: { _all: true },
      }),
      this.prisma.srsCard.count({
        where: { userId, isLeech: true },
      }),
      this.prisma.srsCard.count({
        where: { userId, isSuspended: true },
      }),
      this.prisma.srsCard.count({
        where: {
          userId,
          isSuspended: false,
          state: { in: [1, 2, 3] },
          due: { lte: now },
        },
      }),
      this.prisma.srsCard.count({
        where: {
          userId,
          isSuspended: false,
          state: 0,
        },
      }),
      this.prisma.srsReviewLog.count({
        where: {
          userId,
          stateBefore: 0,
          reviewedAt: { gte: startOfTodayUtc },
        },
      }),
      this.prisma.srsReviewLog.count({
        where: {
          userId,
          reviewedAt: { gte: startOfTodayUtc },
        },
      }),
      this.prisma.srsReviewLog.count({
        where: {
          userId,
          stateBefore: 2,
        },
      }),
      this.prisma.srsReviewLog.count({
        where: {
          userId,
          stateBefore: 2,
          rating: { gte: 2 },
        },
      }),
      this.prisma.srsCard.findMany({
        where: {
          userId,
          isSuspended: false,
          state: { in: [1, 2, 3] },
          due: { lt: endOfForecastUtc },
        },
        select: { due: true },
      }),
      this.listDecks(userId),
    ]);

    const byState = {
      new: 0,
      learning: 0,
      review: 0,
      relearning: 0,
    };

    for (const group of stateGroups) {
      if (group.state === 0) byState.new = group._count._all;
      else if (group.state === 1) byState.learning = group._count._all;
      else if (group.state === 2) byState.review = group._count._all;
      else if (group.state === 3) byState.relearning = group._count._all;
    }

    const totalCards =
      byState.new + byState.learning + byState.review + byState.relearning;
    const newRemainingToday = Math.max(0, dailyNewCards - newReviewedToday);
    const dueNow = dueReviewOrLearningCount + Math.min(activeNewCardsCount, newRemainingToday);

    const trueRetentionRate =
      totalReviewStateLogs > 0
        ? Number(((passedReviewStateLogs / totalReviewStateLogs) * 100).toFixed(1))
        : null;

    // 7-day forecast buckets (day 0 includes overdue + due later today)
    const dayStarts: Date[] = [];
    for (let offset = 0; offset <= 7; offset += 1) {
      dayStarts.push(getStartOfLocalDayUtc(timezone, now, offset));
    }

    const bucketCounts = new Array<number>(7).fill(0);
    for (const item of forecastCandidates) {
      const dueMs = item.due.getTime();
      if (dueMs < dayStarts[1].getTime()) {
        bucketCounts[0] += 1;
        continue;
      }
      for (let day = 1; day < 7; day += 1) {
        if (dueMs >= dayStarts[day].getTime() && dueMs < dayStarts[day + 1].getTime()) {
          bucketCounts[day] += 1;
          break;
        }
      }
    }

    const forecast7Days = bucketCounts.map((count, offset) => {
      const refForLabel = new Date(dayStarts[offset].getTime() + 12 * 60 * 60 * 1000);
      const dateStr = getDateStringInTimezone(timezone, refForLabel);
      return {
        date: dateStr,
        label: formatForecastLabelVi(dateStr, offset),
        dueCount: count,
        count,
      };
    });

    return {
      totalCards,
      dueNow,
      dueCount: dueNow,
      reviewedToday,
      todayReviews: reviewedToday,
      trueRetentionRate,
      retentionRate: trueRetentionRate,
      reviewLogsEvaluated: totalReviewStateLogs,
      byState,
      stateCounts: byState,
      leechCount,
      suspendedCount,
      forecast7Days,
      forecast: forecast7Days,
      decks,
    };
  }
}
