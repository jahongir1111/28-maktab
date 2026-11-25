import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { AlertTriangle, ChevronRight, Eye, EyeOff, Inbox, type LucideIcon } from './icons';
import type { TypeStyle } from '@m28/tokens';
import { errorText } from '../lib/api';
import type { Tone } from '../lib/format';
import { localizeChildren, useConvert, useCyrillic } from '../lib/language';
import { T, useAppTheme } from '../lib/theme';

/* ---------------- Text ---------------- */
type Variant = keyof typeof T.type;
type Weight = 400 | 500 | 600 | 700 | 800;

export function fontFor(style: TypeStyle, weight?: Weight, cyrillic = false): string {
  const w = weight ?? style.weight;
  // Space Grotesk has no Cyrillic letters: in «Ўзбекча (кирилл)» headings are set in Manrope.
  if (style.family === 'display' && !cyrillic) return T.fonts.display[w >= 700 ? 700 : w >= 600 ? 600 : 500];
  return T.fonts.sans[style.family === 'display' ? (w >= 700 ? 700 : w >= 600 ? 600 : 500) : w];
}

/**
 * Text in the app's type scale. In «Ўзбекча (кирилл)» its text is shown in Cyrillic (lib/language.ts);
 * `raw` keeps it exactly as written (logins, codes).
 */
export function Txt({
  variant = 'body',
  color,
  weight,
  align,
  style,
  children,
  raw,
  ...rest
}: TextProps & { variant?: Variant; color?: string; weight?: Weight; align?: TextStyle['textAlign']; raw?: boolean }) {
  const { c } = useAppTheme();
  const cyrillic = useCyrillic() && !raw;
  const convert = useConvert();
  const t: TypeStyle = T.type[variant];
  return (
    <Text
      {...rest}
      accessibilityLabel={!raw && rest.accessibilityLabel ? convert(rest.accessibilityLabel) : rest.accessibilityLabel}
      maxFontSizeMultiplier={t.family === 'display' ? 1.4 : 1.8}
      style={[
        {
          fontFamily: fontFor(t, weight, cyrillic),
          fontSize: t.size,
          lineHeight: t.lineHeight,
          letterSpacing: t.letterSpacing ?? 0,
          textTransform: t.uppercase ? 'uppercase' : 'none',
          color: color ?? c.ink,
          textAlign: align,
        },
        style,
      ]}
    >
      {raw ? children : localizeChildren(children, convert)}
    </Text>
  );
}

/* ---------------- Button ---------------- */
/** `glass`: for the navy welcome band (light text on a translucent fill in both themes). */
type ButtonVariant = 'primary' | 'gold' | 'secondary' | 'ghost' | 'danger' | 'glass';

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  icon: Icon,
  loading,
  disabled,
  full,
  style,
  accessibilityLabel,
}: {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  icon?: LucideIcon;
  loading?: boolean;
  disabled?: boolean;
  full?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const { c } = useAppTheme();
  const off = Boolean(disabled || loading);
  const fg = variant === 'primary' ? c.primaryInk : variant === 'gold' ? c.goldInk : variant === 'danger' ? c.danger : variant === 'glass' ? '#FFFFFF' : c.ink;
  const gradient = variant === 'primary' ? ['#2A78FF', c.primary] : variant === 'gold' ? ['#FFE29A', c.goldBright] : null;
  const h = size === 'sm' ? 40 : 50;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: off, busy: Boolean(loading) }}
      hitSlop={size === 'sm' ? 4 : 0}
      style={({ pressed }) => [
        styles.btn,
        {
          minHeight: h,
          paddingHorizontal: size === 'sm' ? 14 : 20,
          alignSelf: full ? 'stretch' : 'flex-start',
          backgroundColor: gradient ? undefined : variant === 'danger' ? c.dangerSoft : variant === 'secondary' ? c.surface : variant === 'glass' ? 'rgba(255,255,255,0.10)' : 'transparent',
          borderWidth: variant === 'secondary' || variant === 'glass' ? 1 : 0,
          borderColor: variant === 'glass' ? 'rgba(198,211,234,0.32)' : c.lineInput,
          opacity: off ? 0.55 : pressed ? 0.88 : 1,
          transform: [{ scale: pressed ? 0.98 : 1 }],
        },
        variant === 'primary' && !off ? T.elevation.glow : null,
        style,
      ]}
    >
      {gradient && <LinearGradient colors={gradient as [string, string]} style={StyleSheet.absoluteFill} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} />}
      {/* Wrapped in a View so the icon stacks above the absolutely positioned gradient on the web too. */}
      {loading ? (
        <ActivityIndicator color={fg} size="small" />
      ) : Icon ? (
        <View>
          <Icon size={18} color={fg} strokeWidth={2.2} />
        </View>
      ) : null}
      <Txt variant="label" color={fg} style={{ fontSize: size === 'sm' ? 14 : 15.5 }}>
        {title}
      </Txt>
    </Pressable>
  );
}

export function IconButton({ icon: Icon, onPress, label, color, size = 22, disabled }: { icon: LucideIcon; onPress: () => void; label: string; color?: string; size?: number; disabled?: boolean }) {
  const { c } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      hitSlop={8}
      style={({ pressed }) => [styles.iconBtn, { backgroundColor: pressed ? c.surface2 : 'transparent', opacity: disabled ? 0.4 : 1 }]}
    >
      <Icon size={size} color={color ?? c.ink} strokeWidth={2} />
    </Pressable>
  );
}

/* ---------------- Surfaces ---------------- */
export function Card({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const { c, scheme } = useAppTheme();
  return <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line, padding: padded ? 16 : 0 }, scheme === 'light' ? T.elevation.e1 : null, style]}>{children}</View>;
}

/** Small text action ("Barchasi") with a 44pt touch target. */
export function TextLink({ title, onPress, accessibilityLabel }: { title: string; onPress: () => void; accessibilityLabel?: string }) {
  const { c } = useAppTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="link" accessibilityLabel={accessibilityLabel ?? title} hitSlop={6} style={({ pressed }) => [styles.textLink, { opacity: pressed ? 0.6 : 1 }]}>
      <Txt variant="label" color={c.primaryText}>
        {title}
      </Txt>
      <ChevronRight size={16} color={c.primaryText} />
    </Pressable>
  );
}

export function SectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View style={styles.sectionTitle}>
      <Txt variant="titleSm" accessibilityRole="header">
        {title}
      </Txt>
      {action}
    </View>
  );
}

export function Badge({ text, tone = 'neutral' }: { text: string; tone?: Tone }) {
  const { c } = useAppTheme();
  const map: Record<Tone, [string, string]> = {
    neutral: [c.surface2, c.ink2],
    blue: [c.primarySoft, c.primaryText],
    gold: [c.goldSoft, c.gold],
    green: [c.successSoft, c.success],
    red: [c.dangerSoft, c.danger],
    orange: [c.warningSoft, c.warning],
    cyan: [c.accentSoft, c.accent],
  };
  const [bg, fg] = map[tone];
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Txt variant="caption" weight={700} color={fg}>
        {text}
      </Txt>
    </View>
  );
}

export function Divider() {
  const { c } = useAppTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.line, marginVertical: 4 }} />;
}

/* ---------------- States ---------------- */
/**
 * What this is + why it is empty + (optionally) how to start. `compact` is the inline
 * one-row version for cards on a dashboard. The action stays outside the grouped label so
 * screen readers can still reach it.
 */
export function EmptyState({ title, text, icon: Icon = Inbox, action, compact = false }: { title: string; text?: string; icon?: LucideIcon; action?: ReactNode; compact?: boolean }) {
  const { c } = useAppTheme();
  if (compact) {
    return (
      <View style={styles.emptyCompact}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }} accessible accessibilityLabel={`${title}. ${text ?? ''}`}>
          <View style={[styles.emptyIconSm, { backgroundColor: c.primarySoft }]}>
            <Icon size={18} color={c.primaryText} strokeWidth={2} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt variant="body" weight={700}>
              {title}
            </Txt>
            {text ? (
              <Txt variant="caption" color={c.ink3}>
                {text}
              </Txt>
            ) : null}
          </View>
        </View>
        {action}
      </View>
    );
  }
  return (
    <View style={styles.empty}>
      <View style={{ alignItems: 'center', gap: 10 }} accessible accessibilityLabel={`${title}. ${text ?? ''}`}>
        <View style={[styles.emptyIcon, { backgroundColor: c.primarySoft }]}>
          <Icon size={26} color={c.primaryText} strokeWidth={2} />
          <View style={[styles.emptySpark, { backgroundColor: c.goldBright }]} />
        </View>
        <Txt variant="titleSm" align="center">
          {title}
        </Txt>
        {text ? (
          <Txt variant="bodySm" color={c.ink3} align="center" style={{ maxWidth: 320 }}>
            {text}
          </Txt>
        ) : null}
      </View>
      {action}
    </View>
  );
}

export function ErrorView({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { c } = useAppTheme();
  return (
    <View style={[styles.error, { backgroundColor: c.dangerSoft, borderColor: c.danger }]} accessibilityRole="alert">
      <AlertTriangle size={20} color={c.danger} />
      <View style={{ flex: 1, gap: 10 }}>
        <Txt variant="bodySm" color={c.danger}>
          {errorText(error)}
        </Txt>
        {onRetry ? <Button title="Qayta urinish" variant="secondary" size="sm" onPress={onRetry} /> : null}
      </View>
    </View>
  );
}

export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

export function Skeleton({ height = 18, width = '100%', radius = 10, style }: { height?: number; width?: number | `${number}%`; radius?: number; style?: StyleProp<ViewStyle> }) {
  const { c } = useAppTheme();
  const reduce = useReduceMotion();
  const pulse = useRef(new Animated.Value(0.55)).current;
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(
      Animated.sequence([Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }), Animated.timing(pulse, { toValue: 0.55, duration: 700, useNativeDriver: true })]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduce]);
  return (
    <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ height, width, borderRadius: radius, backgroundColor: c.surface3, opacity: pulse }, style]} />
  );
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <View style={{ gap: 10 }} accessibilityLabel="Yuklanmoqda" accessibilityRole="progressbar">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={56} radius={14} />
      ))}
    </View>
  );
}

/** Loading / error / content for a React Query result. */
export function Async<T>({ q, children, skeleton }: { q: { data: T | undefined; isPending: boolean; error: unknown; refetch: () => unknown }; children: (d: T) => ReactNode; skeleton?: ReactNode }) {
  if (q.isPending) return <>{skeleton ?? <ListSkeleton />}</>;
  if (q.error || q.data === undefined) return <ErrorView error={q.error} onRetry={() => void q.refetch()} />;
  return <>{children(q.data)}</>;
}

/* ---------------- Controls ---------------- */
export function Segmented<V extends string>({ value, onChange, items, label }: { value: V; onChange: (v: V) => void; items: { value: V; label: string }[]; label: string }) {
  const { c } = useAppTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      accessibilityLabel={label}
      contentContainerStyle={[styles.seg, { backgroundColor: c.surface2, borderColor: c.line }]}
    >
      {items.map((it) => {
        const on = it.value === value;
        return (
          <Pressable
            key={it.value}
            onPress={() => onChange(it.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[styles.segItem, on && { backgroundColor: c.surface, ...T.elevation.e1 }]}
          >
            <Txt variant="label" color={on ? c.ink : c.ink3}>
              {it.label}
            </Txt>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Field({ label, hint, error, secure, style, ...input }: TextInputProps & { label: string; hint?: string; error?: string | null; secure?: boolean }) {
  const { c } = useAppTheme();
  const [show, setShow] = useState(false);
  const [focus, setFocus] = useState(false);
  const convert = useConvert();
  return (
    <View style={{ gap: 6 }}>
      <Txt variant="label" color={c.ink2}>
        {label}
      </Txt>
      <View style={[styles.inputWrap, { backgroundColor: c.surface, borderColor: error ? c.danger : focus ? c.primary : c.lineInput }]}>
        <TextInput
          {...input}
          placeholder={input.placeholder ? convert(input.placeholder) : input.placeholder}
          accessibilityLabel={convert(label)}
          secureTextEntry={secure && !show}
          placeholderTextColor={c.ink3}
          onFocus={(e) => {
            setFocus(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocus(false);
            input.onBlur?.(e);
          }}
          style={[styles.input, { color: c.ink, fontFamily: T.fonts.sans[500] }, style]}
        />
        {secure ? <IconButton icon={show ? EyeOff : Eye} onPress={() => setShow((s) => !s)} label={show ? 'Parolni yashirish' : 'Parolni ko‘rsatish'} color={c.ink3} size={20} /> : null}
      </View>
      {error ? (
        <Txt variant="caption" color={c.danger} accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : hint ? (
        <Txt variant="caption" color={c.ink3}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

export function ListRow({
  title,
  subtitle,
  icon: Icon,
  iconTone = 'blue',
  right,
  onPress,
  accessibilityLabel,
  rawTitle,
}: {
  title: string;
  /** The title stays exactly as written (a language's own name, a login). */
  rawTitle?: boolean;
  subtitle?: string;
  icon?: LucideIcon;
  iconTone?: 'blue' | 'gold' | 'cyan';
  right?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const { c } = useAppTheme();
  const tile = iconTone === 'gold' ? [c.goldSoft, c.gold] : iconTone === 'cyan' ? [c.accentSoft, c.accent] : [c.primarySoft, c.primaryText];
  const body = (
    <>
      {Icon ? (
        <View style={[styles.rowIcon, { backgroundColor: tile[0] }]}>
          <Icon size={19} color={tile[1]} strokeWidth={2.1} />
        </View>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="body" weight={700} numberOfLines={2} raw={rawTitle}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="caption" color={c.ink3} numberOfLines={2}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {right}
      {onPress ? <ChevronRight size={18} color={c.ink3} /> : null}
    </>
  );
  if (!onPress) return <View style={styles.row}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, subtitle].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? c.surface2 : 'transparent' }]}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: T.radius.md, overflow: 'hidden' },
  iconBtn: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: T.radius.lg, borderWidth: StyleSheet.hairlineWidth },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 32 },
  textLink: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44, paddingLeft: 8, marginVertical: -6 },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 3, borderRadius: T.radius.pill },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 32, paddingHorizontal: 16 },
  emptyIcon: { width: 60, height: 60, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  emptyCompact: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6, flexWrap: 'wrap' },
  emptyIconSm: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  emptySpark: { position: 'absolute', top: -4, right: -4, width: 12, height: 12, borderRadius: 3, transform: [{ rotate: '45deg' }] },
  error: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: T.radius.md, borderWidth: StyleSheet.hairlineWidth },
  seg: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: T.radius.md, borderWidth: StyleSheet.hairlineWidth },
  segItem: { minHeight: 40, paddingHorizontal: 16, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: T.radius.md, minHeight: 50, paddingLeft: 14, paddingRight: 4 },
  input: { flex: 1, fontSize: 16, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 10, paddingHorizontal: 12, borderRadius: T.radius.md },
  rowIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
