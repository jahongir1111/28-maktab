import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Animated, Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, RadialGradient, Stop, SvgXml } from 'react-native-svg';
import { CalendarDays, WifiOff, type LucideIcon } from './icons';
import { MASCOT_SVG } from '@m28/tokens';
import { fmtDate, givenName, greeting, schoolWeekday, todayIso, WEEKDAYS } from '../lib/format';
import { useOnline } from '../lib/net';
import { T, useAppTheme } from '../lib/theme';
import { Txt, useReduceMotion } from './ui';
import { useBrand } from '../lib/brand';
import { useTitleFont } from '../lib/language';

const ICON = require('../../assets/icon.png');

/** The logo and name: signed in — the person's own school (set by its administration); signed out — the main site's («28-Global Maktab», set only by the platform owner). */
export function Logo({ size = 36, light = false }: { size?: number; light?: boolean }) {
  const { c } = useAppTheme();
  const { name, logoUri } = useBrand();
  const titleFont = useTitleFont(700);
  return (
    <View style={styles.logo} accessible accessibilityLabel={name}>
      <Image source={logoUri ? { uri: logoUri } : ICON} defaultSource={ICON} resizeMode="contain" style={{ width: size, height: size, borderRadius: logoUri ? size * 0.18 : size * 0.24 }} />
      <View style={{ flexShrink: 1 }}>
        <Txt raw variant="titleSm" numberOfLines={1} style={{ fontFamily: titleFont, lineHeight: 20 }} color={light ? '#FFFFFF' : c.ink}>
          {name}
        </Txt>
        <Txt variant="overline" color={light ? '#FFC94D' : c.gold} style={{ fontSize: 9.5, lineHeight: 12 }}>
          Raqamli maktab
        </Txt>
      </View>
    </View>
  );
}

/** "Ziyo", the AI assistant mascot — same artwork as the website. Decorative. */
export function Mascot({ size = 64, float = false }: { size?: number; float?: boolean }) {
  const reduce = useReduceMotion();
  const y = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!float || reduce) return;
    const loop = Animated.loop(
      Animated.sequence([Animated.timing(y, { toValue: -6, duration: 1600, useNativeDriver: true }), Animated.timing(y, { toValue: 0, duration: 1600, useNativeDriver: true })]),
    );
    loop.start();
    return () => loop.stop();
  }, [float, reduce, y]);
  return (
    <Animated.View style={{ transform: [{ translateY: y }] }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SvgXml xml={MASCOT_SVG} width={size} height={size} />
    </Animated.View>
  );
}

/**
 * Soft light source (radial gradient) for navy surfaces — a gentle bloom instead of a
 * hard-edged circle. Decorative and non-interactive.
 */
export function Glow({ size = 300, color = '#168BFF', opacity = 0.5, style }: { size?: number; color?: string; opacity?: number; style?: StyleProp<ViewStyle> }) {
  const gid = `glow${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const r = size / 2;
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ position: 'absolute', width: size, height: size }, style]}>
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id={gid} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={color} stopOpacity={opacity} />
            <Stop offset="0.55" stopColor={color} stopOpacity={opacity * 0.35} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={r} cy={r} r={r} fill={`url(#${gid})`} />
      </Svg>
    </View>
  );
}

export type HeroChip = { icon: LucideIcon; text: string };

/** Contextual welcome band (navy, both themes) — chips are computed from the user's real data. */
export function WelcomeCard({ name, text, chips = [], children }: { name?: string; text?: string; chips?: HeroChip[]; children?: ReactNode }) {
  return (
    <LinearGradient colors={['#0F2A57', '#06152E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.welcome}>
      <Glow size={340} opacity={0.55} style={{ right: -150, top: -170 }} />
      <Glow size={220} color="#35D5FF" opacity={0.16} style={{ left: -90, bottom: -120 }} />
      <View style={styles.dateRow}>
        <CalendarDays size={14} color="#FFC94D" />
        <Txt variant="overline" color="#FFC94D">
          {WEEKDAYS[schoolWeekday()]}, {fmtDate(todayIso())}
        </Txt>
      </View>
      <Txt variant="titleLg" color="#FFFFFF" accessibilityRole="header">
        {greeting()}
        {name ? `, ${givenName(name)}` : ''}!
      </Txt>
      {text ? (
        <Txt variant="bodySm" color="#C6D3EA">
          {text}
        </Txt>
      ) : null}
      {chips.length > 0 ? (
        <View style={styles.chips}>
          {chips.map(({ icon: Icon, text: t }) => (
            <View key={t} style={styles.chip}>
              <Icon size={14} color="#35D5FF" />
              <Txt variant="caption" weight={700} color="#EAF1FB">
                {t}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}
      {children ? <View style={styles.actions}>{children}</View> : null}
    </LinearGradient>
  );
}

export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <View style={styles.offline} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <WifiOff size={16} color="#06152E" />
      <Txt variant="caption" weight={700} color="#06152E" style={{ flex: 1 }}>
        Internet yo‘q. Ulanish tiklangach ma’lumotlar avtomatik yangilanadi.
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  // Shrinks (the name gets «…») when the top bar also holds «Hozir onlayn» and the bell on a narrow phone.
  logo: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1, minWidth: 0 },
  welcome: { borderRadius: T.radius.xl, padding: 20, gap: 8, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(53,213,255,0.18)' },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(157,177,208,0.22)',
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#FFC94D' },
});
