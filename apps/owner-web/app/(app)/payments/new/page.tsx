'use client';

import { recordPaymentRequest, type Payment } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { balanceWords } from '@/components/balance';
import { CustomerPicker } from '@/components/pickers';
import { Alert, Button, Card, cn, ErrorAlert, Field, Input, LinkButton, Loading, PageHeader, Textarea } from '@/components/ui';
import { customersApi, paymentsApi, type RecordPaymentBody } from '@/lib/api/endpoints';
import type { Customer } from '@/lib/api/types';
import { useAuth } from '@/lib/auth';
import { amountInWords, date, METHOD_LABELS, money, todayIso } from '@/lib/format';
import { useIdempotencyKey } from '@/lib/use-idempotency-key';

// OTHER exists in the API but the owner asked for just these four on the counter
const METHODS: Payment['method'][] = ['CASH', 'CHEQUE', 'UPI', 'BANK_TRANSFER'];
const MONEY_RE = /^\d+(\.\d{1,2})?$/;

function Receipt({ payment, onAnother }: { payment: Payment; onAnother: () => void }) {
  const { session } = useAuth();
  // Fresh from the server: the authoritative balance after this receipt
  const oq = useQuery({ queryKey: ['outstanding', payment.customerId, 'after', payment.id], queryFn: () => customersApi.outstanding(payment.customerId) });
  const after = oq.data ? balanceWords(oq.data.balance) : null;
  const isCheque = payment.method === 'CHEQUE';
  return (
    <div className="mx-auto max-w-xl">
      <div className="no-print mb-3">
        <Alert tone="success" title="Payment recorded">
          {isCheque ? 'The cheque is now in your Cheques in hand list until it clears.' : 'The customer’s balance has been updated.'}
        </Alert>
      </div>
      <Card className="print-area p-6">
        <div className="flex justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Payment receipt</div>
            <div className="text-lg font-semibold">{payment.number}</div>
          </div>
          <div className="text-right text-sm">
            <div className="font-semibold">{session?.tenant.name}</div>
            <div className="text-zinc-500">{date(payment.paymentDate)}</div>
          </div>
        </div>
        <div className="mt-5 text-sm">Received from <span className="font-semibold">{payment.customerName}</span></div>
        <div className="mt-1 text-3xl font-semibold tabular-nums">{money(payment.amount)}</div>
        <div className="text-xs text-zinc-500">{amountInWords(payment.amount)}</div>
        <dl className="mt-4 grid grid-cols-[8rem_1fr] gap-y-1 text-sm">
          <dt className="text-zinc-500">Method</dt><dd>{METHOD_LABELS[payment.method]}</dd>
          {payment.reference && <><dt className="text-zinc-500">{isCheque ? 'Cheque no.' : 'Reference'}</dt><dd>{payment.reference}</dd></>}
          {payment.bankName && <><dt className="text-zinc-500">Bank</dt><dd>{payment.bankName}</dd></>}
          {payment.chequeDate && <><dt className="text-zinc-500">Cheque date</dt><dd>{date(payment.chequeDate)}</dd></>}
          {payment.notes && <><dt className="text-zinc-500">Note</dt><dd>{payment.notes}</dd></>}
        </dl>
        <div className="mt-5 rounded-md bg-zinc-50 px-4 py-3">
          <div className="text-xs text-zinc-500">Balance after this payment</div>
          <div className={cn('text-xl font-semibold tabular-nums', after?.tone === 'advance' && 'text-emerald-700')}>
            {oq.isLoading ? '…' : after ? (after.tone === 'zero' ? 'Settled, nothing due' : `${after.label} ${after.amount}`) : 'Could not load'}
          </div>
        </div>
      </Card>
      <div className="no-print mt-4 flex flex-wrap justify-end gap-2">
        <Button onClick={() => window.print()}>Print receipt</Button>
        <LinkButton href={`/customers/${payment.customerId}?tab=ledger`}>View ledger</LinkButton>
        <Button variant="primary" onClick={onAnother}>Record another payment</Button>
      </div>
    </div>
  );
}

function RecordPayment() {
  const params = useSearchParams();
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  const initialCustomerId = params.get('customerId');
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [amountStr, setAmount] = useState('');
  const [method, setMethod] = useState<Payment['method']>('CASH');
  const [payDate, setPayDate] = useState(todayIso());
  const [chequeNo, setChequeNo] = useState('');
  const [bank, setBank] = useState('');
  const [chequeDate, setChequeDate] = useState(todayIso());
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Payment | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  const prefill = useQuery({ queryKey: ['customer', initialCustomerId], queryFn: () => customersApi.get(initialCustomerId!), enabled: !!initialCustomerId });
  useEffect(() => {
    if (prefill.data && !customer) {
      setCustomer(prefill.data);
      setTimeout(() => amountRef.current?.focus(), 0);
    }
  }, [prefill.data, customer]);

  const oq = useQuery({ queryKey: ['outstanding', customer?.id], queryFn: () => customersApi.outstanding(customer!.id), enabled: !!customer });
  const current = oq.data ? Number(oq.data.balance) : null;
  const amt = MONEY_RE.test(amountStr) ? Number(amountStr) : 0;
  const afterEstimate = current !== null ? current - amt : null;

  const save = useMutation({
    mutationFn: (body: RecordPaymentBody) => paymentsApi.create(body, idem.get()),
    onSuccess: (p) => {
      idem.settle();
      for (const k of ['payments', 'ledger', 'outstanding', 'outstanding-report', 'dashboard', 'invoices', 'invoice']) qc.invalidateQueries({ queryKey: [k] });
      setDone(p);
    },
    onError: (e) => idem.settle(e),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (save.isPending) return;
    const errs: Record<string, string> = {};
    if (!customer) errs.customer = 'Choose a customer';
    if (!MONEY_RE.test(amountStr) || Number(amountStr) <= 0) errs.amount = 'Enter an amount like 5000 or 5000.50';
    if (!payDate) errs.payDate = 'Choose a date';
    if (method === 'CHEQUE' && !chequeNo.trim()) errs.chequeNo = 'Cheque number is required';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const body: RecordPaymentBody = {
      customerId: customer!.id,
      amount: amountStr,
      method,
      paymentDate: payDate,
      reference: (method === 'CHEQUE' ? chequeNo : reference).trim() || undefined,
      bankName: method === 'CHEQUE' ? bank.trim() || undefined : undefined,
      chequeDate: method === 'CHEQUE' ? chequeDate || undefined : undefined,
      notes: notes.trim() || undefined,
    };
    const check = recordPaymentRequest.safeParse(body);
    if (!check.success) {
      setErrors({ form: check.error.issues.map((i) => i.message).join('. ') });
      return;
    }
    save.mutate(body);
  };

  const reset = () => {
    setDone(null);
    setAmount(''); setChequeNo(''); setBank(''); setReference(''); setNotes(''); setErrors({});
    setMethod('CASH'); setPayDate(todayIso()); setChequeDate(todayIso());
    save.reset();
    setTimeout(() => amountRef.current?.focus(), 0);
  };

  if (done) return <Receipt payment={done} onAnother={reset} />;

  const cur = current !== null ? balanceWords(current) : null;
  const aft = afterEstimate !== null ? balanceWords(afterEstimate) : null;

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Record payment" back={customer ? { href: `/customers/${customer.id}`, label: customer.name } : { href: '/payments', label: 'Payments' }} />
      <form onSubmit={submit} noValidate>
        <Card className="space-y-4 p-5">
          <Field label="Customer" required error={errors.customer} htmlFor="p-customer">
            <CustomerPicker
              id="p-customer"
              value={customer}
              autoFocus={!initialCustomerId}
              invalid={!!errors.customer}
              onSelect={(c) => { setCustomer(c); setTimeout(() => amountRef.current?.focus(), 0); }}
            />
          </Field>

          {customer && (
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2.5">
                <div className="text-xs text-zinc-500">Currently</div>
                <div className={cn('text-lg font-semibold tabular-nums', cur?.tone === 'advance' && 'text-emerald-700')}>
                  {oq.isLoading ? '…' : oq.isError ? <span className="text-sm text-red-600">Could not load</span> : cur ? (cur.tone === 'zero' ? 'Nothing due' : `${cur.label} ${cur.amount}`) : ''}
                </div>
              </div>
              <div className="rounded-md border border-zinc-300 bg-white px-3 py-2.5">
                <div className="text-xs text-zinc-500">After this payment (estimate)</div>
                <div className={cn('text-lg font-semibold tabular-nums', aft?.tone === 'advance' ? 'text-emerald-700' : 'text-zinc-900')}>
                  {aft ? (aft.tone === 'zero' ? 'Settled' : `${aft.label} ${aft.amount}`) : '…'}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount received (₹)" required error={errors.amount} htmlFor="p-amount">
              <Input
                id="p-amount"
                ref={amountRef}
                inputMode="decimal"
                placeholder="0.00"
                className="h-11 text-right text-lg font-semibold tabular-nums"
                value={amountStr}
                onChange={(e) => setAmount(e.target.value.replace(/[,\s₹]/g, ''))}
                aria-invalid={!!errors.amount}
              />
            </Field>
            <Field label="Date" required error={errors.payDate} htmlFor="p-date">
              <Input id="p-date" type="date" className="h-11" max={todayIso()} value={payDate} onChange={(e) => setPayDate(e.target.value)} />
            </Field>
          </div>
          {current !== null && current > 0 && (
            <button type="button" className="-mt-2 text-xs text-zinc-900 underline-offset-2 hover:underline" onClick={() => setAmount(String(Math.round(current * 100) / 100))}>
              Fill full amount due ({money(current)})
            </button>
          )}

          <Field label="Paid by" required>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup">
              {METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={method === m}
                  onClick={() => setMethod(m)}
                  className={cn(
                    'h-10 rounded-md border text-sm font-medium transition-colors',
                    method === m ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50',
                  )}
                >
                  {METHOD_LABELS[m]}
                </button>
              ))}
            </div>
          </Field>

          {method === 'CHEQUE' ? (
            <div className="grid gap-3 rounded-md border border-zinc-200 p-3 sm:grid-cols-3">
              <Field label="Cheque no." required error={errors.chequeNo} htmlFor="p-chq">
                <Input id="p-chq" inputMode="numeric" value={chequeNo} onChange={(e) => setChequeNo(e.target.value)} aria-invalid={!!errors.chequeNo} />
              </Field>
              <Field label="Bank" htmlFor="p-bank"><Input id="p-bank" value={bank} onChange={(e) => setBank(e.target.value)} placeholder="e.g. HDFC" /></Field>
              <Field label="Cheque date" htmlFor="p-chqdate" hint={chequeDate > todayIso() ? 'Post-dated' : undefined}>
                <Input id="p-chqdate" type="date" value={chequeDate} onChange={(e) => setChequeDate(e.target.value)} />
              </Field>
            </div>
          ) : method !== 'CASH' ? (
            <Field label={method === 'UPI' ? 'UPI reference (optional)' : 'Bank reference / UTR (optional)'} htmlFor="p-ref">
              <Input id="p-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
            </Field>
          ) : null}

          <Field label="Note (optional)" htmlFor="p-notes"><Textarea id="p-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>

          {errors.form && <Alert tone="error">{errors.form}</Alert>}
          <ErrorAlert error={save.error} />

          <Button type="submit" variant="primary" className="h-11 w-full text-base" loading={save.isPending}>
            Save payment{amt > 0 ? ` of ${money(amt)}` : ''}
          </Button>
          <p className="text-center text-xs text-zinc-500">The amount is applied to the oldest unpaid bills first. Anything extra is kept as advance.</p>
        </Card>
      </form>
      {customer && (
        <p className="mt-3 text-center text-xs text-zinc-500">
          <Link href={`/customers/${customer.id}?tab=ledger`} className="hover:underline">See {customer.name}&apos;s full ledger</Link>
        </p>
      )}
    </div>
  );
}

export default function RecordPaymentPage() {
  return (
    <Suspense fallback={<Loading />}>
      <RecordPayment />
    </Suspense>
  );
}
