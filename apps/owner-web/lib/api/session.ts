import type { AuthTokens, TenantFeatures } from '@wholesaleos/contracts';

/**
 * Token + session persistence.
 *
 * - Refresh token: never in the page. It lives in an httpOnly cookie set by /api/session/* (see
 *   app/api/session/[action]/route.ts), so a script injected into the page cannot steal it.
 * - Access token (15 min): in memory only. After a reload the first API call refreshes it via the cookie.
 * - Session details (user, tenant, permissions): localStorage, so the UI can render before the first call.
 *   They are not secrets; the API checks every permission itself.
 */

const SESSION_KEY = 'wos.session';
// Older builds kept tokens in localStorage; wipe them on load
const LEGACY_KEYS = ['wos.accessToken', 'wos.refreshToken'];

export interface StoredSession {
  user: AuthTokens['user'];
  tenant: AuthTokens['tenant'];
  role: string;
  permissions: string[];
  /** Optional: sessions saved before feature flags existed lack it (treated as all off) */
  features?: TenantFeatures;
}

const hasStorage = () => typeof window !== 'undefined' && !!window.localStorage;

let accessToken: string | null = null;

if (hasStorage()) for (const k of LEGACY_KEYS) localStorage.removeItem(k);

export const sessionStore = {
  getAccessToken(): string | null {
    return accessToken;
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
  /** Stores what the page may keep. Any refresh token in `t` is ignored on purpose. */
  saveTokens(t: AuthTokens) {
    accessToken = t.accessToken;
    this.saveSession({ user: t.user, tenant: t.tenant, role: t.role, permissions: t.permissions, features: t.features });
  },
  saveSession(s: StoredSession) {
    if (!hasStorage()) return;
    localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    window.dispatchEvent(new Event('wos:session'));
  },
  clear() {
    accessToken = null;
    if (!hasStorage()) return;
    localStorage.removeItem(SESSION_KEY);
    window.dispatchEvent(new Event('wos:session'));
  },
};
