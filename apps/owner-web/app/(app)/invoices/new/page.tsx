'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { InvoiceForm } from '@/components/invoice-form';
import { Loading, PageHeader } from '@/components/ui';

function NewBill() {
  const params = useSearchParams();
  const customerId = params.get('customerId');
  return (
    <div>
      <PageHeader title="New bill" back={customerId ? { href: `/customers/${customerId}`, label: 'Customer' } : { href: '/invoices', label: 'Bills' }} />
      <InvoiceForm initialCustomerId={customerId} />
    </div>
  );
}

export default function NewBillPage() {
  return (
    <Suspense fallback={<Loading />}>
      <NewBill />
    </Suspense>
  );
}
