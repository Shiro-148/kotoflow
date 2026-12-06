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
const USERS_ME_QUERY_KEY = ['users', 'me'] as const;

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 2 * 60_000,
        gcTime: 15 * 60_000,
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
      queryClient.setQueryData(USERS_ME_QUERY_KEY, me);
      setUser(me);
      return me;
    } catch {
      queryClient.removeQueries({ queryKey: USERS_ME_QUERY_KEY });
      setUser(null);
      return null;
    }
  }, [queryClient]);

  useEffect(() => {
    setOnUnauthorized(() => {
      clearAccessToken();
      queryClient.clear();
      setUser(null);
    });
    return () => setOnUnauthorized(null);
  }, [queryClient]);

  useEffect(() => {
    let active = true;
    async function bootstrapSession() {
      try {
        if (!getAccessToken()) {
          const refreshed = await authApi.refresh();
          if (!refreshed) {
            if (active) {
              queryClient.removeQueries({ queryKey: USERS_ME_QUERY_KEY });
              setUser(null);
              setIsLoading(false);
            }
            return;
          }
        }
        const me = await usersApi.getMe();
        if (active) {
          queryClient.setQueryData(USERS_ME_QUERY_KEY, me);
          setUser(me);
        }
      } catch {
        if (active) {
          queryClient.removeQueries({ queryKey: USERS_ME_QUERY_KEY });
          setUser(null);
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }
    bootstrapSession();
    return () => {
      active = false;
    };
  }, [queryClient]);

  const login = useCallback(
    async (email: string, password: string): Promise<UserMeDto> => {
      const res = await authApi.login(email, password);
      try {
        const me = await usersApi.getMe();
        queryClient.clear();
        queryClient.setQueryData(USERS_ME_QUERY_KEY, me);
        setUser(me);
        return me;
      } catch {
        queryClient.clear();
        queryClient.setQueryData(USERS_ME_QUERY_KEY, res.user);
        setUser(res.user);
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
        queryClient.clear();
        queryClient.setQueryData(USERS_ME_QUERY_KEY, me);
        setUser(me);
        return me;
      } catch {
        queryClient.clear();
        queryClient.setQueryData(USERS_ME_QUERY_KEY, res.user);
        setUser(res.user);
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

  const updateSettings = useCallback(
    async (payload: UpdateSettingsPayload) => {
      const updated = await usersApi.updateSettings(payload);
      const cached = queryClient.getQueryData<UserMeDto>(USERS_ME_QUERY_KEY);
      const merged = cached ? { ...cached, ...updated } : updated;
      queryClient.setQueryData(USERS_ME_QUERY_KEY, merged);
      setUser((prev) => (prev ? { ...prev, ...updated } : updated));
      return updated;
    },
    [queryClient],
  );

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
      <div className="min-h-[calc(100dvh-4.1rem)] bg-[#FCF9F0] px-4 py-6 sm:px-6 sm:py-8">
        <div
          className="mx-auto max-w-6xl space-y-6"
          aria-busy="true"
          aria-label="Đang kiểm tra phiên đăng nhập"
        >
          <div className="h-32 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-[#FBF2D5]/75" />
          <div className="grid gap-6 md:grid-cols-2">
            <div className="h-56 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white" />
            <div className="h-56 rounded-2xl border-[1.5px] border-[#E4DCC6] bg-white" />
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
