'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { memo, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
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
  MessageSquareText,
  Mic,
  Search,
  Sparkles,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { AppNavbar } from '@/components/app-navbar';
import { useAuth } from '@/components/auth-provider';
import {
  FuriganaToken,
  ReadingWordLookupPanel,
  type SelectedReadingWord,
} from '@/components/furigana-token';
import { PaginationBar } from '@/components/pagination-bar';
import { JlptBadge } from '@/components/ui-helpers';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { ApiError, readingApi } from '@/lib/api';
import type {
  FuriganaMode,
  JlptLevel,
  ReadingAnalyzeResultDto,
  ReadingArticleSummaryDto,
  ReadingSentenceDto,
  ReadingTokenDto,
} from '@/lib/types';

function RoleplayPanelSkeleton() {
  return (
    <div className="space-y-4 sm:space-y-5" aria-label="Đang tải Roleplay Shadowing Studio">
      <div className="kf-card kf-shadow bg-[#FEF9E7] p-4 sm:p-5">
        <div className="h-5 w-48 animate-pulse rounded-full bg-[#FACC15]/55" />
        <div className="mt-3 h-4 w-3/4 max-w-lg animate-pulse rounded-lg bg-[#1E293B]/10" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-[290px_1fr]">
        <div className="kf-card kf-shadow p-4">
          <div className="h-5 w-36 animate-pulse rounded-lg bg-[#FBF2D5]" />
          <div className="mt-4 space-y-2.5">
            <div className="h-14 animate-pulse rounded-xl bg-[#FCF9F0]" />
            <div className="h-14 animate-pulse rounded-xl bg-[#FCF9F0]" />
            <div className="h-14 animate-pulse rounded-xl bg-[#FCF9F0]" />
          </div>
        </div>
        <div className="kf-card kf-shadow p-4 sm:p-6">
          <div className="h-12 animate-pulse rounded-xl bg-[#FCF9F0]" />
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-44 animate-pulse rounded-2xl border border-[#E7E0CC] bg-[#FCF9F0]"
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const RoleplayShadowingPanel = dynamic(
  () => import('@/components/roleplay-shadowing-panel').then((mod) => mod.RoleplayShadowingPanel),
  {
    ssr: false,
    loading: () => <RoleplayPanelSkeleton />,
  },
);

let roleplayModulePreloaded = false;
function preloadRoleplayPanel() {
  if (roleplayModulePreloaded) return;
  roleplayModulePreloaded = true;
  void import('@/components/roleplay-shadowing-panel');
}

type StudioTab = 'passages' | 'roleplay';
type PassagesSubTab = 'library' | 'analyzer';

const JLPT_FILTERS = ['ALL', 'N5', 'N4', 'N3', 'N2'] as const;
const FORMAT_FILTERS = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'dialogue', label: 'Hội thoại (Kaiwa)' },
  { key: 'article', label: 'Bài đọc' },
] as const;

const DEFAULT_PASSAGES_PAGE_SIZE = 12;
const PASSAGES_PAGE_SIZE_OPTIONS = [12, 24];

function parsePositivePageParam(raw: string | null): number {
  if (!raw) return 1;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

const TOPIC_LABELS_VI: Record<string, string> = {
  daily_life: 'Đời sống',
  shopping: 'Mua sắm',
  travel: 'Du lịch',
  food: 'Ẩm thực',
  school_work: 'Học tập & Công việc',
  health: 'Sức khỏe',
  social: 'Giao tiếp xã hội',
  culture: 'Văn hóa',
  business: 'Kinh doanh',
  business_office: 'Công sở Nhật',
  job_interview: 'Phỏng vấn (就活)',
  business_phone: 'Điện thoại công việc',
  client_service: 'Khách hàng',
  business_meeting: 'Cuộc họp & Đàm phán',
};

function formatTopicLabel(topic: string): string {
  return TOPIC_LABELS_VI[topic] ?? topic;
}

function normalizeSearchQuery(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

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

const ReadingArticleCard = memo(function ReadingArticleCard({
  article,
}: {
  article: ReadingArticleSummaryDto;
}) {
  const banner = levelBannerStyle(article.jlptLevel);
  const isDialogue = article.contentFormat === 'dialogue';
  const isCompleted = article.userProgress?.status === 'completed';
  const shadowingCount = article.userProgress?.shadowingCount ?? 0;
  const isNativeAudio = Boolean(article.audioUrl && article.audioUrl.includes('/media/readings/'));

  return (
    <article className="kf-card kf-cv-card kf-card-interactive flex min-w-0 flex-col justify-between p-4 hover:shadow-[4px_4px_0_#1E293B] sm:p-5">
      <div className="min-w-0">
        {/* Editorial Top Banner */}
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-2.5 sm:px-4 sm:py-3 ${banner.bg}`}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
            <JlptBadge level={article.jlptLevel} prefix="JLPT " />
            <span className="inline-flex items-center gap-1 rounded-full border border-[#1E293B] bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-[#1E293B]">
              {isDialogue ? (
                <MessageCircle className="h-3 w-3 shrink-0 text-[#0369A1]" />
              ) : (
                <FileText className="h-3 w-3 shrink-0 text-[#92400E]" />
              )}
              {isDialogue ? 'Hội thoại (Kaiwa)' : 'Bài đọc'}
            </span>
            {article.audioUrl && (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-extrabold ${
                  isNativeAudio
                    ? 'border-[#065F46] bg-[#D1FAE5] text-[#065F46]'
                    : 'border-[#92400E]/60 bg-[#FEF6D8] text-[#92400E]'
                }`}
              >
                <Volume2 className="h-3 w-3 shrink-0" />
                {isNativeAudio ? 'Có audio bản xứ' : 'Có audio'}
              </span>
            )}
            {isCompleted && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#065F46] bg-[#D1FAE5] px-2 py-0.5 text-[11px] font-extrabold text-[#065F46]">
                <CheckCircle2 className="h-3 w-3 shrink-0" />
                Đã hoàn thành
              </span>
            )}
          </div>
          <span className="shrink-0 text-2xl font-extrabold opacity-80 sm:text-3xl">
            {banner.kanji}
          </span>
        </div>

        {/* Title & Metadata */}
        <div className="mt-3.5 min-w-0 sm:mt-4">
          <h2 className="break-words text-lg font-extrabold leading-snug text-[#1E293B] sm:text-xl">
            {article.title}
          </h2>
          <p className="mt-1 break-words text-sm font-semibold text-[#57534E]">
            {article.titleVi}
          </p>
        </div>

        {/* Indicators Row */}
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5 text-xs font-bold text-[#57534E] sm:mt-4 sm:gap-2">
          <span className="rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-1">
            Chủ đề:{' '}
            <strong className="text-[#1E293B]">{formatTopicLabel(article.topic)}</strong>
          </span>
          {typeof article.sentenceCount === 'number' && article.sentenceCount > 0 && (
            <span className="rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-1">
              {article.sentenceCount} câu thoại
            </span>
          )}
          <span className="rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-1">
            {article.wordCount} từ
          </span>
          <span className="inline-flex items-center gap-1 rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-1">
            <Mic className="h-3.5 w-3.5 shrink-0 text-[#065F46]" />
            {shadowingCount} phiên nhại
          </span>
        </div>
      </div>

      {/* Card Footer CTA */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE8D5] pt-3.5 sm:mt-5 sm:pt-4">
        <Link
          href={`/reading/${encodeURIComponent(article.id)}`}
          className="kf-btn-ink inline-flex min-h-[40px] items-center gap-2 px-4 py-2 text-xs font-extrabold shadow-[2px_2px_0_#FACC15]"
        >
          <Headphones className="h-3.5 w-3.5 shrink-0" />
          Đọc &amp; Shadowing
          <ArrowRight className="h-3.5 w-3.5 shrink-0" />
        </Link>
        {article.userProgress && article.userProgress.savedWordsCount > 0 && (
          <span className="text-xs font-bold text-[#065F46]">
            Đã lưu {article.userProgress.savedWordsCount} từ
          </span>
        )}
      </div>
    </article>
  );
});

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
    <div className="kf-cv-row jp-furigana break-words rounded-xl border border-[#EFE8D5] bg-[#FCF9F0]/60 px-3 py-2.5 text-base font-medium text-[#1E293B] sm:px-4 sm:py-3 sm:text-lg">
      {sentence.speaker && (
        <span className="mr-2 rounded-md border border-[#1E293B]/40 bg-[#FBF2D5] px-2 py-0.5 text-xs font-extrabold text-[#92400E]">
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

function ReadingStudioFallback() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="mb-6 h-36 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-[#FBF2D5]" />
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="h-16 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white" />
        <div className="h-16 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:gap-6 md:grid-cols-2">
        <div className="h-64 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white" />
        <div className="h-64 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white" />
      </div>
    </main>
  );
}

function ReadingStudioContent() {
  const { user, isAuthenticated } = useAuth();
  const { imeProps, isEventComposing } = useImeGuard();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const tabParam = searchParams.get('tab');
  const pageParam = searchParams.get('page');

  const [studioTab, setStudioTab] = useState<StudioTab>(() =>
    tabParam === 'roleplay' ? 'roleplay' : 'passages',
  );
  const [passagesSubTab, setPassagesSubTab] = useState<PassagesSubTab>(() =>
    tabParam === 'analyzer' ? 'analyzer' : 'library',
  );
  const [levelFilter, setLevelFilter] = useState<(typeof JLPT_FILTERS)[number]>('ALL');
  const [formatFilter, setFormatFilter] = useState<'ALL' | 'article' | 'dialogue'>('ALL');
  const [hasAudioOnly, setHasAudioOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [page, setPage] = useState<number>(() => parsePositivePageParam(pageParam));
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PASSAGES_PAGE_SIZE);

  // Custom Text Analyzer state
  const [customText, setCustomText] = useState('');
  const [targetLevel, setTargetLevel] = useState<JlptLevel>('N5');
  const [furiganaMode, setFuriganaMode] = useState<FuriganaMode>('above_level');
  const [analyzedResult, setAnalyzedResult] = useState<ReadingAnalyzeResultDto | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [selectedWord, setSelectedWord] = useState<SelectedReadingWord | null>(null);

  // Sync studio tab with ?tab= URL parameter (e.g. ?tab=roleplay)
  useEffect(() => {
    if (tabParam === 'roleplay') {
      setStudioTab('roleplay');
    } else if (tabParam === 'analyzer') {
      setStudioTab('passages');
      setPassagesSubTab('analyzer');
    } else {
      setStudioTab('passages');
    }
  }, [tabParam]);

  // Sync page state when browser navigates via Back/Forward (?page=)
  const prevPageParamRef = useRef(pageParam);
  useEffect(() => {
    if (prevPageParamRef.current === pageParam) return;
    prevPageParamRef.current = pageParam;
    const parsed = parsePositivePageParam(pageParam);
    setPage((prev) => (prev === parsed ? prev : parsed));
  }, [pageParam]);

  useEffect(() => {
    if (user?.currentLevel) {
      setTargetLevel(user.currentLevel);
    }
    if (user?.furiganaMode) {
      setFuriganaMode(user.furiganaMode);
    }
  }, [user?.currentLevel, user?.furiganaMode]);

  const syncPageToUrl = useCallback(
    (nextPage: number) => {
      const params = new URLSearchParams(searchParams.toString());
      if (nextPage <= 1) {
        params.delete('page');
      } else {
        params.set('page', String(nextPage));
      }
      const qs = params.toString();
      const target = qs ? `${pathname}?${qs}` : pathname;
      const currentQs = searchParams.toString();
      const current = currentQs ? `${pathname}?${currentQs}` : pathname;
      if (target !== current) {
        router.replace(target, { scroll: false });
      }
    },
    [pathname, router, searchParams],
  );

  function handleSelectStudioTab(nextTab: StudioTab) {
    setStudioTab(nextTab);
    if (nextTab === 'roleplay') {
      router.replace(`${pathname}?tab=roleplay`, { scroll: false });
      return;
    }
    const params = new URLSearchParams();
    if (passagesSubTab === 'analyzer') {
      params.set('tab', 'analyzer');
    } else if (page > 1) {
      params.set('page', String(page));
    }
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  function handleSelectPassagesSubTab(nextSubTab: PassagesSubTab) {
    setPassagesSubTab(nextSubTab);
    const params = new URLSearchParams(searchParams.toString());
    if (nextSubTab === 'analyzer') {
      params.set('tab', 'analyzer');
      params.delete('page');
    } else {
      if (params.get('tab') === 'analyzer') {
        params.delete('tab');
      }
      if (page > 1) {
        params.set('page', String(page));
      } else {
        params.delete('page');
      }
    }
    const qs = params.toString();
    const target = qs ? `${pathname}?${qs}` : pathname;
    const currentQs = searchParams.toString();
    const current = currentQs ? `${pathname}?${currentQs}` : pathname;
    if (target !== current) {
      router.replace(target, { scroll: false });
    }
  }

  const articlesQuery = useQuery({
    queryKey: ['reading', 'articles'],
    queryFn: () => readingApi.getArticles(),
    enabled: studioTab === 'passages',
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

  const articles = useMemo<ReadingArticleSummaryDto[]>(
    () => articlesQuery.data ?? [],
    [articlesQuery.data],
  );
  const stats = statsQuery.data;

  // Reset pagination to page 1 when filters/search/pageSize change (preserving initial ?page= on mount)
  const prevFilterKeyRef = useRef(
    `${levelFilter}|${formatFilter}|${hasAudioOnly}|${deferredSearchQuery}|${pageSize}`,
  );
  useEffect(() => {
    const nextKey = `${levelFilter}|${formatFilter}|${hasAudioOnly}|${deferredSearchQuery}|${pageSize}`;
    if (prevFilterKeyRef.current !== nextKey) {
      prevFilterKeyRef.current = nextKey;
      setPage(1);
      if (studioTab === 'passages' && passagesSubTab === 'library') {
        syncPageToUrl(1);
      }
    }
  }, [
    levelFilter,
    formatFilter,
    hasAudioOnly,
    deferredSearchQuery,
    pageSize,
    studioTab,
    passagesSubTab,
    syncPageToUrl,
  ]);

  const indexedArticles = useMemo(
    () =>
      articles.map((article) => ({
        article,
        upperLevel: String(article.jlptLevel).toUpperCase(),
        haystack: normalizeSearchQuery(
          `${article.title} ${article.titleVi} ${article.topic} ${formatTopicLabel(article.topic)} ${article.jlptLevel}`,
        ),
      })),
    [articles],
  );

  const { levelCounts, audioCount, filteredArticles } = useMemo(() => {
    const q = normalizeSearchQuery(deferredSearchQuery);
    const counts: Record<(typeof JLPT_FILTERS)[number], number> = {
      ALL: 0,
      N5: 0,
      N4: 0,
      N3: 0,
      N2: 0,
    };
    let withAudio = 0;
    const result: ReadingArticleSummaryDto[] = [];

    for (let i = 0; i < indexedArticles.length; i += 1) {
      const item = indexedArticles[i];
      const { article, upperLevel, haystack } = item;

      if (formatFilter !== 'ALL' && article.contentFormat !== formatFilter) continue;
      if (q && !haystack.includes(q)) continue;

      const matchesLevel = levelFilter === 'ALL' || upperLevel === levelFilter;
      const matchesAudio = !hasAudioOnly || Boolean(article.audioUrl);

      if (matchesAudio) {
        counts.ALL += 1;
        if (
          upperLevel === 'N5' ||
          upperLevel === 'N4' ||
          upperLevel === 'N3' ||
          upperLevel === 'N2'
        ) {
          counts[upperLevel] += 1;
        }
      }

      if (matchesLevel && article.audioUrl) {
        withAudio += 1;
      }

      if (matchesLevel && matchesAudio) {
        result.push(article);
      }
    }

    return { levelCounts: counts, audioCount: withAudio, filteredArticles: result };
  }, [indexedArticles, levelFilter, formatFilter, hasAudioOnly, deferredSearchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredArticles.length / pageSize));
  const safePage = articlesQuery.isSuccess ? Math.min(page, totalPages) : page;

  useEffect(() => {
    if (!articlesQuery.isSuccess) return;
    if (page > totalPages) {
      setPage(totalPages);
      if (studioTab === 'passages' && passagesSubTab === 'library') {
        syncPageToUrl(totalPages);
      }
    }
  }, [articlesQuery.isSuccess, page, totalPages, studioTab, passagesSubTab, syncPageToUrl]);

  const handlePageChange = useCallback(
    (nextPage: number) => {
      setPage(nextPage);
      syncPageToUrl(nextPage);
    },
    [syncPageToUrl],
  );

  const handlePageSizeChange = useCallback(
    (nextSize: number) => {
      setPageSize(nextSize);
      setPage(1);
      syncPageToUrl(1);
    },
    [syncPageToUrl],
  );

  const handleSelectAnalyzedWord = useCallback((word: SelectedReadingWord) => {
    setSelectedWord(word);
  }, []);

  const displayedArticles = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredArticles.slice(start, start + pageSize);
  }, [filteredArticles, safePage, pageSize]);

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      {/* Hero Header */}
      <section className="kf-card kf-shadow mb-6 bg-[#FBF2D5] p-4 sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="min-w-0">
            <span className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-[#FACC15] px-3 py-0.5 text-xs font-extrabold text-[#1E293B]">
              <Headphones className="h-3.5 w-3.5 shrink-0" />
              <span>Smart Reading &amp; Roleplay Shadowing Studio</span>
            </span>
            <h1 className="mt-2.5 break-words text-xl font-extrabold leading-snug tracking-tight text-[#1E293B] sm:text-3xl">
              Đọc Hiểu Thông Minh, Nhại Giọng &amp; Hội Thoại Nhập Vai (N5–N2)
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-[#57534E]">
              Luyện đọc có Furigana thông minh (SudachiPy) kèm 3 chế độ Shadowing đồng bộ câu, hoặc nhập vai hội thoại AI trực tiếp có Nghe mẫu TTS, ghi âm nhại giọng đối chiếu và lưu thẻ FSRS-5.
            </p>
          </div>
        </div>
      </section>

      {/* Top-Level Segmented Studio Tabs */}
      <div
        role="tablist"
        aria-label="Chế độ luyện Đọc và Shadowing"
        className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2"
      >
        {(
          [
            {
              id: 'passages' as const,
              label: 'Đọc hiểu & Nhại giọng',
              desc: 'Thư viện bài đọc N5–N2 · 3 chế độ Shadowing · Phân tích tự dán',
              icon: BookOpenText,
            },
            {
              id: 'roleplay' as const,
              label: 'Hội thoại nhập vai (Roleplay)',
              desc: 'Kịch bản N5–N2 · SSE trực tiếp · Nghe mẫu TTS & Nhại giọng',
              icon: MessageSquareText,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = studioTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleSelectStudioTab(tab.id)}
              onMouseEnter={tab.id === 'roleplay' ? preloadRoleplayPanel : undefined}
              onFocus={tab.id === 'roleplay' ? preloadRoleplayPanel : undefined}
              className={`flex min-h-[60px] w-full min-w-0 items-center gap-3 rounded-2xl border-[1.5px] border-[#1E293B] px-3.5 py-3 text-left transition-[transform,background-color,color,box-shadow] duration-150 sm:px-4 sm:py-3.5 ${
                active
                  ? 'bg-[#1E293B] text-white shadow-[4px_4px_0_#FACC15]'
                  : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7] hover:shadow-[2px_2px_0_#1E293B]'
              }`}
            >
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-[1.25px] ${
                  active
                    ? 'border-[#FACC15] bg-[#FACC15] text-[#1E293B]'
                    : 'border-[#1E293B] bg-[#FBF2D5] text-[#1E293B]'
                }`}
              >
                <Icon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-extrabold leading-snug sm:truncate sm:text-base">
                  {tab.label}
                </div>
                <div
                  className={`mt-0.5 line-clamp-2 text-xs font-semibold sm:mt-0 sm:truncate ${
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
          TOP-LEVEL TAB 1: ĐỌC HIỂU & NHẠI GIỌNG (PASSAGES + ANALYZER)
         ====================================================== */}
      {studioTab === 'passages' && (
        <>
          {/* Washi & Ink Shadowing Stats Strip */}
          <section className="kf-card kf-shadow-bottom mb-6 grid grid-cols-1 divide-y-[1.5px] divide-[#E7E0CC] sm:grid-cols-3 sm:divide-x-[1.5px] sm:divide-y-0">
            <div className="flex min-w-0 items-center gap-3.5 p-3.5 sm:gap-4 sm:p-5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FEF6D8] sm:h-11 sm:w-11">
                <Headphones className="h-5 w-5 text-[#1E293B]" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#57534E]">Tổng phiên Shadowing</div>
                <div className="text-xl font-extrabold text-[#1E293B] lg:text-2xl">
                  {isAuthenticated ? (stats?.totalSessions ?? 0) : '—'}
                  <span className="ml-1 text-xs font-bold text-[#57534E]">phiên</span>
                </div>
              </div>
            </div>

            <div className="flex min-w-0 items-center gap-3.5 p-3.5 sm:gap-4 sm:p-5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#E0F2FE] sm:h-11 sm:w-11">
                <Clock className="h-5 w-5 text-[#075985]" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#57534E]">Tổng phút luyện</div>
                <div className="text-xl font-extrabold text-[#1E293B] lg:text-2xl">
                  {isAuthenticated
                    ? formatDurationMinutes(stats?.totalDurationSeconds ?? 0)
                    : '—'}
                </div>
              </div>
            </div>

            <div className="flex min-w-0 items-center gap-3.5 p-3.5 sm:gap-4 sm:p-5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] sm:h-11 sm:w-11">
                <Mic className="h-5 w-5 text-[#065F46]" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#57534E]">Số câu đã nhại</div>
                <div className="text-xl font-extrabold text-[#1E293B] lg:text-2xl">
                  {isAuthenticated ? (stats?.totalSentencesPracticed ?? 0) : '—'}
                  <span className="ml-1 text-xs font-bold text-[#57534E]">câu</span>
                </div>
              </div>
            </div>
          </section>

          {/* Sub-Tab Switcher inside Passages: Thư viện N5-N2 vs Phân tích tự dán */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="grid w-full grid-cols-2 gap-1 rounded-xl border-[1.5px] border-[#1E293B] bg-white p-1 shadow-[2px_2px_0_#1E293B] sm:inline-flex sm:w-auto sm:gap-0">
              <button
                type="button"
                onClick={() => handleSelectPassagesSubTab('library')}
                className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-center text-xs font-extrabold leading-tight transition-colors duration-150 sm:min-h-0 sm:px-3.5 ${
                  passagesSubTab === 'library'
                    ? 'bg-[#1E293B] text-white'
                    : 'text-[#57534E] hover:bg-[#FCF9F0] hover:text-[#1E293B]'
                }`}
              >
                <BookOpenText className="h-3.5 w-3.5 shrink-0" />
                <span>Thư viện N5–N2</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectPassagesSubTab('analyzer')}
                className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-center text-xs font-extrabold leading-tight transition-colors duration-150 sm:min-h-0 sm:px-3.5 ${
                  passagesSubTab === 'analyzer'
                    ? 'bg-[#1E293B] text-white'
                    : 'text-[#57534E] hover:bg-[#FCF9F0] hover:text-[#1E293B]'
                }`}
              >
                <Wand2 className="h-3.5 w-3.5 shrink-0" />
                <span>Phân tích văn bản tự dán</span>
              </button>
            </div>

            {passagesSubTab === 'library' && (
              <span className="text-xs font-bold text-[#57534E] tabular-nums">
                {articlesQuery.isLoading
                  ? 'Đang tải...'
                  : totalPages > 1
                    ? `Trang ${safePage} / ${totalPages} · ${
                        filteredArticles.length === articles.length
                          ? `${articles.length} bài đọc & hội thoại`
                          : `${filteredArticles.length} / ${articles.length} bài đọc & hội thoại`
                      }`
                    : filteredArticles.length === articles.length
                      ? `${articles.length} bài đọc & hội thoại`
                      : `${filteredArticles.length} / ${articles.length} bài đọc & hội thoại`}
              </span>
            )}
          </div>

          {/* SUB-TAB A: READING & SHADOWING LIBRARY */}
          {passagesSubTab === 'library' && (
            <section id="reading-grid-top" className="scroll-mt-24">
              {/* Filter Bar: JLPT + Format + Native Audio + Search */}
              <div className="mb-6 space-y-3 rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-3.5 sm:p-4">
                <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    role="group"
                    aria-label="Lọc bài đọc theo cấp JLPT"
                  >
                    <span className="mr-1 text-xs font-extrabold uppercase tracking-wider text-[#57534E]">
                      Cấp JLPT:
                    </span>
                    {JLPT_FILTERS.map((lvl) => {
                      const active = levelFilter === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setLevelFilter(lvl)}
                          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 sm:min-h-0 ${
                            active
                              ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15]'
                              : 'bg-[#FCF9F0] text-[#1E293B] hover:bg-[#FBF2D5]'
                          }`}
                        >
                          <span>{lvl === 'ALL' ? 'Tất cả' : lvl}</span>
                          <span
                            className={`min-w-[22px] rounded-md px-1 py-0.5 text-center text-[10px] font-bold tabular-nums ${
                              active
                                ? 'bg-white/20 text-[#FACC15]'
                                : 'bg-[#EFE8D5]/80 text-[#57534E]'
                            }`}
                          >
                            {articlesQuery.isLoading ? '…' : levelCounts[lvl]}
                          </span>
                        </button>
                      );
                    })}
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
                        className={`min-h-[38px] rounded-xl border-[1.5px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 sm:min-h-0 ${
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

                <div className="flex flex-col justify-between gap-3 border-t border-[#EFE8D5] pt-3 sm:flex-row sm:items-center">
                  <div className="relative min-w-0 flex-1 sm:max-w-md">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Tìm theo tiêu đề tiếng Nhật, tiếng Việt hoặc chủ đề..."
                      aria-label="Tìm kiếm bài đọc và hội thoại Kaiwa"
                      className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] py-2 pr-10 pl-9 text-base font-semibold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:min-h-[38px] sm:text-sm"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Xóa từ khóa tìm kiếm"
                        className="absolute top-1/2 right-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[#78716C] hover:bg-[#FBF2D5] hover:text-[#1E293B]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setHasAudioOnly((v) => !v)}
                      aria-pressed={hasAudioOnly}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 sm:min-h-0 ${
                        hasAudioOnly
                          ? 'bg-[#D1FAE5] text-[#065F46] shadow-[2px_2px_0_#1E293B]'
                          : 'bg-white text-[#57534E] hover:bg-[#FEF6D8] hover:text-[#1E293B]'
                      }`}
                    >
                      <Volume2 className="h-3.5 w-3.5 shrink-0" />
                      <span>Có audio bản xứ</span>
                      <span className="rounded-md bg-black/5 px-1.5 py-0.5 text-[10px]">
                        {audioCount}
                      </span>
                    </button>

                    {(levelFilter !== 'ALL' ||
                      formatFilter !== 'ALL' ||
                      hasAudioOnly ||
                      searchQuery.trim().length > 0) && (
                      <button
                        type="button"
                        onClick={() => {
                          setLevelFilter('ALL');
                          setFormatFilter('ALL');
                          setHasAudioOnly(false);
                          setSearchQuery('');
                        }}
                        className="min-h-[40px] rounded-xl border border-[#1E293B]/30 bg-[#FCF9F0] px-3 py-1.5 text-xs font-bold text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B] sm:min-h-0 sm:px-2.5"
                      >
                        Xóa lọc
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Article Cards Grid */}
              {articlesQuery.isLoading ? (
                <div className="grid grid-cols-1 gap-4 sm:gap-6 md:grid-cols-2">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className="h-64 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white"
                    />
                  ))}
                </div>
              ) : articlesQuery.error ? (
                <div className="kf-card p-6 text-center sm:p-8">
                  <p className="text-base font-extrabold text-[#DC2626]">
                    Không thể tải danh sách bài đọc
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">
                    Hãy kiểm tra API NestJS đang chạy ở cổng 4000 và thử tải lại trang.
                  </p>
                </div>
              ) : filteredArticles.length === 0 ? (
                <div className="kf-card p-8 text-center sm:p-10">
                  <p className="text-base font-extrabold text-[#1E293B]">
                    Chưa có bài đọc phù hợp với bộ lọc hiện tại
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setLevelFilter('ALL');
                      setFormatFilter('ALL');
                      setHasAudioOnly(false);
                      setSearchQuery('');
                    }}
                    className="kf-btn-outline mt-4 min-h-[40px] px-4 py-2 text-xs font-extrabold"
                  >
                    Đặt lại bộ lọc
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:gap-6 md:grid-cols-2">
                    {displayedArticles.map((article) => (
                      <ReadingArticleCard key={article.id} article={article} />
                    ))}
                  </div>

                  <PaginationBar
                    currentPage={safePage}
                    totalPages={totalPages}
                    totalItems={filteredArticles.length}
                    pageSize={pageSize}
                    itemLabel="bài đọc & hội thoại"
                    onPageChange={handlePageChange}
                    pageSizeOptions={PASSAGES_PAGE_SIZE_OPTIONS}
                    onPageSizeChange={handlePageSizeChange}
                    scrollTargetId="reading-grid-top"
                    className="mt-6"
                  />
                </>
              )}
            </section>
          )}

          {/* SUB-TAB B: CUSTOM JAPANESE TEXT ANALYZER */}
          {passagesSubTab === 'analyzer' && (
            <section className="space-y-6">
              <div className="kf-card kf-shadow p-4 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B] sm:text-lg">
                      <Sparkles className="h-5 w-5 shrink-0 text-[#B45309]" />
                      <span>Phân tích văn bản tiếng Nhật tự dán (SudachiPy)</span>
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
                        className="min-h-[34px] rounded-lg border border-[#1E293B]/40 bg-[#FEF6D8] px-2.5 py-1 text-[11px] font-extrabold text-[#1E293B] hover:bg-[#FACC15] sm:min-h-0"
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
                    className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-3.5 text-base leading-relaxed font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:p-4 sm:text-sm"
                  />
                  <div className="mt-3 flex flex-col gap-3 sm:mt-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-bold text-[#57534E]">Cấp độ của bạn:</span>
                        {(['N5', 'N4', 'N3', 'N2'] as JlptLevel[]).map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => setTargetLevel(lvl)}
                            className={`min-h-[36px] min-w-[38px] rounded-lg border border-[#1E293B] px-2.5 py-1 text-xs font-extrabold sm:min-h-0 sm:min-w-0 ${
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
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-4 py-2.5 text-xs font-bold text-[#991B1B]">
                    <span className="min-w-0 break-words">{analyzeError}</span>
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
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.45fr_1fr]">
                  <div className="min-w-0 rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-4 shadow-[2px_2px_0_#1E293B] sm:p-6">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE8D5] pb-3">
                      <div className="min-w-0">
                        <h3 className="text-sm font-extrabold uppercase tracking-wider text-[#1E293B]">
                          Kết quả phân tích tương tác
                        </h3>
                        <p className="text-xs text-[#57534E]">
                          {analyzedResult.sentences.length} câu ·{' '}
                          {analyzedResult.wordCount ?? analyzedResult.word_count ?? 0} từ · Bấm vào bất kỳ từ nào để tra từ điển &amp; lưu SRS.
                        </p>
                      </div>

                      <div className="inline-flex max-w-full flex-wrap rounded-xl border border-[#1E293B] bg-[#FCF9F0] p-0.5">
                        {FURIGANA_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setFuriganaMode(opt.value)}
                            className={`min-h-[36px] rounded-lg px-2.5 py-1 text-xs font-extrabold transition-colors duration-150 sm:min-h-0 ${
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
          )}
        </>
      )}

      {/* ======================================================
          TOP-LEVEL TAB 2: HỘI THOẠI NHẬP VAI (ROLEPLAY SHADOWING)
         ====================================================== */}
      {studioTab === 'roleplay' && <RoleplayShadowingPanel />}
    </main>
  );
}

export default function ReadingLibraryPage() {
  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B]">
      <AppNavbar />
      <Suspense fallback={<ReadingStudioFallback />}>
        <ReadingStudioContent />
      </Suspense>
    </div>
  );
}
