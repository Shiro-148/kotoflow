'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { memo, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookMarked,
  Bot,
  Check,
  Copy,
  Database,
  Headphones,
  Info,
  Languages,
  Lightbulb,
  Loader2,
  PenLine,
  Sparkles,
  Volume2,
  Wand2,
} from 'lucide-react';
import { AppNavbar } from '@/components/app-navbar';
import { RequireAuth, useAuth } from '@/components/auth-provider';
import {
  FuriganaToken,
  ReadingWordLookupPanel,
  type SelectedReadingWord,
} from '@/components/furigana-token';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { aiApi, ApiError, srsApi } from '@/lib/api';
import type {
  AiExplainResponseDto,
  AiWritingDiffCategory,
  AiWritingGradeResponseDto,
  FuriganaMode,
  JlptLevel,
  ReadingTokenDto,
} from '@/lib/types';

type AiTab = 'writing' | 'explain';

const JLPT_LEVELS: JlptLevel[] = ['N5', 'N4', 'N3', 'N2'];

const FURIGANA_OPTIONS: { value: FuriganaMode; label: string }[] = [
  { value: 'all', label: 'Hiện hết' },
  { value: 'above_level', label: 'Thông minh' },
  { value: 'off', label: 'Ẩn' },
];

const WRITING_SAMPLES: { label: string; level: JlptLevel; topic: string; text: string }[] = [
  {
    label: 'Mẫu N5 · Cuối tuần',
    level: 'N5',
    topic: 'Cuối tuần của tôi',
    text: '昨日、私は友達を公園に行きました。天気はとてもいいでした。いっしょに写真をとって、たのしかったです',
  },
  {
    label: 'Mẫu N3 · Công việc',
    level: 'N3',
    topic: 'Báo cáo tiến độ dự án',
    text: '今月のプロジェクトは順調に進んでいますけど、来週までに新しい機能を追加しなければなりません。よろしくお願いします。',
  },
  {
    label: 'Mẫu N2 · Kính ngữ Email',
    level: 'N2',
    topic: 'Xin dời lịch họp với khách hàng',
    text: 'お疲れ様です。明日の会議の時間ですが、急用ができてしまったので、来週に変更してもらえますか。すみません。',
  },
];

const EXPLAIN_SAMPLES: { label: string; level: JlptLevel; sentence: string; context?: string }[] = [
  {
    label: 'N5 · ～ことができる',
    level: 'N5',
    sentence: '毎日練習しているので、少しずつ日本語を話すことができるようになりました。',
    context: 'Tự giới thiệu quá trình học tiếng Nhật',
  },
  {
    label: 'N3 · ～てしまう',
    level: 'N3',
    sentence: '電車に傘を忘れてしまったので、雨の中を歩いて帰るしかなかった。',
    context: 'Kể lại sự việc đáng tiếc',
  },
  {
    label: 'N2 · ～にもかかわらず',
    level: 'N2',
    sentence: '大雨が降っているにもかかわらず、多くの参加者が時間通りに会場へ到着した。',
    context: 'Bản tin sự kiện công ty',
  },
];

function getDiffCategoryMeta(category: AiWritingDiffCategory): { label: string; style: string } {
  switch ((category || '').toLowerCase()) {
    case 'particle':
      return { label: 'Trợ từ', style: 'bg-[#E0F2FE] text-[#075985] border-[#1E293B]' };
    case 'conjugation':
      return { label: 'Chia thể', style: 'bg-[#FEF3C7] text-[#92400E] border-[#1E293B]' };
    case 'vocab':
      return { label: 'Từ vựng', style: 'bg-[#F3E8FF] text-[#6B21A8] border-[#1E293B]' };
    case 'keigo':
      return { label: 'Kính ngữ', style: 'bg-[#FFE4E6] text-[#9F1239] border-[#1E293B]' };
    case 'orthography':
      return { label: 'Chính tả / Dấu câu', style: 'bg-[#FBF2D5] text-[#57534E] border-[#1E293B]' };
    case 'naturalness':
    default:
      return { label: 'Độ tự nhiên', style: 'bg-[#D1FAE5] text-[#065F46] border-[#1E293B]' };
  }
}

function getScoreBadgeStyle(score: number): { bg: string; label: string } {
  if (score >= 85) return { bg: 'bg-[#D1FAE5] text-[#065F46]', label: 'Rất tự nhiên' };
  if (score >= 65) return { bg: 'bg-[#FEF3C7] text-[#92400E]', label: 'Khá tốt' };
  return { bg: 'bg-[#FEE2E2] text-[#991B1B]', label: 'Cần cải thiện' };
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

interface WritingResultSectionProps {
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

const WritingResultSection = memo(function WritingResultSection({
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
    void navigator.clipboard?.writeText(result.correctedText).then(() => {
      setCopiedCorrected(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedCorrected(false);
      }, 1800);
    });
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
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE8D5] pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={`flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl border-[1.5px] border-[#1E293B] shadow-[2px_2px_0_#1E293B] ${scoreMeta.bg}`}
          >
            <span className="text-2xl font-extrabold leading-none">{result.score}</span>
            <span className="text-[10px] font-extrabold">/100</span>
          </div>
          <div className="min-w-0">
            <div className="text-base font-extrabold text-[#1E293B]">{scoreMeta.label}</div>
            <div className="mt-0.5 text-xs font-semibold text-[#57534E]">
              Phát hiện {result.diffs.length} điểm cần chỉnh sửa · Trình độ {gradedLevel}
            </div>
          </div>
        </div>

        {result.cached && (
          <span className="inline-flex items-center gap-1 rounded-full border border-[#059669] bg-[#D1FAE5] px-2.5 py-1 text-[11px] font-extrabold text-[#065F46]">
            <Database className="h-3 w-3 shrink-0" />
            Đã lấy từ bộ nhớ đệm (không tốn lượt)
          </span>
        )}
      </div>

      {/* Side-by-side Original vs Corrected */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-3.5 sm:p-4">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#57534E]">
            Bản gốc của bạn
          </div>
          <p className="mt-2 break-words whitespace-pre-wrap text-sm font-semibold leading-relaxed text-[#57534E]">
            {result.originalText}
          </p>
        </div>

        <div className="min-w-0 rounded-xl border-[1.5px] border-[#059669] bg-[#D1FAE5]/35 p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#065F46]">
              Bản đã sửa tự nhiên
            </span>
            <button
              type="button"
              onClick={handleCopyCorrected}
              className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-[#1E293B]/30 bg-white px-2.5 py-1 text-[11px] font-bold text-[#1E293B] transition-colors duration-150 hover:bg-[#FACC15] sm:min-h-0 sm:px-2 sm:py-0.5"
            >
              {copiedCorrected ? (
                <Check className="h-3 w-3 text-[#059669]" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copiedCorrected ? 'Đã chép' : 'Chép'}
            </button>
          </div>
          <div className="mt-2 break-words whitespace-pre-wrap text-sm font-bold leading-relaxed text-[#1E293B]">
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
        <h3 className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-[#57534E]">
          Chi tiết các lỗi &amp; lý do sửa ({result.diffs.length})
        </h3>
        {result.diffs.length === 0 ? (
          <div className="rounded-xl border border-[#059669]/40 bg-[#D1FAE5]/40 px-4 py-3 text-xs font-bold text-[#065F46]">
            Tuyệt vời! Câu văn của bạn rất chuẩn xác và tự nhiên, không phát hiện lỗi ngữ pháp đáng kể.
          </div>
        ) : (
          <div className="space-y-2.5">
            {result.diffs.map((diff, idx) => {
              const cat = getDiffCategoryMeta(diff.category);
              return (
                <div
                  key={idx}
                  className="kf-cv-row min-w-0 rounded-xl border-[1.25px] border-[#1E293B] bg-white p-3.5"
                >
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${cat.style}`}
                    >
                      {cat.label}
                    </span>
                    <span className="break-words rounded-md bg-[#FEE2E2] px-2 py-0.5 text-xs font-bold text-[#DC2626] line-through">
                      {diff.original}
                    </span>
                    <span className="text-xs font-extrabold text-[#57534E]">→</span>
                    <span className="break-words rounded-md bg-[#D1FAE5] px-2 py-0.5 text-xs font-extrabold text-[#065F46]">
                      {diff.corrected}
                    </span>
                  </div>
                  <p className="mt-2 break-words text-xs font-medium leading-relaxed text-[#57534E]">
                    {diff.reasonVi}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Overall Feedback */}
      <div className="rounded-xl border-[1.5px] border-[#1E293B] bg-[#FEF9E7] p-4">
        <div className="text-xs font-extrabold uppercase tracking-wider text-[#92400E]">
          Nhận xét tổng quan
        </div>
        <p className="mt-1.5 break-words text-sm font-medium leading-relaxed text-[#1E293B]">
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
              ? 'border-[#059669] bg-[#D1FAE5] text-[#065F46]'
              : 'kf-btn-outline'
          }`}
        >
          {isSaved ? (
            <Check className="h-3.5 w-3.5 text-[#059669]" />
          ) : (
            <BookMarked className="h-3.5 w-3.5 text-[#92400E]" />
          )}
          {isSaved ? 'Đã lưu câu vào SRS' : 'Lưu câu đã sửa vào SRS'}
        </button>
      </div>
    </div>
  );
});

interface ExplainResultSectionProps {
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

const ExplainResultSection = memo(function ExplainResultSection({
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
        <span className="min-w-0 text-xs font-extrabold uppercase tracking-wider text-[#57534E]">
          Phân tích câu (bấm vào từ để tra &amp; lưu SRS)
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {result.cached && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#059669] bg-[#D1FAE5] px-2.5 py-0.5 text-[11px] font-extrabold text-[#065F46]">
              <Database className="h-3 w-3 shrink-0" />
              Đã lấy từ bộ nhớ đệm (không tốn lượt)
            </span>
          )}
          <button
            type="button"
            onClick={() => speakJapaneseText(result.sentence)}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FCF9F0] px-2.5 py-1 text-[11px] font-extrabold text-[#1E293B] transition-colors duration-150 hover:bg-[#FACC15] sm:min-h-0"
          >
            <Volume2 className="h-3.5 w-3.5" />
            Đọc câu
          </button>
        </div>
      </div>

      {/* Furigana Sentence Box */}
      <div className="break-words rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-3.5 text-base font-bold leading-relaxed text-[#1E293B] sm:p-4 sm:text-lg">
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
      <div className="rounded-xl border-[1.5px] border-[#1E293B] bg-[#E0F2FE]/55 p-4">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#075985]">
          Dịch nghĩa tiếng Việt
        </div>
        <p className="mt-1 break-words text-sm font-bold leading-relaxed text-[#1E293B]">
          {result.translationVi}
        </p>
      </div>

      {/* Grammar Points */}
      <div>
        <h3 className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-[#57534E]">
          Điểm ngữ pháp nổi bật ({result.grammarPoints.length})
        </h3>
        {result.grammarPoints.length === 0 ? (
          <p className="rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-3 text-xs text-[#57534E]">
            Câu sử dụng cấu trúc cơ bản.
          </p>
        ) : (
          <div className="space-y-2.5">
            {result.grammarPoints.map((gp, idx) => (
              <div
                key={`${gp.pattern}-${idx}`}
                className="kf-cv-row min-w-0 rounded-xl border-[1.25px] border-[#1E293B] bg-white p-3.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="break-words rounded-lg border border-[#1E293B] bg-[#FACC15] px-2.5 py-0.5 text-xs font-extrabold text-[#1E293B]">
                    {gp.pattern}
                  </span>
                  <span className="break-words text-sm font-extrabold text-[#1E293B]">
                    {gp.meaningVi}
                  </span>
                </div>
                <p className="mt-1.5 break-words text-xs font-medium leading-relaxed text-[#57534E]">
                  {gp.roleVi}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Nuance Box */}
      {result.nuanceVi && (
        <div className="rounded-xl border-[1.5px] border-[#1E293B] bg-[#FEF9E7] p-4">
          <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#92400E]">
            <Lightbulb className="h-4 w-4 shrink-0" />
            Sắc thái &amp; Ngữ dụng
          </div>
          <p className="mt-1.5 break-words text-sm font-medium leading-relaxed text-[#1E293B]">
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
              ? 'border-[#059669] bg-[#D1FAE5] text-[#065F46]'
              : 'kf-btn-outline'
          }`}
        >
          {isSaved ? (
            <Check className="h-3.5 w-3.5 text-[#059669]" />
          ) : (
            <BookMarked className="h-3.5 w-3.5 text-[#92400E]" />
          )}
          {isSaved ? 'Đã lưu câu vào SRS' : 'Lưu câu & nghĩa vào SRS'}
        </button>
      </div>
    </div>
  );
});

function AiTutorContent() {
  const { user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const writingIme = useImeGuard();
  const explainIme = useImeGuard();

  const tabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<AiTab>(() =>
    tabParam === 'explain' ? 'explain' : 'writing',
  );
  const [furiganaMode, setFuriganaMode] = useState<FuriganaMode>(
    user?.furiganaMode || 'above_level',
  );
  const [selectedWord, setSelectedWord] = useState<SelectedReadingWord | null>(null);
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);
  const [savedSentenceKeys, setSavedSentenceKeys] = useState<Record<string, 'added' | 'exists'>>(
    {},
  );

  // Sync URL query param (?tab=explain, ?tab=writing, or redirect ?tab=roleplay)
  useEffect(() => {
    if (tabParam === 'roleplay') {
      router.replace('/reading?tab=roleplay');
      return;
    }
    if (tabParam === 'explain') {
      setActiveTab('explain');
    } else {
      setActiveTab('writing');
    }
  }, [tabParam, router]);

  // Sync user's preferred furigana mode once loaded
  useEffect(() => {
    if (user?.furiganaMode) {
      setFuriganaMode(user.furiganaMode);
    }
  }, [user?.furiganaMode]);

  function handleSelectTab(tab: AiTab) {
    setActiveTab(tab);
    setSelectedWord(null);
    router.replace(tab === 'explain' ? '/ai?tab=explain' : '/ai', { scroll: false });
  }

  // ======================================================
  // Shared Query: Daily AI Quota & Mode
  // ======================================================
  const quotaQuery = useQuery({
    queryKey: ['ai', 'quota'],
    queryFn: () => aiApi.getQuota(),
  });

  const quota = quotaQuery.data;

  // ======================================================
  // Save Whole Sentence / Phrase to SRS (1-click)
  // ======================================================
  const saveSentenceToSrsMutation = useMutation({
    mutationFn: async (payload: {
      key: string;
      frontText: string;
      reading?: string;
      meaningVi: string;
      contextSentence?: string;
      tags?: string[];
    }) => {
      try {
        await srsApi.createCard({
          sourceType: 'custom',
          frontText: payload.frontText,
          reading: payload.reading,
          meaningVi: payload.meaningVi,
          contextSentence: payload.contextSentence,
          tags: payload.tags ?? ['ai-tutor'],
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
      setSavedSentenceKeys((prev) => ({ ...prev, [res.key]: res.status }));
      setGlobalNotice(
        res.status === 'added'
          ? `Đã lưu "${res.label.slice(0, 36)}${res.label.length > 36 ? '…' : ''}" vào bộ thẻ FSRS-5!`
          : 'Nội dung này đã có trong bộ thẻ SRS của bạn.',
      );
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setGlobalNotice(err instanceof ApiError ? err.message : 'Không thể lưu thẻ vào SRS.');
    },
  });

  // ======================================================
  // Tab 1: Writing Lab State (Chấm bài viết)
  // ======================================================
  const [writingLevel, setWritingLevel] = useState<JlptLevel>(user?.currentLevel || 'N4');
  const [writingTopic, setWritingTopic] = useState('');
  const [writingText, setWritingText] = useState('');
  const [writingResult, setWritingResult] = useState<AiWritingGradeResponseDto | null>(null);
  const [writingGradedLevel, setWritingGradedLevel] = useState<JlptLevel>(user?.currentLevel || 'N4');
  const [writingResultSeq, setWritingResultSeq] = useState(0);
  const [writingError, setWritingError] = useState<string | null>(null);

  const writingMutation = useMutation({
    mutationFn: () =>
      aiApi.gradeWriting({
        text: writingText.trim(),
        jlptLevel: writingLevel,
        topic: writingTopic.trim() || undefined,
      }),
    onSuccess: (res) => {
      setWritingError(null);
      setWritingResult(res);
      setWritingGradedLevel(writingLevel);
      setWritingResultSeq((n) => n + 1);
      if (res.quota) {
        queryClient.setQueryData(['ai', 'quota'], res.quota);
      } else {
        void queryClient.invalidateQueries({ queryKey: ['ai', 'quota'] });
      }
    },
    onError: (err) => {
      setWritingError(
        err instanceof ApiError ? err.message : 'Không thể chấm bài viết lúc này. Vui lòng thử lại.',
      );
    },
  });

  function handleWritingSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (writingIme.isComposing) return;
    if (!writingText.trim()) {
      setWritingError('Vui lòng nhập đoạn văn tiếng Nhật bạn muốn chấm chữa.');
      return;
    }
    writingMutation.mutate();
  }

  // ======================================================
  // Tab 2: Sentence Explainer State (Giải thích câu khó)
  // ======================================================
  const [explainLevel, setExplainLevel] = useState<JlptLevel>(user?.currentLevel || 'N3');
  const [explainSentence, setExplainSentence] = useState('');
  const [explainContext, setExplainContext] = useState('');
  const [explainResult, setExplainResult] = useState<AiExplainResponseDto | null>(null);
  const [explainResultSeq, setExplainResultSeq] = useState(0);
  const [explainError, setExplainError] = useState<string | null>(null);

  const explainMutation = useMutation({
    mutationFn: () =>
      aiApi.explainSentence({
        sentence: explainSentence.trim(),
        jlptLevel: explainLevel,
        context: explainContext.trim() || undefined,
      }),
    onSuccess: (res) => {
      setExplainError(null);
      setExplainResult(res);
      setExplainResultSeq((n) => n + 1);
      if (res.quota) {
        queryClient.setQueryData(['ai', 'quota'], res.quota);
      } else {
        void queryClient.invalidateQueries({ queryKey: ['ai', 'quota'] });
      }
    },
    onError: (err) => {
      setExplainError(
        err instanceof ApiError
          ? err.message
          : 'Không thể giải thích câu tiếng Nhật lúc này. Vui lòng thử lại.',
      );
    },
  });

  function handleExplainSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (explainIme.isComposing) return;
    if (!explainSentence.trim()) {
      setExplainError('Vui lòng dán câu tiếng Nhật cần phân tích.');
      return;
    }
    explainMutation.mutate();
  }

  const writingSaveKey = writingResult ? `writing-${writingResult.correctedText.slice(0, 40)}` : '';
  const writingSaved = writingSaveKey ? Boolean(savedSentenceKeys[writingSaveKey]) : false;

  const explainSaveKey = explainResult ? `explain-${explainResult.sentence.slice(0, 40)}` : '';
  const explainSaved = explainSaveKey ? Boolean(savedSentenceKeys[explainSaveKey]) : false;

  // Refs for referentially stable callbacks into React.memo result sections
  const writingResultRef = useRef(writingResult);
  writingResultRef.current = writingResult;
  const writingTopicRef = useRef(writingTopic);
  writingTopicRef.current = writingTopic;
  const writingGradedLevelRef = useRef(writingGradedLevel);
  writingGradedLevelRef.current = writingGradedLevel;
  const explainResultRef = useRef(explainResult);
  explainResultRef.current = explainResult;
  const explainLevelRef = useRef(explainLevel);
  explainLevelRef.current = explainLevel;
  const saveSrsMutateRef = useRef(saveSentenceToSrsMutation.mutate);
  saveSrsMutateRef.current = saveSentenceToSrsMutation.mutate;

  const handleSelectWord = useCallback((word: SelectedReadingWord) => {
    setSelectedWord(word);
  }, []);

  const handleSaveWritingToSrs = useCallback(() => {
    const res = writingResultRef.current;
    if (!res) return;
    const key = `writing-${res.correctedText.slice(0, 40)}`;
    saveSrsMutateRef.current({
      key,
      frontText: res.correctedText,
      meaningVi: writingTopicRef.current.trim() || res.overallFeedbackVi.slice(0, 140),
      contextSentence: res.correctedText,
      tags: ['ai-writing', writingGradedLevelRef.current],
    });
  }, []);

  const handleSaveExplainToSrs = useCallback(() => {
    const res = explainResultRef.current;
    if (!res) return;
    const key = `explain-${res.sentence.slice(0, 40)}`;
    saveSrsMutateRef.current({
      key,
      frontText: res.sentence,
      meaningVi: res.translationVi,
      contextSentence: res.sentence,
      tags: ['ai-explain', explainLevelRef.current],
    });
  }, []);

  const userLevel = user?.currentLevel || 'N5';
  const writingSelectedTokenSurface =
    writingResult && selectedWord?.sentenceText === writingResult.correctedText
      ? selectedWord.token.surface
      : null;
  const explainSelectedTokenSurface =
    explainResult && selectedWord?.sentenceText === explainResult.sentence
      ? selectedWord.token.surface
      : null;

  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B]">
      <AppNavbar />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-7">
        {/* Top Hero & Quota Banner */}
        <section className="kf-card kf-shadow mb-6 bg-[#FBF2D5] p-4 sm:p-6">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-[#FACC15] px-3 py-0.5 text-xs font-extrabold text-[#1E293B]">
                  <Bot className="h-3.5 w-3.5 shrink-0" />
                  <span>KotoFlow AI Tutor Studio</span>
                </span>
                {quota?.aiMode === 'live' ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#059669] bg-[#D1FAE5] px-2.5 py-0.5 text-[11px] font-extrabold text-[#065F46]">
                    <Sparkles className="h-3 w-3 shrink-0" />
                    AI Live
                  </span>
                ) : (
                  <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#1E293B] bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-[#92400E]">
                    <Sparkles className="h-3 w-3 shrink-0" />
                    <span>Chế độ Demo (SudachiPy nội bộ)</span>
                  </span>
                )}
                <Link
                  href="/reading?tab=roleplay"
                  className="inline-flex min-h-[34px] max-w-full items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-[#E0F2FE] px-3 py-1 text-[11px] font-extrabold text-[#075985] shadow-[2px_2px_0_#1E293B] transition-[transform,background-color] duration-150 hover:-translate-y-0.5 hover:bg-[#BAE6FD] sm:min-h-0 sm:py-0.5"
                >
                  <Headphones className="h-3 w-3 shrink-0" />
                  <span>Hội thoại nhập vai → Đọc &amp; Shadowing</span>
                </Link>
              </div>
              <h1 className="mt-2.5 break-words text-xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl">
                Gia sư AI Tiếng Nhật N5–N2
              </h1>
              <p className="mt-1 text-sm text-[#57534E]">
                Chấm sửa bài viết chi tiết theo chuẩn JLPT và giải phẫu ngữ pháp, sắc thái mọi câu tiếng Nhật khó.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
              {/* Furigana quick toggle */}
              <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border-[1.5px] border-[#1E293B] bg-white p-1">
                <span className="px-2 text-[11px] font-extrabold text-[#57534E]">Furigana</span>
                {FURIGANA_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setFuriganaMode(opt.value)}
                    className={`min-h-[34px] rounded-lg px-2 py-1 text-[11px] font-extrabold transition-colors duration-150 sm:min-h-0 ${
                      furiganaMode === opt.value
                        ? 'bg-[#1E293B] text-white'
                        : 'text-[#57534E] hover:bg-[#FBF2D5] hover:text-[#1E293B]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Daily Quota Pill */}
              <div className="inline-flex min-w-[168px] max-w-full items-center gap-2 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 py-2 text-xs font-extrabold tabular-nums text-[#1E293B] shadow-[2px_2px_0_#1E293B] sm:px-3.5">
                <Sparkles className="h-4 w-4 shrink-0 text-[#B45309]" />
                {quotaQuery.isLoading ? (
                  <span>Đang kiểm tra lượt...</span>
                ) : (
                  <span>
                    Còn{' '}
                    <strong
                      className={
                        (quota?.remaining ?? 0) <= 3 ? 'text-[#DC2626]' : 'text-[#065F46]'
                      }
                    >
                      {quota?.remaining ?? 0}/{quota?.dailyLimit ?? 20}
                    </strong>{' '}
                    lượt hôm nay
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Redirect hint if user landed via legacy ?tab=roleplay link */}
        {tabParam === 'roleplay' && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border-[1.5px] border-[#1E293B] bg-[#E0F2FE] px-4 py-3 text-sm font-bold text-[#075985]">
            <span className="flex min-w-0 items-center gap-2">
              <Headphones className="h-4 w-4 shrink-0" />
              <span>
                Hội thoại nhập vai đã được chuyển sang khu vực Đọc &amp; Shadowing để luyện nghe mẫu và nhại giọng trực tiếp.
              </span>
            </span>
            <Link
              href="/reading?tab=roleplay"
              className="inline-flex min-h-[36px] items-center rounded-lg border-[1.25px] border-[#1E293B] bg-white px-3 py-1 text-xs font-extrabold text-[#1E293B] hover:bg-[#FACC15]"
            >
              Mở ngay →
            </Link>
          </div>
        )}

        {/* Global Toast Notice */}
        {globalNotice && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] px-3.5 py-2.5 text-sm font-bold text-[#065F46] sm:px-4">
            <span className="flex min-w-0 flex-1 items-center gap-2 break-words">
              <Check className="h-4 w-4 shrink-0" />
              <span>{globalNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setGlobalNotice(null)}
              className="min-h-[32px] shrink-0 px-1 text-xs underline"
            >
              Đóng
            </button>
          </div>
        )}

        {/* 2 Main Tabs — Balanced 50/50 Grid on Mobile & Desktop */}
        <div className="mb-6 grid grid-cols-2 gap-2.5 sm:gap-3">
          {(
            [
              {
                id: 'writing',
                label: 'Chấm bài viết',
                desc: 'Thang điểm 0–100 · Sửa lỗi trợ từ, chia thể & kính ngữ',
                icon: PenLine,
              },
              {
                id: 'explain',
                label: 'Giải thích câu khó',
                desc: 'Tách từ Furigana · Ngữ pháp · Sắc thái & dịch Việt',
                icon: Languages,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={`flex min-h-[68px] min-w-0 flex-col items-start gap-2 rounded-2xl border-[1.5px] border-[#1E293B] p-3 text-left transition-[transform,background-color,color,box-shadow] duration-150 sm:min-h-0 sm:flex-row sm:items-center sm:gap-3.5 sm:px-4 sm:py-3.5 ${
                  active
                    ? 'bg-[#1E293B] text-white shadow-[3px_3px_0_#FACC15]'
                    : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7]'
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-[1.25px] sm:h-10 sm:w-10 ${
                    active
                      ? 'border-[#FACC15] bg-[#FACC15] text-[#1E293B]'
                      : 'border-[#1E293B] bg-[#FBF2D5] text-[#1E293B]'
                  }`}
                >
                  <Icon className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                </span>
                <div className="min-w-0 w-full">
                  <div className="text-xs font-extrabold leading-snug sm:truncate sm:text-sm">
                    {tab.label}
                  </div>
                  <div
                    className={`mt-0.5 line-clamp-2 text-[11px] font-semibold leading-snug sm:mt-0 sm:truncate sm:text-xs ${
                      active ? 'text-[#CBD5E1]' : 'text-[#57534E]'
                    }`}
                  >
                    {tab.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* ======================================================
            TAB 1: CHẤM BÀI VIẾT (WRITING LAB)
           ====================================================== */}
        {activeTab === 'writing' && (
          <div className="grid grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-[1fr_1.1fr]">
            {/* Left Form */}
            <section className="kf-card kf-shadow min-w-0 p-4 sm:p-6">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B] sm:text-lg">
                <PenLine className="h-5 w-5 shrink-0 text-[#92400E]" />
                <span>Gửi đoạn văn tiếng Nhật để chấm chữa</span>
              </h2>
              <p className="mt-1 text-xs font-medium text-[#57534E]">
                AI sẽ chấm thang điểm 0–100, viết lại tự nhiên hơn theo cấp độ JLPT và liệt kê từng lỗi trợ từ, chia thể, kính ngữ.
              </p>

              {/* Quick sample buttons */}
              <div className="mt-4 flex flex-wrap gap-2">
                {WRITING_SAMPLES.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => {
                      setWritingLevel(sample.level);
                      setWritingTopic(sample.topic);
                      setWritingText(sample.text);
                      setWritingError(null);
                    }}
                    className="min-h-[34px] rounded-full border border-[#1E293B]/35 bg-[#FCF9F0] px-3 py-1 text-[11px] font-bold text-[#1E293B] hover:border-[#1E293B] hover:bg-[#FACC15] sm:min-h-0"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleWritingSubmit} className="mt-5 space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-extrabold uppercase tracking-wider text-[#57534E]">
                    Cấp độ JLPT mục tiêu
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {JLPT_LEVELS.map((lv) => (
                      <button
                        key={lv}
                        type="button"
                        onClick={() => setWritingLevel(lv)}
                        className={`min-h-[42px] rounded-xl border-[1.5px] border-[#1E293B] py-2 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 sm:min-h-[38px] ${
                          writingLevel === lv
                            ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15]'
                            : 'bg-white text-[#1E293B] hover:bg-[#FBF2D5]'
                        }`}
                      >
                        {lv}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="writingTopic"
                    className="mb-1.5 block text-xs font-extrabold text-[#1E293B]"
                  >
                    Chủ đề / Ngữ cảnh (tùy chọn)
                  </label>
                  <input
                    id="writingTopic"
                    type="text"
                    maxLength={200}
                    value={writingTopic}
                    onChange={(e) => setWritingTopic(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && writingIme.isEventComposing(e)) {
                        e.preventDefault();
                      }
                    }}
                    {...writingIme.imeProps}
                    placeholder="VD: Email xin nghỉ phép, Nhật ký cuối tuần, Báo cáo dự án..."
                    className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] px-3.5 py-2.5 text-base font-medium text-[#1E293B] outline-none focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor="writingText"
                      className="text-xs font-extrabold text-[#1E293B]"
                    >
                      Đoạn văn tiếng Nhật *
                    </label>
                    <span className="shrink-0 text-[11px] font-bold text-[#57534E]">
                      {writingText.length}/2000 ký tự
                    </span>
                  </div>
                  <textarea
                    id="writingText"
                    rows={7}
                    maxLength={2000}
                    value={writingText}
                    onChange={(e) => setWritingText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && writingIme.isEventComposing(e)) {
                        e.preventDefault();
                      }
                    }}
                    {...writingIme.imeProps}
                    placeholder="Viết đoạn văn tiếng Nhật của bạn tại đây..."
                    className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-3.5 text-base font-medium leading-relaxed text-[#1E293B] outline-none focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
                  />
                </div>

                {writingError && (
                  <div
                    role="alert"
                    className="break-words rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B]"
                  >
                    {writingError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={writingMutation.isPending || !writingText.trim()}
                  className="kf-btn-ink flex min-h-[46px] w-full items-center justify-center gap-2 py-3 text-sm font-extrabold disabled:opacity-55"
                >
                  {writingMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Đang phân tích &amp; chấm điểm...
                    </>
                  ) : (
                    <>
                      <Wand2 className="h-4 w-4" />
                      Chấm bài viết ngay
                    </>
                  )}
                </button>
              </form>
            </section>

            {/* Right Results Panel */}
            <section className="min-w-0 space-y-4">
              {!writingResult ? (
                <div className="kf-card kf-shadow flex min-h-[240px] flex-col items-center justify-center p-6 text-center sm:min-h-[380px] sm:p-8">
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl border-[1.5px] border-dashed border-[#1E293B]/35 bg-[#FCF9F0] text-3xl font-extrabold text-[#A8A29E]">
                    添
                  </div>
                  <h3 className="mt-4 text-base font-extrabold text-[#1E293B]">
                    Kết quả chấm chữa sẽ hiển thị tại đây
                  </h3>
                  <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[#57534E]">
                    Nhập đoạn văn tiếng Nhật hoặc chọn một bài mẫu bên trái để xem điểm tự nhiên, bản sửa hoàn chỉnh và giải thích chi tiết từng lỗi.
                  </p>
                </div>
              ) : (
                <WritingResultSection
                  result={writingResult}
                  resultKey={writingResultSeq}
                  gradedLevel={writingGradedLevel}
                  furiganaMode={furiganaMode}
                  userLevel={userLevel}
                  selectedTokenSurface={writingSelectedTokenSurface}
                  isSaved={writingSaved}
                  isSavingSrs={saveSentenceToSrsMutation.isPending}
                  onSelectWord={handleSelectWord}
                  onSaveToSrs={handleSaveWritingToSrs}
                />
              )}

              {selectedWord && (
                <ReadingWordLookupPanel
                  selected={selectedWord}
                  onClose={() => setSelectedWord(null)}
                  onSavedToSrs={(lemma) =>
                    setGlobalNotice(`Đã lưu từ "${lemma}" từ Writing Lab vào FSRS-5!`)
                  }
                />
              )}
            </section>
          </div>
        )}

        {/* ======================================================
            TAB 2: GIẢI THÍCH CÂU KHÓ
           ====================================================== */}
        {activeTab === 'explain' && (
          <div className="grid grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-[1fr_1.15fr]">
            {/* Left Form */}
            <section className="kf-card kf-shadow min-w-0 p-4 sm:p-6">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B] sm:text-lg">
                <Languages className="h-5 w-5 shrink-0 text-[#0369A1]" />
                <span>Giải phẫu ngữ pháp &amp; sắc thái câu tiếng Nhật</span>
              </h2>
              <p className="mt-1 text-xs font-medium text-[#57534E]">
                Dán bất kỳ câu tiếng Nhật nào để xem tách từ SudachiPy + Furigana, bản dịch tiếng Việt, các cấu trúc ngữ pháp và sắc thái sử dụng.
              </p>

              {/* Quick sample sentences */}
              <div className="mt-4 flex flex-wrap gap-2">
                {EXPLAIN_SAMPLES.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => {
                      setExplainLevel(sample.level);
                      setExplainSentence(sample.sentence);
                      setExplainContext(sample.context || '');
                      setExplainError(null);
                    }}
                    className="min-h-[34px] rounded-full border border-[#1E293B]/35 bg-[#FCF9F0] px-3 py-1 text-[11px] font-bold text-[#1E293B] hover:border-[#1E293B] hover:bg-[#FACC15] sm:min-h-0"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleExplainSubmit} className="mt-5 space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-extrabold uppercase tracking-wider text-[#57534E]">
                    Trình độ giải thích
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {JLPT_LEVELS.map((lv) => (
                      <button
                        key={lv}
                        type="button"
                        onClick={() => setExplainLevel(lv)}
                        className={`min-h-[42px] rounded-xl border-[1.5px] border-[#1E293B] py-2 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 sm:min-h-[38px] ${
                          explainLevel === lv
                            ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15]'
                            : 'bg-white text-[#1E293B] hover:bg-[#FBF2D5]'
                        }`}
                      >
                        {lv}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor="explainSentence"
                      className="text-xs font-extrabold text-[#1E293B]"
                    >
                      Câu tiếng Nhật cần giải thích *
                    </label>
                    <span className="shrink-0 text-[11px] font-bold text-[#57534E]">
                      {explainSentence.length}/500 ký tự
                    </span>
                  </div>
                  <textarea
                    id="explainSentence"
                    rows={4}
                    maxLength={500}
                    value={explainSentence}
                    onChange={(e) => setExplainSentence(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && explainIme.isEventComposing(e)) {
                        e.preventDefault();
                      }
                    }}
                    {...explainIme.imeProps}
                    placeholder="VD: 大雨が降っているにもかかわらず、多くの参加者が到着した。"
                    className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-3.5 text-base font-semibold leading-relaxed text-[#1E293B] outline-none focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="explainContext"
                    className="mb-1.5 block text-xs font-extrabold text-[#1E293B]"
                  >
                    Ngữ cảnh đi kèm (tùy chọn)
                  </label>
                  <input
                    id="explainContext"
                    type="text"
                    maxLength={500}
                    value={explainContext}
                    onChange={(e) => setExplainContext(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && explainIme.isEventComposing(e)) {
                        e.preventDefault();
                      }
                    }}
                    {...explainIme.imeProps}
                    placeholder="VD: Câu trích từ đề đọc hiểu JLPT N2 hoặc hội thoại công ty..."
                    className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] px-3.5 py-2.5 text-base font-medium text-[#1E293B] outline-none focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
                  />
                </div>

                {explainError && (
                  <div
                    role="alert"
                    className="break-words rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B]"
                  >
                    {explainError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={explainMutation.isPending || !explainSentence.trim()}
                  className="kf-btn-ink flex min-h-[46px] w-full items-center justify-center gap-2 py-3 text-sm font-extrabold disabled:opacity-55"
                >
                  {explainMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Đang phân tích cấu trúc câu...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Giải thích câu này
                    </>
                  )}
                </button>
              </form>
            </section>

            {/* Right Explain Output */}
            <section className="min-w-0 space-y-4">
              {!explainResult ? (
                <div className="kf-card kf-shadow flex min-h-[240px] flex-col items-center justify-center p-6 text-center sm:min-h-[380px] sm:p-8">
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl border-[1.5px] border-dashed border-[#1E293B]/35 bg-[#FCF9F0] text-3xl font-extrabold text-[#A8A29E]">
                    解
                  </div>
                  <h3 className="mt-4 text-base font-extrabold text-[#1E293B]">
                    Phân tích ngữ pháp &amp; Furigana sẽ xuất hiện ở đây
                  </h3>
                  <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[#57534E]">
                    Các câu đã từng giải thích sẽ được lưu trong bộ nhớ đệm Redis để trả lời tức thì và không tốn lượt AI của bạn.
                  </p>
                </div>
              ) : (
                <ExplainResultSection
                  result={explainResult}
                  resultKey={explainResultSeq}
                  furiganaMode={furiganaMode}
                  userLevel={userLevel}
                  selectedTokenSurface={explainSelectedTokenSurface}
                  isSaved={explainSaved}
                  isSavingSrs={saveSentenceToSrsMutation.isPending}
                  onSelectWord={handleSelectWord}
                  onSaveToSrs={handleSaveExplainToSrs}
                />
              )}

              {selectedWord && (
                <ReadingWordLookupPanel
                  selected={selectedWord}
                  onClose={() => setSelectedWord(null)}
                  onSavedToSrs={(lemma) =>
                    setGlobalNotice(`Đã lưu từ "${lemma}" vào bộ thẻ FSRS-5!`)
                  }
                />
              )}
            </section>
          </div>
        )}
        {/* Calm Butter-Cream Demo Mode Notice (below 2-tab workspace to prevent above-the-fold CLS) */}
        {quota?.aiMode === 'demo_mock' && (
          <div className="mt-6 flex items-start gap-2.5 rounded-xl border-[1.5px] border-[#D97706]/50 bg-[#FEF9E7] px-3.5 py-2.5 text-xs font-semibold leading-relaxed text-[#78350F] sm:px-4 sm:py-3">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
            <span className="min-w-0 break-words">
              Đang chạy chế độ Demo (SudachiPy nội bộ) — khi bạn thêm{' '}
              <code className="break-all rounded border border-[#D97706]/30 bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#1E293B]">
                DEEPSEEK_API_KEY
              </code>{' '}
              hoặc{' '}
              <code className="break-all rounded border border-[#D97706]/30 bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#1E293B]">
                GEMINI_API_KEY
              </code>{' '}
              vào{' '}
              <code className="break-all rounded border border-[#D97706]/30 bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#1E293B]">
                apps/ai-nlp/.env
              </code>{' '}
              — AI thật sẽ tự kích hoạt.
            </span>
          </div>
        )}
      </main>
    </div>
  );
}

function AiTutorFallback() {
  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B]">
      <AppNavbar />
      <main className="mx-auto max-w-6xl px-4 py-7 sm:px-6">
        <div className="kf-card kf-shadow h-36 animate-pulse bg-[#FBF2D5]" />
      </main>
    </div>
  );
}

export default function AiTutorPage() {
  return (
    <RequireAuth>
      <Suspense fallback={<AiTutorFallback />}>
        <AiTutorContent />
      </Suspense>
    </RequireAuth>
  );
}
