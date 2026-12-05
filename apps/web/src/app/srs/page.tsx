'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  Brain,
  ChevronDown,
  ChevronUp,
  Layers,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { AppNavbar } from '@/components/app-navbar';
import { RequireAuth } from '@/components/auth-provider';
import { formatRelativeDue, formatSrsStateLabel } from '@/components/ui-helpers';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { ApiError, srsApi } from '@/lib/api';
import type { SrsCardDto, SrsDeckDto } from '@/lib/types';

type FilterTab = 'all' | 'due' | 'leech' | 'suspended';
type SourceFilter = 'all' | 'exam_note' | 'exam' | 'reading' | 'custom';

const SOURCE_FILTER_OPTIONS: [SourceFilter, string][] = [
  ['all', 'Tất cả'],
  ['exam_note', 'Sổ từ đề thi'],
  ['exam', 'Câu sai đề thi'],
  ['reading', 'Bài đọc'],
  ['custom', 'Tự tạo'],
];

function formatSourceTypeBadge(sourceType?: string | null): { label: string; style: string } {
  switch (sourceType) {
    case 'exam_note':
      return {
        label: 'Sổ từ đề thi',
        style: 'bg-[#FEF3C7] text-[#92400E] border-[#1E293B]',
      };
    case 'exam':
    case 'exam_wrong':
      return {
        label: 'Câu sai đề thi',
        style: 'bg-[#FFE4E6] text-[#9F1239] border-[#1E293B]',
      };
    case 'reading':
      return {
        label: 'Bài đọc',
        style: 'bg-[#E0F2FE] text-[#075985] border-[#1E293B]',
      };
    case 'custom':
      return {
        label: 'Tự tạo',
        style: 'bg-[#F3E8FF] text-[#6B21A8] border-[#1E293B]',
      };
    case 'lesson':
    case 'vocab':
      return {
        label: 'Bài học',
        style: 'bg-[#D1FAE5] text-[#065F46] border-[#1E293B]',
      };
    case 'kanji':
      return {
        label: 'Kanji',
        style: 'bg-[#FBF2D5] text-[#92400E] border-[#1E293B]',
      };
    case 'dictionary':
    case 'dict':
      return {
        label: 'Từ điển',
        style: 'bg-[#E0F2FE] text-[#075985] border-[#1E293B]',
      };
    default:
      return {
        label: sourceType || 'Khác',
        style: 'bg-[#FBF2D5] text-[#57534E] border-[#1E293B]',
      };
  }
}

function parseTagsInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(/[,、\n]/)) {
    const cleaned = part.trim().replace(/^#+/, '').slice(0, 60);
    if (!cleaned) continue;
    if (!seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
      if (result.length >= 20) break;
    }
  }
  return result;
}

function handleDialogBackdropClick(e: React.MouseEvent<HTMLDialogElement>) {
  if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
    return;
  }
  if (e.target === e.currentTarget) {
    e.currentTarget.close();
  }
}

function SrsDashboardContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlDeckId = searchParams.get('deckId') || '';

  const queryClient = useQueryClient();
  const createDialogRef = useRef<HTMLDialogElement | null>(null);
  const editDialogRef = useRef<HTMLDialogElement | null>(null);
  const { isComposing, imeProps, isEventComposing } = useImeGuard();

  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [searchText, setSearchText] = useState('');
  const [selectedDeckId, setSelectedDeckId] = useState<string>(urlDeckId);
  const [examDeckSearch, setExamDeckSearch] = useState('');
  const [showAllExamDecks, setShowAllExamDecks] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Sync selectedDeckId when URL search param changes (deep link / browser history)
  useEffect(() => {
    setSelectedDeckId(urlDeckId);
  }, [urlDeckId]);

  function handleSelectDeck(deckId: string) {
    setSelectedDeckId(deckId);
    const nextParams = new URLSearchParams(searchParams.toString());
    if (deckId) {
      nextParams.set('deckId', deckId);
    } else {
      nextParams.delete('deckId');
    }
    const qs = nextParams.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  // Create card modal form state
  const [frontText, setFrontText] = useState('');
  const [reading, setReading] = useState('');
  const [meaningVi, setMeaningVi] = useState('');
  const [contextSentence, setContextSentence] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Edit card modal form state
  const [editingCard, setEditingCard] = useState<SrsCardDto | null>(null);
  const [editFrontText, setEditFrontText] = useState('');
  const [editReading, setEditReading] = useState('');
  const [editMeaningVi, setEditMeaningVi] = useState('');
  const [editContextSentence, setEditContextSentence] = useState('');
  const [editTagsInput, setEditTagsInput] = useState('');
  const [editFormError, setEditFormError] = useState<string | null>(null);

  const decksQuery = useQuery({
    queryKey: ['srs', 'decks'],
    queryFn: () => srsApi.getDecks(),
  });

  const statsQuery = useQuery({
    queryKey: ['srs', 'stats'],
    queryFn: () => srsApi.getStats(),
  });

  const cardsQuery = useQuery({
    queryKey: ['srs', 'cards', selectedDeckId, filterTab, sourceFilter, selectedTag, searchText],
    queryFn: () =>
      srsApi.getCards({
        deckId: selectedDeckId || undefined,
        dueOnly: filterTab === 'due' ? true : undefined,
        leech: filterTab === 'leech' ? true : undefined,
        suspended: filterTab === 'suspended' ? true : undefined,
        sourceType: sourceFilter === 'all' ? undefined : sourceFilter,
        tag: selectedTag || undefined,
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
    mutationFn: () => {
      const parsedTags = parseTagsInput(tagsInput);
      return srsApi.createCard({
        deckId: selectedDeckId || undefined,
        sourceType: 'custom',
        frontText: frontText.trim(),
        reading: reading.trim() || undefined,
        meaningVi: meaningVi.trim(),
        contextSentence: contextSentence.trim() || undefined,
        tags: parsedTags.length > 0 ? parsedTags : undefined,
      });
    },
    onSuccess: (created) => {
      setFrontText('');
      setReading('');
      setMeaningVi('');
      setContextSentence('');
      setTagsInput('');
      setFormError(null);
      createDialogRef.current?.close();
      setNotice(`Đã tạo thẻ mới "${created.frontText}" thành công!`);
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setFormError(err instanceof ApiError ? err.message : 'Không thể tạo thẻ mới.');
    },
  });

  const updateCardMutation = useMutation({
    mutationFn: (payload: {
      id: string;
      frontText: string;
      reading: string | null;
      meaningVi: string;
      contextSentence: string | null;
      tags: string[];
    }) =>
      srsApi.updateCard(payload.id, {
        frontText: payload.frontText,
        reading: payload.reading,
        meaningVi: payload.meaningVi,
        contextSentence: payload.contextSentence,
        tags: payload.tags,
      }),
    onSuccess: (updated) => {
      setEditFormError(null);
      setEditingCard(null);
      editDialogRef.current?.close();
      setNotice(`Đã cập nhật thẻ "${updated.frontText}".`);
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setEditFormError(err instanceof ApiError ? err.message : 'Không thể cập nhật thẻ.');
    },
  });

  function openCreateModal() {
    setFormError(null);
    createDialogRef.current?.showModal();
  }

  function openEditModal(card: SrsCardDto) {
    setEditingCard(card);
    setEditFrontText(card.frontText);
    setEditReading(card.reading ?? '');
    setEditMeaningVi(card.meaningVi);
    setEditContextSentence(card.contextSentence ?? '');
    setEditTagsInput((card.tags ?? []).join(', '));
    setEditFormError(null);
    editDialogRef.current?.showModal();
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

  function handleEditSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isComposing || !editingCard) return;
    if (!editFrontText.trim() || !editMeaningVi.trim()) {
      setEditFormError('Vui lòng nhập mặt trước (tiếng Nhật) và nghĩa tiếng Việt.');
      return;
    }
    updateCardMutation.mutate({
      id: editingCard.id,
      frontText: editFrontText.trim(),
      reading: editReading.trim() || null,
      meaningVi: editMeaningVi.trim(),
      contextSentence: editContextSentence.trim() || null,
      tags: parseTagsInput(editTagsInput),
    });
  }

  function handleModalImeKeyDown(e: React.KeyboardEvent<HTMLElement>) {
    if (e.key === 'Enter' && isEventComposing(e)) {
      e.preventDefault();
    }
  }

  const stats = statsQuery.data;
  const stateBreakdown = stats?.byState ??
    stats?.stateCounts ?? {
      new: 0,
      learning: 0,
      review: 0,
      relearning: 0,
    };
  const globalDueNow = stats?.dueNow ?? stats?.dueCount ?? 0;
  const reviewedToday = stats?.reviewedToday ?? stats?.todayReviews ?? 0;
  const rawRetention = stats?.trueRetentionRate;
  const retentionLabel = typeof rawRetention === 'number' ? `${Math.round(rawRetention)}%` : '—';

  const forecast = stats?.forecast7Days ?? stats?.forecast ?? [];
  const maxForecast = Math.max(1, ...forecast.map((d) => d.dueCount ?? d.count ?? 0));

  const decks = useMemo<SrsDeckDto[]>(
    () => decksQuery.data ?? stats?.decks ?? [],
    [decksQuery.data, stats?.decks],
  );

  const mainDecks = useMemo(
    () => decks.filter((d) => d.sourceType !== 'exam_notes'),
    [decks],
  );
  const examDecks = useMemo(
    () => decks.filter((d) => d.sourceType === 'exam_notes'),
    [decks],
  );

  const filteredExamDecks = useMemo(() => {
    const q = examDeckSearch.trim().toLowerCase();
    if (!q) return examDecks;
    return examDecks.filter((d) => d.name.toLowerCase().includes(q));
  }, [examDecks, examDeckSearch]);

  const visibleExamDecks = useMemo(() => {
    if (examDeckSearch.trim() || showAllExamDecks || filteredExamDecks.length <= 6) {
      return filteredExamDecks;
    }
    const base = filteredExamDecks.slice(0, 6);
    if (
      selectedDeckId &&
      !base.some((d) => d.id === selectedDeckId)
    ) {
      const active = filteredExamDecks.find((d) => d.id === selectedDeckId);
      if (active) {
        return [active, ...base.slice(0, 5)];
      }
    }
    return base;
  }, [filteredExamDecks, examDeckSearch, showAllExamDecks, selectedDeckId]);

  const selectedDeck = useMemo(
    () => decks.find((d) => d.id === selectedDeckId) ?? null,
    [decks, selectedDeckId],
  );

  // Deck-scoped due count for the primary CTA
  const ctaDueCount = selectedDeck
    ? (selectedDeck.dueCount ?? 0)
    : selectedDeckId
      ? (cardsQuery.data?.cards.filter(
          (c) => !c.isSuspended && (c.state === 0 || new Date(c.due).getTime() <= Date.now()),
        ).length ?? 0)
      : globalDueNow;

  const reviewCtaHref = selectedDeckId
    ? `/srs/review?deckId=${encodeURIComponent(selectedDeckId)}&focus=1`
    : '/srs/review';

  const displayedCards = useMemo(() => {
    const raw = cardsQuery.data?.cards ?? [];
    const nowMs = Date.now();
    return raw.filter((card) => {
      if (filterTab === 'due') {
        if (card.isSuspended || !(card.state === 0 || new Date(card.due).getTime() <= nowMs)) {
          return false;
        }
      } else if (filterTab === 'leech') {
        if (!card.isLeech) return false;
      } else if (filterTab === 'suspended') {
        if (!card.isSuspended) return false;
      }

      if (sourceFilter !== 'all') {
        if (sourceFilter === 'exam') {
          if (card.sourceType !== 'exam' && card.sourceType !== 'exam_wrong') return false;
        } else if (card.sourceType !== sourceFilter) {
          return false;
        }
      }

      if (selectedTag && !(card.tags ?? []).includes(selectedTag)) {
        return false;
      }

      return true;
    });
  }, [cardsQuery.data, filterTab, sourceFilter, selectedTag]);

  const editPreviewTags = useMemo(() => parseTagsInput(editTagsInput), [editTagsInput]);

  return (
    <div className="min-h-screen bg-[#FCF9F0] text-[#1E293B]">
      <AppNavbar dueCountOverride={globalDueNow} />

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
              {selectedDeck && (
                <div className="mt-2.5 inline-flex flex-wrap items-center gap-2 rounded-xl border border-[#1E293B] bg-white px-3 py-1 text-xs font-bold text-[#1E293B]">
                  <Layers className="h-3.5 w-3.5 text-[#92400E]" />
                  <span>
                    Đang chọn bộ thẻ:{' '}
                    <strong className="font-extrabold">{selectedDeck.name}</strong>
                  </span>
                  <span className="text-[#57534E]">
                    ({selectedDeck.cardCount ?? 0} thẻ · {selectedDeck.dueCount ?? 0} đến hạn)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSelectDeck('')}
                    className="ml-1 rounded-md border border-[#1E293B]/30 bg-[#FCF9F0] px-1.5 py-0.5 text-[11px] font-extrabold text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B]"
                  >
                    Bỏ lọc
                  </button>
                </div>
              )}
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
                href={reviewCtaHref}
                className="kf-btn-ink inline-flex items-center gap-2 px-5 py-2.5 text-sm font-extrabold shadow-[3px_3px_0_#FACC15]"
              >
                Bắt đầu ôn ({ctaDueCount})
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>

          {/* Scalable Deck Grouping */}
          {decks.length > 0 && (
            <div className="mt-5 space-y-4 border-t border-[#E7E0CC] pt-4">
              {/* Group 1: Bộ thẻ chính */}
              <div>
                <div className="mb-2 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#57534E]">
                  <Layers className="h-3.5 w-3.5" />
                  Bộ thẻ chính
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectDeck('')}
                    className={`inline-flex items-center gap-1.5 rounded-xl border-[1.25px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition ${
                      selectedDeckId === ''
                        ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15]'
                        : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7]'
                    }`}
                  >
                    <span>Tất cả bộ thẻ</span>
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] font-extrabold ${
                        selectedDeckId === ''
                          ? 'bg-[#FACC15] text-[#1E293B]'
                          : 'bg-[#FBF2D5] text-[#92400E]'
                      }`}
                    >
                      {globalDueNow} đến hạn
                    </span>
                  </button>
                  {mainDecks.map((d) => {
                    const isActive = selectedDeckId === d.id;
                    const deckDue = d.dueCount ?? 0;
                    const deckTotal = d.cardCount ?? 0;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => handleSelectDeck(d.id)}
                        className={`inline-flex items-center gap-1.5 rounded-xl border-[1.25px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition ${
                          isActive
                            ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15]'
                            : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7]'
                        }`}
                      >
                        <span>{d.name}</span>
                        <span
                          className={`text-[10px] font-bold ${
                            isActive ? 'text-[#E2E8F0]' : 'text-[#57534E]'
                          }`}
                        >
                          ({deckTotal} thẻ · R={Math.round((d.requestRetention ?? 0.9) * 100)}%)
                        </span>
                        {deckDue > 0 && (
                          <span
                            className={`rounded-full px-1.5 py-0.2 text-[10px] font-extrabold ${
                              isActive
                                ? 'bg-[#FACC15] text-[#1E293B]'
                                : 'bg-[#FEE2E2] text-[#991B1B]'
                            }`}
                          >
                            {deckDue}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Group 2: Bộ từ Đề thi JLPT */}
              {examDecks.length > 0 && (
                <div className="rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-[#FCF9F0]/90 p-3.5">
                  <div className="mb-2.5 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#92400E]">
                        <BookOpen className="h-3.5 w-3.5" />
                        Bộ từ Đề thi JLPT
                      </span>
                      <span className="rounded-full border border-[#1E293B] bg-[#FACC15] px-2 py-0.5 text-[10px] font-extrabold text-[#1E293B]">
                        {examDecks.length} bộ
                      </span>
                    </div>

                    {examDecks.length > 5 && (
                      <div className="relative w-full sm:w-64">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#57534E]" />
                        <input
                          type="search"
                          value={examDeckSearch}
                          onChange={(e) => setExamDeckSearch(e.target.value)}
                          {...imeProps}
                          placeholder="Tìm bộ từ đề thi JLPT..."
                          aria-label="Tìm bộ từ đề thi JLPT"
                          className="w-full rounded-xl border border-[#1E293B] bg-white py-1.5 pl-8 pr-3 text-xs font-semibold text-[#1E293B] outline-none focus:ring-2 focus:ring-[#FACC15]"
                        />
                      </div>
                    )}
                  </div>

                  {visibleExamDecks.length === 0 ? (
                    <div className="py-3 text-center text-xs font-semibold text-[#57534E]">
                      Không tìm thấy bộ từ đề thi nào khớp &ldquo;{examDeckSearch}&rdquo;.
                    </div>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {visibleExamDecks.map((d) => {
                        const isActive = selectedDeckId === d.id;
                        const deckDue = d.dueCount ?? 0;
                        const deckTotal = d.cardCount ?? 0;
                        return (
                          <div
                            key={d.id}
                            className={`flex items-center justify-between gap-2 rounded-xl border-[1.25px] border-[#1E293B] px-3 py-2 transition ${
                              isActive
                                ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15]'
                                : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleSelectDeck(d.id)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`shrink-0 rounded-md border px-1.5 py-0.2 text-[10px] font-extrabold ${
                                    isActive
                                      ? 'border-[#FACC15] bg-[#FACC15] text-[#1E293B]'
                                      : 'border-[#1E293B] bg-[#FEF3C7] text-[#92400E]'
                                  }`}
                                >
                                  Đề thi JLPT
                                </span>
                                <span className="truncate text-xs font-extrabold">{d.name}</span>
                              </div>
                              <div
                                className={`mt-1 flex items-center gap-2 text-[11px] font-bold ${
                                  isActive ? 'text-[#CBD5E1]' : 'text-[#57534E]'
                                }`}
                              >
                                <span>{deckTotal} thẻ</span>
                                <span>·</span>
                                <span
                                  className={
                                    deckDue > 0
                                      ? isActive
                                        ? 'text-[#FACC15]'
                                        : 'text-[#DC2626]'
                                      : isActive
                                        ? 'text-[#6EE7B7]'
                                        : 'text-[#059669]'
                                  }
                                >
                                  {deckDue} đến hạn
                                </span>
                              </div>
                            </button>

                            <Link
                              href={`/srs/review?deckId=${encodeURIComponent(d.id)}&focus=1`}
                              className={`shrink-0 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-extrabold transition ${
                                isActive
                                  ? 'border-[#FACC15] bg-[#FACC15] text-[#1E293B] hover:bg-[#FDE047]'
                                  : 'border-[#1E293B] bg-[#FBF2D5] text-[#1E293B] hover:bg-[#FACC15]'
                              }`}
                            >
                              Ôn ngay
                              <ArrowRight className="h-3 w-3" />
                            </Link>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {!examDeckSearch.trim() && filteredExamDecks.length > 6 && (
                    <div className="mt-2.5 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setShowAllExamDecks((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#1E293B]/30 bg-white px-3 py-1 text-xs font-extrabold text-[#1E293B] hover:border-[#1E293B] hover:bg-[#FEF9E7]"
                      >
                        {showAllExamDecks ? (
                          <>
                            Thu gọn
                            <ChevronUp className="h-3.5 w-3.5" />
                          </>
                        ) : (
                          <>
                            Xem tất cả {filteredExamDecks.length} bộ đề thi
                            <ChevronDown className="h-3.5 w-3.5" />
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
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
            <div className="text-xs font-bold text-[#57534E]">
              {selectedDeck ? 'Cần ôn trong bộ thẻ này' : 'Cần ôn ngay'}
            </div>
            <div className="mt-1 text-3xl font-extrabold text-[#DC2626]">{ctaDueCount}</div>
            <div className="mt-1 text-xs font-semibold text-[#57534E]">
              {selectedDeck
                ? `Toàn bộ hệ thống: ${globalDueNow} thẻ`
                : `Đã ôn hôm nay: ${reviewedToday} lượt`}
            </div>
          </div>
          <div className="kf-card kf-shadow p-5">
            <div className="text-xs font-bold text-[#57534E]">True Retention Rate</div>
            <div className="mt-1 text-3xl font-extrabold text-[#059669]">{retentionLabel}</div>
            <div className="mt-1 text-xs font-semibold text-[#57534E]">Mục tiêu FSRS-5: 90%</div>
          </div>
          <div className="kf-card kf-shadow p-5">
            <div className="text-xs font-bold text-[#57534E]">
              {selectedDeck ? 'Số thẻ trong bộ này' : 'Tổng số thẻ'}
            </div>
            <div className="mt-1 text-3xl font-extrabold text-[#1E293B]">
              {selectedDeck ? (selectedDeck.cardCount ?? 0) : (stats?.totalCards ?? 0)}
            </div>
            <div className="mt-1 text-xs font-semibold text-[#57534E]">
              Tạm dừng toàn cục: {stats?.suspendedCount ?? 0} thẻ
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
                {
                  label: 'Learning (Đang học)',
                  value: stateBreakdown.learning,
                  color: 'bg-[#FACC15]',
                },
                {
                  label: 'Review (Ôn tập định kỳ)',
                  value: stateBreakdown.review,
                  color: 'bg-[#059669]',
                },
                {
                  label: 'Relearning (Học lại)',
                  value: stateBreakdown.relearning,
                  color: 'bg-[#FB7185]',
                },
                {
                  label: 'Leech (Hay quên)',
                  value: stats?.leechCount ?? 0,
                  color: 'bg-[#DC2626]',
                },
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
                    (idx === 0 ? 'Hôm nay' : day.date ? day.date.slice(5) : `N+${idx}`);
                  return (
                    <div
                      key={day.date || idx}
                      className="flex flex-1 flex-col items-center gap-1.5"
                    >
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
          <div className="space-y-3 border-b-[1.5px] border-[#1E293B] bg-[#FEF9E7] p-5">
            {/* Row 1: State filter tabs + Search */}
            <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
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

            {/* Row 2: Source Filter Pills + Active Tag Filter */}
            <div className="flex flex-wrap items-center gap-2 border-t border-[#E7E0CC] pt-3">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#57534E]">
                Nguồn thẻ:
              </span>
              {SOURCE_FILTER_OPTIONS.map(([srcId, label]) => (
                <button
                  key={srcId}
                  type="button"
                  onClick={() => setSourceFilter(srcId)}
                  className={`rounded-full border px-3 py-1 text-[11px] font-extrabold transition ${
                    sourceFilter === srcId
                      ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B] shadow-[1.5px_1.5px_0_#1E293B]'
                      : 'border-[#1E293B]/35 bg-white text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B]'
                  }`}
                >
                  {label}
                </button>
              ))}

              {selectedTag && (
                <button
                  type="button"
                  onClick={() => setSelectedTag('')}
                  className="ml-auto inline-flex items-center gap-1 rounded-full border border-[#1E293B] bg-[#E0F2FE] px-2.5 py-1 text-[11px] font-extrabold text-[#075985] hover:bg-[#BAE6FD]"
                >
                  <Tag className="h-3 w-3" />
                  <span>#{selectedTag}</span>
                  <X className="h-3 w-3" />
                </button>
              )}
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
                    const srcBadge = formatSourceTypeBadge(card.sourceType);
                    const cardTags = card.tags ?? [];
                    return (
                      <tr
                        key={card.id}
                        className={`hover:bg-[#FCF9F0]/70 ${card.isSuspended ? 'opacity-60' : ''}`}
                      >
                        <td className="px-5 py-3.5 align-top">
                          <div className="flex flex-wrap items-center gap-2">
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
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${srcBadge.style}`}
                            >
                              {srcBadge.label}
                            </span>
                            {cardTags.slice(0, 4).map((tag) => (
                              <button
                                key={tag}
                                type="button"
                                onClick={() =>
                                  setSelectedTag((prev) => (prev === tag ? '' : tag))
                                }
                                title={`Lọc theo thẻ #${tag}`}
                                className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10px] font-bold transition ${
                                  selectedTag === tag
                                    ? 'border-[#1E293B] bg-[#1E293B] text-white'
                                    : 'border-[#1E293B]/25 bg-[#FCF9F0] text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B]'
                                }`}
                              >
                                <Tag className="h-2.5 w-2.5" />
                                {tag}
                              </button>
                            ))}
                            {cardTags.length > 4 && (
                              <span className="text-[10px] font-bold text-[#57534E]">
                                +{cardTags.length - 4}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="max-w-xs px-4 py-3.5 align-top">
                          <div className="font-semibold text-[#1E293B]">{card.meaningVi}</div>
                          {card.contextSentence && (
                            <div
                              title={card.contextSentence}
                              className="mt-0.5 line-clamp-2 text-xs text-[#57534E]"
                            >
                              {card.contextSentence}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${st.style}`}
                          >
                            {st.label}
                          </span>
                          <div className="mt-1 text-[11px] font-semibold text-[#57534E]">
                            S={card.stability.toFixed(1)} · Reps={card.reps}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs font-bold text-[#1E293B]">
                          {card.isSuspended ? 'Đã tạm dừng' : formatRelativeDue(card.due)}
                        </td>
                        <td className="px-4 py-3.5 align-top text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(card)}
                              title="Chỉnh sửa thẻ"
                              className="inline-flex items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FEF9E7] px-2.5 py-1 text-xs font-bold text-[#1E293B] hover:bg-[#FACC15]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Sửa
                            </button>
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
        ref={createDialogRef}
        onClick={handleDialogBackdropClick}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="m-auto w-full max-w-lg rounded-2xl border-2 border-[#1E293B] bg-[#FCF9F0] p-0 text-[#1E293B] shadow-[6px_6px_0_#1E293B] backdrop:bg-[#1E293B]/45"
      >
        <div className="flex items-center justify-between border-b-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-6 py-4">
          <h2 className="text-lg font-extrabold text-[#1E293B]">Tạo thẻ Flashcard FSRS mới</h2>
          <button
            type="button"
            onClick={() => createDialogRef.current?.close()}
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
            <label
              htmlFor="cardReading"
              className="mb-1 block text-xs font-extrabold text-[#1E293B]"
            >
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
            <label
              htmlFor="cardMeaning"
              className="mb-1 block text-xs font-extrabold text-[#1E293B]"
            >
              Nghĩa tiếng Việt *
            </label>
            <input
              id="cardMeaning"
              type="text"
              required
              value={meaningVi}
              onChange={(e) => setMeaningVi(e.target.value)}
              onKeyDown={handleModalImeKeyDown}
              {...imeProps}
              placeholder="VD: Thư viện"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-sm font-medium outline-none focus:ring-2 focus:ring-[#FACC15]"
            />
          </div>

          <div>
            <label
              htmlFor="cardContext"
              className="mb-1 block text-xs font-extrabold text-[#1E293B]"
            >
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

          <div>
            <label htmlFor="cardTags" className="mb-1 block text-xs font-extrabold text-[#1E293B]">
              Nhãn (Tags, cách nhau bởi dấu phẩy)
            </label>
            <input
              id="cardTags"
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              onKeyDown={handleModalImeKeyDown}
              {...imeProps}
              placeholder="VD: N2, tu-vung, ghi-chu"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-sm font-medium outline-none focus:ring-2 focus:ring-[#FACC15]"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => createDialogRef.current?.close()}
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

      {/* Native <dialog closedby="any"> Modal — Chỉnh sửa thẻ */}
      <dialog
        ref={editDialogRef}
        onClick={handleDialogBackdropClick}
        onClose={() => setEditingCard(null)}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="m-auto w-full max-w-lg rounded-2xl border-2 border-[#1E293B] bg-[#FCF9F0] p-0 text-[#1E293B] shadow-[6px_6px_0_#1E293B] backdrop:bg-[#1E293B]/45"
      >
        <div className="flex items-center justify-between border-b-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-6 py-4">
          <div className="flex items-center gap-2">
            <Pencil className="h-4 w-4 text-[#92400E]" />
            <h2 className="text-lg font-extrabold text-[#1E293B]">Chỉnh sửa thẻ Flashcard</h2>
          </div>
          <button
            type="button"
            onClick={() => editDialogRef.current?.close()}
            className="rounded-lg border border-[#1E293B] bg-white p-1 text-[#1E293B] hover:bg-[#FEE2E2]"
            aria-label="Đóng hộp thoại chỉnh sửa"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleEditSubmit} className="space-y-4 p-6">
          {editFormError && (
            <div className="rounded-xl border border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B]">
              {editFormError}
            </div>
          )}

          <div>
            <label
              htmlFor="editCardFront"
              className="mb-1 block text-xs font-extrabold text-[#1E293B]"
            >
              Mặt trước (Tiếng Nhật / Kanji) *
            </label>
            <input
              id="editCardFront"
              type="text"
              required
              value={editFrontText}
              onChange={(e) => setEditFrontText(e.target.value)}
              onKeyDown={handleModalImeKeyDown}
              {...imeProps}
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-sm font-bold outline-none focus:ring-2 focus:ring-[#FACC15]"
            />
          </div>

          <div>
            <label
              htmlFor="editCardReading"
              className="mb-1 block text-xs font-extrabold text-[#1E293B]"
            >
              Cách đọc (Hiragana / Furigana)
            </label>
            <input
              id="editCardReading"
              type="text"
              value={editReading}
              onChange={(e) => setEditReading(e.target.value)}
              onKeyDown={handleModalImeKeyDown}
              {...imeProps}
              placeholder="VD: もうしこむ"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-sm font-medium outline-none focus:ring-2 focus:ring-[#FACC15]"
            />
          </div>

          <div>
            <label
              htmlFor="editCardMeaning"
              className="mb-1 block text-xs font-extrabold text-[#1E293B]"
            >
              Nghĩa tiếng Việt *
            </label>
            <input
              id="editCardMeaning"
              type="text"
              required
              value={editMeaningVi}
              onChange={(e) => setEditMeaningVi(e.target.value)}
              onKeyDown={handleModalImeKeyDown}
              {...imeProps}
              placeholder="VD: Đăng ký, nộp đơn"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-sm font-medium outline-none focus:ring-2 focus:ring-[#FACC15]"
            />
          </div>

          <div>
            <label
              htmlFor="editCardContext"
              className="mb-1 block text-xs font-extrabold text-[#1E293B]"
            >
              Câu ví dụ ngữ cảnh
            </label>
            <textarea
              id="editCardContext"
              rows={3}
              value={editContextSentence}
              onChange={(e) => setEditContextSentence(e.target.value)}
              onKeyDown={handleModalImeKeyDown}
              {...imeProps}
              placeholder="Câu trích từ đề thi JLPT hoặc ví dụ cá nhân..."
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-sm font-medium outline-none focus:ring-2 focus:ring-[#FACC15]"
            />
          </div>

          <div>
            <label
              htmlFor="editCardTags"
              className="mb-1 block text-xs font-extrabold text-[#1E293B]"
            >
              Nhãn (Tags, cách nhau bởi dấu phẩy)
            </label>
            <input
              id="editCardTags"
              type="text"
              value={editTagsInput}
              onChange={(e) => setEditTagsInput(e.target.value)}
              onKeyDown={handleModalImeKeyDown}
              {...imeProps}
              placeholder="VD: exam:jlpt-n2-2025-12, N2, exam_note"
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-sm font-medium outline-none focus:ring-2 focus:ring-[#FACC15]"
            />
            {editPreviewTags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {editPreviewTags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-0.5 rounded-md border border-[#1E293B]/30 bg-white px-2 py-0.5 text-[10px] font-bold text-[#57534E]"
                  >
                    <Tag className="h-2.5 w-2.5" />
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => editDialogRef.current?.close()}
              className="kf-btn-outline px-4 py-2 text-xs font-bold"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={updateCardMutation.isPending}
              className="kf-btn-ink px-5 py-2 text-xs font-extrabold disabled:opacity-60"
            >
              {updateCardMutation.isPending ? 'Đang cập nhật...' : 'Lưu thay đổi'}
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
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-[#FCF9F0] text-sm font-bold text-[#57534E]">
            Đang tải bảng điều khiển FSRS-5...
          </div>
        }
      >
        <SrsDashboardContent />
      </Suspense>
    </RequireAuth>
  );
}
