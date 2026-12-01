/**
 * The website when the API is down — and when it comes back. Development set-up: the Vite server
 * (web/) in front of the REAL API (server/dist, throwaway database whose name contains "e2e").
 *   - /app: «Server bilan aloqa yo‘q» with a retry — not a blank page, not the login page;
 *   - /login: a banner, and a clear message when signing in;
 *   - /: the public page still renders, no uncaught errors in the browser;
 *   - the API starts: the open page recovers by itself (no reload), phone and desktop;
 *   - signed in, with a live-updates stream open: SIGTERM stops the API cleanly (exit 0, no hang),
 *     the open page keeps working and says the server is not answering.
 *
 *   npm run build
 *   PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node e2e/resilience.mjs
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.E2E_RESILIENCE_DB ?? 'postgres://postgres@localhost:5433/maktab28_resilience_e2e';
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5199);
const API_PORT = Number(process.env.E2E_API_PORT ?? 4998);
const OUT = process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/resilience');
const WEB = `http://127.0.0.1:${WEB_PORT}`;
mkdirSync(OUT, { recursive: true });
if (!new URL(DB).pathname.includes('e2e')) throw new Error('E2E_RESILIENCE_DB must name a throwaway database (with «e2e» in its name)');

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const passed = [];
const problems = [];
const check = (ok, label, detail = '') => {
  (ok ? passed : problems).push(ok ? label : `${label}${detail ? ` — ${detail}` : ''}`);
  console.log(`  ${ok ? '✓' : '✗'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
  return ok;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, step = 300) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn().catch(() => false)) return true;
    await sleep(step);
  }
  return false;
}

// A fresh throwaway database (the API creates its tables on start).
const admin = new pg.Client({ connectionString: DB.replace(/\/[^/]+$/, '/postgres') });
await admin.connect();
const dbName = new URL(DB).pathname.slice(1);
await admin.query(`drop database if exists "${dbName}" with (force)`);
await admin.query(`create database "${dbName}"`);
await admin.end();

const children = [];
function start(cmd, args, cwd, env) {
  const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  children.push(child);
  return { child, log: () => log };
}

const vite = start(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--clearScreen', 'false'], join(ROOT, 'web'), {
  M28_WEB_PORT: String(WEB_PORT),
  M28_API_URL: `http://127.0.0.1:${API_PORT}`,
});
const browser = await chromium.launch();
const pageErrors = [];
try {
  if (!(await until(async () => (await fetch(`${WEB}/`)).ok, 60_000))) throw new Error(`Vite did not start:\n${vite.log()}`);

  console.log('\nThe API is down');
  const desk = await browser.newPage({ viewport: { width: 1366, height: 860 } });
  desk.on('pageerror', (e) => pageErrors.push(e.message));
  await desk.goto(`${WEB}/app`);
  const down = desk.getByRole('heading', { name: 'Server bilan aloqa yo‘q' });
  check(
    await down.waitFor({ timeout: 20_000 }).then(
      () => true,
      () => false,
    ),
    '/app says the server cannot be reached (not a blank page)',
  );
  check(new URL(desk.url()).pathname === '/app', 'a signed-in person is not sent to the login page because the server is down', desk.url());
  const text = (await desk.locator('main').innerText()).replace(/\s+/g, ' ');
  check(/Server hozir javob bermayapti|Server bilan aloqa yo‘q\. Internetni tekshiring/.test(text), 'the reason is in plain words', text.slice(0, 160));
  check(await desk.getByRole('button', { name: 'Qayta urinish' }).isVisible(), 'a retry button');
  await desk.screenshot({ path: join(OUT, 'server-down-desktop.png') });

  const phone = await browser.newPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  phone.on('pageerror', (e) => pageErrors.push(e.message));
  await phone.goto(`${WEB}/app`);
  await phone.getByRole('heading', { name: 'Server bilan aloqa yo‘q' }).waitFor({ timeout: 20_000 });
  const wide = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(wide <= 0, 'phone 320 px: the message fits the screen', `${wide}px wider`);
  await phone.screenshot({ path: join(OUT, 'server-down-phone320.png') });

  const login = await browser.newPage({ viewport: { width: 1366, height: 860 } });
  login.on('pageerror', (e) => pageErrors.push(e.message));
  await login.goto(`${WEB}/login`);
  check(
    await login
      .getByText('kirish hozir ishlamaydi', { exact: false })
      .waitFor({ timeout: 20_000 })
      .then(
        () => true,
        () => false,
      ),
    '/login warns that signing in does not work right now',
  );
  await login.fill('#login', 'direktor');
  await login.fill('#password', 'test-only-password-1');
  await login.click('form button[type=submit]');
  const alert = login.locator('form [role=alert]');
  check(
    await alert.waitFor({ timeout: 20_000 }).then(
      () => true,
      () => false,
    ),
    'signing in shows an error inside the form',
  );
  check(/Server hozir javob bermayapti|Server bilan aloqa yo‘q/.test(await alert.innerText()), 'the error says the server is not answering', await alert.innerText());

  const home = await browser.newPage({ viewport: { width: 1366, height: 860 } });
  home.on('pageerror', (e) => pageErrors.push(e.message));
  await home.goto(`${WEB}/`);
  await sleep(3000);
  const homeText = await home.locator('body').innerText();
  check(homeText.includes('28-Global maktab') && !/Kutilmagan xatolik yuz berdi|Something went wrong/.test(homeText), 'the public home page still renders');

  console.log('\nThe API comes back');
  const uploads = mkdtempSync(join(tmpdir(), 'm28-resilience-uploads-'));
  const api = start(process.execPath, [join(ROOT, 'server/dist/index.js')], join(ROOT, 'server'), {
    NODE_ENV: 'development',
    DATABASE_URL: DB,
    HOST: '127.0.0.1',
    PORT: String(API_PORT),
    PUBLIC_ORIGIN: WEB,
    UPLOAD_DIR: uploads,
    // info: the shutdown line («SIGTERM received, shutting down») is checked below.
    LOG_LEVEL: 'info',
    AI_STARTUP_CHECK: 'off',
    AI_ENABLED: 'off',
    BACKUP_HOUR: 'off',
    // TEST-ONLY first-run code: the first administrator is created below as a person would on /setup.
    M28_SETUP_CODE: '1234-5678',
  });
  if (!(await until(async () => (await fetch(`http://127.0.0.1:${API_PORT}/api/health`)).ok, 60_000))) throw new Error(`API did not start:\n${api.log()}`);
  // The open /app page (no reload): its own retry finds the server and, with nobody signed in, goes to /login.
  check(await until(async () => new URL(desk.url()).pathname === '/login', 30_000), 'the open page recovers by itself once the API answers (→ /login, nobody signed in)', desk.url());
  check(
    await desk
      .getByText('Tizim hali sozlanmagan', { exact: false })
      .waitFor({ timeout: 15_000 })
      .then(
        () => true,
        () => false,
      ),
    'with the API back, the login page shows the real state (first-run setup needed)',
  );
  await desk.screenshot({ path: join(OUT, 'server-back-desktop.png') });

  console.log('\nSigned in, live stream open — the API stops (SIGTERM)');
  const setup = await desk.evaluate(async () => {
    const res = await fetch('/api/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-m28-csrf': '1' },
      body: JSON.stringify({ code: '1234-5678', login: 'direktor', fullName: 'Sinov Direktor', password: 'TEST-only-pass-2026' }),
    });
    return res.status;
  });
  check(setup === 200, 'first administrator created through /api/setup (TEST-ONLY)', String(setup));
  await desk.goto(`${WEB}/app`);
  check(await until(async () => (await desk.locator('main').innerText()).length > 20 && new URL(desk.url()).pathname.startsWith('/app'), 20_000), 'signed in: /app renders', desk.url());
  const ready = await desk.evaluate(
    () =>
      new Promise((done) => {
        const es = new EventSource('/api/events');
        window.__m28es = es;
        es.addEventListener('ready', () => done(true));
        setTimeout(() => done(false), 10_000);
      }),
  );
  check(ready === true, 'live-updates stream (/api/events) is open');
  const exited = new Promise((done) => api.child.once('exit', (code, signal) => done({ code, signal })));
  const t0 = Date.now();
  api.child.kill('SIGTERM');
  const result = await Promise.race([exited, sleep(15_000).then(() => null)]);
  const took = ((Date.now() - t0) / 1000).toFixed(1);
  check(result?.code === 0, `SIGTERM with an open stream: the API exits cleanly (exit 0) in ${took} s`, JSON.stringify(result));
  check(/SIGTERM received, shutting down/.test(api.log()), 'the API logs the shutdown', api.log().slice(-300));
  // The open page: still there, and the next request says the server is not answering.
  await desk.reload();
  check(
    await desk
      .getByRole('heading', { name: 'Server bilan aloqa yo‘q' })
      .waitFor({ timeout: 20_000 })
      .then(
        () => true,
        () => false,
      ),
    'after the stop, a reload shows «Server bilan aloqa yo‘q» (not the login page, not a blank page)',
    desk.url(),
  );
  check(pageErrors.length === 0, 'no uncaught errors in the browser', pageErrors.join(' | ').slice(0, 300));
} catch (err) {
  problems.push(`scenario stopped: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
  console.error(err);
} finally {
  await browser.close();
  for (const c of children) c.kill('SIGTERM');
  await sleep(1500);
  const cleanup = new pg.Client({ connectionString: DB.replace(/\/[^/]+$/, '/postgres') });
  await cleanup.connect();
  await cleanup.query(`drop database if exists "${dbName}" with (force)`).catch(() => undefined);
  await cleanup.end();
  console.log(`\nResilience E2E: ${passed.length} passed, ${problems.length} problems`);
  for (const p of problems) console.log(`  - ${p}`);
  process.exit(problems.length ? 1 : 0);
}
