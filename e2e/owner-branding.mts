/**
 * The platform owner's big panel and the two levels of names and logos, in real browsers (desktop and phone):
 *
 *   - the main site is «28-Global Maktab» for every visitor; only the platform owner changes its name and logo
 *     («Platforma brendi») — a school's director cannot (403);
 *   - a school's director renames their own school and puts its own logo on it (preview → save → back to the
 *     crest): the director, a teacher, a student and a parent of that school see it at once in their open
 *     cabinets (no reload), the school's PDF documents carry the name; the main site and the other school do not;
 *   - «Maktab qo‘shish»: the owner adds a school set up like 28-Maktab (subjects copied, no people) and activates
 *     it; its administrator sees their own school's name;
 *   - «Kirishlar»: sign-ins and failed attempts across schools, «Hozir kim onlayn» with names and schools;
 *   - «AI yordamchi»: findings from rules, words from a FREE provider only (a paid key in the chain is never
 *     used), no logins or addresses sent to the AI; «Barcha sessiyalarini yopish» signs the attacked account
 *     out everywhere on the owner's press; questions; reply drafts (also for a school's application, which is
 *     then approved and activated in one go).
 *
 *   npm run build:site
 *   tsx e2e/owner-branding.mts
 *
 *   E2E_DATABASE_URL  a THROWAWAY database (its name must contain "e2e"; it is wiped):
 *                     default postgres://postgres@localhost:5432/maktab28_owner_e2e
 *   PLAYWRIGHT_MODULE where Playwright is (default 'playwright'); E2E_OUT — screenshots
 *
 * Invented people, TEST-ONLY passwords and keys (the AI answers come from a local stand-in).
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';
import pg from 'pg';
import { startFakeAi } from '../packages/core/src/testing/fake-ai.ts';
import { freePort } from '../scripts/lib/common.mjs';
import { trackRequests, waitForQuiet } from './lib/settle.mjs';

type Page = import('playwright').Page;
type BrowserContext = import('playwright').BrowserContext;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/owner-branding');
const DB = process.env.E2E_DATABASE_URL ?? 'postgres://postgres@localhost:5432/maktab28_owner_e2e';
if (!/e2e/.test(new URL(DB).pathname)) throw new Error('E2E_DATABASE_URL: the database name must contain "e2e" (it is wiped)');
const OWNER = { login: 'qa-platforma', password: 'TEST-ONLY-Owner-Brand1', name: 'Platforma Egasi' };
const DIRECTOR = { login: 'qa-direktor', password: 'TEST-ONLY-Brand-Direktor1' };
const NEW_PASSWORD = 'TestOnly-Brand-Yangi7';
const KEYS = { anthropic: 'sk-ant-e2e-test-only-key-0001', groq: 'gsk_e2etestonlykey0004' };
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

/** A real w×h PNG of one colour (TEST-ONLY picture). */
function png(w: number, h: number, rgb: [number, number, number]): Buffer {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = table[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ======================================================================== the website (AI: a paid key first, a free one after)
const work = mkdtempSync(join(tmpdir(), 'm28-owner-brand-'));
const apiPort = await freePort(4500);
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
fake.reply.groq = 'BEPUL-AI: **Umumiy holat:** bitta hisobga hujum bo‘lgan.\n- Sessiyalarini yoping\n- Parolni almashtirtiring';
fake.reply.anthropic = 'PULLIK-AI javobi — bu yerda hech qachon ishlatilmasligi kerak';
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
  // The chain starts with a PAID provider: the platform assistant must skip it and use the free one.
  AI_PROVIDER: 'anthropic',
  AI_FALLBACK: 'groq',
  ANTHROPIC_API_KEY: KEYS.anthropic,
  ANTHROPIC_BASE_URL: `${fake.url}/anthropic`,
  GROQ_API_KEY: KEYS.groq,
  GROQ_BASE_URL: `${fake.url}/groq/openai/v1`,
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
const created = spawnSync(process.execPath, ['packages/core/dist/scripts/create-admin.js', '--login', DIRECTOR.login, '--name', 'Rahimova Dilnoza'], {
  cwd: ROOT,
  env: { ...env, ADMIN_PASSWORD: DIRECTOR.password },
  encoding: 'utf8',
});
if (created.status !== 0) throw new Error(`create-admin: ${created.stdout}${created.stderr}`);
const BASE = `http://localhost:${apiPort}`;
const API = `http://127.0.0.1:${apiPort}`;

// ======================================================================== browsers
const pwModule = process.env.PLAYWRIGHT_MODULE?.trim() || 'playwright';
const { chromium } = await import(isAbsolute(pwModule) ? pathToFileURL(pwModule).href : pwModule);
const browser = await chromium.launch();
const contexts: BrowserContext[] = [];
const VIEW = {
  desktop: { viewport: { width: 1366, height: 860 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};
/** Requests expected to be refused here (permission probes). */
const PROBE = 'x-e2e-probe';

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
    const probe = r.request().headers()[PROBE] === '1';
    // A logo not uploaded yet answers 404 (the crest is shown); a signed-out page asking who it is gets 401.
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
const seen = async (page: Page, text: string | RegExp, timeout = 15_000) =>
  page
    .getByText(text, { exact: false })
    .first()
    .waitFor({ timeout })
    .then(
      () => true,
      () => false,
    );
/** Waits for the element (Playwright's isVisible does not wait). */
const visible = (l: import('playwright').Locator, timeout = 15_000) =>
  l.waitFor({ timeout }).then(
    () => true,
    () => false,
  );
const shot = (page: Page, name: string) => page.screenshot({ path: join(OUT, `${name}.png`) }).catch(() => undefined);
/** The name in the header of the page (the cabinet's or a public page's). */
const headerName = (page: Page) =>
  page
    .locator('.logo-name')
    .first()
    .innerText()
    .catch(() => '');
/** Waits up to `ms` for the header name to become `want` — without reloading the page. */
async function headerBecomes(page: Page, want: string, ms = 12_000) {
  for (let t = 0; t < ms; t += 250) {
    if ((await headerName(page)).trim() === want) return true;
    await sleep(250);
  }
  return false;
}
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
/** The PDF's author (pdfkit writes it as its own object, UTF-16 when not Latin). */
function pdfAuthor(pdf: Buffer): string | null {
  const raw = pdf.toString('latin1');
  const ref = /\/Author (\d+) 0 R/.exec(raw);
  const body = ref ? new RegExp(`\\n${ref[1]} 0 obj\\n\\(([\\s\\S]*?)\\)\\nendobj`).exec(raw)?.[1] : undefined;
  if (!body) return null;
  const bytes = Buffer.from(body.replace(/\\([()\\])/g, '$1'), 'latin1');
  return bytes[0] === 0xfe && bytes[1] === 0xff ? Buffer.from(bytes.subarray(2)).swap16().toString('utf16le') : bytes.toString('latin1');
}
async function apiLogin(login: string, password: string) {
  const r = await fetch(`${API}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-m28-csrf': '1' }, body: JSON.stringify({ login, password }) });
  return r.status;
}

const SCHOOL_A = 'Chinoz 28-umumta’lim maktabi';
let exitCode = 1;
try {
  // ==================================================================== 1. the main site: «28-Global Maktab»
  const visitor = await newPage('desktop', 'visitor');
  await visitor.goto(`${BASE}/`);
  await waitForQuiet(visitor);
  check((await headerName(visitor)).trim() === '28-Global Maktab', 'main site: the home page shows «28-Global Maktab»', await headerName(visitor));
  check((await visitor.title()).includes('28-Global Maktab'), 'main site: the tab title carries «28-Global Maktab»', await visitor.title());
  await shot(visitor, '01-home');

  // ==================================================================== 2. the director's school and its people
  const director = await newPage('desktop', 'director');
  await login(director, DIRECTOR.login, DIRECTOR.password);
  const startName = (await must(director, 'GET', '/api/public/info')).school.name as string;
  check(startName === '28-Maktab', `the platform's own school starts as «28-Maktab» (not the platform's name): «${startName}»`);
  check((await headerName(director)).trim() === startName, 'director: the cabinet header shows the school’s own name');
  const cls = (await must(director, 'POST', '/api/admin/classes', { name: '5-A', gradeLevel: 5 })).item;
  for (const name of ['Matematika', 'Fizika']) await must(director, 'POST', '/api/admin/subjects', { name });
  const people: Record<string, { login: string; pass: string; name: string }> = {};
  for (const [role, login, name] of [
    ['teacher', 'qa-oqituvchi', 'Karimova Dilnoza'],
    ['student', 'qa-oquvchi', 'Aliyev Jasur'],
    ['parent', 'qa-otaona', 'Aliyeva Malika'],
  ] as const) {
    const r = await must(director, 'POST', '/api/admin/users', { role, login, fullName: name, ...(role === 'student' ? { classId: cls.id } : {}) });
    people[role] = { login, pass: r.temporaryPassword, name };
  }
  const teacher = await newPage('desktop', 'teacher');
  await login(teacher, people.teacher!.login, people.teacher!.pass);
  const student = await newPage('phone', 'student');
  await login(student, people.student!.login, people.student!.pass);
  const parent = await newPage('phone', 'parent');
  await login(parent, people.parent!.login, people.parent!.pass);
  for (const [p, who] of [
    [teacher, 'teacher'],
    [student, 'student (phone)'],
    [parent, 'parent (phone)'],
  ] as const)
    check((await headerName(p)).trim() === startName, `${who}: the cabinet shows the school’s name`, await headerName(p));

  // ==================================================================== 3. the director renames the school — live everywhere
  await director.goto(`${BASE}/app/school`);
  await waitForQuiet(director);
  const brand = director.getByTestId('site-brand');
  await brand.getByLabel('Maktab nomi').fill(SCHOOL_A);
  await brand.getByRole('button', { name: 'Nomni saqlash' }).click();
  check(await seen(director, 'Nom saqlandi'), 'director: «Nomni saqlash» — saved');
  check(await headerBecomes(director, SCHOOL_A), 'director: the header shows the new name without a reload');
  for (const [p, who] of [
    [teacher, 'teacher'],
    [student, 'student (phone)'],
    [parent, 'parent (phone)'],
  ] as const)
    check(await headerBecomes(p, SCHOOL_A), `${who}: the open cabinet shows the new name at once (no reload)`, await headerName(p));
  await shot(student, '02-student-renamed-phone');

  // The logo: preview first, stored only on «Logotipni saqlash».
  const logoFile = join(work, 'logo.png');
  writeFileSync(logoFile, png(300, 200, [242, 196, 90]));
  await brand.getByTestId('site-brand-file').setInputFiles(logoFile);
  check(await seen(director, 'Oldindan ko‘rish — hali saqlanmagan'), 'director: the chosen logo is previewed, not saved yet');
  check((await must(director, 'GET', '/api/admin/school')).school.logoUrl === null, 'director: nothing is stored before «Saqlash»');
  await shot(director, '03-logo-preview');
  await brand.getByTestId('site-brand-save').click();
  check(await seen(director, 'Logotip saqlandi'), 'director: «Logotipni saqlash» — saved');
  const dirIcon = director.locator('img.app-icon-custom').first();
  await dirIcon.waitFor({ timeout: 10_000 }).catch(() => undefined);
  check((await dirIcon.evaluate((i: HTMLImageElement) => i.naturalWidth).catch(() => 0)) === 512, 'director: the logo was fitted whole into 512×512');
  check(((await director.locator('link[rel="icon"]').first().getAttribute('href')) ?? '').includes('/api/public/schools/'), 'director: the tab icon is the school’s own logo');
  const tIcon = teacher.locator('.logo img.app-icon-custom').first();
  check(
    await tIcon.waitFor({ timeout: 12_000 }).then(
      () => true,
      () => false,
    ),
    'teacher: the open cabinet shows the new logo at once',
  );
  check(((await tIcon.getAttribute('src')) ?? '').includes('/api/public/schools/'), 'teacher: the logo is the school’s own address');
  check(await noSideScroll(student), 'student (phone): no sideways scrolling with the new name');

  // The main site is untouched.
  await visitor.reload();
  await waitForQuiet(visitor);
  check((await headerName(visitor)).trim() === '28-Global Maktab', 'main site: still «28-Global Maktab» after the school was renamed');
  check((await visitor.locator('.logo img.app-icon-custom').count()) === 0, 'main site: still the platform’s crest');
  // Documents carry the school's own name.
  const pdf64 = await director.evaluate(async () => {
    const r = await fetch('/api/reports/school?format=pdf');
    const b = new Uint8Array(await r.arrayBuffer());
    let s = '';
    for (const x of b) s += String.fromCharCode(x);
    return btoa(s);
  });
  check(pdfAuthor(Buffer.from(pdf64, 'base64')) === SCHOOL_A, 'director: the school report (PDF) is made in the school’s own name');
  // The main site's name is not the director's to change.
  check((await call(director, 'PUT', '/api/platform/branding', { name: 'Mening saytim' })).status === 403, 'director: the main site’s name is refused (403)');

  // ==================================================================== 4. «Maktab qo‘shish» — a second school, set up like 28-Maktab
  const owner = await newPage('desktop', 'owner');
  await login(owner, OWNER.login, OWNER.password);
  check((await headerName(owner)).trim() === '28-Global Maktab', 'owner: the platform owner’s pages show the main site’s name');
  await owner.goto(`${BASE}/app/schools`);
  await waitForQuiet(owner);
  await owner.getByTestId('school-new').click();
  await owner.fill('#ns-name', 'Yangiyo‘l 5-maktab');
  await owner.fill('#ns-region', 'Toshkent viloyati');
  await owner.fill('#ns-district', 'Yangiyo‘l');
  await owner.fill('#ns-contact', 'Bekov Bekzod');
  await owner.fill('#ns-phone', '+998 90 111 22 33');
  check(await owner.getByTestId('copy-choice').isVisible(), '«Maktab qo‘shish»: «Shu maktab sozlamalaridan nusxa» is offered');
  check(
    await owner
      .locator('[data-part="classes"]')
      .isChecked()
      .then((x) => !x),
    '«Maktab qo‘shish»: classes are not copied unless ticked',
  );
  await owner.fill('#ns-login', 'bek.yangiyol');
  await owner.getByTestId('school-create').click();
  const result = owner.getByTestId('prepare-result');
  check(
    await result.waitFor({ timeout: 20_000 }).then(
      () => true,
      () => false,
    ),
    '«Maktab qo‘shish»: the school is created and activated',
  );
  check(/2 ta fan/.test(await result.innerText()), '«Maktab qo‘shish»: «2 ta fan» copied from 28-Maktab', await result.innerText());
  const tempB = (await owner.getByTestId('temp-password').innerText()).trim();
  await shot(owner, '04-school-added');
  await owner.getByRole('button', { name: 'Saqladim, yopish' }).click();
  const adminB = await newPage('phone', 'admin B');
  await login(adminB, 'bek.yangiyol', tempB);
  check((await headerName(adminB)).trim() === 'Yangiyo‘l 5-maktab', 'school B: its administrator sees their own school’s name', await headerName(adminB));
  const subjectsB = (await must(adminB, 'GET', '/api/admin/subjects')).items.map((s: { name: string }) => s.name).sort();
  check(JSON.stringify(subjectsB) === JSON.stringify(['Fizika', 'Matematika']), 'school B: the subjects came with the copy', JSON.stringify(subjectsB));
  check(
    (await must(adminB, 'GET', '/api/admin/users')).items?.every((u: { login: string }) => u.login === 'bek.yangiyol'),
    'school B: no people were copied',
  );
  await adminB.goto(`${BASE}/app/school`);
  await waitForQuiet(adminB);
  await adminB.getByTestId('site-brand').getByLabel('Maktab nomi').fill('Yangiyo‘l tumani 5-maktab');
  await adminB.getByTestId('site-brand').getByRole('button', { name: 'Nomni saqlash' }).click();
  check(await headerBecomes(adminB, 'Yangiyo‘l tumani 5-maktab'), 'school B: its director renames it — their header follows');
  await sleep(1500);
  check((await headerName(teacher)).trim() === SCHOOL_A, 'school A: its teacher still sees «Chinoz…» (school B touches only itself)');

  // ==================================================================== 5. the main site's brand — the owner only
  await owner.goto(`${BASE}/app/platform-brand`);
  await waitForQuiet(owner);
  const pb = owner.getByTestId('platform-brand');
  await pb.getByLabel('Platforma nomi').fill('Global Maktab Sinov');
  await pb.getByRole('button', { name: 'Nomni saqlash' }).click();
  check(await seen(owner, 'Nom saqlandi'), 'owner: «Platforma brendi» — the main site’s name saved');
  await visitor.reload();
  await waitForQuiet(visitor);
  check((await headerName(visitor)).trim() === 'Global Maktab Sinov', 'main site: shows the owner’s new name');
  check((await headerName(teacher)).trim() === SCHOOL_A, 'school A: the cabinet keeps the school’s own name');
  const platformLogo = join(work, 'platform.png');
  writeFileSync(platformLogo, png(256, 256, [10, 120, 60]));
  await pb.getByTestId('platform-brand-file').setInputFiles(platformLogo);
  await pb.getByTestId('platform-brand-save').click();
  check(await seen(owner, 'Logotip saqlandi'), 'owner: the main site’s logo saved');
  await visitor.reload();
  await waitForQuiet(visitor);
  check(
    (
      (await visitor
        .locator('.logo img.app-icon-custom')
        .first()
        .getAttribute('src')
        .catch(() => null)) ?? ''
    ).includes('/api/public/platform-logo'),
    'main site: shows the platform’s logo',
  );
  await pb.getByRole('button', { name: 'Standart logotipga qaytarish' }).click();
  check(await seen(owner, 'Standart 3D logotip qaytarildi'), 'owner: back to the crest');
  await pb.getByLabel('Platforma nomi').fill('28-Global Maktab');
  await pb.getByRole('button', { name: 'Nomni saqlash' }).click();
  await visitor.reload();
  await waitForQuiet(visitor);
  check((await headerName(visitor)).trim() === '28-Global Maktab', 'main site: back to «28-Global Maktab»');

  // ==================================================================== 6. «Kirishlar» — sign-ins, failed attempts, who is online
  for (let i = 0; i < 5; i++) await apiLogin(people.teacher!.login, `TestOnly-Wrong-${i}`);
  const second = await newPage('desktop', 'teacher (second device)');
  await login(second, people.teacher!.login, NEW_PASSWORD);
  await owner.goto(`${BASE}/app/sign-ins`);
  await waitForQuiet(owner);
  const online = owner.getByTestId('online-list');
  check(await visible(online.getByText(people.student!.name).first()), '«Hozir kim onlayn»: the student is listed by name');
  check(
    await online
      .getByText(SCHOOL_A)
      .first()
      .isVisible()
      .catch(() => false),
    '«Hozir kim onlayn»: with their school',
  );
  await owner.getByRole('button', { name: 'Noto‘g‘ri urinish', exact: true }).click();
  await waitForQuiet(owner);
  const failedRows = owner.getByTestId('signins-table').locator('tr[data-result="failed"]');
  check((await failedRows.count()) >= 5, `«Kirishlar»: the failed attempts are listed (${await failedRows.count()})`);
  check(/127\.0\.0\.x|::…|:…/.test(await failedRows.first().innerText()), '«Kirishlar»: the address is shown with its last part hidden', await failedRows.first().innerText());
  await owner.getByRole('button', { name: 'Hammasi', exact: true }).click();
  await owner.getByTestId('signins-search').fill('bek.yangiyol');
  await sleep(800);
  await waitForQuiet(owner);
  check(
    await owner
      .getByTestId('signins-table')
      .getByText('Kirdi')
      .first()
      .isVisible()
      .catch(() => false),
    '«Kirishlar»: school B’s administrator’s sign-in is there',
  );
  await shot(owner, '05-sign-ins');

  // ==================================================================== 7. «AI yordamchi» — free AI only, actions on the owner's press
  const before = fake.requests.length;
  await owner.goto(`${BASE}/app/platform-ai`);
  await waitForQuiet(owner, { timeout: 45_000 });
  const summary = owner.getByTestId('ai-summary');
  check(await visible(summary.getByText('BEPUL-AI').first(), 30_000), 'AI yordamchi: the report is written by the FREE provider');
  const danger = owner.getByTestId('findings').locator('li[data-level="danger"]').filter({ hasText: people.teacher!.login });
  check(await visible(danger.first()), 'AI yordamchi: the attacked account is a «danger» finding (signed in after 5 wrong tries)');
  await shot(owner, '06-ai');
  await danger.first().getByTestId('action-close_sessions').click();
  await owner.getByTestId('action-confirm').click();
  check(await seen(owner, 'sessiyasi yopildi'), 'AI yordamchi: «Barcha sessiyalarini yopish» on the owner’s press');
  await teacher.goto(`${BASE}/app`);
  await teacher.waitForURL(/\/login/, { timeout: 15_000 }).catch(() => undefined);
  check(teacher.url().includes('/login'), 'the attacked account is signed out on its devices', teacher.url());
  await owner.getByTestId('ai-ask-input').fill('Bugun nima muhim?');
  await owner.getByRole('button', { name: 'So‘rash' }).click();
  check(await visible(owner.getByTestId('ai-ask').locator('.ai-turns').getByText('Sessiyalarini yoping').first(), 20_000), 'AI yordamchi: a question is answered');
  await owner.getByTestId('ai-reply-message').fill('Assalomu alaykum! Maktabimizni platformaga qanday ulaymiz?');
  await owner.getByTestId('ai-reply-make').click();
  check(
    await owner
      .getByTestId('ai-reply-text')
      .inputValue({ timeout: 20_000 })
      .then((v) => v.includes('BEPUL-AI'))
      .catch(() => false),
    'AI yordamchi: «Mening nomimdan javob» drafts a reply to send yourself',
  );
  const asked = fake.requests.slice(before);
  // The chain starts with the paid provider (AI_PROVIDER=anthropic): the assistant skipped it every time.
  check(
    asked.length >= 3 && asked.every((r) => r.provider === 'groq'),
    `AI yordamchi: only the free provider was asked, the paid one first in the chain never (${asked.map((r) => r.provider).join(', ')})`,
  );
  const sent = JSON.stringify(asked.map((r) => r.body));
  check(!sent.includes(people.teacher!.login) && !sent.includes(people.teacher!.name) && !/127\.0\.0\.1/.test(sent), 'AI yordamchi: no login, name or address reached the AI');

  // ==================================================================== 8. an application → reply draft → approve → copy and activate
  const appRes = await fetch(`${API}/api/public/school-applications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-m28-csrf': '1' },
    body: JSON.stringify({ schoolName: '30-maktab', region: 'Xorazm', contactName: 'Rahimov Anvar', contactPhone: '+998 95 777 88 99' }),
  });
  check(appRes.status === 201, 'a school applies from the public form');
  await owner.goto(`${BASE}/app/applications`);
  await waitForQuiet(owner);
  await owner.getByRole('button', { name: 'Ko‘rish' }).first().click();
  await owner.getByTestId('reply-draft-make').click();
  check(
    await owner
      .getByTestId('reply-draft-text')
      .inputValue({ timeout: 20_000 })
      .then((v) => v.includes('BEPUL-AI'))
      .catch(() => false),
    'application: the reply to the applicant is drafted (sent by the owner himself)',
  );
  await owner.getByTestId('app-approve').click();
  await owner.getByTestId('app-approve-yes').click();
  // The activation dialog opens on «Taklif havolasi» (the director chooses their own password); this run takes
  // the other way — the owner makes the first administrator with a temporary password.
  const passwordMode = owner.getByTestId('mode-password');
  check(
    await passwordMode.waitFor({ timeout: 15_000 }).then(
      () => true,
      () => false,
    ),
    'application: approved — straight on to «copy the setup and activate»',
  );
  await passwordMode.click();
  const activate = owner.getByTestId('school-activate');
  await activate.click();
  check(
    await owner
      .getByTestId('temp-password')
      .waitFor({ timeout: 15_000 })
      .then(
        () => true,
        () => false,
      ),
    'application: the school is activated with its first administrator',
  );
  await shot(owner, '07-application-activated');

  // ==================================================================== 9. the owner's new pages on a phone
  const ownerPhone = await newPage('phone', 'owner (phone)');
  await login(ownerPhone, OWNER.login, OWNER.password);
  for (const path of ['/app/sign-ins', '/app/platform-ai', '/app/platform-brand', '/app/schools']) {
    await ownerPhone.goto(`${BASE}${path}`);
    await waitForQuiet(ownerPhone, { timeout: 45_000 });
    check(await noSideScroll(ownerPhone), `owner (phone): ${path} has no sideways scrolling`);
  }
  await shot(ownerPhone, '08-owner-phone-ai');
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
  await fake.close();
  try {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    // a temporary folder, removed by the system later
  }
  process.exit(exitCode);
}
