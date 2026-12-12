import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ScannerModal } from '../../components/scanner';
import { Button, Card, Field, Input, Row, Screen, SectionTitle, T } from '../../components/ui';
import { qrApi } from '../../lib/api/endpoints';
import { useAuth } from '../../lib/auth';
import { parseStickerCode } from '../../lib/stickers';
import { colors } from '../../lib/theme';

/** Entry point for box stickers: look one up, label shelf stock, receive goods, or check what is still unlabelled. */
export default function StickersScreen() {
  const router = useRouter();
  const { can } = useAuth();
  const [scanning, setScanning] = useState(false);
  const [typed, setTyped] = useState('');
  const canRead = can('inventory.read');
  const todo = useQuery({ queryKey: ['stickers', 'todo'], queryFn: () => qrApi.reconciliation({ onlyUnstickered: true }), enabled: canRead });
  const open = (raw: string) => { const c = parseStickerCode(raw); if (c) router.push(`/stickers/${encodeURIComponent(c)}`); };

  if (!canRead) return <Screen><T color={colors.text2}>Stickers need the inventory permission.</T></Screen>;
  const left = todo.data?.length;

  return (
    <Screen onRefresh={() => todo.refetch()}>
      <Button label="Scan a sticker" variant="primary" onPress={() => setScanning(true)} />
      <View style={{ marginTop: 16 }}>
        <Field label="Or type a sticker code">
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Input value={typed} onChangeText={setTyped} placeholder="WQ-000123-K7M3QX" autoCapitalize="characters" autoCorrect={false} returnKeyType="go"
                onSubmitEditing={() => open(typed)} accessibilityLabel="Sticker code" />
            </View>
            <Button label="Open" disabled={!typed.trim()} onPress={() => open(typed)} style={{ minWidth: 72 }} />
          </View>
        </Field>
      </View>

      <SectionTitle>Stock</SectionTitle>
      <Card>
        {can('inventory.add') && <Row title="Label existing stock" subtitle="Put stickers on boxes already on the shelf" chevron onPress={() => router.push('/stickers/label?mode=TAG_EXISTING')} />}
        {can('inventory.add') && <Row title="New stock arrived" subtitle="Receive goods box by box" chevron onPress={() => router.push('/stickers/label?mode=RECEIVE')} />}
        <Row title="Reconciliation" subtitle={left === undefined ? 'Stock, labelled and still to label' : left === 0 ? 'Everything is labelled' : `${left} product${left === 1 ? '' : 's'} still to label`}
          chevron last onPress={() => router.push('/stickers/reconciliation')} />
      </Card>

      <ScannerModal open={scanning} onClose={() => setScanning(false)} title="Scan a sticker"
        onCode={async (code) => { open(code); return { ok: true, message: 'Opening' }; }} />
    </Screen>
  );
}
