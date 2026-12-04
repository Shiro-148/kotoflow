import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const JLPT_LEVELS = ['N5', 'N4', 'N3', 'N2'] as const;
const FURIGANA_MODES = ['all', 'above_level', 'off'] as const;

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
  @IsString()
  @MaxLength(64)
  timezone?: string;
}
