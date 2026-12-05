'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import {
  BookOpen,
  Brain,
  ChevronDown,
  ClipboardCheck,
  Flame,
  Headphones,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useAuth } from './auth-provider';
import { getDueCountFromUser, JlptBadge } from './ui-helpers';

export function AppNavbar({ dueCountOverride }: { dueCountOverride?: number }) {
  const pathname = usePathname();
  const { user, isAuthenticated, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const dueCount = dueCountOverride ?? getDueCountFromUser(user);
  const streak = user?.currentStreak ?? 0;
  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Học viên';

  const navLinks = [
    { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/courses', label: 'Lộ trình', icon: BookOpen },
    { href: '/srs', label: 'Ôn FSRS', icon: Brain, badge: dueCount },
    { href: '/reading', label: 'Đọc & Shadowing', icon: Headphones },
    { href: '/exams', label: 'Thi thử JLPT', icon: ClipboardCheck },
    { href: '/dictionary', label: 'Từ điển', icon: Search },
  ];

  const isActive = (href: string) =>
    pathname === href || (href !== '/' && pathname?.startsWith(`${href}/`));

  return (
    <header className="sticky top-0 z-30 border-b-[1.5px] border-[#1E293B] bg-[#FCF9F0]/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        {/* Brand */}
        <Link href={isAuthenticated ? '/dashboard' : '/'} className="flex shrink-0 items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] text-base font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B]">
            言
          </span>
          <span className="whitespace-nowrap text-lg font-extrabold tracking-tight text-[#1E293B]">
            KotoFlow
          </span>
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden items-center gap-1 lg:flex">
          {navLinks.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[13px] font-bold transition-colors xl:px-3 ${
                  active
                    ? 'border-[1.5px] border-[#1E293B] bg-[#FBF2D5] text-[#1E293B] shadow-[2px_2px_0_#1E293B]'
                    : 'text-[#57534E] hover:bg-[#FBF2D5]/60 hover:text-[#1E293B]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0 stroke-[1.9]" />
                <span>{item.label}</span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="ml-0.5 rounded-full border border-[#1E293B] bg-[#FACC15] px-1.5 py-0.2 text-[11px] font-extrabold text-[#1E293B]">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Right Controls */}
        <div className="flex shrink-0 items-center gap-2">
          {isAuthenticated ? (
            <>
              <div
                title="Chuỗi ngày học liên tiếp"
                className="inline-flex items-center gap-1 rounded-full border-[1.5px] border-[#1E293B] bg-[#FEF3C7] px-3 py-1 text-xs font-extrabold text-[#92400E] shadow-[2px_2px_0_#1E293B]"
              >
                <Flame className="h-3.5 w-3.5 fill-[#F97316] text-[#DC2626]" />
                <span>{streak}</span>
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-2 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 py-1.5 text-sm font-bold text-[#1E293B] shadow-[2px_2px_0_#1E293B] hover:bg-[#FEF9E7]"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[#1E293B] bg-[#E0F2FE] text-xs font-extrabold text-[#075985]">
                    {displayName.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden max-w-[110px] truncate sm:inline">{displayName}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-[#57534E]" />
                </button>

                {menuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-10"
                      onClick={() => setMenuOpen(false)}
                      aria-hidden="true"
                    />
                    <div className="kf-card kf-shadow absolute right-0 z-20 mt-2 w-60 p-2">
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
                          onClick={() => setMenuOpen(false)}
                          className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-[#1E293B] hover:bg-[#FBF2D5]"
                        >
                          <SlidersHorizontal className="h-4 w-4 text-[#57534E]" />
                          Mục tiêu & Cài đặt học
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            void logout();
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-[#DC2626] hover:bg-[#FEE2E2]"
                        >
                          <LogOut className="h-4 w-4" />
                          Đăng xuất
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="rounded-lg px-3 py-1.5 text-sm font-bold text-[#1E293B] hover:bg-[#FBF2D5]"
              >
                Đăng nhập
              </Link>
              <Link href="/register" className="kf-btn-ink px-3.5 py-1.5 text-sm font-bold">
                Đăng ký
              </Link>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-white lg:hidden"
            aria-label="Mở menu điều hướng"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Nav */}
      {mobileOpen && (
        <div className="border-t border-[#E7E0CC] bg-[#FCF9F0] px-4 py-3 lg:hidden">
          <nav className="grid grid-cols-2 gap-2">
            {navLinks.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center justify-between rounded-xl border-[1.5px] px-3 py-2.5 text-sm font-bold ${
                    active
                      ? 'border-[#1E293B] bg-[#FBF2D5] text-[#1E293B]'
                      : 'border-[#E7E0CC] bg-white text-[#57534E]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="rounded-full border border-[#1E293B] bg-[#FACC15] px-1.5 text-[11px] font-extrabold text-[#1E293B]">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>
      )}
    </header>
  );
}
