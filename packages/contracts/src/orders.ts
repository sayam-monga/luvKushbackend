import { z } from 'zod';
import { nonNegativeDecimal, paginationQuery, positiveDecimal, uuid } from './common';

export const ORDER_STATUSES = ['PENDING', 'PICKING', 'READY', 'INVOICED', 'CANCELLED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** An order is sent to the warehouse the moment it is created. */
export const createOrderRequest = z.object({
  customerId: uuid,
  items: z.array(z.object({
    productId: uuid,
    unitId: uuid,
    quantity: positiveDecimal,
    /** Optional manual price; needs pricing.override if it differs from the customer's price. */
    unitPrice: nonNegativeDecimal.optional(),
    discountPercent: nonNegativeDecimal.refine((v) => Number(v) <= 100, 'Discount cannot exceed 100%').optional(),
  })).min(1).max(200),
  notes: z.string().max(1000).optional(),
  isUrgent: z.boolean().default(false),
});
export type CreateOrderRequest = z.infer<typeof createOrderRequest>;

/** Scan a package QR/barcode while packing: counts one package (or `quantity`) of that product. */
export const scanItemRequest = z.object({
  code: z.string().trim().min(1).max(100),
  quantity: positiveDecimal.optional(),
  /** When packing a selected line, constrain the scan to that exact order item. */
  itemId: uuid.optional(),
});
export type ScanItemRequest = z.infer<typeof scanItemRequest>;

/** Manual correction of how many were packed for one line (also used to undo a wrong scan). */
export const setPickedRequest = z.object({ quantity: nonNegativeDecimal });
export const reportShortRequest = z.object({ reason: z.string().trim().min(2).max(300) });
export const cancelOrderRequest = z.object({ reason: z.string().trim().min(3).max(500) });
export const invoiceFromOrderRequest = z.object({ post: z.boolean().default(false) });

export const orderListQuery = paginationQuery.extend({
  status: z.enum(ORDER_STATUSES).optional(),
  /** Comma-separated, e.g. "PENDING,PICKING" for the warehouse queue. */
  statuses: z.string().optional(),
  customerId: uuid.optional(),
  /** Only orders this user is packing */
  mine: z.coerce.boolean().default(false),
});

export interface OrderItemView {
  id: string;
  lineNo: number;
  productId: string;
  sku: string;
  description: string;
  unitId: string;
  unitCode: string;
  quantity: string;
  pickedQuantity: string;
  isShort: boolean;
  shortReason: string | null;
  /** Exact figures in the product's base unit (e.g. pieces); packing is judged on these */
  baseQuantity: string;
  pickedBase: string;
  baseUnit: string;
  /** What was taken, box by box. code is null for loose stock packed by count. */
  picks: { id: string; code: string | null; quantity: string }[];
  /** Prices are null for users without pricing access (warehouse workers). */
  unitPrice: string | null;
  discountPercent: string | null;
  lineTotal: string | null;
}

export interface OrderView {
  id: string;
  number: string;
  status: OrderStatus;
  isUrgent: boolean;
  customerId: string;
  /** Name only; contact details and balances are never shown to warehouse roles. */
  customerName: string;
  notes: string | null;
  items: OrderItemView[];
  /** Sum of line totals before tax; null without pricing access. */
  subtotal: string | null;
  itemsPicked: number;
  itemsTotal: number;
  createdBy: { id: string; name: string } | null;
  picker: { id: string; name: string } | null;
  createdAt: string;
  pickingStartedAt: string | null;
  readyAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  invoiceId: string | null;
  version: number;
  events: { type: string; at: string; by: string | null; data: unknown }[];
}

export interface OrderSummary {
  id: string; number: string; status: OrderStatus; isUrgent: boolean; customerName: string;
  itemsTotal: number; itemsPicked: number; subtotal: string | null; createdAt: string; picker: string | null;
  /** Compare with your own user id to know whether you are the packer */
  pickerId: string | null;
}

/** Real-time event names pushed over Socket.IO (clients should refetch; events are hints, not data). */
export const ORDER_EVENTS = ['order.created', 'order.picking_started', 'order.ready', 'order.cancelled', 'order.invoiced', 'order.updated'] as const;
export type OrderEventName = (typeof ORDER_EVENTS)[number];

export interface RealtimeOrderEvent {
  event: OrderEventName;
  orderId: string;
  number: string;
  customerName: string;
  status: OrderStatus;
  isUrgent: boolean;
  itemCount: number;
}

export const registerDeviceRequest = z.object({
  /** Expo push token, e.g. ExponentPushToken[xxxx] */
  pushToken: z.string().trim().min(10).max(300),
  platform: z.enum(['ios', 'android']),
});
export const unregisterDeviceRequest = z.object({ pushToken: z.string().trim().min(10).max(300) });
