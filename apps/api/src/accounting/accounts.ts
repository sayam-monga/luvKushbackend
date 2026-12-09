import { AccountType } from '@prisma/client';

/** Accounts business logic posts to, referenced by systemKey (never by editable code/name). */
export const SYSTEM_ACCOUNTS: { key: string; code: string; name: string; type: AccountType }[] = [
  { key: 'CASH', code: '1000', name: 'Cash in Hand', type: 'ASSET' },
  { key: 'BANK', code: '1010', name: 'Bank Account', type: 'ASSET' },
  { key: 'CHEQUES_IN_HAND', code: '1020', name: 'Cheques in Hand', type: 'ASSET' },
  { key: 'AR', code: '1100', name: 'Accounts Receivable (Debtors)', type: 'ASSET' },
  { key: 'GST_OUT_CGST', code: '2110', name: 'Output CGST', type: 'LIABILITY' },
  { key: 'GST_OUT_SGST', code: '2111', name: 'Output SGST', type: 'LIABILITY' },
  { key: 'GST_OUT_IGST', code: '2112', name: 'Output IGST', type: 'LIABILITY' },
  { key: 'OPENING_EQUITY', code: '3900', name: 'Opening Balance Equity', type: 'EQUITY' },
  { key: 'SALES', code: '4000', name: 'Sales', type: 'INCOME' },
  { key: 'ROUND_OFF', code: '4900', name: 'Round Off', type: 'INCOME' },
];
export type SystemAccountKey = 'CASH' | 'BANK' | 'CHEQUES_IN_HAND' | 'AR' | 'GST_OUT_CGST' | 'GST_OUT_SGST' | 'GST_OUT_IGST' | 'OPENING_EQUITY' | 'SALES' | 'ROUND_OFF';
