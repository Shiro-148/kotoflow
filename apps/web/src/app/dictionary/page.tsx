'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookMarked, Check, Languages, Plus, Search, Sparkles, X } from 'lucide-react';
import { AppNavbar } from '@/components/app-navbar';
import { useAuth } from '@/components/auth-provider';
import { extractKanjiChars, JlptBadge } from '@/components/ui-helpers';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { ApiError, dictionaryApi, srsApi } from '@/lib/api';
import type { DictEntryDto } from '@/lib/types';

const LEVEL_FILTERS = ['ALL', 'N5', 'N4', 'N3', 'N2'] as const;

export default function DictionaryPage() {
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const { imeProps, guardEnter } = useImeGuard();

  const [inputQuery, setInputQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [level, setLevel] = useState<(typeof LEVEL_FILTERS)[number]>('ALL');
  const [selectedKanji, setSelectedKanji] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Record<string, 'added' | 'exists'>>({});
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(inputQuery.trim());
    }, 260);
    return () => clearTimeout(timer);
  }, [inputQuery]);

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
    queryKey: ['kanji', selectedKanji],
    queryFn: () => dictionaryApi.getKanji(selectedKanji as string),
    enabled: Boolean(selectedKanji),
  });

  const addSrsMutation = useMutation({
    mutationFn: async (entry: {
      key: string;
      sourceType: 'vocab' | 'kanji';
      sourceRefId: string;
      frontText: string;
      reading?: string;
      meaningVi: string;
    }) => {
      try {
        await srsApi.createCard({
          sourceType: entry.sourceType,
          sourceRefId: entry.sourceRefId,
          frontText: entry.frontText,
          reading: entry.reading,
          meaningVi: entry.meaningVi,
        });
        return { key: entry.key, status: 'added' as const, label: entry.frontText };
      } catch (err) {
        if (err instanceof ApiError && (err.code === 'SRS_002' || err.status === 409)) {
          return { key: entry.key, status: 'exists' as const, label: entry.frontText };
        }
        throw err;
      }
    },
    onSuccess: (res) => {
      setSavedIds((prev) => ({ ...prev, [res.key]: res.status }));
      setNotice(
        res.status === 'added'
          ? `Đã lưu "${res.label}" vào bộ thẻ FSRS-5!`
          : `"${res.label}" đã tồn tại trong bộ thẻ SRS của bạn.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setNotice(err instanceof ApiError ? err.message : 'Vui lòng đăng nhập để lưu thẻ SRS.');
    },
  });

  function handleSaveDictEntry(entry: DictEntryDto) {
    if (!isAuthenticated) {
      setNotice('Bạn cần đăng nhập để lưu từ vựng vào bộ thẻ FSRS-5.');
      return;
    }
    const meaningVi = Array.isArray(entry.meaningsVi)
      ? entry.meaningsVi.join('; ')
      : String(entry.meaningsVi || '');
    addSrsMutation.mutate({
      key: `dict-${entry.id}`,
      sourceType: 'vocab',
      sourceRefId: entry.id,
      frontText: entry.lemma,
      reading: entry.reading,
      meaningVi: meaningVi || entry.romaji,
    });
  }

  const results = searchQuery.data ?? [];

  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B]">
      <AppNavbar />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {/* Header & Search Panel */}
        <section className="kf-card kf-shadow mb-6 bg-[#FBF2D5] p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E293B] bg-[#FACC15] px-3 py-0.5 text-xs font-extrabold">
                <BookMarked className="h-3.5 w-3.5" />
                Từ điển JMdict & Phân tích Kanji
              </span>
              <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl">
                Tra cứu Từ vựng & Kanji tức thì
              </h1>
              <p className="mt-1 text-sm text-[#57534E]">
                Hỗ trợ tìm kiếm theo Kanji, Hiragana/Katakana, Romaji (VD: <code>taberu</code>) hoặc nghĩa tiếng Việt.
              </p>
            </div>
          </div>

          {/* IME-Safe Search Bar */}
          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-[#57534E]" />
              <input
                type="search"
                value={inputQuery}
                onChange={(e) => setInputQuery(e.target.value)}
                onKeyDown={guardEnter(() => setDebouncedQuery(inputQuery.trim()))}
                {...imeProps}
                placeholder="Nhập Kanji (導入), Kana (たべる), Romaji (taberu) hoặc nghĩa Việt..."
                className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white py-3 pl-11 pr-4 text-sm font-semibold text-[#1E293B] shadow-[3px_3px_0_#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {LEVEL_FILTERS.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLevel(lvl)}
                  className={`rounded-xl border-[1.5px] border-[#1E293B] px-3.5 py-2.5 text-xs font-extrabold transition ${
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

          {/* Quick suggestions */}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-[#57534E]">Gợi ý tra nhanh:</span>
            {['taberu', '導入', '図書館', '勉強', '敬語'].map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => {
                  setInputQuery(term);
                  setDebouncedQuery(term);
                }}
                className="rounded-lg border border-[#1E293B]/40 bg-white px-2.5 py-1 font-bold text-[#1E293B] hover:bg-[#FACC15]"
              >
                {term}
              </button>
            ))}
          </div>
        </section>

        {/* Notice banner */}
        {notice && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] px-4 py-2.5 text-sm font-bold text-[#065F46]">
            <span className="flex items-center gap-2">
              <Sparkles className="h-4 w-4" />
              {notice}
            </span>
            <div className="flex items-center gap-3">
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

        {/* Main 2-column layout: Results + Kanji Breakdown Drawer/Panel */}
        <div className="grid gap-6 lg:grid-cols-[1.45fr_1fr]">
          {/* Results Column */}
          <section className="space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#57534E]">
                Kết quả tra cứu ({results.length})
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
                  Thử nhập bằng Romaji (VD: <code>taberu</code>), Hiragana hoặc bỏ bộ lọc JLPT.
                </p>
              </div>
            ) : (
              results.map((entry) => {
                const kanjiChars = extractKanjiChars(entry.lemma);
                const key = `dict-${entry.id}`;
                const savedState = savedIds[key];
                const meaningsVi = Array.isArray(entry.meaningsVi) ? entry.meaningsVi : [];
                const meaningsEn = Array.isArray(entry.meaningsEn) ? entry.meaningsEn : [];

                return (
                  <article
                    key={entry.id}
                    className="kf-card kf-shadow p-5 transition hover:-translate-y-0.5"
                  >
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                      <div>
                        <div className="flex flex-wrap items-baseline gap-2.5">
                          <span className="jp-furigana text-2xl font-extrabold text-[#1E293B]">
                            <ruby>
                              {entry.lemma}
                              {entry.reading && entry.reading !== entry.lemma && (
                                <rt>{entry.reading}</rt>
                              )}
                            </ruby>
                          </span>
                          <span className="text-xs font-bold text-[#57534E]">{entry.romaji}</span>
                          <JlptBadge level={entry.jlptLevel} />
                        </div>

                        {entry.partOfSpeech?.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {entry.partOfSpeech.map((pos) => (
                              <span
                                key={pos}
                                className="rounded-md border border-[#E7E0CC] bg-[#FCF9F0] px-2 py-0.5 text-[11px] font-bold text-[#57534E]"
                              >
                                {pos}
                              </span>
                            ))}
                          </div>
                        )}

                        <p className="mt-2.5 text-sm font-extrabold text-[#1E293B]">
                          {meaningsVi.join(' · ') || '—'}
                        </p>
                        {meaningsEn.length > 0 && (
                          <p className="mt-0.5 text-xs text-[#57534E]">{meaningsEn.join(', ')}</p>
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
                                onClick={() => setSelectedKanji(ch)}
                                className={`rounded-lg border-[1.25px] border-[#1E293B] px-2.5 py-0.5 text-sm font-extrabold transition ${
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
                        className={`shrink-0 inline-flex items-center gap-1.5 self-start rounded-xl border-[1.5px] border-[#1E293B] px-3.5 py-2 text-xs font-extrabold transition ${
                          savedState
                            ? 'bg-[#D1FAE5] text-[#065F46]'
                            : 'bg-[#FACC15] text-[#1E293B] shadow-[2px_2px_0_#1E293B] hover:bg-[#FDE047]'
                        }`}
                      >
                        {savedState ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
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
          </section>

          {/* Kanji Breakdown Panel */}
          <aside className="lg:sticky lg:top-22 lg:self-start">
            <div className="kf-card kf-shadow p-5">
              <div className="flex items-center justify-between border-b border-[#EFE8D5] pb-3">
                <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B]">
                  <Languages className="h-4.5 w-4.5 text-[#92400E]" />
                  Chi tiết Hán tự (Kanji)
                </h2>
                {selectedKanji && (
                  <button
                    type="button"
                    onClick={() => setSelectedKanji(null)}
                    className="rounded-lg p-1 text-[#57534E] hover:bg-[#FCF9F0] hover:text-[#1E293B]"
                    aria-label="Đóng bảng Kanji"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {!selectedKanji ? (
                <div className="py-8 text-center">
                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border-[1.5px] border-dashed border-[#1E293B]/40 bg-[#FCF9F0] text-3xl font-extrabold text-[#A8A29E]">
                    漢
                  </div>
                  <p className="mt-3 text-sm font-bold text-[#1E293B]">
                    Bấm vào bất kỳ chữ Kanji nào ở kết quả bên trái
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">
                    Xem âm Hán Việt, On/Kun, số nét, bộ thủ và các từ ghép liên quan.
                  </p>
                </div>
              ) : kanjiQuery.isLoading ? (
                <div className="mt-4 h-48 animate-pulse rounded-xl bg-[#FCF9F0]" />
              ) : kanjiQuery.error || !kanjiQuery.data ? (
                <div className="py-6 text-center text-sm font-semibold text-[#57534E]">
                  Chưa có dữ liệu chi tiết cho Kanji <strong className="text-[#1E293B]">{selectedKanji}</strong> trong cơ sở dữ liệu mẫu.
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  <div className="flex items-center gap-4">
                    <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FEF9E7] shadow-[3px_3px_0_#1E293B]">
                      <span className="text-5xl font-extrabold text-[#1E293B]">
                        {kanjiQuery.data.character}
                      </span>
                      <span className="absolute -bottom-2.5 right-1 rounded-full border border-[#1E293B] bg-[#FACC15] px-2 py-0.5 text-[10px] font-extrabold">
                        {kanjiQuery.data.strokeCount} nét
                      </span>
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        {kanjiQuery.data.hanViet && (
                          <span className="text-lg font-extrabold uppercase text-[#DC2626]">
                            {kanjiQuery.data.hanViet}
                          </span>
                        )}
                        <JlptBadge level={kanjiQuery.data.jlptLevel} />
                      </div>
                      <p className="mt-1 text-sm font-bold text-[#1E293B]">
                        {kanjiQuery.data.meaningVi}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-3.5 text-xs">
                    <div>
                      <span className="font-extrabold text-[#57534E]">Âm On (音読み): </span>
                      <span className="font-bold text-[#1E293B]">
                        {kanjiQuery.data.onyomi?.join('、') || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="font-extrabold text-[#57534E]">Âm Kun (訓読み): </span>
                      <span className="font-bold text-[#1E293B]">
                        {kanjiQuery.data.kunyomi?.join('、') || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="font-extrabold text-[#57534E]">Bộ thủ: </span>
                      <span className="font-bold text-[#1E293B]">
                        {kanjiQuery.data.radicals?.join(', ') || '—'}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (!isAuthenticated) {
                        setNotice('Vui lòng đăng nhập để lưu Kanji vào bộ thẻ FSRS-5.');
                        return;
                      }
                      const k = kanjiQuery.data;
                      addSrsMutation.mutate({
                        key: `kanji-${k.character}`,
                        sourceType: 'kanji',
                        sourceRefId: k.character,
                        frontText: k.character,
                        reading: [
                          k.onyomi?.length ? `On: ${k.onyomi.join(', ')}` : '',
                          k.kunyomi?.length ? `Kun: ${k.kunyomi.join(', ')}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · '),
                        meaningVi: `${k.hanViet ? `[${k.hanViet}] ` : ''}${k.meaningVi}`,
                      });
                    }}
                    className="kf-btn-ink flex w-full items-center justify-center gap-1.5 py-2.5 text-xs font-extrabold"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Lưu Kanji &quot;{kanjiQuery.data.character}&quot; vào SRS
                  </button>

                  {(kanjiQuery.data.exampleWords ?? []).length > 0 && (
                    <div className="border-t border-[#EFE8D5] pt-3">
                      <div className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[#57534E]">
                        Từ ghép liên quan
                      </div>
                      <div className="space-y-2">
                        {(kanjiQuery.data.exampleWords ?? [])
                          .slice(0, 5)
                          .map((w) => (
                            <div
                              key={w.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-3 py-2 text-xs"
                            >
                              <div>
                                <span className="font-extrabold text-[#1E293B]">{w.lemma}</span>{' '}
                                <span className="text-[#92400E]">({w.reading})</span>
                              </div>
                              <span className="truncate text-[#57534E]">
                                {Array.isArray(w.meaningsVi) ? w.meaningsVi[0] : ''}
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
