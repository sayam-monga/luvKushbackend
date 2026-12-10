import { useLocalSearchParams } from 'expo-router';
import { InvoiceForm } from '../../components/invoice-form';

export default function NewBillScreen() {
  const { customerId } = useLocalSearchParams<{ customerId?: string }>();
  return <InvoiceForm initialCustomerId={customerId ?? null} />;
}
