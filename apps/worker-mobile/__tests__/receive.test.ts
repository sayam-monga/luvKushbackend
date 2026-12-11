import { clampBoxQty, initialReceive, isDefaultQty, MAX_BOX_QTY, parseBoxQty, receiveReducer, receiveTotal, usualBoxQty, type ReceiveProduct, type ReceiveState } from '../lib/receive';

const hinge: ReceiveProduct = {
  id: 'p1', sku: 'HNG', name: 'Auto Hinge 35mm', baseUnit: 'PCS',
  units: [{ unitId: 'pcs', unitCode: 'PCS', isBase: true, conversionFactor: '1' }, { unitId: 'box', unitCode: 'BOX', isBase: false, conversionFactor: '50' }, { unitId: 'dz', unitCode: 'DZ', isBase: false, conversionFactor: '12' }],
};
const start = () => receiveReducer(initialReceive, { type: 'select_product', product: hinge });

describe('receive flow state', () => {
  it('usual box is the largest unit conversion, in base units', () => {
    expect(usualBoxQty(hinge)).toBe(50);
    expect(usualBoxQty({ units: [hinge.units[0]] })).toBe(1);
    expect(usualBoxQty({ units: [] })).toBe(1);
    expect(start().defaultQty).toBe(50);
  });
  it('a scanned sticker starts at the usual box and one tap path is flagged', () => {
    const s = receiveReducer(start(), { type: 'scanned', code: 'WQ-000123' });
    expect(s.pending).toEqual({ code: 'WQ-000123', quantity: 50 });
    expect(isDefaultQty(s)).toBe(true);
  });
  it('quantity is adjustable for a part box and stays at least 1', () => {
    let s = receiveReducer(start(), { type: 'scanned', code: 'WQ-000124' });
    s = receiveReducer(s, { type: 'set_quantity', quantity: 25 });
    expect(s.pending?.quantity).toBe(25); expect(isDefaultQty(s)).toBe(false);
    expect(receiveReducer(s, { type: 'set_quantity', quantity: 0 }).pending?.quantity).toBe(1);
    expect(receiveReducer(s, { type: 'set_quantity', quantity: 9e9 }).pending?.quantity).toBe(MAX_BOX_QTY);
  });
  it('bound boxes build the running list and total; the next scan starts at the usual box again', () => {
    let s: ReceiveState = start();
    s = receiveReducer(s, { type: 'scanned', code: 'A' });
    s = receiveReducer(s, { type: 'bound', code: 'A', quantity: 50 });
    s = receiveReducer(s, { type: 'scanned', code: 'B' });
    s = receiveReducer(s, { type: 'set_quantity', quantity: 25 });
    s = receiveReducer(s, { type: 'bound', code: 'B', quantity: 25 });
    expect(s.boxes).toEqual([{ code: 'A', quantity: 50 }, { code: 'B', quantity: 25 }]);
    expect(receiveTotal(s.boxes)).toBe(75);
    expect(s.pending).toBeNull();
    expect(receiveReducer(s, { type: 'scanned', code: 'C' }).pending?.quantity).toBe(50);
  });
  it('the same sticker twice in a session is refused on the phone', () => {
    let s = receiveReducer(start(), { type: 'scanned', code: 'A' });
    s = receiveReducer(s, { type: 'bound', code: 'A', quantity: 50 });
    s = receiveReducer(s, { type: 'scanned', code: 'A' });
    expect(s.pending).toBeNull(); expect(s.notice).toMatch(/already received/);
    expect(s.boxes).toHaveLength(1);
  });
  it('cancel drops the pending box without listing it; scanning with no product is ignored; changing product clears the list', () => {
    let s = receiveReducer(start(), { type: 'scanned', code: 'A' });
    s = receiveReducer(s, { type: 'cancel_pending' });
    expect(s.pending).toBeNull(); expect(s.boxes).toEqual([]);
    expect(receiveReducer(initialReceive, { type: 'scanned', code: 'A' })).toBe(initialReceive);
    const b = receiveReducer(receiveReducer(start(), { type: 'bound', code: 'A', quantity: 5 }), { type: 'select_product', product: hinge });
    expect(b.boxes).toEqual([]);
  });
  it('typed quantity parsing', () => {
    expect(parseBoxQty('')).toBeNull();
    expect(parseBoxQty('2x5')).toBe(25);
    expect(parseBoxQty('0')).toBe(1);
    expect(clampBoxQty(NaN)).toBe(1);
    expect(clampBoxQty(25.9)).toBe(25);
  });
});
