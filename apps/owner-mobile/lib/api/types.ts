import type { DashboardSummary, Payment } from '@wholesaleos/contracts';

/**
 * Response shapes that @wholesaleos/contracts does not export yet (observed from the live API).
 * Move these into contracts when the API client is extracted to packages/api-client.
 */

export interface Address {
  id: string;
  type: 'BILLING' | 'SHIPPING';
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  stateCode: string | null;
  pincode: string | null;
}

export interface Customer {
  id: string;
  code: string;
  name: string;
  gstin: string | null;
  phone: string | null;
  email: string | null;
  category: { id: string; name: string } | null;
  priceListId: string | null;
  paymentTermsDays: number | null;
  isActive: boolean;
  version: number;
  updatedAt: string;
  addresses: Address[];
}

export interface CustomerCategory {
  id: string;
  name: string;
  priceListId: string | null;
}

export interface ProductUnit {
  unitId: string;
  unitCode: string;
  conversionFactor: string;
  sellingPrice: string;
  isBase: boolean;
  isDefaultPack?: boolean;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  category: { id: string; name: string } | null;
  brand: { id: string; name: string } | null;
  hsnCode: string | null;
  taxRate: string;
  lowStockThreshold: string | null;
  baseUnitId: string;
  isActive: boolean;
  version: number;
  updatedAt: string;
  units: ProductUnit[];
  barcodes: string[];
}

export interface Unit { id: string; code: string; name: string }
export interface Category { id: string; name: string; parentId: string | null }
export interface Brand { id: string; name: string }
export interface Warehouse { id: string; code: string; name: string; isDefault: boolean }

export interface StockMovement {
  id: string;
  warehouseId: string;
  productId: string;
  type: string;
  quantity: string;
  enteredQty: string;
  enteredUnitId: string;
  balanceAfter: string;
  reason: string | null;
  referenceType: string | null;
  referenceId: string | null;
  userId: string;
  createdAt: string;
}

export interface MeResponse {
  features: import('@wholesaleos/contracts').TenantFeatures;
  user: { id: string; name: string; email: string };
  tenant: { id: string; name: string; slug: string };
  role: string;
  permissions: string[];
}

// Aliases kept so pages read naturally; both now come straight from contracts
export type { ChequeStatus } from '@wholesaleos/contracts';
export type PaymentRecord = Payment;
export type DashboardData = DashboardSummary;
