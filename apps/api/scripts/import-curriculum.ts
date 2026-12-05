import { Prisma, PrismaClient } from '@prisma/client';
import * as fs from 'node:fs';
import * as path from 'node:path';

interface RawCurriculumVocabItem {
  word: string;
  reading: string;
  meaningVi: string;
  partOfSpeech: string;
  audioUrl?: string | null;
  exampleJp?: string | null;
  exampleVi?: string | null;
  syncToDict?: boolean;
}

interface RawCurriculumGrammarExample {
  jp: string;
  reading?: string | null;
  vi: string;
}

interface RawCurriculumGrammarPoint {
  slug: string;
  title: string;
  structure: string;
  meaningVi: string;
  explanationVi: string;
  examples: RawCurriculumGrammarExample[];
}

interface RawCurriculumQuizQuestion {
  id?: string;
  prompt: string;
  options: string[];
  correctOptionIndex: number;
  explanationVi?: string;
}

interface RawCurriculumKanjiEntry {
  character: string;
  hanViet?: string | null;
  meaningVi?: string | null;
  meaningEn?: string | null;
  onyomi?: string[];
  kunyomi?: string[];
  strokeCount?: number | null;
  radicals?: string[];
  grade?: number | null;
}

interface RawCurriculumLesson {
  slug: string;
  title: string;
  lessonType: string;
  estimatedMinutes?: number;
  sortOrder: number;
  vocabItems?: RawCurriculumVocabItem[];
  kanjiChars?: string[];
  kanjiEntries?: RawCurriculumKanjiEntry[];
  grammarPoints?: RawCurriculumGrammarPoint[];
  quiz?: RawCurriculumQuizQuestion[];
}

interface RawCurriculumSeedFile {
  courseCode: string;
  jlptLevel: string;
  unit: {
    slug: string;
    title: string;
    description: string;
    sortOrder: number;
  };
  syncToDict?: boolean;
  lessons: RawCurriculumLesson[];
}

interface CachedVocab {
  id: string;
  dictEntryId: string | null;
  word: string;
  reading: string;
  meaningVi: string;
  partOfSpeech: string;
  jlptLevel: string;
  audioUrl: string | null;
  exampleJp: string | null;
  exampleVi: string | null;
}

interface CachedDict {
  id: string;
  jmdictSeq: number | null;
  lemma: string;
  reading: string;
  romaji: string;
  kanjiForms: string[];
  kanaForms: string[];
  partOfSpeech: string[];
  meaningsVi: string[];
  meaningsEn: string[];
  jlptLevel: string | null;
  frequencyRank: number | null;
}

const VALID_LEVELS = new Set(['N5', 'N4', 'N3', 'N2', 'N1']);
const KANJI_RE = /[\u4e00-\u9faf\u3400-\u4dbf々]/;
const BOUND_AFFIX_RE = /[〜～~]/;

// Deterministic Hepburn Kana -> Romaji conversion tables (Hiragana after Katakana normalization)
const DIGRAPH_ROMAJI: Record<string, string> = {
  きゃ: 'kya',
  きゅ: 'kyu',
  きょ: 'kyo',
  しゃ: 'sha',
  しゅ: 'shu',
  しょ: 'sho',
  しぇ: 'she',
  ちゃ: 'cha',
  ちゅ: 'chu',
  ちょ: 'cho',
  ちぇ: 'che',
  にゃ: 'nya',
  にゅ: 'nyu',
  にょ: 'nyo',
  ひゃ: 'hya',
  ひゅ: 'hyu',
  ひょ: 'hyo',
  みゃ: 'mya',
  みゅ: 'myu',
  みょ: 'myo',
  りゃ: 'rya',
  りゅ: 'ryu',
  りょ: 'ryo',
  ぎゃ: 'gya',
  ぎゅ: 'gyu',
  ぎょ: 'gyo',
  じゃ: 'ja',
  じゅ: 'ju',
  じょ: 'jo',
  じぇ: 'je',
  ぢゃ: 'ja',
  ぢゅ: 'ju',
  ぢょ: 'jo',
  びゃ: 'bya',
  びゅ: 'byu',
  びょ: 'byo',
  ぴゃ: 'pya',
  ぴゅ: 'pyu',
  ぴょ: 'pyo',
  ふぁ: 'fa',
  ふぃ: 'fi',
  ふぇ: 'fe',
  ふぉ: 'fo',
  ふゅ: 'fyu',
  てぃ: 'ti',
  でぃ: 'di',
  とぅ: 'tu',
  どぅ: 'du',
  てゅ: 'tyu',
  でゅ: 'dyu',
  うぃ: 'wi',
  うぇ: 'we',
  うぉ: 'wo',
  つぁ: 'tsa',
  つぃ: 'tsi',
  つぇ: 'tse',
  つぉ: 'tso',
  ゔぁ: 'va',
  ゔぃ: 'vi',
  ゔぇ: 've',
  ゔぉ: 'vo',
  ゔゅ: 'vyu',
  くぁ: 'kwa',
  くぃ: 'kwi',
  くぇ: 'kwe',
  くぉ: 'kwo',
  ぐぁ: 'gwa',
  いぇ: 'ye',
};

const MONOGRAPH_ROMAJI: Record<string, string> = {
  あ: 'a',
  い: 'i',
  う: 'u',
  え: 'e',
  お: 'o',
  か: 'ka',
  き: 'ki',
  く: 'ku',
  け: 'ke',
  こ: 'ko',
  さ: 'sa',
  し: 'shi',
  す: 'su',
  せ: 'se',
  そ: 'so',
  た: 'ta',
  ち: 'chi',
  つ: 'tsu',
  て: 'te',
  と: 'to',
  な: 'na',
  に: 'ni',
  ぬ: 'nu',
  ね: 'ne',
  の: 'no',
  は: 'ha',
  ひ: 'hi',
  ふ: 'fu',
  へ: 'he',
  ほ: 'ho',
  ま: 'ma',
  み: 'mi',
  む: 'mu',
  め: 'me',
  も: 'mo',
  や: 'ya',
  ゆ: 'yu',
  よ: 'yo',
  ら: 'ra',
  り: 'ri',
  る: 'ru',
  れ: 're',
  ろ: 'ro',
  わ: 'wa',
  ゐ: 'wi',
  ゑ: 'we',
  を: 'wo',
  ん: 'n',
  が: 'ga',
  ぎ: 'gi',
  ぐ: 'gu',
  げ: 'ge',
  ご: 'go',
  ざ: 'za',
  じ: 'ji',
  ず: 'zu',
  ぜ: 'ze',
  ぞ: 'zo',
  だ: 'da',
  ぢ: 'ji',
  づ: 'zu',
  で: 'de',
  ど: 'do',
  ば: 'ba',
  び: 'bi',
  ぶ: 'bu',
  べ: 'be',
  ぼ: 'bo',
  ぱ: 'pa',
  ぴ: 'pi',
  ぷ: 'pu',
  ぺ: 'pe',
  ぽ: 'po',
  ゔ: 'vu',
  ぁ: 'a',
  ぃ: 'i',
  ぅ: 'u',
  ぇ: 'e',
  ぉ: 'o',
  ゃ: 'ya',
  ゅ: 'yu',
  ょ: 'yo',
  ゎ: 'wa',
  ゕ: 'ka',
  ゖ: 'ke',
};

function katakanaToHiragana(input: string): string {
  let out = '';
  for (const ch of input) {
    const code = ch.codePointAt(0)!;
    // Katakana ァ (0x30A1) .. ヶ (0x30F6) -> Hiragana ぁ (0x3041) .. ゖ (0x3096)
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCodePoint(code - 0x60);
    } else {
      out += ch;
    }
  }
  return out;
}

export function kanaToRomaji(rawInput: string): string {
  const hira = katakanaToHiragana((rawInput ?? '').trim());
  const chars = Array.from(hira);
  let out = '';

  const peekNextRomaji = (startIdx: number): string => {
    if (startIdx >= chars.length) return '';
    if (startIdx + 1 < chars.length) {
      const pair = chars[startIdx] + chars[startIdx + 1];
      if (DIGRAPH_ROMAJI[pair]) return DIGRAPH_ROMAJI[pair];
    }
    return MONOGRAPH_ROMAJI[chars[startIdx]] ?? '';
  };

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];

    // Sokuon (small tsu): double following consonant (or 't' before 'ch')
    if (ch === 'っ') {
      const next = peekNextRomaji(i + 1);
      if (next.startsWith('ch')) {
        out += 't';
      } else if (/^[bcdfghjklmnpqrstvwxyz]/.test(next)) {
        out += next[0];
      }
      continue;
    }

    // Prolonged sound mark: extend previous vowel
    if (ch === 'ー') {
      const lastVowelMatch = out.match(/[aeiou](?!.*[aeiou])/);
      if (lastVowelMatch) {
        out += lastVowelMatch[0];
      }
      continue;
    }

    // 2-character digraph
    if (i + 1 < chars.length) {
      const pair = ch + chars[i + 1];
      if (DIGRAPH_ROMAJI[pair]) {
        out += DIGRAPH_ROMAJI[pair];
        i += 1;
        continue;
      }
    }

    // Single kana
    if (MONOGRAPH_ROMAJI[ch]) {
      out += MONOGRAPH_ROMAJI[ch];
      continue;
    }

    // Separators & ASCII pass-through
    if (ch === '・' || ch === '　' || ch === ' ' || ch === '/' || ch === '／') {
      if (out.length > 0 && !out.endsWith(' ')) {
        out += ' ';
      }
    } else if (/^[a-zA-Z0-9-]$/.test(ch)) {
      out += ch.toLowerCase();
    }
  }

  const normalized = out.replace(/\s+/g, ' ').trim();
  const fallback = (rawInput ?? '').trim().toLowerCase();
  return (normalized || fallback).slice(0, 180);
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

const SEEDS_COURSES_DIR = path.join(repoRoot, 'data', 'seeds', 'courses');
const prisma = new PrismaClient();

function collectCourseJsonFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!entry.name.startsWith('_')) {
        results.push(...collectCourseJsonFiles(fullPath));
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
  throw new Error(`[import-curriculum] File not found: "${rawPath}"`);
}

function validateSeed(data: RawCurriculumSeedFile, filePath: string): void {
  const rel = path.relative(repoRoot, filePath);
  const errors: string[] = [];
  const check = (cond: boolean, msg: string) => {
    if (!cond) errors.push(`[${rel}] ${msg}`);
  };

  if (!data || typeof data !== 'object') {
    throw new Error(`[${rel}] Root must be a JSON object`);
  }

  check(
    typeof data.courseCode === 'string' &&
      data.courseCode.trim().length > 0 &&
      data.courseCode.trim().length <= 40,
    `courseCode must be 1..40 chars (got "${String(data.courseCode)}")`,
  );
  check(
    typeof data.jlptLevel === 'string' &&
      VALID_LEVELS.has(data.jlptLevel.trim().toUpperCase()),
    `jlptLevel must be one of N5|N4|N3|N2|N1 (got "${String(data.jlptLevel)}")`,
  );

  if (!data.unit || typeof data.unit !== 'object') {
    errors.push(`[${rel}] Missing "unit" object`);
  } else {
    const u = data.unit;
    check(
      typeof u.slug === 'string' &&
        u.slug.trim().length > 0 &&
        u.slug.trim().length <= 120,
      `unit.slug must be 1..120 chars (got length=${u.slug?.length ?? 0})`,
    );
    check(
      typeof u.title === 'string' &&
        u.title.trim().length > 0 &&
        u.title.trim().length <= 180,
      `unit.title must be 1..180 chars (got length=${u.title?.length ?? 0})`,
    );
    check(typeof u.description === 'string', 'unit.description must be a string');
    check(
      typeof u.sortOrder === 'number' &&
        Number.isInteger(u.sortOrder) &&
        u.sortOrder >= 2 &&
        u.sortOrder <= 32767,
      `unit.sortOrder must be an integer >= 2 (reserve sortOrder=1 for starter seed; got ${String(u.sortOrder)})`,
    );
  }

  if (!Array.isArray(data.lessons) || data.lessons.length === 0) {
    errors.push(`[${rel}] "lessons" must be a non-empty array`);
  } else {
    const seenLessonSlugs = new Set<string>();
    const seenGrammarSlugs = new Set<string>();

    for (let li = 0; li < data.lessons.length; li += 1) {
      const lesson = data.lessons[li];
      const lCtx = `lesson[${li}] (${lesson?.slug ?? 'no-slug'})`;
      if (!lesson || typeof lesson !== 'object') {
        errors.push(`[${rel}] ${lCtx}: must be an object`);
        continue;
      }

      const lSlug = typeof lesson.slug === 'string' ? lesson.slug.trim() : '';
      check(
        lSlug.length > 0 && lSlug.length <= 120,
        `${lCtx}: lesson.slug must be 1..120 chars`,
      );
      if (lSlug) {
        check(
          !seenLessonSlugs.has(lSlug),
          `${lCtx}: duplicate lesson.slug "${lSlug}" inside file`,
        );
        seenLessonSlugs.add(lSlug);
      }

      const lTitle = typeof lesson.title === 'string' ? lesson.title.trim() : '';
      check(
        lTitle.length > 0 && lTitle.length <= 180,
        `${lCtx}: lesson.title must be 1..180 chars (got ${lTitle.length})`,
      );

      const lType =
        typeof lesson.lessonType === 'string' ? lesson.lessonType.trim() : '';
      check(
        lType.length > 0 && lType.length <= 20,
        `${lCtx}: lesson.lessonType must be 1..20 chars`,
      );

      check(
        typeof lesson.sortOrder === 'number' &&
          Number.isInteger(lesson.sortOrder) &&
          lesson.sortOrder >= 0 &&
          lesson.sortOrder <= 32767,
        `${lCtx}: lesson.sortOrder must be an integer 0..32767`,
      );

      if (lesson.estimatedMinutes !== undefined) {
        check(
          typeof lesson.estimatedMinutes === 'number' &&
            Number.isInteger(lesson.estimatedMinutes) &&
            lesson.estimatedMinutes >= 1 &&
            lesson.estimatedMinutes <= 32767,
          `${lCtx}: estimatedMinutes must be an integer 1..32767`,
        );
      }

      const vocabItems = lesson.vocabItems ?? [];
      check(Array.isArray(vocabItems), `${lCtx}: vocabItems must be an array`);
      if (Array.isArray(vocabItems)) {
        for (let vi = 0; vi < vocabItems.length; vi += 1) {
          const v = vocabItems[vi];
          const vCtx = `${lCtx} vocab[${vi}] (${v?.word ?? '?'})`;
          check(
            typeof v?.word === 'string' &&
              v.word.trim().length > 0 &&
              v.word.trim().length <= 120,
            `${vCtx}: word must be 1..120 chars (got ${v?.word?.length ?? 0})`,
          );
          check(
            typeof v?.reading === 'string' &&
              v.reading.trim().length > 0 &&
              v.reading.trim().length <= 120,
            `${vCtx}: reading must be 1..120 chars (got ${v?.reading?.length ?? 0})`,
          );
          check(
            typeof v?.meaningVi === 'string' && v.meaningVi.trim().length > 0,
            `${vCtx}: meaningVi must be non-empty`,
          );
          check(
            typeof v?.partOfSpeech === 'string' &&
              v.partOfSpeech.trim().length > 0 &&
              v.partOfSpeech.trim().length <= 40,
            `${vCtx}: partOfSpeech must be 1..40 chars (got "${String(v?.partOfSpeech)}")`,
          );
        }
      }

      const kanjiChars = lesson.kanjiChars ?? [];
      check(Array.isArray(kanjiChars), `${lCtx}: kanjiChars must be an array`);
      if (Array.isArray(kanjiChars)) {
        for (let ki = 0; ki < kanjiChars.length; ki += 1) {
          const ch = typeof kanjiChars[ki] === 'string' ? kanjiChars[ki].trim() : '';
          check(
            Array.from(ch).length === 1,
            `${lCtx} kanjiChars[${ki}]: must be a single character (got "${String(kanjiChars[ki])}")`,
          );
        }
      }

      const kanjiEntries = lesson.kanjiEntries ?? [];
      check(Array.isArray(kanjiEntries), `${lCtx}: kanjiEntries must be an array`);
      if (Array.isArray(kanjiEntries)) {
        for (let ki = 0; ki < kanjiEntries.length; ki += 1) {
          const k = kanjiEntries[ki];
          const kCtx = `${lCtx} kanjiEntries[${ki}] (${k?.character ?? '?'})`;
          const ch = typeof k?.character === 'string' ? k.character.trim() : '';
          check(
            Array.from(ch).length === 1,
            `${kCtx}: character must be a single Kanji character`,
          );
          if (k?.hanViet !== undefined && k.hanViet !== null) {
            check(
              typeof k.hanViet === 'string' && k.hanViet.trim().length <= 80,
              `${kCtx}: hanViet must be <= 80 chars`,
            );
          }
          if (k?.onyomi !== undefined) {
            check(
              Array.isArray(k.onyomi) &&
                k.onyomi.every((r) => typeof r === 'string'),
              `${kCtx}: onyomi must be an array of strings`,
            );
          }
          if (k?.kunyomi !== undefined) {
            check(
              Array.isArray(k.kunyomi) &&
                k.kunyomi.every((r) => typeof r === 'string'),
              `${kCtx}: kunyomi must be an array of strings`,
            );
          }
          if (k?.strokeCount !== undefined && k.strokeCount !== null) {
            check(
              typeof k.strokeCount === 'number' &&
                Number.isInteger(k.strokeCount) &&
                k.strokeCount >= 0 &&
                k.strokeCount <= 64,
              `${kCtx}: strokeCount must be integer 0..64`,
            );
          }
        }
      }

      const grammarPoints = lesson.grammarPoints ?? [];
      check(
        Array.isArray(grammarPoints),
        `${lCtx}: grammarPoints must be an array`,
      );
      if (Array.isArray(grammarPoints)) {
        for (let gi = 0; gi < grammarPoints.length; gi += 1) {
          const g = grammarPoints[gi];
          const gCtx = `${lCtx} grammar[${gi}] (${g?.slug ?? '?'})`;
          const gSlug = typeof g?.slug === 'string' ? g.slug.trim() : '';
          check(
            gSlug.length > 0 && gSlug.length <= 100,
            `${gCtx}: grammar.slug must be 1..100 chars (got ${gSlug.length})`,
          );
          if (gSlug) {
            check(
              !seenGrammarSlugs.has(gSlug),
              `${gCtx}: duplicate grammar.slug "${gSlug}" inside file`,
            );
            seenGrammarSlugs.add(gSlug);
          }
          check(
            typeof g?.title === 'string' &&
              g.title.trim().length > 0 &&
              g.title.trim().length <= 200,
            `${gCtx}: grammar.title must be 1..200 chars (got ${g?.title?.length ?? 0})`,
          );
          check(
            typeof g?.structure === 'string' && g.structure.trim().length > 0,
            `${gCtx}: structure must be non-empty`,
          );
          check(
            typeof g?.meaningVi === 'string' && g.meaningVi.trim().length > 0,
            `${gCtx}: meaningVi must be non-empty`,
          );
          check(
            typeof g?.explanationVi === 'string' &&
              g.explanationVi.trim().length > 0,
            `${gCtx}: explanationVi must be non-empty`,
          );
          check(Array.isArray(g?.examples), `${gCtx}: examples must be an array`);
          if (Array.isArray(g?.examples)) {
            for (let ei = 0; ei < g.examples.length; ei += 1) {
              const ex = g.examples[ei];
              check(
                typeof ex?.jp === 'string' && ex.jp.trim().length > 0,
                `${gCtx} example[${ei}]: jp must be non-empty`,
              );
              check(
                typeof ex?.vi === 'string' && ex.vi.trim().length > 0,
                `${gCtx} example[${ei}]: vi must be non-empty`,
              );
            }
          }
        }
      }

      const quiz = lesson.quiz ?? [];
      check(Array.isArray(quiz), `${lCtx}: quiz must be an array`);
      if (Array.isArray(quiz)) {
        for (let qi = 0; qi < quiz.length; qi += 1) {
          const q = quiz[qi];
          const qCtx = `${lCtx} quiz[${qi}]`;
          check(
            typeof q?.prompt === 'string' && q.prompt.trim().length > 0,
            `${qCtx}: prompt must be non-empty`,
          );
          check(
            Array.isArray(q?.options) && q.options.length >= 2,
            `${qCtx}: options must have >= 2 items`,
          );
          if (Array.isArray(q?.options)) {
            check(
              q.options.every(
                (opt) => typeof opt === 'string' && opt.trim().length > 0,
              ),
              `${qCtx}: every option must be a non-empty string`,
            );
            check(
              typeof q.correctOptionIndex === 'number' &&
                Number.isInteger(q.correctOptionIndex) &&
                q.correctOptionIndex >= 0 &&
                q.correctOptionIndex < q.options.length,
              `${qCtx}: invalid correctOptionIndex=${String(q?.correctOptionIndex)} for ${q.options.length} options`,
            );
          }
        }
      }
    }
  }

  if (errors.length > 0) {
    const preview = errors.slice(0, 25).join('\n  - ');
    const more =
      errors.length > 25 ? `\n  ... and ${errors.length - 25} more error(s)` : '';
    throw new Error(`Validation failed (${errors.length} error(s)):\n  - ${preview}${more}`);
  }
}

function normalizeOptionalText(val?: string | null): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function splitMeaningsVi(raw: string): string[] {
  const parts = raw
    .split(/[;；]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (parts.length === 0 && raw.trim()) {
    return [raw.trim()];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

function unionStringArray(
  existing: string[],
  incoming: string[],
  caseInsensitive = false,
): { merged: string[]; changed: boolean } {
  const seen = new Set(
    existing.map((s) => (caseInsensitive ? s.trim().toLowerCase() : s.trim())),
  );
  const merged = [...existing];
  let changed = false;

  for (const raw of incoming) {
    const cleaned = raw.trim();
    if (!cleaned) continue;
    const key = caseInsensitive ? cleaned.toLowerCase() : cleaned;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(cleaned);
      changed = true;
    }
  }

  return { merged, changed };
}

function mergeVocabMeaningVi(existing: string, incoming: string): string {
  const ex = existing.trim();
  const inc = incoming.trim();
  if (!ex) return inc;
  if (!inc) return ex;
  if (ex.toLowerCase() === inc.toLowerCase()) return ex;

  const existingParts = splitMeaningsVi(ex);
  const incomingParts = splitMeaningsVi(inc);

  // Also check if incoming is already wholly contained inside existing (case-insensitive)
  const exLower = ex.toLowerCase();
  const novelParts = incomingParts.filter((p) => {
    const pLower = p.toLowerCase();
    return (
      !existingParts.some((ep) => ep.toLowerCase() === pLower) &&
      !exLower.includes(pLower)
    );
  });

  if (novelParts.length === 0) return ex;
  return [...existingParts, ...novelParts].join('; ');
}

function toStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((v) => String(v ?? '').trim()).filter((v) => v.length > 0);
}

class CurriculumImportCaches {
  vocabByKey = new Map<string, CachedVocab>();
  dictByLemmaReading = new Map<string, CachedDict>();
  dictByLemma = new Map<string, CachedDict[]>();
  private loadedVocabLevels = new Set<string>();
  private dictLoaded = false;

  static vocabKey(word: string, reading: string, jlptLevel: string): string {
    return `${word}\0${reading}\0${jlptLevel}`;
  }

  static dictKey(lemma: string, reading: string): string {
    return `${lemma}\0${reading}`;
  }

  async ensureLoaded(jlptLevel: string): Promise<void> {
    if (!this.dictLoaded) {
      const allDict = await prisma.dictEntry.findMany();
      for (const d of allDict) {
        this.putDict({
          id: d.id,
          jmdictSeq: d.jmdictSeq,
          lemma: d.lemma,
          reading: d.reading,
          romaji: d.romaji,
          kanjiForms: [...d.kanjiForms],
          kanaForms: [...d.kanaForms],
          partOfSpeech: [...d.partOfSpeech],
          meaningsVi: toStringArray(d.meaningsVi),
          meaningsEn: toStringArray(d.meaningsEn),
          jlptLevel: d.jlptLevel,
          frequencyRank: d.frequencyRank,
        });
      }
      this.dictLoaded = true;
    }

    if (!this.loadedVocabLevels.has(jlptLevel)) {
      const vocabRows = await prisma.vocabItem.findMany({
        where: { jlptLevel },
      });
      for (const v of vocabRows) {
        this.putVocab({
          id: v.id,
          dictEntryId: v.dictEntryId,
          word: v.word,
          reading: v.reading,
          meaningVi: v.meaningVi,
          partOfSpeech: v.partOfSpeech,
          jlptLevel: v.jlptLevel,
          audioUrl: v.audioUrl,
          exampleJp: v.exampleJp,
          exampleVi: v.exampleVi,
        });
      }
      this.loadedVocabLevels.add(jlptLevel);
    }
  }

  putVocab(v: CachedVocab): void {
    this.vocabByKey.set(
      CurriculumImportCaches.vocabKey(v.word, v.reading, v.jlptLevel),
      v,
    );
  }

  putDict(d: CachedDict): void {
    this.dictByLemmaReading.set(
      CurriculumImportCaches.dictKey(d.lemma, d.reading),
      d,
    );
    const list = this.dictByLemma.get(d.lemma) ?? [];
    const idx = list.findIndex((item) => item.id === d.id);
    if (idx >= 0) {
      list[idx] = d;
    } else {
      list.push(d);
    }
    this.dictByLemma.set(d.lemma, list);
  }
}

interface ImportFileStats {
  unitSlug: string;
  lessons: number;
  vocabCreated: number;
  vocabUpdated: number;
  vocabReused: number;
  kanjiLinked: number;
  kanjiUpserted: number;
  grammarUpserted: number;
  dictCreated: number;
  dictUpdated: number;
  dictLinked: number;
  lessonItemsSynced: number;
}

function kanjiSvgKeyForChar(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  return `kanjivg/${cp.toString(16).padStart(5, '0')}.svg`;
}

async function importSingleCourseFile(
  filePath: string,
  seed: RawCurriculumSeedFile,
  caches: CurriculumImportCaches,
): Promise<ImportFileStats> {
  const jlptLevel = seed.jlptLevel.trim().toUpperCase();
  const courseCode = seed.courseCode.trim();

  const course = await prisma.course.findUnique({
    where: { code: courseCode },
    select: { id: true, code: true, jlptLevel: true },
  });
  if (!course) {
    throw new Error(
      `[${path.relative(repoRoot, filePath)}] Course "${courseCode}" not found. Run "pnpm db:seed" first.`,
    );
  }

  await caches.ensureLoaded(jlptLevel);

  const unit = await prisma.unit.upsert({
    where: { slug: seed.unit.slug.trim() },
    update: {
      courseId: course.id,
      title: seed.unit.title.trim(),
      description: seed.unit.description.trim(),
      sortOrder: seed.unit.sortOrder,
    },
    create: {
      courseId: course.id,
      slug: seed.unit.slug.trim(),
      title: seed.unit.title.trim(),
      description: seed.unit.description.trim(),
      sortOrder: seed.unit.sortOrder,
    },
  });

  const stats: ImportFileStats = {
    unitSlug: unit.slug ?? seed.unit.slug.trim(),
    lessons: seed.lessons.length,
    vocabCreated: 0,
    vocabUpdated: 0,
    vocabReused: 0,
    kanjiLinked: 0,
    kanjiUpserted: 0,
    grammarUpserted: 0,
    dictCreated: 0,
    dictUpdated: 0,
    dictLinked: 0,
    lessonItemsSynced: 0,
  };

  for (const lessonSpec of seed.lessons) {
    const lSlug = lessonSpec.slug.trim();
    const normalizedQuiz = (lessonSpec.quiz ?? []).map((q, idx) => ({
      id: (q.id && q.id.trim()) || `${lSlug}-q${idx + 1}`,
      prompt: q.prompt.trim(),
      options: q.options.map((o) => o.trim()),
      correctOptionIndex: q.correctOptionIndex,
      explanationVi: (q.explanationVi ?? '').trim(),
    }));

    // Per-lesson transaction stages cache mutations and commits them only after tx succeeds
    const stagedVocab = new Map<string, CachedVocab>();
    const stagedDictByKey = new Map<string, CachedDict>();
    const stagedDictByLemma = new Map<string, CachedDict[]>();

    const getVocab = (word: string, reading: string): CachedVocab | undefined => {
      const k = CurriculumImportCaches.vocabKey(word, reading, jlptLevel);
      return stagedVocab.get(k) ?? caches.vocabByKey.get(k);
    };

    const stageVocab = (v: CachedVocab) => {
      stagedVocab.set(
        CurriculumImportCaches.vocabKey(v.word, v.reading, v.jlptLevel),
        v,
      );
    };

    const getDictByPair = (
      lemma: string,
      reading: string,
    ): CachedDict | undefined => {
      const k = CurriculumImportCaches.dictKey(lemma, reading);
      return stagedDictByKey.get(k) ?? caches.dictByLemmaReading.get(k);
    };

    const getDictListByLemma = (lemma: string): CachedDict[] => {
      return stagedDictByLemma.get(lemma) ?? caches.dictByLemma.get(lemma) ?? [];
    };

    const stageDict = (d: CachedDict) => {
      stagedDictByKey.set(CurriculumImportCaches.dictKey(d.lemma, d.reading), d);
      const base = [...getDictListByLemma(d.lemma)];
      const idx = base.findIndex((item) => item.id === d.id);
      if (idx >= 0) base[idx] = d;
      else base.push(d);
      stagedDictByLemma.set(d.lemma, base);
    };

    let txVocabCreated = 0;
    let txVocabUpdated = 0;
    let txVocabReused = 0;
    let txKanjiLinked = 0;
    let txKanjiUpserted = 0;
    let txGrammarUpserted = 0;
    let txDictCreated = 0;
    let txDictUpdated = 0;
    let txDictLinked = 0;
    let txItemsCount = 0;

    await prisma.$transaction(
      async (tx) => {
        const lesson = await tx.lesson.upsert({
          where: { slug: lSlug },
          update: {
            unitId: unit.id,
            title: lessonSpec.title.trim(),
            lessonType: lessonSpec.lessonType.trim(),
            estimatedMinutes: lessonSpec.estimatedMinutes ?? 15,
            sortOrder: lessonSpec.sortOrder,
            quizJson: normalizedQuiz as unknown as Prisma.InputJsonValue,
          },
          create: {
            unitId: unit.id,
            slug: lSlug,
            title: lessonSpec.title.trim(),
            lessonType: lessonSpec.lessonType.trim(),
            estimatedMinutes: lessonSpec.estimatedMinutes ?? 15,
            sortOrder: lessonSpec.sortOrder,
            quizJson: normalizedQuiz as unknown as Prisma.InputJsonValue,
          },
        });

        const desiredItems: Array<{
          itemType: 'vocab' | 'kanji' | 'grammar';
          itemId: string;
          sortOrder: number;
        }> = [];
        const seenItemKeys = new Set<string>();
        let nextOrder = 1;

        const pushItem = (
          itemType: 'vocab' | 'kanji' | 'grammar',
          itemId: string,
        ) => {
          const key = `${itemType}:${itemId}`;
          if (seenItemKeys.has(key)) return;
          seenItemKeys.add(key);
          desiredItems.push({ itemType, itemId, sortOrder: nextOrder });
          nextOrder += 1;
        };

        // 1. Vocab items + idempotent dict_entries sync
        for (const rawV of lessonSpec.vocabItems ?? []) {
          const word = rawV.word.trim();
          const reading = rawV.reading.trim();
          const meaningVi = rawV.meaningVi.trim();
          const partOfSpeech = rawV.partOfSpeech.trim();
          const audioUrl = normalizeOptionalText(rawV.audioUrl);
          const exampleJp = normalizeOptionalText(rawV.exampleJp);
          const exampleVi = normalizeOptionalText(rawV.exampleVi);

          const shouldSyncDict =
            (rawV.syncToDict ?? seed.syncToDict) !== false &&
            !BOUND_AFFIX_RE.test(word);

          let linkedDictId: string | null = null;

          if (shouldSyncDict) {
            const normReading = katakanaToHiragana(reading);
            let matchedDict = getDictByPair(word, reading);
            if (!matchedDict) {
              const byLemma = getDictListByLemma(word);
              // Match Katakana/Hiragana or alternate kanaForm variants without collapsing distinct homographs (e.g. 辛い つらい vs からい)
              const readingMatched = byLemma.filter(
                (d) =>
                  katakanaToHiragana(d.reading) === normReading ||
                  d.kanaForms.some((k) => katakanaToHiragana(k) === normReading),
              );
              if (readingMatched.length === 1) {
                matchedDict = readingMatched[0];
              } else if (readingMatched.length > 1) {
                matchedDict =
                  readingMatched.find((d) => d.jmdictSeq !== null) ??
                  readingMatched[0];
              }
            }

            const incomingMeaningsVi = splitMeaningsVi(meaningVi);
            const hasKanji = KANJI_RE.test(word);

            if (matchedDict) {
              // Preserve jmdictSeq, meaningsEn, frequencyRank, existing jlptLevel
              const mergedMeanings = unionStringArray(
                matchedDict.meaningsVi,
                incomingMeaningsVi,
                true,
              );
              const mergedKana = unionStringArray(
                matchedDict.kanaForms,
                hasKanji ? [reading] : [word, reading],
                false,
              );
              const mergedKanji = hasKanji
                ? unionStringArray(matchedDict.kanjiForms, [word], false)
                : { merged: matchedDict.kanjiForms, changed: false };
              const mergedPos = unionStringArray(
                matchedDict.partOfSpeech,
                partOfSpeech ? [partOfSpeech] : [],
                false,
              );
              const nextJlpt = matchedDict.jlptLevel ?? jlptLevel;
              const jlptChanged = nextJlpt !== matchedDict.jlptLevel;

              if (
                mergedMeanings.changed ||
                mergedKana.changed ||
                mergedKanji.changed ||
                mergedPos.changed ||
                jlptChanged
              ) {
                await tx.dictEntry.update({
                  where: { id: matchedDict.id },
                  data: {
                    meaningsVi:
                      mergedMeanings.merged as unknown as Prisma.InputJsonValue,
                    kanaForms: mergedKana.merged,
                    kanjiForms: mergedKanji.merged,
                    partOfSpeech: mergedPos.merged,
                    jlptLevel: nextJlpt,
                  },
                });
                matchedDict = {
                  ...matchedDict,
                  meaningsVi: mergedMeanings.merged,
                  kanaForms: mergedKana.merged,
                  kanjiForms: mergedKanji.merged,
                  partOfSpeech: mergedPos.merged,
                  jlptLevel: nextJlpt,
                };
                stageDict(matchedDict);
                txDictUpdated += 1;
              }
              linkedDictId = matchedDict.id;
              txDictLinked += 1;
            } else {
              const romaji = kanaToRomaji(reading);
              const kanjiForms = hasKanji ? [word] : [];
              const kanaForms = hasKanji
                ? [reading]
                : Array.from(new Set([word, reading]));
              const posArr = partOfSpeech ? [partOfSpeech] : [];

              const createdDict = await tx.dictEntry.create({
                data: {
                  jmdictSeq: null,
                  lemma: word,
                  reading,
                  romaji,
                  kanjiForms,
                  kanaForms,
                  partOfSpeech: posArr,
                  meaningsVi:
                    incomingMeaningsVi as unknown as Prisma.InputJsonValue,
                  meaningsEn: [] as unknown as Prisma.InputJsonValue,
                  jlptLevel,
                  frequencyRank: null,
                },
              });

              const cachedNewDict: CachedDict = {
                id: createdDict.id,
                jmdictSeq: null,
                lemma: word,
                reading,
                romaji,
                kanjiForms,
                kanaForms,
                partOfSpeech: posArr,
                meaningsVi: incomingMeaningsVi,
                meaningsEn: [],
                jlptLevel,
                frequencyRank: null,
              };
              stageDict(cachedNewDict);
              linkedDictId = createdDict.id;
              txDictCreated += 1;
              txDictLinked += 1;
            }
          }

          const existingVocab = getVocab(word, reading);
          let vocabId: string;

          if (!existingVocab) {
            const created = await tx.vocabItem.create({
              data: {
                dictEntryId: linkedDictId,
                word,
                reading,
                meaningVi,
                partOfSpeech,
                jlptLevel,
                audioUrl,
                exampleJp,
                exampleVi,
              },
            });
            stageVocab({
              id: created.id,
              dictEntryId: created.dictEntryId,
              word: created.word,
              reading: created.reading,
              meaningVi: created.meaningVi,
              partOfSpeech: created.partOfSpeech,
              jlptLevel: created.jlptLevel,
              audioUrl: created.audioUrl,
              exampleJp: created.exampleJp,
              exampleVi: created.exampleVi,
            });
            vocabId = created.id;
            txVocabCreated += 1;
          } else {
            const nextMeaningVi = mergeVocabMeaningVi(
              existingVocab.meaningVi,
              meaningVi,
            );
            const nextDictEntryId =
              existingVocab.dictEntryId ?? linkedDictId ?? null;
            const nextAudioUrl = existingVocab.audioUrl ?? audioUrl;

            let nextExampleJp = existingVocab.exampleJp;
            let nextExampleVi = existingVocab.exampleVi;
            if (!nextExampleJp && exampleJp) {
              nextExampleJp = exampleJp;
              nextExampleVi = exampleVi;
            } else if (nextExampleJp && !nextExampleVi && exampleJp && exampleVi) {
              nextExampleJp = exampleJp;
              nextExampleVi = exampleVi;
            }

            const nextPos =
              (!existingVocab.partOfSpeech ||
                existingVocab.partOfSpeech === 'vocab') &&
              partOfSpeech
                ? partOfSpeech
                : existingVocab.partOfSpeech;

            const changed =
              nextMeaningVi !== existingVocab.meaningVi ||
              nextDictEntryId !== existingVocab.dictEntryId ||
              nextAudioUrl !== existingVocab.audioUrl ||
              nextExampleJp !== existingVocab.exampleJp ||
              nextExampleVi !== existingVocab.exampleVi ||
              nextPos !== existingVocab.partOfSpeech;

            if (changed) {
              await tx.vocabItem.update({
                where: { id: existingVocab.id },
                data: {
                  dictEntryId: nextDictEntryId,
                  meaningVi: nextMeaningVi,
                  partOfSpeech: nextPos,
                  audioUrl: nextAudioUrl,
                  exampleJp: nextExampleJp,
                  exampleVi: nextExampleVi,
                },
              });
              stageVocab({
                ...existingVocab,
                dictEntryId: nextDictEntryId,
                meaningVi: nextMeaningVi,
                partOfSpeech: nextPos,
                audioUrl: nextAudioUrl,
                exampleJp: nextExampleJp,
                exampleVi: nextExampleVi,
              });
              txVocabUpdated += 1;
            } else {
              txVocabReused += 1;
            }
            vocabId = existingVocab.id;
          }

          pushItem('vocab', vocabId);
        }

        // 2. Optional Kanji entries (enrich kanji_entries without clobbering stroke paths) + kanjiChars
        for (const rawK of lessonSpec.kanjiEntries ?? []) {
          const ch = rawK.character.trim();
          if (!ch) continue;
          const incHanViet = normalizeOptionalText(rawK.hanViet);
          const incMeaningVi = normalizeOptionalText(rawK.meaningVi) ?? '';
          const incMeaningEn = normalizeOptionalText(rawK.meaningEn);
          const incOn = toStringArray(rawK.onyomi);
          const incKun = toStringArray(rawK.kunyomi);
          const incRadicals = toStringArray(rawK.radicals);

          const existingKanji = await tx.kanjiEntry.findUnique({
            where: { character: ch },
          });

          if (!existingKanji) {
            await tx.kanjiEntry.create({
              data: {
                character: ch,
                hanViet: incHanViet ? incHanViet.slice(0, 80) : null,
                meaningVi: incMeaningVi,
                meaningEn: incMeaningEn,
                onyomi: incOn,
                kunyomi: incKun,
                strokeCount:
                  typeof rawK.strokeCount === 'number' && rawK.strokeCount > 0
                    ? rawK.strokeCount
                    : 0,
                radicals: incRadicals,
                jlptLevel,
                grade: rawK.grade ?? null,
                svgPathKey: kanjiSvgKeyForChar(ch),
              },
            });
            txKanjiUpserted += 1;
          } else {
            const nextHanViet =
              existingKanji.hanViet && existingKanji.hanViet.trim().length > 0
                ? existingKanji.hanViet
                : incHanViet
                  ? incHanViet.slice(0, 80)
                  : null;
            const nextMeaningVi =
              existingKanji.meaningVi && existingKanji.meaningVi.trim().length > 0
                ? existingKanji.meaningVi
                : incMeaningVi;
            const nextMeaningEn =
              existingKanji.meaningEn && existingKanji.meaningEn.trim().length > 0
                ? existingKanji.meaningEn
                : incMeaningEn;
            const mergedOn = unionStringArray(existingKanji.onyomi, incOn, false);
            const mergedKun = unionStringArray(existingKanji.kunyomi, incKun, false);
            const mergedRadicals =
              existingKanji.radicals.length > 0
                ? { merged: existingKanji.radicals, changed: false }
                : unionStringArray(existingKanji.radicals, incRadicals, false);
            const nextJlpt = existingKanji.jlptLevel ?? jlptLevel;
            const nextStrokeCount =
              existingKanji.strokeCount > 0
                ? existingKanji.strokeCount
                : typeof rawK.strokeCount === 'number' && rawK.strokeCount > 0
                  ? rawK.strokeCount
                  : existingKanji.strokeCount;

            const changed =
              nextHanViet !== existingKanji.hanViet ||
              nextMeaningVi !== existingKanji.meaningVi ||
              nextMeaningEn !== existingKanji.meaningEn ||
              mergedOn.changed ||
              mergedKun.changed ||
              mergedRadicals.changed ||
              nextJlpt !== existingKanji.jlptLevel ||
              nextStrokeCount !== existingKanji.strokeCount;

            if (changed) {
              await tx.kanjiEntry.update({
                where: { character: ch },
                data: {
                  hanViet: nextHanViet,
                  meaningVi: nextMeaningVi,
                  meaningEn: nextMeaningEn,
                  onyomi: mergedOn.merged,
                  kunyomi: mergedKun.merged,
                  radicals: mergedRadicals.merged,
                  jlptLevel: nextJlpt,
                  strokeCount: nextStrokeCount,
                },
              });
              txKanjiUpserted += 1;
            }
          }

          pushItem('kanji', ch);
          txKanjiLinked += 1;
        }

        for (const rawCh of lessonSpec.kanjiChars ?? []) {
          const ch = rawCh.trim();
          if (ch) {
            pushItem('kanji', ch);
            txKanjiLinked += 1;
          }
        }

        // 3. Grammar points (upserted by unique slug)
        for (const rawG of lessonSpec.grammarPoints ?? []) {
          const gSlug = rawG.slug.trim();
          const examples = (rawG.examples ?? []).map((ex) => {
            const reading = normalizeOptionalText(ex.reading);
            return reading
              ? { jp: ex.jp.trim(), reading, vi: ex.vi.trim() }
              : { jp: ex.jp.trim(), vi: ex.vi.trim() };
          });

          const grammar = await tx.grammarPoint.upsert({
            where: { slug: gSlug },
            update: {
              title: rawG.title.trim(),
              structure: rawG.structure.trim(),
              meaningVi: rawG.meaningVi.trim(),
              explanationVi: rawG.explanationVi.trim(),
              jlptLevel,
              examplesJson: examples as unknown as Prisma.InputJsonValue,
            },
            create: {
              slug: gSlug,
              title: rawG.title.trim(),
              structure: rawG.structure.trim(),
              meaningVi: rawG.meaningVi.trim(),
              explanationVi: rawG.explanationVi.trim(),
              jlptLevel,
              examplesJson: examples as unknown as Prisma.InputJsonValue,
            },
            select: { id: true },
          });

          txGrammarUpserted += 1;
          pushItem('grammar', grammar.id);
        }

        // 4. Sync lesson_items cleanly without touching user_lesson_progress
        const existingItems = await tx.lessonItem.findMany({
          where: { lessonId: lesson.id },
        });
        const existingByKey = new Map(
          existingItems.map((i) => [`${i.itemType}:${i.itemId}`, i]),
        );

        const staleItems = existingItems.filter(
          (i) => !seenItemKeys.has(`${i.itemType}:${i.itemId}`),
        );
        for (const stale of staleItems) {
          await tx.lessonItem.delete({
            where: {
              lessonId_itemType_itemId: {
                lessonId: lesson.id,
                itemType: stale.itemType,
                itemId: stale.itemId,
              },
            },
          });
        }

        const itemsToCreate: Array<{
          lessonId: string;
          itemType: string;
          itemId: string;
          sortOrder: number;
        }> = [];
        const itemsToReorder: Array<{
          itemType: string;
          itemId: string;
          sortOrder: number;
        }> = [];

        for (const item of desiredItems) {
          const existing = existingByKey.get(`${item.itemType}:${item.itemId}`);
          if (!existing) {
            itemsToCreate.push({
              lessonId: lesson.id,
              itemType: item.itemType,
              itemId: item.itemId,
              sortOrder: item.sortOrder,
            });
          } else if (existing.sortOrder !== item.sortOrder) {
            itemsToReorder.push(item);
          }
        }

        if (itemsToCreate.length > 0) {
          await tx.lessonItem.createMany({
            data: itemsToCreate,
            skipDuplicates: true,
          });
        }

        for (const item of itemsToReorder) {
          await tx.lessonItem.update({
            where: {
              lessonId_itemType_itemId: {
                lessonId: lesson.id,
                itemType: item.itemType,
                itemId: item.itemId,
              },
            },
            data: { sortOrder: item.sortOrder },
          });
        }

        txItemsCount = desiredItems.length;
      },
      { timeout: 30_000 },
    );

    // Commit staged cache mutations now that per-lesson transaction succeeded
    for (const v of stagedVocab.values()) {
      caches.putVocab(v);
    }
    for (const d of stagedDictByKey.values()) {
      caches.putDict(d);
    }

    stats.vocabCreated += txVocabCreated;
    stats.vocabUpdated += txVocabUpdated;
    stats.vocabReused += txVocabReused;
    stats.kanjiLinked += txKanjiLinked;
    stats.kanjiUpserted += txKanjiUpserted;
    stats.grammarUpserted += txGrammarUpserted;
    stats.dictCreated += txDictCreated;
    stats.dictUpdated += txDictUpdated;
    stats.dictLinked += txDictLinked;
    stats.lessonItemsSynced += txItemsCount;
  }

  console.log(
    `[import-curriculum] ${stats.unitSlug} (${jlptLevel}) -> ${stats.lessons} lessons | vocab(+${stats.vocabCreated}/~${stats.vocabUpdated}/=${stats.vocabReused}) | kanji(linked=${stats.kanjiLinked},enriched=${stats.kanjiUpserted}) | grammar(${stats.grammarUpserted}) | dict(+${stats.dictCreated}/~${stats.dictUpdated}/linked=${stats.dictLinked}) | lesson_items=${stats.lessonItemsSynced}`,
  );

  return stats;
}

async function main() {
  const { files: cliFiles, level, dryRun } = parseCliArgs(process.argv.slice(2));

  const targetFiles =
    cliFiles.length > 0
      ? cliFiles.map(resolveInputFile)
      : collectCourseJsonFiles(SEEDS_COURSES_DIR);

  if (targetFiles.length === 0) {
    console.log(
      `[import-curriculum] No curriculum JSON files found in ${SEEDS_COURSES_DIR}`,
    );
    return;
  }

  // Parse & strictly validate ALL matching files before mutating DB
  const parsedJobs: Array<{ filePath: string; seed: RawCurriculumSeedFile }> = [];
  const globalUnitSlugs = new Map<string, string>();
  const globalLessonSlugs = new Map<string, string>();
  const globalGrammarSlugs = new Map<string, string>();

  for (const filePath of targetFiles) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const seed = JSON.parse(raw) as RawCurriculumSeedFile;
    if (level && seed?.jlptLevel?.trim().toUpperCase() !== level) {
      continue;
    }
    validateSeed(seed, filePath);

    const rel = path.relative(repoRoot, filePath);
    const uSlug = seed.unit.slug.trim();
    if (globalUnitSlugs.has(uSlug)) {
      throw new Error(
        `[${rel}] Duplicate unit.slug "${uSlug}" (already defined in ${globalUnitSlugs.get(uSlug)})`,
      );
    }
    globalUnitSlugs.set(uSlug, rel);

    for (const l of seed.lessons) {
      const lSlug = l.slug.trim();
      if (globalLessonSlugs.has(lSlug)) {
        throw new Error(
          `[${rel}] Duplicate lesson.slug "${lSlug}" (already defined in ${globalLessonSlugs.get(lSlug)})`,
        );
      }
      globalLessonSlugs.set(lSlug, rel);

      for (const g of l.grammarPoints ?? []) {
        const gSlug = g.slug.trim();
        if (globalGrammarSlugs.has(gSlug)) {
          throw new Error(
            `[${rel}] Duplicate grammar.slug "${gSlug}" (already defined in ${globalGrammarSlugs.get(gSlug)})`,
          );
        }
        globalGrammarSlugs.set(gSlug, rel);
      }
    }

    parsedJobs.push({ filePath, seed });
  }

  if (parsedJobs.length === 0) {
    console.log(
      `[import-curriculum] No curriculum seed files matched filter${level ? ` (--level ${level})` : ''}.`,
    );
    return;
  }

  console.log(
    `[import-curriculum] Validated ${parsedJobs.length} curriculum seed file(s)${level ? ` (level=${level})` : ''}${dryRun ? ' [DRY RUN]' : ''}.`,
  );

  if (dryRun) {
    for (const job of parsedJobs) {
      const vocabCount = job.seed.lessons.reduce(
        (sum, l) => sum + (l.vocabItems?.length ?? 0),
        0,
      );
      const kanjiCount = job.seed.lessons.reduce(
        (sum, l) =>
          sum + (l.kanjiEntries?.length ?? 0) + (l.kanjiChars?.length ?? 0),
        0,
      );
      const grammarCount = job.seed.lessons.reduce(
        (sum, l) => sum + (l.grammarPoints?.length ?? 0),
        0,
      );
      console.log(
        `  OK ${path.relative(repoRoot, job.filePath)}: unit=${job.seed.unit.slug} lessons=${job.seed.lessons.length} vocab=${vocabCount} kanji=${kanjiCount} grammar=${grammarCount}`,
      );
    }
    return;
  }

  // Sort by unit.sortOrder so cross-book vocab/dict merges follow deterministic order
  parsedJobs.sort((a, b) => a.seed.unit.sortOrder - b.seed.unit.sortOrder);

  const caches = new CurriculumImportCaches();
  let totalUnits = 0;
  let totalLessons = 0;
  let totalVocabCreated = 0;
  let totalGrammar = 0;
  let totalDictCreated = 0;

  for (const job of parsedJobs) {
    const res = await importSingleCourseFile(job.filePath, job.seed, caches);
    totalUnits += 1;
    totalLessons += res.lessons;
    totalVocabCreated += res.vocabCreated;
    totalGrammar += res.grammarUpserted;
    totalDictCreated += res.dictCreated;
  }

  console.log(
    `[import-curriculum] Completed: ${totalUnits} unit(s), ${totalLessons} lesson(s), +${totalVocabCreated} new vocab, ${totalGrammar} grammar upserts, +${totalDictCreated} new dict entries.`,
  );
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error('[import-curriculum] Failed:', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
