import { Prisma } from '@prisma/client';
import { resolvePrice } from './resolve';

const d = (v: string | number) => new Prisma.Decimal(v);
const base = { productId: 'p', customerId: 'c', unitId: 'u', taxRate: d(18), defaultPrice: d(12), now: new Date('2026-06-01') };

describe('resolvePrice hierarchy (LLD §7)', () => {
  it('falls back to the product default price', () => {
    expect(resolvePrice(base)).toMatchObject({ unitPrice: '12.0000', discount: '0.0000', taxRate: '18.0000', source: 'DEFAULT' });
  });
  it('category price list beats default', () => {
    expect(resolvePrice({ ...base, categoryPriceList: { price: d(11), discountPercent: d(0) } }).source).toBe('CATEGORY_PRICE_LIST');
  });
  it('customer price list beats category list', () => {
    const r = resolvePrice({ ...base, customerPriceList: { price: d(10.5), discountPercent: d(2) }, categoryPriceList: { price: d(11), discountPercent: d(0) } });
    expect(r).toMatchObject({ unitPrice: '10.5000', discount: '2.0000', source: 'CUSTOMER_PRICE_LIST' });
  });
  it('negotiated customer-product price beats everything', () => {
    const r = resolvePrice({
      ...base,
      customerProduct: { price: d(9), discountPercent: d(0), validFrom: null, validTo: null },
      customerPriceList: { price: d(10.5), discountPercent: d(0) },
    });
    expect(r).toMatchObject({ unitPrice: '9.0000', source: 'CUSTOMER_PRODUCT' });
  });
  it('ignores a negotiated price outside its validity window', () => {
    const r = resolvePrice({
      ...base,
      customerProduct: { price: d(9), discountPercent: d(0), validFrom: null, validTo: new Date('2026-05-31') },
      customerPriceList: { price: d(10.5), discountPercent: d(0) },
    });
    expect(r.source).toBe('CUSTOMER_PRICE_LIST');
    const future = resolvePrice({ ...base, customerProduct: { price: d(9), discountPercent: d(0), validFrom: new Date('2026-07-01'), validTo: null } });
    expect(future.source).toBe('DEFAULT');
  });
  it('keeps 4-decimal precision without float drift', () => {
    expect(resolvePrice({ ...base, defaultPrice: d('0.1').add(d('0.2')) }).unitPrice).toBe('0.3000');
  });
});
