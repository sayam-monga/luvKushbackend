import type { OrderItemView } from '@wholesaleos/contracts';
import { Check, Circle, TriangleAlert } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { Animated, Pressable, View } from 'react-native';
import { lineProgress, lineState, needText, pickLabel, qty } from '../lib/packing';
import { colors, hairline, radius } from '../lib/theme';
import { Button, ProgressBar, T } from './ui';

/** One order line. Always in the product's base unit (pieces), because stickers are. Flashes when a scan hits it. */
export function PackLine({ item, flashNonce, onPress, onScan, disabled = false }: { item: OrderItemView; flashNonce: number; onPress: () => void; onScan: () => void; disabled?: boolean }) {
  const state = lineState(item);
  const flash = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!flashNonce) return;
    flash.setValue(1);
    Animated.timing(flash, { toValue: 0, duration: 1400, useNativeDriver: false }).start();
  }, [flashNonce, flash]);
  const bg = flash.interpolate({ inputRange: [0, 1], outputRange: [state === 'done' ? colors.accentSoft : colors.surface, '#99F6E4'] });
  const Icon = state === 'done' ? <Check size={30} color={colors.accent} strokeWidth={3} /> : state === 'short' ? <TriangleAlert size={28} color={colors.urgent} /> : <Circle size={28} color={colors.borderStrong} strokeWidth={2.5} />;
  const picks = item.picks.filter((p) => Number(p.quantity) > 0);
  return (
    <Animated.View style={{ backgroundColor: bg, borderRadius: radius, borderWidth: hairline, borderColor: state === 'short' ? colors.urgentBorder : colors.border, padding: 14, gap: 10 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${item.description}, ${qty(item.pickedBase)} of ${qty(item.baseQuantity)} ${item.baseUnit} packed. Open details.`} onPress={onPress} style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <View style={{ width: 32, alignItems: 'center' }}>{Icon}</View>
          <View style={{ flex: 1, gap: 2 }}>
            <T weight="semibold" style={{ fontSize: 18, lineHeight: 24 }}>{item.description}</T>
            <T v="small" color={colors.muted}>{item.sku}</T>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <T v="h2" weight="bold" color={state === 'done' ? colors.accent : colors.text}>{qty(item.pickedBase)} / {qty(item.baseQuantity)}</T>
            <T v="small" weight="semibold" color={colors.text2}>{item.baseUnit}</T>
          </View>
        </View>
        <ProgressBar value={lineProgress(item)} color={state === 'short' ? colors.urgentStrong : colors.accent} />
        <View style={{ gap: 2 }}>
          <T weight="semibold" color={colors.text2}>{needText(item)}</T>
          {state === 'short' ? <T weight="semibold" color={colors.urgent}>Short: {item.shortReason}</T> : null}
        </View>
        {picks.length ? (
          <View style={{ gap: 2, borderTopWidth: hairline, borderTopColor: colors.border, paddingTop: 8 }}>
            {picks.map((p) => (
              <View key={p.id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T v="small" weight="medium" color={p.code ? colors.text2 : colors.danger}>{p.code ? pickLabel(p) : 'No sticker (scan the box)'}</T>
                <T v="small" weight="semibold">{qty(p.quantity)} {item.baseUnit}</T>
              </View>
            ))}
          </View>
        ) : null}
      </Pressable>
      <Button label="Scan boxes for this item" variant="primary" size="lg" disabled={disabled || state === 'done'} onPress={onScan} />
    </Animated.View>
  );
}
