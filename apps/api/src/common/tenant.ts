import { NotFoundException } from '@nestjs/common';
import { Tx } from '../prisma/prisma.service';

/**
 * Asserts that referenced ids belong to the caller's tenant. Prevents a request
 * from attaching another tenant's category/unit/etc. by guessing its UUID.
 */
export async function assertTenantRefs(
  tx: Tx,
  tenantId: string,
  refs: { units?: string[]; categoryId?: string | null; brandId?: string | null; priceListId?: string | null; customerCategoryId?: string | null; products?: string[]; warehouseId?: string | null },
) {
  const check = async (label: string, count: Promise<number>, expected: number) => {
    if ((await count) !== expected) throw new NotFoundException(`${label} not found`);
  };
  const jobs: Promise<void>[] = [];
  const units = [...new Set(refs.units ?? [])];
  if (units.length) jobs.push(check('Unit', tx.unit.count({ where: { tenantId, id: { in: units } } }), units.length));
  const products = [...new Set(refs.products ?? [])];
  if (products.length) jobs.push(check('Product', tx.product.count({ where: { tenantId, id: { in: products } } }), products.length));
  if (refs.categoryId) jobs.push(check('Category', tx.productCategory.count({ where: { tenantId, id: refs.categoryId } }), 1));
  if (refs.brandId) jobs.push(check('Brand', tx.brand.count({ where: { tenantId, id: refs.brandId } }), 1));
  if (refs.priceListId) jobs.push(check('Price list', tx.priceList.count({ where: { tenantId, id: refs.priceListId } }), 1));
  if (refs.customerCategoryId) jobs.push(check('Customer category', tx.customerCategory.count({ where: { tenantId, id: refs.customerCategoryId } }), 1));
  if (refs.warehouseId) jobs.push(check('Warehouse', tx.warehouse.count({ where: { tenantId, id: refs.warehouseId } }), 1));
  await Promise.all(jobs);
}
