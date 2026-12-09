/**
 * Live video WITHOUT a LiveKit server — the way the school runs it on shared hosting (Eskiz cPanel), where
 * nothing but the website itself can run: no LiveKit key, no media server, no TURN, no extra ports.
 * The host's browser records its camera and microphone in ~2-second pieces and uploads them over HTTPS; the
 * viewers' browsers download the pieces and play them back to back (web/src/components/RelayRoom.jsx,
 * packages/core/src/services/live-relay.ts). The server runs without ffmpeg, as on the hosting.
 *
 * Everything is judged by what the browsers really played — the <video>'s size, its clock and frames moving
 * over seconds, how varied the picture is, the sound's level — never by labels alone:
 *
 *   - a teacher on a computer goes on air from the lesson page (camera + microphone); the recording starts by
 *     itself; two students watch at once (one from the website, one the way the phone app opens it);
 *   - «Pauza», «Kamera» and «Mikrofon» reach the students; a parent cannot read the pieces;
 *   - the same teacher opens the lesson on a phone: the phone takes over (the computer is told), starts with the
 *     front camera, «Almashtirish» asks for the back one and back again — the students keep watching;
 *   - the end: the students are told, both recordings (computer and phone) are saved and play;
 *   - a parents' meeting: started by the homeroom teacher, the parents are notified, one parent watches on a
 *     computer (no «may I speak» question — the video is one-way), another one later watches the recording and
 *     the teacher sees that they watched it.
 *
 *   npm run build:site
 *   tsx e2e/live-relay.mts
 *
 *   E2E_DATABASE_URL  a THROWAWAY database (its name must contain "e2e"; it is wiped):
 *                     default postgres://postgres@localhost:5432/maktab28_relay_e2e
 *   PLAYWRIGHT_MODULE where Playwright is (default 'playwright'); E2E_OUT — screenshots
 *
 * Invented people, TEST-ONLY passwords.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { startFakeSms } from '../packages/core/src/testing/fake-sms.ts';
import { freePort } from '../scripts/lib/common.mjs';
import { trackRequests, waitForQuiet } from './lib/settle.mjs';

type Page = import('playwright').Page;
type BrowserContext = import('playwright').BrowserContext;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/live-relay');
const DB = process.env.E2E_DATABASE_URL ?? 'postgres://postgres@localhost:5432/maktab28_relay_e2e';
if (!/e2e/.test(new URL(DB).pathname)) throw new Error('E2E_DATABASE_URL: the database name must contain "e2e" (it is wiped)');
const ADMIN_LOGIN = 'qa-direktor';
const ADMIN_PASSWORD = 'TEST-ONLY-Relay-Direktor1';
const NEW_PASSWORD = 'TestOnly-Relay-Yangi7';
const SMS_CREDS = { email: 'test-only@example.com', password: 'test-only-eskiz-password' };
mkdirSync(OUT, { recursive: true });

const passed: string[] = [];
const problems: string[] = [];
const check = (ok: unknown, label: string, detail = '') => {
  if (ok) passed.push(label);
  else problems.push(`${label}${detail ? ` — ${detail}` : ''}`);
  console.log(`  ${ok ? '✓' : '✗'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
  return Boolean(ok);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ======================================================================== the website alone (no LiveKit, no ffmpeg)
const work = mkdtempSync(join(tmpdir(), 'm28-live-relay-'));
const apiPort = await freePort(4400);
{
  const name = new URL(DB).pathname.slice(1);
  const admin = new URL(DB);
  admin.pathname = '/postgres';
  const c = new pg.Client({ connectionString: admin.toString() });
  await c.connect();
  await c.query(`drop database if exists "${name}" with (force)`);
  await c.query(`create database "${name}"`);
  await c.end();
}
const sms = await startFakeSms(0, SMS_CREDS);
const env: Record<string, string> = {
  PATH: process.env.PATH ?? '',
  HOME: process.env.HOME ?? '',
  TZ: process.env.TZ ?? 'Asia/Tashkent',
  NODE_ENV: 'development',
  HOST: '127.0.0.1',
  PORT: String(apiPort),
  DATABASE_URL: DB,
  PUBLIC_ORIGIN: `http://localhost:${apiPort}`,
  UPLOAD_DIR: join(work, 'uploads'),
  BACKUP_HOUR: 'off',
  BACKUP_DIR: join(work, 'backups'),
  AI_ENABLED: 'off',
  ANTHROPIC_API_KEY: '',
  LOG_LEVEL: 'warn',
  ESKIZ_BASE_URL: sms.url,
  ESKIZ_EMAIL: SMS_CREDS.email,
  ESKIZ_PASSWORD: SMS_CREDS.password,
  // As on the hosting: no live-video server, no ffmpeg.
  LIVEKIT_URL: '',
  LIVEKIT_API_KEY: '',
  LIVEKIT_API_SECRET: '',
  FFMPEG_PATH: join(work, 'no-ffmpeg', 'ffmpeg'),
};
const migrate = spawnSync(process.execPath, ['packages/core/dist/scripts/migrate.js'], { cwd: ROOT, env, encoding: 'utf8' });
if (migrate.status !== 0) throw new Error(`migrations: ${migrate.stdout}${migrate.stderr}`);
const children: ChildProcess[] = [];
let serverLog = '';
const server = spawn(process.execPath, ['server/dist/index.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
children.push(server);
server.stdout?.on('data', (d) => (serverLog += d));
server.stderr?.on('data', (d) => (serverLog += d));
for (let i = 0; ; i++) {
  if (
    await fetch(`http://127.0.0.1:${apiPort}/api/health`).then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  if (server.exitCode !== null || i > 150) throw new Error(`server did not start:\n${serverLog.slice(-2000)}`);
  await sleep(200);
}
const created = spawnSync(process.execPath, ['packages/core/dist/scripts/create-admin.js', '--login', ADMIN_LOGIN, '--name', 'Rahimova Dilnoza'], {
  cwd: ROOT,
  env: { ...env, ADMIN_PASSWORD },
  encoding: 'utf8',
});
if (created.status !== 0) throw new Error(`create-admin: ${created.stdout}${created.stderr}`);
const BASE = `http://localhost:${apiPort}`;
const WEBVIEW_UA = 'Mozilla/5.0 (Linux; Android 14; SM-A155F Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36';

// ======================================================================== browsers (a fake camera and microphone)
const pwModule = process.env.PLAYWRIGHT_MODULE?.trim() || 'playwright';
const { chromium } = await import(isAbsolute(pwModule) ? pathToFileURL(pwModule).href : pwModule);
const browser = await chromium.launch({
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const contexts: BrowserContext[] = [];
const VIEW = {
  desktop: { viewport: { width: 1366, height: 860 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};
/** Requests that are expected to be refused here (a parent reading a lesson's pieces). */
const PROBE = 'x-e2e-probe';

async function newPage(kind: 'desktop' | 'phone', name: string, extra: Record<string, unknown> = {}): Promise<Page> {
  const ctx: BrowserContext = await browser.newContext({ ...VIEW[kind], locale: 'uz-UZ', ...extra });
  contexts.push(ctx);
  await ctx.addInitScript({ content: 'globalThis.__name = globalThis.__name || ((fn) => fn);' });
  // What the room asks the browser for: the cameras requested (front, back), kept for the checks.
  await ctx.addInitScript(() => {
    const w = window as unknown as { __gum: unknown[] };
    w.__gum = [];
    const md = navigator.mediaDevices;
    if (!md?.getUserMedia) return;
    const real = md.getUserMedia.bind(md);
    md.getUserMedia = (c) => {
      w.__gum.push(JSON.parse(JSON.stringify(c ?? {})));
      return real(c);
    };
  });
  const page = await ctx.newPage();
  await trackRequests(page);
  page.on('dialog', (d) => void d.accept());
  page.on('pageerror', (e) => problems.push(`[pageerror ${name}] ${e.message.slice(0, 200)} @ ${page.url()}`));
  page.on('console', (m) => {
    const text = m.text();
    if (m.type() !== 'error' || text.startsWith('Failed to load resource')) return;
    problems.push(`[console ${name}] ${text.slice(-300)}`);
  });
  page.on('response', (r) => {
    const probe = r.request().headers()[PROBE] === '1';
    // The live pieces' own signals: «the stream ended» to a viewer, «another device took over» to the old host page.
    const relaySignal = r.status() === 409 && /\/api\/live\/relay\//.test(r.url());
    if ((r.status() >= 500 || (r.status() >= 400 && !probe && !relaySignal)) && /\/api\//.test(r.url())) problems.push(`[${r.status()} ${name}] ${r.request().method()} ${r.url()}`);
  });
  return page;
}

async function call(page: Page, method: string, url: string, body?: unknown): Promise<{ status: number; data: any }> {
  return page.evaluate(
    async ({ method, url, body }) => {
      const r = await fetch(url, {
        method,
        headers: { 'content-type': 'application/json', 'x-e2e-probe': '1', ...(method !== 'GET' ? { 'x-m28-csrf': '1' } : {}) },
        body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
      });
      return { status: r.status, data: await r.json().catch(() => null) };
    },
    { method, url, body },
  );
}
async function must(page: Page, method: string, url: string, body?: unknown) {
  const r = await call(page, method, url, body);
  if (r.status >= 300) throw new Error(`${method} ${url} -> ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}
let passwordChanged = false;
async function login(page: Page, user: string, password: string) {
  passwordChanged = false;
  await page.goto(`${BASE}/login`);
  await page.fill('#login', user);
  await page.fill('#password', password);
  await page.click('form button[type=submit]');
  await page.waitForURL(/\/(app|change-password)/, { timeout: 20_000 });
  if (page.url().includes('change-password')) {
    await page.fill('#cur', password);
    await page.fill('#new', NEW_PASSWORD);
    await page.fill('#rep', NEW_PASSWORD);
    await page.click('form button[type=submit]');
    await page.waitForURL(/\/app$/, { timeout: 20_000 });
    passwordChanged = true;
  }
  await waitForQuiet(page);
}
const notes8a = async (userId: string) => {
  const c = new pg.Client({ connectionString: DB });
  await c.connect();
  try {
    return Number((await c.query("select count(*)::int as n from notifications where user_id = $1 and kind = 'broadcast.started'", [userId])).rows[0].n);
  } finally {
    await c.end();
  }
};
const seen = async (page: Page, text: string | RegExp, timeout = 15_000) =>
  page
    .getByText(text, { exact: false })
    .first()
    .waitFor({ timeout })
    .then(
      () => true,
      () => false,
    );
const gone = async (page: Page, text: string, timeout = 15_000) =>
  page
    .getByText(text, { exact: false })
    .first()
    .waitFor({ state: 'hidden', timeout })
    .then(
      () => true,
      () => false,
    );
const shot = (page: Page, name: string) => page.screenshot({ path: join(OUT, `${name}.png`) }).catch(() => undefined);

/** Signs in like the phone app (a bearer token) and opens a room the way it does: a one-time ticket, the page in its web view. */
async function openLikeApp(user: string, password: string, kind: 'lesson' | 'meeting' | 'broadcast', id: string, name: string): Promise<Page> {
  const post = async (path: string, body: unknown, token?: string) => {
    const r = await fetch(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-m28-csrf': '1', 'user-agent': WEBVIEW_UA, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    const data: any = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`${path} -> ${r.status} ${JSON.stringify(data)}`);
    return data;
  };
  const signed = await post('/api/auth/login', { login: user, password, client: 'mobile' });
  const token = signed.user.mustChangePassword ? (await post('/api/auth/change-password', { currentPassword: password, newPassword: NEW_PASSWORD }, signed.token)).token : signed.token;
  const { ticket } = await post('/api/live/ticket', { kind, id }, token);
  const page = await newPage('phone', name, { userAgent: WEBVIEW_UA });
  await page.goto(`${BASE}/live/${kind}/${id}?t=${encodeURIComponent(ticket)}`);
  return page;
}

/** Waits until the named video shows a picture. */
const pictureOf = (page: Page, label: string, timeout = 40_000) =>
  page
    .waitForFunction((label) => [...document.querySelectorAll('video')].some((v) => v.getAttribute('aria-label') === label && v.videoWidth > 0 && v.readyState >= 2), label, { timeout })
    .then(
      () => true,
      () => false,
    );

/**
 * What a viewer really plays over three seconds: the picture's size, how far its clock moved, frames shown,
 * how varied the picture is (not black), how much is buffered ahead, and — on request — the sound's level
 * (the fake microphone beeps once a second).
 */
async function playing(page: Page, label: string, withSound = false) {
  return page.evaluate(
    async ({ label, withSound }) => {
      const v = [...document.querySelectorAll('video')].find((x) => x.getAttribute('aria-label') === label);
      if (!v) return null;
      const frames = () => v.getVideoPlaybackQuality?.().totalVideoFrames ?? 0;
      let peak = -1;
      let soundTracks = 0;
      const t0 = v.currentTime;
      const f0 = frames();
      if (withSound) {
        const stream = (v as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.();
        const track = stream?.getAudioTracks()[0];
        soundTracks = stream?.getAudioTracks().length ?? 0;
        if (track) {
          const ctx = new AudioContext();
          await ctx.resume().catch(() => undefined);
          const an = ctx.createAnalyser();
          an.fftSize = 2048;
          ctx.createMediaStreamSource(new MediaStream([track])).connect(an);
          const buf = new Float32Array(an.fftSize);
          peak = 0;
          const until = performance.now() + 3000;
          while (performance.now() < until) {
            an.getFloatTimeDomainData(buf);
            for (const x of buf) peak = Math.max(peak, Math.abs(x));
            await new Promise((r) => setTimeout(r, 40));
          }
          await ctx.close().catch(() => undefined);
        }
      } else await new Promise((r) => setTimeout(r, 3000));
      let spread = 0;
      if (v.videoWidth) {
        const c = document.createElement('canvas');
        c.width = 64;
        c.height = 36;
        const g = c.getContext('2d');
        g?.drawImage(v, 0, 0, 64, 36);
        const d = g?.getImageData(0, 0, 64, 36).data ?? new Uint8ClampedArray();
        let lo = 255;
        let hi = 0;
        for (let i = 0; i < d.length; i += 4) {
          const y = (d[i]! + d[i + 1]! + d[i + 2]!) / 3;
          lo = Math.min(lo, y);
          hi = Math.max(hi, y);
        }
        spread = Math.round(hi - lo);
      }
      return {
        width: v.videoWidth,
        height: v.videoHeight,
        clockMoved: Math.round((v.currentTime - t0) * 10) / 10,
        framesShown: frames() - f0,
        spread,
        aheadSec: v.buffered.length ? Math.round((v.buffered.end(v.buffered.length - 1) - v.currentTime) * 10) / 10 : 0,
        mse: v.src.startsWith('blob:'),
        soundTracks,
        peak: Math.round(peak * 1000) / 1000,
        muted: v.muted,
      };
    },
    { label, withSound },
  );
}
const moving = (p: Awaited<ReturnType<typeof playing>>) => Boolean(p && p.width >= 160 && p.clockMoved >= 1.5 && p.framesShown >= 20);
const schoolClock = (ms: number) => {
  const d = new Date(Date.now() + ms);
  return {
    date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(d),
    time: new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d),
  };
};
async function verifyPhone(page: Page, phone: string) {
  await must(page, 'POST', '/api/me/verification/send', { phone });
  for (let i = 0; i < 50; i++) {
    const code = sms.lastCode(phone);
    if (code) {
      await must(page, 'POST', '/api/me/verification/confirm', { code });
      return;
    }
    await sleep(100);
  }
  throw new Error(`no SMS code for ${phone}`);
}
/** The facing of the last camera the page asked for. */
async function askedFacing(page: Page) {
  const all = (await page.evaluate(() => (window as unknown as { __gum: unknown[] }).__gum)) as Array<{ video?: { facingMode?: unknown } | boolean } | null>;
  const video = all.map((c) => c?.video).filter((v): v is { facingMode?: unknown } => typeof v === 'object' && v !== null);
  const f = video.at(-1)?.facingMode as string | { exact?: string; ideal?: string } | undefined;
  return (typeof f === 'object' && f ? (f.exact ?? f.ideal) : f) ?? null;
}
async function readyRecordings(page: Page, url: string, count: number) {
  let items: any[] = [];
  for (let i = 0; i < 90; i++) {
    items = (await must(page, 'GET', url)).items ?? [];
    if (items.filter((r) => r.status === 'ready').length >= count) break;
    await sleep(1000);
  }
  return items;
}
/** Plays a saved recording's file in a <video> on the page: its length and that the picture moves. */
async function playsFile(page: Page, src: string) {
  return page.evaluate(async (src) => {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.src = src;
    document.body.append(v);
    const meta = await new Promise<boolean>((r) => {
      v.onloadeddata = () => r(true);
      v.onerror = () => r(false);
      setTimeout(() => r(false), 15_000);
    });
    if (!meta) return { ok: false, error: v.error?.code ?? null };
    await v.play().catch(() => undefined);
    const t0 = v.currentTime;
    await new Promise((r) => setTimeout(r, 2500));
    const out = { ok: true, width: v.videoWidth, height: v.videoHeight, moved: Math.round((v.currentTime - t0) * 10) / 10 };
    v.remove();
    return out;
  }, src);
}

let exitCode = 1;
try {
  // ====================================================================== the school
  const admin = await newPage('desktop', 'admin');
  await login(admin, ADMIN_LOGIN, ADMIN_PASSWORD);
  const adminPassword = passwordChanged ? NEW_PASSWORD : ADMIN_PASSWORD;
  const status = await must(admin, 'GET', '/api/live/status');
  check(
    status.configured === true && status.mode === 'relay' && !status.message,
    'no LiveKit settings: live video is available through the website itself (mode «relay»), nothing to configure',
    JSON.stringify(status),
  );
  const recSettings = (await must(admin, 'GET', '/api/admin/settings/recordings')).live;
  check(recSettings?.state === 'relay', 'administrator: «Jonli efir» — «sayt orqali ishlaydi», not «sozlanmagan»', JSON.stringify(recSettings));
  const cls = (await must(admin, 'POST', '/api/admin/classes', { name: '9-B', gradeLevel: 9 })).item;
  const subj = (await must(admin, 'POST', '/api/admin/subjects', { name: 'Biologiya' })).item;
  const teacher = await must(admin, 'POST', '/api/admin/users', { role: 'teacher', login: 'rl-teacher', fullName: 'Nazarova Shahlo' });
  const s1 = await must(admin, 'POST', '/api/admin/users', { role: 'student', login: 'rl-student1', fullName: 'Qodirov Jasur', classId: cls.id });
  const s2 = await must(admin, 'POST', '/api/admin/users', { role: 'student', login: 'rl-student2', fullName: 'Ergasheva Madina', classId: cls.id });
  const p1 = await must(admin, 'POST', '/api/admin/users', { role: 'parent', login: 'rl-parent1', fullName: 'Qodirova Feruza' });
  const p2 = await must(admin, 'POST', '/api/admin/users', { role: 'parent', login: 'rl-parent2', fullName: 'Ergashev Anvar' });
  // Someone of the same school outside the lesson: a student of another class.
  const otherCls = (await must(admin, 'POST', '/api/admin/classes', { name: '8-A', gradeLevel: 8 })).item;
  const s3 = await must(admin, 'POST', '/api/admin/users', { role: 'student', login: 'rl-student3', fullName: 'Rahimov Otabek', classId: otherCls.id });
  await must(admin, 'POST', '/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id });
  await must(admin, 'PATCH', `/api/admin/classes/${cls.id}`, { homeroomTeacherId: teacher.user.id });
  const people: Record<string, Page> = {};
  for (const [who, acc, phone] of [
    ['s1', s1, '998902220001'],
    ['s2', s2, '998902220002'],
    ['p1', p1, '998902220003'],
    ['p2', p2, '998902220004'],
  ] as const) {
    const page = await newPage('desktop', `${who}-site`);
    await login(page, acc.user.login, acc.temporaryPassword);
    await verifyPhone(page, phone);
    people[who] = page;
  }
  for (const [parent, child] of [
    ['p1', s1],
    ['p2', s2],
  ] as const) {
    const { code } = await must(admin, 'POST', `/api/admin/students/${child.user.id}/parent-code`);
    await must(people[parent]!, 'POST', '/api/parent/link', { code });
  }
  check(true, 'administrator: 9-B, a biology teacher (homeroom), two students and their parents (verified, linked)');

  // ====================================================================== a live lesson from a computer
  const tch = await newPage('desktop', 'teacher', { permissions: ['camera', 'microphone'] });
  await login(tch, 'rl-teacher', teacher.temporaryPassword);
  const assignment = (await must(tch, 'GET', '/api/teacher/assignments')).items[0];
  const soon = schoolClock(2 * 60_000);
  const lesson = await must(tch, 'POST', '/api/lessons', {
    assignmentId: assignment.id,
    title: 'Hujayra tuzilishi — jonli dars',
    topic: 'Hujayra',
    date: soon.date,
    time: soon.time,
    durationMin: 45,
    liveMode: 'platform',
    notifyParents: false,
  });
  await tch.goto(`${BASE}/app/lessons/${lesson.id}`);
  await waitForQuiet(tch);
  check((await tch.getByRole('button', { name: 'Ulanishni tekshirish' }).count()) === 0, 'teacher: no «Ulanishni tekshirish» (a LiveKit test) in relay mode');
  const startedAt = Date.now();
  await tch.locator('.lesson-stage-empty').getByRole('button', { name: 'Efirni boshlash' }).click();
  const hostCam = 'Kamerangiz (efirda)';
  check(await pictureOf(tch, hostCam), 'teacher (computer): on air from the lesson page — the webcam’s picture is in the room');
  const asked0 = await askedFacing(tch);
  check(asked0 === 'user', 'teacher (computer): the camera is asked as the front one (facingMode «user»; a webcam takes it as is)', String(asked0));
  check(await seen(tch, 'sizni bir necha soniya kechikish bilan ko‘radi', 20_000), 'teacher: the first pieces reached the server («Efirda: o‘quvchilar sizni … ko‘radi»)');
  check(await seen(tch, 'Yozilmoqda', 20_000), 'teacher: the recording started by itself with the stream («Yozilmoqda 00:0x»)');
  await shot(tch, 'teacher-on-air-desktop');

  // Two students at once: the phone app (a ticket, the room page) and the website's lesson page.
  const viewerCam = 'Ustoz kamerasi';
  const s1App = await openLikeApp('rl-student1', NEW_PASSWORD, 'lesson', lesson.id, 's1-app');
  check(await pictureOf(s1App, viewerCam), `student 1 (phone app): the teacher’s picture arrives (${Math.round((Date.now() - startedAt) / 1000)} s after «Efirni boshlash»)`);
  const s2Page = people.s2!;
  await s2Page.goto(`${BASE}/app/lessons/${lesson.id}`);
  await waitForQuiet(s2Page);
  const enter = s2Page.getByRole('button', { name: 'Jonli darsga kirish' });
  if (await enter.isVisible().catch(() => false)) await enter.click();
  check(await pictureOf(s2Page, viewerCam), 'student 2 (website): the lesson page opens the stream with the teacher’s picture');
  const a = await playing(s1App, viewerCam);
  check(moving(a), `student 1 (phone): the video plays — ${a?.width}×${a?.height}, clock +${a?.clockMoved} s, ${a?.framesShown} frames in 3 s`, JSON.stringify(a));
  check((a?.spread ?? 0) >= 30, `student 1: a real picture, not a black one (brightness spread ${a?.spread})`, JSON.stringify(a));
  check(Boolean(a?.mse) && (a?.aheadSec ?? 99) < 8, `student 1: pieces joined into one stream (MediaSource), ${a?.aheadSec} s buffered ahead — near live`, JSON.stringify(a));
  await s2Page.getByRole('button', { name: 'Ovozni yoqish' }).click();
  const b = await playing(s2Page, viewerCam, true);
  check(moving(b), `student 2 (website): the video plays at the same time — clock +${b?.clockMoved} s, ${b?.framesShown} frames`, JSON.stringify(b));
  check((b?.soundTracks ?? 0) >= 1 && (b?.peak ?? 0) > 0.01, `student 2: «Ovozni yoqish» — the teacher’s voice is heard (audio track, peak level ${b?.peak})`, JSON.stringify(b));
  check(await seen(s1App, 'Yozib olinmoqda', 15_000), 'students see «Yozib olinmoqda» while the teacher records');
  await shot(s1App, 'student-app-phone');
  await shot(s2Page, 'student-website');

  // A parent (not the class's student) cannot read the lesson's pieces; a stranger to the school neither.
  const parentTry = await people.p1!.evaluate(async (u) => (await fetch(u, { headers: { 'x-e2e-probe': '1' } })).status, `/api/live/relay/lesson/${lesson.id}/0`);
  check(parentTry === 403, `a parent cannot read the lesson's video pieces (${parentTry})`);

  // «Pauza», «Kamera», «Mikrofon».
  await tch.getByRole('button', { name: 'Efirni vaqtincha to‘xtatish' }).click();
  check(await seen(s1App, 'Tanaffus — efir tez orada davom etadi', 15_000), 'teacher: «Pauza» → the students see «Tanaffus — efir tez orada davom etadi»');
  await tch.getByRole('button', { name: 'Efirni davom ettirish' }).click();
  check(await gone(s1App, 'Tanaffus — efir tez orada davom etadi', 15_000), 'teacher: «Davom ettirish» → the stream goes on');
  await tch.getByRole('button', { name: 'Kamerani o‘chirish' }).click();
  check(await seen(s2Page, 'Ustoz kamerasi o‘chiq', 15_000), 'teacher: camera off → «Ustoz kamerasi o‘chiq — ovoz eshitiladi»');
  await tch.getByRole('button', { name: 'Kamerani yoqish' }).click();
  check(await gone(s2Page, 'Ustoz kamerasi o‘chiq', 15_000), 'teacher: camera on → the picture is back');
  const back = await playing(s2Page, viewerCam);
  check(moving(back) && (back?.spread ?? 0) >= 30, `student 2: the camera’s picture plays again (spread ${back?.spread})`, JSON.stringify(back));
  await tch.getByRole('button', { name: 'Mikrofonni o‘chirish' }).click();
  check((await tch.getByRole('button', { name: 'Mikrofonni yoqish' }).count()) === 1, 'teacher: «Mikrofon» turns off and offers to turn it on');
  await tch.getByRole('button', { name: 'Mikrofonni yoqish' }).click();

  // ====================================================================== the same teacher on a phone: takes over, front ↔ back camera
  const tchPhone = await newPage('phone', 'teacher-phone', { permissions: ['camera', 'microphone'] });
  await login(tchPhone, 'rl-teacher', NEW_PASSWORD);
  await tchPhone.goto(`${BASE}/live/lesson/${lesson.id}`);
  check(await pictureOf(tchPhone, hostCam), 'teacher (phone browser): the room opens with the phone’s camera');
  check((await askedFacing(tchPhone)) === 'user', 'phone: starts with the FRONT camera (facingMode «user»)', String(await askedFacing(tchPhone)));
  check(await seen(tch, 'Efir boshqa oynada yoki qurilmada davom etmoqda', 20_000), 'computer: told that the stream went on from another device — it stops sending (no two streams in turn)');
  const toBack = tchPhone.getByRole('button', { name: 'Orqa kameraga o‘tish' });
  check(
    await toBack.waitFor({ timeout: 10_000 }).then(
      () => true,
      () => false,
    ),
    'phone: «Almashtirish» is offered (to the back camera)',
  );
  await toBack.click();
  const toFront = tchPhone.getByRole('button', { name: 'Old kameraga o‘tish' });
  await toFront.waitFor({ timeout: 15_000 }).catch(() => undefined);
  check((await askedFacing(tchPhone)) === 'environment', 'phone: «Almashtirish» → the BACK camera is asked (facingMode «environment»)', String(await askedFacing(tchPhone)));
  check(await pictureOf(tchPhone, hostCam), 'phone: the teacher still sees their own picture after the switch');
  await sleep(5000);
  const afterSwitch = await playing(s1App, viewerCam);
  check(moving(afterSwitch), `student 1: the stream keeps playing after the phone took over and switched cameras (clock +${afterSwitch?.clockMoved} s)`, JSON.stringify(afterSwitch));
  await toFront.click();
  await toBack.waitFor({ timeout: 15_000 }).catch(() => undefined);
  check((await askedFacing(tchPhone)) === 'user', 'phone: «Almashtirish» again → the FRONT camera', String(await askedFacing(tchPhone)));
  await shot(tchPhone, 'teacher-phone-on-air');

  // The end, from the phone.
  await tchPhone.getByRole('button', { name: 'Efirni tugatish' }).click();
  check(await seen(s1App, /Efir tugadi|Efir tugagan/, 30_000), 'teacher ends the stream → the phone app says it has ended');
  check(await seen(s2Page, /Efir tugadi|Efir tugagan/, 30_000), '… and the website’s lesson page too');
  const lessonRecs = await readyRecordings(tch, `/api/lessons/${lesson.id}/recordings`, 2);
  const ready = lessonRecs.filter((r) => r.status === 'ready');
  check(
    ready.length >= 2,
    `recordings: both parts (computer, then phone) saved and ready without ffmpeg (${ready.map((r) => `${r.durationSec}s`).join(', ')})`,
    JSON.stringify(lessonRecs).slice(0, 400),
  );
  const firstRec = ready[0];
  if (firstRec) {
    const watch = await playsFile(people.s1!, `/api/recordings/${firstRec.id}/file`);
    check(watch.ok && (watch.width ?? 0) >= 160 && (watch.moved ?? 0) >= 1, `student 1 plays the lesson recording (${watch.width}×${watch.height}, +${watch.moved} s)`, JSON.stringify(watch));
  }
  const parentRec = firstRec ? await people.p1!.evaluate(async (u) => (await fetch(u, { headers: { 'x-e2e-probe': '1', range: 'bytes=0-99' } })).status, `/api/recordings/${firstRec.id}/file`) : 0;
  check(parentRec === 206 || parentRec === 200, `a student’s parent may watch the lesson recording in the free days (${parentRec})`);
  const s3Page = await newPage('desktop', 's3-site');
  await login(s3Page, 'rl-student3', s3.temporaryPassword);
  const strangerRec = firstRec ? await s3Page.evaluate(async (u) => (await fetch(u, { headers: { 'x-e2e-probe': '1' } })).status, `/api/recordings/${firstRec.id}/file`) : 0;
  check(strangerRec === 403 || strangerRec === 404, `the server refuses the recording to a student of another class (${strangerRec})`);
  const listed = (await must(people.s1!, 'GET', `/api/lessons/${lesson.id}/recordings`)).items ?? [];
  check(
    listed.some((r: any) => r.durationSec > 0 && r.height === 720),
    `the recordings list shows length and quality without ffmpeg (${listed.map((r: any) => `${r.durationSec}s ${r.height}p`).join(', ')})`,
    JSON.stringify(listed).slice(0, 300),
  );

  // ====================================================================== a parents' meeting
  const at = schoolClock(3 * 60_000);
  const meeting = await must(tch, 'POST', '/api/meetings', { classId: cls.id, date: at.date, time: at.time, durationMin: 30, topic: 'Choraklik natijalar', recordingPlanned: true });
  check(meeting.invited === 2, 'homeroom teacher: a parents’ meeting for 9-B — both linked parents invited, recording announced', JSON.stringify(meeting));
  await must(tch, 'POST', `/api/meetings/${meeting.id}/start`);
  let notified = false;
  for (let i = 0; i < 20 && !notified; i++) {
    const list = (await must(people.p1!, 'GET', '/api/notifications')).items ?? [];
    notified = list.some((n: any) => /majlisi boshlandi/i.test(n.title ?? ''));
    if (!notified) await sleep(500);
  }
  check(notified, 'parent 1: notified — «Ota-onalar majlisi boshlandi»');
  const tchM = await newPage('desktop', 'teacher-meeting', { permissions: ['camera', 'microphone'] });
  await login(tchM, 'rl-teacher', NEW_PASSWORD);
  await tchM.goto(`${BASE}/live/meeting/${meeting.id}`);
  check(await pictureOf(tchM, hostCam), 'host: the meeting room opens with the camera');
  check(await seen(tchM, 'Yozilmoqda', 25_000), 'host: the announced meeting is recorded from the start');
  const p1Page = people.p1!;
  await p1Page.goto(`${BASE}/app/meetings/${meeting.id}`);
  await waitForQuiet(p1Page);
  await p1Page.getByRole('button', { name: 'Majlisga qo‘shilish' }).click();
  check((await p1Page.getByRole('button', { name: /Roziman/ }).count()) === 0, 'parent 1: no «may I speak» question — in this mode parents watch and listen');
  const meetingCam = 'Majlis videosi';
  check(await pictureOf(p1Page, meetingCam), 'parent 1 (computer): the meeting’s picture arrives');
  await p1Page.getByRole('button', { name: 'Ovozni yoqish' }).click();
  const m1 = await playing(p1Page, meetingCam, true);
  check(moving(m1) && (m1?.peak ?? 0) > 0.01, `parent 1: video (${m1?.width}×${m1?.height}, +${m1?.clockMoved} s) and voice (peak ${m1?.peak})`, JSON.stringify(m1));
  await shot(p1Page, 'meeting-parent-desktop');
  await sleep(6000);
  await tchM.getByRole('button', { name: 'Majlisni tugatish' }).click();
  check(await seen(p1Page, /Efir tugadi|Majlis tugagan/, 30_000), 'host ends the meeting → parent 1 is told');
  // The meeting page lists its recordings with the meeting.
  let mRecs: any[] = [];
  let mReady: any = null;
  for (let i = 0; i < 90 && !mReady; i++) {
    mRecs = (await must(tchM, 'GET', `/api/meetings/${meeting.id}`)).recordings ?? [];
    mReady = mRecs.find((r) => r.status === 'ready');
    if (!mReady) await sleep(1000);
  }
  check(Boolean(mReady), `meeting recording saved and ready (${mReady?.durationSec ?? '?'} s)`, JSON.stringify(mRecs).slice(0, 300));

  // Parent 2 did not attend: watches the recording later from the meeting page; the teacher sees it.
  if (mReady) {
    const p2Page = people.p2!;
    await p2Page.goto(`${BASE}/app/meetings/${meeting.id}`);
    await waitForQuiet(p2Page);
    const playBtn = p2Page.getByRole('button', { name: 'Ijro etish' }).first();
    check(
      await playBtn.waitFor({ timeout: 15_000 }).then(
        () => true,
        () => false,
      ),
      'parent 2 (absent): the meeting page offers the recording in its player',
    );
    await playBtn.click();
    const played = await p2Page
      .waitForFunction(() => [...document.querySelectorAll('video')].some((v) => v.currentTime > 2), null, { timeout: 30_000 })
      .then(
        () => true,
        () => false,
      );
    check(played, 'parent 2: the recording plays');
    await sleep(16_000);
    let watched: any[] = [];
    for (let i = 0; i < 20; i++) {
      watched = (await must(tchM, 'GET', `/api/recordings/${mReady.id}/views`)).items ?? [];
      if (watched.some((w) => w.userId === p2.user.id)) break;
      await sleep(1000);
    }
    check(
      watched.some((w) => w.userId === p2.user.id),
      'teacher: «Yozuvni ko‘rganlar» — parent 2 is listed as having watched',
      JSON.stringify(watched).slice(0, 300),
    );
  }

  // ====================================================================== the administration's broadcast, from a phone, for 9-B
  const adminPhone = await newPage('phone', 'admin-phone', { permissions: ['camera', 'microphone'] });
  await login(adminPhone, ADMIN_LOGIN, adminPassword);
  await adminPhone.goto(`${BASE}/app/broadcasts`);
  await waitForQuiet(adminPhone);
  await adminPhone.getByLabel('Efir mavzusi').fill('Direktor murojaati');
  await adminPhone.getByLabel('Tanlangan sinflar').check();
  await adminPhone.getByRole('button', { name: '9-B', exact: true }).click();
  await adminPhone.getByLabel('Ota-onalar').check();
  await adminPhone.getByRole('button', { name: 'Efirga chiqish' }).click();
  await adminPhone.waitForURL(/\/live\/broadcast\//, { timeout: 20_000 });
  const broadcastId = adminPhone.url().split('/').pop()!.split('?')[0]!;
  check(await pictureOf(adminPhone, hostCam), 'administrator (phone): «Maktab efiri» → on air for 9-B with the phone’s camera');
  check((await askedFacing(adminPhone)) === 'user', 'administrator’s phone: the FRONT camera first', String(await askedFacing(adminPhone)));
  await adminPhone.getByRole('button', { name: 'Orqa kameraga o‘tish' }).click();
  await adminPhone
    .getByRole('button', { name: 'Old kameraga o‘tish' })
    .waitFor({ timeout: 15_000 })
    .catch(() => undefined);
  check((await askedFacing(adminPhone)) === 'environment', 'administrator’s phone: «Almashtirish» → the BACK camera', String(await askedFacing(adminPhone)));
  // A 9-B student: the banner on any page, then the stream.
  const s1b = people.s1!;
  await s1b.goto(`${BASE}/app`);
  check(await seen(s1b, 'Direktor murojaati', 20_000), 'student (9-B): «Maktab efiri: Direktor murojaati» appears on their pages');
  await s1b.locator('.content-banner').getByRole('link', { name: 'Ko‘rish' }).click();
  const bcCam = 'Efir videosi';
  check(await pictureOf(s1b, bcCam), 'student (9-B): the administrator’s picture arrives');
  const bc1 = await playing(s1b, bcCam);
  check(moving(bc1), `student: the broadcast plays (clock +${bc1?.clockMoved} s, ${bc1?.framesShown} frames)`, JSON.stringify(bc1));
  // A 9-B parent, the way the phone app opens it.
  const p1App = await openLikeApp('rl-parent1', NEW_PASSWORD, 'broadcast', broadcastId, 'p1-app');
  check(await pictureOf(p1App, bcCam), 'parent (9-B, phone app): the broadcast arrives');
  // A student of another class sees nothing of it.
  const s3list = await must(s3Page, 'GET', '/api/broadcasts');
  const s3one = await call(s3Page, 'GET', `/api/broadcasts/${broadcastId}`);
  check(s3list.items.length === 0 && s3one.status === 404, `a student of 8-A: neither listed nor reachable (${s3one.status})`);
  check((await notes8a(s3.user.id)) === 0, 'a student of 8-A got no notification about it');
  await sleep(10_000);
  await shot(adminPhone, 'broadcast-admin-phone');
  await adminPhone.getByRole('button', { name: 'Efirni tugatish' }).click();
  check(await seen(s1b, /Efir tugadi|Efir tugagan/, 30_000), 'the administrator ends it → the student is told');
  let bcRec: any = null;
  for (let i = 0; i < 90 && !bcRec; i++) {
    bcRec = ((await must(s1b, 'GET', `/api/broadcasts/${broadcastId}`)).recordings ?? []).find((r: any) => r.status === 'ready');
    if (!bcRec) await sleep(1000);
  }
  check(Boolean(bcRec), `the broadcast's recording is ready for its audience (${bcRec?.durationSec ?? '?'} s)`);
  if (bcRec) {
    const w = await playsFile(s1b, `/api/recordings/${bcRec.id}/file`);
    check(w.ok && (w.moved ?? 0) >= 1, `student plays the broadcast's recording (${w.width}×${w.height})`, JSON.stringify(w));
  }
  const seenBy = (await must(admin, 'GET', `/api/broadcasts/${broadcastId}/attendance`)).items ?? [];
  check(
    [s1.user.id, p1.user.id].every((u) => seenBy.some((x: any) => x.userId === u)),
    `administrator: «Efirni ko‘rganlar» — the student and the parent (${seenBy.map((x: any) => x.fullName).join(', ')})`,
  );
  exitCode = problems.length ? 1 : 0;
} catch (err) {
  problems.push(`stopped: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
} finally {
  console.log(`\n${passed.length} passed, ${problems.length} problem(s)`);
  for (const p of problems) console.log(`  ✗ ${p}`);
  if (problems.length) console.log(`--- server log (last lines)\n${serverLog.slice(-2500)}`);
  for (const ctx of contexts) await ctx.close().catch(() => undefined);
  await browser.close().catch(() => undefined);
  for (const child of children) child.kill('SIGTERM');
  await Promise.all(children.map((c) => (c.exitCode !== null || c.signalCode !== null ? null : new Promise((r) => c.once('exit', r)))));
  await sms.close();
  try {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    // a temporary folder, removed by the system later
  }
  process.exit(exitCode);
}
