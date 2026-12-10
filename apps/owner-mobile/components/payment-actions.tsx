import type { Payment } from '@wholesaleos/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { paymentsApi } from '../lib/api/endpoints';
import { chequeActionError } from '../lib/api/errors';
import { useAuth } from '../lib/auth';
import { isValidIsoDate, money, todayIso } from '../lib/format';
import { haptic } from '../lib/haptics';
import { invalidateMoney } from '../lib/invalidate';
import { colors } from '../lib/theme';
import { Banner, Button, DateInput, Field, Input, Sheet, T } from './ui';

type Action = 'deposit' | 'clear' | 'bounce' | 'reverse';
const TITLES: Record<Action, string> = { deposit: 'Mark cheque deposited', clear: 'Mark cheque cleared', bounce: 'Cheque bounced', reverse: 'Reverse payment' };

/** Cheque lifecycle buttons + confirmation sheet. `compact` shows the small row buttons used in the cheques list. */
export function PaymentActions({ payment, compact }: { payment: Payment; compact?: boolean }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const [action, setAction] = useState<Action | null>(null);
  const [reason, setReason] = useState('');
  const [when, setWhen] = useState(todayIso());

  const m = useMutation({
    mutationFn: async (a: Action) => {
      if (a === 'deposit') return paymentsApi.deposit(payment.id, when);
      if (a === 'clear') return paymentsApi.clear(payment.id, when);
      return paymentsApi.reverse(payment.id, { reason: reason.trim(), bounced: a === 'bounce' });
    },
    onSuccess: (p) => {
      qc.setQueryData(['payment', p.id], p);
      invalidateMoney(qc);
      haptic.success();
      setAction(null);
      setReason('');
    },
  });

  const open = (a: Action) => { m.reset(); setWhen(todayIso()); setReason(''); setAction(a); };

  if (payment.status !== 'RECORDED') return null;
  const cs = payment.chequeStatus;
  const canCreate = can('payment.create');
  const canReverse = can('payment.reverse');
  const needsReason = action === 'bounce' || action === 'reverse';
  const dateBad = (action === 'deposit' || action === 'clear') && !isValidIsoDate(when);

  const buttons = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {cs === 'IN_HAND' && canCreate && <Button small={compact} label="Deposit" onPress={() => open('deposit')} />}
      {(cs === 'IN_HAND' || cs === 'DEPOSITED') && canCreate && <Button small={compact} label="Mark cleared" variant="primary" onPress={() => open('clear')} />}
      {(cs === 'IN_HAND' || cs === 'DEPOSITED') && canReverse && <Button small={compact} label="Bounced" variant="danger" onPress={() => open('bounce')} />}
      {!compact && canReverse && (cs === null || cs === undefined || cs === 'CLEARED') && <Button label="Reverse payment" variant="danger" onPress={() => open('reverse')} />}
    </View>
  );

  return (
    <>
      {buttons}
      <Sheet
        open={!!action}
        onClose={() => setAction(null)}
        title={action ? TITLES[action] : ''}
        footer={action ? (
          <>
            <Button label="Cancel" flex onPress={() => setAction(null)} />
            <Button label={TITLES[action]} flex variant={needsReason ? 'danger' : 'primary'} loading={m.isPending} disabled={(needsReason && reason.trim().length < 3) || dateBad} onPress={() => m.mutate(action)} />
          </>
        ) : undefined}
      >
        <T color={colors.text2} style={{ marginBottom: 12 }}>
          {`${payment.customerName} · ${money(payment.amount)}${payment.reference ? ` · Cheque ${payment.reference}` : ''}${payment.bankName ? ` (${payment.bankName})` : ''}`}
        </T>
        {(action === 'deposit' || action === 'clear') && (
          <>
            {action === 'clear' && <T color={colors.text2} style={{ marginBottom: 12 }}>The money is now in your bank account.</T>}
            <Field label={action === 'deposit' ? 'Deposited on' : 'Cleared on'} error={dateBad ? 'Enter a date like 2026-04-01' : undefined}>
              <DateInput value={when} onChange={setWhen} invalid={dateBad} accessibilityLabel="Date" />
            </Field>
          </>
        )}
        {needsReason && (
          <>
            <Banner tone="amber">
              {`${money(payment.amount)} will be added back to what ${payment.customerName} owes you${action === 'bounce' ? ', and the cheque is marked as bounced.' : '. The receipt stays on record as reversed.'}`}
            </Banner>
            <Field label="Reason" required hint="At least 3 characters">
              <Input value={reason} onChangeText={setReason} placeholder={action === 'bounce' ? 'e.g. Insufficient funds' : ''} accessibilityLabel="Reason" />
            </Field>
          </>
        )}
        {m.isError ? <Banner tone="red">{chequeActionError(m.error)}</Banner> : null}
      </Sheet>
    </>
  );
}
