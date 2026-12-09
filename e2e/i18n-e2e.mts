/**
 * World languages end-to-end in real browsers, against the production build (server/dist + web/dist) and a
 * THROWAWAY database the harness drops and recreates (its name must contain "e2e"):
 *   the administrator finds English in the language catalog, is warned it is not fully translated and turns it
 *   on (Arabic too); in the profile they switch to English — the interface comes in English, the page says how
 *   much is translated, untranslated texts stay in Uzbek; Arabic turns the page right-to-left (the sidebar moves
 *   to the right on a computer and slides in from the right on a phone, nothing overflows); the public sign-in
 *   page in English; back to O‘zbekcha (lotin); the platform owner's «Tarjimalar» saves and checks a
 *   translation (its AI fill, without a provider, is checked by the server test).
 *
 *   E2E_I18N_DB=postgres://postgres@localhost:5432/maktab28_i18n_e2e npx tsx e2e/i18n-e2e.mts
 *
 * Every name and password is invented TEST-ONLY data in the throwaway database.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarness } from './lib/harness.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.E2E_I18N_DB ?? 'postgres://postgres@localhost:5432/maktab28_i18n_e2e';
const ADMIN_PASSWORD = 'I18nE2eDirektor2026'; // throwaway database only
const OWNER_PASSWORD = 'I18nE2eEgasi2026'; // throwaway database only

const h = await createHarness({
  root: ROOT,
  db: DB,
  out: process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/i18n'),
  adminPassword: ADMIN_PASSWORD,
  newPassword: 'I18nYangiParol2026',
  extraEnv: { SUPER_ADMIN_LOGIN: 'platforma', SUPER_ADMIN_PASSWORD: OWNER_PASSWORD, SUPER_ADMIN_NAME: 'Platforma egasi' },
});
const { BASE, check, newPage, login, settle, inspect, visible } = h;
type Page = Awaited<ReturnType<typeof newPage>>;

const put = (page: Page, url: string, body: unknown) =>
  page.evaluate(
    async ({ u, b }) => {
      const r = await fetch(u, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-m28-csrf': '1', 'x-e2e-probe': '1' }, body: JSON.stringify(b) });
      return { status: r.status, json: await r.json().catch(() => null) };
    },
    { u: url, b: body },
  );
const html = (page: Page) => page.evaluate(() => ({ lang: document.documentElement.lang, dir: document.documentElement.dir }));
/** Picks a language in «Profil» → «Til»; the page reloads in it. */
async function pickLanguage(page: Page, name: string) {
  await page.goto(`${BASE}/app/profile`);
  await settle(page);
  const radio = page.getByTestId('my-language').locator('label', { hasText: name }).locator('input');
  await Promise.all([page.waitForEvent('load', { timeout: 20_000 }), radio.click()]);
  await settle(page);
}

try {
  await h.start();
  const admin = await newPage('desktop', 'light');
  await login(admin, 'direktor', ADMIN_PASSWORD);

  console.log('\nThe administrator turns languages on');
  await admin.goto(`${BASE}/app/school`);
  await settle(admin);
  check(await visible(admin.getByTestId('school-languages').getByText('O‘zbekcha (lotin)')), 'school: O‘zbekcha (lotin) is on by default');
  await admin.getByTestId('language-search').fill('English');
  const row = admin.getByTestId('language-results').locator('.lang-row', { hasText: '· en' }).first();
  check(await visible(row.getByText(/to‘liq emas · [\d,]+ %/)), 'catalog: English says it is not fully translated (and how much)');
  await row.getByRole('button', { name: 'Yoqish' }).click();
  check(await visible(admin.getByRole('dialog').getByText(/matnlarning [\d,]+ % i tarjima qilingan/)), 'turning on an incomplete language asks first, with the per cent');
  await admin.getByTestId('language-confirm').click();
  check(await visible(admin.getByTestId('school-languages').getByText('English')), 'English is turned on');
  await admin.getByTestId('language-search').fill('kaa');
  check(await visible(admin.getByTestId('language-results').getByText('Qaraqalpaqsha')), 'catalog: Karakalpak (kaa) is there with its own name');
  check((await put(admin, '/api/admin/settings/languages', { languages: ['uz-Latn', 'en', 'ar'] })).status === 200, 'Arabic is turned on too');

  console.log('\nEnglish');
  await pickLanguage(admin, 'English');
  check((await html(admin)).lang === 'en', '<html lang="en">');
  check(await visible(admin.locator('.sidebar').getByText('Users', { exact: true })), 'the menu is in English («Users»)');
  check(await visible(admin.getByTestId('language-notice').getByText(/This language is not fully translated \([\d,]+ %\)/)), 'the page says English is not fully translated');
  const missing = (await admin.evaluate(() => (window as unknown as { m28Missing: () => string[] }).m28Missing())) as string[];
  check(missing.length > 0, 'untranslated texts stay in Uzbek (and are listed for translators)', String(missing.length));
  await inspect(admin, 'i18n-en-desktop');

  console.log('\nArabic: right to left');
  await pickLanguage(admin, 'العربية');
  const ar = await html(admin);
  check(ar.lang === 'ar' && ar.dir === 'rtl', '<html lang="ar" dir="rtl">', JSON.stringify(ar));
  check(await visible(admin.locator('.sidebar').getByText('المستخدمون', { exact: true })), 'the menu is in Arabic');
  const box = await admin.locator('.sidebar').boundingBox();
  const vw = admin.viewportSize()?.width ?? 1440;
  check(Boolean(box && box.x > vw / 2), 'computer: the sidebar is on the right', JSON.stringify(box));
  await inspect(admin, 'i18n-ar-desktop');
  const phone = await newPage('mobile', 'dark');
  await login(phone, 'direktor', ADMIN_PASSWORD);
  await phone.goto(`${BASE}/app`);
  await settle(phone);
  check((await html(phone)).dir === 'rtl', 'phone: the account’s language follows to another device (RTL)');
  await phone.getByRole('button', { name: 'فتح القائمة' }).click();
  await phone.waitForTimeout(400);
  const pbox = await phone.locator('.sidebar').boundingBox();
  const pvw = phone.viewportSize()?.width ?? 390;
  check(Boolean(pbox && Math.abs(pbox.x + pbox.width - pvw) < 2), 'phone: the menu slides in from the right', JSON.stringify(pbox));
  await inspect(phone, 'i18n-ar-mobile-menu');

  console.log('\nThe public sign-in page in English');
  const visitor = await newPage('mobile', 'light');
  await visitor.addInitScript(() => localStorage.setItem('m28-lang', 'en'));
  await visitor.goto(`${BASE}/login`);
  await settle(visitor);
  check(await visible(visitor.getByText('Sign in to your account')), 'sign-in page: in English');
  await inspect(visitor, 'i18n-login-en');

  console.log('\nBack to O‘zbekcha (lotin)');
  await pickLanguage(admin, 'O‘zbekcha (lotin)');
  const uz = await html(admin);
  check(uz.lang === 'uz-Latn' && uz.dir === 'ltr', 'back to <html lang="uz-Latn" dir="ltr">', JSON.stringify(uz));
  check(await visible(admin.locator('.sidebar').getByText('Foydalanuvchilar', { exact: true })), 'the menu is in Uzbek again');
  check((await admin.getByTestId('language-notice').count()) === 0, 'no notice in the source language');

  console.log('\nThe platform owner’s «Tarjimalar»');
  const owner = await newPage('desktop', 'light');
  await login(owner, 'platforma', OWNER_PASSWORD);
  await owner.goto(`${BASE}/app/translations`);
  await settle(owner);
  await owner
    .getByTestId('translation-languages')
    .getByRole('button', { name: /English/ })
    .click();
  await settle(owner);
  const first = owner.locator('.tr-row').first();
  check(await visible(first), 'untranslated texts are listed');
  const before = await owner.getByTestId('translation-stats').innerText();
  await first.locator('textarea').fill('Checked by a person');
  await first.getByRole('button', { name: 'Tekshirildi' }).click();
  check(await visible(owner.getByText('Tekshirildi va saqlandi')), 'a translation is saved as checked');
  await owner.waitForTimeout(500);
  const after = await owner.getByTestId('translation-stats').innerText();
  check(before !== after, 'the counts change after saving', `${before} → ${after}`);
  // Without an AI provider the server answers 503 «AI hali sozlanmagan» (server/src/test/i18n.test.ts); the
  // harness counts every 5xx as a fault, so here only the button is checked.
  check(await visible(owner.getByTestId('translation-ai')), 'the AI fill button is there');
  await inspect(owner, 'i18n-owner-translations');
} catch (err) {
  h.problems.push(`scenario stopped: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
  console.error(err);
} finally {
  await h.finish('Languages E2E');
}
