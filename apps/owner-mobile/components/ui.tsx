import { ChevronRight, Search, X } from 'lucide-react-native';
import { type ReactNode, useEffect, useState } from 'react';
import {
  ActivityIndicator, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Switch as RNSwitch,
  Text as RNText, TextInput, type TextInputProps, type TextProps, type TextStyle, View, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorMessage } from '../lib/api/errors';
import { money as fmtMoney } from '../lib/format';
import { colors, fonts, hairline, radius, TOUCH, type Weight } from '../lib/theme';

// ───────────── Text ─────────────

type Variant = 'largeTitle' | 'title' | 'h2' | 'body' | 'small' | 'caption' | 'label';
const VARIANTS: Record<Variant, TextStyle & { w: Weight }> = {
  largeTitle: { fontSize: 30, lineHeight: 36, w: 'semibold', letterSpacing: -0.5 },
  title: { fontSize: 22, lineHeight: 28, w: 'semibold', letterSpacing: -0.3 },
  h2: { fontSize: 17, lineHeight: 22, w: 'semibold' },
  body: { fontSize: 15, lineHeight: 21, w: 'regular' },
  small: { fontSize: 13, lineHeight: 18, w: 'regular' },
  caption: { fontSize: 12, lineHeight: 16, w: 'regular' },
  label: { fontSize: 13, lineHeight: 18, w: 'medium' },
};

export interface TProps extends TextProps {
  v?: Variant;
  weight?: Weight;
  color?: string;
  /** Tabular figures + right aligned: use for every number column. */
  num?: boolean;
  align?: TextStyle['textAlign'];
}

export function T({ v = 'body', weight, color = colors.text, num, align, style, ...rest }: TProps) {
  const base = VARIANTS[v];
  const { w, ...css } = base;
  return (
    <RNText
      {...rest}
      style={[
        css,
        { fontFamily: fonts[weight ?? w], color },
        num && { fontVariant: ['tabular-nums'] },
        align ? { textAlign: align } : null,
        style,
      ]}
    />
  );
}

/** Rupee amount with tabular figures. */
export function Money({ value, v = 'body', weight = 'regular', color, style }: { value: string | number | null | undefined; v?: Variant; weight?: Weight; color?: string; style?: TextStyle }) {
  return <T v={v} weight={weight} color={color} num style={style}>{fmtMoney(value)}</T>;
}

// ───────────── Layout ─────────────

export function Card({ children, style, padded = false }: { children: ReactNode; style?: ViewStyle; padded?: boolean }) {
  return <View style={[s.card, padded && { padding: 16 }, style]}>{children}</View>;
}

export function Divider() {
  return <View style={{ height: hairline, backgroundColor: colors.border }} />;
}

export function SectionTitle({ children, right, first }: { children: ReactNode; right?: ReactNode; first?: boolean }) {
  return (
    <View style={[s.sectionTitle, first && { marginTop: 0 }]}>
      <T v="label" color={colors.muted}>{children}</T>
      {right}
    </View>
  );
}

export interface ScreenProps {
  children: ReactNode;
  /** Large iOS-style title; for tab roots. Pushed screens use the native header instead. */
  title?: string;
  right?: ReactNode;
  onRefresh?: () => Promise<unknown> | void;
  footer?: ReactNode;
  /** false for screens that contain their own FlatList. */
  scroll?: boolean;
  padded?: boolean;
}

/**
 * Standard screen frame: safe areas, keyboard avoidance, pull to refresh, optional sticky footer.
 * Tab roots (with `title`) own the top inset; pushed screens sit under the native header.
 */
export function Screen({ children, title, right, onRefresh, footer, scroll = true, padded = true }: ScreenProps) {
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = onRefresh
    ? async () => {
        setRefreshing(true);
        try { await onRefresh(); } finally { setRefreshing(false); }
      }
    : undefined;
  const header = title ? (
    <View style={[s.largeTitleRow, { paddingTop: insets.top + 12 }, !scroll && padded && { paddingHorizontal: 16 }]}>
      <T v="largeTitle" style={{ flex: 1 }} accessibilityRole="header">{title}</T>
      {right}
    </View>
  ) : null;
  const body = scroll ? (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={[padded && s.content, !footer && { paddingBottom: insets.bottom + 24 }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      automaticallyAdjustKeyboardInsets
      refreshControl={refresh ? <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.accent]} /> : undefined}
    >
      {header}
      {children}
    </ScrollView>
  ) : (
    <View style={{ flex: 1 }}>{header}{children}</View>
  );
  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {body}
      {footer ? <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>{footer}</View> : null}
    </KeyboardAvoidingView>
  );
}

// ───────────── Button ─────────────

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export function Button({
  label, onPress, variant = 'secondary', loading, disabled, small, flex, style, testID,
}: {
  label: string; onPress?: () => void; variant?: ButtonVariant; loading?: boolean; disabled?: boolean; small?: boolean; flex?: boolean; style?: ViewStyle; testID?: string;
}) {
  const off = disabled || loading;
  const palette = {
    primary: { bg: colors.accent, bgP: colors.accentPressed, fg: colors.white, bd: colors.accent },
    secondary: { bg: colors.surface, bgP: colors.pressed, fg: colors.text, bd: colors.borderStrong },
    danger: { bg: colors.surface, bgP: colors.dangerSoft, fg: colors.danger, bd: colors.dangerBorder },
    ghost: { bg: 'transparent', bgP: colors.pressed, fg: colors.accent, bd: 'transparent' },
  }[variant];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        s.btn,
        { backgroundColor: pressed ? palette.bgP : palette.bg, borderColor: palette.bd, minHeight: small ? 36 : TOUCH, paddingHorizontal: small ? 12 : 16 },
        flex && { flex: 1 },
        off && { opacity: 0.5 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={palette.fg} /> : <T v={small ? 'small' : 'body'} weight="medium" color={palette.fg}>{label}</T>}
    </Pressable>
  );
}

export function LinkText({ label, onPress, color = colors.accent }: { label: string; onPress: () => void; color?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="link" hitSlop={8} style={{ minHeight: 32, justifyContent: 'center' }}>
      <T v="small" weight="medium" color={color}>{label}</T>
    </Pressable>
  );
}

// ───────────── Form controls ─────────────

export function Field({ label, error, hint, children, required }: { label?: string; error?: string; hint?: string; children: ReactNode; required?: boolean }) {
  return (
    <View style={{ marginBottom: 14 }}>
      {label ? <T v="label" color={colors.text2} style={{ marginBottom: 6 }}>{label}{required ? ' *' : ''}</T> : null}
      {children}
      {error ? <T v="caption" color={colors.danger} style={{ marginTop: 4 }}>{error}</T> : hint ? <T v="caption" color={colors.muted} style={{ marginTop: 4 }}>{hint}</T> : null}
    </View>
  );
}

export interface InputProps extends TextInputProps {
  invalid?: boolean;
  /** right-aligned tabular numbers for money and quantities */
  numeric?: boolean;
  big?: boolean;
}

export function Input({ invalid, numeric, big, style, ...rest }: InputProps) {
  const [focus, setFocus] = useState(false);
  return (
    <TextInput
      placeholderTextColor={colors.faint}
      {...rest}
      onFocus={(e) => { setFocus(true); rest.onFocus?.(e); }}
      onBlur={(e) => { setFocus(false); rest.onBlur?.(e); }}
      style={[
        s.input,
        big && { fontSize: 22, fontFamily: fonts.semibold, minHeight: 56 },
        numeric && { textAlign: 'right', fontVariant: ['tabular-nums'] },
        { borderColor: invalid ? colors.danger : focus ? colors.accent : colors.borderStrong },
        // react-native-web draws a blue focus ring on top of our teal border
        Platform.OS === 'web' ? ({ outlineWidth: 0 } as TextStyle) : null,
        style,
      ]}
    />
  );
}

export function SearchInput({ value, onChangeText, placeholder, onScan }: { value: string; onChangeText: (t: string) => void; placeholder: string; onScan?: () => void }) {
  return (
    <View style={s.searchWrap}>
      <Search size={18} color={colors.faint} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.faint}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        clearButtonMode="while-editing"
        accessibilityLabel={placeholder}
        style={s.searchInput}
      />
      {value ? (
        <Pressable onPress={() => onChangeText('')} hitSlop={10} accessibilityLabel="Clear search"><X size={18} color={colors.faint} /></Pressable>
      ) : null}
      {onScan ? (
        <Pressable onPress={onScan} hitSlop={10} accessibilityRole="button" accessibilityLabel="Scan barcode" style={s.scanBtn}>
          <T v="small" weight="medium" color={colors.accent}>Scan</T>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Segmented<V extends string>({ value, onChange, options }: { value: V; onChange: (v: V) => void; options: { value: V; label: string }[] }) {
  return (
    <View style={s.segWrap} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={[s.seg, on && s.segOn]}
          >
            <T v="small" weight={on ? 'semibold' : 'medium'} color={on ? colors.text : colors.muted} numberOfLines={1}>{o.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Wrapping row of selectable chips: payment method, units, filters. */
export function Chips<V extends string>({ value, onChange, options, columns }: { value: V; onChange: (v: V) => void; options: { value: V; label: string }[]; columns?: number }) {
  return (
    <View style={s.chipRow} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChange(o.value)}
            style={[s.chip, on && s.chipOn, columns ? { width: `${100 / columns - 2}%`, flexGrow: 1 } : null]}
          >
            <T v="small" weight="medium" color={on ? colors.white : colors.text2}>{o.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Toggle({ value, onChange, disabled, label }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <RNSwitch
      accessibilityLabel={label}
      value={value}
      disabled={disabled}
      onValueChange={onChange}
      trackColor={{ false: colors.borderStrong, true: colors.accent }}
      thumbColor={Platform.OS === 'android' ? colors.white : undefined}
      // @ts-expect-error react-native-web prop for the on-colour of the track
      activeTrackColor={colors.accent}
    />
  );
}

// ───────────── Badges, banners, states ─────────────

export type Tone = 'gray' | 'amber' | 'red' | 'green' | 'accent';
const TONES: Record<Tone, { bg: string; fg: string; bd: string }> = {
  gray: { bg: colors.subtle, fg: colors.text2, bd: colors.border },
  amber: { bg: colors.warnSoft, fg: colors.warn, bd: colors.warnBorder },
  red: { bg: colors.dangerSoft, fg: colors.danger, bd: colors.dangerBorder },
  green: { bg: colors.successSoft, fg: colors.success, bd: colors.successBorder },
  accent: { bg: colors.accentSoft, fg: colors.accent, bd: '#99F6E4' },
};

export function Badge({ children, tone = 'gray' }: { children: string; tone?: Tone }) {
  const t = TONES[tone];
  return (
    <View style={[s.badge, { backgroundColor: t.bg, borderColor: t.bd }]}>
      <T v="caption" weight="medium" color={t.fg}>{children}</T>
    </View>
  );
}

export function Banner({ tone = 'gray', title, children }: { tone?: Tone; title?: string; children?: ReactNode }) {
  const t = TONES[tone];
  return (
    <View style={[s.banner, { backgroundColor: t.bg, borderColor: t.bd }]}>
      {title ? <T v="small" weight="semibold" color={t.fg}>{title}</T> : null}
      {typeof children === 'string' ? <T v="small" color={t.fg}>{children}</T> : children}
    </View>
  );
}

export function ErrorBanner({ error }: { error: unknown }) {
  if (!error) return null;
  return <Banner tone="red">{errorMessage(error)}</Banner>;
}

export function Loading() {
  return <View style={s.center}><ActivityIndicator color={colors.accent} /></View>;
}

export function EmptyState({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View style={s.empty}>
      <T color={colors.text2} align="center">{title}</T>
      {action}
    </View>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <View style={s.empty}>
      <T color={colors.danger} align="center">{errorMessage(error)}</T>
      {onRetry ? <Button label="Try again" onPress={onRetry} /> : null}
    </View>
  );
}

// ───────────── Rows and tiles ─────────────

export function Row({
  title, subtitle, right, rightSub, onPress, chevron, last, badge,
}: {
  title: ReactNode; subtitle?: ReactNode; right?: ReactNode; rightSub?: ReactNode; onPress?: () => void; chevron?: boolean; last?: boolean; badge?: ReactNode;
}) {
  const content = (
    <View style={[s.row, !last && s.rowBorder]}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        {typeof title === 'string' ? <T weight="medium" numberOfLines={1}>{title}</T> : title}
        {typeof subtitle === 'string' ? <T v="small" color={colors.muted} numberOfLines={1}>{subtitle}</T> : subtitle}
        {badge ? <View style={{ marginTop: 4, flexDirection: 'row' }}>{badge}</View> : null}
      </View>
      {right || rightSub ? (
        <View style={{ alignItems: 'flex-end' }}>
          {right}
          {rightSub}
        </View>
      ) : null}
      {chevron ? <ChevronRight size={18} color={colors.faint} style={{ marginLeft: 8 }} /> : null}
    </View>
  );
  if (!onPress) return content;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => (pressed ? { backgroundColor: colors.pressed } : null)}>
      {content}
    </Pressable>
  );
}

export function Stat({ label, value, sub, tone = 'default', onPress }: { label: string; value: string; sub?: string; tone?: 'default' | 'danger' | 'warn'; onPress?: () => void }) {
  const color = tone === 'danger' ? colors.danger : tone === 'warn' ? colors.warn : colors.text;
  const inner = (
    <View style={s.stat}>
      <T v="caption" color={colors.muted}>{label}</T>
      <T v="h2" weight="semibold" color={color} num style={{ marginTop: 4 }} numberOfLines={1} adjustsFontSizeToFit>{value}</T>
      {sub ? <T v="caption" color={colors.muted} style={{ marginTop: 2 }} numberOfLines={1}>{sub}</T> : null}
    </View>
  );
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ flex: 1 }, pressed && { opacity: 0.7 }]}>{inner}</Pressable>
  ) : <View style={{ flex: 1 }}>{inner}</View>;
}

export function KV({ label, value, bold }: { label: string; value: ReactNode; bold?: boolean }) {
  return (
    <View style={s.kv}>
      <T v="small" color={colors.muted}>{label}</T>
      {typeof value === 'string' ? <T v="small" weight={bold ? 'semibold' : 'regular'} num align="right" style={{ flexShrink: 1, marginLeft: 12 }}>{value}</T> : value}
    </View>
  );
}

// ───────────── Bottom sheet ─────────────

export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const [kb, setKb] = useState(0);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKb(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={s.sheetBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 12) + (Platform.OS === 'ios' ? kb : 0) }]}>
          <View style={s.sheetHeader}>
            <T v="h2" style={{ flex: 1 }}>{title}</T>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close"><X size={22} color={colors.text2} /></Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 16 }}>{children}</ScrollView>
          {footer ? <View style={s.sheetFooter}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16 },
  largeTitleRow: { flexDirection: 'row', alignItems: 'center', paddingBottom: 12 },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: hairline, borderRadius: radius, overflow: 'hidden' },
  sectionTitle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 20, marginBottom: 8 },
  footer: { backgroundColor: colors.surface, borderTopWidth: hairline, borderTopColor: colors.border, paddingHorizontal: 16, paddingTop: 12 },
  btn: { borderWidth: hairline, borderRadius: radius, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' },
  input: {
    minHeight: TOUCH, borderWidth: hairline, borderRadius: radius, paddingHorizontal: 12, paddingVertical: 8,
    fontFamily: fonts.regular, fontSize: 16, color: colors.text, backgroundColor: colors.surface,
  },
  searchWrap: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: TOUCH, borderWidth: hairline, borderColor: colors.borderStrong,
    borderRadius: radius, paddingHorizontal: 12, backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: colors.text, minHeight: TOUCH, paddingVertical: 0 },
  scanBtn: { minHeight: 32, justifyContent: 'center', paddingLeft: 8, borderLeftWidth: hairline, borderLeftColor: colors.border },
  segWrap: { flexDirection: 'row', backgroundColor: colors.subtle, borderRadius: radius, padding: 3, borderWidth: hairline, borderColor: colors.border },
  seg: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 6, paddingHorizontal: 4 },
  segOn: { backgroundColor: colors.surface, borderWidth: hairline, borderColor: colors.border },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: TOUCH, paddingHorizontal: 14, borderRadius: radius, borderWidth: hairline, borderColor: colors.borderStrong, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  badge: { borderWidth: hairline, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1, alignSelf: 'flex-start' },
  banner: { borderWidth: hairline, borderRadius: radius, padding: 12, gap: 2, marginBottom: 12 },
  center: { padding: 32, alignItems: 'center', justifyContent: 'center' },
  empty: { padding: 28, alignItems: 'center', gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, minHeight: 56 },
  rowBorder: { borderBottomWidth: hairline, borderBottomColor: colors.border },
  stat: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: hairline, borderRadius: radius, padding: 12, minHeight: 78 },
  kv: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 4 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(24,24,27,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 12, borderTopRightRadius: 12, maxHeight: '88%' },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: hairline, borderBottomColor: colors.border },
  sheetFooter: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: hairline, borderTopColor: colors.border },
});

/** Checkbox row with a 44pt touch target. */
export function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <Pressable
      onPress={() => onChange(!checked)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: 10 }}
    >
      <View style={{ width: 22, height: 22, borderRadius: 4, borderWidth: 1, borderColor: checked ? colors.accent : colors.borderStrong, backgroundColor: checked ? colors.accent : colors.surface, alignItems: 'center', justifyContent: 'center' }}>
        {checked ? <T v="caption" weight="semibold" color={colors.white}>✓</T> : null}
      </View>
      <T>{label}</T>
    </Pressable>
  );
}

/**
 * Date as YYYY-MM-DD. A typed field plus one-tap shortcuts keeps this identical on iOS,
 * Android and web without a native date-picker dependency.
 */
export function DateInput({ value, onChange, invalid, accessibilityLabel }: { value: string; onChange: (v: string) => void; invalid?: boolean; accessibilityLabel?: string }) {
  return (
    <Input
      value={value}
      onChangeText={(t) => onChange(t.replace(/[^\d-]/g, '').slice(0, 10))}
      placeholder="YYYY-MM-DD"
      keyboardType="numbers-and-punctuation"
      maxLength={10}
      invalid={invalid}
      accessibilityLabel={accessibilityLabel}
      autoCorrect={false}
    />
  );
}
