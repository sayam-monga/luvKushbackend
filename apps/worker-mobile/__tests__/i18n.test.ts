import { __tables, errorTitle, LANGS, parseLang, translate } from '../lib/i18n';

describe('i18n', () => {
  it('has every key in every language, none empty', () => {
    const keys = Object.keys(__tables.en);
    for (const lang of LANGS) {
      expect(Object.keys(__tables[lang]).sort()).toEqual([...keys].sort());
      for (const k of keys) expect((__tables[lang] as Record<string, string>)[k].trim().length).toBeGreaterThan(0);
    }
  });
  it('keeps the same placeholders in every language', () => {
    const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const k of Object.keys(__tables.en) as (keyof typeof __tables.en)[]) expect(holes(__tables.hi[k])).toBe(holes(__tables.en[k]));
  });
  it('fills placeholders and falls back to Hindi by default', () => {
    expect(translate('en', 'home.waiting', { n: 3 })).toBe('3 waiting');
    expect(translate('hi', 'receive.received', { n: 2, m: 5 })).toBe('2 / 5 डिब्बे');
    expect(parseLang(null)).toBe('hi');
    expect(parseLang('en')).toBe('en');
    expect(parseLang('fr')).toBe('hi');
  });
  it('gives a short title for known scan errors and a plain one otherwise', () => {
    expect(errorTitle('en', 'WRONG_ITEM')).toBe('Wrong item');
    expect(errorTitle('hi', 'QR_EMPTY')).toBe('डिब्बा खाली है');
    expect(errorTitle('en', 'SOMETHING_NEW')).toBe('Problem');
  });
});
