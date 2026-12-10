import type { Product } from '../lib/api/types';
import { addOrIncrement, buildItems, newLine } from '../lib/invoice-lines';

const product = (id: string): Product => ({
  id, sku: `SKU-${id}`, name: `Product ${id}`, description: null, category: null, brand: null, hsnCode: null, taxRate: '18',
  lowStockThreshold: null, baseUnitId: 'u-pcs', isActive: true, version: 1, updatedAt: '', barcodes: [],
  units: [
    { unitId: 'u-pcs', unitCode: 'PCS', conversionFactor: '1.0000', sellingPrice: '25.0000', isBase: true },
    { unitId: 'u-box', unitCode: 'BOX', conversionFactor: '12.0000', sellingPrice: '280.0000', isBase: false },
  ],
});

describe('invoice lines', () => {
  it('starts a line in the base unit at the product price', () => {
    const l = newLine(product('a'));
    expect(l).toMatchObject({ unitId: 'u-pcs', quantity: '1', unitPrice: '25', priceEdited: false });
  });

  it('scanning the same product again adds one to the quantity', () => {
    let lines = addOrIncrement([], product('a'));
    lines = addOrIncrement(lines, product('a'));
    lines = addOrIncrement(lines, product('b'));
    expect(lines).toHaveLength(2);
    expect(lines[0].quantity).toBe('2');
    expect(lines[1].quantity).toBe('1');
  });

  it('only sends overrides the user actually made', () => {
    const untouched = { ...newLine(product('a')), resolvedPrice: '25.0000', resolvedDiscount: '0.0000' };
    const edited = { ...newLine(product('b')), unitPrice: '20', resolvedPrice: '25.0000', resolvedDiscount: '0.0000', priceEdited: true };
    const { items, errors } = buildItems([untouched, edited]);
    expect(errors).toEqual({});
    expect(items[0]).toEqual({ productId: 'a', unitId: 'u-pcs', quantity: '1' });
    expect(items[1]).toEqual({ productId: 'b', unitId: 'u-pcs', quantity: '1', unitPrice: '20' });
  });

  it('does not send an edited field that equals the list value', () => {
    const l = { ...newLine(product('a')), unitPrice: '25.00', resolvedPrice: '25.0000', resolvedDiscount: '0', priceEdited: true };
    expect(buildItems([l]).items[0]).not.toHaveProperty('unitPrice');
  });

  it('flags bad quantity, rate and discount per line', () => {
    const bad = (patch: object) => buildItems([{ ...newLine(product('a')), ...patch }]).errors[0];
    expect(bad({ quantity: '0' })).toMatch(/quantity/);
    expect(bad({ quantity: '' })).toMatch(/quantity/);
    expect(bad({ unitPrice: '' })).toMatch(/rate/);
    expect(bad({ discountPercent: '150' })).toMatch(/Discount/);
    expect(bad({})).toBeUndefined();
  });
});
