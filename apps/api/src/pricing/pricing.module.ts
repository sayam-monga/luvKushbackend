import { Body, Controller, Get, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { createPriceListRequest, resolvePriceQuery, upsertCustomerPricesRequest, upsertPriceListItemsRequest } from '@wholesaleos/contracts';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { Ctx, RequestContext, RequirePermissions } from '../common/context';
import { dec, s4 } from '../common/decimal';
import { assertTenantRefs } from '../common/tenant';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { PricingService } from './pricing.service';

async function assertSoldInUnits(tx: Tx, tenantId: string, items: { productId: string; unitId: string }[]) {
  await assertTenantRefs(tx, tenantId, { products: items.map((i) => i.productId), units: items.map((i) => i.unitId) });
  const pairs = await tx.productUnit.findMany({ where: { tenantId, OR: items.map((i) => ({ productId: i.productId, unitId: i.unitId })) } });
  if (pairs.length !== new Set(items.map((i) => `${i.productId}:${i.unitId}`)).size) {
    throw new NotFoundException({ code: 'UNIT_NOT_SOLD', message: 'A product is not sold in one of the given units' });
  }
}

@Controller('pricing')
export class PricingController {
  constructor(private readonly pricing: PricingService) {}
  @Get('resolve') @RequirePermissions('pricing.read')
  resolve(@Ctx() ctx: RequestContext, @Query(new ZodPipe(resolvePriceQuery)) q: z.infer<typeof resolvePriceQuery>) { return this.pricing.resolve(ctx.tenantId, q); }
}

@Controller('price-lists')
export class PriceListsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get() @RequirePermissions('pricing.read')
  list(@Ctx() ctx: RequestContext) { return this.prisma.priceList.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { name: 'asc' } }); }

  @Post() @RequirePermissions('pricing.manage')
  create(@Ctx() ctx: RequestContext, @Body(new ZodPipe(createPriceListRequest)) body: z.infer<typeof createPriceListRequest>) {
    return this.prisma.$transaction(async (tx) => {
      const pl = await tx.priceList.create({ data: { tenantId: ctx.tenantId, name: body.name } });
      await this.audit.record(tx, ctx, { action: 'price_list.created', entityType: 'price_list', entityId: pl.id, after: pl });
      return pl;
    });
  }

  @Get(':id/items') @RequirePermissions('pricing.read')
  async items(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    const items = await this.prisma.priceListItem.findMany({ where: { tenantId: ctx.tenantId, priceListId: id } });
    return items.map((i) => ({ productId: i.productId, unitId: i.unitId, price: s4(i.price), discountPercent: s4(i.discountPercent) }));
  }

  @Put(':id/items') @RequirePermissions('pricing.manage')
  upsertItems(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(upsertPriceListItemsRequest)) body: z.infer<typeof upsertPriceListItemsRequest>) {
    return this.prisma.$transaction(async (tx) => {
      await assertTenantRefs(tx, ctx.tenantId, { priceListId: id });
      await assertSoldInUnits(tx, ctx.tenantId, body.items);
      for (const i of body.items) {
        const where = { priceListId_productId_unitId: { priceListId: id, productId: i.productId, unitId: i.unitId } };
        const before = await tx.priceListItem.findUnique({ where });
        const data = { price: dec(i.price), discountPercent: dec(i.discountPercent ?? 0) };
        await tx.priceListItem.upsert({ where, update: data, create: { tenantId: ctx.tenantId, priceListId: id, productId: i.productId, unitId: i.unitId, ...data } });
        await this.audit.record(tx, ctx, { action: 'price.changed', entityType: 'price_list_item', entityId: `${id}:${i.productId}:${i.unitId}`, before, after: data });
      }
      return { updated: body.items.length };
    });
  }
}

@Controller('customers/:customerId/prices')
export class CustomerPricesController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get() @RequirePermissions('pricing.read')
  async list(@Ctx() ctx: RequestContext, @Param('customerId', ParseUUIDPipe) customerId: string) {
    const rows = await this.prisma.customerProductPrice.findMany({ where: { tenantId: ctx.tenantId, customerId } });
    return rows.map((r) => ({ productId: r.productId, unitId: r.unitId, price: s4(r.price), discountPercent: s4(r.discountPercent), validFrom: r.validFrom, validTo: r.validTo }));
  }

  @Put() @RequirePermissions('pricing.manage')
  upsert(@Ctx() ctx: RequestContext, @Param('customerId', ParseUUIDPipe) customerId: string, @Body(new ZodPipe(upsertCustomerPricesRequest)) body: z.infer<typeof upsertCustomerPricesRequest>) {
    return this.prisma.$transaction(async (tx) => {
      if (!(await tx.customer.count({ where: { tenantId: ctx.tenantId, id: customerId } }))) throw new NotFoundException('Customer not found');
      await assertSoldInUnits(tx, ctx.tenantId, body.items);
      for (const i of body.items) {
        const where = { customerId_productId_unitId: { customerId, productId: i.productId, unitId: i.unitId } };
        const before = await tx.customerProductPrice.findUnique({ where });
        const data = { price: dec(i.price), discountPercent: dec(i.discountPercent ?? 0), validFrom: i.validFrom ?? null, validTo: i.validTo ?? null };
        await tx.customerProductPrice.upsert({ where, update: data, create: { tenantId: ctx.tenantId, customerId, productId: i.productId, unitId: i.unitId, ...data } });
        await this.audit.record(tx, ctx, { action: 'price.changed', entityType: 'customer_product_price', entityId: `${customerId}:${i.productId}:${i.unitId}`, before, after: data });
      }
      return { updated: body.items.length };
    });
  }
}

@Module({ controllers: [PricingController, PriceListsController, CustomerPricesController], providers: [PricingService], exports: [PricingService] })
export class PricingModule {}
