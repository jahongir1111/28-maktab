/**
 * Load test — real measurements on the machine it runs on (built API + PostgreSQL):
 *   A. many signed-in pupils using the app at once (overview, notifications, timetable, session);
 *   B. a burst: every pupil sends a request at the same moment;
 *   C. live updates: a grade for the whole class reaches every open page (Server-Sent Events).
 * Prints client-side and server-side (the server's own meter) latencies; nothing is estimated.
 *
 * Run ONLY against a throwaway database: it creates TEST-ONLY accounts («Yuklama …»).
 *   E2E_BASE, E2E_ADMIN_LOGIN, E2E_ADMIN_PASSWORD
 *   LOAD_USERS (default 60), LOAD_SECONDS (default 20), LOAD_RPS_PER_USER (default 4), E2E_OUT
 */
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.env.E2E_BASE ?? 'http://localhost:4000';
const ADMIN_LOGIN = process.env.E2E_ADMIN_LOGIN;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD;
const USERS = Number(process.env.LOAD_USERS ?? 60);
const SECONDS = Number(process.env.LOAD_SECONDS ?? 20);
const RPS_PER_USER = Number(process.env.LOAD_RPS_PER_USER ?? 4);
const OUT = process.env.E2E_OUT ?? 'e2e/shots';
if (!ADMIN_LOGIN || !ADMIN_PASSWORD) throw new Error('Set E2E_ADMIN_LOGIN and E2E_ADMIN_PASSWORD');
const PASSWORD = 'Sinov-Yulduz-2026'; // TEST-ONLY; not «login + digits» (logins here are yuklama-NNN)

const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))] : 0);
const r1 = (n) => Math.round(n * 10) / 10;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tz = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(d);

class Session {
  /** Every cookie the site sets (the session and the «known browser» one), as a browser keeps them. */
  jar = new Map();
  get cookie() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  async req(method, path, body) {
    const headers = { accept: 'application/json' };
    if (this.jar.size) headers.cookie = this.cookie;
    if (method !== 'GET') headers['x-m28-csrf'] = '1';
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const pair = c.split(';')[0] ?? '';
      const i = pair.indexOf('=');
      if (i <= 0) continue;
      if (/=;|Expires=Thu, 01 Jan 1970/.test(c)) this.jar.delete(pair.slice(0, i));
      else this.jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {}
    return { status: res.status, data };
  }
  async ok(method, path, body, expect = [200, 201]) {
    const r = await this.req(method, path, body);
    if (!expect.includes(r.status)) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.data)?.slice(0, 300)}`);
    return r.data;
  }
  async login(login, password) {
    const r = await this.req('POST', '/api/auth/login', { login, password });
    if (r.status !== 200) throw new Error(`login ${login} → ${r.status}`);
    return r.data.user;
  }
}

async function signIn(login, temporaryPassword) {
  const s = new Session();
  const user = await s.login(login, temporaryPassword);
  if (user.mustChangePassword) await s.ok('POST', '/api/auth/change-password', { currentPassword: temporaryPassword, newPassword: PASSWORD });
  return s;
}

// ── Setup (TEST-ONLY data) ──────────────────────────────────────────────────────────────────
const t0 = Date.now();
const admin = new Session();
await admin.login(ADMIN_LOGIN, ADMIN_PASSWORD);
const cls = (await admin.ok('POST', '/api/admin/classes', { name: '9-y', gradeLevel: 9 })).item;
const subj = (await admin.ok('POST', '/api/admin/subjects', { name: 'Yuklama fani' })).item;
const tRes = await admin.ok('POST', '/api/admin/users', { role: 'teacher', login: 'yuklama-ustoz', fullName: 'Yuklama O‘qituvchi' });
const teacher = await signIn('yuklama-ustoz', tRes.temporaryPassword);
const ta = (await admin.ok('POST', '/api/admin/assignments', { teacherId: tRes.user.id, classId: cls.id, subjectId: subj.id })).item;
const pupils = [];
for (let i = 1; i <= USERS; i++) {
  const n = String(i).padStart(3, '0');
  const login = `yuklama-${n}`;
  const res = await admin.ok('POST', '/api/admin/users', { role: 'student', login, fullName: `Yuklama O‘quvchi ${n}`, classId: cls.id });
  pupils.push({ id: res.user.id, login, temp: res.temporaryPassword });
}
// 20 school days of grades for the whole class (each pupil's overview has real rows to read).
for (let d = 1; d <= 20; d++) {
  const day = tz(new Date(Date.now() - d * 86_400_000));
  await teacher.ok('POST', '/api/teacher/grades', { assignmentId: ta.id, gradedOn: day, entries: pupils.map((p, k) => ({ studentId: p.id, value: 2 + ((k + d) % 4) })) });
}
const sessions = [];
for (const p of pupils) sessions.push(await signIn(p.login, p.temp));
const setupSec = r1((Date.now() - t0) / 1000);
console.log(`setup: ${USERS} o‘quvchi, 1 o‘qituvchi, ${20 * USERS} baho — ${setupSec} s`);

// ── A. Sustained use ────────────────────────────────────────────────────────────────────────
const ROUTES = ['/api/me/overview', '/api/notifications', `/api/timetable/class/${cls.id}`, '/api/auth/session'];
async function phase(label, seconds, perUserRps) {
  const lat = [];
  const byStatus = {};
  const end = Date.now() + seconds * 1000;
  const gap = 1000 / perUserRps;
  await Promise.all(
    sessions.map(async (s, k) => {
      await sleep((k * gap) / sessions.length); // spread the starts
      let i = k;
      while (Date.now() < end) {
        const started = performance.now();
        const path = ROUTES[i++ % ROUTES.length];
        let status = 0;
        try {
          status = (await s.req('GET', path)).status;
        } catch {
          status = -1;
        }
        const took = performance.now() - started;
        lat.push(took);
        byStatus[status] = (byStatus[status] ?? 0) + 1;
        if (took < gap) await sleep(gap - took);
      }
    }),
  );
  lat.sort((a, b) => a - b);
  const result = {
    label,
    users: sessions.length,
    seconds,
    requests: lat.length,
    perSecond: r1(lat.length / seconds),
    p50: r1(pct(lat, 50)),
    p95: r1(pct(lat, 95)),
    p99: r1(pct(lat, 99)),
    max: r1(pct(lat, 100)),
    byStatus,
  };
  console.log(`${label}: ${result.requests} so‘rov, ${result.perSecond}/s · p50 ${result.p50} ms · p95 ${result.p95} ms · p99 ${result.p99} ms · max ${result.max} ms · ${JSON.stringify(byStatus)}`);
  return result;
}
const sustained = await phase('A. doimiy foydalanish', SECONDS, RPS_PER_USER);

// ── B. Burst: everyone at the same moment ───────────────────────────────────────────────────
const burstLat = [];
const burstStatus = {};
for (let round = 0; round < 5; round++) {
  await Promise.all(
    sessions.map(async (s) => {
      const started = performance.now();
      const { status } = await s.req('GET', '/api/me/overview');
      burstLat.push(performance.now() - started);
      burstStatus[status] = (burstStatus[status] ?? 0) + 1;
    }),
  );
}
burstLat.sort((a, b) => a - b);
const burst = { label: 'B. bir lahzada', concurrent: sessions.length, rounds: 5, p50: r1(pct(burstLat, 50)), p95: r1(pct(burstLat, 95)), max: r1(pct(burstLat, 100)), byStatus: burstStatus };
console.log(`${burst.label}: ${sessions.length} ta parallel × 5 · p50 ${burst.p50} ms · p95 ${burst.p95} ms · max ${burst.max} ms · ${JSON.stringify(burstStatus)}`);

// ── C. Live updates to every open page ──────────────────────────────────────────────────────
const streams = await Promise.all(
  sessions.map(async (s) => {
    const ctrl = new AbortController();
    const res = await fetch(`${BASE}/api/events`, { headers: { cookie: s.cookie, accept: 'text/event-stream' }, signal: ctrl.signal });
    const st = { ready: false, gotAt: 0, ctrl, status: res.status, onNotification: null };
    if (!res.body) return st;
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return;
          buf += dec.decode(value, { stream: true });
          for (let cut = buf.indexOf('\n\n'); cut >= 0; cut = buf.indexOf('\n\n')) {
            const block = buf.slice(0, cut);
            buf = buf.slice(cut + 2);
            if (/^event: ready$/m.test(block)) st.ready = true;
            if (/^event: notification$/m.test(block)) {
              if (!st.gotAt) st.gotAt = performance.now();
              st.onNotification?.();
            }
          }
        }
      } catch {}
    })();
    return st;
  }),
);
const readyBy = Date.now() + 10_000;
while (streams.some((s) => !s.ready) && Date.now() < readyBy) await sleep(50);
const openStreams = streams.filter((s) => s.ready).length;
const sentAt = performance.now();
await teacher.ok('POST', '/api/teacher/grades', { assignmentId: ta.id, gradedOn: tz(new Date()), entries: pupils.map((p) => ({ studentId: p.id, value: 5 })) });
const postMs = performance.now() - sentAt;
const deliverBy = Date.now() + 15_000;
while (streams.some((s) => s.ready && !s.gotAt) && Date.now() < deliverBy) await sleep(20);
const delivery = streams
  .filter((s) => s.gotAt)
  .map((s) => s.gotAt - sentAt)
  .sort((a, b) => a - b);
const live = { label: 'C. jonli yangilanish', openStreams, delivered: delivery.length, postMs: r1(postMs), p50: r1(pct(delivery, 50)), p95: r1(pct(delivery, 95)), max: r1(pct(delivery, 100)) };
console.log(
  `${live.label}: ${openStreams} ochiq sahifa · ${live.delivered}/${openStreams} yetib bordi · baho saqlash ${live.postMs} ms · yetib borish p50 ${live.p50} ms · p95 ${live.p95} ms · max ${live.max} ms`,
);

// ── D. Every open page reloads its data after the grade (what the real pages do) ─────────────
// D1: all at once; D2: each page waits a random 0–2 s first (the website and the app do this).
async function herd(label, jitterMs, value) {
  const lat = [];
  const byStatus = {};
  let pending = 0;
  for (let k = 0; k < streams.length; k++) {
    const st = streams[k];
    const s = sessions[k];
    st.onNotification = () => {
      st.onNotification = null;
      pending++;
      setTimeout(async () => {
        const started = performance.now();
        const { status } = await s.req('GET', '/api/me/overview');
        lat.push(performance.now() - started);
        byStatus[status] = (byStatus[status] ?? 0) + 1;
        pending--;
      }, Math.random() * jitterMs);
    };
  }
  const day = tz(new Date(Date.now() - (value === 4 ? 21 : 22) * 86_400_000));
  await teacher.ok('POST', '/api/teacher/grades', { assignmentId: ta.id, gradedOn: day, entries: pupils.map((p) => ({ studentId: p.id, value })) });
  const by = Date.now() + 20_000;
  while ((lat.length < openStreams || pending > 0) && Date.now() < by) await sleep(20);
  lat.sort((a, b) => a - b);
  const out = { label, reloads: lat.length, p50: r1(pct(lat, 50)), p95: r1(pct(lat, 95)), max: r1(pct(lat, 100)), byStatus };
  console.log(`${label}: ${out.reloads} sahifa qayta yuklandi · p50 ${out.p50} ms · p95 ${out.p95} ms · max ${out.max} ms · ${JSON.stringify(byStatus)}`);
  return out;
}
const herdNow = await herd('D1. hammasi bir zumda', 0, 4);
const herdSpread = await herd('D2. 0–2 s ga yoyilgan', 2000, 3);
for (const s of streams) s.ctrl.abort();

// ── Server's own meter ──────────────────────────────────────────────────────────────────────
const mon = await admin.ok('GET', '/api/admin/monitoring');
const server = { requests: mon.requests, database: mon.database, memoryMb: mon.memoryMb, openErrors: mon.errors.open };
console.log(
  `server o‘lchovi: p50 ${mon.requests.p50} ms · p95 ${mon.requests.p95} ms · p99 ${mon.requests.p99} ms (oxirgi ${mon.requests.sample} javob) · baza ${mon.database.latencyMs} ms · pool ${JSON.stringify(mon.database.pool)} · xotira ${mon.memoryMb.rss} MB · ochiq xatolar ${mon.errors.open}`,
);
for (const r of mon.requests.slowest) console.log(`   ${r.route}: ${r.count} × · p50 ${r.p50} ms · p95 ${r.p95} ms`);

mkdirSync(OUT, { recursive: true });
const result = { at: new Date().toISOString(), base: BASE, users: USERS, setupSec, sustained, burst, live, herdNow, herdSpread, server };
writeFileSync(`${OUT}/load-result.json`, JSON.stringify(result, null, 2));

const bad = [];
const non2xx = (by) => Object.entries(by).filter(([k]) => !k.startsWith('2'));
if (non2xx(sustained.byStatus).length) bad.push(`A: javoblar ${JSON.stringify(sustained.byStatus)}`);
if (non2xx(burst.byStatus).length) bad.push(`B: javoblar ${JSON.stringify(burst.byStatus)}`);
if (openStreams !== USERS) bad.push(`C: ${openStreams}/${USERS} oqim ochildi`);
if (live.delivered !== openStreams) bad.push(`C: ${live.delivered}/${openStreams} yetib bordi`);
for (const h of [herdNow, herdSpread]) {
  if (h.reloads !== openStreams) bad.push(`${h.label}: ${h.reloads}/${openStreams} sahifa yangilandi`);
  if (non2xx(h.byStatus).length) bad.push(`${h.label}: javoblar ${JSON.stringify(h.byStatus)}`);
}
if (mon.errors.open) bad.push(`server: ${mon.errors.open} ta ochiq xato`);
if (bad.length) {
  console.log(`\nMUAMMOLAR:\n - ${bad.join('\n - ')}`);
  process.exit(1);
}
console.log('\nYuklama sinovi: barcha so‘rovlar 2xx, jonli yangilanish hammaga yetib bordi.');
