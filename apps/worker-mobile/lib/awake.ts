import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect } from 'react';

/**
 * Keeps the screen on while the calling component is mounted. Release waits for activation to finish:
 * the web implementation throws if the lock is released before it activated (fast mount/unmount), and a
 * failed wake lock must never crash a packing session.
 */
export function useScreenAwake(tag: string) {
  useEffect(() => {
    const activated = activateKeepAwakeAsync(tag).then(() => true, () => false);
    return () => { void activated.then((ok) => { if (ok) { try { deactivateKeepAwake(tag); } catch { /* already released */ } } }); };
  }, [tag]);
}
