import { createHash, randomBytes } from 'crypto';

// 15 minutes: short enough that a revoked/deactivated user loses access quickly,
// long enough that mobile clients are not refreshing constantly
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
// 30 days: owners on Android should not be logged out weekly; rotation limits replay risk
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface AccessTokenPayload { sub: string; tid: string; sid: string }

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
/** Opaque refresh token: "<sessionId>.<secret>". Only the hash of the whole token is stored. */
export const newRefreshToken = (sessionId: string) => `${sessionId}.${randomBytes(32).toString('base64url')}`;
export const sessionIdFromRefresh = (token: string) => token.split('.')[0];
