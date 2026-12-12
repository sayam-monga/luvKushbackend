/** Pure helpers for the sticker (serialised stock) screens. No React Native imports so jest can run them anywhere. */
import type { QrStatus, StickerReconciliationRow } from '@wholesaleos/contracts';
import { ApiError, errorMessage } from './api/errors';
import { num, qty } from './format';

/** Quantities have at most 4 decimals on the server; rounding here stops 0.1 + 0.2 style drift in running totals. */
const DECIMALS = 10_000;
export const round4 = (n: number) => Math.round(n * DECIMALS) / DECIMALS;

/**
 * Printed stickers carry a code like WQ-000123, but a scanner may hand back a URL or text around it.
 * Pull the WQ- code out when present, otherwise return the trimmed input untouched.
 */
export function parseStickerCode(raw: string): string {
  const t = raw.trim();
  const m = /WQ-\d+/i.exec(t);
  return m ? m[0].toUpperCase() : t;
}

export function looksLikeSticker(raw: string): boolean {
  return /WQ-\d+/i.test(raw);
}

export const STATUS_LABEL: Record<QrStatus, string> = { BLANK: 'Blank', ACTIVE: 'In stock', EMPTY: 'Empty', VOID: 'Void' };
export const STATUS_TONE: Record<QrStatus, 'gray' | 'green' | 'amber' | 'red'> = { BLANK: 'gray', ACTIVE: 'green', EMPTY: 'amber', VOID: 'red' };

export type LabelMode = 'TAG_EXISTING' | 'RECEIVE';
/** Receiving is the safe default because it clearly represents newly arrived goods. */
export function initialLabelMode(mode: string | undefined, canTagExisting: boolean): LabelMode {
  return mode === 'TAG_EXISTING' && canTagExisting ? 'TAG_EXISTING' : 'RECEIVE';
}

export const BIND_MODE_LABEL: Record<string, string> = {
  RECEIVE: 'Received as new stock',
  TAG_EXISTING: 'Labelled existing stock',
  REPLACEMENT: 'Replaced a lost sticker',
};

// ───────────── take quantity (packing from a box) ─────────────

/** The most that can be taken from a box for a line: the lesser of what is in the box and what the order still needs. */
export function takeLimit(remainingInBox: string | number, stillNeeded: string | number | null | undefined): number {
  const box = num(remainingInBox);
  if (stillNeeded === null || stillNeeded === undefined) return box;
  return Math.max(0, Math.min(box, num(stillNeeded)));
}

export interface Clamped { value: number | null; capped: boolean }

/** Reads what the owner typed. Empty, zero, negative or non-numeric gives null; above the limit is clamped and flagged. */
export function clampQuantity(raw: string, max: number): Clamped {
  const n = Number(raw.replace(/,/g, '').trim());
  if (!raw.trim() || !Number.isFinite(n) || n <= 0 || max <= 0) return { value: null, capped: false };
  if (n > max) return { value: round4(max), capped: true };
  return { value: round4(n), capped: false };
}

/** Starting value for the "Take" field: the server suggestion, never more than the limit. */
export function initialTake(suggested: string | null | undefined, limit: number): string {
  const s = suggested === null || suggested === undefined ? limit : num(suggested);
  return String(round4(Math.max(0, Math.min(s, limit))));
}

/** "Took 15, 35 left" */
export function tookMessage(taken: string, remainingInBox: string, unit: string): string {
  return `Took ${qty(taken)} ${unit}, ${qty(remainingInBox)} left`;
}

// ───────────── labelling existing stock ─────────────

/** Use the configured receiving pack, falling back to the largest non-base unit for legacy products. */
export function usualBoxFromUnits(units: { conversionFactor: string; isBase?: boolean; isDefaultPack?: boolean }[]): number {
  const selected = units.find((u) => !u.isBase && u.isDefaultPack);
  if (selected) return num(selected.conversionFactor);
  const best = units.filter((u) => !u.isBase).reduce((m, u) => Math.max(m, num(u.conversionFactor)), 0);
  return best > 0 ? best : 1;
}

/** Still to label after this session's stickers. Never negative: a recount elsewhere cannot make it dip below zero. */
export function remainingToLabel(unlabelledAtStart: number, labelled: { quantity: string | number }[]): number {
  const used = labelled.reduce((sum, l) => sum + num(l.quantity), 0);
  return Math.max(0, round4(unlabelledAtStart - used));
}

/** Prefill for a box: the usual box, but no more than is left to label (RECEIVE has no cap). */
export function defaultBoxQuantity(usualBox: number, remaining: number | null): number {
  return remaining === null ? usualBox : Math.min(usualBox, remaining);
}

/** Progress for a planned receive batch; only confirmed stickers count toward the target. */
export function plannedBoxProgress(planned: number, confirmed: number): { target: number; completed: number; done: boolean } {
  const target = Number.isInteger(planned) && planned > 0 ? planned : 0;
  const completed = Math.min(target, Math.max(0, Math.floor(confirmed)));
  return { target, completed, done: target > 0 && completed >= target };
}

// ───────────── reconciliation ─────────────

export interface ReconRowView {
  physical: string;
  labelled: string;
  inOrders: string;
  toLabel: string;
  done: boolean;
  /** Short line for the list: "120 PCS in stock · 70 labelled" */
  summary: string;
}

export function reconRowView(r: StickerReconciliationRow): ReconRowView {
  const u = r.baseUnit;
  const toLabel = num(r.unstickered);
  return {
    physical: `${qty(r.physical)} ${u}`,
    labelled: `${qty(r.stickered)} ${u}`,
    inOrders: `${qty(r.inOpenOrders)} ${u}`,
    toLabel: `${qty(r.unstickered)} ${u}`,
    done: toLabel <= 0,
    summary: `${qty(r.physical)} ${u} in stock · ${qty(r.stickered)} labelled${num(r.inOpenOrders) > 0 ? ` · ${qty(r.inOpenOrders)} in orders` : ''}`,
  };
}

// ───────────── correcting a box ─────────────

/** What a corrected count does to stock: "Stock will go down by 5 PCS (50 to 45)". */
export function adjustEffect(current: string, next: number, unit: string): string {
  const cur = num(current);
  const diff = round4(next - cur);
  if (diff === 0) return 'No change to stock.';
  return `Stock will go ${diff > 0 ? 'up' : 'down'} by ${qty(Math.abs(diff))} ${unit} (${qty(cur)} to ${qty(next)}).`;
}

// ───────────── error copy ─────────────

const STICKER_ERRORS: Record<string, (b: Record<string, unknown>) => string> = {
  QR_ALREADY_USED: () => 'This sticker is already on a box. Take a fresh blank sticker.',
  UNKNOWN_QR: () => 'This sticker is not registered. Use stickers printed from the QR sheets page.',
  UNKNOWN_CODE: () => 'This code is not a sticker or a product.',
  TAG_EXCEEDS_STOCK: (b) => `Only ${qty(b.unstickered as string)} are in stock without a sticker. Lower the quantity.`,
  WRONG_ITEM: () => 'This box holds a different product than the order needs.',
  QR_NOT_BOUND: () => 'This sticker is blank. Receive or label the stock first.',
  QR_VOID: () => 'This sticker was voided. Scan its replacement.',
  QR_EMPTY: () => 'This box is empty.',
  STICKER_SHORT: (b) => `Only ${qty(b.remaining as string)} left in this box. Take less, or scan another box.`,
  OVER_PICK: (b) => (b.remaining !== undefined ? `The order needs only ${qty(b.remaining as string)} more. Take less.` : 'That is more than the order needs.'),
  ALREADY_COMPLETE: () => 'This item is already fully packed.',
  NEEDS_STICKER: (b) => `Only ${qty(b.looseAvailable as string)} can be packed without a sticker. Scan the box sticker.`,
  QR_ALREADY_VOID: () => 'This sticker is already void.',
  QR_NOT_ADJUSTABLE: () => 'Only a sticker linked to a product can be corrected.',
  NOTHING_TO_REPLACE: () => 'A blank sticker has nothing to move. Just discard it.',
  REPLACEMENT_NOT_BLANK: () => 'The replacement sticker is already in use. Use a blank one.',
  PICK_NOT_FOUND: () => 'That scan is no longer on this order. Pull down to refresh.',
};

export function isStickerErrorCode(code: string) { return code in STICKER_ERRORS; }

/** Friendly sentence for any error from the sticker and packing endpoints; falls back to the shared mapping. */
export function stickerError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'PERMISSION_DENIED') return 'Only the owner or a manager can do this.';
    const f = STICKER_ERRORS[e.code];
    if (f) return f(e.body as Record<string, unknown>);
  }
  return errorMessage(e);
}

// ───────────── scanning a box for an order ─────────────

export interface BoxLike { status: QrStatus; productId: string | null }
export interface LineLike { productId: string; pickedBase: string; baseQuantity: string }

/**
 * Checks a looked-up box against the order before asking how many to take, using the same codes the
 * server would return so the owner sees one consistent message. Returns null when the box can be used.
 */
export function boxProblem(box: BoxLike, lines: LineLike[]): string | null {
  if (box.status === 'BLANK') return 'QR_NOT_BOUND';
  if (box.status === 'VOID') return 'QR_VOID';
  if (box.status === 'EMPTY') return 'QR_EMPTY';
  const mine = lines.filter((l) => l.productId === box.productId);
  if (!mine.length) return 'WRONG_ITEM';
  if (!mine.some((l) => num(l.pickedBase) < num(l.baseQuantity))) return 'ALREADY_COMPLETE';
  return null;
}

/** Message for a code returned by boxProblem. */
export function problemMessage(code: string): string {
  return (STICKER_ERRORS[code] ?? (() => 'This box cannot be used here.'))({});
}
