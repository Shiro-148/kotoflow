'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ApiError, aiApi, generateUuid } from '@/lib/api';
import {
  clearLegacyAssistantConfig,
  clearStoredAssistantConfig,
  DEFAULT_ASSISTANT_CONFIG,
  formatAssistantContextLabel,
  normalizeAssistantConfig,
  normalizeJlptLevel,
  readStoredAssistantConfig,
  writeStoredAssistantConfig,
} from '@/lib/assistant';
import type {
  AssistantChatHistoryItem,
  AssistantChatRequest,
  AssistantConfig,
  AssistantContextPayload,
  AssistantPageType,
} from '@/lib/types';
import { useAuth } from '@/components/auth-provider';

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  suggestions?: string[];
  spoilerProtected?: boolean;
  aiMode?: 'live' | 'demo';
  provider?: string;
  contextLabel?: string;
}

export interface AssistantQuota {
  used: number;
  limit: number;
  remaining: number;
}

export interface UpdateAssistantConfigOptions {
  syncServer?: boolean;
}

export interface SendAssistantMessageOptions {
  contextOverride?: AssistantContextPayload;
  spoilerSafeOverride?: boolean;
}

export interface AssistantConfigContextValue {
  config: AssistantConfig;
  updateConfig: (
    patch: Partial<AssistantConfig>,
    options?: UpdateAssistantConfigOptions,
  ) => void;
}

export interface AssistantRuntimeContextValue {
  isOpen: boolean;
  strictExamActive: boolean;
  openChat: () => void;
  closeChat: () => void;
  toggleChat: () => void;
  pageContext: AssistantContextPayload | null;
  effectiveContext: AssistantContextPayload | null;
  detachedContext: boolean;
  detachContext: () => void;
  reattachContext: () => void;
  spoilerSafe: boolean;
  setSpoilerSafe: (next: boolean) => void;
  messages: AssistantMessage[];
  clearMessages: () => void;
  isSending: boolean;
  aiMode: 'live' | 'demo' | null;
  quota: AssistantQuota | null;
  lastError: string | null;
  clearError: () => void;
  sendMessage: (
    text: string,
    options?: SendAssistantMessageOptions,
  ) => Promise<void>;
  openWithPrompt: (
    prompt?: string,
    contextOverride?: AssistantContextPayload,
  ) => void;
}

export type AssistantContextValue = AssistantConfigContextValue &
  AssistantRuntimeContextValue;

type RegisterPageContextFn = (
  sourceId: string,
  ctx: AssistantContextPayload | null,
) => void;

type SetStrictExamSuppressionFn = (
  sourceId: string,
  suppressed: boolean,
) => void;

const AssistantConfigContext = createContext<AssistantConfigContextValue | null>(
  null,
);
const AssistantRuntimeContext =
  createContext<AssistantRuntimeContextValue | null>(null);
const AssistantPageContextSetterContext =
  createContext<RegisterPageContextFn | null>(null);
const AssistantSuppressionSetterContext =
  createContext<SetStrictExamSuppressionFn | null>(null);

const MAX_STORED_MESSAGES = 40;
const MAX_HISTORY_MESSAGES = 10;
const MAX_MESSAGE_CHARS = 1500;
const SYNC_DEBOUNCE_MS = 320;
const EMPTY_MESSAGES: AssistantMessage[] = [];

interface ScopedMessagesState {
  userId: string | null;
  items: AssistantMessage[];
}

function getMessagesStorageKey(userId: string): string {
  return `kotoflow.assistant.messages.v1:${userId}`;
}

function loadSessionMessages(userId: string): AssistantMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(getMessagesStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is AssistantMessage =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          (item.role === 'user' || item.role === 'assistant') &&
          typeof item.content === 'string',
      )
      .slice(-MAX_STORED_MESSAGES);
  } catch {
    return [];
  }
}

function saveSessionMessages(userId: string, messages: AssistantMessage[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      getMessagesStorageKey(userId),
      JSON.stringify(messages.slice(-MAX_STORED_MESSAGES)),
    );
  } catch {
    // Ignore sessionStorage quota or privacy mode errors.
  }
}

function removeSessionMessages(userId: string): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.sessionStorage.removeItem(getMessagesStorageKey(userId));
  } catch {
    // Ignore sessionStorage errors in private browsing mode.
  }
}

function hashText(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function summarizeTextSignature(value: string | undefined): string {
  if (!value) return '';
  return `${value.length}:${value.slice(0, 80)}:${value.slice(-80)}:${hashText(value)}`;
}

function summarizeOptionsSignature(
  options: AssistantContextPayload['options'],
): string {
  if (!Array.isArray(options) || options.length === 0) return '0';
  const joined = options.map((opt) => `${opt.key}=${opt.text}`).join('\u001f');
  return `${options.length}:${hashText(joined)}:${joined.slice(0, 120)}`;
}

function getContextSignature(ctx: AssistantContextPayload | null): string {
  if (!ctx) return 'null';
  return [
    ctx.pageType,
    ctx.level ?? '',
    ctx.title ?? '',
    ctx.sectionName ?? '',
    ctx.questionNumber ?? '',
    summarizeTextSignature(ctx.questionPrompt),
    summarizeTextSignature(ctx.passage),
    summarizeOptionsSignature(ctx.options),
    ctx.userAnswer ?? '',
    ctx.correctAnswer ?? '',
    ctx.spoilerSafe === undefined ? '' : String(ctx.spoilerSafe),
  ].join('|');
}

function sanitizeContextForRequest(
  ctx: AssistantContextPayload,
): AssistantContextPayload {
  const safeLevel = normalizeJlptLevel(ctx.level);
  const safeOptions = Array.isArray(ctx.options)
    ? ctx.options
        .map((opt) => ({
          key: String(opt.key ?? '').trim().slice(0, 16),
          text: String(opt.text ?? '').trim().slice(0, 580),
        }))
        .filter((opt) => opt.key.length > 0 && opt.text.length > 0)
        .slice(0, 8)
    : undefined;

  const safeQuestionNumber =
    typeof ctx.questionNumber === 'number' &&
    Number.isInteger(ctx.questionNumber) &&
    ctx.questionNumber >= 1 &&
    ctx.questionNumber <= 500
      ? ctx.questionNumber
      : undefined;

  return {
    pageType: ctx.pageType,
    ...(ctx.title?.trim() ? { title: ctx.title.trim().slice(0, 240) } : {}),
    ...(safeLevel ? { level: safeLevel } : {}),
    ...(ctx.sectionName?.trim()
      ? { sectionName: ctx.sectionName.trim().slice(0, 180) }
      : {}),
    ...(safeQuestionNumber !== undefined
      ? { questionNumber: safeQuestionNumber }
      : {}),
    ...(ctx.questionPrompt?.trim()
      ? { questionPrompt: ctx.questionPrompt.trim().slice(0, 1900) }
      : {}),
    ...(ctx.passage?.trim()
      ? { passage: ctx.passage.trim().slice(0, 5500) }
      : {}),
    ...(safeOptions && safeOptions.length > 0 ? { options: safeOptions } : {}),
    ...(ctx.userAnswer !== undefined
      ? {
          userAnswer:
            ctx.userAnswer === null
              ? null
              : String(ctx.userAnswer).trim().slice(0, 120) || null,
        }
      : {}),
    ...(ctx.correctAnswer !== undefined
      ? {
          correctAnswer:
            ctx.correctAnswer === null
              ? null
              : String(ctx.correctAnswer).trim().slice(0, 120) || null,
        }
      : {}),
    ...(typeof ctx.spoilerSafe === 'boolean'
      ? { spoilerSafe: ctx.spoilerSafe }
      : {}),
  };
}

export function AssistantProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, updateSettings } = useAuth();

  // Config state (SSR-safe default -> hydrated from localStorage -> synced with user.assistantConfig)
  const [config, setConfig] = useState<AssistantConfig>(DEFAULT_ASSISTANT_CONFIG);
  const configRef = useRef<AssistantConfig>(DEFAULT_ASSISTANT_CONFIG);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastServerConfigKeyRef = useRef<string | null>(null);
  const lastSyncedUserIdRef = useRef<string | null>(null);

  // Panel & chat state (messages are tagged with their owning userId to prevent cross-account race writes)
  const [isOpen, setIsOpen] = useState(false);
  const [messagesState, setMessagesState] = useState<ScopedMessagesState>({
    userId: null,
    items: EMPTY_MESSAGES,
  });
  const messages =
    isAuthenticated && user?.id && messagesState.userId === user.id
      ? messagesState.items
      : EMPTY_MESSAGES;
  const messagesRef = useRef<AssistantMessage[]>([]);
  const hydratedMessagesUserIdRef = useRef<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const sendingRef = useRef(false);
  const sendRequestIdRef = useRef(0);
  const sendAbortControllerRef = useRef<AbortController | null>(null);
  const prevAuthUserIdRef = useRef<string | null>(null);
  const [aiMode, setAiMode] = useState<'live' | 'demo' | null>(null);
  const [quota, setQuota] = useState<AssistantQuota | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  // Page context state (registered by active route + optional pinned override from openWithPrompt)
  const activeSourceIdRef = useRef<string | null>(null);
  const suppressionSourcesRef = useRef<Set<string>>(new Set());
  const [strictExamActive, setStrictExamActive] = useState(false);
  const strictExamActiveRef = useRef(false);
  strictExamActiveRef.current = strictExamActive;
  const [registeredContext, setRegisteredContext] =
    useState<AssistantContextPayload | null>(null);
  const [overrideContext, setOverrideContext] =
    useState<AssistantContextPayload | null>(null);
  const [detachedContext, setDetachedContext] = useState(false);
  const [spoilerSafe, setSpoilerSafe] = useState(false);
  const prevPageTypeRef = useRef<AssistantPageType | null>(null);
  const prevRegisteredSigRef = useRef<string>('null');

  // Keep refs mirrored for stable callbacks
  const userRef = useRef(user);
  userRef.current = user;
  const isAuthenticatedRef = useRef(isAuthenticated);
  isAuthenticatedRef.current = isAuthenticated;
  const updateSettingsRef = useRef(updateSettings);
  updateSettingsRef.current = updateSettings;

  // 1. Clean up legacy unscoped localStorage key so prior accounts cannot leak config
  useEffect(() => {
    clearLegacyAssistantConfig();
  }, []);

  // 2. Sync user-scoped config on login, account switch, logout, or server update
  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      lastSyncedUserIdRef.current = null;
      lastServerConfigKeyRef.current = null;
      const defaults = { ...DEFAULT_ASSISTANT_CONFIG };
      configRef.current = defaults;
      setConfig(defaults);
      return;
    }

    const serverRaw = user.assistantConfig ?? null;
    const serverKey = serverRaw ? JSON.stringify(serverRaw) : 'null';
    const userChanged = lastSyncedUserIdRef.current !== user.id;
    const serverChanged = lastServerConfigKeyRef.current !== serverKey;

    if (userChanged && syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }

    if (userChanged || serverChanged) {
      lastSyncedUserIdRef.current = user.id;
      lastServerConfigKeyRef.current = serverKey;
      if (serverRaw) {
        const normalized = normalizeAssistantConfig(serverRaw);
        configRef.current = normalized;
        setConfig(normalized);
        writeStoredAssistantConfig(normalized, user.id);
      } else if (userChanged) {
        const scopedLocal = readStoredAssistantConfig(user.id);
        const nextConfig = scopedLocal ?? { ...DEFAULT_ASSISTANT_CONFIG };
        configRef.current = nextConfig;
        setConfig(nextConfig);
      } else {
        const defaults = { ...DEFAULT_ASSISTANT_CONFIG };
        configRef.current = defaults;
        setConfig(defaults);
      }
    }
  }, [isAuthenticated, user?.id, user?.assistantConfig]);

  // 3. Cleanup pending debounce timer and in-flight chat request on unmount
  useEffect(() => {
    return () => {
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
      }
      if (sendAbortControllerRef.current) {
        sendAbortControllerRef.current.abort();
        sendAbortControllerRef.current = null;
      }
    };
  }, []);

  const cancelInFlightSend = useCallback(() => {
    sendRequestIdRef.current += 1;
    if (sendAbortControllerRef.current) {
      sendAbortControllerRef.current.abort();
      sendAbortControllerRef.current = null;
    }
    sendingRef.current = false;
    setIsSending(false);
  }, []);

  // 4. Hydrate/clear sessionStorage & localStorage when user identity changes or logs out
  useEffect(() => {
    const prevUserId = prevAuthUserIdRef.current;
    const currentUserId = isAuthenticated && user?.id ? user.id : null;

    if (prevUserId !== currentUserId) {
      cancelInFlightSend();
      if (prevUserId && prevUserId !== currentUserId) {
        removeSessionMessages(prevUserId);
        clearStoredAssistantConfig(prevUserId);
        clearLegacyAssistantConfig();
      }
      prevAuthUserIdRef.current = currentUserId;
    }

    if (!currentUserId) {
      hydratedMessagesUserIdRef.current = null;
      messagesRef.current = [];
      setMessagesState({ userId: null, items: EMPTY_MESSAGES });
      setIsOpen(false);
      setLastError(null);
      setQuota(null);
      return;
    }

    const restored = loadSessionMessages(currentUserId);
    hydratedMessagesUserIdRef.current = currentUserId;
    messagesRef.current = restored;
    setMessagesState({ userId: currentUserId, items: restored });
  }, [isAuthenticated, user?.id, cancelInFlightSend]);

  // 5. Persist messages to sessionStorage ONLY after state matches the active hydrated user
  useEffect(() => {
    if (
      !isAuthenticated ||
      !user?.id ||
      hydratedMessagesUserIdRef.current !== user.id ||
      messagesState.userId !== user.id
    ) {
      return;
    }
    messagesRef.current = messagesState.items;
    saveSessionMessages(user.id, messagesState.items);
  }, [messagesState, isAuthenticated, user?.id]);

  // 6. Active combined pageContext & effectiveContext
  const pageContext = overrideContext ?? registeredContext;

  const effectiveContext = useMemo<AssistantContextPayload | null>(() => {
    if (detachedContext || !pageContext) return null;
    return {
      ...pageContext,
      spoilerSafe:
        pageContext.pageType === 'exam_taking'
          ? spoilerSafe
          : (pageContext.spoilerSafe ?? false),
    };
  }, [detachedContext, pageContext, spoilerSafe]);

  const effectiveContextRef = useRef<AssistantContextPayload | null>(null);
  effectiveContextRef.current = effectiveContext;
  const spoilerSafeRef = useRef<boolean>(spoilerSafe);
  spoilerSafeRef.current = spoilerSafe;

  // 7. Auto re-attach & default spoilerSafe when active page/question changes
  useEffect(() => {
    const nextType = pageContext?.pageType ?? null;
    if (nextType !== prevPageTypeRef.current) {
      prevPageTypeRef.current = nextType;
      setSpoilerSafe(nextType === 'exam_taking');
    }
  }, [pageContext?.pageType]);

  // Stable context registration dispatcher (never changes identity -> 0 re-renders on host pages!)
  const registerPageContext = useCallback<RegisterPageContextFn>(
    (sourceId, ctx) => {
      if (ctx === null) {
        if (activeSourceIdRef.current !== sourceId) return;
        activeSourceIdRef.current = null;
        prevRegisteredSigRef.current = 'null';
        setRegisteredContext(null);
        setOverrideContext(null);
        setDetachedContext(false);
        return;
      }

      const sig = getContextSignature(ctx);
      if (
        activeSourceIdRef.current === sourceId &&
        prevRegisteredSigRef.current === sig
      ) {
        return;
      }

      activeSourceIdRef.current = sourceId;
      prevRegisteredSigRef.current = sig;
      setRegisteredContext(ctx);
      setOverrideContext(null);
      setDetachedContext(false);
    },
    [],
  );

  // Stable strict-exam suppression dispatcher (auto-closes and hides AI buddy during Strict JLPT exams)
  const setStrictExamSuppression = useCallback<SetStrictExamSuppressionFn>(
    (sourceId, suppressed) => {
      if (suppressed) {
        suppressionSourcesRef.current.add(sourceId);
      } else {
        suppressionSourcesRef.current.delete(sourceId);
      }
      const nextActive = suppressionSourcesRef.current.size > 0;
      if (nextActive !== strictExamActiveRef.current) {
        strictExamActiveRef.current = nextActive;
        setStrictExamActive(nextActive);
        if (nextActive) {
          cancelInFlightSend();
          setIsOpen(false);
          setOverrideContext(null);
        }
      }
    },
    [cancelInFlightSend],
  );

  // Update assistant config locally & optionally debounce-sync to backend
  const updateConfig = useCallback(
    (
      patch: Partial<AssistantConfig>,
      options: UpdateAssistantConfigOptions = {},
    ) => {
      const activeUserId = userRef.current?.id ?? null;
      const next = normalizeAssistantConfig({
        ...configRef.current,
        ...patch,
      });
      configRef.current = next;
      setConfig(next);
      if (isAuthenticatedRef.current && activeUserId) {
        writeStoredAssistantConfig(next, activeUserId);
      }

      const shouldSync = options.syncServer ?? true;
      if (shouldSync && isAuthenticatedRef.current && activeUserId) {
        if (syncTimerRef.current) {
          clearTimeout(syncTimerRef.current);
        }
        syncTimerRef.current = setTimeout(() => {
          syncTimerRef.current = null;
          if (!isAuthenticatedRef.current || userRef.current?.id !== activeUserId) {
            return;
          }
          const snapshot = configRef.current;
          lastServerConfigKeyRef.current = JSON.stringify(snapshot);
          void updateSettingsRef.current({ assistantConfig: snapshot }).catch(
            () => {
              // Keep local UX responsive even if background settings sync fails transiently.
            },
          );
        }, SYNC_DEBOUNCE_MS);
      }
    },
    [],
  );

  const openChat = useCallback(() => {
    if (strictExamActiveRef.current) return;
    setIsOpen(true);
  }, []);
  const closeChat = useCallback(() => setIsOpen(false), []);
  const toggleChat = useCallback(() => {
    if (strictExamActiveRef.current) {
      setIsOpen(false);
      return;
    }
    setIsOpen((prev) => !prev);
  }, []);

  const detachContext = useCallback(() => setDetachedContext(true), []);
  const reattachContext = useCallback(() => setDetachedContext(false), []);

  const clearMessages = useCallback(() => {
    cancelInFlightSend();
    const activeUserId = userRef.current?.id ?? null;
    messagesRef.current = [];
    setMessagesState({ userId: activeUserId, items: EMPTY_MESSAGES });
    setLastError(null);
    if (isAuthenticatedRef.current && activeUserId) {
      saveSessionMessages(activeUserId, []);
    }
  }, [cancelInFlightSend]);

  const clearError = useCallback(() => setLastError(null), []);

  const sendMessage = useCallback(
    async (text: string, options?: SendAssistantMessageOptions) => {
      if (strictExamActiveRef.current) return;
      const trimmed = text.trim();
      if (!trimmed || sendingRef.current) return;

      const activeUserId = userRef.current?.id;
      if (!isAuthenticatedRef.current || !activeUserId) {
        setLastError('Vui lòng đăng nhập để trò chuyện cùng trợ lý AI.');
        return;
      }

      const safeMessage = trimmed.slice(0, MAX_MESSAGE_CHARS);
      const rawCtx = options?.contextOverride ?? effectiveContextRef.current;

      let resolvedContext: AssistantContextPayload | undefined;
      if (rawCtx) {
        const effectiveSpoiler =
          options?.spoilerSafeOverride !== undefined
            ? options.spoilerSafeOverride
            : options?.contextOverride?.spoilerSafe !== undefined
              ? options.contextOverride.spoilerSafe
              : rawCtx.pageType === 'exam_taking'
                ? spoilerSafeRef.current
                : Boolean(rawCtx.spoilerSafe);

        resolvedContext = sanitizeContextForRequest({
          ...rawCtx,
          spoilerSafe: effectiveSpoiler,
        });
      }

      const history: AssistantChatHistoryItem[] = messagesRef.current
        .slice(-MAX_HISTORY_MESSAGES)
        .map((m) => ({
          role: m.role,
          content: m.content.slice(0, MAX_MESSAGE_CHARS),
        }));

      const resolvedLevel =
        normalizeJlptLevel(resolvedContext?.level) ??
        normalizeJlptLevel(userRef.current?.targetLevel) ??
        normalizeJlptLevel(userRef.current?.currentLevel) ??
        'N5';

      const userMsg: AssistantMessage = {
        id: generateUuid(),
        role: 'user',
        content: safeMessage,
        createdAt: new Date().toISOString(),
        contextLabel: resolvedContext
          ? formatAssistantContextLabel(resolvedContext)
          : undefined,
      };

      const nextMessages = [...messagesRef.current, userMsg].slice(
        -MAX_STORED_MESSAGES,
      );
      messagesRef.current = nextMessages;
      setMessagesState({ userId: activeUserId, items: nextMessages });
      setLastError(null);
      const requestId = sendRequestIdRef.current + 1;
      sendRequestIdRef.current = requestId;
      const controller = new AbortController();
      sendAbortControllerRef.current = controller;
      sendingRef.current = true;
      setIsSending(true);

      const payload: AssistantChatRequest = {
        message: safeMessage,
        level: resolvedLevel,
        ...(history.length > 0 ? { history } : {}),
        ...(resolvedContext ? { context: resolvedContext } : {}),
      };

      try {
        const res = await aiApi.assistantChat(payload, { signal: controller.signal });
        if (
          controller.signal.aborted ||
          sendRequestIdRef.current !== requestId ||
          !isAuthenticatedRef.current ||
          userRef.current?.id !== activeUserId
        ) {
          return;
        }
        const assistantMsg: AssistantMessage = {
          id: generateUuid(),
          role: 'assistant',
          content:
            res.reply?.trim() ||
            'Mình đã nhận câu hỏi nhưng chưa có nội dung trả lời. Bạn thử hỏi lại cụ thể hơn nhé!',
          createdAt: new Date().toISOString(),
          suggestions: Array.isArray(res.suggestions)
            ? res.suggestions.filter(
                (s): s is string => typeof s === 'string' && s.trim().length > 0,
              )
            : [],
          spoilerProtected: Boolean(res.spoilerProtected),
          aiMode: res.aiMode,
          provider: res.provider,
        };

        const appended = [...messagesRef.current, assistantMsg].slice(
          -MAX_STORED_MESSAGES,
        );
        messagesRef.current = appended;
        setMessagesState({ userId: activeUserId, items: appended });

        if (res.aiMode) {
          setAiMode(res.aiMode);
        }
        if (res.quota) {
          setQuota(res.quota);
        }
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof Error && err.name === 'AbortError') ||
          sendRequestIdRef.current !== requestId ||
          !isAuthenticatedRef.current ||
          userRef.current?.id !== activeUserId
        ) {
          return;
        }
        let errMessage =
          'Không thể kết nối tới trợ lý AI lúc này. Bạn thử gửi lại sau giây lát nhé.';
        if (err instanceof ApiError) {
          if (err.status === 429) {
            errMessage =
              err.message ||
              'Bạn đã dùng hết lượt hỏi trợ lý AI hôm nay. Quay lại vào ngày mai nhé!';
          } else if (err.status === 401) {
            errMessage =
              'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.';
          } else if (err.message) {
            errMessage = err.message;
          }
        } else if (err instanceof Error && err.message) {
          errMessage = err.message;
        }
        setLastError(errMessage);
      } finally {
        if (sendAbortControllerRef.current === controller) {
          sendAbortControllerRef.current = null;
        }
        if (sendRequestIdRef.current === requestId) {
          sendingRef.current = false;
          setIsSending(false);
        }
      }
    },
    [],
  );

  const openWithPrompt = useCallback(
    (prompt?: string, contextOverride?: AssistantContextPayload) => {
      if (strictExamActiveRef.current) return;
      if (contextOverride) {
        setOverrideContext(contextOverride);
        setDetachedContext(false);
        if (typeof contextOverride.spoilerSafe === 'boolean') {
          setSpoilerSafe(contextOverride.spoilerSafe);
        } else {
          setSpoilerSafe(contextOverride.pageType === 'exam_taking');
        }
      }
      setIsOpen(true);
      if (prompt?.trim()) {
        void sendMessage(prompt, {
          contextOverride,
          spoilerSafeOverride: contextOverride?.spoilerSafe,
        });
      }
    },
    [sendMessage],
  );

  const configValue = useMemo<AssistantConfigContextValue>(
    () => ({ config, updateConfig }),
    [config, updateConfig],
  );

  const runtimeValue = useMemo<AssistantRuntimeContextValue>(
    () => ({
      isOpen,
      strictExamActive,
      openChat,
      closeChat,
      toggleChat,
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
      openWithPrompt,
    }),
    [
      isOpen,
      strictExamActive,
      openChat,
      closeChat,
      toggleChat,
      pageContext,
      effectiveContext,
      detachedContext,
      detachContext,
      reattachContext,
      spoilerSafe,
      messages,
      clearMessages,
      isSending,
      aiMode,
      quota,
      lastError,
      clearError,
      sendMessage,
      openWithPrompt,
    ],
  );

  return (
    <AssistantSuppressionSetterContext.Provider value={setStrictExamSuppression}>
      <AssistantPageContextSetterContext.Provider value={registerPageContext}>
        <AssistantConfigContext.Provider value={configValue}>
          <AssistantRuntimeContext.Provider value={runtimeValue}>
            {children}
          </AssistantRuntimeContext.Provider>
        </AssistantConfigContext.Provider>
      </AssistantPageContextSetterContext.Provider>
    </AssistantSuppressionSetterContext.Provider>
  );
}

export function useAssistantConfig(): AssistantConfigContextValue {
  const ctx = useContext(AssistantConfigContext);
  if (!ctx) {
    throw new Error('useAssistantConfig must be used inside AssistantProvider');
  }
  return ctx;
}

export function useAssistant(): AssistantContextValue {
  const configCtx = useContext(AssistantConfigContext);
  const runtimeCtx = useContext(AssistantRuntimeContext);
  if (!configCtx || !runtimeCtx) {
    throw new Error('useAssistant must be used inside AssistantProvider');
  }
  return useMemo(
    () => ({
      ...configCtx,
      ...runtimeCtx,
    }),
    [configCtx, runtimeCtx],
  );
}

export function useRegisterAssistantContext(
  ctx: AssistantContextPayload | null,
): void {
  const register = useContext(AssistantPageContextSetterContext);
  const sourceId = useId();
  const sig = getContextSignature(ctx);
  const latestCtxRef = useRef<AssistantContextPayload | null>(ctx);
  latestCtxRef.current = ctx;

  useEffect(() => {
    if (!register) return;
    register(sourceId, latestCtxRef.current);
  }, [register, sourceId, sig]);

  useEffect(() => {
    if (!register) return;
    return () => {
      register(sourceId, null);
    };
  }, [register, sourceId]);
}

export function useSuppressAssistant(suppressed: boolean): void {
  const setSuppression = useContext(AssistantSuppressionSetterContext);
  const sourceId = useId();

  useEffect(() => {
    if (!setSuppression) return;
    setSuppression(sourceId, suppressed);
  }, [setSuppression, sourceId, suppressed]);

  useEffect(() => {
    if (!setSuppression) return;
    return () => {
      setSuppression(sourceId, false);
    };
  }, [setSuppression, sourceId]);
}
