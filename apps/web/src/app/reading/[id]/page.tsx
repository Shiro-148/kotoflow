'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { memo, type MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  Flame,
  Headphones,
  Loader2,
  Lock,
  LogIn,
  MessageCircle,
  Mic,
  Pause,
  Play,
  Repeat,
  Save,
  Sparkles,
  Square,
  Timer,
  Type,
  User,
  Volume2,
} from 'lucide-react';
import { useRegisterAssistantContext } from '@/components/assistant/assistant-provider';
import { useAuth } from '@/components/auth-provider';
import {
  FuriganaToken,
  ReadingWordLookupPanel,
  type SelectedReadingWord,
} from '@/components/furigana-token';
import { JlptBadge } from '@/components/ui-helpers';
import { ApiError, readingApi, resolveMediaUrl } from '@/lib/api';
import type {
  AssistantContextPayload,
  FuriganaMode,
  JlptLevel,
  ReadingSentenceDto,
  ReadingTokenDto,
  ShadowingMode,
} from '@/lib/types';

function toJlptLevel(raw?: string | null): JlptLevel | undefined {
  if (raw === 'N5' || raw === 'N4' || raw === 'N3' || raw === 'N2') return raw;
  return undefined;
}

const SPEED_OPTIONS = [0.75, 0.85, 1.0, 1.25] as const;

const FURIGANA_OPTIONS: { value: FuriganaMode; label: string }[] = [
  { value: 'above_level', label: 'Thông minh' },
  { value: 'all', label: 'Tất cả' },
  { value: 'off', label: 'Ẩn' },
];

const SHADOWING_MODES: { value: ShadowingMode; label: string; hint: string }[] = [
  { value: 'continuous', label: 'Liên tục', hint: 'Phát xuyên suốt, tự động tô sáng từng câu' },
  { value: 'loop', label: 'Lặp câu', hint: 'Lặp lại câu đang chọn giữa start_ms và end_ms' },
  {
    value: 'echo',
    label: 'Echo (Dừng-Nhại)',
    hint: 'Phát 1 câu rồi tự dừng 1.2x thời lượng để bạn nhại lại',
  },
];

interface BrowserSpeechRecognitionEvent {
  results: {
    length: number;
    [index: number]: {
      isFinal?: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const totalSec = Math.floor(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function normalizeJapaneseForMatch(text: string): string {
  return text
    .replace(/[\s、。！？「」『』（）()・…,.!?：:]/g, '')
    .trim();
}

/**
 * Character-bigram Dice similarity (0-100%) for Web Speech API transcript vs active Japanese sentence.
 */
function computeTranscriptSimilarity(target: string, spoken: string): number {
  const a = normalizeJapaneseForMatch(target);
  const b = normalizeJapaneseForMatch(spoken);
  if (!a || !b) return 0;
  if (a === b) return 100;
  if (a.length < 2 || b.length < 2) {
    let matches = 0;
    for (const ch of b) {
      if (a.includes(ch)) matches += 1;
    }
    return Math.min(100, Math.round((matches / Math.max(a.length, b.length)) * 100));
  }

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i += 1) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) ?? 0) + 1);
  }
  let overlap = 0;
  for (let i = 0; i < b.length - 1; i += 1) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) ?? 0;
    if (count > 0) {
      overlap += 1;
      bigramsA.set(bg, count - 1);
    }
  }
  const totalBigrams = a.length - 1 + (b.length - 1);
  return Math.min(100, Math.round((2 * overlap * 100) / Math.max(1, totalBigrams)));
}

interface SentenceRecording {
  url: string;
  transcript?: string;
  similarity?: number;
}

interface EchoSession {
  sentenceIdx: number;
  deadline: number;
  totalMs: number;
}

const DEFAULT_WAVEFORM = [18, 28, 42, 24, 52, 36, 22, 46, 30, 56, 34, 24, 44, 28, 38, 20];

const EchoCountdownBar = memo(function EchoCountdownBar({
  echoSession,
  onCancel,
}: {
  echoSession: EchoSession;
  onCancel: () => void;
}) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const labelRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    const { deadline, totalMs } = echoSession;
    const safeTotal = Math.max(1, totalMs);

    const tick = () => {
      const left = Math.max(0, deadline - Date.now());
      const ratio = Math.max(0, Math.min(1, left / safeTotal));
      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${ratio.toFixed(4)})`;
      }
      if (labelRef.current) {
        labelRef.current.textContent = `${(left / 1000).toFixed(1)}s`;
      }
      if (left > 0) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [echoSession]);

  return (
    <div className="kf-fade-rise mt-3 rounded-xl border border-[#1E293B] bg-white px-3.5 py-2 dark:border-[#5C5349] dark:bg-[#1D1A17]">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold text-[#92400E] dark:text-amber-300">
        <span className="tabular-nums">
          ⏳ Dừng chờ nhại (Câu {echoSession.sentenceIdx + 1}):{' '}
          <span ref={labelRef}>{(echoSession.totalMs / 1000).toFixed(1)}s</span>
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="text-[11px] font-bold text-[#57534E] underline hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:text-[#F3EFE6]"
        >
          Dừng đếm
        </button>
      </div>
      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full border border-[#1E293B] bg-[#FCF9F0] dark:border-[#5C5349] dark:bg-[#26221E]">
        <div
          ref={barRef}
          className="h-full w-full origin-left bg-[#FACC15] will-change-transform"
          style={{ transform: 'scaleX(1)' }}
        />
      </div>
    </div>
  );
});

const EchoSentenceBadge = memo(function EchoSentenceBadge({ deadline }: { deadline: number }) {
  const labelRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const update = () => {
      const left = Math.max(0, deadline - Date.now());
      if (labelRef.current) {
        labelRef.current.textContent = `${(left / 1000).toFixed(1)}s`;
      }
    };
    update();
    const id = window.setInterval(update, 100);
    return () => window.clearInterval(id);
  }, [deadline]);

  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[#1E293B] bg-white px-2 py-0.5 text-[10px] font-extrabold tabular-nums text-[#92400E] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-amber-300">
      ⏳ Dừng chờ nhại: <span ref={labelRef}>{Math.max(0, (deadline - Date.now()) / 1000).toFixed(1)}s</span>
    </span>
  );
});

interface ReadingSentenceRowProps {
  sentence: ReadingSentenceDto;
  sIdx: number;
  isActive: boolean;
  isPlayingActive: boolean;
  isRecordingActive: boolean;
  isPlayingMyVoiceActive: boolean;
  echoDeadline: number | null;
  recording: SentenceRecording | undefined;
  furiganaMode: FuriganaMode;
  userLevel: string;
  showTranslations: boolean;
  hasAudio: boolean;
  selectedTokenKey: string | null;
  onSeekSentence: (idx: number, shouldPlay: boolean) => void;
  onSelectWord: (token: ReadingTokenDto, sentence: ReadingSentenceDto, sentenceIdx: number) => void;
  onPlaySample: () => void;
  onToggleMic: () => void;
  onPlayMyVoice: () => void;
  mobileBarRefs: MutableRefObject<(HTMLSpanElement | null)[]>;
}

const ReadingSentenceRow = memo(function ReadingSentenceRow({
  sentence,
  sIdx,
  isActive,
  isPlayingActive,
  isRecordingActive,
  isPlayingMyVoiceActive,
  echoDeadline,
  recording,
  furiganaMode,
  userLevel,
  showTranslations,
  hasAudio,
  selectedTokenKey,
  onSeekSentence,
  onSelectWord,
  onPlaySample,
  onToggleMic,
  onPlayMyVoice,
  mobileBarRefs,
}: ReadingSentenceRowProps) {
  const hasRec = Boolean(recording);
  const translation = sentence.meaning_vi || sentence.meaningVi || null;

  const handleSelectToken = useCallback(
    (clicked: ReadingTokenDto) => {
      onSelectWord(clicked, sentence, sIdx);
    },
    [onSelectWord, sentence, sIdx],
  );

  return (
    <div
      onClick={() => onSeekSentence(sIdx, false)}
      className={`kf-cv-row cursor-pointer rounded-xl border px-3 py-3 transition-[background-color,border-color] duration-150 sm:px-4 sm:py-3.5 ${
        isActive
          ? 'border-[#1E293B] border-l-4 border-l-[#1E293B] bg-[#FEF3C7] dark:border-[#FACC15]/70 dark:border-l-[#FACC15] dark:bg-[#2D2516]'
          : 'border-[#EFE8D5] bg-[#FCF9F0]/60 hover:border-[#1E293B]/40 hover:bg-[#FEF9E7]/70 dark:border-[#36302A] dark:bg-[#26221E]/75 dark:hover:border-[#5C5349] dark:hover:bg-[#2F2A24]'
      }`}
    >
      {/* Sentence meta row */}
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
          <span className="rounded-md border border-[#1E293B]/30 bg-white px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#57534E] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#B5AEA4]">
            #{sIdx + 1}
          </span>
          {sentence.speaker && (
            <span className="rounded-md border border-[#1E293B] bg-[#FBF2D5] px-2 py-0.5 text-[11px] font-extrabold text-[#92400E] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-amber-300">
              {sentence.speaker}
            </span>
          )}
          {isPlayingActive && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#1E293B] bg-[#FACC15] px-2 py-0.5 text-[10px] font-extrabold text-[#1E293B] dark:border-[#5C5349]">
              Đang Shadowing &raquo;
            </span>
          )}
          {echoDeadline !== null && <EchoSentenceBadge deadline={echoDeadline} />}
          {hasRec && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#065F46] bg-[#D1FAE5] px-2 py-0.5 text-[10px] font-extrabold text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/60 dark:text-emerald-300">
              <Mic className="h-2.5 w-2.5 shrink-0" />
              Đã ghi âm
              {typeof recording?.similarity === 'number' ? ` (${recording.similarity}%)` : ''}
            </span>
          )}
        </div>

        {typeof sentence.start_ms === 'number' && typeof sentence.end_ms === 'number' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSeekSentence(sIdx, true);
            }}
            title="Nghe từ câu này"
            className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-[#1E293B]/30 bg-white px-2.5 py-1 font-mono text-[10px] font-bold text-[#57534E] transition-colors duration-150 hover:border-[#1E293B] hover:bg-[#FACC15] hover:text-[#1E293B] sm:min-h-0 sm:px-2 sm:py-0.5 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#B5AEA4] dark:hover:border-[#FACC15] dark:hover:bg-[#FACC15] dark:hover:text-[#1E293B]"
          >
            <Play className="h-2.5 w-2.5 fill-current" />
            {formatClock(sentence.start_ms / 1000)}
          </button>
        )}
      </div>

      {/* Interactive Furigana Sentence Body */}
      <p className="jp-furigana break-words text-[17px] font-medium text-[#1E293B] sm:text-[19px] dark:text-[#F3EFE6]">
        {Array.isArray(sentence.tokens) && sentence.tokens.length > 0
          ? sentence.tokens.map((tok, tIdx) => {
              const isTokSelected = selectedTokenKey === `${tok.surface}\0${tok.lemma}`;
              return (
                <FuriganaToken
                  key={`${sIdx}-${tIdx}`}
                  token={tok}
                  furiganaMode={furiganaMode}
                  userLevel={userLevel}
                  isSelected={isTokSelected}
                  onSelect={handleSelectToken}
                />
              );
            })
          : sentence.text}
      </p>

      {/* Optional Vietnamese Translation */}
      {showTranslations && translation && (
        <p
          className="mt-2 break-words border-t border-[#1E293B]/10 pt-2 text-xs font-medium leading-relaxed text-[#57534E] dark:border-[#36302A] dark:text-[#B5AEA4]"
          style={{ fontFamily: 'var(--font-sans)' }}
        >
          {translation}
        </p>
      )}

      {/* Mobile/Tablet Quick Per-Sentence Shadowing Controls on Active Sentence */}
      {isActive && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#1E293B]/15 pt-2.5 lg:hidden dark:border-[#36302A]"
          style={{ fontFamily: 'var(--font-sans)' }}
        >
          <button
            type="button"
            onClick={onPlaySample}
            disabled={!hasAudio}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border-[1.25px] border-[#1E293B] bg-[#E0F2FE] px-3 py-1.5 text-xs font-extrabold text-[#075985] transition-colors duration-150 hover:bg-[#BAE6FD] disabled:opacity-40 dark:border-sky-700/60 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/60"
          >
            <Volume2 className="h-3.5 w-3.5 shrink-0" />
            Nghe câu
          </button>

          <button
            type="button"
            onClick={onToggleMic}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border-[1.25px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-colors duration-150 dark:border-[#5C5349] ${
              isRecordingActive
                ? 'bg-[#DC2626] text-white'
                : 'bg-white text-[#1E293B] hover:bg-[#FEE2E2] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-red-950/50 dark:hover:text-red-300'
            }`}
          >
            {isRecordingActive ? (
              <>
                <Square className="h-3 w-3 fill-white" />
                Dừng ghi
              </>
            ) : (
              <>
                <Mic className="h-3.5 w-3.5 shrink-0 text-[#DC2626] dark:text-red-400" />
                Ghi âm nhại giọng
              </>
            )}
          </button>

          {hasRec && (
            <button
              type="button"
              onClick={onPlayMyVoice}
              className={`inline-flex min-h-[40px] items-center gap-1 rounded-xl border-[1.25px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-colors duration-150 ${
                isPlayingMyVoiceActive
                  ? 'bg-[#059669] text-white dark:border-emerald-400/60'
                  : 'bg-[#D1FAE5] text-[#065F46] hover:bg-[#A7F3D0] dark:border-emerald-700/60 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60'
              }`}
            >
              <User className="h-3.5 w-3.5 shrink-0" />
              {isPlayingMyVoiceActive ? 'Đang phát...' : 'Nghe lại'}
            </button>
          )}

          {isRecordingActive && (
            <div
              className="inline-flex h-8 items-end gap-[2px] overflow-hidden rounded-lg border border-[#DC2626]/40 bg-white px-2 py-1 dark:border-red-700/60 dark:bg-[#1D1A17]"
              aria-label="Sóng âm thanh đang ghi"
            >
              {DEFAULT_WAVEFORM.slice(0, 12).map((baseHeight, idx) => (
                <span
                  key={idx}
                  ref={(el) => {
                    mobileBarRefs.current[idx] = el;
                  }}
                  className="h-full w-[3px] origin-bottom rounded-full bg-[#DC2626] will-change-transform dark:bg-red-400"
                  style={{ transform: `scaleY(${(baseHeight / 100).toFixed(3)})` }}
                />
              ))}
            </div>
          )}

          {!isRecordingActive && typeof recording?.similarity === 'number' && (
            <span
              className={`inline-flex min-h-[28px] items-center rounded-full border border-[#1E293B] px-2.5 py-0.5 text-[11px] font-extrabold ${
                recording.similarity >= 75
                  ? 'bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : recording.similarity >= 45
                    ? 'bg-[#FEF3C7] text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300'
                    : 'bg-[#FEE2E2] text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300'
              }`}
            >
              Độ khớp: {recording.similarity}%
            </span>
          )}
        </div>
      )}
    </div>
  );
});

export default function ReadingStudioPage() {
  const params = useParams<{ id: string }>();
  const articleId = typeof params?.id === 'string' ? params.id : '';
  const { user, isAuthenticated, isLoading: authLoading, refreshUser } = useAuth();
  const queryClient = useQueryClient();

  // Reader appearance controls
  const [furiganaMode, setFuriganaMode] = useState<FuriganaMode>('above_level');
  const [fontStyle, setFontStyle] = useState<'sans' | 'mincho'>('sans');
  const [showTranslations, setShowTranslations] = useState(true);

  // Audio & Shadowing controls
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const myVoiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const scrubInputRef = useRef<HTMLInputElement | null>(null);
  const currentTimeLabelRef = useRef<HTMLSpanElement | null>(null);
  const currentTimeSecRef = useRef(0);
  const lastClockSecRef = useRef(-1);
  const isScrubbingRef = useRef(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [shadowingMode, setShadowingMode] = useState<ShadowingMode>('continuous');
  const [activeSentenceIdx, setActiveSentenceIdx] = useState(0);
  const [audioLoadError, setAudioLoadError] = useState<string | null>(null);

  // Echo mode pause state (deadline-driven so countdown never re-renders the reading canvas)
  const [echoSession, setEchoSession] = useState<EchoSession | null>(null);
  const echoTimeoutRef = useRef<number | null>(null);
  const sampleStopMsRef = useRef<number | null>(null);
  const echoTriggeredIdxRef = useRef<number | null>(null);

  // Mic Recording & A/B Comparison state (waveform bars driven directly via DOM refs in rAF)
  const [isRecording, setIsRecording] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [recordings, setRecordings] = useState<Record<number, SentenceRecording>>({});
  const [isPlayingMyVoice, setIsPlayingMyVoice] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');

  const controllerBarRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const mobileBarRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const waveformRafRef = useRef<number | null>(null);
  const speechRecRef = useRef<BrowserSpeechRecognition | null>(null);
  const transcriptDraftRef = useRef<string>('');
  const recordingSentenceIdxRef = useRef<number>(0);
  const recordedUrlsRef = useRef<Map<number, string>>(new Map());
  const unmountedRef = useRef<boolean>(false);
  const micStartingRef = useRef<boolean>(false);

  // Session progress tracking (sessionSeconds driven via ref/DOM to avoid 1-Hz full-page re-renders)
  const [practicedSet, setPracticedSet] = useState<number[]>([]);
  const sessionSecondsRef = useRef(0);
  const sessionSecondsLabelRef = useRef<HTMLElement | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'info' | 'error'; message: string } | null>(
    null,
  );

  // Word Lookup selection
  const [selectedWord, setSelectedWord] = useState<SelectedReadingWord | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  // Sync user's preferred Furigana mode
  useEffect(() => {
    if (user?.furiganaMode) {
      setFuriganaMode(user.furiganaMode);
    }
  }, [user?.furiganaMode]);

  const articleQuery = useQuery({
    queryKey: ['reading', 'article', articleId, user?.id ?? 'guest'],
    queryFn: () => readingApi.getArticle(articleId),
    enabled: Boolean(articleId) && !authLoading,
  });

  const article = articleQuery.data;
  const isGuestPreview = Boolean(article?.isPreview);
  const loginReturnHref = `/login?next=/reading/${encodeURIComponent(articleId)}`;

  const assistantContext = useMemo<AssistantContextPayload | null>(() => {
    if (!article) return null;
    return {
      pageType: 'reading',
      title: article.title,
      level: toJlptLevel(article.jlptLevel),
      sectionName: article.topic || undefined,
      passage: article.rawContent ? article.rawContent.slice(0, 1500) : undefined,
    };
  }, [article]);

  useRegisterAssistantContext(assistantContext);

  const sentences: ReadingSentenceDto[] = useMemo(() => {
    if (!article) return [];
    if (Array.isArray(article.sentencesJson) && article.sentencesJson.length > 0) {
      return article.sentencesJson;
    }
    // Graceful fallback if sentencesJson is empty
    const fallbackTokens: ReadingTokenDto[] = Array.isArray(article.tokensJson)
      ? (article.tokensJson as ReadingTokenDto[])
      : [
          {
            surface: article.rawContent,
            lemma: article.rawContent,
            reading: '',
            pos: 'noun',
            jlpt_level: null,
            ruby_segments: [{ text: article.rawContent, furigana: null }],
          },
        ];
    return [
      {
        index: 0,
        text: article.rawContent,
        meaning_vi: article.titleVi,
        start_ms: null,
        end_ms: null,
        tokens: fallbackTokens,
      },
    ];
  }, [article]);

  const resolvedAudioUrl = useMemo(
    () => resolveMediaUrl(article?.audioUrl),
    [article?.audioUrl],
  );

  const activeSentence = sentences[activeSentenceIdx] ?? sentences[0] ?? null;
  const activeRecording = recordings[activeSentenceIdx] ?? null;

  const markSentencePracticed = useCallback((idx: number) => {
    setPracticedSet((prev) => (prev.includes(idx) ? prev : [...prev, idx]));
  }, []);

  const syncScrubDisplay = useCallback((sec: number, forceInput = false) => {
    const safeSec = Number.isFinite(sec) && sec >= 0 ? sec : 0;
    currentTimeSecRef.current = safeSec;
    if ((forceInput || !isScrubbingRef.current) && scrubInputRef.current) {
      scrubInputRef.current.value = String(safeSec);
    }
    const wholeSec = Math.floor(safeSec);
    if (wholeSec !== lastClockSecRef.current) {
      lastClockSecRef.current = wholeSec;
      if (currentTimeLabelRef.current) {
        currentTimeLabelRef.current.textContent = formatClock(safeSec);
      }
    }
  }, []);

  const resetWaveformBars = useCallback(() => {
    const cBars = controllerBarRefs.current;
    const mBars = mobileBarRefs.current;
    for (let i = 0; i < DEFAULT_WAVEFORM.length; i += 1) {
      const transformVal = `scaleY(${(DEFAULT_WAVEFORM[i] / 100).toFixed(3)})`;
      const cEl = cBars[i];
      if (cEl) cEl.style.transform = transformVal;
      if (i < 12) {
        const mEl = mBars[i];
        if (mEl) mEl.style.transform = transformVal;
      }
    }
  }, []);

  const clearEchoTimer = useCallback(() => {
    if (echoTimeoutRef.current !== null) {
      window.clearTimeout(echoTimeoutRef.current);
      echoTimeoutRef.current = null;
    }
    setEchoSession(null);
  }, []);

  // Keep refs fresh for audio & memoized row callbacks
  const shadowingModeRef = useRef(shadowingMode);
  shadowingModeRef.current = shadowingMode;
  const activeSentenceIdxRef = useRef(activeSentenceIdx);
  activeSentenceIdxRef.current = activeSentenceIdx;
  const sentencesRef = useRef(sentences);
  sentencesRef.current = sentences;
  const playbackRateRef = useRef(playbackRate);
  playbackRateRef.current = playbackRate;
  const resolvedAudioUrlRef = useRef(resolvedAudioUrl);
  resolvedAudioUrlRef.current = resolvedAudioUrl;
  const isRecordingRef = useRef(isRecording);
  isRecordingRef.current = isRecording;
  const isPlayingMyVoiceRef = useRef(isPlayingMyVoice);
  isPlayingMyVoiceRef.current = isPlayingMyVoice;
  const recordingsRef = useRef(recordings);
  recordingsRef.current = recordings;

  // Apply playbackRate to <audio> and reset scrub indicator when switching articles
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, resolvedAudioUrl]);

  useEffect(() => {
    lastClockSecRef.current = -1;
    syncScrubDisplay(0, true);
  }, [resolvedAudioUrl, syncScrubDisplay]);

  // Dismiss mobile bottom sheet with Escape key
  useEffect(() => {
    if (!mobileSheetOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileSheetOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileSheetOpen]);

  // Accumulate active practice seconds via ref + DOM text (0 React re-renders per second)
  const isEchoActive = Boolean(echoSession);
  useEffect(() => {
    if (!isPlaying && !isEchoActive && !isRecording) return;
    const id = window.setInterval(() => {
      sessionSecondsRef.current += 1;
      if (sessionSecondsLabelRef.current) {
        sessionSecondsLabelRef.current.textContent = `${sessionSecondsRef.current}s`;
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [isPlaying, isEchoActive, isRecording]);

  // Clean up mic, voice playback, timers, and blob URLs on unmount
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (echoTimeoutRef.current !== null) {
        window.clearTimeout(echoTimeoutRef.current);
      }
      if (waveformRafRef.current !== null) {
        cancelAnimationFrame(waveformRafRef.current);
        waveformRafRef.current = null;
      }
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      mediaRecorderRef.current = null;
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => undefined);
        audioCtxRef.current = null;
      }
      if (myVoiceAudioRef.current) {
        myVoiceAudioRef.current.onended = null;
        myVoiceAudioRef.current.onpause = null;
        try {
          myVoiceAudioRef.current.pause();
          myVoiceAudioRef.current.currentTime = 0;
          myVoiceAudioRef.current.src = '';
        } catch {
          // ignore
        }
        myVoiceAudioRef.current = null;
      }
      recordedUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      recordedUrlsRef.current.clear();
    };
  }, []);

  // Seek audio to a specific sentence (referentially stable for React.memo sentence rows)
  const seekToSentence = useCallback(
    (idx: number, shouldPlay = false) => {
      const target = sentencesRef.current[idx];
      if (!target) return;
      clearEchoTimer();
      sampleStopMsRef.current = null;
      echoTriggeredIdxRef.current = null;
      setActiveSentenceIdx(idx);
      markSentencePracticed(idx);

      const audio = audioRef.current;
      if (audio && typeof target.start_ms === 'number') {
        const targetSec = target.start_ms / 1000;
        audio.currentTime = targetSec;
        syncScrubDisplay(targetSec, true);
        if (shouldPlay) {
          audio.playbackRate = playbackRateRef.current;
          void audio.play().catch(() => undefined);
        }
      }
    },
    [clearEchoTimer, markSentencePracticed, syncScrubDisplay],
  );

  const startEchoPause = useCallback(
    (sentenceIdx: number, startMs: number, endMs: number) => {
      clearEchoTimer();
      const rawDuration = Math.max(0, endMs - startMs);
      const waitMs = Math.max(2000, Math.round(rawDuration * 1.2));
      const deadline = Date.now() + waitMs;
      markSentencePracticed(sentenceIdx);

      setEchoSession({
        sentenceIdx,
        deadline,
        totalMs: waitMs,
      });

      echoTimeoutRef.current = window.setTimeout(() => {
        echoTimeoutRef.current = null;
        setEchoSession(null);
        const nextIdx = sentenceIdx + 1;
        const all = sentencesRef.current;
        if (nextIdx < all.length) {
          const nextSentence = all[nextIdx];
          setActiveSentenceIdx(nextIdx);
          echoTriggeredIdxRef.current = null;
          const audio = audioRef.current;
          if (audio && typeof nextSentence.start_ms === 'number') {
            const nextSec = nextSentence.start_ms / 1000;
            audio.currentTime = nextSec;
            syncScrubDisplay(nextSec, true);
            void audio.play().catch(() => undefined);
          }
        } else {
          // Reached end of article
          echoTriggeredIdxRef.current = null;
        }
      }, waitMs);
    },
    [clearEchoTimer, markSentencePracticed, syncScrubDisplay],
  );

  // Main <audio> timeupdate handler powering Continuous, Loop, Echo, and Sample playback
  // Scrub bar & clock are synced via DOM refs so audio playback triggers 0 unnecessary React re-renders
  const handleAudioTimeUpdate = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const nowSec = audio.currentTime;
    const nowMs = nowSec * 1000;
    syncScrubDisplay(nowSec);

    // 1. Single-sentence sample playback ([Nghe mẫu])
    if (sampleStopMsRef.current !== null && nowMs >= sampleStopMsRef.current - 30) {
      audio.pause();
      sampleStopMsRef.current = null;
      return;
    }

    const list = sentencesRef.current;
    if (list.length === 0) return;
    const mode = shadowingModeRef.current;
    const curIdx = activeSentenceIdxRef.current;
    const curSentence = list[curIdx];

    if (mode === 'loop') {
      if (
        curSentence &&
        typeof curSentence.start_ms === 'number' &&
        typeof curSentence.end_ms === 'number'
      ) {
        if (nowMs >= curSentence.end_ms - 30) {
          markSentencePracticed(curIdx);
          const loopStartSec = curSentence.start_ms / 1000;
          audio.currentTime = loopStartSec;
          syncScrubDisplay(loopStartSec, true);
          if (audio.paused) {
            void audio.play().catch(() => undefined);
          }
        }
      }
      return;
    }

    if (mode === 'echo') {
      if (
        curSentence &&
        typeof curSentence.start_ms === 'number' &&
        typeof curSentence.end_ms === 'number'
      ) {
        if (nowMs >= curSentence.end_ms - 30 && echoTriggeredIdxRef.current !== curIdx) {
          echoTriggeredIdxRef.current = curIdx;
          audio.pause();
          startEchoPause(curIdx, curSentence.start_ms, curSentence.end_ms);
        }
      }
      return;
    }

    // Continuous mode: auto-highlight sentence matching current timestamp
    for (let i = 0; i < list.length; i += 1) {
      const s = list[i];
      if (typeof s.start_ms === 'number' && typeof s.end_ms === 'number') {
        if (nowMs >= s.start_ms && nowMs <= s.end_ms) {
          if (i !== curIdx) {
            setActiveSentenceIdx(i);
            markSentencePracticed(i);
          }
          break;
        }
      }
    }
  }, [markSentencePracticed, startEchoPause, syncScrubDisplay]);

  function togglePlayPause() {
    const audio = audioRef.current;
    if (!audio || !resolvedAudioUrl) return;
    sampleStopMsRef.current = null;

    if (echoSession) {
      clearEchoTimer();
      return;
    }

    if (audio.paused) {
      const cur = sentences[activeSentenceIdx];
      if (
        (shadowingMode === 'loop' || shadowingMode === 'echo') &&
        cur &&
        typeof cur.start_ms === 'number' &&
        typeof cur.end_ms === 'number'
      ) {
        const nowMs = audio.currentTime * 1000;
        if (nowMs < cur.start_ms || nowMs >= cur.end_ms - 50) {
          const startSec = cur.start_ms / 1000;
          audio.currentTime = startSec;
          syncScrubDisplay(startSec, true);
        }
        echoTriggeredIdxRef.current = null;
      }
      markSentencePracticed(activeSentenceIdx);
      audio.playbackRate = playbackRate;
      void audio.play().catch(() => {
        setAudioLoadError('Trình duyệt chặn tự động phát hoặc tệp âm thanh không sẵn sàng.');
      });
    } else {
      audio.pause();
    }
  }

  const handlePlaySampleSentence = useCallback(() => {
    const audio = audioRef.current;
    const curIdx = activeSentenceIdxRef.current;
    const curSentence = sentencesRef.current[curIdx] ?? sentencesRef.current[0] ?? null;
    if (!audio || !resolvedAudioUrlRef.current || !curSentence) return;
    clearEchoTimer();
    if (myVoiceAudioRef.current && !myVoiceAudioRef.current.paused) {
      myVoiceAudioRef.current.pause();
      setIsPlayingMyVoice(false);
    }

    if (typeof curSentence.start_ms === 'number' && typeof curSentence.end_ms === 'number') {
      sampleStopMsRef.current = curSentence.end_ms;
      const startSec = curSentence.start_ms / 1000;
      audio.currentTime = startSec;
      syncScrubDisplay(startSec, true);
      audio.playbackRate = playbackRateRef.current;
      markSentencePracticed(curIdx);
      void audio.play().catch(() => undefined);
    } else {
      // Fallback: play from current time
      audio.playbackRate = playbackRateRef.current;
      void audio.play().catch(() => undefined);
    }
  }, [clearEchoTimer, markSentencePracticed, syncScrubDisplay]);

  const handlePlayMyVoice = useCallback(() => {
    const curRec = recordingsRef.current[activeSentenceIdxRef.current];
    if (!curRec?.url) return;
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    clearEchoTimer();

    if (isPlayingMyVoiceRef.current && myVoiceAudioRef.current) {
      myVoiceAudioRef.current.pause();
      myVoiceAudioRef.current.currentTime = 0;
      setIsPlayingMyVoice(false);
      return;
    }

    const player = myVoiceAudioRef.current || new Audio();
    myVoiceAudioRef.current = player;
    player.src = curRec.url;
    player.onended = () => {
      if (!unmountedRef.current) setIsPlayingMyVoice(false);
    };
    player.onpause = () => {
      if (!unmountedRef.current) setIsPlayingMyVoice(false);
    };
    setIsPlayingMyVoice(true);
    void player.play().catch(() => {
      if (!unmountedRef.current) setIsPlayingMyVoice(false);
    });
  }, [clearEchoTimer]);

  const stopMicCapture = useCallback(() => {
    if (waveformRafRef.current !== null) {
      cancelAnimationFrame(waveformRafRef.current);
      waveformRafRef.current = null;
    }
    try {
      speechRecRef.current?.stop();
    } catch {
      // ignore
    }
    speechRecRef.current = null;

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;

    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }

    if (!unmountedRef.current) {
      setIsRecording(false);
      resetWaveformBars();
    }
  }, [resetWaveformBars]);

  const toggleMicRecording = useCallback(async () => {
    if (isRecordingRef.current) {
      stopMicCapture();
      return;
    }
    if (micStartingRef.current) {
      return;
    }

    setMicError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMicError(
        'Trình duyệt hiện tại không hỗ trợ ghi âm MediaRecorder. Bạn vẫn có thể luyện nghe cả 3 chế độ Shadowing.',
      );
      return;
    }

    // Pause audio sample while recording so mic captures cleanly
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    clearEchoTimer();

    micStartingRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (unmountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      mediaStreamRef.current = stream;

      const targetIdx = activeSentenceIdxRef.current;
      const targetText = sentencesRef.current[targetIdx]?.text || '';
      recordingSentenceIdxRef.current = targetIdx;
      transcriptDraftRef.current = '';
      setLiveTranscript('');

      // Live Web Audio API waveform analyser — drives DOM scaleY directly at 60fps (0 React re-renders)
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtxCtor) {
        const audioCtx = new AudioCtxCtor();
        audioCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        const updateWave = () => {
          if (unmountedRef.current) {
            waveformRafRef.current = null;
            return;
          }
          analyser.getByteFrequencyData(dataArray);
          const cBars = controllerBarRefs.current;
          const mBars = mobileBarRefs.current;
          for (let i = 0; i < 16; i += 1) {
            const val = dataArray[i] ?? 0;
            const scale = Math.max(0.18, Math.min(1, val / 255));
            const transformVal = `scaleY(${scale.toFixed(3)})`;
            const cEl = cBars[i];
            if (cEl) cEl.style.transform = transformVal;
            if (i < 12) {
              const mEl = mBars[i];
              if (mEl) mEl.style.transform = transformVal;
            }
          }
          waveformRafRef.current = requestAnimationFrame(updateWave);
        };
        waveformRafRef.current = requestAnimationFrame(updateWave);
      }

      // Optional Web Speech API (ja-JP) transcript capture
      const SpeechCtor = getSpeechRecognitionCtor();
      if (SpeechCtor) {
        try {
          const rec = new SpeechCtor();
          rec.lang = 'ja-JP';
          rec.continuous = true;
          rec.interimResults = true;
          rec.onresult = (event) => {
            if (unmountedRef.current) return;
            let combined = '';
            for (let i = 0; i < event.results.length; i += 1) {
              combined += event.results[i]?.[0]?.transcript || '';
            }
            transcriptDraftRef.current = combined.trim();
            setLiveTranscript(combined.trim());
          };
          rec.onerror = () => {
            // Silently ignore speech recognition errors; audio recording still succeeds
          };
          rec.start();
          speechRecRef.current = rec;
        } catch {
          // Ignore unsupported speech recognition init
        }
      }

      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      recorder.onstop = () => {
        if (unmountedRef.current || chunks.length === 0) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        const url = URL.createObjectURL(blob);
        const prevUrl = recordedUrlsRef.current.get(targetIdx);
        if (prevUrl) {
          if (myVoiceAudioRef.current && myVoiceAudioRef.current.src === prevUrl) {
            myVoiceAudioRef.current.pause();
            myVoiceAudioRef.current.src = '';
            setIsPlayingMyVoice(false);
          }
          URL.revokeObjectURL(prevUrl);
        }
        recordedUrlsRef.current.set(targetIdx, url);

        const spoken = transcriptDraftRef.current.trim();
        const similarity = spoken ? computeTranscriptSimilarity(targetText, spoken) : undefined;

        setRecordings((prev) => ({
          ...prev,
          [targetIdx]: {
            url,
            transcript: spoken || undefined,
            similarity,
          },
        }));
        markSentencePracticed(targetIdx);
      };

      recorder.start();
      setIsRecording(true);
    } catch (err) {
      if (!unmountedRef.current) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setMicError(
            'Bạn chưa cấp quyền Micro. Cả 3 chế độ nghe Shadowing (Liên tục / Lặp câu / Echo) vẫn hoạt động bình thường — hãy bật quyền Micro trên thanh địa chỉ nếu muốn ghi âm so sánh giọng.',
          );
        } else {
          setMicError(
            'Không tìm thấy thiết bị Micro khả dụng. Bạn vẫn có thể sử dụng đầy đủ 3 chế độ nghe Shadowing.',
          );
        }
      }
      stopMicCapture();
    } finally {
      micStartingRef.current = false;
    }
  }, [clearEchoTimer, markSentencePracticed, stopMicCapture]);

  const handleToggleMic = useCallback(() => {
    void toggleMicRecording();
  }, [toggleMicRecording]);

  // Save Shadowing Log mutation
  const saveShadowingMutation = useMutation({
    mutationFn: () => {
      const similarities = Object.values(recordings)
        .map((r) => r.similarity)
        .filter((v): v is number => typeof v === 'number');
      const avgPercent =
        similarities.length > 0
          ? similarities.reduce((sum, n) => sum + n, 0) / similarities.length
          : null;
      const avgMatchRatio =
        avgPercent !== null
          ? Number(Math.min(1, Math.max(0, avgPercent / 100)).toFixed(3))
          : undefined;

      return readingApi.logShadowing(articleId, {
        mode: shadowingMode,
        playbackRate,
        sentencesPracticed: Math.max(1, practicedSet.length),
        durationSeconds: Math.max(5, sessionSecondsRef.current),
        transcriptMatchAvg: avgMatchRatio,
        lastPositionMs: Math.max(0, Math.round(currentTimeSecRef.current * 1000)),
      });
    },
    onSuccess: (res) => {
      const xp = res.gamification?.xpEarned ?? res.xpEarned ?? 0;
      const streak = res.gamification?.currentStreak ?? res.currentStreak;
      setToast({
        type: 'success',
        message: `Đã lưu phiên Shadowing! +${xp} XP${
          typeof streak === 'number' ? ` · Chuỗi ${streak} ngày` : ''
        }`,
      });
      sessionSecondsRef.current = 0;
      if (sessionSecondsLabelRef.current) {
        sessionSecondsLabelRef.current.textContent = '0s';
      }
      void queryClient.invalidateQueries({ queryKey: ['reading'] });
      void refreshUser();
    },
    onError: (err) => {
      setToast({
        type: 'error',
        message:
          err instanceof ApiError
            ? err.message
            : 'Vui lòng đăng nhập để lưu phiên luyện Shadowing.',
      });
    },
  });

  // Complete Article mutation
  const completeArticleMutation = useMutation({
    mutationFn: () => readingApi.completeArticle(articleId),
    onSuccess: (res) => {
      const xp = res.gamification?.xpEarned ?? res.xpEarned ?? 0;
      const streak = res.gamification?.currentStreak ?? res.currentStreak;
      setToast({
        type: 'success',
        message: res.alreadyCompleted
          ? 'Bài đọc này đã được ghi nhận hoàn thành trước đó!'
          : `Chúc mừng hoàn thành bài đọc! +${xp} XP${
              typeof streak === 'number' ? ` · Chuỗi ${streak} ngày` : ''
            }`,
      });
      void queryClient.invalidateQueries({ queryKey: ['reading'] });
      void refreshUser();
    },
    onError: (err) => {
      setToast({
        type: 'error',
        message:
          err instanceof ApiError
            ? err.message
            : 'Vui lòng đăng nhập để đánh dấu hoàn thành bài đọc.',
      });
    },
  });

  const handleSelectWord = useCallback(
    (token: ReadingTokenDto, sentence: ReadingSentenceDto, sentenceIdx: number) => {
      setSelectedWord({
        token,
        sentenceText: sentence.text,
        sentenceIndex: sentenceIdx,
        articleId,
      });
      setMobileSheetOpen(true);
    },
    [articleId],
  );

  const userLevel = user?.currentLevel || 'N5';
  const isCompleted = article?.userProgress?.status === 'completed';
  const hasAudio = Boolean(resolvedAudioUrl);
  const isMobileSheetVisible = mobileSheetOpen && Boolean(selectedWord);

  return (
    <div className="min-h-[calc(100dvh-4.1rem)] bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-6">
        {authLoading || articleQuery.isLoading ? (
          <div className="space-y-4">
            <div className="h-24 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white dark:border-[#36302A] dark:bg-[#2F2A24]" />
            <div className="h-36 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-[#FBF2D5] dark:border-[#36302A] dark:bg-[#26221E]" />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.45fr_1fr]">
              <div className="h-96 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white dark:border-[#36302A] dark:bg-[#2F2A24]" />
              <div className="h-80 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white dark:border-[#36302A] dark:bg-[#2F2A24]" />
            </div>
          </div>
        ) : articleQuery.error || !article ? (
          <div className="kf-card kf-shadow p-6 text-center sm:p-8">
            <h1 className="text-xl font-extrabold text-[#DC2626] dark:text-red-400">
              Không tìm thấy bài đọc
            </h1>
            <p className="mt-1 text-sm text-[#57534E] dark:text-[#B5AEA4]">
              Bài đọc không tồn tại hoặc máy chủ API hiện chưa phản hồi.
            </p>
            <Link
              href="/reading"
              className="kf-btn-ink mt-4 inline-flex min-h-[40px] items-center gap-2 px-4 py-2 text-xs font-extrabold"
            >
              <ArrowLeft className="h-4 w-4" />
              Quay lại thư viện bài đọc
            </Link>
          </div>
        ) : (
          <>
            {/* HEADER BAR */}
            <header className="mb-4 rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-3.5 shadow-[2px_2px_0_#1E293B] sm:p-5 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:shadow-[2px_2px_0_#070605]">
              <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href="/reading"
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FCF9F0] px-2.5 py-1 text-xs font-extrabold text-[#1E293B] hover:bg-[#FBF2D5] sm:min-h-0 dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
                    >
                      <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                      Thư viện
                    </Link>
                    <JlptBadge level={article.jlptLevel} prefix="JLPT " />
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#1E293B]/40 bg-[#FCF9F0] px-2.5 py-0.5 text-[11px] font-bold text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
                      {article.contentFormat === 'dialogue' ? (
                        <MessageCircle className="h-3 w-3 shrink-0 text-[#0369A1] dark:text-sky-400" />
                      ) : (
                        <FileText className="h-3 w-3 shrink-0 text-[#92400E] dark:text-amber-400" />
                      )}
                      {article.contentFormat === 'dialogue' ? 'Hội thoại' : 'Bài đọc'}
                    </span>
                    {isCompleted && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#065F46] bg-[#D1FAE5] px-2.5 py-0.5 text-[11px] font-extrabold text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3 shrink-0" />
                        Đã hoàn thành
                      </span>
                    )}
                  </div>

                  <h1 className="mt-2.5 break-words text-lg font-extrabold leading-snug text-[#1E293B] sm:text-2xl dark:text-[#F3EFE6]">
                    {article.title}
                  </h1>
                  <p className="mt-0.5 break-words text-sm font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                    {article.titleVi}
                  </p>
                </div>

                {/* Reading Display Controls: 3-Mode Furigana, Font Toggle, Vietnamese Translation Toggle */}
                <div className="flex flex-wrap items-center gap-2">
                  {/* Furigana Switch */}
                  <div className="flex w-full max-w-full flex-wrap items-center gap-1 rounded-xl border-[1.25px] border-[#1E293B] bg-[#FCF9F0] p-1 sm:w-auto dark:border-[#5C5349] dark:bg-[#26221E]">
                    <span className="px-1.5 text-[11px] font-extrabold text-[#57534E] dark:text-[#B5AEA4]">
                      Furigana:
                    </span>
                    {FURIGANA_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setFuriganaMode(opt.value)}
                        title={
                          opt.value === 'above_level'
                            ? `Ẩn Furigana từ <= ${userLevel}, hiện với từ khó hơn`
                            : opt.label
                        }
                        className={`min-h-[40px] flex-1 rounded-lg px-2 py-1.5 text-xs font-extrabold transition-colors duration-150 sm:min-h-0 sm:flex-none sm:px-2.5 sm:py-1 ${
                          furiganaMode === opt.value
                            ? 'bg-[#1E293B] text-white dark:bg-[#F3EFE6] dark:text-[#141210]'
                            : 'text-[#57534E] hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:text-[#F3EFE6]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {/* Font Toggle: Sans / Mincho */}
                  <button
                    type="button"
                    onClick={() => setFontStyle((f) => (f === 'sans' ? 'mincho' : 'sans'))}
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border-[1.25px] border-[#1E293B] bg-white px-3 py-1.5 text-xs font-extrabold text-[#1E293B] hover:bg-[#FBF2D5] sm:min-h-0 sm:flex-none dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
                  >
                    <Type className="h-3.5 w-3.5 shrink-0 text-[#92400E] dark:text-amber-400" />
                    <span>Font: {fontStyle === 'sans' ? 'Sans' : 'Mincho'}</span>
                  </button>

                  {/* Translation Toggle */}
                  <button
                    type="button"
                    onClick={() => setShowTranslations((v) => !v)}
                    className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border-[1.25px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-colors duration-150 sm:min-h-0 sm:flex-none dark:border-[#5C5349] ${
                      showTranslations
                        ? 'bg-[#FEF6D8] text-[#1E293B] dark:bg-[#2D2516] dark:text-[#FACC15]'
                        : 'bg-white text-[#57534E] hover:bg-[#FCF9F0] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24]'
                    }`}
                  >
                    {showTranslations ? (
                      <Eye className="h-3.5 w-3.5 shrink-0 text-[#92400E] dark:text-amber-400" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>Dịch Việt</span>
                  </button>
                </div>
              </div>
            </header>

            {/* TOAST NOTIFICATION */}
            {toast && (
              <div
                className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border-[1.5px] px-4 py-2.5 text-xs font-extrabold ${
                  toast.type === 'success'
                    ? 'border-[#065F46] bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : toast.type === 'error'
                      ? 'border-[#DC2626] bg-[#FEE2E2] text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300'
                      : 'border-[#1E293B] bg-[#FEF6D8] text-[#1E293B] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#F3EFE6]'
                }`}
              >
                <span className="flex min-w-0 flex-1 items-center gap-2 break-words">
                  {toast.type === 'success' ? (
                    <Flame className="h-4 w-4 shrink-0 text-[#EA580C] dark:text-amber-400" />
                  ) : toast.type === 'error' ? (
                    <AlertCircle className="h-4 w-4 shrink-0" />
                  ) : (
                    <Sparkles className="h-4 w-4 shrink-0" />
                  )}
                  <span>{toast.message}</span>
                </span>
                <div className="flex shrink-0 items-center gap-3">
                  {!isAuthenticated && toast.type === 'error' && (
                    <Link
                      href={`/login?next=/reading/${encodeURIComponent(articleId)}`}
                      className="underline"
                    >
                      Đăng nhập ngay
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => setToast(null)}
                    className="min-h-[32px] underline sm:min-h-0"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            )}

            {/* SHADOWING STUDIO CONTROLLER (Sticky on lg+ desktop, natural flow on mobile/tablet to preserve reading canvas) */}
            <section className="z-20 mb-6 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FBF2D5]/96 p-3.5 shadow-[2px_2px_0_#1E293B] backdrop-blur sm:p-4 lg:sticky lg:top-17 dark:border-[#5C5349] dark:bg-[#2D2516]/95 dark:shadow-[2px_2px_0_#070605]">
              {/* Hidden HTML5 Audio Element */}
              {resolvedAudioUrl && (
                <audio
                  ref={audioRef}
                  src={resolvedAudioUrl}
                  preload="metadata"
                  crossOrigin="anonymous"
                  onLoadedMetadata={(e) => {
                    const dur = e.currentTarget.duration;
                    if (Number.isFinite(dur)) setDurationSec(dur);
                    setAudioLoadError(null);
                  }}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onEnded={() => {
                    setIsPlaying(false);
                    sampleStopMsRef.current = null;
                  }}
                  onError={() =>
                    setAudioLoadError(
                      'Không tải được tệp âm thanh cho bài đọc này lúc này. Vui lòng thử tải lại trang.',
                    )
                  }
                  onTimeUpdate={handleAudioTimeUpdate}
                />
              )}

              {/* Row 1: Transport + Scrub Bar + Speed + Session Actions */}
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5 sm:gap-3">
                  <span className="inline-flex items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FACC15] px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#1E293B] dark:border-[#5C5349]">
                    <Headphones className="h-3.5 w-3.5 shrink-0" />
                    Shadowing Studio
                  </span>

                  <button
                    type="button"
                    onClick={togglePlayPause}
                    disabled={!resolvedAudioUrl}
                    className="kf-btn-ink inline-flex min-h-[40px] items-center gap-1.5 px-4 py-2 text-xs font-extrabold disabled:opacity-40"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        Tạm dừng
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Phát
                      </>
                    )}
                  </button>

                  {/* Scrub Bar & Clock (DOM-ref driven — 0 React re-renders during MP3 playback) */}
                  <div className="order-last flex w-full min-w-0 items-center gap-2.5 sm:order-none sm:w-auto sm:min-w-[180px] sm:flex-1">
                    <span
                      ref={currentTimeLabelRef}
                      className="shrink-0 font-mono text-xs font-bold tabular-nums text-[#1E293B] dark:text-[#F3EFE6]"
                    >
                      00:00
                    </span>
                    <input
                      ref={scrubInputRef}
                      type="range"
                      min={0}
                      max={durationSec || 100}
                      step={0.05}
                      defaultValue={0}
                      disabled={!resolvedAudioUrl || durationSec <= 0}
                      onPointerDown={() => {
                        isScrubbingRef.current = true;
                      }}
                      onPointerUp={() => {
                        isScrubbingRef.current = false;
                      }}
                      onPointerCancel={() => {
                        isScrubbingRef.current = false;
                      }}
                      onBlur={() => {
                        isScrubbingRef.current = false;
                      }}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        syncScrubDisplay(val, false);
                        if (audioRef.current) {
                          clearEchoTimer();
                          sampleStopMsRef.current = null;
                          audioRef.current.currentTime = val;
                        }
                      }}
                      aria-label="Thanh tua âm thanh"
                      className="h-2.5 min-w-0 flex-1 cursor-pointer accent-[#1E293B] disabled:opacity-40 sm:h-2 dark:accent-[#FACC15]"
                    />
                    <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-[#57534E] dark:text-[#B5AEA4]">
                      {formatClock(durationSec)}
                    </span>
                  </div>

                  {/* Playback Speed Selector */}
                  <div className="inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-xl border border-[#1E293B] bg-white p-0.5 sm:gap-1 dark:border-[#5C5349] dark:bg-[#1D1A17]">
                    {SPEED_OPTIONS.map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => setPlaybackRate(spd)}
                        className={`min-h-[36px] rounded-lg px-2 py-1 text-[11px] font-extrabold transition-colors duration-150 sm:min-h-0 ${
                          playbackRate === spd
                            ? 'bg-[#1E293B] text-[#FACC15] dark:bg-[#FACC15] dark:text-[#1E293B]'
                            : 'text-[#57534E] hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:text-[#F3EFE6]'
                        }`}
                      >
                        {spd.toFixed(spd === 1 ? 1 : 2).replace(/0$/, '')}x
                      </button>
                    ))}
                  </div>
                </div>

                {/* Persist Session & Complete Article Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => saveShadowingMutation.mutate()}
                    disabled={saveShadowingMutation.isPending}
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 py-1.5 text-xs font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B] hover:bg-[#FEF6D8] disabled:opacity-50 sm:min-h-0 sm:flex-none dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[2px_2px_0_#070605] dark:hover:bg-[#2F2A24]"
                  >
                    {saveShadowingMutation.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5 shrink-0 text-[#0369A1] dark:text-sky-400" />
                    )}
                    <span>Lưu phiên Shadowing</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => completeArticleMutation.mutate()}
                    disabled={completeArticleMutation.isPending}
                    className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold shadow-[2px_2px_0_#1E293B] transition-colors duration-150 disabled:opacity-50 sm:min-h-0 sm:flex-none dark:border-[#5C5349] dark:shadow-[2px_2px_0_#070605] ${
                      isCompleted
                        ? 'bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-[#FACC15] text-[#1E293B] hover:bg-[#FDE047]'
                    }`}
                  >
                    {completeArticleMutation.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{isCompleted ? 'Đã hoàn thành bài' : 'Hoàn thành bài đọc'}</span>
                  </button>
                </div>
              </div>

              {/* Row 2: 3 Shadowing Modes + Mic Recording & A/B Comparison */}
              <div className="mt-3 flex flex-col gap-3 border-t border-[#1E293B]/15 pt-3 lg:flex-row lg:items-center lg:justify-between dark:border-[#36302A]">
                {/* 3 Shadowing Modes */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[11px] font-extrabold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
                    Chế độ:
                  </span>
                  {SHADOWING_MODES.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      title={m.hint}
                      onClick={() => {
                        clearEchoTimer();
                        echoTriggeredIdxRef.current = null;
                        setShadowingMode(m.value);
                      }}
                      className={`inline-flex min-h-[40px] items-center gap-1 rounded-xl border-[1.25px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-colors duration-150 sm:min-h-0 sm:py-1 dark:border-[#5C5349] ${
                        shadowingMode === m.value
                          ? 'bg-[#1E293B] text-white dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                          : 'bg-white text-[#1E293B] hover:bg-[#FCF9F0] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                      }`}
                    >
                      {m.value === 'loop' && <Repeat className="h-3 w-3 shrink-0" />}
                      {m.value === 'echo' && <Timer className="h-3 w-3 shrink-0" />}
                      {m.label}
                    </button>
                  ))}
                </div>

                {/* Mic Recording + A/B Comparison + Live Waveform */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleMic}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border-[1.25px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-colors duration-150 sm:min-h-0 dark:border-[#5C5349] ${
                      isRecording
                        ? 'bg-[#DC2626] text-white'
                        : 'bg-white text-[#1E293B] hover:bg-[#FEE2E2] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-red-950/50 dark:hover:text-red-300'
                    }`}
                  >
                    {isRecording ? (
                      <>
                        <Square className="h-3 w-3 fill-white" />
                        Dừng ghi
                      </>
                    ) : (
                      <>
                        <Mic className="h-3.5 w-3.5 text-[#DC2626] dark:text-red-400" />
                        Ghi âm câu này
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handlePlaySampleSentence}
                    disabled={!resolvedAudioUrl}
                    title="Nghe lại duy nhất câu đang chọn"
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border-[1.25px] border-[#1E293B] bg-[#E0F2FE] px-3 py-1.5 text-xs font-extrabold text-[#075985] hover:bg-[#BAE6FD] disabled:opacity-40 sm:min-h-0 dark:border-sky-700/60 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/60"
                  >
                    <Volume2 className="h-3.5 w-3.5 shrink-0" />
                    Nghe mẫu
                  </button>

                  <button
                    type="button"
                    onClick={handlePlayMyVoice}
                    disabled={!activeRecording}
                    title={
                      activeRecording
                        ? 'Phát lại bản ghi âm giọng của bạn cho câu này'
                        : 'Hãy bấm Ghi âm câu này trước'
                    }
                    className={`inline-flex min-h-[40px] items-center gap-1 rounded-xl border-[1.25px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-colors duration-150 disabled:opacity-40 sm:min-h-0 ${
                      isPlayingMyVoice
                        ? 'bg-[#059669] text-white dark:border-emerald-400/60'
                        : 'bg-[#D1FAE5] text-[#065F46] hover:bg-[#A7F3D0] dark:border-emerald-700/60 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60'
                    }`}
                  >
                    <User className="h-3.5 w-3.5 shrink-0" />
                    {isPlayingMyVoice ? 'Đang phát...' : 'Giọng tôi'}
                  </button>

                  {/* Live Waveform Visualizer (DOM-ref scaleY in rAF — 0 React renders/sec) */}
                  <div
                    className="flex h-9 max-w-full items-end gap-[2px] overflow-hidden rounded-lg border border-[#1E293B]/30 bg-white px-2 py-1 sm:h-7 dark:border-[#5C5349] dark:bg-[#1D1A17]"
                    aria-label="Sóng âm thanh ghi âm"
                  >
                    {DEFAULT_WAVEFORM.map((baseHeight, idx) => (
                      <span
                        key={idx}
                        ref={(el) => {
                          controllerBarRefs.current[idx] = el;
                        }}
                        className={`h-full w-[3px] origin-bottom rounded-full will-change-transform transition-colors duration-150 ${
                          isRecording
                            ? 'bg-[#DC2626] dark:bg-red-400'
                            : 'bg-[#1E293B]/35 dark:bg-[#B5AEA4]/45'
                        }`}
                        style={{ transform: `scaleY(${(baseHeight / 100).toFixed(3)})` }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Echo Live Countdown Bar (GPU scaleX in isolated rAF component) */}
              {echoSession && (
                <EchoCountdownBar echoSession={echoSession} onCancel={clearEchoTimer} />
              )}

              {/* Live Speech Transcript / Similarity Feedback */}
              {(isRecording && liveTranscript) || activeRecording?.transcript ? (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1E293B]/25 bg-white px-3 py-1.5 text-xs dark:border-[#5C5349] dark:bg-[#1D1A17]">
                  <span className="min-w-0 break-words text-[#57534E] dark:text-[#B5AEA4]">
                    <strong className="text-[#1E293B] dark:text-[#F3EFE6]">
                      Nhận diện giọng (ja-JP):
                    </strong>{' '}
                    {isRecording ? liveTranscript : activeRecording?.transcript}
                  </span>
                  {!isRecording && typeof activeRecording?.similarity === 'number' && (
                    <span
                      className={`shrink-0 rounded-full border border-[#1E293B] px-2.5 py-0.5 text-[11px] font-extrabold ${
                        activeRecording.similarity >= 75
                          ? 'bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : activeRecording.similarity >= 45
                            ? 'bg-[#FEF3C7] text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300'
                            : 'bg-[#FEE2E2] text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300'
                      }`}
                    >
                      Độ khớp: {activeRecording.similarity}%
                    </span>
                  )}
                </div>
              ) : null}

              {/* Graceful Mic / Audio Warnings */}
              {isGuestPreview && !resolvedAudioUrl && !micError && !audioLoadError ? (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#1E293B]/25 bg-white px-3 py-2 text-xs font-semibold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6]">
                  <span className="flex min-w-0 flex-1 items-start gap-2 break-words">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#92400E] dark:text-amber-400" />
                    <span>
                      Bạn đang xem bản đọc thử — đăng nhập để mở khóa âm thanh bản xứ và trọn bộ Shadowing Studio.
                    </span>
                  </span>
                  <Link
                    href={loginReturnHref}
                    className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FACC15] px-2.5 py-1 text-[11px] font-extrabold text-[#1E293B] transition-colors duration-150 hover:bg-[#FDE047] dark:border-[#5C5349]"
                  >
                    <LogIn className="h-3 w-3 shrink-0" />
                    <span>Đăng nhập</span>
                  </Link>
                </div>
              ) : (micError || audioLoadError || !resolvedAudioUrl) && (
                <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-[#1E293B]/25 bg-white px-3 py-2 text-xs font-semibold text-[#92400E] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-amber-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626] dark:text-red-400" />
                  <span className="min-w-0 break-words">
                    {micError ||
                      audioLoadError ||
                      'Bài đọc này chưa có tệp âm thanh MP3 đồng bộ; bạn vẫn có thể đọc Furigana thông minh, tra từ 1-click và lưu thẻ SRS.'}
                  </span>
                </div>
              )}
            </section>

            {/* SPLIT READING PANE + DICTIONARY / SENTENCE MINING PANEL */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.45fr_1fr]">
              {/* LEFT: Reading Text Sentences */}
              <section className="min-w-0 rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-4 shadow-[2px_2px_0_#1E293B] sm:p-6 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:shadow-[2px_2px_0_#070605]">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE8D5] pb-3 dark:border-[#36302A]">
                  <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
                    Văn bản bài đọc ({sentences.length} câu · Đã chọn câu {activeSentenceIdx + 1})
                  </h2>
                  <span className="text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
                    Phiên này:{' '}
                    <strong className="text-[#1E293B] dark:text-[#F3EFE6]">
                      {practicedSet.length}
                    </strong>{' '}
                    câu ·{' '}
                    <strong
                      ref={sessionSecondsLabelRef}
                      className="tabular-nums text-[#1E293B] dark:text-[#F3EFE6]"
                    >
                      {sessionSecondsRef.current}s
                    </strong>
                  </span>
                </div>

                <div
                  className="space-y-3"
                  style={
                    fontStyle === 'mincho'
                      ? {
                          fontFamily:
                            "'Shippori Mincho', 'Hiragino Mincho ProN', 'Yu Mincho', 'MS PMincho', Georgia, serif",
                        }
                      : undefined
                  }
                >
                  {sentences.map((sentence, sIdx) => {
                    const isActive = sIdx === activeSentenceIdx;
                    const selectedTokenKey =
                      selectedWord?.sentenceIndex === sIdx
                        ? `${selectedWord.token.surface}\0${selectedWord.token.lemma}`
                        : null;
                    const echoDeadline =
                      echoSession && echoSession.sentenceIdx === sIdx ? echoSession.deadline : null;

                    return (
                      <ReadingSentenceRow
                        key={sentence.index ?? sIdx}
                        sentence={sentence}
                        sIdx={sIdx}
                        isActive={isActive}
                        isPlayingActive={isActive && isPlaying}
                        isRecordingActive={isActive && isRecording}
                        isPlayingMyVoiceActive={isActive && isPlayingMyVoice}
                        echoDeadline={echoDeadline}
                        recording={recordings[sIdx]}
                        furiganaMode={furiganaMode}
                        userLevel={userLevel}
                        showTranslations={showTranslations}
                        hasAudio={hasAudio}
                        selectedTokenKey={selectedTokenKey}
                        onSeekSentence={seekToSentence}
                        onSelectWord={handleSelectWord}
                        onPlaySample={handlePlaySampleSentence}
                        onToggleMic={handleToggleMic}
                        onPlayMyVoice={handlePlayMyVoice}
                        mobileBarRefs={mobileBarRefs}
                      />
                    );
                  })}
                </div>

                {/* Guest Preview Unlock Banner */}
                {isGuestPreview && (
                  <div className="mt-5 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FBF2D5] p-4 shadow-[3px_3px_0_#1E293B] sm:p-5 dark:border-[#5C5349] dark:bg-[#2D2516] dark:shadow-[3px_3px_0_#070605]">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E293B]/30 bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-[#92400E] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#FACC15]">
                          <Lock className="h-3 w-3 shrink-0" />
                          <span>
                            Bản đọc thử
                            {typeof article.sentenceCount === 'number' &&
                            article.sentenceCount > sentences.length
                              ? ` · ${sentences.length}/${article.sentenceCount} câu đầu`
                              : ` · ${sentences.length} câu đầu`}
                          </span>
                        </span>
                        <h3 className="text-sm font-extrabold text-[#1E293B] sm:text-base dark:text-[#F3EFE6]">
                          Đăng nhập để mở khóa toàn bộ bài đọc &amp; Shadowing Studio
                        </h3>
                        <p className="text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                          Mở khóa trọn vẹn đoạn văn, nghe âm thanh chuẩn bản xứ, luyện lặp câu Echo, ghi âm nhại giọng và lưu từ vựng vào bộ thẻ FSRS-5.
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-stretch">
                        <Link
                          href={loginReturnHref}
                          className="kf-btn-ink inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap px-4 py-2 text-xs font-extrabold sm:flex-none"
                        >
                          <LogIn className="h-3.5 w-3.5 shrink-0" />
                          <span>Đăng nhập ngay</span>
                        </Link>
                        <Link
                          href="/register"
                          className="kf-btn-outline inline-flex min-h-[40px] flex-1 items-center justify-center whitespace-nowrap px-4 py-2 text-xs font-extrabold sm:flex-none"
                        >
                          Đăng ký miễn phí
                        </Link>
                      </div>
                    </div>
                  </div>
                )}
              </section>

              {/* RIGHT: Dictionary Lookup & Sentence Mining Panel (Desktop sticky) */}
              <aside className="hidden min-w-0 lg:sticky lg:top-52 lg:block lg:self-start">
                <ReadingWordLookupPanel
                  selected={selectedWord}
                  onClose={() => setSelectedWord(null)}
                />
              </aside>
            </div>

            {/* Mobile Inline Lookup Panel */}
            <div className="mt-6 min-w-0 lg:hidden">
              <ReadingWordLookupPanel
                selected={selectedWord}
                onClose={() => {
                  setSelectedWord(null);
                  setMobileSheetOpen(false);
                }}
              />
            </div>

            {/* Mobile Dismissible Bottom Sheet (GPU translateY + backdrop opacity transition) */}
            <div
              className={`fixed inset-0 z-30 bg-[#1E293B]/35 backdrop-blur-[1px] transition-[opacity,visibility] duration-200 ease-out motion-reduce:transition-none lg:hidden dark:bg-black/70 ${
                isMobileSheetVisible
                  ? 'pointer-events-auto visible opacity-100'
                  : 'pointer-events-none invisible opacity-0'
              }`}
              onClick={() => setMobileSheetOpen(false)}
              aria-hidden="true"
            />
            <div
              role="dialog"
              aria-modal={isMobileSheetVisible || undefined}
              aria-hidden={!isMobileSheetVisible}
              aria-label="Tra từ điển nhanh"
              className={`fixed inset-x-0 bottom-0 z-40 max-h-[75dvh] overflow-y-auto overscroll-contain rounded-t-3xl border-t-2 border-[#1E293B] bg-[#FCF9F0] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(30,41,59,0.2)] transition-[transform,opacity,visibility] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform motion-reduce:transition-none lg:hidden dark:border-[#5C5349] dark:bg-[#141210] dark:shadow-[0_-8px_24px_rgba(0,0,0,0.55)] ${
                isMobileSheetVisible
                  ? 'pointer-events-auto visible translate-y-0 opacity-100'
                  : 'pointer-events-none invisible translate-y-full opacity-0'
              }`}
            >
              <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-[#1E293B]/25 dark:bg-[#5C5349]" />
              {selectedWord && (
                <ReadingWordLookupPanel
                  selected={selectedWord}
                  onClose={() => setMobileSheetOpen(false)}
                />
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
