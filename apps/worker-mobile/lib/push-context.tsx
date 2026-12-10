import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useAuth } from './auth';
import { registerForPush, type PushStatus } from './push';

const Ctx = createContext<{ status: PushStatus | null; retry: () => void }>({ status: null, retry: () => undefined });
export const usePush = () => useContext(Ctx);

/** Registers the Expo push token after login; failure is non-blocking and surfaced in Account. */
export function PushProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const [status, setStatus] = useState<PushStatus | null>(null);
  const run = useCallback(() => { void registerForPush().then(setStatus); }, []);
  useEffect(() => { if (isAuthenticated) run(); else setStatus(null); }, [isAuthenticated, run]);
  return <Ctx.Provider value={{ status, retry: run }}>{children}</Ctx.Provider>;
}
