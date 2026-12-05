import Link from 'next/link';
import {
  BookOpen,
  Brain,
  CheckCircle2,
  ClipboardCheck,
  Headphones,
  Languages,
  MessageSquareText,
  Mic,
  Play,
  Sparkles,
  XCircle,
} from 'lucide-react';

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
    tagColor: 'bg-emerald-100 text-emerald-900',
    bannerBg: 'bg-[#FACC15]',
    kanjiAccent: '始',
    title: 'JLPT N5 — Nền tảng Tiếng Nhật Sơ cấp',
    desc: 'Bảng chữ cái, 800 từ vựng cốt lõi, 100+ KanjiVG và giao tiếp đời sống Konbini.',
    stat: '12 Bài học · FSRS',
  },
  {
    level: 'N4',
    code: 'JLPT-N4',
    tagColor: 'bg-sky-100 text-sky-900',
    bannerBg: 'bg-[#38BDF8]',
    kanjiAccent: '話',
    title: 'JLPT N4 — Giao tiếp & Ngữ pháp Sơ trung cấp',
    desc: 'Thể khả năng, bị động, sai khiến, luyện đọc Furigana thông minh và Shadowing cơ bản.',
    stat: '12 Bài học · Echo',
  },
  {
    level: 'N3',
    code: 'JLPT-N3',
    tagColor: 'bg-amber-100 text-amber-900',
    bannerBg: 'bg-[#1E293B] text-[#FACC15]',
    kanjiAccent: '読',
    title: 'JLPT N3 — Đọc hiểu nhanh & Phản xạ AI',
    desc: '650+ Kanji, sắc thái ngữ pháp trung cấp, Sentence Mining 1-click và AI Roleplay.',
    stat: '12 Bài học · NLP',
  },
  {
    level: 'N2',
    code: 'JLPT-N2',
    tagColor: 'bg-rose-100 text-rose-900',
    bannerBg: 'bg-[#FDA4AF]',
    kanjiAccent: '敬',
    title: 'JLPT N2 — Công sở, Kính ngữ (Keigo) & Thi thử',
    desc: '1000+ Kanji, văn phong báo chí, hội thoại Keigo N2 cùng AI gợi ý 3 phương án trả lời.',
    stat: '12 Bài học · Keigo',
  },
];

function StatusPill({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className="flex items-center justify-between rounded-xl border-[1.5px] border-[#1E293B] bg-white px-4 py-3">
      <span className="text-sm font-semibold text-[#1E293B]">{label}</span>
      <span
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${
          ok ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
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
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B]">
      {/* Minimal Editorial Navbar */}
      <header className="sticky top-0 z-20 border-b border-[#E7E0CC] bg-[#FCF9F0]/92 backdrop-blur">
        <div className="mx-auto flex h-18 max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] text-base font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B]">
              言
            </span>
            <span className="text-xl font-extrabold tracking-tight">KotoFlow</span>
          </div>

          <nav className="hidden items-center gap-5 text-sm font-medium text-[#57534E] lg:flex">
            <Link href="/courses" className="whitespace-nowrap hover:text-[#1E293B]">Lộ trình N5–N2</Link>
            <Link href="/srs" className="whitespace-nowrap hover:text-[#1E293B]">Ôn FSRS-5</Link>
            <Link href="/reading" className="whitespace-nowrap hover:text-[#1E293B]">Đọc &amp; Shadowing</Link>
            <Link href="/exams" className="whitespace-nowrap hover:text-[#1E293B]">Thi thử JLPT</Link>
            <Link href="/dictionary" className="whitespace-nowrap hover:text-[#1E293B]">Từ điển &amp; Kanji</Link>
            <Link href="/dashboard" className="whitespace-nowrap hover:text-[#1E293B]">Dashboard</Link>
          </nav>

          <div className="flex items-center gap-3 text-sm">
            <Link
              href="/login"
              className="font-semibold text-[#57534E] hover:text-[#1E293B]"
            >
              Đăng nhập
            </Link>
            <Link href="/dashboard" className="kf-btn-outline px-4 py-1.5 font-semibold">
              Bắt đầu học
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section — Editorial Warm Cream + Asymmetric Bento Grid + Metrics */}
      <section className="mx-auto max-w-6xl px-6 pb-10 pt-12">
        <div className="grid items-center gap-10 lg:grid-cols-[1.15fr_1fr_0.5fr]">
          {/* Left Hero Copy */}
          <div>
            <h1 className="text-4xl font-extrabold leading-[1.14] tracking-tight text-[#1E293B] sm:text-5xl">
              Chinh phục JLPT <br />
              từ N5 đến N2
            </h1>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[#57534E]">
              Học tiếng Nhật khép kín theo nhịp tự nhiên: lộ trình chuẩn JLPT, thuật toán nhớ sâu{' '}
              <strong className="text-[#1E293B]">FSRS-5</strong>, luyện nói{' '}
              <strong className="text-[#1E293B]">Shadowing</strong> đồng bộ câu và{' '}
              <strong className="text-[#1E293B]">AI Tutor</strong> đề xuất 3 phương án trả lời.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-4">
              <Link href="/courses" className="kf-btn-outline inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold">
                Khám phá lộ trình
              </Link>
              <Link href="/dictionary" className="kf-btn-ink inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold">
                Tra từ điển ngay
              </Link>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E293B]/20 bg-[#FBF2D5] px-3 py-1.5 text-xs font-bold text-[#92400E]">
                <Sparkles className="h-3.5 w-3.5" />
                SudachiPy + Gemini AI
              </span>
            </div>

            {/* Live Furigana Sample Strip */}
            <div className="jp-furigana mt-7 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-4 py-3 text-base shadow-[3px_3px_0_#1E293B]">
              <span className="mr-2 rounded-md border border-[#1E293B] bg-[#FFE4E6] px-1.5 py-0.5 text-[11px] font-bold text-[#9F1239] align-middle">
                N2
              </span>
              <ruby>近年<rt>きんねん</rt></ruby>、<ruby>企業<rt>きぎょう</rt></ruby>のリモートワーク
              <ruby>導入<rt>どうにゅう</rt></ruby>が<ruby>急速<rt>きゅうそく</rt></ruby>に
              <ruby>進<rt>すす</rt></ruby>んでいる。
            </div>
          </div>

          {/* Center Signature Asymmetric Bento Grid */}
          <div className="relative mx-auto grid w-full max-w-[330px] grid-cols-3 gap-0">
            <div className="flex h-26 items-center justify-center rounded-tl-[28px] rounded-bl-[28px] border-[1.5px] border-[#1E293B] bg-white">
              <BookOpen className="h-8 w-8 stroke-[1.5] text-[#1E293B]" />
            </div>
            <div className="flex h-26 items-center justify-center rounded-tr-[28px] border-y-[1.5px] border-r-[1.5px] border-[#1E293B] bg-[#FEF6D8]">
              <Brain className="h-8 w-8 stroke-[1.5] text-[#1E293B]" />
            </div>
            <div className="flex h-26 items-center justify-center text-2xl font-light text-[#1E293B]">
              ✦
            </div>

            <div className="flex h-26 items-center justify-center rounded-bl-[28px] border-x-[1.5px] border-b-[1.5px] border-[#1E293B] bg-[#FEF6D8]">
              <Languages className="h-8 w-8 stroke-[1.5] text-[#1E293B]" />
            </div>
            <div className="flex h-26 items-center justify-center border-r-[1.5px] border-b-[1.5px] border-[#1E293B] bg-white">
              <Link
                href="/reading"
                title="Mở Smart Reading & Shadowing Studio"
                className="flex h-16 w-16 flex-col items-center justify-center rounded-full border-[1.5px] border-[#1E293B] bg-[#FACC15] text-[10px] font-extrabold text-[#1E293B] transition hover:scale-105"
              >
                <Play className="h-4 w-4 fill-[#1E293B]" />
                <span>SHADOW</span>
              </Link>
            </div>
            <div className="flex h-26 items-center justify-center rounded-tr-[28px] border-t-[1.5px] border-r-[1.5px] border-b-[1.5px] border-[#1E293B] bg-white">
              <MessageSquareText className="h-8 w-8 stroke-[1.5] text-[#1E293B]" />
            </div>

            <div className="h-26" />
            <div className="flex h-26 items-center justify-center rounded-bl-[28px] border-x-[1.5px] border-b-[1.5px] border-[#1E293B] bg-white">
              <Mic className="h-8 w-8 stroke-[1.5] text-[#1E293B]" />
            </div>
            <Link
              href="/exams"
              title="Mở phòng thi thử JLPT N5–N2"
              className="flex h-26 items-center justify-center rounded-br-[28px] border-r-[1.5px] border-b-[1.5px] border-[#1E293B] bg-[#FEF6D8] transition hover:bg-[#FACC15]"
            >
              <ClipboardCheck className="h-8 w-8 stroke-[1.5] text-[#1E293B]" />
            </Link>
          </div>

          {/* Right Vertical Metric Column */}
          <div className="grid grid-cols-2 gap-5 lg:grid-cols-1">
            <div>
              <div className="text-2xl font-extrabold text-[#1E293B]">N5 – N2</div>
              <div className="text-xs font-medium text-[#57534E]">Lộ trình JLPT chuẩn hóa</div>
            </div>
            <div>
              <div className="text-2xl font-extrabold text-[#1E293B]">FSRS-5</div>
              <div className="text-xs font-medium text-[#57534E]">Tối ưu 90% tỷ lệ ghi nhớ</div>
            </div>
            <div>
              <div className="text-2xl font-extrabold text-[#1E293B]">3 Chế độ</div>
              <div className="text-xs font-medium text-[#57534E]">Shadowing & ghi âm A/B</div>
            </div>
            <div>
              <div className="text-2xl font-extrabold text-[#1E293B]">3 Gợi ý</div>
              <div className="text-xs font-medium text-[#57534E]">AI đề xuất phương án trả lời</div>
            </div>
          </div>
        </div>

        {/* Floating 3-Column Feature Bar (Signature Reference Motif) */}
        <div
          id="features"
          className="kf-card kf-shadow-bottom mt-12 grid divide-y-[1.5px] divide-[#E7E0CC] md:grid-cols-3 md:divide-x-[1.5px] md:divide-y-0"
        >
          <div className="flex items-start gap-4 p-6">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FEF6D8]">
              <Brain className="h-5 w-5 stroke-[1.6]" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#1E293B]">Ôn tập FSRS-5 thông minh</h2>
              <p className="mt-1 text-xs leading-relaxed text-[#57534E]">
                Tự điều chỉnh lịch ôn theo trí nhớ thực, phát hiện thẻ khó Leech và đẩy câu sai từ đề thi vào SRS.
              </p>
            </div>
          </div>

          <Link
            href="/reading"
            className="flex items-start gap-4 p-6 transition-colors hover:bg-[#FEF9E7]/60"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#E0F2FE]">
              <Headphones className="h-5 w-5 stroke-[1.6]" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#1E293B]">Smart Reading &amp; Shadowing</h2>
              <p className="mt-1 text-xs leading-relaxed text-[#57534E]">
                SudachiPy gắn Furigana chính xác cấp Kanji, tra từ 1-click, lặp câu Echo và ghi âm đối chiếu giọng mẫu.
              </p>
            </div>
          </Link>

          <div className="flex items-start gap-4 p-6">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FFE4E6]">
              <MessageSquareText className="h-5 w-5 stroke-[1.6]" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#1E293B]">AI Roleplay & Chấm viết</h2>
              <p className="mt-1 text-xs leading-relaxed text-[#57534E]">
                Hội thoại theo cấp JLPT (tới Keigo N2) luôn kèm 3 phương án trả lời đề xuất và sửa lỗi ngữ pháp chi tiết.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Featured Courses Band — Soft Warm Butter Background */}
      <section id="courses" className="border-y border-[#E7E0CC] bg-[#FBF2D5] py-14">
        <div className="mx-auto max-w-6xl px-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <h2 className="text-3xl font-extrabold tracking-tight text-[#1E293B]">
                Lộ trình JLPT Nổi bật
              </h2>
              <p className="mt-1.5 text-sm text-[#57534E]">
                Bốn cấp độ khép kín từ N5 sơ cấp tới N2 công sở, đồng bộ chặt với từ điển JMdict & KanjiVG.
              </p>
            </div>
          </div>

          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURED_LEVELS.map((item) => (
              <article
                key={item.level}
                className="kf-card flex flex-col justify-between p-4 transition-transform duration-150 hover:-translate-y-1 hover:shadow-[4px_4px_0_#1E293B]"
              >
                <div>
                  <div
                    className={`flex h-32 items-center justify-between rounded-xl border-[1.5px] border-[#1E293B] px-5 ${item.bannerBg}`}
                  >
                    <span className="text-5xl font-extrabold opacity-90">{item.kanjiAccent}</span>
                    <span className="rounded-lg border-[1.5px] border-[#1E293B] bg-white px-2.5 py-1 text-xs font-extrabold text-[#1E293B]">
                      JLPT {item.level}
                    </span>
                  </div>
                  <div className="mt-4 flex items-center justify-between">
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${item.tagColor}`}>
                      Chuẩn {item.level}
                    </span>
                    <span className="text-xs font-semibold text-[#B45309]">★★★★★</span>
                  </div>
                  <h3 className="mt-2.5 text-base font-extrabold leading-snug text-[#1E293B]">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#57534E]">{item.desc}</p>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-[#EFE8D5] pt-4">
                  <Link
                    href={`/courses/${item.code}`}
                    className="kf-btn-ink px-3.5 py-1.5 text-xs font-bold"
                  >
                    Vào học
                  </Link>
                  <span className="text-xs font-semibold text-[#57534E]">{item.stat}</span>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Sprint 1 Live Infrastructure Health */}
      <section id="system-status" className="mx-auto max-w-6xl px-6 py-12">
        <div className="kf-card p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold text-[#1E293B]">
                Trạng thái Hệ thống Trực tiếp (Sprint 1)
              </h2>
              <p className="mt-1 text-sm text-[#57534E]">
                Kết nối Next.js ↔ NestJS API (:4000) ↔ PostgreSQL 16 (pg_trgm) ↔ Redis 7 ↔ FastAPI SudachiPy (:8000).
              </p>
            </div>
            <span className="rounded-full border-[1.5px] border-[#1E293B] bg-[#FACC15] px-3 py-1 text-xs font-extrabold">
              Washi & Ink UI v1
            </span>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatusPill label="NestJS Core API (:4000)" ok={Boolean(health?.success)} />
            <StatusPill label="PostgreSQL 16 (kotoflow)" ok={deps?.postgres?.status === 'up'} />
            <StatusPill label="Redis 7 Cache/Queue" ok={deps?.redis?.status === 'up'} />
            <StatusPill label="FastAPI SudachiPy (:8000)" ok={deps?.aiNlp?.status === 'up'} />
          </div>

          {counts ? (
            <div className="mt-6 grid grid-cols-2 gap-3 border-t border-[#EFE8D5] pt-5 sm:grid-cols-4 lg:grid-cols-7">
              {[
                ['Khóa JLPT', counts.courses],
                ['Từ điển', counts.dictEntries],
                ['Kanji', counts.kanjiEntries],
                ['Shadowing', counts.readingArticles],
                ['Đề thi thử', counts.exams],
                ['Kịch bản AI', counts.aiScenarios],
                ['Thẻ FSRS', counts.srsCards],
              ].map(([label, val]) => (
                <div
                  key={label}
                  className="rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] px-3 py-2.5 text-center"
                >
                  <div className="text-xl font-extrabold text-[#1E293B]">{val}</div>
                  <div className="text-xs font-semibold text-[#57534E]">{label}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-5 rounded-xl border-[1.5px] border-[#1E293B] bg-[#FEF6D8] px-4 py-3 text-sm font-medium text-[#1E293B]">
              API chưa chạy — mở terminal tại <code>d:\DATN\kotoflow</code> và chạy <code>pnpm dev:api</code> để xem số liệu live.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
