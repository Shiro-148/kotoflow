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
const prisma = new PrismaClient();

function collectExamJsonFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectExamJsonFiles(fullPath));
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
  if (!data.slug || typeof data.slug !== 'string') {
    throw new Error(`[${rel}] Missing valid string "slug"`);
  }
  if (!data.exam || !data.exam.title || !data.exam.jlptLevel) {
    throw new Error(`[${rel}] Missing exam metadata (title, jlptLevel)`);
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
    for (const q of sec.questions) {
      if (!Array.isArray(q.optionsJson) || q.optionsJson.length < 2) {
        throw new Error(
          `[${rel}] Section ${sec.sectionType} Q#${q.sortOrder}: optionsJson must have >= 2 options`,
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
      if (!q.promptText || typeof q.promptText !== 'string') {
        throw new Error(
          `[${rel}] Section ${sec.sectionType} Q#${q.sortOrder}: missing promptText`,
        );
      }
    }
  }
}

function buildQuestionCreateInput(q: RawExamQuestion) {
  const script = q.listeningScript ?? q.listeningScriptJson ?? null;
  return {
    sortOrder: q.sortOrder,
    mondai: q.mondai ?? null,
    mondaiInstruction: q.mondaiInstruction ?? null,
    skillTag: q.skillTag,
    promptText: q.promptText,
    passageText: q.passageText ?? null,
    audioUrl: q.audioUrl ?? null,
    audioStartMs: q.audioStartMs ?? null,
    audioEndMs: q.audioEndMs ?? null,
    imageUrl: q.imageUrl ?? null,
    optionsJson: q.optionsJson as Prisma.InputJsonValue,
    correctOptionIndex: q.correctOptionIndex,
    weight: typeof q.weight === 'number' ? q.weight : 1.0,
    explanationVi: q.explanationVi ?? '',
    listeningScriptJson:
      script !== null ? (script as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
  };
}

async function importSingleExam(filePath: string) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const seed = JSON.parse(raw) as RawExamSeedFile;
  validateSeed(seed, filePath);

  const examData = {
    slug: seed.slug,
    title: seed.exam.title,
    jlptLevel: seed.exam.jlptLevel,
    totalDurationMinutes: seed.exam.totalDurationMinutes,
    passTotalScore: seed.exam.passTotalScore,
    passSectionMinScore: seed.exam.passSectionMinScore ?? 19,
    isPublished: seed.exam.isPublished ?? true,
  };

  const result = await prisma.$transaction(
    async (tx) => {
      const existing = await tx.exam.findUnique({
        where: { slug: seed.slug },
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
              create: seed.sections.map((sec) => ({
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
        for (const sec of seed.sections) {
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
        existing.sections.map((s) => [s.sectionType, s]),
      );

      for (const sec of seed.sections) {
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

  const sectionSummary = seed.sections
    .map((s) => `${s.sectionType}:${s.questions.length}`)
    .join(', ');
  const totalQuestions = seed.sections.reduce(
    (sum, s) => sum + s.questions.length,
    0,
  );

  console.log(
    `[import-exams] ${result.action.padEnd(16)} ${seed.slug} (${seed.exam.jlptLevel}) -> ${seed.sections.length} sections [${sectionSummary}] = ${totalQuestions} questions (id=${result.examId})`,
  );

  return {
    slug: seed.slug,
    action: result.action,
    sections: seed.sections.length,
    questions: totalQuestions,
  };
}

async function main() {
  const files = collectExamJsonFiles(SEEDS_EXAMS_DIR);
  if (files.length === 0) {
    console.log(`[import-exams] No exam JSON files found in ${SEEDS_EXAMS_DIR}`);
    return;
  }

  console.log(
    `[import-exams] Found ${files.length} exam seed file(s) under ${path.relative(repoRoot, SEEDS_EXAMS_DIR)}`,
  );

  let totalExams = 0;
  let totalSections = 0;
  let totalQuestions = 0;

  for (const filePath of files) {
    const res = await importSingleExam(filePath);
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
