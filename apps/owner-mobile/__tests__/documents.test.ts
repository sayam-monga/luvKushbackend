import type { CustomerLedger, Invoice } from '@wholesaleos/contracts';
import { invoiceHtml } from '../lib/invoice-html';
import { drCr, statementHtml, statementText } from '../lib/statement';

const base: Invoice = {
  id: 'i1', orderId: null, number: 'INV/2026-27/00001', status: 'POSTED', paymentStatus: 'UNPAID', customerId: 'c1',
  customer: { name: 'Sharma <Traders>', code: 'C001', gstin: '07ABCDE1234F1Z5', address: 'Karol Bagh, Delhi', stateCode: '07' },
  seller: { name: 'Demo Hardware', gstin: '07AAAAA0000A1Z5', stateCode: '07' },
  invoiceDate: '2026-12-10T00:00:00.000Z', dueDate: '2027-01-09T00:00:00.000Z', isInterState: false,
  items: [{
    id: 'l1', productId: 'p1', sku: 'HAM-01', description: 'Hammer 500g', hsnCode: '8205', unitId: 'u', unitCode: 'PCS', quantity: '10.0000',
    unitPrice: '100.0000', discountPercent: '0.0000', taxRate: '18.0000', taxableAmount: '1000.0000', cgst: '90.0000', sgst: '90.0000', igst: '0.0000',
    lineTotal: '1180.0000', priceSource: 'DEFAULT',
  }],
  subtotal: '1000.0000', discountTotal: '0.0000', taxableTotal: '1000.0000', cgstTotal: '90.0000', sgstTotal: '90.0000', igstTotal: '0.0000',
  roundOff: '0.0000', grandTotal: '1180.0000', amountPaid: '0.0000', balanceDue: '1180.0000', notes: null, cancelReason: null,
  postedAt: null, cancelledAt: null, version: 1, warnings: [], payments: [],
};

describe('invoiceHtml', () => {
  it('shows tax columns, GSTIN and a TAX INVOICE title when GST is on', () => {
    const h = invoiceHtml(base, true);
    expect(h).toContain('TAX INVOICE');
    expect(h).toContain('GSTIN: 07AAAAA0000A1Z5');
    expect(h).toContain('HSN');
    expect(h).toContain('CGST');
    expect(h).toContain('1,180.00');
    expect(h).toContain('One Thousand One Hundred Eighty');
  });

  it('hides every tax element when GST is off and the bill has no tax', () => {
    const noTax: Invoice = {
      ...base, cgstTotal: '0', sgstTotal: '0', igstTotal: '0', grandTotal: '1000.0000', balanceDue: '1000.0000',
      items: [{ ...base.items[0], taxRate: '0', cgst: '0', sgst: '0', igst: '0', lineTotal: '1000.0000' }],
    };
    const h = invoiceHtml(noTax, false);
    expect(h).not.toContain('TAX INVOICE');
    expect(h).not.toContain('GSTIN');
    expect(h).not.toContain('HSN');
    expect(h).not.toContain('CGST');
    expect(h).not.toContain('Place of supply');
    expect(h).toContain('>INVOICE<');
  });

  it('still shows tax on an old bill that carries tax after GST is switched off', () => {
    const h = invoiceHtml(base, false);
    expect(h).toContain('TAX INVOICE');
    expect(h).toContain('CGST');
  });

  it('uses IGST for inter-state bills', () => {
    const inter = { ...base, isInterState: true, cgstTotal: '0', sgstTotal: '0', igstTotal: '180.0000' };
    const h = invoiceHtml(inter, true);
    expect(h).toContain('IGST');
    expect(h).not.toContain('CGST');
  });

  it('escapes HTML in customer names', () => {
    expect(invoiceHtml(base, true)).toContain('Sharma &lt;Traders&gt;');
    expect(invoiceHtml(base, true)).not.toContain('<Traders>');
  });

  it('marks drafts and renders opening balances as a short card', () => {
    expect(invoiceHtml({ ...base, status: 'DRAFT', number: null }, true)).toContain('DRAFT BILL');
    const ob = invoiceHtml({ ...base, number: 'OB/2026-27/00001', items: [] }, true);
    expect(ob).toContain('Opening balance');
    expect(ob).not.toContain('<thead>');
  });
});

const ledger: CustomerLedger = {
  customer: { id: 'c1', name: 'Sharma Traders', code: 'C001', phone: '9999999999', paymentTermsDays: 30 },
  from: null, to: null, openingBalance: '0.0000',
  entries: [
    { date: '2026-12-01T00:00:00.000Z', type: 'INVOICE', documentId: 'i1', documentNumber: 'INV/1', description: 'sale', debit: '1180.0000', credit: '0.0000', balance: '1180.0000' },
    { date: '2026-12-05T00:00:00.000Z', type: 'PAYMENT', documentId: 'p1', documentNumber: 'RCPT/1', description: 'cash', debit: '0.0000', credit: '2000.0000', balance: '-820.0000' },
  ],
  totalDebit: '1180.0000', totalCredit: '2000.0000', closingBalance: '-820.0000',
};
const meta = { businessName: 'Demo Hardware', customerName: 'Sharma Traders', customerCode: 'C001', showGstin: false, printedOn: new Date('2026-12-10T06:00:00Z') };

describe('statement', () => {
  it('writes Dr/Cr balances', () => {
    expect(drCr('1180')).toBe('₹1,180.00 Dr');
    expect(drCr('-820')).toBe('₹820.00 Cr');
    expect(drCr('0')).toBe('₹0.00');
  });

  it('builds a readable text statement', () => {
    const t = statementText(ledger, meta);
    expect(t).toContain('Statement of account: Sharma Traders (C001)');
    expect(t).toContain('Closing balance: ₹820.00 Cr');
    expect(t).toContain('INV/1');
  });

  it('builds an HTML statement and hides GSTIN unless GST is on', () => {
    const h = statementHtml(ledger, { ...meta, gstin: '07ABCDE1234F1Z5' });
    expect(h).not.toContain('GSTIN');
    expect(statementHtml(ledger, { ...meta, gstin: '07ABCDE1234F1Z5', showGstin: true })).toContain('GSTIN: 07ABCDE1234F1Z5');
  });
});
