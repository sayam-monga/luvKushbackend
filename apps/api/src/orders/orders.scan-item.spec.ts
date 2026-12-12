import { Prisma } from '@prisma/client';
import { OrdersService } from './orders.service';

const decimal = (value: number) => new Prisma.Decimal(value);

function setup() {
  const userId = 'worker-1';
  const item = (id: string, productId: string) => ({
    id, lineNo: 1, tenantId: 'tenant-1', orderId: 'order-1', productId, sku: productId.toUpperCase(), description: productId,
    unitId: 'unit-1', unitCode: 'PCS', quantity: decimal(10), pickedQuantity: decimal(0), baseQuantity: decimal(10), pickedBase: decimal(0),
    isShort: false, shortReason: null, unitPrice: decimal(1), discountPercent: decimal(0), picks: [],
  });
  const order = {
    id: 'order-1', tenantId: 'tenant-1', number: 'W-1', status: 'PICKING', isUrgent: false, customerId: 'customer-1',
    warehouseId: 'warehouse-1', pickerId: userId, createdBy: null, notes: null, items: [item('item-a', 'product-a'), item('item-a2', 'product-a'), item('item-b', 'product-b')],
    events: [], createdAt: new Date(), pickingStartedAt: new Date(), readyAt: null, cancelledAt: null, cancelReason: null, invoiceId: null, version: 1,
  };
  const tx = {
    $queryRaw: jest.fn(),
    order: { findFirst: jest.fn().mockResolvedValue(order) },
    product: { findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'product-a', sku: 'PRODUCT-A', name: 'Product A' }) },
    qrCode: { update: jest.fn() },
    orderItemPick: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
    orderItem: { update: jest.fn() },
  };
  const prisma = {
    $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) => callback(tx)),
    customer: { findUnique: jest.fn().mockResolvedValue({ name: 'Customer' }) },
    user: { findUnique: jest.fn().mockResolvedValue({ name: 'Worker' }), findMany: jest.fn().mockResolvedValue([]) },
    product: { findMany: jest.fn().mockResolvedValue([{ id: 'product-a', baseUnitId: 'unit-1' }, { id: 'product-b', baseUnitId: 'unit-1' }]) },
    unit: { findMany: jest.fn().mockResolvedValue([{ id: 'unit-1', code: 'PCS' }]) },
  };
  const qr = { lockCode: jest.fn().mockResolvedValue({ id: 'box-1', code: 'WQ-000001', status: 'ACTIVE', productId: 'product-a', remainingQty: decimal(10) }) };
  const notifications = { orderEvent: jest.fn() };
  const service = new OrdersService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never, notifications as never, qr as never);
  const ctx = { userId, tenantId: 'tenant-1', permissions: new Set<string>() } as never;
  return { service, ctx, tx, qr };
}

describe('OrdersService.scan selected item', () => {
  it('rejects a sticker for another SKU on the same order before changing stock or picks', async () => {
    const { service, ctx, tx } = setup();

    await expect(service.scan(ctx, 'order-1', { code: 'WQ-000001', itemId: 'item-b' })).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'WRONG_ITEM' }),
    });

    expect(tx.qrCode.update).not.toHaveBeenCalled();
    expect(tx.orderItemPick.create).not.toHaveBeenCalled();
  });

  it('records a matching sticker pick against the selected line when the SKU has multiple lines', async () => {
    const { service, ctx, tx } = setup();

    await service.scan(ctx, 'order-1', { code: 'WQ-000001', itemId: 'item-a2' });

    expect(tx.orderItemPick.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ orderItemId: 'item-a2', qrCodeId: 'box-1', quantity: decimal(10) }),
    }));
  });
});
