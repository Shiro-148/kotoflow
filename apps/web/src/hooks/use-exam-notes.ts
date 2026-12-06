'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/components/auth-provider';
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

const EXAM_NOTES_LEGACY_PREFIX = 'kotoflow_exam_notes_v1_';
const EXAM_NOTES_STORAGE_PREFIX = 'kotoflow_exam_notes_v2_';

function getStorageKey(userId: string, examId: string): string {
  return `${EXAM_NOTES_STORAGE_PREFIX}${userId}_${examId}`;
}

export function purgeLegacyExamNotesStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(EXAM_NOTES_LEGACY_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors in private browsing mode
  }
}

export function clearUserExamNotesStorage(userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const userPrefix = userId
      ? `${EXAM_NOTES_STORAGE_PREFIX}${userId}_`
      : EXAM_NOTES_STORAGE_PREFIX;
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (
        key &&
        (key.startsWith(EXAM_NOTES_LEGACY_PREFIX) || key.startsWith(userPrefix))
      ) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors in private browsing mode
  }
}

function readLocalCache(userId: string, examId: string): LocalExamNotesCache | null {
  if (typeof window === 'undefined' || !userId || !examId) return null;
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId, examId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalExamNotesCache;
    if (!parsed || !Array.isArray(parsed.notes)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeLocalCache(
  userId: string,
  examId: string,
  cache: LocalExamNotesCache,
): void {
  if (typeof window === 'undefined' || !userId || !examId) return;
  try {
    window.localStorage.setItem(getStorageKey(userId, examId), JSON.stringify(cache));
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
  userId?: string | null;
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
    userId: explicitUserId,
    examTitle: initialExamTitle = '',
    isStrictMode = false,
    autoEnrichOnLoad = false,
    enabled = true,
  } = options;

  const { user } = useAuth();
  const userId = explicitUserId ?? user?.id ?? null;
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
  const examTitleRef = useRef<string>(examTitle);
  examTitleRef.current = examTitle;
  const initialExamTitleRef = useRef<string>(initialExamTitle);
  initialExamTitleRef.current = initialExamTitle;
  const autoEnrichedExamRef = useRef<string | null>(null);
  const refreshRequestIdRef = useRef(0);
  const activeContextRef = useRef({ userId, examId });
  activeContextRef.current = { userId, examId };

  useEffect(() => {
    if (initialExamTitle) {
      examTitleRef.current = initialExamTitle;
      setExamTitle(initialExamTitle);
    }
  }, [initialExamTitle]);

  const persistMirror = useCallback(
    (nextNotes: ExamNoteDto[], nextDeck: ExamNotesLinkedDeckDto | null, title?: string) => {
      if (!userId || !examId) return;
      writeLocalCache(userId, examId, {
        examTitle: title ?? examTitleRef.current,
        linkedDeck: nextDeck,
        notes: nextNotes,
        updatedAt: Date.now(),
      });
    },
    [userId, examId],
  );

  const enrichAllNotes = useCallback(async (): Promise<{
    enrichedCount: number;
    notes: ExamNoteDto[];
  }> => {
    // Hard guard: NEVER enrich during Strict mode!
    if (!userId || !examId || isStrictMode) {
      return { enrichedCount: 0, notes: notesRef.current };
    }
    setIsEnriching(true);
    setError(null);
    try {
      const res = await examsApi.enrichNotes(examId);
      if (
        activeContextRef.current.examId !== examId ||
        activeContextRef.current.userId !== userId
      ) {
        return { enrichedCount: 0, notes: notesRef.current };
      }
      const nextNotes = Array.isArray(res?.notes) ? res.notes : notesRef.current;
      notesRef.current = nextNotes;
      setNotes(nextNotes);
      persistMirror(nextNotes, linkedDeckRef.current);
      return { enrichedCount: res?.enrichedCount ?? 0, notes: nextNotes };
    } catch (err) {
      if (
        activeContextRef.current.examId === examId &&
        activeContextRef.current.userId === userId
      ) {
        const msg = err instanceof Error ? err.message : 'Không thể tự động tra cách đọc/nghĩa.';
        setError(msg);
      }
      return { enrichedCount: 0, notes: notesRef.current };
    } finally {
      if (
        activeContextRef.current.examId === examId &&
        activeContextRef.current.userId === userId
      ) {
        setIsEnriching(false);
      }
    }
  }, [userId, examId, isStrictMode, persistMirror]);

  const refreshNotes = useCallback(async () => {
    if (!userId || !examId || !enabled) return;
    const requestId = refreshRequestIdRef.current + 1;
    refreshRequestIdRef.current = requestId;
    setIsLoading(true);
    setError(null);
    try {
      const res = await examsApi.getNotes(examId);
      if (
        refreshRequestIdRef.current !== requestId ||
        activeContextRef.current.examId !== examId ||
        activeContextRef.current.userId !== userId
      ) {
        return;
      }
      const serverNotes = Array.isArray(res?.notes) ? res.notes : [];
      const serverDeck = res?.linkedDeck ?? null;
      const serverTitle = res?.examTitle || initialExamTitleRef.current;
      notesRef.current = serverNotes;
      linkedDeckRef.current = serverDeck;
      setNotes(serverNotes);
      setLinkedDeck(serverDeck);
      if (serverTitle) {
        examTitleRef.current = serverTitle;
        setExamTitle(serverTitle);
      }
      persistMirror(serverNotes, serverDeck, serverTitle);

      // Post-Strict Review: automatically enrich notes that still lack reading/lemma once
      const enrichKey = `${userId}:${examId}`;
      if (
        autoEnrichOnLoad &&
        !isStrictMode &&
        autoEnrichedExamRef.current !== enrichKey &&
        serverNotes.some((n) => !n.reading || !n.lemma)
      ) {
        autoEnrichedExamRef.current = enrichKey;
        void enrichAllNotes();
      }
    } catch (err) {
      if (
        refreshRequestIdRef.current !== requestId ||
        activeContextRef.current.examId !== examId ||
        activeContextRef.current.userId !== userId
      ) {
        return;
      }
      const msg = err instanceof Error ? err.message : 'Không thể đồng bộ Sổ từ đề thi.';
      setError(msg);
    } finally {
      if (refreshRequestIdRef.current === requestId) {
        setIsLoading(false);
      }
    }
  }, [
    userId,
    examId,
    enabled,
    persistMirror,
    autoEnrichOnLoad,
    isStrictMode,
    enrichAllNotes,
  ]);

  // Purge legacy unscoped keys, hydrate user-scoped cache, then fetch authoritative server list
  useEffect(() => {
    purgeLegacyExamNotesStorage();
    if (!userId || !examId || !enabled) {
      refreshRequestIdRef.current += 1;
      notesRef.current = [];
      linkedDeckRef.current = null;
      setNotes([]);
      setLinkedDeck(null);
      setIsLoading(false);
      return;
    }
    const cached = readLocalCache(userId, examId);
    if (cached) {
      notesRef.current = cached.notes;
      linkedDeckRef.current = cached.linkedDeck;
      setNotes(cached.notes);
      setLinkedDeck(cached.linkedDeck);
      if (cached.examTitle && !initialExamTitleRef.current) {
        examTitleRef.current = cached.examTitle;
        setExamTitle(cached.examTitle);
      }
    } else {
      notesRef.current = [];
      linkedDeckRef.current = null;
      setNotes([]);
      setLinkedDeck(null);
    }
    void refreshNotes();
    return () => {
      refreshRequestIdRef.current += 1;
    };
  }, [userId, examId, enabled, refreshNotes]);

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

      notesRef.current = optimisticList;
      setNotes(optimisticList);
      persistMirror(optimisticList, linkedDeckRef.current);
      setError(null);

      try {
        const res = await examsApi.createNote(examId, payload);
        const savedNote: ExamNoteDto = {
          ...res.note,
          questionLabel: res.note.questionLabel ?? input.questionLabel ?? existing?.questionLabel ?? null,
        };

        if (
          activeContextRef.current.examId === examId &&
          activeContextRef.current.userId === userId
        ) {
          const withoutTemp = notesRef.current.filter(
            (n) => n.id !== tempId && n.id !== savedNote.id,
          );
          const next = [savedNote, ...withoutTemp];
          notesRef.current = next;
          setNotes(next);
          persistMirror(next, linkedDeckRef.current);
        }

        return { created: res.created, note: savedNote };
      } catch (err) {
        if (
          activeContextRef.current.examId === examId &&
          activeContextRef.current.userId === userId
        ) {
          const msg = err instanceof Error ? err.message : 'Không thể lưu từ vào Sổ từ máy chủ.';
          setError(msg);
        }
        // Keep optimistic local note in cache so learner doesn't lose pinned word during exam
        return { created: !existing, note: optimisticNote };
      }
    },
    [userId, examId, attemptId, isStrictMode, findDuplicateNote, persistMirror],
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
      notesRef.current = optimisticList;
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
        if (
          activeContextRef.current.examId === examId &&
          activeContextRef.current.userId === userId
        ) {
          const next = notesRef.current.map((n) => (n.id === noteId ? merged : n));
          notesRef.current = next;
          setNotes(next);
          persistMirror(next, linkedDeckRef.current);
        }
        return merged;
      } catch (err) {
        if (
          activeContextRef.current.examId === examId &&
          activeContextRef.current.userId === userId
        ) {
          const msg = err instanceof Error ? err.message : 'Không thể cập nhật ghi chú.';
          setError(msg);
        }
        return optimistic;
      }
    },
    [userId, examId, isStrictMode, persistMirror],
  );

  const deleteNote = useCallback(
    async (noteId: string): Promise<boolean> => {
      if (!examId) return false;
      const prevNotes = notesRef.current;
      const deletedIndex = prevNotes.findIndex((n) => n.id === noteId);
      const deletedNote = deletedIndex >= 0 ? prevNotes[deletedIndex] : null;
      const nextNotes = prevNotes.filter((n) => n.id !== noteId);
      notesRef.current = nextNotes;
      setNotes(nextNotes);
      persistMirror(nextNotes, linkedDeckRef.current);

      if (noteId.startsWith('local-')) {
        return true;
      }

      try {
        await examsApi.deleteNote(examId, noteId);
        return true;
      } catch (err) {
        // Rollback on server failure: re-insert only the failed note if still absent
        if (
          activeContextRef.current.examId === examId &&
          activeContextRef.current.userId === userId
        ) {
          if (deletedNote) {
            const current = notesRef.current;
            if (!current.some((n) => n.id === deletedNote.id)) {
              const restored = [...current];
              const insertAt = Math.min(Math.max(deletedIndex, 0), restored.length);
              restored.splice(insertAt, 0, deletedNote);
              notesRef.current = restored;
              setNotes(restored);
              persistMirror(restored, linkedDeckRef.current);
            }
          }
          const msg = err instanceof Error ? err.message : 'Không thể xóa từ khỏi Sổ từ.';
          setError(msg);
        }
        return false;
      }
    },
    [userId, examId, persistMirror],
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
