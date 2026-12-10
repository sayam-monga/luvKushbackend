import type { OrderItemView } from '@wholesaleos/contracts';
import { Check, Circle, TriangleAlert } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { Animated, Pressable, View } from 'react-native';
import { lineProgress, lineState, qty } from '../lib/packing';
import { colors, hairline, radius } from '../lib/theme';
import { ProgressBar, T } from './ui';

/** One order line. Flashes green when a scan hits it (flashNonce changes on every hit). */
export function PackLine({ item, flashNonce, onPress }: { item: OrderItemView; flashNonce: number; onPress: () => void }) {
  const state = lineState(item);
  const flash = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!flashNonce) return;
    flash.setValue(1);
    Animated.timing(flash, { toValue: 0, duration: 1400, useNativeDriver: false }).start();
  }, [flashNonce, flash]);
  const bg = flash.interpolate({ inputRange: [0, 1], outputRange: [state === 'done' ? colors.accentSoft : colors.surface, '#99F6E4'] });
  const Icon = state === 'done' ? <Check size={30} color={colors.accent} strokeWidth={3} /> : state === 'short' ? <TriangleAlert size={28} color={colors.urgent} /> : <Circle size={28} color={colors.borderStrong} strokeWidth={2.5} />;
  const need = Number(item.quantity);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${item.description}, ${qty(item.pickedQuantity)} of ${qty(item.quantity)} packed`} onPress={onPress}>
      <Animated.View style={{ backgroundColor: bg, borderRadius: radius, borderWidth: hairline, borderColor: state === 'short' ? colors.urgentBorder : colors.border, padding: 14, gap: 10 }}>
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <View style={{ width: 32, alignItems: 'center' }}>{Icon}</View>
          <View style={{ flex: 1, gap: 2 }}>
            <T weight="semibold" style={{ fontSize: 18, lineHeight: 24 }}>{item.description}</T>
            <T v="small" color={colors.muted}>{item.sku}</T>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <T v="h2" weight="bold" color={state === 'done' ? colors.accent : colors.text}>{qty(item.pickedQuantity)} / {qty(need)}</T>
            <T v="small" weight="semibold" color={colors.text2}>{item.unitCode}</T>
          </View>
        </View>
        <ProgressBar value={lineProgress(item)} color={state === 'short' ? colors.urgentStrong : colors.accent} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T weight="semibold" color={colors.text2}>Pack {qty(need)} {item.unitCode}</T>
          {state === 'short' ? <T weight="semibold" color={colors.urgent} numberOfLines={1} style={{ flexShrink: 1 }}>Short: {item.shortReason}</T> : null}
        </View>
      </Animated.View>
    </Pressable>
  );
}
