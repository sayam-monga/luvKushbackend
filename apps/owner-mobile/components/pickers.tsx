import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { customersApi, productsApi } from '../lib/api/endpoints';
import type { Customer, Product } from '../lib/api/types';
import { useDebounce } from '../lib/hooks/use-debounce';
import { colors } from '../lib/theme';
import { EmptyState, ErrorState, Loading, Row, SearchInput, Sheet, T } from './ui';

// 20 results is plenty for a type-ahead; people refine the search rather than scroll
const PICKER_PAGE_SIZE = 20;

export function CustomerPickerSheet({ open, onClose, onSelect }: { open: boolean; onClose: () => void; onSelect: (c: Customer) => void }) {
  const [search, setSearch] = useState('');
  const s = useDebounce(search.trim());
  const q = useQuery({
    queryKey: ['customers', 'picker', s],
    queryFn: () => customersApi.list({ search: s || undefined, pageSize: PICKER_PAGE_SIZE }),
    enabled: open,
  });
  return (
    <Sheet open={open} onClose={onClose} title="Choose customer">
      <SearchInput value={search} onChangeText={setSearch} placeholder="Search name, code or phone" />
      <View style={{ marginTop: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 8, overflow: 'hidden' }}>
        {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.items.length ? (
          <EmptyState title="No customers match." />
        ) : q.data.items.map((c, i, arr) => (
          <Row key={c.id} title={c.name} subtitle={[c.code, c.phone].filter(Boolean).join(' · ')} last={i === arr.length - 1}
            onPress={() => { onSelect(c); setSearch(''); onClose(); }} />
        ))}
      </View>
    </Sheet>
  );
}

export function ProductPickerSheet({ open, onClose, onSelect, gst }: { open: boolean; onClose: () => void; onSelect: (p: Product) => void; gst: boolean }) {
  const [search, setSearch] = useState('');
  const s = useDebounce(search.trim());
  const q = useQuery({
    queryKey: ['products', 'picker', s],
    queryFn: () => productsApi.list({ search: s || undefined, pageSize: PICKER_PAGE_SIZE }),
    enabled: open,
  });
  return (
    <Sheet open={open} onClose={onClose} title="Add item">
      <SearchInput value={search} onChangeText={setSearch} placeholder="Search product name or SKU" />
      <View style={{ marginTop: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 8, overflow: 'hidden' }}>
        {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.items.length ? (
          <EmptyState title="No products match." />
        ) : q.data.items.map((p, i, arr) => {
          const base = p.units.find((u) => u.isBase) ?? p.units[0];
          return (
            <Row key={p.id} title={p.name} subtitle={`${p.sku}${gst && p.hsnCode ? ` · HSN ${p.hsnCode}` : ''}`} last={i === arr.length - 1}
              right={base ? <T v="small" num color={colors.text2}>{`${base.sellingPrice ? Number(base.sellingPrice) : 0} / ${base.unitCode}`}</T> : null}
              onPress={() => { onSelect(p); setSearch(''); onClose(); }} />
          );
        })}
      </View>
    </Sheet>
  );
}

