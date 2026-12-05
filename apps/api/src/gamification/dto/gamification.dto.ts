import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class LeaderboardQueryDto {
  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class HeatmapQueryDto {
  @ApiPropertyOptional({
    default: 180,
    minimum: 7,
    maximum: 365,
    description: 'Number of days to include (clamped to 7..365)',
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return value;
    return Math.max(7, Math.min(365, Math.trunc(parsed)));
  })
  @IsInt()
  @Min(7)
  @Max(365)
  days?: number;
}

export interface LeaderboardEntryDto {
  rank: number;
  userId: string;
  displayName: string;
  jlptTarget: string;
  weeklyXp: number;
  isCurrentUser: boolean;
}

export interface LeaderboardResponseDto {
  isoWeek: string;
  entries: LeaderboardEntryDto[];
  currentUserRank: number | null;
  currentUserXp: number;
}

export interface BadgeItemDto {
  id: string;
  code: string;
  titleVi: string;
  descriptionVi: string;
  iconKey: string;
  earned: boolean;
  earnedAt: string | null;
}

export interface BadgesResponseDto {
  earnedCount: number;
  totalCount: number;
  badges: BadgeItemDto[];
}

export interface HeatmapEntryDto {
  date: string;
  count: number;
  xpEarned: number;
  srsReviews: number;
  minutesStudied: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface HeatmapResponseDto {
  days: number;
  totalActiveDays: number;
  currentStreak: number;
  longestStreak: number;
  entries: HeatmapEntryDto[];
}
