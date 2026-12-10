import type { AuthTokens } from '@wholesaleos/contracts';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Refresh token: OS keychain/keystore (expo-secure-store). Access token: memory only.
 * Browser build (visual checks only) falls back to sessionStorage, as expo-secure-store has no web support.
 */
const REFRESH_KEY = 'wos.worker.refreshToken';
const PUSH_KEY = 'wos.worker.pushToken';
const isWeb = Platform.OS === 'web';

async function secureGet(key: string): Promise<string | null> {
  if (isWeb) return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(key) : null;
  return SecureStore.getItemAsync(key);
}
async function secureSet(key: string, value: string) {
  if (isWeb) { if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(key, value); return; }
  await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
}
async function secureDelete(key: string) {
  if (isWeb) { if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(key); return; }
  await SecureStore.deleteItemAsync(key);
}

export interface Session {
  user: AuthTokens['user']; tenant: AuthTokens['tenant']; role: string; permissions: string[];
}

let accessToken: string | null = null;
let refreshToken: string | null = null;
let session: Session | null = null;
const listeners = new Set<() => void>();
const tokenListeners = new Set<(t: string | null) => void>();
const emit = () => listeners.forEach((l) => l());

export const sessionStore = {
  getAccessToken: () => accessToken,
  getRefreshToken: () => refreshToken,
  getSession: () => session,
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  /** Fires whenever the access token changes (login, refresh, logout): the socket reconnects with it. */
  onAccessToken(fn: (t: string | null) => void) { tokenListeners.add(fn); return () => { tokenListeners.delete(fn); }; },
  async load() { refreshToken = await secureGet(REFRESH_KEY); return refreshToken; },
  async saveTokens(t: AuthTokens) {
    accessToken = t.accessToken; refreshToken = t.refreshToken;
    session = { user: t.user, tenant: t.tenant, role: t.role, permissions: t.permissions };
    await secureSet(REFRESH_KEY, t.refreshToken);
    tokenListeners.forEach((l) => l(accessToken));
    emit();
  },
  async clear() {
    accessToken = null; refreshToken = null; session = null;
    await secureDelete(REFRESH_KEY);
    tokenListeners.forEach((l) => l(null));
    emit();
  },
  getPushToken: () => secureGet(PUSH_KEY),
  setPushToken: (t: string) => secureSet(PUSH_KEY, t),
  clearPushToken: () => secureDelete(PUSH_KEY),
};
