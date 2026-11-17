/**
 * Browser end-to-end test of the last part of 4-bosqich, on the PRODUCTION build:
 *  - a PDF list read by AI when Claude fails (ChatGPT reads it — local stand-in speaking the real
 *    API formats, TEST-ONLY keys); it cannot be saved until the director confirms comparing it
 *    with the original;
 *  - the student list as PDF from the Users page (class, columns; Uzbek letters; no passwords);
 *  - deleting an unused account from the website, and the refusal for a used one;
 *  - an expired temporary password at sign-in.
 * Desktop and phone. Throwaway database (name must contain "e2e"); invented people only.
 *
 *   npm run build
 *   PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs npx tsx e2e/phase4-e2e.mts
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { extractText, getDocumentProxy } from 'unpdf';
import { startFakeAi } from '../packages/core/src/testing/fake-ai.ts';
import { TEST_PDF } from '../packages/core/src/testing/fixtures.ts';
import { createHarness } from './lib/harness.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.E2E_PHASE4_DB ?? 'postgres://postgres@localhost:5433/maktab28_phase4_e2e';
const fake = await startFakeAi();
fake.mode = { anthropic: 'auth', openai: 'ok', gemini: 'ok', groq: 'ok' };
fake.reply.openai = JSON.stringify({
  rows: [
    { fullName: 'Ergasheva Shahnoza', className: '9-A', group: '1', login: '', phone: '', parentName: '', parentPhone: '' },
    { fullName: 'Oʻrinboyev Gʻayrat', className: '9-A', group: '2', login: '', phone: '', parentName: '', parentPhone: '' },
  ],
  notes: '',
});
const h = await createHarness({
  root: ROOT,
  db: DB,
  out: process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/phase4'),
  adminPassword: 'Phase4E2eDirektor2026', // throwaway database only
  newPassword: 'Yakuniy4Parol2026',
  extraEnv: {
    AI_ENABLED: 'auto',
    AI_STARTUP_CHECK: 'off',
    ANTHROPIC_API_KEY: 'sk-ant-test-only',
    ANTHROPIC_BASE_URL: `${fake.url}/anthropic`,
    OPENAI_API_KEY: 'sk-test-only',
    OPENAI_BASE_URL: `${fake.url}/openai/v1`,
  },
});
const { BASE, check, file, newPage, getJson, login, settle, inspect, visible, btn } = h;

async function pdfText(path: string) {
  const doc = await getDocumentProxy(new Uint8Array(readFileSync(path)));
  const { text } = await extractText(doc, { mergePages: true });
  return String(text).replace(/\s+/g, ' ');
}

try {
  await h.start();
  const admin = await newPage('desktop', 'light');
  await login(admin, 'direktor', 'Phase4E2eDirektor2026');

  console.log('\nPDF read by AI: Claude fails, ChatGPT reads it; saving needs the comparison confirmed');
  await admin.goto(`${BASE}/app/import`);
  await settle(admin);
  await admin.locator('button.kind', { hasText: 'O‘quvchilar' }).click();
  await admin.locator('input[type=file]').first().setInputFiles(file('royxat.pdf', TEST_PDF));
  await btn(admin, 'Tekshirish').click();
  await admin.locator('.totals').first().waitFor({ timeout: 60_000 });
  const notice = (await admin.locator('.alert', { hasText: 'AI orqali o‘qildi' }).innerText()).replace(/\s+/g, ' ');
  check(notice.includes('(ChatGPT)') && notice.includes('Avval urinilgan: Claude'), 'the preview says ChatGPT read it after Claude failed', notice);
  const save = btn(admin, 'Tasdiqlash va saqlash');
  check(await save.isDisabled(), 'AI-read rows cannot be saved before the comparison is confirmed');
  check((await admin.locator('.totals').first().innerText()).replace(/\s+/g, ' ').includes('Yangi 2'), 'two students read from the PDF');
  // The history under the preview moves on with the job (it said «AI o‘qimoqda» until refreshed by hand).
  check(await visible(admin.locator('tr', { hasText: 'royxat.pdf' }).getByText('Tasdiqlash kutilmoqda')), 'the import history shows the job as waiting for confirmation, not still reading');
  await inspect(admin, 'phase4-ai-preview-desktop-light');
  await admin.getByText('Har bir qatorni asl hujjat bilan solishtirdim', { exact: false }).click();
  check(!(await save.isDisabled()), 'confirming the comparison enables saving');
  await save.click();
  await admin
    .getByText(/^Saqlandi/)
    .first()
    .waitFor({ timeout: 30_000 });
  const students = (await getJson(admin, '/api/admin/users?role=student&limit=50')).items.map((u: { fullName: string }) => u.fullName).sort();
  // The AI answered with «ʻ» (U+02BB); names are stored with the school’s one apostrophe «‘» (U+2018).
  check(students.join(',') === 'Ergasheva Shahnoza,O‘rinboyev G‘ayrat', 'the AI-read students were saved after confirmation', students.join(','));

  console.log('\nStudent list as PDF from the Users page');
  await admin.goto(`${BASE}/app/users`);
  await settle(admin);
  await admin.getByRole('button', { name: 'O‘quvchilar ro‘yxati (PDF)' }).click();
  const modal = admin.locator('.modal');
  await modal.locator('#ex-class option', { hasText: '9-A' }).waitFor({ state: 'attached' });
  await modal.locator('#ex-class').selectOption({ label: '9-A' });
  await modal.getByLabel('Otasining ismi').check();
  await modal.getByLabel('Holat (faol / o‘chirilgan)').check();
  await inspect(admin, 'phase4-export-dialog-desktop-light');
  const [download] = await Promise.all([admin.waitForEvent('download'), modal.getByRole('button', { name: 'PDF yuklab olish' }).click()]);
  const saved = join(h.out, download.suggestedFilename());
  await download.saveAs(saved);
  check(/^oquvchilar-9-a-\d{4}-\d{2}-\d{2}\.pdf$/.test(download.suggestedFilename()), 'the file is named after the class and the day', download.suggestedFilename());
  const text = await pdfText(saved);
  check(
    ['9-A sinf', 'Familiya', 'Otasining ismi', 'Ergasheva', 'O‘rinboyev', 'G‘ayrat', 'orinboyev.gayrat', 'faol', '1 / 1'].every((w) => text.includes(w)),
    'the PDF has the class, the chosen columns, Uzbek letters and page numbers',
    text.slice(0, 300),
  );
  check(!/parol|scrypt/i.test(text), 'the PDF has no passwords');
  check(await visible(admin.getByText('yuklab olindi', { exact: false })), 'the download is confirmed');
  await modal.getByRole('button', { name: 'Yopish' }).last().click();

  console.log('\nCreating an account by hand: the login comes from the name');
  await btn(admin, 'Yangi foydalanuvchi').click();
  await admin.fill('#cu-name', 'Xato Kiritilgan Hisob');
  await admin.locator('#cu-login[placeholder="xato.kiritilgan"]').waitFor({ timeout: 10_000 });
  check(await visible(admin.getByText('Bo‘sh qolsa: xato.kiritilgan')), 'the form shows the automatic login before saving');
  await inspect(admin, 'phase4-create-user-desktop-light');
  await btn(admin, 'Yaratish').click();
  const secretBox = admin.locator('.modal', { hasText: 'Hisob yaratildi' });
  await secretBox.waitFor();
  const secretText = (await secretBox.innerText()).replace(/\s+/g, ' ');
  check(/Login: xato\.kiritilgan · Vaqtinchalik parol [a-z]{6}[2-9]{4}/.test(secretText), 'the account got that login; the temporary password is shown once', secretText.slice(0, 120));
  await btn(admin, 'Tayyor').click();
  await secretBox.waitFor({ state: 'detached' });

  console.log('\nDeleting accounts from the website');
  await admin.getByLabel('Qidiruv').fill('Xato Kiritilgan');
  await admin.locator('tr', { hasText: 'Xato Kiritilgan Hisob' }).getByRole('button', { name: 'Tahrirlash' }).click();
  await btn(admin, 'Hisobni o‘chirish').click();
  check(await visible(admin.getByText('Faqat hech qayerda ishlatilmagan hisob o‘chiriladi', { exact: false })), 'deleting asks for confirmation and explains the rule');
  await inspect(admin, 'phase4-delete-confirm-desktop-light');
  await btn(admin, 'Ha, o‘chirish').click();
  check(await visible(admin.getByText('Xato Kiritilgan Hisob hisobi o‘chirildi')), 'an unused account is deleted');
  const left = (await getJson(admin, `/api/admin/users?q=${encodeURIComponent('Xato Kiritilgan')}`)).items.length;
  check(left === 0, 'the deleted account is gone', String(left));
  // A used account: it has signed in once, then the director tries to delete it.
  const usedStudent = (await getJson(admin, '/api/admin/users?role=student&limit=50')).items.find((u: { fullName: string }) => u.fullName === 'Ergasheva Shahnoza');
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  await db.query('update users set last_login_at = now() where id = $1', [usedStudent.id]);
  await admin.getByLabel('Qidiruv').fill('Ergasheva');
  await settle(admin);
  await admin.locator('tr', { hasText: 'Ergasheva Shahnoza' }).getByRole('button', { name: 'Tahrirlash' }).click();
  await btn(admin, 'Hisobni o‘chirish').click();
  await h.expecting(admin, [409], () => btn(admin, 'Ha, o‘chirish').click());
  check(await visible(admin.locator('.modal [role=alert]', { hasText: 'tizimga kirgan' })), 'a used account is refused with the reason (deactivate instead)');
  check(
    (await getJson(admin, '/api/admin/users?role=student&limit=50')).items.some((u: { id: string }) => u.id === usedStudent.id),
    'the used account stays',
  );

  console.log('\nExpired temporary password');
  const temp = await admin.evaluate(async () => {
    const r = await fetch('/api/admin/users', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-m28-csrf': '1', 'x-e2e-probe': '1' },
      body: JSON.stringify({ role: 'teacher', fullName: 'Muddati Otgan Oqituvchi' }),
    });
    return r.json();
  });
  await db.query("update users set temp_password_expires_at = now() - interval '1 minute' where id = $1", [temp.user.id]);
  await db.end();
  const late = await newPage('phone320', 'dark');
  await late.goto(`${BASE}/login`);
  await late.fill('#login', temp.user.login);
  await late.fill('#password', temp.temporaryPassword);
  await h.expecting(late, [403], () => late.click('form button[type=submit]'));
  check(await visible(late.getByText('Vaqtinchalik parolning muddati tugagan', { exact: false })), 'sign-in with an expired temporary password says what to do');
  await inspect(late, 'phase4-expired-login-phone320-dark');

  console.log('\nPhone layout');
  const phone = await newPage('phone320', 'light');
  await login(phone, 'direktor', 'Phase4E2eDirektor2026');
  await phone.goto(`${BASE}/app/users`);
  await settle(phone);
  await phone.getByRole('button', { name: 'O‘quvchilar ro‘yxati (PDF)' }).click();
  await phone.locator('.modal #ex-class').waitFor();
  await inspect(phone, 'phase4-export-dialog-phone320-light');
  await phone.screenshot({ path: join(h.out, 'phase4-export-dialog-phone320-open.png') });
  const go = phone.locator('.modal').getByRole('button', { name: 'PDF yuklab olish' });
  await go.scrollIntoViewIfNeeded();
  const box = await go.boundingBox();
  const vp = phone.viewportSize();
  check(Boolean(box && vp && box.y >= 0 && box.y + box.height <= vp.height), 'phone: the download button scrolls into view inside the sheet', JSON.stringify({ box, vp }));
  await phone.screenshot({ path: join(h.out, 'phase4-export-dialog-phone320-bottom.png') });
  const [phoneDownload] = await Promise.all([phone.waitForEvent('download'), go.click()]);
  check(/^oquvchilar-.+-\d{4}-\d{2}-\d{2}\.pdf$/.test(phoneDownload.suggestedFilename()), 'phone: the whole-school list downloads', phoneDownload.suggestedFilename());
} catch (err) {
  h.problems.push(`scenario stopped: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
  console.error(err);
} finally {
  await h.finish('Phase 4 E2E');
  await fake.close();
}
