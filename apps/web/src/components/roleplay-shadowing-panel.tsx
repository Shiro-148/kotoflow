'use client';

import Link from 'next/link';
import {
  memo,
  type MutableRefObject,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  BookMarked,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Headphones,
  History,
  Info,
  Lightbulb,
  Loader2,
  LogIn,
  MessageSquareText,
  Mic,
  MicOff,
  Play,
  Plus,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  User,
  Volume2,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import {
  FuriganaToken,
  ReadingWordLookupPanel,
  type SelectedReadingWord,
} from '@/components/furigana-token';
import { PaginationBar } from '@/components/pagination-bar';
import { JlptBadge } from '@/components/ui-helpers';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { aiApi, ApiError, srsApi } from '@/lib/api';
import type {
  AiMessageDto,
  AiScenarioDto,
  AiSessionDto,
  AiSuggestedReplyDto,
  FuriganaMode,
  JlptLevel,
  ReadingTokenDto,
} from '@/lib/types';

const FURIGANA_OPTIONS: { value: FuriganaMode; label: string }[] = [
  { value: 'all', label: 'Hiện hết' },
  { value: 'above_level', label: 'Thông minh' },
  { value: 'off', label: 'Ẩn' },
];

const TTS_SPEED_OPTIONS: readonly number[] = [0.75, 1.0];
const SCENARIO_LEVEL_FILTERS = ['ALL', 'N5', 'N4', 'N3', 'N2'] as const;
type ScenarioLevelFilter = (typeof SCENARIO_LEVEL_FILTERS)[number];
const DEFAULT_SCENARIO_PAGE_SIZE = 12;
const SCENARIO_PAGE_SIZE_OPTIONS = [12, 24];

function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

const DEFAULT_WAVEFORM = [22, 38, 56, 30, 64, 42, 28, 52];

interface BrowserSpeechRecognitionEvent {
  results: {
    length: number;
    [index: number]: {
      isFinal?: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

interface MessageShadowRecording {
  url: string;
  transcript?: string;
  similarity?: number;
}

interface SaveSentencePayload {
  key: string;
  frontText: string;
  reading?: string;
  meaningVi: string;
  contextSentence?: string;
  tags?: string[];
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function normalizeJapaneseForMatch(text: string): string {
  return text.replace(/[\s、。！？「」『』（）()・…,.!?：:]/g, '').trim();
}

function computeTranscriptSimilarity(target: string, spoken: string): number {
  const a = normalizeJapaneseForMatch(target);
  const b = normalizeJapaneseForMatch(spoken);
  if (!a || !b) return 0;
  if (a === b) return 100;
  if (a.length < 2 || b.length < 2) {
    let matches = 0;
    for (const ch of b) {
      if (a.includes(ch)) matches += 1;
    }
    return Math.min(100, Math.round((matches / Math.max(a.length, b.length)) * 100));
  }

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i += 1) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) ?? 0) + 1);
  }
  let overlap = 0;
  for (let i = 0; i < b.length - 1; i += 1) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) ?? 0;
    if (count > 0) {
      overlap += 1;
      bigramsA.set(bg, count - 1);
    }
  }
  const totalBigrams = a.length - 1 + (b.length - 1);
  return Math.min(100, Math.round((2 * overlap * 100) / Math.max(1, totalBigrams)));
}

function getMessageSender(msg: AiMessageDto): 'user' | 'assistant' {
  const raw = (msg.sender || msg.role || 'assistant').toLowerCase();
  return raw === 'user' ? 'user' : 'assistant';
}

function getMessageJp(msg: AiMessageDto): string {
  return msg.contentJp || msg.content || '';
}

function getMessageVi(msg: AiMessageDto): string | null {
  return msg.translationVi ?? msg.replyVi ?? null;
}

function getMessageSuggestions(msg: AiMessageDto): AiSuggestedReplyDto[] {
  if (Array.isArray(msg.suggestedReplies) && msg.suggestedReplies.length > 0) {
    return msg.suggestedReplies;
  }
  if (Array.isArray(msg.suggestionsJson) && msg.suggestionsJson.length > 0) {
    return msg.suggestionsJson;
  }
  return [];
}

function getSuggestionToneMeta(item: AiSuggestedReplyDto): { label: string; style: string } {
  const tone = (item.tone || '').toLowerCase();
  const label =
    item.toneLabelVi ||
    item.tone_label_vi ||
    (tone === 'basic' ? 'Cơ bản' : tone === 'polite' ? 'Lịch sự' : 'Mở rộng');

  if (tone === 'basic') {
    return {
      label,
      style:
        'bg-[#E0F2FE] text-[#075985] border-[#1E293B] dark:border-sky-700/60 dark:bg-sky-950/50 dark:text-sky-300',
    };
  }
  if (tone === 'polite') {
    return {
      label,
      style:
        'bg-[#FEF3C7] text-[#92400E] border-[#1E293B] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300',
    };
  }
  return {
    label,
    style:
      'bg-[#FFE4E6] text-[#9F1239] border-[#1E293B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300',
  };
}

function getSessionDisplayTitle(session: AiSessionDto, scenarios: AiScenarioDto[]): string {
  if (session.scenarioTitle) return session.scenarioTitle;
  if (session.scenario?.titleVi) return session.scenario.titleVi;
  if (session.scenario?.title) return session.scenario.title;
  const code = session.scenarioCode || session.scenario?.code || session.scenario?.slug;
  if (code) {
    const matched = scenarios.find((s) => s.code === code);
    if (matched) return matched.title;
  }
  return `Hội thoại JLPT ${session.jlptLevel}`;
}

function pickJapaneseVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  try {
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return null;
    const exactJa = voices.find((v) => v.lang.toLowerCase() === 'ja-jp');
    if (exactJa) return exactJa;
    return voices.find((v) => v.lang.toLowerCase().startsWith('ja')) ?? null;
  } catch {
    return null;
  }
}

interface RoleplayScenarioCardProps {
  scenario: AiScenarioDto;
  ttsSupported: boolean;
  isSpeakingPreview: boolean;
  isCreatingThis: boolean;
  isCreatingAny: boolean;
  onSpeakPreview: (key: string, text: string) => void;
  onStartScenario: (scenario: AiScenarioDto) => void;
}

const RoleplayScenarioCard = memo(function RoleplayScenarioCard({
  scenario: sc,
  ttsSupported,
  isSpeakingPreview,
  isCreatingThis,
  isCreatingAny,
  onSpeakPreview,
  onStartScenario,
}: RoleplayScenarioCardProps) {
  const previewKey = `starter-${sc.code}`;

  return (
    <article className="kf-cv-card kf-card-interactive flex min-w-0 flex-col justify-between rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] p-4 hover:bg-white hover:shadow-[3px_3px_0_#1E293B] dark:border-[#5C5349] dark:bg-[#26221E] dark:hover:bg-[#2F2A24] dark:hover:shadow-[3px_3px_0_#070605]">
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-2">
          <JlptBadge level={sc.jlptLevel} prefix="JLPT " className="shrink-0" />
          <span className="min-w-0 truncate text-[11px] font-bold text-[#92400E] dark:text-amber-300">
            {sc.persona}
          </span>
        </div>
        <h3 className="mt-2.5 break-words text-base font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
          {sc.title}
        </h3>
        <p className="mt-1 break-words text-xs leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
          {sc.descriptionVi}
        </p>
        <div className="mt-3 rounded-xl border border-[#E7E0CC] bg-white px-3 py-2 text-xs dark:border-[#36302A] dark:bg-[#1D1A17]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 break-words font-bold text-[#1E293B] dark:text-[#F3EFE6]">
              {sc.starterJp}
            </div>
            {ttsSupported && (
              <button
                type="button"
                onClick={() => onSpeakPreview(previewKey, sc.starterJp)}
                title="Nghe thử câu mở đầu"
                aria-label="Nghe thử câu mở đầu"
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors duration-150 ${
                  isSpeakingPreview
                    ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B] dark:border-[#5C5349]'
                    : 'border-[#1E293B]/25 bg-[#FCF9F0] text-[#57534E] hover:border-[#1E293B] hover:bg-[#FEF3C7] hover:text-[#1E293B] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:border-[#FACC15] dark:hover:bg-[#2D2516] dark:hover:text-[#FACC15]'
                }`}
              >
                <Volume2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {sc.starterVi && (
            <div className="mt-0.5 break-words text-[11px] text-[#57534E] dark:text-[#B5AEA4]">
              {sc.starterVi}
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => onStartScenario(sc)}
        disabled={isCreatingAny}
        className="kf-btn-ink mt-4 flex min-h-[42px] w-full items-center justify-center gap-2 py-2.5 text-xs font-extrabold disabled:opacity-60 sm:min-h-[38px]"
      >
        {isCreatingThis ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <MessageSquareText className="h-3.5 w-3.5" />
        )}
        Bắt đầu hội thoại
      </button>
    </article>
  );
});

interface RoleplayMessageBubbleProps {
  msg: AiMessageDto;
  sessionJlptLevel: string;
  furiganaMode: FuriganaMode;
  userLevel: string;
  showTranslations: boolean;
  ttsSupported: boolean;
  ttsSpeed: number;
  micDisabled: boolean;
  micDisabledReason: string;
  isSpeakingThis: boolean;
  isRecordingThis: boolean;
  liveTranscriptForThis: string;
  recording: MessageShadowRecording | undefined;
  isPlayingThisVoice: boolean;
  savedStatus: 'added' | 'exists' | undefined;
  isSavingThisSrs: boolean;
  selectedTokenSurface: string | null;
  waveformBarRefs: MutableRefObject<(HTMLSpanElement | null)[]>;
  onSpeak: (key: string, text: string) => void;
  onToggleMic: (msgId: string, targetJapanese: string) => void;
  onPlayRecordedVoice: (msgId: string) => void;
  onSaveSentenceToSrs: (payload: SaveSentencePayload) => void;
  onSelectWord: (word: SelectedReadingWord) => void;
}

const RoleplayMessageBubble = memo(function RoleplayMessageBubble({
  msg,
  sessionJlptLevel,
  furiganaMode,
  userLevel,
  showTranslations,
  ttsSupported,
  ttsSpeed,
  micDisabled,
  micDisabledReason,
  isSpeakingThis,
  isRecordingThis,
  liveTranscriptForThis,
  recording,
  isPlayingThisVoice,
  savedStatus,
  isSavingThisSrs,
  selectedTokenSurface,
  waveformBarRefs,
  onSpeak,
  onToggleMic,
  onPlayRecordedVoice,
  onSaveSentenceToSrs,
  onSelectWord,
}: RoleplayMessageBubbleProps) {
  const isUser = getMessageSender(msg) === 'user';
  const textJp = getMessageJp(msg);
  const textVi = getMessageVi(msg);
  const saveKey = `msg-${msg.id}`;
  const ttsKey = `msg-tts-${msg.id}`;

  const handleSelectToken = useCallback(
    (token: ReadingTokenDto) => {
      onSelectWord({
        token,
        sentenceText: textJp,
      });
    },
    [onSelectWord, textJp],
  );

  const tokens = msg.tokensJson;

  return (
    <div className={`flex gap-2 sm:gap-3 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}>
      <div
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] sm:h-8 sm:w-8 dark:border-[#5C5349] ${
          isUser
            ? 'bg-[#1E293B] text-white dark:bg-[#F3EFE6] dark:text-[#141210]'
            : 'bg-[#FACC15] text-[#1E293B]'
        }`}
      >
        {isUser ? (
          <User className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
        ) : (
          <Bot className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
        )}
      </div>

      <div
        className={`min-w-0 max-w-[92%] break-words rounded-2xl border-[1.5px] border-[#1E293B] px-3 py-2.5 sm:max-w-[82%] sm:px-4 sm:py-3 ${
          isUser
            ? 'bg-[#1E293B] text-white dark:border-[#FACC15]/60 dark:bg-[#2D2516] dark:text-[#F3EFE6]'
            : 'bg-white text-[#1E293B] shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[2px_2px_0_#070605]'
        }`}
      >
        <div className="break-words text-[15px] font-semibold leading-relaxed">
          {isUser ? (
            textJp
          ) : Array.isArray(tokens) && tokens.length > 0 ? (
            <span className="jp-furigana">
              {tokens.map((tok, idx) => (
                <FuriganaToken
                  key={`${tok.surface}-${idx}`}
                  token={tok}
                  furiganaMode={furiganaMode}
                  userLevel={userLevel}
                  isSelected={selectedTokenSurface === tok.surface}
                  onSelect={handleSelectToken}
                />
              ))}
            </span>
          ) : (
            <span>{textJp}</span>
          )}
        </div>

        {!isUser && showTranslations && textVi && (
          <p className="mt-2 break-words border-t border-[#EFE8D5] pt-2 text-xs font-medium text-[#57534E] dark:border-[#36302A] dark:text-[#B5AEA4]">
            {textVi}
          </p>
        )}

        {!isUser && textJp && (
          <div className="mt-2.5 space-y-2 border-t border-[#EFE8D5]/70 pt-2 dark:border-[#36302A]">
            <div className="flex flex-wrap items-center gap-1.5">
              {/* 1. Nghe mẫu (TTS) */}
              <button
                type="button"
                onClick={() => onSpeak(ttsKey, textJp)}
                disabled={!ttsSupported}
                title={
                  ttsSupported
                    ? `Nghe mẫu giọng tiếng Nhật (${ttsSpeed === 1 ? '1.0x' : `${ttsSpeed}x`})`
                    : 'Trình duyệt không hỗ trợ phát TTS tiếng Nhật'
                }
                className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-extrabold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-0 sm:py-1 ${
                  isSpeakingThis
                    ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B] dark:border-[#5C5349]'
                    : 'border-[#1E293B]/35 bg-[#E0F2FE] text-[#075985] hover:border-[#1E293B] hover:bg-[#BAE6FD] dark:border-sky-700/60 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:border-sky-500 dark:hover:bg-sky-900/60'
                }`}
              >
                {isSpeakingThis ? (
                  <>
                    <Square className="h-2.5 w-2.5 fill-current" />
                    Dừng ({ttsSpeed === 1 ? '1.0x' : `${ttsSpeed}x`})
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3 w-3" />
                    Nghe mẫu ({ttsSpeed === 1 ? '1.0x' : `${ttsSpeed}x`})
                  </>
                )}
              </button>

              {/* 2. Nhại giọng (Mic Recorder) */}
              <button
                type="button"
                onClick={() => onToggleMic(msg.id, textJp)}
                disabled={micDisabled}
                title={
                  micDisabled
                    ? micDisabledReason
                    : isRecordingThis
                      ? 'Dừng ghi âm nhại giọng'
                      : 'Ghi âm giọng của bạn để nhại theo câu này'
                }
                className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-extrabold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-0 sm:py-1 ${
                  isRecordingThis
                    ? 'border-[#1E293B] bg-[#DC2626] text-white dark:border-red-500'
                    : 'border-[#1E293B]/35 bg-white text-[#1E293B] hover:border-[#1E293B] hover:bg-[#FEE2E2] dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:border-red-700/60 dark:hover:bg-red-950/50 dark:hover:text-red-300'
                }`}
              >
                {micDisabled ? (
                  <>
                    <MicOff className="h-3 w-3 text-[#57534E] dark:text-[#8E867B]" />
                    Nhại giọng
                  </>
                ) : isRecordingThis ? (
                  <>
                    <Square className="h-2.5 w-2.5 fill-white" />
                    Dừng ghi
                  </>
                ) : (
                  <>
                    <Mic className="h-3 w-3 text-[#DC2626] dark:text-red-400" />
                    {recording ? 'Ghi lại' : 'Nhại giọng'}
                  </>
                )}
              </button>

              {/* Mini Live Waveform while recording this message (DOM-ref scaleY in rAF — 0 renders/sec) */}
              {isRecordingThis && (
                <div
                  className="inline-flex h-6 items-end gap-[2px] overflow-hidden rounded-md border border-[#DC2626]/40 bg-[#FEE2E2] px-1.5 py-0.5 dark:border-red-700/60 dark:bg-red-950/60"
                  aria-label="Đang thu âm nhại giọng"
                >
                  {DEFAULT_WAVEFORM.map((baseHeight, idx) => (
                    <span
                      key={idx}
                      ref={(el) => {
                        waveformBarRefs.current[idx] = el;
                      }}
                      className="h-full w-[2.5px] origin-bottom rounded-full bg-[#DC2626] will-change-transform dark:bg-red-400"
                      style={{ transform: `scaleY(${(baseHeight / 100).toFixed(3)})` }}
                    />
                  ))}
                </div>
              )}

              {/* 3. Nghe lại (Replay own Shadowing recording) */}
              {recording && !isRecordingThis && (
                <button
                  type="button"
                  onClick={() => onPlayRecordedVoice(msg.id)}
                  title="Phát lại bản ghi âm nhại giọng của bạn"
                  className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-extrabold transition-colors duration-150 sm:min-h-0 sm:py-1 ${
                    isPlayingThisVoice
                      ? 'border-[#1E293B] bg-[#059669] text-white dark:border-emerald-500'
                      : 'border-[#065F46]/50 bg-[#D1FAE5] text-[#065F46] hover:border-[#1E293B] hover:bg-[#A7F3D0] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:border-emerald-500 dark:hover:bg-emerald-900/60'
                  }`}
                >
                  {isPlayingThisVoice ? (
                    <>
                      <Square className="h-2.5 w-2.5 fill-current" />
                      Đang phát...
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3 fill-current" />
                      Nghe lại
                    </>
                  )}
                </button>
              )}

              {/* 4. Lưu câu vào SRS */}
              <button
                type="button"
                onClick={() =>
                  onSaveSentenceToSrs({
                    key: saveKey,
                    frontText: textJp,
                    meaningVi: textVi || `Mẫu câu hội thoại (${sessionJlptLevel})`,
                    contextSentence: textJp,
                    tags: ['ai-roleplay', sessionJlptLevel],
                  })
                }
                disabled={isSavingThisSrs}
                className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors duration-150 sm:min-h-0 sm:px-2 sm:py-1 ${
                  savedStatus
                    ? 'border-[#059669] bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'border-[#1E293B]/30 bg-[#FEF9E7] text-[#92400E] hover:border-[#1E293B] hover:bg-[#FACC15] hover:text-[#1E293B] dark:border-amber-700/50 dark:bg-[#2D2516] dark:text-amber-300 dark:hover:border-[#FACC15] dark:hover:bg-[#FACC15] dark:hover:text-[#1E293B]'
                }`}
              >
                {savedStatus ? <Check className="h-3 w-3" /> : <BookMarked className="h-3 w-3" />}
                {savedStatus ? 'Đã lưu SRS' : 'Lưu câu vào SRS'}
              </button>
            </div>

            {/* Live transcript or recorded shadowing feedback pill */}
            {((isRecordingThis && liveTranscriptForThis) || (!isRecordingThis && recording)) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-1.5 text-[11px] dark:border-[#36302A] dark:bg-[#26221E]">
                <span className="min-w-0 break-words font-medium text-[#57534E] dark:text-[#B5AEA4]">
                  {isRecordingThis ? (
                    <>
                      <strong className="text-[#DC2626] dark:text-red-400">Đang nhận diện:</strong>{' '}
                      {liveTranscriptForThis}
                    </>
                  ) : recording?.transcript ? (
                    <>
                      <strong className="text-[#1E293B] dark:text-[#F3EFE6]">Giọng bạn:</strong>{' '}
                      {recording.transcript}
                    </>
                  ) : (
                    <span className="font-semibold text-[#065F46] dark:text-emerald-300">
                      Đã lưu bản ghi âm nhại giọng — bấm Nghe mẫu &amp; Nghe lại để so sánh A/B.
                    </span>
                  )}
                </span>
                {!isRecordingThis && typeof recording?.similarity === 'number' && (
                  <span
                    className={`shrink-0 rounded-full border border-[#1E293B] px-2 py-0.5 text-[10px] font-extrabold ${
                      recording.similarity >= 75
                        ? 'bg-[#D1FAE5] text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : recording.similarity >= 45
                          ? 'bg-[#FEF3C7] text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300'
                          : 'bg-[#FEE2E2] text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300'
                    }`}
                  >
                    Độ khớp: {recording.similarity}%
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

export function RoleplayShadowingPanel() {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const queryClient = useQueryClient();
  const chatIme = useImeGuard();

  // Display & Shared Preferences
  const [furiganaMode, setFuriganaMode] = useState<FuriganaMode>(
    user?.furiganaMode || 'above_level',
  );
  const [selectedWord, setSelectedWord] = useState<SelectedReadingWord | null>(null);
  const [displayedSheetWord, setDisplayedSheetWord] = useState<SelectedReadingWord | null>(null);
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);
  const [savedSentenceKeys, setSavedSentenceKeys] = useState<Record<string, 'added' | 'exists'>>(
    {},
  );

  // Sync user's preferred furigana mode once loaded
  useEffect(() => {
    if (user?.furiganaMode) {
      setFuriganaMode(user.furiganaMode);
    }
  }, [user?.furiganaMode]);

  // ======================================================
  // Queries (Quota, Scenarios, Sessions) — Authenticated Only
  // ======================================================
  const quotaQuery = useQuery({
    queryKey: ['ai', 'quota'],
    queryFn: () => aiApi.getQuota(),
    enabled: isAuthenticated,
  });

  const scenariosQuery = useQuery({
    queryKey: ['ai', 'scenarios'],
    queryFn: () => aiApi.getScenarios(),
    enabled: isAuthenticated,
  });

  const sessionsQuery = useQuery({
    queryKey: ['ai', 'sessions'],
    queryFn: () => aiApi.getSessions(),
    enabled: isAuthenticated,
  });

  const quota = quotaQuery.data;
  const scenarios = useMemo(() => scenariosQuery.data ?? [], [scenariosQuery.data]);
  const sessions = useMemo(() => sessionsQuery.data ?? [], [sessionsQuery.data]);

  // ======================================================
  // Roleplay SSE Chat State
  // ======================================================
  const [activeSession, setActiveSession] = useState<AiSessionDto | null>(null);
  const [messages, setMessages] = useState<AiMessageDto[]>([]);
  const [loadingSessionId, setLoadingSessionId] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingDraft, setStreamingDraft] = useState('');
  const [roleplayError, setRoleplayError] = useState<string | null>(null);
  const [showTranslations, setShowTranslations] = useState(true);
  const [suggestionsExpanded, setSuggestionsExpanded] = useState(true);
  const [showHistoryMobile, setShowHistoryMobile] = useState(false);
  const [scenarioLevelFilter, setScenarioLevelFilter] = useState<ScenarioLevelFilter>('ALL');
  const [scenarioSearch, setScenarioSearch] = useState('');
  const deferredScenarioSearch = useDeferredValue(scenarioSearch);
  const [scenarioPage, setScenarioPage] = useState(1);
  const [scenarioPageSize, setScenarioPageSize] = useState(DEFAULT_SCENARIO_PAGE_SIZE);

  const chatInputRef = useRef<HTMLTextAreaElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);

  // ======================================================
  // Shadowing Enhancements: TTS Playback + Per-Message Mic Recording
  // ======================================================
  const [ttsSpeed, setTtsSpeed] = useState<number>(1.0);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [ttsSupported, setTtsSupported] = useState(true);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);
  const speakingTokenRef = useRef(0);

  const [micSupported, setMicSupported] = useState(true);
  const [micPermissionDenied, setMicPermissionDenied] = useState(false);
  const [micHint, setMicHint] = useState<string | null>(null);
  const [recordingMsgId, setRecordingMsgId] = useState<string | null>(null);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [recordings, setRecordings] = useState<Record<string, MessageShadowRecording>>({});
  const [playingVoiceMsgId, setPlayingVoiceMsgId] = useState<string | null>(null);

  const waveformBarRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const waveformRafRef = useRef<number | null>(null);
  const speechRecRef = useRef<BrowserSpeechRecognition | null>(null);
  const myVoiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const voicePlaybackTokenRef = useRef(0);
  const recordedUrlsRef = useRef<Map<string, string>>(new Map());
  const unmountedRef = useRef(false);
  const micStartingRef = useRef(false);
  const sessionSelectRequestIdRef = useRef(0);

  // Fresh refs for referentially stable callbacks passed into React.memo children
  const speakingKeyRef = useRef(speakingKey);
  speakingKeyRef.current = speakingKey;
  const ttsSpeedRef = useRef(ttsSpeed);
  ttsSpeedRef.current = ttsSpeed;
  const recordingMsgIdRef = useRef(recordingMsgId);
  recordingMsgIdRef.current = recordingMsgId;
  const micSupportedRef = useRef(micSupported);
  micSupportedRef.current = micSupported;
  const micPermissionDeniedRef = useRef(micPermissionDenied);
  micPermissionDeniedRef.current = micPermissionDenied;
  const recordingsRef = useRef(recordings);
  recordingsRef.current = recordings;
  const playingVoiceMsgIdRef = useRef(playingVoiceMsgId);
  playingVoiceMsgIdRef.current = playingVoiceMsgId;

  // Keep mobile bottom-sheet content alive during 250ms GPU exit slide
  useEffect(() => {
    if (selectedWord) {
      setDisplayedSheetWord(selectedWord);
      return;
    }
    const timer = window.setTimeout(() => setDisplayedSheetWord(null), 260);
    return () => window.clearTimeout(timer);
  }, [selectedWord]);

  // Dismiss mobile bottom sheet with Escape key
  useEffect(() => {
    if (!selectedWord) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedWord(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedWord]);

  // Detect browser TTS & Mic capabilities after mount (SSR-safe)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setTtsSupported('speechSynthesis' in window);

    const hasMedia =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined';
    setMicSupported(hasMedia);
    if (!hasMedia) {
      setMicHint(
        'Trình duyệt hiện tại không hỗ trợ ghi âm MediaRecorder. Bạn vẫn có thể nghe mẫu TTS và luyện hội thoại bình thường.',
      );
      return;
    }

    let active = true;
    let permStatus: PermissionStatus | null = null;
    const handlePermChange = () => {
      if (!active || !permStatus) return;
      if (permStatus.state === 'denied') {
        setMicPermissionDenied(true);
        setMicHint(
          'Trình duyệt đang chặn quyền Micro. Hãy bật quyền Micro trên thanh địa chỉ để sử dụng tính năng Nhại giọng (Ghi âm & Nghe lại).',
        );
      } else {
        setMicPermissionDenied(false);
        setMicHint(null);
      }
    };

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          if (!active) return;
          permStatus = status;
          handlePermChange();
          status.addEventListener?.('change', handlePermChange);
        })
        .catch(() => {
          // Some browsers do not support querying microphone permission
        });
    }

    return () => {
      active = false;
      permStatus?.removeEventListener?.('change', handlePermChange);
    };
  }, []);

  const stopTtsPlayback = useCallback(() => {
    speakingTokenRef.current += 1;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setSpeakingKey(null);
  }, []);

  const stopVoicePlayback = useCallback(() => {
    voicePlaybackTokenRef.current += 1;
    const prev = myVoiceAudioRef.current;
    if (prev) {
      prev.onended = null;
      prev.onpause = null;
      try {
        prev.pause();
        prev.currentTime = 0;
      } catch {
        // ignore
      }
      myVoiceAudioRef.current = null;
    }
    setPlayingVoiceMsgId(null);
  }, []);

  const stopMicCapture = useCallback(() => {
    if (waveformRafRef.current !== null) {
      cancelAnimationFrame(waveformRafRef.current);
      waveformRafRef.current = null;
    }
    try {
      speechRecRef.current?.stop();
    } catch {
      // ignore
    }
    speechRecRef.current = null;

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;

    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;

    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }

    if (!unmountedRef.current) {
      setRecordingMsgId(null);
      setLiveTranscript('');
    }
    const bars = waveformBarRefs.current;
    for (let i = 0; i < DEFAULT_WAVEFORM.length; i += 1) {
      const el = bars[i];
      if (el) {
        el.style.transform = `scaleY(${(DEFAULT_WAVEFORM[i] / 100).toFixed(3)})`;
      }
    }
  }, []);

  const clearSessionRecordings = useCallback(() => {
    stopTtsPlayback();
    stopVoicePlayback();
    stopMicCapture();
    recordedUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    recordedUrlsRef.current.clear();
    setRecordings({});
  }, [stopMicCapture, stopTtsPlayback, stopVoicePlayback]);

  // Clean up SSE stream, TTS, mic capture, and blob URLs on unmount
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      sessionSelectRequestIdRef.current += 1;
      streamAbortRef.current?.abort();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
      if (waveformRafRef.current !== null) {
        cancelAnimationFrame(waveformRafRef.current);
        waveformRafRef.current = null;
      }
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      mediaRecorderRef.current = null;
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => undefined);
        audioCtxRef.current = null;
      }
      if (myVoiceAudioRef.current) {
        myVoiceAudioRef.current.onended = null;
        myVoiceAudioRef.current.onpause = null;
        myVoiceAudioRef.current.pause();
        myVoiceAudioRef.current = null;
      }
      recordedUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      recordedUrlsRef.current.clear();
    };
  }, []);

  // Scroll to bottom when new message or streaming token arrives
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length, streamingDraft]);

  // ======================================================
  // TTS Playback Handler ("Nghe mẫu") — referentially stable for React.memo children
  // ======================================================
  const handleSpeakJapanese = useCallback(
    (key: string, text: string) => {
      const clean = text.trim();
      if (!clean) return;

      if (speakingKeyRef.current === key) {
        stopTtsPlayback();
        return;
      }

      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setTtsSupported(false);
        setTtsNotice('Trình duyệt hiện tại chưa hỗ trợ phát giọng đọc TTS tiếng Nhật.');
        return;
      }

      setTtsNotice(null);
      stopVoicePlayback();
      if (recordingMsgIdRef.current) {
        stopMicCapture();
      }

      try {
        const token = speakingTokenRef.current + 1;
        speakingTokenRef.current = token;
        window.speechSynthesis.cancel();

        const utter = new SpeechSynthesisUtterance(clean);
        utter.lang = 'ja-JP';
        utter.rate = ttsSpeedRef.current;
        const jpVoice = pickJapaneseVoice();
        if (jpVoice) {
          utter.voice = jpVoice;
        }

        utter.onend = () => {
          if (speakingTokenRef.current === token) {
            setSpeakingKey(null);
          }
        };
        utter.onerror = (ev) => {
          if (speakingTokenRef.current === token) {
            setSpeakingKey(null);
            if (ev.error && ev.error !== 'interrupted' && ev.error !== 'canceled') {
              setTtsNotice('Không thể phát âm thanh TTS trên trình duyệt này. Vui lòng thử lại.');
            }
          }
        };

        setSpeakingKey(key);
        window.speechSynthesis.speak(utter);
      } catch {
        setSpeakingKey(null);
        setTtsNotice('Trình duyệt không thể khởi chạy tổng hợp giọng đọc tiếng Nhật.');
      }
    },
    [stopMicCapture, stopTtsPlayback, stopVoicePlayback],
  );

  // ======================================================
  // Mic Recording & Playback ("Nhại giọng — Ghi âm & Nghe lại")
  // ======================================================
  const handleToggleMicShadowing = useCallback(
    async (msgId: string, targetJapanese: string) => {
      if (recordingMsgIdRef.current === msgId) {
        stopMicCapture();
        return;
      }
      if (micStartingRef.current) {
        return;
      }

      if (recordingMsgIdRef.current && recordingMsgIdRef.current !== msgId) {
        stopMicCapture();
      }

      if (!micSupportedRef.current || micPermissionDeniedRef.current) {
        return;
      }

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === 'undefined'
      ) {
        setMicSupported(false);
        setMicHint(
          'Trình duyệt hiện tại không hỗ trợ ghi âm MediaRecorder. Bạn vẫn có thể nghe mẫu TTS và luyện hội thoại bình thường.',
        );
        return;
      }

      stopTtsPlayback();
      stopVoicePlayback();
      setMicHint(null);

      micStartingRef.current = true;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (unmountedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        mediaStreamRef.current = stream;
        let sessionTranscript = '';
        setLiveTranscript('');

        // Live Web Audio API waveform visualiser — drives DOM scaleY directly at 60fps (0 React re-renders)
        const AudioCtxCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtxCtor) {
          const audioCtx = new AudioCtxCtor();
          audioCtxRef.current = audioCtx;
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);

          const updateWave = () => {
            if (unmountedRef.current) {
              waveformRafRef.current = null;
              return;
            }
            analyser.getByteFrequencyData(dataArray);
            const bars = waveformBarRefs.current;
            for (let i = 0; i < 8; i += 1) {
              const val = dataArray[i] ?? 0;
              const scale = Math.max(0.2, Math.min(1, val / 255));
              const el = bars[i];
              if (el) {
                el.style.transform = `scaleY(${scale.toFixed(3)})`;
              }
            }
            waveformRafRef.current = requestAnimationFrame(updateWave);
          };
          waveformRafRef.current = requestAnimationFrame(updateWave);
        }

        // Optional Web Speech API (ja-JP) transcript & similarity scoring
        const SpeechCtor = getSpeechRecognitionCtor();
        if (SpeechCtor) {
          try {
            const rec = new SpeechCtor();
            rec.lang = 'ja-JP';
            rec.continuous = true;
            rec.interimResults = true;
            rec.onresult = (event) => {
              if (unmountedRef.current) return;
              let combined = '';
              for (let i = 0; i < event.results.length; i += 1) {
                combined += event.results[i]?.[0]?.transcript || '';
              }
              sessionTranscript = combined.trim();
              setLiveTranscript(sessionTranscript);
            };
            rec.onerror = () => {
              // Silently ignore recognition errors; audio recording continues cleanly
            };
            rec.start();
            speechRecRef.current = rec;
          } catch {
            // Ignore unsupported SpeechRecognition init
          }
        }

        const chunks: BlobPart[] = [];
        const recorder = new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunks.push(ev.data);
          }
        };

        recorder.onstop = () => {
          if (unmountedRef.current || chunks.length === 0) return;
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          const url = URL.createObjectURL(blob);

          const prevUrl = recordedUrlsRef.current.get(msgId);
          if (prevUrl) {
            URL.revokeObjectURL(prevUrl);
          }
          recordedUrlsRef.current.set(msgId, url);

          const spoken = sessionTranscript.trim();
          const similarity = spoken
            ? computeTranscriptSimilarity(targetJapanese, spoken)
            : undefined;

          setRecordings((prev) => ({
            ...prev,
            [msgId]: {
              url,
              transcript: spoken || undefined,
              similarity,
            },
          }));
        };

        recorder.start();
        setRecordingMsgId(msgId);
      } catch (err) {
        if (!unmountedRef.current) {
          const name = err instanceof Error ? err.name : '';
          if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
            setMicPermissionDenied(true);
            setMicHint(
              'Bạn chưa cấp quyền Micro. Tính năng Nhại giọng tạm thời bị tắt — hãy bật quyền Micro trên thanh địa chỉ trình duyệt rồi tải lại trang để ghi âm so sánh giọng.',
            );
          } else {
            setMicHint(
              'Không tìm thấy thiết bị Micro khả dụng. Bạn vẫn có thể nghe mẫu TTS và luyện hội thoại bình thường.',
            );
          }
        }
        stopMicCapture();
      } finally {
        micStartingRef.current = false;
      }
    },
    [stopMicCapture, stopTtsPlayback, stopVoicePlayback],
  );

  const handleToggleMic = useCallback(
    (msgId: string, targetJapanese: string) => {
      void handleToggleMicShadowing(msgId, targetJapanese);
    },
    [handleToggleMicShadowing],
  );

  const handlePlayRecordedVoice = useCallback(
    (msgId: string) => {
      const rec = recordingsRef.current[msgId];
      if (!rec?.url) return;

      stopTtsPlayback();
      if (recordingMsgIdRef.current) {
        stopMicCapture();
      }

      if (playingVoiceMsgIdRef.current === msgId) {
        stopVoicePlayback();
        return;
      }

      // Detach and pause any previously playing recording before starting a fresh Audio instance
      stopVoicePlayback();

      const token = voicePlaybackTokenRef.current + 1;
      voicePlaybackTokenRef.current = token;

      const player = new Audio(rec.url);
      myVoiceAudioRef.current = player;
      player.onended = () => {
        if (voicePlaybackTokenRef.current === token) {
          setPlayingVoiceMsgId(null);
        }
      };
      player.onpause = () => {
        if (voicePlaybackTokenRef.current === token) {
          setPlayingVoiceMsgId(null);
        }
      };
      setPlayingVoiceMsgId(msgId);
      void player.play().catch(() => {
        if (voicePlaybackTokenRef.current === token) {
          setPlayingVoiceMsgId(null);
        }
      });
    },
    [stopMicCapture, stopTtsPlayback, stopVoicePlayback],
  );

  // ======================================================
  // Roleplay Session Mutations & SSE Streaming
  // ======================================================
  const createSessionMutation = useMutation({
    mutationFn: (scenario: AiScenarioDto) =>
      aiApi.createSession({
        scenarioCode: scenario.code,
        jlptLevel: (scenario.jlptLevel as JlptLevel) || undefined,
      }),
    onSuccess: (detail) => {
      sessionSelectRequestIdRef.current += 1;
      clearSessionRecordings();
      setRoleplayError(null);
      setActiveSession(detail.session);
      setMessages(detail.messages ?? []);
      setSuggestionsExpanded(true);
      setSelectedWord(null);
      void queryClient.invalidateQueries({ queryKey: ['ai', 'sessions'] });
      setTimeout(() => chatInputRef.current?.focus(), 80);
    },
    onError: (err) => {
      setRoleplayError(
        err instanceof ApiError ? err.message : 'Không thể khởi tạo phiên hội thoại mới.',
      );
    },
  });

  const deleteSessionMutation = useMutation({
    mutationFn: (id: string) => aiApi.deleteSession(id),
    onSuccess: (_res, deletedId) => {
      if (activeSession?.id === deletedId) {
        sessionSelectRequestIdRef.current += 1;
        clearSessionRecordings();
        setActiveSession(null);
        setMessages([]);
        setStreamingDraft('');
      }
      setGlobalNotice('Đã xóa lịch sử phiên hội thoại.');
      void queryClient.invalidateQueries({ queryKey: ['ai', 'sessions'] });
    },
    onError: (err) => {
      setRoleplayError(err instanceof ApiError ? err.message : 'Không thể xóa phiên hội thoại.');
    },
  });

  async function handleSelectSession(sessionId: string) {
    const requestId = sessionSelectRequestIdRef.current + 1;
    sessionSelectRequestIdRef.current = requestId;
    if (isStreaming) {
      streamAbortRef.current?.abort();
      setIsStreaming(false);
      setStreamingDraft('');
    }
    clearSessionRecordings();
    setRoleplayError(null);
    setLoadingSessionId(sessionId);
    try {
      const detail = await aiApi.getSession(sessionId);
      if (unmountedRef.current || sessionSelectRequestIdRef.current !== requestId) {
        return;
      }
      setActiveSession(detail.session);
      setMessages(detail.messages ?? []);
      setShowHistoryMobile(false);
      setSelectedWord(null);
    } catch (err) {
      if (unmountedRef.current || sessionSelectRequestIdRef.current !== requestId) {
        return;
      }
      setRoleplayError(err instanceof ApiError ? err.message : 'Không thể tải phiên hội thoại.');
    } finally {
      if (!unmountedRef.current && sessionSelectRequestIdRef.current === requestId) {
        setLoadingSessionId(null);
      }
    }
  }

  async function handleSendRoleplay() {
    const trimmed = chatInput.trim();
    if (!activeSession || !trimmed || isStreaming) return;
    if (quota && quota.remaining <= 0) {
      setRoleplayError('Bạn đã dùng hết lượt AI hôm nay. Vui lòng quay lại vào ngày mai.');
      return;
    }

    setRoleplayError(null);
    setChatInput('');

    const optimisticId = `optimistic-${Date.now()}`;
    const optimisticUserMsg: AiMessageDto = {
      id: optimisticId,
      sessionId: activeSession.id,
      sender: 'user',
      contentJp: trimmed,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);
    setIsStreaming(true);
    setStreamingDraft('');

    const controller = new AbortController();
    streamAbortRef.current = controller;

    try {
      const result = await aiApi.sendRoleplayMessageStream(activeSession.id, trimmed, {
        signal: controller.signal,
        onToken: (delta) => {
          setStreamingDraft((prev) => prev + delta);
        },
      });

      setMessages((prev) => {
        const withoutOptimistic = prev.filter((m) => m.id !== optimisticId);
        return [...withoutOptimistic, result.userMessage, result.assistantMessage];
      });
      setStreamingDraft('');
      setSuggestionsExpanded(true);

      if (result.quota) {
        queryClient.setQueryData(['ai', 'quota'], result.quota);
      } else {
        void queryClient.invalidateQueries({ queryKey: ['ai', 'quota'] });
      }
      void queryClient.invalidateQueries({ queryKey: ['ai', 'sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['users', 'me'] });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setRoleplayError('Đã dừng nhận phản hồi từ AI.');
      } else {
        setRoleplayError(
          err instanceof ApiError
            ? err.message
            : 'Không thể nhận phản hồi AI lúc này. Vui lòng thử lại.',
        );
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        setChatInput(trimmed);
      }
      setStreamingDraft('');
    } finally {
      setIsStreaming(false);
      streamAbortRef.current = null;
    }
  }

  function handleApplySuggestion(item: AiSuggestedReplyDto) {
    setChatInput(item.jp);
    setRoleplayError(null);
    chatInputRef.current?.focus();
  }

  // Latest assistant suggestions
  const latestSuggestions = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const msg = messages[i];
      if (getMessageSender(msg) === 'assistant') {
        const list = getMessageSuggestions(msg);
        if (list.length > 0) return list;
      }
    }
    return [];
  }, [messages]);

  const activeScenarioObj = useMemo(() => {
    if (!activeSession) return null;
    const code =
      activeSession.scenarioCode || activeSession.scenario?.code || activeSession.scenario?.slug;
    if (!code) return null;
    return scenarios.find((s) => s.code === code) ?? null;
  }, [activeSession, scenarios]);

  const indexedScenarios = useMemo(
    () =>
      scenarios.map((sc) => ({
        scenario: sc,
        upperLevel: String(sc.jlptLevel).toUpperCase(),
        haystack: normalizeSearchText(
          `${sc.title} ${sc.descriptionVi} ${sc.persona} ${sc.starterJp} ${sc.starterVi || ''} ${sc.code} ${sc.jlptLevel}`,
        ),
      })),
    [scenarios],
  );

  const { scenarioLevelCounts, filteredScenarios } = useMemo(() => {
    const q = normalizeSearchText(deferredScenarioSearch);
    const counts: Record<ScenarioLevelFilter, number> = {
      ALL: 0,
      N5: 0,
      N4: 0,
      N3: 0,
      N2: 0,
    };
    const result: AiScenarioDto[] = [];
    for (let i = 0; i < indexedScenarios.length; i += 1) {
      const item = indexedScenarios[i];
      if (q && !item.haystack.includes(q)) continue;
      counts.ALL += 1;
      if (
        item.upperLevel === 'N5' ||
        item.upperLevel === 'N4' ||
        item.upperLevel === 'N3' ||
        item.upperLevel === 'N2'
      ) {
        counts[item.upperLevel] += 1;
      }
      if (scenarioLevelFilter === 'ALL' || item.upperLevel === scenarioLevelFilter) {
        result.push(item.scenario);
      }
    }
    return { scenarioLevelCounts: counts, filteredScenarios: result };
  }, [indexedScenarios, scenarioLevelFilter, deferredScenarioSearch]);

  // Reset scenario catalog page when level filter, search query, or page size changes
  useEffect(() => {
    setScenarioPage(1);
  }, [scenarioLevelFilter, deferredScenarioSearch, scenarioPageSize]);

  const scenarioTotalPages = Math.max(1, Math.ceil(filteredScenarios.length / scenarioPageSize));
  const safeScenarioPage = Math.min(scenarioPage, scenarioTotalPages);

  useEffect(() => {
    if (scenarioPage > scenarioTotalPages) {
      setScenarioPage(scenarioTotalPages);
    }
  }, [scenarioPage, scenarioTotalPages]);

  const paginatedScenarios = useMemo(() => {
    const start = (safeScenarioPage - 1) * scenarioPageSize;
    return filteredScenarios.slice(start, start + scenarioPageSize);
  }, [filteredScenarios, safeScenarioPage, scenarioPageSize]);

  const handleScenarioPageChange = useCallback((nextPage: number) => {
    setScenarioPage(nextPage);
  }, []);

  const handleScenarioPageSizeChange = useCallback((nextSize: number) => {
    setScenarioPageSize(nextSize);
    setScenarioPage(1);
  }, []);

  // ======================================================
  // Save Whole Sentence / Phrase to SRS (1-click)
  // ======================================================
  const saveSentenceToSrsMutation = useMutation({
    mutationFn: async (payload: SaveSentencePayload) => {
      try {
        await srsApi.createCard({
          sourceType: 'custom',
          frontText: payload.frontText,
          reading: payload.reading,
          meaningVi: payload.meaningVi,
          contextSentence: payload.contextSentence,
          tags: payload.tags ?? ['ai-roleplay'],
        });
        return { key: payload.key, status: 'added' as const, label: payload.frontText };
      } catch (err) {
        if (err instanceof ApiError && (err.code === 'SRS_002' || err.status === 409)) {
          return { key: payload.key, status: 'exists' as const, label: payload.frontText };
        }
        throw err;
      }
    },
    onSuccess: (res) => {
      setSavedSentenceKeys((prev) => ({ ...prev, [res.key]: res.status }));
      setGlobalNotice(
        res.status === 'added'
          ? `Đã lưu "${res.label.slice(0, 36)}${res.label.length > 36 ? '…' : ''}" vào bộ thẻ FSRS-5!`
          : 'Nội dung này đã có trong bộ thẻ SRS của bạn.',
      );
      void queryClient.invalidateQueries({ queryKey: ['srs'] });
    },
    onError: (err) => {
      setGlobalNotice(err instanceof ApiError ? err.message : 'Không thể lưu thẻ vào SRS.');
    },
  });

  const saveSentenceMutateRef = useRef(saveSentenceToSrsMutation.mutate);
  saveSentenceMutateRef.current = saveSentenceToSrsMutation.mutate;
  const createSessionMutateRef = useRef(createSessionMutation.mutate);
  createSessionMutateRef.current = createSessionMutation.mutate;

  const handleSaveSentenceToSrs = useCallback((payload: SaveSentencePayload) => {
    saveSentenceMutateRef.current(payload);
  }, []);

  const handleStartScenario = useCallback((sc: AiScenarioDto) => {
    createSessionMutateRef.current(sc);
  }, []);

  const handleSelectWord = useCallback((word: SelectedReadingWord) => {
    setSelectedWord(word);
  }, []);

  // ======================================================
  // Auth Loading / Guest Gate
  // ======================================================
  if (authLoading) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-[#FBF2D5] dark:border-[#36302A] dark:bg-[#26221E]" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[290px_1fr]">
          <div className="h-64 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white dark:border-[#36302A] dark:bg-[#2F2A24]" />
          <div className="h-96 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white dark:border-[#36302A] dark:bg-[#2F2A24]" />
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <section className="kf-card kf-shadow bg-white p-5 sm:p-8 dark:bg-[#1D1A17]">
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-[#FACC15] px-3 py-1 text-xs font-extrabold text-[#1E293B] dark:border-[#5C5349]">
            <MessageSquareText className="h-3.5 w-3.5 shrink-0" />
            <span>Hội thoại nhập vai (Roleplay Shadowing)</span>
          </span>
          <h2 className="mt-3 text-xl font-extrabold text-[#1E293B] sm:text-2xl dark:text-[#F3EFE6]">
            Đăng nhập để bắt đầu luyện hội thoại &amp; nhại giọng cùng AI
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#57534E] dark:text-[#B5AEA4]">
            Trải nghiệm hàng chục kịch bản giao tiếp đời sống &amp; công sở JLPT N5–N2 thực tế kèm Furigana SudachiPy, nút{' '}
            <strong className="text-[#1E293B] dark:text-[#F3EFE6]">Nghe mẫu (TTS)</strong> tốc độ 0.75x / 1.0x,{' '}
            <strong className="text-[#1E293B] dark:text-[#F3EFE6]">
              Nhại giọng (Ghi âm &amp; Nghe lại)
            </strong>{' '}
            trực tiếp từng câu và lưu mẫu câu vào bộ thẻ FSRS-5.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/login?next=%2Freading%3Ftab%3Droleplay"
              className="kf-btn-ink inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 text-sm font-extrabold shadow-[3px_3px_0_#FACC15]"
            >
              <LogIn className="h-4 w-4" />
              Đăng nhập ngay
            </Link>
            <Link
              href="/register"
              className="kf-btn-outline inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 text-sm font-extrabold"
            >
              Tạo tài khoản miễn phí
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const micDisabled = !micSupported || micPermissionDenied;
  const micDisabledReason = !micSupported
    ? 'Trình duyệt không hỗ trợ ghi âm MediaRecorder'
    : 'Chưa cấp quyền Micro trên trình duyệt';

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Roleplay Shadowing Controls & Quota Strip */}
      <section className="kf-card kf-shadow bg-[#FEF9E7] p-3.5 sm:p-5 dark:bg-[#2D2516]">
        <div className="flex flex-col justify-between gap-3.5 lg:flex-row lg:items-center lg:gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border-[1.25px] border-[#1E293B] bg-[#FACC15] px-3 py-0.5 text-xs font-extrabold text-[#1E293B] dark:border-[#5C5349]">
                <Headphones className="h-3.5 w-3.5 shrink-0" />
                <span>Roleplay Shadowing Studio</span>
              </span>
              {quota?.aiMode === 'live' ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#059669] bg-[#D1FAE5] px-2.5 py-0.5 text-[11px] font-extrabold text-[#065F46] dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <Sparkles className="h-3 w-3 shrink-0" />
                  AI Live
                </span>
              ) : (
                <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#1E293B] bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-[#92400E] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-amber-300">
                  <Sparkles className="h-3 w-3 shrink-0" />
                  <span>Chế độ Demo (SudachiPy nội bộ)</span>
                </span>
              )}
            </div>
            <p className="mt-1.5 text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
              Nghe mẫu từng câu thoại tiếng Nhật (0.75x / 1.0x), bấm{' '}
              <strong className="text-[#1E293B] dark:text-[#F3EFE6]">Nhại giọng</strong> để ghi âm đối chiếu và nhấn vào bất kỳ từ nào để tra từ điển &amp; lưu SRS.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            {/* TTS Speed Selector (0.75x / 1.0x) */}
            <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border-[1.5px] border-[#1E293B] bg-white p-1 dark:border-[#5C5349] dark:bg-[#1D1A17]">
              <span className="inline-flex items-center gap-1 px-2 text-[11px] font-extrabold text-[#57534E] dark:text-[#B5AEA4]">
                <Volume2 className="h-3.5 w-3.5 shrink-0 text-[#92400E] dark:text-amber-400" />
                Tốc độ
              </span>
              {TTS_SPEED_OPTIONS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setTtsSpeed(spd)}
                  className={`min-h-[34px] rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition-colors duration-150 sm:min-h-0 ${
                    ttsSpeed === spd
                      ? 'bg-[#1E293B] text-[#FACC15] dark:bg-[#FACC15] dark:text-[#1E293B]'
                      : 'text-[#57534E] hover:bg-[#FBF2D5] hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]'
                  }`}
                >
                  {spd === 1 ? '1.0x' : `${spd}x`}
                </button>
              ))}
            </div>

            {/* Furigana Quick Toggle */}
            <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border-[1.5px] border-[#1E293B] bg-white p-1 dark:border-[#5C5349] dark:bg-[#1D1A17]">
              <span className="px-2 text-[11px] font-extrabold text-[#57534E] dark:text-[#B5AEA4]">
                Furigana
              </span>
              {FURIGANA_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setFuriganaMode(opt.value)}
                  className={`min-h-[34px] rounded-lg px-2 py-1 text-[11px] font-extrabold transition-colors duration-150 sm:min-h-0 ${
                    furiganaMode === opt.value
                      ? 'bg-[#1E293B] text-white dark:bg-[#F3EFE6] dark:text-[#141210]'
                      : 'text-[#57534E] hover:bg-[#FBF2D5] hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Daily Quota Pill */}
            <div className="inline-flex max-w-full items-center gap-2 rounded-xl border-[1.5px] border-[#1E293B] bg-white px-3 py-2 text-xs font-extrabold text-[#1E293B] shadow-[2px_2px_0_#1E293B] sm:px-3.5 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[2px_2px_0_#070605]">
              <Sparkles className="h-4 w-4 shrink-0 text-[#B45309] dark:text-amber-400" />
              {quotaQuery.isLoading ? (
                <span>Đang kiểm tra lượt...</span>
              ) : (
                <span>
                  Còn{' '}
                  <strong
                    className={
                      (quota?.remaining ?? 0) <= 3
                        ? 'text-[#DC2626] dark:text-red-400'
                        : 'text-[#065F46] dark:text-emerald-400'
                    }
                  >
                    {quota?.remaining ?? 0}/{quota?.dailyLimit ?? 20}
                  </strong>{' '}
                  lượt hôm nay
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Calm Butter-Cream Demo Mode Notice */}
        {quota?.aiMode === 'demo_mock' && (
          <div className="mt-3.5 flex items-start gap-2.5 rounded-xl border-[1.5px] border-[#D97706]/50 bg-[#FBF2D5] px-3.5 py-2.5 text-xs font-semibold leading-relaxed text-[#78350F] sm:px-4 dark:border-amber-700/60 dark:bg-[#26221E] dark:text-amber-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309] dark:text-amber-400" />
            <span className="min-w-0 break-words">
              Đang chạy chế độ Demo (SudachiPy nội bộ) — khi bạn thêm{' '}
              <code className="break-all rounded border border-[#D97706]/30 bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#1E293B] dark:border-amber-700/50 dark:bg-[#1D1A17] dark:text-[#F3EFE6]">
                DEEPSEEK_API_KEY
              </code>{' '}
              hoặc{' '}
              <code className="break-all rounded border border-[#D97706]/30 bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#1E293B] dark:border-amber-700/50 dark:bg-[#1D1A17] dark:text-[#F3EFE6]">
                GEMINI_API_KEY
              </code>{' '}
              vào{' '}
              <code className="break-all rounded border border-[#D97706]/30 bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#1E293B] dark:border-amber-700/50 dark:bg-[#1D1A17] dark:text-[#F3EFE6]">
                apps/ai-nlp/.env
              </code>{' '}
              — AI thật sẽ tự kích hoạt.
            </span>
          </div>
        )}
      </section>

      {/* Global Toast Notice */}
      {globalNotice && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border-[1.5px] border-[#1E293B] bg-[#D1FAE5] px-3.5 py-2.5 text-sm font-bold text-[#065F46] sm:px-4 dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300">
          <span className="flex min-w-0 flex-1 items-center gap-2 break-words">
            <Check className="h-4 w-4 shrink-0" />
            <span>{globalNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setGlobalNotice(null)}
            className="min-h-[32px] shrink-0 px-1 text-xs underline sm:min-h-0"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Main Roleplay Layout: Sessions Sidebar + Scenario Picker / Active Chat */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-[290px_1fr]">
        {/* Left Sidebar (Desktop) / Compact Collapsible Bar (Mobile & Tablet < lg) */}
        <aside className="min-w-0 space-y-4">
          <div className="kf-card kf-shadow p-3.5 sm:p-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowHistoryMobile((v) => !v)}
                aria-expanded={showHistoryMobile}
                aria-label="Mở hoặc thu gọn danh sách phiên hội thoại"
                className="flex min-h-[40px] min-w-0 flex-1 items-center gap-1.5 text-left text-sm font-extrabold text-[#1E293B] lg:pointer-events-none lg:min-h-0 dark:text-[#F3EFE6]"
              >
                <History className="h-4 w-4 shrink-0 text-[#92400E] dark:text-amber-400" />
                <span className="truncate">Phiên hội thoại ({sessions.length})</span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-[#57534E] transition-transform lg:hidden dark:text-[#B5AEA4] ${
                    showHistoryMobile ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {activeSession && (
                <button
                  type="button"
                  onClick={() => {
                    clearSessionRecordings();
                    setActiveSession(null);
                    setMessages([]);
                    setSelectedWord(null);
                    setShowHistoryMobile(false);
                  }}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-[#1E293B] bg-[#FACC15] px-2.5 py-1 text-[11px] font-extrabold text-[#1E293B] hover:bg-[#FDE047] sm:min-h-0 dark:border-[#5C5349]"
                >
                  <Plus className="h-3 w-3 shrink-0" />
                  <span>Kịch bản mới</span>
                </button>
              )}
            </div>

            <div
              className={`grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:grid-rows-[1fr] lg:opacity-100 ${
                showHistoryMobile ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
              }`}
            >
              <div className="min-h-0 overflow-hidden">
                <div className="space-y-2 pt-3">
                  {sessionsQuery.isLoading ? (
                    <div className="space-y-2">
                      <div className="h-14 animate-pulse rounded-xl bg-[#FCF9F0] dark:bg-[#2F2A24]" />
                      <div className="h-14 animate-pulse rounded-xl bg-[#FCF9F0] dark:bg-[#2F2A24]" />
                    </div>
                  ) : sessions.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-[#E7E0CC] bg-[#FCF9F0] px-3 py-4 text-center text-xs font-medium text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
                      Chưa có phiên hội thoại nào. Hãy chọn một kịch bản để bắt đầu!
                    </p>
                  ) : (
                    <div className="max-h-[260px] space-y-2 overflow-y-auto pr-1 lg:max-h-[380px]">
                      {sessions.map((s) => {
                        const isSelected = activeSession?.id === s.id;
                        const title = getSessionDisplayTitle(s, scenarios);
                        return (
                          <div
                            key={s.id}
                            className={`kf-cv-row flex items-start justify-between gap-2 rounded-xl border-[1.25px] p-2.5 transition-[background-color,border-color,box-shadow] duration-150 ${
                              isSelected
                                ? 'border-[#1E293B] bg-[#FBF2D5] shadow-[2px_2px_0_#1E293B] dark:border-[#FACC15] dark:bg-[#2D2516] dark:shadow-[2px_2px_0_#070605]'
                                : 'border-[#E7E0CC] bg-[#FCF9F0] hover:border-[#1E293B] hover:bg-white dark:border-[#36302A] dark:bg-[#26221E] dark:hover:border-[#5C5349] dark:hover:bg-[#2F2A24]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => void handleSelectSession(s.id)}
                              disabled={loadingSessionId === s.id}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="flex items-center gap-1.5">
                                <JlptBadge level={s.jlptLevel} className="shrink-0 px-1.5 py-0 text-[10px]" />
                                <span className="truncate text-xs font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                                  {title}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center gap-2 text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                                <span>{s.turnCount} lượt</span>
                                <span>·</span>
                                <span>
                                  {new Date(s.createdAt).toLocaleDateString('vi-VN', {
                                    day: '2-digit',
                                    month: '2-digit',
                                  })}
                                </span>
                                {loadingSessionId === s.id && (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                )}
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteSessionMutation.mutate(s.id)}
                              disabled={deleteSessionMutation.isPending}
                              title="Xóa phiên này"
                              aria-label="Xóa phiên hội thoại"
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#A8A29E] transition-colors duration-150 hover:bg-[#FEE2E2] hover:text-[#DC2626] sm:h-7 sm:w-7 dark:text-[#8E867B] dark:hover:bg-red-950/50 dark:hover:text-red-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Word Lookup & 1-Click Save Panel (Desktop Sidebar) */}
          {selectedWord && (
            <div className="hidden lg:block">
              <ReadingWordLookupPanel
                selected={selectedWord}
                onClose={() => setSelectedWord(null)}
                onSavedToSrs={(lemma) =>
                  setGlobalNotice(`Đã lưu từ "${lemma}" từ hội thoại nhập vai vào FSRS-5!`)
                }
              />
            </div>
          )}
        </aside>

        {/* Right Main Area: Scenario Picker OR Active Chat Workspace */}
        <section className="min-w-0 space-y-4">
          {roleplayError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-4 py-3 text-sm font-semibold text-[#991B1B] dark:border-red-700/60 dark:bg-red-950/50 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 break-words">{roleplayError}</span>
            </div>
          )}

          {!activeSession ? (
            /* JLPT N5-N2 Scenario Picker Grid */
            <div
              id="roleplay-grid-top"
              className="kf-card kf-shadow min-w-0 scroll-mt-24 p-4 sm:p-6"
            >
              {/* Compact JLPT Level Chips + Topic/Keyword Search Bar */}
              <div className="mb-4 flex flex-col gap-3 rounded-xl border-[1.25px] border-[#1E293B]/20 bg-[#FCF9F0] p-3 sm:flex-row sm:items-center sm:justify-between dark:border-[#36302A] dark:bg-[#26221E]">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc kịch bản theo cấp JLPT">
                  {SCENARIO_LEVEL_FILTERS.map((lvl) => {
                    const active = scenarioLevelFilter === lvl;
                    const count = scenarioLevelCounts[lvl];
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setScenarioLevelFilter(lvl)}
                        className={`inline-flex min-h-[36px] items-center gap-1 rounded-xl border-[1.25px] border-[#1E293B] px-2.5 py-1 text-xs font-extrabold transition-[background-color,color,box-shadow] duration-150 sm:min-h-0 dark:border-[#5C5349] ${
                          active
                            ? 'bg-[#1E293B] text-white shadow-[2px_2px_0_#FACC15] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
                            : 'bg-white text-[#1E293B] hover:bg-[#FBF2D5] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
                        }`}
                      >
                        <span>{lvl === 'ALL' ? 'Tất cả' : lvl}</span>
                        <span
                          className={`min-w-[20px] rounded-md px-1 text-center text-[10px] font-bold tabular-nums ${
                            active
                              ? 'bg-white/20 text-[#FACC15] dark:bg-[#141210]/15 dark:text-[#92400E]'
                              : 'bg-[#FCF9F0] text-[#57534E] dark:bg-white/10 dark:text-[#B5AEA4]'
                          }`}
                        >
                          {scenariosQuery.isLoading ? '…' : count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="relative w-full min-w-0 sm:w-64">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#78716C] sm:h-3.5 sm:w-3.5 dark:text-[#8E867B]" />
                  <input
                    type="text"
                    value={scenarioSearch}
                    onChange={(e) => setScenarioSearch(e.target.value)}
                    placeholder="Tìm chủ đề, vai trò, từ khóa..."
                    aria-label="Tìm kiếm kịch bản nhập vai"
                    className="min-h-[42px] w-full rounded-xl border-[1.25px] border-[#1E293B] bg-white py-1.5 pr-9 pl-9 text-base font-semibold text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:ring-2 focus:ring-[#FACC15] sm:min-h-[36px] sm:pl-8 sm:text-sm dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
                  />
                  {scenarioSearch && (
                    <button
                      type="button"
                      onClick={() => setScenarioSearch('')}
                      aria-label="Xóa từ khóa tìm kiếm"
                      className="absolute top-1/2 right-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[#78716C] hover:bg-[#FBF2D5] hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-base font-extrabold text-[#1E293B] sm:text-lg dark:text-[#F3EFE6]">
                    Chọn kịch bản nhập vai (JLPT N5–N2)
                  </h2>
                  <p className="text-xs font-medium text-[#57534E] dark:text-[#B5AEA4]">
                    Mỗi lượt hội thoại nhận +5 XP, hiển thị Furigana chuẩn SudachiPy, hỗ trợ Nghe mẫu (TTS) + Nhại giọng và 3 gợi ý trả lời theo ngữ điệu.
                  </p>
                </div>
                {!scenariosQuery.isLoading && scenarios.length > 0 && (
                  <span className="rounded-lg border border-[#E7E0CC] bg-[#FCF9F0] px-2.5 py-1 text-[11px] font-extrabold text-[#57534E] tabular-nums dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
                    {scenarioTotalPages > 1
                      ? `Trang ${safeScenarioPage} / ${scenarioTotalPages} · ${
                          filteredScenarios.length === scenarios.length
                            ? `${scenarios.length} tình huống`
                            : `${filteredScenarios.length} / ${scenarios.length} tình huống`
                        }`
                      : filteredScenarios.length === scenarios.length
                        ? `${scenarios.length} tình huống`
                        : `${filteredScenarios.length} / ${scenarios.length} tình huống`}
                  </span>
                )}
              </div>

              {scenariosQuery.isLoading ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className="h-44 animate-pulse rounded-2xl bg-[#FCF9F0] dark:bg-[#2F2A24]"
                    />
                  ))}
                </div>
              ) : scenarios.length === 0 ? (
                <div className="rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-6 text-center text-sm font-semibold text-[#57534E] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4]">
                  Chưa tải được danh sách kịch bản Roleplay. Vui lòng kiểm tra kết nối máy chủ API.
                </div>
              ) : filteredScenarios.length === 0 ? (
                <div className="rounded-xl border border-[#E7E0CC] bg-[#FCF9F0] p-6 text-center dark:border-[#36302A] dark:bg-[#26221E]">
                  <p className="text-sm font-extrabold text-[#1E293B] dark:text-[#F3EFE6]">
                    Không tìm thấy kịch bản phù hợp với bộ lọc hiện tại
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setScenarioLevelFilter('ALL');
                      setScenarioSearch('');
                    }}
                    className="kf-btn-outline mt-3 min-h-[40px] px-3.5 py-1.5 text-xs font-extrabold"
                  >
                    Đặt lại bộ lọc
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {paginatedScenarios.map((sc) => {
                      const previewKey = `starter-${sc.code}`;
                      return (
                        <RoleplayScenarioCard
                          key={sc.code}
                          scenario={sc}
                          ttsSupported={ttsSupported}
                          isSpeakingPreview={speakingKey === previewKey}
                          isCreatingThis={
                            createSessionMutation.isPending &&
                            createSessionMutation.variables?.code === sc.code
                          }
                          isCreatingAny={createSessionMutation.isPending}
                          onSpeakPreview={handleSpeakJapanese}
                          onStartScenario={handleStartScenario}
                        />
                      );
                    })}
                  </div>

                  <PaginationBar
                    currentPage={safeScenarioPage}
                    totalPages={scenarioTotalPages}
                    totalItems={filteredScenarios.length}
                    pageSize={scenarioPageSize}
                    itemLabel="tình huống"
                    onPageChange={handleScenarioPageChange}
                    pageSizeOptions={SCENARIO_PAGE_SIZE_OPTIONS}
                    onPageSizeChange={handleScenarioPageSizeChange}
                    scrollTargetId="roleplay-grid-top"
                    className="mt-5"
                  />
                </>
              )}
            </div>
          ) : (
            /* Active SSE Roleplay + Shadowing Workspace */
            <div className="kf-card kf-shadow flex min-w-0 flex-col overflow-hidden">
              {/* Chat Header */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b-[1.5px] border-[#1E293B] bg-[#FEF9E7] px-3.5 py-3 sm:gap-3 sm:px-5 sm:py-3.5 dark:border-[#5C5349] dark:bg-[#2D2516]">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <JlptBadge level={activeSession.jlptLevel} prefix="JLPT " className="shrink-0" />
                    <h2 className="break-words text-sm font-extrabold text-[#1E293B] sm:truncate sm:text-base dark:text-[#F3EFE6]">
                      {getSessionDisplayTitle(activeSession, scenarios)}
                    </h2>
                  </div>
                  <p className="mt-0.5 break-words text-xs font-semibold text-[#57534E] dark:text-[#B5AEA4]">
                    {activeSession.persona ||
                      activeScenarioObj?.persona ||
                      'Nhấn vào từng từ tiếng Nhật trong tin nhắn AI để tra từ & lưu vào SRS.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Inline TTS speed pill in chat header */}
                  <div className="inline-flex items-center gap-0.5 rounded-xl border-[1.25px] border-[#1E293B] bg-white p-0.5 dark:border-[#5C5349] dark:bg-[#1D1A17]">
                    {TTS_SPEED_OPTIONS.map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => setTtsSpeed(spd)}
                        title={`Tốc độ nghe mẫu ${spd === 1 ? '1.0x' : `${spd}x`}`}
                        className={`min-h-[34px] rounded-lg px-2 py-1 text-[11px] font-extrabold transition-colors duration-150 sm:min-h-0 ${
                          ttsSpeed === spd
                            ? 'bg-[#1E293B] text-[#FACC15] dark:bg-[#FACC15] dark:text-[#1E293B]'
                            : 'text-[#57534E] hover:text-[#1E293B] dark:text-[#B5AEA4] dark:hover:text-[#F3EFE6]'
                        }`}
                      >
                        {spd === 1 ? '1.0x' : `${spd}x`}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowTranslations((v) => !v)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border-[1.25px] border-[#1E293B] bg-white px-3 py-1.5 text-xs font-extrabold text-[#1E293B] hover:bg-[#FBF2D5] sm:min-h-0 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
                  >
                    {showTranslations ? (
                      <Eye className="h-3.5 w-3.5 shrink-0 text-[#059669] dark:text-emerald-400" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 shrink-0 text-[#57534E] dark:text-[#B5AEA4]" />
                    )}
                    <span>{showTranslations ? 'Đang hiện dịch VI' : 'Đang ẩn dịch VI'}</span>
                  </button>
                </div>
              </div>

              {/* Graceful Mic / TTS Environment Hint Bar */}
              {(micHint || ttsNotice) && (
                <div className="flex items-start gap-2 border-b border-[#EFE8D5] bg-[#FFFBEB] px-3.5 py-2.5 text-xs font-semibold text-[#92400E] sm:px-5 dark:border-[#36302A] dark:bg-[#2D2516]/80 dark:text-amber-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706] dark:text-amber-400" />
                  <span className="min-w-0 break-words">{micHint || ttsNotice}</span>
                </div>
              )}

              {/* Message Thread (Memoized bubbles prevent re-renders while typing or streaming SSE) */}
              <div className="h-[56dvh] min-h-[320px] space-y-3.5 overflow-y-auto bg-[#FCF9F0]/60 p-3 sm:h-[520px] sm:space-y-4 sm:p-5 dark:bg-[#141210]/80">
                {messages.map((msg) => {
                  const textJp = getMessageJp(msg);
                  const saveKey = `msg-${msg.id}`;
                  const ttsKey = `msg-tts-${msg.id}`;
                  const isRecordingThis = recordingMsgId === msg.id;
                  const selectedTokenSurface =
                    selectedWord && selectedWord.sentenceText === textJp
                      ? selectedWord.token.surface
                      : null;

                  return (
                    <RoleplayMessageBubble
                      key={msg.id}
                      msg={msg}
                      sessionJlptLevel={String(activeSession.jlptLevel)}
                      furiganaMode={furiganaMode}
                      userLevel={user?.currentLevel || 'N5'}
                      showTranslations={showTranslations}
                      ttsSupported={ttsSupported}
                      ttsSpeed={ttsSpeed}
                      micDisabled={micDisabled}
                      micDisabledReason={micDisabledReason}
                      isSpeakingThis={speakingKey === ttsKey}
                      isRecordingThis={isRecordingThis}
                      liveTranscriptForThis={isRecordingThis ? liveTranscript : ''}
                      recording={recordings[msg.id]}
                      isPlayingThisVoice={playingVoiceMsgId === msg.id}
                      savedStatus={savedSentenceKeys[saveKey]}
                      isSavingThisSrs={
                        saveSentenceToSrsMutation.isPending &&
                        saveSentenceToSrsMutation.variables?.key === saveKey
                      }
                      selectedTokenSurface={selectedTokenSurface}
                      waveformBarRefs={waveformBarRefs}
                      onSpeak={handleSpeakJapanese}
                      onToggleMic={handleToggleMic}
                      onPlayRecordedVoice={handlePlayRecordedVoice}
                      onSaveSentenceToSrs={handleSaveSentenceToSrs}
                      onSelectWord={handleSelectWord}
                    />
                  );
                })}

                {/* Live SSE Streaming Bubble */}
                {isStreaming && (
                  <div className="flex gap-2 sm:gap-3">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-[#FACC15] text-[#1E293B] sm:h-8 sm:w-8 dark:border-[#5C5349]">
                      <Bot className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    </div>
                    <div className="min-w-0 max-w-[92%] break-words rounded-2xl border-[1.5px] border-[#1E293B] bg-white px-3 py-2.5 shadow-[2px_2px_0_#1E293B] sm:max-w-[82%] sm:px-4 sm:py-3 dark:border-[#5C5349] dark:bg-[#1D1A17] dark:shadow-[2px_2px_0_#070605]">
                      {streamingDraft ? (
                        <p className="break-words text-[15px] font-semibold leading-relaxed text-[#1E293B] dark:text-[#F3EFE6]">
                          {streamingDraft}
                          <span className="ml-0.5 inline-block h-4 w-2 animate-pulse bg-[#FACC15] align-middle" />
                        </p>
                      ) : (
                        <div className="flex items-center gap-2 text-xs font-bold text-[#57534E] dark:text-[#B5AEA4]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#92400E] dark:text-amber-400" />
                          AI đang suy nghĩ câu trả lời...
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div ref={chatEndRef} />
              </div>

              {/* Collapsible 3 Suggested Replies Strip */}
              {latestSuggestions.length > 0 && (
                <div className="border-t-[1.5px] border-[#1E293B] bg-[#FBF2D5]/70 px-3.5 py-3 sm:px-5 dark:border-[#5C5349] dark:bg-[#26221E]">
                  <button
                    type="button"
                    onClick={() => setSuggestionsExpanded((v) => !v)}
                    className="flex min-h-[38px] w-full items-center justify-between gap-2 text-left sm:min-h-0"
                  >
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#92400E] dark:text-amber-300">
                      <Lightbulb className="h-4 w-4 shrink-0" />
                      <span className="break-words">
                        3 phương án trả lời đề xuất (bấm để điền nhanh)
                      </span>
                    </span>
                    {suggestionsExpanded ? (
                      <ChevronDown className="h-4 w-4 shrink-0 text-[#1E293B] dark:text-[#F3EFE6]" />
                    ) : (
                      <ChevronUp className="h-4 w-4 shrink-0 text-[#1E293B] dark:text-[#F3EFE6]" />
                    )}
                  </button>

                  <div
                    className="kf-accordion"
                    data-open={suggestionsExpanded ? 'true' : 'false'}
                  >
                    <div className="kf-accordion-inner">
                      <div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-3">
                        {latestSuggestions.slice(0, 3).map((sug, idx) => {
                          const meta = getSuggestionToneMeta(sug);
                          const sugTtsKey = `sug-tts-${idx}-${sug.jp.slice(0, 12)}`;
                          const isSpeakingSug = speakingKey === sugTtsKey;
                          return (
                            <div
                              key={`${sug.tone}-${idx}`}
                              className="kf-card-interactive flex min-w-0 flex-col justify-between rounded-xl border-[1.25px] border-[#1E293B] bg-white p-3 text-left hover:bg-[#FEF9E7] hover:shadow-[2px_2px_0_#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:hover:bg-[#2F2A24] dark:hover:shadow-[2px_2px_0_#070605]"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                  <span
                                    className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${meta.style}`}
                                  >
                                    {meta.label}
                                  </span>
                                  {ttsSupported && (
                                    <button
                                      type="button"
                                      onClick={() => handleSpeakJapanese(sugTtsKey, sug.jp)}
                                      title="Nghe mẫu câu gợi ý này"
                                      aria-label="Nghe mẫu câu gợi ý"
                                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition-colors duration-150 sm:h-6 sm:w-6 ${
                                        isSpeakingSug
                                          ? 'border-[#1E293B] bg-[#FACC15] text-[#1E293B] dark:border-[#5C5349]'
                                          : 'border-[#1E293B]/25 bg-[#FCF9F0] text-[#57534E] hover:border-[#1E293B] hover:bg-[#FEF3C7] hover:text-[#1E293B] dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#B5AEA4] dark:hover:border-[#FACC15] dark:hover:bg-[#2D2516] dark:hover:text-[#FACC15]'
                                      }`}
                                    >
                                      <Volume2 className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleApplySuggestion(sug)}
                                  disabled={isStreaming}
                                  className="mt-1.5 block w-full text-left disabled:opacity-60"
                                >
                                  <p className="break-words text-xs font-extrabold leading-snug text-[#1E293B] dark:text-[#F3EFE6]">
                                    {sug.jp}
                                  </p>
                                  {sug.reading && (
                                    <p className="mt-0.5 break-words text-[11px] font-semibold text-[#92400E] dark:text-amber-300">
                                      {sug.reading}
                                    </p>
                                  )}
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleApplySuggestion(sug)}
                                disabled={isStreaming}
                                className="mt-1.5 block w-full break-words border-t border-[#EFE8D5] pt-1.5 text-left text-[11px] font-medium text-[#57534E] disabled:opacity-60 dark:border-[#36302A] dark:text-[#B5AEA4]"
                              >
                                {sug.vi}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* IME-Safe Chat Composer */}
              <div className="border-t-[1.5px] border-[#1E293B] bg-white p-3 sm:p-4 dark:border-[#5C5349] dark:bg-[#1D1A17]">
                <div className="flex items-end gap-2 sm:gap-2.5">
                  <textarea
                    ref={chatInputRef}
                    rows={2}
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={chatIme.guardEnter(() => {
                      void handleSendRoleplay();
                    })}
                    {...chatIme.imeProps}
                    disabled={isStreaming}
                    maxLength={1000}
                    placeholder="Nhập câu trả lời bằng tiếng Nhật... (Enter để gửi, Shift+Enter xuống dòng — an toàn với bộ gõ IME)"
                    className="min-h-[48px] min-w-0 flex-1 resize-none rounded-xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] px-3 py-2.5 text-base font-medium text-[#1E293B] outline-none placeholder:text-[#A8A29E] focus:bg-white focus:ring-2 focus:ring-[#FACC15] disabled:opacity-60 sm:px-3.5 sm:text-sm dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B] dark:focus:bg-[#1D1A17]"
                  />

                  {isStreaming ? (
                    <button
                      type="button"
                      onClick={() => streamAbortRef.current?.abort()}
                      className="inline-flex h-12 min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-[#DC2626] bg-[#FEE2E2] px-3.5 text-xs font-extrabold text-[#991B1B] hover:bg-[#FECACA] sm:px-4 dark:border-red-700/60 dark:bg-red-950/60 dark:text-red-300 dark:hover:bg-red-900/60"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                      Dừng
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleSendRoleplay()}
                      disabled={!chatInput.trim() || (quota ? quota.remaining <= 0 : false)}
                      className="kf-btn-ink inline-flex h-12 min-h-[44px] shrink-0 items-center justify-center gap-1.5 px-4 text-xs font-extrabold disabled:opacity-50 sm:px-5"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Gửi
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Mobile / Tablet Dismissible Bottom Sheet for Word Lookup (GPU translateY + backdrop opacity) */}
      <div
        className={`fixed inset-0 z-30 bg-[#1E293B]/35 backdrop-blur-[1px] transition-[opacity,visibility] duration-200 ease-out motion-reduce:transition-none lg:hidden dark:bg-black/70 ${
          selectedWord
            ? 'pointer-events-auto visible opacity-100'
            : 'pointer-events-none invisible opacity-0'
        }`}
        onClick={() => setSelectedWord(null)}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal={selectedWord ? true : undefined}
        aria-hidden={!selectedWord}
        aria-label="Tra từ điển nhanh"
        className={`fixed inset-x-0 bottom-0 z-40 max-h-[75dvh] overflow-y-auto overscroll-contain rounded-t-3xl border-t-2 border-[#1E293B] bg-[#FCF9F0] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(30,41,59,0.2)] transition-[transform,opacity,visibility] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform motion-reduce:transition-none lg:hidden dark:border-[#5C5349] dark:bg-[#141210] dark:shadow-[0_-8px_24px_rgba(0,0,0,0.55)] ${
          selectedWord
            ? 'pointer-events-auto visible translate-y-0 opacity-100'
            : 'pointer-events-none invisible translate-y-full opacity-0'
        }`}
      >
        <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-[#1E293B]/25 dark:bg-[#5C5349]" />
        {displayedSheetWord && (
          <ReadingWordLookupPanel
            selected={displayedSheetWord}
            onClose={() => setSelectedWord(null)}
            onSavedToSrs={(lemma) =>
              setGlobalNotice(`Đã lưu từ "${lemma}" từ hội thoại nhập vai vào FSRS-5!`)
            }
          />
        )}
      </div>
    </div>
  );
}
