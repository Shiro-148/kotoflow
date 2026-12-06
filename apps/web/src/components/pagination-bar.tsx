'use client';

import { useCallback, useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface PaginationBarProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  itemLabel?: string;
  onPageChange: (page: number) => void;
  pageSizeOptions?: number[];
  onPageSizeChange?: (size: number) => void;
  scrollTargetId?: string;
  compact?: boolean;
  className?: string;
}

type PageToken = number | 'ellipsis-left' | 'ellipsis-right';

function buildPageTokens(currentPage: number, totalPages: number): PageToken[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }

  const tokens: PageToken[] = [1];
  const windowStart = Math.max(2, currentPage - 1);
  const windowEnd = Math.min(totalPages - 1, currentPage + 1);

  if (windowStart > 3) {
    tokens.push('ellipsis-left');
  } else if (windowStart === 3) {
    tokens.push(2);
  }

  for (let p = windowStart; p <= windowEnd; p += 1) {
    tokens.push(p);
  }

  if (windowEnd < totalPages - 2) {
    tokens.push('ellipsis-right');
  } else if (windowEnd === totalPages - 2) {
    tokens.push(totalPages - 1);
  }

  tokens.push(totalPages);
  return tokens;
}

function scrollToTarget(scrollTargetId?: string) {
  if (!scrollTargetId || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  const prefersReducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  window.requestAnimationFrame(() => {
    const el = document.getElementById(scrollTargetId);
    if (!el) return;
    el.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  });
}

export function PaginationBar({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  itemLabel,
  onPageChange,
  pageSizeOptions,
  onPageSizeChange,
  scrollTargetId,
  compact = false,
  className = '',
}: PaginationBarProps) {
  const safeTotalItems = Math.max(0, Math.floor(totalItems));
  const safeTotalPages = Math.max(1, Math.floor(totalPages));
  const safePage = Math.min(Math.max(1, Math.floor(currentPage)), safeTotalPages);
  const safePageSize = Math.max(1, Math.floor(pageSize));

  const hasPageSizeSwitcher = Boolean(
    pageSizeOptions && pageSizeOptions.length > 0 && onPageSizeChange,
  );
  const minPageSizeOption = hasPageSizeSwitcher
    ? Math.min(...(pageSizeOptions as number[]))
    : Infinity;

  const pageTokens = useMemo(
    () => buildPageTokens(safePage, safeTotalPages),
    [safePage, safeTotalPages],
  );

  const handleSelectPage = useCallback(
    (nextPage: number) => {
      const clamped = Math.min(Math.max(1, nextPage), safeTotalPages);
      if (clamped === safePage) return;
      onPageChange(clamped);
      scrollToTarget(scrollTargetId);
    },
    [onPageChange, safePage, safeTotalPages, scrollTargetId],
  );

  const handleSelectPageSize = useCallback(
    (nextSize: number) => {
      if (!onPageSizeChange || nextSize === safePageSize) return;
      onPageSizeChange(nextSize);
      scrollToTarget(scrollTargetId);
    },
    [onPageSizeChange, safePageSize, scrollTargetId],
  );

  if (
    safeTotalItems === 0 ||
    (safeTotalPages <= 1 && (!hasPageSizeSwitcher || safeTotalItems <= minPageSizeOption))
  ) {
    return null;
  }

  const start = (safePage - 1) * safePageSize + 1;
  const end = Math.min(safeTotalItems, safePage * safePageSize);
  const label = itemLabel ?? 'mục';

  const containerSurface = compact
    ? 'rounded-xl bg-[#FCF9F0] px-3 py-2.5 sm:px-4 dark:bg-[#26221E]'
    : 'rounded-2xl bg-white px-3.5 py-3 shadow-[3px_3px_0_#1E293B] sm:px-5 sm:py-3.5 dark:bg-[#1D1A17] dark:shadow-[3px_3px_0_#070605]';

  const navBtnSize = compact
    ? 'min-h-[40px] min-w-[40px] px-2.5 text-xs sm:min-h-[34px] sm:min-w-[34px]'
    : 'min-h-[40px] min-w-[40px] px-3 text-xs sm:min-h-[38px] sm:min-w-[38px] sm:text-sm';

  const pageBtnSize = compact
    ? 'h-[34px] min-w-[34px] px-2 text-xs'
    : 'h-[38px] min-w-[38px] px-2.5 text-xs sm:text-sm';

  const canPrev = safePage > 1;
  const canNext = safePage < safeTotalPages;

  return (
    <nav
      aria-label="Phân trang"
      className={`border-[1.5px] border-[#1E293B] dark:border-[#5C5349] ${containerSurface} ${className}`.trim()}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        {/* Range summary + optional page-size switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-start sm:gap-3">
          <p className="text-xs font-bold text-[#57534E] tabular-nums sm:text-[13px] dark:text-[#B5AEA4]">
            Hiển thị{' '}
            <strong className="font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
              {start}–{end}
            </strong>{' '}
            / <strong className="font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">{safeTotalItems}</strong> {label}
          </p>

          {hasPageSizeSwitcher && pageSizeOptions && (
            <div
              role="group"
              aria-label="Số mục mỗi trang"
              className="inline-flex items-center gap-1 rounded-xl border-[1.25px] border-[#1E293B] bg-[#FCF9F0] p-0.5 dark:border-[#5C5349] dark:bg-[#141210]"
            >
              {pageSizeOptions.map((size) => {
                const active = size === safePageSize;
                return (
                  <button
                    key={size}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSelectPageSize(size)}
                    className={`rounded-lg px-2 py-1 text-[11px] font-extrabold tabular-nums transition-[background-color,color,box-shadow] duration-150 ${
                      active
                        ? 'bg-[#1E293B] text-white shadow-[1px_1px_0_#FACC15] dark:bg-[#F3EFE6] dark:text-[#141210] dark:shadow-[1px_1px_0_#FACC15]'
                        : 'text-[#57534E] hover:bg-[#FBF2D5] hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]'
                    }`}
                  >
                    {size} / trang
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Page navigation controls */}
        {safeTotalPages > 1 && (
          <div className="flex items-center justify-between gap-1.5 sm:justify-end">
            {/* Prev Button */}
            <button
              type="button"
              disabled={!canPrev}
              aria-label="Trang trước"
              onClick={() => handleSelectPage(safePage - 1)}
              className={`inline-flex shrink-0 items-center justify-center gap-1 rounded-xl border-[1.25px] border-[#1E293B] bg-[#FCF9F0] font-extrabold text-[#1E293B] transition-[background-color,border-color,color,opacity] duration-150 hover:bg-[#FBF2D5] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-[#FCF9F0] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24] dark:disabled:hover:bg-[#26221E] ${navBtnSize}`}
            >
              <ChevronLeft className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">Trước</span>
            </button>

            {/* Mobile compact indicator (< sm) */}
            <div className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-xl border-[1.25px] border-[#1E293B] bg-[#FBF2D5] px-3 text-xs font-extrabold text-[#1E293B] tabular-nums sm:hidden dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#F3EFE6]">
              Trang {safePage} / {safeTotalPages}
            </div>

            {/* Desktop & Tablet numbered page buttons (>= sm) */}
            <div className="hidden items-center gap-1.5 sm:flex">
              {pageTokens.map((token) => {
                if (token === 'ellipsis-left' || token === 'ellipsis-right') {
                  return (
                    <span
                      key={token}
                      aria-hidden="true"
                      className="inline-flex h-[34px] min-w-[24px] items-center justify-center text-xs font-extrabold text-[#57534E] select-none dark:text-[#B5AEA4]"
                    >
                      …
                    </span>
                  );
                }

                const isActive = token === safePage;
                return (
                  <button
                    key={token}
                    type="button"
                    aria-label={`Trang ${token}`}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => handleSelectPage(token)}
                    className={`inline-flex items-center justify-center rounded-xl border-[1.25px] border-[#1E293B] font-extrabold tabular-nums transition-[background-color,border-color,color,box-shadow] duration-150 dark:border-[#5C5349] ${pageBtnSize} ${
                      isActive
                        ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15] dark:bg-[#F3EFE6] dark:text-[#141210] dark:shadow-[2px_2px_0_#FACC15]'
                        : 'bg-[#FCF9F0] text-[#1E293B] hover:bg-[#FBF2D5] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                    }`}
                  >
                    {token}
                  </button>
                );
              })}
            </div>

            {/* Next Button */}
            <button
              type="button"
              disabled={!canNext}
              aria-label="Trang sau"
              onClick={() => handleSelectPage(safePage + 1)}
              className={`inline-flex shrink-0 items-center justify-center gap-1 rounded-xl border-[1.25px] border-[#1E293B] bg-[#FCF9F0] font-extrabold text-[#1E293B] transition-[background-color,border-color,color,opacity] duration-150 hover:bg-[#FBF2D5] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-[#FCF9F0] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24] dark:disabled:hover:bg-[#26221E] ${navBtnSize}`}
            >
              <span className="hidden sm:inline">Sau</span>
              <ChevronRight className="h-4 w-4 shrink-0" />
            </button>
          </div>
        )}
      </div>
    </nav>
  );
}
