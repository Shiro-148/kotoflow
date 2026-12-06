'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { memo, useCallback, useEffect, useState, type MouseEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Bot,
  Brain,
  ChevronDown,
  ClipboardCheck,
  Flame,
  Headphones,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Shield,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { srsApi } from '@/lib/api';
import { prefetchNavRoute, scheduleIdleNavRouteWarmup } from '@/lib/route-prefetch';
import type { SrsStatsDto } from '@/lib/types';
import { useAuth } from './auth-provider';
import { getDueCountFromUser, JlptBadge } from './ui-helpers';

const NAV_LINKS = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, hasDueBadge: false },
  { href: '/courses', label: 'Lộ trình', icon: BookOpen, hasDueBadge: false },
  { href: '/srs', label: 'Ôn FSRS', icon: Brain, hasDueBadge: true },
  { href: '/reading', label: 'Đọc & Shadowing', icon: Headphones, hasDueBadge: false },
  { href: '/exams', label: 'Thi thử JLPT', icon: ClipboardCheck, hasDueBadge: false },
  { href: '/ai', label: 'AI Tutor', icon: Bot, hasDueBadge: false },
  { href: '/dictionary', label: 'Từ điển', icon: Search, hasDueBadge: false },
] as const;

const EXAM_TAKE_PATH_RE = /^\/exams\/[^/]+\/take(?:\/|$)/;

function shouldHidePersistentNavbar(pathname: string | null): boolean {
  if (!pathname) return true;
  if (pathname === '/') return true;
  if (pathname === '/login' || pathname.startsWith('/login/')) return true;
  if (pathname === '/register' || pathname.startsWith('/register/')) return true;
  if (pathname === '/srs/review' || pathname.startsWith('/srs/review/')) return true;
  if (EXAM_TAKE_PATH_RE.test(pathname)) return true;
  return false;
}

function isRouteActive(currentPath: string | null, href: string): boolean {
  return currentPath === href || (href !== '/' && Boolean(currentPath?.startsWith(`${href}/`)));
}

/**
 * Isolated memoized badge that passively observes ['srs', 'stats'] cache updates
 * without ever firing network requests, falling back to override or Auth user summary.
 */
const SrsDueBadge = memo(function SrsDueBadge({
  dueCountOverride,
  fallbackDueCount,
  isAuthenticated,
  shrink = false,
}: {
  dueCountOverride?: number;
  fallbackDueCount: number;
  isAuthenticated: boolean;
  shrink?: boolean;
}) {
  const { data: srsStats } = useQuery<SrsStatsDto>({
    queryKey: ['srs', 'stats'],
    queryFn: () => srsApi.getStats(),
    enabled: false,
  });

  if (!isAuthenticated && typeof dueCountOverride !== 'number') {
    return null;
  }

  const dueCount =
    typeof dueCountOverride === 'number'
      ? dueCountOverride
      : typeof srsStats?.dueNow === 'number'
        ? srsStats.dueNow
        : typeof srsStats?.dueCount === 'number'
          ? srsStats.dueCount
          : fallbackDueCount;

  if (dueCount <= 0) {
    return null;
  }

  return (
    <span
      className={`flex h-5 min-w-[20px] items-center justify-center rounded-full border border-[#1E293B] bg-[#FACC15] px-1.5 text-[10.5px] font-extrabold leading-none text-[#1E293B] tabular-nums ${
        shrink ? 'shrink-0' : ''
      }`}
    >
      {dueCount}
    </span>
  );
});

function AppNavbarInner({ dueCountOverride }: { dueCountOverride?: number }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, isAuthenticated, logout } = useAuth();

  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [showSlowProgress, setShowSlowProgress] = useState(false);

  // Clear optimistic pill, slow progress bar, and open overlays as soon as the route commits
  useEffect(() => {
    setPendingHref(null);
    setShowSlowProgress(false);
    setMobileOpen(false);
    setMenuOpen(false);
  }, [pathname]);

  // Reveal subtle 2px progress bar only when cold/slow transitions exceed 120ms, with 4s safety clear
  useEffect(() => {
    if (!pendingHref) {
      setShowSlowProgress(false);
      return;
    }
    const showTimer = window.setTimeout(() => {
      setShowSlowProgress(true);
    }, 120);
    const safetyTimer = window.setTimeout(() => {
      setPendingHref(null);
      setShowSlowProgress(false);
    }, 4000);
    return () => {
      window.clearTimeout(showTimer);
      window.clearTimeout(safetyTimer);
    };
  }, [pendingHref]);

  // Staggered idle warmup of the other 6 main nav route chunks (once per browser session)
  useEffect(() => {
    return scheduleIdleNavRouteWarmup(pathname, router);
  }, [pathname, router]);

  useEffect(() => {
    if (!mobileOpen && !menuOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMobileOpen(false);
        setMenuOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen, menuOpen]);

  const handlePrefetch = useCallback(
    (href: string) => {
      if (pathname === href) return;
      prefetchNavRoute(href, router, queryClient, isAuthenticated);
    },
    [pathname, router, queryClient, isAuthenticated],
  );

  const handleNavClick = useCallback(
    (e: MouseEvent<HTMLAnchorElement>, href: string, closeMobile = false) => {
      if (closeMobile) {
        setMobileOpen(false);
      }
      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      ) {
        return;
      }
      if (isRouteActive(pathname, href)) {
        return;
      }
      setPendingHref(href);
    },
    [pathname],
  );

  const fallbackDueCount =
    typeof user?.srsSummary?.dueNow === 'number'
      ? user.srsSummary.dueNow
      : getDueCountFromUser(user);
  const streak = user?.currentStreak ?? 0;
  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Học viên';
  const effectivePath = pendingHref ?? pathname;

  return (
    <header className="sticky top-0 z-30 border-b-[1.5px] border-[#1E293B]">
      {/* Opaque Washi surface layer (no backdrop-blur GPU readback) */}
      <div
        className="pointer-events-none absolute inset-0 z-0 bg-[#FCF9F0]/98"
        aria-hidden="true"
      />

      <div className="relative z-20 mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6 lg:px-8 xl:grid xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] xl:items-center xl:gap-3">
        {/* Brand */}
        <Link
          href={isAuthenticated ? '/dashboard' : '/'}
          onMouseEnter={isAuthenticated ? () => handlePrefetch('/dashboard') : undefined}
          onFocus={isAuthenticated ? () => handlePrefetch('/dashboard') : undefined}
          onClick={
            isAuthenticated ? (e) => handleNavClick(e, '/dashboard') : undefined
          }
          className="flex shrink-0 items-center gap-2.5 xl:justify-self-start"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] text-base font-extrabold leading-none text-[#1E293B] shadow-[2px_2px_0_#1E293B]">
            言
          </span>
          <span className="whitespace-nowrap text-[17px] font-extrabold tracking-tight text-[#1E293B] sm:text-lg">
            KotoFlow
          </span>
        </Link>

        {/* Desktop Nav — Unified Washi Editorial Pill Dock */}
        <nav
          aria-label="Điều hướng chính"
          className="hidden h-11 items-center gap-0.5 rounded-2xl border border-[#E4DCC6] bg-[#F3ECE0]/90 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] lg:inline-flex xl:justify-self-center xl:gap-1"
        >
          {NAV_LINKS.map((item) => {
            const active = isRouteActive(effectivePath, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                onMouseEnter={() => handlePrefetch(item.href)}
                onFocus={() => handlePrefetch(item.href)}
                onClick={(e) => handleNavClick(e, item.href)}
                className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border-[1.5px] px-2 text-[12px] font-bold transition-[transform,background-color,color,border-color,opacity] duration-150 min-[1140px]:px-2.5 xl:px-3 xl:text-[13px] ${
                  active
                    ? 'border-[#1E293B] bg-white text-[#1E293B] shadow-[2px_2px_0_#1E293B]'
                    : 'border-transparent text-[#57534E] hover:bg-white/65 hover:text-[#1E293B]'
                }`}
              >
                <span>{item.label}</span>
                {item.hasDueBadge && (
                  <SrsDueBadge
                    dueCountOverride={dueCountOverride}
                    fallbackDueCount={fallbackDueCount}
                    isAuthenticated={isAuthenticated}
                  />
                )}
              </Link>
            );
          })}
        </nav>

        {/* Right Controls */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-2.5 xl:justify-self-end">
          {isAuthenticated ? (
            <>
              <div
                title="Chuỗi ngày học liên tiếp"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] bg-[#FEF3C7] px-2.5 text-xs font-extrabold text-[#92400E] shadow-[2px_2px_0_#1E293B]"
              >
                <Flame className="h-3.5 w-3.5 shrink-0 fill-[#F97316] text-[#DC2626]" />
                <span className="tabular-nums">{streak}</span>
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    setMenuOpen((v) => !v);
                  }}
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  title={displayName}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-2.5 text-[13px] font-bold text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[transform,background-color,color,border-color,opacity] duration-150 hover:bg-[#FEF9E7]"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-[#E0F2FE] text-xs font-extrabold text-[#075985]">
                    {displayName.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden max-w-[120px] truncate sm:inline lg:hidden xl:inline xl:max-w-[96px]">
                    {displayName}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 text-[#57534E] transition-transform duration-150 ease-out ${
                      menuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {menuOpen && (
                  <>
                    <div
                      data-open="true"
                      className="kf-nav-backdrop fixed inset-0 z-30"
                      onClick={() => setMenuOpen(false)}
                      aria-hidden="true"
                    />
                    <div
                      role="menu"
                      data-open="true"
                      className="kf-card kf-shadow kf-nav-panel absolute right-0 z-40 mt-2 w-60 max-w-[calc(100vw-2rem)] origin-top-right p-2"
                    >
                      <div className="border-b border-[#EFE8D5] px-3 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-extrabold text-[#1E293B]">
                            {displayName}
                          </span>
                          <JlptBadge level={user?.targetLevel} prefix="Mục tiêu " />
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[#57534E]">{user?.email}</p>
                        <p className="mt-1.5 text-xs font-bold text-[#92400E]">
                          {user?.totalXp ?? 0} XP tích lũy
                        </p>
                      </div>

                      <div className="mt-1 space-y-1">
                        <Link
                          href="/onboarding"
                          role="menuitem"
                          onClick={() => setMenuOpen(false)}
                          className="flex min-h-[44px] items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-[#1E293B] transition-[transform,background-color,color,border-color,opacity] duration-150 hover:bg-[#FBF2D5]"
                        >
                          <SlidersHorizontal className="h-4 w-4 shrink-0 text-[#57534E]" />
                          <span className="truncate">Mục tiêu &amp; Cài đặt học</span>
                        </Link>
                        {user?.role === 'admin' && (
                          <Link
                            href="/admin"
                            role="menuitem"
                            onClick={() => setMenuOpen(false)}
                            className="flex min-h-[44px] items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-[#92400E] transition-[transform,background-color,color,border-color,opacity] duration-150 hover:bg-[#FEF3C7]"
                          >
                            <Shield className="h-4 w-4 shrink-0 text-[#92400E]" />
                            <span className="truncate">Quản trị</span>
                          </Link>
                        )}
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            void logout();
                          }}
                          className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-[#DC2626] transition-[transform,background-color,color,border-color,opacity] duration-150 hover:bg-[#FEE2E2]"
                        >
                          <LogOut className="h-4 w-4 shrink-0" />
                          <span>Đăng xuất</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
              <Link
                href="/login"
                className="hidden h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 text-[13px] font-bold text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[transform,background-color,color,border-color,opacity] duration-150 hover:bg-[#FEF9E7] min-[420px]:inline-flex"
              >
                Đăng nhập
              </Link>
              <Link
                href="/register"
                className="inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] px-3 text-[13px] font-bold text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[transform,background-color,color,border-color,opacity] duration-150 hover:bg-[#FDE047]"
              >
                Đăng ký
              </Link>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setMobileOpen((v) => !v);
            }}
            aria-expanded={mobileOpen}
            aria-controls={mobileOpen ? 'mobile-nav-drawer' : undefined}
            className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-white text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[transform,background-color,color,border-color,opacity] duration-150 after:absolute after:-inset-1 after:content-[''] hover:bg-[#FEF9E7] lg:hidden"
            aria-label={mobileOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Razor-thin GPU-only gold progress bar for slow transitions (>120ms) */}
      {showSlowProgress && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-30 h-[2px] overflow-hidden bg-[#FACC15]/25"
        >
          <div className="kf-nav-progress h-full w-full bg-[#EAB308]" />
        </div>
      )}

      {/* Lazy-mounted Mobile Nav Backdrop & Drawer (0 hidden DOM/SVGs on desktop) */}
      {mobileOpen && (
        <div className="lg:hidden">
          <div
            data-open="true"
            className="kf-nav-backdrop fixed inset-0 top-16 z-10 bg-[#1E293B]/35"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div
            id="mobile-nav-drawer"
            data-open="true"
            className="kf-nav-panel absolute inset-x-0 top-full z-20 max-h-[calc(100dvh-4rem)] origin-top overflow-y-auto overscroll-contain border-t border-[#E4DCC6] border-b-[1.5px] border-b-[#1E293B] bg-[#FCF9F0] px-4 py-3.5 shadow-[0_12px_28px_rgba(30,41,59,0.16)]"
          >
            <div className="mx-auto max-w-2xl space-y-3">
              <nav
                aria-label="Điều hướng di động"
                className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2"
              >
                {NAV_LINKS.map((item) => {
                  const Icon = item.icon;
                  const active = isRouteActive(effectivePath, item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      onMouseEnter={() => handlePrefetch(item.href)}
                      onFocus={() => handlePrefetch(item.href)}
                      onClick={(e) => handleNavClick(e, item.href, true)}
                      className={`flex min-h-[44px] min-w-0 items-center justify-between gap-2 rounded-xl border-[1.5px] px-3 py-2.5 text-sm font-bold transition-[transform,background-color,color,border-color,opacity] duration-150 ${
                        active
                          ? 'border-[#1E293B] bg-[#FBF2D5] text-[#1E293B] shadow-[2px_2px_0_#1E293B]'
                          : 'border-[#E4DCC6] bg-white text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.hasDueBadge && (
                        <SrsDueBadge
                          dueCountOverride={dueCountOverride}
                          fallbackDueCount={fallbackDueCount}
                          isAuthenticated={isAuthenticated}
                          shrink
                        />
                      )}
                    </Link>
                  );
                })}
              </nav>

              {!isAuthenticated && (
                <div className="grid grid-cols-2 gap-2 border-t border-[#E4DCC6] pt-3">
                  <Link
                    href="/login"
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 py-2 text-sm font-bold text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[transform,background-color,color,border-color,opacity] duration-150 hover:bg-[#FEF9E7]"
                  >
                    Đăng nhập
                  </Link>
                  <Link
                    href="/register"
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] px-3 py-2 text-sm font-bold text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[transform,background-color,color,border-color,opacity] duration-150 hover:bg-[#FDE047]"
                  >
                    Đăng ký
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}

export const AppNavbar = memo(AppNavbarInner);

export const PersistentAppNavbar = memo(function PersistentAppNavbar() {
  const pathname = usePathname();
  if (shouldHidePersistentNavbar(pathname)) {
    return null;
  }
  return <AppNavbar />;
});
