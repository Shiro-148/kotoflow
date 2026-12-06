'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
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

export function AppNavbar({ dueCountOverride }: { dueCountOverride?: number }) {
  const pathname = usePathname();
  const { user, isAuthenticated, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
    setMenuOpen(false);
  }, [pathname]);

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

  const dueCount = dueCountOverride ?? getDueCountFromUser(user);
  const streak = user?.currentStreak ?? 0;
  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Học viên';

  const isActive = (href: string) =>
    pathname === href || (href !== '/' && pathname?.startsWith(`${href}/`));

  return (
    <header className="sticky top-0 z-30 border-b-[1.5px] border-[#1E293B]">
      {/* Separate frosted backdrop layer so fixed overlay drawers/backdrops aren't trapped by backdrop-filter */}
      <div
        className="pointer-events-none absolute inset-0 z-0 bg-[#FCF9F0]/95 backdrop-blur"
        aria-hidden="true"
      />

      <div className="relative z-20 mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6 lg:px-8 xl:grid xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] xl:items-center xl:gap-3">
        {/* Brand */}
        <Link
          href={isAuthenticated ? '/dashboard' : '/'}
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
            const active = isActive(item.href);
            const badge = item.hasDueBadge ? dueCount : undefined;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border-[1.5px] px-2 text-[12px] font-bold transition-[transform,background-color,color,border-color,opacity] duration-150 min-[1140px]:px-2.5 xl:px-3 xl:text-[13px] ${
                  active
                    ? 'border-[#1E293B] bg-white text-[#1E293B] shadow-[2px_2px_0_#1E293B]'
                    : 'border-transparent text-[#57534E] hover:bg-white/65 hover:text-[#1E293B]'
                }`}
              >
                <span>{item.label}</span>
                {typeof badge === 'number' && badge > 0 && (
                  <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full border border-[#1E293B] bg-[#FACC15] px-1.5 text-[10.5px] font-extrabold leading-none text-[#1E293B]">
                    {badge}
                  </span>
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

                <div
                  data-open={menuOpen ? 'true' : 'false'}
                  className="kf-nav-backdrop fixed inset-0 z-30"
                  onClick={() => setMenuOpen(false)}
                  aria-hidden="true"
                />
                <div
                  role="menu"
                  data-open={menuOpen ? 'true' : 'false'}
                  aria-hidden={!menuOpen}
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
            aria-controls="mobile-nav-drawer"
            className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-white text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[transform,background-color,color,border-color,opacity] duration-150 after:absolute after:-inset-1 after:content-[''] hover:bg-[#FEF9E7] lg:hidden"
            aria-label={mobileOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Nav Backdrop & Drawer */}
      <div className="lg:hidden">
        <div
          data-open={mobileOpen ? 'true' : 'false'}
          className="kf-nav-backdrop fixed inset-0 top-16 z-10 bg-[#1E293B]/35 backdrop-blur-[1px]"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
        <div
          id="mobile-nav-drawer"
          data-open={mobileOpen ? 'true' : 'false'}
          aria-hidden={!mobileOpen}
          className="kf-nav-panel absolute inset-x-0 top-full z-20 max-h-[calc(100dvh-4rem)] origin-top overflow-y-auto overscroll-contain border-t border-[#E4DCC6] border-b-[1.5px] border-b-[#1E293B] bg-[#FCF9F0] px-4 py-3.5 shadow-[0_12px_28px_rgba(30,41,59,0.16)]"
        >
          <div className="mx-auto max-w-2xl space-y-3">
            <nav
              aria-label="Điều hướng di động"
              className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2"
            >
              {NAV_LINKS.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href);
                const badge = item.hasDueBadge ? dueCount : undefined;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setMobileOpen(false)}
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
                    {typeof badge === 'number' && badge > 0 && (
                      <span className="flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full border border-[#1E293B] bg-[#FACC15] px-1.5 text-[10.5px] font-extrabold leading-none text-[#1E293B]">
                        {badge}
                      </span>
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
    </header>
  );
}
