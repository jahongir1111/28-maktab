import { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { fetch as expoFetch } from 'expo/fetch';
import { onlineManager, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { utf8Decoder } from './aiStream';
import { authHeaders } from './api';
import { apiConfigured, apiUrl } from './config';

/** Which cached data a notification kind may have changed (only what is on screen refetches). */
const AFFECTS: [RegExp, string[][]][] = [
  [/^(grade|attendance)/, [['overview'], ['grades']]],
  [/^(homework|submission|review)/, [['overview'], ['teacher-homework']]],
  [/^announcement/, [['announcements']]],
  [/^(schedule|timetable)/, [['overview'], ['teacher-schedule']]],
  [/^premium/, [['subscription'], ['overview'], ['order']]],
  [/^location/, [['location'], ['my-location']]],
  [/^lesson\./, [['lessons'], ['lesson']]],
  [/^meeting\./, [['meetings'], ['meeting']]],
  // Made (or no longer) a class's homeroom teacher: «Hududdan chiqishlar» and meetings follow at once.
  [/^homeroom\./, [['teacher-zone-exits'], ['meetings']]],
];

const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 60_000;

/** A grade for a class reaches every open app at once: each reloads after a random 0–2 s. */
const SPREAD_MS = 2000;

export function applyLiveEvent(qc: QueryClient, event: string, data: Record<string, unknown>) {
  if (event === 'notification') {
    const kind = String(data.kind ?? '');
    setTimeout(() => {
      void qc.invalidateQueries({ queryKey: ['notifications'] });
      for (const [re, keys] of AFFECTS) if (re.test(kind)) for (const queryKey of keys) void qc.invalidateQueries({ queryKey });
    }, Math.random() * SPREAD_MS);
  } else if (event === 'location' && typeof data.studentId === 'string') {
    void qc.invalidateQueries({ queryKey: ['location', data.studentId] });
  } else if (event === 'live' && typeof data.id === 'string') {
    // A live lesson or meeting started or ended: its screen switches at once.
    const meeting = data.kind === 'meeting';
    void qc.invalidateQueries({ queryKey: [meeting ? 'meeting' : 'lesson', data.id] });
    void qc.invalidateQueries({ queryKey: [meeting ? 'meetings' : 'lessons'] });
  } else if (event === 'meeting' && typeof data.id === 'string') {
    void qc.invalidateQueries({ queryKey: ['meeting', data.id] });
    void qc.invalidateQueries({ queryKey: ['meetings'] });
  } else if (event === 'chat') {
    // A message, a read receipt or a deleted message: the list, the badge and the open conversation refresh.
    void qc.invalidateQueries({ queryKey: ['chat', 'list'] });
    void qc.invalidateQueries({ queryKey: ['chat', 'unread'] });
    if (typeof data.c === 'string') void qc.invalidateQueries({ queryKey: ['chat', 'conversation', data.c] });
  } else if (event === 'brand') {
    // The school's (or the main site's) name or logo changed: the header and the opening screen show the new one.
    void qc.invalidateQueries({ queryKey: ['public-info'] });
    void qc.invalidateQueries({ queryKey: ['me'] });
  } else if (event === 'ready') {
    // The stream is open (first time or again): this app now counts as «online» — ask the number again.
    void qc.invalidateQueries({ queryKey: ['presence'] });
  } else if (event === 'presence' && typeof data.online === 'number') {
    // «Hozir onlayn» changed: the new number (an administrator also the breakdown) — no request needed.
    const old = qc.getQueryData<Record<string, unknown>>(['presence']);
    if (old) {
      qc.setQueryData(['presence'], { ...old, ...data });
      // The platform owner's per-school list is asked again (one person).
      if (old.scope === 'platform') void qc.invalidateQueries({ queryKey: ['presence'] });
    }
  } else if (event === 'payment') {
    if (typeof data.orderId === 'string') void qc.invalidateQueries({ queryKey: ['order', data.orderId] });
    void qc.invalidateQueries({ queryKey: ['subscription'] });
  }
}

/**
 * Live updates from /api/events while the app is open and online: a new grade, a confirmed
 * payment or a child's moving point refresh the screen without pulling down. The stream is closed
 * in the background (no battery or data use) and reopened when the app comes back; on a network
 * error it retries with a growing pause (5 s → 1 min).
 */
export function useLiveEvents(enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled || !apiConfigured()) return undefined;
    let ctrl: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let wait = RETRY_MIN_MS;
    let stopped = false;

    const shouldRun = () => !stopped && AppState.currentState === 'active' && onlineManager.isOnline();

    const schedule = () => {
      if (timer || !shouldRun()) return;
      timer = setTimeout(() => {
        timer = null;
        void open();
      }, wait);
      wait = Math.min(RETRY_MAX_MS, wait * 2);
    };

    const close = () => {
      ctrl?.abort();
      ctrl = null;
      if (timer) clearTimeout(timer);
      timer = null;
    };

    const open = async () => {
      if (ctrl || !shouldRun()) return;
      const mine = new AbortController();
      ctrl = mine;
      try {
        const res = await expoFetch(`${apiUrl()}/api/events`, { headers: { ...authHeaders('GET'), Accept: 'text/event-stream' }, signal: mine.signal });
        if (!res.ok || !res.body) {
          // 401: signed out — the auth layer handles it; anything else: try again later.
          if (ctrl === mine) ctrl = null;
          if (res.status !== 401) schedule();
          return;
        }
        const reader = res.body.getReader();
        const decode = utf8Decoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decode(value);
          for (let cut = buffer.indexOf('\n\n'); cut >= 0; cut = buffer.indexOf('\n\n')) {
            const block = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            let event = 'message';
            let data = '';
            for (const line of block.split('\n')) {
              if (line.startsWith('event:')) event = line.slice(6).trim();
              else if (line.startsWith('data:')) data += line.slice(5).trim();
            }
            if (!data) continue;
            if (event === 'ready') wait = RETRY_MIN_MS;
            try {
              applyLiveEvent(qc, event, JSON.parse(data) as Record<string, unknown>);
            } catch {
              // not JSON — ignore
            }
          }
        }
      } catch {
        // aborted or the network dropped
      }
      if (ctrl === mine) ctrl = null;
      // The server ended the stream (restart, session closed) or the network dropped.
      schedule();
    };

    const sync = () => {
      if (shouldRun()) {
        if (!ctrl) {
          // Something may have changed while the stream was closed.
          void qc.invalidateQueries({ queryKey: ['notifications'] });
          void open();
        }
      } else close();
    };

    const appSub = AppState.addEventListener('change', (_s: AppStateStatus) => sync());
    const netUnsub = onlineManager.subscribe(() => sync());
    void open();
    return () => {
      stopped = true;
      appSub.remove();
      netUnsub();
      close();
    };
  }, [enabled, qc]);
}
