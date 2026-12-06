import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { computeNextStreak, getLocalDateForDb } from '../common/date.util';
import { ApiException } from '../common/http-exception.filter';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeCardTags, SrsService } from '../srs/srs.service';
import type { CompleteLessonDto } from './dto/complete-lesson.dto';
import type {
  ExportLessonItemType,
  ExportLessonSrsDto,
} from './dto/export-lesson-srs.dto';
import type { SearchCourseQueryDto } from './dto/search-course-query.dto';

export interface LessonQuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctOptionIndex: number;
  explanationVi: string;
}

interface GrammarExampleShape {
  jp?: string;
  reading?: string;
  vi?: string;
}

interface SrsExportCandidate {
  dedupKey: string;
  sourceType: 'vocab' | 'kanji' | 'grammar';
  sourceRefId: string;
  lookupRefs: string[];
  frontText: string;
  reading: string | null;
  meaningVi: string;
  contextSentence: string | null;
  audioUrl: string | null;
  tags: string[];
}

interface RawSearchRow {
  item_type: string;
  id: string;
  title: string;
  reading: string | null;
  structure: string | null;
  meaning_vi: string;
  part_of_speech: string | null;
  lesson_id: string;
  lesson_title: string;
  unit_id: string;
  unit_title: string;
  total_count: number;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PURE_ASCII_REGEX = /^[\x00-\x7F]+$/;
const MAX_COURSE_SEARCH_PAGE = 100;

const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';

const LESSON_SRS_SOURCE_TYPES = [
  'vocab',
  'kanji',
  'grammar',
  'lesson',
  'lesson_deck',
];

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

function escapeLikePattern(raw: string): string {
  return raw.replace(/[!%_]/g, '!$&');
}

function buildGrammarContextSentence(
  examplesJson: unknown,
  explanationVi: string,
): string | null {
  if (Array.isArray(examplesJson)) {
    for (const raw of examplesJson) {
      if (raw && typeof raw === 'object') {
        const ex = raw as GrammarExampleShape;
        const jp = typeof ex.jp === 'string' ? ex.jp.trim() : '';
        const vi = typeof ex.vi === 'string' ? ex.vi.trim() : '';
        if (jp) {
          return (vi ? `${jp} — ${vi}` : jp).slice(0, 1000);
        }
      }
    }
  }
  const fallback = explanationVi?.trim();
  return fallback ? fallback.slice(0, 500) : null;
}

@Injectable()
export class CurriculumService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly srsService: SrsService,
  ) {}

  private normalizeCourseLookup(rawCode: string): {
    normalized: string;
    candidateCode: string;
  } {
    const normalized = rawCode.trim().toUpperCase();
    const candidateCode = /^N[2-5]$/.test(normalized)
      ? `JLPT-${normalized}`
      : normalized;
    return { normalized, candidateCode };
  }

  private async resolvePublishedCourse(rawCode: string) {
    const { normalized, candidateCode } = this.normalizeCourseLookup(rawCode);
    const course = await this.prisma.course.findFirst({
      where: {
        isPublished: true,
        OR: [{ code: candidateCode }, { jlptLevel: normalized }],
      },
      select: {
        id: true,
        code: true,
        title: true,
        description: true,
        jlptLevel: true,
      },
    });

    if (!course) {
      throw new ApiException(
        'COURSE_NOT_FOUND',
        `Không tìm thấy khóa học "${rawCode}"`,
        HttpStatus.NOT_FOUND,
      );
    }

    return course;
  }

  async listCourses(userId?: string) {
    const [courses, progressRows] = await Promise.all([
      this.prisma.course.findMany({
        where: { isPublished: true },
        orderBy: { sortOrder: 'asc' },
        select: {
          id: true,
          code: true,
          title: true,
          description: true,
          jlptLevel: true,
          sortOrder: true,
          units: {
            select: {
              id: true,
              lessons: {
                select: { id: true },
              },
            },
          },
        },
      }),
      userId
        ? this.prisma.userLessonProgress.findMany({
            where: { userId },
            select: { lessonId: true, status: true },
          })
        : Promise.resolve([]),
    ]);

    const completedSet = new Set<string>();
    const inProgressSet = new Set<string>();

    for (const row of progressRows) {
      if (row.status === 'completed') completedSet.add(row.lessonId);
      else inProgressSet.add(row.lessonId);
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
    const { normalized, candidateCode } = this.normalizeCourseLookup(rawCode);

    const course = await this.prisma.course.findFirst({
      where: {
        isPublished: true,
        OR: [{ code: candidateCode }, { jlptLevel: normalized }],
      },
      select: {
        id: true,
        code: true,
        title: true,
        description: true,
        jlptLevel: true,
        units: {
          orderBy: { sortOrder: 'asc' },
          select: {
            id: true,
            slug: true,
            title: true,
            description: true,
            sortOrder: true,
            lessons: {
              orderBy: { sortOrder: 'asc' },
              select: {
                id: true,
                slug: true,
                title: true,
                lessonType: true,
                estimatedMinutes: true,
                sortOrder: true,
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

    const lessonIds = course.units.flatMap((u) => u.lessons.map((l) => l.id));

    const [itemCountsRaw, quizCountsRaw, progressRows] =
      lessonIds.length > 0
        ? await Promise.all([
            this.prisma.lessonItem.groupBy({
              by: ['lessonId', 'itemType'],
              where: { lessonId: { in: lessonIds } },
              _count: { _all: true },
            }),
            this.prisma.$queryRaw<Array<{ id: string; quiz_count: number }>>(
              Prisma.sql`
                SELECT
                  id::text AS id,
                  CASE
                    WHEN jsonb_typeof(quiz_json) = 'array' THEN jsonb_array_length(quiz_json)
                    ELSE 0
                  END::int AS quiz_count
                FROM lessons
                WHERE id = ANY(${lessonIds}::uuid[])
              `,
            ),
            userId
              ? this.prisma.userLessonProgress.findMany({
                  where: { userId, lessonId: { in: lessonIds } },
                  select: {
                    lessonId: true,
                    status: true,
                    quizScore: true,
                    completedAt: true,
                  },
                })
              : Promise.resolve([]),
          ])
        : [[], [], []];

    const itemCountMap = new Map<
      string,
      { vocab: number; grammar: number; kanji: number }
    >();
    for (const row of itemCountsRaw) {
      const entry = itemCountMap.get(row.lessonId) ?? {
        vocab: 0,
        grammar: 0,
        kanji: 0,
      };
      if (row.itemType === 'vocab') entry.vocab = row._count._all;
      else if (row.itemType === 'grammar') entry.grammar = row._count._all;
      else if (row.itemType === 'kanji') entry.kanji = row._count._all;
      itemCountMap.set(row.lessonId, entry);
    }

    const quizCountMap = new Map<string, number>(
      quizCountsRaw.map((r) => [r.id, Number(r.quiz_count) || 0]),
    );

    const progressMap = new Map<
      string,
      { status: string; quizScore: number | null; completedAt: string | null }
    >();
    for (const row of progressRows) {
      progressMap.set(row.lessonId, {
        status: row.status,
        quizScore: row.quizScore,
        completedAt: row.completedAt ? row.completedAt.toISOString() : null,
      });
    }

    let totalLessons = 0;
    let totalCompleted = 0;
    let courseTotalVocab = 0;
    let courseTotalGrammar = 0;
    let courseTotalKanji = 0;

    const units = course.units.map((unit) => {
      let unitVocabCount = 0;
      let unitGrammarCount = 0;
      let unitKanjiCount = 0;

      const unitLessons = unit.lessons.map((lesson) => {
        totalLessons += 1;
        const prog = progressMap.get(lesson.id);
        if (prog?.status === 'completed') totalCompleted += 1;

        const counts = itemCountMap.get(lesson.id) ?? {
          vocab: 0,
          grammar: 0,
          kanji: 0,
        };
        unitVocabCount += counts.vocab;
        unitGrammarCount += counts.grammar;
        unitKanjiCount += counts.kanji;

        const itemCount = counts.vocab + counts.grammar + counts.kanji;
        const quizCount = quizCountMap.get(lesson.id) ?? 0;

        return {
          id: lesson.id,
          slug: lesson.slug ?? null,
          title: lesson.title,
          lessonType: lesson.lessonType,
          estimatedMinutes: lesson.estimatedMinutes,
          sortOrder: lesson.sortOrder,
          vocabCount: counts.vocab,
          grammarCount: counts.grammar,
          kanjiCount: counts.kanji,
          itemCount,
          quizCount,
          status: prog?.status ?? 'not_started',
          quizScore: prog?.quizScore ?? null,
          completedAt: prog?.completedAt ?? null,
        };
      });

      courseTotalVocab += unitVocabCount;
      courseTotalGrammar += unitGrammarCount;
      courseTotalKanji += unitKanjiCount;

      const unitCompleted = unitLessons.filter((l) => l.status === 'completed').length;
      return {
        id: unit.id,
        slug: unit.slug ?? null,
        title: unit.title,
        description: unit.description,
        sortOrder: unit.sortOrder,
        lessonCount: unitLessons.length,
        completedLessons: unitCompleted,
        progressPercent:
          unitLessons.length > 0
            ? Math.round((unitCompleted / unitLessons.length) * 100)
            : 0,
        totalVocabCount: unitVocabCount,
        totalGrammarCount: unitGrammarCount,
        totalKanjiCount: unitKanjiCount,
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
      totalVocabCount: courseTotalVocab,
      totalGrammarCount: courseTotalGrammar,
      totalKanjiCount: courseTotalKanji,
      units,
    };
  }

  async searchCourse(rawCode: string, query: SearchCourseQueryDto) {
    const course = await this.resolvePublishedCourse(rawCode);
    const q = (query.q ?? '').trim();
    const type = query.type ?? 'all';
    const page = Math.min(MAX_COURSE_SEARCH_PAGE, Math.max(1, query.page ?? 1));
    const limit = Math.min(50, Math.max(1, query.limit ?? 20));
    const offset = (page - 1) * limit;

    if (!q || (PURE_ASCII_REGEX.test(q) && q.length < 2)) {
      return { total: 0, page, limit, items: [] };
    }

    const escaped = escapeLikePattern(q);
    const likePattern = `%${escaped}%`;
    const prefixPattern = `${escaped}%`;
    const unitFilter = query.unitId
      ? Prisma.sql`AND u.id = ${query.unitId}::uuid`
      : Prisma.empty;

    const includeVocab = type === 'all' || type === 'vocab';
    const includeGrammar = type === 'all' || type === 'grammar';

    const vocabCte = Prisma.sql`
      vocab_matches AS (
        SELECT DISTINCT ON (v.id)
          'vocab'::text AS item_type,
          v.id::text AS id,
          v.word AS title,
          v.reading AS reading,
          NULL::text AS structure,
          v.meaning_vi AS meaning_vi,
          v.part_of_speech AS part_of_speech,
          l.id::text AS lesson_id,
          l.title AS lesson_title,
          u.id::text AS unit_id,
          u.title AS unit_title,
          u.sort_order AS unit_sort_order,
          l.sort_order AS lesson_sort_order,
          li.sort_order AS item_sort_order,
          CASE
            WHEN lower(v.word) = lower(${q}) OR lower(v.reading) = lower(${q}) THEN 0
            WHEN v.word ILIKE ${prefixPattern} ESCAPE '!' OR v.reading ILIKE ${prefixPattern} ESCAPE '!' THEN 1
            WHEN v.word ILIKE ${likePattern} ESCAPE '!' OR v.reading ILIKE ${likePattern} ESCAPE '!' THEN 2
            ELSE 3
          END AS match_rank,
          GREATEST(similarity(v.word, ${q}), similarity(v.reading, ${q})) AS sim_score
        FROM units u
        INNER JOIN lessons l ON l.unit_id = u.id
        INNER JOIN lesson_items li ON li.lesson_id = l.id AND li.item_type = 'vocab'
        INNER JOIN vocab_items v ON v.id::text = li.item_id
        WHERE u.course_id = ${course.id}::uuid
          ${unitFilter}
          AND (
            v.word ILIKE ${likePattern} ESCAPE '!'
            OR v.reading ILIKE ${likePattern} ESCAPE '!'
            OR v.meaning_vi ILIKE ${likePattern} ESCAPE '!'
            OR similarity(v.word, ${q}) > 0.30
            OR similarity(v.reading, ${q}) > 0.30
          )
        ORDER BY v.id, u.sort_order ASC, l.sort_order ASC, li.sort_order ASC
      )
    `;

    const grammarCte = Prisma.sql`
      grammar_matches AS (
        SELECT DISTINCT ON (g.id)
          'grammar'::text AS item_type,
          g.id::text AS id,
          g.title AS title,
          NULL::text AS reading,
          g.structure AS structure,
          g.meaning_vi AS meaning_vi,
          NULL::text AS part_of_speech,
          l.id::text AS lesson_id,
          l.title AS lesson_title,
          u.id::text AS unit_id,
          u.title AS unit_title,
          u.sort_order AS unit_sort_order,
          l.sort_order AS lesson_sort_order,
          li.sort_order AS item_sort_order,
          CASE
            WHEN lower(g.title) = lower(${q}) THEN 0
            WHEN g.title ILIKE ${prefixPattern} ESCAPE '!' THEN 1
            WHEN g.title ILIKE ${likePattern} ESCAPE '!' OR g.structure ILIKE ${likePattern} ESCAPE '!' THEN 2
            ELSE 3
          END AS match_rank,
          similarity(g.title, ${q}) AS sim_score
        FROM units u
        INNER JOIN lessons l ON l.unit_id = u.id
        INNER JOIN lesson_items li ON li.lesson_id = l.id AND li.item_type = 'grammar'
        INNER JOIN grammar_points g ON g.id::text = li.item_id
        WHERE u.course_id = ${course.id}::uuid
          ${unitFilter}
          AND (
            g.title ILIKE ${likePattern} ESCAPE '!'
            OR g.structure ILIKE ${likePattern} ESCAPE '!'
            OR g.meaning_vi ILIKE ${likePattern} ESCAPE '!'
            OR g.explanation_vi ILIKE ${likePattern} ESCAPE '!'
            OR similarity(g.title, ${q}) > 0.25
          )
        ORDER BY g.id, u.sort_order ASC, l.sort_order ASC, li.sort_order ASC
      )
    `;

    let ctePrefix: Prisma.Sql;
    if (includeVocab && includeGrammar) {
      ctePrefix = Prisma.sql`
        WITH ${vocabCte},
        ${grammarCte},
        combined AS (
          SELECT * FROM vocab_matches
          UNION ALL
          SELECT * FROM grammar_matches
        )
      `;
    } else if (includeVocab) {
      ctePrefix = Prisma.sql`
        WITH ${vocabCte},
        combined AS (
          SELECT * FROM vocab_matches
        )
      `;
    } else {
      ctePrefix = Prisma.sql`
        WITH ${grammarCte},
        combined AS (
          SELECT * FROM grammar_matches
        )
      `;
    }

    const rows = await this.prisma.$queryRaw<RawSearchRow[]>(Prisma.sql`
      ${ctePrefix}
      SELECT
        item_type,
        id,
        title,
        reading,
        structure,
        meaning_vi,
        part_of_speech,
        lesson_id,
        lesson_title,
        unit_id,
        unit_title,
        COUNT(*) OVER()::int AS total_count
      FROM combined
      ORDER BY
        match_rank ASC,
        sim_score DESC,
        unit_sort_order ASC,
        lesson_sort_order ASC,
        item_sort_order ASC
      LIMIT ${limit}
      OFFSET ${offset}
    `);

    let total = rows.length > 0 ? Number(rows[0].total_count) || 0 : 0;
    if (rows.length === 0 && offset > 0) {
      const countRows = await this.prisma.$queryRaw<Array<{ total: number }>>(
        Prisma.sql`
          ${ctePrefix}
          SELECT COUNT(*)::int AS total FROM combined
        `,
      );
      total = Number(countRows[0]?.total) || 0;
    }

    const items = rows.map((row) => ({
      itemType: row.item_type as 'vocab' | 'grammar',
      id: row.id,
      title: row.title,
      ...(row.reading != null ? { reading: row.reading } : {}),
      ...(row.structure != null ? { structure: row.structure } : {}),
      meaningVi: row.meaning_vi,
      ...(row.part_of_speech != null
        ? { partOfSpeech: row.part_of_speech }
        : {}),
      lessonId: row.lesson_id,
      lessonTitle: row.lesson_title,
      unitId: row.unit_id,
      unitTitle: row.unit_title,
    }));

    return { total, page, limit, items };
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
              select: {
                id: true,
                code: true,
                title: true,
                jlptLevel: true,
                isPublished: true,
              },
            },
          },
        },
        items: {
          orderBy: { sortOrder: 'asc' },
        },
      },
    });

    if (!lesson || !lesson.unit.course.isPublished) {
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

    const [vocabRows, kanjiRows, grammarRows, progress, orderedCourseLessons] =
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
        this.prisma.lesson.findMany({
          where: { unit: { courseId: lesson.unit.courseId } },
          orderBy: [
            { unit: { sortOrder: 'asc' } },
            { sortOrder: 'asc' },
            { id: 'asc' },
          ],
          select: {
            id: true,
            title: true,
            unit: { select: { title: true } },
          },
        }),
      ]);

    const refCandidates = [
      ...vocabIds.flatMap((id) => [`vocab:${id}`, id]),
      ...kanjiChars.flatMap((ch) => [`kanji:${ch}`, ch]),
      ...grammarRows.flatMap((g) => [
        `grammar:${g.id}`,
        g.id,
        `grammar:${g.slug}`,
        g.slug,
      ]),
    ];

    const existingSrsCards =
      userId && refCandidates.length > 0
        ? await this.prisma.srsCard.findMany({
            where: {
              userId,
              sourceType: { in: LESSON_SRS_SOURCE_TYPES },
              sourceRefId: { in: refCandidates },
            },
            select: { sourceRefId: true },
          })
        : [];

    const srsRefSet = new Set(
      existingSrsCards
        .map((c) => c.sourceRefId)
        .filter((r): r is string => Boolean(r)),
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
      .filter((g): g is NonNullable<typeof g> => Boolean(g))
      .map((g) => ({
        ...g,
        inSrs:
          srsRefSet.has(`grammar:${g.id}`) ||
          srsRefSet.has(g.id) ||
          srsRefSet.has(`grammar:${g.slug}`) ||
          srsRefSet.has(g.slug),
      }));

    const quiz = Array.isArray(lesson.quizJson)
      ? (lesson.quizJson as unknown as LessonQuizQuestion[])
      : [];

    const currentIdx = orderedCourseLessons.findIndex((l) => l.id === lesson.id);
    const prevRow = currentIdx > 0 ? orderedCourseLessons[currentIdx - 1] : null;
    const nextRow =
      currentIdx >= 0 && currentIdx < orderedCourseLessons.length - 1
        ? orderedCourseLessons[currentIdx + 1]
        : null;

    return {
      id: lesson.id,
      slug: lesson.slug ?? null,
      title: lesson.title,
      lessonType: lesson.lessonType,
      estimatedMinutes: lesson.estimatedMinutes,
      sortOrder: lesson.sortOrder,
      unitSlug: lesson.unit.slug ?? null,
      prevLesson: prevRow
        ? {
            id: prevRow.id,
            title: prevRow.title,
            unitTitle: prevRow.unit.title,
          }
        : null,
      nextLesson: nextRow
        ? {
            id: nextRow.id,
            title: nextRow.title,
            unitTitle: nextRow.unit.title,
          }
        : null,
      course: {
        id: lesson.unit.course.id,
        code: lesson.unit.course.code,
        title: lesson.unit.course.title,
        jlptLevel: lesson.unit.course.jlptLevel,
      },
      unit: {
        id: lesson.unit.id,
        slug: lesson.unit.slug ?? null,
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

  private async buildLessonSrsCandidates(params: {
    items: Array<{ itemType: string; itemId: string }>;
    includeTypes: Set<ExportLessonItemType>;
    tags: string[];
    selectedSet?: Set<string> | null;
  }): Promise<SrsExportCandidate[]> {
    const { items, includeTypes, tags, selectedSet } = params;

    const vocabIds = includeTypes.has('vocab')
      ? items
          .filter((i) => i.itemType === 'vocab' && UUID_REGEX.test(i.itemId))
          .map((i) => i.itemId)
      : [];
    const kanjiChars = includeTypes.has('kanji')
      ? items
          .filter((i) => i.itemType === 'kanji')
          .map((i) => i.itemId.trim())
      : [];
    const grammarIds = includeTypes.has('grammar')
      ? items
          .filter((i) => i.itemType === 'grammar' && UUID_REGEX.test(i.itemId))
          .map((i) => i.itemId)
      : [];

    const [vocabRows, kanjiRows, grammarRows] = await Promise.all([
      vocabIds.length > 0
        ? this.prisma.vocabItem.findMany({ where: { id: { in: vocabIds } } })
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
    ]);

    const vocabMap = new Map(vocabRows.map((v) => [v.id, v]));
    const kanjiMap = new Map(kanjiRows.map((k) => [k.character.trim(), k]));
    const grammarMap = new Map(grammarRows.map((g) => [g.id, g]));

    const candidates: SrsExportCandidate[] = [];
    const seenKeys = new Set<string>();

    for (const item of items) {
      if (item.itemType === 'vocab' && includeTypes.has('vocab')) {
        const v = vocabMap.get(item.itemId);
        if (!v) continue;
        if (selectedSet && !selectedSet.has(v.id)) continue;
        const dedupKey = `vocab:${v.id}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);

        candidates.push({
          dedupKey,
          sourceType: 'vocab',
          sourceRefId: v.id,
          lookupRefs: [v.id, `vocab:${v.id}`],
          frontText: v.word,
          reading: v.reading ? v.reading.slice(0, 255) : null,
          meaningVi: v.meaningVi,
          contextSentence: v.exampleJp
            ? (v.exampleVi ? `${v.exampleJp} (${v.exampleVi})` : v.exampleJp).slice(
                0,
                1000,
              )
            : null,
          audioUrl: v.audioUrl ?? null,
          tags,
        });
      } else if (item.itemType === 'kanji' && includeTypes.has('kanji')) {
        const ch = item.itemId.trim();
        const k = kanjiMap.get(ch);
        if (!k) continue;
        if (selectedSet && !selectedSet.has(ch)) continue;
        const dedupKey = `kanji:${ch}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);

        const readings = [
          k.onyomi.length ? `On: ${k.onyomi.join('、')}` : '',
          k.kunyomi.length ? `Kun: ${k.kunyomi.join('、')}` : '',
        ]
          .filter(Boolean)
          .join(' | ');

        candidates.push({
          dedupKey,
          sourceType: 'kanji',
          sourceRefId: ch,
          lookupRefs: [ch, `kanji:${ch}`],
          frontText: ch,
          reading: readings ? readings.slice(0, 255) : null,
          meaningVi: k.hanViet
            ? `[${k.hanViet}] ${k.meaningVi}`
            : k.meaningVi,
          contextSentence: null,
          audioUrl: null,
          tags,
        });
      } else if (item.itemType === 'grammar' && includeTypes.has('grammar')) {
        const g = grammarMap.get(item.itemId);
        if (!g) continue;
        if (selectedSet && !selectedSet.has(g.id) && !selectedSet.has(g.slug)) {
          continue;
        }
        const dedupKey = `grammar:${g.id}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);

        candidates.push({
          dedupKey,
          sourceType: 'grammar',
          sourceRefId: g.id,
          lookupRefs: [g.id, `grammar:${g.id}`, g.slug, `grammar:${g.slug}`],
          frontText: g.title,
          reading: g.structure ? g.structure.slice(0, 255) : null,
          meaningVi: g.meaningVi,
          contextSentence: buildGrammarContextSentence(
            g.examplesJson,
            g.explanationVi,
          ),
          audioUrl: null,
          tags,
        });
      }
    }

    return candidates;
  }

  private async insertDeduplicatedSrsCandidates(
    tx: Prisma.TransactionClient,
    userId: string,
    deckId: string,
    candidates: SrsExportCandidate[],
  ): Promise<{ addedCount: number; skippedCount: number }> {
    if (candidates.length === 0) {
      return { addedCount: 0, skippedCount: 0 };
    }

    const allLookupRefs = Array.from(
      new Set(candidates.flatMap((c) => c.lookupRefs)),
    );

    const existingCards = await tx.srsCard.findMany({
      where: {
        userId,
        sourceType: { in: LESSON_SRS_SOURCE_TYPES },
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
      (c) => !c.lookupRefs.some((ref) => existingRefs.has(ref)),
    );

    if (toInsert.length === 0) {
      return { addedCount: 0, skippedCount: candidates.length };
    }

    await this.srsService.assertCardCapacity(userId, toInsert.length, tx);

    const inserted = await tx.srsCard.createMany({
      data: toInsert.map((c) => ({
        userId,
        deckId,
        sourceType: c.sourceType,
        sourceRefId: c.sourceRefId,
        frontText: c.frontText,
        reading: c.reading,
        meaningVi: c.meaningVi,
        contextSentence: c.contextSentence,
        audioUrl: c.audioUrl,
        tags: c.tags,
      })),
      skipDuplicates: true,
    });

    return {
      addedCount: inserted.count,
      skippedCount: Math.max(0, candidates.length - inserted.count),
    };
  }

  async exportLessonToSrs(
    lessonId: string,
    userId: string,
    dto: ExportLessonSrsDto,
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
      include: {
        unit: {
          include: {
            course: {
              select: {
                id: true,
                code: true,
                title: true,
                jlptLevel: true,
                isPublished: true,
              },
            },
          },
        },
        items: { orderBy: { sortOrder: 'asc' } },
      },
    });

    if (!lesson || !lesson.unit.course.isPublished) {
      throw new ApiException(
        'LESSON_NOT_FOUND',
        'Không tìm thấy bài học',
        HttpStatus.NOT_FOUND,
      );
    }

    const includeTypes = new Set<ExportLessonItemType>(
      dto.includeTypes && dto.includeTypes.length > 0
        ? dto.includeTypes
        : ['vocab', 'kanji', 'grammar'],
    );

    const cardTags = normalizeCardTags([
      lesson.unit.course.jlptLevel,
      'lesson',
      lesson.unit.slug ?? 'curriculum',
    ]);

    const candidates = await this.buildLessonSrsCandidates({
      items: lesson.items,
      includeTypes,
      tags: cardTags,
    });

    let targetDeck: { id: string; name: string };
    let createdDeck = false;

    if (dto.deckId) {
      const owned = await this.prisma.srsDeck.findFirst({
        where: { id: dto.deckId, userId },
        select: { id: true, name: true },
      });
      if (!owned) {
        throw new ApiException(
          'SRS_001',
          'Không tìm thấy bộ thẻ hoặc bộ thẻ không thuộc người dùng',
          HttpStatus.NOT_FOUND,
        );
      }
      targetDeck = owned;
    } else {
      const trimmedCustom = dto.deckName?.trim()
        ? dto.deckName.trim().slice(0, 120)
        : null;

      const existingLessonDeck = await this.prisma.srsDeck.findFirst({
        where: {
          userId,
          sourceType: 'lesson_deck',
          sourceRefId: lesson.id,
        },
        orderBy: { createdAt: 'asc' },
      });

      if (existingLessonDeck) {
        if (trimmedCustom && trimmedCustom !== existingLessonDeck.name) {
          const updated = await this.prisma.srsDeck.update({
            where: { id: existingLessonDeck.id },
            data: { name: trimmedCustom },
            select: { id: true, name: true },
          });
          targetDeck = updated;
        } else {
          targetDeck = {
            id: existingLessonDeck.id,
            name: existingLessonDeck.name,
          };
        }
      } else {
        // Ensure learner has a primary default deck before creating a secondary lesson deck
        await this.srsService.ensureDefaultDeck(userId);
        await this.srsService.assertDeckCapacity(userId);
        const defaultName = `Bài học: ${lesson.title.slice(0, 100)}`.slice(
          0,
          120,
        );
        const created = await this.prisma.srsDeck.create({
          data: {
            userId,
            name: trimmedCustom || defaultName,
            isDefault: false,
            requestRetention: 0.9,
            sourceType: 'lesson_deck',
            sourceRefId: lesson.id,
          },
          select: { id: true, name: true },
        });
        targetDeck = created;
        createdDeck = true;
      }
    }

    const { addedCount, skippedCount } = await this.prisma.$transaction((tx) =>
      this.insertDeduplicatedSrsCandidates(tx, userId, targetDeck.id, candidates),
    );

    return {
      deckId: targetDeck.id,
      deckName: targetDeck.name,
      createdDeck,
      addedCount,
      skippedCount,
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
      include: {
        unit: {
          include: {
            course: {
              select: {
                id: true,
                code: true,
                title: true,
                jlptLevel: true,
                isPublished: true,
              },
            },
          },
        },
        items: { orderBy: { sortOrder: 'asc' } },
      },
    });

    if (!lesson || !lesson.unit.course.isPublished) {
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

    const selectedSet =
      dto.selectedItemIds && dto.selectedItemIds.length > 0
        ? new Set(dto.selectedItemIds)
        : null;

    const cardTags = normalizeCardTags([
      lesson.unit.course.jlptLevel,
      'lesson',
      lesson.unit.slug ?? 'curriculum',
    ]);

    const srsCandidates = addToSrs
      ? await this.buildLessonSrsCandidates({
          items: lesson.items,
          includeTypes: new Set<ExportLessonItemType>([
            'vocab',
            'kanji',
            'grammar',
          ]),
          tags: cardTags,
          selectedSet,
        })
      : [];

    const outcome = await this.prisma.$transaction(async (tx) => {
      // Atomically ensure progress row exists and lock it FOR UPDATE to prevent concurrent double first-completion XP/counters
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO user_lesson_progress (user_id, lesson_id, status)
        VALUES (${userId}::uuid, ${lessonId}::uuid, 'in_progress')
        ON CONFLICT (user_id, lesson_id) DO NOTHING
      `);

      const lockedRows = await tx.$queryRaw<
        Array<{
          status: string;
          quiz_score: number | null;
          completed_at: Date | null;
        }>
      >(Prisma.sql`
        SELECT status, quiz_score, completed_at
        FROM user_lesson_progress
        WHERE user_id = ${userId}::uuid AND lesson_id = ${lessonId}::uuid
        FOR UPDATE
      `);

      const existingProgress = lockedRows[0] ?? null;
      const wasCompleted = existingProgress?.status === 'completed';

      const newStatus = passed || wasCompleted ? 'completed' : 'in_progress';
      const bestScore =
        existingProgress?.quiz_score != null
          ? Math.max(existingProgress.quiz_score, quizScore)
          : quizScore;

      await tx.userLessonProgress.update({
        where: { userId_lessonId: { userId, lessonId } },
        data: {
          status: newStatus,
          quizScore: bestScore,
          completedAt:
            newStatus === 'completed'
              ? existingProgress?.completed_at ?? now
              : null,
        },
      });

      const profile =
        (await tx.userProfile.findUnique({ where: { userId } })) ??
        (await tx.userProfile.create({
          data: { userId, displayName: 'Học viên' },
        }));

      const todayDate = getLocalDateForDb(profile.timezone, now);
      let xpEarned: number;
      if (passed && !wasCompleted) {
        xpEarned = 30;
      } else {
        const startOfTodayUtc = getStartOfLocalDayUtc(profile.timezone, now);
        const alreadyRewardedToday = await tx.xpTransaction.findFirst({
          where: {
            userId,
            sourceType: 'lesson',
            sourceId: lessonId,
            createdAt: { gte: startOfTodayUtc },
          },
          select: { id: true },
        });
        xpEarned = alreadyRewardedToday ? 0 : passed ? 10 : 5;
      }

      let streakUpdated = false;
      let currentStreak = profile.currentStreak;

      if (xpEarned > 0) {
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
            lessonsCompleted: passed && !wasCompleted ? 1 : 0,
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

        streakUpdated = streakRes.streakUpdated;
        currentStreak = streakRes.currentStreak;
      }

      // Optionally create SRS cards without duplicates (unified with single-item & export-srs)
      let srsCardsCreated = 0;
      if (addToSrs && srsCandidates.length > 0) {
        let defaultDeck = await tx.srsDeck.findFirst({
          where: { userId, isDefault: true },
          orderBy: { createdAt: 'asc' },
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

        const inserted = await this.insertDeduplicatedSrsCandidates(
          tx,
          userId,
          defaultDeck.id,
          srsCandidates,
        );
        srsCardsCreated = inserted.addedCount;
      }

      return {
        status: newStatus,
        xpEarned,
        streakUpdated,
        currentStreak,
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
