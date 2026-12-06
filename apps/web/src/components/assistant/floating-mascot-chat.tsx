'use client';

import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  RefObject,
} from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  AlertCircle,
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Compass,
  HelpCircle,
  Lightbulb,
  Link2,
  RotateCcw,
  Settings2,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AssistantMascotId,
  AssistantPageType,
} from '@/lib/types';
import {
  MASCOT_PRESETS,
  formatAssistantContextLabel,
  getMascotDisplayName,
  isAssistantHiddenRoute,
  isStudyRoute,
  isValidCustomAvatarDataUrl,
} from '@/lib/assistant';
import { useAuth } from '@/components/auth-provider';
import { useImeGuard } from '@/hooks/use-ime-guard';
import { MascotAvatar, type MascotMood } from './mascot-art';
import {
  useAssistant,
  type AssistantMessage,
} from './assistant-provider';

type QuickPromptIconName =
  | 'lightbulb'
  | 'book'
  | 'sparkles'
  | 'check'
  | 'help'
  | 'compass';

interface QuickPromptChip {
  label: string;
  prompt: string;
  icon: QuickPromptIconName;
  spoilerSafeOverride?: boolean;
}

const QUICK_PROMPTS_BY_PAGE: Record<AssistantPageType, readonly QuickPromptChip[]> = {
  exam_taking: [
    {
      label: 'Gợi ý không lộ đáp án',
      prompt: 'Cho mình gợi ý làm câu này mà không tiết lộ đáp án nhé.',
      icon: 'lightbulb',
      spoilerSafeOverride: true,
    },
    {
      label: 'Giải thích từ khó',
      prompt:
        'Giải thích các từ vựng và Kanji quan trọng trong câu này kèm cách đọc giúp mình.',
      icon: 'book',
    },
    {
      label: 'Phân tích ngữ pháp',
      prompt: 'Phân tích cấu trúc ngữ pháp xuất hiện trong câu này giúp mình.',
      icon: 'sparkles',
    },
    {
      label: 'Giải thích đáp án A–D',
      prompt:
        'Hãy giải thích chi tiết từng phương án A, B, C, D và chỉ ra đáp án đúng giúp mình.',
      icon: 'check',
      spoilerSafeOverride: false,
    },
  ],
  exam_review: [
    {
      label: 'Vì sao sai câu này?',
      prompt:
        'Giải thích vì sao đáp án mình chọn chưa đúng và cách phân tích để chọn đúng câu này.',
      icon: 'help',
    },
    {
      label: 'Phân tích từ vựng',
      prompt:
        'Phân tích các từ vựng và Kanji quan trọng trong câu này kèm nghĩa tiếng Việt.',
      icon: 'book',
    },
    {
      label: 'Điểm ngữ pháp cần nhớ',
      prompt:
        'Tóm tắt điểm ngữ pháp cốt lõi cần nhớ từ câu này và cách tránh bẫy JLPT.',
      icon: 'sparkles',
    },
    {
      label: 'Cách tránh bẫy tương tự',
      prompt:
        'Chỉ cho mình dấu hiệu nhận biết và mẹo tránh bẫy với dạng câu hỏi này trong đề thi JLPT.',
      icon: 'compass',
    },
  ],
  lesson: [
    {
      label: 'Phân biệt ngữ pháp',
      prompt:
        'Giúp mình phân biệt các mẫu ngữ pháp dễ nhầm lẫn trong bài học này nhé.',
      icon: 'sparkles',
    },
    {
      label: 'Dịch & phân tích câu',
      prompt:
        'Hãy lấy một câu ví dụ tiêu biểu theo bài học này rồi dịch và phân tích chi tiết giúp mình.',
      icon: 'book',
    },
    {
      label: 'Đặt câu ví dụ thực tế',
      prompt:
        'Cho mình 2–3 câu ví dụ giao tiếp tự nhiên ứng dụng kiến thức của bài học này kèm giải thích ngắn.',
      icon: 'lightbulb',
    },
    {
      label: 'Mẹo thi JLPT',
      prompt: 'Chia sẻ 3 mẹo học và làm bài JLPT hiệu quả cho trình độ của mình nhé.',
      icon: 'compass',
    },
  ],
  reading: [
    {
      label: 'Phân biệt ngữ pháp',
      prompt:
        'Giải thích những điểm ngữ pháp hay gặp trong bài đọc hiểu ở trình độ này giúp mình.',
      icon: 'sparkles',
    },
    {
      label: 'Dịch & phân tích câu',
      prompt:
        'Hướng dẫn mình cách nắm ý chính và phân tích cấu trúc câu dài trong bài đọc này nhé.',
      icon: 'book',
    },
    {
      label: 'Tóm tắt ý chính đoạn văn',
      prompt:
        'Gợi ý cách xác định câu chủ đề và từ nối quan trọng để tóm tắt nhanh bài đọc này giúp mình.',
      icon: 'lightbulb',
    },
    {
      label: 'Mẹo thi JLPT',
      prompt: 'Cho mình mẹo đọc nhanh và tránh bẫy trong phần đọc hiểu JLPT nhé.',
      icon: 'compass',
    },
  ],
  general: [
    {
      label: 'Phân biệt ngữ pháp',
      prompt:
        'Giúp mình phân biệt các cặp ngữ pháp JLPT hay nhầm lẫn nhất ở trình độ hiện tại nhé.',
      icon: 'sparkles',
    },
    {
      label: 'Dịch & phân tích câu',
      prompt:
        'Mình muốn luyện dịch và phân tích câu tiếng Nhật — bạn ra 1 câu ví dụ ngắn để mình thử nhé!',
      icon: 'book',
    },
    {
      label: 'Mẹo nhớ chữ Kanji',
      prompt:
        'Gợi ý cách học và phân biệt nhanh các chữ Kanji dễ nhầm lẫn theo trình độ của mình nhé.',
      icon: 'lightbulb',
    },
    {
      label: 'Mẹo thi JLPT',
      prompt: 'Chia sẻ 3 mẹo ôn tập và làm bài thi JLPT thực chiến hiệu quả nhất nhé.',
      icon: 'compass',
    },
  ],
};

function QuickPromptIcon({
  name,
  className = 'h-3.5 w-3.5 shrink-0',
}: {
  name: QuickPromptIconName;
  className?: string;
}) {
  switch (name) {
    case 'lightbulb':
      return <Lightbulb className={`${className} text-[#D97706] dark:text-[#FBBF24]`} aria-hidden="true" />;
    case 'book':
      return <BookOpen className={`${className} text-[#64748B] dark:text-[#B5AEA4]`} aria-hidden="true" />;
    case 'sparkles':
      return <Sparkles className={`${className} text-[#B45309] dark:text-[#FACC15]`} aria-hidden="true" />;
    case 'check':
      return <CheckCircle2 className={`${className} text-[#047857] dark:text-emerald-400`} aria-hidden="true" />;
    case 'help':
      return <HelpCircle className={`${className} text-[#D97706] dark:text-[#FBBF24]`} aria-hidden="true" />;
    case 'compass':
      return <Compass className={`${className} text-[#64748B] dark:text-[#B5AEA4]`} aria-hidden="true" />;
  }
}

const INLINE_MD_RE =
  /(`[^`\n]+?`|\*\*\*[^*\n]+?\*\*\*|\*\*[^*\n]+?\*\*|\*(?:[^\s*][^*\n]*?[^\s*]|[^\s*])\*)/g;

function renderInlineFormatting(text: string): ReactNode[] {
  const tokens = text.split(INLINE_MD_RE);
  return tokens.map((token, idx) => {
    if (!token) return null;
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code
          key={idx}
          className="rounded-md bg-[#EAE4D7]/80 px-1.5 py-0.5 font-mono text-[0.86em] font-semibold text-[#0F172A] dark:bg-[#352F29] dark:text-[#FACC15]"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith('***') && token.endsWith('***') && token.length > 6) {
      return (
        <strong key={idx} className="font-bold italic text-[#0F172A] dark:text-[#FFFDF7]">
          {token.slice(3, -3)}
        </strong>
      );
    }
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#0F172A] dark:text-[#FFFDF7]">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      return (
        <em key={idx} className="italic text-[#475569] dark:text-[#D1C9BE]">
          {token.slice(1, -1)}
        </em>
      );
    }
    return <Fragment key={idx}>{token}</Fragment>;
  });
}

const FormattedMessageContent = memo(function FormattedMessageContent({
  content,
  isUser,
}: {
  content: string;
  isUser: boolean;
}) {
  if (isUser) {
    return (
      <p className="whitespace-pre-wrap break-words leading-[1.55]">{content}</p>
    );
  }

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const elements: ReactNode[] = [];
  let bulletBuffer: string[] = [];

  const flushBullets = (keyPrefix: string) => {
    if (bulletBuffer.length === 0) return;
    elements.push(
      <ul key={`ul-${keyPrefix}`} className="my-1.5 space-y-1.5 pl-4">
        {bulletBuffer.map((item, i) => (
          <li
            key={i}
            className="list-disc break-words leading-[1.65] marker:text-[#B45309]/70 dark:marker:text-[#FBBF24]/80"
          >
            {renderInlineFormatting(item)}
          </li>
        ))}
      </ul>,
    );
    bulletBuffer = [];
  };

  lines.forEach((rawLine, index) => {
    const trimmed = rawLine.trim();
    const bulletMatch = trimmed.match(/^(?:[-•*]|\d+\.)\s+(.*)$/);
    if (bulletMatch) {
      bulletBuffer.push(bulletMatch[1]);
      return;
    }

    flushBullets(String(index));

    if (!trimmed) {
      if (elements.length > 0) {
        elements.push(<div key={`sp-${index}`} className="h-1.5" />);
      }
      return;
    }

    const headingMatch = trimmed.match(/^#{1,4}\s+(.*)$/);
    if (headingMatch) {
      elements.push(
        <p key={`h-${index}`} className="pt-1 font-bold text-[#0F172A] dark:text-[#FFFDF7]">
          {renderInlineFormatting(headingMatch[1])}
        </p>,
      );
      return;
    }

    elements.push(
      <p key={`p-${index}`} className="break-words leading-[1.65]">
        {renderInlineFormatting(trimmed)}
      </p>,
    );
  });

  flushBullets('end');

  return (
    <div className="space-y-1.5 text-[13.5px] leading-[1.65] text-[#1E293B] dark:text-[#F3EFE6]">
      {elements}
    </div>
  );
});

interface AssistantChatPanelProps {
  panelSide: 'left' | 'right';
  triggerButtonRef: RefObject<HTMLButtonElement | null>;
}

function AssistantChatPanel({
  panelSide,
  triggerButtonRef,
}: AssistantChatPanelProps) {
  const {
    config,
    updateConfig,
    closeChat,
    pageContext,
    effectiveContext,
    detachedContext,
    detachContext,
    reattachContext,
    spoilerSafe,
    setSpoilerSafe,
    messages,
    clearMessages,
    isSending,
    aiMode,
    quota,
    lastError,
    clearError,
    sendMessage,
  } = useAssistant();

  const [draft, setDraft] = useState('');
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);

  const headingId = useId();
  const textareaId = useId();
  const panelRef = useRef<HTMLElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const switcherContainerRef = useRef<HTMLDivElement | null>(null);
  const quickMenuRef = useRef<HTMLDivElement | null>(null);
  const { imeProps, guardEnter } = useImeGuard();

  const buddyName = getMascotDisplayName(config);
  const hasCustomAvatar = isValidCustomAvatarDataUrl(config.customAvatarDataUrl);
  const activePageType: AssistantPageType = effectiveContext?.pageType ?? 'general';
  const quickPrompts = QUICK_PROMPTS_BY_PAGE[activePageType];
  const contextLabel = useMemo(
    () => formatAssistantContextLabel(effectiveContext),
    [effectiveContext],
  );
  const compactContextLabel = useMemo(
    () => formatAssistantContextLabel(effectiveContext, { compact: true }),
    [effectiveContext],
  );

  // Focus input when chat mounts
  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      textareaRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(id);
  }, []);

  // Auto-scroll to latest message or thinking indicator
  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    messagesEndRef.current?.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [messages.length, isSending]);

  // Close quick menu automatically when conversation is cleared
  useEffect(() => {
    if (messages.length === 0 && quickMenuOpen) {
      setQuickMenuOpen(false);
    }
  }, [messages.length, quickMenuOpen]);

  // Close on Escape (close open popovers first), returning focus to trigger
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (quickMenuOpen) {
        e.preventDefault();
        setQuickMenuOpen(false);
        return;
      }
      if (switcherOpen) {
        e.preventDefault();
        setSwitcherOpen(false);
        return;
      }
      e.preventDefault();
      closeChat();
      window.requestAnimationFrame(() => {
        triggerButtonRef.current?.focus({ preventScroll: true });
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quickMenuOpen, switcherOpen, closeChat, triggerButtonRef]);

  // Click outside closes mascot switcher popover
  useEffect(() => {
    if (!switcherOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        switcherContainerRef.current &&
        !switcherContainerRef.current.contains(e.target as Node)
      ) {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [switcherOpen]);

  // Click outside closes quick actions menu
  useEffect(() => {
    if (!quickMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        quickMenuRef.current &&
        !quickMenuRef.current.contains(e.target as Node)
      ) {
        setQuickMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [quickMenuOpen]);

  // Click outside closes the chat panel (leaving desktop page naturally interactive)
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const target = e.target;
      if (!(target instanceof Node)) return;

      // Ignore clicks on viewport scrollbar so users can scroll the page while reading chat
      if (
        target === document.documentElement &&
        (e.clientX >= document.documentElement.clientWidth ||
          e.clientY >= document.documentElement.clientHeight)
      ) {
        return;
      }

      // Ignore clicks anywhere inside the chat panel (including header popovers & quick menu)
      if (panelRef.current?.contains(target)) return;

      const targetElement =
        target instanceof Element ? target : target.parentElement;

      // Ignore assistant triggers (mascot, Hỏi AI, Hỏi trợ lý, Thử chat ngay) so they toggle cleanly,
      // and ignore the mobile backdrop scrim (which handles its own click without ghost-click pass-through)
      if (
        targetElement?.closest(
          '[data-assistant-trigger="true"], [data-assistant-backdrop="true"]',
        )
      ) {
        return;
      }

      closeChat();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () =>
      document.removeEventListener('pointerdown', onPointerDown, true);
  }, [closeChat]);

  const handleCloseWithFocus = useCallback(() => {
    closeChat();
    window.requestAnimationFrame(() => {
      triggerButtonRef.current?.focus({ preventScroll: true });
    });
  }, [closeChat, triggerButtonRef]);

  const handleClearMessages = useCallback(() => {
    setQuickMenuOpen(false);
    clearMessages();
  }, [clearMessages]);

  const submitDraft = useCallback(() => {
    const clean = draft.trim();
    if (!clean || isSending) return;
    setDraft('');
    setQuickMenuOpen(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = '';
      textareaRef.current.style.overflowY = 'hidden';
    }
    void sendMessage(clean);
  }, [draft, isSending, sendMessage]);

  const handleFormSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      submitDraft();
    },
    [submitDraft],
  );

  const handleTextareaChange = useCallback((value: string) => {
    setDraft(value);
    const el = textareaRef.current;
    if (!el) return;
    if (!value) {
      el.style.height = '';
      el.style.overflowY = 'hidden';
      return;
    }
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
    el.style.overflowY = el.scrollHeight > 112 ? 'auto' : 'hidden';
  }, []);

  const handleQuickPrompt = useCallback(
    (chip: QuickPromptChip) => {
      if (isSending) return;
      setQuickMenuOpen(false);
      void sendMessage(chip.prompt, {
        spoilerSafeOverride: chip.spoilerSafeOverride,
      });
    },
    [isSending, sendMessage],
  );

  const handleSelectMascot = useCallback(
    (mascotId: AssistantMascotId) => {
      updateConfig({ mascot: mascotId }, { syncServer: true });
      setSwitcherOpen(false);
    },
    [updateConfig],
  );

  const latestAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'assistant') {
        return messages[i].id;
      }
    }
    return null;
  }, [messages]);

  const desktopAnchorClass =
    panelSide === 'left'
      ? 'sm:left-5 sm:right-auto'
      : 'sm:right-5 sm:left-auto';

  const statusDotClass =
    aiMode === 'live'
      ? 'bg-[#10B981]'
      : aiMode === 'demo'
        ? 'bg-[#F59E0B]'
        : 'bg-[#94A3B8]';

  const statusText =
    aiMode === 'live'
      ? 'AI Live'
      : aiMode === 'demo'
        ? 'Smart Demo'
        : 'Trợ lý JLPT';

  return (
    <>
      {/* Mobile backdrop scrim */}
      <div
        aria-hidden="true"
        data-assistant-backdrop="true"
        onClick={handleCloseWithFocus}
        className="kf-fade-in fixed inset-0 z-40 bg-[#0F172A]/28 backdrop-blur-[2px] sm:hidden dark:bg-black/60"
      />

      {/* Elevated editorial AI panel */}
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby={headingId}
        data-side={panelSide}
        className={`kf-chat-pop fixed inset-x-3 bottom-3 z-50 flex h-[min(78dvh,580px)] flex-col overflow-hidden rounded-2xl border border-[#E6E0D4] bg-white ring-1 ring-[#1E293B]/[0.04] shadow-[0_24px_60px_-12px_rgba(15,23,42,0.18),0_4px_16px_-4px_rgba(15,23,42,0.08)] sm:bottom-[92px] sm:h-[min(600px,calc(100dvh-7.25rem))] sm:w-[400px] sm:rounded-[24px] md:w-[420px] dark:border-[#36302A] dark:bg-[#1C1917] dark:ring-white/[0.04] dark:shadow-[0_20px_54px_-12px_rgba(0,0,0,0.68),0_4px_16px_-2px_rgba(0,0,0,0.45)] ${desktopAnchorClass}`}
      >
        {/* Airy Minimalist Header */}
        <header className="relative flex shrink-0 items-center justify-between gap-2 border-b border-[#F1ECE2] bg-white px-4 py-3 dark:border-[#332E29] dark:bg-[#231F1B]">
          <h2 id={headingId} className="sr-only">
            Trợ lý học tập {buddyName}
          </h2>

          <div ref={switcherContainerRef} className="relative flex min-w-0 items-center">
            <button
              type="button"
              onClick={() => {
                setQuickMenuOpen(false);
                setSwitcherOpen((prev) => !prev);
              }}
              aria-expanded={switcherOpen}
              aria-haspopup="true"
              aria-label="Đổi nhân vật trợ lý nhanh"
              title="Đổi nhân vật trợ lý nhanh"
              className="group -ml-1.5 flex min-w-0 items-center gap-2.5 rounded-xl px-1.5 py-1 text-left transition-colors hover:bg-[#FAF8F4] dark:hover:bg-[#2E2924]"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FAF6EC] dark:bg-[#2D2516]">
                <MascotAvatar
                  mascot={config.mascot}
                  customAvatarDataUrl={config.customAvatarDataUrl}
                  mood={isSending ? 'thinking' : 'happy'}
                  size="xs"
                />
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-1">
                  <span className="truncate text-[14px] font-bold tracking-[-0.01em] text-[#0F172A] dark:text-[#F3EFE6]">
                    {buddyName}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 text-[#94A3B8] transition-transform duration-150 group-hover:text-[#475569] dark:text-[#8E867B] dark:group-hover:text-[#F3EFE6] ${
                      switcherOpen ? 'rotate-180' : ''
                    }`}
                  />
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium leading-none text-[#64748B] dark:text-[#B5AEA4]">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass}`}
                    aria-hidden="true"
                  />
                  <span>{statusText}</span>
                </span>
              </span>
            </button>

            {/* Quick Mascot Switcher Popover */}
            {switcherOpen && (
              <div
                role="region"
                aria-label="Chọn nhân vật trợ lý"
                className="kf-fade-rise absolute left-0 top-[calc(100%+8px)] z-30 w-[min(296px,calc(100vw-3.5rem))] rounded-2xl border border-[#E6E0D4] bg-white p-3.5 shadow-[0_16px_40px_-8px_rgba(15,23,42,0.16),0_2px_8px_-2px_rgba(15,23,42,0.06)] dark:border-[#36302A] dark:bg-[#231F1B] dark:shadow-[0_18px_44px_-8px_rgba(0,0,0,0.72),0_2px_10px_-2px_rgba(0,0,0,0.45)]"
              >
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#B5AEA4]">
                    Đổi trợ lý
                  </p>
                  <div className="inline-flex items-center rounded-lg bg-[#F5F2EB] p-0.5 dark:bg-[#141210]">
                    <button
                      type="button"
                      onClick={() => updateConfig({ position: 'left' }, { syncServer: true })}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                        config.position === 'left'
                          ? 'bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:bg-[#2F2A24] dark:text-[#F3EFE6] dark:shadow-[0_1px_2px_rgba(0,0,0,0.35)]'
                          : 'text-[#64748B] hover:text-[#334155] dark:text-[#8E867B] dark:hover:text-[#F3EFE6]'
                      }`}
                    >
                      Góc trái
                    </button>
                    <button
                      type="button"
                      onClick={() => updateConfig({ position: 'right' }, { syncServer: true })}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                        config.position === 'right'
                          ? 'bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:bg-[#2F2A24] dark:text-[#F3EFE6] dark:shadow-[0_1px_2px_rgba(0,0,0,0.35)]'
                          : 'text-[#64748B] hover:text-[#334155] dark:text-[#8E867B] dark:hover:text-[#F3EFE6]'
                      }`}
                    >
                      Góc phải
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {MASCOT_PRESETS.map((preset) => {
                    const selected = config.mascot === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectMascot(preset.id)}
                        className={`relative flex flex-col items-center gap-1 rounded-xl p-2 text-center transition-colors ${
                          selected
                            ? 'bg-[#FEF9E7] text-[#0F172A] ring-[1.5px] ring-[#F59E0B] dark:bg-[#2D2516] dark:text-[#F3EFE6] dark:ring-[#FACC15]'
                            : 'bg-[#FAF8F4] text-[#334155] hover:bg-[#F3EFE6] dark:bg-[#26221E] dark:text-[#D6CFC5] dark:hover:bg-[#2F2A24]'
                        }`}
                      >
                        {selected && (
                          <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#F59E0B] text-white dark:bg-[#FACC15] dark:text-[#141210]">
                            <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                          </span>
                        )}
                        <MascotAvatar mascot={preset.id} size="xs" />
                        <span className="line-clamp-1 text-[11px] font-semibold">
                          {preset.name.split(' ')[0]}
                        </span>
                      </button>
                    );
                  })}

                  {hasCustomAvatar && (
                    <button
                      type="button"
                      onClick={() => handleSelectMascot('custom')}
                      className={`relative flex flex-col items-center gap-1 rounded-xl p-2 text-center transition-colors ${
                        config.mascot === 'custom'
                          ? 'bg-[#FEF9E7] text-[#0F172A] ring-[1.5px] ring-[#F59E0B] dark:bg-[#2D2516] dark:text-[#F3EFE6] dark:ring-[#FACC15]'
                          : 'bg-[#FAF8F4] text-[#334155] hover:bg-[#F3EFE6] dark:bg-[#26221E] dark:text-[#D6CFC5] dark:hover:bg-[#2F2A24]'
                      }`}
                    >
                      {config.mascot === 'custom' && (
                        <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#F59E0B] text-white dark:bg-[#FACC15] dark:text-[#141210]">
                          <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                        </span>
                      )}
                      <MascotAvatar
                        mascot="custom"
                        customAvatarDataUrl={config.customAvatarDataUrl}
                        size="xs"
                      />
                      <span className="line-clamp-1 text-[11px] font-semibold">
                        Ảnh riêng
                      </span>
                    </button>
                  )}
                </div>

                <Link
                  href="/onboarding#ai-buddy"
                  onClick={closeChat}
                  className="mt-3 flex items-center justify-center gap-1.5 rounded-xl bg-[#FAF8F4] px-3 py-2 text-[12px] font-semibold text-[#334155] transition-colors hover:bg-[#F3EFE6] hover:text-[#0F172A] dark:bg-[#26221E] dark:text-[#D6CFC5] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
                >
                  <Settings2 className="h-3.5 w-3.5 text-[#64748B] dark:text-[#B5AEA4]" />
                  Tải ảnh riêng &amp; Tùy chỉnh thêm
                </Link>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={handleClearMessages}
              disabled={messages.length === 0 || isSending}
              aria-label="Xóa lịch sử trò chuyện"
              title="Xóa hội thoại"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#64748B] transition-colors hover:bg-[#F5F2EB] hover:text-[#0F172A] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-[#64748B] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6] dark:disabled:hover:bg-transparent dark:disabled:hover:text-[#B5AEA4]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleCloseWithFocus}
              aria-label="Đóng trợ lý (Esc)"
              title="Đóng (Esc)"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#64748B] transition-colors hover:bg-[#F5F2EB] hover:text-[#0F172A] dark:text-[#B5AEA4] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Ultra-Slim Single-Line Context Strip */}
        {effectiveContext ? (
          <div className="flex shrink-0 flex-nowrap items-center justify-between gap-2 border-b border-[#EFEAE0] bg-[#FAF8F4] px-4 py-2 dark:border-[#332E29] dark:bg-[#231F1B]">
            <div className="flex min-w-0 items-center gap-2">
              {effectiveContext.level && (
                <span className="shrink-0 rounded-md bg-[#FEF3C7] px-1.5 py-0.5 text-[10.5px] font-bold tracking-wide text-[#92400E] dark:bg-amber-950/70 dark:text-amber-300">
                  {effectiveContext.level}
                </span>
              )}
              <span
                className="truncate text-[12px] font-semibold text-[#334155] dark:text-[#E2DCD3]"
                title={contextLabel}
              >
                {compactContextLabel}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {effectiveContext.pageType === 'exam_taking' && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={spoilerSafe}
                  onClick={() => setSpoilerSafe(!spoilerSafe)}
                  title="Khi bật, trợ lý sẽ gợi ý cách làm mà không lộ đáp án A/B/C/D"
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    spoilerSafe
                      ? 'bg-[#ECFDF5] text-[#047857] hover:bg-[#D1FAE5] dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950/90'
                      : 'bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0] dark:bg-[#2E2924] dark:text-[#B5AEA4] dark:hover:bg-[#3A342E]'
                  }`}
                >
                  {spoilerSafe ? (
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <ShieldOff className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="whitespace-nowrap">
                    {spoilerSafe ? 'Ẩn đáp án' : 'Hiện đáp án'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={detachContext}
                aria-label="Tách ngữ cảnh câu hiện tại để hỏi tự do"
                title="Tách ngữ cảnh"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#94A3B8] transition-colors hover:bg-[#ECE7DC] hover:text-[#334155] dark:text-[#8E867B] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : pageContext && detachedContext ? (
          <div className="flex shrink-0 flex-nowrap items-center justify-between gap-2 border-b border-[#EFEAE0] bg-[#FAF8F4] px-4 py-1.5 text-[11.5px] text-[#64748B] dark:border-[#332E29] dark:bg-[#231F1B] dark:text-[#B5AEA4]">
            <span className="truncate">Đang hỏi tự do (đã tách ngữ cảnh)</span>
            <button
              type="button"
              onClick={reattachContext}
              className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#0F172A] transition-colors hover:underline dark:text-[#FACC15]"
            >
              <Link2 className="h-3 w-3" />
              Gắn lại câu hiện tại
            </button>
          </div>
        ) : null}

        {/* Spotless Breathable Message Stream */}
        <div
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          className="kf-scrollbar-hidden flex-1 space-y-4 overflow-y-auto overscroll-contain bg-white px-4 py-4 dark:bg-[#1C1917]"
        >
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-1 py-5 text-center">
              <div className="mb-3 flex h-20 w-20 items-center justify-center rounded-full bg-[#FEF9E7]/85 dark:bg-[#2D2516]">
                <MascotAvatar
                  mascot={config.mascot}
                  customAvatarDataUrl={config.customAvatarDataUrl}
                  mood="happy"
                  size="preview"
                />
              </div>
              <h3 className="text-[15.5px] font-bold tracking-[-0.01em] text-[#0F172A] dark:text-[#F3EFE6]">
                Chào bạn! Mình là {buddyName}
              </h3>
              <p className="mt-1.5 max-w-[290px] text-[12.5px] leading-relaxed text-[#64748B] dark:text-[#B5AEA4]">
                {effectiveContext?.pageType === 'exam_taking'
                  ? `Mình đang xem cùng bạn ${
                      effectiveContext.questionNumber
                        ? `Câu ${effectiveContext.questionNumber}`
                        : 'đề thi hiện tại'
                    }. Chọn gợi ý nhanh hoặc đặt câu hỏi bất kỳ nhé!`
                  : effectiveContext?.pageType === 'exam_review'
                    ? 'Hãy hỏi mình vì sao đáp án đúng/sai hoặc phân tích từ vựng & ngữ pháp ngay nhé!'
                    : 'Hỏi mình mọi thắc mắc về Kanji, từ vựng, ngữ pháp hay mẹo luyện thi JLPT nhé!'}
              </p>

              <div className="mt-5 grid w-full grid-cols-2 gap-2">
                {quickPrompts.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    disabled={isSending}
                    onClick={() => handleQuickPrompt(chip)}
                    className="flex items-start gap-2 rounded-xl border border-[#ECE7DC] bg-[#FAF8F4] px-3 py-2.5 text-left text-[12px] font-semibold leading-snug text-[#1E293B] transition-colors hover:border-[#D9CEB8] hover:bg-[#FEF9E7]/70 disabled:opacity-50 dark:border-[#36302A] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:border-[#5C5349] dark:hover:bg-[#2D2516]"
                  >
                    <QuickPromptIcon
                      name={chip.icon}
                      className="mt-0.5 h-3.5 w-3.5 shrink-0"
                    />
                    <span className="min-w-0">{chip.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg: AssistantMessage) => {
                const isUser = msg.role === 'user';
                const isLatestAssistant = !isUser && msg.id === latestAssistantId;

                if (isUser) {
                  return (
                    <div key={msg.id} className="flex flex-col items-end">
                      <div className="max-w-[82%] rounded-2xl rounded-br-md bg-[#1E293B] px-3.5 py-2.5 text-[13.5px] leading-[1.55] text-white dark:bg-[#F3EFE6] dark:text-[#141210]">
                        <FormattedMessageContent content={msg.content} isUser />
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className="flex flex-col items-start">
                    <div className="flex w-full items-start gap-2.5">
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#FAF6EC] dark:bg-[#2D2516]">
                        <MascotAvatar
                          mascot={config.mascot}
                          customAvatarDataUrl={config.customAvatarDataUrl}
                          mood="idle"
                          size="xs"
                        />
                      </span>

                      <div className="min-w-0 max-w-[88%] rounded-2xl rounded-tl-md bg-[#F7F5F0] px-4 py-3 text-[13.5px] leading-[1.65] text-[#1E293B] dark:bg-[#26221E] dark:text-[#F3EFE6]">
                        <FormattedMessageContent
                          content={msg.content}
                          isUser={false}
                        />

                        {msg.spoilerProtected && (
                          <div className="mt-2.5 flex items-center gap-1.5 border-t border-[#E7E1D4] pt-2 text-[11px] font-medium text-[#047857] dark:border-[#36302A] dark:text-emerald-300">
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                            <span>Chế độ gợi ý — chưa tiết lộ đáp án</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Follow-up suggestions on latest assistant message */}
                    {isLatestAssistant &&
                      !isSending &&
                      msg.suggestions &&
                      msg.suggestions.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5 pl-9">
                          {msg.suggestions.slice(0, 3).map((suggestion) => (
                            <button
                              key={suggestion}
                              type="button"
                              onClick={() => void sendMessage(suggestion)}
                              className="rounded-full border border-[#E6E0D4] bg-white px-3 py-1.5 text-left text-[11.5px] font-medium text-[#334155] transition-colors hover:border-[#CBD5E1] hover:bg-[#FAF8F4] hover:text-[#0F172A] dark:border-[#36302A] dark:bg-[#231F1B] dark:text-[#D6CFC5] dark:hover:border-[#5C5349] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
                            >
                              {suggestion}
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
                );
              })}

              {/* Loading Indicator */}
              {isSending && (
                <div className="flex items-start gap-2.5" aria-busy="true">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#FAF6EC] dark:bg-[#2D2516]">
                    <MascotAvatar
                      mascot={config.mascot}
                      customAvatarDataUrl={config.customAvatarDataUrl}
                      mood="thinking"
                      size="xs"
                    />
                  </span>
                  <div className="flex items-center gap-2 rounded-2xl rounded-tl-md bg-[#F7F5F0] px-3.5 py-2.5 text-[12.5px] font-medium text-[#64748B] dark:bg-[#26221E] dark:text-[#B5AEA4]">
                    <span>{buddyName} đang suy nghĩ</span>
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      <span className="kf-mascot-dot h-1.5 w-1.5 rounded-full bg-[#94A3B8] dark:bg-[#8E867B]" />
                      <span
                        className="kf-mascot-dot h-1.5 w-1.5 rounded-full bg-[#D97706] dark:bg-[#FACC15]"
                        style={{ animationDelay: '160ms' }}
                      />
                      <span
                        className="kf-mascot-dot h-1.5 w-1.5 rounded-full bg-[#94A3B8] dark:bg-[#8E867B]"
                        style={{ animationDelay: '320ms' }}
                      />
                    </span>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Error Banner */}
          {lastError && (
            <div
              role="alert"
              className="flex items-start justify-between gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-[12px] text-[#991B1B] dark:border-red-800/70 dark:bg-red-950/60 dark:text-red-200"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626] dark:text-red-400" />
                <p className="leading-snug">{lastError}</p>
              </div>
              <button
                type="button"
                onClick={clearError}
                aria-label="Đóng thông báo lỗi"
                className="shrink-0 rounded-full p-1 text-[#991B1B] transition-colors hover:bg-[#FEE2E2] dark:text-red-300 dark:hover:bg-red-900/50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Unified Modern Pill Composer */}
        <form
          onSubmit={handleFormSubmit}
          className="shrink-0 border-t border-[#F3EFE6] bg-white px-3.5 pb-3 pt-2.5 dark:border-[#332E29] dark:bg-[#1C1917]"
        >
          <label htmlFor={textareaId} className="sr-only">
            Nhập câu hỏi tiếng Việt hoặc tiếng Nhật cho trợ lý AI
          </label>

          <div className="relative flex items-end gap-1.5 rounded-2xl border border-[#DFD8CA] bg-[#FAF8F4] px-2.5 py-2 transition-[border-color,background-color,box-shadow] focus-within:border-[#94A3B8] focus-within:bg-white focus-within:shadow-[0_2px_12px_rgba(15,23,42,0.06)] dark:border-[#3D362F] dark:bg-[#26221E] dark:focus-within:border-[#78716C] dark:focus-within:bg-[#1C1917] dark:focus-within:shadow-[0_2px_14px_rgba(0,0,0,0.4)]">
            {messages.length > 0 && (
              <div ref={quickMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  disabled={isSending}
                  onClick={() => {
                    setSwitcherOpen(false);
                    setQuickMenuOpen((prev) => !prev);
                  }}
                  aria-expanded={quickMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Gợi ý câu hỏi nhanh"
                  title="Gợi ý câu hỏi nhanh"
                  className={`flex h-8 w-8 items-center justify-center rounded-xl transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    quickMenuOpen
                      ? 'bg-[#FEF3C7] text-[#92400E] dark:bg-[#2D2516] dark:text-[#FACC15]'
                      : 'text-[#64748B] hover:bg-[#EFEAE0] hover:text-[#0F172A] dark:text-[#B5AEA4] dark:hover:bg-[#332E29] dark:hover:text-[#F3EFE6]'
                  }`}
                >
                  <Sparkles className="h-4 w-4" />
                </button>

                {quickMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Gợi ý câu hỏi nhanh"
                    className="kf-fade-rise absolute bottom-[calc(100%+10px)] left-0 z-30 w-[min(264px,calc(100vw-4rem))] rounded-2xl border border-[#E6E0D4] bg-white p-1.5 shadow-[0_16px_40px_-8px_rgba(15,23,42,0.16),0_2px_8px_-2px_rgba(15,23,42,0.06)] dark:border-[#36302A] dark:bg-[#231F1B] dark:shadow-[0_18px_44px_-8px_rgba(0,0,0,0.72),0_2px_10px_-2px_rgba(0,0,0,0.45)]"
                  >
                    <p className="px-2.5 pb-1 pt-1 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#94A3B8] dark:text-[#8E867B]">
                      Gợi ý nhanh
                    </p>
                    <div className="space-y-0.5">
                      {quickPrompts.map((chip) => (
                        <button
                          key={chip.label}
                          type="button"
                          role="menuitem"
                          disabled={isSending}
                          onClick={() => handleQuickPrompt(chip)}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-medium text-[#1E293B] transition-colors hover:bg-[#FAF8F4] hover:text-[#0F172A] disabled:opacity-50 dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24] dark:hover:text-white"
                        >
                          <QuickPromptIcon
                            name={chip.icon}
                            className="h-3.5 w-3.5 shrink-0"
                          />
                          <span className="leading-snug">{chip.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <textarea
              ref={textareaRef}
              id={textareaId}
              rows={1}
              maxLength={1500}
              value={draft}
              disabled={isSending}
              placeholder={
                effectiveContext?.questionNumber
                  ? `Hỏi về Câu ${effectiveContext.questionNumber}...`
                  : 'Hỏi từ vựng, ngữ pháp, Kanji...'
              }
              onChange={(e) => handleTextareaChange(e.target.value)}
              {...imeProps}
              onKeyDown={guardEnter(submitDraft)}
              className="kf-scrollbar-hidden block max-h-[112px] min-h-[32px] min-w-0 flex-1 resize-none overflow-y-hidden border-0 bg-transparent px-1 py-[5px] text-[13.5px] leading-[22px] text-[#0F172A] placeholder:truncate placeholder:text-[#94A3B8] outline-none focus:outline-none focus-visible:outline-none focus:ring-0 disabled:opacity-60 dark:text-[#F3EFE6] dark:placeholder:text-[#8E867B]"
            />

            <button
              type="submit"
              disabled={isSending || !draft.trim()}
              aria-label="Gửi câu hỏi"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#1E293B] text-white transition-colors hover:bg-[#0F172A] disabled:cursor-not-allowed disabled:bg-[#E7E2D7] disabled:text-[#94A3B8] dark:bg-[#FACC15] dark:text-[#141210] dark:hover:bg-[#FDE047] dark:disabled:bg-[#332E29] dark:disabled:text-[#6E675E]"
            >
              <ArrowUp className="h-4 w-4" strokeWidth={2.25} />
            </button>
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2 px-1 text-[11px] text-[#94A3B8] dark:text-[#8E867B]">
            <span>Enter gửi · Shift+Enter xuống dòng</span>
            {quota && (
              <span className="font-medium tabular-nums text-[#64748B] dark:text-[#B5AEA4]">
                Còn {quota.remaining}/{quota.limit} lượt
              </span>
            )}
          </div>
        </form>
      </section>
    </>
  );
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  originOffsetX: number;
  originOffsetY: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  moved: boolean;
}

const DRAG_THRESHOLD_PX = 6;
const VIEWPORT_PADDING_PX = 8;

export function FloatingMascotChat() {
  const pathname = usePathname();
  const { isAuthenticated } = useAuth();
  const {
    config,
    updateConfig,
    isOpen,
    strictExamActive,
    toggleChat,
    closeChat,
    effectiveContext,
    isSending,
  } = useAssistant();

  const [hovered, setHovered] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [hideToastVisible, setHideToastVisible] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const triggerButtonRef = useRef<HTMLButtonElement | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const suppressNextClickRef = useRef(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hiddenRoute = isAssistantHiddenRoute(pathname);
  const allowedByVisibility =
    config.visibility === 'all' || isStudyRoute(pathname);
  const showFloatingMascot =
    isAuthenticated &&
    !hiddenRoute &&
    !strictExamActive &&
    config.enabled &&
    allowedByVisibility;
  const showChatPanel =
    isAuthenticated && !hiddenRoute && !strictExamActive && isOpen;

  // Reset drag offset cleanly when corner position or size changes, or viewport resizes
  useEffect(() => {
    setDragOffset({ x: 0, y: 0 });
  }, [config.position, config.size]);

  useEffect(() => {
    const onResize = () => {
      setDragOffset({ x: 0, y: 0 });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Dismiss hide toast cleanly if user re-enables mascot
  useEffect(() => {
    if (config.enabled && hideToastVisible) {
      setHideToastVisible(false);
    }
  }, [config.enabled, hideToastVisible]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const announce = useCallback((msg: string) => {
    setLiveAnnouncement(msg);
    window.setTimeout(() => {
      setLiveAnnouncement('');
    }, 1200);
  }, []);

  const handleQuickHide = useCallback(() => {
    closeChat();
    updateConfig({ enabled: false }, { syncServer: true });
    setHideToastVisible(true);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setHideToastVisible(false);
    }, 6500);
  }, [closeChat, updateConfig]);

  const handleUndoHide = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setHideToastVisible(false);
    updateConfig({ enabled: true }, { syncServer: true });
  }, [updateConfig]);

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-mascot-action]')) return;

      const wrapEl = wrapperRef.current;
      if (!wrapEl) return;

      const rect = wrapEl.getBoundingClientRect();
      // Compute anchor rect without current offset so clamping stays exact
      const baseLeft = rect.left - dragOffset.x;
      const baseTop = rect.top - dragOffset.y;
      const maxViewportRight = window.innerWidth - VIEWPORT_PADDING_PX;
      const maxViewportBottom = window.innerHeight - VIEWPORT_PADDING_PX;

      const minX = VIEWPORT_PADDING_PX - baseLeft;
      const maxX = Math.max(minX, maxViewportRight - (baseLeft + rect.width));
      const minY = VIEWPORT_PADDING_PX - baseTop;
      const maxY = Math.max(minY, maxViewportBottom - (baseTop + rect.height));

      dragStateRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originOffsetX: dragOffset.x,
        originOffsetY: dragOffset.y,
        minX,
        maxX,
        minY,
        maxY,
        moved: false,
      };
      suppressNextClickRef.current = false;
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [dragOffset.x, dragOffset.y],
  );

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      const state = dragStateRef.current;
      if (!state || state.pointerId !== e.pointerId) return;
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;

      const dx = e.clientX - state.startX;
      const dy = e.clientY - state.startY;
      if (!state.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
        return;
      }

      if (!state.moved) {
        state.moved = true;
        suppressNextClickRef.current = true;
        setDragging(true);
      }

      const nextX = Math.max(
        state.minX,
        Math.min(state.maxX, state.originOffsetX + dx),
      );
      const nextY = Math.max(
        state.minY,
        Math.min(state.maxY, state.originOffsetY + dy),
      );
      setDragOffset({ x: Math.round(nextX), y: Math.round(nextY) });
    },
    [],
  );

  const finishDrag = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      const state = dragStateRef.current;
      if (!state || state.pointerId !== e.pointerId) return;
      const wasDragged = state.moved;
      dragStateRef.current = null;
      setDragging(false);

      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore already released pointer capture.
        }
      }

      if (wasDragged) {
        announce('Đã di chuyển trợ lý tới vị trí mới');
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 50);
      }
    },
    [announce],
  );

  const handleTriggerClick = useCallback(() => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    toggleChat();
  }, [toggleChat]);

  // Keyboard repositioning support (Alt + Arrow keys) for full keyboard accessibility
  const handleTriggerKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (!e.altKey) return;
      const step = 24;
      const wrapEl = wrapperRef.current;
      if (!wrapEl) return;

      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      else if (e.key === 'ArrowRight') dx = step;
      else if (e.key === 'ArrowUp') dy = -step;
      else if (e.key === 'ArrowDown') dy = step;
      else return;

      e.preventDefault();
      const rect = wrapEl.getBoundingClientRect();
      const baseLeft = rect.left - dragOffset.x;
      const baseTop = rect.top - dragOffset.y;
      const minX = VIEWPORT_PADDING_PX - baseLeft;
      const maxX = Math.max(
        minX,
        window.innerWidth - VIEWPORT_PADDING_PX - (baseLeft + rect.width),
      );
      const minY = VIEWPORT_PADDING_PX - baseTop;
      const maxY = Math.max(
        minY,
        window.innerHeight - VIEWPORT_PADDING_PX - (baseTop + rect.height),
      );

      setDragOffset((prev) => ({
        x: Math.round(Math.max(minX, Math.min(maxX, prev.x + dx))),
        y: Math.round(Math.max(minY, Math.min(maxY, prev.y + dy))),
      }));
      announce('Đã dịch chuyển vị trí trợ lý');
    },
    [dragOffset.x, dragOffset.y, announce],
  );

  const buddyName = getMascotDisplayName(config);
  const mascotMood: MascotMood = isSending
    ? 'thinking'
    : isOpen
      ? 'open'
      : hovered
        ? 'hover'
        : 'idle';

  const speechBubbleText = useMemo(() => {
    if (
      effectiveContext?.pageType === 'exam_taking' &&
      effectiveContext.questionNumber
    ) {
      return `Hỏi câu ${effectiveContext.questionNumber} ngay!`;
    }
    if (
      effectiveContext?.pageType === 'exam_review' &&
      effectiveContext.questionNumber
    ) {
      return `Xem giải thích câu ${effectiveContext.questionNumber}!`;
    }
    if (effectiveContext?.pageType === 'exam_review') {
      return 'Phân tích bài thi nhé!';
    }
    if (effectiveContext?.pageType === 'reading') {
      return 'Giải thích bài đọc?';
    }
    if (effectiveContext?.pageType === 'lesson') {
      return 'Hỏi bài học này nhé!';
    }
    return `Hỏi ${buddyName} nhé!`;
  }, [effectiveContext, buddyName]);

  const cornerAnchorClass =
    config.position === 'left'
      ? 'left-4 bottom-4 sm:left-5 sm:bottom-5'
      : 'right-4 bottom-4 sm:right-5 sm:bottom-5';

  // Determine bubble side cleanly based on anchored side
  const isLeftAnchored = config.position === 'left';

  if (!isAuthenticated || hiddenRoute || strictExamActive) {
    return null;
  }

  return (
    <>
      {/* Screen reader announcements for drag/reposition */}
      <div className="sr-only" aria-live="polite">
        {liveAnnouncement}
      </div>

      {/* Floating Standalone Mascot Trigger */}
      {showFloatingMascot && (
        <div
          ref={wrapperRef}
          data-assistant-trigger="true"
          style={{
            transform:
              dragOffset.x !== 0 || dragOffset.y !== 0
                ? `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`
                : undefined,
          }}
          className={`group fixed z-40 select-none ${cornerAnchorClass}`}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
        >
          {/* Hover Speech Bubble Pill */}
          {!isOpen && !dragging && (
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap rounded-xl border border-[#E6E0D4] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#0F172A] shadow-[0_10px_28px_-6px_rgba(15,23,42,0.16),0_2px_6px_-1px_rgba(15,23,42,0.06)] transition-[opacity,transform] duration-150 dark:border-[#36302A] dark:bg-[#231F1B] dark:text-[#F3EFE6] dark:shadow-[0_12px_30px_-6px_rgba(0,0,0,0.68),0_2px_8px_-1px_rgba(0,0,0,0.45)] ${
                isLeftAnchored
                  ? 'left-[calc(100%+10px)]'
                  : 'right-[calc(100%+10px)]'
              } ${
                hovered
                  ? 'translate-x-0 opacity-100'
                  : isLeftAnchored
                    ? '-translate-x-1 opacity-0 group-focus-within:translate-x-0 group-focus-within:opacity-100'
                    : 'translate-x-1 opacity-0 group-focus-within:translate-x-0 group-focus-within:opacity-100'
              }`}
            >
              {speechBubbleText}
              <span
                className={`absolute top-1/2 h-2 w-2 -translate-y-1/2 rotate-45 border-[#E6E0D4] bg-white dark:border-[#36302A] dark:bg-[#231F1B] ${
                  isLeftAnchored
                    ? '-left-[4.5px] border-b border-l'
                    : '-right-[4.5px] border-r border-t'
                }`}
              />
            </div>
          )}

          {/* Subtle Hover Micro-Button (Quick Hide) */}
          {!dragging && (
            <button
              type="button"
              data-mascot-action="hide"
              onClick={handleQuickHide}
              aria-label="Ẩn nhanh trợ lý nổi"
              title="Ẩn nhanh trợ lý"
              className={`absolute -top-1 z-10 flex h-5 w-5 items-center justify-center rounded-full border border-[#E6E0D4] bg-white text-[#64748B] opacity-0 shadow-[0_4px_12px_rgba(15,23,42,0.14)] transition-[opacity,background-color,color] duration-150 hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#DC2626] focus-visible:opacity-100 group-hover:opacity-100 dark:border-[#36302A] dark:bg-[#231F1B] dark:text-[#B5AEA4] dark:shadow-[0_4px_12px_rgba(0,0,0,0.5)] dark:hover:border-red-700/70 dark:hover:bg-red-950/70 dark:hover:text-red-300 ${
                isLeftAnchored ? '-left-1' : '-right-1'
              }`}
            >
              <X className="h-3 w-3" />
            </button>
          )}

          {/* Expressive Standalone Character Button (Draggable + Clickable) */}
          <button
            ref={triggerButtonRef}
            type="button"
            data-dragging={dragging ? 'true' : 'false'}
            aria-expanded={isOpen}
            aria-label={
              isOpen
                ? `Đóng khung trò chuyện với ${buddyName}`
                : `Mở trợ lý học tập ${buddyName}. Có thể kéo thả hoặc dùng Alt + phím mũi tên để di chuyển.`
            }
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            onLostPointerCapture={finishDrag}
            onClick={handleTriggerClick}
            onKeyDown={handleTriggerKeyDown}
            className="kf-mascot-drag-handle relative flex flex-col items-center justify-center rounded-2xl p-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1E293B] dark:focus-visible:outline-[#FACC15]"
          >
            <MascotAvatar
              mascot={config.mascot}
              customAvatarDataUrl={config.customAvatarDataUrl}
              mood={mascotMood}
              size={config.size}
              className="drop-shadow-[0_6px_10px_rgba(15,23,42,0.16)] dark:drop-shadow-[0_8px_16px_rgba(0,0,0,0.65)]"
            />

            {/* Subtle contextual exam question pill tucked beneath feet */}
            {!isOpen &&
              effectiveContext?.questionNumber &&
              effectiveContext.questionNumber > 0 && (
                <span className="pointer-events-none -mt-1.5 inline-flex items-center gap-1 rounded-full border border-[#E6E0D4] bg-white px-2 py-0.5 text-[10px] font-bold leading-none text-[#0F172A] shadow-[0_4px_12px_rgba(15,23,42,0.14)] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#F3EFE6] dark:shadow-[0_4px_14px_rgba(0,0,0,0.6)]">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[#F59E0B] dark:bg-[#FACC15]"
                    aria-hidden="true"
                  />
                  Câu {effectiveContext.questionNumber}
                </span>
              )}
          </button>
        </div>
      )}

      {/* Lazily Mounted Chat Panel (0 hidden DOM when closed) */}
      {showChatPanel && (
        <AssistantChatPanel
          panelSide={config.position}
          triggerButtonRef={triggerButtonRef}
        />
      )}

      {/* Quick-Hide Dismissible Undo Toast */}
      {hideToastVisible && (
        <div
          role="status"
          aria-live="polite"
          className={`kf-fade-rise fixed bottom-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-2.5 rounded-2xl border border-[#E6E0D4] bg-white px-4 py-2.5 text-[12px] text-[#334155] shadow-[0_14px_34px_-8px_rgba(15,23,42,0.18),0_2px_8px_-2px_rgba(15,23,42,0.06)] dark:border-[#36302A] dark:bg-[#231F1B] dark:text-[#E2DCD3] dark:shadow-[0_16px_38px_-8px_rgba(0,0,0,0.72),0_2px_8px_-2px_rgba(0,0,0,0.45)] ${
            isLeftAnchored ? 'left-4 sm:left-5' : 'right-4 sm:right-5'
          }`}
        >
          <span className="font-medium leading-snug">
            Đã ẩn trợ lý — bật lại trong menu Tài khoản góc trên phải
          </span>
          <button
            type="button"
            onClick={handleUndoHide}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#1E293B] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-[#0F172A] dark:bg-[#FACC15] dark:text-[#141210] dark:hover:bg-[#FDE047]"
          >
            <RotateCcw className="h-3 w-3" />
            Hiện lại
          </button>
          <button
            type="button"
            onClick={() => setHideToastVisible(false)}
            aria-label="Đóng thông báo"
            className="shrink-0 rounded-full p-1 text-[#94A3B8] transition-colors hover:bg-[#F5F2EB] hover:text-[#334155] dark:text-[#8E867B] dark:hover:bg-[#2F2A24] dark:hover:text-[#F3EFE6]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
