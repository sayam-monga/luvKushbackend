'use client';

import type { AuthTokens, Permission, TenantFeatures } from '@wholesaleos/contracts';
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
  features: TenantFeatures;
  signIn: (tokens: AuthTokens) => void;
  signOut: () => Promise<void>;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<StoredSession | null>(null);

  useEffect(() => {
    const sync = () => {
      setSession(sessionStore.getSession());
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
    await authApi.endSession();
    sessionStore.clear();
  }, []);

  const refreshMe = useCallback(async () => {
    const me = await authApi.me();
    sessionStore.saveSession({ user: me.user, tenant: me.tenant, role: me.role, permissions: me.permissions, features: me.features });
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      ready,
      session,
      // The access token lives in memory and the refresh token in an httpOnly cookie, so the stored
      // session is the sign of being signed in; a dead cookie sends the user to /login on the first call
      isAuthenticated: !!session,
      can: (p) => hasPermission(session?.permissions, p),
      // GST is off unless the server says otherwise (tenant default)
      features: { gst: session?.features?.gst === true },
      signIn,
      signOut,
      refreshMe,
    }),
    [ready, session, signIn, signOut, refreshMe],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** Tenant feature switches (from login / GET /auth/me). Shapes the UI only; the server applies the rules. */
export function useFeatures(): TenantFeatures {
  return useAuth().features;
}
