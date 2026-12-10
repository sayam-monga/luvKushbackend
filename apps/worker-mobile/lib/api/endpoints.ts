import type { LoginResponse, OrderSummary, OrderView, StockRow } from '@wholesaleos/contracts';
import { clientPlatform } from '../platform';
import { api } from './client';

export interface Paged<T> { items: T[]; page: number; pageSize: number; total: number }

export interface ProductLite {
  id: string; sku: string; name: string; baseUnitId: string; barcodes: string[];
  units: { unitId: string; unitCode: string; conversionFactor: string; isBase: boolean }[];
}

export const authApi = {
  login: (email: string, password: string, tenantId?: string) =>
    api.post<LoginResponse>('/auth/login', { email, password, tenantId, deviceName: `Warehouse phone (${clientPlatform()})` }, { auth: false }),
  logout: () => api.post<void>('/auth/logout'),
};

export const ordersApi = {
  queue: () => api.get<Paged<OrderSummary>>('/orders', { statuses: 'PENDING,PICKING', pageSize: 100 }),
  mine: () => api.get<Paged<OrderSummary>>('/orders', { mine: true, statuses: 'READY,INVOICED', pageSize: 50 }),
  get: (id: string) => api.get<OrderView>(`/orders/${id}`),
  start: (id: string, takeover = false) => api.post<OrderView>(`/orders/${id}/start`, { takeover }),
  scan: (id: string, code: string) => api.post<{ order: OrderView; matched: { itemId: string; sku: string; description: string } }>(`/orders/${id}/scan`, { code, quantity: '1' }),
  setPicked: (id: string, itemId: string, quantity: number) => api.post<OrderView>(`/orders/${id}/items/${itemId}/picked`, { quantity: String(quantity) }),
  short: (id: string, itemId: string, reason: string) => api.post<OrderView>(`/orders/${id}/items/${itemId}/short`, { reason }),
  ready: (id: string) => api.post<OrderView>(`/orders/${id}/ready`),
};

export const productsApi = {
  byCode: (code: string) => api.get<ProductLite>(`/products/by-code/${encodeURIComponent(code)}`),
  search: (q: string) => api.get<Paged<ProductLite>>('/products', { search: q, pageSize: 20 }),
};

export const inventoryApi = {
  /** One idempotency key per submission, reused on retry, so a double tap or retry books stock once. */
  addStock: (productId: string, unitId: string, quantity: number, idempotencyKey: string) =>
    api.post<unknown>('/inventory/adjustments', { productId, unitId, operation: 'STOCK_ADD', quantity: String(quantity) }, { idempotencyKey }),
  stock: (search: string) => api.get<Paged<StockRow>>('/inventory/stock', { search, pageSize: 5 }),
};

export const devicesApi = {
  register: (pushToken: string, platform: 'ios' | 'android') => api.post<void>('/devices', { pushToken, platform }),
  unregister: (pushToken: string) => api.del<void>('/devices', { pushToken }),
};
