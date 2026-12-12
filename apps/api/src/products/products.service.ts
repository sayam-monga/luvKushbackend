import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { CreateProductRequest, UpdateProductRequest } from '@wholesaleos/contracts';
import { AuditService } from '../audit/audit.service';
import { RequestContext } from '../common/context';
import { dec, s4 } from '../common/decimal';
import { StaleVersionException } from '../common/errors';
import { assertTenantRefs } from '../common/tenant';
import { PrismaService, Tx } from '../prisma/prisma.service';

const include = { units: true, barcodes: true, category: true, brand: true } satisfies Prisma.ProductInclude;
type Full = Prisma.ProductGetPayload<{ include: typeof include }>;

/** `canSeePrices` false (warehouse roles) blanks every selling price at the source. */
export function productView(p: Full, unitCodes: Map<string, string>, canSeePrices = true) {
  return {
    id: p.id, sku: p.sku, name: p.name, description: p.description,
    category: p.category ? { id: p.category.id, name: p.category.name } : null,
    brand: p.brand ? { id: p.brand.id, name: p.brand.name } : null,
    hsnCode: p.hsnCode, taxRate: s4(p.taxRate), lowStockThreshold: s4(p.lowStockThreshold),
    baseUnitId: p.baseUnitId, isActive: p.isActive, version: p.version, updatedAt: p.updatedAt,
    units: p.units
      .sort((a, b) => a.conversionFactor.comparedTo(b.conversionFactor))
      .map((u) => ({ unitId: u.unitId, unitCode: unitCodes.get(u.unitId) ?? null, conversionFactor: s4(u.conversionFactor), sellingPrice: canSeePrices ? s4(u.sellingPrice) : null, isBase: u.isBase, isDefaultPack: u.isDefaultPack })),
    barcodes: p.barcodes.map((b) => b.code),
  };
}

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private async unitCodes(tenantId: string) {
    const units = await this.prisma.unit.findMany({ where: { tenantId }, select: { id: true, code: true } });
    return new Map(units.map((u) => [u.id, u.code]));
  }

  async list(tenantId: string, q: { page: number; pageSize: number; search?: string; categoryId?: string; brandId?: string; includeInactive: boolean }, canSeePrices = true) {
    const where: Prisma.ProductWhereInput = {
      tenantId,
      categoryId: q.categoryId,
      brandId: q.brandId,
      ...(q.includeInactive ? {} : { isActive: true }),
      ...(q.search ? { OR: [
        { name: { contains: q.search, mode: 'insensitive' } },
        { sku: { contains: q.search, mode: 'insensitive' } },
        { barcodes: { some: { code: q.search } } },
      ] } : {}),
    };
    const [items, total, codes] = await Promise.all([
      this.prisma.product.findMany({ where, include, orderBy: { name: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.product.count({ where }),
      this.unitCodes(tenantId),
    ]);
    return { items: items.map((p) => productView(p, codes, canSeePrices)), page: q.page, pageSize: q.pageSize, total };
  }

  async get(tenantId: string, id: string, canSeePrices = true) {
    const p = await this.prisma.product.findFirst({ where: { tenantId, id }, include });
    if (!p) throw new NotFoundException('Product not found');
    return productView(p, await this.unitCodes(tenantId), canSeePrices);
  }

  /** QR/barcode scan lookup. QR codes identify the SKU only, never stock (LLD §6). */
  async byCode(tenantId: string, code: string, canSeePrices = true) {
    const p = await this.prisma.product.findFirst({
      where: { tenantId, OR: [{ barcodes: { some: { code } } }, { sku: code.toUpperCase() }] },
      include,
    });
    if (!p) throw new NotFoundException({ code: 'UNKNOWN_CODE', message: 'No product matches this code' });
    return productView(p, await this.unitCodes(tenantId), canSeePrices);
  }

  async create(ctx: RequestContext, input: CreateProductRequest) {
    const extraUnitIds = input.additionalUnits.map((u) => u.unitId);
    if (extraUnitIds.includes(input.baseUnitId) || new Set(extraUnitIds).size !== extraUnitIds.length) {
      throw new BadRequestException({ code: 'DUPLICATE_UNIT', message: 'Each unit may appear once, and the base unit cannot be repeated' });
    }
    if (input.additionalUnits.filter((u) => u.isDefaultPack).length > 1) {
      throw new BadRequestException({ code: 'MULTIPLE_DEFAULT_PACKS', message: 'Choose only one default pack unit' });
    }
    return this.prisma.$transaction(async (tx) => {
      await assertTenantRefs(tx, ctx.tenantId, { units: [input.baseUnitId, ...extraUnitIds], categoryId: input.categoryId, brandId: input.brandId });
      const p = await tx.product.create({
        data: {
          tenantId: ctx.tenantId, sku: input.sku, name: input.name, description: input.description,
          categoryId: input.categoryId, brandId: input.brandId, hsnCode: input.hsnCode,
          taxRate: dec(input.taxRate), baseUnitId: input.baseUnitId,
          lowStockThreshold: input.lowStockThreshold ? dec(input.lowStockThreshold) : null,
          units: { create: [
            { tenantId: ctx.tenantId, unitId: input.baseUnitId, conversionFactor: dec(1), sellingPrice: dec(input.baseSellingPrice), isBase: true },
            ...input.additionalUnits.map((u) => ({ tenantId: ctx.tenantId, unitId: u.unitId, conversionFactor: dec(u.conversionFactor), sellingPrice: dec(u.sellingPrice), isDefaultPack: u.isDefaultPack ?? false })),
          ] },
          barcodes: { create: [...new Set(input.barcodes)].map((code) => ({ tenantId: ctx.tenantId, code })) },
        },
        include,
      });
      const view = productView(p, await this.unitCodesTx(tx, ctx.tenantId));
      await this.audit.record(tx, ctx, { action: 'product.created', entityType: 'product', entityId: p.id, after: view });
      return view;
    });
  }

  async update(ctx: RequestContext, id: string, input: UpdateProductRequest) {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.product.findFirst({ where: { tenantId: ctx.tenantId, id }, include });
      if (!current) throw new NotFoundException('Product not found');
      if (current.version !== input.version) throw new StaleVersionException('Product', current.version);
      const codes = await this.unitCodesTx(tx, ctx.tenantId);
      const before = productView(current, codes);
      await assertTenantRefs(tx, ctx.tenantId, { categoryId: input.categoryId, brandId: input.brandId, units: input.units?.map((u) => u.unitId) });

      // Version-guarded write: if another request committed in between, zero rows match.
      const bumped = await tx.product.updateMany({
        where: { id, tenantId: ctx.tenantId, version: input.version },
        data: {
          name: input.name, description: input.description, categoryId: input.categoryId, brandId: input.brandId,
          hsnCode: input.hsnCode, isActive: input.isActive,
          taxRate: input.taxRate !== undefined ? dec(input.taxRate) : undefined,
          lowStockThreshold: input.lowStockThreshold === undefined ? undefined : input.lowStockThreshold === null ? null : dec(input.lowStockThreshold),
          version: { increment: 1 },
        },
      });
      if (bumped.count !== 1) throw new StaleVersionException('Product', current.version + 1);

      if (input.units) {
        const baseInPayload = input.units.find((u) => u.unitId === current.baseUnitId);
        if (!baseInPayload || !dec(baseInPayload.conversionFactor).equals(1)) {
          throw new BadRequestException({ code: 'BASE_UNIT_REQUIRED', message: 'Units must include the base unit with conversion factor 1' });
        }
        if (new Set(input.units.map((u) => u.unitId)).size !== input.units.length) throw new BadRequestException({ code: 'DUPLICATE_UNIT', message: 'Each unit may appear once' });
        const effectiveDefaultPacks = input.units.filter((u) => u.isDefaultPack ?? current.units.find((existing) => existing.unitId === u.unitId)?.isDefaultPack ?? false);
        if (effectiveDefaultPacks.length > 1) {
          throw new BadRequestException({ code: 'MULTIPLE_DEFAULT_PACKS', message: 'Choose only one default pack unit' });
        }
        if (effectiveDefaultPacks.some((u) => u.unitId === current.baseUnitId)) {
          throw new BadRequestException({ code: 'BASE_UNIT_CANNOT_BE_DEFAULT_PACK', message: 'The default pack must be a pack unit, not the base unit' });
        }
        // Conversion factors of existing units are immutable: changing them would silently
        // re-value every historical stock movement entered in that unit.
        for (const u of input.units) {
          const existing = current.units.find((e) => e.unitId === u.unitId);
          if (existing && !existing.conversionFactor.equals(dec(u.conversionFactor))) {
            throw new BadRequestException({ code: 'CONVERSION_IMMUTABLE', message: `Conversion factor for ${codes.get(u.unitId)} cannot change once set` });
          }
        }
        const keep = input.units.map((u) => u.unitId);
        await tx.productUnit.deleteMany({ where: { productId: id, unitId: { notIn: keep } } });
        for (const u of input.units) {
          await tx.productUnit.upsert({
            where: { productId_unitId: { productId: id, unitId: u.unitId } },
            update: { sellingPrice: dec(u.sellingPrice), isDefaultPack: u.isDefaultPack ?? current.units.find((existing) => existing.unitId === u.unitId)?.isDefaultPack ?? false },
            create: { tenantId: ctx.tenantId, productId: id, unitId: u.unitId, conversionFactor: dec(u.conversionFactor), sellingPrice: dec(u.sellingPrice), isBase: u.unitId === current.baseUnitId, isDefaultPack: u.isDefaultPack ?? false },
          });
        }
      }
      if (input.barcodes) {
        await tx.productBarcode.deleteMany({ where: { productId: id } });
        await tx.productBarcode.createMany({ data: [...new Set(input.barcodes)].map((code) => ({ tenantId: ctx.tenantId, productId: id, code })) });
      }
      const after = productView(await tx.product.findUniqueOrThrow({ where: { id }, include }), codes);
      const unitPricesBefore = before.units.map(({ unitId, unitCode, conversionFactor, sellingPrice, isBase }) => ({ unitId, unitCode, conversionFactor, sellingPrice, isBase }));
      const unitPricesAfter = after.units.map(({ unitId, unitCode, conversionFactor, sellingPrice, isBase }) => ({ unitId, unitCode, conversionFactor, sellingPrice, isBase }));
      const priceChanged = JSON.stringify(unitPricesBefore) !== JSON.stringify(unitPricesAfter);
      await this.audit.record(tx, ctx, { action: priceChanged ? 'product.price_changed' : 'product.updated', entityType: 'product', entityId: id, before, after });
      return after;
    });
  }

  private async unitCodesTx(tx: Tx, tenantId: string) {
    const units = await tx.unit.findMany({ where: { tenantId }, select: { id: true, code: true } });
    return new Map(units.map((u) => [u.id, u.code]));
  }
}
