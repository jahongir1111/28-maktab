import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { api } from './api';
import { readBattery } from './battery';
import { apiUrl } from './config';
import { bestFix } from './fixes';
import { getBackgroundItem, removeBackgroundItem, setBackgroundItem } from './storage';
import { PLAY_STORE } from './store';

/**
 * Sharing the location while the app is closed («Ilova yopiq bo‘lsa ham yuborish»): under the 2026-12
 * consent it is part of the sharing (only a parent stops it); under an earlier one the child turns it on for a
 * session they started. While it runs the phone itself always shows it: a «Joylashuv ulashilmoqda»
 * notification on Android (foreground service), the location sign on iOS. It stops by itself at the session's
 * end, when the server says sharing is off (a parent paused it, consent withdrawn, signed out), on
 * «To‘xtatish» (earlier consents), and on signing out. Only the last point and the phone's last battery
 * reading are kept on the server (no history).
 *
 * The web build uses backgroundLocation.web.ts (nothing runs in the background there).
 */
export const BG_TASK = 'm28-location-share';
/** The child's choice for the next sessions (kept on the phone). */
export const BG_PREF_KEY = 'm28.share.background';
/** When the current session ends (ms) — the task reads it even when the app's screens are not running. */
const UNTIL_KEY = 'm28.share.until';
/**
 * The session's own token from the server: it can only send positions of this session, until it ends. The
 * task uses it instead of the account's sign-in, so nothing that opens the account is read on a locked phone.
 */
const PUSH_KEY = 'm28.share.push';
/** The server this sharing belongs to (the task may wake with the phone locked, before the app read its settings). */
const SERVER_KEY = 'm28.share.server';
// Not in the Google Play build (lib/store.ts): there the location goes only while the app is open.
export const backgroundSupported = !PLAY_STORE;

const clock = (ms: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));

// Defined when this module is first imported (the root layout imports it), so the phone can wake the task.
TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(BG_TASK, async ({ data, error }) => {
  const until = Number((await getBackgroundItem(UNTIL_KEY)) ?? 0);
  const token = await getBackgroundItem(PUSH_KEY);
  const server = (await getBackgroundItem(SERVER_KEY)) || apiUrl();
  if (!token || !until || Date.now() > until) {
    await stopBackgroundSharing({ revoke: false });
    return;
  }
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json', 'x-m28-share-token': token, 'x-m28-csrf': '1' };
  // The phone could not take a fix (GPS switched off, no signal): the parents see that, not a stale point as live.
  if (error) {
    await fetch(`${server}/api/location/push/status`, { method: 'POST', headers, body: JSON.stringify({ gps: 'unavailable' }) }).catch(() => undefined);
    return;
  }
  const last = bestFix(data?.locations ?? []);
  if (!last) return;
  try {
    const battery = await readBattery();
    const res = await fetch(`${server}/api/location/push`, {
      method: 'POST',
      headers,
      // The fix's own time and the sending time by this phone's clock (a delayed batch is not «now»); Android's
      // fake-GPS flag (refused by the server).
      body: JSON.stringify({
        lat: last.coords.latitude,
        lng: last.coords.longitude,
        accuracy: last.coords.accuracy ?? null,
        at: Math.round(last.timestamp ?? Date.now()),
        sentAt: Date.now(),
        mocked: last.mocked === true,
        battery,
      }),
    });
    // The server ended the sharing (stopped, new session, consent withdrawn, session over): stop at once.
    if (res.status === 401 || res.status === 403 || res.status === 409) await stopBackgroundSharing({ revoke: false });
    // «O‘zim to‘xtatmagunimcha»: the server moves the session's end ahead — the phone follows it.
    else if (res.ok) {
      const body = (await res.json().catch(() => null)) as { until?: string } | null;
      const next = body?.until ? new Date(body.until).getTime() : Number.NaN;
      if (Number.isFinite(next) && next > until) await setBackgroundItem(UNTIL_KEY, String(next));
    }
  } catch {
    // No internet: nothing is sent; the next fix tries again and the parent sees the time of the last point.
  }
});

/**
 * Starts sending in the background until `untilIso` (the session's end). Asks the phone for «always»
 * location first (`ask: false` — only when already given: nothing is prompted); refused → 'denied' (the
 * session goes on while the app is open). `controlled`: only a parent stops it — the notification says so.
 */
export async function startBackgroundSharing(
  untilIso: string,
  persistent = false,
  { controlled = false, ask = true }: { controlled?: boolean; ask?: boolean } = {},
): Promise<'started' | 'denied' | 'unavailable'> {
  const until = new Date(untilIso).getTime();
  if (!backgroundSupported || !Number.isFinite(until) || until <= Date.now()) return 'unavailable';
  if (!(await TaskManager.isAvailableAsync())) return 'unavailable';
  const fg = ask ? await Location.requestForegroundPermissionsAsync() : await Location.getForegroundPermissionsAsync();
  if (fg.status !== 'granted') return 'denied';
  const bg = ask ? await Location.requestBackgroundPermissionsAsync() : await Location.getBackgroundPermissionsAsync();
  if (bg.status !== 'granted') return 'denied';
  // The session's own token (only positions, only this session) — the server refuses without an app session.
  let push: { token: string };
  try {
    push = await api.post<{ token: string; until: string }>('/api/me/location/share/background');
  } catch {
    return 'unavailable';
  }
  if (!(await setBackgroundItem(PUSH_KEY, push.token)) || !(await setBackgroundItem(UNTIL_KEY, String(until))) || !(await setBackgroundItem(SERVER_KEY, apiUrl()))) {
    await stopBackgroundSharing();
    return 'unavailable';
  }
  await Location.startLocationUpdatesAsync(BG_TASK, {
    // GPS, as with the app open: Android's «balanced» mode is Wi-Fi / cell towers — often streets or a district away.
    // A fix every minute even standing still (no distance filter), so the parents see a current point and the
    // phone's contact. Costs more battery than «balanced»; the parents see the charge level.
    accuracy: Location.Accuracy.High,
    timeInterval: 60_000,
    distanceInterval: 0,
    deferredUpdatesInterval: 60_000,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    activityType: Location.ActivityType.Other,
    foregroundService: {
      notificationTitle: 'Joylashuv ulashilmoqda',
      notificationBody: controlled
        ? 'Joylashuvingiz va telefon zaryadi ota-onangizga ko‘rinadi. Uni faqat ota-onangiz to‘xtatadi.'
        : persistent
          ? 'Ota-onangiz siz to‘xtatmaguningizcha ko‘radi. To‘xtatish: 28-Global maktab → «Joylashuv».'
          : `Ota-onangiz ${clock(until)} gacha ko‘radi. To‘xtatish: 28-Global maktab → «Joylashuv».`,
      notificationColor: '#C62828',
      killServiceOnDestroy: false,
    },
  });
  return 'started';
}

/**
 * Stops the closed-app sending and forgets its token. `revoke` (default) also tells the server, so the token
 * stops working at once; the task itself skips that (it has no sign-in — the server already refused it).
 */
export async function stopBackgroundSharing({ revoke = true }: { revoke?: boolean } = {}): Promise<void> {
  const had = await getBackgroundItem(PUSH_KEY);
  await removeBackgroundItem(PUSH_KEY);
  await removeBackgroundItem(UNTIL_KEY);
  await removeBackgroundItem(SERVER_KEY);
  try {
    if (await Location.hasStartedLocationUpdatesAsync(BG_TASK)) await Location.stopLocationUpdatesAsync(BG_TASK);
  } catch {
    /* not running */
  }
  if (revoke && had) await api.del('/api/me/location/share/background').catch(() => undefined);
}

export async function backgroundSharingOn(): Promise<boolean> {
  try {
    return await Location.hasStartedLocationUpdatesAsync(BG_TASK);
  } catch {
    return false;
  }
}
