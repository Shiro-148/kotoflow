'use client';

import { memo, useCallback, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { ArrowUp, CheckCircle2, FileText, Flag } from 'lucide-react';
import { ExamPassageBox, ExamPromptText } from '@/components/exam-content';
import { resolveMediaUrl } from '@/lib/api';
import type { ExamQuestionDto } from '@/lib/types';

export interface SharedPassageSource {
  questionNumber: number;
  questionId: string;
}

export interface ExamQuestionCardProps {
  question: ExamQuestionDto;
  questionIdx: number;
  totalInSection: number;
  sectionTitle: string;
  questionLabel: string;
  selectedOptionIndex: number | null | undefined;
  isFlagged: boolean;
  isActiveInScroll?: boolean;
  isJustJumped?: boolean;
  showMondaiBanner?: boolean;
  sharedPassageSource?: SharedPassageSource | null;
  scrollMarginTop?: number;
  viewMode?: 'single' | 'scroll';
  onSelectOption: (questionId: string, optionIndex: number, questionIdx: number) => void;
  onToggleFlag: (questionId: string) => void;
  footer?: ReactNode;
}

export const ExamQuestionCard = memo(function ExamQuestionCard({
  question,
  questionIdx,
  totalInSection,
  sectionTitle,
  questionLabel,
  selectedOptionIndex,
  isFlagged,
  isActiveInScroll = false,
  isJustJumped = false,
  showMondaiBanner = true,
  sharedPassageSource = null,
  scrollMarginTop,
  viewMode = 'single',
  onSelectOption,
  onToggleFlag,
  footer,
}: ExamQuestionCardProps) {
  // Pointer drag start position to distinguish click vs text-drag selection on radio options
  const optionPointerDownRef = useRef<{ x: number; y: number } | null>(null);

  const optionsList = useMemo(
    () => (Array.isArray(question.optionsJson) ? question.optionsJson : question.options ?? []),
    [question.optionsJson, question.options],
  );

  const questionImageSrc = useMemo(() => resolveMediaUrl(question.imageUrl), [question.imageUrl]);

  const articleStyle = useMemo<CSSProperties | undefined>(
    () => (scrollMarginTop !== undefined ? { scrollMarginTop } : undefined),
    [scrollMarginTop],
  );

  const handleScrollToSharedPassage = useCallback((sourceQuestionId: string) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const el = document.getElementById(`exam-q-${sourceQuestionId}`);
    if (!el) return;
    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  }, []);

  const hasPassage = Boolean(question.passageText && question.passageText.trim().length > 0);
  const isScrollMode = viewMode === 'scroll';

  const cardHighlightClass = isJustJumped
    ? 'border-[#1E293B] ring-2 ring-[#FACC15] ring-offset-2 ring-offset-[#FCF9F0] dark:border-[#FACC15] dark:ring-offset-[#141210]'
    : isActiveInScroll
      ? 'border-[#1E293B]/60 shadow-[0_2px_12px_rgba(30,41,59,0.06)] dark:border-[#5C5349] dark:shadow-[0_2px_12px_rgba(0,0,0,0.35)]'
      : 'border-[#D6CEB8] dark:border-[#36302A]';

  const cardPaddingClass = isScrollMode ? 'p-4 sm:p-6' : 'p-4 sm:p-7';

  return (
    <article
      id={`exam-q-${question.id}`}
      data-question-card="true"
      data-question-id={question.id}
      data-question-label={questionLabel}
      data-question-idx={questionIdx}
      style={articleStyle}
      className={`min-w-0 rounded-2xl border bg-white transition-[border-color,box-shadow] duration-200 dark:bg-[#1D1A17] ${cardPaddingClass} ${cardHighlightClass} ${
        isScrollMode ? 'scroll-mt-36' : ''
      }`}
    >
      {/* Mondai Header Strip */}
      {showMondaiBanner && (question.mondai || question.mondaiInstruction) && (
        <div className="mb-4 min-w-0 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] px-3.5 py-3 sm:mb-5 sm:px-4 dark:border-[#36302A] dark:bg-[#26221E]">
          <div className="flex select-none flex-wrap items-center gap-2">
            {question.mondai && (
              <span className="rounded-md border border-[#1E293B] bg-[#FBF2D5] px-2 py-0.5 text-xs font-extrabold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#FACC15]">
                {question.mondai}
              </span>
            )}
            <span className="min-w-0 break-words text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
              {sectionTitle}
            </span>
          </div>
          {question.mondaiInstruction && (
            <p
              data-exam-selectable="true"
              className="mt-1.5 break-words text-sm leading-relaxed text-[#334155] dark:text-[#D6CFC5]"
            >
              {question.mondaiInstruction}
            </p>
          )}
        </div>
      )}

      {/* Question Number + Skill Tag + Flag Action */}
      <div className="mb-4 flex select-none flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-8 items-center rounded-lg border border-[#1E293B] bg-[#1E293B] px-3 text-xs font-extrabold text-white tabular-nums dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]">
            Câu {questionIdx + 1} / {totalInSection}
          </span>
          <span className="rounded-full border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-0.5 text-[11px] font-bold text-[#57534E] uppercase dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
            {question.skillTag}
          </span>
          {!showMondaiBanner && question.mondai && (
            <span className="rounded-md border border-[#E7E0CC] bg-[#FBF2D5]/75 px-2 py-0.5 text-[11px] font-extrabold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#FACC15]">
              {question.mondai}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => onToggleFlag(question.id)}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition-[background-color,border-color,color] duration-150 ${
            isFlagged
              ? 'border-[#D97706] bg-[#FEF3C7] text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300'
              : 'border-[#D6CEB8] bg-white text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:border-[#5C5349] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]'
          }`}
        >
          <Flag
            className={`h-3.5 w-3.5 shrink-0 ${
              isFlagged ? 'fill-[#D97706] text-[#D97706] dark:fill-amber-400 dark:text-amber-400' : ''
            }`}
          />
          <span>{isFlagged ? 'Đã đánh dấu xem lại' : 'Đánh dấu xem lại'}</span>
        </button>
      </div>

      {/* Reading Passage (with shared-passage deduplication pill in Scroll Mode) */}
      {hasPassage &&
        (sharedPassageSource ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7E0CC] bg-[#FFFDF7] px-3.5 py-2.5 text-xs dark:border-[#36302A] dark:bg-[#26221E]">
            <div className="flex min-w-0 items-center gap-2 font-bold text-[#92400E] dark:text-amber-300">
              <FileText className="h-3.5 w-3.5 shrink-0" />
              <span className="break-words">
                Đọc chung đoạn văn với Câu {sharedPassageSource.questionNumber} ở trên
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleScrollToSharedPassage(sharedPassageSource.questionId)}
              className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-[#D6CEB8] bg-white px-2.5 py-1 text-[11px] font-extrabold text-[#1E293B] transition-[background-color,border-color] duration-150 hover:border-[#1E293B] hover:bg-[#FBF2D5] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:border-[#FACC15] dark:hover:bg-[#2F2A24]"
            >
              <ArrowUp className="h-3 w-3 shrink-0" />
              <span>Xem đoạn văn</span>
            </button>
          </div>
        ) : (
          <div data-exam-selectable="true" className="mb-5 min-w-0 max-w-full">
            <ExamPassageBox passageText={question.passageText} />
          </div>
        ))}

      {/* Illustration Image if present */}
      {questionImageSrc && (
        <figure className="mb-5 overflow-hidden rounded-2xl border border-[#D6CEB8] bg-[#FFFDF7] p-2.5 text-center sm:p-3 dark:border-[#36302A] dark:bg-[#26221E]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={questionImageSrc}
            alt={`Hình minh họa câu ${questionIdx + 1}`}
            className="mx-auto h-auto max-h-[380px] max-w-full rounded-lg bg-white object-contain"
          />
        </figure>
      )}

      {/* Prompt Text with 【...】 Underlined Highlight */}
      <div
        data-exam-selectable="true"
        className="mb-5 min-w-0 rounded-xl border border-[#EFE8D5] bg-[#FFFDF7] px-3.5 py-3.5 sm:mb-6 sm:px-4 sm:py-4 dark:border-[#36302A] dark:bg-[#26221E]"
      >
        <ExamPromptText text={question.promptText} />
      </div>

      {/* Options List (3 or 4 drag-selectable radio choices) */}
      <div
        className="space-y-2.5"
        role="radiogroup"
        aria-label={`Chọn đáp án câu ${questionIdx + 1}`}
      >
        {optionsList.map((optText, optIdx) => {
          const selected = selectedOptionIndex === optIdx;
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
                if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) {
                  return;
                }
                const sel = window.getSelection();
                if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
                  return;
                }
                onSelectOption(question.id, optIdx, questionIdx);
              }}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  onSelectOption(question.id, optIdx, questionIdx);
                }
              }}
              className={`flex min-h-[52px] w-full min-w-0 cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-[background-color,border-color,box-shadow] duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E293B] sm:px-4 sm:py-3.5 dark:focus-visible:ring-[#FACC15] ${
                selected
                  ? 'border-[#1E293B] bg-[#FBF2D5] text-[#1E293B] ring-1 ring-[#1E293B] dark:border-[#FACC15] dark:bg-[#2D2516] dark:text-[#F3EFE6] dark:ring-[#FACC15]'
                  : 'border-[#D6CEB8] bg-white text-[#1E293B] hover:border-[#1E293B]/60 hover:bg-[#FCF9F0] dark:border-[#36302A] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:border-[#5C5349] dark:hover:bg-[#2F2A24]'
              }`}
            >
              <span
                className={`mt-0.5 flex h-7 w-7 shrink-0 select-none items-center justify-center rounded-full border text-xs font-extrabold ${
                  selected
                    ? 'border-[#1E293B] bg-[#1E293B] text-white dark:border-[#FACC15] dark:bg-[#FACC15] dark:text-[#1E293B]'
                    : 'border-[#CBD5E1] bg-[#FCF9F0] text-[#57534E] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#B5AEA4]'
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
                <CheckCircle2 className="mt-1 h-4.5 w-4.5 shrink-0 select-none text-[#059669] dark:text-emerald-400" />
              )}
            </div>
          );
        })}
      </div>

      {/* Optional Footer (Prev / Next buttons in Single-Question mode) */}
      {footer}
    </article>
  );
});
