import type { PriceSource, ResolvedPrice } from '@wholesaleos/contracts';
import { Prisma } from '@prisma/client';

type Dec = Prisma.Decimal;
export interface PriceCandidate { price: Dec; discountPercent: Dec }
export interface DatedCandidate extends PriceCandidate { validFrom: Date | null; validTo: Date | null }

export interface PriceInputs {
  productId: string;
  customerId: string;
  unitId: string;
  taxRate: Dec;
  /** Default selling price for this product in this unit. */
  defaultPrice: Dec;
  customerProduct?: DatedCandidate | null;
  customerPriceList?: PriceCandidate | null;
  categoryPriceList?: PriceCandidate | null;
  now: Date;
}

const inWindow = (c: DatedCandidate, now: Date) =>
  (!c.validFrom || c.validFrom <= now) && (!c.validTo || c.validTo >= now);

/**
 * LLD §7 hierarchy, first match wins:
 * 1 customer-product negotiated price (within validity window)
 * 2 customer-assigned price list
 * 3 customer-category price list
 * 4 product default price for the unit
 */
export function resolvePrice(i: PriceInputs): ResolvedPrice {
  let chosen: PriceCandidate = { price: i.defaultPrice, discountPercent: new Prisma.Decimal(0) };
  let source: PriceSource = 'DEFAULT';
  if (i.customerProduct && inWindow(i.customerProduct, i.now)) { chosen = i.customerProduct; source = 'CUSTOMER_PRODUCT'; }
  else if (i.customerPriceList) { chosen = i.customerPriceList; source = 'CUSTOMER_PRICE_LIST'; }
  else if (i.categoryPriceList) { chosen = i.categoryPriceList; source = 'CATEGORY_PRICE_LIST'; }
  return {
    productId: i.productId, customerId: i.customerId, unitId: i.unitId,
    unitPrice: chosen.price.toFixed(4),
    discount: chosen.discountPercent.toFixed(4),
    taxRate: i.taxRate.toFixed(4),
    source,
  };
}
