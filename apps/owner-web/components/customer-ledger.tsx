'use client';

import type { LedgerEntry } from '@wholesaleos/contracts';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { customersApi } from '@/lib/api/endpoints';
import type { Customer } from '@/lib/api/types';
import { useAuth, useFeatures } from '@/lib/auth';
import { amount, date, money, todayIso } from '@/lib/format';
import { Button, Card, EmptyState, ErrorState, Field, Input, Loading, table } from './ui';

const TYPE_LABEL: Record<LedgerEntry['type'], string> = {
  OPENING_BALANCE: 'Opening balance',
  INVOICE: 'Sale',
  INVOICE_CANCELLED: 'Sale cancelled',
  PAYMENT: 'Receipt',
  PAYMENT_REVERSED: 'Receipt reversed',
  ADJUSTMENT: 'Adjustment',
};

/** Ledger balance with Dr/Cr suffix, the convention Indian accountants read on statements. */
function Bal({ v }: { v: string }) {
  const n = Number(v);
  if (n === 0) return <span className="text-zinc-500">{money(0)}</span>;
  return (
    <span className={n < 0 ? 'text-emerald-700' : 'text-zinc-900'}>
      {money(Math.abs(n))} <span className="inline-block w-5 text-left text-[11px] font-medium text-zinc-500">{n < 0 ? 'Cr' : 'Dr'}</span>
    </span>
  );
}

function docHref(e: LedgerEntry) {
  if (!e.documentId) return null;
  if (e.type === 'PAYMENT' || e.type === 'PAYMENT_REVERSED') return `/payments/${e.documentId}`;
  if (e.type === 'INVOICE' || e.type === 'INVOICE_CANCELLED' || e.type === 'OPENING_BALANCE') return `/invoices/${e.documentId}`;
  return null;
}

export function CustomerLedgerView({ customer }: { customer: Customer }) {
  const { session } = useAuth();
  const { gst } = useFeatures();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const q = useQuery({
    queryKey: ['ledger', customer.id, from, to],
    queryFn: () => customersApi.ledger(customer.id, { from: from || undefined, to: to || undefined }),
  });
  const l = q.data;
  const billing = customer.addresses.find((a) => a.type === 'BILLING') ?? customer.addresses[0];

  return (
    <Card className="print-area">
      <div className="no-print flex flex-wrap items-end gap-3 border-b border-zinc-200 p-3">
        <Field label="From" htmlFor="l-from"><Input id="l-from" type="date" value={from} max={to || todayIso()} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To" htmlFor="l-to"><Input id="l-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
        {(from || to) && <Button size="md" variant="ghost" onClick={() => { setFrom(''); setTo(''); }}>All time</Button>}
        <div className="ml-auto">
          <Button onClick={() => window.print()} disabled={!l}>Print statement</Button>
        </div>
      </div>

      {/* Print header: only on paper */}
      <div className="print-only mb-3">
        <div className="flex justify-between">
          <div>
            <div className="text-base font-bold">{session?.tenant.name}</div>
            <div className="text-xs">Statement of account</div>
          </div>
          <div className="text-right text-xs">
            <div>Period: {l?.from ? date(l.from) : 'Beginning'} to {l?.to ? date(l.to) : date(new Date())}</div>
            <div>Printed {date(new Date())}</div>
          </div>
        </div>
        <div className="mt-2 border-t border-zinc-300 pt-2 text-xs">
          <div className="font-semibold">{customer.name} ({customer.code})</div>
          {billing && <div>{[billing.line1, billing.line2, billing.city, billing.state, billing.pincode].filter(Boolean).join(', ')}</div>}
          {gst && customer.gstin && <div>GSTIN: {customer.gstin}</div>}
          {customer.phone && <div>Phone: {customer.phone}</div>}
        </div>
      </div>

      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : l ? (
        l.entries.length === 0 && Number(l.openingBalance) === 0 ? (
          <EmptyState title="No transactions in this period" body="Bills and payments for this customer will appear here." />
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead className={table.thead}>
                <tr>
                  <th className={table.th}>Date</th>
                  <th className={table.th}>Type</th>
                  <th className={table.th}>Doc no.</th>
                  <th className={table.th}>Description</th>
                  <th className={table.thNum}>Debit (₹)</th>
                  <th className={table.thNum}>Credit (₹)</th>
                  <th className={table.thNum}>Balance</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-zinc-200 bg-zinc-50 font-medium">
                  <td className={table.td}>{l.from ? date(l.from) : ''}</td>
                  <td className={table.td} colSpan={3}>Opening balance</td>
                  <td className={table.tdNum} />
                  <td className={table.tdNum} />
                  <td className={table.tdNum}><Bal v={l.openingBalance} /></td>
                </tr>
                {l.entries.map((e, i) => {
                  const href = docHref(e);
                  return (
                    <tr key={`${e.documentId ?? 'x'}-${i}`} className={table.tr}>
                      <td className={`${table.td} whitespace-nowrap`}>{date(e.date)}</td>
                      <td className={`${table.td} whitespace-nowrap`}>{TYPE_LABEL[e.type] ?? e.type}</td>
                      <td className={`${table.td} whitespace-nowrap`}>
                        {href && e.documentNumber ? <Link href={href} className="text-zinc-900 underline-offset-2 hover:underline">{e.documentNumber}</Link> : e.documentNumber}
                      </td>
                      <td className={`${table.td} text-zinc-600`}>{e.description.charAt(0).toUpperCase() + e.description.slice(1)}</td>
                      <td className={table.tdNum}>{Number(e.debit) ? amount(e.debit) : ''}</td>
                      <td className={table.tdNum}>{Number(e.credit) ? amount(e.credit) : ''}</td>
                      <td className={table.tdNum}><Bal v={e.balance} /></td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-zinc-300 bg-zinc-50 font-semibold">
                  <td className={table.td} colSpan={4}>Closing balance{l.to ? ` as of ${date(l.to)}` : ''}</td>
                  <td className={table.tdNum}>{amount(l.totalDebit)}</td>
                  <td className={table.tdNum}>{amount(l.totalCredit)}</td>
                  <td className={table.tdNum}><Bal v={l.closingBalance} /></td>
                </tr>
              </tfoot>
            </table>
            <p className="px-3 py-2 text-xs text-zinc-500">Dr = amount the customer owes you. Cr = advance held from the customer.</p>
          </div>
        )
      ) : null}
    </Card>
  );
}
