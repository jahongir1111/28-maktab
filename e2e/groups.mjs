/**
 * Browser end-to-end test of class groups on the PRODUCTION build (server/dist + web/dist):
 * the director splits a class into groups, moves a student only after confirming, assigns a
 * subject per group, puts two group lessons into one timetable slot (a whole-class lesson there is
 * refused), edits one group's lesson; the teacher sees only the group's roster and gives it
 * homework; each student and parent sees only their own group's lessons and homework; a timetable
 * XLSX with a clash is reported row by row and the report downloads as Excel. Layout is checked at
 * 320–1920 px in light and dark themes.
 *
 * It starts server/dist itself on a THROWAWAY database that it drops and recreates (the name must
 * contain "e2e") — never point it at real school data. All people in it are invented test data.
 *
 *   npm run build
 *   PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node e2e/groups.mjs
 *   env: E2E_GROUPS_DB=postgres://postgres@localhost:5433/maktab28_groups_e2e  E2E_OUT=e2e/shots/groups
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import writeXlsxFile from 'write-excel-file/node';
import { createHarness } from './lib/harness.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const h = await createHarness({
  root: ROOT,
  db: process.env.E2E_GROUPS_DB ?? 'postgres://postgres@localhost:5433/maktab28_groups_e2e',
  out: process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/groups'),
  adminPassword: 'GroupsE2eDirektor2026', // throwaway database only
  newPassword: 'GuruhParol2026',
});
const { BASE, check, file, csv, newPage, expecting, fetchInfo, getJson, login, firstLogin, settle, inspect, visible, visit, btn, importFile, importCredentials } = h;

const groupsOf = async (page, classId) => getJson(page, `/api/admin/classes/${classId}/groups`);
const counts = (view, division = 'Asosiy') =>
  view.items
    .filter((g) => g.division === division)
    .map((g) => `${g.name}:${g.memberCount}`)
    .join(' ');
const groupIn = (s, division = 'Asosiy') => s.groups.find((g) => g.division === division)?.name ?? null;

async function openGroups(page) {
  await page.goto(`${BASE}/app/classes`);
  await settle(page);
  await page
    .locator('article.card', { has: page.getByRole('heading', { name: '7-A', exact: true }) })
    .getByRole('button', { name: 'Guruhlar', exact: true })
    .click();
  const modal = page.locator('.modal');
  try {
    await modal.waitFor({ timeout: 15_000 });
  } catch (err) {
    // Leave evidence for the report: what the screen showed and what the dialog element looked like.
    const info = await page.evaluate(() =>
      [...document.querySelectorAll('.modal, .modal-backdrop, dialog')].map(
        (e) => `${e.className} ${JSON.stringify(e.getBoundingClientRect())} ${getComputedStyle(e).visibility}/${getComputedStyle(e).display}/${getComputedStyle(e).opacity}`,
      ),
    );
    console.error('openGroups: dialog not visible', info);
    await page.screenshot({ path: join(process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/groups'), 'fail-open-groups.png'), fullPage: true }).catch(() => undefined);
    throw err;
  }
  await settle(page);
  return modal;
}
const memberBox = (modal, name) => modal.locator('label.member', { hasText: name }).locator('input[type=checkbox]');

async function openSlot(page, prefix) {
  await page.locator(`button.slot[aria-label^="${prefix}"]`).click();
  const modal = page.locator('.modal');
  await modal.waitFor();
  return modal;
}

try {
  await h.start();

  console.log('\nDirector: people from files');
  const admin = await newPage('desktop', 'light');
  await login(admin, 'direktor', 'GroupsE2eDirektor2026');
  const teachersJob = await importFile(
    admin,
    'O‘qituvchilar',
    file(
      'oqituvchilar.csv',
      csv([
        ['F.I.Sh.', 'Telefon', 'Fan', 'Sinflar'],
        ['Karimova Nodira', '90 101 01 01', '', ''],
        ['Aliyev Bobur', '90 202 02 02', '', ''],
        ['Sodiqov Murod', '90 303 03 03', 'Matematika', '7-A, 7-B'],
      ]),
    ),
    ['Yangi 3', 'Xato 0'],
  );
  const studentsJob = await importFile(
    admin,
    'O‘quvchilar',
    file(
      'oquvchilar.csv',
      csv([
        ['F.I.Sh.', 'Sinf', 'Ota-ona F.I.Sh.', 'Ota-ona telefoni'],
        ['Abdullayev Anvar', '7-A', 'Abdullayeva Malika', '90 111 22 33'],
        ['Botirova Barno', '7-A', '', ''],
        ['Gulomova Gulnora', '7-A', '', ''],
        ['Valiyev Vali', '7-A', 'Valiyeva Zuhra', '90 444 55 66'],
        ['Toshmatov Sardor', '7-B', '', ''],
      ]),
    ),
    ['Yangi 5', 'Xato 0'],
  );
  const creds = await importCredentials(admin, [teachersJob, studentsJob]);
  const classes = (await getJson(admin, '/api/admin/classes')).items;
  const A = classes.find((c) => c.name === '7-A');
  const B = classes.find((c) => c.name === '7-B');
  if (!check(Boolean(A && B), 'classes 7-A and 7-B were created by the import')) throw new Error('classes missing');

  console.log('\nDirector: split 7-A into groups, move a student only after confirming');
  await visit(admin, '/app/classes', 'admin-classes-desktop-light', 'Guruhlar: yo‘q');
  let modal = await openGroups(admin);
  check(await visible(modal.getByText('«Asosiy» bo‘linishida guruhlar yo‘q')), 'groups modal: empty state explains the options');
  await inspect(admin, 'admin-groups-empty-desktop-light');
  await modal.getByRole('button', { name: '2 guruhga bo‘lish' }).click();
  check(await visible(admin.getByText('7-A 2 guruhga bo‘lindi', { exact: false })), 'split confirmed with a toast');
  let view = await groupsOf(admin, A.id);
  check(counts(view) === '1-guruh:2 2-guruh:2', 'split into two halves', counts(view));
  check(
    view.students.map((s) => `${s.fullName}=${groupIn(s)}`).join(', ') === 'Abdullayev Anvar=1-guruh, Botirova Barno=1-guruh, Gulomova Gulnora=2-guruh, Valiyev Vali=2-guruh',
    'students split in list order',
    view.students.map((s) => `${s.fullName}=${groupIn(s)}`).join(', '),
  );
  // The modal shows the new groups once its list is fetched again (a moment later, longer in WebKit): wait for them.
  const groupTabs = modal.getByRole('tablist', { name: '«Asosiy» guruhlari' }).getByRole('tab');
  await groupTabs
    .nth(1)
    .waitFor({ timeout: 10_000 })
    .catch(() => undefined);
  check((await groupTabs.count()) === 2, 'groups modal shows a tab per group');
  // Valiyev is in 2-guruh: ticking him in 1-guruh shows the move, and nothing is saved without confirmation.
  await memberBox(modal, 'Valiyev Vali').check();
  check(await visible(modal.locator('label.member', { hasText: 'Valiyev Vali' }).getByText('2-guruh → 1-guruh'), 3000), 'a student from another group is marked as a move');
  await modal.getByRole('button', { name: 'Saqlash', exact: true }).click();
  const confirmBox = modal.getByRole('alertdialog', { name: 'O‘tkazishni tasdiqlash' });
  check(await visible(confirmBox.getByText('Valiyev Vali (2-guruh)', { exact: false }), 3000), 'moving asks for confirmation and names the student and the old group');
  await inspect(admin, 'admin-groups-move-confirm-desktop-light');
  await confirmBox.getByRole('button', { name: 'Bekor qilish' }).click();
  check(counts(await groupsOf(admin, A.id)) === '1-guruh:2 2-guruh:2', 'cancelled move changed nothing');
  await modal.getByRole('button', { name: 'Saqlash', exact: true }).click();
  await confirmBox.getByRole('button', { name: 'Ha, o‘tkazish' }).click();
  check(await visible(admin.getByText('«1-guruh»: 0 qo‘shildi, 1 o‘tkazildi, 0 chiqarildi')), 'confirmed move reported');
  check(counts(await groupsOf(admin, A.id)) === '1-guruh:3 2-guruh:1', 'Valiyev moved to 1-guruh', counts(await groupsOf(admin, A.id)));
  // And back to 2-guruh the same way.
  await modal.getByRole('tab', { name: /2-guruh/ }).click();
  await memberBox(modal, 'Valiyev Vali').check();
  await modal.getByRole('button', { name: 'Saqlash', exact: true }).click();
  await confirmBox.getByRole('button', { name: 'Ha, o‘tkazish' }).click();
  await visible(admin.getByText('«2-guruh»: 0 qo‘shildi, 1 o‘tkazildi, 0 chiqarildi'));
  check(counts(await groupsOf(admin, A.id)) === '1-guruh:2 2-guruh:2', 'Valiyev moved back to 2-guruh', counts(await groupsOf(admin, A.id)));
  // Add, rename and delete an unused group.
  await modal.getByLabel('Yangi guruh').fill('3-guruh');
  await modal.getByRole('button', { name: 'Qo‘shish', exact: true }).click();
  check(await visible(modal.getByRole('tab', { name: /3-guruh/ })), 'a new group is added');
  await modal.getByRole('button', { name: 'Nomini o‘zgartirish' }).click();
  await modal.getByLabel('Guruh nomi').fill('Qo‘shimcha');
  await modal.getByRole('button', { name: 'Saqlash', exact: true }).first().click();
  check(await visible(modal.getByRole('tab', { name: /Qo‘shimcha/ })), 'the group is renamed');
  await modal.getByRole('button', { name: 'O‘chirish' }).click();
  check(await visible(admin.getByText('«Qo‘shimcha» o‘chirildi')), 'an unused group is deleted');
  check(counts(await groupsOf(admin, A.id)) === '1-guruh:2 2-guruh:2', 'two groups remain with their members');
  await inspect(admin, 'admin-groups-desktop-light');
  await modal.getByRole('button', { name: 'Yopish' }).last().click();
  check(await visible(admin.getByText('Guruhlar: 2 ta')), 'classes list shows the group count');

  console.log('\nDirector: a subject per group, teacher change');
  await visit(admin, '/app/curriculum', 'admin-curriculum-empty-desktop-light', 'Dars biriktiruvlari');
  await admin.getByLabel('Fan nomi').fill('Ingliz tili');
  await admin.getByLabel('Fan nomi').press('Enter');
  await admin.locator('#as-s option', { hasText: 'Ingliz tili' }).waitFor({ state: 'attached' });
  const assign = async (teacher, group) => {
    await admin.selectOption('#as-t', { label: teacher });
    await admin.selectOption('#as-c', { label: '7-A' });
    await admin.locator('#as-g option', { hasText: group }).waitFor({ state: 'attached' });
    await admin.selectOption('#as-s', { label: 'Ingliz tili' });
    await admin.selectOption('#as-g', { label: `${group} (2 o‘quvchi)` });
    await btn(admin, 'Biriktirish').click();
    await visible(admin.getByText('Biriktirildi'));
    await settle(admin);
  };
  await assign('Karimova Nodira', '1-guruh');
  await assign('Aliyev Bobur', '2-guruh');
  const list = admin.locator('section', { has: admin.getByRole('heading', { name: 'Dars biriktiruvlari' }) }).locator('ul.lesson-list');
  check(
    (await list.locator('li', { hasText: 'Ingliz tili' }).count()) === 2 &&
      (await visible(list.locator('li', { hasText: 'Karimova Nodira' }).getByText('1-guruh'), 3000)) &&
      (await visible(list.locator('li', { hasText: 'Aliyev Bobur' }).getByText('2-guruh'), 3000)),
    'curriculum lists one English assignment per group with its badge',
  );
  await inspect(admin, 'admin-curriculum-groups-desktop-light');
  // Teacher change keeps the assignment (and its history): Aliyev → Sodiqov → Aliyev.
  const reassign = async (to) => {
    await admin.getByRole('button', { name: '7-A · 2-guruh Ingliz tili: o‘qituvchini almashtirish' }).click();
    await admin.selectOption('#ra-t', { label: to });
    await btn(admin, 'Almashtirish').click();
    await visible(admin.getByText('O‘qituvchi almashtirildi', { exact: false }));
    await settle(admin);
  };
  await reassign('Sodiqov Murod');
  check(await visible(list.locator('li', { hasText: '2-guruh' }).getByText('Sodiqov Murod'), 5000), 'teacher of 2-guruh English changed in place');
  await reassign('Aliyev Bobur');
  const assignments = (await getJson(admin, `/api/admin/assignments?classId=${A.id}`)).items;
  const en1 = assignments.find((a) => a.subjectName === 'Ingliz tili' && a.groupName === '1-guruh');
  const en2 = assignments.find((a) => a.subjectName === 'Ingliz tili' && a.groupName === '2-guruh');
  check(
    Boolean(en1 && en2) && en2.teacherName === 'Aliyev Bobur',
    'API: group assignments stored with their teachers',
    JSON.stringify(assignments.map((a) => [a.subjectName, a.groupName, a.teacherName])),
  );

  console.log('\nDirector: two group lessons in one slot; a whole-class lesson there is refused');
  await visit(admin, '/app/schedule', 'admin-schedule-empty-desktop-light', 'Dars jadvali');
  await admin.selectOption('#sc-class', { label: '7-A' });
  await settle(admin);
  modal = await openSlot(admin, 'Dushanba, 1-dars');
  await modal.locator('#sl-a').selectOption({ label: 'Ingliz tili (1-guruh) — Karimova Nodira' });
  await modal.locator('#sl-r').fill('204');
  await modal.getByRole('button', { name: 'Saqlash', exact: true }).click();
  await visible(admin.getByText('Jadval saqlandi'));
  await settle(admin);
  modal = await openSlot(admin, 'Dushanba, 1-dars');
  await modal.getByRole('button', { name: 'Boshqa guruh darsini qo‘shish' }).click();
  check(await visible(modal.getByText('Yangi guruh darsi'), 3000), 'slot editor switches to adding another group’s lesson');
  await modal.locator('#sl-a').selectOption({ label: 'Ingliz tili (2-guruh) — Aliyev Bobur' });
  await modal.locator('#sl-r').fill('205');
  await modal.getByRole('button', { name: 'Saqlash', exact: true }).click();
  await visible(admin.getByText('Jadval saqlandi'));
  await settle(admin);
  const cell = admin.locator('button.slot[aria-label^="Dushanba, 1-dars"]');
  check(
    (await cell.getAttribute('aria-label')) === 'Dushanba, 1-dars: Ingliz tili (1-guruh), Ingliz tili (2-guruh)' && (await cell.locator('.slot-lesson').count()) === 2,
    'one slot holds both groups’ lessons',
    await cell.getAttribute('aria-label'),
  );
  // A whole-class lesson cannot join the group lessons.
  modal = await openSlot(admin, 'Dushanba, 1-dars');
  await modal.getByRole('button', { name: 'Boshqa guruh darsini qo‘shish' }).click();
  await modal.locator('#sl-a').selectOption({ label: 'Matematika — Sodiqov Murod' });
  await expecting(admin, [409], () => modal.getByRole('button', { name: 'Saqlash', exact: true }).click());
  check(
    await visible(modal.getByRole('alert').getByText('Bu vaqtda guruh darslari bor — butun sinf darsini qo‘yish uchun avval ularni olib tashlang'), 5000),
    'a whole-class lesson in a group slot is refused with the reason',
  );
  await inspect(admin, 'admin-schedule-conflict-desktop-light');
  // Editing group 2's lesson changes only it.
  await modal.locator('li.lesson', { hasText: '2-guruh' }).getByRole('button', { name: 'O‘zgartirish' }).click();
  check((await modal.locator('#sl-a').inputValue()) === en2.id, 'editing a lesson preselects its subject');
  await modal.locator('#sl-r').fill('206');
  await modal.getByRole('button', { name: 'Saqlash', exact: true }).click();
  await visible(admin.getByText('Jadval saqlandi'));
  await settle(admin);
  const slot1 = (await getJson(admin, `/api/schedule?classId=${A.id}`)).items.filter((l) => l.weekday === 1 && l.lessonNumber === 1);
  check(slot1.map((l) => `${l.groupName}@${l.room}`).join(' ') === '1-guruh@204 2-guruh@206', 'only the edited group’s lesson changed', slot1.map((l) => `${l.groupName}@${l.room}`).join(' '));
  // A whole-class lesson in the next slot — for both groups.
  modal = await openSlot(admin, 'Dushanba, 2-dars');
  await modal.locator('#sl-a').selectOption({ label: 'Matematika — Sodiqov Murod' });
  await modal.getByRole('button', { name: 'Saqlash', exact: true }).click();
  await visible(admin.getByText('Jadval saqlandi'));
  await settle(admin);
  await inspect(admin, 'admin-schedule-groups-desktop-light');

  console.log('\nDirector: a second division (boys/girls) next to the language groups');
  modal = await openGroups(admin);
  await modal.getByRole('button', { name: 'Bo‘linish qo‘shish' }).click();
  await modal.getByLabel('Yangi bo‘linish nomi').fill('texnologiya');
  await modal.getByRole('button', { name: 'Qo‘shish', exact: true }).first().click();
  check(await visible(modal.getByText('«texnologiya» bo‘linishida guruhlar yo‘q')), 'a new division starts empty');
  for (const name of ['O‘g‘il bolalar', 'Qiz bolalar']) {
    await modal.getByLabel('Yangi guruh').fill(name);
    await modal.getByRole('button', { name: 'Qo‘shish', exact: true }).last().click();
    await visible(admin.getByText(`«${name}» qo‘shildi`));
    await settle(admin);
  }
  await modal.getByRole('tab', { name: /O‘g‘il bolalar/ }).click();
  await memberBox(modal, 'Abdullayev Anvar').check();
  await memberBox(modal, 'Valiyev Vali').check();
  check((await modal.locator('label.member', { hasText: 'Valiyev Vali' }).getByText('→').count()) === 0, 'a group of another division is not a move (no «→» badge)');
  await modal.getByRole('button', { name: 'Saqlash', exact: true }).click();
  check(await visible(admin.getByText('«O‘g‘il bolalar»: 2 qo‘shildi, 0 o‘tkazildi, 0 chiqarildi')), 'boys added without a move confirmation');
  view = await groupsOf(admin, A.id);
  const anvar = view.students.find((x) => x.fullName === 'Abdullayev Anvar');
  check(
    view.divisions.join(',') === 'Asosiy,Texnologiya' && groupIn(anvar) === '1-guruh' && groupIn(anvar, 'Texnologiya') === 'O‘g‘il bolalar',
    'a student is in one group of each division',
    JSON.stringify(anvar?.groups),
  );
  // The division can be renamed.
  await modal.getByRole('button', { name: 'Bo‘linish nomi' }).click();
  await modal.getByLabel('Bo‘linish nomi').fill('Mehnat');
  await modal.getByRole('button', { name: 'Saqlash', exact: true }).first().click();
  check(await visible(modal.getByRole('tab', { name: /Mehnat/ })), 'division renamed');
  check((await modal.getByRole('tablist', { name: 'Bo‘linishlar' }).getByRole('tab').count()) === 2, 'renaming leaves exactly two divisions (no stale draft)');
  await inspect(admin, 'admin-groups-divisions-desktop-light');
  await modal.getByRole('button', { name: 'Yopish' }).last().click();
  // A technology lesson for the boys cannot share Monday’s 1st lesson with the language groups.
  await admin.goto(`${BASE}/app/curriculum`);
  await settle(admin);
  await admin.getByLabel('Fan nomi').fill('Texnologiya');
  await admin.getByLabel('Fan nomi').press('Enter');
  await admin.locator('#as-s option', { hasText: 'Texnologiya' }).waitFor({ state: 'attached' });
  await admin.selectOption('#as-t', { label: 'Sodiqov Murod' });
  await admin.selectOption('#as-c', { label: '7-A' });
  await admin.locator('#as-g optgroup[label="Mehnat"] option', { hasText: 'O‘g‘il bolalar' }).waitFor({ state: 'attached' });
  check((await admin.locator('#as-g optgroup').count()) === 2, '«Kimga» lists groups under their divisions');
  await admin.selectOption('#as-s', { label: 'Texnologiya' });
  await admin.selectOption('#as-g', { label: 'O‘g‘il bolalar (2 o‘quvchi)' });
  await btn(admin, 'Biriktirish').click();
  await visible(admin.getByText('Biriktirildi'));
  await admin.goto(`${BASE}/app/schedule`);
  await settle(admin);
  await admin.selectOption('#sc-class', { label: '7-A' });
  await settle(admin);
  modal = await openSlot(admin, 'Dushanba, 1-dars');
  await modal.getByRole('button', { name: 'Boshqa guruh darsini qo‘shish' }).click();
  await modal.locator('#sl-a').selectOption({ label: 'Texnologiya (O‘g‘il bolalar) — Sodiqov Murod' });
  await modal.locator('#sl-r').fill('Ustaxona');
  await expecting(admin, [409], () => modal.getByRole('button', { name: 'Saqlash', exact: true }).click());
  check(await visible(modal.getByRole('alert').getByText('bo‘linishidagi 1-guruh darsi bor', { exact: false }), 5000), 'a lesson of another division in the same slot is refused with the reason');
  await modal.getByRole('button', { name: 'Bekor qilish' }).click();

  // A group with a subject is not deleted (its history would be lost).
  modal = await openGroups(admin);
  await expecting(admin, [409], () => modal.getByRole('button', { name: 'O‘chirish' }).click());
  check(await visible(modal.getByRole('alert').getByText('Bu guruhga fan biriktirilgan', { exact: false }), 5000), 'a group with a subject is not deleted, and the reason is shown');
  await modal.getByRole('button', { name: 'Yopish' }).last().click();

  console.log('\nTeacher: only the group’s roster; homework for the group');
  const tk = creds.get('Karimova Nodira');
  const s1 = creds.get('Abdullayev Anvar');
  const s2 = creds.get('Valiyev Vali');
  const p2 = creds.get('Valiyeva Zuhra');
  if (!check(Boolean(tk && s1 && s2 && p2), 'login slips contain the teacher, two students and a parent')) throw new Error('credentials missing');
  const teacher = await newPage('desktop', 'light');
  await firstLogin(teacher, tk.login, tk.password);
  await teacher.goto(`${BASE}/app/journal?a=${en1.id}`);
  await settle(teacher);
  const roster = await teacher.locator('[role=group][aria-label$=" davomati"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  check(roster.join(', ') === 'Abdullayev Anvar davomati, Botirova Barno davomati', 'journal of 1-guruh lists only its two students', roster.join(', '));
  check((await teacher.locator('#j-a option').allInnerTexts()).includes('7-A · 1-guruh — Ingliz tili'), 'journal picker names the group');
  await inspect(teacher, 'teacher-journal-group-desktop-light');
  await teacher.goto(`${BASE}/app/homework`);
  await settle(teacher);
  await btn(teacher, 'Vazifa berish').click();
  await teacher.selectOption('#hw-a', { label: '7-A · 1-guruh — Ingliz tili' });
  await teacher.fill('#hw-t', 'Unit 3: yangi so‘zlar');
  await teacher.fill('#hw-d', '20 ta yangi so‘zni yod oling.');
  const due = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date(Date.now() + 2 * 86_400_000));
  await teacher.fill('#hw-due', due);
  await btn(teacher, 'Berish').click();
  const hwItem = teacher.locator('.hw-item', { hasText: 'Unit 3' });
  check(await visible(hwItem), 'homework given to 1-guruh');
  check(await visible(hwItem.locator('.badge', { hasText: '7-A · 1-guruh' }), 3000), 'homework card names the group');
  await inspect(teacher, 'teacher-homework-group-desktop-light');
  const hwId = (await getJson(teacher, '/api/teacher/homework')).items.find((x) => x.title.startsWith('Unit 3'))?.id;
  // The teacher's own timetable lists the group lesson.
  await visit(teacher, '/app/schedule', 'teacher-schedule-desktop-light', '7-A');

  console.log('\nStudents: each sees the whole class’s lessons and only their own group’s');
  const st1 = await newPage('mobile', 'dark');
  await firstLogin(st1, s1.login, s1.password);
  await visit(st1, '/app/schedule', 'student-g1-schedule-mobile-dark', 'Karimova Nodira');
  check(await visible(st1.getByText('204-xona'), 3000), '1-guruh student sees the group lesson’s room');
  check(await visible(st1.getByText('Sodiqov Murod'), 3000), '1-guruh student sees the whole-class lesson');
  check((await st1.getByText('Aliyev Bobur').count()) === 0, '1-guruh student does not see 2-guruh’s lesson');
  await visit(st1, '/app/homework', 'student-g1-homework-mobile-dark', 'Unit 3');

  const st2 = await newPage('phone320', 'light');
  await firstLogin(st2, s2.login, s2.password);
  await visit(st2, '/app/schedule', 'student-g2-schedule-phone320-light', 'Aliyev Bobur');
  check(await visible(st2.getByText('206-xona'), 3000), '2-guruh student sees the edited room');
  check((await st2.getByText('Karimova Nodira').count()) === 0, '2-guruh student does not see 1-guruh’s lesson');
  await visit(st2, '/app/homework', 'student-g2-homework-phone320-light');
  check((await st2.getByText('Unit 3').count()) === 0, '2-guruh student does not get 1-guruh’s homework');
  const otherGroupSchedule = (await getJson(st2, `/api/schedule?classId=${A.id}`)).items.map((l) => l.groupName ?? 'sinf');
  check(!otherGroupSchedule.includes('1-guruh'), 'API: the class schedule for a 2-guruh student has no 1-guruh lesson', otherGroupSchedule.join(','));
  if (hwId) {
    const denied = await fetchInfo(st2, `/api/homework/${hwId}`);
    check(denied.status === 403 || denied.status === 404, 'API: a 2-guruh student cannot open 1-guruh’s homework', String(denied.status));
  }

  console.log('\nParent: the child’s own group');
  const parent = await newPage('mobile', 'light');
  await firstLogin(parent, p2.login, p2.password);
  await parent.locator('a.card', { hasText: 'Valiyev Vali' }).click();
  await parent.getByRole('tab', { name: 'Jadval' }).click();
  check(await visible(parent.getByText('Aliyev Bobur')), 'parent sees the child’s group lesson');
  check((await parent.getByText('Karimova Nodira').count()) === 0, 'parent does not see the other group’s lesson');
  await inspect(parent, 'parent-schedule-group-mobile-light');

  console.log('\nImport: a timetable XLSX with group lessons and a clash; the report downloads as Excel');
  const xlsx = await writeXlsxFile([
    ['Kun', '№', '7-A'],
    ['Seshanba', '1', 'Ingliz tili (1-guruh) Karimova N. 204 / Ingliz tili (2-guruh) Aliyev B. 205'],
    ['Seshanba', '2', 'Ingliz tili\n1-gr: Karimova N. (301)\n2-gr: Karimova N. (302)'],
  ]).toBuffer();
  const ttJob = await importFile(admin, 'Dars jadvali', file('jadval-guruhlar.xlsx', xlsx), ['Yangi 2', 'Xato 2'], { commit: false });
  const issues = admin.locator('tr.issue-row');
  // Both lessons of the clash are refused (the import never guesses which one is right).
  check((await issues.filter({ hasText: 'bir vaqtda ikki guruhda' }).count()) === 2, 'the clash is listed for both groups’ lessons with the row');
  check(await visible(issues.filter({ hasText: 'Tavsiya:' }), 3000), 'the clash carries a suggestion');
  check(await visible(issues.filter({ hasText: '7-A · 1-guruh · Ingliz tili' }), 3000), 'the issue names class, group and subject');
  await inspect(admin, 'admin-import-groups-issues-desktop-light');
  const [download] = await Promise.all([admin.waitForEvent('download'), admin.getByRole('link', { name: 'Excel', exact: true }).click()]);
  const saved = join(h.out, 'issues-download.xlsx');
  await download.saveAs(saved);
  const head = readFileSync(saved).subarray(0, 2).toString('latin1');
  check(download.suggestedFilename().endsWith('.xlsx') && head === 'PK', 'the error report downloads as an Excel file', `${download.suggestedFilename()} ${head}`);
  const report = await fetchInfo(admin, `/api/admin/imports/${ttJob}/issues.xlsx`);
  check(report.status === 200 && report.type.includes('spreadsheetml'), 'Excel report endpoint serves a spreadsheet', `${report.status} ${report.type}`);

  console.log('\nLayout at 320–1920 px, light and dark');
  const sizes = [
    ['phone320', 'dark'],
    ['tablet', 'light'],
    ['wide', 'dark'],
  ];
  for (const [kind, theme] of sizes) {
    const p = await newPage(kind, theme);
    await login(p, 'direktor', 'GroupsE2eDirektor2026');
    await visit(p, '/app/schedule', `admin-schedule-${kind}-${theme}`, 'Dars jadvali');
    await visit(p, '/app/curriculum', `admin-curriculum-${kind}-${theme}`, 'Dars biriktiruvlari');
    const m = await openGroups(p);
    await m.getByRole('tab').first().waitFor();
    await inspect(p, `admin-groups-${kind}-${theme}`);
    // On a phone the sheet scrolls: its last controls must still be reachable.
    const save = m.getByRole('button', { name: 'Saqlash', exact: true });
    await m.getByLabel('Yangi guruh').scrollIntoViewIfNeeded();
    await save.scrollIntoViewIfNeeded();
    check((await save.isVisible()) && (await m.getByLabel('Yangi guruh').isVisible()), `admin-groups-${kind}-${theme}: the sheet scrolls to «Saqlash» and «Yangi guruh»`);
  }
  const st1Wide = await newPage('wide', 'light');
  await login(st1Wide, s1.login, 'GuruhParol2026');
  await visit(st1Wide, '/app/schedule', 'student-g1-schedule-wide-light', 'Karimova Nodira');

  console.log('\nAccess rules');
  const t403 = await fetchInfo(teacher, `/api/admin/classes/${A.id}/groups`);
  check(t403.status === 403, 'a teacher cannot manage groups', String(t403.status));
  const sOther = await fetchInfo(st1, `/api/schedule?classId=${B.id}`);
  check(sOther.status === 403, 'a student cannot read another class’s schedule', String(sOther.status));
  const sGroups = await fetchInfo(st1, `/api/admin/classes/${A.id}/groups`);
  check(sGroups.status === 403, 'a student cannot read the group lists', String(sGroups.status));
} catch (err) {
  h.problems.push(`scenario stopped: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
  console.error(err);
} finally {
  await h.finish('Groups E2E');
}
