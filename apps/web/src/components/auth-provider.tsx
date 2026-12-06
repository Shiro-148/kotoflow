'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  authApi,
  clearAccessToken,
  getAccessToken,
  setOnUnauthorized,
  usersApi,
} from '@/lib/api';
import type { UpdateSettingsPayload, UserMeDto } from '@/lib/types';

interface AuthContextValue {
  user: UserMeDto | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<UserMeDto>;
  register: (payload: {
    email: string;
    password: string;
    displayName: string;
  }) => Promise<UserMeDto>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<UserMeDto | null>;
  updateSettings: (payload: UpdateSettingsPayload) => Promise<UserMeDto>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        gcTime: 10 * 60_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(makeQueryClient);
  const [user, setUser] = useState<UserMeDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const router = useRouter();

  const refreshUser = useCallback(async (): Promise<UserMeDto | null> => {
    try {
      const me = await usersApi.getMe();
      setUser(me);
      return me;
    } catch {
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      clearAccessToken();
      setUser(null);
    });
    return () => setOnUnauthorized(null);
  }, []);

  useEffect(() => {
    let active = true;
    async function bootstrapSession() {
      try {
        if (!getAccessToken()) {
          const refreshed = await authApi.refresh();
          if (!refreshed) {
            if (active) {
              setUser(null);
              setIsLoading(false);
            }
            return;
          }
        }
        const me = await usersApi.getMe();
        if (active) setUser(me);
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setIsLoading(false);
      }
    }
    bootstrapSession();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(
    async (email: string, password: string): Promise<UserMeDto> => {
      const res = await authApi.login(email, password);
      try {
        const me = await usersApi.getMe();
        setUser(me);
        queryClient.clear();
        return me;
      } catch {
        setUser(res.user);
        queryClient.clear();
        return res.user;
      }
    },
    [queryClient],
  );

  const register = useCallback(
    async (payload: {
      email: string;
      password: string;
      displayName: string;
    }): Promise<UserMeDto> => {
      const res = await authApi.register(payload);
      try {
        const me = await usersApi.getMe();
        setUser(me);
        queryClient.clear();
        return me;
      } catch {
        setUser(res.user);
        queryClient.clear();
        return res.user;
      }
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      clearAccessToken();
    } finally {
      setUser(null);
      queryClient.clear();
      router.push('/login');
    }
  }, [queryClient, router]);

  const updateSettings = useCallback(async (payload: UpdateSettingsPayload) => {
    const updated = await usersApi.updateSettings(payload);
    setUser((prev) => (prev ? { ...prev, ...updated } : updated));
    return updated;
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isAuthenticated: Boolean(user),
      login,
      register,
      logout,
      refreshUser,
      updateSettings,
    }),
    [user, isLoading, login, register, logout, refreshUser, updateSettings],
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
    </QueryClientProvider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      const next = pathname ? `?next=${encodeURIComponent(pathname)}` : '';
      router.replace(`/login${next}`);
    }
  }, [isLoading, isAuthenticated, router, pathname]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#FCF9F0] px-6 py-12">
        <div className="mx-auto max-w-6xl space-y-6">
          <div className="h-14 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-[#FBF2D5]" />
          <div className="grid gap-6 md:grid-cols-2">
            <div className="h-56 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white" />
            <div className="h-56 animate-pulse rounded-2xl border-[1.5px] border-[#1E293B]/20 bg-white" />
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  return <>{children}</>;
}
