'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BookOpen, CheckCircle2, Layers } from 'lucide-react';
import { RequireAuth } from '@/components/auth-provider';
import { JlptBadge } from '@/components/ui-helpers';
import { curriculumApi } from '@/lib/api';
import type { CourseSummaryDto } from '@/lib/types';

const EMPTY_COURSES: CourseSummaryDto[] = [];

const LEVEL_BANNER: Record<string, { bg: string; kanji: string }> = {
  N5: { bg: 'bg-[#FACC15] text-[#1E293B]', kanji: '始' },
  N4: { bg: 'bg-[#38BDF8] text-[#1E293B]', kanji: '話' },
  N3: { bg: 'bg-[#1E293B] text-[#FACC15] dark:bg-[#26221E] dark:text-[#FACC15]', kanji: '読' },
  N2: { bg: 'bg-[#FDA4AF] text-[#1E293B]', kanji: '敬' },
};

function CoursesContent() {
  const { data: courses, isLoading, error } = useQuery({
    queryKey: ['courses'],
    queryFn: () => curriculumApi.getCourses(),
    staleTime: 5 * 60_000,
  });

  const courseList = courses ?? EMPTY_COURSES;

  return (
    <div className="min-h-screen overflow-x-clip bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main className="mx-auto w-full max-w-6xl min-w-0 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-6 flex flex-col justify-between gap-4 sm:mb-8 sm:flex-row sm:items-end">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E293B] bg-[#FBF2D5] px-3 py-1 text-xs font-extrabold text-[#92400E] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-amber-300">
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              Lộ trình chuẩn hóa JLPT N5 – N2
            </span>
            <h1 className="mt-3 break-words text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl dark:text-[#F3EFE6]">
              Khóa học Tiếng Nhật KotoFlow
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-[#57534E] dark:text-[#B5AEA4]">
              Mỗi bài học kết hợp Từ vựng, Kanji, Ngữ pháp và Kiểm tra nhanh, đồng bộ 1-click vào bộ thẻ FSRS-5.
            </p>
          </div>
          <Link
            href="/dictionary"
            className="kf-btn-outline inline-flex min-h-[44px] w-full shrink-0 items-center justify-center self-start px-4 py-2 text-sm font-bold sm:min-h-0 sm:w-auto"
          >
            Mở Từ điển &amp; Kanji
          </Link>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 gap-5 sm:gap-6 md:grid-cols-2">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-64 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white dark:border-[#36302A] dark:bg-[#1D1A17]"
              />
            ))}
          </div>
        ) : error ? (
          <div className="kf-card p-6 text-sm font-semibold text-[#DC2626] dark:text-red-300">
            Không thể tải danh sách khóa học. Hãy đảm bảo máy chủ API đang chạy.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:gap-6 md:grid-cols-2">
            {courseList.map((course) => {
              const style = LEVEL_BANNER[course.jlptLevel] ?? LEVEL_BANNER.N5;
              const totalLessons = course.lessonCount ?? 0;
              const completed = course.completedLessons ?? 0;
              const pct =
                course.progressPercent ??
                (totalLessons > 0 ? Math.round((completed / totalLessons) * 100) : 0);

              return (
                <article
                  key={course.id}
                  className="kf-card kf-shadow kf-cv-card kf-card-interactive flex min-w-0 flex-col justify-between p-4 sm:p-5"
                >
                  <div className="min-w-0">
                    <div
                      className={`flex h-24 items-center justify-between rounded-xl border-[1.5px] border-[#1E293B] px-4 sm:h-28 sm:px-6 dark:border-[#5C5349] ${style.bg}`}
                    >
                      <span className="text-4xl font-extrabold sm:text-5xl">{style.kanji}</span>
                      <div className="flex flex-col items-end gap-1.5">
                        <JlptBadge level={course.jlptLevel} prefix="JLPT " />
                        <span className="rounded-md border border-[#1E293B] bg-white/95 px-2 py-0.5 text-[11px] font-bold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#141210]/90 dark:text-[#F3EFE6]">
                          {course.code}
                        </span>
                      </div>
                    </div>

                    <h2 className="mt-4 break-words text-lg font-extrabold tracking-tight text-[#1E293B] sm:text-xl dark:text-[#F3EFE6]">
                      {course.title}
                    </h2>
                    <p className="mt-1.5 break-words text-sm leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                      {course.description}
                    </p>

                    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
                      {typeof course.unitCount === 'number' && (
                        <span className="inline-flex items-center gap-1">
                          <Layers className="h-3.5 w-3.5 shrink-0 text-[#1E293B] dark:text-[#F3EFE6]" />
                          {course.unitCount} Chương
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#059669] dark:text-emerald-400" />
                        {completed}/{totalLessons} bài hoàn thành
                      </span>
                    </div>

                    {/* Progress bar (GPU scaleX) */}
                    <div className="mt-3 flex items-center gap-3">
                      <div className="h-3 min-w-0 flex-1 overflow-hidden rounded-full border-[1.5px] border-[#1E293B] bg-[#FCF9F0] dark:border-[#5C5349] dark:bg-[#26221E]">
                        <div
                          className="h-full w-full origin-left bg-[#059669] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none dark:bg-emerald-400"
                          style={{ transform: `scaleX(${Math.min(1, Math.max(0, pct / 100))})` }}
                        />
                      </div>
                      <span className="shrink-0 text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">{pct}%</span>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-col gap-2.5 border-t border-[#EFE8D5] pt-4 sm:flex-row sm:items-center sm:justify-between dark:border-[#36302A]">
                    <Link
                      href={`/courses/${encodeURIComponent(course.code)}`}
                      className="kf-btn-ink inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2 text-xs font-extrabold sm:min-h-[38px] sm:w-auto"
                    >
                      Mở lộ trình khóa học
                      <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                    </Link>
                    <span className="text-center text-xs font-bold text-[#57534E] sm:text-right dark:text-[#B5AEA4]">
                      {pct === 100 ? 'Đã hoàn thành' : pct > 0 ? 'Đang học' : 'Sẵn sàng'}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

export default function CoursesPage() {
  return (
    <RequireAuth>
      <CoursesContent />
    </RequireAuth>
  );
}
