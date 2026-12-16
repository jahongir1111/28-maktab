/**
 * Premium end to end. Premium is bought ONLY in the Premium bot (@super_adminuz_bot): a card
 * transfer, a receipt, an administrator's approval. Everything a person does on the website runs in
 * a real browser against the production build; the bots' side runs through the same core calls the
 * bots make (the bots themselves: bot/src/test/premium-bot.test.ts, account-verify.test.ts).
 * TEST-ONLY accounts, Telegram ids, card and passwords; a THROWAWAY database (its name contains "e2e").
 *
 *   npm run build && E2E_PREMIUM_DB=postgres://…/maktab28_premium_e2e PLAYWRIGHT_MODULE=… npm run e2e:premium
 *
 * Checks: the four tariffs at the exact prices; the Premium page asks to link Telegram first and shows
 * no card number, no upload and no payment gateway; the one-time deep link to the Premium bot (used
 * once, only by the same Telegram account); the bot's order (number, amount; the card only there);
 * the receipt → «Chek yuborildi»; one open order at a time; the platform owner (SUPER_ADMIN — since 2026-12-15 the
 * only one who sets the card, decides on receipts, manages Premium and tariffs) approves on the website (Premium on,
 * the bot's message to the payer queued) and rejects with a reason (the payer sees it); the director has none of
 * these pages any more; free 3 days vs 3 months of grades; a parent with Premium sees the child's 2 months and asks
 * for the location; the owner's payments (real income, the review count, both bots' honest state) with no gateway
 * words and no «mark paid»; the removed gateway routes answer 404; desktop and phone layouts; console errors and
 * unexpected 4xx/5xx.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { createHarness } from './lib/harness.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.E2E_PREMIUM_DB ?? 'postgres://postgres@localhost:5432/maktab28_premium_e2e';
if (!/e2e/.test(new URL(DB).pathname)) throw new Error('E2E_PREMIUM_DB: the database name must contain "e2e" (it is wiped)');
process.env.DATABASE_URL = DB;
const PW = 'TEST-ONLY-Prem-Passw0rd!';
const NEWPW = 'TEST-ONLY-Prem-New-Passw0rd1';
const OUT = process.env.E2E_OUT ?? resolve(ROOT, 'e2e/shots/premium');
const CARD = '8600 1234 5678 9012'; // TEST-ONLY
const TG = { student: 7_302_001, parent: 7_302_002, stranger: 7_302_099 }; // TEST-ONLY Telegram ids

const h = await createHarness({ root: ROOT, db: DB, out: OUT, adminPassword: PW, newPassword: NEWPW });
await h.start();
// The core services below write the receipt where the server reads it.
process.env.UPLOAD_DIR = h.uploads;
const core = (p) => import(pathToFileURL(resolve(ROOT, 'packages/core/dist', p)).href);
const tgid = await core('services/telegram-identity.js');
const pay = await core('services/payment-requests.js');
await tgid.saveBotProfile('account', 'test_only_cod_bot');
await tgid.saveBotProfile('premium', 'test_only_premium_bot');
const sql = new pg.Client({ connectionString: DB });
await sql.connect();

const tz = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(d);
const daysAgo = (n) => tz(new Date(Date.now() - n * 86_400_000));
const flat = (s) => (s ?? '').replace(/\s+/g, ' ');
const GATEWAYS = /\b(Payme|Click|Uzcard|Humo|Merchant|Service ID|callback|Hali sozlanmagan)\b/i;

/** fetch through the signed-in page; `probe` marks a refusal the test provokes on purpose. */
const call = (page, method, url, body, probe = false) =>
  page.evaluate(
    async ({ method, url, body, probe }) => {
      const r = await fetch(url, {
        method,
        headers: { 'content-type': 'application/json', ...(method !== 'GET' ? { 'x-m28-csrf': '1' } : {}), ...(probe ? { 'x-e2e-probe': '1' } : {}) },
        body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
      });
      return { status: r.status, data: await r.json().catch(() => null) };
    },
    { method, url, body, probe },
  );
async function must(page, method, url, body) {
  const r = await call(page, method, url, body);
  if (r.status >= 300) throw new Error(`${method} ${url} -> ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}
const bodyText = (page) => page.evaluate(() => document.body.innerText);
const seen = (page, text, timeout) => h.visible(page.getByText(text, { exact: false }), timeout);
async function outboxFor(chatId, re) {
  const { rows } = await sql.query('select text from telegram_outbox where bot = $1 and chat_id = $2 order by id', ['premium', String(chatId)]);
  return rows.some((r) => re.test(r.text));
}

/** Telegram is not reachable from the test machine: t.me opens a stand-in page in the new tab. */
async function stubTelegram(page) {
  await page.context().route('https://t.me/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>Telegram (TEST stand-in)</title>' }));
}

/** «Telegram akkauntini bog‘lash» on the profile page; the account bot's side through core. */
async function linkTelegram(page, who, tgId, login) {
  await page.goto(`${h.BASE}/app/profile`);
  await h.settle(page);
  const card = page.locator('section[aria-labelledby="tg-identity-title"]');
  const popup = page
    .context()
    .waitForEvent('page', { timeout: 4000 })
    .catch(() => null);
  await card.getByRole('button', { name: 'Telegram akkauntini bog‘lash' }).click();
  const botLink = card.getByRole('link', { name: /test_only_cod_bot ni ochish/ });
  await botLink.waitFor({ timeout: 10_000 });
  const href = (await botLink.getAttribute('href')) ?? '';
  await (await popup)?.close();
  h.check(href.startsWith('https://t.me/test_only_cod_bot?start=v_'), `${who}: the account bot opens with a one-time link`, href);
  const claim = await tgid.claimTelegramVerification(href.split('start=v_')[1], { id: tgId, chatId: tgId, username: `test_only_${who}` });
  const code = await tgid.identifyForVerification(tgId, { kind: 'login', value: login });
  h.check(claim.ok && code.ok, `${who}: the account bot claims the link and gives a code after the login`, JSON.stringify({ claim, code: code.ok }));
  await page.fill('#tg-code', code.code);
  await card.getByRole('button', { name: 'Tasdiqlash' }).click();
  await card.getByText('Telegram akkaunti muvaffaqiyatli ulandi.').waitFor({ timeout: 10_000 });
  h.check(true, `${who}: Telegram linked on the website`);
}

/** «Premium sotib olish» on the website → the one-time link to the Premium bot. */
async function openPremiumBot(page, planTitle) {
  await page.goto(`${h.BASE}/app/premium`);
  await h.settle(page);
  await page.getByRole('radio', { name: new RegExp(`^${planTitle}`) }).click();
  const popup = page
    .context()
    .waitForEvent('page', { timeout: 4000 })
    .catch(() => null);
  const [res] = await Promise.all([page.waitForResponse((r) => r.url().endsWith('/api/me/premium/bot-link')), page.getByRole('button', { name: 'Premium sotib olish' }).click()]);
  const { deepLink } = await res.json();
  const win = await popup;
  await win?.waitForLoadState('domcontentloaded').catch(() => undefined);
  const opened = win?.url() ?? '';
  await win?.close();
  return { deepLink, token: deepLink.split('start=p_')[1], opened };
}

/** The receipt photo the payer sends to the bot: a real JPEG (a screenshot of the page). */
const receiptOf = async (page) => ({ buffer: await page.screenshot({ type: 'jpeg', quality: 70, clip: { x: 0, y: 0, width: 320, height: 240 } }), originalName: 'chek.jpg' });

const orderRow = (page, number) => page.locator('tbody tr').filter({ has: page.locator('td[data-label="№"]', { hasText: new RegExp(`^\\s*${number}\\s*$`) }) });

async function review(adminPage, number, action, note) {
  await adminPage.goto(`${h.BASE}/app/payment-requests`);
  await h.settle(adminPage);
  await orderRow(adminPage, number).getByRole('button', { name: 'Ko‘rish' }).click();
  const modal = adminPage.locator('.modal');
  await modal.getByText(`Buyurtma №${number}`).waitFor({ timeout: 10_000 });
  h.check(await h.visible(modal.locator('img.receipt-img')), `administrator: order №${number} shows the receipt photo`);
  if (action === 'approve') {
    adminPage.once('dialog', (d) => void d.accept());
    await modal.getByRole('button', { name: /Pul tushdi/ }).click();
    return seen(adminPage, 'Premium faollashdi');
  }
  await modal.locator('textarea').fill(note);
  await modal.getByRole('button', { name: 'Rad etish' }).click();
  return seen(adminPage, 'Rad etildi — sababi foydalanuvchiga yuborildi');
}

try {
  // ---------------- the director prepares a class, accounts and real grades ----------------
  const admin = await h.newPage('desktop', 'light');
  await h.login(admin, 'direktor', PW);
  const cls = (await must(admin, 'POST', '/api/admin/classes', { name: '9-P', gradeLevel: 9 })).item;
  const subj = (await must(admin, 'POST', '/api/admin/subjects', { name: 'Fizika' })).item;
  const teacher = await must(admin, 'POST', '/api/admin/users', { role: 'teacher', login: 'qp-teacher', fullName: 'QP Oqituvchi Sinov' });
  const student = await must(admin, 'POST', '/api/admin/users', { role: 'student', login: 'qp-student', fullName: 'QP Oquvchi Sinov', classId: cls.id });
  const parent = await must(admin, 'POST', '/api/admin/users', { role: 'parent', login: 'qp-parent', fullName: 'QP Ota-ona Sinov' });
  const ta = (await must(admin, 'POST', '/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id })).item;
  // Yesterday (inside the free 3 days), 10 and 45 days ago (Premium only).
  await must(admin, 'POST', '/api/teacher/grades', { assignmentId: ta.id, gradedOn: daysAgo(1), entries: [{ studentId: student.user.id, value: 5, comment: 'yaqinda' }] });
  await must(admin, 'POST', '/api/teacher/grades', { assignmentId: ta.id, gradedOn: daysAgo(10), entries: [{ studentId: student.user.id, value: 4, comment: 'o‘n kun oldin' }] });
  await must(admin, 'POST', '/api/teacher/grades', { assignmentId: ta.id, gradedOn: daysAgo(45), entries: [{ studentId: student.user.id, value: 3, comment: 'qirq besh kun oldin' }] });
  const { code: parentCode } = await must(admin, 'POST', `/api/admin/students/${student.user.id}/parent-code`);

  // ---------------- the director has no Premium, payment or AI-provider pages any more ----------------
  const nav = flat(await admin.locator('nav').first().innerText());
  h.check(
    !/Karta to‘lovlari|Premium boshqaruvi|Obunalar va tariflar|AI provayderlari/.test(nav) && nav.includes('AI qoidalari'),
    'director: only the school’s «AI qoidalari», no Premium or payment pages',
    nav.slice(0, 400),
  );
  h.check((await call(admin, 'GET', '/api/platform/payment-settings', undefined, true)).status === 403, 'director: the card API is refused');

  // ---------------- the platform owner sets the card (one for every school; never shown in full again) ----------------
  const own = await h.newPage('desktop', 'light');
  await h.ownerLogin(own);
  await own.goto(`${h.BASE}/app/payment-requests`);
  await h.settle(own);
  await own.getByRole('button', { name: 'O‘zgartirish' }).click();
  await own.getByLabel('Karta orqali to‘lov yoqilgan').check();
  await own.fill('#cs-n', CARD);
  await own.fill('#cs-h', 'TEST-ONLY MAKTAB');
  await own.fill('#cs-b', 'Test bank');
  await own.getByRole('button', { name: 'Saqlash' }).click();
  h.check(await seen(own, '•••• •••• •••• 9012'), 'owner: the card is saved and shown masked (last 4 digits)');
  const settings = await must(own, 'GET', '/api/platform/payment-settings');
  h.check(settings.cardLast4 === '9012' && !JSON.stringify(settings).includes('8600123456789012'), 'the website API never returns the full card number', JSON.stringify(settings));
  await h.inspect(own, 'premium-owner-card-desktop');

  // ---------------- student: free 3 days, Premium needs Telegram first ----------------
  const st = await h.newPage('desktop', 'light');
  await stubTelegram(st);
  await h.firstLogin(st, 'qp-student', student.temporaryPassword);
  await st.goto(`${h.BASE}/app/grades`);
  await h.settle(st);
  h.check(await seen(st, 'yaqinda'), 'grades: the recent grade is shown');
  h.check(!(await seen(st, 'o‘n kun oldin', 1500)), 'grades: the 10-day-old grade is not in the free 3 days');
  h.check(await seen(st, 'oxirgi 3 kun'), 'grades: the free period is labelled');
  await st.goto(`${h.BASE}/app/premium`);
  await h.settle(st);
  const prices = flat(await st.locator('.plan-grid').innerText());
  for (const p of ['25 000', '45 000', '240 000', '600 000']) h.check(prices.includes(p), `tariff shown at ${p} so‘m`, prices);
  h.check(await h.visible(st.getByRole('link', { name: 'Telegram akkauntini bog‘lash' })), 'not linked: Premium asks to link Telegram first');
  h.check((await st.getByRole('button', { name: 'Premium sotib olish' }).count()) === 0, 'not linked: no purchase button yet');
  const page1 = await bodyText(st);
  h.check(
    !GATEWAYS.test(page1) && !/8600|9012/.test(page1) && (await st.locator('input[type=file]').count()) === 0,
    'Premium page: no gateway, no card number, no receipt upload',
    page1.match(GATEWAYS)?.[0] ?? '',
  );
  await h.inspect(st, 'premium-not-linked-desktop');

  await linkTelegram(st, 'student', TG.student, 'qp-student');
  const info = await must(st, 'GET', '/api/me/payment-requests');
  h.check(
    info.telegramLinked === true && info.premiumBot === 'test_only_premium_bot' && !JSON.stringify(info).includes('8600'),
    'payer API: linked, the Premium bot named, no card data',
    JSON.stringify(info).slice(0, 300),
  );
  const plan1 = info.plans.find((p) => p.months === 1);

  // ---------------- student buys 1 month in the Premium bot ----------------
  const link1 = await openPremiumBot(st, '1 oy');
  h.check(/^https:\/\/t\.me\/test_only_premium_bot\?start=p_[A-Za-z0-9_-]{32}$/.test(link1.deepLink), 'deep link to the Premium bot with a one-time token', link1.deepLink);
  h.check(link1.opened === link1.deepLink, 'the button opens exactly that link in a new tab (Telegram)', link1.opened);
  const stranger = await pay.premiumBotUser(TG.stranger, (await openPremiumBot(st, '1 oy')).token);
  h.check(!stranger.ok && stranger.reason === 'link_other_telegram', 'another Telegram account cannot use the student’s link', JSON.stringify(stranger));
  const who = await pay.premiumBotUser(TG.student, link1.token);
  h.check(who.ok && who.user.id === student.user.id && who.planId === plan1.id, 'the Premium bot recognises the student and the chosen tariff', JSON.stringify(who));
  const replay = await pay.premiumBotUser(TG.student, link1.token);
  h.check(!replay.ok && replay.reason === 'link_invalid', 'the same link does not work twice', JSON.stringify(replay));
  const order1 = await pay.createBotOrder(who.user, TG.student, who.planId);
  h.check(
    flat(order1.amountText) === '25 000 so‘m' && order1.card.number === CARD && order1.number > 0,
    'bot order: number, 25 000 so‘m and the card (only in the bot)',
    JSON.stringify({ n: order1.number, a: order1.amountText }),
  );
  await st.goto(`${h.BASE}/app/premium`);
  await h.settle(st);
  h.check(await seen(st, `Ochiq buyurtma №${order1.number}: Chek kutilmoqda`), 'website follows the bot: «Chek kutilmoqda»');
  await pay.submitBotReceipt(who.user, await receiptOf(st));
  const twice = await pay.createBotOrder(who.user, TG.student, who.planId).then(
    () => null,
    (e) => e,
  );
  h.check(twice?.statusCode === 409, 'one open order at a time: a new order waits for the review', String(twice?.message));
  await st.reload();
  await h.settle(st);
  h.check(await seen(st, 'Administrator tekshirmoqda'), 'after the receipt: the website says the administrator is checking');
  h.check(flat(await st.locator('section[aria-labelledby="orders-title"]').innerText()).includes('Chek yuborildi'), 'payment history: «Chek yuborildi»');
  h.check((await must(st, 'GET', '/api/me/subscription')).premium.active === false, 'a receipt is not a payment: Premium is still off');
  await h.inspect(st, 'premium-receipt-sent-desktop');

  // ---------------- the platform owner checks the bank and approves on the website ----------------
  await own.goto(`${h.BASE}/app/payment-requests`);
  await h.settle(own);
  h.check(await h.visible(orderRow(own, order1.number)), 'owner: the bot’s order is in «Tekshirish kerak»');
  h.check(await seen(own, 'Maktab'), 'owner: the order shows its school');
  await h.inspect(own, 'premium-owner-queue-desktop');
  h.check(await review(own, order1.number, 'approve'), 'owner: «Pul tushdi — tasdiqlash» → Premium on');
  h.check(await outboxFor(TG.student, /tasdiqlandi/i), 'the Premium bot’s message to the payer is queued (approved)');
  await st.goto(`${h.BASE}/app/premium`);
  await h.settle(st);
  const status1 = flat(await st.locator('section[aria-labelledby="sub-title"]').innerText());
  h.check(status1.includes('faol') && status1.includes('1 oy') && status1.includes('Tugaydi'), 'student: status «faol», the plan and the end date', status1);
  h.check(flat(await st.locator('section[aria-labelledby="orders-title"]').innerText()).includes('Tasdiqlandi'), 'payment history: «Tasdiqlandi»');
  // The person's own ID — what they tell the administration about Premium (never a username).
  const shownId = (await st.getByTestId('user-id').innerText()).trim();
  h.check(shownId === student.user.id, 'student: the Premium page shows the person’s own ID', shownId);
  h.check((await st.getByRole('button', { name: /nusxalash/i }).count()) >= 1, 'student: the ID has a copy button');
  await h.inspect(st, 'premium-active-desktop');
  await st.goto(`${h.BASE}/app/grades`);
  await h.settle(st);
  h.check(await seen(st, 'qirq besh kun oldin'), 'with Premium the 45-day-old grade appears (3 months)');

  // ---------------- parent (phone, dark): rejected first, approved after ----------------
  const par = await h.newPage('mobile', 'dark');
  await stubTelegram(par);
  await h.firstLogin(par, 'qp-parent', parent.temporaryPassword);
  // A verified account (here through Telegram) links a child with the school's one-time code.
  await linkTelegram(par, 'parent', TG.parent, 'qp-parent');
  await par.goto(`${h.BASE}/app`);
  await par.fill('#pl-code', parentCode);
  await par.getByRole('button', { name: 'Bog‘lash' }).click();
  await par.getByRole('link', { name: /QP Oquvchi Sinov/ }).waitFor({ timeout: 10_000 });
  h.check(true, 'parent: the child is linked with the one-time code');
  const linkP = await openPremiumBot(par, '2 oy');
  const whoP = await pay.premiumBotUser(TG.parent, linkP.token);
  const orderP = await pay.createBotOrder(whoP.user, TG.parent, whoP.planId);
  h.check(flat(orderP.amountText) === '45 000 so‘m', 'parent: the bot order for 2 months is 45 000 so‘m', orderP.amountText);
  await pay.submitBotReceipt(whoP.user, await receiptOf(par));
  h.check(await review(own, orderP.number, 'reject', 'Summa kartaga tushmagan (TEST)'), 'owner: rejects with a reason');
  h.check(await outboxFor(TG.parent, /rad etildi/i), 'the Premium bot’s message to the payer is queued (rejected, with the reason)');
  await par.goto(`${h.BASE}/app/premium`);
  await h.settle(par);
  const histP = flat(await par.locator('section[aria-labelledby="orders-title"]').innerText());
  h.check(histP.includes('Rad etildi') && histP.includes('Summa kartaga tushmagan'), 'parent: «Rad etildi» and the reason in the history', histP);
  h.check((await must(par, 'GET', '/api/me/subscription')).premium.active === false, 'a rejected order adds no Premium');
  await h.inspect(par, 'premium-rejected-mobile-dark');
  const orderP2 = await pay.createBotOrder(whoP.user, TG.parent, whoP.planId);
  await pay.submitBotReceipt(whoP.user, await receiptOf(par));
  h.check(await review(own, orderP2.number, 'approve'), 'owner: the second receipt is approved');
  await par.goto(`${h.BASE}/app/premium`);
  await h.settle(par);
  h.check(flat(await par.locator('section[aria-labelledby="sub-title"]').innerText()).includes('2 oy'), 'parent: Premium 2 oy is active');
  await h.inspect(par, 'premium-active-mobile-dark');

  const kid = (await must(par, 'GET', '/api/parent/children')).items[0];
  await par.goto(`${h.BASE}/app/child/${kid.id}`);
  await h.settle(par);
  await par.getByRole('tab', { name: 'Baholar' }).click();
  await par.getByRole('button', { name: '2 oy', exact: true }).click();
  h.check(await seen(par, 'qirq besh kun oldin'), 'parent with Premium sees the child’s 2-month grades');
  await par.getByRole('tab', { name: 'Joylashuv' }).click();
  await par.getByRole('button', { name: 'Rozilik so‘rash' }).click();
  h.check(await seen(par, 'Farzandingiz o‘z akkauntida rozilik berishi kerak'), 'parent with Premium asks the child for location consent');
  await h.inspect(par, 'premium-parent-child-mobile-dark');

  // ---------------- the school's area: placed by the director; a child leaving it asks the homeroom teacher ----------------
  await must(admin, 'PATCH', `/api/admin/classes/${cls.id}`, { homeroomTeacherId: teacher.user.id });
  await admin.goto(`${h.BASE}/app/school`);
  await h.settle(admin);
  const zoneCard = admin.getByTestId('school-zone');
  await zoneCard.waitFor({ timeout: 10_000 });
  h.check(await seen(admin, 'Hudud hali belgilanmagan'), 'director: no area yet — nobody is told');
  // Coordinates pasted as one «lat, lng» pair fill both fields (TEST-ONLY point).
  await admin.fill('#zone-lat', '41.311081, 69.240562');
  h.check((await admin.inputValue('#zone-lng')) === '69.240562', 'director: a pasted «lat, lng» fills both fields');
  await zoneCard.getByLabel('Radius, metr').fill('200');
  await admin.fill('#zone-from', '00:00');
  await admin.fill('#zone-to', '23:59');
  await zoneCard.getByRole('button', { name: 'Ya', exact: true }).click();
  await zoneCard.getByRole('button', { name: 'Hududni saqlash' }).click();
  h.check(await seen(admin, 'Maktab hududi saqlandi: radius 200 m'), 'director: the area is saved');
  h.check((await zoneCard.locator('.tile-map-zone').count()) === 1, 'director: the area is drawn on the map');
  await zoneCard.getByText('O‘zgarishlar tarixi').click();
  h.check(await seen(admin, 'radius 200 m ·'), 'director: the change history (who, when, radius, hours)');
  await h.inspect(admin, 'school-zone-desktop');

  // The child accepts on the website: the sharing starts by itself and only a parent stops it (consent 2026-12).
  await st.goto(`${h.BASE}/app/profile`);
  await h.settle(st);
  await st.getByRole('button', { name: 'Roziman' }).click();
  h.check(await seen(st, 'Rozilik berildi'), 'student: the consent is given on the website');
  h.check(await seen(st, 'doimiy, faqat ota-onangiz to‘xtatadi'), 'student: the sharing is on — always visible, only a parent stops it');
  h.check(await seen(st, 'Maktab hududi: radius'), 'student: the school’s area and its rule are shown');
  h.check((await st.locator('.share-banner').getByRole('button', { name: 'To‘xtatish' }).count()) === 0, 'student: no «To‘xtatish» button for the child');
  const stopTry = await call(st, 'DELETE', '/api/me/location/share', {}, true);
  h.check(stopTry.status === 403 && stopTry.data?.error?.code === 'parent_controls', 'server: the child cannot stop it (403 parent_controls)', JSON.stringify(stopTry));
  const shareNow = (await must(st, 'GET', '/api/me/location')).share;
  h.check(shareNow?.persistent === true, 'server: the session has no end (persistent)', JSON.stringify(shareNow));
  // The phone's fixes (this browser has no GPS), with the phone's battery reading: inside, then twice ~600 m away,
  // minutes apart (TEST-ONLY: the stored fix is moved two minutes back; real phones send every 10 s – 1 min).
  const later = () => sql.query("update location_positions set recorded_at = recorded_at - interval '2 minutes'");
  await must(st, 'POST', '/api/me/location', { lat: 41.311081, lng: 69.240562, accuracy: 10, source: 'web', battery: { levelPct: 76, charging: false } });
  await later();
  await must(st, 'POST', '/api/me/location', { lat: 41.3165, lng: 69.240562, accuracy: 10, source: 'web', battery: { levelPct: 76, charging: false } });
  h.check((await sql.query('select status from location_zone_exits')).rows.map((r) => r.status).join() === 'uncertain', 'one outside fix: only «uncertain» — nobody is told');
  await later();
  await must(st, 'POST', '/api/me/location', { lat: 41.317, lng: 69.240562, accuracy: 12, source: 'web', battery: { levelPct: 75, charging: false } });
  const exits = (await sql.query('select id, status from location_zone_exits')).rows;
  h.check(exits.length === 1 && exits[0].status === 'pending', 'two clear outside fixes: a reliable exit for the homeroom teacher', JSON.stringify(exits));

  // The parent sees the area, the wait for the teacher and the phone's real battery reading.
  await par.goto(`${h.BASE}/app/child/${kid.id}?tab=location`);
  await h.settle(par);
  h.check(await seen(par, 'sinf rahbariga xabar berildi'), 'parent: «… maktab hududidan chiqdi — sinf rahbariga xabar berildi»');
  h.check(await seen(par, 'Zaryad: 75%'), 'parent: the phone’s battery «Zaryad: 75%»');
  h.check((await par.locator('.tile-map-zone').count()) === 1, 'parent: the area is drawn around the school');
  await h.inspect(par, 'zone-exit-parent-mobile-dark');

  // The homeroom teacher (the notification's link) answers YO‘Q, then HA.
  const tch = await h.newPage('mobile', 'light');
  await h.firstLogin(tch, 'qp-teacher', teacher.temporaryPassword);
  await tch.goto(`${h.BASE}/app/zone-exits?exit=${exits[0].id}`);
  await h.settle(tch);
  h.check(await seen(tch, 'QP Oquvchi Sinov · 9-P'), 'teacher: the child and the class');
  h.check(await seen(tch, 'aniqlik ±10 m'), 'teacher: the time and the accuracy of the exit point');
  h.check((await tch.locator('[data-testid="zone-exit"] .tile-map-zone').count()) === 1, 'teacher: the exit point on a map with the school circle');
  await h.inspect(tch, 'zone-exits-teacher-mobile');
  await tch.getByRole('button', { name: 'YO‘Q — ruxsat yo‘q, tekshirish kerak' }).click();
  h.check(await seen(tch, 'YO‘Q — ota-onaga ogohlantirish yuborildi'), 'teacher: YO‘Q is sent');
  h.check((await sql.query('select status from location_zone_exits')).rows[0]?.status === 'denied', 'server: the exit is «denied»');
  const warned = (await sql.query("select body from notifications where kind = 'location.zone' and title = 'Diqqat: darsdan ruxsatsiz chiqish'")).rows;
  h.check(warned.length === 1 && warned[0].body.includes('Sinf rahbari bu holatni ruxsatsiz chiqish ehtimoli sifatida tekshirmoqda'), 'parent: told in the agreed words (YO‘Q)', warned[0]?.body);
  await tch.getByRole('button', { name: 'HA — ruxsat bilan, uyga qaytyapti' }).click();
  h.check(await seen(tch, 'HA — ota-onaga «farzandingiz uyga qaytmoqda» xabari yuborildi'), 'teacher: HA is sent');
  const home = (await sql.query("select count(*)::int as n from notifications where kind = 'location.zone' and title = 'Farzandingiz uyga qaytmoqda'")).rows[0].n;
  h.check(home === 1, 'parent: «Farzandingiz uyga qaytmoqda» (HA)');
  const decided = (await sql.query("select action from audit_logs where action like 'zone.%' order by id")).rows.map((r) => r.action);
  h.check(decided.join() === 'zone.exit_denied,zone.exit_approved', 'the teacher’s decisions are audited', decided.join());
  await st.goto(`${h.BASE}/app/profile`);
  await h.settle(st);
  h.check(await seen(st, 'HA — ruxsat bilan, uyga qaytyapti'), 'student: the teacher’s answer is shown');
  const director = JSON.stringify(await must(admin, 'GET', '/api/admin/location'));
  h.check(!/exit|zone|41\.31/.test(director), 'director: nothing about the exit or the position', director);

  // Only the parent pauses and resumes; the child sees it.
  await par.goto(`${h.BASE}/app/child/${kid.id}?tab=location`);
  await h.settle(par);
  await par.getByRole('button', { name: 'Ulashishni to‘xtatish' }).click();
  h.check(await seen(par, 'Ulashish to‘xtatildi — farzandingizga xabar berildi'), 'parent: paused');
  h.check(await seen(par, 'Farzandingiz o‘zi qayta yoqa olmaydi'), 'parent: the child cannot resume it');
  await st.goto(`${h.BASE}/app/profile`);
  await h.settle(st);
  h.check(await seen(st, 'uni faqat ota-onangiz qayta yoqadi'), 'student: sees that the parent paused it');
  await par.getByRole('button', { name: 'Qayta yoqish' }).click();
  h.check(await seen(par, 'Ulashish qayta yoqildi'), 'parent: resumed');
  h.check((await must(st, 'GET', '/api/me/location')).share?.persistent === true, 'server: the sharing is on again');

  // ---------------- the owner: payments, subscriptions, bots — no gateway, no «mark paid» ----------------
  await own.goto(`${h.BASE}/app/payments`);
  await h.settle(own);
  const income = flat(await own.locator('.total', { hasText: 'Tushum' }).textContent());
  h.check(income.includes('70 000'), 'owner: real income 70 000 so‘m (25 000 + 45 000)', income);
  h.check(await seen(own, 'QP Oquvchi Sinov'), 'owner: who paid');
  h.check(await seen(own, `№${order1.number}`), 'owner: the bot order number next to the payment');
  h.check((await own.getByRole('button', { name: /to‘landi|qo‘lda/i }).count()) === 0, 'owner: no button marks a payment paid');
  const payText = [await bodyText(own)];
  await h.inspect(own, 'premium-owner-payments-desktop');
  await own.getByRole('tab', { name: 'Obunalar' }).click();
  await h.settle(own);
  h.check(await seen(own, 'Premium foydalanuvchilar: 2'), 'owner: two Premium users');
  payText.push(await bodyText(own));
  await own.getByRole('tab', { name: 'Botlar', exact: true }).click();
  await h.settle(own);
  const bots = flat(await bodyText(own));
  h.check(bots.includes('@test_only_premium_bot') && bots.includes('@test_only_cod_bot'), 'owner: both bots by name', bots.slice(0, 300));
  h.check(!(await h.visible(own.locator('.integration .badge-green'), 1500)), 'no bot process runs here — nothing is shown as «ishlayapti»');
  payText.push(bots);
  await h.inspect(own, 'premium-owner-bots-desktop');
  await own.getByRole('tab', { name: 'Tariflar' }).click();
  await h.settle(own);
  payText.push(await bodyText(own));
  const hit = payText.join('\n').match(GATEWAYS);
  h.check(!hit, 'owner’s payment pages: no Payme / Click / Uzcard / Humo / merchant / callback / «Hali sozlanmagan»', hit?.[0] ?? '');

  // ---------------- Premium given free by the platform owner (as @super_adminuz_bot does it) ----------------
  const premiumAdmin = await core('services/premium-admin.js');
  const me = await must(own, 'GET', '/api/auth/me');
  // The student's paid month is cancelled (the payment stays), then a free month is given: the page says so honestly.
  await premiumAdmin.adminCancelPremium(me.user.id, { userId: student.user.id, reason: 'E2E — TEST', opKey: 'e2e-web-cancel' });
  await premiumAdmin.adminGrantPremium(me.user.id, { userId: student.user.id, duration: { months: 1 }, reason: 'E2E — TEST', opKey: 'e2e-web-free', kind: 'grant' });
  await st.goto(`${h.BASE}/app/premium`);
  await h.settle(st);
  const freeText = flat(await st.locator('section[aria-labelledby="sub-title"]').innerText());
  h.check(
    freeText.includes('faol') && freeText.includes('1 oy (bepul)') && freeText.includes('administrator bergan (to‘lovsiz)'),
    'student: a free Premium is shown as «(bepul) — administrator bergan (to‘lovsiz)»',
    freeText,
  );
  h.check(
    (await must(own, 'GET', '/api/platform/payments?limit=50')).items.some((x) => x.requestNumber === order1.number && x.userId === student.user.id),
    'the cancelled paid month keeps its payment',
  );
  await h.inspect(st, 'premium-free-desktop');

  // ---------------- the platform owner manages Premium on the website ----------------
  await own.goto(`${h.BASE}/app/premium-manage`);
  await h.settle(own);
  h.check(await seen(own, 'Premium boshqaruvi'), 'owner: «Premium boshqaruvi» page');
  await own.getByLabel('Ism, login, ichki ID yoki Telegram ID').fill('qp-student');
  await own.getByRole('button', { name: 'Qidirish' }).click();
  await own.getByRole('button', { name: /QP Oquvchi Sinov/ }).click();
  h.check((await own.getByTestId('pm-user-id').innerText()).trim() === student.user.id, 'owner: the card shows the person’s internal ID');
  const beforeUntil = (await must(own, 'GET', `/api/platform/premium/users/${student.user.id}`)).user.premium.until;
  await own.getByRole('button', { name: 'Uzaytirish', exact: true }).click();
  const dlg = own.getByRole('dialog');
  await dlg.getByLabel('Muddat').selectOption('custom');
  await dlg.getByLabel('Necha').fill('10');
  await dlg.getByLabel('Sabab (majburiy)').fill('Olimpiada g‘olibi — E2E');
  await dlg.getByRole('button', { name: 'Davom etish' }).click();
  h.check(await h.visible(dlg.getByText('10 kun qo‘shiladi', { exact: false })), 'owner: the final confirmation says what will happen');
  await h.inspect(own, 'premium-manage-confirm-desktop');
  await dlg.getByRole('button', { name: 'Ha, tasdiqlayman' }).click();
  h.check(await seen(own, 'Premium uzaytirildi'), 'owner: «Premium uzaytirildi»');
  const afterUntil = (await must(own, 'GET', `/api/platform/premium/users/${student.user.id}`)).user.premium.until;
  h.check(new Date(afterUntil).getTime() - new Date(beforeUntil).getTime() === 10 * 86_400_000, 'owner: 10 days added to the current end', `${beforeUntil} → ${afterUntil}`);
  h.check(await h.visible(own.locator('.pm-history').getByText('sabab: Olimpiada g‘olibi — E2E', { exact: false })), 'owner: the history shows the change with its reason');
  h.check((await call(st, 'GET', '/api/platform/premium/search?q=qp', undefined, true)).status === 403, 'student: the management API is refused');
  await h.inspect(own, 'premium-manage-desktop');
  const adminPhone = await h.newPage('mobile', 'dark');
  await h.ownerLogin(adminPhone);
  await adminPhone.goto(`${h.BASE}/app/premium-manage`);
  await h.settle(adminPhone);
  await adminPhone.getByLabel('Ism, login, ichki ID yoki Telegram ID').fill('QP Oquvchi');
  await adminPhone.getByRole('button', { name: 'Qidirish' }).click();
  await adminPhone.getByRole('button', { name: /QP Oquvchi Sinov/ }).click();
  h.check(await h.visible(adminPhone.locator('.pm-history')), 'owner (phone): card and history open');
  await h.inspect(adminPhone, 'premium-manage-mobile-dark');
  await adminPhone.close();

  // ---------------- the administrator's standard test length ----------------
  await admin.goto(`${h.BASE}/app/school`);
  await h.settle(admin);
  await admin.getByLabel('Standart davomiylik (daqiqa)').fill('40');
  await admin.getByRole('button', { name: 'Davomiylikni saqlash' }).click();
  h.check(await seen(admin, 'Testning standart davomiyligi: 40 daqiqa'), 'admin: the standard test length is saved');
  h.check((await must(admin, 'GET', '/api/admin/settings/exams')).examDefaultMinutes === 40, 'API: the standard length is 40 minutes');
  await h.inspect(admin, 'school-exam-settings-desktop');

  // ---------------- public «Ro‘yxatdan o‘tish» ----------------
  const visitor = await h.newPage('mobile', 'light');
  await visitor.goto(`${h.BASE}/register`);
  await h.settle(visitor);
  h.check(await h.visible(visitor.getByRole('heading', { name: 'Ro‘yxatdan o‘tish' })), 'public: the «Ro‘yxatdan o‘tish» page');
  h.check((await visitor.getByRole('link', { name: 'Maktabni ulash arizasi' }).getAttribute('href')) === '/apply', 'public: it leads to the school application');
  h.check((await visitor.locator('main').getByRole('link', { name: 'Kirish' }).getAttribute('href')) === '/login', 'public: it leads to signing in');
  await h.inspect(visitor, 'register-mobile');
  await visitor.close();

  // ---------------- a card transfer given back: only the owner, with a reason and a tick; its Premium ends ----------------
  await own.goto(`${h.BASE}/app/payment-requests`);
  await h.settle(own);
  await own.getByRole('group', { name: 'Holat bo‘yicha' }).getByRole('button', { name: 'Tasdiqlandi', exact: true }).click();
  await orderRow(own, orderP2.number).getByRole('button', { name: 'Ko‘rish' }).click();
  const rmodal = own.locator('.modal');
  await rmodal.getByText(`Buyurtma №${orderP2.number}`).waitFor({ timeout: 10_000 });
  await rmodal.getByRole('button', { name: 'Pulni qaytarish' }).click();
  const markBtn = rmodal.getByRole('button', { name: 'Qaytarildi deb belgilash' });
  h.check(await markBtn.isDisabled(), 'owner: «Qaytarildi deb belgilash» waits for a reason and the tick');
  await rmodal.getByLabel('Qaytarish sababi (foydalanuvchiga yuboriladi)').fill('Ikki marta to‘langan (TEST)');
  h.check(await markBtn.isDisabled(), 'owner: … and for the tick «kartaga qaytarildi»');
  await rmodal.getByRole('checkbox').check();
  await h.inspect(own, 'premium-owner-refund-desktop');
  await markBtn.click();
  h.check(await seen(own, 'Qaytarildi deb belgilandi'), 'owner: the card transfer is marked as given back');
  h.check(await h.visible(orderRow(own, orderP2.number).getByText('Pul qaytarilgan')), 'owner: the order shows «Pul qaytarilgan»');
  h.check(await outboxFor(TG.parent, /qaytarildi/i), 'the Premium bot’s message to the payer is queued (refunded, with the reason)');
  h.check((await must(par, 'GET', '/api/me/subscription')).premium.active === false, 'parent: the Premium the transfer bought has ended');
  await par.goto(`${h.BASE}/app/premium`);
  await h.settle(par);
  h.check(flat(await par.locator('section[aria-labelledby="orders-title"]').innerText()).includes('Pul qaytarilgan'), 'parent: «Pul qaytarilgan» in the order history');
  for (const [who2, name] of [
    [par, 'parent'],
    [admin, 'director'],
  ]) {
    const r = await call(who2, 'POST', `/api/platform/payment-requests/${orderP2.id}/refund`, { note: 'TEST' }, true);
    h.check(r.status === 403, `${name}: the refund API is refused`, String(r.status));
  }

  // ---------------- removed routes stay removed ----------------
  const pid = (await must(own, 'GET', '/api/platform/payments?limit=1')).items[0].id;
  for (const [method, url, who2] of [
    ['POST', `/api/platform/payments/${pid}/paid`, own],
    ['POST', '/api/payments/callback/payme', admin],
    ['POST', '/api/payments/callback/click/prepare', admin],
    ['POST', '/api/me/subscription/orders', st],
    ['POST', '/api/me/payment-requests', st],
  ]) {
    const r = await call(who2, method, url, {}, true);
    h.check(r.status === 404, `${method} ${url} → 404 (no such route)`, String(r.status));
  }
} catch (err) {
  h.problems.push(`FATAL: ${err instanceof Error ? err.stack : String(err)}`);
} finally {
  await sql.end().catch(() => undefined);
}
await h.finish('Premium E2E');
process.exit(process.exitCode ?? 0);
