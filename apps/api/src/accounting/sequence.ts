import { Tx } from '../prisma/prisma.service';
import { financialYear } from '../common/dates';

/**
 * Next number in a per-tenant, per-financial-year series, e.g. INV/2026-27/00001.
 * The upsert takes a row lock held until commit, and a rollback undoes the increment,
 * so numbers are consecutive with no gaps (a GST requirement for invoices).
 */
export async function nextDocumentNumber(tx: Tx, tenantId: string, prefix: string, date: Date) {
  const fy = financialYear(date);
  const key = `${prefix}/${fy}`;
  const rows = await tx.$queryRaw<{ n: number }[]>`
    INSERT INTO document_sequences (tenant_id, key, next) VALUES (${tenantId}::uuid, ${key}, 2)
    ON CONFLICT (tenant_id, key) DO UPDATE SET next = document_sequences.next + 1
    RETURNING next - 1 AS n`;
  // 5 digits = 99,999 documents per series per year; GST caps invoice numbers at 16 chars
  return `${key}/${String(rows[0].n).padStart(5, '0')}`;
}
