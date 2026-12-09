'use client';

import type { Payment } from '@wholesaleos/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, errorMessage } from '@/lib/api/client';
import { paymentsApi } from '@/lib/api/endpoints';
import { useAuth } from '@/lib/auth';
import { money, todayIso } from '@/lib/format';
import { Alert, Button, Dialog, Field, Input, Textarea } from './ui';

type Action = 'deposit' | 'clear' | 'bounce' | 'reverse';

const CHEQUE_ERRORS: Record<string, string> = {
  CHEQUE_ALREADY_CLEARED: 'This cheque has already cleared, so it cannot bounce. Use "Reverse payment" instead.',
  CHEQUE_NOT_IN_HAND: 'This cheque is no longer in hand. Refresh to see its latest status.',
  CHEQUE_NOT_PENDING: 'This cheque is not pending any more. Refresh to see its latest status.',
  NOT_A_CHEQUE: 'This payment was not made by cheque.',
};

function actionError(e: unknown) {
  if (e instanceof ApiError && CHEQUE_ERRORS[e.code]) return CHEQUE_ERRORS[e.code];
  return errorMessage(e);
}

export function invalidatePayments(qc: ReturnType<typeof useQueryClient>) {
  for (const k of ['payments', 'payment', 'ledger', 'outstanding', 'outstanding-report', 'dashboard', 'invoices', 'invoice']) {
    qc.invalidateQueries({ queryKey: [k] });
  }
}

/** Buttons + dialogs for the cheque lifecycle and reversal. `compact` renders small row buttons. */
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
      invalidatePayments(qc);
      setAction(null);
      setReason('');
    },
  });

  const open = (a: Action) => {
    m.reset();
    setWhen(todayIso());
    setReason('');
    setAction(a);
  };

  if (payment.status !== 'RECORDED') return null;
  const size = compact ? 'sm' : 'md';
  const cs = payment.chequeStatus;
  const canCreate = can('payment.create');
  const canReverse = can('payment.reverse');

  const titles: Record<Action, string> = {
    deposit: 'Mark cheque deposited',
    clear: 'Mark cheque cleared',
    bounce: 'Cheque bounced',
    reverse: 'Reverse payment',
  };

  return (
    <>
      <div className="flex flex-wrap gap-1.5" onClick={(e) => e.stopPropagation()}>
        {cs === 'IN_HAND' && canCreate && <Button size={size} onClick={() => open('deposit')}>Deposit</Button>}
        {(cs === 'IN_HAND' || cs === 'DEPOSITED') && canCreate && <Button size={size} variant="success" onClick={() => open('clear')}>Mark cleared</Button>}
        {(cs === 'IN_HAND' || cs === 'DEPOSITED') && canReverse && <Button size={size} variant="danger" onClick={() => open('bounce')}>Bounced</Button>}
        {!compact && canReverse && (cs === null || cs === undefined || cs === 'CLEARED') && (
          <Button size={size} variant="danger" onClick={() => open('reverse')}>Reverse payment</Button>
        )}
      </div>

      <Dialog
        open={!!action}
        onClose={() => setAction(null)}
        title={action ? titles[action] : ''}
        footer={
          action && (
            <>
              <Button onClick={() => setAction(null)}>Cancel</Button>
              <Button
                variant={action === 'bounce' || action === 'reverse' ? 'danger' : 'primary'}
                loading={m.isPending}
                disabled={(action === 'bounce' || action === 'reverse') && reason.trim().length < 3}
                onClick={() => m.mutate(action)}
              >
                {titles[action]}
              </Button>
            </>
          )
        }
      >
        <div className="space-y-3 text-sm">
          <p className="text-zinc-600">
            {payment.customerName} · {money(payment.amount)}
            {payment.reference ? ` · Cheque ${payment.reference}` : ''}
            {payment.bankName ? ` (${payment.bankName})` : ''}
          </p>
          {action === 'deposit' && (
            <Field label="Deposited on"><Input type="date" value={when} max={todayIso()} onChange={(e) => setWhen(e.target.value)} /></Field>
          )}
          {action === 'clear' && (
            <>
              <p className="text-zinc-600">The money is now in your bank account.</p>
              <Field label="Cleared on"><Input type="date" value={when} max={todayIso()} onChange={(e) => setWhen(e.target.value)} /></Field>
            </>
          )}
          {(action === 'bounce' || action === 'reverse') && (
            <>
              <Alert tone="warning">
                {money(payment.amount)} will be added back to what {payment.customerName} owes you
                {action === 'bounce' ? ', and the cheque is marked as bounced.' : '. The receipt stays on record as reversed.'}
              </Alert>
              <Field label="Reason" required hint="At least 3 characters">
                <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={action === 'bounce' ? 'e.g. Insufficient funds' : ''} />
              </Field>
            </>
          )}
          {m.isError && <Alert tone="error">{actionError(m.error)}</Alert>}
        </div>
      </Dialog>
    </>
  );
}
