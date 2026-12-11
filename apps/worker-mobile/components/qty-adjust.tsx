import { Minus, Plus } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { colors, fonts, hairline, radius } from '../lib/theme';
import { T } from './ui';

/**
 * Big - / value / + control with typed entry. `onChange` always receives an in-range number: the parent owns
 * the bounds (clamp function), this only shows the text the worker is typing.
 */
export function QtyAdjust({ value, onChange, parse, unit, canDec, canInc, label }: {
  value: number; onChange: (n: number) => void; parse: (text: string) => number | null; unit?: string; canDec: boolean; canInc: boolean; label: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  const btn = (enabled: boolean) => ({ width: 64, height: 64, borderRadius: radius, borderWidth: 2, borderColor: enabled ? colors.borderStrong : colors.border, alignItems: 'center', justifyContent: 'center', backgroundColor: enabled ? colors.surface : colors.subtle } as const);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Fewer ${label}`} disabled={!canDec} onPress={() => onChange(value - 1)} style={btn(canDec)}><Minus size={30} color={canDec ? colors.text : colors.faint} /></Pressable>
      <View style={{ flex: 1, alignItems: 'center' }}>
        <TextInput
          accessibilityLabel={label} value={text} keyboardType="number-pad" selectTextOnFocus
          onChangeText={(t) => { const n = parse(t); setText(n === null ? '' : String(n)); if (n !== null) onChange(n); }}
          onBlur={() => setText(String(value))}
          style={{ width: '100%', minHeight: 64, textAlign: 'center', fontSize: 40, fontFamily: fonts.bold, color: colors.text, borderBottomWidth: 2, borderBottomColor: colors.accent, borderRadius: 0, paddingVertical: 0 }}
        />
        {unit ? <T v="small" weight="semibold" color={colors.text2}>{unit}</T> : null}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`More ${label}`} disabled={!canInc} onPress={() => onChange(value + 1)} style={btn(canInc)}><Plus size={30} color={canInc ? colors.text : colors.faint} /></Pressable>
    </View>
  );
}

/** White card used as the confirm panel under the camera. */
export function PanelCard({ children }: { children: React.ReactNode }) {
  return <View style={{ backgroundColor: colors.surface, borderRadius: 16, padding: 16, gap: 12, borderWidth: hairline, borderColor: colors.border }}>{children}</View>;
}
