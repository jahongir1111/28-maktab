/**
 * End-to-end smoke test of the real stack (built web app + API + PostgreSQL) in a browser.
 *
 * Run ONLY against a throwaway database: it creates QA accounts and records.
 *   1. createdb maktab28_e2e
 *   2. ADMIN_PASSWORD=... npm run create-admin -- --login qa-admin --name "QA Administrator"
 *   3. npm run build && start the server with DATABASE_URL pointing at maktab28_e2e
 *   4. E2E_BASE=http://localhost:4000 E2E_ADMIN_LOGIN=qa-admin E2E_ADMIN_PASSWORD=... node e2e/smoke.mjs
 *   SMS: the server's ESKIZ_BASE_URL must point at the local Eskiz stand-in
 *   (packages/core/src/testing/fake-sms.ts) and E2E_SMS_STANDIN at the same address without "/api":
 *   accounts are verified in the browser with the codes it "received".
 *
 * Checks every role's journey on a desktop and a phone viewport, in light and dark themes:
 * login, forced password change, data entry, cross-role visibility, parent linking, RBAC
 * denials, theme persistence, horizontal overflow, console errors and 5xx responses.
 */
import { mkdirSync } from 'node:fs';
import { trackRequests, waitForQuiet } from './lib/settle.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');

const BASE = process.env.E2E_BASE ?? 'http://localhost:4000';
const OUT = process.env.E2E_OUT ?? 'e2e/shots';
const SMS_STANDIN = process.env.E2E_SMS_STANDIN;
if (!SMS_STANDIN) throw new Error('Set E2E_SMS_STANDIN (local Eskiz stand-in): linking a child needs SMS-verified accounts');
const ADMIN_LOGIN = process.env.E2E_ADMIN_LOGIN;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD;
if (!ADMIN_LOGIN || !ADMIN_PASSWORD) throw new Error('Set E2E_ADMIN_LOGIN and E2E_ADMIN_PASSWORD');
mkdirSync(OUT, { recursive: true });

const NEW_PASSWORD = 'QaYangi2026';
const VIEWPORTS = {
  desktop: { viewport: { width: 1366, height: 860 } },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};

const problems = [];
const passed = [];
const check = (ok, label, detail = '') => {
  if (ok) passed.push(label);
  else problems.push(`${label}${detail ? ` — ${detail}` : ''}`);
};

const tashkentToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date());
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = tashkentToday();
// API weekdays are 1..6 (Mon..Sat). On Sunday use Monday.
const WEEKDAY = ((new Date(`${TODAY}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const SLOT_DAY = WEEKDAY === 7 ? 1 : WEEKDAY;

const browser = await chromium.launch();

async function newPage(kind, theme) {
  const ctx = await browser.newContext({ ...VIEWPORTS[kind], locale: 'uz-UZ' });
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
    // Failed HTTP loads are judged by the response listener below (which knows deliberate probes).
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) {
      problems.push(`[console ${kind}/${theme}] ${m.text().slice(0, 200)} @ ${page.url()}`);
    }
  });
  page.on('pageerror', (e) => problems.push(`[pageerror ${kind}/${theme}] ${e.message.slice(0, 200)} @ ${page.url()}`));
  page.on('response', (r) => {
    const probe = r.request().headers()['x-e2e-probe'] === '1';
    if (r.status() >= 500 || (r.status() >= 400 && !probe)) {
      problems.push(`[${r.status()} ${kind}/${theme}] ${r.request().method()} ${r.url()} @ ${page.url()}`);
    }
  });
  return page;
}

async function api(page, method, url, body) {
  return page.evaluate(
    async ({ method, url, body }) => {
      const res = await fetch(url, {
        method,
        credentials: 'same-origin',
        // x-e2e-probe marks calls made by the test itself, so expected 4xx denials are not reported.
        headers: { 'content-type': 'application/json', 'x-e2e-probe': '1', ...(method !== 'GET' ? { 'x-m28-csrf': '1' } : {}) },
        // Same as the web client: mutating calls always carry a JSON body.
        body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
      });
      return { status: res.status, data: await res.json().catch(() => null) };
    },
    { method, url, body },
  );
}

async function must(page, method, url, body) {
  const r = await api(page, method, url, body);
  if (r.status >= 300) throw new Error(`${method} ${url} -> ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

async function login(page, user, password) {
  await page.goto(`${BASE}/login`);
  await page.fill('#login', user);
  await page.fill('#password', password);
  await page.click('form button[type=submit]');
  await page.waitForURL(/\/(app|change-password)/, { timeout: 15_000 });
}

async function changePassword(page, current) {
  await page.waitForURL(/change-password/);
  // The page names the account's login, and a new password made of it is refused while it is typed, before any save.
  const login = ((await page.textContent('[data-testid=own-login] b')) ?? '').trim();
  check(login.length >= 3, 'change-password page shows the own login', login);
  await page.fill('#cur', current);
  const madeOfLogin = `${login.replace(/[^a-z]/g, '')}2026`;
  await page.fill('#new', madeOfLogin);
  await page.fill('#rep', madeOfLogin);
  const said = (await page.textContent('.field:has(#new) .field-error')) ?? '';
  check(/loginingizga|topish oson/.test(said), `${login}: a new password made of the login is refused while typing`, said);
  check(await page.isDisabled('form button[type=submit]'), `${login}: save stays off for a password made of the login`);
  await page.fill('#new', NEW_PASSWORD);
  await page.fill('#rep', NEW_PASSWORD);
  await page.click('form button[type=submit]');
  await page.waitForURL(/\/app$/, { timeout: 15_000 });
}

/** Visit a page, wait for data, check layout, take a screenshot. */
/** The newest code the SMS stand-in "received" for a number (as the person reads it on the phone). */
async function smsCode(phone) {
  for (let i = 0; i < 50; i++) {
    const { messages } = await (await fetch(`${SMS_STANDIN}/__test__/messages`)).json();
    const m = [...messages].reverse().find((x) => x.phone === phone);
    const code = m && /\b(\d{6})\b/.exec(m.text)?.[1];
    if (code) return code;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no SMS for ${phone}`);
}

/** Verifies the signed-in account on the profile page with a real SMS code (from the stand-in). */
async function verifyAccount(page, phone, label) {
  await page.goto(`${BASE}/app/profile`);
  await page.locator('#verify-phone').waitFor({ timeout: 10_000 });
  await page.fill('#verify-phone', phone.replace(/^998(\d\d)(\d{3})(\d\d)(\d\d)$/, '+998 $1 $2 $3 $4'));
  await page.getByRole('button', { name: 'SMS kod olish' }).click();
  await page.locator('#verify-code').waitFor({ timeout: 10_000 });
  await page.fill('#verify-code', await smsCode(phone));
  await page.getByRole('button', { name: 'Tasdiqlash', exact: true }).click();
  await page.getByText('Akkauntingiz SMS kod bilan tasdiqlangan').waitFor({ timeout: 10_000 });
  check(true, `${label} verifies the account with an SMS code on the profile page`);
}

async function visit(page, path, name, { expectText } = {}) {
  await page.goto(`${BASE}${path}`);
  await waitForQuiet(page);
  await page.waitForFunction(() => !document.querySelector('.skeleton, .spinner'), null, { timeout: 10_000 }).catch(() => undefined);
  // Scroll through the page so scroll-reveal sections render before the full-page screenshot.
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 400) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 40));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(800); // let entrance animations settle before the screenshot
  // Element-level check: body { overflow-x: hidden } would hide page-level overflow, so every
  // visible element must end inside the viewport unless it sits in an intentional horizontal
  // scroller (overflow-x auto/scroll) or a clipping box that itself fits the viewport.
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
  check(offenders.out.length === 0, `${name}: no element wider than the viewport`, `vw=${offenders.vw}: ${offenders.out.join(', ')}`);
  if (expectText) {
    const found = await page
      .getByText(expectText, { exact: false })
      .first()
      .isVisible()
      .catch(() => false);
    check(found, `${name}: shows "${expectText}"`);
  }
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
}

try {
  // ---------- Landing page, both viewports and themes ----------
  for (const kind of ['desktop', 'mobile']) {
    for (const theme of ['light', 'dark']) {
      const p = await newPage(kind, theme);
      await visit(p, '/', `home-${kind}-${theme}`, { expectText: '28-Global maktab' });
      check((await p.evaluate(() => document.documentElement.dataset.theme)) === theme, `home-${kind}-${theme}: theme applied before render`);
      await p.context().close();
    }
  }

  // Theme toggle really switches and persists across reloads.
  {
    const p = await newPage('desktop', 'light');
    await p.goto(`${BASE}/login`);
    await p
      .getByRole('button', { name: /Tungi rejimga/ })
      .first()
      .click();
    const after = await p.evaluate(() => document.documentElement.dataset.theme);
    await p.reload();
    const persisted = await p.evaluate(() => document.documentElement.dataset.theme);
    check(after === 'dark' && persisted === 'dark', 'theme toggle switches to dark and persists after reload', `${after}/${persisted}`);
    await p.context().close();
  }

  // A translated page keeps working: Chrome «Translate» swaps each text node for <font><font>…</font></font>, and
  // pressing «Kirish» used to break the page (the button's spinner goes before its replaced label → insertBefore
  // throws → «Sahifada xatolik yuz berdi»). Own context: the wrong password's 401 is expected here.
  {
    const ctx = await browser.newContext({ ...VIEWPORTS.desktop, locale: 'uz-UZ' });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
    await p.goto(`${BASE}/login`);
    await p.fill('#login', 'qa-tarjima');
    await p.fill('#password', 'NotThePassword-2026');
    const swapped = await p.evaluate(() => {
      const form = document.querySelector('form');
      const walker = document.createTreeWalker(form, NodeFilter.SHOW_TEXT);
      const nodes = [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.nodeValue.trim()) nodes.push(n);
      for (const t of nodes) {
        const outer = document.createElement('font');
        const inner = document.createElement('font');
        inner.textContent = `(tr) ${t.nodeValue}`;
        outer.append(inner);
        t.parentNode.replaceChild(outer, t);
      }
      return nodes.length;
    });
    await p.click('form button[type=submit]');
    const alert = p.locator('form [role=alert]');
    await alert.waitFor({ timeout: 10_000 }).catch(() => undefined);
    const crashed = await p.getByText('Sahifada xatolik yuz berdi').isVisible();
    const shown = await alert.isVisible();
    const said = shown ? ((await alert.textContent()) ?? '').trim() : '';
    check(
      swapped >= 4 && !crashed && shown && (await p.isVisible('#login')) && errors.length === 0,
      'translated login page: a wrong password shows the message and the page keeps working',
      `swapped=${swapped} crashed=${crashed} alert=${said} errors=${errors.join(' | ')}`,
    );
    // …and the button works again for the next try (its label still there, enabled once both fields are filled).
    check(await p.isEnabled('form button[type=submit]'), 'translated login page: «Kirish» is usable again after the refusal');
    await ctx.close();
  }

  // ---------- Admin sets up the school structure ----------
  const admin = await newPage('desktop', 'light');
  await login(admin, ADMIN_LOGIN, ADMIN_PASSWORD);
  check(admin.url().endsWith('/app'), 'admin login lands on dashboard');

  const cls = (await must(admin, 'POST', '/api/admin/classes', { name: '7-A', gradeLevel: 7, room: '204' })).item;
  const subj = (await must(admin, 'POST', '/api/admin/subjects', { name: 'Matematika' })).item;
  const teacher = await must(admin, 'POST', '/api/admin/users', { role: 'teacher', login: 'qa-teacher', fullName: 'QA Oqituvchi Sinov' });
  const student = await must(admin, 'POST', '/api/admin/users', { role: 'student', login: 'qa-student', fullName: 'QA Oquvchi Sinov', classId: cls.id });
  const parent = await must(admin, 'POST', '/api/admin/users', { role: 'parent', login: 'qa-parent', fullName: 'QA Ota-ona Sinov' });
  check(Boolean(teacher.temporaryPassword && student.temporaryPassword && parent.temporaryPassword), 'admin receives one-time temporary passwords');
  const ta = (await must(admin, 'POST', '/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id })).item;
  await must(admin, 'PUT', '/api/admin/schedule', { assignmentId: ta.id, weekday: SLOT_DAY, lessonNumber: 1, room: '204' });
  const clash = await api(admin, 'PUT', '/api/admin/schedule', { assignmentId: ta.id, weekday: SLOT_DAY, lessonNumber: 1, room: '204' });
  check(clash.status < 500, 'schedule re-save of the same slot is handled (no 5xx)', String(clash.status));
  const { code: parentCode } = await must(admin, 'POST', `/api/admin/students/${student.user.id}/parent-code`);
  await must(admin, 'POST', '/api/announcements', { title: 'QA sinov e’loni', body: 'Bu avtomatik test e’loni.', audience: 'all' });
  await must(admin, 'POST', '/api/announcements', { title: 'QA ochiq yangilik', body: 'Saytdagi yangiliklar bo‘limi uchun sinov.', audience: 'all', isPublic: true });

  // School profile through the real admin form, then visible on the public site.
  await admin.goto(`${BASE}/app/school`);
  await admin.fill('#sc-address', 'QA manzil, sinov ko‘chasi 1');
  await admin.fill('#sc-phone', '+998 00 000 00 00');
  await admin.getByRole('button', { name: 'Saqlash', exact: true }).click();
  await admin.getByText('Maktab ma’lumotlari saqlandi').waitFor({ timeout: 10_000 });
  check(true, 'admin saves the school profile via the form');
  const pub = await (await fetch(`${BASE}/api/public/info`)).json();
  check(pub.school.address === 'QA manzil, sinov ko‘chasi 1', 'public info shows the saved address');
  const news = await (await fetch(`${BASE}/api/public/news`)).json();
  check(news.items.length === 1 && news.items[0].title === 'QA ochiq yangilik', 'only the public announcement is on the website', JSON.stringify(news.items.map((n) => n.title)));

  for (const [path, name, text] of [
    ['/app', 'admin-dashboard', 'Foydalanuvchilar'],
    ['/app/users', 'admin-users', 'QA Oquvchi Sinov'],
    ['/app/classes', 'admin-classes', '7-A'],
    ['/app/curriculum', 'admin-curriculum', 'Matematika'],
    ['/app/schedule', 'admin-schedule', 'Matematika'],
    ['/app/audit', 'admin-audit', null],
    ['/app/school', 'admin-school', 'Maktab va sozlamalar'],
    ['/app/assistant', 'admin-assistant', 'AI yordamchi hali yoqilmagan'],
  ]) {
    await visit(admin, path, `${name}-desktop-light`, { expectText: text ?? undefined });
  }

  // Error monitoring: an error reported by a page reaches the director, who can close it.
  await admin.evaluate(() =>
    fetch('/api/client-errors', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-m28-csrf': '1' },
      body: JSON.stringify({ source: 'web', message: 'QA: sinov xatosi', url: '/app/qa?x=1' }),
    }),
  );
  await visit(admin, '/app/monitoring', 'admin-monitoring-desktop-light', { expectText: 'QA: sinov xatosi' });
  check(await admin.getByText('Hozirgi holat').isVisible(), 'monitoring shows the measured server state');
  // Background jobs of the server (each one's last run), the bot's «Ziyo» queue and the sign-in state.
  const jobs = admin.locator('section', { has: admin.getByRole('heading', { name: 'Fon vazifalari va kirish' }) });
  const jobsText = (await jobs.innerText()).replace(/\s+/g, ' ');
  check(
    ['Uy vazifasi muddati eslatmalari', 'Zaxira nusxa', 'Tozalash', '«Ziyo» savollari navbati', 'faol sessiya', 'administrator'].every((w) => jobsText.includes(w)),
    'monitoring lists the background jobs, the «Ziyo» queue and the sign-in state',
    jobsText.slice(0, 300),
  );
  await admin.getByRole('button', { name: 'Hal qilindi' }).first().click();
  check(
    await admin
      .getByText('Ochiq xato yo‘q')
      .waitFor({ timeout: 10_000 })
      .then(() => true)
      .catch(() => false),
    'director marks a reported error as resolved',
  );
  // Backups: taken from the monitoring page and restored into a throwaway database to prove they work.
  await admin.getByRole('button', { name: 'Hozir zaxira nusxa olish' }).click();
  check(
    await admin
      .getByText('tiklash sinovidan o‘tgan', { exact: true })
      .first()
      .waitFor({ timeout: 90_000 })
      .then(() => true)
      .catch(() => false),
    'director takes a backup from the website and it passes the restore test',
  );
  check(await admin.getByText(/Yangi bazaga tiklandi: \d+ jadval/).isVisible(), 'the restore test result is shown in words');
  const adminMobile = await newPage('mobile', 'dark');
  await login(adminMobile, ADMIN_LOGIN, ADMIN_PASSWORD);
  for (const [path, name] of [
    ['/app', 'admin-dashboard'],
    ['/app/users', 'admin-users'],
    ['/app/schedule', 'admin-schedule'],
    ['/app/monitoring', 'admin-monitoring'],
  ]) {
    await visit(adminMobile, path, `${name}-mobile-dark`);
  }

  // ---------- Teacher ----------
  const tch = await newPage('desktop', 'light');
  await login(tch, 'qa-teacher', teacher.temporaryPassword);
  check(tch.url().includes('change-password'), 'temporary password forces a password change');
  const blocked = await api(tch, 'GET', '/api/teacher/assignments');
  check(blocked.status === 403, 'API blocked until temporary password is changed', String(blocked.status));
  await changePassword(tch, teacher.temporaryPassword);

  await must(tch, 'POST', '/api/teacher/homework', { assignmentId: ta.id, title: 'Kasrlar: 45-mashq', description: '1–10 misollar', dueDate: addDays(TODAY, 3) });
  await must(tch, 'POST', '/api/teacher/grades', { assignmentId: ta.id, gradedOn: TODAY, entries: [{ studentId: student.user.id, value: 5, comment: 'Faol qatnashdi' }] });
  await must(tch, 'PUT', '/api/teacher/attendance', { assignmentId: ta.id, date: TODAY, entries: [{ studentId: student.user.id, status: 'late' }] });
  const teacherAdmin = await api(tch, 'GET', '/api/admin/users');
  check(teacherAdmin.status === 403, 'teacher cannot call admin API', String(teacherAdmin.status));

  for (const [path, name, text] of [
    ['/app', 'teacher-dashboard', '7-A'],
    ['/app/journal', 'teacher-journal', 'QA Oquvchi Sinov'],
    ['/app/homework', 'teacher-homework', 'Kasrlar: 45-mashq'],
    ['/app/schedule', 'teacher-schedule', 'Matematika'],
  ]) {
    await visit(tch, path, `${name}-desktop-light`, { expectText: text });
  }
  const tchMobile = await newPage('mobile', 'dark');
  await login(tchMobile, 'qa-teacher', NEW_PASSWORD);
  await visit(tchMobile, '/app/journal', 'teacher-journal-mobile-dark');

  // ---------- Student ----------
  const stu = await newPage('mobile', 'light');
  await login(stu, 'qa-student', student.temporaryPassword);
  await changePassword(stu, student.temporaryPassword);
  for (const [path, name, text] of [
    ['/app', 'student-home', 'Kasrlar: 45-mashq'],
    ['/app/grades', 'student-grades', 'Matematika'],
    ['/app/homework', 'student-homework', 'Kasrlar: 45-mashq'],
    ['/app/schedule', 'student-schedule', 'Matematika'],
    ['/app/attendance', 'student-attendance', null],
    ['/app/notifications', 'student-notifications', 'Yangi uy vazifasi'],
    ['/app/announcements', 'student-announcements', 'QA sinov e’loni'],
  ]) {
    await visit(stu, path, `${name}-mobile-light`, { expectText: text ?? undefined });
  }
  const stuAdmin = await api(stu, 'GET', '/api/admin/users');
  check(stuAdmin.status === 403, 'student cannot call admin API', String(stuAdmin.status));
  const otherStudent = await api(stu, 'GET', `/api/students/${teacher.user.id}/overview`);
  check(otherStudent.status === 403 || otherStudent.status === 404, 'student cannot read another user overview', String(otherStudent.status));
  const stuDesk = await newPage('desktop', 'dark');
  await login(stuDesk, 'qa-student', NEW_PASSWORD);
  await visit(stuDesk, '/app', 'student-home-desktop-dark');
  // The family's number (TEST-ONLY) verifies the child's account; the parent links only a verified child.
  await verifyAccount(stuDesk, '998901110022', 'student');
  await visit(stuDesk, '/app/profile', 'student-profile-verified-desktop-dark', { expectText: 'tasdiqlangan' });

  // ---------- Parent ----------
  const par = await newPage('mobile', 'dark');
  await login(par, 'qa-parent', parent.temporaryPassword);
  await changePassword(par, parent.temporaryPassword);
  const before = await api(par, 'GET', `/api/students/${student.user.id}/overview`);
  check(before.status === 403, 'parent cannot see an unlinked child', String(before.status));
  const unverified = await api(par, 'POST', '/api/parent/link', { code: parentCode });
  check(unverified.status === 403 && unverified.data?.error?.code === 'verification_required', 'an unverified parent cannot link a child', `${unverified.status} ${JSON.stringify(unverified.data)}`);
  await verifyAccount(par, '998901110022', 'parent');
  const wrong = await api(par, 'POST', '/api/parent/link', { code: 'AAAA-BBBB-CCCC' });
  check(wrong.status >= 400 && wrong.status < 500, 'wrong parent code rejected', String(wrong.status));
  await visit(par, '/app', 'parent-home-empty-mobile-dark', { expectText: 'Hali farzand bog‘lanmagan' });
  await par.fill('#pl-code', parentCode);
  await par.getByRole('button', { name: 'Bog‘lash' }).click();
  await par.getByRole('link', { name: /QA Oquvchi Sinov/ }).waitFor({ timeout: 10_000 });
  check(true, 'parent links child with the one-time code via UI');
  const reuse = await api(par, 'POST', '/api/parent/link', { code: parentCode });
  check(reuse.status >= 400 && reuse.status < 500, 'parent code cannot be reused', String(reuse.status));
  await par.getByRole('link', { name: /QA Oquvchi Sinov/ }).click();
  await par.waitForURL(/\/app\/child\//);
  await visit(par, new URL(par.url()).pathname, 'parent-child-mobile-dark', { expectText: 'Matematika' });
  await visit(par, '/app/notifications', 'parent-notifications-mobile-dark');
  const parDesk = await newPage('desktop', 'light');
  await login(parDesk, 'qa-parent', NEW_PASSWORD);
  await visit(parDesk, '/app', 'parent-home-desktop-light', { expectText: 'QA Oquvchi Sinov' });

  // ---------- Public website shows the real news and contact data ----------
  for (const kind of ['desktop', 'mobile']) {
    const p = await newPage(kind, kind === 'desktop' ? 'light' : 'dark');
    await visit(p, '/', `home-with-data-${kind}`, { expectText: 'QA ochiq yangilik' });
    const footer = await p.locator('#aloqa').innerText();
    check(footer.includes('QA manzil'), `home-with-data-${kind}: footer shows the school address`);
    await p.context().close();
  }

  // ---------- Logout really ends the session ----------
  await stuDesk.getByRole('button', { name: 'Chiqish' }).first().click();
  await stuDesk.waitForURL(/\/login/);
  const afterLogout = await api(stuDesk, 'GET', '/api/me/overview');
  check(afterLogout.status === 401, 'logout invalidates the session', String(afterLogout.status));

  // ---------- CSRF: mutating request without the header is refused ----------
  const csrf = await admin.evaluate(
    async () => (await fetch('/api/admin/subjects', { method: 'POST', headers: { 'content-type': 'application/json', 'x-e2e-probe': '1' }, body: '{"name":"CSRF"}' })).status,
  );
  check(csrf === 403, 'mutating request without CSRF header is refused', String(csrf));
} catch (err) {
  problems.push(`[fatal] ${err instanceof Error ? err.stack : err}`);
} finally {
  await browser.close();
}

console.log(`\nPASSED (${passed.length})`);
for (const p of passed) console.log(`  ✓ ${p}`);
console.log(`\nPROBLEMS (${problems.length})`);
for (const p of problems) console.log(`  ✗ ${p}`);
process.exit(problems.length ? 1 : 0);
