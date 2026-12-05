import * as Haptics from 'expo-haptics';
import { forwardRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { splitNaira } from '@/lib/money';
import { serif, usePalette } from './theme';

// ---------- Text ----------

type Variant = 'display' | 'title' | 'heading' | 'body' | 'small' | 'label';

const variants: Record<Variant, TextStyle> = {
  display: { fontFamily: serif, fontSize: 46, lineHeight: 50, letterSpacing: -0.5 },
  title: { fontFamily: serif, fontSize: 32, lineHeight: 36 },
  heading: { fontSize: 17, fontWeight: '600', letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 22 },
  small: { fontSize: 14, lineHeight: 19 },
  label: { fontSize: 12, fontWeight: '600', letterSpacing: 1.1, textTransform: 'uppercase' },
};

export function Txt({
  v = 'body', color, style, children, ...rest
}: { v?: Variant; color?: string; style?: StyleProp<TextStyle>; children: ReactNode; numberOfLines?: number; selectable?: boolean }) {
  const c = usePalette();
  const fallback = v === 'small' || v === 'label' ? c.muted : c.ink;
  return <Text {...rest} style={[variants[v], { color: color ?? fallback }, style]}>{children}</Text>;
}

/** ₦42,500.50 with the kobo set small, so the naira read first. */
export function Amount({ kobo, size = 46, color, style }: { kobo: number; size?: number; color?: string; style?: StyleProp<TextStyle> }) {
  const c = usePalette();
  const { whole, kobo: k } = splitNaira(kobo);
  return (
    <Text style={[{ fontFamily: serif, fontSize: size, lineHeight: size * 1.1, color: color ?? c.ink, fontVariant: ['tabular-nums'] }, style]}>
      {whole}
      <Text style={{ fontSize: size * 0.5, color: color ?? c.muted }}>{k}</Text>
    </Text>
  );
}

// ---------- Layout ----------

export function Screen({
  children, onRefresh, refreshing = false, padded = true, footer, safeTop,
}: { children: ReactNode; onRefresh?: () => void; refreshing?: boolean; padded?: boolean; footer?: ReactNode; safeTop?: boolean }) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <ScrollView
        contentInsetAdjustmentBehavior={safeTop ? 'never' : 'automatic'}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={[padded && { paddingHorizontal: 22 }, { paddingBottom: 40 }, safeTop && { paddingTop: insets.top + 14 }]}
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.muted} /> : undefined}
      >
        {children}
      </ScrollView>
      {footer ? <View style={{ paddingHorizontal: 22, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 16) + 4, backgroundColor: c.paper, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.rule }}>{footer}</View> : null}
    </View>
  );
}

export function Rule({ style }: { style?: StyleProp<ViewStyle> }) {
  const c = usePalette();
  return <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: c.rule }, style]} />;
}

export function Section({ label, right, children, style }: { label: string; right?: ReactNode; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ marginTop: 34 }, style]}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <Txt v="label">{label}</Txt>
        {right}
      </View>
      {children}
    </View>
  );
}

/** A receipt line: name · · · · · · ₦amount */
export function Leader({ left, right, strong, muted, rightColor }: { left: ReactNode; right: ReactNode; strong?: boolean; muted?: boolean; rightColor?: string }) {
  const c = usePalette();
  const color = muted ? c.muted : c.ink;
  const weight = strong ? '600' : '400';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', paddingVertical: 7 }}>
      <Text style={{ fontSize: 16, color, fontWeight: weight, flexShrink: 1 }} numberOfLines={1}>{left}</Text>
      <Text numberOfLines={1} ellipsizeMode="clip" style={{ flex: 1, minWidth: 16, color: c.faint, fontSize: 13, marginHorizontal: 6, letterSpacing: 2 }}>
        {'.'.repeat(120)}
      </Text>
      <Text style={{ fontSize: 16, color: rightColor ?? color, fontWeight: weight, fontVariant: ['tabular-nums'] }}>{right}</Text>
    </View>
  );
}

export function Progress({ value, color }: { value: number; color?: string }) {
  const c = usePalette();
  return (
    <View style={{ height: 3, backgroundColor: c.rule, borderRadius: 2, overflow: 'hidden' }}>
      <View style={{ width: `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`, height: 3, backgroundColor: color ?? c.green }} />
    </View>
  );
}

// ---------- Controls ----------

type ButtonKind = 'ink' | 'green' | 'outline' | 'plain' | 'danger';

export function Button({
  title, onPress, kind = 'ink', loading, disabled, style, small,
}: { title: string; onPress: () => void; kind?: ButtonKind; loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; small?: boolean }) {
  const c = usePalette();
  const bg = { ink: c.ink, green: c.green, outline: 'transparent', plain: 'transparent', danger: 'transparent' }[kind];
  const fg = { ink: c.onInk, green: '#FFFFFF', outline: c.ink, plain: c.ink, danger: c.red }[kind];
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => [
        {
          height: small ? 38 : 54,
          paddingHorizontal: small ? 14 : 20,
          borderRadius: small ? 10 : 14,
          backgroundColor: bg,
          borderWidth: kind === 'outline' ? 1 : 0,
          borderColor: c.ink,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.35 : pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontSize: small ? 14 : 16, fontWeight: '600' }}>{title}</Text>}
    </Pressable>
  );
}

export const Field = forwardRef<ComponentRef<typeof TextInput>, TextInputProps & { label: string; error?: string | null; hint?: string; big?: boolean }>(
  function Field({ label, error, hint, big, style, onFocus, onBlur, ...input }, ref) {
    const c = usePalette();
    const [focused, setFocused] = useState(false);
    return (
      <View style={{ marginTop: 22 }}>
        <Txt v="label" color={error ? c.red : focused ? c.ink : c.muted}>{label}</Txt>
        <TextInput
          ref={ref}
          placeholderTextColor={c.faint}
          selectionColor={c.green}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); onBlur?.(e); }}
          style={[
            {
              color: c.ink,
              paddingVertical: 10,
              borderBottomWidth: focused ? 1.5 : StyleSheet.hairlineWidth * 2,
              borderBottomColor: error ? c.red : focused ? c.ink : c.rule,
            },
            big ? { fontFamily: serif, fontSize: 40, paddingVertical: 4 } : { fontSize: 17 },
            style,
          ]}
          {...input}
        />
        {error ? <Txt v="small" color={c.red} style={{ marginTop: 6 }}>{error}</Txt> : hint ? <Txt v="small" style={{ marginTop: 6 }}>{hint}</Txt> : null}
      </View>
    );
  },
);

export function Notice({ children, tone = 'error' }: { children: ReactNode; tone?: 'error' | 'info' | 'ok' }) {
  const c = usePalette();
  const bg = { error: 'transparent', info: c.amberSoft, ok: c.greenSoft }[tone];
  const fg = { error: c.red, info: c.amber, ok: c.green }[tone];
  return (
    <View style={{ backgroundColor: bg, borderRadius: 10, paddingVertical: tone === 'error' ? 0 : 10, paddingHorizontal: tone === 'error' ? 0 : 12, marginTop: 16 }}>
      <Txt v="small" color={fg}>{children}</Txt>
    </View>
  );
}

const shareStatus = { unpaid: ['Waiting', 'amber'], paid: ['Paid', 'green'], cash: ['Paid in cash', 'green'] } as const;
const basketStatus = { collecting: ['Collecting', 'amber'], funded: ['Everyone paid', 'green'], released: ['Done', 'muted'], cancelled: ['Cancelled', 'muted'] } as const;

/** Status as a coloured word with a dot, not a pill. */
export function Status({ share, basket }: { share?: keyof typeof shareStatus; basket?: keyof typeof basketStatus }) {
  const c = usePalette();
  const [text, tone] = share ? shareStatus[share] : basketStatus[basket!];
  const color = c[tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      <Text style={{ color, fontSize: 13, fontWeight: '500' }}>{text}</Text>
    </View>
  );
}

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <View style={{ paddingVertical: 28 }}>
      <Txt v="title" style={{ fontSize: 26 }}>{title}</Txt>
      <Txt v="small" style={{ marginTop: 6, maxWidth: 300 }}>{body}</Txt>
      {action ? <View style={{ marginTop: 16, alignSelf: 'flex-start' }}>{action}</View> : null}
    </View>
  );
}

/** Top of a sheet: a title and a way out. Sheets have no nav bar. */
export function SheetHeader({ title, onClose }: { title: string; onClose: () => void }) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: Platform.OS === 'ios' ? 18 : insets.top + 10, paddingBottom: 6 }}>
      <Txt v="label">{title}</Txt>
      <Pressable onPress={onClose} hitSlop={14} accessibilityRole="button">
        <Txt v="body" color={c.muted}>Close</Txt>
      </Pressable>
    </View>
  );
}
