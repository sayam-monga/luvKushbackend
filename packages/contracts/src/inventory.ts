import { z } from 'zod';
import { decimalString, paginationQuery, uuid } from './common';

/** Manual stock operations a user may submit. Reservation/dispatch types are system-only. */
export const MANUAL_STOCK_OPERATIONS = ['OPENING', 'ADJUSTMENT', 'DAMAGE', 'LOSS', 'STOCK_ADD'] as const;

export const STOCK_MOVEMENT_TYPES = [
  ...MANUAL_STOCK_OPERATIONS,
  'PURCHASE_RECEIPT', 'SALES_DISPATCH', 'SALES_RETURN', 'PURCHASE_RETURN', 'TRANSFER_IN', 'TRANSFER_OUT',
] as const;
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

export const stockAdjustmentRequest = z.object({
  warehouseId: uuid.optional(),
  productId: uuid,
  unitId: uuid,
  operation: z.enum(MANUAL_STOCK_OPERATIONS),
  /** Signed for ADJUSTMENT; always positive for the others (direction implied by operation). */
  quantity: decimalString.refine((v) => Number(v) !== 0, 'Quantity cannot be zero'),
  reason: z.string().trim().max(500).optional(),
});
export type StockAdjustmentRequest = z.infer<typeof stockAdjustmentRequest>;

export const stockQuery = paginationQuery.extend({
  warehouseId: uuid.optional(),
  lowStockOnly: z.coerce.boolean().default(false),
});

export const movementQuery = paginationQuery.extend({
  warehouseId: uuid.optional(),
  productId: uuid.optional(),
  type: z.enum(STOCK_MOVEMENT_TYPES).optional(),
});

export interface StockRow {
  productId: string;
  sku: string;
  productName: string;
  warehouseId: string;
  baseUnit: string;
  physicalQty: string;
  reservedQty: string;
  availableQty: string;
  lowStockThreshold: string | null;
  isLowStock: boolean;
}
