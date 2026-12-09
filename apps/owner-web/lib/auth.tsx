'use client';

import type { AuthTokens, Permission } from '@wholesaleos/contracts';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authApi } from './api/endpoints';
import { sessionStore, type StoredSession } from './api/session';
import { hasPermission } from './permissions';

interface AuthState {
  /** false until localStorage has been read on the client */
  ready: boolean;
  session: StoredSession | null;
  isAuthenticated: boolean;
  can: (p: Permission | Permission[]) => boolean;
  signIn: (tokens: AuthTokens) => void;
  signOut: () => Promise<void>;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<StoredSession | null>(null);
  const [hasToken, setHasToken] = useState(false);

  useEffect(() => {
    const sync = () => {
      setSession(sessionStore.getSession());
      setHasToken(!!sessionStore.getAccessToken() || !!sessionStore.getRefreshToken());
    };
    sync();
    setReady(true);
    window.addEventListener('wos:session', sync);
    window.addEventListener('storage', sync); // other tabs logging in/out
    return () => {
      window.removeEventListener('wos:session', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const signIn = useCallback((tokens: AuthTokens) => sessionStore.saveTokens(tokens), []);

  const signOut = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Logging out locally matters more than the server acknowledging it
    }
    sessionStore.clear();
  }, []);

  const refreshMe = useCallback(async () => {
    const me = await authApi.me();
    sessionStore.saveSession({ user: me.user, tenant: me.tenant, role: me.role, permissions: me.permissions });
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      ready,
      session,
      isAuthenticated: hasToken && !!session,
      can: (p) => hasPermission(session?.permissions, p),
      signIn,
      signOut,
      refreshMe,
    }),
    [ready, session, hasToken, signIn, signOut, refreshMe],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
