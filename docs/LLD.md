# WholesaleOS — Low-Level Design (LLD)

**Version:** 1.1  
**Architecture:** Multi-platform ERP with full owner application parity  
**Backend:** NestJS + PostgreSQL + Prisma

## 1. Architecture Overview

### 1.1 System diagram

```text
                 WHOLESALEOS PLATFORM

       ┌────────────────────┐
       │  Owner Web App     │
       │ Next.js / React    │
       └─────────┬──────────┘
                 │
       ┌─────────▼──────────┐
       │ Owner Android App  │
       │ React Native       │
       └─────────┬──────────┘
                 │
       ┌─────────▼──────────┐
       │ Worker Android App │
       │ React Native       │
       └─────────┬──────────┘
                 │
          REST / Socket.IO
                 │
       ┌─────────▼──────────┐
       │ NestJS Backend     │
       │ Shared Business    │
       │ Logic and Services │
       └─────────┬──────────┘
                 │
       ┌─────────▼──────────┐
       │ PostgreSQL         │
       │ Shared Database    │
       └────────────────────┘
```

The owner applications must use identical business services and API endpoints. The backend must not distinguish between web and Android when applying business rules.

The worker application uses the same backend but has a restricted set of APIs and permissions.

## 2. Repository Structure

Recommended monorepo:

```text
wholesaleos/
│
├── apps/
│   ├── owner-web/
│   │   ├── app/
│   │   ├── components/
│   │   ├── features/
│   │   ├── hooks/
│   │   ├── services/
│   │   └── lib/
│   │
│   ├── owner-mobile/
│   │   ├── src/
│   │   │   ├── navigation/
│   │   │   ├── screens/
│   │   │   ├── features/
│   │   │   ├── components/
│   │   │   ├── services/
│   │   │   ├── hooks/
│   │   │   ├── storage/
│   │   │   └── notifications/
│   │   └── app.config.ts
│   │
│   ├── worker-mobile/
│   │   ├── src/
│   │   │   ├── navigation/
│   │   │   ├── screens/
│   │   │   ├── scanner/
│   │   │   ├── picking/
│   │   │   └── services/
│   │   └── app.config.ts
│   │
│   └── api/
│       ├── src/
│       │   ├── auth/
│       │   ├── tenants/
│       │   ├── users/
│       │   ├── products/
│       │   ├── customers/
│       │   ├── pricing/
│       │   ├── inventory/
│       │   ├── orders/
│       │   ├── warehouse/
│       │   ├── invoices/
│       │   ├── payments/
│       │   ├── accounting/
│       │   ├── suppliers/
│       │   ├── purchases/
│       │   ├── reports/
│       │   ├── notifications/
│       │   └── audit/
│       └── prisma/
│
├── packages/
│   ├── api-client/
│   ├── contracts/
│   ├── validation/
│   ├── types/
│   ├── constants/
│   └── shared-utils/
│
└── infrastructure/
    ├── docker/
    ├── deployment/
    └── monitoring/
```

The owner and worker mobile apps can share common UI primitives, API clients, validation schemas and types. They should have separate app configurations, authentication navigation and permission-aware screens.

## 3. Application Architecture

### 3.1 Owner Web Application

Technology:

- Next.js
- React
- TypeScript
- Tailwind CSS
- TanStack Query or equivalent server-state management
- React Hook Form
- Zod validation

Suggested routes:

```text
/dashboard

/products
/products/new
/products/:id
/products/categories
/products/brands

/inventory
/inventory/stock
/inventory/movements
/inventory/adjustments

/customers
/customers/new
/customers/:id
/customers/:id/ledger
/customers/:id/pricing

/orders
/orders/new
/orders/:id

/warehouse
/warehouse/picking
/warehouse/dispatch

/invoices
/invoices/:id

/payments
/payments/new

/accounting
/accounting/accounts
/accounting/journals
/accounting/ledger
/accounting/trial-balance
/accounting/profit-loss
/accounting/balance-sheet

/suppliers
/purchases
/expenses
/reports
/settings
/users
```

### 3.2 Owner Android Application

The owner Android app must implement every business capability exposed by the owner web application.

Technology:

- React Native
- Expo
- TypeScript
- React Navigation
- TanStack Query
- React Hook Form
- Zod
- Expo SecureStore
- SQLite for local draft storage where needed
- Camera and barcode scanning integration
- Firebase Cloud Messaging

Suggested navigation:

```text
OwnerApp
│
├── Authentication
│   ├── Login
│   ├── OTP / MFA (if enabled)
│   └── Tenant Selection
│
└── Main Application
    ├── Dashboard
    ├── Sales
    │   ├── Orders
    │   ├── Create Order
    │   ├── Order Details
    │   └── Invoices
    │
    ├── Inventory
    │   ├── Stock Overview
    │   ├── Stock Addition
    │   ├── Stock Adjustment
    │   ├── Stock Movements
    │   └── QR Scanner
    │
    ├── Products
    │   ├── Product List
    │   ├── Product Details
    │   └── Product Creation
    │
    ├── Customers
    │   ├── Customer List
    │   ├── Customer Details
    │   ├── Customer Ledger
    │   └── Customer Pricing
    │
    ├── Purchases
    ├── Suppliers
    ├── Warehouse Monitoring
    ├── Payments
    ├── Accounting
    ├── Expenses
    ├── Reports
    └── Settings
```

Recommended bottom navigation:

- Home
- Orders
- Inventory
- Customers
- More

The More section provides access to invoices, purchases, accounting, suppliers, reports, settings and other modules.

#### Mobile dashboard

The mobile dashboard should include:

- Today's sales.
- Monthly sales.
- Pending orders.
- Orders being picked.
- Orders ready for dispatch.
- Outstanding customer payments.
- Low-stock products.
- Recent transactions.
- Quick actions.

Dashboard metrics must be retrieved from the backend, not calculated independently in React Native.

#### Mobile quick actions

- Create order.
- Add customer.
- Add product.
- Record payment.
- Add stock.
- Create purchase order.
- Generate invoice.
- Scan QR code.

#### Mobile forms

Every business operation available on the web must have a mobile-compatible form.

For example, creating an order on Android must support:

1. Customer selection.
2. Product search.
3. Unit selection.
4. Quantity entry.
5. Customer-specific price retrieval.
6. Authorised price override.
7. Discount entry.
8. Tax calculation.
9. Payment terms.
10. Order confirmation.

The mobile interface must not skip business validations performed on web.

### 3.3 Worker Android Application

Worker application remains restricted.

Navigation:

```text
WorkerApp
│
├── Login
│
└── Main
    ├── Assigned Orders
    ├── Order Details
    ├── QR Scanner
    ├── Picking
    ├── Shortage Reporting
    ├── Ready Confirmation
    ├── Dispatch Confirmation
    └── Task History
```

## 4. Shared API Architecture

All three applications use the same backend.

Base URL:

```text
/api/v1
```

Example API groups:

| Module | Endpoints |
|---|---|
| Auth | POST /auth/login, POST /auth/refresh |
| Products | GET, POST, PATCH /products |
| Customers | GET, POST, PATCH /customers |
| Pricing | GET /pricing/resolve |
| Inventory | GET /inventory/stock, POST /inventory/adjustments |
| Orders | GET, POST, PATCH /orders |
| Picking | POST /warehouse/picking |
| Invoices | GET, POST /invoices |
| Payments | GET, POST /payments |
| Accounting | GET /accounting/ledger |
| Purchases | GET, POST /purchases |
| Reports | GET /reports/sales, GET /reports/inventory |
| Users | GET, POST, PATCH /users |

The API client package should be shared between owner web, owner Android and worker Android.

### 4.1 Shared API contracts

Use a common contract definition for request and response structures.

Example:

```typescript
interface CreateOrderRequest {
  customerId: string;
  items: {
    productId: string;
    unitId: string;
    quantity: number;
    requestedPrice?: number;
  }[];
  notes?: string;
  paymentTerms?: string;
}

interface OrderResponse {
  id: string;
  orderNumber: string;
  customerId: string;
  status: string;
  totalAmount: string;
  createdAt: string;
}
```

The backend determines whether `requestedPrice` is permitted for the authenticated user.

The same schema should be used for both owner applications.

## 5. Database Design

Use PostgreSQL with Prisma.

### 5.1 Core tables

**Tenant and access management**

- tenants
- users
- tenant_users
- roles
- permissions
- role_permissions
- user_sessions
- device_registrations

**Products**

- products
- product_categories
- brands
- units
- product_units
- product_barcodes

**Pricing**

- price_lists
- price_list_items
- customer_price_lists
- customer_product_prices
- price_override_logs

**Customers**

- customers
- customer_addresses
- customer_categories

**Inventory**

- warehouses
- stock_balances
- stock_movements
- stock_reservations
- stock_adjustments

**Orders and warehouse**

- orders
- order_items
- order_events
- picking_sessions
- picking_items
- dispatches
- dispatch_items

**Invoices**

- invoices
- invoice_items
- credit_notes
- debit_notes
- delivery_challans

**Accounting**

- accounts
- journal_entries
- journal_lines
- payments
- payment_allocations
- expenses

**Purchasing**

- suppliers
- supplier_addresses
- purchase_orders
- purchase_order_items
- goods_receipts
- goods_receipt_items
- purchase_invoices

**Platform**

- notifications
- notification_preferences
- audit_logs
- tenant_settings
- business_settings
- idempotency_keys
- sync_operations

### 5.2 Data types

- Primary keys: UUID.
- Monetary values: NUMERIC(19,4).
- Quantities: NUMERIC(19,4).
- Exchange rates: NUMERIC(19,8).
- Timestamps: TIMESTAMPTZ.
- JSON metadata: JSONB where appropriate.

Avoid JavaScript floating-point calculations for authoritative financial totals. Use decimal arithmetic.

## 6. Product and Unit Model

Products must support multiple units.

Example:

```text
Product: Cabinet Handle

Base unit: Piece

Unit conversions:
1 Box = 50 Pieces

Selling prices:
1 Piece = ₹12
1 Box = ₹500
```

The database stores the conversion factor and unit-specific prices.

Stock quantities are normalised into the base unit.

QR codes identify the product SKU. They do not encode live inventory quantities.

## 7. Pricing Engine

Pricing hierarchy:

1. Customer-product negotiated price.
2. Customer-assigned price list.
3. Customer-category price list.
4. Default product price.

The backend pricing service returns:

```typescript
interface ResolvedPrice {
  productId: string;
  customerId: string;
  unitId: string;
  unitPrice: string;
  discount: string;
  taxRate: string;
  source: string;
}
```

Rules:

- Prices are resolved server-side.
- Customer-specific prices are applied automatically.
- Manual overrides require permission.
- Overrides are audited.
- Confirmed order items retain immutable price snapshots.
- Both web and Android call the same pricing endpoint.

## 8. Inventory Engine

Inventory must use a stock ledger.

Available stock:

```text
Available Stock = Physical Stock - Reserved Stock
```

Operations:

- Opening stock.
- Purchase receipt.
- Sales reservation.
- Reservation release.
- Sales dispatch.
- Sales return.
- Purchase return.
- Damage.
- Stock adjustment.
- Transfer in/out.

All stock-changing operations must be transactional.

Use row-level locks or an equivalent concurrency strategy to avoid overselling.

Use idempotency keys for retryable operations.

## 9. Order Lifecycle

```text
DRAFT
  |
CONFIRMED
  |
PENDING_WAREHOUSE
  |
PICKING
  |
READY
  |
DISPATCHED
  |
DELIVERED
```

Additional states:

- PARTIALLY_FULFILLED
- ON_HOLD
- CANCELLED
- RETURNED

The backend owns state transitions.

An owner can create and manage orders from web or Android.

Warehouse workers can only perform permitted picking and dispatch actions.

### 9.1 Order creation

1. Select customer.
2. Retrieve applicable customer pricing.
3. Add products and units.
4. Validate stock.
5. Calculate taxes and totals.
6. Save draft or confirm order.
7. Reserve stock on confirmation.
8. Notify warehouse workers.

### 9.2 Picking

1. Worker receives order.
2. Worker scans product QR.
3. Backend validates SKU.
4. Worker confirms picked quantity.
5. System tracks picked and remaining quantities.
6. Worker marks picking complete.
7. Order becomes READY when the fulfilment conditions are met.

Partial fulfilment must be supported.

## 10. Invoice and Accounting Engine

Invoice generation and posting must be handled by the backend.

The business can generate documents from either owner application.

Invoice workflow:

```text
Order
  |
Invoice Draft
  |
Validation
  |
Invoice Posting
  |
Accounting Entries
  |
Customer Ledger Update
```

The exact legal document and posting timing must be configured to comply with applicable Indian GST and accounting rules. A warehouse-ready event must not automatically be treated as the legally correct invoice date without CA validation.

### 10.1 Accounting examples

Credit sale:

```text
Dr Accounts Receivable
    Cr Sales Revenue
    Cr GST Output
```

Payment received:

```text
Dr Cash / Bank
    Cr Accounts Receivable
```

Inventory cost recognition:

```text
Dr Cost of Goods Sold
    Cr Inventory
```

Purchase:

```text
Dr Inventory
Dr Eligible GST Input
    Cr Accounts Payable
```

All posted journal entries must balance.

## 11. Payments

Supported payment methods:

- Cash.
- UPI.
- Bank transfer.
- Cheque.
- Other configured methods.

Payment records must support:

- Partial payments.
- Multiple invoices per payment.
- Advances.
- Payment allocation.
- Unallocated balances.
- Reconciliation.

Payments created on Android and web must update the same customer ledger.

## 12. Real-Time Architecture

Use Socket.IO for active application sessions.

Suggested events:

```text
order.created
order.updated
order.confirmed
order.picking_started
order.ready
order.dispatched

inventory.updated
inventory.low_stock

invoice.created
invoice.posted

payment.recorded
customer.updated

notification.created
```

Suggested rooms:

```text
tenant:{tenantId}
user:{userId}
warehouse:{warehouseId}
order:{orderId}
```

The backend must commit database transactions before emitting real-time events.

Socket.IO events are notifications, not the source of truth. Clients should refetch authoritative data when reconnecting.

## 13. Android Notifications

Use Firebase Cloud Messaging.

Owner notifications:

- New order activity.
- Order ready.
- Order dispatched.
- Payment received.
- Low stock.
- Customer outstanding payment alerts.
- Important business notifications.

Worker notifications:

- New order assignment.
- Order priority update.
- Picking task.
- Dispatch task.

Notifications must respect user roles and preferences.

## 14. Offline and Synchronisation Strategy

The owner Android app should support safe offline operation, without compromising accounting or stock consistency.

### Offline-supported operations

- View previously cached products.
- View previously cached customers.
- View cached order history.
- Save an order as a local draft.
- Prepare a purchase draft.
- Prepare an expense draft.
- Prepare stock-count observations.

### Online-required operations

- Confirm sales orders.
- Reserve stock.
- Post invoices.
- Record final payments.
- Post journal entries.
- Make stock adjustments.
- Dispatch orders.

These operations require authoritative server validation.

### Synchronisation architecture

```text
Android Action
      |
      v
Local Draft Storage
      |
      v
Network Available?
      |
  ┌───┴────┐
  |        |
 No       Yes
  |        |
Queue    API Request
  |        |
  └───┬────┘
      |
Server Validation
      |
Database Transaction
      |
Return Authoritative Result
      |
Update Local Cache
```

Requirements:

- UUID-based local identifiers.
- Idempotency keys.
- Retry handling.
- Conflict detection.
- Explicit sync status.
- No silent overwrites.
- Server-authoritative financial and inventory data.

Offline drafts should be clearly distinguished from confirmed business records.

## 15. Authentication and Permissions

All applications use the same authentication and authorisation system.

Example roles:

- SUPER_ADMIN
- BUSINESS_OWNER
- ADMIN
- ACCOUNTANT
- SALES
- WAREHOUSE_MANAGER
- WAREHOUSE_WORKER

Permissions must be granular.

Examples:

```text
product.read
product.create
product.update

inventory.read
inventory.add
inventory.adjust

order.read
order.create
order.confirm
order.cancel

invoice.read
invoice.create
invoice.post

payment.read
payment.create

accounting.read
accounting.manage

user.manage
settings.manage
```

The interface may hide unavailable actions, but the backend must always enforce permissions.

A user with permission to create an invoice on web must also be able to do so on Android.

## 16. Audit Logging

Record:

- User ID.
- Tenant ID.
- Action.
- Entity type.
- Entity ID.
- Previous values where appropriate.
- New values where appropriate.
- Timestamp.
- Device/platform metadata.
- Request ID.

Sensitive actions requiring audit records include:

- Price changes.
- Manual price overrides.
- Stock adjustments.
- Order cancellation.
- Invoice posting and reversal.
- Payment recording and reversal.
- Journal entry changes.
- Permission changes.

## 17. Reporting

All reports must be generated from backend services.

Required reports:

- Daily sales.
- Monthly sales.
- Customer-wise sales.
- Product-wise sales.
- Inventory valuation.
- Low-stock report.
- Customer outstanding.
- Supplier outstanding.
- Payment collection.
- Purchase report.
- Profit and loss.
- Trial balance.
- Balance sheet.

Web and Android must display the same underlying report results.

The web app can use larger tables and exports. Android can use mobile-friendly summaries, filters and downloadable files.

## 18. Testing Strategy

### Backend

- Unit tests for pricing engine.
- Unit tests for tax calculations.
- Inventory transaction tests.
- Double-entry accounting tests.
- Tenant isolation tests.
- Permission tests.
- API integration tests.
- Idempotency and concurrency tests.

### Owner Web

- Module functionality tests.
- Form validation.
- Permission visibility.
- API integration.
- Financial workflow testing.

### Owner Android

- All owner modules must have functional coverage.
- Test order creation and confirmation.
- Test pricing and discounts.
- Test invoice generation.
- Test payment allocation.
- Test accounting access.
- Test offline drafts and sync.
- Test notifications.
- Test QR scanning.

### Worker Android

- QR scanning.
- Picking.
- Quantity validation.
- Shortage reporting.
- Ready confirmation.
- Dispatch confirmation.
- Notification delivery.

### Cross-platform parity tests

A mandatory parity test suite must verify that the same authorised operation produces equivalent business results regardless of whether it originates from web or Android.

Examples:

1. Create customer on web, retrieve on Android.
2. Create order on Android, retrieve on web.
3. Change product pricing on Android, use updated price on web.
4. Record payment on web, verify customer ledger on Android.
5. Generate invoice on Android, download it on web.
6. Post accounting transaction from either platform and verify identical ledger entries.

## 19. Implementation Roadmap

### Phase 1 — Foundation

- Monorepo setup.
- PostgreSQL schema.
- Prisma setup.
- NestJS modules.
- Authentication.
- Tenant isolation.
- Shared API contracts.

### Phase 2 — Core business logic

- Product catalogue.
- Customers.
- Units and conversions.
- Pricing engine.
- Inventory ledger.
- Stock reservations.

### Phase 3 — Sales and warehouse

- Order management.
- Warehouse picking.
- QR scanning.
- Dispatch.
- Real-time updates.

### Phase 4 — Finance

- Invoice generation.
- Customer ledger.
- Payments.
- Accounting.
- Supplier ledger.
- Purchase management.

### Phase 5 — Owner Web

- Dashboard.
- Products.
- Customers.
- Orders.
- Inventory.
- Accounting.
- Reports.
- Administration.

### Phase 6 — Owner Android

Implement the same business modules as web:

- Dashboard.
- Products.
- Inventory.
- Customers.
- Pricing.
- Orders.
- Warehouse monitoring.
- Invoices.
- Payments.
- Accounting.
- Purchases.
- Reports.
- Administration.

### Phase 7 — Worker Android

- Worker authentication.
- Assigned orders.
- QR scanner.
- Picking.
- Ready confirmation.
- Dispatch.

### Phase 8 — Hardening and deployment

- Cross-platform parity tests.
- Security testing.
- Offline sync testing.
- Performance testing.
- Production deployment.
- Monitoring and backups.

## 20. Architectural Decisions

| Decision | Choice |
|---|---|
| Backend architecture | Modular monolith |
| Owner web | Next.js |
| Owner Android | React Native + Expo |
| Worker Android | React Native + Expo |
| Backend | NestJS |
| Database | PostgreSQL |
| ORM | Prisma |
| API | REST |
| Real-time | Socket.IO |
| Notifications | Firebase Cloud Messaging |
| Offline support | Local drafts and controlled sync |
| Authentication | Shared authentication service |
| Business logic | Backend only |
| Owner feature parity | Mandatory |
| Multi-tenancy | Supported from foundation |

## 21. Final Architecture Requirement

The owner web and owner Android applications are two interfaces to the same business management system.

They must have:

- The same business modules.
- The same supported operations.
- The same permissions.
- The same pricing engine.
- The same inventory rules.
- The same accounting rules.
- The same reporting calculations.
- The same validation and approval workflows.

Only the interface and device-specific interaction should differ.

The warehouse worker Android application remains a separate, restricted experience.

This architecture ensures that the business can be managed entirely from a desktop or an Android phone without maintaining two separate systems or duplicating business logic.