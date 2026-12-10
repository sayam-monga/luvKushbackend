import { useRouter } from 'expo-router';
import { CustomerForm } from '../../components/customer-form';
import { Screen } from '../../components/ui';

export default function NewCustomerScreen() {
  const router = useRouter();
  return (
    <Screen>
      <CustomerForm onSaved={(c) => router.replace(`/customers/${c.id}`)} />
    </Screen>
  );
}
