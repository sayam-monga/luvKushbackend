'use client';

import { useQueries, useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { InvoiceForm, type LineValues } from '@/components/invoice-form';
import { Alert, Card, ErrorState, LinkButton, Loading, PageHeader } from '@/components/ui';
import { invoicesApi, productsApi } from '@/lib/api/endpoints';

export default function EditDraftPage() {
  const { id } = useParams<{ id: string }>();
  const iq = useQuery({ queryKey: ['invoice', id], queryFn: () => invoicesApi.get(id) });
  const productIds = [...new Set(iq.data?.items.map((i) => i.productId) ?? [])];
  const pqs = useQueries({
    queries: productIds.map((pid) => ({ queryKey: ['product', pid], queryFn: () => productsApi.get(pid) })),
  });

  if (iq.isLoading || pqs.some((q) => q.isLoading)) return <Loading />;
  if (iq.isError) return <Card><ErrorState error={iq.error} onRetry={() => iq.refetch()} /></Card>;
  const inv = iq.data!;
  if (inv.status !== 'DRAFT') {
    return (
      <div>
        <PageHeader title={`Bill ${inv.number ?? ''}`} back={{ href: `/invoices/${id}`, label: 'Bill' }} />
        <Alert tone="warning" title="Only draft bills can be edited">
          Posted bills are final. Cancel it and create a new bill if something is wrong.
        </Alert>
        <div className="mt-3"><LinkButton href={`/invoices/${id}`}>Back to bill</LinkButton></div>
      </div>
    );
  }
  const products = new Map(pqs.filter((q) => q.data).map((q) => [q.data!.id, q.data!]));
  const lines: LineValues[] = inv.items.map((it) => ({
    product: products.get(it.productId) ?? null,
    unitId: it.unitId,
    quantity: String(Number(it.quantity)),
    unitPrice: String(Number(it.unitPrice)),
    discountPercent: String(Number(it.discountPercent)),
    resolvedPrice: null,
    resolvedDiscount: null,
    taxRate: it.taxRate,
    // Keep the draft's saved rate/discount instead of re-applying today's list price;
    // only values that differ from the resolved price are sent back as overrides
    priceEdited: true,
  }));
  return (
    <div>
      <PageHeader title="Edit draft bill" back={{ href: `/invoices/${id}`, label: 'Bill' }} />
      <InvoiceForm invoice={inv} initialLines={lines} />
    </div>
  );
}
