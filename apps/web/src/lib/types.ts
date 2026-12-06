import type {
  AnalyzedSentence,
  AnalyzedToken,
  ApiEnvelope,
  AssistantChatHistoryItem,
  AssistantChatRequest,
  AssistantChatResponse,
  AssistantConfig,
  AssistantContextPayload,
  AssistantMascotId,
  AssistantPageType,
  AssistantPosition,
  AssistantSize,
  AssistantVisibility,
  FuriganaMode,
  JlptLevel,
  RubySegment,
  ShadowingMode,
  SrsCardState,
  SrsRating,
} from '@kotoflow/shared-types';

export type {
  AnalyzedSentence,
  AnalyzedToken,
  ApiEnvelope,
  AssistantChatHistoryItem,
  AssistantChatRequest,
  AssistantChatResponse,
  AssistantConfig,
  AssistantContextPayload,
  AssistantMascotId,
  AssistantPageType,
  AssistantPosition,
  AssistantSize,
  AssistantVisibility,
  FuriganaMode,
  JlptLevel,
  RubySegment,
  ShadowingMode,
  SrsCardState,
  SrsRating,
};

export interface DailyQuestSummary {
  id: string;
  questId?: string;
  code?: string;
  titleVi: string;
  metricType?: string;
  progressCount: number;
  targetCount: number;
  rewardXp: number;
  isCompleted: boolean;
  claimedAt?: string | null;
}

export interface AiQuotaRemainingDto {
  roleplayTurns: number;
  writingEvals: number;
  explainCalls: number;
}

export interface UserSrsSummaryDto {
  dueNow: number;
  learningDue: number;
  reviewDue: number;
  newAvailable: number;
  totalCards: number;
}

/**
 * Exact flat shape returned by GET /api/v1/users/me, PATCH /api/v1/users/me/settings,
 * and `user` inside POST /api/v1/auth/login & /register.
 */
export interface UserMeDto {
  id: string;
  email: string;
  role: string;
  displayName: string;
  avatarUrl?: string | null;
  currentLevel: JlptLevel;
  targetLevel: JlptLevel;
  dailyNewCards: number;
  dailyXpGoal: number;
  furiganaMode: FuriganaMode;
  timezone: string;
  assistantConfig?: AssistantConfig | null;
  totalXp: number;
  currentStreak: number;
  longestStreak: number;
  streakFreezeCount: number;
  lastStudyDate?: string | null;
  todayXp?: number;
  todayReviewsCount?: number;
  dueSrsCount?: number;
  srsSummary?: UserSrsSummaryDto;
  aiQuotaRemaining?: AiQuotaRemainingDto;
  dailyQuests?: DailyQuestSummary[];
}

export interface AuthResponseDto {
  accessToken: string;
  user: UserMeDto;
}

export interface UpdateSettingsPayload {
  displayName?: string;
  currentLevel?: JlptLevel;
  targetLevel?: JlptLevel;
  dailyNewCards?: number;
  dailyXpGoal?: number;
  furiganaMode?: FuriganaMode;
  timezone?: string;
  assistantConfig?: AssistantConfig;
}

// Curriculum
export interface CourseSummaryDto {
  id: string;
  code: string;
  title: string;
  description: string;
  jlptLevel: JlptLevel;
  sortOrder?: number;
  unitCount?: number;
  lessonCount: number;
  completedLessons: number;
  inProgressLessons?: number;
  progressPercent: number;
}

export interface LessonSummaryDto {
  id: string;
  slug?: string | null;
  unitId?: string;
  title: string;
  lessonType: string;
  estimatedMinutes: number;
  sortOrder: number;
  itemCount?: number;
  vocabCount?: number;
  grammarCount?: number;
  kanjiCount?: number;
  quizCount?: number;
  status: 'not_started' | 'in_progress' | 'completed' | string;
  quizScore?: number | null;
  completedAt?: string | null;
}

export interface UnitTreeDto {
  id: string;
  slug?: string | null;
  title: string;
  description: string;
  sortOrder: number;
  lessonCount?: number;
  completedLessons?: number;
  progressPercent?: number;
  totalVocabCount?: number;
  totalGrammarCount?: number;
  totalKanjiCount?: number;
  lessons: LessonSummaryDto[];
}

export interface CourseTreeDto {
  id: string;
  code: string;
  title: string;
  description: string;
  jlptLevel: JlptLevel;
  lessonCount: number;
  completedLessons: number;
  progressPercent: number;
  totalVocabCount?: number;
  totalGrammarCount?: number;
  totalKanjiCount?: number;
  units: UnitTreeDto[];
}

export interface VocabItemDto {
  id: string;
  dictEntryId?: string | null;
  word: string;
  reading: string;
  meaningVi: string;
  partOfSpeech: string;
  jlptLevel: string;
  audioUrl?: string | null;
  exampleJp?: string | null;
  exampleVi?: string | null;
  inSrs?: boolean;
}

export interface KanjiEntryDto {
  character: string;
  hanViet?: string | null;
  meaningVi: string;
  meaningEn?: string | null;
  onyomi: string[];
  kunyomi: string[];
  strokeCount: number;
  radicals: string[];
  radical?: string | null;
  jlptLevel?: string | null;
  grade?: number | null;
  svgPathKey?: string;
  svgUrl?: string | null;
  strokePathsCount?: number;
  hasStrokePaths?: boolean;
  inSrs?: boolean;
}

export type KanjiSummaryDto = KanjiEntryDto;

export interface GrammarExampleDto {
  jp: string;
  reading?: string;
  vi: string;
}

export interface GrammarPointDto {
  id: string;
  slug: string;
  title: string;
  structure: string;
  meaningVi: string;
  explanationVi: string;
  jlptLevel: string;
  examplesJson?: GrammarExampleDto[];
  examples?: GrammarExampleDto[];
  inSrs?: boolean;
}

export interface LessonNavLinkDto {
  id: string;
  title: string;
  unitTitle?: string;
}

export interface QuizQuestionDto {
  id: string;
  prompt: string;
  options: string[];
  correctOptionIndex: number;
  explanationVi?: string;
}

export interface LessonDetailDto {
  id: string;
  slug?: string | null;
  title: string;
  lessonType: string;
  estimatedMinutes: number;
  sortOrder?: number;
  unitSlug?: string | null;
  course: {
    id: string;
    code: string;
    title: string;
    jlptLevel: JlptLevel;
  };
  unit: {
    id: string;
    slug?: string | null;
    title: string;
    description: string;
  };
  progress: {
    status: string;
    quizScore?: number | null;
    completedAt?: string | null;
  };
  prevLesson?: LessonNavLinkDto | null;
  nextLesson?: LessonNavLinkDto | null;
  vocab: VocabItemDto[];
  kanji: KanjiEntryDto[];
  grammar: GrammarPointDto[];
  quiz: QuizQuestionDto[];
}

export type CourseSearchType = 'all' | 'vocab' | 'grammar';

export interface CourseSearchItemDto {
  itemType: 'vocab' | 'grammar';
  id: string;
  title: string;
  reading?: string | null;
  structure?: string | null;
  meaningVi: string;
  partOfSpeech?: string | null;
  lessonId: string;
  lessonTitle: string;
  unitId: string;
  unitTitle: string;
}

export interface CourseSearchResponseDto {
  total: number;
  page?: number;
  limit?: number;
  items: CourseSearchItemDto[];
}

export interface ExportLessonSrsPayload {
  deckId?: string;
  deckName?: string;
  includeTypes?: ('vocab' | 'kanji' | 'grammar')[];
}

export interface ExportLessonSrsResponseDto {
  deckId: string;
  deckName: string;
  createdDeck: boolean;
  addedCount: number;
  skippedCount: number;
}

export interface LessonCompletePayload {
  answers?: number[];
  addToSrs?: boolean;
  selectedItemIds?: string[];
}

export interface LessonQuizAnswerResultDto {
  id: string;
  selectedOptionIndex: number | null;
  correctOptionIndex: number;
  isCorrect: boolean;
  explanationVi: string;
}

export interface LessonCompleteResultDto {
  lessonId: string;
  passed: boolean;
  status: string;
  quizScore: number;
  correctCount: number;
  totalQuestions: number;
  results?: LessonQuizAnswerResultDto[];
  xpEarned: number;
  streakUpdated?: boolean;
  currentStreak: number;
  srsCardsCreated: number;
}

// Dictionary
export interface DictEntryDto {
  id: string;
  jmdictSeq?: number | null;
  lemma: string;
  reading: string;
  romaji: string;
  kanjiForms?: string[];
  kanaForms?: string[];
  partOfSpeech: string[];
  meaningsVi: string[];
  meaningsEn?: string[];
  jlptLevel?: string | null;
  frequencyRank?: number | null;
}

export interface DictStatsDto {
  dictCount: number;
  kanjiCount: number;
  withViCount: number;
  withStrokePathsCount: number;
  withHanVietCount?: number;
}

export interface DictSearchResponseDto {
  items: DictEntryDto[];
  kanji?: KanjiEntryDto[];
  total?: number;
  limit?: number;
}

export interface DictLookupResponseDto {
  lemma: string;
  entry: DictEntryDto | null;
  matches: DictEntryDto[];
  componentKanji: KanjiEntryDto[];
}

export interface KanjiDetailDto extends KanjiEntryDto {
  strokePaths?: string[];
  relatedWords?: DictEntryDto[];
  exampleWords?: DictEntryDto[];
}

export interface EnrichComponentMatchDto {
  id?: string;
  lemma: string;
  reading?: string;
  meaningsVi: string[];
  meaningsEn?: string[];
  jlptLevel?: string | null;
}

export interface EnrichTermResponseDto {
  surface: string;
  lemma: string;
  reading: string;
  surfaceReading?: string;
  pos?: string | null;
  jlptLevel?: string | null;
  dictFound: boolean;
  dictEntryId?: string | null;
  meaningsVi: string[];
  meaningsEn?: string[];
  componentMatches?: EnrichComponentMatchDto[];
  componentKanji?: KanjiEntryDto[];
  enrichmentSource?: string;
}

// SRS FSRS-5
export interface SrsDeckDto {
  id: string;
  name: string;
  isDefault: boolean;
  requestRetention: number;
  sourceType?: string | null;
  sourceRefId?: string | null;
  cardCount?: number;
  dueCount?: number;
  newCount?: number;
  learningCount?: number;
  reviewCount?: number;
  leechCount?: number;
  createdAt?: string;
}

export interface CreateSrsDeckPayload {
  name: string;
  requestRetention?: number;
}

export interface UpdateSrsDeckPayload {
  name?: string;
  requestRetention?: number;
}

export type DeleteSrsDeckMode = 'move' | 'delete_cards';

export interface DeleteSrsDeckOptions {
  mode?: DeleteSrsDeckMode;
  targetDeckId?: string;
}

export interface DeleteSrsDeckResponseDto {
  deleted: boolean;
  id: string;
  movedCardsCount?: number;
  deletedCardsCount?: number;
  targetDeckId?: string | null;
}

export interface MoveSrsCardsPayload {
  cardIds: string[];
  targetDeckId: string;
}

export interface MoveSrsCardsResponseDto {
  movedCount: number;
  targetDeckId: string;
  targetDeckName?: string;
}

export interface IntervalPreviewOption {
  rating?: SrsRating;
  scheduledDays: number;
  intervalMinutes?: number;
  due?: string;
  nextState?: SrsCardState;
  label: string;
  labelVi?: string;
}

export type IntervalPreviewsMap =
  | Record<'1' | '2' | '3' | '4', IntervalPreviewOption>
  | Record<'again' | 'hard' | 'good' | 'easy', IntervalPreviewOption>
  | IntervalPreviewOption[];

export interface SrsCardDto {
  id: string;
  deckId: string;
  sourceType: string;
  sourceRefId?: string | null;
  frontText: string;
  reading?: string | null;
  meaningVi: string;
  contextSentence?: string | null;
  audioUrl?: string | null;
  tags?: string[];
  state: SrsCardState;
  due: string;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  lastReview?: string | null;
  isLeech: boolean;
  isSuspended: boolean;
  createdAt?: string;
  intervalPreviews?: IntervalPreviewsMap;
}

export interface SrsDueResponseDto {
  cards: SrsCardDto[];
  counts: {
    total: number;
    learning: number;
    relearning: number;
    review: number;
    new: number;
  };
  summary: {
    totalDue: number;
    newRemainingToday: number;
    learningCount: number;
    reviewCount: number;
    newCount: number;
  };
}

export interface SrsReviewResultDto {
  cardId: string;
  stateAfter: SrsCardState;
  nextDue: string;
  scheduledDays: number;
  stability: number;
  difficulty: number;
  isLeech: boolean;
  gamification?: {
    xpEarned: number;
    streakUpdated: boolean;
    currentStreak: number;
  };
}

export interface SrsForecastDay {
  date: string;
  label?: string;
  dueCount: number;
  count?: number;
}

export interface SrsStatsDto {
  totalCards: number;
  dueNow: number;
  dueCount?: number;
  reviewedToday: number;
  todayReviews?: number;
  trueRetentionRate: number | null;
  byState: {
    new: number;
    learning: number;
    review: number;
    relearning: number;
  };
  stateCounts?: {
    new: number;
    learning: number;
    review: number;
    relearning: number;
  };
  leechCount: number;
  suspendedCount: number;
  forecast7Days: SrsForecastDay[];
  forecast?: SrsForecastDay[];
  decks?: SrsDeckDto[];
}

export interface CreateSrsCardPayload {
  deckId?: string;
  sourceType?: string;
  sourceRefId?: string;
  frontText: string;
  reading?: string;
  meaningVi: string;
  contextSentence?: string;
  audioUrl?: string;
  tags?: string[];
}

export type CreateSrsCardDto = CreateSrsCardPayload;

export interface UpdateSrsCardPayload {
  frontText?: string;
  reading?: string | null;
  meaningVi?: string;
  contextSentence?: string | null;
  audioUrl?: string | null;
  tags?: string[];
  isSuspended?: boolean;
  deckId?: string;
}

export type UpdateSrsCardDto = UpdateSrsCardPayload;

// Smart Reading, Listening & Shadowing Studio
export interface ReadingTokenDto extends AnalyzedToken {
  dict_entry_id?: string | null;
}

export interface ReadingSentenceDto extends Omit<AnalyzedSentence, 'tokens'> {
  tokens: ReadingTokenDto[];
  meaningVi?: string | null;
}

export interface UserReadingProgressDto {
  status: 'not_started' | 'started' | 'completed' | string;
  savedWordsCount: number;
  lastPositionMs?: number;
  shadowingCount: number;
  completedAt?: string | null;
}

export interface ReadingArticleSummaryDto {
  id: string;
  title: string;
  titleVi: string;
  jlptLevel: JlptLevel | string;
  topic: string;
  contentFormat: 'article' | 'dialogue' | string;
  audioUrl?: string | null;
  wordCount: number;
  sentenceCount?: number;
  durationMs?: number | null;
  isPublished?: boolean;
  createdAt?: string;
  userProgress?: UserReadingProgressDto | null;
}

export interface ReadingArticleDetailDto extends ReadingArticleSummaryDto {
  rawContent: string;
  tokensJson?: ReadingTokenDto[] | unknown;
  sentencesJson: ReadingSentenceDto[];
  isPreview?: boolean;
}

export interface ReadingAnalyzeResultDto {
  targetLevel?: JlptLevel | string;
  sentences: ReadingSentenceDto[];
  wordCount: number;
  word_count?: number;
}

export interface CreateShadowingLogPayload {
  mode: ShadowingMode;
  playbackRate?: number;
  sentencesPracticed: number;
  durationSeconds: number;
  transcriptMatchAvg?: number;
  lastPositionMs?: number;
}

export interface ReadingGamificationResultDto {
  xpEarned: number;
  totalXp?: number;
  streakUpdated?: boolean;
  currentStreak?: number;
  longestStreak?: number;
}

export interface ShadowingLogItemDto {
  id: string | number;
  articleId: string;
  mode: ShadowingMode | string;
  playbackRate: number;
  sentencesPracticed: number;
  durationSeconds: number;
  transcriptMatchAvg?: number | null;
  practicedAt: string;
  article?: {
    id: string;
    title: string;
    titleVi: string;
    jlptLevel: string;
    contentFormat: string;
  };
}

export interface ShadowingLogResultDto {
  log?: ShadowingLogItemDto;
  userProgress?: UserReadingProgressDto;
  xpEarned?: number;
  currentStreak?: number;
  gamification?: ReadingGamificationResultDto;
}

export interface ReadingCompleteResultDto {
  articleId?: string;
  status?: string;
  alreadyCompleted?: boolean;
  completedAt?: string | null;
  userProgress?: UserReadingProgressDto;
  xpEarned?: number;
  currentStreak?: number;
  gamification?: ReadingGamificationResultDto;
}

export interface ShadowingStatsDto {
  totalSessions: number;
  totalDurationSeconds: number;
  totalSentencesPracticed: number;
  avgTranscriptMatch?: number | null;
  weeklyDurationSeconds?: number;
  weeklySessions?: number;
  byLevel?: Record<string, { sessions: number; durationSeconds: number }>;
  recentLogs?: ShadowingLogItemDto[];
}

// JLPT Mock Exam Engine
export type ExamMode = 'strict' | 'practice';
export type ExamSectionType = 'vocab_kanji' | 'grammar_reading' | 'listening' | string;
export type ExamSkillTag = 'kanji' | 'vocab' | 'grammar' | 'reading' | 'listening' | string;

export interface ExamSectionSummaryDto {
  id: string;
  sectionType: ExamSectionType;
  title: string;
  durationMinutes: number;
  maxScore: number;
  sortOrder: number;
  sectionAudioUrl?: string | null;
  questionCount?: number;
}

export interface ExamLatestAttemptSummaryDto {
  id: string;
  examId?: string;
  mode: ExamMode | string;
  status: 'in_progress' | 'submitted' | string;
  startedAt: string;
  submittedAt?: string | null;
  scoreSection1?: number | null;
  scoreSection2?: number | null;
  scoreSection3?: number | null;
  totalScore?: number | null;
  isPassed?: boolean | null;
  answeredCount?: number;
  xpEarned?: number | null;
}

export interface ExamListItemDto {
  id: string;
  slug?: string | null;
  title: string;
  jlptLevel: JlptLevel | string;
  totalDurationMinutes: number;
  passTotalScore: number;
  passSectionMinScore: number;
  isPublished?: boolean;
  sectionCount?: number;
  questionCount?: number;
  sections: ExamSectionSummaryDto[];
  latestAttempt?: ExamLatestAttemptSummaryDto | null;
  inProgressAttempt?: ExamLatestAttemptSummaryDto | null;
  createdAt?: string;
}

export interface ExamDiagnosticSectionDto {
  sectionId: string;
  sectionType: ExamSectionType;
  title: string;
  sortOrder?: number;
  score: number;
  maxScore: number;
  minScore?: number;
  correctCount: number;
  totalCount: number;
  passedMin: boolean;
}

export interface ExamDiagnosticSkillStatDto {
  correct: number;
  total: number;
  accuracy: number;
}

export interface ExamDiagnosticDto {
  passed: boolean;
  totalScore: number;
  maxTotalScore?: number;
  passTotalScore: number;
  passSectionMinScore: number;
  failedSectionMin: boolean;
  failedSections?: number[];
  correctCount?: number;
  totalCount?: number;
  sections: ExamDiagnosticSectionDto[];
  skills: Record<string, ExamDiagnosticSkillStatDto>;
}

export interface ExamMyAttemptDto extends ExamLatestAttemptSummaryDto {
  examId: string;
  examSlug?: string | null;
  examTitle?: string;
  jlptLevel?: JlptLevel | string;
  passTotalScore?: number;
  passSectionMinScore?: number;
  failedSectionMin?: boolean;
  questionCount?: number;
  diagnosticJson?: ExamDiagnosticDto | null;
  exam?: {
    id: string;
    slug?: string | null;
    title: string;
    jlptLevel: JlptLevel | string;
    totalDurationMinutes?: number;
    passTotalScore?: number;
    passSectionMinScore?: number;
  };
}

export interface ExamQuestionDto {
  id: string;
  sectionId?: string;
  skillTag: ExamSkillTag;
  mondai?: string | null;
  mondaiInstruction?: string | null;
  promptText: string;
  passageText?: string | null;
  imageUrl?: string | null;
  audioUrl?: string | null;
  audioStartMs?: number | null;
  audioEndMs?: number | null;
  optionsJson: string[];
  options?: string[];
  weight?: number;
  sortOrder: number;
}

export interface ExamSavedAnswerDto {
  questionId: string;
  selectedOptionIndex: number | null;
  audioPlayedCount?: number;
}

export interface ExamSectionWithQuestionsDto extends ExamSectionSummaryDto {
  questions: ExamQuestionDto[];
}

export interface ExamMetaDto {
  id: string;
  slug?: string | null;
  title: string;
  jlptLevel: JlptLevel | string;
  totalDurationMinutes: number;
  passTotalScore: number;
  passSectionMinScore: number;
}

export interface ExamStartResponseDto {
  resumed?: boolean;
  attempt: ExamLatestAttemptSummaryDto;
  exam: ExamMetaDto;
  sections: ExamSectionWithQuestionsDto[];
  savedAnswers: ExamSavedAnswerDto[];
}

export interface SaveExamAnswersPayload {
  answers: Array<{
    questionId: string;
    selectedOptionIndex?: number | null;
    audioPlayedCount?: number;
  }>;
}

export interface SaveExamAnswersResponseDto {
  attemptId?: string;
  savedCount?: number;
  totalAnsweredCount?: number;
  savedAt?: string;
}

export interface ExamSubmitResponseDto {
  attemptId?: string;
  examId?: string;
  status?: string;
  alreadySubmitted?: boolean;
  submittedAt?: string;
  scoreSection1?: number;
  scoreSection2?: number;
  scoreSection3?: number;
  totalScore?: number;
  isPassed?: boolean;
  diagnosticJson?: ExamDiagnosticDto | null;
  gamification?: {
    xpEarned: number;
    totalXp?: number;
    streakUpdated?: boolean;
    currentStreak?: number;
    longestStreak?: number;
  };
}

export interface ExamResultQuestionDto extends ExamQuestionDto {
  selectedOptionIndex: number | null;
  correctOptionIndex: number;
  isCorrect: boolean;
  explanationVi: string;
  listeningScriptJson?: unknown;
  audioPlayedCount?: number;
  exportedToSrs?: boolean;
}

export interface ExamResultSectionDto extends ExamSectionSummaryDto {
  score?: number;
  correctCount?: number;
  totalCount?: number;
  passedMin?: boolean;
  questions: ExamResultQuestionDto[];
}

export interface ExamResultResponseDto {
  attempt: ExamLatestAttemptSummaryDto & { diagnosticJson?: ExamDiagnosticDto | null };
  exam: ExamMetaDto;
  diagnosticJson?: ExamDiagnosticDto | null;
  diagnostic?: ExamDiagnosticDto | null;
  missedCount?: number;
  exportableMissedCount?: number;
  sections: ExamResultSectionDto[];
  xpEarned?: number;
}

export interface ExamExportSrsResponseDto {
  deckId?: string;
  addedCount: number;
  skippedCount: number;
  totalMissed?: number;
}

// Exam Word Notes & Per-Exam Flashcard Export
export interface ExamNotesLinkedDeckDto {
  id: string;
  name: string;
  cardCount: number;
  dueCount: number;
}

export interface ExamNoteDto {
  id: string;
  examId: string;
  attemptId?: string | null;
  questionId?: string | null;
  questionLabel?: string | null;
  sectionSortOrder?: number | null;
  questionSortOrder?: number | null;
  surfaceText: string;
  normalizedText: string;
  lemma?: string | null;
  reading?: string | null;
  meaningVi?: string | null;
  contextSentence?: string | null;
  userNote?: string | null;
  pos?: string | null;
  jlptLevel?: string | null;
  srsCardId?: string | null;
  explanationHint?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExamNotesListResponseDto {
  examId: string;
  examSlug?: string | null;
  examTitle: string;
  linkedDeck: ExamNotesLinkedDeckDto | null;
  notes: ExamNoteDto[];
}

export interface CreateExamNoteDto {
  surfaceText: string;
  attemptId?: string;
  questionId?: string;
  lemma?: string;
  reading?: string;
  meaningVi?: string;
  contextSentence?: string;
  userNote?: string;
  autoEnrich?: boolean;
}

export interface CreateExamNoteResponseDto {
  created: boolean;
  note: ExamNoteDto;
}

export interface EnrichExamNotesResponseDto {
  enrichedCount: number;
  notes: ExamNoteDto[];
}

export interface UpdateExamNoteDto {
  surfaceText?: string;
  lemma?: string | null;
  reading?: string | null;
  meaningVi?: string | null;
  contextSentence?: string | null;
  userNote?: string | null;
}

export interface ExportExamNoteItemOverrideDto {
  noteId: string;
  frontText?: string;
  reading?: string | null;
  meaningVi?: string | null;
  contextSentence?: string | null;
}

export interface ExportExamNotesSrsDto {
  noteIds?: string[];
  deckId?: string;
  deckName?: string;
  updateExisting?: boolean;
  allowEmptyMeaning?: boolean;
  items?: ExportExamNoteItemOverrideDto[];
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

// ======================================================
// Sprint 6: AI Tutor (Roleplay SSE, Writing Lab, Explain)
// ======================================================

export type AiServiceMode = 'live' | 'demo_mock';

export interface AiScenarioDto {
  id?: string;
  code: string;
  title: string;
  descriptionVi: string;
  jlptLevel: JlptLevel | string;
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
  tone: 'basic' | 'polite' | 'advanced' | string;
  toneLabelVi?: string;
  tone_label_vi?: string;
  jp: string;
  reading?: string;
  vi: string;
}

export interface AiSessionDto {
  id: string;
  scenarioId?: string | null;
  scenarioCode?: string | null;
  scenarioTitle?: string | null;
  persona?: string | null;
  jlptLevel: JlptLevel | string;
  status: string;
  turnCount: number;
  createdAt: string;
  endedAt?: string | null;
  scenario?: {
    id?: string;
    slug?: string;
    code?: string;
    titleVi?: string;
    title?: string;
    aiRoleName?: string;
    persona?: string;
  } | null;
}

export interface AiMessageDto {
  id: string;
  sessionId?: string;
  sender?: 'user' | 'assistant' | string;
  role?: 'user' | 'assistant' | string;
  contentJp?: string;
  content?: string;
  replyVi?: string | null;
  translationVi?: string | null;
  tokensJson?: ReadingTokenDto[] | null;
  suggestedReplies?: AiSuggestedReplyDto[] | null;
  suggestionsJson?: AiSuggestedReplyDto[] | null;
  usedSuggestionStyle?: string | null;
  tokenUsage?: number;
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

export type AiWritingDiffCategory =
  | 'particle'
  | 'conjugation'
  | 'vocab'
  | 'keigo'
  | 'naturalness'
  | 'orthography'
  | string;

export interface AiWritingDiffDto {
  original: string;
  corrected: string;
  reasonVi: string;
  category: AiWritingDiffCategory;
}

export interface AiWritingGradeResponseDto {
  originalText: string;
  correctedText: string;
  score: number;
  diffs: AiWritingDiffDto[];
  overallFeedbackVi: string;
  tokensJson?: ReadingTokenDto[] | null;
  mode: AiServiceMode | string;
  cached: boolean;
  quota?: AiQuotaDto;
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
  tokensJson?: ReadingTokenDto[] | null;
  mode: AiServiceMode | string;
  cached: boolean;
  quota?: AiQuotaDto;
}

// ======================================================
// Sprint 6: Gamification (Leaderboard, Badges, Heatmap)
// ======================================================

export interface LeaderboardEntryDto {
  rank: number;
  userId: string;
  displayName: string;
  jlptTarget: JlptLevel | string;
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
  earnedAt?: string | null;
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

// ======================================================
// Sprint 6: Admin CMS
// ======================================================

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
  jlptTarget?: JlptLevel | string | null;
  targetLevel?: JlptLevel | string | null;
  isActive: boolean;
  streakDays?: number;
  currentStreak?: number;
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
  slug?: string | null;
  title: string;
  jlptLevel: JlptLevel | string;
  isPublished: boolean;
  sectionCount: number;
  questionCount: number;
  attemptCount: number;
  createdAt?: string;
}

export interface AdminReadingDto {
  id: string;
  title: string;
  titleVi?: string | null;
  jlptLevel: JlptLevel | string;
  topic?: string | null;
  contentFormat?: string | null;
  sourceType?: string | null;
  sentenceCount: number;
  wordCount?: number;
  isPublished?: boolean;
  createdAt: string;
}
