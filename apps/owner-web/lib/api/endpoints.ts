import type {
  AuthTokens,
  CreateCustomerRequest,
  CreateInvoiceRequest,
  CreateProductRequest,
  CustomerLedger,
  CustomerOutstanding,
  CreateOrderRequest,
  Invoice,
  InvoiceSummary,
  OrderStatus,
  OrderSummary,
  OrderView,
  LoginRequest,
  LoginResponse,
  OutstandingReportRow,
  Paginated,
  Payment,
  ResolvedPrice,
  StockAdjustmentRequest,
  StockRow,
  UpdateCustomerRequest,
  UpdateInvoiceRequest,
  UpdateProductRequest,
  QrBatchView,
  QrStatus,
  QrView,
  StickerReconciliationRow,
} from '@wholesaleos/contracts';
import { api, ApiError, request } from './client';
import type {
  Brand, Category, ChequeStatus, Customer, CustomerCategory, DashboardData, MeResponse, PaymentRecord, Product, StockMovement, Unit, Warehouse,
} from './types';

/** Shape accepted by POST /payments (contract input type; dates sent as YYYY-MM-DD). */
export interface RecordPaymentBody {
  customerId: string;
  amount: string;
  method: Payment['method'];
  paymentDate?: string;
  reference?: string;
  bankName?: string;
  chequeDate?: string;
  notes?: string;
}

type Wire<T> = { [K in keyof T]: T[K] extends Date | undefined ? string | undefined : T[K] };
export type CreateInvoiceBody = Wire<CreateInvoiceRequest>;
export type UpdateInvoiceBody = Wire<UpdateInvoiceRequest>;

export interface InvoiceListParams {
  customerId?: string;
  status?: Invoice['status'];
  paymentStatus?: Invoice['paymentStatus'];
  overdueOnly?: boolean;
  from?: string;
  to?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface PaymentListParams {
  customerId?: string;
  method?: Payment['method'];
  chequeStatus?: ChequeStatus;
  from?: string;
  to?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export const authApi = {
  /** Goes through the web app's own route so the refresh token lands in an httpOnly cookie. */
  login: async (body: LoginRequest): Promise<LoginResponse> => {
    let res: Response;
    try {
      res = await fetch('/api/session/login', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, { code: 'NETWORK_ERROR', message: 'Cannot reach the server' });
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, data);
    return data as LoginResponse;
  },
  /** Drops the cookie on this browser; the API session is revoked by `logout` first. */
  endSession: () => fetch('/api/session/logout', { method: 'POST', credentials: 'same-origin' }).then(() => undefined, () => undefined),
  me: () => api.get<MeResponse>('/auth/me'),
  logout: () => api.post<void>('/auth/logout'),
};
export type { AuthTokens };

export const customersApi = {
  list: (q: { search?: string; page?: number; pageSize?: number; categoryId?: string; includeInactive?: boolean }) =>
    api.get<Paginated<Customer>>('/customers', q),
  get: (id: string) => api.get<Customer>(`/customers/${id}`),
  create: (body: CreateCustomerRequest) => api.post<Customer>('/customers', body),
  update: (id: string, body: UpdateCustomerRequest) => api.patch<Customer>(`/customers/${id}`, body),
  categories: () => api.get<CustomerCategory[]>('/customer-categories'),
  createCategory: (body: { name: string }) => api.post<CustomerCategory>('/customer-categories', body),
  ledger: (id: string, q: { from?: string; to?: string }) => api.get<CustomerLedger>(`/customers/${id}/ledger`, q),
  outstanding: (id: string) => api.get<CustomerOutstanding>(`/customers/${id}/outstanding`),
  setOpeningBalance: (id: string, body: { amount: string; asOf: string; notes?: string }) =>
    api.post<unknown>(`/customers/${id}/opening-balance`, body),
};

export const productsApi = {
  list: (q: { search?: string; page?: number; pageSize?: number; categoryId?: string; brandId?: string; includeInactive?: boolean }) =>
    api.get<Paginated<Product>>('/products', q),
  get: (id: string) => api.get<Product>(`/products/${id}`),
  byCode: (code: string) => api.get<Product>(`/products/by-code/${encodeURIComponent(code)}`),
  create: (body: CreateProductRequest) => api.post<Product>('/products', body),
  update: (id: string, body: UpdateProductRequest) => api.patch<Product>(`/products/${id}`, body),
  units: () => api.get<Unit[]>('/units'),
  createUnit: (body: { code: string; name: string }) => api.post<Unit>('/units', body),
  categories: () => api.get<Category[]>('/categories'),
  brands: () => api.get<Brand[]>('/brands'),
};

export const inventoryApi = {
  stock: (q: { search?: string; lowStockOnly?: boolean; page?: number; pageSize?: number }) =>
    api.get<Paginated<StockRow>>('/inventory/stock', q),
  movements: (q: { productId?: string; page?: number; pageSize?: number }) =>
    api.get<Paginated<StockMovement>>('/inventory/movements', q),
  adjust: (body: StockAdjustmentRequest, idempotencyKey: string) =>
    api.post<unknown>('/inventory/adjustments', body, { idempotencyKey }),
  warehouses: () => api.get<Warehouse[]>('/warehouses'),
};

export const pricingApi = {
  resolve: (q: { customerId: string; productId: string; unitId: string }) => api.get<ResolvedPrice>('/pricing/resolve', q),
};

export const invoicesApi = {
  list: (q: InvoiceListParams) => api.get<Paginated<InvoiceSummary>>('/invoices', { ...q }),
  get: (id: string) => api.get<Invoice>(`/invoices/${id}`),
  create: (body: CreateInvoiceBody, idempotencyKey: string) => api.post<Invoice>('/invoices', body, { idempotencyKey }),
  update: (id: string, body: UpdateInvoiceBody) => api.put<Invoice>(`/invoices/${id}`, body),
  remove: (id: string) => api.del<void>(`/invoices/${id}`),
  post: (id: string) => api.post<Invoice>(`/invoices/${id}/post`),
  cancel: (id: string, reason: string) => api.post<Invoice>(`/invoices/${id}/cancel`, { reason }),
};

export const paymentsApi = {
  list: (q: PaymentListParams) => api.get<Paginated<PaymentRecord>>('/payments', { ...q }),
  get: (id: string) => api.get<PaymentRecord>(`/payments/${id}`),
  create: (body: RecordPaymentBody, idempotencyKey: string) => api.post<PaymentRecord>('/payments', body, { idempotencyKey }),
  /** Apply any advance on this receipt to the customer's open bills (server picks oldest first). */
  allocate: (id: string) => api.post<PaymentRecord>(`/payments/${id}/allocate`, {}),
  reverse: (id: string, body: { reason: string; bounced: boolean }) => api.post<PaymentRecord>(`/payments/${id}/reverse`, body),
  deposit: (id: string, date?: string) => api.post<PaymentRecord>(`/payments/${id}/deposit`, date ? { date } : {}),
  clear: (id: string, date?: string) => api.post<PaymentRecord>(`/payments/${id}/clear`, date ? { date } : {}),
};

export interface OrderListParams {
  statuses?: string;
  status?: OrderStatus;
  customerId?: string;
  search?: string;
  mine?: boolean;
  page?: number;
  pageSize?: number;
}

export interface ScanResult {
  order: OrderView;
  matched: { itemId: string; sku: string; description: string };
  /** Null when loose stock was packed by product code instead of a box sticker */
  sticker: { code: string; taken: string; remainingInBox: string } | null;
}

export const ordersApi = {
  list: (q: OrderListParams) => api.get<Paginated<OrderSummary>>('/orders', { ...q }),
  get: (id: string) => api.get<OrderView>(`/orders/${id}`),
  create: (body: CreateOrderRequest, idempotencyKey: string) => api.post<OrderView>('/orders', body, { idempotencyKey }),
  cancel: (id: string, reason: string) => api.post<OrderView>(`/orders/${id}/cancel`, { reason }),
  start: (id: string, takeover = false) => api.post<OrderView>(`/orders/${id}/start`, { takeover }),
  /** The API answers a scan with the updated order, the line it counted and the box it took from. */
  scan: (id: string, code: string, quantity?: string, itemId?: string) => api.post<ScanResult>(`/orders/${id}/scan`, { code, ...(quantity ? { quantity } : {}), ...(itemId ? { itemId } : {}) }),
  undoPick: (id: string, pickId: string) => api.post<OrderView>(`/orders/${id}/picks/${pickId}/undo`),
  setPicked: (id: string, itemId: string, quantity: string) => api.post<OrderView>(`/orders/${id}/items/${itemId}/picked`, { quantity }),
  short: (id: string, itemId: string, reason: string) => api.post<OrderView>(`/orders/${id}/items/${itemId}/short`, { reason }),
  ready: (id: string) => api.post<OrderView>(`/orders/${id}/ready`),
  invoice: (id: string, post: boolean) => api.post<Invoice>(`/orders/${id}/invoice`, { post }),
};

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  data: { orderId?: string; number?: string } | null;
  readAt: string | null;
  createdAt: string;
}
export const notificationsApi = {
  list: (q: { page?: number; pageSize?: number } = {}) => api.get<Paginated<AppNotification> & { unread: number }>('/notifications', q),
  read: (id: string) => api.post<void>(`/notifications/${id}/read`),
  readAll: () => api.post<void>('/notifications/read-all'),
};

export const settingsApi = {
  setGst: (enabled: boolean) => api.put<unknown>('/settings/gst', { enabled }),
};

export const reportsApi = {
  outstanding: () => api.get<OutstandingReportRow[]>('/reports/outstanding'),
  dashboard: () => api.get<DashboardData>('/dashboard/summary'),
};

export interface TeamMember { membershipId: string; userId: string; name: string; email: string; phone: string | null; role: string; isActive: boolean; createdAt: string }
export const usersApi = {
  list: () => api.get<TeamMember[]>('/users'),
  create: (body: { name: string; email: string; password: string; role: string; phone?: string }) => api.post<TeamMember>('/users', body),
  update: (userId: string, body: { role?: string; isActive?: boolean; name?: string }) => api.patch<TeamMember>(`/users/${userId}`, body),
};

export interface QrListParams { status?: QrStatus; productId?: string; batchId?: string; search?: string; page?: number; pageSize?: number }
export interface BindBody { productId: string; quantity: string; mode: 'RECEIVE' | 'TAG_EXISTING' }

export const qrApi = {
  createBatch: (count: number) => api.post<{ batch: QrBatchView; codes: string[] }>('/qr/batches', { count }),
  batches: () => api.get<QrBatchView[]>('/qr/batches'),
  batchCodes: (id: string) => api.get<{ batch: QrBatchView; codes: { code: string; status: QrStatus }[] }>(`/qr/batches/${id}/codes`),
  reconciliation: (q: { search?: string; onlyUnstickered?: boolean }) => api.get<StickerReconciliationRow[]>('/qr/reconciliation', { ...q }),
  list: (q: QrListParams) => api.get<Paginated<QrView>>('/qr', { ...q }),
  get: (code: string, orderId?: string, itemId?: string) => api.get<QrView>(`/qr/${encodeURIComponent(code)}`, { orderId, itemId }),
  bind: (code: string, body: BindBody, idempotencyKey: string) => api.post<QrView>(`/qr/${encodeURIComponent(code)}/bind`, body, { idempotencyKey }),
  adjust: (code: string, body: { quantity: string; reason: string }) => api.post<QrView>(`/qr/${encodeURIComponent(code)}/adjust`, body),
  void: (code: string, body: { reason: string; replaceWithCode?: string }) => api.post<QrView>(`/qr/${encodeURIComponent(code)}/void`, body),
};
