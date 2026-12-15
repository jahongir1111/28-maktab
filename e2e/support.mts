/**
 * «Eng katta administrator bilan aloqa» and the owner's Global Support Center (27-bosqich), in real browsers
 * (desktop and phone, light and dark):
 *
 *   - every school role (director, teacher, student, parent) has the menu entry; the platform owner has
 *     «Support Center» with a badge of what waits for them;
 *   - a teacher opens a ticket (type, subject, text, a picture) → number #1001, «Yangi»; a ticket without a type
 *     is refused with a clear message;
 *   - the owner opens it → «Ko‘rib chiqilmoqda» on the teacher's open page (live, no reload), the picture loads;
 *   - an internal note is never shown to the teacher; «AI tahlil» (a FREE provider, names scrubbed) only drafts —
 *     nothing is sent until the owner presses «Yuborish»; the answer reaches the teacher's open page live, with a
 *     speaker button and «o‘qildi» both ways, and a notification;
 *   - a message sent without internet is kept as «Yuborilmadi» and «Qayta yuborish» delivers it once (the same id
 *     twice is saved once);
 *   - statuses and priority from the owner reach the writer live; a closed ticket takes no more messages (409);
 *   - another school's director, and the teacher's own director, cannot read the ticket or its picture; a director
 *     writes «maktab nomidan»; the owner's filters and search (school, #number, name);
 *   - phone layouts without sideways scrolling; the owner's centre in the dark theme.
 *
 *   npm run build
 *   tsx e2e/support.mts
 *
 *   E2E_DATABASE_URL  a THROWAWAY database (its name must contain "e2e"; it is wiped):
 *                     default postgres://postgres@localhost:5432/maktab28_support_e2e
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
type Locator = import('playwright').Locator;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/support');
const DB = process.env.E2E_DATABASE_URL ?? 'postgres://postgres@localhost:5432/maktab28_support_e2e';
if (!/e2e/.test(new URL(DB).pathname)) throw new Error('E2E_DATABASE_URL: the database name must contain "e2e" (it is wiped)');
const OWNER = { login: 'qa-egasi', password: 'TEST-ONLY-Owner-Support1', name: 'Platforma Egasi' };
const DIRECTOR = { login: 'qa-direktor', password: 'TEST-ONLY-Support-Direktor1' };
const NEW_PASSWORD = 'TestOnly-Support-Yangi7';
const KEYS = { groq: 'gsk_e2etestonlykey0027' };
const AI_SUMMARY = 'BEPUL-AI: o‘qituvchi jurnal sahifasini ocha olmayapti; serverda shu sahifa bo‘yicha xato bor.';
const AI_DRAFT = 'Assalomu alaykum! Murojaatingiz (#1001) uchun rahmat. Jurnal sahifasini tekshirdik.\n\nHurmat bilan, 28-Global Maktab platformasi';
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
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => rgb[i % 3]!)]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// ======================================================================== the website (a free AI provider only)
const work = mkdtempSync(join(tmpdir(), 'm28-support-'));
const shotFile = join(work, 'ekran.png');
writeFileSync(shotFile, png(320, 200, [26, 107, 255]));
const apiPort = await freePort(4700);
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
fake.reply.groq = JSON.stringify({ xulosa: AI_SUMMARY, javob: AI_DRAFT });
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
const createdAdmin = spawnSync(process.execPath, ['packages/core/dist/scripts/create-admin.js', '--login', DIRECTOR.login, '--name', 'Rahimova Dilnoza'], {
  cwd: ROOT,
  env: { ...env, ADMIN_PASSWORD: DIRECTOR.password },
  encoding: 'utf8',
});
if (createdAdmin.status !== 0) throw new Error(`create-admin: ${createdAdmin.stdout}${createdAdmin.stderr}`);
const BASE = `http://localhost:${apiPort}`;
// Platform mode for the checks (a «forced» database shows a connection that names no school no school rows).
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
/** Requests this test makes on purpose while offline (the browser reports them as failed). */
let offlineOn = false;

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
    if (offlineOn && /ERR_INTERNET_DISCONNECTED|Failed to fetch|NetworkError|EventSource/i.test(text)) return;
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
const gone = (l: Locator, timeout = 15_000) =>
  l.waitFor({ state: 'detached', timeout }).then(
    () => true,
    () => false,
  );
const shot = (page: Page, name: string, fullPage = false) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage }).catch(() => undefined);
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
async function setTheme(page: Page, dark: boolean) {
  await page.evaluate(
    (t) => {
      document.documentElement.dataset.theme = t;
      localStorage.setItem('m28-theme', t);
      window.dispatchEvent(new CustomEvent('m28-theme', { detail: t }));
    },
    dark ? 'dark' : 'light',
  );
  await sleep(400);
}
/** Text of a ticket's status badge in its open conversation. */
const threadStatus = (page: Page, testId: string) =>
  page
    .getByTestId(testId)
    .locator('.sp-thread-head .badge')
    .first()
    .innerText()
    .catch(() => '');
async function statusBecomes(page: Page, testId: string, want: string, ms = 15_000) {
  for (let t = 0; t < ms; t += 250) {
    if ((await threadStatus(page, testId)).trim() === want) return true;
    await sleep(250);
  }
  return false;
}
const ticketRow = async (number: number) => (await sql.query(`select * from support_tickets where number = $1`, [number])).rows[0];
const messageCount = async (ticketId: string, body: string) =>
  Number((await sql.query(`select count(*)::int as n from support_messages where ticket_id = $1 and body = $2`, [ticketId, body])).rows[0]?.n ?? 0);

let exitCode = 1;
try {
  // ==================================================================== 1. the school's people; the menu entry for every role
  const director = await newPage('desktop', 'director');
  await login(director, DIRECTOR.login, DIRECTOR.password);
  const schoolA = (await must(director, 'GET', '/api/public/info')).school.name as string;
  const cls = (await must(director, 'POST', '/api/admin/classes', { name: '7-B', gradeLevel: 7 })).item;
  const people: Record<string, { login: string; pass: string; name: string }> = {};
  for (const [role, loginName, name] of [
    ['teacher', 'qa-oqituvchi', 'Karimova Dilnoza'],
    ['student', 'qa-oquvchi', 'Aliyev Jasur'],
    ['parent', 'qa-otaona', 'Aliyeva Malika'],
  ] as const) {
    const r = await must(director, 'POST', '/api/admin/users', { role, login: loginName, fullName: name, ...(role === 'student' ? { classId: cls.id } : {}) });
    people[role] = { login: loginName, pass: r.temporaryPassword, name };
  }
  const teacher = await newPage('desktop', 'teacher');
  await login(teacher, people.teacher!.login, people.teacher!.pass);
  const student = await newPage('phone', 'student');
  await login(student, people.student!.login, people.student!.pass);
  const parent = await newPage('phone', 'parent');
  await login(parent, people.parent!.login, people.parent!.pass);
  for (const [page, who] of [
    [director, 'director'],
    [teacher, 'teacher'],
    [student, 'student (phone)'],
    [parent, 'parent (phone)'],
  ] as const) {
    const link = page.locator('nav.nav a[href="/app/support"]');
    check((await link.count()) === 1 && /Eng katta administrator bilan aloqa/.test(await link.innerText()), `${who}: the menu has «Eng katta administrator bilan aloqa»`);
  }

  // ==================================================================== 2. a teacher writes (desktop): validation, then a ticket with a picture
  await teacher.goto(`${BASE}/app/support`);
  await waitForQuiet(teacher);
  check(await visible(teacher.getByText('Hali murojaat yo‘q')), 'teacher: an empty list says so');
  await teacher.getByTestId('support-new').click();
  await teacher.fill('#sp-subject', 'Jurnal sahifasi ochilmayapti');
  await teacher.fill('#sp-body', 'Men Karimova Dilnoza. 7-B sinf jurnali ochilmayapti, «Xatolik» chiqyapti.');
  await teacher.getByTestId('support-send').click();
  check(await visible(teacher.getByRole('alert').filter({ hasText: 'Murojaat turini tanlang' })), 'teacher: a ticket without a type is refused with a clear message');
  await teacher.getByRole('radio', { name: 'Texnik xato' }).click();
  await teacher.getByTestId('support-file').setInputFiles(shotFile);
  check(await visible(teacher.locator('.sp-chip-file', { hasText: 'ekran.png' })), 'teacher: the chosen picture is listed before sending');
  await shot(teacher, '01-new-ticket-teacher');
  await teacher.getByTestId('support-send').click();
  const tThread = teacher.getByTestId('support-thread');
  check(await visible(tThread), 'teacher: after sending, the ticket opens');
  check(/#1001/.test(await tThread.locator('.sp-thread-title').innerText()), 'teacher: the ticket has a number (#1001)');
  check(await statusBecomes(teacher, 'support-thread', 'Yangi'), 'teacher: its status is «Yangi»', await threadStatus(teacher, 'support-thread'));
  check(await visible(tThread.locator('.sp-image img')), 'teacher: the picture is in the conversation');
  const t1 = await ticketRow(1001);
  check(
    t1?.kind === 'tech_error' && t1?.role === 'teacher' && t1?.status === 'new',
    'database: the ticket is saved with its type, the writer’s role and «new»',
    JSON.stringify({ kind: t1?.kind, role: t1?.role, status: t1?.status }),
  );
  const fileId = (await sql.query(`select file_id from support_messages where ticket_id = $1 and file_id is not null`, [t1.id])).rows[0]?.file_id as string | undefined;
  check(Boolean(fileId), 'database: the picture is stored with the ticket');
  await shot(teacher, '02-ticket-sent-teacher');

  // ==================================================================== 3. the owner: badge, list, opening it
  const owner = await newPage('desktop', 'owner');
  await login(owner, OWNER.login, OWNER.password);
  const ownerLink = owner.locator('nav.nav a[href="/app/support-center"]');
  check(/Support Center/.test(await ownerLink.innerText()), 'owner: the menu has «Support Center»');
  check(await visible(ownerLink.locator('.nav-count')), 'owner: the menu shows a badge for the new ticket');
  await owner.goto(`${BASE}/app/support-center`);
  await waitForQuiet(owner);
  const row1 = owner.getByTestId('sc-ticket').filter({ hasText: '#1001' });
  check(await visible(row1), 'owner: the ticket is in the list');
  const rowText = await row1.innerText();
  check(rowText.includes(people.teacher!.name) && rowText.includes('O‘qituvchi') && rowText.includes(schoolA), 'owner: the list shows who wrote it, their role and their school', rowText);
  check((await owner.getByTestId('sc-tab-new').innerText()).includes('1'), 'owner: the «Yangi» tab counts it');
  await shot(owner, '03-centre-list');
  await row1.click();
  const oThread = owner.getByTestId('sc-thread');
  check(await visible(oThread), 'owner: the ticket opens');
  check(await statusBecomes(teacher, 'support-thread', 'Ko‘rib chiqilmoqda'), 'teacher: «Ko‘rib chiqilmoqda» appears on the open page by itself (live)', await threadStatus(teacher, 'support-thread'));
  const ownerSeesInReview = await owner
    .waitForFunction(() => (document.querySelector('[data-testid="sc-status"]') as HTMLSelectElement | null)?.value === 'in_review', null, { timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(ownerSeesInReview, 'owner: the ticket shows «Ko‘rib chiqilmoqda» after opening', await owner.getByTestId('sc-status').inputValue());
  const img = oThread.locator('.sp-image img');
  check(
    (await visible(img)) &&
      (await img.evaluate(
        (el) => new Promise<boolean>((res) => ((el as HTMLImageElement).complete ? res((el as HTMLImageElement).naturalWidth > 0) : el.addEventListener('load', () => res(true), { once: true }))),
      )),
    'owner: the teacher’s picture loads',
  );
  check(await visible(teacher.locator('.sp-msg[data-from="me"] .sp-read').first()), 'teacher: their message shows «o‘qildi» once the owner has read it');

  // ==================================================================== 4. an internal note stays internal
  await owner.getByTestId('sc-internal').check();
  await owner.getByTestId('sc-reply').fill('ICHKI: jurnal moduli loglarini tekshirish kerak');
  await owner.getByTestId('sc-send').click();
  check(await visible(oThread.locator('.sp-msg[data-internal="true"]', { hasText: 'ICHKI: jurnal moduli' })), 'owner: the internal note is saved (marked «Ichki izoh»)');
  await owner.getByTestId('sc-internal').uncheck();
  await sleep(1500);
  check((await tThread.getByText('ICHKI: jurnal moduli').count()) === 0, 'teacher: the internal note never appears on their page');
  const mine = await must(teacher, 'GET', `/api/support/tickets/${t1.id}`);
  check(!JSON.stringify(mine).includes('ICHKI'), 'teacher: the API does not return the internal note either');

  // ==================================================================== 5. «AI tahlil» only drafts
  const before = Number((await sql.query(`select count(*)::int as n from support_messages where ticket_id = $1`, [t1.id])).rows[0].n);
  const aiCalls = fake.requests.filter((r) => r.provider === 'groq').length;
  await owner.getByTestId('sc-analyze').click();
  const ai = owner.getByTestId('sc-ai');
  check(await visible(ai, 20_000), 'owner: «AI tahlil» shows an analysis');
  check((await ai.innerText()).includes('BEPUL-AI'), 'owner: the summary comes from the (free) AI provider', (await ai.innerText()).slice(0, 200));
  check((await owner.locator('#sc-draft').inputValue()) === AI_DRAFT, 'owner: the AI draft is shown, read-only');
  const sentToAi = JSON.stringify(fake.requests.filter((r) => r.provider === 'groq').slice(aiCalls));
  check(sentToAi.length > 2 && !sentToAi.includes('Karimova') && !sentToAi.includes(people.teacher!.login), 'AI: the writer’s name and login are not sent to the AI');
  await sleep(800);
  const after = Number((await sql.query(`select count(*)::int as n from support_messages where ticket_id = $1`, [t1.id])).rows[0].n);
  check(after === before, 'AI: nothing is sent to the user by the analysis', `${before} → ${after}`);
  await owner.getByTestId('sc-use-draft').click();
  check((await owner.getByTestId('sc-reply').inputValue()) === AI_DRAFT, 'owner: «Javob maydoniga qo‘yish» puts the draft into the reply box (not sent)');
  await shot(owner, '04-centre-ai-draft');
  const answer = 'Assalomu alaykum! Jurnal sahifasi tuzatildi, sahifani yangilab ko‘ring.\n\nHurmat bilan, 28-Global Maktab platformasi';
  await owner.getByTestId('sc-reply').fill(answer);
  await owner.getByTestId('sc-send').click();

  // ==================================================================== 6. the answer reaches the teacher live; read receipts both ways
  const reply = tThread.locator('.sp-msg[data-from="owner"]', { hasText: 'Jurnal sahifasi tuzatildi' });
  check(await visible(reply, 20_000), 'teacher: the owner’s answer appears on the open page by itself (live)');
  check(await visible(reply.getByText('Platforma administratori')), 'teacher: the answer is marked «Platforma administratori»');
  check((await reply.getByTestId('speak-btn').count()) === 1, 'teacher: the answer has one speaker button (Ziyo voice reader)');
  check(await statusBecomes(teacher, 'support-thread', 'Javob berildi'), 'teacher: the status becomes «Javob berildi»', await threadStatus(teacher, 'support-thread'));
  check(
    await visible(oThread.locator('.sp-msg[data-from="me"]:not([data-internal])', { hasText: 'Jurnal sahifasi tuzatildi' }).locator('.sp-read'), 20_000),
    'owner: the answer shows «o‘qildi» once the teacher has read it (live)',
  );
  const notes = await must(teacher, 'GET', '/api/notifications');
  check(JSON.stringify(notes).includes('Administrator javob berdi (#1001)'), 'teacher: a notification «Administrator javob berdi (#1001)» (site, app and Telegram)');
  check(await gone(teacher.getByTestId('support-ticket').filter({ hasText: '#1001' }).locator('.nav-count')), 'teacher: the list’s unread badge clears once the open answer is read');
  check(await gone(teacher.locator('nav.nav a[href="/app/support"] .nav-count')), 'teacher: the menu badge clears too');
  await shot(teacher, '05-answer-teacher');

  // ==================================================================== 7. no internet: kept as «Yuborilmadi», sent once with «Qayta yuborish»
  const offlineText = 'Rahmat, endi ishlayapti!';
  offlineOn = true;
  await teacher.context().setOffline(true);
  await teacher.getByTestId('support-reply').fill(offlineText);
  await teacher.getByTestId('support-reply-send').click();
  const failed = tThread.locator('.sp-msg[data-state="failed"]', { hasText: offlineText });
  check(await visible(failed), 'teacher (offline): the message is kept as «Yuborilmadi»');
  check(await visible(failed.getByRole('button', { name: 'Qayta yuborish' })), 'teacher (offline): «Qayta yuborish» is offered');
  await shot(teacher, '06-offline-failed');
  await teacher.context().setOffline(false);
  await sleep(500);
  offlineOn = false;
  await failed.getByRole('button', { name: 'Qayta yuborish' }).click();
  check(await gone(tThread.locator('.sp-msg[data-state]', { hasText: offlineText })), 'teacher: after «Qayta yuborish» it is delivered');
  check(await visible(tThread.locator('.sp-msg[data-from="me"]', { hasText: offlineText })), 'teacher: the delivered message is in the conversation');
  check((await messageCount(t1.id, offlineText)) === 1, 'database: the retried message is saved once');
  check(await visible(oThread.getByText(offlineText), 20_000), 'owner: the teacher’s message appears on the open ticket by itself (live)');
  const twice = { body: 'Bir xil xabar ikki marta', clientId: 'e2e-same-client-id-001' };
  await must(teacher, 'POST', `/api/support/tickets/${t1.id}/messages`, twice);
  await must(teacher, 'POST', `/api/support/tickets/${t1.id}/messages`, twice);
  check((await messageCount(t1.id, twice.body)) === 1, 'API: the same message sent twice (one id) is saved once');

  // ==================================================================== 8. statuses and priority
  await owner.getByTestId('sc-priority').selectOption('urgent');
  check(await visible(owner.getByTestId('sc-ticket').filter({ hasText: '#1001' }).getByText('Shoshilinch')), 'owner: priority «Shoshilinch» shows in the list');
  await owner.getByTestId('sc-status').selectOption('resolved');
  check(await statusBecomes(teacher, 'support-thread', 'Hal qilindi'), 'teacher: «Hal qilindi» appears by itself (live)', await threadStatus(teacher, 'support-thread'));
  check(JSON.stringify(await must(teacher, 'GET', '/api/notifications')).includes('Murojaat #1001: Hal qilindi'), 'teacher: told that the ticket is solved');
  await teacher.getByTestId('support-reply').fill('Yana bitta savol: baholar ham ko‘rinmayapti');
  await teacher.getByTestId('support-reply').press('Enter');
  check(await statusBecomes(teacher, 'support-thread', 'Ko‘rib chiqilmoqda'), 'teacher: writing again reopens a solved ticket («Ko‘rib chiqilmoqda»)', await threadStatus(teacher, 'support-thread'));
  await owner.getByTestId('sc-status').selectOption('closed');
  check(await visible(tThread.getByText('Bu murojaat yopilgan'), 20_000), 'teacher: a closed ticket shows «Bu murojaat yopilgan» instead of the reply box (live)');
  check((await call(teacher, 'POST', `/api/support/tickets/${t1.id}/messages`, { body: 'yopilgandan keyin' })).status === 409, 'API: a closed ticket takes no more messages (409)');
  const audits = (await sql.query(`select action from audit_logs where entity_id = $1 order by created_at`, [t1.id])).rows.map((r) => r.action as string);
  check(
    ['support.note', 'support.reply', 'support.priority', 'support.status'].every((a) => audits.includes(a)),
    'audit: notes, answers, priority and status changes are recorded',
    audits.join(','),
  );

  // ==================================================================== 9. privacy: another school, and the teacher's own director
  const created = await must(owner, 'POST', '/api/platform/schools', {
    name: 'Yangiyo‘l 5-maktab',
    region: 'Toshkent viloyati',
    activate: { adminFullName: 'Bekov Bekzod', adminLogin: 'bek.support' },
  });
  const adminB = await newPage('desktop', 'director B');
  await login(adminB, 'bek.support', created.admin.temporaryPassword);
  check((await must(adminB, 'GET', '/api/support/tickets')).items.length === 0, 'school B: its director sees no tickets of school A');
  check((await call(adminB, 'GET', `/api/support/tickets/${t1.id}`)).status === 404, 'school B: school A’s ticket is not found (404)');
  check([403, 404].includes((await call(adminB, 'GET', `/api/support/files/${fileId}`)).status), 'school B: school A’s picture is refused');
  check((await call(director, 'GET', `/api/support/tickets/${t1.id}`)).status === 404, 'the teacher’s own director cannot read the teacher’s ticket (404)');
  check([403, 404].includes((await call(director, 'GET', `/api/support/files/${fileId}`)).status), 'the teacher’s own director cannot open the picture');
  check((await call(director, 'GET', '/api/platform/support/tickets')).status === 403, 'a director cannot open the Support Center API (403)');

  // ==================================================================== 10. a director writes «maktab nomidan»; the owner's filters and search
  await adminB.goto(`${BASE}/app/support?new=1`);
  await waitForQuiet(adminB);
  await adminB.getByRole('radio', { name: 'Taklif va yangi funksiya' }).click();
  await adminB.fill('#sp-subject', 'Haftalik hisobotni Excelga chiqarish');
  await adminB.fill('#sp-body', 'Direktor sifatida haftalik davomat hisobotini Excel faylga chiqarish imkoniyatini so‘rayman.');
  await adminB.getByText('Maktab nomidan yozish').click();
  await adminB.getByTestId('support-send').click();
  check(await visible(adminB.getByTestId('support-thread')), 'school B: the director’s ticket is sent');
  const t2 = await ticketRow(1002);
  check(t2?.on_behalf_of_school === true && t2?.kind === 'feature', 'database: «maktab nomidan» and the type are saved', JSON.stringify({ on: t2?.on_behalf_of_school, kind: t2?.kind }));
  await owner.goto(`${BASE}/app/support-center`);
  await waitForQuiet(owner);
  await owner.getByTestId('sc-tab-all').click();
  check(await visible(owner.getByTestId('sc-ticket').filter({ hasText: '#1002' })), 'owner: the new ticket from school B is listed');
  await owner.getByLabel('Maktab', { exact: true }).selectOption({ label: 'Yangiyo‘l 5-maktab' });
  await sleep(1200);
  check(
    (await owner.getByTestId('sc-ticket').count()) === 1 && (await owner.getByTestId('sc-ticket').first().innerText()).includes('#1002'),
    'owner: filtering by school shows only that school’s tickets',
  );
  await owner.getByLabel('Maktab', { exact: true }).selectOption({ label: 'Barcha maktablar' });
  await owner.getByTestId('sc-search').fill('#1001');
  await sleep(1200);
  check((await owner.getByTestId('sc-ticket').count()) === 1 && (await owner.getByTestId('sc-ticket').first().innerText()).includes('#1001'), 'owner: search by number (#1001)');
  await owner.getByTestId('sc-search').fill('Bekov');
  await sleep(1200);
  check((await owner.getByTestId('sc-ticket').count()) === 1 && (await owner.getByTestId('sc-ticket').first().innerText()).includes('#1002'), 'owner: search by the writer’s name');
  await owner.getByTestId('sc-search').fill(t1.user_id);
  await sleep(1200);
  check((await owner.getByTestId('sc-ticket').count()) === 1 && (await owner.getByTestId('sc-ticket').first().innerText()).includes('#1001'), 'owner: search by the user’s ID');
  await owner.getByTestId('sc-search').fill('');
  await sleep(800);
  await owner.getByTestId('sc-ticket').filter({ hasText: '#1002' }).click();
  check(await visible(owner.getByTestId('sc-thread').getByText('maktab nomidan')), 'owner: the ticket is marked «maktab nomidan»');
  await setTheme(owner, true);
  await shot(owner, '07-centre-dark');
  await setTheme(owner, false);

  // ==================================================================== 11. phones: a student writes, a parent, the owner's centre
  await student.goto(`${BASE}/app/support`);
  await waitForQuiet(student);
  check(await noSideScroll(student), 'student (phone): the support page has no sideways scrolling');
  await student.getByTestId('support-new').click();
  await student.getByRole('radio', { name: 'Mobil ilova muammosi' }).click();
  await student.fill('#sp-subject', 'Ilovada uy vazifasi ko‘rinmayapti');
  await student.fill('#sp-body', 'Telefonda ilovani ochsam, uy vazifalar bo‘limi bo‘sh chiqyapti.');
  check(await noSideScroll(student), 'student (phone): the form has no sideways scrolling');
  await shot(student, '08-new-ticket-phone', true);
  await student.getByTestId('support-send').click();
  const sThread = student.getByTestId('support-thread');
  check(await visible(sThread), 'student (phone): the ticket is sent and opens');
  check(!(await student.locator('.sp-list').isVisible()), 'student (phone): one pane at a time (the list is hidden while a ticket is open)');
  check(await noSideScroll(student), 'student (phone): the conversation has no sideways scrolling');
  check(!(await student.locator('.page-header').isVisible()), 'student (phone): the open ticket takes the screen (the long page header is hidden)');
  const replyBox = await student.getByTestId('support-reply').boundingBox();
  check(Boolean(replyBox) && replyBox!.y + replyBox!.height <= 844 - 70, 'student (phone): the reply box is on screen without scrolling (above the bottom menu)', JSON.stringify(replyBox));
  check((await student.locator('.ai-fab').count()) === 0, 'student (phone): the floating Ziyo button does not cover the reply box');
  await shot(student, '09-thread-phone');
  await student.getByRole('button', { name: 'Murojaatlar ro‘yxatiga' }).click();
  check(await visible(student.getByTestId('support-ticket').filter({ hasText: '#1003' })), 'student (phone): «orqaga» shows the list with the ticket');
  await parent.goto(`${BASE}/app/support`);
  await waitForQuiet(parent);
  check(await visible(parent.getByText('Hali murojaat yo‘q')), 'parent (phone): the page opens (no tickets yet)');
  check(await noSideScroll(parent), 'parent (phone): no sideways scrolling');
  const ownerPhone = await newPage('phone', 'owner (phone)');
  await login(ownerPhone, OWNER.login, OWNER.password);
  await ownerPhone.goto(`${BASE}/app/support-center`);
  await waitForQuiet(ownerPhone);
  check(await noSideScroll(ownerPhone), 'owner (phone): the Support Center has no sideways scrolling');
  await ownerPhone.getByTestId('sc-ticket').filter({ hasText: '#1003' }).click();
  check(await visible(ownerPhone.getByTestId('sc-thread')), 'owner (phone): a ticket opens');
  check(await noSideScroll(ownerPhone), 'owner (phone): the open ticket has no sideways scrolling');
  await shot(ownerPhone, '10-centre-phone');
  await setTheme(ownerPhone, true);
  await shot(ownerPhone, '11-centre-phone-dark');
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
