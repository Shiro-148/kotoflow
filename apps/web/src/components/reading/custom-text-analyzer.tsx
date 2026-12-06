'use client';

import Link from 'next/link';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Loader2, Sparkles, Wand2 } from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import {
  FuriganaToken,
  ReadingWordLookupPanel,
  type SelectedReadingWord,
} from '@/components/furigana-token';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { ApiError, readingApi } from '@/lib/api';
import type {
  FuriganaMode,
  JlptLevel,
  ReadingAnalyzeResultDto,
  ReadingSentenceDto,
  ReadingTokenDto,
} from '@/lib/types';

const FURIGANA_OPTIONS: { value: FuriganaMode; label: string }[] = [
  { value: 'above_level', label: 'Thông minh' },
  { value: 'all', label: 'Tất cả' },
  { value: 'off', label: 'Ẩn' },
];

const SAMPLE_TEXTS: { label: string; level: JlptLevel; text: string }[] = [
  {
    label: 'Mẫu N5 · Đời sống',
    level: 'N5',
    text: '今日、私は友達と一緒に図書館へ勉強しに行きました。日本語の新聞を読むのはまだ少し難しいですが、毎日少しずつ練習しています。',
  },
  {
    label: 'Mẫu N4 · Konbini',
    level: 'N4',
    text: '日本のコンビニはとても便利です。二十四時間開いているので、夜遅くでもお弁当や飲み物を買うことができます。',
  },
  {
    label: 'Mẫu N2 · Công sở',
    level: 'N2',
    text: '近年、企業のリモートワーク導入が急速に進んでいる。在宅勤務によって通勤時間が削減される一方、社員同士のコミュニケーション不足も課題となっている。',
  },
];

const TARGET_LEVELS: readonly JlptLevel[] = ['N5', 'N4', 'N3', 'N2'];

const AnalyzedSentenceRow = memo(function AnalyzedSentenceRow({
  sentence,
  sIdx,
  furiganaMode,
  targetLevel,
  selectedTokenKey,
  onSelectWord,
}: {
  sentence: ReadingSentenceDto;
  sIdx: number;
  furiganaMode: FuriganaMode;
  targetLevel: JlptLevel;
  selectedTokenKey: string | null;
  onSelectWord: (word: SelectedReadingWord) => void;
}) {
  const handleSelectToken = useCallback(
    (clicked: ReadingTokenDto) => {
      onSelectWord({
        token: clicked,
        sentenceText: sentence.text,
        sentenceIndex: sIdx,
      });
    },
    [onSelectWord, sentence.text, sIdx],
  );

  return (
    <div className="kf-cv-row jp-furigana break-words rounded-xl border border-[#EFE8D5] bg-[#FCF9F0]/60 px-3 py-2.5 text-base font-medium text-[#1E293B] sm:px-4 sm:py-3 sm:text-lg dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#F3EFE6]">
      {sentence.speaker && (
        <span className="mr-2 rounded-md border border-[#1E293B]/40 bg-[#FBF2D5] px-2 py-0.5 text-xs font-extrabold text-[#92400E] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-amber-300">
          {sentence.speaker}
        </span>
      )}
      {sentence.tokens.map((tok, tIdx) => {
        const isSelected = selectedTokenKey === `${tok.surface}\0${tok.lemma}`;
        return (
          <FuriganaToken
            key={`${sIdx}-${tIdx}`}
            token={tok}
            furiganaMode={furiganaMode}
            userLevel={targetLevel}
            isSelected={isSelected}
            onSelect={handleSelectToken}
          />
        );
      })}
    </div>
  );
});

export function CustomTextAnalyzer() {
  const { user, isAuthenticated } = useAuth();
  const { imeProps, isEventComposing } = useImeGuard();

  const [customText, setCustomText] = useState('');
  const [targetLevel, setTargetLevel] = useState<JlptLevel>(
    () => user?.currentLevel ?? 'N5',
  );
  const [furiganaMode, setFuriganaMode] = useState<FuriganaMode>(
    () => user?.furiganaMode ?? 'above_level',
  );
  const [analyzedResult, setAnalyzedResult] = useState<ReadingAnalyzeResultDto | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [selectedWord, setSelectedWord] = useState<SelectedReadingWord | null>(null);

  const userTouchedLevelRef = useRef(false);
  const userTouchedFuriganaRef = useRef(false);

  // Only sync user profile defaults if user arrives after initial render and user hasn't manually changed them
  useEffect(() => {
    if (!userTouchedLevelRef.current && user?.currentLevel) {
      const nextLevel = user.currentLevel;
      setTargetLevel((prev) => (prev === nextLevel ? prev : nextLevel));
    }
    if (!userTouchedFuriganaRef.current && user?.furiganaMode) {
      const nextMode = user.furiganaMode;
      setFuriganaMode((prev) => (prev === nextMode ? prev : nextMode));
    }
  }, [user?.currentLevel, user?.furiganaMode]);

  const analyzeMutation = useMutation({
    mutationFn: () =>
      readingApi.analyzeText({
        text: customText.trim(),
        targetLevel,
      }),
    onSuccess: (data) => {
      setAnalyzeError(null);
      setAnalyzedResult(data);
      setSelectedWord(null);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setAnalyzeError(err.message);
      } else {
        setAnalyzeError('Không thể kết nối dịch vụ phân tích SudachiPy. Vui lòng thử lại.');
      }
    },
  });

  function handleAnalyzeSubmit() {
    const trimmed = customText.trim();
    if (!trimmed) {
      setAnalyzeError('Vui lòng nhập hoặc dán đoạn văn tiếng Nhật cần phân tích.');
      return;
    }
    if (!isAuthenticated) {
      setAnalyzeError('Bạn cần đăng nhập để sử dụng công cụ phân tích văn bản SudachiPy.');
      return;
    }
    setAnalyzeError(null);
    analyzeMutation.mutate();
  }

  const handleSelectAnalyzedWord = useCallback((word: SelectedReadingWord) => {
    setSelectedWord(word);
  }, []);

  return (
    <section className="space-y-6">
      <div className="kf-card kf-shadow p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B] sm:text-lg dark:text-[#F3EFE6]">
              <Sparkles className="h-5 w-5 shrink-0 text-[#B45309] dark:text-amber-400" />
              <span>Phân tích văn bản tiếng Nhật tự dán (SudachiPy)</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#57534E] dark:text-[#B5AEA4]">
              Dán đoạn báo NHK, hội thoại hoặc bài tập tiếng Nhật (tối đa 2.000 ký tự) để tự động gắn Furigana và tra từ 1-click.
            </p>
          </div>

          {/* Quick sample fill buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-[#57534E] dark:text-[#B5AEA4]">
              Điền nhanh:
            </span>
            {SAMPLE_TEXTS.map((sample) => (
              <button
                key={sample.label}
                type="button"
                onClick={() => {
                  userTouchedLevelRef.current = true;
                  setCustomText(sample.text);
                  setTargetLevel(sample.level);
                  setAnalyzeError(null);
                }}
                className="min-h-[34px] rounded-lg border border-[#1E293B]/40 bg-[#FEF6D8] px-2.5 py-1 text-[11px] font-extrabold text-[#1E293B] hover:bg-[#FACC15] sm:min-h-0 dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#F3EFE6] dark:hover:bg-[#FACC15] dark:hover:text-[#1E293B]"
              >
                {sample.label}
              </button>
            ))}
          </div>
        </div>

        {/* IME-Safe Textarea */}
        <div className="mt-4">
          <textarea
            value={customText}
            onChange={(e) => setCustomText(e.target.value.slice(0, 2000))}
            maxLength={2000}
            rows={5}
            {...imeProps}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !isEventComposing(e)) {
                e.preventDefault();
                handleAnalyzeSubmit();
              }
            }}
            placeholder="Nhập hoặc dán đoạn văn tiếng Nhật vào đây... (Hỗ trợ bộ gõ IME tiếng Nhật; bấm Ctrl+Enter để phân tích)"
            className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-3.5 text-base leading-relaxed font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:p-4 sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B] dark:focus:bg-[#1D1A17]"
          />
          <div className="mt-3 flex flex-col gap-3 sm:mt-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-bold text-[#57534E] dark:text-[#B5AEA4]">
                  Cấp độ của bạn:
                </span>
                {TARGET_LEVELS.map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => {
                      userTouchedLevelRef.current = true;
                      setTargetLevel(lvl);
                    }}
                    className={`min-h-[36px] min-w-[38px] rounded-lg border border-[#1E293B] px-2.5 py-1 text-xs font-extrabold sm:min-h-0 sm:min-w-0 dark:border-[#5C5349] ${
                      targetLevel === lvl
                        ? 'bg-[#1E293B] text-white dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                        : 'bg-white text-[#1E293B] hover:bg-[#FBF2D5] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
              <span className="text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
                {customText.length} / 2.000 ký tự
              </span>
            </div>

            <button
              type="button"
              onClick={handleAnalyzeSubmit}
              disabled={analyzeMutation.isPending || !customText.trim()}
              className="kf-btn-ink inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-5 py-2.5 text-xs font-extrabold shadow-[2px_2px_0_#FACC15] disabled:opacity-50 sm:min-h-[40px] sm:w-auto"
            >
              {analyzeMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Wand2 className="h-4 w-4" />
              )}
              Phân tích Furigana &amp; Từ vựng
            </button>
          </div>
        </div>

        {analyzeError && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-4 py-2.5 text-xs font-bold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
            <span className="min-w-0 break-words">{analyzeError}</span>
            {!isAuthenticated && (
              <Link
                href="/login?next=/reading"
                className="rounded-lg border border-[#1E293B] bg-white px-3 py-1 text-[#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6]"
              >
                Đăng nhập ngay
              </Link>
            )}
          </div>
        )}
      </div>

      {/* Interactive Analyzed Result + Lookup Panel */}
      {analyzedResult && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.45fr_1fr]">
          <div className="min-w-0 rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-4 shadow-[2px_2px_0_#1E293B] sm:p-6 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:shadow-[2px_2px_0_#070605]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE8D5] pb-3 dark:border-[#36302A]">
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold uppercase tracking-wider text-[#1E293B] dark:text-[#F3EFE6]">
                  Kết quả phân tích tương tác
                </h3>
                <p className="text-xs text-[#57534E] dark:text-[#B5AEA4]">
                  {analyzedResult.sentences.length} câu ·{' '}
                  {analyzedResult.wordCount ?? analyzedResult.word_count ?? 0} từ · Bấm vào bất kỳ từ nào để tra từ điển &amp; lưu SRS.
                </p>
              </div>

              <div className="inline-flex max-w-full flex-wrap rounded-xl border border-[#1E293B] bg-[#FCF9F0] p-0.5 dark:border-[#5C5349] dark:bg-[#26221E]">
                {FURIGANA_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      userTouchedFuriganaRef.current = true;
                      setFuriganaMode(opt.value);
                    }}
                    className={`min-h-[36px] rounded-lg px-2.5 py-1 text-xs font-extrabold transition-colors duration-150 sm:min-h-0 ${
                      furiganaMode === opt.value
                        ? 'bg-[#1E293B] text-white dark:bg-[#F3EFE6] dark:text-[#141210]'
                        : 'text-[#57534E] hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:text-[#F3EFE6]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 sm:space-y-4">
              {analyzedResult.sentences.map((sentence, sIdx) => {
                const selectedTokenKey =
                  selectedWord?.sentenceIndex === sIdx
                    ? `${selectedWord.token.surface}\0${selectedWord.token.lemma}`
                    : null;
                return (
                  <AnalyzedSentenceRow
                    key={sentence.index ?? sIdx}
                    sentence={sentence}
                    sIdx={sIdx}
                    furiganaMode={furiganaMode}
                    targetLevel={targetLevel}
                    selectedTokenKey={selectedTokenKey}
                    onSelectWord={handleSelectAnalyzedWord}
                  />
                );
              })}
            </div>
          </div>

          <aside className="min-w-0 lg:sticky lg:top-22 lg:self-start">
            <ReadingWordLookupPanel
              selected={selectedWord}
              onClose={() => setSelectedWord(null)}
            />
          </aside>
        </div>
      )}
    </section>
  );
}
