'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  BookA,
  BookOpen,
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  FileQuestion,
  Languages,
  Layers,
  Loader2,
  PlayCircle,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { RequireAuth } from '@/components/auth-provider';
import { PaginationBar } from '@/components/pagination-bar';
import { JlptBadge } from '@/components/ui-helpers';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { curriculumApi } from '@/lib/api';
import type { CourseSearchType, LessonSummaryDto, UnitTreeDto } from '@/lib/types';

const UNIT_PAGE_SIZE_OPTIONS = [12, 24];

const SEARCH_TYPE_OPTIONS: { value: CourseSearchType; label: string }[] = [
  { value: 'all', label: 'Tất cả' },
  { value: 'vocab', label: 'Từ vựng' },
  { value: 'grammar', label: 'Ngữ pháp' },
];

function formatLessonTypeBadge(lessonType?: string | null): { label: string; style: string } {
  const normalized = (lessonType || '').trim().toLowerCase();
  switch (normalized) {
    case 'vocab':
    case 'vocabulary':
      return {
        label: 'Từ vựng',
        style:
          'border-[#0284C7]/40 bg-[#E0F2FE] text-[#075985] dark:border-sky-700/60 dark:bg-sky-950/50 dark:text-sky-300',
      };
    case 'grammar':
      return {
        label: 'Ngữ pháp',
        style:
          'border-[#D97706]/40 bg-[#FEF3C7] text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300',
      };
    case 'kanji':
      return {
        label: 'Kanji',
        style:
          'border-[#E11D48]/40 bg-[#FFE4E6] text-[#9F1239] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300',
      };
    case 'mixed':
    default:
      return {
        label: 'Tổng hợp',
        style:
          'border-[#1E293B]/25 bg-[#FBF2D5] text-[#1E293B] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#F3EFE6]',
      };
  }
}

function formatPosLabel(pos?: string | null): string | null {
  if (!pos) return null;
  const raw = pos.trim();
  if (!raw) return null;
  const key = raw.toLowerCase();
  const map: Record<string, string> = {
    noun: 'Danh từ',
    verb: 'Động từ',
    'noun-suru': 'Danh/Động từ',
    'suru-verb': 'Danh/Động từ',
    'i-adj': 'Tính từ -i',
    'adj-i': 'Tính từ -i',
    'na-adj': 'Tính từ -na',
    'adj-na': 'Tính từ -na',
    adverb: 'Phó từ',
    prefix: 'Tiền tố',
    suffix: 'Hậu tố',
    onomatopoeia: 'Tượng thanh/hình',
    expression: 'Biểu đạt',
    conjunction: 'Liên từ',
    particle: 'Trợ từ',
    counter: 'Lượng từ',
    pronoun: 'Đại từ',
  };
  return map[key] ?? raw;
}

function getShortUnitTabLabel(unit: UnitTreeDto, jlptLevel?: string): string {
  const slug = (unit.slug || '').toLowerCase();
  const titleLower = unit.title.toLowerCase();

  if (
    unit.sortOrder === 1 &&
    (titleLower.includes('nền tảng') || titleLower.includes('cốt lõi') || titleLower.includes('cơ bản'))
  ) {
    return `Nền tảng ${jlptLevel || ''}`.trim();
  }
  if (slug.includes('kanji') || titleLower.startsWith('hán tự') || titleLower.startsWith('kanji')) {
    return 'Hán tự (Kanji)';
  }
  if (titleLower.includes('từ vựng') && titleLower.includes('theo chủ đề')) {
    return 'Từ vựng theo chủ đề';
  }
  if (titleLower.includes('từ vựng') && titleLower.includes('tổng hợp')) {
    return 'Từ vựng tổng hợp';
  }
  if (slug.includes('tien-to') || titleLower.includes('tiền tố')) {
    return 'Tiền tố & Hậu tố';
  }
  if (slug.includes('tuong-thanh') || titleLower.includes('tượng thanh')) {
    return 'Tượng thanh – Tượng hình';
  }
  if (titleLower.startsWith('ngữ pháp') && !titleLower.includes('mẫu câu') && !titleLower.includes('sơ cấp')) {
    return 'Ngữ pháp';
  }

  const cleaned = unit.title
    .replace(/^Chương\s*\d+\s*[:：\-–—]\s*/i, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim();
  return cleaned.length > 28 ? `${cleaned.slice(0, 26)}…` : cleaned;
}

interface UnitTotals {
  lessonCount: number;
  completedLessons: number;
  progressPercent: number;
  vocabCount: number;
  grammarCount: number;
  kanjiCount: number;
}

function getUnitTotals(unit: UnitTreeDto): UnitTotals {
  const lessonCount = unit.lessonCount ?? unit.lessons.length;
  const completedLessons =
    unit.completedLessons ?? unit.lessons.filter((l) => l.status === 'completed').length;
  const progressPercent =
    unit.progressPercent ??
    (lessonCount > 0 ? Math.round((completedLessons / lessonCount) * 100) : 0);

  const summedVocab = unit.lessons.reduce((sum, l) => sum + (l.vocabCount ?? 0), 0);
  const summedGrammar = unit.lessons.reduce((sum, l) => sum + (l.grammarCount ?? 0), 0);
  const summedKanji = unit.lessons.reduce((sum, l) => sum + (l.kanjiCount ?? 0), 0);

  return {
    lessonCount,
    completedLessons,
    progressPercent,
    vocabCount: unit.totalVocabCount ?? summedVocab,
    grammarCount: unit.totalGrammarCount ?? summedGrammar,
    kanjiCount: unit.totalKanjiCount ?? summedKanji,
  };
}

function getLessonItemBadges(lesson: LessonSummaryDto): string[] {
  const badges: string[] = [];
  if (typeof lesson.vocabCount === 'number' && lesson.vocabCount > 0) {
    badges.push(`${lesson.vocabCount} từ`);
  }
  if (typeof lesson.grammarCount === 'number' && lesson.grammarCount > 0) {
    badges.push(`${lesson.grammarCount} mẫu ngữ pháp`);
  }
  if (typeof lesson.kanjiCount === 'number' && lesson.kanjiCount > 0) {
    badges.push(`${lesson.kanjiCount} Kanji`);
  }
  if (typeof lesson.quizCount === 'number' && lesson.quizCount > 0) {
    badges.push(`${lesson.quizCount} câu quiz`);
  }
  if (badges.length === 0 && typeof lesson.itemCount === 'number' && lesson.itemCount > 0) {
    badges.push(`${lesson.itemCount} mục học`);
  }
  return badges;
}

interface UnitAccordionCardProps {
  unit: UnitTreeDto;
  unitIndex: number;
  totals: UnitTotals;
  isOpen: boolean;
  currentPage: number;
  pageSize: number;
  onToggle: (unitId: string) => void;
  onPageChange: (unitId: string, page: number) => void;
  onPageSizeChange: (size: number) => void;
}

const UnitAccordionCard = memo(function UnitAccordionCard({
  unit,
  unitIndex,
  totals,
  isOpen,
  currentPage,
  pageSize,
  onToggle,
  onPageChange,
  onPageSizeChange,
}: UnitAccordionCardProps) {
  const panelId = `unit-panel-${unit.id}`;
  const articleId = `unit-${unit.id}`;
  const progressScale = Math.min(1, Math.max(0, totals.progressPercent / 100));

  const totalLessons = unit.lessons.length;
  const totalPages = Math.max(1, Math.ceil(totalLessons / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIdx = (safePage - 1) * pageSize;

  const paginatedLessons = useMemo(
    () => unit.lessons.slice(startIdx, startIdx + pageSize),
    [unit.lessons, startIdx, pageSize],
  );

  const handlePageChange = useCallback(
    (nextPage: number) => {
      onPageChange(unit.id, nextPage);
    },
    [onPageChange, unit.id],
  );

  return (
    <article
      id={articleId}
      className="kf-card kf-shadow min-w-0 scroll-mt-24 overflow-hidden"
    >
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => onToggle(unit.id)}
        className="w-full cursor-pointer select-none bg-[#FEF9E7] px-4 py-4 text-left transition-[background-color] duration-150 hover:bg-[#FBF2D5] sm:px-6 dark:bg-[#2D2516] dark:hover:bg-[#382E1C]"
      >
        <div className="flex items-start justify-between gap-3 sm:gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#92400E] dark:text-[#FBBF24]">
                Chương {unitIndex + 1}
              </span>
              <span className="rounded-full border border-[#1E293B]/25 bg-white px-2 py-0.5 text-[11px] font-extrabold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6]">
                {totals.lessonCount} bài học
              </span>
              {totals.vocabCount > 0 && (
                <span className="rounded-full border border-[#0284C7]/35 bg-[#E0F2FE] px-2 py-0.5 text-[11px] font-extrabold text-[#075985] dark:border-sky-700/60 dark:bg-sky-950/50 dark:text-sky-300">
                  {totals.vocabCount.toLocaleString('vi-VN')} từ vựng
                </span>
              )}
              {totals.grammarCount > 0 && (
                <span className="rounded-full border border-[#D97706]/40 bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-extrabold text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300">
                  {totals.grammarCount.toLocaleString('vi-VN')} ngữ pháp
                </span>
              )}
              {totals.kanjiCount > 0 && (
                <span className="rounded-full border border-[#E11D48]/35 bg-[#FFE4E6] px-2 py-0.5 text-[11px] font-extrabold text-[#9F1239] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
                  {totals.kanjiCount.toLocaleString('vi-VN')} Kanji
                </span>
              )}
            </div>

            <h2 className="mt-1.5 break-words text-base font-extrabold text-[#1E293B] sm:mt-1 sm:text-lg dark:text-[#F3EFE6]">
              {unit.title}
            </h2>
            {unit.description && (
              <p className="mt-1 break-words text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                {unit.description}
              </p>
            )}

            {/* Unit Progress Bar (GPU scaleX) */}
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <div className="h-2.5 w-full max-w-[180px] overflow-hidden rounded-full border border-[#1E293B] bg-white sm:w-56 sm:max-w-none dark:border-[#5C5349] dark:bg-[#1D1A17]">
                <div
                  className="h-full w-full origin-left bg-[#059669] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none dark:bg-emerald-400"
                  style={{ transform: `scaleX(${progressScale})` }}
                />
              </div>
              <span className="text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                {totals.completedLessons}/{totals.lessonCount} bài ({totals.progressPercent}%)
              </span>
            </div>
          </div>

          <div
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-[1.5px] border-[#1E293B] transition-[background-color,color] duration-150 sm:mt-1 sm:h-8 sm:w-8 dark:border-[#5C5349] ${
              isOpen
                ? 'bg-[#1E293B] text-white dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                : 'bg-white text-[#1E293B] dark:bg-[#1D1A17] dark:text-[#F3EFE6]'
            }`}
          >
            <ChevronDown
              className={`h-4 w-4 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                isOpen ? 'rotate-180' : ''
              }`}
            />
          </div>
        </div>
      </button>

      {/* Smooth GPU CSS Grid Accordion (.kf-accordion -> grid-template-rows: 0fr -> 1fr) */}
      <div
        id={panelId}
        className="kf-accordion"
        data-open={isOpen ? 'true' : 'false'}
        aria-hidden={!isOpen}
      >
        <div className="kf-accordion-inner">
          <div className="divide-y divide-[#EFE8D5] border-t-[1.5px] border-[#1E293B] bg-white dark:divide-[#36302A] dark:border-[#5C5349] dark:bg-[#1D1A17]">
            {paginatedLessons.map((lesson, lIdx) => {
              const lessonNumber = startIdx + lIdx + 1;
              const status = lesson.status ?? 'not_started';
              const quizScore = lesson.quizScore;
              const isDone = status === 'completed';
              const isInProgress = status === 'in_progress';
              const typeMeta = formatLessonTypeBadge(lesson.lessonType);
              const itemBadges = getLessonItemBadges(lesson);

              return (
                <Link
                  key={lesson.id}
                  href={`/lessons/${encodeURIComponent(lesson.id)}`}
                  tabIndex={isOpen ? undefined : -1}
                  className="kf-cv-row flex min-w-0 flex-col justify-between gap-3 px-4 py-4 transition-[background-color] duration-150 hover:bg-[#FCF9F0] sm:flex-row sm:items-center sm:px-6 dark:hover:bg-[#26221E]"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3 sm:gap-3.5">
                    <div className="mt-0.5 shrink-0">
                      {isDone ? (
                        <CheckCircle2 className="h-5 w-5 text-[#059669] dark:text-emerald-400" />
                      ) : isInProgress ? (
                        <PlayCircle className="h-5 w-5 text-[#B45309] dark:text-[#FBBF24]" />
                      ) : (
                        <Circle className="h-5 w-5 text-[#A8A29E] dark:text-[#8E867B]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-extrabold text-[#57534E] dark:text-[#B5AEA4]">
                          Bài {lessonNumber}
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-extrabold ${typeMeta.style}`}
                        >
                          {typeMeta.label}
                        </span>
                        {itemBadges.map((badge) => (
                          <span
                            key={badge}
                            className="inline-flex items-center gap-1 rounded-md border border-[#E7E0CC] bg-[#FCF9F0] px-2 py-0.5 text-[11px] font-bold text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]"
                          >
                            {badge.includes('quiz') && (
                              <FileQuestion className="h-3 w-3 text-[#92400E] dark:text-[#FBBF24]" />
                            )}
                            {badge}
                          </span>
                        ))}
                        {typeof quizScore === 'number' && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#059669] bg-[#D1FAE5] px-2 py-0.5 text-[11px] font-extrabold text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                            <BookOpenCheck className="h-3 w-3" />
                            Quiz {quizScore}%
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1 break-words text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                        {lesson.title}
                      </h3>
                    </div>
                  </div>

                  <div className="flex w-full items-center justify-between gap-3 border-t border-[#EFE8D5]/80 pt-3 sm:w-auto sm:shrink-0 sm:justify-end sm:border-t-0 sm:pt-0 dark:border-[#36302A]">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      {lesson.estimatedMinutes} phút
                    </span>
                    <span className="kf-btn-outline inline-flex min-h-[44px] items-center justify-center gap-1.5 px-4 py-2 text-xs font-extrabold sm:min-h-[36px] sm:px-3.5 sm:py-1.5">
                      {isDone ? 'Ôn lại' : 'Vào học'}
                      <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
          {totalLessons > 12 && (
            <div className="border-t border-[#EFE8D5] bg-[#FFFDF7] p-3 sm:px-6 sm:py-3.5 dark:border-[#36302A] dark:bg-[#26221E]">
              <PaginationBar
                compact
                currentPage={safePage}
                totalPages={totalPages}
                totalItems={totalLessons}
                pageSize={pageSize}
                pageSizeOptions={UNIT_PAGE_SIZE_OPTIONS}
                itemLabel="bài học"
                scrollTargetId={articleId}
                onPageChange={handlePageChange}
                onPageSizeChange={onPageSizeChange}
              />
            </div>
          )}
        </div>
      </div>
    </article>
  );
});

function safeDecodeParam(value: string | undefined, fallback: string): string {
  const raw = value || fallback;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function CourseTreeContent() {
  const params = useParams<{ code: string }>();
  const code = safeDecodeParam(params.code, 'JLPT-N5');
  const { isComposing, imeProps, guardEnter } = useImeGuard();

  const [selectedUnitId, setSelectedUnitId] = useState<string>('all');
  const [expandedUnitIds, setExpandedUnitIds] = useState<Set<string>>(() => new Set());
  const [unitPages, setUnitPages] = useState<Record<string, number>>({});
  const [unitPageSize, setUnitPageSize] = useState<number>(12);
  const initializedCourseRef = useRef<string | null>(null);
  const tabsWrapRef = useRef<HTMLDivElement | null>(null);
  const tabsScrollerRef = useRef<HTMLDivElement | null>(null);
  const didDragTabsRef = useRef(false);
  const scrollAnimRafRef = useRef<number | null>(null);
  const wheelTargetRef = useRef<number | null>(null);
  const activeDragCleanupRef = useRef<(() => void) | null>(null);

  // In-course search state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const deferredQuery = useDeferredValue(debouncedQuery);
  const [searchType, setSearchType] = useState<CourseSearchType>('all');
  const deferredSearchType = useDeferredValue(searchType);
  const [searchPage, setSearchPage] = useState(1);
  const SEARCH_LIMIT = 24;

  const { data: tree, isLoading, error } = useQuery({
    queryKey: ['course-tree', code],
    queryFn: () => curriculumApi.getCourseTree(code),
    enabled: Boolean(code),
  });

  // Start with all unit accordions collapsed so the user opens lessons on demand
  useEffect(() => {
    if (!tree) return;
    if (initializedCourseRef.current !== tree.id) {
      initializedCourseRef.current = tree.id;
      setSelectedUnitId('all');
      setExpandedUnitIds(new Set());
      setUnitPages({});
      setSearchInput('');
      setDebouncedQuery('');
      setSearchPage(1);
    }
  }, [tree]);

  // IME-safe 300ms debounce for in-course search
  useEffect(() => {
    if (isComposing) return;
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setSearchPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, isComposing]);

  const activeSearchUnitId = selectedUnitId === 'all' ? undefined : selectedUnitId;

  const searchQuery = useQuery({
    queryKey: [
      'course-search',
      code,
      deferredQuery,
      deferredSearchType,
      activeSearchUnitId ?? 'all',
      searchPage,
    ],
    queryFn: () =>
      curriculumApi.searchCourse(code, {
        q: deferredQuery,
        type: deferredSearchType,
        unitId: activeSearchUnitId,
        page: searchPage,
        limit: SEARCH_LIMIT,
      }),
    enabled: Boolean(code) && deferredQuery.length > 0,
  });

  const units = tree?.units ?? [];
  const allLessons = useMemo(() => units.flatMap((u) => u.lessons), [units]);
  const completedCount =
    tree?.completedLessons ?? allLessons.filter((l) => l.status === 'completed').length;
  const totalCount = tree?.lessonCount ?? allLessons.length;
  const pct =
    tree?.progressPercent ?? (totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0);

  const unitTotalsMap = useMemo(() => {
    const map = new Map<string, UnitTotals>();
    for (const unit of units) {
      map.set(unit.id, getUnitTotals(unit));
    }
    return map;
  }, [units]);

  const unitIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    units.forEach((u, idx) => map.set(u.id, idx));
    return map;
  }, [units]);

  const courseTotals = useMemo(() => {
    let vocab = 0;
    let grammar = 0;
    let kanji = 0;
    for (const unit of units) {
      const totals = unitTotalsMap.get(unit.id);
      if (totals) {
        vocab += totals.vocabCount;
        grammar += totals.grammarCount;
        kanji += totals.kanjiCount;
      }
    }
    return {
      vocab: tree?.totalVocabCount ?? vocab,
      grammar: tree?.totalGrammarCount ?? grammar,
      kanji: tree?.totalKanjiCount ?? kanji,
    };
  }, [tree?.totalVocabCount, tree?.totalGrammarCount, tree?.totalKanjiCount, units, unitTotalsMap]);

  const visibleUnits = useMemo(() => {
    if (selectedUnitId === 'all') return units;
    return units.filter((u) => u.id === selectedUnitId);
  }, [units, selectedUnitId]);

  const selectedUnitObj = useMemo(
    () => (selectedUnitId === 'all' ? null : units.find((u) => u.id === selectedUnitId) ?? null),
    [units, selectedUnitId],
  );

  const allExpanded =
    units.length > 0 && units.every((u) => expandedUnitIds.has(u.id));

  function handleSelectUnitTab(unitId: string, tabEl?: HTMLButtonElement | null) {
    setSelectedUnitId(unitId);
    setSearchPage(1);
    if (tabEl) {
      tabEl.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }
  }

  function stopTabsScrollAnimation() {
    if (scrollAnimRafRef.current !== null) {
      cancelAnimationFrame(scrollAnimRafRef.current);
      scrollAnimRafRef.current = null;
    }
    wheelTargetRef.current = null;
  }

  // Smooth rAF wheel scroll + lightweight GPU edge-fade state (0 React re-renders)
  useEffect(() => {
    const scroller = tabsScrollerRef.current;
    const wrap = tabsWrapRef.current;
    if (!scroller || !wrap || units.length <= 1) return;

    const syncEdges = () => {
      const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
      const hasStart = scroller.scrollLeft > 4;
      const hasEnd = maxScroll > 4 && scroller.scrollLeft < maxScroll - 4;
      if (wrap.dataset.moreStart !== String(hasStart)) {
        wrap.dataset.moreStart = String(hasStart);
      }
      if (wrap.dataset.moreEnd !== String(hasEnd)) {
        wrap.dataset.moreEnd = String(hasEnd);
      }
    };

    syncEdges();
    const resizeObserver = new ResizeObserver(syncEdges);
    resizeObserver.observe(scroller);
    scroller.addEventListener('scroll', syncEdges, { passive: true });

    const handleWheel = (e: WheelEvent) => {
      const maxScroll = scroller.scrollWidth - scroller.clientWidth;
      if (maxScroll <= 1) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const base = wheelTargetRef.current ?? scroller.scrollLeft;
        const nextTarget = Math.max(0, Math.min(maxScroll, base + e.deltaY));
        if (reducedMotion) {
          scroller.scrollLeft = nextTarget;
          return;
        }
        wheelTargetRef.current = nextTarget;
        if (scrollAnimRafRef.current === null) {
          const step = () => {
            const target = wheelTargetRef.current;
            if (target === null) {
              scrollAnimRafRef.current = null;
              return;
            }
            const diff = target - scroller.scrollLeft;
            if (Math.abs(diff) < 0.75) {
              scroller.scrollLeft = target;
              wheelTargetRef.current = null;
              scrollAnimRafRef.current = null;
              return;
            }
            scroller.scrollLeft += diff * 0.22;
            scrollAnimRafRef.current = requestAnimationFrame(step);
          };
          scrollAnimRafRef.current = requestAnimationFrame(step);
        }
      }
    };

    scroller.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      stopTabsScrollAnimation();
      resizeObserver.disconnect();
      scroller.removeEventListener('scroll', syncEdges);
      scroller.removeEventListener('wheel', handleWheel);
    };
  }, [units.length]);

  // Ensure any mid-drag window listeners, cursor overrides, or rAF animations clean up on unmount
  useEffect(() => {
    return () => {
      activeDragCleanupRef.current?.();
      activeDragCleanupRef.current = null;
      if (scrollAnimRafRef.current !== null) {
        cancelAnimationFrame(scrollAnimRafRef.current);
        scrollAnimRafRef.current = null;
      }
      wheelTargetRef.current = null;
    };
  }, []);

  // 60/120fps mouse drag-to-scroll with rAF coalescing + natural inertia glide (0 React re-renders)
  function handleTabsPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const scroller = tabsScrollerRef.current;
    if (!scroller || scroller.scrollWidth <= scroller.clientWidth) return;

    activeDragCleanupRef.current?.();
    stopTabsScrollAnimation();

    const startX = e.clientX;
    const startScrollLeft = scroller.scrollLeft;
    let lastX = e.clientX;
    let lastTime = performance.now();
    let velocity = 0; // px per ms
    let pendingScrollLeft = startScrollLeft;
    let dragRaf: number | null = null;
    let moved = false;
    didDragTabsRef.current = false;

    const flushDragScroll = () => {
      dragRaf = null;
      scroller.scrollLeft = pendingScrollLeft;
    };

    const onPointerMove = (moveEvent: PointerEvent) => {
      const now = performance.now();
      const totalDx = moveEvent.clientX - startX;
      if (!moved && Math.abs(totalDx) > 4) {
        moved = true;
        didDragTabsRef.current = true;
        scroller.dataset.dragging = 'true';
        document.body.style.cursor = 'grabbing';
      }
      if (moved) {
        const dt = Math.max(1, now - lastTime);
        const stepDx = moveEvent.clientX - lastX;
        const instantVelocity = -stepDx / dt;
        // Exponential smoothing for clean release velocity
        velocity = velocity * 0.55 + instantVelocity * 0.45;
        lastX = moveEvent.clientX;
        lastTime = now;

        pendingScrollLeft = startScrollLeft - totalDx;
        if (dragRaf === null) {
          dragRaf = requestAnimationFrame(flushDragScroll);
        }
      }
    };

    const cleanupDrag = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);

      if (dragRaf !== null) {
        cancelAnimationFrame(dragRaf);
        dragRaf = null;
      }

      if (moved) {
        delete scroller.dataset.dragging;
        document.body.style.cursor = '';
      }

      if (activeDragCleanupRef.current === cleanupDrag) {
        activeDragCleanupRef.current = null;
      }
    };

    const onPointerUp = () => {
      const hadPendingFrame = dragRaf !== null;
      cleanupDrag();

      if (hadPendingFrame) {
        scroller.scrollLeft = pendingScrollLeft;
      }

      if (moved) {
        // If pointer stopped moving > 70ms before release, skip momentum glide
        const idleMs = performance.now() - lastTime;
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!reducedMotion && idleMs < 70 && Math.abs(velocity) > 0.12) {
          let currentVel = Math.max(-2.6, Math.min(2.6, velocity));
          let prevTs = performance.now();
          const glide = (ts: number) => {
            const dt = Math.min(32, Math.max(1, ts - prevTs));
            prevTs = ts;
            const prevScroll = scroller.scrollLeft;
            scroller.scrollLeft = prevScroll + currentVel * dt;
            // Friction decay (smooth ~0.92 per 16.67ms frame)
            currentVel *= Math.pow(0.92, dt / 16.67);
            const hitEdge = Math.abs(scroller.scrollLeft - prevScroll) < 0.05;
            if (hitEdge || Math.abs(currentVel) < 0.03) {
              scrollAnimRafRef.current = null;
              return;
            }
            scrollAnimRafRef.current = requestAnimationFrame(glide);
          };
          scrollAnimRafRef.current = requestAnimationFrame(glide);
        }

        requestAnimationFrame(() => {
          didDragTabsRef.current = false;
        });
      }
    };

    activeDragCleanupRef.current = cleanupDrag;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  }

  function handleTabsClickCapture(e: React.MouseEvent<HTMLDivElement>) {
    if (didDragTabsRef.current) {
      e.preventDefault();
      e.stopPropagation();
      didDragTabsRef.current = false;
    }
  }

  const handleToggleUnit = useCallback((unitId: string) => {
    setExpandedUnitIds((prev) => {
      const next = new Set(prev);
      if (next.has(unitId)) next.delete(unitId);
      else next.add(unitId);
      return next;
    });
  }, []);

  const handleToggleAllUnits = useCallback(() => {
    setExpandedUnitIds((prev) => {
      const everyOpen = units.length > 0 && units.every((u) => prev.has(u.id));
      if (everyOpen) return new Set();
      return new Set(units.map((u) => u.id));
    });
  }, [units]);

  const handleUnitPageChange = useCallback((unitId: string, page: number) => {
    setUnitPages((prev) => (prev[unitId] === page ? prev : { ...prev, [unitId]: page }));
  }, []);

  const handleUnitPageSizeChange = useCallback((size: number) => {
    setUnitPageSize(size);
    setUnitPages({});
  }, []);

  const isSearching = deferredQuery.length > 0;
  const searchResults = searchQuery.data?.items ?? [];
  const searchTotal = searchQuery.data?.total ?? 0;
  const searchTotalPages = Math.max(1, Math.ceil(searchTotal / SEARCH_LIMIT));

  return (
    <div className="min-h-[calc(100dvh-4.1rem)] overflow-x-clip bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main className="mx-auto w-full max-w-5xl min-w-0 px-4 py-6 sm:px-6 sm:py-8">
        <Link
          href="/courses"
          className="mb-4 inline-flex min-h-[40px] items-center gap-1.5 text-sm font-bold text-[#57534E] hover:text-[#1E293B] sm:mb-5 dark:text-[#B5AEA4] dark:hover:text-[#F3EFE6]"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          Quay lại danh sách khóa học
        </Link>

        {isLoading ? (
          <div className="space-y-4">
            <div className="h-40 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-[#FBF2D5] dark:border-[#36302A] dark:bg-[#2D2516]" />
            <div className="h-24 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
            <div className="h-56 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
          </div>
        ) : error || !tree ? (
          <div className="kf-card p-6 text-sm font-semibold text-[#DC2626] dark:text-red-300">
            Không tìm thấy khóa học <code>{code}</code>.
          </div>
        ) : (
          <>
            {/* Course Hero Card */}
            <section className="kf-card kf-shadow mb-6 min-w-0 bg-[#FBF2D5] p-4 sm:p-7 dark:bg-[#2D2516]">
              <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                <JlptBadge level={tree.jlptLevel} prefix="JLPT " />
                <span className="rounded-md border border-[#1E293B] bg-white px-2.5 py-0.5 text-xs font-extrabold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6]">
                  {tree.code}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-[#1E293B]/30 bg-[#FEF9E7] px-2.5 py-0.5 text-xs font-bold text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300">
                  <Layers className="h-3.5 w-3.5 shrink-0" />
                  {units.length} chuyên đề học
                </span>
                {courseTotals.vocab > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#0284C7]/35 bg-[#E0F2FE] px-2.5 py-0.5 text-xs font-extrabold text-[#075985] dark:border-sky-700/60 dark:bg-sky-950/50 dark:text-sky-300">
                    <BookA className="h-3.5 w-3.5 shrink-0" />
                    {courseTotals.vocab.toLocaleString('vi-VN')} từ vựng
                  </span>
                )}
                {courseTotals.grammar > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#D97706]/40 bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-extrabold text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300">
                    <BookOpen className="h-3.5 w-3.5 shrink-0" />
                    {courseTotals.grammar.toLocaleString('vi-VN')} mẫu ngữ pháp
                  </span>
                )}
                {courseTotals.kanji > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#E11D48]/35 bg-[#FFE4E6] px-2.5 py-0.5 text-xs font-extrabold text-[#9F1239] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
                    <Languages className="h-3.5 w-3.5 shrink-0" />
                    {courseTotals.kanji.toLocaleString('vi-VN')} Hán tự
                  </span>
                )}
              </div>

              <h1 className="mt-3 break-words text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl dark:text-[#F3EFE6]">
                {tree.title}
              </h1>
              <p className="mt-1.5 max-w-3xl break-words text-sm leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                {tree.description}
              </p>

              <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
                <div className="flex w-full min-w-0 flex-1 items-center gap-3 sm:min-w-[220px]">
                  <div className="h-3.5 min-w-0 flex-1 overflow-hidden rounded-full border-[1.5px] border-[#1E293B] bg-white dark:border-[#5C5349] dark:bg-[#1D1A17]">
                    <div
                      className="h-full w-full origin-left bg-[#059669] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none dark:bg-emerald-400"
                      style={{ transform: `scaleX(${Math.min(1, Math.max(0, pct / 100))})` }}
                    />
                  </div>
                  <span className="shrink-0 text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">{pct}%</span>
                </div>
                <span className="text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
                  {completedCount}/{totalCount} bài học đã hoàn thành
                </span>
              </div>
            </section>

            {/* In-Course IME-Safe Search Bar */}
            <section className="kf-card kf-shadow mb-6 min-w-0 bg-white p-3.5 sm:p-5 dark:bg-[#1D1A17]">
              <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E] dark:text-[#B5AEA4]" />
                  <input
                    type="search"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    onKeyDown={guardEnter(() => {
                      setDebouncedQuery(searchInput.trim());
                      setSearchPage(1);
                    })}
                    {...imeProps}
                    placeholder={`Tìm nhanh từ vựng, ngữ pháp trong ${tree.code} (Kanji, Kana hoặc nghĩa Việt)...`}
                    aria-label="Tìm kiếm trong khóa học"
                    className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] py-2.5 pl-10 pr-10 text-base font-semibold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B] dark:focus:bg-[#1D1A17]"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput('');
                        setDebouncedQuery('');
                        setSearchPage(1);
                      }}
                      aria-label="Xóa từ khóa tìm kiếm"
                      className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[#57534E] hover:bg-[#FBF2D5] hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div
                  className="grid grid-cols-3 gap-1.5 sm:flex sm:shrink-0 sm:flex-wrap sm:items-center"
                  role="group"
                  aria-label="Loại nội dung tìm kiếm"
                >
                  {SEARCH_TYPE_OPTIONS.map((opt) => {
                    const active = searchType === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setSearchType(opt.value);
                          setSearchPage(1);
                        }}
                        className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] px-3 py-2 text-xs font-extrabold transition sm:min-h-0 dark:border-[#5C5349] ${
                          active
                            ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                            : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {selectedUnitObj && isSearching && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                  <span>
                    Đang lọc trong chuyên đề:{' '}
                    <strong className="text-[#1E293B] dark:text-[#F3EFE6]">
                      {getShortUnitTabLabel(selectedUnitObj, tree.jlptLevel)}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSelectUnitTab('all')}
                    className="font-extrabold text-[#92400E] underline hover:text-[#1E293B] dark:text-[#FBBF24] dark:hover:text-[#F3EFE6]"
                  >
                    Tìm trên toàn khóa học
                  </button>
                </div>
              )}
            </section>

            {/* Unit Filter Pills — Drag-to-Scroll (Desktop) + Touch Pan-X (Mobile), No Scrollbar */}
            {units.length > 1 && (
              <div ref={tabsWrapRef} className="kf-hscroll-wrap mb-6 w-full min-w-0 max-w-full">
                <div
                  ref={tabsScrollerRef}
                  role="tablist"
                  aria-label="Lọc theo chuyên đề hoặc chương"
                  onPointerDown={handleTabsPointerDown}
                  onClickCapture={handleTabsClickCapture}
                  className="kf-hscroll-tabs flex w-full max-w-full touch-pan-x items-center gap-2 py-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={selectedUnitId === 'all'}
                    onClick={(e) => handleSelectUnitTab('all', e.currentTarget)}
                    draggable={false}
                    className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3.5 py-2 text-xs font-extrabold transition sm:min-h-0 dark:border-[#5C5349] ${
                      selectedUnitId === 'all'
                        ? 'bg-[#1E293B] text-white shadow-[3px_3px_0_#FACC15] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                        : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                    }`}
                  >
                    <span>Tất cả</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                        selectedUnitId === 'all'
                          ? 'bg-[#FACC15] text-[#1E293B]'
                          : 'bg-[#FBF2D5] text-[#92400E] dark:bg-[#2D2516] dark:text-amber-300'
                      }`}
                    >
                      {totalCount}
                    </span>
                  </button>

                  {units.map((unit) => {
                    const active = selectedUnitId === unit.id;
                    const count = unit.lessonCount ?? unit.lessons.length;
                    return (
                      <button
                        key={unit.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={(e) => handleSelectUnitTab(unit.id, e.currentTarget)}
                        draggable={false}
                        title={unit.title}
                        className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3.5 py-2 text-xs font-extrabold transition sm:min-h-0 dark:border-[#5C5349] ${
                          active
                            ? 'bg-[#1E293B] text-white shadow-[3px_3px_0_#FACC15] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                            : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                        }`}
                      >
                        <span>{getShortUnitTabLabel(unit, tree.jlptLevel)}</span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                            active
                              ? 'bg-[#FACC15] text-[#1E293B]'
                              : 'bg-[#FBF2D5] text-[#92400E] dark:bg-[#2D2516] dark:text-amber-300'
                          }`}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Instant Search Results Panel */}
            {isSearching && (
              <section
                id="course-search-results"
                className="kf-card kf-shadow mb-8 min-w-0 scroll-mt-24 overflow-hidden bg-white dark:bg-[#1D1A17]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b-[1.5px] border-[#1E293B] bg-[#FEF9E7] px-4 py-3 sm:px-5 sm:py-3.5 dark:border-[#5C5349] dark:bg-[#2D2516]">
                  <div className="flex min-w-0 items-center gap-2 text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                    <Sparkles className="h-4 w-4 shrink-0 text-[#92400E] dark:text-[#FACC15]" />
                    {searchQuery.isLoading ? (
                      <span className="break-words">Đang tìm kiếm &ldquo;{debouncedQuery}&rdquo;...</span>
                    ) : (
                      <span className="break-words">
                        Tìm thấy {searchTotal.toLocaleString('vi-VN')} kết quả cho &ldquo;
                        {debouncedQuery}&rdquo;
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setDebouncedQuery('');
                      setSearchPage(1);
                    }}
                    className="shrink-0 text-xs font-extrabold text-[#57534E] underline hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:text-[#F3EFE6]"
                  >
                    Đóng tìm kiếm
                  </button>
                </div>

                {searchQuery.isLoading ? (
                  <div className="flex items-center justify-center gap-2 px-6 py-10 text-sm font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang tra cứu dữ liệu khóa học...
                  </div>
                ) : searchQuery.error ? (
                  <div className="px-6 py-6 text-sm font-semibold text-[#DC2626] dark:text-red-300">
                    Không thể tìm kiếm lúc này. Vui lòng thử lại sau.
                  </div>
                ) : searchResults.length === 0 ? (
                  <div className="px-6 py-10 text-center">
                    <p className="break-words text-sm font-bold text-[#1E293B] dark:text-[#F3EFE6]">
                      Không tìm thấy kết quả nào khớp với &ldquo;{debouncedQuery}&rdquo;.
                    </p>
                    <p className="mt-1 text-xs text-[#57534E] dark:text-[#B5AEA4]">
                      Thử nhập Kanji, Hiragana/Katakana, nghĩa tiếng Việt ngắn hơn hoặc bỏ bộ lọc chuyên đề.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="divide-y divide-[#EFE8D5] dark:divide-[#36302A]">
                      {searchResults.map((item) => {
                        const isGrammar = item.itemType === 'grammar';
                        const posLabel = !isGrammar ? formatPosLabel(item.partOfSpeech) : null;
                        const targetHref = `/lessons/${encodeURIComponent(item.lessonId)}?tab=${item.itemType}&q=${encodeURIComponent(item.title)}`;

                        return (
                          <Link
                            key={`${item.itemType}-${item.id}-${item.lessonId}`}
                            href={targetHref}
                            className="kf-cv-row flex flex-col justify-between gap-3 px-4 py-4 transition-[background-color] duration-150 hover:bg-[#FCF9F0] sm:flex-row sm:items-center sm:px-5 dark:hover:bg-[#26221E]"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`rounded-md border px-2 py-0.5 text-[11px] font-extrabold ${
                                    isGrammar
                                      ? 'border-[#D97706]/40 bg-[#FEF3C7] text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300'
                                      : 'border-[#0284C7]/40 bg-[#E0F2FE] text-[#075985] dark:border-sky-700/60 dark:bg-sky-950/50 dark:text-sky-300'
                                  }`}
                                >
                                  {isGrammar ? 'Ngữ pháp' : 'Từ vựng'}
                                </span>
                                <span className="break-words text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                                  {item.title}
                                </span>
                                {item.reading && item.reading !== item.title && (
                                  <span className="break-words text-xs font-bold text-[#92400E] dark:text-[#FBBF24]">
                                    ({item.reading})
                                  </span>
                                )}
                                {posLabel && (
                                  <span className="rounded-md border border-[#E7E0CC] bg-[#FCF9F0] px-2 py-0.5 text-[11px] font-bold text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
                                    {posLabel}
                                  </span>
                                )}
                              </div>

                              {isGrammar && item.structure && (
                                <div className="line-clamp-1 break-words text-xs font-semibold text-[#92400E] dark:text-[#FBBF24]">
                                  {item.structure.replace(/\s+/g, ' ')}
                                </div>
                              )}

                              <p className="break-words text-sm font-semibold text-[#1E293B] dark:text-[#F3EFE6]">
                                {item.meaningVi}
                              </p>

                              <div className="break-words text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                                {item.unitTitle} · {item.lessonTitle}
                              </div>
                            </div>

                            <span className="kf-btn-outline inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1 px-3 py-1.5 text-xs font-extrabold sm:min-h-[36px] sm:w-auto sm:self-center">
                              Vào bài học
                              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                            </span>
                          </Link>
                        );
                      })}
                    </div>

                    {searchTotalPages > 1 && (
                      <div className="border-t border-[#EFE8D5] bg-[#FFFDF7] p-3 sm:px-5 sm:py-3.5 dark:border-[#36302A] dark:bg-[#26221E]">
                        <PaginationBar
                          compact
                          currentPage={searchPage}
                          totalPages={searchTotalPages}
                          totalItems={searchTotal}
                          pageSize={SEARCH_LIMIT}
                          itemLabel="bài học"
                          scrollTargetId="course-search-results"
                          onPageChange={setSearchPage}
                        />
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            {/* Accordion Controls when viewing All */}
            {selectedUnitId === 'all' && units.length > 2 && (
              <div className="mb-3 flex flex-col items-start justify-between gap-2 sm:flex-row sm:items-center">
                <span className="text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
                  Hiển thị {units.length} chuyên đề · Nhấn vào tiêu đề để đóng/mở nhanh
                </span>
                <button
                  type="button"
                  onClick={handleToggleAllUnits}
                  className="min-h-[40px] shrink-0 rounded-lg border border-[#1E293B]/40 bg-white px-3 py-1.5 text-xs font-extrabold text-[#1E293B] transition hover:bg-[#FEF9E7] sm:min-h-0 sm:py-1 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
                >
                  {allExpanded ? 'Thu gọn tất cả' : 'Mở tất cả'}
                </button>
              </div>
            )}

            {/* Collapsible Unit Accordions (Smooth .kf-accordion + .kf-cv-row) */}
            <div className="space-y-4 sm:space-y-5">
              {visibleUnits.map((unit) => {
                const uIdx = unitIndexMap.get(unit.id) ?? 0;
                const totals = unitTotalsMap.get(unit.id) ?? getUnitTotals(unit);
                const isOpen = expandedUnitIds.has(unit.id);

                return (
                  <UnitAccordionCard
                    key={unit.id}
                    unit={unit}
                    unitIndex={uIdx}
                    totals={totals}
                    isOpen={isOpen}
                    currentPage={unitPages[unit.id] ?? 1}
                    pageSize={unitPageSize}
                    onToggle={handleToggleUnit}
                    onPageChange={handleUnitPageChange}
                    onPageSizeChange={handleUnitPageSizeChange}
                  />
                );
              })}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export default function CourseTreePage() {
  return (
    <RequireAuth>
      <CourseTreeContent />
    </RequireAuth>
  );
}
