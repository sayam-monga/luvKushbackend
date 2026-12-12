import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { BalanceText } from '../../components/balance';
import { PagedList } from '../../components/list';
import { Avatar, Button, Row, Screen, SearchInput, T } from '../../components/ui';
import { customersApi, reportsApi } from '../../lib/api/endpoints';
import { useAuth } from '../../lib/auth';
import { money, num } from '../../lib/format';
import { useDebounce } from '../../lib/hooks/use-debounce';
import { usePaged } from '../../lib/hooks/use-paged';
import { colors } from '../../lib/theme';

export default function CustomersScreen() {
  const router = useRouter();
  const { can } = useAuth();
  const [search, setSearch] = useState('');
  const s = useDebounce(search.trim());
  const q = usePaged(['customers', 'list', s], (page, pageSize) => customersApi.list({ search: s || undefined, page, pageSize }));
  // One report call gives every customer's balance; cheaper than a ledger call per row
  const balances = useQuery({ queryKey: ['outstanding-report'], queryFn: reportsApi.outstanding, enabled: can('report.read') });
  const balanceOf = (id: string) => balances.data?.find((r) => r.customerId === id);

  return (
    <Screen
      title="Customers"
      scroll={false}
      right={can('customer.create') ? <Button label="New" variant="primary" small onPress={() => router.push('/customers/new')} /> : undefined}
    >
      <PagedList
        q={q}
        keyExtractor={(c) => c.id}
        header={<View style={{ paddingBottom: 12 }}><SearchInput value={search} onChangeText={setSearch} placeholder="Search name, code or phone" /></View>}
        empty={
          <View style={{ padding: 28, alignItems: 'center', gap: 14 }}>
            <T color={colors.text2} align="center">{s ? 'No customers match your search.' : 'No customers yet.'}</T>
            {!s && can('customer.create') ? <Button label="New customer" variant="primary" onPress={() => router.push('/customers/new')} /> : null}
          </View>
        }
        renderItem={(c) => {
          const b = balanceOf(c.id);
          return (
            <Row
              leading={<Avatar name={c.name} />}
              title={c.name}
              subtitle={[c.code, c.phone].filter(Boolean).join(' · ')}
              right={balances.data ? <BalanceText balance={b?.balance ?? '0'} /> : undefined}
              rightSub={b && num(b.overdueAmount) > 0 ? <T v="caption" num color={colors.danger}>{`Overdue ${money(b.overdueAmount)}`}</T> : undefined}
              chevron
              onPress={() => router.push(`/customers/${c.id}`)}
            />
          );
        }}
      />
    </Screen>
  );
}
