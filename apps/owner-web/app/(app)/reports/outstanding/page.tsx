'use client';

import type { OutstandingReportRow } from '@wholesaleos/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Button, Card, cn, EmptyState, ErrorState, Input, Loading, PageHeader, table } from '@/components/ui';
import { reportsApi } from '@/lib/api/endpoints';
import { amount, date, money } from '@/lib/format';

type SortKey = 'customerName' | 'balance' | 'overdueAmount' | 'current' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90_plus' | 'lastPaymentDate';

const COLS: { key: SortKey; label: string; num: boolean }[] = [
  { key: 'customerName', label: 'Customer', num: false },
  { key: 'balance', label: 'Balance', num: true },
  { key: 'overdueAmount', label: 'Overdue', num: true },
  { key: 'current', label: 'Not due', num: true },
  { key: 'd1_30', label: '1-30 d', num: true },
  { key: 'd31_60', label: '31-60 d', num: true },
  { key: 'd61_90', label: '61-90 d', num: true },
  { key: 'd90_plus', label: '90+ d', num: true },
  { key: 'lastPaymentDate', label: 'Last payment', num: false },
];

function valueOf(r: OutstandingReportRow, k: SortKey): string | number {
  if (k === 'customerName') return r.customerName.toLowerCase();
  if (k === 'lastPaymentDate') return r.lastPaymentDate ?? '';
  if (k === 'balance' || k === 'overdueAmount') return Number(r[k]);
  return Number(r.aging[k]);
}

function csvEscape(v: string) {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export default function OutstandingReportPage() {
  const router = useRouter();
  const q = useQuery({ queryKey: ['outstanding-report'], queryFn: reportsApi.outstanding });
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'balance', dir: -1 });
  const [search, setSearch] = useState('');
  const [hideSettled, setHideSettled] = useState(true);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (q.data ?? [])
      .filter((r) => !hideSettled || Number(r.balance) !== 0)
      .filter((r) => !s || r.customerName.toLowerCase().includes(s) || r.customerCode.toLowerCase().includes(s) || (r.phone ?? '').includes(s))
      .sort((a, b) => {
        const x = valueOf(a, sort.key), y = valueOf(b, sort.key);
        return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
      });
  }, [q.data, sort, search, hideSettled]);

  // Display-only sums of server figures for the footer row
  const totals = useMemo(() => {
    const t = { balance: 0, overdueAmount: 0, current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
    for (const r of rows) {
      t.balance += Number(r.balance); t.overdueAmount += Number(r.overdueAmount);
      t.current += Number(r.aging.current); t.d1_30 += Number(r.aging.d1_30); t.d31_60 += Number(r.aging.d31_60);
      t.d61_90 += Number(r.aging.d61_90); t.d90_plus += Number(r.aging.d90_plus);
    }
    return t;
  }, [rows]);

  const exportCsv = () => {
    const head = ['Customer', 'Code', 'Phone', 'Balance', 'Overdue', 'Not due', '1-30', '31-60', '61-90', '90+', 'Last payment'];
    const lines = rows.map((r) => [
      r.customerName, r.customerCode, r.phone ?? '', r.balance, r.overdueAmount, r.aging.current, r.aging.d1_30,
      r.aging.d31_60, r.aging.d61_90, r.aging.d90_plus, r.lastPaymentDate ?? '',
    ].map((v) => csvEscape(String(v))).join(','));
    const blob = new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `outstanding-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const toggle = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === 'customerName' ? 1 : -1 }));

  return (
    <div>
      <PageHeader
        title="Outstanding"
        subtitle={q.data ? `${totals.balance >= 0 ? `${money(totals.balance)} receivable` : `Net advance ${money(-totals.balance)}`} across ${rows.length} customer${rows.length === 1 ? '' : 's'}` : undefined}
        actions={<><Button onClick={exportCsv} disabled={!rows.length}>Export CSV</Button><Button onClick={() => window.print()} disabled={!rows.length}>Print</Button></>}
      />
      <Card className="print-area">
        <div className="no-print flex flex-wrap items-center gap-3 border-b border-zinc-200 p-3">
          <Input placeholder="Filter customers" value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-xs" aria-label="Filter customers" />
          <label className="flex items-center gap-2 text-[13px] text-zinc-700">
            <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={hideSettled} onChange={(e) => setHideSettled(e.target.checked)} />
            Hide settled customers
          </label>
        </div>
        {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : rows.length === 0 ? (
          <EmptyState title={search ? 'No customers match.' : 'Nobody owes you anything right now.'} />
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead className={table.thead}>
                <tr>
                  {COLS.map((c) => (
                    <th key={c.key} className={c.num ? table.thNum : table.th} aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                      <button type="button" onClick={() => toggle(c.key)} className={cn('inline-flex items-center gap-1 hover:text-zinc-900', sort.key === c.key && 'text-zinc-900')}>
                        {c.label}
                        {sort.key === c.key && <span className="text-[10px]">{sort.dir === 1 ? '↑' : '↓'}</span>}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.customerId} className={table.trLink} onClick={() => router.push(`/customers/${r.customerId}?tab=ledger`)}>
                    <td className={table.td}>
                      <div className="font-medium text-zinc-900">{r.customerName}</div>
                      <div className="text-xs text-zinc-500">{r.customerCode}{r.phone ? ` · ${r.phone}` : ''}</div>
                    </td>
                    <td className={cn(table.tdNum, 'font-medium')}>
                      {Number(r.balance) < 0 ? <span className="text-emerald-700">Adv {money(Math.abs(Number(r.balance)))}</span> : money(r.balance)}
                    </td>
                    <td className={cn(table.tdNum, Number(r.overdueAmount) > 0 && 'text-red-700')}>{Number(r.overdueAmount) ? amount(r.overdueAmount) : ''}</td>
                    {(['current', 'd1_30', 'd31_60', 'd61_90', 'd90_plus'] as const).map((k) => (
                      <td key={k} className={cn(table.tdNum, 'text-zinc-600')}>{Number(r.aging[k]) ? amount(r.aging[k]) : ''}</td>
                    ))}
                    <td className={cn(table.td, 'whitespace-nowrap text-zinc-600')}>{r.lastPaymentDate ? date(r.lastPaymentDate) : 'Never'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-zinc-300 bg-zinc-50 font-semibold">
                  <td className={table.td}>Total</td>
                  <td className={table.tdNum}>{totals.balance < 0 ? `Adv ${money(-totals.balance)}` : money(totals.balance)}</td>
                  <td className={table.tdNum}>{amount(totals.overdueAmount)}</td>
                  <td className={table.tdNum}>{amount(totals.current)}</td>
                  <td className={table.tdNum}>{amount(totals.d1_30)}</td>
                  <td className={table.tdNum}>{amount(totals.d31_60)}</td>
                  <td className={table.tdNum}>{amount(totals.d61_90)}</td>
                  <td className={table.tdNum}>{amount(totals.d90_plus)}</td>
                  <td className={table.td} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
