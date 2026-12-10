import { useQueries, useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { InvoiceForm } from '../../../components/invoice-form';
import { Banner, Button, Card, ErrorState, Loading, Screen } from '../../../components/ui';
import { invoicesApi, productsApi } from '../../../lib/api/endpoints';
import type { LineValues } from '../../../lib/invoice-lines';

export default function EditDraftScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const iq = useQuery({ queryKey: ['invoice', id], queryFn: () => invoicesApi.get(id) });
  const productIds = [...new Set(iq.data?.items.map((i) => i.productId) ?? [])];
  const pqs = useQueries({ queries: productIds.map((pid) => ({ queryKey: ['product', pid], queryFn: () => productsApi.get(pid) })) });

  if (iq.isLoading || pqs.some((q) => q.isLoading)) return <Screen><Loading /></Screen>;
  if (iq.isError) return <Screen><Card><ErrorState error={iq.error} onRetry={() => iq.refetch()} /></Card></Screen>;
  const inv = iq.data!;
  if (inv.status !== 'DRAFT') {
    return (
      <Screen>
        <Banner tone="amber" title="Only draft bills can be edited">Posted bills are final. Cancel it and create a new bill if something is wrong.</Banner>
        <Button label="Back to bill" onPress={() => router.back()} />
      </Screen>
    );
  }
  const products = new Map(pqs.filter((q) => q.data).map((q) => [q.data!.id, q.data!]));
  const lines: LineValues[] = inv.items.flatMap((it) => {
    const product = products.get(it.productId);
    if (!product) return [];
    return [{
      product, unitId: it.unitId, quantity: String(Number(it.quantity)), unitPrice: String(Number(it.unitPrice)),
      discountPercent: String(Number(it.discountPercent)), resolvedPrice: null, resolvedDiscount: null, taxRate: it.taxRate,
      // Keep the draft's saved rate/discount instead of re-applying today's list price;
      // only values that differ from the resolved price are sent back as overrides
      priceEdited: true,
    }];
  });
  return <InvoiceForm invoice={inv} initialLines={lines} />;
}
