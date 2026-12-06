import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { AssistantChatResponse, AssistantPageType } from '@kotoflow/shared-types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const trimOptionalString = ({ value }: { value: unknown }) => {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return value;
};

const trimOptionalNullableString = ({ value }: { value: unknown }) => {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return value;
};

const ASSISTANT_PAGE_TYPES: readonly AssistantPageType[] = [
  'exam_taking',
  'exam_review',
  'lesson',
  'reading',
  'general',
] as const;

export type AiJlptLevel = 'N5' | 'N4' | 'N3' | 'N2';
export type AiServiceMode = 'live' | 'demo_mock';

export class CreateAiSessionDto {
  @ApiProperty({ example: 'konbini_n5' })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  scenarioCode: string;

  @ApiPropertyOptional({ enum: ['N5', 'N4', 'N3', 'N2'] })
  @IsOptional()
  @IsIn(['N5', 'N4', 'N3', 'N2'])
  jlptLevel?: AiJlptLevel;
}

export class SendAiMessageDto {
  @ApiProperty({ example: 'はい、温めていただけますか。' })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  content: string;

  @ApiPropertyOptional({ example: 'polite' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(20)
  usedSuggestionStyle?: string;
}

export class GradeWritingDto {
  @ApiProperty({ example: '昨日友達と映画を見に行きました。とても面白かったです。' })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  text: string;

  @ApiProperty({ enum: ['N5', 'N4', 'N3', 'N2'], example: 'N4' })
  @IsIn(['N5', 'N4', 'N3', 'N2'])
  jlptLevel: AiJlptLevel;

  @ApiPropertyOptional({ example: 'Cuối tuần của tôi' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(200)
  topic?: string;
}

export class ExplainSentenceDto {
  @ApiProperty({ example: '雨が降っているにもかかわらず、試合は続けられた。' })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  sentence: string;

  @ApiProperty({ enum: ['N5', 'N4', 'N3', 'N2'], example: 'N2' })
  @IsIn(['N5', 'N4', 'N3', 'N2'])
  jlptLevel: AiJlptLevel;

  @ApiPropertyOptional({ example: 'Bài đọc báo thể thao' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  context?: string;
}

export class AssistantOptionDto {
  @ApiProperty({ example: 'A' })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(16)
  key: string;

  @ApiProperty({ example: '提出する' })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(600)
  text: string;
}

export class AssistantContextDto {
  @ApiProperty({ enum: ASSISTANT_PAGE_TYPES, example: 'exam_taking' })
  @IsIn(ASSISTANT_PAGE_TYPES)
  pageType: AssistantPageType;

  @ApiPropertyOptional({ example: 'Đề thi thử JLPT N3 - Đề 01' })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(240)
  title?: string;

  @ApiPropertyOptional({ enum: ['N5', 'N4', 'N3', 'N2'], example: 'N3' })
  @IsOptional()
  @IsIn(['N5', 'N4', 'N3', 'N2'])
  level?: AiJlptLevel;

  @ApiPropertyOptional({ example: 'Từ vựng & Chữ Hán' })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(180)
  sectionName?: string;

  @ApiPropertyOptional({ example: 12, minimum: 1, maximum: 500 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  questionNumber?: number;

  @ApiPropertyOptional({ example: '明日までにレポートを（　）しなければならない。' })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(2000)
  questionPrompt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(6000)
  passage?: string;

  @ApiPropertyOptional({ type: [AssistantOptionDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @ValidateNested({ each: true })
  @Type(() => AssistantOptionDto)
  options?: AssistantOptionDto[];

  @ApiPropertyOptional({ nullable: true, example: 'B' })
  @IsOptional()
  @Transform(trimOptionalNullableString)
  @IsString()
  @MaxLength(120)
  userAnswer?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'A' })
  @IsOptional()
  @Transform(trimOptionalNullableString)
  @IsString()
  @MaxLength(120)
  correctAnswer?: string | null;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  spoilerSafe?: boolean;
}

export class AssistantChatHistoryItemDto {
  @ApiProperty({ enum: ['user', 'assistant'] })
  @IsIn(['user', 'assistant'])
  role: 'user' | 'assistant';

  @ApiProperty({ example: 'Giải thích giúp mình từ khó trong câu này.' })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  content: string;
}

export class AssistantChatDto {
  @ApiProperty({ example: 'Gợi ý cách làm câu này mà không lộ đáp án nhé!' })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(1500)
  message: string;

  @ApiPropertyOptional({ enum: ['N5', 'N4', 'N3', 'N2'] })
  @IsOptional()
  @IsIn(['N5', 'N4', 'N3', 'N2'])
  level?: AiJlptLevel;

  @ApiPropertyOptional({ type: [AssistantChatHistoryItemDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => AssistantChatHistoryItemDto)
  history?: AssistantChatHistoryItemDto[];

  @ApiPropertyOptional({ type: AssistantContextDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => AssistantContextDto)
  context?: AssistantContextDto;
}

export type AssistantChatResponseDto = AssistantChatResponse;

export interface AiScenarioDto {
  code: string;
  title: string;
  descriptionVi: string;
  jlptLevel: AiJlptLevel;
  persona: string;
  starterJp: string;
  starterVi: string;
}

export interface AiQuotaDto {
  dailyLimit: number;
  usedToday: number;
  remaining: number;
  aiMode: AiServiceMode;
}

export interface AiSuggestedReplyDto {
  tone: 'basic' | 'polite' | 'advanced';
  toneLabelVi: string;
  jp: string;
  reading: string;
  vi: string;
}

export interface AiSessionDto {
  id: string;
  scenarioId: string | null;
  scenarioCode: string;
  scenarioTitle: string;
  persona: string;
  jlptLevel: string;
  status: string;
  turnCount: number;
  createdAt: string;
  endedAt: string | null;
  scenario: {
    id: string;
    slug: string;
    code: string;
    titleVi: string;
    title: string;
    aiRoleName: string;
    persona: string;
  } | null;
}

export interface AiMessageDto {
  id: string;
  sessionId: string;
  sender: 'user' | 'assistant';
  role: 'user' | 'assistant';
  content: string;
  contentJp: string;
  replyVi: string | null;
  translationVi: string | null;
  tokensJson: unknown[];
  suggestedReplies: AiSuggestedReplyDto[];
  suggestionsJson: AiSuggestedReplyDto[];
  usedSuggestionStyle: string | null;
  tokenUsage: number;
  createdAt: string;
}

export interface AiSessionDetailDto {
  session: AiSessionDto;
  messages: AiMessageDto[];
}

export interface AiSendMessageResponseDto {
  userMessage: AiMessageDto;
  assistantMessage: AiMessageDto;
  quota: AiQuotaDto;
}

export interface AiWritingDiffDto {
  original: string;
  corrected: string;
  reasonVi: string;
  category: string;
}

export interface AiWritingGradeResponseDto {
  originalText: string;
  correctedText: string;
  score: number;
  diffs: AiWritingDiffDto[];
  overallFeedbackVi: string;
  tokensJson: unknown[];
  mode: AiServiceMode;
  cached: boolean;
  quota: AiQuotaDto;
}

export interface AiExplainGrammarPointDto {
  pattern: string;
  meaningVi: string;
  roleVi: string;
}

export interface AiExplainResponseDto {
  sentence: string;
  translationVi: string;
  grammarPoints: AiExplainGrammarPointDto[];
  nuanceVi: string;
  tokensJson: unknown[];
  mode: AiServiceMode;
  cached: boolean;
  quota: AiQuotaDto;
}
