'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { examsApi } from '@/lib/api';
import type {
  CreateExamNoteDto,
  ExamNoteDto,
  ExamNotesLinkedDeckDto,
  ExportExamNotesSrsDto,
  ExportExamNotesSrsResponseDto,
  UpdateExamNoteDto,
} from '@/lib/types';

export function normalizeExamNoteText(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[【】「」『』（）()［］\[\]]/g, '')
    .replace(/^[、。,.!?！？・\s]+|[、。,.!?！？・\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

interface LocalExamNotesCache {
  examTitle?: string;
  linkedDeck: ExamNotesLinkedDeckDto | null;
  notes: ExamNoteDto[];
  updatedAt: number;
}

function getStorageKey(examId: string): string {
  return `kotoflow_exam_notes_v1_${examId}`;
}

function readLocalCache(examId: string): LocalExamNotesCache | null {
  if (typeof window === 'undefined' || !examId) return null;
  try {
    const raw = window.localStorage.getItem(getStorageKey(examId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalExamNotesCache;
    if (!parsed || !Array.isArray(parsed.notes)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeLocalCache(examId: string, cache: LocalExamNotesCache): void {
  if (typeof window === 'undefined' || !examId) return;
  try {
    window.localStorage.setItem(getStorageKey(examId), JSON.stringify(cache));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export interface PinExamNoteInput {
  surfaceText: string;
  questionId?: string | null;
  questionLabel?: string | null;
  contextSentence?: string | null;
  userNote?: string | null;
  /** Ignored in Strict mode so zero meanings/readings are stored prematurely */
  lemma?: string | null;
  reading?: string | null;
  meaningVi?: string | null;
}

export interface UseExamNotesOptions {
  examId?: string | null;
  attemptId?: string | null;
  examTitle?: string;
  isStrictMode?: boolean;
  /** Auto-enrich unenriched notes once when loaded (Review mode after Strict submission) */
  autoEnrichOnLoad?: boolean;
  enabled?: boolean;
}

export function useExamNotes(options: UseExamNotesOptions) {
  const {
    examId,
    attemptId,
    examTitle: initialExamTitle = '',
    isStrictMode = false,
    autoEnrichOnLoad = false,
    enabled = true,
  } = options;

  const queryClient = useQueryClient();

  const [notes, setNotes] = useState<ExamNoteDto[]>([]);
  const [linkedDeck, setLinkedDeck] = useState<ExamNotesLinkedDeckDto | null>(null);
  const [examTitle, setExamTitle] = useState<string>(initialExamTitle);
  const [isLoading, setIsLoading] = useState(false);
  const [isEnriching, setIsEnriching] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const notesRef = useRef<ExamNoteDto[]>(notes);
  notesRef.current = notes;
  const linkedDeckRef = useRef<ExamNotesLinkedDeckDto | null>(linkedDeck);
  linkedDeckRef.current = linkedDeck;
  const autoEnrichedExamRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialExamTitle) {
      setExamTitle(initialExamTitle);
    }
  }, [initialExamTitle]);

  const persistMirror = useCallback(
    (nextNotes: ExamNoteDto[], nextDeck: ExamNotesLinkedDeckDto | null, title?: string) => {
      if (!examId) return;
      writeLocalCache(examId, {
        examTitle: title ?? examTitle,
        linkedDeck: nextDeck,
        notes: nextNotes,
        updatedAt: Date.now(),
      });
    },
    [examId, examTitle],
  );

  const enrichAllNotes = useCallback(async (): Promise<{
    enrichedCount: number;
    notes: ExamNoteDto[];
  }> => {
    // Hard guard: NEVER enrich during Strict mode!
    if (!examId || isStrictMode) {
      return { enrichedCount: 0, notes: notesRef.current };
    }
    setIsEnriching(true);
    setError(null);
    try {
      const res = await examsApi.enrichNotes(examId);
      const nextNotes = Array.isArray(res?.notes) ? res.notes : notesRef.current;
      setNotes(nextNotes);
      persistMirror(nextNotes, linkedDeckRef.current);
      return { enrichedCount: res?.enrichedCount ?? 0, notes: nextNotes };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể tự động tra cách đọc/nghĩa.';
      setError(msg);
      return { enrichedCount: 0, notes: notesRef.current };
    } finally {
      setIsEnriching(false);
    }
  }, [examId, isStrictMode, persistMirror]);

  const refreshNotes = useCallback(async () => {
    if (!examId || !enabled) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await examsApi.getNotes(examId);
      const serverNotes = Array.isArray(res?.notes) ? res.notes : [];
      const serverDeck = res?.linkedDeck ?? null;
      const serverTitle = res?.examTitle || initialExamTitle;
      setNotes(serverNotes);
      setLinkedDeck(serverDeck);
      if (serverTitle) setExamTitle(serverTitle);
      persistMirror(serverNotes, serverDeck, serverTitle);

      // Post-Strict Review: automatically enrich notes that still lack reading/lemma once
      if (
        autoEnrichOnLoad &&
        !isStrictMode &&
        autoEnrichedExamRef.current !== examId &&
        serverNotes.some((n) => !n.reading || !n.lemma)
      ) {
        autoEnrichedExamRef.current = examId;
        void enrichAllNotes();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể đồng bộ Sổ từ đề thi.';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [
    examId,
    enabled,
    initialExamTitle,
    persistMirror,
    autoEnrichOnLoad,
    isStrictMode,
    enrichAllNotes,
  ]);

  // Hydrate optimistically from localStorage, then fetch authoritative server list
  useEffect(() => {
    if (!examId || !enabled) return;
    const cached = readLocalCache(examId);
    if (cached) {
      setNotes(cached.notes);
      setLinkedDeck(cached.linkedDeck);
      if (cached.examTitle && !initialExamTitle) {
        setExamTitle(cached.examTitle);
      }
    }
    void refreshNotes();
  }, [examId, enabled, initialExamTitle, refreshNotes]);

  const findDuplicateNote = useCallback(
    (text: string): ExamNoteDto | undefined => {
      const normalized = normalizeExamNoteText(text);
      if (!normalized) return undefined;
      return notesRef.current.find((note) => {
        if (note.normalizedText === normalized) return true;
        if (normalizeExamNoteText(note.surfaceText) === normalized) return true;
        if (note.lemma && normalizeExamNoteText(note.lemma) === normalized) return true;
        return false;
      });
    },
    [],
  );

  const pinNote = useCallback(
    async (input: PinExamNoteInput): Promise<{ created: boolean; note: ExamNoteDto }> => {
      if (!examId) {
        throw new Error('Thiếu mã đề thi để lưu ghi chú.');
      }

      const cleanedSurface = input.surfaceText.replace(/[【】]/g, '').trim().slice(0, 200);
      const normalizedText = normalizeExamNoteText(cleanedSurface);
      if (!normalizedText) {
        throw new Error('Nội dung ghi chú không hợp lệ.');
      }

      const existing = findDuplicateNote(cleanedSurface);
      const nowIso = new Date().toISOString();
      const tempId = existing?.id ?? `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      // Build payload: Strict mode ALWAYS sets autoEnrich: false and strips reading/meaning/lemma!
      const payload: CreateExamNoteDto = {
        surfaceText: cleanedSurface,
        attemptId: attemptId || undefined,
        questionId: input.questionId || undefined,
        contextSentence: input.contextSentence?.trim() || undefined,
        userNote: input.userNote?.trim() || undefined,
        autoEnrich: !isStrictMode,
        ...(!isStrictMode
          ? {
              lemma: input.lemma?.trim() || undefined,
              reading: input.reading?.trim() || undefined,
              meaningVi: input.meaningVi?.trim() || undefined,
            }
          : {}),
      };

      const optimisticNote: ExamNoteDto = existing
        ? {
            ...existing,
            userNote: payload.userNote ?? existing.userNote,
            contextSentence: payload.contextSentence ?? existing.contextSentence,
            questionLabel: input.questionLabel ?? existing.questionLabel,
            updatedAt: nowIso,
          }
        : {
            id: tempId,
            examId,
            attemptId: attemptId ?? null,
            questionId: input.questionId ?? null,
            questionLabel: input.questionLabel ?? null,
            surfaceText: cleanedSurface,
            normalizedText,
            lemma: isStrictMode ? null : (input.lemma ?? null),
            reading: isStrictMode ? null : (input.reading ?? null),
            meaningVi: isStrictMode ? null : (input.meaningVi ?? null),
            contextSentence: payload.contextSentence ?? null,
            userNote: payload.userNote ?? null,
            pos: null,
            jlptLevel: null,
            srsCardId: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          };

      const optimisticList = existing
        ? notesRef.current.map((n) => (n.id === existing.id ? optimisticNote : n))
        : [optimisticNote, ...notesRef.current];

      setNotes(optimisticList);
      persistMirror(optimisticList, linkedDeckRef.current);
      setError(null);

      try {
        const res = await examsApi.createNote(examId, payload);
        const savedNote: ExamNoteDto = {
          ...res.note,
          questionLabel: res.note.questionLabel ?? input.questionLabel ?? existing?.questionLabel ?? null,
        };

        setNotes((prev) => {
          const withoutTemp = prev.filter((n) => n.id !== tempId && n.id !== savedNote.id);
          const next = [savedNote, ...withoutTemp];
          persistMirror(next, linkedDeckRef.current);
          return next;
        });

        return { created: res.created, note: savedNote };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Không thể lưu từ vào Sổ từ máy chủ.';
        setError(msg);
        // Keep optimistic local note in cache so learner doesn't lose pinned word during exam
        return { created: !existing, note: optimisticNote };
      }
    },
    [examId, attemptId, isStrictMode, findDuplicateNote, persistMirror],
  );

  const updateNote = useCallback(
    async (noteId: string, patch: UpdateExamNoteDto): Promise<ExamNoteDto | null> => {
      if (!examId) return null;

      // In Strict mode, block accidental meaningVi/reading/lemma mutations
      const safePatch: UpdateExamNoteDto = isStrictMode
        ? {
            surfaceText: patch.surfaceText,
            contextSentence: patch.contextSentence,
            userNote: patch.userNote,
          }
        : patch;

      const prevNotes = notesRef.current;
      const target = prevNotes.find((n) => n.id === noteId);
      if (!target) return null;

      const optimistic: ExamNoteDto = {
        ...target,
        ...safePatch,
        normalizedText: safePatch.surfaceText
          ? normalizeExamNoteText(safePatch.surfaceText)
          : target.normalizedText,
        updatedAt: new Date().toISOString(),
      };

      const optimisticList = prevNotes.map((n) => (n.id === noteId ? optimistic : n));
      setNotes(optimisticList);
      persistMirror(optimisticList, linkedDeckRef.current);

      if (noteId.startsWith('local-')) {
        return optimistic;
      }

      try {
        const updated = await examsApi.updateNote(examId, noteId, safePatch);
        const merged: ExamNoteDto = {
          ...updated,
          questionLabel: updated.questionLabel ?? target.questionLabel ?? null,
        };
        setNotes((curr) => {
          const next = curr.map((n) => (n.id === noteId ? merged : n));
          persistMirror(next, linkedDeckRef.current);
          return next;
        });
        return merged;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Không thể cập nhật ghi chú.';
        setError(msg);
        return optimistic;
      }
    },
    [examId, isStrictMode, persistMirror],
  );

  const deleteNote = useCallback(
    async (noteId: string): Promise<boolean> => {
      if (!examId) return false;
      const prevNotes = notesRef.current;
      const nextNotes = prevNotes.filter((n) => n.id !== noteId);
      setNotes(nextNotes);
      persistMirror(nextNotes, linkedDeckRef.current);

      if (noteId.startsWith('local-')) {
        return true;
      }

      try {
        await examsApi.deleteNote(examId, noteId);
        return true;
      } catch (err) {
        // Rollback on server failure
        setNotes(prevNotes);
        persistMirror(prevNotes, linkedDeckRef.current);
        const msg = err instanceof Error ? err.message : 'Không thể xóa từ khỏi Sổ từ.';
        setError(msg);
        return false;
      }
    },
    [examId, persistMirror],
  );

  const exportToSrs = useCallback(
    async (payload?: ExportExamNotesSrsDto): Promise<ExportExamNotesSrsResponseDto> => {
      if (!examId) {
        throw new Error('Thiếu mã đề thi để xuất Flashcard.');
      }
      if (isStrictMode) {
        throw new Error('Chế độ Strict chỉ cho phép xuất Flashcard sau khi nộp bài.');
      }
      setIsExporting(true);
      setError(null);
      try {
        const res = await examsApi.exportNotesToSrs(examId, payload);
        // Refresh notes + linkedDeck counts + SRS cache
        await refreshNotes();
        void queryClient.invalidateQueries({ queryKey: ['srs'] });
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Không thể xuất bộ thẻ Flashcard.';
        setError(msg);
        throw err;
      } finally {
        setIsExporting(false);
      }
    },
    [examId, isStrictMode, refreshNotes, queryClient],
  );

  return {
    notes,
    linkedDeck,
    examTitle,
    isLoading,
    isEnriching,
    isExporting,
    error,
    setError,
    refreshNotes,
    pinNote,
    updateNote,
    deleteNote,
    enrichAllNotes,
    exportToSrs,
    findDuplicateNote,
  };
}
