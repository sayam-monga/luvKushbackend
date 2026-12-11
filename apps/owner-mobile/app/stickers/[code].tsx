import type { QrView } from '@wholesaleos/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ScannerModal } from '../../components/scanner';
import { Badge, Banner, Button, Card, ErrorState, Field, Input, KV, Loading, Screen, SectionTitle, Sheet, T } from '../../components/ui';
import { qrApi } from '../../lib/api/endpoints';
import { useAuth } from '../../lib/auth';
import { dateTime, num, qty } from '../../lib/format';
import { haptic } from '../../lib/haptics';
import { adjustEffect, BIND_MODE_LABEL, parseStickerCode, stickerError, STATUS_LABEL, STATUS_TONE } from '../../lib/stickers';
import { colors } from '../../lib/theme';

export default function StickerDetailScreen() {
  const params = useLocalSearchParams<{ code: string }>();
  const code = parseStickerCode(String(params.code ?? ''));
  const router = useRouter();
  const qc = useQueryClient();
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['qr', code], queryFn: () => qrApi.get(code), retry: false });
  const [dialog, setDialog] = useState<'adjust' | 'void' | null>(null);
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [replacement, setReplacement] = useState('');
  const [scanning, setScanning] = useState(false);

  const done = (v: QrView) => {
    haptic.success();
    qc.setQueryData(['qr', code], v);
    for (const k of ['stock', 'stickers', 'recon']) void qc.invalidateQueries({ queryKey: [k] });
    setDialog(null);
  };
  const adjust = useMutation({ mutationFn: () => qrApi.adjust(code, { quantity: value.trim(), reason: reason.trim() }), onSuccess: done });
  const voidIt = useMutation({
    mutationFn: () => qrApi.void(code, { reason: reason.trim(), ...(replacement.trim() ? { replaceWithCode: parseStickerCode(replacement) } : {}) }),
    onSuccess: done,
  });

  if (q.isLoading) return <Screen><Stack.Screen options={{ title: code }} /><Loading /></Screen>;
  if (q.isError) return <Screen><Stack.Screen options={{ title: code }} /><Card><ErrorState error={new Error(stickerError(q.error))} onRetry={() => q.refetch()} /></Card></Screen>;
  const s = q.data!;
  const unit = s.baseUnit ?? '';
  const bound = s.status === 'ACTIVE' || s.status === 'EMPTY';
  const nextQty = num(value);
  const valid = value.trim() !== '' && Number.isFinite(Number(value)) && nextQty >= 0 && reason.trim().length >= 2;
  const canAdjust = can('inventory.adjust') && bound;
  const canVoid = can('inventory.add') && s.status !== 'VOID';

  const openAdjust = () => { adjust.reset(); setValue(String(num(s.remainingQty))); setReason(''); setDialog('adjust'); };
  const openVoid = () => { voidIt.reset(); setReason(''); setReplacement(''); setDialog('void'); };

  return (
    <Screen onRefresh={() => q.refetch()}>
      <Stack.Screen options={{ title: s.code }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Badge tone={STATUS_TONE[s.status]}>{STATUS_LABEL[s.status]}</Badge>
        <T v="small" color={colors.muted} num>{s.code}</T>
      </View>

      <Card padded style={{ marginTop: 12 }}>
        {s.status === 'BLANK' ? (
          <>
            <T v="h2">Blank sticker</T>
            <T color={colors.text2} style={{ marginTop: 4 }}>Not on a box yet. Link it to a product to start tracking the box.</T>
          </>
        ) : (
          <>
            <T v="h2">{s.productName ?? 'Unknown product'}</T>
            <T v="small" color={colors.muted}>{s.sku}</T>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', marginTop: 14 }}>
              <T style={{ fontSize: 34, lineHeight: 40 }} weight="semibold" num color={s.status === 'VOID' ? colors.faint : s.status === 'EMPTY' ? colors.warn : colors.text}>{qty(s.remainingQty)}</T>
              <T color={colors.muted} num style={{ marginLeft: 8 }}>{`${unit} left of ${qty(s.initialQty)}`}</T>
            </View>
          </>
        )}
      </Card>

      {s.status === 'VOID' ? (
        <View style={{ marginTop: 12 }}>
          <Banner tone="red" title="Voided">{`${s.voidReason ?? ''}${s.replacedBy ? ` Replaced by ${s.replacedBy}.` : ''}`}</Banner>
          {s.replacedBy ? <Button label={`Open ${s.replacedBy}`} onPress={() => router.replace(`/stickers/${encodeURIComponent(s.replacedBy!)}`)} /> : null}
        </View>
      ) : null}
      {s.status === 'EMPTY' ? <View style={{ marginTop: 12 }}><Banner tone="amber">This box is empty. Nothing can be packed from it.</Banner></View> : null}

      {s.status !== 'BLANK' ? (
        <>
          <SectionTitle>Details</SectionTitle>
          <Card padded>
            <KV label="Bound by" value={s.boundByName ?? 'Unknown'} />
            <KV label="Bound on" value={s.boundAt ? dateTime(s.boundAt) : 'Unknown'} />
            <KV label="How" value={s.bindMode ? (BIND_MODE_LABEL[s.bindMode] ?? s.bindMode) : 'Unknown'} />
            {s.usualBoxQty ? <KV label="Usual box" value={`${qty(s.usualBoxQty)} ${unit}`} /> : null}
          </Card>
        </>
      ) : null}

      <View style={{ marginTop: 20, gap: 10 }}>
        {s.status === 'BLANK' && can('inventory.add') ? (
          <Button label="Link to a product" variant="primary" onPress={() => router.push(`/stickers/label?code=${encodeURIComponent(s.code)}`)} />
        ) : null}
        {canAdjust ? <Button label="Correct quantity" onPress={openAdjust} /> : null}
        {canVoid ? <Button label="Void sticker" variant="danger" onPress={openVoid} /> : null}
      </View>

      <Sheet open={dialog === 'adjust'} onClose={() => setDialog(null)} title="Correct quantity"
        footer={<><Button label="Cancel" flex onPress={() => setDialog(null)} /><Button label="Save correction" variant="primary" flex disabled={!valid} loading={adjust.isPending} onPress={() => adjust.mutate()} /></>}>
        <T color={colors.text2} style={{ marginBottom: 12 }}>{`Set how many ${unit} are really in this box after a count.`}</T>
        <Field label={`Quantity in box (${unit})`} required>
          <Input value={value} onChangeText={setValue} numeric keyboardType="decimal-pad" accessibilityLabel="Quantity in box" />
        </Field>
        <Field label="Reason" required><Input value={reason} onChangeText={setReason} placeholder="e.g. Recount, 5 missing" accessibilityLabel="Reason" /></Field>
        {value.trim() !== '' && Number.isFinite(Number(value)) && nextQty >= 0 ? (
          <View style={{ marginTop: 12 }}><Banner tone="gray" title="Stock effect">{adjustEffect(s.remainingQty, nextQty, unit)}</Banner></View>
        ) : null}
        {adjust.error ? <Banner tone="red">{stickerError(adjust.error)}</Banner> : null}
      </Sheet>

      <Sheet open={dialog === 'void'} onClose={() => setDialog(null)} title="Void sticker"
        footer={<><Button label="Keep it" flex onPress={() => setDialog(null)} /><Button label="Void sticker" variant="danger" flex disabled={reason.trim().length < 2} loading={voidIt.isPending} onPress={() => voidIt.mutate()} /></>}>
        <T color={colors.text2} style={{ marginBottom: 12 }}>
          {s.status === 'BLANK'
            ? 'This sticker will stop working. Use it for a torn or damaged blank.'
            : replacement.trim()
              ? `The ${qty(s.remainingQty)} ${unit} in this box move to the replacement sticker. Stock does not change.`
              : `Without a replacement, the ${qty(s.remainingQty)} ${unit} stay in stock but become unlabelled.`}
        </T>
        <Field label="Reason" required><Input value={reason} onChangeText={setReason} placeholder="e.g. Sticker torn" accessibilityLabel="Reason" /></Field>
        {s.status !== 'BLANK' ? (
          <Field label="Replacement sticker (optional)">
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Input value={replacement} onChangeText={setReplacement} placeholder="Scan or type a blank sticker" autoCapitalize="characters" autoCorrect={false} accessibilityLabel="Replacement sticker" />
              </View>
              <Button label="Scan" onPress={() => setScanning(true)} style={{ minWidth: 72 }} />
            </View>
          </Field>
        ) : null}
        {voidIt.error ? <Banner tone="red">{stickerError(voidIt.error)}</Banner> : null}
      </Sheet>

      <ScannerModal open={scanning} onClose={() => setScanning(false)} title="Scan the replacement"
        onCode={async (c) => { setReplacement(parseStickerCode(c)); return { ok: true, message: 'Replacement set' }; }} />
    </Screen>
  );
}
