import type { QueryClient } from '@tanstack/react-query';
import {
  aiApi,
  curriculumApi,
  dictionaryApi,
  examsApi,
  readingApi,
  srsApi,
} from './api';

export interface PrefetchableRouter {
  prefetch: (href: string) => void;
}

export const MAIN_NAV_ROUTES = [
  '/dashboard',
  '/courses',
  '/srs',
  '/reading',
  '/exams',
  '/ai',
  '/dictionary',
] as const;

const PREFETCH_COOLDOWN_MS = 15_000;
const IDLE_FALLBACK_DELAY_MS = 1200;
const IDLE_STAGGER_MS = 250;

const TWO_MIN_MS = 2 * 60_000;
const FIVE_MIN_MS = 5 * 60_000;
const FIFTEEN_MIN_MS = 15 * 60_000;

const routePrefetchCooldown = new Map<string, number>();
const warmedRouteChunks = new Set<string>();
let idleWarmupCompleted = false;

function normalizeNavHref(href: string): string {
  const clean = href.split(/[?#]/)[0] || href;
  return clean.length > 1 && clean.endsWith('/') ? clean.slice(0, -1) : clean;
}

function safeRouterPrefetch(router: PrefetchableRouter, href: string): void {
  try {
    router.prefetch(href);
  } catch {
    // Ignore speculative prefetch errors
  }
}

/**
 * Speculatively prefetches both the Next.js route bundle and canonical TanStack Query
 * data for a main nav tab, deduplicated per route & auth state with a 15s cooldown.
 */
export function prefetchNavRoute(
  href: string,
  router: PrefetchableRouter,
  queryClient: QueryClient,
  isAuthenticated: boolean,
): void {
  const basePath = normalizeNavHref(href);
  const cooldownKey = `${basePath}:${isAuthenticated ? '1' : '0'}`;
  const now = Date.now();
  const lastRun = routePrefetchCooldown.get(cooldownKey) ?? 0;

  if (now - lastRun < PREFETCH_COOLDOWN_MS) {
    return;
  }
  routePrefetchCooldown.set(cooldownKey, now);

  safeRouterPrefetch(router, basePath);
  warmedRouteChunks.add(basePath);

  switch (basePath) {
    case '/dashboard':
      if (!isAuthenticated) return;
      void queryClient.prefetchQuery({
        queryKey: ['courses'],
        queryFn: () => curriculumApi.getCourses(),
        staleTime: FIVE_MIN_MS,
      });
      void queryClient.prefetchQuery({
        queryKey: ['srs', 'stats'],
        queryFn: () => srsApi.getStats(),
        staleTime: TWO_MIN_MS,
      });
      break;

    case '/courses':
      if (!isAuthenticated) return;
      void queryClient.prefetchQuery({
        queryKey: ['courses'],
        queryFn: () => curriculumApi.getCourses(),
        staleTime: FIVE_MIN_MS,
      });
      break;

    case '/srs':
      if (!isAuthenticated) return;
      void queryClient.prefetchQuery({
        queryKey: ['srs', 'stats'],
        queryFn: () => srsApi.getStats(),
        staleTime: TWO_MIN_MS,
      });
      break;

    case '/reading':
      void queryClient.prefetchQuery({
        queryKey: ['reading', 'articles'],
        queryFn: () => readingApi.getArticles(),
        staleTime: FIVE_MIN_MS,
      });
      if (isAuthenticated) {
        void queryClient.prefetchQuery({
          queryKey: ['reading', 'shadowing-stats'],
          queryFn: () => readingApi.getShadowingStats(),
          staleTime: TWO_MIN_MS,
        });
      }
      break;

    case '/exams':
      if (!isAuthenticated) return;
      void queryClient.prefetchQuery({
        queryKey: ['exams', 'list', 'ALL'],
        queryFn: () => examsApi.getExams({ level: 'ALL' }),
        staleTime: FIVE_MIN_MS,
      });
      void queryClient.prefetchQuery({
        queryKey: ['exams', 'my-attempts'],
        queryFn: () => examsApi.getMyAttempts(),
        staleTime: TWO_MIN_MS,
      });
      break;

    case '/ai':
      if (!isAuthenticated) return;
      void queryClient.prefetchQuery({
        queryKey: ['ai', 'quota'],
        queryFn: () => aiApi.getQuota(),
        staleTime: TWO_MIN_MS,
      });
      break;

    case '/dictionary':
      void queryClient.prefetchQuery({
        queryKey: ['dictionary', 'stats'],
        queryFn: () => dictionaryApi.getStats(),
        staleTime: FIFTEEN_MIN_MS,
      });
      void queryClient.prefetchQuery({
        queryKey: ['dictionary', 'search', '', 'ALL'],
        queryFn: () => dictionaryApi.search({ q: '', level: 'ALL', limit: 48 }),
        staleTime: FIFTEEN_MIN_MS,
      });
      break;

    default:
      break;
  }
}

/**
 * Runs ONCE per browser session during idle time to stagger route-chunk prefetches
 * (`router.prefetch`) for the remaining main nav tabs without firing API requests.
 */
export function scheduleIdleNavRouteWarmup(
  currentPathname: string | null,
  router: PrefetchableRouter,
): () => void {
  if (typeof window === 'undefined' || idleWarmupCompleted) {
    return () => {};
  }

  const navConnection = (
    navigator as Navigator & { connection?: { saveData?: boolean } }
  ).connection;
  if (navConnection?.saveData) {
    return () => {};
  }

  const current = currentPathname ? normalizeNavHref(currentPathname) : '';
  const targets = MAIN_NAV_ROUTES.filter(
    (href) =>
      href !== current &&
      !current.startsWith(`${href}/`) &&
      !warmedRouteChunks.has(href),
  );

  if (targets.length === 0) {
    idleWarmupCompleted = true;
    return () => {};
  }

  let cancelled = false;
  let idleHandle: number | null = null;
  let fallbackTimer: number | null = null;
  const staggerTimers: number[] = [];

  const startStagger = () => {
    if (cancelled) return;
    targets.forEach((href, idx) => {
      const timerId = window.setTimeout(() => {
        if (cancelled) return;
        if (!warmedRouteChunks.has(href)) {
          warmedRouteChunks.add(href);
          safeRouterPrefetch(router, href);
        }
        if (idx === targets.length - 1) {
          idleWarmupCompleted = true;
        }
      }, idx * IDLE_STAGGER_MS);
      staggerTimers.push(timerId);
    });
  };

  if (typeof window.requestIdleCallback === 'function') {
    idleHandle = window.requestIdleCallback(startStagger, { timeout: 2500 });
  } else {
    fallbackTimer = window.setTimeout(startStagger, IDLE_FALLBACK_DELAY_MS);
  }

  return () => {
    cancelled = true;
    if (idleHandle !== null && typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(idleHandle);
    }
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
    }
    for (const timerId of staggerTimers) {
      window.clearTimeout(timerId);
    }
  };
}
