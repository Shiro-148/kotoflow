import { HttpStatus, Injectable } from '@nestjs/common';
import { getLocalDateForDb } from '../common/date.util';
import { ApiException } from '../common/http-exception.filter';
import { PrismaService } from '../prisma/prisma.service';
import type { UpdateUserSettingsDto } from './dto/update-settings.dto';

const DAILY_QUOTA_LIMITS = {
  roleplayTurns: Number(process.env.AI_QUOTA_ROLEPLAY || 30),
  writingEvals: Number(process.env.AI_QUOTA_WRITING || 10),
  explainCalls: Number(process.env.AI_QUOTA_EXPLAIN || 20),
};

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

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
            usageDate: todayDate,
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
        roleplayTurns: Math.max(
          0,
          DAILY_QUOTA_LIMITS.roleplayTurns - (aiUsage?.roleplayTurns ?? 0),
        ),
        writingEvals: Math.max(
          0,
          DAILY_QUOTA_LIMITS.writingEvals - (aiUsage?.writingEvals ?? 0),
        ),
        explainCalls: Math.max(
          0,
          DAILY_QUOTA_LIMITS.explainCalls - (aiUsage?.explainCalls ?? 0),
        ),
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
    const updateData: Record<string, unknown> = {};
    if (dto.displayName !== undefined) updateData.displayName = dto.displayName.trim();
    if (dto.currentLevel !== undefined) updateData.currentLevel = dto.currentLevel;
    if (dto.targetLevel !== undefined) updateData.targetLevel = dto.targetLevel;
    if (dto.dailyNewCards !== undefined) updateData.dailyNewCards = dto.dailyNewCards;
    if (dto.dailyXpGoal !== undefined) updateData.dailyXpGoal = dto.dailyXpGoal;
    if (dto.furiganaMode !== undefined) updateData.furiganaMode = dto.furiganaMode;
    if (dto.timezone !== undefined) updateData.timezone = dto.timezone.trim();

    await this.prisma.userProfile.upsert({
      where: { userId },
      update: updateData,
      create: {
        userId,
        displayName: dto.displayName?.trim() || 'Học viên',
        currentLevel: dto.currentLevel || 'N5',
        targetLevel: dto.targetLevel || 'N4',
        dailyNewCards: dto.dailyNewCards ?? 15,
        dailyXpGoal: dto.dailyXpGoal ?? 50,
        furiganaMode: dto.furiganaMode || 'above_level',
        timezone: dto.timezone?.trim() || 'Asia/Ho_Chi_Minh',
      },
    });

    return this.getMe(userId);
  }
}
