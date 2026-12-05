'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Brain,
  ChevronDown,
  ChevronUp,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Layers,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RotateCcw,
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
import type { DeleteSrsDeckMode, SrsCardDto, SrsDeckDto } from '@/lib/types';

type DeckCategoryTab = 'all' | 'mine' | 'exam' | 'lesson' | 'other';
type DeckCardFilter = 'all' | 'due' | 'new' | 'learning' | 'review' | 'leech' | 'suspended';

const DECK_CATEGORY_TABS: { id: DeckCategoryTab; label: string }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'mine', label: 'Bộ thẻ của tôi' },
  { id: 'exam', label: 'Đề thi JLPT' },
  { id: 'lesson', label: 'Bài học' },
  { id: 'other', label: 'Từ điển & Khác' },
];

const RETENTION_OPTIONS: { value: number; label: string; desc: string }[] = [
  { value: 0.85, label: '85%', desc: 'Nhẹ nhàng, ít ôn hơn' },
  { value: 0.9, label: '90% (Khuyên dùng)', desc: 'Cân bằng tối ưu FSRS-5' },
  { value: 0.95, label: '95%', desc: 'Ghi nhớ chặt, ôn dày hơn' },
];

function matchesDeckCategory(deck: SrsDeckDto, tab: DeckCategoryTab): boolean {
  if (tab === 'all') return true;
  if (tab === 'mine') return !deck.sourceType;
  if (tab === 'exam') {
    return deck.sourceType === 'exam_notes' || deck.sourceType === 'exam_wrong';
  }
  if (tab === 'lesson') {
    return deck.sourceType === 'lesson_deck';
  }
  return Boolean(
    deck.sourceType &&
      deck.sourceType !== 'exam_notes' &&
      deck.sourceType !== 'exam_wrong' &&
      deck.sourceType !== 'lesson_deck',
  );
}

function formatDeckCategoryBadge(deck: Pick<SrsDeckDto, 'isDefault' | 'sourceType'>): {
  label: string;
  style: string;
} {
  if (deck.isDefault) {
    return {
      label: 'Mặc định',
      style: 'bg-[#1E293B] text-[#FACC15] border-[#1E293B]',
    };
  }
  if (!deck.sourceType) {
    return {
      label: 'Tự tạo',
      style: 'bg-[#F3E8FF] text-[#6B21A8] border-[#1E293B]',
    };
  }
  switch (deck.sourceType) {
    case 'exam_notes':
      return {
        label: 'Sổ từ đề thi',
        style: 'bg-[#FEF3C7] text-[#92400E] border-[#1E293B]',
      };
    case 'exam_wrong':
      return {
        label: 'Câu sai đề thi',
        style: 'bg-[#FFE4E6] text-[#9F1239] border-[#1E293B]',
      };
    case 'lesson_deck':
      return {
        label: 'Bài học',
        style: 'bg-[#D1FAE5] text-[#065F46] border-[#1E293B]',
      };
    case 'dictionary_deck':
      return {
        label: 'Từ điển',
        style: 'bg-[#E0F2FE] text-[#075985] border-[#1E293B]',
      };
    case 'reading_deck':
      return {
        label: 'Bài đọc',
        style: 'bg-[#DBEAFE] text-[#1D4ED8] border-[#1E293B]',
      };
    case 'ai_deck':
      return {
        label: 'AI Tutor',
        style: 'bg-[#FCE7F3] text-[#9D174D] border-[#1E293B]',
      };
    default:
      return {
        label: deck.sourceType,
        style: 'bg-[#FBF2D5] text-[#57534E] border-[#1E293B]',
      };
  }
}

function formatCardSourceBadge(sourceType?: string | null): { label: string; style: string } {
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
        style: 'bg-[#DBEAFE] text-[#1D4ED8] border-[#1E293B]',
      };
    case 'ai':
      return {
        label: 'AI Tutor',
        style: 'bg-[#FCE7F3] text-[#9D174D] border-[#1E293B]',
      };
    case 'custom':
      return {
        label: 'Tự tạo',
        style: 'bg-[#F3E8FF] text-[#6B21A8] border-[#1E293B]',
      };
    case 'lesson':
    case 'vocab':
      return {
        label: 'Từ vựng',
        style: 'bg-[#D1FAE5] text-[#065F46] border-[#1E293B]',
      };
    case 'kanji':
      return {
        label: 'Kanji',
        style: 'bg-[#FBF2D5] text-[#92400E] border-[#1E293B]',
      };
    case 'grammar':
      return {
        label: 'Ngữ pháp',
        style: 'bg-[#FEF3C7] text-[#92400E] border-[#1E293B]',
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

function normalizeRetentionPreset(val?: number | null): number {
  if (typeof val !== 'number' || Number.isNaN(val)) return 0.9;
  if (Math.abs(val - 0.85) < 0.02) return 0.85;
  if (Math.abs(val - 0.95) < 0.02) return 0.95;
  return 0.9;
}

function handleDialogBackdropClick(e: React.MouseEvent<HTMLDialogElement>) {
  if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
    return;
  }
  if (e.target === e.currentTarget) {
    e.currentTarget.close();
  }
}

function DeckMiniProgressBar({
  newCount,
  learningCount,
  reviewCount,
  cardCount,
}: {
  newCount: number;
  learningCount: number;
  reviewCount: number;
  cardCount: number;
}) {
  const denom = Math.max(1, cardCount, newCount + learningCount + reviewCount);
  const newPct = Math.round((newCount / denom) * 100);
  const learnPct = Math.round((learningCount / denom) * 100);
  const reviewPct = Math.round((reviewCount / denom) * 100);

  return (
    <div className="space-y-1.5">
      <div
        className="flex h-2 w-full overflow-hidden rounded-full border border-[#1E293B]/35 bg-[#FCF9F0]"
        aria-label={`Phân bổ thẻ: Mới ${newCount}, Đang học ${learningCount}, Thuộc ${reviewCount}`}
      >
        {newCount > 0 && (
          <div
            className="h-full bg-[#38BDF8]"
            style={{ width: `${Math.max(4, newPct)}%` }}
            title={`Mới: ${newCount}`}
          />
        )}
        {learningCount > 0 && (
          <div
            className="h-full bg-[#FACC15]"
            style={{ width: `${Math.max(4, learnPct)}%` }}
            title={`Đang học: ${learningCount}`}
          />
        )}
        {reviewCount > 0 && (
          <div
            className="h-full bg-[#059669]"
            style={{ width: `${Math.max(4, reviewPct)}%` }}
            title={`Thuộc: ${reviewCount}`}
          />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-[#57534E]">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full border border-[#1E293B]/40 bg-[#38BDF8]" />
          Mới {newCount}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full border border-[#1E293B]/40 bg-[#FACC15]" />
          Học {learningCount}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full border border-[#1E293B]/40 bg-[#059669]" />
          Thuộc {reviewCount}
        </span>
      </div>
    </div>
  );
}

function SrsDashboardContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlDeckId = searchParams.get('deckId') || '';

  const queryClient = useQueryClient();
  const { isComposing, imeProps, isEventComposing } = useImeGuard();

  // Dialog refs
  const createDeckDialogRef = useRef<HTMLDialogElement | null>(null);
  const renameDeckDialogRef = useRef<HTMLDialogElement | null>(null);
  const deleteDeckDialogRef = useRef<HTMLDialogElement | null>(null);
  const createCardDialogRef = useRef<HTMLDialogElement | null>(null);
  const editCardDialogRef = useRef<HTMLDialogElement | null>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement | null>(null);
  const selectAllMobileCheckboxRef = useRef<HTMLInputElement | null>(null);

  // Navigation & Notice state
  const [selectedDeckId, setSelectedDeckId] = useState<string>(urlDeckId);
  const [notice, setNotice] = useState<{ text: string; tone?: 'success' | 'error' } | null>(null);

  // View 1 (Deck Grid) state
  const [deckCategoryTab, setDeckCategoryTab] = useState<DeckCategoryTab>('all');
  const [deckSearchText, setDeckSearchText] = useState('');
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [globalSearchText, setGlobalSearchText] = useState('');
  const [globalLeechOnly, setGlobalLeechOnly] = useState(false);
  const [showAnalytics, setShowAnalytics] = useState(false);

  // View 2 (Inside Deck) state
  const [deckCardFilter, setDeckCardFilter] = useState<DeckCardFilter>('all');
  const [deckCardSearch, setDeckCardSearch] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const [bulkTargetDeckId, setBulkTargetDeckId] = useState('');

  // Create Deck modal state
  const [newDeckName, setNewDeckName] = useState('');
  const [newDeckRetention, setNewDeckRetention] = useState<number>(0.9);
  const [openDeckAfterCreate, setOpenDeckAfterCreate] = useState(true);
  const [createDeckError, setCreateDeckError] = useState<string | null>(null);

  // Rename Deck modal state
  const [renamingDeck, setRenamingDeck] = useState<SrsDeckDto | null>(null);
  const [renameDeckName, setRenameDeckName] = useState('');
  const [renameDeckRetention, setRenameDeckRetention] = useState<number>(0.9);
  const [renameDeckError, setRenameDeckError] = useState<string | null>(null);

  // Delete Deck modal state
  const [deletingDeck, setDeletingDeck] = useState<SrsDeckDto | null>(null);
  const [deleteDeckMode, setDeleteDeckMode] = useState<DeleteSrsDeckMode>('move');
  const [deleteDeckError, setDeleteDeckError] = useState<string | null>(null);

  // Create Card modal state
  const [createCardDeckId, setCreateCardDeckId] = useState('');
  const [frontText, setFrontText] = useState('');
  const [reading, setReading] = useState('');
  const [meaningVi, setMeaningVi] = useState('');
  const [contextSentence, setContextSentence] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [createCardError, setCreateCardError] = useState<string | null>(null);

  // Edit Card modal state
  const [editingCard, setEditingCard] = useState<SrsCardDto | null>(null);
  const [editCardDeckId, setEditCardDeckId] = useState('');
  const [editFrontText, setEditFrontText] = useState('');
  const [editReading, setEditReading] = useState('');
  const [editMeaningVi, setEditMeaningVi] = useState('');
  const [editContextSentence, setEditContextSentence] = useState('');
  const [editTagsInput, setEditTagsInput] = useState('');
  const [editCardError, setEditCardError] = useState<string | null>(null);

  // Sync selectedDeckId when URL search param changes (deep link / browser back-forward)
  useEffect(() => {
    setSelectedDeckId(urlDeckId);
    setSelectedCardIds([]);
  }, [urlDeckId]);

  function navigateToDeck(deckId: string) {
    setSelectedDeckId(deckId);
    setSelectedCardIds([]);
    setDeckCardFilter('all');
    setDeckCardSearch('');
    setSelectedTag('');
    const nextParams = new URLSearchParams(searchParams.toString());
    if (deckId) {
      nextParams.set('deckId', deckId);
    } else {
      nextParams.delete('deckId');
    }
    const qs = nextParams.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: true });
  }

  // Queries
  const decksQuery = useQuery({
    queryKey: ['srs', 'decks'],
    queryFn: () => srsApi.getDecks(),
  });

  const statsQuery = useQuery({
    queryKey: ['srs', 'stats'],
    queryFn: () => srsApi.getStats(),
  });

  // View 2 Cards Query: ONLY fetches cards for the active deck!
  const deckCardsQuery = useQuery({
    queryKey: [
      'srs',
      'cards',
      'deck',
      selectedDeckId,
      deckCardFilter,
      selectedTag,
      deckCardSearch,
    ],
    enabled: Boolean(selectedDeckId),
    queryFn: () =>
      srsApi.getCards({
        deckId: selectedDeckId,
        dueOnly: deckCardFilter === 'due' ? true : undefined,
        leechOnly: deckCardFilter === 'leech' ? true : undefined,
        suspended: deckCardFilter === 'suspended' ? true : undefined,
        state: deckCardFilter === 'new' ? 0 : deckCardFilter === 'review' ? 2 : undefined,
        tag: selectedTag || undefined,
        q: deckCardSearch.trim() || undefined,
        limit: 100,
      }),
  });

  // Optional Cross-Deck Search Query: ONLY runs when user opens the drawer & enters query/leech filter
  const shouldRunGlobalSearch =
    !selectedDeckId &&
    showGlobalSearch &&
    (globalSearchText.trim().length > 0 || globalLeechOnly);

  const globalCardsQuery = useQuery({
    queryKey: ['srs', 'cards', 'global-search', globalSearchText, globalLeechOnly],
    enabled: shouldRunGlobalSearch,
    queryFn: () =>
      srsApi.getCards({
        q: globalSearchText.trim() || undefined,
        leechOnly: globalLeechOnly ? true : undefined,
        limit: 80,
      }),
  });

  // Derived data
  const decks = useMemo<SrsDeckDto[]>(
    () => decksQuery.data ?? statsQuery.data?.decks ?? [],
    [decksQuery.data, statsQuery.data?.decks],
  );

  const deckById = useMemo(() => {
    const map = new Map<string, SrsDeckDto>();
    for (const d of decks) {
      map.set(d.id, d);
    }
    return map;
  }, [decks]);

  const defaultDeck = useMemo(
    () => decks.find((d) => d.isDefault) ?? decks[0] ?? null,
    [decks],
  );

  const activeDeck = useMemo(
    () => (selectedDeckId ? deckById.get(selectedDeckId) ?? null : null),
    [deckById, selectedDeckId],
  );

  const otherDecks = useMemo(
    () => decks.filter((d) => d.id !== selectedDeckId),
    [decks, selectedDeckId],
  );

  const effectiveBulkTargetDeckId = useMemo(() => {
    if (otherDecks.some((d) => d.id === bulkTargetDeckId)) {
      return bulkTargetDeckId;
    }
    return otherDecks[0]?.id ?? '';
  }, [otherDecks, bulkTargetDeckId]);

  const stats = statsQuery.data;
  const globalDueNow =
    stats?.dueNow ??
    stats?.dueCount ??
    decks.reduce((acc, d) => acc + (d.dueCount ?? 0), 0);
  const totalCardsGlobal =
    stats?.totalCards ?? decks.reduce((acc, d) => acc + (d.cardCount ?? 0), 0);
  const totalLeechesGlobal =
    stats?.leechCount ?? decks.reduce((acc, d) => acc + (d.leechCount ?? 0), 0);
  const reviewedToday = stats?.reviewedToday ?? stats?.todayReviews ?? 0;
  const rawRetention = stats?.trueRetentionRate;
  const retentionLabel = typeof rawRetention === 'number' ? `${Math.round(rawRetention)}%` : '—';

  const stateBreakdown = stats?.byState ??
    stats?.stateCounts ?? {
      new: 0,
      learning: 0,
      review: 0,
      relearning: 0,
    };
  const forecast = stats?.forecast7Days ?? stats?.forecast ?? [];
  const maxForecast = Math.max(1, ...forecast.map((d) => d.dueCount ?? d.count ?? 0));

  const categoryCounts = useMemo(() => {
    const counts: Record<DeckCategoryTab, number> = {
      all: decks.length,
      mine: 0,
      exam: 0,
      lesson: 0,
      other: 0,
    };
    for (const d of decks) {
      if (matchesDeckCategory(d, 'mine')) counts.mine += 1;
      else if (matchesDeckCategory(d, 'exam')) counts.exam += 1;
      else if (matchesDeckCategory(d, 'lesson')) counts.lesson += 1;
      else counts.other += 1;
    }
    return counts;
  }, [decks]);

  const filteredDecks = useMemo(() => {
    const q = deckSearchText.trim().toLowerCase();
    return decks.filter((deck) => {
      if (!matchesDeckCategory(deck, deckCategoryTab)) return false;
      if (q && !deck.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [decks, deckCategoryTab, deckSearchText]);

  const displayedDeckCards = useMemo(() => {
    const raw = deckCardsQuery.data?.cards ?? [];
    const nowMs = Date.now();
    return raw.filter((card) => {
      if (selectedDeckId && card.deckId !== selectedDeckId) return false;
      if (deckCardFilter === 'due') {
        if (card.isSuspended || !(card.state === 0 || new Date(card.due).getTime() <= nowMs)) {
          return false;
        }
      } else if (deckCardFilter === 'new') {
        if (card.state !== 0) return false;
      } else if (deckCardFilter === 'learning') {
        if (card.state !== 1 && card.state !== 3) return false;
      } else if (deckCardFilter === 'review') {
        if (card.state !== 2) return false;
      } else if (deckCardFilter === 'leech') {
        if (!card.isLeech && card.lapses < 8) return false;
      } else if (deckCardFilter === 'suspended') {
        if (!card.isSuspended) return false;
      }

      if (selectedTag && !(card.tags ?? []).includes(selectedTag)) {
        return false;
      }
      return true;
    });
  }, [deckCardsQuery.data, selectedDeckId, deckCardFilter, selectedTag]);

  const visibleDeckCardIdSet = useMemo(
    () => new Set(displayedDeckCards.map((c) => c.id)),
    [displayedDeckCards],
  );

  const effectiveSelectedCardIds = useMemo(
    () => selectedCardIds.filter((id) => visibleDeckCardIdSet.has(id)),
    [selectedCardIds, visibleDeckCardIdSet],
  );

  const allVisibleSelected =
    displayedDeckCards.length > 0 &&
    effectiveSelectedCardIds.length === displayedDeckCards.length;
  const someVisibleSelected =
    effectiveSelectedCardIds.length > 0 && !allVisibleSelected;

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = someVisibleSelected;
    }
    if (selectAllMobileCheckboxRef.current) {
      selectAllMobileCheckboxRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  const editPreviewTags = useMemo(() => parseTagsInput(editTagsInput), [editTagsInput]);

  // Mutations — Deck CRUD
  const createDeckMutation = useMutation({
    mutationFn: () =>
      srsApi.createDeck({
        name: newDeckName.trim(),
        requestRetention: newDeckRetention,
      }),
    onSuccess: (created) => {
      setNewDeckName('');
      setNewDeckRetention(0.9);
      setCreateDeckError(null);
      createDeckDialogRef.current?.close();
      setNotice({
        text: `Đã tạo bộ thẻ "${created.name}" thành công!`,
        tone: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
      if (openDeckAfterCreate) {
        navigateToDeck(created.id);
      }
    },
    onError: (err) => {
      setCreateDeckError(
        err instanceof ApiError ? err.message : 'Không thể tạo bộ thẻ mới lúc này.',
      );
    },
  });

  const updateDeckMutation = useMutation({
    mutationFn: (payload: { id: string; name: string; requestRetention: number }) =>
      srsApi.updateDeck(payload.id, {
        name: payload.name,
        requestRetention: payload.requestRetention,
      }),
    onSuccess: (updated) => {
      setRenameDeckError(null);
      setRenamingDeck(null);
      renameDeckDialogRef.current?.close();
      setNotice({
        text: `Đã cập nhật bộ thẻ "${updated.name}".`,
        tone: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setRenameDeckError(
        err instanceof ApiError ? err.message : 'Không thể đổi tên bộ thẻ lúc này.',
      );
    },
  });

  const deleteDeckMutation = useMutation({
    mutationFn: (payload: { deck: SrsDeckDto; mode: DeleteSrsDeckMode }) =>
      srsApi.deleteDeck(payload.deck.id, { mode: payload.mode }),
    onSuccess: (res, vars) => {
      setDeleteDeckError(null);
      setDeletingDeck(null);
      deleteDeckDialogRef.current?.close();
      const moved = res?.movedCardsCount ?? 0;
      const deleted = res?.deletedCardsCount ?? 0;
      const summary =
        vars.mode === 'delete_cards'
          ? `Đã xóa bộ thẻ "${vars.deck.name}" cùng ${deleted} thẻ bên trong.`
          : `Đã xóa bộ thẻ "${vars.deck.name}" và chuyển ${moved} thẻ về Bộ thẻ mặc định.`;
      setNotice({ text: summary, tone: 'success' });
      if (selectedDeckId === vars.deck.id) {
        navigateToDeck('');
      }
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setDeleteDeckError(
        err instanceof ApiError ? err.message : 'Không thể xóa bộ thẻ lúc này.',
      );
    },
  });

  // Mutations — Card CRUD & Bulk Move
  const moveCardsMutation = useMutation({
    mutationFn: (payload: { cardIds: string[]; targetDeckId: string }) =>
      srsApi.moveCards(payload),
    onSuccess: (res, vars) => {
      const targetName =
        res?.targetDeckName || deckById.get(vars.targetDeckId)?.name || 'bộ thẻ đích';
      const movedCount = res?.movedCount ?? vars.cardIds.length;
      setSelectedCardIds([]);
      setNotice({
        text: `Đã chuyển ${movedCount} thẻ sang bộ "${targetName}"!`,
        tone: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setNotice({
        text: err instanceof ApiError ? err.message : 'Không thể chuyển bộ thẻ lúc này.',
        tone: 'error',
      });
    },
  });

  const resetLeechMutation = useMutation({
    mutationFn: (card: SrsCardDto) => srsApi.resetLeech(card.id),
    onSuccess: (updated) => {
      setNotice({
        text: `Đã đặt lại thẻ hay quên "${updated.frontText}" — sẵn sàng học lại ngay!`,
        tone: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setNotice({
        text: err instanceof ApiError ? err.message : 'Không thể đặt lại thẻ Leech lúc này.',
        tone: 'error',
      });
    },
  });

  const toggleSuspendMutation = useMutation({
    mutationFn: (card: SrsCardDto) =>
      srsApi.updateCard(card.id, { isSuspended: !card.isSuspended }),
    onSuccess: (updated) => {
      setNotice({
        text: updated.isSuspended
          ? `Đã tạm dừng thẻ "${updated.frontText}".`
          : `Đã kích hoạt lại thẻ "${updated.frontText}".`,
        tone: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setNotice({
        text: err instanceof ApiError ? err.message : 'Không thể cập nhật trạng thái thẻ.',
        tone: 'error',
      });
    },
  });

  const deleteCardMutation = useMutation({
    mutationFn: (id: string) => srsApi.deleteCard(id),
    onSuccess: (_res, id) => {
      setSelectedCardIds((prev) => prev.filter((item) => item !== id));
      setNotice({ text: 'Đã xóa thẻ khỏi bộ SRS.', tone: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setNotice({
        text: err instanceof ApiError ? err.message : 'Không thể xóa thẻ lúc này.',
        tone: 'error',
      });
    },
  });

  const createCardMutation = useMutation({
    mutationFn: () => {
      const parsedTags = parseTagsInput(tagsInput);
      return srsApi.createCard({
        deckId: createCardDeckId || undefined,
        sourceType: 'custom',
        frontText: frontText.trim(),
        reading: reading.trim() || undefined,
        meaningVi: meaningVi.trim(),
        contextSentence: contextSentence.trim() || undefined,
        tags: parsedTags.length > 0 ? parsedTags : undefined,
      });
    },
    onSuccess: (created) => {
      const targetName = deckById.get(created.deckId)?.name;
      setFrontText('');
      setReading('');
      setMeaningVi('');
      setContextSentence('');
      setTagsInput('');
      setCreateCardError(null);
      createCardDialogRef.current?.close();
      setNotice({
        text: targetName
          ? `Đã tạo thẻ mới "${created.frontText}" trong bộ "${targetName}"!`
          : `Đã tạo thẻ mới "${created.frontText}" thành công!`,
        tone: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setCreateCardError(err instanceof ApiError ? err.message : 'Không thể tạo thẻ mới.');
    },
  });

  const updateCardMutation = useMutation({
    mutationFn: (payload: {
      id: string;
      deckId?: string;
      frontText: string;
      reading: string | null;
      meaningVi: string;
      contextSentence: string | null;
      tags: string[];
    }) =>
      srsApi.updateCard(payload.id, {
        deckId: payload.deckId,
        frontText: payload.frontText,
        reading: payload.reading,
        meaningVi: payload.meaningVi,
        contextSentence: payload.contextSentence,
        tags: payload.tags,
      }),
    onSuccess: (updated) => {
      setEditCardError(null);
      setEditingCard(null);
      editCardDialogRef.current?.close();
      setNotice({
        text: `Đã cập nhật thẻ "${updated.frontText}".`,
        tone: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setEditCardError(err instanceof ApiError ? err.message : 'Không thể cập nhật thẻ.');
    },
  });

  // Modal openers
  function openCreateDeckModal() {
    setNewDeckName('');
    setNewDeckRetention(0.9);
    setOpenDeckAfterCreate(!selectedDeckId);
    setCreateDeckError(null);
    createDeckDialogRef.current?.showModal();
  }

  function openRenameDeckModal(deck: SrsDeckDto) {
    setRenamingDeck(deck);
    setRenameDeckName(deck.name);
    setRenameDeckRetention(normalizeRetentionPreset(deck.requestRetention));
    setRenameDeckError(null);
    renameDeckDialogRef.current?.showModal();
  }

  function openDeleteDeckModal(deck: SrsDeckDto) {
    if (deck.isDefault) return;
    setDeletingDeck(deck);
    setDeleteDeckMode('move');
    setDeleteDeckError(null);
    deleteDeckDialogRef.current?.showModal();
  }

  function openCreateCardModal(presetDeckId?: string) {
    setCreateCardDeckId(presetDeckId || selectedDeckId || defaultDeck?.id || '');
    setCreateCardError(null);
    createCardDialogRef.current?.showModal();
  }

  function openEditCardModal(card: SrsCardDto) {
    setEditingCard(card);
    setEditCardDeckId(card.deckId || defaultDeck?.id || '');
    setEditFrontText(card.frontText);
    setEditReading(card.reading ?? '');
    setEditMeaningVi(card.meaningVi);
    setEditContextSentence(card.contextSentence ?? '');
    setEditTagsInput((card.tags ?? []).join(', '));
    setEditCardError(null);
    editCardDialogRef.current?.showModal();
  }

  // Form submit handlers (all IME-guarded!)
  function handleModalImeKeyDown(e: React.KeyboardEvent<HTMLElement>) {
    if (e.key === 'Enter' && isEventComposing(e)) {
      e.preventDefault();
    }
  }

  function handleCreateDeckSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isComposing) return;
    if (!newDeckName.trim()) {
      setCreateDeckError('Vui lòng nhập tên bộ thẻ.');
      return;
    }
    createDeckMutation.mutate();
  }

  function handleRenameDeckSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isComposing || !renamingDeck) return;
    if (!renameDeckName.trim()) {
      setRenameDeckError('Tên bộ thẻ không được để trống.');
      return;
    }
    updateDeckMutation.mutate({
      id: renamingDeck.id,
      name: renameDeckName.trim(),
      requestRetention: renameDeckRetention,
    });
  }

  function handleDeleteDeckSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!deletingDeck || deletingDeck.isDefault) return;
    deleteDeckMutation.mutate({ deck: deletingDeck, mode: deleteDeckMode });
  }

  function handleCreateCardSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isComposing) return;
    if (!frontText.trim() || !meaningVi.trim()) {
      setCreateCardError('Vui lòng nhập mặt trước (tiếng Nhật) và nghĩa tiếng Việt.');
      return;
    }
    createCardMutation.mutate();
  }

  function handleEditCardSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isComposing || !editingCard) return;
    if (!editFrontText.trim() || !editMeaningVi.trim()) {
      setEditCardError('Vui lòng nhập mặt trước (tiếng Nhật) và nghĩa tiếng Việt.');
      return;
    }
    updateCardMutation.mutate({
      id: editingCard.id,
      deckId: editCardDeckId && editCardDeckId !== editingCard.deckId ? editCardDeckId : undefined,
      frontText: editFrontText.trim(),
      reading: editReading.trim() || null,
      meaningVi: editMeaningVi.trim(),
      contextSentence: editContextSentence.trim() || null,
      tags: parseTagsInput(editTagsInput),
    });
  }

  // Multi-select handlers (View 2)
  function toggleSelectCard(cardId: string) {
    setSelectedCardIds((prev) =>
      prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId],
    );
  }

  function toggleSelectAllVisible() {
    if (allVisibleSelected) {
      setSelectedCardIds([]);
    } else {
      setSelectedCardIds(displayedDeckCards.map((c) => c.id));
    }
  }

  return (
    <div className="min-h-screen overflow-x-clip bg-[#FCF9F0] text-[#1E293B]">
      <AppNavbar dueCountOverride={globalDueNow} />

      <main
        className={`mx-auto w-full max-w-6xl min-w-0 px-4 py-6 sm:px-6 sm:py-8 ${
          effectiveSelectedCardIds.length > 0 ? 'pb-44 sm:pb-28' : ''
        }`}
      >
        {/* Notice Banner */}
        {notice && (
          <div
            className={`mb-5 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border-[1.5px] border-[#1E293B] px-4 py-2.5 text-sm font-bold ${
              notice.tone === 'error'
                ? 'bg-[#FEE2E2] text-[#991B1B]'
                : 'bg-[#D1FAE5] text-[#065F46]'
            }`}
          >
            <span className="flex min-w-0 flex-1 items-start gap-2 sm:items-center">
              {notice.tone === 'error' ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 sm:mt-0" />
              ) : (
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 sm:mt-0" />
              )}
              <span className="break-words">{notice.text}</span>
            </span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="shrink-0 text-xs underline"
            >
              Đóng
            </button>
          </div>
        )}

        {/* ============================================================
            VIEW 1 — KHO BỘ THẺ (Landing View when no ?deckId= in URL)
           ============================================================ */}
        {!selectedDeckId ? (
          <>
            {/* Top Header + Concise KPI Strip */}
            <section className="kf-card kf-shadow mb-6 min-w-0 bg-[#FBF2D5] p-4 sm:p-7">
              <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center md:gap-5">
                <div className="min-w-0">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E293B] bg-[#FACC15] px-3 py-0.5 text-xs font-extrabold">
                    <Brain className="h-3.5 w-3.5 shrink-0" />
                    Hệ thống lặp lại ngắt quãng FSRS-5
                  </span>
                  <h1 className="mt-2.5 break-words text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl">
                    Kho Bộ thẻ Flashcard
                  </h1>
                  <p className="mt-1 text-sm text-[#57534E]">
                    Quản lý từ vựng ngăn nắp theo từng bộ thẻ riêng biệt — ôn tập tập trung với mục tiêu 90% truy hồi ký ức.
                  </p>
                </div>

                <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                  <button
                    type="button"
                    onClick={openCreateDeckModal}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] px-4 py-2.5 text-sm font-extrabold text-[#1E293B] shadow-[3px_3px_0_#1E293B] transition hover:-translate-y-0.5 hover:bg-[#FDE047] active:translate-y-0.5 sm:w-auto"
                  >
                    <FolderPlus className="h-4 w-4 shrink-0" />
                    Tạo bộ thẻ mới
                  </button>
                  <Link
                    href="/srs/review"
                    className="kf-btn-ink inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-extrabold sm:w-auto"
                  >
                    <span>Ôn tất cả đến hạn ({globalDueNow})</span>
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </Link>
                </div>
              </div>

              {/* Concise 4-Metric KPI Strip */}
              <div className="mt-5 grid grid-cols-2 gap-2.5 border-t border-[#E7E0CC] pt-4 sm:mt-6 sm:gap-3 sm:pt-5 lg:grid-cols-4">
                <div className="min-w-0 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 py-2.5 shadow-[2px_2px_0_#1E293B] sm:px-4 sm:py-3">
                  <div className="text-[11px] font-extrabold tracking-wider text-[#57534E] uppercase">
                    Số bộ thẻ
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-xl font-extrabold text-[#1E293B] tabular-nums sm:text-2xl">
                      {decks.length}
                    </span>
                    <span className="text-xs font-bold text-[#57534E]">
                      ({categoryCounts.mine} của tôi)
                    </span>
                  </div>
                </div>

                <div className="min-w-0 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 py-2.5 shadow-[2px_2px_0_#1E293B] sm:px-4 sm:py-3">
                  <div className="text-[11px] font-extrabold tracking-wider text-[#57534E] uppercase">
                    Tổng thẻ
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-xl font-extrabold text-[#1E293B] tabular-nums sm:text-2xl">
                      {totalCardsGlobal}
                    </span>
                    <span className="text-xs font-bold text-[#57534E]">
                      Đã ôn hôm nay: {reviewedToday}
                    </span>
                  </div>
                </div>

                <div className="min-w-0 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 py-2.5 shadow-[2px_2px_0_#1E293B] sm:px-4 sm:py-3">
                  <div className="text-[11px] font-extrabold tracking-wider text-[#57534E] uppercase">
                    Cần ôn hôm nay
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span
                      className={`text-xl font-extrabold tabular-nums sm:text-2xl ${
                        globalDueNow > 0 ? 'text-[#B45309]' : 'text-[#059669]'
                      }`}
                    >
                      {globalDueNow}
                    </span>
                    <span className="text-xs font-bold text-[#57534E]">
                      Ghi nhớ: {retentionLabel}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShowGlobalSearch(true);
                    setGlobalLeechOnly(true);
                  }}
                  className={`min-w-0 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-2.5 text-left shadow-[2px_2px_0_#1E293B] transition hover:-translate-y-0.5 sm:px-4 sm:py-3 ${
                    totalLeechesGlobal > 0
                      ? 'bg-[#FEE2E2]/80 hover:bg-[#FEE2E2]'
                      : 'bg-white hover:bg-[#FEF9E7]'
                  }`}
                >
                  <div className="flex items-center gap-1 text-[11px] font-extrabold tracking-wider text-[#991B1B] uppercase">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Thẻ hay quên</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span
                      className={`text-xl font-extrabold tabular-nums sm:text-2xl ${
                        totalLeechesGlobal > 0 ? 'text-[#DC2626]' : 'text-[#1E293B]'
                      }`}
                    >
                      {totalLeechesGlobal}
                    </span>
                    <span className="text-xs font-bold text-[#991B1B]/80">
                      {totalLeechesGlobal > 0 ? 'Bấm để xem' : 'Rất tốt!'}
                    </span>
                  </div>
                </button>
              </div>
            </section>

            {/* Category Filter Tabs + Deck Search + Optional Global Card Search Toggle */}
            <section className="mb-5 min-w-0 space-y-3">
              <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                {/* Category Filter Tabs */}
                <div
                  role="tablist"
                  aria-label="Lọc bộ thẻ theo nhóm"
                  className="flex flex-wrap items-center gap-1.5 sm:gap-2"
                >
                  {DECK_CATEGORY_TABS.map((tab) => {
                    const active = deckCategoryTab === tab.id;
                    const count = categoryCounts[tab.id];
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setDeckCategoryTab(tab.id)}
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition sm:min-h-0 sm:px-3.5 sm:py-2 ${
                          active
                            ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15]'
                            : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7]'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`rounded-full px-1.5 py-0.2 text-[10px] font-extrabold tabular-nums ${
                            active
                              ? 'bg-[#FACC15] text-[#1E293B]'
                              : 'bg-[#FBF2D5] text-[#57534E]'
                          }`}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Deck Search + Optional Cross-Deck Search Button */}
                <div className="flex w-full min-w-0 flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center lg:w-auto">
                  <div className="relative w-full min-w-0 flex-1 sm:w-60 sm:min-w-[220px] sm:flex-none">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#57534E]" />
                    <input
                      type="search"
                      value={deckSearchText}
                      onChange={(e) => setDeckSearchText(e.target.value)}
                      {...imeProps}
                      placeholder="Tìm bộ thẻ theo tên..."
                      aria-label="Tìm bộ thẻ theo tên"
                      className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white py-2 pr-3 pl-9 text-base font-semibold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:text-xs"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowGlobalSearch((v) => !v)}
                    aria-expanded={showGlobalSearch}
                    className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-2 text-xs font-extrabold transition sm:min-h-0 sm:w-auto ${
                      showGlobalSearch
                        ? 'bg-[#FEF3C7] text-[#92400E] shadow-[2px_2px_0_#1E293B]'
                        : 'bg-white text-[#57534E] hover:bg-[#FEF9E7] hover:text-[#1E293B]'
                    }`}
                  >
                    <Search className="h-3.5 w-3.5 shrink-0" />
                    <span>Tìm thẻ trên tất cả bộ thẻ</span>
                  </button>
                </div>
              </div>

              {/* Optional Cross-Deck Card Search Drawer (ONLY shown when explicitly opened!) */}
              {showGlobalSearch && (
                <div className="kf-card kf-shadow min-w-0 overflow-hidden bg-[#FFFDF7]">
                  <div className="flex flex-col justify-between gap-3 border-b-[1.5px] border-[#1E293B] bg-[#FEF9E7] p-4 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-2">
                      <Search className="h-4 w-4 shrink-0 text-[#92400E]" />
                      <h2 className="text-sm font-extrabold text-[#1E293B]">
                        Tìm thẻ trên tất cả bộ thẻ
                      </h2>
                    </div>

                    <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
                      <div className="relative w-full min-w-0 flex-1 sm:w-72 sm:min-w-[230px] sm:flex-none">
                        <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#57534E]" />
                        <input
                          type="search"
                          value={globalSearchText}
                          onChange={(e) => setGlobalSearchText(e.target.value)}
                          {...imeProps}
                          placeholder="Nhập Kanji, Hiragana hoặc nghĩa..."
                          aria-label="Tìm thẻ trên tất cả bộ thẻ"
                          className="min-h-[40px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white py-1.5 pr-3 pl-8 text-base font-semibold text-[#1E293B] outline-none focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:text-xs"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => setGlobalLeechOnly((v) => !v)}
                        className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl border-[1.25px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition sm:min-h-0 ${
                          globalLeechOnly
                            ? 'bg-[#DC2626] text-white'
                            : 'bg-white text-[#991B1B] hover:bg-[#FEE2E2]'
                        }`}
                      >
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        Chỉ thẻ hay quên
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowGlobalSearch(false);
                          setGlobalSearchText('');
                          setGlobalLeechOnly(false);
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#1E293B]/35 bg-white px-2.5 py-1.5 text-xs font-bold text-[#57534E] hover:border-[#1E293B] hover:text-[#1E293B] sm:min-h-0"
                      >
                        <X className="h-3.5 w-3.5 shrink-0" />
                        Đóng
                      </button>
                    </div>
                  </div>

                  <div className="p-4">
                    {!shouldRunGlobalSearch ? (
                      <p className="py-4 text-center text-xs font-semibold text-[#57534E]">
                        Nhập từ khóa (Kanji, cách đọc, nghĩa tiếng Việt) hoặc bấm{' '}
                        <strong className="text-[#991B1B]">&ldquo;Chỉ thẻ hay quên&rdquo;</strong>{' '}
                        để tra cứu nhanh thẻ trên mọi bộ thẻ.
                      </p>
                    ) : globalCardsQuery.isLoading ? (
                      <p className="py-4 text-center text-xs font-semibold text-[#57534E]">
                        Đang tìm kiếm thẻ trên tất cả bộ thẻ...
                      </p>
                    ) : (globalCardsQuery.data?.cards ?? []).length === 0 ? (
                      <p className="py-4 text-center text-xs font-semibold text-[#57534E]">
                        Không tìm thấy thẻ nào khớp điều kiện tìm kiếm.
                      </p>
                    ) : (
                      <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                        {(globalCardsQuery.data?.cards ?? []).map((card) => {
                          const parentDeck = deckById.get(card.deckId);
                          const st = formatSrsStateLabel(card.state);
                          const isLeechCard = Boolean(card.isLeech || card.lapses >= 8);
                          return (
                            <div
                              key={card.id}
                              className={`flex flex-col justify-between gap-2.5 rounded-xl border-[1.25px] border-[#1E293B] p-3 sm:flex-row sm:items-center ${
                                isLeechCard ? 'bg-[#FFF1F2]' : 'bg-white'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-base font-extrabold text-[#1E293B]">
                                    {card.frontText}
                                  </span>
                                  {card.reading && (
                                    <span className="text-xs font-semibold text-[#92400E]">
                                      ({card.reading})
                                    </span>
                                  )}
                                  <span
                                    className={`rounded-full border px-2 py-0.2 text-[10px] font-extrabold ${st.style}`}
                                  >
                                    {st.label}
                                  </span>
                                  {isLeechCard && (
                                    <span className="inline-flex items-center gap-0.5 rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2 py-0.2 text-[10px] font-extrabold text-[#991B1B]">
                                      <AlertTriangle className="h-2.5 w-2.5" />
                                      Hay quên ({card.lapses})
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 text-xs font-semibold text-[#57534E]">
                                  {card.meaningVi}
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                {parentDeck && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setShowGlobalSearch(false);
                                      navigateToDeck(parentDeck.id);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FBF2D5] px-2.5 py-1 text-[11px] font-extrabold text-[#1E293B] hover:bg-[#FACC15]"
                                  >
                                    <Layers className="h-3 w-3 text-[#92400E]" />
                                    <span className="max-w-[160px] truncate">{parentDeck.name}</span>
                                    <ArrowRight className="h-3 w-3" />
                                  </button>
                                )}
                                {isLeechCard && (
                                  <button
                                    type="button"
                                    onClick={() => resetLeechMutation.mutate(card)}
                                    disabled={resetLeechMutation.isPending}
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FACC15] px-2.5 py-1 text-[11px] font-extrabold text-[#1E293B] hover:bg-[#FDE047]"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    Học lại
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openEditCardModal(card)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#1E293B] bg-white px-2.5 py-1 text-[11px] font-bold text-[#1E293B] hover:bg-[#FEF9E7]"
                                >
                                  <Pencil className="h-3 w-3" />
                                  Sửa
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Deck Cards Grid */}
            <section aria-label="Danh sách Bộ thẻ" className="min-w-0">
              {decksQuery.isLoading ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <div
                      key={i}
                      className="h-56 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white p-5"
                    />
                  ))}
                </div>
              ) : filteredDecks.length === 0 ? (
                <div className="kf-card kf-shadow bg-white p-6 text-center sm:p-10">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FBF2D5]">
                    <Layers className="h-6 w-6 text-[#92400E]" />
                  </div>
                  <h2 className="mt-3 break-words text-lg font-extrabold text-[#1E293B]">
                    {deckSearchText.trim()
                      ? `Không tìm thấy bộ thẻ khớp "${deckSearchText.trim()}"`
                      : 'Chưa có bộ thẻ nào trong nhóm này'}
                  </h2>
                  <p className="mt-1 text-xs font-medium text-[#57534E]">
                    Tạo bộ thẻ riêng theo chủ đề (VD: Từ vựng N2 Công sở, Kanji theo chủ đề) hoặc chuyển sang mục &ldquo;Tất cả&rdquo;.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                    {(deckSearchText.trim() || deckCategoryTab !== 'all') && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeckCategoryTab('all');
                          setDeckSearchText('');
                        }}
                        className="kf-btn-outline min-h-[40px] px-4 py-2 text-xs font-extrabold sm:min-h-0"
                      >
                        Xem tất cả bộ thẻ
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={openCreateDeckModal}
                      className="kf-btn-ink inline-flex min-h-[40px] items-center gap-1.5 px-4 py-2 text-xs font-extrabold sm:min-h-0"
                    >
                      <FolderPlus className="h-3.5 w-3.5" />
                      Tạo bộ thẻ mới
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredDecks.map((deck) => {
                    const badge = formatDeckCategoryBadge(deck);
                    const cardCount = deck.cardCount ?? 0;
                    const dueCount = deck.dueCount ?? 0;
                    const newCount = deck.newCount ?? 0;
                    const learningCount = deck.learningCount ?? 0;
                    const reviewCount = deck.reviewCount ?? 0;
                    const leechCount = deck.leechCount ?? 0;

                    return (
                      <article
                        key={deck.id}
                        className="kf-card kf-shadow flex min-w-0 flex-col justify-between gap-4 bg-white p-4 transition hover:-translate-y-0.5 sm:p-5"
                      >
                        <div className="min-w-0 space-y-3">
                          {/* Card Header: Category Badge + Subtle Rename/Delete Icon Buttons */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${badge.style}`}
                              >
                                {badge.label}
                              </span>
                              <span className="rounded-full border border-[#E7E0CC] bg-[#FCF9F0] px-2 py-0.5 text-[10px] font-bold text-[#57534E]">
                                R={Math.round((deck.requestRetention ?? 0.9) * 100)}%
                              </span>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openRenameDeckModal(deck)}
                                title="Đổi tên & cài đặt bộ thẻ"
                                aria-label={`Đổi tên bộ thẻ ${deck.name}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#1E293B]/25 bg-[#FCF9F0] text-[#57534E] transition hover:border-[#1E293B] hover:bg-[#FEF9E7] hover:text-[#1E293B] sm:h-7 sm:w-7"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openDeleteDeckModal(deck)}
                                disabled={deck.isDefault}
                                title={
                                  deck.isDefault
                                    ? 'Không thể xóa Bộ thẻ mặc định'
                                    : 'Xóa bộ thẻ'
                                }
                                aria-label={`Xóa bộ thẻ ${deck.name}`}
                                className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition sm:h-7 sm:w-7 ${
                                  deck.isDefault
                                    ? 'cursor-not-allowed border-[#E7E0CC] bg-[#FCF9F0] text-[#CBD5E1]'
                                    : 'border-[#DC2626]/30 bg-white text-[#DC2626] hover:border-[#DC2626] hover:bg-[#FEE2E2]'
                                }`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Deck Name */}
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => navigateToDeck(deck.id)}
                              className="line-clamp-2 break-words text-left text-lg font-extrabold tracking-tight text-[#1E293B] hover:underline"
                            >
                              {deck.name}
                            </button>
                          </div>

                          {/* Stat Pills */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-1 text-xs font-extrabold text-[#1E293B] tabular-nums">
                              Tổng {cardCount} thẻ
                            </span>
                            <span
                              className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-extrabold tabular-nums ${
                                dueCount > 0
                                  ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B] shadow-[1.5px_1.5px_0_#1E293B]'
                                  : 'border-[#059669]/35 bg-[#D1FAE5] text-[#065F46]'
                              }`}
                            >
                              {dueCount} cần ôn
                            </span>
                            {leechCount > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-lg border border-[#DC2626] bg-[#FEE2E2] px-2 py-1 text-xs font-extrabold text-[#991B1B] tabular-nums">
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                {leechCount} hay quên
                              </span>
                            )}
                          </div>

                          {/* Mini Progress Bar: Mới / Học / Thuộc */}
                          <DeckMiniProgressBar
                            newCount={newCount}
                            learningCount={learningCount}
                            reviewCount={reviewCount}
                            cardCount={cardCount}
                          />
                        </div>

                        {/* Deck Card Actions */}
                        <div className="grid grid-cols-2 gap-2 border-t border-[#EFE8D5] pt-3.5">
                          <Link
                            href={`/srs/review?deckId=${encodeURIComponent(deck.id)}&focus=1`}
                            className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-2.5 py-2 text-center text-xs font-extrabold leading-tight transition sm:min-h-[38px] sm:px-3 ${
                              dueCount > 0
                                ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15] hover:bg-[#0F172A]'
                                : 'bg-[#1E293B] text-white hover:bg-[#0F172A]'
                            }`}
                          >
                            <span>Ôn bộ này</span>
                            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                          </Link>

                          <button
                            type="button"
                            onClick={() => navigateToDeck(deck.id)}
                            className="kf-btn-outline inline-flex min-h-[44px] items-center justify-center gap-1.5 px-2.5 py-2 text-center text-xs font-extrabold leading-tight sm:min-h-[38px] sm:px-3"
                          >
                            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#92400E]" />
                            <span>Mở danh sách thẻ</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Collapsible Compact FSRS-5 Analytics & 7-Day Forecast */}
            <section className="mt-8 min-w-0">
              <button
                type="button"
                onClick={() => setShowAnalytics((v) => !v)}
                aria-expanded={showAnalytics}
                className="flex min-h-[48px] w-full flex-wrap items-center justify-between gap-2 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FBF2D5]/70 px-4 py-3.5 text-left transition hover:bg-[#FBF2D5] sm:px-5"
              >
                <span className="flex min-w-0 items-center gap-2 text-sm font-extrabold text-[#1E293B]">
                  <BarChart3 className="h-4 w-4 shrink-0 text-[#0369A1]" />
                  <span>Thống kê phân bổ FSRS-5 &amp; Dự báo 7 ngày tới</span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-[#57534E]">
                  {showAnalytics ? 'Thu gọn' : 'Xem biểu đồ'}
                  {showAnalytics ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </span>
              </button>

              {showAnalytics && (
                <div className="mt-4 grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-[1fr_1.35fr]">
                  {/* State Breakdown */}
                  <div className="kf-card kf-shadow min-w-0 p-4 sm:p-6">
                    <h2 className="text-base font-extrabold text-[#1E293B]">
                      Phân bổ trạng thái FSRS-5
                    </h2>
                    <div className="mt-4 space-y-3">
                      {[
                        {
                          label: 'New (Thẻ mới)',
                          value: stateBreakdown.new,
                          color: 'bg-[#38BDF8]',
                        },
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
                          value: totalLeechesGlobal,
                          color: 'bg-[#DC2626]',
                        },
                      ].map((row) => {
                        const total = Math.max(1, totalCardsGlobal);
                        const pct = Math.min(100, Math.round((row.value / total) * 100));
                        return (
                          <div key={row.label}>
                            <div className="mb-1 flex justify-between gap-2 text-xs font-bold">
                              <span className="text-[#1E293B]">{row.label}</span>
                              <span className="shrink-0 text-[#57534E]">{row.value} thẻ</span>
                            </div>
                            <div className="h-2.5 w-full overflow-hidden rounded-full border border-[#1E293B] bg-[#FCF9F0]">
                              <div
                                className={`h-full ${row.color}`}
                                style={{
                                  width: `${row.value > 0 ? Math.max(6, pct) : 0}%`,
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* 7-Day Forecast Bar Chart */}
                  <div className="kf-card kf-shadow min-w-0 p-4 sm:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B]">
                        <BarChart3 className="h-4.5 w-4.5 shrink-0 text-[#0369A1]" />
                        <span>Dự báo khối lượng ôn tập 7 ngày tới</span>
                      </h2>
                      <span className="text-xs font-bold text-[#57534E]">Fuzzing ±5%</span>
                    </div>

                    {forecast.length === 0 ? (
                      <div className="mt-8 text-center text-sm text-[#57534E]">
                        Chưa có lịch dự báo 7 ngày tới. Hãy ôn vài thẻ để kích hoạt lịch FSRS-5!
                      </div>
                    ) : (
                      <div className="mt-6 overflow-x-auto pb-1">
                        <div className="flex h-44 min-w-[280px] items-end justify-between gap-1.5 pt-4 sm:gap-2.5">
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
                              <div
                                key={day.date || idx}
                                className="flex min-w-0 flex-1 flex-col items-center gap-1.5"
                              >
                                <span className="text-xs font-extrabold text-[#1E293B]">{val}</span>
                                <div className="flex h-32 w-full items-end rounded-t-lg border border-dashed border-[#E7E0CC] bg-[#FCF9F0] p-1">
                                  <div
                                    className={`w-full rounded-md border-[1.5px] border-[#1E293B] transition-all ${
                                      idx === 0 ? 'bg-[#FACC15]' : 'bg-[#38BDF8]'
                                    }`}
                                    style={{
                                      height: `${val > 0 ? Math.max(12, heightPct) : 4}%`,
                                    }}
                                  />
                                </div>
                                <span className="whitespace-nowrap text-[10px] font-bold text-[#57534E] sm:text-[11px]">
                                  {shortLabel}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>
          </>
        ) : (
          /* ============================================================
             VIEW 2 — BÊN TRONG 1 BỘ THẺ (/srs?deckId=<id>)
             ============================================================ */
          <>
            {/* Top Breadcrumb */}
            <div className="mb-4 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => navigateToDeck('')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-xs font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition hover:-translate-y-0.5 hover:bg-[#FBF2D5] sm:min-h-0"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                Quay lại danh sách Bộ thẻ
              </button>
            </div>

            {decksQuery.isLoading ? (
              <div className="kf-card kf-shadow mb-6 h-44 animate-pulse bg-[#FBF2D5]/70 p-6" />
            ) : !activeDeck ? (
              <section className="kf-card kf-shadow bg-white p-6 text-center sm:p-8">
                <h1 className="text-xl font-extrabold text-[#1E293B]">
                  Không tìm thấy bộ thẻ này
                </h1>
                <p className="mt-1.5 text-sm text-[#57534E]">
                  Bộ thẻ có thể đã được xóa hoặc đường dẫn không còn hợp lệ.
                </p>
                <button
                  type="button"
                  onClick={() => navigateToDeck('')}
                  className="kf-btn-ink mt-4 inline-flex min-h-[44px] items-center gap-1.5 px-5 py-2.5 text-xs font-extrabold sm:min-h-0"
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                  Quay lại danh sách Bộ thẻ
                </button>
              </section>
            ) : (
              <>
                {/* Focused Deck Header Card */}
                <section className="kf-card kf-shadow mb-6 min-w-0 bg-[#FBF2D5] p-4 sm:p-6">
                  <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-start">
                    <div className="min-w-0 flex-1 space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full border px-3 py-0.5 text-xs font-extrabold ${
                            formatDeckCategoryBadge(activeDeck).style
                          }`}
                        >
                          {formatDeckCategoryBadge(activeDeck).label}
                        </span>
                        <span className="rounded-full border border-[#1E293B]/30 bg-white px-2.5 py-0.5 text-xs font-bold text-[#57534E]">
                          Mục tiêu ghi nhớ: {Math.round((activeDeck.requestRetention ?? 0.9) * 100)}%
                        </span>
                        {(activeDeck.leechCount ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2.5 py-0.5 text-xs font-extrabold text-[#991B1B]">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            {activeDeck.leechCount} thẻ hay quên
                          </span>
                        )}
                      </div>

                      <h1 className="break-words text-xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl">
                        {activeDeck.name}
                      </h1>

                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <span className="rounded-lg border border-[#1E293B]/30 bg-white px-2.5 py-1 text-xs font-extrabold text-[#1E293B] sm:px-3">
                          Tổng {activeDeck.cardCount ?? 0} thẻ
                        </span>
                        <span
                          className={`rounded-lg border px-2.5 py-1 text-xs font-extrabold sm:px-3 ${
                            (activeDeck.dueCount ?? 0) > 0
                              ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B]'
                              : 'border-[#059669]/40 bg-[#D1FAE5] text-[#065F46]'
                          }`}
                        >
                          {activeDeck.dueCount ?? 0} cần ôn
                        </span>
                        <span className="rounded-lg border border-[#1E293B]/20 bg-[#E0F2FE] px-2.5 py-1 text-xs font-bold text-[#075985]">
                          Mới: {activeDeck.newCount ?? 0}
                        </span>
                        <span className="rounded-lg border border-[#1E293B]/20 bg-[#FEF3C7] px-2.5 py-1 text-xs font-bold text-[#92400E]">
                          Đang học: {activeDeck.learningCount ?? 0}
                        </span>
                        <span className="rounded-lg border border-[#1E293B]/20 bg-[#D1FAE5] px-2.5 py-1 text-xs font-bold text-[#065F46]">
                          Ôn tập: {activeDeck.reviewCount ?? 0}
                        </span>
                      </div>
                    </div>

                    <div className="flex w-full flex-wrap items-center gap-2 sm:gap-2.5 lg:w-auto lg:justify-end">
                      <Link
                        href={`/srs/review?deckId=${encodeURIComponent(activeDeck.id)}&focus=1`}
                        className="kf-btn-ink inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-5 py-2.5 text-sm font-extrabold shadow-[3px_3px_0_#FACC15] sm:w-auto"
                      >
                        <span>Ôn ngay bộ này ({activeDeck.dueCount ?? 0})</span>
                        <ArrowRight className="h-4 w-4 shrink-0" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => openCreateCardModal(activeDeck.id)}
                        className="kf-btn-outline inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-extrabold sm:w-auto"
                      >
                        <Plus className="h-4 w-4 shrink-0" />
                        Thêm thẻ vào bộ này
                      </button>
                      <button
                        type="button"
                        onClick={() => openRenameDeckModal(activeDeck)}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border-[1.25px] border-[#1E293B] bg-white px-3 py-2.5 text-xs font-extrabold text-[#1E293B] transition hover:bg-[#FEF9E7] sm:min-h-[40px] sm:flex-none"
                      >
                        <Pencil className="h-3.5 w-3.5 shrink-0" />
                        Đổi tên
                      </button>
                      <button
                        type="button"
                        onClick={() => openDeleteDeckModal(activeDeck)}
                        disabled={activeDeck.isDefault}
                        title={
                          activeDeck.isDefault
                            ? 'Không thể xóa Bộ thẻ mặc định'
                            : 'Xóa bộ thẻ này'
                        }
                        className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border-[1.25px] px-3 py-2.5 text-xs font-extrabold transition sm:min-h-[40px] sm:flex-none ${
                          activeDeck.isDefault
                            ? 'cursor-not-allowed border-[#E7E0CC] bg-white/60 text-[#A8A29E]'
                            : 'border-[#DC2626] bg-white text-[#DC2626] hover:bg-[#FEE2E2]'
                        }`}
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        Xóa bộ
                      </button>
                    </div>
                  </div>
                </section>

                {/* Deck Cards Table/List Section (ONLY cards in THIS deck!) */}
                <section className="kf-card kf-shadow min-w-0 overflow-hidden">
                  <div className="space-y-3 border-b-[1.5px] border-[#1E293B] bg-[#FEF9E7] p-4 sm:p-5">
                    <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                      {/* Inside-deck filter pills */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            ['all', 'Tất cả', activeDeck.cardCount],
                            ['due', 'Cần ôn', activeDeck.dueCount],
                            ['new', 'Mới', activeDeck.newCount],
                            ['learning', 'Đang học', activeDeck.learningCount],
                            ['review', 'Ôn tập', activeDeck.reviewCount],
                            ['leech', 'Hay quên (Leech)', activeDeck.leechCount],
                            ['suspended', 'Tạm dừng', undefined],
                          ] as [DeckCardFilter, string, number | undefined][]
                        ).map(([tabId, label, count]) => {
                          const active = deckCardFilter === tabId;
                          const isLeechTab = tabId === 'leech';
                          return (
                            <button
                              key={tabId}
                              type="button"
                              onClick={() => setDeckCardFilter(tabId)}
                              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition sm:min-h-0 ${
                                active
                                  ? isLeechTab
                                    ? 'bg-[#DC2626] text-white shadow-[2px_2px_0_#1E293B]'
                                    : 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15]'
                                  : isLeechTab && (count ?? 0) > 0
                                    ? 'bg-[#FEE2E2] text-[#991B1B] hover:bg-[#FECACA]'
                                    : 'bg-white text-[#1E293B] hover:bg-[#FBF2D5]'
                              }`}
                            >
                              {isLeechTab && <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
                              <span>{label}</span>
                              {typeof count === 'number' && (
                                <span
                                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-extrabold tabular-nums ${
                                    active
                                      ? isLeechTab
                                        ? 'bg-white text-[#DC2626]'
                                        : 'bg-[#FACC15] text-[#1E293B]'
                                      : isLeechTab && count > 0
                                        ? 'bg-[#DC2626] text-white'
                                        : 'bg-[#FBF2D5] text-[#57534E]'
                                  }`}
                                >
                                  {count}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {/* IME-safe search bar inside deck */}
                      <div className="relative w-full min-w-0 lg:w-72">
                        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#57534E]" />
                        <input
                          type="search"
                          value={deckCardSearch}
                          onChange={(e) => setDeckCardSearch(e.target.value)}
                          {...imeProps}
                          placeholder="Tìm thẻ trong bộ này..."
                          aria-label="Tìm thẻ trong bộ thẻ này"
                          className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white py-2 pr-3 pl-9 text-base font-semibold text-[#1E293B] outline-none focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:text-xs"
                        />
                      </div>
                    </div>

                    {selectedTag && (
                      <div className="flex flex-wrap items-center gap-2 border-t border-[#E7E0CC] pt-2.5">
                        <span className="text-[11px] font-bold text-[#57534E]">
                          Đang lọc theo nhãn:
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedTag('')}
                          className="inline-flex items-center gap-1 rounded-full border border-[#1E293B] bg-[#E0F2FE] px-2.5 py-0.5 text-[11px] font-extrabold text-[#075985] hover:bg-[#BAE6FD]"
                        >
                          <Tag className="h-3 w-3 shrink-0" />
                          <span>#{selectedTag}</span>
                          <X className="h-3 w-3 shrink-0" />
                        </button>
                      </div>
                    )}

                    {deckCardFilter === 'leech' && (
                      <div className="flex items-start gap-2 rounded-xl border border-[#DC2626]/40 bg-[#FEE2E2]/65 px-3.5 py-2.5 text-xs font-semibold text-[#991B1B] sm:items-center">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626] sm:mt-0" />
                        <span>
                          Các thẻ quên từ <strong>8 lần trở lên (Leech)</strong> dễ gây mệt khi ôn.
                          Hãy bổ sung câu ví dụ hoặc bấm{' '}
                          <strong>&ldquo;Học lại thẻ&rdquo;</strong> để đặt lại chu kỳ FSRS-5.
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Mobile Responsive Card List (< md) — Zero horizontal page scroll */}
                  <div className="md:hidden">
                    {displayedDeckCards.length > 0 && (
                      <div className="flex items-center justify-between gap-2 border-b border-[#EFE8D5] bg-[#FCF9F0] px-4 py-2.5">
                        <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-extrabold text-[#57534E]">
                          <input
                            ref={selectAllMobileCheckboxRef}
                            type="checkbox"
                            checked={allVisibleSelected}
                            disabled={displayedDeckCards.length === 0}
                            onChange={toggleSelectAllVisible}
                            aria-label="Chọn tất cả thẻ đang hiển thị"
                            className="h-4 w-4 cursor-pointer rounded border-[#1E293B] accent-[#1E293B]"
                          />
                          <span>Chọn tất cả ({displayedDeckCards.length} thẻ)</span>
                        </label>
                      </div>
                    )}

                    {deckCardsQuery.isLoading ? (
                      <div className="px-4 py-10 text-center text-sm font-semibold text-[#57534E]">
                        Đang tải danh sách thẻ trong bộ...
                      </div>
                    ) : displayedDeckCards.length === 0 ? (
                      <div className="px-4 py-10 text-center">
                        <p className="text-sm font-extrabold text-[#1E293B]">
                          {deckCardFilter === 'all' && !deckCardSearch.trim() && !selectedTag
                            ? 'Bộ thẻ này chưa có thẻ nào.'
                            : 'Không có thẻ nào khớp bộ lọc hiện tại.'}
                        </p>
                        <p className="mt-1 text-xs text-[#57534E]">
                          {deckCardFilter === 'all' && !deckCardSearch.trim() && !selectedTag
                            ? 'Hãy thêm thẻ mới trực tiếp vào bộ này hoặc chuyển thẻ từ bộ khác sang.'
                            : 'Thử chọn bộ lọc khác hoặc xóa từ khóa tìm kiếm.'}
                        </p>
                        {deckCardFilter === 'all' && !deckCardSearch.trim() && !selectedTag ? (
                          <button
                            type="button"
                            onClick={() => openCreateCardModal(activeDeck.id)}
                            className="kf-btn-ink mt-3 inline-flex min-h-[44px] items-center gap-1.5 px-4 py-2 text-xs font-extrabold"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Thêm thẻ đầu tiên vào bộ này
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setDeckCardFilter('all');
                              setDeckCardSearch('');
                              setSelectedTag('');
                            }}
                            className="kf-btn-outline mt-3 min-h-[40px] px-4 py-1.5 text-xs font-extrabold"
                          >
                            Đặt lại bộ lọc
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="divide-y divide-[#EFE8D5]">
                        {displayedDeckCards.map((card) => {
                          const st = formatSrsStateLabel(card.state);
                          const srcBadge = formatCardSourceBadge(card.sourceType);
                          const cardTags = card.tags ?? [];
                          const isLeechCard = Boolean(card.isLeech || card.lapses >= 8);
                          const isChecked = effectiveSelectedCardIds.includes(card.id);

                          return (
                            <article
                              key={card.id}
                              className={`min-w-0 p-4 transition-colors ${
                                isLeechCard ? 'border-l-4 border-l-[#DC2626]' : ''
                              } ${
                                isChecked
                                  ? 'bg-[#FEF9E7]'
                                  : isLeechCard
                                    ? 'bg-[#FFF1F2]/75'
                                    : 'bg-white'
                              } ${card.isSuspended ? 'opacity-65' : ''}`}
                            >
                              <div className="flex items-start gap-3">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleSelectCard(card.id)}
                                  aria-label={`Chọn thẻ ${card.frontText}`}
                                  className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-[#1E293B] accent-[#1E293B]"
                                />
                                <div className="min-w-0 flex-1 space-y-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="break-words text-base font-extrabold text-[#1E293B]">
                                      {card.frontText}
                                    </span>
                                    {card.reading && (
                                      <span className="break-words text-xs font-semibold text-[#92400E]">
                                        ({card.reading})
                                      </span>
                                    )}
                                    <span
                                      className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${st.style}`}
                                    >
                                      {st.label}
                                    </span>
                                    {isLeechCard && (
                                      <span className="inline-flex items-center gap-1 rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-extrabold text-[#991B1B]">
                                        <AlertTriangle className="h-3 w-3 shrink-0" />
                                        Leech · {card.lapses} lần quên
                                      </span>
                                    )}
                                  </div>

                                  <div className="break-words text-sm font-semibold text-[#1E293B]">
                                    {card.meaningVi}
                                  </div>

                                  {card.contextSentence && (
                                    <div className="line-clamp-2 break-words text-xs text-[#57534E]">
                                      {card.contextSentence}
                                    </div>
                                  )}

                                  <div className="flex flex-wrap items-center gap-1.5">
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
                                        className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10px] font-bold transition ${
                                          selectedTag === tag
                                            ? 'border-[#1E293B] bg-[#1E293B] text-white'
                                            : 'border-[#1E293B]/25 bg-[#FCF9F0] text-[#57534E]'
                                        }`}
                                      >
                                        <Tag className="h-2.5 w-2.5 shrink-0" />
                                        {tag}
                                      </button>
                                    ))}
                                    {cardTags.length > 4 && (
                                      <span className="text-[10px] font-bold text-[#57534E]">
                                        +{cardTags.length - 4}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#57534E]">
                                    <span>
                                      S={card.stability.toFixed(1)} · Reps={card.reps}
                                    </span>
                                    <span className="font-bold text-[#1E293B]">
                                      {card.isSuspended
                                        ? 'Đã tạm dừng'
                                        : formatRelativeDue(card.due)}
                                    </span>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                    {isLeechCard && (
                                      <button
                                        type="button"
                                        onClick={() => resetLeechMutation.mutate(card)}
                                        disabled={resetLeechMutation.isPending}
                                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FACC15] px-2.5 py-1 text-xs font-extrabold text-[#1E293B] shadow-[1.5px_1.5px_0_#1E293B] hover:bg-[#FDE047] disabled:opacity-60"
                                      >
                                        <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                                        Học lại thẻ
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => openEditCardModal(card)}
                                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FEF9E7] px-2.5 py-1 text-xs font-bold text-[#1E293B] hover:bg-[#FACC15]"
                                    >
                                      <Pencil className="h-3.5 w-3.5 shrink-0" />
                                      Sửa
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => toggleSuspendMutation.mutate(card)}
                                      disabled={toggleSuspendMutation.isPending}
                                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#1E293B] bg-white px-2.5 py-1 text-xs font-bold text-[#1E293B] hover:bg-[#FBF2D5]"
                                    >
                                      {card.isSuspended ? (
                                        <>
                                          <PlayCircle className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
                                          Mở lại
                                        </>
                                      ) : (
                                        <>
                                          <PauseCircle className="h-3.5 w-3.5 shrink-0 text-[#B45309]" />
                                          Tạm dừng
                                        </>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => deleteCardMutation.mutate(card.id)}
                                      disabled={deleteCardMutation.isPending}
                                      aria-label={`Xóa thẻ ${card.frontText}`}
                                      className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-[#DC2626]/40 bg-white text-[#DC2626] hover:bg-[#FEE2E2]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Desktop/Tablet Card Table (md+) */}
                  <div className="hidden min-w-0 overflow-x-auto md:block">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[#EFE8D5] bg-[#FCF9F0] text-xs font-extrabold tracking-wider text-[#57534E] uppercase">
                        <tr>
                          <th className="w-11 px-4 py-3 text-center">
                            <input
                              ref={selectAllCheckboxRef}
                              type="checkbox"
                              checked={allVisibleSelected}
                              disabled={displayedDeckCards.length === 0}
                              onChange={toggleSelectAllVisible}
                              aria-label="Chọn tất cả thẻ đang hiển thị"
                              className="h-4 w-4 cursor-pointer rounded border-[#1E293B] accent-[#1E293B]"
                            />
                          </th>
                          <th className="px-4 py-3">Thẻ tiếng Nhật</th>
                          <th className="px-4 py-3">Nghĩa tiếng Việt</th>
                          <th className="px-4 py-3">Trạng thái</th>
                          <th className="px-4 py-3">Lịch ôn kế tiếp</th>
                          <th className="px-4 py-3 text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFE8D5]">
                        {deckCardsQuery.isLoading ? (
                          <tr>
                            <td
                              colSpan={6}
                              className="px-5 py-10 text-center text-sm font-semibold text-[#57534E]"
                            >
                              Đang tải danh sách thẻ trong bộ...
                            </td>
                          </tr>
                        ) : displayedDeckCards.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-5 py-10 text-center">
                              <p className="text-sm font-extrabold text-[#1E293B]">
                                {deckCardFilter === 'all' && !deckCardSearch.trim() && !selectedTag
                                  ? 'Bộ thẻ này chưa có thẻ nào.'
                                  : 'Không có thẻ nào khớp bộ lọc hiện tại.'}
                              </p>
                              <p className="mt-1 text-xs text-[#57534E]">
                                {deckCardFilter === 'all' && !deckCardSearch.trim() && !selectedTag
                                  ? 'Hãy thêm thẻ mới trực tiếp vào bộ này hoặc chuyển thẻ từ bộ khác sang.'
                                  : 'Thử chọn bộ lọc khác hoặc xóa từ khóa tìm kiếm.'}
                              </p>
                              {deckCardFilter === 'all' && !deckCardSearch.trim() && !selectedTag ? (
                                <button
                                  type="button"
                                  onClick={() => openCreateCardModal(activeDeck.id)}
                                  className="kf-btn-ink mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                  Thêm thẻ đầu tiên vào bộ này
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeckCardFilter('all');
                                    setDeckCardSearch('');
                                    setSelectedTag('');
                                  }}
                                  className="kf-btn-outline mt-3 px-4 py-1.5 text-xs font-extrabold"
                                >
                                  Đặt lại bộ lọc
                                </button>
                              )}
                            </td>
                          </tr>
                        ) : (
                          displayedDeckCards.map((card) => {
                            const st = formatSrsStateLabel(card.state);
                            const srcBadge = formatCardSourceBadge(card.sourceType);
                            const cardTags = card.tags ?? [];
                            const isLeechCard = Boolean(card.isLeech || card.lapses >= 8);
                            const isChecked = effectiveSelectedCardIds.includes(card.id);

                            return (
                              <tr
                                key={card.id}
                                className={`transition-colors ${
                                  isChecked
                                    ? 'bg-[#FEF9E7]'
                                    : isLeechCard
                                      ? 'bg-[#FFF1F2]/75 hover:bg-[#FFE4E6]/65'
                                      : 'hover:bg-[#FCF9F0]/70'
                                } ${card.isSuspended ? 'opacity-65' : ''}`}
                              >
                                <td
                                  className={`px-4 py-3.5 text-center align-top ${
                                    isLeechCard ? 'border-l-4 border-l-[#DC2626]' : ''
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => toggleSelectCard(card.id)}
                                    aria-label={`Chọn thẻ ${card.frontText}`}
                                    className="mt-1 h-4 w-4 cursor-pointer rounded border-[#1E293B] accent-[#1E293B]"
                                  />
                                </td>
                                <td className="px-4 py-3.5 align-top">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-base font-extrabold text-[#1E293B]">
                                      {card.frontText}
                                    </span>
                                    {isLeechCard && (
                                      <span className="inline-flex items-center gap-1 rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-extrabold text-[#991B1B]">
                                        <AlertTriangle className="h-3 w-3" />
                                        Leech · {card.lapses} lần quên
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
                                        title={`Lọc theo nhãn #${tag}`}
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
                                  <div className="font-semibold text-[#1E293B]">
                                    {card.meaningVi}
                                  </div>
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
                                  <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                    {isLeechCard && (
                                      <button
                                        type="button"
                                        onClick={() => resetLeechMutation.mutate(card)}
                                        disabled={resetLeechMutation.isPending}
                                        title="Đặt lại trạng thái Leech và học lại thẻ từ đầu"
                                        className="inline-flex items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FACC15] px-2.5 py-1 text-xs font-extrabold text-[#1E293B] shadow-[1.5px_1.5px_0_#1E293B] hover:bg-[#FDE047] disabled:opacity-60"
                                      >
                                        <RotateCcw className="h-3.5 w-3.5" />
                                        Học lại thẻ
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => openEditCardModal(card)}
                                      title="Chỉnh sửa thẻ hoặc đổi bộ thẻ"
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
                                      aria-label={`Xóa thẻ ${card.frontText}`}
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

                {/* Floating Bulk Move Bar (appears when 1+ cards selected) */}
                {effectiveSelectedCardIds.length > 0 && (
                  <div
                    role="region"
                    aria-label="Thanh chuyển bộ thẻ hàng loạt"
                    className="fixed right-3 bottom-3 left-3 z-40 mx-auto mb-[env(safe-area-inset-bottom)] max-w-[46rem] rounded-2xl border-2 border-[#1E293B] bg-[#1E293B] px-3.5 py-3 text-white shadow-[4px_4px_0_#FACC15] sm:right-auto sm:bottom-5 sm:left-1/2 sm:w-[min(95vw,46rem)] sm:-translate-x-1/2 sm:px-4"
                  >
                    <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                      <div className="flex items-center justify-between gap-2.5 sm:justify-start">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FACC15] px-3 py-1 text-xs font-extrabold text-[#1E293B]">
                          <FolderInput className="h-3.5 w-3.5 shrink-0" />
                          Đã chọn {effectiveSelectedCardIds.length} thẻ
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedCardIds([])}
                          className="text-xs font-bold text-[#CBD5E1] underline hover:text-white"
                        >
                          Bỏ chọn
                        </button>
                      </div>

                      {otherDecks.length > 0 ? (
                        <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                          <label
                            htmlFor="bulkTargetDeck"
                            className="text-xs font-bold text-[#E2E8F0]"
                          >
                            Chuyển sang bộ:
                          </label>
                          <select
                            id="bulkTargetDeck"
                            value={effectiveBulkTargetDeckId}
                            onChange={(e) => setBulkTargetDeckId(e.target.value)}
                            className="min-h-[40px] w-full min-w-0 max-w-full rounded-xl border border-[#FACC15] bg-white px-3 py-1.5 text-base font-extrabold text-[#1E293B] outline-none focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:w-auto sm:max-w-[220px] sm:text-xs"
                          >
                            {otherDecks.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name} ({d.cardCount ?? 0})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={!effectiveBulkTargetDeckId || moveCardsMutation.isPending}
                            onClick={() =>
                              moveCardsMutation.mutate({
                                cardIds: effectiveSelectedCardIds,
                                targetDeckId: effectiveBulkTargetDeckId,
                              })
                            }
                            className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#1E293B] bg-[#FACC15] px-4 py-1.5 text-xs font-extrabold text-[#1E293B] transition hover:bg-[#FDE047] disabled:opacity-60 sm:min-h-0 sm:w-auto"
                          >
                            {moveCardsMutation.isPending ? 'Đang chuyển...' : 'Chuyển bộ thẻ'}
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs text-[#CBD5E1]">
                            Chưa có bộ thẻ khác để chuyển.
                          </span>
                          <button
                            type="button"
                            onClick={openCreateDeckModal}
                            className="min-h-[38px] rounded-lg bg-[#FACC15] px-3 py-1.5 text-xs font-extrabold text-[#1E293B] hover:bg-[#FDE047] sm:min-h-0"
                          >
                            + Tạo bộ thẻ mới
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </main>

      {/* ============================================================
          NATIVE <dialog closedby="any"> MODALS (Safari fallback + IME Guard)
         ============================================================ */}

      {/* 1. Create Deck Modal */}
      <dialog
        ref={createDeckDialogRef}
        onClick={handleDialogBackdropClick}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="m-auto max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-md overflow-y-auto rounded-2xl border-2 border-[#1E293B] bg-[#FCF9F0] p-0 text-[#1E293B] shadow-[6px_6px_0_#1E293B] backdrop:bg-[#1E293B]/45 sm:w-full"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2">
            <FolderPlus className="h-4.5 w-4.5 shrink-0 text-[#92400E]" />
            <h2 className="truncate text-base font-extrabold text-[#1E293B] sm:text-lg">
              Tạo bộ thẻ mới
            </h2>
          </div>
          <button
            type="button"
            onClick={() => createDeckDialogRef.current?.close()}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FEE2E2] sm:h-7 sm:w-7"
            aria-label="Đóng hộp thoại tạo bộ thẻ"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleCreateDeckSubmit} className="space-y-4 p-4 sm:p-6">
          {createDeckError && (
            <div className="rounded-xl border border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B]">
              {createDeckError}
            </div>
          )}

          <div>
            <label htmlFor="newDeckName" className="mb-1 block text-xs font-extrabold text-[#1E293B]">
              Tên bộ thẻ *
            </label>
            <input
              id="newDeckName"
              type="text"
              required
              maxLength={120}
              value={newDeckName}
              onChange={(e) => setNewDeckName(e.target.value)}
              onKeyDown={handleModalImeKeyDown}
              {...imeProps}
              placeholder="VD: Từ vựng N2 Công sở, Kanji Kinh tế..."
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-bold outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
            />
          </div>

          <fieldset>
            <legend className="mb-1.5 block text-xs font-extrabold text-[#1E293B]">
              Mục tiêu xác suất ghi nhớ (FSRS Retention)
            </legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {RETENTION_OPTIONS.map((opt) => {
                const selected = newDeckRetention === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setNewDeckRetention(opt.value)}
                    className={`rounded-xl border-[1.5px] border-[#1E293B] p-2.5 text-left transition ${
                      selected
                        ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15]'
                        : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7]'
                    }`}
                  >
                    <div className="text-xs font-extrabold">{opt.label}</div>
                    <div
                      className={`mt-0.5 text-[10px] font-semibold ${
                        selected ? 'text-[#CBD5E1]' : 'text-[#57534E]'
                      }`}
                    >
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#57534E]">
            <input
              type="checkbox"
              checked={openDeckAfterCreate}
              onChange={(e) => setOpenDeckAfterCreate(e.target.checked)}
              className="h-4 w-4 rounded border-[#1E293B] accent-[#1E293B]"
            />
            Mở bộ thẻ ngay sau khi tạo
          </label>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end sm:gap-2.5">
            <button
              type="button"
              onClick={() => createDeckDialogRef.current?.close()}
              className="kf-btn-outline min-h-[44px] w-full px-4 py-2 text-xs font-bold sm:min-h-[38px] sm:w-auto"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={createDeckMutation.isPending}
              className="kf-btn-ink min-h-[44px] w-full px-5 py-2 text-xs font-extrabold disabled:opacity-60 sm:min-h-[38px] sm:w-auto"
            >
              {createDeckMutation.isPending ? 'Đang tạo...' : 'Tạo bộ thẻ'}
            </button>
          </div>
        </form>
      </dialog>

      {/* 2. Rename / Settings Deck Modal */}
      <dialog
        ref={renameDeckDialogRef}
        onClick={handleDialogBackdropClick}
        onClose={() => setRenamingDeck(null)}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="m-auto max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-md overflow-y-auto rounded-2xl border-2 border-[#1E293B] bg-[#FCF9F0] p-0 text-[#1E293B] shadow-[6px_6px_0_#1E293B] backdrop:bg-[#1E293B]/45 sm:w-full"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2">
            <Pencil className="h-4 w-4 shrink-0 text-[#92400E]" />
            <h2 className="truncate text-base font-extrabold text-[#1E293B] sm:text-lg">
              Đổi tên bộ thẻ
            </h2>
          </div>
          <button
            type="button"
            onClick={() => renameDeckDialogRef.current?.close()}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FEE2E2] sm:h-7 sm:w-7"
            aria-label="Đóng hộp thoại đổi tên bộ thẻ"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleRenameDeckSubmit} className="space-y-4 p-4 sm:p-6">
          {renameDeckError && (
            <div className="rounded-xl border border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B]">
              {renameDeckError}
            </div>
          )}

          <div>
            <label
              htmlFor="renameDeckName"
              className="mb-1 block text-xs font-extrabold text-[#1E293B]"
            >
              Tên bộ thẻ mới *
            </label>
            <input
              id="renameDeckName"
              type="text"
              required
              maxLength={120}
              value={renameDeckName}
              onChange={(e) => setRenameDeckName(e.target.value)}
              onKeyDown={handleModalImeKeyDown}
              {...imeProps}
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-bold outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
            />
          </div>

          <fieldset>
            <legend className="mb-1.5 block text-xs font-extrabold text-[#1E293B]">
              Mục tiêu xác suất ghi nhớ (FSRS Retention)
            </legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {RETENTION_OPTIONS.map((opt) => {
                const selected = renameDeckRetention === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setRenameDeckRetention(opt.value)}
                    className={`rounded-xl border-[1.5px] border-[#1E293B] p-2.5 text-left transition ${
                      selected
                        ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15]'
                        : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7]'
                    }`}
                  >
                    <div className="text-xs font-extrabold">{opt.label}</div>
                    <div
                      className={`mt-0.5 text-[10px] font-semibold ${
                        selected ? 'text-[#CBD5E1]' : 'text-[#57534E]'
                      }`}
                    >
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end sm:gap-2.5">
            <button
              type="button"
              onClick={() => renameDeckDialogRef.current?.close()}
              className="kf-btn-outline min-h-[44px] w-full px-4 py-2 text-xs font-bold sm:min-h-[38px] sm:w-auto"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={updateDeckMutation.isPending}
              className="kf-btn-ink min-h-[44px] w-full px-5 py-2 text-xs font-extrabold disabled:opacity-60 sm:min-h-[38px] sm:w-auto"
            >
              {updateDeckMutation.isPending ? 'Đang lưu...' : 'Lưu thay đổi'}
            </button>
          </div>
        </form>
      </dialog>

      {/* 3. Delete Deck Modal */}
      <dialog
        ref={deleteDeckDialogRef}
        onClick={handleDialogBackdropClick}
        onClose={() => setDeletingDeck(null)}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="m-auto max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-md overflow-y-auto rounded-2xl border-2 border-[#1E293B] bg-[#FCF9F0] p-0 text-[#1E293B] shadow-[6px_6px_0_#1E293B] backdrop:bg-[#1E293B]/45 sm:w-full"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b-[1.5px] border-[#1E293B] bg-[#FEE2E2] px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2">
            <Trash2 className="h-4.5 w-4.5 shrink-0 text-[#DC2626]" />
            <h2 className="truncate text-base font-extrabold text-[#991B1B] sm:text-lg">
              Xóa bộ thẻ
            </h2>
          </div>
          <button
            type="button"
            onClick={() => deleteDeckDialogRef.current?.close()}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FEE2E2] sm:h-7 sm:w-7"
            aria-label="Đóng hộp thoại xóa bộ thẻ"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleDeleteDeckSubmit} className="space-y-4 p-4 sm:p-6">
          {deleteDeckError && (
            <div className="rounded-xl border border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B]">
              {deleteDeckError}
            </div>
          )}

          <p className="break-words text-sm font-semibold text-[#1E293B]">
            Bạn sắp xóa bộ thẻ{' '}
            <strong className="font-extrabold">&ldquo;{deletingDeck?.name}&rdquo;</strong>{' '}
            (hiện có{' '}
            <strong className="font-extrabold">{deletingDeck?.cardCount ?? 0} thẻ</strong>).
            Vui lòng chọn cách xử lý các thẻ bên trong:
          </p>

          <fieldset className="space-y-2.5">
            <legend className="sr-only">Tùy chọn xử lý thẻ khi xóa bộ thẻ</legend>

            <label
              className={`flex cursor-pointer items-start gap-3 rounded-xl border-[1.5px] p-3.5 transition ${
                deleteDeckMode === 'move'
                  ? 'border-[#1E293B] bg-[#FEF9E7] shadow-[2px_2px_0_#1E293B]'
                  : 'border-[#E7E0CC] bg-white hover:border-[#1E293B]/50'
              }`}
            >
              <input
                type="radio"
                name="deleteDeckMode"
                value="move"
                checked={deleteDeckMode === 'move'}
                onChange={() => setDeleteDeckMode('move')}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#1E293B]"
              />
              <div>
                <div className="text-xs font-extrabold text-[#1E293B]">
                  Chuyển toàn bộ thẻ về Bộ thẻ mặc định rồi xóa bộ
                </div>
                <div className="mt-0.5 text-[11px] font-medium text-[#57534E]">
                  Khuyên dùng — giữ nguyên toàn bộ thẻ và lịch sử ôn tập FSRS-5 của bạn.
                </div>
              </div>
            </label>

            <label
              className={`flex cursor-pointer items-start gap-3 rounded-xl border-[1.5px] p-3.5 transition ${
                deleteDeckMode === 'delete_cards'
                  ? 'border-[#DC2626] bg-[#FEE2E2]/80 shadow-[2px_2px_0_#DC2626]'
                  : 'border-[#E7E0CC] bg-white hover:border-[#DC2626]/50'
              }`}
            >
              <input
                type="radio"
                name="deleteDeckMode"
                value="delete_cards"
                checked={deleteDeckMode === 'delete_cards'}
                onChange={() => setDeleteDeckMode('delete_cards')}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#DC2626]"
              />
              <div>
                <div className="text-xs font-extrabold text-[#991B1B]">
                  Xóa luôn cả thẻ trong bộ
                </div>
                <div className="mt-0.5 text-[11px] font-medium text-[#991B1B]/80">
                  Hành động này không thể hoàn tác — toàn bộ {deletingDeck?.cardCount ?? 0} thẻ trong
                  bộ sẽ bị xóa vĩnh viễn.
                </div>
              </div>
            </label>
          </fieldset>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end sm:gap-2.5">
            <button
              type="button"
              onClick={() => deleteDeckDialogRef.current?.close()}
              className="kf-btn-outline min-h-[44px] w-full px-4 py-2 text-xs font-bold sm:min-h-[38px] sm:w-auto"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={deleteDeckMutation.isPending}
              className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#DC2626] px-5 py-2 text-xs font-extrabold text-white shadow-[2px_2px_0_#1E293B] transition hover:bg-[#B91C1C] disabled:opacity-60 sm:min-h-[38px] sm:w-auto"
            >
              {deleteDeckMutation.isPending ? 'Đang xóa...' : 'Xác nhận xóa bộ thẻ'}
            </button>
          </div>
        </form>
      </dialog>

      {/* 4. Create Card Modal (with Deck <select> + IME Guard) */}
      <dialog
        ref={createCardDialogRef}
        onClick={handleDialogBackdropClick}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="m-auto max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-lg overflow-y-auto rounded-2xl border-2 border-[#1E293B] bg-[#FCF9F0] p-0 text-[#1E293B] shadow-[6px_6px_0_#1E293B] backdrop:bg-[#1E293B]/45 sm:w-full"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-4 py-3.5 sm:px-6 sm:py-4">
          <h2 className="truncate text-base font-extrabold text-[#1E293B] sm:text-lg">
            Tạo thẻ Flashcard FSRS mới
          </h2>
          <button
            type="button"
            onClick={() => createCardDialogRef.current?.close()}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FEE2E2] sm:h-7 sm:w-7"
            aria-label="Đóng hộp thoại tạo thẻ"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleCreateCardSubmit} className="space-y-4 p-4 sm:p-6">
          {createCardError && (
            <div className="rounded-xl border border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B]">
              {createCardError}
            </div>
          )}

          <div>
            <label
              htmlFor="createCardDeck"
              className="mb-1 block text-xs font-extrabold text-[#1E293B]"
            >
              Bộ thẻ
            </label>
            <select
              id="createCardDeck"
              value={createCardDeckId}
              onChange={(e) => setCreateCardDeckId(e.target.value)}
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-bold text-[#1E293B] outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
            >
              {decks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.cardCount ?? 0} thẻ)
                </option>
              ))}
            </select>
          </div>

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
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-bold outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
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
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-medium outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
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
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-medium outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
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
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-base font-medium outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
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
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-base font-medium outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
            />
          </div>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end sm:gap-2.5">
            <button
              type="button"
              onClick={() => createCardDialogRef.current?.close()}
              className="kf-btn-outline min-h-[44px] w-full px-4 py-2 text-xs font-bold sm:min-h-[38px] sm:w-auto"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={createCardMutation.isPending}
              className="kf-btn-ink min-h-[44px] w-full px-5 py-2 text-xs font-extrabold disabled:opacity-60 sm:min-h-[38px] sm:w-auto"
            >
              {createCardMutation.isPending ? 'Đang lưu...' : 'Lưu vào bộ thẻ'}
            </button>
          </div>
        </form>
      </dialog>

      {/* 5. Edit Card Modal (with Deck <select> + IME Guard) */}
      <dialog
        ref={editCardDialogRef}
        onClick={handleDialogBackdropClick}
        onClose={() => setEditingCard(null)}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="m-auto max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-lg overflow-y-auto rounded-2xl border-2 border-[#1E293B] bg-[#FCF9F0] p-0 text-[#1E293B] shadow-[6px_6px_0_#1E293B] backdrop:bg-[#1E293B]/45 sm:w-full"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2">
            <Pencil className="h-4 w-4 shrink-0 text-[#92400E]" />
            <h2 className="truncate text-base font-extrabold text-[#1E293B] sm:text-lg">
              Chỉnh sửa thẻ Flashcard
            </h2>
          </div>
          <button
            type="button"
            onClick={() => editCardDialogRef.current?.close()}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FEE2E2] sm:h-7 sm:w-7"
            aria-label="Đóng hộp thoại chỉnh sửa thẻ"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleEditCardSubmit} className="space-y-4 p-4 sm:p-6">
          {editCardError && (
            <div className="rounded-xl border border-[#DC2626] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-bold text-[#991B1B]">
              {editCardError}
            </div>
          )}

          <div>
            <label
              htmlFor="editCardDeck"
              className="mb-1 block text-xs font-extrabold text-[#1E293B]"
            >
              Bộ thẻ
            </label>
            <select
              id="editCardDeck"
              value={editCardDeckId}
              onChange={(e) => setEditCardDeckId(e.target.value)}
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-bold text-[#1E293B] outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
            >
              {decks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.cardCount ?? 0} thẻ)
                </option>
              ))}
            </select>
          </div>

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
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-bold outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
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
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-medium outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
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
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2.5 text-base font-medium outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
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
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-base font-medium outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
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
              className="w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-base font-medium outline-none focus:ring-2 focus:ring-[#FACC15] sm:text-sm"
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

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end sm:gap-2.5">
            <button
              type="button"
              onClick={() => editCardDialogRef.current?.close()}
              className="kf-btn-outline min-h-[44px] w-full px-4 py-2 text-xs font-bold sm:min-h-[38px] sm:w-auto"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={updateCardMutation.isPending}
              className="kf-btn-ink min-h-[44px] w-full px-5 py-2 text-xs font-extrabold disabled:opacity-60 sm:min-h-[38px] sm:w-auto"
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
            Đang tải kho bộ thẻ FSRS-5...
          </div>
        }
      >
        <SrsDashboardContent />
      </Suspense>
    </RequireAuth>
  );
}
