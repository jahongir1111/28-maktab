import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from './toast';

/** Which cached data a notification kind may have changed (react-query refetches only what is on screen). */
const AFFECTS = [
  [/^(grade|attendance)/, [['overview'], ['report'], ['student-homework']]],
  [/^(homework|submission|review)/, [['overview'], ['student-homework'], ['teacher-homework'], ['pending-reviews'], ['homework-detail']]],
  [/^announcement/, [['announcements']]],
  [/^certificate/, [['certificates']]],
  [/^(material|topic)/, [['topics'], ['topic']]],
  [/^(schedule|timetable)/, [['timetable'], ['schedule'], ['overview']]],
  [/^(premium|payment_request)/, [['subscription'], ['overview'], ['order'], ['premium-info']]],
  [/^location/, [['location'], ['my-location'], ['teacher-zone-exits']]],
  [/^lesson\./, [['lessons'], ['lesson']]],
  [/^meeting\./, [['meetings'], ['meeting']]],
  [/^broadcast\./, [['broadcasts'], ['broadcast']]],
  // Made (or no longer) a class's homeroom teacher: the class report and «Hududdan chiqishlar» follow at once.
  [/^homeroom\./, [['homeroom'], ['teacher-zone-exits'], ['meetings']]],
];

const SPREAD_MS = 2000;

/**
 * Live updates (Server-Sent Events from /api/events): new notifications, a child's moving point,
 * a payment confirmed by the payment system — the open page refreshes what changed, no reload.
 * The browser reconnects by itself; a closed session simply ends the stream.
 */
export function useLiveEvents(enabled) {
  const qc = useQueryClient();
  const toast = useToast();
  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') return undefined;
    const es = new EventSource('/api/events');
    es.addEventListener('notification', (e) => {
      let d = {};
      try {
        d = JSON.parse(e.data);
      } catch {}
      if (d.title && !window.location.pathname.startsWith('/app/notifications') && !(d.kind === 'chat.message' && window.location.pathname.startsWith('/app/chat'))) toast(`🔔 ${d.title}`);
      // One grade for a class reaches every open page at the same moment: each page reloads its
      // data after a random 0–2 s, so the server is not hit by all of them at once.
      setTimeout(() => {
        void qc.invalidateQueries({ queryKey: ['notifications'] });
        for (const [re, keys] of AFFECTS) if (re.test(String(d.kind ?? ''))) for (const queryKey of keys) void qc.invalidateQueries({ queryKey });
      }, Math.random() * SPREAD_MS);
    });
    es.addEventListener('location', (e) => {
      try {
        const d = JSON.parse(e.data);
        void qc.invalidateQueries({ queryKey: ['location', d.studentId] });
      } catch {}
    });
    // A live lesson or meeting started or ended: open pages switch at once (the meeting page joins by itself).
    es.addEventListener('live', (e) => {
      try {
        const d = JSON.parse(e.data);
        const [one, list] = d.kind === 'meeting' ? ['meeting', 'meetings'] : d.kind === 'broadcast' ? ['broadcast', 'broadcasts'] : ['lesson', 'lessons'];
        void qc.invalidateQueries({ queryKey: [one, d.id] });
        void qc.invalidateQueries({ queryKey: [list] });
        window.dispatchEvent(new CustomEvent('m28-live', { detail: d }));
      } catch {}
    });
    // Someone answered a meeting invitation: the host's list of answers refreshes.
    es.addEventListener('meeting', (e) => {
      try {
        const d = JSON.parse(e.data);
        void qc.invalidateQueries({ queryKey: ['meeting', d.id] });
        void qc.invalidateQueries({ queryKey: ['meetings'] });
      } catch {}
    });
    // A chat message, a read receipt or a deleted message: the lists, the badge and the open conversation refresh.
    // «… yozmoqda» (t) only tells the open conversation; a new message also says «received» (the sender's second tick).
    let deliveredTimer = null;
    es.addEventListener('chat', (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d.t) {
          window.dispatchEvent(new CustomEvent('m28-chat-typing', { detail: d }));
          return;
        }
        void qc.invalidateQueries({ queryKey: ['chat', 'list'] });
        void qc.invalidateQueries({ queryKey: ['chat', 'unread'] });
        if (typeof d.c === 'string') void qc.invalidateQueries({ queryKey: ['chat', 'conversation', d.c] });
        if (!d.r && !d.d) {
          clearTimeout(deliveredTimer);
          deliveredTimer = setTimeout(() => void fetch('/api/chat/delivered', { method: 'POST', headers: { 'x-m28-csrf': '1' } }).catch(() => undefined), 1200);
        }
      } catch {}
    });
    // A support ticket changed (a new message, an answer, a status, «read»): its lists, thread and badges ask again.
    es.addEventListener('support', () => void qc.invalidateQueries({ queryKey: ['support'] }));
    // The stream is open (first time or after a drop): this page now counts as «online» — ask the number again
    // (it may have been asked a moment before this page was counted, e.g. right after moving to another page).
    es.addEventListener('ready', () => {
      void qc.invalidateQueries({ queryKey: ['presence'] });
      // Back after a drop: what was written meanwhile shows up without reloading.
      void qc.invalidateQueries({ queryKey: ['support'] });
    });
    // «Hozir onlayn» changed: the new number (an administrator also the breakdown) — no request needed.
    // The platform owner's per-school list is asked again (one person).
    es.addEventListener('presence', (e) => {
      try {
        const d = JSON.parse(e.data);
        const old = qc.getQueryData(['presence']);
        if (!old) return;
        qc.setQueryData(['presence'], { ...old, ...d });
        if (old.scope === 'platform') void qc.invalidateQueries({ queryKey: ['presence'] });
      } catch {}
    });
    // The school's name or logo (or the main site's) changed: every header, the tab icon and the settings card
    // show the new one at once — the session carries the school's, /api/public/info the main site's.
    es.addEventListener('brand', () => {
      for (const queryKey of [['me'], ['public-info'], ['admin-school'], ['platform-brand'], ['platform-schools']]) void qc.invalidateQueries({ queryKey });
    });
    es.addEventListener('payment', (e) => {
      try {
        const d = JSON.parse(e.data);
        void qc.invalidateQueries({ queryKey: ['order', d.orderId] });
        void qc.invalidateQueries({ queryKey: ['subscription'] });
      } catch {}
    });
    return () => es.close();
  }, [enabled, qc, toast]);
}

/** navigator.onLine, kept up to date. */
export function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}
