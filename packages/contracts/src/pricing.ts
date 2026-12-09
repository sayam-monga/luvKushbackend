import { z } from 'zod';
import { nonNegativeDecimal, uuid } from './common';

const discount = nonNegativeDecimal.refine((v) => Number(v) <= 100, 'Discount cannot exceed 100%');

export const createPriceListRequest = z.object({ name: z.string().trim().min(1).max(100) });
export const upsertPriceListItemsRequest = z.object({
  items: z.array(z.object({ productId: uuid, unitId: uuid, price: nonNegativeDecimal, discountPercent: discount.optional() })).min(1),
});

export const upsertCustomerPricesRequest = z.object({
  items: z.array(z.object({
    productId: uuid,
    unitId: uuid,
    price: nonNegativeDecimal,
    discountPercent: discount.optional(),
    validFrom: z.coerce.date().optional(),
    validTo: z.coerce.date().optional(),
  })).min(1),
});

export const resolvePriceQuery = z.object({ customerId: uuid, productId: uuid, unitId: uuid });

export type PriceSource = 'CUSTOMER_PRODUCT' | 'CUSTOMER_PRICE_LIST' | 'CATEGORY_PRICE_LIST' | 'DEFAULT';

/** LLD §7 */
export interface ResolvedPrice {
  productId: string;
  customerId: string;
  unitId: string;
  unitPrice: string;
  discount: string;
  taxRate: string;
  source: PriceSource;
}
