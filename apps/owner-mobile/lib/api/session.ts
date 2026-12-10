import type { AuthTokens, TenantFeatures } from '@wholesaleos/contracts';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Token persistence.
 * - The refresh token lives only in the OS keychain/keystore via expo-secure-store.
 *   It is never written to AsyncStorage.
 * - The access token (15 minutes) is kept in memory only.
 * - User, role, permissions and features are not persisted: they come back with the
 *   refresh response on every launch, so they cannot go stale on disk.
 * expo-secure-store has no web implementation, so the browser build (used only for
 * visual checks) falls back to sessionStorage.
 */

const REFRESH_KEY = 'wos.refreshToken';
const BIOMETRIC_KEY = 'wos.biometricLock';

export interface Session {
  user: AuthTokens['user'];
  tenant: AuthTokens['tenant'];
  role: string;
  permissions: string[];
  features: TenantFeatures;
}

const isWeb = Platform.OS === 'web';

async function secureGet(key: string): Promise<string | null> {
  if (isWeb) return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(key) : null;
  return SecureStore.getItemAsync(key);
}
async function secureSet(key: string, value: string): Promise<void> {
  if (isWeb) { if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(key, value); return; }
  await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
}
async function secureDelete(key: string): Promise<void> {
  if (isWeb) { if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(key); return; }
  await SecureStore.deleteItemAsync(key);
}

let accessToken: string | null = null;
let refreshToken: string | null = null;
let session: Session | null = null;
const listeners = new Set<() => void>();

function emit() { listeners.forEach((l) => l()); }

export function toSession(t: AuthTokens): Session {
  return { user: t.user, tenant: t.tenant, role: t.role, permissions: t.permissions, features: t.features };
}

export const sessionStore = {
  getAccessToken: () => accessToken,
  getRefreshToken: () => refreshToken,
  getSession: () => session,
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },

  /** Reads the saved refresh token into memory at app start. */
  async load(): Promise<string | null> {
    refreshToken = await secureGet(REFRESH_KEY);
    return refreshToken;
  },
  async saveTokens(t: AuthTokens) {
    accessToken = t.accessToken;
    refreshToken = t.refreshToken;
    session = toSession(t);
    await secureSet(REFRESH_KEY, t.refreshToken);
    emit();
  },
  setSession(s: Session) { session = s; emit(); },
  async clear() {
    accessToken = null;
    refreshToken = null;
    session = null;
    await secureDelete(REFRESH_KEY);
    emit();
  },

  async getBiometricEnabled(): Promise<boolean> {
    return (await secureGet(BIOMETRIC_KEY)) === '1';
  },
  async setBiometricEnabled(on: boolean): Promise<void> {
    if (on) await secureSet(BIOMETRIC_KEY, '1'); else await secureDelete(BIOMETRIC_KEY);
  },
};
