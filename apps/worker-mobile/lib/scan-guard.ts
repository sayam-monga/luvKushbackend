/**
 * Double-scan guard. A QR label held in the camera frame fires onBarcodeScanned many times a second;
 * the same code inside the window is ignored, a different code passes at once.
 */
// 700 ms: long enough that a held label is counted once, short enough that a worker who deliberately
// scans two identical packages one after the other (about a second apart) is still counted twice.
export const SCAN_REPEAT_WINDOW_MS = 700;

export function createScanGuard(windowMs: number = SCAN_REPEAT_WINDOW_MS, now: () => number = Date.now) {
  let last: { code: string; at: number } | null = null;
  return {
    /** True if this scan should be processed. */
    accept(rawCode: string): boolean {
      const code = rawCode.trim();
      if (!code) return false;
      const t = now();
      if (last && last.code === code && t - last.at < windowMs) return false;
      last = { code, at: t };
      return true;
    },
    reset() { last = null; },
  };
}
