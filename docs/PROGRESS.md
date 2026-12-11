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

## Done: Billing, collections and customer ledger (pulled forward from Phase 4 at the owner's request)
- Direct billing (no order needed): drafts, post, cancel. Prices from the pricing engine, GST per line
  (CGST+SGST intra-state, IGST inter-state, place of supply from GSTIN), rupee round-off, credit-limit warning
- Posting assigns gap-free `INV/<FY>/00001` numbers, freezes seller/buyer details, deducts stock, books the receivable
- Manual payment collection: cash, cheque (number required), UPI, bank transfer. Auto-applied to the oldest
  bills first, or to chosen bills; any excess is kept as an advance and used by the next bill automatically
- Reversal and cheque bounce: bills re-open, ledger debited back. Cancelling a paid bill turns its payments into advance
- Opening balances (owed or advance) for customers migrated from another system, collected first
- Customer ledger/statement with running balance and period opening balance, outstanding + aging, outstanding report,
  dashboard summary, trial balance
- Double-entry journal underneath; DB enforces balanced, append-only journals and paid ≤ total

## Done: Orders, warehouse packing and live alerts
- Owner creates an order (from web or phone): prices resolved server-side, stock reserved, warehouse alerted at once
- Warehouse workers see the order WITHOUT prices, start packing (one packer per order, takeover allowed), scan package QRs
  (each scan counts one unit of the line), correct counts, report shortages, press Order ready
- Owner is alerted when ready, then bills the order: bill uses packed quantities at the agreed prices; reservation becomes the real stock deduction
- Owner can pack an order himself with the same endpoints
- Live updates over Socket.IO (after commit) + Expo push notifications + inbox. Workers can book incoming stock (STOCK_ADD only)
- Prices are blanked server-side for roles without pricing.read

## Done: Sticker (box-level) stock tracking
- Blank numbered stickers (WQ-000001...) are registered in batches (POST /qr/batches) and printed from the QR sheets page
- Receiving: scan a blank sticker, pick the product, confirm the quantity in the box (default usual box, adjustable) -> sticker is bound, stock rises by that amount
- Packing: scanning a sticker takes the quantity the order needs (adjustable) from that box; the box stays active with the rest; undo/cancel puts it back
- Existing stock can be labelled without changing counts (TAG_EXISTING, owner/manager); reconciliation shows labelled vs unlabelled stock
- Loose (unlabelled) stock can still be packed by count, but only up to the unlabelled amount
- Void + replace a lost/damaged sticker moves its remaining quantity; box count corrections write a stock adjustment
- Part boxes bill per base unit at the same rate; whole boxes bill in the ordered unit

## Decisions taken (change if needed)
- Posting an invoice deducts stock (simple wholesale billing). With orders/dispatch later this becomes configurable
- No credit limits (owner decision, 2026-12-09)
- Cheques: received → Cheques in Hand (customer's dues drop immediately) → optional Deposited → Cleared into Bank.
  Bounce allowed until cleared; afterwards use payment reversal (owner decision, 2026-12-09)
- Payment UI is amount-only: money reduces what the customer owes; matching to individual bills happens
  automatically, oldest first, and is not shown as a choice (owner decision, 2026-12-09)
- Cancelling is allowed for posted invoices; a GST credit-note flow comes with returns

## Next
- Phase 3: orders + lifecycle state machine, picking/dispatch, Socket.IO events after commit
- Phase 4 remainder: credit notes/returns, expenses, suppliers, purchases, P&L/balance sheet, PDF invoices
- Phase 5–7: owner web (Next.js), owner Android (Expo), worker Android (Expo)
- Postgres row-level security as a second tenant-isolation layer

## Open business decisions (SDD §12): need owner/CA input
- Invoice posting point (ready vs dispatch vs manual); currently a tenant setting defaulting to MANUAL
- GST rounding rules, intra/inter-state split rules
- Credit-limit behaviour (block vs warn), return/cancellation rules
- Single vs multiple warehouses (schema already supports many)
