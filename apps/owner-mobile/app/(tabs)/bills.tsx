import type { Invoice } from '@wholesaleos/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { PagedList } from '../../components/list';
import { BillBadge } from '../../components/status';
import { Avatar, Button, Check, Money, Row, Screen, SearchInput, Segmented, T } from '../../components/ui';
import { isOpeningBalanceNumber } from '../../lib/money';
import { invoicesApi } from '../../lib/api/endpoints';
import { useAuth } from '../../lib/auth';
import { date } from '../../lib/format';
import { usePaged } from '../../lib/hooks/use-paged';
import { useDebounce } from '../../lib/hooks/use-debounce';
import { colors } from '../../lib/theme';

type StatusFilter = Invoice['status'] | '';

export default function BillsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ overdue?: string }>();
  const { can } = useAuth();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [overdueOnly, setOverdueOnly] = useState(params.overdue === '1');
  useEffect(() => { setOverdueOnly(params.overdue === '1'); }, [params.overdue]);
  const s = useDebounce(search.trim());
  const filters = { search: s || undefined, status: status || undefined, overdueOnly: overdueOnly || undefined };
  const q = usePaged(['invoices', 'list', filters], (page, pageSize) => invoicesApi.list({ ...filters, page, pageSize }));
  const filtered = Object.values(filters).some(Boolean);

  return (
    <Screen
      title="Bills"
      scroll={false}
      right={can('invoice.create') ? <Button label="New bill" variant="primary" small onPress={() => router.push('/invoices/new')} /> : undefined}
    >
      <PagedList
        q={q}
        keyExtractor={(i) => i.id}
        header={
          <View style={{ gap: 10, paddingBottom: 12 }}>
            <SearchInput value={search} onChangeText={setSearch} placeholder="Bill number or customer" />
            <Segmented
              value={status}
              onChange={setStatus}
              options={[{ value: '', label: 'All' }, { value: 'DRAFT', label: 'Draft' }, { value: 'POSTED', label: 'Posted' }, { value: 'CANCELLED', label: 'Cancelled' }]}
            />
            <Check checked={overdueOnly} onChange={setOverdueOnly} label="Overdue only" />
          </View>
        }
        empty={
          <View style={{ padding: 28, alignItems: 'center', gap: 14 }}>
            <T color={colors.text2} align="center">{filtered ? 'No bills match these filters.' : 'No bills yet.'}</T>
            {filtered
              ? <Button label="Clear filters" onPress={() => { setSearch(''); setStatus(''); setOverdueOnly(false); }} />
              : can('invoice.create') ? <Button label="New bill" variant="primary" onPress={() => router.push('/invoices/new')} /> : null}
          </View>
        }
        renderItem={(i) => (
          <Row
            leading={<Avatar name={i.customerName} />}
            title={i.customerName}
            subtitle={`${i.number ?? 'Draft'} · ${date(i.invoiceDate)}${isOpeningBalanceNumber(i.number) ? ' · Opening balance' : ''}`}
            right={<Money value={i.grandTotal} weight="medium" />}
            rightSub={i.status === 'POSTED' && Number(i.balanceDue) > 0 ? <T v="caption" num color={colors.muted}>{`Due `}<Money value={i.balanceDue} v="caption" color={colors.muted} /></T> : undefined}
            badge={<BillBadge status={i.status} paymentStatus={i.paymentStatus} daysOverdue={i.daysOverdue} />}
            onPress={() => router.push(`/invoices/${i.id}`)}
          />
        )}
      />
    </Screen>
  );
}
