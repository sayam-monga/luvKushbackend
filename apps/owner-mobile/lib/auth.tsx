import type { AuthTokens, Permission, TenantFeatures } from '@wholesaleos/contracts';
import * as LocalAuthentication from 'expo-local-authentication';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { refreshFailedOffline, refreshTokens, setAuthFailureHandler } from './api/client';
import { authApi } from './api/endpoints';
import { sessionStore, toSession, type Session } from './api/session';
import { unregisterPush } from './push';

/** Biometric lock re-engages after the app has been in the background this long. */
export const RELOCK_AFTER_MS = 60_000; // owner decision: 1 minute

export function hasPermission(perms: readonly string[] | undefined, p: Permission | Permission[]): boolean {
  if (!perms) return false;
  return (Array.isArray(p) ? p : [p]).every((x) => perms.includes(x));
}

interface AuthState {
  /** false until the saved refresh token has been read and tried */
  ready: boolean;
  session: Session | null;
  isAuthenticated: boolean;
  can: (p: Permission | Permission[]) => boolean;
  features: TenantFeatures;
  signIn: (tokens: AuthTokens) => Promise<void>;
  signOut: () => Promise<void>;
  refreshMe: () => Promise<void>;
  biometricEnabled: boolean;
  setBiometricEnabled: (on: boolean) => Promise<{ ok: boolean; message?: string }>;
  locked: boolean;
  /** true when launch could not reach the server; show a retry instead of the login screen */
  offline: boolean;
  retryBoot: () => Promise<void>;
  unlock: () => Promise<boolean>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [biometricEnabled, setBio] = useState(false);
  const [locked, setLocked] = useState(false);
  const [offline, setOffline] = useState(false);
  const backgroundedAt = useRef<number | null>(null);

  useEffect(() => sessionStore.subscribe(() => setSession(sessionStore.getSession())), []);

  // Cold start: restore the session by redeeming the stored refresh token (rotates it).
  const boot = useCallback(async () => {
    setOffline(false);
    const [token, bio] = await Promise.all([sessionStore.load(), sessionStore.getBiometricEnabled()]);
    setBio(bio);
    if (token) {
      // Locked until the user proves presence; the token is redeemed straight away so the
      // app is ready the instant they unlock, but nothing is visible while locked.
      if (bio) setLocked(true);
      const ok = await refreshTokens();
      if (!ok) {
        // Offline at launch must not sign the owner out: keep the token and offer a retry.
        if (refreshFailedOffline()) setOffline(true);
        else await sessionStore.clear();
      }
    }
    setReady(true);
  }, []);
  useEffect(() => { void boot(); }, [boot]);

  useEffect(() => {
    setAuthFailureHandler(() => {
      void sessionStore.clear();
      qc.clear();
    });
  }, [qc]);

  // Re-lock after one minute in the background
  useEffect(() => {
    if (!biometricEnabled) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background' || state === 'inactive') {
        if (backgroundedAt.current === null) backgroundedAt.current = Date.now();
      } else if (state === 'active') {
        if (backgroundedAt.current !== null && Date.now() - backgroundedAt.current >= RELOCK_AFTER_MS) setLocked(true);
        backgroundedAt.current = null;
      }
    });
    return () => sub.remove();
  }, [biometricEnabled]);

  const signIn = useCallback(async (tokens: AuthTokens) => {
    qc.clear();
    await sessionStore.saveTokens(tokens);
    setLocked(false);
  }, [qc]);

  const signOut = useCallback(async () => {
    await unregisterPush();
    try { await authApi.logout(); } catch { /* signing out locally matters more than the server acknowledging it */ }
    await sessionStore.clear();
    qc.clear();
    setLocked(false);
  }, [qc]);

  const refreshMe = useCallback(async () => {
    const me = await authApi.me();
    sessionStore.setSession({ user: me.user, tenant: me.tenant, role: me.role, permissions: me.permissions, features: me.features });
  }, []);

  const unlock = useCallback(async () => {
    if (Platform.OS === 'web') { setLocked(false); return true; }
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock WholesaleOS', cancelLabel: 'Cancel' });
    if (r.success) setLocked(false);
    return r.success;
  }, []);

  const setBiometricEnabled = useCallback(async (on: boolean) => {
    if (on) {
      if (Platform.OS === 'web') return { ok: false, message: 'Biometric unlock is only available on phones.' };
      const [hw, enrolled] = await Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync()]);
      if (!hw || !enrolled) return { ok: false, message: 'Set up Face ID, fingerprint or a screen lock in your phone settings first.' };
      // Prove it works before turning it on, so the owner cannot lock themselves out
      const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Confirm to turn on biometric unlock' });
      if (!r.success) return { ok: false, message: 'Could not confirm. Biometric unlock stays off.' };
    }
    await sessionStore.setBiometricEnabled(on);
    setBio(on);
    return { ok: true };
  }, []);

  const value = useMemo<AuthState>(() => ({
    ready,
    session,
    isAuthenticated: !!session,
    can: (p) => hasPermission(session?.permissions, p),
    // GST is off unless the server says otherwise (tenant default)
    features: { gst: session?.features?.gst === true },
    signIn, signOut, refreshMe, biometricEnabled, setBiometricEnabled, locked, unlock, offline, retryBoot: boot,
  }), [ready, session, signIn, signOut, refreshMe, biometricEnabled, setBiometricEnabled, locked, unlock, offline, boot]);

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

export { toSession };
