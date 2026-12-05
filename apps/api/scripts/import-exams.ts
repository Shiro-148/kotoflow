import { Prisma, PrismaClient } from '@prisma/client';
import * as fs from 'node:fs';
import * as path from 'node:path';

interface ListeningScriptLine {
  speaker: string;
  text: string;
}

interface RawExamQuestion {
  sortOrder: number;
  mondai?: string | null;
  mondaiInstruction?: string | null;
  skillTag: string;
  promptText: string;
  passageText?: string | null;
  optionsJson: string[];
  correctOptionIndex: number;
  weight?: number;
  explanationVi: string;
  audioUrl?: string | null;
  audioStartMs?: number | null;
  audioEndMs?: number | null;
  imageUrl?: string | null;
  listeningScript?: ListeningScriptLine[] | null;
  listeningScriptJson?: ListeningScriptLine[] | null;
}

interface RawExamSection {
  sectionType: string;
  title: string;
  durationMinutes: number;
  maxScore?: number;
  sortOrder: number;
  sectionAudioUrl?: string | null;
  questions: RawExamQuestion[];
}

interface RawExamSeedFile {
  slug: string;
  exam: {
    title: string;
    jlptLevel: string;
    totalDurationMinutes: number;
    passTotalScore: number;
    passSectionMinScore?: number;
    isPublished?: boolean;
  };
  sections: RawExamSection[];
}

function loadEnvFile(filePath: string) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

const repoRoot = path.resolve(__dirname, '..', '..', '..');
loadEnvFile(path.join(repoRoot, 'apps', 'api', '.env'));
loadEnvFile(path.join(repoRoot, '.env'));

const SEEDS_EXAMS_DIR = path.join(repoRoot, 'data', 'seeds', 'exams');
const VALID_EXAM_LEVELS = new Set(['N5', 'N4', 'N3', 'N2', 'N1']);
const DEFAULT_PASS_TOTAL_BY_LEVEL: Record<string, number> = {
  N5: 80,
  N4: 90,
  N3: 95,
  N2: 90,
  N1: 100,
};
const prisma = new PrismaClient();

function parseCliArgs(argv: string[]): {
  files: string[];
  level: string | null;
  dryRun: boolean;
} {
  const files: string[] = [];
  let level: string | null = null;
  let dryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--file' && argv[i + 1]) {
      files.push(argv[++i]);
    } else if (arg.startsWith('--file=')) {
      const v = arg.slice('--file='.length).trim();
      if (v) files.push(v);
    } else if (arg === '--level' && argv[i + 1]) {
      level = argv[++i].trim().toUpperCase();
    } else if (arg.startsWith('--level=')) {
      const v = arg.slice('--level='.length).trim().toUpperCase();
      if (v) level = v;
    } else if (arg === '--dry-run') {
      dryRun = true;
    }
  }

  return { files, level, dryRun };
}

function resolveInputFile(rawPath: string): string {
  if (path.isAbsolute(rawPath) && fs.existsSync(rawPath)) {
    return rawPath;
  }
  const fromCwd = path.resolve(process.cwd(), rawPath);
  if (fs.existsSync(fromCwd)) return fromCwd;
  const fromRepo = path.resolve(repoRoot, rawPath);
  if (fs.existsSync(fromRepo)) return fromRepo;
  throw new Error(`[import-exams] File not found: "${rawPath}"`);
}

function collectExamJsonFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!entry.name.startsWith('_')) {
        results.push(...collectExamJsonFiles(fullPath));
      }
    } else if (
      entry.isFile() &&
      entry.name.endsWith('.json') &&
      !entry.name.startsWith('_')
    ) {
      results.push(fullPath);
    }
  }

  return results.sort((a, b) => a.localeCompare(b));
}

function validateSeed(data: RawExamSeedFile, filePath: string): void {
  const rel = path.relative(repoRoot, filePath);
  if (!data || typeof data !== 'object') {
    throw new Error(`[${rel}] Root must be an object`);
  }
  if (
    !data.slug ||
    typeof data.slug !== 'string' ||
    data.slug.trim().length === 0 ||
    data.slug.trim().length > 100
  ) {
    throw new Error(`[${rel}] Missing valid string "slug" (1..100 chars)`);
  }
  if (!data.exam || !data.exam.title || !data.exam.jlptLevel) {
    throw new Error(`[${rel}] Missing exam metadata (title, jlptLevel)`);
  }
  if (data.exam.title.trim().length > 200) {
    throw new Error(`[${rel}] exam.title exceeds 200 chars`);
  }
  const normalizedLevel = data.exam.jlptLevel.trim().toUpperCase();
  if (!VALID_EXAM_LEVELS.has(normalizedLevel)) {
    throw new Error(
      `[${rel}] Invalid exam.jlptLevel="${data.exam.jlptLevel}" (expected N5..N1)`,
    );
  }
  if (!Array.isArray(data.sections) || data.sections.length === 0) {
    throw new Error(`[${rel}] "sections" must be a non-empty array`);
  }

  for (const sec of data.sections) {
    if (!sec.sectionType || !sec.title || !Array.isArray(sec.questions)) {
      throw new Error(
        `[${rel}] Invalid section definition (${sec?.sectionType ?? 'unknown'})`,
      );
    }
    if (sec.sectionType.trim().length > 30) {
      throw new Error(`[${rel}] sectionType "${sec.sectionType}" exceeds 30 chars`);
    }
    if (sec.title.trim().length > 180) {
      throw new Error(`[${rel}] section.title "${sec.title}" exceeds 180 chars`);
    }
    for (const q of sec.questions) {
      if (!Array.isArray(q.optionsJson) || q.optionsJson.length < 2) {
        throw new Error(
          `[${rel}] Section ${sec.sectionType} Q#${q.sortOrder}: optionsJson must have >= 2 options`,
        );
      }
      if (
        !q.optionsJson.every(
          (opt) => typeof opt === 'string' && opt.trim().length > 0,
        )
      ) {
        throw new Error(
          `[${rel}] Section ${sec.sectionType} Q#${q.sortOrder}: every option in optionsJson must be a non-empty string`,
        );
      }
      if (
        typeof q.correctOptionIndex !== 'number' ||
        !Number.isInteger(q.correctOptionIndex) ||
        q.correctOptionIndex < 0 ||
        q.correctOptionIndex >= q.optionsJson.length
      ) {
        throw new Error(
          `[${rel}] Section ${sec.sectionType} Q#${q.sortOrder}: invalid correctOptionIndex=${q.correctOptionIndex} for ${q.optionsJson.length} options`,
        );
      }
      if (!q.promptText || typeof q.promptText !== 'string' || !q.promptText.trim()) {
        throw new Error(
          `[${rel}] Section ${sec.sectionType} Q#${q.sortOrder}: missing promptText`,
        );
      }
      if (!q.skillTag || typeof q.skillTag !== 'string' || q.skillTag.trim().length > 30) {
        throw new Error(
          `[${rel}] Section ${sec.sectionType} Q#${q.sortOrder}: invalid skillTag "${String(q.skillTag)}"`,
        );
      }
      if (q.mondai && q.mondai.length > 40) {
        throw new Error(
          `[${rel}] Section ${sec.sectionType} Q#${q.sortOrder}: mondai exceeds 40 chars`,
        );
      }
    }
  }
}

function buildQuestionCreateInput(q: RawExamQuestion) {
  const script = q.listeningScript ?? q.listeningScriptJson ?? null;
  return {
    sortOrder: q.sortOrder,
    mondai: q.mondai ? q.mondai.trim() : null,
    mondaiInstruction: q.mondaiInstruction ?? null,
    skillTag: q.skillTag.trim().toLowerCase(),
    promptText: q.promptText,
    passageText: q.passageText ?? null,
    audioUrl: q.audioUrl ?? null,
    audioStartMs: q.audioStartMs ?? null,
    audioEndMs: q.audioEndMs ?? null,
    imageUrl: q.imageUrl ?? null,
    optionsJson: q.optionsJson.map((opt) => opt.trim()) as Prisma.InputJsonValue,
    correctOptionIndex: q.correctOptionIndex,
    weight: typeof q.weight === 'number' ? q.weight : 1.0,
    explanationVi: q.explanationVi ?? '',
    listeningScriptJson:
      script !== null ? (script as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
  };
}

async function importSingleExam(filePath: string, seed: RawExamSeedFile) {
  const normalizedLevel = seed.exam.jlptLevel.trim().toUpperCase();
  const normalizedSlug = seed.slug.trim();
  const normalizedSections = seed.sections.map((sec) => ({
    ...sec,
    sectionType: sec.sectionType.trim().toLowerCase(),
    title: sec.title.trim(),
  }));

  const examData = {
    slug: normalizedSlug,
    title: seed.exam.title.trim(),
    jlptLevel: normalizedLevel,
    totalDurationMinutes: seed.exam.totalDurationMinutes,
    passTotalScore:
      typeof seed.exam.passTotalScore === 'number' &&
      Number.isFinite(seed.exam.passTotalScore)
        ? seed.exam.passTotalScore
        : (DEFAULT_PASS_TOTAL_BY_LEVEL[normalizedLevel] ?? 95),
    passSectionMinScore: seed.exam.passSectionMinScore ?? 19,
    isPublished: seed.exam.isPublished ?? true,
  };

  const result = await prisma.$transaction(
    async (tx) => {
      const existing = await tx.exam.findUnique({
        where: { slug: normalizedSlug },
        include: {
          _count: { select: { attempts: true } },
          sections: {
            include: {
              questions: {
                include: {
                  _count: { select: { answers: true } },
                },
              },
            },
          },
        },
      });

      if (!existing) {
        const created = await tx.exam.create({
          data: {
            ...examData,
            sections: {
              create: normalizedSections.map((sec) => ({
                sectionType: sec.sectionType,
                title: sec.title,
                durationMinutes: sec.durationMinutes,
                maxScore: sec.maxScore ?? 60,
                sortOrder: sec.sortOrder,
                sectionAudioUrl: sec.sectionAudioUrl ?? null,
                questions: {
                  create: sec.questions.map(buildQuestionCreateInput),
                },
              })),
            },
          },
          select: { id: true },
        });
        return { action: 'created' as const, examId: created.id };
      }

      // Exam exists: update exam metadata
      await tx.exam.update({
        where: { id: existing.id },
        data: {
          title: examData.title,
          jlptLevel: examData.jlptLevel,
          totalDurationMinutes: examData.totalDurationMinutes,
          passTotalScore: examData.passTotalScore,
          passSectionMinScore: examData.passSectionMinScore,
          isPublished: examData.isPublished,
        },
      });

      if (existing._count.attempts === 0) {
        // Safe clean replace when no user attempts reference this exam
        await tx.examSection.deleteMany({ where: { examId: existing.id } });
        for (const sec of normalizedSections) {
          await tx.examSection.create({
            data: {
              examId: existing.id,
              sectionType: sec.sectionType,
              title: sec.title,
              durationMinutes: sec.durationMinutes,
              maxScore: sec.maxScore ?? 60,
              sortOrder: sec.sortOrder,
              sectionAudioUrl: sec.sectionAudioUrl ?? null,
              questions: {
                create: sec.questions.map(buildQuestionCreateInput),
              },
            },
          });
        }
        return { action: 'replaced' as const, examId: existing.id };
      }

      // Live attempts exist: update sections & questions in-place without breaking ExamAnswer FKs
      const existingSectionsByType = new Map(
        existing.sections.map((s) => [s.sectionType.toLowerCase(), s]),
      );

      for (const sec of normalizedSections) {
        const matchedSec = existingSectionsByType.get(sec.sectionType);
        if (!matchedSec) {
          await tx.examSection.create({
            data: {
              examId: existing.id,
              sectionType: sec.sectionType,
              title: sec.title,
              durationMinutes: sec.durationMinutes,
              maxScore: sec.maxScore ?? 60,
              sortOrder: sec.sortOrder,
              sectionAudioUrl: sec.sectionAudioUrl ?? null,
              questions: {
                create: sec.questions.map(buildQuestionCreateInput),
              },
            },
          });
          continue;
        }

        await tx.examSection.update({
          where: { id: matchedSec.id },
          data: {
            sectionType: sec.sectionType,
            title: sec.title,
            durationMinutes: sec.durationMinutes,
            maxScore: sec.maxScore ?? 60,
            sortOrder: sec.sortOrder,
            sectionAudioUrl: sec.sectionAudioUrl ?? null,
          },
        });

        const existingQByOrder = new Map(
          matchedSec.questions.map((q) => [q.sortOrder, q]),
        );
        const incomingOrders = new Set<number>();

        for (const q of sec.questions) {
          incomingOrders.add(q.sortOrder);
          const payload = buildQuestionCreateInput(q);
          const matchedQ = existingQByOrder.get(q.sortOrder);
          if (matchedQ) {
            await tx.examQuestion.update({
              where: { id: matchedQ.id },
              data: payload,
            });
          } else {
            await tx.examQuestion.create({
              data: {
                sectionId: matchedSec.id,
                ...payload,
              },
            });
          }
        }

        // Only prune orphaned questions that have zero answers
        const orphanIds = matchedSec.questions
          .filter(
            (q) => !incomingOrders.has(q.sortOrder) && q._count.answers === 0,
          )
          .map((q) => q.id);
        if (orphanIds.length > 0) {
          await tx.examQuestion.deleteMany({
            where: { id: { in: orphanIds } },
          });
        }
      }

      return { action: 'updated-in-place' as const, examId: existing.id };
    },
    { timeout: 60_000 },
  );

  const sectionSummary = normalizedSections
    .map((s) => `${s.sectionType}:${s.questions.length}`)
    .join(', ');
  const totalQuestions = normalizedSections.reduce(
    (sum, s) => sum + s.questions.length,
    0,
  );

  console.log(
    `[import-exams] ${result.action.padEnd(16)} ${normalizedSlug} (${normalizedLevel}) -> ${normalizedSections.length} sections [${sectionSummary}] = ${totalQuestions} questions (id=${result.examId})`,
  );

  return {
    slug: normalizedSlug,
    action: result.action,
    sections: normalizedSections.length,
    questions: totalQuestions,
  };
}

async function main() {
  const { files: cliFiles, level, dryRun } = parseCliArgs(process.argv.slice(2));

  const targetFiles =
    cliFiles.length > 0
      ? cliFiles.map(resolveInputFile)
      : collectExamJsonFiles(SEEDS_EXAMS_DIR);

  if (targetFiles.length === 0) {
    console.log(`[import-exams] No exam JSON files found in ${SEEDS_EXAMS_DIR}`);
    return;
  }

  const parsedJobs: Array<{ filePath: string; seed: RawExamSeedFile }> = [];
  const seenSlugs = new Map<string, string>();

  for (const filePath of targetFiles) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const seed = JSON.parse(raw) as RawExamSeedFile;
    if (level && seed?.exam?.jlptLevel?.trim().toUpperCase() !== level) {
      continue;
    }
    validateSeed(seed, filePath);
    const rel = path.relative(repoRoot, filePath);
    const slug = seed.slug.trim();
    if (seenSlugs.has(slug)) {
      throw new Error(
        `[${rel}] Duplicate exam slug "${slug}" (already defined in ${seenSlugs.get(slug)})`,
      );
    }
    seenSlugs.set(slug, rel);
    parsedJobs.push({ filePath, seed });
  }

  if (parsedJobs.length === 0) {
    console.log(
      `[import-exams] No exam seed files matched filter${level ? ` (--level ${level})` : ''}.`,
    );
    return;
  }

  console.log(
    `[import-exams] Validated ${parsedJobs.length} exam seed file(s)${level ? ` (level=${level})` : ''}${dryRun ? ' [DRY RUN]' : ''}.`,
  );

  if (dryRun) {
    for (const job of parsedJobs) {
      const qCount = job.seed.sections.reduce(
        (sum, s) => sum + s.questions.length,
        0,
      );
      console.log(
        `  OK ${path.relative(repoRoot, job.filePath)}: slug=${job.seed.slug} level=${job.seed.exam.jlptLevel} sections=${job.seed.sections.length} questions=${qCount}`,
      );
    }
    return;
  }

  let totalExams = 0;
  let totalSections = 0;
  let totalQuestions = 0;

  for (const job of parsedJobs) {
    const res = await importSingleExam(job.filePath, job.seed);
    totalExams++;
    totalSections += res.sections;
    totalQuestions += res.questions;
  }

  console.log(
    `[import-exams] Completed: ${totalExams} exams, ${totalSections} sections, ${totalQuestions} questions.`,
  );
}

main()
  .catch((err) => {
    console.error('[import-exams] Failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
