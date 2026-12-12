import { createSettings, LANG_KEY, parseQuickScan, QUICK_SCAN_KEY, serializeQuickScan, type KeyValueStorage } from '../lib/settings';

const memory = (initial: Record<string, string> = {}): KeyValueStorage & { data: Record<string, string> } => {
  const data = { ...initial };
  return { data, get: async (k) => data[k] ?? null, set: async (k, v) => { data[k] = v; } };
};

describe('quick scan setting', () => {
  it('is off by default and only an explicit "1" turns it on', () => {
    expect(parseQuickScan(null)).toBe(false);
    expect(parseQuickScan(undefined)).toBe(false);
    expect(parseQuickScan('0')).toBe(false);
    expect(parseQuickScan('true')).toBe(false);
    expect(parseQuickScan('1')).toBe(true);
    expect(serializeQuickScan(true)).toBe('1'); expect(serializeQuickScan(false)).toBe('0');
  });
  it('starts off, loads the saved value, saves changes and notifies', async () => {
    const st = memory({ [QUICK_SCAN_KEY]: '1' });
    const s = createSettings(st);
    expect(s.getQuickScan()).toBe(false);
    await s.load();
    expect(s.getQuickScan()).toBe(true);
    const seen: boolean[] = [];
    s.subscribe(() => seen.push(s.getQuickScan()));
    await s.setQuickScan(false);
    expect(s.getQuickScan()).toBe(false); expect(st.data[QUICK_SCAN_KEY]).toBe('0'); expect(seen).toEqual([false]);
  });
  it('shares a pending startup read with a first scan waiting for the saved preference', async () => {
    const pending = new Map<string, (value: string | null) => void>();
    const st: KeyValueStorage = {
      get: (k) => new Promise((resolve) => { pending.set(k, resolve); }),
      set: async () => undefined,
    };
    const s = createSettings(st);
    const startup = s.load();
    const firstScan = s.load();
    expect(s.isLoaded()).toBe(false);
    // Reads run one after the other: answer each as it is asked
    for (let i = 0; i < 10 && !s.isLoaded(); i++) {
      for (const [k, resolve] of [...pending]) { pending.delete(k); resolve(k === QUICK_SCAN_KEY ? '1' : null); }
      await Promise.resolve();
    }
    await Promise.all([startup, firstScan]);
    expect(s.isLoaded()).toBe(true);
    expect(s.getQuickScan()).toBe(true);
  });
  it('a storage failure leaves the default off and still lets the choice hold', async () => {
    const broken: KeyValueStorage = { get: async () => { throw new Error('x'); }, set: async () => { throw new Error('x'); } };
    const s = createSettings(broken);
    await s.load();
    expect(s.getQuickScan()).toBe(false);
    expect(s.getLang()).toBe('hi');
    await s.setQuickScan(true);
    expect(s.getQuickScan()).toBe(true);
  });
});

describe('language setting', () => {
  it('defaults to Hindi, loads and saves the choice, and notifies', async () => {
    const st = memory({ [LANG_KEY]: 'en' });
    const s = createSettings(st);
    expect(s.getLang()).toBe('hi');
    await s.load();
    expect(s.getLang()).toBe('en');
    const seen: string[] = [];
    s.subscribe(() => seen.push(s.getLang()));
    await s.setLang('hi');
    expect(st.data[LANG_KEY]).toBe('hi'); expect(seen).toEqual(['hi']);
  });
});
