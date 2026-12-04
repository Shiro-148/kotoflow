import { Prisma, PrismaClient } from '@prisma/client';
import * as fs from 'node:fs';
import * as path from 'node:path';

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
  meaning_vi: string | null;
  speaker: string | null;
  start_ms: number | null;
  end_ms: number | null;
  tokens: AnalyzedToken[];
}

interface FastApiAnalyzeResponse {
  target_level?: string;
  sentences?: Array<{
    index?: number;
    text?: string;
    speaker?: string | null;
    tokens?: Array<{
      surface?: string;
      lemma?: string;
      reading?: string;
      pos?: string;
      jlpt_level?: string | null;
      ruby_segments?: Array<{ text?: string; furigana?: string | null }>;
    }>;
  }>;
  word_count?: number;
}

interface FastApiTtsResponse {
  audio_bytes_base64: string;
  total_duration_ms: number;
  timestamps: Array<{
    index: number;
    start_ms: number;
    end_ms: number;
  }>;
}

const VALID_JLPT = new Set(['N5', 'N4', 'N3', 'N2', 'N1']);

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

const AI_NLP_URL = (process.env.AI_NLP_URL || 'http://localhost:8000').replace(
  /\/+$/,
  '',
);
const INTERNAL_API_KEY =
  process.env.INTERNAL_API_KEY || 'dev-internal-shared-secret';
const MEDIA_READING_DIR = path.join(repoRoot, 'data', 'media', 'reading');

const prisma = new PrismaClient();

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
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    throw new Error(
      `NLP analyze failed (${res.status}): ${await res.text().catch(() => '')}`,
    );
  }
  return (await res.json()) as FastApiAnalyzeResponse;
}

async function callTtsSynthesizeArticle(
  sentences: string[],
  voice = 'ja-JP-NanamiNeural',
  gapMs = 350,
): Promise<FastApiTtsResponse> {
  const res = await fetch(`${AI_NLP_URL}/internal/tts/synthesize-article`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Internal-API-Key': INTERNAL_API_KEY,
    },
    body: JSON.stringify({
      sentences,
      voice,
      gap_ms: gapMs,
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    throw new Error(
      `TTS synthesize-article failed (${res.status}): ${await res
        .text()
        .catch(() => '')}`,
    );
  }
  return (await res.json()) as FastApiTtsResponse;
}

async function buildDictLookup() {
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

function enrichTokens(
  rawTokens: NonNullable<
    NonNullable<FastApiAnalyzeResponse['sentences']>[number]['tokens']
  >,
  dict: {
    byLemma: Map<string, { id: string; jlptLevel: string | null }>;
    byReading: Map<string, { id: string; jlptLevel: string | null }>;
  },
): AnalyzedToken[] {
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
    const jlpt_level = rawJlpt && VALID_JLPT.has(rawJlpt) ? rawJlpt : null;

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

async function main() {
  console.log(`🔎 Checking FastAPI NLP/TTS service at ${AI_NLP_URL}...`);
  const healthRes = await fetch(`${AI_NLP_URL}/health`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!healthRes.ok) {
    throw new Error(`FastAPI /health failed with HTTP ${healthRes.status}`);
  }
  const health = await healthRes.json();
  console.log('✅ FastAPI health:', JSON.stringify(health));

  fs.mkdirSync(MEDIA_READING_DIR, { recursive: true });
  const dict = await buildDictLookup();

  const articles = await prisma.readingArticle.findMany({
    where: { isPublished: true },
    orderBy: [{ createdAt: 'asc' }],
  });

  if (articles.length === 0) {
    console.log('⚠️  No published reading_articles found. Run pnpm db:seed first.');
    return;
  }

  console.log(`📚 Enriching ${articles.length} reading articles...`);

  for (const article of articles) {
    const rawSentences = Array.isArray(article.sentencesJson)
      ? (article.sentencesJson as Array<Record<string, unknown>>)
      : [];

    const baseSentences =
      rawSentences.length > 0
        ? rawSentences.map((s, idx) => ({
            index: idx,
            text: String(s.text ?? ''),
            meaning_vi:
              typeof s.meaning_vi === 'string' ? s.meaning_vi : null,
            speaker: typeof s.speaker === 'string' ? s.speaker : null,
            start_ms: typeof s.start_ms === 'number' ? s.start_ms : null,
            end_ms: typeof s.end_ms === 'number' ? s.end_ms : null,
          }))
        : article.rawContent
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
            .map((text, idx) => ({
              index: idx,
              text,
              meaning_vi: null,
              speaker: null,
              start_ms: null,
              end_ms: null,
            }));

    // 1. Analyze each sentence via SudachiPy so token arrays stay 1-to-1 with meaning_vi & timestamps
    const enrichedSentences: EnrichedSentence[] = [];
    for (let idx = 0; idx < baseSentences.length; idx += 1) {
      const base = baseSentences[idx];
      const nlpRes = await callNlpAnalyze(base.text, article.jlptLevel);
      const rawTokens = (nlpRes.sentences ?? []).flatMap(
        (s) => s.tokens ?? [],
      );
      const tokens = enrichTokens(rawTokens, dict);
      enrichedSentences.push({
        index: idx,
        text: base.text,
        meaning_vi: base.meaning_vi,
        speaker: base.speaker ?? nlpRes.sentences?.[0]?.speaker ?? null,
        start_ms: base.start_ms,
        end_ms: base.end_ms,
        tokens,
      });
    }

    // 2. Synthesize real Edge-TTS MP3 audio + exact sentence timestamps
    const sentenceTexts = enrichedSentences.map((s) => s.text);
    const ttsRes = await callTtsSynthesizeArticle(
      sentenceTexts,
      'ja-JP-NanamiNeural',
      350,
    );

    const mp3Buffer = Buffer.from(ttsRes.audio_bytes_base64, 'base64');
    if (mp3Buffer.length === 0) {
      throw new Error(`Empty MP3 returned for article ${article.id}`);
    }

    const mp3Filename = `${article.id}.mp3`;
    const mp3DiskPath = path.join(MEDIA_READING_DIR, mp3Filename);
    fs.writeFileSync(mp3DiskPath, mp3Buffer);

    for (const ts of ttsRes.timestamps) {
      if (enrichedSentences[ts.index]) {
        enrichedSentences[ts.index].start_ms = ts.start_ms;
        enrichedSentences[ts.index].end_ms = ts.end_ms;
      }
    }

    const flattenedTokens = enrichedSentences.flatMap((s) => s.tokens);
    const wordCount = flattenedTokens.filter(
      (t) => t.pos !== 'punctuation' && t.surface.trim().length > 0,
    ).length;
    const audioUrl = `/media/reading/${mp3Filename}`;

    await prisma.readingArticle.update({
      where: { id: article.id },
      data: {
        tokensJson: flattenedTokens as unknown as Prisma.InputJsonValue,
        sentencesJson: enrichedSentences as unknown as Prisma.InputJsonValue,
        audioUrl,
        wordCount,
      },
    });

    const taggedCount = flattenedTokens.filter((t) => t.dict_entry_id).length;
    console.log(
      `  ✔ [${article.jlptLevel}/${article.contentFormat}] ${article.title} -> ${enrichedSentences.length} sentences, ${wordCount} words (${taggedCount} dict-linked), ${(
        mp3Buffer.length / 1024
      ).toFixed(1)} KB, ${ttsRes.total_duration_ms} ms -> ${audioUrl}`,
    );
  }

  console.log('🎉 All reading articles enriched with SudachiPy tokens + Edge-TTS audio!');
}

main()
  .catch((err) => {
    console.error('❌ Enrichment failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
