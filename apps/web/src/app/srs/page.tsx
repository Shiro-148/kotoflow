'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  memo,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Brain,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  FolderPlus,
  Layers,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { RequireAuth } from '@/components/auth-provider';
import { PaginationBar } from '@/components/pagination-bar';
import type { DeckCardFilter } from '@/components/srs/srs-card-list';
import type {
  SrsDeckDialogsHandle,
  SrsNoticePayload,
} from '@/components/srs/srs-deck-dialogs';
import { formatSrsStateLabel } from '@/components/ui-helpers';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { ApiError, srsApi } from '@/lib/api';
import type { SrsCardDto, SrsDeckDto, SrsForecastDay } from '@/lib/types';

const DECK_PAGE_SIZE_OPTIONS = [12, 24];
const EMPTY_DECKS: SrsDeckDto[] = [];
const EMPTY_CARDS: SrsCardDto[] = [];
const EMPTY_FORECAST: SrsForecastDay[] = [];

type PendingDialogAction =
  | { type: 'createDeck' }
  | { type: 'renameDeck'; deck: SrsDeckDto }
  | { type: 'deleteDeck'; deck: SrsDeckDto }
  | { type: 'createCard'; presetDeckId?: string }
  | { type: 'editCard'; card: SrsCardDto };

interface LazySrsDeckDialogsProps {
  dialogsRef: MutableRefObject<SrsDeckDialogsHandle | null>;
  onReady: () => void;
  decks: SrsDeckDto[];
  selectedDeckId: string;
  defaultDeckId: string;
  onNotice: (notice: SrsNoticePayload) => void;
  onNavigateToDeck: (deckId: string) => void;
}

const DynamicSrsCardList = dynamic(
  () => import('@/components/srs/srs-card-list').then((m) => m.SrsCardList),
  {
    ssr: false,
    loading: () => (
      <div className="space-y-2.5 p-4 sm:p-5">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-xl bg-[#FCF9F0] dark:bg-[#26221E]" />
        ))}
      </div>
    ),
  },
);

const LazySrsDeckDialogs = dynamic<LazySrsDeckDialogsProps>(
  () =>
    import('@/components/srs/srs-deck-dialogs').then((mod) => {
      const Inner = mod.SrsDeckDialogs;
      function SrsDeckDialogsBridge({
        dialogsRef,
        onReady,
        ...props
      }: LazySrsDeckDialogsProps) {
        const readyCalledRef = useRef(false);
        const handleRef = useCallback(
          (instance: SrsDeckDialogsHandle | null) => {
            dialogsRef.current = instance;
            if (instance && !readyCalledRef.current) {
              readyCalledRef.current = true;
              onReady();
            }
          },
          [dialogsRef, onReady],
        );
        return <Inner ref={handleRef} {...props} />;
      }
      return SrsDeckDialogsBridge;
    }),
  { ssr: false },
);

const DynamicSrsBulkMoveBar = dynamic(
  () => import('@/components/srs/srs-deck-dialogs').then((m) => m.SrsBulkMoveBar),
  { ssr: false },
);

type DeckCategoryTab = 'all' | 'mine' | 'exam' | 'lesson' | 'other';

const DECK_CATEGORY_TABS: readonly { id: DeckCategoryTab; label: string }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'mine', label: 'Bộ thẻ của tôi' },
  { id: 'exam', label: 'Đề thi JLPT' },
  { id: 'lesson', label: 'Bài học' },
  { id: 'other', label: 'Từ điển & Khác' },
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
      style:
        'bg-[#1E293B] text-[#FACC15] border-[#1E293B] dark:bg-[#F3EFE6] dark:text-[#141210] dark:border-[#F3EFE6]',
    };
  }
  if (!deck.sourceType) {
    return {
      label: 'Tự tạo',
      style:
        'bg-[#F3E8FF] text-[#6B21A8] border-[#1E293B] dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-700/60',
    };
  }
  switch (deck.sourceType) {
    case 'exam_notes':
      return {
        label: 'Sổ từ đề thi',
        style:
          'bg-[#FEF3C7] text-[#92400E] border-[#1E293B] dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700/60',
      };
    case 'exam_wrong':
      return {
        label: 'Câu sai đề thi',
        style:
          'bg-[#FFE4E6] text-[#9F1239] border-[#1E293B] dark:bg-red-950/50 dark:text-red-300 dark:border-red-700/60',
      };
    case 'lesson_deck':
      return {
        label: 'Bài học',
        style:
          'bg-[#D1FAE5] text-[#065F46] border-[#1E293B] dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-700/60',
      };
    case 'dictionary_deck':
      return {
        label: 'Từ điển',
        style:
          'bg-[#E0F2FE] text-[#075985] border-[#1E293B] dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-700/60',
      };
    case 'reading_deck':
      return {
        label: 'Bài đọc',
        style:
          'bg-[#DBEAFE] text-[#1D4ED8] border-[#1E293B] dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-700/60',
      };
    case 'ai_deck':
      return {
        label: 'AI Tutor',
        style:
          'bg-[#FCE7F3] text-[#9D174D] border-[#1E293B] dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-700/60',
      };
    default:
      return {
        label: deck.sourceType,
        style:
          'bg-[#FBF2D5] text-[#57534E] border-[#1E293B] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:border-[#5C5349]',
      };
  }
}

const DeckMiniProgressBar = memo(function DeckMiniProgressBar({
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
        className="flex h-2 w-full overflow-hidden rounded-full border border-[#1E293B]/35 bg-[#FCF9F0] dark:border-[#5C5349] dark:bg-[#26221E]"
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
            className="h-full bg-[#059669] dark:bg-emerald-400"
            style={{ width: `${Math.max(4, reviewPct)}%` }}
            title={`Thuộc: ${reviewCount}`}
          />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-[#57534E] dark:text-[#B5AEA4]">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full border border-[#1E293B]/40 bg-[#38BDF8] dark:border-[#5C5349]" />
          Mới {newCount}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full border border-[#1E293B]/40 bg-[#FACC15] dark:border-[#5C5349]" />
          Học {learningCount}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full border border-[#1E293B]/40 bg-[#059669] dark:border-[#5C5349] dark:bg-emerald-400" />
          Thuộc {reviewCount}
        </span>
      </div>
    </div>
  );
});

interface DeckGridCardProps {
  deck: SrsDeckDto;
  onOpenDeck: (deckId: string) => void;
  onRenameDeck: (deck: SrsDeckDto) => void;
  onDeleteDeck: (deck: SrsDeckDto) => void;
}

const DeckGridCard = memo(function DeckGridCard({
  deck,
  onOpenDeck,
  onRenameDeck,
  onDeleteDeck,
}: DeckGridCardProps) {
  const badge = formatDeckCategoryBadge(deck);
  const cardCount = deck.cardCount ?? 0;
  const dueCount = deck.dueCount ?? 0;
  const newCount = deck.newCount ?? 0;
  const learningCount = deck.learningCount ?? 0;
  const reviewCount = deck.reviewCount ?? 0;
  const leechCount = deck.leechCount ?? 0;

  return (
    <article className="kf-card kf-shadow kf-card-interactive flex min-w-0 flex-col justify-between gap-4 bg-white p-4 sm:p-5 dark:bg-[#1D1A17]">
      <div className="min-w-0 space-y-3">
        {/* Card Header: Category Badge + Subtle Rename/Delete Icon Buttons */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${badge.style}`}
            >
              {badge.label}
            </span>
            <span className="rounded-full border border-[#E7E0CC] bg-[#FCF9F0] px-2 py-0.5 text-[10px] font-bold text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
              R={Math.round((deck.requestRetention ?? 0.9) * 100)}%
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onRenameDeck(deck)}
              title="Đổi tên & cài đặt bộ thẻ"
              aria-label={`Đổi tên bộ thẻ ${deck.name}`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#1E293B]/25 bg-[#FCF9F0] text-[#57534E] transition-[background-color,color,border-color] duration-150 hover:border-[#1E293B] hover:bg-[#FEF9E7] hover:text-[#1E293B] sm:h-7 sm:w-7 dark:border-[#4A423A] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:border-[#FACC15] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteDeck(deck)}
              disabled={deck.isDefault}
              title={deck.isDefault ? 'Không thể xóa Bộ thẻ mặc định' : 'Xóa bộ thẻ'}
              aria-label={`Xóa bộ thẻ ${deck.name}`}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-[background-color,border-color] duration-150 sm:h-7 sm:w-7 ${
                deck.isDefault
                  ? 'cursor-not-allowed border-[#E7E0CC] bg-[#FCF9F0] text-[#CBD5E1] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#5C5349]'
                  : 'border-[#DC2626]/30 bg-white text-[#DC2626] hover:border-[#DC2626] hover:bg-[#FEE2E2] dark:border-red-700/50 dark:bg-[#26221E] dark:text-red-400 dark:hover:border-red-500 dark:hover:bg-red-950/60'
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
            onClick={() => onOpenDeck(deck.id)}
            className="line-clamp-2 break-words text-left text-lg font-extrabold tracking-tight text-[#1E293B] hover:underline dark:text-[#F3EFE6]"
          >
            {deck.name}
          </button>
        </div>

        {/* Stat Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-1 text-xs font-extrabold text-[#1E293B] tabular-nums dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#F3EFE6]">
            Tổng {cardCount} thẻ
          </span>
          <span
            className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-extrabold tabular-nums ${
              dueCount > 0
                ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B] shadow-[1.5px_1.5px_0_#1E293B] dark:border-[#5C5349] dark:shadow-[1.5px_1.5px_0_#070605]'
                : 'border-[#059669]/35 bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
            }`}
          >
            {dueCount} cần ôn
          </span>
          {leechCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-lg border border-[#DC2626] bg-[#FEE2E2] px-2 py-1 text-xs font-extrabold text-[#991B1B] tabular-nums dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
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
      <div className="grid grid-cols-2 gap-2 border-t border-[#EFE8D5] pt-3.5 dark:border-[#36302A]">
        <Link
          href={`/srs/review?deckId=${encodeURIComponent(deck.id)}&focus=1`}
          className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-2.5 py-2 text-center text-xs font-extrabold leading-tight transition-[background-color,transform] duration-150 sm:min-h-[38px] sm:px-3 dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210] dark:hover:bg-white ${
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
          onClick={() => onOpenDeck(deck.id)}
          className="kf-btn-outline inline-flex min-h-[44px] items-center justify-center gap-1.5 px-2.5 py-2 text-center text-xs font-extrabold leading-tight sm:min-h-[38px] sm:px-3"
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#92400E] dark:text-[#FBBF24]" />
          <span>Mở danh sách thẻ</span>
        </button>
      </div>
    </article>
  );
});

interface GlobalSearchCardRowProps {
  card: SrsCardDto;
  parentDeck: SrsDeckDto | undefined;
  isResettingLeech: boolean;
  onJumpToDeck: (deckId: string) => void;
  onResetLeech: (card: SrsCardDto) => void;
  onEditCard: (card: SrsCardDto) => void;
}

const GlobalSearchCardRow = memo(function GlobalSearchCardRow({
  card,
  parentDeck,
  isResettingLeech,
  onJumpToDeck,
  onResetLeech,
  onEditCard,
}: GlobalSearchCardRowProps) {
  const st = formatSrsStateLabel(card.state);
  const isLeechCard = Boolean(card.isLeech || card.lapses >= 8);

  return (
    <div
      className={`kf-cv-row flex flex-col justify-between gap-2.5 rounded-xl border-[1.25px] border-[#1E293B] p-3 sm:flex-row sm:items-center dark:border-[#5C5349] ${
        isLeechCard ? 'bg-[#FFF1F2] dark:bg-red-950/35' : 'bg-white dark:bg-[#1D1A17]'
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">{card.frontText}</span>
          {card.reading && (
            <span className="text-xs font-semibold text-[#92400E] dark:text-[#FBBF24]">({card.reading})</span>
          )}
          <span className={`rounded-full border px-2 py-0.2 text-[10px] font-extrabold ${st.style}`}>
            {st.label}
          </span>
          {isLeechCard && (
            <span className="inline-flex items-center gap-0.5 rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2 py-0.2 text-[10px] font-extrabold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
              <AlertTriangle className="h-2.5 w-2.5" />
              Hay quên ({card.lapses})
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">{card.meaningVi}</p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {parentDeck && (
          <button
            type="button"
            onClick={() => onJumpToDeck(parentDeck.id)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FBF2D5] px-2.5 py-1 text-[11px] font-extrabold text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FACC15] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#F3EFE6] dark:hover:bg-[#FACC15] dark:hover:text-[#1E293B]"
          >
            <Layers className="h-3 w-3 text-[#92400E] dark:text-[#FBBF24]" />
            <span className="max-w-[160px] truncate">{parentDeck.name}</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        )}
        {isLeechCard && (
          <button
            type="button"
            onClick={() => onResetLeech(card)}
            disabled={isResettingLeech}
            className="inline-flex items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FACC15] px-2.5 py-1 text-[11px] font-extrabold text-[#1E293B] transition-[background-color,opacity] duration-150 hover:bg-[#FDE047] disabled:opacity-60 dark:border-[#5C5349]"
          >
            <RotateCcw className="h-3 w-3" />
            Học lại
          </button>
        )}
        <button
          type="button"
          onClick={() => onEditCard(card)}
          className="inline-flex items-center gap-1 rounded-lg border border-[#1E293B] bg-white px-2.5 py-1 text-[11px] font-bold text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FEF9E7] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
        >
          <Pencil className="h-3 w-3" />
          Sửa
        </button>
      </div>
    </div>
  );
});

function SrsDashboardContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlDeckId = searchParams.get('deckId') || '';

  const queryClient = useQueryClient();
  const { imeProps } = useImeGuard();
  const dialogsRef = useRef<SrsDeckDialogsHandle | null>(null);
  const pendingDialogActionRef = useRef<PendingDialogAction | null>(null);
  const [hasOpenedAnyDialog, setHasOpenedAnyDialog] = useState(false);

  // Navigation & Notice state
  const [selectedDeckId, setSelectedDeckId] = useState<string>(urlDeckId);
  const [notice, setNotice] = useState<SrsNoticePayload | null>(null);

  // View 1 (Deck Grid) state
  const [deckCategoryTab, setDeckCategoryTab] = useState<DeckCategoryTab>('all');
  const [deckSearchText, setDeckSearchText] = useState('');
  const deferredDeckSearchText = useDeferredValue(deckSearchText);
  const [deckPage, setDeckPage] = useState(1);
  const [deckPageSize, setDeckPageSize] = useState(12);
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [globalSearchText, setGlobalSearchText] = useState('');
  const deferredGlobalSearchText = useDeferredValue(globalSearchText);
  const [globalLeechOnly, setGlobalLeechOnly] = useState(false);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [hasExpandedAnalytics, setHasExpandedAnalytics] = useState(false);

  // View 2 (Inside Deck) state
  const [deckCardFilter, setDeckCardFilter] = useState<DeckCardFilter>('all');
  const [deckCardSearch, setDeckCardSearch] = useState('');
  const deferredDeckCardSearch = useDeferredValue(deckCardSearch);
  const [selectedTag, setSelectedTag] = useState('');
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const [bulkTargetDeckId, setBulkTargetDeckId] = useState('');

  // Keep latest searchParams string in ref so navigateToDeck callback stays referentially stable
  const searchParamsStringRef = useRef(searchParams.toString());
  searchParamsStringRef.current = searchParams.toString();

  // Sync selectedDeckId when URL search param changes (deep link / browser back-forward)
  useEffect(() => {
    setSelectedDeckId((prev) => (prev === urlDeckId ? prev : urlDeckId));
    setSelectedCardIds((prev) => (prev.length === 0 ? prev : []));
  }, [urlDeckId]);

  const navigateToDeck = useCallback(
    (deckId: string) => {
      setSelectedDeckId(deckId);
      setSelectedCardIds((prev) => (prev.length === 0 ? prev : []));
      setDeckCardFilter('all');
      setDeckCardSearch('');
      setSelectedTag('');
      const nextParams = new URLSearchParams(searchParamsStringRef.current);
      if (deckId) {
        nextParams.set('deckId', deckId);
      } else {
        nextParams.delete('deckId');
      }
      const qs = nextParams.toString();
      router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: true });
    },
    [pathname, router],
  );

  // Single unified stats+decks query (GET /srs/stats already returns listDecks(userId))
  const statsQuery = useQuery({
    queryKey: ['srs', 'stats'],
    queryFn: async () => {
      const data = await srsApi.getStats();
      if (data.decks) {
        queryClient.setQueryData(['srs', 'decks'], data.decks);
      }
      return data;
    },
    staleTime: 2 * 60_000,
  });

  // View 2 Cards Query: ONLY fetches cards for the active deck (preserves limit: 100!)
  const deckCardsQuery = useQuery({
    queryKey: [
      'srs',
      'cards',
      'deck',
      selectedDeckId,
      deckCardFilter,
      selectedTag,
      deferredDeckCardSearch,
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
        q: deferredDeckCardSearch.trim() || undefined,
        limit: 100,
      }),
  });

  // Optional Cross-Deck Search Query: ONLY runs when user opens the drawer & enters query/leech filter
  const shouldRunGlobalSearch =
    !selectedDeckId &&
    showGlobalSearch &&
    (deferredGlobalSearchText.trim().length > 0 || globalLeechOnly);

  const globalCardsQuery = useQuery({
    queryKey: ['srs', 'cards', 'global-search', deferredGlobalSearchText, globalLeechOnly],
    enabled: shouldRunGlobalSearch,
    queryFn: () =>
      srsApi.getCards({
        q: deferredGlobalSearchText.trim() || undefined,
        leechOnly: globalLeechOnly ? true : undefined,
        limit: 80,
      }),
  });

  // Derived data
  const cachedDecks = queryClient.getQueryData<SrsDeckDto[]>(['srs', 'decks']);
  const decks = statsQuery.data?.decks ?? cachedDecks ?? EMPTY_DECKS;
  const isDecksLoading = statsQuery.isLoading && !cachedDecks;

  const deckById = useMemo(() => {
    const map = new Map<string, SrsDeckDto>();
    for (const d of decks) {
      map.set(d.id, d);
    }
    return map;
  }, [decks]);

  const deckByIdRef = useRef(deckById);
  deckByIdRef.current = deckById;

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
  const forecast = stats?.forecast7Days ?? stats?.forecast ?? EMPTY_FORECAST;
  const maxForecast = useMemo(
    () =>
      hasExpandedAnalytics
        ? Math.max(1, ...forecast.map((d) => d.dueCount ?? d.count ?? 0))
        : 1,
    [hasExpandedAnalytics, forecast],
  );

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
    const q = deferredDeckSearchText.trim().toLowerCase();
    return decks.filter((deck) => {
      if (!matchesDeckCategory(deck, deckCategoryTab)) return false;
      if (q && !deck.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [decks, deckCategoryTab, deferredDeckSearchText]);

  useEffect(() => {
    setDeckPage(1);
  }, [deckCategoryTab, deferredDeckSearchText]);

  const deckTotalPages = Math.max(1, Math.ceil(filteredDecks.length / deckPageSize));
  const safeDeckPage = Math.min(Math.max(1, deckPage), deckTotalPages);

  useEffect(() => {
    if (deckPage > deckTotalPages) {
      setDeckPage(deckTotalPages);
    }
  }, [deckPage, deckTotalPages]);

  const paginatedDecks = useMemo(() => {
    const start = (safeDeckPage - 1) * deckPageSize;
    return filteredDecks.slice(start, start + deckPageSize);
  }, [filteredDecks, safeDeckPage, deckPageSize]);

  const handleDeckPageSizeChange = useCallback((size: number) => {
    setDeckPageSize(size);
    setDeckPage(1);
  }, []);

  const displayedDeckCards = useMemo(() => {
    const raw = deckCardsQuery.data?.cards ?? EMPTY_CARDS;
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

  const effectiveSelectedCardIdSet = useMemo<ReadonlySet<string>>(
    () => new Set(effectiveSelectedCardIds),
    [effectiveSelectedCardIds],
  );

  const hasActiveDeckCardFilter =
    deckCardFilter !== 'all' || Boolean(deckCardSearch.trim()) || Boolean(selectedTag);

  // Mutations — Card Actions & Bulk Move
  const moveCardsMutation = useMutation({
    mutationFn: (payload: { cardIds: string[]; targetDeckId: string }) =>
      srsApi.moveCards(payload),
    onSuccess: (res, vars) => {
      const targetName =
        res?.targetDeckName || deckByIdRef.current.get(vars.targetDeckId)?.name || 'bộ thẻ đích';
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

  // Stable callbacks for memoized children
  const handleNotice = useCallback((payload: SrsNoticePayload) => {
    setNotice(payload);
  }, []);

  const dispatchDialogAction = useCallback((action: PendingDialogAction) => {
    const handle = dialogsRef.current;
    if (handle) {
      switch (action.type) {
        case 'createDeck':
          handle.openCreateDeck();
          break;
        case 'renameDeck':
          handle.openRenameDeck(action.deck);
          break;
        case 'deleteDeck':
          handle.openDeleteDeck(action.deck);
          break;
        case 'createCard':
          handle.openCreateCard(action.presetDeckId);
          break;
        case 'editCard':
          handle.openEditCard(action.card);
          break;
      }
      return;
    }
    pendingDialogActionRef.current = action;
    setHasOpenedAnyDialog(true);
  }, []);

  const handleDialogsReady = useCallback(() => {
    const pending = pendingDialogActionRef.current;
    if (!pending) return;
    pendingDialogActionRef.current = null;
    dispatchDialogAction(pending);
  }, [dispatchDialogAction]);

  const openCreateDeckModal = useCallback(() => {
    dispatchDialogAction({ type: 'createDeck' });
  }, [dispatchDialogAction]);

  const openRenameDeckModal = useCallback(
    (deck: SrsDeckDto) => {
      dispatchDialogAction({ type: 'renameDeck', deck });
    },
    [dispatchDialogAction],
  );

  const openDeleteDeckModal = useCallback(
    (deck: SrsDeckDto) => {
      dispatchDialogAction({ type: 'deleteDeck', deck });
    },
    [dispatchDialogAction],
  );

  const openCreateCardModal = useCallback(
    (presetDeckId?: string) => {
      dispatchDialogAction({ type: 'createCard', presetDeckId });
    },
    [dispatchDialogAction],
  );

  const openEditCardModal = useCallback(
    (card: SrsCardDto) => {
      dispatchDialogAction({ type: 'editCard', card });
    },
    [dispatchDialogAction],
  );

  const handleJumpFromGlobalSearch = useCallback(
    (deckId: string) => {
      setShowGlobalSearch(false);
      navigateToDeck(deckId);
    },
    [navigateToDeck],
  );

  const handleToggleSelectCard = useCallback((cardId: string) => {
    setSelectedCardIds((prev) =>
      prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId],
    );
  }, []);

  const handleToggleSelectPageCards = useCallback((pageCardIds: string[]) => {
    if (pageCardIds.length === 0) return;
    setSelectedCardIds((prev) => {
      const prevSet = new Set(prev);
      const everyOnPageSelected = pageCardIds.every((id) => prevSet.has(id));
      if (everyOnPageSelected) {
        const pageSet = new Set(pageCardIds);
        return prev.filter((id) => !pageSet.has(id));
      }
      const next = [...prev];
      for (const id of pageCardIds) {
        if (!prevSet.has(id)) {
          next.push(id);
        }
      }
      return next;
    });
  }, []);

  const handleToggleTag = useCallback((tag: string) => {
    setSelectedTag((prev) => (prev === tag ? '' : tag));
  }, []);

  const handleResetDeckFilters = useCallback(() => {
    setDeckCardFilter('all');
    setDeckCardSearch('');
    setSelectedTag('');
  }, []);

  const resetLeechMutateRef = useRef(resetLeechMutation.mutate);
  resetLeechMutateRef.current = resetLeechMutation.mutate;
  const handleResetLeech = useCallback((card: SrsCardDto) => {
    resetLeechMutateRef.current(card);
  }, []);

  const toggleSuspendMutateRef = useRef(toggleSuspendMutation.mutate);
  toggleSuspendMutateRef.current = toggleSuspendMutation.mutate;
  const handleToggleSuspend = useCallback((card: SrsCardDto) => {
    toggleSuspendMutateRef.current(card);
  }, []);

  const deleteCardMutateRef = useRef(deleteCardMutation.mutate);
  deleteCardMutateRef.current = deleteCardMutation.mutate;
  const handleDeleteCard = useCallback((cardId: string) => {
    deleteCardMutateRef.current(cardId);
  }, []);

  const handleClearSelection = useCallback(() => {
    setSelectedCardIds((prev) => (prev.length === 0 ? prev : []));
  }, []);

  const handleMoveCards = useCallback(() => {
    if (!effectiveBulkTargetDeckId || effectiveSelectedCardIds.length === 0) return;
    moveCardsMutation.mutate({
      cardIds: effectiveSelectedCardIds,
      targetDeckId: effectiveBulkTargetDeckId,
    });
  }, [effectiveBulkTargetDeckId, effectiveSelectedCardIds, moveCardsMutation]);

  const globalCards = globalCardsQuery.data?.cards ?? EMPTY_CARDS;

  return (
    <div className="min-h-screen overflow-x-clip bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main
        className={`mx-auto w-full max-w-6xl min-w-0 px-4 py-6 sm:px-6 sm:py-8 ${
          effectiveSelectedCardIds.length > 0 ? 'pb-44 sm:pb-28' : ''
        }`}
      >
        {/* Notice Banner */}
        {notice && (
          <div
            className={`kf-fade-rise mb-5 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border-[1.5px] border-[#1E293B] px-4 py-2.5 text-sm font-bold ${
              notice.tone === 'error'
                ? 'bg-[#FEE2E2] text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300'
                : 'bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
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
            <section className="kf-card kf-shadow mb-6 min-w-0 bg-[#FBF2D5] p-4 sm:p-7 dark:bg-[#2D2516]">
              <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center md:gap-5">
                <div className="min-w-0">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E293B] bg-[#FACC15] px-3 py-0.5 text-xs font-extrabold text-[#1E293B] dark:border-[#5C5349]">
                    <Brain className="h-3.5 w-3.5 shrink-0" />
                    Hệ thống lặp lại ngắt quãng FSRS-5
                  </span>
                  <h1 className="mt-2.5 break-words text-2xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl dark:text-[#F3EFE6]">
                    Kho Bộ thẻ Flashcard
                  </h1>
                  <p className="mt-1 text-sm text-[#57534E] dark:text-[#B5AEA4]">
                    Quản lý từ vựng ngăn nắp theo từng bộ thẻ riêng biệt — ôn tập tập trung với mục tiêu 90% truy hồi ký ức.
                  </p>
                </div>

                <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                  <button
                    type="button"
                    onClick={openCreateDeckModal}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] px-4 py-2.5 text-sm font-extrabold text-[#1E293B] shadow-[3px_3px_0_#1E293B] transition-[transform,background-color] duration-150 hover:-translate-y-0.5 hover:bg-[#FDE047] active:translate-y-0.5 sm:w-auto dark:border-[#5C5349] dark:shadow-[3px_3px_0_#070605]"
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
              <div className="mt-5 grid grid-cols-2 gap-2.5 border-t border-[#E7E0CC] pt-4 sm:mt-6 sm:gap-3 sm:pt-5 lg:grid-cols-4 dark:border-[#5C5349]/40">
                <div className="min-w-0 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 py-2.5 shadow-[2px_2px_0_#1E293B] sm:px-4 sm:py-3 dark:border-[#5C5349] dark:bg-[#26221E] dark:shadow-[2px_2px_0_#070605]">
                  <div className="text-[11px] font-extrabold tracking-wider text-[#57534E] uppercase dark:text-[#B5AEA4]">
                    Số bộ thẻ
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-xl font-extrabold text-[#1E293B] tabular-nums sm:text-2xl dark:text-[#F3EFE6]">
                      {decks.length}
                    </span>
                    <span className="text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
                      ({categoryCounts.mine} của tôi)
                    </span>
                  </div>
                </div>

                <div className="min-w-0 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 py-2.5 shadow-[2px_2px_0_#1E293B] sm:px-4 sm:py-3 dark:border-[#5C5349] dark:bg-[#26221E] dark:shadow-[2px_2px_0_#070605]">
                  <div className="text-[11px] font-extrabold tracking-wider text-[#57534E] uppercase dark:text-[#B5AEA4]">
                    Tổng thẻ
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-xl font-extrabold text-[#1E293B] tabular-nums sm:text-2xl dark:text-[#F3EFE6]">
                      {totalCardsGlobal}
                    </span>
                    <span className="text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
                      Đã ôn hôm nay: {reviewedToday}
                    </span>
                  </div>
                </div>

                <div className="min-w-0 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 py-2.5 shadow-[2px_2px_0_#1E293B] sm:px-4 sm:py-3 dark:border-[#5C5349] dark:bg-[#26221E] dark:shadow-[2px_2px_0_#070605]">
                  <div className="text-[11px] font-extrabold tracking-wider text-[#57534E] uppercase dark:text-[#B5AEA4]">
                    Cần ôn hôm nay
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span
                      className={`text-xl font-extrabold tabular-nums sm:text-2xl ${
                        globalDueNow > 0
                          ? 'text-[#B45309] dark:text-[#FACC15]'
                          : 'text-[#059669] dark:text-emerald-400'
                      }`}
                    >
                      {globalDueNow}
                    </span>
                    <span className="text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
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
                  className={`kf-card-interactive min-w-0 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-2.5 text-left shadow-[2px_2px_0_#1E293B] transition-[transform,background-color] duration-150 sm:px-4 sm:py-3 dark:shadow-[2px_2px_0_#070605] ${
                    totalLeechesGlobal > 0
                      ? 'bg-[#FEE2E2]/80 hover:bg-[#FEE2E2] dark:border-red-700/60 dark:bg-red-950/50 dark:hover:bg-red-950/70'
                      : 'bg-white hover:bg-[#FEF9E7] dark:border-[#5C5349] dark:bg-[#26221E] dark:hover:bg-[#2F2A24]'
                  }`}
                >
                  <div className="flex items-center gap-1 text-[11px] font-extrabold tracking-wider text-[#991B1B] uppercase dark:text-red-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Thẻ hay quên</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span
                      className={`text-xl font-extrabold tabular-nums sm:text-2xl ${
                        totalLeechesGlobal > 0
                          ? 'text-[#DC2626] dark:text-red-300'
                          : 'text-[#1E293B] dark:text-[#F3EFE6]'
                      }`}
                    >
                      {totalLeechesGlobal}
                    </span>
                    <span className="text-xs font-bold text-[#991B1B]/80 dark:text-red-300/85">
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
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 sm:min-h-0 sm:px-3.5 sm:py-2 dark:border-[#5C5349] ${
                          active
                            ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                            : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`rounded-full px-1.5 py-0.2 text-[10px] font-extrabold tabular-nums ${
                            active
                              ? 'bg-[#FACC15] text-[#1E293B]'
                              : 'bg-[#FBF2D5] text-[#57534E] dark:bg-[#26221E] dark:text-[#B5AEA4]'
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
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#57534E] dark:text-[#B5AEA4]" />
                    <input
                      type="search"
                      value={deckSearchText}
                      onChange={(e) => setDeckSearchText(e.target.value)}
                      {...imeProps}
                      placeholder="Tìm bộ thẻ theo tên..."
                      aria-label="Tìm bộ thẻ theo tên"
                      className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white py-2 pr-3 pl-9 text-base font-semibold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:text-xs dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowGlobalSearch((v) => !v)}
                    aria-expanded={showGlobalSearch}
                    className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-2 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 sm:min-h-0 sm:w-auto dark:border-[#5C5349] ${
                      showGlobalSearch
                        ? 'bg-[#FEF3C7] text-[#92400E] shadow-[2px_2px_0_#1E293B] dark:border-[#FACC15] dark:bg-[#2D2516] dark:text-amber-300 dark:shadow-[2px_2px_0_#070605]'
                        : 'bg-white text-[#57534E] hover:bg-[#FEF9E7] hover:text-[#1E293B] dark:bg-[#1D1A17] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]'
                    }`}
                  >
                    <Search className="h-3.5 w-3.5 shrink-0" />
                    <span>Tìm thẻ trên tất cả bộ thẻ</span>
                  </button>
                </div>
              </div>

              {/* Optional Cross-Deck Card Search Drawer (ONLY shown when explicitly opened!) */}
              {showGlobalSearch && (
                <div className="kf-card kf-shadow kf-fade-rise min-w-0 overflow-hidden bg-[#FFFDF7] dark:bg-[#1D1A17]">
                  <div className="flex flex-col justify-between gap-3 border-b-[1.5px] border-[#1E293B] bg-[#FEF9E7] p-4 sm:flex-row sm:items-center dark:border-[#5C5349] dark:bg-[#2D2516]">
                    <div className="flex items-center gap-2">
                      <Search className="h-4 w-4 shrink-0 text-[#92400E] dark:text-[#FBBF24]" />
                      <h2 className="text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                        Tìm thẻ trên tất cả bộ thẻ
                      </h2>
                    </div>

                    <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
                      <div className="relative w-full min-w-0 flex-1 sm:w-72 sm:min-w-[230px] sm:flex-none">
                        <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#57534E] dark:text-[#B5AEA4]" />
                        <input
                          type="search"
                          value={globalSearchText}
                          onChange={(e) => setGlobalSearchText(e.target.value)}
                          {...imeProps}
                          placeholder="Nhập Kanji, Hiragana hoặc nghĩa..."
                          aria-label="Tìm thẻ trên tất cả bộ thẻ"
                          className="min-h-[40px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white py-1.5 pr-3 pl-8 text-base font-semibold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:text-xs dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => setGlobalLeechOnly((v) => !v)}
                        className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl border-[1.25px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-[background-color,color] duration-150 sm:min-h-0 ${
                          globalLeechOnly
                            ? 'bg-[#DC2626] text-white dark:border-red-500'
                            : 'bg-white text-[#991B1B] hover:bg-[#FEE2E2] dark:border-red-700/60 dark:bg-[#26221E] dark:text-red-300 dark:hover:bg-red-950/60'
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
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#1E293B]/35 bg-white px-2.5 py-1.5 text-xs font-bold text-[#57534E] transition-[border-color,color] duration-150 hover:border-[#1E293B] hover:text-[#1E293B] sm:min-h-0 dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
                      >
                        <X className="h-3.5 w-3.5 shrink-0" />
                        Đóng
                      </button>
                    </div>
                  </div>

                  <div className="p-4">
                    {!shouldRunGlobalSearch ? (
                      <p className="py-4 text-center text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                        Nhập từ khóa (Kanji, cách đọc, nghĩa tiếng Việt) hoặc bấm{' '}
                        <strong className="text-[#991B1B] dark:text-red-300">&ldquo;Chỉ thẻ hay quên&rdquo;</strong>{' '}
                        để tra cứu nhanh thẻ trên mọi bộ thẻ.
                      </p>
                    ) : globalCardsQuery.isLoading ? (
                      <p className="py-4 text-center text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                        Đang tìm kiếm thẻ trên tất cả bộ thẻ...
                      </p>
                    ) : globalCards.length === 0 ? (
                      <p className="py-4 text-center text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                        Không tìm thấy thẻ nào khớp điều kiện tìm kiếm.
                      </p>
                    ) : (
                      <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                        {globalCards.map((card) => (
                          <GlobalSearchCardRow
                            key={card.id}
                            card={card}
                            parentDeck={deckById.get(card.deckId)}
                            isResettingLeech={resetLeechMutation.isPending}
                            onJumpToDeck={handleJumpFromGlobalSearch}
                            onResetLeech={handleResetLeech}
                            onEditCard={openEditCardModal}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Deck Cards Grid */}
            <section
              id="srs-decks-top"
              aria-label="Danh sách Bộ thẻ"
              className="min-w-0 scroll-mt-24"
            >
              {isDecksLoading ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-[260px] animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white p-5 dark:border-[#36302A] dark:bg-[#1D1A17]"
                    />
                  ))}
                </div>
              ) : filteredDecks.length === 0 ? (
                <div className="kf-card kf-shadow bg-white p-6 text-center sm:p-10 dark:bg-[#1D1A17]">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FBF2D5] dark:border-[#5C5349] dark:bg-[#2D2516]">
                    <Layers className="h-6 w-6 text-[#92400E] dark:text-[#FACC15]" />
                  </div>
                  <h2 className="mt-3 break-words text-lg font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                    {deckSearchText.trim()
                      ? `Không tìm thấy bộ thẻ khớp "${deckSearchText.trim()}"`
                      : 'Chưa có bộ thẻ nào trong nhóm này'}
                  </h2>
                  <p className="mt-1 text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">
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
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {paginatedDecks.map((deck) => (
                      <DeckGridCard
                        key={deck.id}
                        deck={deck}
                        onOpenDeck={navigateToDeck}
                        onRenameDeck={openRenameDeckModal}
                        onDeleteDeck={openDeleteDeckModal}
                      />
                    ))}
                  </div>
                  {filteredDecks.length > 12 && (
                    <PaginationBar
                      currentPage={safeDeckPage}
                      totalPages={deckTotalPages}
                      totalItems={filteredDecks.length}
                      pageSize={deckPageSize}
                      pageSizeOptions={DECK_PAGE_SIZE_OPTIONS}
                      itemLabel="bộ thẻ"
                      scrollTargetId="srs-decks-top"
                      onPageChange={setDeckPage}
                      onPageSizeChange={handleDeckPageSizeChange}
                      className="mt-5"
                    />
                  )}
                </>
              )}
            </section>

            {/* Collapsible Compact FSRS-5 Analytics & 7-Day Forecast (smooth .kf-accordion) */}
            <section className="mt-8 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setShowAnalytics((v) => {
                    const next = !v;
                    if (next) setHasExpandedAnalytics(true);
                    return next;
                  });
                }}
                aria-expanded={showAnalytics}
                className="flex min-h-[48px] w-full flex-wrap items-center justify-between gap-2 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FBF2D5]/70 px-4 py-3.5 text-left transition-[background-color] duration-150 hover:bg-[#FBF2D5] sm:px-5 dark:border-[#5C5349] dark:bg-[#2D2516]/85 dark:hover:bg-[#382E1C]"
              >
                <span className="flex min-w-0 items-center gap-2 text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                  <BarChart3 className="h-4 w-4 shrink-0 text-[#0369A1] dark:text-sky-400" />
                  <span>Thống kê phân bổ FSRS-5 &amp; Dự báo 7 ngày tới</span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
                  {showAnalytics ? 'Thu gọn' : 'Xem biểu đồ'}
                  {showAnalytics ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </span>
              </button>

              <div className="kf-accordion" data-open={showAnalytics ? 'true' : 'false'}>
                <div className="kf-accordion-inner">
                  {hasExpandedAnalytics && (
                    <div className="grid grid-cols-1 gap-4 pt-4 pb-1 sm:gap-6 lg:grid-cols-[1fr_1.35fr]">
                      {/* State Breakdown */}
                      <div className="kf-card kf-shadow min-w-0 p-4 sm:p-6">
                        <h2 className="text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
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
                              color: 'bg-[#059669] dark:bg-emerald-400',
                            },
                            {
                              label: 'Relearning (Học lại)',
                              value: stateBreakdown.relearning,
                              color: 'bg-[#FB7185]',
                            },
                            {
                              label: 'Leech (Hay quên)',
                              value: totalLeechesGlobal,
                              color: 'bg-[#DC2626] dark:bg-red-500',
                            },
                          ].map((row) => {
                            const total = Math.max(1, totalCardsGlobal);
                            const pct = Math.min(100, Math.round((row.value / total) * 100));
                            const scaleX = row.value > 0 ? Math.max(0.06, pct / 100) : 0;
                            return (
                              <div key={row.label}>
                                <div className="mb-1 flex justify-between gap-2 text-xs font-bold">
                                  <span className="text-[#1E293B] dark:text-[#F3EFE6]">{row.label}</span>
                                  <span className="shrink-0 text-[#57534E] dark:text-[#B5AEA4]">{row.value} thẻ</span>
                                </div>
                                <div className="h-2.5 w-full overflow-hidden rounded-full border border-[#1E293B] bg-[#FCF9F0] dark:border-[#5C5349] dark:bg-[#26221E]">
                                  <div
                                    className={`h-full w-full origin-left transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${row.color}`}
                                    style={{ transform: `scaleX(${scaleX})` }}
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
                          <h2 className="flex items-center gap-2 text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                            <BarChart3 className="h-4.5 w-4.5 shrink-0 text-[#0369A1] dark:text-sky-400" />
                            <span>Dự báo khối lượng ôn tập 7 ngày tới</span>
                          </h2>
                          <span className="text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">Fuzzing ±5%</span>
                        </div>

                        {forecast.length === 0 ? (
                          <div className="mt-8 text-center text-sm text-[#57534E] dark:text-[#B5AEA4]">
                            Chưa có lịch dự báo 7 ngày tới. Hãy ôn vài thẻ để kích hoạt lịch FSRS-5!
                          </div>
                        ) : (
                          <div className="mt-6 overflow-x-auto pb-1">
                            <div className="flex h-44 min-w-[280px] items-end justify-between gap-1.5 pt-4 sm:gap-2.5">
                              {forecast.slice(0, 7).map((day, idx) => {
                                const val = day.dueCount ?? day.count ?? 0;
                                const scaleY = val > 0 ? Math.max(0.12, val / maxForecast) : 0.04;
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
                                    <span className="text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                                      {val}
                                    </span>
                                    <div className="flex h-32 w-full items-end rounded-t-lg border border-dashed border-[#E7E0CC] bg-[#FCF9F0] p-1 dark:border-[#36302A] dark:bg-[#26221E]">
                                      <div
                                        className={`h-full w-full origin-bottom rounded-md border-[1.5px] border-[#1E293B] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none dark:border-[#5C5349] ${
                                          idx === 0 ? 'bg-[#FACC15]' : 'bg-[#38BDF8]'
                                        }`}
                                        style={{ transform: `scaleY(${scaleY})` }}
                                      />
                                    </div>
                                    <span className="whitespace-nowrap text-[10px] font-bold text-[#57534E] sm:text-[11px] dark:text-[#B5AEA4]">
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
                </div>
              </div>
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
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3.5 py-2 text-xs font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[transform,background-color] duration-150 hover:-translate-y-0.5 hover:bg-[#FBF2D5] sm:min-h-0 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[2px_2px_0_#070605] dark:hover:bg-[#2F2A24]"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                Quay lại danh sách Bộ thẻ
              </button>
            </div>

            {isDecksLoading ? (
              <div className="kf-card kf-shadow mb-6 h-44 animate-pulse bg-[#FBF2D5]/70 p-6 dark:bg-[#2D2516]/75" />
            ) : !activeDeck ? (
              <section className="kf-card kf-shadow bg-white p-6 text-center sm:p-8 dark:bg-[#1D1A17]">
                <h1 className="text-xl font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                  Không tìm thấy bộ thẻ này
                </h1>
                <p className="mt-1.5 text-sm text-[#57534E] dark:text-[#B5AEA4]">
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
                <section className="kf-card kf-shadow mb-6 min-w-0 bg-[#FBF2D5] p-4 sm:p-6 dark:bg-[#2D2516]">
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
                        <span className="rounded-full border border-[#1E293B]/30 bg-white px-2.5 py-0.5 text-xs font-bold text-[#57534E] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#B5AEA4]">
                          Mục tiêu ghi nhớ: {Math.round((activeDeck.requestRetention ?? 0.9) * 100)}%
                        </span>
                        {(activeDeck.leechCount ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#DC2626] bg-[#FEE2E2] px-2.5 py-0.5 text-xs font-extrabold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            {activeDeck.leechCount} thẻ hay quên
                          </span>
                        )}
                      </div>

                      <h1 className="break-words text-xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl dark:text-[#F3EFE6]">
                        {activeDeck.name}
                      </h1>

                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <span className="rounded-lg border border-[#1E293B]/30 bg-white px-2.5 py-1 text-xs font-extrabold text-[#1E293B] sm:px-3 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6]">
                          Tổng {activeDeck.cardCount ?? 0} thẻ
                        </span>
                        <span
                          className={`rounded-lg border px-2.5 py-1 text-xs font-extrabold sm:px-3 ${
                            (activeDeck.dueCount ?? 0) > 0
                              ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B] dark:border-[#5C5349]'
                              : 'border-[#059669]/40 bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                          }`}
                        >
                          {activeDeck.dueCount ?? 0} cần ôn
                        </span>
                        <span className="rounded-lg border border-[#1E293B]/20 bg-[#E0F2FE] px-2.5 py-1 text-xs font-bold text-[#075985] dark:border-sky-700/60 dark:bg-sky-950/50 dark:text-sky-300">
                          Mới: {activeDeck.newCount ?? 0}
                        </span>
                        <span className="rounded-lg border border-[#1E293B]/20 bg-[#FEF3C7] px-2.5 py-1 text-xs font-bold text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300">
                          Đang học: {activeDeck.learningCount ?? 0}
                        </span>
                        <span className="rounded-lg border border-[#1E293B]/20 bg-[#D1FAE5] px-2.5 py-1 text-xs font-bold text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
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
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border-[1.25px] border-[#1E293B] bg-white px-3 py-2.5 text-xs font-extrabold text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FEF9E7] sm:min-h-[40px] sm:flex-none dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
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
                        className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border-[1.25px] px-3 py-2.5 text-xs font-extrabold transition-[background-color] duration-150 sm:min-h-[40px] sm:flex-none ${
                          activeDeck.isDefault
                            ? 'cursor-not-allowed border-[#E7E0CC] bg-white/60 text-[#A8A29E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#5C5349]'
                            : 'border-[#DC2626] bg-white text-[#DC2626] hover:bg-[#FEE2E2] dark:border-red-700/60 dark:bg-[#1D1A17] dark:text-red-400 dark:hover:bg-red-950/60'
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
                  <div className="space-y-3 border-b-[1.5px] border-[#1E293B] bg-[#FEF9E7] p-4 sm:p-5 dark:border-[#5C5349] dark:bg-[#2D2516]">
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
                              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 sm:min-h-0 dark:border-[#5C5349] ${
                                active
                                  ? isLeechTab
                                    ? 'bg-[#DC2626] text-white shadow-[2px_2px_0_#1E293B] dark:border-red-500 dark:shadow-[2px_2px_0_#070605]'
                                    : 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                                  : isLeechTab && (count ?? 0) > 0
                                    ? 'bg-[#FEE2E2] text-[#991B1B] hover:bg-[#FECACA] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300 dark:hover:bg-red-950/70'
                                    : 'bg-white text-[#1E293B] hover:bg-[#FBF2D5] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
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
                                        : 'bg-[#FBF2D5] text-[#57534E] dark:bg-[#26221E] dark:text-[#B5AEA4]'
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
                        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#57534E] dark:text-[#B5AEA4]" />
                        <input
                          type="search"
                          value={deckCardSearch}
                          onChange={(e) => setDeckCardSearch(e.target.value)}
                          {...imeProps}
                          placeholder="Tìm thẻ trong bộ này..."
                          aria-label="Tìm thẻ trong bộ thẻ này"
                          className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-white py-2 pr-3 pl-9 text-base font-semibold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:text-xs dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
                        />
                      </div>
                    </div>

                    {selectedTag && (
                      <div className="flex flex-wrap items-center gap-2 border-t border-[#E7E0CC] pt-2.5 dark:border-[#5C5349]/40">
                        <span className="text-[11px] font-bold text-[#57534E] dark:text-[#B5AEA4]">
                          Đang lọc theo nhãn:
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedTag('')}
                          className="inline-flex items-center gap-1 rounded-full border border-[#1E293B] bg-[#E0F2FE] px-2.5 py-0.5 text-[11px] font-extrabold text-[#075985] transition-[background-color] duration-150 hover:bg-[#BAE6FD] dark:border-sky-700/60 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:bg-sky-900/60"
                        >
                          <Tag className="h-3 w-3 shrink-0" />
                          <span>#{selectedTag}</span>
                          <X className="h-3 w-3 shrink-0" />
                        </button>
                      </div>
                    )}

                    {deckCardFilter === 'leech' && (
                      <div className="flex items-start gap-2 rounded-xl border border-[#DC2626]/40 bg-[#FEE2E2]/65 px-3.5 py-2.5 text-xs font-semibold text-[#991B1B] sm:items-center dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626] sm:mt-0 dark:text-red-400" />
                        <span>
                          Các thẻ quên từ <strong>8 lần trở lên (Leech)</strong> dễ gây mệt khi ôn.
                          Hãy bổ sung câu ví dụ hoặc bấm{' '}
                          <strong>&ldquo;Học lại thẻ&rdquo;</strong> để đặt lại chu kỳ FSRS-5.
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Lazy-loaded Memoized Mobile + Desktop Card List with .kf-cv-row */}
                  <DynamicSrsCardList
                    cards={displayedDeckCards}
                    isLoading={deckCardsQuery.isLoading}
                    activeDeckId={activeDeck.id}
                    filterResetKey={`${activeDeck.id}::${deckCardFilter}::${selectedTag}::${deferredDeckCardSearch}`}
                    hasActiveFilter={hasActiveDeckCardFilter}
                    selectedTag={selectedTag}
                    selectedCardIdSet={effectiveSelectedCardIdSet}
                    isMutatingLeech={resetLeechMutation.isPending}
                    isMutatingSuspend={toggleSuspendMutation.isPending}
                    isMutatingDelete={deleteCardMutation.isPending}
                    onToggleSelectCard={handleToggleSelectCard}
                    onToggleSelectPageCards={handleToggleSelectPageCards}
                    onToggleTag={handleToggleTag}
                    onResetFilters={handleResetDeckFilters}
                    onOpenCreateCard={openCreateCardModal}
                    onOpenEditCard={openEditCardModal}
                    onResetLeech={handleResetLeech}
                    onToggleSuspend={handleToggleSuspend}
                    onDeleteCard={handleDeleteCard}
                  />
                </section>

                {/* Lazy-loaded Floating Bulk Move Bar (only mounted when 1+ cards selected) */}
                {effectiveSelectedCardIds.length > 0 && (
                  <DynamicSrsBulkMoveBar
                    selectedCardIds={effectiveSelectedCardIds}
                    otherDecks={otherDecks}
                    targetDeckId={effectiveBulkTargetDeckId}
                    isMoving={moveCardsMutation.isPending}
                    onTargetDeckChange={setBulkTargetDeckId}
                    onClearSelection={handleClearSelection}
                    onMoveCards={handleMoveCards}
                    onOpenCreateDeck={openCreateDeckModal}
                  />
                )}
              </>
            )}
          </>
        )}
      </main>

      {/* Lazy-loaded Modularized 5 Native <dialog closedby="any"> Modals (mounted on first open) */}
      {hasOpenedAnyDialog && (
        <LazySrsDeckDialogs
          dialogsRef={dialogsRef}
          onReady={handleDialogsReady}
          decks={decks}
          selectedDeckId={selectedDeckId}
          defaultDeckId={defaultDeck?.id ?? ''}
          onNotice={handleNotice}
          onNavigateToDeck={navigateToDeck}
        />
      )}
    </div>
  );
}

function SrsPageFallback() {
  return (
    <div className="min-h-screen overflow-x-clip bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main className="mx-auto w-full max-w-6xl min-w-0 px-4 py-6 sm:px-6 sm:py-8">
        <div className="kf-card kf-shadow mb-6 min-h-[280px] bg-[#FBF2D5] p-4 sm:p-7 dark:bg-[#2D2516]">
          <div className="h-6 w-52 rounded-full bg-[#FACC15]/50 dark:bg-[#FACC15]/35" />
          <div className="mt-3 h-8 w-64 rounded-xl bg-white/70 dark:bg-[#2F2A24]" />
          <div className="mt-2 h-4 w-96 max-w-full rounded-lg bg-white/60 dark:bg-[#26221E]" />
          <div className="mt-6 grid grid-cols-2 gap-3 border-t border-[#E7E0CC] pt-5 lg:grid-cols-4 dark:border-[#5C5349]/40">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-[72px] rounded-xl border-[1.5px] border-[#1E293B]/20 bg-white/85 dark:border-[#36302A] dark:bg-[#1D1A17]"
              />
            ))}
          </div>
        </div>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-9 w-24 rounded-xl border-[1.5px] border-[#1E293B]/15 bg-white dark:border-[#36302A] dark:bg-[#1D1A17]"
              />
            ))}
          </div>
          <div className="h-9 w-60 rounded-xl border-[1.5px] border-[#1E293B]/15 bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-[260px] rounded-2xl border-[1.5px] border-[#1E293B]/15 bg-white p-5 dark:border-[#36302A] dark:bg-[#1D1A17]"
            />
          ))}
        </div>
      </main>
    </div>
  );
}

export default function SrsPage() {
  return (
    <RequireAuth>
      <Suspense fallback={<SrsPageFallback />}>
        <SrsDashboardContent />
      </Suspense>
    </RequireAuth>
  );
}
