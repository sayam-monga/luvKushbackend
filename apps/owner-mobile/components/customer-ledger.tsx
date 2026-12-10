import type { LedgerEntry } from '@wholesaleos/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { customersApi } from '../lib/api/endpoints';
import { errorMessage } from '../lib/api/errors';
import type { Customer } from '../lib/api/types';
import { useAuth, useFeatures } from '../lib/auth';
import { amount, date, daysAgoIso, firstOfMonthIso, isValidIsoDate, money, num } from '../lib/format';
import { sharePdf, shareText } from '../lib/share';
import { drCr, LEDGER_TYPE_LABEL, statementHtml, statementText } from '../lib/statement';
import { colors } from '../lib/theme';
import { Banner, Button, Card, Chips, DateInput, EmptyState, ErrorState, Field, KV, Loading, Row, Sheet, T } from './ui';

type Range = 'all' | 'month' | '30' | 'custom';

function docHref(e: LedgerEntry) {
  if (!e.documentId) return null;
  if (e.type === 'PAYMENT' || e.type === 'PAYMENT_REVERSED') return `/payments/${e.documentId}`;
  if (e.type === 'INVOICE' || e.type === 'INVOICE_CANCELLED' || e.type === 'OPENING_BALANCE') return `/invoices/${e.documentId}`;
  return null;
}

function BalanceDrCr({ v, weight = 'medium' }: { v: string; weight?: 'medium' | 'semibold' }) {
  const n = num(v);
  return <T v="small" weight={weight} num color={n < 0 ? colors.success : n === 0 ? colors.muted : colors.text}>{drCr(v)}</T>;
}

export function CustomerLedgerView({ customer }: { customer: Customer }) {
  const router = useRouter();
  const { session } = useAuth();
  const { gst } = useFeatures();
  const [range, setRange] = useState<Range>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [sharing, setSharing] = useState<'text' | 'pdf' | null>(null);

  const customOk = (from === '' || isValidIsoDate(from)) && (to === '' || isValidIsoDate(to));
  const f = range === 'month' ? firstOfMonthIso() : range === '30' ? daysAgoIso(30) : range === 'custom' && customOk ? from : '';
  const t = range === 'custom' && customOk ? to : '';

  const q = useQuery({
    queryKey: ['ledger', customer.id, f, t],
    queryFn: () => customersApi.ledger(customer.id, { from: f || undefined, to: t || undefined }),
  });
  const l = q.data;
  const billing = customer.addresses.find((a) => a.type === 'BILLING') ?? customer.addresses[0];
  const meta = () => ({
    businessName: session?.tenant.name ?? '',
    customerName: customer.name,
    customerCode: customer.code,
    phone: customer.phone,
    address: billing ? [billing.line1, billing.line2, billing.city, billing.state, billing.pincode].filter(Boolean).join(', ') : null,
    gstin: customer.gstin,
    showGstin: gst,
  });

  const share = async (kind: 'text' | 'pdf') => {
    if (!l) return;
    setSharing(kind);
    setShareMsg(null);
    try {
      if (kind === 'pdf') await sharePdf(statementHtml(l, meta()), `Statement ${customer.name}`);
      else await shareText(statementText(l, meta()), `Statement ${customer.name}`);
      setShareOpen(false);
    } catch (e) {
      setShareMsg(errorMessage(e));
    } finally {
      setSharing(null);
    }
  };

  return (
    <View>
      <Chips
        value={range}
        onChange={setRange}
        options={[{ value: 'all', label: 'All time' }, { value: 'month', label: 'This month' }, { value: '30', label: 'Last 30 days' }, { value: 'custom', label: 'Custom' }]}
      />
      {range === 'custom' && (
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          <View style={{ flex: 1 }}><Field label="From"><DateInput value={from} onChange={setFrom} invalid={from !== '' && !isValidIsoDate(from)} accessibilityLabel="From date" /></Field></View>
          <View style={{ flex: 1 }}><Field label="To"><DateInput value={to} onChange={setTo} invalid={to !== '' && !isValidIsoDate(to)} accessibilityLabel="To date" /></Field></View>
        </View>
      )}

      <Card style={{ marginTop: 12 }}>
        {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : l ? (
          l.entries.length === 0 && num(l.openingBalance) === 0 ? (
            <EmptyState title="No transactions in this period." />
          ) : (
            <>
              <Row
                title="Opening balance"
                subtitle={l.from ? date(l.from) : 'Start of records'}
                right={<BalanceDrCr v={l.openingBalance} />}
              />
              {l.entries.map((e, i) => {
                const href = docHref(e);
                const isDebit = num(e.debit) !== 0;
                return (
                  <Row
                    key={`${e.documentId ?? 'x'}-${i}`}
                    title={`${LEDGER_TYPE_LABEL[e.type] ?? e.type}${e.documentNumber ? `  ${e.documentNumber}` : ''}`}
                    subtitle={`${date(e.date)}${e.description ? ` · ${e.description.charAt(0).toUpperCase() + e.description.slice(1)}` : ''}`}
                    right={<BalanceDrCr v={e.balance} />}
                    rightSub={<T v="caption" num color={isDebit ? colors.text2 : colors.success}>{isDebit ? `+${amount(e.debit)}` : `-${amount(e.credit)}`}</T>}
                    onPress={href ? () => router.push(href) : undefined}
                  />
                );
              })}
              <View style={{ backgroundColor: colors.subtle, padding: 16, borderTopWidth: 1, borderTopColor: colors.borderStrong }}>
                <KV label="Total debit" value={money(l.totalDebit)} />
                <KV label="Total credit" value={money(l.totalCredit)} />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                  <T weight="semibold">{`Closing balance${l.to ? ` as of ${date(l.to)}` : ''}`}</T>
                  <BalanceDrCr v={l.closingBalance} weight="semibold" />
                </View>
              </View>
            </>
          )
        ) : null}
      </Card>
      <T v="caption" color={colors.muted} style={{ marginTop: 8 }}>Dr = amount the customer owes you. Cr = advance held from the customer.</T>

      <View style={{ marginTop: 12 }}>
        <Button label="Share statement" disabled={!l} onPress={() => { setShareMsg(null); setShareOpen(true); }} />
      </View>

      <Sheet open={shareOpen} onClose={() => setShareOpen(false)} title="Share statement">
        <T color={colors.text2} style={{ marginBottom: 14 }}>
          {`Statement for ${customer.name}, ${l?.from ? date(l.from) : 'start of records'} to ${l?.to ? date(l.to) : 'today'}.`}
        </T>
        {shareMsg ? <Banner tone="red">{shareMsg}</Banner> : null}
        <View style={{ gap: 10 }}>
          <Button label="Share as PDF" variant="primary" loading={sharing === 'pdf'} disabled={sharing !== null} onPress={() => { void share('pdf'); }} />
          <Button label="Share as text" loading={sharing === 'text'} disabled={sharing !== null} onPress={() => { void share('text'); }} />
        </View>
      </Sheet>
    </View>
  );
}
