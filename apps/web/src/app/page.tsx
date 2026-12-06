import Link from 'next/link';
import {
  BookOpen,
  Brain,
  CheckCircle2,
  ClipboardCheck,
  Headphones,
  Languages,
  Menu,
  Mic,
  PenLine,
  Play,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { ThemeToggleButton } from '@/components/theme-provider';

interface HealthResponse {
  success: boolean;
  data?: {
    service: string;
    jlptScope: string[];
    dependencies: {
      postgres: { status: string };
      redis: { status: string };
      aiNlp: { status: string; nlp_engine?: string };
    };
    databaseCounts?: {
      courses: number;
      dictEntries: number;
      kanjiEntries: number;
      readingArticles: number;
      exams: number;
      aiScenarios: number;
      srsCards: number;
    };
  };
}

async function fetchSystemHealth(): Promise<HealthResponse | null> {
  const apiBase = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';
  try {
    const res = await fetch(`${apiBase}/health`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    return (await res.json()) as HealthResponse;
  } catch {
    return null;
  }
}

const FEATURED_LEVELS = [
  {
    level: 'N5',
    code: 'JLPT-N5',
    tagColor: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300',
    bannerBg: 'bg-[#FACC15] text-[#1E293B]',
    kanjiAccent: '始',
    title: 'JLPT N5 — Nền tảng Tiếng Nhật Sơ cấp',
    desc: 'Bảng chữ cái, 800 từ vựng cốt lõi, 100+ KanjiVG và giao tiếp đời sống Konbini.',
    stat: '12 Bài học · FSRS',
  },
  {
    level: 'N4',
    code: 'JLPT-N4',
    tagColor: 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300',
    bannerBg: 'bg-[#38BDF8] text-[#1E293B]',
    kanjiAccent: '話',
    title: 'JLPT N4 — Giao tiếp & Ngữ pháp Sơ trung cấp',
    desc: 'Thể khả năng, bị động, sai khiến, luyện đọc Furigana thông minh và Shadowing cơ bản.',
    stat: '12 Bài học · Echo',
  },
  {
    level: 'N3',
    code: 'JLPT-N3',
    tagColor: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300',
    bannerBg: 'bg-[#1E293B] text-[#FACC15] dark:bg-[#141210]',
    kanjiAccent: '読',
    title: 'JLPT N3 — Đọc hiểu nhanh & Phản xạ nói',
    desc: '650+ Kanji, sắc thái ngữ pháp trung cấp, Sentence Mining 1-click và hội thoại nhập vai Shadowing.',
    stat: '12 Bài học · NLP',
  },
  {
    level: 'N2',
    code: 'JLPT-N2',
    tagColor: 'bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-300',
    bannerBg: 'bg-[#FDA4AF] text-[#1E293B]',
    kanjiAccent: '敬',
    title: 'JLPT N2 — Công sở, Kính ngữ (Keigo) & Thi thử',
    desc: '1000+ Kanji, văn phong báo chí, hội thoại nhập vai Keigo N2 và AI chấm viết chuyên sâu.',
    stat: '12 Bài học · Keigo',
  },
];

function StatusPill({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-3 sm:px-4 dark:border-[#5C5349] dark:bg-[#26221E]">
      <span className="min-w-0 break-words text-xs font-semibold text-[#1E293B] sm:text-sm dark:text-[#F3EFE6]">
        {label}
      </span>
      <span
        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${
          ok
            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
            : 'bg-rose-100 text-rose-800 dark:bg-red-950/70 dark:text-red-300'
        }`}
      >
        {ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
        {ok ? 'UP' : 'OFFLINE'}
      </span>
    </div>
  );
}

export default async function HomePage() {
  const health = await fetchSystemHealth();
  const deps = health?.data?.dependencies;
  const counts = health?.data?.databaseCounts;

  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      {/* Minimal Editorial Navbar — Synced with AppNavbar */}
      <header className="sticky top-0 z-30 border-b-[1.5px] border-[#1E293B] dark:border-[#36302A]">
        <div
          className="pointer-events-none absolute inset-0 z-0 bg-[#FCF9F0]/95 backdrop-blur dark:bg-[#141210]/95"
          aria-hidden="true"
        />
        <div className="relative z-20 mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6 lg:px-8 xl:grid xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] xl:items-center xl:gap-3">
          <Link href="/" className="flex shrink-0 items-center gap-2.5 xl:justify-self-start">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] text-base font-extrabold leading-none text-[#1E293B] shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:shadow-[2px_2px_0_#070605]">
              言
            </span>
            <span className="whitespace-nowrap text-[17px] font-extrabold tracking-tight text-[#1E293B] sm:text-lg dark:text-[#F3EFE6]">
              KotoFlow
            </span>
          </Link>

          <nav
            aria-label="Điều hướng trang chủ"
            className="hidden h-11 items-center gap-0.5 rounded-2xl border border-[#E4DCC6] bg-[#F3ECE0]/90 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] lg:inline-flex xl:justify-self-center xl:gap-1 dark:border-[#36302A] dark:bg-[#1D1A17]/95 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
          >
            {[
              { href: '/dashboard', label: 'Dashboard' },
              { href: '/courses', label: 'Lộ trình' },
              { href: '/srs', label: 'Ôn FSRS' },
              { href: '/reading', label: 'Đọc & Shadowing' },
              { href: '/exams', label: 'Thi thử JLPT' },
              { href: '/ai', label: 'AI Tutor' },
              { href: '/dictionary', label: 'Từ điển' },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-xl border-[1.5px] border-transparent px-2 text-[12px] font-bold text-[#57534E] transition-colors hover:bg-white/65 hover:text-[#1E293B] min-[1140px]:px-2.5 xl:px-3 xl:text-[13px] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5 xl:justify-self-end">
            <ThemeToggleButton />
            <Link
              href="/login"
              className="hidden h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 text-[13px] font-bold text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[background-color,color,border-color,transform] duration-150 hover:bg-[#FEF9E7] min-[420px]:inline-flex dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[2px_2px_0_#070605] dark:hover:bg-[#2F2A24]"
            >
              Đăng nhập
            </Link>
            <Link
              href="/register"
              className="inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] px-3 text-[13px] font-bold text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[background-color,color,border-color,transform] duration-150 hover:bg-[#FDE047] dark:border-[#5C5349] dark:shadow-[2px_2px_0_#070605]"
            >
              Đăng ký
            </Link>

            {/* Mobile/Tablet Menu Toggle (< lg) */}
            <details className="group lg:hidden">
              <summary
                aria-label="Mở menu trang chủ"
                className="relative inline-flex h-9 w-9 shrink-0 cursor-pointer list-none items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-white text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[background-color,color,border-color,transform] duration-150 after:absolute after:-inset-1 after:content-[''] hover:bg-[#FEF9E7] [&::-webkit-details-marker]:hidden dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[2px_2px_0_#070605] dark:hover:bg-[#2F2A24]"
              >
                <Menu className="h-4 w-4 group-open:hidden" />
                <X className="hidden h-4 w-4 group-open:block" />
              </summary>

              <div className="absolute inset-x-0 top-full z-30 max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-t border-[#E4DCC6] border-b-[1.5px] border-b-[#1E293B] bg-[#FCF9F0] px-4 py-4 shadow-[0_12px_28px_rgba(30,41,59,0.16)] dark:border-t-[#36302A] dark:border-b-[#5C5349] dark:bg-[#141210] dark:shadow-[0_14px_32px_rgba(0,0,0,0.65)]">
                <div className="mx-auto max-w-2xl space-y-3">
                  <nav
                    aria-label="Điều hướng di động trang chủ"
                    className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2"
                  >
                    {[
                      { href: '/dashboard', label: 'Dashboard' },
                      { href: '/courses', label: 'Lộ trình' },
                      { href: '/srs', label: 'Ôn FSRS' },
                      { href: '/reading', label: 'Đọc & Shadowing' },
                      { href: '/exams', label: 'Thi thử JLPT' },
                      { href: '/ai', label: 'AI Tutor' },
                      { href: '/dictionary', label: 'Từ điển' },
                    ].map((link) => (
                      <Link
                        key={link.href}
                        href={link.href}
                        className="flex min-h-[44px] items-center rounded-xl border-[1.5px] border-[#E4DCC6] bg-white px-3.5 py-2 text-sm font-bold text-[#1E293B] transition-[background-color,border-color,color] duration-150 hover:border-[#1E293B] hover:bg-[#FBF2D5] dark:border-[#36302A] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:border-[#5C5349] dark:hover:bg-[#2F2A24]"
                      >
                        {link.label}
                      </Link>
                    ))}
                  </nav>

                  <div className="flex flex-wrap items-center gap-2 border-t border-[#EFE8D5] pt-3 dark:border-[#36302A]">
                    <a
                      href="#features"
                      className="inline-flex min-h-[36px] items-center rounded-full border border-[#1E293B]/25 bg-[#FBF2D5] px-3 py-1 text-xs font-bold text-[#92400E] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#FACC15]"
                    >
                      Tính năng nổi bật
                    </a>
                    <a
                      href="#courses"
                      className="inline-flex min-h-[36px] items-center rounded-full border border-[#1E293B]/25 bg-[#FBF2D5] px-3 py-1 text-xs font-bold text-[#92400E] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#FACC15]"
                    >
                      Lộ trình JLPT
                    </a>
                    <a
                      href="#system-status"
                      className="inline-flex min-h-[36px] items-center rounded-full border border-[#1E293B]/25 bg-[#FBF2D5] px-3 py-1 text-xs font-bold text-[#92400E] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#FACC15]"
                    >
                      Trạng thái hệ thống
                    </a>
                  </div>

                  <div className="grid grid-cols-2 gap-2 border-t border-[#EFE8D5] pt-3 dark:border-[#36302A]">
                    <Link
                      href="/login"
                      className="inline-flex min-h-[44px] items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 py-2 text-sm font-bold text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[background-color,color,border-color,transform] duration-150 hover:bg-[#FEF9E7] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[2px_2px_0_#070605] dark:hover:bg-[#2F2A24]"
                    >
                      Đăng nhập
                    </Link>
                    <Link
                      href="/register"
                      className="inline-flex min-h-[44px] items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] px-3 py-2 text-sm font-bold text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[background-color,color,border-color,transform] duration-150 hover:bg-[#FDE047] dark:border-[#5C5349] dark:shadow-[2px_2px_0_#070605]"
                    >
                      Đăng ký
                    </Link>
                  </div>
                </div>
              </div>
            </details>
          </div>
        </div>
      </header>

      {/* Hero Section — Editorial Warm Cream / Sumi + Asymmetric Bento Grid + Metrics */}
      <section className="mx-auto max-w-6xl px-4 pb-10 pt-8 sm:px-6 sm:pt-12">
        <div className="grid items-center gap-8 sm:gap-10 lg:grid-cols-[1.15fr_1fr_0.5fr]">
          {/* Left Hero Copy */}
          <div className="min-w-0">
            <h1 className="text-3xl font-extrabold leading-[1.14] tracking-tight text-[#1E293B] sm:text-5xl dark:text-[#F3EFE6]">
              Chinh phục JLPT <br />
              từ N5 đến N2
            </h1>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
              Học tiếng Nhật khép kín theo nhịp tự nhiên: lộ trình chuẩn JLPT, thuật toán nhớ sâu{' '}
              <strong className="text-[#1E293B] dark:text-[#F3EFE6]">FSRS-5</strong>, luyện nói{' '}
              <strong className="text-[#1E293B] dark:text-[#F3EFE6]">Shadowing &amp; Hội thoại nhập vai</strong> và{' '}
              <strong className="text-[#1E293B] dark:text-[#F3EFE6]">AI Tutor</strong> chấm bài viết, giải thích câu khó.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3 sm:mt-7 sm:gap-4">
              <Link
                href="/courses"
                className="kf-btn-outline inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 text-sm font-bold"
              >
                Khám phá lộ trình
              </Link>
              <Link
                href="/dictionary"
                className="kf-btn-ink inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 text-sm font-bold"
              >
                Tra từ điển ngay
              </Link>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E293B]/20 bg-[#FBF2D5] px-3 py-1.5 text-xs font-bold text-[#92400E] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#FACC15]">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                SudachiPy + Gemini AI
              </span>
            </div>

            {/* Live Furigana Sample Strip */}
            <div className="jp-furigana mt-6 break-words rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-3 text-sm shadow-[3px_3px_0_#1E293B] sm:mt-7 sm:px-4 sm:text-base dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[3px_3px_0_#070605]">
              <span className="mr-2 rounded-md border border-[#1E293B] bg-[#FFE4E6] px-1.5 py-0.5 text-[11px] font-bold text-[#9F1239] align-middle dark:border-rose-700/70 dark:bg-rose-950/60 dark:text-rose-300">
                N2
              </span>
              <ruby>近年<rt>きんねん</rt></ruby>、<ruby>企業<rt>きぎょう</rt></ruby>のリモートワーク
              <ruby>導入<rt>どうにゅう</rt></ruby>が<ruby>急速<rt>きゅうそく</rt></ruby>に
              <ruby>進<rt>すす</rt></ruby>んでいる。
            </div>
          </div>

          {/* Center Signature Asymmetric Bento Grid */}
          <div className="relative mx-auto grid w-full max-w-[330px] grid-cols-3 gap-0">
            <div className="flex h-24 items-center justify-center rounded-tl-[28px] rounded-bl-[28px] border-[1.5px] border-[#1E293B] bg-white sm:h-26 dark:border-[#5C5349] dark:bg-[#1D1A17]">
              <BookOpen className="h-8 w-8 stroke-[1.5] text-[#1E293B] dark:text-[#F3EFE6]" />
            </div>
            <div className="flex h-24 items-center justify-center rounded-tr-[28px] border-y-[1.5px] border-r-[1.5px] border-[#1E293B] bg-[#FEF6D8] sm:h-26 dark:border-[#5C5349] dark:bg-[#2D2516]">
              <Brain className="h-8 w-8 stroke-[1.5] text-[#1E293B] dark:text-[#FACC15]" />
            </div>
            <div className="flex h-24 items-center justify-center text-2xl font-light text-[#1E293B] sm:h-26 dark:text-[#FACC15]">
              ✦
            </div>

            <div className="flex h-24 items-center justify-center rounded-bl-[28px] border-x-[1.5px] border-b-[1.5px] border-[#1E293B] bg-[#FEF6D8] sm:h-26 dark:border-[#5C5349] dark:bg-[#2D2516]">
              <Languages className="h-8 w-8 stroke-[1.5] text-[#1E293B] dark:text-[#FACC15]" />
            </div>
            <div className="flex h-24 items-center justify-center border-r-[1.5px] border-b-[1.5px] border-[#1E293B] bg-white sm:h-26 dark:border-[#5C5349] dark:bg-[#1D1A17]">
              <Link
                href="/reading"
                title="Mở Đọc hiểu, Shadowing & Hội thoại nhập vai"
                className="flex h-16 w-16 flex-col items-center justify-center rounded-full border-[1.5px] border-[#1E293B] bg-[#FACC15] text-[10px] font-extrabold text-[#1E293B] transition-transform duration-150 hover:scale-105 dark:border-[#5C5349]"
              >
                <Play className="h-4 w-4 fill-[#1E293B]" />
                <span>SHADOW</span>
              </Link>
            </div>
            <Link
              href="/ai"
              title="Mở KotoFlow AI Tutor — Chấm bài viết & Giải thích câu khó"
              className="flex h-24 items-center justify-center rounded-tr-[28px] border-t-[1.5px] border-r-[1.5px] border-b-[1.5px] border-[#1E293B] bg-white transition-colors duration-150 hover:bg-[#FEF6D8] sm:h-26 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:hover:bg-[#2D2516]"
            >
              <PenLine className="h-8 w-8 stroke-[1.5] text-[#1E293B] dark:text-[#F3EFE6]" />
            </Link>

            <div className="h-24 sm:h-26" />
            <div className="flex h-24 items-center justify-center rounded-bl-[28px] border-x-[1.5px] border-b-[1.5px] border-[#1E293B] bg-white sm:h-26 dark:border-[#5C5349] dark:bg-[#1D1A17]">
              <Mic className="h-8 w-8 stroke-[1.5] text-[#1E293B] dark:text-[#F3EFE6]" />
            </div>
            <Link
              href="/exams"
              title="Mở phòng thi thử JLPT N5–N2"
              className="group flex h-24 items-center justify-center rounded-br-[28px] border-r-[1.5px] border-b-[1.5px] border-[#1E293B] bg-[#FEF6D8] text-[#1E293B] transition-colors duration-150 hover:bg-[#FACC15] sm:h-26 dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#FACC15] dark:hover:bg-[#FACC15] dark:hover:text-[#141210]"
            >
              <ClipboardCheck className="h-8 w-8 stroke-[1.5]" />
            </Link>
          </div>

          {/* Right Vertical Metric Column */}
          <div className="grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-1">
            <div className="min-w-0">
              <div className="text-xl font-extrabold text-[#1E293B] sm:text-2xl dark:text-[#F3EFE6]">N5 – N2</div>
              <div className="text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">Lộ trình JLPT chuẩn hóa</div>
            </div>
            <div className="min-w-0">
              <div className="text-xl font-extrabold text-[#1E293B] sm:text-2xl dark:text-[#F3EFE6]">FSRS-5</div>
              <div className="text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">Tối ưu 90% tỷ lệ ghi nhớ</div>
            </div>
            <div className="min-w-0">
              <div className="text-xl font-extrabold text-[#1E293B] sm:text-2xl dark:text-[#F3EFE6]">Shadowing</div>
              <div className="text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">Đọc hiểu, ghi âm &amp; nhập vai</div>
            </div>
            <div className="min-w-0">
              <div className="text-xl font-extrabold text-[#1E293B] sm:text-2xl dark:text-[#F3EFE6]">AI Tutor</div>
              <div className="text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">Chấm bài viết &amp; giải thích câu</div>
            </div>
          </div>
        </div>

        {/* Floating 3-Column Feature Bar (Signature Reference Motif) */}
        <div
          id="features"
          className="kf-card kf-shadow-bottom mt-10 grid divide-y-[1.5px] divide-[#E7E0CC] overflow-hidden sm:mt-12 md:grid-cols-3 md:divide-x-[1.5px] md:divide-y-0 dark:divide-[#36302A]"
        >
          <Link
            href="/srs"
            className="flex min-w-0 items-start gap-4 p-5 transition-colors hover:bg-[#FEF9E7]/60 sm:p-6 dark:hover:bg-[#26221E]"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FEF6D8] text-[#1E293B] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#FACC15]">
              <Brain className="h-5 w-5 stroke-[1.6]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[#1E293B] dark:text-[#F3EFE6]">Ôn tập FSRS-5 thông minh</h2>
              <p className="mt-1 text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                Tự điều chỉnh lịch ôn theo trí nhớ thực, phát hiện thẻ khó Leech và đẩy câu sai từ đề thi vào SRS.
              </p>
            </div>
          </Link>

          <Link
            href="/reading"
            className="flex min-w-0 items-start gap-4 p-5 transition-colors hover:bg-[#FEF9E7]/60 sm:p-6 dark:hover:bg-[#26221E]"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#E0F2FE] text-[#1E293B] dark:border-[#5C5349] dark:bg-sky-950/60 dark:text-sky-300">
              <Headphones className="h-5 w-5 stroke-[1.6]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[#1E293B] dark:text-[#F3EFE6]">Đọc hiểu, Shadowing &amp; Nhập vai</h2>
              <p className="mt-1 text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                SudachiPy gắn Furigana theo cấp Kanji, lặp câu Echo, ghi âm nhại giọng và hội thoại nhập vai N5–N2 kèm 3 gợi ý trả lời.
              </p>
            </div>
          </Link>

          <Link
            href="/ai"
            className="flex min-w-0 items-start gap-4 p-5 transition-colors hover:bg-[#FEF9E7]/60 sm:p-6 dark:hover:bg-[#26221E]"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FFE4E6] text-[#1E293B] dark:border-[#5C5349] dark:bg-rose-950/60 dark:text-rose-300">
              <PenLine className="h-5 w-5 stroke-[1.6]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[#1E293B] dark:text-[#F3EFE6]">AI Tutor — Chấm viết &amp; Giải thích</h2>
              <p className="mt-1 text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                Chấm sửa bài viết tiếng Nhật theo thang 0–100 (trợ từ, chia thể, kính ngữ) và giải phẫu ngữ pháp, sắc thái mọi câu khó.
              </p>
            </div>
          </Link>
        </div>
      </section>

      {/* Featured Courses Band — Soft Warm Butter / Sumi Surface */}
      <section id="courses" className="border-y border-[#E7E0CC] bg-[#FBF2D5] py-10 sm:py-14 dark:border-[#36302A] dark:bg-[#1A1714]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="min-w-0">
              <h2 className="text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl dark:text-[#F3EFE6]">
                Lộ trình JLPT Nổi bật
              </h2>
              <p className="mt-1.5 text-sm text-[#57534E] dark:text-[#B5AEA4]">
                Bốn cấp độ khép kín từ N5 sơ cấp tới N2 công sở, đồng bộ chặt với từ điển JMdict &amp; KanjiVG.
              </p>
            </div>
          </div>

          <div className="mt-6 grid gap-5 sm:mt-8 sm:grid-cols-2 sm:gap-6 lg:grid-cols-4">
            {FEATURED_LEVELS.map((item) => (
              <article
                key={item.level}
                className="kf-card flex min-w-0 flex-col justify-between p-4 transition-[transform,box-shadow] duration-150 hover:-translate-y-1 hover:shadow-[4px_4px_0_#1E293B] dark:hover:shadow-[4px_4px_0_#070605]"
              >
                <div>
                  <div
                    className={`flex h-32 items-center justify-between rounded-xl border-[1.5px] border-[#1E293B] px-5 dark:border-[#5C5349] ${item.bannerBg}`}
                  >
                    <span className="text-5xl font-extrabold opacity-90">{item.kanjiAccent}</span>
                    <span className="rounded-lg border-[1.5px] border-[#1E293B] bg-white px-2.5 py-1 text-xs font-extrabold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6]">
                      JLPT {item.level}
                    </span>
                  </div>
                  <div className="mt-4 flex items-center justify-between gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${item.tagColor}`}>
                      Chuẩn {item.level}
                    </span>
                    <span className="text-xs font-semibold text-[#B45309] dark:text-[#FACC15]">★★★★★</span>
                  </div>
                  <h3 className="mt-2.5 text-base font-extrabold leading-snug text-[#1E293B] dark:text-[#F3EFE6]">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">{item.desc}</p>
                </div>

                <div className="mt-5 flex items-center justify-between gap-2 border-t border-[#EFE8D5] pt-4 dark:border-[#36302A]">
                  <Link
                    href={`/courses/${item.code}`}
                    className="kf-btn-ink inline-flex min-h-[40px] items-center px-3.5 py-1.5 text-xs font-bold sm:min-h-0"
                  >
                    Vào học
                  </Link>
                  <span className="truncate text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">{item.stat}</span>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Sprint 1 Live Infrastructure Health */}
      <section id="system-status" className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12">
        <div className="kf-card p-5 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-extrabold text-[#1E293B] sm:text-xl dark:text-[#F3EFE6]">
                Trạng thái Hệ thống Trực tiếp (Sprint 1)
              </h2>
              <p className="mt-1 text-xs text-[#57534E] sm:text-sm dark:text-[#B5AEA4]">
                Kết nối Next.js ↔ NestJS API (:4000) ↔ PostgreSQL 16 (pg_trgm) ↔ Redis 7 ↔ FastAPI SudachiPy (:8000).
              </p>
            </div>
            <span className="shrink-0 rounded-full border-[1.5px] border-[#1E293B] bg-[#FACC15] px-3 py-1 text-xs font-extrabold text-[#1E293B] dark:border-[#5C5349]">
              Washi &amp; Ink UI v1
            </span>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatusPill label="NestJS Core API (:4000)" ok={Boolean(health?.success)} />
            <StatusPill label="PostgreSQL 16 (kotoflow)" ok={deps?.postgres?.status === 'up'} />
            <StatusPill label="Redis 7 Cache/Queue" ok={deps?.redis?.status === 'up'} />
            <StatusPill label="FastAPI SudachiPy (:8000)" ok={deps?.aiNlp?.status === 'up'} />
          </div>

          {counts ? (
            <div className="mt-6 grid grid-cols-2 gap-3 border-t border-[#EFE8D5] pt-5 sm:grid-cols-4 lg:grid-cols-7 dark:border-[#36302A]">
              {[
                ['Khóa JLPT', counts.courses],
                ['Từ điển', counts.dictEntries],
                ['Kanji', counts.kanjiEntries],
                ['Shadowing', counts.readingArticles],
                ['Đề thi thử', counts.exams],
                ['Kịch bản nhập vai', counts.aiScenarios],
                ['Thẻ FSRS', counts.srsCards],
              ].map(([label, val]) => (
                <div
                  key={label}
                  className="min-w-0 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-2.5 text-center sm:px-3 dark:border-[#36302A] dark:bg-[#26221E]"
                >
                  <div className="text-lg font-extrabold text-[#1E293B] sm:text-xl dark:text-[#F3EFE6]">{val}</div>
                  <div className="truncate text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">{label}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-5 break-words rounded-xl border-[1.5px] border-[#1E293B] bg-[#FEF6D8] px-4 py-3 text-sm font-medium text-[#1E293B] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#F3EFE6]">
              Hiện chưa thể tải số liệu trực tiếp từ máy chủ. Vui lòng tải lại trang sau giây lát để cập nhật trạng thái mới nhất.
            </div>
          )}
        </div>
      </section>

      {/* Editorial Footer */}
      <footer className="border-t border-[#E7E0CC] bg-[#FBF2D5]/55 dark:border-[#36302A] dark:bg-[#1A1714]">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-4 px-4 py-7 sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-[1.5px] border-[#1E293B] bg-[#FACC15] text-sm font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:shadow-[2px_2px_0_#070605]">
              言
            </span>
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">KotoFlow</div>
              <p className="text-xs text-[#57534E] dark:text-[#B5AEA4]">
                Nền tảng học tiếng Nhật JLPT N5–N2 · FSRS-5 · SudachiPy · AI Tutor
              </p>
            </div>
          </div>

          <nav
            aria-label="Liên kết chân trang"
            className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]"
          >
            <Link href="/courses" className="hover:text-[#1E293B] dark:hover:text-[#F3EFE6]">Lộ trình</Link>
            <Link href="/srs" className="hover:text-[#1E293B] dark:hover:text-[#F3EFE6]">FSRS-5</Link>
            <Link href="/reading" className="hover:text-[#1E293B] dark:hover:text-[#F3EFE6]">Shadowing</Link>
            <Link href="/exams" className="hover:text-[#1E293B] dark:hover:text-[#F3EFE6]">Thi thử</Link>
            <Link href="/ai" className="hover:text-[#1E293B] dark:hover:text-[#F3EFE6]">AI Tutor</Link>
            <Link href="/dictionary" className="hover:text-[#1E293B] dark:hover:text-[#F3EFE6]">Từ điển</Link>
            <Link href="/login" className="text-[#1E293B] hover:underline dark:text-[#F3EFE6]">Đăng nhập</Link>
            <Link href="/register" className="text-[#92400E] hover:underline dark:text-[#FACC15]">Đăng ký</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
