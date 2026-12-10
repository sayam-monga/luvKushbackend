/**
 * Granular permission codes (LLD §15). The backend is the only enforcer;
 * clients may use these to hide actions they cannot perform.
 */
export const PERMISSIONS = [
  'product.read', 'product.create', 'product.update',
  'inventory.read', 'inventory.add', 'inventory.adjust',
  'customer.read', 'customer.create', 'customer.update',
  'pricing.read', 'pricing.manage', 'pricing.override',
  'order.read', 'order.create', 'order.confirm', 'order.cancel',
  'warehouse.pick', 'warehouse.dispatch',
  'invoice.read', 'invoice.create', 'invoice.post', 'invoice.cancel',
  'payment.read', 'payment.create', 'payment.reverse',
  'accounting.read', 'accounting.manage',
  'supplier.read', 'supplier.manage',
  'purchase.read', 'purchase.manage',
  'report.read',
  'audit.read',
  'user.manage', 'settings.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const SYSTEM_ROLES = [
  'BUSINESS_OWNER', 'ADMIN', 'ACCOUNTANT', 'SALES', 'WAREHOUSE_MANAGER', 'WAREHOUSE_WORKER',
] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];

const all = [...PERMISSIONS] as Permission[];
/** Default permission set per system role, seeded for every new tenant. */
export const DEFAULT_ROLE_PERMISSIONS: Record<SystemRole, Permission[]> = {
  BUSINESS_OWNER: all,
  ADMIN: all.filter((p) => p !== 'accounting.manage'),
  ACCOUNTANT: [
    'product.read', 'customer.read', 'pricing.read', 'order.read', 'inventory.read',
    'invoice.read', 'invoice.create', 'invoice.post', 'invoice.cancel', 'payment.read', 'payment.create', 'payment.reverse',
    'accounting.read', 'accounting.manage', 'supplier.read', 'purchase.read', 'report.read',
  ],
  SALES: [
    'product.read', 'customer.read', 'customer.create', 'customer.update', 'pricing.read',
    'order.read', 'order.create', 'order.confirm', 'inventory.read',
    'invoice.read', 'invoice.create', 'invoice.post', 'payment.read', 'payment.create',
  ],
  WAREHOUSE_MANAGER: [
    'product.read', 'inventory.read', 'inventory.add', 'inventory.adjust',
    'order.read', 'warehouse.pick', 'warehouse.dispatch', 'purchase.read',
  ],
  // Deliberately no pricing, customer credit or accounting access (SDD §3.3).
  // inventory.add lets them book incoming goods by scanning; they cannot reduce stock
  WAREHOUSE_WORKER: ['product.read', 'inventory.read', 'inventory.add', 'order.read', 'warehouse.pick', 'warehouse.dispatch'],
};
