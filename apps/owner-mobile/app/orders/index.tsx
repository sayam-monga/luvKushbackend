import type { OrderStatus } from '@wholesaleos/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { Plus } from 'lucide-react-native';
import { PagedList } from '../../components/list';
import { OrderStatusBadge } from '../../components/order-status';
import { Avatar, Button, Chips, Row, SearchInput, T } from '../../components/ui';
import { ordersApi } from '../../lib/api/endpoints';
import { useAuth } from '../../lib/auth';
import { dateTime } from '../../lib/format';
import { useDebounce } from '../../lib/hooks/use-debounce';
import { usePaged } from '../../lib/hooks/use-paged';
import { colors } from '../../lib/theme';

type Filter = '' | OrderStatus;

export default function OrdersScreen() {
  const router = useRouter();
  const { can } = useAuth();
  const [search, setSearch] = useState('');
  // The home screen links straight to a filtered list (Waiting, Being packed, Ready to bill)
  const params = useLocalSearchParams<{ status?: string }>();
  const [status, setStatus] = useState<Filter>((params.status as Filter | undefined) ?? '');
  const s = useDebounce(search.trim());
  const filters = { search: s || undefined, status: status || undefined };
  const q = usePaged(['orders', 'list', filters], (page, pageSize) => ordersApi.list({ ...filters, page, pageSize }));
  const filtered = Object.values(filters).some(Boolean);
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <PagedList
        q={q}
        keyExtractor={(o) => o.id}
        header={
          <View style={{ gap: 10, paddingVertical: 12 }}>
            {can('order.create') && <Button label="New order for the warehouse" variant="primary" big icon={(p) => <Plus {...p} />} onPress={() => router.push('/orders/new')} />}
            <SearchInput value={search} onChangeText={setSearch} placeholder="Order number or customer" />
            <Chips value={status} onChange={setStatus} options={[
              { value: '', label: 'All' }, { value: 'PENDING', label: 'Waiting' }, { value: 'PICKING', label: 'Being packed' },
              { value: 'READY', label: 'Ready' }, { value: 'INVOICED', label: 'Billed' }, { value: 'CANCELLED', label: 'Cancelled' },
            ]} />
          </View>
        }
        empty={
          <View style={{ padding: 28, alignItems: 'center', gap: 14 }}>
            <T color={colors.text2} align="center">{filtered ? 'No orders match these filters.' : 'No orders yet.'}</T>
            {filtered ? <Button label="Clear filters" onPress={() => { setSearch(''); setStatus(''); }} /> : can('order.create') ? <Button label="New order" variant="primary" onPress={() => router.push('/orders/new')} /> : null}
          </View>
        }
        renderItem={(o) => (
          <Row
            leading={<Avatar name={o.customerName} />}
            title={o.customerName}
            subtitle={`${o.number} · ${dateTime(o.createdAt)}`}
            right={<T v="small" num color={colors.text2}>{`${o.itemsPicked}/${o.itemsTotal} packed`}</T>}
            rightSub={o.picker ? <T v="caption" color={colors.muted}>{o.picker}</T> : undefined}
            badge={<OrderStatusBadge status={o.status} urgent={o.isUrgent} />}
            onPress={() => router.push(`/orders/${o.id}`)}
          />
        )}
      />
    </KeyboardAvoidingView>
  );
}
