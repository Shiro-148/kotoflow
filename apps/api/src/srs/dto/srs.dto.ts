import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { SrsRating } from '@kotoflow/shared-types';

const toOptionalBoolean = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return value;
};

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const emptyStringToUndefined = ({ value }: { value: unknown }) => {
  if (typeof value === 'string' && value.trim() === '') return undefined;
  return value;
};

const emptyStringToNull = ({ value }: { value: unknown }) => {
  if (typeof value === 'string' && value.trim() === '') return null;
  return typeof value === 'string' ? value.trim() : value;
};

const SAFE_AUDIO_URL_REGEX = /^(\/media\/|https:\/\/)/;

export const DELETE_DECK_MODES = ['move', 'delete_cards'] as const;
export type DeleteDeckMode = (typeof DELETE_DECK_MODES)[number];

export class CreateDeckDto {
  @ApiProperty({ example: 'Từ vựng JLPT N4', minLength: 1, maxLength: 120 })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name: string;

  @ApiPropertyOptional({ example: 0.9, minimum: 0.7, maximum: 0.97 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.7)
  @Max(0.97)
  requestRetention?: number;
}

export class UpdateDeckDto {
  @ApiPropertyOptional({ example: 'N2 Giao tiếp', minLength: 1, maxLength: 120 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: 0.9, minimum: 0.7, maximum: 0.97 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.7)
  @Max(0.97)
  requestRetention?: number;
}

export class DeleteDeckQueryDto {
  @ApiPropertyOptional({
    enum: DELETE_DECK_MODES,
    default: 'move',
    description:
      'move = chuyển thẻ sang bộ đích (hoặc bộ mặc định); delete_cards = xóa luôn thẻ trong bộ',
  })
  @IsOptional()
  @Transform(emptyStringToUndefined)
  @IsIn(DELETE_DECK_MODES)
  mode?: DeleteDeckMode;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Bộ thẻ đích khi mode=move (bỏ trống sẽ chuyển về Bộ thẻ mặc định)',
  })
  @IsOptional()
  @Transform(emptyStringToUndefined)
  @IsUUID()
  targetDeckId?: string;
}

export class MoveCardsDto {
  @ApiProperty({
    type: [String],
    description: 'Danh sách UUID các thẻ cần chuyển (1..200)',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsUUID(undefined, { each: true })
  cardIds: string[];

  @ApiProperty({ format: 'uuid', description: 'UUID bộ thẻ đích thuộc người dùng' })
  @IsUUID()
  targetDeckId: string;
}

export class GetDueCardsQueryDto {
  @ApiPropertyOptional({ description: 'Filter due queue by deck UUID' })
  @IsOptional()
  @IsUUID()
  deckId?: string;

  @ApiPropertyOptional({ default: 30, minimum: 1, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @ApiPropertyOptional({ description: 'Filter due queue by exact tag' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  tag?: string;

  @ApiPropertyOptional({ description: 'Filter due queue by sourceType (e.g. exam_note, exam, reading, custom)' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  sourceType?: string;

  @ApiPropertyOptional({
    type: Boolean,
    description: 'When true, bypasses the global daily new-card cap for focused deck review',
  })
  @IsOptional()
  @Transform(toOptionalBoolean)
  @IsBoolean()
  ignoreNewLimit?: boolean;
}

export class CreateCardDto {
  @ApiPropertyOptional({ description: 'Target deck UUID (defaults to user default deck)' })
  @IsOptional()
  @IsUUID()
  deckId?: string;

  @ApiPropertyOptional({
    example: 'custom',
    description: 'Origin of card: lesson, reading, exam, ai, vocab, kanji, grammar, custom',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  sourceType?: string;

  @ApiPropertyOptional({ example: 'vocab-uuid-or-ref', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  sourceRefId?: string;

  @ApiProperty({ example: '図書館' })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  frontText: string;

  @ApiPropertyOptional({ example: 'としょかん' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reading?: string;

  @ApiProperty({ example: 'thư viện' })
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  meaningVi: string;

  @ApiPropertyOptional({ example: '毎日図書館で勉強します。' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  contextSentence?: string;

  @ApiPropertyOptional({ example: '/media/readings/toshokan.mp3' })
  @IsOptional()
  @Transform(emptyStringToUndefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(1000)
  @Matches(SAFE_AUDIO_URL_REGEX, { message: 'audioUrl không hợp lệ.' })
  audioUrl?: string;

  @ApiPropertyOptional({ type: [String], example: ['exam:jlpt-n2-2025-12', 'N2', 'exam_note'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  tags?: string[];
}

export class UpdateCardDto {
  @ApiPropertyOptional({ example: '図書館' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  frontText?: string;

  @ApiPropertyOptional({ nullable: true, example: 'としょかん' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reading?: string | null;

  @ApiPropertyOptional({ example: 'thư viện' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  meaningVi?: string;

  @ApiPropertyOptional({ nullable: true, example: '毎日図書館で勉強します。' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  contextSentence?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(emptyStringToNull)
  @IsString()
  @MaxLength(1000)
  @Matches(SAFE_AUDIO_URL_REGEX, { message: 'audioUrl không hợp lệ.' })
  audioUrl?: string | null;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  isSuspended?: boolean;

  @ApiPropertyOptional({ description: 'Move card to another owned deck' })
  @IsOptional()
  @IsUUID()
  deckId?: string;

  @ApiPropertyOptional({ type: [String], example: ['exam:jlpt-n2-2025-12', 'N2', 'exam_note'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  tags?: string[];
}

export class ReviewCardDto {
  @ApiProperty({ enum: [1, 2, 3, 4], description: '1=Again, 2=Hard, 3=Good, 4=Easy' })
  @Type(() => Number)
  @IsInt()
  @IsIn([1, 2, 3, 4])
  rating: SrsRating;

  @ApiPropertyOptional({ example: 4250, minimum: 0, maximum: 600000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(600000)
  durationMs?: number;
}

export class ListCardsQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  deckId?: string;

  @ApiPropertyOptional({ enum: [0, 1, 2, 3], description: '0=New, 1=Learning, 2=Review, 3=Relearning' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([0, 1, 2, 3])
  state?: number;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(toOptionalBoolean)
  @IsBoolean()
  leech?: boolean;

  @ApiPropertyOptional({
    type: Boolean,
    description: 'When true, return only leech cards (isLeech = true)',
  })
  @IsOptional()
  @Transform(toOptionalBoolean)
  @IsBoolean()
  leechOnly?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(toOptionalBoolean)
  @IsBoolean()
  suspended?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(toOptionalBoolean)
  @IsBoolean()
  dueOnly?: boolean;

  @ApiPropertyOptional({ description: 'Search frontText, reading, meaningVi, or contextSentence' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({ description: 'Filter cards containing an exact tag' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  tag?: string;

  @ApiPropertyOptional({ description: 'Filter cards by sourceType (e.g. exam_note, exam, reading, custom)' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  sourceType?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 1000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page?: number;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
