import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
 * «Joylashuv» screen); a session of this app is sent from here while the app is open. Under the 2026-12
 * consent (only a parent stops it) the phone keeps the sharing going by itself: it takes over a session the
 * website started, starts one again after it ran out, and turns the closed-app sending back on when the phone
 * already allows it — never a session a parent paused. A parent's unanswered request is shown here too.
 */
export function ShareBanner({ top }: { top: number }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['my-location'], queryFn: () => api.get<StudentLocation>('/api/me/location'), refetchInterval: 60_000 });
  const share = q.data?.share;
  const active = Boolean(share && new Date(share.until).getTime() > Date.now());
  const controlled = q.data?.parentControlled === true;
  useShareSender(active && share?.source === 'app');
  // No session on the server (ended, paused by a parent, consent withdrawn): nothing keeps sending in the background.
  const loaded = q.isSuccess;
  useEffect(() => {
    if (loaded && !active) void stopBackgroundSharing();
  }, [loaded, active]);
  // Under parent control the phone carries the sharing: the website's session moves here, an ended one starts
  // again (the server refuses a paused one). Once per session start, and only with the phone's permission.
  const tried = useRef<string | null>(null);
  const canSend = Boolean(q.data?.sharingAllowed && q.data?.verified && !q.data?.paused);
  const needsTakeover = loaded && controlled && canSend && (!active || share?.source !== 'app');
  const marker = needsTakeover ? `${share?.startedAt ?? 'none'}:${share?.source ?? ''}` : null;
  useEffect(() => {
    if (!marker || tried.current === marker) return;
    tried.current = marker;
    void (async () => {
      const perm = await Location.getForegroundPermissionsAsync().catch(() => null);
      if (perm?.status !== 'granted') return; // the «Joylashuv» screen asks for it
      try {
        const d = await api.post<StudentLocation>('/api/me/location/share', { persistent: true, source: 'app' });
        qc.setQueryData(['my-location'], d);
      } catch {
        void qc.invalidateQueries({ queryKey: ['my-location'] });
      }
    })();
  }, [marker, qc]);
  // The session is on and closed-app sending was chosen (under parent control: whenever the phone already
  // allows «always» location), but nothing sends in the background (the phone restarted, the system stopped
  // it): it is started again without asking anything.
  const persistent = share?.persistent === true;
  const appSession = active && share?.source === 'app';
  const until = share?.until;
  useEffect(() => {
    if (!appSession || !until || !backgroundSupported) return;
    void (async () => {
      if (await backgroundSharingOn()) return;
      if (!controlled && (await getItem(BG_PREF_KEY)) !== '1') return;
      await startBackgroundSharing(until, persistent, { controlled, ask: false });
    })();
  }, [appSession, until, persistent, controlled]);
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
    <Pressable
      onPress={() => router.push('/location')}
      accessibilityRole="button"
      accessibilityLabel={controlled ? 'Joylashuv ulashilmoqda — batafsil' : 'Joylashuv ulashilmoqda — boshqarish'}
      style={[styles.bar, { paddingTop: top + 6 }]}
    >
      <View style={styles.row} accessibilityLiveRegion="polite">
        <Radio size={16} color="#FFFFFF" />
        <Txt variant="caption" weight={800} color="#FFFFFF" style={{ flex: 1 }}>
          {controlled
            ? `Joylashuvingiz ota-onangizga ulashilmoqda — doimiy, faqat ota-onangiz to‘xtatadi${share.source === 'web' ? ' (saytdan)' : ''}`
            : `Joylashuvingiz ulashilmoqda — ${share.persistent ? 'siz to‘xtatmaguningizcha' : `${clock(share.until)} gacha`}${share.source === 'web' ? ' (saytdan)' : ''} · boshqarish`}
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
