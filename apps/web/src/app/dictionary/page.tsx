'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  memo,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  BookMarked,
  BookOpen,
  Check,
  Languages,
  Layers,
  PenTool,
  Plus,
  Search,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { PaginationBar } from '@/components/pagination-bar';
import { extractKanjiChars, JlptBadge } from '@/components/ui-helpers';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { ApiError, dictionaryApi, srsApi } from '@/lib/api';
import type { DictEntryDto, KanjiDetailDto, KanjiEntryDto, SrsDeckDto } from '@/lib/types';

// Lazy-load KanjiStrokeAnimator so /dictionary skips SVG animator JS until a Kanji is inspected
const KanjiStrokeAnimator = dynamic(
  () => import('@/components/kanji-stroke-animator').then((mod) => mod.KanjiStrokeAnimator),
  {
    ssr: false,
    loading: () => (
      <div
        className="flex w-full min-w-0 flex-col items-center gap-3"
        aria-label="Đang tải mô phỏng thứ tự nét Kanji..."
      >
        <div className="relative aspect-square w-full max-w-[204px] animate-pulse overflow-hidden rounded-2xl border-[1.5px] border-[#1E293B]/25 bg-[#FCF9F0] shadow-[3px_3px_0_rgba(30,41,59,0.12)] dark:border-[#36302A] dark:bg-[#26221E] dark:shadow-[3px_3px_0_#070605]">
          <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[#D6CEB8] dark:border-[#4A423A]" />
          <div className="pointer-events-none absolute inset-y-0 left-1/2 border-l border-dashed border-[#D6CEB8] dark:border-[#4A423A]" />
        </div>
        <div className="h-8 w-48 animate-pulse rounded-lg bg-[#FBF2D5] dark:bg-[#2F2A24]" />
      </div>
    ),
  },
);

const LEVEL_FILTERS = ['ALL', 'N5', 'N4', 'N3', 'N2', 'N1'] as const;
const VOCAB_PAGE_SIZE_OPTIONS = [12, 24];
const KANJI_PAGE_SIZE = 12;
const QUICK_SUGGESTIONS = ['taberu', '柱', '愛', '導入', '図書館', '経済', '妥協'] as const;
const SAMPLE_KANJI = ['柱', '愛', '漢', '学', '道', '語'] as const;
const SINGLE_KANJI_RE = /^[\u4E00-\u9FAF\u3400-\u4DBF]$/;
const EMPTY_DECKS: SrsDeckDto[] = [];
const EMPTY_DICT_ENTRIES: DictEntryDto[] = [];
const EMPTY_KANJI_ENTRIES: KanjiEntryDto[] = [];
const EMPTY_STRINGS: string[] = [];
const VI_NUMBER_FORMATTER = new Intl.NumberFormat('vi-VN');

function speakJapanese(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'ja-JP';
    utter.rate = 0.92;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore unsupported browser speech synthesis
  }
}

function formatNumberVi(n: number): string {
  return VI_NUMBER_FORMATTER.format(n);
}

function formatKanjiGrade(grade?: number | null): string | null {
  if (!grade || grade <= 0) return null;
  if (grade >= 1 && grade <= 6) return `Tiểu học lớp ${grade}`;
  if (grade === 8) return 'Jōyō (Trung học)';
  if (grade === 9 || grade === 10) return 'Jinmeiyō';
  return `Cấp ${grade}`;
}

interface MatchingKanjiChipProps {
  kanji: KanjiEntryDto;
  isSelected: boolean;
  onSelect: (char: string) => void;
}

const MatchingKanjiChip = memo(function MatchingKanjiChip({
  kanji: k,
  isSelected,
  onSelect,
}: MatchingKanjiChipProps) {
  const shortMeaning = k.meaningVi?.trim() || k.meaningEn?.trim() || '';
  const isEnOnly = !k.meaningVi?.trim() && Boolean(k.meaningEn?.trim());

  return (
    <button
      type="button"
      onClick={() => onSelect(k.character)}
      className={`kf-card-interactive flex min-w-0 w-full items-center gap-3 rounded-xl border-[1.5px] border-[#1E293B] p-2.5 text-left transition-[transform,background-color,color,box-shadow] duration-150 dark:border-[#5C5349] ${
        isSelected
          ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
          : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
      }`}
    >
      <div
        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-[1.25px] text-2xl font-extrabold ${
          isSelected
            ? 'border-[#FACC15] bg-[#0F172A] text-[#FACC15] dark:border-[#1E293B] dark:bg-[#141210] dark:text-[#FACC15]'
            : 'border-[#1E293B] bg-[#FCF9F0] text-[#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6]'
        }`}
        style={{ fontFamily: 'var(--font-noto-jp), "Noto Sans JP", sans-serif' }}
      >
        {k.character}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {k.hanViet && (
            <span
              className={`text-xs font-extrabold uppercase ${
                isSelected
                  ? 'text-[#FACC15] dark:text-[#92400E]'
                  : 'text-[#DC2626] dark:text-red-400'
              }`}
            >
              {k.hanViet}
            </span>
          )}
          <span
            className={`text-[11px] font-bold ${
              isSelected
                ? 'text-white/75 dark:text-[#57534E]'
                : 'text-[#57534E] dark:text-[#B5AEA4]'
            }`}
          >
            {k.strokeCount} nét
          </span>
          {k.jlptLevel && <JlptBadge level={k.jlptLevel} className="px-1.5 py-0 text-[10px]" />}
        </div>

        {shortMeaning && (
          <p
            className={`mt-0.5 truncate text-xs font-semibold ${
              isSelected
                ? 'text-white/90 dark:text-[#1E293B]'
                : 'text-[#57534E] dark:text-[#B5AEA4]'
            }`}
          >
            {isEnOnly && (
              <span
                className={`mr-1 rounded border px-1 text-[9px] font-extrabold uppercase ${
                  isSelected
                    ? 'border-white/30 bg-white/10 text-white dark:border-[#1E293B]/30 dark:bg-[#1E293B]/10 dark:text-[#1E293B]'
                    : 'border-[#E7E0CC] bg-[#FCF9F0] text-[#57534E] dark:border-[#36302A] dark:bg-[#1D1A17] dark:text-[#B5AEA4]'
                }`}
              >
                EN
              </span>
            )}
            {shortMeaning}
          </p>
        )}
      </div>
    </button>
  );
});

interface DictResultCardProps {
  entry: DictEntryDto;
  kanjiChars: string[];
  activeKanjiInCard: string | null;
  savedState: 'added' | 'exists' | undefined;
  isSaving: boolean;
  onSelectKanji: (char: string) => void;
  onSaveEntry: (entry: DictEntryDto) => void;
}

const DictResultCard = memo(function DictResultCard({
  entry,
  kanjiChars,
  activeKanjiInCard,
  savedState,
  isSaving,
  onSelectKanji,
  onSaveEntry,
}: DictResultCardProps) {
  const meaningsVi = Array.isArray(entry.meaningsVi) ? entry.meaningsVi.filter(Boolean) : [];
  const meaningsEn = Array.isArray(entry.meaningsEn) ? entry.meaningsEn.filter(Boolean) : [];

  return (
    <article className="kf-card kf-shadow kf-cv-row kf-card-interactive min-w-0 p-4 sm:p-5">
      <div className="flex min-w-0 flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="jp-furigana break-words text-xl font-extrabold text-[#1E293B] sm:text-2xl dark:text-[#F3EFE6]">
              <ruby>
                {entry.lemma}
                {entry.reading && entry.reading !== entry.lemma && <rt>{entry.reading}</rt>}
              </ruby>
            </span>
            <button
              type="button"
              onClick={() => speakJapanese(entry.reading || entry.lemma)}
              title={`Nghe phát âm ${entry.lemma}`}
              aria-label={`Nghe phát âm ${entry.lemma}`}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#1E293B]/35 bg-[#FCF9F0] text-[#1E293B] transition-[background-color,border-color] duration-150 hover:border-[#1E293B] hover:bg-[#FACC15] sm:h-7 sm:w-7 dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:border-[#FACC15] dark:hover:bg-[#FACC15] dark:hover:text-[#141210]"
            >
              <Volume2 className="h-3.5 w-3.5" />
            </button>
            {entry.romaji && (
              <span className="break-words text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">{entry.romaji}</span>
            )}
            <JlptBadge level={entry.jlptLevel} />
          </div>

          {entry.partOfSpeech?.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {entry.partOfSpeech.slice(0, 5).map((pos) => (
                <span
                  key={pos}
                  className="rounded-md border border-[#E7E0CC] bg-[#FCF9F0] px-2 py-0.5 text-[11px] font-bold text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]"
                >
                  {pos}
                </span>
              ))}
            </div>
          )}

          {/* Meanings: Vietnamese prominent + JMdict English below or clean EN fallback */}
          {meaningsVi.length > 0 ? (
            <>
              <p className="mt-2.5 break-words text-sm font-extrabold leading-snug text-[#1E293B] dark:text-[#F3EFE6]">
                {meaningsVi.join(' · ')}
              </p>
              {meaningsEn.length > 0 && (
                <p className="mt-1 flex flex-wrap items-baseline gap-1.5 break-words text-xs text-[#57534E] dark:text-[#B5AEA4]">
                  <span className="rounded border border-[#E7E0CC] bg-[#FCF9F0] px-1.5 py-0 text-[10px] font-extrabold tracking-wide text-[#57534E] uppercase dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
                    EN
                  </span>
                  <span className="break-words">{meaningsEn.slice(0, 4).join('; ')}</span>
                </p>
              )}
            </>
          ) : meaningsEn.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap items-baseline gap-1.5">
              <span className="shrink-0 rounded border border-[#1E293B]/30 bg-[#FEF6D8] px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide text-[#92400E] uppercase dark:border-amber-700/60 dark:bg-[#2D2516] dark:text-amber-300">
                JMdict EN
              </span>
              <p className="break-words text-sm font-bold leading-snug text-[#1E293B] dark:text-[#F3EFE6]">
                {meaningsEn.slice(0, 5).join('; ')}
              </p>
            </div>
          ) : (
            <p className="mt-2.5 text-sm font-semibold text-[#57534E] dark:text-[#B5AEA4]">—</p>
          )}

          {kanjiChars.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-[#57534E] dark:text-[#B5AEA4]">Phân tích Kanji:</span>
              {kanjiChars.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => onSelectKanji(ch)}
                  className={`inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border-[1.25px] border-[#1E293B] px-2.5 py-0.5 text-sm font-extrabold transition-[background-color,color] duration-150 sm:min-h-0 sm:min-w-0 dark:border-[#5C5349] ${
                    activeKanjiInCard === ch
                      ? 'bg-[#1E293B] text-[#FACC15] dark:border-[#FACC15] dark:bg-[#FACC15] dark:text-[#141210]'
                      : 'bg-[#FEF6D8] text-[#1E293B] hover:bg-[#FACC15] dark:bg-[#2D2516] dark:text-[#F3EFE6] dark:hover:bg-[#FACC15] dark:hover:text-[#141210]'
                  }`}
                >
                  {ch}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => onSaveEntry(entry)}
          disabled={isSaving}
          className={`inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 self-start rounded-xl border-[1.5px] border-[#1E293B] px-3.5 py-2 text-xs font-extrabold transition-[background-color,color,opacity] duration-150 sm:min-h-[38px] sm:w-auto dark:border-[#5C5349] ${
            savedState
              ? 'bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'bg-[#FACC15] text-[#1E293B] shadow-[2px_2px_0_#1E293B] hover:bg-[#FDE047] dark:shadow-[2px_2px_0_#070605]'
          }`}
        >
          {savedState ? (
            <Check className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <Plus className="h-3.5 w-3.5 shrink-0" />
          )}
          {savedState === 'added'
            ? 'Đã lưu SRS'
            : savedState === 'exists'
              ? 'Đã có trong SRS'
              : 'Lưu vào SRS'}
        </button>
      </div>
    </article>
  );
});

function DictionaryPageContent() {
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const initialQ = (searchParams.get('q') || '').trim();
  const initialKanji = (searchParams.get('kanji') || '').trim();
  const { isComposing, imeProps, guardEnter } = useImeGuard();

  const [inputQuery, setInputQuery] = useState(initialQ);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQ);
  const deferredQuery = useDeferredValue(debouncedQuery);
  const [level, setLevel] = useState<(typeof LEVEL_FILTERS)[number]>('ALL');
  const deferredLevel = useDeferredValue(level);
  const [selectedKanji, setSelectedKanji] = useState<string | null>(
    SINGLE_KANJI_RE.test(initialKanji)
      ? initialKanji
      : SINGLE_KANJI_RE.test(initialQ)
        ? initialQ
        : null,
  );
  const [savedIds, setSavedIds] = useState<Record<string, 'added' | 'exists'>>({});
  const [selectedDeckId, setSelectedDeckId] = useState<string>('');
  const [notice, setNotice] = useState<string | null>(null);
  const [vocabPage, setVocabPage] = useState(1);
  const [vocabPageSize, setVocabPageSize] = useState(12);
  const [kanjiPage, setKanjiPage] = useState(1);

  const kanjiPanelRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (initialQ) {
      setInputQuery(initialQ);
      setDebouncedQuery(initialQ);
    }
  }, [initialQ]);

  useEffect(() => {
    if (SINGLE_KANJI_RE.test(initialKanji)) {
      setSelectedKanji(initialKanji);
    }
  }, [initialKanji]);

  useEffect(() => {
    if (isComposing) return;
    const trimmed = inputQuery.trim();
    if (trimmed === debouncedQuery) return;
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 240);
    return () => clearTimeout(timer);
  }, [inputQuery, debouncedQuery, isComposing]);

  // Automatically open Kanji Detail Panel when searching a single Kanji character
  useEffect(() => {
    if (SINGLE_KANJI_RE.test(debouncedQuery)) {
      setSelectedKanji((prev) => (prev === debouncedQuery ? prev : debouncedQuery));
    }
  }, [debouncedQuery]);

  // Reset pagination to page 1 when search query or JLPT filter changes
  const prevSearchFilterRef = useRef({ query: deferredQuery, level: deferredLevel });
  useEffect(() => {
    if (
      prevSearchFilterRef.current.query === deferredQuery &&
      prevSearchFilterRef.current.level === deferredLevel
    ) {
      return;
    }
    prevSearchFilterRef.current = { query: deferredQuery, level: deferredLevel };
    setVocabPage(1);
    setKanjiPage(1);
  }, [deferredQuery, deferredLevel]);

  const statsQuery = useQuery({
    queryKey: ['dictionary', 'stats'],
    queryFn: () => dictionaryApi.getStats(),
    staleTime: 15 * 60_000,
  });

  const searchQuery = useQuery({
    queryKey: ['dictionary', 'search', deferredQuery, deferredLevel],
    queryFn: () =>
      dictionaryApi.search({
        q: deferredQuery || undefined,
        level: deferredLevel === 'ALL' ? undefined : deferredLevel,
        limit: 48,
      }),
    placeholderData: keepPreviousData,
    staleTime: 15 * 60_000,
  });

  const kanjiQuery = useQuery({
    queryKey: ['dictionary', 'kanji', selectedKanji],
    queryFn: () => dictionaryApi.getKanji(selectedKanji as string),
    enabled: Boolean(selectedKanji),
    staleTime: 15 * 60_000,
  });

  const decksQuery = useQuery({
    queryKey: ['srs', 'decks'],
    queryFn: () => srsApi.getDecks(),
    enabled: isAuthenticated,
    staleTime: 2 * 60_000,
  });

  const userDecks: SrsDeckDto[] = decksQuery.data ?? EMPTY_DECKS;
  const activeTargetDeck = userDecks.find((d) => d.id === selectedDeckId) ?? null;

  const addSrsMutation = useMutation({
    mutationFn: async (entry: {
      key: string;
      sourceType: 'vocab' | 'kanji';
      sourceRefId: string;
      frontText: string;
      reading?: string;
      meaningVi: string;
      deckId?: string;
      deckLabel: string;
    }) => {
      try {
        const created = await srsApi.createCard({
          ...(entry.deckId ? { deckId: entry.deckId } : {}),
          sourceType: entry.sourceType,
          sourceRefId: entry.sourceRefId,
          frontText: entry.frontText,
          reading: entry.reading,
          meaningVi: entry.meaningVi,
        });
        return {
          key: entry.key,
          status: 'added' as const,
          label: entry.frontText,
          deckLabel: entry.deckLabel,
          deckId: created?.deckId ?? entry.deckId,
        };
      } catch (err) {
        if (err instanceof ApiError && (err.code === 'SRS_002' || err.status === 409)) {
          return {
            key: entry.key,
            status: 'exists' as const,
            label: entry.frontText,
            deckLabel: entry.deckLabel,
            deckId: entry.deckId,
          };
        }
        throw err;
      }
    },
    onSuccess: (res) => {
      setSavedIds((prev) => ({ ...prev, [res.key]: res.status }));
      setNotice(
        res.status === 'added'
          ? `Đã lưu "${res.label}" vào bộ thẻ "${res.deckLabel}"!`
          : `"${res.label}" đã tồn tại trong bộ thẻ SRS của bạn.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setNotice(err instanceof ApiError ? err.message : 'Vui lòng đăng nhập để lưu thẻ SRS.');
    },
  });

  const selectKanjiCharacter = useCallback((char: string) => {
    setSelectedKanji(char);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      requestAnimationFrame(() => {
        kanjiPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, []);

  const jumpToWord = useCallback((term: string) => {
    setInputQuery(term);
    setDebouncedQuery(term);
    setLevel((prev) => (prev !== 'ALL' ? 'ALL' : prev));
  }, []);

  const saveCtxRef = useRef({
    isAuthenticated,
    activeTargetDeck,
    mutate: addSrsMutation.mutate,
  });
  saveCtxRef.current = {
    isAuthenticated,
    activeTargetDeck,
    mutate: addSrsMutation.mutate,
  };

  const handleSaveDictEntry = useCallback((entry: DictEntryDto) => {
    const { isAuthenticated: authed, activeTargetDeck: deck, mutate } = saveCtxRef.current;
    if (!authed) {
      setNotice('Bạn cần đăng nhập để lưu từ vựng vào bộ thẻ FSRS-5.');
      return;
    }
    const meaningsVi = Array.isArray(entry.meaningsVi) ? entry.meaningsVi.filter(Boolean) : [];
    const meaningsEn = Array.isArray(entry.meaningsEn) ? entry.meaningsEn.filter(Boolean) : [];
    const primaryMeaning =
      meaningsVi.length > 0
        ? meaningsVi.slice(0, 3).join('; ')
        : meaningsEn.length > 0
          ? meaningsEn.slice(0, 3).join('; ')
          : entry.romaji || entry.lemma;

    mutate({
      key: `dict-${entry.id}`,
      sourceType: 'vocab',
      sourceRefId: entry.id,
      frontText: entry.lemma,
      reading: entry.reading,
      meaningVi: primaryMeaning,
      deckId: deck?.id,
      deckLabel: deck?.name ?? 'Từ vựng Từ điển',
    });
  }, []);

  const handleSaveKanjiEntry = useCallback((k: KanjiDetailDto) => {
    const { isAuthenticated: authed, activeTargetDeck: deck, mutate } = saveCtxRef.current;
    if (!authed) {
      setNotice('Vui lòng đăng nhập để lưu Kanji vào bộ thẻ FSRS-5.');
      return;
    }
    const meaningBody = k.meaningVi?.trim() || k.meaningEn?.trim() || k.character;
    const hanVietPrefix = k.hanViet ? `[${k.hanViet.toUpperCase()}] ` : '';

    mutate({
      key: `kanji-${k.character}`,
      sourceType: 'kanji',
      sourceRefId: k.character,
      frontText: k.character,
      reading: [
        k.onyomi?.length ? `On: ${k.onyomi.slice(0, 4).join(', ')}` : '',
        k.kunyomi?.length ? `Kun: ${k.kunyomi.slice(0, 4).join(', ')}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      meaningVi: `${hanVietPrefix}${meaningBody}`,
      deckId: deck?.id,
      deckLabel: deck?.name ?? 'Từ vựng Từ điển',
    });
  }, []);

  const results: DictEntryDto[] = searchQuery.data?.items ?? EMPTY_DICT_ENTRIES;
  const matchingKanji: KanjiEntryDto[] = searchQuery.data?.kanji ?? EMPTY_KANJI_ENTRIES;
  const stats = statsQuery.data;

  const vocabTotalPages = Math.max(1, Math.ceil(results.length / vocabPageSize));
  const safeVocabPage = Math.min(Math.max(1, vocabPage), vocabTotalPages);

  useEffect(() => {
    if (vocabPage > vocabTotalPages) {
      setVocabPage(vocabTotalPages);
    }
  }, [vocabPage, vocabTotalPages]);

  const paginatedVocab = useMemo(() => {
    const start = (safeVocabPage - 1) * vocabPageSize;
    return results.slice(start, start + vocabPageSize);
  }, [results, safeVocabPage, vocabPageSize]);

  const handleVocabPageSizeChange = useCallback((size: number) => {
    setVocabPageSize(size);
    setVocabPage(1);
  }, []);

  const kanjiTotalPages = Math.max(1, Math.ceil(matchingKanji.length / KANJI_PAGE_SIZE));
  const safeKanjiPage = Math.min(Math.max(1, kanjiPage), kanjiTotalPages);

  useEffect(() => {
    if (kanjiPage > kanjiTotalPages) {
      setKanjiPage(kanjiTotalPages);
    }
  }, [kanjiPage, kanjiTotalPages]);

  const paginatedKanji = useMemo(() => {
    const start = (safeKanjiPage - 1) * KANJI_PAGE_SIZE;
    return matchingKanji.slice(start, start + KANJI_PAGE_SIZE);
  }, [matchingKanji, safeKanjiPage]);

  const entryKanjiCharsList = useMemo(
    () => paginatedVocab.map((entry) => extractKanjiChars(entry.lemma)),
    [paginatedVocab],
  );

  const kanjiDetail = kanjiQuery.data;
  const kanjiSavedState = kanjiDetail ? savedIds[`kanji-${kanjiDetail.character}`] : undefined;
  const kanjiRadicals = kanjiDetail
    ? kanjiDetail.radicals?.length
      ? kanjiDetail.radicals
      : kanjiDetail.radical
        ? [kanjiDetail.radical]
        : EMPTY_STRINGS
    : EMPTY_STRINGS;
  const kanjiRelatedWords: DictEntryDto[] = kanjiDetail
    ? kanjiDetail.relatedWords?.length
      ? kanjiDetail.relatedWords
      : kanjiDetail.exampleWords ?? EMPTY_DICT_ENTRIES
    : EMPTY_DICT_ENTRIES;
  const kanjiGradeLabel = formatKanjiGrade(kanjiDetail?.grade);

  return (
    <div className="min-h-screen overflow-x-clip bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main className="mx-auto w-full max-w-6xl min-w-0 px-4 py-6 sm:px-6 sm:py-8">
        {/* Header & Search Panel */}
        <section className="kf-card kf-shadow mb-6 min-w-0 bg-[#FBF2D5] p-4 sm:p-6 dark:bg-[#2D2516]">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E293B] bg-[#FACC15] px-3 py-0.5 text-xs font-extrabold text-[#1E293B] dark:border-[#5C5349]">
                <BookMarked className="h-3.5 w-3.5 shrink-0" />
                Từ điển Mở JMdict · KANJIDIC2 · KanjiVG
              </span>
              <h1 className="mt-2.5 break-words text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl dark:text-[#F3EFE6]">
                Tra cứu Từ vựng &amp; Thứ tự nét Kanji
              </h1>
              <p className="mt-1 break-words text-sm text-[#57534E] dark:text-[#B5AEA4]">
                Hỗ trợ tìm kiếm theo Kanji, Hiragana/Katakana, Romaji (VD: <code>taberu</code>), âm Hán Việt hoặc nghĩa Việt/Anh.
              </p>
            </div>

            {/* Live Coverage Stats Pills (reserved geometry for 0 CLS on stats load) */}
            <div className="flex min-h-[68px] min-w-0 flex-wrap content-start items-center gap-2 lg:w-[372px] lg:shrink-0 lg:justify-end">
              {stats ? (
                <>
                  <span className="inline-flex h-[30px] items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-white px-3 text-xs font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[2px_2px_0_#070605]">
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#92400E] dark:text-[#FBBF24]" />
                    <span className="tabular-nums">{formatNumberVi(stats.dictCount)}</span>
                    <span>Từ vựng</span>
                  </span>
                  <span className="inline-flex h-[30px] items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-white px-3 text-xs font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[2px_2px_0_#070605]">
                    <Languages className="h-3.5 w-3.5 shrink-0 text-[#DC2626] dark:text-red-400" />
                    <span className="tabular-nums">{formatNumberVi(stats.kanjiCount)}</span>
                    <span>Chữ Kanji</span>
                  </span>
                  <span className="inline-flex h-[30px] items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-[#FEF9E7] px-3 text-xs font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:shadow-[2px_2px_0_#070605]">
                    <PenTool className="h-3.5 w-3.5 shrink-0 text-[#059669] dark:text-emerald-400" />
                    <span className="tabular-nums">
                      {formatNumberVi(stats.withStrokePathsCount)}
                    </span>
                    <span>Thứ tự nét KanjiVG</span>
                  </span>
                </>
              ) : (
                <>
                  <span
                    aria-hidden="true"
                    className="inline-flex h-[30px] items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B]/25 bg-white/80 px-3 text-xs font-extrabold text-[#57534E] dark:border-[#36302A] dark:bg-[#1D1A17] dark:text-[#B5AEA4]"
                  >
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#92400E]/60 dark:text-[#FBBF24]/60" />
                    <span className="inline-block h-3 w-11 animate-pulse rounded bg-[#E7E0CC] dark:bg-[#2F2A24]" />
                    <span>Từ vựng</span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="inline-flex h-[30px] items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B]/25 bg-white/80 px-3 text-xs font-extrabold text-[#57534E] dark:border-[#36302A] dark:bg-[#1D1A17] dark:text-[#B5AEA4]"
                  >
                    <Languages className="h-3.5 w-3.5 shrink-0 text-[#DC2626]/60 dark:text-red-400/60" />
                    <span className="inline-block h-3 w-9 animate-pulse rounded bg-[#E7E0CC] dark:bg-[#2F2A24]" />
                    <span>Chữ Kanji</span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="inline-flex h-[30px] items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B]/25 bg-[#FEF9E7]/80 px-3 text-xs font-extrabold text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]"
                  >
                    <PenTool className="h-3.5 w-3.5 shrink-0 text-[#059669]/60 dark:text-emerald-400/60" />
                    <span className="inline-block h-3 w-9 animate-pulse rounded bg-[#E7E0CC] dark:bg-[#2F2A24]" />
                    <span>Thứ tự nét KanjiVG</span>
                  </span>
                </>
              )}
            </div>
          </div>

          {/* IME-Safe Search Bar */}
          <div className="mt-5 flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4.5 w-4.5 -translate-y-1/2 text-[#57534E] dark:text-[#B5AEA4]" />
              <input
                type="search"
                value={inputQuery}
                onChange={(e) => setInputQuery(e.target.value)}
                onKeyDown={guardEnter(() => setDebouncedQuery(inputQuery.trim()))}
                {...imeProps}
                placeholder="Nhập Kanji (柱, 導入), Kana (たべる), Romaji (taberu), Hán Việt hoặc nghĩa..."
                className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white py-2.5 pr-4 pl-11 text-base font-semibold text-[#1E293B] shadow-[3px_3px_0_#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:py-3 sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:shadow-[3px_3px_0_#070605] dark:placeholder:text-[#8E867B]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
              {LEVEL_FILTERS.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLevel(lvl)}
                  className={`min-h-[40px] rounded-xl border-[1.5px] border-[#1E293B] px-3 py-2 text-xs font-extrabold transition sm:min-h-0 sm:py-2.5 dark:border-[#5C5349] ${
                    level === lvl
                      ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                      : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                  }`}
                >
                  {lvl === 'ALL' ? 'Tất cả' : lvl}
                </button>
              ))}
            </div>
          </div>

          {/* Quick suggestions + Compact SRS Deck Picker */}
          <div className="mt-3.5 flex min-w-0 flex-col justify-between gap-3 border-t border-[#E7E0CC] pt-3.5 lg:flex-row lg:items-center dark:border-[#5C5349]/40">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs sm:gap-2">
              <span className="font-bold text-[#57534E] dark:text-[#B5AEA4]">Gợi ý tra nhanh:</span>
              {QUICK_SUGGESTIONS.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => jumpToWord(term)}
                  className="min-h-[34px] rounded-lg border border-[#1E293B]/40 bg-white px-2.5 py-1 font-bold text-[#1E293B] transition hover:bg-[#FACC15] sm:min-h-0 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#FACC15] dark:hover:text-[#141210]"
                >
                  {term}
                </button>
              ))}
            </div>

            <div className="flex min-h-[44px] w-full min-w-0 flex-col justify-center gap-2 rounded-xl border-[1.25px] border-[#1E293B] bg-white px-3 py-2 shadow-[2px_2px_0_#1E293B] sm:w-auto sm:flex-row sm:items-center sm:py-1.5 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:shadow-[2px_2px_0_#070605]">
              <label
                htmlFor="dictTargetDeck"
                className="inline-flex shrink-0 items-center gap-1.5 text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]"
              >
                <Layers className="h-3.5 w-3.5 shrink-0 text-[#92400E] dark:text-[#FBBF24]" />
                <span>Lưu vào bộ thẻ:</span>
              </label>
              {isAuthenticated ? (
                <select
                  id="dictTargetDeck"
                  value={activeTargetDeck ? selectedDeckId : ''}
                  onChange={(e) => setSelectedDeckId(e.target.value)}
                  aria-label="Chọn bộ thẻ SRS để lưu từ vựng và Kanji"
                  className="min-h-[40px] w-full min-w-0 rounded-lg border border-[#1E293B]/35 bg-[#FCF9F0] px-2.5 py-1 text-base font-extrabold text-[#1E293B] outline-none focus:border-[#1E293B] focus:ring-2 focus:ring-[#FACC15] sm:min-h-[30px] sm:w-auto sm:max-w-[230px] sm:text-xs dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:focus:border-[#FACC15]"
                >
                  <option value="">Tự động (Từ vựng Từ điển)</option>
                  {userDecks.map((deck) => (
                    <option key={deck.id} value={deck.id}>
                      {deck.name} ({deck.cardCount ?? 0})
                    </option>
                  ))}
                </select>
              ) : (
                <Link
                  href="/login?next=/dictionary"
                  className="inline-flex min-h-[40px] items-center text-xs font-bold text-[#92400E] underline hover:text-[#1E293B] sm:min-h-[30px] dark:text-[#FBBF24] dark:hover:text-[#F3EFE6]"
                >
                  Đăng nhập để chọn bộ thẻ
                </Link>
              )}
            </div>
          </div>
        </section>

        {/* Notice banner */}
        {notice && (
          <div className="mb-5 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] px-4 py-2.5 text-sm font-bold text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
            <span className="flex min-w-0 flex-1 items-start gap-2 sm:items-center">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 sm:mt-0" />
              <span className="break-words">{notice}</span>
            </span>
            <div className="flex shrink-0 items-center gap-3">
              {!isAuthenticated && (
                <Link href="/login?next=/dictionary" className="underline">
                  Đăng nhập ngay
                </Link>
              )}
              <button type="button" onClick={() => setNotice(null)} className="text-xs underline">
                Đóng
              </button>
            </div>
          </div>
        )}

        {/* Main 2-column layout: Unified Search Results + Kanji Stroke Order & Detail Panel */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.35fr_1fr]">
          {/* Left Column: Matching Kanji Strip + Vocabulary Results */}
          <section className="min-w-0 space-y-5">
            {/* Matching Kanji Cards (when backend returns kanji matches for query) */}
            {matchingKanji.length > 0 && (
              <div
                id="dict-kanji-top"
                className="kf-card kf-shadow min-w-0 scroll-mt-24 bg-[#FFFDF7] p-3.5 sm:p-4 dark:bg-[#1D1A17]"
              >
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-[#57534E] uppercase dark:text-[#B5AEA4]">
                    <Languages className="h-3.5 w-3.5 shrink-0 text-[#DC2626] dark:text-red-400" />
                    Chữ Hán phù hợp ({matchingKanji.length})
                  </h2>
                  <span className="text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                    Bấm để xem thứ tự nét
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {paginatedKanji.map((k) => (
                    <MatchingKanjiChip
                      key={k.character}
                      kanji={k}
                      isSelected={selectedKanji === k.character}
                      onSelect={selectKanjiCharacter}
                    />
                  ))}
                </div>

                {matchingKanji.length > KANJI_PAGE_SIZE && (
                  <PaginationBar
                    compact
                    currentPage={safeKanjiPage}
                    totalPages={kanjiTotalPages}
                    totalItems={matchingKanji.length}
                    pageSize={KANJI_PAGE_SIZE}
                    itemLabel="chữ Kanji"
                    scrollTargetId="dict-kanji-top"
                    onPageChange={setKanjiPage}
                    className="mt-3"
                  />
                )}
              </div>
            )}

            {/* Vocabulary Results Section */}
            <div id="dict-vocab-top" className="scroll-mt-24 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold tracking-wider text-[#57534E] uppercase dark:text-[#B5AEA4]">
                  Từ vựng ({results.length})
                </h2>
                {debouncedQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setInputQuery('');
                      setDebouncedQuery('');
                    }}
                    className="text-xs font-bold text-[#57534E] underline hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:text-[#F3EFE6]"
                  >
                    Xóa từ khóa
                  </button>
                )}
              </div>

              {searchQuery.isLoading ? (
                <div className="space-y-3">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className="h-28 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white dark:border-[#36302A] dark:bg-[#1D1A17]"
                    />
                  ))}
                </div>
              ) : results.length === 0 ? (
                <div className="kf-card p-8 text-center">
                  <p className="text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                    Không tìm thấy mục từ phù hợp
                  </p>
                  <p className="mt-1 text-xs text-[#57534E] dark:text-[#B5AEA4]">
                    Thử nhập bằng Romaji (VD: <code>taberu</code>), Hiragana, Kanji đơn lẻ (VD:{' '}
                    <code>柱</code>) hoặc bỏ bộ lọc JLPT.
                  </p>
                </div>
              ) : (
                <>
                  {paginatedVocab.map((entry, idx) => {
                    const kanjiChars = entryKanjiCharsList[idx] ?? EMPTY_STRINGS;
                    const activeKanjiInCard =
                      selectedKanji && kanjiChars.includes(selectedKanji) ? selectedKanji : null;
                    return (
                      <DictResultCard
                        key={entry.id}
                        entry={entry}
                        kanjiChars={kanjiChars}
                        activeKanjiInCard={activeKanjiInCard}
                        savedState={savedIds[`dict-${entry.id}`]}
                        isSaving={addSrsMutation.isPending}
                        onSelectKanji={selectKanjiCharacter}
                        onSaveEntry={handleSaveDictEntry}
                      />
                    );
                  })}

                  {results.length > 12 && (
                    <PaginationBar
                      currentPage={safeVocabPage}
                      totalPages={vocabTotalPages}
                      totalItems={results.length}
                      pageSize={vocabPageSize}
                      pageSizeOptions={VOCAB_PAGE_SIZE_OPTIONS}
                      itemLabel="từ vựng"
                      scrollTargetId="dict-vocab-top"
                      onPageChange={setVocabPage}
                      onPageSizeChange={handleVocabPageSizeChange}
                    />
                  )}
                </>
              )}
            </div>
          </section>

          {/* Right Column: Rich Kanji Detail & Stroke Order Animator Panel */}
          <aside ref={kanjiPanelRef} className="min-w-0 lg:sticky lg:top-22 lg:self-start">
            <div className="kf-card kf-shadow min-w-0 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 border-b border-[#EFE8D5] pb-3 dark:border-[#36302A]">
                <h2 className="flex min-w-0 items-center gap-2 text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                  <Languages className="h-4.5 w-4.5 shrink-0 text-[#92400E] dark:text-[#FACC15]" />
                  <span className="truncate">Chi tiết Hán tự &amp; Thứ tự nét</span>
                </h2>
                {selectedKanji && (
                  <button
                    type="button"
                    onClick={() => setSelectedKanji(null)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg p-1 text-[#57534E] hover:bg-[#FCF9F0] hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
                    aria-label="Đóng bảng Kanji"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {!selectedKanji ? (
                <div className="py-7 text-center">
                  <div
                    className="mx-auto flex h-20 w-20 items-center justify-center rounded-2xl border-[1.5px] border-dashed border-[#1E293B]/40 bg-[#FCF9F0] text-4xl font-extrabold text-[#A8A29E] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#8E867B]"
                    style={{ fontFamily: 'var(--font-noto-jp), "Noto Sans JP", sans-serif' }}
                  >
                    漢
                  </div>
                  <p className="mt-3.5 text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                    Bấm vào bất kỳ chữ Kanji nào để xem nét vẽ
                  </p>
                  <p className="mt-1 text-xs text-[#57534E] dark:text-[#B5AEA4]">
                    Hỗ trợ mô phỏng thứ tự nét KanjiVG, âm Hán Việt Unihan, On/Kun, bộ thủ và từ ghép liên quan.
                  </p>

                  <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                    {SAMPLE_KANJI.map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => selectKanjiCharacter(ch)}
                        className="min-h-[40px] min-w-[40px] rounded-xl border-[1.25px] border-[#1E293B] bg-[#FEF6D8] px-3 py-1.5 text-base font-extrabold text-[#1E293B] transition hover:-translate-y-0.5 hover:bg-[#FACC15] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#F3EFE6] dark:hover:bg-[#FACC15] dark:hover:text-[#141210]"
                      >
                        {ch}
                      </button>
                    ))}
                  </div>
                </div>
              ) : kanjiQuery.isLoading ? (
                <div className="mt-5 flex flex-col items-center gap-4">
                  <div className="aspect-square w-full max-w-[192px] animate-pulse rounded-2xl border border-[#1E293B]/20 bg-[#FCF9F0] dark:border-[#36302A] dark:bg-[#26221E]" />
                  <div className="h-24 w-full animate-pulse rounded-xl bg-[#FCF9F0] dark:bg-[#26221E]" />
                </div>
              ) : kanjiQuery.error || !kanjiDetail ? (
                <div className="py-6 text-center text-sm font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                  Chưa có dữ liệu chi tiết cho Kanji{' '}
                  <strong className="text-[#1E293B] dark:text-[#F3EFE6]">{selectedKanji}</strong> trong cơ sở dữ liệu.
                </div>
              ) : (
                <div className="mt-4 min-w-0 space-y-4">
                  {/* Interactive Kanji Stroke Order Animator */}
                  <div className="flex w-full min-w-0 flex-col items-center">
                    <KanjiStrokeAnimator
                      character={kanjiDetail.character}
                      strokePaths={kanjiDetail.strokePaths ?? EMPTY_STRINGS}
                      size={204}
                    />
                  </div>

                  {/* Prominent Han-Viet + Metadata Badges */}
                  <div className="rounded-xl border border-[#E7E0CC] bg-[#FEF9E7]/80 p-3.5 dark:border-[#36302A] dark:bg-[#2D2516]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {kanjiDetail.hanViet && (
                          <span className="inline-flex items-center rounded-lg border-[1.25px] border-[#1E293B] bg-[#FACC15] px-2.5 py-0.5 text-sm font-extrabold tracking-wide text-[#1E293B] uppercase shadow-[1.5px_1.5px_0_#1E293B] dark:border-[#5C5349] dark:shadow-[1.5px_1.5px_0_#070605]">
                            {kanjiDetail.hanViet}
                          </span>
                        )}
                        <JlptBadge level={kanjiDetail.jlptLevel} />
                        {kanjiGradeLabel && (
                          <span className="rounded-full border border-[#1E293B]/30 bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#57534E] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#B5AEA4]">
                            {kanjiGradeLabel}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full border border-[#1E293B]/30 bg-white px-2 py-0.5 text-[11px] font-extrabold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6]">
                          {kanjiDetail.strokeCount} nét
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            speakJapanese(
                              kanjiDetail.kunyomi?.[0]?.replace(/\./g, '') ||
                                kanjiDetail.onyomi?.[0] ||
                                kanjiDetail.character,
                            )
                          }
                          title={`Phát âm mẫu cho ${kanjiDetail.character}`}
                          aria-label={`Phát âm mẫu cho ${kanjiDetail.character}`}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#1E293B]/35 bg-white text-[#1E293B] transition hover:bg-[#FACC15] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#FACC15] dark:hover:text-[#141210]"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Vietnamese & English Meanings */}
                    <div className="mt-2.5 space-y-1">
                      {kanjiDetail.meaningVi?.trim() && (
                        <p className="text-sm font-extrabold leading-snug text-[#1E293B] dark:text-[#F3EFE6]">
                          {kanjiDetail.meaningVi}
                        </p>
                      )}
                      {kanjiDetail.meaningEn?.trim() && (
                        <p className="flex flex-wrap items-baseline gap-1.5 text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                          <span className="rounded border border-[#E7E0CC] bg-white px-1.5 py-0 text-[9px] font-extrabold tracking-wide text-[#92400E] uppercase dark:border-[#36302A] dark:bg-[#1D1A17] dark:text-[#FBBF24]">
                            EN
                          </span>
                          <span className={!kanjiDetail.meaningVi?.trim() ? 'font-bold text-[#1E293B] dark:text-[#F3EFE6]' : ''}>
                            {kanjiDetail.meaningEn}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Readings & Radicals Chips */}
                  <div className="space-y-2.5 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-3.5 text-xs dark:border-[#36302A] dark:bg-[#26221E]">
                    <div>
                      <div className="mb-1 font-extrabold text-[#57534E] dark:text-[#B5AEA4]">Âm On (音読み)</div>
                      {kanjiDetail.onyomi?.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {kanjiDetail.onyomi.map((on) => (
                            <button
                              key={on}
                              type="button"
                              onClick={() => speakJapanese(on)}
                              title={`Nghe âm On ${on}`}
                              className="rounded-md border border-[#1E293B]/25 bg-white px-2 py-0.5 text-xs font-bold text-[#1E293B] transition hover:border-[#1E293B] hover:bg-[#FEF6D8] dark:border-[#4A423A] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:border-[#FACC15] dark:hover:bg-[#2F2A24]"
                            >
                              {on}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="font-bold text-[#A8A29E] dark:text-[#8E867B]">—</span>
                      )}
                    </div>

                    <div>
                      <div className="mb-1 font-extrabold text-[#57534E] dark:text-[#B5AEA4]">Âm Kun (訓読み)</div>
                      {kanjiDetail.kunyomi?.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {kanjiDetail.kunyomi.map((kun) => (
                            <button
                              key={kun}
                              type="button"
                              onClick={() => speakJapanese(kun.replace(/\./g, ''))}
                              title={`Nghe âm Kun ${kun}`}
                              className="rounded-md border border-[#1E293B]/25 bg-white px-2 py-0.5 text-xs font-bold text-[#92400E] transition hover:border-[#1E293B] hover:bg-[#FEF6D8] dark:border-[#4A423A] dark:bg-[#1D1A17] dark:text-[#FBBF24] dark:hover:border-[#FACC15] dark:hover:bg-[#2F2A24]"
                            >
                              {kun}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="font-bold text-[#A8A29E] dark:text-[#8E867B]">—</span>
                      )}
                    </div>

                    <div>
                      <div className="mb-1 font-extrabold text-[#57534E] dark:text-[#B5AEA4]">Bộ thủ</div>
                      {kanjiRadicals.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {kanjiRadicals.map((rad) => (
                            <span
                              key={rad}
                              className="rounded-md border border-[#E7E0CC] bg-[#FBF2D5] px-2 py-0.5 text-xs font-extrabold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#F3EFE6]"
                            >
                              {rad}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="font-bold text-[#A8A29E] dark:text-[#8E867B]">—</span>
                      )}
                    </div>
                  </div>

                  {/* 1-click Save Kanji to SRS */}
                  <button
                    type="button"
                    onClick={() => handleSaveKanjiEntry(kanjiDetail)}
                    disabled={addSrsMutation.isPending}
                    className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-2.5 text-center text-xs font-extrabold transition ${
                      kanjiSavedState
                        ? 'bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'kf-btn-ink'
                    }`}
                  >
                    {kanjiSavedState ? (
                      <Check className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Plus className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="break-words">
                      {kanjiSavedState === 'added'
                        ? `Đã lưu Kanji "${kanjiDetail.character}" vào SRS`
                        : kanjiSavedState === 'exists'
                          ? `Kanji "${kanjiDetail.character}" đã có trong SRS`
                          : `Lưu Kanji "${kanjiDetail.character}" vào SRS`}
                    </span>
                  </button>

                  {/* Related Compound Words (clickable chips that jump straight into lookup) */}
                  {kanjiRelatedWords.length > 0 && (
                    <div className="border-t border-[#EFE8D5] pt-3 dark:border-[#36302A]">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold tracking-wider text-[#57534E] uppercase dark:text-[#B5AEA4]">
                        <span>Từ ghép liên quan</span>
                        <span className="text-[10px] font-semibold normal-case text-[#A8A29E] dark:text-[#8E867B]">
                          Bấm để tra từ
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {kanjiRelatedWords.slice(0, 8).map((w) => {
                          const viFirst = Array.isArray(w.meaningsVi) ? w.meaningsVi[0] : '';
                          const enFirst = Array.isArray(w.meaningsEn) ? w.meaningsEn[0] : '';
                          const gloss = viFirst || enFirst || '';

                          return (
                            <button
                              key={w.id}
                              type="button"
                              onClick={() => jumpToWord(w.lemma)}
                              className="group flex min-h-[44px] w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] px-3 py-2 text-left text-xs transition hover:border-[#1E293B] hover:bg-[#FEF9E7] dark:border-[#36302A] dark:bg-[#26221E] dark:hover:border-[#5C5349] dark:hover:bg-[#2F2A24]"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-baseline gap-1.5">
                                  <span className="font-extrabold text-[#1E293B] group-hover:underline dark:text-[#F3EFE6]">
                                    {w.lemma}
                                  </span>
                                  {w.reading && w.reading !== w.lemma && (
                                    <span className="text-[11px] font-semibold text-[#92400E] dark:text-[#FBBF24]">
                                      ({w.reading})
                                    </span>
                                  )}
                                  {w.jlptLevel && (
                                    <JlptBadge
                                      level={w.jlptLevel}
                                      className="px-1.5 py-0 text-[9px]"
                                    />
                                  )}
                                </div>
                                {gloss && (
                                  <p className="mt-0.5 truncate text-[11px] text-[#57534E] dark:text-[#B5AEA4]">
                                    {!viFirst && enFirst && (
                                      <span className="mr-1 rounded border border-[#E7E0CC] bg-white px-1 text-[9px] font-extrabold text-[#57534E] dark:border-[#36302A] dark:bg-[#1D1A17] dark:text-[#B5AEA4]">
                                        EN
                                      </span>
                                    )}
                                    {gloss}
                                  </p>
                                )}
                              </div>
                              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#A8A29E] transition group-hover:text-[#1E293B] dark:text-[#8E867B] dark:group-hover:text-[#F3EFE6]" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>

        {/* Open-Data Attribution Footer */}
        <footer className="mt-10 rounded-2xl border border-[#E7E0CC] bg-[#FBF2D5]/55 px-5 py-3.5 text-center text-xs font-medium text-[#57534E] dark:border-[#36302A] dark:bg-[#2D2516]/60 dark:text-[#B5AEA4]">
          Dữ liệu từ điển mở: EDRDG JMdict &amp; KANJIDIC2 (CC BY-SA 4.0) · KanjiVG (CC BY-SA 3.0) · Unicode Unihan · KotoFlow JLPT.
        </footer>
      </main>
    </div>
  );
}

function DictionaryPageFallback() {
  return (
    <div className="min-h-screen overflow-x-clip bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main className="mx-auto w-full max-w-6xl min-w-0 px-4 py-6 sm:px-6 sm:py-8">
        <div className="kf-card kf-shadow mb-6 h-56 animate-pulse bg-[#FBF2D5] dark:bg-[#2D2516]" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.35fr_1fr]">
          <div className="space-y-3.5">
            <div className="h-28 animate-pulse rounded-2xl border-[1.5px] border-[#E7E0CC] bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
            <div className="h-28 animate-pulse rounded-2xl border-[1.5px] border-[#E7E0CC] bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
            <div className="h-28 animate-pulse rounded-2xl border-[1.5px] border-[#E7E0CC] bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
          </div>
          <div className="h-96 animate-pulse rounded-2xl border-[1.5px] border-[#E7E0CC] bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
        </div>
      </main>
    </div>
  );
}

export default function DictionaryPage() {
  return (
    <Suspense fallback={<DictionaryPageFallback />}>
      <DictionaryPageContent />
    </Suspense>
  );
}
