import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiException } from '../common/http-exception.filter';
import { PrismaService } from '../prisma/prisma.service';
import {
  EnrichComponentMatchDto,
  EnrichTermResponseDto,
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

export interface DictEntryView {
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

const KANJI_REGEX = /[\u4e00-\u9faf\u3400-\u4dbf]/g;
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

@Injectable()
export class DictionaryService {
  private readonly logger = new Logger(DictionaryService.name);

  constructor(private readonly prisma: PrismaService) {}

  private getAiNlpUrl(): string {
    return (process.env.AI_NLP_URL || 'http://127.0.0.1:8000').replace(
      /\/+$/,
      '',
    );
  }

  private getInternalApiKey(): string {
    return process.env.INTERNAL_API_KEY || 'dev-internal-shared-secret';
  }

  async search(params: { q?: string; level?: string; limit?: number }) {
    const q = (params.q ?? '').trim();
    const rawLevel = (params.level ?? '').trim().toUpperCase();
    const level = VALID_LEVELS.has(rawLevel) ? rawLevel : null;
    const limit = Math.min(Math.max(Number(params.limit) || 20, 1), 50);

    if (!q) {
      const rows = await this.prisma.dictEntry.findMany({
        where: level ? { jlptLevel: level } : undefined,
        orderBy: [{ frequencyRank: 'asc' }, { lemma: 'asc' }],
        take: limit,
      });

      const items = rows.map((r) => this.mapPrismaEntry(r));
      return { items, total: items.length, limit };
    }

    const likePattern = `%${q}%`;
    const prefixPattern = `${q}%`;

    const levelClause = level
      ? Prisma.sql`AND jlpt_level = ${level}`
      : Prisma.empty;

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
      WHERE (
        lemma ILIKE ${likePattern}
        OR reading ILIKE ${likePattern}
        OR romaji ILIKE ${likePattern}
        OR array_to_string(kanji_forms, ' ') ILIKE ${likePattern}
        OR array_to_string(kana_forms, ' ') ILIKE ${likePattern}
        OR meanings_vi::text ILIKE ${likePattern}
        OR meanings_en::text ILIKE ${likePattern}
        OR similarity(lemma, ${q}) > 0.25
        OR similarity(reading, ${q}) > 0.25
        OR similarity(romaji, ${q}) > 0.30
      )
      ${levelClause}
      ORDER BY
        CASE
          WHEN lower(lemma) = lower(${q}) OR lower(reading) = lower(${q}) OR lower(romaji) = lower(${q}) THEN 0
          WHEN lemma ILIKE ${prefixPattern} OR reading ILIKE ${prefixPattern} OR romaji ILIKE ${prefixPattern} THEN 1
          WHEN meanings_vi::text ILIKE ${likePattern} OR meanings_en::text ILIKE ${likePattern} THEN 2
          ELSE 3
        END ASC,
        GREATEST(similarity(lemma, ${q}), similarity(reading, ${q}), similarity(romaji, ${q})) DESC,
        frequency_rank ASC NULLS LAST
      LIMIT ${limit}
    `;

    const items = rows.map((r) => this.mapRawEntry(r));
    return { items, total: items.length, limit };
  }

  async lookup(rawLemma: string) {
    const lemma = (rawLemma ?? '').trim();
    if (!lemma) {
      throw new ApiException(
        'VALIDATION_ERROR',
        'Thiếu tham số lemma cần tra cứu',
        HttpStatus.BAD_REQUEST,
      );
    }

    let matches = await this.prisma.dictEntry.findMany({
      where: {
        OR: [
          { lemma },
          { reading: lemma },
          { kanjiForms: { has: lemma } },
          { kanaForms: { has: lemma } },
        ],
      },
      orderBy: [{ frequencyRank: 'asc' }],
      take: 5,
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

    const mapped = matches.map((m) => this.mapPrismaEntry(m));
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
      take: 10,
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

    if (!exactDict) {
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
            take: 12,
          })
        : Promise.resolve([]),
      this.loadKanjiEntries(kanjiChars),
    ]);

    const compByLemma = new Map<string, EnrichComponentMatchDto>();
    for (const row of componentDictRows) {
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
    const meaningsVi = exactDict
      ? exactDict.meaningsVi
      : exactVocab?.meaningVi
        ? [exactVocab.meaningVi]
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
          'x-internal-api-key': this.getInternalApiKey(),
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

  private pickBestExactDictEntry<
    T extends {
      lemma: string;
      reading: string;
      kanjiForms: string[];
      kanaForms: string[];
      frequencyRank: number | null;
    },
  >(rows: T[], lemma: string, surface: string): T | null {
    if (rows.length === 0) return null;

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
      const freqA = a.frequencyRank ?? Number.MAX_SAFE_INTEGER;
      const freqB = b.frequencyRank ?? Number.MAX_SAFE_INTEGER;
      return freqA - freqB;
    })[0];
  }

  async getKanjiDetail(rawChar: string) {
    const decoded = decodeURIComponent(rawChar ?? '').trim();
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

    const exampleRows = await this.prisma.dictEntry.findMany({
      where: {
        lemma: { contains: character },
      },
      orderBy: [{ frequencyRank: 'asc' }, { lemma: 'asc' }],
      take: 10,
    });

    return {
      character: kanji.character.trim(),
      hanViet: kanji.hanViet,
      meaningVi: kanji.meaningVi,
      onyomi: kanji.onyomi,
      kunyomi: kanji.kunyomi,
      strokeCount: kanji.strokeCount,
      radicals: kanji.radicals,
      jlptLevel: kanji.jlptLevel,
      svgPathKey: kanji.svgPathKey,
      exampleWords: exampleRows.map((r) => this.mapPrismaEntry(r)),
    };
  }

  private extractKanjiChars(text: string): string[] {
    const found = text.match(KANJI_REGEX);
    if (!found) return [];
    return Array.from(new Set(found));
  }

  private async loadKanjiEntries(chars: string[]) {
    if (chars.length === 0) return [];
    const rows = await this.prisma.kanjiEntry.findMany({
      where: { character: { in: chars } },
    });
    const map = new Map(rows.map((r) => [r.character.trim(), r]));
    return chars
      .map((ch) => map.get(ch))
      .filter((k): k is NonNullable<typeof k> => Boolean(k))
      .map((k) => ({
        character: k.character.trim(),
        hanViet: k.hanViet,
        meaningVi: k.meaningVi,
        onyomi: k.onyomi,
        kunyomi: k.kunyomi,
        strokeCount: k.strokeCount,
        radicals: k.radicals,
        jlptLevel: k.jlptLevel,
        svgPathKey: k.svgPathKey,
      }));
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
      meaningsVi: Array.isArray(r.meanings_vi)
        ? r.meanings_vi.map(String)
        : [],
      meaningsEn: Array.isArray(r.meanings_en)
        ? r.meanings_en.map(String)
        : [],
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
      meaningsVi: Array.isArray(r.meaningsVi) ? r.meaningsVi.map(String) : [],
      meaningsEn: Array.isArray(r.meaningsEn) ? r.meaningsEn.map(String) : [],
      jlptLevel: r.jlptLevel,
      frequencyRank: r.frequencyRank,
    };
  }
}
