import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const JLPT_LEVELS = ['N5', 'N4', 'N3', 'N2'] as const;
export type ReadingJlptLevel = (typeof JLPT_LEVELS)[number];

export const CONTENT_FORMATS = ['article', 'dialogue'] as const;
export type ReadingContentFormat = (typeof CONTENT_FORMATS)[number];

export const SHADOWING_MODES = ['continuous', 'loop', 'echo'] as const;
export type ReadingShadowingMode = (typeof SHADOWING_MODES)[number];

export interface ReadingRubySegment {
  text: string;
  furigana: string | null;
}

export interface ReadingAnalyzedToken {
  surface: string;
  lemma: string;
  reading: string;
  pos: string;
  jlpt_level: ReadingJlptLevel | 'N1' | null;
  dict_entry_id: string | null;
  ruby_segments: ReadingRubySegment[];
}

export interface ReadingSentenceDto {
  index: number;
  text: string;
  meaning_vi: string | null;
  speaker: string | null;
  start_ms: number | null;
  end_ms: number | null;
  tokens: ReadingAnalyzedToken[];
}

export interface ReadingUserProgressDto {
  status: 'not_started' | 'started' | 'completed';
  savedWordsCount: number;
  lastPositionMs: number;
  shadowingCount: number;
  completedAt: string | null;
}

export interface ReadingArticleSummaryDto {
  id: string;
  title: string;
  titleVi: string;
  jlptLevel: ReadingJlptLevel;
  topic: string;
  contentFormat: ReadingContentFormat;
  audioUrl: string | null;
  wordCount: number;
  sentenceCount: number;
  durationMs: number | null;
  createdAt: string;
  userProgress: ReadingUserProgressDto | null;
}

export interface ReadingArticleDetailDto {
  id: string;
  title: string;
  titleVi: string;
  jlptLevel: ReadingJlptLevel;
  topic: string;
  contentFormat: ReadingContentFormat;
  rawContent: string;
  tokensJson: ReadingAnalyzedToken[];
  sentencesJson: ReadingSentenceDto[];
  audioUrl: string | null;
  wordCount: number;
  durationMs: number | null;
  createdAt: string;
  userProgress: ReadingUserProgressDto | null;
  isPreview: boolean;
}

export interface AnalyzeReadingResponseDto {
  targetLevel: ReadingJlptLevel;
  sentences: ReadingSentenceDto[];
  wordCount: number;
}

export interface GamificationSummaryDto {
  xpEarned: number;
  totalXp: number;
  streakUpdated: boolean;
  currentStreak: number;
  longestStreak: number;
}

export interface CompleteArticleResponseDto {
  articleId: string;
  status: 'completed';
  alreadyCompleted: boolean;
  completedAt: string;
  userProgress: ReadingUserProgressDto;
  gamification: GamificationSummaryDto;
}

export interface ShadowingLogItemDto {
  id: string;
  articleId: string;
  mode: ReadingShadowingMode;
  playbackRate: number;
  sentencesPracticed: number;
  durationSeconds: number;
  transcriptMatchAvg: number | null;
  practicedAt: string;
}

export interface LogShadowingResponseDto {
  log: ShadowingLogItemDto;
  userProgress: ReadingUserProgressDto;
  gamification: GamificationSummaryDto;
}

export interface ShadowingStatsDto {
  totalSessions: number;
  totalDurationSeconds: number;
  totalSentencesPracticed: number;
  avgTranscriptMatch: number | null;
  weeklyDurationSeconds: number;
  weeklySessions: number;
  byLevel: Record<
    ReadingJlptLevel,
    { sessions: number; durationSeconds: number }
  >;
  recentLogs: Array<
    ShadowingLogItemDto & {
      article: {
        id: string;
        title: string;
        titleVi: string;
        jlptLevel: ReadingJlptLevel;
        contentFormat: ReadingContentFormat;
      };
    }
  >;
}

export class ListArticlesQueryDto {
  @ApiPropertyOptional({ enum: JLPT_LEVELS, example: 'N5' })
  @IsOptional()
  @IsIn(JLPT_LEVELS)
  level?: ReadingJlptLevel;

  @ApiPropertyOptional({ example: 'daily_life' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  topic?: string;

  @ApiPropertyOptional({ enum: CONTENT_FORMATS, example: 'dialogue' })
  @IsOptional()
  @IsIn(CONTENT_FORMATS)
  format?: ReadingContentFormat;

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class AnalyzeTextDto {
  @ApiProperty({
    description: 'Đoạn văn tiếng Nhật cần phân tích SudachiPy (tối đa 2.000 ký tự)',
    example: '毎日パンを食べます。今日は図書館で日本語を勉強します。',
  })
  @IsString()
  @IsNotEmpty({ message: 'Nội dung văn bản không được để trống' })
  @MaxLength(2000, { message: 'Văn bản tối đa 2.000 ký tự' })
  text: string;

  @ApiPropertyOptional({ enum: JLPT_LEVELS, default: 'N5' })
  @IsOptional()
  @IsIn(JLPT_LEVELS)
  targetLevel?: ReadingJlptLevel;
}

export class LogShadowingDto {
  @ApiProperty({ enum: SHADOWING_MODES, example: 'echo' })
  @IsIn(SHADOWING_MODES)
  mode: ReadingShadowingMode;

  @ApiPropertyOptional({ default: 1.0, minimum: 0.5, maximum: 2.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.5)
  @Max(2.0)
  playbackRate?: number;

  @ApiProperty({ example: 4, minimum: 0, maximum: 500 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(500)
  sentencesPracticed: number;

  @ApiProperty({ example: 45, minimum: 1, maximum: 7200 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(7200)
  durationSeconds: number;

  @ApiPropertyOptional({ example: 0.85, minimum: 0, maximum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  transcriptMatchAvg?: number | null;

  @ApiPropertyOptional({ example: 4200, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  lastPositionMs?: number;
}
