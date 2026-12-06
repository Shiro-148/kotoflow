import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import type { ExamDiagnosticJson } from '../exam-scoring';

export const EXAM_JLPT_LEVELS = ['N5', 'N4', 'N3', 'N2'] as const;
export type ExamJlptLevel = (typeof EXAM_JLPT_LEVELS)[number];

export const EXAM_MODES = ['strict', 'practice'] as const;
export type ExamMode = (typeof EXAM_MODES)[number];

export type ExamAttemptStatus = 'in_progress' | 'submitted';

export class ListExamsQueryDto {
  @ApiPropertyOptional({ enum: EXAM_JLPT_LEVELS, example: 'N3' })
  @IsOptional()
  @IsIn(EXAM_JLPT_LEVELS)
  level?: ExamJlptLevel;
}

export class ListMyAttemptsQueryDto {
  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class StartExamDto {
  @ApiPropertyOptional({ enum: EXAM_MODES, default: 'strict' })
  @IsOptional()
  @IsIn(EXAM_MODES)
  mode?: ExamMode;

  @ApiPropertyOptional({
    default: false,
    description:
      'Nếu true, luôn tạo lượt thi mới thay vì tiếp tục lượt in_progress cũ',
  })
  @IsOptional()
  @IsBoolean()
  restart?: boolean;
}

export class ExamAnswerItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  questionId!: string;

  @ApiPropertyOptional({
    nullable: true,
    minimum: 0,
    maximum: 10,
    description: 'Chỉ số đáp án 0-based (null để bỏ chọn)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10)
  selectedOptionIndex?: number | null;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 100,
    description: 'Số lần đã phát audio (dùng kiểm soát Strict mode)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  audioPlayedCount?: number;
}

export class SaveExamAnswersDto {
  @ApiProperty({ type: [ExamAnswerItemDto], maxItems: 200 })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ExamAnswerItemDto)
  answers!: ExamAnswerItemDto[];
}

export class ExportExamSrsDto {
  @ApiPropertyOptional({
    type: [String],
    maxItems: 200,
    description:
      'Danh sách questionId cụ thể muốn đưa vào SRS (nếu bỏ trống sẽ lấy toàn bộ câu làm sai)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID(undefined, { each: true })
  questionIds?: string[];

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Bộ thẻ đích tùy chọn (nếu bỏ trống sẽ tự tìm/tạo bộ thẻ "Câu sai: <tên đề>")',
  })
  @IsOptional()
  @IsUUID()
  deckId?: string;
}

// ======================================================
// Exam Word Notes DTOs
// ======================================================

export class ListExamNotesQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Lọc theo lượt thi cụ thể' })
  @IsOptional()
  @IsUUID()
  attemptId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Lọc theo câu hỏi cụ thể' })
  @IsOptional()
  @IsUUID()
  questionId?: string;
}

export class CreateExamNoteDto {
  @ApiProperty({ example: '申し込んだ', minLength: 1, maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  surfaceText!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  attemptId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  questionId?: string;

  @ApiPropertyOptional({ example: '申し込む', maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  lemma?: string;

  @ApiPropertyOptional({ example: 'もうしこむ', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reading?: string;

  @ApiPropertyOptional({ example: 'đăng ký, nộp đơn', maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  meaningVi?: string;

  @ApiPropertyOptional({ example: '昨日、試験に申し込んだ。', maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  contextSentence?: string;

  @ApiPropertyOptional({ example: 'Hay nhầm với 申し込み', maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  userNote?: string;

  @ApiPropertyOptional({
    default: true,
    description:
      'Nếu false (Strict mode), không gọi AI-NLP/từ điển và không tự điền cách đọc/nghĩa',
  })
  @IsOptional()
  @IsBoolean()
  autoEnrich?: boolean;
}

export class UpdateExamNoteDto {
  @ApiPropertyOptional({ example: '申し込んだ', minLength: 1, maxLength: 200 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  surfaceText?: string;

  @ApiPropertyOptional({ nullable: true, example: '申し込む', maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  lemma?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'もうしこむ', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reading?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'đăng ký', maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  meaningVi?: string | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  contextSentence?: string | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  userNote?: string | null;
}

export class ExportExamNoteItemOverrideDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  noteId!: string;

  @ApiPropertyOptional({ minLength: 1, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  frontText?: string;

  @ApiPropertyOptional({ nullable: true, maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reading?: string | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  meaningVi?: string | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  contextSentence?: string | null;
}

export class ExportExamNotesSrsDto {
  @ApiPropertyOptional({
    type: [String],
    maxItems: 200,
    description: 'Danh sách noteId muốn xuất (bỏ trống sẽ xuất toàn bộ sổ từ của đề)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID(undefined, { each: true })
  noteIds?: string[];

  @ApiPropertyOptional({ format: 'uuid', description: 'Bộ thẻ đích tùy chọn (nếu không truyền sẽ tự tìm/tạo bộ thẻ theo đề)' })
  @IsOptional()
  @IsUUID()
  deckId?: string;

  @ApiPropertyOptional({ example: 'Sổ từ: JLPT N2 — 12/2025', maxLength: 120 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  deckName?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  updateExisting?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  allowEmptyMeaning?: boolean;

  @ApiPropertyOptional({ type: [ExportExamNoteItemOverrideDto], maxItems: 200 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ExportExamNoteItemOverrideDto)
  items?: ExportExamNoteItemOverrideDto[];
}

// ======================================================
// Response Interfaces (documented for Frontend @web-exam)
// ======================================================

export interface ExamSectionSummaryDto {
  id: string;
  sectionType: string;
  title: string;
  durationMinutes: number;
  maxScore: number;
  sortOrder: number;
  sectionAudioUrl: string | null;
  questionCount: number;
}

export interface ExamAttemptSummaryDto {
  id: string;
  examId: string;
  mode: ExamMode;
  status: ExamAttemptStatus;
  startedAt: string;
  submittedAt: string | null;
  scoreSection1: number | null;
  scoreSection2: number | null;
  scoreSection3: number | null;
  totalScore: number | null;
  isPassed: boolean | null;
  answeredCount: number;
}

export interface ExamSummaryDto {
  id: string;
  slug: string | null;
  title: string;
  jlptLevel: ExamJlptLevel;
  totalDurationMinutes: number;
  passTotalScore: number;
  passSectionMinScore: number;
  sectionCount: number;
  questionCount: number;
  sections: ExamSectionSummaryDto[];
  latestAttempt: ExamAttemptSummaryDto | null;
  inProgressAttempt: ExamAttemptSummaryDto | null;
  createdAt: string;
}

export interface MyExamAttemptDto {
  id: string;
  examId: string;
  examSlug: string | null;
  examTitle: string;
  jlptLevel: ExamJlptLevel;
  mode: ExamMode;
  status: ExamAttemptStatus;
  startedAt: string;
  submittedAt: string | null;
  scoreSection1: number | null;
  scoreSection2: number | null;
  scoreSection3: number | null;
  totalScore: number | null;
  passTotalScore: number;
  passSectionMinScore: number;
  isPassed: boolean | null;
  failedSectionMin: boolean | null;
  answeredCount: number;
  questionCount: number;
}

export interface ExamTakeQuestionDto {
  id: string;
  sectionId: string;
  sortOrder: number;
  skillTag: string;
  mondai: string | null;
  mondaiInstruction: string | null;
  promptText: string;
  passageText: string | null;
  imageUrl: string | null;
  audioUrl: string | null;
  audioStartMs: number | null;
  audioEndMs: number | null;
  optionsJson: string[];
  weight: number;
}

export interface ExamTakeSectionDto {
  id: string;
  sectionType: string;
  title: string;
  durationMinutes: number;
  maxScore: number;
  sortOrder: number;
  sectionAudioUrl: string | null;
  questions: ExamTakeQuestionDto[];
}

export interface SavedExamAnswerDto {
  questionId: string;
  selectedOptionIndex: number | null;
  audioPlayedCount: number;
}

export interface StartExamResponseDto {
  resumed: boolean;
  attempt: {
    id: string;
    examId: string;
    mode: ExamMode;
    status: ExamAttemptStatus;
    startedAt: string;
  };
  exam: {
    id: string;
    slug: string | null;
    title: string;
    jlptLevel: ExamJlptLevel;
    totalDurationMinutes: number;
    passTotalScore: number;
    passSectionMinScore: number;
  };
  sections: ExamTakeSectionDto[];
  savedAnswers: SavedExamAnswerDto[];
}

export interface SaveExamAnswersResponseDto {
  attemptId: string;
  savedCount: number;
  totalAnsweredCount: number;
  savedAt: string;
}

export interface SubmitExamResponseDto {
  attemptId: string;
  examId: string;
  status: 'submitted';
  alreadySubmitted: boolean;
  submittedAt: string;
  scoreSection1: number;
  scoreSection2: number;
  scoreSection3: number;
  totalScore: number;
  isPassed: boolean;
  diagnosticJson: ExamDiagnosticJson;
  gamification: {
    xpEarned: number;
    totalXp: number;
    streakUpdated: boolean;
    currentStreak: number;
    longestStreak: number;
  };
}

export interface ListeningScriptLineDto {
  speaker: string;
  text: string;
}

export interface ExamReviewQuestionDto extends ExamTakeQuestionDto {
  selectedOptionIndex: number | null;
  correctOptionIndex: number;
  isCorrect: boolean;
  explanationVi: string;
  listeningScriptJson: ListeningScriptLineDto[] | null;
  exportedToSrs: boolean;
}

export interface ExamReviewSectionDto {
  id: string;
  sectionType: string;
  title: string;
  durationMinutes: number;
  maxScore: number;
  sortOrder: number;
  sectionAudioUrl: string | null;
  score: number;
  correctCount: number;
  totalCount: number;
  passedMin: boolean;
  questions: ExamReviewQuestionDto[];
}

export interface ExamAttemptResultDto {
  attempt: {
    id: string;
    examId: string;
    mode: ExamMode;
    status: 'submitted';
    startedAt: string;
    submittedAt: string;
    scoreSection1: number;
    scoreSection2: number;
    scoreSection3: number;
    totalScore: number;
    isPassed: boolean;
    xpEarned: number;
  };
  exam: {
    id: string;
    slug: string | null;
    title: string;
    jlptLevel: ExamJlptLevel;
    totalDurationMinutes: number;
    passTotalScore: number;
    passSectionMinScore: number;
  };
  diagnosticJson: ExamDiagnosticJson;
  missedCount: number;
  exportableMissedCount: number;
  sections: ExamReviewSectionDto[];
}

export interface ExportExamSrsResponseDto {
  deckId: string;
  deckName?: string;
  addedCount: number;
  skippedCount: number;
  totalMissed: number;
}

export interface ExamNotesLinkedDeckDto {
  id: string;
  name: string;
  cardCount: number;
  dueCount: number;
}

export interface ExamNoteDto {
  id: string;
  examId: string;
  attemptId: string | null;
  questionId: string | null;
  questionLabel: string | null;
  sectionSortOrder: number | null;
  questionSortOrder: number | null;
  surfaceText: string;
  normalizedText: string;
  lemma: string | null;
  reading: string | null;
  meaningVi: string | null;
  contextSentence: string | null;
  userNote: string | null;
  pos: string | null;
  jlptLevel: string | null;
  srsCardId: string | null;
  explanationHint: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExamNotesListResponseDto {
  examId: string;
  examSlug: string | null;
  examTitle: string;
  linkedDeck: ExamNotesLinkedDeckDto | null;
  notes: ExamNoteDto[];
}

export interface CreateExamNoteResponseDto {
  created: boolean;
  note: ExamNoteDto;
}

export interface EnrichExamNotesResponseDto {
  enrichedCount: number;
  notes: ExamNoteDto[];
}

export interface ExportExamNotesSrsResponseDto {
  deckId: string;
  deckName: string;
  createdDeck: boolean;
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
  missingMeaningIds: string[];
  cardIds: string[];
}
