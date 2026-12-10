import { createScanGuard } from '../lib/scan-guard';

describe('scan guard (double-scan debounce)', () => {
  it('ignores the same code within 700 ms and accepts it after', () => {
    let t = 1000;
    const g = createScanGuard(700, () => t);
    expect(g.accept('QR-A')).toBe(true);
    t += 100; expect(g.accept('QR-A')).toBe(false);
    t += 599; expect(g.accept('QR-A')).toBe(false); // 699 ms after the first
    t += 2; expect(g.accept('QR-A')).toBe(true);
  });
  it('lets a different code through immediately', () => {
    let t = 0;
    const g = createScanGuard(700, () => t);
    expect(g.accept('A')).toBe(true);
    t += 10; expect(g.accept('B')).toBe(true);
    t += 10; expect(g.accept('A')).toBe(true); // A was replaced by B as "last"
  });
  it('trims, rejects empty, and resets', () => {
    const g = createScanGuard(700, () => 5);
    expect(g.accept('   ')).toBe(false);
    expect(g.accept(' X ')).toBe(true);
    expect(g.accept('X')).toBe(false);
    g.reset();
    expect(g.accept('X')).toBe(true);
  });
});
