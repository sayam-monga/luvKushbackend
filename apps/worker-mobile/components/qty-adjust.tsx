import { Minus, Plus } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { colors, fonts, hairline, radius } from '../lib/theme';
import { T } from './ui';

/**
 * Big - / value / + control with typed entry. `onChange` always receives an in-range number: the parent owns
 * the bounds (clamp function), this only shows the text the worker is typing. The buttons are large enough
 * to hit with a thumb in gloves; most changes never need the keyboard.
 */
export function QtyAdjust({ value, onChange, parse, unit, canDec, canInc, label, step = 1, decimal = false, onValidityChange = () => {} }: {
  value: number; onChange: (n: number) => void; parse: (text: string) => number | null; unit?: string; canDec: boolean; canInc: boolean; label: string; step?: number; decimal?: boolean; onValidityChange?: (valid: boolean) => void;
}) {
  const [text, setText] = useState(String(value));
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setText(String(value)); }, [value]);
  const stepValue = (n: number) => { editing.current = false; setText(String(n)); onValidityChange(true); onChange(n); };
  const btn = (enabled: boolean, pressed: boolean) => ({
    width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center',
    backgroundColor: !enabled ? colors.subtle : pressed ? colors.borderStrong : colors.border,
  } as const);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`- ${label}`} disabled={!canDec} onPress={() => stepValue(value - step)} style={({ pressed }) => btn(canDec, pressed)}>
        <Minus size={40} color={canDec ? colors.text : colors.faint} strokeWidth={3} />
      </Pressable>
      <View style={{ flex: 1, alignItems: 'center' }}>
        <TextInput
          accessibilityLabel={label} value={text} keyboardType={decimal ? 'decimal-pad' : 'number-pad'} selectTextOnFocus
          onFocus={() => { editing.current = true; }}
          onChangeText={(v) => { setText(v); const n = parse(v); onValidityChange(n !== null); if (n !== null) onChange(n); }}
          onBlur={() => {
            editing.current = false;
            const n = parse(text);
            onValidityChange(n !== null);
            if (n !== null) { onChange(n); setText(String(n)); }
          }}
          style={{ width: '100%', minHeight: 80, textAlign: 'center', fontSize: 56, fontFamily: fonts.bold, color: colors.text, borderBottomWidth: 3, borderBottomColor: colors.accent, borderRadius: 0, paddingVertical: 0 }}
        />
        {unit ? <T weight="bold" color={colors.text2}>{unit}</T> : null}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`+ ${label}`} disabled={!canInc} onPress={() => stepValue(value + step)} style={({ pressed }) => btn(canInc, pressed)}>
        <Plus size={40} color={canInc ? colors.text : colors.faint} strokeWidth={3} />
      </Pressable>
    </View>
  );
}

/** White card used as the confirm panel under the camera. */
export function PanelCard({ children }: { children: React.ReactNode }) {
  return <View style={{ backgroundColor: colors.surface, borderRadius: 20, padding: 16, gap: 12, borderWidth: hairline, borderColor: colors.border }}>{children}</View>;
}

/** Two big numbers side by side ("In box 50" | "Still need 24"), readable at arm's length. */
export function NumberPair({ left, right }: { left: { label: string; value: string; unit?: string }; right: { label: string; value: string; unit?: string; tone?: 'urgent' | 'ok' } }) {
  const box = (x: { label: string; value: string; unit?: string }, color: string, bg: string) => (
    <View style={{ flex: 1, borderRadius: radius, backgroundColor: bg, padding: 12, alignItems: 'center', gap: 2 }}>
      <T weight="semibold" color={colors.text2}>{x.label}</T>
      <T weight="bold" color={color} fit style={{ fontSize: 40, lineHeight: 46 }}>{x.value}</T>
      {x.unit ? <T v="small" weight="semibold" color={colors.muted}>{x.unit}</T> : null}
    </View>
  );
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {box(left, colors.text, colors.subtle)}
      {box(right, right.tone === 'ok' ? colors.ok : colors.urgent, right.tone === 'ok' ? colors.okSoft : colors.urgentSoft)}
    </View>
  );
}
