import { createUnitRequest } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Banner, Button, Card, EmptyState, ErrorBanner, ErrorState, Field, Input, Loading, Row, Screen, Sheet, T } from '../components/ui';
import { productsApi } from '../lib/api/endpoints';
import { useAuth } from '../lib/auth';
import { haptic } from '../lib/haptics';
import { colors } from '../lib/theme';

// Common wholesale units offered as one-tap suggestions when adding; anything can still be typed
const SUGGESTIONS: { code: string; name: string }[] = [
  { code: 'PCS', name: 'Piece' }, { code: 'BOX', name: 'Box' }, { code: 'CTN', name: 'Carton' }, { code: 'PKT', name: 'Packet' },
  { code: 'DZN', name: 'Dozen' }, { code: 'SET', name: 'Set' }, { code: 'PAIR', name: 'Pair' }, { code: 'ROLL', name: 'Roll' },
  { code: 'BAG', name: 'Bag' }, { code: 'KG', name: 'Kilogram' }, { code: 'GM', name: 'Gram' }, { code: 'MTR', name: 'Metre' },
  { code: 'FT', name: 'Foot' }, { code: 'LTR', name: 'Litre' }, { code: 'SHEET', name: 'Sheet' },
];

function AddUnitSheet({ open, onClose, existing }: { open: boolean; onClose: () => void; existing: Set<string> }) {
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => {
      const parsed = createUnitRequest.safeParse({ code, name });
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Check the details');
      if (existing.has(parsed.data.code)) throw new Error(`${parsed.data.code} already exists`);
      return productsApi.createUnit(parsed.data);
    },
    onSuccess: () => { haptic.success(); void qc.invalidateQueries({ queryKey: ['units'] }); setCode(''); setName(''); setFieldError(null); onClose(); },
    onError: (e) => setFieldError(e instanceof Error && !('status' in e) ? e.message : null),
  });
  const suggestions = SUGGESTIONS.filter((s) => !existing.has(s.code));
  return (
    <Sheet open={open} onClose={onClose} title="Add unit"
      footer={<><Button label="Cancel" flex onPress={onClose} /><Button label="Add unit" variant="primary" flex loading={m.isPending} onPress={() => { setFieldError(null); m.mutate(); }} /></>}>
      <Field label="Short code" required hint="e.g. BOX"><Input value={code} onChangeText={(t) => setCode(t.toUpperCase())} maxLength={12} autoCapitalize="characters" accessibilityLabel="Short code" /></Field>
      <Field label="Name" required hint="e.g. Box"><Input value={name} onChangeText={setName} maxLength={50} accessibilityLabel="Name" /></Field>
      {suggestions.length > 0 && (
        <View>
          <T v="caption" color={colors.muted} style={{ marginBottom: 6 }}>Common units</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {suggestions.map((s) => (
              <Pressable key={s.code} onPress={() => { setCode(s.code); setName(s.name); }} accessibilityRole="button"
                style={{ minHeight: 36, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' }}>
                <T v="small" color={colors.text2}>{`${s.name} (${s.code})`}</T>
              </Pressable>
            ))}
          </View>
        </View>
      )}
      <View style={{ marginTop: 12 }}>{fieldError ? <Banner tone="red">{fieldError}</Banner> : <ErrorBanner error={m.error} />}</View>
    </Sheet>
  );
}

export default function UnitsScreen() {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['units'], queryFn: productsApi.units });
  const [adding, setAdding] = useState(false);
  const canAdd = can('product.create');
  return (
    <Screen onRefresh={() => q.refetch()} footer={canAdd ? <Button label="Add unit" variant="primary" onPress={() => setAdding(true)} /> : undefined}>
      <T color={colors.text2} style={{ marginBottom: 12 }}>How products are counted and sold, such as pieces, boxes or kilograms.</T>
      {q.isLoading ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <Card>
          {q.data!.length === 0 ? <EmptyState title="No units yet." action={canAdd ? <Button label="Add unit" variant="primary" onPress={() => setAdding(true)} /> : undefined} />
            : q.data!.map((u, i, a) => <Row key={u.id} title={u.name} right={<T weight="medium">{u.code}</T>} last={i === a.length - 1} />)}
        </Card>
      )}
      <T v="caption" color={colors.muted} style={{ marginTop: 10 }}>A product picks its own units and how many of the smallest unit each holds (for example, 1 Box = 50 Pieces) when you add it.</T>
      {canAdd && <AddUnitSheet open={adding} onClose={() => setAdding(false)} existing={new Set(q.data?.map((u) => u.code))} />}
    </Screen>
  );
}
