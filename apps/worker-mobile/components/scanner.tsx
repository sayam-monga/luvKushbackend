import { CameraView, useCameraPermissions } from 'expo-camera';
import { X } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createScanGuard } from '../lib/scan-guard';
import { colors, radius } from '../lib/theme';
import { Button, Input, T } from './ui';

export interface ScanOutcome { ok: boolean; title: string; message?: string }

/**
 * Full-screen continuous scanner. The same code inside the repeat window is ignored (see scan-guard),
 * and only one scan is processed at a time. `onCode` returns what to show; sound and haptics are the
 * caller's job so each screen decides what counts as success. Typing a code is always possible
 * (damaged label, camera denied, browser preview).
 */
export function ScannerModal({ open, onClose, onCode, title, children, doneLabel = 'Done', hint = 'Point the camera at a package label.', panel, outcome: outcomeProp, onOutcome }: {
  open: boolean; onClose: () => void; onCode: (code: string) => Promise<ScanOutcome | null>; title: string; children?: ReactNode; doneLabel?: string; hint?: string;
  /** A confirm panel (quantity, Confirm) that replaces the controls under the camera and pauses scanning until it is dismissed. */
  panel?: ReactNode;
  /** Controlled result banner (so a confirm panel can report its outcome after the scan call returned). Uncontrolled when omitted. */
  outcome?: ScanOutcome | null; onOutcome?: (o: ScanOutcome | null) => void;
}) {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [innerOutcome, setInnerOutcome] = useState<ScanOutcome | null>(null);
  const outcome = outcomeProp !== undefined ? outcomeProp : innerOutcome;
  const setOutcome = onOutcome ?? setInnerOutcome;
  const [manual, setManual] = useState('');
  const guard = useRef(createScanGuard()).current;
  const busy = useRef(false);
  const panelUp = useRef(false);
  panelUp.current = !!panel;

  useEffect(() => { if (!open) { guard.reset(); setOutcome(null); setManual(''); } }, [open, guard]); // eslint-disable-line react-hooks/exhaustive-deps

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
          <T v="h2" color={colors.white} style={{ flex: 1 }}>{title}</T>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close scanner" style={st.close} hitSlop={8}><X size={28} color={colors.white} /></Pressable>
        </View>
        <View style={st.viewfinder}>
          {showCamera ? (
            <>
              <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr', 'ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39'] }} onBarcodeScanned={(e) => { void handle(e.data); }} />
              <View style={st.frame} pointerEvents="none" />
            </>
          ) : (
            <View style={{ padding: 32, gap: 16, alignItems: 'center' }}>
              <T color={colors.white} align="center">
                {Platform.OS === 'web' ? 'The camera is not available in the browser preview. Type the code below.'
                  : permission && !permission.canAskAgain ? 'Camera access is off. Turn it on in system settings, or type the code below.'
                  : 'Allow the camera to scan package labels.'}
              </T>
              {Platform.OS !== 'web' && permission?.canAskAgain !== false ? <Button label="Allow camera" variant="primary" onPress={() => { void requestPermission(); }} /> : null}
            </View>
          )}
        </View>
        {panel ? (
          <View style={{ paddingHorizontal: 12, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 12), backgroundColor: colors.black }}>{panel}</View>
        ) : (
        <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 10, paddingBottom: Math.max(insets.bottom, 12), backgroundColor: colors.black }}>
          {outcome ? (
            <View accessibilityRole="alert" style={{ borderRadius: radius, padding: 14, backgroundColor: outcome.ok ? colors.accent : colors.danger, gap: 2 }}>
              <T v="h2" weight="bold" color={colors.white}>{outcome.title}</T>
              {outcome.message ? <T color={colors.white}>{outcome.message}</T> : null}
            </View>
          ) : <T color="#A1A1AA">{hint}</T>}
          {children}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Input value={manual} onChangeText={setManual} placeholder="Or type the code" autoCapitalize="characters" autoCorrect={false} returnKeyType="go"
                onSubmitEditing={() => { void handle(manual).then(() => setManual('')); }} accessibilityLabel="Type code" />
            </View>
            <Button label="Add" variant="secondary" disabled={!manual.trim()} onPress={() => { void handle(manual).then(() => setManual('')); }} />
          </View>
          <Button label={doneLabel} variant="primary" onPress={onClose} />
        </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 56 },
  close: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  viewfinder: { flex: 1, backgroundColor: '#18181B', alignItems: 'center', justifyContent: 'center' },
  frame: { width: '68%', aspectRatio: 1, borderWidth: 3, borderColor: colors.white, borderRadius: radius, opacity: 0.85 },
});
