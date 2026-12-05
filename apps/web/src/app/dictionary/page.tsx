'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  BookMarked,
  BookOpen,
  Check,
  Database,
  Languages,
  Layers,
  PenTool,
  Plus,
  Search,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { AppNavbar } from '@/components/app-navbar';
import { useAuth } from '@/components/auth-provider';
import { KanjiStrokeAnimator } from '@/components/kanji-stroke-animator';
import { extractKanjiChars, JlptBadge } from '@/components/ui-helpers';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { ApiError, dictionaryApi, srsApi } from '@/lib/api';
import type { DictEntryDto, KanjiDetailDto, KanjiEntryDto, SrsDeckDto } from '@/lib/types';

const LEVEL_FILTERS = ['ALL', 'N5', 'N4', 'N3', 'N2', 'N1'] as const;
const QUICK_SUGGESTIONS = ['taberu', '柱', '愛', '導入', '図書館', '経済', '妥協'] as const;
const SAMPLE_KANJI = ['柱', '愛', '漢', '学', '道', '語'] as const;
const SINGLE_KANJI_RE = /^[\u4E00-\u9FAF\u3400-\u4DBF]$/;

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
  return n.toLocaleString('vi-VN');
}

function formatKanjiGrade(grade?: number | null): string | null {
  if (!grade || grade <= 0) return null;
  if (grade >= 1 && grade <= 6) return `Tiểu học lớp ${grade}`;
  if (grade === 8) return 'Jōyō (Trung học)';
  if (grade === 9 || grade === 10) return 'Jinmeiyō';
  return `Cấp ${grade}`;
}

function DictionaryPageContent() {
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const initialQ = (searchParams.get('q') || '').trim();
  const initialKanji = (searchParams.get('kanji') || '').trim();
  const { isComposing, imeProps, guardEnter } = useImeGuard();

  const [inputQuery, setInputQuery] = useState(initialQ);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQ);
  const [level, setLevel] = useState<(typeof LEVEL_FILTERS)[number]>('ALL');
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
    const timer = setTimeout(() => {
      setDebouncedQuery(inputQuery.trim());
    }, 240);
    return () => clearTimeout(timer);
  }, [inputQuery, isComposing]);

  // Automatically open Kanji Detail Panel when searching a single Kanji character
  useEffect(() => {
    if (SINGLE_KANJI_RE.test(debouncedQuery)) {
      setSelectedKanji(debouncedQuery);
    }
  }, [debouncedQuery]);

  const statsQuery = useQuery({
    queryKey: ['dictionary', 'stats'],
    queryFn: () => dictionaryApi.getStats(),
    staleTime: 5 * 60 * 1000,
  });

  const searchQuery = useQuery({
    queryKey: ['dictionary', 'search', debouncedQuery, level],
    queryFn: () =>
      dictionaryApi.search({
        q: debouncedQuery || undefined,
        level: level === 'ALL' ? undefined : level,
        limit: 30,
      }),
  });

  const kanjiQuery = useQuery({
    queryKey: ['dictionary', 'kanji', selectedKanji],
    queryFn: () => dictionaryApi.getKanji(selectedKanji as string),
    enabled: Boolean(selectedKanji),
  });

  const decksQuery = useQuery({
    queryKey: ['srs', 'decks'],
    queryFn: () => srsApi.getDecks(),
    enabled: isAuthenticated,
    staleTime: 60 * 1000,
  });

  const userDecks: SrsDeckDto[] = decksQuery.data ?? [];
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

  function selectKanjiCharacter(char: string) {
    setSelectedKanji(char);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      requestAnimationFrame(() => {
        kanjiPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }

  function jumpToWord(term: string) {
    setInputQuery(term);
    setDebouncedQuery(term);
    if (level !== 'ALL') {
      setLevel('ALL');
    }
  }

  function handleSaveDictEntry(entry: DictEntryDto) {
    if (!isAuthenticated) {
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

    addSrsMutation.mutate({
      key: `dict-${entry.id}`,
      sourceType: 'vocab',
      sourceRefId: entry.id,
      frontText: entry.lemma,
      reading: entry.reading,
      meaningVi: primaryMeaning,
      deckId: activeTargetDeck?.id,
      deckLabel: activeTargetDeck?.name ?? 'Từ vựng Từ điển',
    });
  }

  function handleSaveKanjiEntry(k: KanjiDetailDto) {
    if (!isAuthenticated) {
      setNotice('Vui lòng đăng nhập để lưu Kanji vào bộ thẻ FSRS-5.');
      return;
    }
    const meaningBody = k.meaningVi?.trim() || k.meaningEn?.trim() || k.character;
    const hanVietPrefix = k.hanViet ? `[${k.hanViet.toUpperCase()}] ` : '';

    addSrsMutation.mutate({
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
      deckId: activeTargetDeck?.id,
      deckLabel: activeTargetDeck?.name ?? 'Từ vựng Từ điển',
    });
  }

  const results: DictEntryDto[] = searchQuery.data?.items ?? [];
  const matchingKanji: KanjiEntryDto[] = searchQuery.data?.kanji ?? [];
  const stats = statsQuery.data;

  const kanjiDetail = kanjiQuery.data;
  const kanjiSavedState = kanjiDetail ? savedIds[`kanji-${kanjiDetail.character}`] : undefined;
  const kanjiRadicals = kanjiDetail
    ? kanjiDetail.radicals?.length
      ? kanjiDetail.radicals
      : kanjiDetail.radical
        ? [kanjiDetail.radical]
        : []
    : [];
  const kanjiRelatedWords: DictEntryDto[] = kanjiDetail
    ? kanjiDetail.relatedWords?.length
      ? kanjiDetail.relatedWords
      : kanjiDetail.exampleWords ?? []
    : [];
  const kanjiGradeLabel = formatKanjiGrade(kanjiDetail?.grade);

  return (
    <div className="min-h-screen overflow-x-clip bg-[#FCF9F0] text-[#1E293B]">
      <AppNavbar />

      <main className="mx-auto w-full max-w-6xl min-w-0 px-4 py-6 sm:px-6 sm:py-8">
        {/* Header & Search Panel */}
        <section className="kf-card kf-shadow mb-6 min-w-0 bg-[#FBF2D5] p-4 sm:p-6">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E293B] bg-[#FACC15] px-3 py-0.5 text-xs font-extrabold">
                <BookMarked className="h-3.5 w-3.5 shrink-0" />
                Từ điển Mở JMdict · KANJIDIC2 · KanjiVG
              </span>
              <h1 className="mt-2.5 break-words text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl">
                Tra cứu Từ vựng &amp; Thứ tự nét Kanji
              </h1>
              <p className="mt-1 break-words text-sm text-[#57534E]">
                Hỗ trợ tìm kiếm theo Kanji, Hiragana/Katakana, Romaji (VD: <code>taberu</code>), âm Hán Việt hoặc nghĩa Việt/Anh.
              </p>
            </div>

            {/* Live Coverage Stats Pills */}
            <div className="flex min-w-0 flex-wrap items-center gap-2 lg:justify-end">
              {stats ? (
                <>
                  <span className="inline-flex items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-white px-3 py-1 text-xs font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B]">
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#92400E]" />
                    <span className="tabular-nums">{formatNumberVi(stats.dictCount)}</span>
                    <span>Từ vựng</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-white px-3 py-1 text-xs font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B]">
                    <Languages className="h-3.5 w-3.5 shrink-0 text-[#DC2626]" />
                    <span className="tabular-nums">{formatNumberVi(stats.kanjiCount)}</span>
                    <span>Chữ Kanji</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-[#FEF9E7] px-3 py-1 text-xs font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B]">
                    <PenTool className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
                    <span className="tabular-nums">
                      {formatNumberVi(stats.withStrokePathsCount)}
                    </span>
                    <span>Thứ tự nét KanjiVG</span>
                  </span>
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E293B]/30 bg-white/80 px-3 py-1 text-xs font-bold text-[#57534E]">
                    <Database className="h-3.5 w-3.5 shrink-0" />
                    Từ điển mở JMdict · KANJIDIC2 · KanjiVG
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* IME-Safe Search Bar */}
          <div className="mt-5 flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4.5 w-4.5 -translate-y-1/2 text-[#57534E]" />
              <input
                type="search"
                value={inputQuery}
                onChange={(e) => setInputQuery(e.target.value)}
                onKeyDown={guardEnter(() => setDebouncedQuery(inputQuery.trim()))}
                {...imeProps}
                placeholder="Nhập Kanji (柱, 導入), Kana (たべる), Romaji (taberu), Hán Việt hoặc nghĩa..."
                className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white py-2.5 pr-4 pl-11 text-base font-semibold text-[#1E293B] shadow-[3px_3px_0_#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:py-3 sm:text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
              {LEVEL_FILTERS.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLevel(lvl)}
                  className={`min-h-[40px] rounded-xl border-[1.5px] border-[#1E293B] px-3 py-2 text-xs font-extrabold transition sm:min-h-0 sm:py-2.5 ${
                    level === lvl
                      ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15]'
                      : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7]'
                  }`}
                >
                  {lvl === 'ALL' ? 'Tất cả' : lvl}
                </button>
              ))}
            </div>
          </div>

          {/* Quick suggestions + Compact SRS Deck Picker */}
          <div className="mt-3.5 flex min-w-0 flex-col justify-between gap-3 border-t border-[#E7E0CC] pt-3.5 lg:flex-row lg:items-center">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs sm:gap-2">
              <span className="font-bold text-[#57534E]">Gợi ý tra nhanh:</span>
              {QUICK_SUGGESTIONS.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => jumpToWord(term)}
                  className="min-h-[34px] rounded-lg border border-[#1E293B]/40 bg-white px-2.5 py-1 font-bold text-[#1E293B] transition hover:bg-[#FACC15] sm:min-h-0"
                >
                  {term}
                </button>
              ))}
            </div>

            <div className="flex w-full min-w-0 flex-col gap-2 rounded-xl border-[1.25px] border-[#1E293B] bg-white px-3 py-2 shadow-[2px_2px_0_#1E293B] sm:w-auto sm:flex-row sm:items-center sm:py-1.5">
              <label
                htmlFor="dictTargetDeck"
                className="inline-flex shrink-0 items-center gap-1.5 text-xs font-extrabold text-[#1E293B]"
              >
                <Layers className="h-3.5 w-3.5 shrink-0 text-[#92400E]" />
                <span>Lưu vào bộ thẻ:</span>
              </label>
              {isAuthenticated ? (
                <select
                  id="dictTargetDeck"
                  value={activeTargetDeck ? selectedDeckId : ''}
                  onChange={(e) => setSelectedDeckId(e.target.value)}
                  aria-label="Chọn bộ thẻ SRS để lưu từ vựng và Kanji"
                  className="min-h-[40px] w-full min-w-0 rounded-lg border border-[#1E293B]/35 bg-[#FCF9F0] px-2.5 py-1 text-base font-extrabold text-[#1E293B] outline-none focus:border-[#1E293B] focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:w-auto sm:max-w-[230px] sm:text-xs"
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
                  className="text-xs font-bold text-[#92400E] underline hover:text-[#1E293B]"
                >
                  Đăng nhập để chọn bộ thẻ
                </Link>
              )}
            </div>
          </div>
        </section>

        {/* Notice banner */}
        {notice && (
          <div className="mb-5 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] px-4 py-2.5 text-sm font-bold text-[#065F46]">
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
              <div className="kf-card kf-shadow min-w-0 bg-[#FFFDF7] p-3.5 sm:p-4">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-[#57534E] uppercase">
                    <Languages className="h-3.5 w-3.5 shrink-0 text-[#DC2626]" />
                    Chữ Hán phù hợp ({matchingKanji.length})
                  </h2>
                  <span className="text-[11px] font-semibold text-[#57534E]">
                    Bấm để xem thứ tự nét
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {matchingKanji.map((k) => {
                    const isSelected = selectedKanji === k.character;
                    const shortMeaning = k.meaningVi?.trim() || k.meaningEn?.trim() || '';
                    const isEnOnly = !k.meaningVi?.trim() && Boolean(k.meaningEn?.trim());

                    return (
                      <button
                        key={k.character}
                        type="button"
                        onClick={() => selectKanjiCharacter(k.character)}
                        className={`flex min-w-0 w-full items-center gap-3 rounded-xl border-[1.5px] border-[#1E293B] p-2.5 text-left transition ${
                          isSelected
                            ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15]'
                            : 'bg-white text-[#1E293B] hover:-translate-y-0.5 hover:bg-[#FEF9E7]'
                        }`}
                      >
                        <div
                          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-[1.25px] text-2xl font-extrabold ${
                            isSelected
                              ? 'border-[#FACC15] bg-[#0F172A] text-[#FACC15]'
                              : 'border-[#1E293B] bg-[#FCF9F0] text-[#1E293B]'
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
                                  isSelected ? 'text-[#FACC15]' : 'text-[#DC2626]'
                                }`}
                              >
                                {k.hanViet}
                              </span>
                            )}
                            <span
                              className={`text-[11px] font-bold ${
                                isSelected ? 'text-white/75' : 'text-[#57534E]'
                              }`}
                            >
                              {k.strokeCount} nét
                            </span>
                            {k.jlptLevel && (
                              <JlptBadge level={k.jlptLevel} className="px-1.5 py-0 text-[10px]" />
                            )}
                          </div>

                          {shortMeaning && (
                            <p
                              className={`mt-0.5 truncate text-xs font-semibold ${
                                isSelected ? 'text-white/90' : 'text-[#57534E]'
                              }`}
                            >
                              {isEnOnly && (
                                <span
                                  className={`mr-1 rounded border px-1 text-[9px] font-extrabold uppercase ${
                                    isSelected
                                      ? 'border-white/30 bg-white/10 text-white'
                                      : 'border-[#E7E0CC] bg-[#FCF9F0] text-[#57534E]'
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
                  })}
                </div>
              </div>
            )}

            {/* Vocabulary Results Section */}
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold tracking-wider text-[#57534E] uppercase">
                  Từ vựng ({results.length})
                </h2>
                {debouncedQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setInputQuery('');
                      setDebouncedQuery('');
                    }}
                    className="text-xs font-bold text-[#57534E] underline hover:text-[#1E293B]"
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
                      className="h-28 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white"
                    />
                  ))}
                </div>
              ) : results.length === 0 ? (
                <div className="kf-card p-8 text-center">
                  <p className="text-base font-extrabold text-[#1E293B]">
                    Không tìm thấy mục từ phù hợp
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">
                    Thử nhập bằng Romaji (VD: <code>taberu</code>), Hiragana, Kanji đơn lẻ (VD:{' '}
                    <code>柱</code>) hoặc bỏ bộ lọc JLPT.
                  </p>
                </div>
              ) : (
                results.map((entry) => {
                  const kanjiChars = extractKanjiChars(entry.lemma);
                  const key = `dict-${entry.id}`;
                  const savedState = savedIds[key];
                  const meaningsVi = Array.isArray(entry.meaningsVi)
                    ? entry.meaningsVi.filter(Boolean)
                    : [];
                  const meaningsEn = Array.isArray(entry.meaningsEn)
                    ? entry.meaningsEn.filter(Boolean)
                    : [];

                  return (
                    <article
                      key={entry.id}
                      className="kf-card kf-shadow min-w-0 p-4 transition hover:-translate-y-0.5 sm:p-5"
                    >
                      <div className="flex min-w-0 flex-col justify-between gap-3 sm:flex-row sm:items-start">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="jp-furigana break-words text-xl font-extrabold text-[#1E293B] sm:text-2xl">
                              <ruby>
                                {entry.lemma}
                                {entry.reading && entry.reading !== entry.lemma && (
                                  <rt>{entry.reading}</rt>
                                )}
                              </ruby>
                            </span>
                            <button
                              type="button"
                              onClick={() => speakJapanese(entry.reading || entry.lemma)}
                              title={`Nghe phát âm ${entry.lemma}`}
                              aria-label={`Nghe phát âm ${entry.lemma}`}
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#1E293B]/35 bg-[#FCF9F0] text-[#1E293B] transition hover:border-[#1E293B] hover:bg-[#FACC15] sm:h-7 sm:w-7"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                            </button>
                            {entry.romaji && (
                              <span className="break-words text-xs font-bold text-[#57534E]">
                                {entry.romaji}
                              </span>
                            )}
                            <JlptBadge level={entry.jlptLevel} />
                          </div>

                          {entry.partOfSpeech?.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {entry.partOfSpeech.slice(0, 5).map((pos) => (
                                <span
                                  key={pos}
                                  className="rounded-md border border-[#E7E0CC] bg-[#FCF9F0] px-2 py-0.5 text-[11px] font-bold text-[#57534E]"
                                >
                                  {pos}
                                </span>
                              ))}
                            </div>
                          )}

                          {/* Meanings: Vietnamese prominent + JMdict English below or clean EN fallback */}
                          {meaningsVi.length > 0 ? (
                            <>
                              <p className="mt-2.5 break-words text-sm font-extrabold leading-snug text-[#1E293B]">
                                {meaningsVi.join(' · ')}
                              </p>
                              {meaningsEn.length > 0 && (
                                <p className="mt-1 flex flex-wrap items-baseline gap-1.5 break-words text-xs text-[#57534E]">
                                  <span className="rounded border border-[#E7E0CC] bg-[#FCF9F0] px-1.5 py-0 text-[10px] font-extrabold tracking-wide text-[#57534E] uppercase">
                                    EN
                                  </span>
                                  <span className="break-words">{meaningsEn.slice(0, 4).join('; ')}</span>
                                </p>
                              )}
                            </>
                          ) : meaningsEn.length > 0 ? (
                            <div className="mt-2.5 flex flex-wrap items-baseline gap-1.5">
                              <span className="shrink-0 rounded border border-[#1E293B]/30 bg-[#FEF6D8] px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide text-[#92400E] uppercase">
                                JMdict EN
                              </span>
                              <p className="break-words text-sm font-bold leading-snug text-[#1E293B]">
                                {meaningsEn.slice(0, 5).join('; ')}
                              </p>
                            </div>
                          ) : (
                            <p className="mt-2.5 text-sm font-semibold text-[#57534E]">—</p>
                          )}

                          {kanjiChars.length > 0 && (
                            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-bold text-[#57534E]">
                                Phân tích Kanji:
                              </span>
                              {kanjiChars.map((ch) => (
                                <button
                                  key={ch}
                                  type="button"
                                  onClick={() => selectKanjiCharacter(ch)}
                                  className={`inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border-[1.25px] border-[#1E293B] px-2.5 py-0.5 text-sm font-extrabold transition sm:min-h-0 sm:min-w-0 ${
                                    selectedKanji === ch
                                      ? 'bg-[#1E293B] text-[#FACC15]'
                                      : 'bg-[#FEF6D8] text-[#1E293B] hover:bg-[#FACC15]'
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
                          onClick={() => handleSaveDictEntry(entry)}
                          disabled={addSrsMutation.isPending}
                          className={`inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 self-start rounded-xl border-[1.5px] border-[#1E293B] px-3.5 py-2 text-xs font-extrabold transition sm:min-h-[38px] sm:w-auto ${
                            savedState
                              ? 'bg-[#D1FAE5] text-[#065F46]'
                              : 'bg-[#FACC15] text-[#1E293B] shadow-[2px_2px_0_#1E293B] hover:bg-[#FDE047]'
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
                })
              )}
            </div>
          </section>

          {/* Right Column: Rich Kanji Detail & Stroke Order Animator Panel */}
          <aside ref={kanjiPanelRef} className="min-w-0 lg:sticky lg:top-22 lg:self-start">
            <div className="kf-card kf-shadow min-w-0 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 border-b border-[#EFE8D5] pb-3">
                <h2 className="flex min-w-0 items-center gap-2 text-base font-extrabold text-[#1E293B]">
                  <Languages className="h-4.5 w-4.5 shrink-0 text-[#92400E]" />
                  <span className="truncate">Chi tiết Hán tự &amp; Thứ tự nét</span>
                </h2>
                {selectedKanji && (
                  <button
                    type="button"
                    onClick={() => setSelectedKanji(null)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg p-1 text-[#57534E] hover:bg-[#FCF9F0] hover:text-[#1E293B]"
                    aria-label="Đóng bảng Kanji"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {!selectedKanji ? (
                <div className="py-7 text-center">
                  <div
                    className="mx-auto flex h-20 w-20 items-center justify-center rounded-2xl border-[1.5px] border-dashed border-[#1E293B]/40 bg-[#FCF9F0] text-4xl font-extrabold text-[#A8A29E]"
                    style={{ fontFamily: 'var(--font-noto-jp), "Noto Sans JP", sans-serif' }}
                  >
                    漢
                  </div>
                  <p className="mt-3.5 text-sm font-extrabold text-[#1E293B]">
                    Bấm vào bất kỳ chữ Kanji nào để xem nét vẽ
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">
                    Hỗ trợ mô phỏng thứ tự nét KanjiVG, âm Hán Việt Unihan, On/Kun, bộ thủ và từ ghép liên quan.
                  </p>

                  <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                    {SAMPLE_KANJI.map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => selectKanjiCharacter(ch)}
                        className="min-h-[40px] min-w-[40px] rounded-xl border-[1.25px] border-[#1E293B] bg-[#FEF6D8] px-3 py-1.5 text-base font-extrabold text-[#1E293B] transition hover:-translate-y-0.5 hover:bg-[#FACC15]"
                      >
                        {ch}
                      </button>
                    ))}
                  </div>
                </div>
              ) : kanjiQuery.isLoading ? (
                <div className="mt-5 flex flex-col items-center gap-4">
                  <div className="aspect-square w-full max-w-[192px] animate-pulse rounded-2xl border border-[#1E293B]/20 bg-[#FCF9F0]" />
                  <div className="h-24 w-full animate-pulse rounded-xl bg-[#FCF9F0]" />
                </div>
              ) : kanjiQuery.error || !kanjiDetail ? (
                <div className="py-6 text-center text-sm font-semibold text-[#57534E]">
                  Chưa có dữ liệu chi tiết cho Kanji{' '}
                  <strong className="text-[#1E293B]">{selectedKanji}</strong> trong cơ sở dữ liệu.
                </div>
              ) : (
                <div className="mt-4 min-w-0 space-y-4">
                  {/* Interactive Kanji Stroke Order Animator */}
                  <div className="flex w-full min-w-0 flex-col items-center">
                    <KanjiStrokeAnimator
                      character={kanjiDetail.character}
                      strokePaths={kanjiDetail.strokePaths ?? []}
                      size={204}
                    />
                  </div>

                  {/* Prominent Han-Viet + Metadata Badges */}
                  <div className="rounded-xl border border-[#E7E0CC] bg-[#FEF9E7]/80 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {kanjiDetail.hanViet && (
                          <span className="inline-flex items-center rounded-lg border-[1.25px] border-[#1E293B] bg-[#FACC15] px-2.5 py-0.5 text-sm font-extrabold tracking-wide text-[#1E293B] uppercase shadow-[1.5px_1.5px_0_#1E293B]">
                            {kanjiDetail.hanViet}
                          </span>
                        )}
                        <JlptBadge level={kanjiDetail.jlptLevel} />
                        {kanjiGradeLabel && (
                          <span className="rounded-full border border-[#1E293B]/30 bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#57534E]">
                            {kanjiGradeLabel}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full border border-[#1E293B]/30 bg-white px-2 py-0.5 text-[11px] font-extrabold text-[#1E293B]">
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
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#1E293B]/35 bg-white text-[#1E293B] transition hover:bg-[#FACC15]"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Vietnamese & English Meanings */}
                    <div className="mt-2.5 space-y-1">
                      {kanjiDetail.meaningVi?.trim() && (
                        <p className="text-sm font-extrabold leading-snug text-[#1E293B]">
                          {kanjiDetail.meaningVi}
                        </p>
                      )}
                      {kanjiDetail.meaningEn?.trim() && (
                        <p className="flex flex-wrap items-baseline gap-1.5 text-xs font-semibold text-[#57534E]">
                          <span className="rounded border border-[#E7E0CC] bg-white px-1.5 py-0 text-[9px] font-extrabold tracking-wide text-[#92400E] uppercase">
                            EN
                          </span>
                          <span className={!kanjiDetail.meaningVi?.trim() ? 'font-bold text-[#1E293B]' : ''}>
                            {kanjiDetail.meaningEn}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Readings & Radicals Chips */}
                  <div className="space-y-2.5 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-3.5 text-xs">
                    <div>
                      <div className="mb-1 font-extrabold text-[#57534E]">Âm On (音読み)</div>
                      {kanjiDetail.onyomi?.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {kanjiDetail.onyomi.map((on) => (
                            <button
                              key={on}
                              type="button"
                              onClick={() => speakJapanese(on)}
                              title={`Nghe âm On ${on}`}
                              className="rounded-md border border-[#1E293B]/25 bg-white px-2 py-0.5 text-xs font-bold text-[#1E293B] transition hover:border-[#1E293B] hover:bg-[#FEF6D8]"
                            >
                              {on}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="font-bold text-[#A8A29E]">—</span>
                      )}
                    </div>

                    <div>
                      <div className="mb-1 font-extrabold text-[#57534E]">Âm Kun (訓読み)</div>
                      {kanjiDetail.kunyomi?.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {kanjiDetail.kunyomi.map((kun) => (
                            <button
                              key={kun}
                              type="button"
                              onClick={() => speakJapanese(kun.replace(/\./g, ''))}
                              title={`Nghe âm Kun ${kun}`}
                              className="rounded-md border border-[#1E293B]/25 bg-white px-2 py-0.5 text-xs font-bold text-[#92400E] transition hover:border-[#1E293B] hover:bg-[#FEF6D8]"
                            >
                              {kun}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="font-bold text-[#A8A29E]">—</span>
                      )}
                    </div>

                    <div>
                      <div className="mb-1 font-extrabold text-[#57534E]">Bộ thủ</div>
                      {kanjiRadicals.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {kanjiRadicals.map((rad) => (
                            <span
                              key={rad}
                              className="rounded-md border border-[#E7E0CC] bg-[#FBF2D5] px-2 py-0.5 text-xs font-extrabold text-[#1E293B]"
                            >
                              {rad}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="font-bold text-[#A8A29E]">—</span>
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
                        ? 'bg-[#D1FAE5] text-[#065F46]'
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
                    <div className="border-t border-[#EFE8D5] pt-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold tracking-wider text-[#57534E] uppercase">
                        <span>Từ ghép liên quan</span>
                        <span className="text-[10px] font-semibold normal-case text-[#A8A29E]">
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
                              className="group flex min-h-[44px] w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] px-3 py-2 text-left text-xs transition hover:border-[#1E293B] hover:bg-[#FEF9E7]"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-baseline gap-1.5">
                                  <span className="font-extrabold text-[#1E293B] group-hover:underline">
                                    {w.lemma}
                                  </span>
                                  {w.reading && w.reading !== w.lemma && (
                                    <span className="text-[11px] font-semibold text-[#92400E]">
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
                                  <p className="mt-0.5 truncate text-[11px] text-[#57534E]">
                                    {!viFirst && enFirst && (
                                      <span className="mr-1 rounded border border-[#E7E0CC] bg-white px-1 text-[9px] font-extrabold text-[#57534E]">
                                        EN
                                      </span>
                                    )}
                                    {gloss}
                                  </p>
                                )}
                              </div>
                              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#A8A29E] transition group-hover:text-[#1E293B]" />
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
        <footer className="mt-10 rounded-2xl border border-[#E7E0CC] bg-[#FBF2D5]/55 px-5 py-3.5 text-center text-xs font-medium text-[#57534E]">
          Dữ liệu từ điển mở: EDRDG JMdict &amp; KANJIDIC2 (CC BY-SA 4.0) · KanjiVG (CC BY-SA 3.0) · Unicode Unihan · KotoFlow JLPT.
        </footer>
      </main>
    </div>
  );
}

export default function DictionaryPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#FCF9F0] text-sm font-bold text-[#57534E]">
          Đang tải từ điển mở JMdict &amp; KanjiVG...
        </div>
      }
    >
      <DictionaryPageContent />
    </Suspense>
  );
}
