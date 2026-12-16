/**
 * End-to-end test of the education and platform modules in a real browser, against the production
 * build (API + website) and a THROWAWAY database. Every action goes through the website the way a
 * person does it; the API is used only to prepare accounts and to double-check results.
 *
 *   E2E_BASE, E2E_ADMIN_LOGIN, E2E_ADMIN_PASSWORD (a school administrator)
 *   E2E_OWNER_LOGIN, E2E_OWNER_PASSWORD (the platform owner from SUPER_ADMIN_* settings)
 *
 * Covers: a teacher builds and publishes a test; a student takes it (the timer, saved answers, the
 * server's grading) and sees the result; the teacher sees results; the library (add with a PDF,
 * students read it); the school's card for Premium (saved masked; the purchase itself is only in the
 * Premium bot — e2e/premium.mjs); a parent's link request approved by the administrator, then the child's
 * test results; attendance «left early» with a note and a final term grade (once); online lessons
 * (a real meeting link; a video uploaded from the computer and played in the platform's own player,
 * served in byte ranges; the parent sees the child's lessons); the public pages and the school application; the platform owner's panel
 * (overview, application approved, no access to school records); the language picker; layouts on
 * desktop and phone in light and dark; console errors and unexpected 4xx/5xx.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { trackRequests, waitForQuiet } from './lib/settle.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.E2E_BASE ?? 'http://localhost:4000';
const OUT = process.env.E2E_OUT ?? 'e2e/shots/modules';
const { E2E_ADMIN_LOGIN: ADMIN_LOGIN, E2E_ADMIN_PASSWORD: ADMIN_PASSWORD, E2E_OWNER_LOGIN: OWNER_LOGIN, E2E_OWNER_PASSWORD: OWNER_PASSWORD } = process.env;
if (!ADMIN_LOGIN || !ADMIN_PASSWORD || !OWNER_LOGIN || !OWNER_PASSWORD) throw new Error('Set E2E_ADMIN_LOGIN, E2E_ADMIN_PASSWORD, E2E_OWNER_LOGIN, E2E_OWNER_PASSWORD');
mkdirSync(OUT, { recursive: true });

const fixtures = readFileSync(join(ROOT, 'packages/core/src/testing/fixtures.ts'), 'utf8');
const TEST_PDF = Buffer.from(/TEST_PDF = Buffer\.from\(\s*'([^']+)',\s*'latin1'/.exec(fixtures)[1].replace(/\\n/g, '\n'), 'latin1');
const TEST_JPEG = Buffer.from(/TEST_JPEG = Buffer\.from\(\s*'([^']+)',\s*'base64'/.exec(fixtures)[1], 'base64');
const work = mkdtempSync(join(tmpdir(), 'm28-modules-e2e-'));
const file = (name, data) => {
  const p = join(work, name);
  writeFileSync(p, data);
  return p;
};

const NEW_PASSWORD = 'QaModules2026';
const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  tablet: { viewport: { width: 768, height: 1024 } },
  mobile: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};
const passed = [];
const problems = [];
const check = (ok, label, detail = '') => {
  if (ok) passed.push(label);
  else problems.push(`${label}${detail ? ` — ${detail}` : ''}`);
  console.log(`  ${ok ? '✓' : '✗'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
  return ok;
};

const browser = await chromium.launch();

async function newPage(kind = 'desktop', theme = 'light') {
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
  page.on('dialog', (d) => void d.accept(d.type() === 'prompt' ? 'E2E: sabab' : undefined));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push(`[console ${kind}] ${m.text().slice(0, 200)} @ ${page.url()}`);
  });
  page.on('pageerror', (e) => problems.push(`[pageerror ${kind}] ${e.message.slice(0, 200)} @ ${page.url()}`));
  page.on('response', (r) => {
    const probe = r.request().headers()['x-e2e-probe'] === '1';
    if (r.url().startsWith(BASE) && (r.status() >= 500 || (r.status() >= 400 && !probe && !page.__expect4xx))) problems.push(`[${r.status()} ${kind}] ${r.request().method()} ${r.url()}`);
  });
  return page;
}

async function api(page, method, url, body) {
  return page.evaluate(
    async ({ method, url, body }) => {
      const res = await fetch(url, {
        method,
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-e2e-probe': '1', ...(method !== 'GET' ? { 'x-m28-csrf': '1' } : {}) },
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
  if (page.url().includes('change-password')) {
    await page.fill('#cur', password);
    await page.fill('#new', NEW_PASSWORD);
    await page.fill('#rep', NEW_PASSWORD);
    await page.click('form button[type=submit]');
    await page.waitForURL(/\/app$/, { timeout: 15_000 });
  }
}

async function settle(page) {
  await waitForQuiet(page);
  await page.waitForFunction(() => !document.querySelector('.skeleton, .spinner'), null, { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(300);
}

/** Nothing wider than the screen, then a screenshot. */
async function layout(page, name) {
  await settle(page);
  const offenders = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out = [];
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.right <= vw + 1) continue;
      let a = el.parentElement;
      let contained = false;
      while (a && a !== document.body) {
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
  check(offenders.out.length === 0, `${name}: nothing wider than the screen`, `vw=${offenders.vw}: ${offenders.out.join(', ')}`);
  // A field read under the wrong name shows up as «NaN», «undefined» or «[object Object]» on screen.
  const junk = await page.evaluate(() => (document.body.innerText.match(/\bNaN\b|\bundefined\b|\[object Object\]|\bnull\b/g) ?? []).slice(0, 3));
  check(junk.length === 0, `${name}: no broken values on screen`, junk.join(', '));
  // A pressed button or the selected tab must stay readable (WCAG 3:1 for bold UI text), e.g. never white on white.
  const lowContrast = await page.evaluate(() => {
    const parse = (c) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]) => {
      const f = (v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const bgOf = (el) => {
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c.length >= 3 && (c[3] === undefined || c[3] > 0.5)) return c;
      }
      return [255, 255, 255];
    };
    const bad = [];
    for (const el of document.querySelectorAll('button[aria-pressed="true"], [role="tab"][aria-selected="true"]')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const a = lum(parse(getComputedStyle(el).color));
      const b = lum(bgOf(el));
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio < 3) bad.push(`«${el.textContent.trim().slice(0, 24)}» ${ratio.toFixed(1)}:1`);
    }
    return bad.slice(0, 3);
  });
  check(lowContrast.length === 0, `${name}: pressed buttons and selected tabs readable`, lowContrast.join(', '));
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
}

const toastText = async (page, text) => {
  try {
    await page.getByText(text, { exact: false }).first().waitFor({ timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
};

try {
  // ======================================================== the school prepares accounts
  const admin = await newPage();
  await login(admin, ADMIN_LOGIN, ADMIN_PASSWORD);
  const cls = (await must(admin, 'POST', '/api/admin/classes', { name: '8-M', gradeLevel: 8 })).item;
  const subj = (await must(admin, 'POST', '/api/admin/subjects', { name: 'Biologiya' })).item;
  const teacher = await must(admin, 'POST', '/api/admin/users', { role: 'teacher', login: 'mod-teacher', fullName: 'Karimova Dilnoza' });
  const student = await must(admin, 'POST', '/api/admin/users', { role: 'student', login: 'mod-student', fullName: 'Aliyev Sardor', classId: cls.id });
  const parent = await must(admin, 'POST', '/api/admin/users', { role: 'parent', login: 'mod-parent', fullName: 'Aliyeva Malika' });
  const ta = (await must(admin, 'POST', '/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id })).item;
  check(Boolean(ta?.id), 'administrator: class, subject, three accounts and a teaching assignment');

  const tch = await newPage();
  await login(tch, 'mod-teacher', teacher.temporaryPassword);
  const stu = await newPage('mobile');
  await login(stu, 'mod-student', student.temporaryPassword);
  const par = await newPage('mobile');
  await login(par, 'mod-parent', parent.temporaryPassword);

  // ======================================================== exams: build, publish, take, results
  await tch.goto(`${BASE}/app/exams`);
  await settle(tch);
  await tch.getByRole('button', { name: 'Yangi test' }).click();
  await tch.fill('#ex-title', 'Hujayra — nazorat testi');
  await tch.fill('#ex-time', '20');
  await tch.getByLabel('1-savol matni').fill('Hujayraning energiya stansiyasi qaysi?');
  await tch.getByPlaceholder('A variant').fill('Yadro');
  await tch.getByPlaceholder('B variant').fill('Mitoxondriya');
  await tch.getByLabel('B — to‘g‘ri javob').check();
  await tch.getByRole('button', { name: 'To‘g‘ri / noto‘g‘ri' }).click();
  await tch.getByLabel('2-savol matni').fill('O‘simlik hujayrasida xloroplast bo‘ladi.');
  await tch.getByRole('button', { name: 'Qisqa javob' }).click();
  await tch.getByLabel('3-savol matni').fill('Oqsil sintezi qaysi organoidda boradi?');
  await tch.locator('.question-edit').nth(2).locator('textarea').nth(1).fill('Ribosoma\nribosomada');
  await layout(tch, 'exam-editor-desktop');
  await tch.locator('.modal').getByRole('button', { name: 'Saqlash' }).click();
  check(await toastText(tch, 'qoralama sifatida saqlandi'), 'teacher: test saved as a draft from the editor');
  await tch.getByRole('button', { name: 'E’lon qilish' }).click();
  check(await toastText(tch, 'o‘quvchilarga xabar yuborildi'), 'teacher: test published');
  await layout(tch, 'exams-teacher-desktop');

  await stu.goto(`${BASE}/app/exams`);
  await settle(stu);
  check(await stu.getByText('Hujayra — nazorat testi').first().isVisible(), 'student: sees the published test');
  await layout(stu, 'exams-student-mobile');
  await stu.getByRole('link', { name: /Testni boshlash/ }).click();
  await stu.waitForURL(/\/take$/);
  await settle(stu);
  check(await stu.locator('.exam-take-bar .badge').first().isVisible(), 'student: the timer is shown (20 minutes, from the server)');
  await stu.getByText('Mitoxondriya', { exact: true }).click();
  await stu.locator('.question-take').nth(1).getByText('To‘g‘ri', { exact: true }).click();
  await stu.getByLabel('3-savol javobi').fill('  ribosoma ');
  await stu.getByText('Saqlangan').waitFor({ timeout: 10_000 });
  check(true, 'student: answers saved while answering');
  await layout(stu, 'exam-take-mobile');
  await stu.getByRole('button', { name: 'Topshirish' }).click();
  await stu.waitForURL(/\/app\/exam-attempts\//, { timeout: 15_000 });
  await settle(stu);
  check(await stu.getByText('100%').first().isVisible(), 'student: graded by the server at once — 3/3 = 100%');
  await layout(stu, 'exam-result-mobile');
  const attemptId = stu.url().split('/').pop();
  stu.__expect4xx = true;
  const again = await api(stu, 'POST', `/api/exam-attempts/${attemptId}/submit`, {});
  stu.__expect4xx = false;
  check(again.status === 200 && again.data?.already === true && again.data?.attempt.score === 3, 'submitting again changes nothing (no double grading)');
  const peek = await api(stu, 'GET', '/api/me/exams');
  check(peek.data.items[0].canStart === false && peek.data.items[0].attemptsUsed === 1, 'student: one attempt allowed and used');

  const list = await must(tch, 'GET', '/api/exams');
  await tch.goto(`${BASE}/app/exams/${list.items[0].id}`);
  await settle(tch);
  check(await tch.getByText('Aliyev Sardor').first().isVisible(), 'teacher: sees the student’s result');
  await layout(tch, 'exam-results-desktop');

  // ======================================================== library
  await admin.goto(`${BASE}/app/library`);
  await settle(admin);
  await admin.getByRole('button', { name: 'Material qo‘shish' }).click();
  await admin.fill('#lib-title', 'Biologiya 8-sinf darsligi');
  await admin.fill('#lib-author', 'O. Mavlonov');
  await admin.selectOption('#lib-kind', 'textbook');
  await admin.selectOption('#lib-subject', { label: 'Biologiya' });
  await admin.selectOption('#lib-grade', '8');
  await admin.locator('#lib-file').setInputFiles(file('biologiya-8.pdf', TEST_PDF));
  await admin.locator('.modal').getByRole('button', { name: 'Saqlash' }).click();
  check(await toastText(admin, 'Kutubxonaga qo‘shildi'), 'administrator: textbook added with a PDF');
  await layout(admin, 'library-admin-desktop');
  await stu.goto(`${BASE}/app/library`);
  await settle(stu);
  check(await stu.getByText('Biologiya 8-sinf darsligi').first().isVisible(), 'student: finds the textbook');
  await stu.fill('input[type=search]', 'mavlonov');
  await stu.getByRole('button', { name: 'Qidirish' }).click();
  await settle(stu);
  check(await stu.getByText('Biologiya 8-sinf darsligi').first().isVisible(), 'student: search by author works');
  await layout(stu, 'library-student-mobile');
  const items = await must(stu, 'GET', '/api/library');
  const pdf = await stu.evaluate(async (u) => {
    const r = await fetch(u);
    const b = new Uint8Array(await r.arrayBuffer());
    return { status: r.status, type: r.headers.get('content-type'), head: String.fromCharCode(...b.slice(0, 5)) };
  }, `/api/library/${items.items[0].id}/file`);
  check(pdf.status === 200 && pdf.head === '%PDF-', 'student: the PDF opens', `${pdf.status} ${pdf.type}`);

  // ======================================================== Premium: the platform's card (only the owner sets it — 2026-12-15; buying is only in @super_adminuz_bot — e2e/premium.mjs)
  check((await api(admin, 'GET', '/api/platform/payment-settings')).status === 403, 'director: the card is not the school’s any more (refused)');
  const cardOwner = await newPage('desktop', 'light');
  await login(cardOwner, OWNER_LOGIN, OWNER_PASSWORD);
  await cardOwner.goto(`${BASE}/app/payment-requests`);
  await settle(cardOwner);
  await cardOwner.getByRole('button', { name: 'O‘zgartirish' }).click();
  await cardOwner.getByLabel('Karta orqali to‘lov yoqilgan').check();
  await cardOwner.fill('#cs-n', '8600 1234 5678 9012');
  await cardOwner.fill('#cs-h', 'TEST-ONLY MAKTAB');
  await cardOwner.fill('#cs-b', 'Test bank');
  await cardOwner.getByRole('button', { name: 'Saqlash' }).click();
  check(await toastText(cardOwner, 'Karta ma’lumotlari saqlandi'), 'owner: the platform’s card saved');
  check(await toastText(cardOwner, '•••• •••• •••• 9012'), 'owner: after saving only the last 4 digits are shown');
  const cardSettings = await must(cardOwner, 'GET', '/api/platform/payment-settings');
  check(cardSettings.cardLast4 === '9012' && !JSON.stringify(cardSettings).includes('8600123456789012'), 'the full card number never reaches the website', JSON.stringify(cardSettings));
  await layout(cardOwner, 'payment-requests-owner-desktop');
  await cardOwner.close();
  await stu.goto(`${BASE}/app/premium`);
  await settle(stu);
  check(await toastText(stu, 'Telegram akkauntini bog‘lash'), 'student: Premium asks to link Telegram first (the purchase is in the bot)');
  const cardOnPage = await stu.evaluate(() => /8600|9012/.test(document.body.innerText));
  check(!cardOnPage && (await stu.locator('input[type=file]').count()) === 0, 'student: no card number and no receipt upload on the website');
  const gateways = await stu.evaluate(() => /\b(Payme|Click|Uzcard|Humo)\b/.test(document.body.innerText));
  check(!gateways, 'student: no Payme / Click / Uzcard / Humo on the Premium page');
  const before = await must(stu, 'GET', '/api/me/subscription');
  check(before.premium.active === false, 'student: no Premium without an approved card transfer');
  await layout(stu, 'premium-card-mobile');

  // ======================================================== parent link request → approval
  await par.goto(`${BASE}/app`);
  await settle(par);
  await par.fill('#lr-f', 'Sardor');
  await par.fill('#lr-l', 'Aliyev');
  await par.fill('#lr-c', '8-M');
  await par.fill('#lr-p', 'Malika');
  await par.getByRole('button', { name: 'Ariza yuborish' }).click();
  check(await toastText(par, 'ma’muriyat tekshirib bog‘laydi'), 'parent: link request sent (first name, last name, own name)');
  const children0 = await must(par, 'GET', '/api/parent/children');
  check(children0.items.length === 0, 'nothing is linked before the administrator decides');
  await admin.goto(`${BASE}/app/link-requests`);
  await settle(admin);
  await admin.getByRole('button', { name: 'Ko‘rib chiqish' }).first().click();
  // The suggestions load after the dialog opens: pick the pupil the system found.
  await admin.locator('.modal input[type=radio]').first().check({ timeout: 10_000 });
  await admin.getByRole('button', { name: 'Tanlangan o‘quvchiga bog‘lash' }).click();
  check(await toastText(admin, 'Bog‘landi'), 'administrator: linked the pupil the system suggested');
  await par.goto(`${BASE}/app`);
  await settle(par);
  check(await par.getByText('Aliyev Sardor').first().isVisible(), 'parent: the child now appears');
  await par.getByText('Aliyev Sardor').first().click();
  await par.getByRole('tab', { name: 'Testlar' }).click();
  await settle(par);
  check(await par.getByText('Hujayra — nazorat testi').first().isVisible(), 'parent: sees the child’s test and result');
  await layout(par, 'parent-child-exams-mobile');

  // ======================================================== journal: left early + note, a final grade once
  await tch.goto(`${BASE}/app/journal`);
  await settle(tch);
  await tch.getByRole('button', { name: 'Erta ketdi' }).first().click();
  await tch.getByLabel('Aliyev Sardor uchun davomat izohi').fill('Shifokorga ketdi');
  await tch.getByRole('button', { name: 'Davomatni saqlash' }).click();
  check(await toastText(tch, 'Davomat saqlandi'), 'teacher: «left early» with a note saved');
  await layout(tch, 'journal-attendance-desktop');
  const parentNotes = await must(par, 'GET', '/api/notifications?limit=20');
  check(
    parentNotes.items.some((n) => /erta ketdi/i.test(`${n.title} ${n.body}`)),
    'parent: told that the child left early',
  );
  const tabs = tch.getByRole('tab', { name: 'Baholar' });
  if (await tabs.count()) await tabs.first().click();
  await settle(tch);
  await tch.selectOption('#gr-kind', 'term:1');
  await tch.getByRole('group', { name: 'Aliyev Sardor bahosi' }).getByRole('button', { name: '5' }).click();
  await tch.getByRole('button', { name: 'Baholarni saqlash' }).click();
  check(await toastText(tch, 'baho saqlandi'), 'teacher: final grade for term 1 saved');
  await tch.getByRole('group', { name: 'Aliyev Sardor bahosi' }).getByRole('button', { name: '4' }).click();
  tch.__expect4xx = true;
  await tch.getByRole('button', { name: 'Baholarni saqlash' }).click();
  check(await toastText(tch, 'allaqachon qo‘yilgan'), 'a second term-1 grade is refused (edit the first one instead)');
  tch.__expect4xx = false;
  await layout(tch, 'journal-desktop');

  // ======================================================== online lessons: a live link, then a video lesson
  /** The school's clock (Asia/Tashkent) `ms` from now: the date and HH:MM a teacher types. */
  const schoolClock = (ms) => {
    const d = new Date(Date.now() + ms);
    return {
      date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(d),
      time: new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d),
    };
  };
  /** The teacher's «Yangi dars» form; resolves when the editor has closed and the toast says so. */
  const putLesson = async ({ title, topic, minutes, video, shot }) => {
    await tch.goto(`${BASE}/app/lessons`);
    await settle(tch);
    await tch.getByRole('button', { name: 'Yangi dars' }).click();
    await tch.fill('#ls-t', title);
    await tch.fill('#ls-topic', topic);
    const at = schoolClock(minutes * 60_000);
    await tch.fill('#ls-date', at.date);
    await tch.fill('#ls-time', at.time);
    const source = tch.getByRole('group', { name: 'Video manbasi' });
    if (video) {
      await source.getByRole('button', { name: 'Video yuklash' }).click();
      await tch.locator('#ls-vf').setInputFiles(video);
    } else await source.getByRole('button', { name: 'Videosiz' }).click();
    if (shot) await layout(tch, shot);
    await tch.locator('.modal').getByRole('button', { name: 'Darsni joylash' }).click();
    const closed = await tch
      .locator('.modal')
      .waitFor({ state: 'detached', timeout: 30_000 })
      .then(
        () => true,
        () => false,
      );
    return closed && (await toastText(tch, 'Dars joylandi'));
  };

  // Live lessons stay on the platform (e2e/live.mjs, e2e/live-media.mts): a new lesson offers no outside link.
  await tch.goto(`${BASE}/app/lessons`);
  await settle(tch);
  await tch.getByRole('button', { name: 'Yangi dars' }).click();
  const liveChoices = await tch.getByRole('group', { name: 'Jonli dars' }).getByRole('button').allTextContents();
  check(
    liveChoices.join('|') === 'Jonli darssiz|Platformada jonli efir',
    'teacher: «Yangi dars» offers a live lesson only on the platform — no Zoom/Meet link to send students away',
    liveChoices.join('|'),
  );
  await tch.locator('.modal').getByRole('button', { name: 'Bekor qilish' }).click();
  // A lesson made earlier with an outside link keeps working: three minutes from now, «Darsga kirish» is open
  // from ten minutes before the start. (Such lessons can no longer be made in the editor: made here through the API.)
  const earlier = schoolClock(3 * 60_000);
  const assignment = (await must(tch, 'GET', '/api/teacher/assignments')).items[0];
  check(
    Boolean(
      (
        await must(tch, 'POST', '/api/lessons', {
          assignmentId: assignment.id,
          title: 'Hujayra tuzilishi — onlayn dars',
          topic: 'Hujayra',
          date: earlier.date,
          time: earlier.time,
          durationMin: 45,
          meetingUrl: 'https://meet.google.com/abc-defg-hij',
          notifyParents: true,
        })
      ).id,
    ),
    'an earlier lesson with an outside meeting link (made before the editor stopped offering it)',
  );
  await stu.goto(`${BASE}/app/lessons`);
  await settle(stu);
  const liveCard = stu.locator('.lesson-card', { hasText: 'Hujayra tuzilishi' });
  const joinLink = liveCard.getByRole('link', { name: 'Darsga kirish' });
  check((await joinLink.getAttribute('href')) === 'https://meet.google.com/abc-defg-hij', 'student: «Darsga kirish» opens the teacher’s real link');
  await layout(stu, 'lessons-student-mobile');

  // A video lesson: the file goes up from the teacher's computer (with progress), the class is told.
  const webm = readFileSync(join(ROOT, 'e2e/fixtures/lesson.webm'));
  check(
    await putLesson({ title: 'Mitoz — video dars', topic: 'Hujayra bo‘linishi', minutes: 2, video: file('mitoz.webm', webm), shot: 'lesson-editor-desktop' }),
    'teacher: a video lesson uploaded from the computer',
  );
  await tch.goto(`${BASE}/app/lessons`);
  await layout(tch, 'lessons-teacher-desktop');
  const videoStatuses = [];
  stu.on('response', (r) => {
    if (/\/api\/lessons\/[0-9a-f-]{36}\/video$/.test(new URL(r.url()).pathname)) videoStatuses.push(r.status());
  });
  await stu.goto(`${BASE}/app/lessons`);
  await settle(stu);
  await stu.getByRole('link', { name: 'Mitoz — video dars' }).first().click();
  await stu.waitForURL(/\/app\/lessons\/[0-9a-f-]{36}$/, { timeout: 10_000 });
  const video = stu.locator('.vplayer video');
  await video.waitFor({ timeout: 10_000 });
  const duration = await video.evaluate(
    (v) =>
      new Promise((done) => {
        if (v.readyState >= 1) return done(v.duration);
        v.addEventListener('loadedmetadata', () => done(v.duration), { once: true });
        v.addEventListener('error', () => done(-1), { once: true });
        setTimeout(() => done(0), 10_000);
      }),
  );
  check(duration > 3 && duration < 5, 'student: the lesson video loads in the platform’s own player', `duration=${duration}`);
  await stu.locator('.vplayer').getByRole('button', { name: 'Ijro etish' }).first().click();
  const played = await video.evaluate(
    (v) =>
      new Promise((done) => {
        const t = setTimeout(() => done(v.currentTime), 8_000);
        v.addEventListener('timeupdate', () => {
          if (v.currentTime > 0.3) {
            clearTimeout(t);
            done(v.currentTime);
          }
        });
      }),
  );
  check(played > 0.3, 'student: the video plays (play button, the time moves)', `t=${played}`);
  check(videoStatuses.includes(206), 'the video is served in byte ranges (206 Partial Content)', videoStatuses.join(','));
  await layout(stu, 'lesson-video-student-mobile');
  await par.goto(`${BASE}/app/lessons`);
  await settle(par);
  check(await par.getByText('Mitoz — video dars').first().isVisible(), 'parent: sees the child’s online lessons (with the video lesson)');
  await layout(par, 'lessons-parent-mobile');

  // ======================================================== the site's name and logo (the administrator's «Sayt nomi va logotip»)
  {
    /** A real one-colour PNG (TEST-ONLY picture). */
    const png = (w, h, [r, g, b]) => {
      const table = Array.from({ length: 256 }, (_, n) => {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        return c >>> 0;
      });
      const crc = (buf) => {
        let c = 0xffffffff;
        for (const x of buf) c = table[(c ^ x) & 0xff] ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
      };
      const chunk = (type, data) => {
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
      const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
      return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr),
        chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))),
        chunk('IEND', Buffer.alloc(0)),
      ]);
    };
    await admin.goto(`${BASE}/app/school`);
    await settle(admin);
    const brand = admin.getByTestId('site-brand');
    const startName = await brand.getByLabel('Maktab nomi').inputValue();
    check(startName.length >= 2, `brand: the school's own name is shown for editing («${startName}»)`);
    await brand.getByLabel('Maktab nomi').fill('Sinov maktabi');
    await brand.getByRole('button', { name: 'Nomni saqlash' }).click();
    check(await toastText(admin, 'Nom saqlandi'), 'brand: the director renames their own school');
    // The cabinet's header follows at once (no reload); the main site keeps «28-Global Maktab».
    check(
      await admin
        .locator('.logo-name')
        .filter({ hasText: 'Sinov maktabi' })
        .first()
        .waitFor({ timeout: 10_000 })
        .then(
          () => true,
          () => false,
        ),
      'brand: the cabinet header shows the new school name without a reload',
    );
    const logoFile = join(mkdtempSync(join(tmpdir(), 'm28-logo-')), 'logo.png');
    writeFileSync(logoFile, png(300, 200, [242, 196, 90]));
    await brand.getByTestId('site-brand-file').setInputFiles(logoFile);
    check(
      await brand
        .getByText('Oldindan ko‘rish — hali saqlanmagan')
        .waitFor({ timeout: 10_000 })
        .then(
          () => true,
          () => false,
        ),
      'brand: the chosen logo is previewed before saving',
    );
    await brand.getByTestId('site-brand-save').click();
    check(await toastText(admin, 'Logotip saqlandi'), 'brand: the director saves the school’s own logo');
    const icon = admin.locator('.logo img.app-icon-custom').first();
    check(
      await icon.waitFor({ timeout: 10_000 }).then(
        () => true,
        () => false,
      ),
      'brand: the cabinet shows the school’s logo',
    );
    const logoState = await icon.evaluate((img) => ({ w: img.naturalWidth, h: img.naturalHeight, complete: img.complete, src: img.currentSrc })).catch((e) => ({ error: String(e) }));
    check(logoState.w === 512, 'brand: the logo was fitted into a 512×512 square', JSON.stringify(logoState));
    check(((await admin.locator('link[rel="icon"]').first().getAttribute('href')) ?? '').includes('/api/public/schools/'), 'brand: the browser tab icon is the school’s own logo');
    const pub = await newPage();
    await pub.goto(`${BASE}/about`);
    await settle(pub);
    check(/28-Global Maktab/.test(await pub.locator('header .logo-name').first().innerText()), 'brand: the public pages keep the main site’s name «28-Global Maktab»');
    check((await pub.locator('header img.app-icon-custom').count()) === 0, 'brand: the public pages keep the main site’s crest');
    await pub.close();
    await brand.getByRole('button', { name: 'Standart logotipga qaytarish' }).click();
    check(await toastText(admin, 'Standart 3D logotip qaytarildi'), 'brand: back to the built-in 3D logo');
    await brand.getByLabel('Maktab nomi').fill(startName);
    await brand.getByRole('button', { name: 'Nomni saqlash' }).click();
    check(await toastText(admin, 'Nom saqlandi'), 'brand: the name is set back for the rest of the run');
  }

  // ======================================================== interface languages: the administrator turns them on, people choose
  await admin.goto(`${BASE}/app/school`);
  await settle(admin);
  const langs = admin.getByTestId('school-languages');
  // Any language of the world catalog can be turned on; one not fully translated says how much is.
  await admin.getByTestId('language-search').fill('Русский');
  check(
    await admin
      .getByTestId('language-results')
      .locator('.lang-row', { hasText: '· ru' })
      .first()
      .getByText(/to‘liq emas · [\d,]+ %/)
      .isVisible(),
    'languages: a language not fully translated says how much is',
  );
  await admin.getByTestId('language-search').fill('uz-Cyrl');
  await admin.getByTestId('language-results').locator('.lang-row', { hasText: '· uz-Cyrl' }).getByRole('button', { name: 'Yoqish' }).click();
  check(await toastText(admin, 'Tillar saqlandi'), 'languages: the administrator turns «Ўзбекча (кирилл)» on');
  for (const [page, who] of [
    [stu, 'student'],
    [tch, 'teacher'],
    [par, 'parent'],
  ]) {
    await page.goto(`${BASE}/app/profile`);
    await settle(page);
    await Promise.all([page.waitForEvent('load'), page.getByTestId('my-language').getByLabel('Ўзбекча (кирилл)').check()]);
    await settle(page);
    check((await page.evaluate(() => document.documentElement.lang)) === 'uz-Cyrl', `languages: ${who} chooses Cyrillic in the profile — the site opens in it`);
    check(await page.getByText('Профиль ва Telegram').first().isVisible(), `languages: ${who}: the page is written in Cyrillic`);
    check(
      (await page
        .locator('.num')
        .filter({ hasText: `mod-${who}` })
        .count()) > 0,
      `languages: ${who}: the login stays as written`,
    );
    const latinLeft = await page.evaluate(() =>
      [...document.querySelectorAll('main h1, main h2, nav a, header a, button')].map((e) => e.textContent ?? '').filter((t) => /\b(?:va|bilan|uchun|sahifa|sozlamalar)\b/.test(t)),
    );
    check(latinLeft.length === 0, `languages: ${who}: no Uzbek Latin left in headings, menus and buttons`, latinLeft.slice(0, 3).join(' | '));
    if (who === 'student') await layout(page, 'cyrillic-profile-mobile');
    // Back to O‘zbekcha (lotin) for the rest of the run (the language's own name stays in Latin).
    await Promise.all([page.waitForEvent('load'), page.getByTestId('my-language').getByLabel('O‘zbekcha (lotin)').check()]);
    await settle(page);
    check(await page.getByText('Profil va Telegram').first().isVisible(), `languages: ${who} switches back to O‘zbekcha (lotin)`);
  }
  const offered = await (await fetch(`${BASE}/api/public/info`)).json();
  check(JSON.stringify(offered.languages) === '["uz-Latn","uz-Cyrl"]', 'languages: the public pages offer the school’s languages');
  await langs.locator('.lang-row', { hasText: '· uz-Cyrl' }).getByRole('button', { name: 'O‘chirish' }).click();
  check(await toastText(admin, 'Tillar saqlandi'), 'languages: the administrator turns Cyrillic off again');

  // ======================================================== public pages and the school application
  const pub = await newPage('mobile');
  for (const [path, text] of [
    ['/about', 'Biz haqimizda'],
    ['/features', 'Imkoniyatlar'],
    ['/pricing', '25 000'],
    ['/faq', 'Ko‘p beriladigan savollar'],
    ['/contact', 'Aloqa'],
    ['/privacy', 'Maxfiylik siyosati'],
    ['/terms', 'Foydalanish shartlari'],
  ]) {
    await pub.goto(`${BASE}${path}`);
    await settle(pub);
    const ok = path === '/pricing' ? await pub.getByText(text, { exact: false }).first().isVisible() : (await pub.locator('h1').first().textContent())?.includes(text);
    check(Boolean(ok), `public page ${path} opens`);
  }
  await pub.goto(`${BASE}/pricing`);
  await settle(pub);
  for (const p of ['25 000', '45 000', '240 000', '600 000']) check(await pub.getByText(p, { exact: false }).first().isVisible(), `pricing shows ${p} so‘m from the database`);
  await layout(pub, 'pricing-mobile');
  await pub.goto(`${BASE}/apply`);
  await settle(pub);
  await pub.fill('#ap-name', '15-maktab (E2E)');
  await pub.selectOption('#ap-region', 'Samarqand');
  await pub.fill('#ap-contact', 'Qodirov Botir');
  await pub.fill('#ap-phone', '+998 90 123 45 67');
  await pub.getByRole('button', { name: 'Ariza yuborish' }).click();
  check(await toastText(pub, 'qabul qilindi'), 'a school applies from the public page');
  await layout(pub, 'apply-mobile');
  await pub.goto(`${BASE}/about`);
  await settle(pub);
  check((await pub.locator('.lang-switch select').count()) === 0, 'language picker: not shown while the school offers only O‘zbekcha (lotin)');
  // BCP 47 (ULTIMATE §7): Uzbek in Latin script.
  check((await pub.evaluate(() => document.documentElement.lang)) === 'uz-Latn', 'the site stays in Uzbek (uz-Latn)');

  // ======================================================== the platform owner (SUPER_ADMIN)
  const own = await newPage('desktop', 'dark');
  await login(own, OWNER_LOGIN, OWNER_PASSWORD);
  await settle(own);
  check(
    await own
      .getByTestId('control-center')
      .waitFor({ timeout: 20_000 })
      .then(
        () => true,
        () => false,
      ),
    'owner: platform overview (control centre) opens',
  );
  await layout(own, 'platform-overview-desktop-dark');
  await own.goto(`${BASE}/app/applications`);
  await settle(own);
  await own.getByRole('button', { name: 'Ko‘rish' }).first().click();
  // Two steps on purpose: «Tasdiqlash», then «Ha, tasdiqlash».
  await own.getByTestId('app-approve').click();
  await own.getByTestId('app-approve-yes').click();
  check(await toastText(own, 'Ariza tasdiqlandi'), 'owner: the school application approved (never automatically)');
  await layout(own, 'platform-applications-desktop-dark');

  // Several schools (docs/MULTI_SCHOOL.md): the approved school is activated by the owner with its first
  // administrator; the temporary password is shown once; the new school sees only itself.
  await own.goto(`${BASE}/app/schools`);
  await settle(own);
  check((await own.getByTestId('tenant-isolation').textContent())?.includes('baza darajasida'), 'owner: schools are kept apart by the database (RLS)');
  const newRow = own.locator('tr', { hasText: '15-maktab (E2E)' });
  check((await newRow.textContent())?.includes('Faollashtirilmagan'), 'owner: the approved school waits for activation');
  await newRow.getByRole('button', { name: 'Faollashtirish' }).click();
  // The dialog opens on «Direktorga taklif havolasi»; this run takes the temporary-password way.
  await own.getByTestId('mode-password').click();
  await own.fill('#sa-name', 'Qodirov Botir');
  await own.fill('#sa-login', 'botir.e2e');
  await own.locator('.modal').getByRole('button', { name: 'Faollashtirish' }).click();
  const temp = ((await own.getByTestId('temp-password').textContent({ timeout: 15_000 })) ?? '').trim();
  check(temp.length >= 8, 'owner: the first administrator’s temporary password is shown once');
  await layout(own, 'platform-school-activated-desktop-dark');
  await own.getByRole('button', { name: 'Saqladim, yopish' }).click();
  await settle(own);
  check((await own.locator('tr', { hasText: '15-maktab (E2E)' }).textContent())?.includes('Faol'), 'owner: the school is active');
  await layout(own, 'platform-schools-desktop-dark');
  const nb = await newPage('mobile', 'light');
  await login(nb, 'botir.e2e', temp);
  await settle(nb);
  const nbUsers = await must(nb, 'GET', '/api/admin/users?limit=100');
  check(nbUsers.items.length === 1 && nbUsers.items[0].login === 'botir.e2e', 'new school’s administrator sees only their own school', String(nbUsers.items.length));
  nb.__expect4xx = true;
  const foreign = await api(nb, 'GET', `/api/students/${student.user.id}/overview`);
  nb.__expect4xx = false;
  check(foreign.status === 404, 'another school’s student does not exist for the new school', String(foreign.status));
  check(
    (
      await nb
        .locator('.sidebar-user')
        .textContent({ timeout: 5_000 })
        .catch(() => '')
    )?.includes('15-maktab (E2E)') ?? false,
    'new school’s administrator sees their school’s name',
  );
  await layout(nb, 'new-school-admin-mobile');
  await nb.close();
  for (const path of ['/app/security', '/app/health']) {
    await own.goto(`${BASE}${path}`);
    await settle(own);
    await layout(own, `platform-${path.split('/').pop()}-desktop-dark`);
  }
  own.__expect4xx = true;
  const users = await api(own, 'GET', '/api/admin/users');
  const grades = await api(own, 'GET', `/api/students/${student.user.id}/overview`);
  const loc = await api(own, 'GET', `/api/parent/children/${student.user.id}/location`);
  own.__expect4xx = false;
  check(users.status === 403 && grades.status === 403 && loc.status === 403, 'owner: no access to the school’s users, grades or locations', `${users.status} ${grades.status} ${loc.status}`);
  const schoolList = await must(admin, 'GET', '/api/admin/users?limit=100');
  check(!schoolList.items.some((u) => u.login === OWNER_LOGIN), 'the school never lists the platform owner');

  // ======================================================== certificate verification (QR)
  const certUp = await stu.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const fd = new FormData();
    fd.append('title', 'Biologiya olimpiadasi — 2-o‘rin');
    fd.append('issuer', 'Tuman XTB');
    fd.append('file', new Blob([bytes], { type: 'image/jpeg' }), 'diplom.jpg');
    const r = await fetch('/api/certificates', { method: 'POST', body: fd, credentials: 'same-origin', headers: { 'x-m28-csrf': '1', 'x-e2e-probe': '1' } });
    return { status: r.status, data: await r.json().catch(() => null) };
  }, TEST_JPEG.toString('base64'));
  check(certUp.status === 201, 'student: certificate uploaded', String(certUp.status));
  await must(admin, 'POST', `/api/admin/certificates/${certUp.data.item.id}/review`, { status: 'verified' });
  await stu.goto(`${BASE}/app/certificates`);
  await settle(stu);
  await stu.getByRole('button', { name: 'QR · tekshirish' }).click();
  await stu.getByRole('button', { name: 'Tekshirish havolasini yaratish' }).click();
  const qrImg = stu.locator('.modal img.qr-img');
  await qrImg.waitFor({ timeout: 10_000 });
  await stu.waitForFunction(() => document.querySelector('.modal img.qr-img')?.complete, null, { timeout: 10_000 }).catch(() => undefined);
  check(await qrImg.evaluate((img) => img.complete && img.naturalWidth > 0), 'student: QR code shown for the verified certificate');
  const verifyUrl = await stu.getByRole('textbox', { name: 'Tekshirish havolasi', exact: true }).inputValue();
  check(/\/verify\/[A-Za-z0-9_-]{20}$/.test(verifyUrl), 'student: verification link created', verifyUrl);
  await layout(stu, 'certificate-qr-mobile');
  const anon = await newPage('mobile');
  await anon.goto(verifyUrl);
  await settle(anon);
  check(await toastText(anon, 'tomonidan tasdiqlangan'), 'anyone with the link: the school’s confirmation');
  check(await toastText(anon, 'Sardor A.'), 'verification page: a short name («Sardor A.»)');
  check((await anon.getByText('Aliyev Sardor').count()) === 0, 'verification page: never the full name');
  check((await anon.locator('meta[name="robots"][content*="noindex"]').count()) === 1, 'verification page: not indexed by search engines');
  await layout(anon, 'certificate-verify-mobile');
  await stu.getByRole('button', { name: 'Ulashishni to‘xtatish' }).click();
  check(await toastText(stu, 'Ulashish to‘xtatildi'), 'student: sharing stopped');
  anon.__expect4xx = true;
  await anon.reload();
  await settle(anon);
  check(await toastText(anon, 'Topilmadi'), 'stopped link: «Topilmadi»');
  anon.__expect4xx = false;

  // ======================================================== tariff editing (§20.1) and exports (§10.4)
  // Tariffs are the platform's: only its owner edits them (since 2026-12-16); the director has no such page.
  check((await api(admin, 'PATCH', '/api/platform/plans/1m', { features: ['TEST'] })).status === 403, 'administrator: tariffs cannot be changed');
  const planOwner = await newPage('desktop', 'light');
  await login(planOwner, OWNER_LOGIN, OWNER_PASSWORD);
  await planOwner.goto(`${BASE}/app/payments`);
  await settle(planOwner);
  await planOwner.getByRole('tab', { name: 'Tariflar' }).click();
  await settle(planOwner);
  await planOwner.getByRole('button', { name: '1 oy tarifini tahrirlash' }).click();
  await planOwner.fill('#pl-features', '3 oylik baho va davomat tarixi\nZiyo AI bilan ko‘proq savol');
  await planOwner.locator('.modal').getByRole('button', { name: 'Saqlash' }).click();
  check(await toastText(planOwner, 'Tarif saqlandi'), 'owner: tariff features saved');
  await layout(planOwner, 'plans-owner-desktop');
  await planOwner.close();
  const pricing = await newPage('mobile');
  await pricing.goto(`${BASE}/pricing`);
  await settle(pricing);
  check(await toastText(pricing, 'Ziyo AI bilan ko‘proq savol'), 'pricing page: the administration’s feature list');
  await admin.goto(`${BASE}/app/users`);
  await settle(admin);
  const [usersFile] = await Promise.all([admin.waitForEvent('download'), admin.getByRole('link', { name: 'Excel', exact: true }).click()]);
  const usersPath = await usersFile.path();
  const usersHead = usersPath ? readFileSync(usersPath).subarray(0, 2).toString('latin1') : '';
  check(/foydalanuvchilar-\d{4}-\d{2}-\d{2}\.xlsx$/.test(usersFile.suggestedFilename()) && usersHead === 'PK', 'administrator: accounts exported to Excel', usersFile.suggestedFilename());
  await tch.goto(`${BASE}/app/journal`);
  await settle(tch);
  const [attFile] = await Promise.all([tch.waitForEvent('download'), tch.getByRole('link', { name: /Davomat \(Excel\)/ }).click()]);
  check(/^davomat-.*\.xlsx$/.test(attFile.suggestedFilename()), 'teacher: the journal’s attendance exported to Excel', attFile.suggestedFilename());
  const [csvFile] = await Promise.all([tch.waitForEvent('download'), tch.getByRole('link', { name: 'CSV', exact: true }).click()]);
  const csvPath = await csvFile.path();
  const csvText = csvPath ? readFileSync(csvPath, 'utf8') : '';
  check(csvText.includes('Aliyev Sardor;Erta ketdi;Shifokorga ketdi'), 'teacher: the CSV has the «left early» mark with its note');

  // ======================================================== «Sinf rahbari» from the teacher's card, «Hozir onlayn»
  // The live count: the teacher's and the student's pages are open — the administrator's panel counts them.
  await tch.goto(`${BASE}/app`);
  await admin.goto(`${BASE}/app`);
  await settle(admin);
  check(await admin.getByTestId('online-pill').isVisible(), 'administrator: «Hozir onlayn» always in the top bar');
  // Counted from the open live streams; the administrator's own page is counted too (asked again once its stream is open).
  const onlineTotal = async (page, atLeast) => {
    const end = Date.now() + 8000;
    let n = 0;
    while (Date.now() < end) {
      n = Number((await page.getByTestId('online-total').first().innerText()).replace(/\D/g, ''));
      if (n >= atLeast) break;
      await page.waitForTimeout(250);
    }
    return n;
  };
  const onlineNow = await onlineTotal(admin, 4);
  check(
    onlineNow >= 4,
    'administrator: the panel counts the people with a page open now (administrator, teacher, pupil, parent)',
    onlineNow >= 4 ? String(onlineNow) : `${onlineNow} ${JSON.stringify((await must(admin, 'GET', '/api/presence')).byRole)} ${stu.url()} ${par.url()}`,
  );
  await tch.goto(`${BASE}/app`);
  await settle(tch);
  check(await tch.getByTestId('online-pill').isVisible(), 'teacher: «Hozir onlayn» in the top bar (the number only)');
  check((await tch.getByTestId('online-pill').evaluate((el) => el.tagName)) === 'SPAN', 'teacher: no breakdown to open (only the administration sees it)');
  // The administrator: «Foydalanuvchilar» → the teacher's name → choose 8-M → «Sinf rahbari qilish».
  await admin.goto(`${BASE}/app/users`);
  await settle(admin);
  await admin.getByRole('button', { name: 'Karimova Dilnoza', exact: true }).click();
  await admin.getByTestId('homeroom-none').waitFor({ timeout: 10_000 });
  await admin.locator('#hr-class').selectOption(cls.id);
  await admin.getByRole('button', { name: 'Sinf rahbari qilish' }).click();
  check(await toastText(admin, 'Karimova Dilnoza endi 8-M sinf rahbari'), 'administrator: the teacher becomes 8-M’s homeroom teacher from their card');
  await admin.getByTestId('homeroom-led').getByText('8-M sinfi').waitFor({ timeout: 10_000 });
  await layout(admin, 'homeroom-card-desktop');
  await admin.keyboard.press('Escape');
  await settle(admin);
  check(await admin.getByText('8-M · sinf rahbari').first().isVisible(), 'administrator: the accounts list shows «8-M · sinf rahbari» for the teacher');
  const told = await must(tch, 'GET', '/api/notifications?limit=20');
  check(
    told.items.some((n) => n.kind === 'homeroom.assigned' && n.title === 'Siz 8-M sinfining sinf rahbarisiz'),
    'teacher: told «Siz 8-M sinfining sinf rahbarisiz»',
  );
  await tch.goto(`${BASE}/app/reports`);
  await settle(tch);
  check(await tch.getByRole('heading', { name: '8-M sinf' }).isVisible(), 'teacher: the class report of their homeroom class opens («8-M sinf»)');
  // Another teacher for 8-M: the card names who leads it and asks to confirm («Almashtirish»).
  await must(admin, 'POST', '/api/admin/users', { role: 'teacher', login: 'mod-teacher2', fullName: 'Aliyev Bobur' });
  await admin.goto(`${BASE}/app/users?r=1`);
  await settle(admin);
  await admin.getByRole('button', { name: 'Aliyev Bobur', exact: true }).click();
  await admin.getByTestId('homeroom-none').waitFor({ timeout: 10_000 });
  await admin.locator('#hr-class').selectOption(cls.id);
  check(await toastText(admin, 'sinfining sinf rahbari hozir — Karimova Dilnoza'), 'administrator: choosing a class that has a homeroom teacher says who it is');
  await admin.getByRole('button', { name: 'Almashtirish' }).click();
  check(await toastText(admin, 'Aliyev Bobur endi 8-M sinf rahbari'), 'administrator: confirmed — the class has the new homeroom teacher');
  const classes = (await must(admin, 'GET', '/api/admin/classes')).items;
  check(classes.find((c) => c.id === cls.id)?.homeroomTeacherName === 'Aliyev Bobur', 'database: 8-M’s homeroom teacher is the new one');
  const released = (await must(tch, 'GET', '/api/notifications?limit=20')).items;
  check(
    released.some((n) => n.kind === 'homeroom.removed'),
    'previous teacher: told that 8-M has another homeroom teacher',
  );
  // A phone: the same card fits the screen.
  await admin.setViewportSize({ width: 375, height: 812 });
  await admin.goto(`${BASE}/app/users`);
  await settle(admin);
  await admin.getByRole('button', { name: 'Aliyev Bobur', exact: true }).click();
  await admin.getByTestId('homeroom-led').waitFor({ timeout: 10_000 });
  await layout(admin, 'homeroom-card-phone');
  await admin.keyboard.press('Escape');
  await admin.goto(`${BASE}/app`);
  const afterMove = await onlineTotal(admin, 4);
  check(
    afterMove >= 4,
    'administrator: after moving to another page the panel still counts their own page',
    afterMove >= 4
      ? String(afterMove)
      : `${afterMove} ${JSON.stringify((await must(admin, 'GET', '/api/presence')).byRole)} totals=${JSON.stringify(await admin.getByTestId('online-total').allInnerTexts())} ${tch.url()} ${stu.url()} ${par.url()}`,
  );
  await layout(admin, 'online-panel-phone');
  await admin.setViewportSize({ width: 1440, height: 900 });
  // The public pages: one number.
  const visitor = await newPage('mobile');
  await visitor.goto(`${BASE}/`);
  await settle(visitor);
  check(await visitor.getByTestId('public-online').first().isVisible(), 'visitor: «Hozir onlayn» on the home page');

  // ======================================================== more layouts: tablet, dark phone
  const tab = await newPage('tablet');
  await login(tab, 'mod-teacher', NEW_PASSWORD);
  await tab.goto(`${BASE}/app/exams`);
  await layout(tab, 'exams-teacher-tablet');
  const dark = await newPage('mobile', 'dark');
  await login(dark, 'mod-student', NEW_PASSWORD);
  await dark.goto(`${BASE}/app/library`);
  await layout(dark, 'library-student-mobile-dark');
} catch (e) {
  problems.push(`stopped: ${e.message}`);
  console.error(e);
} finally {
  await browser.close();
}

console.log(`\nModules E2E: ${passed.length} passed, ${problems.length} problems`);
for (const p of problems) console.log(`  ✗ ${p}`);
process.exit(problems.length ? 1 : 0);
