import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CustomerForm } from '../../../components/customer-form';
import { ErrorState, Loading, Screen } from '../../../components/ui';
import { customersApi } from '../../../lib/api/endpoints';

export default function EditCustomerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const q = useQuery({ queryKey: ['customer', id], queryFn: () => customersApi.get(id) });
  return (
    <Screen>
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <CustomerForm key={q.data!.version} customer={q.data!} onSaved={() => router.back()} />
      )}
    </Screen>
  );
}
