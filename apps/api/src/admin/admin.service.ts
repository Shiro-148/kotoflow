import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ApiException } from '../common/http-exception.filter';
import { PrismaService } from '../prisma/prisma.service';
import {
  AdminExamDto,
  AdminListUsersQueryDto,
  AdminOverviewDto,
  AdminReadingDto,
  AdminUserDto,
  AdminUsersResponseDto,
} from './dto/admin.dto';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LEVEL_RANK: Record<string, number> = {
  N5: 1,
  N4: 2,
  N3: 3,
  N2: 4,
  N1: 5,
};

const SAFE_USER_SELECT = {
  id: true,
  email: true,
  role: true,
  isActive: true,
  createdAt: true,
  profile: {
    select: {
      displayName: true,
      targetLevel: true,
      currentStreak: true,
      totalXp: true,
    },
  },
} satisfies Prisma.UserSelect;

type SafeUserRow = Prisma.UserGetPayload<{ select: typeof SAFE_USER_SELECT }>;

function serializeAdminUser(row: SafeUserRow): AdminUserDto {
  const targetLevel = row.profile?.targetLevel || 'N4';
  const streakDays = row.profile?.currentStreak ?? 0;
  return {
    id: row.id,
    email: row.email,
    displayName: row.profile?.displayName || row.email.split('@')[0] || 'Học viên',
    role: row.role,
    jlptTarget: targetLevel,
    targetLevel,
    isActive: row.isActive,
    streakDays,
    currentStreak: streakDays,
    totalXp: row.profile?.totalXp ?? 0,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview(): Promise<AdminOverviewDto> {
    const [
      users,
      activeUsers,
      courses,
      units,
      lessons,
      vocabItems,
      grammarPoints,
      dictEntries,
      readingArticles,
      exams,
      publishedExams,
      examAttempts,
      srsCards,
      aiSessions,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { isActive: true } }),
      this.prisma.course.count(),
      this.prisma.unit.count(),
      this.prisma.lesson.count(),
      this.prisma.vocabItem.count(),
      this.prisma.grammarPoint.count(),
      this.prisma.dictEntry.count(),
      this.prisma.readingArticle.count(),
      this.prisma.exam.count(),
      this.prisma.exam.count({ where: { isPublished: true } }),
      this.prisma.examAttempt.count(),
      this.prisma.srsCard.count(),
      this.prisma.aiSession.count(),
    ]);

    return {
      users,
      activeUsers,
      courses,
      units,
      lessons,
      vocabItems,
      grammarPoints,
      dictEntries,
      readingArticles,
      exams,
      publishedExams,
      examAttempts,
      srsCards,
      aiSessions,
    };
  }

  async listUsers(query: AdminListUsersQueryDto): Promise<AdminUsersResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const keyword = query.q?.trim();

    const where: Prisma.UserWhereInput = keyword
      ? {
          OR: [
            { email: { contains: keyword, mode: 'insensitive' } },
            {
              profile: {
                displayName: { contains: keyword, mode: 'insensitive' },
              },
            },
          ],
        }
      : {};

    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: SAFE_USER_SELECT,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      items: rows.map(serializeAdminUser),
      total,
      page,
      limit,
    };
  }

  async updateUserStatus(
    adminUserId: string,
    targetUserId: string,
    isActive: boolean,
  ): Promise<AdminUserDto> {
    if (!UUID_REGEX.test(targetUserId)) {
      throw new ApiException(
        'USER_NOT_FOUND',
        'Không tìm thấy tài khoản người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    if (targetUserId === adminUserId) {
      throw new ApiException(
        'ADMIN_SELF_DISABLE',
        'Không thể tự thay đổi trạng thái hoạt động của chính tài khoản quản trị viên',
        HttpStatus.BAD_REQUEST,
      );
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true },
    });

    if (!existing) {
      throw new ApiException(
        'USER_NOT_FOUND',
        'Không tìm thấy tài khoản người dùng',
        HttpStatus.NOT_FOUND,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: targetUserId },
        data: { isActive },
        select: SAFE_USER_SELECT,
      });

      if (!isActive) {
        await tx.refreshToken.updateMany({
          where: { userId: targetUserId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      return user;
    });

    return serializeAdminUser(updated);
  }

  async listExams(): Promise<AdminExamDto[]> {
    const exams = await this.prisma.exam.findMany({
      orderBy: [{ createdAt: 'desc' }],
      include: {
        sections: {
          select: {
            id: true,
            _count: { select: { questions: true } },
          },
        },
        _count: {
          select: { attempts: true },
        },
      },
    });

    const mapped: AdminExamDto[] = exams.map((exam) => {
      const questionCount = exam.sections.reduce(
        (sum, sec) => sum + sec._count.questions,
        0,
      );
      return {
        id: exam.id,
        slug: exam.slug,
        title: exam.title,
        jlptLevel: exam.jlptLevel,
        level: exam.jlptLevel,
        isPublished: exam.isPublished,
        sectionCount: exam.sections.length,
        questionCount,
        attemptCount: exam._count.attempts,
        createdAt: exam.createdAt.toISOString(),
      };
    });

    mapped.sort((a, b) => {
      const rankDiff =
        (LEVEL_RANK[a.jlptLevel.toUpperCase()] ?? 99) -
        (LEVEL_RANK[b.jlptLevel.toUpperCase()] ?? 99);
      if (rankDiff !== 0) return rankDiff;
      return (a.slug || a.title).localeCompare(b.slug || b.title);
    });

    return mapped;
  }

  async updateExamPublish(
    examId: string,
    isPublished: boolean,
  ): Promise<AdminExamDto> {
    if (!UUID_REGEX.test(examId)) {
      throw new ApiException(
        'EXAM_NOT_FOUND',
        'Không tìm thấy đề thi JLPT',
        HttpStatus.NOT_FOUND,
      );
    }

    const existing = await this.prisma.exam.findUnique({
      where: { id: examId },
      select: { id: true },
    });

    if (!existing) {
      throw new ApiException(
        'EXAM_NOT_FOUND',
        'Không tìm thấy đề thi JLPT',
        HttpStatus.NOT_FOUND,
      );
    }

    const updated = await this.prisma.exam.update({
      where: { id: examId },
      data: { isPublished },
      include: {
        sections: {
          select: {
            id: true,
            _count: { select: { questions: true } },
          },
        },
        _count: {
          select: { attempts: true },
        },
      },
    });

    return {
      id: updated.id,
      slug: updated.slug,
      title: updated.title,
      jlptLevel: updated.jlptLevel,
      level: updated.jlptLevel,
      isPublished: updated.isPublished,
      sectionCount: updated.sections.length,
      questionCount: updated.sections.reduce(
        (sum, sec) => sum + sec._count.questions,
        0,
      ),
      attemptCount: updated._count.attempts,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async listReadings(): Promise<AdminReadingDto[]> {
    const articles = await this.prisma.readingArticle.findMany({
      orderBy: [{ createdAt: 'desc' }],
      select: {
        id: true,
        title: true,
        titleVi: true,
        jlptLevel: true,
        topic: true,
        contentFormat: true,
        sentencesJson: true,
        wordCount: true,
        isPublished: true,
        createdAt: true,
      },
    });

    return articles.map((article) => ({
      id: article.id,
      title: article.title,
      titleVi: article.titleVi,
      jlptLevel: article.jlptLevel,
      level: article.jlptLevel,
      topic: article.topic,
      contentFormat: article.contentFormat,
      sourceType: article.contentFormat,
      sentenceCount: Array.isArray(article.sentencesJson)
        ? article.sentencesJson.length
        : 0,
      wordCount: article.wordCount,
      isPublished: article.isPublished,
      createdAt: article.createdAt.toISOString(),
    }));
  }

  async deleteReading(articleId: string): Promise<{ deleted: boolean; id: string }> {
    if (!UUID_REGEX.test(articleId)) {
      throw new ApiException(
        'READING_NOT_FOUND',
        'Không tìm thấy bài đọc',
        HttpStatus.NOT_FOUND,
      );
    }

    const existing = await this.prisma.readingArticle.findUnique({
      where: { id: articleId },
      select: { id: true },
    });

    if (!existing) {
      throw new ApiException(
        'READING_NOT_FOUND',
        'Không tìm thấy bài đọc',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.prisma.readingArticle.delete({
      where: { id: articleId },
    });

    return { deleted: true, id: articleId };
  }
}
