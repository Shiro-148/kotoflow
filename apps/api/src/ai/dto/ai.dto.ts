import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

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
