import { useEffect, useRef, useState } from 'react';
import { Animated, Image, StyleSheet } from 'react-native';
import { Redirect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Glow } from '../components/Brand';
import { Txt, useReduceMotion } from '../components/ui';
import { useAuth } from '../lib/auth';
import { getItem, KEYS } from '../lib/storage';
import { useBrand } from '../lib/brand';

const ICON = require('../../assets/icon.png');

/** Branded intro (after the native splash) that decides where the user goes next. */
export default function Index() {
  const brand = useBrand();
  const { status, user } = useAuth();
  const reduce = useReduceMotion();
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  const [introDone, setIntroDone] = useState(false);
  const scale = useRef(new Animated.Value(0.86)).current;
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    void getItem(KEYS.onboarded).then((v) => setOnboarded(v === '1'));
  }, []);

  useEffect(() => {
    if (reduce) {
      fade.setValue(1);
      scale.setValue(1);
      setIntroDone(true);
      return;
    }
    const anim = Animated.parallel([
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, friction: 6, tension: 80 }),
      Animated.timing(fade, { toValue: 1, duration: 360, useNativeDriver: true }),
    ]);
    anim.start();
    const t = setTimeout(() => setIntroDone(true), 750);
    return () => {
      anim.stop();
      clearTimeout(t);
    };
  }, [fade, reduce, scale]);

  if (introDone && onboarded !== null && status !== 'loading') {
    if (!onboarded) return <Redirect href="/onboarding" />;
    if (status !== 'signedIn' || !user) return <Redirect href="/login" />;
    if (user.mustChangePassword) return <Redirect href="/change-password" />;
    return <Redirect href="/home" />;
  }

  return (
    <LinearGradient colors={['#0A2045', '#06152E', '#040D1F']} style={styles.root}>
      <Glow size={420} opacity={0.4} />
      <Animated.View style={{ alignItems: 'center', gap: 18, opacity: fade, transform: [{ scale }] }}>
        <Image source={brand.logoUri ? { uri: brand.logoUri } : ICON} resizeMode="contain" style={styles.icon} accessibilityIgnoresInvertColors />
        <Txt raw variant="displayMd" color="#FFFFFF" accessibilityRole="header" align="center">
          {brand.name}
        </Txt>
        <Txt variant="bodySm" color="#9DB1D0" align="center">
          Ta’lim, texnologiya va kelajak birgalikda
        </Txt>
      </Animated.View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  icon: { width: 112, height: 112, borderRadius: 28 },
});
