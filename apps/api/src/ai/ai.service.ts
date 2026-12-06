import {
  ForbiddenException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { AiMessage, AiScenario, AiSession, Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { getInternalApiKey } from '../auth/auth-secrets';
import {
  computeNextStreak,
  getDateStringInTimezone,
  getLocalDateForDb,
} from '../common/date.util';
import { ApiException } from '../common/http-exception.filter';
import { GamificationService } from '../gamification/gamification.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiRedisService } from './ai-redis.service';
import {
  CURATED_AI_SCENARIOS,
  CURATED_SCENARIO_BY_CODE,
  CuratedAiScenario,
} from './ai-scenarios.data';
import {
  AiExplainResponseDto,
  AiJlptLevel,
  AiMessageDto,
  AiQuotaDto,
  AiScenarioDto,
  AiSendMessageResponseDto,
  AiServiceMode,
  AiSessionDetailDto,
  AiSessionDto,
  AiSuggestedReplyDto,
  AiWritingGradeResponseDto,
  AssistantChatDto,
  AssistantChatResponseDto,
  CreateAiSessionDto,
  ExplainSentenceDto,
  GradeWritingDto,
  SendAiMessageDto,
} from './dto/ai.dto';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const AI_QUOTA_TIMEZONE = 'Asia/Ho_Chi_Minh';
const DEFAULT_TIMEZONE = AI_QUOTA_TIMEZONE;
const AI_ROLEPLAY_XP = 5;
const AI_ROLEPLAY_STUDY_SECONDS = 30;
const HEALTH_CACHE_TTL_MS = 1500;
const HEALTH_TIMEOUT_MS = 1500;
const AI_REQUEST_TIMEOUT_MS = 45_000;
const WRITING_CACHE_TTL_SECONDS = 24 * 60 * 60; // 24 hours
const EXPLAIN_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const MAX_AI_SESSIONS_PER_USER = 50;
const STARTER_TOKENS_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const STARTER_TOKENS_EMPTY_TTL_MS = 10_000; // 10s negative cache if NLP is offline
const STARTER_TOKENS_CACHE_MAX_ENTRIES = 200;

export function getAiDailyLimit(): number {
  const parsed = Number(process.env.AI_DAILY_LIMIT || 20);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 20;
}

type AiQuotaColumn = 'roleplay_turns' | 'writing_evals' | 'explain_calls';

interface QuotaReservation {
  usageDateStr: string;
  usageDate: Date;
  dailyLimit: number;
  usedToday: number;
  remaining: number;
}

const JLPT_LEVEL_RANK: Record<AiJlptLevel, number> = {
  N5: 1,
  N4: 2,
  N3: 3,
  N2: 4,
};

// Legacy seed.ts slugs superseded by CURATED_AI_SCENARIOS (konbini_n5, keigo_report_n2)
const LEGACY_SEED_DUPLICATE_SLUGS = new Set([
  'n5-konbini-checkout',
  'n2-project-progress-keigo',
]);

interface FastApiSuggestedReply {
  tone?: string;
  tone_label_vi?: string;
  toneLabelVi?: string;
  jp?: string;
  reading?: string;
  vi?: string;
}

interface FastApiUsage {
  input_tokens?: number;
  output_tokens?: number;
}

interface FastApiRoleplayResponse {
  reply_jp: string;
  reply_vi: string;
  tokens_json?: unknown[];
  suggested_replies?: FastApiSuggestedReply[];
  mode?: AiServiceMode;
  usage?: FastApiUsage;
}

interface FastApiWritingGradeResponse {
  original_text: string;
  corrected_text: string;
  score: number;
  diffs?: Array<{
    original?: string;
    corrected?: string;
    reason_vi?: string;
    category?: string;
  }>;
  overall_feedback_vi?: string;
  tokens_json?: unknown[];
  mode?: AiServiceMode;
  usage?: FastApiUsage;
}

interface FastApiExplainResponse {
  sentence: string;
  translation_vi: string;
  grammar_points?: Array<{
    pattern?: string;
    meaning_vi?: string;
    role_vi?: string;
  }>;
  nuance_vi?: string;
  tokens_json?: unknown[];
  mode?: AiServiceMode;
  usage?: FastApiUsage;
}

interface FastApiAssistantChatResponse {
  reply?: string;
  suggestions?: unknown[];
  spoiler_protected?: boolean;
  ai_mode?: 'live' | 'demo';
  provider?: string;
  usage?: FastApiUsage;
}

type CachedWritingPayload = Omit<AiWritingGradeResponseDto, 'cached' | 'quota'>;
type CachedExplainPayload = Omit<AiExplainResponseDto, 'cached' | 'quota'>;

function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

function normalizeCacheText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

function normalizeJlptLevel(raw?: string | null): AiJlptLevel {
  const upper = (raw || 'N5').toUpperCase();
  if (upper === 'N5' || upper === 'N4' || upper === 'N3' || upper === 'N2') {
    return upper;
  }
  return 'N5';
}

function normalizeTone(raw?: string): 'basic' | 'polite' | 'advanced' {
  if (raw === 'polite' || raw === 'advanced' || raw === 'basic') {
    return raw;
  }
  if (raw === 'natural_followup') return 'advanced';
  return 'basic';
}

function defaultToneLabelVi(tone: 'basic' | 'polite' | 'advanced'): string {
  if (tone === 'polite') return 'Lịch sự';
  if (tone === 'advanced') return 'Mở rộng';
  return 'Cơ bản';
}

function normalizeSuggestedReplies(raw: unknown): AiSuggestedReplyDto[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const tone = normalizeTone(
        typeof item.tone === 'string'
          ? item.tone
          : typeof item.style === 'string'
            ? item.style
            : undefined,
      );
      const toneLabelVi =
        (typeof item.toneLabelVi === 'string' && item.toneLabelVi) ||
        (typeof item.tone_label_vi === 'string' && item.tone_label_vi) ||
        (typeof item.labelVi === 'string' && item.labelVi) ||
        defaultToneLabelVi(tone);
      const jp =
        (typeof item.jp === 'string' && item.jp) ||
        (typeof item.textJp === 'string' && item.textJp) ||
        '';
      const reading = typeof item.reading === 'string' ? item.reading : '';
      const vi =
        (typeof item.vi === 'string' && item.vi) ||
        (typeof item.meaningVi === 'string' && item.meaningVi) ||
        '';
      return { tone, toneLabelVi, jp, reading, vi };
    })
    .filter((item) => item.jp.length > 0);
}

function unpackStoredSuggestions(raw: unknown): {
  replyVi: string | null;
  suggestedReplies: AiSuggestedReplyDto[];
} {
  if (!raw) {
    return { replyVi: null, suggestedReplies: [] };
  }
  if (Array.isArray(raw)) {
    return { replyVi: null, suggestedReplies: normalizeSuggestedReplies(raw) };
  }
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const replyVi =
      typeof obj.replyVi === 'string'
        ? obj.replyVi
        : typeof obj.translationVi === 'string'
          ? obj.translationVi
          : null;
    const list = obj.suggestedReplies ?? obj.items ?? [];
    return {
      replyVi,
      suggestedReplies: normalizeSuggestedReplies(list),
    };
  }
  return { replyVi: null, suggestedReplies: [] };
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private healthCache: { mode: AiServiceMode; expiresAt: number } | null = null;
  private readonly starterTokensCache = new Map<
    string,
    { tokens: unknown[]; expiresAt: number }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly aiRedis: AiRedisService,
    private readonly gamificationService: GamificationService,
  ) {}

  private getAiNlpUrl(): string {
    return (process.env.AI_NLP_URL || 'http://127.0.0.1:8000').replace(
      /\/+$/,
      '',
    );
  }

  private getDailyLimit(): number {
    return getAiDailyLimit();
  }

  async listScenarios(): Promise<AiScenarioDto[]> {
    const dbScenarios = await this.prisma.aiScenario.findMany({
      where: { isActive: true },
      orderBy: [{ slug: 'asc' }],
    });

    const merged = new Map<string, AiScenarioDto>();

    // Always expose the 5 starter curated scenarios with rich starterVi & persona
    for (const s of CURATED_AI_SCENARIOS) {
      merged.set(s.code, {
        code: s.code,
        title: s.title,
        descriptionVi: s.descriptionVi,
        jlptLevel: s.jlptLevel,
        persona: s.persona,
        starterJp: s.starterJp,
        starterVi: s.starterVi,
      });
    }

    // Merge all active DB scenarios (imported daily/business & custom scenarios)
    for (const row of dbScenarios) {
      if (LEGACY_SEED_DUPLICATE_SLUGS.has(row.slug)) {
        continue;
      }
      if (merged.has(row.slug)) {
        continue;
      }
      const { replyVi } = unpackStoredSuggestions(row.starterSuggestionsJson);
      merged.set(row.slug, {
        code: row.slug,
        title: row.titleVi,
        descriptionVi: row.descriptionVi,
        jlptLevel: normalizeJlptLevel(row.jlptLevel),
        persona: row.aiRoleName,
        starterJp: row.starterMessageJp,
        starterVi: replyVi ?? '',
      });
    }

    const items = Array.from(merged.values());
    items.sort((a, b) => {
      const lvlDiff =
        (JLPT_LEVEL_RANK[a.jlptLevel] ?? 99) -
        (JLPT_LEVEL_RANK[b.jlptLevel] ?? 99);
      if (lvlDiff !== 0) return lvlDiff;
      const aCurated = CURATED_SCENARIO_BY_CODE.has(a.code) ? 0 : 1;
      const bCurated = CURATED_SCENARIO_BY_CODE.has(b.code) ? 0 : 1;
      if (aCurated !== bCurated) return aCurated - bCurated;
      return a.title.localeCompare(b.title, 'vi');
    });

    return items;
  }

  async detectAiMode(): Promise<AiServiceMode> {
    const nowMs = Date.now();
    if (this.healthCache && this.healthCache.expiresAt > nowMs) {
      return this.healthCache.mode;
    }

    let mode: AiServiceMode = 'demo_mock';
    try {
      const response = await fetch(`${this.getAiNlpUrl()}/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
      });
      if (response.ok) {
        const payload = (await response.json()) as {
          ai_mode?: string;
          gemini_configured?: boolean;
        };
        if (payload?.ai_mode === 'live') {
          mode = 'live';
        }
      }
    } catch {
      mode = 'demo_mock';
    }

    this.healthCache = {
      mode,
      expiresAt: nowMs + HEALTH_CACHE_TTL_MS,
    };
    return mode;
  }

  async getQuota(userId: string): Promise<AiQuotaDto> {
    const todayDate = getLocalDateForDb(DEFAULT_TIMEZONE, new Date());
    const dailyLimit = this.getDailyLimit();

    const [usage, aiMode] = await Promise.all([
      this.prisma.aiUsageDaily.findUnique({
        where: {
          userId_usageDate: {
            userId,
            usageDate: todayDate,
          },
        },
      }),
      this.detectAiMode(),
    ]);

    const usedToday =
      (usage?.roleplayTurns ?? 0) +
      (usage?.writingEvals ?? 0) +
      (usage?.explainCalls ?? 0);
    const remaining = Math.max(0, dailyLimit - usedToday);

    return {
      dailyLimit,
      usedToday,
      remaining,
      aiMode,
    };
  }

  private async hasActiveStrictExamAttempt(userId: string): Promise<boolean> {
    const activeStrict = await this.prisma.examAttempt.findFirst({
      where: {
        userId,
        mode: 'strict',
        status: 'in_progress',
      },
      select: { id: true },
    });
    return Boolean(activeStrict);
  }

  /**
   * Atomically reserves 1 unit from the user's combined daily AI quota in PostgreSQL
   * BEFORE calling FastAPI, preventing TOCTOU burst bypasses and mid-stream SSE disconnect abuse.
   */
  private async reserveQuotaUnit(
    userId: string,
    column: AiQuotaColumn,
  ): Promise<QuotaReservation> {
    const now = new Date();
    const usageDateStr = getDateStringInTimezone(AI_QUOTA_TIMEZONE, now);
    const usageDate = new Date(`${usageDateStr}T00:00:00.000Z`);
    const dailyLimit = this.getDailyLimit();

    await this.prisma.$executeRaw`
      INSERT INTO ai_usage_daily (user_id, usage_date, roleplay_turns, writing_evals, explain_calls, total_tokens)
      VALUES (${userId}::uuid, ${usageDateStr}::date, 0, 0, 0, 0)
      ON CONFLICT (user_id, usage_date) DO NOTHING
    `;

    type QuotaRow = {
      roleplay_turns: number;
      writing_evals: number;
      explain_calls: number;
    };

    let rows: QuotaRow[];
    if (column === 'roleplay_turns') {
      rows = await this.prisma.$queryRaw<QuotaRow[]>`
        UPDATE ai_usage_daily
        SET roleplay_turns = roleplay_turns + 1
        WHERE user_id = ${userId}::uuid
          AND usage_date = ${usageDateStr}::date
          AND (roleplay_turns + writing_evals + explain_calls) < ${dailyLimit}::int
        RETURNING roleplay_turns, writing_evals, explain_calls
      `;
    } else if (column === 'writing_evals') {
      rows = await this.prisma.$queryRaw<QuotaRow[]>`
        UPDATE ai_usage_daily
        SET writing_evals = writing_evals + 1
        WHERE user_id = ${userId}::uuid
          AND usage_date = ${usageDateStr}::date
          AND (roleplay_turns + writing_evals + explain_calls) < ${dailyLimit}::int
        RETURNING roleplay_turns, writing_evals, explain_calls
      `;
    } else {
      rows = await this.prisma.$queryRaw<QuotaRow[]>`
        UPDATE ai_usage_daily
        SET explain_calls = explain_calls + 1
        WHERE user_id = ${userId}::uuid
          AND usage_date = ${usageDateStr}::date
          AND (roleplay_turns + writing_evals + explain_calls) < ${dailyLimit}::int
        RETURNING roleplay_turns, writing_evals, explain_calls
      `;
    }

    if (rows.length === 0) {
      const quota = await this.getQuota(userId);
      throw new ApiException(
        'AI_QUOTA_EXCEEDED',
        `Bạn đã sử dụng hết ${dailyLimit} lượt AI Tutor hôm nay. Vui lòng quay lại vào ngày mai.`,
        HttpStatus.TOO_MANY_REQUESTS,
        { quota },
      );
    }

    const row = rows[0];
    const usedToday =
      Number(row.roleplay_turns) +
      Number(row.writing_evals) +
      Number(row.explain_calls);

    return {
      usageDateStr,
      usageDate,
      dailyLimit,
      usedToday,
      remaining: Math.max(0, dailyLimit - usedToday),
    };
  }

  private async refundQuotaUnit(
    userId: string,
    usageDateStr: string,
    column: AiQuotaColumn,
  ): Promise<void> {
    try {
      if (column === 'roleplay_turns') {
        await this.prisma.$executeRaw`
          UPDATE ai_usage_daily
          SET roleplay_turns = GREATEST(0, roleplay_turns - 1)
          WHERE user_id = ${userId}::uuid
            AND usage_date = ${usageDateStr}::date
        `;
      } else if (column === 'writing_evals') {
        await this.prisma.$executeRaw`
          UPDATE ai_usage_daily
          SET writing_evals = GREATEST(0, writing_evals - 1)
          WHERE user_id = ${userId}::uuid
            AND usage_date = ${usageDateStr}::date
        `;
      } else {
        await this.prisma.$executeRaw`
          UPDATE ai_usage_daily
          SET explain_calls = GREATEST(0, explain_calls - 1)
          WHERE user_id = ${userId}::uuid
            AND usage_date = ${usageDateStr}::date
        `;
      }
    } catch (err) {
      this.logger.warn(
        `Failed refunding AI quota (${column}) for user ${userId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  private serializeSession(
    session: AiSession & { scenario?: AiScenario | null },
  ): AiSessionDto {
    const curated = session.scenario?.slug
      ? CURATED_SCENARIO_BY_CODE.get(session.scenario.slug)
      : undefined;

    const scenarioCode = session.scenario?.slug || curated?.code || 'konbini_n5';
    const scenarioTitle =
      session.scenario?.titleVi || curated?.title || 'Hội thoại AI Roleplay';
    const persona =
      session.scenario?.aiRoleName || curated?.persona || 'Trợ lý tiếng Nhật';

    return {
      id: session.id,
      scenarioId: session.scenarioId,
      scenarioCode,
      scenarioTitle,
      persona,
      jlptLevel: session.jlptLevel,
      status: session.status,
      turnCount: session.turnCount,
      createdAt: session.createdAt.toISOString(),
      endedAt: session.endedAt ? session.endedAt.toISOString() : null,
      scenario: session.scenario
        ? {
            id: session.scenario.id,
            slug: session.scenario.slug,
            code: scenarioCode,
            titleVi: scenarioTitle,
            title: scenarioTitle,
            aiRoleName: persona,
            persona,
          }
        : null,
    };
  }

  private serializeMessage(message: AiMessage): AiMessageDto {
    const sender: 'user' | 'assistant' =
      message.sender === 'user' ? 'user' : 'assistant';
    const { replyVi, suggestedReplies } = unpackStoredSuggestions(
      message.suggestionsJson,
    );
    const tokensJson = Array.isArray(message.tokensJson) ? message.tokensJson : [];

    return {
      id: message.id,
      sessionId: message.sessionId,
      sender,
      role: sender,
      content: message.contentJp,
      contentJp: message.contentJp,
      replyVi,
      translationVi: replyVi,
      tokensJson,
      suggestedReplies,
      suggestionsJson: suggestedReplies,
      usedSuggestionStyle: message.usedSuggestionStyle,
      tokenUsage: message.tokenUsage,
      createdAt: message.createdAt.toISOString(),
    };
  }

  async listSessions(userId: string): Promise<AiSessionDto[]> {
    const sessions = await this.prisma.aiSession.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { scenario: true },
    });

    return sessions.map((s) => this.serializeSession(s));
  }

  private async ensureScenarioRecord(
    scenario: CuratedAiScenario,
  ): Promise<AiScenario> {
    return this.prisma.aiScenario.upsert({
      where: { slug: scenario.code },
      update: {
        titleVi: scenario.title,
        descriptionVi: scenario.descriptionVi,
        jlptLevel: scenario.jlptLevel,
        aiRoleName: scenario.persona.slice(0, 100),
        systemPromptContext: scenario.systemPromptContext,
        starterMessageJp: scenario.starterJp,
        starterSuggestionsJson:
          scenario.starterSuggestions as unknown as Prisma.InputJsonValue,
        isActive: true,
      },
      create: {
        slug: scenario.code,
        titleVi: scenario.title,
        descriptionVi: scenario.descriptionVi,
        jlptLevel: scenario.jlptLevel,
        aiRoleName: scenario.persona.slice(0, 100),
        systemPromptContext: scenario.systemPromptContext,
        starterMessageJp: scenario.starterJp,
        starterSuggestionsJson:
          scenario.starterSuggestions as unknown as Prisma.InputJsonValue,
        isActive: true,
      },
    });
  }

  private async tryAnalyzeTokens(
    text: string,
    targetLevel: AiJlptLevel,
  ): Promise<unknown[]> {
    try {
      const response = await fetch(`${this.getAiNlpUrl()}/internal/nlp/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-API-Key': getInternalApiKey(),
        },
        body: JSON.stringify({
          text,
          target_level: targetLevel,
        }),
        signal: AbortSignal.timeout(2500),
      });
      if (!response.ok) return [];
      const payload = (await response.json()) as {
        sentences?: Array<{ tokens?: unknown[] }>;
      };
      return (payload.sentences ?? []).flatMap((s) => s.tokens ?? []);
    } catch {
      return [];
    }
  }

  private async getCachedStarterTokens(
    scenarioKey: string,
    starterJp: string,
    targetLevel: AiJlptLevel,
  ): Promise<unknown[]> {
    const cacheKey = `${scenarioKey}:${targetLevel}:${sha256Hex(starterJp)}`;
    const now = Date.now();
    const cached = this.starterTokensCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.tokens;
    }

    const tokens = await this.tryAnalyzeTokens(starterJp, targetLevel);

    if (this.starterTokensCache.size >= STARTER_TOKENS_CACHE_MAX_ENTRIES) {
      for (const [key, entry] of this.starterTokensCache.entries()) {
        if (entry.expiresAt <= now) {
          this.starterTokensCache.delete(key);
        }
      }
      while (this.starterTokensCache.size >= STARTER_TOKENS_CACHE_MAX_ENTRIES) {
        const oldestKey = this.starterTokensCache.keys().next().value;
        if (oldestKey === undefined) break;
        this.starterTokensCache.delete(oldestKey);
      }
    }

    const ttlMs =
      tokens.length > 0
        ? STARTER_TOKENS_CACHE_TTL_MS
        : STARTER_TOKENS_EMPTY_TTL_MS;
    this.starterTokensCache.set(cacheKey, {
      tokens,
      expiresAt: now + ttlMs,
    });
    return tokens;
  }

  async createSession(
    userId: string,
    dto: CreateAiSessionDto,
  ): Promise<AiSessionDetailDto> {
    const curated = CURATED_SCENARIO_BY_CODE.get(dto.scenarioCode);

    let scenarioRow: AiScenario;
    let jlptLevel: AiJlptLevel;
    let starterJp: string;
    let starterVi: string | null;
    let starterSuggestions: AiSuggestedReplyDto[];

    if (curated) {
      jlptLevel = dto.jlptLevel ?? curated.jlptLevel;
      starterJp = curated.starterJp;
      starterVi = curated.starterVi;
      starterSuggestions = curated.starterSuggestions;
      scenarioRow = await this.ensureScenarioRecord(curated);
    } else {
      const dbScenario = await this.prisma.aiScenario.findFirst({
        where: { slug: dto.scenarioCode, isActive: true },
      });
      if (!dbScenario) {
        throw new ApiException(
          'AI_SCENARIO_NOT_FOUND',
          'Kịch bản hội thoại không hợp lệ',
          HttpStatus.BAD_REQUEST,
        );
      }
      scenarioRow = dbScenario;
      jlptLevel = dto.jlptLevel ?? normalizeJlptLevel(dbScenario.jlptLevel);
      starterJp = dbScenario.starterMessageJp;
      const unpacked = unpackStoredSuggestions(dbScenario.starterSuggestionsJson);
      starterVi = unpacked.replyVi;
      starterSuggestions = unpacked.suggestedReplies;
    }

    const starterTokens = await this.getCachedStarterTokens(
      scenarioRow.slug,
      starterJp,
      jlptLevel,
    );

    const { session, starterMessage } = await this.prisma.$transaction(
      async (tx) => {
        const createdSession = await tx.aiSession.create({
          data: {
            userId,
            scenarioId: scenarioRow.id,
            jlptLevel,
            status: 'active',
            turnCount: 0,
          },
          include: { scenario: true },
        });

        const createdStarter = await tx.aiMessage.create({
          data: {
            sessionId: createdSession.id,
            sender: 'assistant',
            contentJp: starterJp,
            tokensJson: starterTokens as unknown as Prisma.InputJsonValue,
            suggestionsJson: {
              replyVi: starterVi,
              suggestedReplies: starterSuggestions,
            } as unknown as Prisma.InputJsonValue,
            tokenUsage: 0,
          },
        });

        // Auto-prune oldest sessions beyond MAX_AI_SESSIONS_PER_USER (50) to bound per-user storage
        const excessSessions = await tx.aiSession.findMany({
          where: { userId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: MAX_AI_SESSIONS_PER_USER,
          select: { id: true },
        });
        if (excessSessions.length > 0) {
          await tx.aiSession.deleteMany({
            where: {
              userId,
              id: { in: excessSessions.map((s) => s.id) },
            },
          });
        }

        return { session: createdSession, starterMessage: createdStarter };
      },
    );

    return {
      session: this.serializeSession(session),
      messages: [this.serializeMessage(starterMessage)],
    };
  }

  async getSession(
    userId: string,
    sessionId: string,
  ): Promise<AiSessionDetailDto> {
    if (!UUID_REGEX.test(sessionId)) {
      throw new ApiException(
        'AI_SESSION_NOT_FOUND',
        'Không tìm thấy phiên hội thoại AI',
        HttpStatus.NOT_FOUND,
      );
    }

    const session = await this.prisma.aiSession.findFirst({
      where: { id: sessionId, userId },
      include: {
        scenario: true,
        messages: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!session) {
      throw new ApiException(
        'AI_SESSION_NOT_FOUND',
        'Không tìm thấy phiên hội thoại AI',
        HttpStatus.NOT_FOUND,
      );
    }

    return {
      session: this.serializeSession(session),
      messages: session.messages.map((m) => this.serializeMessage(m)),
    };
  }

  async deleteSession(
    userId: string,
    sessionId: string,
  ): Promise<{ deleted: boolean; id: string }> {
    if (!UUID_REGEX.test(sessionId)) {
      throw new ApiException(
        'AI_SESSION_NOT_FOUND',
        'Không tìm thấy phiên hội thoại AI',
        HttpStatus.NOT_FOUND,
      );
    }

    const deleted = await this.prisma.aiSession.deleteMany({
      where: { id: sessionId, userId },
    });

    if (deleted.count === 0) {
      throw new ApiException(
        'AI_SESSION_NOT_FOUND',
        'Không tìm thấy phiên hội thoại AI',
        HttpStatus.NOT_FOUND,
      );
    }

    return { deleted: true, id: sessionId };
  }

  private async prepareRoleplayContext(
    userId: string,
    sessionId: string,
    dto: SendAiMessageDto,
  ) {
    if (!UUID_REGEX.test(sessionId)) {
      throw new ApiException(
        'AI_SESSION_NOT_FOUND',
        'Không tìm thấy phiên hội thoại AI',
        HttpStatus.NOT_FOUND,
      );
    }

    const session = await this.prisma.aiSession.findFirst({
      where: { id: sessionId, userId },
      include: { scenario: true },
    });

    if (!session) {
      throw new ApiException(
        'AI_SESSION_NOT_FOUND',
        'Không tìm thấy phiên hội thoại AI',
        HttpStatus.NOT_FOUND,
      );
    }

    const recentMessagesDesc = await this.prisma.aiMessage.findMany({
      where: { sessionId: session.id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { sender: true, contentJp: true },
    });

    const history = recentMessagesDesc
      .reverse()
      .map((msg) => ({
        role: msg.sender === 'user' ? ('user' as const) : ('assistant' as const),
        content: msg.contentJp.trim().slice(0, 2000),
      }))
      .filter((msg) => msg.content.length > 0);

    const curated = session.scenario?.slug
      ? CURATED_SCENARIO_BY_CODE.get(session.scenario.slug)
      : undefined;

    const scenarioCode = (
      session.scenario?.slug ||
      curated?.code ||
      'konbini_n5'
    ).slice(0, 64);
    const scenarioTitle = (
      session.scenario?.titleVi ||
      curated?.title ||
      'Hội thoại tiếng Nhật'
    ).slice(0, 160);
    const persona = (
      curated?.persona ||
      session.scenario?.aiRoleName ||
      'Trợ lý tiếng Nhật'
    ).slice(0, 200);
    const scenarioContext = (
      session.scenario?.systemPromptContext ||
      curated?.systemPromptContext ||
      ''
    )
      .trim()
      .slice(0, 2000);
    const jlptLevel = normalizeJlptLevel(session.jlptLevel);

    return {
      session,
      fastApiPayload: {
        scenario_code: scenarioCode,
        scenario_title: scenarioTitle,
        persona,
        ...(scenarioContext ? { scenario_context: scenarioContext } : {}),
        jlpt_level: jlptLevel,
        history,
        user_message: dto.content,
      },
    };
  }

  private async persistRoleplayTurn(params: {
    userId: string;
    sessionId: string;
    userContent: string;
    usedSuggestionStyle?: string;
    aiResult: FastApiRoleplayResponse;
    usageDate: Date;
  }): Promise<AiSendMessageResponseDto> {
    const {
      userId,
      sessionId,
      userContent,
      usedSuggestionStyle,
      aiResult,
      usageDate,
    } = params;

    const replyJp = (aiResult.reply_jp || '').trim();
    const replyVi = (aiResult.reply_vi || '').trim() || null;
    const tokensJson = Array.isArray(aiResult.tokens_json)
      ? aiResult.tokens_json
      : [];
    const suggestedReplies = normalizeSuggestedReplies(
      aiResult.suggested_replies,
    );
    const tokenUsage = Math.max(
      0,
      Math.trunc(
        (aiResult.usage?.input_tokens ?? 0) +
          (aiResult.usage?.output_tokens ?? 0),
      ),
    );

    const now = new Date();

    const { userMessageRow, assistantMessageRow } =
      await this.prisma.$transaction(async (tx) => {
        const createdUserMsg = await tx.aiMessage.create({
          data: {
            sessionId,
            sender: 'user',
            contentJp: userContent,
            usedSuggestionStyle: usedSuggestionStyle || null,
            tokenUsage: 0,
          },
        });

        const createdAssistantMsg = await tx.aiMessage.create({
          data: {
            sessionId,
            sender: 'assistant',
            contentJp: replyJp,
            tokensJson: tokensJson as unknown as Prisma.InputJsonValue,
            suggestionsJson: {
              replyVi,
              suggestedReplies,
            } as unknown as Prisma.InputJsonValue,
            tokenUsage,
          },
        });

        await tx.aiSession.update({
          where: { id: sessionId },
          data: {
            turnCount: { increment: 1 },
          },
        });

        // Quota unit was already reserved atomically before calling FastAPI; record token usage only
        if (tokenUsage > 0) {
          await tx.aiUsageDaily.upsert({
            where: {
              userId_usageDate: {
                userId,
                usageDate,
              },
            },
            create: {
              userId,
              usageDate,
              roleplayTurns: 0,
              totalTokens: tokenUsage,
            },
            update: {
              totalTokens: { increment: tokenUsage },
            },
          });
        }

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

        if (existingProfile) {
          await tx.userProfile.update({
            where: { userId },
            data: {
              totalXp: { increment: AI_ROLEPLAY_XP },
              currentStreak: streak.currentStreak,
              longestStreak: streak.longestStreak,
              streakFreezeCount: streak.streakFreezeCount,
              lastStudyDate: streak.lastStudyDate,
            },
          });
        } else {
          await tx.userProfile.create({
            data: {
              userId,
              displayName: 'Học viên KotoFlow',
              timezone,
              totalXp: AI_ROLEPLAY_XP,
              currentStreak: streak.currentStreak,
              longestStreak: streak.longestStreak,
              streakFreezeCount: streak.streakFreezeCount,
              lastStudyDate: streak.lastStudyDate,
            },
          });
        }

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
            aiTurns: 1,
            xpEarned: AI_ROLEPLAY_XP,
            studySeconds: AI_ROLEPLAY_STUDY_SECONDS,
          },
          update: {
            aiTurns: { increment: 1 },
            xpEarned: { increment: AI_ROLEPLAY_XP },
            studySeconds: { increment: AI_ROLEPLAY_STUDY_SECONDS },
          },
        });

        await tx.xpTransaction.create({
          data: {
            userId,
            sourceType: 'ai_roleplay',
            sourceId: createdAssistantMsg.id,
            xpAmount: AI_ROLEPLAY_XP,
          },
        });

        const activeAiQuests = await tx.questDefinition.findMany({
          where: { metricType: 'ai_turns', isActive: true },
        });
        for (const quest of activeAiQuests) {
          const existingQuest = await tx.userDailyQuest.findUnique({
            where: {
              userId_questId_questDate: {
                userId,
                questId: quest.id,
                questDate: todayDate,
              },
            },
          });
          if (existingQuest) {
            const nextProgress = existingQuest.progressCount + 1;
            await tx.userDailyQuest.update({
              where: { id: existingQuest.id },
              data: {
                progressCount: nextProgress,
                isCompleted:
                  existingQuest.isCompleted || nextProgress >= quest.targetCount,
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
          userMessageRow: createdUserMsg,
          assistantMessageRow: createdAssistantMsg,
        };
      });

    await this.gamificationService.incrementWeeklyXp(userId, AI_ROLEPLAY_XP);
    const quota = await this.getQuota(userId);

    return {
      userMessage: this.serializeMessage(userMessageRow),
      assistantMessage: this.serializeMessage(assistantMessageRow),
      quota,
    };
  }

  async sendMessageJson(
    userId: string,
    sessionId: string,
    dto: SendAiMessageDto,
  ): Promise<AiSendMessageResponseDto> {
    const { session, fastApiPayload } = await this.prepareRoleplayContext(
      userId,
      sessionId,
      dto,
    );

    const reservation = await this.reserveQuotaUnit(userId, 'roleplay_turns');

    let aiResult: FastApiRoleplayResponse;
    try {
      aiResult = await this.callAiNlpPost<FastApiRoleplayResponse>(
        '/internal/ai/roleplay',
        fastApiPayload,
      );
    } catch (err) {
      await this.refundQuotaUnit(
        userId,
        reservation.usageDateStr,
        'roleplay_turns',
      );
      throw err;
    }

    return this.persistRoleplayTurn({
      userId,
      sessionId: session.id,
      userContent: dto.content,
      usedSuggestionStyle: dto.usedSuggestionStyle,
      aiResult,
      usageDate: reservation.usageDate,
    });
  }

  async streamMessageSse(
    userId: string,
    sessionId: string,
    dto: SendAiMessageDto,
    req: Request,
    res: Response,
  ): Promise<void> {
    // 1. Validate session ownership & atomically reserve daily quota BEFORE calling FastAPI
    const { session, fastApiPayload } = await this.prepareRoleplayContext(
      userId,
      sessionId,
      dto,
    );
    const reservation = await this.reserveQuotaUnit(userId, 'roleplay_turns');

    // 2. Connect to upstream FastAPI SSE stream BEFORE setting response headers
    const abortController = new AbortController();
    const timeoutId = setTimeout(
      () => abortController.abort(),
      AI_REQUEST_TIMEOUT_MS,
    );
    let clientClosed = false;
    const onClientClose = () => {
      if (!res.writableEnded) {
        clientClosed = true;
        abortController.abort();
      }
    };
    res.on('close', onClientClose);

    let upstream: globalThis.Response;
    try {
      upstream = await fetch(`${this.getAiNlpUrl()}/internal/ai/roleplay/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          'X-Internal-API-Key': getInternalApiKey(),
        },
        body: JSON.stringify(fastApiPayload),
        signal: abortController.signal,
      });
    } catch (err) {
      clearTimeout(timeoutId);
      res.off('close', onClientClose);
      if (!clientClosed) {
        await this.refundQuotaUnit(
          userId,
          reservation.usageDateStr,
          'roleplay_turns',
        );
      }
      this.logger.error(
        `AI roleplay stream connect failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new ApiException(
        'AI_SERVICE_UNAVAILABLE',
        'Dịch vụ AI Tutor tạm thời gián đoạn. Vui lòng thử lại sau.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    if (!upstream.ok || !upstream.body) {
      clearTimeout(timeoutId);
      res.off('close', onClientClose);
      await this.refundQuotaUnit(
        userId,
        reservation.usageDateStr,
        'roleplay_turns',
      );
      const errBody = await upstream.text().catch(() => '');
      this.logger.error(
        `AI roleplay stream upstream error HTTP ${upstream.status}: ${errBody.slice(0, 300)}`,
      );
      throw new ApiException(
        'AI_SERVICE_UNAVAILABLE',
        'Dịch vụ AI Tutor tạm thời gián đoạn. Vui lòng thử lại sau.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    // 3. Headers are committed from this point onward
    res.status(HttpStatus.OK);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let donePayload: FastApiRoleplayResponse | null = null;

    const handleFrame = (rawFrame: string) => {
      const lines = rawFrame.split(/\r?\n/);
      let eventName = 'message';
      const dataLines: string[] = [];

      for (const line of lines) {
        if (!line || line.startsWith(':')) continue;
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }

      if (dataLines.length === 0) return;
      const dataRaw = dataLines.join('\n');

      if (eventName === 'token') {
        if (!clientClosed && !res.writableEnded) {
          res.write(`event: token\ndata: ${dataRaw}\n\n`);
        }
      } else if (eventName === 'done') {
        try {
          donePayload = JSON.parse(dataRaw) as FastApiRoleplayResponse;
        } catch (parseErr) {
          this.logger.warn(
            `Failed parsing upstream SSE done payload: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`,
          );
        }
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (value) {
          buffer += decoder.decode(value, { stream: !done });
          const frames = buffer.split(/\r?\n\r?\n/);
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            if (frame.trim()) handleFrame(frame);
          }
        }
        if (done) {
          const tail = buffer + decoder.decode();
          if (tail.trim()) {
            for (const frame of tail.split(/\r?\n\r?\n/)) {
              if (frame.trim()) handleFrame(frame);
            }
          }
          break;
        }
      }

      if (!donePayload) {
        if (!clientClosed && !res.writableEnded) {
          res.write(
            `event: error\ndata: ${JSON.stringify({
              code: 'AI_STREAM_INCOMPLETE',
              message: 'Phản hồi AI chưa hoàn tất. Vui lòng thử lại.',
            })}\n\n`,
          );
        }
        return;
      }

      const persisted = await this.persistRoleplayTurn({
        userId,
        sessionId: session.id,
        userContent: dto.content,
        usedSuggestionStyle: dto.usedSuggestionStyle,
        aiResult: donePayload,
        usageDate: reservation.usageDate,
      });

      if (!clientClosed && !res.writableEnded) {
        res.write(`event: done\ndata: ${JSON.stringify(persisted)}\n\n`);
      }
    } catch (err) {
      if (!clientClosed && !res.writableEnded) {
        this.logger.error(
          `AI SSE streaming error: ${err instanceof Error ? err.message : String(err)}`,
        );
        res.write(
          `event: error\ndata: ${JSON.stringify({
            code: 'AI_STREAM_ERROR',
            message: 'Luồng phản hồi AI bị gián đoạn. Vui lòng thử lại.',
          })}\n\n`,
        );
      }
    } finally {
      clearTimeout(timeoutId);
      res.off('close', onClientClose);
      try {
        reader.releaseLock();
      } catch {
        // already released
      }
      if (!res.writableEnded) {
        res.end();
      }
    }
  }

  async gradeWriting(
    userId: string,
    dto: GradeWritingDto,
  ): Promise<AiWritingGradeResponseDto> {
    const normalizedText = normalizeCacheText(dto.text);
    const normalizedTopic = dto.topic ? normalizeCacheText(dto.topic) : '';
    const cacheInput = normalizedTopic
      ? `${dto.jlptLevel}:${normalizedTopic}:${normalizedText}`
      : `${dto.jlptLevel}:${normalizedText}`;
    const cacheKey = `ai:writing:${sha256Hex(cacheInput)}`;

    const cached = await this.aiRedis.getJson<CachedWritingPayload>(cacheKey);
    if (cached) {
      const quota = await this.getQuota(userId);
      return {
        ...cached,
        cached: true,
        quota,
      };
    }

    const reservation = await this.reserveQuotaUnit(userId, 'writing_evals');

    let raw: FastApiWritingGradeResponse;
    try {
      raw = await this.callAiNlpPost<FastApiWritingGradeResponse>(
        '/internal/ai/writing/grade',
        {
          text: dto.text,
          jlpt_level: dto.jlptLevel,
          ...(normalizedTopic ? { topic: normalizedTopic } : {}),
        },
      );
    } catch (err) {
      await this.refundQuotaUnit(
        userId,
        reservation.usageDateStr,
        'writing_evals',
      );
      throw err;
    }

    const mapped: CachedWritingPayload = {
      originalText: raw.original_text ?? dto.text,
      correctedText: raw.corrected_text ?? dto.text,
      score: Math.max(0, Math.min(100, Math.round(Number(raw.score ?? 0)))),
      diffs: (raw.diffs ?? []).map((d) => ({
        original: d.original ?? '',
        corrected: d.corrected ?? '',
        reasonVi: d.reason_vi ?? '',
        category: d.category ?? 'naturalness',
      })),
      overallFeedbackVi: raw.overall_feedback_vi ?? '',
      tokensJson: Array.isArray(raw.tokens_json) ? raw.tokens_json : [],
      mode: raw.mode === 'live' ? 'live' : 'demo_mock',
    };

    const tokenUsage = Math.max(
      0,
      Math.trunc(
        (raw.usage?.input_tokens ?? 0) + (raw.usage?.output_tokens ?? 0),
      ),
    );
    const usageDate = reservation.usageDate;

    await this.prisma.$transaction(async (tx) => {
      if (tokenUsage > 0) {
        await tx.aiUsageDaily.upsert({
          where: {
            userId_usageDate: { userId, usageDate },
          },
          create: {
            userId,
            usageDate,
            writingEvals: 0,
            totalTokens: tokenUsage,
          },
          update: {
            totalTokens: { increment: tokenUsage },
          },
        });
      }

      await tx.aiWritingSubmission.create({
        data: {
          userId,
          jlptLevel: dto.jlptLevel,
          targetGrammar: normalizedTopic ? normalizedTopic.slice(0, 120) : null,
          originalText: mapped.originalText,
          correctedText: mapped.correctedText,
          naturalnessScore: mapped.score,
          feedbackJson: {
            diffs: mapped.diffs,
            overallFeedbackVi: mapped.overallFeedbackVi,
          } as unknown as Prisma.InputJsonValue,
          tokenUsage,
        },
      });
    });

    await this.aiRedis.setJson(cacheKey, mapped, WRITING_CACHE_TTL_SECONDS);
    const quota = await this.getQuota(userId);

    return {
      ...mapped,
      cached: false,
      quota,
    };
  }

  async explainSentence(
    userId: string,
    dto: ExplainSentenceDto,
  ): Promise<AiExplainResponseDto> {
    if (await this.hasActiveStrictExamAttempt(userId)) {
      throw new ForbiddenException({
        code: 'EXAM_STRICT_MODE_BLOCKED',
        message:
          'Không thể dùng AI Giải thích câu khi đang thi thử ở chế độ Nghiêm túc (Strict).',
      });
    }

    const normalizedSentence = normalizeCacheText(dto.sentence);
    const normalizedContext = dto.context ? normalizeCacheText(dto.context) : '';
    const cacheInput = normalizedContext
      ? `${dto.jlptLevel}:${normalizedContext}:${normalizedSentence}`
      : `${dto.jlptLevel}:${normalizedSentence}`;
    const cacheKey = `ai:explain:${sha256Hex(cacheInput)}`;

    const cached = await this.aiRedis.getJson<CachedExplainPayload>(cacheKey);
    if (cached) {
      const quota = await this.getQuota(userId);
      return {
        ...cached,
        cached: true,
        quota,
      };
    }

    const reservation = await this.reserveQuotaUnit(userId, 'explain_calls');

    let raw: FastApiExplainResponse;
    try {
      raw = await this.callAiNlpPost<FastApiExplainResponse>(
        '/internal/ai/explain',
        {
          sentence: dto.sentence,
          jlpt_level: dto.jlptLevel,
          ...(normalizedContext ? { context: normalizedContext } : {}),
        },
      );
    } catch (err) {
      await this.refundQuotaUnit(
        userId,
        reservation.usageDateStr,
        'explain_calls',
      );
      throw err;
    }

    const mapped: CachedExplainPayload = {
      sentence: raw.sentence ?? dto.sentence,
      translationVi: raw.translation_vi ?? '',
      grammarPoints: (raw.grammar_points ?? []).map((g) => ({
        pattern: g.pattern ?? '',
        meaningVi: g.meaning_vi ?? '',
        roleVi: g.role_vi ?? '',
      })),
      nuanceVi: raw.nuance_vi ?? '',
      tokensJson: Array.isArray(raw.tokens_json) ? raw.tokens_json : [],
      mode: raw.mode === 'live' ? 'live' : 'demo_mock',
    };

    const tokenUsage = Math.max(
      0,
      Math.trunc(
        (raw.usage?.input_tokens ?? 0) + (raw.usage?.output_tokens ?? 0),
      ),
    );
    const usageDate = reservation.usageDate;

    if (tokenUsage > 0) {
      await this.prisma.aiUsageDaily.upsert({
        where: {
          userId_usageDate: { userId, usageDate },
        },
        create: {
          userId,
          usageDate,
          explainCalls: 0,
          totalTokens: tokenUsage,
        },
        update: {
          totalTokens: { increment: tokenUsage },
        },
      });
    }

    await this.aiRedis.setJson(cacheKey, mapped, EXPLAIN_CACHE_TTL_SECONDS);
    const quota = await this.getQuota(userId);

    return {
      ...mapped,
      cached: false,
      quota,
    };
  }

  async assistantChat(
    userId: string,
    dto: AssistantChatDto,
  ): Promise<AssistantChatResponseDto> {
    const hasActiveStrict = await this.hasActiveStrictExamAttempt(userId);
    const reservation = await this.reserveQuotaUnit(userId, 'explain_calls');

    let resolvedLevel: AiJlptLevel | undefined = dto.level ?? dto.context?.level;
    if (!resolvedLevel) {
      const profile = await this.prisma.userProfile.findUnique({
        where: { userId },
        select: { currentLevel: true, targetLevel: true },
      });
      resolvedLevel = normalizeJlptLevel(
        profile?.currentLevel || profile?.targetLevel || 'N4',
      );
    }

    const ctx = dto.context;
    const effectiveContext =
      ctx || hasActiveStrict
        ? {
            page_type: hasActiveStrict
              ? 'exam_taking'
              : (ctx?.pageType ?? 'general'),
            ...(ctx?.title ? { title: ctx.title } : {}),
            ...(ctx?.level ? { level: ctx.level } : {}),
            ...(ctx?.sectionName ? { section_name: ctx.sectionName } : {}),
            ...(ctx?.questionNumber !== undefined
              ? { question_number: ctx.questionNumber }
              : {}),
            ...(ctx?.questionPrompt
              ? { question_prompt: ctx.questionPrompt }
              : {}),
            ...(ctx?.passage ? { passage: ctx.passage } : {}),
            ...(ctx?.options && ctx.options.length > 0
              ? {
                  options: ctx.options.map((opt) => ({
                    key: opt.key,
                    text: opt.text,
                  })),
                }
              : {}),
            ...(ctx?.userAnswer !== undefined
              ? { user_answer: ctx.userAnswer }
              : {}),
            // Anti-cheat: during active strict exam, NEVER pass correctAnswer and ALWAYS force spoiler_safe=true
            ...(!hasActiveStrict && ctx?.correctAnswer !== undefined
              ? { correct_answer: ctx.correctAnswer }
              : {}),
            ...(hasActiveStrict
              ? { spoiler_safe: true }
              : ctx?.spoilerSafe !== undefined
                ? { spoiler_safe: ctx.spoilerSafe }
                : {}),
          }
        : undefined;

    const fastApiPayload = {
      message: dto.message,
      level: resolvedLevel,
      history: (dto.history ?? []).slice(-12).map((item) => ({
        role: item.role,
        content: item.content,
      })),
      ...(effectiveContext ? { context: effectiveContext } : {}),
    };

    let raw: FastApiAssistantChatResponse;
    try {
      raw = await this.callAiNlpPost<FastApiAssistantChatResponse>(
        '/internal/ai/assistant/chat',
        fastApiPayload,
      );
    } catch (err) {
      await this.refundQuotaUnit(
        userId,
        reservation.usageDateStr,
        'explain_calls',
      );
      throw err;
    }

    const tokenUsage = Math.max(
      0,
      Math.trunc(
        (raw.usage?.input_tokens ?? 0) + (raw.usage?.output_tokens ?? 0),
      ),
    );
    const usageDate = reservation.usageDate;

    if (tokenUsage > 0) {
      await this.prisma.aiUsageDaily.upsert({
        where: {
          userId_usageDate: { userId, usageDate },
        },
        create: {
          userId,
          usageDate,
          explainCalls: 0,
          totalTokens: tokenUsage,
        },
        update: {
          totalTokens: { increment: tokenUsage },
        },
      });
    }

    const quota = await this.getQuota(userId);
    const aiMode: 'live' | 'demo' = raw.ai_mode === 'live' ? 'live' : 'demo';
    const suggestions = Array.isArray(raw.suggestions)
      ? raw.suggestions
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter((item) => item.length > 0)
          .slice(0, 4)
      : [];

    return {
      reply:
        (raw.reply || '').trim() ||
        'Xin lỗi, mình chưa nhận được câu trả lời rõ ràng. Bạn thử hỏi lại cụ thể hơn nhé!',
      suggestions,
      spoilerProtected: hasActiveStrict ? true : Boolean(raw.spoiler_protected),
      aiMode,
      provider:
        typeof raw.provider === 'string' && raw.provider.trim().length > 0
          ? raw.provider.trim()
          : aiMode,
      quota: {
        used: quota.usedToday,
        limit: quota.dailyLimit,
        remaining: quota.remaining,
      },
    };
  }

  private async callAiNlpPost<T>(path: string, payload: unknown): Promise<T> {
    const url = `${this.getAiNlpUrl()}${path}`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-API-Key': getInternalApiKey(),
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(AI_REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new Error(`FastAPI HTTP ${response.status}: ${errBody.slice(0, 300)}`);
      }

      return (await response.json()) as T;
    } catch (err) {
      this.logger.error(
        `AI-NLP POST ${path} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      const isTimeout =
        err instanceof Error &&
        (err.name === 'TimeoutError' || err.name === 'AbortError');
      if (isTimeout) {
        throw new ApiException(
          'AI_SERVICE_TIMEOUT',
          'Trợ lý AI phản hồi quá thời gian quy định. Vui lòng thử lại sau.',
          HttpStatus.GATEWAY_TIMEOUT,
        );
      }
      throw new ApiException(
        'AI_SERVICE_UNAVAILABLE',
        'Dịch vụ AI Tutor tạm thời gián đoạn. Vui lòng thử lại sau.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }
}
