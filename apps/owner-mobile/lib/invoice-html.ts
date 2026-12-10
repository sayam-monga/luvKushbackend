import type { Invoice } from '@wholesaleos/contracts';
import { amount, amountInWords, date, METHOD_LABELS, money, num, percent, qty } from './format';
import { invoiceHasTax, isOpeningBalanceNumber } from './money';

export function esc(s: string | null | undefined): string {
  return (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const BASE_CSS = `
  @page { margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #18181b; font-size: 11px; margin: 0; }
  h1 { font-size: 16px; margin: 0; }
  table { border-collapse: collapse; width: 100%; }
  th { text-align: left; font-size: 9px; text-transform: uppercase; letter-spacing: .04em; color: #52525b; background: #f4f4f5; border-bottom: 1px solid #a1a1aa; padding: 5px 4px; }
  td { padding: 5px 4px; border-bottom: 1px solid #e4e4e7; vertical-align: top; }
  .r { text-align: right; font-variant-numeric: tabular-nums; }
  .muted { color: #71717a; }
  .small { font-size: 10px; }
  .head { display: flex; justify-content: space-between; border-bottom: 1px solid #a1a1aa; padding-bottom: 10px; }
  .lbl { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: #71717a; }
  .totals td { border: 0; padding: 2px 4px; }
  .grand td { border-top: 1px solid #a1a1aa; font-weight: 700; font-size: 13px; padding-top: 6px; }
  .sign { margin-top: 48px; text-align: right; }
  .sign div { display: inline-block; border-top: 1px solid #71717a; padding: 3px 24px 0; }
`;

/**
 * Printable invoice. Same layout logic as the web print view (TaxInvoice):
 * - tax columns/rows appear when GST is on, OR when this invoice itself carries tax
 *   (a bill posted while GST was on keeps showing its tax after GST is switched off)
 * - opening-balance pseudo invoices get a short statement card
 * Every figure is the server's; nothing is recalculated here.
 */
export function invoiceHtml(inv: Invoice, gstOn: boolean): string {
  const isOB = isOpeningBalanceNumber(inv.number) && inv.items.length === 0;
  const tax = gstOn || invoiceHasTax(inv);
  const inter = inv.isInterState;
  const seller = inv.seller;

  if (isOB) {
    return `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}</style></head><body>
      <div class="lbl">Opening balance</div>
      <h1>${esc(inv.customer.name)} (${esc(inv.customer.code)})</h1>
      <table class="totals" style="max-width:320px;margin-top:12px">
        <tr><td class="muted">As of</td><td class="r">${esc(date(inv.invoiceDate))}</td></tr>
        <tr><td class="muted">Amount</td><td class="r"><b>${esc(money(inv.grandTotal))}</b></td></tr>
        <tr><td class="muted">Received against it</td><td class="r">${esc(money(inv.amountPaid))}</td></tr>
        <tr><td class="muted">Still due</td><td class="r"><b>${esc(money(inv.balanceDue))}</b></td></tr>
      </table>
      ${inv.notes ? `<p>${esc(inv.notes)}</p>` : ''}
    </body></html>`;
  }

  const title = inv.status === 'DRAFT' ? 'DRAFT BILL' : tax ? 'TAX INVOICE' : 'INVOICE';
  const itemRows = inv.items.map((l, i) => `
    <tr>
      <td>${i + 1}</td>
      <td><b>${esc(l.description)}</b><div class="muted small">${esc(l.sku)}</div></td>
      ${tax ? `<td>${esc(l.hsnCode ?? '')}</td>` : ''}
      <td class="r">${esc(qty(l.quantity))} ${esc(l.unitCode)}</td>
      <td class="r">${esc(amount(l.unitPrice))}</td>
      <td class="r">${num(l.discountPercent) ? esc(percent(l.discountPercent)) : ''}</td>
      ${tax ? `<td class="r">${esc(amount(l.taxableAmount))}</td><td class="r">${esc(percent(l.taxRate))}</td>${
        inter ? `<td class="r">${esc(amount(l.igst))}</td>` : `<td class="r">${esc(amount(l.cgst))}</td><td class="r">${esc(amount(l.sgst))}</td>`
      }` : ''}
      <td class="r"><b>${esc(amount(l.lineTotal))}</b></td>
    </tr>`).join('');

  const taxHead = tax
    ? `<th>HSN</th>` : '';
  const taxHead2 = tax
    ? `<th class="r">Taxable</th><th class="r">GST</th>${inter ? '<th class="r">IGST</th>' : '<th class="r">CGST</th><th class="r">SGST</th>'}` : '';

  const payments = inv.payments.length
    ? `<div class="lbl" style="margin-top:10px">Payments received</div>
       <table class="totals">${inv.payments.map((p) => `<tr><td>${esc(p.number)}</td><td>${esc(date(p.date))}</td><td>${esc(METHOD_LABELS[p.method] ?? p.method)}</td><td class="r">${esc(money(p.amount))}</td></tr>`).join('')}</table>`
    : '';

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${BASE_CSS}</style></head><body>
    <div class="head">
      <div>
        <h1>${esc(seller?.name ?? 'Seller')}</h1>
        ${tax && seller?.gstin ? `<div class="small">GSTIN: ${esc(seller.gstin)}</div>` : ''}
        ${tax && seller?.stateCode ? `<div class="small">State code: ${esc(seller.stateCode)}</div>` : ''}
      </div>
      <div style="text-align:right">
        <div style="font-weight:700;font-size:14px;letter-spacing:.04em">${title}</div>
        <div class="small"><span class="muted">Invoice no.</span> <b>${esc(inv.number ?? 'Not assigned (draft)')}</b></div>
        <div class="small"><span class="muted">Date</span> ${esc(date(inv.invoiceDate))}</div>
        <div class="small"><span class="muted">Due date</span> ${esc(date(inv.dueDate))}</div>
      </div>
    </div>
    <div style="display:flex;justify-content:space-between;margin:10px 0">
      <div>
        <div class="lbl">Bill to</div>
        <div><b>${esc(inv.customer.name)}</b></div>
        ${inv.customer.address ? `<div class="small">${esc(inv.customer.address)}</div>` : ''}
        ${tax ? `<div class="small">GSTIN: ${esc(inv.customer.gstin ?? 'Unregistered')}</div>` : ''}
      </div>
      <div class="small" style="text-align:right">
        ${tax ? `<div><span class="muted">Place of supply:</span> ${esc(inv.customer.stateCode ?? seller?.stateCode ?? 'Not set')}</div>
        <div><span class="muted">Supply type:</span> ${inter ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)'}</div>` : ''}
        <div><span class="muted">Customer code:</span> ${esc(inv.customer.code)}</div>
      </div>
    </div>
    <table>
      <thead><tr><th>#</th><th>Item</th>${taxHead}<th class="r">Qty</th><th class="r">Rate</th><th class="r">Disc</th>${taxHead2}<th class="r">${tax ? 'Total' : 'Amount'}</th></tr></thead>
      <tbody>${itemRows}</tbody>
    </table>
    <div style="display:flex;justify-content:space-between;gap:24px;margin-top:12px">
      <div style="flex:1">
        <div class="lbl">Amount in words</div>
        <div><b>${esc(amountInWords(inv.grandTotal))}</b></div>
        ${inv.notes ? `<div class="lbl" style="margin-top:10px">Notes</div><div style="white-space:pre-line">${esc(inv.notes)}</div>` : ''}
        ${payments}
      </div>
      <table class="totals" style="width:260px">
        <tr><td class="muted">${tax ? 'Gross amount' : 'Subtotal'}</td><td class="r">${esc(amount(inv.subtotal))}</td></tr>
        ${num(inv.discountTotal) !== 0 ? `<tr><td class="muted">Discount</td><td class="r">-${esc(amount(inv.discountTotal))}</td></tr>` : ''}
        ${tax ? `<tr><td class="muted">Taxable value</td><td class="r">${esc(amount(inv.taxableTotal))}</td></tr>${
          inter ? `<tr><td class="muted">IGST</td><td class="r">${esc(amount(inv.igstTotal))}</td></tr>`
            : `<tr><td class="muted">CGST</td><td class="r">${esc(amount(inv.cgstTotal))}</td></tr><tr><td class="muted">SGST</td><td class="r">${esc(amount(inv.sgstTotal))}</td></tr>`
        }` : ''}
        ${num(inv.roundOff) !== 0 ? `<tr><td class="muted">Round off</td><td class="r">${esc(amount(inv.roundOff))}</td></tr>` : ''}
        <tr class="grand"><td>Grand total</td><td class="r">${esc(money(inv.grandTotal))}</td></tr>
        ${inv.status === 'POSTED' ? `<tr><td class="muted">Received</td><td class="r">${esc(money(inv.amountPaid))}</td></tr><tr><td><b>Balance due</b></td><td class="r"><b>${esc(money(inv.balanceDue))}</b></td></tr>` : ''}
      </table>
    </div>
    <div class="sign"><div>For ${esc(seller?.name ?? '')}<br><br><br>Authorised signatory</div></div>
  </body></html>`;
}
