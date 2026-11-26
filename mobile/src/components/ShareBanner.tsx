import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { MapPin, Radio } from './icons';
import { Txt } from './ui';
import { api } from '../lib/api';
import { backgroundSharingOn, backgroundSupported, BG_PREF_KEY, startBackgroundSharing, stopBackgroundSharing } from '../lib/backgroundLocation';
import { getItem } from '../lib/storage';
import { useShareSender } from '../lib/locationShare';
import type { StudentLocation } from '../lib/types';

const clock = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/**
 * For a student, above every screen: while their location is being shared it always says so (tap — the
 * «Joylashuv» screen with «To‘xtatish»); a session started in the app is sent from here while the app is open.
 * A parent's unanswered request («Ota-onam joylashuvimni ko‘rishiga ruxsat berish») is shown here too.
 */
export function ShareBanner({ top }: { top: number }) {
  const q = useQuery({ queryKey: ['my-location'], queryFn: () => api.get<StudentLocation>('/api/me/location'), refetchInterval: 60_000 });
  const share = q.data?.share;
  const active = Boolean(share && new Date(share.until).getTime() > Date.now());
  useShareSender(active && share?.source === 'app');
  // No session on the server (ended, stopped elsewhere, consent withdrawn): nothing keeps sending in the background.
  const loaded = q.isSuccess;
  useEffect(() => {
    if (loaded && !active) void stopBackgroundSharing();
  }, [loaded, active]);
  // The session is on and the child chose «Ilova yopiq bo‘lsa ham yuborish», but nothing sends in the
  // background (the phone restarted, the system stopped it): it is started again — the sharing does not
  // switch itself off. The permission was already given when the child chose it.
  const persistent = share?.persistent === true;
  const appSession = active && share?.source === 'app';
  const until = share?.until;
  useEffect(() => {
    if (!appSession || !until || !backgroundSupported) return;
    void (async () => {
      if ((await getItem(BG_PREF_KEY)) !== '1' || (await backgroundSharingOn())) return;
      await startBackgroundSharing(until, persistent);
    })();
  }, [appSession, until, persistent]);
  const pending = q.data?.requests.length ?? 0;
  if ((!active || !share) && pending > 0)
    return (
      <Pressable onPress={() => router.push('/location')} accessibilityRole="button" accessibilityLabel="Joylashuv so‘rovi — javob berish" style={[styles.bar, styles.ask, { paddingTop: top + 6 }]}>
        <View style={styles.row}>
          <MapPin size={16} color="#3B2600" />
          <Txt variant="caption" weight={800} color="#3B2600" style={{ flex: 1 }}>
            Joylashuv so‘rovi: «{q.data?.requestTitle ?? 'Ota-onam joylashuvimni ko‘rishiga ruxsat berish'}»{pending > 1 ? ` (${pending} ta)` : ''} — javob berish
          </Txt>
        </View>
      </Pressable>
    );
  if (!active || !share) return null;
  return (
    <Pressable onPress={() => router.push('/location')} accessibilityRole="button" accessibilityLabel="Joylashuv ulashilmoqda — boshqarish" style={[styles.bar, { paddingTop: top + 6 }]}>
      <View style={styles.row} accessibilityLiveRegion="polite">
        <Radio size={16} color="#FFFFFF" />
        <Txt variant="caption" weight={800} color="#FFFFFF" style={{ flex: 1 }}>
          Joylashuvingiz ulashilmoqda — {share.persistent ? 'siz to‘xtatmaguningizcha' : `${clock(share.until)} gacha`}
          {share.source === 'web' ? ' (saytdan)' : ''} · boshqarish
        </Txt>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: '#C62828', paddingHorizontal: 14, paddingBottom: 8 },
  ask: { backgroundColor: '#FFC94D' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
