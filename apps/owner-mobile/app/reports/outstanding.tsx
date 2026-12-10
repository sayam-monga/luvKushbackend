import type { OutstandingReportRow } from '@wholesaleos/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { BalanceText } from '../../components/balance';
import { Banner, Button, Card, Check, Chips, EmptyState, ErrorState, Loading, Row, Screen, SearchInput, T } from '../../components/ui';
import { reportsApi } from '../../lib/api/endpoints';
import { errorMessage } from '../../lib/api/errors';
import { amount, date, money, num } from '../../lib/format';
import { shareText } from '../../lib/share';
import { colors } from '../../lib/theme';

type SortKey = 'balance' | 'overdueAmount' | 'customerName';

export default function OutstandingReportScreen() {
  const router = useRouter();
  const q = useQuery({ queryKey: ['outstanding-report'], queryFn: reportsApi.outstanding });
  const [sort, setSort] = useState<SortKey>('balance');
  const [search, setSearch] = useState('');
  const [hideSettled, setHideSettled] = useState(true);
  const [shareError, setShareError] = useState<string | null>(null);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (q.data ?? [])
      .filter((r) => !hideSettled || num(r.balance) !== 0)
      .filter((r) => !s || r.customerName.toLowerCase().includes(s) || r.customerCode.toLowerCase().includes(s) || (r.phone ?? '').includes(s))
      .sort((a, b) => (sort === 'customerName' ? a.customerName.localeCompare(b.customerName) : num(b[sort]) - num(a[sort])));
  }, [q.data, sort, search, hideSettled]);

  // Display-only sum of server figures
  const total = rows.reduce((s, r) => s + num(r.balance), 0);

  const share = async () => {
    setShareError(null);
    try {
      const lines = rows.map((r: OutstandingReportRow) => `${r.customerName}: ${amount(r.balance)}${num(r.overdueAmount) > 0 ? ` (overdue ${amount(r.overdueAmount)})` : ''}`);
      await shareText(`Outstanding as of ${date(new Date())}\n\n${lines.join('\n')}\n\nTotal ${money(total)}`, 'Outstanding');
    } catch (e) { setShareError(errorMessage(e)); }
  };

  return (
    <Screen onRefresh={() => q.refetch()}>
      {q.data && <T v="small" color={colors.muted} style={{ marginBottom: 12 }}>{`${total >= 0 ? `${money(total)} receivable` : `Net advance ${money(-total)}`} across ${rows.length} customer${rows.length === 1 ? '' : 's'}`}</T>}
      <SearchInput value={search} onChangeText={setSearch} placeholder="Filter customers" />
      <View style={{ marginVertical: 8 }}>
        <Chips value={sort} onChange={setSort} options={[{ value: 'balance', label: 'Largest balance' }, { value: 'overdueAmount', label: 'Most overdue' }, { value: 'customerName', label: 'Name' }]} />
      </View>
      <Check checked={hideSettled} onChange={setHideSettled} label="Hide settled customers" />
      {shareError ? <Banner tone="red">{shareError}</Banner> : null}
      <Card style={{ marginTop: 8 }}>
        {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : rows.length === 0 ? (
          <EmptyState title={search ? 'No customers match.' : 'Nobody owes you anything right now.'} />
        ) : rows.map((r, i) => (
          <Row
            key={r.customerId}
            title={r.customerName}
            subtitle={`${r.customerCode}${r.lastPaymentDate ? ` · last paid ${date(r.lastPaymentDate)}` : ' · no payments yet'}`}
            right={<BalanceText balance={r.balance} />}
            rightSub={num(r.overdueAmount) > 0 ? <T v="caption" num color={colors.danger}>{`Overdue ${money(r.overdueAmount)}`}</T> : undefined}
            last={i === rows.length - 1}
            onPress={() => router.push({ pathname: '/customers/[id]', params: { id: r.customerId, tab: 'ledger' } })}
          />
        ))}
      </Card>
      {rows.length > 0 && <View style={{ marginTop: 12 }}><Button label="Share list as text" onPress={() => { void share(); }} /></View>}
    </Screen>
  );
}
