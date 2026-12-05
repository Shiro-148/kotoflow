import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class EnrichTermDto {
  @ApiProperty({
    example: '申し込んだ',
    description: 'Từ hoặc cụm từ tiếng Nhật cần chuẩn hóa, tìm lemma, cách đọc và nghĩa',
    minLength: 1,
    maxLength: 200,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  text!: string;
}

export interface EnrichComponentMatchDto {
  id: string;
  lemma: string;
  reading: string;
  meaningsVi: string[];
  meaningsEn: string[];
  jlptLevel: string | null;
}

export interface EnrichComponentKanjiDto {
  character: string;
  hanViet: string | null;
  meaningVi: string;
  onyomi: string[];
  kunyomi: string[];
  strokeCount: number;
  radicals: string[];
  jlptLevel: string | null;
  svgPathKey: string;
}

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
  enrichmentSource: 'nlp+dict' | 'dict' | 'nlp+vocab' | 'vocab' | 'nlp' | 'fallback';
}
