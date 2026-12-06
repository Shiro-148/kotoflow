'use client';

import Link from 'next/link';
import { memo, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Check,
  Languages,
  Loader2,
  Plus,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { useAuth } from './auth-provider';
import { extractKanjiChars, JlptBadge } from './ui-helpers';
import { ApiError, dictionaryApi, srsApi } from '@/lib/api';
import type {
  AnalyzedToken,
  FuriganaMode,
  JlptLevel,
  KanjiEntryDto,
  ReadingTokenDto,
  RubySegment,
} from '@/lib/types';

const JLPT_RANK: Record<string, number> = {
  N5: 1,
  N4: 2,
  N3: 3,
  N2: 4,
  N1: 5,
};

const PUNCTUATION_RE = /^[\s、。！？「」『』（）()［］\[\]・…—―,.\-!?:：；;'"“”‘’]+$/;
const KANJI_CHAR_RE = /[\u4E00-\u9FAF\u3400-\u4DBF]/;

export function isClickableToken(token: AnalyzedToken): boolean {
  if (!token?.surface) return false;
  const pos = (token.pos || '').toLowerCase();
  if (
    pos === 'punctuation' ||
    pos === 'symbol' ||
    pos === 'whitespace' ||
    pos === 'space' ||
    pos === '補助記号' ||
    pos === '空白'
  ) {
    return false;
  }
  return !PUNCTUATION_RE.test(token.surface);
}

export function shouldShowFurigana(
  token: AnalyzedToken,
  mode: FuriganaMode,
  userLevel: JlptLevel | string = 'N5',
): boolean {
  if (mode === 'off') return false;
  if (mode === 'all') return true;
  // above_level: hide when token's jlpt_level <= user's currentLevel; show for higher or unknown
  const tokenRank = token.jlpt_level ? JLPT_RANK[token.jlpt_level] : undefined;
  if (!tokenRank) return true;
  const userRank = JLPT_RANK[userLevel] ?? 1;
  return tokenRank > userRank;
}

function getSegments(token: AnalyzedToken): RubySegment[] {
  if (Array.isArray(token.ruby_segments) && token.ruby_segments.length > 0) {
    return token.ruby_segments;
  }
  const hasKanji = KANJI_CHAR_RE.test(token.surface);
  return [
    {
      text: token.surface,
      furigana: hasKanji && token.reading && token.reading !== token.surface ? token.reading : null,
    },
  ];
}

function areRubySegmentsEqual(
  a?: RubySegment[] | null,
  b?: RubySegment[] | null,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].text !== b[i].text || a[i].furigana !== b[i].furigana) {
      return false;
    }
  }
  return true;
}

export interface FuriganaTokenProps {
  token: ReadingTokenDto;
  furiganaMode: FuriganaMode;
  userLevel?: JlptLevel | string;
  isSelected?: boolean;
  onSelect?: (token: ReadingTokenDto) => void;
}

function areFuriganaTokenPropsEqual(
  prev: FuriganaTokenProps,
  next: FuriganaTokenProps,
): boolean {
  if (prev.furiganaMode !== next.furiganaMode) return false;
  if ((prev.userLevel ?? 'N5') !== (next.userLevel ?? 'N5')) return false;
  if (Boolean(prev.isSelected) !== Boolean(next.isSelected)) return false;
  if (prev.onSelect !== next.onSelect) return false;
  if (prev.token === next.token) return true;
  return (
    prev.token.surface === next.token.surface &&
    prev.token.lemma === next.token.lemma &&
    prev.token.reading === next.token.reading &&
    prev.token.pos === next.token.pos &&
    prev.token.jlpt_level === next.token.jlpt_level &&
    prev.token.dict_entry_id === next.token.dict_entry_id &&
    areRubySegmentsEqual(prev.token.ruby_segments, next.token.ruby_segments)
  );
}

function FuriganaTokenInner({
  token,
  furiganaMode,
  userLevel = 'N5',
  isSelected = false,
  onSelect,
}: FuriganaTokenProps) {
  const clickable = isClickableToken(token) && Boolean(onSelect);
  const showRt = shouldShowFurigana(token, furiganaMode, userLevel);
  const segments = getSegments(token);

  const renderedSegments = segments.map((seg, idx) => {
    if (showRt && seg.furigana) {
      return (
        <ruby key={idx}>
          {seg.text}
          <rt>{seg.furigana}</rt>
        </ruby>
      );
    }
    return <span key={idx}>{seg.text}</span>;
  });

  if (!clickable) {
    return <span className="inline">{renderedSegments}</span>;
  }

  return (
    <span
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation();
        onSelect?.(token);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          onSelect?.(token);
        }
      }}
      title={token.reading ? `${token.lemma} (${token.reading})` : token.lemma}
      className={`inline cursor-pointer rounded-[4px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E293B] dark:focus-visible:ring-[#FACC15] ${
        isSelected
          ? 'bg-[#FACC15] text-[#1E293B] ring-1 ring-[#1E293B] dark:ring-[#FACC15] dark:[&_rt]:text-[#78350F]'
          : 'hover:bg-[#FEF3C7] hover:underline hover:decoration-[#92400E]/60 hover:decoration-dashed hover:underline-offset-4 dark:hover:bg-amber-500/25 dark:hover:decoration-amber-400/70'
      }`}
    >
      {renderedSegments}
    </span>
  );
}

export const FuriganaToken = memo(FuriganaTokenInner, areFuriganaTokenPropsEqual);
FuriganaToken.displayName = 'FuriganaToken';

const POS_LABELS_VI: Record<string, string> = {
  noun: 'Danh từ',
  verb: 'Động từ',
  adjective: 'Tính từ',
  adverb: 'Phó từ',
  particle: 'Trợ từ',
  auxiliary: 'Trợ động từ',
  conjunction: 'Liên từ',
  interjection: 'Thán từ',
  pronoun: 'Đại từ',
  prefix: 'Tiền tố',
  suffix: 'Hậu tố',
  expression: 'Cụm từ',
};

export interface SelectedReadingWord {
  token: ReadingTokenDto;
  sentenceText: string;
  sentenceIndex?: number;
  articleId?: string;
}

interface ReadingWordLookupPanelProps {
  selected: SelectedReadingWord | null;
  onClose?: () => void;
  onSavedToSrs?: (lemma: string) => void;
}

function ReadingWordLookupPanelInner({
  selected,
  onClose,
  onSavedToSrs,
}: ReadingWordLookupPanelProps) {
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const [selectedKanjiChar, setSelectedKanjiChar] = useState<string | null>(null);
  const [savedKeys, setSavedKeys] = useState<Record<string, 'added' | 'exists'>>({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const lemma = selected?.token.lemma || selected?.token.surface || '';

  useEffect(() => {
    setSelectedKanjiChar(null);
    setStatusMessage(null);
  }, [
    selected?.token.lemma,
    selected?.token.surface,
    selected?.sentenceText,
    selected?.sentenceIndex,
  ]);

  const lookupQuery = useQuery({
    queryKey: ['dictionary', 'lookup', lemma],
    queryFn: async () => {
      const res = await dictionaryApi.lookup(lemma);
      if (!res?.entry && selected?.token.surface && selected.token.surface !== lemma) {
        const fallback = await dictionaryApi.lookup(selected.token.surface);
        if (fallback?.entry || (fallback?.matches?.length ?? 0) > 0) {
          return fallback;
        }
      }
      return res;
    },
    enabled: Boolean(lemma),
    staleTime: 15 * 60_000,
  });

  const kanjiDetailQuery = useQuery({
    queryKey: ['dictionary', 'kanji', selectedKanjiChar],
    queryFn: () => dictionaryApi.getKanji(selectedKanjiChar as string),
    enabled: Boolean(selectedKanjiChar),
    staleTime: 15 * 60_000,
  });

  const saveSrsMutation = useMutation({
    mutationFn: async (payload: {
      key: string;
      sourceRefId?: string;
      frontText: string;
      reading?: string;
      meaningVi: string;
      contextSentence?: string;
    }) => {
      try {
        await srsApi.createCard({
          sourceType: 'reading',
          sourceRefId: payload.sourceRefId,
          frontText: payload.frontText,
          reading: payload.reading,
          meaningVi: payload.meaningVi,
          contextSentence: payload.contextSentence,
        });
        return { key: payload.key, status: 'added' as const, label: payload.frontText };
      } catch (err) {
        if (err instanceof ApiError && (err.code === 'SRS_002' || err.status === 409)) {
          return { key: payload.key, status: 'exists' as const, label: payload.frontText };
        }
        throw err;
      }
    },
    onSuccess: (res) => {
      setSavedKeys((prev) => ({ ...prev, [res.key]: res.status }));
      setStatusMessage(
        res.status === 'added'
          ? `Đã lưu "${res.label}" cùng câu ngữ cảnh vào FSRS-5!`
          : `"${res.label}" đã có sẵn trong bộ thẻ SRS của bạn.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
      onSavedToSrs?.(res.label);
    },
    onError: (err) => {
      setStatusMessage(
        err instanceof ApiError ? err.message : 'Vui lòng đăng nhập để lưu thẻ SRS.',
      );
    },
  });

  function speakJapanese(text: string) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'ja-JP';
      utter.rate = 0.9;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech synthesis errors on unsupported browsers
    }
  }

  if (!selected) {
    return (
      <div className="rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-5 shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:shadow-[2px_2px_0_#070605]">
        <div className="flex items-center gap-2 border-b border-[#EFE8D5] pb-3 dark:border-[#36302A]">
          <BookOpen className="h-4.5 w-4.5 text-[#92400E] dark:text-amber-400" />
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#1E293B] dark:text-[#F3EFE6]">
            Tra từ &amp; Ngữ cảnh
          </h2>
        </div>
        <div className="py-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border-[1.5px] border-dashed border-[#1E293B]/35 bg-[#FCF9F0] text-2xl font-extrabold text-[#A8A29E] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#8E867B]">
            辞
          </div>
          <p className="mt-3 text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
            Bấm vào bất kỳ từ tiếng Nhật nào
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
            Xem nghĩa tiếng Việt, cách đọc, phân tích từng chữ Kanji và lưu từ kèm câu ngữ cảnh vào FSRS-5 chỉ với 1 chạm.
          </p>
        </div>
      </div>
    );
  }

  const lookup = lookupQuery.data;
  const entry = lookup?.entry ?? lookup?.matches?.[0] ?? null;
  const displayLemma = entry?.lemma || selected.token.lemma || selected.token.surface;
  const displayReading = entry?.reading || selected.token.reading || '';
  const displayLevel = entry?.jlptLevel || selected.token.jlpt_level || null;
  const posList =
    entry?.partOfSpeech && entry.partOfSpeech.length > 0
      ? entry.partOfSpeech
      : selected.token.pos
        ? [POS_LABELS_VI[selected.token.pos.toLowerCase()] || selected.token.pos]
        : [];
  const meaningsVi = entry?.meaningsVi ?? [];
  const meaningsEn = entry?.meaningsEn ?? [];
  const componentKanji: KanjiEntryDto[] = lookup?.componentKanji ?? [];
  const fallbackKanjiChars = extractKanjiChars(displayLemma);

  const saveKey = `${entry?.id || displayLemma}-${selected.sentenceIndex ?? 'custom'}`;
  const savedState = savedKeys[saveKey];

  const activeKanjiInline: KanjiEntryDto | null =
    selectedKanjiChar
      ? (kanjiDetailQuery.data ??
        componentKanji.find((k) => k.character === selectedKanjiChar) ??
        null)
      : null;

  function handleSaveCard() {
    if (!isAuthenticated) {
      setStatusMessage('Bạn cần đăng nhập để lưu từ & câu vào bộ thẻ FSRS-5.');
      return;
    }
    const meaningText =
      meaningsVi.length > 0
        ? meaningsVi.join('; ')
        : meaningsEn.length > 0
          ? meaningsEn.join('; ')
          : `Từ vựng (${displayReading || displayLemma})`;

    saveSrsMutation.mutate({
      key: saveKey,
      sourceRefId: entry?.id || selected?.token.dict_entry_id || displayLemma,
      frontText: displayLemma,
      reading: displayReading || undefined,
      meaningVi: meaningText,
      contextSentence: selected?.sentenceText,
    });
  }

  return (
    <div className="rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-5 shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:shadow-[2px_2px_0_#070605]">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#EFE8D5] pb-3 dark:border-[#36302A]">
        <h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-[#1E293B] dark:text-[#F3EFE6]">
          <BookOpen className="h-4 w-4 text-[#92400E] dark:text-amber-400" />
          Tra từ &amp; Ngữ cảnh
        </h2>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#57534E] hover:bg-[#FCF9F0] hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
            aria-label="Đóng bảng tra từ"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Main Word Header */}
      <div className="mt-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-2xl font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                {displayLemma}
              </span>
              {displayReading && displayReading !== displayLemma && (
                <span className="text-sm font-bold text-[#92400E] dark:text-amber-300">
                  ({displayReading})
                </span>
              )}
              <JlptBadge level={displayLevel} />
            </div>
            {selected.token.surface !== displayLemma && (
              <p className="mt-0.5 text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                Dạng trong câu:{' '}
                <span className="text-[#1E293B] dark:text-[#F3EFE6]">{selected.token.surface}</span>
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => speakJapanese(displayLemma)}
            title="Phát âm từ này"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-[#FCF9F0] text-[#1E293B] hover:bg-[#FACC15] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#FACC15] dark:hover:text-[#1E293B]"
          >
            <Volume2 className="h-4 w-4" />
          </button>
        </div>

        {/* POS Tags */}
        {posList.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {posList.map((pos) => (
              <span
                key={pos}
                className="rounded-md border border-[#E7E0CC] bg-[#FCF9F0] px-2 py-0.5 text-[11px] font-bold text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]"
              >
                {pos}
              </span>
            ))}
          </div>
        )}

        {/* Dictionary Lookup Body */}
        {lookupQuery.isLoading ? (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] px-3.5 py-4 text-xs font-semibold text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
            <Loader2 className="h-4 w-4 animate-spin text-[#92400E] dark:text-amber-400" />
            Đang tra từ điển JMdict...
          </div>
        ) : (
          <div className="mt-3.5 space-y-3">
            <div className="rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-3.5 dark:border-[#36302A] dark:bg-[#26221E]">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
                Nghĩa tiếng Việt
              </div>
              {meaningsVi.length > 0 ? (
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-sm font-bold text-[#1E293B] dark:text-[#F3EFE6]">
                  {meaningsVi.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                  Chưa có mục từ chi tiết cho &quot;{displayLemma}&quot; trong từ điển mẫu. Bạn vẫn có thể lưu vào SRS hoặc tra thêm tại{' '}
                  <Link
                    href={`/dictionary?q=${encodeURIComponent(displayLemma)}`}
                    className="font-bold text-[#92400E] underline dark:text-amber-300"
                  >
                    Từ điển
                  </Link>
                  .
                </p>
              )}

              {meaningsEn.length > 0 && (
                <p className="mt-2 border-t border-[#EFE8D5] pt-2 text-xs text-[#57534E] dark:border-[#36302A] dark:text-[#B5AEA4]">
                  <span className="font-bold">EN:</span> {meaningsEn.join(', ')}
                </p>
              )}
            </div>

            {/* Kanji Breakdown */}
            {(componentKanji.length > 0 || fallbackKanjiChars.length > 0) && (
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
                  <Languages className="h-3.5 w-3.5 text-[#92400E] dark:text-amber-400" />
                  Phân tích Kanji (bấm để xem)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(componentKanji.length > 0
                    ? componentKanji.map((k) => ({
                        char: k.character,
                        hanViet: k.hanViet,
                      }))
                    : fallbackKanjiChars.map((ch) => ({ char: ch, hanViet: null }))
                  ).map((item) => {
                    const active = selectedKanjiChar === item.char;
                    return (
                      <button
                        key={item.char}
                        type="button"
                        onClick={() => setSelectedKanjiChar(active ? null : item.char)}
                        className={`group inline-flex items-center gap-1.5 rounded-lg border-[1.25px] border-[#1E293B] px-2.5 py-1 text-xs font-extrabold transition-[background-color,color,border-color] duration-150 ${
                          active
                            ? 'bg-[#1E293B] text-[#FACC15] dark:border-[#FACC15] dark:bg-[#FACC15] dark:text-[#1E293B]'
                            : 'bg-[#FEF6D8] text-[#1E293B] hover:bg-[#FACC15] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#F3EFE6] dark:hover:bg-[#FACC15] dark:hover:text-[#1E293B]'
                        }`}
                      >
                        <span className="text-sm">{item.char}</span>
                        {item.hanViet && (
                          <span
                            className={
                              active
                                ? 'text-white/90 dark:text-[#1E293B]/80'
                                : 'text-[#92400E] dark:text-amber-300 dark:group-hover:text-[#1E293B]'
                            }
                          >
                            ({item.hanViet})
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Selected Kanji mini-detail */}
                {selectedKanjiChar && (
                  <div className="mt-2.5 rounded-xl border border-[#1E293B]/30 bg-[#FEF9E7] p-3 text-xs dark:border-[#5C5349] dark:bg-[#2D2516]">
                    {kanjiDetailQuery.isLoading && !activeKanjiInline ? (
                      <div className="flex items-center gap-2 text-[#57534E] dark:text-[#B5AEA4]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Đang tải Hán tự {selectedKanjiChar}...
                      </div>
                    ) : activeKanjiInline ? (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-lg font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                              {activeKanjiInline.character}
                            </span>
                            {activeKanjiInline.hanViet && (
                              <span className="font-extrabold uppercase text-[#DC2626] dark:text-red-400">
                                {activeKanjiInline.hanViet}
                              </span>
                            )}
                            <JlptBadge level={activeKanjiInline.jlptLevel} />
                          </div>
                          <span className="text-[11px] font-bold text-[#57534E] dark:text-[#B5AEA4]">
                            {activeKanjiInline.strokeCount} nét
                          </span>
                        </div>
                        <p className="font-bold text-[#1E293B] dark:text-[#F3EFE6]">
                          {activeKanjiInline.meaningVi}
                        </p>
                        <div className="text-[11px] text-[#57534E] dark:text-[#B5AEA4]">
                          <span className="font-bold">On:</span>{' '}
                          {activeKanjiInline.onyomi?.join('、') || '—'} ·{' '}
                          <span className="font-bold">Kun:</span>{' '}
                          {activeKanjiInline.kunyomi?.join('、') || '—'}
                        </div>
                      </div>
                    ) : (
                      <p className="text-[#57534E] dark:text-[#B5AEA4]">
                        Chưa có dữ liệu chi tiết cho Hán tự{' '}
                        <strong className="text-[#1E293B] dark:text-[#F3EFE6]">
                          {selectedKanjiChar}
                        </strong>
                        .
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Context sentence preview */}
            {selected.sentenceText && (
              <div className="rounded-xl border border-[#E7E0CC] bg-[#FBF2D5]/55 px-3 py-2.5 dark:border-[#36302A] dark:bg-[#26221E]">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#92400E] dark:text-amber-300">
                  Câu ngữ cảnh sẽ lưu vào thẻ SRS
                </div>
                <p className="mt-1 text-xs font-semibold leading-relaxed text-[#1E293B] dark:text-[#F3EFE6]">
                  {selected.sentenceText}
                </p>
              </div>
            )}

            {/* Save to SRS CTA (Never double +) */}
            <button
              type="button"
              onClick={handleSaveCard}
              disabled={saveSrsMutation.isPending}
              className={`flex w-full items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-4 py-2.5 text-xs font-extrabold transition-[background-color,color,transform] duration-150 dark:border-[#5C5349] ${
                savedState
                  ? 'bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'bg-[#FACC15] text-[#1E293B] shadow-[2px_2px_0_#1E293B] hover:bg-[#FDE047] dark:shadow-[2px_2px_0_#070605]'
              }`}
            >
              {saveSrsMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : savedState ? (
                <Check className="h-4 w-4" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              <span>
                {savedState === 'added'
                  ? 'Đã lưu từ & câu vào SRS'
                  : savedState === 'exists'
                    ? 'Đã có trong bộ thẻ SRS'
                    : 'Lưu từ & câu vào SRS'}
              </span>
            </button>

            {statusMessage && (
              <div className="flex items-start gap-1.5 rounded-lg border border-[#1E293B]/20 bg-[#FCF9F0] px-3 py-2 text-xs font-semibold text-[#065F46] dark:border-[#36302A] dark:bg-[#26221E] dark:text-emerald-300">
                <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B45309] dark:text-amber-400" />
                <span>
                  {statusMessage}{' '}
                  {!isAuthenticated && (
                    <Link
                      href="/login"
                      className="font-extrabold text-[#1E293B] underline dark:text-[#F3EFE6]"
                    >
                      Đăng nhập
                    </Link>
                  )}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export const ReadingWordLookupPanel = memo(ReadingWordLookupPanelInner);
ReadingWordLookupPanel.displayName = 'ReadingWordLookupPanel';
