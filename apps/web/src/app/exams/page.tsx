'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Headphones,
  History,
  ListChecks,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { AppNavbar } from '@/components/app-navbar';
import { RequireAuth } from '@/components/auth-provider';
import { JlptBadge } from '@/components/ui-helpers';
import { examsApi } from '@/lib/api';
import type { ExamListItemDto, ExamMode, ExamMyAttemptDto } from '@/lib/types';

const LEVEL_FILTERS = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'N5', label: 'N5' },
  { key: 'N4', label: 'N4' },
  { key: 'N3', label: 'N3' },
  { key: 'N2', label: 'N2' },
] as const;

function levelBannerAccent(level?: string | null): string {
  switch (level) {
    case 'N5':
      return 'bg-[#D1FAE5] text-[#065F46]';
    case 'N4':
      return 'bg-[#E0F2FE] text-[#075985]';
    case 'N3':
      return 'bg-[#FACC15] text-[#1E293B]';
    case 'N2':
      return 'bg-[#FDA4AF] text-[#881337]';
    default:
      return 'bg-[#FBF2D5] text-[#1E293B]';
  }
}

function formatAttemptDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function ExamCard({
  exam,
  mode,
  onModeChange,
  inProgressAttempt,
  latestSubmittedAttempt,
}: {
  exam: ExamListItemDto;
  mode: ExamMode;
  onModeChange: (next: ExamMode) => void;
  inProgressAttempt?: ExamMyAttemptDto | { id: string; mode: string; status: string } | null;
  latestSubmittedAttempt?:
    | ExamMyAttemptDto
    | { id: string; totalScore?: number | null; isPassed?: boolean | null; status: string }
    | null;
}) {
  const sortedSections = useMemo(
    () => [...(exam.sections ?? [])].sort((a, b) => a.sortOrder - b.sortOrder),
    [exam.sections],
  );

  const totalQuestions =
    exam.questionCount ??
    sortedSections.reduce((acc, s) => acc + (s.questionCount ?? 0), 0);

  const hasListeningAudio = sortedSections.some(
    (s) => s.sectionType === 'listening' && Boolean(s.sectionAudioUrl),
  );

  const startHref = `/exams/${encodeURIComponent(exam.id)}/take?mode=${mode}`;
  const resumeHref = inProgressAttempt
    ? `/exams/${encodeURIComponent(exam.id)}/take?mode=${
        inProgressAttempt.mode === 'practice' ? 'practice' : 'strict'
      }`
    : startHref;
  const restartHref = `/exams/${encodeURIComponent(exam.id)}/take?mode=${mode}&restart=1`;

  return (
    <article className="kf-card kf-shadow flex min-w-0 flex-col justify-between overflow-hidden transition-transform duration-150 hover:-translate-y-0.5">
      <div className="min-w-0">
        {/* Editorial Level Banner */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-b-[1.5px] border-[#1E293B] px-4 py-3 sm:px-5 ${levelBannerAccent(
            exam.jlptLevel,
          )}`}
        >
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <JlptBadge level={exam.jlptLevel} prefix="JLPT " className="bg-white" />
            {hasListeningAudio && (
              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#1E293B] bg-white/90 px-2 py-0.5 text-[11px] font-extrabold text-[#1E293B]">
                <Headphones className="h-3 w-3 shrink-0" />
                Có Audio Nghe
              </span>
            )}
          </div>
          <span className="shrink-0 whitespace-nowrap text-xs font-extrabold tracking-tight uppercase opacity-90">
            {sortedSections.length || 3} Phần thi
          </span>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5">
          <h2 className="break-words text-base font-extrabold leading-snug text-[#1E293B] sm:text-lg">
            {exam.title}
          </h2>

          {/* Meta Pills */}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-bold text-[#57534E]">
            <span className="inline-flex items-center gap-1 rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-1 text-[#1E293B]">
              <ListChecks className="h-3.5 w-3.5 shrink-0 text-[#0369A1]" />
              {totalQuestions} câu hỏi
            </span>
            <span className="inline-flex items-center gap-1 rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-1 text-[#1E293B]">
              <Clock className="h-3.5 w-3.5 shrink-0 text-[#B45309]" />
              {exam.totalDurationMinutes} phút
            </span>
          </div>

          {/* Pass Criteria */}
          <div className="mt-3 flex items-start gap-1.5 rounded-xl border border-[#E7E0CC] bg-[#FEF9E7] px-3 py-2 text-xs font-bold text-[#92400E]">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B45309]" />
            <span className="min-w-0 break-words leading-relaxed">
              {exam.jlptLevel === 'N4' || exam.jlptLevel === 'N5'
                ? `Tổng >= ${exam.passTotalScore}/180 · Ngôn ngữ+Đọc >= ${exam.passSectionMinScore * 2}/120 · Nghe >= ${exam.passSectionMinScore}/60`
                : `Tổng >= ${exam.passTotalScore}/180 · Điểm liệt >= ${exam.passSectionMinScore}/60`}
            </span>
          </div>

          {/* 3-Section Summary */}
          <div className="mt-3.5 space-y-1.5">
            {sortedSections.map((sec, idx) => (
              <div
                key={sec.id || idx}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#EFE8D5] bg-[#FCF9F0] px-3 py-1.5 text-xs"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="shrink-0 font-extrabold text-[#1E293B]">
                    P{idx + 1}
                  </span>
                  <span className="truncate font-semibold text-[#57534E]">
                    {sec.title.replace(/^Phần\s*\d+\s*[:：]\s*/i, '')}
                  </span>
                </div>
                <span className="shrink-0 whitespace-nowrap font-bold text-[#1E293B]">
                  {sec.durationMinutes}p
                  {typeof sec.questionCount === 'number' && sec.questionCount > 0
                    ? ` · ${sec.questionCount}c`
                    : ''}
                </span>
              </div>
            ))}
          </div>

          {/* Mode Toggle */}
          <div className="mt-4">
            <div className="mb-1.5 text-[11px] font-extrabold tracking-wide text-[#57534E] uppercase">
              Chế độ làm bài
            </div>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border-[1.25px] border-[#1E293B] bg-[#FCF9F0] p-1">
              <button
                type="button"
                onClick={() => onModeChange('strict')}
                className={`min-h-[40px] rounded-lg px-2 py-1.5 text-center text-[11px] font-extrabold leading-tight transition sm:min-h-0 sm:px-2.5 sm:text-xs ${
                  mode === 'strict'
                    ? 'border border-[#1E293B] bg-[#1E293B] text-white'
                    : 'text-[#57534E] hover:bg-[#FBF2D5]'
                }`}
              >
                Thi thật (Strict)
              </button>
              <button
                type="button"
                onClick={() => onModeChange('practice')}
                className={`min-h-[40px] rounded-lg px-2 py-1.5 text-center text-[11px] font-extrabold leading-tight transition sm:min-h-0 sm:px-2.5 sm:text-xs ${
                  mode === 'practice'
                    ? 'border border-[#1E293B] bg-[#FACC15] text-[#1E293B]'
                    : 'text-[#57534E] hover:bg-[#FBF2D5]'
                }`}
              >
                Luyện tập (Practice)
              </button>
            </div>
          </div>

          {/* Latest Attempt Strip if Submitted */}
          {latestSubmittedAttempt && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7E0CC] bg-white px-3 py-2 text-xs">
              <div className="flex items-center gap-1.5 font-bold">
                {latestSubmittedAttempt.isPassed ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-[#DC2626]" />
                )}
                <span className="text-[#1E293B]">
                  Gần nhất: {latestSubmittedAttempt.totalScore ?? 0}/180
                </span>
              </div>
              <Link
                href={`/exams/attempts/${encodeURIComponent(latestSubmittedAttempt.id)}`}
                className="shrink-0 font-extrabold text-[#0369A1] underline underline-offset-2 hover:text-[#1E293B]"
              >
                Xem phân tích
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Footer CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE8D5] bg-[#FCF9F0]/80 px-4 py-3.5 sm:px-5">
        {inProgressAttempt ? (
          <>
            <Link
              href={resumeHref}
              className="kf-btn-ink inline-flex min-h-[44px] min-w-[140px] flex-1 items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-extrabold shadow-[2px_2px_0_#FACC15]"
            >
              <Play className="h-3.5 w-3.5 shrink-0 fill-current" />
              <span className="truncate">
                Làm tiếp ({inProgressAttempt.mode === 'practice' ? 'Practice' : 'Strict'})
              </span>
            </Link>
            <Link
              href={restartHref}
              title="Bắt đầu lượt thi mới"
              className="kf-btn-outline inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-3 py-2 text-xs font-bold"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span>Thi mới</span>
            </Link>
          </>
        ) : (
          <Link
            href={startHref}
            className="kf-btn-ink inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-extrabold"
          >
            <Play className="h-4 w-4 shrink-0 fill-current" />
            <span>Bắt đầu thi</span>
            <ArrowRight className="h-4 w-4 shrink-0" />
          </Link>
        )}
      </div>
    </article>
  );
}

function ExamHubContent() {
  const [selectedLevel, setSelectedLevel] = useState<string>('ALL');
  const [globalMode, setGlobalMode] = useState<ExamMode>('strict');
  const [cardModeOverrides, setCardModeOverrides] = useState<Record<string, ExamMode>>({});

  const examsQuery = useQuery({
    queryKey: ['exams', 'list', selectedLevel],
    queryFn: () => examsApi.getExams({ level: selectedLevel }),
  });

  const attemptsQuery = useQuery({
    queryKey: ['exams', 'my-attempts'],
    queryFn: () => examsApi.getMyAttempts(),
  });

  const exams = examsQuery.data ?? [];
  const attempts = attemptsQuery.data ?? [];

  const attemptByExamMap = useMemo(() => {
    const inProgress = new Map<string, ExamMyAttemptDto>();
    const latestSubmitted = new Map<string, ExamMyAttemptDto>();

    for (const att of attempts) {
      if (att.status === 'in_progress' && !inProgress.has(att.examId)) {
        inProgress.set(att.examId, att);
      }
      if (att.status === 'submitted' && !latestSubmitted.has(att.examId)) {
        latestSubmitted.set(att.examId, att);
      }
    }
    return { inProgress, latestSubmitted };
  }, [attempts]);

  const submittedCount = attempts.filter((a) => a.status === 'submitted').length;
  const passedCount = attempts.filter((a) => a.status === 'submitted' && a.isPassed).length;

  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B]">
      <AppNavbar />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {/* Hero Header */}
        <section className="kf-card kf-shadow mb-6 overflow-hidden bg-[#FBF2D5] p-4 sm:mb-8 sm:p-6 lg:p-8">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center lg:gap-6">
            <div className="min-w-0 max-w-2xl">
              <span className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-[#FACC15] px-3 py-1 text-[11px] font-extrabold text-[#1E293B] sm:text-xs">
                <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />
                <span>JLPT MOCK EXAM ENGINE · N5–N2</span>
              </span>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-4xl">
                Phòng Thi Thử JLPT Chuẩn Đề Thật
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#57534E]">
                Luyện đề chuẩn JLPT N5–N2 (Từ vựng/Kanji · Ngữ pháp/Đọc hiểu · Nghe hiểu), tự động
                chấm thang <strong className="text-[#1E293B]">180 điểm</strong> kèm kiểm tra{' '}
                <strong className="text-[#DC2626]">điểm liệt chuẩn JLPT</strong> và đưa câu sai vào
                bộ thẻ <strong className="text-[#1E293B]">FSRS-5</strong> chỉ với 1 click.
              </p>
            </div>

            {/* Quick Stats + Default Mode */}
            <div className="flex w-full min-w-0 flex-col gap-3 lg:w-auto lg:min-w-[290px]">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 sm:px-4 sm:py-3">
                  <div className="text-[11px] font-bold text-[#57534E]">Lượt đã nộp</div>
                  <div className="mt-0.5 text-xl font-extrabold text-[#1E293B] sm:text-2xl">
                    {submittedCount}
                  </div>
                </div>
                <div className="rounded-2xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] px-3.5 py-2.5 sm:px-4 sm:py-3">
                  <div className="text-[11px] font-bold text-[#065F46]">Số lần ĐẠT</div>
                  <div className="mt-0.5 text-xl font-extrabold text-[#065F46] sm:text-2xl">
                    {passedCount}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-3">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-extrabold text-[#57534E]">
                  <span>CHẾ ĐỘ MẶC ĐỊNH</span>
                  <Sparkles className="h-3.5 w-3.5 text-[#B45309]" />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setGlobalMode('strict');
                      setCardModeOverrides({});
                    }}
                    className={`min-h-[40px] rounded-lg border px-2 py-1.5 text-center text-[11px] font-extrabold leading-tight transition sm:min-h-0 sm:px-2.5 sm:text-xs ${
                      globalMode === 'strict'
                        ? 'border-[#1E293B] bg-[#1E293B] text-white'
                        : 'border-[#E7E0CC] bg-[#FCF9F0] text-[#57534E] hover:bg-[#FBF2D5]'
                    }`}
                  >
                    Thi thật (Strict)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setGlobalMode('practice');
                      setCardModeOverrides({});
                    }}
                    className={`min-h-[40px] rounded-lg border px-2 py-1.5 text-center text-[11px] font-extrabold leading-tight transition sm:min-h-0 sm:px-2.5 sm:text-xs ${
                      globalMode === 'practice'
                        ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B]'
                        : 'border-[#E7E0CC] bg-[#FCF9F0] text-[#57534E] hover:bg-[#FBF2D5]'
                    }`}
                  >
                    Luyện tập (Practice)
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-[#57534E]">
                  {globalMode === 'strict'
                    ? 'Băng nghe chỉ phát 1 lần duy nhất như phòng thi thật.'
                    : 'Tự do tua, tạm dừng và chỉnh tốc độ audio 0.85x–1.25x.'}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Filter Chips */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {LEVEL_FILTERS.map((chip) => {
              const active = selectedLevel === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setSelectedLevel(chip.key)}
                  className={`min-h-[38px] rounded-full border-[1.5px] px-3.5 py-1.5 text-xs font-extrabold transition sm:min-h-0 sm:px-4 sm:text-sm ${
                    active
                      ? 'border-[#1E293B] bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15]'
                      : 'border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FBF2D5]'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          <span className="text-xs font-bold text-[#57534E]">
            Hiển thị <strong className="text-[#1E293B]">{exams.length}</strong> đề thi khả dụng
          </span>
        </div>

        {/* Exam Grid */}
        {examsQuery.isLoading ? (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-80 animate-pulse rounded-2xl border-[1.5px] border-[#E7E0CC] bg-white"
              />
            ))}
          </div>
        ) : examsQuery.isError ? (
          <div className="kf-card border-[#DC2626] bg-[#FEE2E2]/40 p-6 text-center">
            <p className="text-sm font-bold text-[#DC2626]">
              Không thể tải danh sách đề thi. Vui lòng kiểm tra kết nối máy chủ và thử lại.
            </p>
            <button
              type="button"
              onClick={() => void examsQuery.refetch()}
              className="kf-btn-outline mt-3 px-4 py-2 text-xs font-extrabold"
            >
              Thử lại
            </button>
          </div>
        ) : exams.length === 0 ? (
          <div className="kf-card p-10 text-center">
            <ClipboardCheck className="mx-auto h-10 w-10 text-[#A8A29E]" />
            <h2 className="mt-3 text-lg font-extrabold text-[#1E293B]">
              Chưa có đề thi cho cấp độ {selectedLevel}
            </h2>
            <p className="mt-1 text-sm text-[#57534E]">
              Hãy chọn bộ lọc <strong>Tất cả</strong> hoặc một cấp độ JLPT khác để bắt đầu luyện đề.
            </p>
            {selectedLevel !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedLevel('ALL')}
                className="kf-btn-ink mt-4 px-5 py-2 text-xs font-extrabold"
              >
                Xem tất cả đề thi
              </button>
            )}
          </div>
        ) : (
          <section className="grid min-w-0 gap-5 sm:gap-6 md:grid-cols-2 lg:grid-cols-3">
            {exams.map((exam) => {
              const inProgress =
                exam.inProgressAttempt ??
                (exam.latestAttempt?.status === 'in_progress' ? exam.latestAttempt : null) ??
                attemptByExamMap.inProgress.get(exam.id) ??
                null;

              const latestSub =
                (exam.latestAttempt?.status === 'submitted' ? exam.latestAttempt : null) ??
                attemptByExamMap.latestSubmitted.get(exam.id) ??
                null;

              const currentMode = cardModeOverrides[exam.id] ?? globalMode;

              return (
                <ExamCard
                  key={exam.id}
                  exam={exam}
                  mode={currentMode}
                  onModeChange={(next) =>
                    setCardModeOverrides((prev) => ({ ...prev, [exam.id]: next }))
                  }
                  inProgressAttempt={inProgress}
                  latestSubmittedAttempt={latestSub}
                />
              );
            })}
          </section>
        )}

        {/* Recent Exam History */}
        <section className="mt-10 min-w-0 sm:mt-12">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#1E293B] sm:text-xl">
              <History className="h-5 w-5 shrink-0 text-[#B45309]" />
              <span>Lịch sử làm bài gần đây</span>
            </h2>
            <span className="text-xs font-bold text-[#57534E]">
              {attempts.length} lượt thi
            </span>
          </div>

          {attemptsQuery.isLoading ? (
            <div className="h-36 animate-pulse rounded-2xl border-[1.5px] border-[#E7E0CC] bg-white" />
          ) : attempts.length === 0 ? (
            <div className="kf-card bg-white p-6 text-center text-sm text-[#57534E]">
              Bạn chưa có lượt thi thử nào. Chọn một đề phía trên để bắt đầu kiểm tra năng lực JLPT!
            </div>
          ) : (
            <>
              {/* Mobile Stacked Attempt Cards (< md) */}
              <div className="space-y-3 md:hidden">
                {attempts.map((att) => {
                  const isSubmitted = att.status === 'submitted';
                  const attemptLevel = att.jlptLevel ?? att.exam?.jlptLevel ?? 'N3';
                  const attemptTitle = att.examTitle ?? att.exam?.title ?? 'Đề thi thử JLPT';
                  return (
                    <article key={att.id} className="kf-card min-w-0 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-start gap-2">
                          <JlptBadge level={attemptLevel} className="mt-0.5 shrink-0" />
                          <div className="min-w-0">
                            <h3 className="break-words text-sm font-extrabold leading-snug text-[#1E293B]">
                              {attemptTitle}
                            </h3>
                            <p className="mt-0.5 text-[11px] font-medium text-[#57534E]">
                              {formatAttemptDate(att.submittedAt || att.startedAt)}
                            </p>
                          </div>
                        </div>

                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-extrabold ${
                            att.mode === 'strict'
                              ? 'border-[#1E293B] bg-[#1E293B] text-white'
                              : 'border-[#1E293B] bg-[#FEF3C7] text-[#92400E]'
                          }`}
                        >
                          {att.mode === 'strict' ? 'Strict' : 'Practice'}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EFE8D5] bg-[#FCF9F0] px-3 py-2">
                        <div>
                          {isSubmitted ? (
                            <div className="flex items-baseline gap-1">
                              <span className="text-lg font-extrabold text-[#1E293B]">
                                {att.totalScore ?? 0}
                              </span>
                              <span className="text-xs font-semibold text-[#57534E]">/180</span>
                              <span className="ml-1.5 text-[11px] font-bold text-[#57534E]">
                                ({att.scoreSection1 ?? 0} · {att.scoreSection2 ?? 0} ·{' '}
                                {att.scoreSection3 ?? 0})
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs font-bold text-[#57534E]">
                              {typeof att.answeredCount === 'number' &&
                              typeof att.questionCount === 'number' &&
                              att.questionCount > 0
                                ? `Đã làm ${att.answeredCount}/${att.questionCount} câu`
                                : 'Đang làm...'}
                            </span>
                          )}
                        </div>

                        {isSubmitted ? (
                          att.isPassed ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#059669] bg-[#D1FAE5] px-2.5 py-0.5 text-xs font-extrabold text-[#065F46]">
                              <Award className="h-3.5 w-3.5 shrink-0" />
                              ĐẠT
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2.5 py-0.5 text-xs font-extrabold text-[#991B1B]">
                              <XCircle className="h-3.5 w-3.5 shrink-0" />
                              {att.failedSectionMin ? 'KHÔNG ĐẠT (Liệt)' : 'KHÔNG ĐẠT'}
                            </span>
                          )
                        ) : (
                          <span className="inline-flex rounded-full border border-[#B45309] bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-extrabold text-[#92400E]">
                            Đang làm dở
                          </span>
                        )}
                      </div>

                      <div className="mt-3">
                        {isSubmitted ? (
                          <Link
                            href={`/exams/attempts/${encodeURIComponent(att.id)}`}
                            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-white px-3 py-2 text-xs font-extrabold text-[#1E293B] hover:bg-[#FBF2D5]"
                          >
                            <span>Xem kết quả</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        ) : (
                          <Link
                            href={`/exams/${encodeURIComponent(att.examId)}/take?mode=${
                              att.mode === 'practice' ? 'practice' : 'strict'
                            }`}
                            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#FACC15] px-3 py-2 text-xs font-extrabold text-[#1E293B] hover:bg-[#FDE047]"
                          >
                            <span>Làm tiếp</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Tablet & Desktop Table (>= md) */}
              <div className="kf-card hidden min-w-0 overflow-hidden md:block">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b-[1.5px] border-[#1E293B] bg-[#FBF2D5] text-xs font-extrabold text-[#1E293B] uppercase">
                        <th className="px-4 py-3">Đề thi</th>
                        <th className="px-4 py-3">Chế độ</th>
                        <th className="px-4 py-3">Điểm 3 phần</th>
                        <th className="px-4 py-3">Tổng điểm</th>
                        <th className="px-4 py-3">Kết quả</th>
                        <th className="px-4 py-3">Thời gian</th>
                        <th className="px-4 py-3 text-right">Chi tiết</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE8D5]">
                      {attempts.map((att) => {
                        const isSubmitted = att.status === 'submitted';
                        const attemptLevel = att.jlptLevel ?? att.exam?.jlptLevel ?? 'N3';
                        const attemptTitle = att.examTitle ?? att.exam?.title ?? 'Đề thi thử JLPT';
                        return (
                          <tr key={att.id} className="hover:bg-[#FCF9F0]">
                            <td className="px-4 py-3.5">
                              <div className="flex items-center gap-2">
                                <JlptBadge level={attemptLevel} />
                                <span className="font-bold text-[#1E293B]">{attemptTitle}</span>
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-extrabold ${
                                  att.mode === 'strict'
                                    ? 'border-[#1E293B] bg-[#1E293B] text-white'
                                    : 'border-[#1E293B] bg-[#FEF3C7] text-[#92400E]'
                                }`}
                              >
                                {att.mode === 'strict' ? 'Strict' : 'Practice'}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 text-xs font-bold text-[#57534E]">
                              {isSubmitted
                                ? `${att.scoreSection1 ?? 0} · ${att.scoreSection2 ?? 0} · ${
                                    att.scoreSection3 ?? 0
                                  }`
                                : typeof att.answeredCount === 'number' &&
                                    typeof att.questionCount === 'number' &&
                                    att.questionCount > 0
                                  ? `Đã làm ${att.answeredCount}/${att.questionCount}`
                                  : 'Đang làm...'}
                            </td>
                            <td className="px-4 py-3.5">
                              {isSubmitted ? (
                                <span className="text-base font-extrabold text-[#1E293B]">
                                  {att.totalScore ?? 0}
                                  <span className="text-xs font-semibold text-[#57534E]">/180</span>
                                </span>
                              ) : (
                                <span className="text-xs font-semibold text-[#A8A29E]">—</span>
                              )}
                            </td>
                            <td className="px-4 py-3.5">
                              {isSubmitted ? (
                                att.isPassed ? (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-[#059669] bg-[#D1FAE5] px-2.5 py-0.5 text-xs font-extrabold text-[#065F46]">
                                    <Award className="h-3.5 w-3.5" />
                                    ĐẠT
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2.5 py-0.5 text-xs font-extrabold text-[#991B1B]">
                                    <XCircle className="h-3.5 w-3.5" />
                                    {att.failedSectionMin ? 'KHÔNG ĐẠT (Liệt)' : 'KHÔNG ĐẠT'}
                                  </span>
                                )
                              ) : (
                                <span className="inline-flex rounded-full border border-[#B45309] bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-extrabold text-[#92400E]">
                                  Đang làm dở
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-xs font-medium text-[#57534E]">
                              {formatAttemptDate(att.submittedAt || att.startedAt)}
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              {isSubmitted ? (
                                <Link
                                  href={`/exams/attempts/${encodeURIComponent(att.id)}`}
                                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#1E293B] bg-white px-3 py-1.5 text-xs font-extrabold text-[#1E293B] hover:bg-[#FBF2D5]"
                                >
                                  Xem kết quả
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </Link>
                              ) : (
                                <Link
                                  href={`/exams/${encodeURIComponent(att.examId)}/take?mode=${
                                    att.mode === 'practice' ? 'practice' : 'strict'
                                  }`}
                                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#1E293B] bg-[#FACC15] px-3 py-1.5 text-xs font-extrabold text-[#1E293B] hover:bg-[#FDE047]"
                                >
                                  Làm tiếp
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </Link>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}

export default function ExamsPage() {
  return (
    <RequireAuth>
      <ExamHubContent />
    </RequireAuth>
  );
}
