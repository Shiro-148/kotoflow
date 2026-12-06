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
  Cloud,
  CloudOff,
  Flag,
  Grid2x2,
  Loader2,
  Send,
  Volume2,
  X,
} from 'lucide-react';
import { RequireAuth } from '@/components/auth-provider';
import { ExamPassageBox, ExamPromptText } from '@/components/exam-content';
import { ExamNotesDrawer, type DrawerFocusRequest } from '@/components/exam-notes-drawer';
import { ExamSelectionToolbar } from '@/components/exam-selection-toolbar';
import {
  ExamCountdownTimer,
  ExamListeningPlayer,
  ExamQuestionNavigator,
  shortSectionLabel,
  type ExamListeningPlayerController,
} from '@/components/exam-timer-and-nav';
import { JlptBadge } from '@/components/ui-helpers';
import { useExamNotes } from '@/hooks/use-exam-notes';
import { useTextSelection } from '@/hooks/use-text-selection';
import { ApiError, examsApi, generateUuid, resolveMediaUrl } from '@/lib/api';
import type {
  ExamMode,
  ExamQuestionDto,
  ExamStartResponseDto,
} from '@/lib/types';

declare module 'react' {
  interface DialogHTMLAttributes<T> {
    closedby?: 'any' | 'closerequest' | 'none';
  }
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
  // Isolated countdown initial seed + live ref (ticks inside ExamCountdownTimer with 0 page re-renders)
  const [initialRemainingSeconds, setInitialRemainingSeconds] = useState<number | null>(null);
  const remainingSecondsRef = useRef<number | null>(null);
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

  // Listening Audio Player isolated controller (timeupdate stays inside ExamListeningPlayer)
  const listeningControllerRef = useRef<ExamListeningPlayerController | null>(null);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [initialStrictAudioEnded, setInitialStrictAudioEnded] = useState(false);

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
      if (h > 0) setHeaderHeight((prev) => (prev === h ? prev : h));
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
        setInitialStrictAudioEnded(data.attempt?.mode === 'strict' && alreadyPlayedStrict);

        const totalSecs = Math.max(60, (data.exam?.totalDurationMinutes || 120) * 60);
        const startedAtMs = data.attempt?.startedAt
          ? new Date(data.attempt.startedAt).getTime()
          : Date.now();
        const elapsedSecs = Number.isNaN(startedAtMs)
          ? 0
          : Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));

        // If resuming a fresh attempt, continue remaining countdown; if started very long ago, give remaining or 0
        const computedRemaining = Math.max(0, totalSecs - elapsedSecs);
        const seededRemaining = computedRemaining > 0 ? computedRemaining : totalSecs;
        remainingSecondsRef.current = seededRemaining;
        setInitialRemainingSeconds(seededRemaining);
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

  // Auto-submit callback passed to isolated ExamCountdownTimer
  const handleTimeUp = useCallback(() => {
    if (!autoSubmittedRef.current) {
      autoSubmittedRef.current = true;
      void handleConfirmSubmit();
    }
  }, [handleConfirmSubmit]);

  const setCurrentQuestionIndex = useCallback((sectionIndex: number, qIndex: number) => {
    setActiveSectionIdx(sectionIndex);
    setQuestionIdxBySection((prev) => ({ ...prev, [sectionIndex]: qIndex }));
  }, []);

  const handleSelectOption = useCallback(
    (questionId: string, optionIndex: number) => {
      setAnswersMap((prev) => ({ ...prev, [questionId]: optionIndex }));
      dirtyQuestionIdsRef.current.add(questionId);
      setSaveStatus('dirty');
      scheduleDebouncedSave();
    },
    [scheduleDebouncedSave],
  );

  const handleToggleFlag = useCallback((questionId: string) => {
    setFlaggedMap((prev) => ({ ...prev, [questionId]: !prev[questionId] }));
  }, []);

  const handlePrevQuestion = useCallback(() => {
    if (activeQuestionIdx > 0) {
      setCurrentQuestionIndex(activeSectionIdx, activeQuestionIdx - 1);
    } else if (activeSectionIdx > 0) {
      const prevSec = sections[activeSectionIdx - 1];
      setCurrentQuestionIndex(
        activeSectionIdx - 1,
        Math.max(0, (prevSec?.questions.length ?? 1) - 1),
      );
    }
  }, [activeQuestionIdx, activeSectionIdx, sections, setCurrentQuestionIndex]);

  const handleNextQuestion = useCallback(() => {
    if (activeQuestionIdx < activeQuestions.length - 1) {
      setCurrentQuestionIndex(activeSectionIdx, activeQuestionIdx + 1);
    } else if (activeSectionIdx < sections.length - 1) {
      setCurrentQuestionIndex(activeSectionIdx + 1, 0);
    }
  }, [activeQuestionIdx, activeQuestions.length, activeSectionIdx, sections.length, setCurrentQuestionIndex]);

  const handleAudioPlayingChange = useCallback((playing: boolean) => {
    setAudioPlaying(playing);
  }, []);

  const handleStrictAudioEnded = useCallback(() => {
    if (!firstListeningQuestionId) return;
    setAudioPlayedMap((prev) => ({
      ...prev,
      [firstListeningQuestionId]: (prev[firstListeningQuestionId] ?? 0) + 1,
    }));
    dirtyQuestionIdsRef.current.add(firstListeningQuestionId);
    setSaveStatus('dirty');
    scheduleDebouncedSave();
  }, [firstListeningQuestionId, scheduleDebouncedSave]);

  // Counts & statistics (single pass per section)
  const { sectionCounts, totalQuestions, totalAnswered, totalUnanswered, totalFlagged } =
    useMemo(() => {
      let qSum = 0;
      let aSum = 0;
      let fSum = 0;
      const perSection = sections.map((sec) => {
        const total = sec.questions.length;
        let answered = 0;
        let flagged = 0;
        for (const q of sec.questions) {
          if (answersMap[q.id] !== undefined && answersMap[q.id] !== null) {
            answered += 1;
          }
          if (flaggedMap[q.id]) {
            flagged += 1;
          }
        }
        qSum += total;
        aSum += answered;
        fSum += flagged;
        return { total, answered, flagged };
      });
      return {
        sectionCounts: perSection,
        totalQuestions: qSum,
        totalAnswered: aSum,
        totalUnanswered: Math.max(0, qSum - aSum),
        totalFlagged: fSum,
      };
    }, [sections, answersMap, flaggedMap]);

  const openSubmitDialog = useCallback(() => {
    setSubmitError(null);
    if (dirtyQuestionIdsRef.current.size > 0) {
      void flushSaveAnswers();
    }
    submitDialogRef.current?.showModal();
  }, [flushSaveAnswers]);

  const handleToggleNotesDrawer = useCallback(() => {
    setNotesDrawerOpen((v) => !v);
  }, []);

  const handleCloseNotesDrawer = useCallback(() => {
    setNotesDrawerOpen(false);
  }, []);

  const handleCloseMobileNav = useCallback(() => {
    setMobileNavOpen(false);
  }, []);

  const handleClearSelection = useCallback(() => {
    clearSelection(false);
  }, [clearSelection]);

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

  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B]">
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
                    onClick={() => void listeningControllerRef.current?.togglePlay()}
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#0284C7] bg-[#E0F2FE] px-2.5 py-1 text-[11px] font-extrabold text-[#075985] transition-[background-color] duration-150 hover:bg-[#BAE6FD]"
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

                {/* Isolated 1-Hz Countdown Timer (0 parent re-renders) */}
                <ExamCountdownTimer
                  key={session.attempt.id}
                  initialRemainingSeconds={initialRemainingSeconds}
                  isPaused={submitting || loading || !session?.attempt?.id}
                  onTimeUp={handleTimeUp}
                  remainingSecondsRef={remainingSecondsRef}
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {/* Exam Word Notes Drawer Trigger */}
                <button
                  type="button"
                  onClick={handleToggleNotesDrawer}
                  aria-expanded={notesDrawerOpen}
                  className={`inline-flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border px-2 py-1.5 text-xs font-extrabold transition-[background-color,border-color,color] duration-150 sm:gap-1.5 sm:px-2.5 ${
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
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-[#1E293B] bg-[#FBF2D5] px-2 py-1.5 text-xs font-extrabold text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FACC15] sm:gap-1.5 sm:px-2.5 lg:hidden"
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
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-[#1E293B] bg-[#1E293B] px-2.5 py-1.5 text-xs font-extrabold text-white transition-[background-color,opacity] duration-150 hover:bg-[#0F172A] disabled:opacity-60 sm:gap-1.5 sm:px-3.5 sm:text-sm"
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
                  className={`inline-flex min-h-[36px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-extrabold transition-[background-color,border-color,color] duration-150 ${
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
            {/* Isolated Listening Audio Player (keeps <audio> persistent across sections with 0 page re-renders on timeupdate) */}
            <ExamListeningPlayer
              key={session.attempt.id}
              src={listeningAudioSrc}
              attemptMode={attemptMode}
              visible={activeSection?.sectionType === 'listening'}
              initialStrictEnded={initialStrictAudioEnded}
              controllerRef={listeningControllerRef}
              onPlayingChange={handleAudioPlayingChange}
              onStrictAudioEnded={handleStrictAudioEnded}
            />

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
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition-[background-color,border-color,color] duration-150 ${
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
                        className={`flex min-h-[52px] w-full min-w-0 cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-[background-color,border-color,box-shadow] duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E293B] sm:px-4 sm:py-3.5 ${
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

          {/* Right: Memoized Sticky Desktop Question Navigator Grid */}
          <ExamQuestionNavigator
            variant="desktop"
            sections={sections}
            sectionCounts={sectionCounts}
            activeSectionIdx={activeSectionIdx}
            activeQuestionIdx={activeQuestionIdx}
            answersMap={answersMap}
            flaggedMap={flaggedMap}
            totalAnswered={totalAnswered}
            totalQuestions={totalQuestions}
            totalFlagged={totalFlagged}
            onSelectQuestion={setCurrentQuestionIndex}
            onOpenSubmit={openSubmitDialog}
            notesCount={examNotes.notes.length}
            isStrictMode={isStrictMode}
            onToggleNotesDrawer={handleToggleNotesDrawer}
          />
        </div>
      </main>

      {/* Memoized Mobile & Tablet Slide-Over Question Navigator Drawer */}
      <ExamQuestionNavigator
        variant="mobile"
        sections={sections}
        sectionCounts={sectionCounts}
        activeSectionIdx={activeSectionIdx}
        activeQuestionIdx={activeQuestionIdx}
        answersMap={answersMap}
        flaggedMap={flaggedMap}
        totalAnswered={totalAnswered}
        totalQuestions={totalQuestions}
        totalFlagged={totalFlagged}
        onSelectQuestion={setCurrentQuestionIndex}
        onOpenSubmit={openSubmitDialog}
        mobileOpen={mobileNavOpen}
        onCloseMobile={handleCloseMobileNav}
      />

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
        onClearSelection={handleClearSelection}
      />

      {/* Non-modal Desktop / Modal Mobile Exam Word Notes Drawer */}
      <ExamNotesDrawer
        open={notesDrawerOpen}
        onClose={handleCloseNotesDrawer}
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
