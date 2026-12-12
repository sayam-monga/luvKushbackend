import { CameraView, useCameraPermissions } from 'expo-camera';
import { CircleCheckBig, CircleX, Keyboard, X } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createScanGuard } from '../lib/scan-guard';
import { useT } from '../lib/settings';
import { colors, radius } from '../lib/theme';
import { Button, Input, T } from './ui';

export interface ScanOutcome { ok: boolean; title: string; message?: string }

/** How long a result fills the camera view before the camera shows again. Errors stay until tapped or a new scan. */
const OK_SHOW_MS = 1600;

/**
 * Full-screen continuous scanner. The same code inside the repeat window is ignored (see scan-guard),
 * and only one scan is processed at a time. `onCode` returns what to show; sound and haptics are the
 * caller's job so each screen decides what counts as success.
 *
 * A result covers the camera view in one colour: green with a big tick, or red with a big cross, so a
 * worker knows what happened without reading. Typing a code is behind a keyboard button (damaged
 * label, camera denied, browser preview).
 */
export function ScannerModal({ open, onClose, onCode, title, children, doneLabel, hint, panel, outcome: outcomeProp, onOutcome }: {
  open: boolean; onClose: () => void; onCode: (code: string) => Promise<ScanOutcome | null>; title: string; children?: ReactNode; doneLabel?: string; hint?: string;
  /** A confirm panel (quantity, Confirm) that replaces the controls under the camera and pauses scanning until it is dismissed. */
  panel?: ReactNode;
  /** Controlled result (so a confirm panel can report its outcome after the scan call returned). Uncontrolled when omitted. */
  outcome?: ScanOutcome | null; onOutcome?: (o: ScanOutcome | null) => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [innerOutcome, setInnerOutcome] = useState<ScanOutcome | null>(null);
  const outcome = outcomeProp !== undefined ? outcomeProp : innerOutcome;
  const setOutcome = onOutcome ?? setInnerOutcome;
  const [manual, setManual] = useState('');
  const [typing, setTyping] = useState(false);
  const guard = useRef(createScanGuard()).current;
  const busy = useRef(false);
  const panelUp = useRef(false);
  panelUp.current = !!panel;

  useEffect(() => { if (!open) { guard.reset(); setOutcome(null); setManual(''); setTyping(false); } }, [open, guard]); // eslint-disable-line react-hooks/exhaustive-deps
  // A green result clears itself so the next box can be scanned straight away
  useEffect(() => {
    if (!outcome?.ok) return;
    const id = setTimeout(() => setOutcome(null), OK_SHOW_MS);
    return () => clearTimeout(id);
  }, [outcome]); // eslint-disable-line react-hooks/exhaustive-deps

  const handle = async (raw: string) => {
    const code = raw.trim();
    if (!code || busy.current || panelUp.current || !guard.accept(code)) return;
    busy.current = true;
    try { setOutcome(await onCode(code)); } finally { busy.current = false; }
  };

  const showCamera = permission?.granted && Platform.OS !== 'web';
  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: colors.black, paddingTop: insets.top }}>
        <View style={st.top}>
          <T v="h2" weight="bold" color={colors.white} style={{ flex: 1 }} numberOfLines={2}>{title}</T>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('scan.close')} style={st.close} hitSlop={8}><X size={34} color={colors.white} /></Pressable>
        </View>
        <View style={st.viewfinder}>
          {showCamera ? (
            <>
              <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr', 'ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39'] }} onBarcodeScanned={(e) => { void handle(e.data); }} />
              <View style={st.frame} pointerEvents="none" />
            </>
          ) : (
            <View style={{ padding: 32, gap: 16, alignItems: 'center' }}>
              <T v="h2" weight="regular" color={colors.white} align="center">
                {Platform.OS === 'web' ? t('scan.web') : permission && !permission.canAskAgain ? t('scan.noCamera') : t('scan.allowCamera')}
              </T>
              {Platform.OS !== 'web' && permission?.canAskAgain !== false ? <Button label={t('scan.allowCamera')} variant="primary" size="xl" onPress={() => { void requestPermission(); }} /> : null}
            </View>
          )}
          {outcome ? (
            <Pressable accessibilityRole="alert" accessibilityLabel={outcome.title} onPress={() => setOutcome(null)}
              style={[StyleSheet.absoluteFill, { backgroundColor: outcome.ok ? colors.ok : colors.danger, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 }]}>
              {outcome.ok ? <CircleCheckBig size={140} color={colors.white} strokeWidth={2.2} /> : <CircleX size={140} color={colors.white} strokeWidth={2.2} />}
              <T v="title" weight="bold" color={colors.white} align="center" style={{ fontSize: 34, lineHeight: 40 }}>{outcome.title}</T>
              {outcome.message ? <T v="h2" weight="regular" color={colors.white} align="center">{outcome.message}</T> : null}
              {!outcome.ok ? <View style={{ marginTop: 8, borderWidth: 2, borderColor: colors.white, borderRadius: radius, paddingHorizontal: 24, paddingVertical: 12 }}><T v="h2" weight="bold" color={colors.white}>{t('scan.tryAgain')}</T></View> : null}
            </Pressable>
          ) : null}
        </View>
        {panel ? (
          <View style={{ paddingHorizontal: 12, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 12), backgroundColor: colors.black }}>{panel}</View>
        ) : (
          <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 10, paddingBottom: Math.max(insets.bottom, 12), backgroundColor: colors.black }}>
            {!outcome && hint ? <T color="#D4D4D8">{hint}</T> : null}
            {children}
            {typing || Platform.OS === 'web' || (permission && !permission.granted && !permission.canAskAgain) ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Input value={manual} onChangeText={setManual} placeholder={t('scan.typeCode')} autoCapitalize="characters" autoCorrect={false} returnKeyType="go" autoFocus={typing}
                    onSubmitEditing={() => { void handle(manual).then(() => setManual('')); }} accessibilityLabel={t('scan.typeCode')} />
                </View>
                <Button label={t('scan.add')} variant="secondary" disabled={!manual.trim()} onPress={() => { void handle(manual).then(() => setManual('')); }} />
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {!typing && Platform.OS !== 'web' ? (
                <Pressable accessibilityRole="button" accessibilityLabel={t('scan.typeCode')} onPress={() => setTyping(true)}
                  style={({ pressed }) => ({ width: 80, minHeight: 80, borderRadius: radius, borderWidth: 2, borderColor: '#71717A', alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? '#27272A' : 'transparent' })}>
                  <Keyboard size={30} color={colors.white} />
                </Pressable>
              ) : null}
              <Button label={doneLabel ?? t('scan.done')} variant="inverse" size="xl" onPress={onClose} style={{ flex: 1 }} />
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 64, gap: 8 },
  close: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' },
  viewfinder: { flex: 1, backgroundColor: '#18181B', alignItems: 'center', justifyContent: 'center' },
  frame: { width: '70%', aspectRatio: 1, borderWidth: 4, borderColor: colors.white, borderRadius: 20, opacity: 0.9 },
});
