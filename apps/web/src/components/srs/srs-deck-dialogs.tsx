'use client';

import {
  forwardRef,
  memo,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FolderInput, FolderPlus, Pencil, Tag, Trash2, X } from 'lucide-react';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { ApiError, srsApi } from '@/lib/api';
import type { DeleteSrsDeckMode, SrsCardDto, SrsDeckDto } from '@/lib/types';

export interface SrsNoticePayload {
  text: string;
  tone?: 'success' | 'error';
}

export interface SrsDeckDialogsHandle {
  openCreateDeck: () => void;
  openRenameDeck: (deck: SrsDeckDto) => void;
  openDeleteDeck: (deck: SrsDeckDto) => void;
  openCreateCard: (presetDeckId?: string) => void;
  openEditCard: (card: SrsCardDto) => void;
}

const RETENTION_OPTIONS: readonly { value: number; label: string; desc: string }[] = [
  { value: 0.85, label: '85%', desc: 'Nhẹ nhàng, ít ôn hơn' },
  { value: 0.9, label: '90% (Khuyên dùng)', desc: 'Cân bằng tối ưu FSRS-5' },
  { value: 0.95, label: '95%', desc: 'Ghi nhớ chặt, ôn dày hơn' },
];

const DIALOG_CLOSEDBY_ATTR = { closedby: 'any' } as Record<string, string>;

const DIALOG_CLASS_MD =
  'm-auto max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-md overflow-y-auto rounded-2xl border-2 border-[#1E293B] bg-[#FCF9F0] p-0 text-[#1E293B] shadow-[6px_6px_0_#1E293B] backdrop:bg-[#1E293B]/45 sm:w-full dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[6px_6px_0_#070605] dark:backdrop:bg-black/70';

const DIALOG_CLASS_LG =
  'm-auto max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-lg overflow-y-auto rounded-2xl border-2 border-[#1E293B] bg-[#FCF9F0] p-0 text-[#1E293B] shadow-[6px_6px_0_#1E293B] backdrop:bg-[#1E293B]/45 sm:w-full dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[6px_6px_0_#070605] dark:backdrop:bg-black/70';

function parseTagsInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(/[,、\n]/)) {
    const cleaned = part.trim().replace(/^#+/, '').slice(0, 60);
    if (!cleaned) continue;
    if (!seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
      if (result.length >= 20) break;
    }
  }
  return result;
}

function normalizeRetentionPreset(val?: number | null): number {
  if (typeof val !== 'number' || Number.isNaN(val)) return 0.9;
  if (Math.abs(val - 0.85) < 0.02) return 0.85;
  if (Math.abs(val - 0.95) < 0.02) return 0.95;
  return 0.9;
}

function handleDialogBackdropClick(e: React.MouseEvent<HTMLDialogElement>) {
  if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
    return;
  }
  if (e.target === e.currentTarget) {
    e.currentTarget.close();
  }
}

/* ============================================================================
   1. Create Deck Modal (isolated state so typing never re-renders parent page)
   ============================================================================ */

interface CreateDeckDialogHandle {
  open: (openAfterDefault: boolean) => void;
}

interface CreateDeckDialogProps {
  onNotice: (notice: SrsNoticePayload) => void;
  onNavigateToDeck: (deckId: string) => void;
}

const CreateDeckDialog = memo(
  forwardRef<CreateDeckDialogHandle, CreateDeckDialogProps>(function CreateDeckDialog(
    { onNotice, onNavigateToDeck },
    ref,
  ) {
    const queryClient = useQueryClient();
    const { isComposing, imeProps, isEventComposing } = useImeGuard();
    const dialogRef = useRef<HTMLDialogElement | null>(null);

    const [newDeckName, setNewDeckName] = useState('');
    const [newDeckRetention, setNewDeckRetention] = useState<number>(0.9);
    const [openDeckAfterCreate, setOpenDeckAfterCreate] = useState(true);
    const [createDeckError, setCreateDeckError] = useState<string | null>(null);

    const openAfterRef = useRef(openDeckAfterCreate);
    openAfterRef.current = openDeckAfterCreate;

    useImperativeHandle(
      ref,
      () => ({
        open(openAfterDefault: boolean) {
          setNewDeckName('');
          setNewDeckRetention(0.9);
          setOpenDeckAfterCreate(openAfterDefault);
          setCreateDeckError(null);
          dialogRef.current?.showModal();
        },
      }),
      [],
    );

    const createDeckMutation = useMutation({
      mutationFn: (payload: { name: string; requestRetention: number }) =>
        srsApi.createDeck(payload),
      onSuccess: (created) => {
        setNewDeckName('');
        setNewDeckRetention(0.9);
        setCreateDeckError(null);
        dialogRef.current?.close();
        onNotice({
          text: `Đã tạo bộ thẻ "${created.name}" thành công!`,
          tone: 'success',
        });
        void queryClient.invalidateQueries({ queryKey: ['srs'] });
        if (openAfterRef.current) {
          onNavigateToDeck(created.id);
        }
      },
      onError: (err) => {
        setCreateDeckError(
          err instanceof ApiError ? err.message : 'Không thể tạo bộ thẻ mới lúc này.',
        );
      },
    });

    const handleImeKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLElement>) => {
        if (e.key === 'Enter' && isEventComposing(e)) {
          e.preventDefault();
        }
      },
      [isEventComposing],
    );

    const handleSubmit = useCallback(
      (e: React.FormEvent) => {
        e.preventDefault();
        if (isComposing) return;
        const trimmed = newDeckName.trim();
        if (!trimmed) {
          setCreateDeckError('Vui lòng nhập tên bộ thẻ.');
          return;
        }
        createDeckMutation.mutate({
          name: trimmed,
          requestRetention: newDeckRetention,
        });
      },
      [isComposing, newDeckName, newDeckRetention, createDeckMutation],
    );

    return (
      <dialog
        ref={dialogRef}
        onClick={handleDialogBackdropClick}
        {...DIALOG_CLOSEDBY_ATTR}
        className={DIALOG_CLASS_MD}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-4 py-3.5 sm:px-6 sm:py-4 dark:border-[#5C5349] dark:bg-[#2D2516]">
          <div className="flex min-w-0 items-center gap-2">
            <FolderPlus className="h-4.5 w-4.5 shrink-0 text-[#92400E] dark:text-[#FACC15]" />
            <h2 className="truncate text-base font-extrabold text-[#1E293B] sm:text-lg dark:text-[#F3EFE6]">
              Tạo bộ thẻ mới
            </h2>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FEE2E2] sm:h-7 sm:w-7 dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-red-950/60 dark:hover:text-red-300"
            aria-label="Đóng hộp thoại tạo bộ thẻ"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-4 sm:p-6">
          {createDeckError && (
            <div className="rounded-xl border border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
              {createDeckError}
            </div>
          )}

          <div>
            <label htmlFor="newDeckName" className="mb-1 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
              Tên bộ thẻ *
            </label>
            <input
              id="newDeckName"
              type="text"
              required
              maxLength={120}
              value={newDeckName}
              onChange={(e) => setNewDeckName(e.target.value)}
              onKeyDown={handleImeKeyDown}
              {...imeProps}
              placeholder="VD: Từ vựng N2 Công sở, Kanji Kinh tế..."
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-bold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
            />
          </div>

          <fieldset>
            <legend className="mb-1.5 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
              Mục tiêu xác suất ghi nhớ (FSRS Retention)
            </legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {RETENTION_OPTIONS.map((opt) => {
                const selected = newDeckRetention === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setNewDeckRetention(opt.value)}
                    className={`rounded-xl border-[1.5px] border-[#1E293B] p-2.5 text-left transition-[background-color,color,box-shadow] duration-150 dark:border-[#5C5349] ${
                      selected
                        ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                        : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                    }`}
                  >
                    <div className="text-xs font-extrabold">{opt.label}</div>
                    <div
                      className={`mt-0.5 text-[10px] font-semibold ${
                        selected
                          ? 'text-[#CBD5E1] dark:text-[#57534E]'
                          : 'text-[#57534E] dark:text-[#B5AEA4]'
                      }`}
                    >
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
            <input
              type="checkbox"
              checked={openDeckAfterCreate}
              onChange={(e) => setOpenDeckAfterCreate(e.target.checked)}
              className="h-4 w-4 rounded border-[#1E293B] accent-[#1E293B] dark:border-[#5C5349] dark:accent-[#FACC15]"
            />
            Mở bộ thẻ ngay sau khi tạo
          </label>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end sm:gap-2.5">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="kf-btn-outline min-h-[44px] w-full px-4 py-2 text-xs font-bold sm:min-h-[38px] sm:w-auto"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={createDeckMutation.isPending}
              className="kf-btn-ink min-h-[44px] w-full px-5 py-2 text-xs font-extrabold disabled:opacity-60 sm:min-h-[38px] sm:w-auto"
            >
              {createDeckMutation.isPending ? 'Đang tạo...' : 'Tạo bộ thẻ'}
            </button>
          </div>
        </form>
      </dialog>
    );
  }),
);

/* ============================================================================
   2. Rename / Settings Deck Modal
   ============================================================================ */

interface RenameDeckDialogHandle {
  open: (deck: SrsDeckDto) => void;
}

interface RenameDeckDialogProps {
  onNotice: (notice: SrsNoticePayload) => void;
}

const RenameDeckDialog = memo(
  forwardRef<RenameDeckDialogHandle, RenameDeckDialogProps>(function RenameDeckDialog(
    { onNotice },
    ref,
  ) {
    const queryClient = useQueryClient();
    const { isComposing, imeProps, isEventComposing } = useImeGuard();
    const dialogRef = useRef<HTMLDialogElement | null>(null);

    const [renamingDeck, setRenamingDeck] = useState<SrsDeckDto | null>(null);
    const [renameDeckName, setRenameDeckName] = useState('');
    const [renameDeckRetention, setRenameDeckRetention] = useState<number>(0.9);
    const [renameDeckError, setRenameDeckError] = useState<string | null>(null);

    useImperativeHandle(
      ref,
      () => ({
        open(deck: SrsDeckDto) {
          setRenamingDeck(deck);
          setRenameDeckName(deck.name);
          setRenameDeckRetention(normalizeRetentionPreset(deck.requestRetention));
          setRenameDeckError(null);
          dialogRef.current?.showModal();
        },
      }),
      [],
    );

    const updateDeckMutation = useMutation({
      mutationFn: (payload: { id: string; name: string; requestRetention: number }) =>
        srsApi.updateDeck(payload.id, {
          name: payload.name,
          requestRetention: payload.requestRetention,
        }),
      onSuccess: (updated) => {
        setRenameDeckError(null);
        setRenamingDeck(null);
        dialogRef.current?.close();
        onNotice({
          text: `Đã cập nhật bộ thẻ "${updated.name}".`,
          tone: 'success',
        });
        void queryClient.invalidateQueries({ queryKey: ['srs'] });
      },
      onError: (err) => {
        setRenameDeckError(
          err instanceof ApiError ? err.message : 'Không thể đổi tên bộ thẻ lúc này.',
        );
      },
    });

    const handleImeKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLElement>) => {
        if (e.key === 'Enter' && isEventComposing(e)) {
          e.preventDefault();
        }
      },
      [isEventComposing],
    );

    const handleSubmit = useCallback(
      (e: React.FormEvent) => {
        e.preventDefault();
        if (isComposing || !renamingDeck) return;
        const trimmed = renameDeckName.trim();
        if (!trimmed) {
          setRenameDeckError('Tên bộ thẻ không được để trống.');
          return;
        }
        updateDeckMutation.mutate({
          id: renamingDeck.id,
          name: trimmed,
          requestRetention: renameDeckRetention,
        });
      },
      [isComposing, renamingDeck, renameDeckName, renameDeckRetention, updateDeckMutation],
    );

    return (
      <dialog
        ref={dialogRef}
        onClick={handleDialogBackdropClick}
        onClose={() => setRenamingDeck(null)}
        {...DIALOG_CLOSEDBY_ATTR}
        className={DIALOG_CLASS_MD}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-4 py-3.5 sm:px-6 sm:py-4 dark:border-[#5C5349] dark:bg-[#2D2516]">
          <div className="flex min-w-0 items-center gap-2">
            <Pencil className="h-4 w-4 shrink-0 text-[#92400E] dark:text-[#FACC15]" />
            <h2 className="truncate text-base font-extrabold text-[#1E293B] sm:text-lg dark:text-[#F3EFE6]">
              Đổi tên bộ thẻ
            </h2>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FEE2E2] sm:h-7 sm:w-7 dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-red-950/60 dark:hover:text-red-300"
            aria-label="Đóng hộp thoại đổi tên bộ thẻ"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-4 sm:p-6">
          {renameDeckError && (
            <div className="rounded-xl border border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
              {renameDeckError}
            </div>
          )}

          <div>
            <label
              htmlFor="renameDeckName"
              className="mb-1 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]"
            >
              Tên bộ thẻ mới *
            </label>
            <input
              id="renameDeckName"
              type="text"
              required
              maxLength={120}
              value={renameDeckName}
              onChange={(e) => setRenameDeckName(e.target.value)}
              onKeyDown={handleImeKeyDown}
              {...imeProps}
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-bold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
            />
          </div>

          <fieldset>
            <legend className="mb-1.5 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
              Mục tiêu xác suất ghi nhớ (FSRS Retention)
            </legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {RETENTION_OPTIONS.map((opt) => {
                const selected = renameDeckRetention === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setRenameDeckRetention(opt.value)}
                    className={`rounded-xl border-[1.5px] border-[#1E293B] p-2.5 text-left transition-[background-color,color,box-shadow] duration-150 dark:border-[#5C5349] ${
                      selected
                        ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                        : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                    }`}
                  >
                    <div className="text-xs font-extrabold">{opt.label}</div>
                    <div
                      className={`mt-0.5 text-[10px] font-semibold ${
                        selected
                          ? 'text-[#CBD5E1] dark:text-[#57534E]'
                          : 'text-[#57534E] dark:text-[#B5AEA4]'
                      }`}
                    >
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end sm:gap-2.5">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="kf-btn-outline min-h-[44px] w-full px-4 py-2 text-xs font-bold sm:min-h-[38px] sm:w-auto"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={updateDeckMutation.isPending}
              className="kf-btn-ink min-h-[44px] w-full px-5 py-2 text-xs font-extrabold disabled:opacity-60 sm:min-h-[38px] sm:w-auto"
            >
              {updateDeckMutation.isPending ? 'Đang lưu...' : 'Lưu thay đổi'}
            </button>
          </div>
        </form>
      </dialog>
    );
  }),
);

/* ============================================================================
   3. Delete Deck Modal
   ============================================================================ */

interface DeleteDeckDialogHandle {
  open: (deck: SrsDeckDto) => void;
}

interface DeleteDeckDialogProps {
  selectedDeckId: string;
  onNotice: (notice: SrsNoticePayload) => void;
  onNavigateToDeck: (deckId: string) => void;
}

const DeleteDeckDialog = memo(
  forwardRef<DeleteDeckDialogHandle, DeleteDeckDialogProps>(function DeleteDeckDialog(
    { selectedDeckId, onNotice, onNavigateToDeck },
    ref,
  ) {
    const queryClient = useQueryClient();
    const dialogRef = useRef<HTMLDialogElement | null>(null);
    const selectedDeckIdRef = useRef(selectedDeckId);
    selectedDeckIdRef.current = selectedDeckId;

    const [deletingDeck, setDeletingDeck] = useState<SrsDeckDto | null>(null);
    const [deleteDeckMode, setDeleteDeckMode] = useState<DeleteSrsDeckMode>('move');
    const [deleteDeckError, setDeleteDeckError] = useState<string | null>(null);

    useImperativeHandle(
      ref,
      () => ({
        open(deck: SrsDeckDto) {
          if (deck.isDefault) return;
          setDeletingDeck(deck);
          setDeleteDeckMode('move');
          setDeleteDeckError(null);
          dialogRef.current?.showModal();
        },
      }),
      [],
    );

    const deleteDeckMutation = useMutation({
      mutationFn: (payload: { deck: SrsDeckDto; mode: DeleteSrsDeckMode }) =>
        srsApi.deleteDeck(payload.deck.id, { mode: payload.mode }),
      onSuccess: (res, vars) => {
        setDeleteDeckError(null);
        setDeletingDeck(null);
        dialogRef.current?.close();
        const moved = res?.movedCardsCount ?? 0;
        const deleted = res?.deletedCardsCount ?? 0;
        const summary =
          vars.mode === 'delete_cards'
            ? `Đã xóa bộ thẻ "${vars.deck.name}" cùng ${deleted} thẻ bên trong.`
            : `Đã xóa bộ thẻ "${vars.deck.name}" và chuyển ${moved} thẻ về Bộ thẻ mặc định.`;
        onNotice({ text: summary, tone: 'success' });
        if (selectedDeckIdRef.current === vars.deck.id) {
          onNavigateToDeck('');
        }
        void queryClient.invalidateQueries({ queryKey: ['srs'] });
      },
      onError: (err) => {
        setDeleteDeckError(
          err instanceof ApiError ? err.message : 'Không thể xóa bộ thẻ lúc này.',
        );
      },
    });

    const handleSubmit = useCallback(
      (e: React.FormEvent) => {
        e.preventDefault();
        if (!deletingDeck || deletingDeck.isDefault) return;
        deleteDeckMutation.mutate({ deck: deletingDeck, mode: deleteDeckMode });
      },
      [deletingDeck, deleteDeckMode, deleteDeckMutation],
    );

    return (
      <dialog
        ref={dialogRef}
        onClick={handleDialogBackdropClick}
        onClose={() => setDeletingDeck(null)}
        {...DIALOG_CLOSEDBY_ATTR}
        className={DIALOG_CLASS_MD}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b-[1.5px] border-[#1E293B] bg-[#FEE2E2] px-4 py-3.5 sm:px-6 sm:py-4 dark:border-[#5C5349] dark:bg-[#2B1618]">
          <div className="flex min-w-0 items-center gap-2">
            <Trash2 className="h-4.5 w-4.5 shrink-0 text-[#DC2626] dark:text-red-400" />
            <h2 className="truncate text-base font-extrabold text-[#991B1B] sm:text-lg dark:text-red-300">
              Xóa bộ thẻ
            </h2>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FEE2E2] sm:h-7 sm:w-7 dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-red-950/60 dark:hover:text-red-300"
            aria-label="Đóng hộp thoại xóa bộ thẻ"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-4 sm:p-6">
          {deleteDeckError && (
            <div className="rounded-xl border border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
              {deleteDeckError}
            </div>
          )}

          <p className="break-words text-sm font-semibold text-[#1E293B] dark:text-[#F3EFE6]">
            Bạn sắp xóa bộ thẻ{' '}
            <strong className="font-extrabold">&ldquo;{deletingDeck?.name}&rdquo;</strong>{' '}
            (hiện có{' '}
            <strong className="font-extrabold">{deletingDeck?.cardCount ?? 0} thẻ</strong>).
            Vui lòng chọn cách xử lý các thẻ bên trong:
          </p>

          <fieldset className="space-y-2.5">
            <legend className="sr-only">Tùy chọn xử lý thẻ khi xóa bộ thẻ</legend>

            <label
              className={`flex cursor-pointer items-start gap-3 rounded-xl border-[1.5px] p-3.5 transition-[background-color,border-color,box-shadow] duration-150 ${
                deleteDeckMode === 'move'
                  ? 'border-[#1E293B] bg-[#FEF9E7] shadow-[2px_2px_0_#1E293B] dark:border-[#FACC15] dark:bg-[#2D2516] dark:shadow-[2px_2px_0_#070605]'
                  : 'border-[#E7E0CC] bg-white hover:border-[#1E293B]/50 dark:border-[#36302A] dark:bg-[#26221E] dark:hover:border-[#5C5349]'
              }`}
            >
              <input
                type="radio"
                name="deleteDeckMode"
                value="move"
                checked={deleteDeckMode === 'move'}
                onChange={() => setDeleteDeckMode('move')}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#1E293B] dark:accent-[#FACC15]"
              />
              <div>
                <div className="text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                  Chuyển toàn bộ thẻ về Bộ thẻ mặc định rồi xóa bộ
                </div>
                <div className="mt-0.5 text-[11px] font-medium text-[#57534E] dark:text-[#B5AEA4]">
                  Khuyên dùng — giữ nguyên toàn bộ thẻ và lịch sử ôn tập FSRS-5 của bạn.
                </div>
              </div>
            </label>

            <label
              className={`flex cursor-pointer items-start gap-3 rounded-xl border-[1.5px] p-3.5 transition-[background-color,border-color,box-shadow] duration-150 ${
                deleteDeckMode === 'delete_cards'
                  ? 'border-[#DC2626] bg-[#FEE2E2]/80 shadow-[2px_2px_0_#DC2626] dark:border-red-500/80 dark:bg-red-950/50 dark:shadow-[2px_2px_0_#7F1D1D]'
                  : 'border-[#E7E0CC] bg-white hover:border-[#DC2626]/50 dark:border-[#36302A] dark:bg-[#26221E] dark:hover:border-red-700/60'
              }`}
            >
              <input
                type="radio"
                name="deleteDeckMode"
                value="delete_cards"
                checked={deleteDeckMode === 'delete_cards'}
                onChange={() => setDeleteDeckMode('delete_cards')}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#DC2626] dark:accent-red-500"
              />
              <div>
                <div className="text-xs font-extrabold text-[#991B1B] dark:text-red-300">
                  Xóa luôn cả thẻ trong bộ
                </div>
                <div className="mt-0.5 text-[11px] font-medium text-[#991B1B]/80 dark:text-red-300/85">
                  Hành động này không thể hoàn tác — toàn bộ {deletingDeck?.cardCount ?? 0} thẻ trong
                  bộ sẽ bị xóa vĩnh viễn.
                </div>
              </div>
            </label>
          </fieldset>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end sm:gap-2.5">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="kf-btn-outline min-h-[44px] w-full px-4 py-2 text-xs font-bold sm:min-h-[38px] sm:w-auto"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={deleteDeckMutation.isPending}
              className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#DC2626] px-5 py-2 text-xs font-extrabold text-white shadow-[2px_2px_0_#1E293B] transition-[background-color,opacity] duration-150 hover:bg-[#B91C1C] disabled:opacity-60 sm:min-h-[38px] sm:w-auto dark:border-red-500/70 dark:shadow-[2px_2px_0_#070605]"
            >
              {deleteDeckMutation.isPending ? 'Đang xóa...' : 'Xác nhận xóa bộ thẻ'}
            </button>
          </div>
        </form>
      </dialog>
    );
  }),
);

/* ============================================================================
   4. Create Card Modal (with Deck <select> + IME Guard)
   ============================================================================ */

interface CreateCardDialogHandle {
  open: (targetDeckId: string) => void;
}

interface CreateCardDialogProps {
  decks: SrsDeckDto[];
  onNotice: (notice: SrsNoticePayload) => void;
}

const CreateCardDialog = memo(
  forwardRef<CreateCardDialogHandle, CreateCardDialogProps>(function CreateCardDialog(
    { decks, onNotice },
    ref,
  ) {
    const queryClient = useQueryClient();
    const { isComposing, imeProps, isEventComposing } = useImeGuard();
    const dialogRef = useRef<HTMLDialogElement | null>(null);
    const decksRef = useRef(decks);
    decksRef.current = decks;

    const [createCardDeckId, setCreateCardDeckId] = useState('');
    const [frontText, setFrontText] = useState('');
    const [reading, setReading] = useState('');
    const [meaningVi, setMeaningVi] = useState('');
    const [contextSentence, setContextSentence] = useState('');
    const [tagsInput, setTagsInput] = useState('');
    const [createCardError, setCreateCardError] = useState<string | null>(null);

    useImperativeHandle(
      ref,
      () => ({
        open(targetDeckId: string) {
          setCreateCardDeckId(targetDeckId);
          setCreateCardError(null);
          dialogRef.current?.showModal();
        },
      }),
      [],
    );

    const createCardMutation = useMutation({
      mutationFn: (payload: {
        deckId?: string;
        frontText: string;
        reading?: string;
        meaningVi: string;
        contextSentence?: string;
        tags?: string[];
      }) =>
        srsApi.createCard({
          deckId: payload.deckId,
          sourceType: 'custom',
          frontText: payload.frontText,
          reading: payload.reading,
          meaningVi: payload.meaningVi,
          contextSentence: payload.contextSentence,
          tags: payload.tags,
        }),
      onSuccess: (created) => {
        const targetName = decksRef.current.find((d) => d.id === created.deckId)?.name;
        setFrontText('');
        setReading('');
        setMeaningVi('');
        setContextSentence('');
        setTagsInput('');
        setCreateCardError(null);
        dialogRef.current?.close();
        onNotice({
          text: targetName
            ? `Đã tạo thẻ mới "${created.frontText}" trong bộ "${targetName}"!`
            : `Đã tạo thẻ mới "${created.frontText}" thành công!`,
          tone: 'success',
        });
        void queryClient.invalidateQueries({ queryKey: ['srs'] });
      },
      onError: (err) => {
        setCreateCardError(err instanceof ApiError ? err.message : 'Không thể tạo thẻ mới.');
      },
    });

    const handleImeKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLElement>) => {
        if (e.key === 'Enter' && isEventComposing(e)) {
          e.preventDefault();
        }
      },
      [isEventComposing],
    );

    const handleSubmit = useCallback(
      (e: React.FormEvent) => {
        e.preventDefault();
        if (isComposing) return;
        const trimmedFront = frontText.trim();
        const trimmedMeaning = meaningVi.trim();
        if (!trimmedFront || !trimmedMeaning) {
          setCreateCardError('Vui lòng nhập mặt trước (tiếng Nhật) và nghĩa tiếng Việt.');
          return;
        }
        const parsedTags = parseTagsInput(tagsInput);
        createCardMutation.mutate({
          deckId: createCardDeckId || undefined,
          frontText: trimmedFront,
          reading: reading.trim() || undefined,
          meaningVi: trimmedMeaning,
          contextSentence: contextSentence.trim() || undefined,
          tags: parsedTags.length > 0 ? parsedTags : undefined,
        });
      },
      [
        isComposing,
        createCardDeckId,
        frontText,
        reading,
        meaningVi,
        contextSentence,
        tagsInput,
        createCardMutation,
      ],
    );

    return (
      <dialog
        ref={dialogRef}
        onClick={handleDialogBackdropClick}
        {...DIALOG_CLOSEDBY_ATTR}
        className={DIALOG_CLASS_LG}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-4 py-3.5 sm:px-6 sm:py-4 dark:border-[#5C5349] dark:bg-[#2D2516]">
          <h2 className="truncate text-base font-extrabold text-[#1E293B] sm:text-lg dark:text-[#F3EFE6]">
            Tạo thẻ Flashcard FSRS mới
          </h2>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FEE2E2] sm:h-7 sm:w-7 dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-red-950/60 dark:hover:text-red-300"
            aria-label="Đóng hộp thoại tạo thẻ"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-4 sm:p-6">
          {createCardError && (
            <div className="rounded-xl border border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
              {createCardError}
            </div>
          )}

          <div>
            <label
              htmlFor="createCardDeck"
              className="mb-1 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]"
            >
              Bộ thẻ
            </label>
            <select
              id="createCardDeck"
              value={createCardDeckId}
              onChange={(e) => setCreateCardDeckId(e.target.value)}
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-bold text-[#1E293B] outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6]"
            >
              {decks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.cardCount ?? 0} thẻ)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="cardFront" className="mb-1 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
              Mặt trước (Tiếng Nhật / Kanji) *
            </label>
            <input
              id="cardFront"
              type="text"
              required
              value={frontText}
              onChange={(e) => setFrontText(e.target.value)}
              onKeyDown={handleImeKeyDown}
              {...imeProps}
              placeholder="VD: 図書館"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-bold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
            />
          </div>

          <div>
            <label
              htmlFor="cardReading"
              className="mb-1 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]"
            >
              Cách đọc (Hiragana / Furigana)
            </label>
            <input
              id="cardReading"
              type="text"
              value={reading}
              onChange={(e) => setReading(e.target.value)}
              onKeyDown={handleImeKeyDown}
              {...imeProps}
              placeholder="VD: としょかん"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
            />
          </div>

          <div>
            <label
              htmlFor="cardMeaning"
              className="mb-1 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]"
            >
              Nghĩa tiếng Việt *
            </label>
            <input
              id="cardMeaning"
              type="text"
              required
              value={meaningVi}
              onChange={(e) => setMeaningVi(e.target.value)}
              onKeyDown={handleImeKeyDown}
              {...imeProps}
              placeholder="VD: Thư viện"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
            />
          </div>

          <div>
            <label
              htmlFor="cardContext"
              className="mb-1 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]"
            >
              Câu ví dụ ngữ cảnh (Tùy chọn)
            </label>
            <textarea
              id="cardContext"
              rows={2}
              value={contextSentence}
              onChange={(e) => setContextSentence(e.target.value)}
              onKeyDown={handleImeKeyDown}
              {...imeProps}
              placeholder="VD: 毎日図書館で勉強します。(Mỗi ngày tôi học ở thư viện.)"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-base font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
            />
          </div>

          <div>
            <label htmlFor="cardTags" className="mb-1 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
              Nhãn (Tags, cách nhau bởi dấu phẩy)
            </label>
            <input
              id="cardTags"
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              onKeyDown={handleImeKeyDown}
              {...imeProps}
              placeholder="VD: N2, tu-vung, ghi-chu"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-base font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
            />
          </div>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end sm:gap-2.5">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="kf-btn-outline min-h-[44px] w-full px-4 py-2 text-xs font-bold sm:min-h-[38px] sm:w-auto"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={createCardMutation.isPending}
              className="kf-btn-ink min-h-[44px] w-full px-5 py-2 text-xs font-extrabold disabled:opacity-60 sm:min-h-[38px] sm:w-auto"
            >
              {createCardMutation.isPending ? 'Đang lưu...' : 'Lưu vào bộ thẻ'}
            </button>
          </div>
        </form>
      </dialog>
    );
  }),
);

/* ============================================================================
   5. Edit Card Modal (with Deck <select> + Live Tag Preview + IME Guard)
   ============================================================================ */

interface EditCardDialogHandle {
  open: (card: SrsCardDto, fallbackDeckId: string) => void;
}

interface EditCardDialogProps {
  decks: SrsDeckDto[];
  onNotice: (notice: SrsNoticePayload) => void;
}

const EditCardDialog = memo(
  forwardRef<EditCardDialogHandle, EditCardDialogProps>(function EditCardDialog(
    { decks, onNotice },
    ref,
  ) {
    const queryClient = useQueryClient();
    const { isComposing, imeProps, isEventComposing } = useImeGuard();
    const dialogRef = useRef<HTMLDialogElement | null>(null);

    const [editingCard, setEditingCard] = useState<SrsCardDto | null>(null);
    const [editCardDeckId, setEditCardDeckId] = useState('');
    const [editFrontText, setEditFrontText] = useState('');
    const [editReading, setEditReading] = useState('');
    const [editMeaningVi, setEditMeaningVi] = useState('');
    const [editContextSentence, setEditContextSentence] = useState('');
    const [editTagsInput, setEditTagsInput] = useState('');
    const [editCardError, setEditCardError] = useState<string | null>(null);

    useImperativeHandle(
      ref,
      () => ({
        open(card: SrsCardDto, fallbackDeckId: string) {
          setEditingCard(card);
          setEditCardDeckId(card.deckId || fallbackDeckId);
          setEditFrontText(card.frontText);
          setEditReading(card.reading ?? '');
          setEditMeaningVi(card.meaningVi);
          setEditContextSentence(card.contextSentence ?? '');
          setEditTagsInput((card.tags ?? []).join(', '));
          setEditCardError(null);
          dialogRef.current?.showModal();
        },
      }),
      [],
    );

    const editPreviewTags = useMemo(() => parseTagsInput(editTagsInput), [editTagsInput]);

    const updateCardMutation = useMutation({
      mutationFn: (payload: {
        id: string;
        deckId?: string;
        frontText: string;
        reading: string | null;
        meaningVi: string;
        contextSentence: string | null;
        tags: string[];
      }) =>
        srsApi.updateCard(payload.id, {
          deckId: payload.deckId,
          frontText: payload.frontText,
          reading: payload.reading,
          meaningVi: payload.meaningVi,
          contextSentence: payload.contextSentence,
          tags: payload.tags,
        }),
      onSuccess: (updated) => {
        setEditCardError(null);
        setEditingCard(null);
        dialogRef.current?.close();
        onNotice({
          text: `Đã cập nhật thẻ "${updated.frontText}".`,
          tone: 'success',
        });
        void queryClient.invalidateQueries({ queryKey: ['srs'] });
      },
      onError: (err) => {
        setEditCardError(err instanceof ApiError ? err.message : 'Không thể cập nhật thẻ.');
      },
    });

    const handleImeKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLElement>) => {
        if (e.key === 'Enter' && isEventComposing(e)) {
          e.preventDefault();
        }
      },
      [isEventComposing],
    );

    const handleSubmit = useCallback(
      (e: React.FormEvent) => {
        e.preventDefault();
        if (isComposing || !editingCard) return;
        const trimmedFront = editFrontText.trim();
        const trimmedMeaning = editMeaningVi.trim();
        if (!trimmedFront || !trimmedMeaning) {
          setEditCardError('Vui lòng nhập mặt trước (tiếng Nhật) và nghĩa tiếng Việt.');
          return;
        }
        updateCardMutation.mutate({
          id: editingCard.id,
          deckId:
            editCardDeckId && editCardDeckId !== editingCard.deckId ? editCardDeckId : undefined,
          frontText: trimmedFront,
          reading: editReading.trim() || null,
          meaningVi: trimmedMeaning,
          contextSentence: editContextSentence.trim() || null,
          tags: parseTagsInput(editTagsInput),
        });
      },
      [
        isComposing,
        editingCard,
        editCardDeckId,
        editFrontText,
        editReading,
        editMeaningVi,
        editContextSentence,
        editTagsInput,
        updateCardMutation,
      ],
    );

    return (
      <dialog
        ref={dialogRef}
        onClick={handleDialogBackdropClick}
        onClose={() => setEditingCard(null)}
        {...DIALOG_CLOSEDBY_ATTR}
        className={DIALOG_CLASS_LG}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-4 py-3.5 sm:px-6 sm:py-4 dark:border-[#5C5349] dark:bg-[#2D2516]">
          <div className="flex min-w-0 items-center gap-2">
            <Pencil className="h-4 w-4 shrink-0 text-[#92400E] dark:text-[#FACC15]" />
            <h2 className="truncate text-base font-extrabold text-[#1E293B] sm:text-lg dark:text-[#F3EFE6]">
              Chỉnh sửa thẻ Flashcard
            </h2>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FEE2E2] sm:h-7 sm:w-7 dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-red-950/60 dark:hover:text-red-300"
            aria-label="Đóng hộp thoại chỉnh sửa thẻ"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-4 sm:p-6">
          {editCardError && (
            <div className="rounded-xl border border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
              {editCardError}
            </div>
          )}

          <div>
            <label
              htmlFor="editCardDeck"
              className="mb-1 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]"
            >
              Bộ thẻ
            </label>
            <select
              id="editCardDeck"
              value={editCardDeckId}
              onChange={(e) => setEditCardDeckId(e.target.value)}
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-bold text-[#1E293B] outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6]"
            >
              {decks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.cardCount ?? 0} thẻ)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="editCardFront"
              className="mb-1 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]"
            >
              Mặt trước (Tiếng Nhật / Kanji) *
            </label>
            <input
              id="editCardFront"
              type="text"
              required
              value={editFrontText}
              onChange={(e) => setEditFrontText(e.target.value)}
              onKeyDown={handleImeKeyDown}
              {...imeProps}
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-bold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
            />
          </div>

          <div>
            <label
              htmlFor="editCardReading"
              className="mb-1 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]"
            >
              Cách đọc (Hiragana / Furigana)
            </label>
            <input
              id="editCardReading"
              type="text"
              value={editReading}
              onChange={(e) => setEditReading(e.target.value)}
              onKeyDown={handleImeKeyDown}
              {...imeProps}
              placeholder="VD: もうしこむ"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
            />
          </div>

          <div>
            <label
              htmlFor="editCardMeaning"
              className="mb-1 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]"
            >
              Nghĩa tiếng Việt *
            </label>
            <input
              id="editCardMeaning"
              type="text"
              required
              value={editMeaningVi}
              onChange={(e) => setEditMeaningVi(e.target.value)}
              onKeyDown={handleImeKeyDown}
              {...imeProps}
              placeholder="VD: Đăng ký, nộp đơn"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
            />
          </div>

          <div>
            <label
              htmlFor="editCardContext"
              className="mb-1 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]"
            >
              Câu ví dụ ngữ cảnh
            </label>
            <textarea
              id="editCardContext"
              rows={3}
              value={editContextSentence}
              onChange={(e) => setEditContextSentence(e.target.value)}
              onKeyDown={handleImeKeyDown}
              {...imeProps}
              placeholder="Câu trích từ đề thi JLPT hoặc ví dụ cá nhân..."
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-base font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
            />
          </div>

          <div>
            <label
              htmlFor="editCardTags"
              className="mb-1 block text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]"
            >
              Nhãn (Tags, cách nhau bởi dấu phẩy)
            </label>
            <input
              id="editCardTags"
              type="text"
              value={editTagsInput}
              onChange={(e) => setEditTagsInput(e.target.value)}
              onKeyDown={handleImeKeyDown}
              {...imeProps}
              placeholder="VD: exam:jlpt-n2-2025-12, N2, exam_note"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-base font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
            />
            {editPreviewTags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {editPreviewTags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-0.5 rounded-md border border-[#1E293B]/30 bg-white px-2 py-0.5 text-[10px] font-bold text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]"
                  >
                    <Tag className="h-2.5 w-2.5" />
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end sm:gap-2.5">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="kf-btn-outline min-h-[44px] w-full px-4 py-2 text-xs font-bold sm:min-h-[38px] sm:w-auto"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={updateCardMutation.isPending}
              className="kf-btn-ink min-h-[44px] w-full px-5 py-2 text-xs font-extrabold disabled:opacity-60 sm:min-h-[38px] sm:w-auto"
            >
              {updateCardMutation.isPending ? 'Đang cập nhật...' : 'Lưu thay đổi'}
            </button>
          </div>
        </form>
      </dialog>
    );
  }),
);

/* ============================================================================
   Combined Dialog Host — Exposes stable imperative open* handle
   ============================================================================ */

export interface SrsDeckDialogsProps {
  decks: SrsDeckDto[];
  selectedDeckId: string;
  defaultDeckId: string;
  onNotice: (notice: SrsNoticePayload) => void;
  onNavigateToDeck: (deckId: string) => void;
}

export const SrsDeckDialogs = memo(
  forwardRef<SrsDeckDialogsHandle, SrsDeckDialogsProps>(function SrsDeckDialogs(
    { decks, selectedDeckId, defaultDeckId, onNotice, onNavigateToDeck },
    ref,
  ) {
    const createDeckRef = useRef<CreateDeckDialogHandle | null>(null);
    const renameDeckRef = useRef<RenameDeckDialogHandle | null>(null);
    const deleteDeckRef = useRef<DeleteDeckDialogHandle | null>(null);
    const createCardRef = useRef<CreateCardDialogHandle | null>(null);
    const editCardRef = useRef<EditCardDialogHandle | null>(null);

    const latestIdsRef = useRef({ selectedDeckId, defaultDeckId });
    latestIdsRef.current = { selectedDeckId, defaultDeckId };

    useImperativeHandle(
      ref,
      () => ({
        openCreateDeck() {
          createDeckRef.current?.open(!latestIdsRef.current.selectedDeckId);
        },
        openRenameDeck(deck: SrsDeckDto) {
          renameDeckRef.current?.open(deck);
        },
        openDeleteDeck(deck: SrsDeckDto) {
          deleteDeckRef.current?.open(deck);
        },
        openCreateCard(presetDeckId?: string) {
          const target =
            presetDeckId ||
            latestIdsRef.current.selectedDeckId ||
            latestIdsRef.current.defaultDeckId ||
            '';
          createCardRef.current?.open(target);
        },
        openEditCard(card: SrsCardDto) {
          editCardRef.current?.open(card, latestIdsRef.current.defaultDeckId || '');
        },
      }),
      [],
    );

    return (
      <>
        <CreateDeckDialog
          ref={createDeckRef}
          onNotice={onNotice}
          onNavigateToDeck={onNavigateToDeck}
        />
        <RenameDeckDialog ref={renameDeckRef} onNotice={onNotice} />
        <DeleteDeckDialog
          ref={deleteDeckRef}
          selectedDeckId={selectedDeckId}
          onNotice={onNotice}
          onNavigateToDeck={onNavigateToDeck}
        />
        <CreateCardDialog ref={createCardRef} decks={decks} onNotice={onNotice} />
        <EditCardDialog ref={editCardRef} decks={decks} onNotice={onNotice} />
      </>
    );
  }),
);

/* ============================================================================
   Floating Bulk Move Bar (appears when 1+ cards are selected inside a Deck)
   ============================================================================ */

export interface SrsBulkMoveBarProps {
  selectedCardIds: string[];
  otherDecks: SrsDeckDto[];
  targetDeckId: string;
  isMoving: boolean;
  onTargetDeckChange: (deckId: string) => void;
  onClearSelection: () => void;
  onMoveCards: () => void;
  onOpenCreateDeck: () => void;
}

export const SrsBulkMoveBar = memo(function SrsBulkMoveBar({
  selectedCardIds,
  otherDecks,
  targetDeckId,
  isMoving,
  onTargetDeckChange,
  onClearSelection,
  onMoveCards,
  onOpenCreateDeck,
}: SrsBulkMoveBarProps) {
  if (selectedCardIds.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Thanh chuyển bộ thẻ hàng loạt"
      className="fixed right-3 bottom-3 left-3 z-40 mx-auto mb-[env(safe-area-inset-bottom)] max-w-[46rem] rounded-2xl border-2 border-[#1E293B] bg-[#1E293B] px-3.5 py-3 text-white shadow-[4px_4px_0_#FACC15] sm:right-auto sm:bottom-5 sm:left-1/2 sm:w-[min(95vw,46rem)] sm:-translate-x-1/2 sm:px-4 dark:border-[#FACC15] dark:bg-[#26221E] dark:text-[#F3EFE6]"
    >
      <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
        <div className="flex items-center justify-between gap-2.5 sm:justify-start">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FACC15] px-3 py-1 text-xs font-extrabold text-[#1E293B]">
            <FolderInput className="h-3.5 w-3.5 shrink-0" />
            Đã chọn {selectedCardIds.length} thẻ
          </span>
          <button
            type="button"
            onClick={onClearSelection}
            className="text-xs font-bold text-[#CBD5E1] underline hover:text-white dark:text-[#B5AEA4] dark:hover:text-[#F3EFE6]"
          >
            Bỏ chọn
          </button>
        </div>

        {otherDecks.length > 0 ? (
          <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            <label htmlFor="bulkTargetDeck" className="text-xs font-bold text-[#E2E8F0] dark:text-[#F3EFE6]">
              Chuyển sang bộ:
            </label>
            <select
              id="bulkTargetDeck"
              value={targetDeckId}
              onChange={(e) => onTargetDeckChange(e.target.value)}
              className="min-h-[40px] w-full min-w-0 max-w-full rounded-xl border border-[#FACC15] bg-white px-3 py-1.5 text-base font-extrabold text-[#1E293B] outline-none focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:w-auto sm:max-w-[220px] sm:text-xs dark:bg-[#1D1A17] dark:text-[#F3EFE6]"
            >
              {otherDecks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.cardCount ?? 0})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!targetDeckId || isMoving}
              onClick={onMoveCards}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#FACC15] px-4 py-1.5 text-xs font-extrabold text-[#1E293B] transition-[background-color,opacity] duration-150 hover:bg-[#FDE047] disabled:opacity-60 sm:min-h-0 sm:w-auto dark:border-[#5C5349]"
            >
              {isMoving ? 'Đang chuyển...' : 'Chuyển bộ thẻ'}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#CBD5E1] dark:text-[#B5AEA4]">Chưa có bộ thẻ khác để chuyển.</span>
            <button
              type="button"
              onClick={onOpenCreateDeck}
              className="min-h-[38px] rounded-lg bg-[#FACC15] px-3 py-1.5 text-xs font-extrabold text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FDE047] sm:min-h-0"
            >
              + Tạo bộ thẻ mới
            </button>
          </div>
        )}
      </div>
    </div>
  );
});
