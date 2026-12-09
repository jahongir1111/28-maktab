/**
 * The opening animation when the phone app starts: the 3D crest (the app icon's own render, scripts/brand) makes
 * one full turn in 3D — side, gold back, side, front — and settles, while a blue light grows behind it and two gold
 * rings spread out; then the name appears and the screen opens onto the app.
 *
 * It begins exactly like the native splash (same navy, the crest at rest in the same place and size) and the
 * splash is only hidden once the first frame is drawn, so there is no jump. About 2 seconds, once per start, tap
 * to skip; with «Reduce motion» on it is not played. Everything runs on the native driver: a busy JS thread while
 * the first screen loads underneath does not make it stutter.
 *
 * The frames are a sprite sheet (36 renders, 10° apart); neighbouring frames are cross-faded so the slow start and
 * the settle look like smooth motion, not steps. The website build uses Intro.web.tsx (no intro).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { T } from '../lib/theme';
import SPIN from '../../assets/intro/crest-spin.json';
import { type Brand, BRAND_NAME, lastBrand } from '../lib/brand';

const SHEET = require('../../assets/intro/crest-spin.webp');

/** The native splash shows the crest 156 dp tall (splash-icon.png: 92 % of a 1024 image shown 170 dp wide). */
const SPLASH_CREST_DP = 156.4;
/** Box of one frame on screen, so that the crest at rest is exactly the splash's crest. */
const SIZE = (SPLASH_CREST_DP * SPIN.cell) / SPIN.restHeight;
const K = SIZE / SPIN.cell;
const N = SPIN.frames;

const START_DELAY = 120;
const SPIN_MS = 1050;
/** The turn goes a little past the front and eases back (in frames: 0.45 ≈ 4.5°). */
const OVERSHOOT = 0.45;
const SETTLE_MS = 300;
const OUT_AT = 1750;
const OUT_MS = 360;
/** If the frames are not ready by then (a very slow phone), the app opens without the intro. */
const LOAD_TIMEOUT_MS = 900;

export const INTRO_SUPPORTED = true;

export function Intro({ onReady, onDone }: { onReady: () => void; onDone: () => void }) {
  // The site's name and logo seen last time: a school with its own logo sees it turn in 3D instead of the crest.
  const [brand, setBrand] = useState<Brand | null>(null);
  const { width, height } = useWindowDimensions();
  const glowId = `m28-intro-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const frame = useRef(new Animated.Value(0)).current;
  const glow = useRef(new Animated.Value(0)).current;
  const ring1 = useRef(new Animated.Value(0)).current;
  const ring2 = useRef(new Animated.Value(0)).current;
  const title = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const state = useRef({
    loaded: false,
    reduce: null as boolean | null,
    brand: false,
    logo: 'none' as 'none' | 'loading' | 'ready' | 'failed',
    started: false,
    finished: false,
  });
  /** 1 — the school's own logo takes over from the crest when it turns edge-on (set before the turn starts). */
  const useLogo = useRef(new Animated.Value(0)).current;
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const cb = useRef({ onReady, onDone });
  cb.current = { onReady, onDone };

  const api = useMemo(() => {
    const finish = (animated: boolean) => {
      const s = state.current;
      if (s.finished) return;
      s.finished = true;
      for (const t of timers.current) clearTimeout(t);
      if (!animated) return cb.current.onDone();
      Animated.timing(fade, { toValue: 0, duration: OUT_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => cb.current.onDone());
    };
    const maybeStart = () => {
      const s = state.current;
      if (s.started || s.finished || !s.loaded || s.reduce === null || !s.brand || s.logo === 'loading') return;
      if (s.reduce) return finish(false);
      s.started = true;
      if (s.logo === 'ready') useLogo.setValue(1);
      cb.current.onReady();
      const t = (v: Animated.Value, toValue: number, duration: number, delay: number, easing: (x: number) => number) => Animated.timing(v, { toValue, duration, delay, easing, useNativeDriver: true });
      Animated.parallel([
        Animated.sequence([t(frame, N + OVERSHOOT, SPIN_MS, START_DELAY, Easing.inOut(Easing.quad)), t(frame, N, SETTLE_MS, 0, Easing.inOut(Easing.sin))]),
        t(glow, 1, 900, 60, Easing.out(Easing.cubic)),
        t(ring1, 1, 1100, START_DELAY + 160, Easing.out(Easing.cubic)),
        t(ring2, 1, 1100, START_DELAY + 420, Easing.out(Easing.cubic)),
        t(title, 1, 450, 900, Easing.out(Easing.cubic)),
      ]).start();
      timers.current.push(setTimeout(() => finish(true), OUT_AT));
    };
    return { finish, maybeStart };
  }, [frame, glow, ring1, ring2, title, fade, useLogo]);

  useEffect(() => {
    let alive = true;
    void lastBrand().then((b) => {
      if (!alive) return;
      state.current.brand = true;
      if (b.logoUri) state.current.logo = 'loading';
      setBrand(b);
      api.maybeStart();
    });
    return () => {
      alive = false;
    };
  }, [api]);

  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (!alive) return;
        state.current.reduce = reduce;
        api.maybeStart();
      });
    timers.current.push(
      setTimeout(() => {
        const s = state.current;
        if (s.started) return;
        // A slow logo (first start offline): the crest instead; nothing ready at all: the app opens without the intro.
        if (s.logo === 'loading') s.logo = 'failed';
        s.brand = true;
        api.maybeStart();
        if (!s.started) api.finish(false);
      }, LOAD_TIMEOUT_MS),
    );
    const pending = timers.current;
    return () => {
      alive = false;
      for (const t of pending) clearTimeout(t);
    };
  }, [api]);

  // The frame on screen: frame A = ⌊v⌋, frame B = the next one on top with opacity = the fraction (a cross-fade).
  const sheet = useMemo(() => {
    const whole = Animated.subtract(frame, Animated.modulo(frame, 1));
    const cellOf = (index: Animated.AnimatedInterpolation<number>) => {
      const col = Animated.modulo(index, SPIN.cols);
      const row = Animated.multiply(Animated.subtract(index, col), 1 / SPIN.cols);
      return [{ translateX: Animated.multiply(col, -SIZE) }, { translateY: Animated.multiply(row, -SIZE) }];
    };
    return {
      a: cellOf(Animated.modulo(whole, N)),
      b: cellOf(Animated.modulo(Animated.add(whole, 1), N)),
      bOpacity: Animated.modulo(frame, 1),
      // The school's own logo: the crest turns edge-on (frame 9 = 90°), the logo turns in from −90° to the front.
      crestOpacity: Animated.subtract(1, Animated.multiply(useLogo, frame.interpolate({ inputRange: [0, 8.999, 9], outputRange: [0, 0, 1], extrapolate: 'clamp' }))),
      logoOpacity: Animated.multiply(useLogo, frame.interpolate({ inputRange: [0, 8.999, 9], outputRange: [0, 0, 1], extrapolate: 'clamp' })),
      logoTurn: frame.interpolate({ inputRange: [9, 18], outputRange: ['-90deg', '0deg'], extrapolate: 'clamp' }),
      // Depth while turning: a little closer at the back, back to the splash size at rest.
      scale: frame.interpolate({ inputRange: [0, N / 2, N], outputRange: [1, 1.07, 1], extrapolate: 'clamp' }),
    };
  }, [frame, useLogo]);

  const ringSize = Math.min(width, height) * 0.62;
  const ring = (v: Animated.Value) => ({
    opacity: v.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.8, 0] }),
    transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1.85] }) }],
  });
  const glowSize = ringSize * 1.25;
  const sheetStyle = { position: 'absolute' as const, left: 0, top: 0, width: SIZE * SPIN.cols, height: SIZE * SPIN.rows };

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, { opacity: fade }]}>
      <StatusBar style="light" />
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: glow }]}>
        <LinearGradient colors={['#0D2C7E', '#06152E', '#040D1F']} locations={[0, 0.55, 1]} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <View pointerEvents="none" style={styles.center}>
        <Animated.View
          style={{
            position: 'absolute',
            opacity: glow,
            transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) }],
          }}
        >
          <Svg width={glowSize} height={glowSize}>
            <Defs>
              <RadialGradient id={glowId} cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor="#5B95FF" stopOpacity={0.6} />
                <Stop offset="0.42" stopColor="#2F6BFF" stopOpacity={0.24} />
                <Stop offset="1" stopColor="#2F6BFF" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Circle cx={glowSize / 2} cy={glowSize / 2} r={glowSize / 2} fill={`url(#${glowId})`} />
          </Svg>
        </Animated.View>
        <Animated.View style={[styles.ring, { width: ringSize, height: ringSize, borderRadius: ringSize / 2 }, ring(ring1)]} />
        <Animated.View style={[styles.ring, { width: ringSize, height: ringSize, borderRadius: ringSize / 2 }, ring(ring2)]} />
        <Animated.View
          style={{
            width: SIZE,
            height: SIZE,
            overflow: 'hidden',
            opacity: sheet.crestOpacity,
            transform: [{ translateX: -SPIN.restDx * K }, { translateY: -SPIN.restDy * K }, { scale: sheet.scale }],
          }}
        >
          <Animated.Image
            source={SHEET}
            fadeDuration={0}
            onLoad={() => {
              state.current.loaded = true;
              api.maybeStart();
            }}
            onError={() => api.finish(false)}
            style={[sheetStyle, { transform: sheet.a }]}
          />
          <Animated.Image source={SHEET} fadeDuration={0} style={[sheetStyle, { opacity: sheet.bOpacity, transform: sheet.b }]} />
        </Animated.View>
        {brand?.logoUri ? (
          <Animated.Image
            source={{ uri: brand.logoUri }}
            fadeDuration={0}
            resizeMode="contain"
            onLoad={() => {
              if (state.current.logo !== 'loading') return;
              state.current.logo = 'ready';
              api.maybeStart();
            }}
            onError={() => {
              if (state.current.logo !== 'loading') return;
              state.current.logo = 'failed';
              api.maybeStart();
            }}
            style={{
              position: 'absolute',
              width: SPLASH_CREST_DP,
              height: SPLASH_CREST_DP,
              opacity: sheet.logoOpacity,
              transform: [{ perspective: 900 }, { rotateY: sheet.logoTurn }, { scale: sheet.scale }],
            }}
          />
        ) : null}
      </View>
      <Animated.View
        pointerEvents="none"
        style={[styles.titleWrap, { marginTop: SPLASH_CREST_DP / 2 + 30 }, { opacity: title, transform: [{ translateY: title.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }]}
      >
        <Animated.Text style={[styles.title, /[\u0400-\u04FF]/.test(brand?.name ?? '') && { fontFamily: T.fonts.sans[700] }]} allowFontScaling={false} numberOfLines={2} adjustsFontSizeToFit>
          {brand?.name ?? BRAND_NAME}
        </Animated.Text>
        <Animated.Text style={styles.subtitle} allowFontScaling={false}>
          Raqamli maktab platformasi
        </Animated.Text>
      </Animated.View>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => api.finish(true)} accessibilityRole="button" accessibilityLabel={brand?.name ?? BRAND_NAME} accessibilityHint="Ilovaga o‘tish" />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 1000, elevation: 1000, backgroundColor: '#06152E' },
  center: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderWidth: 1.5, borderColor: '#F2C45A' },
  titleWrap: { position: 'absolute', top: '50%', left: 0, right: 0, alignItems: 'center', gap: 6 },
  title: { color: '#FFFFFF', fontFamily: T.fonts.display[700], fontSize: 26, letterSpacing: 1.5, textAlign: 'center', paddingHorizontal: 24 },
  subtitle: { color: '#C6D3EA', fontFamily: T.fonts.sans[500], fontSize: 14, letterSpacing: 0.4 },
});
