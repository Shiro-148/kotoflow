import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

const JLPT_LEVELS = ['N5', 'N4', 'N3', 'N2'] as const;
const FURIGANA_MODES = ['all', 'above_level', 'off'] as const;
export const ASSISTANT_MASCOTS = [
  'shiba',
  'neko',
  'piyo',
  'daruma',
  'kitsune',
  'custom',
] as const;
export const ASSISTANT_VISIBILITIES = ['all', 'study_only'] as const;
export const ASSISTANT_SIZES = ['sm', 'md'] as const;
export const ASSISTANT_POSITIONS = ['right', 'left'] as const;

export const CUSTOM_AVATAR_DATA_URL_REGEX =
  /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
export const MAX_CUSTOM_AVATAR_DATA_URL_LENGTH = 120_000;

export class AssistantConfigDto {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({ enum: ASSISTANT_MASCOTS, example: 'shiba' })
  @IsOptional()
  @IsIn(ASSISTANT_MASCOTS)
  mascot?: (typeof ASSISTANT_MASCOTS)[number];

  @ApiPropertyOptional({
    nullable: true,
    description: 'Base64 data URL (png/jpeg/webp/gif, max 120000 chars) or null',
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed.length === 0 ? null : trimmed;
    }
    return value;
  })
  @IsString()
  @MaxLength(MAX_CUSTOM_AVATAR_DATA_URL_LENGTH)
  @Matches(CUSTOM_AVATAR_DATA_URL_REGEX, {
    message:
      'Ảnh đại diện tùy chỉnh phải là ảnh PNG, JPEG, WEBP hoặc GIF base64 hợp lệ',
  })
  customAvatarDataUrl?: string | null;

  @ApiPropertyOptional({ example: 'Shiba Sensei', maxLength: 30 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(30)
  nickname?: string;

  @ApiPropertyOptional({ enum: ASSISTANT_VISIBILITIES, example: 'all' })
  @IsOptional()
  @IsIn(ASSISTANT_VISIBILITIES)
  visibility?: (typeof ASSISTANT_VISIBILITIES)[number];

  @ApiPropertyOptional({ enum: ASSISTANT_SIZES, example: 'md' })
  @IsOptional()
  @IsIn(ASSISTANT_SIZES)
  size?: (typeof ASSISTANT_SIZES)[number];

  @ApiPropertyOptional({ enum: ASSISTANT_POSITIONS, example: 'right' })
  @IsOptional()
  @IsIn(ASSISTANT_POSITIONS)
  position?: (typeof ASSISTANT_POSITIONS)[number];
}

export class UpdateUserSettingsDto {
  @ApiPropertyOptional({ example: 'Minh Anh' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  displayName?: string;

  @ApiPropertyOptional({ enum: JLPT_LEVELS })
  @IsOptional()
  @IsIn(JLPT_LEVELS)
  currentLevel?: (typeof JLPT_LEVELS)[number];

  @ApiPropertyOptional({ enum: JLPT_LEVELS })
  @IsOptional()
  @IsIn(JLPT_LEVELS)
  targetLevel?: (typeof JLPT_LEVELS)[number];

  @ApiPropertyOptional({ example: 15, minimum: 1, maximum: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  dailyNewCards?: number;

  @ApiPropertyOptional({ example: 50, minimum: 10, maximum: 500 })
  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(500)
  dailyXpGoal?: number;

  @ApiPropertyOptional({ enum: FURIGANA_MODES })
  @IsOptional()
  @IsIn(FURIGANA_MODES)
  furiganaMode?: (typeof FURIGANA_MODES)[number];

  @ApiPropertyOptional({ example: 'Asia/Ho_Chi_Minh' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional({ type: AssistantConfigDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => AssistantConfigDto)
  assistantConfig?: AssistantConfigDto;
}
