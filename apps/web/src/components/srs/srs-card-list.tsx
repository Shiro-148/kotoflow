'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RotateCcw,
  Tag,
  Trash2,
} from 'lucide-react';
import { PaginationBar } from '@/components/pagination-bar';
import { formatRelativeDue, formatSrsStateLabel } from '@/components/ui-helpers';
import type { SrsCardDto } from '@/lib/types';

const CARD_PAGE_SIZE_OPTIONS = [15, 30];

export type DeckCardFilter = 'all' | 'due' | 'new' | 'learning' | 'review' | 'leech' | 'suspended';

function formatCardSourceBadge(sourceType?: string | null): { label: string; style: string } {
  switch (sourceType) {
    case 'exam_note':
      return {
        label: 'Sổ từ đề thi',
        style:
          'bg-[#FEF3C7] text-[#92400E] border-[#1E293B] dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700/60',
      };
    case 'exam':
    case 'exam_wrong':
      return {
        label: 'Câu sai đề thi',
        style:
          'bg-[#FFE4E6] text-[#9F1239] border-[#1E293B] dark:bg-red-950/50 dark:text-red-300 dark:border-red-700/60',
      };
    case 'reading':
      return {
        label: 'Bài đọc',
        style:
          'bg-[#DBEAFE] text-[#1D4ED8] border-[#1E293B] dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-700/60',
      };
    case 'ai':
      return {
        label: 'AI Tutor',
        style:
          'bg-[#FCE7F3] text-[#9D174D] border-[#1E293B] dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-700/60',
      };
    case 'custom':
      return {
        label: 'Tự tạo',
        style:
          'bg-[#F3E8FF] text-[#6B21A8] border-[#1E293B] dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-700/60',
      };
    case 'lesson':
    case 'vocab':
      return {
        label: 'Từ vựng',
        style:
          'bg-[#D1FAE5] text-[#065F46] border-[#1E293B] dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-700/60',
      };
    case 'kanji':
      return {
        label: 'Kanji',
        style:
          'bg-[#FBF2D5] text-[#92400E] border-[#1E293B] dark:bg-[#2D2516] dark:text-amber-300 dark:border-amber-700/60',
      };
    case 'grammar':
      return {
        label: 'Ngữ pháp',
        style:
          'bg-[#FEF3C7] text-[#92400E] border-[#1E293B] dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700/60',
      };
    case 'dictionary':
    case 'dict':
      return {
        label: 'Từ điển',
        style:
          'bg-[#E0F2FE] text-[#075985] border-[#1E293B] dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-700/60',
      };
    default:
      return {
        label: sourceType || 'Khác',
        style:
          'bg-[#FBF2D5] text-[#57534E] border-[#1E293B] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:border-[#5C5349]',
      };
  }
}

interface CardRowProps {
  card: SrsCardDto;
  isChecked: boolean;
  selectedTag: string;
  isMutatingLeech: boolean;
  isMutatingSuspend: boolean;
  isMutatingDelete: boolean;
  onToggleSelectCard: (cardId: string) => void;
  onToggleTag: (tag: string) => void;
  onOpenEditCard: (card: SrsCardDto) => void;
  onResetLeech: (card: SrsCardDto) => void;
  onToggleSuspend: (card: SrsCardDto) => void;
  onDeleteCard: (cardId: string) => void;
}

const MobileCardRow = memo(function MobileCardRow({
  card,
  isChecked,
  selectedTag,
  isMutatingLeech,
  isMutatingSuspend,
  isMutatingDelete,
  onToggleSelectCard,
  onToggleTag,
  onOpenEditCard,
  onResetLeech,
  onToggleSuspend,
  onDeleteCard,
}: CardRowProps) {
  const st = formatSrsStateLabel(card.state);
  const srcBadge = formatCardSourceBadge(card.sourceType);
  const cardTags = card.tags ?? [];
  const isLeechCard = Boolean(card.isLeech || card.lapses >= 8);

  return (
    <article
      className={`kf-cv-row min-w-0 p-4 transition-colors duration-150 ${
        isLeechCard ? 'border-l-4 border-l-[#DC2626] dark:border-l-red-500' : ''
      } ${
        isChecked
          ? 'bg-[#FEF9E7] dark:bg-[#2D2516]'
          : isLeechCard
            ? 'bg-[#FFF1F2]/75 dark:bg-red-950/30'
            : 'bg-white dark:bg-[#1D1A17]'
      } ${card.isSuspended ? 'opacity-65' : ''}`}
    >
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={isChecked}
          onChange={() => onToggleSelectCard(card.id)}
          aria-label={`Chọn thẻ ${card.frontText}`}
          className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-[#1E293B] accent-[#1E293B] dark:border-[#5C5349] dark:accent-[#FACC15]"
        />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="break-words text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
              {card.frontText}
            </span>
            {card.reading && (
              <span className="break-words text-xs font-semibold text-[#92400E] dark:text-[#FBBF24]">
                ({card.reading})
              </span>
            )}
            <span
              className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${st.style}`}
            >
              {st.label}
            </span>
            {isLeechCard && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-extrabold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                Leech · {card.lapses} lần quên
              </span>
            )}
          </div>

          <div className="break-words text-sm font-semibold text-[#1E293B] dark:text-[#F3EFE6]">{card.meaningVi}</div>

          {card.contextSentence && (
            <div className="line-clamp-2 break-words text-xs text-[#57534E] dark:text-[#B5AEA4]">
              {card.contextSentence}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${srcBadge.style}`}
            >
              {srcBadge.label}
            </span>
            {cardTags.slice(0, 4).map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => onToggleTag(tag)}
                className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10px] font-bold transition-[background-color,color,border-color] duration-150 ${
                  selectedTag === tag
                    ? 'border-[#1E293B] bg-[#1E293B] text-white dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                    : 'border-[#1E293B]/25 bg-[#FCF9F0] text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]'
                }`}
              >
                <Tag className="h-2.5 w-2.5 shrink-0" />
                {tag}
              </button>
            ))}
            {cardTags.length > 4 && (
              <span className="text-[10px] font-bold text-[#57534E] dark:text-[#B5AEA4]">+{cardTags.length - 4}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
            <span>
              S={card.stability.toFixed(1)} · Reps={card.reps}
            </span>
            <span className="font-bold text-[#1E293B] dark:text-[#F3EFE6]">
              {card.isSuspended ? 'Đã tạm dừng' : formatRelativeDue(card.due)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {isLeechCard && (
              <button
                type="button"
                onClick={() => onResetLeech(card)}
                disabled={isMutatingLeech}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FACC15] px-2.5 py-1 text-xs font-extrabold text-[#1E293B] shadow-[1.5px_1.5px_0_#1E293B] transition-[background-color,opacity] duration-150 hover:bg-[#FDE047] disabled:opacity-60 dark:border-[#5C5349] dark:shadow-[1.5px_1.5px_0_#070605]"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                Học lại thẻ
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenEditCard(card)}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FEF9E7] px-2.5 py-1 text-xs font-bold text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FACC15] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#F3EFE6] dark:hover:bg-[#FACC15] dark:hover:text-[#1E293B]"
            >
              <Pencil className="h-3.5 w-3.5 shrink-0" />
              Sửa
            </button>
            <button
              type="button"
              onClick={() => onToggleSuspend(card)}
              disabled={isMutatingSuspend}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#1E293B] bg-white px-2.5 py-1 text-xs font-bold text-[#1E293B] transition-[background-color,opacity] duration-150 hover:bg-[#FBF2D5] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
            >
              {card.isSuspended ? (
                <>
                  <PlayCircle className="h-3.5 w-3.5 shrink-0 text-[#059669] dark:text-emerald-400" />
                  Mở lại
                </>
              ) : (
                <>
                  <PauseCircle className="h-3.5 w-3.5 shrink-0 text-[#B45309] dark:text-[#FBBF24]" />
                  Tạm dừng
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => onDeleteCard(card.id)}
              disabled={isMutatingDelete}
              aria-label={`Xóa thẻ ${card.frontText}`}
              className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-[#DC2626]/40 bg-white text-[#DC2626] transition-[background-color,opacity] duration-150 hover:bg-[#FEE2E2] dark:border-red-700/60 dark:bg-[#26221E] dark:text-red-400 dark:hover:bg-red-950/60"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
});

const DesktopCardRow = memo(function DesktopCardRow({
  card,
  isChecked,
  selectedTag,
  isMutatingLeech,
  isMutatingSuspend,
  isMutatingDelete,
  onToggleSelectCard,
  onToggleTag,
  onOpenEditCard,
  onResetLeech,
  onToggleSuspend,
  onDeleteCard,
}: CardRowProps) {
  const st = formatSrsStateLabel(card.state);
  const srcBadge = formatCardSourceBadge(card.sourceType);
  const cardTags = card.tags ?? [];
  const isLeechCard = Boolean(card.isLeech || card.lapses >= 8);

  return (
    <tr
      className={`kf-cv-row transition-colors duration-150 ${
        isChecked
          ? 'bg-[#FEF9E7] dark:bg-[#2D2516]'
          : isLeechCard
            ? 'bg-[#FFF1F2]/75 hover:bg-[#FFE4E6]/65 dark:bg-red-950/30 dark:hover:bg-red-950/45'
            : 'hover:bg-[#FCF9F0]/70 dark:hover:bg-[#26221E]'
      } ${card.isSuspended ? 'opacity-65' : ''}`}
    >
      <td
        className={`px-4 py-3.5 text-center align-top ${
          isLeechCard ? 'border-l-4 border-l-[#DC2626] dark:border-l-red-500' : ''
        }`}
      >
        <input
          type="checkbox"
          checked={isChecked}
          onChange={() => onToggleSelectCard(card.id)}
          aria-label={`Chọn thẻ ${card.frontText}`}
          className="mt-1 h-4 w-4 cursor-pointer rounded border-[#1E293B] accent-[#1E293B] dark:border-[#5C5349] dark:accent-[#FACC15]"
        />
      </td>
      <td className="px-4 py-3.5 align-top">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">{card.frontText}</span>
          {isLeechCard && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-extrabold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
              <AlertTriangle className="h-3 w-3" />
              Leech · {card.lapses} lần quên
            </span>
          )}
        </div>
        {card.reading && <div className="text-xs font-semibold text-[#92400E] dark:text-[#FBBF24]">{card.reading}</div>}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${srcBadge.style}`}
          >
            {srcBadge.label}
          </span>
          {cardTags.slice(0, 4).map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => onToggleTag(tag)}
              title={`Lọc theo nhãn #${tag}`}
              className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10px] font-bold transition-[background-color,color,border-color] duration-150 ${
                selectedTag === tag
                  ? 'border-[#1E293B] bg-[#1E293B] text-white dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                  : 'border-[#1E293B]/25 bg-[#FCF9F0] text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:border-[#5C5349] dark:hover:text-[#F3EFE6]'
              }`}
            >
              <Tag className="h-2.5 w-2.5" />
              {tag}
            </button>
          ))}
          {cardTags.length > 4 && (
            <span className="text-[10px] font-bold text-[#57534E] dark:text-[#B5AEA4]">+{cardTags.length - 4}</span>
          )}
        </div>
      </td>
      <td className="max-w-xs px-4 py-3.5 align-top">
        <div className="font-semibold text-[#1E293B] dark:text-[#F3EFE6]">{card.meaningVi}</div>
        {card.contextSentence && (
          <div
            title={card.contextSentence}
            className="mt-0.5 line-clamp-2 text-xs text-[#57534E] dark:text-[#B5AEA4]"
          >
            {card.contextSentence}
          </div>
        )}
      </td>
      <td className="px-4 py-3.5 align-top">
        <span
          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${st.style}`}
        >
          {st.label}
        </span>
        <div className="mt-1 text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
          S={card.stability.toFixed(1)} · Reps={card.reps}
        </div>
      </td>
      <td className="px-4 py-3.5 align-top text-xs font-bold text-[#1E293B] dark:text-[#F3EFE6]">
        {card.isSuspended ? 'Đã tạm dừng' : formatRelativeDue(card.due)}
      </td>
      <td className="px-4 py-3.5 align-top text-right">
        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
          {isLeechCard && (
            <button
              type="button"
              onClick={() => onResetLeech(card)}
              disabled={isMutatingLeech}
              title="Đặt lại trạng thái Leech và học lại thẻ từ đầu"
              className="inline-flex items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FACC15] px-2.5 py-1 text-xs font-extrabold text-[#1E293B] shadow-[1.5px_1.5px_0_#1E293B] transition-[background-color,opacity] duration-150 hover:bg-[#FDE047] disabled:opacity-60 dark:border-[#5C5349] dark:shadow-[1.5px_1.5px_0_#070605]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Học lại thẻ
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenEditCard(card)}
            title="Chỉnh sửa thẻ hoặc đổi bộ thẻ"
            className="inline-flex items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FEF9E7] px-2.5 py-1 text-xs font-bold text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FACC15] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#F3EFE6] dark:hover:bg-[#FACC15] dark:hover:text-[#1E293B]"
          >
            <Pencil className="h-3.5 w-3.5" />
            Sửa
          </button>
          <button
            type="button"
            onClick={() => onToggleSuspend(card)}
            disabled={isMutatingSuspend}
            title={card.isSuspended ? 'Kích hoạt lại thẻ' : 'Tạm dừng thẻ'}
            className="inline-flex items-center gap-1 rounded-lg border border-[#1E293B] bg-white px-2.5 py-1 text-xs font-bold text-[#1E293B] transition-[background-color,opacity] duration-150 hover:bg-[#FBF2D5] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
          >
            {card.isSuspended ? (
              <>
                <PlayCircle className="h-3.5 w-3.5 text-[#059669] dark:text-emerald-400" />
                Mở lại
              </>
            ) : (
              <>
                <PauseCircle className="h-3.5 w-3.5 text-[#B45309] dark:text-[#FBBF24]" />
                Tạm dừng
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => onDeleteCard(card.id)}
            disabled={isMutatingDelete}
            title="Xóa thẻ"
            aria-label={`Xóa thẻ ${card.frontText}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#DC2626]/40 bg-white text-[#DC2626] transition-[background-color,opacity] duration-150 hover:bg-[#FEE2E2] dark:border-red-700/60 dark:bg-[#26221E] dark:text-red-400 dark:hover:bg-red-950/60"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </td>
    </tr>
  );
});

export interface SrsCardListProps {
  cards: SrsCardDto[];
  isLoading: boolean;
  activeDeckId: string;
  filterResetKey: string;
  hasActiveFilter: boolean;
  selectedTag: string;
  selectedCardIdSet: ReadonlySet<string>;
  isMutatingLeech: boolean;
  isMutatingSuspend: boolean;
  isMutatingDelete: boolean;
  onToggleSelectCard: (cardId: string) => void;
  onToggleSelectPageCards: (cardIds: string[]) => void;
  onToggleTag: (tag: string) => void;
  onResetFilters: () => void;
  onOpenCreateCard: (deckId: string) => void;
  onOpenEditCard: (card: SrsCardDto) => void;
  onResetLeech: (card: SrsCardDto) => void;
  onToggleSuspend: (card: SrsCardDto) => void;
  onDeleteCard: (cardId: string) => void;
}

export const SrsCardList = memo(function SrsCardList({
  cards,
  isLoading,
  activeDeckId,
  filterResetKey,
  hasActiveFilter,
  selectedTag,
  selectedCardIdSet,
  isMutatingLeech,
  isMutatingSuspend,
  isMutatingDelete,
  onToggleSelectCard,
  onToggleSelectPageCards,
  onToggleTag,
  onResetFilters,
  onOpenCreateCard,
  onOpenEditCard,
  onResetLeech,
  onToggleSuspend,
  onDeleteCard,
}: SrsCardListProps) {
  const selectAllCheckboxRef = useRef<HTMLInputElement | null>(null);
  const selectAllMobileCheckboxRef = useRef<HTMLInputElement | null>(null);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  useEffect(() => {
    setPage(1);
  }, [filterResetKey]);

  const totalPages = Math.max(1, Math.ceil(cards.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const paginatedCards = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return cards.slice(start, start + pageSize);
  }, [cards, safePage, pageSize]);

  const pageCardIds = useMemo(() => paginatedCards.map((c) => c.id), [paginatedCards]);

  const selectedOnPageCount = useMemo(
    () => paginatedCards.reduce((acc, card) => acc + (selectedCardIdSet.has(card.id) ? 1 : 0), 0),
    [paginatedCards, selectedCardIdSet],
  );
  const allPageSelected =
    paginatedCards.length > 0 && selectedOnPageCount === paginatedCards.length;
  const somePageSelected = selectedOnPageCount > 0 && !allPageSelected;

  const handleToggleSelectCurrentPage = useCallback(() => {
    onToggleSelectPageCards(pageCardIds);
  }, [onToggleSelectPageCards, pageCardIds]);

  const handlePageSizeChange = useCallback((nextSize: number) => {
    setPageSize(nextSize);
    setPage(1);
  }, []);

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = somePageSelected;
    }
    if (selectAllMobileCheckboxRef.current) {
      selectAllMobileCheckboxRef.current.indeterminate = somePageSelected;
    }
  }, [somePageSelected]);

  return (
    <div id="srs-cards-top" className="scroll-mt-24">
      {/* Mobile Responsive Card List (< md) — Zero horizontal page scroll */}
      <div className="md:hidden">
        {cards.length > 0 && (
          <div className="flex items-center justify-between gap-2 border-b border-[#EFE8D5] bg-[#FCF9F0] px-4 py-2.5 dark:border-[#36302A] dark:bg-[#26221E]">
            <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-extrabold text-[#57534E] dark:text-[#B5AEA4]">
              <input
                ref={selectAllMobileCheckboxRef}
                type="checkbox"
                checked={allPageSelected}
                disabled={paginatedCards.length === 0}
                onChange={handleToggleSelectCurrentPage}
                aria-label={
                  totalPages > 1
                    ? 'Chọn tất cả thẻ trên trang hiện tại'
                    : 'Chọn tất cả thẻ đang hiển thị'
                }
                className="h-4 w-4 cursor-pointer rounded border-[#1E293B] accent-[#1E293B] dark:border-[#5C5349] dark:accent-[#FACC15]"
              />
              <span>
                {totalPages > 1
                  ? `Chọn trang này (${paginatedCards.length}/${cards.length} thẻ)`
                  : `Chọn tất cả (${cards.length} thẻ)`}
              </span>
            </label>
          </div>
        )}

        {isLoading ? (
          <div className="px-4 py-10 text-center text-sm font-semibold text-[#57534E] dark:text-[#B5AEA4]">
            Đang tải danh sách thẻ trong bộ...
          </div>
        ) : cards.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
              {!hasActiveFilter
                ? 'Bộ thẻ này chưa có thẻ nào.'
                : 'Không có thẻ nào khớp bộ lọc hiện tại.'}
            </p>
            <p className="mt-1 text-xs text-[#57534E] dark:text-[#B5AEA4]">
              {!hasActiveFilter
                ? 'Hãy thêm thẻ mới trực tiếp vào bộ này hoặc chuyển thẻ từ bộ khác sang.'
                : 'Thử chọn bộ lọc khác hoặc xóa từ khóa tìm kiếm.'}
            </p>
            {!hasActiveFilter ? (
              <button
                type="button"
                onClick={() => onOpenCreateCard(activeDeckId)}
                className="kf-btn-ink mt-3 inline-flex min-h-[44px] items-center gap-1.5 px-4 py-2 text-xs font-extrabold"
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm thẻ đầu tiên vào bộ này
              </button>
            ) : (
              <button
                type="button"
                onClick={onResetFilters}
                className="kf-btn-outline mt-3 min-h-[40px] px-4 py-1.5 text-xs font-extrabold"
              >
                Đặt lại bộ lọc
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#EFE8D5] dark:divide-[#36302A]">
            {paginatedCards.map((card) => (
              <MobileCardRow
                key={card.id}
                card={card}
                isChecked={selectedCardIdSet.has(card.id)}
                selectedTag={selectedTag}
                isMutatingLeech={isMutatingLeech}
                isMutatingSuspend={isMutatingSuspend}
                isMutatingDelete={isMutatingDelete}
                onToggleSelectCard={onToggleSelectCard}
                onToggleTag={onToggleTag}
                onOpenEditCard={onOpenEditCard}
                onResetLeech={onResetLeech}
                onToggleSuspend={onToggleSuspend}
                onDeleteCard={onDeleteCard}
              />
            ))}
          </div>
        )}
      </div>

      {/* Desktop/Tablet Card Table (md+) */}
      <div className="hidden min-w-0 overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#EFE8D5] bg-[#FCF9F0] text-xs font-extrabold tracking-wider text-[#57534E] uppercase dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
            <tr>
              <th className="w-11 px-4 py-3 text-center">
                <input
                  ref={selectAllCheckboxRef}
                  type="checkbox"
                  checked={allPageSelected}
                  disabled={paginatedCards.length === 0}
                  onChange={handleToggleSelectCurrentPage}
                  title={
                    totalPages > 1
                      ? 'Chọn tất cả thẻ trên trang hiện tại'
                      : 'Chọn tất cả thẻ đang hiển thị'
                  }
                  aria-label={
                    totalPages > 1
                      ? 'Chọn tất cả thẻ trên trang hiện tại'
                      : 'Chọn tất cả thẻ đang hiển thị'
                  }
                  className="h-4 w-4 cursor-pointer rounded border-[#1E293B] accent-[#1E293B] dark:border-[#5C5349] dark:accent-[#FACC15]"
                />
              </th>
              <th className="px-4 py-3">Thẻ tiếng Nhật</th>
              <th className="px-4 py-3">Nghĩa tiếng Việt</th>
              <th className="px-4 py-3">Trạng thái</th>
              <th className="px-4 py-3">Lịch ôn kế tiếp</th>
              <th className="px-4 py-3 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFE8D5] dark:divide-[#36302A]">
            {isLoading ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-5 py-10 text-center text-sm font-semibold text-[#57534E] dark:text-[#B5AEA4]"
                >
                  Đang tải danh sách thẻ trong bộ...
                </td>
              </tr>
            ) : cards.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-10 text-center">
                  <p className="text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                    {!hasActiveFilter
                      ? 'Bộ thẻ này chưa có thẻ nào.'
                      : 'Không có thẻ nào khớp bộ lọc hiện tại.'}
                  </p>
                  <p className="mt-1 text-xs text-[#57534E] dark:text-[#B5AEA4]">
                    {!hasActiveFilter
                      ? 'Hãy thêm thẻ mới trực tiếp vào bộ này hoặc chuyển thẻ từ bộ khác sang.'
                      : 'Thử chọn bộ lọc khác hoặc xóa từ khóa tìm kiếm.'}
                  </p>
                  {!hasActiveFilter ? (
                    <button
                      type="button"
                      onClick={() => onOpenCreateCard(activeDeckId)}
                      className="kf-btn-ink mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Thêm thẻ đầu tiên vào bộ này
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onResetFilters}
                      className="kf-btn-outline mt-3 px-4 py-1.5 text-xs font-extrabold"
                    >
                      Đặt lại bộ lọc
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              paginatedCards.map((card) => (
                <DesktopCardRow
                  key={card.id}
                  card={card}
                  isChecked={selectedCardIdSet.has(card.id)}
                  selectedTag={selectedTag}
                  isMutatingLeech={isMutatingLeech}
                  isMutatingSuspend={isMutatingSuspend}
                  isMutatingDelete={isMutatingDelete}
                  onToggleSelectCard={onToggleSelectCard}
                  onToggleTag={onToggleTag}
                  onOpenEditCard={onOpenEditCard}
                  onResetLeech={onResetLeech}
                  onToggleSuspend={onToggleSuspend}
                  onDeleteCard={onDeleteCard}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      {!isLoading && cards.length > 15 && (
        <div className="border-t border-[#EFE8D5] bg-[#FFFDF7] p-3 sm:p-4 dark:border-[#36302A] dark:bg-[#26221E]">
          <PaginationBar
            currentPage={safePage}
            totalPages={totalPages}
            totalItems={cards.length}
            pageSize={pageSize}
            pageSizeOptions={CARD_PAGE_SIZE_OPTIONS}
            itemLabel="thẻ"
            scrollTargetId="srs-cards-top"
            onPageChange={setPage}
            onPageSizeChange={handlePageSizeChange}
          />
        </div>
      )}
    </div>
  );
});
