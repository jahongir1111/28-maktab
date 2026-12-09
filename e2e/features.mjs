/**
 * Browser end-to-end test of the website (server/dist + web/dist, PRODUCTION build): Excel/CSV import,
 * bell schedule, topics with PDF materials, homework linked to a topic, student submission with a
 * photo, teacher review with grade and feedback, certificates and their verification, reports and
 * the activity log — for every role, on desktop and phone sizes, in light and dark themes.
 *
 * It starts server/dist itself on a THROWAWAY database that it drops and recreates (the name must
 * contain "e2e") — never point it at real school data. All people in it are invented test data.
 *
 *   npm run build
 *   PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node e2e/features.mjs
 *   env: E2E_WEB_DB=postgres://postgres@localhost:5433/maktab28_web_e2e  E2E_OUT=e2e/shots/features
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { cancelledLoad, loadBrowser } from './lib/browser.mjs';
import { startHttpsFront } from './lib/https-front.mjs';
import { trackRequests, waitForQuiet } from './lib/settle.mjs';

const kit = await loadBrowser();

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.E2E_WEB_DB ?? 'postgres://postgres@localhost:5433/maktab28_web_e2e';
const OUT = process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/features');
const ADMIN_PASSWORD = 'WebE2eDirektor2026'; // throwaway database only
const NEW_PASSWORD = 'YangiParol2026';
mkdirSync(OUT, { recursive: true });

const passed = [];
const problems = [];
const check = (ok, label, detail = '') => {
  if (ok) passed.push(label);
  else problems.push(`${label}${detail ? ` — ${detail}` : ''}`);
  console.log(`  ${ok ? '✓' : '✗'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
  return ok;
};

// TEST fixtures shared with the server tests: a one-page PDF and a small JPEG with location metadata.
const fixtures = readFileSync(join(ROOT, 'packages/core/src/testing/fixtures.ts'), 'utf8');
const TEST_PDF = Buffer.from(/TEST_PDF = Buffer\.from\(\s*'([^']+)',\s*'latin1'/.exec(fixtures)[1].replace(/\\n/g, '\n'), 'latin1');
const TEST_JPEG = Buffer.from(/TEST_JPEG = Buffer\.from\(\s*'([^']+)',\s*'base64'/.exec(fixtures)[1], 'base64');
const work = mkdtempSync(join(tmpdir(), 'm28-web-e2e-'));
const file = (name, data) => {
  const p = join(work, name);
  writeFileSync(p, data);
  return p;
};
const csv = (rows) => rows.map((r) => r.join(';')).join('\n');

// ---------------- server ----------------
async function freePort() {
  return new Promise((res) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
  });
}

async function resetDatabase() {
  const name = new URL(DB).pathname.slice(1);
  if (!/e2e/.test(name)) throw new Error(`Refusing to reset "${name}": the database name must contain "e2e"`);
  const admin = new URL(DB);
  admin.pathname = '/postgres';
  const c = new pg.Client({ connectionString: admin.toString() });
  await c.connect();
  await c.query(`drop database if exists "${name}" with (force)`);
  await c.query(`create database "${name}"`);
  await c.end();
}

const port = await freePort();
// The browser uses "localhost" (a secure context, so the production cookie flags work over http in
// Chromium); WebKit goes through HTTPS, as on the school's server (lib/https-front.mjs).
const frontPort = kit.https ? await freePort() : null;
const BASE = frontPort ? `https://localhost:${frontPort}` : `http://localhost:${port}`;
let front = null;
const uploads = mkdtempSync(join(tmpdir(), 'm28-web-e2e-uploads-'));
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  ...(process.env.TZ ? { TZ: process.env.TZ } : {}),
  NODE_ENV: 'production',
  HOST: '127.0.0.1',
  PORT: String(port),
  DATABASE_URL: DB,
  PUBLIC_ORIGIN: BASE,
  UPLOAD_DIR: uploads,
  ANTHROPIC_API_KEY: '',
  AI_ENABLED: 'off',
};
let serverLog = '';
let server;

async function startServer() {
  server = spawn(process.execPath, ['server/dist/index.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', (d) => (serverLog += d));
  server.stderr.on('data', (d) => (serverLog += d));
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return;
    } catch {
      // not listening yet
    }
    if (server.exitCode !== null || Date.now() > deadline) throw new Error(`server did not start:\n${serverLog.slice(-2000)}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

async function createAdmin() {
  const p = spawn(process.execPath, ['packages/core/dist/scripts/create-admin.js', '--login', 'direktor', '--name', 'Rahimova Dilnoza'], { cwd: ROOT, env: { ...env, ADMIN_PASSWORD } });
  let o = '';
  p.stdout.on('data', (d) => (o += d));
  p.stderr.on('data', (d) => (o += d));
  const code = await new Promise((r) => p.on('exit', r));
  if (code !== 0) throw new Error(`create-admin failed: ${o}`);
}

// ---------------- browser helpers ----------------
const VIEWPORTS = {
  desktop: { viewport: { width: 1366, height: 860 } },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};
/** Which script wrote a console message (file and line), to tell the app's own errors from the browser's. */
const where = (m) => {
  const { url, lineNumber } = m.location();
  return url ? ` (${url.split('/').pop()}:${lineNumber})` : '';
};
let browser;
const contexts = [];

async function newPage(kind = 'desktop', theme = 'light') {
  const ctx = await browser.newContext({ ...kit.contextFor(VIEWPORTS[kind]), locale: 'uz-UZ', acceptDownloads: true });
  contexts.push(ctx);
  await ctx.addInitScript((t) => {
    try {
      if (!sessionStorage.getItem('e2e-theme-set')) {
        localStorage.setItem('m28-theme', t);
        sessionStorage.setItem('e2e-theme-set', '1');
      }
    } catch {}
  }, theme);
  const page = await ctx.newPage();
  await trackRequests(page);
  page.on('console', (m) => {
    // Failed HTTP loads are judged by the response listener (which knows deliberate probes).
    if (m.type() !== 'error' || m.text().startsWith('Failed to load resource') || cancelledLoad({ message: m.text() }, BASE)) return;
    problems.push(`[console ${kind}/${theme}] ${m.text().slice(0, 200)} @ ${page.url()}${where(m)}`);
  });
  page.on('pageerror', (e) => {
    if (!cancelledLoad(e, BASE)) problems.push(`[pageerror ${kind}/${theme}] ${e.message.slice(0, 200)} @ ${page.url()}`);
  });
  page.on('response', (r) => {
    const probe = r.request().headers()['x-e2e-probe'] === '1';
    if (r.status() >= 500 || (r.status() >= 400 && !probe)) problems.push(`[${r.status()} ${kind}/${theme}] ${r.request().method()} ${r.url().replace(BASE, '')} @ ${page.url().replace(BASE, '')}`);
  });
  return page;
}

/** GET through the signed-in page (same cookies and origin as the app). */
async function fetchInfo(page, url, asText = false) {
  return page.evaluate(
    async ({ url, asText }) => {
      const r = await fetch(url, { headers: { 'x-e2e-probe': '1' } });
      const buf = new Uint8Array(await r.arrayBuffer());
      return {
        status: r.status,
        type: r.headers.get('content-type') ?? '',
        head: String.fromCharCode(...buf.slice(0, 5)),
        size: buf.length,
        text: asText ? new TextDecoder().decode(buf) : null,
      };
    },
    { url, asText },
  );
}
const getJson = (page, url) => page.evaluate(async (u) => (await fetch(u, { headers: { 'x-e2e-probe': '1' } })).json(), url);

async function login(page, user, password) {
  await page.goto(`${BASE}/login`);
  await page.fill('#login', user);
  await page.fill('#password', password);
  await page.click('form button[type=submit]');
  await page.waitForURL(/\/(app|change-password)/, { timeout: 15_000 });
  // The app finishes loading before the next step: navigating at once cancels its half-loaded code, which
  // Safari reports as «Importing a module script failed» (a test artefact, not something a person meets).
  await settle(page);
}

async function firstLogin(page, user, temp) {
  await login(page, user, temp);
  check(page.url().includes('change-password'), `${user}: a temporary password must be changed first`);
  await page.fill('#cur', temp);
  await page.fill('#new', NEW_PASSWORD);
  await page.fill('#rep', NEW_PASSWORD);
  await page.click('form button[type=submit]');
  await page.waitForURL(/\/app$/, { timeout: 15_000 });
  await settle(page);
}

async function settle(page) {
  await waitForQuiet(page);
  await page.waitForFunction(() => !document.querySelector('.skeleton, .spinner'), null, { timeout: 15_000 }).catch(() => undefined);
}

/** Layout check (no element wider than the viewport outside a scroller) + full-page screenshot. */
async function inspect(page, name) {
  await settle(page);
  // Scroll through the page so scroll-reveal sections render before the full-page screenshot.
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 400) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 40));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(700);
  const offenders = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out = [];
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.right <= vw + 1) continue;
      if (getComputedStyle(el).position === 'fixed' && el.closest('[aria-hidden="true"], [inert]')) continue;
      let a = el.parentElement;
      let contained = false;
      while (a && a !== document.body && a !== document.documentElement) {
        if (getComputedStyle(a).overflowX !== 'visible' && a.getBoundingClientRect().right <= vw + 1) {
          contained = true;
          break;
        }
        a = a.parentElement;
      }
      if (!contained) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} right=${Math.round(r.right)}`);
    }
    return { vw, out: out.slice(0, 4) };
  });
  check(offenders.out.length === 0, `${name}: nothing wider than the viewport`, `vw=${offenders.vw}: ${offenders.out.join(', ')}`);
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });
}

async function visible(locator, timeout = 10_000) {
  return locator
    .first()
    .waitFor({ timeout })
    .then(() => true)
    .catch(() => false);
}

async function visit(page, path, name, expectText) {
  await page.goto(`${BASE}${path}`);
  await settle(page);
  if (expectText) check(await visible(page.getByText(expectText, { exact: false })), `${name}: shows "${expectText}"`);
  await inspect(page, name);
}

const btn = (page, name, exact = true) => page.getByRole('button', { name, exact });

/** Import a file on the Import page, check the preview totals and confirm it; returns the job id. */
async function importFile(page, kindLabel, path, expect) {
  await page.goto(`${BASE}/app/import`);
  await settle(page);
  await page.locator('button.kind', { hasText: kindLabel }).click();
  await page.locator('input[type=file]').first().setInputFiles(path);
  await btn(page, 'Tekshirish').click();
  await page.locator('.totals').first().waitFor({ timeout: 20_000 });
  const totals = (await page.locator('.totals').first().innerText()).replace(/\s+/g, ' ');
  check(
    expect.every((e) => totals.includes(e)),
    `import ${kindLabel} (${path.split('/').pop()}): preview ${expect.join(', ')}`,
    totals,
  );
  await btn(page, 'Tasdiqlash va saqlash').click();
  await page
    .getByText(/^Saqlandi/)
    .first()
    .waitFor({ timeout: 30_000 });
  const { items } = await getJson(page, '/api/admin/imports?limit=1');
  check(items[0]?.status === 'committed', `import ${kindLabel}: committed`, items[0]?.status);
  return items[0].id;
}

// ---------------- scenario ----------------
try {
  await resetDatabase();
  await startServer();
  if (frontPort) front = await startHttpsFront(port, frontPort);
  await createAdmin();
  browser = await kit.launch();

  console.log('\nAdmin: imports, bell schedule, timetable');
  const admin = await newPage('desktop', 'light');
  await login(admin, 'direktor', ADMIN_PASSWORD);
  await visit(admin, '/app/import', 'admin-import-empty-desktop-light', 'Yangi import');

  // A wrong file type is refused in the browser before anything is uploaded.
  await admin.locator('input[type=file]').first().setInputFiles(file('eslatma.txt', 'salom'));
  check(await visible(admin.getByText('qabul qilinmaydi', { exact: false }), 3000), 'import: an unsupported file type is refused before upload');
  check(await btn(admin, 'Tekshirish').isDisabled(), 'import: «Tekshirish» stays disabled without a valid file');

  const teachersJob = await importFile(
    admin,
    'O‘qituvchilar',
    file(
      'oqituvchilar.csv',
      csv([
        ['F.I.Sh.', 'Telefon', 'Fan', 'Sinflar'],
        ['Karimov Anvar Olimovich', '90 123 45 67', 'Matematika', '7-A, 7-B'],
        ['Saidova Gulnora', '91 222 33 44', 'Ona tili', '7-A'],
      ]),
    ),
    ['Yangi 2', 'Xato 0'],
  );
  check(await admin.locator('a[href$="credentials.pdf"]').isVisible(), 'import: login slips (PDF) offered after commit');
  await inspect(admin, 'admin-import-committed-desktop-light');

  // «Avtomatik»: the kind is recognised from the column headers; the bad class row is reported, not saved.
  const studentsJob = await importFile(
    admin,
    'Avtomatik',
    file(
      'oquvchilar.csv',
      csv([
        ['F.I.Sh.', 'Sinf', 'Ota-ona F.I.Sh.', 'Ota-ona telefoni'],
        ['Aliyev Vali', '7-A', 'Aliyeva Malika', '90 999 88 77'],
        ['Aliyeva Laylo', '7-A', 'Aliyeva Malika', '90 999 88 77'],
        ['Toshmatov Sardor', '7-B', 'Toshmatova Dilfuza', '93 111 22 33'],
        ['Xato Qator', '15-Z', '', ''],
      ]),
    ),
    ['Yangi 3', 'Xato 1'],
  );
  check((await admin.locator('section[aria-live] h2').innerText()).startsWith('O‘quvchilar'), 'import: auto-detected as students');

  const tt = [['Sinf', 'Kun', 'Dars', 'Vaqt', 'Fan', 'O‘qituvchi', 'Xona']];
  for (const day of ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba']) {
    tt.push(['7-A', day, '1', '08:00-08:45', 'Matematika', 'Karimov A.', '204'], ['7-A', day, '2', '08:50-09:35', 'Ona tili', 'Saidova G.', '205']);
  }
  await importFile(admin, 'Dars jadvali', file('jadval.csv', csv(tt)), ['Yangi 12', 'Xato 0']);
  await importFile(
    admin,
    'Mavzular',
    file(
      'mavzular.csv',
      csv([
        ['Fan', 'Sinf', '№', 'Mavzu', 'Chorak'],
        ['Matematika', '7', '1', 'Natural sonlar', '1'],
        ['Matematika', '7', '2', 'Kasrlar', '1'],
      ]),
    ),
    ['Yangi 2'],
  );
  await visit(admin, '/app/import', 'admin-import-history-desktop-light', 'Import tarixi');
  const history = await admin.locator('section', { has: admin.getByRole('heading', { name: 'Import tarixi' }) }).innerText();
  check(history.split('Saqlangan').length - 1 === 4, 'import history lists the 4 committed imports');

  // Temporary passwords of the imported accounts (only downloadable for one hour after commit).
  const creds = new Map();
  for (const id of [teachersJob, studentsJob]) {
    const r = await fetchInfo(admin, `/api/admin/imports/${id}/credentials.csv`, true);
    check(r.status === 200 && r.type.startsWith('text/csv'), `credentials CSV of import ${id.slice(0, 8)} downloads`, `${r.status} ${r.type}`);
    for (const line of (r.text ?? '').replace(/^﻿/, '').split(/\r?\n/).slice(1).filter(Boolean)) {
      const [fullName, , , loginName, password] = line.split(';');
      creds.set(fullName, { login: loginName, password });
    }
  }
  const slips = await fetchInfo(admin, `/api/admin/imports/${studentsJob}/credentials.pdf`);
  check(slips.status === 200 && slips.type === 'application/pdf' && slips.head === '%PDF-', 'login slips PDF downloads', `${slips.status} ${slips.type} ${slips.head}`);

  await visit(admin, '/app/schedule', 'admin-schedule-desktop-light', 'Qo‘ng‘iroqlar jadvali');
  const grid = await admin.locator('.sched-table').innerText();
  check(grid.includes('08:00') && grid.includes('Matematika') && grid.includes('Ona tili'), 'timetable grid shows imported lessons with bell times');
  // Bell schedule of shift 2 is created and saved; each shift keeps its own rows.
  const saveBells = admin.locator('.bells').getByRole('button', { name: 'Saqlash', exact: true });
  await admin.getByRole('tab', { name: '2-smena' }).click();
  await admin.getByLabel('1-dars boshlanishi').fill('13:40');
  await admin.getByLabel('1-dars tugashi').fill('14:25');
  await btn(admin, 'Dars qo‘shish').click();
  check((await admin.getByLabel('2-dars boshlanishi').inputValue()) === '14:30', 'bell schedule: next lesson proposed after a 5-minute break');
  await admin.getByLabel('2-dars boshlanishi').fill('14:00');
  check((await visible(admin.getByText('2-dars oldingi dars tugamasdan boshlanadi'), 3000)) && (await saveBells.isDisabled()), 'bell schedule: overlapping lessons are caught before saving');
  await admin.getByLabel('2-dars boshlanishi').fill('14:30');
  await admin.getByRole('tab', { name: '1-smena' }).click();
  check((await admin.getByLabel('1-dars boshlanishi').inputValue()) === '08:00', 'bell schedule: switching shift shows that shift’s own times');
  await admin.getByRole('tab', { name: '2-smena' }).click();
  check((await admin.getByLabel('1-dars boshlanishi').inputValue()) === '13:40', 'bell schedule: unsaved edits of shift 2 kept while switching');
  await saveBells.click();
  check(await visible(admin.getByText('Qo‘ng‘iroqlar jadvali saqlandi')), 'bell schedule: save confirmed');
  const times = (await getJson(admin, '/api/lesson-times')).items;
  const shift2 = times
    .filter((x) => x.shift === 2)
    .sort((a, b) => a.lessonNumber - b.lessonNumber)
    .map((x) => `${x.lessonNumber}:${x.startsAt}-${x.endsAt}`);
  check(shift2.join(' ') === '1:13:40-14:25 2:14:30-15:15', 'bell schedule of shift 2 stored', shift2.join(' '));
  check(
    times.some((x) => x.shift === 1 && x.lessonNumber === 2 && x.startsAt === '08:50'),
    'bell times of shift 1 came from the timetable import (unchanged)',
  );
  const classes = (await getJson(admin, '/api/admin/classes')).items;
  const classA = classes.find((c) => c.name === '7-A');
  const ttPdf = await fetchInfo(admin, `/api/timetable/class/${classA.id}?format=pdf`);
  check(ttPdf.status === 200 && ttPdf.type === 'application/pdf' && ttPdf.head === '%PDF-', 'class timetable PDF downloads');

  console.log('\nTeacher: topic PDF, homework linked to the topic');
  const t = creds.get('Karimov Anvar Olimovich');
  const s = creds.get('Aliyev Vali');
  const p = creds.get('Aliyeva Malika');
  if (!check(Boolean(t && s && p), 'login slips contain the teacher, the student and the parent')) throw new Error('credentials missing');
  const teacher = await newPage('desktop', 'light');
  await firstLogin(teacher, t.login, t.password);
  await visit(teacher, '/app/topics', 'teacher-topics-desktop-light', 'Kasrlar');
  await teacher.locator('button.roster-row', { hasText: 'Kasrlar' }).click();
  // Only PDF is accepted for materials.
  await teacher.locator('input[type=file]').first().setInputFiles(file('rasm.jpg', TEST_JPEG));
  check(await visible(teacher.getByText('«rasm.jpg» qabul qilinmaydi', { exact: false }), 3000), 'topic material: a photo is refused (PDF only)');
  await teacher.locator('input[type=file]').first().setInputFiles(file('kasrlar-darslik.pdf', TEST_PDF));
  await teacher.getByLabel('Nomi (ixtiyoriy', { exact: false }).fill('Kasrlar: darslik 3-bob');
  await btn(teacher, 'Yuklash').click();
  check(await visible(teacher.getByText('Material qo‘shildi', { exact: false })), 'topic material: PDF uploaded');
  await teacher.getByRole('button', { name: 'Kasrlar: darslik 3-bob — ko‘rish' }).click();
  check(await visible(teacher.locator('.modal iframe.preview-pdf')), 'PDF material opens in the in-app preview');
  await inspect(teacher, 'teacher-topic-preview-desktop-light');
  await teacher.keyboard.press('Escape');

  await teacher.goto(`${BASE}/app/homework`);
  await settle(teacher);
  await btn(teacher, 'Vazifa berish').click();
  await teacher.selectOption('#hw-a', { label: '7-A — Matematika' });
  await teacher.locator('#hw-topic option', { hasText: 'Kasrlar' }).waitFor({ state: 'attached' });
  await teacher.selectOption('#hw-topic', { label: '2. Kasrlar (📎 1)' });
  await teacher.fill('#hw-t', '15-mashq');
  await teacher.fill('#hw-d', 'Darslikdagi 15-mashqni bajaring.');
  const due = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date(Date.now() + 2 * 86_400_000));
  await teacher.fill('#hw-due', due);
  await btn(teacher, 'Berish').click();
  const hwItem = teacher.locator('.hw-item', { hasText: '15-mashq' });
  check(await visible(hwItem), 'homework given');
  check(await visible(hwItem.locator('.badge', { hasText: 'Kasrlar' }), 3000), 'homework shows its topic');
  await inspect(teacher, 'teacher-homework-desktop-light');

  console.log('\nStudent: timetable, homework submission with a photo, certificate, report');
  const student = await newPage('mobile', 'dark');
  await firstLogin(student, s.login, s.password);
  check((await student.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'student phone: dark theme applied');
  await visit(student, '/app/schedule', 'student-schedule-mobile-dark', '08:00–08:45');
  check(await visible(student.getByText('Karimov Anvar Olimovich'), 3000), 'student timetable shows the teacher');
  check(await visible(student.getByText('204-xona'), 3000), 'student timetable shows the room');
  await visit(student, '/app/homework', 'student-homework-mobile-dark', '15-mashq');
  await student.locator('.hw-card', { hasText: '15-mashq' }).click();
  check(await visible(student.getByText('Mavzu: Kasrlar')), 'homework page shows its topic');
  check(await visible(student.getByText('Kasrlar: darslik 3-bob'), 3000), 'homework page carries the topic PDF');
  await student.locator('form textarea').fill('Javoblar: 1) 3/4  2) 5/6');
  await student.locator('form input[type=file]').setInputFiles(file('daftar.jpg', TEST_JPEG));
  await btn(student, 'Topshirish').click();
  check(await visible(student.locator('.badge', { hasText: 'Tekshirilmoqda' }), 15_000), 'student submitted text + photo');
  check(await visible(student.getByRole('button', { name: 'Qayta topshirish' }), 3000), 'student can still resubmit before review');
  await inspect(student, 'student-homework-detail-mobile-dark');
  // The stored photo is served without its EXIF location text.
  const homeworkId = student.url().split('/').pop();
  const photo = (await getJson(student, `/api/homework/${homeworkId}`)).submission.files[0];
  const photoBytes = await student.evaluate(async (id) => Array.from(new Uint8Array(await (await fetch(`/api/files/${id}`)).arrayBuffer())), photo.id);
  check(photoBytes.length > 100 && !Buffer.from(photoBytes).toString('latin1').includes('GPS 41.31N'), 'uploaded photo: location metadata removed');

  await visit(student, '/app/certificates', 'student-certificates-mobile-dark', 'Sertifikatlar');
  await btn(student, 'Qo‘shish').click();
  await student.fill('#ce-t', 'Matematika olimpiadasi, 1-o‘rin');
  await student.fill('#ce-i', 'Tuman XTB');
  await student.locator('.modal input[type=file]').setInputFiles(file('olimpiada.jpg', TEST_JPEG));
  await student.locator('.modal').getByRole('button', { name: 'Yuklash', exact: true }).click();
  check(await visible(student.locator('.cert', { hasText: 'Matematika olimpiadasi' }).getByText('Tekshiruvda'), 15_000), 'student uploaded a certificate (pending review)');
  await inspect(student, 'student-certificates-pending-mobile-dark');
  await visit(student, '/app/grades', 'student-grades-report-mobile-dark', 'Hisobot');
  const me = (await getJson(student, '/api/auth/session')).user;
  const repPdf = await fetchInfo(student, `/api/reports/student/${me.id}?format=pdf`);
  check(repPdf.status === 200 && repPdf.head === '%PDF-', 'student report PDF downloads');

  console.log('\nTeacher: review with grade and feedback, reports');
  await teacher.goto(`${BASE}/app/homework`);
  await settle(teacher);
  check(await visible(teacher.getByText('Tekshirilmagan javoblar', { exact: false }), 5000), 'teacher sees the waiting-answers banner');
  await teacher.getByRole('link', { name: /Javoblar \(1\)/ }).click();
  check(await visible(teacher.getByText('Javoblar: 1) 3/4')), 'teacher sees the answer text');
  check(await visible(teacher.locator('.review-layout .file-item'), 3000), 'teacher sees the attached photo');
  await teacher.locator('.seg button', { hasText: '5' }).click();
  await teacher.fill('#rv-fb', 'Barakalla, hammasi to‘g‘ri!');
  await btn(teacher, 'Tekshirildi').click();
  check(await visible(teacher.locator('.roster-row', { hasText: 'Aliyev Vali' }).getByText('Tekshirildi')), 'teacher graded the answer with feedback');
  await inspect(teacher, 'teacher-review-desktop-light');
  await visit(teacher, '/app/reports', 'teacher-reports-desktop-light', 'Aliyev Vali');

  console.log('\nParent: the child’s answer with feedback, timetable, certificates, report');
  const parent = await newPage('mobile', 'light');
  await firstLogin(parent, p.login, p.password);
  await parent.locator('a.card').first().waitFor();
  check((await parent.locator('a.card', { hasText: 'Aliyev' }).count()) === 2, 'parent sees both children (linked by the import)');
  await parent.locator('a.card', { hasText: 'Aliyev Vali' }).click();
  await parent.getByRole('tab', { name: 'Vazifalar' }).click();
  await parent.locator('.hw-card', { hasText: '15-mashq' }).click();
  check(await visible(parent.locator('.modal').getByText('Barakalla, hammasi to‘g‘ri!')), 'parent sees the grade feedback');
  check((await parent.locator('.modal').getByRole('button', { name: 'Topshirish' }).count()) === 0, 'parent view is read-only (no submit)');
  await inspect(parent, 'parent-homework-modal-mobile-light');
  await parent.keyboard.press('Escape');
  await parent.getByRole('tab', { name: 'Jadval' }).click();
  check(await visible(parent.getByText('08:00–08:45')), 'parent sees the child’s timetable with times');
  await inspect(parent, 'parent-schedule-mobile-light');
  await parent.getByRole('tab', { name: 'Sertifikatlar' }).click();
  check(await visible(parent.getByText('Matematika olimpiadasi')), 'parent sees the child’s certificate');
  await inspect(parent, 'parent-certificates-mobile-light');
  await parent.getByRole('tab', { name: 'Hisobot' }).click();
  check(await visible(parent.getByText('Umumiy o‘rtacha')), 'parent sees the child’s report');
  await inspect(parent, 'parent-report-mobile-light');
  // A parent cannot read a child that is not linked to them.
  const other = (await getJson(admin, '/api/admin/users?role=student&limit=50')).items.find((u) => u.fullName === 'Toshmatov Sardor');
  const denied = await fetchInfo(parent, `/api/students/${other.id}/homework`);
  check(denied.status === 403 || denied.status === 404, 'parent cannot read another family’s child', String(denied.status));

  console.log('\nAdmin: certificate review, reports, activity log, dashboard');
  await visit(admin, '/app/certificates', 'admin-certificates-desktop-light', 'Matematika olimpiadasi');
  await btn(admin, 'Tasdiqlash').first().click();
  check(await visible(admin.getByText('Tekshiruvni kutayotgan sertifikatlar yo‘q')), 'admin verified the certificate');
  await admin.getByRole('tab', { name: 'Tasdiqlangan' }).click();
  check(await visible(admin.getByText('Matematika olimpiadasi')), 'verified certificate listed under «Tasdiqlangan»');
  await visit(admin, '/app/reports', 'admin-reports-desktop-light', '7-A');
  await admin.locator('tr', { hasText: '7-A' }).getByRole('button', { name: 'Batafsil' }).click();
  check(await visible(admin.getByText('Aliyev Vali')), 'class report lists the students');
  await inspect(admin, 'admin-class-report-desktop-light');
  await admin.goto(`${BASE}/app/audit`);
  await settle(admin);
  await admin.selectOption('#au-group', 'import');
  check(await visible(admin.getByText('Import ma’lumotlari saqlandi')), 'activity log filtered to imports');
  await inspect(admin, 'admin-audit-import-desktop-light');
  await visit(admin, '/app', 'admin-dashboard-desktop-light', 'PDF materiallar');

  console.log('\nPhone + dark pass over the new pages');
  const adminM = await newPage('mobile', 'dark');
  await login(adminM, 'direktor', ADMIN_PASSWORD);
  for (const [path, name, text] of [
    ['/app/import', 'admin-import-mobile-dark', 'Import tarixi'],
    ['/app/schedule', 'admin-schedule-mobile-dark', 'Qo‘ng‘iroqlar jadvali'],
    ['/app/certificates', 'admin-certificates-mobile-dark', 'Sertifikatlar'],
    ['/app/reports', 'admin-reports-mobile-dark', '7-A'],
    ['/app/topics', 'admin-topics-mobile-dark', 'Kasrlar'],
    ['/app/audit', 'admin-audit-mobile-dark', 'Audit jurnali'],
    ['/app', 'admin-dashboard-mobile-dark', 'PDF materiallar'],
  ])
    await visit(adminM, path, name, text);
  const teacherM = await newPage('mobile', 'dark');
  await login(teacherM, t.login, NEW_PASSWORD);
  await visit(teacherM, '/app/homework', 'teacher-homework-mobile-dark', '15-mashq');
  await teacherM
    .getByRole('link', { name: /Javoblar/ })
    .first()
    .click();
  await teacherM.getByText('Javoblar: 1) 3/4').waitFor();
  await inspect(teacherM, 'teacher-review-mobile-dark');
  await visit(teacherM, '/app/topics', 'teacher-topics-mobile-dark', 'Kasrlar');
  await visit(teacherM, '/app/reports', 'teacher-reports-mobile-dark', 'Aliyev Vali');

  console.log('\nAccess rules');
  const teacherImports = await fetchInfo(teacher, '/api/admin/imports');
  check(teacherImports.status === 403, 'a teacher cannot read the import history', String(teacherImports.status));
  const studentSlips = await fetchInfo(student, `/api/admin/imports/${studentsJob}/credentials.csv`);
  check(studentSlips.status === 403, 'a student cannot download login slips', String(studentSlips.status));
  const otherClass = await fetchInfo(student, `/api/timetable/class/${classes.find((c) => c.name === '7-B').id}`);
  check(otherClass.status === 403, 'a student cannot open another class’s timetable', String(otherClass.status));
} catch (err) {
  problems.push(`scenario stopped: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
  console.error(err);
} finally {
  for (const c of contexts) await c.close().catch(() => undefined);
  await browser?.close().catch(() => undefined);
  await front?.close().catch(() => undefined);
  server?.kill('SIGTERM');
  rmSync(work, { recursive: true, force: true });
  rmSync(uploads, { recursive: true, force: true });
  const errors = serverLog.split('\n').filter((l) => /"level":(50|60)/.test(l));
  if (errors.length) problems.push(`server logged ${errors.length} error(s): ${errors[0].slice(0, 300)}`);
  writeFileSync(join(OUT, 'results.json'), JSON.stringify({ passed, problems }, null, 2));
  console.log(`\nWeb features E2E: ${passed.length} passed, ${problems.length} problems`);
  if (problems.length) {
    console.log(problems.map((x) => `  - ${x}`).join('\n'));
    process.exitCode = 1;
  }
}
