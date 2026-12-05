import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class EnrichTermDto {
  @ApiProperty({
    example: '申し込んだ',
    description:
      'Từ hoặc cụm từ tiếng Nhật cần chuẩn hóa, tìm lemma, cách đọc và nghĩa',
    minLength: 1,
    maxLength: 200,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  text!: string;
}

export interface DictEntryDto {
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

export interface KanjiSummaryDto {
  character: string;
  hanViet: string | null;
  meaningVi: string;
  meaningEn: string | null;
  onyomi: string[];
  kunyomi: string[];
  strokeCount: number;
  radicals: string[];
  radical: string | null;
  jlptLevel: string | null;
  grade: number | null;
  svgPathKey: string;
  svgUrl: string | null;
  strokePathsCount: number;
  hasStrokePaths: boolean;
}

export interface KanjiDetailDto extends KanjiSummaryDto {
  strokePaths: string[];
  relatedWords: DictEntryDto[];
  exampleWords: DictEntryDto[];
}

export interface DictSearchResponseDto {
  items: DictEntryDto[];
  kanji: KanjiSummaryDto[];
  total: number;
  limit: number;
}

export interface DictionaryStatsDto {
  dictCount: number;
  kanjiCount: number;
  withViCount: number;
  withStrokePathsCount: number;
  withHanVietCount: number;
}

export interface EnrichComponentMatchDto {
  id: string;
  lemma: string;
  reading: string;
  meaningsVi: string[];
  meaningsEn: string[];
  jlptLevel: string | null;
}

export type EnrichComponentKanjiDto = KanjiSummaryDto;

export interface EnrichTermResponseDto {
  surface: string;
  lemma: string;
  reading: string;
  surfaceReading: string;
  pos: string | null;
  jlptLevel: string | null;
  dictFound: boolean;
  dictEntryId: string | null;
  meaningsVi: string[];
  meaningsEn: string[];
  componentMatches: EnrichComponentMatchDto[];
  componentKanji: EnrichComponentKanjiDto[];
  enrichmentSource:
    | 'nlp+dict'
    | 'dict'
    | 'nlp+vocab'
    | 'vocab'
    | 'nlp'
    | 'fallback';
}
