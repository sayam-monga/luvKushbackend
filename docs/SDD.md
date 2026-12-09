# WholesaleOS — Software Design Document (SDD)

**Version:** 1.1  
**Status:** Updated architecture  
**Product:** Multi-platform wholesale ERP and inventory management system

## 1. Executive Summary

WholesaleOS is a multi-platform wholesale business management system designed for hardware and home decor distributors.

The platform will consist of three applications:

1. **Owner Web Application:** Full business management through a desktop browser.
2. **Owner Android Application:** Full business management through an Android smartphone, with the same functional capabilities as the web application.
3. **Warehouse Worker Android Application:** A simplified, role-restricted application for stock handling, order picking, QR scanning and dispatch.

All applications communicate with a shared backend and database. Business data, permissions, pricing, inventory and accounting rules are centralised so that actions performed on one application are reflected across all other applications.

## 2. Core Architecture Principle

### Full owner functionality parity

The web and owner Android applications must support the same business capabilities.

The difference is presentation and interaction, not functionality.

For example:

- An order created on Android must appear on the web dashboard.
- A customer created on the web must be available on Android.
- An invoice generated on Android must be visible and downloadable on the web.
- A payment recorded on the web must immediately update the Android customer ledger.
- A product price changed on Android must be reflected in subsequent orders created on the web.
- Accounting entries and reports must use the same backend calculations on both platforms.

No financial, inventory or order-processing business logic should be implemented independently in the frontend applications.

## 3. Application Architecture

### 3.1 Owner Web Application

**Technology:** Next.js, React, TypeScript, Tailwind CSS.

The web application will be optimised for detailed business operations and larger screens.

Modules:

- Business dashboard
- Product catalogue
- Categories and brands
- Inventory and stock management
- Customer management
- Customer-specific pricing
- Supplier management
- Sales orders
- Warehouse order monitoring
- Picking and dispatch monitoring
- Sales invoices
- GST documents
- Customer and supplier ledgers
- Payments and payment allocations
- Accounting and journal entries
- Expenses
- Purchase orders and purchase receipts
- Returns and adjustments
- Business reports
- User management and permissions
- Tenant and business settings

### 3.2 Owner Android Application

**Technology:** React Native + Expo + TypeScript.

The owner Android application must support the same functional modules as the web application.

It should be designed for mobile-first usage, with responsive layouts, touch-friendly controls and mobile-specific features.

Owner Android modules:

| Module | Required capabilities |
|---|---|
| Dashboard | Sales, revenue, receivables, stock and order metrics |
| Products | Create, edit, search, categorise and manage products |
| Inventory | View stock, add stock, adjust stock, track movements |
| Customers | Create, edit, view history and customer details |
| Pricing | Customer-specific prices and price lists |
| Orders | Create, edit drafts, confirm, cancel and track orders |
| Warehouse | Monitor picking, ready and dispatch status |
| Invoices | Generate, view, download and share invoices |
| Payments | Record, allocate and reconcile payments |
| Accounting | Ledgers, journal entries, accounts and expenses |
| Suppliers | Manage suppliers and supplier balances |
| Purchases | Purchase orders, goods receipts and purchase invoices |
| Returns | Process sales and purchase returns |
| Reports | Sales, inventory, profitability and financial reports |
| Administration | Users, roles, permissions and settings |

Mobile-specific capabilities:

- Camera-based QR and barcode scanning.
- PDF invoice viewing and sharing.
- Android push notifications.
- Biometric app unlock where supported.
- Native share sheet for invoices and reports.
- Optional offline draft creation with safe synchronisation.
- Search and quick actions.
- Deep links to orders, invoices and customers from notifications.

### 3.3 Warehouse Worker Android Application

**Technology:** React Native + Expo.

This application is separate from the owner experience and uses restricted permissions.

Capabilities:

- View assigned incoming orders.
- Receive notifications with a distinctive sound.
- Scan product QR codes.
- Verify product and quantity.
- Pick items for orders.
- Report shortages and damaged stock.
- Mark orders ready.
- Confirm physical dispatch.
- View permitted stock addition tasks.
- View assigned task history.

Workers cannot access accounting, business financial reports, customer credit limits or sensitive customer pricing unless explicitly authorised.

## 4. Backend Architecture

**Technology:** Node.js + NestJS + TypeScript.

The backend is the single source of truth for all applications.

Architecture: Modular monolith initially.

Core modules:

- Authentication
- Tenant management
- User and role management
- Product catalogue
- Units and conversions
- Pricing engine
- Customer management
- Supplier management
- Inventory
- Sales orders
- Warehouse operations
- Picking and dispatch
- Invoicing
- Payments
- Accounting
- Purchasing
- Reporting
- Notifications
- Audit logs
- File and document generation

All applications use versioned REST APIs under `/api/v1`.

Socket.IO provides real-time updates. Firebase Cloud Messaging handles Android push notifications.

## 5. Shared Database

**Database:** PostgreSQL  
**ORM:** Prisma

The database stores all business information centrally.

Major entities:

- Tenants
- Users
- Roles and permissions
- Products
- Categories
- Brands
- Units
- Product unit conversions
- Product barcodes and QR identifiers
- Price lists
- Customer-specific product prices
- Customers
- Suppliers
- Warehouses
- Stock balances
- Stock movements
- Stock reservations
- Sales orders
- Order items
- Picking sessions
- Dispatches
- Invoices
- Payments
- Payment allocations
- Accounts
- Journal entries
- Journal lines
- Purchase orders
- Goods receipts
- Purchase invoices
- Returns
- Notifications
- Audit logs

Every tenant-owned record must be protected by tenant isolation.

## 6. Business Workflows

### 6.1 Sales order workflow

1. Owner selects a customer.
2. System retrieves applicable customer pricing.
3. Owner adds products and quantities.
4. System calculates taxes and totals.
5. Owner confirms the order.
6. Backend validates and reserves stock.
7. Warehouse workers receive the order.
8. Workers pick and scan products.
9. Order is marked ready.
10. Invoice is generated and posted according to the configured legal workflow.
11. Dispatch is confirmed.
12. Inventory and accounting records are updated.

The same workflow must be available from web and Android.

### 6.2 Inventory workflow

Inventory can be managed from either owner application.

Stock operations include:

- Opening stock.
- Purchase receipt.
- Manual stock adjustment.
- Damage and loss.
- Sales return.
- Purchase return.
- Warehouse transfer, when additional warehouses are introduced.

All stock changes must be recorded through the inventory service and an auditable stock ledger.

### 6.3 Accounting workflow

The accounting engine must use double-entry bookkeeping.

Supported functionality:

- Chart of accounts.
- Customer receivables.
- Supplier payables.
- Cash and bank accounts.
- Sales and purchase accounting.
- Payment allocation.
- Partial payments.
- Customer advances.
- Expenses.
- Credit notes and debit notes.
- Journal entries.
- Trial balance.
- Profit and loss.
- Balance sheet.
- Cash flow and account ledgers.

Posted financial records cannot be silently edited or deleted. Corrections require appropriate reversal or adjustment documents.

## 7. Technology Stack

| Layer | Technology |
|---|---|
| Owner web | Next.js + React + TypeScript |
| Owner Android | React Native + Expo |
| Worker Android | React Native + Expo |
| Backend | NestJS + Node.js |
| Database | PostgreSQL |
| ORM | Prisma |
| API | REST |
| Real-time | Socket.IO |
| Push notifications | Firebase Cloud Messaging |
| Authentication | JWT / secure session strategy |
| Background jobs | Redis + BullMQ |
| Document storage | S3-compatible storage |
| PDF generation | Server-side PDF service |
| Hosting | AWS or managed cloud |

## 8. Multi-platform Architecture Rules

1. Web and owner Android must consume the same backend APIs.
2. Business rules must live in backend services.
3. Role and permission checks must be performed server-side.
4. The backend must calculate prices, taxes, balances and stock.
5. The frontend must not directly manipulate accounting balances.
6. All important operations must create audit records.
7. Financial operations must be transactional.
8. Real-time events must be emitted after database commits.
9. Android offline functionality must never silently overwrite newer server data.
10. UI differences are acceptable; business capability differences are not.

## 9. Multi-tenant Readiness

The platform should support multiple independent businesses in the future.

Each tenant has its own:

- Users
- Products
- Customers
- Suppliers
- Warehouses
- Prices
- Orders
- Inventory
- Invoices
- Accounts
- Reports
- Settings

Tenant isolation must be enforced through authenticated tenant context and database safeguards.

## 10. Security

- Role-based access control.
- Tenant-level data isolation.
- Secure authentication and token refresh.
- Encrypted transport.
- Audit logs for sensitive operations.
- Permission checks for financial actions.
- Server-side validation.
- Rate limiting.
- Secure file access.
- Device/session management.

## 11. Development Roadmap

1. Finalise requirements and database design.
2. Create PostgreSQL schema and Prisma models.
3. Implement authentication and tenant isolation.
4. Implement products, customers and pricing.
5. Implement inventory and stock ledger.
6. Implement orders and warehouse operations.
7. Implement invoicing and accounting.
8. Implement purchasing and reporting.
9. Build owner web application.
10. Build full-functionality owner Android application.
11. Build warehouse worker Android application.
12. Implement notifications and offline draft synchronisation.
13. Testing, security review and deployment.

## 12. Important Business Decisions

The following decisions remain configurable or require confirmation:

- GST and invoice document rules.
- Whether invoice posting occurs at ready, dispatch or another legally appropriate point.
- Tax treatment and rounding rules.
- Credit limits and payment terms.
- Return and cancellation rules.
- Offline Android capabilities.
- User-specific approval limits.
- Whether additional warehouses will be introduced.

**Architecture decision:** WholesaleOS is a shared-backend, three-application platform. The owner web and Android applications have full feature parity, while the warehouse worker application is intentionally restricted.