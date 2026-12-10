import { colors } from '../lib/theme';
import { balanceTone } from '../lib/money';
import { money, num } from '../lib/format';
import { T } from './ui';

/** "Owes ₹X" / "Advance ₹X" / "Settled". Positive ledger balance = receivable, negative = advance held. */
export function balanceWords(balance: string | number | null | undefined): { label: string; amount: string; tone: ReturnType<typeof balanceTone> } {
  const tone = balanceTone(balance);
  const abs = Math.abs(num(balance));
  if (tone === 'zero') return { label: 'Settled', amount: money(0), tone };
  return tone === 'owes' ? { label: 'Owes', amount: money(abs), tone } : { label: 'Advance', amount: money(abs), tone };
}

export function BalanceText({ balance, align = 'right' }: { balance: string | number | null | undefined; align?: 'left' | 'right' }) {
  const b = balanceWords(balance);
  if (b.tone === 'zero') return <T v="small" color={colors.muted} align={align}>Nothing due</T>;
  return (
    <T v="small" num align={align} color={b.tone === 'advance' ? colors.success : colors.text}>
      {b.label} <T v="small" weight="semibold" num color={b.tone === 'advance' ? colors.success : colors.text}>{b.amount}</T>
    </T>
  );
}
