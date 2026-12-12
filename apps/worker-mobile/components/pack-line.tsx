import type { OrderItemView } from '@wholesaleos/contracts';
import { Check, Circle, TriangleAlert } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { Animated, Pressable, View } from 'react-native';
import { lineProgress, lineState, qty } from '../lib/packing';
import { useT } from '../lib/settings';
import { colors, hairline, radius } from '../lib/theme';
import { IconDot, ProgressBar, T } from './ui';

const n = (s: string) => Number(s);

/** Colour + icon for a line: green tick done, orange warning short, teal ring current, grey ring waiting. */
export function lineLook(item: OrderItemView, current: boolean) {
  const state = lineState(item);
  if (state === 'done') return { color: colors.ok, soft: colors.okSoft, icon: <Check size={30} color={colors.white} strokeWidth={3.5} /> };
  if (state === 'short') return { color: colors.urgentStrong, soft: colors.urgentSoft, icon: <TriangleAlert size={28} color={colors.white} strokeWidth={2.5} /> };
  return { color: current ? colors.accent : colors.borderStrong, soft: current ? colors.accentSoft : colors.surface, icon: <Circle size={26} color={colors.white} strokeWidth={3} /> };
}

/**
 * The item being packed now, in large type: what it is, how many to take, how many are packed.
 * Flashes green when a scan lands on it.
 */
export function CurrentItem({ item, index, total, flashNonce, onOpen }: { item: OrderItemView; index: number; total: number; flashNonce: number; onOpen: () => void }) {
  const t = useT();
  const state = lineState(item);
  const flash = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!flashNonce) return;
    flash.setValue(1);
    Animated.timing(flash, { toValue: 0, duration: 1400, useNativeDriver: false }).start();
  }, [flashNonce, flash]);
  const look = lineLook(item, true);
  const bg = flash.interpolate({ inputRange: [0, 1], outputRange: [colors.surface, colors.okBorder] });
  const left = Math.max(0, n(item.baseQuantity) - n(item.pickedBase));
  return (
    <Animated.View style={{ backgroundColor: bg, borderRadius: 20, borderWidth: 3, borderColor: look.color, padding: 16, gap: 12 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${item.description}. ${t('pack.boxes')}`} onPress={onOpen} style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <IconDot color={look.color} size={44}>{look.icon}</IconDot>
          <T weight="bold" color={colors.muted} style={{ flex: 1 }}>{t('pack.itemOf', { i: index + 1, n: total })}</T>
          <View style={{ backgroundColor: colors.black, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, maxWidth: '55%' }}>
            <T weight="bold" color={colors.white} numberOfLines={1} style={{ fontSize: 18, letterSpacing: 0.5 }}>{item.sku}</T>
          </View>
        </View>
        <T weight="bold" style={{ fontSize: 28, lineHeight: 34 }} numberOfLines={3}>{item.description}</T>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1.2, borderRadius: radius, backgroundColor: state === 'done' ? colors.okSoft : state === 'short' ? colors.urgentSoft : colors.accentSoft, padding: 12, alignItems: 'center' }}>
            <T weight="semibold" color={colors.text2}>{state === 'done' ? t('pack.packed') : t('pack.need')}</T>
            <T weight="bold" color={state === 'done' ? colors.ok : state === 'short' ? colors.urgent : colors.accent} fit style={{ fontSize: 64, lineHeight: 70 }}>
              {state === 'done' ? qty(item.pickedBase) : qty(left)}
            </T>
            <T weight="bold" color={colors.text2}>{item.baseUnit}</T>
          </View>
          <View style={{ flex: 1, borderRadius: radius, backgroundColor: colors.subtle, padding: 12, alignItems: 'center', justifyContent: 'center', gap: 4 }}>
            <T weight="semibold" color={colors.text2}>{t('pack.packed')}</T>
            <T weight="bold" fit style={{ fontSize: 34, lineHeight: 40 }}>{qty(item.pickedBase)}/{qty(item.baseQuantity)}</T>
            <View style={{ alignSelf: 'stretch' }}><ProgressBar value={lineProgress(item)} color={state === 'short' ? colors.urgentStrong : colors.ok} height={12} /></View>
          </View>
        </View>
        {state === 'short' ? <T weight="bold" color={colors.urgent}>{t('pack.short')}: {item.shortReason}</T> : null}
      </Pressable>
    </Animated.View>
  );
}

/** One row in "All items": status icon, name, packed / needed. Tap makes it the current item. */
export function ItemRow({ item, current, onPress }: { item: OrderItemView; current: boolean; onPress: () => void }) {
  const look = lineLook(item, current);
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: current }} accessibilityLabel={`${item.description}, ${qty(item.pickedBase)} / ${qty(item.baseQuantity)} ${item.baseUnit}`} onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, paddingHorizontal: 12, paddingVertical: 10, borderRadius: radius, borderWidth: current ? 2 : hairline, borderColor: current ? colors.accent : colors.border, backgroundColor: pressed ? colors.pressed : look.soft })}>
      <IconDot color={look.color} size={40}>{look.icon}</IconDot>
      <View style={{ flex: 1 }}>
        <T weight="semibold" numberOfLines={2}>{item.description}</T>
        <T v="small" color={colors.muted} numberOfLines={1}>{item.sku}</T>
      </View>
      <T weight="bold" style={{ fontSize: 20 }}>{qty(item.pickedBase)}/{qty(item.baseQuantity)}</T>
    </Pressable>
  );
}

/** A row of coloured blocks, one per item, so progress is seen at a glance and any item can be jumped to. */
export function ItemStrip({ items, currentId, onPick }: { items: OrderItemView[]; currentId: string | null; onPick: (id: string) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {items.map((i, idx) => {
        const look = lineLook(i, i.id === currentId);
        return (
          <Pressable key={i.id} accessibilityRole="button" accessibilityLabel={`${idx + 1}. ${i.description}`} onPress={() => onPick(i.id)}
            style={{ minWidth: 40, height: 40, paddingHorizontal: 6, borderRadius: 10, backgroundColor: look.color, alignItems: 'center', justifyContent: 'center', borderWidth: i.id === currentId ? 3 : 0, borderColor: colors.black }}>
            <T weight="bold" color={colors.white}>{idx + 1}</T>
          </Pressable>
        );
      })}
    </View>
  );
}
