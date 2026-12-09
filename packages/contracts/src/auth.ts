import { z } from 'zod';
import { uuid } from './common';

export const registerTenantRequest = z.object({
  businessName: z.string().trim().min(2).max(200),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{3,50}$/, 'Lowercase letters, numbers and dashes'),
  gstin: z.string().trim().toUpperCase().length(15).optional(),
  stateCode: z.string().trim().length(2).optional(),
  ownerName: z.string().trim().min(2).max(200),
  email: z.string().trim().toLowerCase().email(),
  phone: z.string().trim().min(8).max(20).optional(),
  // 10 chars minimum: business owner account holds full financial access
  password: z.string().min(10).max(200),
});
export type RegisterTenantRequest = z.infer<typeof registerTenantRequest>;

export const loginRequest = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
  tenantId: uuid.optional(),
  deviceName: z.string().max(200).optional(),
});
export type LoginRequest = z.infer<typeof loginRequest>;

export const refreshRequest = z.object({ refreshToken: z.string().min(20) });
export type RefreshRequest = z.infer<typeof refreshRequest>;

export interface TenantChoice { tenantId: string; name: string; slug: string; role: string }

/** Business-level switches the UI needs to shape itself. */
export interface TenantFeatures { gst: boolean }

export const updateGstSettingRequest = z.object({ enabled: z.boolean() });

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresIn: number;
  user: { id: string; name: string; email: string };
  tenant: { id: string; name: string; slug: string };
  role: string;
  permissions: string[];
  features: TenantFeatures;
}

/** Login returns tokens, or a tenant choice when the user belongs to several businesses. */
export type LoginResponse =
  | ({ status: 'authenticated' } & AuthTokens)
  | { status: 'tenant_selection_required'; tenants: TenantChoice[] };
