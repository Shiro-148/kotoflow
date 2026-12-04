'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BookA,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Languages,
  Plus,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { AppNavbar } from '@/components/app-navbar';
import { RequireAuth, useAuth } from '@/components/auth-provider';
import { JlptBadge } from '@/components/ui-helpers';
import { ApiError, curriculumApi, srsApi } from '@/lib/api';
import type { KanjiEntryDto, LessonCompleteResultDto, VocabItemDto } from '@/lib/types';

type LessonTab = 'vocab' | 'kanji' | 'grammar' | 'quiz';

function LessonStudyContent() {
  const params = useParams<{ id: string }>();
  const lessonId = decodeURIComponent(params.id || '');
  const queryClient = useQueryClient();
  const { refreshUser } = useAuth();

  const [activeTab, setActiveTab] = useState<LessonTab>('vocab');
  const [addedKeys, setAddedKeys] = useState<Record<string, 'added' | 'exists'>>({});
  const [srsNotice, setSrsNotice] = useState<string | null>(null);

  // Quiz state
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [addToSrs, setAddToSrs] = useState(true);
  const [quizResult, setQuizResult] = useState<LessonCompleteResultDto | null>(null);
  const [quizError, setQuizError] = useState<string | null>(null);

  const { data: lesson, isLoading, error } = useQuery({
    queryKey: ['lesson', lessonId],
    queryFn: () => curriculumApi.getLesson(lessonId),
    enabled: Boolean(lessonId),
  });

  const addSrsMutation = useMutation({
    mutationFn: async (input: {
      key: string;
      sourceType: 'vocab' | 'kanji';
      sourceRefId: string;
      frontText: string;
      reading?: string;
      meaningVi: string;
      contextSentence?: string;
    }) => {
      try {
        await srsApi.createCard({
          sourceType: input.sourceType,
          sourceRefId: input.sourceRefId,
          frontText: input.frontText,
          reading: input.reading,
          meaningVi: input.meaningVi,
          contextSentence: input.contextSentence,
        });
        return { key: input.key, status: 'added' as const, label: input.frontText };
      } catch (err) {
        if (err instanceof ApiError && (err.code === 'SRS_002' || err.status === 409)) {
          return { key: input.key, status: 'exists' as const, label: input.frontText };
        }
        throw err;
      }
    },
    onSuccess: (res) => {
      setAddedKeys((prev) => ({ ...prev, [res.key]: res.status }));
      setSrsNotice(
        res.status === 'added'
          ? `Đã thêm "${res.label}" vào bộ thẻ FSRS-5!`
          : `Thẻ "${res.label}" đã có sẵn trong bộ SRS của bạn.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setSrsNotice(err instanceof ApiError ? err.message : 'Không thể thêm thẻ SRS lúc này.');
    },
  });

  const completeMutation = useMutation({
    mutationFn: (payload: { answers: number[]; addToSrs: boolean }) =>
      curriculumApi.completeLesson(lessonId, payload),
    onSuccess: (res) => {
      setQuizResult(res);
      setQuizError(null);
      void queryClient.invalidateQueries({ queryKey: ['lesson', lessonId] });
      void queryClient.invalidateQueries({ queryKey: ['courses'] });
      void queryClient.invalidateQueries({ queryKey: ['course-tree'] });
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
      void refreshUser();
    },
    onError: (err) => {
      setQuizError(err instanceof ApiError ? err.message : 'Không thể nộp bài kiểm tra.');
    },
  });

  const vocabItems = lesson?.vocab ?? [];
  const kanjiEntries = lesson?.kanji ?? [];
  const grammarPoints = lesson?.grammar ?? [];
  const quizQuestions = lesson?.quiz ?? [];
  const course = lesson?.course;

  function handleAddVocab(v: VocabItemDto) {
    addSrsMutation.mutate({
      key: `vocab-${v.id}`,
      sourceType: 'vocab',
      sourceRefId: v.id,
      frontText: v.word,
      reading: v.reading,
      meaningVi: v.meaningVi,
      contextSentence: v.exampleJp
        ? `${v.exampleJp}${v.exampleVi ? ` (${v.exampleVi})` : ''}`
        : undefined,
    });
  }

  function handleAddKanji(k: KanjiEntryDto) {
    const readingParts = [
      k.onyomi?.length ? `On: ${k.onyomi.join(', ')}` : '',
      k.kunyomi?.length ? `Kun: ${k.kunyomi.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    addSrsMutation.mutate({
      key: `kanji-${k.character}`,
      sourceType: 'kanji',
      sourceRefId: k.character,
      frontText: k.character,
      reading: readingParts || undefined,
      meaningVi: `${k.hanViet ? `[${k.hanViet}] ` : ''}${k.meaningVi}`,
    });
  }

  function handleSubmitQuiz() {
    setQuizError(null);
    if (quizQuestions.length > 0 && Object.keys(answers).length < quizQuestions.length) {
      setQuizError('Vui lòng chọn đáp án cho tất cả câu hỏi trước khi nộp bài.');
      return;
    }
    const ordered = quizQuestions.map((_, idx) => answers[idx] ?? 0);
    completeMutation.mutate({ answers: ordered, addToSrs });
  }

  const tabs: { id: LessonTab; label: string; count: number; icon: typeof BookOpen }[] = [
    { id: 'vocab', label: 'Từ vựng', count: vocabItems.length, icon: BookA },
    { id: 'kanji', label: 'Kanji', count: kanjiEntries.length, icon: Languages },
    { id: 'grammar', label: 'Ngữ pháp', count: grammarPoints.length, icon: BookOpen },
    { id: 'quiz', label: 'Kiểm tra nhanh', count: quizQuestions.length, icon: ClipboardCheck },
  ];

  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B]">
      <AppNavbar />

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <Link
            href={course?.code ? `/courses/${encodeURIComponent(course.code)}` : '/courses'}
            className="inline-flex items-center gap-1.5 text-sm font-bold text-[#57534E] hover:text-[#1E293B]"
          >
            <ArrowLeft className="h-4 w-4" />
            {course ? `Quay lại ${course.code}` : 'Quay lại khóa học'}
          </Link>
          {lesson?.progress?.status === 'completed' && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#059669] bg-[#D1FAE5] px-3 py-1 text-xs font-extrabold text-[#065F46]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Đã hoàn thành
              {typeof lesson.progress.quizScore === 'number'
                ? ` · Quiz ${lesson.progress.quizScore}%`
                : ''}
            </span>
          )}
        </div>

        {isLoading ? (
          <div className="space-y-4">
            <div className="h-28 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-[#FBF2D5]" />
            <div className="h-72 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white" />
          </div>
        ) : error || !lesson ? (
          <div className="kf-card p-6 text-sm font-semibold text-[#DC2626]">
            Không thể tải nội dung bài học.
          </div>
        ) : (
          <>
            {/* Lesson Header */}
            <section className="kf-card kf-shadow mb-6 bg-[#FBF2D5] p-6">
              <div className="flex flex-wrap items-center gap-2">
                {course?.jlptLevel && <JlptBadge level={course.jlptLevel} prefix="JLPT " />}
                {lesson.unit?.title && (
                  <span className="text-xs font-bold text-[#92400E]">{lesson.unit.title}</span>
                )}
              </div>
              <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl">
                {lesson.title}
              </h1>
              <p className="mt-1 text-xs font-semibold text-[#57534E]">
                Thời lượng ước tính: {lesson.estimatedMinutes} phút · {vocabItems.length} từ vựng ·{' '}
                {kanjiEntries.length} Kanji · {grammarPoints.length} ngữ pháp
              </p>
            </section>

            {/* SRS Toast Banner */}
            {srsNotice && (
              <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] px-4 py-2.5 text-sm font-bold text-[#065F46]">
                <span className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4" />
                  {srsNotice}
                </span>
                <button
                  type="button"
                  onClick={() => setSrsNotice(null)}
                  className="text-xs font-extrabold underline"
                >
                  Đóng
                </button>
              </div>
            )}

            {/* 4 Study Tabs */}
            <div
              role="tablist"
              className="mb-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4"
            >
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex items-center justify-center gap-2 rounded-xl border-[1.5px] px-3.5 py-3 text-sm font-extrabold transition ${
                      active
                        ? 'border-[#1E293B] bg-[#1E293B] text-white shadow-[3px_3px_0_#FACC15]'
                        : 'border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FEF6D8]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{tab.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                        active ? 'bg-[#FACC15] text-[#1E293B]' : 'bg-[#FBF2D5] text-[#92400E]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* TAB 1: TỪ VỰNG */}
            {activeTab === 'vocab' && (
              <div className="space-y-4">
                {vocabItems.length === 0 ? (
                  <div className="kf-card p-6 text-sm text-[#57534E]">
                    Bài học này chưa có mục từ vựng riêng.
                  </div>
                ) : (
                  vocabItems.map((v) => {
                    const key = `vocab-${v.id}`;
                    const status = addedKeys[key] ?? (v.inSrs ? 'exists' : undefined);
                    return (
                      <article
                        key={v.id}
                        className="kf-card kf-shadow flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-start"
                      >
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-baseline gap-3">
                            <span className="jp-furigana text-2xl font-extrabold text-[#1E293B]">
                              <ruby>
                                {v.word}
                                {v.reading && v.reading !== v.word && <rt>{v.reading}</rt>}
                              </ruby>
                            </span>
                            <span className="rounded-md border border-[#E7E0CC] bg-[#FCF9F0] px-2 py-0.5 text-xs font-bold text-[#57534E]">
                              {v.partOfSpeech}
                            </span>
                            <JlptBadge level={v.jlptLevel} />
                          </div>
                          <p className="text-base font-bold text-[#1E293B]">{v.meaningVi}</p>
                          {v.exampleJp && (
                            <div className="rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] px-3.5 py-2.5 text-sm">
                              <div className="font-medium text-[#1E293B]">{v.exampleJp}</div>
                              {v.exampleVi && (
                                <div className="mt-0.5 text-xs text-[#57534E]">{v.exampleVi}</div>
                              )}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleAddVocab(v)}
                          disabled={addSrsMutation.isPending}
                          className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3.5 py-2 text-xs font-extrabold transition ${
                            status
                              ? 'bg-[#D1FAE5] text-[#065F46]'
                              : 'bg-[#FACC15] text-[#1E293B] shadow-[2px_2px_0_#1E293B] hover:bg-[#FDE047]'
                          }`}
                        >
                          {status ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                          {status === 'added'
                            ? 'Đã thêm SRS'
                            : status === 'exists'
                              ? 'Đã có trong SRS'
                              : 'Thêm SRS'}
                        </button>
                      </article>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 2: KANJI */}
            {activeTab === 'kanji' && (
              <div className="grid gap-5 md:grid-cols-2">
                {kanjiEntries.length === 0 ? (
                  <div className="kf-card p-6 text-sm text-[#57534E] md:col-span-2">
                    Bài học này chưa có mục Kanji riêng.
                  </div>
                ) : (
                  kanjiEntries.map((k) => {
                    const key = `kanji-${k.character}`;
                    const status = addedKeys[key] ?? (k.inSrs ? 'exists' : undefined);
                    return (
                      <article key={k.character} className="kf-card kf-shadow p-5">
                        <div className="flex items-start gap-4">
                          {/* Kanji Glyph Grid Box + Stroke Count Badge */}
                          <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FEF9E7] shadow-[3px_3px_0_#1E293B]">
                            <div
                              className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[#1E293B]/20"
                              aria-hidden="true"
                            />
                            <div
                              className="pointer-events-none absolute inset-y-0 left-1/2 border-l border-dashed border-[#1E293B]/20"
                              aria-hidden="true"
                            />
                            <span className="relative text-5xl font-extrabold text-[#1E293B]">
                              {k.character}
                            </span>
                            <span className="absolute -bottom-2.5 right-1.5 rounded-full border border-[#1E293B] bg-[#FACC15] px-2 py-0.5 text-[10px] font-extrabold text-[#1E293B]">
                              {k.strokeCount} nét
                            </span>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {k.hanViet && (
                                <span className="text-base font-extrabold uppercase tracking-wide text-[#DC2626]">
                                  {k.hanViet}
                                </span>
                              )}
                              <JlptBadge level={k.jlptLevel} />
                            </div>
                            <p className="mt-1 text-sm font-bold text-[#1E293B]">{k.meaningVi}</p>

                            <div className="mt-2.5 space-y-1 text-xs">
                              <div>
                                <span className="font-extrabold text-[#57534E]">Âm On: </span>
                                <span className="font-semibold text-[#1E293B]">
                                  {k.onyomi?.length ? k.onyomi.join('、') : '—'}
                                </span>
                              </div>
                              <div>
                                <span className="font-extrabold text-[#57534E]">Âm Kun: </span>
                                <span className="font-semibold text-[#1E293B]">
                                  {k.kunyomi?.length ? k.kunyomi.join('、') : '—'}
                                </span>
                              </div>
                              {k.radicals?.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1 pt-1">
                                  <span className="font-extrabold text-[#57534E]">Bộ thủ:</span>
                                  {k.radicals.map((rad) => (
                                    <span
                                      key={rad}
                                      className="rounded border border-[#1E293B]/30 bg-[#FCF9F0] px-1.5 py-0.5 text-[11px] font-bold"
                                    >
                                      {rad}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="mt-4 flex justify-end border-t border-[#EFE8D5] pt-3">
                          <button
                            type="button"
                            onClick={() => handleAddKanji(k)}
                            disabled={addSrsMutation.isPending}
                            className={`inline-flex items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition ${
                              status
                                ? 'bg-[#D1FAE5] text-[#065F46]'
                                : 'bg-[#FACC15] text-[#1E293B] shadow-[2px_2px_0_#1E293B] hover:bg-[#FDE047]'
                            }`}
                          >
                            {status ? (
                              <Check className="h-3.5 w-3.5" />
                            ) : (
                              <Plus className="h-3.5 w-3.5" />
                            )}
                            {status === 'added'
                              ? 'Đã thêm SRS'
                              : status === 'exists'
                                ? 'Đã có trong SRS'
                                : 'Thêm SRS'}
                          </button>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 3: NGỮ PHÁP */}
            {activeTab === 'grammar' && (
              <div className="space-y-5">
                {grammarPoints.length === 0 ? (
                  <div className="kf-card p-6 text-sm text-[#57534E]">
                    Bài học này chưa có mục ngữ pháp riêng.
                  </div>
                ) : (
                  grammarPoints.map((g) => {
                    const examples = g.examplesJson ?? g.examples ?? [];
                    return (
                      <article key={g.id} className="kf-card kf-shadow p-6">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h2 className="text-xl font-extrabold text-[#1E293B]">{g.title}</h2>
                          <JlptBadge level={g.jlptLevel} prefix="JLPT " />
                        </div>

                        <div className="mt-3 rounded-xl border-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-4 py-3 text-sm font-extrabold text-[#1E293B]">
                          Cấu trúc: {g.structure}
                        </div>

                        <p className="mt-3 text-sm font-bold text-[#92400E]">
                          Ý nghĩa: {g.meaningVi}
                        </p>
                        <p className="mt-1.5 text-sm leading-relaxed text-[#57534E]">
                          {g.explanationVi}
                        </p>

                        {examples.length > 0 && (
                          <div className="mt-4 space-y-2 border-t border-[#EFE8D5] pt-4">
                            <div className="text-xs font-extrabold uppercase tracking-wider text-[#57534E]">
                              Ví dụ minh họa
                            </div>
                            {examples.map((ex, idx) => (
                              <div
                                key={idx}
                                className="rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] px-4 py-2.5"
                              >
                                <div className="text-sm font-bold text-[#1E293B]">{ex.jp}</div>
                                {ex.reading && (
                                  <div className="text-xs text-[#92400E]">{ex.reading}</div>
                                )}
                                <div className="mt-0.5 text-xs text-[#57534E]">{ex.vi}</div>
                              </div>
                            ))}
                          </div>
                        )}
                      </article>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 4: KIỂM TRA NHANH (MINI-QUIZ) */}
            {activeTab === 'quiz' && (
              <section className="kf-card kf-shadow p-6">
                <div className="mb-5">
                  <h2 className="text-xl font-extrabold text-[#1E293B]">
                    Kiểm tra nhanh cuối bài
                  </h2>
                  <p className="mt-1 text-sm text-[#57534E]">
                    Hoàn thành mini-quiz để nhận XP, duy trì chuỗi Streak và tự động thêm thẻ mới vào bộ FSRS-5.
                  </p>
                </div>

                {quizError && (
                  <div className="mb-4 rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-4 py-3 text-sm font-semibold text-[#991B1B]">
                    {quizError}
                  </div>
                )}

                {quizResult && (
                  <div className="mb-6 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] p-5 shadow-[3px_3px_0_#1E293B]">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-12 w-12 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15]">
                          <Trophy className="h-6 w-6 text-[#1E293B]" />
                        </div>
                        <div>
                          <div className="text-lg font-extrabold text-[#065F46]">
                            Hoàn thành bài học! Điểm số: {quizResult.quizScore}%
                          </div>
                          <div className="mt-0.5 text-xs font-bold text-[#065F46]">
                            {typeof quizResult.xpEarned === 'number' &&
                              `+${quizResult.xpEarned} XP`}
                            {typeof quizResult.srsCardsCreated === 'number' &&
                              ` · Đã thêm ${quizResult.srsCardsCreated} thẻ SRS mới`}
                            {typeof quizResult.currentStreak === 'number' &&
                              ` · Chuỗi ${quizResult.currentStreak} ngày`}
                          </div>
                        </div>
                      </div>
                      <Link
                        href="/srs/review"
                        className="kf-btn-ink px-4 py-2 text-xs font-extrabold"
                      >
                        Ôn thẻ FSRS ngay
                      </Link>
                    </div>
                  </div>
                )}

                {quizQuestions.length === 0 ? (
                  <div className="space-y-4">
                    <p className="text-sm text-[#57534E]">
                      Bài học này không có câu hỏi trắc nghiệm. Bạn có thể đánh dấu hoàn thành ngay.
                    </p>
                    <button
                      type="button"
                      onClick={() => completeMutation.mutate({ answers: [], addToSrs })}
                      disabled={completeMutation.isPending}
                      className="kf-btn-ink px-5 py-2.5 text-sm font-extrabold"
                    >
                      {completeMutation.isPending ? 'Đang lưu...' : 'Đánh dấu hoàn thành bài học'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {quizQuestions.map((q, qIdx) => {
                      const prompt = q.prompt || `Câu ${qIdx + 1}`;
                      const chosen = answers[qIdx];
                      const showFeedback = Boolean(quizResult);
                      return (
                        <div
                          key={q.id ?? qIdx}
                          className="rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-4"
                        >
                          <div className="text-sm font-extrabold text-[#1E293B]">
                            Câu {qIdx + 1}: {prompt}
                          </div>
                          <div className="mt-3 grid gap-2 sm:grid-cols-2">
                            {q.options.map((opt, optIdx) => {
                              const isSelected = chosen === optIdx;
                              const isCorrect = q.correctOptionIndex === optIdx;
                              let cls =
                                'border-[#1E293B]/30 bg-white text-[#1E293B] hover:border-[#1E293B]';
                              if (showFeedback) {
                                if (isCorrect) {
                                  cls = 'border-[#059669] bg-[#D1FAE5] text-[#065F46] font-extrabold';
                                } else if (isSelected && !isCorrect) {
                                  cls = 'border-[#DC2626] bg-[#FEE2E2] text-[#991B1B]';
                                }
                              } else if (isSelected) {
                                cls =
                                  'border-[#1E293B] bg-[#FACC15] text-[#1E293B] shadow-[2px_2px_0_#1E293B]';
                              }
                              return (
                                <button
                                  key={optIdx}
                                  type="button"
                                  disabled={showFeedback}
                                  onClick={() =>
                                    setAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))
                                  }
                                  className={`rounded-xl border-[1.5px] px-3.5 py-2.5 text-left text-sm font-semibold transition ${cls}`}
                                >
                                  <span className="mr-2 font-extrabold">
                                    {String.fromCharCode(65 + optIdx)}.
                                  </span>
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                          {showFeedback && q.explanationVi && (
                            <p className="mt-2.5 text-xs font-medium text-[#57534E]">
                              Giải thích: {q.explanationVi}
                            </p>
                          )}
                        </div>
                      );
                    })}

                    <label className="flex items-center gap-2.5 text-sm font-bold text-[#1E293B]">
                      <input
                        type="checkbox"
                        checked={addToSrs}
                        onChange={(e) => setAddToSrs(e.target.checked)}
                        className="h-4 w-4 accent-[#1E293B]"
                      />
                      Tự động thêm từ vựng & Kanji trong bài vào bộ thẻ FSRS-5 (không trùng lặp)
                    </label>

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={handleSubmitQuiz}
                        disabled={completeMutation.isPending}
                        className="kf-btn-ink px-6 py-3 text-sm font-extrabold disabled:opacity-60"
                      >
                        {completeMutation.isPending ? 'Đang chấm điểm...' : 'Nộp bài & Hoàn thành'}
                      </button>
                      {quizResult && (
                        <button
                          type="button"
                          onClick={() => {
                            setAnswers({});
                            setQuizResult(null);
                          }}
                          className="kf-btn-outline px-4 py-2.5 text-xs font-bold"
                        >
                          Làm lại bài kiểm tra
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default function LessonPage() {
  return (
    <RequireAuth>
      <LessonStudyContent />
    </RequireAuth>
  );
}
