'use client';

import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import {
  Bookmark,
  Clock,
  Headphones,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import type { ExamMode, ExamSectionWithQuestionsDto } from '@/lib/types';

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function shortSectionLabel(section: ExamSectionWithQuestionsDto, index: number): string {
  if (section.sectionType === 'vocab_kanji') return `Phần ${index + 1}: Từ vựng / Kanji`;
  if (section.sectionType === 'grammar_reading') return `Phần ${index + 1}: Ngữ pháp / Đọc`;
  if (section.sectionType === 'listening') return `Phần ${index + 1}: Nghe hiểu`;
  return `Phần ${index + 1}`;
}

/* -------------------------------------------------------------------------- */
/* 1. Isolated 1-Hz Exam Countdown Timer (0 parent re-renders per tick)       */
/* -------------------------------------------------------------------------- */

export interface ExamCountdownTimerProps {
  initialRemainingSeconds: number | null;
  deadlineMs?: number | null;
  isPaused?: boolean;
  onTimeUp: () => void;
  remainingSecondsRef?: MutableRefObject<number | null>;
}

export const ExamCountdownTimer = memo(function ExamCountdownTimer({
  initialRemainingSeconds,
  deadlineMs = null,
  isPaused = false,
  onTimeUp,
  remainingSecondsRef,
}: ExamCountdownTimerProps) {
  const hasDeadline = typeof deadlineMs === 'number' && Number.isFinite(deadlineMs);
  const [seconds, setSeconds] = useState<number | null>(() =>
    hasDeadline
      ? Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000))
      : initialRemainingSeconds,
  );
  const onTimeUpRef = useRef(onTimeUp);
  onTimeUpRef.current = onTimeUp;
  const firedTimeUpRef = useRef(false);

  // Sync whenever a new exam/attempt initializes its countdown
  useEffect(() => {
    const seeded = hasDeadline
      ? Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000))
      : initialRemainingSeconds;
    setSeconds(seeded);
    firedTimeUpRef.current = false;
    if (remainingSecondsRef) {
      remainingSecondsRef.current = seeded;
    }
  }, [initialRemainingSeconds, deadlineMs, hasDeadline, remainingSecondsRef]);

  // Derived boolean so the interval is created ONCE and torn down only when paused or finished
  const isRunning = !isPaused && seconds !== null && seconds > 0;

  useEffect(() => {
    if (!isRunning) return;

    if (hasDeadline && deadlineMs !== null) {
      const syncFromDeadline = () => {
        const next = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
        setSeconds((prev) => (prev === next ? prev : next));
        if (remainingSecondsRef) {
          remainingSecondsRef.current = next;
        }
      };

      syncFromDeadline();
      const timer = setInterval(syncFromDeadline, 500);
      const handleVisibilityChange = () => {
        if (document.visibilityState === 'visible') {
          syncFromDeadline();
        }
      };

      document.addEventListener('visibilitychange', handleVisibilityChange);
      window.addEventListener('focus', syncFromDeadline);

      return () => {
        clearInterval(timer);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        window.removeEventListener('focus', syncFromDeadline);
      };
    }

    const timer = setInterval(() => {
      setSeconds((prev) => {
        if (prev === null) return null;
        const next = prev <= 1 ? 0 : prev - 1;
        if (remainingSecondsRef) {
          remainingSecondsRef.current = next;
        }
        return next;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isRunning, hasDeadline, deadlineMs, remainingSecondsRef]);

  // Trigger onTimeUp cleanly outside state updater when countdown hits 00:00
  useEffect(() => {
    if (isPaused || seconds === null || seconds > 0) return;
    if (!firedTimeUpRef.current) {
      firedTimeUpRef.current = true;
      onTimeUpRef.current();
    }
  }, [seconds, isPaused]);

  const timerTone =
    seconds !== null && seconds <= 180
      ? 'border-[#DC2626] bg-[#FEE2E2] text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300'
      : seconds !== null && seconds <= 600
        ? 'border-[#D97706] bg-[#FEF3C7] text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300'
        : 'border-[#D6CEB8] bg-white text-[#1E293B] dark:border-[#36302A] dark:bg-[#1D1A17] dark:text-[#F3EFE6]';

  return (
    <div
      data-exam-timer="true"
      className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 py-1.5 font-mono text-xs font-extrabold tabular-nums transition-[background-color,border-color,color] duration-200 sm:px-3 sm:text-sm ${timerTone}`}
      title="Thời gian còn lại"
    >
      <Clock className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
      <span>{seconds !== null ? formatCountdown(seconds) : '--:--'}</span>
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/* 2. Isolated Listening Audio Player (0 parent re-renders on timeupdate)     */
/* -------------------------------------------------------------------------- */

export interface ExamListeningPlayerController {
  togglePlay: () => Promise<void>;
}

export interface ExamListeningPlayerProps {
  src: string | null;
  attemptMode: ExamMode;
  visible: boolean;
  initialStrictEnded?: boolean;
  controllerRef?: MutableRefObject<ExamListeningPlayerController | null>;
  onPlayingChange?: (playing: boolean) => void;
  onStrictAudioEnded?: () => void;
}

export const ExamListeningPlayer = memo(function ExamListeningPlayer({
  src,
  attemptMode,
  visible,
  initialStrictEnded = false,
  controllerRef,
  onPlayingChange,
  onStrictAudioEnded,
}: ExamListeningPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const strictMaxTimeRef = useRef(0);
  const lastPlayingNotifiedRef = useRef(false);

  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioCurrentTime, setAudioCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<0.85 | 1 | 1.25>(1);
  const [strictAudioState, setStrictAudioState] = useState<
    'idle' | 'playing' | 'paused' | 'ended'
  >(attemptMode === 'strict' && initialStrictEnded ? 'ended' : 'idle');

  const onPlayingChangeRef = useRef(onPlayingChange);
  onPlayingChangeRef.current = onPlayingChange;
  const onStrictAudioEndedRef = useRef(onStrictAudioEnded);
  onStrictAudioEndedRef.current = onStrictAudioEnded;

  const notifyPlaying = useCallback((nextPlaying: boolean) => {
    setAudioPlaying(nextPlaying);
    if (lastPlayingNotifiedRef.current !== nextPlaying) {
      lastPlayingNotifiedRef.current = nextPlaying;
      onPlayingChangeRef.current?.(nextPlaying);
    }
  }, []);

  // Reset audio state if exam source or mode changes
  useEffect(() => {
    strictMaxTimeRef.current = 0;
    setAudioCurrentTime(0);
    const loadedDur = audioRef.current?.duration;
    setAudioDuration(loadedDur && Number.isFinite(loadedDur) ? loadedDur : 0);
    setStrictAudioState(attemptMode === 'strict' && initialStrictEnded ? 'ended' : 'idle');
    notifyPlaying(false);
  }, [src, attemptMode, initialStrictEnded, notifyPlaying]);

  // Sync playbackRate in practice mode
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = attemptMode === 'practice' ? playbackRate : 1;
    }
  }, [playbackRate, attemptMode]);

  const handleAudioPlayToggle = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (attemptMode === 'strict') {
      if (strictAudioState === 'ended') return;

      // Pause if currently playing
      if (!audio.paused) {
        audio.pause();
        setStrictAudioState('paused');
        notifyPlaying(false);
        return;
      }

      // Start (from idle) or resume (from paused) without rewinding
      try {
        await audio.play();
        setStrictAudioState('playing');
        notifyPlaying(true);
      } catch {
        // Browser autoplay guard or load error
      }
      return;
    }

    // Practice mode: full play/pause toggle
    if (audio.paused) {
      try {
        await audio.play();
        notifyPlaying(true);
      } catch {
        // ignore
      }
    } else {
      audio.pause();
      notifyPlaying(false);
    }
  }, [attemptMode, strictAudioState, notifyPlaying]);

  // Expose togglePlay to sticky header Quick-Pause pill without lifting timeupdate state
  useEffect(() => {
    if (!controllerRef) return;
    controllerRef.current = { togglePlay: handleAudioPlayToggle };
    return () => {
      if (controllerRef.current?.togglePlay === handleAudioPlayToggle) {
        controllerRef.current = null;
      }
    };
  }, [controllerRef, handleAudioPlayToggle]);

  const handlePracticeSeek = useCallback(
    (nextTime: number) => {
      if (attemptMode !== 'practice' || !audioRef.current) return;
      const clamped = Math.max(0, Math.min(audioDuration || 0, nextTime));
      audioRef.current.currentTime = clamped;
      setAudioCurrentTime(clamped);
    },
    [attemptMode, audioDuration],
  );

  if (!src) {
    if (!visible) return null;
    return (
      <div className="flex items-center gap-2.5 rounded-2xl border border-[#E7E0CC] bg-[#FEF9E7] px-4 py-3 text-xs font-semibold text-[#92400E] dark:border-amber-700/60 dark:bg-[#2D2516] dark:text-amber-300">
        <Headphones className="h-4 w-4 shrink-0" />
        <span>
          Đề thi này hiện chưa có tệp âm thanh Nghe hiểu. Bạn vẫn có thể luyện câu hỏi và xem đầy đủ
          Script nghe sau khi nộp bài.
        </span>
      </div>
    );
  }

  const progressRatio =
    audioDuration > 0 ? Math.min(1, Math.max(0, audioCurrentTime / audioDuration)) : 0;

  return (
    <>
      {/* Persistent Audio Element across Section switches */}
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          setAudioDuration(e.currentTarget.duration || 0);
        }}
        onTimeUpdate={(e) => {
          const cur = e.currentTarget.currentTime;
          setAudioCurrentTime(cur);
          if (attemptMode === 'strict' && cur > strictMaxTimeRef.current) {
            strictMaxTimeRef.current = cur;
          }
        }}
        onSeeking={(e) => {
          if (
            attemptMode === 'strict' &&
            e.currentTarget.currentTime < strictMaxTimeRef.current - 0.5
          ) {
            e.currentTarget.currentTime = strictMaxTimeRef.current;
          }
        }}
        onPlay={() => {
          notifyPlaying(true);
          if (attemptMode === 'strict') {
            setStrictAudioState('playing');
          }
        }}
        onPause={(e) => {
          notifyPlaying(false);
          if (attemptMode === 'strict' && !e.currentTarget.ended) {
            setStrictAudioState((prev) => (prev === 'ended' ? 'ended' : 'paused'));
          }
        }}
        onEnded={() => {
          notifyPlaying(false);
          if (attemptMode === 'strict') {
            setStrictAudioState('ended');
            onStrictAudioEndedRef.current?.();
          }
        }}
      />

      {visible && (
        <section className="w-full min-w-0 rounded-2xl border border-[#D6CEB8] bg-white p-4 sm:p-5 dark:border-[#36302A] dark:bg-[#1D1A17]">
          <div className="flex flex-wrap items-start justify-between gap-2.5 sm:items-center">
            <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#1E293B] bg-[#E0F2FE] text-[#075985] dark:border-sky-700/60 dark:bg-sky-950/50 dark:text-sky-300">
                <Headphones className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                  Băng Nghe Hiểu (Choukai)
                </div>
                <div className="break-words text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">
                  {attemptMode === 'strict'
                    ? 'Chế độ Strict: băng nghe phát 1 lần (có thể tạm dừng / tiếp tục, không tua lại)'
                    : 'Chế độ Practice: có thể tạm dừng, tua và đổi tốc độ'}
                </div>
              </div>
            </div>

            {attemptMode === 'strict' ? (
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#DC2626]/40 bg-[#FEE2E2] px-2.5 py-1 text-[11px] font-extrabold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
                <Lock className="h-3 w-3" />
                Phát 1 lần
              </span>
            ) : (
              <div className="flex shrink-0 items-center gap-1 rounded-xl border border-[#D6CEB8] bg-[#FCF9F0] p-1 dark:border-[#36302A] dark:bg-[#26221E]">
                {([0.85, 1, 1.25] as const).map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setPlaybackRate(rate)}
                    className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-extrabold transition-[background-color,color] duration-150 sm:min-h-0 sm:px-2 ${
                      playbackRate === rate
                        ? 'bg-[#1E293B] text-white dark:bg-[#F3EFE6] dark:text-[#141210]'
                        : 'text-[#57534E] hover:bg-[#FBF2D5] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]'
                    }`}
                  >
                    {rate === 1 ? '1.0x' : `${rate}x`}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Controls Row */}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {attemptMode === 'strict' ? (
              <button
                type="button"
                onClick={() => void handleAudioPlayToggle()}
                disabled={strictAudioState === 'ended'}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-extrabold transition-[background-color,border-color,color] duration-150 ${
                  strictAudioState === 'idle'
                    ? 'border-[#1E293B] bg-[#1E293B] text-white hover:bg-[#0F172A] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210] dark:hover:bg-white'
                    : strictAudioState === 'playing'
                      ? 'border-[#0284C7] bg-[#E0F2FE] text-[#075985] hover:bg-[#BAE6FD] dark:border-sky-700/60 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/60'
                      : strictAudioState === 'paused'
                        ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B] hover:bg-[#EAB308] dark:border-[#5C5349]'
                        : 'cursor-not-allowed border-[#D6CEB8] bg-[#F5F5F4] text-[#78716C] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#8E867B]'
                }`}
              >
                {strictAudioState === 'idle' ? (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Phát băng nghe (1 lần)</span>
                  </>
                ) : strictAudioState === 'playing' ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>Tạm dừng</span>
                  </>
                ) : strictAudioState === 'paused' ? (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Tiếp tục nghe</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5" />
                    <span>Đã phát xong</span>
                  </>
                )}
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleAudioPlayToggle()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#1E293B] px-3.5 py-2 text-xs font-extrabold text-white transition-[background-color] duration-150 hover:bg-[#0F172A] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210] dark:hover:bg-white"
                >
                  {audioPlaying ? (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      <span>Tạm dừng</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 fill-current" />
                      <span>Phát</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handlePracticeSeek(audioCurrentTime - 5)}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#D6CEB8] bg-[#FCF9F0] px-3 py-2 text-xs font-bold text-[#1E293B] transition-[border-color,background-color] duration-150 hover:border-[#1E293B] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:border-[#5C5349] dark:hover:bg-[#2F2A24]"
                  title="Tua lùi 5 giây"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>-5s</span>
                </button>
              </div>
            )}

            {/* Progress bar (GPU scaleX in Strict, accessible range in Practice) */}
            <div className="flex w-full min-w-0 basis-full items-center gap-2.5 sm:w-auto sm:min-w-[200px] sm:basis-auto sm:flex-1">
              <span className="shrink-0 font-mono text-xs font-bold text-[#57534E] tabular-nums dark:text-[#B5AEA4]">
                {formatAudioTime(audioCurrentTime)}
              </span>

              {attemptMode === 'practice' ? (
                <div className="relative flex h-5 min-w-0 flex-1 items-center rounded-full focus-within:ring-2 focus-within:ring-[#1E293B] focus-within:ring-offset-1 dark:focus-within:ring-[#FACC15] dark:focus-within:ring-offset-[#1D1A17]">
                  <div className="pointer-events-none h-2 w-full overflow-hidden rounded-full border border-[#D6CEB8] bg-[#FCF9F0] dark:border-[#36302A] dark:bg-[#26221E]">
                    <div
                      className="h-full w-full origin-left bg-[#1E293B] transition-transform duration-100 ease-out will-change-transform dark:bg-[#FACC15]"
                      style={{ transform: `scaleX(${progressRatio})` }}
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={audioDuration || 0}
                    step={0.5}
                    value={Math.min(audioCurrentTime, audioDuration || 0)}
                    onChange={(e) => handlePracticeSeek(Number(e.target.value))}
                    aria-label="Thanh tua audio nghe hiểu"
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                </div>
              ) : (
                <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full border border-[#D6CEB8] bg-[#FCF9F0] dark:border-[#36302A] dark:bg-[#26221E]">
                  <div
                    className="h-full w-full origin-left bg-[#0284C7] transition-transform duration-150 ease-out will-change-transform dark:bg-sky-400"
                    style={{ transform: `scaleX(${progressRatio})` }}
                  />
                </div>
              )}

              <span className="shrink-0 font-mono text-xs font-bold text-[#57534E] tabular-nums dark:text-[#B5AEA4]">
                {formatAudioTime(audioDuration)}
              </span>
            </div>
          </div>
        </section>
      )}
    </>
  );
});

/* -------------------------------------------------------------------------- */
/* 3. Memoized Question Navigator Grid (Desktop Sidebar + Mobile Drawer)      */
/* -------------------------------------------------------------------------- */

export interface SectionCountSummary {
  total: number;
  answered: number;
  flagged: number;
}

interface NavigatorQuestionCellProps {
  sectionIdx: number;
  questionIdx: number;
  isCurrent: boolean;
  isAnswered: boolean;
  isFlagged: boolean;
  isInVisibleRange?: boolean;
  sizeClass: string;
  onSelect: (sectionIdx: number, questionIdx: number) => void;
}

const NavigatorQuestionCell = memo(function NavigatorQuestionCell({
  sectionIdx,
  questionIdx,
  isCurrent,
  isAnswered,
  isFlagged,
  isInVisibleRange = false,
  sizeClass,
  onSelect,
}: NavigatorQuestionCellProps) {
  let cellStyle = isInVisibleRange
    ? 'border-[#B8AE94] bg-[#FCF9F0] text-[#1E293B] hover:border-[#1E293B] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:border-[#FACC15]'
    : 'border-[#D6CEB8] bg-white text-[#57534E] hover:border-[#1E293B] dark:border-[#36302A] dark:bg-[#1D1A17] dark:text-[#B5AEA4] dark:hover:border-[#5C5349] dark:hover:text-[#F3EFE6]';
  if (isFlagged) {
    cellStyle =
      'border-[#D97706] bg-[#FEF3C7] text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300';
  } else if (isAnswered) {
    cellStyle =
      'border-[#059669] bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300';
  }

  return (
    <button
      type="button"
      data-nav-cell-idx={questionIdx}
      aria-current={isCurrent ? 'step' : undefined}
      onClick={() => onSelect(sectionIdx, questionIdx)}
      className={`relative flex ${sizeClass} items-center justify-center rounded-lg border font-extrabold tabular-nums transition-[background-color,border-color,color,box-shadow] duration-150 ${cellStyle} ${
        isCurrent ? 'ring-2 ring-[#1E293B] ring-offset-1 dark:ring-[#FACC15] dark:ring-offset-[#1D1A17]' : ''
      }`}
    >
      {questionIdx + 1}
      {isFlagged && (
        <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-[#D97706] dark:bg-amber-400" />
      )}
      {isInVisibleRange && !isCurrent && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0.5 left-1/2 h-[2px] w-3 -translate-x-1/2 rounded-full bg-[#1E293B]/35 dark:bg-[#F3EFE6]/40"
        />
      )}
    </button>
  );
});

export interface ExamQuestionNavigatorProps {
  variant: 'desktop' | 'mobile';
  sections: ExamSectionWithQuestionsDto[];
  sectionCounts: SectionCountSummary[];
  activeSectionIdx: number;
  activeQuestionIdx: number;
  answersMap: Record<string, number | null>;
  flaggedMap: Record<string, boolean>;
  totalAnswered: number;
  totalQuestions: number;
  totalFlagged: number;
  onSelectQuestion: (sectionIdx: number, questionIdx: number) => void;
  onOpenSubmit: () => void;
  // Scroll-mode & dynamic sticky header awareness (optional & backward-compatible)
  viewMode?: 'single' | 'scroll';
  visibleRange?: { startIdx: number; endIdx: number } | null;
  stickyTopOffset?: number;
  // Desktop-only Sổ từ compact trigger
  notesCount?: number;
  isStrictMode?: boolean;
  onToggleNotesDrawer?: () => void;
  // Mobile-only slide-over drawer controls
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const ExamQuestionNavigator = memo(function ExamQuestionNavigator({
  variant,
  sections,
  sectionCounts,
  activeSectionIdx,
  activeQuestionIdx,
  answersMap,
  flaggedMap,
  totalAnswered,
  totalQuestions,
  totalFlagged,
  onSelectQuestion,
  onOpenSubmit,
  viewMode = 'single',
  visibleRange = null,
  stickyTopOffset = 116,
  notesCount = 0,
  isStrictMode = true,
  onToggleNotesDrawer,
  mobileOpen = false,
  onCloseMobile,
}: ExamQuestionNavigatorProps) {
  // Smooth GPU mount/enter/exit animation state for mobile slide-over drawer
  const [mobileMounted, setMobileMounted] = useState(mobileOpen);
  const [mobileEntered, setMobileEntered] = useState(false);

  // Desktop scrollable grid container ref & subtle top/bottom edge-fade state
  const desktopGridScrollRef = useRef<HTMLDivElement | null>(null);
  const prevDesktopSectionIdxRef = useRef(activeSectionIdx);
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);

  const activeSection = sections[activeSectionIdx] ?? null;
  const activeQuestions = activeSection?.questions ?? [];
  const activeQuestionsCount = activeQuestions.length;

  const activeVisibleRange =
    viewMode === 'scroll' &&
    visibleRange &&
    activeQuestionsCount > 0 &&
    visibleRange.startIdx >= 0 &&
    visibleRange.endIdx >= visibleRange.startIdx
      ? {
          startIdx: Math.min(visibleRange.startIdx, activeQuestionsCount - 1),
          endIdx: Math.min(visibleRange.endIdx, activeQuestionsCount - 1),
        }
      : null;

  const isPartialVisibleRange =
    activeVisibleRange !== null &&
    (activeVisibleRange.startIdx > 0 || activeVisibleRange.endIdx < activeQuestionsCount - 1);

  const visibleRangeLabel =
    activeVisibleRange === null
      ? null
      : activeVisibleRange.startIdx === activeVisibleRange.endIdx
        ? `Câu ${activeVisibleRange.startIdx + 1}`
        : `Câu ${activeVisibleRange.startIdx + 1}–${activeVisibleRange.endIdx + 1}`;

  const updateScrollFades = useCallback(() => {
    const el = desktopGridScrollRef.current;
    if (!el || el.clientHeight === 0) return;
    const nextUp = el.scrollTop > 2;
    const nextDown = el.scrollHeight - el.scrollTop - el.clientHeight > 2;
    setCanScrollUp((prev) => (prev === nextUp ? prev : nextUp));
    setCanScrollDown((prev) => (prev === nextDown ? prev : nextDown));
  }, []);

  useEffect(() => {
    if (variant !== 'mobile') return;
    if (mobileOpen) {
      setMobileMounted(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setMobileEntered(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }

    setMobileEntered(false);
    const timer = setTimeout(() => setMobileMounted(false), 220);
    return () => clearTimeout(timer);
  }, [variant, mobileOpen]);

  // Observe desktop grid container & content resizes to keep edge fades accurate
  useEffect(() => {
    if (variant !== 'desktop') return;
    const el = desktopGridScrollRef.current;
    if (!el) return;

    updateScrollFades();
    const rafId = requestAnimationFrame(updateScrollFades);

    if (typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(rafId);
    }

    const observer = new ResizeObserver(() => {
      updateScrollFades();
    });
    observer.observe(el);
    if (el.firstElementChild) {
      observer.observe(el.firstElementChild);
    }

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [variant, activeSectionIdx, activeQuestionsCount, stickyTopOffset, updateScrollFades]);

  // Auto-keep active cell visible inside the desktop grid WITHOUT scrolling the window
  useEffect(() => {
    if (variant !== 'desktop') return;
    const container = desktopGridScrollRef.current;
    if (!container) return;

    const sectionChanged = prevDesktopSectionIdxRef.current !== activeSectionIdx;
    prevDesktopSectionIdxRef.current = activeSectionIdx;

    if (container.clientHeight === 0) return;

    const activeBtn = container.querySelector<HTMLElement>(
      `[data-nav-cell-idx="${activeQuestionIdx}"]`,
    );
    if (!activeBtn) {
      updateScrollFades();
      return;
    }

    if (container.scrollHeight <= container.clientHeight + 2) {
      if (container.scrollTop !== 0) {
        container.scrollTop = 0;
      }
      updateScrollFades();
      return;
    }

    const pad = 8;
    let btnTop: number;
    let btnBottom: number;

    if (activeBtn.offsetParent === container) {
      btnTop = activeBtn.offsetTop;
      btnBottom = btnTop + activeBtn.offsetHeight;
    } else {
      const containerRect = container.getBoundingClientRect();
      const btnRect = activeBtn.getBoundingClientRect();
      btnTop = container.scrollTop + (btnRect.top - containerRect.top);
      btnBottom = btnTop + btnRect.height;
    }

    const visibleTop = container.scrollTop + pad;
    const visibleBottom = container.scrollTop + container.clientHeight - pad;

    let targetScrollTop: number | null = null;
    if (btnTop < visibleTop) {
      targetScrollTop = Math.max(0, btnTop - pad);
    } else if (btnBottom > visibleBottom) {
      targetScrollTop = Math.min(
        container.scrollHeight - container.clientHeight,
        btnBottom - container.clientHeight + pad,
      );
    }

    if (targetScrollTop !== null && Math.abs(targetScrollTop - container.scrollTop) > 1) {
      const reduceMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (sectionChanged || reduceMotion) {
        container.scrollTop = targetScrollTop;
      } else {
        container.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
      }
    }

    updateScrollFades();
  }, [variant, activeSectionIdx, activeQuestionIdx, activeQuestionsCount, updateScrollFades]);

  const handleMobileSelect = useCallback(
    (sIdx: number, qIdx: number) => {
      onSelectQuestion(sIdx, qIdx);
      onCloseMobile?.();
    },
    [onSelectQuestion, onCloseMobile],
  );

  if (variant === 'desktop') {
    const resolvedTopOffset = stickyTopOffset ?? 116;
    const isCompactDesktopGrid = activeQuestionsCount > 30;
    const desktopCellSizeClass = isCompactDesktopGrid ? 'h-8 text-[11px]' : 'h-9 text-xs';

    return (
      <aside
        style={{
          top: `${resolvedTopOffset}px`,
          maxHeight: `calc(100dvh - ${resolvedTopOffset + 16}px)`,
        }}
        className="hidden lg:sticky lg:flex lg:flex-col lg:gap-3"
      >
        <div className="flex min-h-0 flex-auto flex-col rounded-2xl border border-[#D6CEB8] bg-white p-4 dark:border-[#36302A] dark:bg-[#1D1A17]">
          <div className="flex shrink-0 items-center justify-between border-b border-[#EFE8D5] pb-3 dark:border-[#36302A]">
            <h2 className="text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">Bảng câu hỏi</h2>
            <span className="text-xs font-bold text-[#57534E] tabular-nums dark:text-[#B5AEA4]">
              {totalAnswered}/{totalQuestions} câu
            </span>
          </div>

          {/* Legend */}
          <div className="mt-3 grid shrink-0 grid-cols-2 gap-1.5 text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded border border-[#059669] bg-[#D1FAE5] dark:border-emerald-700/60 dark:bg-emerald-950/60" />
              Đã chọn
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded border border-[#D97706] bg-[#FEF3C7] dark:border-amber-700/60 dark:bg-amber-950/60" />
              Đánh dấu ({totalFlagged})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded border-2 border-[#1E293B] bg-white dark:border-[#FACC15] dark:bg-[#1D1A17]" />
              Đang xem
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded border border-[#D6CEB8] bg-white dark:border-[#36302A] dark:bg-[#26221E]" />
              Chưa chọn
            </span>
          </div>

          {/* Active Section Cells (flexes cleanly within viewport without clipping rings) */}
          <div className="mt-3.5 flex min-h-0 flex-auto flex-col">
            <div className="mb-1 flex shrink-0 items-center justify-between gap-2">
              <div className="min-w-0 truncate text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                {activeSection ? shortSectionLabel(activeSection, activeSectionIdx) : ''}
              </div>
              {isPartialVisibleRange && visibleRangeLabel && (
                <span className="shrink-0 whitespace-nowrap rounded-full border border-[#D6CEB8] bg-[#FCF9F0] px-2 py-0.5 text-[10px] font-extrabold text-[#57534E] tabular-nums dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
                  {visibleRangeLabel}
                </span>
              )}
            </div>

            <div className="relative -mx-2 flex min-h-0 flex-auto flex-col">
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-0 top-0 z-10 h-4 bg-gradient-to-b from-white via-white/80 to-transparent transition-opacity duration-150 dark:from-[#1D1A17] dark:via-[#1D1A17]/80 ${
                  canScrollUp ? 'opacity-100' : 'opacity-0'
                }`}
              />

              <div
                ref={desktopGridScrollRef}
                onScroll={updateScrollFades}
                className="relative min-h-0 flex-auto overflow-y-auto overscroll-contain kf-scrollbar-hidden"
              >
                <div
                  className={`grid p-2 ${
                    isCompactDesktopGrid ? 'grid-cols-6 gap-1.5' : 'grid-cols-5 gap-1.5'
                  }`}
                >
                  {activeQuestions.map((q, idx) => (
                    <NavigatorQuestionCell
                      key={q.id}
                      sectionIdx={activeSectionIdx}
                      questionIdx={idx}
                      isCurrent={idx === activeQuestionIdx}
                      isAnswered={answersMap[q.id] !== undefined && answersMap[q.id] !== null}
                      isFlagged={Boolean(flaggedMap[q.id])}
                      isInVisibleRange={
                        isPartialVisibleRange &&
                        activeVisibleRange !== null &&
                        idx >= activeVisibleRange.startIdx &&
                        idx <= activeVisibleRange.endIdx
                      }
                      sizeClass={desktopCellSizeClass}
                      onSelect={onSelectQuestion}
                    />
                  ))}
                </div>
              </div>

              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 h-4 bg-gradient-to-t from-white via-white/80 to-transparent transition-opacity duration-150 dark:from-[#1D1A17] dark:via-[#1D1A17]/80 ${
                  canScrollDown ? 'opacity-100' : 'opacity-0'
                }`}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenSubmit}
            className="mt-2.5 inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#1E293B] px-4 py-2.5 text-xs font-extrabold text-white transition-[background-color] duration-150 hover:bg-[#0F172A] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210] dark:hover:bg-white"
          >
            <Send className="h-3.5 w-3.5" />
            <span>
              Nộp bài ({totalAnswered}/{totalQuestions})
            </span>
          </button>
        </div>

        {/* Compact Sổ từ card under Question Navigator */}
        {onToggleNotesDrawer && (
          <div className="shrink-0 rounded-2xl border border-[#D6CEB8] bg-white p-3.5 dark:border-[#36302A] dark:bg-[#1D1A17]">
            <button
              type="button"
              onClick={onToggleNotesDrawer}
              className="group flex w-full items-center justify-between gap-2 rounded-xl border border-[#1E293B] bg-[#FBF2D5] px-3 py-2 text-xs font-extrabold text-[#1E293B] transition-[background-color,color] duration-150 hover:bg-[#FACC15] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#F3EFE6] dark:hover:bg-[#FACC15] dark:hover:text-[#1E293B]"
            >
              <span className="inline-flex items-center gap-1.5">
                <Bookmark className="h-3.5 w-3.5 text-[#92400E] dark:text-amber-400 dark:group-hover:text-[#1E293B]" />
                <span>Sổ từ đề này</span>
              </span>
              <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-extrabold text-[#1E293B] dark:bg-[#1D1A17] dark:text-[#F3EFE6]">
                {notesCount}
              </span>
            </button>
            <p className="mt-2 text-[11px] leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
              {isStrictMode
                ? 'Bôi đen từ cần ghi nhớ để ghim lại. Nghĩa & Flashcard mở sau khi nộp bài.'
                : 'Bôi đen từ bất kỳ để tra nhanh, ghim vào Sổ từ hoặc lưu ngay thành Flashcard.'}
            </p>
          </div>
        )}
      </aside>
    );
  }

  // Mobile & Portrait Tablet Slide-Over Question Navigator Drawer
  if (!mobileMounted) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Phiếu tô đáp án"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCloseMobile?.();
        }
      }}
      className={`fixed inset-0 z-40 flex items-end bg-black/45 backdrop-blur-[1px] transition-opacity duration-200 ease-out lg:hidden dark:bg-black/70 ${
        mobileEntered ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      <div
        className={`flex max-h-[85dvh] w-full flex-col rounded-t-3xl border-t-2 border-[#1E293B] bg-[#FCF9F0] shadow-[0_-6px_24px_rgba(30,41,59,0.2)] transition-transform duration-200 ease-out will-change-transform dark:border-[#5C5349] dark:bg-[#141210] dark:shadow-[0_-6px_24px_rgba(0,0,0,0.55)] ${
          mobileEntered ? 'translate-y-0' : 'translate-y-6'
        }`}
      >
        {/* Drawer Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E7E0CC] px-4 py-3.5 sm:px-5 dark:border-[#36302A]">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">Phiếu câu hỏi</h2>
            <p className="text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
              Đã làm {totalAnswered}/{totalQuestions} câu · Đánh dấu {totalFlagged} câu
            </p>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Đóng phiếu câu hỏi"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FBF2D5] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Color Legend */}
        <div className="grid shrink-0 grid-cols-2 gap-x-3 gap-y-1.5 border-b border-[#EFE8D5] bg-white/70 px-4 py-2.5 text-[11px] font-semibold text-[#57534E] sm:grid-cols-4 sm:px-5 dark:border-[#36302A] dark:bg-[#1D1A17]/80 dark:text-[#B5AEA4]">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 shrink-0 rounded border border-[#059669] bg-[#D1FAE5] dark:border-emerald-700/60 dark:bg-emerald-950/60" />
            Đã chọn
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 shrink-0 rounded border border-[#D97706] bg-[#FEF3C7] dark:border-amber-700/60 dark:bg-amber-950/60" />
            Đánh dấu ({totalFlagged})
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 shrink-0 rounded border-2 border-[#1E293B] bg-white dark:border-[#FACC15] dark:bg-[#1D1A17]" />
            Đang xem
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 shrink-0 rounded border border-[#D6CEB8] bg-white dark:border-[#36302A] dark:bg-[#26221E]" />
            Chưa chọn
          </span>
        </div>

        {/* Scrollable Question Matrix */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain kf-scrollbar-hidden px-4 py-4 sm:px-5">
          {sections.map((sec, sIdx) => (
            <div key={sec.id}>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="min-w-0 truncate text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                  {shortSectionLabel(sec, sIdx)} ({sectionCounts[sIdx]?.answered ?? 0}/
                  {sec.questions.length})
                </div>
                {sIdx === activeSectionIdx && isPartialVisibleRange && visibleRangeLabel && (
                  <span className="shrink-0 whitespace-nowrap rounded-full border border-[#D6CEB8] bg-[#FBF2D5] px-2 py-0.5 text-[10px] font-extrabold text-[#92400E] tabular-nums dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-amber-300">
                    {visibleRangeLabel}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-6 gap-1.5 p-1.5 sm:grid-cols-8 md:grid-cols-10">
                {sec.questions.map((q, qIdx) => (
                  <NavigatorQuestionCell
                    key={q.id}
                    sectionIdx={sIdx}
                    questionIdx={qIdx}
                    isCurrent={sIdx === activeSectionIdx && qIdx === activeQuestionIdx}
                    isAnswered={answersMap[q.id] !== undefined && answersMap[q.id] !== null}
                    isFlagged={Boolean(flaggedMap[q.id])}
                    isInVisibleRange={
                      sIdx === activeSectionIdx &&
                      isPartialVisibleRange &&
                      activeVisibleRange !== null &&
                      qIdx >= activeVisibleRange.startIdx &&
                      qIdx <= activeVisibleRange.endIdx
                    }
                    sizeClass="h-10 text-xs"
                    onSelect={handleMobileSelect}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Sticky Drawer Footer Submit CTA */}
        <div className="shrink-0 border-t border-[#E7E0CC] bg-white px-4 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-5 dark:border-[#36302A] dark:bg-[#1D1A17]">
          <button
            type="button"
            onClick={() => {
              onCloseMobile?.();
              onOpenSubmit();
            }}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#1E293B] px-4 py-2.5 text-sm font-extrabold text-white transition-[background-color] duration-150 hover:bg-[#0F172A] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210] dark:hover:bg-white"
          >
            <Send className="h-4 w-4" />
            <span>
              Nộp bài ({totalAnswered}/{totalQuestions})
            </span>
          </button>
        </div>
      </div>
    </div>
  );
});
