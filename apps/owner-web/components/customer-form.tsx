'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { createCustomerRequest, updateCustomerRequest } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ApiError } from '@/lib/api/client';
import { customersApi } from '@/lib/api/endpoints';
import { useFeatures } from '@/lib/auth';
import type { Customer } from '@/lib/api/types';
import { Alert, Button, ErrorAlert, Field, Input, Select } from './ui';

/** HTML inputs give "" for blank; the contracts expect the key to be absent. */
function blankToUndefined(v: unknown): unknown {
  if (v === '' || (typeof v === 'number' && Number.isNaN(v))) return undefined;
  if (Array.isArray(v)) return v.map(blankToUndefined);
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blankToUndefined(x)]));
  }
  return v;
}

const formSchema = z.object({
  name: z.string(),
  code: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  gstin: z.string().optional(),
  categoryId: z.string().optional(),
  paymentTermsDays: z.string().optional(),
  line1: z.string().optional(),
  line2: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  stateCode: z.string().optional(),
  pincode: z.string().optional(),
});
type FormValues = z.infer<typeof formSchema>;

function toRequest(v: FormValues, gst: boolean) {
  const hasAddress = !!(v.line1 || v.city || v.state);
  return blankToUndefined({
    name: v.name,
    code: v.code,
    phone: v.phone,
    email: v.email,
    gstin: gst ? v.gstin : undefined,
    categoryId: v.categoryId,
    paymentTermsDays: v.paymentTermsDays ? Number(v.paymentTermsDays) : undefined,
    // GSTIN's first two digits are the state code; default to it so intra/inter-state GST is right
    addresses: hasAddress
      ? [{ type: 'BILLING', line1: v.line1 ?? '', line2: v.line2, city: v.city ?? '', state: v.state ?? '', stateCode: v.stateCode || (gst ? v.gstin?.slice(0, 2) : undefined), pincode: v.pincode }]
      : [],
  }) as Record<string, unknown>;
}

function issuesToFields(issues: z.ZodIssue[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const path = i.path.filter((p) => typeof p === 'string');
    const key = path[0] === 'addresses' ? String(path[1] ?? 'line1') : String(path[0] ?? '');
    if (!out[key]) out[key] = i.message;
  }
  return out;
}

export function CustomerForm({
  customer, onSaved, onCancel,
}: { customer?: Customer; onSaved: (c: Customer) => void; onCancel?: () => void }) {
  const qc = useQueryClient();
  const isEdit = !!customer;
  const { gst } = useFeatures();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [stale, setStale] = useState(false);
  const cats = useQuery({ queryKey: ['customer-categories'], queryFn: customersApi.categories });
  const billing = customer?.addresses.find((a) => a.type === 'BILLING') ?? customer?.addresses[0];

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: customer
      ? {
          name: customer.name, phone: customer.phone ?? '', email: customer.email ?? '', gstin: customer.gstin ?? '',
          categoryId: customer.category?.id ?? '',
          paymentTermsDays: customer.paymentTermsDays != null ? String(customer.paymentTermsDays) : '',
        }
      : { name: '', paymentTermsDays: '' },
  });

  const save = useMutation({
    mutationFn: async (v: FormValues) => {
      const raw = toRequest(v, gst);
      if (isEdit) {
        const { addresses: _a, code: _c, ...rest } = raw;
        // updateCustomerRequest has no nullable fields, so a cleared input is omitted and the stored value stays (contract gap)
        const parsed = updateCustomerRequest.safeParse({ ...rest, version: customer!.version });
        if (!parsed.success) throw parsed.error;
        return customersApi.update(customer!.id, parsed.data);
      }
      const parsed = createCustomerRequest.safeParse(raw);
      if (!parsed.success) throw parsed.error;
      return customersApi.create(parsed.data);
    },
    onMutate: () => {
      setFieldErrors({});
      setStale(false);
    },
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: ['customers'] });
      qc.setQueryData(['customer', c.id], c);
      onSaved(c);
    },
    onError: (e) => {
      if (e instanceof z.ZodError) setFieldErrors(issuesToFields(e.issues));
      if (e instanceof ApiError && e.issues.length) {
        setFieldErrors(Object.fromEntries(e.issues.map((i) => [i.path.split('.').filter((p) => !/^\d+$/.test(p)).pop() ?? i.path, i.message])));
      }
      if (e instanceof ApiError && e.code === 'STALE_VERSION') setStale(true);
    },
  });

  const err = (k: string) => fieldErrors[k];
  const r = form.register;

  return (
    <form onSubmit={form.handleSubmit((v) => save.mutate(v))} className="space-y-4" noValidate>
      {stale ? (
        <Alert tone="warning" title="Someone else changed this customer">
          Your edits were not saved.{' '}
          <button type="button" className="underline" onClick={() => qc.invalidateQueries({ queryKey: ['customer', customer!.id] })}>
            Reload the latest version
          </button>
        </Alert>
      ) : save.isError && !(save.error instanceof z.ZodError) && !Object.keys(fieldErrors).length ? (
        <ErrorAlert error={save.error} />
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Business name" required error={err('name')} className="sm:col-span-2" htmlFor="c-name">
          <Input id="c-name" autoFocus {...r('name')} aria-invalid={!!err('name')} />
        </Field>
        {!isEdit && (
          <Field label="Customer code" hint="Leave blank to auto-number" error={err('code')} htmlFor="c-code">
            <Input id="c-code" {...r('code')} className="uppercase" />
          </Field>
        )}
        <Field label="Phone" error={err('phone')} htmlFor="c-phone">
          <Input id="c-phone" type="tel" inputMode="tel" {...r('phone')} />
        </Field>
        {gst && (
          <Field label="GSTIN" error={err('gstin')} hint="15 characters" htmlFor="c-gstin">
            <Input id="c-gstin" {...r('gstin')} className="uppercase" maxLength={15} />
          </Field>
        )}
        <Field label="Email" error={err('email')} htmlFor="c-email">
          <Input id="c-email" type="email" {...r('email')} />
        </Field>
        <Field label="Category" error={err('categoryId')} htmlFor="c-cat">
          <Select id="c-cat" {...r('categoryId')}>
            <option value="">None</option>
            {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Payment terms (days)" error={err('paymentTermsDays')} htmlFor="c-terms">
          <Input id="c-terms" inputMode="numeric" {...r('paymentTermsDays')} className="text-right tabular-nums" />
        </Field>
      </div>

      {!isEdit ? (
        <fieldset className="space-y-3 rounded-md border border-zinc-200 p-3">
          <legend className="px-1 text-xs font-medium text-zinc-600">Billing address (optional)</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Address line 1" htmlFor="c-line1" error={err('line1')} className="sm:col-span-2"><Input id="c-line1" {...r('line1')} /></Field>
            <Field label="Address line 2" htmlFor="c-line2" className="sm:col-span-2"><Input id="c-line2" {...r('line2')} /></Field>
            <Field label="City" htmlFor="c-city" error={err('city')}><Input id="c-city" {...r('city')} /></Field>
            <Field label="State" htmlFor="c-state" error={err('state')}><Input id="c-state" {...r('state')} /></Field>
            <Field label="State code" htmlFor="c-statecode" error={err('stateCode')} hint="2 digits, e.g. 07 for Delhi"><Input id="c-statecode" {...r('stateCode')} maxLength={2} inputMode="numeric" /></Field>
            <Field label="PIN code" htmlFor="c-pin" error={err('pincode')}><Input id="c-pin" {...r('pincode')} maxLength={6} inputMode="numeric" /></Field>
          </div>
        </fieldset>
      ) : (
        billing && (
          <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3 text-sm">
            <div className="text-xs font-medium text-zinc-500">Billing address</div>
            <div>{[billing.line1, billing.line2, billing.city, billing.state, billing.pincode].filter(Boolean).join(', ')}</div>
          </div>
        )
      )}

      <div className="flex justify-end gap-2">
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        <Button type="submit" variant="primary" loading={save.isPending} disabled={isEdit && !form.formState.isDirty}>
          {isEdit ? 'Save changes' : 'Create customer'}
        </Button>
      </div>
    </form>
  );
}
