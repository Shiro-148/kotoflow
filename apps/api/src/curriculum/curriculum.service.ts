import { HttpStatus, Injectable } from '@nestjs/common';
import { computeNextStreak, getLocalDateForDb } from '../common/date.util';
import { ApiException } from '../common/http-exception.filter';
import { PrismaService } from '../prisma/prisma.service';
import type { CompleteLessonDto } from './dto/complete-lesson.dto';

export interface LessonQuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctOptionIndex: number;
  explanationVi: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class CurriculumService {
  constructor(private readonly prisma: PrismaService) {}

  async listCourses(userId?: string) {
    const courses = await this.prisma.course.findMany({
      where: { isPublished: true },
      orderBy: { sortOrder: 'asc' },
      include: {
        units: {
          orderBy: { sortOrder: 'asc' },
          include: {
            lessons: {
              select: { id: true },
              orderBy: { sortOrder: 'asc' },
            },
          },
        },
      },
    });

    const completedSet = new Set<string>();
    const inProgressSet = new Set<string>();

    if (userId) {
      const progressRows = await this.prisma.userLessonProgress.findMany({
        where: { userId },
        select: { lessonId: true, status: true },
      });
      for (const row of progressRows) {
        if (row.status === 'completed') completedSet.add(row.lessonId);
        else inProgressSet.add(row.lessonId);
      }
    }

    return courses.map((course) => {
      const allLessonIds = course.units.flatMap((u) => u.lessons.map((l) => l.id));
      const totalLessons = allLessonIds.length;
      const completedLessons = allLessonIds.filter((id) => completedSet.has(id)).length;
      const inProgressLessons = allLessonIds.filter((id) => inProgressSet.has(id)).length;
      const progressPercent =
        totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;

      return {
        id: course.id,
        code: course.code,
        title: course.title,
        description: course.description,
        jlptLevel: course.jlptLevel,
        sortOrder: course.sortOrder,
        unitCount: course.units.length,
        lessonCount: totalLessons,
        completedLessons,
        inProgressLessons,
        progressPercent,
      };
    });
  }

  async getCourseTree(rawCode: string, userId?: string) {
    const normalized = rawCode.trim().toUpperCase();
    const candidateCode = /^N[2-5]$/.test(normalized)
      ? `JLPT-${normalized}`
      : normalized;

    const course = await this.prisma.course.findFirst({
      where: {
        isPublished: true,
        OR: [{ code: candidateCode }, { jlptLevel: normalized }],
      },
      include: {
        units: {
          orderBy: { sortOrder: 'asc' },
          include: {
            lessons: {
              orderBy: { sortOrder: 'asc' },
              include: {
                _count: { select: { items: true } },
              },
            },
          },
        },
      },
    });

    if (!course) {
      throw new ApiException(
        'COURSE_NOT_FOUND',
        `Không tìm thấy khóa học "${rawCode}"`,
        HttpStatus.NOT_FOUND,
      );
    }

    const progressMap = new Map<
      string,
      { status: string; quizScore: number | null; completedAt: string | null }
    >();

    if (userId) {
      const lessonIds = course.units.flatMap((u) => u.lessons.map((l) => l.id));
      if (lessonIds.length > 0) {
        const rows = await this.prisma.userLessonProgress.findMany({
          where: { userId, lessonId: { in: lessonIds } },
        });
        for (const row of rows) {
          progressMap.set(row.lessonId, {
            status: row.status,
            quizScore: row.quizScore,
            completedAt: row.completedAt ? row.completedAt.toISOString() : null,
          });
        }
      }
    }

    let totalLessons = 0;
    let totalCompleted = 0;

    const units = course.units.map((unit) => {
      const unitLessons = unit.lessons.map((lesson) => {
        totalLessons += 1;
        const prog = progressMap.get(lesson.id);
        if (prog?.status === 'completed') totalCompleted += 1;

        const quizArr = Array.isArray(lesson.quizJson) ? lesson.quizJson : [];
        return {
          id: lesson.id,
          title: lesson.title,
          lessonType: lesson.lessonType,
          estimatedMinutes: lesson.estimatedMinutes,
          sortOrder: lesson.sortOrder,
          itemCount: lesson._count.items,
          quizCount: quizArr.length,
          status: prog?.status ?? 'not_started',
          quizScore: prog?.quizScore ?? null,
          completedAt: prog?.completedAt ?? null,
        };
      });

      const unitCompleted = unitLessons.filter((l) => l.status === 'completed').length;
      return {
        id: unit.id,
        title: unit.title,
        description: unit.description,
        sortOrder: unit.sortOrder,
        lessonCount: unitLessons.length,
        completedLessons: unitCompleted,
        progressPercent:
          unitLessons.length > 0
            ? Math.round((unitCompleted / unitLessons.length) * 100)
            : 0,
        lessons: unitLessons,
      };
    });

    return {
      id: course.id,
      code: course.code,
      title: course.title,
      description: course.description,
      jlptLevel: course.jlptLevel,
      lessonCount: totalLessons,
      completedLessons: totalCompleted,
      progressPercent:
        totalLessons > 0 ? Math.round((totalCompleted / totalLessons) * 100) : 0,
      units,
    };
  }

  async getLessonDetail(lessonId: string, userId?: string) {
    if (!UUID_REGEX.test(lessonId)) {
      throw new ApiException(
        'LESSON_NOT_FOUND',
        'ID bài học không hợp lệ',
        HttpStatus.NOT_FOUND,
      );
    }

    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: {
        unit: {
          include: {
            course: {
              select: { id: true, code: true, title: true, jlptLevel: true },
            },
          },
        },
        items: {
          orderBy: { sortOrder: 'asc' },
        },
      },
    });

    if (!lesson) {
      throw new ApiException(
        'LESSON_NOT_FOUND',
        'Không tìm thấy bài học',
        HttpStatus.NOT_FOUND,
      );
    }

    const vocabIds = lesson.items
      .filter((i) => i.itemType === 'vocab' && UUID_REGEX.test(i.itemId))
      .map((i) => i.itemId);
    const kanjiChars = lesson.items
      .filter((i) => i.itemType === 'kanji')
      .map((i) => i.itemId.trim());
    const grammarIds = lesson.items
      .filter((i) => i.itemType === 'grammar' && UUID_REGEX.test(i.itemId))
      .map((i) => i.itemId);

    const [vocabRows, kanjiRows, grammarRows, progress, existingSrsCards] =
      await Promise.all([
        vocabIds.length > 0
          ? this.prisma.vocabItem.findMany({
              where: { id: { in: vocabIds } },
            })
          : Promise.resolve([]),
        kanjiChars.length > 0
          ? this.prisma.kanjiEntry.findMany({
              where: { character: { in: kanjiChars } },
            })
          : Promise.resolve([]),
        grammarIds.length > 0
          ? this.prisma.grammarPoint.findMany({
              where: { id: { in: grammarIds } },
            })
          : Promise.resolve([]),
        userId
          ? this.prisma.userLessonProgress.findUnique({
              where: { userId_lessonId: { userId, lessonId } },
            })
          : Promise.resolve(null),
        userId
          ? this.prisma.srsCard.findMany({
              where: {
                userId,
                sourceRefId: {
                  in: [
                    ...vocabIds.map((id) => `vocab:${id}`),
                    ...kanjiChars.map((ch) => `kanji:${ch}`),
                    ...vocabIds,
                    ...kanjiChars,
                  ],
                },
              },
              select: { sourceRefId: true },
            })
          : Promise.resolve([]),
      ]);

    const srsRefSet = new Set(
      existingSrsCards.map((c) => c.sourceRefId).filter(Boolean) as string[],
    );

    const vocabMap = new Map(vocabRows.map((v) => [v.id, v]));
    const kanjiMap = new Map(kanjiRows.map((k) => [k.character.trim(), k]));
    const grammarMap = new Map(grammarRows.map((g) => [g.id, g]));

    const vocab = lesson.items
      .filter((i) => i.itemType === 'vocab')
      .map((i) => vocabMap.get(i.itemId))
      .filter((v): v is NonNullable<typeof v> => Boolean(v))
      .map((v) => ({
        ...v,
        inSrs: srsRefSet.has(`vocab:${v.id}`) || srsRefSet.has(v.id),
      }));

    const kanji = lesson.items
      .filter((i) => i.itemType === 'kanji')
      .map((i) => kanjiMap.get(i.itemId.trim()))
      .filter((k): k is NonNullable<typeof k> => Boolean(k))
      .map((k) => ({
        ...k,
        character: k.character.trim(),
        inSrs:
          srsRefSet.has(`kanji:${k.character.trim()}`) ||
          srsRefSet.has(k.character.trim()),
      }));

    const grammar = lesson.items
      .filter((i) => i.itemType === 'grammar')
      .map((i) => grammarMap.get(i.itemId))
      .filter((g): g is NonNullable<typeof g> => Boolean(g));

    const quiz = Array.isArray(lesson.quizJson)
      ? (lesson.quizJson as unknown as LessonQuizQuestion[])
      : [];

    return {
      id: lesson.id,
      title: lesson.title,
      lessonType: lesson.lessonType,
      estimatedMinutes: lesson.estimatedMinutes,
      sortOrder: lesson.sortOrder,
      course: lesson.unit.course,
      unit: {
        id: lesson.unit.id,
        title: lesson.unit.title,
        description: lesson.unit.description,
      },
      progress: progress
        ? {
            status: progress.status,
            quizScore: progress.quizScore,
            completedAt: progress.completedAt
              ? progress.completedAt.toISOString()
              : null,
          }
        : {
            status: 'not_started',
            quizScore: null,
            completedAt: null,
          },
      vocab,
      kanji,
      grammar,
      quiz,
    };
  }

  async completeLesson(
    lessonId: string,
    userId: string,
    dto: CompleteLessonDto,
  ) {
    if (!UUID_REGEX.test(lessonId)) {
      throw new ApiException(
        'LESSON_NOT_FOUND',
        'ID bài học không hợp lệ',
        HttpStatus.NOT_FOUND,
      );
    }

    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });

    if (!lesson) {
      throw new ApiException(
        'LESSON_NOT_FOUND',
        'Không tìm thấy bài học',
        HttpStatus.NOT_FOUND,
      );
    }

    const quizQuestions = Array.isArray(lesson.quizJson)
      ? (lesson.quizJson as unknown as LessonQuizQuestion[])
      : [];

    let correctCount = 0;
    const answers = dto.answers ?? [];
    const results = quizQuestions.map((q, idx) => {
      const selectedOptionIndex =
        typeof answers[idx] === 'number' ? answers[idx] : null;
      const isCorrect = selectedOptionIndex === q.correctOptionIndex;
      if (isCorrect) correctCount += 1;
      return {
        id: q.id ?? `q-${idx + 1}`,
        selectedOptionIndex,
        correctOptionIndex: q.correctOptionIndex,
        isCorrect,
        explanationVi: q.explanationVi ?? '',
      };
    });

    const totalQuestions = quizQuestions.length;
    const quizScore =
      totalQuestions > 0
        ? Math.round((correctCount / totalQuestions) * 100)
        : 100;
    const passed = quizScore >= 70;
    const addToSrs = dto.addToSrs !== false;

    const now = new Date();

    const vocabIds = lesson.items
      .filter((i) => i.itemType === 'vocab' && UUID_REGEX.test(i.itemId))
      .map((i) => i.itemId);
    const kanjiChars = lesson.items
      .filter((i) => i.itemType === 'kanji')
      .map((i) => i.itemId.trim());

    const [vocabRows, kanjiRows] = await Promise.all([
      vocabIds.length > 0
        ? this.prisma.vocabItem.findMany({ where: { id: { in: vocabIds } } })
        : Promise.resolve([]),
      kanjiChars.length > 0
        ? this.prisma.kanjiEntry.findMany({
            where: { character: { in: kanjiChars } },
          })
        : Promise.resolve([]),
    ]);

    const outcome = await this.prisma.$transaction(async (tx) => {
      const existingProgress = await tx.userLessonProgress.findUnique({
        where: { userId_lessonId: { userId, lessonId } },
      });
      const wasCompleted = existingProgress?.status === 'completed';

      const newStatus = passed || wasCompleted ? 'completed' : 'in_progress';
      const bestScore =
        existingProgress?.quizScore != null
          ? Math.max(existingProgress.quizScore, quizScore)
          : quizScore;

      await tx.userLessonProgress.upsert({
        where: { userId_lessonId: { userId, lessonId } },
        update: {
          status: newStatus,
          quizScore: bestScore,
          completedAt:
            newStatus === 'completed'
              ? existingProgress?.completedAt ?? now
              : null,
        },
        create: {
          userId,
          lessonId,
          status: newStatus,
          quizScore,
          completedAt: newStatus === 'completed' ? now : null,
        },
      });

      const profile =
        (await tx.userProfile.findUnique({ where: { userId } })) ??
        (await tx.userProfile.create({
          data: { userId, displayName: 'Học viên' },
        }));

      const xpEarned = passed ? (wasCompleted ? 10 : 30) : 5;
      const todayDate = getLocalDateForDb(profile.timezone, now);
      const streakRes = computeNextStreak({
        lastStudyDate: profile.lastStudyDate,
        currentStreak: profile.currentStreak,
        longestStreak: profile.longestStreak,
        streakFreezeCount: profile.streakFreezeCount,
        todayDate,
      });

      await tx.userProfile.update({
        where: { userId },
        data: {
          totalXp: { increment: xpEarned },
          currentStreak: streakRes.currentStreak,
          longestStreak: streakRes.longestStreak,
          streakFreezeCount: streakRes.streakFreezeCount,
          lastStudyDate: streakRes.lastStudyDate,
        },
      });

      await tx.dailyActivityLog.upsert({
        where: {
          userId_activityDate: { userId, activityDate: todayDate },
        },
        update: {
          lessonsCompleted:
            passed && !wasCompleted ? { increment: 1 } : undefined,
          xpEarned: { increment: xpEarned },
        },
        create: {
          userId,
          activityDate: todayDate,
          lessonsCompleted: passed ? 1 : 0,
          xpEarned,
        },
      });

      await tx.xpTransaction.create({
        data: {
          userId,
          sourceType: 'lesson',
          sourceId: lessonId,
          xpAmount: xpEarned,
        },
      });

      // Optionally create SRS cards without duplicates
      let srsCardsCreated = 0;
      if (addToSrs) {
        let defaultDeck = await tx.srsDeck.findFirst({
          where: { userId, isDefault: true },
        });
        if (!defaultDeck) {
          defaultDeck = await tx.srsDeck.create({
            data: {
              userId,
              name: 'Bộ thẻ chính JLPT N5–N2',
              isDefault: true,
              requestRetention: 0.9,
            },
          });
        }

        const selectedSet =
          dto.selectedItemIds && dto.selectedItemIds.length > 0
            ? new Set(dto.selectedItemIds)
            : null;

        const candidates: Array<{
          sourceType: string;
          sourceRefId: string;
          bareRefId: string;
          frontText: string;
          reading: string | null;
          meaningVi: string;
          contextSentence: string | null;
          audioUrl: string | null;
        }> = [];

        for (const v of vocabRows) {
          if (selectedSet && !selectedSet.has(v.id)) continue;
          candidates.push({
            sourceType: 'lesson',
            sourceRefId: `vocab:${v.id}`,
            bareRefId: v.id,
            frontText: v.word,
            reading: v.reading,
            meaningVi: v.meaningVi,
            contextSentence: v.exampleJp ?? null,
            audioUrl: v.audioUrl ?? null,
          });
        }

        for (const k of kanjiRows) {
          const ch = k.character.trim();
          if (selectedSet && !selectedSet.has(ch)) continue;
          const readings = [
            k.onyomi.length ? `On: ${k.onyomi.join('、')}` : '',
            k.kunyomi.length ? `Kun: ${k.kunyomi.join('、')}` : '',
          ]
            .filter(Boolean)
            .join(' | ');
          candidates.push({
            sourceType: 'lesson',
            sourceRefId: `kanji:${ch}`,
            bareRefId: ch,
            frontText: ch,
            reading: readings || null,
            meaningVi: k.hanViet
              ? `[${k.hanViet}] ${k.meaningVi}`
              : k.meaningVi,
            contextSentence: null,
            audioUrl: null,
          });
        }

        if (candidates.length > 0) {
          const allLookupRefs = candidates.flatMap((c) => [
            c.sourceRefId,
            c.bareRefId,
          ]);
          const existingCards = await tx.srsCard.findMany({
            where: {
              userId,
              sourceRefId: { in: allLookupRefs },
            },
            select: { sourceRefId: true },
          });
          const existingRefs = new Set(
            existingCards
              .map((c) => c.sourceRefId)
              .filter((r): r is string => Boolean(r)),
          );

          const toInsert = candidates.filter(
            (c) =>
              !existingRefs.has(c.sourceRefId) &&
              !existingRefs.has(c.bareRefId),
          );

          for (const { bareRefId: _bareRefId, ...card } of toInsert) {
            await tx.srsCard.create({
              data: {
                userId,
                deckId: defaultDeck.id,
                ...card,
              },
            });
            srsCardsCreated += 1;
          }
        }
      }

      return {
        status: newStatus,
        xpEarned,
        streakUpdated: streakRes.streakUpdated,
        currentStreak: streakRes.currentStreak,
        srsCardsCreated,
      };
    });

    return {
      lessonId,
      passed,
      quizScore,
      correctCount,
      totalQuestions,
      results,
      ...outcome,
    };
  }
}
