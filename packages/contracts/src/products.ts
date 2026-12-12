import { z } from 'zod';
import { nonNegativeDecimal, paginationQuery, positiveDecimal, uuid } from './common';

export const createUnitRequest = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{1,12}$/),
  name: z.string().trim().min(1).max(50),
});
export const createCategoryRequest = z.object({
  name: z.string().trim().min(1).max(100),
  parentId: uuid.optional(),
});
export const createBrandRequest = z.object({ name: z.string().trim().min(1).max(100) });

export const productUnitInput = z.object({
  unitId: uuid,
  /** How many base units one of this unit holds. Base unit is always 1. */
  conversionFactor: positiveDecimal,
  sellingPrice: nonNegativeDecimal,
  /** The package size preselected when receiving this product; omitted by older clients. */
  isDefaultPack: z.boolean().optional(),
});

export const createProductRequest = z.object({
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9\-_.]{2,40}$/),
  name: z.string().trim().min(2).max(200),
  description: z.string().max(2000).optional(),
  categoryId: uuid.optional(),
  brandId: uuid.optional(),
  hsnCode: z.string().trim().regex(/^\d{4,8}$/).optional(),
  /** GST rate in percent, e.g. "18" */
  /** GST rate in percent. Optional while GST is switched off; defaults to 0. */
  taxRate: nonNegativeDecimal.refine((v) => Number(v) <= 100, 'Tax rate cannot exceed 100').default('0'),
  baseUnitId: uuid,
  baseSellingPrice: nonNegativeDecimal,
  additionalUnits: z.array(productUnitInput).default([]),
  barcodes: z.array(z.string().trim().min(3).max(100)).default([]),
  lowStockThreshold: nonNegativeDecimal.optional(),
});
export type CreateProductRequest = z.infer<typeof createProductRequest>;

export const updateProductRequest = z.object({
  /** Optimistic-concurrency guard: rejected if the server copy is newer (LLD §14). */
  version: z.number().int().min(1),
  name: z.string().trim().min(2).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
  categoryId: uuid.nullable().optional(),
  brandId: uuid.nullable().optional(),
  hsnCode: z.string().trim().regex(/^\d{4,8}$/).nullable().optional(),
  taxRate: nonNegativeDecimal.optional(),
  lowStockThreshold: nonNegativeDecimal.nullable().optional(),
  isActive: z.boolean().optional(),
  units: z.array(productUnitInput.extend({ sellingPrice: nonNegativeDecimal })).optional(),
  barcodes: z.array(z.string().trim().min(3).max(100)).optional(),
});
export type UpdateProductRequest = z.infer<typeof updateProductRequest>;

export const productListQuery = paginationQuery.extend({
  categoryId: uuid.optional(),
  brandId: uuid.optional(),
  includeInactive: z.coerce.boolean().default(false),
});
