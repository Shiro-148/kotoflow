import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuthRevocationService } from '../auth/auth-revocation.service';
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly authRevocation: AuthRevocationService,
  ) {}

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

    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, role: true, isActive: true },
      });

      if (!existing) {
        throw new ApiException(
          'USER_NOT_FOUND',
          'Không tìm thấy tài khoản người dùng',
          HttpStatus.NOT_FOUND,
        );
      }

      if (!isActive && existing.role === 'admin') {
        const activeAdmins = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id
          FROM users
          WHERE role = 'admin' AND is_active = true
          FOR UPDATE
        `;
        const remainingActiveAdmins = activeAdmins.filter(
          (admin) => admin.id !== targetUserId,
        );
        if (remainingActiveAdmins.length === 0) {
          throw new ApiException(
            'ADMIN_LAST_ACTIVE',
            'Không thể vô hiệu hóa tài khoản quản trị viên hoạt động cuối cùng',
            HttpStatus.BAD_REQUEST,
          );
        }
      }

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

    if (!isActive) {
      await this.authRevocation.revokeUser(targetUserId);
    } else {
      await this.authRevocation.clearRevocation(targetUserId);
    }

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
    type AdminReadingRow = {
      id: string;
      title: string;
      title_vi: string;
      jlpt_level: string;
      topic: string;
      content_format: string;
      sentence_count: number | bigint;
      word_count: number;
      is_published: boolean;
      created_at: Date;
    };

    const articles = await this.prisma.$queryRaw<AdminReadingRow[]>`
      SELECT
        id,
        title,
        title_vi,
        jlpt_level,
        topic,
        content_format,
        CASE
          WHEN jsonb_typeof(sentences_json) = 'array' THEN jsonb_array_length(sentences_json)
          ELSE 0
        END AS sentence_count,
        word_count,
        is_published,
        created_at
      FROM reading_articles
      ORDER BY created_at DESC
      LIMIT 1000
    `;

    return articles.map((article) => ({
      id: article.id,
      title: article.title,
      titleVi: article.title_vi,
      jlptLevel: article.jlpt_level,
      level: article.jlpt_level,
      topic: article.topic,
      contentFormat: article.content_format,
      sourceType: article.content_format,
      sentenceCount: Number(article.sentence_count) || 0,
      wordCount: article.word_count,
      isPublished: article.is_published,
      createdAt:
        article.created_at instanceof Date
          ? article.created_at.toISOString()
          : new Date(article.created_at).toISOString(),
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
