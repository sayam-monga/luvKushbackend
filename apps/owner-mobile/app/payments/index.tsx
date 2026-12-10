import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { PaymentRow } from '../../components/billing-rows';
import { PagedList } from '../../components/list';
import { Button, Chips, SearchInput, T } from '../../components/ui';
import { paymentsApi } from '../../lib/api/endpoints';
import { useAuth } from '../../lib/auth';
import { useDebounce } from '../../lib/hooks/use-debounce';
import { usePaged } from '../../lib/hooks/use-paged';
import { colors } from '../../lib/theme';
import { KeyboardAvoidingView, Platform } from 'react-native';

type Method = '' | 'CASH' | 'CHEQUE' | 'UPI' | 'BANK_TRANSFER';

export default function PaymentsScreen() {
  const router = useRouter();
  const { can } = useAuth();
  const [search, setSearch] = useState('');
  const [method, setMethod] = useState<Method>('');
  const s = useDebounce(search.trim());
  const filters = { search: s || undefined, method: method || undefined };
  const q = usePaged(['payments', 'list', filters], (page, pageSize) => paymentsApi.list({ ...filters, page, pageSize }));
  const filtered = Object.values(filters).some(Boolean);
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <PagedList
        q={q}
        keyExtractor={(p) => p.id}
        header={
          <View style={{ gap: 10, paddingVertical: 12 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {can('payment.create') && <Button label="Record payment" variant="primary" flex onPress={() => router.push('/payments/new')} />}
              <Button label="Cheques in hand" flex onPress={() => router.push('/payments/cheques')} />
            </View>
            <SearchInput value={search} onChangeText={setSearch} placeholder="Receipt number or customer" />
            <Chips value={method} onChange={setMethod} options={[{ value: '', label: 'All' }, { value: 'CASH', label: 'Cash' }, { value: 'CHEQUE', label: 'Cheque' }, { value: 'UPI', label: 'UPI' }, { value: 'BANK_TRANSFER', label: 'Bank transfer' }]} />
          </View>
        }
        empty={
          <View style={{ padding: 28, alignItems: 'center', gap: 14 }}>
            <T color={colors.text2} align="center">{filtered ? 'No payments match these filters.' : 'No payments recorded yet.'}</T>
            {filtered ? <Button label="Clear filters" onPress={() => { setSearch(''); setMethod(''); }} /> : can('payment.create') ? <Button label="Record payment" variant="primary" onPress={() => router.push('/payments/new')} /> : null}
          </View>
        }
        renderItem={(p) => <PaymentRow p={p} />}
      />
    </KeyboardAvoidingView>
  );
}
