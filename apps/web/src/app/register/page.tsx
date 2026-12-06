'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Eye, EyeOff, UserPlus } from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { ThemeToggleButton } from '@/components/theme-provider';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { ApiError } from '@/lib/api';

export default function RegisterPage() {
  const { register, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const { isComposing, imeProps, isEventComposing } = useImeGuard();

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const justRegisteredRef = useRef(false);

  useEffect(() => {
    if (!isLoading && isAuthenticated && !justRegisteredRef.current) {
      router.replace('/dashboard');
    }
  }, [isAuthenticated, isLoading, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isComposing) return;
    setError(null);

    if (!displayName.trim()) {
      setError('Vui lòng nhập tên hiển thị của bạn.');
      return;
    }
    if (password.length < 8) {
      setError('Mật khẩu cần tối thiểu 8 ký tự.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Mật khẩu nhập lại chưa khớp.');
      return;
    }

    justRegisteredRef.current = true;
    setSubmitting(true);
    try {
      await register({
        displayName: displayName.trim(),
        email: email.trim(),
        password,
      });
      router.replace('/onboarding');
    } catch (err) {
      justRegisteredRef.current = false;
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Không thể đăng ký lúc này. Vui lòng thử lại.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <header className="border-b border-[#E7E0CC] bg-[#FCF9F0] dark:border-[#36302A] dark:bg-[#141210]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] text-base font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:shadow-[2px_2px_0_#070605]">
              言
            </span>
            <span className="whitespace-nowrap text-lg font-extrabold tracking-tight sm:text-xl dark:text-[#F3EFE6]">
              KotoFlow
            </span>
          </Link>
          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <ThemeToggleButton />
            <Link
              href="/login"
              className="kf-btn-outline inline-flex min-h-[40px] shrink-0 items-center whitespace-nowrap px-3 py-1.5 text-xs font-bold sm:px-4 sm:text-sm"
            >
              Đăng nhập
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-6 sm:py-10">
        <div className="kf-card kf-shadow p-5 sm:p-8">
          <div className="mb-6">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E293B] bg-[#D1FAE5] px-3 py-1 text-xs font-extrabold text-[#065F46] dark:border-emerald-700/70 dark:bg-emerald-950/60 dark:text-emerald-300">
              <UserPlus className="h-3.5 w-3.5" />
              Bắt đầu hành trình JLPT
            </span>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#1E293B] dark:text-[#F3EFE6]">
              Tạo tài khoản KotoFlow
            </h1>
            <p className="mt-1 text-sm text-[#57534E] dark:text-[#B5AEA4]">
              Tự động khởi tạo bộ thẻ FSRS-5 mặc định và lộ trình cá nhân hóa N5–N2.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-4 py-3 text-sm font-semibold text-[#991B1B] dark:border-red-700/70 dark:bg-red-950/60 dark:text-red-200"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="displayName" className="mb-1.5 block text-sm font-bold text-[#1E293B] dark:text-[#F3EFE6]">
                Tên hiển thị
              </label>
              <input
                id="displayName"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && isEventComposing(e)) e.preventDefault();
                }}
                {...imeProps}
                placeholder="VD: Minh Anh"
                className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] px-3.5 py-2.5 text-base font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B] dark:focus:bg-[#141210]"
              />
            </div>

            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-bold text-[#1E293B] dark:text-[#F3EFE6]">
                Email
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ban@example.com"
                className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] px-3.5 py-2.5 text-base font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B] dark:focus:bg-[#141210]"
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-bold text-[#1E293B] dark:text-[#F3EFE6]">
                Mật khẩu (tối thiểu 8 ký tự)
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] py-2.5 pl-3.5 pr-12 text-base font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B] dark:focus:bg-[#141210]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#57534E] hover:bg-[#FBF2D5]/70 hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="confirmPassword"
                className="mb-1.5 block text-sm font-bold text-[#1E293B] dark:text-[#F3EFE6]"
              >
                Xác nhận mật khẩu
              </label>
              <input
                id="confirmPassword"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] px-3.5 py-2.5 text-base font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B] dark:focus:bg-[#141210]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="kf-btn-ink mt-2 flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-3 text-sm font-extrabold disabled:opacity-60"
            >
              {submitting ? 'Đang khởi tạo tài khoản...' : 'Tạo tài khoản & Thiết lập lộ trình'}
              {!submitting && <ArrowRight className="h-4 w-4 shrink-0" />}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-[#57534E] dark:text-[#B5AEA4]">
            Đã có tài khoản?{' '}
            <Link
              href="/login"
              className="font-extrabold text-[#1E293B] underline decoration-[#FACC15] decoration-2 underline-offset-4 dark:text-[#F3EFE6]"
            >
              Đăng nhập
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
