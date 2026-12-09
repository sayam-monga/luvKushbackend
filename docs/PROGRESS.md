# Build progress (tracks LLD §19 roadmap)

## Done: Phase 1 (Foundation)
- pnpm monorepo, shared `@wholesaleos/contracts` (Zod)
- Postgres + Prisma schema for tenancy/access, catalogue, pricing, customers, inventory, audit, idempotency
- Auth: argon2 passwords, 15-min JWT, rotating refresh tokens with replay detection, per-device sessions, tenant selection
- Tenant isolation: tenant from the token only; every query scoped; cross-tenant references rejected (`assertTenantRefs`)
- Granular permissions + 6 seeded system roles; enforced by a global guard
- Audit log (append-only at DB level), request ids, platform tagging, rate limiting, helmet

## Done: Phase 2 (Core business logic)
- Products with multi-unit conversions (immutable factors), barcodes/QR lookup, categories, brands
- Customers with categories, addresses, credit limit, payment terms, optimistic versioning
- Pricing engine: negotiated → customer list → category list → default; validity windows; override hook with permission + log
- Inventory ledger: base-unit normalisation, row locks (`SELECT … FOR UPDATE`), reservations, idempotency keys,
  DB CHECK constraints (no negative / over-reserved stock), append-only movements

## Next
- Phase 3: orders + lifecycle state machine, picking/dispatch, Socket.IO events after commit
- Phase 4: invoices (GST), double-entry accounting, payments/allocations, suppliers, purchases
- Phase 5–7: owner web (Next.js), owner Android (Expo), worker Android (Expo)
- Postgres row-level security as a second tenant-isolation layer

## Open business decisions (SDD §12): need owner/CA input
- Invoice posting point (ready vs dispatch vs manual); currently a tenant setting defaulting to MANUAL
- GST rounding rules, intra/inter-state split rules
- Credit-limit behaviour (block vs warn), return/cancellation rules
- Single vs multiple warehouses (schema already supports many)
