import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, SrsCard, SrsDeck } from '@prisma/client';
import type { SrsCardState } from '@kotoflow/shared-types';
import { computeNextStreak, getDateStringInTimezone, getLocalDateForDb } from '../common/date.util';
import { ApiException } from '../common/http-exception.filter';
import { signMediaUrl } from '../common/media-signer';
import { GamificationService } from '../gamification/gamification.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateCardDto,
  CreateDeckDto,
  DeleteDeckMode,
  DeleteDeckQueryDto,
  GetDueCardsQueryDto,
  ListCardsQueryDto,
  MoveCardsDto,
  ReviewCardDto,
  UpdateCardDto,
  UpdateDeckDto,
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
const MAX_DUE_QUEUE_FETCH = 200;
const DEFAULT_DAILY_NEW_CARDS = 15;
const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';
const MAX_SINGLE_CARD_STUDY_SECONDS = 300;
const PREMATURE_REVIEW_GRACE_MS = 60_000;
const IDEMPOTENCY_LOCK_TTL_SECONDS = 30;
export const SRS_MAX_DECKS_PER_USER = 100;
export const SRS_MAX_CARDS_PER_USER = 10_000;
const SRS_DAILY_XP_CAP = 300;
const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9_.:-]{1,64}$/;

export interface SerializedSrsDeck {
  id: string;
  name: string;
  isDefault: boolean;
  requestRetention: number;
  sourceType: string | null;
  sourceRefId: string | null;
  cardCount: number;
  dueCount: number;
  newCount: number;
  learningCount: number;
  reviewCount: number;
  leechCount: number;
  createdAt: string;
}

export interface FindOrCreateTypedDeckInput {
  sourceType: string;
  sourceRefId: string;
  defaultName: string;
  customName?: string;
  requestRetention?: number;
}

export interface DeleteDeckResult {
  deleted: boolean;
  id: string;
  movedCardsCount: number;
  deletedCardsCount: number;
  targetDeckId: string | null;
}

export interface MoveCardsResult {
  movedCount: number;
  targetDeckId: string;
  targetDeckName: string;
}

interface DeckMetricsRow {
  id: string;
  name: string;
  isDefault: boolean;
  requestRetention: number;
  sourceType: string | null;
  sourceRefId: string | null;
  createdAt: Date | string;
  cardCount: number;
  dueCount: number;
  newCount: number;
  learningCount: number;
  reviewCount: number;
  leechCount: number;
}

function clampDeckRetention(retention?: number | null): number {
  if (typeof retention !== 'number' || Number.isNaN(retention)) {
    return DEFAULT_REQUEST_RETENTION;
  }
  return Math.min(0.97, Math.max(0.7, clampRequestRetention(retention)));
}

function serializeDeckRow(row: DeckMetricsRow): SerializedSrsDeck {
  return {
    id: row.id,
    name: row.name,
    isDefault: Boolean(row.isDefault),
    requestRetention: Number(Number(row.requestRetention).toFixed(2)),
    sourceType: row.sourceType ?? null,
    sourceRefId: row.sourceRefId ?? null,
    cardCount: Number(row.cardCount ?? 0),
    dueCount: Number(row.dueCount ?? 0),
    newCount: Number(row.newCount ?? 0),
    learningCount: Number(row.learningCount ?? 0),
    reviewCount: Number(row.reviewCount ?? 0),
    leechCount: Number(row.leechCount ?? 0),
    createdAt:
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : new Date(row.createdAt).toISOString(),
  };
}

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

function normalizeCardAudioUrl(raw?: string | null): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase().startsWith('/media/exams/')) {
    return trimmed.split(/[?#]/, 1)[0];
  }
  return trimmed;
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
    audioUrl: signMediaUrl(card.audioUrl),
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
    private readonly gamificationService: GamificationService,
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

  private async resolveUniqueDeckName(
    userId: string,
    desiredName: string,
  ): Promise<string> {
    const baseName = desiredName.trim().slice(0, 120) || 'Bộ thẻ mới';
    const existing = await this.prisma.srsDeck.findFirst({
      where: {
        userId,
        name: { equals: baseName, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (!existing) return baseName;

    for (let suffix = 2; suffix <= 50; suffix += 1) {
      const suffixTag = ` (${suffix})`;
      const candidate = `${baseName.slice(0, 120 - suffixTag.length)}${suffixTag}`;
      const conflict = await this.prisma.srsDeck.findFirst({
        where: {
          userId,
          name: { equals: candidate, mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (!conflict) return candidate;
    }

    return `${baseName.slice(0, 110)} (${Date.now().toString().slice(-6)})`;
  }

  async findOrCreateTypedDeck(
    userId: string,
    input: FindOrCreateTypedDeckInput,
  ): Promise<{ deck: SrsDeck; created: boolean }> {
    const sourceType = input.sourceType.trim().slice(0, 20);
    const sourceRefId = input.sourceRefId.trim().slice(0, 100);
    const trimmedCustom = input.customName?.trim()
      ? input.customName.trim().slice(0, 120)
      : null;

    const existing = await this.prisma.srsDeck.findFirst({
      where: {
        userId,
        sourceType,
        sourceRefId,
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

    // Ensure the user has a primary default deck before creating a typed auto-deck
    await this.ensureDefaultDeck(userId);
    await this.assertDeckCapacity(userId);

    const desiredName = (trimmedCustom || input.defaultName.trim()).slice(0, 120);
    const uniqueName = await this.resolveUniqueDeckName(userId, desiredName);

    const deck = await this.prisma.srsDeck.create({
      data: {
        userId,
        name: uniqueName,
        isDefault: false,
        requestRetention: clampDeckRetention(input.requestRetention),
        sourceType,
        sourceRefId,
      },
    });

    return { deck, created: true };
  }

  async findOrCreateExamNotesDeck(
    userId: string,
    exam: { id: string; title: string; slug?: string | null },
    customName?: string,
  ): Promise<{ deck: SrsDeck; created: boolean }> {
    return this.findOrCreateTypedDeck(userId, {
      sourceType: 'exam_notes',
      sourceRefId: exam.id,
      defaultName: `Sổ từ: ${exam.title}`.slice(0, 120),
      customName,
    });
  }

  private async resolveAutoDeckForSourceType(
    userId: string,
    sourceType: string,
  ): Promise<SrsDeck> {
    const normalized = sourceType.trim().toLowerCase();

    if (
      normalized === 'dictionary' ||
      normalized === 'vocab' ||
      normalized === 'kanji'
    ) {
      const { deck } = await this.findOrCreateTypedDeck(userId, {
        sourceType: 'dictionary_deck',
        sourceRefId: 'dictionary',
        defaultName: 'Từ vựng Từ điển',
      });
      return deck;
    }

    if (normalized === 'reading') {
      const { deck } = await this.findOrCreateTypedDeck(userId, {
        sourceType: 'reading_deck',
        sourceRefId: 'reading',
        defaultName: 'Từ vựng Bài đọc',
      });
      return deck;
    }

    if (
      normalized === 'ai' ||
      normalized === 'ai_roleplay' ||
      normalized === 'ai_writing'
    ) {
      const { deck } = await this.findOrCreateTypedDeck(userId, {
        sourceType: 'ai_deck',
        sourceRefId: 'ai',
        defaultName: 'Từ vựng AI Tutor',
      });
      return deck;
    }

    return this.ensureDefaultDeck(userId);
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

  private async getDeckWithMetrics(
    userId: string,
    deckId: string,
  ): Promise<SerializedSrsDeck | null> {
    const now = new Date();
    const rows = await this.prisma.$queryRaw<DeckMetricsRow[]>(Prisma.sql`
      SELECT
        d.id,
        d.name,
        d.is_default AS "isDefault",
        d.request_retention AS "requestRetention",
        d.source_type AS "sourceType",
        d.source_ref_id AS "sourceRefId",
        d.created_at AS "createdAt",
        COUNT(c.id)::int AS "cardCount",
        COUNT(c.id) FILTER (
          WHERE c.is_suspended = false
            AND (c.state = 0 OR (c.state IN (1, 2, 3) AND c.due <= ${now}))
        )::int AS "dueCount",
        COUNT(c.id) FILTER (WHERE c.state = 0)::int AS "newCount",
        COUNT(c.id) FILTER (WHERE c.state IN (1, 3))::int AS "learningCount",
        COUNT(c.id) FILTER (WHERE c.state = 2)::int AS "reviewCount",
        COUNT(c.id) FILTER (WHERE c.is_leech = true)::int AS "leechCount"
      FROM srs_decks d
      LEFT JOIN srs_cards c
        ON c.deck_id = d.id AND c.user_id = d.user_id
      WHERE d.user_id = ${userId}::uuid AND d.id = ${deckId}::uuid
      GROUP BY
        d.id,
        d.name,
        d.is_default,
        d.request_retention,
        d.source_type,
        d.source_ref_id,
        d.created_at
      LIMIT 1
    `);

    return rows[0] ? serializeDeckRow(rows[0]) : null;
  }

  async listDecks(userId: string): Promise<SerializedSrsDeck[]> {
    await this.ensureDefaultDeck(userId);
    const now = new Date();

    const rows = await this.prisma.$queryRaw<DeckMetricsRow[]>(Prisma.sql`
      SELECT
        d.id,
        d.name,
        d.is_default AS "isDefault",
        d.request_retention AS "requestRetention",
        d.source_type AS "sourceType",
        d.source_ref_id AS "sourceRefId",
        d.created_at AS "createdAt",
        COUNT(c.id)::int AS "cardCount",
        COUNT(c.id) FILTER (
          WHERE c.is_suspended = false
            AND (c.state = 0 OR (c.state IN (1, 2, 3) AND c.due <= ${now}))
        )::int AS "dueCount",
        COUNT(c.id) FILTER (WHERE c.state = 0)::int AS "newCount",
        COUNT(c.id) FILTER (WHERE c.state IN (1, 3))::int AS "learningCount",
        COUNT(c.id) FILTER (WHERE c.state = 2)::int AS "reviewCount",
        COUNT(c.id) FILTER (WHERE c.is_leech = true)::int AS "leechCount"
      FROM srs_decks d
      LEFT JOIN srs_cards c
        ON c.deck_id = d.id AND c.user_id = d.user_id
      WHERE d.user_id = ${userId}::uuid
      GROUP BY
        d.id,
        d.name,
        d.is_default,
        d.request_retention,
        d.source_type,
        d.source_ref_id,
        d.created_at
      ORDER BY
        d.is_default DESC,
        (CASE WHEN d.source_type IS NULL THEN 0 ELSE 1 END) ASC,
        d.created_at DESC
      LIMIT ${SRS_MAX_DECKS_PER_USER}
    `);

    return rows.map((row) => serializeDeckRow(row));
  }

  async assertDeckCapacity(
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const client = tx ?? this.prisma;
    const deckCount = await client.srsDeck.count({ where: { userId } });
    if (deckCount >= SRS_MAX_DECKS_PER_USER) {
      throw new ApiException(
        'SRS_DECK_LIMIT',
        `Bạn đã đạt giới hạn tối đa ${SRS_MAX_DECKS_PER_USER} bộ thẻ SRS. Vui lòng xóa bớt bộ thẻ cũ trước khi tạo mới.`,
        HttpStatus.BAD_REQUEST,
        { limit: SRS_MAX_DECKS_PER_USER },
      );
    }
  }

  async assertCardCapacity(
    userId: string,
    additionalCount = 1,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const client = tx ?? this.prisma;
    const needed = Math.max(1, additionalCount);
    const cardCount = await client.srsCard.count({ where: { userId } });
    if (cardCount >= SRS_MAX_CARDS_PER_USER || cardCount + needed > SRS_MAX_CARDS_PER_USER) {
      throw new ApiException(
        'SRS_CARD_LIMIT',
        `Bạn đã đạt giới hạn tối đa ${SRS_MAX_CARDS_PER_USER.toLocaleString('vi-VN')} thẻ SRS. Vui lòng xóa bớt thẻ cũ trước khi thêm mới.`,
        HttpStatus.BAD_REQUEST,
        { limit: SRS_MAX_CARDS_PER_USER, currentCount: cardCount },
      );
    }
  }

  async createDeck(userId: string, dto: CreateDeckDto): Promise<SerializedSrsDeck> {
    const trimmedName = (dto.name ?? '').trim();
    if (!trimmedName || trimmedName.length > 120) {
      throw new ApiException(
        'VALIDATION_ERROR',
        'Tên bộ thẻ phải từ 1 đến 120 ký tự',
        HttpStatus.BAD_REQUEST,
      );
    }

    await this.ensureDefaultDeck(userId);
    await this.assertDeckCapacity(userId);

    const duplicate = await this.prisma.srsDeck.findFirst({
      where: {
        userId,
        name: { equals: trimmedName, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ApiException(
        'SRS_DECK_EXISTS',
        'Tên bộ thẻ đã tồn tại, vui lòng chọn tên khác',
        HttpStatus.CONFLICT,
        { existingDeckId: duplicate.id },
      );
    }

    const retention = clampDeckRetention(dto.requestRetention);

    const deck = await this.prisma.srsDeck.create({
      data: {
        userId,
        name: trimmedName,
        isDefault: false,
        requestRetention: retention,
        sourceType: null,
        sourceRefId: null,
      },
    });

    return {
      id: deck.id,
      name: deck.name,
      isDefault: deck.isDefault,
      requestRetention: Number(deck.requestRetention.toFixed(2)),
      sourceType: deck.sourceType,
      sourceRefId: deck.sourceRefId,
      cardCount: 0,
      dueCount: 0,
      newCount: 0,
      learningCount: 0,
      reviewCount: 0,
      leechCount: 0,
      createdAt: deck.createdAt.toISOString(),
    };
  }

  async updateDeck(
    userId: string,
    deckId: string,
    dto: UpdateDeckDto,
  ): Promise<SerializedSrsDeck> {
    if (!isValidUuid(deckId)) {
      throw new ApiException(
        'SRS_001',
        'Không tìm thấy bộ thẻ hoặc bộ thẻ không thuộc người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    const existing = await this.prisma.srsDeck.findFirst({
      where: { id: deckId, userId },
      select: { id: true, name: true },
    });

    if (!existing) {
      throw new ApiException(
        'SRS_001',
        'Không tìm thấy bộ thẻ hoặc bộ thẻ không thuộc người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    const data: Prisma.SrsDeckUpdateInput = {};

    if (dto.name !== undefined) {
      const trimmedName = dto.name.trim();
      if (!trimmedName || trimmedName.length > 120) {
        throw new ApiException(
          'VALIDATION_ERROR',
          'Tên bộ thẻ phải từ 1 đến 120 ký tự',
          HttpStatus.BAD_REQUEST,
        );
      }

      const duplicate = await this.prisma.srsDeck.findFirst({
        where: {
          userId,
          id: { not: existing.id },
          name: { equals: trimmedName, mode: 'insensitive' },
        },
        select: { id: true },
      });

      if (duplicate) {
        throw new ApiException(
          'SRS_DECK_EXISTS',
          'Tên bộ thẻ đã tồn tại, vui lòng chọn tên khác',
          HttpStatus.CONFLICT,
          { existingDeckId: duplicate.id },
        );
      }

      data.name = trimmedName;
    }

    if (dto.requestRetention !== undefined) {
      data.requestRetention = clampDeckRetention(dto.requestRetention);
    }

    if (Object.keys(data).length > 0) {
      await this.prisma.srsDeck.update({
        where: { id: existing.id },
        data,
      });
    }

    const hydrated = await this.getDeckWithMetrics(userId, existing.id);
    if (!hydrated) {
      throw new ApiException(
        'SRS_001',
        'Không tìm thấy bộ thẻ hoặc bộ thẻ không thuộc người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    return hydrated;
  }

  async deleteDeck(
    userId: string,
    deckId: string,
    query: DeleteDeckQueryDto,
  ): Promise<DeleteDeckResult> {
    if (!isValidUuid(deckId)) {
      throw new ApiException(
        'SRS_001',
        'Không tìm thấy bộ thẻ hoặc bộ thẻ không thuộc người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    const deck = await this.prisma.srsDeck.findFirst({
      where: { id: deckId, userId },
      select: { id: true, isDefault: true },
    });

    if (!deck) {
      throw new ApiException(
        'SRS_001',
        'Không tìm thấy bộ thẻ hoặc bộ thẻ không thuộc người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    if (deck.isDefault) {
      throw new ApiException(
        'CANNOT_DELETE_DEFAULT_DECK',
        'Không thể xóa bộ thẻ mặc định',
        HttpStatus.BAD_REQUEST,
      );
    }

    const mode: DeleteDeckMode = query.mode ?? 'move';

    return this.prisma.$transaction(async (tx) => {
      if (mode === 'delete_cards') {
        const deletedCards = await tx.srsCard.deleteMany({
          where: { deckId: deck.id, userId },
        });
        await tx.srsDeck.delete({
          where: { id: deck.id },
        });
        return {
          deleted: true,
          id: deck.id,
          movedCardsCount: 0,
          deletedCardsCount: deletedCards.count,
          targetDeckId: null,
        };
      }

      let resolvedTargetDeckId: string;

      if (query.targetDeckId) {
        if (query.targetDeckId === deck.id) {
          throw new ApiException(
            'INVALID_TARGET_DECK',
            'Bộ thẻ đích không được trùng với bộ thẻ đang xóa',
            HttpStatus.BAD_REQUEST,
          );
        }

        const targetDeck = await tx.srsDeck.findFirst({
          where: { id: query.targetDeckId, userId },
          select: { id: true },
        });
        if (!targetDeck) {
          throw new ApiException(
            'SRS_001',
            'Không tìm thấy bộ thẻ đích hoặc bộ thẻ không thuộc người dùng',
            HttpStatus.NOT_FOUND,
          );
        }
        resolvedTargetDeckId = targetDeck.id;
      } else {
        let fallbackDeck = await tx.srsDeck.findFirst({
          where: { userId, isDefault: true, id: { not: deck.id } },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        });
        if (!fallbackDeck) {
          fallbackDeck = await tx.srsDeck.findFirst({
            where: { userId, id: { not: deck.id } },
            orderBy: { createdAt: 'asc' },
            select: { id: true },
          });
        }
        if (!fallbackDeck) {
          fallbackDeck = await tx.srsDeck.create({
            data: {
              userId,
              name: 'Bộ thẻ chính JLPT N5–N2',
              isDefault: true,
              requestRetention: DEFAULT_REQUEST_RETENTION,
            },
            select: { id: true },
          });
        }
        resolvedTargetDeckId = fallbackDeck.id;
      }

      const moved = await tx.srsCard.updateMany({
        where: { deckId: deck.id, userId },
        data: { deckId: resolvedTargetDeckId },
      });

      await tx.srsDeck.delete({
        where: { id: deck.id },
      });

      return {
        deleted: true,
        id: deck.id,
        movedCardsCount: moved.count,
        deletedCardsCount: 0,
        targetDeckId: resolvedTargetDeckId,
      };
    });
  }

  async moveCards(userId: string, dto: MoveCardsDto): Promise<MoveCardsResult> {
    const targetDeck = await this.prisma.srsDeck.findFirst({
      where: { id: dto.targetDeckId, userId },
      select: { id: true, name: true },
    });

    if (!targetDeck) {
      throw new ApiException(
        'SRS_001',
        'Không tìm thấy bộ thẻ đích hoặc bộ thẻ không thuộc người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    const uniqueCardIds = Array.from(new Set(dto.cardIds));

    const result = await this.prisma.srsCard.updateMany({
      where: {
        id: { in: uniqueCardIds },
        userId,
      },
      data: {
        deckId: targetDeck.id,
      },
    });

    if (result.count === 0) {
      throw new ApiException(
        'SRS_001',
        'Không tìm thấy thẻ hoặc thẻ không thuộc người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    return {
      movedCount: result.count,
      targetDeckId: targetDeck.id,
      targetDeckName: targetDeck.name,
    };
  }

  async getDueQueue(userId: string, query: GetDueCardsQueryDto) {
    const now = new Date();
    const limit = Math.min(
      MAX_DUE_QUEUE_FETCH,
      Math.max(1, query.limit ?? DEFAULT_DUE_LIMIT),
    );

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

    const [
      newReviewedToday,
      dueStateCounts,
      totalNewAvailable,
      learningAndRelearningCards,
      reviewCards,
    ] = await Promise.all([
      this.prisma.srsReviewLog.count({
        where: {
          userId,
          stateBefore: 0,
          reviewedAt: { gte: startOfTodayUtc },
        },
      }),
      this.prisma.srsCard.groupBy({
        by: ['state'],
        where: {
          ...baseWhere,
          state: { in: [1, 2, 3] },
          due: { lte: now },
        },
        _count: { _all: true },
      }),
      this.prisma.srsCard.count({
        where: {
          ...baseWhere,
          state: 0,
        },
      }),
      this.prisma.srsCard.findMany({
        where: {
          ...baseWhere,
          state: { in: [1, 3] },
          due: { lte: now },
        },
        orderBy: { due: 'asc' },
        take: MAX_DUE_QUEUE_FETCH,
        include: { deck: { select: { requestRetention: true } } },
      }),
      this.prisma.srsCard.findMany({
        where: {
          ...baseWhere,
          state: 2,
          due: { lte: now },
        },
        orderBy: { due: 'asc' },
        take: MAX_DUE_QUEUE_FETCH,
        include: { deck: { select: { requestRetention: true } } },
      }),
    ]);

    const globalNewRemainingToday = Math.max(0, dailyNewCards - newReviewedToday);
    const newAllowance = query.ignoreNewLimit ? limit : globalNewRemainingToday;
    const effectiveNewTake = Math.min(MAX_DUE_QUEUE_FETCH, newAllowance);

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

    let learningCount = 0;
    let reviewCount = 0;
    let relearningCount = 0;
    for (const row of dueStateCounts) {
      if (row.state === 1) learningCount = row._count._all;
      else if (row.state === 2) reviewCount = row._count._all;
      else if (row.state === 3) relearningCount = row._count._all;
    }

    const newCount = Math.min(totalNewAvailable, newAllowance);
    const totalDue = learningCount + relearningCount + reviewCount + newCount;

    const newRemainingToday = query.ignoreNewLimit
      ? Math.max(globalNewRemainingToday, newCount)
      : globalNewRemainingToday;

    // Priority order: due Learning/Relearning -> due Review -> capped New
    const combined = [...learningAndRelearningCards, ...reviewCards, ...newCards];
    const sliced = combined.slice(0, limit);

    const cards = sliced.map((cardWithDeck) => {
      const { deck, ...card } = cardWithDeck;
      const previews = this.fsrsEngine.previewIntervals(card, deck.requestRetention, now);
      return serializeCard(card, previews);
    });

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
        totalDue,
        newRemainingToday,
        learningCount: learningCount + relearningCount,
        reviewCount,
        newCount,
      },
    };
  }

  async createCard(userId: string, dto: CreateCardDto) {
    const sourceType = (dto.sourceType || 'custom').trim();
    const sourceRefId = dto.sourceRefId?.trim() ? dto.sourceRefId.trim() : null;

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
    }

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

    if (!targetDeckId) {
      const routedDeck = await this.resolveAutoDeckForSourceType(
        userId,
        sourceType,
      );
      targetDeckId = routedDeck.id;
    }

    await this.assertCardCapacity(userId, 1);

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
          audioUrl: normalizeCardAudioUrl(dto.audioUrl),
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

    const rawIdemKey = idempotencyKey?.trim();
    if (rawIdemKey && !IDEMPOTENCY_KEY_REGEX.test(rawIdemKey)) {
      throw new ApiException(
        'INVALID_IDEMPOTENCY_KEY',
        'Idempotency-Key không hợp lệ (tối đa 64 ký tự chữ, số, _, ., :, -).',
        HttpStatus.BAD_REQUEST,
      );
    }
    const normalizedIdemKey = rawIdemKey || undefined;
    let lockKey: string | null = null;

    if (normalizedIdemKey) {
      const cached = await this.redis.getIdempotent<ReviewResponsePayload>(
        userId,
        normalizedIdemKey,
      );
      if (cached) {
        return cached;
      }

      const candidateLockKey = this.redis.buildIdempotencyLockKey(
        userId,
        normalizedIdemKey,
      );
      const acquired = await this.redis.acquireIdempotencyLock(
        candidateLockKey,
        IDEMPOTENCY_LOCK_TTL_SECONDS,
      );

      if (!acquired) {
        // Brief check in case the in-flight request just finished and cached its response
        for (let attempt = 0; attempt < 2; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 120));
          const settled = await this.redis.getIdempotent<ReviewResponsePayload>(
            userId,
            normalizedIdemKey,
          );
          if (settled) {
            return settled;
          }
        }
        throw new ApiException(
          'SRS_REVIEW_IN_PROGRESS',
          'Yêu cầu ôn tập thẻ này đang được xử lý, vui lòng thử lại sau giây lát',
          HttpStatus.CONFLICT,
        );
      }

      lockKey = candidateLockKey;

      // Re-check cache once lock is acquired in case another request completed just before lock acquisition
      const cachedAfterLock = await this.redis.getIdempotent<ReviewResponsePayload>(
        userId,
        normalizedIdemKey,
      );
      if (cachedAfterLock) {
        await this.redis.releaseIdempotencyLock(lockKey);
        return cachedAfterLock;
      }
    }

    const rawDurationMs = dto.durationMs ?? null;
    const studySeconds = Math.min(
      MAX_SINGLE_CARD_STUDY_SECONDS,
      Math.max(1, Math.round((rawDurationMs ?? 3000) / 1000)),
    );

    try {
      const txResult = await this.prisma.$transaction(async (tx) => {
        // 0. Lock the srs_cards row to prevent concurrent lost updates
        const lockedRows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT id
          FROM srs_cards
          WHERE id = ${cardId}::uuid AND user_id = ${userId}::uuid
          FOR UPDATE
        `);

        if (lockedRows.length === 0) {
          throw new ApiException(
            'SRS_001',
            'Không tìm thấy thẻ hoặc thẻ không thuộc người dùng',
            HttpStatus.NOT_FOUND,
          );
        }

        // Re-read card state inside the transaction after acquiring FOR UPDATE lock
        const cardWithDeck = await tx.srsCard.findFirst({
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
        const isSuspendedReview = cardWithDeck.isSuspended;
        const isPrematureFutureReview =
          cardWithDeck.reps > 0 &&
          cardWithDeck.due.getTime() > now.getTime() + PREMATURE_REVIEW_GRACE_MS;
        const eligibleForXp = !isSuspendedReview && !isPrematureFutureReview;
        const rawXpEarned = eligibleForXp ? (dto.rating >= 2 ? 5 : 2) : 0;

        const scheduled = this.fsrsEngine.scheduleReview(
          cardWithDeck,
          dto.rating,
          cardWithDeck.deck.requestRetention,
          now,
        );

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

        // 3. Load user profile; only award XP, streak, and quest progress for eligible reviews
        let xpEarned = 0;
        let totalXp = 0;
        let streakUpdated = false;
        let currentStreak = 0;

        if (eligibleForXp) {
          // Ensure profile exists and lock row so daily SRS XP cap is race-free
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

          const existingProfile = await tx.userProfile.findUniqueOrThrow({
            where: { userId },
          });

          const timezone = existingProfile.timezone || DEFAULT_TIMEZONE;
          const todayDate = getLocalDateForDb(timezone, now);
          const startOfTodayUtc = getStartOfLocalDayUtc(timezone, now, 0);

          const todaySrsXpAgg = await tx.xpTransaction.aggregate({
            where: {
              userId,
              sourceType: 'srs',
              createdAt: { gte: startOfTodayUtc },
            },
            _sum: { xpAmount: true },
          });
          const srsXpToday = todaySrsXpAgg._sum.xpAmount ?? 0;
          const remainingDailyXp = Math.max(0, SRS_DAILY_XP_CAP - srsXpToday);
          xpEarned = Math.min(rawXpEarned, remainingDailyXp);

          const streak = computeNextStreak({
            lastStudyDate: existingProfile.lastStudyDate,
            currentStreak: existingProfile.currentStreak,
            longestStreak: existingProfile.longestStreak,
            streakFreezeCount: existingProfile.streakFreezeCount,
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

          totalXp = updatedProfile.totalXp;
          streakUpdated = streak.streakUpdated;
          currentStreak = streak.currentStreak;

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
              ...(xpEarned > 0 ? { xpEarned: { increment: xpEarned } } : {}),
              studySeconds: { increment: studySeconds },
            },
          });

          // 5. Append immutable XP transaction when XP was actually earned
          if (xpEarned > 0) {
            await tx.xpTransaction.create({
              data: {
                userId,
                sourceType: 'srs',
                sourceId: reviewLog.id.toString(),
                xpAmount: xpEarned,
              },
            });
          }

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
        } else {
          const existingProfile = await tx.userProfile.findUnique({
            where: { userId },
            select: { totalXp: true, currentStreak: true },
          });
          totalXp = existingProfile?.totalXp ?? 0;
          currentStreak = existingProfile?.currentStreak ?? 0;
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
            streakUpdated,
            currentStreak,
            totalXp,
          },
        };
      });

      if (txResult.gamification.xpEarned > 0) {
        await this.gamificationService.incrementWeeklyXp(
          userId,
          txResult.gamification.xpEarned,
        );
      }

      if (normalizedIdemKey) {
        await this.redis.setIdempotent(userId, normalizedIdemKey, txResult);
      }

      return txResult;
    } finally {
      if (lockKey) {
        await this.redis.releaseIdempotencyLock(lockKey);
      }
    }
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
    if (query.leechOnly === true) {
      andFilters.push({ isLeech: true });
    } else if (query.leech !== undefined) {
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
      data.audioUrl = normalizeCardAudioUrl(dto.audioUrl);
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

  async resetLeech(userId: string, cardId: string): Promise<SerializedSrsCard> {
    if (!isValidUuid(cardId)) {
      throw new ApiException(
        'SRS_001',
        'Không tìm thấy thẻ hoặc thẻ không thuộc người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    const existing = await this.prisma.srsCard.findFirst({
      where: { id: cardId, userId },
      select: { id: true, isLeech: true },
    });

    if (!existing) {
      throw new ApiException(
        'SRS_001',
        'Không tìm thấy thẻ hoặc thẻ không thuộc người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    if (!existing.isLeech) {
      throw new BadRequestException('Thẻ này không ở trạng thái Leech.');
    }

    const updated = await this.prisma.srsCard.update({
      where: { id: existing.id },
      data: {
        isLeech: false,
        lapses: 0,
        isSuspended: false,
        state: 0,
        due: new Date(),
        stability: 0,
        difficulty: 0,
        elapsedDays: 0,
        scheduledDays: 0,
        reps: 0,
        lastReview: null,
      },
    });

    return serializeCard(updated);
  }

  async getStats(userId: string) {
    const now = new Date();
    const { dailyNewCards, timezone } = await this.getUserStudyContext(userId);
    const dayStarts: Date[] = [];
    for (let offset = 0; offset <= 7; offset += 1) {
      dayStarts.push(getStartOfLocalDayUtc(timezone, now, offset));
    }
    const startOfTodayUtc = dayStarts[0];
    const endOfForecastUtc = dayStarts[7];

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
      forecastRows,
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
      this.prisma.$queryRaw<
        Array<{
          d0: number;
          d1: number;
          d2: number;
          d3: number;
          d4: number;
          d5: number;
          d6: number;
        }>
      >(Prisma.sql`
        SELECT
          COUNT(*) FILTER (WHERE due < ${dayStarts[1]})::int AS d0,
          COUNT(*) FILTER (WHERE due >= ${dayStarts[1]} AND due < ${dayStarts[2]})::int AS d1,
          COUNT(*) FILTER (WHERE due >= ${dayStarts[2]} AND due < ${dayStarts[3]})::int AS d2,
          COUNT(*) FILTER (WHERE due >= ${dayStarts[3]} AND due < ${dayStarts[4]})::int AS d3,
          COUNT(*) FILTER (WHERE due >= ${dayStarts[4]} AND due < ${dayStarts[5]})::int AS d4,
          COUNT(*) FILTER (WHERE due >= ${dayStarts[5]} AND due < ${dayStarts[6]})::int AS d5,
          COUNT(*) FILTER (WHERE due >= ${dayStarts[6]} AND due < ${endOfForecastUtc})::int AS d6
        FROM srs_cards
        WHERE user_id = ${userId}::uuid
          AND is_suspended = false
          AND state IN (1, 2, 3)
          AND due < ${endOfForecastUtc}
      `),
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
    const row = forecastRows[0];
    const bucketCounts = [
      Number(row?.d0 ?? 0),
      Number(row?.d1 ?? 0),
      Number(row?.d2 ?? 0),
      Number(row?.d3 ?? 0),
      Number(row?.d4 ?? 0),
      Number(row?.d5 ?? 0),
      Number(row?.d6 ?? 0),
    ];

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
