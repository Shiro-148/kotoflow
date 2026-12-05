'use client';

import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Layers,
  Loader2,
  Lock,
  MapPin,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { JlptBadge } from './ui-helpers';
import { useImeGuard } from '@/hooks/use-ime-guard';
import type {
  ExamNoteDto,
  ExamNotesLinkedDeckDto,
  ExportExamNotesSrsDto,
  ExportExamNotesSrsResponseDto,
  UpdateExamNoteDto,
} from '@/lib/types';

declare module 'react' {
  interface DialogHTMLAttributes<T> {
    closedby?: 'any' | 'closerequest' | 'none';
  }
}

export type ExamDrawerMode = 'strict' | 'practice' | 'review';

export interface DrawerFocusRequest {
  noteId: string;
  field?: 'userNote' | 'meaningVi' | 'card';
  nonce: number;
}

export interface ExamNotesDrawerProps {
  open: boolean;
  onClose: () => void;
  mode: ExamDrawerMode;
  examTitle: string;
  notes: ExamNoteDto[];
  linkedDeck: ExamNotesLinkedDeckDto | null;
  isLoading?: boolean;
  isEnriching?: boolean;
  isExporting?: boolean;
  error?: string | null;
  focusRequest?: DrawerFocusRequest | null;
  /** Incrementing counter to open the Export Preview modal directly from parent CTA */
  openExportModalNonce?: number;
  onUpdateNote: (noteId: string, patch: UpdateExamNoteDto) => Promise<ExamNoteDto | null>;
  onDeleteNote: (noteId: string) => Promise<boolean>;
  onEnrichAllNotes: () => Promise<{ enrichedCount: number; notes: ExamNoteDto[] }>;
  onExportToSrs: (payload?: ExportExamNotesSrsDto) => Promise<ExportExamNotesSrsResponseDto>;
  onJumpToQuestion?: (questionId: string) => void;
  onExportSuccess?: (res: ExportExamNotesSrsResponseDto) => void;
}

interface ExportDraftRow {
  noteId: string;
  selected: boolean;
  frontText: string;
  reading: string;
  meaningVi: string;
  contextSentence: string;
  userNote: string;
  alreadyExported: boolean;
  questionLabel?: string | null;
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
    // ignore
  }
}

async function copyNoteText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fallback below
    }
  }
  if (typeof document === 'undefined') return false;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(ta);
  }
  return ok;
}

interface NoteCardItemProps {
  note: ExamNoteDto;
  isStrict: boolean;
  highlighted: boolean;
  autoFocusField?: 'userNote' | 'meaningVi' | 'card' | null;
  onUpdateNote: (noteId: string, patch: UpdateExamNoteDto) => Promise<ExamNoteDto | null>;
  onDeleteNote: (noteId: string) => Promise<boolean>;
  onJumpToQuestion?: (questionId: string) => void;
}

function NoteCardItem({
  note,
  isStrict,
  highlighted,
  autoFocusField,
  onUpdateNote,
  onDeleteNote,
  onJumpToQuestion,
}: NoteCardItemProps) {
  const { imeProps, isEventComposing } = useImeGuard();

  const [meaningDraft, setMeaningDraft] = useState(note.meaningVi ?? '');
  const [userNoteDraft, setUserNoteDraft] = useState(note.userNote ?? '');
  const [expandedContext, setExpandedContext] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savingField, setSavingField] = useState<'meaning' | 'memo' | null>(null);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const userNoteInputRef = useRef<HTMLTextAreaElement | null>(null);
  const meaningInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setMeaningDraft(note.meaningVi ?? '');
  }, [note.meaningVi]);

  useEffect(() => {
    setUserNoteDraft(note.userNote ?? '');
  }, [note.userNote]);

  useEffect(() => {
    if (!highlighted) return;
    cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (autoFocusField === 'userNote') {
      userNoteInputRef.current?.focus();
    } else if (autoFocusField === 'meaningVi' && !isStrict) {
      meaningInputRef.current?.focus();
    }
  }, [highlighted, autoFocusField, isStrict]);

  const commitMeaning = async () => {
    if (isStrict) return;
    const trimmed = meaningDraft.trim();
    if (trimmed === (note.meaningVi ?? '').trim()) return;
    setSavingField('meaning');
    try {
      await onUpdateNote(note.id, { meaningVi: trimmed || null });
    } finally {
      setSavingField(null);
    }
  };

  const commitUserNote = async () => {
    const trimmed = userNoteDraft.trim();
    if (trimmed === (note.userNote ?? '').trim()) return;
    setSavingField('memo');
    try {
      await onUpdateNote(note.id, { userNote: trimmed || null });
    } finally {
      setSavingField(null);
    }
  };

  const handleCopy = async () => {
    const textToCopy = isStrict ? note.surfaceText : note.lemma || note.surfaceText;
    const ok = await copyNoteText(textToCopy);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    }
  };

  // In Strict mode, ONLY show surfaceText — NEVER lemma/reading/meaningVi
  const primaryTerm = isStrict ? note.surfaceText : note.lemma || note.surfaceText;
  const showInflectedSub = !isStrict && note.lemma && note.lemma !== note.surfaceText;

  return (
    <div
      ref={cardRef}
      className={`rounded-2xl border-[1.5px] bg-white p-3.5 transition ${
        highlighted
          ? 'border-[#1E293B] bg-[#FFFBEB] ring-2 ring-[#FACC15]'
          : 'border-[#D6CEB8] hover:border-[#1E293B]/60'
      }`}
    >
      {/* Top header row: Term + Reading + Badges + Actions */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-1.5">
            <span className="break-words text-base font-extrabold text-[#1E293B]">
              {primaryTerm}
            </span>
            {!isStrict && note.reading && note.reading !== primaryTerm && (
              <span className="text-xs font-bold text-[#92400E]">({note.reading})</span>
            )}
            {!isStrict && <JlptBadge level={note.jlptLevel} className="px-1.5 py-0 text-[10px]" />}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {showInflectedSub && (
              <span className="rounded bg-[#FCF9F0] px-1.5 py-0.5 text-[10px] font-semibold text-[#57534E]">
                Trong đề: {note.surfaceText}
              </span>
            )}

            {note.questionLabel && note.questionId && onJumpToQuestion ? (
              <button
                type="button"
                onClick={() => onJumpToQuestion(note.questionId!)}
                className="inline-flex items-center gap-1 rounded-md border border-[#1E293B]/30 bg-[#FBF2D5] px-1.5 py-0.5 text-[10px] font-extrabold text-[#1E293B] hover:bg-[#FACC15]"
                title="Nhảy tới câu hỏi này"
              >
                <MapPin className="h-2.5 w-2.5" />
                <span>{note.questionLabel}</span>
              </button>
            ) : note.questionLabel ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#E7E0CC] bg-[#FCF9F0] px-1.5 py-0.5 text-[10px] font-bold text-[#57534E]">
                <MapPin className="h-2.5 w-2.5" />
                <span>{note.questionLabel}</span>
              </span>
            ) : null}

            {!isStrict && note.srsCardId && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#059669] bg-[#D1FAE5] px-2 py-0.5 text-[10px] font-extrabold text-[#065F46]">
                <CheckCircle2 className="h-2.5 w-2.5" />
                <span>Đã xuất SRS</span>
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!isStrict && (
            <button
              type="button"
              onClick={() => speakJapanese(primaryTerm)}
              title="Phát âm"
              aria-label={`Phát âm ${primaryTerm}`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B] sm:h-7 sm:w-7"
            >
              <Volume2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopy()}
            title="Sao chép từ"
            aria-label={`Sao chép ${primaryTerm}`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B] sm:h-7 sm:w-7"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#059669]" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => void onDeleteNote(note.id)}
            title="Xóa khỏi sổ từ"
            aria-label={`Xóa ${primaryTerm} khỏi sổ từ`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] text-[#57534E] hover:border-[#DC2626] hover:bg-[#FEE2E2] hover:text-[#DC2626] sm:h-7 sm:w-7"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Context Sentence (2-line clamp + expand) */}
      {note.contextSentence && (
        <div className="mt-2.5 rounded-xl border border-[#EFE8D5] bg-[#FCF9F0] px-2.5 py-2">
          <p
            className={`text-xs leading-relaxed text-[#334155] ${
              expandedContext ? '' : 'line-clamp-2'
            }`}
          >
            {note.contextSentence}
          </p>
          {note.contextSentence.length > 75 && (
            <button
              type="button"
              onClick={() => setExpandedContext((v) => !v)}
              className="mt-1 inline-flex items-center gap-0.5 text-[10px] font-extrabold text-[#92400E] hover:underline"
            >
              {expandedContext ? (
                <>
                  <span>Thu gọn</span>
                  <ChevronUp className="h-3 w-3" />
                </>
              ) : (
                <>
                  <span>Xem cả câu</span>
                  <ChevronDown className="h-3 w-3" />
                </>
              )}
            </button>
          )}
        </div>
      )}

      {/* Meaning field — ONLY visible in Practice & Review modes */}
      {!isStrict && (
        <div className="mt-2.5">
          <label className="mb-1 flex items-center justify-between text-[10px] font-extrabold tracking-wider text-[#57534E] uppercase">
            <span>Nghĩa tiếng Việt</span>
            {savingField === 'meaning' && <span className="text-[#92400E]">Đang lưu...</span>}
          </label>
          <input
            ref={meaningInputRef}
            type="text"
            value={meaningDraft}
            onChange={(e) => setMeaningDraft(e.target.value)}
            onBlur={() => void commitMeaning()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !isEventComposing(e)) {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            placeholder="Nhập nghĩa tiếng Việt (dùng cho mặt sau Flashcard)..."
            {...imeProps}
            className={`w-full rounded-xl border px-2.5 py-2 text-base font-semibold text-[#1E293B] placeholder:font-normal placeholder:text-[#A8A29E] focus:border-[#1E293B] focus:outline-none sm:py-1.5 sm:text-xs ${
              !meaningDraft.trim()
                ? 'border-[#F59E0B]/70 bg-[#FFFBEB]'
                : 'border-[#D6CEB8] bg-[#FCF9F0]/60'
            }`}
          />
          {!meaningDraft.trim() && note.explanationHint && (
            <p className="mt-1 line-clamp-2 text-[11px] text-[#92400E]">
              Gợi ý giải thích: {note.explanationHint}
            </p>
          )}
        </div>
      )}

      {/* Personal memo (always editable, IME-guarded) */}
      <div className="mt-2">
        <label className="mb-1 flex items-center justify-between text-[10px] font-extrabold tracking-wider text-[#57534E] uppercase">
          <span>Ghi chú cá nhân</span>
          {savingField === 'memo' && <span className="text-[#92400E]">Đang lưu...</span>}
        </label>
        <textarea
          ref={userNoteInputRef}
          rows={2}
          value={userNoteDraft}
          onChange={(e) => setUserNoteDraft(e.target.value)}
          onBlur={() => void commitUserNote()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !isEventComposing(e)) {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          placeholder="Ghi chú mẹo nhớ, cấu trúc câu hoặc điểm cần xem lại..."
          {...imeProps}
          className="w-full resize-none rounded-xl border border-[#D6CEB8] bg-[#FCF9F0]/60 px-2.5 py-2 text-base text-[#1E293B] placeholder:text-[#A8A29E] focus:border-[#1E293B] focus:bg-white focus:outline-none sm:py-1.5 sm:text-xs"
        />
      </div>
    </div>
  );
}

export function ExamNotesDrawer({
  open,
  onClose,
  mode,
  examTitle,
  notes,
  linkedDeck,
  isLoading = false,
  isEnriching = false,
  isExporting = false,
  error = null,
  focusRequest = null,
  openExportModalNonce = 0,
  onUpdateNote,
  onDeleteNote,
  onEnrichAllNotes,
  onExportToSrs,
  onJumpToQuestion,
  onExportSuccess,
}: ExamNotesDrawerProps) {
  const isStrict = mode === 'strict';
  const { imeProps, isEventComposing } = useImeGuard();

  const [isDesktop, setIsDesktop] = useState(true);
  const desktopDialogRef = useRef<HTMLDialogElement | null>(null);
  const mobileDialogRef = useRef<HTMLDialogElement | null>(null);
  const exportDialogRef = useRef<HTMLDialogElement | null>(null);

  // Export Preview Modal state
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [deckName, setDeckName] = useState('');
  const [draftRows, setDraftRows] = useState<ExportDraftRow[]>([]);
  const [exportResult, setExportResult] = useState<ExportExamNotesSrsResponseDto | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const editedDraftIdsRef = useRef<Set<string>>(new Set());
  const prevExportNonceRef = useRef(openExportModalNonce);

  // Detect >= 640px desktop/tablet vs < 640px mobile
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 640px)');
    setIsDesktop(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  // Sync desktop non-modal <dialog popover="manual"> and mobile modal <dialog>
  useEffect(() => {
    const desktopEl = desktopDialogRef.current;
    const mobileEl = mobileDialogRef.current;

    const closeDesktop = () => {
      if (!desktopEl) return;
      try {
        if (typeof desktopEl.hidePopover === 'function' && desktopEl.matches(':popover-open')) {
          desktopEl.hidePopover();
        }
      } catch {
        // ignore
      }
    };

    const closeMobile = () => {
      if (!mobileEl) return;
      try {
        if (mobileEl.open) mobileEl.close();
      } catch {
        // ignore
      }
    };

    if (!open) {
      closeDesktop();
      closeMobile();
      return;
    }

    if (isDesktop) {
      closeMobile();
      if (desktopEl) {
        try {
          if (typeof desktopEl.showPopover === 'function' && !desktopEl.matches(':popover-open')) {
            desktopEl.showPopover();
          }
        } catch {
          // ignore
        }
      }
    } else {
      closeDesktop();
      if (mobileEl && !mobileEl.open) {
        try {
          mobileEl.showModal();
        } catch {
          // ignore
        }
      }
    }
  }, [open, isDesktop]);

  // Close desktop non-modal drawer on Escape (unless IME composing or export modal is open)
  useEffect(() => {
    if (!open || !isDesktop || exportModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const keyCode = (e as KeyboardEvent & { keyCode?: number }).keyCode;
      if (e.isComposing || keyCode === 229) return;
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, isDesktop, exportModalOpen, onClose]);

  const buildDraftRows = useCallback((sourceNotes: ExamNoteDto[]): ExportDraftRow[] => {
    const hasUnexported = sourceNotes.some((n) => !n.srsCardId);
    return sourceNotes.map((n) => ({
      noteId: n.id,
      selected: hasUnexported ? !n.srsCardId : true,
      frontText: n.lemma || n.surfaceText,
      reading: n.reading ?? '',
      meaningVi: n.meaningVi ?? '',
      contextSentence: n.contextSentence ?? '',
      userNote: n.userNote ?? '',
      alreadyExported: Boolean(n.srsCardId),
      questionLabel: n.questionLabel,
    }));
  }, []);

  const openExportModal = useCallback(async () => {
    if (isStrict) return;
    setExportError(null);
    setExportResult(null);
    editedDraftIdsRef.current.clear();

    const defaultDeckName =
      linkedDeck?.name || (examTitle ? `Sổ từ: ${examTitle}` : 'Sổ từ đề thi JLPT');
    setDeckName(defaultDeckName);
    setDraftRows(buildDraftRows(notes));
    setExportModalOpen(true);

    const dialog = exportDialogRef.current;
    if (dialog && !dialog.open) {
      try {
        dialog.showModal();
      } catch {
        // ignore
      }
    }

    // Auto-enrich if any notes still lack reading or lemma (e.g. pinned during Strict mode!)
    if (notes.some((n) => !n.reading || !n.lemma)) {
      const enriched = await onEnrichAllNotes();
      if (enriched.notes.length > 0) {
        setDraftRows((prev) => {
          const prevMap = new Map(prev.map((r) => [r.noteId, r]));
          return enriched.notes.map((n) => {
            const existing = prevMap.get(n.id);
            if (existing && editedDraftIdsRef.current.has(n.id)) {
              return existing;
            }
            return {
              noteId: n.id,
              selected: existing ? existing.selected : !n.srsCardId,
              frontText: n.lemma || n.surfaceText,
              reading: n.reading ?? '',
              meaningVi: n.meaningVi ?? '',
              contextSentence: n.contextSentence ?? '',
              userNote: n.userNote ?? '',
              alreadyExported: Boolean(n.srsCardId),
              questionLabel: n.questionLabel,
            };
          });
        });
      }
    }
  }, [isStrict, linkedDeck?.name, examTitle, notes, buildDraftRows, onEnrichAllNotes]);

  // Allow parent page (e.g. Review page CTA) to open Export Preview Modal directly
  useEffect(() => {
    if (openExportModalNonce > prevExportNonceRef.current) {
      prevExportNonceRef.current = openExportModalNonce;
      void openExportModal();
    }
  }, [openExportModalNonce, openExportModal]);

  const closeExportModal = () => {
    setExportModalOpen(false);
    if (exportDialogRef.current?.open) {
      exportDialogRef.current.close();
    }
  };

  // Safari fallback for closedby="any" light-dismiss on backdrop click
  const handleDialogBackdropClick = (
    e: ReactMouseEvent<HTMLDialogElement>,
    closeFn: () => void,
  ) => {
    if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
      return;
    }
    if (e.target === e.currentTarget) {
      closeFn();
    }
  };

  const selectedRows = useMemo(() => draftRows.filter((r) => r.selected), [draftRows]);
  const missingMeaningCount = useMemo(
    () => selectedRows.filter((r) => !r.meaningVi.trim()).length,
    [selectedRows],
  );
  const allSelected = draftRows.length > 0 && selectedRows.length === draftRows.length;

  const updateDraftRow = (noteId: string, patch: Partial<ExportDraftRow>) => {
    if (
      patch.frontText !== undefined ||
      patch.reading !== undefined ||
      patch.meaningVi !== undefined
    ) {
      editedDraftIdsRef.current.add(noteId);
    }
    setDraftRows((prev) => prev.map((r) => (r.noteId === noteId ? { ...r, ...patch } : r)));
  };

  const handleToggleAllRows = () => {
    const nextVal = !allSelected;
    setDraftRows((prev) => prev.map((r) => ({ ...r, selected: nextVal })));
  };

  const handleConfirmExport = async () => {
    if (isStrict || selectedRows.length === 0 || isExporting) return;
    setExportError(null);
    try {
      const payload: ExportExamNotesSrsDto = {
        noteIds: selectedRows.map((r) => r.noteId),
        deckId: linkedDeck?.id,
        deckName: deckName.trim() || undefined,
        updateExisting: true,
        allowEmptyMeaning: true,
        items: selectedRows.map((r) => ({
          noteId: r.noteId,
          frontText: r.frontText.trim() || undefined,
          reading: r.reading.trim() || null,
          meaningVi: r.meaningVi.trim() || null,
          contextSentence: r.contextSentence.trim() || null,
        })),
      };
      const res = await onExportToSrs(payload);
      setExportResult(res);
      onExportSuccess?.(res);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Không thể xuất thẻ Flashcard lúc này.',
      );
    }
  };

  const unenrichedCount = useMemo(
    () => notes.filter((n) => !n.reading || !n.lemma).length,
    [notes],
  );

  const drawerBody = (
    <div className="flex h-[100dvh] max-h-[100dvh] min-h-0 w-full max-w-md flex-col bg-[#FCF9F0] text-[#1E293B]">
      {/* Drawer Header */}
      <div className="flex shrink-0 items-start justify-between gap-3 border-b-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-4 py-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Bookmark className="h-4 w-4 shrink-0 text-[#92400E]" />
            <h2
              id="exam-notes-drawer-title"
              className="truncate text-sm font-extrabold text-[#1E293B]"
            >
              Sổ từ đề này ({notes.length})
            </h2>
          </div>
          {examTitle && (
            <p className="mt-0.5 truncate text-[11px] font-semibold text-[#57534E]">
              {examTitle}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng Sổ từ đề này"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FCF9F0] sm:h-8 sm:w-8"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Mode Banner / Linked Deck Strip */}
      {isStrict ? (
        <div className="flex shrink-0 items-start gap-2 border-b border-[#D6CEB8] bg-[#FEF3C7] px-4 py-2.5 text-xs font-semibold text-[#92400E]">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Chế độ Strict: Tra từ &amp; tự điền cách đọc/nghĩa sẽ mở khóa sau khi nộp bài.
          </span>
        </div>
      ) : (
        <div className="shrink-0 space-y-2 border-b border-[#E7E0CC] bg-white/80 px-4 py-2.5">
          {linkedDeck && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#059669]/40 bg-[#D1FAE5]/55 px-3 py-2 text-xs">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-extrabold text-[#065F46]">
                  <Layers className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{linkedDeck.name}</span>
                </div>
                <div className="text-[11px] font-semibold text-[#047857]">
                  {linkedDeck.cardCount} thẻ · {linkedDeck.dueCount} đến hạn
                </div>
              </div>
              <Link
                href={`/srs/review?deckId=${encodeURIComponent(linkedDeck.id)}&focus=1`}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FACC15] px-2.5 py-1 text-[11px] font-extrabold text-[#1E293B] hover:bg-[#FDE047]"
              >
                <span>Ôn ngay</span>
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          )}

          {unenrichedCount > 0 && (
            <button
              type="button"
              disabled={isEnriching}
              onClick={() => void onEnrichAllNotes()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#FEF9E7] px-3 py-1.5 text-xs font-extrabold text-[#92400E] hover:bg-[#FEF3C7] disabled:opacity-60"
            >
              {isEnriching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>
                {isEnriching
                  ? 'Đang phân tích cách đọc & nghĩa...'
                  : `Tự điền cách đọc/nghĩa cho ${unenrichedCount} từ`}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div className="mx-4 mt-3 flex shrink-0 items-start gap-2 rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] px-3 py-2 text-xs font-semibold text-[#991B1B]">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Scrollable Notes List */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3.5">
        {isLoading && notes.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs font-bold text-[#57534E]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Đang tải Sổ từ đề thi...</span>
          </div>
        ) : notes.length === 0 ? (
          <div className="rounded-2xl border-[1.5px] border-dashed border-[#D6CEB8] bg-white px-5 py-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D6CEB8] bg-[#FBF2D5] text-xl font-extrabold text-[#92400E]">
              帳
            </div>
            <p className="mt-3 text-sm font-extrabold text-[#1E293B]">
              Chưa có từ nào trong Sổ từ
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#57534E]">
              Bôi đen bất kỳ từ hoặc cụm tiếng Nhật nào trong đề bài, bài đọc hay đáp án rồi bấm{' '}
              <strong>{isStrict ? 'Ghim từ' : 'Ghim sổ từ'}</strong> để gom lại ôn tập thành bộ Flashcard riêng!
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {notes.map((note) => {
              const isHighlighted = focusRequest?.noteId === note.id;
              return (
                <NoteCardItem
                  key={note.id}
                  note={note}
                  isStrict={isStrict}
                  highlighted={isHighlighted}
                  autoFocusField={isHighlighted ? (focusRequest?.field ?? null) : null}
                  onUpdateNote={onUpdateNote}
                  onDeleteNote={onDeleteNote}
                  onJumpToQuestion={(qId) => {
                    onJumpToQuestion?.(qId);
                    if (!isDesktop) {
                      onClose();
                    }
                  }}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Sticky Footer CTA (Practice & Review ONLY) */}
      {!isStrict && notes.length > 0 && (
        <div className="shrink-0 border-t-[1.5px] border-[#1E293B] bg-white px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => void openExportModal()}
            disabled={isExporting}
            className="kf-btn-ink inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5 text-xs font-extrabold shadow-[3px_3px_0_#FACC15] disabled:opacity-60"
          >
            <Brain className="h-4 w-4 text-[#FACC15]" />
            <span>Xuất {notes.length} từ vào Flashcard (FSRS-5)</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop/Tablet Non-modal Right-Docked Drawer (<dialog popover="manual">) */}
      <dialog
        ref={desktopDialogRef}
        popover="manual"
        aria-labelledby="exam-notes-drawer-title"
        className="kf-notes-drawer-popover h-[100dvh] w-full max-w-md"
      >
        {isDesktop && open ? drawerBody : null}
      </dialog>

      {/* Mobile Modal Drawer (<dialog> via showModal()) */}
      <dialog
        ref={mobileDialogRef}
        closedby="any"
        aria-labelledby="exam-notes-drawer-title"
        onClose={() => {
          if (!isDesktop && open) onClose();
        }}
        onClick={(e) => handleDialogBackdropClick(e, onClose)}
        className="kf-notes-drawer-modal h-[100dvh] w-full max-w-md"
      >
        {!isDesktop && open ? drawerBody : null}
      </dialog>

      {/* Export Preview Native Modal (<dialog closedby="any">) */}
      <dialog
        ref={exportDialogRef}
        closedby="any"
        aria-labelledby="export-notes-modal-title"
        onClose={() => setExportModalOpen(false)}
        onClick={(e) => handleDialogBackdropClick(e, closeExportModal)}
        className="m-auto max-h-[88dvh] w-[calc(100vw-2rem)] max-w-xl overflow-y-auto rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-0 text-[#1E293B] shadow-[5px_5px_0_#1E293B] backdrop:bg-black/50"
      >
        {exportModalOpen && (
          <div className="flex max-h-[88dvh] min-h-0 flex-col">
            {/* Modal Header */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="min-w-0">
                <h2
                  id="export-notes-modal-title"
                  className="flex items-center gap-2 text-sm font-extrabold text-[#1E293B] sm:text-base"
                >
                  <Brain className="h-5 w-5 shrink-0 text-[#92400E]" />
                  <span>Xuất Sổ từ vào bộ Flashcard (FSRS-5)</span>
                </h2>
                <p className="mt-0.5 text-xs font-medium text-[#57534E]">
                  Kiểm tra nhanh mặt trước, cách đọc và nghĩa trước khi đưa vào bộ thẻ ôn riêng cho đề này.
                </p>
              </div>
              <button
                type="button"
                onClick={closeExportModal}
                aria-label="Đóng hộp thoại xuất Flashcard"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FCF9F0] sm:h-8 sm:w-8"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-3.5 sm:px-5 sm:py-4">
              {/* Post-Export Success Banner */}
              {exportResult && (
                <div className="rounded-2xl border-[1.5px] border-[#059669] bg-[#D1FAE5] p-4 text-[#065F46]">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-extrabold">
                        Đã thêm {exportResult.addedCount} thẻ
                        {exportResult.updatedCount > 0
                          ? `, cập nhật ${exportResult.updatedCount} thẻ`
                          : ''}
                        {exportResult.skippedCount > 0
                          ? `, bỏ qua ${exportResult.skippedCount} thẻ trùng`
                          : ''}{' '}
                        vào bộ &ldquo;{exportResult.deckName}&rdquo;!
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <Link
                          href={`/srs/review?deckId=${encodeURIComponent(exportResult.deckId)}&focus=1`}
                          onClick={closeExportModal}
                          className="inline-flex items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] px-3.5 py-2 text-xs font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B] hover:bg-[#FDE047]"
                        >
                          <span>Ôn ngay bộ từ đề này →</span>
                        </Link>
                        <Link
                          href={`/srs?deckId=${encodeURIComponent(exportResult.deckId)}`}
                          onClick={closeExportModal}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#1E293B] bg-white px-3 py-2 text-xs font-extrabold text-[#1E293B] hover:bg-[#FCF9F0]"
                        >
                          <span>Quản lý bộ thẻ</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Enriching indicator */}
              {isEnriching && (
                <div className="flex items-center gap-2 rounded-xl border border-[#D97706] bg-[#FEF3C7] px-3.5 py-2.5 text-xs font-bold text-[#92400E]">
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  <span>Đang tự động phân tích dạng gốc &amp; cách đọc Hiragana từ SudachiPy...</span>
                </div>
              )}

              {/* Deck Name Input */}
              <div>
                <label
                  htmlFor="exam-export-deck-name"
                  className="mb-1.5 block text-xs font-extrabold text-[#1E293B]"
                >
                  Tên bộ thẻ Flashcard
                </label>
                <input
                  id="exam-export-deck-name"
                  type="text"
                  value={deckName}
                  onChange={(e) => setDeckName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && isEventComposing(e)) return;
                  }}
                  placeholder="Ví dụ: Sổ từ: JLPT N2 — Tháng 12/2025"
                  {...imeProps}
                  className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-base font-bold text-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
                />
                {linkedDeck && (
                  <p className="mt-1 text-[11px] font-semibold text-[#57534E]">
                    Đang gắn với bộ thẻ sẵn có của đề thi này ({linkedDeck.cardCount} thẻ hiện tại).
                  </p>
                )}
              </div>

              {/* Missing meaning soft notice */}
              {missingMeaningCount > 0 && (
                <div className="flex items-start gap-2 rounded-xl border border-[#F59E0B] bg-[#FFFBEB] px-3.5 py-2.5 text-xs font-semibold text-[#92400E]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Có <strong>{missingMeaningCount} từ</strong> chưa điền nghĩa tiếng Việt (viền vàng nhạt). Bạn có thể điền nhanh bên dưới hoặc xuất luôn (hệ thống sẽ giữ ghi chú cá nhân / chỗ sửa sau trong SRS).
                  </span>
                </div>
              )}

              {/* Select all row */}
              <div className="flex items-center justify-between border-b border-[#E7E0CC] pb-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-extrabold text-[#1E293B]">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={handleToggleAllRows}
                    className="h-4 w-4 accent-[#1E293B]"
                  />
                  <span>
                    Chọn tất cả ({selectedRows.length}/{draftRows.length} từ)
                  </span>
                </label>
              </div>

              {/* Editable checklist */}
              {draftRows.length === 0 ? (
                <p className="py-6 text-center text-xs font-semibold text-[#57534E]">
                  Chưa có từ nào để xuất.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {draftRows.map((row) => {
                    const missingMeaning = row.selected && !row.meaningVi.trim();
                    return (
                      <div
                        key={row.noteId}
                        className={`rounded-xl border p-3 transition ${
                          !row.selected
                            ? 'border-[#E7E0CC] bg-white/50 opacity-65'
                            : missingMeaning
                              ? 'border-[#F59E0B] bg-[#FFFBEB]'
                              : 'border-[#D6CEB8] bg-white'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={(e) =>
                              updateDraftRow(row.noteId, { selected: e.target.checked })
                            }
                            aria-label={`Chọn xuất từ ${row.frontText}`}
                            className="mt-1.5 h-4 w-4 shrink-0 accent-[#1E293B]"
                          />

                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="grid gap-2 sm:grid-cols-2">
                              <div>
                                <label className="mb-0.5 block text-[10px] font-extrabold text-[#57534E] uppercase">
                                  Từ / Cụm từ (Mặt trước)
                                </label>
                                <input
                                  type="text"
                                  value={row.frontText}
                                  onChange={(e) =>
                                    updateDraftRow(row.noteId, { frontText: e.target.value })
                                  }
                                  {...imeProps}
                                  className="w-full rounded-lg border border-[#D6CEB8] bg-white px-2.5 py-1.5 text-base font-extrabold text-[#1E293B] focus:border-[#1E293B] focus:outline-none sm:py-1 sm:text-xs"
                                />
                              </div>

                              <div>
                                <label className="mb-0.5 block text-[10px] font-extrabold text-[#57534E] uppercase">
                                  Cách đọc (Hiragana)
                                </label>
                                <input
                                  type="text"
                                  value={row.reading}
                                  onChange={(e) =>
                                    updateDraftRow(row.noteId, { reading: e.target.value })
                                  }
                                  placeholder="Tự điền hoặc nhập cách đọc..."
                                  {...imeProps}
                                  className="w-full rounded-lg border border-[#D6CEB8] bg-white px-2.5 py-1.5 text-base font-semibold text-[#92400E] focus:border-[#1E293B] focus:outline-none sm:py-1 sm:text-xs"
                                />
                              </div>
                            </div>

                            <div>
                              <div className="mb-0.5 flex flex-wrap items-center justify-between gap-1">
                                <label className="text-[10px] font-extrabold text-[#57534E] uppercase">
                                  Nghĩa tiếng Việt (Mặt sau)
                                </label>
                                {row.alreadyExported && (
                                  <span className="text-[10px] font-bold text-[#059669]">
                                    Đã xuất trước đó (sẽ cập nhật nếu sửa)
                                  </span>
                                )}
                              </div>
                              <input
                                type="text"
                                value={row.meaningVi}
                                onChange={(e) =>
                                  updateDraftRow(row.noteId, { meaningVi: e.target.value })
                                }
                                placeholder={
                                  row.userNote
                                    ? `Để trống sẽ dùng ghi chú: "${row.userNote}"`
                                    : 'Nhập nghĩa tiếng Việt (hoặc để trống để sửa sau trong SRS)...'
                                }
                                {...imeProps}
                                className={`w-full rounded-lg border px-2.5 py-1.5 text-base font-semibold text-[#1E293B] placeholder:font-normal placeholder:text-[#A8A29E] focus:border-[#1E293B] focus:outline-none sm:text-xs ${
                                  missingMeaning
                                    ? 'border-[#F59E0B] bg-white'
                                    : 'border-[#D6CEB8] bg-white'
                                }`}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {exportError && (
                <div className="rounded-xl border border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B]">
                  {exportError}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-[#E7E0CC] bg-white px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-5 sm:py-3.5">
              <button
                type="button"
                onClick={closeExportModal}
                disabled={isExporting}
                className="kf-btn-outline inline-flex min-h-[44px] flex-1 items-center justify-center px-4 py-2 text-xs font-extrabold sm:min-h-0 sm:flex-none"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmExport()}
                disabled={isExporting || selectedRows.length === 0}
                className="kf-btn-ink inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 px-5 py-2 text-xs font-extrabold disabled:opacity-50 sm:min-h-0 sm:flex-none"
              >
                {isExporting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Đang xuất thẻ...</span>
                  </>
                ) : (
                  <>
                    <Brain className="h-3.5 w-3.5 text-[#FACC15]" />
                    <span>Xuất {selectedRows.length} thẻ vào Flashcard</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
