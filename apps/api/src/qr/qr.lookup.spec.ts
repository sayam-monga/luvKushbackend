import { Prisma } from '@prisma/client';
import { qrLookupQuery, scanItemRequest } from '@wholesaleos/contracts';
import { QrService } from './qr.service';

const decimal = (value: number) => new Prisma.Decimal(value);

function setup() {
  const qrCode = { id: 'box-1', code: 'WQ-000001', status: 'ACTIVE', productId: 'product-a', boundBy: null, initialQty: decimal(50), remainingQty: decimal(30) };
  const prisma = {
    qrCode: { findUnique: jest.fn().mockResolvedValue(qrCode) },
    product: { findUnique: jest.fn().mockResolvedValue({
      id: 'product-a', sku: 'A', name: 'Product A', baseUnitId: 'unit-1', units: [
        { conversionFactor: decimal(1), isBase: true, isDefaultPack: false },
        { conversionFactor: decimal(12), isBase: false, isDefaultPack: true },
        { conversionFactor: decimal(50), isBase: false, isDefaultPack: false },
      ],
    }) },
    unit: { findUnique: jest.fn().mockResolvedValue({ code: 'PCS' }) },
    orderItem: { findFirst: jest.fn(), findMany: jest.fn() },
  };
  const service = new QrService(prisma as never, {} as never, {} as never, {} as never);
  const ctx = { tenantId: 'tenant-1' } as never;
  const line = (id: string, productId: string, picked = 0) => ({ id, productId, pickedBase: decimal(picked), baseQuantity: decimal(20) });
  return { service, prisma, ctx, line };
}

describe('QR lookup for a selected order item', () => {
  it('uses the configured pack size instead of choosing the largest sellable unit', async () => {
    const { service, ctx } = setup();

    const result = await service.get(ctx, 'WQ-000001');

    expect(result.usualBoxQty).toBe('12.0000');
  });

  it('falls back to the largest unit when a product has no configured default pack', async () => {
    const { service, prisma, ctx } = setup();
    prisma.product.findUnique.mockResolvedValue({
      id: 'product-a', sku: 'A', name: 'Product A', baseUnitId: 'unit-1', units: [
        { conversionFactor: decimal(1), isBase: true, isDefaultPack: false },
        { conversionFactor: decimal(12), isBase: false, isDefaultPack: false },
        { conversionFactor: decimal(50), isBase: false, isDefaultPack: false },
      ],
    });

    const result = await service.get(ctx, 'WQ-000001');

    expect(result.usualBoxQty).toBe('50.0000');
  });

  it('accepts existing order-only lookups and targets the first open matching line', async () => {
    const { service, prisma, ctx, line } = setup();
    prisma.orderItem.findMany.mockResolvedValue([line('item-a', 'product-a', 20), line('item-b', 'product-a', 5)]);

    const result = await service.get(ctx, 'WQ-000001', 'order-1');

    expect(result.forOrder).toEqual({ itemId: 'item-b', needed: '15.0000', suggested: '15.0000' });
  });

  it('returns the selected open line only when the sticker product matches it', async () => {
    const { service, prisma, ctx, line } = setup();
    prisma.orderItem.findFirst.mockResolvedValue(line('item-b', 'product-a', 5));

    const result = await service.get(ctx, 'WQ-000001', 'order-1', 'item-b');

    expect(prisma.orderItem.findFirst).toHaveBeenCalledWith({ where: { id: 'item-b', tenantId: 'tenant-1', orderId: 'order-1' } });
    expect(result.forOrder).toEqual({ itemId: 'item-b', needed: '15.0000', suggested: '15.0000' });
  });

  it('returns no matching line for a different SKU without changing existing lookup behavior', async () => {
    const { service, prisma, ctx, line } = setup();
    prisma.orderItem.findFirst.mockResolvedValue(line('item-b', 'product-b', 5));

    const result = await service.get(ctx, 'WQ-000001', 'order-1', 'item-b');

    expect(result.forOrder).toBeNull();
  });

  it('validates that selected-line lookup has an order and accepts an optional scan item id', () => {
    expect(qrLookupQuery.safeParse({ itemId: 'item-1' }).success).toBe(false);
    expect(qrLookupQuery.safeParse({ orderId: '00000000-0000-4000-8000-000000000001', itemId: '00000000-0000-4000-8000-000000000002' }).success).toBe(true);
    expect(scanItemRequest.safeParse({ code: 'WQ-000001' }).success).toBe(true);
    expect(scanItemRequest.safeParse({ code: 'WQ-000001', itemId: '00000000-0000-4000-8000-000000000002' }).success).toBe(true);
  });
});
