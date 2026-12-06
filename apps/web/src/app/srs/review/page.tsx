'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  Keyboard,
  Layers,
  RefreshCw,
  Sparkles,
  Tag,
  Trophy,
} from 'lucide-react';
import { RequireAuth, useAuth } from '@/components/auth-provider';
import { formatSrsStateLabel } from '@/components/ui-helpers';
import { ApiError, generateUuid, srsApi } from '@/lib/api';
import type { IntervalPreviewsMap, SrsCardDto, SrsRating } from '@/lib/types';

function formatSourceTypeBadge(sourceType?: string | null): { label: string; style: string } {
  switch (sourceType) {
    case 'exam_note':
      return {
        label: 'Sổ từ đề thi',
        style:
          'bg-[#FEF3C7] text-[#92400E] border-[#1E293B] dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700/60',
      };
    case 'exam':
    case 'exam_wrong':
      return {
        label: 'Câu sai đề thi',
        style:
          'bg-[#FFE4E6] text-[#9F1239] border-[#1E293B] dark:bg-red-950/50 dark:text-red-300 dark:border-red-700/60',
      };
    case 'reading':
      return {
        label: 'Bài đọc',
        style:
          'bg-[#DBEAFE] text-[#1D4ED8] border-[#1E293B] dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-700/60',
      };
    case 'ai':
      return {
        label: 'AI Tutor',
        style:
          'bg-[#FCE7F3] text-[#9D174D] border-[#1E293B] dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-700/60',
      };
    case 'custom':
      return {
        label: 'Tự tạo',
        style:
          'bg-[#F3E8FF] text-[#6B21A8] border-[#1E293B] dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-700/60',
      };
    case 'lesson':
    case 'vocab':
      return {
        label: 'Bài học',
        style:
          'bg-[#D1FAE5] text-[#065F46] border-[#1E293B] dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-700/60',
      };
    case 'grammar':
      return {
        label: 'Ngữ pháp',
        style:
          'bg-[#FEF3C7] text-[#92400E] border-[#1E293B] dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700/60',
      };
    case 'kanji':
      return {
        label: 'Kanji',
        style:
          'bg-[#FBF2D5] text-[#92400E] border-[#1E293B] dark:bg-[#2D2516] dark:text-amber-300 dark:border-amber-700/60',
      };
    case 'dictionary':
    case 'dict':
      return {
        label: 'Từ điển',
        style:
          'bg-[#E0F2FE] text-[#075985] border-[#1E293B] dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-700/60',
      };
    default:
      return {
        label: sourceType || 'Khác',
        style:
          'bg-[#FBF2D5] text-[#57534E] border-[#1E293B] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:border-[#5C5349]',
      };
  }
}

function extractPreviewLabel(previews: IntervalPreviewsMap | undefined, rating: SrsRating): string {
  const defaults: Record<SrsRating, string> = {
    1: '< 10 phút',
    2: '1 ngày',
    3: '3 ngày',
    4: '7 ngày',
  };
  if (!previews) return defaults[rating];

  if (Array.isArray(previews)) {
    const match = previews.find((p) => p.rating === rating) ?? previews[rating - 1];
    return match?.labelVi || match?.label || defaults[rating];
  }

  const mapByNum = previews as Record<string, { label?: string; labelVi?: string } | undefined>;
  const keyNames: Record<SrsRating, string> = { 1: 'again', 2: 'hard', 3: 'good', 4: 'easy' };
  const entry = mapByNum[String(rating)] ?? mapByNum[keyNames[rating]];
  return entry?.labelVi || entry?.label || defaults[rating];
}

const RATING_BUTTONS: {
  rating: SrsRating;
  keyHint: string;
  label: string;
  subVi: string;
  className: string;
}[] = [
  {
    rating: 1,
    keyHint: '1',
    label: 'Again',
    subVi: 'Quên',
    className:
      'bg-[#FEE2E2] text-[#DC2626] border-[#1E293B] hover:bg-[#FECACA] hover:shadow-[3px_3px_0_#1E293B] dark:bg-red-950/60 dark:text-red-300 dark:border-red-700/70 dark:hover:bg-red-900/60 dark:hover:shadow-[3px_3px_0_#070605]',
  },
  {
    rating: 2,
    keyHint: '2',
    label: 'Hard',
    subVi: 'Khó',
    className:
      'bg-[#FEF3C7] text-[#B45309] border-[#1E293B] hover:bg-[#FDE68A] hover:shadow-[3px_3px_0_#1E293B] dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700/70 dark:hover:bg-amber-900/60 dark:hover:shadow-[3px_3px_0_#070605]',
  },
  {
    rating: 3,
    keyHint: '3',
    label: 'Good',
    subVi: 'Tốt',
    className:
      'bg-[#D1FAE5] text-[#047857] border-[#1E293B] hover:bg-[#A7F3D0] hover:shadow-[3px_3px_0_#1E293B] dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700/70 dark:hover:bg-emerald-900/60 dark:hover:shadow-[3px_3px_0_#070605]',
  },
  {
    rating: 4,
    keyHint: '4',
    label: 'Easy',
    subVi: 'Dễ',
    className:
      'bg-[#E0F2FE] text-[#0369A1] border-[#1E293B] hover:bg-[#BAE6FD] hover:shadow-[3px_3px_0_#1E293B] dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-700/70 dark:hover:bg-sky-900/60 dark:hover:shadow-[3px_3px_0_#070605]',
  },
];

function ReviewSessionContent({
  deckId,
  focusParam,
}: {
  deckId?: string;
  focusParam?: string;
}) {
  const queryClient = useQueryClient();
  const { user, refreshUser } = useAuth();

  const isFocus = focusParam === '1' || focusParam === 'true' || Boolean(deckId);
  const srsBackHref = deckId ? `/srs?deckId=${encodeURIComponent(deckId)}` : '/srs';

  const decksQuery = useQuery({
    queryKey: ['srs', 'decks'],
    queryFn: () => srsApi.getDecks(),
    enabled: Boolean(deckId),
  });

  const activeDeck = deckId ? decksQuery.data?.find((d) => d.id === deckId) ?? null : null;

  const dueQuery = useQuery({
    queryKey: ['srs', 'due', 'session', deckId ?? 'all', focusParam ?? ''],
    queryFn: () =>
      deckId
        ? srsApi.getDue({ deckId, limit: 30, ignoreNewLimit: true })
        : srsApi.getDue({
            limit: 50,
            ignoreNewLimit: focusParam === '1' || focusParam === 'true' ? true : undefined,
          }),
    staleTime: 0,
  });

  const [queue, setQueue] = useState<SrsCardDto[]>([]);
  const [initialized, setInitialized] = useState(false);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [showFrontReading, setShowFrontReading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  // Session metrics
  const [reviewedCount, setReviewedCount] = useState(0);
  const [goodOrEasyCount, setGoodOrEasyCount] = useState(0);
  const [xpEarnedTotal, setXpEarnedTotal] = useState(0);
  const [latestStreak, setLatestStreak] = useState<number>(user?.currentStreak ?? 0);

  const cardShownAtRef = useRef<number>(Date.now());
  const idempotencyKeyRef = useRef<string>(generateUuid());
  const submittingRef = useRef<boolean>(false);

  useEffect(() => {
    if (dueQuery.data && !initialized) {
      setQueue(dueQuery.data.cards ?? []);
      setInitialized(true);
      cardShownAtRef.current = Date.now();
      idempotencyKeyRef.current = generateUuid();
    }
  }, [dueQuery.data, initialized]);

  const currentCard = queue[currentIdx] ?? null;
  const isFinished = initialized && (queue.length === 0 || currentIdx >= queue.length);
  const totalCount = queue.length;
  const progressScale = totalCount > 0 ? Math.min(1, Math.max(0, currentIdx / totalCount)) : 1;

  const { remNew, remLearning, remReview } = useMemo(() => {
    let n = 0;
    let l = 0;
    let r = 0;
    for (let i = currentIdx; i < queue.length; i++) {
      const state = queue[i].state;
      if (state === 0) n += 1;
      else if (state === 1 || state === 3) l += 1;
      else if (state === 2) r += 1;
    }
    return { remNew: n, remLearning: l, remReview: r };
  }, [queue, currentIdx]);

  const handleRate = useCallback(
    async (rating: SrsRating) => {
      if (!currentCard || !isFlipped || submittingRef.current) return;
      submittingRef.current = true;
      setSubmitting(true);
      setReviewError(null);

      const durationMs = Math.max(300, Math.min(120_000, Date.now() - cardShownAtRef.current));
      try {
        const res = await srsApi.reviewCard(
          currentCard.id,
          { rating, durationMs },
          idempotencyKeyRef.current,
        );

        setReviewedCount((c) => c + 1);
        if (rating >= 3) setGoodOrEasyCount((c) => c + 1);
        if (res.gamification?.xpEarned) {
          setXpEarnedTotal((xp) => xp + res.gamification!.xpEarned);
        }
        if (typeof res.gamification?.currentStreak === 'number') {
          setLatestStreak(res.gamification.currentStreak);
        }

        // Advance to next card
        setCurrentIdx((idx) => idx + 1);
        setIsFlipped(false);
        setShowFrontReading(false);
        cardShownAtRef.current = Date.now();
        idempotencyKeyRef.current = generateUuid();

        void queryClient.invalidateQueries({ queryKey: ['srs', 'stats'] });
        void queryClient.invalidateQueries({ queryKey: ['srs', 'decks'] });
        void queryClient.invalidateQueries({ queryKey: ['users', 'me'] });
        if (currentIdx + 1 >= queue.length) {
          void refreshUser();
        }
      } catch (err) {
        setReviewError(
          err instanceof ApiError
            ? err.message
            : 'Mất kết nối khi lưu kết quả ôn tập. Hãy bấm lại để thử gửi lại an toàn.',
        );
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [currentCard, isFlipped, currentIdx, queue.length, queryClient, refreshUser],
  );

  // Stable ref for 0ms-lag keyboard shortcuts without tearing down listeners on every flip/card
  const shortcutStateRef = useRef({
    isFinished,
    currentCard,
    isFlipped,
    submitting,
    handleRate,
  });
  shortcutStateRef.current = {
    isFinished,
    currentCard,
    isFlipped,
    submitting,
    handleRate,
  };

  // Keyboard shortcuts: Space to flip, 1-4 to rate (guarded against IME, key repeat & open dialogs)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.repeat || e.isComposing || e.keyCode === 229) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      if (typeof document !== 'undefined' && document.querySelector('dialog[open]')) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const state = shortcutStateRef.current;
      if (state.isFinished || !state.currentCard) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (!state.isFlipped) {
          setIsFlipped(true);
        }
        return;
      }

      if (state.isFlipped && !state.submitting && !submittingRef.current) {
        if (e.key === '1') {
          e.preventDefault();
          void state.handleRate(1);
        } else if (e.key === '2') {
          e.preventDefault();
          void state.handleRate(2);
        } else if (e.key === '3') {
          e.preventDefault();
          void state.handleRate(3);
        } else if (e.key === '4') {
          e.preventDefault();
          void state.handleRate(4);
        }
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function reloadSession() {
    setInitialized(false);
    setCurrentIdx(0);
    setIsFlipped(false);
    setShowFrontReading(false);
    setReviewedCount(0);
    setGoodOrEasyCount(0);
    setXpEarnedTotal(0);
    setReviewError(null);
    void dueQuery.refetch();
  }

  const currentSourceBadge = currentCard ? formatSourceTypeBadge(currentCard.sourceType) : null;
  const currentCardTags = currentCard?.tags ?? [];

  return (
    <div className="flex min-h-[100dvh] flex-col overflow-x-clip bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <style>{`
        @keyframes kfReviewCardEnter {
          from {
            opacity: 0;
            transform: translate3d(16px, 6px, 0) scale(0.985);
          }
          to {
            opacity: 1;
            transform: translate3d(0, 0, 0) scale(1);
          }
        }
        @keyframes kfReviewCardFlipSettle {
          0% {
            transform: perspective(1200px) rotateX(2.5deg) scale(0.992);
          }
          55% {
            transform: perspective(1200px) rotateX(-0.6deg) scale(1.004);
          }
          100% {
            transform: perspective(1200px) rotateX(0deg) scale(1);
          }
        }
        .kf-review-card-enter {
          animation: kfReviewCardEnter 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .kf-review-card-flipped {
          animation: kfReviewCardFlipSettle 260ms cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        @media (prefers-reduced-motion: reduce) {
          .kf-review-card-enter,
          .kf-review-card-flipped {
            animation: none !important;
          }
        }
      `}</style>
      {/* Distraction-free Top Progress Bar — Spec 05 Màn 3 */}
      <header className="border-b-[1.5px] border-[#1E293B] bg-[#FCF9F0] dark:border-[#36302A] dark:bg-[#141210]">
        <div className="mx-auto flex min-h-14 max-w-4xl items-center justify-between gap-2.5 px-3 py-2 sm:h-16 sm:gap-4 sm:px-6">
          <Link
            href={srsBackHref}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-2.5 py-1.5 text-xs font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B] hover:bg-[#FBF2D5] sm:min-h-0 sm:px-3 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[2px_2px_0_#070605] dark:hover:bg-[#2F2A24]"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
            <span className="sm:hidden">Thoát</span>
            <span className="hidden sm:inline">{deckId ? 'Thoát về bộ thẻ' : 'Thoát'}</span>
          </Link>

          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            <div className="h-3 min-w-0 flex-1 overflow-hidden rounded-full border-[1.5px] border-[#1E293B] bg-white sm:h-3.5 dark:border-[#5C5349] dark:bg-[#26221E]">
              <div
                className="h-full w-full origin-left bg-[#FACC15] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                style={{ transform: `scaleX(${progressScale})` }}
              />
            </div>
            <span className="shrink-0 text-xs font-extrabold tabular-nums text-[#1E293B] dark:text-[#F3EFE6]">
              {Math.min(currentIdx, totalCount)} / {totalCount}
            </span>
          </div>

          <div className="hidden items-center gap-1.5 text-[11px] font-extrabold sm:flex">
            <span className="rounded-md border border-[#1E293B] bg-[#E0F2FE] px-2 py-0.5 text-[#075985] dark:border-sky-700/60 dark:bg-sky-950/50 dark:text-sky-300">
              Mới: {remNew}
            </span>
            <span className="rounded-md border border-[#1E293B] bg-[#FEF3C7] px-2 py-0.5 text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300">
              Học: {remLearning}
            </span>
            <span className="rounded-md border border-[#1E293B] bg-[#D1FAE5] px-2 py-0.5 text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
              Ôn: {remReview}
            </span>
          </div>
        </div>

        {/* Active Deck Context Pill Bar */}
        {deckId && (
          <div className="border-t border-[#E7E0CC] bg-[#FBF2D5]/80 dark:border-[#36302A] dark:bg-[#2D2516]/85">
            <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-6">
              <div className="flex min-w-0 max-w-full items-center gap-2">
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#1E293B] bg-white px-3 py-0.5 text-xs font-extrabold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6]">
                  {activeDeck?.sourceType === 'exam_notes' || activeDeck?.sourceType === 'exam_wrong' ? (
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#92400E] dark:text-[#FBBF24]" />
                  ) : (
                    <Layers className="h-3.5 w-3.5 shrink-0 text-[#0369A1] dark:text-sky-400" />
                  )}
                  <span className="truncate">
                    Bộ thẻ: {activeDeck?.name ?? (decksQuery.isLoading ? 'Đang tải...' : 'Bộ thẻ đã chọn')}
                  </span>
                </span>
                {isFocus && (
                  <span className="hidden shrink-0 rounded-full border border-[#1E293B]/30 bg-[#FACC15] px-2 py-0.5 text-[10px] font-extrabold text-[#1E293B] sm:inline-flex dark:border-[#5C5349]">
                    Ôn tập trung
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Link
                  href="/srs"
                  className="text-[11px] font-extrabold text-[#57534E] underline decoration-[#1E293B]/40 underline-offset-2 hover:text-[#1E293B] dark:text-[#B5AEA4] dark:decoration-[#5C5349] dark:hover:text-[#F3EFE6]"
                >
                  Chọn bộ thẻ khác
                </Link>
                <Link
                  href="/srs/review"
                  className="text-[11px] font-extrabold text-[#57534E] underline decoration-[#1E293B]/40 underline-offset-2 hover:text-[#1E293B] dark:text-[#B5AEA4] dark:decoration-[#5C5349] dark:hover:text-[#F3EFE6]"
                >
                  Ôn tất cả đến hạn
                </Link>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Main Centered Stage */}
      <main className="mx-auto flex w-full max-w-3xl min-w-0 flex-1 flex-col items-center justify-center px-4 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-8">
        {dueQuery.isLoading && !initialized ? (
          <div className="kf-card kf-shadow h-72 w-full animate-pulse bg-white p-6 sm:h-80 sm:p-8 dark:bg-[#1D1A17]" />
        ) : dueQuery.error ? (
          <div className="kf-card kf-shadow w-full max-w-lg min-w-0 p-6 text-center sm:p-8">
            <p className="text-base font-extrabold text-[#DC2626] dark:text-red-300">
              Không thể tải hàng đợi thẻ FSRS.
            </p>
            <button
              type="button"
              onClick={reloadSession}
              className="kf-btn-ink mt-4 min-h-[44px] px-5 py-2.5 text-sm font-extrabold"
            >
              Thử lại
            </button>
          </div>
        ) : isFinished ? (
          /* Completion Celebration / Empty Deck Summary */
          <section className="kf-card kf-shadow kf-fade-rise w-full max-w-xl min-w-0 bg-[#FBF2D5] p-5 text-center sm:p-8 dark:bg-[#2D2516]">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FACC15] shadow-[3px_3px_0_#1E293B] sm:h-16 sm:w-16 dark:border-[#5C5349] dark:shadow-[3px_3px_0_#070605]">
              {reviewedCount > 0 ? (
                <Trophy className="h-7 w-7 text-[#1E293B] sm:h-8 sm:w-8" />
              ) : (
                <CheckCircle2 className="h-7 w-7 text-[#065F46] sm:h-8 sm:w-8" />
              )}
            </div>

            {deckId && activeDeck && (
              <div className="mt-4 inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#1E293B] bg-white px-3 py-1 text-xs font-extrabold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6]">
                <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#92400E] dark:text-[#FBBF24]" />
                <span className="truncate">{activeDeck.name}</span>
              </div>
            )}

            <h1 className="mt-4 break-words text-xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl dark:text-[#F3EFE6]">
              {reviewedCount > 0
                ? deckId
                  ? 'Xuất sắc! Đã ôn xong bộ thẻ này'
                  : 'Xuất sắc! Hoàn thành phiên ôn FSRS-5'
                : deckId
                  ? 'Bộ thẻ này không còn thẻ đến hạn!'
                  : 'Không còn thẻ đến hạn lúc này!'}
            </h1>
            <p className="mt-2 break-words text-sm text-[#57534E] dark:text-[#B5AEA4]">
              {reviewedCount > 0
                ? 'Mỗi lượt ôn đúng thời điểm giúp thuật toán FSRS-5 kéo dài độ ổn định trí nhớ của bạn.'
                : deckId
                  ? `Bạn đã hoàn tất toàn bộ thẻ đến hạn trong ${activeDeck ? `"${activeDeck.name}"` : 'bộ thẻ này'}. Hãy quay lại xem danh sách thẻ hoặc chuyển sang ôn các bộ thẻ khác.`
                  : 'Bạn đã xử lý xong toàn bộ thẻ đến hạn hôm nay. Hãy học thêm bài mới hoặc tra từ điển.'}
            </p>

            {reviewedCount > 0 && (
              <div className="mt-6 grid grid-cols-3 gap-2 sm:gap-3">
                <div className="min-w-0 rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-2.5 sm:p-4 dark:border-[#5C5349] dark:bg-[#26221E]">
                  <div className="text-[11px] font-bold text-[#57534E] sm:text-xs dark:text-[#B5AEA4]">Đã ôn</div>
                  <div className="mt-1 text-xl font-extrabold text-[#1E293B] sm:text-2xl dark:text-[#F3EFE6]">
                    {reviewedCount}
                  </div>
                  <div className="text-[10px] font-semibold text-[#059669] sm:text-[11px] dark:text-emerald-300">
                    {Math.round((goodOrEasyCount / Math.max(1, reviewedCount)) * 100)}% nhớ tốt
                  </div>
                </div>
                <div className="min-w-0 rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-2.5 sm:p-4 dark:border-[#5C5349] dark:bg-[#26221E]">
                  <div className="text-[11px] font-bold text-[#57534E] sm:text-xs dark:text-[#B5AEA4]">XP nhận</div>
                  <div className="mt-1 flex items-center justify-center gap-0.5 text-xl font-extrabold text-[#92400E] sm:gap-1 sm:text-2xl dark:text-[#FACC15]">
                    <Sparkles className="h-4 w-4 shrink-0 text-[#F59E0B] sm:h-5 sm:w-5 dark:text-[#FACC15]" />
                    <span>+{xpEarnedTotal}</span>
                  </div>
                </div>
                <div className="min-w-0 rounded-2xl border-[1.5px] border-[#1E293B] bg-white p-2.5 sm:p-4 dark:border-[#5C5349] dark:bg-[#26221E]">
                  <div className="text-[11px] font-bold text-[#57534E] sm:text-xs dark:text-[#B5AEA4]">Streak</div>
                  <div className="mt-1 flex items-center justify-center gap-0.5 text-xl font-extrabold text-[#DC2626] sm:gap-1 sm:text-2xl dark:text-orange-400">
                    <Flame className="h-4 w-4 shrink-0 fill-[#F97316] sm:h-5 sm:w-5" />
                    <span>{latestStreak}</span>
                  </div>
                </div>
              </div>
            )}

            <div className="mt-6 flex flex-col items-stretch justify-center gap-2.5 sm:mt-7 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
              {deckId ? (
                <>
                  <Link
                    href={srsBackHref}
                    className="kf-btn-ink inline-flex min-h-[44px] items-center justify-center px-5 py-2.5 text-sm font-extrabold"
                  >
                    Về bộ thẻ này
                  </Link>
                  <Link
                    href="/srs"
                    className="kf-btn-outline inline-flex min-h-[44px] items-center justify-center px-4 py-2.5 text-sm font-bold"
                  >
                    Chọn bộ thẻ khác
                  </Link>
                  <button
                    type="button"
                    onClick={reloadSession}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#1E293B]/30 bg-white px-4 py-2.5 text-xs font-bold text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
                  >
                    <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                    Kiểm tra thẻ đến hạn mới
                  </button>
                </>
              ) : (
                <>
                  <Link
                    href="/srs"
                    className="kf-btn-ink inline-flex min-h-[44px] items-center justify-center px-5 py-2.5 text-sm font-extrabold"
                  >
                    Về Kho Bộ thẻ
                  </Link>
                  <Link
                    href="/dashboard"
                    className="kf-btn-outline inline-flex min-h-[44px] items-center justify-center px-4 py-2.5 text-sm font-bold"
                  >
                    Về Dashboard
                  </Link>
                  <button
                    type="button"
                    onClick={reloadSession}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#1E293B]/30 bg-white px-4 py-2.5 text-xs font-bold text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
                  >
                    <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                    Kiểm tra thẻ đến hạn mới
                  </button>
                </>
              )}
            </div>
          </section>
        ) : currentCard ? (
          <div className="w-full min-w-0 space-y-5 sm:space-y-6">
            {reviewError && (
              <div className="rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-4 py-3 text-sm font-bold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
                {reviewError}
              </div>
            )}

            {/* Flashcard Surface */}
            <div key={`${currentCard.id}-${currentIdx}`} className="kf-review-card-enter">
              <article
                onClick={() => {
                  if (!isFlipped) setIsFlipped(true);
                }}
                className={`kf-card kf-shadow min-h-[260px] w-full min-w-0 p-4 transition-[transform,background-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] sm:min-h-[340px] sm:p-9 ${
                  isFlipped
                    ? 'kf-review-card-flipped'
                    : 'cursor-pointer hover:-translate-y-0.5 hover:bg-[#FFFEFA] active:translate-y-0 dark:hover:bg-[#231F1B]'
                }`}
              >
              {/* Card Top Metadata Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  {currentSourceBadge && (
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${currentSourceBadge.style}`}
                    >
                      {currentSourceBadge.label}
                    </span>
                  )}
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${
                      formatSrsStateLabel(currentCard.state).style
                    }`}
                  >
                    {formatSrsStateLabel(currentCard.state).label}
                  </span>
                  {currentCard.isLeech && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2.5 py-0.5 text-[11px] font-extrabold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      Leech · {currentCard.lapses} lần quên
                    </span>
                  )}
                </div>

                {!isFlipped && currentCard.reading && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowFrontReading((v) => !v);
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#1E293B]/30 bg-[#FCF9F0] px-2.5 py-1 text-xs font-bold text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B] sm:min-h-0 dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:border-[#FACC15] dark:hover:text-[#F3EFE6]"
                  >
                    {showFrontReading ? (
                      <>
                        <EyeOff className="h-3.5 w-3.5 shrink-0" />
                        Ẩn cách đọc
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5 shrink-0" />
                        Gợi ý cách đọc
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* Front Japanese Word */}
              <div className="py-6 text-center sm:py-10">
                <div className="break-words text-3xl font-extrabold tracking-tight text-[#1E293B] sm:text-5xl dark:text-[#F3EFE6]">
                  {currentCard.frontText}
                </div>

                {(isFlipped || showFrontReading) && currentCard.reading && (
                  <div className="mt-2.5 break-words text-base font-bold text-[#92400E] sm:mt-3 sm:text-lg dark:text-[#FBBF24]">
                    ({currentCard.reading})
                  </div>
                )}

                {!isFlipped && (
                  <p className="mt-6 text-xs font-semibold text-[#A8A29E] sm:mt-8 dark:text-[#8E867B]">
                    <span className="sm:hidden">Chạm vào thẻ để lật đáp án</span>
                    <span className="hidden sm:inline">
                      Nhấn phím{' '}
                      <kbd className="rounded border border-[#1E293B]/40 bg-[#FCF9F0] px-1.5 py-0.5 font-mono text-[#1E293B] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6]">
                        Space
                      </kbd>{' '}
                      hoặc bấm vào thẻ để lật đáp án
                    </span>
                  </p>
                )}
              </div>

              {/* Back Answer Area */}
              {isFlipped && (
                <div className="kf-fade-rise border-t-[1.5px] border-dashed border-[#1E293B]/30 pt-5 sm:pt-6 dark:border-[#5C5349]">
                  <div className="text-center">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
                      Nghĩa tiếng Việt
                    </div>
                    <div className="mt-1.5 break-words text-xl font-extrabold text-[#1E293B] sm:text-2xl dark:text-[#F3EFE6]">
                      {currentCard.meaningVi}
                    </div>
                  </div>

                  {currentCard.contextSentence && (
                    <div className="mt-4 break-words rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] px-3.5 py-3 text-center text-sm font-medium text-[#1E293B] sm:mt-5 sm:px-4 dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#F3EFE6]">
                      <div className="mb-1 text-[11px] font-extrabold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
                        Ngữ cảnh / Ví dụ
                      </div>
                      {currentCard.contextSentence}
                    </div>
                  )}

                  {currentCardTags.length > 0 && (
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                      {currentCardTags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 rounded-full border border-[#1E293B]/25 bg-[#FCF9F0] px-2.5 py-0.5 text-[11px] font-bold text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]"
                        >
                          <Tag className="h-3 w-3 shrink-0 text-[#92400E] dark:text-[#FBBF24]" />
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}

                  {currentCard.isLeech && (
                    <div className="mt-5 flex min-w-0 items-start gap-2.5 rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-3.5 py-3 text-xs font-bold text-[#991B1B] sm:px-4 dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div className="min-w-0 break-words">
                        Thẻ hay quên (Leech — đã quên {currentCard.lapses} lần): Hãy đọc to câu ví
                        dụ, liên tưởng âm Hán Việt hoặc tạm dừng thẻ nếu chưa cần thiết.
                      </div>
                    </div>
                  )}
                </div>
              )}
              </article>
            </div>

            {/* Bottom Controls: Flip CTA or 4 FSRS Rating Buttons */}
            {!isFlipped ? (
              <div className="flex justify-center pb-[env(safe-area-inset-bottom)]">
                <button
                  type="button"
                  onClick={() => setIsFlipped(true)}
                  className="kf-btn-ink min-h-[52px] w-full max-w-sm py-3.5 text-sm font-extrabold shadow-[3px_3px_0_#FACC15]"
                >
                  <span className="sm:hidden">Hiện đáp án</span>
                  <span className="hidden sm:inline">Hiện đáp án (Space)</span>
                </button>
              </div>
            ) : (
              <div className="kf-fade-rise pb-[env(safe-area-inset-bottom)]">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
                  {RATING_BUTTONS.map((btn) => {
                    const preview = extractPreviewLabel(currentCard.intervalPreviews, btn.rating);
                    return (
                      <button
                        key={btn.rating}
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleRate(btn.rating)}
                        className={`flex min-h-[52px] flex-col items-center justify-center rounded-2xl border-[1.5px] px-3 py-3 transition-[transform,background-color,box-shadow,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 active:translate-y-0.5 disabled:opacity-60 sm:py-3.5 ${btn.className}`}
                      >
                        <div className="flex items-center gap-1.5 text-sm font-extrabold">
                          <kbd className="hidden rounded border border-current/40 bg-white/70 px-1.5 py-0.2 font-mono text-[11px] sm:inline dark:bg-black/30">
                            {btn.keyHint}
                          </kbd>
                          <span>{btn.label}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] font-bold opacity-85">{btn.subVi}</div>
                        <div className="mt-1.5 rounded-full bg-white/80 px-2.5 py-0.5 text-[11px] font-extrabold text-[#1E293B] dark:bg-[#141210]/70 dark:text-[#F3EFE6]">
                          {preview}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 hidden items-center justify-center gap-2 text-xs font-semibold text-[#57534E] sm:flex dark:text-[#B5AEA4]">
                  <Keyboard className="h-3.5 w-3.5" />
                  Phím tắt:{' '}
                  <kbd className="rounded border border-[#1E293B]/30 bg-white px-1.5 dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6]">Space</kbd> lật
                  thẻ ·{' '}
                  <kbd className="rounded border border-[#1E293B]/30 bg-white px-1.5 dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6]">1</kbd>–
                  <kbd className="rounded border border-[#1E293B]/30 bg-white px-1.5 dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6]">4</kbd> chấm
                  điểm FSRS-5
                </div>
              </div>
            )}
          </div>
        ) : null}
      </main>
    </div>
  );
}

function ReviewSessionBoundary() {
  const searchParams = useSearchParams();
  const deckId = searchParams.get('deckId') || undefined;
  const focusParam = searchParams.get('focus') || undefined;

  return (
    <ReviewSessionContent
      key={`${deckId ?? 'all'}:${focusParam ?? ''}`}
      deckId={deckId}
      focusParam={focusParam}
    />
  );
}

export default function SrsReviewPage() {
  return (
    <RequireAuth>
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-[#FCF9F0] text-sm font-bold text-[#57534E] dark:bg-[#141210] dark:text-[#B5AEA4]">
            Đang chuẩn bị phiên ôn tập FSRS-5...
          </div>
        }
      >
        <ReviewSessionBoundary />
      </Suspense>
    </RequireAuth>
  );
}
