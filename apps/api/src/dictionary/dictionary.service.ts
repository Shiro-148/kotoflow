import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiException } from '../common/http-exception.filter';
import { PrismaService } from '../prisma/prisma.service';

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

@Injectable()
export class DictionaryService {
  constructor(private readonly prisma: PrismaService) {}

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
