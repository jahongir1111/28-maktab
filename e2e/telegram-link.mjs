/**
 * «Telegram akkauntini bog‘lash» in the browser (desktop + phone), against the production build: the
 * page side for real, the account bot's side through the same core calls the bot makes (the bot itself
 * is tested in bot/src/test/account-verify.test.ts). TEST-ONLY accounts, Telegram ids and passwords.
 *
 *   npm run build && E2E_TELEGRAM_DB=postgres://…/maktab28_telegram_e2e PLAYWRIGHT_MODULE=… npm run e2e:telegram
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHarness } from './lib/harness.mjs';
import { waitForQuiet } from './lib/settle.mjs';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.E2E_TELEGRAM_DB ?? 'postgres://postgres@localhost:5433/maktab28_telegram_e2e';
if (!/e2e/.test(new URL(DB).pathname)) throw new Error('E2E_TELEGRAM_DB: the database name must contain "e2e" (it is wiped)');
process.env.DATABASE_URL = DB;
const PW = 'TEST-ONLY-Dbg-Passw0rd!';
const NEWPW = 'TEST-ONLY-New-Passw0rd1';
const OUT = process.env.E2E_OUT ?? resolve(ROOT, 'e2e/shots/telegram');
const h = await createHarness({ root: ROOT, db: DB, out: OUT, adminPassword: PW, newPassword: NEWPW });
await h.start();
const core = await import(pathToFileURL(resolve(ROOT, 'packages/core/dist/services/telegram-identity.js')).href);
await core.saveBotProfile('account', 'test_only_cod_bot');
const admin = await h.newPage('desktop', 'light');
await h.login(admin, 'direktor', PW);
const call = (p, method, url, body) =>
  p.evaluate(
    async ({ method, url, body }) => {
      const r = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-m28-csrf': '1' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
      return { status: r.status, data: await r.json().catch(() => null) };
    },
    { method, url, body },
  );
const created = await call(admin, 'POST', '/api/admin/users', { role: 'parent', login: 'qa.parent', fullName: 'Sinov Ota Ona' });
h.check(created.status === 200 || created.status === 201, 'admin creates a parent', JSON.stringify(created).slice(0, 200));
const tmp = created.data.temporaryPassword;
for (const kind of ['desktop', 'mobile']) {
  const page = await h.newPage(kind, kind === 'desktop' ? 'dark' : 'light');
  await h.login(page, 'qa.parent', kind === 'desktop' ? tmp : NEWPW);
  if (kind === 'desktop') {
    await page.fill('#cur', tmp);
    await page.fill('#new', NEWPW);
    await page.fill('#rep', NEWPW);
    await page.click('form button[type=submit]');
    await page.waitForURL(/\/app$/);
    // The app finishes loading before the next page is opened (see harness.mjs login()).
    await h.settle(page);
  }
  await page.goto(`${h.BASE}/app/profile`);
  await waitForQuiet(page);
  const card = page.locator('section[aria-labelledby="tg-identity-title"]');
  h.check(await card.isVisible(), `${kind}: profile shows the Telegram account card`);
  if (kind === 'mobile') {
    // Linked on desktop already: the phone shows the linked state.
    h.check(await card.getByText('Telegram akkaunti muvaffaqiyatli ulandi.').isVisible(), 'phone: linked state is shown');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    h.check(overflow <= 1, 'phone: no horizontal overflow', `overflow ${overflow}px`);
    await page.screenshot({ path: `${OUT}/phone-linked.png`, fullPage: true });
    continue;
  }
  const popup = page
    .context()
    .waitForEvent('page', { timeout: 3000 })
    .catch(() => null);
  await card.getByRole('button', { name: 'Telegram akkauntini bog‘lash' }).click();
  const botLink = card.getByRole('link', { name: /test_only_cod_bot ni ochish/ });
  await botLink.waitFor({ timeout: 10000 });
  const href = await botLink.getAttribute('href');
  h.check(/^https:\/\/t\.me\/test_only_cod_bot\?start=v_[A-Za-z0-9_-]{32}$/.test(href ?? ''), 'deep link to the account bot with a one-time token', href ?? '');
  await popup;
  await page.screenshot({ path: `${OUT}/desktop-started.png`, fullPage: true });
  // The bot side: claim with the token, identify by login → code.
  const token = href.split('start=v_')[1];
  const claim = await core.claimTelegramVerification(token, { id: 7_201_001, chatId: 7_201_001, username: 'test_only_parent' });
  h.check(claim.ok, 'bot claims the attempt', JSON.stringify(claim));
  await page.waitForFunction(() => document.body.innerText.includes('Botga 28-Global maktab loginingizni'), null, { timeout: 8000 });
  h.check(true, 'page follows the bot: asks for the login step');
  const r = await core.identifyForVerification(7_201_001, { kind: 'login', value: 'qa.parent' });
  h.check(r.ok, 'bot identifies the account and makes a code');
  await page.waitForFunction(() => document.body.innerText.includes('Bot bergan 6 xonali kodni'), null, { timeout: 8000 });
  const wrong = r.code === '000000' ? '111111' : '000000';
  await page.fill('#tg-code', wrong);
  await h.expecting(page, [400], async () => {
    await card.getByRole('button', { name: 'Tasdiqlash' }).click();
    await card.getByText(/Kod noto‘g‘ri. Yana 4 ta urinish qoldi/).waitFor({ timeout: 8000 });
  });
  h.check(true, 'a wrong code is refused with the attempts left');
  await page.fill('#tg-code', r.code);
  await card.getByRole('button', { name: 'Tasdiqlash' }).click();
  await card.getByText('Telegram akkaunti muvaffaqiyatli ulandi.').waitFor({ timeout: 8000 });
  h.check(await card.getByText('@test_only_parent').isVisible(), 'linked: Telegram username and id shown');
  // The verification card now says the account is verified through Telegram.
  h.check(await page.getByText(/Telegram orqali tasdiqlangan/).isVisible(), 'account counts as verified (Telegram)');
  // Unlink asks for the password.
  await card.getByRole('button', { name: 'Uzish' }).click();
  await page.fill('#tg-password', 'TEST-ONLY-wrong');
  await h.expecting(page, [403], async () => {
    await card.getByRole('button', { name: 'Uzishni tasdiqlash' }).click();
    await card.getByText('Parol noto‘g‘ri').waitFor({ timeout: 8000 });
  });
  h.check(true, 'unlink with a wrong password is refused');
  await card.getByRole('button', { name: 'Bekor qilish' }).click();
  await page.screenshot({ path: `${OUT}/desktop-linked.png`, fullPage: true });
}
await h.finish('Telegram linking E2E');
