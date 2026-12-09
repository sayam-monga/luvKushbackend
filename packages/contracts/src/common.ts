import { z } from 'zod';

/** Decimal values travel as strings so no client does float math on money (LLD §5.2). */
export const decimalString = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^-?\d+(\.\d{1,4})?$/.test(v), 'Must be a decimal with at most 4 places');

export const positiveDecimal = decimalString.refine((v) => Number(v) > 0, 'Must be greater than 0');
export const nonNegativeDecimal = decimalString.refine((v) => Number(v) >= 0, 'Must be 0 or more');

export const uuid = z.string().uuid();

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  // 100 caps a single page so a mobile client cannot pull an unbounded list
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().min(1).optional(),
});
export type PaginationQuery = z.infer<typeof paginationQuery>;

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export const CLIENT_PLATFORMS = ['web', 'owner-android', 'worker-android', 'other'] as const;
export type ClientPlatform = (typeof CLIENT_PLATFORMS)[number];
