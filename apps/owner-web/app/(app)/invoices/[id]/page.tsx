'use client';

import type { Invoice } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { isOpeningBalanceNumber } from '@/components/billing-tables';
import { InvoiceStatusBadge, PaymentStatusBadge } from '@/components/status';
import { Alert, Button, Card, Dialog, ErrorAlert, ErrorState, Field, LinkButton, Loading, PageHeader, Textarea } from '@/components/ui';
import { invoicesApi } from '@/lib/api/endpoints';
import { useAuth, useFeatures } from '@/lib/auth';
import { amount, amountInWords, date, METHOD_LABELS, money, percent, qty } from '@/lib/format';

function invalidateMoney(qc: ReturnType<typeof useQueryClient>) {
  for (const k of ['invoices', 'ledger', 'outstanding', 'outstanding-report', 'dashboard', 'stock', 'payments']) qc.invalidateQueries({ queryKey: [k] });
}

/** Tax columns show when GST is on, or when this bill itself carries tax (bills posted while GST was on). */
function invoiceHasTax(inv: Invoice) {
  return [inv.cgstTotal, inv.sgstTotal, inv.igstTotal].some((v) => Number(v) !== 0);
}

function TaxInvoice({ inv, gst }: { inv: Invoice; gst: boolean }) {
  const isOB = isOpeningBalanceNumber(inv.number) && inv.items.length === 0;
  const tax = gst || invoiceHasTax(inv);
  const inter = inv.isInterState;
  const seller = inv.seller;

  if (isOB) {
    return (
      <Card className="print-area p-6">
        <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Opening balance</div>
        <div className="mt-1 text-lg font-semibold">{inv.customer.name} ({inv.customer.code})</div>
        <div className="mt-4 grid max-w-md grid-cols-2 gap-y-1.5 text-sm">
          <span className="text-zinc-500">As of</span><span className="num">{date(inv.invoiceDate)}</span>
          <span className="text-zinc-500">Amount</span><span className="num font-semibold">{money(inv.grandTotal)}</span>
          <span className="text-zinc-500">Received against it</span><span className="num">{money(inv.amountPaid)}</span>
          <span className="text-zinc-500">Still due</span><span className="num font-semibold">{money(inv.balanceDue)}</span>
        </div>
        {inv.notes && <p className="mt-4 text-sm text-zinc-600">{inv.notes}</p>}
      </Card>
    );
  }

  const cols = !tax ? 6 : inter ? 10 : 11;
  return (
    <Card className="print-area overflow-hidden">
      <div className="border-b border-zinc-300 p-5">
        <div className="flex flex-wrap justify-between gap-4">
          <div>
            <div className="text-lg font-bold">{seller?.name ?? 'Seller'}</div>
            {tax && seller?.gstin && <div className="text-xs">GSTIN: <span className="font-mono">{seller.gstin}</span></div>}
            {tax && seller?.stateCode && <div className="text-xs">State code: {seller.stateCode}</div>}
          </div>
          <div className="text-right">
            <div className="text-base font-bold tracking-wide">{inv.status === 'DRAFT' ? 'DRAFT BILL' : tax ? 'TAX INVOICE' : 'INVOICE'}</div>
            <table className="ml-auto mt-1 text-xs">
              <tbody>
                <tr><td className="pr-3 text-zinc-500">Invoice no.</td><td className="text-right font-semibold">{inv.number ?? 'Not assigned (draft)'}</td></tr>
                <tr><td className="pr-3 text-zinc-500">Date</td><td className="text-right">{date(inv.invoiceDate)}</td></tr>
                <tr><td className="pr-3 text-zinc-500">Due date</td><td className="text-right">{date(inv.dueDate)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
        <div className="mt-4 grid gap-4 border-t border-zinc-200 pt-3 sm:grid-cols-2">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Bill to</div>
            <div className="font-semibold">{inv.customer.name}</div>
            {inv.customer.address && <div className="text-xs text-zinc-700">{inv.customer.address}</div>}
            {tax && <div className="text-xs">GSTIN: {inv.customer.gstin ? <span className="font-mono">{inv.customer.gstin}</span> : 'Unregistered'}</div>}
          </div>
          <div className="text-xs sm:text-right">
            {tax && (
              <>
                <div><span className="text-zinc-500">Place of supply:</span> {inv.customer.stateCode ?? seller?.stateCode ?? 'Not set'}</div>
                <div><span className="text-zinc-500">Supply type:</span> {inter ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)'}</div>
              </>
            )}
            <div><span className="text-zinc-500">Customer code:</span> {inv.customer.code}</div>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full text-xs [&_td:first-child]:pl-5 [&_td:last-child]:pr-5 [&_th:first-child]:pl-5 [&_th:last-child]:pr-5">
          <thead className="border-b border-zinc-300 bg-zinc-50 text-left text-[10px] font-semibold uppercase tracking-wide text-zinc-600">
            <tr>
              <th className="w-10 px-2 py-2">#</th>
              <th className={tax ? 'px-2 py-2' : 'w-1/2 px-2 py-2'}>Item</th>
              {tax && <th className="px-2 py-2">HSN</th>}
              <th className="px-2 py-2 text-right">Qty</th>
              <th className="px-2 py-2 text-right">Rate</th>
              <th className="px-2 py-2 text-right">Disc</th>
              {tax && (
                <>
                  <th className="px-2 py-2 text-right">Taxable</th>
                  <th className="px-2 py-2 text-right">GST</th>
                  {inter ? (
                    <th className="px-2 py-2 text-right">IGST</th>
                  ) : (
                    <>
                      <th className="px-2 py-2 text-right">CGST</th>
                      <th className="px-2 py-2 text-right">SGST</th>
                    </>
                  )}
                </>
              )}
              <th className="px-2 py-2 text-right">{tax ? 'Total' : 'Amount'}</th>
            </tr>
          </thead>
          <tbody>
            {inv.items.map((l, i) => (
              <tr key={l.id} className="border-b border-zinc-100">
                <td className="px-2 py-1.5 text-zinc-500">{i + 1}</td>
                <td className="px-2 py-1.5">
                  <div className="font-medium">{l.description}</div>
                  <div className="text-[10px] text-zinc-500">{l.sku}</div>
                </td>
                {tax && <td className="px-2 py-1.5">{l.hsnCode ?? ''}</td>}
                <td className="px-2 py-1.5 num">{qty(l.quantity)} {l.unitCode}</td>
                <td className="px-2 py-1.5 num">{amount(l.unitPrice)}</td>
                <td className="px-2 py-1.5 num">{Number(l.discountPercent) ? percent(l.discountPercent) : ''}</td>
                {tax && (
                  <>
                    <td className="px-2 py-1.5 num">{amount(l.taxableAmount)}</td>
                    <td className="px-2 py-1.5 num">{percent(l.taxRate)}</td>
                    {inter ? (
                      <td className="px-2 py-1.5 num">{amount(l.igst)}</td>
                    ) : (
                      <>
                        <td className="px-2 py-1.5 num">{amount(l.cgst)}</td>
                        <td className="px-2 py-1.5 num">{amount(l.sgst)}</td>
                      </>
                    )}
                  </>
                )}
                <td className="px-2 py-1.5 num font-medium">{amount(l.lineTotal)}</td>
              </tr>
            ))}
            {inv.items.length === 0 && (
              <tr><td colSpan={cols} className="px-2 py-6 text-center text-zinc-500">No items</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="grid gap-6 border-t border-zinc-300 p-5 md:grid-cols-[1fr_18rem]">
        <div className="space-y-3 text-xs">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Amount in words</div>
            <div className="font-medium">{amountInWords(inv.grandTotal)}</div>
          </div>
          {inv.notes && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Notes</div>
              <div className="whitespace-pre-line">{inv.notes}</div>
            </div>
          )}
          {inv.payments.length > 0 && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Payments received</div>
              <table className="mt-1 text-xs">
                <tbody>
                  {inv.payments.map((p) => (
                    <tr key={`${p.paymentId}-${p.amount}`}>
                      <td className="pr-3">
                        <Link href={`/payments/${p.paymentId}`} className="text-zinc-900 underline-offset-2 hover:underline">{p.number}</Link>
                      </td>
                      <td className="pr-3">{date(p.date)}</td>
                      <td className="pr-3">{METHOD_LABELS[p.method] ?? p.method}</td>
                      <td className="num">{money(p.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <table className="w-full text-sm">
          <tbody className="[&_td]:py-0.5">
            <tr><td className="text-zinc-600">{tax ? 'Gross amount' : 'Subtotal'}</td><td className="num">{amount(inv.subtotal)}</td></tr>
            {Number(inv.discountTotal) !== 0 && <tr><td className="text-zinc-600">Discount</td><td className="num">-{amount(inv.discountTotal)}</td></tr>}
            {tax && (
              <>
                <tr><td className="text-zinc-600">Taxable value</td><td className="num">{amount(inv.taxableTotal)}</td></tr>
                {inter ? (
                  <tr><td className="text-zinc-600">IGST</td><td className="num">{amount(inv.igstTotal)}</td></tr>
                ) : (
                  <>
                    <tr><td className="text-zinc-600">CGST</td><td className="num">{amount(inv.cgstTotal)}</td></tr>
                    <tr><td className="text-zinc-600">SGST</td><td className="num">{amount(inv.sgstTotal)}</td></tr>
                  </>
                )}
              </>
            )}
            {Number(inv.roundOff) !== 0 && <tr><td className="text-zinc-600">Round off</td><td className="num">{amount(inv.roundOff)}</td></tr>}
            <tr className="border-t border-zinc-300 text-base font-bold"><td className="pt-1.5">Grand total</td><td className="num pt-1.5">{money(inv.grandTotal)}</td></tr>
            {inv.status === 'POSTED' && (
              <>
                <tr><td className="text-zinc-600">Received</td><td className="num">{money(inv.amountPaid)}</td></tr>
                <tr className="font-semibold"><td>Balance due</td><td className="num">{money(inv.balanceDue)}</td></tr>
              </>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end border-t border-zinc-200 px-5 pb-6 pt-10 text-xs">
        <div className="text-center">
          <div className="mb-8">For {seller?.name ?? ''}</div>
          <div className="border-t border-zinc-400 px-6 pt-1">Authorised signatory</div>
        </div>
      </div>
    </Card>
  );
}

function InvoiceDetail() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const { can } = useAuth();
  const { gst } = useFeatures();
  const [dialog, setDialog] = useState<'post' | 'cancel' | 'delete' | null>(null);
  const [reason, setReason] = useState('');
  const q = useQuery({ queryKey: ['invoice', id], queryFn: () => invoicesApi.get(id) });

  const onDone = (inv?: Invoice) => {
    if (inv) qc.setQueryData(['invoice', id], inv);
    invalidateMoney(qc);
    setDialog(null);
  };
  const post = useMutation({ mutationFn: () => invoicesApi.post(id), onSuccess: onDone });
  const cancel = useMutation({ mutationFn: () => invoicesApi.cancel(id, reason.trim()), onSuccess: onDone });
  const del = useMutation({
    mutationFn: () => invoicesApi.remove(id),
    onSuccess: () => {
      invalidateMoney(qc);
      router.replace('/invoices');
    },
  });

  if (q.isLoading) return <Loading />;
  if (q.isError) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>;
  const inv = q.data!;
  const isOB = isOpeningBalanceNumber(inv.number) && inv.items.length === 0;
  const due = Number(inv.balanceDue);

  return (
    <div>
      <PageHeader
        back={{ href: '/invoices', label: 'Bills' }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {isOB ? 'Opening balance' : inv.number ?? 'Draft bill'}
            {inv.status === 'POSTED' ? <PaymentStatusBadge status={inv.paymentStatus} /> : <InvoiceStatusBadge status={inv.status} />}
          </span>
        }
        subtitle={
          <>
            <Link href={`/customers/${inv.customerId}`} className="hover:text-zinc-900 hover:underline">{inv.customer.name}</Link>
            {inv.orderId && can('order.read') && (
              <> · <Link href={`/orders/${inv.orderId}`} className="hover:text-zinc-900 hover:underline">From order</Link></>
            )}
          </>
        }
        actions={
          <>
            {inv.status === 'DRAFT' && can('invoice.create') && (
              <>
                <Button variant="danger" onClick={() => setDialog('delete')}>Delete</Button>
                <LinkButton href={`/invoices/${id}/edit`}>Edit</LinkButton>
              </>
            )}
            {inv.status === 'POSTED' && can('invoice.cancel') && <Button variant="danger" onClick={() => setDialog('cancel')}>Cancel bill</Button>}
            {!isOB && <Button onClick={() => window.print()}>Print</Button>}
            {inv.status === 'POSTED' && due > 0 && can('payment.create') && (
              <LinkButton href={`/payments/new?customerId=${inv.customerId}`} variant="success">Record payment</LinkButton>
            )}
            {inv.status === 'DRAFT' && can('invoice.post') && <Button variant="primary" onClick={() => setDialog('post')}>Post bill</Button>}
          </>
        }
      />

      <div className="no-print mb-4 space-y-2">
        {inv.warnings?.length > 0 && (
          <Alert tone="warning" title={params.get('w') ? 'Saved with warnings' : 'Warnings'}>
            <ul className="list-disc pl-4">{inv.warnings.map((w) => <li key={w.code}>{w.message}</li>)}</ul>
          </Alert>
        )}
        {inv.status === 'CANCELLED' && (
          <Alert tone="error" title={`Cancelled${inv.cancelledAt ? ` on ${date(inv.cancelledAt)}` : ''}`}>{inv.cancelReason}</Alert>
        )}
        {inv.status === 'DRAFT' && (
          <Alert tone="info">This is a draft. It does not affect stock or the customer&apos;s balance until you post it.</Alert>
        )}
        {(post.error || del.error) && <ErrorAlert error={post.error ?? del.error} />}
      </div>

      <TaxInvoice inv={inv} gst={gst} />

      <Dialog
        open={dialog === 'post'}
        onClose={() => setDialog(null)}
        title="Post this bill?"
        footer={<><Button onClick={() => setDialog(null)}>Not now</Button><Button variant="primary" loading={post.isPending} onClick={() => post.mutate()}>Post bill</Button></>}
      >
        <p className="text-sm text-zinc-600">Posting gives the bill a number, deducts the items from stock and adds {money(inv.grandTotal)} to {inv.customer.name}&apos;s balance. Posted bills cannot be edited.</p>
        <ErrorAlert error={post.error} className="mt-3" />
      </Dialog>

      <Dialog
        open={dialog === 'cancel'}
        onClose={() => setDialog(null)}
        title={`Cancel bill ${inv.number ?? ''}`}
        footer={
          <>
            <Button onClick={() => setDialog(null)}>Keep bill</Button>
            <Button variant="danger" loading={cancel.isPending} disabled={reason.trim().length < 3} onClick={() => cancel.mutate()}>Cancel bill</Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-zinc-600">The bill stays on record as cancelled. Stock is returned and the amount is removed from the customer&apos;s balance.</p>
          {Number(inv.amountPaid) > 0 && <Alert tone="warning">{money(inv.amountPaid)} already received against this bill will become an advance for the customer.</Alert>}
          <Field label="Reason" required hint="At least 3 characters"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} /></Field>
          <ErrorAlert error={cancel.error} />
        </div>
      </Dialog>

      <Dialog
        open={dialog === 'delete'}
        onClose={() => setDialog(null)}
        title="Delete draft?"
        footer={<><Button onClick={() => setDialog(null)}>Keep</Button><Button variant="danger" loading={del.isPending} onClick={() => del.mutate()}>Delete draft</Button></>}
      >
        <p className="text-sm text-zinc-600">This draft will be removed permanently.</p>
        <ErrorAlert error={del.error} className="mt-3" />
      </Dialog>
    </div>
  );
}

export default function InvoiceDetailPage() {
  return (
    <Suspense fallback={<Loading />}>
      <InvoiceDetail />
    </Suspense>
  );
}
