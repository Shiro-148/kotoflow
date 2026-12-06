import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { getInternalApiKey } from '../auth/auth-secrets';
import { ApiException } from '../common/http-exception.filter';
import { PrismaService } from '../prisma/prisma.service';
import {
  DictEntryDto,
  DictSearchResponseDto,
  DictionaryStatsDto,
  EnrichComponentMatchDto,
  EnrichTermResponseDto,
  KanjiDetailDto,
  KanjiSummaryDto,
} from './dto/dictionary.dto';

interface RawDictRow {
  id: string;
  jmdict_seq: number | null;
  lemma: string;
  reading: string;
  romaji: string;
  kanji_forms: string[];
  kana_forms: string[];
  part_of_speech: string[];
  meanings_vi: unknown;
  meanings_en: unknown;
  jlpt_level: string | null;
  frequency_rank: number | null;
}

interface RawKanjiSummaryRow {
  character: string;
  han_viet: string | null;
  meaning_vi: string;
  meaning_en: string | null;
  onyomi: string[];
  kunyomi: string[];
  stroke_count: number;
  radicals: string[];
  jlpt_level: string | null;
  grade: number | null;
  svg_path_key: string;
  stroke_paths_count: number;
}

interface RawDictStatsRow {
  dict_count: number;
  kanji_count: number;
  with_vi_count: number;
  with_stroke_paths_count: number;
  with_han_viet_count: number;
}

export type DictEntryView = DictEntryDto;

const KANJI_REGEX = /[\u4e00-\u9faf\u3400-\u4dbf]/g;
const HAS_JAPANESE_REGEX = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9faf]/;
const HAS_NON_ASCII_REGEX = /[^\x00-\x7f]/;
const PURE_ASCII_REGEX = /^[\x00-\x7F]+$/;
const STATS_CACHE_TTL_MS = 5 * 60 * 1000;
const VALID_LEVELS = new Set(['N5', 'N4', 'N3', 'N2', 'N1']);
const WRAPPER_BRACKETS_RE = /[【】「」『』（）()［］\[\]]/g;
const EDGE_PUNCT_RE = /^[、。,.!?！？・\s　]+|[、。,.!?！？・\s　]+$/g;
const ENRICH_TIMEOUT_MS = 3000;
const IGNORED_COMPONENT_POS = new Set([
  'punctuation',
  '補助記号',
  '記号',
  '空白',
  '助詞',
  '助動詞',
  'particle',
  'auxiliary',
]);

interface NlpEnrichToken {
  surface?: string;
  lemma?: string;
  reading?: string;
  pos?: string;
}

interface NlpEnrichResponse {
  surface?: string;
  lemma?: string;
  reading?: string;
  surface_reading?: string;
  pos?: string;
  ruby_segments?: Array<{ text?: string; furigana?: string | null }>;
  tokens?: NlpEnrichToken[];
}

export function normalizeJapaneseTerm(raw: string): string {
  return (raw ?? '')
    .trim()
    .replace(WRAPPER_BRACKETS_RE, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(EDGE_PUNCT_RE, '')
    .trim()
    .slice(0, 200);
}

/**
 * Escape LIKE wildcards using PostgreSQL's default backslash escape so
 * `pg_trgm` GIN indexes remain eligible for `LIKE` / `ILIKE` predicates.
 */
function escapeLikeDefault(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&');
}

function hasNonEmptyMeanings(raw: unknown): boolean {
  if (!Array.isArray(raw)) return false;
  return raw.some((item) => typeof item === 'string' && item.trim().length > 0);
}

function parseStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === 'string' ? item.trim() : String(item).trim()))
    .filter((item) => item.length > 0);
}

@Injectable()
export class DictionaryService {
  private readonly logger = new Logger(DictionaryService.name);
  private statsCache: { value: DictionaryStatsDto; expiresAtMs: number } | null =
    null;
  private statsInFlight: Promise<DictionaryStatsDto> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  private getAiNlpUrl(): string {
    return (process.env.AI_NLP_URL || 'http://127.0.0.1:8000').replace(
      /\/+$/,
      '',
    );
  }

  async getStats(): Promise<DictionaryStatsDto> {
    const now = Date.now();
    if (this.statsCache && now < this.statsCache.expiresAtMs) {
      return this.statsCache.value;
    }

    if (this.statsInFlight) {
      return this.statsInFlight;
    }

    const fetchPromise = this.prisma
      .$queryRaw<RawDictStatsRow[]>`
        SELECT
          (SELECT COUNT(*)::int FROM dict_entries) AS dict_count,
          (SELECT COUNT(*)::int FROM kanji_entries) AS kanji_count,
          (
            SELECT COUNT(*)::int
            FROM dict_entries
            WHERE jsonb_typeof(meanings_vi) = 'array'
              AND jsonb_array_length(meanings_vi) > 0
              AND length(trim(meanings_vi->>0)) > 0
          ) AS with_vi_count,
          (
            SELECT COUNT(*)::int
            FROM kanji_entries
            WHERE jsonb_typeof(stroke_paths_json) = 'array'
              AND jsonb_array_length(stroke_paths_json) > 0
          ) AS with_stroke_paths_count,
          (
            SELECT COUNT(*)::int
            FROM kanji_entries
            WHERE han_viet IS NOT NULL
              AND length(trim(han_viet)) > 0
          ) AS with_han_viet_count
      `
      .then((rows) => {
        const row = rows[0];
        const result: DictionaryStatsDto = {
          dictCount: Number(row?.dict_count ?? 0),
          kanjiCount: Number(row?.kanji_count ?? 0),
          withViCount: Number(row?.with_vi_count ?? 0),
          withStrokePathsCount: Number(row?.with_stroke_paths_count ?? 0),
          withHanVietCount: Number(row?.with_han_viet_count ?? 0),
        };
        this.statsCache = {
          value: result,
          expiresAtMs: Date.now() + STATS_CACHE_TTL_MS,
        };
        return result;
      })
      .finally(() => {
        this.statsInFlight = null;
      });

    this.statsInFlight = fetchPromise;
    return fetchPromise;
  }

  async search(params: {
    q?: string;
    level?: string;
    limit?: number;
  }): Promise<DictSearchResponseDto> {
    const q = (params.q ?? '').trim().slice(0, 120);
    const rawLevel = (params.level ?? '').trim().toUpperCase();
    const level = VALID_LEVELS.has(rawLevel) ? rawLevel : null;
    const limit = Math.min(Math.max(Number(params.limit) || 20, 1), 50);

    const levelClause = level
      ? Prisma.sql`AND jlpt_level = ${level}`
      : Prisma.empty;

    if (!q) {
      const rows = await this.prisma.$queryRaw<RawDictRow[]>`
        SELECT
          id,
          jmdict_seq,
          lemma,
          reading,
          romaji,
          kanji_forms,
          kana_forms,
          part_of_speech,
          meanings_vi,
          meanings_en,
          jlpt_level,
          frequency_rank
        FROM dict_entries
        WHERE 1 = 1
          ${levelClause}
        ORDER BY
          CASE
            WHEN jsonb_typeof(meanings_vi) = 'array'
              AND jsonb_array_length(meanings_vi) > 0
              AND length(trim(meanings_vi->>0)) > 0
            THEN 0
            ELSE 1
          END ASC,
          frequency_rank ASC NULLS LAST,
          lemma ASC
        LIMIT ${limit}
      `;

      const items = rows.map((r) => this.mapRawEntry(r));
      return { items, kanji: [], total: items.length, limit };
    }

    if (PURE_ASCII_REGEX.test(q) && q.length < 2) {
      return { items: [], kanji: [], total: 0, limit };
    }

    const [rows, kanji] = await Promise.all([
      this.searchDictEntries(q, level, limit),
      this.searchMatchingKanji(q, level, 6),
    ]);

    const items = rows.map((r) => this.mapRawEntry(r));
    return { items, kanji, total: items.length, limit };
  }

  private async searchDictEntries(
    q: string,
    level: string | null,
    limit: number,
  ): Promise<RawDictRow[]> {
    const escaped = escapeLikeDefault(q);
    const prefixPattern = `${escaped}%`;
    const likePattern = `%${escaped}%`;
    const levelClause = level
      ? Prisma.sql`AND jlpt_level = ${level}`
      : Prisma.empty;

    if (HAS_JAPANESE_REGEX.test(q)) {
      const useTrgmOp = q.length >= 2;
      const trgmClause = useTrgmOp
        ? Prisma.sql`OR lemma % ${q} OR reading % ${q}`
        : Prisma.empty;

      return this.prisma.$queryRaw<RawDictRow[]>`
        SELECT
          id,
          jmdict_seq,
          lemma,
          reading,
          romaji,
          kanji_forms,
          kana_forms,
          part_of_speech,
          meanings_vi,
          meanings_en,
          jlpt_level,
          frequency_rank
        FROM dict_entries
        WHERE (
          lemma = ${q}
          OR reading = ${q}
          OR kanji_forms @> ARRAY[${q}]::text[]
          OR kana_forms @> ARRAY[${q}]::text[]
          OR lemma ILIKE ${likePattern}
          OR reading ILIKE ${likePattern}
          ${trgmClause}
        )
        ${levelClause}
        ORDER BY
          CASE
            WHEN lemma = ${q} OR reading = ${q} THEN 0
            WHEN kanji_forms @> ARRAY[${q}]::text[] OR kana_forms @> ARRAY[${q}]::text[] THEN 1
            WHEN lemma LIKE ${prefixPattern} OR reading LIKE ${prefixPattern} THEN 2
            ELSE 3
          END ASC,
          CASE
            WHEN jsonb_typeof(meanings_vi) = 'array'
              AND jsonb_array_length(meanings_vi) > 0
              AND length(trim(meanings_vi->>0)) > 0
            THEN 0
            ELSE 1
          END ASC,
          CASE
            WHEN lemma = ${q}
              OR reading = ${q}
              OR kanji_forms @> ARRAY[${q}]::text[]
              OR kana_forms @> ARRAY[${q}]::text[]
              OR lemma LIKE ${prefixPattern}
              OR reading LIKE ${prefixPattern}
            THEN 0.0
            ELSE -GREATEST(similarity(lemma, ${q}), similarity(reading, ${q}))
          END ASC,
          frequency_rank ASC NULLS LAST,
          length(lemma) ASC,
          lemma ASC
        LIMIT ${limit}
      `;
    }

    const qLower = q.toLowerCase();
    const isVietnameseDiacritic = HAS_NON_ASCII_REGEX.test(q);

    if (isVietnameseDiacritic) {
      return this.prisma.$queryRaw<RawDictRow[]>`
        SELECT
          id,
          jmdict_seq,
          lemma,
          reading,
          romaji,
          kanji_forms,
          kana_forms,
          part_of_speech,
          meanings_vi,
          meanings_en,
          jlpt_level,
          frequency_rank
        FROM dict_entries
        WHERE meanings_vi::text ILIKE ${likePattern}
          ${levelClause}
        ORDER BY
          CASE
            WHEN EXISTS (
              SELECT 1
              FROM jsonb_array_elements_text(meanings_vi) AS mv
              WHERE lower(mv) = ${qLower}
            ) THEN 0
            WHEN EXISTS (
              SELECT 1
              FROM jsonb_array_elements_text(meanings_vi) AS mv
              WHERE mv ILIKE ${prefixPattern}
            ) THEN 1
            ELSE 2
          END ASC,
          frequency_rank ASC NULLS LAST,
          length(lemma) ASC,
          lemma ASC
        LIMIT ${limit}
      `;
    }

    const useRomajiTrgm = qLower.length >= 3;
    const romajiTrgmClause = useRomajiTrgm
      ? Prisma.sql`OR romaji % ${qLower}`
      : Prisma.empty;

    return this.prisma.$queryRaw<RawDictRow[]>`
      SELECT
        id,
        jmdict_seq,
        lemma,
        reading,
        romaji,
        kanji_forms,
        kana_forms,
        part_of_speech,
        meanings_vi,
        meanings_en,
        jlpt_level,
        frequency_rank
      FROM dict_entries
      WHERE (
        lower(romaji) = ${qLower}
        OR romaji ILIKE ${likePattern}
        ${romajiTrgmClause}
        OR meanings_vi::text ILIKE ${likePattern}
        OR meanings_en::text ILIKE ${likePattern}
      )
      ${levelClause}
      ORDER BY
        CASE
          WHEN lower(romaji) = ${qLower} THEN 0
          WHEN romaji ILIKE ${prefixPattern} THEN 1
          WHEN EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(meanings_vi) AS mv
            WHERE lower(mv) = ${qLower}
          ) THEN 2
          WHEN EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(meanings_en) AS me
            WHERE lower(me) = ${qLower}
          ) THEN 3
          WHEN meanings_vi::text ILIKE ${likePattern} THEN 4
          WHEN meanings_en::text ILIKE ${likePattern} THEN 5
          ELSE 6
        END ASC,
        CASE
          WHEN jsonb_typeof(meanings_vi) = 'array'
            AND jsonb_array_length(meanings_vi) > 0
            AND length(trim(meanings_vi->>0)) > 0
          THEN 0
          ELSE 1
        END ASC,
        CASE
          WHEN lower(romaji) = ${qLower} OR romaji ILIKE ${prefixPattern} THEN 0.0
          ELSE -similarity(romaji, ${qLower})
        END ASC,
        frequency_rank ASC NULLS LAST,
        length(lemma) ASC,
        lemma ASC
      LIMIT ${limit}
    `;
  }

  private async searchMatchingKanji(
    q: string,
    level: string | null,
    maxItems: number,
  ): Promise<KanjiSummaryDto[]> {
    const results: KanjiSummaryDto[] = [];
    const seen = new Set<string>();

    // 1. Direct Kanji characters present in query `q` (in exact order of appearance)
    const directChars = this.extractKanjiChars(q).slice(0, maxItems);
    if (directChars.length > 0) {
      const directEntries = await this.loadKanjiEntries(directChars);
      for (const entry of directEntries) {
        if (!seen.has(entry.character)) {
          seen.add(entry.character);
          results.push(entry);
        }
      }
    }

    const remaining = maxItems - results.length;
    if (remaining <= 0) {
      return results;
    }

    // If `q` already contained Kanji characters, only return those direct Kanji
    if (directChars.length > 0) {
      return results;
    }

    const escaped = escapeLikeDefault(q);
    const prefixPattern = `${escaped}%`;
    const likePattern = `%${escaped}%`;
    const levelClause = level
      ? Prisma.sql`AND jlpt_level = ${level}`
      : Prisma.empty;

    let extraRows: RawKanjiSummaryRow[] = [];

    if (HAS_JAPANESE_REGEX.test(q)) {
      // Pure Kana search -> match onyomi / kunyomi readings
      extraRows = await this.prisma.$queryRaw<RawKanjiSummaryRow[]>`
        SELECT
          "character",
          han_viet,
          meaning_vi,
          meaning_en,
          onyomi,
          kunyomi,
          stroke_count,
          radicals,
          jlpt_level,
          grade,
          svg_path_key,
          CASE
            WHEN jsonb_typeof(stroke_paths_json) = 'array'
            THEN jsonb_array_length(stroke_paths_json)
            ELSE 0
          END::int AS stroke_paths_count
        FROM kanji_entries
        WHERE (
          onyomi @> ARRAY[${q}]::text[]
          OR kunyomi @> ARRAY[${q}]::text[]
          OR replace(array_to_string(kunyomi, ' '), '.', '') ILIKE ${likePattern}
          OR array_to_string(onyomi, ' ') ILIKE ${likePattern}
        )
        ${levelClause}
        ORDER BY
          CASE
            WHEN onyomi @> ARRAY[${q}]::text[] OR kunyomi @> ARRAY[${q}]::text[] THEN 0
            ELSE 1
          END ASC,
          CASE WHEN length(trim(meaning_vi)) > 0 THEN 0 ELSE 1 END ASC,
          grade ASC NULLS LAST,
          stroke_count ASC,
          "character" ASC
        LIMIT ${remaining}
      `;
    } else {
      // Latin / Vietnamese / English search -> match hanViet, meaningVi, meaningEn
      const qUpper = q.toUpperCase();
      const qLower = q.toLowerCase();
      const upperPrefix = `${escapeLikeDefault(qUpper)}%`;

      extraRows = await this.prisma.$queryRaw<RawKanjiSummaryRow[]>`
        SELECT
          "character",
          han_viet,
          meaning_vi,
          meaning_en,
          onyomi,
          kunyomi,
          stroke_count,
          radicals,
          jlpt_level,
          grade,
          svg_path_key,
          CASE
            WHEN jsonb_typeof(stroke_paths_json) = 'array'
            THEN jsonb_array_length(stroke_paths_json)
            ELSE 0
          END::int AS stroke_paths_count
        FROM kanji_entries
        WHERE (
          han_viet ILIKE ${likePattern}
          OR meaning_vi ILIKE ${likePattern}
          OR meaning_en ILIKE ${likePattern}
        )
        ${levelClause}
        ORDER BY
          CASE
            WHEN upper(coalesce(han_viet, '')) = ${qUpper} THEN 0
            WHEN upper(coalesce(han_viet, '')) LIKE ${upperPrefix} THEN 1
            WHEN han_viet ILIKE ${likePattern} THEN 2
            WHEN lower(meaning_vi) = ${qLower} THEN 3
            WHEN meaning_vi ILIKE ${likePattern} THEN 4
            WHEN lower(coalesce(meaning_en, '')) = ${qLower} THEN 5
            ELSE 6
          END ASC,
          CASE WHEN length(trim(meaning_vi)) > 0 THEN 0 ELSE 1 END ASC,
          grade ASC NULLS LAST,
          stroke_count ASC,
          "character" ASC
        LIMIT ${remaining}
      `;
    }

    for (const row of extraRows) {
      const ch = row.character.trim();
      if (!seen.has(ch)) {
        seen.add(ch);
        results.push(this.mapRawKanjiSummary(row));
      }
    }

    return results;
  }

  async lookup(rawLemma: string) {
    const lemma = (rawLemma ?? '').trim().slice(0, 120);
    if (!lemma) {
      throw new ApiException(
        'VALIDATION_ERROR',
        'Thiếu tham số lemma cần tra cứu',
        HttpStatus.BAD_REQUEST,
      );
    }

    const matches = await this.prisma.dictEntry.findMany({
      where: {
        OR: [
          { lemma },
          { reading: lemma },
          { kanjiForms: { has: lemma } },
          { kanaForms: { has: lemma } },
        ],
      },
      orderBy: [{ frequencyRank: 'asc' }, { lemma: 'asc' }],
      take: 20,
    });

    if (matches.length === 0) {
      const searchRes = await this.search({ q: lemma, limit: 5 });
      const entry = searchRes.items[0] ?? null;
      const kanjiChars = this.extractKanjiChars(
        entry ? `${lemma}${entry.lemma}` : lemma,
      );
      const componentKanji = await this.loadKanjiEntries(kanjiChars);

      return {
        lemma,
        entry,
        matches: searchRes.items,
        componentKanji,
      };
    }

    const sorted = this.sortExactDictRows(matches, lemma, lemma).slice(0, 5);
    const mapped = sorted.map((m) => this.mapPrismaEntry(m));
    const entry = mapped[0] ?? null;
    const kanjiChars = this.extractKanjiChars(
      entry ? `${lemma}${entry.lemma}` : lemma,
    );
    const componentKanji = await this.loadKanjiEntries(kanjiChars);

    return {
      lemma,
      entry,
      matches: mapped,
      componentKanji,
    };
  }

  async enrichTerm(rawText: string): Promise<EnrichTermResponseDto> {
    const cleaned = normalizeJapaneseTerm(rawText);
    if (!cleaned) {
      return {
        surface: '',
        lemma: '',
        reading: '',
        surfaceReading: '',
        pos: null,
        jlptLevel: null,
        dictFound: false,
        dictEntryId: null,
        meaningsVi: [],
        meaningsEn: [],
        componentMatches: [],
        componentKanji: [],
        enrichmentSource: 'fallback',
      };
    }

    const nlpData = await this.callAiNlpEnrichTerm(cleaned);
    const nlpUsed = Boolean(nlpData);

    const surface = (nlpData?.surface?.trim() || cleaned).slice(0, 200);
    const lemma = (nlpData?.lemma?.trim() || surface).slice(0, 200);
    const nlpReading = (nlpData?.reading?.trim() || '').slice(0, 255);
    const nlpSurfaceReading = (
      nlpData?.surface_reading?.trim() ||
      nlpReading ||
      ''
    ).slice(0, 255);
    const nlpPos = nlpData?.pos?.trim() ? nlpData.pos.trim().slice(0, 30) : null;
    const nlpTokens = Array.isArray(nlpData?.tokens) ? nlpData.tokens : [];

    const exactCandidates = Array.from(
      new Set([lemma, surface, cleaned].filter((v) => v.length > 0)),
    );

    const exactDictRows = await this.prisma.dictEntry.findMany({
      where: {
        OR: [
          { lemma: { in: exactCandidates } },
          { reading: { in: exactCandidates } },
          ...exactCandidates.map((c) => ({ kanjiForms: { has: c } })),
          ...exactCandidates.map((c) => ({ kanaForms: { has: c } })),
        ],
      },
      orderBy: [{ frequencyRank: 'asc' }, { lemma: 'asc' }],
      take: 25,
    });

    const bestDictRow = this.pickBestExactDictEntry(
      exactDictRows,
      lemma,
      surface,
    );
    const exactDict = bestDictRow ? this.mapPrismaEntry(bestDictRow) : null;

    let exactVocab: {
      dictEntryId: string | null;
      word: string;
      reading: string;
      meaningVi: string;
      partOfSpeech: string;
      jlptLevel: string;
    } | null = null;

    // Also consult vocab_items when no exact dict_entries row was found OR when
    // the exact dict_entries hit has no Vietnamese meanings yet (JMdict EN-only)
    if (!exactDict || exactDict.meaningsVi.length === 0) {
      const vocabRows = await this.prisma.vocabItem.findMany({
        where: {
          OR: [
            { word: { in: exactCandidates } },
            { reading: { in: exactCandidates } },
          ],
        },
        select: {
          dictEntryId: true,
          word: true,
          reading: true,
          meaningVi: true,
          partOfSpeech: true,
          jlptLevel: true,
        },
        take: 6,
      });

      exactVocab =
        vocabRows.find((v) => v.word === lemma) ??
        vocabRows.find((v) => v.word === surface) ??
        vocabRows.find((v) => v.reading === lemma) ??
        vocabRows[0] ??
        null;
    }

    // Exact lookup of component tokens for compound hints
    const componentCandidates: string[] = [];
    const seenComp = new Set<string>(exactCandidates);
    for (const token of nlpTokens) {
      const tokenPos = (token.pos ?? '').trim();
      if (IGNORED_COMPONENT_POS.has(tokenPos)) continue;
      for (const rawCandidate of [token.lemma, token.surface]) {
        const candidate = (rawCandidate ?? '').trim();
        if (!candidate || seenComp.has(candidate)) continue;
        // Skip single pure Hiragana character noise
        if (candidate.length === 1 && /^[\u3040-\u309f]$/.test(candidate)) {
          continue;
        }
        seenComp.add(candidate);
        componentCandidates.push(candidate);
      }
    }

    const kanjiChars = this.extractKanjiChars(`${lemma}${surface}`);
    const [componentDictRows, componentKanji] = await Promise.all([
      componentCandidates.length > 0
        ? this.prisma.dictEntry.findMany({
            where: {
              lemma: { in: componentCandidates.slice(0, 12) },
            },
            orderBy: [{ frequencyRank: 'asc' }, { lemma: 'asc' }],
            take: 30,
          })
        : Promise.resolve([]),
      this.loadKanjiEntries(kanjiChars),
    ]);

    const sortedComponentRows = [...componentDictRows].sort((a, b) => {
      const viDiff =
        (hasNonEmptyMeanings(a.meaningsVi) ? 0 : 1) -
        (hasNonEmptyMeanings(b.meaningsVi) ? 0 : 1);
      if (viDiff !== 0) return viDiff;
      const enDiff =
        (hasNonEmptyMeanings(a.meaningsEn) ? 0 : 1) -
        (hasNonEmptyMeanings(b.meaningsEn) ? 0 : 1);
      if (enDiff !== 0) return enDiff;
      const freqA = a.frequencyRank ?? Number.MAX_SAFE_INTEGER;
      const freqB = b.frequencyRank ?? Number.MAX_SAFE_INTEGER;
      return freqA - freqB;
    });

    const compByLemma = new Map<string, EnrichComponentMatchDto>();
    for (const row of sortedComponentRows) {
      if (!compByLemma.has(row.lemma)) {
        const mapped = this.mapPrismaEntry(row);
        compByLemma.set(row.lemma, {
          id: mapped.id,
          lemma: mapped.lemma,
          reading: mapped.reading,
          meaningsVi: mapped.meaningsVi,
          meaningsEn: mapped.meaningsEn,
          jlptLevel: mapped.jlptLevel,
        });
      }
    }
    const componentMatches: EnrichComponentMatchDto[] = [];
    for (const cand of componentCandidates) {
      const hit = compByLemma.get(cand);
      if (hit) {
        componentMatches.push(hit);
        if (componentMatches.length >= 8) break;
      }
    }

    const dictFound = Boolean(exactDict || exactVocab);
    const dictEntryId = exactDict?.id ?? exactVocab?.dictEntryId ?? null;
    const meaningsVi =
      exactDict && exactDict.meaningsVi.length > 0
        ? exactDict.meaningsVi
        : exactVocab?.meaningVi?.trim()
          ? [exactVocab.meaningVi.trim()]
          : [];
    const meaningsEn = exactDict ? exactDict.meaningsEn : [];
    const finalReading =
      nlpReading || exactDict?.reading || exactVocab?.reading || '';
    const finalSurfaceReading = nlpSurfaceReading || finalReading;
    const finalPos =
      nlpPos ||
      exactDict?.partOfSpeech?.[0] ||
      exactVocab?.partOfSpeech ||
      null;
    const finalJlptLevel =
      exactDict?.jlptLevel ?? exactVocab?.jlptLevel ?? null;

    let enrichmentSource: EnrichTermResponseDto['enrichmentSource'] = 'fallback';
    if (exactDict) {
      enrichmentSource = nlpUsed ? 'nlp+dict' : 'dict';
    } else if (exactVocab) {
      enrichmentSource = nlpUsed ? 'nlp+vocab' : 'vocab';
    } else if (nlpUsed) {
      enrichmentSource = 'nlp';
    }

    return {
      surface,
      lemma,
      reading: finalReading,
      surfaceReading: finalSurfaceReading,
      pos: finalPos ? finalPos.slice(0, 30) : null,
      jlptLevel: finalJlptLevel,
      dictFound,
      dictEntryId,
      meaningsVi,
      meaningsEn,
      componentMatches,
      componentKanji,
      enrichmentSource,
    };
  }

  private async callAiNlpEnrichTerm(
    text: string,
  ): Promise<NlpEnrichResponse | null> {
    const url = `${this.getAiNlpUrl()}/internal/nlp/enrich-term`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-api-key': getInternalApiKey(),
        },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(ENRICH_TIMEOUT_MS),
      });

      if (!response.ok) {
        this.logger.warn(
          `AI-NLP enrich-term returned HTTP ${response.status} for "${text}"`,
        );
        return null;
      }

      const payload = (await response.json()) as NlpEnrichResponse;
      return payload && typeof payload === 'object' ? payload : null;
    } catch (err) {
      this.logger.warn(
        `AI-NLP enrich-term unavailable (${
          err instanceof Error ? err.message : String(err)
        }); falling back to exact DB lookup`,
      );
      return null;
    }
  }

  private sortExactDictRows<
    T extends {
      lemma: string;
      reading: string;
      kanjiForms: string[];
      kanaForms: string[];
      meaningsVi: unknown;
      meaningsEn: unknown;
      frequencyRank: number | null;
    },
  >(rows: T[], lemma: string, surface: string): T[] {
    const scoreRow = (row: T): number => {
      if (row.lemma === lemma) return 0;
      if (row.lemma === surface) return 1;
      if (row.kanjiForms.includes(lemma)) return 2;
      if (row.kanjiForms.includes(surface)) return 3;
      if (row.kanaForms.includes(lemma)) return 4;
      if (row.reading === lemma) return 5;
      if (row.kanaForms.includes(surface)) return 6;
      if (row.reading === surface) return 7;
      return 8;
    };

    return [...rows].sort((a, b) => {
      const diff = scoreRow(a) - scoreRow(b);
      if (diff !== 0) return diff;
      const viDiff =
        (hasNonEmptyMeanings(a.meaningsVi) ? 0 : 1) -
        (hasNonEmptyMeanings(b.meaningsVi) ? 0 : 1);
      if (viDiff !== 0) return viDiff;
      const enDiff =
        (hasNonEmptyMeanings(a.meaningsEn) ? 0 : 1) -
        (hasNonEmptyMeanings(b.meaningsEn) ? 0 : 1);
      if (enDiff !== 0) return enDiff;
      const freqA = a.frequencyRank ?? Number.MAX_SAFE_INTEGER;
      const freqB = b.frequencyRank ?? Number.MAX_SAFE_INTEGER;
      return freqA - freqB;
    });
  }

  private pickBestExactDictEntry<
    T extends {
      lemma: string;
      reading: string;
      kanjiForms: string[];
      kanaForms: string[];
      meaningsVi: unknown;
      meaningsEn: unknown;
      frequencyRank: number | null;
    },
  >(rows: T[], lemma: string, surface: string): T | null {
    if (rows.length === 0) return null;
    return this.sortExactDictRows(rows, lemma, surface)[0];
  }

  async getKanjiDetail(rawChar: string): Promise<KanjiDetailDto> {
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawChar ?? '').trim();
    } catch {
      throw new ApiException(
        'KANJI_NOT_FOUND',
        'Ký tự Kanji không hợp lệ',
        HttpStatus.BAD_REQUEST,
      );
    }
    const character = Array.from(decoded)[0];

    if (!character) {
      throw new ApiException(
        'KANJI_NOT_FOUND',
        'Ký tự Kanji không hợp lệ',
        HttpStatus.BAD_REQUEST,
      );
    }

    const kanji = await this.prisma.kanjiEntry.findUnique({
      where: { character },
    });

    if (!kanji) {
      throw new ApiException(
        'KANJI_NOT_FOUND',
        `Không tìm thấy dữ liệu Kanji "${character}"`,
        HttpStatus.NOT_FOUND,
      );
    }

    const likePattern = `%${escapeLikeDefault(character)}%`;
    const relatedRows = await this.prisma.$queryRaw<RawDictRow[]>`
      SELECT
        id,
        jmdict_seq,
        lemma,
        reading,
        romaji,
        kanji_forms,
        kana_forms,
        part_of_speech,
        meanings_vi,
        meanings_en,
        jlpt_level,
        frequency_rank
      FROM dict_entries
      WHERE lemma LIKE ${likePattern}
      ORDER BY
        CASE
          WHEN jsonb_typeof(meanings_vi) = 'array'
            AND jsonb_array_length(meanings_vi) > 0
            AND length(trim(meanings_vi->>0)) > 0
          THEN 0
          ELSE 1
        END ASC,
        frequency_rank ASC NULLS LAST,
        length(lemma) ASC,
        lemma ASC
      LIMIT 8
    `;

    const strokePaths = parseStringArray(kanji.strokePathsJson);
    const relatedWords = relatedRows.map((r) => this.mapRawEntry(r));

    return {
      character: kanji.character.trim(),
      hanViet: kanji.hanViet,
      meaningVi: kanji.meaningVi,
      meaningEn: kanji.meaningEn,
      onyomi: kanji.onyomi,
      kunyomi: kanji.kunyomi,
      strokeCount: kanji.strokeCount,
      radicals: kanji.radicals,
      radical: kanji.radicals[0] ?? null,
      jlptLevel: kanji.jlptLevel,
      grade: kanji.grade,
      svgPathKey: kanji.svgPathKey,
      svgUrl: this.buildKanjiSvgUrl(kanji.svgPathKey),
      strokePaths,
      strokePathsCount: strokePaths.length,
      hasStrokePaths: strokePaths.length > 0,
      relatedWords,
      exampleWords: relatedWords,
    };
  }

  private buildKanjiSvgUrl(svgPathKey: string | null | undefined): string | null {
    const trimmed = (svgPathKey ?? '').trim();
    if (!trimmed) return null;
    if (
      trimmed.startsWith('http://') ||
      trimmed.startsWith('https://') ||
      trimmed.startsWith('/')
    ) {
      return trimmed;
    }
    return `/media/${trimmed}`;
  }

  private extractKanjiChars(text: string): string[] {
    const found = text.match(KANJI_REGEX);
    if (!found) return [];
    return Array.from(new Set(found));
  }

  private async loadKanjiEntries(chars: string[]): Promise<KanjiSummaryDto[]> {
    if (chars.length === 0) return [];
    const rows = await this.prisma.$queryRaw<RawKanjiSummaryRow[]>`
      SELECT
        "character",
        han_viet,
        meaning_vi,
        meaning_en,
        onyomi,
        kunyomi,
        stroke_count,
        radicals,
        jlpt_level,
        grade,
        svg_path_key,
        CASE
          WHEN jsonb_typeof(stroke_paths_json) = 'array'
          THEN jsonb_array_length(stroke_paths_json)
          ELSE 0
        END::int AS stroke_paths_count
      FROM kanji_entries
      WHERE "character" IN (${Prisma.join(chars)})
    `;

    const map = new Map(rows.map((r) => [r.character.trim(), r]));
    return chars
      .map((ch) => map.get(ch))
      .filter((k): k is NonNullable<typeof k> => Boolean(k))
      .map((k) => this.mapRawKanjiSummary(k));
  }

  private mapRawKanjiSummary(k: RawKanjiSummaryRow): KanjiSummaryDto {
    const strokePathsCount = Number(k.stroke_paths_count ?? 0);
    const radicals = k.radicals ?? [];
    return {
      character: k.character.trim(),
      hanViet: k.han_viet,
      meaningVi: k.meaning_vi ?? '',
      meaningEn: k.meaning_en ?? null,
      onyomi: k.onyomi ?? [],
      kunyomi: k.kunyomi ?? [],
      strokeCount: k.stroke_count,
      radicals,
      radical: radicals[0] ?? null,
      jlptLevel: k.jlpt_level ?? null,
      grade: k.grade ?? null,
      svgPathKey: k.svg_path_key ?? '',
      svgUrl: this.buildKanjiSvgUrl(k.svg_path_key),
      strokePathsCount,
      hasStrokePaths: strokePathsCount > 0,
    };
  }

  private mapRawEntry(r: RawDictRow): DictEntryView {
    return {
      id: r.id,
      jmdictSeq: r.jmdict_seq,
      lemma: r.lemma,
      reading: r.reading,
      romaji: r.romaji,
      kanjiForms: r.kanji_forms ?? [],
      kanaForms: r.kana_forms ?? [],
      partOfSpeech: r.part_of_speech ?? [],
      meaningsVi: parseStringArray(r.meanings_vi),
      meaningsEn: parseStringArray(r.meanings_en),
      jlptLevel: r.jlpt_level,
      frequencyRank: r.frequency_rank,
    };
  }

  private mapPrismaEntry(r: {
    id: string;
    jmdictSeq: number | null;
    lemma: string;
    reading: string;
    romaji: string;
    kanjiForms: string[];
    kanaForms: string[];
    partOfSpeech: string[];
    meaningsVi: unknown;
    meaningsEn: unknown;
    jlptLevel: string | null;
    frequencyRank: number | null;
  }): DictEntryView {
    return {
      id: r.id,
      jmdictSeq: r.jmdictSeq,
      lemma: r.lemma,
      reading: r.reading,
      romaji: r.romaji,
      kanjiForms: r.kanjiForms,
      kanaForms: r.kanaForms,
      partOfSpeech: r.partOfSpeech,
      meaningsVi: parseStringArray(r.meaningsVi),
      meaningsEn: parseStringArray(r.meaningsEn),
      jlptLevel: r.jlptLevel,
      frequencyRank: r.frequencyRank,
    };
  }
}
