'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Award,
  BookOpen,
  Bot,
  Brain,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Crown,
  Flame,
  Headphones,
  Layers,
  Lock,
  Medal,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Target,
  Trophy,
  Zap,
} from 'lucide-react';
import { RequireAuth, useAuth } from '@/components/auth-provider';
import { getDueCountFromUser, JlptBadge } from '@/components/ui-helpers';
import {
  aiApi,
  curriculumApi,
  dictionaryApi,
  gamificationApi,
  readingApi,
  srsApi,
  usersApi,
} from '@/lib/api';
import type {
  BadgeItemDto,
  CourseSummaryDto,
  DailyQuestSummary,
  HeatmapEntryDto,
  LeaderboardEntryDto,
  SrsDeckDto,
} from '@/lib/types';

const EMPTY_HEATMAP_ENTRIES: HeatmapEntryDto[] = [];
const EMPTY_DECKS: SrsDeckDto[] = [];
const EMPTY_QUESTS: DailyQuestSummary[] = [];
const EMPTY_COURSES: CourseSummaryDto[] = [];
const EMPTY_BADGES: BadgeItemDto[] = [];
const EMPTY_LEADERBOARD_ENTRIES: LeaderboardEntryDto[] = [];

const VI_DATE_FORMATTER = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const VI_NUMBER_FORMATTER = new Intl.NumberFormat('vi-VN');

function ActivityHeatmapSkeleton() {
  return (
    <section className="kf-card kf-shadow flex min-w-0 flex-col justify-between p-4 sm:p-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="h-6 w-56 rounded-lg bg-[#EFE8D5] dark:bg-[#2F2A24]" />
            <div className="mt-1.5 h-4 w-72 max-w-full rounded-md bg-[#FCF9F0] dark:bg-[#26221E]" />
          </div>
          <div className="flex items-center gap-1.5">
            <div className="h-5 w-20 rounded-full bg-[#D1FAE5]/70 dark:bg-emerald-950/50" />
            <div className="h-5 w-16 rounded-full bg-[#FEF3C7]/80 dark:bg-amber-950/50" />
          </div>
        </div>
        <div className="mt-4 h-[168px] animate-pulse rounded-2xl bg-[#FCF9F0] dark:bg-[#26221E]" />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE8D5] pt-3 text-xs dark:border-[#36302A]">
        <div className="h-4 w-56 rounded-md bg-[#FCF9F0] dark:bg-[#26221E]" />
        <div className="h-4 w-28 rounded-md bg-[#FCF9F0] dark:bg-[#26221E]" />
      </div>
    </section>
  );
}

const ActivityHeatmap = dynamic(
  () => import('@/components/dashboard-heatmap').then((m) => m.ActivityHeatmap),
  {
    ssr: false,
    loading: () => <ActivityHeatmapSkeleton />,
  },
);

const WEEKLY_XP_WAYS = [
  { label: 'Ôn thẻ FSRS', reward: '+2 XP/thẻ', href: '/srs/review' },
  { label: 'Hoàn thành bài học', reward: '+25 XP/bài', href: '/courses' },
  { label: 'Hội thoại nhập vai', reward: '+5 XP/lượt', href: '/reading?tab=roleplay' },
  { label: 'Hoàn thành đề JLPT', reward: '+50 XP/đề', href: '/exams' },
];

function renderBadgeIcon(iconKey: string, earned: boolean) {
  const cls = earned ? 'h-4.5 w-4.5 text-[#1E293B]' : 'h-4.5 w-4.5 text-[#A8A29E] dark:text-[#8E867B]';
  const key = (iconKey || '').toLowerCase();
  if (key.includes('flame') || key.includes('streak') || key.includes('fire')) {
    return <Flame className={earned ? 'h-4.5 w-4.5 fill-[#F97316] text-[#DC2626]' : cls} />;
  }
  if (key.includes('brain') || key.includes('srs') || key.includes('card')) {
    return <Brain className={cls} />;
  }
  if (key.includes('headphone') || key.includes('shadow') || key.includes('mic')) {
    return <Headphones className={cls} />;
  }
  if (key.includes('book') || key.includes('read') || key.includes('lesson')) {
    return <BookOpen className={cls} />;
  }
  if (key.includes('exam') || key.includes('jlpt') || key.includes('trophy') || key.includes('pass')) {
    return <Trophy className={earned ? 'h-4.5 w-4.5 text-[#B45309]' : cls} />;
  }
  if (key.includes('bot') || key.includes('ai') || key.includes('chat')) {
    return <Bot className={cls} />;
  }
  if (key.includes('crown')) {
    return <Crown className={earned ? 'h-4.5 w-4.5 text-[#B45309]' : cls} />;
  }
  if (key.includes('star') || key.includes('spark')) {
    return <Star className={earned ? 'h-4.5 w-4.5 fill-[#FACC15] text-[#B45309]' : cls} />;
  }
  if (key.includes('target')) {
    return <Target className={cls} />;
  }
  return <Award className={cls} />;
}

function DashboardContent() {
  const { user: authUser } = useAuth();
  const queryClient = useQueryClient();

  const meQuery = useQuery({
    queryKey: ['users', 'me'],
    queryFn: () => usersApi.getMe(),
    initialData: authUser ?? undefined,
    initialDataUpdatedAt: () => (authUser ? Date.now() : 0),
    staleTime: 2 * 60_000,
  });

  const statsQuery = useQuery({
    queryKey: ['srs', 'stats'],
    queryFn: async () => {
      const data = await srsApi.getStats();
      if (data.decks) {
        queryClient.setQueryData(['srs', 'decks'], data.decks);
      }
      return data;
    },
    staleTime: 2 * 60_000,
  });

  const coursesQuery = useQuery({
    queryKey: ['courses'],
    queryFn: () => curriculumApi.getCourses(),
    staleTime: 5 * 60_000,
  });

  const shadowingStatsQuery = useQuery({
    queryKey: ['reading', 'shadowing-stats'],
    queryFn: () => readingApi.getShadowingStats(),
    staleTime: 2 * 60_000,
  });

  const dictStatsQuery = useQuery({
    queryKey: ['dictionary', 'stats'],
    queryFn: () => dictionaryApi.getStats(),
    staleTime: 15 * 60_000,
  });

  const aiQuotaQuery = useQuery({
    queryKey: ['ai', 'quota'],
    queryFn: () => aiApi.getQuota(),
    staleTime: 2 * 60_000,
  });

  const heatmapQuery = useQuery({
    queryKey: ['gamification', 'heatmap', 180],
    queryFn: () => gamificationApi.getHeatmap(180),
    staleTime: 5 * 60_000,
  });

  const badgesQuery = useQuery({
    queryKey: ['gamification', 'badges'],
    queryFn: () => gamificationApi.getBadges(),
    staleTime: 5 * 60_000,
  });

  const leaderboardQuery = useQuery({
    queryKey: ['gamification', 'leaderboard', 10],
    queryFn: () => gamificationApi.getLeaderboard(10),
    staleTime: 5 * 60_000,
  });

  const user = meQuery.data ?? authUser;
  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Học viên';

  const stats = statsQuery.data;
  const totalDue =
    stats?.dueNow ??
    stats?.dueCount ??
    user?.srsSummary?.dueNow ??
    getDueCountFromUser(user);

  const rawNewDue =
    user?.srsSummary?.newAvailable ??
    Math.min(stats?.byState?.new ?? 0, user?.dailyNewCards ?? 15);
  const newDue = Math.max(0, Math.min(totalDue, rawNewDue));
  const reviewDue = Math.max(0, totalDue - newDue);
  const estMinutes = Math.max(1, Math.ceil(totalDue * 0.3));
  const isDueLoading =
    statsQuery.isLoading &&
    user?.srsSummary === undefined &&
    user?.dueSrsCount === undefined;

  const decks = stats?.decks ?? EMPTY_DECKS;
  const topDecks = useMemo(() => {
    return [...decks]
      .sort((a, b) => {
        const dueDiff = (b.dueCount ?? 0) - (a.dueCount ?? 0);
        if (dueDiff !== 0) return dueDiff;
        return (b.cardCount ?? 0) - (a.cardCount ?? 0);
      })
      .slice(0, 3);
  }, [decks]);

  const dailyQuests = user?.dailyQuests ?? EMPTY_QUESTS;
  const todayXp = user?.todayXp ?? 0;
  const dailyXpGoal = user?.dailyXpGoal ?? 50;
  const xpPercent = Math.min(100, Math.round((todayXp / Math.max(1, dailyXpGoal)) * 100));

  const aiRemaining =
    aiQuotaQuery.data?.remaining ?? user?.aiQuotaRemaining?.roleplayTurns ?? 20;
  const aiLimit = aiQuotaQuery.data?.dailyLimit ?? 20;

  const courses = coursesQuery.data ?? EMPTY_COURSES;
  const primaryCourse =
    courses.find((c) => c.jlptLevel === user?.currentLevel) ||
    courses.find((c) => c.jlptLevel === user?.targetLevel) ||
    courses[0];

  const primaryTotal = primaryCourse?.lessonCount ?? 0;
  const primaryCompleted = primaryCourse?.completedLessons ?? 0;
  const primaryPercent =
    primaryCourse?.progressPercent ??
    (primaryTotal > 0 ? Math.round((primaryCompleted / primaryTotal) * 100) : 0);

  const retention = stats?.trueRetentionRate;
  const reviewedToday =
    stats?.reviewedToday ?? stats?.todayReviews ?? user?.todayReviewsCount ?? 0;

  const dictStats = dictStatsQuery.data;
  const heatmapData = heatmapQuery.data;
  const heatmapEntries = heatmapData?.entries ?? EMPTY_HEATMAP_ENTRIES;

  const badgesData = badgesQuery.data;
  const badgesList = badgesData?.badges ?? EMPTY_BADGES;
  const leaderboardData = leaderboardQuery.data;
  const leaderboardEntries = leaderboardData?.entries ?? EMPTY_LEADERBOARD_ENTRIES;

  const topDecksGridClass =
    topDecks.length >= 3
      ? 'sm:grid-cols-3'
      : topDecks.length === 2
        ? 'sm:grid-cols-2'
        : 'grid-cols-1';

  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-7">
        {/* ======================================================
            HEADER ROW
           ====================================================== */}
        <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
              <h1 className="break-words text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl dark:text-[#F3EFE6]">
                Chào {displayName}!
              </h1>
              <JlptBadge level={user?.targetLevel || 'N4'} prefix="Mục tiêu JLPT " />
            </div>
            <p className="mt-1 text-sm text-[#57534E] dark:text-[#B5AEA4]">
              Trình độ hiện tại:{' '}
              <strong className="text-[#1E293B] dark:text-[#F3EFE6]">{user?.currentLevel || 'N5'}</strong> · Mục tiêu{' '}
              {user?.dailyNewCards ?? 15} thẻ mới/ngày ·{' '}
              <Link
                href="/onboarding"
                className="font-bold text-[#92400E] underline underline-offset-2 dark:text-[#FBBF24]"
              >
                Điều chỉnh
              </Link>
            </p>
          </div>

          <Link
            href="/ai"
            className="inline-flex min-h-[40px] max-w-full shrink-0 items-center gap-2 self-start rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-xs font-bold text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[background-color,transform] duration-150 hover:bg-[#FEF9E7] sm:min-h-0 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[2px_2px_0_#070605] dark:hover:bg-[#2F2A24]"
          >
            <Sparkles className="h-4 w-4 shrink-0 text-[#B45309] dark:text-[#FACC15]" />
            <span className="truncate">
              Quota AI hôm nay:{' '}
              <strong className="text-[#065F46] dark:text-emerald-300">
                {aiRemaining}/{aiLimit} lượt
              </strong>
            </span>
          </Link>
        </div>

        {/* ======================================================
            BAND 1: 4-METRIC HABIT & MEMORY KPI STRIP
           ====================================================== */}
        <section
          aria-label="Chỉ số học tập nhanh"
          className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4"
        >
          <div className="kf-shadow min-w-0 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FEF3C7] px-3 py-3 sm:px-4 sm:py-3.5 dark:border-[#5C5349] dark:bg-[#2D2516]">
            <div className="flex items-center justify-between gap-1.5 sm:gap-2">
              <span className="truncate text-[11px] font-bold text-[#92400E] sm:text-xs dark:text-amber-300">
                Chuỗi hiện tại
              </span>
              <Flame className="h-4 w-4 shrink-0 fill-[#F97316] text-[#DC2626] dark:text-orange-400" />
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <span className="text-xl font-extrabold text-[#1E293B] sm:text-3xl dark:text-[#F3EFE6]">
                {user?.currentStreak ?? 0}
              </span>
              <span className="text-xs font-bold text-[#92400E] dark:text-amber-300">ngày</span>
            </div>
            <div className="mt-0.5 break-words text-[11px] font-semibold leading-snug text-[#57534E] dark:text-[#B5AEA4]">
              Kỷ lục: {user?.longestStreak ?? 0} ngày
            </div>
          </div>

          <div className="kf-shadow min-w-0 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] px-3 py-3 sm:px-4 sm:py-3.5 dark:border-emerald-700/60 dark:bg-emerald-950/50">
            <div className="flex items-center justify-between gap-1.5 sm:gap-2">
              <span className="truncate text-[11px] font-bold text-[#065F46] sm:text-xs dark:text-emerald-300">
                Tổng XP tích lũy
              </span>
              <Trophy className="h-4 w-4 shrink-0 text-[#065F46] dark:text-emerald-300" />
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <span className="text-xl font-extrabold text-[#1E293B] sm:text-3xl dark:text-[#F3EFE6]">
                {VI_NUMBER_FORMATTER.format(user?.totalXp ?? 0)}
              </span>
              <span className="text-xs font-bold text-[#065F46] dark:text-emerald-300">XP</span>
            </div>
            <div className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold leading-snug text-[#065F46] dark:text-emerald-300/90">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Streak Freeze: {user?.streakFreezeCount ?? 1}</span>
            </div>
          </div>

          <div className="kf-shadow min-w-0 rounded-2xl border-[1.5px] border-[#1E293B] bg-white px-3 py-3 sm:px-4 sm:py-3.5 dark:border-[#5C5349] dark:bg-[#1D1A17]">
            <div className="flex items-center justify-between gap-1.5 sm:gap-2">
              <span className="truncate text-[11px] font-bold text-[#57534E] sm:text-xs dark:text-[#B5AEA4]">
                Đã ôn hôm nay
              </span>
              <Brain className="h-4 w-4 shrink-0 text-[#92400E] dark:text-[#FBBF24]" />
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <span className="text-xl font-extrabold text-[#1E293B] sm:text-3xl dark:text-[#F3EFE6]">
                {reviewedToday}
              </span>
              <span className="text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">lượt thẻ</span>
            </div>
            <div className="mt-0.5 break-words text-[11px] font-semibold leading-snug text-[#57534E] dark:text-[#B5AEA4]">
              Tổng {stats?.totalCards ?? 0} thẻ · {decks.length} bộ thẻ
            </div>
          </div>

          <div className="kf-shadow min-w-0 rounded-2xl border-[1.5px] border-[#1E293B] bg-white px-3 py-3 sm:px-4 sm:py-3.5 dark:border-[#5C5349] dark:bg-[#1D1A17]">
            <div className="flex items-center justify-between gap-1.5 sm:gap-2">
              <span className="truncate text-[11px] font-bold text-[#57534E] sm:text-xs dark:text-[#B5AEA4]">
                True Retention
              </span>
              <Zap className="h-4 w-4 shrink-0 text-[#0369A1] dark:text-sky-400" />
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <span className="text-xl font-extrabold text-[#1E293B] sm:text-3xl dark:text-[#F3EFE6]">
                {typeof retention === 'number' ? `${Math.round(retention)}%` : '—'}
              </span>
              <span className="text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">nhớ sâu</span>
            </div>
            <div className="mt-0.5 break-words text-[11px] font-semibold leading-snug text-[#57534E] dark:text-[#B5AEA4]">
              Thuật toán FSRS-5 · Mục tiêu 90%
            </div>
          </div>
        </section>

        {/* ======================================================
            BAND 2: PRIMARY WORKSPACE (FSRS HERO + DAILY QUESTS)
           ====================================================== */}
        <div className="grid items-stretch gap-5 lg:grid-cols-[1.25fr_1fr]">
          {/* LEFT: FSRS Due Hero + Active Decks Preview */}
          <section className="kf-shadow flex min-w-0 flex-col justify-between rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FBF2D5] p-4 sm:p-6 dark:border-[#5C5349] dark:bg-[#2D2516]">
            <div className="min-w-0">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-[#FACC15] px-2.5 py-0.5 text-[11px] font-extrabold text-[#1E293B] sm:px-3 sm:text-xs dark:border-[#5C5349]">
                    <Brain className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">KHU VỰC ÔN TẬP HÔM NAY (FSRS-5)</span>
                  </span>

                  {isDueLoading ? (
                    <div className="mt-3.5 h-12 w-56 animate-pulse rounded-xl bg-white/70 dark:bg-[#2F2A24]" />
                  ) : totalDue > 0 ? (
                    <>
                      <div className="mt-3.5 flex flex-wrap items-baseline gap-2">
                        <span className="text-4xl font-extrabold tracking-tight text-[#1E293B] sm:text-5xl dark:text-[#F3EFE6]">
                          {totalDue}
                        </span>
                        <span className="text-sm font-bold text-[#57534E] sm:text-base dark:text-[#B5AEA4]">
                          thẻ cần ôn ({reviewDue} Ôn + {newDue} Mới)
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm font-medium text-[#57534E] dark:text-[#B5AEA4]">
                        Thời gian dự kiến:{' '}
                        <strong className="text-[#1E293B] dark:text-[#F3EFE6]">~{estMinutes} phút</strong> · Tối ưu 90%
                        xác suất nhớ sâu.
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="mt-3.5 text-xl font-extrabold text-[#065F46] sm:text-2xl dark:text-emerald-300">
                        Bạn đã hoàn thành toàn bộ thẻ đến hạn!
                      </div>
                      <p className="mt-1 text-sm text-[#57534E] dark:text-[#B5AEA4]">
                        Tuyệt vời! Bạn có thể học bài mới trong lộ trình JLPT hoặc luyện{' '}
                        <Link href="/reading" className="font-bold text-[#92400E] underline dark:text-[#FBBF24]">
                          Đọc hiểu &amp; Shadowing
                        </Link>
                        .
                      </p>
                    </>
                  )}
                </div>

                <div className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl border-[1.5px] border-[#1E293B] bg-white text-2xl font-extrabold text-[#1E293B] shadow-[3px_3px_0_#1E293B] sm:flex dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#FACC15] dark:shadow-[3px_3px_0_#070605]">
                  復
                </div>
              </div>

              {/* Active FSRS Decks Preview */}
              <div className="mt-4 border-t border-[#1E293B]/15 pt-3.5 dark:border-[#5C5349]/40">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                    <Layers className="h-3.5 w-3.5 text-[#92400E] dark:text-[#FBBF24]" />
                    Bộ thẻ FSRS của bạn
                  </span>
                  <Link
                    href="/srs"
                    className="text-[11px] font-extrabold text-[#92400E] hover:underline dark:text-[#FBBF24]"
                  >
                    Tất cả {decks.length} bộ →
                  </Link>
                </div>

                {statsQuery.isLoading ? (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-14 animate-pulse rounded-xl bg-white/70 dark:bg-[#2F2A24]" />
                    ))}
                  </div>
                ) : topDecks.length > 0 ? (
                  <div className={`grid grid-cols-1 gap-2 ${topDecksGridClass}`}>
                    {topDecks.map((deck) => {
                      const deckDue = deck.dueCount ?? 0;
                      const deckHref =
                        deckDue > 0
                          ? `/srs/review?deckId=${encodeURIComponent(deck.id)}`
                          : `/srs?deckId=${encodeURIComponent(deck.id)}`;
                      return (
                        <Link
                          key={deck.id}
                          href={deckHref}
                          className="kf-card-interactive group flex min-w-0 flex-col justify-between rounded-xl border-[1.25px] border-[#1E293B] bg-white px-3 py-2 hover:bg-[#FEF9E7] hover:shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:hover:bg-[#2F2A24] dark:hover:shadow-[2px_2px_0_#070605]"
                        >
                          <div className="truncate text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                            {deck.name}
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-1.5">
                            <span className="text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                              {deck.cardCount ?? 0} thẻ
                            </span>
                            <span
                              className={`rounded-full border px-1.5 py-0.2 text-[10px] font-extrabold ${
                                deckDue > 0
                                  ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B] dark:border-[#5C5349]'
                                  : 'border-[#059669]/40 bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                              }`}
                            >
                              {deckDue > 0 ? `${deckDue} đến hạn` : 'Đã xong'}
                            </span>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#1E293B]/20 bg-white/80 px-3 py-2 text-xs font-medium text-[#57534E] dark:border-[#36302A] dark:bg-[#1D1A17] dark:text-[#B5AEA4]">
                    Lưu từ mới từ{' '}
                    <Link href="/dictionary" className="font-bold text-[#92400E] underline dark:text-[#FBBF24]">
                      Từ điển
                    </Link>{' '}
                    hoặc{' '}
                    <Link href="/courses" className="font-bold text-[#92400E] underline dark:text-[#FBBF24]">
                      Bài học
                    </Link>{' '}
                    để tự động tạo bộ thẻ FSRS theo chủ đề.
                  </div>
                )}
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-2.5 pt-1 sm:flex-row sm:flex-wrap sm:items-center">
              <Link
                href="/srs/review"
                className="kf-btn-ink inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-5 py-2.5 text-sm font-extrabold shadow-[3px_3px_0_#FACC15] sm:w-auto"
              >
                {totalDue > 0 ? 'BẮT ĐẦU ÔN TẬP FSRS' : 'Mở phiên ôn tập'}
                <ArrowRight className="h-4 w-4 shrink-0" />
              </Link>
              <Link
                href="/srs"
                className="kf-btn-outline inline-flex min-h-[44px] w-full items-center justify-center px-4 py-2.5 text-sm font-bold sm:w-auto"
              >
                Quản lý bộ thẻ ({stats?.totalCards ?? 0})
              </Link>
            </div>
          </section>

          {/* RIGHT: Daily Quests & XP Progress */}
          <section className="kf-card kf-shadow flex min-w-0 flex-col justify-between p-4 sm:p-6">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                  <Trophy className="h-4.5 w-4.5 shrink-0 text-[#B45309] dark:text-[#FACC15]" />
                  Nhiệm vụ hàng ngày
                </h2>
                <span className="shrink-0 rounded-full border border-[#1E293B] bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-extrabold text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300">
                  {todayXp} / {dailyXpGoal} XP
                </span>
              </div>

              {/* Daily XP bar */}
              <div className="mt-3">
                <div className="h-3 w-full overflow-hidden rounded-full border-[1.5px] border-[#1E293B] bg-[#FCF9F0] dark:border-[#5C5349] dark:bg-[#26221E]">
                  <div
                    className="h-full w-full origin-left bg-[#FACC15] transition-transform duration-300 ease-out"
                    style={{ transform: `scaleX(${xpPercent / 100})` }}
                  />
                </div>
                <div className="mt-1 flex justify-between text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                  <span>Tiến độ XP hôm nay</span>
                  <span>{xpPercent}% mục tiêu</span>
                </div>
              </div>

              {/* Quest checklist */}
              <div className="mt-3.5 space-y-2">
                {dailyQuests.length > 0 ? (
                  dailyQuests.map((q) => {
                    const pct = Math.min(
                      100,
                      Math.round((q.progressCount / Math.max(1, q.targetCount)) * 100),
                    );
                    return (
                      <div
                        key={q.id}
                        className={`flex min-w-0 items-center justify-between gap-2 rounded-xl border-[1.25px] px-3 py-2 sm:gap-3 ${
                          q.isCompleted
                            ? 'border-[#059669] bg-[#D1FAE5]/60 dark:border-emerald-700/60 dark:bg-emerald-950/45'
                            : 'border-[#E7E0CC] bg-[#FCF9F0] dark:border-[#36302A] dark:bg-[#26221E]'
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          {q.isCompleted ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#059669] dark:text-emerald-400" />
                          ) : (
                            <Circle className="h-4 w-4 shrink-0 text-[#A8A29E] dark:text-[#8E867B]" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-bold text-[#1E293B] dark:text-[#F3EFE6]">
                              {q.titleVi}
                            </div>
                            <div className="text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                              {q.progressCount}/{q.targetCount} ({pct}%)
                            </div>
                          </div>
                        </div>
                        <span className="shrink-0 rounded-lg border border-[#1E293B] bg-white px-2 py-0.5 text-xs font-extrabold text-[#92400E] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#FBBF24]">
                          +{q.rewardXp} XP
                        </span>
                      </div>
                    );
                  })
                ) : (
                  <div className="rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-4 text-xs font-medium text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
                    Hoàn thành phiên ôn FSRS hoặc 1 bài học hôm nay để tự động kích hoạt và nhận
                    thưởng XP nhiệm vụ ngày.
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* ======================================================
            BAND 3: 4-COLUMN QUICK STUDIO LAUNCHPAD
           ====================================================== */}
        <section
          aria-label="Lối tắt luyện tập nhanh"
          className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4"
        >
          <Link
            href="/ai"
            className="kf-shadow kf-card-interactive group flex min-w-0 flex-col justify-between rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FFE4E6]/70 p-4 dark:border-[#5C5349] dark:bg-rose-950/40 dark:hover:bg-rose-950/55"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] dark:border-[#5C5349]">
                <Bot className="h-4.5 w-4.5 text-[#1E293B]" />
              </div>
              <span className="rounded-full border border-[#1E293B] bg-white px-2 py-0.5 text-[10px] font-extrabold text-[#065F46] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-emerald-300">
                {aiRemaining}/{aiLimit} lượt
              </span>
            </div>
            <div className="mt-3">
              <div className="text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">AI Tutor Studio</div>
              <p className="mt-0.5 text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">
                Chấm bài viết &amp; Giải thích câu khó
              </p>
            </div>
            <div className="mt-3 inline-flex items-center gap-1 text-xs font-extrabold text-[#1E293B] group-hover:underline dark:text-rose-300">
              Mở AI Tutor
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 ease-out group-hover:translate-x-0.5" />
            </div>
          </Link>

          <Link
            href="/reading"
            className="kf-shadow kf-card-interactive group flex min-w-0 flex-col justify-between rounded-2xl border-[1.5px] border-[#1E293B] bg-[#E0F2FE]/70 p-4 dark:border-[#5C5349] dark:bg-sky-950/40 dark:hover:bg-sky-950/55"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-white dark:border-[#5C5349] dark:bg-[#1D1A17]">
                <Headphones className="h-4.5 w-4.5 text-[#075985] dark:text-sky-300" />
              </div>
              <span className="rounded-full border border-[#1E293B] bg-white px-2 py-0.5 text-[10px] font-extrabold text-[#075985] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-sky-300">
                {shadowingStatsQuery.data?.totalSessions ?? 0} phiên
              </span>
            </div>
            <div className="mt-3">
              <div className="text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">Đọc &amp; Shadowing</div>
              <p className="mt-0.5 text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">
                {shadowingStatsQuery.data?.totalSentencesPracticed ?? 0} câu nhại giọng · Hội thoại nhập vai
              </p>
            </div>
            <div className="mt-3 inline-flex items-center gap-1 text-xs font-extrabold text-[#075985] group-hover:underline dark:text-sky-300">
              Đọc &amp; Nhập vai
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 ease-out group-hover:translate-x-0.5" />
            </div>
          </Link>

          <Link
            href="/exams"
            className="kf-shadow kf-card-interactive group flex min-w-0 flex-col justify-between rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FEF6D8] p-4 dark:border-[#5C5349] dark:bg-[#2D2516] dark:hover:bg-[#362C1A]"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-white dark:border-[#5C5349] dark:bg-[#1D1A17]">
                <ClipboardCheck className="h-4.5 w-4.5 text-[#92400E] dark:text-[#FBBF24]" />
              </div>
              <span className="rounded-full border border-[#1E293B] bg-white px-2 py-0.5 text-[10px] font-extrabold text-[#92400E] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-amber-300">
                Chuẩn 3 phần
              </span>
            </div>
            <div className="mt-3">
              <div className="text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">Phòng Thi Thử JLPT</div>
              <p className="mt-0.5 text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">
                Chấm điểm liệt 19/60 &amp; đẩy câu sai vào SRS
              </p>
            </div>
            <div className="mt-3 inline-flex items-center gap-1 text-xs font-extrabold text-[#92400E] group-hover:underline dark:text-amber-300">
              Vào phòng thi
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 ease-out group-hover:translate-x-0.5" />
            </div>
          </Link>

          <Link
            href="/dictionary"
            className="kf-shadow kf-card-interactive group flex min-w-0 flex-col justify-between rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-4 hover:bg-[#FCF9F0] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:hover:bg-[#26221E]"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FBF2D5] dark:border-[#5C5349] dark:bg-[#2D2516]">
                <Search className="h-4.5 w-4.5 text-[#1E293B] dark:text-[#FACC15]" />
              </div>
              <span className="rounded-full border border-[#1E293B] bg-[#FBF2D5] px-2 py-0.5 text-[10px] font-extrabold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-amber-200">
                {dictStats
                  ? `${VI_NUMBER_FORMATTER.format(dictStats.kanjiCount)} Kanji`
                  : 'Kanji SVG'}
              </span>
            </div>
            <div className="mt-3">
              <div className="text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">Từ điển &amp; Kanji</div>
              <p className="mt-0.5 text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">
                {dictStats
                  ? `${VI_NUMBER_FORMATTER.format(dictStats.dictCount)} mục từ · Hán Việt & nét viết`
                  : 'Tra từ Việt-Anh, Hán Việt & thứ tự nét'}
              </p>
            </div>
            <div className="mt-3 inline-flex items-center gap-1 text-xs font-extrabold text-[#1E293B] group-hover:underline dark:text-[#F3EFE6]">
              Tra cứu ngay
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 ease-out group-hover:translate-x-0.5" />
            </div>
          </Link>
        </section>

        {/* ======================================================
            BAND 4: CURRENT JLPT PATH + 6-MONTH HEATMAP (SIDE-BY-SIDE)
           ====================================================== */}
        <div className="mt-5 grid items-stretch gap-5 lg:grid-cols-[1fr_1.35fr]">
          {/* LEFT: Current JLPT Course Progress */}
          <section className="kf-card kf-shadow flex min-w-0 flex-col justify-between p-4 sm:p-6">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                  <BookOpen className="h-4.5 w-4.5 shrink-0 text-[#0369A1] dark:text-sky-400" />
                  Lộ trình JLPT hiện tại
                </h2>
                <Link
                  href="/courses"
                  className="shrink-0 text-xs font-extrabold text-[#1E293B] underline decoration-[#FACC15] decoration-2 underline-offset-4 dark:text-[#F3EFE6]"
                >
                  Tất cả N5–N2
                </Link>
              </div>

              {coursesQuery.isLoading ? (
                <div className="mt-4 h-36 animate-pulse rounded-xl bg-[#FCF9F0] dark:bg-[#26221E]" />
              ) : primaryCourse ? (
                <div className="mt-3.5 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-4 dark:border-[#5C5349] dark:bg-[#26221E]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <JlptBadge level={primaryCourse.jlptLevel} prefix="Khóa JLPT " />
                    <span className="text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
                      {primaryCompleted}/{primaryTotal} bài
                    </span>
                  </div>
                  <h3 className="mt-2 text-base font-extrabold text-[#1E293B] sm:text-lg dark:text-[#F3EFE6]">
                    {primaryCourse.title}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                    {primaryCourse.description}
                  </p>

                  <div className="mt-3.5 flex items-center gap-3">
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full border-[1.5px] border-[#1E293B] bg-white dark:border-[#5C5349] dark:bg-[#1D1A17]">
                      <div
                        className="h-full w-full origin-left bg-[#38BDF8] transition-transform duration-300 ease-out"
                        style={{ transform: `scaleX(${primaryPercent / 100})` }}
                      />
                    </div>
                    <span className="text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">{primaryPercent}%</span>
                  </div>

                  <div className="mt-3.5">
                    <Link
                      href={`/courses/${encodeURIComponent(primaryCourse.code)}`}
                      className="kf-btn-ink inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 px-4 py-2 text-xs font-extrabold sm:min-h-0 sm:w-auto"
                    >
                      Học tiếp bài mới
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="mt-4 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-4 text-sm text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
                  Chưa tải được danh sách khóa học. Hãy vào trang{' '}
                  <Link href="/courses" className="font-bold underline dark:text-[#F3EFE6]">
                    Lộ trình N5–N2
                  </Link>
                  .
                </div>
              )}
            </div>

            {/* Compact level chips */}
            {courses.length > 0 && (
              <div className="mt-3.5 grid grid-cols-4 gap-1.5 sm:gap-2">
                {courses.map((c) => {
                  const pct =
                    c.progressPercent ??
                    ((c.lessonCount ?? 0) > 0
                      ? Math.round(((c.completedLessons ?? 0) / (c.lessonCount ?? 1)) * 100)
                      : 0);
                  const isCurrent = c.code === primaryCourse?.code;
                  return (
                    <Link
                      key={c.code}
                      href={`/courses/${encodeURIComponent(c.code)}`}
                      className={`min-w-0 rounded-xl border-[1.25px] px-1.5 py-2 text-center transition-[background-color,border-color] duration-150 hover:bg-[#FBF2D5] sm:px-2.5 dark:hover:bg-[#2F2A24] ${
                        isCurrent
                          ? 'border-[#1E293B] bg-[#FEF3C7] shadow-[2px_2px_0_#1E293B] dark:border-[#FACC15] dark:bg-[#2D2516] dark:shadow-[2px_2px_0_#070605]'
                          : 'border-[#1E293B]/60 bg-white dark:border-[#4A423A] dark:bg-[#26221E]'
                      }`}
                    >
                      <div className="text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">{c.jlptLevel}</div>
                      <div className="text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">{pct}%</div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* RIGHT: 6-Month Activity Heatmap (Isolated Memo Component) */}
          <ActivityHeatmap
            entries={heatmapEntries}
            days={heatmapData?.days ?? 180}
            totalActiveDays={heatmapData?.totalActiveDays ?? 0}
            currentStreak={heatmapData?.currentStreak ?? user?.currentStreak ?? 0}
            isLoading={heatmapQuery.isLoading}
          />
        </div>

        {/* ======================================================
            BAND 5: BADGES + WEEKLY LEADERBOARD (ALIGNED BOTTOMS)
           ====================================================== */}
        <div className="mt-5 grid items-stretch gap-5 lg:grid-cols-[1.35fr_1fr]">
          {/* LEFT: Huy hiệu thành tích (Badges) */}
          <section className="kf-card kf-shadow flex min-w-0 flex-col p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                <Award className="h-4.5 w-4.5 text-[#B45309] dark:text-[#FACC15]" />
                Huy hiệu thành tích
              </h2>
              <span className="rounded-full border border-[#1E293B] bg-[#FACC15] px-2.5 py-0.5 text-xs font-extrabold text-[#1E293B] dark:border-[#5C5349]">
                {badgesData?.earnedCount ?? 0} / {badgesData?.totalCount ?? 0} đã đạt
              </span>
            </div>

            {badgesQuery.isLoading ? (
              <div className="mt-3.5 grid gap-2.5 sm:grid-cols-2">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-20 animate-pulse rounded-2xl bg-[#FCF9F0] dark:bg-[#26221E]" />
                ))}
              </div>
            ) : badgesList.length === 0 ? (
              <div className="mt-3.5 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-4 text-center text-xs font-semibold text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
                Hoàn thành bài học, phiên ôn FSRS hoặc đề thi JLPT để mở khóa các huy hiệu đầu tiên!
              </div>
            ) : (
              <div className="mt-3.5 grid gap-2 sm:grid-cols-2">
                {badgesList.map((badge) => (
                  <div
                    key={badge.id || badge.code}
                    className={`flex items-start gap-2.5 rounded-xl border-[1.5px] px-3 py-2.5 transition-[background-color,border-color,opacity] duration-150 ${
                      badge.earned
                        ? 'border-[#1E293B] bg-[#FEF9E7] shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:bg-[#2D2516] dark:shadow-[2px_2px_0_#070605]'
                        : 'border-[#E7E0CC] bg-[#FCF9F0] opacity-80 dark:border-[#36302A] dark:bg-[#26221E]'
                    }`}
                  >
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-[1.5px] ${
                        badge.earned
                          ? 'border-[#1E293B] bg-[#FACC15] dark:border-[#5C5349]'
                          : 'border-[#D6CFC0] bg-white dark:border-[#36302A] dark:bg-[#1D1A17]'
                      }`}
                    >
                      {renderBadgeIcon(badge.iconKey, badge.earned)}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`truncate text-xs font-extrabold ${
                            badge.earned
                              ? 'text-[#1E293B] dark:text-[#F3EFE6]'
                              : 'text-[#57534E] dark:text-[#B5AEA4]'
                          }`}
                        >
                          {badge.titleVi}
                        </span>
                        {badge.earned ? (
                          <span className="shrink-0 rounded-full border border-[#059669] bg-[#D1FAE5] px-1.5 py-0.2 text-[10px] font-extrabold text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                            Đã đạt
                          </span>
                        ) : (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-[#A8A29E] dark:text-[#8E867B]" />
                        )}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[#57534E] dark:text-[#B5AEA4]">
                        {badge.descriptionVi}
                      </p>
                      {badge.earned && badge.earnedAt && (
                        <p className="mt-0.5 text-[10px] font-bold text-[#92400E] dark:text-[#FBBF24]">
                          Đạt ngày {VI_DATE_FORMATTER.format(new Date(badge.earnedAt))}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* RIGHT: Bảng xếp hạng tuần (Bottom-aligned with Badges) */}
          <section className="kf-card kf-shadow flex min-w-0 flex-col justify-between gap-3 p-4 sm:p-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                  <Medal className="h-4.5 w-4.5 text-[#B45309] dark:text-[#FACC15]" />
                  Bảng xếp hạng tuần
                </h2>
                {leaderboardData?.isoWeek && (
                  <span className="rounded-full border border-[#1E293B] bg-[#FBF2D5] px-2.5 py-0.5 text-[11px] font-extrabold text-[#92400E] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-amber-300">
                    {leaderboardData.isoWeek}
                  </span>
                )}
              </div>

              {leaderboardQuery.isLoading ? (
                <div className="space-y-2">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-12 animate-pulse rounded-xl bg-[#FCF9F0] dark:bg-[#26221E]" />
                  ))}
                </div>
              ) : leaderboardEntries.length === 0 ? (
                <div className="rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-4 text-center text-xs font-semibold text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
                  Chưa có học viên nào tích lũy XP tuần này. Hãy ôn thẻ FSRS hoặc luyện Hội thoại
                  nhập vai để dẫn đầu bảng!
                </div>
              ) : (
                <div className="space-y-2">
                  {leaderboardEntries.map((entry) => {
                    const rankBadgeStyle =
                      entry.rank === 1
                        ? 'bg-[#FACC15] text-[#1E293B] border-[#1E293B] dark:border-[#5C5349]'
                        : entry.rank === 2
                          ? 'bg-[#E0F2FE] text-[#075985] border-[#1E293B] dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-700/60'
                          : entry.rank === 3
                            ? 'bg-[#FED7AA] text-[#9A3412] border-[#1E293B] dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700/60'
                            : 'bg-white text-[#57534E] border-[#E7E0CC] dark:bg-[#1D1A17] dark:text-[#B5AEA4] dark:border-[#36302A]';

                    return (
                      <div
                        key={entry.userId}
                        className={`flex items-center justify-between gap-3 rounded-xl border-[1.25px] px-3 py-2 ${
                          entry.isCurrentUser
                            ? 'border-[#1E293B] bg-[#FEF3C7] shadow-[2px_2px_0_#1E293B] dark:border-[#FACC15] dark:bg-[#2D2516] dark:shadow-[2px_2px_0_#070605]'
                            : 'border-[#E7E0CC] bg-[#FCF9F0] dark:border-[#36302A] dark:bg-[#26221E]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-xs font-extrabold ${rankBadgeStyle}`}
                          >
                            {entry.rank === 1 ? <Crown className="h-3.5 w-3.5" /> : `#${entry.rank}`}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                                {entry.displayName}
                              </span>
                              {entry.isCurrentUser && (
                                <span className="rounded-md bg-[#1E293B] px-1.5 py-0.2 text-[10px] font-extrabold text-[#FACC15] dark:bg-[#FACC15] dark:text-[#141210]">
                                  Bạn
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                              Mục tiêu JLPT {entry.jlptTarget || 'N4'}
                            </div>
                          </div>
                        </div>

                        <span className="shrink-0 rounded-lg border border-[#1E293B] bg-white px-2.5 py-1 text-xs font-extrabold text-[#065F46] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-emerald-300">
                          {entry.weeklyXp} XP
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-3">
              {leaderboardData && (
                <div className="rounded-xl border border-[#1E293B]/25 bg-[#FBF2D5]/80 px-3.5 py-2.5 dark:border-[#5C5349] dark:bg-[#2D2516]">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs font-bold text-[#1E293B] dark:text-[#F3EFE6]">
                    <span>Hạng tuần này của bạn</span>
                    <span className="font-extrabold text-[#92400E] dark:text-[#FBBF24]">
                      {leaderboardData.currentUserRank
                        ? `Hạng #${leaderboardData.currentUserRank} · ${leaderboardData.currentUserXp} XP`
                        : `${leaderboardData.currentUserXp} XP (Chưa xếp hạng)`}
                    </span>
                  </div>
                  {(() => {
                    const weeklyTarget = Math.max(350, dailyXpGoal * 7);
                    const weeklyPct = Math.min(
                      100,
                      Math.round(((leaderboardData.currentUserXp ?? 0) / weeklyTarget) * 100),
                    );
                    return (
                      <div className="mt-2">
                        <div className="h-2 w-full overflow-hidden rounded-full border border-[#1E293B] bg-white dark:border-[#5C5349] dark:bg-[#1D1A17]">
                          <div
                            className="h-full w-full origin-left bg-[#34D399] transition-transform duration-300 ease-out"
                            style={{ transform: `scaleX(${weeklyPct / 100})` }}
                          />
                        </div>
                        <div className="mt-1 flex justify-between text-[10px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                          <span>Mục tiêu tuần ({weeklyTarget} XP)</span>
                          <span>{weeklyPct}%</span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {leaderboardEntries.length < 5 && (
                <div className="rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-3 dark:border-[#36302A] dark:bg-[#26221E]">
                  <div className="mb-2 text-[11px] font-extrabold uppercase tracking-wide text-[#57534E] dark:text-[#B5AEA4]">
                    Cách tích điểm XP tuần này
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {WEEKLY_XP_WAYS.map((way) => (
                      <Link
                        key={way.label}
                        href={way.href}
                        className="flex min-w-0 items-center justify-between gap-1.5 rounded-lg border border-[#E7E0CC] bg-white px-2.5 py-2 text-[11px] font-bold text-[#1E293B] transition-[background-color,border-color] duration-150 hover:border-[#1E293B] hover:bg-[#FEF9E7] sm:py-1.5 dark:border-[#36302A] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:border-[#5C5349] dark:hover:bg-[#2F2A24]"
                      >
                        <span className="truncate">{way.label}</span>
                        <span className="shrink-0 font-extrabold text-[#065F46] dark:text-emerald-300">{way.reward}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <RequireAuth>
      <DashboardContent />
    </RequireAuth>
  );
}
