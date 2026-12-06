import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { computeNextStreak, getLocalDateForDb } from '../common/date.util';
import { ApiException } from '../common/http-exception.filter';
import { signMediaUrl } from '../common/media-signer';
import {
  DictionaryService,
  normalizeJapaneseTerm,
} from '../dictionary/dictionary.service';
import { PrismaService } from '../prisma/prisma.service';
import { SrsService, normalizeCardTags } from '../srs/srs.service';
import {
  CreateExamNoteDto,
  CreateExamNoteResponseDto,
  EnrichExamNotesResponseDto,
  ExamAttemptResultDto,
  ExamAttemptStatus,
  ExamAttemptSummaryDto,
  ExamJlptLevel,
  ExamMode,
  ExamNoteDto,
  ExamNotesListResponseDto,
  ExamReviewQuestionDto,
  ExamReviewSectionDto,
  ExamSummaryDto,
  ExportExamNotesSrsDto,
  ExportExamNotesSrsResponseDto,
  ExportExamSrsDto,
  ExportExamSrsResponseDto,
  ListExamNotesQueryDto,
  ListExamsQueryDto,
  ListMyAttemptsQueryDto,
  ListeningScriptLineDto,
  MyExamAttemptDto,
  SaveExamAnswersDto,
  SaveExamAnswersResponseDto,
  StartExamDto,
  StartExamResponseDto,
  SubmitExamResponseDto,
  UpdateExamNoteDto,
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
const EXAM_XP_PASSED = 50;
const EXAM_XP_COMPLETED = 25;
const EXAM_DAILY_XP_CAP = 100;
const STRICT_DEADLINE_GRACE_MS = 30_000;
const MAX_ENRICH_NOTES_PER_CALL = 30;
const MAX_EXAM_NOTES_PER_EXAM = 500;
const MAX_EXAM_ATTEMPTS_PER_USER = 200;
const MAX_IN_PROGRESS_PER_EXAM = 5;
const LIST_EXAMS_ATTEMPTS_TAKE = 100;
const FALLBACK_SRS_MEANING_VI = '(Chưa nhập nghĩa — bấm sửa trong SRS)';
const INLINE_EXAM_MEDIA_PATH_RE =
  /\/media\/exams\/[A-Za-z0-9_./%-]+\.(?:mp3|wav|ogg|m4a|png|jpe?g|webp|gif)(?:\?[A-Za-z0-9_=&%-]*)?/gi;

function signEmbeddedExamMediaPaths(text: string | null): string | null {
  if (!text || !text.includes('/media/exams/')) return text;
  return text.replace(
    INLINE_EXAM_MEDIA_PATH_RE,
    (match) => signMediaUrl(match) ?? match,
  );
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

const EXAM_NOTE_INCLUDE = {
  question: {
    select: {
      id: true,
      sortOrder: true,
      explanationVi: true,
      section: {
        select: {
          sortOrder: true,
        },
      },
    },
  },
} satisfies Prisma.ExamNoteInclude;

type ExamNoteWithQuestion = Prisma.ExamNoteGetPayload<{
  include: typeof EXAM_NOTE_INCLUDE;
}>;

@Injectable()
export class ExamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dictionaryService: DictionaryService,
    private readonly srsService: SrsService,
  ) {}

  async listExams(
    query: ListExamsQueryDto,
    userId?: string,
  ): Promise<ExamSummaryDto[]> {
    const examWhere: Prisma.ExamWhereInput = {
      isPublished: true,
      slug: { not: null },
      ...(query.level ? { jlptLevel: query.level } : {}),
    };

    // Fetch exam metadata and user attempts in parallel; explicitly exclude diagnosticJson
    const [exams, attempts] = await Promise.all([
      this.prisma.exam.findMany({
        where: examWhere,
        select: {
          id: true,
          slug: true,
          title: true,
          jlptLevel: true,
          totalDurationMinutes: true,
          passTotalScore: true,
          passSectionMinScore: true,
          createdAt: true,
          sections: {
            orderBy: { sortOrder: 'asc' },
            select: {
              id: true,
              sectionType: true,
              title: true,
              durationMinutes: true,
              maxScore: true,
              sortOrder: true,
              sectionAudioUrl: true,
              _count: {
                select: { questions: true },
              },
            },
          },
        },
        orderBy: [{ title: 'asc' }],
      }),
      userId
        ? this.prisma.examAttempt.findMany({
            where: {
              userId,
              exam: examWhere,
            },
            select: {
              id: true,
              examId: true,
              mode: true,
              status: true,
              startedAt: true,
              submittedAt: true,
              scoreSection1: true,
              scoreSection2: true,
              scoreSection3: true,
              totalScore: true,
              isPassed: true,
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
            take: LIST_EXAMS_ATTEMPTS_TAKE,
          })
        : Promise.resolve([]),
    ]);

    const latestAttemptMap = new Map<string, ExamAttemptSummaryDto>();
    const inProgressAttemptMap = new Map<string, ExamAttemptSummaryDto>();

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

    const mapped: ExamSummaryDto[] = exams.map((exam) => {
      const sectionSummaries = exam.sections.map((s) => ({
        id: s.id,
        sectionType: s.sectionType,
        title: s.title,
        durationMinutes: s.durationMinutes,
        maxScore: s.maxScore,
        sortOrder: s.sortOrder,
        sectionAudioUrl: userId ? signMediaUrl(s.sectionAudioUrl) : null,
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
      if (a.slug && b.slug) return b.slug.localeCompare(a.slug);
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
      select: {
        id: true,
        examId: true,
        mode: true,
        status: true,
        startedAt: true,
        submittedAt: true,
        scoreSection1: true,
        scoreSection2: true,
        scoreSection3: true,
        totalScore: true,
        isPassed: true,
        diagnosticJson: true,
        exam: {
          select: {
            slug: true,
            title: true,
            jlptLevel: true,
            passTotalScore: true,
            passSectionMinScore: true,
            sections: {
              select: {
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
              select: {
                id: true,
                sectionId: true,
                sortOrder: true,
                skillTag: true,
                mondai: true,
                mondaiInstruction: true,
                promptText: true,
                passageText: true,
                imageUrl: true,
                audioUrl: true,
                audioStartMs: true,
                audioEndMs: true,
                optionsJson: true,
                weight: true,
              },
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
      await this.enforceExamAttemptCaps(userId, exam.id);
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
    // Sign every /media/exams/* URL with a short-lived HMAC signature.
    const sections = exam.sections.map((section) => ({
      id: section.id,
      sectionType: section.sectionType,
      title: section.title,
      durationMinutes: section.durationMinutes,
      maxScore: section.maxScore,
      sortOrder: section.sortOrder,
      sectionAudioUrl: signMediaUrl(section.sectionAudioUrl),
      questions: section.questions.map((q) => ({
        id: q.id,
        sectionId: q.sectionId,
        sortOrder: q.sortOrder,
        skillTag: q.skillTag,
        mondai: q.mondai,
        mondaiInstruction: signEmbeddedExamMediaPaths(q.mondaiInstruction),
        promptText: signEmbeddedExamMediaPaths(q.promptText) ?? q.promptText,
        passageText: signEmbeddedExamMediaPaths(q.passageText),
        imageUrl: signMediaUrl(q.imageUrl),
        audioUrl: signMediaUrl(q.audioUrl),
        audioStartMs: q.audioStartMs,
        audioEndMs: q.audioEndMs,
        optionsJson: this.parseOptionsJson(q.optionsJson).map(
          (opt) => signEmbeddedExamMediaPaths(opt) ?? opt,
        ),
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

    return this.prisma.$transaction(async (tx) => {
      // Acquire row-level lock on exam_attempts to serialize with submitAttempt
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT id
        FROM exam_attempts
        WHERE id = ${attemptId}::uuid AND user_id = ${userId}::uuid
        FOR UPDATE
      `);

      if (lockedRows.length === 0) {
        throw new ApiException(
          'EXAM_ATTEMPT_NOT_FOUND',
          'Không tìm thấy lượt thi hoặc lượt thi không thuộc về bạn',
          HttpStatus.NOT_FOUND,
        );
      }

      const attempt = await tx.examAttempt.findUnique({
        where: { id: attemptId },
        select: {
          id: true,
          examId: true,
          mode: true,
          status: true,
          startedAt: true,
          exam: {
            select: {
              totalDurationMinutes: true,
            },
          },
        },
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

      if (attempt.mode === 'strict') {
        const deadlineMs =
          attempt.startedAt.getTime() +
          attempt.exam.totalDurationMinutes * 60_000 +
          STRICT_DEADLINE_GRACE_MS;
        if (Date.now() > deadlineMs) {
          throw new ApiException(
            'EXAM_TIME_EXPIRED',
            'Hết thời gian làm bài ở chế độ Nghiêm túc (Strict). Vui lòng nộp bài.',
            HttpStatus.BAD_REQUEST,
          );
        }
      }

      if (questionIds.length > 0) {
        const validQuestions = await tx.examQuestion.findMany({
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

        const existingRows = await tx.examAnswer.findMany({
          where: {
            attemptId: attempt.id,
            questionId: { in: questionIds },
          },
        });
        const existingByQ = new Map(existingRows.map((r) => [r.questionId, r]));

        for (const questionId of questionIds) {
          const payload = deduped.get(questionId)!;
          const existing = existingByQ.get(questionId);
          const nextAudioCount =
            payload.audioPlayedCount !== undefined
              ? Math.max(
                  existing?.audioPlayedCount ?? 0,
                  payload.audioPlayedCount,
                )
              : existing?.audioPlayedCount ?? 0;

          const updateData: Prisma.ExamAnswerUpdateInput = {
            audioPlayedCount: nextAudioCount,
            ...(payload.selectedOptionIndex !== undefined
              ? { selectedOptionIndex: payload.selectedOptionIndex }
              : {}),
          };

          await tx.examAnswer.upsert({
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
        }
      }

      const totalAnsweredCount = await tx.examAnswer.count({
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
    });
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

    return this.prisma.$transaction(async (tx) => {
      // Acquire row-level lock on exam_attempts BEFORE loading answers or grading
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT id
        FROM exam_attempts
        WHERE id = ${attemptId}::uuid AND user_id = ${userId}::uuid
        FOR UPDATE
      `);

      if (lockedRows.length === 0) {
        throw new ApiException(
          'EXAM_ATTEMPT_NOT_FOUND',
          'Không tìm thấy lượt thi hoặc lượt thi không thuộc về bạn',
          HttpStatus.NOT_FOUND,
        );
      }

      const attempt = await tx.examAttempt.findFirst({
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
        return this.buildAlreadySubmittedResponse(attempt, userId, tx);
      }

      const scoring = gradeJlptExam({
        exam: {
          jlptLevel: attempt.exam.jlptLevel,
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
      const totalQuestions = attempt.exam.sections.reduce(
        (sum, sec) => sum + sec.questions.length,
        0,
      );
      const answeredCount = attempt.answers.filter(
        (a) =>
          a.selectedOptionIndex !== null && a.selectedOptionIndex !== undefined,
      ).length;
      const minAnswersForXp = Math.min(3, totalQuestions);
      const eligibleForCompletionXp =
        totalQuestions > 0 && answeredCount >= minAnswersForXp;
      const rawXpEarned = scoring.isPassed
        ? EXAM_XP_PASSED
        : eligibleForCompletionXp
          ? EXAM_XP_COMPLETED
          : 0;

      const rawElapsedSeconds = Math.max(
        1,
        Math.round((now.getTime() - attempt.startedAt.getTime()) / 1000),
      );
      // Allow expired strict attempts to submit & be graded, but clamp studySeconds strictly to exam duration
      const strictDurationSeconds = Math.max(
        0,
        attempt.exam.totalDurationMinutes * 60,
      );
      const maxExamSeconds =
        attempt.mode === 'strict'
          ? strictDurationSeconds
          : Math.max(60, strictDurationSeconds);
      const studySeconds = Math.min(rawElapsedSeconds, maxExamSeconds);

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

      // Persist per-answer correctness for the locked snapshot of answers
      for (const ans of attempt.answers) {
        await tx.examAnswer.update({
          where: {
            attemptId_questionId: {
              attemptId: attempt.id,
              questionId: ans.questionId,
            },
          },
          data: {
            isCorrect: scoring.questionCorrectness.get(ans.questionId) ?? false,
          },
        });
      }

      // Ensure profile exists and lock user_profiles row so daily exam XP cap is race-free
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

      let xpEarned = 0;
      let totalXp = profile.totalXp;
      let streakUpdated = false;
      let currentStreak = profile.currentStreak;
      let longestStreak = profile.longestStreak;

      if (rawXpEarned > 0) {
        const todayDate = getLocalDateForDb(profile.timezone, now);
        const startOfTodayUtc = getStartOfLocalDayUtc(profile.timezone, now);

        const todayExamXpAgg = await tx.xpTransaction.aggregate({
          where: {
            userId,
            sourceType: 'exam',
            createdAt: { gte: startOfTodayUtc },
          },
          _sum: { xpAmount: true },
        });
        const examXpToday = todayExamXpAgg._sum.xpAmount ?? 0;
        const remainingDailyXp = Math.max(0, EXAM_DAILY_XP_CAP - examXpToday);
        xpEarned = Math.min(rawXpEarned, remainingDailyXp);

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
            ...(xpEarned > 0 ? { xpEarned: { increment: xpEarned } } : {}),
            studySeconds: { increment: studySeconds },
          },
          create: {
            userId,
            activityDate: todayDate,
            xpEarned,
            studySeconds,
          },
        });

        if (xpEarned > 0) {
          await tx.xpTransaction.create({
            data: {
              userId,
              sourceType: 'exam',
              sourceId: attempt.id,
              xpAmount: xpEarned,
            },
          });
        }

        totalXp = updatedProfile.totalXp;
        streakUpdated = streak.streakUpdated;
        currentStreak = streak.currentStreak;
        longestStreak = streak.longestStreak;
      }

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
          totalXp,
          streakUpdated,
          currentStreak,
          longestStreak,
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
          jlptLevel: attempt.exam.jlptLevel,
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
            mondaiInstruction: signEmbeddedExamMediaPaths(q.mondaiInstruction),
            promptText: signEmbeddedExamMediaPaths(q.promptText) ?? q.promptText,
            passageText: signEmbeddedExamMediaPaths(q.passageText),
            imageUrl: signMediaUrl(q.imageUrl),
            audioUrl: signMediaUrl(q.audioUrl),
            audioStartMs: q.audioStartMs,
            audioEndMs: q.audioEndMs,
            optionsJson: this.parseOptionsJson(q.optionsJson).map(
              (opt) => signEmbeddedExamMediaPaths(opt) ?? opt,
            ),
            weight: q.weight,
            selectedOptionIndex,
            correctOptionIndex: q.correctOptionIndex,
            isCorrect,
            explanationVi:
              signEmbeddedExamMediaPaths(q.explanationVi) ?? q.explanationVi,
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
          sectionAudioUrl: signMediaUrl(section.sectionAudioUrl),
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
        xpEarned: xpTx?.xpAmount ?? 0,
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

    let deck: { id: string; name: string };
    if (dto.deckId) {
      const explicitDeck = await this.prisma.srsDeck.findFirst({
        where: { id: dto.deckId, userId },
        select: { id: true, name: true },
      });
      if (!explicitDeck) {
        throw new ApiException(
          'SRS_001',
          'Không tìm thấy bộ thẻ hoặc bộ thẻ không thuộc người dùng',
          HttpStatus.NOT_FOUND,
        );
      }
      deck = explicitDeck;
    } else if (targetQuestions.length === 0) {
      const existingWrongDeck = await this.prisma.srsDeck.findFirst({
        where: {
          userId,
          sourceType: 'exam_wrong',
          sourceRefId: attempt.exam.id,
        },
        orderBy: { createdAt: 'asc' },
        select: { id: true, name: true },
      });
      deck = existingWrongDeck ?? (await this.srsService.ensureDefaultDeck(userId));
    } else {
      const resolved = await this.srsService.findOrCreateTypedDeck(userId, {
        sourceType: 'exam_wrong',
        sourceRefId: attempt.exam.id,
        defaultName: `Câu sai: ${attempt.exam.title}`.slice(0, 120),
      });
      deck = resolved.deck;
    }

    if (targetQuestions.length === 0) {
      return {
        deckId: deck.id,
        deckName: deck.name,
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

    const newQuestionsCount = targetQuestions.filter(
      (q) => !existingRefSet.has(q.id),
    ).length;
    if (newQuestionsCount > 0) {
      await this.srsService.assertCardCapacity(userId, newQuestionsCount);
    }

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
      deckName: deck.name,
      addedCount,
      skippedCount,
      totalMissed: missedQuestions.length,
    };
  }

  // ======================================================
  // Exam Word Notes CRUD + Batch Enrich + Batch SRS Export
  // ======================================================

  async getExamNotes(
    examIdOrSlug: string,
    userId: string,
    query: ListExamNotesQueryDto,
  ): Promise<ExamNotesListResponseDto> {
    const exam = await this.resolveExamOrThrow(examIdOrSlug);

    const [notes, linkedDeck, canExposeExplanationHint] = await Promise.all([
      this.prisma.examNote.findMany({
        where: {
          userId,
          examId: exam.id,
          ...(query.attemptId ? { attemptId: query.attemptId } : {}),
          ...(query.questionId ? { questionId: query.questionId } : {}),
        },
        include: EXAM_NOTE_INCLUDE,
        orderBy: [{ createdAt: 'desc' }],
        take: MAX_EXAM_NOTES_PER_EXAM,
      }),
      this.srsService.findExamNotesDeckSummary(userId, exam.id),
      this.canExposeExplanationHints(userId, exam.id, query.attemptId),
    ]);

    return {
      examId: exam.id,
      examSlug: exam.slug,
      examTitle: exam.title,
      linkedDeck,
      notes: notes.map((note) =>
        this.serializeExamNote(note, canExposeExplanationHint),
      ),
    };
  }

  async createExamNote(
    examIdOrSlug: string,
    userId: string,
    dto: CreateExamNoteDto,
  ): Promise<CreateExamNoteResponseDto> {
    const exam = await this.resolveExamOrThrow(examIdOrSlug);

    const surfaceText = (dto.surfaceText ?? '').trim().slice(0, 200);
    if (!surfaceText) {
      throw new ApiException(
        'VALIDATION_ERROR',
        'Từ vựng cần ghim không được để trống',
        HttpStatus.BAD_REQUEST,
      );
    }

    const normalizedText = (
      normalizeJapaneseTerm(surfaceText) || surfaceText
    ).slice(0, 200);

    let isActiveStrictAttempt = false;
    if (dto.attemptId) {
      const attempt = await this.prisma.examAttempt.findFirst({
        where: { id: dto.attemptId, userId, examId: exam.id },
        select: { id: true, mode: true, status: true },
      });
      if (!attempt) {
        throw new ApiException(
          'EXAM_ATTEMPT_NOT_FOUND',
          'Không tìm thấy lượt thi hợp lệ thuộc đề thi này',
          HttpStatus.NOT_FOUND,
        );
      }
      isActiveStrictAttempt =
        attempt.mode === 'strict' && attempt.status === 'in_progress';
    }

    // ALWAYS verify server-side whether the user has ANY active strict attempt on this exam,
    // regardless of whether dto.attemptId was provided
    if (!isActiveStrictAttempt) {
      const activeStrict = await this.prisma.examAttempt.findFirst({
        where: {
          userId,
          examId: exam.id,
          mode: 'strict',
          status: 'in_progress',
        },
        select: { id: true },
      });
      isActiveStrictAttempt = Boolean(activeStrict);
    }

    if (dto.questionId) {
      const question = await this.prisma.examQuestion.findFirst({
        where: { id: dto.questionId, section: { examId: exam.id } },
        select: { id: true },
      });
      if (!question) {
        throw new ApiException(
          'INVALID_QUESTION_ID',
          'Câu hỏi không thuộc đề thi này',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    // Server-side Strict Mode enforcement: never auto-enrich or expose explanation hints during an active strict attempt
    const shouldAutoEnrich = !isActiveStrictAttempt && dto.autoEnrich !== false;
    const canExposeExplanationHint =
      !isActiveStrictAttempt && shouldAutoEnrich
        ? await this.canExposeExplanationHints(userId, exam.id, dto.attemptId)
        : false;

    const existing = await this.prisma.examNote.findUnique({
      where: {
        userId_examId_normalizedText: {
          userId,
          examId: exam.id,
          normalizedText,
        },
      },
      include: EXAM_NOTE_INCLUDE,
    });

    if (existing) {
      const updateData: Prisma.ExamNoteUpdateInput = {};

      if (typeof dto.userNote === 'string' && dto.userNote.trim()) {
        updateData.userNote = dto.userNote.trim();
      }
      if (typeof dto.contextSentence === 'string' && dto.contextSentence.trim()) {
        updateData.contextSentence = dto.contextSentence.trim();
      }
      if (!isActiveStrictAttempt && typeof dto.lemma === 'string' && dto.lemma.trim()) {
        updateData.lemma = dto.lemma.trim().slice(0, 200);
      }
      if (!isActiveStrictAttempt && typeof dto.reading === 'string' && dto.reading.trim()) {
        updateData.reading = dto.reading.trim().slice(0, 255);
      }
      if (!isActiveStrictAttempt && typeof dto.meaningVi === 'string' && dto.meaningVi.trim()) {
        updateData.meaningVi = dto.meaningVi.trim();
      }
      if (!existing.questionId && dto.questionId) {
        updateData.question = { connect: { id: dto.questionId } };
      }
      if (!existing.attemptId && dto.attemptId) {
        updateData.attempt = { connect: { id: dto.attemptId } };
      }

      if (shouldAutoEnrich && (!existing.reading || !existing.lemma)) {
        const enriched = await this.dictionaryService.enrichTerm(normalizedText);
        if (!existing.lemma && !updateData.lemma && enriched.lemma) {
          updateData.lemma = enriched.lemma.slice(0, 200);
        }
        if (!existing.reading && !updateData.reading && enriched.reading) {
          updateData.reading = enriched.reading.slice(0, 255);
        }
        if (
          !existing.meaningVi &&
          !updateData.meaningVi &&
          enriched.dictFound &&
          enriched.meaningsVi.length > 0
        ) {
          updateData.meaningVi = enriched.meaningsVi.join('; ');
        }
        if (!existing.pos && enriched.pos) {
          updateData.pos = enriched.pos.slice(0, 30);
        }
        if (!existing.jlptLevel && enriched.jlptLevel) {
          updateData.jlptLevel = enriched.jlptLevel.slice(0, 5);
        }
      }

      const finalExisting =
        Object.keys(updateData).length > 0
          ? await this.prisma.examNote.update({
              where: { id: existing.id },
              data: updateData,
              include: EXAM_NOTE_INCLUDE,
            })
          : existing;

      return {
        created: false,
        note: this.serializeExamNote(finalExisting, canExposeExplanationHint),
      };
    }

    const existingNotesCount = await this.prisma.examNote.count({
      where: { userId, examId: exam.id },
    });
    if (existingNotesCount >= MAX_EXAM_NOTES_PER_EXAM) {
      throw new ApiException(
        'EXAM_NOTES_LIMIT',
        `Bạn đã đạt giới hạn tối đa ${MAX_EXAM_NOTES_PER_EXAM} ghi chú cho đề thi này. Vui lòng xóa bớt ghi chú cũ.`,
        HttpStatus.BAD_REQUEST,
        { limit: MAX_EXAM_NOTES_PER_EXAM },
      );
    }

    let lemma: string | null =
      !isActiveStrictAttempt && dto.lemma?.trim()
        ? dto.lemma.trim().slice(0, 200)
        : null;
    let reading: string | null =
      !isActiveStrictAttempt && dto.reading?.trim()
        ? dto.reading.trim().slice(0, 255)
        : null;
    let meaningVi: string | null = !isActiveStrictAttempt
      ? dto.meaningVi?.trim() || null
      : null;
    let pos: string | null = null;
    let jlptLevel: string | null = null;

    if (shouldAutoEnrich) {
      const enriched = await this.dictionaryService.enrichTerm(normalizedText);
      if (!lemma && enriched.lemma) {
        lemma = enriched.lemma.slice(0, 200);
      }
      if (!reading && enriched.reading) {
        reading = enriched.reading.slice(0, 255);
      }
      if (!meaningVi && enriched.dictFound && enriched.meaningsVi.length > 0) {
        meaningVi = enriched.meaningsVi.join('; ');
      }
      if (enriched.pos) {
        pos = enriched.pos.slice(0, 30);
      }
      if (enriched.jlptLevel) {
        jlptLevel = enriched.jlptLevel.slice(0, 5);
      }
    }

    try {
      const created = await this.prisma.examNote.create({
        data: {
          userId,
          examId: exam.id,
          attemptId: dto.attemptId ?? null,
          questionId: dto.questionId ?? null,
          surfaceText,
          normalizedText,
          lemma,
          reading,
          meaningVi,
          contextSentence: dto.contextSentence?.trim() || null,
          userNote: dto.userNote?.trim() || null,
          pos,
          jlptLevel,
        },
        include: EXAM_NOTE_INCLUDE,
      });

      return {
        created: true,
        note: this.serializeExamNote(created, canExposeExplanationHint),
      };
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const raced = await this.prisma.examNote.findUniqueOrThrow({
          where: {
            userId_examId_normalizedText: {
              userId,
              examId: exam.id,
              normalizedText,
            },
          },
          include: EXAM_NOTE_INCLUDE,
        });
        return {
          created: false,
          note: this.serializeExamNote(raced, canExposeExplanationHint),
        };
      }
      throw err;
    }
  }

  async enrichExamNotes(
    examIdOrSlug: string,
    userId: string,
  ): Promise<EnrichExamNotesResponseDto> {
    const exam = await this.resolveExamOrThrow(examIdOrSlug);

    const activeStrictAttempt = await this.prisma.examAttempt.findFirst({
      where: { userId, examId: exam.id, mode: 'strict', status: 'in_progress' },
      select: { id: true },
    });

    if (activeStrictAttempt) {
      throw new ApiException(
        'EXAM_STRICT_MODE_ACTIVE',
        'Không thể tự động tra từ khi đang làm bài thi ở chế độ Nghiêm túc (Strict)',
        HttpStatus.BAD_REQUEST,
      );
    }

    const [notes, canExposeExplanationHint] = await Promise.all([
      this.prisma.examNote.findMany({
        where: { userId, examId: exam.id },
        include: EXAM_NOTE_INCLUDE,
        orderBy: [{ createdAt: 'desc' }],
        take: MAX_EXAM_NOTES_PER_EXAM,
      }),
      this.canExposeExplanationHints(userId, exam.id),
    ]);

    let enrichedCount = 0;
    let processedCount = 0;
    const updatedNotes: ExamNoteWithQuestion[] = [];

    for (const note of notes) {
      const needsEnrich = !note.reading?.trim() || !note.lemma?.trim();
      if (!needsEnrich || processedCount >= MAX_ENRICH_NOTES_PER_CALL) {
        updatedNotes.push(note);
        continue;
      }

      processedCount += 1;
      const enriched = await this.dictionaryService.enrichTerm(
        note.surfaceText || note.normalizedText,
      );

      const patch: Prisma.ExamNoteUpdateInput = {};
      if (!note.lemma?.trim() && enriched.lemma) {
        patch.lemma = enriched.lemma.slice(0, 200);
      }
      if (!note.reading?.trim() && enriched.reading) {
        patch.reading = enriched.reading.slice(0, 255);
      }
      if (
        !note.meaningVi?.trim() &&
        enriched.dictFound &&
        enriched.meaningsVi.length > 0
      ) {
        patch.meaningVi = enriched.meaningsVi.join('; ');
      }
      if (!note.pos?.trim() && enriched.pos) {
        patch.pos = enriched.pos.slice(0, 30);
      }
      if (!note.jlptLevel?.trim() && enriched.jlptLevel) {
        patch.jlptLevel = enriched.jlptLevel.slice(0, 5);
      }

      if (Object.keys(patch).length > 0) {
        const saved = await this.prisma.examNote.update({
          where: { id: note.id },
          data: patch,
          include: EXAM_NOTE_INCLUDE,
        });
        enrichedCount += 1;
        updatedNotes.push(saved);
      } else {
        updatedNotes.push(note);
      }
    }

    return {
      enrichedCount,
      notes: updatedNotes.map((note) =>
        this.serializeExamNote(note, canExposeExplanationHint),
      ),
    };
  }

  async updateExamNote(
    examIdOrSlug: string,
    noteId: string,
    userId: string,
    dto: UpdateExamNoteDto,
  ): Promise<ExamNoteDto> {
    const exam = await this.resolveExamOrThrow(examIdOrSlug);

    if (!UUID_REGEX.test(noteId)) {
      throw new ApiException(
        'EXAM_NOTE_NOT_FOUND',
        'Không tìm thấy ghi chú từ vựng',
        HttpStatus.NOT_FOUND,
      );
    }

    const existing = await this.prisma.examNote.findFirst({
      where: { id: noteId, userId, examId: exam.id },
      include: EXAM_NOTE_INCLUDE,
    });

    if (!existing) {
      throw new ApiException(
        'EXAM_NOTE_NOT_FOUND',
        'Không tìm thấy ghi chú từ vựng',
        HttpStatus.NOT_FOUND,
      );
    }

    const data: Prisma.ExamNoteUpdateInput = {};

    if (dto.surfaceText !== undefined) {
      const nextSurface = dto.surfaceText.trim().slice(0, 200);
      if (!nextSurface) {
        throw new ApiException(
          'VALIDATION_ERROR',
          'Từ vựng không được để trống',
          HttpStatus.BAD_REQUEST,
        );
      }
      const nextNormalized = (
        normalizeJapaneseTerm(nextSurface) || nextSurface
      ).slice(0, 200);

      if (nextNormalized !== existing.normalizedText) {
        const conflict = await this.prisma.examNote.findUnique({
          where: {
            userId_examId_normalizedText: {
              userId,
              examId: exam.id,
              normalizedText: nextNormalized,
            },
          },
          select: { id: true },
        });
        if (conflict && conflict.id !== existing.id) {
          throw new ApiException(
            'EXAM_NOTE_DUPLICATE',
            'Từ vựng này đã tồn tại trong sổ từ của đề thi',
            HttpStatus.CONFLICT,
          );
        }
      }

      data.surfaceText = nextSurface;
      data.normalizedText = nextNormalized;
    }

    if (dto.lemma !== undefined) {
      data.lemma =
        dto.lemma === null ? null : dto.lemma.trim().slice(0, 200) || null;
    }
    if (dto.reading !== undefined) {
      data.reading =
        dto.reading === null ? null : dto.reading.trim().slice(0, 255) || null;
    }
    if (dto.meaningVi !== undefined) {
      data.meaningVi =
        dto.meaningVi === null ? null : dto.meaningVi.trim() || null;
    }
    if (dto.contextSentence !== undefined) {
      data.contextSentence =
        dto.contextSentence === null
          ? null
          : dto.contextSentence.trim() || null;
    }
    if (dto.userNote !== undefined) {
      data.userNote =
        dto.userNote === null ? null : dto.userNote.trim() || null;
    }

    const [updated, canExposeExplanationHint] = await Promise.all([
      Object.keys(data).length > 0
        ? this.prisma.examNote.update({
            where: { id: existing.id },
            data,
            include: EXAM_NOTE_INCLUDE,
          })
        : Promise.resolve(existing),
      this.canExposeExplanationHints(userId, exam.id),
    ]);

    return this.serializeExamNote(updated, canExposeExplanationHint);
  }

  async deleteExamNote(
    examIdOrSlug: string,
    noteId: string,
    userId: string,
  ): Promise<{ deleted: true; id: string }> {
    const exam = await this.resolveExamOrThrow(examIdOrSlug);

    if (!UUID_REGEX.test(noteId)) {
      throw new ApiException(
        'EXAM_NOTE_NOT_FOUND',
        'Không tìm thấy ghi chú từ vựng',
        HttpStatus.NOT_FOUND,
      );
    }

    const existing = await this.prisma.examNote.findFirst({
      where: { id: noteId, userId, examId: exam.id },
      select: { id: true },
    });

    if (!existing) {
      throw new ApiException(
        'EXAM_NOTE_NOT_FOUND',
        'Không tìm thấy ghi chú từ vựng',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.prisma.examNote.delete({
      where: { id: existing.id },
    });

    return { deleted: true, id: existing.id };
  }

  async exportExamNotesToSrs(
    examIdOrSlug: string,
    userId: string,
    dto: ExportExamNotesSrsDto,
  ): Promise<ExportExamNotesSrsResponseDto> {
    const exam = await this.resolveExamOrThrow(examIdOrSlug);

    let deckId: string;
    let deckName: string;
    let createdDeck = false;

    if (dto.deckId) {
      const explicitDeck = await this.prisma.srsDeck.findFirst({
        where: { id: dto.deckId, userId },
        select: { id: true, name: true },
      });
      if (!explicitDeck) {
        throw new ApiException(
          'SRS_001',
          'Không tìm thấy bộ thẻ hoặc bộ thẻ không thuộc người dùng',
          HttpStatus.NOT_FOUND,
        );
      }
      deckId = explicitDeck.id;
      deckName = explicitDeck.name;
    } else {
      const resolved = await this.srsService.findOrCreateExamNotesDeck(
        userId,
        exam,
        dto.deckName,
      );
      deckId = resolved.deck.id;
      deckName = resolved.deck.name;
      createdDeck = resolved.created;
    }

    const overrideMap = new Map(
      (dto.items ?? []).map((item) => [item.noteId, item]),
    );

    const notes =
      dto.noteIds !== undefined
        ? dto.noteIds.length > 0
          ? await this.prisma.examNote.findMany({
              where: {
                userId,
                examId: exam.id,
                id: { in: dto.noteIds },
              },
              orderBy: [{ createdAt: 'asc' }],
              take: MAX_EXAM_NOTES_PER_EXAM,
            })
          : []
        : await this.prisma.examNote.findMany({
            where: {
              userId,
              examId: exam.id,
            },
            orderBy: [{ createdAt: 'asc' }],
            take: MAX_EXAM_NOTES_PER_EXAM,
          });

    if (notes.length === 0) {
      return {
        deckId,
        deckName,
        createdDeck,
        addedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        missingMeaningIds: [],
        cardIds: [],
      };
    }

    // Apply inline edits from dto.items to ExamNote rows first
    const hydratedNotes = await Promise.all(
      notes.map(async (note) => {
        const override = overrideMap.get(note.id);
        if (!override) return note;

        const patch: Prisma.ExamNoteUpdateInput = {};
        if (typeof override.frontText === 'string' && override.frontText.trim()) {
          patch.lemma = override.frontText.trim().slice(0, 200);
        }
        if (override.reading !== undefined) {
          patch.reading =
            override.reading === null
              ? null
              : override.reading.trim().slice(0, 255) || null;
        }
        if (override.meaningVi !== undefined) {
          patch.meaningVi =
            override.meaningVi === null
              ? null
              : override.meaningVi.trim() || null;
        }
        if (override.contextSentence !== undefined) {
          patch.contextSentence =
            override.contextSentence === null
              ? null
              : override.contextSentence.trim() || null;
        }

        if (Object.keys(patch).length === 0) return note;

        return this.prisma.examNote.update({
          where: { id: note.id },
          data: patch,
        });
      }),
    );

    const noteIds = hydratedNotes.map((n) => n.id);
    const linkedCardIds = hydratedNotes
      .map((n) => n.srsCardId)
      .filter((id): id is string => Boolean(id));

    const existingCards = await this.prisma.srsCard.findMany({
      where: {
        userId,
        OR: [
          {
            sourceType: 'exam_note',
            sourceRefId: { in: noteIds },
          },
          ...(linkedCardIds.length > 0 ? [{ id: { in: linkedCardIds } }] : []),
        ],
      },
    });

    const cardBySourceRef = new Map(
      existingCards
        .filter((c) => c.sourceType === 'exam_note' && c.sourceRefId)
        .map((c) => [c.sourceRefId as string, c]),
    );
    const cardById = new Map(existingCards.map((c) => [c.id, c]));

    const cardTags = normalizeCardTags([
      exam.slug ? `exam:${exam.slug}` : `exam:${exam.id}`,
      exam.jlptLevel,
      'exam_note',
    ]);

    const allowEmptyMeaning = dto.allowEmptyMeaning !== false;
    const updateExisting = dto.updateExisting === true;

    let addedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const missingMeaningIds: string[] = [];
    const cardIds: string[] = [];

    const newNoteCardsEstimate = hydratedNotes.filter((note) => {
      if (
        cardBySourceRef.has(note.id) ||
        (note.srsCardId && cardById.has(note.srsCardId))
      ) {
        return false;
      }
      const override = overrideMap.get(note.id);
      const rawMeaning =
        override?.meaningVi !== undefined
          ? override.meaningVi?.trim() || ''
          : note.meaningVi?.trim() || '';
      return Boolean(rawMeaning) || allowEmptyMeaning;
    }).length;
    if (newNoteCardsEstimate > 0) {
      await this.srsService.assertCardCapacity(userId, newNoteCardsEstimate);
    }

    for (const note of hydratedNotes) {
      const override = overrideMap.get(note.id);
      const frontText = (
        override?.frontText?.trim() ||
        note.lemma?.trim() ||
        note.surfaceText.trim()
      ).slice(0, 500);

      const reading =
        (
          (override?.reading !== undefined
            ? override.reading?.trim() || null
            : note.reading?.trim() || null) ?? null
        )?.slice(0, 255) ?? null;

      const rawMeaningVi = (
        override?.meaningVi !== undefined
          ? override.meaningVi?.trim() || ''
          : note.meaningVi?.trim() || ''
      ).slice(0, 1000);

      const contextSentence =
        (
          (override?.contextSentence !== undefined
            ? override.contextSentence?.trim() || null
            : note.contextSentence?.trim() || null) ?? null
        )?.slice(0, 1000) ?? null;

      if (!rawMeaningVi && !allowEmptyMeaning) {
        missingMeaningIds.push(note.id);
        skippedCount += 1;
        continue;
      }

      const meaningVi =
        rawMeaningVi ||
        note.userNote?.trim().slice(0, 1000) ||
        FALLBACK_SRS_MEANING_VI;

      const existingCard =
        cardBySourceRef.get(note.id) ??
        (note.srsCardId ? cardById.get(note.srsCardId) : undefined);

      if (existingCard) {
        if (updateExisting) {
          const mergedTags = normalizeCardTags([
            ...(existingCard.tags ?? []),
            ...cardTags,
          ]);
          const updatedCard = await this.prisma.srsCard.update({
            where: { id: existingCard.id },
            data: {
              deckId,
              frontText,
              reading,
              meaningVi,
              contextSentence,
              tags: mergedTags,
            },
          });
          if (note.srsCardId !== updatedCard.id) {
            await this.prisma.examNote.update({
              where: { id: note.id },
              data: { srsCardId: updatedCard.id },
            });
          }
          updatedCount += 1;
          cardIds.push(updatedCard.id);
        } else {
          if (note.srsCardId !== existingCard.id) {
            await this.prisma.examNote.update({
              where: { id: note.id },
              data: { srsCardId: existingCard.id },
            });
          }
          skippedCount += 1;
          cardIds.push(existingCard.id);
        }
        continue;
      }

      try {
        const createdCard = await this.prisma.srsCard.create({
          data: {
            userId,
            deckId,
            sourceType: 'exam_note',
            sourceRefId: note.id,
            frontText,
            reading,
            meaningVi,
            contextSentence,
            tags: cardTags,
            state: 0,
            due: new Date(),
          },
        });
        await this.prisma.examNote.update({
          where: { id: note.id },
          data: { srsCardId: createdCard.id },
        });
        cardBySourceRef.set(note.id, createdCard);
        cardById.set(createdCard.id, createdCard);
        addedCount += 1;
        cardIds.push(createdCard.id);
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          const duplicateCard = await this.prisma.srsCard.findFirst({
            where: {
              userId,
              sourceType: 'exam_note',
              sourceRefId: note.id,
            },
          });
          if (duplicateCard) {
            await this.prisma.examNote.update({
              where: { id: note.id },
              data: { srsCardId: duplicateCard.id },
            });
            cardIds.push(duplicateCard.id);
          }
          skippedCount += 1;
        } else {
          throw err;
        }
      }
    }

    return {
      deckId,
      deckName,
      createdDeck,
      addedCount,
      updatedCount,
      skippedCount,
      missingMeaningIds,
      cardIds,
    };
  }

  private async enforceExamAttemptCaps(
    userId: string,
    examId: string,
  ): Promise<void> {
    // Cap stale in-progress duplicates on the same exam (keeps normal restarts frictionless)
    const inProgressForExam = await this.prisma.examAttempt.findMany({
      where: { userId, examId, status: 'in_progress' },
      orderBy: { startedAt: 'desc' },
      select: { id: true },
    });
    if (inProgressForExam.length >= MAX_IN_PROGRESS_PER_EXAM) {
      const staleIds = inProgressForExam
        .slice(MAX_IN_PROGRESS_PER_EXAM - 1)
        .map((a) => a.id);
      if (staleIds.length > 0) {
        await this.prisma.examAttempt.deleteMany({
          where: { id: { in: staleIds }, userId, status: 'in_progress' },
        });
      }
    }

    // Enforce total stored attempts cap per user; prune oldest abandoned in_progress rows first
    let totalAttempts = await this.prisma.examAttempt.count({
      where: { userId },
    });
    if (totalAttempts >= MAX_EXAM_ATTEMPTS_PER_USER) {
      const excess = totalAttempts - MAX_EXAM_ATTEMPTS_PER_USER + 1;
      const oldestInProgress = await this.prisma.examAttempt.findMany({
        where: { userId, status: 'in_progress' },
        orderBy: { startedAt: 'asc' },
        take: excess,
        select: { id: true },
      });
      if (oldestInProgress.length > 0) {
        await this.prisma.examAttempt.deleteMany({
          where: {
            id: { in: oldestInProgress.map((a) => a.id) },
            userId,
            status: 'in_progress',
          },
        });
        totalAttempts = await this.prisma.examAttempt.count({
          where: { userId },
        });
      }
      if (totalAttempts >= MAX_EXAM_ATTEMPTS_PER_USER) {
        throw new ApiException(
          'EXAM_ATTEMPTS_LIMIT',
          `Bạn đã đạt giới hạn tối đa ${MAX_EXAM_ATTEMPTS_PER_USER} lượt thi thử được lưu trữ.`,
          HttpStatus.BAD_REQUEST,
          { limit: MAX_EXAM_ATTEMPTS_PER_USER },
        );
      }
    }
  }

  private async resolveExamOrThrow(examIdOrSlug: string) {
    const exam = await this.prisma.exam.findFirst({
      where: UUID_REGEX.test(examIdOrSlug)
        ? { id: examIdOrSlug, isPublished: true }
        : { slug: examIdOrSlug, isPublished: true },
      select: {
        id: true,
        slug: true,
        title: true,
        jlptLevel: true,
      },
    });

    if (!exam) {
      throw new ApiException(
        'EXAM_NOT_FOUND',
        'Không tìm thấy đề thi thử',
        HttpStatus.NOT_FOUND,
      );
    }

    return exam;
  }

  private async canExposeExplanationHints(
    userId: string,
    examId: string,
    attemptId?: string,
  ): Promise<boolean> {
    if (attemptId) {
      const attempt = await this.prisma.examAttempt.findFirst({
        where: { id: attemptId, userId, examId },
        select: { status: true },
      });
      return attempt?.status === 'submitted';
    }

    const [submittedAttempt, activeStrictAttempt] = await Promise.all([
      this.prisma.examAttempt.findFirst({
        where: { userId, examId, status: 'submitted' },
        select: { id: true },
      }),
      this.prisma.examAttempt.findFirst({
        where: { userId, examId, mode: 'strict', status: 'in_progress' },
        select: { id: true },
      }),
    ]);
    return Boolean(submittedAttempt) && !activeStrictAttempt;
  }

  private serializeExamNote(
    note: ExamNoteWithQuestion,
    canExposeExplanationHint: boolean,
  ): ExamNoteDto {
    const sectionSortOrder = note.question?.section?.sortOrder ?? null;
    const questionSortOrder = note.question?.sortOrder ?? null;
    const questionLabel =
      sectionSortOrder !== null && questionSortOrder !== null
        ? `P${sectionSortOrder} · Câu ${questionSortOrder}`
        : null;

    const rawHint = canExposeExplanationHint
      ? note.question?.explanationVi?.trim() || null
      : null;

    return {
      id: note.id,
      examId: note.examId,
      attemptId: note.attemptId,
      questionId: note.questionId,
      questionLabel,
      sectionSortOrder,
      questionSortOrder,
      surfaceText: note.surfaceText,
      normalizedText: note.normalizedText,
      lemma: note.lemma,
      reading: note.reading,
      meaningVi: note.meaningVi,
      contextSentence: note.contextSentence,
      userNote: note.userNote,
      pos: note.pos,
      jlptLevel: note.jlptLevel,
      srsCardId: note.srsCardId,
      explanationHint: rawHint ? rawHint.slice(0, 300) : null,
      createdAt: note.createdAt.toISOString(),
      updatedAt: note.updatedAt.toISOString(),
    };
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
        jlptLevel: string;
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
          jlptLevel: attempt.exam.jlptLevel,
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
