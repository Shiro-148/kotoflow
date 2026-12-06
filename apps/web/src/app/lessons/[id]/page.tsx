'use client';

import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import {
  memo,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  BookA,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  EyeOff,
  Languages,
  Layers,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trophy,
  Volume2,
  X,
} from 'lucide-react';
import { useRegisterAssistantContext } from '@/components/assistant/assistant-provider';
import { RequireAuth, useAuth } from '@/components/auth-provider';
import { renderHighlightedJpText } from '@/components/exam-content';
import { JlptBadge } from '@/components/ui-helpers';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { ApiError, curriculumApi, srsApi } from '@/lib/api';
import type {
  AssistantContextPayload,
  ExportLessonSrsResponseDto,
  GrammarPointDto,
  JlptLevel,
  KanjiEntryDto,
  LessonCompleteResultDto,
  QuizQuestionDto,
  VocabItemDto,
} from '@/lib/types';

function toJlptLevel(raw?: string | null): JlptLevel | undefined {
  if (raw === 'N5' || raw === 'N4' || raw === 'N3' || raw === 'N2') return raw;
  return undefined;
}

type LessonTab = 'vocab' | 'kanji' | 'grammar' | 'quiz';
type SrsStatus = 'added' | 'exists' | undefined;

const POS_VI_MAP: Record<string, string> = {
  noun: 'Danh từ',
  verb: 'Động từ',
  'noun-suru': 'Danh/Động từ',
  'suru-verb': 'Danh/Động từ',
  'i-adj': 'Tính từ -i',
  'adj-i': 'Tính từ -i',
  'na-adj': 'Tính từ -na',
  'adj-na': 'Tính từ -na',
  adverb: 'Phó từ',
  prefix: 'Tiền tố',
  suffix: 'Hậu tố',
  onomatopoeia: 'Tượng thanh/hình',
  expression: 'Biểu đạt',
  conjunction: 'Liên từ',
  particle: 'Trợ từ',
  counter: 'Lượng từ',
  pronoun: 'Đại từ',
};

function formatPosBadge(pos?: string | null): string {
  if (!pos) return '';
  const trimmed = pos.trim();
  if (!trimmed) return '';
  return POS_VI_MAP[trimmed.toLowerCase()] ?? trimmed;
}

function stripBracketsForSpeech(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '。')
    .replace(/[【】]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitExplanationBlocks(explanationVi: string): {
  mainText: string;
  noteText: string | null;
} {
  const normalized = (explanationVi || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return { mainText: '', noteText: null };

  const idx = normalized.search(/(?:^|\n)\s*※/);
  if (idx === -1) {
    return { mainText: normalized, noteText: null };
  }
  const mainPart = normalized.slice(0, idx).trim();
  const notePart = normalized.slice(idx).trim();
  return { mainText: mainPart, noteText: notePart || null };
}

/* ============================================================================
   Memoized Vocab Sub-View & Item Card (.kf-cv-row)
   ============================================================================ */

interface VocabItemCardProps {
  item: VocabItemDto;
  status: SrsStatus;
  hideMeanings: boolean;
  isMeaningBlurred: boolean;
  isUrlHighlighted: boolean;
  isWordSpeaking: boolean;
  isExampleSpeaking: boolean;
  isAddingSrs: boolean;
  onSpeak: (key: string, text: string) => void;
  onToggleReveal: (id: string) => void;
  onAddSrs: (item: VocabItemDto) => void;
}

const VocabItemCard = memo(function VocabItemCard({
  item: v,
  status,
  hideMeanings,
  isMeaningBlurred,
  isUrlHighlighted,
  isWordSpeaking,
  isExampleSpeaking,
  isAddingSrs,
  onSpeak,
  onToggleReveal,
  onAddSrs,
}: VocabItemCardProps) {
  const posLabel = formatPosBadge(v.partOfSpeech);
  const wordSpeechKey = `vocab-word-${v.id}`;
  const exSpeechKey = `vocab-ex-${v.id}`;

  return (
    <article
      className={`kf-card kf-shadow kf-cv-row flex min-w-0 flex-col justify-between gap-4 p-4 sm:flex-row sm:items-start sm:p-5 ${
        isUrlHighlighted
          ? 'ring-2 ring-[#FACC15] ring-offset-2 ring-offset-[#FCF9F0] dark:ring-offset-[#141210]'
          : ''
      }`}
    >
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <span className="jp-furigana break-words text-xl font-extrabold text-[#1E293B] sm:text-2xl dark:text-[#F3EFE6]">
            <ruby>
              {v.word}
              {v.reading && v.reading !== v.word && <rt>{v.reading}</rt>}
            </ruby>
          </span>
          <button
            type="button"
            onClick={() => onSpeak(wordSpeechKey, v.reading || v.word)}
            aria-label={`Nghe phát âm ${v.word}`}
            title="Nghe phát âm tiếng Nhật"
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B]/30 transition-[background-color,color] duration-150 sm:h-8 sm:w-8 dark:border-[#5C5349] ${
              isWordSpeaking
                ? 'bg-[#FACC15] text-[#1E293B]'
                : 'bg-[#FCF9F0] text-[#57534E] hover:bg-[#FEF9E7] hover:text-[#1E293B] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]'
            }`}
          >
            <Volume2 className="h-4 w-4" />
          </button>
          {posLabel && (
            <span className="rounded-md border border-[#E7E0CC] bg-[#FCF9F0] px-2 py-0.5 text-xs font-bold text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
              {posLabel}
            </span>
          )}
          <JlptBadge level={v.jlptLevel} />
        </div>

        {/* Meaning (supports Self-Test Hide/Reveal) */}
        <div className="min-w-0">
          {hideMeanings ? (
            <button
              type="button"
              onClick={() => onToggleReveal(v.id)}
              className="group inline-flex max-w-full flex-wrap items-center gap-2 rounded-lg border border-dashed border-[#1E293B]/40 bg-[#FEF9E7]/70 px-2.5 py-1.5 text-left transition-[border-color] duration-150 hover:border-[#1E293B] dark:border-[#5C5349] dark:bg-[#2D2516] dark:hover:border-[#FACC15]"
            >
              <span
                className={`break-words text-base font-bold text-[#1E293B] transition-[filter] duration-150 dark:text-[#F3EFE6] ${
                  isMeaningBlurred ? 'select-none blur-[6px] group-hover:blur-none' : ''
                }`}
              >
                {v.meaningVi}
              </span>
              <span className="text-[11px] font-bold text-[#92400E] dark:text-[#FBBF24]">
                {isMeaningBlurred ? '(Bấm để xem)' : '(Đã hiện)'}
              </span>
            </button>
          ) : (
            <p className="break-words text-base font-bold text-[#1E293B] dark:text-[#F3EFE6]">{v.meaningVi}</p>
          )}
        </div>

        {v.exampleJp && (
          <div className="flex min-w-0 items-start justify-between gap-2.5 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] px-3 py-2.5 text-sm sm:px-3.5 dark:border-[#36302A] dark:bg-[#26221E]">
            <div className="min-w-0 flex-1">
              <div className="break-words whitespace-pre-line font-medium leading-relaxed text-[#1E293B] dark:text-[#F3EFE6]">
                {renderHighlightedJpText(v.exampleJp)}
              </div>
              {v.exampleVi && (
                <div
                  onClick={hideMeanings ? () => onToggleReveal(v.id) : undefined}
                  className={`mt-0.5 break-words whitespace-pre-line text-xs leading-relaxed text-[#57534E] transition-[filter] duration-150 dark:text-[#B5AEA4] ${
                    isMeaningBlurred ? 'cursor-pointer select-none blur-[5px] hover:blur-none' : ''
                  }`}
                >
                  {v.exampleVi}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => onSpeak(exSpeechKey, v.exampleJp!)}
              aria-label="Nghe phát âm câu ví dụ"
              title="Nghe phát âm câu ví dụ"
              className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#1E293B]/25 transition-[background-color,color] duration-150 sm:h-7 sm:w-7 dark:border-[#5C5349] ${
                isExampleSpeaking
                  ? 'bg-[#FACC15] text-[#1E293B]'
                  : 'bg-white text-[#57534E] hover:bg-[#FEF9E7] hover:text-[#1E293B] dark:bg-[#1D1A17] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]'
              }`}
            >
              <Volume2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => onAddSrs(v)}
        disabled={Boolean(status) || isAddingSrs}
        className={`inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3.5 py-2 text-xs font-extrabold transition-[background-color,opacity] duration-150 sm:min-h-[38px] sm:w-auto sm:self-start dark:border-[#5C5349] ${
          status
            ? 'cursor-default bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
            : 'bg-[#FACC15] text-[#1E293B] shadow-[2px_2px_0_#1E293B] hover:bg-[#FDE047] disabled:opacity-60 dark:shadow-[2px_2px_0_#070605]'
        }`}
      >
        {status ? <Check className="h-3.5 w-3.5 shrink-0" /> : <Plus className="h-3.5 w-3.5 shrink-0" />}
        {status === 'added' ? 'Đã thêm SRS' : status === 'exists' ? 'Đã có trong SRS' : 'Thêm SRS'}
      </button>
    </article>
  );
});

interface VocabTabViewProps {
  totalCount: number;
  filteredVocab: VocabItemDto[];
  vocabFilter: string;
  hideMeanings: boolean;
  revealedIds: ReadonlySet<string>;
  addedKeys: Readonly<Record<string, 'added' | 'exists'>>;
  speakingKey: string | null;
  urlQuery: string;
  isAddingSrs: boolean;
  imeProps: ReturnType<typeof useImeGuard>['imeProps'];
  onFilterChange: (value: string) => void;
  onGuardEnter: React.KeyboardEventHandler<HTMLInputElement>;
  onToggleHideMeanings: () => void;
  onToggleReveal: (id: string) => void;
  onSpeak: (key: string, text: string) => void;
  onAddVocab: (item: VocabItemDto) => void;
}

const VocabTabView = memo(function VocabTabView({
  totalCount,
  filteredVocab,
  vocabFilter,
  hideMeanings,
  revealedIds,
  addedKeys,
  speakingKey,
  urlQuery,
  isAddingSrs,
  imeProps,
  onFilterChange,
  onGuardEnter,
  onToggleHideMeanings,
  onToggleReveal,
  onSpeak,
  onAddVocab,
}: VocabTabViewProps) {
  return (
    <div className="space-y-4">
      {/* In-Lesson Search Filter + Self-Test Recall Toggle */}
      {totalCount > 0 && (
        <div className="kf-card flex min-w-0 flex-col gap-3 bg-white p-3.5 sm:flex-row sm:items-center dark:bg-[#1D1A17]">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E] dark:text-[#B5AEA4]" />
            <input
              type="search"
              value={vocabFilter}
              onChange={(e) => onFilterChange(e.target.value)}
              onKeyDown={onGuardEnter}
              {...imeProps}
              placeholder="Lọc từ vựng trong bài (Kanji, Kana, nghĩa Việt, từ loại)..."
              aria-label="Lọc từ vựng trong bài"
              className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] py-2 pl-9 pr-9 text-base font-semibold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B] dark:focus:bg-[#1D1A17]"
            />
            {vocabFilter && (
              <button
                type="button"
                onClick={() => onFilterChange('')}
                aria-label="Xóa bộ lọc từ vựng"
                className="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded text-[#57534E] hover:bg-[#FBF2D5] hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
            {vocabFilter.trim() && (
              <span className="text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
                {filteredVocab.length}/{totalCount} từ
              </span>
            )}
            <button
              type="button"
              aria-pressed={hideMeanings}
              onClick={onToggleHideMeanings}
              className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3.5 py-2 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 sm:min-h-0 sm:w-auto dark:border-[#5C5349] ${
                hideMeanings
                  ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                  : 'bg-[#FEF9E7] text-[#1E293B] hover:bg-[#FBF2D5] dark:bg-[#2D2516] dark:text-[#F3EFE6] dark:hover:bg-[#382E1C]'
              }`}
            >
              {hideMeanings ? (
                <Eye className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <EyeOff className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{hideMeanings ? 'Hiện lại tất cả nghĩa' : 'Ẩn nghĩa (Tự ôn)'}</span>
            </button>
          </div>
        </div>
      )}

      {filteredVocab.length === 0 ? (
        <div className="kf-card p-6 text-sm font-semibold text-[#57534E] dark:text-[#B5AEA4]">
          {vocabFilter.trim()
            ? `Không có từ vựng nào khớp với "${vocabFilter.trim()}".`
            : 'Bài học này chưa có mục từ vựng riêng.'}
        </div>
      ) : (
        filteredVocab.map((v) => {
          const key = `vocab-${v.id}`;
          const status = addedKeys[key] ?? (v.inSrs ? 'exists' : undefined);
          const isMeaningBlurred = hideMeanings && !revealedIds.has(v.id);
          const isUrlHighlighted =
            Boolean(urlQuery) &&
            (v.word === urlQuery || v.word.includes(urlQuery) || v.reading === urlQuery);

          return (
            <VocabItemCard
              key={v.id}
              item={v}
              status={status}
              hideMeanings={hideMeanings}
              isMeaningBlurred={isMeaningBlurred}
              isUrlHighlighted={isUrlHighlighted}
              isWordSpeaking={speakingKey === `vocab-word-${v.id}`}
              isExampleSpeaking={speakingKey === `vocab-ex-${v.id}`}
              isAddingSrs={isAddingSrs}
              onSpeak={onSpeak}
              onToggleReveal={onToggleReveal}
              onAddSrs={onAddVocab}
            />
          );
        })
      )}
    </div>
  );
});

/* ============================================================================
   Memoized Grammar Sub-View & Card (.kf-cv-row)
   ============================================================================ */

interface GrammarPointCardProps {
  point: GrammarPointDto;
  index: number;
  status: SrsStatus;
  isUrlHighlighted: boolean;
  activeSpeakingKey: string | null;
  isAddingSrs: boolean;
  onSpeak: (key: string, text: string) => void;
  onAddGrammar: (point: GrammarPointDto) => void;
}

const GrammarPointCard = memo(function GrammarPointCard({
  point: g,
  index,
  status,
  isUrlHighlighted,
  activeSpeakingKey,
  isAddingSrs,
  onSpeak,
  onAddGrammar,
}: GrammarPointCardProps) {
  const examples = g.examplesJson ?? g.examples ?? [];
  const { mainText, noteText } = useMemo(
    () => splitExplanationBlocks(g.explanationVi),
    [g.explanationVi],
  );

  return (
    <article
      className={`kf-card kf-shadow kf-cv-row min-w-0 p-4 sm:p-6 ${
        isUrlHighlighted
          ? 'ring-2 ring-[#FACC15] ring-offset-2 ring-offset-[#FCF9F0] dark:ring-offset-[#141210]'
          : ''
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:gap-2.5">
          <span className="inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-lg border-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-2 text-xs font-extrabold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#2D2516] dark:text-[#FACC15]">
            {index + 1}
          </span>
          <h2 className="min-w-0 break-words text-lg font-extrabold text-[#1E293B] sm:text-xl dark:text-[#F3EFE6]">
            {g.title}
          </h2>
          <JlptBadge level={g.jlptLevel} prefix="JLPT " />
        </div>

        <button
          type="button"
          onClick={() => onAddGrammar(g)}
          disabled={Boolean(status) || isAddingSrs}
          className={`inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3.5 py-2 text-xs font-extrabold transition-[background-color,opacity] duration-150 sm:min-h-[38px] sm:w-auto dark:border-[#5C5349] ${
            status
              ? 'cursor-default bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'bg-[#FACC15] text-[#1E293B] shadow-[2px_2px_0_#1E293B] hover:bg-[#FDE047] disabled:opacity-60 dark:shadow-[2px_2px_0_#070605]'
          }`}
        >
          {status ? (
            <Check className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <Plus className="h-3.5 w-3.5 shrink-0" />
          )}
          {status === 'added'
            ? 'Đã thêm SRS'
            : status === 'exists'
              ? 'Đã có trong SRS'
              : 'Thêm SRS'}
        </button>
      </div>

      {/* Styled Structure Block with whitespace-pre-line + overflow guard */}
      {g.structure && (
        <div className="mt-4 min-w-0 overflow-x-auto rounded-xl border-[1.5px] border-[#1E293B] bg-[#FBF2D5] px-3.5 py-3 sm:px-4 dark:border-[#5C5349] dark:bg-[#2D2516]">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#92400E] dark:text-[#FBBF24]">
            Cấu trúc
          </div>
          <div className="mt-1 break-words whitespace-pre-line text-sm font-extrabold leading-relaxed text-[#1E293B] dark:text-[#F3EFE6]">
            {g.structure}
          </div>
        </div>
      )}

      <p className="mt-4 break-words text-base font-extrabold text-[#92400E] dark:text-[#FBBF24]">
        Ý nghĩa: <span className="text-[#1E293B] dark:text-[#F3EFE6]">{g.meaningVi}</span>
      </p>

      {mainText && (
        <div className="mt-2 break-words whitespace-pre-line text-sm leading-relaxed text-[#44403C] dark:text-[#D6D0C6]">
          {mainText}
        </div>
      )}

      {noteText && (
        <div className="mt-3 min-w-0 overflow-x-auto rounded-xl border border-[#D97706]/40 bg-[#FEF9E7] px-3.5 py-3 sm:px-4 dark:border-amber-700/50 dark:bg-[#2D2516]">
          <div className="break-words whitespace-pre-line text-sm leading-relaxed text-[#78350F] dark:text-amber-200">
            {noteText}
          </div>
        </div>
      )}

      {examples.length > 0 && (
        <div className="mt-5 space-y-2.5 border-t border-[#EFE8D5] pt-4 dark:border-[#36302A]">
          <div className="text-xs font-extrabold uppercase tracking-wider text-[#57534E] dark:text-[#B5AEA4]">
            Ví dụ minh họa ({examples.length})
          </div>
          {examples.map((ex, idx) => {
            const exKey = `grammar-ex-${g.id}-${idx}`;
            const isSpeaking = activeSpeakingKey === exKey;
            return (
              <div
                key={idx}
                className="flex min-w-0 items-start justify-between gap-2.5 rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] px-3 py-3 sm:gap-3 sm:px-4 dark:border-[#36302A] dark:bg-[#26221E]"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="break-words whitespace-pre-line text-[15px] font-semibold leading-[1.85] text-[#1E293B] dark:text-[#F3EFE6]">
                    {renderHighlightedJpText(ex.jp)}
                  </div>
                  {ex.reading && (
                    <div className="break-words text-xs font-medium text-[#92400E] dark:text-[#FBBF24]">
                      {ex.reading}
                    </div>
                  )}
                  <div className="break-words text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">{ex.vi}</div>
                </div>

                <button
                  type="button"
                  onClick={() => onSpeak(exKey, ex.jp)}
                  aria-label={`Nghe phát âm ví dụ ${idx + 1}`}
                  title="Nghe phát âm tiếng Nhật (ja-JP)"
                  className={`mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B]/30 transition-[background-color,color,box-shadow] duration-150 sm:h-8 sm:w-8 dark:border-[#5C5349] ${
                    isSpeaking
                      ? 'bg-[#FACC15] text-[#1E293B] shadow-[2px_2px_0_#1E293B] dark:shadow-[2px_2px_0_#070605]'
                      : 'bg-white text-[#57534E] hover:bg-[#FEF9E7] hover:text-[#1E293B] dark:bg-[#1D1A17] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]'
                  }`}
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
});

interface GrammarTabViewProps {
  totalCount: number;
  filteredGrammar: GrammarPointDto[];
  grammarFilter: string;
  addedKeys: Readonly<Record<string, 'added' | 'exists'>>;
  speakingKey: string | null;
  urlQuery: string;
  isAddingSrs: boolean;
  imeProps: ReturnType<typeof useImeGuard>['imeProps'];
  onFilterChange: (value: string) => void;
  onGuardEnter: React.KeyboardEventHandler<HTMLInputElement>;
  onSpeak: (key: string, text: string) => void;
  onAddGrammar: (point: GrammarPointDto) => void;
}

const GrammarTabView = memo(function GrammarTabView({
  totalCount,
  filteredGrammar,
  grammarFilter,
  addedKeys,
  speakingKey,
  urlQuery,
  isAddingSrs,
  imeProps,
  onFilterChange,
  onGuardEnter,
  onSpeak,
  onAddGrammar,
}: GrammarTabViewProps) {
  return (
    <div className="space-y-5">
      {(totalCount > 3 || Boolean(grammarFilter)) && (
        <div className="kf-card flex min-w-0 flex-col gap-2.5 bg-white p-3.5 sm:flex-row sm:items-center sm:gap-3 dark:bg-[#1D1A17]">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E] dark:text-[#B5AEA4]" />
            <input
              type="search"
              value={grammarFilter}
              onChange={(e) => onFilterChange(e.target.value)}
              onKeyDown={onGuardEnter}
              {...imeProps}
              placeholder="Lọc mẫu ngữ pháp trong bài (mẫu câu, cấu trúc, nghĩa Việt)..."
              aria-label="Lọc ngữ pháp trong bài"
              className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] py-2 pl-9 pr-9 text-base font-semibold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15] sm:min-h-0 sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B] dark:focus:bg-[#1D1A17]"
            />
            {grammarFilter && (
              <button
                type="button"
                onClick={() => onFilterChange('')}
                aria-label="Xóa bộ lọc ngữ pháp"
                className="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded text-[#57534E] hover:bg-[#FBF2D5] hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {grammarFilter.trim() && (
            <span className="shrink-0 text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
              {filteredGrammar.length}/{totalCount} mẫu
            </span>
          )}
        </div>
      )}

      {filteredGrammar.length === 0 ? (
        <div className="kf-card p-6 text-sm font-semibold text-[#57534E] dark:text-[#B5AEA4]">
          {grammarFilter.trim()
            ? `Không có mẫu ngữ pháp nào khớp với "${grammarFilter.trim()}".`
            : 'Bài học này chưa có mục ngữ pháp riêng.'}
        </div>
      ) : (
        filteredGrammar.map((g, gIdx) => {
          const key = `grammar-${g.id}`;
          const status = addedKeys[key] ?? (g.inSrs ? 'exists' : undefined);
          const isUrlHighlighted =
            Boolean(urlQuery) && (g.title === urlQuery || g.title.includes(urlQuery));
          const relevantSpeakKey =
            speakingKey && speakingKey.startsWith(`grammar-ex-${g.id}-`) ? speakingKey : null;

          return (
            <GrammarPointCard
              key={g.id}
              point={g}
              index={gIdx}
              status={status}
              isUrlHighlighted={isUrlHighlighted}
              activeSpeakingKey={relevantSpeakKey}
              isAddingSrs={isAddingSrs}
              onSpeak={onSpeak}
              onAddGrammar={onAddGrammar}
            />
          );
        })
      )}
    </div>
  );
});

/* ============================================================================
   Memoized Kanji Sub-View & Card (.kf-cv-card)
   ============================================================================ */

interface KanjiItemCardProps {
  kanji: KanjiEntryDto;
  status: SrsStatus;
  isAddingSrs: boolean;
  onAddKanji: (kanji: KanjiEntryDto) => void;
}

const KanjiItemCard = memo(function KanjiItemCard({
  kanji: k,
  status,
  isAddingSrs,
  onAddKanji,
}: KanjiItemCardProps) {
  return (
    <article className="kf-card kf-shadow kf-cv-card min-w-0 p-4 sm:p-5">
      <div className="flex items-start gap-3.5 sm:gap-4">
        {/* Kanji Glyph Grid Box + Stroke Count Badge */}
        <div className="relative flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FEF9E7] shadow-[3px_3px_0_#1E293B] sm:h-24 sm:w-24 dark:border-[#5C5349] dark:bg-[#2D2516] dark:shadow-[3px_3px_0_#070605]">
          <div
            className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[#1E293B]/20 dark:border-[#5C5349]/50"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-y-0 left-1/2 border-l border-dashed border-[#1E293B]/20 dark:border-[#5C5349]/50"
            aria-hidden="true"
          />
          <span className="relative text-4xl font-extrabold text-[#1E293B] sm:text-5xl dark:text-[#F3EFE6]">
            {k.character}
          </span>
          <span className="absolute -bottom-2.5 right-1 rounded-full border border-[#1E293B] bg-[#FACC15] px-2 py-0.5 text-[10px] font-extrabold text-[#1E293B] sm:right-1.5 dark:border-[#5C5349]">
            {k.strokeCount} nét
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {k.hanViet && (
              <span className="break-words text-base font-extrabold uppercase tracking-wide text-[#DC2626] dark:text-red-400">
                {k.hanViet}
              </span>
            )}
            <JlptBadge level={k.jlptLevel} />
          </div>
          {(k.meaningVi || k.meaningEn) && (
            <p className="mt-1 break-words text-sm font-bold text-[#1E293B] dark:text-[#F3EFE6]">
              {k.meaningVi || k.meaningEn}
            </p>
          )}

          <div className="mt-2.5 space-y-1 text-xs">
            <div className="break-words">
              <span className="font-extrabold text-[#57534E] dark:text-[#B5AEA4]">Âm On: </span>
              <span className="font-semibold text-[#1E293B] dark:text-[#F3EFE6]">
                {k.onyomi?.length ? k.onyomi.join('、') : '—'}
              </span>
            </div>
            <div className="break-words">
              <span className="font-extrabold text-[#57534E] dark:text-[#B5AEA4]">Âm Kun: </span>
              <span className="font-semibold text-[#1E293B] dark:text-[#F3EFE6]">
                {k.kunyomi?.length ? k.kunyomi.join('、') : '—'}
              </span>
            </div>
            {k.radicals?.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 pt-1">
                <span className="font-extrabold text-[#57534E] dark:text-[#B5AEA4]">Bộ thủ:</span>
                {k.radicals.map((rad) => (
                  <span
                    key={rad}
                    className="rounded border border-[#1E293B]/30 bg-[#FCF9F0] px-1.5 py-0.5 text-[11px] font-bold text-[#1E293B] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6]"
                  >
                    {rad}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-4 flex justify-end border-t border-[#EFE8D5] pt-3 dark:border-[#36302A]">
        <button
          type="button"
          onClick={() => onAddKanji(k)}
          disabled={Boolean(status) || isAddingSrs}
          className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[#1E293B] px-3 py-1.5 text-xs font-extrabold transition-[background-color,opacity] duration-150 sm:min-h-[36px] sm:w-auto dark:border-[#5C5349] ${
            status
              ? 'cursor-default bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'bg-[#FACC15] text-[#1E293B] shadow-[2px_2px_0_#1E293B] hover:bg-[#FDE047] disabled:opacity-60 dark:shadow-[2px_2px_0_#070605]'
          }`}
        >
          {status ? (
            <Check className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <Plus className="h-3.5 w-3.5 shrink-0" />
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
});

interface KanjiTabViewProps {
  kanjiEntries: KanjiEntryDto[];
  addedKeys: Readonly<Record<string, 'added' | 'exists'>>;
  isAddingSrs: boolean;
  onAddKanji: (kanji: KanjiEntryDto) => void;
}

const KanjiTabView = memo(function KanjiTabView({
  kanjiEntries,
  addedKeys,
  isAddingSrs,
  onAddKanji,
}: KanjiTabViewProps) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2">
      {kanjiEntries.length === 0 ? (
        <div className="kf-card p-6 text-sm text-[#57534E] md:col-span-2 dark:text-[#B5AEA4]">
          Bài học này chưa có mục Kanji riêng.
        </div>
      ) : (
        kanjiEntries.map((k) => {
          const key = `kanji-${k.character}`;
          const status = addedKeys[key] ?? (k.inSrs ? 'exists' : undefined);
          return (
            <KanjiItemCard
              key={k.character}
              kanji={k}
              status={status}
              isAddingSrs={isAddingSrs}
              onAddKanji={onAddKanji}
            />
          );
        })
      )}
    </div>
  );
});

/* ============================================================================
   Memoized Quiz Sub-View
   ============================================================================ */

interface QuizTabViewProps {
  quizQuestions: QuizQuestionDto[];
  answers: Readonly<Record<number, number>>;
  addToSrs: boolean;
  quizResult: LessonCompleteResultDto | null;
  quizError: string | null;
  isSubmitting: boolean;
  onSelectAnswer: (questionIndex: number, optionIndex: number) => void;
  onToggleAddToSrs: (checked: boolean) => void;
  onCompleteNoQuiz: () => void;
  onSubmitQuiz: () => void;
  onResetQuiz: () => void;
}

const QuizTabView = memo(function QuizTabView({
  quizQuestions,
  answers,
  addToSrs,
  quizResult,
  quizError,
  isSubmitting,
  onSelectAnswer,
  onToggleAddToSrs,
  onCompleteNoQuiz,
  onSubmitQuiz,
  onResetQuiz,
}: QuizTabViewProps) {
  return (
    <section className="kf-card kf-shadow min-w-0 p-4 sm:p-6">
      <div className="mb-5">
        <h2 className="text-xl font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">Kiểm tra nhanh cuối bài</h2>
        <p className="mt-1 text-sm text-[#57534E] dark:text-[#B5AEA4]">
          Hoàn thành mini-quiz để nhận XP, duy trì chuỗi Streak và tự động thêm thẻ mới vào bộ FSRS-5.
        </p>
      </div>

      {quizError && (
        <div className="mb-4 rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-4 py-3 text-sm font-semibold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
          {quizError}
        </div>
      )}

      {quizResult && (
        <div className="kf-fade-rise mb-6 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] p-4 shadow-[3px_3px_0_#1E293B] sm:p-5 dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:shadow-[3px_3px_0_#070605]">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] dark:border-[#5C5349]">
                <Trophy className="h-6 w-6 text-[#1E293B]" />
              </div>
              <div className="min-w-0">
                <div className="break-words text-base font-extrabold text-[#065F46] sm:text-lg dark:text-emerald-300">
                  Hoàn thành bài học! Điểm số: {quizResult.quizScore}%
                </div>
                <div className="mt-0.5 break-words text-xs font-bold text-[#065F46] dark:text-emerald-300/90">
                  {typeof quizResult.xpEarned === 'number' && `+${quizResult.xpEarned} XP`}
                  {typeof quizResult.srsCardsCreated === 'number' &&
                    ` · Đã thêm ${quizResult.srsCardsCreated} thẻ SRS mới`}
                  {typeof quizResult.currentStreak === 'number' &&
                    ` · Chuỗi ${quizResult.currentStreak} ngày`}
                </div>
              </div>
            </div>
            <Link
              href="/srs/review"
              className="kf-btn-ink inline-flex min-h-[44px] w-full items-center justify-center px-4 py-2 text-xs font-extrabold sm:min-h-[38px] sm:w-auto"
            >
              Ôn thẻ FSRS ngay
            </Link>
          </div>
        </div>
      )}

      {quizQuestions.length === 0 ? (
        <div className="space-y-4">
          <p className="text-sm text-[#57534E] dark:text-[#B5AEA4]">
            Bài học này không có câu hỏi trắc nghiệm. Bạn có thể đánh dấu hoàn thành ngay.
          </p>
          <label className="flex items-start gap-2.5 text-sm font-bold text-[#1E293B] dark:text-[#F3EFE6]">
            <input
              type="checkbox"
              checked={addToSrs}
              onChange={(e) => onToggleAddToSrs(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#1E293B] dark:accent-[#FACC15]"
            />
            <span>Tự động thêm nội dung bài học vào bộ thẻ FSRS-5 (không trùng lặp)</span>
          </label>
          <button
            type="button"
            onClick={onCompleteNoQuiz}
            disabled={isSubmitting}
            className="kf-btn-ink min-h-[44px] w-full px-5 py-2.5 text-sm font-extrabold disabled:opacity-60 sm:w-auto"
          >
            {isSubmitting ? 'Đang lưu...' : 'Đánh dấu hoàn thành bài học'}
          </button>
        </div>
      ) : (
        <div className="space-y-4 sm:space-y-5">
          {quizQuestions.map((q, qIdx) => {
            const prompt = q.prompt || `Câu ${qIdx + 1}`;
            const chosen = answers[qIdx];
            const showFeedback = Boolean(quizResult);
            return (
              <div
                key={q.id ?? qIdx}
                className="kf-cv-row min-w-0 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-3.5 sm:p-4 dark:border-[#5C5349] dark:bg-[#26221E]"
              >
                <div className="break-words whitespace-pre-line text-sm font-extrabold leading-relaxed text-[#1E293B] dark:text-[#F3EFE6]">
                  Câu {qIdx + 1}: {renderHighlightedJpText(prompt)}
                </div>
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {q.options.map((opt, optIdx) => {
                    const isSelected = chosen === optIdx;
                    const isCorrect = q.correctOptionIndex === optIdx;
                    let cls =
                      'border-[#1E293B]/30 bg-white text-[#1E293B] hover:border-[#1E293B] dark:border-[#4A423A] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:border-[#FACC15] dark:hover:bg-[#2F2A24]';
                    if (showFeedback) {
                      if (isCorrect) {
                        cls =
                          'border-[#059669] bg-[#D1FAE5] text-[#065F46] font-extrabold dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300';
                      } else if (isSelected && !isCorrect) {
                        cls =
                          'border-[#DC2626] bg-[#FEE2E2] text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300';
                      }
                    } else if (isSelected) {
                      cls =
                        'border-[#1E293B] bg-[#FACC15] text-[#1E293B] shadow-[2px_2px_0_#1E293B] dark:border-[#FACC15] dark:shadow-[2px_2px_0_#070605]';
                    }
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        disabled={showFeedback}
                        onClick={() => onSelectAnswer(qIdx, optIdx)}
                        className={`min-h-[44px] w-full break-words rounded-xl border-[1.5px] px-3.5 py-2.5 text-left text-sm font-semibold transition-[background-color,border-color,color,box-shadow] duration-150 ${cls}`}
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
                  <p className="mt-2.5 break-words whitespace-pre-line text-xs font-medium leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
                    Giải thích: {q.explanationVi}
                  </p>
                )}
              </div>
            );
          })}

          <label className="flex items-start gap-2.5 text-sm font-bold text-[#1E293B] dark:text-[#F3EFE6]">
            <input
              type="checkbox"
              checked={addToSrs}
              onChange={(e) => onToggleAddToSrs(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#1E293B] dark:accent-[#FACC15]"
            />
            <span>Tự động thêm nội dung bài học vào bộ thẻ FSRS-5 (không trùng lặp)</span>
          </label>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
            <button
              type="button"
              onClick={onSubmitQuiz}
              disabled={isSubmitting}
              className="kf-btn-ink min-h-[44px] w-full px-6 py-3 text-sm font-extrabold disabled:opacity-60 sm:w-auto"
            >
              {isSubmitting ? 'Đang chấm điểm...' : 'Nộp bài & Hoàn thành'}
            </button>
            {quizResult && (
              <button
                type="button"
                onClick={onResetQuiz}
                className="kf-btn-outline min-h-[44px] w-full px-4 py-2.5 text-xs font-bold sm:min-h-[40px] sm:w-auto"
              >
                Làm lại bài kiểm tra
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
});

/* ============================================================================
   Main Lesson Study Page Content
   ============================================================================ */

function LessonStudyContent() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const lessonId = (() => {
    const raw = params.id || '';
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  })();
  const urlTab = searchParams.get('tab');
  const urlQuery = (searchParams.get('q') || '').trim();

  const queryClient = useQueryClient();
  const { refreshUser } = useAuth();
  const { imeProps, guardEnter } = useImeGuard();

  const [selectedTab, setSelectedTab] = useState<LessonTab | null>(null);
  const [addedKeys, setAddedKeys] = useState<Record<string, 'added' | 'exists'>>({});
  const [srsNotice, setSrsNotice] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<ExportLessonSrsResponseDto | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);

  // Vocab / Grammar in-lesson filter (with useDeferredValue) + recall toggle
  const [vocabFilter, setVocabFilter] = useState(urlQuery);
  const deferredVocabFilter = useDeferredValue(vocabFilter);
  const [grammarFilter, setGrammarFilter] = useState(urlTab === 'grammar' ? urlQuery : '');
  const deferredGrammarFilter = useDeferredValue(grammarFilter);
  const [hideMeanings, setHideMeanings] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());

  // Quiz state
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [addToSrs, setAddToSrs] = useState(true);
  const [quizResult, setQuizResult] = useState<LessonCompleteResultDto | null>(null);
  const [quizError, setQuizError] = useState<string | null>(null);

  // Reset per-lesson transient UI state whenever navigating to another lesson
  useEffect(() => {
    setSelectedTab(null);
    setAddedKeys({});
    setSrsNotice(null);
    setExportResult(null);
    setExportError(null);
    setAnswers({});
    setQuizResult(null);
    setQuizError(null);
    setHideMeanings(false);
    setRevealedIds(new Set());
    setVocabFilter(urlTab === 'grammar' ? '' : urlQuery);
    setGrammarFilter(urlTab === 'grammar' ? urlQuery : '');

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setSpeakingKey(null);
  }, [lessonId, urlTab, urlQuery]);

  // Cancel any active speech synthesis when leaving page
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const { data: lesson, isLoading, error } = useQuery({
    queryKey: ['lesson', lessonId],
    queryFn: () => curriculumApi.getLesson(lessonId),
    enabled: Boolean(lessonId),
  });

  const speakJapanese = useCallback((key: string, text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const clean = stripBracketsForSpeech(text);
    if (!clean) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = 'ja-JP';
      utter.rate = 0.92;
      utter.onstart = () => setSpeakingKey(key);
      utter.onend = () => setSpeakingKey((cur) => (cur === key ? null : cur));
      utter.onerror = () => setSpeakingKey((cur) => (cur === key ? null : cur));
      setSpeakingKey(key);
      window.speechSynthesis.speak(utter);
    } catch {
      setSpeakingKey(null);
    }
  }, []);

  const addSrsMutation = useMutation({
    mutationFn: async (input: {
      key: string;
      sourceType: 'vocab' | 'kanji' | 'grammar';
      sourceRefId: string;
      frontText: string;
      reading?: string;
      meaningVi: string;
      contextSentence?: string;
      tags?: string[];
    }) => {
      try {
        await srsApi.createCard({
          sourceType: input.sourceType,
          sourceRefId: input.sourceRefId,
          frontText: input.frontText,
          reading: input.reading,
          meaningVi: input.meaningVi,
          contextSentence: input.contextSentence,
          tags: input.tags,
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

  const exportLessonMutation = useMutation({
    mutationFn: () => curriculumApi.exportLessonToSrs(lessonId),
    onSuccess: (res) => {
      setExportResult(res);
      setExportError(null);
      void queryClient.invalidateQueries({ queryKey: ['lesson', lessonId] });
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setExportError(
        err instanceof ApiError
          ? err.message
          : 'Không thể lưu cả bài học vào bộ thẻ FSRS-5 lúc này.',
      );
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

  const totalExportableItems = vocabItems.length + kanjiEntries.length + grammarPoints.length;

  // Dynamically hide empty content tabs (keep Quiz/Complete tab always available)
  const visibleTabs = useMemo(() => {
    const allTabs: { id: LessonTab; label: string; count: number; icon: typeof BookOpen }[] = [
      { id: 'vocab', label: 'Từ vựng', count: vocabItems.length, icon: BookA },
      { id: 'grammar', label: 'Ngữ pháp', count: grammarPoints.length, icon: BookOpen },
      { id: 'kanji', label: 'Kanji', count: kanjiEntries.length, icon: Languages },
      {
        id: 'quiz',
        label: quizQuestions.length > 0 ? 'Kiểm tra nhanh' : 'Hoàn thành',
        count: quizQuestions.length,
        icon: ClipboardCheck,
      },
    ];
    return allTabs.filter((t) => t.id === 'quiz' || t.count > 0);
  }, [vocabItems.length, grammarPoints.length, kanjiEntries.length, quizQuestions.length]);

  // Auto-select valid URL ?tab= or first non-empty tab (never hardcode 'vocab'!)
  const defaultTab = useMemo<LessonTab>(() => {
    if (!lesson) return 'quiz';
    if (urlTab === 'vocab' && vocabItems.length > 0) return 'vocab';
    if (urlTab === 'grammar' && grammarPoints.length > 0) return 'grammar';
    if (urlTab === 'kanji' && kanjiEntries.length > 0) return 'kanji';
    if (urlTab === 'quiz') return 'quiz';
    if (vocabItems.length > 0) return 'vocab';
    if (grammarPoints.length > 0) return 'grammar';
    if (kanjiEntries.length > 0) return 'kanji';
    return 'quiz';
  }, [lesson, urlTab, vocabItems.length, grammarPoints.length, kanjiEntries.length]);

  const activeTab: LessonTab =
    selectedTab && visibleTabs.some((t) => t.id === selectedTab) ? selectedTab : defaultTab;

  const assistantContext = useMemo<AssistantContextPayload | null>(() => {
    if (!lesson) return null;
    const tabLabels: Record<LessonTab, string> = {
      vocab: 'Từ vựng',
      grammar: 'Ngữ pháp',
      kanji: 'Kanji',
      quiz: 'Kiểm tra nhanh',
    };
    return {
      pageType: 'lesson',
      title: lesson.title,
      level: toJlptLevel(lesson.course?.jlptLevel),
      sectionName: lesson.unit?.title
        ? `${lesson.unit.title} · ${tabLabels[activeTab]}`
        : tabLabels[activeTab],
    };
  }, [lesson, activeTab]);

  useRegisterAssistantContext(assistantContext);

  const filteredVocab = useMemo(() => {
    const q = deferredVocabFilter.trim().toLowerCase();
    if (!q) return vocabItems;
    return vocabItems.filter((v) => {
      const posLabel = formatPosBadge(v.partOfSpeech).toLowerCase();
      return (
        v.word.toLowerCase().includes(q) ||
        (v.reading || '').toLowerCase().includes(q) ||
        v.meaningVi.toLowerCase().includes(q) ||
        (v.exampleJp || '').toLowerCase().includes(q) ||
        (v.exampleVi || '').toLowerCase().includes(q) ||
        (v.partOfSpeech || '').toLowerCase().includes(q) ||
        posLabel.includes(q)
      );
    });
  }, [vocabItems, deferredVocabFilter]);

  const filteredGrammar = useMemo(() => {
    const q = deferredGrammarFilter.trim().toLowerCase();
    if (!q) return grammarPoints;
    return grammarPoints.filter((g) => {
      return (
        g.title.toLowerCase().includes(q) ||
        (g.structure || '').toLowerCase().includes(q) ||
        g.meaningVi.toLowerCase().includes(q) ||
        (g.explanationVi || '').toLowerCase().includes(q)
      );
    });
  }, [grammarPoints, deferredGrammarFilter]);

  // Stable refs for callbacks passed to memoized sub-views
  const addSrsMutateRef = useRef(addSrsMutation.mutate);
  addSrsMutateRef.current = addSrsMutation.mutate;
  const courseJlptRef = useRef(course?.jlptLevel);
  courseJlptRef.current = course?.jlptLevel;

  const toggleRevealMeaning = useCallback((id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleToggleHideMeanings = useCallback(() => {
    setHideMeanings((v) => !v);
    setRevealedIds(new Set());
  }, []);

  const handleFilterEnterGuard = useMemo(() => guardEnter(() => undefined), [guardEnter]);

  const handleAddVocab = useCallback((v: VocabItemDto) => {
    const context = v.exampleJp
      ? `${stripBracketsForSpeech(v.exampleJp)}${v.exampleVi ? ` (${v.exampleVi})` : ''}`.slice(
          0,
          1000,
        )
      : undefined;
    addSrsMutateRef.current({
      key: `vocab-${v.id}`,
      sourceType: 'vocab',
      sourceRefId: v.id,
      frontText: v.word.slice(0, 500),
      reading: v.reading ? v.reading.slice(0, 250) : undefined,
      meaningVi: v.meaningVi.slice(0, 1000),
      contextSentence: context,
      tags: [courseJlptRef.current || v.jlptLevel, 'vocab'].filter((t): t is string => Boolean(t)),
    });
  }, []);

  const handleAddKanji = useCallback((k: KanjiEntryDto) => {
    const readingParts = [
      k.onyomi?.length ? `On: ${k.onyomi.join(', ')}` : '',
      k.kunyomi?.length ? `Kun: ${k.kunyomi.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    addSrsMutateRef.current({
      key: `kanji-${k.character}`,
      sourceType: 'kanji',
      sourceRefId: k.character,
      frontText: k.character,
      reading: readingParts ? readingParts.slice(0, 250) : undefined,
      meaningVi: `${k.hanViet ? `[${k.hanViet}] ` : ''}${k.meaningVi}`.slice(0, 1000),
      tags: [courseJlptRef.current || k.jlptLevel || '', 'kanji'].filter(Boolean),
    });
  }, []);

  const handleAddGrammar = useCallback((g: GrammarPointDto) => {
    const examples = g.examplesJson ?? g.examples ?? [];
    const firstEx = examples[0];
    const contextSentence = firstEx
      ? `${stripBracketsForSpeech(firstEx.jp)}${firstEx.vi ? ` (${firstEx.vi})` : ''}`.slice(
          0,
          1000,
        )
      : undefined;
    const compactStructure = g.structure
      ? g.structure.replace(/\s+/g, ' ').trim().slice(0, 250)
      : undefined;

    addSrsMutateRef.current({
      key: `grammar-${g.id}`,
      sourceType: 'grammar',
      sourceRefId: g.id,
      frontText: g.title.slice(0, 500),
      reading: compactStructure || undefined,
      meaningVi: g.meaningVi.slice(0, 1000),
      contextSentence,
      tags: [courseJlptRef.current || g.jlptLevel, 'grammar'].filter((t): t is string =>
        Boolean(t),
      ),
    });
  }, []);

  const handleSelectAnswer = useCallback((qIdx: number, optIdx: number) => {
    setAnswers((prev) => ({ ...prev, [qIdx]: optIdx }));
  }, []);

  const handleCompleteNoQuiz = useCallback(() => {
    completeMutation.mutate({ answers: [], addToSrs });
  }, [completeMutation, addToSrs]);

  const handleSubmitQuiz = useCallback(() => {
    setQuizError(null);
    if (quizQuestions.length > 0 && Object.keys(answers).length < quizQuestions.length) {
      setQuizError('Vui lòng chọn đáp án cho tất cả câu hỏi trước khi nộp bài.');
      return;
    }
    const ordered = quizQuestions.map((_, idx) => answers[idx] ?? 0);
    completeMutation.mutate({ answers: ordered, addToSrs });
  }, [quizQuestions, answers, addToSrs, completeMutation]);

  const handleResetQuiz = useCallback(() => {
    setAnswers({});
    setQuizResult(null);
  }, []);

  const headerMetaParts = useMemo(() => {
    if (!lesson) return [];
    const parts: string[] = [`Thời lượng ước tính: ${lesson.estimatedMinutes} phút`];
    if (vocabItems.length > 0) parts.push(`${vocabItems.length} từ vựng`);
    if (grammarPoints.length > 0) parts.push(`${grammarPoints.length} mẫu ngữ pháp`);
    if (kanjiEntries.length > 0) parts.push(`${kanjiEntries.length} Kanji`);
    if (quizQuestions.length > 0) parts.push(`${quizQuestions.length} câu quiz`);
    return parts;
  }, [lesson, vocabItems.length, grammarPoints.length, kanjiEntries.length, quizQuestions.length]);

  const tabGridClass =
    visibleTabs.length <= 2
      ? 'grid-cols-2'
      : visibleTabs.length === 3
        ? 'grid-cols-3'
        : 'grid-cols-2 sm:grid-cols-4';

  return (
    <div className="min-h-[calc(100dvh-4.1rem)] overflow-x-clip bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
      <main className="mx-auto w-full max-w-5xl min-w-0 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 sm:mb-5 sm:gap-3">
          <Link
            href={course?.code ? `/courses/${encodeURIComponent(course.code)}` : '/courses'}
            className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-bold text-[#57534E] hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:text-[#F3EFE6]"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span className="break-words">
              {course ? `Quay lại ${course.code}` : 'Quay lại khóa học'}
            </span>
          </Link>
          {lesson?.progress?.status === 'completed' && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#059669] bg-[#D1FAE5] px-3 py-1 text-xs font-extrabold text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              Đã hoàn thành
              {typeof lesson.progress.quizScore === 'number'
                ? ` · Quiz ${lesson.progress.quizScore}%`
                : ''}
            </span>
          )}
        </div>

        {isLoading ? (
          <div className="space-y-4">
            <div className="h-32 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-[#FBF2D5] dark:border-[#36302A] dark:bg-[#2D2516]" />
            <div className="h-72 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
          </div>
        ) : error || !lesson ? (
          <div className="kf-card p-6 text-sm font-semibold text-[#DC2626] dark:text-red-300">
            Không thể tải nội dung bài học.
          </div>
        ) : (
          <>
            {/* Lesson Header + 1-Click Export to FSRS-5 CTA */}
            <section className="kf-card kf-shadow mb-6 min-w-0 bg-[#FBF2D5] p-4 sm:p-6 dark:bg-[#2D2516]">
              <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {course?.jlptLevel && <JlptBadge level={course.jlptLevel} prefix="JLPT " />}
                    {lesson.unit?.title && (
                      <span className="break-words text-xs font-bold text-[#92400E] dark:text-[#FBBF24]">
                        {lesson.unit.title}
                      </span>
                    )}
                  </div>
                  <h1 className="mt-2 break-words text-xl font-extrabold tracking-tight text-[#1E293B] sm:text-3xl dark:text-[#F3EFE6]">
                    {lesson.title}
                  </h1>
                  <p className="mt-1.5 break-words text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                    {headerMetaParts.join(' · ')}
                  </p>
                </div>

                {totalExportableItems > 0 && (
                  <button
                    type="button"
                    onClick={() => exportLessonMutation.mutate()}
                    disabled={exportLessonMutation.isPending}
                    className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] px-4 py-2.5 text-xs font-extrabold text-[#1E293B] shadow-[3px_3px_0_#1E293B] transition-[transform,background-color,opacity] duration-150 hover:bg-[#FDE047] active:translate-y-0.5 disabled:opacity-60 lg:w-auto dark:border-[#5C5349] dark:shadow-[3px_3px_0_#070605]"
                  >
                    {exportLessonMutation.isPending ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                    ) : (
                      <Layers className="h-4 w-4 shrink-0" />
                    )}
                    <span className="text-center">
                      {exportLessonMutation.isPending
                        ? 'Đang lưu vào Flashcard...'
                        : 'Lưu cả bài vào Flashcard (FSRS-5)'}
                    </span>
                  </button>
                )}
              </div>
            </section>

            {/* 1-Click Lesson SRS Export Feedback Banner */}
            {exportResult && (
              <div className="kf-fade-rise mb-5 flex min-w-0 flex-col justify-between gap-3 rounded-2xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] px-4 py-3.5 text-sm font-bold text-[#065F46] shadow-[3px_3px_0_#1E293B] sm:flex-row sm:items-center dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300 dark:shadow-[3px_3px_0_#070605]">
                <span className="flex min-w-0 items-start gap-2 sm:items-center">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 sm:mt-0" />
                  <span className="break-words">
                    Đã thêm {exportResult.addedCount} thẻ vào bộ &apos;{exportResult.deckName}&apos;
                    {' '}(bỏ qua {exportResult.skippedCount} thẻ trùng)
                  </span>
                </span>
                <div className="flex w-full shrink-0 flex-wrap items-center justify-end gap-3 sm:w-auto sm:self-center">
                  <Link
                    href={`/srs/review?deckId=${encodeURIComponent(exportResult.deckId)}&focus=1`}
                    className="kf-btn-ink inline-flex min-h-[40px] items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold sm:min-h-0"
                  >
                    <span>Ôn ngay bộ bài này</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => setExportResult(null)}
                    className="min-h-[36px] px-1 text-xs font-extrabold underline sm:min-h-0"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            )}

            {exportError && (
              <div className="mb-5 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-4 py-2.5 text-sm font-bold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300">
                <span className="min-w-0 flex-1 break-words">{exportError}</span>
                <button
                  type="button"
                  onClick={() => setExportError(null)}
                  className="shrink-0 text-xs font-extrabold underline"
                >
                  Đóng
                </button>
              </div>
            )}

            {/* Single-Card SRS Toast Banner */}
            {srsNotice && (
              <div className="kf-fade-rise mb-5 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] px-4 py-2.5 text-sm font-bold text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                <span className="flex min-w-0 flex-1 items-start gap-2 sm:items-center">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 sm:mt-0" />
                  <span className="break-words">{srsNotice}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSrsNotice(null)}
                  className="shrink-0 text-xs font-extrabold underline"
                >
                  Đóng
                </button>
              </div>
            )}

            {/* Dynamic Non-Empty Study Tabs (Horizontal scroll strip on narrow phones, grid on sm+) */}
            <div className="mb-6 w-full min-w-0 max-w-full overflow-x-auto pb-1.5 touch-pan-x [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <div
                role="tablist"
                className={`flex w-max min-w-full gap-2 sm:grid sm:w-full sm:min-w-0 sm:gap-2.5 ${tabGridClass}`}
              >
                {visibleTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSelectedTab(tab.id)}
                      className={`flex min-h-[44px] flex-1 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border-[1.5px] px-3.5 py-2.5 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 sm:min-h-0 sm:shrink sm:gap-2 sm:py-3 sm:text-sm sm:whitespace-normal ${
                        active
                          ? 'border-[#1E293B] bg-[#1E293B] text-white shadow-[3px_3px_0_#FACC15] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                          : 'border-[#1E293B] bg-white text-[#1E293B] hover:bg-[#FEF6D8] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{tab.label}</span>
                      {(tab.count > 0 || tab.id !== 'quiz') && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                            active
                              ? 'bg-[#FACC15] text-[#1E293B]'
                              : 'bg-[#FBF2D5] text-[#92400E] dark:bg-[#2D2516] dark:text-amber-300'
                          }`}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* TAB 1: TỪ VỰNG */}
            {activeTab === 'vocab' && (
              <VocabTabView
                totalCount={vocabItems.length}
                filteredVocab={filteredVocab}
                vocabFilter={vocabFilter}
                hideMeanings={hideMeanings}
                revealedIds={revealedIds}
                addedKeys={addedKeys}
                speakingKey={speakingKey}
                urlQuery={urlQuery}
                isAddingSrs={addSrsMutation.isPending}
                imeProps={imeProps}
                onFilterChange={setVocabFilter}
                onGuardEnter={handleFilterEnterGuard}
                onToggleHideMeanings={handleToggleHideMeanings}
                onToggleReveal={toggleRevealMeaning}
                onSpeak={speakJapanese}
                onAddVocab={handleAddVocab}
              />
            )}

            {/* TAB 2: NGỮ PHÁP */}
            {activeTab === 'grammar' && (
              <GrammarTabView
                totalCount={grammarPoints.length}
                filteredGrammar={filteredGrammar}
                grammarFilter={grammarFilter}
                addedKeys={addedKeys}
                speakingKey={speakingKey}
                urlQuery={urlQuery}
                isAddingSrs={addSrsMutation.isPending}
                imeProps={imeProps}
                onFilterChange={setGrammarFilter}
                onGuardEnter={handleFilterEnterGuard}
                onSpeak={speakJapanese}
                onAddGrammar={handleAddGrammar}
              />
            )}

            {/* TAB 3: KANJI */}
            {activeTab === 'kanji' && (
              <KanjiTabView
                kanjiEntries={kanjiEntries}
                addedKeys={addedKeys}
                isAddingSrs={addSrsMutation.isPending}
                onAddKanji={handleAddKanji}
              />
            )}

            {/* TAB 4: KIỂM TRA NHANH (MINI-QUIZ) */}
            {activeTab === 'quiz' && (
              <QuizTabView
                quizQuestions={quizQuestions}
                answers={answers}
                addToSrs={addToSrs}
                quizResult={quizResult}
                quizError={quizError}
                isSubmitting={completeMutation.isPending}
                onSelectAnswer={handleSelectAnswer}
                onToggleAddToSrs={setAddToSrs}
                onCompleteNoQuiz={handleCompleteNoQuiz}
                onSubmitQuiz={handleSubmitQuiz}
                onResetQuiz={handleResetQuiz}
              />
            )}

            {/* Lesson Navigation Footer (← Bài trước / Bài tiếp theo →) */}
            {(lesson.prevLesson || lesson.nextLesson) && (
              <nav
                aria-label="Điều hướng bài học"
                className="mt-8 grid grid-cols-1 gap-3 border-t-[1.5px] border-[#1E293B]/15 pt-6 sm:grid-cols-2 dark:border-[#36302A]"
              >
                {lesson.prevLesson ? (
                  <Link
                    href={`/lessons/${encodeURIComponent(lesson.prevLesson.id)}`}
                    className="kf-card kf-shadow kf-card-interactive group flex min-h-[60px] min-w-0 items-center gap-3 bg-white p-3.5 transition-[transform,background-color] duration-150 hover:bg-[#FEF9E7] sm:p-4 dark:bg-[#1D1A17] dark:hover:bg-[#2F2A24]"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] text-[#1E293B] transition-[transform,background-color] duration-150 group-hover:-translate-x-0.5 group-hover:bg-[#FACC15] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:group-hover:text-[#1E293B]">
                      <ArrowLeft className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#92400E] dark:text-[#FBBF24]">
                        ← Bài trước
                      </div>
                      <div className="mt-0.5 line-clamp-2 break-words text-sm font-extrabold text-[#1E293B] sm:truncate dark:text-[#F3EFE6]">
                        {lesson.prevLesson.title}
                      </div>
                      {lesson.prevLesson.unitTitle &&
                        lesson.prevLesson.unitTitle !== lesson.unit?.title && (
                          <div className="truncate text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                            {lesson.prevLesson.unitTitle}
                          </div>
                        )}
                    </div>
                  </Link>
                ) : (
                  <div className="hidden sm:block" />
                )}

                {lesson.nextLesson ? (
                  <Link
                    href={`/lessons/${encodeURIComponent(lesson.nextLesson.id)}`}
                    className="kf-card kf-shadow kf-card-interactive group flex min-h-[60px] min-w-0 items-center justify-end gap-3 bg-white p-3.5 text-right transition-[transform,background-color] duration-150 hover:bg-[#FEF9E7] sm:p-4 dark:bg-[#1D1A17] dark:hover:bg-[#2F2A24]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#92400E] dark:text-[#FBBF24]">
                        Bài tiếp theo →
                      </div>
                      <div className="mt-0.5 line-clamp-2 break-words text-sm font-extrabold text-[#1E293B] sm:truncate dark:text-[#F3EFE6]">
                        {lesson.nextLesson.title}
                      </div>
                      {lesson.nextLesson.unitTitle &&
                        lesson.nextLesson.unitTitle !== lesson.unit?.title && (
                          <div className="truncate text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                            {lesson.nextLesson.unitTitle}
                          </div>
                        )}
                    </div>
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] text-[#1E293B] transition-transform duration-150 group-hover:translate-x-0.5 dark:border-[#5C5349]">
                      <ArrowRight className="h-4 w-4" />
                    </div>
                  </Link>
                ) : (
                  <div className="hidden sm:block" />
                )}
              </nav>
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
      <Suspense
        fallback={
          <div className="min-h-[calc(100dvh-4.1rem)] overflow-x-clip bg-[#FCF9F0] text-[#1E293B] dark:bg-[#141210] dark:text-[#F3EFE6]">
            <main className="mx-auto w-full max-w-5xl min-w-0 px-4 py-6 sm:px-6 sm:py-8">
              <div className="space-y-4">
                <div className="h-32 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-[#FBF2D5] dark:border-[#36302A] dark:bg-[#2D2516]" />
                <div className="h-72 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white dark:border-[#36302A] dark:bg-[#1D1A17]" />
              </div>
            </main>
          </div>
        }
      >
        <LessonStudyContent />
      </Suspense>
    </RequireAuth>
  );
}
