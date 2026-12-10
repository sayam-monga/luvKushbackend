import { z } from 'zod';
import { nonNegativeDecimal, paginationQuery, positiveDecimal, uuid } from './common';

// ───────────── Invoices ─────────────

export const invoiceItemInput = z.object({
  productId: uuid,
  unitId: uuid,
  quantity: positiveDecimal,
  /** Optional manual price. Needs pricing.override if it differs from the resolved price. */
  unitPrice: nonNegativeDecimal.optional(),
  discountPercent: nonNegativeDecimal.refine((v) => Number(v) <= 100, 'Discount cannot exceed 100%').optional(),
});
export type InvoiceItemInput = z.infer<typeof invoiceItemInput>;

export const createInvoiceRequest = z.object({
  customerId: uuid,
  /** Defaults to today (server time, Asia/Kolkata business day). */
  invoiceDate: z.coerce.date().optional(),
  /** Defaults to invoiceDate + customer's payment terms. */
  dueDate: z.coerce.date().optional(),
  items: z.array(invoiceItemInput).min(1).max(200),
  notes: z.string().max(1000).optional(),
  /** true = save and post in one step (deducts stock, creates ledger entry, assigns number). */
  post: z.boolean().default(false),
});
export type CreateInvoiceRequest = z.infer<typeof createInvoiceRequest>;

/** Replaces a DRAFT invoice's contents. Posted invoices are immutable. */
export const updateInvoiceRequest = createInvoiceRequest.omit({ post: true, customerId: true }).extend({ version: z.number().int().min(1) });
export type UpdateInvoiceRequest = z.infer<typeof updateInvoiceRequest>;

export const cancelInvoiceRequest = z.object({ reason: z.string().trim().min(3).max(500) });

export const INVOICE_STATUSES = ['DRAFT', 'POSTED', 'CANCELLED'] as const;
export const PAYMENT_STATUSES = ['UNPAID', 'PARTIAL', 'PAID'] as const;

export const invoiceListQuery = paginationQuery.extend({
  customerId: uuid.optional(),
  status: z.enum(INVOICE_STATUSES).optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  overdueOnly: z.coerce.boolean().default(false),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export interface InvoiceLine {
  id: string;
  productId: string;
  sku: string;
  description: string;
  hsnCode: string | null;
  unitId: string;
  unitCode: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  taxRate: string;
  taxableAmount: string;
  cgst: string;
  sgst: string;
  igst: string;
  lineTotal: string;
  priceSource: string;
}

export interface Invoice {
  id: string;
  /** null while DRAFT; assigned on posting, e.g. "INV/2026-27/00001" */
  number: string | null;
  /** Set when the bill was created from a warehouse order */
  orderId: string | null;
  status: (typeof INVOICE_STATUSES)[number];
  paymentStatus: (typeof PAYMENT_STATUSES)[number];
  customerId: string;
  customer: { name: string; code: string; gstin: string | null; address: string | null; stateCode: string | null };
  seller: { name: string; gstin: string | null; stateCode: string | null };
  invoiceDate: string;
  dueDate: string;
  isInterState: boolean;
  items: InvoiceLine[];
  subtotal: string;        // before discount
  discountTotal: string;
  taxableTotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  roundOff: string;
  grandTotal: string;
  amountPaid: string;
  balanceDue: string;
  notes: string | null;
  cancelReason: string | null;
  postedAt: string | null;
  cancelledAt: string | null;
  version: number;
  /** Non-blocking warnings from posting (none defined currently). */
  warnings: { code: string; message: string }[];
  payments: { paymentId: string; number: string; date: string; method: string; amount: string }[];
}

export interface InvoiceSummary {
  id: string; number: string | null; status: Invoice['status']; paymentStatus: Invoice['paymentStatus'];
  customerId: string; customerName: string; invoiceDate: string; dueDate: string;
  grandTotal: string; amountPaid: string; balanceDue: string; daysOverdue: number;
}

// ───────────── Payments ─────────────

export const PAYMENT_METHODS = ['CASH', 'CHEQUE', 'UPI', 'BANK_TRANSFER', 'OTHER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const recordPaymentRequest = z.object({
  customerId: uuid,
  amount: positiveDecimal,
  method: z.enum(PAYMENT_METHODS),
  paymentDate: z.coerce.date().optional(),
  /** Cheque number / UPI ref / bank ref */
  reference: z.string().trim().max(100).optional(),
  bankName: z.string().trim().max(100).optional(),
  chequeDate: z.coerce.date().optional(),
  notes: z.string().max(1000).optional(),
  /**
   * Explicit allocations. If omitted, the amount is applied to the customer's oldest
   * unpaid invoices first; anything left stays on account as an advance.
   */
  allocations: z.array(z.object({ invoiceId: uuid, amount: positiveDecimal })).optional(),
}).superRefine((v, ctx) => {
  if (v.method === 'CHEQUE' && !v.reference) ctx.addIssue({ code: 'custom', path: ['reference'], message: 'Cheque number is required' });
});
export type RecordPaymentRequest = z.infer<typeof recordPaymentRequest>;

/** Apply an existing payment's unallocated (advance) amount to invoices. */
export const allocatePaymentRequest = z.object({
  allocations: z.array(z.object({ invoiceId: uuid, amount: positiveDecimal })).optional(),
});

export const reversePaymentRequest = z.object({
  reason: z.string().trim().min(3).max(500),
  /** Mark as a bounced cheque (only for CHEQUE payments). */
  bounced: z.boolean().default(false),
});

export const CHEQUE_STATUSES = ['IN_HAND', 'DEPOSITED', 'CLEARED', 'BOUNCED'] as const;
export type ChequeStatus = (typeof CHEQUE_STATUSES)[number];

/** Optional step: cheque taken to the bank. */
export const depositChequeRequest = z.object({ date: z.coerce.date().optional() });
/** Bank confirms the cheque: money moves from Cheques in Hand to Bank. */
export const clearChequeRequest = z.object({ date: z.coerce.date().optional() });

export const paymentListQuery = paginationQuery.extend({
  customerId: uuid.optional(),
  chequeStatus: z.enum(CHEQUE_STATUSES).optional(),
  method: z.enum(PAYMENT_METHODS).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export interface Payment {
  id: string;
  number: string;          // e.g. "RCPT/2026-27/00001"
  customerId: string;
  customerName: string;
  paymentDate: string;
  method: PaymentMethod;
  amount: string;
  allocatedAmount: string;
  unallocatedAmount: string;
  reference: string | null;
  bankName: string | null;
  chequeDate: string | null;
  notes: string | null;
  status: 'RECORDED' | 'REVERSED' | 'BOUNCED';
  /** null for non-cheque payments */
  chequeStatus: ChequeStatus | null;
  depositedOn: string | null;
  clearedOn: string | null;
  reversalReason: string | null;
  allocations: { invoiceId: string; invoiceNumber: string; amount: string }[];
  createdAt: string;
}

// ───────────── Ledger ─────────────

export const openingBalanceRequest = z.object({
  /** Positive = customer owes you; negative = you hold an advance from them. */
  amount: z.string().regex(/^-?\d+(\.\d{1,2})?$/).refine((v) => Number(v) !== 0, 'Amount cannot be zero'),
  asOf: z.coerce.date(),
  notes: z.string().max(500).optional(),
});

export const ledgerQuery = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export interface LedgerEntry {
  date: string;
  type: 'OPENING_BALANCE' | 'INVOICE' | 'INVOICE_CANCELLED' | 'PAYMENT' | 'PAYMENT_REVERSED' | 'ADJUSTMENT';
  documentId: string | null;
  documentNumber: string | null;
  description: string;
  debit: string;    // increases what the customer owes
  credit: string;   // decreases it
  balance: string;  // running; positive = receivable, negative = advance
}

export interface CustomerLedger {
  customer: { id: string; name: string; code: string; phone: string | null; paymentTermsDays: number | null };
  from: string | null;
  to: string | null;
  openingBalance: string;
  entries: LedgerEntry[];
  totalDebit: string;
  totalCredit: string;
  closingBalance: string;
}

export interface CustomerOutstanding {
  customerId: string;
  balance: string;            // ledger balance
  unallocatedCredit: string;  // advances not yet applied to bills
  overdueAmount: string;
  aging: { current: string; d1_30: string; d31_60: string; d61_90: string; d90_plus: string };
  openInvoices: InvoiceSummary[];
}

export interface OutstandingReportRow {
  customerId: string; customerName: string; customerCode: string; phone: string | null;
  balance: string; overdueAmount: string;
  aging: CustomerOutstanding['aging'];
  lastPaymentDate: string | null;
}

export interface DashboardSummary {
  todaySales: string;
  monthSales: string;
  todayCollections: string;
  monthCollections: string;
  /** Sum of what customers owe (customers with advances are NOT netted off). */
  totalReceivable: string;
  /** Sum of advances held from customers. */
  advancesHeld: string;
  overdueReceivable: string;
  invoicesDueToday: number;
  lowStockCount: number;
  chequesInHandAmount: string;
  chequesInHandCount: number;
  recentInvoices: InvoiceSummary[];
  recentPayments: Payment[];
}
