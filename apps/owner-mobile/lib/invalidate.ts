import type { QueryClient } from '@tanstack/react-query';

/** Everything that depends on bills, payments or stock; mirrors the web app's invalidation lists. */
export function invalidateMoney(qc: QueryClient) {
  for (const k of ['invoices', 'invoice', 'ledger', 'outstanding', 'outstanding-report', 'dashboard', 'stock', 'payments', 'payment']) {
    void qc.invalidateQueries({ queryKey: [k] });
  }
}
