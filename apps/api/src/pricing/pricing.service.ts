import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { ResolvedPrice } from '@wholesaleos/contracts';
import { AuditService } from '../audit/audit.service';
import { RequestContext } from '../common/context';
import { dec } from '../common/decimal';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { resolvePrice } from './resolve';

@Injectable()
export class PricingService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** Single server-side price resolution used by every client (and by orders later). */
  async resolve(tenantId: string, q: { customerId: string; productId: string; unitId: string }, tx: Tx = this.prisma, now = new Date()): Promise<ResolvedPrice> {
    const [customer, product] = await Promise.all([
      tx.customer.findFirst({ where: { tenantId, id: q.customerId }, include: { category: true } }),
      tx.product.findFirst({ where: { tenantId, id: q.productId }, include: { units: { where: { unitId: q.unitId } } } }),
    ]);
    if (!customer) throw new NotFoundException('Customer not found');
    if (!product) throw new NotFoundException('Product not found');
    const productUnit = product.units[0];
    if (!productUnit) throw new NotFoundException({ code: 'UNIT_NOT_SOLD', message: 'Product is not sold in this unit' });

    const listItem = (priceListId: string | null | undefined) =>
      priceListId
        ? tx.priceListItem.findFirst({ where: { tenantId, priceListId, productId: q.productId, unitId: q.unitId, priceList: { isActive: true } } })
        : Promise.resolve(null);

    const [customerProduct, customerPriceList, categoryPriceList] = await Promise.all([
      tx.customerProductPrice.findUnique({ where: { customerId_productId_unitId: { customerId: q.customerId, productId: q.productId, unitId: q.unitId } } }),
      listItem(customer.priceListId),
      listItem(customer.category?.priceListId),
    ]);
    return resolvePrice({
      ...q, taxRate: product.taxRate, defaultPrice: productUnit.sellingPrice,
      customerProduct, customerPriceList, categoryPriceList, now,
    });
  }

  /**
   * Applies a user-requested price on top of the resolved one. Requires pricing.override
   * when it differs, and logs the override (LLD §7). Orders module calls this.
   */
  async applyRequestedPrice(tx: Tx, ctx: RequestContext, resolved: ResolvedPrice, requested: string | undefined, ref: { type: string; id: string }) {
    if (requested === undefined || dec(requested).equals(dec(resolved.unitPrice))) return resolved;
    if (!ctx.permissions.has('pricing.override')) {
      throw new ForbiddenException({ code: 'PRICE_OVERRIDE_DENIED', message: 'You are not allowed to change the price' });
    }
    await tx.priceOverrideLog.create({
      data: {
        tenantId: ctx.tenantId, userId: ctx.userId, customerId: resolved.customerId, productId: resolved.productId, unitId: resolved.unitId,
        resolvedPrice: dec(resolved.unitPrice), overridePrice: dec(requested), referenceType: ref.type, referenceId: ref.id,
      },
    });
    await this.audit.record(tx, ctx, { action: 'price.override', entityType: ref.type, entityId: ref.id, before: { unitPrice: resolved.unitPrice }, after: { unitPrice: dec(requested).toFixed(4) } });
    return { ...resolved, unitPrice: dec(requested).toFixed(4), source: resolved.source };
  }
}
