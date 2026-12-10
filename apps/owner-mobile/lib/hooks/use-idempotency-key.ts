import * as Crypto from 'expo-crypto';
import { useCallback, useRef } from 'react';
import { ApiError } from '../api/errors';

/**
 * One Idempotency-Key per logical submission. The same key is reused when the user retries
 * after a network error or double-tap, so the server applies the write once. After success,
 * or a 4xx (request processed and rejected, nothing stored), the key is dropped so an
 * edited form gets a fresh one.
 */
export function useIdempotencyKey() {
  const ref = useRef<string | null>(null);
  const get = useCallback(() => {
    if (!ref.current) ref.current = Crypto.randomUUID();
    return ref.current;
  }, []);
  const settle = useCallback((err?: unknown) => {
    if (!err || (err instanceof ApiError && err.isClientError)) ref.current = null;
  }, []);
  return { get, settle };
}
