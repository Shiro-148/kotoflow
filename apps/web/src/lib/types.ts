import type {
  AnalyzedSentence,
  AnalyzedToken,
  ApiEnvelope,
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
  unitId?: string;
  title: string;
  lessonType: string;
  estimatedMinutes: number;
  sortOrder: number;
  itemCount?: number;
  quizCount?: number;
  status: 'not_started' | 'in_progress' | 'completed' | string;
  quizScore?: number | null;
  completedAt?: string | null;
}

export interface UnitTreeDto {
  id: string;
  title: string;
  description: string;
  sortOrder: number;
  lessonCount?: number;
  completedLessons?: number;
  progressPercent?: number;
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
  onyomi: string[];
  kunyomi: string[];
  strokeCount: number;
  radicals: string[];
  jlptLevel?: string | null;
  svgPathKey?: string;
  inSrs?: boolean;
}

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
  title: string;
  lessonType: string;
  estimatedMinutes: number;
  sortOrder?: number;
  course: {
    id: string;
    code: string;
    title: string;
    jlptLevel: JlptLevel;
  };
  unit: {
    id: string;
    title: string;
    description: string;
  };
  progress: {
    status: string;
    quizScore?: number | null;
    completedAt?: string | null;
  };
  vocab: VocabItemDto[];
  kanji: KanjiEntryDto[];
  grammar: GrammarPointDto[];
  quiz: QuizQuestionDto[];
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

export interface DictLookupResponseDto {
  lemma: string;
  entry: DictEntryDto | null;
  matches: DictEntryDto[];
  componentKanji: KanjiEntryDto[];
}

export interface KanjiDetailDto extends KanjiEntryDto {
  exampleWords?: DictEntryDto[];
}

// SRS FSRS-5
export interface SrsDeckDto {
  id: string;
  name: string;
  isDefault: boolean;
  requestRetention: number;
  cardCount?: number;
  dueCount?: number;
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
}

export interface UpdateSrsCardPayload {
  frontText?: string;
  reading?: string | null;
  meaningVi?: string;
  contextSentence?: string | null;
  audioUrl?: string | null;
  isSuspended?: boolean;
  deckId?: string;
}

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
