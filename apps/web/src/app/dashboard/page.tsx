'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BookOpen,
  Brain,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Flame,
  Headphones,
  Search,
  ShieldCheck,
  Sparkles,
  Trophy,
  Zap,
} from 'lucide-react';
import { AppNavbar } from '@/components/app-navbar';
import { RequireAuth, useAuth } from '@/components/auth-provider';
import { getDueCountFromUser, JlptBadge } from '@/components/ui-helpers';
import { curriculumApi, readingApi, srsApi, usersApi } from '@/lib/api';

function DashboardContent() {
  const { user: authUser } = useAuth();

  const meQuery = useQuery({
    queryKey: ['users', 'me'],
    queryFn: () => usersApi.getMe(),
    initialData: authUser ?? undefined,
  });

  const dueQuery = useQuery({
    queryKey: ['srs', 'due', 'summary'],
    queryFn: () => srsApi.getDue({ limit: 50 }),
  });

  const statsQuery = useQuery({
    queryKey: ['srs', 'stats'],
    queryFn: () => srsApi.getStats(),
  });

  const coursesQuery = useQuery({
    queryKey: ['courses'],
    queryFn: () => curriculumApi.getCourses(),
  });

  const shadowingStatsQuery = useQuery({
    queryKey: ['reading', 'shadowing-stats'],
    queryFn: () => readingApi.getShadowingStats(),
  });

  const user = meQuery.data ?? authUser;
  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Học viên';

  const dueCards = dueQuery.data?.cards ?? [];
  const totalDue =
    dueQuery.data?.summary?.totalDue ??
    dueQuery.data?.counts?.total ??
    (dueQuery.isSuccess ? dueCards.length : getDueCountFromUser(user));

  const newDue =
    dueQuery.data?.counts?.new ??
    dueQuery.data?.summary?.newCount ??
    user?.srsSummary?.newAvailable ??
    dueCards.filter((c) => c.state === 0).length;
  const reviewDue = Math.max(0, totalDue - newDue);
  const estMinutes = Math.max(1, Math.ceil(totalDue * 0.3));

  const dailyQuests = user?.dailyQuests ?? [];
  const todayXp = user?.todayXp ?? 0;
  const dailyXpGoal = user?.dailyXpGoal ?? 50;
  const xpPercent = Math.min(100, Math.round((todayXp / Math.max(1, dailyXpGoal)) * 100));

  const aiRemaining = user?.aiQuotaRemaining?.roleplayTurns ?? 30;
  const aiLimit = 30;

  const courses = coursesQuery.data ?? [];
  const primaryCourse =
    courses.find((c) => c.jlptLevel === user?.currentLevel) ||
    courses.find((c) => c.jlptLevel === user?.targetLevel) ||
    courses[0];

  const primaryTotal = primaryCourse?.lessonCount ?? 0;
  const primaryCompleted = primaryCourse?.completedLessons ?? 0;
  const primaryPercent =
    primaryCourse?.progressPercent ??
    (primaryTotal > 0 ? Math.round((primaryCompleted / primaryTotal) * 100) : 0);

  const stats = statsQuery.data;
  const retention = stats?.trueRetentionRate;
  const reviewedToday =
    stats?.reviewedToday ?? stats?.todayReviews ?? user?.todayReviewsCount ?? 0;

  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B]">
      <AppNavbar dueCountOverride={totalDue} />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {/* Greeting Header Row — Spec 05 Wireframe Màn 1 */}
        <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl">
                Chào {displayName}!
              </h1>
              <JlptBadge level={user?.targetLevel || 'N4'} prefix="Mục tiêu JLPT " />
            </div>
            <p className="mt-1 text-sm text-[#57534E]">
              Trình độ hiện tại: <strong className="text-[#1E293B]">{user?.currentLevel || 'N5'}</strong> ·{' '}
              Mục tiêu {user?.dailyNewCards ?? 15} thẻ mới/ngày ·{' '}
              <Link href="/onboarding" className="font-bold text-[#92400E] underline underline-offset-2">
                Điều chỉnh
              </Link>
            </p>
          </div>

          <div className="inline-flex items-center gap-2 self-start rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-xs font-bold text-[#1E293B] shadow-[2px_2px_0_#1E293B]">
            <Sparkles className="h-4 w-4 text-[#B45309]" />
            <span>
              Quota AI hôm nay:{' '}
              <strong className="text-[#065F46]">
                {aiRemaining}/{aiLimit} lượt
              </strong>
            </span>
          </div>
        </div>

        {/* Main 2x2 Bento Dashboard Grid */}
        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          {/* TOP LEFT: FSRS Due Hero CTA Card */}
          <section className="kf-card kf-shadow relative overflow-hidden bg-[#FBF2D5] p-6 sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-[#FACC15] px-3 py-0.5 text-xs font-extrabold text-[#1E293B]">
                  <Brain className="h-3.5 w-3.5" />
                  KHU VỰC ÔN TẬP HÔM NAY (FSRS-5)
                </span>

                {dueQuery.isLoading ? (
                  <div className="mt-4 h-12 w-56 animate-pulse rounded-xl bg-white/70" />
                ) : totalDue > 0 ? (
                  <>
                    <div className="mt-4 flex items-baseline gap-2.5">
                      <span className="text-4xl font-extrabold tracking-tight text-[#1E293B] sm:text-5xl">
                        {totalDue}
                      </span>
                      <span className="text-base font-bold text-[#57534E]">
                        thẻ cần ôn ({reviewDue} Ôn + {newDue} Mới)
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-medium text-[#57534E]">
                      Thời gian dự kiến: <strong className="text-[#1E293B]">~{estMinutes} phút</strong> · Tối ưu 90% xác suất nhớ sâu.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="mt-4 text-2xl font-extrabold text-[#065F46]">
                      Bạn đã hoàn thành toàn bộ thẻ đến hạn!
                    </div>
                    <p className="mt-1.5 text-sm text-[#57534E]">
                      Tuyệt vời! Bạn có thể học bài mới trong lộ trình JLPT hoặc luyện{' '}
                      <Link href="/reading" className="font-bold text-[#92400E] underline">
                        Đọc hiểu &amp; Shadowing
                      </Link>
                      .
                    </p>
                  </>
                )}
              </div>

              <div className="hidden h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-[1.5px] border-[#1E293B] bg-white text-3xl font-extrabold text-[#1E293B] shadow-[3px_3px_0_#1E293B] sm:flex">
                復
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                href="/srs/review"
                className="kf-btn-ink inline-flex items-center gap-2 px-6 py-3 text-sm font-extrabold shadow-[3px_3px_0_#FACC15]"
              >
                {totalDue > 0 ? 'BẮT ĐẦU ÔN TẬP FSRS' : 'Mở phiên ôn tập'}
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/srs" className="kf-btn-outline px-4 py-2.5 text-sm font-bold">
                Quản lý bộ thẻ ({stats?.totalCards ?? 0})
              </Link>
            </div>
          </section>

          {/* TOP RIGHT: Daily Quests & XP Progress */}
          <section className="kf-card kf-shadow p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B]">
                <Trophy className="h-4.5 w-4.5 text-[#B45309]" />
                Nhiệm vụ hàng ngày
              </h2>
              <span className="rounded-full border border-[#1E293B] bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-extrabold text-[#92400E]">
                {todayXp} / {dailyXpGoal} XP
              </span>
            </div>

            {/* Daily XP bar */}
            <div className="mt-3">
              <div className="h-3 w-full overflow-hidden rounded-full border-[1.5px] border-[#1E293B] bg-[#FCF9F0]">
                <div
                  className="h-full bg-[#FACC15] transition-all duration-300"
                  style={{ width: `${xpPercent}%` }}
                />
              </div>
              <div className="mt-1 flex justify-between text-[11px] font-semibold text-[#57534E]">
                <span>Tiến độ XP hôm nay</span>
                <span>{xpPercent}% mục tiêu</span>
              </div>
            </div>

            {/* Quest checklist */}
            <div className="mt-4 space-y-2.5">
              {dailyQuests.length > 0 ? (
                dailyQuests.map((q) => {
                  const pct = Math.min(
                    100,
                    Math.round((q.progressCount / Math.max(1, q.targetCount)) * 100),
                  );
                  return (
                    <div
                      key={q.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border-[1.25px] px-3.5 py-2.5 ${
                        q.isCompleted
                          ? 'border-[#059669] bg-[#D1FAE5]/60'
                          : 'border-[#E7E0CC] bg-[#FCF9F0]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {q.isCompleted ? (
                          <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-[#059669]" />
                        ) : (
                          <Circle className="h-4.5 w-4.5 shrink-0 text-[#A8A29E]" />
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-[#1E293B]">
                            {q.titleVi}
                          </div>
                          <div className="text-[11px] font-semibold text-[#57534E]">
                            {q.progressCount}/{q.targetCount} ({pct}%)
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-lg border border-[#1E293B] bg-white px-2 py-0.5 text-xs font-extrabold text-[#92400E]">
                        +{q.rewardXp} XP
                      </span>
                    </div>
                  );
                })
              ) : (
                <div className="rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-4 text-xs font-medium text-[#57534E]">
                  Hoàn thành phiên ôn FSRS hoặc 1 bài học hôm nay để tự động kích hoạt và nhận thưởng XP nhiệm vụ ngày.
                </div>
              )}
            </div>
          </section>

          {/* BOTTOM LEFT: Current JLPT Course Progress */}
          <section className="kf-card kf-shadow p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B]">
                <BookOpen className="h-4.5 w-4.5 text-[#0369A1]" />
                Lộ trình JLPT hiện tại
              </h2>
              <Link
                href="/courses"
                className="text-xs font-extrabold text-[#1E293B] underline decoration-[#FACC15] decoration-2 underline-offset-4"
              >
                Xem tất cả N5–N2
              </Link>
            </div>

            {coursesQuery.isLoading ? (
              <div className="mt-4 h-32 animate-pulse rounded-xl bg-[#FCF9F0]" />
            ) : primaryCourse ? (
              <div className="mt-4 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <JlptBadge level={primaryCourse.jlptLevel} prefix="Khóa JLPT " />
                  <span className="text-xs font-bold text-[#57534E]">
                    {primaryCompleted}/{primaryTotal} bài hoàn thành
                  </span>
                </div>
                <h3 className="mt-2.5 text-lg font-extrabold text-[#1E293B]">
                  {primaryCourse.title}
                </h3>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#57534E]">
                  {primaryCourse.description}
                </p>

                <div className="mt-4 flex items-center gap-3">
                  <div className="h-3 flex-1 overflow-hidden rounded-full border-[1.5px] border-[#1E293B] bg-white">
                    <div
                      className="h-full bg-[#38BDF8] transition-all"
                      style={{ width: `${primaryPercent}%` }}
                    />
                  </div>
                  <span className="text-xs font-extrabold text-[#1E293B]">{primaryPercent}%</span>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <Link
                    href={`/courses/${encodeURIComponent(primaryCourse.code)}`}
                    className="kf-btn-ink inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold"
                  >
                    Học tiếp
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <div className="flex flex-wrap items-center gap-3">
                    <Link
                      href="/reading"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#075985] hover:text-[#1E293B]"
                    >
                      <Headphones className="h-3.5 w-3.5" />
                      Đọc &amp; Shadowing
                    </Link>
                    <Link
                      href="/exams"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#92400E] hover:text-[#1E293B]"
                    >
                      <ClipboardCheck className="h-3.5 w-3.5" />
                      Thi thử JLPT
                    </Link>
                    <Link
                      href="/dictionary"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#57534E] hover:text-[#1E293B]"
                    >
                      <Search className="h-3.5 w-3.5" />
                      Từ điển &amp; Kanji
                    </Link>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-4 text-sm text-[#57534E]">
                Chưa tải được danh sách khóa học. Hãy vào trang{' '}
                <Link href="/courses" className="font-bold underline">
                  Lộ trình N5–N2
                </Link>
                .
              </div>
            )}

            {/* Compact level chips */}
            {courses.length > 0 && (
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {courses.map((c) => {
                  const pct =
                    c.progressPercent ??
                    ((c.lessonCount ?? 0) > 0
                      ? Math.round(((c.completedLessons ?? 0) / (c.lessonCount ?? 1)) * 100)
                      : 0);
                  return (
                    <Link
                      key={c.code}
                      href={`/courses/${encodeURIComponent(c.code)}`}
                      className="rounded-xl border-[1.25px] border-[#1E293B] bg-white px-3 py-2 text-center transition hover:bg-[#FBF2D5]"
                    >
                      <div className="text-xs font-extrabold text-[#1E293B]">{c.jlptLevel}</div>
                      <div className="text-[11px] font-semibold text-[#57534E]">{pct}%</div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* BOTTOM RIGHT: Streak, XP & FSRS Stats */}
          <section className="kf-card kf-shadow p-6">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B]">
              <Flame className="h-4.5 w-4.5 fill-[#F97316] text-[#DC2626]" />
              Thói quen & Chỉ số ghi nhớ
            </h2>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FEF3C7] p-4">
                <div className="text-xs font-bold text-[#92400E]">Chuỗi hiện tại</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-3xl font-extrabold text-[#1E293B]">
                    {user?.currentStreak ?? 0}
                  </span>
                  <span className="text-xs font-bold text-[#92400E]">ngày</span>
                </div>
                <div className="mt-1 text-[11px] font-semibold text-[#57534E]">
                  Kỷ lục: {user?.longestStreak ?? 0} ngày
                </div>
              </div>

              <div className="rounded-2xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] p-4">
                <div className="text-xs font-bold text-[#065F46]">Tổng XP tích lũy</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-3xl font-extrabold text-[#1E293B]">
                    {user?.totalXp ?? 0}
                  </span>
                  <span className="text-xs font-bold text-[#065F46]">XP</span>
                </div>
                <div className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-[#065F46]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Streak Freeze: {user?.streakFreezeCount ?? 1}
                </div>
              </div>

              <div className="rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-4">
                <div className="text-xs font-bold text-[#57534E]">Đã ôn hôm nay</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-2xl font-extrabold text-[#1E293B]">{reviewedToday}</span>
                  <span className="text-xs font-bold text-[#57534E]">lượt thẻ</span>
                </div>
              </div>

              <div className="rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-4">
                <div className="flex items-center gap-1 text-xs font-bold text-[#57534E]">
                  <Zap className="h-3.5 w-3.5 text-[#0369A1]" />
                  True Retention
                </div>
                <div className="mt-1 text-2xl font-extrabold text-[#1E293B]">
                  {typeof retention === 'number' ? `${Math.round(retention)}%` : '—'}
                </div>
              </div>
            </div>

            {/* Smart Reading & Shadowing Quick-Launch Strip */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#E0F2FE]/65 p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-white">
                  <Headphones className="h-5 w-5 text-[#075985]" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-[#1E293B]">
                    Smart Reading &amp; Shadowing
                  </div>
                  <div className="text-xs font-semibold text-[#57534E]">
                    {shadowingStatsQuery.data?.totalSessions ?? 0} phiên ·{' '}
                    {shadowingStatsQuery.data?.totalSentencesPracticed ?? 0} câu đã nhại
                  </div>
                </div>
              </div>
              <Link
                href="/reading"
                className="kf-btn-ink inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold"
              >
                Luyện Shadowing
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            {/* JLPT Mock Exam Quick-Launch Strip */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FEF6D8] p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-white">
                  <ClipboardCheck className="h-5 w-5 text-[#92400E]" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-[#1E293B]">
                    Phòng Thi Thử JLPT N5–N2
                  </div>
                  <div className="text-xs font-semibold text-[#57534E]">
                    Đề chuẩn 3 phần · Chấm điểm liệt 19/60 · Đẩy câu sai vào SRS
                  </div>
                </div>
              </div>
              <Link
                href="/exams"
                className="kf-btn-outline inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold"
              >
                Thi thử ngay
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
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
