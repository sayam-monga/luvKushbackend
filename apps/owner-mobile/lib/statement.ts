import type { CustomerLedger, LedgerEntry } from '@wholesaleos/contracts';
import { amount, date, money, num } from './format';
import { esc } from './invoice-html';

export const LEDGER_TYPE_LABEL: Record<LedgerEntry['type'], string> = {
  OPENING_BALANCE: 'Opening balance',
  INVOICE: 'Sale',
  INVOICE_CANCELLED: 'Sale cancelled',
  PAYMENT: 'Receipt',
  PAYMENT_REVERSED: 'Receipt reversed',
  ADJUSTMENT: 'Adjustment',
};

/** Ledger balance with Dr/Cr suffix, the convention Indian accountants read on statements. */
export function drCr(v: string | number): string {
  const n = num(v);
  if (n === 0) return money(0);
  return `${money(Math.abs(n))} ${n < 0 ? 'Cr' : 'Dr'}`;
}

export interface StatementMeta {
  businessName: string;
  customerName: string;
  customerCode: string;
  phone?: string | null;
  address?: string | null;
  gstin?: string | null;
  /** only shown when GST is on */
  showGstin: boolean;
  printedOn?: Date;
}

function period(l: CustomerLedger, printed: Date) {
  return `${l.from ? date(l.from) : 'Beginning'} to ${l.to ? date(l.to) : date(printed)}`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Plain-text statement for WhatsApp / SMS. Monospace-free: kept to short lines that wrap well. */
export function statementText(l: CustomerLedger, meta: StatementMeta): string {
  const printed = meta.printedOn ?? new Date();
  const lines: string[] = [
    `${meta.businessName}`,
    `Statement of account: ${meta.customerName} (${meta.customerCode})`,
    `Period: ${period(l, printed)}`,
    '',
    `Opening balance: ${drCr(l.openingBalance)}`,
  ];
  for (const e of l.entries) {
    const amt = num(e.debit) ? `+${amount(e.debit)}` : `-${amount(e.credit)}`;
    lines.push(`${date(e.date)}  ${LEDGER_TYPE_LABEL[e.type] ?? e.type}${e.documentNumber ? ` ${e.documentNumber}` : ''}  ${amt}  Bal ${drCr(e.balance)}`);
  }
  lines.push('', `Total debit: ${money(l.totalDebit)}`, `Total credit: ${money(l.totalCredit)}`, `Closing balance: ${drCr(l.closingBalance)}`);
  lines.push('', 'Dr = amount owed to us. Cr = advance held.');
  return lines.join('\n');
}

export function statementHtml(l: CustomerLedger, meta: StatementMeta): string {
  const printed = meta.printedOn ?? new Date();
  const rows = l.entries.map((e) => `
    <tr>
      <td style="white-space:nowrap">${esc(date(e.date))}</td>
      <td>${esc(LEDGER_TYPE_LABEL[e.type] ?? e.type)}</td>
      <td>${esc(e.documentNumber ?? '')}</td>
      <td class="muted">${esc(cap(e.description))}</td>
      <td class="r">${num(e.debit) ? esc(amount(e.debit)) : ''}</td>
      <td class="r">${num(e.credit) ? esc(amount(e.credit)) : ''}</td>
      <td class="r">${esc(drCr(e.balance))}</td>
    </tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { margin: 14mm; }
    body { font-family: -apple-system, Helvetica, Arial, sans-serif; color:#18181b; font-size: 11px; }
    table { border-collapse: collapse; width: 100%; }
    th { text-align:left; font-size:9px; text-transform:uppercase; color:#52525b; background:#f4f4f5; border-bottom:1px solid #a1a1aa; padding:5px 4px; }
    td { padding:5px 4px; border-bottom:1px solid #e4e4e7; vertical-align: top; }
    .r { text-align:right; font-variant-numeric: tabular-nums; } .muted { color:#52525b; }
    tfoot td { font-weight:700; border-top:2px solid #a1a1aa; background:#f4f4f5; }
  </style></head><body>
    <div style="display:flex;justify-content:space-between">
      <div><div style="font-size:15px;font-weight:700">${esc(meta.businessName)}</div><div>Statement of account</div></div>
      <div style="text-align:right"><div>Period: ${esc(period(l, printed))}</div><div>Printed ${esc(date(printed))}</div></div>
    </div>
    <div style="margin:10px 0;border-top:1px solid #a1a1aa;padding-top:8px">
      <b>${esc(meta.customerName)} (${esc(meta.customerCode)})</b>
      ${meta.address ? `<div>${esc(meta.address)}</div>` : ''}
      ${meta.showGstin && meta.gstin ? `<div>GSTIN: ${esc(meta.gstin)}</div>` : ''}
      ${meta.phone ? `<div>Phone: ${esc(meta.phone)}</div>` : ''}
    </div>
    <table>
      <thead><tr><th>Date</th><th>Type</th><th>Doc no.</th><th>Description</th><th class="r">Debit</th><th class="r">Credit</th><th class="r">Balance</th></tr></thead>
      <tbody>
        <tr style="background:#fafafa;font-weight:600"><td>${l.from ? esc(date(l.from)) : ''}</td><td colspan="5">Opening balance</td><td class="r">${esc(drCr(l.openingBalance))}</td></tr>
        ${rows}
      </tbody>
      <tfoot><tr><td colspan="4">Closing balance${l.to ? ` as of ${esc(date(l.to))}` : ''}</td><td class="r">${esc(amount(l.totalDebit))}</td><td class="r">${esc(amount(l.totalCredit))}</td><td class="r">${esc(drCr(l.closingBalance))}</td></tr></tfoot>
    </table>
    <p class="muted">Dr = amount the customer owes. Cr = advance held from the customer.</p>
  </body></html>`;
}
