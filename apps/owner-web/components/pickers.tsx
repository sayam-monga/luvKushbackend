'use client';

import { Combobox } from './combobox';
import { customersApi, productsApi } from '@/lib/api/endpoints';
import type { Customer, Product } from '@/lib/api/types';
import { ApiError } from '@/lib/api/client';
import { money } from '@/lib/format';
import { useFeatures } from '@/lib/auth';

// 20 results is plenty for a type-ahead; users refine the search rather than scroll
const PICKER_PAGE_SIZE = 20;

export function CustomerPicker({
  value, onSelect, autoFocus, invalid, id, inputRef,
}: {
  value: Customer | null; onSelect: (c: Customer) => void; autoFocus?: boolean; invalid?: boolean; id?: string;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const { gst } = useFeatures();
  return (
    <Combobox<Customer>
      id={id}
      inputRef={inputRef}
      queryKey="customers"
      fetcher={(search) => customersApi.list({ search: search || undefined, pageSize: PICKER_PAGE_SIZE }).then((r) => r.items)}
      getKey={(c) => c.id}
      selectedLabel={value ? `${value.name} (${value.code})` : ''}
      onSelect={onSelect}
      autoFocus={autoFocus}
      invalid={invalid}
      placeholder="Search customer by name, code or phone"
      emptyText="No customers found"
      render={(c) => (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate font-medium">{c.name}</div>
            <div className="truncate text-xs text-zinc-500">
              {c.code}
              {c.phone ? ` · ${c.phone}` : ''}
              {gst && c.gstin ? ` · ${c.gstin}` : ''}
            </div>
          </div>
        </div>
      )}
    />
  );
}

export function ProductPicker({
  value, onSelect, invalid, inputRef, autoFocus,
}: {
  value: Product | null; onSelect: (p: Product) => void; invalid?: boolean; inputRef?: React.Ref<HTMLInputElement>; autoFocus?: boolean;
}) {
  return (
    <Combobox<Product>
      inputRef={inputRef}
      queryKey="products"
      fetcher={(search) => productsApi.list({ search: search || undefined, pageSize: PICKER_PAGE_SIZE }).then((r) => r.items)}
      getKey={(p) => p.id}
      selectedLabel={value ? `${value.name}` : ''}
      onSelect={onSelect}
      autoFocus={autoFocus}
      invalid={invalid}
      placeholder="Name, SKU or scan barcode"
      emptyText="No products found. Press Enter to look up a barcode."
      onEnterUnmatched={async (code) => {
        try {
          const p = await productsApi.byCode(code);
          onSelect(p);
          return true;
        } catch (e) {
          if (e instanceof ApiError && e.status === 404) return false;
          throw e;
        }
      }}
      render={(p) => {
        const base = p.units.find((u) => u.isBase);
        return (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate font-medium">{p.name}</div>
              <div className="truncate text-xs text-zinc-500">
                {p.sku}
                {p.brand ? ` · ${p.brand.name}` : ''}
              </div>
            </div>
            {base && <div className="whitespace-nowrap text-xs tabular-nums text-zinc-500">{money(base.sellingPrice)}/{base.unitCode}</div>}
          </div>
        );
      }}
    />
  );
}
