import { Prisma } from '@prisma/client';
import { ProductsService, productView } from './products.service';

const decimal = (value: number) => new Prisma.Decimal(value);

function baseProduct(units: Array<{ id: string; unitId: string; conversionFactor: Prisma.Decimal; sellingPrice: Prisma.Decimal; isBase: boolean; isDefaultPack: boolean }>) {
  return {
    id: 'product-1', tenantId: 'tenant-1', sku: 'SKU-1', name: 'Product', description: null, categoryId: null, brandId: null,
    baseUnitId: 'pcs', hsnCode: null, taxRate: decimal(0), lowStockThreshold: null, isActive: true, version: 1,
    createdAt: new Date(), updatedAt: new Date(), units, barcodes: [], category: null, brand: null,
  };
}

describe('ProductsService default pack unit', () => {
  it('returns the configured pack marker in product unit views', () => {
    const product = baseProduct([
      { id: 'u1', unitId: 'pcs', conversionFactor: decimal(1), sellingPrice: decimal(2), isBase: true, isDefaultPack: false },
      { id: 'u2', unitId: 'box', conversionFactor: decimal(50), sellingPrice: decimal(90), isBase: false, isDefaultPack: true },
    ]);

    const view = productView(product as never, new Map([['pcs', 'PCS'], ['box', 'BOX']]));

    expect(view.units.find((unit) => unit.unitId === 'box')?.isDefaultPack).toBe(true);
  });

  it('rejects a create payload that marks more than one pack as default', async () => {
    const prisma = { $transaction: jest.fn() };
    const service = new ProductsService(prisma as never, {} as never);

    await expect(service.create({ tenantId: 'tenant-1' } as never, {
      sku: 'SKU-1', name: 'Product', baseUnitId: 'pcs', baseSellingPrice: '2',
      additionalUnits: [
        { unitId: 'box', conversionFactor: '50', sellingPrice: '90', isDefaultPack: true },
        { unitId: 'case', conversionFactor: '500', sellingPrice: '800', isDefaultPack: true },
      ],
      barcodes: [], taxRate: '0',
    })).rejects.toMatchObject({ response: expect.objectContaining({ code: 'MULTIPLE_DEFAULT_PACKS' }) });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('persists the selected pack on create and update while leaving conversion factors unchanged', async () => {
    const current = baseProduct([
      { id: 'u1', unitId: 'pcs', conversionFactor: decimal(1), sellingPrice: decimal(2), isBase: true, isDefaultPack: false },
      { id: 'u2', unitId: 'box', conversionFactor: decimal(50), sellingPrice: decimal(90), isBase: false, isDefaultPack: true },
      { id: 'u3', unitId: 'case', conversionFactor: decimal(500), sellingPrice: decimal(800), isBase: false, isDefaultPack: false },
    ]);
    const after = { ...current, units: current.units.map((unit) => ({ ...unit, isDefaultPack: unit.unitId === 'case' })) };
    const tx = {
      unit: { count: jest.fn().mockResolvedValue(3), findMany: jest.fn().mockResolvedValue([{ id: 'pcs', code: 'PCS' }, { id: 'box', code: 'BOX' }, { id: 'case', code: 'CASE' }]) },
      productCategory: { count: jest.fn() }, brand: { count: jest.fn() }, priceList: { count: jest.fn() }, customerCategory: { count: jest.fn() }, warehouse: { count: jest.fn() },
      product: {
        create: jest.fn().mockResolvedValue(current),
        findFirst: jest.fn().mockResolvedValue(current),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(after),
      },
      productUnit: { deleteMany: jest.fn(), upsert: jest.fn() },
    };
    const prisma = { $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) => callback(tx)) };
    const audit = { record: jest.fn() };
    const service = new ProductsService(prisma as never, audit as never);
    const ctx = { tenantId: 'tenant-1' } as never;
    const createInput = {
      sku: 'SKU-1', name: 'Product', baseUnitId: 'pcs', baseSellingPrice: '2', taxRate: '0', barcodes: [],
      additionalUnits: [
        { unitId: 'box', conversionFactor: '50', sellingPrice: '90', isDefaultPack: true },
        { unitId: 'case', conversionFactor: '500', sellingPrice: '800', isDefaultPack: false },
      ],
    };

    await service.create(ctx, createInput as never);

    const createData = tx.product.create.mock.calls[0][0].data;
    expect(createData.units.create.map((unit: { unitId: string; isDefaultPack?: boolean }) => [unit.unitId, unit.isDefaultPack ?? false])).toEqual([
      ['pcs', false], ['box', true], ['case', false],
    ]);

    await service.update(ctx, 'product-1', {
      version: 1,
      units: [
        { unitId: 'pcs', conversionFactor: '1', sellingPrice: '2', isDefaultPack: false },
        { unitId: 'box', conversionFactor: '50', sellingPrice: '90', isDefaultPack: false },
        { unitId: 'case', conversionFactor: '500', sellingPrice: '800', isDefaultPack: true },
      ],
    } as never);

    expect(tx.productUnit.upsert.mock.calls.map(([arg]) => [arg.where.productId_unitId.unitId, arg.update.isDefaultPack])).toEqual([
      ['pcs', false], ['box', false], ['case', true],
    ]);
    expect(audit.record.mock.calls[1][2].action).toBe('product.updated');
  });
});
