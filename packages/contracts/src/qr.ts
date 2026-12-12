import { z } from 'zod';
import { nonNegativeDecimal, paginationQuery, positiveDecimal, uuid } from './common';

/** Add both identifiers when looking up a sticker for one selected order line. */
export const qrLookupQuery = z.object({ orderId: uuid.optional(), itemId: uuid.optional() }).superRefine((query, ctx) => {
  if (query.itemId && !query.orderId) {
    ctx.addIssue({ code: 'custom', path: ['orderId'], message: 'Order ID is required when selecting an order item' });
  }
});

/**
 * Serialised stock: every sticker is one box. Quantities on stickers are always in the product's
 * BASE unit (e.g. pieces), so a box of 50 is "50 PCS" whatever unit the product is sold in.
 */
export const QR_STATUSES = ['BLANK', 'ACTIVE', 'EMPTY', 'VOID'] as const;
export type QrStatus = (typeof QR_STATUSES)[number];

/** Registers a run of blank stickers with sequential codes, then print them from the QR sheets page. */
export const createQrBatchRequest = z.object({
  // One A4 page of 15 mm stickers holds 120; 2000 is about 17 pages, enough for a big delivery without a huge request
  count: z.number().int().min(1).max(2000),
});

/**
 * RECEIVE: new goods arrived, stock goes up by `quantity`.
 * TAG_EXISTING: label a box that is already counted in stock (no stock change); owner/manager only.
 */
export const BIND_MODES = ['RECEIVE', 'TAG_EXISTING'] as const;
export const bindQrRequest = z.object({
  productId: uuid,
  /** Base units in this box, e.g. 50, or 25 for a part box */
  quantity: positiveDecimal,
  mode: z.enum(BIND_MODES).default('RECEIVE'),
});
export type BindQrRequest = z.infer<typeof bindQrRequest>;

/** Lost or damaged sticker. With replaceWithCode the remaining quantity moves to the new blank sticker. */
export const voidQrRequest = z.object({
  reason: z.string().trim().min(2).max(300),
  replaceWithCode: z.string().trim().min(1).max(100).optional(),
});

/** Correct the quantity left in a box after a physical count. Writes a stock adjustment for the difference. */
export const adjustQrRequest = z.object({
  quantity: nonNegativeDecimal,
  reason: z.string().trim().min(2).max(300),
});

export const qrListQuery = paginationQuery.extend({
  productId: uuid.optional(),
  status: z.enum(QR_STATUSES).optional(),
  batchId: uuid.optional(),
});

export interface QrView {
  id: string;
  code: string;
  status: QrStatus;
  productId: string | null;
  sku: string | null;
  productName: string | null;
  baseUnit: string | null;
  /** The usual box size for this product (largest unit's conversion), used as the receiving default */
  usualBoxQty: string | null;
  initialQty: string;
  remainingQty: string;
  boundAt: string | null;
  boundByName: string | null;
  bindMode: string | null;
  voidReason: string | null;
  replacedBy: string | null;
  /** Present when the lookup was made for an order being packed */
  forOrder?: { itemId: string; needed: string; suggested: string } | null;
}

export interface QrBatchView { id: string; number: number; count: number; firstCode: string; lastCode: string; createdAt: string; createdByName: string | null }

export interface StickerReconciliationRow {
  productId: string;
  sku: string;
  productName: string;
  baseUnit: string;
  /** Total in stock according to the stock ledger */
  physical: string;
  /** Quantity sitting in boxes that have a sticker */
  stickered: string;
  /** Taken from boxes or loose stock for orders not yet billed */
  inOpenOrders: string;
  /** In stock but without a sticker yet: the amount still to label */
  unstickered: string;
}
