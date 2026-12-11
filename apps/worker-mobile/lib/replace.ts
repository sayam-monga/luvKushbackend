import type { QrView } from '@wholesaleos/contracts';

/** Pure state for "Sticker damaged?": scan the old sticker, scan a fresh blank one, confirm. */
export type ReplaceStep = 'old' | 'new' | 'confirm' | 'done';
export interface ReplaceState { step: ReplaceStep; old: QrView | null; newCode: string | null; reason: string }

export const REPLACE_REASONS = ['Torn or damaged', 'Wet or smudged', 'Will not scan'] as const;
export const initialReplace: ReplaceState = { step: 'old', old: null, newCode: null, reason: REPLACE_REASONS[0] };

export type ReplaceAction =
  | { type: 'old_ok'; view: QrView }
  | { type: 'new_ok'; code: string }
  | { type: 'set_reason'; reason: string }
  | { type: 'back' }
  | { type: 'done' }
  | { type: 'reset' };

export interface StickerProblem { code: string; title: string; message: string }

/** The sticker being replaced must be on a box: not blank (nothing to move) and not already voided. */
export function checkOldSticker(v: Pick<QrView, 'status' | 'code'>): StickerProblem | null {
  if (v.status === 'BLANK') return { code: 'NOTHING_TO_REPLACE', title: 'Blank sticker', message: 'This sticker is not on a box, so there is nothing to move. Scan the damaged sticker.' };
  if (v.status === 'VOID') return { code: 'QR_ALREADY_VOID', title: 'Already replaced', message: 'This sticker was already voided. Scan the box sticker that is on the box now.' };
  return null;
}

/** The new sticker must be a fresh blank one, and not the same one. */
export function checkNewSticker(v: Pick<QrView, 'status' | 'code'>, oldCode: string): StickerProblem | null {
  if (v.code === oldCode) return { code: 'SAME_STICKER', title: 'Same sticker', message: 'Scan a different, fresh blank sticker.' };
  if (v.status !== 'BLANK') return { code: 'REPLACEMENT_NOT_BLANK', title: 'Sticker already used', message: 'This sticker is already in use. Take a fresh blank one.' };
  return null;
}

export function replaceReducer(s: ReplaceState, a: ReplaceAction): ReplaceState {
  switch (a.type) {
    case 'old_ok': return { ...s, step: 'new', old: a.view, newCode: null };
    case 'new_ok': return s.step === 'new' ? { ...s, step: 'confirm', newCode: a.code } : s;
    case 'set_reason': return { ...s, reason: a.reason };
    case 'back': return s.step === 'confirm' ? { ...s, step: 'new', newCode: null } : s.step === 'new' ? { ...s, step: 'old', old: null } : s;
    case 'done': return { ...s, step: 'done' };
    case 'reset': return initialReplace;
  }
}

export const replaceTitle = (step: ReplaceStep) => (step === 'old' ? 'Scan the damaged sticker' : step === 'new' ? 'Scan a fresh blank sticker' : step === 'confirm' ? 'Replace sticker' : 'Sticker replaced');
