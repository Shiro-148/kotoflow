import { HttpStatus, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type {
  AssistantConfig,
  AssistantMascotId,
  AssistantPosition,
  AssistantSize,
  AssistantVisibility,
} from '@kotoflow/shared-types';
import type { Prisma } from '@prisma/client';
import Redis from 'ioredis';
import { AI_QUOTA_TIMEZONE, getAiDailyLimit } from '../ai/ai.service';
import { getLocalDateForDb } from '../common/date.util';
import { ApiException } from '../common/http-exception.filter';
import { PrismaService } from '../prisma/prisma.service';
import {
  ASSISTANT_MASCOTS,
  ASSISTANT_POSITIONS,
  ASSISTANT_SIZES,
  ASSISTANT_VISIBILITIES,
  CUSTOM_AVATAR_DATA_URL_REGEX,
  MAX_CUSTOM_AVATAR_DATA_URL_LENGTH,
  type AssistantConfigDto,
  type UpdateUserSettingsDto,
} from './dto/update-settings.dto';

const TIMEZONE_COOLDOWN_SEC = 24 * 60 * 60; // 24 hours
const REDIS_RETRY_COOLDOWN_MS = 15_000;
const MAX_TZ_MEMORY_ENTRIES = 5_000;

function isValidIanaTimezone(tz: string): boolean {
  if (!tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const DEFAULT_ASSISTANT_CONFIG: AssistantConfig = {
  enabled: true,
  mascot: 'shiba',
  customAvatarDataUrl: null,
  nickname: '',
  visibility: 'all',
  size: 'md',
  position: 'right',
};

const MASCOT_SET = new Set<string>(ASSISTANT_MASCOTS);
const VISIBILITY_SET = new Set<string>(ASSISTANT_VISIBILITIES);
const SIZE_SET = new Set<string>(ASSISTANT_SIZES);
const POSITION_SET = new Set<string>(ASSISTANT_POSITIONS);

function sanitizeCustomAvatarDataUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_CUSTOM_AVATAR_DATA_URL_LENGTH ||
    !CUSTOM_AVATAR_DATA_URL_REGEX.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

export function normalizeStoredAssistantConfig(raw: unknown): AssistantConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const mascot: AssistantMascotId =
    typeof obj.mascot === 'string' && MASCOT_SET.has(obj.mascot)
      ? (obj.mascot as AssistantMascotId)
      : DEFAULT_ASSISTANT_CONFIG.mascot;
  const visibility: AssistantVisibility =
    typeof obj.visibility === 'string' && VISIBILITY_SET.has(obj.visibility)
      ? (obj.visibility as AssistantVisibility)
      : DEFAULT_ASSISTANT_CONFIG.visibility;
  const size: AssistantSize =
    typeof obj.size === 'string' && SIZE_SET.has(obj.size)
      ? (obj.size as AssistantSize)
      : DEFAULT_ASSISTANT_CONFIG.size;
  const position: AssistantPosition =
    typeof obj.position === 'string' && POSITION_SET.has(obj.position)
      ? (obj.position as AssistantPosition)
      : DEFAULT_ASSISTANT_CONFIG.position;
  const nickname =
    typeof obj.nickname === 'string' ? obj.nickname.trim().slice(0, 30) : '';

  return {
    enabled:
      typeof obj.enabled === 'boolean'
        ? obj.enabled
        : DEFAULT_ASSISTANT_CONFIG.enabled,
    mascot,
    customAvatarDataUrl: sanitizeCustomAvatarDataUrl(obj.customAvatarDataUrl),
    nickname,
    visibility,
    size,
    position,
  };
}

function mergeSanitizedAssistantConfig(
  incoming: AssistantConfigDto,
  existing: AssistantConfig | null,
): AssistantConfig {
  const base = existing ?? DEFAULT_ASSISTANT_CONFIG;
  const customAvatarDataUrl =
    incoming.customAvatarDataUrl === undefined
      ? base.customAvatarDataUrl ?? null
      : sanitizeCustomAvatarDataUrl(incoming.customAvatarDataUrl);

  return {
    enabled:
      typeof incoming.enabled === 'boolean' ? incoming.enabled : base.enabled,
    mascot:
      incoming.mascot && MASCOT_SET.has(incoming.mascot)
        ? incoming.mascot
        : base.mascot,
    customAvatarDataUrl,
    nickname:
      incoming.nickname !== undefined
        ? incoming.nickname.trim().slice(0, 30)
        : base.nickname ?? '',
    visibility:
      incoming.visibility && VISIBILITY_SET.has(incoming.visibility)
        ? incoming.visibility
        : base.visibility,
    size:
      incoming.size && SIZE_SET.has(incoming.size) ? incoming.size : base.size,
    position:
      incoming.position && POSITION_SET.has(incoming.position)
        ? incoming.position
        : base.position,
  };
}

@Injectable()
export class UsersService implements OnModuleDestroy {
  private readonly logger = new Logger(UsersService.name);
  private readonly redis: Redis;
  private isRedisReady = false;
  private lastRedisFailAtMs = 0;
  private readonly tzCooldownMemory = new Map<string, number>();

  constructor(private readonly prisma: PrismaService) {
    const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
    this.redis = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 1500,
      enableOfflineQueue: false,
      retryStrategy: (times) => Math.min(times * 500, 5000),
    });
    this.redis.on('ready', () => {
      this.isRedisReady = true;
    });
    this.redis.on('close', () => {
      this.isRedisReady = false;
    });
    this.redis.on('error', (err) => {
      this.isRedisReady = false;
      this.lastRedisFailAtMs = Date.now();
      this.logger.warn(`UsersService Redis warning: ${err.message}`);
    });
  }

  private async ensureRedisConnected(): Promise<boolean> {
    if (this.isRedisReady || this.redis.status === 'ready') {
      return true;
    }
    if (Date.now() - this.lastRedisFailAtMs < REDIS_RETRY_COOLDOWN_MS) {
      return false;
    }
    try {
      if (this.redis.status === 'wait') {
        await this.redis.connect();
      }
      return this.isRedisReady || (this.redis.status as string) === 'ready';
    } catch {
      this.lastRedisFailAtMs = Date.now();
      return false;
    }
  }

  private async getTimezoneCooldownRemainingSec(userId: string): Promise<number> {
    const nowMs = Date.now();
    const memExpiry = this.tzCooldownMemory.get(userId);
    if (memExpiry !== undefined) {
      if (memExpiry > nowMs) {
        return Math.max(1, Math.ceil((memExpiry - nowMs) / 1000));
      }
      this.tzCooldownMemory.delete(userId);
    }

    if (await this.ensureRedisConnected()) {
      try {
        const ttl = await this.redis.ttl(`user:tz_cooldown:${userId}`);
        if (ttl > 0) {
          return ttl;
        }
      } catch (err) {
        this.lastRedisFailAtMs = Date.now();
        this.logger.warn(
          `Timezone cooldown Redis ttl failed: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
    return 0;
  }

  private async recordTimezoneCooldown(userId: string): Promise<void> {
    const nowMs = Date.now();
    if (this.tzCooldownMemory.size >= MAX_TZ_MEMORY_ENTRIES) {
      for (const [k, exp] of this.tzCooldownMemory.entries()) {
        if (exp <= nowMs) this.tzCooldownMemory.delete(k);
      }
      while (this.tzCooldownMemory.size >= MAX_TZ_MEMORY_ENTRIES) {
        const oldest = this.tzCooldownMemory.keys().next().value;
        if (oldest === undefined) break;
        this.tzCooldownMemory.delete(oldest);
      }
    }
    this.tzCooldownMemory.set(userId, nowMs + TIMEZONE_COOLDOWN_SEC * 1000);

    if (await this.ensureRedisConnected()) {
      try {
        await this.redis.set(
          `user:tz_cooldown:${userId}`,
          '1',
          'EX',
          TIMEZONE_COOLDOWN_SEC,
        );
      } catch (err) {
        this.lastRedisFailAtMs = Date.now();
        this.logger.warn(
          `Timezone cooldown Redis set failed: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.tzCooldownMemory.clear();
    try {
      if (this.isRedisReady && this.redis.status === 'ready') {
        await this.redis.quit();
      } else {
        this.redis.disconnect();
      }
    } catch {
      this.redis.disconnect();
    }
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true },
    });

    if (!user || !user.isActive) {
      throw new ApiException(
        'AUTH_001',
        'Không tìm thấy người dùng hoặc tài khoản đã bị khóa',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const profile =
      user.profile ??
      (await this.prisma.userProfile.create({
        data: {
          userId: user.id,
          displayName: user.email.split('@')[0] || 'Học viên',
        },
      }));

    const now = new Date();
    const todayDate = getLocalDateForDb(profile.timezone, now);
    const aiUsageDate = getLocalDateForDb(AI_QUOTA_TIMEZONE, now);
    const startOfTodayUtc = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    // Ensure daily quests exist for today
    const activeQuestDefs = await this.prisma.questDefinition.findMany({
      where: { isActive: true },
      orderBy: { code: 'asc' },
    });

    if (activeQuestDefs.length > 0) {
      await Promise.all(
        activeQuestDefs.map((q) =>
          this.prisma.userDailyQuest.upsert({
            where: {
              userId_questId_questDate: {
                userId,
                questId: q.id,
                questDate: todayDate,
              },
            },
            update: {},
            create: {
              userId,
              questId: q.id,
              questDate: todayDate,
            },
          }),
        ),
      );
    }

    const [
      learningDue,
      reviewDue,
      newCardsTotal,
      totalCards,
      newReviewedToday,
      aiUsage,
      todayActivity,
      userQuests,
    ] = await Promise.all([
      this.prisma.srsCard.count({
        where: {
          userId,
          isSuspended: false,
          state: { in: [1, 3] },
          due: { lte: now },
        },
      }),
      this.prisma.srsCard.count({
        where: {
          userId,
          isSuspended: false,
          state: 2,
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
      this.prisma.srsCard.count({
        where: { userId },
      }),
      this.prisma.srsReviewLog.count({
        where: {
          userId,
          stateBefore: 0,
          reviewedAt: { gte: startOfTodayUtc },
        },
      }),
      this.prisma.aiUsageDaily.findUnique({
        where: {
          userId_usageDate: {
            userId,
            usageDate: aiUsageDate,
          },
        },
      }),
      this.prisma.dailyActivityLog.findUnique({
        where: {
          userId_activityDate: {
            userId,
            activityDate: todayDate,
          },
        },
      }),
      this.prisma.userDailyQuest.findMany({
        where: { userId, questDate: todayDate },
        include: { quest: true },
        orderBy: { quest: { code: 'asc' } },
      }),
    ]);

    const newAvailable = Math.min(
      newCardsTotal,
      Math.max(0, profile.dailyNewCards - newReviewedToday),
    );
    const dueSrsCount = learningDue + reviewDue + newAvailable;

    const aiDailyLimit = getAiDailyLimit();
    const aiUsedToday =
      (aiUsage?.roleplayTurns ?? 0) +
      (aiUsage?.writingEvals ?? 0) +
      (aiUsage?.explainCalls ?? 0);
    const aiRemainingToday = Math.max(0, aiDailyLimit - aiUsedToday);

    return {
      id: user.id,
      email: user.email,
      role: user.role,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
      currentLevel: profile.currentLevel,
      targetLevel: profile.targetLevel,
      dailyNewCards: profile.dailyNewCards,
      dailyXpGoal: profile.dailyXpGoal,
      furiganaMode: profile.furiganaMode,
      timezone: profile.timezone,
      assistantConfig: normalizeStoredAssistantConfig(profile.assistantConfig),
      totalXp: profile.totalXp,
      currentStreak: profile.currentStreak,
      longestStreak: profile.longestStreak,
      streakFreezeCount: profile.streakFreezeCount,
      lastStudyDate: profile.lastStudyDate
        ? profile.lastStudyDate.toISOString().slice(0, 10)
        : null,
      todayXp: todayActivity?.xpEarned ?? 0,
      todayReviewsCount: todayActivity?.reviewsCount ?? 0,
      dueSrsCount,
      srsSummary: {
        dueNow: dueSrsCount,
        learningDue,
        reviewDue,
        newAvailable,
        totalCards,
      },
      aiQuotaRemaining: {
        roleplayTurns: aiRemainingToday,
        writingEvals: aiRemainingToday,
        explainCalls: aiRemainingToday,
      },
      dailyQuests: userQuests.map((uq) => ({
        id: uq.id,
        questId: uq.questId,
        code: uq.quest.code,
        titleVi: uq.quest.titleVi,
        metricType: uq.quest.metricType,
        targetCount: uq.quest.targetCount,
        progressCount: uq.progressCount,
        rewardXp: uq.quest.rewardXp,
        isCompleted: uq.isCompleted,
        claimedAt: uq.claimedAt ? uq.claimedAt.toISOString() : null,
      })),
    };
  }

  async updateSettings(userId: string, dto: UpdateUserSettingsDto) {
    const updateData: Prisma.UserProfileUncheckedUpdateInput = {};
    if (dto.displayName !== undefined) updateData.displayName = dto.displayName.trim();
    if (dto.currentLevel !== undefined) updateData.currentLevel = dto.currentLevel;
    if (dto.targetLevel !== undefined) updateData.targetLevel = dto.targetLevel;
    if (dto.dailyNewCards !== undefined) updateData.dailyNewCards = dto.dailyNewCards;
    if (dto.dailyXpGoal !== undefined) updateData.dailyXpGoal = dto.dailyXpGoal;
    if (dto.furiganaMode !== undefined) updateData.furiganaMode = dto.furiganaMode;

    const needsExistingProfile =
      dto.timezone !== undefined || dto.assistantConfig !== undefined;
    const existingProfile = needsExistingProfile
      ? await this.prisma.userProfile.findUnique({ where: { userId } })
      : null;

    let timezoneChanged = false;
    let normalizedTimezone: string | undefined;
    if (dto.timezone !== undefined) {
      normalizedTimezone = dto.timezone.trim();
      if (!isValidIanaTimezone(normalizedTimezone)) {
        throw new ApiException(
          'VALIDATION_ERROR',
          'Múi giờ không hợp lệ',
          HttpStatus.BAD_REQUEST,
        );
      }

      const previousTimezone = existingProfile?.timezone ?? null;
      if (previousTimezone && previousTimezone !== normalizedTimezone) {
        const retryAfterSec = await this.getTimezoneCooldownRemainingSec(userId);
        if (retryAfterSec > 0) {
          throw new ApiException(
            'TIMEZONE_CHANGE_COOLDOWN',
            'Bạn chỉ có thể thay đổi múi giờ tối đa 1 lần mỗi 24 giờ.',
            HttpStatus.TOO_MANY_REQUESTS,
            { retryAfterSec },
          );
        }
        timezoneChanged = true;
      }

      updateData.timezone = normalizedTimezone;
    }

    let sanitizedAssistantConfig: AssistantConfig | undefined;
    if (dto.assistantConfig !== undefined) {
      const existingConfig = normalizeStoredAssistantConfig(
        existingProfile?.assistantConfig,
      );
      sanitizedAssistantConfig = mergeSanitizedAssistantConfig(
        dto.assistantConfig,
        existingConfig,
      );
      updateData.assistantConfig =
        sanitizedAssistantConfig as unknown as Prisma.InputJsonValue;
    }

    const createData: Prisma.UserProfileUncheckedCreateInput = {
      userId,
      displayName: dto.displayName?.trim() || 'Học viên',
      currentLevel: dto.currentLevel || 'N5',
      targetLevel: dto.targetLevel || 'N4',
      dailyNewCards: dto.dailyNewCards ?? 15,
      dailyXpGoal: dto.dailyXpGoal ?? 50,
      furiganaMode: dto.furiganaMode || 'above_level',
      timezone: normalizedTimezone || 'Asia/Ho_Chi_Minh',
      ...(sanitizedAssistantConfig !== undefined
        ? {
            assistantConfig:
              sanitizedAssistantConfig as unknown as Prisma.InputJsonValue,
          }
        : {}),
    };

    await this.prisma.userProfile.upsert({
      where: { userId },
      update: updateData,
      create: createData,
    });

    if (timezoneChanged) {
      await this.recordTimezoneCooldown(userId);
    }

    return this.getMe(userId);
  }
}
