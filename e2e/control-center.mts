/**
 * The platform owner's «Boshqaruv markazi» and the way a new school joins, in real browsers (desktop and phone,
 * light and dark):
 *
 *   - a school applies from the public form (with the director's details) and gets a private tracking link;
 *   - the owner sees it at once: the centre's figures (from the database, nothing invented), the notification
 *     centre, the global search (Ctrl/⌘ K);
 *   - the owner asks for more information → the applicant reads the question on the tracking page and answers;
 *   - the owner approves → the school is created with its own code → a one-time invite for the director;
 *   - the applicant sees «Tasdiqlandi» and the invite; the director opens it, chooses a login and password, and
 *     the school becomes active — its own name in its cabinet;
 *   - the director gives the cabinet the school's own colour (only that school sees it);
 *   - the owner's school card: director, a Premium plan for 12 months, the history;
 *   - «AI Control Center»: the health score, checks from real data, a catalogue fix (expired sessions) tested,
 *     approved, applied and verified; a question answered by a FREE provider without logins or names;
 *   - page timing from the browsers (lib/vitals.js) reaches the server; no sideways scrolling on phones.
 *
 *   npm run build:site
 *   tsx e2e/control-center.mts
 *
 *   E2E_DATABASE_URL  a THROWAWAY database (its name must contain "e2e"; it is wiped):
 *                     default postgres://postgres@localhost:5432/maktab28_cc_e2e
 *   PLAYWRIGHT_MODULE where Playwright is (default 'playwright'); E2E_OUT — screenshots
 *
 * Invented people, TEST-ONLY passwords (the AI answers come from a local stand-in).
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { startFakeAi } from '../packages/core/src/testing/fake-ai.ts';
import { freePort } from '../scripts/lib/common.mjs';
import { trackRequests, waitForQuiet } from './lib/settle.mjs';

type Page = import('playwright').Page;
type BrowserContext = import('playwright').BrowserContext;
type Locator = import('playwright').Locator;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/control-center');
const DB = process.env.E2E_DATABASE_URL ?? 'postgres://postgres@localhost:5432/maktab28_cc_e2e';
if (!/e2e/.test(new URL(DB).pathname)) throw new Error('E2E_DATABASE_URL: the database name must contain "e2e" (it is wiped)');
const OWNER = { login: 'qa-egasi', password: 'TEST-ONLY-Owner-Center1', name: 'Platforma Egasi' };
const DIRECTOR_A = { login: 'qa-direktor-a', password: 'TEST-ONLY-Center-Direktor1' };
const NEW_DIRECTOR = { login: 'gulshan.direktor', password: 'TestOnly-Gulshan-2026' };
const APPLY = {
  school: 'Gulshan tumani 41-umumta’lim maktabi',
  number: '41',
  region: 'Xorazm',
  district: 'Gurlan',
  contact: 'Rahimov Anvar',
  phone: '+998 95 777 88 99',
  director: 'Saidova Gulnora',
  directorPhone: '+998 91 222 33 44',
};
const KEYS = { groq: 'gsk_e2etestonlykey0007' };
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

// ======================================================================== the website (a free AI provider only)
const work = mkdtempSync(join(tmpdir(), 'm28-cc-'));
const apiPort = await freePort(4600);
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
const fake = await startFakeAi(0);
fake.reply.groq = 'BEPUL-AI: **Holat:** platforma ishlayapti.\n- Eskirgan sessiyalar tozalandi\n- Zaxira nusxani tekshiring';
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
  SUPER_ADMIN_LOGIN: OWNER.login,
  SUPER_ADMIN_PASSWORD: OWNER.password,
  SUPER_ADMIN_NAME: OWNER.name,
  AI_PROVIDER: 'groq',
  AI_FALLBACK: '',
  GROQ_API_KEY: KEYS.groq,
  GROQ_BASE_URL: `${fake.url}/groq/openai/v1`,
  ANTHROPIC_API_KEY: '',
  OPENAI_API_KEY: '',
  GEMINI_API_KEY: '',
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
const createdAdmin = spawnSync(process.execPath, ['packages/core/dist/scripts/create-admin.js', '--login', DIRECTOR_A.login, '--name', 'Rahimova Dilnoza'], {
  cwd: ROOT,
  env: { ...env, ADMIN_PASSWORD: DIRECTOR_A.password },
  encoding: 'utf8',
});
if (createdAdmin.status !== 0) throw new Error(`create-admin: ${createdAdmin.stdout}${createdAdmin.stderr}`);
const BASE = `http://localhost:${apiPort}`;
// Platform mode for the checks: with an ordinary database owner (shared hosting, «forced» isolation) a connection
// that names no school sees no school rows at all (docs/MULTI_SCHOOL.md).
const sql = new pg.Client({ connectionString: DB, options: '-c app.platform=on' });
await sql.connect();

// ======================================================================== browsers
const pwModule = process.env.PLAYWRIGHT_MODULE?.trim() || 'playwright';
const { chromium } = await import(isAbsolute(pwModule) ? pathToFileURL(pwModule).href : pwModule);
const browser = await chromium.launch();
const contexts: BrowserContext[] = [];
const VIEW = {
  desktop: { viewport: { width: 1440, height: 900 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};
const PROBE = 'x-e2e-probe';
/** Page timing reports (lib/vitals.js) answered by the server. */
const vitals: number[] = [];

async function newPage(kind: 'desktop' | 'phone', name: string): Promise<Page> {
  const ctx: BrowserContext = await browser.newContext({ ...VIEW[kind], locale: 'uz-UZ' });
  contexts.push(ctx);
  await ctx.addInitScript({ content: 'globalThis.__name = globalThis.__name || ((fn) => fn);' });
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
    if (r.url().includes('/api/client-metrics')) vitals.push(r.status());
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
async function login(page: Page, user: string, password: string) {
  await page.goto(`${BASE}/login`);
  await page.fill('#login', user);
  await page.fill('#password', password);
  await page.click('form button[type=submit]');
  await page.waitForURL(/\/(app|change-password)/, { timeout: 20_000 });
  await waitForQuiet(page);
}
const visible = (l: Locator, timeout = 15_000) =>
  l.waitFor({ timeout }).then(
    () => true,
    () => false,
  );
const seen = (page: Page, text: string | RegExp, timeout = 15_000) => visible(page.getByText(text, { exact: false }).first(), timeout);
const shot = (page: Page, name: string, fullPage = false) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage }).catch(() => undefined);
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const headerName = (page: Page) =>
  page
    .locator('.logo-name')
    .first()
    .innerText()
    .catch(() => '');
/** A tile's number once its count-up animation has finished. */
async function tileValue(page: Page, testId: string, want: number, ms = 10_000): Promise<string> {
  let last = '';
  for (let t = 0; t < ms; t += 250) {
    last = (
      await page
        .getByTestId(testId)
        .locator('.cc-tile-value')
        .innerText()
        .catch(() => '')
    ).trim();
    if (last.replace(/\s/g, '') === String(want)) return last;
    await sleep(250);
  }
  return last;
}
/** Light or dark through the top bar's switch (on a narrow phone it may be in the menu: then the same event it sends). */
async function setTheme(page: Page, dark: boolean) {
  const label = dark ? 'Tungi rejimga o‘tish' : 'Kunduzgi rejimga o‘tish';
  const btn = page.getByRole('button', { name: label }).first();
  if (await btn.isVisible().catch(() => false)) await btn.click();
  else
    await page.evaluate(
      (t) => {
        document.documentElement.dataset.theme = t;
        localStorage.setItem('m28-theme', t);
        window.dispatchEvent(new CustomEvent('m28-theme', { detail: t }));
      },
      dark ? 'dark' : 'light',
    );
  const ok = await page
    .waitForFunction((d) => document.documentElement.dataset.theme === (d ? 'dark' : 'light'), dark, { timeout: 5_000 })
    .then(
      () => true,
      () => false,
    );
  if (!ok) problems.push(`theme: could not switch to ${dark ? 'dark' : 'light'} on ${page.url()}`);
  await sleep(400);
}

let exitCode = 1;
try {
  // ==================================================================== 1. a school applies (phone)
  const applicant = await newPage('phone', 'applicant');
  await applicant.goto(`${BASE}/apply`);
  await waitForQuiet(applicant);
  await applicant.fill('#ap-name', APPLY.school);
  await applicant.fill('#ap-number', APPLY.number);
  await applicant.selectOption('#ap-region', APPLY.region);
  await applicant.fill('#ap-district', APPLY.district);
  await applicant.fill('#ap-phone', APPLY.phone);
  await applicant.fill('#ap-contact', APPLY.contact);
  await applicant.fill('#ap-director', APPLY.director);
  await applicant.fill('#ap-dphone', APPLY.directorPhone);
  await applicant.fill('#ap-count', '640');
  await applicant.fill('#ap-tcount', '48');
  check(await noSideScroll(applicant), 'apply (phone): the longer form has no sideways scrolling');
  await shot(applicant, '01-apply-form-phone', true);
  await applicant.getByRole('button', { name: 'Ariza yuborish' }).click();
  const done = applicant.getByTestId('apply-done');
  check(await visible(done), 'apply: the application is accepted');
  const trackUrl = (await applicant.getByTestId('apply-track-link').getAttribute('href')) ?? '';
  check(/\/ariza\/[A-Za-z0-9_-]{32,}$/.test(trackUrl), 'apply: a private tracking link is shown (once)', trackUrl);
  await shot(applicant, '02-apply-done-phone');
  await applicant.goto(trackUrl);
  await waitForQuiet(applicant);
  check(
    (
      await applicant
        .getByTestId('track-status')
        .innerText()
        .catch(() => '')
    ).trim() === 'Yangi',
    'tracking: the status is «Yangi»',
  );
  check(await seen(applicant, APPLY.school), 'tracking: the school’s name is shown');
  check((await call(applicant, 'GET', '/api/public/applications/track/not-a-real-token-at-all-0000000000')).status === 404, 'tracking: a made-up token finds nothing (404)');

  // ==================================================================== 2. the owner's centre: figures, notifications, search
  const owner = await newPage('desktop', 'owner');
  await login(owner, OWNER.login, OWNER.password);
  check(await visible(owner.getByTestId('control-center'), 20_000), 'owner: «Boshqaruv markazi» is the first page');
  check((await tileValue(owner, 'kpi-schools', 1)) === '1', 'centre: «Jami maktablar» = 1 (from the database)', await tileValue(owner, 'kpi-schools', 1, 500));
  check((await tileValue(owner, 'kpi-waiting', 1)) === '1', 'centre: «Kutilayotgan arizalar» = 1 — the new application', await tileValue(owner, 'kpi-waiting', 1, 500));
  check((await tileValue(owner, 'kpi-directors', 1)) === '1', 'centre: «Jami direktorlar» = 1', await tileValue(owner, 'kpi-directors', 1, 500));
  for (const id of ['chart-signins', 'chart-applications', 'health-ring', 'system-core', 'cc-activity', 'kpi-server', 'kpi-database'])
    check(await visible(owner.getByTestId(id)), `centre: «${id}» is shown`);
  await waitForQuiet(owner);
  await sleep(800);
  await shot(owner, '03-centre-light');
  await setTheme(owner, true);
  await shot(owner, '04-centre-dark');
  await setTheme(owner, false);

  await owner.getByTestId('notif-center').click();
  const panel = owner.getByTestId('notif-panel');
  check(await visible(panel), 'notification centre: opens from the top bar');
  check(await visible(panel.getByText('Yangi maktab arizasi').first(), 10_000), 'notification centre: «Yangi maktab arizasi» is there');
  await shot(owner, '05-notifications');
  await owner.keyboard.press('Escape');

  await owner.keyboard.press('Control+k');
  const search = owner.getByTestId('global-search-input');
  check(await visible(search, 5_000), 'global search: Ctrl+K opens it');
  await search.fill('Gulshan');
  const results = owner.getByTestId('global-search-results');
  const appNumber = (await sql.query<{ number: number }>(`select number from school_applications where school_name = $1`, [APPLY.school])).rows[0]?.number;
  check(await visible(results.getByText(`№${appNumber} · ${APPLY.school}`).first(), 10_000), 'global search: finds the application by the school’s name', `№${appNumber}`);
  await shot(owner, '06-search');
  await owner.keyboard.press('Escape');

  // ==================================================================== 3. more information, please → the applicant answers
  await owner.goto(`${BASE}/app/applications`);
  await waitForQuiet(owner);
  await owner.getByRole('button', { name: 'Ko‘rish' }).first().click();
  check(await seen(owner, APPLY.director), 'review: the director’s name from the form is shown');
  await owner.fill('#ap-note', 'Maktab litsenziyasining raqamini yuboring, iltimos.');
  await owner.getByTestId('app-ask-info').click();
  check(await seen(owner, 'kuzatish sahifasida ko‘rinadi'), 'review: «Ma’lumot so‘rash» — the question is sent');
  await applicant.reload();
  await waitForQuiet(applicant);
  const question = applicant.getByTestId('track-question');
  check(await visible(question), 'tracking: the owner’s question is shown to the applicant');
  check((await question.innerText()).includes('litsenziyasining raqamini'), 'tracking: with the owner’s words');
  await applicant.getByTestId('track-reply').fill('Litsenziya raqami: AA-0041, 2019-yil.');
  await applicant.getByTestId('track-send').click();
  check(
    await applicant
      .getByTestId('track-status')
      .filter({ hasText: 'Ko‘rib chiqilmoqda' })
      .waitFor({ timeout: 10_000 })
      .then(
        () => true,
        () => false,
      ),
    'tracking: after the answer the status is «Ko‘rib chiqilmoqda»',
  );
  await shot(applicant, '07-tracking-answered-phone');

  // ==================================================================== 4. approve → the school → a one-time invite for the director
  await owner.goto(`${BASE}/app/applications`);
  await waitForQuiet(owner);
  await owner.getByRole('button', { name: 'Ko‘rish' }).first().click();
  const thread = owner.getByTestId('app-info-thread');
  check(await visible(thread), 'review: the question and the answer are shown together');
  check((await thread.innerText()).includes('AA-0041'), 'review: the applicant’s answer is there');
  await owner.getByTestId('app-approve').click();
  await owner.getByTestId('app-approve-yes').click();
  const inviteBtn = owner.getByTestId('school-invite-create');
  check(await visible(inviteBtn), 'approve: straight on to the director’s invite (the default way)');
  await inviteBtn.click();
  const inviteLink = owner.getByTestId('invite-link');
  check(await visible(inviteLink), 'invite: a one-time link is made');
  const inviteText = (await inviteLink.innerText()).trim();
  check(/\/taklif\/[A-Za-z0-9_-]{32,}/.test(inviteText), 'invite: the link is /taklif/<token>', inviteText);
  await shot(owner, '08-invite-made');
  await owner.keyboard.press('Escape');

  const school = (await sql.query<{ id: string; code: string; status: string }>(`select id, code, status::text from schools where name = $1`, [APPLY.school])).rows[0];
  check(school && /^MK\d{4,}$/.test(school.code), 'the new school has its own code', school?.code);
  check(school?.status === 'approved', 'the new school waits for its director (approved, not active)', school?.status);

  // ==================================================================== 5. the applicant sees «Tasdiqlandi»; the director opens the invite
  await applicant.reload();
  await waitForQuiet(applicant);
  check((await applicant.getByTestId('track-status').innerText()).trim() === 'Tasdiqlandi', 'tracking: «Tasdiqlandi»');
  const toInvite = applicant.getByTestId('track-invite');
  check(await visible(toInvite), 'tracking: the director’s invite is offered to the applicant');
  await toInvite.click();
  await applicant.waitForURL(/\/taklif\//, { timeout: 10_000 });
  await waitForQuiet(applicant);
  check(await seen(applicant, APPLY.school), 'invite page: the school’s name');
  check(await seen(applicant, school?.code ?? 'MK'), 'invite page: the school’s code');
  await applicant.getByTestId('invite-login').fill(NEW_DIRECTOR.login);
  await applicant.getByTestId('invite-password').fill(NEW_DIRECTOR.password);
  await applicant.getByTestId('invite-password2').fill(`${NEW_DIRECTOR.password}x`);
  check(await seen(applicant, 'Parollar mos emas'), 'invite page: different passwords are caught before sending');
  await applicant.getByTestId('invite-password2').fill(NEW_DIRECTOR.password);
  await shot(applicant, '09-invite-page-phone');
  await applicant.getByTestId('invite-accept').click();
  check(await visible(applicant.getByTestId('invite-done')), 'invite page: «Hisobingiz tayyor»');
  check((await sql.query(`select status::text from schools where id = $1`, [school?.id])).rows[0]?.status === 'active', 'the school is active once its director has an account');
  check(
    (await call(applicant, 'POST', `${inviteText.replace(/^.*\/taklif\//, '/api/public/invites/')}/accept`, { login: 'boshqa.odam', password: 'TestOnly-Boshqa-2026' })).status === 409,
    'the invite works once only (409 the second time)',
  );
  await applicant.getByTestId('invite-done').getByRole('link', { name: 'Kirish' }).click();
  await applicant.waitForURL(/\/login/, { timeout: 10_000 });
  const director = await newPage('desktop', 'new director');
  await login(director, NEW_DIRECTOR.login, NEW_DIRECTOR.password);
  check(director.url().includes('/app'), 'the director signs in with the login and password they chose', director.url());
  check((await headerName(director)).trim() === APPLY.school, 'director: the cabinet shows their own school’s name', await headerName(director));

  // ==================================================================== 6. the school's own colour
  await director.goto(`${BASE}/app/school`);
  await waitForQuiet(director);
  const colors = director.getByTestId('school-color');
  check(await visible(colors), 'director: «Maktab rangi» is offered');
  await colors.getByTestId('school-color-15803d').click();
  check(await seen(director, 'Maktab rangi saqlandi'), 'director: the colour is saved');
  const primary = async (p: Page) => p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary').trim().toUpperCase());
  let got = '';
  for (let i = 0; i < 40 && got !== '#15803D'; i++) {
    got = await primary(director);
    await sleep(150);
  }
  check(got === '#15803D', 'director: the cabinet takes the school’s colour at once', got);
  await shot(director, '10-school-colour');
  await setTheme(director, true);
  const darkText = await director.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary-text').trim());
  check(darkText.length > 0 && !/^#15803D$/i.test(darkText), 'director (dark): text uses a lighter shade of the colour', darkText);
  await shot(director, '11-school-colour-dark');
  await setTheme(director, false);
  const directorA = await newPage('desktop', 'director A');
  await login(directorA, DIRECTOR_A.login, DIRECTOR_A.password);
  check((await primary(directorA)) === '#115CEB', 'another school keeps the standard colour', await primary(directorA));
  check(await directorA.evaluate(() => !document.documentElement.hasAttribute('data-school-color')), 'another school: no school colour applied');

  // ==================================================================== 7. the owner's school card: director, plan, history
  await owner.goto(`${BASE}/app/schools`);
  await waitForQuiet(owner);
  const row = owner.getByTestId('schools-table').locator('tr').filter({ hasText: APPLY.school });
  check(await visible(row), 'schools: the new school is listed');
  check((await row.innerText()).includes(school?.code ?? '?'), 'schools: with its code');
  await row.getByRole('button', { name: /batafsil/i }).click();
  await owner.waitForURL(/\/app\/schools\/[0-9a-f-]{36}$/, { timeout: 10_000 });
  await waitForQuiet(owner);
  check(await visible(owner.getByTestId('school-detail')), 'school card: opens');
  check((await owner.getByTestId('sd-director').innerText()).includes(APPLY.director), 'school card: the director is the one who accepted the invite');
  await owner.selectOption('#sb-plan', 'premium');
  await owner.fill('#sb-months', '12');
  await owner.fill('#sb-price', '2400000');
  await owner.getByTestId('sd-sub-save').click();
  check(
    await owner
      .getByTestId('sd-sub-current')
      .filter({ hasText: 'Premium' })
      .waitFor({ timeout: 10_000 })
      .then(
        () => true,
        () => false,
      ),
    'school card: a Premium plan for 12 months is recorded',
  );
  const history = owner.getByTestId('sd-history-list');
  check(await visible(history), 'school card: the history is shown');
  const historyText = await history.innerText().catch(() => '');
  check(/taklif|Taklif/.test(historyText) && /obuna|Obuna|tarif|Tarif/.test(historyText), 'school card: the invite and the plan are in the history', historyText.slice(0, 300));
  await shot(owner, '12-school-card', true);
  await owner.goto(`${BASE}/app`);
  await waitForQuiet(owner);
  check((await tileValue(owner, 'kpi-active', 2)) === '2', 'centre: «Faol maktablar» = 2 now', await tileValue(owner, 'kpi-active', 2, 500));
  check((await tileValue(owner, 'kpi-waiting', 0)) === '0', 'centre: no application waits any more', await tileValue(owner, 'kpi-waiting', 0, 500));

  // ==================================================================== 8. AI Control Center: health, a fix through the whole pipeline, a question
  const ownerId = (await sql.query<{ id: string }>(`select id from users where login = $1`, [OWNER.login])).rows[0]!.id;
  for (let i = 0; i < 3; i++)
    await sql.query(`insert into sessions (id, user_id, expires_at, user_agent) values ($1, $2, now() - interval '3 days', 'e2e-expired')`, [randomBytes(32).toString('hex'), ownerId]);
  const askedBefore = fake.requests.length;
  await owner.goto(`${BASE}/app/platform-ai`);
  await waitForQuiet(owner, { timeout: 45_000 });
  check(await visible(owner.getByTestId('doctor-health'), 30_000), 'AI Control Center: the health card');
  const score = Number(
    (
      await owner
        .getByTestId('doctor-score')
        .innerText()
        .catch(() => '')
    ).replace(/\D/g, ''),
  );
  check(score >= 5 && score <= 100, 'AI Control Center: a health score from the checks', String(score));
  const checks = owner.getByTestId('doctor-checks');
  check(await visible(checks.getByText('Muddati o‘tgan 3 ta sessiya').first(), 20_000), 'AI Control Center: the expired sessions are found (real data)');
  await shot(owner, '13-ai-control-center', true);
  await checks.getByTestId('fix-purge_expired_sessions').first().click();
  const dialog = owner.getByTestId('fix-dialog');
  check(await visible(dialog), 'fix: the plan is shown');
  check(
    await owner
      .locator('[data-testid="fix-dialog"][data-status="tested"]')
      .waitFor({ timeout: 20_000 })
      .then(
        () => true,
        () => false,
      ),
    'fix: tested first (in a transaction that is rolled back)',
  );
  check(Number((await sql.query(`select count(*)::int as n from sessions where expires_at < now()`)).rows[0].n) === 3, 'fix: the test changed nothing');
  await shot(owner, '14-fix-tested');
  await owner.getByTestId('action-confirm').click();
  // Verified: the dialog closes by itself and the fix is listed as «Tekshirildi».
  check(
    await owner
      .getByTestId('doctor-fixes')
      .locator('tr[data-fix-status="verified"]')
      .first()
      .waitFor({ timeout: 20_000 })
      .then(
        () => true,
        () => false,
      ),
    'fix: applied on the owner’s approval and verified',
  );
  check((await owner.getByTestId('fix-dialog').count()) === 0, 'fix: the dialog closes once verified');
  check(Number((await sql.query(`select count(*)::int as n from sessions where expires_at < now()`)).rows[0].n) === 0, 'fix: the expired sessions are gone');
  const fixAudit = (await sql.query<{ action: string }>(`select action from audit_logs where action like 'platform.fix_%' order by id`)).rows.map((r) => r.action);
  check(
    ['platform.fix_proposed', 'platform.fix_tested', 'platform.fix_applied', 'platform.fix_verified'].every((a) => fixAudit.includes(a)),
    'fix: every step is in the audit log',
    fixAudit.join(', '),
  );
  await owner
    .getByTestId('doctor-fixes')
    .scrollIntoViewIfNeeded()
    .catch(() => undefined);
  await shot(owner, '15-fix-verified');
  await owner.getByTestId('ai-ask-input').fill('Qaysi maktabda muammo bor?');
  await owner.getByRole('button', { name: 'So‘rash' }).click();
  check(await visible(owner.getByTestId('ai-ask').locator('.ai-turns').getByText('BEPUL-AI').first(), 25_000), 'AI chat: answered (free provider)');
  // Ziyo voice reader: the answer has its one speaker button, ready to read (e2e/voice-reader.mts tests the reading).
  const askSpeakers = owner.getByTestId('ai-ask').locator('.ai-turns [data-testid=speak-btn]');
  check((await askSpeakers.count()) === 1 && (await askSpeakers.first().getAttribute('data-state')) === 'idle', 'AI chat: the answer has one speaker button, ready', String(await askSpeakers.count()));
  const asked = fake.requests.slice(askedBefore);
  check(asked.length >= 1 && asked.every((r) => r.provider === 'groq'), 'AI chat: only the free provider was asked', asked.map((r) => r.provider).join(', '));
  const sent = JSON.stringify(asked.map((r) => r.body));
  check(
    !sent.includes(NEW_DIRECTOR.login) && !sent.includes(OWNER.login) && !sent.includes(APPLY.directorPhone.replace(/\D/g, '')) && !/127\.0\.0\.1/.test(sent),
    'AI chat: no logins, phone numbers or addresses reached the AI',
  );

  // ==================================================================== 9. phones: the owner's new pages, light and dark
  const ownerPhone = await newPage('phone', 'owner (phone)');
  await login(ownerPhone, OWNER.login, OWNER.password);
  for (const path of ['/app', `/app/schools/${school?.id}`, '/app/platform-ai', '/app/applications', '/app/schools']) {
    await ownerPhone.goto(`${BASE}${path}`);
    await waitForQuiet(ownerPhone, { timeout: 45_000 });
    check(await noSideScroll(ownerPhone), `owner (phone): ${path} has no sideways scrolling`);
  }
  await ownerPhone.goto(`${BASE}/app`);
  await waitForQuiet(ownerPhone);
  await sleep(600);
  await shot(ownerPhone, '16-centre-phone');
  await setTheme(ownerPhone, true);
  await shot(ownerPhone, '17-centre-phone-dark');
  await ownerPhone.goto(`${BASE}/app/schools/${school?.id}`);
  await waitForQuiet(ownerPhone);
  await shot(ownerPhone, '18-school-card-phone-dark');

  // ==================================================================== 10. page timing reached the server
  await director.goto(`${BASE}/app/profile`);
  await applicant.goto(`${BASE}/`);
  await waitForQuiet(applicant);
  for (let i = 0; i < 40 && !vitals.includes(204); i++) await sleep(250);
  check(vitals.includes(204), 'page timing: the browsers’ reports are accepted (204)', vitals.join(','));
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
  await fake.close();
  try {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    // a temporary folder, removed by the system later
  }
  process.exit(exitCode);
}
