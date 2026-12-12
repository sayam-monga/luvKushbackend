import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { DEFAULT_LANG, parseLang, translate, type Lang, type MsgKey, type Vars } from './i18n';

/**
 * Device settings (not secrets). Quick scan: skip the "how many do you take" sheet and let the server take
 * what the line needs, capped by the box. Off by default because a part box must never be emptied by accident.
 */
export interface KeyValueStorage { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void> }

export const QUICK_SCAN_KEY = 'wos.worker.quickScan';
export const parseQuickScan = (raw: string | null | undefined): boolean => raw === '1';
export const serializeQuickScan = (on: boolean) => (on ? '1' : '0');

export const LANG_KEY = 'wos.worker.lang';

export function createSettings(storage: KeyValueStorage) {
  let quickScan = false;
  let lang: Lang = DEFAULT_LANG;
  let loaded = false;
  let loadPromise: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    getQuickScan: () => quickScan,
    getLang: () => lang,
    isLoaded: () => loaded,
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    load() {
      if (loaded) return Promise.resolve();
      if (!loadPromise) {
        // Share one read between startup and the first scan so the saved preference wins before a decision.
        loadPromise = (async () => {
          try { quickScan = parseQuickScan(await storage.get(QUICK_SCAN_KEY)); } catch { quickScan = false; }
          try { lang = parseLang(await storage.get(LANG_KEY)); } catch { lang = DEFAULT_LANG; }
          loaded = true; emit();
        })();
      }
      return loadPromise;
    },
    async setLang(next: Lang) {
      lang = next; emit();
      try { await storage.set(LANG_KEY, next); } catch { /* the choice still holds until the app closes */ }
    },
    async setQuickScan(on: boolean) {
      quickScan = on; emit();
      try { await storage.set(QUICK_SCAN_KEY, serializeQuickScan(on)); } catch { /* the choice still holds until the app closes */ }
    },
  };
}

function deviceStorage(): KeyValueStorage {
  if (Platform.OS === 'web') {
    return {
      get: async (k) => (typeof localStorage !== 'undefined' ? localStorage.getItem(k) : null),
      set: async (k, v) => { if (typeof localStorage !== 'undefined') localStorage.setItem(k, v); },
    };
  }
  // Required lazily so the pure parts of this file stay importable in unit tests without native modules
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const SecureStore = require('expo-secure-store') as typeof import('expo-secure-store');
  return { get: (k) => SecureStore.getItemAsync(k), set: (k, v) => SecureStore.setItemAsync(k, v) };
}

let instance: ReturnType<typeof createSettings> | null = null;
export function settings() {
  if (!instance) { instance = createSettings(deviceStorage()); void instance.load(); }
  return instance;
}

export function useQuickScan(): [boolean, (on: boolean) => void] {
  const s = settings();
  const on = useSyncExternalStore(s.subscribe, s.getQuickScan, s.getQuickScan);
  return [on, (v) => { void s.setQuickScan(v); }];
}

export function useLang(): [Lang, (l: Lang) => void] {
  const s = settings();
  const lang = useSyncExternalStore(s.subscribe, s.getLang, s.getLang);
  return [lang, (l) => { void s.setLang(l); }];
}

/** `t('home.pack')` in the worker's language. Re-renders when the language changes. */
export function useT() {
  const [lang] = useLang();
  return (key: MsgKey, vars?: Vars) => translate(lang, key, vars);
}
