import { Minus, Plus } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { colors, fonts, hairline, radius } from '../lib/theme';
import { T } from './ui';

/**
 * Big - / value / + control with typed entry. `onChange` always receives an in-range number: the parent owns
 * the bounds (clamp function), this only shows the text the worker is typing.
 */
export function QtyAdjust({ value, onChange, parse, unit, canDec, canInc, label, step = 1, decimal = false, onValidityChange = () => {} }: {
  value: number; onChange: (n: number) => void; parse: (text: string) => number | null; unit?: string; canDec: boolean; canInc: boolean; label: string; step?: number; decimal?: boolean; onValidityChange?: (valid: boolean) => void;
}) {
  const [text, setText] = useState(String(value));
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setText(String(value)); }, [value]);
  const stepValue = (n: number) => { editing.current = false; setText(String(n)); onValidityChange(true); onChange(n); };
  const btn = (enabled: boolean) => ({ width: 64, height: 64, borderRadius: radius, borderWidth: 2, borderColor: enabled ? colors.borderStrong : colors.border, alignItems: 'center', justifyContent: 'center', backgroundColor: enabled ? colors.surface : colors.subtle } as const);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Fewer ${label}`} disabled={!canDec} onPress={() => stepValue(value - step)} style={btn(canDec)}><Minus size={30} color={canDec ? colors.text : colors.faint} /></Pressable>
      <View style={{ flex: 1, alignItems: 'center' }}>
        <TextInput
          accessibilityLabel={label} value={text} keyboardType={decimal ? 'decimal-pad' : 'number-pad'} selectTextOnFocus
          onFocus={() => { editing.current = true; }}
          onChangeText={(t) => { setText(t); const n = parse(t); onValidityChange(n !== null); if (n !== null) onChange(n); }}
          onBlur={() => {
            editing.current = false;
            const n = parse(text);
            onValidityChange(n !== null);
            if (n !== null) { onChange(n); setText(String(n)); }
          }}
          style={{ width: '100%', minHeight: 64, textAlign: 'center', fontSize: 40, fontFamily: fonts.bold, color: colors.text, borderBottomWidth: 2, borderBottomColor: colors.accent, borderRadius: 0, paddingVertical: 0 }}
        />
        {unit ? <T v="small" weight="semibold" color={colors.text2}>{unit}</T> : null}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`More ${label}`} disabled={!canInc} onPress={() => stepValue(value + step)} style={btn(canInc)}><Plus size={30} color={canInc ? colors.text : colors.faint} /></Pressable>
    </View>
  );
}

/** White card used as the confirm panel under the camera. */
export function PanelCard({ children }: { children: React.ReactNode }) {
  return <View style={{ backgroundColor: colors.surface, borderRadius: 16, padding: 16, gap: 12, borderWidth: hairline, borderColor: colors.border }}>{children}</View>;
}
