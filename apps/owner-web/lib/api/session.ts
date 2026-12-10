import type { AuthTokens, TenantFeatures } from '@wholesaleos/contracts';

/**
 * Token + session persistence.
 * TODO(hardening): localStorage is readable by any script on the origin (XSS risk).
 * Move the refresh token to an httpOnly cookie via a BFF route before production.
 */

const ACCESS_KEY = 'wos.accessToken';
const REFRESH_KEY = 'wos.refreshToken';
const SESSION_KEY = 'wos.session';

export interface StoredSession {
  user: AuthTokens['user'];
  tenant: AuthTokens['tenant'];
  role: string;
  permissions: string[];
  /** Optional: sessions saved before feature flags existed lack it (treated as all off) */
  features?: TenantFeatures;
}

const hasStorage = () => typeof window !== 'undefined' && !!window.localStorage;

export const sessionStore = {
  getAccessToken(): string | null {
    return hasStorage() ? localStorage.getItem(ACCESS_KEY) : null;
  },
  getRefreshToken(): string | null {
    return hasStorage() ? localStorage.getItem(REFRESH_KEY) : null;
  },
  getSession(): StoredSession | null {
    if (!hasStorage()) return null;
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as StoredSession;
    } catch {
      return null;
    }
  },
  saveTokens(t: AuthTokens) {
    if (!hasStorage()) return;
    localStorage.setItem(ACCESS_KEY, t.accessToken);
    localStorage.setItem(REFRESH_KEY, t.refreshToken);
    this.saveSession({ user: t.user, tenant: t.tenant, role: t.role, permissions: t.permissions, features: t.features });
  },
  saveSession(s: StoredSession) {
    if (!hasStorage()) return;
    localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    window.dispatchEvent(new Event('wos:session'));
  },
  clear() {
    if (!hasStorage()) return;
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(SESSION_KEY);
    window.dispatchEvent(new Event('wos:session'));
  },
};
