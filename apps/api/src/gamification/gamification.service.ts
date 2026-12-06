import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { getDateStringInTimezone } from '../common/date.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  BadgeItemDto,
  BadgesResponseDto,
  HeatmapEntryDto,
  HeatmapResponseDto,
  LeaderboardEntryDto,
  LeaderboardResponseDto,
} from './dto/gamification.dto';
import { GamificationRedisService } from './gamification-redis.service';

const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';
const LEADERBOARD_SYNC_TTL_SECONDS = 60;

interface DefaultBadgeDefinition {
  code: string;
  titleVi: string;
  descriptionVi: string;
  iconKey: string;
  ruleJson: Record<string, unknown>;
}

const DEFAULT_BADGES: readonly DefaultBadgeDefinition[] = [
  {
    code: 'streak_3',
    titleVi: 'Khởi động 3 ngày',
    descriptionVi: 'Duy trì chuỗi học liên tiếp 3 ngày.',
    iconKey: 'flame',
    ruleJson: { streak: 3 },
  },
  {
    code: 'streak_7',
    titleVi: 'Kiên trì 7 ngày',
    descriptionVi: 'Duy trì chuỗi học liên tiếp 7 ngày.',
    iconKey: 'flame',
    ruleJson: { streak: 7 },
  },
  {
    code: 'srs_50',
    titleVi: 'Siêu trí nhớ FSRS',
    descriptionVi: 'Hoàn thành 50 lượt ôn tập thẻ FSRS.',
    iconKey: 'brain',
    ruleJson: { srsReviews: 50 },
  },
  {
    code: 'reading_3',
    titleVi: 'Độc giả chăm chỉ',
    descriptionVi: 'Hoàn thành 3 bài đọc hiểu thông minh.',
    iconKey: 'book',
    ruleJson: { readingsCompleted: 3 },
  },
  {
    code: 'shadowing_pro',
    titleVi: 'Bậc thầy Shadowing',
    descriptionVi: 'Hoàn thành 10 phiên luyện nói Shadowing.',
    iconKey: 'mic',
    ruleJson: { shadowingSessions: 10 },
  },
  {
    code: 'ai_roleplay_5',
    titleVi: 'Giao tiếp tự tin cùng AI',
    descriptionVi: 'Hoàn thành 5 lượt hội thoại nhập vai Shadowing.',
    iconKey: 'sparkles',
    ruleJson: { aiTurns: 5 },
  },
  {
    code: 'jlpt_n3_pass',
    titleVi: 'Chinh phục JLPT N3',
    descriptionVi: 'Thi đỗ bài thi thử JLPT N3 và không có điểm liệt.',
    iconKey: 'trophy',
    ruleJson: { examLevel: 'N3', passed: true },
  },
  {
    code: 'jlpt_n2_pass',
    titleVi: 'Chinh phục JLPT N2',
    descriptionVi: 'Đạt tối thiểu 90/180 và không điểm liệt bài thi thử N2.',
    iconKey: 'award',
    ruleJson: { examLevel: 'N2', passed: true },
  },
];

const BADGE_ORDER = new Map<string, number>(
  DEFAULT_BADGES.map((b, idx) => [b.code, idx]),
);

function sanitizePublicDisplayName(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return 'Học viên KotoFlow';
  // Privacy guard: never expose an email address in public displayName
  if (trimmed.includes('@')) {
    const localPart = trimmed.split('@')[0]?.trim();
    return localPart ? localPart.slice(0, 60) : 'Học viên KotoFlow';
  }
  return trimmed.slice(0, 100);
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

export function getIsoWeekInfo(
  now: Date = new Date(),
  timezone: string = DEFAULT_TIMEZONE,
): { isoWeek: string; weekStartUtc: Date } {
  const dateStr = getDateStringInTimezone(timezone, now);
  const [year, month, day] = dateStr.split('-').map(Number);
  const localMidnightUtc = new Date(Date.UTC(year, month - 1, day));

  const dayOfWeek = localMidnightUtc.getUTCDay() || 7; // 1=Mon .. 7=Sun
  const thursday = new Date(
    localMidnightUtc.getTime() + (4 - dayOfWeek) * 86_400_000,
  );
  const isoYear = thursday.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const isoWeekNum = Math.ceil(
    ((thursday.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
  );

  const isoWeek = `${isoYear}-W${String(isoWeekNum).padStart(2, '0')}`;

  const mondayLocalUtc = new Date(
    localMidnightUtc.getTime() - (dayOfWeek - 1) * 86_400_000,
  );
  const offsetMs = getTimezoneOffsetMs(timezone, mondayLocalUtc);
  const weekStartUtc = new Date(mondayLocalUtc.getTime() - offsetMs);

  return { isoWeek, weekStartUtc };
}

function computeHeatmapLevel(count: number, xpEarned: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0 && xpEarned <= 0) return 0;
  if (xpEarned >= 100 || count >= 30) return 4;
  if (xpEarned >= 50 || count >= 15) return 3;
  if (xpEarned >= 20 || count >= 5) return 2;
  return 1;
}

@Injectable()
export class GamificationService {
  private readonly logger = new Logger(GamificationService.name);
  private badgesBootstrapped = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: GamificationRedisService,
  ) {}

  getWeeklyLeaderboardKey(isoWeek: string): string {
    return `lb:weekly:${isoWeek}`;
  }

  private getWeeklySyncKey(isoWeek: string): string {
    return `lb:weekly:${isoWeek}:synced`;
  }

  private async queryWeeklyXpFromPostgres(
    weekStartUtc: Date,
  ): Promise<Array<{ userId: string; weeklyXp: number }>> {
    const grouped = await this.prisma.xpTransaction.groupBy({
      by: ['userId'],
      where: {
        createdAt: { gte: weekStartUtc },
        user: { isActive: true },
      },
      _sum: {
        xpAmount: true,
      },
      orderBy: {
        _sum: {
          xpAmount: 'desc',
        },
      },
    });

    return grouped
      .map((row) => ({
        userId: row.userId,
        weeklyXp: Math.max(0, row._sum.xpAmount ?? 0),
      }))
      .filter((row) => row.weeklyXp > 0);
  }

  private async hydrateWeeklyLeaderboardIfNeeded(
    isoWeek: string,
    weekStartUtc: Date,
  ): Promise<{
    usedRedis: boolean;
    fallbackRows?: Array<{ userId: string; weeklyXp: number }>;
  }> {
    const zsetKey = this.getWeeklyLeaderboardKey(isoWeek);
    const syncKey = this.getWeeklySyncKey(isoWeek);

    const redisConnected = await this.redis.ensureConnected();
    if (!redisConnected) {
      const fallbackRows = await this.queryWeeklyXpFromPostgres(weekStartUtc);
      return { usedRedis: false, fallbackRows };
    }

    const [isSynced, cardCount] = await Promise.all([
      this.redis.exists(syncKey),
      this.redis.zcard(zsetKey),
    ]);

    if (isSynced && cardCount > 0) {
      return { usedRedis: true };
    }

    const rows = await this.queryWeeklyXpFromPostgres(weekStartUtc);
    const replaced = await this.redis.replaceWeeklyZset(
      zsetKey,
      syncKey,
      rows.map((r) => ({ member: r.userId, score: r.weeklyXp })),
      LEADERBOARD_SYNC_TTL_SECONDS,
    );

    if (!replaced) {
      return { usedRedis: false, fallbackRows: rows };
    }

    return { usedRedis: true };
  }

  /**
   * Called after an XP transaction is persisted to keep the weekly Redis ZSET fresh immediately.
   */
  async incrementWeeklyXp(userId: string, xpDelta: number): Promise<void> {
    if (!userId || xpDelta <= 0) return;

    const { isoWeek, weekStartUtc } = getIsoWeekInfo(new Date(), DEFAULT_TIMEZONE);
    const zsetKey = this.getWeeklyLeaderboardKey(isoWeek);
    const syncKey = this.getWeeklySyncKey(isoWeek);

    try {
      const connected = await this.redis.ensureConnected();
      if (!connected) return;

      const isSynced = await this.redis.exists(syncKey);
      if (isSynced) {
        await this.redis.zincrby(zsetKey, xpDelta, userId);
      } else {
        // Hydrate directly from Postgres (which already contains the newly committed XP transaction)
        const rows = await this.queryWeeklyXpFromPostgres(weekStartUtc);
        await this.redis.replaceWeeklyZset(
          zsetKey,
          syncKey,
          rows.map((r) => ({ member: r.userId, score: r.weeklyXp })),
          LEADERBOARD_SYNC_TTL_SECONDS,
        );
      }
    } catch (err) {
      this.logger.warn(
        `Failed updating weekly leaderboard ZSET: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async getLeaderboard(
    currentUserId: string,
    limit = 10,
  ): Promise<LeaderboardResponseDto> {
    const safeLimit = Math.max(1, Math.min(50, Math.trunc(limit || 10)));
    const { isoWeek, weekStartUtc } = getIsoWeekInfo(new Date(), DEFAULT_TIMEZONE);
    const zsetKey = this.getWeeklyLeaderboardKey(isoWeek);

    const { usedRedis, fallbackRows } = await this.hydrateWeeklyLeaderboardIfNeeded(
      isoWeek,
      weekStartUtc,
    );

    let topPairs: Array<{ userId: string; weeklyXp: number }> = [];
    let currentUserRank: number | null = null;
    let currentUserXp = 0;

    if (usedRedis) {
      const [topRange, zeroBasedRank, userScore] = await Promise.all([
        this.redis.zrevrangeWithScores(zsetKey, 0, safeLimit - 1),
        this.redis.zrevrank(zsetKey, currentUserId),
        this.redis.zscore(zsetKey, currentUserId),
      ]);

      if (topRange) {
        topPairs = topRange.map((item) => ({
          userId: item.member,
          weeklyXp: Math.round(item.score),
        }));
      }
      currentUserRank = zeroBasedRank === null ? null : zeroBasedRank + 1;
      currentUserXp = userScore === null ? 0 : Math.round(userScore);
    } else {
      const rows = fallbackRows ?? (await this.queryWeeklyXpFromPostgres(weekStartUtc));
      topPairs = rows.slice(0, safeLimit);
      const userIndex = rows.findIndex((r) => r.userId === currentUserId);
      if (userIndex >= 0) {
        currentUserRank = userIndex + 1;
        currentUserXp = rows[userIndex].weeklyXp;
      }
    }

    const userIds = topPairs.map((item) => item.userId);
    const activeUsers =
      userIds.length > 0
        ? await this.prisma.user.findMany({
            where: {
              id: { in: userIds },
              isActive: true,
            },
            select: {
              id: true,
              profile: {
                select: {
                  displayName: true,
                  targetLevel: true,
                },
              },
            },
          })
        : [];

    const activeUserById = new Map(activeUsers.map((u) => [u.id, u]));
    const activeTopPairs = topPairs.filter((item) =>
      activeUserById.has(item.userId),
    );

    // STRICT PRIVACY: Only return public displayName + jlptTarget; NEVER include email, PII, or other users' raw UUIDs!
    const entries: LeaderboardEntryDto[] = activeTopPairs.map((item, idx) => {
      const profile = activeUserById.get(item.userId)?.profile;
      const isCurrentUser = item.userId === currentUserId;
      const maskedUserId = isCurrentUser
        ? item.userId
        : `anon_${createHash('sha256')
            .update(`${isoWeek}:${item.userId}`)
            .digest('hex')
            .slice(0, 12)}`;
      return {
        rank: idx + 1,
        userId: maskedUserId,
        displayName: sanitizePublicDisplayName(profile?.displayName),
        jlptTarget: profile?.targetLevel || 'N4',
        weeklyXp: item.weeklyXp,
        isCurrentUser,
      };
    });

    return {
      isoWeek,
      entries,
      currentUserRank,
      currentUserXp,
    };
  }

  private async ensureDefaultBadges(): Promise<void> {
    if (this.badgesBootstrapped) return;
    try {
      await Promise.all(
        DEFAULT_BADGES.map((badge) =>
          this.prisma.badge.upsert({
            where: { code: badge.code },
            update: {
              descriptionVi: badge.descriptionVi,
            },
            create: {
              code: badge.code,
              titleVi: badge.titleVi,
              descriptionVi: badge.descriptionVi,
              iconKey: badge.iconKey,
              ruleJson: badge.ruleJson as object,
            },
          }),
        ),
      );
      this.badgesBootstrapped = true;
    } catch (err) {
      this.logger.warn(
        `Default badge bootstrap warning: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async getBadges(userId: string): Promise<BadgesResponseDto> {
    await this.ensureDefaultBadges();

    const [
      allBadges,
      existingUserBadges,
      profile,
      shadowingSessionsCount,
      completedReadingsCount,
      srsReviewsCount,
      aiTurnsCount,
      passedExamAttempts,
    ] = await Promise.all([
      this.prisma.badge.findMany(),
      this.prisma.userBadge.findMany({ where: { userId } }),
      this.prisma.userProfile.findUnique({
        where: { userId },
        select: { currentStreak: true, longestStreak: true },
      }),
      this.prisma.shadowingLog.count({ where: { userId } }),
      this.prisma.userReadingProgress.count({
        where: { userId, status: 'completed' },
      }),
      this.prisma.srsReviewLog.count({ where: { userId } }),
      this.prisma.aiMessage.count({
        where: { sender: 'user', session: { userId } },
      }),
      this.prisma.examAttempt.findMany({
        where: { userId, status: 'submitted', isPassed: true },
        select: { exam: { select: { jlptLevel: true } } },
      }),
    ]);

    const bestStreak = Math.max(
      profile?.currentStreak ?? 0,
      profile?.longestStreak ?? 0,
    );
    const passedLevels = new Set(
      passedExamAttempts.map((a) => a.exam.jlptLevel.toUpperCase()),
    );

    const existingMap = new Map<string, Date>(
      existingUserBadges.map((ub) => [ub.badgeId, ub.awardedAt]),
    );

    const newlyEarnedBadgeIds: string[] = [];
    for (const badge of allBadges) {
      if (existingMap.has(badge.id)) continue;

      const rule =
        badge.ruleJson && typeof badge.ruleJson === 'object'
          ? (badge.ruleJson as Record<string, unknown>)
          : {};

      const satisfied = this.evaluateBadgeRule(rule, {
        bestStreak,
        shadowingSessionsCount,
        completedReadingsCount,
        srsReviewsCount,
        aiTurnsCount,
        passedLevels,
      });

      if (satisfied) {
        newlyEarnedBadgeIds.push(badge.id);
      }
    }

    if (newlyEarnedBadgeIds.length > 0) {
      const now = new Date();
      await this.prisma.userBadge.createMany({
        data: newlyEarnedBadgeIds.map((badgeId) => ({
          userId,
          badgeId,
          awardedAt: now,
        })),
        skipDuplicates: true,
      });
      for (const badgeId of newlyEarnedBadgeIds) {
        existingMap.set(badgeId, now);
      }
    }

    const sortedBadges = [...allBadges].sort((a, b) => {
      const orderA = BADGE_ORDER.get(a.code) ?? 999;
      const orderB = BADGE_ORDER.get(b.code) ?? 999;
      if (orderA !== orderB) return orderA - orderB;
      return a.code.localeCompare(b.code);
    });

    const badges: BadgeItemDto[] = sortedBadges.map((badge) => {
      const awardedAt = existingMap.get(badge.id) ?? null;
      return {
        id: badge.id,
        code: badge.code,
        titleVi: badge.titleVi,
        descriptionVi: badge.descriptionVi,
        iconKey: badge.iconKey,
        earned: awardedAt !== null,
        earnedAt: awardedAt ? awardedAt.toISOString() : null,
      };
    });

    const earnedCount = badges.filter((b) => b.earned).length;

    return {
      earnedCount,
      totalCount: badges.length,
      badges,
    };
  }

  private evaluateBadgeRule(
    rule: Record<string, unknown>,
    stats: {
      bestStreak: number;
      shadowingSessionsCount: number;
      completedReadingsCount: number;
      srsReviewsCount: number;
      aiTurnsCount: number;
      passedLevels: Set<string>;
    },
  ): boolean {
    if (typeof rule.streak === 'number') {
      return stats.bestStreak >= rule.streak;
    }
    if (typeof rule.shadowingSessions === 'number') {
      return stats.shadowingSessionsCount >= rule.shadowingSessions;
    }
    if (typeof rule.readingsCompleted === 'number') {
      return stats.completedReadingsCount >= rule.readingsCompleted;
    }
    if (typeof rule.srsReviews === 'number') {
      return stats.srsReviewsCount >= rule.srsReviews;
    }
    if (typeof rule.aiTurns === 'number') {
      return stats.aiTurnsCount >= rule.aiTurns;
    }
    if (typeof rule.examLevel === 'string') {
      const targetLevel = rule.examLevel.toUpperCase();
      return stats.passedLevels.has(targetLevel);
    }
    return false;
  }

  async getHeatmap(userId: string, days = 180): Promise<HeatmapResponseDto> {
    const safeDays = Math.max(7, Math.min(365, Math.trunc(days || 180)));

    const profile = await this.prisma.userProfile.findUnique({
      where: { userId },
      select: {
        timezone: true,
        currentStreak: true,
        longestStreak: true,
      },
    });

    const timezone = profile?.timezone || DEFAULT_TIMEZONE;
    const todayStr = getDateStringInTimezone(timezone, new Date());
    const [year, month, day] = todayStr.split('-').map(Number);
    const todayUtc = new Date(Date.UTC(year, month - 1, day));
    const startUtc = new Date(todayUtc.getTime() - (safeDays - 1) * 86_400_000);

    const logs = await this.prisma.dailyActivityLog.findMany({
      where: {
        userId,
        activityDate: {
          gte: startUtc,
          lte: todayUtc,
        },
      },
      orderBy: { activityDate: 'asc' },
    });

    const logByDate = new Map(
      logs.map((log) => [log.activityDate.toISOString().slice(0, 10), log]),
    );

    const entries: HeatmapEntryDto[] = [];
    let totalActiveDays = 0;

    for (let i = 0; i < safeDays; i += 1) {
      const currentDay = new Date(startUtc.getTime() + i * 86_400_000);
      const dateStr = currentDay.toISOString().slice(0, 10);
      const log = logByDate.get(dateStr);

      if (!log) {
        entries.push({
          date: dateStr,
          count: 0,
          xpEarned: 0,
          srsReviews: 0,
          minutesStudied: 0,
          level: 0,
        });
        continue;
      }

      const rawCount =
        log.reviewsCount +
        log.lessonsCompleted +
        log.articlesRead +
        log.aiTurns +
        (log.shadowingSeconds > 0 ? 1 : 0);
      const count = rawCount > 0 ? rawCount : log.xpEarned > 0 ? 1 : 0;
      const level = computeHeatmapLevel(count, log.xpEarned);

      if (level > 0) {
        totalActiveDays += 1;
      }

      entries.push({
        date: dateStr,
        count,
        xpEarned: log.xpEarned,
        srsReviews: log.reviewsCount,
        minutesStudied: Math.round(log.studySeconds / 60),
        level,
      });
    }

    return {
      days: safeDays,
      totalActiveDays,
      currentStreak: profile?.currentStreak ?? 0,
      longestStreak: profile?.longestStreak ?? 0,
      entries,
    };
  }
}
