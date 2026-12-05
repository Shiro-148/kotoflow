import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { computeNextStreak, getLocalDateForDb } from '../common/date.util';
import { ApiException } from '../common/http-exception.filter';
import { PrismaService } from '../prisma/prisma.service';
import {
  ExamAttemptResultDto,
  ExamAttemptStatus,
  ExamAttemptSummaryDto,
  ExamJlptLevel,
  ExamMode,
  ExamReviewQuestionDto,
  ExamReviewSectionDto,
  ExamSummaryDto,
  ExportExamSrsDto,
  ExportExamSrsResponseDto,
  ListExamsQueryDto,
  ListMyAttemptsQueryDto,
  ListeningScriptLineDto,
  MyExamAttemptDto,
  SaveExamAnswersDto,
  SaveExamAnswersResponseDto,
  StartExamDto,
  StartExamResponseDto,
  SubmitExamResponseDto,
} from './dto/exams.dto';
import { ExamDiagnosticJson, gradeJlptExam } from './exam-scoring';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LEVEL_RANK: Record<string, number> = {
  N5: 1,
  N4: 2,
  N3: 3,
  N2: 4,
  N1: 5,
};

const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';
const DEFAULT_SRS_RETENTION = 0.9;
const EXAM_XP_PASSED = 50;
const EXAM_XP_COMPLETED = 25;

@Injectable()
export class ExamsService {
  constructor(private readonly prisma: PrismaService) {}

  async listExams(
    query: ListExamsQueryDto,
    userId?: string,
  ): Promise<ExamSummaryDto[]> {
    const exams = await this.prisma.exam.findMany({
      where: {
        isPublished: true,
        ...(query.level ? { jlptLevel: query.level } : {}),
      },
      include: {
        sections: {
          orderBy: { sortOrder: 'asc' },
          include: {
            _count: {
              select: { questions: true },
            },
          },
        },
      },
      orderBy: [{ title: 'asc' }],
    });

    const latestAttemptMap = new Map<string, ExamAttemptSummaryDto>();
    const inProgressAttemptMap = new Map<string, ExamAttemptSummaryDto>();

    if (userId && exams.length > 0) {
      const attempts = await this.prisma.examAttempt.findMany({
        where: {
          userId,
          examId: { in: exams.map((e) => e.id) },
        },
        include: {
          _count: {
            select: {
              answers: {
                where: {
                  selectedOptionIndex: { not: null },
                },
              },
            },
          },
        },
        orderBy: { startedAt: 'desc' },
      });

      for (const att of attempts) {
        const summary: ExamAttemptSummaryDto = {
          id: att.id,
          examId: att.examId,
          mode: this.normalizeMode(att.mode),
          status: this.normalizeStatus(att.status),
          startedAt: att.startedAt.toISOString(),
          submittedAt: att.submittedAt ? att.submittedAt.toISOString() : null,
          scoreSection1: att.scoreSection1,
          scoreSection2: att.scoreSection2,
          scoreSection3: att.scoreSection3,
          totalScore: att.totalScore,
          isPassed: att.isPassed,
          answeredCount: att._count.answers,
        };

        if (!latestAttemptMap.has(att.examId)) {
          latestAttemptMap.set(att.examId, summary);
        }
        if (
          att.status === 'in_progress' &&
          !inProgressAttemptMap.has(att.examId)
        ) {
          inProgressAttemptMap.set(att.examId, summary);
        }
      }
    }

    const mapped: ExamSummaryDto[] = exams.map((exam) => {
      const sectionSummaries = exam.sections.map((s) => ({
        id: s.id,
        sectionType: s.sectionType,
        title: s.title,
        durationMinutes: s.durationMinutes,
        maxScore: s.maxScore,
        sortOrder: s.sortOrder,
        sectionAudioUrl: s.sectionAudioUrl,
        questionCount: s._count.questions,
      }));
      const questionCount = sectionSummaries.reduce(
        (sum, s) => sum + s.questionCount,
        0,
      );

      return {
        id: exam.id,
        slug: exam.slug,
        title: exam.title,
        jlptLevel: this.normalizeJlptLevel(exam.jlptLevel),
        totalDurationMinutes: exam.totalDurationMinutes,
        passTotalScore: exam.passTotalScore,
        passSectionMinScore: exam.passSectionMinScore,
        sectionCount: sectionSummaries.length,
        questionCount,
        sections: sectionSummaries,
        latestAttempt: userId ? (latestAttemptMap.get(exam.id) ?? null) : null,
        inProgressAttempt: userId
          ? (inProgressAttemptMap.get(exam.id) ?? null)
          : null,
        createdAt: exam.createdAt.toISOString(),
      };
    });

    mapped.sort((a, b) => {
      const levelDiff =
        (LEVEL_RANK[a.jlptLevel] ?? 99) - (LEVEL_RANK[b.jlptLevel] ?? 99);
      if (levelDiff !== 0) return levelDiff;
      return a.title.localeCompare(b.title);
    });

    return mapped;
  }

  async listMyAttempts(
    userId: string,
    query: ListMyAttemptsQueryDto,
  ): Promise<MyExamAttemptDto[]> {
    const limit = Math.min(50, Math.max(1, query.limit ?? 20));
    const attempts = await this.prisma.examAttempt.findMany({
      where: { userId },
      orderBy: { startedAt: 'desc' },
      take: limit,
      include: {
        exam: {
          include: {
            sections: {
              include: {
                _count: { select: { questions: true } },
              },
            },
          },
        },
        _count: {
          select: {
            answers: {
              where: {
                selectedOptionIndex: { not: null },
              },
            },
          },
        },
      },
    });

    return attempts.map((att) => {
      const questionCount = att.exam.sections.reduce(
        (sum, sec) => sum + sec._count.questions,
        0,
      );
      const diag = this.parseDiagnosticJson(att.diagnosticJson);
      return {
        id: att.id,
        examId: att.examId,
        examSlug: att.exam.slug,
        examTitle: att.exam.title,
        jlptLevel: this.normalizeJlptLevel(att.exam.jlptLevel),
        mode: this.normalizeMode(att.mode),
        status: this.normalizeStatus(att.status),
        startedAt: att.startedAt.toISOString(),
        submittedAt: att.submittedAt ? att.submittedAt.toISOString() : null,
        scoreSection1: att.scoreSection1,
        scoreSection2: att.scoreSection2,
        scoreSection3: att.scoreSection3,
        totalScore: att.totalScore,
        passTotalScore: att.exam.passTotalScore,
        passSectionMinScore: att.exam.passSectionMinScore,
        isPassed: att.isPassed,
        failedSectionMin: diag ? diag.failedSectionMin : null,
        answeredCount: att._count.answers,
        questionCount,
      };
    });
  }

  async startExam(
    examIdOrSlug: string,
    userId: string,
    dto: StartExamDto,
  ): Promise<StartExamResponseDto> {
    const exam = await this.prisma.exam.findFirst({
      where: UUID_REGEX.test(examIdOrSlug)
        ? { id: examIdOrSlug, isPublished: true }
        : { slug: examIdOrSlug, isPublished: true },
      include: {
        sections: {
          orderBy: { sortOrder: 'asc' },
          include: {
            questions: {
              orderBy: { sortOrder: 'asc' },
            },
          },
        },
      },
    });

    if (!exam) {
      throw new ApiException(
        'EXAM_NOT_FOUND',
        'Không tìm thấy đề thi thử',
        HttpStatus.NOT_FOUND,
      );
    }

    const mode: ExamMode = dto.mode ?? 'strict';
    const restart = Boolean(dto.restart);

    let attempt = !restart
      ? await this.prisma.examAttempt.findFirst({
          where: {
            userId,
            examId: exam.id,
            mode,
            status: 'in_progress',
          },
          orderBy: { startedAt: 'desc' },
        })
      : null;

    let resumed = true;
    if (!attempt) {
      resumed = false;
      attempt = await this.prisma.examAttempt.create({
        data: {
          userId,
          examId: exam.id,
          mode,
          status: 'in_progress',
        },
      });
    }

    const existingAnswers = resumed
      ? await this.prisma.examAnswer.findMany({
          where: { attemptId: attempt.id },
        })
      : [];

    // Strip correctOptionIndex, explanationVi, and listeningScriptJson strictly!
    const sections = exam.sections.map((section) => ({
      id: section.id,
      sectionType: section.sectionType,
      title: section.title,
      durationMinutes: section.durationMinutes,
      maxScore: section.maxScore,
      sortOrder: section.sortOrder,
      sectionAudioUrl: section.sectionAudioUrl,
      questions: section.questions.map((q) => ({
        id: q.id,
        sectionId: q.sectionId,
        sortOrder: q.sortOrder,
        skillTag: q.skillTag,
        mondai: q.mondai,
        mondaiInstruction: q.mondaiInstruction,
        promptText: q.promptText,
        passageText: q.passageText,
        imageUrl: q.imageUrl,
        audioUrl: q.audioUrl,
        audioStartMs: q.audioStartMs,
        audioEndMs: q.audioEndMs,
        optionsJson: this.parseOptionsJson(q.optionsJson),
        weight: q.weight,
      })),
    }));

    return {
      resumed,
      attempt: {
        id: attempt.id,
        examId: attempt.examId,
        mode: this.normalizeMode(attempt.mode),
        status: this.normalizeStatus(attempt.status),
        startedAt: attempt.startedAt.toISOString(),
      },
      exam: {
        id: exam.id,
        slug: exam.slug,
        title: exam.title,
        jlptLevel: this.normalizeJlptLevel(exam.jlptLevel),
        totalDurationMinutes: exam.totalDurationMinutes,
        passTotalScore: exam.passTotalScore,
        passSectionMinScore: exam.passSectionMinScore,
      },
      sections,
      savedAnswers: existingAnswers.map((a) => ({
        questionId: a.questionId,
        selectedOptionIndex: a.selectedOptionIndex,
        audioPlayedCount: a.audioPlayedCount,
      })),
    };
  }

  async saveAnswers(
    attemptId: string,
    userId: string,
    dto: SaveExamAnswersDto,
  ): Promise<SaveExamAnswersResponseDto> {
    if (!UUID_REGEX.test(attemptId)) {
      throw new ApiException(
        'EXAM_ATTEMPT_NOT_FOUND',
        'ID lượt thi không hợp lệ',
        HttpStatus.NOT_FOUND,
      );
    }

    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, userId },
      select: { id: true, examId: true, status: true },
    });

    if (!attempt) {
      throw new ApiException(
        'EXAM_ATTEMPT_NOT_FOUND',
        'Không tìm thấy lượt thi hoặc lượt thi không thuộc về bạn',
        HttpStatus.NOT_FOUND,
      );
    }

    if (attempt.status !== 'in_progress') {
      throw new ApiException(
        'EXAM_ALREADY_SUBMITTED',
        'Bài thi đã được nộp, không thể chỉnh sửa đáp án',
        HttpStatus.BAD_REQUEST,
      );
    }

    // Deduplicate batch (last write wins per questionId)
    const deduped = new Map<
      string,
      {
        selectedOptionIndex?: number | null;
        audioPlayedCount?: number;
      }
    >();
    for (const item of dto.answers) {
      const prev = deduped.get(item.questionId) ?? {};
      deduped.set(item.questionId, {
        selectedOptionIndex:
          item.selectedOptionIndex !== undefined
            ? item.selectedOptionIndex
            : prev.selectedOptionIndex,
        audioPlayedCount:
          item.audioPlayedCount !== undefined
            ? Math.max(prev.audioPlayedCount ?? 0, item.audioPlayedCount)
            : prev.audioPlayedCount,
      });
    }

    const questionIds = Array.from(deduped.keys());
    if (questionIds.length > 0) {
      const validQuestions = await this.prisma.examQuestion.findMany({
        where: {
          id: { in: questionIds },
          section: { examId: attempt.examId },
        },
        select: { id: true },
      });
      const validSet = new Set(validQuestions.map((q) => q.id));
      const invalidIds = questionIds.filter((id) => !validSet.has(id));
      if (invalidIds.length > 0) {
        throw new ApiException(
          'INVALID_QUESTION_ID',
          'Danh sách đáp án chứa câu hỏi không thuộc đề thi này',
          HttpStatus.BAD_REQUEST,
          { invalidQuestionIds: invalidIds },
        );
      }

      const existingRows = await this.prisma.examAnswer.findMany({
        where: {
          attemptId: attempt.id,
          questionId: { in: questionIds },
        },
      });
      const existingByQ = new Map(existingRows.map((r) => [r.questionId, r]));

      await this.prisma.$transaction(
        questionIds.map((questionId) => {
          const payload = deduped.get(questionId)!;
          const existing = existingByQ.get(questionId);
          const nextAudioCount =
            payload.audioPlayedCount !== undefined
              ? Math.max(existing?.audioPlayedCount ?? 0, payload.audioPlayedCount)
              : existing?.audioPlayedCount ?? 0;

          const updateData: Prisma.ExamAnswerUpdateInput = {
            audioPlayedCount: nextAudioCount,
            ...(payload.selectedOptionIndex !== undefined
              ? { selectedOptionIndex: payload.selectedOptionIndex }
              : {}),
          };

          return this.prisma.examAnswer.upsert({
            where: {
              attemptId_questionId: {
                attemptId: attempt.id,
                questionId,
              },
            },
            update: updateData,
            create: {
              attemptId: attempt.id,
              questionId,
              selectedOptionIndex: payload.selectedOptionIndex ?? null,
              audioPlayedCount: nextAudioCount,
            },
          });
        }),
      );
    }

    const totalAnsweredCount = await this.prisma.examAnswer.count({
      where: {
        attemptId: attempt.id,
        selectedOptionIndex: { not: null },
      },
    });

    return {
      attemptId: attempt.id,
      savedCount: questionIds.length,
      totalAnsweredCount,
      savedAt: new Date().toISOString(),
    };
  }

  async submitAttempt(
    attemptId: string,
    userId: string,
    _idempotencyKey?: string,
  ): Promise<SubmitExamResponseDto> {
    if (!UUID_REGEX.test(attemptId)) {
      throw new ApiException(
        'EXAM_ATTEMPT_NOT_FOUND',
        'ID lượt thi không hợp lệ',
        HttpStatus.NOT_FOUND,
      );
    }

    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, userId },
      include: {
        exam: {
          include: {
            sections: {
              orderBy: { sortOrder: 'asc' },
              include: {
                questions: {
                  orderBy: { sortOrder: 'asc' },
                },
              },
            },
          },
        },
        answers: true,
      },
    });

    if (!attempt) {
      throw new ApiException(
        'EXAM_ATTEMPT_NOT_FOUND',
        'Không tìm thấy lượt thi hoặc lượt thi không thuộc về bạn',
        HttpStatus.NOT_FOUND,
      );
    }

    if (attempt.status === 'submitted') {
      return this.buildAlreadySubmittedResponse(attempt, userId);
    }

    const scoring = gradeJlptExam({
      exam: {
        passTotalScore: attempt.exam.passTotalScore,
        passSectionMinScore: attempt.exam.passSectionMinScore,
      },
      sections: attempt.exam.sections.map((sec) => ({
        id: sec.id,
        sectionType: sec.sectionType,
        title: sec.title,
        maxScore: sec.maxScore,
        sortOrder: sec.sortOrder,
        questions: sec.questions.map((q) => ({
          id: q.id,
          skillTag: q.skillTag,
          correctOptionIndex: q.correctOptionIndex,
          weight: q.weight,
        })),
      })),
      answers: attempt.answers.map((a) => ({
        questionId: a.questionId,
        selectedOptionIndex: a.selectedOptionIndex,
      })),
    });

    const now = new Date();
    const xpEarned = scoring.isPassed ? EXAM_XP_PASSED : EXAM_XP_COMPLETED;
    const rawElapsedSeconds = Math.max(
      1,
      Math.round((now.getTime() - attempt.startedAt.getTime()) / 1000),
    );
    const maxExamSeconds = Math.max(60, attempt.exam.totalDurationMinutes * 60);
    const studySeconds = Math.min(rawElapsedSeconds, maxExamSeconds);

    return this.prisma.$transaction(async (tx) => {
      // Atomic status transition ensures idempotency even under concurrent submits
      const claim = await tx.examAttempt.updateMany({
        where: {
          id: attempt.id,
          userId,
          status: 'in_progress',
        },
        data: {
          status: 'submitted',
          submittedAt: now,
          scoreSection1: scoring.scoreSection1,
          scoreSection2: scoring.scoreSection2,
          scoreSection3: scoring.scoreSection3,
          totalScore: scoring.totalScore,
          isPassed: scoring.isPassed,
          diagnosticJson:
            scoring.diagnosticJson as unknown as Prisma.InputJsonValue,
        },
      });

      if (claim.count === 0) {
        const fresh = await tx.examAttempt.findUniqueOrThrow({
          where: { id: attempt.id },
          include: {
            exam: {
              include: {
                sections: {
                  orderBy: { sortOrder: 'asc' },
                  include: { questions: { orderBy: { sortOrder: 'asc' } } },
                },
              },
            },
            answers: true,
          },
        });
        return this.buildAlreadySubmittedResponse(fresh, userId, tx);
      }

      // Persist per-answer correctness
      if (attempt.answers.length > 0) {
        await Promise.all(
          attempt.answers.map((ans) =>
            tx.examAnswer.update({
              where: {
                attemptId_questionId: {
                  attemptId: attempt.id,
                  questionId: ans.questionId,
                },
              },
              data: {
                isCorrect: scoring.questionCorrectness.get(ans.questionId) ?? false,
              },
            }),
          ),
        );
      }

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
          xpEarned: { increment: xpEarned },
          studySeconds: { increment: studySeconds },
        },
        create: {
          userId,
          activityDate: todayDate,
          xpEarned,
          studySeconds,
        },
      });

      await tx.xpTransaction.create({
        data: {
          userId,
          sourceType: 'exam',
          sourceId: attempt.id,
          xpAmount: xpEarned,
        },
      });

      return {
        attemptId: attempt.id,
        examId: attempt.examId,
        status: 'submitted' as const,
        alreadySubmitted: false,
        submittedAt: now.toISOString(),
        scoreSection1: scoring.scoreSection1,
        scoreSection2: scoring.scoreSection2,
        scoreSection3: scoring.scoreSection3,
        totalScore: scoring.totalScore,
        isPassed: scoring.isPassed,
        diagnosticJson: scoring.diagnosticJson,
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

  async getAttemptResult(
    attemptId: string,
    userId: string,
  ): Promise<ExamAttemptResultDto> {
    if (!UUID_REGEX.test(attemptId)) {
      throw new ApiException(
        'EXAM_ATTEMPT_NOT_FOUND',
        'ID lượt thi không hợp lệ',
        HttpStatus.NOT_FOUND,
      );
    }

    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, userId },
      include: {
        exam: {
          include: {
            sections: {
              orderBy: { sortOrder: 'asc' },
              include: {
                questions: {
                  orderBy: { sortOrder: 'asc' },
                },
              },
            },
          },
        },
        answers: true,
      },
    });

    if (!attempt) {
      throw new ApiException(
        'EXAM_ATTEMPT_NOT_FOUND',
        'Không tìm thấy lượt thi hoặc lượt thi không thuộc về bạn',
        HttpStatus.NOT_FOUND,
      );
    }

    if (attempt.status !== 'submitted') {
      throw new ApiException(
        'EXAM_NOT_SUBMITTED',
        'Bài thi chưa được nộp, vui lòng nộp bài trước khi xem kết quả',
        HttpStatus.BAD_REQUEST,
      );
    }

    const answerMap = new Map(attempt.answers.map((a) => [a.questionId, a]));

    // Use persisted diagnosticJson or recompute fallback cleanly
    const diagnosticJson =
      this.parseDiagnosticJson(attempt.diagnosticJson) ??
      gradeJlptExam({
        exam: {
          passTotalScore: attempt.exam.passTotalScore,
          passSectionMinScore: attempt.exam.passSectionMinScore,
        },
        sections: attempt.exam.sections.map((sec) => ({
          id: sec.id,
          sectionType: sec.sectionType,
          title: sec.title,
          maxScore: sec.maxScore,
          sortOrder: sec.sortOrder,
          questions: sec.questions.map((q) => ({
            id: q.id,
            skillTag: q.skillTag,
            correctOptionIndex: q.correctOptionIndex,
            weight: q.weight,
          })),
        })),
        answers: attempt.answers.map((a) => ({
          questionId: a.questionId,
          selectedOptionIndex: a.selectedOptionIndex,
        })),
      }).diagnosticJson;

    const allQuestionIds = attempt.exam.sections.flatMap((s) =>
      s.questions.map((q) => q.id),
    );

    const [exportedCards, xpTx] = await Promise.all([
      allQuestionIds.length > 0
        ? this.prisma.srsCard.findMany({
            where: {
              userId,
              sourceType: 'exam',
              sourceRefId: { in: allQuestionIds },
            },
            select: { sourceRefId: true },
          })
        : Promise.resolve([]),
      this.prisma.xpTransaction.findFirst({
        where: {
          userId,
          sourceType: 'exam',
          sourceId: attempt.id,
        },
        orderBy: { createdAt: 'desc' },
        select: { xpAmount: true },
      }),
    ]);

    const exportedSet = new Set(
      exportedCards
        .map((c) => c.sourceRefId)
        .filter((id): id is string => Boolean(id)),
    );

    const diagSectionById = new Map(
      diagnosticJson.sections.map((ds) => [ds.sectionId, ds]),
    );

    let missedCount = 0;
    let exportableMissedCount = 0;

    const sections: ExamReviewSectionDto[] = attempt.exam.sections.map(
      (section) => {
        const diagSec = diagSectionById.get(section.id);
        const questions: ExamReviewQuestionDto[] = section.questions.map((q) => {
          const ans = answerMap.get(q.id);
          const selectedOptionIndex = ans?.selectedOptionIndex ?? null;
          const isCorrect =
            ans?.isCorrect ??
            (selectedOptionIndex !== null &&
              selectedOptionIndex === q.correctOptionIndex);
          const exportedToSrs = exportedSet.has(q.id);

          if (!isCorrect) {
            missedCount += 1;
            if (!exportedToSrs) {
              exportableMissedCount += 1;
            }
          }

          return {
            id: q.id,
            sectionId: q.sectionId,
            sortOrder: q.sortOrder,
            skillTag: q.skillTag,
            mondai: q.mondai,
            mondaiInstruction: q.mondaiInstruction,
            promptText: q.promptText,
            passageText: q.passageText,
            imageUrl: q.imageUrl,
            audioUrl: q.audioUrl,
            audioStartMs: q.audioStartMs,
            audioEndMs: q.audioEndMs,
            optionsJson: this.parseOptionsJson(q.optionsJson),
            weight: q.weight,
            selectedOptionIndex,
            correctOptionIndex: q.correctOptionIndex,
            isCorrect,
            explanationVi: q.explanationVi,
            listeningScriptJson: this.parseListeningScriptJson(
              q.listeningScriptJson,
            ),
            exportedToSrs,
          };
        });

        return {
          id: section.id,
          sectionType: section.sectionType,
          title: section.title,
          durationMinutes: section.durationMinutes,
          maxScore: section.maxScore,
          sortOrder: section.sortOrder,
          sectionAudioUrl: section.sectionAudioUrl,
          score: diagSec?.score ?? 0,
          correctCount: diagSec?.correctCount ?? 0,
          totalCount: diagSec?.totalCount ?? section.questions.length,
          passedMin: diagSec?.passedMin ?? true,
          questions,
        };
      },
    );

    const scoreSection1 =
      attempt.scoreSection1 ?? diagnosticJson.sections[0]?.score ?? 0;
    const scoreSection2 =
      attempt.scoreSection2 ?? diagnosticJson.sections[1]?.score ?? 0;
    const scoreSection3 =
      attempt.scoreSection3 ?? diagnosticJson.sections[2]?.score ?? 0;
    const totalScore = attempt.totalScore ?? diagnosticJson.totalScore;
    const isPassed = attempt.isPassed ?? diagnosticJson.passed;

    return {
      attempt: {
        id: attempt.id,
        examId: attempt.examId,
        mode: this.normalizeMode(attempt.mode),
        status: 'submitted',
        startedAt: attempt.startedAt.toISOString(),
        submittedAt: (attempt.submittedAt ?? attempt.startedAt).toISOString(),
        scoreSection1,
        scoreSection2,
        scoreSection3,
        totalScore,
        isPassed,
        xpEarned:
          xpTx?.xpAmount ?? (isPassed ? EXAM_XP_PASSED : EXAM_XP_COMPLETED),
      },
      exam: {
        id: attempt.exam.id,
        slug: attempt.exam.slug,
        title: attempt.exam.title,
        jlptLevel: this.normalizeJlptLevel(attempt.exam.jlptLevel),
        totalDurationMinutes: attempt.exam.totalDurationMinutes,
        passTotalScore: attempt.exam.passTotalScore,
        passSectionMinScore: attempt.exam.passSectionMinScore,
      },
      diagnosticJson,
      missedCount,
      exportableMissedCount,
      sections,
    };
  }

  async exportMissedToSrs(
    attemptId: string,
    userId: string,
    dto: ExportExamSrsDto,
  ): Promise<ExportExamSrsResponseDto> {
    if (!UUID_REGEX.test(attemptId)) {
      throw new ApiException(
        'EXAM_ATTEMPT_NOT_FOUND',
        'ID lượt thi không hợp lệ',
        HttpStatus.NOT_FOUND,
      );
    }

    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, userId },
      include: {
        exam: {
          include: {
            sections: {
              orderBy: { sortOrder: 'asc' },
              include: {
                questions: {
                  orderBy: { sortOrder: 'asc' },
                },
              },
            },
          },
        },
        answers: true,
      },
    });

    if (!attempt) {
      throw new ApiException(
        'EXAM_ATTEMPT_NOT_FOUND',
        'Không tìm thấy lượt thi hoặc lượt thi không thuộc về bạn',
        HttpStatus.NOT_FOUND,
      );
    }

    if (attempt.status !== 'submitted') {
      throw new ApiException(
        'EXAM_NOT_SUBMITTED',
        'Vui lòng nộp bài thi trước khi xuất câu sai sang SRS',
        HttpStatus.BAD_REQUEST,
      );
    }

    const answerMap = new Map(attempt.answers.map((a) => [a.questionId, a]));
    const allQuestions = attempt.exam.sections.flatMap((s) => s.questions);
    const missedQuestions = allQuestions.filter((q) => {
      const ans = answerMap.get(q.id);
      const isCorrect =
        ans?.isCorrect ??
        (ans?.selectedOptionIndex !== null &&
          ans?.selectedOptionIndex !== undefined &&
          ans.selectedOptionIndex === q.correctOptionIndex);
      return !isCorrect;
    });

    const requestedIds =
      dto.questionIds && dto.questionIds.length > 0
        ? new Set(dto.questionIds)
        : null;

    const targetQuestions = requestedIds
      ? missedQuestions.filter((q) => requestedIds.has(q.id))
      : missedQuestions;

    const deck = await this.ensureDefaultDeck(userId);

    if (targetQuestions.length === 0) {
      return {
        deckId: deck.id,
        addedCount: 0,
        skippedCount: 0,
        totalMissed: missedQuestions.length,
      };
    }

    const existingCards = await this.prisma.srsCard.findMany({
      where: {
        userId,
        sourceType: 'exam',
        sourceRefId: { in: targetQuestions.map((q) => q.id) },
      },
      select: { sourceRefId: true },
    });
    const existingRefSet = new Set(
      existingCards
        .map((c) => c.sourceRefId)
        .filter((id): id is string => Boolean(id)),
    );

    let addedCount = 0;
    let skippedCount = 0;

    for (const q of targetQuestions) {
      if (existingRefSet.has(q.id)) {
        skippedCount += 1;
        continue;
      }

      const options = this.parseOptionsJson(q.optionsJson);
      const correctOptionText = options[q.correctOptionIndex] ?? '';
      const frontText = this.buildConciseFrontText(
        q.promptText,
        correctOptionText,
      );
      const reading = this.extractKanaReading(q.skillTag, correctOptionText);
      const meaningVi =
        q.explanationVi.trim() ||
        (correctOptionText
          ? `Đáp án đúng: ${correctOptionText}`
          : 'Câu hỏi ôn tập từ đề thi thử JLPT');

      try {
        await this.prisma.srsCard.create({
          data: {
            userId,
            deckId: deck.id,
            sourceType: 'exam',
            sourceRefId: q.id,
            frontText,
            reading,
            meaningVi,
            contextSentence: q.promptText.trim(),
            audioUrl: q.audioUrl ?? null,
          },
        });
        existingRefSet.add(q.id);
        addedCount += 1;
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          skippedCount += 1;
        } else {
          throw err;
        }
      }
    }

    return {
      deckId: deck.id,
      addedCount,
      skippedCount,
      totalMissed: missedQuestions.length,
    };
  }

  private async ensureDefaultDeck(userId: string) {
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
        requestRetention: DEFAULT_SRS_RETENTION,
      },
    });
  }

  private async buildAlreadySubmittedResponse(
    attempt: {
      id: string;
      examId: string;
      startedAt: Date;
      submittedAt: Date | null;
      scoreSection1: number | null;
      scoreSection2: number | null;
      scoreSection3: number | null;
      totalScore: number | null;
      isPassed: boolean | null;
      diagnosticJson: Prisma.JsonValue;
      exam: {
        passTotalScore: number;
        passSectionMinScore: number;
        sections: Array<{
          id: string;
          sectionType: string;
          title: string;
          maxScore: number;
          sortOrder: number;
          questions: Array<{
            id: string;
            skillTag: string;
            correctOptionIndex: number;
            weight: number;
          }>;
        }>;
      };
      answers: Array<{
        questionId: string;
        selectedOptionIndex: number | null;
      }>;
    },
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<SubmitExamResponseDto> {
    const client = tx ?? this.prisma;
    const profile = await client.userProfile.findUnique({
      where: { userId },
      select: { totalXp: true, currentStreak: true, longestStreak: true },
    });

    const diagnosticJson =
      this.parseDiagnosticJson(attempt.diagnosticJson) ??
      gradeJlptExam({
        exam: {
          passTotalScore: attempt.exam.passTotalScore,
          passSectionMinScore: attempt.exam.passSectionMinScore,
        },
        sections: attempt.exam.sections,
        answers: attempt.answers,
      }).diagnosticJson;

    return {
      attemptId: attempt.id,
      examId: attempt.examId,
      status: 'submitted',
      alreadySubmitted: true,
      submittedAt: (attempt.submittedAt ?? attempt.startedAt).toISOString(),
      scoreSection1:
        attempt.scoreSection1 ?? diagnosticJson.sections[0]?.score ?? 0,
      scoreSection2:
        attempt.scoreSection2 ?? diagnosticJson.sections[1]?.score ?? 0,
      scoreSection3:
        attempt.scoreSection3 ?? diagnosticJson.sections[2]?.score ?? 0,
      totalScore: attempt.totalScore ?? diagnosticJson.totalScore,
      isPassed: attempt.isPassed ?? diagnosticJson.passed,
      diagnosticJson,
      gamification: {
        xpEarned: 0,
        totalXp: profile?.totalXp ?? 0,
        streakUpdated: false,
        currentStreak: profile?.currentStreak ?? 0,
        longestStreak: profile?.longestStreak ?? 0,
      },
    };
  }

  private buildConciseFrontText(
    promptText: string,
    correctOptionText: string,
  ): string {
    const cleanPrompt = promptText.replace(/\s+/g, ' ').trim();
    const bracketMatch = cleanPrompt.match(/【([^】]+)】/);
    if (bracketMatch && bracketMatch[1].trim().length > 0) {
      return bracketMatch[1].trim();
    }
    if (cleanPrompt.length <= 80) {
      return cleanPrompt || correctOptionText || 'JLPT Exam Question';
    }
    return `${cleanPrompt.slice(0, 77).trimEnd()}…`;
  }

  private extractKanaReading(
    skillTag: string,
    correctOptionText: string,
  ): string | null {
    const trimmed = correctOptionText.trim();
    if (!trimmed) return null;
    if (
      skillTag.toLowerCase() === 'kanji' &&
      /^[\u3040-\u30ffー・\s]+$/.test(trimmed)
    ) {
      return trimmed.slice(0, 255);
    }
    return null;
  }

  private parseOptionsJson(raw: Prisma.JsonValue): string[] {
    if (!Array.isArray(raw)) return [];
    return raw.map((item) => String(item ?? ''));
  }

  private parseListeningScriptJson(
    raw: Prisma.JsonValue | null,
  ): ListeningScriptLineDto[] | null {
    if (!raw || !Array.isArray(raw)) return null;
    const lines: ListeningScriptLineDto[] = [];
    for (const entry of raw) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const obj = entry as Record<string, unknown>;
        const text = String(obj.text ?? '').trim();
        if (text) {
          lines.push({
            speaker: String(obj.speaker ?? '').trim(),
            text,
          });
        }
      }
    }
    return lines.length > 0 ? lines : null;
  }

  private parseDiagnosticJson(
    raw: Prisma.JsonValue | null,
  ): ExamDiagnosticJson | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const obj = raw as unknown as ExamDiagnosticJson;
    if (
      typeof obj.totalScore === 'number' &&
      Array.isArray(obj.sections) &&
      obj.skills &&
      typeof obj.skills === 'object'
    ) {
      return obj;
    }
    return null;
  }

  private normalizeJlptLevel(raw: string): ExamJlptLevel {
    if (raw === 'N5' || raw === 'N4' || raw === 'N3' || raw === 'N2') {
      return raw;
    }
    return 'N3';
  }

  private normalizeMode(raw: string): ExamMode {
    return raw === 'practice' ? 'practice' : 'strict';
  }

  private normalizeStatus(raw: string): ExamAttemptStatus {
    return raw === 'submitted' ? 'submitted' : 'in_progress';
  }
}
