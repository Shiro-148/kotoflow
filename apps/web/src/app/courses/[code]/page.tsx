'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  Circle,
  Clock,
  PlayCircle,
} from 'lucide-react';
import { AppNavbar } from '@/components/app-navbar';
import { RequireAuth } from '@/components/auth-provider';
import { JlptBadge } from '@/components/ui-helpers';
import { curriculumApi } from '@/lib/api';

function CourseTreeContent() {
  const params = useParams<{ code: string }>();
  const code = decodeURIComponent(params.code || 'JLPT-N5');

  const { data: tree, isLoading, error } = useQuery({
    queryKey: ['course-tree', code],
    queryFn: () => curriculumApi.getCourseTree(code),
    enabled: Boolean(code),
  });

  const allLessons = (tree?.units ?? []).flatMap((u) => u.lessons);
  const completedCount =
    tree?.completedLessons ??
    allLessons.filter((l) => l.status === 'completed').length;
  const totalCount = tree?.lessonCount ?? allLessons.length;
  const pct =
    tree?.progressPercent ??
    (totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0);

  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B]">
      <AppNavbar />

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <Link
          href="/courses"
          className="mb-5 inline-flex items-center gap-1.5 text-sm font-bold text-[#57534E] hover:text-[#1E293B]"
        >
          <ArrowLeft className="h-4 w-4" />
          Quay lại danh sách khóa học
        </Link>

        {isLoading ? (
          <div className="space-y-4">
            <div className="h-36 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-[#FBF2D5]" />
            <div className="h-56 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white" />
          </div>
        ) : error || !tree ? (
          <div className="kf-card p-6 text-sm font-semibold text-[#DC2626]">
            Không tìm thấy khóa học <code>{code}</code>.
          </div>
        ) : (
          <>
            {/* Course Hero Card */}
            <section className="kf-card kf-shadow mb-8 bg-[#FBF2D5] p-6 sm:p-7">
              <div className="flex flex-wrap items-center gap-2.5">
                <JlptBadge level={tree.jlptLevel} prefix="JLPT " />
                <span className="rounded-md border border-[#1E293B] bg-white px-2.5 py-0.5 text-xs font-extrabold">
                  {tree.code}
                </span>
              </div>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl">
                {tree.title}
              </h1>
              <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-[#57534E]">
                {tree.description}
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-4">
                <div className="flex flex-1 items-center gap-3 min-w-[220px]">
                  <div className="h-3.5 flex-1 overflow-hidden rounded-full border-[1.5px] border-[#1E293B] bg-white">
                    <div
                      className="h-full bg-[#059669] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="text-sm font-extrabold text-[#1E293B]">{pct}%</span>
                </div>
                <span className="text-xs font-bold text-[#57534E]">
                  {completedCount}/{totalCount} bài học đã hoàn thành
                </span>
              </div>
            </section>

            {/* Units & Lessons Tree */}
            <div className="space-y-6">
              {tree.units.map((unit, uIdx) => (
                <section key={unit.id} className="kf-card kf-shadow overflow-hidden">
                  <div className="border-b-[1.5px] border-[#1E293B] bg-[#FEF9E7] px-6 py-4">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-[#92400E]">
                      Chương {uIdx + 1}
                    </div>
                    <h2 className="mt-0.5 text-lg font-extrabold text-[#1E293B]">{unit.title}</h2>
                    {unit.description && (
                      <p className="mt-1 text-xs text-[#57534E]">{unit.description}</p>
                    )}
                  </div>

                  <div className="divide-y divide-[#EFE8D5]">
                    {unit.lessons.map((lesson, lIdx) => {
                      const status = lesson.status ?? 'not_started';
                      const quizScore = lesson.quizScore;
                      const isDone = status === 'completed';
                      const isInProgress = status === 'in_progress';

                      return (
                        <Link
                          key={lesson.id}
                          href={`/lessons/${encodeURIComponent(lesson.id)}`}
                          className="flex flex-col justify-between gap-3 px-6 py-4 transition hover:bg-[#FCF9F0] sm:flex-row sm:items-center"
                        >
                          <div className="flex items-start gap-3.5">
                            <div className="mt-0.5">
                              {isDone ? (
                                <CheckCircle2 className="h-5 w-5 text-[#059669]" />
                              ) : isInProgress ? (
                                <PlayCircle className="h-5 w-5 text-[#B45309]" />
                              ) : (
                                <Circle className="h-5 w-5 text-[#A8A29E]" />
                              )}
                            </div>
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-extrabold text-[#57534E]">
                                  Bài {lIdx + 1}
                                </span>
                                <span className="rounded-md border border-[#E7E0CC] bg-[#FCF9F0] px-2 py-0.5 text-[11px] font-bold uppercase text-[#57534E]">
                                  {lesson.lessonType}
                                </span>
                                {typeof quizScore === 'number' && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-[#059669] bg-[#D1FAE5] px-2 py-0.5 text-[11px] font-extrabold text-[#065F46]">
                                    <BookOpenCheck className="h-3 w-3" />
                                    Quiz {quizScore}%
                                  </span>
                                )}
                              </div>
                              <h3 className="mt-1 text-base font-extrabold text-[#1E293B]">
                                {lesson.title}
                              </h3>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 self-end sm:self-center">
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#57534E]">
                              <Clock className="h-3.5 w-3.5" />
                              {lesson.estimatedMinutes} phút
                            </span>
                            <span className="kf-btn-outline inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-extrabold">
                              {isDone ? 'Ôn lại' : 'Vào học'}
                              <ArrowRight className="h-3.5 w-3.5" />
                            </span>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export default function CourseTreePage() {
  return (
    <RequireAuth>
      <CourseTreeContent />
    </RequireAuth>
  );
}
