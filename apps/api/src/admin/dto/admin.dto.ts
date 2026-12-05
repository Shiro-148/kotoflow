import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class AdminListUsersQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ description: 'Search by email or displayName' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(120)
  q?: string;
}

export class UpdateUserStatusDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  isActive: boolean;
}

export class UpdateExamPublishDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  isPublished: boolean;
}

export interface AdminOverviewDto {
  users: number;
  activeUsers: number;
  courses: number;
  units: number;
  lessons: number;
  vocabItems: number;
  grammarPoints: number;
  dictEntries: number;
  readingArticles: number;
  exams: number;
  publishedExams: number;
  examAttempts: number;
  srsCards: number;
  aiSessions: number;
}

export interface AdminUserDto {
  id: string;
  email: string;
  displayName: string;
  role: string;
  jlptTarget: string;
  targetLevel: string;
  isActive: boolean;
  streakDays: number;
  currentStreak: number;
  totalXp: number;
  createdAt: string;
}

export interface AdminUsersResponseDto {
  items: AdminUserDto[];
  total: number;
  page: number;
  limit: number;
}

export interface AdminExamDto {
  id: string;
  slug: string | null;
  title: string;
  jlptLevel: string;
  level: string;
  isPublished: boolean;
  sectionCount: number;
  questionCount: number;
  attemptCount: number;
  createdAt: string;
}

export interface AdminReadingDto {
  id: string;
  title: string;
  titleVi: string;
  jlptLevel: string;
  level: string;
  topic: string;
  contentFormat: string;
  sourceType: string;
  sentenceCount: number;
  wordCount: number;
  isPublished: boolean;
  createdAt: string;
}
