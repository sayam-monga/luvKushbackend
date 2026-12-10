import { zodResolver } from '@hookform/resolvers/zod';
import { createCustomerRequest, updateCustomerRequest } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';
import { z } from 'zod';
import { customersApi } from '../lib/api/endpoints';
import { ApiError } from '../lib/api/errors';
import type { Customer } from '../lib/api/types';
import { useFeatures } from '../lib/auth';
import { haptic } from '../lib/haptics';
import { Banner, Button, Card, Chips, ErrorBanner, Field, Input, SectionTitle, T } from './ui';

/** Text inputs give "" for blank; the contracts expect the key to be absent. */
function blankToUndefined(v: unknown): unknown {
  if (v === '' || (typeof v === 'number' && Number.isNaN(v))) return undefined;
  if (Array.isArray(v)) return v.map(blankToUndefined);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blankToUndefined(x)]));
  return v;
}

const formSchema = z.object({
  name: z.string().trim().min(2, 'Enter the business name (2 or more letters)'),
  code: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  gstin: z.string().optional(),
  categoryId: z.string().optional(),
  paymentTermsDays: z.string().regex(/^\d*$/, 'Whole days only').optional(),
  line1: z.string().optional(), line2: z.string().optional(), city: z.string().optional(),
  state: z.string().optional(), stateCode: z.string().optional(), pincode: z.string().optional(),
});
type FormValues = z.infer<typeof formSchema>;

function toRequest(v: FormValues, gst: boolean) {
  const hasAddress = !!(v.line1 || v.city || v.state);
  return blankToUndefined({
    name: v.name, code: v.code, phone: v.phone, email: v.email,
    gstin: gst ? v.gstin : undefined,
    categoryId: v.categoryId,
    paymentTermsDays: v.paymentTermsDays ? Number(v.paymentTermsDays) : undefined,
    // GSTIN's first two digits are the state code; default to it so intra/inter-state GST is right
    addresses: hasAddress
      ? [{ type: 'BILLING', line1: v.line1 ?? '', line2: v.line2, city: v.city ?? '', state: v.state ?? '', stateCode: v.stateCode || (gst ? v.gstin?.slice(0, 2) : undefined), pincode: v.pincode }]
      : [],
  }) as Record<string, unknown>;
}

function issuesToFields(issues: { path: (string | number)[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const path = i.path.filter((p) => typeof p === 'string') as string[];
    const key = path[0] === 'addresses' ? String(path[1] ?? 'line1') : String(path[0] ?? '');
    if (!out[key]) out[key] = i.message;
  }
  return out;
}

export function CustomerForm({ customer, onSaved }: { customer?: Customer; onSaved: (c: Customer) => void }) {
  const qc = useQueryClient();
  const isEdit = !!customer;
  const { gst } = useFeatures();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [stale, setStale] = useState(false);
  const cats = useQuery({ queryKey: ['customer-categories'], queryFn: customersApi.categories });

  const { control, handleSubmit, formState: { errors, isDirty } } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: customer
      ? { name: customer.name, phone: customer.phone ?? '', email: customer.email ?? '', gstin: customer.gstin ?? '', categoryId: customer.category?.id ?? '', paymentTermsDays: customer.paymentTermsDays != null ? String(customer.paymentTermsDays) : '' }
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
    onMutate: () => { setFieldErrors({}); setStale(false); },
    onSuccess: (c) => {
      haptic.success();
      void qc.invalidateQueries({ queryKey: ['customers'] });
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

  const err = (k: string) => fieldErrors[k] ?? (errors as Record<string, { message?: string }>)[k]?.message;
  const text = (name: keyof FormValues, label: string, extra: Record<string, unknown> = {}, hint?: string) => (
    <Field label={label} error={err(name)} hint={hint} required={name === 'name'}>
      <Controller control={control} name={name} render={({ field }) => (
        <Input value={(field.value as string) ?? ''} onChangeText={field.onChange} onBlur={field.onBlur} invalid={!!err(name)} accessibilityLabel={label} {...extra} />
      )} />
    </Field>
  );
  const billing = customer?.addresses.find((a) => a.type === 'BILLING') ?? customer?.addresses[0];

  return (
    <View>
      {stale ? (
        <Banner tone="amber" title="Someone else changed this customer">Your edits were not saved. Go back and open the customer again to load the latest version.</Banner>
      ) : save.isError && !(save.error instanceof z.ZodError) && !Object.keys(fieldErrors).length ? <ErrorBanner error={save.error} /> : null}

      {text('name', 'Business name', { autoCapitalize: 'words' })}
      {!isEdit && text('code', 'Customer code', { autoCapitalize: 'characters' }, 'Leave blank to auto-number')}
      {text('phone', 'Phone', { keyboardType: 'phone-pad' })}
      {gst && text('gstin', 'GSTIN', { autoCapitalize: 'characters', maxLength: 15 }, '15 characters')}
      {text('email', 'Email', { keyboardType: 'email-address', autoCapitalize: 'none', autoCorrect: false })}
      {cats.data && cats.data.length > 0 && (
        <Field label="Category">
          <Controller control={control} name="categoryId" render={({ field }) => (
            <Chips value={field.value ?? ''} onChange={field.onChange} options={[{ value: '', label: 'None' }, ...cats.data!.map((c) => ({ value: c.id, label: c.name }))]} />
          )} />
        </Field>
      )}
      {text('paymentTermsDays', 'Payment terms (days)', { keyboardType: 'number-pad', numeric: true })}

      {!isEdit ? (
        <>
          <SectionTitle>Billing address (optional)</SectionTitle>
          {text('line1', 'Address line 1')}
          {text('line2', 'Address line 2')}
          {text('city', 'City')}
          {text('state', 'State')}
          {gst && text('stateCode', 'State code', { keyboardType: 'number-pad', maxLength: 2 }, '2 digits, e.g. 07 for Delhi')}
          {text('pincode', 'PIN code', { keyboardType: 'number-pad', maxLength: 6 })}
        </>
      ) : billing ? (
        <Card padded style={{ marginBottom: 14 }}>
          <T v="caption" color="#71717A">Billing address</T>
          <T>{[billing.line1, billing.line2, billing.city, billing.state, billing.pincode].filter(Boolean).join(', ')}</T>
        </Card>
      ) : null}

      <Button
        label={isEdit ? 'Save changes' : 'Create customer'}
        variant="primary"
        loading={save.isPending}
        disabled={isEdit && !isDirty}
        onPress={handleSubmit((v) => save.mutate(v))}
      />
    </View>
  );
}
