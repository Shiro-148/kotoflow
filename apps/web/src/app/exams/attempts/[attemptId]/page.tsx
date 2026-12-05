'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  Bookmark,
  BookOpenCheck,
  Brain,
  CheckCircle2,
  ClipboardList,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { AppNavbar } from '@/components/app-navbar';
import { RequireAuth } from '@/components/auth-provider';
import {
  ExamListeningScriptCollapsible,
  ExamPassageBox,
  ExamPromptText,
} from '@/components/exam-content';
import { ExamNotesDrawer, type DrawerFocusRequest } from '@/components/exam-notes-drawer';
import { ExamSelectionToolbar } from '@/components/exam-selection-toolbar';
import { JlptBadge } from '@/components/ui-helpers';
import { useExamNotes } from '@/hooks/use-exam-notes';
import { useTextSelection } from '@/hooks/use-text-selection';
import { ApiError, examsApi, resolveMediaUrl } from '@/lib/api';
import type {
  ExamDiagnosticDto,
  ExamDiagnosticSectionDto,
  ExamResultQuestionDto,
} from '@/lib/types';

const SKILL_META: Array<{ key: string; label: string; color: string }> = [
  { key: 'kanji', label: 'Kanji', color: 'bg-[#FACC15]' },
  { key: 'vocab', label: 'Từ vựng', color: 'bg-[#38BDF8]' },
  { key: 'grammar', label: 'Ngữ pháp', color: 'bg-[#A78BFA]' },
  { key: 'reading', label: 'Đọc hiểu', color: 'bg-[#34D399]' },
  { key: 'listening', label: 'Nghe hiểu', color: 'bg-[#FB7185]' },
];

function computeSkillPercent(correct: number, total: number, rawAccuracy?: number): number {
  if (total <= 0) return 0;
  if (typeof rawAccuracy === 'number' && Number.isFinite(rawAccuracy)) {
    return Math.min(100, Math.max(0, Math.round(rawAccuracy)));
  }
  return Math.round((correct / total) * 100);
}

function ExamResultContent() {
  const params = useParams<{ attemptId: string }>();
  const attemptId = params?.attemptId ?? '';
  const queryClient = useQueryClient();

  const [reviewFilter, setReviewFilter] = useState<'all' | 'wrong'>('all');
  const [sectionFilter, setSectionFilter] = useState<string>('ALL');
  const [notesDrawerOpen, setNotesDrawerOpen] = useState(false);
  const [drawerFocusRequest, setDrawerFocusRequest] = useState<DrawerFocusRequest | null>(null);
  const [exportModalNonce, setExportModalNonce] = useState(0);
  const [highlightedQuestionId, setHighlightedQuestionId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<{
    type: 'success' | 'error';
    text: string;
    addedCount?: number;
    deckId?: string;
  } | null>(null);

  const resultQuery = useQuery({
    queryKey: ['exams', 'attempt-result', attemptId],
    queryFn: () => examsApi.getAttemptResult(attemptId),
    enabled: Boolean(attemptId),
  });

  const exportSrsMutation = useMutation({
    mutationFn: () => examsApi.exportMissedToSrs(attemptId),
    onSuccess: (res) => {
      const skippedNote =
        res.skippedCount > 0 ? ` (${res.skippedCount} thẻ đã có sẵn trong bộ ôn tập)` : '';
      setToastMsg({
        type: 'success',
        text: `Đã thêm ${res.addedCount} thẻ vào bộ ôn tập FSRS!${skippedNote}`,
        addedCount: res.addedCount,
      });
      void queryClient.invalidateQueries({ queryKey: ['exams', 'attempt-result', attemptId] });
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setToastMsg({
        type: 'error',
        text:
          err instanceof ApiError
            ? err.message
            : 'Không thể đẩy câu sai vào SRS lúc này. Vui lòng thử lại.',
      });
    },
  });

  const data = resultQuery.data;

  // Exam Word Notes (Review mode: auto-enriches unenriched Strict-pinned notes once on load!)
  const examNotes = useExamNotes({
    examId: data?.exam?.id ?? null,
    attemptId,
    examTitle: data?.exam?.title ?? '',
    isStrictMode: false,
    autoEnrichOnLoad: true,
    enabled: Boolean(data?.exam?.id),
  });

  const { selection, isFinePointer, pointerInToolbarRef, clearSelection } = useTextSelection({
    disabled: resultQuery.isLoading || !data,
    resetKey: `${reviewFilter}-${sectionFilter}`,
    stickyHeaderHeight: 68,
  });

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
    [examNotes],
  );

  const handleJumpToQuestion = useCallback((questionId: string) => {
    const scrollAndPulse = () => {
      const target = document.getElementById(`question-${questionId}`);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightedQuestionId(questionId);
        setTimeout(() => {
          setHighlightedQuestionId((curr) => (curr === questionId ? null : curr));
        }, 2200);
      }
    };

    const existing = document.getElementById(`question-${questionId}`);
    if (existing) {
      scrollAndPulse();
      return;
    }

    // Question was hidden by current filter -> reset filters and scroll on next frame
    setReviewFilter('all');
    setSectionFilter('ALL');
    setTimeout(scrollAndPulse, 60);
  }, []);

  const sortedSections = useMemo(() => {
    if (!data?.sections) return [];
    return [...data.sections]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((sec) => ({
        ...sec,
        questions: [...(sec.questions ?? [])].sort((a, b) => a.sortOrder - b.sortOrder),
      }));
  }, [data?.sections]);

  const diagnostic: ExamDiagnosticDto | null =
    data?.diagnosticJson ?? data?.diagnostic ?? data?.attempt?.diagnosticJson ?? null;

  const passTotalScore = diagnostic?.passTotalScore ?? data?.exam?.passTotalScore ?? 95;
  const passSectionMinScore =
    diagnostic?.passSectionMinScore ?? data?.exam?.passSectionMinScore ?? 19;

  const sectionCards: ExamDiagnosticSectionDto[] = useMemo(() => {
    if (diagnostic?.sections && diagnostic.sections.length > 0) {
      return diagnostic.sections;
    }
    return sortedSections.map((sec, idx) => {
      const score =
        sec.score ??
        (idx === 0
          ? data?.attempt?.scoreSection1 ?? 0
          : idx === 1
            ? data?.attempt?.scoreSection2 ?? 0
            : data?.attempt?.scoreSection3 ?? 0);
      const totalCount = sec.totalCount ?? sec.questions.length;
      const correctCount =
        sec.correctCount ?? sec.questions.filter((q) => q.isCorrect).length;
      return {
        sectionId: sec.id,
        sectionType: sec.sectionType,
        title: sec.title,
        score,
        maxScore: sec.maxScore || 60,
        correctCount,
        totalCount,
        passedMin: totalCount === 0 ? true : score >= passSectionMinScore,
      };
    });
  }, [diagnostic?.sections, sortedSections, data?.attempt, passSectionMinScore]);

  const totalScore =
    diagnostic?.totalScore ??
    data?.attempt?.totalScore ??
    sectionCards.reduce((sum, s) => sum + s.score, 0);

  const isPassed = Boolean(diagnostic?.passed ?? data?.attempt?.isPassed ?? false);
  const isN4OrN5Exam =
    data?.exam?.jlptLevel === 'N4' || data?.exam?.jlptLevel === 'N5';
  const failedSectionMin = Boolean(
    diagnostic?.failedSectionMin ??
      sectionCards.some((s) => s.totalCount > 0 && s.passedMin === false),
  );

  const xpEarned =
    data?.xpEarned ?? data?.attempt?.xpEarned ?? (isPassed ? 50 : 25);

  // Skill stats (from diagnosticJson.skills, with fallback computed from questions)
  const skillStats = useMemo(() => {
    const computed: Record<string, { correct: number; total: number; accuracy: number }> = {};
    for (const sec of sortedSections) {
      for (const q of sec.questions) {
        const key = (q.skillTag || 'vocab').toLowerCase();
        if (!computed[key]) computed[key] = { correct: 0, total: 0, accuracy: 0 };
        computed[key].total += 1;
        if (q.isCorrect) computed[key].correct += 1;
      }
    }
    for (const k of Object.keys(computed)) {
      computed[k].accuracy =
        computed[k].total > 0 ? Math.round((computed[k].correct / computed[k].total) * 100) : 0;
    }

    return SKILL_META.map((meta) => {
      const fromDiag = diagnostic?.skills?.[meta.key];
      const fallback = computed[meta.key] ?? { correct: 0, total: 0, accuracy: 0 };
      const correct = fromDiag?.correct ?? fallback.correct;
      const total = fromDiag?.total ?? fallback.total;
      const pct = computeSkillPercent(correct, total, fromDiag?.accuracy);
      return { ...meta, correct, total, pct };
    });
  }, [diagnostic?.skills, sortedSections]);

  // All questions flattened for review + counts
  const allReviewItems = useMemo(() => {
    const list: Array<{
      sectionId: string;
      sectionIdx: number;
      sectionTitle: string;
      questionIdxInSection: number;
      question: ExamResultQuestionDto;
    }> = [];
    sortedSections.forEach((sec, sIdx) => {
      sec.questions.forEach((q, qIdx) => {
        list.push({
          sectionId: sec.id,
          sectionIdx: sIdx,
          sectionTitle: sec.title,
          questionIdxInSection: qIdx,
          question: q,
        });
      });
    });
    return list;
  }, [sortedSections]);

  const totalQuestions = allReviewItems.length;
  const correctQuestionsCount = allReviewItems.filter((item) => item.question.isCorrect).length;
  const missedQuestionsCount =
    data?.missedCount ?? Math.max(0, totalQuestions - correctQuestionsCount);
  const exportableMissedCount = data?.exportableMissedCount ?? missedQuestionsCount;

  const filteredReviewItems = useMemo(() => {
    return allReviewItems.filter((item) => {
      if (reviewFilter === 'wrong' && item.question.isCorrect) return false;
      if (sectionFilter !== 'ALL' && item.sectionId !== sectionFilter) return false;
      return true;
    });
  }, [allReviewItems, reviewFilter, sectionFilter]);

  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B]">
      <AppNavbar />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {/* Back Breadcrumb */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/exams"
            className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-extrabold text-[#57534E] hover:text-[#1E293B]"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span>Quay lại Phòng Thi Thử JLPT</span>
          </Link>

          {data?.exam?.id && (
            <Link
              href={`/exams/${encodeURIComponent(data.exam.id)}/take?mode=${
                data.attempt?.mode === 'practice' ? 'practice' : 'strict'
              }&restart=1`}
              className="kf-btn-outline inline-flex min-h-[40px] items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span>Thi lại đề này</span>
            </Link>
          )}
        </div>

        {/* Toast Banner */}
        {toastMsg && (
          <div
            role="status"
            className={`mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-[1.5px] px-4 py-3 text-sm font-bold shadow-[3px_3px_0_#1E293B] ${
              toastMsg.type === 'success'
                ? 'border-[#1E293B] bg-[#D1FAE5] text-[#065F46]'
                : 'border-[#DC2626] bg-[#FEE2E2] text-[#991B1B]'
            }`}
          >
            <div className="flex min-w-0 flex-1 items-start gap-2 sm:items-center">
              {toastMsg.type === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 sm:mt-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 sm:mt-0" />
              )}
              <span className="min-w-0 break-words">{toastMsg.text}</span>
            </div>
            {toastMsg.type === 'success' && (
              <Link
                href={
                  toastMsg.deckId
                    ? `/srs/review?deckId=${encodeURIComponent(toastMsg.deckId)}&focus=1`
                    : '/srs/review'
                }
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl border border-[#1E293B] bg-white px-3 py-1.5 text-xs font-extrabold text-[#1E293B] hover:bg-[#FBF2D5]"
              >
                <Brain className="h-3.5 w-3.5 shrink-0" />
                <span>{toastMsg.deckId ? 'Ôn ngay bộ từ đề này' : 'Ôn FSRS ngay'}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </Link>
            )}
          </div>
        )}

        {resultQuery.isLoading ? (
          <div className="space-y-4">
            <div className="h-44 animate-pulse rounded-2xl border-[1.5px] border-[#E7E0CC] bg-white" />
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="h-64 animate-pulse rounded-2xl border-[1.5px] border-[#E7E0CC] bg-white" />
              <div className="h-64 animate-pulse rounded-2xl border-[1.5px] border-[#E7E0CC] bg-white" />
            </div>
          </div>
        ) : resultQuery.isError || !data ? (
          <div className="kf-card border-[#DC2626] bg-white p-8 text-center">
            <XCircle className="mx-auto h-10 w-10 text-[#DC2626]" />
            <h1 className="mt-3 text-lg font-extrabold text-[#1E293B]">
              Không thể tải kết quả bài thi
            </h1>
            <p className="mt-1 text-sm text-[#57534E]">
              Lượt thi không tồn tại hoặc chưa được nộp bài.
            </p>
            <Link href="/exams" className="kf-btn-ink mt-4 inline-flex px-5 py-2 text-xs font-extrabold">
              Quay lại danh sách đề
            </Link>
          </div>
        ) : (
          <>
            {/* Verdict Hero Card */}
            <section
              className={`kf-card kf-shadow mb-6 overflow-hidden p-4 sm:mb-7 sm:p-6 lg:p-8 ${
                isPassed ? 'bg-[#D1FAE5]/55' : 'bg-[#FEE2E2]/55'
              }`}
            >
              <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center lg:gap-6">
                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <JlptBadge level={data.exam.jlptLevel} prefix="JLPT " className="bg-white" />
                    <span className="rounded-full border border-[#1E293B] bg-white px-2.5 py-0.5 text-xs font-extrabold text-[#1E293B]">
                      {data.attempt.mode === 'practice' ? 'Luyện tập (Practice)' : 'Thi thật (Strict)'}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#1E293B] bg-[#FACC15] px-2.5 py-0.5 text-xs font-extrabold text-[#1E293B]">
                      <Sparkles className="h-3 w-3 shrink-0" />+{xpEarned} XP
                    </span>
                  </div>

                  <h1 className="break-words text-xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl">
                    {data.exam.title}
                  </h1>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1 sm:gap-3">
                    {isPassed ? (
                      <span className="inline-flex items-center gap-2 rounded-2xl border-[1.5px] border-[#059669] bg-[#059669] px-3.5 py-1.5 text-sm font-extrabold text-white shadow-[2px_2px_0_#1E293B] sm:px-4 sm:text-base">
                        <Award className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />
                        ĐẠT (PASSED)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2 rounded-2xl border-[1.5px] border-[#DC2626] bg-[#DC2626] px-3.5 py-1.5 text-sm font-extrabold text-white shadow-[2px_2px_0_#1E293B] sm:px-4 sm:text-base">
                        <XCircle className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />
                        KHÔNG ĐẠT (FAILED)
                      </span>
                    )}

                    <span className="text-xs font-bold text-[#334155] sm:text-sm">
                      Đúng {correctQuestionsCount}/{totalQuestions} câu · Chuẩn đỗ &gt;={' '}
                      {passTotalScore}/180
                    </span>
                  </div>

                  {/* Explicit Section Cutoff (Điểm liệt) Warning */}
                  {!isPassed && failedSectionMin && (
                    <div className="mt-2 flex items-start gap-2 rounded-xl border-[1.5px] border-[#DC2626] bg-white px-3.5 py-2.5 text-xs font-extrabold text-[#DC2626]">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span className="min-w-0 break-words leading-relaxed">
                        {isN4OrN5Exam
                          ? `Không đạt do điểm liệt chuẩn JLPT ${data.exam.jlptLevel} (Ngôn ngữ+Đọc < ${passSectionMinScore * 2}/120 hoặc Nghe < ${passSectionMinScore}/60)`
                          : `Không đạt do điểm liệt (< ${passSectionMinScore}/60) ở ít nhất 1 phần thi`}
                        {totalScore >= passTotalScore
                          ? ' dù tổng điểm đã vượt mức đỗ!'
                          : '.'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Right Score Dial + 1-Click Export to SRS CTA */}
                <div className="flex w-full min-w-0 flex-col items-stretch gap-3 lg:w-auto lg:min-w-[290px]">
                  <div className="rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-4 text-center shadow-[3px_3px_0_#1E293B]">
                    <div className="text-xs font-extrabold tracking-wide text-[#57534E] uppercase">
                      Tổng điểm quy đổi JLPT
                    </div>
                    <div className="mt-1 flex items-baseline justify-center gap-1">
                      <span className="text-4xl font-extrabold tracking-tight text-[#1E293B] sm:text-5xl">
                        {totalScore}
                      </span>
                      <span className="text-lg font-extrabold text-[#57534E] sm:text-xl">/ 180</span>
                    </div>
                  </div>

                  {missedQuestionsCount > 0 && (
                    <button
                      type="button"
                      disabled={exportSrsMutation.isPending}
                      onClick={() => exportSrsMutation.mutate()}
                      className="kf-btn-ink inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-3 text-sm font-extrabold shadow-[3px_3px_0_#FACC15] disabled:opacity-60"
                    >
                      {exportSrsMutation.isPending ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                      ) : (
                        <Plus className="h-4 w-4 shrink-0" />
                      )}
                      <span>
                        {exportableMissedCount > 0
                          ? `Đưa ${exportableMissedCount} câu sai vào SRS`
                          : `Đưa ${missedQuestionsCount} câu sai vào SRS`}
                      </span>
                    </button>
                  )}

                  {/* Sổ từ đề này Action Card alongside Missed Questions CTA */}
                  <div className="rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-3.5 shadow-[3px_3px_0_#1E293B]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#1E293B]">
                        <Bookmark className="h-4 w-4 shrink-0 text-[#92400E]" />
                        <span>Sổ từ đề này ({examNotes.notes.length} từ)</span>
                      </div>
                      {examNotes.linkedDeck && (
                        <Link
                          href={`/srs/review?deckId=${encodeURIComponent(examNotes.linkedDeck.id)}&focus=1`}
                          className="inline-flex shrink-0 items-center gap-1 text-[11px] font-extrabold text-[#059669] hover:underline"
                        >
                          <Layers className="h-3 w-3" />
                          <span>Ôn bộ này →</span>
                        </Link>
                      )}
                    </div>

                    <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setNotesDrawerOpen(true)}
                        className="kf-btn-outline inline-flex min-h-[44px] items-center justify-center gap-1.5 px-3 py-2 text-xs font-extrabold sm:min-h-[38px]"
                      >
                        <Bookmark className="h-3.5 w-3.5 shrink-0 text-[#92400E]" />
                        <span>Mở Sổ từ</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (examNotes.notes.length > 0) {
                            setExportModalNonce((n) => n + 1);
                          } else {
                            setNotesDrawerOpen(true);
                          }
                        }}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] px-3 py-2 text-xs font-extrabold text-[#1E293B] transition hover:bg-[#FDE047] sm:min-h-[38px]"
                      >
                        <Brain className="h-3.5 w-3.5 shrink-0" />
                        <span>Xuất bộ Flashcard (FSRS-5)</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 2-Column Diagnostic Charts: 3-Section Cutoff Bars + 5-Skill Breakdown */}
            <div className="mb-8 grid min-w-0 gap-5 sm:gap-6 lg:grid-cols-2">
              {/* 3 Section Score Progress Bars with Cutoff Marker */}
              <section className="kf-card kf-shadow min-w-0 p-4 sm:p-6">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="flex items-start gap-2 text-sm font-extrabold text-[#1E293B] sm:text-base">
                    <ClipboardList className="mt-0.5 h-5 w-5 shrink-0 text-[#0369A1]" />
                    <span className="min-w-0 break-words leading-snug">
                      {isN4OrN5Exam
                        ? `Điểm từng phần · Liệt Ngôn ngữ+Đọc ${passSectionMinScore * 2}/120 · Nghe ${passSectionMinScore}/60`
                        : `Điểm các phần & Mốc điểm liệt (${passSectionMinScore}/60)`}
                    </span>
                  </h2>
                </div>

                <div className="mt-5 space-y-6">
                  {sectionCards.map((sec, idx) => {
                    const max = sec.maxScore || 60;
                    const secMin =
                      typeof sec.minScore === 'number'
                        ? sec.minScore
                        : Math.round(passSectionMinScore * (max / 60));
                    const scorePct = Math.min(100, Math.max(0, (sec.score / max) * 100));
                    const cutoffPct = Math.min(100, Math.max(0, (secMin / max) * 100));
                    const cutoffLabelLeft = Math.min(84, Math.max(16, cutoffPct));
                    const belowCutoff =
                      sec.totalCount > 0 &&
                      (typeof sec.passedMin === 'boolean'
                        ? !sec.passedMin
                        : sec.score < secMin);

                    return (
                      <div key={sec.sectionId || idx} className="min-w-0">
                        <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                            <span className="break-words text-sm font-extrabold text-[#1E293B]">
                              {sec.title}
                            </span>
                            <span className="text-xs font-semibold text-[#57534E]">
                              ({sec.correctCount}/{sec.totalCount} đúng)
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {belowCutoff && (
                              <span className="rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-extrabold text-[#991B1B]">
                                Điểm liệt
                              </span>
                            )}
                            <span
                              className={`text-base font-extrabold ${
                                belowCutoff ? 'text-[#DC2626]' : 'text-[#065F46]'
                              }`}
                            >
                              {sec.score}
                              <span className="text-xs font-bold text-[#57534E]">/{max}</span>
                            </span>
                          </div>
                        </div>

                        {/* Bar + Visible Vertical Cutoff Marker */}
                        <div className="relative pt-4">
                          <div
                            style={{ left: `${cutoffLabelLeft}%` }}
                            className="pointer-events-none absolute top-0 -translate-x-1/2 whitespace-nowrap text-[10px] font-extrabold text-[#DC2626]"
                          >
                            {isN4OrN5Exam && sec.sectionType !== 'listening' && max === 60
                              ? `Nhóm 38/120`
                              : `Liệt ${secMin}/${max}`}
                          </div>

                          <div className="relative h-5 w-full overflow-hidden rounded-full border-[1.5px] border-[#1E293B] bg-[#FCF9F0]">
                            <div
                              className={`h-full transition-all duration-300 ${
                                belowCutoff ? 'bg-[#EF4444]' : 'bg-[#10B981]'
                              }`}
                              style={{ width: `${scorePct}%` }}
                            />
                            {/* Vertical Cutoff Line */}
                            <div
                              style={{ left: `${cutoffPct}%` }}
                              title={`Mốc điểm liệt ${secMin}/${max}`}
                              className="pointer-events-none absolute bottom-0 top-0 w-[2.5px] -translate-x-1/2 bg-[#DC2626] ring-1 ring-white"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* 5-Skill Diagnostic Breakdown */}
              <section className="kf-card kf-shadow min-w-0 p-4 sm:p-6">
                <h2 className="flex items-start gap-2 text-sm font-extrabold text-[#1E293B] sm:text-base">
                  <BarChart3 className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" />
                  <span>Chẩn đoán năng lực theo 5 kỹ năng</span>
                </h2>
                <p className="mt-1 text-xs font-medium text-[#57534E]">
                  Phân tích độ chính xác từng mảng kiến thức để ưu tiên ôn tập FSRS-5.
                </p>

                <div className="mt-5 space-y-4">
                  {skillStats.map((skill) => (
                    <div key={skill.key}>
                      <div className="mb-1 flex items-center justify-between text-xs font-extrabold">
                        <span className="text-[#1E293B]">{skill.label}</span>
                        <span className="text-[#57534E]">
                          {skill.total > 0 ? (
                            <>
                              <strong className="text-[#1E293B]">{skill.pct}%</strong> (
                              {skill.correct}/{skill.total})
                            </>
                          ) : (
                            'Không có câu hỏi'
                          )}
                        </span>
                      </div>
                      <div className="h-3.5 w-full overflow-hidden rounded-full border-[1.25px] border-[#1E293B] bg-[#FCF9F0]">
                        <div
                          className={`h-full transition-all duration-300 ${skill.color}`}
                          style={{ width: `${skill.pct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            {/* Detailed Question & Script Review Section */}
            <section className="min-w-0 space-y-5">
              <div className="kf-card flex flex-col gap-3 p-4 sm:p-5 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <h2 className="flex items-start gap-2 text-base font-extrabold text-[#1E293B] sm:text-lg">
                    <BookOpenCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#059669]" />
                    <span>Chi tiết đáp án, Giải thích &amp; Script Nghe</span>
                  </h2>
                  <p className="mt-0.5 text-xs font-medium text-[#57534E]">
                    Hiển thị {filteredReviewItems.length} / {totalQuestions} câu hỏi
                  </p>
                </div>

                {/* Filters: Tất cả / Chỉ câu sai + Section Filter */}
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <div className="inline-flex max-w-full rounded-xl border-[1.25px] border-[#1E293B] bg-[#FCF9F0] p-1">
                    <button
                      type="button"
                      onClick={() => setReviewFilter('all')}
                      className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-extrabold transition ${
                        reviewFilter === 'all'
                          ? 'bg-[#1E293B] text-white'
                          : 'text-[#57534E] hover:bg-[#FBF2D5]'
                      }`}
                    >
                      Tất cả ({totalQuestions})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReviewFilter('wrong')}
                      className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-extrabold transition ${
                        reviewFilter === 'wrong'
                          ? 'bg-[#DC2626] text-white'
                          : 'text-[#57534E] hover:bg-[#FEE2E2]'
                      }`}
                    >
                      Chỉ câu sai ({missedQuestionsCount})
                    </button>
                  </div>

                  <select
                    value={sectionFilter}
                    onChange={(e) => setSectionFilter(e.target.value)}
                    aria-label="Lọc theo phần thi"
                    className="min-h-[40px] w-full min-w-0 max-w-full rounded-xl border-[1.25px] border-[#1E293B] bg-white px-3 py-2 text-sm font-extrabold text-[#1E293B] sm:min-h-0 sm:w-auto sm:py-1.5 sm:text-xs"
                  >
                    <option value="ALL">Tất cả các phần</option>
                    {sortedSections.map((sec, idx) => (
                      <option key={sec.id} value={sec.id}>
                        Phần {idx + 1}: {sec.title.replace(/^Phần\s*\d+\s*[:：]\s*/i, '')}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => setNotesDrawerOpen((v) => !v)}
                    className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border-[1.25px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition sm:min-h-0 ${
                      notesDrawerOpen
                        ? 'bg-[#FACC15] text-[#1E293B]'
                        : 'bg-[#FBF2D5] text-[#1E293B] hover:bg-[#FACC15]'
                    }`}
                  >
                    <Bookmark className="h-3.5 w-3.5 shrink-0 text-[#92400E]" />
                    <span>Sổ từ ({examNotes.notes.length})</span>
                  </button>
                </div>
              </div>

              {filteredReviewItems.length === 0 ? (
                <div className="kf-card bg-white p-8 text-center">
                  <CheckCircle2 className="mx-auto h-9 w-9 text-[#059669]" />
                  <p className="mt-2 text-sm font-extrabold text-[#1E293B]">
                    Không có câu hỏi nào khớp bộ lọc này!
                  </p>
                  {reviewFilter === 'wrong' && (
                    <p className="mt-1 text-xs text-[#57534E]">
                      Tuyệt vời — bạn trả lời đúng tất cả các câu trong phần đang chọn.
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredReviewItems.map((item) => {
                    const q = item.question;
                    const options = Array.isArray(q.optionsJson)
                      ? q.optionsJson
                      : q.options ?? [];
                    const imgSrc = resolveMediaUrl(q.imageUrl);
                    const unanswered =
                      q.selectedOptionIndex === null || q.selectedOptionIndex === undefined;

                    const questionLabel = `P${item.sectionIdx + 1} · Câu ${item.questionIdxInSection + 1}`;
                    const isPulsed = highlightedQuestionId === q.id;

                    return (
                      <article
                        key={q.id}
                        id={`question-${q.id}`}
                        data-question-card="true"
                        data-question-id={q.id}
                        data-question-label={questionLabel}
                        className={`min-w-0 scroll-mt-24 rounded-2xl border-[1.5px] bg-white p-4 transition sm:p-5 ${
                          isPulsed
                            ? 'border-[#1E293B] ring-2 ring-[#FACC15]'
                            : q.isCorrect
                              ? 'border-[#D6CEB8]'
                              : 'border-[#FCA5A5]'
                        }`}
                      >
                        {/* Top metadata row */}
                        <div className="mb-3 flex select-none flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-lg border border-[#1E293B] bg-[#FBF2D5] px-2.5 py-0.5 text-xs font-extrabold text-[#1E293B]">
                              Phần {item.sectionIdx + 1} · Câu {item.questionIdxInSection + 1}
                            </span>
                            {q.mondai && (
                              <span className="rounded-md border border-[#E7E0CC] bg-[#FCF9F0] px-2 py-0.5 text-xs font-bold text-[#57534E]">
                                {q.mondai}
                              </span>
                            )}
                            <span className="rounded-full border border-[#E7E0CC] bg-[#FCF9F0] px-2 py-0.5 text-[11px] font-bold text-[#57534E] uppercase">
                              {q.skillTag}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {q.exportedToSrs && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#0284C7] bg-[#E0F2FE] px-2 py-0.5 text-[11px] font-extrabold text-[#075985]">
                                <Brain className="h-3 w-3" />
                                Đã lưu SRS
                              </span>
                            )}
                            {q.isCorrect ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#059669] bg-[#D1FAE5] px-2.5 py-0.5 text-xs font-extrabold text-[#065F46]">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Chính xác
                              </span>
                            ) : unanswered ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#D97706] bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-extrabold text-[#92400E]">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                Bỏ trống
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2.5 py-0.5 text-xs font-extrabold text-[#991B1B]">
                                <XCircle className="h-3.5 w-3.5" />
                                Chưa đúng
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Collapsible Passage for reading questions to keep review tidy */}
                        {q.passageText && (
                          <details className="mb-3 min-w-0 overflow-hidden rounded-xl border border-[#E7E0CC] bg-[#FFFDF7]">
                            <summary className="cursor-pointer select-none px-3.5 py-2.5 text-xs font-extrabold text-[#92400E]">
                              Xem bài đọc / bảng thông tin của câu này
                            </summary>
                            <div
                              data-exam-selectable="true"
                              className="min-w-0 border-t border-[#E7E0CC] p-2.5 sm:p-3"
                            >
                              <ExamPassageBox passageText={q.passageText} compact />
                            </div>
                          </details>
                        )}

                        {imgSrc && (
                          <div className="mb-3 overflow-hidden rounded-xl border border-[#E7E0CC] bg-[#FFFDF7] p-2.5 text-center">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={imgSrc}
                              alt={`Minh họa câu ${item.questionIdxInSection + 1}`}
                              className="mx-auto h-auto max-h-64 max-w-full rounded-lg object-contain"
                            />
                          </div>
                        )}

                        <div data-exam-selectable="true" className="mb-3.5 min-w-0">
                          <ExamPromptText text={q.promptText} />
                        </div>

                        {/* Options Comparison */}
                        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                          {options.map((optText, optIdx) => {
                            const isCorrectChoice = optIdx === q.correctOptionIndex;
                            const isUserChoice = optIdx === q.selectedOptionIndex;

                            let boxStyle = 'border-[#E7E0CC] bg-[#FCF9F0]/60 text-[#334155]';
                            if (isCorrectChoice) {
                              boxStyle = 'border-[#059669] bg-[#D1FAE5]/70 text-[#065F46]';
                            } else if (isUserChoice && !isCorrectChoice) {
                              boxStyle = 'border-[#DC2626] bg-[#FEE2E2]/80 text-[#991B1B]';
                            }

                            return (
                              <div
                                key={optIdx}
                                className={`flex min-w-0 items-start justify-between gap-2 rounded-xl border px-3 py-2.5 text-sm ${boxStyle}`}
                              >
                                <div className="flex min-w-0 flex-1 items-start gap-2">
                                  <span className="mt-0.5 flex h-5 w-5 shrink-0 select-none items-center justify-center rounded-full border border-current text-[11px] font-extrabold">
                                    {optIdx + 1}
                                  </span>
                                  <span
                                    data-exam-selectable="true"
                                    className="min-w-0 flex-1 select-text break-words whitespace-pre-line font-medium [overflow-wrap:anywhere]"
                                  >
                                    {optText}
                                  </span>
                                </div>

                                <div className="flex shrink-0 select-none flex-col items-end gap-1">
                                  {isCorrectChoice && (
                                    <span className="whitespace-nowrap rounded bg-[#059669] px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                                      Đáp án đúng
                                    </span>
                                  )}
                                  {isUserChoice && !isCorrectChoice && (
                                    <span className="whitespace-nowrap rounded bg-[#DC2626] px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                                      Bạn chọn
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* Vietnamese Explanation */}
                        {q.explanationVi && (
                          <div className="mt-3.5 min-w-0 break-words rounded-xl border border-[#E7E0CC] bg-[#FEF9E7] px-3.5 py-3 text-sm leading-relaxed text-[#1E293B] [overflow-wrap:anywhere] sm:px-4">
                            <span className="select-none font-extrabold text-[#92400E]">
                              Giải thích:{' '}
                            </span>
                            <span data-exam-selectable="true">{q.explanationVi}</span>
                          </div>
                        )}

                        {/* Collapsible Listening Script (M:/F:) */}
                        {q.listeningScriptJson !== null && q.listeningScriptJson !== undefined && (
                          <ExamListeningScriptCollapsible script={q.listeningScriptJson} />
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Review Mode Selection Toolbar + Exam Word Notes Drawer */}
      {data?.exam && (
        <>
          <ExamSelectionToolbar
            mode="review"
            selection={selection}
            isFinePointer={isFinePointer}
            pointerInToolbarRef={pointerInToolbarRef}
            stickyHeaderHeight={68}
            findDuplicateNote={examNotes.findDuplicateNote}
            onPinNote={examNotes.pinNote}
            onOpenNoteInDrawer={handleOpenNoteInDrawer}
            onSaveSingleSrs={handleSaveSingleSrs}
            onClearSelection={() => clearSelection(false)}
          />

          <ExamNotesDrawer
            open={notesDrawerOpen}
            onClose={() => setNotesDrawerOpen(false)}
            mode="review"
            examTitle={data.exam.title}
            notes={examNotes.notes}
            linkedDeck={examNotes.linkedDeck}
            isLoading={examNotes.isLoading}
            isEnriching={examNotes.isEnriching}
            isExporting={examNotes.isExporting}
            error={examNotes.error}
            focusRequest={drawerFocusRequest}
            openExportModalNonce={exportModalNonce}
            onUpdateNote={examNotes.updateNote}
            onDeleteNote={examNotes.deleteNote}
            onEnrichAllNotes={examNotes.enrichAllNotes}
            onExportToSrs={examNotes.exportToSrs}
            onJumpToQuestion={handleJumpToQuestion}
            onExportSuccess={(res) => {
              setToastMsg({
                type: 'success',
                text: `Đã xuất ${res.addedCount} thẻ vào "${res.deckName}"${
                  res.skippedCount > 0 ? ` (bỏ qua ${res.skippedCount} thẻ trùng)` : ''
                }!`,
                addedCount: res.addedCount,
                deckId: res.deckId,
              });
            }}
          />
        </>
      )}
    </div>
  );
}

export default function ExamAttemptResultPage() {
  return (
    <RequireAuth>
      <ExamResultContent />
    </RequireAuth>
  );
}
