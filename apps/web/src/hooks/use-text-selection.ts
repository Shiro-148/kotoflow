'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const JAPANESE_CHAR_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF\u3400-\u4DBF]/;
const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;
const SENTENCE_BOUNDARY_RE = /[。！？!?\n]/;

export const MAX_PIN_CHARS = 200;
export const MAX_QUICK_LOOKUP_CHARS = 40;

export interface SelectionRectSnapshot {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface ExamTextSelection {
  /** Cleaned selected text with 【】 and excess whitespace normalized (for lookup / pinning) */
  text: string;
  /** Raw trimmed selected text preserving multi-line copy fidelity (with zero-width chars removed) */
  rawText: string;
  /** Surrounding Japanese sentence extracted using 。！？\n boundaries */
  contextSentence: string;
  questionId: string | null;
  questionLabel: string | null;
  hasJapanese: boolean;
  canPin: boolean;
  canQuickLookup: boolean;
  rect: SelectionRectSnapshot;
}

export interface UseTextSelectionOptions {
  /** Disable selection tracking (e.g. while loading) */
  disabled?: boolean;
  /** Reset selection immediately when this key changes (e.g. question or section switch) */
  resetKey?: string | number;
  /** Sticky header height in px to dismiss scrolled-under desktop selection */
  stickyHeaderHeight?: number;
}

function isEditableElement(node: Node | null): boolean {
  if (!node) return false;
  const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  if (!el) return false;
  if (el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) {
    return true;
  }
  return false;
}

function isSelectIgnored(node: Node, stopAt: Element): boolean {
  let cur: Element | null =
    node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  while (cur && cur !== stopAt) {
    if (
      cur.classList.contains('select-none') ||
      cur.getAttribute('aria-hidden') === 'true' ||
      cur.hasAttribute('data-select-ignore')
    ) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function cleanSelectionText(raw: string): string {
  return raw
    .replace(ZERO_WIDTH_RE, '')
    .replace(/[【】]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanRawCopyText(raw: string): string {
  return raw.replace(ZERO_WIDTH_RE, '').replace(/[【】]/g, '').trim();
}

function extractContextSentence(selectableEl: Element, range: Range): string {
  const startEl =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element)
      : range.startContainer.parentElement;

  const candidateBlock =
    startEl?.closest('p, li, td, th, [data-exam-sentence-block]') ?? selectableEl;
  const blockEl = selectableEl.contains(candidateBlock) ? candidateBlock : selectableEl;

  const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT);
  let fullText = '';
  let selStart = -1;
  let selEnd = -1;

  let current = walker.nextNode();
  while (current) {
    if (!isSelectIgnored(current, blockEl)) {
      const nodeText = (current.textContent ?? '').replace(ZERO_WIDTH_RE, '');
      const nodeStart = fullText.length;

      if (current === range.startContainer) {
        selStart = nodeStart + Math.min(range.startOffset, nodeText.length);
      }
      if (current === range.endContainer) {
        selEnd = nodeStart + Math.min(range.endOffset, nodeText.length);
      }

      fullText += nodeText;
    }
    current = walker.nextNode();
  }

  const normalizedFull = fullText.replace(/[【】]/g, '');
  if (!normalizedFull.trim()) {
    return cleanSelectionText(range.toString());
  }

  // Fallback offset search if start/end were element nodes
  const needle = cleanSelectionText(range.toString());
  if (selStart < 0 || selEnd < 0 || selEnd < selStart) {
    const idx = needle ? normalizedFull.indexOf(needle) : -1;
    if (idx >= 0) {
      selStart = idx;
      selEnd = idx + needle.length;
    } else {
      selStart = 0;
      selEnd = Math.min(normalizedFull.length, 120);
    }
  } else {
    // Adjust offsets slightly for stripped 【】 characters before selStart
    const beforeStart = fullText.slice(0, selStart);
    const removedBeforeStart = (beforeStart.match(/[【】]/g) ?? []).length;
    const beforeEnd = fullText.slice(0, selEnd);
    const removedBeforeEnd = (beforeEnd.match(/[【】]/g) ?? []).length;
    selStart = Math.max(0, selStart - removedBeforeStart);
    selEnd = Math.max(selStart, selEnd - removedBeforeEnd);
  }

  // Expand backwards to previous sentence boundary
  let sentenceStart = selStart;
  while (sentenceStart > 0) {
    const ch = normalizedFull[sentenceStart - 1];
    if (SENTENCE_BOUNDARY_RE.test(ch)) {
      break;
    }
    sentenceStart -= 1;
  }

  // Expand forwards to next sentence boundary (include terminal punctuation except newline)
  let sentenceEnd = selEnd;
  while (sentenceEnd < normalizedFull.length) {
    const ch = normalizedFull[sentenceEnd];
    if (SENTENCE_BOUNDARY_RE.test(ch)) {
      if (ch !== '\n') {
        sentenceEnd += 1;
      }
      break;
    }
    sentenceEnd += 1;
  }

  let sentence = normalizedFull.slice(sentenceStart, sentenceEnd).replace(/\s+/g, ' ').trim();

  // If sentence is excessively long (no punctuation in a big block), center around the selection
  if (sentence.length > 260) {
    const localStart = Math.max(0, selStart - sentenceStart - 80);
    const localEnd = Math.min(sentence.length, selEnd - sentenceStart + 100);
    const prefix = localStart > 0 ? '…' : '';
    const suffix = localEnd < sentence.length ? '…' : '';
    sentence = `${prefix}${sentence.slice(localStart, localEnd).trim()}${suffix}`;
  }

  return sentence || needle;
}

function rectFromRange(range: Range): SelectionRectSnapshot | null {
  const bounding = range.getBoundingClientRect();
  if (bounding && (bounding.width > 0 || bounding.height > 0)) {
    return {
      top: bounding.top,
      left: bounding.left,
      right: bounding.right,
      bottom: bounding.bottom,
      width: bounding.width,
      height: bounding.height,
    };
  }
  const rects = range.getClientRects();
  if (rects.length > 0) {
    const first = rects[0];
    return {
      top: first.top,
      left: first.left,
      right: first.right,
      bottom: first.bottom,
      width: first.width,
      height: first.height,
    };
  }
  return null;
}

function readActiveExamSelection(): {
  selection: ExamTextSelection;
  range: Range;
} | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  // Never hijack selection while a modal dialog is open or user is typing in an input
  if (document.querySelector('dialog:modal')) return null;
  if (isEditableElement(document.activeElement)) return null;

  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;

  const range = sel.getRangeAt(0);
  if (isEditableElement(range.startContainer) || isEditableElement(range.endContainer)) {
    return null;
  }

  const startEl =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element)
      : range.startContainer.parentElement;
  const endEl =
    range.endContainer.nodeType === Node.ELEMENT_NODE
      ? (range.endContainer as Element)
      : range.endContainer.parentElement;

  const startSelectable = startEl?.closest<HTMLElement>('[data-exam-selectable]') ?? null;
  if (!startSelectable) return null;

  // Reject selections spanning multiple [data-question-card] blocks (unless triple-click spilled to offset 0)
  const startCard = startSelectable.closest<HTMLElement>('[data-question-card]');
  const endCard = endEl?.closest<HTMLElement>('[data-question-card]') ?? null;
  const isTripleClickSpill =
    !startSelectable.contains(range.endContainer) && range.endOffset === 0;

  if (startCard && endCard && startCard !== endCard && !isTripleClickSpill) {
    return null;
  }

  // Clone and clip range end to [data-exam-selectable] to prevent triple-click spill
  const clipped = range.cloneRange();
  if (!startSelectable.contains(clipped.endContainer)) {
    if (!startCard || !endCard || startCard === endCard || isTripleClickSpill) {
      clipped.setEnd(startSelectable, startSelectable.childNodes.length);
    } else {
      return null;
    }
  }

  const rawRangeString = clipped.toString();
  const rawText = cleanRawCopyText(rawRangeString);
  const text = cleanSelectionText(rawRangeString);

  if (!text) return null;

  const rect = rectFromRange(clipped);
  if (!rect) return null;

  const questionAnchor =
    startSelectable.closest<HTMLElement>('[data-question-id]') ?? startCard ?? startSelectable;
  const questionId = questionAnchor?.dataset.questionId || null;
  const questionLabel =
    startSelectable.closest<HTMLElement>('[data-question-label]')?.dataset.questionLabel ||
    questionAnchor?.dataset.questionLabel ||
    null;

  const hasJapanese = JAPANESE_CHAR_RE.test(text);
  const canPin = text.length > 0 && text.length <= MAX_PIN_CHARS;
  const canQuickLookup = hasJapanese && text.length <= MAX_QUICK_LOOKUP_CHARS;
  const contextSentence = extractContextSentence(startSelectable, clipped);

  return {
    range: clipped,
    selection: {
      text,
      rawText: rawText || text,
      contextSentence,
      questionId,
      questionLabel,
      hasJapanese,
      canPin,
      canQuickLookup,
      rect,
    },
  };
}

export function useTextSelection(options: UseTextSelectionOptions = {}) {
  const { disabled = false, resetKey, stickyHeaderHeight = 76 } = options;

  const [selection, setSelection] = useState<ExamTextSelection | null>(null);
  const [isFinePointer, setIsFinePointer] = useState(true);

  const pointerInToolbarRef = useRef(false);
  const isPointerDownRef = useRef(false);
  const activeRangeRef = useRef<Range | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);

  const clearSelection = useCallback((collapseBrowserSelection = false) => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    activeRangeRef.current = null;
    setSelection(null);
    if (collapseBrowserSelection && typeof window !== 'undefined') {
      try {
        window.getSelection()?.removeAllRanges();
      } catch {
        // ignore browser selection errors
      }
    }
  }, []);

  // Detect fine vs coarse pointer (desktop mouse vs touch screen)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(pointer: fine)');
    setIsFinePointer(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setIsFinePointer(e.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  // Clear immediately when switching questions/sections or disabled
  useEffect(() => {
    clearSelection(false);
  }, [resetKey, disabled, clearSelection]);

  const evaluateSelection = useCallback(() => {
    if (disabled) {
      activeRangeRef.current = null;
      setSelection(null);
      return;
    }
    if (pointerInToolbarRef.current) {
      return;
    }
    const result = readActiveExamSelection();
    if (!result) {
      activeRangeRef.current = null;
      setSelection(null);
      return;
    }
    activeRangeRef.current = result.range;
    setSelection(result.selection);
  }, [disabled]);

  // Selection & pointer lifecycle listeners
  useEffect(() => {
    if (disabled || typeof document === 'undefined') return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target?.closest('[data-exam-selection-toolbar]')) {
        pointerInToolbarRef.current = true;
        return;
      }
      pointerInToolbarRef.current = false;
      isPointerDownRef.current = true;
    };

    const handlePointerUp = (e: PointerEvent) => {
      const target = e.target as Element | null;
      isPointerDownRef.current = false;

      if (pointerInToolbarRef.current || target?.closest('[data-exam-selection-toolbar]')) {
        // Release toolbar guard after click completes
        setTimeout(() => {
          pointerInToolbarRef.current = false;
        }, 0);
        return;
      }

      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
      // Small delay lets browser finalize double-click / drag selection range
      const delay = isFinePointer ? 20 : 120;
      debounceRef.current = setTimeout(() => {
        evaluateSelection();
      }, delay);
    };

    const handleSelectionChange = () => {
      if (pointerInToolbarRef.current) return;

      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        if (debounceRef.current) clearTimeout(debounceRef.current);
        activeRangeRef.current = null;
        setSelection(null);
        return;
      }

      // While dragging mouse on fine pointer, wait for pointerup so toolbar doesn't jitter
      if (isFinePointer && isPointerDownRef.current) {
        return;
      }

      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
      // Debounce touch handle adjustments (150ms) and keyboard selections (75ms)
      debounceRef.current = setTimeout(
        () => {
          evaluateSelection();
        },
        isFinePointer ? 75 : 150,
      );
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearSelection(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('pointerup', handlePointerUp, true);
    document.addEventListener('selectionchange', handleSelectionChange);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('pointerup', handlePointerUp, true);
      document.removeEventListener('selectionchange', handleSelectionChange);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [disabled, isFinePointer, evaluateSelection, clearSelection]);

  // Track scroll & resize to reposition floating toolbar (and hide if scrolled above sticky header)
  const hasSelection = selection !== null;
  useEffect(() => {
    if (!hasSelection || typeof window === 'undefined') return;

    const updateRect = () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        const range = activeRangeRef.current;
        if (!range) return;
        const nextRect = rectFromRange(range);
        if (!nextRect) {
          setSelection(null);
          return;
        }
        // On desktop, dismiss if the selection has scrolled under the sticky header or off bottom
        if (
          isFinePointer &&
          (nextRect.bottom < stickyHeaderHeight || nextRect.top > window.innerHeight)
        ) {
          setSelection(null);
          return;
        }
        setSelection((prev) => (prev ? { ...prev, rect: nextRect } : null));
      });
    };

    window.addEventListener('scroll', updateRect, { passive: true, capture: true });
    window.addEventListener('resize', updateRect, { passive: true });

    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      window.removeEventListener('scroll', updateRect, true);
      window.removeEventListener('resize', updateRect);
    };
  }, [hasSelection, isFinePointer, stickyHeaderHeight]);

  return {
    selection,
    isFinePointer,
    pointerInToolbarRef,
    clearSelection,
  };
}
