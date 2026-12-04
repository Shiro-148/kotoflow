'use client';

import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Brain,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AppNavbar } from '@/components/app-navbar';
import { RequireAuth } from '@/components/auth-provider';
import { formatRelativeDue, formatSrsStateLabel } from '@/components/ui-helpers';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { ApiError, srsApi } from '@/lib/api';
import type { SrsCardDto } from '@/lib/types';

type FilterTab = 'all' | 'due' | 'leech' | 'suspended';

function SrsDashboardContent() {
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const { isComposing, imeProps, isEventComposing } = useImeGuard();

  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [searchText, setSearchText] = useState('');
  const [selectedDeckId, setSelectedDeckId] = useState<string>('');
  const [notice, setNotice] = useState<string | null>(null);

  // Create card modal form state
  const [frontText, setFrontText] = useState('');
  const [reading, setReading] = useState('');
  const [meaningVi, setMeaningVi] = useState('');
  const [contextSentence, setContextSentence] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const decksQuery = useQuery({
    queryKey: ['srs', 'decks'],
    queryFn: () => srsApi.getDecks(),
  });

  const statsQuery = useQuery({
    queryKey: ['srs', 'stats'],
    queryFn: () => srsApi.getStats(),
  });

  const cardsQuery = useQuery({
    queryKey: ['srs', 'cards', selectedDeckId, filterTab, searchText],
    queryFn: () =>
      srsApi.getCards({
        deckId: selectedDeckId || undefined,
        dueOnly: filterTab === 'due' ? true : undefined,
        leech: filterTab === 'leech' ? true : undefined,
        suspended: filterTab === 'suspended' ? true : undefined,
        q: searchText.trim() || undefined,
        limit: 100,
      }),
  });

  const toggleSuspendMutation = useMutation({
    mutationFn: (card: SrsCardDto) =>
      srsApi.updateCard(card.id, { isSuspended: !card.isSuspended }),
    onSuccess: (updated) => {
      setNotice(
        updated.isSuspended
          ? `Đã tạm dừng thẻ "${updated.frontText}".`
          : `Đã kích hoạt lại thẻ "${updated.frontText}".`,
      );
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setNotice(err instanceof ApiError ? err.message : 'Không thể cập nhật trạng thái thẻ.');
    },
  });

  const deleteCardMutation = useMutation({
    mutationFn: (id: string) => srsApi.deleteCard(id),
    onSuccess: () => {
      setNotice('Đã xóa thẻ khỏi bộ SRS.');
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
  });

  const createCardMutation = useMutation({
    mutationFn: () =>
      srsApi.createCard({
        deckId: selectedDeckId || undefined,
        sourceType: 'custom',
        frontText: frontText.trim(),
        reading: reading.trim() || undefined,
        meaningVi: meaningVi.trim(),
        contextSentence: contextSentence.trim() || undefined,
      }),
    onSuccess: (created) => {
      setFrontText('');
      setReading('');
      setMeaningVi('');
      setContextSentence('');
      setFormError(null);
      dialogRef.current?.close();
      setNotice(`Đã tạo thẻ mới "${created.frontText}" thành công!`);
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setFormError(err instanceof ApiError ? err.message : 'Không thể tạo thẻ mới.');
    },
  });

  function openCreateModal() {
    setFormError(null);
    dialogRef.current?.showModal();
  }

  function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isComposing) return;
    if (!frontText.trim() || !meaningVi.trim()) {
      setFormError('Vui lòng nhập mặt trước (tiếng Nhật) và nghĩa tiếng Việt.');
      return;
    }
    createCardMutation.mutate();
  }

  function handleModalImeKeyDown(e: React.KeyboardEvent<HTMLElement>) {
    if (e.key === 'Enter' && isEventComposing(e)) {
      e.preventDefault();
    }
  }

  const stats = statsQuery.data;
  const stateBreakdown = stats?.byState ?? stats?.stateCounts ?? {
    new: 0,
    learning: 0,
    review: 0,
    relearning: 0,
  };
  const dueNow = stats?.dueNow ?? stats?.dueCount ?? 0;
  const reviewedToday = stats?.reviewedToday ?? stats?.todayReviews ?? 0;
  const rawRetention = stats?.trueRetentionRate;
  const retentionLabel = typeof rawRetention === 'number' ? `${Math.round(rawRetention)}%` : '—';

  const forecast = stats?.forecast7Days ?? stats?.forecast ?? [];
  const maxForecast = Math.max(
    1,
    ...forecast.map((d) => d.dueCount ?? d.count ?? 0),
  );

  const displayedCards = useMemo(() => {
    const raw = cardsQuery.data?.cards ?? [];
    const nowMs = Date.now();
    return raw.filter((card) => {
      if (filterTab === 'due') {
        return !card.isSuspended && (card.state === 0 || new Date(card.due).getTime() <= nowMs);
      }
      if (filterTab === 'leech') {
        return card.isLeech;
      }
      if (filterTab === 'suspended') {
        return card.isSuspended;
      }
      return true;
    });
  }, [cardsQuery.data, filterTab]);

  const decks = decksQuery.data ?? stats?.decks ?? [];

  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B]">
      <AppNavbar dueCountOverride={dueNow} />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {/* Hero Header */}
        <section className="kf-card kf-shadow mb-7 bg-[#FBF2D5] p-6 sm:p-7">
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E293B] bg-[#FACC15] px-3 py-0.5 text-xs font-extrabold">
                <Brain className="h-3.5 w-3.5" />
                Hệ thống lặp lại ngắt quãng FSRS-5
              </span>
              <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl">
                Quản lý Bộ thẻ & Thống kê Ghi nhớ
              </h1>
              <p className="mt-1 text-sm text-[#57534E]">
                Tối ưu 90% xác suất truy hồi ký ức (DSR), tự động phát hiện thẻ khó Leech (≥ 8 lần quên).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={openCreateModal}
                className="kf-btn-outline inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-extrabold"
              >
                <Plus className="h-4 w-4" />
                Tạo thẻ mới
              </button>
              <Link
                href={selectedDeckId ? `/srs/review?deckId=${encodeURIComponent(selectedDeckId)}` : '/srs/review'}
                className="kf-btn-ink inline-flex items-center gap-2 px-5 py-2.5 text-sm font-extrabold shadow-[3px_3px_0_#FACC15]"
              >
                Bắt đầu ôn ({dueNow})
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>

          {decks.length > 0 && (
            <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[#E7E0CC] pt-4">
              <span className="text-xs font-extrabold text-[#57534E]">Bộ thẻ (Deck):</span>
              <button
                type="button"
                onClick={() => setSelectedDeckId('')}
                className={`rounded-lg border-[1.25px] border-[#1E293B] px-3 py-1 text-xs font-extrabold ${
                  selectedDeckId === '' ? 'bg-[#1E293B] text-white' : 'bg-white text-[#1E293B]'
                }`}
              >
                Tất cả bộ thẻ
              </button>
              {decks.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setSelectedDeckId(d.id)}
                  className={`rounded-lg border-[1.25px] border-[#1E293B] px-3 py-1 text-xs font-extrabold ${
                    selectedDeckId === d.id
                      ? 'bg-[#1E293B] text-white'
                      : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7]'
                  }`}
                >
                  {d.name} · R={Math.round((d.requestRetention ?? 0.9) * 100)}%
                </button>
              ))}
            </div>
          )}
        </section>

        {notice && (
          <div className="mb-5 flex items-center justify-between rounded-xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] px-4 py-2.5 text-sm font-bold text-[#065F46]">
            <span className="flex items-center gap-2">
              <Sparkles className="h-4 w-4" />
              {notice}
            </span>
            <button type="button" onClick={() => setNotice(null)} className="text-xs underline">
              Đóng
            </button>
          </div>
        )}

        {/* Stats KPI Row */}
        <section className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="kf-card kf-shadow p-5">
            <div className="text-xs font-bold text-[#57534E]">Cần ôn ngay</div>
            <div className="mt-1 text-3xl font-extrabold text-[#DC2626]">{dueNow}</div>
            <div className="mt-1 text-xs font-semibold text-[#57534E]">
              Đã ôn hôm nay: {reviewedToday} lượt
            </div>
          </div>
          <div className="kf-card kf-shadow p-5">
            <div className="text-xs font-bold text-[#57534E]">True Retention Rate</div>
            <div className="mt-1 text-3xl font-extrabold text-[#059669]">{retentionLabel}</div>
            <div className="mt-1 text-xs font-semibold text-[#57534E]">Mục tiêu FSRS-5: 90%</div>
          </div>
          <div className="kf-card kf-shadow p-5">
            <div className="text-xs font-bold text-[#57534E]">Tổng số thẻ</div>
            <div className="mt-1 text-3xl font-extrabold text-[#1E293B]">
              {stats?.totalCards ?? 0}
            </div>
            <div className="mt-1 text-xs font-semibold text-[#57534E]">
              Tạm dừng: {stats?.suspendedCount ?? 0} thẻ
            </div>
          </div>
          <div className="kf-card kf-shadow bg-[#FEE2E2]/45 p-5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#991B1B]">
              <AlertTriangle className="h-3.5 w-3.5" />
              Thẻ hay quên (Leech)
            </div>
            <div className="mt-1 text-3xl font-extrabold text-[#DC2626]">
              {stats?.leechCount ?? 0}
            </div>
            <div className="mt-1 text-xs font-semibold text-[#991B1B]">
              ≥ 8 lần quên — cần ôn kỹ
            </div>
          </div>
        </section>

        {/* State Breakdown & 7-Day Forecast Chart */}
        <div className="mb-7 grid gap-6 lg:grid-cols-[1fr_1.35fr]">
          {/* State Breakdown */}
          <section className="kf-card kf-shadow p-6">
            <h2 className="text-base font-extrabold text-[#1E293B]">
              Phân bổ trạng thái FSRS-5
            </h2>
            <div className="mt-4 space-y-3">
              {[
                { label: 'New (Thẻ mới)', value: stateBreakdown.new, color: 'bg-[#38BDF8]' },
                { label: 'Learning (Đang học)', value: stateBreakdown.learning, color: 'bg-[#FACC15]' },
                { label: 'Review (Ôn tập định kỳ)', value: stateBreakdown.review, color: 'bg-[#059669]' },
                { label: 'Relearning (Học lại)', value: stateBreakdown.relearning, color: 'bg-[#FB7185]' },
                { label: 'Leech (Hay quên)', value: stats?.leechCount ?? 0, color: 'bg-[#DC2626]' },
              ].map((row) => {
                const total = Math.max(1, stats?.totalCards ?? 1);
                const pct = Math.min(100, Math.round((row.value / total) * 100));
                return (
                  <div key={row.label}>
                    <div className="mb-1 flex justify-between text-xs font-bold">
                      <span className="text-[#1E293B]">{row.label}</span>
                      <span className="text-[#57534E]">{row.value} thẻ</span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full border border-[#1E293B] bg-[#FCF9F0]">
                      <div
                        className={`h-full ${row.color}`}
                        style={{ width: `${row.value > 0 ? Math.max(6, pct) : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 7-Day Forecast Bar Chart */}
          <section className="kf-card kf-shadow p-6">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B]">
                <BarChart3 className="h-4.5 w-4.5 text-[#0369A1]" />
                Dự báo khối lượng ôn tập 7 ngày tới
              </h2>
              <span className="text-xs font-bold text-[#57534E]">Fuzzing ±5%</span>
            </div>

            {forecast.length === 0 ? (
              <div className="mt-8 text-center text-sm text-[#57534E]">
                Chưa có lịch dự báo 7 ngày tới. Hãy ôn vài thẻ để kích hoạt lịch FSRS-5!
              </div>
            ) : (
              <div className="mt-6 flex h-44 items-end justify-between gap-2.5 pt-4">
                {forecast.slice(0, 7).map((day, idx) => {
                  const val = day.dueCount ?? day.count ?? 0;
                  const heightPct = Math.round((val / maxForecast) * 100);
                  const shortLabel =
                    day.label ||
                    (idx === 0
                      ? 'Hôm nay'
                      : day.date
                        ? day.date.slice(5)
                        : `N+${idx}`);
                  return (
                    <div key={day.date || idx} className="flex flex-1 flex-col items-center gap-1.5">
                      <span className="text-xs font-extrabold text-[#1E293B]">{val}</span>
                      <div className="flex h-32 w-full items-end rounded-t-lg border border-dashed border-[#E7E0CC] bg-[#FCF9F0] p-1">
                        <div
                          className={`w-full rounded-md border-[1.5px] border-[#1E293B] transition-all ${
                            idx === 0 ? 'bg-[#FACC15]' : 'bg-[#38BDF8]'
                          }`}
                          style={{ height: `${val > 0 ? Math.max(12, heightPct) : 4}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-bold text-[#57534E]">{shortLabel}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Card Management Table */}
        <section className="kf-card kf-shadow overflow-hidden">
          <div className="flex flex-col justify-between gap-3 border-b-[1.5px] border-[#1E293B] bg-[#FEF9E7] p-5 md:flex-row md:items-center">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ['all', 'Tất cả'],
                  ['due', 'Đến hạn'],
                  ['leech', 'Leech'],
                  ['suspended', 'Tạm dừng'],
                ] as [FilterTab, string][]
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setFilterTab(tabId)}
                  className={`rounded-xl border-[1.5px] border-[#1E293B] px-3.5 py-1.5 text-xs font-extrabold transition ${
                    filterTab === tabId
                      ? 'bg-[#1E293B] text-white'
                      : 'bg-white text-[#1E293B] hover:bg-[#FBF2D5]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]" />
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                {...imeProps}
                placeholder="Lọc theo mặt chữ / nghĩa..."
                className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white py-2 pl-9 pr-3 text-xs font-semibold text-[#1E293B] outline-none focus:ring-2 focus:ring-[#FACC15]"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#EFE8D5] bg-[#FCF9F0] text-xs font-extrabold uppercase tracking-wider text-[#57534E]">
                <tr>
                  <th className="px-5 py-3">Thẻ tiếng Nhật</th>
                  <th className="px-4 py-3">Nghĩa tiếng Việt</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3">Lịch ôn kế tiếp</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8D5]">
                {cardsQuery.isLoading ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-sm text-[#57534E]">
                      Đang tải danh sách thẻ FSRS...
                    </td>
                  </tr>
                ) : displayedCards.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-sm text-[#57534E]">
                      Không có thẻ nào khớp bộ lọc hiện tại.
                    </td>
                  </tr>
                ) : (
                  displayedCards.map((card) => {
                    const st = formatSrsStateLabel(card.state);
                    return (
                      <tr
                        key={card.id}
                        className={`hover:bg-[#FCF9F0]/70 ${card.isSuspended ? 'opacity-60' : ''}`}
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="text-base font-extrabold text-[#1E293B]">
                              {card.frontText}
                            </span>
                            {card.isLeech && (
                              <span className="rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-extrabold text-[#991B1B]">
                                Leech ({card.lapses})
                              </span>
                            )}
                          </div>
                          {card.reading && (
                            <div className="text-xs font-semibold text-[#92400E]">
                              {card.reading}
                            </div>
                          )}
                        </td>
                        <td className="max-w-xs px-4 py-3.5">
                          <div className="font-semibold text-[#1E293B]">{card.meaningVi}</div>
                          {card.contextSentence && (
                            <div className="mt-0.5 truncate text-xs text-[#57534E]">
                              {card.contextSentence}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${st.style}`}
                          >
                            {st.label}
                          </span>
                          <div className="mt-1 text-[11px] font-semibold text-[#57534E]">
                            S={card.stability.toFixed(1)} · Reps={card.reps}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-xs font-bold text-[#1E293B]">
                          {card.isSuspended ? 'Đã tạm dừng' : formatRelativeDue(card.due)}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => toggleSuspendMutation.mutate(card)}
                              disabled={toggleSuspendMutation.isPending}
                              title={card.isSuspended ? 'Kích hoạt lại thẻ' : 'Tạm dừng thẻ'}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#1E293B] bg-white px-2.5 py-1 text-xs font-bold text-[#1E293B] hover:bg-[#FBF2D5]"
                            >
                              {card.isSuspended ? (
                                <>
                                  <PlayCircle className="h-3.5 w-3.5 text-[#059669]" />
                                  Mở lại
                                </>
                              ) : (
                                <>
                                  <PauseCircle className="h-3.5 w-3.5 text-[#B45309]" />
                                  Tạm dừng
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteCardMutation.mutate(card.id)}
                              disabled={deleteCardMutation.isPending}
                              title="Xóa thẻ"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#DC2626]/40 bg-white text-[#DC2626] hover:bg-[#FEE2E2]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* Native <dialog closedby="any"> Modal — Tạo thẻ mới */}
      <dialog
        ref={dialogRef}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="m-auto w-full max-w-lg rounded-2xl border-2 border-[#1E293B] bg-[#FCF9F0] p-0 text-[#1E293B] shadow-[6px_6px_0_#1E293B] backdrop:bg-[#1E293B]/45"
      >
        <div className="flex items-center justify-between border-b-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-6 py-4">
          <h2 className="text-lg font-extrabold text-[#1E293B]">Tạo thẻ Flashcard FSRS mới</h2>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="rounded-lg border border-[#1E293B] bg-white p-1 text-[#1E293B] hover:bg-[#FEE2E2]"
            aria-label="Đóng hộp thoại"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleCreateSubmit} className="space-y-4 p-6">
          {formError && (
            <div className="rounded-xl border border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B]">
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="cardFront" className="mb-1 block text-xs font-extrabold text-[#1E293B]">
              Mặt trước (Tiếng Nhật / Kanji) *
            </label>
            <input
              id="cardFront"
              type="text"
              required
              value={frontText}
              onChange={(e) => setFrontText(e.target.value)}
              onKeyDown={handleModalImeKeyDown}
              {...imeProps}
              placeholder="VD: 図書館"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-sm font-bold outline-none focus:ring-2 focus:ring-[#FACC15]"
            />
          </div>

          <div>
            <label htmlFor="cardReading" className="mb-1 block text-xs font-extrabold text-[#1E293B]">
              Cách đọc (Hiragana / Furigana)
            </label>
            <input
              id="cardReading"
              type="text"
              value={reading}
              onChange={(e) => setReading(e.target.value)}
              onKeyDown={handleModalImeKeyDown}
              {...imeProps}
              placeholder="VD: としょかん"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-sm font-medium outline-none focus:ring-2 focus:ring-[#FACC15]"
            />
          </div>

          <div>
            <label htmlFor="cardMeaning" className="mb-1 block text-xs font-extrabold text-[#1E293B]">
              Nghĩa tiếng Việt *
            </label>
            <input
              id="cardMeaning"
              type="text"
              required
              value={meaningVi}
              onChange={(e) => setMeaningVi(e.target.value)}
              placeholder="VD: Thư viện"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-sm font-medium outline-none focus:ring-2 focus:ring-[#FACC15]"
            />
          </div>

          <div>
            <label htmlFor="cardContext" className="mb-1 block text-xs font-extrabold text-[#1E293B]">
              Câu ví dụ ngữ cảnh (Tùy chọn)
            </label>
            <textarea
              id="cardContext"
              rows={2}
              value={contextSentence}
              onChange={(e) => setContextSentence(e.target.value)}
              onKeyDown={handleModalImeKeyDown}
              {...imeProps}
              placeholder="VD: 毎日図書館で勉強します。(Mỗi ngày tôi học ở thư viện.)"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-sm font-medium outline-none focus:ring-2 focus:ring-[#FACC15]"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="kf-btn-outline px-4 py-2 text-xs font-bold"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={createCardMutation.isPending}
              className="kf-btn-ink px-5 py-2 text-xs font-extrabold disabled:opacity-60"
            >
              {createCardMutation.isPending ? 'Đang lưu...' : 'Lưu vào bộ thẻ FSRS'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

export default function SrsPage() {
  return (
    <RequireAuth>
      <SrsDashboardContent />
    </RequireAuth>
  );
}
