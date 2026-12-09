import { z } from 'zod';
import { nonNegativeDecimal, paginationQuery, uuid } from './common';

export const addressInput = z.object({
  type: z.enum(['BILLING', 'SHIPPING']).default('BILLING'),
  line1: z.string().trim().min(1).max(200),
  line2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().min(1).max(100),
  stateCode: z.string().trim().length(2).optional(),
  pincode: z.string().trim().regex(/^\d{6}$/).optional(),
});

export const createCustomerRequest = z.object({
  name: z.string().trim().min(2).max(200),
  code: z.string().trim().toUpperCase().max(30).optional(),
  gstin: z.string().trim().toUpperCase().length(15).optional(),
  phone: z.string().trim().min(8).max(20).optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  categoryId: uuid.optional(),
  priceListId: uuid.optional(),
  creditLimit: nonNegativeDecimal.optional(),
  paymentTermsDays: z.number().int().min(0).max(365).optional(),
  addresses: z.array(addressInput).default([]),
});
export type CreateCustomerRequest = z.infer<typeof createCustomerRequest>;

export const updateCustomerRequest = createCustomerRequest
  .omit({ addresses: true, code: true })
  .partial()
  .extend({ version: z.number().int().min(1), isActive: z.boolean().optional() });
export type UpdateCustomerRequest = z.infer<typeof updateCustomerRequest>;

export const createCustomerCategoryRequest = z.object({
  name: z.string().trim().min(1).max(100),
  priceListId: uuid.optional(),
});

export const customerListQuery = paginationQuery.extend({
  categoryId: uuid.optional(),
  includeInactive: z.coerce.boolean().default(false),
});
