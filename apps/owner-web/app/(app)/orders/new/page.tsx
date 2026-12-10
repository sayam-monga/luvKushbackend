'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { OrderForm } from '@/components/order-form';
import { EmptyState, Card, Loading, PageHeader } from '@/components/ui';
import { useAuth } from '@/lib/auth';

function NewOrder() {
  const params = useSearchParams();
  const { can } = useAuth();
  const customerId = params.get('customerId');
  return (
    <div>
      <PageHeader
        title="New order"
        subtitle="The warehouse is alerted as soon as you send it."
        back={customerId ? { href: `/customers/${customerId}?tab=orders`, label: 'Customer' } : { href: '/orders', label: 'Orders' }}
      />
      {can('order.create') ? <OrderForm initialCustomerId={customerId} /> : <Card><EmptyState title="You do not have permission to create orders." /></Card>}
    </div>
  );
}

export default function NewOrderPage() {
  return (
    <Suspense fallback={<Loading />}>
      <NewOrder />
    </Suspense>
  );
}
