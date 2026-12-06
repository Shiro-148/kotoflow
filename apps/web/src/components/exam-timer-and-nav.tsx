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
  isPaused?: boolean;
  onTimeUp: () => void;
  remainingSecondsRef?: MutableRefObject<number | null>;
}

export const ExamCountdownTimer = memo(function ExamCountdownTimer({
  initialRemainingSeconds,
  isPaused = false,
  onTimeUp,
  remainingSecondsRef,
}: ExamCountdownTimerProps) {
  const [seconds, setSeconds] = useState<number | null>(initialRemainingSeconds);
  const onTimeUpRef = useRef(onTimeUp);
  onTimeUpRef.current = onTimeUp;
  const firedTimeUpRef = useRef(false);

  // Sync whenever a new exam/attempt initializes its countdown
  useEffect(() => {
    setSeconds(initialRemainingSeconds);
    firedTimeUpRef.current = false;
    if (remainingSecondsRef) {
      remainingSecondsRef.current = initialRemainingSeconds;
    }
  }, [initialRemainingSeconds, remainingSecondsRef]);

  // Derived boolean so the interval is created ONCE and torn down only when paused or finished
  const isRunning = !isPaused && seconds !== null && seconds > 0;

  useEffect(() => {
    if (!isRunning) return;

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
  }, [isRunning, remainingSecondsRef]);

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
      ? 'border-[#DC2626] bg-[#FEE2E2] text-[#991B1B]'
      : seconds !== null && seconds <= 600
        ? 'border-[#D97706] bg-[#FEF3C7] text-[#92400E]'
        : 'border-[#D6CEB8] bg-white text-[#1E293B]';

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
      <div className="flex items-center gap-2.5 rounded-2xl border border-[#E7E0CC] bg-[#FEF9E7] px-4 py-3 text-xs font-semibold text-[#92400E]">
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
        <section className="w-full min-w-0 rounded-2xl border border-[#D6CEB8] bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2.5 sm:items-center">
            <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#1E293B] bg-[#E0F2FE] text-[#075985]">
                <Headphones className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-[#1E293B]">
                  Băng Nghe Hiểu (Choukai)
                </div>
                <div className="break-words text-xs font-medium text-[#57534E]">
                  {attemptMode === 'strict'
                    ? 'Chế độ Strict: băng nghe phát 1 lần (có thể tạm dừng / tiếp tục, không tua lại)'
                    : 'Chế độ Practice: có thể tạm dừng, tua và đổi tốc độ'}
                </div>
              </div>
            </div>

            {attemptMode === 'strict' ? (
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#DC2626]/40 bg-[#FEE2E2] px-2.5 py-1 text-[11px] font-extrabold text-[#991B1B]">
                <Lock className="h-3 w-3" />
                Phát 1 lần
              </span>
            ) : (
              <div className="flex shrink-0 items-center gap-1 rounded-xl border border-[#D6CEB8] bg-[#FCF9F0] p-1">
                {([0.85, 1, 1.25] as const).map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setPlaybackRate(rate)}
                    className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-extrabold transition-[background-color,color] duration-150 sm:min-h-0 sm:px-2 ${
                      playbackRate === rate
                        ? 'bg-[#1E293B] text-white'
                        : 'text-[#57534E] hover:bg-[#FBF2D5]'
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
                    ? 'border-[#1E293B] bg-[#1E293B] text-white hover:bg-[#0F172A]'
                    : strictAudioState === 'playing'
                      ? 'border-[#0284C7] bg-[#E0F2FE] text-[#075985] hover:bg-[#BAE6FD]'
                      : strictAudioState === 'paused'
                        ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B] hover:bg-[#EAB308]'
                        : 'cursor-not-allowed border-[#D6CEB8] bg-[#F5F5F4] text-[#78716C]'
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
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#1E293B] px-3.5 py-2 text-xs font-extrabold text-white transition-[background-color] duration-150 hover:bg-[#0F172A]"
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
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#D6CEB8] bg-[#FCF9F0] px-3 py-2 text-xs font-bold text-[#1E293B] transition-[border-color,background-color] duration-150 hover:border-[#1E293B]"
                  title="Tua lùi 5 giây"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>-5s</span>
                </button>
              </div>
            )}

            {/* Progress bar (GPU scaleX in Strict, accessible range in Practice) */}
            <div className="flex w-full min-w-0 basis-full items-center gap-2.5 sm:w-auto sm:min-w-[200px] sm:basis-auto sm:flex-1">
              <span className="shrink-0 font-mono text-xs font-bold text-[#57534E] tabular-nums">
                {formatAudioTime(audioCurrentTime)}
              </span>

              {attemptMode === 'practice' ? (
                <div className="relative flex h-5 min-w-0 flex-1 items-center rounded-full focus-within:ring-2 focus-within:ring-[#1E293B] focus-within:ring-offset-1">
                  <div className="pointer-events-none h-2 w-full overflow-hidden rounded-full border border-[#D6CEB8] bg-[#FCF9F0]">
                    <div
                      className="h-full w-full origin-left bg-[#1E293B] transition-transform duration-100 ease-out will-change-transform"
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
                <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full border border-[#D6CEB8] bg-[#FCF9F0]">
                  <div
                    className="h-full w-full origin-left bg-[#0284C7] transition-transform duration-150 ease-out will-change-transform"
                    style={{ transform: `scaleX(${progressRatio})` }}
                  />
                </div>
              )}

              <span className="shrink-0 font-mono text-xs font-bold text-[#57534E] tabular-nums">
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
  sizeClass: string;
  onSelect: (sectionIdx: number, questionIdx: number) => void;
}

const NavigatorQuestionCell = memo(function NavigatorQuestionCell({
  sectionIdx,
  questionIdx,
  isCurrent,
  isAnswered,
  isFlagged,
  sizeClass,
  onSelect,
}: NavigatorQuestionCellProps) {
  let cellStyle = 'border-[#D6CEB8] bg-white text-[#57534E] hover:border-[#1E293B]';
  if (isFlagged) {
    cellStyle = 'border-[#D97706] bg-[#FEF3C7] text-[#92400E]';
  } else if (isAnswered) {
    cellStyle = 'border-[#059669] bg-[#D1FAE5] text-[#065F46]';
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(sectionIdx, questionIdx)}
      className={`relative flex ${sizeClass} items-center justify-center rounded-lg border text-xs font-extrabold transition-[background-color,border-color,color,box-shadow] duration-150 ${cellStyle} ${
        isCurrent ? 'ring-2 ring-[#1E293B] ring-offset-1' : ''
      }`}
    >
      {questionIdx + 1}
      {isFlagged && (
        <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-[#D97706]" />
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
  notesCount = 0,
  isStrictMode = true,
  onToggleNotesDrawer,
  mobileOpen = false,
  onCloseMobile,
}: ExamQuestionNavigatorProps) {
  // Smooth GPU mount/enter/exit animation state for mobile slide-over drawer
  const [mobileMounted, setMobileMounted] = useState(mobileOpen);
  const [mobileEntered, setMobileEntered] = useState(false);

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

  const handleMobileSelect = useCallback(
    (sIdx: number, qIdx: number) => {
      onSelectQuestion(sIdx, qIdx);
      onCloseMobile?.();
    },
    [onSelectQuestion, onCloseMobile],
  );

  if (variant === 'desktop') {
    const activeSection = sections[activeSectionIdx] ?? null;
    const activeQuestions = activeSection?.questions ?? [];

    return (
      <aside className="hidden lg:sticky lg:top-28 lg:block">
        <div className="rounded-2xl border border-[#D6CEB8] bg-white p-4">
          <div className="flex items-center justify-between border-b border-[#EFE8D5] pb-3">
            <h2 className="text-sm font-extrabold text-[#1E293B]">Bảng câu hỏi</h2>
            <span className="text-xs font-bold text-[#57534E]">
              {totalAnswered}/{totalQuestions} câu
            </span>
          </div>

          {/* Legend */}
          <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px] font-semibold text-[#57534E]">
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded border border-[#059669] bg-[#D1FAE5]" />
              Đã chọn
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded border border-[#D97706] bg-[#FEF3C7]" />
              Đánh dấu ({totalFlagged})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded border-2 border-[#1E293B] bg-white" />
              Đang xem
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded border border-[#D6CEB8] bg-white" />
              Chưa chọn
            </span>
          </div>

          {/* Active Section Cells */}
          <div className="mt-4">
            <div className="mb-2 text-xs font-extrabold text-[#1E293B]">
              {activeSection ? shortSectionLabel(activeSection, activeSectionIdx) : ''}
            </div>
            <div className="grid max-h-[52vh] grid-cols-5 gap-1.5 overflow-y-auto pr-1">
              {activeQuestions.map((q, idx) => (
                <NavigatorQuestionCell
                  key={q.id}
                  sectionIdx={activeSectionIdx}
                  questionIdx={idx}
                  isCurrent={idx === activeQuestionIdx}
                  isAnswered={answersMap[q.id] !== undefined && answersMap[q.id] !== null}
                  isFlagged={Boolean(flaggedMap[q.id])}
                  sizeClass="h-9"
                  onSelect={onSelectQuestion}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenSubmit}
            className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#1E293B] px-4 py-2.5 text-xs font-extrabold text-white transition-[background-color] duration-150 hover:bg-[#0F172A]"
          >
            <Send className="h-3.5 w-3.5" />
            <span>
              Nộp bài ({totalAnswered}/{totalQuestions})
            </span>
          </button>
        </div>

        {/* Compact Sổ từ card under Question Navigator */}
        {onToggleNotesDrawer && (
          <div className="mt-3 rounded-2xl border border-[#D6CEB8] bg-white p-3.5">
            <button
              type="button"
              onClick={onToggleNotesDrawer}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#1E293B] bg-[#FBF2D5] px-3 py-2 text-xs font-extrabold text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FACC15]"
            >
              <span className="inline-flex items-center gap-1.5">
                <Bookmark className="h-3.5 w-3.5 text-[#92400E]" />
                <span>Sổ từ đề này</span>
              </span>
              <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-extrabold text-[#1E293B]">
                {notesCount}
              </span>
            </button>
            <p className="mt-2 text-[11px] leading-relaxed text-[#57534E]">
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
      className={`fixed inset-0 z-40 flex items-end bg-black/45 backdrop-blur-[1px] transition-opacity duration-200 ease-out lg:hidden ${
        mobileEntered ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      <div
        className={`flex max-h-[85dvh] w-full flex-col rounded-t-3xl border-t-2 border-[#1E293B] bg-[#FCF9F0] shadow-[0_-6px_24px_rgba(30,41,59,0.2)] transition-transform duration-200 ease-out will-change-transform ${
          mobileEntered ? 'translate-y-0' : 'translate-y-6'
        }`}
      >
        {/* Drawer Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E7E0CC] px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-[#1E293B]">Phiếu câu hỏi</h2>
            <p className="text-xs font-semibold text-[#57534E]">
              Đã làm {totalAnswered}/{totalQuestions} câu · Đánh dấu {totalFlagged} câu
            </p>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Đóng phiếu câu hỏi"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FBF2D5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Color Legend */}
        <div className="grid shrink-0 grid-cols-2 gap-x-3 gap-y-1.5 border-b border-[#EFE8D5] bg-white/70 px-4 py-2.5 text-[11px] font-semibold text-[#57534E] sm:grid-cols-4 sm:px-5">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 shrink-0 rounded border border-[#059669] bg-[#D1FAE5]" />
            Đã chọn
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 shrink-0 rounded border border-[#D97706] bg-[#FEF3C7]" />
            Đánh dấu ({totalFlagged})
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 shrink-0 rounded border-2 border-[#1E293B] bg-white" />
            Đang xem
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 shrink-0 rounded border border-[#D6CEB8] bg-white" />
            Chưa chọn
          </span>
        </div>

        {/* Scrollable Question Matrix */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          {sections.map((sec, sIdx) => (
            <div key={sec.id}>
              <div className="mb-2 text-xs font-extrabold text-[#1E293B]">
                {shortSectionLabel(sec, sIdx)} ({sectionCounts[sIdx]?.answered ?? 0}/
                {sec.questions.length})
              </div>
              <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8 md:grid-cols-10">
                {sec.questions.map((q, qIdx) => (
                  <NavigatorQuestionCell
                    key={q.id}
                    sectionIdx={sIdx}
                    questionIdx={qIdx}
                    isCurrent={sIdx === activeSectionIdx && qIdx === activeQuestionIdx}
                    isAnswered={answersMap[q.id] !== undefined && answersMap[q.id] !== null}
                    isFlagged={Boolean(flaggedMap[q.id])}
                    sizeClass="h-10"
                    onSelect={handleMobileSelect}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Sticky Drawer Footer Submit CTA */}
        <div className="shrink-0 border-t border-[#E7E0CC] bg-white px-4 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-5">
          <button
            type="button"
            onClick={() => {
              onCloseMobile?.();
              onOpenSubmit();
            }}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#1E293B] px-4 py-2.5 text-sm font-extrabold text-white transition-[background-color] duration-150 hover:bg-[#0F172A]"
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
