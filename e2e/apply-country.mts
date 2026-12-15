/**
 * «Ariza qoldirish» with every country (ISO 3166-1) — in real browsers, a computer and a phone:
 *   - Uzbekistan 🇺🇿 is chosen by default (flag, name, +998), the region list is Uzbekistan's;
 *   - the list has every country and territory (250) with flag, name and calling code, sorted by name;
 *   - search in Uzbek, Russian or English, by code or by «+7»; the keyboard works (↓ Enter, Esc);
 *   - choosing Kazakhstan puts +7 in front of the phone fields and asks for the region as text;
 *   - the application is saved with KZ, «Qozog‘iston» and +7 numbers;
 *   - on a phone the list is a sheet from the bottom, nothing scrolls sideways.
 *
 * (Below: the same stack set-up as e2e/location-accuracy.mts.)
 *
 *
 *   npm run build
 *   tsx e2e/apply-country.mts
 *
 *   E2E_DATABASE_URL  a THROWAWAY database (its name must contain "e2e"; it is wiped):
 *                     default postgres://postgres@localhost:5432/maktab28_country_e2e
 *   PLAYWRIGHT_MODULE where Playwright is (default 'playwright'); E2E_OUT — screenshots
 *
 * Invented people and TEST-ONLY passwords and numbers.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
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
const OUT = process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/apply-country');
const DB = process.env.E2E_DATABASE_URL ?? 'postgres://postgres@localhost:5432/maktab28_country_e2e';
if (!/e2e/.test(new URL(DB).pathname)) throw new Error('E2E_DATABASE_URL: the database name must contain "e2e" (it is wiped)');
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
const work = mkdtempSync(join(tmpdir(), 'm28-country-'));
const apiPort = await freePort(4800);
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
const quietErrors = false;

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
const visible = (l: Locator, timeout = 15_000) =>
  l.waitFor({ timeout }).then(
    () => true,
    () => false,
  );
const shot = (page: Page, name: string, fullPage = false) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage }).catch(() => undefined);
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

let exitCode = 1;
try {
  // ==================================================================== 1. a computer: the default, the list, search, keyboard
  const pc = await newPage('desktop', 'applicant (computer)');
  await pc.goto(`${BASE}/apply`);
  await waitForQuiet(pc);
  const button = pc.getByTestId('country-button');
  const label = (await button.innerText()).replace(/\s+/g, ' ');
  check(/🇺🇿 O‘zbekiston \+998/.test(label), 'default: 🇺🇿 O‘zbekiston +998', label);
  check(await visible(pc.locator('select#ap-region')), 'Uzbekistan: the region is chosen from Uzbekistan’s list');
  check((await pc.locator('.cp-phone-code').first().innerText()).includes('+998'), 'the phone field starts with +998');
  await button.click();
  const options = pc.getByTestId('country-option');
  check((await options.count()) === 250, 'the list: every ISO 3166-1 country and territory (250)', String(await options.count()));
  const firstThree = await options.evaluateAll((els) => els.slice(0, 3).map((e) => e.getAttribute('data-code')));
  check(JSON.stringify(firstThree) === JSON.stringify(['AF', 'AX', 'AL']) || firstThree[0] === 'AF', 'sorted by the Uzbek name (Afg‘oniston first)', JSON.stringify(firstThree));
  const uzRow = pc.locator('[data-testid="country-option"][data-code="UZ"]');
  check((await uzRow.getAttribute('aria-selected')) === 'true', 'O‘zbekiston is marked as chosen');
  check(/O‘zbekiston.*Uzbekistan.*\+998/s.test(await uzRow.innerText()), 'a row: flag, name, English name, calling code', await uzRow.innerText());
  await shot(pc, '01-list-computer');
  const search = pc.getByTestId('country-search');
  for (const [q, code, what] of [
    ['germ', 'DE', 'English'],
    ['Казах', 'KZ', 'Russian'],
    ['qozog', 'KZ', 'Uzbek without the apostrophe'],
    ['+44', 'GB', 'calling code'],
    ['jp', 'JP', 'ISO code'],
  ] as const) {
    await search.fill(q);
    await sleep(150);
    check((await options.first().getAttribute('data-code')) === code, `search «${q}» (${what}) → ${code}`, String(await options.first().getAttribute('data-code')));
  }
  await search.fill('zzzz');
  check(await visible(pc.locator('.cp-empty')), 'search with no match says so');
  // Keyboard: type, ↓, Enter.
  await search.fill('turk');
  await search.press('ArrowDown');
  const second = await pc.locator('[data-testid="country-option"][data-active]').getAttribute('data-code');
  await search.press('Enter');
  check((await pc.getByTestId('country-button').innerText()).includes(second === 'TM' ? 'Turkmaniston' : 'Turkiya'), 'keyboard: ↓ and Enter choose', String(second));
  await button.click();
  await pc.getByTestId('country-search').press('Escape');
  check((await pc.locator('.cp-panel').count()) === 0, 'Esc closes the list');

  // ==================================================================== 2. Kazakhstan: +7, the region as text, saved
  await button.click();
  await pc.getByTestId('country-search').fill('Kazakhstan');
  await pc.locator('[data-testid="country-option"][data-code="KZ"]').click();
  check((await button.innerText()).replace(/\s+/g, ' ').includes('Qozog‘iston +7'), 'chosen: 🇰🇿 Qozog‘iston +7');
  check((await pc.locator('.cp-phone-code').first().innerText()).includes('+7'), 'the phone fields now start with +7');
  check(await visible(pc.locator('input#ap-region')), 'another country: the region is typed (not Uzbekistan’s list)');
  check(
    /\d/.test((await pc.locator('#ap-phone').getAttribute('placeholder')) ?? ''),
    'the phone field shows an example number of that country',
    String(await pc.locator('#ap-phone').getAttribute('placeholder')),
  );
  await pc.fill('#ap-name', 'Almaty 12-sonli maktab');
  await pc.fill('#ap-region', 'Almaty');
  await pc.fill('#ap-district', 'Medeu');
  await pc.fill('#ap-phone', '701 123 4567');
  await pc.fill('#ap-contact', 'Aliya Nurlanova');
  await pc.fill('#ap-dphone', '777 765 4321');
  await shot(pc, '02-form-kazakhstan', true);
  await pc.getByRole('button', { name: 'Ariza yuborish' }).click();
  check(await visible(pc.getByTestId('apply-done')), 'the application is accepted');
  const row = (await sql.query(`select country, country_code, contact_phone, director_phone, region from school_applications order by created_at desc limit 1`)).rows[0];
  check(row?.country_code === 'KZ' && row?.country === 'Qozog‘iston', 'database: KZ and «Qozog‘iston» with the application', JSON.stringify(row));
  check(row?.contact_phone === '77011234567' && row?.director_phone === '77777654321', 'database: both numbers with +7', JSON.stringify(row));

  // ==================================================================== 3. a phone: the sheet, no sideways scrolling
  const phone = await newPage('phone', 'applicant (phone)');
  await phone.goto(`${BASE}/apply`);
  await waitForQuiet(phone);
  check(await noSideScroll(phone), 'phone: the form has no sideways scrolling');
  await phone.getByTestId('country-button').click();
  const sheet = phone.locator('.cp-panel');
  check(await visible(sheet), 'phone: the list opens');
  await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished))); // after the slide-up
  const box = await sheet.boundingBox();
  check(Boolean(box) && Math.round(box!.x) === 0 && Math.abs(box!.y + box!.height - 844) <= 2, 'phone: a sheet from the bottom, the full width', JSON.stringify(box));
  check(await noSideScroll(phone), 'phone: no sideways scrolling with the list open');
  await phone.getByTestId('country-search').fill('rossiya');
  await shot(phone, '03-sheet-phone');
  await phone.locator('[data-testid="country-option"][data-code="RU"]').click();
  check((await phone.getByTestId('country-button').innerText()).includes('+7'), 'phone: chosen with a tap');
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
