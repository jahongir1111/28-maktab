/**
 * «O‘quvchining telefoni qayerda bo‘lsa, ota-ona xaritasida ham aynan o‘sha joy» — in real browsers (the child's
 * phone-sized browser with emulated GPS, the parent on a computer and a phone):
 *
 *   - the coordinates the child's device gives reach the database and the parent's page unchanged (no rounding,
 *     latitude/longitude not swapped); the pin's tip stands exactly on them on the map (checked against the map
 *     tiles independently of the page's own maths), with the accuracy, the fix's time, GPS and contact;
 *   - the child moves → the parent's open map follows by itself; a browser's ±18 km internet-address guess is not
 *     sent and the child is told; a late (cached) fix, a fake-GPS fix and an IP guess are refused by the server;
 *   - GPS switched off → the parent sees it; the phone goes quiet → «Oxirgi ma’lum joylashuv — hozirgi joy emas»
 *     and the last contact; the parent's own internet off → an honest banner, the last point stays;
 *   - a coarse (±2.5 km) fix is drawn as an area without a pin, the map zoomed out to show it;
 *   - another parent, a teacher and the director see nothing.
 *
 *   npm run build
 *   tsx e2e/location-accuracy.mts
 *
 *   E2E_DATABASE_URL  a THROWAWAY database (its name must contain "e2e"; it is wiped):
 *                     default postgres://postgres@localhost:5432/maktab28_location_e2e
 *   PLAYWRIGHT_MODULE where Playwright is (default 'playwright'); E2E_OUT — screenshots
 *
 * Invented people and TEST-ONLY passwords; coordinates are public places in Tashkent.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { freePort } from '../scripts/lib/common.mjs';
import { trackRequests, waitForQuiet } from './lib/settle.mjs';

type Page = import('playwright').Page;
type BrowserContext = import('playwright').BrowserContext;
type Locator = import('playwright').Locator;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/location-accuracy');
const DB = process.env.E2E_DATABASE_URL ?? 'postgres://postgres@localhost:5432/maktab28_location_e2e';
if (!/e2e/.test(new URL(DB).pathname)) throw new Error('E2E_DATABASE_URL: the database name must contain "e2e" (it is wiped)');
const DIRECTOR = { login: 'qa-direktor', password: 'TEST-ONLY-Location-Direktor1' };
/** The platform owner (created by the server from its protected settings): gives Premium (only the owner does). */
const OWNER = { login: 'qa-egasi', password: 'TEST-ONLY-Location-Egasi1', name: 'Platforma Egasi' };
const NEW_PASSWORD = 'TestOnly-Location-Yangi7';
/** Amir Temur square; then Mustaqillik square (1.7 km away); a coarse guess far off. */
const A = { latitude: 41.311081, longitude: 69.240562, accuracy: 12 };
const B = { latitude: 41.31477, longitude: 69.26061, accuracy: 8 };
const FAR = { latitude: 41.552, longitude: 69.68, accuracy: 18_000 };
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

// ======================================================================== the website
const work = mkdtempSync(join(tmpdir(), 'm28-location-'));
const apiPort = await freePort(4750);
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
  LOG_LEVEL: 'warn',
  AI_ENABLED: 'off',
  ANTHROPIC_API_KEY: '',
  LIVEKIT_URL: '',
  LIVEKIT_API_KEY: '',
  LIVEKIT_API_SECRET: '',
  SUPER_ADMIN_LOGIN: OWNER.login,
  SUPER_ADMIN_PASSWORD: OWNER.password,
  SUPER_ADMIN_NAME: OWNER.name,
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
const createdAdmin = spawnSync(process.execPath, ['packages/core/dist/scripts/create-admin.js', '--login', DIRECTOR.login, '--name', 'Rahimova Dilnoza'], {
  cwd: ROOT,
  env: { ...env, ADMIN_PASSWORD: DIRECTOR.password },
  encoding: 'utf8',
});
if (createdAdmin.status !== 0) throw new Error(`create-admin: ${createdAdmin.stdout}${createdAdmin.stderr}`);
const BASE = `http://localhost:${apiPort}`;
const sql = new pg.Client({ connectionString: DB, options: '-c app.platform=on' });
await sql.connect();

// ======================================================================== browsers
const pwModule = process.env.PLAYWRIGHT_MODULE?.trim() || 'playwright';
const { chromium } = await import(isAbsolute(pwModule) ? pathToFileURL(pwModule).href : pwModule);
const browser = await chromium.launch();
const contexts: BrowserContext[] = [];
const VIEW = {
  desktop: { viewport: { width: 1366, height: 900 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};
const PROBE = 'x-e2e-probe';
let quietErrors = false;

async function newPage(kind: 'desktop' | 'phone', name: string, extra: Record<string, unknown> = {}): Promise<Page> {
  const ctx: BrowserContext = await browser.newContext({ ...VIEW[kind], locale: 'uz-UZ', ...extra });
  contexts.push(ctx);
  await ctx.addInitScript({ content: 'globalThis.__name = globalThis.__name || ((fn) => fn);' });
  const page = await ctx.newPage();
  await trackRequests(page);
  page.on('dialog', (d) => void d.accept());
  page.on('pageerror', (e) => problems.push(`[pageerror ${name}] ${e.message.slice(0, 200)} @ ${page.url()}`));
  page.on('console', (m) => {
    const text = m.text();
    if (m.type() !== 'error' || text.startsWith('Failed to load resource')) return;
    if (quietErrors && /ERR_INTERNET_DISCONNECTED|Failed to fetch|NetworkError|EventSource/i.test(text)) return;
    problems.push(`[console ${name}] ${text.slice(-300)}`);
  });
  page.on('response', (r) => {
    const probe = r.request().headers()[PROBE] === '1';
    const expected = (r.status() === 404 && /\/logo/.test(r.url())) || (r.status() === 401 && /\/api\/auth\/(me|session)|\/api\/events|\/api\/notifications|\/api\/presence|\/api\/chat/.test(r.url()));
    if ((r.status() >= 500 || (r.status() >= 400 && !probe && !expected)) && /\/api\//.test(r.url())) problems.push(`[${r.status()} ${name}] ${r.request().method()} ${r.url()}`);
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
async function login(page: Page, user: string, password: string) {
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
  }
  await waitForQuiet(page);
}
const visible = (l: Locator, timeout = 15_000) =>
  l.waitFor({ timeout }).then(
    () => true,
    () => false,
  );
const shot = (page: Page, name: string, fullPage = false) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage }).catch(() => undefined);
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const stored = async (studentId: string) => (await sql.query(`select lat, lng, accuracy_m, source, recorded_at from location_positions where student_id = $1`, [studentId])).rows[0];
async function waitFor<T>(fn: () => Promise<T>, ok: (v: T) => boolean, ms = 25_000): Promise<T> {
  let v = await fn();
  for (let t = 0; t < ms && !ok(v); t += 500) {
    await sleep(500);
    v = await fn();
  }
  return v;
}
const textOf = (page: Page, testId: string) =>
  page
    .getByTestId(testId)
    .first()
    .innerText()
    .then((t) => t.replace(/\s+/g, ' ').trim())
    .catch(() => '');

/**
 * Where the map really puts a point: independently of the page's code, the Web-Mercator tile and pixel of (lat, lng)
 * at the map's zoom; the tile image with that address must sit so that this pixel is under the pin's tip.
 */
async function pinCheck(page: Page, lat: number, lng: number) {
  return page.evaluate(
    ({ lat, lng }) => {
      const map = document.querySelector('.tile-map') as HTMLElement | null;
      const pin = document.querySelector('[data-testid="map-pin"] svg') as SVGElement | null;
      if (!map || !pin) return { ok: false, why: 'no map or pin' };
      const zoom = Number(map.dataset.zoom);
      const n = 2 ** zoom;
      const x = ((lng + 180) / 360) * n;
      const rad = (lat * Math.PI) / 180;
      const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
      const tx = Math.floor(x);
      const ty = Math.floor(y);
      const img = [...map.querySelectorAll('img')].find((i) => i.getAttribute('src')?.endsWith(`/${zoom}/${tx}/${ty}.png`)) as HTMLImageElement | undefined;
      if (!img) return { ok: false, why: `tile ${zoom}/${tx}/${ty} not on the map` };
      const box = map.getBoundingClientRect();
      const tile = img.getBoundingClientRect();
      // The point's pixel on the screen, from the tile it falls in.
      const px = tile.left + (x - tx) * 256;
      const py = tile.top + (y - ty) * 256;
      const p = pin.getBoundingClientRect();
      const tipX = p.left + p.width / 2;
      const tipY = p.top + (p.height * 23) / 24; // the MapPin's drawn tip (stroke included)
      const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      return {
        ok: Math.abs(px - tipX) <= 2 && Math.abs(py - tipY) <= 2 && Math.abs(px - centre.x) <= 1 && Math.abs(py - centre.y) <= 1,
        why: `point (${px.toFixed(1)}, ${py.toFixed(1)}) tip (${tipX.toFixed(1)}, ${tipY.toFixed(1)}) centre (${centre.x.toFixed(1)}, ${centre.y.toFixed(1)}) zoom ${zoom}`,
        zoom,
      };
    },
    { lat, lng },
  );
}

let exitCode = 1;
try {
  // ==================================================================== 1. a child, a parent, consent
  const director = await newPage('desktop', 'director');
  await login(director, DIRECTOR.login, DIRECTOR.password);
  const cls = (await must(director, 'POST', '/api/admin/classes', { name: '6-A', gradeLevel: 6 })).item;
  const student = await must(director, 'POST', '/api/admin/users', { role: 'student', login: 'qa-oquvchi', fullName: 'Aliyev Vali', classId: cls.id });
  const parentAcc = await must(director, 'POST', '/api/admin/users', { role: 'parent', login: 'qa-otaona', fullName: 'Aliyeva Malika' });
  const stranger = await must(director, 'POST', '/api/admin/users', { role: 'parent', login: 'qa-begona', fullName: 'Begona Ota' });
  const teacherAcc = await must(director, 'POST', '/api/admin/users', { role: 'teacher', login: 'qa-oqituvchi', fullName: 'Karimova Dilnoza' });
  const sid = student.user.id as string;
  // TEST-ONLY: the accounts count as verified by SMS (the SMS step itself is covered by e2e/live.mjs).
  await sql.query(`update users set phone_verified_at = now(), verified_phone = '998900000000' where id = any($1)`, [[sid, parentAcc.user.id, stranger.user.id]]);
  // Premium (needed for the location) is given by the platform owner — the only one who manages it.
  const owner = await newPage('desktop', 'owner');
  await login(owner, OWNER.login, OWNER.password);
  await must(owner, 'POST', `/api/platform/premium/users/${parentAcc.user.id}/grant`, { duration: { months: 1 }, reason: 'E2E: joylashuv aniqligi', opKey: randomUUID(), foundBy: 'user_id' });
  await must(owner, 'POST', `/api/platform/premium/users/${stranger.user.id}/grant`, { duration: { months: 1 }, reason: 'E2E: begona ota-ona', opKey: randomUUID(), foundBy: 'user_id' });
  await owner.close();
  const { code } = await must(director, 'POST', `/api/admin/students/${sid}/parent-code`);

  const parent = await newPage('desktop', 'parent');
  await login(parent, 'qa-otaona', parentAcc.temporaryPassword);
  await must(parent, 'POST', '/api/parent/link', { code });
  const child = await newPage('phone', 'student', { permissions: ['geolocation'], geolocation: A });
  const sent: string[] = [];
  child.on('requestfinished', async (req) => {
    if (!/\/api\/me\/location(\/status)?$/.test(req.url()) || req.method() !== 'POST') return;
    const res = await req.response();
    sent.push(
      `${new Date().toISOString().slice(11, 19)} ${req.url().replace(/^.*\/api/, '')} ${req.postData()?.slice(0, 160)} -> ${res?.status()} ${(await res?.text().catch(() => ''))?.slice(0, 120)}`,
    );
  });
  await login(child, 'qa-oquvchi', student.temporaryPassword);

  await parent.goto(`${BASE}/app/child/${sid}`);
  await waitForQuiet(parent);
  await parent.getByRole('tab', { name: 'Joylashuv' }).click();
  await parent.getByRole('button', { name: 'Rozilik so‘rash' }).click();
  check(await visible(parent.getByText('So‘rov farzandingizga yuborildi').first()), 'parent: asks the child');
  await child.goto(`${BASE}/app/profile`);
  await waitForQuiet(child);
  await child.getByRole('button', { name: 'Roziman' }).click();
  check(await visible(child.getByTestId('share-banner')), 'child: accepting starts the sharing (the banner on every page)');

  // ==================================================================== 2. exact coordinates: device → database → parent → map
  let row = await waitFor(
    () => stored(sid),
    (r) => Boolean(r),
  );
  check(row && row.lat === A.latitude && row.lng === A.longitude, 'database: exactly the device’s coordinates (no rounding, not swapped)', JSON.stringify(row));
  check(row && row.accuracy_m === A.accuracy && row.source === 'web', 'database: the device’s accuracy (±12 m) and the source', JSON.stringify(row));
  check(row && Math.abs(Date.now() - new Date(row.recorded_at).getTime()) < 60_000, 'database: the time the fix was taken (now)');
  const api = await must(parent, 'GET', `/api/parent/children/${sid}/location`);
  check(api.position.lat === A.latitude && api.position.lng === A.longitude && api.position.accuracyLevel === 'good', 'API: the parent gets the same numbers', JSON.stringify(api.position));
  await parent.reload();
  await waitForQuiet(parent);
  await parent.getByRole('tab', { name: 'Joylashuv' }).click();
  check(await visible(parent.getByTestId('position-facts')), 'parent: the map and the facts are shown');
  check((await textOf(parent, 'position-coords')) === '41.311081, 69.240562', 'parent: coordinates on the page = the device’s', await textOf(parent, 'position-coords'));
  check((await textOf(parent, 'position-state')).includes('Joriy joylashuv'), 'parent: «Joriy joylashuv» (live)');
  check(/±12 m — aniq/.test(await textOf(parent, 'position-accuracy')), 'parent: «Aniqlik: ±12 m — aniq»', await textOf(parent, 'position-accuracy'));
  check(/yoqilgan/.test(await textOf(parent, 'position-gps')) && /aloqada/.test(await textOf(parent, 'position-contact')), 'parent: GPS on, the phone in contact');
  const mapEl = parent.locator('.tile-map').first();
  check((await mapEl.getAttribute('data-lat')) === String(A.latitude) && (await mapEl.getAttribute('data-lng')) === String(A.longitude), 'map: centred on the exact coordinates');
  await sleep(1500);
  let pin = await pinCheck(parent, A.latitude, A.longitude);
  check(pin.ok, 'map: the pin’s tip stands on the point (checked against the map tile)', pin.why);
  check(pin.zoom === 17, 'map: a precise point opens close (zoom 17)', String(pin.zoom));
  await shot(parent, '01-parent-exact-point');

  // ==================================================================== 3. the child moves: the parent's open map follows
  await child.context().setGeolocation(B);
  const moved = await waitFor(
    () => textOf(parent, 'position-coords'),
    (t) => t === '41.314770, 69.260610',
    80_000,
  );
  if (moved !== '41.314770, 69.260610')
    console.log(
      `--- child's posts\n${sent.join('\n')}\n--- child's status\n${await child
        .locator('.status-list')
        .first()
        .innerText()
        .catch(() => '')}`,
    );
  check(moved === '41.314770, 69.260610', 'parent: the open map moves to the new place by itself (no reload)', moved);
  row = await stored(sid);
  check(row.lat === B.latitude && row.lng === B.longitude && row.accuracy_m === B.accuracy, 'database: the new exact coordinates', JSON.stringify(row));
  await sleep(1500);
  pin = await pinCheck(parent, B.latitude, B.longitude);
  check(pin.ok, 'map: the pin follows to the exact new point', pin.why);
  await shot(parent, '02-parent-moved');

  // ==================================================================== 4. a coarse guess, a late fix, a fake GPS: never shown as the place
  await child.context().setGeolocation(FAR);
  check(await visible(child.getByTestId('weak-fix'), 80_000), 'child: a ±18 km browser guess is not sent — the child is told why');
  check(/18\.0 km/.test(await textOf(child, 'weak-fix')), 'child: the warning names the accuracy (±18.0 km)', await textOf(child, 'weak-fix'));
  await shot(child, '03-child-weak-fix');
  row = await stored(sid);
  check(row.lat === B.latitude && row.lng === B.longitude, 'database: the coarse guess did not replace the point');
  check((await textOf(parent, 'position-coords')) === '41.314770, 69.260610', 'parent: still the real point');
  const ipGuess = await call(child, 'POST', '/api/me/location', { lat: FAR.latitude, lng: FAR.longitude, accuracy: 18_000, source: 'web' });
  check(ipGuess.status === 422 && ipGuess.data?.error?.code === 'too_inaccurate', 'server: refuses a ±18 km web fix (422)', JSON.stringify(ipGuess));
  const now = Date.now();
  const late = await call(child, 'POST', '/api/me/location', { lat: 41.2, lng: 69.1, accuracy: 5, at: now - 20 * 60_000, sentAt: now, source: 'web' });
  check(late.status === 200 && late.data?.stored === false && late.data?.reason === 'older', 'server: a fix taken 20 minutes ago does not replace a newer one', JSON.stringify(late.data));
  const fake = await call(child, 'POST', '/api/me/location', { lat: 41.2, lng: 69.1, accuracy: 3, mocked: true, source: 'app' });
  check(fake.status === 409 && fake.data?.error?.code === 'mock_location', 'server: a fake-GPS (mock location) fix is refused', JSON.stringify(fake));
  row = await stored(sid);
  check(row.lat === B.latitude && row.lng === B.longitude, 'database: unchanged after all three');

  // ==================================================================== 5. GPS off; the phone goes quiet; the parent's own internet
  await child.context().setGeolocation(B);
  check((await must(child, 'POST', '/api/me/location/status', { gps: 'off' })).stored === true, 'child’s device: reports «GPS off»');
  const gpsOff = await waitFor(
    () => textOf(parent, 'position-gps'),
    (t) => /o‘chirilgan/.test(t),
  );
  check(/o‘chirilgan/.test(gpsOff), 'parent: «GPS: o‘chirilgan» appears by itself', gpsOff);
  quietErrors = true;
  await child.context().setOffline(true);
  await sql.query(`update location_positions set recorded_at = now() - interval '15 minutes' where student_id = $1`, [sid]);
  await sql.query(`update location_shares set last_contact_at = now() - interval '15 minutes' where student_id = $1`, [sid]);
  await parent.reload();
  await waitForQuiet(parent);
  await parent.getByRole('tab', { name: 'Joylashuv' }).click();
  check(await visible(parent.getByTestId('position-state')), 'parent: the point is still shown');
  check(
    (await textOf(parent, 'position-state')).includes('Oxirgi ma’lum joylashuv — hozirgi joy emas'),
    'parent: an old point says «Oxirgi ma’lum joylashuv — hozirgi joy emas»',
    await textOf(parent, 'position-state'),
  );
  check(/Oxirgi aloqa: 15 daqiqa oldin/.test(await textOf(parent, 'position-contact')), 'parent: «Oxirgi aloqa: 15 daqiqa oldin»', await textOf(parent, 'position-contact'));
  check((await textOf(parent, 'position-coords')) === '41.314770, 69.260610', 'parent: the last known coordinates stay');
  await shot(parent, '04-parent-last-known');
  await parent.context().setOffline(true);
  check(await visible(parent.getByText('Sizda internet yo‘q').first()), 'parent offline: an honest banner, the last point stays on the map');
  check((await textOf(parent, 'position-coords')) === '41.314770, 69.260610', 'parent offline: the coordinates are still shown');
  await shot(parent, '05-parent-offline');
  await parent.context().setOffline(false);
  await child.context().setOffline(false);
  await sleep(1500);
  quietErrors = false;

  // ==================================================================== 6. an area, not a point (±2.5 km from the phone)
  await sql.query(`update location_positions set recorded_at = now() - interval '5 minutes' where student_id = $1`, [sid]);
  const area = await call(child, 'POST', '/api/me/location', { lat: 41.3285, lng: 69.2849, accuracy: 2500, at: Date.now() - 1000, sentAt: Date.now(), source: 'app' });
  check(area.status === 200 && area.data?.stored === true, 'server: a ±2.5 km fix from the phone is stored (it is newer; nothing better)', JSON.stringify(area.data));
  const areaText = await waitFor(
    () => textOf(parent, 'position-accuracy'),
    (t) => /2\.5 km/.test(t),
  );
  check(/±2\.5 km — past/.test(areaText), 'parent: «Aniqlik: ±2.5 km — past — faqat taxminiy hudud»', areaText);
  check((await parent.getByTestId('map-pin').count()) === 0 && (await visible(parent.locator('.tile-map-area'))), 'map: an area without a pin («Taxminiy hudud»)');
  check(
    Number(await parent.locator('.tile-map').first().getAttribute('data-zoom')) <= 12,
    'map: zoomed out to show the whole area',
    String(await parent.locator('.tile-map').first().getAttribute('data-zoom')),
  );
  await sleep(1200);
  await shot(parent, '06-parent-area');

  // ==================================================================== 7. nobody else
  const strangerPage = await newPage('desktop', 'stranger');
  await login(strangerPage, 'qa-begona', stranger.temporaryPassword);
  check((await call(strangerPage, 'GET', `/api/parent/children/${sid}/location`)).status === 404, 'another parent: 404 (the child is not even found)');
  const teacherPage = await newPage('desktop', 'teacher');
  await login(teacherPage, 'qa-oqituvchi', teacherAcc.temporaryPassword);
  check((await call(teacherPage, 'GET', `/api/parent/children/${sid}/location`)).status === 403, 'a teacher: 403');
  check((await call(director, 'GET', `/api/parent/children/${sid}/location`)).status === 403, 'the director: 403');
  check(!JSON.stringify(await must(director, 'GET', '/api/admin/location')).includes('69.26'), 'the director’s summary has no coordinates');

  // ==================================================================== 8. the parent on a phone
  const parentPhone = await newPage('phone', 'parent (phone)');
  await login(parentPhone, 'qa-otaona', NEW_PASSWORD);
  await parentPhone.goto(`${BASE}/app/child/${sid}`);
  await waitForQuiet(parentPhone);
  await parentPhone.getByRole('tab', { name: 'Joylashuv' }).click();
  check(await visible(parentPhone.getByTestId('position-facts')), 'parent (phone): the facts are shown');
  check(await noSideScroll(parentPhone), 'parent (phone): no sideways scrolling');
  await sleep(1200);
  await shot(parentPhone, '07-parent-phone', true);
  exitCode = problems.length ? 1 : 0;
} catch (err) {
  problems.push(`stopped: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
} finally {
  console.log(`\n${passed.length} passed, ${problems.length} problem(s)`);
  for (const p of problems) console.log(`  ✗ ${p}`);
  if (problems.length) console.log(`--- server log (last lines)\n${serverLog.slice(-2500)}`);
  for (const ctx of contexts) await ctx.close().catch(() => undefined);
  await browser.close().catch(() => undefined);
  await sql.end().catch(() => undefined);
  for (const child of children) child.kill('SIGTERM');
  await Promise.all(children.map((c) => (c.exitCode !== null || c.signalCode !== null ? null : new Promise((r) => c.once('exit', r)))));
  try {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    // a temporary folder, removed by the system later
  }
  process.exit(exitCode);
}
