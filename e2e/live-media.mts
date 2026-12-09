/**
 * Live video for real — the way a school runs it with `npm run telefon` before it has its own server:
 *
 *   - LiveKit, the official program and the very settings `npm run telefon` uses (scripts/lib/livekit.mjs:
 *     downloaded once and checked by SHA-256, a key made for this run, listening on the Wi-Fi address);
 *   - the website in development mode, open to the network, serving the built site (web/dist);
 *   - Chromium with a fake camera and microphone.
 *
 * A teacher on this computer (localhost) goes on air with the camera and the microphone. One student opens the
 * room the way the phone app does — a one-time ticket, the page at the Wi-Fi address over plain http (not a
 * secure page) — another one from the website. Then a parents' meeting: a parent on a computer speaks, another
 * one opens it from the phone app. Everything is judged by what the browsers really received — WebRTC
 * statistics (decoded video frames, audio packets and energy) and the picture itself — never by labels.
 *
 *   npm run build
 *   tsx e2e/live-media.mts
 *
 *   E2E_DATABASE_URL  a THROWAWAY database (its name must contain "e2e"; it is wiped):
 *                     default postgres://postgres@localhost:5432/maktab28_livemedia_e2e
 *   E2E_LAN_IP        the address phones would use (default: this computer's, chosen as npm run telefon does)
 *   E2E_PHONE_HOST    instead of that address, a name pointed at this computer inside the browser (e.g. telefon.test),
 *                     with LiveKit on 127.0.0.1: for machines whose browser may not open WebSocket connections to
 *                     their own network address (a sandbox). The phone's page is still plain http and not a secure
 *                     page; signalling and media go over the loopback instead of the Wi-Fi address.
 *   PLAYWRIGHT_MODULE where Playwright is (default 'playwright'); E2E_OUT — screenshots
 *
 * Invented people, TEST-ONLY passwords; the LiveKit key and secret exist only for this run and are never printed.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { startFakeSms } from '../packages/core/src/testing/fake-sms.ts';
// The launcher’s own helpers (scripts/lib): the same address choice and LiveKit as npm run telefon.
import { freePort, freeUdpPort, lanIp } from '../scripts/lib/common.mjs';
import { ensureLivekit, LIVEKIT_VERSION, livekitApiWorks, livekitConfig, newLivekitKeys } from '../scripts/lib/livekit.mjs';
import { trackRequests, waitForQuiet } from './lib/settle.mjs';

type Page = import('playwright').Page;
type BrowserContext = import('playwright').BrowserContext;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/live-media');
const DB = process.env.E2E_DATABASE_URL ?? 'postgres://postgres@localhost:5432/maktab28_livemedia_e2e';
if (!/e2e/.test(new URL(DB).pathname)) throw new Error('E2E_DATABASE_URL: the database name must contain "e2e" (it is wiped)');
const ADMIN_LOGIN = 'qa-direktor';
const ADMIN_PASSWORD = 'TEST-ONLY-LiveMedia-Direktor1';
const NEW_PASSWORD = 'TestOnly-LiveMedia-Yangi7';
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

// ======================================================================== the computer: LiveKit, website
const PHONE_HOST = process.env.E2E_PHONE_HOST?.trim() || null;
const LAN = PHONE_HOST ? null : process.env.E2E_LAN_IP?.trim() || lanIp();
const PHONE_ADDR = PHONE_HOST ?? LAN;
if (!PHONE_ADDR) throw new Error('No network address for phones (E2E_LAN_IP or E2E_PHONE_HOST): the test needs one, as npm run telefon does');
console.log(`LiveKit ${LIVEKIT_VERSION}, phones' address ${PHONE_ADDR}${PHONE_HOST ? ' (a name for this computer, media over loopback)' : ''}`);
const program = await ensureLivekit({ onProgress: (t: string) => console.log(`  ${t}`) });
const work = mkdtempSync(join(tmpdir(), 'm28-live-media-'));
const apiPort = await freePort(4300);
const lkPort = await freePort(7880);
const lkTcp = await freePort(7881, '0.0.0.0', [lkPort]);
const lkUdp = await freeUdpPort(7882);
const { key, secret } = newLivekitKeys();
writeFileSync(join(work, 'livekit.yaml'), livekitConfig({ port: lkPort, tcpPort: lkTcp, udpPort: lkUdp, lanIp: LAN, key, secret, webhookUrl: `http://127.0.0.1:${apiPort}/hooks/livekit` }), {
  mode: 0o600,
});

const children: ChildProcess[] = [];
let livekitLog = '';
const livekit = spawn(program.path, ['--config', join(work, 'livekit.yaml')], { stdio: ['ignore', 'pipe', 'pipe'] });
children.push(livekit);
livekit.stdout?.on('data', (d) => (livekitLog += d));
livekit.stderr?.on('data', (d) => (livekitLog += d));
for (let i = 0; i < 100; i++) {
  if (
    await fetch(`http://127.0.0.1:${lkPort}/`).then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  if (livekit.exitCode !== null) throw new Error(`LiveKit did not start:\n${livekitLog.slice(-1500)}`);
  await sleep(200);
}
check(await livekitApiWorks(`http://127.0.0.1:${lkPort}`, key, secret), `LiveKit ${LIVEKIT_VERSION} (${program.source}) answers a request signed with this run’s key`);

// A fresh throwaway database.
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
const uploads = join(work, 'uploads');
// As npm run telefon starts it: development mode, open to the network, the live-video settings.
const env: Record<string, string> = {
  PATH: process.env.PATH ?? '',
  HOME: process.env.HOME ?? '',
  TZ: process.env.TZ ?? 'Asia/Tashkent',
  NODE_ENV: 'development',
  HOST: '0.0.0.0',
  PORT: String(apiPort),
  DATABASE_URL: DB,
  PUBLIC_ORIGIN: `http://localhost:${apiPort}`,
  UPLOAD_DIR: uploads,
  BACKUP_HOUR: 'off',
  BACKUP_DIR: join(work, 'backups'),
  AI_ENABLED: 'off',
  ANTHROPIC_API_KEY: '',
  LOG_LEVEL: 'warn',
  ESKIZ_BASE_URL: sms.url,
  ESKIZ_EMAIL: SMS_CREDS.email,
  ESKIZ_PASSWORD: SMS_CREDS.password,
  LIVEKIT_URL: `ws://${PHONE_HOST ? '127.0.0.1' : LAN}:${lkPort}`,
  LIVEKIT_API_URL: `http://127.0.0.1:${lkPort}`,
  LIVEKIT_API_KEY: key,
  LIVEKIT_API_SECRET: secret,
};
// Windows: Node.js needs these for the network and temporary files (and the server finds ffmpeg on PATH).
for (const name of ['SystemRoot', 'windir', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ComSpec', 'PATHEXT', 'ProgramData', 'FFMPEG_PATH']) {
  const value = process.env[name];
  if (value) env[name] = value;
}
const migrate = spawnSync(process.execPath, ['packages/core/dist/scripts/migrate.js'], { cwd: ROOT, env, encoding: 'utf8' });
if (migrate.status !== 0) throw new Error(`migrations: ${migrate.stdout}${migrate.stderr}`);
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
/** What the phone app opens: this computer's Wi-Fi address — plain http, not a secure page for the browser. */
const PHONE_BASE = `http://${PHONE_ADDR}:${apiPort}`;
/** Where the phone app sends its API calls from this test (the name exists only inside the browser). */
const APP_API = PHONE_HOST ? `http://127.0.0.1:${apiPort}` : PHONE_BASE;

// ======================================================================== browsers
// An absolute path is given to import() as a file:// URL (Windows paths are not URLs: «C:/…»).
const pwModule = process.env.PLAYWRIGHT_MODULE?.trim() || 'playwright';
const { chromium } = await import(isAbsolute(pwModule) ? pathToFileURL(pwModule).href : pwModule);
const browser = await chromium.launch({
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
    ...(PHONE_HOST ? [`--host-resolver-rules=MAP ${PHONE_HOST} 127.0.0.1`] : []),
  ],
});
/** Plain-http pages (the phone over Wi-Fi): the browser ignores, and says so, headers meant for secure pages. */
const EXPECTED_CONSOLE = /header has been ignored, because the URL's origin was untrustworthy/;
/**
 * When the host ends a room, LiveKit closes everyone's connection at once and its browser library reports its
 * data channels closing (at error level). Expected only from that moment on — anywhere else it is a problem.
 */
const ROOM_CLOSING_CONSOLE = /data channel '[A-Z_]+' closed unexpectedly|error on (lossy|reliable|data_track_lossy): User-Initiated Abort/i;
let roomClosing = false;
/**
 * «Ulanishni tekshirish» runs LiveKit's own test, which breaks its connections on purpose (forced UDP→TCP,
 * a closed signalling socket to test resuming) — the library reports those at error level. Accepted only
 * while that test runs, and only in its private room (`m28check.…`) or without a room name.
 */
const CHECK_CONSOLE = /m28check\.|websocket closed|ws closed|reconnect|could not (resume|establish)|force-(tcp|udp)|leave request|pc connection|signal connection|aborted/i;
let checkRunning = false;
/**
 * A room the host has ended stays ended. If a browser was already reconnecting when LiveKit closed the room (the
 * connections drop a moment before the «leave» arrives — seen on Windows), the library reports that reconnect
 * failing, at error level, seconds later: «Received leave request while trying to (re)connect», a signal timeout,
 * the refused signal WebSocket. Expected only when the message names a room that has ended (by its name, or by
 * the access token in the signal URL); for any other room it is a problem.
 */
const TEARDOWN_CONSOLE =
  /Received leave request while trying to \(re\)connect|room connection has timed out|could not establish (signal|pc) connection|WebSocket connection to '[^']*\/rtc(?:\/v\d+)?\?[^']*' failed|data channel '[A-Z_]+' closed unexpectedly|error on (lossy|reliable|data_track_lossy): User-Initiated Abort/i;
/** `lesson.<id>` / `meeting.<id>` — the rooms the host has ended (LiveKit names them `m28.<school>.<kind>.<id>`). */
const endedRooms = new Set<string>();
function namesEndedRoom(text: string): boolean {
  const names = [text];
  const payload = /access_token=[\w-]+\.([\w-]+)\.[\w-]+/.exec(text)?.[1];
  if (payload) {
    try {
      names.push(String(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))?.video?.room ?? ''));
    } catch {
      /* not a LiveKit token */
    }
  }
  return [...endedRooms].some((room) => names.some((n) => n.includes(`.${room}`)));
}
const contexts: BrowserContext[] = [];
const VIEW = {
  desktop: { viewport: { width: 1366, height: 860 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};
// The phone app's web view (Android System WebView: Chromium) — its user agent.
const WEBVIEW_UA = 'Mozilla/5.0 (Linux; Android 14; SM-A155F Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36';

async function newPage(kind: 'desktop' | 'phone', name: string, extra: Record<string, unknown> = {}): Promise<Page> {
  const ctx: BrowserContext = await browser.newContext({ ...VIEW[kind], locale: 'uz-UZ', ...extra });
  contexts.push(ctx);
  // tsx names the functions this file hands to the page; the page gets the helper that does it.
  await ctx.addInitScript({ content: 'globalThis.__name = globalThis.__name || ((fn) => fn);' });
  // Every WebRTC connection the page makes, kept for its statistics (what really arrived).
  await ctx.addInitScript(() => {
    const Original = window.RTCPeerConnection;
    if (!Original) return;
    const list: RTCPeerConnection[] = [];
    (window as any).__m28pcs = list;
    window.RTCPeerConnection = new Proxy(Original, {
      construct(target, args) {
        const pc = new target(...(args as [RTCConfiguration?]));
        list.push(pc);
        return pc;
      },
    });
  });
  const page = await ctx.newPage();
  await trackRequests(page);
  page.on('dialog', (d) => void d.accept());
  page.on('pageerror', (e) => problems.push(`[pageerror ${name}] ${e.message.slice(0, 200)} @ ${page.url()}`));
  page.on('console', (m) => {
    const text = m.text();
    if (m.type() !== 'error' || text.startsWith('Failed to load resource') || EXPECTED_CONSOLE.test(text)) return;
    if ((roomClosing && ROOM_CLOSING_CONSOLE.test(text)) || (TEARDOWN_CONSOLE.test(text) && namesEndedRoom(text))) return;
    if (checkRunning && CHECK_CONSOLE.test(text) && !/m28\.[0-9a-f-]{36}\./.test(text)) return;
    problems.push(`[console ${name}] ${text.slice(-300)}`);
  });
  page.on('response', (r) => {
    const probe = r.request().headers()['x-e2e-probe'] === '1';
    if ((r.status() >= 500 || (r.status() >= 400 && !probe)) && /\/api\//.test(r.url())) problems.push(`[${r.status()} ${name}] ${r.request().method()} ${r.url()}`);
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
async function login(page: Page, base: string, user: string, password: string) {
  await page.goto(`${base}/login`);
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
  }
  await waitForQuiet(page);
}
const seen = async (page: Page, text: string, timeout = 15_000) =>
  page
    .getByText(text, { exact: false })
    .first()
    .waitFor({ timeout })
    .then(
      () => true,
      () => false,
    );
/**
 * The room has ended, said honestly: the room's own notice (LiveKit closed it — «Efir yakunlandi») or the page's
 * (the server's «ended» event refreshed it first — «Efir tugagan» / «Majlis tugagan»). Which one comes first is timing.
 */
const ended = (page: Page, timeout = 20_000) =>
  page
    .getByText(/Efir yakunlandi|Efir tugagan|Majlis tugagan/)
    .first()
    .waitFor({ timeout })
    .then(
      () => true,
      () => false,
    );
const shot = (page: Page, name: string) => page.screenshot({ path: join(OUT, `${name}.png`) }).catch(() => undefined);

/** The phone app: signs in for a token (Bearer), as mobile/src/lib/api.ts does. */
async function appSignIn(login: string, password: string): Promise<string> {
  const post = async (path: string, body: unknown, token?: string) => {
    const r = await fetch(`${APP_API}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-m28-csrf': '1', 'user-agent': WEBVIEW_UA, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    const data: any = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`${path} -> ${r.status} ${JSON.stringify(data)}`);
    return data;
  };
  const signed = await post('/api/auth/login', { login, password, client: 'mobile' });
  if (!signed.user.mustChangePassword) return signed.token;
  return (await post('/api/auth/change-password', { currentPassword: password, newPassword: NEW_PASSWORD }, signed.token)).token;
}
/** The phone app's way into a room (components/LiveRoomView.tsx): a one-time ticket, then the page in its web view. */
async function openLikeApp(token: string, kind: 'lesson' | 'meeting', id: string, name: string): Promise<Page> {
  const r = await fetch(`${APP_API}/api/live/ticket`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-m28-csrf': '1', authorization: `Bearer ${token}` },
    body: JSON.stringify({ kind, id }),
  });
  const { ticket } = (await r.json()) as { ticket: string };
  const page = await newPage('phone', name, { userAgent: WEBVIEW_UA });
  await page.goto(`${PHONE_BASE}/live/${kind}/${id}?t=${encodeURIComponent(ticket)}`);
  return page;
}

/**
 * What a page really receives: the named <video> (its size, frames shown over two seconds, how varied the
 * picture is) and the WebRTC statistics of every connection (decoded video frames, audio packets and energy).
 */
async function received(page: Page, label: string) {
  return page.evaluate(async (label) => {
    const video = [...document.querySelectorAll('video')].find((v) => v.getAttribute('aria-label') === label);
    const frames = () => video?.getVideoPlaybackQuality?.().totalVideoFrames ?? 0;
    const inbound = async () => {
      const total = { videoFrames: 0, videoBytes: 0, audioPackets: 0, audioEnergy: 0 };
      for (const pc of ((window as any).__m28pcs ?? []) as RTCPeerConnection[]) {
        if (pc.connectionState === 'closed') continue;
        (await pc.getStats()).forEach((s: any) => {
          if (s.type !== 'inbound-rtp') return;
          if (s.kind === 'video') {
            total.videoFrames += s.framesDecoded ?? 0;
            total.videoBytes += s.bytesReceived ?? 0;
          } else if (s.kind === 'audio') {
            total.audioPackets += s.packetsReceived ?? 0;
            total.audioEnergy += s.totalAudioEnergy ?? 0;
          }
        });
      }
      return total;
    };
    const before = { frames: frames(), stats: await inbound() };
    await new Promise((r) => setTimeout(r, 2000));
    const after = { frames: frames(), stats: await inbound() };
    let spread = 0;
    if (video?.videoWidth) {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 36;
      const g = c.getContext('2d');
      g?.drawImage(video, 0, 0, 64, 36);
      const d = g?.getImageData(0, 0, 64, 36).data ?? new Uint8ClampedArray();
      let lo = 255;
      let hi = 0;
      for (let i = 0; i < d.length; i += 4) {
        const y = (d[i]! + d[i + 1]! + d[i + 2]!) / 3;
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
      spread = hi - lo;
    }
    return {
      width: video?.videoWidth ?? 0,
      height: video?.videoHeight ?? 0,
      shownInTwoSeconds: after.frames - before.frames,
      spread: Math.round(spread),
      decodedInTwoSeconds: after.stats.videoFrames - before.stats.videoFrames,
      audioPacketsInTwoSeconds: after.stats.audioPackets - before.stats.audioPackets,
      audioEnergy: after.stats.audioEnergy,
      audioElements: document.querySelectorAll('audio').length,
      secure: window.isSecureContext,
    };
  }, label);
}
/** Waits until the named video shows a picture. */
const pictureOf = (page: Page, label: string, timeout = 30_000) =>
  page
    .waitForFunction((label) => [...document.querySelectorAll('video')].some((v) => v.getAttribute('aria-label') === label && v.videoWidth > 0), label, { timeout })
    .then(
      () => true,
      () => false,
    );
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

let exitCode = 1;
try {
  // ====================================================================== the school
  const admin = await newPage('desktop', 'admin');
  await login(admin, BASE, ADMIN_LOGIN, ADMIN_PASSWORD);
  const cls = (await must(admin, 'POST', '/api/admin/classes', { name: '10-A', gradeLevel: 10 })).item;
  const subj = (await must(admin, 'POST', '/api/admin/subjects', { name: 'Fizika' })).item;
  const teacher = await must(admin, 'POST', '/api/admin/users', { role: 'teacher', login: 'lm-teacher', fullName: 'Karimov Rustam' });
  const s1 = await must(admin, 'POST', '/api/admin/users', { role: 'student', login: 'lm-student1', fullName: 'Aliyev Vali', classId: cls.id });
  const s2 = await must(admin, 'POST', '/api/admin/users', { role: 'student', login: 'lm-student2', fullName: 'Toshev Bek', classId: cls.id });
  const p1 = await must(admin, 'POST', '/api/admin/users', { role: 'parent', login: 'lm-parent1', fullName: 'Aliyeva Malika' });
  const p2 = await must(admin, 'POST', '/api/admin/users', { role: 'parent', login: 'lm-parent2', fullName: 'Tosheva Gulnora' });
  await must(admin, 'POST', '/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id });
  await must(admin, 'PATCH', `/api/admin/classes/${cls.id}`, { homeroomTeacherId: teacher.user.id });
  const status = (await must(admin, 'GET', '/api/admin/settings/recordings')).live;
  check(status?.state === 'ok', 'administrator: «Jonli efir serveri» — the website reaches LiveKit with its key (a real signed call)', JSON.stringify(status));

  // Parents linked to their children (both sides verified by SMS), so they are invited to the meeting.
  const people: Record<string, Page> = {};
  for (const [who, acc, phone] of [
    ['s1', s1, '998901110001'],
    ['s2', s2, '998901110002'],
    ['p1', p1, '998901110003'],
    ['p2', p2, '998901110004'],
  ] as const) {
    const page = await newPage(who.startsWith('s') ? 'phone' : 'desktop', `${who}-site`, who === 'p1' ? { permissions: ['camera', 'microphone'] } : {});
    await login(page, BASE, acc.user.login, acc.temporaryPassword);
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
  check(true, 'administrator: 10-A, a physics teacher (homeroom), two students and their parents (verified, linked)');

  // ====================================================================== a live lesson
  const tch = await newPage('desktop', 'teacher', { permissions: ['camera', 'microphone'] });
  await login(tch, BASE, 'lm-teacher', teacher.temporaryPassword);
  const assignment = (await must(tch, 'GET', '/api/teacher/assignments')).items[0];
  const soon = schoolClock(2 * 60_000);
  const lesson = await must(tch, 'POST', '/api/lessons', {
    assignmentId: assignment.id,
    title: 'Yorug‘lik sinishi — jonli dars',
    topic: 'Optika',
    date: soon.date,
    time: soon.time,
    durationMin: 45,
    liveMode: 'platform',
    notifyParents: false,
  });
  await tch.goto(`${BASE}/app/lessons/${lesson.id}`);
  await waitForQuiet(tch);

  // «Ulanishni tekshirish» before the lesson: LiveKit's own test against this very server, from the browser.
  await tch.locator('.lesson-stage-empty').getByRole('button', { name: 'Ulanishni tekshirish' }).click();
  const dlg = tch.getByRole('dialog', { name: 'Jonli efir ulanishini tekshirish' });
  checkRunning = true;
  await dlg.getByRole('button', { name: 'Tekshirishni boshlash' }).click();
  const verdict = await dlg
    .locator('.live-check-verdict')
    .waitFor({ timeout: 150_000 })
    .then(
      () => dlg.locator('.live-check-verdict').getAttribute('data-tone'),
      () => null,
    );
  checkRunning = false;
  const rowState = (n: number) => dlg.locator('.live-check-list > li').nth(n).getAttribute('data-state');
  const states = await Promise.all([0, 1, 2, 3, 4, 5, 6].map(rowState));
  const report = (await dlg.locator('.live-check-list').innerText()).replace(/\s+/g, ' ').slice(0, 900);
  check(verdict === 'ok' || verdict === 'warn', `connection check: a verdict from the real test — «${verdict}»`, report);
  check(['ok', 'warn'].includes(states[0] ?? '') && ['ok', 'warn'].includes(states[1] ?? ''), `connection check: signalling ${states[0]}, WebRTC ${states[1]} (this server)`, report);
  check(states[5] === 'ok' && states[6] === 'ok', `connection check: the teacher's microphone (${states[5]}) and camera (${states[6]}) reach the server`, report);
  check(['ok', 'warn'].includes(states[3] ?? ''), `connection check: UDP and TCP measured (${states[3]}) — ${/kechikish \d+ ms/.test(report) ? 'with the delay in ms' : 'no numbers'}`, report);
  check(states[2] === 'skip' || states[2] === 'ok' || states[2] === 'warn', `connection check: TURN — ${states[2]} (this computer's LiveKit has no TURN)`, report);
  await shot(tch, 'teacher-connection-check');
  await dlg.getByRole('button', { name: 'Yopish' }).last().click();

  await tch.locator('.lesson-stage-empty').getByRole('button', { name: 'Efirni boshlash' }).click();
  const hostCam = 'Karimov Rustam kamerasi';
  check(await pictureOf(tch, hostCam), 'teacher (this computer, localhost): goes on air — the camera’s picture is in the room');
  check(await seen(tch, 'Aloqa:', 20_000), 'teacher: «Aloqa: …» — connected to the live-video server');
  // How long it has been on air: from the server's start time, ticking.
  const elapsedNow = async () =>
    (
      await tch
        .getByTestId('live-elapsed')
        .innerText()
        .catch(() => '')
    )
      .trim()
      .split(/\s/)[0] ?? '';
  const elapsed1 = await elapsedNow();
  await tch.waitForTimeout(2200);
  const elapsed2 = await elapsedNow();
  check(/^\d+:\d{2}/.test(elapsed1) && elapsed1 !== elapsed2, `teacher: the stream's duration is shown and ticks (${elapsed1} → ${elapsed2})`);
  // «Qurilmalar»: the camera and the microphone to choose, a preview and the microphone's loudness.
  await tch.getByTestId('live-devices').click();
  const dev = tch.getByRole('dialog', { name: 'Qurilmalar' });
  const camOptions = await dev.getByTestId('dev-videoinput').locator('option').allInnerTexts();
  const micOptions = await dev.getByTestId('dev-audioinput').locator('option').allInnerTexts();
  check(camOptions.length >= 1 && micOptions.length >= 1, `devices: cameras [${camOptions.join(', ')}] and microphones [${micOptions.join(', ')}] to choose from`);
  const previewOk = await dev
    .locator('video')
    .evaluate((v: HTMLVideoElement) => new Promise<boolean>((r) => (v.videoWidth > 0 ? r(true) : v.addEventListener('loadedmetadata', () => r(v.videoWidth > 0)))))
    .catch(() => false);
  check(previewOk, 'devices: the camera preview shows the picture');
  let loud = 0;
  for (let i = 0; i < 30 && loud === 0; i++) {
    loud = await dev
      .locator('.live-dev-level span')
      .evaluate((e: HTMLElement) => Number.parseFloat(e.style.width) || 0)
      .catch(() => 0);
    if (!loud) await tch.waitForTimeout(150);
  }
  check(loud > 0, `devices: the microphone's loudness bar moves (${loud}%)`);
  const camSelect = dev.getByTestId('dev-videoinput');
  const firstCam = await camSelect.locator('option').last().getAttribute('value');
  if (firstCam) await camSelect.selectOption(firstCam);
  check((await dev.locator('.field-error').count()) === 0, 'devices: choosing the camera works on air (no error)');
  await dev.getByRole('button', { name: 'Tayyor' }).click();
  check(await pictureOf(tch, hostCam), 'teacher: after choosing the device the picture is still on air');
  await shot(tch, 'teacher-on-air-desktop');

  // Student 1 — the phone app: a ticket, the room page at the Wi-Fi address (http).
  const s1Token = await appSignIn('lm-student1', NEW_PASSWORD);
  const s1Phone = await openLikeApp(s1Token, 'lesson', lesson.id, 's1-app');
  check(await pictureOf(s1Phone, hostCam, 40_000), `student (phone app, ${PHONE_BASE} — plain http): the teacher’s picture arrives`);
  const a = await received(s1Phone, hostCam);
  check(!a.secure, 'the phone page is not a secure page (http on the Wi-Fi address) — as in the app over Wi-Fi', JSON.stringify(a));
  check(a.width >= 160 && a.height >= 90, `phone: real video ${a.width}×${a.height}`, JSON.stringify(a));
  check(a.decodedInTwoSeconds >= 10 && a.shownInTwoSeconds >= 10, `phone: the video moves — ${a.decodedInTwoSeconds} frames decoded, ${a.shownInTwoSeconds} shown in 2 s`, JSON.stringify(a));
  check(a.spread >= 30, `phone: a real picture, not a black or empty one (brightness spread ${a.spread})`, JSON.stringify(a));
  check(a.audioElements >= 1 && a.audioPacketsInTwoSeconds >= 20, `phone: the teacher’s voice arrives — ${a.audioPacketsInTwoSeconds} audio packets in 2 s`, JSON.stringify(a));
  check(a.audioEnergy > 0, 'phone: the voice is not silence (audio energy > 0)', JSON.stringify(a));
  await shot(s1Phone, 'student-app-wifi-phone');

  // Student 2 — the website: the open lesson page switches to the room by itself.
  const s2Page = people.s2!;
  await s2Page.goto(`${BASE}/app/lessons/${lesson.id}`);
  await waitForQuiet(s2Page);
  const enter = s2Page.getByRole('button', { name: 'Jonli darsga kirish' });
  if (await enter.isVisible().catch(() => false)) await enter.click();
  check(await pictureOf(s2Page, hostCam, 40_000), 'student (website): the room opens in the lesson page with the teacher’s picture');
  const b = await received(s2Page, hostCam);
  check(
    b.decodedInTwoSeconds >= 10 && b.audioPacketsInTwoSeconds >= 20,
    `website: video ${b.width}×${b.height} (${b.decodedInTwoSeconds} frames) and voice (${b.audioPacketsInTwoSeconds} packets) in 2 s`,
    JSON.stringify(b),
  );
  check(
    await tch
      .locator('.live-count')
      .filter({ hasText: '3' })
      .first()
      .waitFor({ timeout: 15_000 })
      .then(
        () => true,
        () => false,
      ),
    'teacher: «3» in the room — the teacher and both students',
  );

  // A question through the room's data channel.
  await s2Page.getByRole('button', { name: 'Savol va xabarlar' }).click();
  await s2Page.getByRole('textbox', { name: 'Xabar' }).fill('Ustoz, sinish burchagi qanday topiladi?');
  await s2Page.getByRole('button', { name: 'Yuborish' }).click();
  await tch.getByRole('button', { name: /Savol va xabarlar/ }).click();
  check(await seen(tch, 'sinish burchagi qanday topiladi', 15_000), 'student → teacher: a question in the room’s chat arrives (LiveKit data channel)');

  // The camera off and on: the students' rooms follow.
  await tch.getByRole('button', { name: 'Kamerani o‘chirish' }).click();
  check(await seen(s1Phone, 'Ustoz kamerasi yoqilishini kuting', 15_000), 'teacher turns the camera off → the phone shows «Ustoz kamerasi yoqilishini kuting»');
  await tch.getByRole('button', { name: 'Kamerani yoqish' }).click();
  check(await pictureOf(s1Phone, hostCam, 20_000), 'teacher turns it on again → the picture is back on the phone');

  // A recording of the real room (the browser composes the camera and the voice, uploads while on air).
  await tch.locator('.live-controls').getByRole('button', { name: 'Yozib olish' }).click();
  // The teacher confirms; everyone is told beforehand, then the badge stays while it records.
  // The confirmation first (a busy Windows runner with four browsers and real video can take a while to draw it).
  const confirmDialog = tch.getByRole('dialog', { name: 'Yozib olishni boshlash' });
  await confirmDialog.waitFor({ timeout: 30_000 }).catch(() => undefined);
  check(
    await confirmDialog
      .getByText('o‘quvchilarning kamerasi va ovozi yozilmaydi')
      .isVisible()
      .catch(() => false),
    'teacher: «Yozib olish» says what will be recorded (not the students’ cameras or voices)',
  );
  await tch.getByRole('dialog').getByRole('button', { name: 'Yozib olish' }).click();
  check(await seen(s1Phone, 'soniyadan keyin boshlanadi', 10_000), 'students are told before the recording starts');
  check(await seen(s1Phone, 'YOZIB OLINMOQDA', 15_000), 'teacher records → the students see «YOZIB OLINMOQDA»');
  await sleep(7000);
  await tch.locator('.live-controls').getByRole('button', { name: 'To‘xtatish' }).click();
  await tch.getByRole('dialog').getByRole('button', { name: 'Saqlash' }).click();
  check(await seen(tch, 'Yozuv saqlanmoqda', 20_000), 'teacher: «Saqlash» — the recording goes to the server');
  let ready: any = null;
  for (let i = 0; i < 120 && !ready; i++) {
    ready = (await must(tch, 'GET', `/api/lessons/${lesson.id}/recordings`)).items.find((r: any) => r.status === 'ready');
    if (!ready) await sleep(1000);
  }
  check(ready && ready.durationSec >= 4 && ready.hasSd, 'server: the recording of the live room is playable (ffmpeg H.264 MP4 + 360p)', JSON.stringify(ready ?? {}).slice(0, 200));

  // Who was there: LiveKit's signed webhook and the rooms' heartbeats.
  let attendance: any[] = [];
  for (let i = 0; i < 30; i++) {
    attendance = (await must(tch, 'GET', `/api/lessons/${lesson.id}/live/attendance`)).items ?? [];
    if ([s1.user.id, s2.user.id].every((id) => attendance.some((x) => x.id === id && x.joinedAt))) break;
    await sleep(1000);
  }
  check(
    [s1.user.id, s2.user.id].every((id) => attendance.some((x) => x.id === id && x.joinedAt)),
    'teacher: «Efirda qatnashganlar» — both students, with when they joined (LiveKit’s signed webhook and the rooms’ heartbeats)',
    JSON.stringify(attendance).slice(0, 300),
  );

  // The end, for everyone.
  roomClosing = true;
  endedRooms.add(`lesson.${lesson.id}`);
  await tch.locator('.live-controls').getByRole('button', { name: 'Efirni tugatish' }).click();
  check(await ended(s1Phone), 'teacher ends the stream → the phone app’s room says it has ended (the server closed the LiveKit room)');
  check(await seen(s2Page, 'Efir tugagan', 20_000), '… and the website’s lesson page turns to «Efir tugagan», with the recording below');
  await sleep(1500);
  roomClosing = false;
  const rooms = await fetch(`http://127.0.0.1:${lkPort}/`).then((r) => r.ok);
  check(rooms, 'LiveKit keeps running for the next stream');

  // ====================================================================== a parents' meeting
  const at = schoolClock(3 * 60_000);
  const meeting = await must(tch, 'POST', '/api/meetings', { classId: cls.id, date: at.date, time: at.time, durationMin: 30, topic: 'Choraklik natijalar', recordingPlanned: false });
  check(meeting.invited === 2, 'teacher: a parents’ meeting for 10-A — both linked parents invited', JSON.stringify(meeting));
  await must(tch, 'POST', `/api/meetings/${meeting.id}/start`);
  await tch.goto(`${BASE}/live/meeting/${meeting.id}`);
  check(await pictureOf(tch, hostCam), 'host: the meeting room opens with the camera');

  // Parent 1 on a computer: may speak (no recording announced) — turns on the microphone and the camera.
  const p1Page = people.p1!;
  // What the room asks the browser for: the front (selfie) camera on a phone, any webcam on a computer.
  await p1Page.addInitScript(() => {
    const w = window as unknown as { __gum: unknown[] };
    w.__gum = [];
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => {
      w.__gum.push(c);
      return real(c);
    };
  });
  await p1Page.goto(`${BASE}/live/meeting/${meeting.id}`);
  await p1Page.getByRole('button', { name: 'Mikrofonni yoqish' }).click();
  await p1Page.getByRole('button', { name: 'Kamerani yoqish' }).click();
  check(await pictureOf(p1Page, hostCam), 'parent (computer): sees the host');
  const asked = JSON.stringify(await p1Page.evaluate(() => (window as unknown as { __gum: unknown[] }).__gum));
  check(/"facingMode":(\{"ideal":)?"user"/.test(asked), 'the camera is asked as the front one (facingMode «user»; a webcam ignores it)', asked.slice(0, 300));
  const parentCam = 'Aliyeva Malika kamerasi';
  check(await pictureOf(tch, parentCam, 30_000), 'host: the parent’s camera arrives');
  const c = await received(tch, parentCam);
  check(c.decodedInTwoSeconds >= 10 && c.audioPacketsInTwoSeconds >= 20 && c.audioEnergy > 0, `host: the parent’s video (${c.width}×${c.height}) and voice arrive`, JSON.stringify(c));
  await shot(tch, 'meeting-host-desktop');

  // Parent 2 on a computer whose browser refuses the camera: a clear message, and they stay in the room watching.
  const p2Site = people.p2!;
  await p2Site.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  await p2Site.goto(`${BASE}/live/meeting/${meeting.id}`);
  check(await pictureOf(p2Site, hostCam), 'parent 2 (computer): sees the host');
  await p2Site.getByRole('button', { name: 'Kamerani yoqish' }).click();
  check(await seen(p2Site, 'Kamera uchun ruxsat berilmadi', 10_000), 'camera refused by the browser: «Kamera uchun ruxsat berilmadi» with what to do');
  check(await pictureOf(p2Site, hostCam), 'refused camera: still in the room, watching the host');
  await shot(p2Site, 'meeting-camera-denied-desktop');
  await p2Site.goto(`${BASE}/app`);

  // Parent 2 from the phone app over Wi-Fi: watches and listens; told plainly why the microphone is not offered.
  const p2Token = await appSignIn('lm-parent2', NEW_PASSWORD);
  const p2Phone = await openLikeApp(p2Token, 'meeting', meeting.id, 'p2-app');
  check(await pictureOf(p2Phone, hostCam, 40_000), 'parent (phone app over Wi-Fi): the host’s picture arrives');
  const d = await received(p2Phone, hostCam);
  check(d.decodedInTwoSeconds >= 10 && d.audioPacketsInTwoSeconds >= 20, 'phone: the host’s video and voice arrive', JSON.stringify(d));
  check(await seen(p2Phone, 'Bu manzil xavfsiz emas', 5000), 'phone (http): «Bu manzil xavfsiz emas … ko‘rasiz va eshitasiz» — no microphone button that would fail');
  check((await p2Phone.getByRole('button', { name: 'Mikrofonni yoqish' }).count()) === 0, 'phone (http): the microphone and camera buttons are not offered there');
  await shot(p2Phone, 'meeting-parent-app-wifi-phone');

  roomClosing = true;
  endedRooms.add(`meeting.${meeting.id}`);
  await tch.locator('.live-controls').getByRole('button', { name: 'Majlisni tugatish' }).click();
  check(await ended(p1Page), 'host ends the meeting → the parents’ rooms close');
  check(await ended(p2Phone), '… on the phone too');
  roomClosing = false;

  // ====================================================================== a teacher on a phone: the front camera, then the back one
  // The phone's own browser on a secure page (here localhost): «Hozir jonli efir» from the phone, the room asks for the
  // front (selfie) camera; «Almashtirish» turns to the back camera and back again — the class keeps receiving the picture.
  const tchPhone = await newPage('phone', 'teacher-phone', { permissions: ['camera', 'microphone'] });
  await tchPhone.addInitScript(() => {
    const w = window as unknown as { __gum: unknown[] };
    w.__gum = [];
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => {
      w.__gum.push(c);
      return real(c);
    };
  });
  await login(tchPhone, BASE, 'lm-teacher', NEW_PASSWORD);
  const quick = await must(tchPhone, 'POST', '/api/lessons/live-now', { assignmentId: assignment.id, title: 'Telefondan jonli dars', durationMin: 30 });
  await tchPhone.goto(`${BASE}/live/lesson/${quick.id}`);
  check(await pictureOf(tchPhone, hostCam), 'teacher (phone browser): «Hozir jonli efir» from the phone — the camera’s picture is in the room');
  /** The way the last camera request faced: what the room asked the phone for. */
  const askedFacing = async () => {
    const all = (await tchPhone.evaluate(() => (window as unknown as { __gum: unknown[] }).__gum)) as Array<{ video?: { facingMode?: unknown } | boolean } | null>;
    const video = all.map((c) => c?.video).filter((v): v is { facingMode?: unknown } => typeof v === 'object' && v !== null);
    const f = video.at(-1)?.facingMode as string | { exact?: string; ideal?: string } | undefined;
    return (typeof f === 'object' && f ? (f.exact ?? f.ideal) : f) ?? null;
  };
  check((await askedFacing()) === 'user', 'phone: the room starts with the FRONT camera (facingMode «user»)', String(await askedFacing()));
  const toBack = tchPhone.locator('.live-controls').getByRole('button', { name: 'Orqa kameraga o‘tish' });
  check((await toBack.count()) === 1, 'phone: «Almashtirish» is offered (to the back camera)');
  const s2Live = people.s2!;
  await s2Live.goto(`${BASE}/live/lesson/${quick.id}`);
  check(await pictureOf(s2Live, hostCam, 40_000), 'student (website): joins by the room’s link — the phone teacher’s picture arrives');
  await toBack.click();
  const toFront = tchPhone.locator('.live-controls').getByRole('button', { name: 'Old kameraga o‘tish' });
  await toFront.waitFor({ timeout: 15_000 }).catch(() => undefined);
  check((await askedFacing()) === 'environment', 'phone: «Almashtirish» → the BACK camera is asked (facingMode «environment»)', String(await askedFacing()));
  check(await pictureOf(tchPhone, hostCam), 'phone: the teacher still sees their own picture after the switch');
  const afterSwitch = await received(s2Live, hostCam);
  check(afterSwitch.decodedInTwoSeconds >= 10, `student: the picture keeps coming after the switch (${afterSwitch.decodedInTwoSeconds} frames in 2 s)`, JSON.stringify(afterSwitch));
  await toFront.click();
  await toBack.waitFor({ timeout: 15_000 }).catch(() => undefined);
  check((await askedFacing()) === 'user', 'phone: «Almashtirish» again → the FRONT camera', String(await askedFacing()));
  // Camera and microphone buttons on the phone, as on a computer.
  await tchPhone.locator('.live-controls').getByRole('button', { name: 'Kamerani o‘chirish' }).click();
  check(await seen(s2Live, 'Ustoz kamerasi yoqilishini kuting', 15_000), 'phone: «Kamera» off → the student is told to wait for the camera');
  await tchPhone.locator('.live-controls').getByRole('button', { name: 'Kamerani yoqish' }).click();
  check(await pictureOf(s2Live, hostCam, 20_000), 'phone: «Kamera» on → the student sees the picture again');
  await tchPhone.locator('.live-controls').getByRole('button', { name: 'Mikrofonni o‘chirish' }).click();
  check((await tchPhone.locator('.live-controls').getByRole('button', { name: 'Mikrofonni yoqish' }).count()) === 1, 'phone: «Mikrofon» turns off and offers to turn it on');
  await shot(tchPhone, 'teacher-phone-live');
  roomClosing = true;
  endedRooms.add(`lesson.${quick.id}`);
  await tchPhone.locator('.live-controls').getByRole('button', { name: 'Efirni tugatish' }).click();
  check(await ended(s2Live), 'the phone teacher ends the stream → the student’s room closes');

  // Nothing secret reached a page or a log.
  const html = await s1Phone.content();
  check(!html.includes(secret) && !serverLog.includes(secret), 'the LiveKit secret is in no page and no server log');
  exitCode = problems.length ? 1 : 0;
} catch (err) {
  problems.push(`stopped: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
} finally {
  console.log(`\n${passed.length} passed, ${problems.length} problem(s)`);
  for (const p of problems) console.log(`  ✗ ${p}`);
  if (problems.length) {
    console.log(`--- server log (last lines)\n${serverLog.slice(-1500)}`);
    console.log(`--- LiveKit log (last lines)\n${livekitLog.slice(-1500)}`);
  }
  for (const ctx of contexts) await ctx.close().catch(() => undefined);
  await browser.close().catch(() => undefined);
  for (const child of children) child.kill('SIGTERM');
  await Promise.all(children.map((c) => (c.exitCode !== null || c.signalCode !== null ? null : new Promise((r) => c.once('exit', r)))));
  await sms.close();
  try {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    // Windows may hold a file a moment longer: a temporary folder, removed by the system later.
  }
  process.exit(exitCode);
}
