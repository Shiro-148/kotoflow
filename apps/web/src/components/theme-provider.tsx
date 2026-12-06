'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Moon, Sun } from 'lucide-react';

export const THEME_STORAGE_KEY = 'kotoflow-color-scheme';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export interface ThemeContextValue {
  preference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  systemTheme: ResolvedTheme;
  mounted: boolean;
  setPreference: (pref: ThemePreference) => void;
  toggleTheme: () => void;
}

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

function readStoredPreference(): ThemePreference {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark') {
      return raw;
    }
  } catch {
    // Ignore storage access errors (private browsing / restricted iframes).
  }
  return 'system';
}

function writeStoredPreference(pref: ThemePreference): void {
  try {
    if (pref === 'system') {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      window.localStorage.setItem(THEME_STORAGE_KEY, pref);
    }
  } catch {
    // Ignore storage write errors.
  }
}

function readSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light';
  }
  return window.matchMedia(DARK_MEDIA_QUERY).matches ? 'dark' : 'light';
}

function applyThemeToDom(preference: ThemePreference, systemTheme: ResolvedTheme): void {
  if (typeof document === 'undefined') return;

  const root = document.documentElement;
  const resolved: ResolvedTheme = preference === 'system' ? systemTheme : preference;

  let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!meta && document.head) {
    meta = document.createElement('meta');
    meta.name = 'color-scheme';
    document.head.prepend(meta);
  }
  if (meta) {
    meta.content = preference === 'system' ? 'light dark' : preference;
  }

  if (preference === 'light' || preference === 'dark') {
    root.dataset.theme = preference;
  } else {
    delete root.dataset.theme;
  }

  root.classList.toggle('dark', resolved === 'dark');
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Keep initial render SSR-safe to avoid hydration mismatches; CSS + inline script
  // already paint the right theme before first paint.
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>('light');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const initialPref = readStoredPreference();
    const initialSystem = readSystemTheme();
    setPreferenceState(initialPref);
    setSystemTheme(initialSystem);
    applyThemeToDom(initialPref, initialSystem);
    setMounted(true);

    const mediaQuery =
      typeof window.matchMedia === 'function' ? window.matchMedia(DARK_MEDIA_QUERY) : null;

    const handleMediaChange = (e: MediaQueryListEvent) => {
      const nextSystem: ResolvedTheme = e.matches ? 'dark' : 'light';
      setSystemTheme(nextSystem);
      // Never retroactively delete a stored manual override when the OS changes to match.
      const currentStored = readStoredPreference();
      applyThemeToDom(currentStored, nextSystem);
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== THEME_STORAGE_KEY) return;
      const syncedPref = readStoredPreference();
      const currentSystem = readSystemTheme();
      setPreferenceState(syncedPref);
      setSystemTheme(currentSystem);
      applyThemeToDom(syncedPref, currentSystem);
    };

    mediaQuery?.addEventListener('change', handleMediaChange);
    window.addEventListener('storage', handleStorage);

    return () => {
      mediaQuery?.removeEventListener('change', handleMediaChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const setPreference = useCallback((nextPref: ThemePreference) => {
    const currentSystem = readSystemTheme();
    writeStoredPreference(nextPref);
    setSystemTheme(currentSystem);
    setPreferenceState(nextPref);
    applyThemeToDom(nextPref, currentSystem);
  }, []);

  const resolvedTheme: ResolvedTheme = preference === 'system' ? systemTheme : preference;

  // Smart 2-state toggle: flips the currently rendered scheme.
  // Pins override if target differs from OS; removes override if target matches OS.
  const toggleTheme = useCallback(() => {
    const currentSystem = readSystemTheme();
    const currentPref = readStoredPreference();
    const currentRendered: ResolvedTheme =
      currentPref === 'system' ? currentSystem : currentPref;
    const target: ResolvedTheme = currentRendered === 'dark' ? 'light' : 'dark';
    const nextPref: ThemePreference = target === currentSystem ? 'system' : target;
    writeStoredPreference(nextPref);
    setSystemTheme(currentSystem);
    setPreferenceState(nextPref);
    applyThemeToDom(nextPref, currentSystem);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      preference,
      resolvedTheme,
      systemTheme,
      mounted,
      setPreference,
      toggleTheme,
    }),
    [preference, resolvedTheme, systemTheme, mounted, setPreference, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}

export function ThemeToggleButton({ className = '' }: { className?: string }) {
  const { preference, resolvedTheme, mounted, toggleTheme } = useTheme();

  const label = !mounted
    ? 'Chuyển giao diện sáng / tối'
    : resolvedTheme === 'dark'
      ? preference === 'system'
        ? 'Giao diện tối (Theo hệ thống) — Chuyển sang chế độ sáng'
        : 'Giao diện tối — Chuyển sang chế độ sáng'
      : preference === 'system'
        ? 'Giao diện sáng (Theo hệ thống) — Chuyển sang chế độ tối'
        : 'Giao diện sáng — Chuyển sang chế độ tối';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={`relative inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border-[1.5px] border-[#1E293B] bg-white text-[#1E293B] shadow-[2px_2px_0_#1E293B] transition-[transform,background-color,color,border-color] duration-150 after:absolute after:-inset-1 after:content-[''] hover:bg-[#FEF9E7] active:translate-y-[1px] dark:border-[#5C5349] dark:bg-[#1D1A17] dark:text-[#FACC15] dark:shadow-[2px_2px_0_#070605] dark:hover:bg-[#2F2A24] ${className}`.trim()}
    >
      <Moon className="h-4 w-4 dark:hidden" aria-hidden="true" />
      <Sun className="hidden h-4 w-4 dark:block" aria-hidden="true" />
    </button>
  );
}
