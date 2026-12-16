/**
 * The mobile app's new screens end to end — tests (take, autosave, server grading, result), online
 * lessons (the meeting link; the lesson screen playing the uploaded video through a short-lived link;
 * the notification opening the lesson), the library (2-minute file link), Telegram linking and Premium (bought only in the
 * Premium bot: the app opens it, the receipt goes there, the administrator approves),
 * a parent's view of a child's tests, the teacher's results and journal («Erta ketdi» + note),
 * notification settings, the language screen and the platform owner's home.
 *
 * Runs the Expo **web export** (react-native-web) in a phone-sized Chromium, served from the same
 * origin as the API through a small proxy. This is not a phone: native modules (secure storage,
 * the document picker, the PDF viewer) run in their web versions here. Native builds: README.
 *
 * Env: E2E_API (running server), E2E_MOBILE_DIST (output of `expo export --platform web`, built with
 * an empty EXPO_PUBLIC_API_URL), E2E_ADMIN_LOGIN/PASSWORD, E2E_OWNER_LOGIN/PASSWORD, E2E_OUT, and
 * E2E_DATABASE_URL + E2E_UPLOAD_DIR of that server (THROWAWAY "e2e" database): the bots' side
 * (account bot, Premium bot) runs through the same core calls the bots make.
 * TEST-ONLY accounts, Telegram ids, card and receipt.
 */
import { readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { trackRequests, waitForQuiet } from './lib/settle.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const ROOT = resolve(import.meta.dirname, '..');
const API = (process.env.E2E_API ?? 'http://127.0.0.1:4567').replace(/\/+$/, '');
const DIST = resolve(process.env.E2E_MOBILE_DIST ?? join(ROOT, 'mobile/dist-web'));
const PORT = Number(process.env.E2E_MOBILE_PORT ?? 4578);
const BASE = `http://localhost:${PORT}`;
const OUT = process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/mobile');
const ADMIN = { login: process.env.E2E_ADMIN_LOGIN, password: process.env.E2E_ADMIN_PASSWORD };
const OWNER = { login: process.env.E2E_OWNER_LOGIN, password: process.env.E2E_OWNER_PASSWORD };
const NEW_PASSWORD = 'Mobil-E2E-2026a'; // TEST-ONLY
if (!ADMIN.login || !ADMIN.password) throw new Error('E2E_ADMIN_LOGIN / E2E_ADMIN_PASSWORD kerak');
const { E2E_DATABASE_URL: DB_URL, E2E_UPLOAD_DIR: UPLOADS } = process.env;
if (!DB_URL || !UPLOADS || !/e2e/.test(new URL(DB_URL).pathname)) throw new Error('E2E_DATABASE_URL (nomida "e2e") va E2E_UPLOAD_DIR kerak — serverning o‘zi ishlatayotgan qiymatlar');
process.env.DATABASE_URL = DB_URL;
process.env.UPLOAD_DIR = UPLOADS;
const core = (p) => import(pathToFileURL(join(ROOT, 'packages/core/dist', p)).href);
const tgid = await core('services/telegram-identity.js');
const pay = await core('services/payment-requests.js');
const premiumAdmin = await core('services/premium-admin.js');
await tgid.saveBotProfile('account', 'test_only_cod_bot');
await tgid.saveBotProfile('premium', 'test_only_premium_bot');
const TG_STUDENT = 7_303_001; // TEST-ONLY Telegram id

const fixtures = readFileSync(join(ROOT, 'packages/core/src/testing/fixtures.ts'), 'utf8');
const TEST_PDF = Buffer.from(/TEST_PDF = Buffer\.from\(\s*'([^']+)',\s*'latin1'/.exec(fixtures)[1].replace(/\\n/g, '\n'), 'latin1');
const TEST_JPEG = Buffer.from(/TEST_JPEG = Buffer\.from\(\s*'([^']+)',\s*'base64'/.exec(fixtures)[1], 'base64');

const passed = [];
const problems = [];
const check = (ok, label, detail = '') => {
  if (ok) passed.push(label);
  else problems.push(`${label}${detail ? ` — ${detail}` : ''}`);
  console.log(`  ${ok ? '✓' : '✗'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
  return ok;
};

// ---------------------------------------------------------------- same-origin proxy: app + /api
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.css': 'text/css' };
const proxy = createServer(async (req, res) => {
  if (req.url.startsWith('/api/')) {
    // Like a reverse proxy in front of the server: the browser's Host header is kept, so the app and
    // the API are one origin (the server's CSRF check compares Origin with it).
    const up = httpRequest(`${API}${req.url}`, { method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    });
    up.on('error', () => {
      res.writeHead(502);
      res.end();
    });
    req.pipe(up);
    return;
  }
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = normalize(join(DIST, path));
  if (!file.startsWith(DIST)) {
    res.writeHead(403);
    return res.end();
  }
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
  } catch {
    file = join(DIST, 'index.html'); // single-page app: the router reads the address
  }
  const body = await readFile(file).catch(() => readFile(join(DIST, 'index.html')));
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
  res.end(body);
});
await new Promise((r) => proxy.listen(PORT, '127.0.0.1', r));

// ---------------------------------------------------------------- API helpers (the school's own setup)
async function call(token, method, path, body, form) {
  const headers = { accept: 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(method !== 'GET' ? { 'x-m28-csrf': '1' } : {}) };
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${API}${path}`, { method, headers, body: payload });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(data)}`);
  return data;
}
async function signIn(login, password) {
  const r = await call(null, 'POST', '/api/auth/login', { login, password, client: 'mobile' });
  if (!r.user.mustChangePassword) return { token: r.token, user: r.user };
  const c = await call(r.token, 'POST', '/api/auth/change-password', { currentPassword: password, newPassword: NEW_PASSWORD });
  return { token: c.token ?? r.token, user: { ...r.user, mustChangePassword: false } };
}

// ---------------------------------------------------------------- browser helpers
const browser = await chromium.launch();
async function phone({ theme = 'light', token = null, extra = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'uz-UZ', ...extra });
  await ctx.addInitScript(
    ({ theme, token }) => {
      try {
        localStorage.setItem('m28.onboarded', '1');
        localStorage.setItem('m28.theme', theme);
        if (token && !sessionStorage.getItem('e2e-token-set')) {
          localStorage.setItem('m28.session', token);
          sessionStorage.setItem('e2e-token-set', '1');
        }
      } catch {}
      // Links the app opens (meeting, file) are recorded instead of leaving the test.
      window.__opened = [];
      window.open = (u) => {
        window.__opened.push(String(u));
        return null;
      };
    },
    { theme, token },
  );
  const page = await ctx.newPage();
  await trackRequests(page);
  page.on('pageerror', (e) => problems.push(`[page error] ${e.message}`));
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 500) problems.push(`[${r.status()}] ${r.request().method()} ${r.url()}`);
  });
  return page;
}
const opened = (page) => page.evaluate(() => window.__opened ?? []);
async function settle(page) {
  // The live-updates stream stays open, so not 'networkidle': no other request for a moment.
  await waitForQuiet(page).catch(() => undefined);
  await page.waitForTimeout(300);
}
const done = (page) => page.context().close();
async function go(page, path) {
  await page.goto(`${BASE}${path}`);
  await settle(page);
}
const seen = async (page, text, timeout = 10_000) => {
  try {
    // Screens below the current one stay mounted (hidden) in the stack: look for a visible match.
    await page.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor({ timeout });
    return true;
  } catch {
    return false;
  }
};

/** Raw status of an API call (for "must be refused" checks). */
async function statusOf(token, method, path, body) {
  const headers = { accept: 'application/json', authorization: `Bearer ${token}`, ...(method !== 'GET' ? { 'x-m28-csrf': '1' } : {}) };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return res.status;
}
/** Verifies an account with the code the local SMS stand-in "received" (same as a person typing it). */
async function verifyBySms(token, phoneNo) {
  if ((await call(token, 'GET', '/api/me/verification')).verified) return true;
  const SMS = process.env.E2E_SMS_STANDIN;
  if (!SMS) throw new Error('E2E_SMS_STANDIN kerak');
  await call(token, 'POST', '/api/me/verification/send', { phone: `+${phoneNo}` });
  for (let i = 0; i < 50; i++) {
    const { messages } = await (await fetch(`${SMS}/__test__/messages`)).json();
    const code = /\b(\d{6})\b/.exec([...messages].reverse().find((x) => x.phone === phoneNo)?.text ?? '')?.[1];
    if (code) return (await call(token, 'POST', '/api/me/verification/confirm', { code })).verified;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no SMS for ${phoneNo}`);
}

/** Nothing wider than the phone, no broken values on screen, then a screenshot. */
async function shot(page, name) {
  await settle(page);
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const wide = [];
    for (const el of document.body.querySelectorAll('*')) {
      const b = el.getBoundingClientRect();
      if (b.width === 0 || b.height === 0 || b.right <= vw + 1) continue;
      let a = el.parentElement;
      let contained = false;
      while (a && a !== document.body) {
        if (getComputedStyle(a).overflowX !== 'visible' && a.getBoundingClientRect().right <= vw + 1) {
          contained = true;
          break;
        }
        a = a.parentElement;
      }
      if (!contained) wide.push(`${el.tagName.toLowerCase()} right=${Math.round(b.right)}`);
    }
    const junk = (document.body.innerText.match(/\bNaN\b|\bundefined\b|\[object Object\]|\bnull\b/g) ?? []).slice(0, 3);
    return { vw, wide: wide.slice(0, 3), junk };
  });
  check(r.wide.length === 0, `${name}: nothing wider than the phone`, `vw=${r.vw}: ${r.wide.join(', ')}`);
  check(r.junk.length === 0, `${name}: no broken values on screen`, r.junk.join(', '));
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

let exitCode = 0;
try {
  // ======================================================== the school prepares (API, as on the website)
  const admin = await signIn(ADMIN.login, ADMIN.password);
  const A = (m, p, b, f) => call(admin.token, m, p, b, f);
  // The card and the decision on receipts are the platform owner's (2026-12-15), not the school's.
  if (!OWNER.login || !OWNER.password) throw new Error('Set E2E_OWNER_LOGIN and E2E_OWNER_PASSWORD (the platform owner sets the card and approves Premium)');
  const ownerSession = await signIn(OWNER.login, OWNER.password);
  const O = (m, p, b, f) => call(ownerSession.token, m, p, b, f);
  const cls = (await A('POST', '/api/admin/classes', { name: '9-B', gradeLevel: 9 })).item;
  const subj = (await A('POST', '/api/admin/subjects', { name: 'Kimyo' })).item;
  const mk = (role, login, fullName, extra = {}) => A('POST', '/api/admin/users', { role, login, fullName, ...extra });
  const t = await mk('teacher', 'mob-teacher', 'Yusupova Kamola');
  const s = await mk('student', 'mob-student', 'Rahimov Jasur', { classId: cls.id });
  const p = await mk('parent', 'mob-parent', 'Rahimova Nilufar');
  const ta = (await A('POST', '/api/admin/assignments', { teacherId: t.user.id, classId: cls.id, subjectId: subj.id })).item;
  const teacher = await signIn('mob-teacher', t.temporaryPassword);
  const student = await signIn('mob-student', s.temporaryPassword);
  const parent = await signIn('mob-parent', p.temporaryPassword);
  const T = (m, path, b, f) => call(teacher.token, m, path, b, f);

  const exam = (
    await T('POST', '/api/exams', {
      assignmentId: ta.id,
      title: 'Moddalar — nazorat',
      timeLimitMin: 15,
      maxAttempts: 1,
      questions: [
        { type: 'single', text: 'Suvning formulasi qaysi?', options: ['H2O', 'CO2', 'O2'], correct: [0], points: 1 },
        { type: 'true_false', text: 'Kislorod — gaz.', correct: [0], points: 1 },
        { type: 'multiple', text: 'Metallarni belgilang', options: ['Temir', 'Mis', 'Oltingugurt'], correct: [0, 1], points: 2 },
        { type: 'short', text: 'Osh tuzining formulasi?', correct: ['NaCl'], points: 1 },
      ],
    })
  ).exam;
  await T('POST', `/api/exams/${exam.id}/publish`);
  // «Fayldan test»: a Word file with a picture (TEST-ONLY fixture) read by the server; scheduled for
  // tomorrow — the student sees its card, not its questions.
  // Each upload makes its own picture files (a picture belongs to one test only).
  const importDocx = () => {
    const docx = new FormData();
    docx.append('file', new Blob([readFileSync(join(ROOT, 'e2e/fixtures/test-rasmli.docx'))]), 'test-rasmli.docx');
    return call(teacher.token, 'POST', '/api/exams/import', undefined, docx);
  };
  const imported = await importDocx();
  check(imported.questions.length === 2 && Boolean(imported.questions[1].imageId) && imported.summary.errors === 0, 'teacher: the Word file is read (2 questions, a picture, no mistakes)');
  const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date(Date.now() + 86_400_000));
  const questionsOf = (r) => r.questions.map(({ type, text, options, correct, points, imageId }) => ({ type, text, options, correct, points, imageId }));
  const scheduled = (
    await T('POST', '/api/exams/schedule', {
      assignmentId: ta.id,
      title: 'Laboratoriya — ertangi test',
      topic: imported.topic,
      date: tomorrow,
      time: '09:00',
      sourceName: 'test-rasmli.docx',
      questions: questionsOf(imported),
    })
  ).exam;
  check(scheduled.phase === 'scheduled', 'teacher: the imported test is scheduled for tomorrow 09:00');
  // A live lesson starting in 5 minutes («Darsga kirish» is open from 10 minutes before) and a video
  // lesson (a real 4-second WebM) starting in 2 minutes.
  await T('POST', '/api/lessons', {
    assignmentId: ta.id,
    title: 'Kimyoviy reaksiyalar',
    startsAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    durationMin: 45,
    meetingUrl: 'https://meet.google.com/abc-defg-hij',
  });
  const videoLesson = await T('POST', '/api/lessons', {
    assignmentId: ta.id,
    title: 'Oksidlanish — video dars',
    topic: 'Oksidlanish',
    startsAt: new Date(Date.now() + 2 * 60_000).toISOString(),
    durationMin: 45,
    videoUpload: true,
  });
  const vf = new FormData();
  vf.append('file', new Blob([readFileSync(join(ROOT, 'e2e/fixtures/lesson.webm'))], { type: 'video/webm' }), 'oksidlanish.webm');
  await T('POST', `/api/lessons/${videoLesson.id}/video`, undefined, vf);
  const lib = new FormData();
  for (const [k, v] of Object.entries({ title: 'Kimyo 9-sinf darsligi', author: 'I. Asqarov', kind: 'textbook', audience: 'all', gradeLevel: '9' })) lib.append(k, v);
  lib.append('file', new Blob([TEST_PDF], { type: 'application/pdf' }), 'kimyo-9.pdf');
  const book = (await A('POST', '/api/library', undefined, lib)).item;
  await O('PUT', '/api/platform/payment-settings', {
    enabled: true,
    cardNumber: '8600 1234 5678 9012',
    cardHolder: 'TEST-ONLY MAKTAB',
    cardBank: 'Test bank',
    instructions: 'Izohga farzand ismini yozing.',
  });
  // The parent asks to be linked; the administrator checks and approves (never by name alone).
  await call(parent.token, 'POST', '/api/parent/link-requests', { childFirstName: 'Jasur', childLastName: 'Rahimov', parentName: 'Rahimova Nilufar' });
  const lr = (await A('GET', '/api/admin/link-requests?status=pending')).items[0];
  await A('POST', `/api/admin/link-requests/${lr.id}/approve`, { studentId: s.user.id });
  check(true, 'setup: class, accounts, published test, online lesson, library PDF, card payments on, parent linked');

  // ======================================================== the server address (sign-in screen)
  // A phone can be pointed at another 28-Global maktab server — the school's own, or a computer in the same Wi-Fi
  // (`npm run telefon`). Plain http only to a private-network address; an address is kept only after it
  // answered as a 28-Global maktab server; another site at the address is named as such. The stand-in answers the
  // way the address the app was built with answered before the school's server was there.
  const otherSite = createServer((req, res) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      res.end();
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json', ...cors });
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'The page could not be found' } }));
  });
  await new Promise((r) => otherSite.listen(0, '127.0.0.1', r));
  const otherUrl = `http://127.0.0.1:${otherSite.address().port}`;
  const srv = await phone();
  await go(srv, '/login');
  check(await seen(srv, 'Server:'), 'login: the server the app talks to is shown');
  await srv.getByRole('button', { name: /^Server: .*O‘zgartirish$/ }).click();
  check(await seen(srv, 'Server manzili'), 'login: «Server» opens the address dialog');
  const address = srv.getByLabel('Manzil', { exact: true });
  const save = () => srv.getByRole('button', { name: 'Tekshirish va saqlash', exact: true }).click();
  await address.fill('http://example.com');
  await save();
  check(await seen(srv, 'faqat https://'), 'server: plain http to an internet address is refused (passwords stay encrypted)');
  await address.fill(otherUrl);
  await save();
  check(await seen(srv, '28-Global maktab serveri ishlamayapti'), 'server: an address where another site answers is not kept — and is named as such');
  check((await srv.evaluate(() => localStorage.getItem('m28.server'))) === null, 'server: nothing was kept for it');
  await shot(srv, 'm-server-dialog');
  await address.fill(BASE);
  await save();
  check(await seen(srv, 'Server saqlandi'), 'server: a 28-Global maktab server in the same network is checked and kept');
  check(await seen(srv, '(o‘zgartirilgan)'), 'login: a changed server is marked on the sign-in screen');
  check((await srv.evaluate(() => localStorage.getItem('m28.server'))) === BASE, 'server: the address is kept on the phone');
  // The address the app uses answers as another site (28maktab.uz before the school's server was there).
  await srv.evaluate((u) => localStorage.setItem('m28.server', u), otherUrl);
  await go(srv, '/login');
  await srv.getByLabel('Login', { exact: true }).fill('mob-student');
  await srv.getByLabel('Parol', { exact: true }).fill('TEST-ONLY-any-password');
  await srv.getByRole('button', { name: 'Kirish', exact: true }).click();
  check(await seen(srv, '28-Global maktab serveri ishlamayapti', 15_000), 'login: no 28-Global maktab server at the address → said plainly');
  check(!(await seen(srv, 'The page could not be found', 1000)), 'login: the other site’s own text is not shown as the reason');
  await shot(srv, 'm-login-no-server');
  await done(srv);
  otherSite.close();

  // ======================================================== student: sign in through the app's own screen
  const stu = await phone();
  await go(stu, '/login');
  // Signed out, the app is the main site's: «28-Global Maktab» (set only by the platform owner).
  check(await seen(stu, '28-Global Maktab'), 'brand (app): the sign-in screen shows the main site’s name «28-Global Maktab»');
  await stu.getByLabel('Login', { exact: true }).fill('mob-student');
  await stu.getByLabel('Parol', { exact: true }).fill(NEW_PASSWORD);
  await stu.getByRole('button', { name: 'Kirish', exact: true }).click();
  check(await seen(stu, 'Onlayn darslar', 15_000), 'student: signs in on the login screen and reaches the home screen');
  // Signed in: the person's own school's name (what the server gives this account), not the platform's.
  {
    const schoolName = (await call(teacher.token, 'GET', '/api/public/info')).school?.name;
    check(Boolean(schoolName) && (await seen(stu, schoolName)), `brand (app): signed in, the home screen shows the school’s own name («${schoolName}»)`);
  }
  await shot(stu, 'm-student-home');

  // ---- tests: list → take (autosave, server grading) → result
  await stu
    .getByRole('button', { name: /^Testlar/ })
    .first()
    .click();
  check(await seen(stu, 'Moddalar — nazorat'), 'student: the published test is listed');
  check((await seen(stu, 'Yusupova Kamola')) && (await seen(stu, 'Ochiq')), 'student: the card shows the teacher and «Ochiq»');
  check(await seen(stu, 'Laboratoriya — ertangi test'), 'student: the scheduled test is listed too');
  check((await seen(stu, 'Rejalashtirilgan')) && (await seen(stu, 'soat 09:00 da o‘zi ochiladi')), 'student: «Rejalashtirilgan» — it opens by itself tomorrow at 09:00');
  check((await stu.getByRole('button', { name: 'Testni boshlash' }).count()) === 1, 'student: only the open test can be started');
  await shot(stu, 'm-exams-list');
  await stu.getByRole('button', { name: 'Testni boshlash' }).click();
  check(await seen(stu, 'Suvning formulasi qaysi?'), 'student: the test opens with its questions');
  await stu.getByRole('radio', { name: 'H2O', exact: true }).click();
  await stu.getByRole('radio', { name: 'To‘g‘ri', exact: true }).click();
  await stu.getByRole('checkbox', { name: 'Temir', exact: true }).click();
  await stu.getByRole('checkbox', { name: 'Mis', exact: true }).click();
  await stu.getByLabel('4-savol javobi').fill('NaCl');
  check(await seen(stu, 'Saqlangan'), 'student: answers are saved as they are given');
  check(await seen(stu, 'Javob berildi: 4/4'), 'student: answered count');
  await shot(stu, 'm-exam-take');
  // Saved on the server, not only on the phone.
  const mine = await call(student.token, 'GET', '/api/me/exams');
  const moddalar = (r) => r.items.find((e) => e.title === 'Moddalar — nazorat');
  check(moddalar(mine).inProgressId !== null, 'student: the attempt is running on the server');
  await stu.getByRole('button', { name: 'Testni yakunlash' }).click();
  await stu.getByRole('button', { name: 'Yakunlash', exact: true }).click();
  check(await seen(stu, '5/5', 15_000), 'student: the server graded all answers (5/5)');
  await shot(stu, 'm-exam-result');
  const after = await call(student.token, 'GET', '/api/me/exams');
  check(moddalar(after).bestScore === 5 && moddalar(after).canStart === false, 'student: result stored, the only attempt used');

  // ---- a test with a picture, taken while the internet comes and goes
  const pictured = (await T('POST', '/api/exams', { assignmentId: ta.id, title: 'Kimyo: rasmli test', timeLimitMin: 10, maxAttempts: 1, questions: questionsOf(await importDocx()) })).exam;
  await T('POST', `/api/exams/${pictured.id}/publish`);
  await go(stu, '/exams');
  await stu.getByRole('button', { name: 'Testni boshlash' }).click();
  check(await seen(stu, 'Rasmdagi idish nima deyiladi?'), 'student: the picture test opens');
  const picture = stu.getByLabel('2-savol rasmi').locator('img');
  await picture.waitFor({ state: 'attached', timeout: 10_000 });
  check(await picture.evaluate((img) => img.src.startsWith('blob:') && img.complete && img.naturalWidth > 0), 'student: the question picture is loaded with the session (not a public link)');
  await stu.getByRole('radio', { name: 'H2O', exact: true }).click();
  check(await seen(stu, 'Saqlangan'), 'student: the first answer is saved on the server');
  await stu.context().setOffline(true);
  await stu.getByRole('radio', { name: 'Kolba', exact: true }).click();
  check(await seen(stu, 'Internet yo‘q — javoblar telefonda saqlandi'), 'offline: the answer is kept on the phone, to be sent');
  await shot(stu, 'm-exam-offline');
  await stu.getByRole('button', { name: 'Testni yakunlash' }).click();
  await stu.getByRole('button', { name: 'Yakunlash', exact: true }).click();
  // From the press on, the submit carries the answers: no separate save may start (it would race the submit — 409).
  const savesAfterSubmit = [];
  const onSave = (r) => {
    if (r.method() === 'PUT' && /\/api\/exam-attempts\/[0-9a-f-]{36}\/answers$/.test(r.url())) savesAfterSubmit.push(r.url());
  };
  stu.on('request', onSave);
  check(await seen(stu, 'Test topshirilishi kutilmoqda'), 'offline: «Testni yakunlash» waits for the internet');
  await stu.context().setOffline(false);
  // («Javob berildi: 2/2» is on the test screen too: wait for the result screen itself.)
  const graded = await stu
    .waitForURL(/\/attempt\//, { timeout: 30_000 })
    .then(() => seen(stu, '100%'))
    .catch(() => false);
  stu.off('request', onSave);
  check(graded, 'back online: the waiting answer went with the submit by itself — graded 2/2 (100%)');
  check(savesAfterSubmit.length === 0, 'back online: only the submit is sent (it carries the answer) — no separate save racing it', savesAfterSubmit.join(', '));
  const leftover = await stu.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('m28.exam.')));
  check(leftover.length === 0, 'after submitting nothing of the test stays on the phone', leftover.join(', '));

  // ---- online lessons
  await go(stu, '/online-lessons');
  check(await seen(stu, 'Kimyoviy reaksiyalar'), 'student: the online lesson is listed');
  check(await seen(stu, 'Oksidlanish — video dars'), 'student: the video lesson is listed');
  // The live lesson's own card (the innermost block holding its title and a button).
  await stu
    .locator('div', { has: stu.getByText('Kimyoviy reaksiyalar', { exact: true }) })
    .filter({ has: stu.getByRole('button', { name: 'Darsga kirish' }) })
    .last()
    .getByRole('button', { name: 'Darsga kirish' })
    .click();
  check((await opened(stu)).includes('https://meet.google.com/abc-defg-hij'), 'student: «Darsga kirish» opens the teacher’s meeting link');
  await shot(stu, 'm-online-lessons');
  // The video lesson's screen: the video plays through a short-lived link (no token in the address).
  const videoAsked = [];
  stu.on('response', (r) => {
    if (/\/api\/lessons\/[0-9a-f-]{36}\/video\?ticket=/.test(r.url())) videoAsked.push(r.status());
  });
  await stu.getByRole('link', { name: 'Oksidlanish — video dars — dars sahifasi' }).click();
  check(await seen(stu, 'Oksidlanish', 10_000), 'student: the lesson screen opens');
  const mv = stu.locator('video').first();
  const mDuration = await mv
    .waitFor({ timeout: 10_000 })
    .then(() =>
      mv.evaluate(
        (v) =>
          new Promise((done) => {
            if (v.readyState >= 1) return done(v.duration);
            v.addEventListener('loadedmetadata', () => done(v.duration), { once: true });
            v.addEventListener('error', () => done(-1), { once: true });
            setTimeout(() => done(0), 10_000);
          }),
      ),
    )
    .catch(() => 0);
  check(mDuration > 3 && mDuration < 5, 'student: the app’s player loads the lesson video', `duration=${mDuration}`);
  check(
    videoAsked.some((st) => st === 200 || st === 206),
    'the app reads the video through its ticket link',
    videoAsked.join(','),
  );
  await shot(stu, 'm-lesson-video');
  // The lesson's notification opens the same screen.
  await go(stu, '/notifications');
  // The «ONLAYN DARS» card: «Mavzu» is the lesson's topic.
  check(await seen(stu, 'Mavzu: Oksidlanish'), 'student: the lesson’s notification is listed («ONLAYN DARS» card)');
  await stu
    .getByRole('link', { name: /Mavzu: Oksidlanish/ })
    .first()
    .click();
  await stu.waitForURL(/\/lesson\/[0-9a-f-]{36}$/, { timeout: 10_000 }).catch(() => undefined);
  check(/\/lesson\/[0-9a-f-]{36}$/.test(new URL(stu.url()).pathname), 'student: «Ochish» on the notification opens the lesson screen', stu.url());

  // ---- library: the file opens through a 2-minute link without the app's token
  await go(stu, '/library');
  check(await seen(stu, 'Kimyo 9-sinf darsligi'), 'student: the library lists the textbook');
  await stu.getByRole('textbox', { name: 'Qidirish' }).fill('asqarov');
  await stu.getByRole('button', { name: 'Qidirish', exact: true }).click();
  check(await seen(stu, 'Topildi: 1'), 'student: search by author');
  await stu.getByRole('button', { name: 'O‘qish' }).click();
  await stu.waitForFunction(() => (window.__opened ?? []).some((u) => u.includes('/file?ticket=')), null, { timeout: 10_000 }).catch(() => undefined);
  const fileUrl = (await opened(stu)).find((u) => u.includes('/file?ticket='));
  const file = fileUrl ? await fetch(new URL(fileUrl, BASE)) : null;
  const head = file
    ? Buffer.from(await file.arrayBuffer())
        .subarray(0, 5)
        .toString('latin1')
    : '';
  check(file?.status === 200 && head === '%PDF-', 'student: «O‘qish» opens the PDF through a short link (no token in the viewer)', `${file?.status} ${fileUrl}`);
  await shot(stu, 'm-library');

  // ---- Premium: bought only in @super_adminuz_bot — the app links Telegram and opens the bot
  const openedLink = async (page, re) => {
    for (let i = 0; i < 60; i++) {
      const hit = (await opened(page)).find((u) => re.test(u));
      if (hit) return hit;
      await page.waitForTimeout(100);
    }
    return null;
  };
  await go(stu, '/premium');
  check(await seen(stu, 'Telegram akkauntini bog‘lash'), 'student: Premium asks to link Telegram first');
  const premText = (await stu.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ');
  for (const price of ['25 000', '45 000', '240 000', '600 000']) check(premText.includes(price), `app: tariff ${price} so‘m`);
  check(!/\b(Payme|Click|Uzcard|Humo)\b/.test(premText) && !/8600|9012/.test(premText), 'app: no payment gateway and no card number on the Premium screen');
  await shot(stu, 'm-premium-not-linked');
  // «Telegram akkauntini bog‘lash» → the app's Telegram screen; the account bot's side through core.
  await stu.getByRole('button', { name: 'Telegram akkauntini bog‘lash' }).filter({ visible: true }).first().click();
  await stu.waitForURL(/\/telegram/, { timeout: 10_000 });
  await settle(stu);
  await stu.getByRole('button', { name: 'Telegram akkauntini bog‘lash' }).filter({ visible: true }).first().click();
  const vlink = await openedLink(stu, /t\.me\/test_only_cod_bot\?start=v_/);
  check(Boolean(vlink), 'app: the account bot opens with a one-time link', String(vlink));
  const claim = await tgid.claimTelegramVerification(vlink.split('start=v_')[1], { id: TG_STUDENT, chatId: TG_STUDENT, username: 'test_only_mob_student' });
  const vcode = await tgid.identifyForVerification(TG_STUDENT, { kind: 'login', value: 'mob-student' });
  check(claim.ok && vcode.ok, 'account bot: the login is checked, a code is given');
  await stu.getByLabel('Botdan kelgan kod').filter({ visible: true }).first().fill(vcode.code);
  await stu.getByRole('button', { name: 'Tasdiqlash', exact: true }).filter({ visible: true }).first().click();
  check(await seen(stu, 'Telegram akkaunti muvaffaqiyatli ulandi.'), 'app: «Telegram akkaunti muvaffaqiyatli ulandi.»');
  await shot(stu, 'm-telegram-linked');
  await go(stu, '/premium');
  await stu.getByRole('radio', { name: /^1 oy/ }).filter({ visible: true }).first().click();
  await stu.getByRole('button', { name: 'Premium sotib olish' }).filter({ visible: true }).first().click();
  const plink = await openedLink(stu, /t\.me\/test_only_premium_bot\?start=p_/);
  check(/^https:\/\/t\.me\/test_only_premium_bot\?start=p_[A-Za-z0-9_-]{32}$/.test(plink ?? ''), 'app: «Premium sotib olish» opens the Premium bot with a one-time link', String(plink));
  const who = await pay.premiumBotUser(TG_STUDENT, plink.split('start=p_')[1]);
  const order = await pay.createBotOrder(who.user, TG_STUDENT, who.planId);
  check(who.ok && order.plan.months === 1 && order.card.number === '8600 1234 5678 9012', 'Premium bot: the order for 1 month with the card (only in the bot)');
  await go(stu, '/premium');
  check(await seen(stu, `Ochiq buyurtma №${order.number}`), 'app follows the bot: the open order is shown');
  await pay.submitBotReceipt(who.user, { buffer: TEST_JPEG, originalName: 'chek.jpg' });
  const sub1 = await call(student.token, 'GET', '/api/me/subscription');
  check(sub1.premium.active === false, 'student: Premium is not on before the platform owner checks');
  await go(stu, '/premium');
  check(await seen(stu, 'Chek yuborildi'), 'app: «Chek yuborildi» in the payment history');
  await shot(stu, 'm-premium-card');
  const reqs = await O('GET', '/api/platform/payment-requests?status=review');
  await O('POST', `/api/platform/payment-requests/${reqs.items[0].id}/approve`, {});
  await go(stu, '/premium');
  const sub2 = await call(student.token, 'GET', '/api/me/subscription');
  check(sub2.premium.active === true && (await seen(stu, 'Tasdiqlandi')), 'student: approved → Premium on, the order shows «Tasdiqlandi»');
  check(await seen(stu, 'Premiumni uzaytirish'), 'app: with Premium the purchase card offers to extend');
  // The person's own ID — what they tell the administration about Premium (never a username).
  check((await seen(stu, 'Sizning ID raqamingiz')) && (await seen(stu, s.user.id)), 'app: the Premium screen shows the person’s own ID');
  check((await stu.getByRole('button', { name: 'Nusxalash' }).filter({ visible: true }).count()) === 1, 'app: the ID has a copy button');
  await stu.getByText('Obuna holati').filter({ visible: true }).first().scrollIntoViewIfNeeded();
  await shot(stu, 'm-premium-active');
  await done(stu);

  // ---- Premium given free by the platform owner (as @super_adminuz_bot does it): the app says so honestly
  await premiumAdmin.adminGrantPremium(admin.user.id, { userId: p.user.id, duration: { months: 1 }, reason: 'E2E — TEST', opKey: 'e2e-mobile-free', kind: 'grant' });
  const parFree = await phone({ token: parent.token });
  await go(parFree, '/premium');
  const freeSub = await call(parent.token, 'GET', '/api/me/subscription');
  check(freeSub.premium.active === true && freeSub.premium.source === 'free', 'parent: a free Premium is active (source free)');
  check(await seen(parFree, 'Bepul — administrator bergan'), 'app: a free Premium is shown as «Bepul — administrator bergan», no amount');
  await parFree.getByText('Obuna holati').filter({ visible: true }).first().scrollIntoViewIfNeeded();
  await shot(parFree, 'm-premium-free');
  await done(parFree);

  // ======================================================== parent: the child's tests
  const par = await phone({ token: parent.token });
  await go(par, `/child/${s.user.id}`);
  await par.getByRole('tab', { name: 'Testlar' }).click();
  check(await seen(par, '5/5'), 'parent: sees the child’s test result');
  check((await par.getByRole('button', { name: 'Testni boshlash' }).count()) === 0, 'parent: cannot take the child’s test');
  await shot(par, 'm-parent-child-exams');
  await par.getByRole('tab', { name: 'Onlayn darslar' }).click();
  check(await seen(par, 'Kimyoviy reaksiyalar'), 'parent: sees the child’s online lesson');

  // ======================================================== teacher: results and the journal
  const tch = await phone({ token: teacher.token });
  await go(tch, '/exams');
  check(await seen(tch, 'topshirgan 1'), 'teacher: the test shows one submission');
  await tch.getByRole('button', { name: /Moddalar — nazorat/ }).click();
  check(await seen(tch, 'Rahimov Jasur'), 'teacher: the student’s result is listed');
  await shot(tch, 'm-teacher-exam-results');
  await go(tch, '/journal');
  await tch.getByRole('radio', { name: 'Erta ketdi', exact: true }).click();
  await tch.getByLabel('Rahimov Jasur uchun davomat izohi').fill('3-darsdan keyin ketdi');
  await tch.getByRole('button', { name: 'Davomatni saqlash' }).click();
  check(await seen(tch, 'Davomat saqlandi'), 'teacher: attendance saved');
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tashkent' });
  const att = await T('GET', `/api/teacher/attendance?assignmentId=${ta.id}&date=${today}`);
  check(att.items[0]?.status === 'left_early' && att.items[0]?.note === '3-darsdan keyin ketdi', 'teacher: «Erta ketdi» with the note is stored');
  await shot(tch, 'm-journal-left-early');
  await done(tch);

  // ======================================================== settings: notifications and language
  await go(par, '/notification-settings');
  check(await seen(par, 'Telegramda qaysilari kelsin'), 'parent: notification settings open');
  await par.getByRole('switch').nth(1).click();
  await par.getByRole('button', { name: 'Saqlash', exact: true }).click();
  check(await seen(par, 'Sozlamalar saqlandi'), 'parent: settings saved');
  const prefs = await call(parent.token, 'GET', '/api/me/notification-settings');
  check(prefs.categories.filter((c) => !c.telegram).length === 1, 'parent: one kind is muted for Telegram on the server');
  await shot(par, 'm-notification-settings');
  await go(par, '/language');
  check((await par.getByRole('button', { name: /Русский/ }).count()) === 0, 'language: a language the school did not turn on is not offered');
  await shot(par, 'm-language');
  // The administrator turns «Ўзбекча (кирилл)» and Russian on: Russian says how much of it is translated.
  await A('PUT', '/api/admin/settings/languages', { languages: ['uz-Latn', 'uz-Cyrl', 'ru'] });
  await go(par, '/notification-settings');
  await go(par, '/language');
  check(await seen(par, /to‘liq emas · [\d,]+ %/), 'language: Russian says it is not fully translated (and how much)');
  await par.getByRole('button', { name: /Ўзбекча \(кирилл\)/ }).click();
  check(await seen(par, 'Танланган'), 'language: the parent chooses Cyrillic — the app is written in it');
  check((await call(parent.token, 'GET', '/api/auth/me')).user.language === 'uz-Cyrl', 'language: the choice is saved in the profile (website and bots follow)');
  await shot(par, 'm-language-cyrillic');
  // Russian: the app's texts come through its translations; what is not translated stays in Uzbek.
  await par.getByRole('button', { name: /Русский/ }).click();
  check(await seen(par, 'tarjima to‘liq emas'), 'language: choosing Russian says its translation is not complete');
  check((await call(parent.token, 'GET', '/api/auth/me')).user.language === 'ru', 'language: Russian is saved in the profile');
  check(await seen(par, 'Язык', 15_000), 'language: the screen title comes in Russian («Язык»)');
  await shot(par, 'm-language-russian');
  await par.getByRole('button', { name: /O‘zbekcha \(lotin\)/ }).click();
  check(await seen(par, 'Tanlangan'), 'language: back to O‘zbekcha (lotin)');
  await A('PUT', '/api/admin/settings/languages', { languages: ['uz-Latn'] });
  await done(par);

  // ======================================================== «Sinf rahbari» in the app: the administrator taps the teacher, then the class
  const am = await phone({ token: admin.token });
  await go(am, '/home');
  check(await seen(am, 'kishi hozir saytda yoki ilovada'), 'administrator (app): «Hozir onlayn» on the panel with the breakdown');
  check((await am.getByTestId('online-pill').filter({ visible: true }).count()) > 0, 'administrator (app): «Hozir onlayn» in the top bar');
  await shot(am, 'm-online-admin');
  // The narrowest phones (320 px): the name gets «…», the pill keeps the number, nothing leaves the screen.
  const am320 = await phone({ token: admin.token, extra: { viewport: { width: 320, height: 640 } } });
  await go(am320, '/home');
  await am320.getByTestId('online-pill').filter({ visible: true }).first().waitFor({ timeout: 10_000 });
  await shot(am320, 'm-online-admin-320');
  await done(am320);
  await go(am, '/users');
  await am
    .getByRole('button', { name: /^Yusupova Kamola/ })
    .filter({ visible: true })
    .first()
    .click();
  check(await seen(am, 'Hali sinf rahbari emas'), 'administrator (app): the teacher’s sheet says she leads no class yet');
  await am.getByRole('button', { name: 'Sinf rahbari qilish — sinfni tanlash' }).filter({ visible: true }).first().click();
  await am
    .getByRole('button', { name: /^9-B sinfi, sinf rahbari yo‘q/ })
    .filter({ visible: true })
    .first()
    .click();
  check(await seen(am, 'Endi 9-B sinf rahbari'), 'administrator (app): tap the teacher, then 9-B — she becomes 9-B’s homeroom teacher');
  check(await seen(am, 'Sinf rahbari · 1 ta o‘quvchi'), 'administrator (app): the sheet lists 9-B under the classes she leads');
  await shot(am, 'm-homeroom-admin');
  check((await A('GET', '/api/admin/classes')).items.find((c) => c.id === cls.id)?.homeroomTeacherId === t.user.id, 'the server: 9-B’s homeroom teacher is the one tapped');
  check(
    ((await call(teacher.token, 'GET', '/api/notifications')).items ?? []).some((n) => n.kind === 'homeroom.assigned' && n.title === 'Siz 9-B sinfining sinf rahbarisiz'),
    'teacher: told «Siz 9-B sinfining sinf rahbarisiz»',
  );
  await done(am);

  // ======================================================== parents' meeting: the homeroom teacher sets it in the app
  const tm = await phone({ token: teacher.token });
  await go(tm, '/meetings');
  await tm.getByRole('button', { name: 'Ota-onalar majlisi' }).filter({ visible: true }).first().click();
  check(await seen(tm, '1 ta bog‘langan ota-onaga taklif boradi.'), 'teacher (homeroom of 9-B): «Ota-onalar majlisi» → the class and how many linked parents get the invitation');
  await tm.getByLabel('Mavzu', { exact: true }).fill('2-chorak natijalari');
  await tm.getByLabel('Boshlanish vaqti (SS:DD, Toshkent)', { exact: true }).fill('18:30');
  await tm.getByRole('switch', { name: 'Majlis yozib olinadi' }).click();
  await shot(tm, 'm-meeting-new');
  await tm.getByRole('button', { name: 'Majlis belgilash' }).click();
  check(await seen(tm, 'Majlis belgilandi — 1 ta ota-onaga taklif yuborildi'), 'teacher: «Majlis belgilash» — 1 parent invited');
  await tm.waitForURL(/\/meeting\/[0-9a-f-]{36}$/, { timeout: 10_000 }).catch(() => undefined);
  const meetingId = /\/meeting\/([0-9a-f-]{36})$/.exec(new URL(tm.url()).pathname)?.[1];
  check(Boolean(meetingId), 'teacher: the new meeting’s page opens', tm.url());
  // This suite has no LiveKit: the meeting then runs through the website (relay, docs/LIVE.md «0») — the host
  // gets a real «Majlisni boshlash» (it opens 30 minutes before the start), never the old «sozlanmagan» dead end.
  check(
    (await seen(tm, 'Majlisni boshlash')) && (await tm.getByText('Jonli efir serveri sozlanmagan', { exact: false }).filter({ visible: true }).count()) === 0,
    'teacher: without LiveKit the meeting still has «Majlisni boshlash» (through the website), no «server sozlanmagan»',
  );
  const invite = (await call(parent.token, 'GET', '/api/notifications')).items?.find((n) => n.kind === 'meeting.invite');
  check(
    Boolean(invite) && /9-B/.test(`${invite?.title} ${invite?.body}`) && /18:30/.test(invite?.body ?? '') && /2-chorak natijalari/.test(invite?.body ?? ''),
    'parent: the invitation names the class, the time and the topic',
    JSON.stringify(invite ?? null).slice(0, 300),
  );
  check(/yozib olinadi/i.test(invite?.body ?? ''), 'parent: the invitation says beforehand that the meeting is recorded');
  check((await statusOf(student.token, 'GET', `/api/meetings/${meetingId}`)) === 404, 'student: cannot open the parents’ meeting');

  const pm = await phone({ token: parent.token });
  await go(pm, '/meetings');
  check(
    (await seen(pm, '2-chorak natijalari')) && (await seen(pm, 'Yozib olinadi')) && (await seen(pm, 'Javobingiz: Javob bermagan')),
    'parent (app): the meeting with «Yozib olinadi» and «Javob bermagan»',
  );
  await pm
    .getByRole('button', { name: /^Qatnashaman/ })
    .filter({ visible: true })
    .first()
    .click();
  check(await seen(pm, 'Javobingiz qayd etildi: Qatnashaman'), 'parent: «Qatnashaman» is recorded');
  check((await call(parent.token, 'GET', `/api/meetings/${meetingId}`)).myRsvp === 'going', 'the server: the answer is «going»');
  await pm
    .getByRole('button', { name: /^Bandman/ })
    .filter({ visible: true })
    .first()
    .click();
  check(await seen(pm, 'Javobingiz qayd etildi: Bandman'), 'parent: «Bandman» replaces it');
  check((await call(parent.token, 'GET', `/api/meetings/${meetingId}`)).myRsvp === 'busy', 'the server: «Bandman» — not attending is recorded');
  await shot(pm, 'm-meetings-parent');
  await done(pm);
  await go(tm, `/meeting/${meetingId}`);
  check((await seen(tm, 'Ota-onalar (1)')) && (await seen(tm, 'Bandman')), 'teacher: the meeting page lists the parent’s answer «Bandman»');
  await shot(tm, 'm-meeting-host');
  // Cancelling needs no media server; it asks first, then the parents are told.
  await tm.getByRole('button', { name: 'Majlisni bekor qilish' }).filter({ visible: true }).first().click();
  check(await seen(tm, 'Majlis bekor qilinsinmi?'), 'teacher: «Majlisni bekor qilish» asks for confirmation first');
  await tm.getByRole('button', { name: 'Majlisni bekor qilish' }).filter({ visible: true }).last().click();
  check(await seen(tm, 'Majlis bekor qilindi — ota-onalarga xabar yuborildi'), 'teacher: the meeting is cancelled');
  const cancelled = await call(parent.token, 'GET', `/api/meetings/${meetingId}`);
  const cancelNote = (await call(parent.token, 'GET', '/api/notifications')).items?.find((n) => n.kind === 'meeting.cancelled');
  check(cancelled.status === 'cancelled' && Boolean(cancelNote), 'the server: cancelled, and the parent is told', JSON.stringify({ st: cancelled.status, note: Boolean(cancelNote) }));
  await done(tm);

  // ======================================================== «Jonli efir» in the app (no LiveKit here: through the website)
  const lv = await phone({ token: teacher.token });
  await go(lv, '/more');
  await lv.getByText('Jonli efir', { exact: true }).filter({ visible: true }).first().click();
  check(await seen(lv, 'Rejalashtirilgan jonli efir yo‘q'), 'teacher (app): «Jonli efir» in the menu opens the live lessons (none planned)');
  check(
    (await lv.getByText('Jonli efir serveri hali sozlanmagan', { exact: false }).filter({ visible: true }).count()) === 0,
    'teacher (app): without LiveKit live still works (through the website) — no «server sozlanmagan» warning',
  );
  await shot(lv, 'm-live-section');
  // The teacher plans a stream in the app: class, name, topic, the school's date and time. The screen opens on
  // «Hozir boshlash» (one press); planning is the second choice.
  await lv.getByRole('button', { name: 'Jonli efir: hozir yoki rejalashtirish' }).filter({ visible: true }).first().click();
  check(await seen(lv, 'Hozir jonli efirni boshlash'), 'teacher (app): the screen opens on «Hozir boshlash»');
  await lv.getByRole('tab', { name: 'Rejalashtirish' }).filter({ visible: true }).first().click();
  check(await seen(lv, 'Efirni faqat 9-B · Kimyo o‘quvchilari ko‘radi.'), 'teacher (app): the stream is for the chosen class only');
  await lv.getByLabel('Dars nomi', { exact: true }).fill('Elektr toki — jonli dars');
  await lv.getByLabel('Mavzu (ixtiyoriy)', { exact: true }).fill('Om qonuni');
  await shot(lv, 'm-live-new');
  await lv.getByRole('button', { name: 'Jonli efirni rejalashtirish' }).filter({ visible: true }).first().click();
  check(await seen(lv, 'Jonli efir rejalashtirildi — sinfga xabar yuborildi'), 'teacher (app): «Jonli efirni rejalashtirish» saves it and tells the class');
  await lv.waitForURL(/\/lesson\/[0-9a-f-]{36}$/, { timeout: 10_000 }).catch(() => undefined);
  const liveId = /\/lesson\/([0-9a-f-]{36})$/.exec(new URL(lv.url()).pathname)?.[1];
  const planned = liveId ? (await call(teacher.token, 'GET', `/api/lessons/${liveId}`)).item : null;
  check(
    planned?.liveMode === 'platform' && planned?.title === 'Elektr toki — jonli dars' && planned?.time === '09:00',
    'the server: a platform stream for tomorrow 09:00',
    JSON.stringify(planned ?? {}).slice(0, 200),
  );
  check(
    (await call(student.token, 'GET', '/api/lessons?scope=upcoming')).items.some((l) => l.id === liveId),
    'student: sees the planned stream',
  );
  check(await seen(lv, 'Efir hali boshlanmagan'), 'teacher (app): the lesson page waits for the start');
  // Cancelling asks first, then the class is told.
  await lv.getByRole('button', { name: 'Efirni bekor qilish' }).filter({ visible: true }).first().click();
  check(await seen(lv, 'Efir bekor qilinsinmi?'), 'teacher (app): «Efirni bekor qilish» asks for confirmation');
  await lv.getByRole('button', { name: 'Efirni bekor qilish' }).filter({ visible: true }).last().click();
  check(await seen(lv, 'Efir bekor qilindi — o‘quvchilarga xabar yuborildi'), 'teacher (app): the stream is cancelled');
  const cancelledLesson = (await call(teacher.token, 'GET', `/api/lessons/${liveId}`)).item;
  const told = (await call(student.token, 'GET', '/api/notifications')).items?.some((n) => n.title === 'Onlayn dars bekor qilindi' && n.link === `/app/lessons/${liveId}`);
  check(cancelledLesson?.status === 'cancelled' && told, 'the server: cancelled, and the student is told', JSON.stringify({ st: cancelledLesson?.status, told }));
  await done(lv);

  // ======================================================== live location: the parent asks, the child agrees and shares
  check(await verifyBySms(parent.token, '998935550101'), 'parent: account verified with the SMS code');
  check(await verifyBySms(student.token, '998935550102'), 'student: account verified');
  const pl = await phone({ token: parent.token });
  await go(pl, `/child/${s.user.id}`);
  await pl.getByRole('tab', { name: 'Joylashuv' }).click();
  await pl.getByRole('button', { name: 'Rozilik so‘rash' }).filter({ visible: true }).first().click();
  check(await seen(pl, 'So‘rov farzandingizga yuborildi'), 'parent (app): asks the child for consent');
  const sl = await phone({ token: student.token, extra: { permissions: ['geolocation'], geolocation: { latitude: 41.299496, longitude: 69.240073, accuracy: 15 } } });
  await go(sl, '/home');
  check(await seen(sl, 'Joylashuv so‘rovi: «Ota-onam joylashuvimni ko‘rishiga ruxsat berish»'), 'student (app): the parent’s request shows above every screen');
  await sl.getByRole('button', { name: 'Joylashuv so‘rovi — javob berish' }).click();
  await sl.waitForURL(/\/location$/, { timeout: 10_000 }).catch(() => undefined);
  check(await seen(sl, 'Rahimova Nilufar joylashuvingizni ko‘rishni so‘radi'), 'student (app): tapping it opens the «Joylashuv» screen with the request');
  check(await seen(sl, 'Ota-onam joylashuvimni ko‘rishiga ruxsat berish'), 'student: the request reads «Ota-onam joylashuvimni ko‘rishiga ruxsat berish»');
  await sl.getByRole('button', { name: 'Roziman' }).filter({ visible: true }).first().click();
  check(await seen(sl, 'Rozilik berildi — joylashuv ota-onangizga ulashiladi'), 'student: consent given — the sharing starts by itself');
  check((await seen(sl, 'Telefon ruxsati:')) && (await seen(sl, 'GPS:')) && (await seen(sl, 'Internet: bor')), 'student: phone permission, GPS and internet status are shown');
  check(await seen(sl, 'Joylashuvingiz ota-onangizga ulashilmoqda — doimiy, faqat ota-onangiz to‘xtatadi'), 'student: the red strip says it is shared and who stops it (every screen)');
  let livePos = null;
  for (let i = 0; i < 40 && !livePos?.live; i++) {
    livePos = (await call(parent.token, 'GET', `/api/parent/children/${s.user.id}/location`)).position;
    if (!livePos?.live) await new Promise((r) => setTimeout(r, 250));
  }
  check(Boolean(livePos?.live) && Math.abs(livePos.lat - 41.299496) < 1e-4 && livePos.source === 'app', 'the server: the phone’s GPS point arrives, live, from the app', JSON.stringify(livePos));
  check((await seen(sl, 'Oxirgi yuborilgan:')) && !(await seen(sl, 'Hozircha joylashuv yuborilmagan', 1500)), 'student: the screen shows the point just sent (no stale «yuborilmagan»)');
  await shot(sl, 'm-location-sharing');
  await go(sl, '/home');
  check(await seen(sl, 'Joylashuvingiz ota-onangizga ulashilmoqda'), 'student: the strip stays on other screens too');
  await go(pl, `/child/${s.user.id}`);
  await pl.getByRole('tab', { name: 'Joylashuv' }).click();
  check((await seen(pl, 'jonli')) && (await seen(pl, '41.29950')) && (await seen(pl, 'Oxirgi yangilanish: hozirgina')), 'parent (app): the child’s live point with the time of the last update');
  // This browser reports no real battery (a desktop stand-in): the parent is told so — never a guessed number.
  check(await seen(pl, 'Batareya holati mavjud emas'), 'parent (app): «Batareya holati mavjud emas» when the device gives no reading');
  await shot(pl, 'm-location-parent');
  check((await statusOf(teacher.token, 'GET', `/api/parent/children/${s.user.id}/location`)) === 403, 'teacher: cannot see a child’s location');
  await go(sl, '/location');
  check(await seen(sl, 'Rozilik shartiga ko‘ra ulashishni faqat ota-onangiz to‘xtatadi'), 'student (app): only a parent stops it — said on the screen');
  check((await sl.getByRole('button', { name: 'To‘xtatish', exact: true }).filter({ visible: true }).count()) === 0, 'student (app): no «To‘xtatish» button');
  check((await statusOf(student.token, 'DELETE', '/api/me/location/share')) === 403, 'the server: the child cannot stop it (403)');
  await go(pl, `/child/${s.user.id}`);
  await pl.getByRole('tab', { name: 'Joylashuv' }).click();
  await pl.getByRole('button', { name: 'Ulashishni to‘xtatish' }).filter({ visible: true }).first().click();
  check(await seen(pl, 'Ulashish to‘xtatildi — farzandingizga xabar berildi'), 'parent (app): «Ulashishni to‘xtatish» pauses it');
  const afterStop = (await call(parent.token, 'GET', `/api/parent/children/${s.user.id}/location`)).position;
  check(afterStop === null, 'the server: after the pause, no point is kept', JSON.stringify(afterStop));
  check((await statusOf(student.token, 'POST', '/api/me/location', { lat: 41.3, lng: 69.2, accuracy: 10, source: 'app' })) === 409, 'the server: points while paused are refused');
  await pl.getByRole('button', { name: 'Kuzatishni butunlay bekor qilish' }).filter({ visible: true }).first().click();
  // The tap sends the request; the server is asked once it has answered (no toast here to wait for) — up to 6 s.
  let revoked = await call(parent.token, 'GET', `/api/parent/children/${s.user.id}/location`);
  for (let i = 0; i < 40 && revoked.consent?.status !== 'revoked'; i++) {
    await new Promise((r) => setTimeout(r, 150));
    revoked = await call(parent.token, 'GET', `/api/parent/children/${s.user.id}/location`);
  }
  check(
    revoked.position === null && revoked.consent?.status === 'revoked',
    'the server: the parent withdrew the consent, no point kept',
    JSON.stringify({ c: revoked.consent?.status, p: revoked.position }),
  );
  await done(sl);
  await done(pl);

  // ======================================================== the free 3-day Premium trial (once, no card)
  const tr = await mk('student', 'mob-trial', 'Qodirova Madina', { classId: cls.id });
  const trial = await signIn('mob-trial', tr.temporaryPassword);
  const tp = await phone({ token: trial.token });
  await go(tp, '/premium');
  check(await seen(tp, '3 kun Premium — bepul'), 'app: the once-only free 3-day trial is offered');
  await tp.getByText('3 kun Premium — bepul').filter({ visible: true }).first().scrollIntoViewIfNeeded();
  await shot(tp, 'm-premium-trial');
  await tp.getByRole('button', { name: 'Bepul sinovni boshlash' }).filter({ visible: true }).first().click();
  check(await seen(tp, 'Bepul sinov boshlandi — 3 kun Premium'), 'app: the trial starts with one tap (no card)');
  const tsub = await call(trial.token, 'GET', '/api/me/subscription');
  const days = (new Date(tsub.premium.until).getTime() - Date.now()) / 86_400_000;
  check(
    tsub.premium.active && tsub.premium.source === 'trial' && tsub.trial.available === false && days > 2.9 && days <= 3.01,
    'the server: 3 days of Premium from the trial, never offered again',
    JSON.stringify({ p: tsub.premium, t: tsub.trial }),
  );
  check(await seen(tp, 'Bepul sinov davom etmoqda'), 'app: «Bepul sinov davom etmoqda — … gacha», ends by itself, no charge');
  check((await statusOf(trial.token, 'POST', '/api/me/premium/trial')) === 409, 'the server: a second trial is refused');
  await done(tp);

  // ======================================================== platform owner
  if (OWNER.login && OWNER.password) {
    const owner = await signIn(OWNER.login, OWNER.password);
    const own = await phone({ token: owner.token });
    await go(own, '/home');
    check(await seen(own, 'Faol maktablar'), 'platform owner: platform home with real counts');
    check(!(await seen(own, 'Rahimov', 1500)), 'platform owner: no pupil’s name on the platform home');
    await shot(own, 'm-platform-home');
    await done(own);
    const ownDark = await phone({ token: owner.token, theme: 'dark' });
    await go(ownDark, '/home');
    await shot(ownDark, 'm-platform-home-dark');
    await done(ownDark);
  }

  // ======================================================== dark theme
  const dark = await phone({ token: student.token, theme: 'dark' });
  await go(dark, `/attempt/${moddalar(after).attempts[0].id}`);
  await shot(dark, 'm-exam-result-dark');
  await go(dark, '/library');
  await shot(dark, 'm-library-dark');
  await go(dark, '/premium');
  await shot(dark, 'm-premium-dark');
  void book;
} catch (e) {
  problems.push(`crashed: ${e instanceof Error ? (e.stack ?? e.message) : e}`);
} finally {
  await browser.close();
  proxy.close();
  console.log(`\nMobile web E2E: ${passed.length} passed, ${problems.length} problems`);
  for (const p of problems) console.log(`  ✗ ${p}`);
  if (problems.length) exitCode = 1;
}
process.exit(exitCode);
