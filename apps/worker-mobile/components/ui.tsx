import { type ReactNode } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput,
  View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BTN_H, colors, fonts, hairline, radius, type Weight } from '../lib/theme';

type Variant = 'display' | 'title' | 'h2' | 'body' | 'small' | 'label';
const VARIANTS: Record<Variant, TextStyle> = {
  display: { fontSize: 40, lineHeight: 44, letterSpacing: -0.5 },
  title: { fontSize: 28, lineHeight: 34, letterSpacing: -0.3 },
  h2: { fontSize: 24, lineHeight: 30, letterSpacing: -0.2 },
  body: { fontSize: 17, lineHeight: 24 },
  small: { fontSize: 15, lineHeight: 21 },
  label: { fontSize: 13, lineHeight: 16, letterSpacing: 0.6, textTransform: 'uppercase' },
};

export function T({ v = 'body', weight, color = colors.text, align, style, children, numberOfLines, fit }: {
  v?: Variant; weight?: Weight; color?: string; align?: TextStyle['textAlign']; style?: StyleProp<TextStyle>; children?: ReactNode; numberOfLines?: number; fit?: boolean;
}) {
  const w: Weight = weight ?? (v === 'display' || v === 'title' || v === 'h2' ? 'semibold' : v === 'label' ? 'semibold' : 'regular');
  return (
    <Text numberOfLines={fit ? 1 : numberOfLines} adjustsFontSizeToFit={fit} minimumFontScale={0.7} style={[{ fontFamily: fonts[w], color, textAlign: align, fontVariant: ['tabular-nums'] }, VARIANTS[v], style]}>
      {children}
    </Text>
  );
}

type BtnVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'urgent' | 'inverse' | 'onDark';
export function Button({ label, onPress, variant = 'secondary', disabled, loading, style, icon, size = 'lg', accessibilityLabel }: {
  label: string; onPress: () => void; variant?: BtnVariant; disabled?: boolean; loading?: boolean; style?: StyleProp<ViewStyle>; icon?: ReactNode; size?: 'lg' | 'xl'; accessibilityLabel?: string;
}) {
  const bg = (pressed: boolean) => {
    if (disabled) return colors.subtle;
    switch (variant) {
      case 'primary': return pressed ? colors.accentPressed : colors.accent;
      case 'danger': return pressed ? colors.dangerPressed : colors.danger;
      case 'urgent': return pressed ? colors.urgent : colors.urgentStrong;
      case 'inverse': return pressed ? colors.border : colors.white;
      case 'onDark': return pressed ? 'rgba(255,255,255,0.15)' : 'transparent';
      case 'ghost': return pressed ? colors.pressed : 'transparent';
      default: return pressed ? colors.pressed : colors.surface;
    }
  };
  const fg = disabled ? colors.faint : variant === 'primary' || variant === 'danger' || variant === 'urgent' ? colors.white : variant === 'inverse' ? colors.black : variant === 'onDark' ? colors.white : colors.text;
  const solid = variant === 'primary' || variant === 'danger' || variant === 'urgent' || variant === 'inverse';
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} accessibilityState={{ disabled: !!disabled }}
      disabled={disabled || loading} onPress={onPress}
      style={({ pressed }) => [{
        minHeight: size === 'xl' ? 72 : BTN_H, borderRadius: radius, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
        backgroundColor: bg(pressed), borderWidth: variant === 'onDark' ? 2 : solid || variant === 'ghost' ? 0 : hairline, borderColor: variant === 'onDark' ? 'rgba(255,255,255,0.75)' : disabled ? colors.border : colors.borderStrong,
      }, style]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon}
      <T v={size === 'xl' ? 'h2' : 'body'} weight="semibold" color={fg}>{label}</T>
    </Pressable>
  );
}

export function Tag({ label, tone }: { label: string; tone: 'urgent' | 'accent' | 'neutral' | 'danger' }) {
  const map = {
    urgent: { bg: colors.urgentStrong, fg: colors.white, bd: colors.urgentStrong },
    accent: { bg: colors.accentSoft, fg: colors.accent, bd: colors.accentBorder },
    neutral: { bg: colors.subtle, fg: colors.text2, bd: colors.border },
    danger: { bg: colors.danger, fg: colors.white, bd: colors.danger },
  }[tone];
  return (
    <View style={{ backgroundColor: map.bg, borderColor: map.bd, borderWidth: hairline, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' }}>
      <T v="label" color={map.fg} weight="bold">{label}</T>
    </View>
  );
}

export function ProgressBar({ value, color = colors.accent, height = 8 }: { value: number; color?: string; height?: number }) {
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: colors.border, overflow: 'hidden' }}>
      <View style={{ height, width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`, backgroundColor: color, borderRadius: height / 2 }} />
    </View>
  );
}

export const card: ViewStyle = { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: hairline, borderRadius: radius };

export function Input(props: TextInputProps & { label?: string }) {
  const { label, style, ...rest } = props;
  return (
    <View style={{ gap: 6 }}>
      {label ? <T v="small" weight="medium" color={colors.text2}>{label}</T> : null}
      <TextInput
        accessibilityLabel={label} placeholderTextColor={colors.faint}
        style={[{ minHeight: BTN_H, borderRadius: radius, borderWidth: hairline, borderColor: colors.borderStrong, backgroundColor: colors.surface, paddingHorizontal: 16, fontSize: 18, fontFamily: fonts.regular, color: colors.text }, style]}
        {...rest}
      />
    </View>
  );
}

/** Bottom sheet that avoids the keyboard and the home indicator. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose}>
          <View style={{ flex: 1, backgroundColor: 'rgba(9,9,11,0.55)' }} />
        </Pressable>
        <View style={{ backgroundColor: colors.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '88%', paddingBottom: Math.max(insets.bottom, 16) }}>
          <View style={{ alignItems: 'center', paddingTop: 8 }}><View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong }} /></View>
          {title ? <View style={{ paddingHorizontal: 20, paddingTop: 12 }}><T v="h2">{title}</T></View> : null}
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 14 }}>{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Banner({ tone, title, message }: { tone: 'error' | 'info' | 'urgent'; title: string; message?: string }) {
  const m = tone === 'error' ? { bg: colors.danger, fg: colors.white } : tone === 'urgent' ? { bg: colors.urgentSoft, fg: colors.urgent } : { bg: colors.subtle, fg: colors.text };
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: m.bg, borderRadius: radius, padding: 14, gap: 2, borderWidth: tone === 'urgent' ? hairline : 0, borderColor: colors.urgentBorder }}>
      <T weight="bold" color={m.fg}>{title}</T>
      {message ? <T v="small" color={m.fg}>{message}</T> : null}
    </View>
  );
}

export function Centered({ children }: { children: ReactNode }) {
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16, backgroundColor: colors.bg }}>{children}</View>;
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 64, paddingHorizontal: 32, gap: 8 }}>
      <T v="h2" align="center">{title}</T>
      {hint ? <T color={colors.muted} align="center">{hint}</T> : null}
    </View>
  );
}

/** Page title bar for tab screens (tabs hide the native header). */
export function ScreenTitle({ title, right }: { title: string; right?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: 12, backgroundColor: colors.bg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <T v="title">{title}</T>
      {right}
    </View>
  );
}
