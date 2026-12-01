import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import * as Location from 'expo-location';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError, errorText } from './api';
import { type BatteryReading, readBattery } from './battery';
import type { StudentLocation } from './types';

/**
 * The child's sharing session, sent from the phone while the app is open (on any screen): when they move
 * (every 15 m, at most every 10 s) and about once a minute when standing still — each time from a real GPS
 * fix, with the phone's own battery reading. With no GPS or internet nothing is sent, so the parent sees the
 * time of the last point, never an old point as live. The closed-app sending is backgroundLocation.ts.
 */
export type ShareState = {
  lastSentAt: number | null;
  accuracy: number | null;
  /** The battery reading sent with the last position (what the parents see); null: the phone gave none. */
  battery: BatteryReading | null;
  error: string | null;
  permission: 'granted' | 'denied' | 'undetermined' | null;
  services: boolean | null;
};

let state: ShareState = { lastSentAt: null, accuracy: null, battery: null, error: null, permission: null, services: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<ShareState>) => {
  state = { ...state, ...patch };
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useShareState(): ShareState {
  return useSyncExternalStore(subscribe, () => state);
}

/** Phone permission and the phone's location service (GPS) switch, for the status list. */
export async function refreshLocationStatus() {
  const [perm, services] = await Promise.all([Location.getForegroundPermissionsAsync().catch(() => null), Location.hasServicesEnabledAsync().catch(() => null)]);
  set({ permission: perm ? (perm.status as ShareState['permission']) : null, services });
}

export function useShareSender(active: boolean) {
  const qc = useQueryClient();
  const last = useRef({ at: 0 });
  useEffect(() => {
    if (!active) return undefined;
    let watch: Location.LocationSubscription | null = null;
    let beat: ReturnType<typeof setInterval> | null = null;
    let stopped = false;

    const send = async (pos: Location.LocationObject, force: boolean) => {
      const now = Date.now();
      if (!force && now - last.current.at < 10_000) return;
      last.current.at = now;
      try {
        const battery = await readBattery();
        await api.post('/api/me/location', { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? null, source: 'app', battery });
        set({ lastSentAt: now, accuracy: pos.coords.accuracy ?? null, battery, error: null });
        // The «Joylashuv» screen reads the last sent point from this query: keep it in step with what was sent.
        qc.setQueryData<StudentLocation>(['my-location'], (d) => (d ? { ...d, sharing: { source: 'app', recordedAt: new Date(now).toISOString(), live: true } } : d));
      } catch (e) {
        set({ error: errorText(e) });
        if (e instanceof ApiError && (e.code === 'sharing_off' || e.code === 'location_not_shared')) void qc.invalidateQueries({ queryKey: ['my-location'] });
      }
    };

    const start = async () => {
      await refreshLocationStatus();
      if (state.permission !== 'granted') {
        set({ error: 'Joylashuvga ruxsat berilmagan. Telefon sozlamalarida 28-Global maktab uchun joylashuvni yoqing.' });
        return;
      }
      if (state.services === false) set({ error: 'Telefonda joylashuv (GPS) o‘chiq — sozlamalardan yoqing.' });
      try {
        watch = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 10_000, distanceInterval: 15 }, (pos) => void send(pos, false));
        if (stopped) watch.remove();
      } catch (e) {
        set({ error: errorText(e) });
      }
      // Standing still: a fresh fix about once a minute keeps the parent's map honest.
      beat = setInterval(() => {
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
          .then((pos) => send(pos, true))
          .catch(() => {
            set({ error: 'GPS javob bermadi — ochiq joyga chiqing yoki GPS yoqilganini tekshiring.' });
            void refreshLocationStatus();
          });
      }, 60_000);
    };

    const stop = () => {
      watch?.remove();
      watch = null;
      if (beat) clearInterval(beat);
      beat = null;
    };

    if (AppState.currentState === 'active') void start();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        stop();
        void start();
      } else stop();
    });
    return () => {
      stopped = true;
      stop();
      sub.remove();
    };
  }, [active, qc]);
}
