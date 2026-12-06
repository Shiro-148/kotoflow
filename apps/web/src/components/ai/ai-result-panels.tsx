'use client';

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { BookMarked, Check, Copy, Database, Lightbulb, Volume2 } from 'lucide-react';
import {
  FuriganaToken,
  ReadingWordLookupPanel,
  type SelectedReadingWord,
} from '@/components/furigana-token';
import type {
  AiExplainResponseDto,
  AiWritingDiffCategory,
  AiWritingGradeResponseDto,
  FuriganaMode,
  JlptLevel,
  ReadingTokenDto,
} from '@/lib/types';

function getDiffCategoryMeta(category: AiWritingDiffCategory): { label: string; style: string } {
  switch ((category || '').toLowerCase()) {
    case 'particle':
      return {
        label: 'Trợ từ',
        style:
          'bg-[#E0F2FE] text-[#075985] border-[#1E293B] dark:border-sky-700/60 dark:bg-sky-950/50 dark:text-sky-300',
      };
    case 'conjugation':
      return {
        label: 'Chia thể',
        style:
          'bg-[#FEF3C7] text-[#92400E] border-[#1E293B] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300',
      };
    case 'vocab':
      return {
        label: 'Từ vựng',
        style:
          'bg-[#F3E8FF] text-[#6B21A8] border-[#1E293B] dark:border-violet-700/60 dark:bg-violet-950/50 dark:text-violet-300',
      };
    case 'keigo':
      return {
        label: 'Kính ngữ',
        style:
          'bg-[#FFE4E6] text-[#9F1239] border-[#1E293B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300',
      };
    case 'orthography':
      return {
        label: 'Chính tả / Dấu câu',
        style:
          'bg-[#FBF2D5] text-[#57534E] border-[#1E293B] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#B5AEA4]',
      };
    case 'naturalness':
    default:
      return {
        label: 'Độ tự nhiên',
        style:
          'bg-[#D1FAE5] text-[#065F46] border-[#1E293B] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300',
      };
  }
}

function getScoreBadgeStyle(score: number): { bg: string; label: string } {
  if (score >= 85) {
    return {
      bg: 'bg-[#D1FAE5] text-[#065F46] dark:bg-emerald-950/60 dark:text-emerald-300',
      label: 'Rất tự nhiên',
    };
  }
  if (score >= 65) {
    return {
      bg: 'bg-[#FEF3C7] text-[#92400E] dark:bg-amber-950/60 dark:text-amber-300',
      label: 'Khá tốt',
    };
  }
  return {
    bg: 'bg-[#FEE2E2] text-[#991B1B] dark:bg-red-950/60 dark:text-red-300',
    label: 'Cần cải thiện',
  };
}

function speakJapaneseText(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'ja-JP';
    utter.rate = 0.92;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors on unsupported browsers
  }
}

export interface WritingResultSectionProps {
  result: AiWritingGradeResponseDto;
  resultKey: number;
  gradedLevel: JlptLevel;
  furiganaMode: FuriganaMode;
  userLevel: string;
  selectedTokenSurface: string | null;
  isSaved: boolean;
  isSavingSrs: boolean;
  onSelectWord: (word: SelectedReadingWord) => void;
  onSaveToSrs: () => void;
}

export const WritingResultSection = memo(function WritingResultSection({
  result,
  resultKey,
  gradedLevel,
  furiganaMode,
  userLevel,
  selectedTokenSurface,
  isSaved,
  isSavingSrs,
  onSelectWord,
  onSaveToSrs,
}: WritingResultSectionProps) {
  const [copiedCorrected, setCopiedCorrected] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyCorrected = useCallback(() => {
    if (!result.correctedText || typeof navigator === 'undefined') return;
    void navigator.clipboard
      ?.writeText(result.correctedText)
      .then(() => {
        setCopiedCorrected(true);
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => {
          copyTimerRef.current = null;
          setCopiedCorrected(false);
        }, 1800);
      })
      .catch(() => {});
  }, [result.correctedText]);

  const handleSelectToken = useCallback(
    (token: ReadingTokenDto) => {
      onSelectWord({
        token,
        sentenceText: result.correctedText,
      });
    },
    [onSelectWord, result.correctedText],
  );

  const scoreMeta = getScoreBadgeStyle(result.score);
  const tokens = result.tokensJson;

  return (
    <div
      key={resultKey}
      className="kf-card kf-shadow kf-fade-rise min-w-0 space-y-5 p-4 sm:p-6"
    >
      {/* Score Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE8D5] pb-4 dark:border-[#36302A]">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={`flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl border-[1.5px] border-[#1E293B] shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:shadow-[2px_2px_0_#070605] ${scoreMeta.bg}`}
          >
            <span className="text-2xl font-extrabold leading-none">{result.score}</span>
            <span className="text-[10px] font-extrabold">/100</span>
          </div>
          <div className="min-w-0">
            <div className="text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
              {scoreMeta.label}
            </div>
            <div className="mt-0.5 text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
              Phát hiện {result.diffs.length} điểm cần chỉnh sửa · Trình độ {gradedLevel}
            </div>
          </div>
        </div>

        {result.cached && (
          <span className="inline-flex items-center gap-1 rounded-full border border-[#059669] bg-[#D1FAE5] px-2.5 py-1 text-[11px] font-extrabold text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
            <Database className="h-3 w-3 shrink-0" />
            Đã lấy từ bộ nhớ đệm (không tốn lượt)
          </span>
        )}
      </div>

      {/* Side-by-side Original vs Corrected */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-3.5 sm:p-4 dark:border-[#36302A] dark:bg-[#26221E]">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
            Bản gốc của bạn
          </div>
          <p className="mt-2 break-words whitespace-pre-wrap text-sm font-semibold leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
            {result.originalText}
          </p>
        </div>

        <div className="min-w-0 rounded-xl border-[1.5px] border-[#059669] bg-[#D1FAE5]/35 p-3.5 sm:p-4 dark:border-emerald-700/60 dark:bg-emerald-950/40">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#065F46] dark:text-emerald-300">
              Bản đã sửa tự nhiên
            </span>
            <button
              type="button"
              onClick={handleCopyCorrected}
              className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-[#1E293B]/30 bg-white px-2.5 py-1 text-[11px] font-bold text-[#1E293B] transition-colors duration-150 hover:bg-[#FACC15] sm:min-h-0 sm:px-2 sm:py-0.5 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#FACC15] dark:hover:text-[#1E293B]"
            >
              {copiedCorrected ? (
                <Check className="h-3 w-3 text-[#059669] dark:text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copiedCorrected ? 'Đã chép' : 'Chép'}
            </button>
          </div>
          <div className="mt-2 break-words whitespace-pre-wrap text-sm font-bold leading-relaxed text-[#1E293B] dark:text-[#F3EFE6]">
            {Array.isArray(tokens) && tokens.length > 0 ? (
              <span className="jp-furigana">
                {tokens.map((tok, idx) => (
                  <FuriganaToken
                    key={`${tok.surface}-${idx}`}
                    token={tok}
                    furiganaMode={furiganaMode}
                    userLevel={userLevel}
                    isSelected={selectedTokenSurface === tok.surface}
                    onSelect={handleSelectToken}
                  />
                ))}
              </span>
            ) : (
              <span>{result.correctedText}</span>
            )}
          </div>
        </div>
      </div>

      {/* Error Diff Cards */}
      <div>
        <h3 className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
          Chi tiết các lỗi &amp; lý do sửa ({result.diffs.length})
        </h3>
        {result.diffs.length === 0 ? (
          <div className="rounded-xl border border-[#059669]/40 bg-[#D1FAE5]/40 px-4 py-3 text-xs font-bold text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
            Tuyệt vời! Câu văn của bạn rất chuẩn xác và tự nhiên, không phát hiện lỗi ngữ pháp đáng kể.
          </div>
        ) : (
          <div className="space-y-2.5">
            {result.diffs.map((diff, idx) => {
              const cat = getDiffCategoryMeta(diff.category);
              return (
                <div
                  key={idx}
                  className="kf-cv-row min-w-0 rounded-xl border-[1.25px] border-[#1E293B] bg-white p-3.5 dark:border-[#5C5349] dark:bg-[#26221E]"
                >
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${cat.style}`}
                    >
                      {cat.label}
                    </span>
                    <span className="break-words rounded-md bg-[#FEE2E2] px-2 py-0.5 text-xs font-bold text-[#DC2626] line-through dark:bg-red-950/60 dark:text-red-300">
                      {diff.original}
                    </span>
                    <span className="text-xs font-extrabold text-[#57534E] dark:text-[#B5AEA4]">
                      →
                    </span>
                    <span className="break-words rounded-md bg-[#D1FAE5] px-2 py-0.5 text-xs font-extrabold text-[#065F46] dark:bg-emerald-950/60 dark:text-emerald-300">
                      {diff.corrected}
                    </span>
                  </div>
                  <p className="mt-2 break-words text-xs font-medium leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                    {diff.reasonVi}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Overall Feedback */}
      <div className="rounded-xl border-[1.5px] border-[#1E293B] bg-[#FEF9E7] p-4 dark:border-[#5C5349] dark:bg-[#2D2516]">
        <div className="text-xs font-extrabold uppercase tracking-wider text-[#92400E] dark:text-amber-300">
          Nhận xét tổng quan
        </div>
        <p className="mt-1.5 break-words text-sm font-medium leading-relaxed text-[#1E293B] dark:text-[#F3EFE6]">
          {result.overallFeedbackVi}
        </p>
      </div>

      {/* Save Corrected Sentence to SRS */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onSaveToSrs}
          disabled={isSavingSrs}
          className={`inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border-[1.5px] px-4 py-2 text-xs font-extrabold transition-colors duration-150 sm:w-auto ${
            isSaved
              ? 'border-[#059669] bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'kf-btn-outline'
          }`}
        >
          {isSaved ? (
            <Check className="h-3.5 w-3.5 text-[#059669] dark:text-emerald-400" />
          ) : (
            <BookMarked className="h-3.5 w-3.5 text-[#92400E] dark:text-amber-400" />
          )}
          {isSaved ? 'Đã lưu câu vào SRS' : 'Lưu câu đã sửa vào SRS'}
        </button>
      </div>
    </div>
  );
});

export interface ExplainResultSectionProps {
  result: AiExplainResponseDto;
  resultKey: number;
  furiganaMode: FuriganaMode;
  userLevel: string;
  selectedTokenSurface: string | null;
  isSaved: boolean;
  isSavingSrs: boolean;
  onSelectWord: (word: SelectedReadingWord) => void;
  onSaveToSrs: () => void;
}

export const ExplainResultSection = memo(function ExplainResultSection({
  result,
  resultKey,
  furiganaMode,
  userLevel,
  selectedTokenSurface,
  isSaved,
  isSavingSrs,
  onSelectWord,
  onSaveToSrs,
}: ExplainResultSectionProps) {
  const handleSelectToken = useCallback(
    (token: ReadingTokenDto) => {
      onSelectWord({
        token,
        sentenceText: result.sentence,
      });
    },
    [onSelectWord, result.sentence],
  );

  const tokens = result.tokensJson;

  return (
    <div
      key={resultKey}
      className="kf-card kf-shadow kf-fade-rise min-w-0 space-y-5 p-4 sm:p-6"
    >
      {/* Top status row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 text-xs font-extrabold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
          Phân tích câu (bấm vào từ để tra &amp; lưu SRS)
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {result.cached && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#059669] bg-[#D1FAE5] px-2.5 py-0.5 text-[11px] font-extrabold text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
              <Database className="h-3 w-3 shrink-0" />
              Đã lấy từ bộ nhớ đệm (không tốn lượt)
            </span>
          )}
          <button
            type="button"
            onClick={() => speakJapaneseText(result.sentence)}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FCF9F0] px-2.5 py-1 text-[11px] font-extrabold text-[#1E293B] transition-colors duration-150 hover:bg-[#FACC15] sm:min-h-0 dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#FACC15] dark:hover:text-[#1E293B]"
          >
            <Volume2 className="h-3.5 w-3.5" />
            Đọc câu
          </button>
        </div>
      </div>

      {/* Furigana Sentence Box */}
      <div className="break-words rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-3.5 text-base font-bold leading-relaxed text-[#1E293B] sm:p-4 sm:text-lg dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6]">
        {Array.isArray(tokens) && tokens.length > 0 ? (
          <span className="jp-furigana">
            {tokens.map((tok, idx) => (
              <FuriganaToken
                key={`${tok.surface}-${idx}`}
                token={tok}
                furiganaMode={furiganaMode}
                userLevel={userLevel}
                isSelected={selectedTokenSurface === tok.surface}
                onSelect={handleSelectToken}
              />
            ))}
          </span>
        ) : (
          <span>{result.sentence}</span>
        )}
      </div>

      {/* Vietnamese Translation */}
      <div className="rounded-xl border-[1.5px] border-[#1E293B] bg-[#E0F2FE]/55 p-4 dark:border-sky-700/60 dark:bg-sky-950/40">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#075985] dark:text-sky-300">
          Dịch nghĩa tiếng Việt
        </div>
        <p className="mt-1 break-words text-sm font-bold leading-relaxed text-[#1E293B] dark:text-[#F3EFE6]">
          {result.translationVi}
        </p>
      </div>

      {/* Grammar Points */}
      <div>
        <h3 className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
          Điểm ngữ pháp nổi bật ({result.grammarPoints.length})
        </h3>
        {result.grammarPoints.length === 0 ? (
          <p className="rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-3 text-xs text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
            Câu sử dụng cấu trúc cơ bản.
          </p>
        ) : (
          <div className="space-y-2.5">
            {result.grammarPoints.map((gp, idx) => (
              <div
                key={`${gp.pattern}-${idx}`}
                className="kf-cv-row min-w-0 rounded-xl border-[1.25px] border-[#1E293B] bg-white p-3.5 dark:border-[#5C5349] dark:bg-[#26221E]"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="break-words rounded-lg border border-[#1E293B] bg-[#FACC15] px-2.5 py-0.5 text-xs font-extrabold text-[#1E293B] dark:border-[#5C5349]">
                    {gp.pattern}
                  </span>
                  <span className="break-words text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                    {gp.meaningVi}
                  </span>
                </div>
                <p className="mt-1.5 break-words text-xs font-medium leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                  {gp.roleVi}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Nuance Box */}
      {result.nuanceVi && (
        <div className="rounded-xl border-[1.5px] border-[#1E293B] bg-[#FEF9E7] p-4 dark:border-[#5C5349] dark:bg-[#2D2516]">
          <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#92400E] dark:text-amber-300">
            <Lightbulb className="h-4 w-4 shrink-0" />
            Sắc thái &amp; Ngữ dụng
          </div>
          <p className="mt-1.5 break-words text-sm font-medium leading-relaxed text-[#1E293B] dark:text-[#F3EFE6]">
            {result.nuanceVi}
          </p>
        </div>
      )}

      {/* Save Sentence to SRS */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onSaveToSrs}
          disabled={isSavingSrs}
          className={`inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border-[1.5px] px-4 py-2 text-xs font-extrabold transition-colors duration-150 sm:w-auto ${
            isSaved
              ? 'border-[#059669] bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'kf-btn-outline'
          }`}
        >
          {isSaved ? (
            <Check className="h-3.5 w-3.5 text-[#059669] dark:text-emerald-400" />
          ) : (
            <BookMarked className="h-3.5 w-3.5 text-[#92400E] dark:text-amber-400" />
          )}
          {isSaved ? 'Đã lưu câu vào SRS' : 'Lưu câu & nghĩa vào SRS'}
        </button>
      </div>
    </div>
  );
});

export interface WritingResultPanelProps extends WritingResultSectionProps {
  selectedWord: SelectedReadingWord | null;
  onCloseWord: () => void;
  onWordSavedToSrs: (lemma: string) => void;
}

export function WritingResultPanel({
  selectedWord,
  onCloseWord,
  onWordSavedToSrs,
  ...sectionProps
}: WritingResultPanelProps) {
  return (
    <>
      <WritingResultSection {...sectionProps} />
      {selectedWord && (
        <ReadingWordLookupPanel
          selected={selectedWord}
          onClose={onCloseWord}
          onSavedToSrs={onWordSavedToSrs}
        />
      )}
    </>
  );
}

export interface ExplainResultPanelProps extends ExplainResultSectionProps {
  selectedWord: SelectedReadingWord | null;
  onCloseWord: () => void;
  onWordSavedToSrs: (lemma: string) => void;
}

export function ExplainResultPanel({
  selectedWord,
  onCloseWord,
  onWordSavedToSrs,
  ...sectionProps
}: ExplainResultPanelProps) {
  return (
    <>
      <ExplainResultSection {...sectionProps} />
      {selectedWord && (
        <ReadingWordLookupPanel
          selected={selectedWord}
          onClose={onCloseWord}
          onSavedToSrs={onWordSavedToSrs}
        />
      )}
    </>
  );
}
