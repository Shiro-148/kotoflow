'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BookOpenText,
  CheckCircle2,
  Clock,
  FileText,
  Headphones,
  Loader2,
  MessageCircle,
  Mic,
  Sparkles,
  Volume2,
  Wand2,
} from 'lucide-react';
import { AppNavbar } from '@/components/app-navbar';
import { useAuth } from '@/components/auth-provider';
import {
  FuriganaToken,
  ReadingWordLookupPanel,
  type SelectedReadingWord,
} from '@/components/furigana-token';
import { JlptBadge } from '@/components/ui-helpers';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { ApiError, readingApi } from '@/lib/api';
import type {
  FuriganaMode,
  JlptLevel,
  ReadingAnalyzeResultDto,
  ReadingArticleSummaryDto,
} from '@/lib/types';

const JLPT_FILTERS = ['ALL', 'N5', 'N4', 'N3', 'N2'] as const;
const FORMAT_FILTERS = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'article', label: 'Bài đọc' },
  { key: 'dialogue', label: 'Hội thoại' },
] as const;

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

function levelBannerStyle(level: string): { bg: string; kanji: string } {
  switch (level) {
    case 'N5':
      return { bg: 'bg-[#D1FAE5] text-[#065F46]', kanji: '初' };
    case 'N4':
      return { bg: 'bg-[#E0F2FE] text-[#075985]', kanji: '話' };
    case 'N3':
      return { bg: 'bg-[#FEF3C7] text-[#92400E]', kanji: '読' };
    case 'N2':
      return { bg: 'bg-[#FFE4E6] text-[#9F1239]', kanji: '響' };
    default:
      return { bg: 'bg-[#FBF2D5] text-[#1E293B]', kanji: '文' };
  }
}

function formatDurationMinutes(totalSeconds: number): string {
  if (!totalSeconds || totalSeconds <= 0) return '0 phút';
  const mins = totalSeconds / 60;
  if (mins < 1) return `${totalSeconds} giây`;
  if (mins < 10) return `${mins.toFixed(1)} phút`;
  return `${Math.round(mins)} phút`;
}

export default function ReadingLibraryPage() {
  const { user, isAuthenticated } = useAuth();
  const { imeProps, isEventComposing } = useImeGuard();

  const [activeTab, setActiveTab] = useState<'library' | 'analyzer'>('library');
  const [levelFilter, setLevelFilter] = useState<(typeof JLPT_FILTERS)[number]>('ALL');
  const [formatFilter, setFormatFilter] = useState<'ALL' | 'article' | 'dialogue'>('ALL');

  // Custom Text Analyzer state
  const [customText, setCustomText] = useState('');
  const [targetLevel, setTargetLevel] = useState<JlptLevel>('N5');
  const [furiganaMode, setFuriganaMode] = useState<FuriganaMode>('above_level');
  const [analyzedResult, setAnalyzedResult] = useState<ReadingAnalyzeResultDto | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [selectedWord, setSelectedWord] = useState<SelectedReadingWord | null>(null);

  useEffect(() => {
    if (user?.currentLevel) {
      setTargetLevel(user.currentLevel);
    }
    if (user?.furiganaMode) {
      setFuriganaMode(user.furiganaMode);
    }
  }, [user?.currentLevel, user?.furiganaMode]);

  const articlesQuery = useQuery({
    queryKey: ['reading', 'articles', levelFilter, formatFilter],
    queryFn: () =>
      readingApi.getArticles({
        level: levelFilter === 'ALL' ? undefined : levelFilter,
        format: formatFilter === 'ALL' ? undefined : formatFilter,
      }),
  });

  const statsQuery = useQuery({
    queryKey: ['reading', 'shadowing-stats'],
    queryFn: () => readingApi.getShadowingStats(),
    enabled: isAuthenticated,
  });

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

  const articles: ReadingArticleSummaryDto[] = articlesQuery.data ?? [];
  const stats = statsQuery.data;

  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B]">
      <AppNavbar />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {/* Hero Header */}
        <section className="kf-card kf-shadow mb-6 bg-[#FBF2D5] p-6">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-[#FACC15] px-3 py-0.5 text-xs font-extrabold text-[#1E293B]">
                <Headphones className="h-3.5 w-3.5" />
                Smart Reading &amp; Shadowing Studio
              </span>
              <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl">
                Luyện Đọc Thông Minh &amp; Nhại Giọng (N5–N2)
              </h1>
              <p className="mt-1 max-w-2xl text-sm text-[#57534E]">
                Tự động gắn Furigana theo trình độ JLPT bằng SudachiPy, nghe đồng bộ từng câu ở 3 chế độ Shadowing, ghi âm đối chiếu A/B và lưu từ kèm câu ngữ cảnh vào FSRS-5.
              </p>
            </div>

            {/* Tab Switcher */}
            <div className="inline-flex self-start rounded-xl border-[1.5px] border-[#1E293B] bg-white p-1 shadow-[2px_2px_0_#1E293B]">
              <button
                type="button"
                onClick={() => setActiveTab('library')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold transition ${
                  activeTab === 'library'
                    ? 'bg-[#1E293B] text-white'
                    : 'text-[#57534E] hover:bg-[#FCF9F0] hover:text-[#1E293B]'
                }`}
              >
                <BookOpenText className="h-3.5 w-3.5" />
                Thư viện N5–N2
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('analyzer')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold transition ${
                  activeTab === 'analyzer'
                    ? 'bg-[#1E293B] text-white'
                    : 'text-[#57534E] hover:bg-[#FCF9F0] hover:text-[#1E293B]'
                }`}
              >
                <Wand2 className="h-3.5 w-3.5" />
                Phân tích văn bản tự dán
              </button>
            </div>
          </div>
        </section>

        {/* Washi & Ink Shadowing Stats Strip */}
        <section className="kf-card kf-shadow-bottom mb-7 grid divide-y-[1.5px] divide-[#E7E0CC] sm:grid-cols-3 sm:divide-x-[1.5px] sm:divide-y-0">
          <div className="flex items-center gap-4 p-4 sm:p-5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FEF6D8]">
              <Headphones className="h-5 w-5 text-[#1E293B]" />
            </div>
            <div>
              <div className="text-xs font-bold text-[#57534E]">Tổng phiên Shadowing</div>
              <div className="text-2xl font-extrabold text-[#1E293B]">
                {isAuthenticated ? (stats?.totalSessions ?? 0) : '—'}
                <span className="ml-1 text-xs font-bold text-[#57534E]">phiên</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 p-4 sm:p-5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#E0F2FE]">
              <Clock className="h-5 w-5 text-[#075985]" />
            </div>
            <div>
              <div className="text-xs font-bold text-[#57534E]">Tổng phút luyện</div>
              <div className="text-2xl font-extrabold text-[#1E293B]">
                {isAuthenticated
                  ? formatDurationMinutes(stats?.totalDurationSeconds ?? 0)
                  : '—'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 p-4 sm:p-5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5]">
              <Mic className="h-5 w-5 text-[#065F46]" />
            </div>
            <div>
              <div className="text-xs font-bold text-[#57534E]">Số câu đã nhại</div>
              <div className="text-2xl font-extrabold text-[#1E293B]">
                {isAuthenticated ? (stats?.totalSentencesPracticed ?? 0) : '—'}
                <span className="ml-1 text-xs font-bold text-[#57534E]">câu</span>
              </div>
            </div>
          </div>
        </section>

        {/* TAB 1: READING & SHADOWING LIBRARY */}
        {activeTab === 'library' && (
          <section>
            {/* Filter Bar */}
            <div className="mb-6 flex flex-col justify-between gap-3 rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-4 sm:flex-row sm:items-center">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-extrabold uppercase tracking-wider text-[#57534E]">
                  Cấp JLPT:
                </span>
                {JLPT_FILTERS.map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setLevelFilter(lvl)}
                    className={`rounded-xl border-[1.5px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition ${
                      levelFilter === lvl
                        ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15]'
                        : 'bg-[#FCF9F0] text-[#1E293B] hover:bg-[#FBF2D5]'
                    }`}
                  >
                    {lvl === 'ALL' ? 'Tất cả' : lvl}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-extrabold uppercase tracking-wider text-[#57534E]">
                  Định dạng:
                </span>
                {FORMAT_FILTERS.map((fmt) => (
                  <button
                    key={fmt.key}
                    type="button"
                    onClick={() => setFormatFilter(fmt.key)}
                    className={`rounded-xl border-[1.5px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition ${
                      formatFilter === fmt.key
                        ? 'bg-[#FACC15] text-[#1E293B] shadow-[2px_2px_0_#1E293B]'
                        : 'bg-white text-[#57534E] hover:bg-[#FCF9F0] hover:text-[#1E293B]'
                    }`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Article Cards Grid */}
            {articlesQuery.isLoading ? (
              <div className="grid gap-6 md:grid-cols-2">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-64 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white"
                  />
                ))}
              </div>
            ) : articlesQuery.error ? (
              <div className="kf-card p-8 text-center">
                <p className="text-base font-extrabold text-[#DC2626]">
                  Không thể tải danh sách bài đọc
                </p>
                <p className="mt-1 text-xs text-[#57534E]">
                  Hãy kiểm tra API NestJS đang chạy ở cổng 4000 và thử tải lại trang.
                </p>
              </div>
            ) : articles.length === 0 ? (
              <div className="kf-card p-10 text-center">
                <p className="text-base font-extrabold text-[#1E293B]">
                  Chưa có bài đọc phù hợp với bộ lọc hiện tại
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setLevelFilter('ALL');
                    setFormatFilter('ALL');
                  }}
                  className="kf-btn-outline mt-4 px-4 py-2 text-xs font-extrabold"
                >
                  Đặt lại bộ lọc
                </button>
              </div>
            ) : (
              <div className="grid gap-6 md:grid-cols-2">
                {articles.map((article) => {
                  const banner = levelBannerStyle(article.jlptLevel);
                  const isDialogue = article.contentFormat === 'dialogue';
                  const isCompleted = article.userProgress?.status === 'completed';
                  const shadowingCount = article.userProgress?.shadowingCount ?? 0;

                  return (
                    <article
                      key={article.id}
                      className="kf-card flex flex-col justify-between p-5 transition-transform duration-150 hover:-translate-y-1 hover:shadow-[4px_4px_0_#1E293B]"
                    >
                      <div>
                        {/* Editorial Top Banner */}
                        <div
                          className={`flex items-center justify-between rounded-xl border-[1.5px] border-[#1E293B] px-4 py-3 ${banner.bg}`}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <JlptBadge level={article.jlptLevel} prefix="JLPT " />
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#1E293B] bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-[#1E293B]">
                              {isDialogue ? (
                                <MessageCircle className="h-3 w-3 text-[#0369A1]" />
                              ) : (
                                <FileText className="h-3 w-3 text-[#92400E]" />
                              )}
                              {isDialogue ? 'Hội thoại' : 'Bài đọc'}
                            </span>
                            {isCompleted && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#065F46] bg-[#D1FAE5] px-2 py-0.5 text-[11px] font-extrabold text-[#065F46]">
                                <CheckCircle2 className="h-3 w-3" />
                                Đã hoàn thành
                              </span>
                            )}
                          </div>
                          <span className="text-3xl font-extrabold opacity-80">{banner.kanji}</span>
                        </div>

                        {/* Title & Metadata */}
                        <div className="mt-4">
                          <h2 className="text-xl font-extrabold leading-snug text-[#1E293B]">
                            {article.title}
                          </h2>
                          <p className="mt-1 text-sm font-semibold text-[#57534E]">
                            {article.titleVi}
                          </p>
                        </div>

                        {/* Indicators Row */}
                        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs font-bold text-[#57534E]">
                          <span className="rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-1">
                            Chủ đề: <strong className="text-[#1E293B]">{article.topic}</strong>
                          </span>
                          <span className="rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-1">
                            {article.wordCount} từ
                          </span>
                          {article.audioUrl && (
                            <span className="inline-flex items-center gap-1 rounded-lg border border-[#1E293B]/30 bg-[#FEF6D8] px-2.5 py-1 text-[#92400E]">
                              <Volume2 className="h-3.5 w-3.5" />
                              Audio Shadowing
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-1">
                            <Mic className="h-3.5 w-3.5 text-[#065F46]" />
                            {shadowingCount} phiên nhại
                          </span>
                        </div>
                      </div>

                      {/* Card Footer CTA */}
                      <div className="mt-5 flex items-center justify-between border-t border-[#EFE8D5] pt-4">
                        <Link
                          href={`/reading/${encodeURIComponent(article.id)}`}
                          className="kf-btn-ink inline-flex items-center gap-2 px-4 py-2 text-xs font-extrabold shadow-[2px_2px_0_#FACC15]"
                        >
                          <Headphones className="h-3.5 w-3.5" />
                          Đọc &amp; Shadowing
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                        {article.userProgress && article.userProgress.savedWordsCount > 0 && (
                          <span className="text-xs font-bold text-[#065F46]">
                            Đã lưu {article.userProgress.savedWordsCount} từ
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: CUSTOM JAPANESE TEXT ANALYZER */}
        {activeTab === 'analyzer' && (
          <section className="space-y-6">
            <div className="kf-card kf-shadow p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#1E293B]">
                    <Sparkles className="h-5 w-5 text-[#B45309]" />
                    Phân tích văn bản tiếng Nhật tự dán (SudachiPy)
                  </h2>
                  <p className="mt-0.5 text-xs text-[#57534E]">
                    Dán đoạn báo NHK, hội thoại hoặc bài tập tiếng Nhật (tối đa 2.000 ký tự) để tự động gắn Furigana và tra từ 1-click.
                  </p>
                </div>

                {/* Quick sample fill buttons */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[#57534E]">Điền nhanh:</span>
                  {SAMPLE_TEXTS.map((sample) => (
                    <button
                      key={sample.label}
                      type="button"
                      onClick={() => {
                        setCustomText(sample.text);
                        setTargetLevel(sample.level);
                        setAnalyzeError(null);
                      }}
                      className="rounded-lg border border-[#1E293B]/40 bg-[#FEF6D8] px-2.5 py-1 text-[11px] font-extrabold text-[#1E293B] hover:bg-[#FACC15]"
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
                  className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-4 text-base leading-relaxed font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15]"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="font-bold text-[#57534E]">Cấp độ của bạn:</span>
                      {(['N5', 'N4', 'N3', 'N2'] as JlptLevel[]).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setTargetLevel(lvl)}
                          className={`rounded-lg border border-[#1E293B] px-2.5 py-1 text-xs font-extrabold ${
                            targetLevel === lvl
                              ? 'bg-[#1E293B] text-white'
                              : 'bg-white text-[#1E293B] hover:bg-[#FBF2D5]'
                          }`}
                        >
                          {lvl}
                        </button>
                      ))}
                    </div>
                    <span className="text-xs font-bold text-[#57534E]">
                      {customText.length} / 2.000 ký tự
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleAnalyzeSubmit}
                    disabled={analyzeMutation.isPending || !customText.trim()}
                    className="kf-btn-ink inline-flex items-center gap-2 px-5 py-2.5 text-xs font-extrabold shadow-[2px_2px_0_#FACC15] disabled:opacity-50"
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
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-4 py-2.5 text-xs font-bold text-[#991B1B]">
                  <span>{analyzeError}</span>
                  {!isAuthenticated && (
                    <Link
                      href="/login?next=/reading"
                      className="rounded-lg border border-[#1E293B] bg-white px-3 py-1 text-[#1E293B]"
                    >
                      Đăng nhập ngay
                    </Link>
                  )}
                </div>
              )}
            </div>

            {/* Interactive Analyzed Result + Lookup Panel */}
            {analyzedResult && (
              <div className="grid gap-6 lg:grid-cols-[1.45fr_1fr]">
                <div className="rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-6 shadow-[2px_2px_0_#1E293B]">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE8D5] pb-3">
                    <div>
                      <h3 className="text-sm font-extrabold uppercase tracking-wider text-[#1E293B]">
                        Kết quả phân tích tương tác
                      </h3>
                      <p className="text-xs text-[#57534E]">
                        {analyzedResult.sentences.length} câu ·{' '}
                        {analyzedResult.wordCount ?? analyzedResult.word_count ?? 0} từ · Bấm vào bất kỳ từ nào để tra từ điển &amp; lưu SRS.
                      </p>
                    </div>

                    <div className="inline-flex rounded-xl border border-[#1E293B] bg-[#FCF9F0] p-0.5">
                      {FURIGANA_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setFuriganaMode(opt.value)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-extrabold transition ${
                            furiganaMode === opt.value
                              ? 'bg-[#1E293B] text-white'
                              : 'text-[#57534E] hover:text-[#1E293B]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-4">
                    {analyzedResult.sentences.map((sentence, sIdx) => (
                      <div
                        key={sentence.index ?? sIdx}
                        className="jp-furigana rounded-xl border border-[#EFE8D5] bg-[#FCF9F0]/60 px-4 py-3 text-lg font-medium text-[#1E293B]"
                      >
                        {sentence.speaker && (
                          <span className="mr-2 rounded-md border border-[#1E293B]/40 bg-[#FBF2D5] px-2 py-0.5 text-xs font-extrabold text-[#92400E]">
                            {sentence.speaker}
                          </span>
                        )}
                        {sentence.tokens.map((tok, tIdx) => {
                          const isSelected =
                            selectedWord?.sentenceIndex === sIdx &&
                            selectedWord?.token.surface === tok.surface &&
                            selectedWord?.token.lemma === tok.lemma;
                          return (
                            <FuriganaToken
                              key={`${sIdx}-${tIdx}`}
                              token={tok}
                              furiganaMode={furiganaMode}
                              userLevel={targetLevel}
                              isSelected={isSelected}
                              onSelect={(clicked) =>
                                setSelectedWord({
                                  token: clicked,
                                  sentenceText: sentence.text,
                                  sentenceIndex: sIdx,
                                })
                              }
                            />
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>

                <aside className="lg:sticky lg:top-22 lg:self-start">
                  <ReadingWordLookupPanel
                    selected={selectedWord}
                    onClose={() => setSelectedWord(null)}
                  />
                </aside>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
