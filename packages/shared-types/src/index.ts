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
