/**
 * Chat end-to-end (v2, 2026-12-16) in real browsers, against the production build (server/dist + web/dist) and a
 * THROWAWAY database the harness drops and recreates (its name must contain "e2e"):
 *   a parent on a phone writes to their child's teacher from «Yangi suhbat»; the teacher on a computer sees the
 *   badge, opens the chat (the header names the child) and answers; the parent sees the answer live and the ticks
 *   turn «read»; deleting one's own message for everyone; reporting a message → the administration's «Chat
 *   shikoyatlari» and the platform owner's «Chat moderatsiyasi»; pupils write to a classmate (text and a picture) and
 *   see their class chat, with no private folder for them; a teacher writes to a pupil → the pupil's parent reads it
 *   (read-only, with the notice), another parent cannot; a group; a pupil's group with another class only with the
 *   director's permission (request → approve); the private folder («Maxfiy papka»): no button anywhere — holding the
 *   magnifier for 3 seconds, a password made once, the chat moved in, hidden when closed, opened again; layouts on a
 *   phone, a computer and a short laptop window (894×495), light and dark. (The AI page in that window: ai-e2e.ts.)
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
// A 1×1 PNG (a «picture» a pupil sends).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

const h = await createHarness({ root: ROOT, db: DB, out: process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/chat'), adminPassword: ADMIN_PASSWORD, newPassword: NEW_PASSWORD });
const { BASE, check, newPage, login, firstLogin, settle, inspect, visible, getJson, expecting } = h;

type Page = Awaited<ReturnType<typeof newPage>>;
const post = (page: Page, url: string, body: unknown) =>
  page.evaluate(
    async ({ u, b }) => {
      const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', 'x-m28-csrf': '1', 'x-e2e-probe': '1' }, body: JSON.stringify(b) });
      return { status: r.status, json: await r.json().catch(() => null) };
    },
    { u: url, b: body },
  );
const composer = (p: Page) => p.getByLabel('Xabar', { exact: true });
const send = async (p: Page, text: string) => {
  await composer(p).fill(text);
  await p.getByRole('button', { name: 'Yuborish', exact: true }).click();
};
const row = (p: Page, text: string, mine?: boolean) => p.locator(mine === undefined ? '.chat-row' : mine ? '.chat-row.mine' : '.chat-row:not(.mine)', { hasText: text });
const openMenu = async (p: Page, text: string) => {
  const r = row(p, text).last();
  await r.hover().catch(() => undefined);
  await r.getByRole('button', { name: 'Xabar amallari' }).click();
};
const newChat = async (p: Page) => {
  await p.getByRole('button', { name: 'Yangi suhbat yoki guruh' }).click();
  // The «Yangi chat» menu (stage 31b) → a private chat; the dialog still has its «Guruh» tab.
  await p
    .locator('.modal')
    .getByRole('button', { name: /Yangi shaxsiy chat/ })
    .click();
  await p.locator('.modal').getByRole('tab', { name: 'Shaxsiy' }).waitFor();
};
/** A person in the «Yangi suhbat» list by their exact name (another line may mention them: «… Aliyev Vali (7-A)»). */
const contact = (p: Page, name: string) => p.locator('.modal .chat-picker-item', { has: p.locator(`b:text-is("${name}")`) });
/** A chat in the list by its exact title (a parent's read-only view of the child's chat also names the teacher). */
const chatItem = (p: Page, title: string) => p.locator('.chat-item', { has: p.locator(`.chat-title:text-is("${title}")`) });
/** Holding the search magnifier for 3 seconds — the private folder's only door (there is no button). */
const holdLupa = async (p: Page) => {
  await p.locator('.chat-search-lupa').hover();
  await p.mouse.down();
  await p.waitForTimeout(3300);
  await p.mouse.up();
};
/** Anybody whose line mentions this text (for «not offered» checks). */
const mention = (p: Page, text: string) => p.locator('.modal .chat-picker-item', { hasText: text });

try {
  await h.start();
  console.log('\nSetting up a class, a teacher, two pupils and two parents (TEST-ONLY)');
  const admin = await newPage('desktop', 'light');
  await login(admin, 'direktor', ADMIN_PASSWORD);
  const cls = (await post(admin, '/api/admin/classes', { name: '7-A', gradeLevel: 7 })).json.item;
  const math = (await post(admin, '/api/admin/subjects', { name: 'Matematika' })).json.item;
  const mk = async (role: string, fullName: string, extra: Record<string, unknown> = {}) => (await post(admin, '/api/admin/users', { role, fullName, ...extra })).json;
  const teacher = await mk('teacher', 'Rahimov Anvar Karimovich');
  const student = await mk('student', 'Aliyev Vali', { classId: cls.id });
  const classmate = await mk('student', 'Karimov Ali', { classId: cls.id });
  const parent = await mk('parent', 'Aliyeva Malika');
  const stranger = await mk('parent', 'Sobirova Nodira');
  // Another class of the same age group (2–7): a group with it needs the director's permission.
  const cls6 = (await post(admin, '/api/admin/classes', { name: '6-B', gradeLevel: 6 })).json.item;
  await mk('student', 'Toshmatov Sardor', { classId: cls6.id });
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
  check(await visible(p.getByText('Bu yerda hali suhbat yo‘q', { exact: false })), 'parent: an empty chat says how to start');
  await inspect(p, 'chat-empty-mobile-light');
  await newChat(p);
  check(await visible(contact(p, 'Rahimov Anvar Karimovich')), 'parent: the child’s teacher is offered');
  check((await contact(p, 'Rahimov Anvar Karimovich').innerText()).includes('Matematika'), 'parent: with the subject', await contact(p, 'Rahimov Anvar Karimovich').innerText());
  check(await visible(contact(p, 'Aliyev Vali')), 'parent: their own child is offered');
  check((await mention(p, 'Sobirova').count()) === 0, 'parent: another parent is not offered');
  check((await contact(p, 'Karimov Ali').count()) === 0, 'parent: another child is not offered');
  await contact(p, 'Rahimov Anvar Karimovich').click();
  await p.waitForURL(/\/app\/chat\/[0-9a-f-]{36}$/);
  const conversationId = p.url().split('/').pop()!;
  await send(p, 'Assalomu alaykum! Vali bugun kasal, darsga kela olmaydi.');
  const sent = row(p, 'Vali bugun kasal', true);
  check(await visible(sent), 'parent: the message appears in the conversation');
  check(await visible(sent.locator('.chat-tick')), 'parent: with its tick');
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
  check(await visible(row(t, 'Vali bugun kasal', false)), 'teacher: the parent’s message');
  check(await visible(t.locator('.chat-head-who small', { hasText: 'Aliyev Vali (7-A)' })), 'teacher: the header says which child it is about');
  await composer(t).fill('Vaalaykum assalom. Sog‘ayib keting! Vazifani saytdan ko‘rib oling.');
  await composer(t).press('Enter');
  check(await visible(row(t, 'Sog‘ayib keting', true)), 'teacher: Enter sends the answer');
  await inspect(t, 'chat-thread-desktop-dark');
  check(!(await t.locator('.topbar a[href="/app/chat"] .bell-dot').isVisible()), 'teacher: the badge is gone once read');

  console.log('\nThe parent sees the answer without reloading');
  check(await visible(row(p, 'Sog‘ayib keting', false), 15_000), 'parent: the teacher’s answer arrives live');
  check(await visible(sent.locator('.chat-tick.read'), 15_000), 'parent: the tick turns «read»');

  console.log('\nDeleting one’s own message, reporting the other’s');
  await send(p, 'Xato yozildi (TEST)');
  await row(p, 'Xato yozildi (TEST)', true).waitFor();
  await openMenu(p, 'Xato yozildi (TEST)');
  await p.getByRole('menuitem', { name: 'O‘chirish' }).click();
  await p.locator('.modal').getByRole('button', { name: 'Hamma uchun o‘chirish' }).click();
  check(await visible(p.locator('.chat-row.mine .chat-bubble.deleted', { hasText: 'Xabar o‘chirildi' })), 'parent: a message deleted for everyone shows as deleted');
  check(await visible(t.locator('.chat-bubble.deleted', { hasText: 'Xabar o‘chirildi' }), 15_000), 'teacher: sees it deleted too');
  await openMenu(p, 'Sog‘ayib keting');
  await p.getByRole('menuitem', { name: 'Shikoyat qilish' }).click();
  await p.locator('.modal textarea').fill('TEST: shikoyat tekshiruvi');
  await p.locator('.modal').getByRole('button', { name: 'Shikoyat yuborish' }).click();
  check(await visible(p.getByText('Shikoyat yuborildi', { exact: false })), 'parent: the report is confirmed');
  const notes = await getJson(admin, '/api/notifications?limit=20');
  const report = notes.items.find((n: { kind: string }) => n.kind === 'chat.report');
  check(Boolean(report), 'admin: told about the report');
  check(String(report?.body ?? '').includes('Sog‘ayib keting') && !String(report?.body ?? '').includes('Vali bugun kasal'), 'admin: only the reported message, not the conversation', report?.body);
  await admin.goto(`${BASE}/app`);
  await settle(admin);
  check(await visible(admin.locator('a[href="/app/chat-reports"]')), 'admin: «Chat nazorati» in the menu');
  await admin.goto(`${BASE}/app/chat-reports`);
  await settle(admin);
  check(await visible(admin.getByText('Sog‘ayib keting', { exact: false })), 'admin: the reported message is on the page');
  check((await admin.getByText('Vali bugun kasal', { exact: false }).count()) === 0, 'admin: nothing else of the conversation');
  await inspect(admin, 'chat-reports-desktop-light');

  console.log('\nThe platform owner sees it in «Chat moderatsiyasi» and decides');
  const o = await newPage('desktop', 'dark');
  await h.ownerLogin(o);
  await o.goto(`${BASE}/app/chat-moderation`);
  await settle(o);
  check(await visible(o.getByText('Sog‘ayib keting', { exact: false })), 'owner: the report is listed');
  const schoolName = (await getJson(o, '/api/platform/chat/reports')).items[0]?.schoolName as string;
  check(Boolean(schoolName) && (await visible(o.locator('.badge', { hasText: schoolName }))), 'owner: with the school’s name', schoolName);
  await o.getByRole('button', { name: 'Qaror qabul qilish' }).first().click();
  await o.locator('.modal').getByRole('button', { name: 'Shikoyatni rad etish (qoidabuzarlik yo‘q)' }).click();
  check(await visible(o.getByText('Shikoyat rad etildi')), 'owner: the decision is confirmed');
  await inspect(o, 'chat-moderation-desktop-dark');
  check((await getJson(admin, '/api/admin/chat/reports')).openCount === 0, 'admin: no open report left');

  console.log('\nPupils: a classmate, a picture, the class chat — no hidden chats');
  const s = await newPage('mobile', 'dark');
  await firstLogin(s, student.user.login, student.temporaryPassword);
  await s.goto(`${BASE}/app/chat`);
  await settle(s);
  check(await visible(s.locator('.chat-item', { hasText: '7-A sinfi' })), 'pupil: the class chat is there');
  // A pupil's own folder (owner, 2026-12-17): chats among pupils only; the window says the platform owner sees whose.
  await holdLupa(s);
  const sFolder = s.locator('.modal', { hasText: 'Maxfiy papka uchun o‘zingiz kod o‘rnating' });
  check(await visible(sFolder.getByText('faqat sayt egasi ko‘radi', { exact: false })), 'pupil: the magnifier opens their own folder — pupils’ chats only, and it says the platform owner sees whose');
  await s.locator('#pf-new').fill('5172');
  await s.locator('#pf-confirm').fill('5172');
  await sFolder.getByRole('button', { name: 'Kod o‘rnatish va ochish' }).click();
  check(await visible(s.getByText('Maxfiy papka ochiq')), 'pupil: the folder is open');
  await newChat(s);
  check((await contact(s, 'Karimov Ali').innerText()).includes('Sinfdosh (7-A)'), 'pupil: the classmate is offered');
  check(await visible(contact(s, 'Rahimov Anvar Karimovich')), 'pupil: their teacher is offered');
  check((await mention(s, 'Sobirova').count()) === 0, 'pupil: another child’s parent is not offered');
  await contact(s, 'Karimov Ali').click();
  await s.waitForURL(/\/app\/chat\/[0-9a-f-]{36}$/);
  await send(s, 'Salom, Ali! Ertaga futbol?');
  check(await visible(row(s, 'Ertaga futbol', true)), 'pupil: the message is sent');
  const picture = h.file('jadval.png', PNG);
  await s.getByRole('button', { name: 'Fayl biriktirish' }).click();
  const [chooser] = await Promise.all([s.waitForEvent('filechooser'), s.getByRole('menuitem', { name: 'Rasm yoki GIF' }).click()]);
  await chooser.setFiles(picture);
  check(await visible(s.locator('.chat-row.mine .chat-media-img img'), 15_000), 'pupil: the picture is sent and shown');
  await inspect(s, 'chat-pupil-mobile-dark');
  const a = await newPage('desktop', 'light');
  await firstLogin(a, classmate.user.login, classmate.temporaryPassword);
  await a.goto(`${BASE}/app/chat`);
  await settle(a);
  const fromVali = a.locator('.chat-item', { hasText: 'Aliyev Vali' });
  check(await visible(fromVali), 'classmate: Vali’s chat is listed');
  await fromVali.first().click();
  check(await visible(row(a, 'Ertaga futbol', false)), 'classmate: reads the message');
  check(await visible(a.locator('.chat-row:not(.mine) .chat-media-img img')), 'classmate: sees the picture');

  console.log('\nA teacher writes to a pupil; the pupil’s parent reads it — only reads it');
  await t.goto(`${BASE}/app/chat`);
  await settle(t);
  await newChat(t);
  await contact(t, 'Aliyev Vali').click();
  await t.waitForURL(/\/app\/chat\/[0-9a-f-]{36}$/);
  const pupilChat = t.url().split('/').pop()!;
  check(await visible(t.getByText('Bu yozishmani o‘quvchining ota-onasi ko‘ra oladi.')), 'teacher: told that the parents can read it');
  await send(t, 'Vali, vazifani ertagacha topshir.');
  check(await visible(row(t, 'vazifani ertagacha', true)), 'teacher: the message to the pupil is sent');
  const pd = await newPage('desktop', 'light');
  await login(pd, parent.user.login, NEW_PASSWORD);
  await pd.goto(`${BASE}/app/chat`);
  await settle(pd);
  const watched = pd.locator('.chat-item', { hasText: 'Aliyev Vali ↔ Rahimov Anvar Karimovich' });
  check(await visible(watched), 'parent: the child’s chat with the teacher is listed');
  check((await watched.innerText()).includes('faqat ko‘rish'), 'parent: marked read-only');
  await watched.click();
  check(await visible(row(pd, 'vazifani ertagacha')), 'parent: reads the teacher’s message');
  check(await visible(pd.locator('.chat-cant-write', { hasText: 'faqat ko‘rish uchun' })), 'parent: no message box — only reading');
  check((await composer(pd).count()) === 0, 'parent: cannot write there');
  await inspect(pd, 'chat-parent-readonly-desktop-light');
  check((await h.fetchInfo(pd, `/api/chat/conversations/${pupilChat}`)).status === 200, 'parent: the API lets them read it');

  console.log('\nAnother parent cannot');
  const x = await newPage('desktop', 'light');
  await firstLogin(x, stranger.user.login, stranger.temporaryPassword);
  for (const id of [conversationId, pupilChat]) check((await h.fetchInfo(x, `/api/chat/conversations/${id}`)).status === 404, 'another parent: the conversation is not found');
  await x.goto(`${BASE}/app/chat`);
  await settle(x);
  check(await visible(x.getByText('Bu yerda hali suhbat yo‘q', { exact: false })), 'another parent: their own empty list');
  await newChat(x);
  check(await visible(contact(x, 'Rahimova Dilnoza')), 'a parent with no linked child: the administration is offered');
  check((await mention(x, 'Rahimov Anvar').count()) === 0 && (await mention(x, 'Aliyev Vali').count()) === 0, 'a parent with no linked child: not the teacher, not the pupil');

  console.log('\nA group');
  await t.goto(`${BASE}/app/chat`);
  await settle(t);
  await newChat(t);
  await t.locator('.modal').getByRole('tab', { name: 'Guruh' }).click();
  await t.locator('#grp-title').fill('Olimpiada guruhi');
  await contact(t, 'Aliyev Vali').click();
  await contact(t, 'Karimov Ali').click();
  await t.locator('.modal').getByRole('button', { name: 'Guruh yaratish (3 kishi)' }).click();
  await t.waitForURL(/\/app\/chat\/[0-9a-f-]{36}$/);
  check(await visible(t.locator('.chat-system', { hasText: '«Olimpiada guruhi» guruhini yaratdi' })), 'teacher: the group is created');
  await send(t, 'Olimpiada shanba kuni.');
  // Live, without reloading: the classmate's computer shows the list beside the open conversation.
  check(await visible(a.locator('.chat-item', { hasText: 'Olimpiada guruhi' }), 15_000), 'pupil: the new group appears in the list live');

  console.log('\nA pupil’s group with another class: only with the director’s permission');
  await s.goto(`${BASE}/app/chat`);
  await settle(s);
  await newChat(s);
  await s.locator('.modal').getByRole('tab', { name: 'Guruh' }).click();
  await s.locator('#grp-title').fill('Futbol jamoasi');
  await contact(s, 'Karimov Ali').click();
  await contact(s, 'Toshmatov Sardor').click();
  await expecting(s, [409], async () => {
    await s.locator('.modal').getByRole('button', { name: 'Guruh yaratish (3 kishi)' }).click();
    check(await visible(s.locator('.modal').getByRole('button', { name: 'Ruxsat so‘rash' })), 'pupil: another class — «Ruxsat so‘rash» instead of «Guruh yaratish»');
  });
  await s.locator('.modal').getByRole('button', { name: 'Ruxsat so‘rash' }).click();
  check(await visible(s.getByText('So‘rov yuborildi', { exact: false })), 'pupil: the request is sent');
  await admin.goto(`${BASE}/app/chat-reports?tab=requests`);
  await settle(admin);
  const request = admin.locator('.card', { hasText: 'Futbol jamoasi' });
  check(await visible(request), 'director: the request is in «Guruh so‘rovlari»');
  check((await request.innerText()).includes('Toshmatov Sardor (6-B)'), 'director: with the members’ classes', await request.innerText());
  await inspect(admin, 'chat-group-requests-desktop-light');
  await request.getByRole('button', { name: 'Ruxsat berish' }).click();
  check(await visible(admin.getByText('Ruxsat berildi — guruh ochildi')), 'director: permission given, the group is made');
  check(await visible(s.locator('.chat-item', { hasText: 'Futbol jamoasi' }), 15_000), 'pupil: the group appears');

  console.log('\n«Maxfiy papka»: no button anywhere — hold the magnifier for 3 seconds');
  await p.goto(`${BASE}/app/chat`);
  await settle(p);
  check((await p.getByRole('button', { name: /maxfiy/i }).count()) === 0, 'parent: nothing on the screen points to a private folder');
  await holdLupa(p);
  const folder = p.locator('.modal', { hasText: 'Maxfiy papka uchun o‘zingiz kod o‘rnating' });
  check(await visible(folder), 'parent: holding the magnifier opens the password window (first time: make a password)');
  await inspect(p, 'chat-folder-create-mobile-light');
  await p.locator('#pf-new').fill('4826');
  await p.locator('#pf-confirm').fill('4826');
  await folder.getByRole('button', { name: 'Kod o‘rnatish va ochish' }).click();
  check(await visible(p.getByText('Maxfiy papka ochiq')), 'parent: the folder is open');
  await chatItem(p, 'Rahimov Anvar Karimovich').click();
  await p.getByRole('button', { name: 'Suhbat amallari' }).click();
  await p.getByRole('menuitem', { name: 'Maxfiy papkaga qo‘yish' }).click();
  check(await visible(p.getByText('Maxfiy papkaga qo‘yildi')), 'parent: the chat goes into the folder');
  await p.getByRole('button', { name: 'Suhbatlar ro‘yxati' }).click();
  check(await visible(p.getByRole('tab', { name: 'Maxfiy' })), 'parent: the «Maxfiy» folder is there while open');
  await p.locator('.chat-hidden-bar').getByRole('button', { name: 'Yopish' }).click();
  check(await visible(p.getByText('Maxfiy papka yopildi')), 'parent: closed');
  check((await chatItem(p, 'Rahimov Anvar Karimovich').count()) === 0, 'parent: the hidden chat is gone from the list');
  check(
    await p
      .getByRole('tab', { name: 'Maxfiy' })
      .waitFor({ state: 'detached', timeout: 10_000 })
      .then(
        () => true,
        () => false,
      ),
    'parent: and so is the folder',
  );
  await holdLupa(p);
  await p.locator('#pf-pw').fill('4826');
  await p.locator('.modal').getByRole('button', { name: 'Ochish' }).click();
  check(await visible(p.getByRole('tab', { name: 'Maxfiy' })), 'parent: the password opens it again');
  // Open on this device only: the same parent's other session sees no folder.
  const other = await newPage('desktop', 'light');
  await login(other, parent.user.login, NEW_PASSWORD);
  await other.goto(`${BASE}/app/chat`);
  await settle(other);
  check((await other.getByRole('tab', { name: 'Maxfiy' }).count()) === 0 && (await chatItem(other, 'Rahimov Anvar Karimovich').count()) === 0, 'parent’s other device: the folder stays closed there');
  await other.context().close();
  // Taken out of the folder again (the layouts below use this chat).
  await p.getByRole('tab', { name: 'Maxfiy' }).click();
  await chatItem(p, 'Rahimov Anvar Karimovich').click();
  await p.getByRole('button', { name: 'Suhbat amallari' }).click();
  await p.getByRole('menuitem', { name: 'Maxfiy papkadan chiqarish' }).click();
  check(await visible(p.getByText('Oddiy ro‘yxatga qaytarildi')), 'parent: taken out of the folder again');

  console.log('\n«Yangi chat» menu; a new chat inside the folder; after 3 wrong passwords — an open question about one photo');
  // The phone shows one pane at a time: back to the list first.
  await p.getByRole('button', { name: 'Suhbatlar ro‘yxati' }).click();
  await p.getByRole('button', { name: 'Yangi suhbat yoki guruh' }).click();
  const menu = p.locator('.modal', { hasText: 'Yangi shaxsiy chat' });
  check(await visible(menu.getByRole('button', { name: /Yangi maxfiy chat/ })), 'parent: the folder is open — «Yangi maxfiy chat» is in the menu');
  check(await visible(menu.getByRole('button', { name: /O‘qituvchi bilan suhbat/ })), 'parent: «O‘qituvchi bilan suhbat» is in the menu');
  check((await menu.getByRole('button', { name: /Ota-ona bilan aloqa/ }).count()) === 0, 'parent: no «Ota-ona bilan aloqa» for a parent');
  await menu.getByRole('button', { name: /Yangi maxfiy chat/ }).click();
  check((await mention(p, 'Aliyev Vali').count()) === 0, 'parent: never a pupil in «Yangi maxfiy chat»');
  await contact(p, 'Rahimova Dilnoza').click();
  check(await visible(p.getByText('Maxfiy chat ochildi')), 'parent: a private-folder chat with the administration is made');
  await p.getByRole('button', { name: 'Suhbatlar ro‘yxati' }).click();
  await p.getByRole('tab', { name: 'Maxfiy' }).click();
  check(await visible(chatItem(p, 'Rahimova Dilnoza')), 'parent: it is in the open folder («Maxfiy»)');
  await p.locator('.chat-hidden-bar').getByRole('button', { name: 'Yopish' }).click();
  check(await visible(p.getByText('Maxfiy papka yopildi')), 'parent: the folder is closed');
  check(
    await chatItem(p, 'Rahimova Dilnoza')
      .waitFor({ state: 'detached', timeout: 10_000 })
      .then(
        () => true,
        () => false,
      ),
    'parent: the new private chat is out of sight too',
  );
  // A fresh page before the screenshots below (the request tracker keeps one finished /api/chat/delivered open here —
  // the server answered it in 3 ms and the browser reused its connection; TEST_REPORT 49).
  await p.goto(`${BASE}/app/chat`);
  await settle(p);
  await holdLupa(p);
  await expecting(p, [400], async () => {
    for (const n of [1, 2, 3]) {
      await p.locator('#pf-pw').fill(`${1000 + n * 7}`);
      await Promise.all([p.waitForResponse((r) => r.url().includes('/api/chat/hidden/unlock')), p.locator('.modal').getByRole('button', { name: 'Ochish' }).click()]);
    }
  });
  check(await visible(p.getByRole('button', { name: 'Ruxsat beraman' })), 'parent: after the 3rd wrong password — an open question about one photo');
  check((await p.locator('video').count()) === 0, 'parent: no camera before «Ruxsat beraman»');
  await inspect(p, 'chat-security-question-mobile-light');
  await p.getByRole('button', { name: 'Yo‘q' }).click();
  check(await visible(p.locator('#pf-pw')), 'parent: «Yo‘q» — back to the password window, no photo');
  await p.locator('#pf-pw').fill('4826');
  await p.locator('.modal').getByRole('button', { name: 'Ochish' }).click();
  check(await visible(p.getByText('Maxfiy papka ochiq')), 'parent: the right password still opens it');

  console.log('\nA group’s rules and invite link; joining by the link; leaving the page closes the folder');
  await t.goto(`${BASE}/app/chat`);
  await settle(t);
  await chatItem(t, 'Olimpiada guruhi').click();
  await t.locator('.chat-head-who').click();
  const info = t.locator('.modal', { hasText: 'Guruh ruxsatlari' });
  check(await visible(info), 'teacher (owner): the group’s photo, rules and links are in its info');
  await info.getByText('Faqat egasi va administratorlar yozadi', { exact: false }).click();
  check(await visible(t.getByText('Guruh ruxsati saqlandi')), 'teacher: «only the owner and administrators write» is saved');
  await info.getByRole('button', { name: 'Havola yaratish' }).click();
  const linkBox = info.getByRole('textbox', { name: 'Yangi taklif havolasi' });
  await linkBox.waitFor();
  const invite = await linkBox.inputValue();
  check(/\/app\/chat\?join=[A-Za-z0-9_-]{24}$/.test(invite), 'teacher: the invite link is shown once', invite);
  await inspect(t, 'chat-group-info-desktop-dark');
  await t.keyboard.press('Escape');
  check(await visible(t.locator('.chat-system', { hasText: 'faqat egasi va administratorlar yozadi' })), 'teacher: the group is told about the rule');
  await send(t, 'Hammaga omad! 🎉');
  await send(t, '👍');
  check(await visible(t.locator('img.emoji[alt="🎉"]').last()), 'emoji: one look off Apple devices — a Fluent Emoji 3D picture whose text is the emoji');
  check(await visible(t.locator('.chat-jumbo img.emoji[alt="👍"]').last()), 'emoji: a lone emoji is shown big');
  await s.goto(`${BASE}/app/chat`);
  await settle(s);
  await chatItem(s, 'Olimpiada guruhi').click();
  check(await visible(s.getByText('Bu guruhda faqat egasi va administratorlar yozadi')), 'pupil: only administrators write — the reason instead of the message box');
  await x.goto(invite);
  await settle(x);
  const joinX = x.locator('.modal', { hasText: 'Guruhga taklif' });
  check(await visible(joinX.getByText('Olimpiada guruhi')), 'another parent: the link shows the group');
  await expecting(x, [403], async () => {
    await joinX.getByRole('button', { name: 'Qo‘shilish' }).click();
    check(await visible(joinX.getByText('Bu guruhga qo‘shila olmaysiz', { exact: false })), 'another parent: not let in — the chat rules decide, as if the teacher added them');
  });
  await p.goto(invite);
  await settle(p);
  const stillOpen = await p.evaluate(async () => {
    for (let i = 0; i < 10; i++) {
      if (!(await (await fetch('/api/chat/hidden')).json()).open) return false;
      await new Promise((r) => setTimeout(r, 300));
    }
    return true;
  });
  check(stillOpen === false, 'parent: leaving the page closed the private folder');
  await p.locator('.modal', { hasText: 'Guruhga taklif' }).getByRole('button', { name: 'Qo‘shilish' }).click();
  await p.waitForURL(/\/app\/chat\/[0-9a-f-]{36}$/);
  check(await visible(p.locator('.chat-system', { hasText: 'havola orqali guruhga qo‘shildi' })), 'parent: joined by the link');
  await s.goto(`${BASE}/app/chat`);
  await settle(s);
  // Leaving the page closed the pupil's folder: every time — the code again.
  await holdLupa(s);
  await s.locator('#pf-pw').fill('5172');
  await s.locator('.modal').getByRole('button', { name: 'Ochish' }).click();
  check(await visible(s.getByText('Maxfiy papka ochiq')), 'pupil: the code opens the folder again');
  await s.getByRole('button', { name: 'Yangi suhbat yoki guruh' }).click();
  const sMenu = s.locator('.modal', { hasText: 'Yangi shaxsiy chat' });
  check(await visible(sMenu.getByRole('button', { name: /Yangi maxfiy chat.*Faqat o‘quvchilar bilan/ })), 'pupil: «Yangi maxfiy chat» — with pupils only');
  await inspect(s, 'chat-new-menu-mobile-dark');
  await sMenu
    .getByRole('button', { name: /Sinf guruhi/ })
    .first()
    .click();
  await s.waitForURL(/\/app\/chat\/[0-9a-f-]{36}$/);
  check(await visible(s.locator('.chat-head-who', { hasText: '7-A' })), 'pupil: «Sinf guruhi» opens the class chat');
  await o.goto(`${BASE}/app/security`);
  await settle(o);
  check(await visible(o.getByText('Xavfsizlik markazi — maxfiy papka')), 'owner: «Xavfsizlik markazi» is on the security page');
  check(await visible(o.locator('tr', { hasText: parent.user.login }).first()), 'owner: the parent’s wrong folder passwords are there, with the device');
  check((await o.locator('tr', { hasText: 'rozilik berilmadi' }).count()) >= 1, 'owner: «rozilik berilmadi» — no photo was taken');
  check(await visible(o.getByRole('heading', { name: 'O‘quvchilar maxfiy papkalari' })), 'owner: pupils’ folders — whose chats, never the words');
  await inspect(o, 'chat-security-center-desktop-dark');

  console.log('\nLayouts');
  const pm = await newPage('mobile', 'dark');
  await login(pm, parent.user.login, NEW_PASSWORD);
  await pm.goto(`${BASE}/app/chat`);
  await settle(pm);
  await inspect(pm, 'chat-list-mobile-dark');
  await chatItem(pm, 'Rahimov Anvar Karimovich').click();
  await settle(pm);
  check(await visible(pm.getByRole('button', { name: 'Suhbatlar ro‘yxati' })), 'phone: the conversation has a back button');
  check(!(await pm.locator('.chat-list').isVisible()), 'phone: one pane at a time');
  await inspect(pm, 'chat-thread-mobile-dark');
  await pd.goto(`${BASE}/app/chat/${conversationId}`);
  await settle(pd);
  check((await pd.locator('.chat-list').isVisible()) && (await pd.locator('.chat-thread').isVisible()), 'desktop: list and conversation side by side');
  check(!(await pd.getByRole('button', { name: 'Suhbatlar ro‘yxati' }).isVisible()), 'desktop: no back button');
  await inspect(pd, 'chat-desktop-light');

  // The window the person uses: a laptop with the Chrome side panel open (894×495).
  const short = await newPage('desktop', 'light');
  await short.setViewportSize({ width: 894, height: 495 });
  await login(short, teacher.user.login, NEW_PASSWORD);
  await short.goto(`${BASE}/app/chat/${conversationId}`);
  await settle(short);
  const vh = 495;
  const navTop = (await short.locator('.bottomnav').isVisible()) ? ((await short.locator('.bottomnav').boundingBox())?.y ?? vh) : vh;
  const box = await composer(short).boundingBox();
  check(Boolean(box) && box!.y >= 0 && box!.y + box!.height <= navTop + 1, 'short window: the chat’s message box is on screen, above the bottom menu', JSON.stringify({ box, navTop }));
  await inspect(short, 'chat-short-894x495');
} catch (err) {
  h.problems.push(`scenario stopped: ${err instanceof Error ? err.message.split('\n')[0] : err}`);
  console.error(err);
} finally {
  await h.finish('Chat E2E');
}
