import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { auditLogs, chatInvites, chatParticipants, chatSecurityEvents, chatUnlocks, classes, parentLinks, subjects, teachingAssignments, users } from '@m28/core/db/schema.js';
import { resetClassChatSync } from '@m28/core/services/chat.js';
import { purgeSecurityPhotos } from '@m28/core/services/chat-security.js';
import { Client, json, makeApp, ownerClient, PASSWORD, resetData, userClient } from './helpers.js';

/**
 * Chat stage 31b (2026-12-17): «Yangi maxfiy chat» from the open folder; a group's own rules and photo; invite links
 * (whoever joins passes every chat rule, as if the link's maker added them); both age groups in one group only with
 * the administration's permission; the platform owner's «Xavfsizlik markazi» — wrong folder passwords with the device,
 * one photo only after an open «yes», the owner's alone, deleted after 30 days. TEST-ONLY accounts and texts.
 */
let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(async () => {
  await resetData();
  resetClassChatSync();
});

// A 1×1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const FOLDER_PW = '7318';
type Row = { id: string; [k: string]: any };

/** One school: 7-A (ages 2–7), 9-V (8–11) and 1-A. The teacher teaches 7-A and 9-V; teacher2 — no class here. */
async function school() {
  const admin = await userClient(app, 'admin', 'b31-admin', { fullName: 'Karimova Dilnoza' });
  const teacher = await userClient(app, 'teacher', 'b31-teacher', { fullName: 'Rahimov Anvar' });
  const teacher2 = await userClient(app, 'teacher', 'b31-teacher2', { fullName: 'Soliyev Bekzod' });
  const [a7] = await db.insert(classes).values({ name: '7-A', gradeLevel: 7 }).returning();
  const [v9] = await db.insert(classes).values({ name: '9-V', gradeLevel: 9 }).returning();
  const [a1] = await db.insert(classes).values({ name: '1-A', gradeLevel: 1 }).returning();
  const [math] = await db.insert(subjects).values({ name: 'Matematika' }).returning();
  await db.insert(teachingAssignments).values([
    { teacherId: teacher.user.id, classId: a7!.id, subjectId: math!.id },
    { teacherId: teacher.user.id, classId: v9!.id, subjectId: math!.id },
  ]);
  const vali = await userClient(app, 'student', 'b31-vali', { fullName: 'Aliyev Vali', classId: a7!.id });
  const ali = await userClient(app, 'student', 'b31-ali', { fullName: 'Karimov Ali', classId: a7!.id });
  const kamron = await userClient(app, 'student', 'b31-kamron', { fullName: 'Saidov Kamron', classId: a7!.id });
  const aziz = await userClient(app, 'student', 'b31-aziz', { fullName: 'Rasulov Aziz', classId: v9!.id });
  const kamola = await userClient(app, 'student', 'b31-kamola', { fullName: 'Yusupova Kamola', classId: a1!.id });
  const mother = await userClient(app, 'parent', 'b31-mother', { fullName: 'Aliyeva Malika' });
  await db.insert(parentLinks).values({ parentId: mother.user.id, studentId: vali.user.id, via: 'import' });
  return { admin, teacher, teacher2, vali, ali, kamron, aziz, kamola, mother };
}

const list = async (c: Client) => json<{ items: Row[] }>(await c.get('/api/chat/conversations?all=1')).items;
const makeGroup = (c: Client, title: string, memberIds: string[]) => c.post('/api/chat/groups', { title, memberIds });
const say = (c: Client, id: string, text: string) => c.post(`/api/chat/conversations/${id}/messages`, { text });
const sendPhoto = (c: Client, url: string) => c.upload(url, {}, [{ name: 'rasm.png', type: 'image/png', data: PNG }]);
const del = (c: Client, url: string) => c.req('DELETE', url);

describe('chat 31b', () => {
  it('«Yangi maxfiy chat»: only from the open folder; a grown-up never with a pupil', async () => {
    const s = await school();
    expect(json(await s.teacher.client.post('/api/chat/hidden/new', { userId: s.admin.user.id })).error.code).toBe('password_required');
    expect((await s.teacher.client.post('/api/chat/hidden/password', { password: FOLDER_PW, confirm: FOLDER_PW })).statusCode).toBe(200);
    const made = json(await s.teacher.client.post('/api/chat/hidden/new', { userId: s.admin.user.id }));
    expect((await list(s.teacher.client)).find((i) => i.id === made.id)?.hidden).toBe(true);
    // The other person's chat is an ordinary one.
    expect((await list(s.admin.client)).find((i) => i.id === made.id)?.hidden).toBe(false);
    // A grown-up never with a pupil; a pupil needs a folder of their own first (the next test).
    expect((await s.teacher.client.post('/api/chat/hidden/new', { userId: s.vali.user.id })).statusCode).toBe(403);
    expect(json(await s.vali.client.post('/api/chat/hidden/new', { userId: s.ali.user.id })).error.code).toBe('password_required');
    // A closed folder: nothing goes in, and the hidden chat is out of the list.
    await s.teacher.client.post('/api/chat/hidden/lock', {});
    expect(json(await s.teacher.client.post('/api/chat/hidden/new', { userId: s.mother.user.id })).error.code).toBe('chat_locked');
    expect((await list(s.teacher.client)).some((i) => i.id === made.id)).toBe(false);
  });

  it('a group’s own rules: only administrators write when set; members add people when allowed; the photo for its people only', async () => {
    const s = await school();
    const teacher3 = await userClient(app, 'teacher', 'b31-teacher3', { fullName: 'Nazarova Zilola' });
    const g = json(await makeGroup(s.teacher.client, 'Ustozlar xonasi', [s.teacher2.user.id, s.admin.user.id]));
    expect((await s.teacher2.client.patch(`/api/chat/conversations/${g.id}`, { onlyAdmins: true })).statusCode).toBe(403);
    expect((await s.teacher.client.patch(`/api/chat/conversations/${g.id}`, { onlyAdmins: true })).statusCode).toBe(200);
    expect(json(await s.teacher2.client.get(`/api/chat/conversations/${g.id}`))).toMatchObject({ canWrite: false, canAdd: false, settings: { onlyAdmins: true, membersAdd: false } });
    expect(json(await say(s.teacher2.client, g.id, 'Salom')).error.code).toBe('cannot_write');
    expect((await say(s.teacher.client, g.id, 'E’lon: ertaga majlis')).statusCode).toBe(200);
    // Adding people: the owner and administrators — or every member, when the group allows it.
    expect((await s.teacher2.client.post(`/api/chat/conversations/${g.id}/members`, { userIds: [teacher3.user.id] })).statusCode).toBe(403);
    expect((await s.teacher.client.patch(`/api/chat/conversations/${g.id}`, { membersAdd: true })).statusCode).toBe(200);
    expect(json(await s.teacher2.client.post(`/api/chat/conversations/${g.id}/members`, { userIds: [teacher3.user.id] })).added).toBe(1);
    // The photo: set by the owner or administrators; seen by the group's people only.
    const ph = await sendPhoto(s.teacher.client, `/api/chat/conversations/${g.id}/photo`);
    expect(ph.statusCode).toBe(200);
    const photoId = json(ph).photoFileId as string;
    expect((await s.teacher2.client.get(`/api/files/${photoId}`)).statusCode).toBe(200);
    expect((await s.vali.client.get(`/api/files/${photoId}`)).statusCode).toBe(404);
    expect((await sendPhoto(s.teacher2.client, `/api/chat/conversations/${g.id}/photo`)).statusCode).toBe(403);
    expect((await list(teacher3.client)).find((i) => i.id === g.id)?.photoFileId).toBe(photoId);
    expect(json(await del(s.teacher.client, `/api/chat/conversations/${g.id}/photo`)).photoFileId).toBeNull();
    expect((await s.teacher2.client.get(`/api/files/${photoId}`)).statusCode).toBe(404);
  });

  it('invite links: made by the owner or administrators, shown once; joining passes every chat rule; revoked or expired — dead', async () => {
    const s = await school();
    const g = json(await makeGroup(s.teacher.client, 'Matematika to‘garagi', [s.vali.user.id, s.ali.user.id]));
    expect((await s.vali.client.post(`/api/chat/conversations/${g.id}/invites`, { days: 7 })).statusCode).toBe(403);
    expect((await s.teacher.client.post(`/api/chat/conversations/${g.id}/invites`, { days: 3 })).statusCode).toBe(400);
    const inv = json(await s.teacher.client.post(`/api/chat/conversations/${g.id}/invites`, { days: 7 }));
    expect(inv.token).toMatch(/^[A-Za-z0-9_-]{24}$/);
    const listed = json(await s.teacher.client.get(`/api/chat/conversations/${g.id}/invites`)).items as Row[];
    expect(listed[0]).toMatchObject({ active: true, uses: 0, madeBy: 'Rahimov Anvar' });
    expect(JSON.stringify(listed)).not.toContain(inv.token);
    // A pupil of the class the teacher teaches: sees what the link leads to, joins once.
    expect(json(await s.kamron.client.get(`/api/chat/invites/${inv.token}`))).toMatchObject({ title: 'Matematika to‘garagi', membersCount: 3, joined: false });
    expect(json(await s.kamron.client.post(`/api/chat/invites/${inv.token}/join`, {}))).toMatchObject({ id: g.id, joined: true });
    expect(json(await s.kamron.client.post(`/api/chat/invites/${inv.token}/join`, {}))).toMatchObject({ joined: false });
    // The other age group: not without the administration's permission; a 1st-grader (not the teacher's pupil): no.
    expect(json(await s.aziz.client.post(`/api/chat/invites/${inv.token}/join`, {})).error.code).toBe('needs_permission');
    expect((await s.kamola.client.post(`/api/chat/invites/${inv.token}/join`, {})).statusCode).toBe(403);
    expect(json(await s.teacher.client.get(`/api/chat/conversations/${g.id}/invites`)).items[0].uses).toBe(1);
    // Revoked — dead.
    expect((await del(s.teacher.client, `/api/chat/conversations/${g.id}/invites/${inv.id}`)).statusCode).toBe(200);
    expect((await s.mother.client.post(`/api/chat/invites/${inv.token}/join`, {})).statusCode).toBe(404);
    // Expired — dead; a made-up one — dead.
    const inv2 = json(await s.teacher.client.post(`/api/chat/conversations/${g.id}/invites`, { days: 1 }));
    await db
      .update(chatInvites)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(chatInvites.id, inv2.id));
    expect((await s.mother.client.get(`/api/chat/invites/${inv2.token}`)).statusCode).toBe(404);
    expect((await s.mother.client.get('/api/chat/invites/AAAAAAAAAAAAAAAAAAAAAAAA')).statusCode).toBe(404);
    // A fresh one works for the pupil's mother (the teacher may write to her).
    const inv3 = json(await s.teacher.client.post(`/api/chat/conversations/${g.id}/invites`, { days: 30 }));
    expect(json(await s.mother.client.post(`/api/chat/invites/${inv3.token}/join`, {})).joined).toBe(true);
  });

  it('both age groups in one group: only with the administration’s permission — a teacher asks, the director approves', async () => {
    const s = await school();
    const mixed = await makeGroup(s.teacher.client, 'Olimpiada jamoasi', [s.vali.user.id, s.aziz.user.id]);
    expect([mixed.statusCode, json(mixed).error.code]).toEqual([409, 'needs_permission']);
    const req = json(await s.teacher.client.post('/api/chat/group-requests', { title: 'Olimpiada jamoasi', memberIds: [s.vali.user.id, s.aziz.user.id] }));
    expect(req).toMatchObject({ status: 'pending' });
    const ok = json(await s.admin.client.post(`/api/admin/chat/group-requests/${req.id}/decide`, { approve: true }));
    expect(json(await s.teacher.client.get(`/api/chat/conversations/${ok.conversationId}`))).toMatchObject({ myRole: 'owner', membersCount: 3, settings: { approved: true } });
    // The permission stays with the group: another pupil may be added later.
    expect(json(await s.teacher.client.post(`/api/chat/conversations/${ok.conversationId}/members`, { userIds: [s.ali.user.id] })).added).toBe(1);
    // The director makes such a group directly; a 1st-grader never; the administration does not ask.
    expect((await makeGroup(s.admin.client, 'Maktab kengashi', [s.vali.user.id, s.aziz.user.id])).statusCode).toBe(200);
    expect((await makeGroup(s.admin.client, 'Aralash', [s.vali.user.id, s.kamola.user.id])).statusCode).toBe(403);
    expect((await s.admin.client.post('/api/chat/group-requests', { title: 'X', memberIds: [s.vali.user.id, s.aziz.user.id] })).statusCode).toBe(403);
  });

  it('«Xavfsizlik markazi»: wrong passwords with the device; one photo only after «yes», the owner’s alone, gone after 30 days', async () => {
    const s = await school();
    const owner = await ownerClient(app);
    expect((await s.teacher.client.post('/api/chat/hidden/password', { password: FOLDER_PW, confirm: FOLDER_PW })).statusCode).toBe(200);
    await s.teacher.client.post('/api/chat/hidden/lock', {});
    for (const n of [1, 2]) {
      expect(json(await s.teacher.client.post('/api/chat/hidden/unlock', { password: `xato-${n}` })).error.code).toBe('password_wrong');
      expect(json(await s.teacher.client.get('/api/chat/hidden')).photoQuestion).toBe(false);
    }
    // No question — no photo.
    expect(json(await sendPhoto(s.teacher.client, '/api/chat/hidden/security-photo')).error.code).toBe('no_question');
    await s.teacher.client.post('/api/chat/hidden/unlock', { password: 'xato-3' });
    expect(json(await s.teacher.client.get('/api/chat/hidden')).photoQuestion).toBe(true);
    // The same person on another device is not asked there.
    const other = new Client(app);
    expect((await other.post('/api/auth/login', { login: 'b31-teacher', password: PASSWORD })).statusCode).toBe(200);
    expect(json(await other.get('/api/chat/hidden')).photoQuestion).toBe(false);
    // «Ruxsat beraman»: one photo; no more questions.
    expect((await sendPhoto(s.teacher.client, '/api/chat/hidden/security-photo')).statusCode).toBe(200);
    expect(json(await s.teacher.client.get('/api/chat/hidden')).photoQuestion).toBe(false);
    // The owner's list: who, which school's account, the device; the photo — for the owner, each view logged.
    const mine = (json(await owner.client.get('/api/platform/security/chat-events')).items as Row[]).filter((e) => e.userId === s.teacher.user.id);
    expect(mine.map((e) => e.attempt).sort()).toEqual([1, 2, 3]);
    const third = mine.find((e) => e.attempt === 3)!;
    expect(third).toMatchObject({ kind: 'wrong_password', login: 'b31-teacher', fullName: 'Rahimov Anvar', hasPhoto: true });
    expect(third.userAgent).toBeTruthy();
    const pic = await owner.client.get(`/api/platform/security/chat-events/${third.id}/photo`);
    expect([pic.statusCode, pic.headers['content-type']]).toEqual([200, 'image/png']);
    expect(await asPlatform(() => db.$count(auditLogs, eq(auditLogs.action, 'chat.security.photo_view')))).toBe(1);
    // Nobody else: not the school's director, not by the file's id.
    expect((await s.admin.client.get('/api/platform/security/chat-events')).statusCode).toBe(403);
    const [ev] = await asPlatform(() => db.select({ fileId: chatSecurityEvents.photoFileId }).from(chatSecurityEvents).where(eq(chatSecurityEvents.id, third.id)));
    expect((await s.teacher.client.get(`/api/files/${ev!.fileId}`)).statusCode).toBe(404);
    expect((await s.admin.client.get(`/api/files/${ev!.fileId}`)).statusCode).toBe(404);
    // «Ko‘rib chiqildi»: out of the open list.
    expect((await owner.client.post(`/api/platform/security/chat-events/${third.id}/review`, {})).statusCode).toBe(200);
    expect((json(await owner.client.get('/api/platform/security/chat-events')).items as Row[]).some((e) => e.id === third.id)).toBe(false);
    // After 30 days the photo is deleted; the event stays.
    await asPlatform(() =>
      db
        .update(chatSecurityEvents)
        .set({ photoTakenAt: new Date(Date.now() - 31 * 86_400_000) })
        .where(eq(chatSecurityEvents.id, third.id)),
    );
    expect(await purgeSecurityPhotos()).toBe(1);
    expect((await owner.client.get(`/api/platform/security/chat-events/${third.id}/photo`)).statusCode).toBe(404);
    expect((json(await owner.client.get('/api/platform/security/chat-events?status=all')).items as Row[]).find((e) => e.id === third.id)).toMatchObject({ hasPhoto: false });
  });

  it('pupils have a folder too — chats among pupils only; the platform owner sees whose, never the words', async () => {
    const s = await school();
    const owner = await ownerClient(app);
    expect(json(await s.vali.client.get('/api/chat/hidden'))).toMatchObject({ available: true, pupil: true, hasPassword: false });
    expect((await s.vali.client.post('/api/chat/hidden/password', { password: '5172', confirm: '5172' })).statusCode).toBe(200);
    // With a classmate: straight into the folder.
    const made = json(await s.vali.client.post('/api/chat/hidden/new', { userId: s.ali.user.id }));
    expect((await list(s.vali.client)).find((i) => i.id === made.id)?.hidden).toBe(true);
    expect((await s.vali.client.post(`/api/chat/conversations/${made.id}/messages`, { text: 'Ertaga futbol' })).statusCode).toBe(200);
    // With a grown-up: never — neither a new one nor moving one in.
    expect(json(await s.vali.client.post('/api/chat/hidden/new', { userId: s.teacher.user.id })).error.message).toContain('faqat o‘quvchilarning o‘zaro suhbati');
    const withTeacher = json(await s.teacher.client.post('/api/chat/conversations', { userId: s.vali.user.id })).id as string;
    expect(json(await s.vali.client.get(`/api/chat/conversations/${withTeacher}`)).canHide).toBe(false);
    expect((await s.vali.client.put(`/api/chat/conversations/${withTeacher}/state`, { hidden: true })).statusCode).toBe(403);
    // A pupils' group may go in; once a grown-up is in it, it leaves every folder.
    const group = json(await makeGroup(s.vali.client, '7-A futbol', [s.ali.user.id, s.kamron.user.id])).id as string;
    expect(json(await s.vali.client.get(`/api/chat/conversations/${group}`)).canHide).toBe(true);
    expect((await s.vali.client.put(`/api/chat/conversations/${group}/state`, { hidden: true })).statusCode).toBe(200);
    expect((await s.vali.client.post(`/api/chat/conversations/${group}/members`, { userIds: [s.teacher.user.id] })).statusCode).toBe(200);
    expect((await list(s.vali.client)).find((i) => i.id === group)?.hidden).toBe(false);
    expect(json(await s.vali.client.get(`/api/chat/conversations/${group}`)).canHide).toBe(false);
    // The platform owner: whose chats with whom — names only, never a message; every look in the audit log.
    const seen = json(await owner.client.get('/api/platform/security/pupil-folders')).items as Row[];
    const vali = seen.filter((r) => r.pupilId === s.vali.user.id);
    expect(vali).toHaveLength(1);
    expect(vali[0]).toMatchObject({ conversationId: made.id, kind: 'direct', pupilName: 'Aliyev Vali', className: '7-A', others: 'Karimov Ali' });
    expect(JSON.stringify(seen)).not.toContain('Ertaga futbol');
    expect(await asPlatform(() => db.$count(auditLogs, eq(auditLogs.action, 'chat.privacy.pupil_folders_view')))).toBeGreaterThanOrEqual(1);
    // Nobody else: not the school's administration, not a teacher, not the pupil.
    for (const c of [s.admin.client, s.teacher.client, s.vali.client]) expect((await c.get('/api/platform/security/pupil-folders')).statusCode).toBe(403);
    // No camera question for a pupil, even after wrong codes; the lock works the same.
    await s.vali.client.post('/api/chat/hidden/lock', {});
    for (const n of [1, 2, 3]) expect(json(await s.vali.client.post('/api/chat/hidden/unlock', { password: `000${n}` })).error.code).toBe('password_wrong');
    expect(json(await s.vali.client.get('/api/chat/hidden')).photoQuestion).toBe(false);
  });

  it('a 4-digit code cannot be guessed: every 5th wrong one in a row closes the folder, each time for longer', async () => {
    const s = await school();
    await s.teacher.client.post('/api/chat/hidden/password', { password: FOLDER_PW, confirm: FOLDER_PW });
    await s.teacher.client.post('/api/chat/hidden/lock', {});
    const mine = eq(chatUnlocks.userId, s.teacher.user.id);
    const wrong = async () => json(await s.teacher.client.post('/api/chat/hidden/unlock', { password: '0001' })).error;
    const closedFor = async () => {
      const [f] = await asPlatform(() => db.select({ until: chatUnlocks.lockedUntil }).from(chatUnlocks).where(mine));
      return Math.round((f!.until!.getTime() - Date.now()) / 60_000);
    };
    const timePasses = () =>
      asPlatform(() =>
        db
          .update(chatUnlocks)
          .set({ lockedUntil: new Date(Date.now() - 1000) })
          .where(mine),
      );
    for (let n = 1; n < 5; n++) expect(await wrong()).toMatchObject({ code: 'password_wrong' });
    expect(await wrong()).toMatchObject({ code: 'privacy_locked', message: '5 marta noto‘g‘ri kod — maxfiy papka 15 daqiqaga yopildi' });
    expect(await closedFor()).toBe(15);
    await timePasses();
    expect(await wrong()).toMatchObject({ code: 'password_wrong', message: 'Kod noto‘g‘ri — yana 4 ta urinish, keyin papka 1 soatga yopiladi' });
    for (let n = 7; n < 10; n++) await wrong();
    expect(await wrong()).toMatchObject({ code: 'privacy_locked', message: '10 marta noto‘g‘ri kod — maxfiy papka 1 soatga yopildi' });
    expect(await closedFor()).toBe(60);
    // While it is closed, the right code waits too.
    expect(json(await s.teacher.client.post('/api/chat/hidden/unlock', { password: FOLDER_PW })).error.code).toBe('privacy_locked');
    await timePasses();
    // The right code opens it, and the count starts again.
    expect(json(await s.teacher.client.post('/api/chat/hidden/unlock', { password: FOLDER_PW }))).toMatchObject({ open: true });
    const [f] = await asPlatform(() => db.select({ n: chatUnlocks.failedCount }).from(chatUnlocks).where(mine));
    expect(f!.n).toBe(0);
  });

  it('«Yo‘q»: no photo and no second question in that series; the lock and the alerts work the same', async () => {
    const s = await school();
    const owner = await ownerClient(app);
    await s.admin.client.post('/api/chat/hidden/password', { password: FOLDER_PW, confirm: FOLDER_PW });
    await s.admin.client.post('/api/chat/hidden/lock', {});
    for (const n of [1, 2, 3]) await s.admin.client.post('/api/chat/hidden/unlock', { password: `xato-${n}` });
    expect(json(await s.admin.client.get('/api/chat/hidden')).photoQuestion).toBe(true);
    expect((await s.admin.client.post('/api/chat/hidden/security-photo/decline', {})).statusCode).toBe(200);
    expect(json(await s.admin.client.get('/api/chat/hidden')).photoQuestion).toBe(false);
    await s.admin.client.post('/api/chat/hidden/unlock', { password: 'xato-4' });
    expect(json(await s.admin.client.get('/api/chat/hidden')).photoQuestion).toBe(false);
    expect(json(await s.admin.client.post('/api/chat/hidden/unlock', { password: 'xato-5' })).error.code).toBe('privacy_locked');
    const mine = (json(await owner.client.get('/api/platform/security/chat-events')).items as Row[]).filter((e) => e.userId === s.admin.user.id);
    expect(mine.map((e) => `${e.kind}:${e.attempt}`).sort()).toEqual(['locked:5', 'wrong_password:1', 'wrong_password:2', 'wrong_password:3', 'wrong_password:4']);
    expect(mine.find((e) => e.attempt === 3)).toMatchObject({ hasPhoto: false });
    expect(mine.find((e) => e.attempt === 3)?.photoDeclinedAt).toBeTruthy();
    // A pupil: no folder, nothing to answer.
    expect(json(await s.vali.client.get('/api/chat/hidden')).photoQuestion).toBe(false);
    expect((await sendPhoto(s.vali.client, '/api/chat/hidden/security-photo')).statusCode).toBe(409);
  });

  it('search: by name, @username or login (a pupil’s «ID») — only people one may write to', async () => {
    const s = await school();
    const ids = async (q: string) => (json(await s.teacher.client.get(`/api/chat/contacts?q=${encodeURIComponent(q)}`)).items as Row[]).map((c) => c.id);
    expect(await ids('b31-kam')).toContain(s.kamron.user.id);
    expect(await ids('b31-kam')).not.toContain(s.kamola.user.id);
    expect(await ids('Saidov')).toContain(s.kamron.user.id);
  });

  it('only active accounts: a deactivated pupil is not offered, cannot be written to or added', async () => {
    const s = await school();
    await db.update(users).set({ isActive: false }).where(eq(users.id, s.kamron.user.id));
    expect((json(await s.teacher.client.get('/api/chat/contacts')).items as Row[]).map((c) => c.id)).not.toContain(s.kamron.user.id);
    expect((await s.teacher.client.post('/api/chat/conversations', { userId: s.kamron.user.id })).statusCode).toBe(403);
    expect((await makeGroup(s.teacher.client, 'Faol emas', [s.vali.user.id, s.kamron.user.id])).statusCode).toBe(403);
  });

  it('«read» once per new message: a repeated one changes nothing (two open pages must not keep telling each other)', async () => {
    const s = await school();
    const g = json(await makeGroup(s.teacher.client, 'O‘qish belgisi', [s.vali.user.id, s.ali.user.id]));
    await say(s.teacher.client, g.id, 'Salom, sinf!');
    const readAt = async () =>
      (
        await db
          .select({ at: chatParticipants.lastReadAt })
          .from(chatParticipants)
          .where(and(eq(chatParticipants.conversationId, g.id), eq(chatParticipants.userId, s.vali.user.id)))
      )[0]!.at?.getTime();
    expect((await s.vali.client.post(`/api/chat/conversations/${g.id}/read`, {})).statusCode).toBe(200);
    const first = await readAt();
    expect(first).toBeTruthy();
    await new Promise((r) => setTimeout(r, 30));
    expect((await s.vali.client.post(`/api/chat/conversations/${g.id}/read`, {})).statusCode).toBe(200);
    expect(await readAt()).toBe(first);
    // A new message: read again.
    await say(s.teacher.client, g.id, 'Ertaga test');
    await s.vali.client.post(`/api/chat/conversations/${g.id}/read`, {});
    expect(await readAt()).toBeGreaterThan(first!);
  });
});
