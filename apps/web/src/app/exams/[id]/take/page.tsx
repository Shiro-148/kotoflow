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
  Bookmark,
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
import { ExamNotesDrawer, type DrawerFocusRequest } from '@/components/exam-notes-drawer';
import { ExamSelectionToolbar } from '@/components/exam-selection-toolbar';
import { JlptBadge } from '@/components/ui-helpers';
import { useExamNotes } from '@/hooks/use-exam-notes';
import { useTextSelection } from '@/hooks/use-text-selection';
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
  const [notesDrawerOpen, setNotesDrawerOpen] = useState(false);
  const [drawerFocusRequest, setDrawerFocusRequest] = useState<DrawerFocusRequest | null>(null);
  const [headerHeight, setHeaderHeight] = useState(112);

  // Sticky exam header ref for responsive selection toolbar offset
  const headerRef = useRef<HTMLElement | null>(null);
  // Pointer drag start position to distinguish click vs text-drag selection on radio options
  const optionPointerDownRef = useRef<{ x: number; y: number } | null>(null);

  // Listening Audio Player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioCurrentTime, setAudioCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<0.85 | 1 | 1.25>(1);
  const [strictAudioState, setStrictAudioState] = useState<
    'idle' | 'playing' | 'paused' | 'ended'
  >('idle');
  const strictMaxTimeRef = useRef(0);

  // Refs for stable autosave, submit, & strict-mode double-mount deduplication
  const startRequestRef = useRef<{
    key: string;
    promise: Promise<ExamStartResponseDto>;
  } | null>(null);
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
  const isStrictMode = attemptMode === 'strict';

  const examNotes = useExamNotes({
    examId: session?.exam?.id || examId,
    attemptId: session?.attempt?.id ?? null,
    examTitle: session?.exam?.title ?? '',
    isStrictMode,
    enabled: Boolean(session?.exam?.id),
  });

  const activeSection = sections[activeSectionIdx] ?? null;
  const activeQuestions = activeSection?.questions ?? [];
  const activeQuestionIdx = Math.min(
    questionIdxBySection[activeSectionIdx] ?? 0,
    Math.max(0, activeQuestions.length - 1),
  );
  const currentQuestion: ExamQuestionDto | null = activeQuestions[activeQuestionIdx] ?? null;
  const currentQuestionLabel = currentQuestion
    ? `P${activeSectionIdx + 1} · Câu ${activeQuestionIdx + 1}`
    : null;

  const { selection, isFinePointer, pointerInToolbarRef, clearSelection } = useTextSelection({
    disabled: loading || !currentQuestion,
    resetKey: `${activeSectionIdx}-${activeQuestionIdx}`,
    stickyHeaderHeight: headerHeight,
  });

  // Measure sticky header height dynamically so floating selection toolbar clears wrapped mobile headers
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof window === 'undefined') return;
    const update = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) setHeaderHeight(h);
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update, { passive: true });
      return () => window.removeEventListener('resize', update);
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading]);

  // Close mobile Question Navigator drawer on Escape
  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  const handleOpenNoteInDrawer = useCallback(
    (opts: { noteId: string; focusField?: 'userNote' | 'meaningVi' | 'card' }) => {
      setNotesDrawerOpen(true);
      setDrawerFocusRequest({
        noteId: opts.noteId,
        field: opts.focusField ?? 'card',
        nonce: Date.now(),
      });
    },
    [],
  );

  const handleJumpToQuestionById = useCallback(
    (questionId: string) => {
      for (let sIdx = 0; sIdx < sections.length; sIdx += 1) {
        const qIdx = sections[sIdx].questions.findIndex((q) => q.id === questionId);
        if (qIdx >= 0) {
          setActiveSectionIdx(sIdx);
          setQuestionIdxBySection((prev) => ({ ...prev, [sIdx]: qIdx }));
          return;
        }
      }
    },
    [sections],
  );

  const handleSaveSingleSrs = useCallback(
    async (input: {
      surfaceText: string;
      questionId?: string | null;
      questionLabel?: string | null;
      contextSentence?: string | null;
      lemma?: string | null;
      reading?: string | null;
      meaningVi?: string | null;
    }): Promise<{ status: 'added' | 'exists'; deckId?: string }> => {
      if (isStrictMode) {
        throw new Error('Không thể lưu trực tiếp Flashcard trong chế độ Strict.');
      }
      const pinned = await examNotes.pinNote(input);
      const res = await examNotes.exportToSrs({
        noteIds: [pinned.note.id],
        allowEmptyMeaning: true,
      });
      return {
        status: res.addedCount > 0 ? 'added' : 'exists',
        deckId: res.deckId,
      };
    },
    [isStrictMode, examNotes],
  );

  const listeningSection = useMemo(
    () => sections.find((s) => s.sectionType === 'listening') ?? null,
    [sections],
  );

  const listeningAudioSrc = useMemo(() => {
    const rawUrl =
      listeningSection?.sectionAudioUrl ??
      listeningSection?.questions?.find((q) => Boolean(q.audioUrl))?.audioUrl ??
      null;
    return resolveMediaUrl(rawUrl);
  }, [listeningSection]);

  const firstListeningQuestionId = listeningSection?.questions?.[0]?.id ?? null;

  // Start or resume attempt on mount (deduplicated across React Strict Mode double-mount)
  useEffect(() => {
    if (!examId) return;

    let cancelled = false;
    const requestKey = `${examId}:${requestedMode}:${requestedRestart ? '1' : '0'}`;

    if (!startRequestRef.current || startRequestRef.current.key !== requestKey) {
      startRequestRef.current = {
        key: requestKey,
        promise: examsApi.startExam(examId, {
          mode: requestedMode,
          restart: requestedRestart,
        }),
      };
    }

    setLoading(true);
    setLoadError(null);

    startRequestRef.current.promise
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
        if (startRequestRef.current?.key === requestKey) {
          startRequestRef.current = null;
        }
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
      if (strictAudioState === 'ended') return;

      // Pause if currently playing
      if (!audio.paused) {
        audio.pause();
        setStrictAudioState('paused');
        setAudioPlaying(false);
        return;
      }

      // Start (from idle) or resume (from paused) without rewinding
      try {
        await audio.play();
        setStrictAudioState('playing');
        setAudioPlaying(true);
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
          onPlay={() => {
            setAudioPlaying(true);
            if (attemptMode === 'strict') {
              setStrictAudioState('playing');
            }
          }}
          onPause={(e) => {
            setAudioPlaying(false);
            if (attemptMode === 'strict' && !e.currentTarget.ended) {
              setStrictAudioState((prev) => (prev === 'ended' ? 'ended' : 'paused'));
            }
          }}
          onEnded={() => {
            setAudioPlaying(false);
            if (attemptMode === 'strict') {
              setStrictAudioState('ended');
              if (firstListeningQuestionId) {
                setAudioPlayedMap((prev) => ({
                  ...prev,
                  [firstListeningQuestionId]: (prev[firstListeningQuestionId] ?? 0) + 1,
                }));
                dirtyQuestionIdsRef.current.add(firstListeningQuestionId);
                setSaveStatus('dirty');
                scheduleDebouncedSave();
              }
            }
          }}
        />
      )}

      {/* Sticky Calm Exam Header */}
      <header
        ref={headerRef}
        className="sticky top-0 z-30 border-b border-[#D6CEB8] bg-[#FCF9F0]/95 backdrop-blur"
      >
        <div className="mx-auto max-w-6xl px-3 py-2.5 sm:px-6">
          {/* Top Row: Title + Timer + Save Pill + Submit CTA */}
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-2.5">
            <div className="flex w-full min-w-0 items-center gap-2 sm:gap-2.5 lg:w-auto lg:flex-1">
              <Link
                href="/exams"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#D6CEB8] bg-white text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B]"
                title="Quay lại danh sách đề thi"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-2">
                  <JlptBadge level={session.exam.jlptLevel} className="shrink-0" />
                  <h1 className="min-w-0 flex-1 truncate text-sm font-extrabold text-[#1E293B] sm:text-base">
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

            <div className="flex w-full flex-wrap items-center justify-between gap-1.5 sm:gap-2 lg:w-auto lg:justify-end">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {/* Quick Pause button if audio is playing while user is on Section 1 or 2 */}
                {audioPlaying && activeSection?.sectionType !== 'listening' && (
                  <button
                    type="button"
                    onClick={() => void handleAudioPlayToggle()}
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#0284C7] bg-[#E0F2FE] px-2.5 py-1 text-[11px] font-extrabold text-[#075985] transition hover:bg-[#BAE6FD]"
                    title="Tạm dừng băng nghe đang phát"
                  >
                    <Volume2 className="h-3 w-3 shrink-0 animate-pulse" />
                    <span className="sm:hidden">Dừng nghe</span>
                    <span className="hidden sm:inline">Tạm dừng nghe</span>
                  </button>
                )}

                {/* Auto-save status pill */}
                <div
                  className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-1 text-[11px] font-bold sm:gap-1.5 sm:px-2.5 ${
                    saveStatus === 'error'
                      ? 'border-[#DC2626] bg-[#FEE2E2] text-[#991B1B]'
                      : saveStatus === 'saving' || saveStatus === 'dirty'
                        ? 'border-[#D97706] bg-[#FEF3C7] text-[#92400E]'
                        : 'border-[#D6CEB8] bg-white text-[#065F46]'
                  }`}
                >
                  {saveStatus === 'saving' ? (
                    <>
                      <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                      <span>Đang lưu...</span>
                    </>
                  ) : saveStatus === 'dirty' ? (
                    <>
                      <Cloud className="h-3 w-3 shrink-0" />
                      <span className="sm:hidden">Chờ lưu</span>
                      <span className="hidden sm:inline">Chờ lưu nháp</span>
                    </>
                  ) : saveStatus === 'error' ? (
                    <button
                      type="button"
                      onClick={() => void flushSaveAnswers()}
                      className="inline-flex items-center gap-1 underline"
                    >
                      <CloudOff className="h-3 w-3 shrink-0" />
                      <span className="sm:hidden">Thử lại</span>
                      <span className="hidden sm:inline">Lỗi lưu · Thử lại</span>
                    </button>
                  ) : (
                    <>
                      <Check className="h-3 w-3 shrink-0" />
                      <span className="sm:hidden">Đã lưu</span>
                      <span className="hidden sm:inline">Đã lưu nháp</span>
                    </>
                  )}
                </div>

                {/* Countdown Timer */}
                <div
                  className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 py-1.5 font-mono text-xs font-extrabold tabular-nums sm:px-3 sm:text-sm ${timerTone}`}
                  title="Thời gian còn lại"
                >
                  <Clock className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                  <span>{remainingSeconds !== null ? formatCountdown(remainingSeconds) : '--:--'}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {/* Exam Word Notes Drawer Trigger */}
                <button
                  type="button"
                  onClick={() => setNotesDrawerOpen((v) => !v)}
                  aria-expanded={notesDrawerOpen}
                  className={`inline-flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border px-2 py-1.5 text-xs font-extrabold transition sm:gap-1.5 sm:px-2.5 ${
                    notesDrawerOpen
                      ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B]'
                      : 'border-[#D6CEB8] bg-white text-[#1E293B] hover:border-[#1E293B] hover:bg-[#FBF2D5]'
                  }`}
                  title="Mở Sổ từ đề này"
                >
                  <Bookmark className="h-3.5 w-3.5 shrink-0 text-[#92400E]" />
                  <span>Sổ từ ({examNotes.notes.length})</span>
                </button>

                {/* Mobile & Portrait Tablet Question Navigator Trigger */}
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(true)}
                  aria-expanded={mobileNavOpen}
                  aria-label={`Mở phiếu câu hỏi (${totalAnswered}/${totalQuestions})`}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-[#1E293B] bg-[#FBF2D5] px-2 py-1.5 text-xs font-extrabold text-[#1E293B] transition hover:bg-[#FACC15] sm:gap-1.5 sm:px-2.5 lg:hidden"
                >
                  <Grid2x2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Phiếu câu hỏi ({totalAnswered}/{totalQuestions})
                  </span>
                </button>

                {/* Submit CTA */}
                <button
                  type="button"
                  onClick={openSubmitDialog}
                  disabled={submitting}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-[#1E293B] bg-[#1E293B] px-2.5 py-1.5 text-xs font-extrabold text-white transition hover:bg-[#0F172A] disabled:opacity-60 sm:gap-1.5 sm:px-3.5 sm:text-sm"
                >
                  <Send className="h-3.5 w-3.5 shrink-0" />
                  <span>Nộp bài</span>
                </button>
              </div>
            </div>
          </div>

          {/* 3 Section Tabs */}
          <div className="mt-2.5 flex min-w-0 max-w-full items-center gap-2 overflow-x-auto pb-0.5 touch-pan-x">
            {sections.map((sec, idx) => {
              const active = idx === activeSectionIdx;
              const counts = sectionCounts[idx] ?? { answered: 0, total: 0, flagged: 0 };
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSectionIdx(idx)}
                  className={`inline-flex min-h-[36px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-extrabold transition ${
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
      <main className="mx-auto max-w-6xl px-3 py-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-6">
        <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_290px]">
          {/* Left: Listening Player (Section 3) + Active Question Card */}
          <div className="min-w-0 space-y-5">
            {/* Listening Audio Player on Section 3 */}
            {activeSection?.sectionType === 'listening' && listeningAudioSrc && (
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
                          className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-extrabold transition sm:min-h-0 sm:px-2 ${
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
                      className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-extrabold transition ${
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
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#1E293B] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-[#0F172A]"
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
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#D6CEB8] bg-[#FCF9F0] px-3 py-2 text-xs font-bold text-[#1E293B] hover:border-[#1E293B]"
                        title="Tua lùi 5 giây"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>-5s</span>
                      </button>
                    </div>
                  )}

                  {/* Progress bar */}
                  <div className="flex w-full min-w-0 basis-full items-center gap-2.5 sm:w-auto sm:min-w-[200px] sm:basis-auto sm:flex-1">
                    <span className="shrink-0 font-mono text-xs font-bold text-[#57534E] tabular-nums">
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
                        className="h-2 min-w-0 flex-1 cursor-pointer accent-[#1E293B]"
                      />
                    ) : (
                      <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full border border-[#D6CEB8] bg-[#FCF9F0]">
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

                    <span className="shrink-0 font-mono text-xs font-bold text-[#57534E] tabular-nums">
                      {formatAudioTime(audioDuration)}
                    </span>
                  </div>
                </div>
              </section>
            )}

            {/* Subtle notice when Listening section has no bundled audio file */}
            {activeSection?.sectionType === 'listening' && !listeningAudioSrc && (
              <div className="flex items-center gap-2.5 rounded-2xl border border-[#E7E0CC] bg-[#FEF9E7] px-4 py-3 text-xs font-semibold text-[#92400E]">
                <Headphones className="h-4 w-4 shrink-0" />
                <span>
                  Đề thi này hiện chưa có tệp âm thanh Nghe hiểu. Bạn vẫn có thể luyện câu hỏi và xem đầy đủ Script nghe sau khi nộp bài.
                </span>
              </div>
            )}

            {/* Question Card — Calm & Distraction-Free */}
            {currentQuestion ? (
              <article
                data-question-card="true"
                data-question-id={currentQuestion.id}
                data-question-label={currentQuestionLabel ?? undefined}
                className="min-w-0 rounded-2xl border border-[#D6CEB8] bg-white p-4 sm:p-7"
              >
                {/* Mondai Header Strip */}
                {(currentQuestion.mondai || currentQuestion.mondaiInstruction) && (
                  <div className="mb-4 min-w-0 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] px-3.5 py-3 sm:mb-5 sm:px-4">
                    <div className="flex select-none flex-wrap items-center gap-2">
                      {currentQuestion.mondai && (
                        <span className="rounded-md border border-[#1E293B] bg-[#FBF2D5] px-2 py-0.5 text-xs font-extrabold text-[#1E293B]">
                          {currentQuestion.mondai}
                        </span>
                      )}
                      <span className="min-w-0 break-words text-xs font-bold text-[#57534E]">
                        {activeSection?.title}
                      </span>
                    </div>
                    {currentQuestion.mondaiInstruction && (
                      <p
                        data-exam-selectable="true"
                        className="mt-1.5 break-words text-sm leading-relaxed text-[#334155]"
                      >
                        {currentQuestion.mondaiInstruction}
                      </p>
                    )}
                  </div>
                )}

                {/* Question Number + Flag Action */}
                <div className="mb-4 flex select-none flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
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
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition ${
                      flaggedMap[currentQuestion.id]
                        ? 'border-[#D97706] bg-[#FEF3C7] text-[#92400E]'
                        : 'border-[#D6CEB8] bg-white text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B]'
                    }`}
                  >
                    <Flag
                      className={`h-3.5 w-3.5 shrink-0 ${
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
                  <div data-exam-selectable="true" className="mb-5 min-w-0 max-w-full">
                    <ExamPassageBox passageText={currentQuestion.passageText} />
                  </div>
                )}

                {/* Illustration Image if present */}
                {questionImageSrc && (
                  <figure className="mb-5 overflow-hidden rounded-2xl border border-[#D6CEB8] bg-[#FFFDF7] p-2.5 text-center sm:p-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={questionImageSrc}
                      alt={`Hình minh họa câu ${activeQuestionIdx + 1}`}
                      className="mx-auto h-auto max-h-[380px] max-w-full rounded-lg object-contain"
                    />
                  </figure>
                )}

                {/* Prompt Text with 【...】 Underlined Highlight */}
                <div
                  data-exam-selectable="true"
                  className="mb-5 min-w-0 rounded-xl border border-[#EFE8D5] bg-[#FFFDF7] px-3.5 py-3.5 sm:mb-6 sm:px-4 sm:py-4"
                >
                  <ExamPromptText text={currentQuestion.promptText} />
                </div>

                {/* Options List (3 or 4 drag-selectable radio choices) */}
                <div className="space-y-2.5" role="radiogroup" aria-label="Chọn đáp án">
                  {optionsList.map((optText, optIdx) => {
                    const selected = answersMap[currentQuestion.id] === optIdx;
                    return (
                      <div
                        key={optIdx}
                        role="radio"
                        aria-checked={selected}
                        tabIndex={0}
                        onPointerDown={(e) => {
                          optionPointerDownRef.current = { x: e.clientX, y: e.clientY };
                        }}
                        onClick={(e) => {
                          const start = optionPointerDownRef.current;
                          optionPointerDownRef.current = null;
                          if (
                            start &&
                            Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4
                          ) {
                            return;
                          }
                          const sel = window.getSelection();
                          if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
                            return;
                          }
                          handleSelectOption(currentQuestion.id, optIdx);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === ' ' || e.key === 'Enter') {
                            e.preventDefault();
                            handleSelectOption(currentQuestion.id, optIdx);
                          }
                        }}
                        className={`flex min-h-[52px] w-full min-w-0 cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E293B] sm:px-4 sm:py-3.5 ${
                          selected
                            ? 'border-[#1E293B] bg-[#FBF2D5] text-[#1E293B] ring-1 ring-[#1E293B]'
                            : 'border-[#D6CEB8] bg-white text-[#1E293B] hover:border-[#1E293B]/60 hover:bg-[#FCF9F0]'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-7 w-7 shrink-0 select-none items-center justify-center rounded-full border text-xs font-extrabold ${
                            selected
                              ? 'border-[#1E293B] bg-[#1E293B] text-white'
                              : 'border-[#CBD5E1] bg-[#FCF9F0] text-[#57534E]'
                          }`}
                        >
                          {optIdx + 1}
                        </span>
                        <span
                          data-exam-selectable="true"
                          className="min-w-0 flex-1 cursor-text select-text break-words whitespace-pre-line pt-0.5 text-[15px] font-medium leading-relaxed [overflow-wrap:anywhere]"
                        >
                          {optText}
                        </span>
                        {selected && (
                          <CheckCircle2 className="mt-1 h-4.5 w-4.5 shrink-0 select-none text-[#059669]" />
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Prev / Next Navigation Footer */}
                <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5 border-t border-[#EFE8D5] pt-5 pb-[env(safe-area-inset-bottom)]">
                  <button
                    type="button"
                    onClick={handlePrevQuestion}
                    disabled={isFirstOverall}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#D6CEB8] bg-white px-3.5 py-2.5 text-sm font-bold text-[#1E293B] hover:border-[#1E293B] disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none sm:px-4 sm:py-2"
                  >
                    <ChevronLeft className="h-4 w-4 shrink-0" />
                    <span>Câu trước</span>
                  </button>

                  {isLastOverall ? (
                    <button
                      type="button"
                      onClick={openSubmitDialog}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#FACC15] px-4 py-2.5 text-sm font-extrabold text-[#1E293B] hover:bg-[#FDE047] sm:flex-none sm:px-5 sm:py-2"
                    >
                      <Send className="h-4 w-4 shrink-0" />
                      <span>Hoàn tất &amp; Nộp bài</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleNextQuestion}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#1E293B] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#0F172A] sm:flex-none sm:px-5 sm:py-2"
                    >
                      <span className="truncate">
                        {activeQuestionIdx >= activeQuestions.length - 1
                          ? 'Sang Phần tiếp theo'
                          : 'Câu tiếp theo'}
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0" />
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

            {/* Compact Sổ từ card under Question Navigator */}
            <div className="mt-3 rounded-2xl border border-[#D6CEB8] bg-white p-3.5">
              <button
                type="button"
                onClick={() => setNotesDrawerOpen((v) => !v)}
                className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#1E293B] bg-[#FBF2D5] px-3 py-2 text-xs font-extrabold text-[#1E293B] transition hover:bg-[#FACC15]"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Bookmark className="h-3.5 w-3.5 text-[#92400E]" />
                  <span>Sổ từ đề này</span>
                </span>
                <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-extrabold text-[#1E293B]">
                  {examNotes.notes.length}
                </span>
              </button>
              <p className="mt-2 text-[11px] leading-relaxed text-[#57534E]">
                {isStrictMode
                  ? 'Bôi đen từ cần ghi nhớ để ghim lại. Nghĩa & Flashcard mở sau khi nộp bài.'
                  : 'Bôi đen từ bất kỳ để tra nhanh, ghim vào Sổ từ hoặc lưu ngay thành Flashcard.'}
              </p>
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile & Tablet Slide-Over Question Navigator Drawer */}
      {mobileNavOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Phiếu tô đáp án"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setMobileNavOpen(false);
            }
          }}
          className="fixed inset-0 z-40 flex items-end bg-black/45 backdrop-blur-[1px] lg:hidden"
        >
          <div className="flex max-h-[85dvh] w-full flex-col rounded-t-3xl border-t-2 border-[#1E293B] bg-[#FCF9F0] shadow-[0_-6px_24px_rgba(30,41,59,0.2)]">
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
                onClick={() => setMobileNavOpen(false)}
                aria-label="Đóng phiếu câu hỏi"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FBF2D5]"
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
                          className={`relative flex h-10 items-center justify-center rounded-lg border text-xs font-extrabold transition ${cellStyle} ${
                            isCurrent ? 'ring-2 ring-[#1E293B] ring-offset-1' : ''
                          }`}
                        >
                          {qIdx + 1}
                          {isFlagged && (
                            <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-[#D97706]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Sticky Drawer Footer Submit CTA */}
            <div className="shrink-0 border-t border-[#E7E0CC] bg-white px-4 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-5">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  openSubmitDialog();
                }}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#1E293B] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#0F172A]"
              >
                <Send className="h-4 w-4" />
                <span>Nộp bài ({totalAnswered}/{totalQuestions})</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Selection Toolbar (Strict = Zero Spoilers, Practice = Full Assist) */}
      <ExamSelectionToolbar
        mode={attemptMode}
        selection={selection}
        isFinePointer={isFinePointer}
        pointerInToolbarRef={pointerInToolbarRef}
        stickyHeaderHeight={headerHeight}
        findDuplicateNote={examNotes.findDuplicateNote}
        onPinNote={examNotes.pinNote}
        onOpenNoteInDrawer={handleOpenNoteInDrawer}
        onSaveSingleSrs={!isStrictMode ? handleSaveSingleSrs : undefined}
        onClearSelection={() => clearSelection(false)}
      />

      {/* Non-modal Desktop / Modal Mobile Exam Word Notes Drawer */}
      <ExamNotesDrawer
        open={notesDrawerOpen}
        onClose={() => setNotesDrawerOpen(false)}
        mode={attemptMode}
        examTitle={session.exam.title}
        notes={examNotes.notes}
        linkedDeck={examNotes.linkedDeck}
        isLoading={examNotes.isLoading}
        isEnriching={examNotes.isEnriching}
        isExporting={examNotes.isExporting}
        error={examNotes.error}
        focusRequest={drawerFocusRequest}
        onUpdateNote={examNotes.updateNote}
        onDeleteNote={examNotes.deleteNote}
        onEnrichAllNotes={examNotes.enrichAllNotes}
        onExportToSrs={examNotes.exportToSrs}
        onJumpToQuestion={handleJumpToQuestionById}
      />

      {/* Native <dialog closedby="any"> Submit Confirmation Modal */}
      <dialog
        ref={submitDialogRef}
        closedby="any"
        onClick={(e) => {
          if (
            typeof HTMLDialogElement !== 'undefined' &&
            'closedBy' in HTMLDialogElement.prototype
          ) {
            return;
          }
          if (e.target === e.currentTarget) {
            submitDialogRef.current?.close();
          }
        }}
        className="m-auto max-h-[90dvh] w-[calc(100vw-2rem)] max-w-md overflow-y-auto rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-0 text-[#1E293B] shadow-[4px_4px_0_#1E293B] backdrop:bg-black/45"
      >
        <div className="p-4 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-[#1E293B]">Xác nhận nộp bài thi?</h2>
              <p className="mt-1 text-xs font-medium text-[#57534E]">
                {session.exam.jlptLevel === 'N4' || session.exam.jlptLevel === 'N5'
                  ? `Sau khi nộp bài, hệ thống sẽ chấm thang 180 điểm (đỗ >= ${session.exam.passTotalScore}/180, điểm liệt Ngôn ngữ+Đọc >= ${session.exam.passSectionMinScore * 2}/120 và Nghe >= ${session.exam.passSectionMinScore}/60).`
                  : `Sau khi nộp bài, hệ thống sẽ chấm điểm các phần và kiểm tra mốc điểm liệt ${session.exam.passSectionMinScore}/60.`}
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

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => submitDialogRef.current?.close()}
              disabled={submitting}
              className="kf-btn-outline inline-flex min-h-[44px] flex-1 items-center justify-center px-4 py-2 text-xs font-extrabold sm:min-h-0 sm:flex-none"
            >
              Quay lại làm bài
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmSubmit()}
              disabled={submitting}
              className="kf-btn-ink inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 px-5 py-2 text-xs font-extrabold disabled:opacity-60 sm:min-h-0 sm:flex-none"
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
