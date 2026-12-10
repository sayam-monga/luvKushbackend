import type { Invoice } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { BillBadge } from '../../../components/status';
import { Banner, Button, Card, ErrorBanner, ErrorState, Field, Input, KV, Loading, Money, Row, Screen, SectionTitle, Sheet, T } from '../../../components/ui';
import { invoicesApi } from '../../../lib/api/endpoints';
import { errorMessage } from '../../../lib/api/errors';
import { useAuth, useFeatures } from '../../../lib/auth';
import { amount, amountInWords, date, METHOD_LABELS, money, num, percent, qty } from '../../../lib/format';
import { haptic } from '../../../lib/haptics';
import { invalidateMoney } from '../../../lib/invalidate';
import { invoiceHtml } from '../../../lib/invoice-html';
import { invoiceHasTax, isOpeningBalanceNumber } from '../../../lib/money';
import { sharePdf } from '../../../lib/share';
import { colors, hairline } from '../../../lib/theme';

function LineItem({ l, tax, inter }: { l: Invoice['items'][number]; tax: boolean; inter: boolean }) {
  return (
    <View style={{ paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: hairline, borderBottomColor: colors.border }}>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ flex: 1, paddingRight: 12 }}>
          <T weight="medium">{l.description}</T>
          <T v="caption" color={colors.muted}>{l.sku}{tax && l.hsnCode ? ` · HSN ${l.hsnCode}` : ''}</T>
        </View>
        <Money value={l.lineTotal} weight="semibold" />
      </View>
      <T v="small" color={colors.text2} num style={{ marginTop: 4 }}>
        {`${qty(l.quantity)} ${l.unitCode} x ${amount(l.unitPrice)}${num(l.discountPercent) ? `, ${percent(l.discountPercent)} off` : ''}`}
      </T>
      {tax && (
        <T v="caption" color={colors.muted} num style={{ marginTop: 2 }}>
          {`Taxable ${amount(l.taxableAmount)} · GST ${percent(l.taxRate)} (${inter ? `IGST ${amount(l.igst)}` : `CGST ${amount(l.cgst)}, SGST ${amount(l.sgst)}`})`}
        </T>
      )}
    </View>
  );
}

function BillBody({ inv, gst }: { inv: Invoice; gst: boolean }) {
  const router = useRouter();
  const isOB = isOpeningBalanceNumber(inv.number) && inv.items.length === 0;
  const tax = gst || invoiceHasTax(inv);
  const inter = inv.isInterState;

  if (isOB) {
    return (
      <Card padded>
        <T v="label" color={colors.muted}>Opening balance</T>
        <T v="h2" style={{ marginTop: 2, marginBottom: 12 }}>{inv.customer.name} ({inv.customer.code})</T>
        <KV label="As of" value={date(inv.invoiceDate)} />
        <KV label="Amount" value={money(inv.grandTotal)} bold />
        <KV label="Received against it" value={money(inv.amountPaid)} />
        <KV label="Still due" value={money(inv.balanceDue)} bold />
        {inv.notes ? <T v="small" color={colors.text2} style={{ marginTop: 10 }}>{inv.notes}</T> : null}
      </Card>
    );
  }

  return (
    <View>
      <Card padded>
        <KV label="Invoice no." value={inv.number ?? 'Not assigned (draft)'} bold />
        <KV label="Date" value={date(inv.invoiceDate)} />
        <KV label="Due date" value={date(inv.dueDate)} />
        <KV label="Customer code" value={inv.customer.code} />
        {tax && <KV label="GSTIN" value={inv.customer.gstin ?? 'Unregistered'} />}
        {tax && <KV label="Place of supply" value={inv.customer.stateCode ?? inv.seller?.stateCode ?? 'Not set'} />}
        {tax && <KV label="Supply type" value={inter ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)'} />}
        {inv.customer.address ? <T v="small" color={colors.muted} style={{ marginTop: 6 }}>{inv.customer.address}</T> : null}
      </Card>

      <SectionTitle>Items</SectionTitle>
      <Card>
        {inv.items.length ? inv.items.map((l) => <LineItem key={l.id} l={l} tax={tax} inter={inter} />) : <View style={{ padding: 20 }}><T color={colors.muted} align="center">No items</T></View>}
      </Card>

      <Card padded style={{ marginTop: 12 }}>
        <KV label={tax ? 'Gross amount' : 'Subtotal'} value={amount(inv.subtotal)} />
        {num(inv.discountTotal) !== 0 && <KV label="Discount" value={`-${amount(inv.discountTotal)}`} />}
        {tax && (
          <>
            <KV label="Taxable value" value={amount(inv.taxableTotal)} />
            {inter ? <KV label="IGST" value={amount(inv.igstTotal)} /> : <><KV label="CGST" value={amount(inv.cgstTotal)} /><KV label="SGST" value={amount(inv.sgstTotal)} /></>}
          </>
        )}
        {num(inv.roundOff) !== 0 && <KV label="Round off" value={amount(inv.roundOff)} />}
        <View style={{ height: hairline, backgroundColor: colors.border, marginVertical: 6 }} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T weight="semibold">Grand total</T><Money value={inv.grandTotal} v="h2" weight="semibold" /></View>
        {inv.status === 'POSTED' && (
          <>
            <KV label="Received" value={money(inv.amountPaid)} />
            <KV label="Balance due" value={money(inv.balanceDue)} bold />
          </>
        )}
        <T v="caption" color={colors.muted} style={{ marginTop: 8 }}>{amountInWords(inv.grandTotal)}</T>
      </Card>

      {inv.notes ? (<><SectionTitle>Notes</SectionTitle><Card padded><T>{inv.notes}</T></Card></>) : null}

      {inv.payments.length > 0 && (
        <>
          <SectionTitle>Payments received</SectionTitle>
          <Card>
            {inv.payments.map((p, i) => (
              <Row key={`${p.paymentId}-${p.amount}`} title={p.number} subtitle={`${date(p.date)} · ${METHOD_LABELS[p.method] ?? p.method}`} right={<Money value={p.amount} weight="medium" />}
                last={i === inv.payments.length - 1} onPress={() => router.push(`/payments/${p.paymentId}`)} />
            ))}
          </Card>
        </>
      )}
    </View>
  );
}

export default function InvoiceDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { can } = useAuth();
  const { gst } = useFeatures();
  const [dialog, setDialog] = useState<'post' | 'cancel' | 'delete' | null>(null);
  const [reason, setReason] = useState('');
  const [shareError, setShareError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const q = useQuery({ queryKey: ['invoice', id], queryFn: () => invoicesApi.get(id) });

  const onDone = (inv?: Invoice) => {
    if (inv) qc.setQueryData(['invoice', id], inv);
    invalidateMoney(qc);
    setDialog(null);
    haptic.success();
  };
  const post = useMutation({ mutationFn: () => invoicesApi.post(id), onSuccess: onDone });
  const cancel = useMutation({ mutationFn: () => invoicesApi.cancel(id, reason.trim()), onSuccess: onDone });
  const del = useMutation({
    mutationFn: () => invoicesApi.remove(id),
    onSuccess: () => { invalidateMoney(qc); haptic.success(); router.back(); },
  });

  if (q.isLoading) return <Screen><Loading /></Screen>;
  if (q.isError) return <Screen><Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card></Screen>;
  const inv = q.data!;
  const isOB = isOpeningBalanceNumber(inv.number) && inv.items.length === 0;
  const due = num(inv.balanceDue);
  const canPay = inv.status === 'POSTED' && due > 0 && can('payment.create');
  const canPost = inv.status === 'DRAFT' && can('invoice.post');

  const sharePdfNow = async () => {
    setSharing(true);
    setShareError(null);
    try { await sharePdf(invoiceHtml(inv, gst), inv.number ?? 'Draft bill'); } catch (e) { setShareError(errorMessage(e)); } finally { setSharing(false); }
  };

  const footer = canPost || canPay || (inv.status === 'DRAFT' && can('invoice.create')) ? (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {inv.status === 'DRAFT' && can('invoice.create') && <Button label="Edit draft" flex onPress={() => router.push(`/invoices/${id}/edit`)} />}
      {canPost && <Button label="Post bill" variant="primary" flex onPress={() => { post.reset(); setDialog('post'); }} />}
      {canPay && <Button label="Record payment" variant="primary" flex onPress={() => router.push({ pathname: '/payments/new', params: { customerId: inv.customerId } })} />}
    </View>
  ) : undefined;

  return (
    <Screen onRefresh={() => q.refetch()} footer={footer}>
      <Stack.Screen options={{ title: isOB ? 'Opening balance' : inv.number ?? 'Draft bill' }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <BillBadge status={inv.status} paymentStatus={inv.paymentStatus} />
        <Pressable onPress={() => router.push(`/customers/${inv.customerId}`)} accessibilityRole="link" hitSlop={8}>
          <T weight="medium" color={colors.accent}>{inv.customer.name}</T>
        </Pressable>
      </View>

      <View style={{ marginTop: 12 }}>
        {inv.warnings?.length > 0 && <Banner tone="amber" title="Warnings">{inv.warnings.map((w) => w.message).join('\n')}</Banner>}
        {inv.status === 'CANCELLED' && <Banner tone="red" title={`Cancelled${inv.cancelledAt ? ` on ${date(inv.cancelledAt)}` : ''}`}>{inv.cancelReason ?? ''}</Banner>}
        {inv.status === 'DRAFT' && <Banner tone="gray">This is a draft. It does not affect stock or the customer&apos;s balance until you post it.</Banner>}
        <ErrorBanner error={post.error && dialog === null ? post.error : del.error} />
        {shareError ? <Banner tone="red">{shareError}</Banner> : null}
      </View>

      <BillBody inv={inv} gst={gst} />

      <View style={{ gap: 10, marginTop: 20 }}>
        {!isOB && <Button label="Share invoice as PDF" loading={sharing} onPress={() => { void sharePdfNow(); }} />}
        {inv.status === 'POSTED' && can('invoice.cancel') && <Button label="Cancel bill" variant="danger" onPress={() => { cancel.reset(); setReason(''); setDialog('cancel'); }} />}
        {inv.status === 'DRAFT' && can('invoice.create') && <Button label="Delete draft" variant="danger" onPress={() => { del.reset(); setDialog('delete'); }} />}
      </View>

      <Sheet open={dialog === 'post'} onClose={() => setDialog(null)} title="Post this bill?"
        footer={<><Button label="Not now" flex onPress={() => setDialog(null)} /><Button label="Post bill" variant="primary" flex loading={post.isPending} onPress={() => post.mutate()} /></>}>
        <T color={colors.text2}>{`Posting gives the bill a number, deducts the items from stock and adds ${money(inv.grandTotal)} to ${inv.customer.name}'s balance. Posted bills cannot be edited.`}</T>
        <View style={{ marginTop: 12 }}><ErrorBanner error={post.error} /></View>
      </Sheet>

      <Sheet open={dialog === 'cancel'} onClose={() => setDialog(null)} title={`Cancel bill ${inv.number ?? ''}`}
        footer={<><Button label="Keep bill" flex onPress={() => setDialog(null)} /><Button label="Cancel bill" variant="danger" flex loading={cancel.isPending} disabled={reason.trim().length < 3} onPress={() => cancel.mutate()} /></>}>
        <T color={colors.text2} style={{ marginBottom: 12 }}>The bill stays on record as cancelled. Stock is returned and the amount is removed from the customer&apos;s balance.</T>
        {num(inv.amountPaid) > 0 && <Banner tone="amber">{`${money(inv.amountPaid)} already received against this bill will become an advance for the customer.`}</Banner>}
        <Field label="Reason" required hint="At least 3 characters"><Input value={reason} onChangeText={setReason} multiline style={{ minHeight: 72, textAlignVertical: 'top' }} accessibilityLabel="Reason" /></Field>
        <ErrorBanner error={cancel.error} />
      </Sheet>

      <Sheet open={dialog === 'delete'} onClose={() => setDialog(null)} title="Delete draft?"
        footer={<><Button label="Keep" flex onPress={() => setDialog(null)} /><Button label="Delete draft" variant="danger" flex loading={del.isPending} onPress={() => del.mutate()} /></>}>
        <T color={colors.text2}>This draft will be removed permanently.</T>
        <View style={{ marginTop: 12 }}><ErrorBanner error={del.error} /></View>
      </Sheet>
    </Screen>
  );
}
