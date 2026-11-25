/**
 * Chat end-to-end in real browsers, against the production build (server/dist + web/dist) and a THROWAWAY
 * database the harness drops and recreates (its name must contain "e2e"):
 *   a parent on a phone writes to their child's teacher from «Chat» → «Yangi»; the teacher on a computer sees
 *   the badge, opens the conversation and answers; the parent sees the answer without reloading and the
 *   read ticks; deleting one's own message; reporting a message (the administration is told); a pupil has no
 *   chat; another parent cannot open the conversation; layouts on phone and desktop, light and dark.
 *
 *   E2E_CHAT_DB=postgres://postgres@localhost:5432/maktab28_chat_e2e npx tsx e2e/chat-e2e.mts
 *
 * Every name and password is invented TEST-ONLY data in the throwaway database.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createHarness } from './lib/harness.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.E2E_CHAT_DB ?? 'postgres://postgres@localhost:5432/maktab28_chat_e2e';
const ADMIN_PASSWORD = 'ChatE2eDirektor2026'; // throwaway database only
const NEW_PASSWORD = 'ChatYangiParol2026';

const h = await createHarness({ root: ROOT, db: DB, out: process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/chat'), adminPassword: ADMIN_PASSWORD, newPassword: NEW_PASSWORD });
const { BASE, check, newPage, login, firstLogin, settle, inspect, visible, getJson } = h;

type Page = Awaited<ReturnType<typeof newPage>>;
const post = (page: Page, url: string, body: unknown) =>
  page.evaluate(
    async ({ u, b }) => {
      const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', 'x-m28-csrf': '1', 'x-e2e-probe': '1' }, body: JSON.stringify(b) });
      return { status: r.status, json: await r.json().catch(() => null) };
    },
    { u: url, b: body },
  );

try {
  await h.start();
  console.log('\nSetting up a class, a teacher, a pupil and two parents (TEST-ONLY)');
  const admin = await newPage('desktop', 'light');
  await login(admin, 'direktor', ADMIN_PASSWORD);
  const cls = (await post(admin, '/api/admin/classes', { name: '7-A', gradeLevel: 7 })).json.item;
  const math = (await post(admin, '/api/admin/subjects', { name: 'Matematika' })).json.item;
  const mk = async (role: string, fullName: string, extra: Record<string, unknown> = {}) => (await post(admin, '/api/admin/users', { role, fullName, ...extra })).json;
  const teacher = await mk('teacher', 'Rahimov Anvar Karimovich');
  const student = await mk('student', 'Aliyev Vali', { classId: cls.id });
  const parent = await mk('parent', 'Aliyeva Malika');
  const stranger = await mk('parent', 'Sobirova Nodira');
  check((await post(admin, '/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: math.id })).status === 201, 'the teacher teaches mathematics in 7-A');
  // The parent ↔ child link (normally a code + SMS, or an administrator's approval): set directly for the test.
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  await db.query(`insert into parent_links (school_id, parent_id, student_id, via) select school_id, $1, $2, 'import' from users where id = $1`, [parent.user.id, student.user.id]);
  await db.end();

  console.log('\nThe parent writes to the teacher from a phone');
  const p = await newPage('mobile', 'light');
  await firstLogin(p, parent.user.login, parent.temporaryPassword);
  await p.goto(`${BASE}/app/chat`);
  await settle(p);
  check(await visible(p.getByText('Hali suhbat yo‘q')), 'parent: an empty chat says how to start');
  await inspect(p, 'chat-empty-mobile-light');
  await p.getByRole('button', { name: 'Yangi', exact: true }).click();
  const contact = p.locator('.chat-contact', { hasText: 'Rahimov Anvar Karimovich' });
  check(await visible(contact), 'parent: the child’s teacher is offered');
  check((await contact.innerText()).includes('Matematika'), 'parent: with the subject and the child’s name', await contact.innerText());
  check((await p.locator('.chat-contact', { hasText: 'Sobirova' }).count()) === 0, 'parent: another parent is not offered');
  await contact.click();
  await p.waitForURL(/\/app\/chat\/[0-9a-f-]{36}$/);
  const conversationId = p.url().split('/').pop()!;
  await p.getByLabel('Xabar matni').fill('Assalomu alaykum! Vali bugun kasal, darsga kela olmaydi.');
  await p.getByRole('button', { name: 'Yuborish' }).click();
  const sent = p.locator('.chat-msg[data-mine="true"]', { hasText: 'Vali bugun kasal' });
  check(await visible(sent), 'parent: the message appears in the conversation');
  check(await visible(sent.getByText('Yuborildi')), 'parent: one tick — sent, not read yet');
  await inspect(p, 'chat-thread-mobile-light');

  console.log('\nThe teacher answers from a computer');
  const t = await newPage('desktop', 'dark');
  await firstLogin(t, teacher.user.login, teacher.temporaryPassword);
  const badge = t.locator('.topbar a[href="/app/chat"] .bell-dot');
  check(await visible(badge), 'teacher: the chat badge shows the unread message');
  check((await badge.innerText()).trim() === '1', 'teacher: one unread', await badge.innerText());
  await t.locator('.topbar a[href="/app/chat"]').click();
  await settle(t);
  const item = t.locator('.chat-item', { hasText: 'Aliyeva Malika' });
  check(await visible(item), 'teacher: the conversation is listed');
  check((await item.innerText()).includes('Vali bugun kasal'), 'teacher: with the last message');
  await item.click();
  check(await visible(t.locator('.chat-msg', { hasText: 'Vali bugun kasal' })), 'teacher: the parent’s message');
  check(await visible(t.getByText('Aliyev Vali (7-A)', { exact: false })), 'teacher: the header says which child it is about');
  await t.getByLabel('Xabar matni').fill('Vaalaykum assalom. Sog‘ayib keting! Vazifani saytdan ko‘rib oling.');
  await t.getByLabel('Xabar matni').press('Enter');
  check(await visible(t.locator('.chat-msg[data-mine="true"]', { hasText: 'Sog‘ayib keting' })), 'teacher: Enter sends the answer');
  await inspect(t, 'chat-thread-desktop-dark');
  check(!(await t.locator('.topbar a[href="/app/chat"] .bell-dot').isVisible()), 'teacher: the badge is gone once read');

  console.log('\nThe parent sees the answer without reloading');
  check(await visible(p.locator('.chat-msg[data-mine="false"]', { hasText: 'Sog‘ayib keting' }), 15_000), 'parent: the teacher’s answer arrives live');
  check(await visible(sent.getByText('O‘qildi'), 15_000), 'parent: two ticks — the teacher read it');

  console.log('\nDeleting one’s own message, reporting the other’s');
  await p.getByLabel('Xabar matni').fill('Xato yozildi (TEST)');
  await p.getByRole('button', { name: 'Yuborish' }).click();
  const typo = p.locator('.chat-msg[data-mine="true"]', { hasText: 'Xato yozildi (TEST)' });
  await typo.waitFor();
  await typo.getByRole('button', { name: 'Xabarni o‘chirish' }).click();
  await p.locator('.modal').getByRole('button', { name: 'O‘chirish' }).click();
  check(await visible(p.locator('.chat-msg[data-deleted="true"]', { hasText: 'Xabar o‘chirildi' })), 'parent: a deleted message shows as deleted');
  check(await visible(t.locator('.chat-msg[data-deleted="true"]', { hasText: 'Xabar o‘chirildi' }), 15_000), 'teacher: sees it deleted too');
  const answer = p.locator('.chat-msg[data-mine="false"]', { hasText: 'Sog‘ayib keting' });
  await answer.getByRole('button', { name: 'Xabar ustidan shikoyat qilish' }).click();
  await p.locator('.modal textarea').fill('TEST: shikoyat tekshiruvi');
  await p.locator('.modal').getByRole('button', { name: 'Shikoyat yuborish' }).click();
  check(await visible(p.getByText('Shikoyat maktab ma’muriyatiga yuborildi')), 'parent: the report is confirmed');
  const notes = await getJson(admin, '/api/notifications?limit=20');
  const report = notes.items.find((n: { kind: string }) => n.kind === 'chat.report');
  check(Boolean(report), 'admin: told about the report');
  check(String(report?.body ?? '').includes('Sog‘ayib keting') && !String(report?.body ?? '').includes('Vali bugun kasal'), 'admin: only the reported message, not the conversation', report?.body);

  console.log('\nWho cannot use it');
  const s = await newPage('mobile', 'dark');
  await firstLogin(s, student.user.login, student.temporaryPassword);
  check((await h.fetchInfo(s, '/api/chat/conversations')).status === 403, 'pupil: the chat API refuses');
  check((await s.locator('a[href="/app/chat"]').count()) === 0, 'pupil: no chat in the menu');
  const o = await newPage('desktop', 'light');
  await firstLogin(o, stranger.user.login, stranger.temporaryPassword);
  check((await h.fetchInfo(o, `/api/chat/conversations/${conversationId}`)).status === 404, 'another parent: the conversation is not found');
  await o.goto(`${BASE}/app/chat`);
  await settle(o);
  check(await visible(o.getByText('Hali suhbat yo‘q')), 'another parent: their own empty list');
  await o.getByRole('button', { name: 'Yangi', exact: true }).click();
  check(await visible(o.locator('.chat-contact', { hasText: 'Rahimova Dilnoza' })), 'a parent with no linked child: only the administration is offered');
  check((await o.locator('.chat-contact', { hasText: 'Rahimov Anvar' }).count()) === 0, 'a parent with no linked child: not the teacher');

  console.log('\nLayouts');
  const pd = await newPage('mobile', 'dark');
  await login(pd, parent.user.login, NEW_PASSWORD);
  await pd.goto(`${BASE}/app/chat`);
  await settle(pd);
  await inspect(pd, 'chat-list-mobile-dark');
  await pd.locator('.chat-item').first().click();
  await settle(pd);
  check(await visible(pd.getByRole('link', { name: 'Suhbatlar ro‘yxatiga qaytish' })), 'phone: the conversation has a back button');
  await inspect(pd, 'chat-thread-mobile-dark');
  const a = await newPage('desktop', 'light');
  await login(a, parent.user.login, NEW_PASSWORD);
  await a.goto(`${BASE}/app/chat/${conversationId}`);
  await settle(a);
  check((await a.locator('.chat-list').isVisible()) && (await a.locator('.chat-thread').isVisible()), 'desktop: list and conversation side by side');
  await inspect(a, 'chat-desktop-light');
} catch (err) {
  h.problems.push(`scenario stopped: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
  console.error(err);
} finally {
  await h.finish('Chat E2E');
}
