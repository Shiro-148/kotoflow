'use client';

import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  BookOpen,
  Brain,
  Check,
  Copy,
  Languages,
  Loader2,
  NotebookPen,
  Volume2,
  X,
} from 'lucide-react';
import { JlptBadge } from './ui-helpers';
import type { ExamTextSelection } from '@/hooks/use-text-selection';
import { ApiError, dictionaryApi } from '@/lib/api';
import type { EnrichTermResponseDto, ExamNoteDto } from '@/lib/types';

declare module 'react' {
  interface HTMLAttributes<T> {
    focusgroup?: string;
  }
}

export type ExamToolbarMode = 'strict' | 'practice' | 'review';

export interface ExamSelectionToolbarProps {
  mode: ExamToolbarMode;
  selection: ExamTextSelection | null;
  isFinePointer: boolean;
  pointerInToolbarRef?: MutableRefObject<boolean>;
  stickyHeaderHeight?: number;
  findDuplicateNote: (text: string) => ExamNoteDto | undefined;
  onPinNote: (input: {
    surfaceText: string;
    questionId?: string | null;
    questionLabel?: string | null;
    contextSentence?: string | null;
    lemma?: string | null;
    reading?: string | null;
    meaningVi?: string | null;
  }) => Promise<{ created: boolean; note: ExamNoteDto }>;
  onOpenNoteInDrawer: (opts: { noteId: string; focusField?: 'userNote' | 'meaningVi' | 'card' }) => void;
  onSaveSingleSrs?: (input: {
    surfaceText: string;
    questionId?: string | null;
    questionLabel?: string | null;
    contextSentence?: string | null;
    lemma?: string | null;
    reading?: string | null;
    meaningVi?: string | null;
  }) => Promise<{ status: 'added' | 'exists'; deckId?: string }>;
  onClearSelection?: () => void;
}

const POS_LABELS_VI: Record<string, string> = {
  noun: 'Danh từ',
  verb: 'Động từ',
  adjective: 'Tính từ',
  adverb: 'Phó từ',
  particle: 'Trợ từ',
  auxiliary: 'Trợ động từ',
  conjunction: 'Liên từ',
  expression: 'Cụm từ',
  名詞: 'Danh từ',
  動詞: 'Động từ',
  形容詞: 'Tính từ -i',
  形状詞: 'Tính từ -na',
  副詞: 'Phó từ',
};

function legacyCopy(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  textarea.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return ok;
}

async function copyTextResilient(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return legacyCopy(text);
    }
  }
  return legacyCopy(text);
}

function speakJapanese(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'ja-JP';
    utter.rate = 0.92;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore unsupported speech synthesis
  }
}

export const ExamSelectionToolbar = memo(function ExamSelectionToolbar({
  mode,
  selection,
  isFinePointer,
  pointerInToolbarRef,
  stickyHeaderHeight = 76,
  findDuplicateNote,
  onPinNote,
  onOpenNoteInDrawer,
  onSaveSingleSrs,
  onClearSelection,
}: ExamSelectionToolbarProps) {
  const isStrict = mode === 'strict';

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const contentWrapRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);

  // Snapshot cached when selection opens (kept alive while inline Quick Lookup mini-card is open)
  const [cachedSelection, setCachedSelection] = useState<ExamTextSelection | null>(null);
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<EnrichTermResponseDto | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const [copied, setCopied] = useState(false);
  const [pinning, setPinning] = useState(false);
  const [srsState, setSrsState] = useState<'idle' | 'saving' | 'added' | 'exists' | 'error'>('idle');
  const [srsFeedback, setSrsFeedback] = useState<string | null>(null);

  // Screen reader live announcement with \u00A0 dedup for VoiceOver
  const [liveMessage, setLiveMessage] = useState('');
  const liveParityRef = useRef(false);

  const [coords, setCoords] = useState<{ top: number; left: number; placedBelow: boolean }>({
    top: -9999,
    left: -9999,
    placedBelow: false,
  });

  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lookupReqIdRef = useRef(0);
  const measureRafRef = useRef<number | null>(null);
  const lastSizeRef = useRef<{ width: number; toolbarHeight: number; totalHeight: number }>({
    width: 340,
    toolbarHeight: 42,
    totalHeight: 42,
  });

  const announce = useCallback((msg: string) => {
    liveParityRef.current = !liveParityRef.current;
    setLiveMessage(liveParityRef.current ? msg : `${msg}\u00A0`);
  }, []);

  // Sync cached snapshot with active selection
  useEffect(() => {
    if (selection) {
      setCachedSelection(selection);
      setCopied(false);
      setSrsState('idle');
      setSrsFeedback(null);
      // If text changed while lookup card was open, reset lookup
      setLookupResult((prev) => (prev && prev.surface === selection.text ? prev : null));
      setLookupError(null);
    } else if (!lookupOpen) {
      setCachedSelection(null);
      setLookupResult(null);
      setLookupError(null);
      setSrsState('idle');
      setSrsFeedback(null);
    }
  }, [selection, lookupOpen]);

  // Never allow Quick Lookup in strict mode
  useEffect(() => {
    if (isStrict && lookupOpen) {
      setLookupOpen(false);
      setLookupResult(null);
    }
  }, [isStrict, lookupOpen]);

  const activeSelection = selection ?? (lookupOpen ? cachedSelection : null);
  const showCopyBtn = !isStrict;
  const showQuickLookupBtn = !isStrict && Boolean(activeSelection?.canQuickLookup);
  const showPinActions = Boolean(activeSelection?.canPin);
  const showDirectSrsBtn = !isStrict && showPinActions && Boolean(onSaveSingleSrs);
  const isOpen = Boolean(
    activeSelection && (showCopyBtn || showQuickLookupBtn || showPinActions),
  );

  const closeAll = useCallback(() => {
    setLookupOpen(false);
    setLookupResult(null);
    setLookupError(null);
    setCachedSelection(null);
    onClearSelection?.();
  }, [onClearSelection]);

  const computeClampedCoords = useCallback(
    (
      selRect: ExamTextSelection['rect'],
      measuredW: number,
      toolbarHeight: number,
      totalHeight: number,
    ) => {
      const margin = 8;
      const viewportW = window.innerWidth;
      const viewportH = window.innerHeight;
      const maxAllowedW = Math.max(160, viewportW - margin * 2);
      const toolbarWidth = Math.min(
        maxAllowedW,
        measuredW > 0 ? measuredW : Math.min(340, maxAllowedW),
      );
      const centerX = selRect.left + selRect.width / 2;
      const maxLeft = Math.max(margin, viewportW - toolbarWidth - margin);
      const clampedLeft = Math.round(
        Math.max(margin, Math.min(maxLeft, centerX - toolbarWidth / 2)),
      );

      const wouldCollideHeader = selRect.top < stickyHeaderHeight + toolbarHeight + margin;
      const placedBelow = wouldCollideHeader;
      const rawTop = placedBelow ? selRect.bottom + 10 : selRect.top - toolbarHeight - 10;
      const maxTop = Math.max(margin, viewportH - totalHeight - margin);
      const minTop = Math.min(stickyHeaderHeight + 4, maxTop);
      const clampedTop = Math.round(Math.max(minTop, Math.min(maxTop, rawTop)));

      return { top: clampedTop, left: clampedLeft, placedBelow };
    },
    [stickyHeaderHeight],
  );

  // Measure layout cleanly inside requestAnimationFrame to prevent forced synchronous reflow
  const scheduleRecomputeCoords = useCallback(() => {
    if (!isOpen || !activeSelection || !isFinePointer || typeof window === 'undefined') return;
    if (measureRafRef.current !== null) {
      cancelAnimationFrame(measureRafRef.current);
    }
    measureRafRef.current = requestAnimationFrame(() => {
      measureRafRef.current = null;
      const contentRect = contentWrapRef.current?.getBoundingClientRect();
      const barRect = toolbarRef.current?.getBoundingClientRect();
      const measuredW = Math.max(
        barRect && barRect.width > 0 ? barRect.width : 0,
        contentRect && contentRect.width > 0 ? contentRect.width : 0,
      );
      const toolbarHeight = barRect && barRect.height > 0 ? barRect.height : 42;
      const totalHeight =
        contentRect && contentRect.height > 0 ? contentRect.height : toolbarHeight;

      if (measuredW > 0) {
        lastSizeRef.current = { width: measuredW, toolbarHeight, totalHeight };
      }

      const next = computeClampedCoords(
        activeSelection.rect,
        measuredW || lastSizeRef.current.width,
        toolbarHeight,
        totalHeight,
      );

      setCoords((prev) =>
        prev.top === next.top && prev.left === next.left && prev.placedBelow === next.placedBelow
          ? prev
          : next,
      );
    });
  }, [isOpen, activeSelection, isFinePointer, computeClampedCoords]);

  // Sync top-layer Popover API & schedule rAF layout measurement (0 forced synchronous reflow)
  useEffect(() => {
    const el = popoverRef.current;
    if (!el) return;
    const supportsPopover = typeof el.showPopover === 'function';

    if (!isOpen || !activeSelection) {
      if (measureRafRef.current !== null) {
        cancelAnimationFrame(measureRafRef.current);
        measureRafRef.current = null;
      }
      if (supportsPopover) {
        try {
          if (el.matches(':popover-open')) {
            el.hidePopover();
          }
        } catch {
          // ignore
        }
      }
      return;
    }

    // Immediate zero-DOM-read initial placement using cached dimensions before rAF refines
    if (isFinePointer && typeof window !== 'undefined') {
      const est = computeClampedCoords(
        activeSelection.rect,
        lastSizeRef.current.width,
        lastSizeRef.current.toolbarHeight,
        lastSizeRef.current.totalHeight,
      );
      setCoords((prev) =>
        prev.top === est.top && prev.left === est.left && prev.placedBelow === est.placedBelow
          ? prev
          : est,
      );
    }

    if (supportsPopover) {
      try {
        if (!el.matches(':popover-open')) {
          el.showPopover();
        }
      } catch {
        // ignore if already open
      }
    }

    scheduleRecomputeCoords();

    return () => {
      if (measureRafRef.current !== null) {
        cancelAnimationFrame(measureRafRef.current);
        measureRafRef.current = null;
      }
    };
  }, [
    isOpen,
    activeSelection,
    isFinePointer,
    stickyHeaderHeight,
    mode,
    lookupOpen,
    lookupLoading,
    lookupResult,
    lookupError,
    srsFeedback,
    computeClampedCoords,
    scheduleRecomputeCoords,
  ]);

  // Re-clamp floating popover on viewport resize inside rAF so narrow screens never clip
  useEffect(() => {
    if (!isOpen || !isFinePointer || typeof window === 'undefined') return;
    const onResize = () => scheduleRecomputeCoords();
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, [isOpen, isFinePointer, scheduleRecomputeCoords]);

  // Close lookup popover on outside pointerdown or Escape
  useEffect(() => {
    if (!lookupOpen) return;
    const onDocPointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target?.closest('[data-exam-selection-toolbar]')) return;
      setLookupOpen(false);
    };
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAll();
      }
    };
    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('keydown', onDocKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      document.removeEventListener('keydown', onDocKeyDown);
    };
  }, [lookupOpen, closeAll]);

  // Cleanup copied timer
  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const duplicateNote = activeSelection ? findDuplicateNote(activeSelection.text) : undefined;

  const preserveSelectionOnPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (pointerInToolbarRef) {
      pointerInToolbarRef.current = true;
    }
    e.preventDefault();
  };

  // Lightweight roving-tabindex arrow fallback when browser lacks focusgroup support
  const handleToolbarKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeAll();
      return;
    }
    if (typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype) {
      return;
    }
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') {
      return;
    }
    const buttons = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
    );
    if (buttons.length <= 1) return;
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (idx < 0) return;

    e.preventDefault();
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % buttons.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = buttons.length - 1;
    buttons[nextIdx]?.focus();
  };

  const handleCopy = async () => {
    if (isStrict || !activeSelection) return;
    const ok = await copyTextResilient(activeSelection.rawText || activeSelection.text);
    if (ok) {
      setCopied(true);
      announce(`Đã sao chép "${activeSelection.text.slice(0, 40)}"`);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 1600);
    } else {
      announce('Không thể sao chép tự động. Hãy dùng Ctrl+C.');
    }
  };

  const handlePin = async (openAndFocusMemo = false) => {
    if (!activeSelection || !activeSelection.canPin || pinning) return;

    // If already pinned, focus existing note in drawer cleanly
    if (duplicateNote) {
      announce(`"${activeSelection.text}" đã có trong Sổ từ. Đang mở Sổ từ.`);
      onOpenNoteInDrawer({
        noteId: duplicateNote.id,
        focusField: openAndFocusMemo ? 'userNote' : 'card',
      });
      setLookupOpen(false);
      return;
    }

    setPinning(true);
    try {
      const enrichedMeaning =
        !isStrict && lookupResult
          ? lookupResult.meaningsVi?.[0] || lookupResult.meaningsEn?.[0] || null
          : null;

      const res = await onPinNote({
        surfaceText: activeSelection.text,
        questionId: activeSelection.questionId,
        questionLabel: activeSelection.questionLabel,
        contextSentence: activeSelection.contextSentence,
        ...(!isStrict && lookupResult
          ? {
              lemma: lookupResult.lemma || null,
              reading: lookupResult.reading || null,
              meaningVi: enrichedMeaning,
            }
          : {}),
      });

      announce(
        res.created
          ? `Đã ghim "${activeSelection.text}" vào Sổ từ đề thi.`
          : `"${activeSelection.text}" đã có trong Sổ từ đề thi.`,
      );

      if (openAndFocusMemo) {
        setLookupOpen(false);
        onOpenNoteInDrawer({ noteId: res.note.id, focusField: 'userNote' });
      }
    } catch {
      announce('Không thể ghim từ lúc này.');
    } finally {
      setPinning(false);
    }
  };

  const handleQuickLookup = async () => {
    // Hard Strict-mode zero-spoiler guard
    if (isStrict || !activeSelection || !activeSelection.canQuickLookup) return;

    if (lookupOpen && lookupResult?.surface === activeSelection.text) {
      setLookupOpen(false);
      return;
    }

    setLookupOpen(true);
    setLookupLoading(true);
    setLookupError(null);
    const reqId = ++lookupReqIdRef.current;

    try {
      const res = await dictionaryApi.enrich(activeSelection.text);
      if (reqId !== lookupReqIdRef.current) return;
      setLookupResult(res);
      announce(
        res.reading
          ? `Đã tra "${res.lemma || activeSelection.text}", cách đọc ${res.reading}`
          : `Đã tra "${res.lemma || activeSelection.text}"`,
      );
    } catch (err) {
      if (reqId !== lookupReqIdRef.current) return;
      setLookupError(
        err instanceof ApiError
          ? err.message
          : 'Không thể kết nối từ điển nhanh lúc này. Bạn vẫn có thể ghim từ vào Sổ từ.',
      );
    } finally {
      if (reqId === lookupReqIdRef.current) {
        setLookupLoading(false);
      }
    }
  };

  const handleSaveSingleSrs = async () => {
    if (isStrict || !activeSelection || !activeSelection.canPin || !onSaveSingleSrs) return;
    if (srsState === 'saving') return;

    setSrsState('saving');
    setSrsFeedback(null);
    try {
      const enrichedMeaning =
        lookupResult?.meaningsVi?.length
          ? lookupResult.meaningsVi.slice(0, 3).join('; ')
          : lookupResult?.meaningsEn?.length
            ? lookupResult.meaningsEn.slice(0, 3).join('; ')
            : null;

      const res = await onSaveSingleSrs({
        surfaceText: activeSelection.text,
        questionId: activeSelection.questionId,
        questionLabel: activeSelection.questionLabel,
        contextSentence: activeSelection.contextSentence,
        lemma: lookupResult?.lemma || null,
        reading: lookupResult?.reading || null,
        meaningVi: enrichedMeaning,
      });
      setSrsState(res.status);
      const msg =
        res.status === 'added'
          ? 'Đã lưu vào bộ Flashcard đề này!'
          : 'Từ này đã có sẵn trong bộ Flashcard.';
      setSrsFeedback(msg);
      announce(msg);
    } catch (err) {
      setSrsState('error');
      const msg =
        err instanceof ApiError ? err.message : 'Không thể lưu thẻ SRS lúc này.';
      setSrsFeedback(msg);
      announce(msg);
    }
  };

  // GPU-composited positioning via independent `translate` property so it composes cleanly
  // with `.kf-selection-popover[popover]` `@starting-style` `transform` enter/exit transitions
  const popoverStyle: React.CSSProperties = isFinePointer
    ? {
        position: 'fixed',
        top: 0,
        left: 0,
        translate: `${coords.left}px ${coords.top}px`,
        maxWidth: 'calc(100vw - 16px)',
        zIndex: 60,
      }
    : {
        position: 'fixed',
        inset: 'auto 8px max(8px, env(safe-area-inset-bottom)) 8px',
        maxWidth: 'calc(100vw - 16px)',
        zIndex: 60,
      };

  const posLabel = lookupResult?.pos
    ? POS_LABELS_VI[lookupResult.pos.toLowerCase()] ||
      POS_LABELS_VI[lookupResult.pos] ||
      lookupResult.pos
    : null;

  const lookupCard = !isStrict && lookupOpen && activeSelection ? (
    <div
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={preserveSelectionOnPointerDown}
      className={`max-h-[min(58dvh,420px)] w-[min(360px,calc(100vw-16px))] max-w-full overflow-y-auto overscroll-contain rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-3.5 text-[#1E293B] shadow-[4px_4px_0_#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[4px_4px_0_#070605] ${
        isFinePointer ? 'mt-2' : 'mb-2 w-full'
      }`}
    >
      <div className="flex items-start justify-between gap-2 border-b border-[#E7E0CC] pb-2 dark:border-[#36302A]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-1.5">
            <span className="text-lg font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
              {lookupResult?.lemma || activeSelection.text}
            </span>
            {lookupResult?.reading &&
              lookupResult.reading !== (lookupResult.lemma || activeSelection.text) && (
                <span className="text-xs font-bold text-[#92400E] dark:text-amber-300">
                  ({lookupResult.reading})
                </span>
              )}
            <JlptBadge level={lookupResult?.jlptLevel} className="px-2 py-0 text-[10px]" />
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
            {posLabel && (
              <span className="rounded border border-[#E7E0CC] bg-white px-1.5 py-0.5 text-[10px] font-bold dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
                {posLabel}
              </span>
            )}
            {lookupResult?.lemma && lookupResult.lemma !== activeSelection.text && (
              <span>
                Trong đề:{' '}
                <strong className="text-[#1E293B] dark:text-[#F3EFE6]">{activeSelection.text}</strong>
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => speakJapanese(lookupResult?.lemma || activeSelection.text)}
            title="Phát âm tiếng Nhật"
            aria-label="Phát âm tiếng Nhật"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FACC15] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#FACC15] dark:hover:text-[#1E293B]"
          >
            <Volume2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setLookupOpen(false)}
            title="Đóng bảng tra nhanh"
            aria-label="Đóng bảng tra nhanh"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D6CEB8] bg-white text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:border-[#5C5349] dark:hover:text-[#F3EFE6]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="mt-2.5 space-y-2 text-xs">
        {lookupLoading ? (
          <div className="flex items-center gap-2 py-2 font-semibold text-[#57534E] dark:text-[#B5AEA4]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#92400E] dark:text-amber-400" />
            <span>Đang phân tích cách đọc &amp; tra nghĩa...</span>
          </div>
        ) : lookupError ? (
          <p className="rounded-lg border border-[#FCA5A5] bg-[#FEE2E2] px-2.5 py-2 font-semibold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
            {lookupError}
          </p>
        ) : lookupResult ? (
          <>
            {lookupResult.meaningsVi && lookupResult.meaningsVi.length > 0 ? (
              <div className="rounded-xl border border-[#E7E0CC] bg-white px-3 py-2 dark:border-[#36302A] dark:bg-[#26221E]">
                <div className="text-[10px] font-extrabold tracking-wider text-[#92400E] uppercase dark:text-amber-300">
                  Nghĩa tiếng Việt
                </div>
                <p className="mt-0.5 text-[13px] font-bold leading-snug text-[#1E293B] dark:text-[#F3EFE6]">
                  {lookupResult.meaningsVi.slice(0, 3).join('; ')}
                </p>
                {lookupResult.meaningsEn && lookupResult.meaningsEn.length > 0 && (
                  <p className="mt-1 flex flex-wrap items-baseline gap-1.5 text-[11px] text-[#57534E] dark:text-[#B5AEA4]">
                    <span className="rounded border border-[#E7E0CC] bg-[#FCF9F0] px-1 py-0 text-[9px] font-extrabold tracking-wide text-[#57534E] uppercase dark:border-[#36302A] dark:bg-[#1D1A17] dark:text-[#B5AEA4]">
                      JMdict EN
                    </span>
                    <span>{lookupResult.meaningsEn.slice(0, 3).join('; ')}</span>
                  </p>
                )}
              </div>
            ) : lookupResult.meaningsEn && lookupResult.meaningsEn.length > 0 ? (
              <div className="rounded-xl border border-[#E7E0CC] bg-white px-3 py-2 dark:border-[#36302A] dark:bg-[#26221E]">
                <div className="flex items-center gap-1.5">
                  <span className="rounded border border-[#1E293B]/30 bg-[#FEF6D8] px-1.5 py-0.5 text-[9px] font-extrabold tracking-wider text-[#92400E] uppercase dark:border-amber-700/60 dark:bg-[#2D2516] dark:text-amber-300">
                    JMdict EN
                  </span>
                  <span className="text-[10px] font-extrabold tracking-wider text-[#57534E] uppercase dark:text-[#B5AEA4]">
                    Nghĩa tiếng Anh
                  </span>
                </div>
                <p className="mt-1 text-[13px] font-bold leading-snug text-[#1E293B] dark:text-[#F3EFE6]">
                  {lookupResult.meaningsEn.slice(0, 4).join('; ')}
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-[#E7E0CC] bg-white px-3 py-2 dark:border-[#36302A] dark:bg-[#26221E]">
                <p className="font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                  Chưa có nghĩa sẵn trong từ điển nội bộ — đã tự điền dạng gốc &amp; cách đọc. Bạn có thể nhập nghĩa khi ghim vào Sổ từ.
                </p>
              </div>
            )}

            {/* Component token matches for OOV compounds */}
            {lookupResult.componentMatches && lookupResult.componentMatches.length > 0 && (
              <div className="rounded-xl border border-[#E7E0CC] bg-[#FFFDF7] px-2.5 py-2 dark:border-[#36302A] dark:bg-[#26221E]">
                <div className="mb-1 text-[10px] font-extrabold tracking-wider text-[#57534E] uppercase dark:text-[#B5AEA4]">
                  Thành phần từ ghép
                </div>
                <div className="space-y-1">
                  {lookupResult.componentMatches.slice(0, 3).map((cm, idx) => {
                    const hasVi = Boolean(cm.meaningsVi && cm.meaningsVi.length > 0);
                    const gloss = hasVi
                      ? cm.meaningsVi.slice(0, 2).join(', ')
                      : (cm.meaningsEn ?? []).slice(0, 2).join(', ');
                    return (
                      <div key={`${cm.lemma}-${idx}`} className="flex items-baseline gap-1.5">
                        <span className="font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                          {cm.lemma}
                        </span>
                        {cm.reading && (
                          <span className="text-[11px] text-[#92400E] dark:text-amber-300">
                            ({cm.reading})
                          </span>
                        )}
                        {!hasVi && gloss && (
                          <span className="shrink-0 rounded border border-[#E7E0CC] bg-[#FCF9F0] px-1 text-[9px] font-extrabold text-[#57534E] dark:border-[#36302A] dark:bg-[#1D1A17] dark:text-[#B5AEA4]">
                            EN
                          </span>
                        )}
                        <span className="truncate text-[#57534E] dark:text-[#B5AEA4]">{gloss}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Component Kanji Han-Viet hints */}
            {lookupResult.componentKanji && lookupResult.componentKanji.length > 0 && (
              <div>
                <div className="mb-1 flex items-center gap-1 text-[10px] font-extrabold tracking-wider text-[#57534E] uppercase dark:text-[#B5AEA4]">
                  <Languages className="h-3 w-3 text-[#92400E] dark:text-amber-400" />
                  <span>Gợi ý Hán Việt</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {lookupResult.componentKanji.slice(0, 6).map((k) => {
                    const meaningHint = k.meaningVi || k.meaningEn || '';
                    return (
                      <span
                        key={k.character}
                        title={
                          [
                            k.hanViet ? `Hán Việt: ${k.hanViet}` : null,
                            meaningHint || null,
                          ]
                            .filter(Boolean)
                            .join(' — ') || undefined
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-[#1E293B]/30 bg-[#FEF6D8] px-2 py-0.5 text-[11px] font-extrabold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#F3EFE6]"
                      >
                        <span>{k.character}</span>
                        {k.hanViet && (
                          <span className="uppercase text-[#92400E] dark:text-amber-300">
                            ({k.hanViet})
                          </span>
                        )}
                        {!k.hanViet && meaningHint && (
                          <span className="max-w-[96px] truncate font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                            {meaningHint}
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        ) : null}

        {/* Mini-card 1-click actions */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => void handlePin(false)}
            disabled={pinning}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-[background-color,color] duration-150 dark:border-[#5C5349] ${
              duplicateNote
                ? 'bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                : 'bg-[#FBF2D5] text-[#1E293B] hover:bg-[#FACC15] dark:bg-[#2D2516] dark:text-[#F3EFE6] dark:hover:bg-[#FACC15] dark:hover:text-[#1E293B]'
            }`}
          >
            {pinning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : duplicateNote ? (
              <BookmarkCheck className="h-3.5 w-3.5" />
            ) : (
              <BookmarkPlus className="h-3.5 w-3.5" />
            )}
            <span>{duplicateNote ? 'Đã ghim (Xem sổ từ)' : 'Ghim vào sổ từ'}</span>
          </button>

          {showDirectSrsBtn && (
            <button
              type="button"
              onClick={() => void handleSaveSingleSrs()}
              disabled={srsState === 'saving'}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-[background-color,color] duration-150 ${
                srsState === 'added' || srsState === 'exists'
                  ? 'bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'bg-[#1E293B] text-white hover:bg-[#0F172A] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210] dark:hover:bg-white'
              }`}
            >
              {srsState === 'saving' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : srsState === 'added' || srsState === 'exists' ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Brain className="h-3.5 w-3.5" />
              )}
              <span>
                {srsState === 'added'
                  ? 'Đã lưu SRS'
                  : srsState === 'exists'
                    ? 'Đã có SRS'
                    : 'Lưu thẳng 1 thẻ SRS'}
              </span>
            </button>
          )}
        </div>

        {srsFeedback && (
          <p
            className={`text-[11px] font-bold ${
              srsState === 'error'
                ? 'text-[#DC2626] dark:text-red-400'
                : 'text-[#065F46] dark:text-emerald-300'
            }`}
          >
            {srsFeedback}
          </p>
        )}
      </div>
    </div>
  ) : null;

  return (
    <>
      {/* Outside status live region (voiceover/SR dedup via \u00A0) */}
      <span role="status" aria-live="polite" className="sr-only">
        {liveMessage}
      </span>

      <div
        ref={popoverRef}
        popover="manual"
        data-exam-selection-toolbar="true"
        style={popoverStyle}
        className="kf-selection-popover max-w-[calc(100vw-16px)]"
      >
        {isOpen && activeSelection && (
          <div ref={contentWrapRef} className="flex max-w-[calc(100vw-16px)] flex-col items-center">
            {/* On touch bottom dock, render lookup card ABOVE the bar */}
            {!isFinePointer && lookupCard}

            {/* Floating / Bottom-docked Action Toolbar */}
            <div
              ref={toolbarRef}
              role="toolbar"
              focusgroup="toolbar wrap"
              aria-label="Thao tác với văn bản đã chọn"
              onKeyDown={handleToolbarKeyDown}
              onMouseDown={(e) => e.preventDefault()}
              onPointerDown={preserveSelectionOnPointerDown}
              className={`flex max-w-[calc(100vw-16px)] flex-wrap items-center gap-1 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#1E293B] px-1.5 py-1.5 text-white shadow-[3px_3px_0_#FACC15] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] ${
                isFinePointer ? '' : 'w-full justify-between px-2 py-2'
              }`}
            >
              {/* 1. Resilient Copy (Practice & Review only; hidden in Strict exam mode) */}
              {showCopyBtn && (
                <button
                  type="button"
                  data-copied={copied ? 'true' : 'false'}
                  onClick={() => void handleCopy()}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-extrabold transition-[background-color,color] duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] ${
                    copied
                      ? 'bg-[#059669] text-white'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? 'Đã chép' : 'Sao chép'}</span>
                </button>
              )}

              {/* 2. Practice & Review ONLY: Quick Lookup */}
              {showQuickLookupBtn && (
                <button
                  type="button"
                  onClick={() => void handleQuickLookup()}
                  aria-expanded={lookupOpen}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-extrabold transition-[background-color,color] duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] ${
                    lookupOpen
                      ? 'bg-[#FACC15] text-[#1E293B]'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>Tra nhanh</span>
                </button>
              )}

              {/* 3. Pin to Exam Word Notes (Strict = "Ghim từ", Practice/Review = "Ghim sổ từ") */}
              {showPinActions && (
                <button
                  type="button"
                  onClick={() => void handlePin(false)}
                  disabled={pinning}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-extrabold transition-[background-color,color] duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] ${
                    duplicateNote
                      ? 'bg-[#D1FAE5] text-[#065F46] hover:bg-[#A7F3D0]'
                      : 'bg-[#FACC15] text-[#1E293B] hover:bg-[#FDE047]'
                  }`}
                >
                  {pinning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : duplicateNote ? (
                    <BookmarkCheck className="h-3.5 w-3.5" />
                  ) : (
                    <BookmarkPlus className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {duplicateNote
                      ? 'Đã ghim'
                      : isStrict
                        ? 'Ghim từ'
                        : 'Ghim sổ từ'}
                  </span>
                </button>
              )}

              {/* 4a. Strict Mode ONLY: Pin + Personal Memo */}
              {isStrict && showPinActions && (
                <button
                  type="button"
                  onClick={() => void handlePin(true)}
                  disabled={pinning}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-2.5 py-1.5 text-xs font-extrabold text-white transition-[background-color] duration-150 hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
                >
                  <NotebookPen className="h-3.5 w-3.5" />
                  <span>Ghim + Ghi chú</span>
                </button>
              )}

              {/* 4b. Practice & Review ONLY: Direct 1-click Save SRS */}
              {showDirectSrsBtn && (
                <button
                  type="button"
                  onClick={() => void handleSaveSingleSrs()}
                  disabled={srsState === 'saving'}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-extrabold transition-[background-color,color] duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] ${
                    srsState === 'added' || srsState === 'exists'
                      ? 'bg-[#059669] text-white'
                      : 'bg-[#38BDF8] text-[#0F172A] hover:bg-[#7DD3FC]'
                  }`}
                >
                  {srsState === 'saving' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : srsState === 'added' || srsState === 'exists' ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Brain className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {srsState === 'added'
                      ? 'Đã lưu SRS'
                      : srsState === 'exists'
                        ? 'Có trong SRS'
                        : 'Lưu SRS'}
                  </span>
                </button>
              )}

              {/* Mobile close pill */}
              {!isFinePointer && (
                <button
                  type="button"
                  onClick={closeAll}
                  aria-label="Đóng thanh thao tác"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-white/80 hover:bg-white/20"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Desktop inline status feedback when lookup card isn't open */}
            {!lookupOpen && srsFeedback && (
              <div className="mt-1.5 rounded-lg border border-[#1E293B] bg-[#FCF9F0] px-2.5 py-1 text-[11px] font-bold text-[#065F46] shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-emerald-300 dark:shadow-[2px_2px_0_#070605]">
                {srsFeedback}
              </div>
            )}

            {/* On desktop, render lookup card BELOW the toolbar */}
            {isFinePointer && lookupCard}
          </div>
        )}
      </div>
    </>
  );
});
