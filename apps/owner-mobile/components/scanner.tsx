import { CameraView, useCameraPermissions } from 'expo-camera';
import { X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, TOUCH } from '../lib/theme';
import { Button, Input, T } from './ui';

/** Ignore the same code for this long so one barcode held in frame does not add 30 lines. */
const REPEAT_GUARD_MS = 1500;

export interface ScannerResult { ok: boolean; message: string }

/**
 * Full-screen barcode / QR scanner. `onCode` returns a short message that is shown under the
 * viewfinder. With `continuous` the scanner stays open (adding items to a bill); otherwise it
 * closes after the first successful read (jump to product).
 * Typing a code is always available: it is the fallback when permission is denied, on web,
 * and for damaged labels.
 */
export function ScannerModal({
  open, onClose, onCode, continuous = false, title = 'Scan barcode',
}: {
  open: boolean; onClose: () => void; onCode: (code: string) => Promise<ScannerResult>; continuous?: boolean; title?: string;
}) {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [result, setResult] = useState<ScannerResult | null>(null);
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);
  const last = useRef<{ code: string; at: number } | null>(null);

  // A reopened scanner must not show the previous scan's outcome
  useEffect(() => { if (open) { setResult(null); setManual(''); last.current = null; } }, [open]);

  const handle = async (raw: string) => {
    const code = raw.trim();
    if (!code || busy) return;
    const now = Date.now();
    if (last.current && last.current.code === code && now - last.current.at < REPEAT_GUARD_MS) return;
    last.current = { code, at: now };
    setBusy(true);
    try {
      const r = await onCode(code);
      setResult(r);
      if (r.ok && !continuous) onClose();
    } finally {
      setBusy(false);
    }
  };

  const close = () => { setResult(null); setManual(''); last.current = null; onClose(); };
  const granted = permission?.granted;
  const showCamera = granted && Platform.OS !== 'web';

  return (
    <Modal visible={open} animationType="slide" onRequestClose={close} statusBarTranslucent>
      <View style={[st.root, { paddingTop: insets.top }]}>
        <View style={st.top}>
          <T v="h2" color={colors.white} style={{ flex: 1 }}>{title}</T>
          <Pressable onPress={close} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close scanner" style={st.close}>
            <X size={24} color={colors.white} />
          </Pressable>
        </View>

        <View style={st.viewfinder}>
          {showCamera ? (
            <>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr', 'ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'itf14'] }}
                onBarcodeScanned={(e) => { void handle(e.data); }}
              />
              <View style={st.frame} pointerEvents="none" />
            </>
          ) : (
            <View style={st.noCamera}>
              <T color={colors.white} align="center">
                {Platform.OS === 'web'
                  ? 'The camera is not available in the browser preview. Type the code below.'
                  : permission && !permission.canAskAgain
                    ? 'Camera access is off. Turn it on in Settings, or type the code below.'
                    : 'Allow camera access to scan barcodes and QR codes.'}
              </T>
              {Platform.OS !== 'web' && permission?.canAskAgain !== false ? <Button label="Allow camera" variant="primary" onPress={() => { void requestPermission(); }} /> : null}
            </View>
          )}
        </View>

        <View style={[st.bottom, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          {result ? <T v="small" weight="medium" color={result.ok ? '#6EE7B7' : '#FCA5A5'}>{result.message}</T> : <T v="small" color={colors.faint}>Point the camera at a barcode or QR code.</T>}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <View style={{ flex: 1 }}>
              <Input
                value={manual}
                onChangeText={setManual}
                placeholder="Or type the code"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="go"
                onSubmitEditing={() => { void handle(manual).then(() => setManual('')); }}
                accessibilityLabel="Type barcode"
              />
            </View>
            <Button label="Add" variant="primary" disabled={!manual.trim()} loading={busy} onPress={() => { void handle(manual).then(() => setManual('')); }} style={{ minWidth: 72 }} />
          </View>
          {continuous ? <Button label="Done" onPress={close} style={{ marginTop: 10 }} /> : null}
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#09090B' },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8, minHeight: TOUCH },
  close: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
  viewfinder: { flex: 1, backgroundColor: '#18181B', alignItems: 'center', justifyContent: 'center' },
  frame: { width: '70%', aspectRatio: 1.4, borderWidth: 2, borderColor: colors.white, borderRadius: 8, opacity: 0.8 },
  noCamera: { padding: 32, gap: 16, alignItems: 'center' },
  bottom: { paddingHorizontal: 16, paddingTop: 14, backgroundColor: '#09090B' },
});
