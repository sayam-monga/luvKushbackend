import { useQueryClient } from '@tanstack/react-query';
import { useReducer, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { PanelCard } from './qty-adjust';
import { ScannerModal, type ScanOutcome } from './scanner';
import { Banner, Button, T } from './ui';
import { errorMessage } from '../lib/api/client';
import { qrApi } from '../lib/api/endpoints';
import { qty } from '../lib/packing';
import { checkNewSticker, checkOldSticker, initialReplace, REPLACE_REASONS, replaceReducer, replaceTitle } from '../lib/replace';
import { feedback } from '../lib/sound';
import { colors, radius } from '../lib/theme';

/** "Sticker damaged?": move the box's quantity from a damaged sticker to a fresh blank one. Stock does not change. */
export function ReplaceStickerFlow({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [s, dispatch] = useReducer(replaceReducer, initialReplace);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sRef = useRef(s); sRef.current = s;
  const qc = useQueryClient();

  const close = () => { dispatch({ type: 'reset' }); setOutcome(null); setError(null); onClose(); };

  const fail = (title: string, message: string): ScanOutcome => { feedback.error(); return { ok: false, title, message }; };

  const onCode = async (code: string): Promise<ScanOutcome | null> => {
    setError(null);
    const step = sRef.current.step;
    try {
      const v = await qrApi.get(code);
      if (step === 'old') {
        const p = checkOldSticker(v);
        if (p) return fail(p.title, p.message);
        feedback.success(); dispatch({ type: 'old_ok', view: v });
        return { ok: true, title: `${v.code}: ${v.productName ?? ''}`, message: `${qty(v.remainingQty)} ${v.baseUnit ?? ''} in this box. Now scan a fresh blank sticker.` };
      }
      if (step === 'new') {
        const p = checkNewSticker(v, sRef.current.old!.code);
        if (p) return fail(p.title, p.message);
        feedback.success(); dispatch({ type: 'new_ok', code: v.code });
        return null;
      }
      return null;
    } catch (e) { return fail('Scan failed', errorMessage(e)); }
  };

  const confirm = async () => {
    const cur = sRef.current;
    if (!cur.old || !cur.newCode) return;
    setBusy(true); setError(null);
    try {
      await qrApi.void(cur.old.code, cur.reason, cur.newCode);
      feedback.success(); dispatch({ type: 'done' });
      void qc.invalidateQueries({ queryKey: ['orders'] }); // open picks follow the new sticker
    } catch (e) { feedback.error(); setError(errorMessage(e)); } finally { setBusy(false); }
  };

  const old = s.old;
  const unit = old?.baseUnit ?? '';
  const summary = old ? (
    <View style={{ gap: 2 }}>
      <T weight="bold">{old.productName}</T>
      <T color={colors.text2}>{qty(old.remainingQty)} {unit} left in the box</T>
    </View>
  ) : null;

  const panel = s.step === 'confirm' && old ? (
    <PanelCard>
      <T v="h2">Replace {old.code}?</T>
      {summary}
      <View style={{ gap: 4 }}>
        <T v="small" color={colors.muted}>Old sticker (will be voided)</T><T weight="bold">{old.code}</T>
        <T v="small" color={colors.muted}>New sticker (takes over the box)</T><T weight="bold" color={colors.accent}>{s.newCode}</T>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {REPLACE_REASONS.map((r) => (
          <Pressable key={r} accessibilityRole="button" accessibilityState={{ selected: s.reason === r }} onPress={() => dispatch({ type: 'set_reason', reason: r })}
            style={{ minHeight: 48, paddingHorizontal: 14, borderRadius: radius, borderWidth: 2, borderColor: s.reason === r ? colors.accent : colors.borderStrong, backgroundColor: s.reason === r ? colors.accentSoft : colors.surface, justifyContent: 'center' }}>
            <T weight="semibold" color={s.reason === r ? colors.accent : colors.text}>{r}</T>
          </Pressable>
        ))}
      </View>
      {error ? <Banner tone="error" title={error} /> : null}
      <Button label="Replace sticker" variant="primary" size="xl" loading={busy} onPress={() => { void confirm(); }} />
      <Button label="Back" onPress={() => { setError(null); dispatch({ type: 'back' }); }} />
    </PanelCard>
  ) : s.step === 'done' && old ? (
    <PanelCard>
      <T v="h2">Sticker replaced</T>
      {summary}
      <T color={colors.text2}>{s.newCode} is now on this box. {old.code} is voided. Stock did not change.</T>
      <Button label="Done" variant="primary" size="xl" onPress={close} />
      <Button label="Replace another" onPress={() => { dispatch({ type: 'reset' }); setOutcome(null); }} />
    </PanelCard>
  ) : null;

  return (
    <ScannerModal open={open} onClose={close} onCode={onCode} title={replaceTitle(s.step)} doneLabel="Cancel"
      hint={s.step === 'old' ? 'Scan the damaged sticker, or type its code.' : 'Scan a blank sticker from the sheet.'}
      panel={panel} outcome={outcome} onOutcome={setOutcome} />
  );
}
