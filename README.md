# WholesaleOS

Multi-platform wholesale ERP for hardware and home-decor distributors.
Design: [`docs/SDD.md`](docs/SDD.md) (what) and [`docs/LLD.md`](docs/LLD.md) (how).

## Layout
```
apps/api            NestJS backend: the single source of truth for every business rule
packages/contracts  Zod schemas + types shared by API, owner-web, owner-mobile, worker-mobile
infrastructure/     docker-compose for Postgres 16 (port 5544) and Redis 7 (port 6390)
docs/               SDD, LLD, progress tracker
```

## Run locally
```bash
pnpm install
pnpm db:up                                  # Postgres + Redis in Docker
cp apps/api/.env.example apps/api/.env      # set JWT_ACCESS_SECRET (32+ chars)
pnpm --filter @wholesaleos/contracts build
cd apps/api && npx prisma migrate dev && cd ../..
pnpm dev:api                                # http://localhost:4000/api/v1/health
pnpm --filter @wholesaleos/api seed         # demo tenant (API must be running)
pnpm --filter @wholesaleos/api test         # unit + e2e (uses a separate wholesaleos_test DB)
```
Demo login after seeding: `demo-owner@wholesaleos.local` / `demo-password-123`.

## Client conventions
- `Authorization: Bearer <accessToken>` (15 min). Refresh with `POST /auth/refresh` (rotating, 30 days).
- `X-Client-Platform: web | owner-android | worker-android`: recorded in audit logs, never changes business rules.
- `Idempotency-Key: <uuid>` on retryable writes (stock adjustments today; orders/payments next).
- Money and quantities are decimal **strings** with 4 places. Never compute totals client-side.
- Updates to products/customers send `version`; a `409 STALE_VERSION` means reload, don't overwrite.
- Errors: `{ statusCode, code, message, requestId, ... }`. `422` = business rule, `403 PERMISSION_DENIED` lists `missing`.

## API (v1)
| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register-tenant`, `POST /auth/login` (may return `tenant_selection_required`), `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `GET/DELETE /auth/sessions[/:id]` |
| Users | `GET/POST /users`, `PATCH /users/:id`, `GET /roles` |
| Catalogue | `GET/POST /products`, `GET/PATCH /products/:id`, `GET /products/by-code/:code` (QR/barcode), `GET/POST /units`, `/categories`, `/brands` |
| Customers | `GET/POST /customers`, `GET/PATCH /customers/:id`, `POST /customers/:id/addresses`, `GET/POST /customer-categories` |
| Pricing | `GET /pricing/resolve?customerId&productId&unitId`, `GET/POST /price-lists`, `GET/PUT /price-lists/:id/items`, `GET/PUT /customers/:id/prices` |
| Inventory | `GET /inventory/stock`, `GET /inventory/movements`, `POST /inventory/adjustments`, `GET /warehouses` |
| Billing | `GET/POST /invoices` (`post:true` saves+posts), `GET/PUT/DELETE /invoices/:id` (drafts), `POST /invoices/:id/post`, `POST /invoices/:id/cancel` |
| Payments | `GET/POST /payments`, `GET /payments/:id`, `POST /payments/:id/allocate`, `POST /payments/:id/deposit`, `POST /payments/:id/clear`, `POST /payments/:id/reverse` (`bounced:true` for cheques) |
| Ledger | `GET /customers/:id/ledger?from&to`, `GET /customers/:id/outstanding`, `POST /customers/:id/opening-balance` |
| Reports | `GET /reports/outstanding`, `GET /dashboard/summary`, `GET /accounting/accounts`, `GET /accounting/trial-balance` |
| Orders | `GET/POST /orders`, `GET /orders/:id`, `POST /orders/:id/start`, `/scan`, `/items/:itemId/picked`, `/items/:itemId/short`, `/ready`, `/cancel`, `/invoice` |
| Alerts | `POST/DELETE /devices` (Expo push token), `GET /notifications`, `POST /notifications/:id/read`; Socket.IO at the API origin with `auth: { token }` |
| Platform | `GET /health`, `GET /audit-logs` |
