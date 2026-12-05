import { Prisma, PrismaClient } from '@prisma/client';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

interface RawReadingSentence {
  index?: number;
  speaker?: string | null;
  text: string;
  meaning_vi?: string | null;
  meaningVi?: string | null;
  start_ms?: number | null;
  end_ms?: number | null;
}

interface RawReadingPassage {
  slug: string;
  title: string;
  titleVi: string;
  jlptLevel: string;
  topic: string;
  contentFormat?: string;
  audioUrl?: string | null;
  isPublished?: boolean;
  sentences: RawReadingSentence[];
}

interface NormalizedSentenceInput {
  index: number;
  speaker: string | null;
  text: string;
  meaning_vi: string;
  start_ms: number | null;
  end_ms: number | null;
}

interface NormalizedReadingPassage {
  slug: string;
  deterministicId: string;
  title: string;
  titleVi: string;
  jlptLevel: 'N5' | 'N4' | 'N3' | 'N2';
  topic: string;
  contentFormat: 'dialogue' | 'article';
  audioUrl: string | null;
  isPublished: boolean;
  sentences: NormalizedSentenceInput[];
  rawContent: string;
  sourceFile: string;
}

interface RubySegment {
  text: string;
  furigana: string | null;
}

interface AnalyzedToken {
  surface: string;
  lemma: string;
  reading: string;
  pos: string;
  jlpt_level: string | null;
  dict_entry_id: string | null;
  ruby_segments: RubySegment[];
}

interface EnrichedSentence {
  index: number;
  text: string;
  meaning_vi: string;
  speaker: string | null;
  start_ms: number | null;
  end_ms: number | null;
  tokens: AnalyzedToken[];
}

interface FastApiRawToken {
  surface?: string;
  lemma?: string;
  reading?: string;
  pos?: string;
  jlpt_level?: string | null;
  ruby_segments?: Array<{ text?: string; furigana?: string | null }>;
}

interface FastApiAnalyzeResponse {
  target_level?: string;
  sentences?: Array<{
    index?: number;
    text?: string;
    speaker?: string | null;
    tokens?: FastApiRawToken[];
  }>;
  word_count?: number;
}

interface DictLookup {
  byLemma: Map<string, { id: string; jlptLevel: string | null }>;
  byReading: Map<string, { id: string; jlptLevel: string | null }>;
}

const VALID_JLPT_LEVELS = new Set(['N5', 'N4', 'N3', 'N2']);
const VALID_TOKEN_JLPT = new Set(['N5', 'N4', 'N3', 'N2', 'N1']);
const VALID_FORMATS = new Set(['dialogue', 'article']);
const NLP_BATCH_MAX_CHARS = 4500;
const NLP_TIMEOUT_MS = 30_000;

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

const SEEDS_READINGS_DIR = path.join(repoRoot, 'data', 'seeds', 'readings');
const MEDIA_ROOT = path.resolve(repoRoot, 'data', 'media');
const MEDIA_ROOT_PREFIX = MEDIA_ROOT.endsWith(path.sep)
  ? MEDIA_ROOT
  : `${MEDIA_ROOT}${path.sep}`;

const AI_NLP_URL = (process.env.AI_NLP_URL || 'http://127.0.0.1:8000').replace(
  /\/+$/,
  '',
);
const INTERNAL_API_KEY =
  process.env.INTERNAL_API_KEY || 'dev-internal-shared-secret';

const prisma = new PrismaClient();

/**
 * Deterministic RFC 4122 UUID v5 derived from passage `slug`.
 * Allows idempotent upserts on `reading_articles` (which has UUID PK and no slug column)
 * while preserving starter articles and all existing UserReadingProgress / ShadowingLog FKs.
 */
function slugToDeterministicUuid(slug: string): string {
  const nsBytes = Buffer.from('6ba7b8109dad11d180b400c04fd430c8', 'hex');
  const nameBytes = Buffer.from(
    `kotoflow:reading:${slug.trim().toLowerCase()}`,
    'utf8',
  );
  const hash = crypto
    .createHash('sha1')
    .update(nsBytes)
    .update(nameBytes)
    .digest();
  hash[6] = (hash[6] & 0x0f) | 0x50; // UUID version 5
  hash[8] = (hash[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function parseCliArgs(argv: string[]): {
  files: string[];
  dryRun: boolean;
  skipTokenize: boolean;
  forceTokenize: boolean;
} {
  const files: string[] = [];
  let dryRun = false;
  let skipTokenize = false;
  let forceTokenize = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--file' && argv[i + 1]) {
      files.push(argv[++i]);
    } else if (arg.startsWith('--file=')) {
      const v = arg.slice('--file='.length).trim();
      if (v) files.push(v);
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--skip-tokenize') {
      skipTokenize = true;
    } else if (arg === '--force-tokenize') {
      forceTokenize = true;
    }
  }

  return { files, dryRun, skipTokenize, forceTokenize };
}

function resolveInputFile(rawPath: string): string {
  if (path.isAbsolute(rawPath) && fs.existsSync(rawPath)) {
    return rawPath;
  }
  const fromCwd = path.resolve(process.cwd(), rawPath);
  if (fs.existsSync(fromCwd)) return fromCwd;
  const fromRepo = path.resolve(repoRoot, rawPath);
  if (fs.existsSync(fromRepo)) return fromRepo;
  throw new Error(`[import-readings] File not found: "${rawPath}"`);
}

function collectReadingJsonFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('_')) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectReadingJsonFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.json')) {
      results.push(fullPath);
    }
  }

  return results.sort((a, b) => a.localeCompare(b));
}

function extractRawItems(parsed: unknown, relPath: string): RawReadingPassage[] {
  if (Array.isArray(parsed)) {
    return parsed as RawReadingPassage[];
  }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.passages)) {
      return obj.passages as RawReadingPassage[];
    }
    if (Array.isArray(obj.readings)) {
      return obj.readings as RawReadingPassage[];
    }
    if (Array.isArray(obj.articles)) {
      return obj.articles as RawReadingPassage[];
    }
    return [parsed as RawReadingPassage];
  }
  throw new Error(`[${relPath}] Root must be a JSON object or array of passages`);
}

function validateAndNormalizePassage(
  raw: RawReadingPassage,
  indexInFile: number,
  filePath: string,
  seenSlugs: Map<string, string>,
  errors: string[],
): NormalizedReadingPassage | null {
  const rel = path.relative(repoRoot, filePath);
  const ctx = `[${rel}] item[${indexInFile}] (${raw?.slug ?? raw?.title ?? 'unknown'})`;
  let valid = true;

  const fail = (msg: string) => {
    valid = false;
    errors.push(`${ctx}: ${msg}`);
  };

  if (!raw || typeof raw !== 'object') {
    fail('must be a JSON object');
    return null;
  }

  const slug = typeof raw.slug === 'string' ? raw.slug.trim() : '';
  if (!slug || slug.length > 100) {
    fail(`slug must be 1..100 chars (got "${String(raw.slug)}")`);
  } else {
    const slugKey = slug.toLowerCase();
    const prevSource = seenSlugs.get(slugKey);
    if (prevSource) {
      fail(`duplicate slug "${slug}" (already seen in ${prevSource})`);
    } else {
      seenSlugs.set(slugKey, rel);
    }
  }

  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title || title.length > 200) {
    fail(`title must be 1..200 chars (got length=${title.length})`);
  }

  const titleVi = typeof raw.titleVi === 'string' ? raw.titleVi.trim() : '';
  if (!titleVi || titleVi.length > 200) {
    fail(`titleVi must be 1..200 chars (got length=${titleVi.length})`);
  }

  const jlptLevel =
    typeof raw.jlptLevel === 'string' ? raw.jlptLevel.trim().toUpperCase() : '';
  if (!VALID_JLPT_LEVELS.has(jlptLevel)) {
    fail(`jlptLevel must be one of N5|N4|N3|N2 (got "${String(raw.jlptLevel)}")`);
  }

  const topic = typeof raw.topic === 'string' ? raw.topic.trim() : '';
  if (!topic || topic.length > 60) {
    fail(`topic must be 1..60 chars (got "${String(raw.topic)}")`);
  }

  const rawFormat =
    typeof raw.contentFormat === 'string'
      ? raw.contentFormat.trim().toLowerCase()
      : 'dialogue';
  if (!VALID_FORMATS.has(rawFormat)) {
    fail(`contentFormat must be "dialogue" or "article" (got "${String(raw.contentFormat)}")`);
  }

  let audioUrl: string | null = null;
  if (raw.audioUrl !== undefined && raw.audioUrl !== null) {
    if (typeof raw.audioUrl !== 'string') {
      fail('audioUrl must be a string or null');
    } else {
      const trimmedAudio = raw.audioUrl.trim();
      if (trimmedAudio.length > 0) {
        audioUrl = trimmedAudio;
        if (!audioUrl.startsWith('/media/')) {
          fail(`audioUrl must start with "/media/" (got "${audioUrl}")`);
        } else if (
          audioUrl.includes('\0') ||
          audioUrl.includes('\\') ||
          /(?:^|\/)\.\.(?:\/|$)/.test(audioUrl)
        ) {
          fail(`audioUrl contains forbidden path traversal characters: "${audioUrl}"`);
        } else {
          const relMediaPath = audioUrl.slice('/media/'.length);
          const diskPath = path.resolve(MEDIA_ROOT, relMediaPath);
          if (!diskPath.startsWith(MEDIA_ROOT_PREFIX)) {
            fail(`audioUrl resolves outside data/media: "${audioUrl}"`);
          } else if (!fs.existsSync(diskPath)) {
            fail(`audioUrl file not found on disk: ${diskPath}`);
          } else {
            const stat = fs.statSync(diskPath);
            if (!stat.isFile() || stat.size <= 0) {
              fail(`audioUrl file is empty or not a regular file: ${diskPath}`);
            }
          }
        }
      }
    }
  }

  const normalizedSentences: NormalizedSentenceInput[] = [];
  if (!Array.isArray(raw.sentences) || raw.sentences.length === 0) {
    fail('sentences must be a non-empty array');
  } else {
    for (let si = 0; si < raw.sentences.length; si += 1) {
      const s = raw.sentences[si];
      const sCtx = `sentence[${si}]`;
      if (!s || typeof s !== 'object') {
        fail(`${sCtx} must be an object`);
        continue;
      }
      const text = typeof s.text === 'string' ? s.text.trim() : '';
      if (!text) {
        fail(`${sCtx}.text must be non-empty`);
      }

      const rawMeaning =
        typeof s.meaning_vi === 'string'
          ? s.meaning_vi
          : typeof s.meaningVi === 'string'
            ? s.meaningVi
            : '';
      const meaning_vi = rawMeaning.trim();
      if (!meaning_vi) {
        fail(`${sCtx}.meaning_vi must be non-empty`);
      }

      let speaker: string | null = null;
      if (s.speaker !== undefined && s.speaker !== null) {
        if (typeof s.speaker !== 'string') {
          fail(`${sCtx}.speaker must be string or null`);
        } else {
          const sp = s.speaker.trim();
          speaker = sp.length > 0 ? sp : null;
        }
      }

      let start_ms: number | null = null;
      if (s.start_ms !== undefined && s.start_ms !== null) {
        if (typeof s.start_ms !== 'number' || !Number.isFinite(s.start_ms) || s.start_ms < 0) {
          fail(`${sCtx}.start_ms must be a non-negative number or null`);
        } else {
          start_ms = Math.round(s.start_ms);
        }
      }

      let end_ms: number | null = null;
      if (s.end_ms !== undefined && s.end_ms !== null) {
        if (typeof s.end_ms !== 'number' || !Number.isFinite(s.end_ms) || s.end_ms < 0) {
          fail(`${sCtx}.end_ms must be a non-negative number or null`);
        } else {
          end_ms = Math.round(s.end_ms);
        }
      }

      if (start_ms !== null && end_ms !== null && end_ms < start_ms) {
        fail(`${sCtx}.end_ms (${end_ms}) must be >= start_ms (${start_ms})`);
      }

      normalizedSentences.push({
        index: si,
        speaker,
        text,
        meaning_vi,
        start_ms,
        end_ms,
      });
    }
  }

  if (!valid) return null;

  return {
    slug,
    deterministicId: slugToDeterministicUuid(slug),
    title,
    titleVi,
    jlptLevel: jlptLevel as 'N5' | 'N4' | 'N3' | 'N2',
    topic,
    contentFormat: rawFormat as 'dialogue' | 'article',
    audioUrl,
    isPublished: raw.isPublished === undefined ? true : Boolean(raw.isPublished),
    sentences: normalizedSentences,
    rawContent: normalizedSentences.map((s) => s.text).join('\n'),
    sourceFile: rel,
  };
}

async function checkFastApiHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${AI_NLP_URL}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return false;
    const body = (await res.json()) as { ready?: boolean };
    return body?.ready !== false;
  } catch {
    return false;
  }
}

async function callNlpAnalyze(
  text: string,
  targetLevel: string,
): Promise<FastApiAnalyzeResponse> {
  const res = await fetch(`${AI_NLP_URL}/internal/nlp/analyze`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Internal-API-Key': INTERNAL_API_KEY,
    },
    body: JSON.stringify({
      text,
      target_level: targetLevel,
    }),
    signal: AbortSignal.timeout(NLP_TIMEOUT_MS),
  });
  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new Error(`NLP analyze HTTP ${res.status}: ${bodyText.slice(0, 200)}`);
  }
  return (await res.json()) as FastApiAnalyzeResponse;
}

async function buildDictLookup(): Promise<DictLookup> {
  const rows = await prisma.dictEntry.findMany({
    select: {
      id: true,
      lemma: true,
      reading: true,
      jlptLevel: true,
      frequencyRank: true,
    },
    orderBy: [{ frequencyRank: 'asc' }],
  });

  const byLemma = new Map<string, { id: string; jlptLevel: string | null }>();
  const byReading = new Map<string, { id: string; jlptLevel: string | null }>();

  for (const r of rows) {
    if (!byLemma.has(r.lemma)) {
      byLemma.set(r.lemma, { id: r.id, jlptLevel: r.jlptLevel });
    }
    if (r.reading && !byReading.has(r.reading)) {
      byReading.set(r.reading, { id: r.id, jlptLevel: r.jlptLevel });
    }
  }
  return { byLemma, byReading };
}

function enrichTokens(rawTokens: FastApiRawToken[], dict: DictLookup): AnalyzedToken[] {
  return rawTokens.map((t) => {
    const surface = String(t.surface ?? '');
    const lemma = String(t.lemma ?? surface);
    const reading = String(t.reading ?? surface);
    const pos = String(t.pos ?? 'other');
    const matched =
      pos !== 'punctuation'
        ? (dict.byLemma.get(lemma) ??
          dict.byLemma.get(surface) ??
          dict.byReading.get(reading) ??
          null)
        : null;

    const rawJlpt = matched?.jlptLevel ?? t.jlpt_level ?? null;
    const jlpt_level = rawJlpt && VALID_TOKEN_JLPT.has(rawJlpt) ? rawJlpt : null;

    const ruby_segments: RubySegment[] =
      Array.isArray(t.ruby_segments) && t.ruby_segments.length > 0
        ? t.ruby_segments.map((seg) => ({
            text: String(seg.text ?? ''),
            furigana:
              typeof seg.furigana === 'string' && seg.furigana.length > 0
                ? seg.furigana
                : null,
          }))
        : [{ text: surface, furigana: null }];

    return {
      surface,
      lemma,
      reading,
      pos,
      jlpt_level,
      dict_entry_id: matched?.id ?? null,
      ruby_segments,
    };
  });
}

function estimateFallbackWordCount(rawContent: string): number {
  const nonWsChars = rawContent.replace(/\s+/g, '').length;
  return Math.max(1, Math.round(nonWsChars / 2.2));
}

function countNonPunctuationTokens(tokens: AnalyzedToken[]): number {
  return tokens.filter(
    (t) => t.pos !== 'punctuation' && t.surface.trim().length > 0,
  ).length;
}

function canReuseExistingTokens(
  existing: { rawContent: string; tokensJson: unknown; sentencesJson: unknown } | null,
  passage: NormalizedReadingPassage,
): EnrichedSentence[] | null {
  if (!existing) return null;
  if (existing.rawContent !== passage.rawContent) return null;
  if (!Array.isArray(existing.tokensJson) || existing.tokensJson.length === 0) {
    return null;
  }
  if (!Array.isArray(existing.sentencesJson)) return null;
  if (existing.sentencesJson.length !== passage.sentences.length) return null;

  const existingSentences = existing.sentencesJson as Array<Record<string, unknown>>;
  const reused: EnrichedSentence[] = [];
  for (let i = 0; i < passage.sentences.length; i += 1) {
    const orig = passage.sentences[i];
    const ex = existingSentences[i];
    if (!ex || ex.text !== orig.text || !Array.isArray(ex.tokens) || ex.tokens.length === 0) {
      return null;
    }
    reused.push({
      index: i,
      text: orig.text,
      meaning_vi: orig.meaning_vi,
      speaker: orig.speaker,
      start_ms: orig.start_ms,
      end_ms: orig.end_ms,
      tokens: ex.tokens as AnalyzedToken[],
    });
  }
  return reused;
}

async function tokenizePassageSentences(
  passage: NormalizedReadingPassage,
  dict: DictLookup,
): Promise<EnrichedSentence[]> {
  const { sentences, jlptLevel, rawContent } = passage;

  // Fast path: 1 HTTP call for the entire passage when under length cap and sentence alignment matches 1-to-1
  if (rawContent.length <= NLP_BATCH_MAX_CHARS) {
    const batchRes = await callNlpAnalyze(rawContent, jlptLevel);
    const batchSentences = batchRes.sentences ?? [];
    const exactMatch =
      batchSentences.length === sentences.length &&
      batchSentences.every((bs, idx) => {
        const joinedSurfaces = (bs.tokens ?? [])
          .map((t) => String(t.surface ?? ''))
          .join('');
        return joinedSurfaces === sentences[idx].text;
      });

    if (exactMatch) {
      return sentences.map((orig, idx) => ({
        index: idx,
        text: orig.text,
        meaning_vi: orig.meaning_vi,
        speaker: orig.speaker,
        start_ms: orig.start_ms,
        end_ms: orig.end_ms,
        tokens: enrichTokens(batchSentences[idx].tokens ?? [], dict),
      }));
    }
  }

  // Per-sentence fallback (handles turns with multiple '。' sentences cleanly while preserving meaning_vi 1-to-1)
  const enriched: EnrichedSentence[] = [];
  for (let idx = 0; idx < sentences.length; idx += 1) {
    const orig = sentences[idx];
    const res = await callNlpAnalyze(orig.text, jlptLevel);
    const combinedRawTokens = (res.sentences ?? []).flatMap((s) => s.tokens ?? []);
    const tokens = enrichTokens(combinedRawTokens, dict);
    enriched.push({
      index: idx,
      text: orig.text,
      meaning_vi: orig.meaning_vi,
      speaker: orig.speaker,
      start_ms: orig.start_ms,
      end_ms: orig.end_ms,
      tokens,
    });
  }
  return enriched;
}

async function main() {
  const { files, dryRun, skipTokenize, forceTokenize } = parseCliArgs(
    process.argv.slice(2),
  );

  const targetFiles =
    files.length > 0
      ? files.map(resolveInputFile)
      : collectReadingJsonFiles(SEEDS_READINGS_DIR);

  if (targetFiles.length === 0) {
    console.log(
      `⚠️  [import-readings] No JSON files found in ${path.relative(repoRoot, SEEDS_READINGS_DIR)} (files prefixed with "_" are skipped).`,
    );
    return;
  }

  console.log(
    `📚 [import-readings] Loading ${targetFiles.length} file(s)${dryRun ? ' [DRY-RUN]' : ''}${skipTokenize ? ' [--skip-tokenize]' : ''}...`,
  );

  const errors: string[] = [];
  const seenSlugs = new Map<string, string>();
  const passages: NormalizedReadingPassage[] = [];

  for (const filePath of targetFiles) {
    const rel = path.relative(repoRoot, filePath);
    let parsed: unknown;
    try {
      const rawText = fs.readFileSync(filePath, 'utf8');
      parsed = JSON.parse(rawText);
    } catch (err) {
      errors.push(
        `[${rel}] Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
      );
      continue;
    }

    let rawItems: RawReadingPassage[];
    try {
      rawItems = extractRawItems(parsed, rel);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
      continue;
    }

    if (rawItems.length === 0) {
      errors.push(`[${rel}] Contains 0 passages`);
      continue;
    }

    for (let idx = 0; idx < rawItems.length; idx += 1) {
      const normalized = validateAndNormalizePassage(
        rawItems[idx],
        idx,
        filePath,
        seenSlugs,
        errors,
      );
      if (normalized) {
        passages.push(normalized);
      }
    }
  }

  if (errors.length > 0) {
    const preview = errors.slice(0, 30).join('\n  - ');
    const more =
      errors.length > 30 ? `\n  ... and ${errors.length - 30} more error(s)` : '';
    throw new Error(
      `Validation failed (${errors.length} error(s)):\n  - ${preview}${more}`,
    );
  }

  // Summary counts by level & format & audio
  const byLevel: Record<string, number> = { N5: 0, N4: 0, N3: 0, N2: 0 };
  const byFormat: Record<string, number> = { dialogue: 0, article: 0 };
  let withAudioCount = 0;
  let totalSentences = 0;
  for (const p of passages) {
    byLevel[p.jlptLevel] = (byLevel[p.jlptLevel] ?? 0) + 1;
    byFormat[p.contentFormat] = (byFormat[p.contentFormat] ?? 0) + 1;
    if (p.audioUrl) withAudioCount += 1;
    totalSentences += p.sentences.length;
  }

  // Check existing DB rows (read-only) to compute create vs update counts
  const existingRows = await prisma.readingArticle.findMany({
    where: {
      id: { in: passages.map((p) => p.deterministicId) },
    },
    select: {
      id: true,
      rawContent: true,
      tokensJson: true,
      sentencesJson: true,
    },
  });
  const existingById = new Map(existingRows.map((r) => [r.id, r]));

  const toCreateCount = passages.filter(
    (p) => !existingById.has(p.deterministicId),
  ).length;
  const toUpdateCount = passages.length - toCreateCount;

  let nlpAvailable = false;
  if (!skipTokenize) {
    nlpAvailable = await checkFastApiHealth();
    if (nlpAvailable) {
      console.log(`✅ FastAPI SudachiPy NLP reachable at ${AI_NLP_URL}`);
    } else {
      console.warn(
        `⚠️  FastAPI SudachiPy NLP unavailable at ${AI_NLP_URL} — will fall back to untokenized import (ReadingService lazy-hydrates on view).`,
      );
    }
  }

  if (dryRun) {
    console.log(
      `✅ [DRY-RUN] Validation passed! ${passages.length} passage(s) (${totalSentences} sentences, ${withAudioCount} with native audio) across ${targetFiles.length} file(s).`,
    );
    console.log(
      `   Levels: N5=${byLevel.N5}, N4=${byLevel.N4}, N3=${byLevel.N3}, N2=${byLevel.N2} | Format: dialogue=${byFormat.dialogue}, article=${byFormat.article}`,
    );
    console.log(
      `   Plan: create=${toCreateCount}, update=${toUpdateCount} (starter passages & user progress untouched).`,
    );
    return;
  }

  const dictLookup: DictLookup =
    !skipTokenize && nlpAvailable
      ? await buildDictLookup()
      : { byLemma: new Map(), byReading: new Map() };

  let created = 0;
  let updated = 0;
  let tokenizedFresh = 0;
  let tokenizedReused = 0;
  let tokenizedFallback = 0;

  for (let i = 0; i < passages.length; i += 1) {
    const p = passages[i];
    const existing = existingById.get(p.deterministicId) ?? null;

    let enrichedSentences: EnrichedSentence[];
    let flattenedTokens: AnalyzedToken[];
    let wordCount: number;

    const reusable =
      !forceTokenize && !skipTokenize
        ? canReuseExistingTokens(existing, p)
        : null;

    if (reusable) {
      enrichedSentences = reusable;
      flattenedTokens = enrichedSentences.flatMap((s) => s.tokens);
      wordCount = countNonPunctuationTokens(flattenedTokens);
      tokenizedReused += 1;
    } else if (!skipTokenize && nlpAvailable) {
      try {
        enrichedSentences = await tokenizePassageSentences(p, dictLookup);
        flattenedTokens = enrichedSentences.flatMap((s) => s.tokens);
        wordCount =
          countNonPunctuationTokens(flattenedTokens) ||
          estimateFallbackWordCount(p.rawContent);
        tokenizedFresh += 1;
      } catch (err) {
        console.warn(
          `  ⚠️  NLP tokenize failed for "${p.slug}", using fallback: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
        enrichedSentences = p.sentences.map((s) => ({ ...s, tokens: [] }));
        flattenedTokens = [];
        wordCount = estimateFallbackWordCount(p.rawContent);
        tokenizedFallback += 1;
      }
    } else {
      enrichedSentences = p.sentences.map((s) => ({ ...s, tokens: [] }));
      flattenedTokens = [];
      wordCount = estimateFallbackWordCount(p.rawContent);
      tokenizedFallback += 1;
    }

    await prisma.readingArticle.upsert({
      where: { id: p.deterministicId },
      update: {
        title: p.title,
        titleVi: p.titleVi,
        jlptLevel: p.jlptLevel,
        topic: p.topic,
        contentFormat: p.contentFormat,
        rawContent: p.rawContent,
        tokensJson: flattenedTokens as unknown as Prisma.InputJsonValue,
        sentencesJson: enrichedSentences as unknown as Prisma.InputJsonValue,
        audioUrl: p.audioUrl,
        wordCount,
        isPublished: p.isPublished,
      },
      create: {
        id: p.deterministicId,
        title: p.title,
        titleVi: p.titleVi,
        jlptLevel: p.jlptLevel,
        topic: p.topic,
        contentFormat: p.contentFormat,
        rawContent: p.rawContent,
        tokensJson: flattenedTokens as unknown as Prisma.InputJsonValue,
        sentencesJson: enrichedSentences as unknown as Prisma.InputJsonValue,
        audioUrl: p.audioUrl,
        wordCount,
        isPublished: p.isPublished,
      },
    });

    if (existing) {
      updated += 1;
    } else {
      created += 1;
    }

    if ((i + 1) % 20 === 0 || i + 1 === passages.length) {
      console.log(
        `  … processed ${i + 1}/${passages.length} (created=${created}, updated=${updated}, tokenized=${tokenizedFresh}, reused=${tokenizedReused})`,
      );
    }
  }

  const totalDbArticles = await prisma.readingArticle.count({
    where: { isPublished: true },
  });

  console.log(
    `🎉 [import-readings] Done! created=${created}, updated=${updated} | Levels: N5=${byLevel.N5}, N4=${byLevel.N4}, N3=${byLevel.N3}, N2=${byLevel.N2} | nativeAudio=${withAudioCount} | tokenized=${tokenizedFresh}, reused=${tokenizedReused}, untokenized=${tokenizedFallback} | Total published reading_articles in DB: ${totalDbArticles}`,
  );
}

main()
  .catch((err) => {
    console.error(
      `❌ [import-readings] Failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
