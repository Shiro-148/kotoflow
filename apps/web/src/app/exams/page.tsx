'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  memo,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ArrowUpDown,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Headphones,
  History,
  ListChecks,
  Play,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { RequireAuth } from '@/components/auth-provider';
import { PaginationBar } from '@/components/pagination-bar';
import { JlptBadge } from '@/components/ui-helpers';
import { examsApi } from '@/lib/api';
import type { ExamListItemDto, ExamMode, ExamMyAttemptDto } from '@/lib/types';

type ExamLevelFilter = 'ALL' | 'N5' | 'N4' | 'N3' | 'N2';
type ExamStatusFilter = 'all' | 'unstarted' | 'in_progress' | 'submitted';
type ExamSortKey = 'newest' | 'oldest' | 'level';

const LEVEL_FILTERS: ReadonlyArray<{ key: ExamLevelFilter; label: string }> = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'N5', label: 'N5' },
  { key: 'N4', label: 'N4' },
  { key: 'N3', label: 'N3' },
  { key: 'N2', label: 'N2' },
];

const STATUS_FILTERS: ReadonlyArray<{ key: ExamStatusFilter; label: string }> = [
  { key: 'all', label: 'Tất cả' },
  { key: 'unstarted', label: 'Chưa làm' },
  { key: 'in_progress', label: 'Đang làm dở' },
  { key: 'submitted', label: 'Đã nộp' },
];

const LEVEL_RANK: Record<string, number> = {
  N5: 1,
  N4: 2,
  N3: 3,
  N2: 4,
  N1: 5,
};

const DEFAULT_EXAMS_PAGE_SIZE = 12;
const EXAMS_PAGE_SIZE_OPTIONS = [12, 24];
const ATTEMPTS_PAGE_SIZE = 6;

const EMPTY_EXAMS: ExamListItemDto[] = [];
const EMPTY_ATTEMPTS: ExamMyAttemptDto[] = [];

const VI_COLLATOR = new Intl.Collator('vi');
const ATTEMPT_DATE_FORMATTER = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const SLUG_YM_RE = /\b(19\d{2}|20\d{2})-(0[1-9]|1[0-2])(?:\b|[-_])/;
const TITLE_MY_RE = /(?:tháng\s*)?(0?[1-9]|1[0-2])\s*[/\-]\s*(19\d{2}|20\d{2})/i;
const TITLE_YM_RE = /\b(19\d{2}|20\d{2})[-/](0?[1-9]|1[0-2])\b/;
const YEAR_RE = /\b(19\d{2}|20\d{2})\b/g;
const SECTION_PREFIX_RE = /^Phần\s*\d+\s*[:：]\s*/i;

function parseLevelParam(raw: string | null): ExamLevelFilter {
  const upper = raw?.toUpperCase();
  if (upper === 'N5' || upper === 'N4' || upper === 'N3' || upper === 'N2') {
    return upper;
  }
  return 'ALL';
}

function parsePositivePageParam(raw: string | null): number {
  if (!raw) return 1;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

/**
 * Extracts a sortable YYYYMM numeric key from exam slug/title.
 * Supports formats like `jlpt-n3-2025-07`, `Tháng 07/2024`, `2018-official`, `2010–2011`.
 */
function extractExamChronoKey(exam: ExamListItemDto): number {
  const slug = exam.slug ?? '';
  const title = exam.title ?? '';

  // 1. Slug pattern YYYY-MM (avoid matching year ranges like 2010-2011)
  const slugYm = SLUG_YM_RE.exec(slug);
  if (slugYm) {
    return Number(slugYm[1]) * 100 + Number(slugYm[2]);
  }

  // 2. Title pattern "Tháng 07/2024" or "07/2024"
  const titleMy = TITLE_MY_RE.exec(title);
  if (titleMy) {
    return Number(titleMy[2]) * 100 + Number(titleMy[1]);
  }

  // 3. Title pattern "2024-07" or "2024/07"
  const titleYm = TITLE_YM_RE.exec(title);
  if (titleYm) {
    return Number(titleYm[1]) * 100 + Number(titleYm[2]);
  }

  // 4. Year-only fallback (take latest year if range such as 2010-2011)
  const combined = `${slug} ${title}`;
  YEAR_RE.lastIndex = 0;
  let maxYear = 0;
  let match: RegExpExecArray | null;
  while ((match = YEAR_RE.exec(combined)) !== null) {
    const yr = Number(match[1]);
    if (yr > maxYear) maxYear = yr;
  }
  if (maxYear > 0) {
    return maxYear * 100;
  }

  return 0;
}

interface PreparedExamSection {
  key: string | number;
  label: string;
  metaText: string;
}

interface ExamIndexedMeta {
  exam: ExamListItemDto;
  chronoKey: number;
  levelRank: number;
  hasAudio: boolean;
  sectionCount: number;
  totalQuestions: number;
  preparedSections: PreparedExamSection[];
}

const examMetaCache = new WeakMap<ExamListItemDto, ExamIndexedMeta>();
const examHaystackCache = new WeakMap<ExamListItemDto, string>();

function getExamIndexedMeta(exam: ExamListItemDto): ExamIndexedMeta {
  let cached = examMetaCache.get(exam);
  if (cached) return cached;

  const sections = exam.sections ?? [];
  const sortedSections =
    sections.length > 1 ? [...sections].sort((a, b) => a.sortOrder - b.sortOrder) : sections;

  let sectionQuestionSum = 0;
  let hasAudio = false;
  const preparedSections: PreparedExamSection[] = sortedSections.map((sec, idx) => {
    const qCount = sec.questionCount ?? 0;
    sectionQuestionSum += qCount;
    if (!hasAudio && sec.sectionType === 'listening' && Boolean(sec.sectionAudioUrl)) {
      hasAudio = true;
    }
    return {
      key: sec.id || idx,
      label: sec.title.replace(SECTION_PREFIX_RE, ''),
      metaText:
        typeof sec.questionCount === 'number' && sec.questionCount > 0
          ? `${sec.durationMinutes}p · ${sec.questionCount}c`
          : `${sec.durationMinutes}p`,
    };
  });

  cached = {
    exam,
    chronoKey: extractExamChronoKey(exam),
    levelRank: LEVEL_RANK[exam.jlptLevel] ?? 99,
    hasAudio,
    sectionCount: sortedSections.length || 3,
    totalQuestions: exam.questionCount ?? sectionQuestionSum,
    preparedSections,
  };
  examMetaCache.set(exam, cached);
  return cached;
}

function getExamSearchHaystack(exam: ExamListItemDto, chronoKey: number): string {
  let cached = examHaystackCache.get(exam);
  if (cached !== undefined) return cached;

  const parts: string[] = [
    normalizeSearchText(exam.title ?? ''),
    normalizeSearchText(exam.slug ?? ''),
    (exam.jlptLevel ?? '').toLowerCase(),
  ];

  if (chronoKey > 0) {
    const year = Math.floor(chronoKey / 100);
    const month = chronoKey % 100;
    if (month > 0) {
      const mm = String(month).padStart(2, '0');
      parts.push(`${year}-${mm}`, `${mm}/${year}`, `${month}/${year}`, `thang ${month}`);
    } else {
      parts.push(String(year));
    }
  }

  cached = parts.join(' ');
  examHaystackCache.set(exam, cached);
  return cached;
}

function levelBannerAccent(level?: string | null): string {
  switch (level) {
    case 'N5':
      return 'bg-[#D1FAE5] text-[#065F46] dark:bg-emerald-950/60 dark:text-emerald-300';
    case 'N4':
      return 'bg-[#E0F2FE] text-[#075985] dark:bg-sky-950/60 dark:text-sky-300';
    case 'N3':
      return 'bg-[#FACC15] text-[#1E293B]';
    case 'N2':
      return 'bg-[#FDA4AF] text-[#881337] dark:bg-rose-950/60 dark:text-rose-300';
    default:
      return 'bg-[#FBF2D5] text-[#1E293B] dark:bg-[#2D2516] dark:text-[#F3EFE6]';
  }
}

function formatAttemptDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return ATTEMPT_DATE_FORMATTER.format(d);
}

const ExamCard = memo(function ExamCard({
  meta,
  mode,
  onModeChange,
  inProgressAttempt,
  latestSubmittedAttempt,
}: {
  meta: ExamIndexedMeta;
  mode: ExamMode;
  onModeChange: (examId: string, next: ExamMode) => void;
  inProgressAttempt?: ExamMyAttemptDto | { id: string; mode: string; status: string } | null;
  latestSubmittedAttempt?:
    | ExamMyAttemptDto
    | { id: string; totalScore?: number | null; isPassed?: boolean | null; status: string }
    | null;
}) {
  const { exam, hasAudio, sectionCount, totalQuestions, preparedSections } = meta;
  const encodedId = encodeURIComponent(exam.id);
  const startHref = `/exams/${encodedId}/take?mode=${mode}`;
  const resumeHref = inProgressAttempt
    ? `/exams/${encodedId}/take?mode=${
        inProgressAttempt.mode === 'practice' ? 'practice' : 'strict'
      }`
    : startHref;
  const restartHref = `/exams/${encodedId}/take?mode=${mode}&restart=1`;

  return (
    <article className="kf-card kf-shadow kf-cv-card kf-card-interactive flex min-w-0 flex-col justify-between overflow-hidden">
      <div className="min-w-0">
        {/* Editorial Level Banner */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-b-[1.5px] border-[#1E293B] px-4 py-3 sm:px-5 dark:border-[#5C5349] ${levelBannerAccent(
            exam.jlptLevel,
          )}`}
        >
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <JlptBadge level={exam.jlptLevel} prefix="JLPT " className="bg-white dark:bg-[#1D1A17]" />
            {hasAudio && (
              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#1E293B] bg-white/90 px-2 py-0.5 text-[11px] font-extrabold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17]/90 dark:text-[#F3EFE6]">
                <Headphones className="h-3 w-3 shrink-0" />
                Có Audio Nghe
              </span>
            )}
          </div>
          <span className="shrink-0 whitespace-nowrap text-xs font-extrabold tracking-tight uppercase opacity-90">
            {sectionCount} Phần thi
          </span>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5">
          <h2 className="break-words text-base font-extrabold leading-snug text-[#1E293B] sm:text-lg dark:text-[#F3EFE6]">
            {exam.title}
          </h2>

          {/* Meta Pills */}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
            <span className="inline-flex items-center gap-1 rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-1 text-[#1E293B] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#F3EFE6]">
              <ListChecks className="h-3.5 w-3.5 shrink-0 text-[#0369A1] dark:text-sky-400" />
              {totalQuestions} câu hỏi
            </span>
            <span className="inline-flex items-center gap-1 rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-1 text-[#1E293B] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#F3EFE6]">
              <Clock className="h-3.5 w-3.5 shrink-0 text-[#B45309] dark:text-amber-400" />
              {exam.totalDurationMinutes} phút
            </span>
          </div>

          {/* Pass Criteria */}
          <p className="mt-3 flex items-start gap-1.5 rounded-xl border border-[#E7E0CC] bg-[#FEF9E7] px-3 py-2 text-xs font-bold leading-relaxed text-[#92400E] dark:border-amber-700/50 dark:bg-[#2D2516] dark:text-amber-300">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B45309] dark:text-amber-400" />
            <span className="min-w-0 break-words">
              {exam.jlptLevel === 'N4' || exam.jlptLevel === 'N5'
                ? `Tổng >= ${exam.passTotalScore}/180 · Ngôn ngữ+Đọc >= ${exam.passSectionMinScore * 2}/120 · Nghe >= ${exam.passSectionMinScore}/60`
                : `Tổng >= ${exam.passTotalScore}/180 · Điểm liệt >= ${exam.passSectionMinScore}/60`}
            </span>
          </p>

          {/* 3-Section Summary */}
          <ul className="mt-3.5 space-y-1.5">
            {preparedSections.map((sec, idx) => (
              <li
                key={sec.key}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#EFE8D5] bg-[#FCF9F0] px-3 py-1.5 text-xs dark:border-[#36302A] dark:bg-[#26221E]"
              >
                <span className="min-w-0 truncate font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                  <strong className="mr-1.5 font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                    P{idx + 1}
                  </strong>
                  {sec.label}
                </span>
                <span className="shrink-0 whitespace-nowrap font-bold text-[#1E293B] tabular-nums dark:text-[#F3EFE6]">
                  {sec.metaText}
                </span>
              </li>
            ))}
          </ul>

          {/* Mode Toggle */}
          <div className="mt-4">
            <div className="mb-1.5 text-[11px] font-extrabold tracking-wide text-[#57534E] uppercase dark:text-[#B5AEA4]">
              Chế độ làm bài
            </div>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border-[1.25px] border-[#1E293B] bg-[#FCF9F0] p-1 dark:border-[#5C5349] dark:bg-[#26221E]">
              <button
                type="button"
                onClick={() => onModeChange(exam.id, 'strict')}
                className={`min-h-[40px] rounded-lg px-2 py-1.5 text-center text-[11px] font-extrabold leading-tight transition-[background-color,border-color,color] duration-150 sm:min-h-0 sm:px-2.5 sm:text-xs ${
                  mode === 'strict'
                    ? 'border border-[#1E293B] bg-[#1E293B] text-white dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                    : 'text-[#57534E] hover:bg-[#FBF2D5] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]'
                }`}
              >
                Thi thật (Strict)
              </button>
              <button
                type="button"
                onClick={() => onModeChange(exam.id, 'practice')}
                className={`min-h-[40px] rounded-lg px-2 py-1.5 text-center text-[11px] font-extrabold leading-tight transition-[background-color,border-color,color] duration-150 sm:min-h-0 sm:px-2.5 sm:text-xs ${
                  mode === 'practice'
                    ? 'border border-[#1E293B] bg-[#FACC15] text-[#1E293B] dark:border-[#5C5349]'
                    : 'text-[#57534E] hover:bg-[#FBF2D5] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]'
                }`}
              >
                Luyện tập (Practice)
              </button>
            </div>
          </div>

          {/* Latest Attempt Strip if Submitted */}
          {latestSubmittedAttempt && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7E0CC] bg-white px-3 py-2 text-xs dark:border-[#36302A] dark:bg-[#26221E]">
              <span className="inline-flex items-center gap-1.5 font-bold text-[#1E293B] tabular-nums dark:text-[#F3EFE6]">
                {latestSubmittedAttempt.isPassed ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#059669] dark:text-emerald-400" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-[#DC2626] dark:text-red-400" />
                )}
                Gần nhất: {latestSubmittedAttempt.totalScore ?? 0}/180
              </span>
              <Link
                href={`/exams/attempts/${encodeURIComponent(latestSubmittedAttempt.id)}`}
                className="shrink-0 font-extrabold text-[#0369A1] underline underline-offset-2 hover:text-[#1E293B] dark:text-sky-400 dark:hover:text-[#F3EFE6]"
              >
                Xem phân tích
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Footer CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE8D5] bg-[#FCF9F0]/80 px-4 py-3.5 sm:px-5 dark:border-[#36302A] dark:bg-[#26221E]/70">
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
              Thi mới
            </Link>
          </>
        ) : (
          <Link
            href={startHref}
            className="kf-btn-ink inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-extrabold"
          >
            <Play className="h-4 w-4 shrink-0 fill-current" />
            Bắt đầu thi
            <ArrowRight className="h-4 w-4 shrink-0" />
          </Link>
        )}
      </div>
    </article>
  );
});

interface FormattedAttemptRow {
  id: string;
  isSubmitted: boolean;
  isPassed: boolean;
  failedSectionMin: boolean;
  attemptLevel: string;
  attemptTitle: string;
  isStrict: boolean;
  modeLabel: string;
  formattedDate: string;
  totalScore: number;
  sectionsScoreText: string;
  mobileProgressText: string;
  desktopProgressText: string;
  actionHref: string;
  actionLabel: string;
}

const ExamHistorySection = memo(function ExamHistorySection({
  isLoading,
  totalAttempts,
  paginatedAttempts,
  safeAttemptsPage,
  totalAttemptPages,
  onPageChange,
}: {
  isLoading: boolean;
  totalAttempts: number;
  paginatedAttempts: ExamMyAttemptDto[];
  safeAttemptsPage: number;
  totalAttemptPages: number;
  onPageChange: (nextPage: number) => void;
}) {
  const formattedRows = useMemo<FormattedAttemptRow[]>(
    () =>
      paginatedAttempts.map((att) => {
        const isSubmitted = att.status === 'submitted';
        const isStrict = att.mode === 'strict';
        const hasCounts =
          typeof att.answeredCount === 'number' &&
          typeof att.questionCount === 'number' &&
          att.questionCount > 0;
        const sectionsScoreText = `${att.scoreSection1 ?? 0} · ${att.scoreSection2 ?? 0} · ${
          att.scoreSection3 ?? 0
        }`;
        return {
          id: att.id,
          isSubmitted,
          isPassed: Boolean(att.isPassed),
          failedSectionMin: Boolean(att.failedSectionMin),
          attemptLevel: att.jlptLevel ?? att.exam?.jlptLevel ?? 'N3',
          attemptTitle: att.examTitle ?? att.exam?.title ?? 'Đề thi thử JLPT',
          isStrict,
          modeLabel: isStrict ? 'Strict' : 'Practice',
          formattedDate: formatAttemptDate(att.submittedAt || att.startedAt),
          totalScore: att.totalScore ?? 0,
          sectionsScoreText,
          mobileProgressText: hasCounts
            ? `Đã làm ${att.answeredCount}/${att.questionCount} câu`
            : 'Đang làm...',
          desktopProgressText: hasCounts
            ? `Đã làm ${att.answeredCount}/${att.questionCount}`
            : 'Đang làm...',
          actionHref: isSubmitted
            ? `/exams/attempts/${encodeURIComponent(att.id)}`
            : `/exams/${encodeURIComponent(att.examId)}/take?mode=${
                att.mode === 'practice' ? 'practice' : 'strict'
              }`,
          actionLabel: isSubmitted ? 'Xem kết quả' : 'Làm tiếp',
        };
      }),
    [paginatedAttempts],
  );

  return (
    <section id="exam-history-top" className="mt-10 min-w-0 scroll-mt-24 sm:mt-12">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#1E293B] sm:text-xl dark:text-[#F3EFE6]">
          <History className="h-5 w-5 shrink-0 text-[#B45309] dark:text-amber-400" />
          Lịch sử làm bài gần đây
        </h2>
        <span className="text-xs font-bold text-[#57534E] tabular-nums dark:text-[#B5AEA4]">
          {totalAttempts} lượt thi
        </span>
      </div>

      {isLoading ? (
        <div className="h-36 animate-pulse rounded-2xl border-[1.5px] border-[#E7E0CC] bg-white dark:border-[#36302A] dark:bg-[#2F2A24]" />
      ) : totalAttempts === 0 ? (
        <div className="kf-card bg-white p-6 text-center text-sm text-[#57534E] dark:bg-[#1D1A17] dark:text-[#B5AEA4]">
          Bạn chưa có lượt thi thử nào. Chọn một đề phía trên để bắt đầu kiểm tra năng lực JLPT!
        </div>
      ) : (
        <>
          {/* Mobile Stacked Attempt Cards (< md) */}
          <div className="space-y-3 md:hidden">
            {formattedRows.map((row) => (
              <article key={row.id} className="kf-card kf-cv-card min-w-0 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    <JlptBadge level={row.attemptLevel} className="mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <h3 className="break-words text-sm font-extrabold leading-snug text-[#1E293B] dark:text-[#F3EFE6]">
                        {row.attemptTitle}
                      </h3>
                      <p className="mt-0.5 text-[11px] font-medium text-[#57534E] tabular-nums dark:text-[#B5AEA4]">
                        {row.formattedDate}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-extrabold ${
                      row.isStrict
                        ? 'border-[#1E293B] bg-[#1E293B] text-white dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                        : 'border-[#1E293B] bg-[#FEF3C7] text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300'
                    }`}
                  >
                    {row.modeLabel}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EFE8D5] bg-[#FCF9F0] px-3 py-2 dark:border-[#36302A] dark:bg-[#26221E]">
                  {row.isSubmitted ? (
                    <div className="flex items-baseline gap-1 tabular-nums">
                      <span className="text-lg font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                        {row.totalScore}
                      </span>
                      <span className="text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                        /180
                      </span>
                      <span className="ml-1.5 text-[11px] font-bold text-[#57534E] dark:text-[#B5AEA4]">
                        ({row.sectionsScoreText})
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs font-bold text-[#57534E] tabular-nums dark:text-[#B5AEA4]">
                      {row.mobileProgressText}
                    </span>
                  )}

                  {row.isSubmitted ? (
                    row.isPassed ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#059669] bg-[#D1FAE5] px-2.5 py-0.5 text-xs font-extrabold text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                        <Award className="h-3.5 w-3.5 shrink-0" />
                        ĐẠT
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2.5 py-0.5 text-xs font-extrabold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
                        <XCircle className="h-3.5 w-3.5 shrink-0" />
                        {row.failedSectionMin ? 'KHÔNG ĐẠT (Liệt)' : 'KHÔNG ĐẠT'}
                      </span>
                    )
                  ) : (
                    <span className="inline-flex rounded-full border border-[#B45309] bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-extrabold text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300">
                      Đang làm dở
                    </span>
                  )}
                </div>

                <Link
                  href={row.actionHref}
                  className={`mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] px-3 py-2 text-xs font-extrabold transition-colors duration-150 dark:border-[#5C5349] ${
                    row.isSubmitted
                      ? 'bg-white text-[#1E293B] hover:bg-[#FBF2D5] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                      : 'bg-[#FACC15] text-[#1E293B] hover:bg-[#FDE047]'
                  }`}
                >
                  {row.actionLabel}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </article>
            ))}
          </div>

          {/* Tablet & Desktop Table (>= md) */}
          <div className="kf-card hidden min-w-0 overflow-hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b-[1.5px] border-[#1E293B] bg-[#FBF2D5] text-xs font-extrabold text-[#1E293B] uppercase dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#F3EFE6]">
                    <th className="px-4 py-3">Đề thi</th>
                    <th className="px-4 py-3">Chế độ</th>
                    <th className="px-4 py-3">Điểm 3 phần</th>
                    <th className="px-4 py-3">Tổng điểm</th>
                    <th className="px-4 py-3">Kết quả</th>
                    <th className="px-4 py-3">Thời gian</th>
                    <th className="px-4 py-3 text-right">Chi tiết</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE8D5] dark:divide-[#36302A]">
                  {formattedRows.map((row) => (
                    <tr key={row.id} className="hover:bg-[#FCF9F0] dark:hover:bg-[#2F2A24]">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <JlptBadge level={row.attemptLevel} />
                          <span className="font-bold text-[#1E293B] dark:text-[#F3EFE6]">
                            {row.attemptTitle}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-extrabold ${
                            row.isStrict
                              ? 'border-[#1E293B] bg-[#1E293B] text-white dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                              : 'border-[#1E293B] bg-[#FEF3C7] text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300'
                          }`}
                        >
                          {row.modeLabel}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs font-bold text-[#57534E] tabular-nums dark:text-[#B5AEA4]">
                        {row.isSubmitted ? row.sectionsScoreText : row.desktopProgressText}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums">
                        {row.isSubmitted ? (
                          <span className="text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                            {row.totalScore}
                            <span className="text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                              /180
                            </span>
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-[#A8A29E] dark:text-[#8E867B]">
                            —
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        {row.isSubmitted ? (
                          row.isPassed ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#059669] bg-[#D1FAE5] px-2.5 py-0.5 text-xs font-extrabold text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                              <Award className="h-3.5 w-3.5" />
                              ĐẠT
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2.5 py-0.5 text-xs font-extrabold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
                              <XCircle className="h-3.5 w-3.5" />
                              {row.failedSectionMin ? 'KHÔNG ĐẠT (Liệt)' : 'KHÔNG ĐẠT'}
                            </span>
                          )
                        ) : (
                          <span className="inline-flex rounded-full border border-[#B45309] bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-extrabold text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300">
                            Đang làm dở
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs font-medium text-[#57534E] tabular-nums dark:text-[#B5AEA4]">
                        {row.formattedDate}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <Link
                          href={row.actionHref}
                          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-colors duration-150 dark:border-[#5C5349] ${
                            row.isSubmitted
                              ? 'bg-white text-[#1E293B] hover:bg-[#FBF2D5] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                              : 'bg-[#FACC15] text-[#1E293B] hover:bg-[#FDE047]'
                          }`}
                        >
                          {row.actionLabel}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <PaginationBar
            compact
            currentPage={safeAttemptsPage}
            totalPages={totalAttemptPages}
            totalItems={totalAttempts}
            pageSize={ATTEMPTS_PAGE_SIZE}
            itemLabel="lượt thi"
            onPageChange={onPageChange}
            scrollTargetId="exam-history-top"
            className="mt-4"
          />
        </>
      )}
    </section>
  );
});

function ExamHubFallback() {
  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-6 h-52 animate-pulse rounded-2xl border-[1.5px] border-[#E7E0CC] bg-[#FBF2D5] sm:mb-8 dark:border-[#36302A] dark:bg-[#26221E]" />
        <div className="mb-6 h-40 animate-pulse rounded-2xl border-[1.5px] border-[#E7E0CC] bg-white dark:border-[#36302A] dark:bg-[#2F2A24]" />
        <div className="grid gap-5 sm:gap-6 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-80 animate-pulse rounded-2xl border-[1.5px] border-[#E7E0CC] bg-white dark:border-[#36302A] dark:bg-[#2F2A24]"
            />
          ))}
        </div>
      </main>
    </div>
  );
}

function ExamHubContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const levelParam = searchParams.get('level');
  const pageParam = searchParams.get('page');

  const [selectedLevel, setSelectedLevel] = useState<ExamLevelFilter>(() =>
    parseLevelParam(levelParam),
  );
  const [currentPage, setCurrentPage] = useState<number>(() =>
    parsePositivePageParam(pageParam),
  );
  const [pageSize, setPageSize] = useState<number>(DEFAULT_EXAMS_PAGE_SIZE);
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [hasAudioOnly, setHasAudioOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState<ExamStatusFilter>('all');
  const [sortBy, setSortBy] = useState<ExamSortKey>('newest');
  const [attemptsPage, setAttemptsPage] = useState<number>(1);

  const [globalMode, setGlobalMode] = useState<ExamMode>('strict');
  const [cardModeOverrides, setCardModeOverrides] = useState<Record<string, ExamMode>>({});

  // Sync URL query params into local state on browser Back/Forward navigation
  const prevParamsRef = useRef({ level: levelParam, page: pageParam });
  useEffect(() => {
    if (prevParamsRef.current.level !== levelParam) {
      prevParamsRef.current.level = levelParam;
      const parsedLevel = parseLevelParam(levelParam);
      setSelectedLevel((prev) => (prev === parsedLevel ? prev : parsedLevel));
    }
    if (prevParamsRef.current.page !== pageParam) {
      prevParamsRef.current.page = pageParam;
      const parsedPage = parsePositivePageParam(pageParam);
      setCurrentPage((prev) => (prev === parsedPage ? prev : parsedPage));
    }
  }, [levelParam, pageParam]);

  const syncUrl = useCallback(
    (nextLevel: ExamLevelFilter, nextPage: number) => {
      const params = new URLSearchParams(searchParams.toString());
      if (nextLevel === 'ALL') {
        params.delete('level');
      } else {
        params.set('level', nextLevel);
      }
      if (nextPage <= 1) {
        params.delete('page');
      } else {
        params.set('page', String(nextPage));
      }
      const qs = params.toString();
      const target = qs ? `${pathname}?${qs}` : pathname;
      const currentQs = searchParams.toString();
      const current = currentQs ? `${pathname}?${currentQs}` : pathname;
      if (target !== current) {
        router.replace(target, { scroll: false });
      }
    },
    [pathname, router, searchParams],
  );

  // Fetch all exams once so level counts are exact and filtering/paging is instant
  const examsQuery = useQuery({
    queryKey: ['exams', 'list', 'ALL'],
    queryFn: () => examsApi.getExams({ level: 'ALL' }),
    staleTime: 5 * 60_000,
  });

  const attemptsQuery = useQuery({
    queryKey: ['exams', 'my-attempts'],
    queryFn: () => examsApi.getMyAttempts(),
    staleTime: 2 * 60_000,
  });

  const allExams = examsQuery.data ?? EMPTY_EXAMS;
  const attempts = attemptsQuery.data ?? EMPTY_ATTEMPTS;

  const handleCardModeChange = useCallback((examId: string, next: ExamMode) => {
    setCardModeOverrides((prev) => ({ ...prev, [examId]: next }));
  }, []);

  const { attemptByExamMap, submittedCount, passedCount } = useMemo(() => {
    const inProgress = new Map<string, ExamMyAttemptDto>();
    const latestSubmitted = new Map<string, ExamMyAttemptDto>();
    let submitted = 0;
    let passed = 0;

    for (const att of attempts) {
      if (att.status === 'in_progress' && !inProgress.has(att.examId)) {
        inProgress.set(att.examId, att);
      }
      if (att.status === 'submitted') {
        submitted += 1;
        if (att.isPassed) passed += 1;
        if (!latestSubmitted.has(att.examId)) {
          latestSubmitted.set(att.examId, att);
        }
      }
    }
    return {
      attemptByExamMap: { inProgress, latestSubmitted },
      submittedCount: submitted,
      passedCount: passed,
    };
  }, [attempts]);

  // Precompute lightweight metadata per exam once (cached per object via WeakMap; search haystack built lazily)
  const indexedExams = useMemo(
    () => allExams.map((exam) => getExamIndexedMeta(exam)),
    [allExams],
  );

  // Exact counts for level tabs across full catalog
  const levelCounts = useMemo(() => {
    const counts: Record<ExamLevelFilter, number> = {
      ALL: allExams.length,
      N5: 0,
      N4: 0,
      N3: 0,
      N2: 0,
    };
    for (const exam of allExams) {
      if (
        exam.jlptLevel === 'N5' ||
        exam.jlptLevel === 'N4' ||
        exam.jlptLevel === 'N3' ||
        exam.jlptLevel === 'N2'
      ) {
        counts[exam.jlptLevel] += 1;
      }
    }
    return counts;
  }, [allExams]);

  // Count exams with listening audio in the selected level scope
  const audioCount = useMemo(() => {
    let count = 0;
    for (const item of indexedExams) {
      if (selectedLevel !== 'ALL' && item.exam.jlptLevel !== selectedLevel) continue;
      if (item.hasAudio) count += 1;
    }
    return count;
  }, [indexedExams, selectedLevel]);

  const filteredExams = useMemo(() => {
    const trimmedSearch = deferredSearch.trim();
    const queryTokens = trimmedSearch
      ? normalizeSearchText(trimmedSearch).split(/\s+/).filter(Boolean)
      : [];

    const matched: ExamIndexedMeta[] = [];
    for (let i = 0; i < indexedExams.length; i += 1) {
      const item = indexedExams[i];
      const { exam, chronoKey, hasAudio } = item;

      if (selectedLevel !== 'ALL' && exam.jlptLevel !== selectedLevel) {
        continue;
      }
      if (hasAudioOnly && !hasAudio) {
        continue;
      }
      if (statusFilter !== 'all') {
        const inProgress =
          exam.inProgressAttempt ??
          (exam.latestAttempt?.status === 'in_progress' ? exam.latestAttempt : null) ??
          attemptByExamMap.inProgress.get(exam.id) ??
          null;
        const latestSub =
          (exam.latestAttempt?.status === 'submitted' ? exam.latestAttempt : null) ??
          attemptByExamMap.latestSubmitted.get(exam.id) ??
          null;

        if (statusFilter === 'in_progress' && !inProgress) continue;
        if (statusFilter === 'submitted' && !latestSub) continue;
        if (statusFilter === 'unstarted' && (inProgress || latestSub)) continue;
      }
      if (queryTokens.length > 0) {
        const searchHaystack = getExamSearchHaystack(exam, chronoKey);
        let allTokensMatch = true;
        for (let t = 0; t < queryTokens.length; t += 1) {
          if (!searchHaystack.includes(queryTokens[t])) {
            allTokensMatch = false;
            break;
          }
        }
        if (!allTokensMatch) continue;
      }
      matched.push(item);
    }

    matched.sort((a, b) => {
      if (sortBy === 'newest') {
        if (b.chronoKey !== a.chronoKey) return b.chronoKey - a.chronoKey;
        if (a.levelRank !== b.levelRank) return a.levelRank - b.levelRank;
        return VI_COLLATOR.compare(a.exam.title, b.exam.title);
      }
      if (sortBy === 'oldest') {
        const keyA = a.chronoKey || Number.MAX_SAFE_INTEGER;
        const keyB = b.chronoKey || Number.MAX_SAFE_INTEGER;
        if (keyA !== keyB) return keyA - keyB;
        if (a.levelRank !== b.levelRank) return a.levelRank - b.levelRank;
        return VI_COLLATOR.compare(a.exam.title, b.exam.title);
      }
      // 'level': N5 -> N4 -> N3 -> N2, newest first inside each level
      if (a.levelRank !== b.levelRank) return a.levelRank - b.levelRank;
      if (b.chronoKey !== a.chronoKey) return b.chronoKey - a.chronoKey;
      return VI_COLLATOR.compare(a.exam.title, b.exam.title);
    });

    return matched;
  }, [
    attemptByExamMap.inProgress,
    attemptByExamMap.latestSubmitted,
    deferredSearch,
    hasAudioOnly,
    indexedExams,
    selectedLevel,
    sortBy,
    statusFilter,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredExams.length / pageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

  // Clamp out-of-bounds page once data is available
  useEffect(() => {
    if (!examsQuery.isSuccess) return;
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
      syncUrl(selectedLevel, totalPages);
    }
  }, [currentPage, examsQuery.isSuccess, selectedLevel, syncUrl, totalPages]);

  const paginatedExams = useMemo(() => {
    const startIdx = (safeCurrentPage - 1) * pageSize;
    return filteredExams.slice(startIdx, startIdx + pageSize);
  }, [filteredExams, pageSize, safeCurrentPage]);

  const pageRangeStart =
    filteredExams.length === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1;
  const pageRangeEnd = Math.min(filteredExams.length, safeCurrentPage * pageSize);

  const hasActiveFilters =
    selectedLevel !== 'ALL' ||
    searchQuery.trim().length > 0 ||
    hasAudioOnly ||
    statusFilter !== 'all' ||
    sortBy !== 'newest';

  const handleLevelChange = useCallback(
    (nextLevel: ExamLevelFilter) => {
      setSelectedLevel(nextLevel);
      setCurrentPage(1);
      syncUrl(nextLevel, 1);
    },
    [syncUrl],
  );

  const handleSearchChange = useCallback(
    (nextValue: string) => {
      setSearchQuery(nextValue);
      if (currentPage !== 1) {
        setCurrentPage(1);
        syncUrl(selectedLevel, 1);
      }
    },
    [currentPage, selectedLevel, syncUrl],
  );

  const handleToggleAudio = useCallback(() => {
    setHasAudioOnly((prev) => !prev);
    setCurrentPage(1);
    syncUrl(selectedLevel, 1);
  }, [selectedLevel, syncUrl]);

  const handleStatusChange = useCallback(
    (nextStatus: ExamStatusFilter) => {
      setStatusFilter(nextStatus);
      setCurrentPage(1);
      syncUrl(selectedLevel, 1);
    },
    [selectedLevel, syncUrl],
  );

  const handleSortChange = useCallback(
    (nextSort: ExamSortKey) => {
      setSortBy(nextSort);
      setCurrentPage(1);
      syncUrl(selectedLevel, 1);
    },
    [selectedLevel, syncUrl],
  );

  const handlePageSizeChange = useCallback(
    (nextSize: number) => {
      setPageSize(nextSize);
      setCurrentPage(1);
      syncUrl(selectedLevel, 1);
    },
    [selectedLevel, syncUrl],
  );

  const handlePageChange = useCallback(
    (nextPage: number) => {
      setCurrentPage(nextPage);
      syncUrl(selectedLevel, nextPage);
    },
    [selectedLevel, syncUrl],
  );

  const handleResetFilters = useCallback(() => {
    setSelectedLevel('ALL');
    setSearchQuery('');
    setHasAudioOnly(false);
    setStatusFilter('all');
    setSortBy('newest');
    setCurrentPage(1);
    syncUrl('ALL', 1);
  }, [syncUrl]);

  // Attempts pagination (6 lượt / trang)
  const totalAttemptPages = Math.max(1, Math.ceil(attempts.length / ATTEMPTS_PAGE_SIZE));
  const safeAttemptsPage = Math.min(Math.max(1, attemptsPage), totalAttemptPages);

  useEffect(() => {
    if (attemptsPage > totalAttemptPages) {
      setAttemptsPage(totalAttemptPages);
    }
  }, [attemptsPage, totalAttemptPages]);

  const paginatedAttempts = useMemo(() => {
    const startIdx = (safeAttemptsPage - 1) * ATTEMPTS_PAGE_SIZE;
    return attempts.slice(startIdx, startIdx + ATTEMPTS_PAGE_SIZE);
  }, [attempts, safeAttemptsPage]);

  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {/* Hero Header */}
        <section className="kf-card kf-shadow mb-6 overflow-hidden bg-[#FBF2D5] p-4 sm:mb-8 sm:p-6 lg:p-8 dark:bg-[#2D2516]">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center lg:gap-6">
            <div className="min-w-0 max-w-2xl">
              <span className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-[#FACC15] px-3 py-1 text-[11px] font-extrabold text-[#1E293B] sm:text-xs dark:border-[#5C5349]">
                <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />
                <span>JLPT MOCK EXAM ENGINE · N5–N2</span>
              </span>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-4xl dark:text-[#F3EFE6]">
                Phòng Thi Thử JLPT Chuẩn Đề Thật
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                Luyện đề chuẩn JLPT N5–N2 (Từ vựng/Kanji · Ngữ pháp/Đọc hiểu · Nghe hiểu), tự động
                chấm thang <strong className="text-[#1E293B] dark:text-[#F3EFE6]">180 điểm</strong> kèm kiểm tra{' '}
                <strong className="text-[#DC2626] dark:text-red-400">điểm liệt chuẩn JLPT</strong> và đưa câu sai vào
                bộ thẻ <strong className="text-[#1E293B] dark:text-[#F3EFE6]">FSRS-5</strong> chỉ với 1 click.
              </p>
            </div>

            {/* Quick Stats + Default Mode */}
            <div className="flex w-full min-w-0 flex-col gap-3 lg:w-auto lg:min-w-[290px]">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 sm:px-4 sm:py-3 dark:border-[#5C5349] dark:bg-[#1D1A17]">
                  <div className="text-[11px] font-bold text-[#57534E] dark:text-[#B5AEA4]">
                    Lượt đã nộp
                  </div>
                  <div className="mt-0.5 text-xl font-extrabold text-[#1E293B] tabular-nums sm:text-2xl dark:text-[#F3EFE6]">
                    {submittedCount}
                  </div>
                </div>
                <div className="rounded-2xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] px-3.5 py-2.5 sm:px-4 sm:py-3 dark:border-emerald-700/60 dark:bg-emerald-950/50">
                  <div className="text-[11px] font-bold text-[#065F46] dark:text-emerald-300">
                    Số lần ĐẠT
                  </div>
                  <div className="mt-0.5 text-xl font-extrabold text-[#065F46] tabular-nums sm:text-2xl dark:text-emerald-300">
                    {passedCount}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-3 dark:border-[#5C5349] dark:bg-[#1D1A17]">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-extrabold text-[#57534E] dark:text-[#B5AEA4]">
                  <span>CHẾ ĐỘ MẶC ĐỊNH</span>
                  <Sparkles className="h-3.5 w-3.5 text-[#B45309] dark:text-amber-400" />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setGlobalMode('strict');
                      setCardModeOverrides({});
                    }}
                    className={`min-h-[40px] rounded-lg border px-2 py-1.5 text-center text-[11px] font-extrabold leading-tight transition-[background-color,border-color,color] duration-150 sm:min-h-0 sm:px-2.5 sm:text-xs ${
                      globalMode === 'strict'
                        ? 'border-[#1E293B] bg-[#1E293B] text-white dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                        : 'border-[#E7E0CC] bg-[#FCF9F0] text-[#57534E] hover:bg-[#FBF2D5] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]'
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
                    className={`min-h-[40px] rounded-lg border px-2 py-1.5 text-center text-[11px] font-extrabold leading-tight transition-[background-color,border-color,color] duration-150 sm:min-h-0 sm:px-2.5 sm:text-xs ${
                      globalMode === 'practice'
                        ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B] dark:border-[#5C5349]'
                        : 'border-[#E7E0CC] bg-[#FCF9F0] text-[#57534E] hover:bg-[#FBF2D5] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]'
                    }`}
                  >
                    Luyện tập (Practice)
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-[#57534E] dark:text-[#B5AEA4]">
                  {globalMode === 'strict'
                    ? 'Băng nghe chỉ phát 1 lần duy nhất như phòng thi thật.'
                    : 'Tự do tua, tạm dừng và chỉnh tốc độ audio 0.85x–1.25x.'}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Exam Catalog Anchor + Search, Filter & Sort Toolbar */}
        <div id="exams-grid-top" className="scroll-mt-24">
          <div className="mb-5 space-y-3 rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-3.5 shadow-[3px_3px_0_#1E293B] sm:mb-6 sm:p-4 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:shadow-[3px_3px_0_#070605]">
            {/* Row 1: Level Chips with exact counts */}
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="mr-0.5 text-[11px] font-extrabold tracking-wider text-[#57534E] uppercase dark:text-[#B5AEA4]">
                Cấp JLPT:
              </span>
              {LEVEL_FILTERS.map((chip) => {
                const active = selectedLevel === chip.key;
                const count = levelCounts[chip.key];
                return (
                  <button
                    key={chip.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleLevelChange(chip.key)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 sm:min-h-0 sm:px-3.5 dark:border-[#5C5349] ${
                      active
                        ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                        : 'bg-[#FCF9F0] text-[#1E293B] hover:bg-[#FBF2D5] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span
                      className={`inline-flex min-w-[20px] justify-center rounded-md px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${
                        active
                          ? 'bg-white/15 text-[#FACC15] dark:bg-[#141210]/15 dark:text-[#92400E]'
                          : 'bg-[#1E293B]/10 text-[#57534E] dark:bg-white/10 dark:text-[#B5AEA4]'
                      }`}
                    >
                      {examsQuery.isLoading ? '…' : count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Row 2: Search input + Sort dropdown */}
            <div className="flex flex-col gap-2.5 border-t border-[#EFE8D5] pt-3 sm:flex-row sm:items-center sm:justify-between dark:border-[#36302A]">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#78716C] dark:text-[#8E867B]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  placeholder="Tìm đề theo năm, tháng hoặc từ khóa... VD: 2025, 2024-07, N3"
                  aria-label="Tìm kiếm đề thi JLPT"
                  className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] py-2 pr-10 pl-9 text-base font-semibold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:min-h-[38px] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B] dark:focus:bg-[#1D1A17]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => handleSearchChange('')}
                    aria-label="Xóa từ khóa tìm kiếm"
                    className="absolute top-1/2 right-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[#78716C] transition-colors duration-150 hover:bg-[#FBF2D5] hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <label
                  htmlFor="exam-sort-select"
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-extrabold text-[#57534E] dark:text-[#B5AEA4]"
                >
                  <ArrowUpDown className="h-3.5 w-3.5 shrink-0" />
                  <span>Sắp xếp:</span>
                </label>
                <select
                  id="exam-sort-select"
                  value={sortBy}
                  onChange={(e) => handleSortChange(e.target.value as ExamSortKey)}
                  className="min-h-[42px] min-w-0 flex-1 rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] px-3 py-1.5 text-base font-extrabold text-[#1E293B] outline-none focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:min-h-[38px] sm:flex-none sm:text-xs dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:focus:bg-[#1D1A17]"
                >
                  <option value="newest">Mới nhất</option>
                  <option value="oldest">Cũ nhất</option>
                  <option value="level">Cấp độ N5 → N2</option>
                </select>
              </div>
            </div>

            {/* Row 3: Quick Filters (Audio toggle + Status filter + Reset) & Status Summary */}
            <div className="flex flex-col gap-2.5 border-t border-[#EFE8D5] pt-3 lg:flex-row lg:items-center lg:justify-between dark:border-[#36302A]">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={handleToggleAudio}
                  aria-pressed={hasAudioOnly}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 sm:min-h-0 dark:border-[#5C5349] ${
                    hasAudioOnly
                      ? 'bg-[#D1FAE5] text-[#065F46] shadow-[2px_2px_0_#1E293B] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300 dark:shadow-[2px_2px_0_#070605]'
                      : 'bg-white text-[#57534E] hover:bg-[#FEF6D8] hover:text-[#1E293B] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]'
                  }`}
                >
                  <Headphones className="h-3.5 w-3.5 shrink-0" />
                  <span>Có Audio Nghe</span>
                  <span className="inline-flex min-w-[20px] justify-center rounded-md bg-black/5 px-1.5 py-0.5 text-[10px] tabular-nums dark:bg-white/10">
                    {examsQuery.isLoading ? '…' : audioCount}
                  </span>
                </button>

                <span
                  className="hidden h-5 w-px bg-[#E7E0CC] sm:inline-block dark:bg-[#36302A]"
                  aria-hidden="true"
                />

                <div
                  role="group"
                  aria-label="Lọc theo trạng thái làm bài"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {STATUS_FILTERS.map((st) => {
                    const active = statusFilter === st.key;
                    return (
                      <button
                        key={st.key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleStatusChange(st.key)}
                        className={`min-h-[38px] rounded-xl border-[1.5px] border-[#1E293B] px-2.5 py-1.5 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 sm:min-h-0 sm:px-3 dark:border-[#5C5349] ${
                          active
                            ? 'bg-[#FACC15] text-[#1E293B] shadow-[2px_2px_0_#1E293B] dark:shadow-[2px_2px_0_#070605]'
                            : 'bg-white text-[#57534E] hover:bg-[#FCF9F0] hover:text-[#1E293B] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]'
                        }`}
                      >
                        {st.label}
                      </button>
                    );
                  })}
                </div>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#1E293B]/35 bg-[#FCF9F0] px-3 py-1.5 text-xs font-extrabold text-[#57534E] transition-colors duration-150 hover:border-[#1E293B] hover:bg-[#FBF2D5] hover:text-[#1E293B] sm:min-h-0 dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:border-[#5C5349] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
                  >
                    <X className="h-3.5 w-3.5 shrink-0" />
                    <span>Xóa lọc</span>
                  </button>
                )}
              </div>

              <div className="text-xs font-bold text-[#57534E] tabular-nums dark:text-[#B5AEA4]">
                {examsQuery.isLoading ? (
                  'Đang tải danh sách đề thi...'
                ) : filteredExams.length === 0 ? (
                  <span>0 đề thi phù hợp</span>
                ) : (
                  <span>
                    Trang{' '}
                    <strong className="font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                      {safeCurrentPage}
                    </strong>{' '}
                    /{' '}
                    <strong className="font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                      {totalPages}
                    </strong>{' '}
                    · Hiển thị{' '}
                    <strong className="font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                      {pageRangeStart}–{pageRangeEnd}
                    </strong>{' '}
                    /{' '}
                    <strong className="font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                      {filteredExams.length}
                    </strong>{' '}
                    đề thi
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Exam Grid */}
          {examsQuery.isLoading ? (
            <div className="grid gap-5 sm:gap-6 md:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-80 animate-pulse rounded-2xl border-[1.5px] border-[#E7E0CC] bg-white dark:border-[#36302A] dark:bg-[#2F2A24]"
                />
              ))}
            </div>
          ) : examsQuery.isError ? (
            <div className="kf-card border-[#DC2626] bg-[#FEE2E2]/40 p-6 text-center dark:border-red-700/60 dark:bg-red-950/40">
              <p className="text-sm font-bold text-[#DC2626] dark:text-red-300">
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
          ) : filteredExams.length === 0 ? (
            <div className="kf-card p-8 text-center sm:p-10">
              <ClipboardCheck className="mx-auto h-10 w-10 text-[#A8A29E] dark:text-[#8E867B]" />
              <h2 className="mt-3 text-lg font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                Không tìm thấy đề thi phù hợp
              </h2>
              <p className="mt-1 text-sm text-[#57534E] dark:text-[#B5AEA4]">
                {allExams.length > 0
                  ? `Thử điều chỉnh từ khóa, trạng thái hoặc xóa bộ lọc để xem toàn bộ ${allExams.length} đề thi JLPT.`
                  : 'Hiện chưa có đề thi nào khả dụng.'}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="kf-btn-ink mt-4 px-5 py-2 text-xs font-extrabold"
                >
                  Xóa lọc &amp; Xem tất cả đề thi
                </button>
              )}
            </div>
          ) : (
            <>
              <section className="grid min-w-0 gap-5 sm:gap-6 md:grid-cols-2 lg:grid-cols-3">
                {paginatedExams.map((meta) => {
                  const { exam } = meta;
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
                      meta={meta}
                      mode={currentMode}
                      onModeChange={handleCardModeChange}
                      inProgressAttempt={inProgress}
                      latestSubmittedAttempt={latestSub}
                    />
                  );
                })}
              </section>

              <PaginationBar
                currentPage={safeCurrentPage}
                totalPages={totalPages}
                totalItems={filteredExams.length}
                pageSize={pageSize}
                itemLabel="đề thi"
                onPageChange={handlePageChange}
                pageSizeOptions={EXAMS_PAGE_SIZE_OPTIONS}
                onPageSizeChange={handlePageSizeChange}
                scrollTargetId="exams-grid-top"
                className="mt-6"
              />
            </>
          )}
        </div>

        {/* Recent Exam History */}
        <ExamHistorySection
          isLoading={attemptsQuery.isLoading}
          totalAttempts={attempts.length}
          paginatedAttempts={paginatedAttempts}
          safeAttemptsPage={safeAttemptsPage}
          totalAttemptPages={totalAttemptPages}
          onPageChange={setAttemptsPage}
        />
      </main>
    </div>
  );
}

export default function ExamsPage() {
  return (
    <RequireAuth>
      <Suspense fallback={<ExamHubFallback />}>
        <ExamHubContent />
      </Suspense>
    </RequireAuth>
  );
}
