'use client';

import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  CloudOff,
  Flag,
  Grid2x2,
  Headphones,
  Loader2,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Send,
  Volume2,
  X,
} from 'lucide-react';
import { RequireAuth } from '@/components/auth-provider';
import { ExamPassageBox, ExamPromptText } from '@/components/exam-content';
import { JlptBadge } from '@/components/ui-helpers';
import { ApiError, examsApi, generateUuid, resolveMediaUrl } from '@/lib/api';
import type {
  ExamMode,
  ExamQuestionDto,
  ExamSectionWithQuestionsDto,
  ExamStartResponseDto,
} from '@/lib/types';

declare module 'react' {
  interface DialogHTMLAttributes<T> {
    closedby?: 'any' | 'closerequest' | 'none';
  }
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function shortSectionLabel(section: ExamSectionWithQuestionsDto, index: number): string {
  if (section.sectionType === 'vocab_kanji') return `Phần ${index + 1}: Từ vựng / Kanji`;
  if (section.sectionType === 'grammar_reading') return `Phần ${index + 1}: Ngữ pháp / Đọc`;
  if (section.sectionType === 'listening') return `Phần ${index + 1}: Nghe hiểu`;
  return `Phần ${index + 1}`;
}

function ExamRunnerInner() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();

  const examId = params?.id ?? '';
  const requestedMode: ExamMode =
    searchParams.get('mode') === 'practice' ? 'practice' : 'strict';
  const requestedRestart =
    searchParams.get('restart') === '1' || searchParams.get('restart') === 'true';

  const [session, setSession] = useState<ExamStartResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeSectionIdx, setActiveSectionIdx] = useState(0);
  const [questionIdxBySection, setQuestionIdxBySection] = useState<Record<number, number>>({
    0: 0,
    1: 0,
    2: 0,
  });

  const [answersMap, setAnswersMap] = useState<Record<string, number | null>>({});
  const [flaggedMap, setFlaggedMap] = useState<Record<string, boolean>>({});
  const [audioPlayedMap, setAudioPlayedMap] = useState<Record<string, number>>({});

  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Listening Audio Player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioCurrentTime, setAudioCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<0.85 | 1 | 1.25>(1);
  const [strictAudioState, setStrictAudioState] = useState<'idle' | 'playing' | 'ended'>('idle');
  const strictMaxTimeRef = useRef(0);

  // Refs for stable autosave, submit, & strict-mode double-mount guard
  const startedRef = useRef(false);
  const dirtyQuestionIdsRef = useRef<Set<string>>(new Set());
  const answersMapRef = useRef(answersMap);
  const audioPlayedMapRef = useRef(audioPlayedMap);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submitDialogRef = useRef<HTMLDialogElement | null>(null);
  const submitIdempotencyRef = useRef<string>(generateUuid());
  const autoSubmittedRef = useRef(false);

  answersMapRef.current = answersMap;
  audioPlayedMapRef.current = audioPlayedMap;

  const sections = useMemo(
    () =>
      [...(session?.sections ?? [])]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((sec) => ({
          ...sec,
          questions: [...(sec.questions ?? [])].sort((a, b) => a.sortOrder - b.sortOrder),
        })),
    [session],
  );

  const attemptMode: ExamMode =
    session?.attempt?.mode === 'practice' ? 'practice' : requestedMode;

  const listeningSection = useMemo(
    () => sections.find((s) => s.sectionType === 'listening') ?? null,
    [sections],
  );

  const listeningAudioSrc = useMemo(
    () => resolveMediaUrl(listeningSection?.sectionAudioUrl),
    [listeningSection?.sectionAudioUrl],
  );

  const firstListeningQuestionId = listeningSection?.questions?.[0]?.id ?? null;

  // Start or resume attempt on mount
  useEffect(() => {
    if (!examId || startedRef.current) return;
    startedRef.current = true;

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    examsApi
      .startExam(examId, { mode: requestedMode, restart: requestedRestart })
      .then((data) => {
        if (cancelled) return;
        setSession(data);

        const initialAnswers: Record<string, number | null> = {};
        const initialAudio: Record<string, number> = {};
        let alreadyPlayedStrict = false;

        for (const ans of data.savedAnswers ?? []) {
          initialAnswers[ans.questionId] = ans.selectedOptionIndex ?? null;
          if (typeof ans.audioPlayedCount === 'number' && ans.audioPlayedCount > 0) {
            initialAudio[ans.questionId] = ans.audioPlayedCount;
            alreadyPlayedStrict = true;
          }
        }

        setAnswersMap(initialAnswers);
        setAudioPlayedMap(initialAudio);
        if (data.attempt?.mode === 'strict' && alreadyPlayedStrict) {
          setStrictAudioState('ended');
        }

        const totalSecs = Math.max(60, (data.exam?.totalDurationMinutes || 120) * 60);
        const startedAtMs = data.attempt?.startedAt
          ? new Date(data.attempt.startedAt).getTime()
          : Date.now();
        const elapsedSecs = Number.isNaN(startedAtMs)
          ? 0
          : Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));

        // If resuming a fresh attempt, continue remaining countdown; if started very long ago, give remaining or 0
        const computedRemaining = Math.max(0, totalSecs - elapsedSecs);
        setRemainingSeconds(computedRemaining > 0 ? computedRemaining : totalSecs);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        const msg =
          err instanceof ApiError
            ? err.message
            : 'Không thể khởi tạo phòng thi thử. Vui lòng thử lại.';
        setLoadError(msg);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [examId, requestedMode, requestedRestart]);

  // Flush dirty answers to server
  const flushSaveAnswers = useCallback(async () => {
    const attemptId = session?.attempt?.id;
    if (!attemptId) return;
    const dirtyIds = Array.from(dirtyQuestionIdsRef.current);
    if (dirtyIds.length === 0) return;

    const payloadAnswers = dirtyIds.map((qId) => ({
      questionId: qId,
      selectedOptionIndex:
        answersMapRef.current[qId] === undefined ? null : answersMapRef.current[qId],
      ...(audioPlayedMapRef.current[qId] !== undefined
        ? { audioPlayedCount: audioPlayedMapRef.current[qId] }
        : {}),
    }));

    setSaveStatus('saving');
    try {
      await examsApi.saveAnswers(attemptId, { answers: payloadAnswers });
      for (const id of dirtyIds) {
        dirtyQuestionIdsRef.current.delete(id);
      }
      setSaveStatus(dirtyQuestionIdsRef.current.size > 0 ? 'dirty' : 'saved');
    } catch {
      setSaveStatus('error');
    }
  }, [session?.attempt?.id]);

  // Schedule debounced save when answers change
  const scheduleDebouncedSave = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      void flushSaveAnswers();
    }, 1500);
  }, [flushSaveAnswers]);

  // Periodic 15s auto-save interval
  useEffect(() => {
    if (!session?.attempt?.id) return;
    const interval = setInterval(() => {
      if (dirtyQuestionIdsRef.current.size > 0) {
        void flushSaveAnswers();
      }
    }, 15000);

    return () => {
      clearInterval(interval);
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [session?.attempt?.id, flushSaveAnswers]);

  // Submit attempt handler
  const handleConfirmSubmit = useCallback(async () => {
    const attemptId = session?.attempt?.id;
    if (!attemptId || submitting) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      if (dirtyQuestionIdsRef.current.size > 0) {
        await flushSaveAnswers();
      }
      await examsApi.submitAttempt(attemptId, submitIdempotencyRef.current);
      submitDialogRef.current?.close();
      router.push(`/exams/attempts/${encodeURIComponent(attemptId)}`);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Không thể nộp bài lúc này. Vui lòng thử lại.';
      setSubmitError(msg);
      setSubmitting(false);
    }
  }, [session?.attempt?.id, submitting, flushSaveAnswers, router]);

  // Live countdown timer + auto-submit at 00:00
  useEffect(() => {
    if (remainingSeconds === null || loading || !session?.attempt?.id) return;

    if (remainingSeconds <= 0) {
      if (!autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void handleConfirmSubmit();
      }
      return;
    }

    const timer = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev === null) return null;
        if (prev <= 1) return 0;
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [remainingSeconds, loading, session?.attempt?.id, handleConfirmSubmit]);

  // Sync audio playbackRate in practice mode
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = attemptMode === 'practice' ? playbackRate : 1;
    }
  }, [playbackRate, attemptMode]);

  const activeSection = sections[activeSectionIdx] ?? null;
  const activeQuestions = activeSection?.questions ?? [];
  const activeQuestionIdx = Math.min(
    questionIdxBySection[activeSectionIdx] ?? 0,
    Math.max(0, activeQuestions.length - 1),
  );
  const currentQuestion: ExamQuestionDto | null = activeQuestions[activeQuestionIdx] ?? null;

  const setCurrentQuestionIndex = (sectionIndex: number, qIndex: number) => {
    setActiveSectionIdx(sectionIndex);
    setQuestionIdxBySection((prev) => ({ ...prev, [sectionIndex]: qIndex }));
  };

  const handleSelectOption = (questionId: string, optionIndex: number) => {
    setAnswersMap((prev) => ({ ...prev, [questionId]: optionIndex }));
    dirtyQuestionIdsRef.current.add(questionId);
    setSaveStatus('dirty');
    scheduleDebouncedSave();
  };

  const handleToggleFlag = (questionId: string) => {
    setFlaggedMap((prev) => ({ ...prev, [questionId]: !prev[questionId] }));
  };

  const handlePrevQuestion = () => {
    if (activeQuestionIdx > 0) {
      setCurrentQuestionIndex(activeSectionIdx, activeQuestionIdx - 1);
    } else if (activeSectionIdx > 0) {
      const prevSec = sections[activeSectionIdx - 1];
      setCurrentQuestionIndex(activeSectionIdx - 1, Math.max(0, (prevSec?.questions.length ?? 1) - 1));
    }
  };

  const handleNextQuestion = () => {
    if (activeQuestionIdx < activeQuestions.length - 1) {
      setCurrentQuestionIndex(activeSectionIdx, activeQuestionIdx + 1);
    } else if (activeSectionIdx < sections.length - 1) {
      setCurrentQuestionIndex(activeSectionIdx + 1, 0);
    }
  };

  // Listening Audio Controls
  const handleAudioPlayToggle = async () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (attemptMode === 'strict') {
      if (strictAudioState !== 'idle') return;
      try {
        await audio.play();
        setStrictAudioState('playing');
        setAudioPlaying(true);
        if (firstListeningQuestionId) {
          setAudioPlayedMap((prev) => ({
            ...prev,
            [firstListeningQuestionId]: (prev[firstListeningQuestionId] ?? 0) + 1,
          }));
          dirtyQuestionIdsRef.current.add(firstListeningQuestionId);
          setSaveStatus('dirty');
          scheduleDebouncedSave();
        }
      } catch {
        // Browser autoplay guard or load error
      }
      return;
    }

    // Practice mode: full toggle
    if (audio.paused) {
      try {
        await audio.play();
        setAudioPlaying(true);
      } catch {
        // ignore
      }
    } else {
      audio.pause();
      setAudioPlaying(false);
    }
  };

  const handlePracticeSeek = (nextTime: number) => {
    if (attemptMode !== 'practice' || !audioRef.current) return;
    const clamped = Math.max(0, Math.min(audioDuration || 0, nextTime));
    audioRef.current.currentTime = clamped;
    setAudioCurrentTime(clamped);
  };

  // Counts & statistics
  const sectionCounts = useMemo(() => {
    return sections.map((sec) => {
      const total = sec.questions.length;
      const answered = sec.questions.filter(
        (q) => answersMap[q.id] !== undefined && answersMap[q.id] !== null,
      ).length;
      const flagged = sec.questions.filter((q) => Boolean(flaggedMap[q.id])).length;
      return { total, answered, flagged };
    });
  }, [sections, answersMap, flaggedMap]);

  const totalQuestions = sectionCounts.reduce((acc, s) => acc + s.total, 0);
  const totalAnswered = sectionCounts.reduce((acc, s) => acc + s.answered, 0);
  const totalUnanswered = Math.max(0, totalQuestions - totalAnswered);
  const totalFlagged = sectionCounts.reduce((acc, s) => acc + s.flagged, 0);

  const openSubmitDialog = () => {
    setSubmitError(null);
    if (dirtyQuestionIdsRef.current.size > 0) {
      void flushSaveAnswers();
    }
    submitDialogRef.current?.showModal();
  };

  const optionsList = currentQuestion
    ? Array.isArray(currentQuestion.optionsJson)
      ? currentQuestion.optionsJson
      : currentQuestion.options ?? []
    : [];

  const questionImageSrc = resolveMediaUrl(currentQuestion?.imageUrl);
  const isFirstOverall = activeSectionIdx === 0 && activeQuestionIdx === 0;
  const isLastOverall =
    activeSectionIdx === sections.length - 1 &&
    activeQuestionIdx >= Math.max(0, activeQuestions.length - 1);

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#FCF9F0] px-4 text-[#1E293B]">
        <Loader2 className="h-8 w-8 animate-spin text-[#1E293B]" />
        <p className="mt-3 text-sm font-bold text-[#57534E]">
          Đang chuẩn bị đề thi và đồng bộ đáp án nháp...
        </p>
      </div>
    );
  }

  if (loadError || !session) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#FCF9F0] px-4 text-[#1E293B]">
        <div className="max-w-md rounded-2xl border border-[#DC2626] bg-white p-6 text-center">
          <AlertTriangle className="mx-auto h-9 w-9 text-[#DC2626]" />
          <h1 className="mt-3 text-lg font-extrabold text-[#1E293B]">Không thể mở phòng thi</h1>
          <p className="mt-1.5 text-sm text-[#57534E]">{loadError || 'Không tìm thấy đề thi.'}</p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <Link href="/exams" className="kf-btn-outline px-4 py-2 text-xs font-extrabold">
              Quay lại danh sách đề
            </Link>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="kf-btn-ink px-4 py-2 text-xs font-extrabold"
            >
              Thử lại
            </button>
          </div>
        </div>
      </div>
    );
  }

  const timerTone =
    remainingSeconds !== null && remainingSeconds <= 180
      ? 'border-[#DC2626] bg-[#FEE2E2] text-[#991B1B]'
      : remainingSeconds !== null && remainingSeconds <= 600
        ? 'border-[#D97706] bg-[#FEF3C7] text-[#92400E]'
        : 'border-[#D6CEB8] bg-white text-[#1E293B]';

  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B]">
      {/* Persistent Audio Element for Section 3 Listening */}
      {listeningAudioSrc && (
        <audio
          ref={audioRef}
          src={listeningAudioSrc}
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
            if (attemptMode === 'strict' && e.currentTarget.currentTime < strictMaxTimeRef.current - 0.5) {
              e.currentTarget.currentTime = strictMaxTimeRef.current;
            }
          }}
          onPause={() => {
            // In strict mode prevent accidental pause resuming loop if not ended
            if (attemptMode === 'practice') {
              setAudioPlaying(false);
            }
          }}
          onEnded={() => {
            setAudioPlaying(false);
            if (attemptMode === 'strict') {
              setStrictAudioState('ended');
            }
          }}
        />
      )}

      {/* Sticky Calm Exam Header */}
      <header className="sticky top-0 z-30 border-b border-[#D6CEB8] bg-[#FCF9F0]/95 backdrop-blur">
        <div className="mx-auto max-w-6xl px-4 py-2.5 sm:px-6">
          {/* Top Row: Title + Timer + Save Pill + Submit CTA */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <Link
                href="/exams"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#D6CEB8] bg-white text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B]"
                title="Quay lại danh sách đề thi"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <JlptBadge level={session.exam.jlptLevel} />
                  <h1 className="truncate text-sm font-extrabold text-[#1E293B] sm:text-base">
                    {session.exam.title}
                  </h1>
                  <span
                    className={`hidden shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-extrabold sm:inline-flex ${
                      attemptMode === 'strict'
                        ? 'border-[#1E293B] bg-[#1E293B] text-white'
                        : 'border-[#B45309] bg-[#FEF3C7] text-[#92400E]'
                    }`}
                  >
                    {attemptMode === 'strict' ? 'Strict' : 'Practice'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Auto-save status pill */}
              <div
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                  saveStatus === 'error'
                    ? 'border-[#DC2626] bg-[#FEE2E2] text-[#991B1B]'
                    : saveStatus === 'saving' || saveStatus === 'dirty'
                      ? 'border-[#D97706] bg-[#FEF3C7] text-[#92400E]'
                      : 'border-[#D6CEB8] bg-white text-[#065F46]'
                }`}
              >
                {saveStatus === 'saving' ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    <span>Đang lưu...</span>
                  </>
                ) : saveStatus === 'dirty' ? (
                  <>
                    <Cloud className="h-3 w-3" />
                    <span>Chờ lưu nháp</span>
                  </>
                ) : saveStatus === 'error' ? (
                  <button
                    type="button"
                    onClick={() => void flushSaveAnswers()}
                    className="inline-flex items-center gap-1 underline"
                  >
                    <CloudOff className="h-3 w-3" />
                    <span>Lỗi lưu · Thử lại</span>
                  </button>
                ) : (
                  <>
                    <Check className="h-3 w-3" />
                    <span>Đã lưu nháp</span>
                  </>
                )}
              </div>

              {/* Countdown Timer */}
              <div
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-sm font-extrabold tabular-nums ${timerTone}`}
                title="Thời gian còn lại"
              >
                <Clock className="h-4 w-4" />
                <span>{remainingSeconds !== null ? formatCountdown(remainingSeconds) : '--:--'}</span>
              </div>

              {/* Mobile Navigator Trigger */}
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D6CEB8] bg-white px-2.5 py-1.5 text-xs font-extrabold text-[#1E293B] lg:hidden"
              >
                <Grid2x2 className="h-3.5 w-3.5" />
                <span>
                  {totalAnswered}/{totalQuestions}
                </span>
              </button>

              {/* Submit CTA */}
              <button
                type="button"
                onClick={openSubmitDialog}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#1E293B] px-3.5 py-1.5 text-xs font-extrabold text-white transition hover:bg-[#0F172A] disabled:opacity-60 sm:text-sm"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Nộp bài</span>
              </button>
            </div>
          </div>

          {/* 3 Section Tabs */}
          <div className="mt-2.5 flex items-center gap-2 overflow-x-auto pb-0.5">
            {sections.map((sec, idx) => {
              const active = idx === activeSectionIdx;
              const counts = sectionCounts[idx] ?? { answered: 0, total: 0, flagged: 0 };
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSectionIdx(idx)}
                  className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-extrabold transition ${
                    active
                      ? 'border-[#1E293B] bg-[#FBF2D5] text-[#1E293B]'
                      : 'border-[#E7E0CC] bg-white text-[#57534E] hover:border-[#D6CEB8] hover:text-[#1E293B]'
                  }`}
                >
                  <span>{shortSectionLabel(sec, idx)}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] font-extrabold ${
                      counts.answered === counts.total && counts.total > 0
                        ? 'bg-[#D1FAE5] text-[#065F46]'
                        : 'bg-[#FCF9F0] text-[#57534E]'
                    }`}
                  >
                    {counts.answered}/{counts.total}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Exam Workspace */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="grid items-start gap-6 lg:grid-cols-[1fr_290px]">
          {/* Left: Listening Player (Section 3) + Active Question Card */}
          <div className="min-w-0 space-y-5">
            {/* Listening Audio Player on Section 3 */}
            {activeSection?.sectionType === 'listening' && listeningAudioSrc && (
              <section className="rounded-2xl border border-[#D6CEB8] bg-white p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#1E293B] bg-[#E0F2FE] text-[#075985]">
                      <Headphones className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-sm font-extrabold text-[#1E293B]">
                        Băng Nghe Hiểu (Choukai)
                      </div>
                      <div className="text-xs font-medium text-[#57534E]">
                        {attemptMode === 'strict'
                          ? 'Chế độ Strict: băng nghe chỉ phát 1 lần như thi thật'
                          : 'Chế độ Practice: có thể tạm dừng, tua và đổi tốc độ'}
                      </div>
                    </div>
                  </div>

                  {attemptMode === 'strict' ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#DC2626]/40 bg-[#FEE2E2] px-2.5 py-1 text-[11px] font-extrabold text-[#991B1B]">
                      <Lock className="h-3 w-3" />
                      Phát 1 lần
                    </span>
                  ) : (
                    <div className="flex items-center gap-1 rounded-xl border border-[#D6CEB8] bg-[#FCF9F0] p-1">
                      {([0.85, 1, 1.25] as const).map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => setPlaybackRate(rate)}
                          className={`rounded-lg px-2 py-1 text-xs font-extrabold transition ${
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
                      disabled={strictAudioState !== 'idle'}
                      className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-extrabold transition ${
                        strictAudioState === 'idle'
                          ? 'border-[#1E293B] bg-[#1E293B] text-white hover:bg-[#0F172A]'
                          : strictAudioState === 'playing'
                            ? 'cursor-not-allowed border-[#0284C7] bg-[#E0F2FE] text-[#075985]'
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
                          <Volume2 className="h-3.5 w-3.5 animate-pulse" />
                          <span>Đang phát (đã khóa tua lại)</span>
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
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#1E293B] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-[#0F172A]"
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
                        className="inline-flex items-center gap-1 rounded-xl border border-[#D6CEB8] bg-[#FCF9F0] px-2.5 py-2 text-xs font-bold text-[#1E293B] hover:border-[#1E293B]"
                        title="Tua lùi 5 giây"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>-5s</span>
                      </button>
                    </div>
                  )}

                  {/* Progress bar */}
                  <div className="flex min-w-[200px] flex-1 items-center gap-2.5">
                    <span className="font-mono text-xs font-bold text-[#57534E] tabular-nums">
                      {formatAudioTime(audioCurrentTime)}
                    </span>

                    {attemptMode === 'practice' ? (
                      <input
                        type="range"
                        min={0}
                        max={audioDuration || 0}
                        step={0.5}
                        value={Math.min(audioCurrentTime, audioDuration || 0)}
                        onChange={(e) => handlePracticeSeek(Number(e.target.value))}
                        aria-label="Thanh tua audio nghe hiểu"
                        className="h-2 flex-1 cursor-pointer accent-[#1E293B]"
                      />
                    ) : (
                      <div className="h-2 flex-1 overflow-hidden rounded-full border border-[#D6CEB8] bg-[#FCF9F0]">
                        <div
                          className="h-full bg-[#0284C7] transition-all"
                          style={{
                            width: `${
                              audioDuration > 0
                                ? Math.min(100, (audioCurrentTime / audioDuration) * 100)
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                    )}

                    <span className="font-mono text-xs font-bold text-[#57534E] tabular-nums">
                      {formatAudioTime(audioDuration)}
                    </span>
                  </div>
                </div>
              </section>
            )}

            {/* Question Card — Calm & Distraction-Free */}
            {currentQuestion ? (
              <article className="rounded-2xl border border-[#D6CEB8] bg-white p-5 sm:p-7">
                {/* Mondai Header Strip */}
                {(currentQuestion.mondai || currentQuestion.mondaiInstruction) && (
                  <div className="mb-5 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {currentQuestion.mondai && (
                        <span className="rounded-md border border-[#1E293B] bg-[#FBF2D5] px-2 py-0.5 text-xs font-extrabold text-[#1E293B]">
                          {currentQuestion.mondai}
                        </span>
                      )}
                      <span className="text-xs font-bold text-[#57534E]">
                        {activeSection?.title}
                      </span>
                    </div>
                    {currentQuestion.mondaiInstruction && (
                      <p className="mt-1.5 text-sm leading-relaxed text-[#334155]">
                        {currentQuestion.mondaiInstruction}
                      </p>
                    )}
                  </div>
                )}

                {/* Question Number + Flag Action */}
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-8 items-center rounded-lg border border-[#1E293B] bg-[#1E293B] px-3 text-xs font-extrabold text-white">
                      Câu {activeQuestionIdx + 1} / {activeQuestions.length}
                    </span>
                    <span className="rounded-full border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-0.5 text-[11px] font-bold text-[#57534E] uppercase">
                      {currentQuestion.skillTag}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleFlag(currentQuestion.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition ${
                      flaggedMap[currentQuestion.id]
                        ? 'border-[#D97706] bg-[#FEF3C7] text-[#92400E]'
                        : 'border-[#D6CEB8] bg-white text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B]'
                    }`}
                  >
                    <Flag
                      className={`h-3.5 w-3.5 ${
                        flaggedMap[currentQuestion.id] ? 'fill-[#D97706] text-[#D97706]' : ''
                      }`}
                    />
                    <span>
                      {flaggedMap[currentQuestion.id] ? 'Đã đánh dấu xem lại' : 'Đánh dấu xem lại'}
                    </span>
                  </button>
                </div>

                {/* Reading Passage (with Markdown Table & 【...】 support) */}
                {currentQuestion.passageText && (
                  <div className="mb-5">
                    <ExamPassageBox passageText={currentQuestion.passageText} />
                  </div>
                )}

                {/* Illustration Image if present */}
                {questionImageSrc && (
                  <figure className="mb-5 overflow-hidden rounded-2xl border border-[#D6CEB8] bg-[#FFFDF7] p-3 text-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={questionImageSrc}
                      alt={`Hình minh họa câu ${activeQuestionIdx + 1}`}
                      className="mx-auto max-h-[380px] w-auto rounded-lg object-contain"
                    />
                  </figure>
                )}

                {/* Prompt Text with 【...】 Underlined Highlight */}
                <div className="mb-6 rounded-xl border border-[#EFE8D5] bg-[#FFFDF7] px-4 py-4">
                  <ExamPromptText text={currentQuestion.promptText} />
                </div>

                {/* Options List (3 or 4 radio choices) */}
                <div className="space-y-2.5" role="radiogroup" aria-label="Chọn đáp án">
                  {optionsList.map((optText, optIdx) => {
                    const selected = answersMap[currentQuestion.id] === optIdx;
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => handleSelectOption(currentQuestion.id, optIdx)}
                        className={`flex w-full items-start gap-3 rounded-xl border px-4 py-3.5 text-left transition ${
                          selected
                            ? 'border-[#1E293B] bg-[#FBF2D5] text-[#1E293B] ring-1 ring-[#1E293B]'
                            : 'border-[#D6CEB8] bg-white text-[#1E293B] hover:border-[#1E293B]/60 hover:bg-[#FCF9F0]'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-extrabold ${
                            selected
                              ? 'border-[#1E293B] bg-[#1E293B] text-white'
                              : 'border-[#CBD5E1] bg-[#FCF9F0] text-[#57534E]'
                          }`}
                        >
                          {optIdx + 1}
                        </span>
                        <span className="flex-1 whitespace-pre-line pt-0.5 text-[15px] font-medium leading-relaxed">
                          {optText}
                        </span>
                        {selected && (
                          <CheckCircle2 className="mt-1 h-4.5 w-4.5 shrink-0 text-[#059669]" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Prev / Next Navigation Footer */}
                <div className="mt-6 flex items-center justify-between gap-3 border-t border-[#EFE8D5] pt-5">
                  <button
                    type="button"
                    onClick={handlePrevQuestion}
                    disabled={isFirstOverall}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#D6CEB8] bg-white px-4 py-2 text-sm font-bold text-[#1E293B] hover:border-[#1E293B] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>Câu trước</span>
                  </button>

                  {isLastOverall ? (
                    <button
                      type="button"
                      onClick={openSubmitDialog}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#FACC15] px-5 py-2 text-sm font-extrabold text-[#1E293B] hover:bg-[#FDE047]"
                    >
                      <Send className="h-4 w-4" />
                      <span>Hoàn tất &amp; Nộp bài</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleNextQuestion}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#1E293B] px-5 py-2 text-sm font-extrabold text-white hover:bg-[#0F172A]"
                    >
                      <span>
                        {activeQuestionIdx >= activeQuestions.length - 1
                          ? 'Sang Phần tiếp theo'
                          : 'Câu tiếp theo'}
                      </span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </article>
            ) : (
              <div className="rounded-2xl border border-[#D6CEB8] bg-white p-8 text-center text-sm text-[#57534E]">
                Phần thi này hiện chưa có câu hỏi.
              </div>
            )}
          </div>

          {/* Right: Sticky Desktop Question Navigator Grid */}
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
                  {activeQuestions.map((q, idx) => {
                    const isCurrent = idx === activeQuestionIdx;
                    const isAnswered =
                      answersMap[q.id] !== undefined && answersMap[q.id] !== null;
                    const isFlagged = Boolean(flaggedMap[q.id]);

                    let cellStyle =
                      'border-[#D6CEB8] bg-white text-[#57534E] hover:border-[#1E293B]';
                    if (isFlagged) {
                      cellStyle = 'border-[#D97706] bg-[#FEF3C7] text-[#92400E]';
                    } else if (isAnswered) {
                      cellStyle = 'border-[#059669] bg-[#D1FAE5] text-[#065F46]';
                    }

                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setCurrentQuestionIndex(activeSectionIdx, idx)}
                        className={`relative flex h-9 items-center justify-center rounded-lg border text-xs font-extrabold transition ${cellStyle} ${
                          isCurrent ? 'ring-2 ring-[#1E293B] ring-offset-1' : ''
                        }`}
                      >
                        {idx + 1}
                        {isFlagged && (
                          <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-[#D97706]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={openSubmitDialog}
                className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#1E293B] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#0F172A]"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Nộp bài ({totalAnswered}/{totalQuestions})</span>
              </button>
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile Collapsible Question Navigator Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 flex items-end bg-black/40 lg:hidden">
          <div className="max-h-[80vh] w-full overflow-y-auto rounded-t-3xl border-t-2 border-[#1E293B] bg-[#FCF9F0] p-5">
            <div className="flex items-center justify-between border-b border-[#E7E0CC] pb-3">
              <div>
                <h2 className="text-base font-extrabold text-[#1E293B]">Bảng điều hướng câu hỏi</h2>
                <p className="text-xs font-semibold text-[#57534E]">
                  Đã làm {totalAnswered}/{totalQuestions} câu · Đánh dấu {totalFlagged} câu
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#1E293B] bg-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {sections.map((sec, sIdx) => (
                <div key={sec.id}>
                  <div className="mb-2 text-xs font-extrabold text-[#1E293B]">
                    {shortSectionLabel(sec, sIdx)} ({sectionCounts[sIdx]?.answered ?? 0}/
                    {sec.questions.length})
                  </div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {sec.questions.map((q, qIdx) => {
                      const isCurrent = sIdx === activeSectionIdx && qIdx === activeQuestionIdx;
                      const isAnswered =
                        answersMap[q.id] !== undefined && answersMap[q.id] !== null;
                      const isFlagged = Boolean(flaggedMap[q.id]);

                      let cellStyle = 'border-[#D6CEB8] bg-white text-[#57534E]';
                      if (isFlagged) cellStyle = 'border-[#D97706] bg-[#FEF3C7] text-[#92400E]';
                      else if (isAnswered) cellStyle = 'border-[#059669] bg-[#D1FAE5] text-[#065F46]';

                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => {
                            setCurrentQuestionIndex(sIdx, qIdx);
                            setMobileNavOpen(false);
                          }}
                          className={`flex h-9 items-center justify-center rounded-lg border text-xs font-extrabold ${cellStyle} ${
                            isCurrent ? 'ring-2 ring-[#1E293B]' : ''
                          }`}
                        >
                          {qIdx + 1}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Native <dialog closedby="any"> Submit Confirmation Modal */}
      <dialog
        ref={submitDialogRef}
        closedby="any"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-0 text-[#1E293B] shadow-[4px_4px_0_#1E293B] backdrop:bg-black/45"
      >
        <div className="p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-[#1E293B]">Xác nhận nộp bài thi?</h2>
              <p className="mt-1 text-xs font-medium text-[#57534E]">
                Sau khi nộp bài, hệ thống sẽ chấm điểm 3 phần và kiểm tra mốc điểm liệt{' '}
                {session.exam.passSectionMinScore}/60.
              </p>
            </div>
            <button
              type="button"
              onClick={() => submitDialogRef.current?.close()}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#D6CEB8] bg-white text-[#57534E] hover:border-[#1E293B]"
              aria-label="Đóng hộp thoại"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-[#059669] bg-[#D1FAE5]/70 px-3.5 py-2.5">
              <div className="text-[11px] font-bold text-[#065F46]">Đã trả lời</div>
              <div className="text-xl font-extrabold text-[#065F46]">
                {totalAnswered} / {totalQuestions}
              </div>
            </div>
            <div
              className={`rounded-xl border px-3.5 py-2.5 ${
                totalUnanswered > 0
                  ? 'border-[#D97706] bg-[#FEF3C7]'
                  : 'border-[#D6CEB8] bg-white'
              }`}
            >
              <div className="text-[11px] font-bold text-[#92400E]">Chưa trả lời</div>
              <div className="text-xl font-extrabold text-[#1E293B]">{totalUnanswered} câu</div>
            </div>
          </div>

          {totalUnanswered > 0 && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#D97706] bg-[#FEF9E7] px-3.5 py-2.5 text-xs font-semibold text-[#92400E]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Bạn vẫn còn <strong>{totalUnanswered} câu chưa chọn đáp án</strong>. Các câu bỏ
                trống sẽ được tính là sai.
              </span>
            </div>
          )}

          {submitError && (
            <div className="mt-3 rounded-xl border border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B]">
              {submitError}
            </div>
          )}

          <div className="mt-5 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => submitDialogRef.current?.close()}
              disabled={submitting}
              className="kf-btn-outline px-4 py-2 text-xs font-extrabold"
            >
              Quay lại làm bài
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmSubmit()}
              disabled={submitting}
              className="kf-btn-ink inline-flex items-center gap-1.5 px-5 py-2 text-xs font-extrabold disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Đang chấm bài...</span>
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  <span>Xác nhận nộp bài</span>
                </>
              )}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}

export default function ExamTakePage() {
  return (
    <RequireAuth>
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-[#FCF9F0]">
            <Loader2 className="h-7 w-7 animate-spin text-[#1E293B]" />
          </div>
        }
      >
        <ExamRunnerInner />
      </Suspense>
    </RequireAuth>
  );
}
