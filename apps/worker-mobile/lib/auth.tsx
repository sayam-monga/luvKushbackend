import type { AuthTokens } from '@wholesaleos/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { refreshFailedOffline, refreshTokens, setAuthFailureHandler } from './api/client';
import { authApi } from './api/endpoints';
import { sessionStore, type Session } from './api/session';
import { unregisterPush } from './push';
import { feedback } from './sound';

interface AuthState {
  ready: boolean;
  session: Session | null;
  isAuthenticated: boolean;
  offline: boolean;
  signIn: (t: AuthTokens) => Promise<void>;
  signOut: () => Promise<void>;
  retryBoot: () => Promise<void>;
}
const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => sessionStore.subscribe(() => setSession(sessionStore.getSession())), []);

  const boot = useCallback(async () => {
    setOffline(false);
    const token = await sessionStore.load();
    if (token && !(await refreshTokens())) {
      // Offline at launch must not sign the worker out
      if (refreshFailedOffline()) setOffline(true); else await sessionStore.clear();
    }
    setReady(true);
  }, []);
  useEffect(() => { void boot(); }, [boot]);

  useEffect(() => {
    setAuthFailureHandler(() => { feedback.stopAll(); void sessionStore.clear(); qc.clear(); });
  }, [qc]);

  const signIn = useCallback(async (t: AuthTokens) => { qc.clear(); await sessionStore.saveTokens(t); }, [qc]);
  const signOut = useCallback(async () => {
    feedback.stopAll();
    await unregisterPush(); // while the access token is still valid
    try { await authApi.logout(); } catch { /* local sign-out matters more than the acknowledgement */ }
    await sessionStore.clear();
    qc.clear();
  }, [qc]);

  const value = useMemo(() => ({ ready, session, isAuthenticated: !!session, offline, signIn, signOut, retryBoot: boot }), [ready, session, offline, signIn, signOut, boot]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const c = useContext(AuthContext);
  if (!c) throw new Error('useAuth must be used inside AuthProvider');
  return c;
}
