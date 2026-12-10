'use client';

import { money } from '@/lib/format';
import { cn } from './ui';

/**
 * Plain-language balance: "Owes you ₹X", "Advance ₹X" or "Settled".
 * Ledger convention: positive = receivable, negative = advance held.
 */
export function balanceWords(balance: string | number | null | undefined): { label: string; amount: string; tone: 'owes' | 'advance' | 'zero' } {
  const n = Number(balance ?? 0) || 0;
  // Sub-paisa residue from 4-place decimals should read as settled
  if (Math.abs(n) < 0.005) return { label: 'Settled', amount: money(0), tone: 'zero' };
  return n > 0 ? { label: 'Owes you', amount: money(n), tone: 'owes' } : { label: 'Advance', amount: money(Math.abs(n)), tone: 'advance' };
}

export function BalanceText({ balance, compact, className }: { balance: string | number | null | undefined; compact?: boolean; className?: string }) {
  const b = balanceWords(balance);
  if (b.tone === 'zero') return <span className={cn('text-zinc-500', className)}>{compact ? money(0) : 'Nothing due'}</span>;
  return (
    <span className={cn('whitespace-nowrap tabular-nums', b.tone === 'advance' ? 'text-emerald-700' : 'text-zinc-900', className)}>
      {compact ? (b.tone === 'advance' ? `Advance ${b.amount}` : b.amount) : <>{b.label} <span className="font-semibold">{b.amount}</span></>}
    </span>
  );
}
