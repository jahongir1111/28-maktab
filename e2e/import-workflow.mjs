/**
 * Browser end-to-end test of the import workflow after upload, on the PRODUCTION build: correcting
 * a wrong cell and excluding a row in the preview (checked again, nothing saved yet), then rolling
 * a committed import back — the exact preview first, the import marked «Orqaga qaytarilgan»
 * after; a student who already signed in is kept with the reason. Desktop and phone, light and dark.
 *
 * It starts server/dist itself on a THROWAWAY database that it drops and recreates (the name must
 * contain "e2e"). All people in it are invented test data.
 *
 *   npm run build
 *   PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node e2e/import-workflow.mjs
 *   env: E2E_IMPORT_DB=postgres://postgres@localhost:5433/maktab28_import_e2e  E2E_OUT=e2e/shots/import
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarness } from './lib/harness.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const h = await createHarness({
  root: ROOT,
  db: process.env.E2E_IMPORT_DB ?? 'postgres://postgres@localhost:5433/maktab28_import_e2e',
  out: process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/import'),
  adminPassword: 'RollbackE2eDirektor2026', // throwaway database only
  newPassword: 'QaytarishParol2026',
});
const { BASE, check, file, csv, newPage, getJson, login, firstLogin, settle, inspect, visible, btn, importFile, importCredentials } = h;

const STUDENTS = [
  ['F.I.Sh.', 'Sinf', 'Guruh', 'Ota-ona F.I.Sh.', 'Ota-ona telefoni'],
  ['Abdullayev Anvar', '9-V', '1', 'Abdullayeva Malika', '90 111 22 33'],
  ['Botirova Barno', '9-V', '2', '', ''],
];

/** The import just saved is open on the page: open its rollback dialog. */
async function openRollback(page) {
  await page.getByRole('button', { name: 'Orqaga qaytarish', exact: true }).click();
  const modal = page.locator('.modal');
  await modal.locator('strong', { hasText: 'Olib tashlanadi:' }).waitFor();
  return modal;
}

try {
  await h.start();
  const admin = await newPage('desktop', 'light');
  await login(admin, 'direktor', 'RollbackE2eDirektor2026');

  console.log('\nCorrecting the preview: a wrong class fixed, a test row excluded — then saved');
  await admin.goto(`${BASE}/app/import`);
  await settle(admin);
  await admin.locator('button.kind', { hasText: 'O‘quvchilar' }).click();
  await admin
    .locator('input[type=file]')
    .first()
    .setInputFiles(
      file(
        'tuzatish.csv',
        csv([
          ['F.I.Sh.', 'Sinf'],
          ['Rahimov Rustam', '8-A'],
          ['Saidova Sevara', '15-Z'],
          ['Sinov Qatori', '8-A'],
        ]),
      ),
    );
  await btn(admin, 'Tekshirish').click();
  await admin.locator('.totals').first().waitFor();
  const totals = async () => (await admin.locator('.totals').first().innerText()).replace(/\s+/g, ' ');
  check((await totals()).includes('Xato 1'), 'the wrong class is reported', await totals());
  await admin.getByRole('button', { name: '3-qatorni tuzatish' }).first().click();
  const editor = admin.locator('.modal');
  await editor.locator('.row-form').waitFor();
  check((await editor.getByLabel('Sinf').inputValue()) === '15-Z', 'the editor shows the cell as read from the file');
  await inspect(admin, 'import-row-editor-desktop-light');
  await editor.getByLabel('Sinf').fill('8-B');
  await editor.getByRole('button', { name: 'Saqlash va qayta tekshirish' }).click();
  check(await visible(admin.getByText('Qator tuzatildi — fayl qayta tekshirildi')), 'the corrected row is checked again');
  await admin.waitForFunction(() => /Xato\s*0/.test(document.querySelector('.totals')?.textContent ?? ''), null, { timeout: 10_000 }).catch(() => undefined);
  check((await totals()).includes('Xato 0') && (await totals()).includes('Yangi 3'), 'after the fix: 3 new, no errors', await totals());
  // Exclude the test row from the per-row list.
  await admin.getByText('Qatorlar bo‘yicha natija', { exact: false }).click();
  await admin.getByRole('button', { name: '4-qatorni tuzatish' }).click();
  await admin.locator('.modal').getByRole('button', { name: 'Importdan chiqarib qo‘yish' }).click();
  check(await visible(admin.getByText('Qator importdan chiqarib qo‘yildi')), 'a row can be excluded');
  await admin.waitForFunction(() => /Yangi\s*2/.test(document.querySelector('.totals')?.textContent ?? ''), null, { timeout: 10_000 }).catch(() => undefined);
  check(await visible(admin.getByText('Ma’muriyat bu qatorni importdan chiqarib qo‘ydi')), 'the excluded row stays listed as skipped');
  await btn(admin, 'Tasdiqlash va saqlash').click();
  await admin
    .getByText(/^Saqlandi/)
    .first()
    .waitFor({ timeout: 30_000 });
  const saved = (await getJson(admin, '/api/admin/users?role=student&limit=50')).items.map((u) => `${u.fullName}:${u.className}`).sort();
  check(saved.join(',') === 'Rahimov Rustam:8-A,Saidova Sevara:8-B', 'saved as corrected; the excluded row was not imported', saved.join(','));
  const fixedJob = (await getJson(admin, '/api/admin/imports?limit=1')).items[0].id;
  await admin.getByRole('button', { name: 'Orqaga qaytarish', exact: true }).click();
  await admin.locator('.modal strong', { hasText: 'Olib tashlanadi:' }).waitFor();
  await admin.locator('.modal').getByRole('button', { name: 'Ha, orqaga qaytarish' }).click();
  await visible(admin.getByText('Import orqaga qaytarildi'));
  check((await getJson(admin, `/api/admin/imports/${fixedJob}`)).job.status === 'rolled_back', 'the corrected import can be rolled back too');

  console.log('\nA wrong file: imported, then rolled back completely');
  const first = await importFile(admin, 'O‘quvchilar', file('oquvchilar-xato.csv', csv(STUDENTS)), ['Yangi 2', 'Xato 0']);
  check(await visible(admin.getByRole('button', { name: 'Orqaga qaytarish', exact: true })), 'a saved import offers «Orqaga qaytarish»');
  await admin.getByRole('button', { name: 'Orqaga qaytarish', exact: true }).click();
  let modal = admin.locator('.modal');
  check(await visible(modal.getByText('Olib tashlanadi:', { exact: false })), 'the dialog shows the exact preview');
  const text = (await modal.innerText()).replace(/\s+/g, ' ');
  check(text.includes('o‘quvchi: 2') && text.includes('ota-ona: 1') && text.includes('sinf: 1'), 'preview counts: 2 students, 1 parent, 1 class', text.slice(0, 300));
  await inspect(admin, 'rollback-preview-desktop-light');
  // Nothing changed by looking.
  check((await getJson(admin, '/api/admin/users?role=student&limit=50')).items.length === 2, 'the preview changed nothing');
  await modal.getByRole('button', { name: 'Ha, orqaga qaytarish' }).click();
  check(await visible(admin.getByText('Import orqaga qaytarildi')), 'rollback confirmed with a toast');
  check(await visible(admin.locator('.badge', { hasText: 'Orqaga qaytarilgan' })), 'the import is marked «Orqaga qaytarilgan»');
  check((await getJson(admin, '/api/admin/users?role=student&limit=50')).items.length === 0, 'the students are gone');
  check((await getJson(admin, '/api/admin/classes')).items.length === 0, 'the class the file created is gone');
  check((await getJson(admin, `/api/admin/imports/${first}`)).job.canRollback === false, 'it cannot be rolled back twice');
  await inspect(admin, 'rollback-done-desktop-light');

  console.log('\nA used import: the student with a grade is kept, with the reason');
  const second = await importFile(admin, 'O‘quvchilar', file('oquvchilar.csv', csv(STUDENTS)), ['Yangi 2', 'Xato 0']);
  const creds = await importCredentials(admin, [second]);
  const anvar = creds.get('Abdullayev Anvar');
  // Anvar signs in (that alone means the account is in use).
  const student = await newPage('mobile', 'dark');
  await firstLogin(student, anvar.login, anvar.password);
  modal = await openRollback(admin);
  const kept = (await modal.innerText()).replace(/\s+/g, ' ');
  check(kept.includes('O‘z holicha qoladi') && kept.includes('Abdullayev Anvar — tizimga kirgan'), 'the preview lists the kept student and why', kept.slice(0, 400));
  await modal.getByRole('button', { name: 'Ha, orqaga qaytarish' }).click();
  await visible(admin.getByText('Import orqaga qaytarildi'));
  const students = (await getJson(admin, '/api/admin/users?role=student&limit=50')).items.map((u) => u.fullName);
  check(students.join(',') === 'Abdullayev Anvar', 'only the unused student was removed', students.join(','));
  check(await visible(admin.locator('.alert', { hasText: 'Orqaga qaytarilgan' }).getByText('tizimga kirgan', { exact: false })), 'the result keeps the list of what stayed');
  // The kept student still works.
  await student.reload();
  check(await visible(student.getByText('Abdullayev Anvar', { exact: false })), 'the kept student’s account still works');

  console.log('\nPhone and dark theme');
  const phone = await newPage('phone320', 'dark');
  await login(phone, 'direktor', 'RollbackE2eDirektor2026');
  const third = await importFile(phone, 'O‘quvchilar', file('uchinchi.csv', csv([STUDENTS[0], ['Gulomova Gulnora', '9-G', '', '', '']])), ['Yangi 1']);
  await phone.getByRole('button', { name: 'Orqaga qaytarish', exact: true }).click();
  await phone.locator('.modal strong', { hasText: 'Olib tashlanadi:' }).waitFor();
  await inspect(phone, 'rollback-preview-phone320-dark');
  const confirmBtn = phone.locator('.modal').getByRole('button', { name: 'Ha, orqaga qaytarish' });
  await confirmBtn.scrollIntoViewIfNeeded();
  check(await confirmBtn.isVisible(), 'phone: the confirm button is reachable');
  await phone.locator('.modal').getByRole('button', { name: 'Bekor qilish' }).click();
  check((await getJson(phone, `/api/admin/imports/${third}`)).job.status === 'committed', 'closing the dialog changes nothing');

  console.log('\nAccess');
  const teacherRes = await student.evaluate(async (id) => (await fetch(`/api/admin/imports/${id}/rollback`, { headers: { 'x-e2e-probe': '1' } })).status, third);
  check(teacherRes === 403, 'a student cannot see a rollback preview', String(teacherRes));
  const post = await student.evaluate(async (id) => (await fetch(`/api/admin/imports/${id}/rollback`, { method: 'POST', headers: { 'x-e2e-probe': '1', 'x-m28-csrf': '1' } })).status, third);
  check(post === 403, 'a student cannot roll an import back', String(post));
} catch (err) {
  h.problems.push(`scenario stopped: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
  console.error(err);
} finally {
  await h.finish('Import workflow E2E');
}
