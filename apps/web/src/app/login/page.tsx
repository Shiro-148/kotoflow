'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ArrowRight, Eye, EyeOff, KeyRound, Sparkles } from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { ApiError } from '@/lib/api';

function sanitizeNextPath(raw: string | null): string {
  if (!raw) return '/dashboard';
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /[\r\n\t]/.test(trimmed) ||
    /^\/+[a-z][a-z0-9+.-]*:/i.test(trimmed)
  ) {
    return '/dashboard';
  }
  return trimmed;
}

function LoginFormContent() {
  const { login, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get('next'));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.replace(nextPath);
    }
  }, [isAuthenticated, isLoading, nextPath, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Vui lòng nhập đầy đủ email và mật khẩu.');
      return;
    }
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      router.replace(nextPath);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Không thể đăng nhập lúc này. Vui lòng thử lại.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemoAccount() {
    setEmail('learner@kotoflow.local');
    setPassword('Learner123!');
    setError(null);
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[#FCF9F0] text-[#1E293B]">
      {/* Minimal Header */}
      <header className="border-b border-[#E7E0CC] bg-[#FCF9F0]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] text-base font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B]">
              言
            </span>
            <span className="whitespace-nowrap text-lg font-extrabold tracking-tight sm:text-xl">
              KotoFlow
            </span>
          </Link>
          <Link
            href="/register"
            className="kf-btn-outline inline-flex min-h-[40px] shrink-0 items-center whitespace-nowrap px-3 py-1.5 text-xs font-bold sm:px-4 sm:text-sm"
          >
            Tạo tài khoản
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-6 sm:py-10">
        <div className="kf-card kf-shadow p-5 sm:p-8">
          <div className="mb-6">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E293B] bg-[#FBF2D5] px-3 py-1 text-xs font-extrabold text-[#92400E]">
              <KeyRound className="h-3.5 w-3.5" />
              Chào mừng trở lại
            </span>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#1E293B]">
              Đăng nhập KotoFlow
            </h1>
            <p className="mt-1 text-sm text-[#57534E]">
              Tiếp tục chuỗi ngày học, ôn thẻ FSRS-5 và lộ trình JLPT N5–N2 của bạn.
            </p>
          </div>

          {/* Demo Account Quick-Fill Hint */}
          <div className="mb-5 rounded-xl border-[1.5px] border-[#1E293B] bg-[#FEF6D8] p-3.5">
            <div className="flex flex-col gap-2.5 min-[420px]:flex-row min-[420px]:items-start min-[420px]:justify-between">
              <div className="min-w-0 text-xs leading-relaxed text-[#1E293B]">
                <div className="flex items-center gap-1 font-extrabold text-[#92400E]">
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  Tài khoản Demo sẵn dữ liệu
                </div>
                <div className="mt-1 break-all font-mono text-[11px] text-[#1E293B]">
                  learner@kotoflow.local / Learner123!
                </div>
              </div>
              <button
                type="button"
                onClick={fillDemoAccount}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-lg border-[1.5px] border-[#1E293B] bg-white px-3 py-1.5 text-xs font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition hover:bg-[#FACC15] min-[420px]:min-h-0"
              >
                Điền nhanh
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-4 py-3 text-sm font-semibold text-[#991B1B]"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-bold text-[#1E293B]">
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
                className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] px-3.5 py-2.5 text-base font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-bold text-[#1E293B]">
                Mật khẩu
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] py-2.5 pl-3.5 pr-12 text-base font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#57534E] hover:bg-[#FBF2D5]/70 hover:text-[#1E293B]"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="kf-btn-ink mt-2 flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-3 text-sm font-extrabold disabled:opacity-60"
            >
              {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
              {!submitting && <ArrowRight className="h-4 w-4" />}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-[#57534E]">
            Chưa có tài khoản?{' '}
            <Link href="/register" className="font-extrabold text-[#1E293B] underline decoration-[#FACC15] decoration-2 underline-offset-4">
              Đăng ký ngay
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#FCF9F0] text-sm font-bold text-[#57534E]">
          Đang tải trang đăng nhập...
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
