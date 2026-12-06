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
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Grid2x2,
  Loader2,
  Rows3,
  Send,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { RequireAuth } from '@/components/auth-provider';
import { ExamNotesDrawer, type DrawerFocusRequest } from '@/components/exam-notes-drawer';
import {
  ExamQuestionCard,
  type SharedPassageSource,
} from '@/components/exam-question-card';
import { ExamSelectionToolbar } from '@/components/exam-selection-toolbar';
import {
  ExamCountdownTimer,
  ExamListeningPlayer,
  ExamQuestionNavigator,
  shortSectionLabel,
  type ExamListeningPlayerController,
} from '@/components/exam-timer-and-nav';
import { PaginationBar } from '@/components/pagination-bar';
import { JlptBadge } from '@/components/ui-helpers';
import { useExamNotes } from '@/hooks/use-exam-notes';
import { useTextSelection } from '@/hooks/use-text-selection';
import { ApiError, examsApi, generateUuid, resolveMediaUrl } from '@/lib/api';
import type {
  ExamMode,
  ExamQuestionDto,
  ExamStartResponseDto,
} from '@/lib/types';

type ExamViewMode = 'single' | 'scroll';

const VIEW_MODE_STORAGE_KEY = 'kotoflow.examViewMode';
const DEFAULT_SCROLL_PAGE_SIZE = 10;
const SCROLL_PAGE_SIZE_OPTIONS = [10, 20];

declare module 'react' {
  interface DialogHTMLAttributes<T> {
    closedby?: 'any' | 'closerequest' | 'none';
  }
}

function ExamRunnerInner() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();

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

  // View Mode ('single' = Từng câu | 'scroll' = Cuộn đề with smart pagination)
  const [viewMode, setViewMode] = useState<ExamViewMode>('single');
  const [scrollPageSize, setScrollPageSize] = useState<number>(DEFAULT_SCROLL_PAGE_SIZE);
  const [scrollPageBySection, setScrollPageBySection] = useState<Record<number, number>>({
    0: 1,
    1: 1,
    2: 1,
  });
  const [justJumpedQuestionId, setJustJumpedQuestionId] = useState<string | null>(null);
  const [scrollRequestNonce, setScrollRequestNonce] = useState(0);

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

  // Sticky exam header ref for responsive selection toolbar & scroll-margin offset
  const headerRef = useRef<HTMLElement | null>(null);

  // Refs for scroll-mode navigation, ScrollSpy suppression, and stable memo callbacks
  const viewModeRef = useRef<ExamViewMode>(viewMode);
  const activeSectionIdxRef = useRef<number>(activeSectionIdx);
  const scrollPageSizeRef = useRef<number>(scrollPageSize);
  const scrollPageBySectionRef = useRef<Record<number, number>>(scrollPageBySection);
  const suppressScrollSpyUntilRef = useRef<number>(0);
  const pendingScrollTargetRef = useRef<{ elementId: string; instant: boolean } | null>(null);
  const jumpHighlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  viewModeRef.current = viewMode;
  activeSectionIdxRef.current = activeSectionIdx;
  scrollPageSizeRef.current = scrollPageSize;
  scrollPageBySectionRef.current = scrollPageBySection;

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
    : '';

  // Smart pagination math for Scrollable Exam Mode ('scroll')
  const scrollTotalPages = Math.max(1, Math.ceil(activeQuestions.length / scrollPageSize));
  const rawScrollPage = scrollPageBySection[activeSectionIdx] ?? 1;
  const currentScrollPage = Math.min(Math.max(1, rawScrollPage), scrollTotalPages);
  const scrollStartIdx =
    activeQuestions.length > 0 ? (currentScrollPage - 1) * scrollPageSize : 0;
  const scrollEndIdx =
    activeQuestions.length > 0
      ? Math.min(activeQuestions.length - 1, scrollStartIdx + scrollPageSize - 1)
      : -1;

  const visibleRange = useMemo(
    () =>
      viewMode === 'scroll' && activeQuestions.length > 0 && scrollEndIdx >= scrollStartIdx
        ? { startIdx: scrollStartIdx, endIdx: scrollEndIdx }
        : null,
    [viewMode, activeQuestions.length, scrollStartIdx, scrollEndIdx],
  );

  // Precompute visible scroll page cards with stable sharedPassageSource refs for React.memo
  const scrollPageItems = useMemo(() => {
    if (activeQuestions.length === 0 || scrollEndIdx < scrollStartIdx) return [];

    const sliced = activeQuestions.slice(scrollStartIdx, scrollEndIdx + 1);
    let lastMondaiKey: string | null = null;
    let lastPassageTrimmed: string | null = null;
    let lastPassageSource: SharedPassageSource | null = null;

    return sliced.map((question, offset) => {
      const questionIdx = scrollStartIdx + offset;
      const questionNumber = questionIdx + 1;
      const questionLabel = `P${activeSectionIdx + 1} · Câu ${questionNumber}`;

      const mondaiKey = `${(question.mondai ?? '').trim()}||${(question.mondaiInstruction ?? '').trim()}`;
      const showMondaiBanner = offset === 0 || mondaiKey !== lastMondaiKey;
      lastMondaiKey = mondaiKey;

      const passageTrimmed = (question.passageText ?? '').trim();
      let sharedPassageSource: SharedPassageSource | null = null;

      if (passageTrimmed.length > 0) {
        if (offset > 0 && lastPassageTrimmed === passageTrimmed && lastPassageSource) {
          sharedPassageSource = lastPassageSource;
        } else {
          lastPassageTrimmed = passageTrimmed;
          lastPassageSource = { questionNumber, questionId: question.id };
        }
      } else {
        lastPassageTrimmed = null;
        lastPassageSource = null;
      }

      return {
        question,
        questionIdx,
        questionLabel,
        showMondaiBanner,
        sharedPassageSource,
      };
    });
  }, [activeQuestions, activeSectionIdx, scrollStartIdx, scrollEndIdx]);

  const scrollPageAnsweredCount = useMemo(() => {
    if (viewMode !== 'scroll' || scrollPageItems.length === 0) return 0;
    let count = 0;
    for (const item of scrollPageItems) {
      const val = answersMap[item.question.id];
      if (val !== undefined && val !== null) count += 1;
    }
    return count;
  }, [viewMode, scrollPageItems, answersMap]);

  const selectionResetKey =
    viewMode === 'scroll'
      ? `${activeSectionIdx}-p${currentScrollPage}`
      : `${activeSectionIdx}-${activeQuestionIdx}`;

  const { selection, isFinePointer, pointerInToolbarRef, clearSelection } = useTextSelection({
    disabled: loading || (viewMode === 'single' ? !currentQuestion : activeQuestions.length === 0),
    resetKey: selectionResetKey,
    stickyHeaderHeight: headerHeight,
  });

  // Restore saved view mode cleanly after hydration (runs while exam data is loading -> 0 CLS)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const stored = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
      if (stored === 'scroll' || stored === 'single') {
        setViewMode(stored);
      }
    } catch {
      // ignore storage restrictions
    }
  }, []);

  // Clean up jump-highlight timeout on unmount
  useEffect(() => {
    return () => {
      if (jumpHighlightTimerRef.current) {
        clearTimeout(jumpHighlightTimerRef.current);
      }
    };
  }, []);

  const scrollElementIntoView = useCallback((elementId: string, instant = false) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const el = document.getElementById(elementId);
    if (!el) return;
    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({
      behavior: instant || prefersReducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  }, []);

  const triggerJumpHighlight = useCallback((questionId: string) => {
    if (jumpHighlightTimerRef.current) {
      clearTimeout(jumpHighlightTimerRef.current);
    }
    setJustJumpedQuestionId(questionId);
    jumpHighlightTimerRef.current = setTimeout(() => {
      setJustJumpedQuestionId((prev) => (prev === questionId ? null : prev));
      jumpHighlightTimerRef.current = null;
    }, 1400);
  }, []);

  // Execute deferred scroll-to-question after page/section/mode commit
  useEffect(() => {
    if (viewMode !== 'scroll' || loading) return;
    const pending = pendingScrollTargetRef.current;
    if (!pending) return;

    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      pendingScrollTargetRef.current = null;
      const el = document.getElementById(pending.elementId);
      if (!el) return;
      raf2 = requestAnimationFrame(() => {
        scrollElementIntoView(pending.elementId, pending.instant);
      });
    });

    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [
    viewMode,
    loading,
    activeSectionIdx,
    currentScrollPage,
    scrollRequestNonce,
    scrollElementIntoView,
  ]);

  // Passive IntersectionObserver ScrollSpy in Scroll Mode
  useEffect(() => {
    if (viewMode !== 'scroll' || loading || scrollPageItems.length === 0) return;
    if (typeof IntersectionObserver === 'undefined') return;

    const visibleMap = new Map<number, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const idxAttr = (entry.target as HTMLElement).dataset.questionIdx;
          if (idxAttr === undefined) continue;
          const qIdx = Number(idxAttr);
          if (!Number.isFinite(qIdx)) continue;
          if (entry.isIntersecting) {
            visibleMap.set(qIdx, entry.intersectionRatio);
          } else {
            visibleMap.delete(qIdx);
          }
        }

        if (Date.now() < suppressScrollSpyUntilRef.current) return;
        if (visibleMap.size === 0) return;

        let topmostIdx: number | null = null;
        for (const qIdx of visibleMap.keys()) {
          if (topmostIdx === null || qIdx < topmostIdx) {
            topmostIdx = qIdx;
          }
        }

        if (topmostIdx !== null) {
          const nextIdx = topmostIdx;
          setQuestionIdxBySection((prev) =>
            prev[activeSectionIdx] === nextIdx ? prev : { ...prev, [activeSectionIdx]: nextIdx },
          );
        }
      },
      {
        rootMargin: '-20% 0px -55% 0px',
        threshold: [0, 0.1, 0.25, 0.5],
      },
    );

    const cards = document.querySelectorAll<HTMLElement>('[data-question-card="true"]');
    cards.forEach((card) => observer.observe(card));

    return () => {
      observer.disconnect();
    };
  }, [
    viewMode,
    loading,
    activeSectionIdx,
    currentScrollPage,
    scrollPageSize,
    scrollPageItems.length,
  ]);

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

  const setCurrentQuestionIndex = useCallback(
    (sectionIndex: number, qIndex: number) => {
      const targetQuestion = sections[sectionIndex]?.questions[qIndex] ?? null;
      setActiveSectionIdx(sectionIndex);
      setQuestionIdxBySection((prev) =>
        prev[sectionIndex] === qIndex ? prev : { ...prev, [sectionIndex]: qIndex },
      );

      if (viewModeRef.current === 'scroll') {
        const pageSize = scrollPageSizeRef.current;
        const targetPage = Math.floor(qIndex / pageSize) + 1;
        const prevPage = scrollPageBySectionRef.current[sectionIndex] ?? 1;
        const isPageOrSectionChange =
          sectionIndex !== activeSectionIdxRef.current || targetPage !== prevPage;

        setScrollPageBySection((prev) =>
          prev[sectionIndex] === targetPage ? prev : { ...prev, [sectionIndex]: targetPage },
        );

        if (targetQuestion) {
          suppressScrollSpyUntilRef.current = Date.now() + 900;
          triggerJumpHighlight(targetQuestion.id);
          pendingScrollTargetRef.current = {
            elementId: `exam-q-${targetQuestion.id}`,
            instant: isPageOrSectionChange,
          };
          setScrollRequestNonce((n) => n + 1);
        }
      }
    },
    [sections, triggerJumpHighlight],
  );

  const handleJumpToQuestionById = useCallback(
    (questionId: string) => {
      for (let sIdx = 0; sIdx < sections.length; sIdx += 1) {
        const qIdx = sections[sIdx].questions.findIndex((q) => q.id === questionId);
        if (qIdx >= 0) {
          setCurrentQuestionIndex(sIdx, qIdx);
          return;
        }
      }
    },
    [sections, setCurrentQuestionIndex],
  );

  const handleSelectSection = useCallback((sectionIndex: number) => {
    if (sectionIndex === activeSectionIdxRef.current) return;
    setActiveSectionIdx(sectionIndex);

    if (viewModeRef.current === 'scroll') {
      suppressScrollSpyUntilRef.current = Date.now() + 800;
      pendingScrollTargetRef.current = {
        elementId: 'exam-questions-top',
        instant: true,
      };
      setScrollRequestNonce((n) => n + 1);
    }
  }, []);

  const handleChangeViewMode = useCallback(
    (nextMode: ExamViewMode) => {
      if (nextMode === viewModeRef.current) return;

      try {
        window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, nextMode);
      } catch {
        // ignore storage errors
      }

      if (nextMode === 'scroll') {
        const pageSize = scrollPageSizeRef.current;
        const secIdx = activeSectionIdxRef.current;
        const targetPage = Math.floor(activeQuestionIdx / pageSize) + 1;
        const pageFirstIdx = (targetPage - 1) * pageSize;

        setScrollPageBySection((prev) =>
          prev[secIdx] === targetPage ? prev : { ...prev, [secIdx]: targetPage },
        );
        suppressScrollSpyUntilRef.current = Date.now() + 800;

        if (currentQuestion && activeQuestionIdx > pageFirstIdx) {
          pendingScrollTargetRef.current = {
            elementId: `exam-q-${currentQuestion.id}`,
            instant: true,
          };
          setScrollRequestNonce((n) => n + 1);
        } else if (typeof window !== 'undefined' && window.scrollY > 20) {
          window.scrollTo({ top: 0, behavior: 'auto' });
        }

        setViewMode('scroll');
        return;
      }

      pendingScrollTargetRef.current = null;
      setViewMode('single');
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [activeQuestionIdx, currentQuestion],
  );

  const handleScrollPageChange = useCallback((nextPage: number) => {
    const secIdx = activeSectionIdxRef.current;
    const pageSize = scrollPageSizeRef.current;
    suppressScrollSpyUntilRef.current = Date.now() + 800;
    setScrollPageBySection((prev) =>
      prev[secIdx] === nextPage ? prev : { ...prev, [secIdx]: nextPage },
    );
    const firstQuestionIdx = (nextPage - 1) * pageSize;
    setQuestionIdxBySection((prev) =>
      prev[secIdx] === firstQuestionIdx ? prev : { ...prev, [secIdx]: firstQuestionIdx },
    );
  }, []);

  const handleScrollPageSizeChange = useCallback(
    (nextSize: number) => {
      const secIdx = activeSectionIdxRef.current;
      const nextPage = Math.floor(activeQuestionIdx / nextSize) + 1;
      suppressScrollSpyUntilRef.current = Date.now() + 800;
      setScrollPageSize(nextSize);
      setScrollPageBySection((prev) => ({
        ...prev,
        [secIdx]: nextPage,
      }));
      const firstQuestionIdx = (nextPage - 1) * nextSize;
      setQuestionIdxBySection((prev) =>
        prev[secIdx] === firstQuestionIdx ? prev : { ...prev, [secIdx]: firstQuestionIdx },
      );
    },
    [activeQuestionIdx],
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
        void queryClient.invalidateQueries({ queryKey: ['exams'] });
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
  }, [examId, requestedMode, requestedRestart, queryClient]);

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
      void queryClient.invalidateQueries({ queryKey: ['exams'] });
      submitDialogRef.current?.close();
      router.push(`/exams/attempts/${encodeURIComponent(attemptId)}`);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Không thể nộp bài lúc này. Vui lòng thử lại.';
      setSubmitError(msg);
      setSubmitting(false);
    }
  }, [session?.attempt?.id, submitting, flushSaveAnswers, queryClient, router]);

  // Auto-submit callback passed to isolated ExamCountdownTimer
  const handleTimeUp = useCallback(() => {
    if (!autoSubmittedRef.current) {
      autoSubmittedRef.current = true;
      void handleConfirmSubmit();
    }
  }, [handleConfirmSubmit]);

  const handleSelectOption = useCallback(
    (questionId: string, optionIndex: number, questionIdx: number) => {
      setAnswersMap((prev) => ({ ...prev, [questionId]: optionIndex }));
      dirtyQuestionIdsRef.current.add(questionId);
      setSaveStatus('dirty');
      scheduleDebouncedSave();
      if (viewModeRef.current === 'scroll') {
        const secIdx = activeSectionIdxRef.current;
        setQuestionIdxBySection((prev) =>
          prev[secIdx] === questionIdx ? prev : { ...prev, [secIdx]: questionIdx },
        );
      }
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

  const isFirstOverall = activeSectionIdx === 0 && activeQuestionIdx === 0;
  const isLastOverall =
    activeSectionIdx === sections.length - 1 &&
    activeQuestionIdx >= Math.max(0, activeQuestions.length - 1);

  const singleModeFooter = useMemo(
    () => (
      <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5 border-t border-[#EFE8D5] pt-5 pb-[env(safe-area-inset-bottom)]">
        <button
          type="button"
          onClick={handlePrevQuestion}
          disabled={isFirstOverall}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#D6CEB8] bg-white px-3.5 py-2.5 text-sm font-bold text-[#1E293B] transition-[border-color,background-color] duration-150 hover:border-[#1E293B] disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none sm:px-4 sm:py-2"
        >
          <ChevronLeft className="h-4 w-4 shrink-0" />
          <span>Câu trước</span>
        </button>

        {isLastOverall ? (
          <button
            type="button"
            onClick={openSubmitDialog}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#FACC15] px-4 py-2.5 text-sm font-extrabold text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FDE047] sm:flex-none sm:px-5 sm:py-2"
          >
            <Send className="h-4 w-4 shrink-0" />
            <span>Hoàn tất &amp; Nộp bài</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleNextQuestion}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#1E293B] px-4 py-2.5 text-sm font-extrabold text-white transition-[background-color] duration-150 hover:bg-[#0F172A] sm:flex-none sm:px-5 sm:py-2"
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
    ),
    [
      handlePrevQuestion,
      isFirstOverall,
      isLastOverall,
      openSubmitDialog,
      handleNextQuestion,
      activeQuestionIdx,
      activeQuestions.length,
    ],
  );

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

          {/* 3 Section Tabs + View Mode Switcher */}
          <div className="mt-2.5 flex flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-3">
            <div className="kf-scrollbar-hidden flex min-w-0 max-w-full flex-1 items-center gap-2 overflow-x-auto pb-0.5 touch-pan-x">
              {sections.map((sec, idx) => {
                const active = idx === activeSectionIdx;
                const counts = sectionCounts[idx] ?? { answered: 0, total: 0, flagged: 0 };
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => handleSelectSection(idx)}
                    className={`inline-flex min-h-[36px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-extrabold transition-[background-color,border-color,color] duration-150 ${
                      active
                        ? 'border-[#1E293B] bg-[#FBF2D5] text-[#1E293B]'
                        : 'border-[#E7E0CC] bg-white text-[#57534E] hover:border-[#D6CEB8] hover:text-[#1E293B]'
                    }`}
                  >
                    <span>{shortSectionLabel(sec, idx)}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums ${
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

            {/* Washi & Ink View Mode Segmented Toggle */}
            <div
              role="group"
              aria-label="Chế độ hiển thị đề thi"
              className="inline-flex shrink-0 self-start items-center gap-1 rounded-xl border border-[#D6CEB8] bg-white p-0.5 md:self-auto"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'single'}
                onClick={() => handleChangeViewMode('single')}
                className={`inline-flex min-h-[32px] items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 ${
                  viewMode === 'single'
                    ? 'bg-[#1E293B] text-white shadow-[1px_1px_0_#FACC15]'
                    : 'text-[#57534E] hover:bg-[#FBF2D5] hover:text-[#1E293B]'
                }`}
              >
                <Square className="h-3.5 w-3.5 shrink-0" />
                <span>Từng câu</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'scroll'}
                onClick={() => handleChangeViewMode('scroll')}
                className={`inline-flex min-h-[32px] items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 ${
                  viewMode === 'scroll'
                    ? 'bg-[#1E293B] text-white shadow-[1px_1px_0_#FACC15]'
                    : 'text-[#57534E] hover:bg-[#FBF2D5] hover:text-[#1E293B]'
                }`}
              >
                <Rows3 className="h-3.5 w-3.5 shrink-0" />
                <span>Cuộn đề</span>
              </button>
            </div>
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

            {/* Question Workspace — Single-Question Mode OR Paginated Scrollable Mode */}
            {activeQuestions.length === 0 ? (
              <div className="rounded-2xl border border-[#D6CEB8] bg-white p-8 text-center text-sm text-[#57534E]">
                Phần thi này hiện chưa có câu hỏi.
              </div>
            ) : viewMode === 'single' ? (
              currentQuestion && (
                <ExamQuestionCard
                  question={currentQuestion}
                  questionIdx={activeQuestionIdx}
                  totalInSection={activeQuestions.length}
                  sectionTitle={activeSection?.title ?? ''}
                  questionLabel={currentQuestionLabel}
                  selectedOptionIndex={answersMap[currentQuestion.id]}
                  isFlagged={Boolean(flaggedMap[currentQuestion.id])}
                  showMondaiBanner={true}
                  sharedPassageSource={null}
                  viewMode="single"
                  onSelectOption={handleSelectOption}
                  onToggleFlag={handleToggleFlag}
                  footer={singleModeFooter}
                />
              )
            ) : (
              <div className="space-y-4 sm:space-y-5">
                {/* Calm Compact Scroll Mode Status Strip */}
                <div
                  id="exam-questions-top"
                  style={{ scrollMarginTop: headerHeight + 16 }}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E7E0CC] bg-white px-4 py-3 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-[#1E293B] tabular-nums">
                      Phần {activeSectionIdx + 1} · Câu {scrollStartIdx + 1}–{scrollEndIdx + 1} /{' '}
                      {activeQuestions.length}
                    </span>
                    <span className="rounded-full border border-[#D6CEB8] bg-[#FCF9F0] px-2 py-0.5 text-[11px] font-bold text-[#57534E] tabular-nums">
                      Đã chọn {scrollPageAnsweredCount}/{scrollPageItems.length} câu trang này
                    </span>
                  </div>
                  {scrollTotalPages > 1 && (
                    <span className="rounded-lg border border-[#D6CEB8] bg-[#FBF2D5] px-2.5 py-1 text-[11px] font-extrabold text-[#1E293B] tabular-nums">
                      Trang {currentScrollPage} / {scrollTotalPages}
                    </span>
                  )}
                </div>

                {/* Stacked Memoized Question Cards */}
                <div className="space-y-4 sm:space-y-5">
                  {scrollPageItems.map((item) => (
                    <ExamQuestionCard
                      key={item.question.id}
                      question={item.question}
                      questionIdx={item.questionIdx}
                      totalInSection={activeQuestions.length}
                      sectionTitle={activeSection?.title ?? ''}
                      questionLabel={item.questionLabel}
                      selectedOptionIndex={answersMap[item.question.id]}
                      isFlagged={Boolean(flaggedMap[item.question.id])}
                      isActiveInScroll={item.questionIdx === activeQuestionIdx}
                      isJustJumped={justJumpedQuestionId === item.question.id}
                      showMondaiBanner={item.showMondaiBanner}
                      sharedPassageSource={item.sharedPassageSource}
                      scrollMarginTop={headerHeight + 16}
                      viewMode="scroll"
                      onSelectOption={handleSelectOption}
                      onToggleFlag={handleToggleFlag}
                    />
                  ))}
                </div>

                {/* Smart Pagination Bar (auto-hides on sections <= 10 questions) */}
                <PaginationBar
                  currentPage={currentScrollPage}
                  totalPages={scrollTotalPages}
                  totalItems={activeQuestions.length}
                  pageSize={scrollPageSize}
                  pageSizeOptions={SCROLL_PAGE_SIZE_OPTIONS}
                  itemLabel="câu hỏi"
                  scrollTargetId="exam-questions-top"
                  onPageChange={handleScrollPageChange}
                  onPageSizeChange={handleScrollPageSizeChange}
                />

                {/* Section Transition / Submit Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#D6CEB8] bg-white px-4 py-3.5 sm:px-5">
                  {activeSectionIdx > 0 ? (
                    <button
                      type="button"
                      onClick={() => handleSelectSection(activeSectionIdx - 1)}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#D6CEB8] bg-white px-3.5 py-2 text-sm font-bold text-[#1E293B] transition-[border-color,background-color] duration-150 hover:border-[#1E293B] hover:bg-[#FCF9F0] sm:flex-none sm:px-4"
                    >
                      <ChevronLeft className="h-4 w-4 shrink-0" />
                      <span>Phần trước</span>
                    </button>
                  ) : (
                    <div className="hidden sm:block" />
                  )}

                  {activeSectionIdx < sections.length - 1 ? (
                    <button
                      type="button"
                      onClick={() => handleSelectSection(activeSectionIdx + 1)}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#1E293B] px-4 py-2 text-sm font-extrabold text-white transition-[background-color] duration-150 hover:bg-[#0F172A] sm:flex-none sm:px-5"
                    >
                      <span>Sang Phần tiếp theo</span>
                      <ChevronRight className="h-4 w-4 shrink-0" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={openSubmitDialog}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#FACC15] px-4 py-2 text-sm font-extrabold text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FDE047] sm:flex-none sm:px-5"
                    >
                      <Send className="h-4 w-4 shrink-0" />
                      <span>Hoàn tất &amp; Nộp bài</span>
                    </button>
                  )}
                </div>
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
            viewMode={viewMode}
            visibleRange={visibleRange}
            stickyTopOffset={headerHeight + 16}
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
        viewMode={viewMode}
        visibleRange={visibleRange}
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
