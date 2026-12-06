export type JlptLevel = 'N5' | 'N4' | 'N3' | 'N2';

export type FuriganaMode = 'all' | 'above_level' | 'off';

export type SrsRating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy

export type SrsCardState = 0 | 1 | 2 | 3; // 0=New, 1=Learning, 2=Review, 3=Relearning

export type ShadowingMode = 'continuous' | 'loop' | 'echo';

export type SuggestedReplyStyle = 'basic' | 'polite' | 'natural_followup';

export interface RubySegment {
  text: string;
  furigana: string | null;
}

export interface AnalyzedToken {
  surface: string;
  lemma: string;
  reading: string;
  pos: string;
  jlpt_level: JlptLevel | 'N1' | null;
  ruby_segments: RubySegment[];
}

export interface AnalyzedSentence {
  index: number;
  text: string;
  meaning_vi?: string | null;
  speaker?: string | null;
  start_ms: number | null;
  end_ms: number | null;
  tokens: AnalyzedToken[];
}

export interface SuggestedReply {
  style: SuggestedReplyStyle;
  labelVi: string;
  textJp: string;
  tokens: AnalyzedToken[];
  meaningVi: string;
}

export interface ApiEnvelope<T> {
  success: boolean;
  data: T | null;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    timestamp: string;
  };
  error: {
    code: string;
    message: string;
    details?: unknown;
  } | null;
}

export type AssistantMascotId =
  | 'shiba'
  | 'neko'
  | 'piyo'
  | 'daruma'
  | 'kitsune'
  | 'custom';

export type AssistantVisibility = 'all' | 'study_only';

export type AssistantSize = 'sm' | 'md';

export type AssistantPosition = 'right' | 'left';

export interface AssistantConfig {
  enabled: boolean;
  mascot: AssistantMascotId;
  customAvatarDataUrl?: string | null;
  nickname?: string;
  visibility: AssistantVisibility;
  size: AssistantSize;
  position: AssistantPosition;
}

export type AssistantPageType =
  | 'exam_taking'
  | 'exam_review'
  | 'lesson'
  | 'reading'
  | 'general';

export interface AssistantContextPayload {
  pageType: AssistantPageType;
  title?: string;
  level?: JlptLevel;
  sectionName?: string;
  questionNumber?: number;
  questionPrompt?: string;
  passage?: string;
  options?: Array<{ key: string; text: string }>;
  userAnswer?: string | null;
  correctAnswer?: string | null;
  spoilerSafe?: boolean;
}

export interface AssistantChatHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantChatRequest {
  message: string;
  level?: JlptLevel;
  history?: AssistantChatHistoryItem[];
  context?: AssistantContextPayload;
}

export interface AssistantChatResponse {
  reply: string;
  suggestions: string[];
  spoilerProtected: boolean;
  aiMode: 'live' | 'demo';
  provider?: string;
  quota?: {
    used: number;
    limit: number;
    remaining: number;
  };
}
