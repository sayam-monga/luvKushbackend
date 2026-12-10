import { recordPaymentRequest, type Payment } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { balanceWords } from '../../components/balance';
import { CustomerPickerSheet } from '../../components/pickers';
import { Banner, Button, Card, Chips, DateInput, ErrorBanner, Field, Input, KV, Money, Screen, T } from '../../components/ui';
import { customersApi, paymentsApi, type RecordPaymentBody } from '../../lib/api/endpoints';
import type { Customer } from '../../lib/api/types';
import { useAuth } from '../../lib/auth';
import { amountInWords, date, isValidIsoDate, METHOD_LABELS, money, todayIso } from '../../lib/format';
import { haptic } from '../../lib/haptics';
import { useIdempotencyKey } from '../../lib/hooks/use-idempotency-key';
import { invalidateMoney } from '../../lib/invalidate';
import { balanceAfterPayment, cleanAmountInput, MONEY_INPUT } from '../../lib/money';
import { colors, TOUCH } from '../../lib/theme';

// OTHER exists in the API but the owner asked for just these four on the counter
const METHODS: Payment['method'][] = ['CASH', 'CHEQUE', 'UPI', 'BANK_TRANSFER'];

function Receipt({ payment, onAnother }: { payment: Payment; onAnother: () => void }) {
  const router = useRouter();
  const { session } = useAuth();
  // Fresh from the server: the authoritative balance after this receipt
  const oq = useQuery({ queryKey: ['outstanding', payment.customerId, 'after', payment.id], queryFn: () => customersApi.outstanding(payment.customerId) });
  const after = oq.data ? balanceWords(oq.data.balance) : null;
  const isCheque = payment.method === 'CHEQUE';
  return (
    <Screen
      footer={
        <View style={{ gap: 10 }}>
          <Button label="Record another payment" variant="primary" onPress={onAnother} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button label="View ledger" flex onPress={() => router.replace({ pathname: '/customers/[id]', params: { id: payment.customerId, tab: 'ledger' } })} />
            <Button label="Done" flex onPress={() => router.back()} />
          </View>
        </View>
      }
    >
      <Banner tone="green" title="Payment recorded">
        {isCheque ? 'The cheque is now in your Cheques in hand list until it clears.' : 'The customer’s balance has been updated.'}
      </Banner>
      <Card padded>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <View><T v="label" color={colors.muted}>Payment receipt</T><T v="h2">{payment.number}</T></View>
          <View style={{ alignItems: 'flex-end' }}><T v="small" weight="medium">{session?.tenant.name}</T><T v="caption" color={colors.muted}>{date(payment.paymentDate)}</T></View>
        </View>
        <T style={{ marginTop: 16 }}>Received from <T weight="semibold">{payment.customerName}</T></T>
        <Money value={payment.amount} v="largeTitle" style={{ marginTop: 4 }} />
        <T v="caption" color={colors.muted}>{amountInWords(payment.amount)}</T>
        <View style={{ marginTop: 14 }}>
          <KV label="Method" value={METHOD_LABELS[payment.method]} />
          {payment.reference ? <KV label={isCheque ? 'Cheque no.' : 'Reference'} value={payment.reference} /> : null}
          {payment.bankName ? <KV label="Bank" value={payment.bankName} /> : null}
          {payment.chequeDate ? <KV label="Cheque date" value={date(payment.chequeDate)} /> : null}
          {payment.notes ? <KV label="Note" value={payment.notes} /> : null}
        </View>
        <View style={{ marginTop: 14, backgroundColor: colors.subtle, borderRadius: 8, padding: 12 }}>
          <T v="caption" color={colors.muted}>Balance after this payment</T>
          <T v="title" num color={after?.tone === 'advance' ? colors.success : colors.text}>
            {oq.isLoading ? '...' : after ? (after.tone === 'zero' ? 'Settled, nothing due' : `${after.label} ${after.amount}`) : 'Could not load'}
          </T>
        </View>
      </Card>
    </Screen>
  );
}

export default function RecordPaymentScreen() {
  const params = useLocalSearchParams<{ customerId?: string }>();
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [pick, setPick] = useState(false);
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

  const prefill = useQuery({ queryKey: ['customer', params.customerId], queryFn: () => customersApi.get(params.customerId!), enabled: !!params.customerId });
  useEffect(() => { if (prefill.data && !customer) setCustomer(prefill.data); }, [prefill.data, customer]);

  const oq = useQuery({ queryKey: ['outstanding', customer?.id], queryFn: () => customersApi.outstanding(customer!.id), enabled: !!customer });
  const current = oq.data ? Number(oq.data.balance) : null;
  const amt = MONEY_INPUT.test(amountStr) ? Number(amountStr) : 0;
  const afterEstimate = current !== null ? balanceAfterPayment(current, amt) : null;

  const save = useMutation({
    mutationFn: (body: RecordPaymentBody) => paymentsApi.create(body, idem.get()),
    onSuccess: (p) => { idem.settle(); haptic.success(); invalidateMoney(qc); setDone(p); },
    onError: (e) => idem.settle(e),
  });

  const submit = () => {
    if (save.isPending) return;
    const errs: Record<string, string> = {};
    if (!customer) errs.customer = 'Choose a customer';
    if (!MONEY_INPUT.test(amountStr) || Number(amountStr) <= 0) errs.amount = 'Enter an amount like 5000 or 5000.50';
    if (!isValidIsoDate(payDate)) errs.payDate = 'Enter a date like 2026-04-01';
    if (method === 'CHEQUE' && !chequeNo.trim()) errs.chequeNo = 'Cheque number is required';
    if (method === 'CHEQUE' && !isValidIsoDate(chequeDate)) errs.chequeDate = 'Enter a date like 2026-04-01';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const body: RecordPaymentBody = {
      customerId: customer!.id, amount: amountStr, method, paymentDate: payDate,
      reference: (method === 'CHEQUE' ? chequeNo : reference).trim() || undefined,
      bankName: method === 'CHEQUE' ? bank.trim() || undefined : undefined,
      chequeDate: method === 'CHEQUE' ? chequeDate || undefined : undefined,
      notes: notes.trim() || undefined,
    };
    const check = recordPaymentRequest.safeParse(body);
    if (!check.success) { setErrors({ form: check.error.issues.map((i) => i.message).join('. ') }); return; }
    save.mutate(body);
  };

  const reset = () => {
    setDone(null);
    setAmount(''); setChequeNo(''); setBank(''); setReference(''); setNotes(''); setErrors({});
    setMethod('CASH'); setPayDate(todayIso()); setChequeDate(todayIso());
    save.reset();
  };

  if (done) return <Receipt payment={done} onAnother={reset} />;

  const cur = current !== null ? balanceWords(current) : null;
  const aft = afterEstimate !== null ? balanceWords(afterEstimate) : null;

  return (
    <Screen
      footer={<Button label={`Save payment${amt > 0 ? ` of ${money(amt)}` : ''}`} variant="primary" loading={save.isPending} onPress={submit} />}
    >
      <Field label="Customer" required error={errors.customer}>
        <Pressable onPress={() => setPick(true)} accessibilityRole="button" accessibilityLabel="Choose customer">
          <Card padded style={{ minHeight: TOUCH, borderColor: errors.customer ? colors.danger : colors.border }}>
            {customer ? (
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}><T weight="medium">{customer.name}</T><T v="caption" color={colors.muted}>{customer.code}</T></View>
                <T v="small" weight="medium" color={colors.accent}>Change</T>
              </View>
            ) : <T color={colors.accent} weight="medium">Choose customer</T>}
          </Card>
        </Pressable>
      </Field>

      {customer && (
        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
          <View style={{ flex: 1, backgroundColor: colors.subtle, borderRadius: 8, padding: 12 }}>
            <T v="caption" color={colors.muted}>{cur?.tone === 'advance' ? 'Advance held' : 'Currently owes'}</T>
            <T weight="semibold" num color={cur?.tone === 'advance' ? colors.success : colors.text} style={{ marginTop: 2 }}>
              {oq.isLoading ? '...' : oq.isError ? 'Could not load' : cur ? (cur.tone === 'zero' ? 'Nothing due' : cur.amount) : ''}
            </T>
          </View>
          <View style={{ flex: 1, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 12 }}>
            <T v="caption" color={colors.muted}>After this payment (estimate)</T>
            <T weight="semibold" num color={aft?.tone === 'advance' ? colors.success : colors.text} style={{ marginTop: 2 }}>
              {aft ? (aft.tone === 'zero' ? 'Settled' : aft.tone === 'advance' ? `Advance ${aft.amount}` : aft.amount) : '...'}
            </T>
          </View>
        </View>
      )}

      <Field label="Amount received (₹)" required error={errors.amount}>
        <Input big numeric placeholder="0.00" keyboardType="decimal-pad" value={amountStr} onChangeText={(t) => setAmount(cleanAmountInput(t))} invalid={!!errors.amount} accessibilityLabel="Amount received" />
      </Field>
      {current !== null && current > 0 && (
        <Pressable onPress={() => setAmount(String(Math.round(current * 100) / 100))} accessibilityRole="button" style={{ marginTop: -8, marginBottom: 14, minHeight: 32, justifyContent: 'center' }}>
          <T v="small" weight="medium" color={colors.accent}>{`Fill full amount due (${money(current)})`}</T>
        </Pressable>
      )}

      <Field label="Paid by" required>
        <Chips value={method} onChange={setMethod} columns={2} options={METHODS.map((m) => ({ value: m, label: METHOD_LABELS[m] }))} />
      </Field>

      <Field label="Date" required error={errors.payDate}>
        <DateInput value={payDate} onChange={setPayDate} invalid={!!errors.payDate} accessibilityLabel="Payment date" />
      </Field>

      {method === 'CHEQUE' ? (
        <>
          <Field label="Cheque no." required error={errors.chequeNo}>
            <Input value={chequeNo} onChangeText={setChequeNo} keyboardType="number-pad" invalid={!!errors.chequeNo} accessibilityLabel="Cheque number" />
          </Field>
          <Field label="Bank"><Input value={bank} onChangeText={setBank} placeholder="e.g. HDFC" accessibilityLabel="Bank" /></Field>
          <Field label="Cheque date" error={errors.chequeDate} hint={chequeDate > todayIso() ? 'Post-dated' : undefined}>
            <DateInput value={chequeDate} onChange={setChequeDate} invalid={!!errors.chequeDate} accessibilityLabel="Cheque date" />
          </Field>
        </>
      ) : method !== 'CASH' ? (
        <Field label={method === 'UPI' ? 'UPI reference (optional)' : 'Bank reference / UTR (optional)'}>
          <Input value={reference} onChangeText={setReference} autoCapitalize="characters" accessibilityLabel="Reference" />
        </Field>
      ) : null}

      <Field label="Note (optional)"><Input value={notes} onChangeText={setNotes} accessibilityLabel="Note" /></Field>

      {errors.form ? <Banner tone="red">{errors.form}</Banner> : null}
      <ErrorBanner error={save.error} />
      <T v="caption" color={colors.muted} align="center">The amount is applied to the oldest unpaid bills first. Anything extra is kept as advance.</T>

      <CustomerPickerSheet open={pick} onClose={() => setPick(false)} onSelect={setCustomer} />
    </Screen>
  );
}
