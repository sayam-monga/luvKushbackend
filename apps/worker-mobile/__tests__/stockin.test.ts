import { canConfirmStock, defaultUnitId, initialStockIn, stockInReducer, type StockProduct, type StockInState } from '../lib/stockin';

const hinge: StockProduct = {
  id: 'p1', sku: 'HNG', name: 'Hinge',
  units: [{ unitId: 'pcs', unitCode: 'PCS', isBase: true, conversionFactor: '1' }, { unitId: 'box', unitCode: 'BOX', isBase: false, conversionFactor: '20' }, { unitId: 'ctn', unitCode: 'CTN', isBase: false, conversionFactor: '100' }],
};
const base = () => stockInReducer(initialStockIn, { type: 'select_product', product: hinge });

describe('stock-in counter', () => {
  it('defaults to the largest non-base unit, else base', () => {
    expect(defaultUnitId(hinge)).toBe('ctn');
    expect(defaultUnitId({ ...hinge, units: [hinge.units[0]] })).toBe('pcs');
    expect(base().unitId).toBe('ctn');
  });
  it('each scan of the same product adds one', () => {
    let s: StockInState = base();
    for (let i = 0; i < 3; i++) s = stockInReducer(s, { type: 'scan', productId: 'p1', name: 'Hinge', sku: 'HNG' });
    expect(s.count).toBe(3);
  });
  it('wrong-product guard: warns and does NOT count', () => {
    let s = stockInReducer(base(), { type: 'scan', productId: 'p1', name: 'Hinge', sku: 'HNG' });
    s = stockInReducer(s, { type: 'scan', productId: 'p2', name: 'Handle', sku: 'HDL' });
    expect(s.count).toBe(1);
    expect(s.warning).toEqual({ scannedName: 'Handle', scannedSku: 'HDL' });
    s = stockInReducer(s, { type: 'scan', productId: 'p1', name: 'Hinge', sku: 'HNG' });
    expect(s.count).toBe(2); expect(s.warning).toBeNull();
  });
  it('+/- never goes below zero; undo reverses the last change', () => {
    let s = base();
    s = stockInReducer(s, { type: 'dec' }); expect(s.count).toBe(0);
    s = stockInReducer(s, { type: 'inc' }); s = stockInReducer(s, { type: 'inc' });
    s = stockInReducer(s, { type: 'undo' }); expect(s.count).toBe(1);
    s = stockInReducer(s, { type: 'set_count', count: 10 }); expect(s.count).toBe(10);
    s = stockInReducer(s, { type: 'undo' }); expect(s.count).toBe(1);
  });
  it('typed count is floored and non-negative', () => {
    expect(stockInReducer(base(), { type: 'set_count', count: -4 }).count).toBe(0);
    expect(stockInReducer(base(), { type: 'set_count', count: 7.9 }).count).toBe(7);
  });
  it('changing unit keeps the count; confirm needs product, unit and count > 0', () => {
    let s = stockInReducer(base(), { type: 'inc' });
    s = stockInReducer(s, { type: 'set_unit', unitId: 'box' });
    expect(s.count).toBe(1); expect(canConfirmStock(s)).toBe(true);
    expect(canConfirmStock(base())).toBe(false);
    expect(canConfirmStock(initialStockIn)).toBe(false);
  });
  it('scan without a product is ignored', () => {
    expect(stockInReducer(initialStockIn, { type: 'scan', productId: 'p1', name: 'x', sku: 'y' })).toBe(initialStockIn);
  });
});
