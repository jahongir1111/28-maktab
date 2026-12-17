import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, desc, eq, sql } from 'drizzle-orm';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import {
  auditLogs,
  chatBans,
  chatMessages,
  chatParticipants,
  chatUnlocks,
  classes,
  notifications,
  parentLinks,
  studentProfiles,
  subjects,
  teachingAssignments,
  telegramIdentities,
  telegramOutbox,
  users,
} from '@m28/core/db/schema.js';
import { resetClassChatSync } from '@m28/core/services/chat.js';
import { Client, json, makeApp, ownerClient, PASSWORD, resetData, userClient } from './helpers.js';

/**
 * Chat v2 (2026-12-16): pupils in the chat, the parents' read-only view of a pupil's private chat with staff,
 * groups and class chats, replies/reactions/editing/deleting/pinning/search/forwarding, ticks, archive/pin/mute,
 * blocking, «Maxfiy chat» (adults only, a one-time Telegram code), media checked by content, moderation by the
 * school's administration and by the platform owner. TEST-ONLY accounts and texts.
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

// A 1×1 PNG, a 1×1 GIF and the start of a WebM recording (EBML header, doc type «webm») as a browser writes it.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x84]), Buffer.from('webm'), Buffer.alloc(64, 0)]);
// The start of an MP4 video (an «ftyp» box, brand «isom») — a phone's video file.
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom'), Buffer.from([0, 0, 2, 0]), Buffer.from('isomiso2avc1mp41'), Buffer.alloc(64, 0)]);

type Item = { id: string; kind: string; [k: string]: any };
type Msg = { id: string; text: string | null; [k: string]: any };

/**
 * One school: 7-A and 6-B (the 2–7 age group), 9-V (8–11) and 1-A (1st grade). The teacher teaches 7-A, teacher2
 * teaches 6-B. Vali, Ali and Kamron are in 7-A, Sardor in 6-B, Aziz in 9-V, Kamola in 1-A.
 */
async function school() {
  const admin = await userClient(app, 'admin', 'v2-admin', { fullName: 'Karimova Dilnoza' });
  const teacher = await userClient(app, 'teacher', 'v2-teacher', { fullName: 'Rahimov Anvar' });
  const teacher2 = await userClient(app, 'teacher', 'v2-teacher2', { fullName: 'Soliyev Bekzod' });
  const [a7] = await db.insert(classes).values({ name: '7-A', gradeLevel: 7 }).returning();
  const [b9] = await db.insert(classes).values({ name: '6-B', gradeLevel: 6 }).returning();
  const [v9] = await db.insert(classes).values({ name: '9-V', gradeLevel: 9 }).returning();
  const [a1] = await db.insert(classes).values({ name: '1-A', gradeLevel: 1 }).returning();
  const [math] = await db.insert(subjects).values({ name: 'Matematika' }).returning();
  await db.insert(teachingAssignments).values({ teacherId: teacher.user.id, classId: a7!.id, subjectId: math!.id });
  await db.insert(teachingAssignments).values({ teacherId: teacher2.user.id, classId: b9!.id, subjectId: math!.id });
  const vali = await userClient(app, 'student', 'v2-vali', { fullName: 'Aliyev Vali', classId: a7!.id });
  const ali = await userClient(app, 'student', 'v2-ali', { fullName: 'Karimov Ali', classId: a7!.id });
  const kamron = await userClient(app, 'student', 'v2-kamron', { fullName: 'Saidov Kamron', classId: a7!.id });
  const sardor = await userClient(app, 'student', 'v2-sardor', { fullName: 'Toshmatov Sardor', classId: b9!.id });
  const aziz = await userClient(app, 'student', 'v2-aziz', { fullName: 'Rasulov Aziz', classId: v9!.id });
  const kamola = await userClient(app, 'student', 'v2-kamola', { fullName: 'Yusupova Kamola', classId: a1!.id });
  const mother = await userClient(app, 'parent', 'v2-mother', { fullName: 'Aliyeva Malika' });
  const other = await userClient(app, 'parent', 'v2-other', { fullName: 'Toshmatova Nigora' });
  await db.insert(parentLinks).values({ parentId: mother.user.id, studentId: vali.user.id, via: 'import' });
  await db.insert(parentLinks).values({ parentId: other.user.id, studentId: sardor.user.id, via: 'import' });
  return { admin, teacher, teacher2, vali, ali, kamron, sardor, aziz, kamola, mother, other, a7: a7!, b9: b9!, v9: v9!, a1: a1! };
}

const start = (c: Client, userId: string) => c.post('/api/chat/conversations', { userId });
const say = (c: Client, id: string, text: string, replyToId?: string) => c.post(`/api/chat/conversations/${id}/messages`, { text, replyToId });
const thread = async (c: Client, id: string) => json(await c.get(`/api/chat/conversations/${id}`));
const list = async (c: Client) => json<{ items: Item[]; unread: number; hiddenOpen: boolean }>(await c.get('/api/chat/conversations?all=1'));
const find = async (c: Client, id: string) => (await list(c)).items.find((i) => i.id === id);
const linkTelegram = (userId: string, n: number) => db.insert(telegramIdentities).values({ userId, telegramUserId: n, chatId: n, telegramUsername: `test_only_${n}` });

describe('chat v2', () => {
  it('pupils write to the pupils of their school, their own parents, their teachers and the administration — nobody else', async () => {
    const s = await school();
    const contacts = json(await s.vali.client.get('/api/chat/contacts')).items as { id: string; about: string }[];
    const about = (id: string) => contacts.find((c) => c.id === id)?.about;
    // Classmates first.
    expect(contacts[0]?.id).toBe(s.ali.user.id);
    expect(about(s.ali.user.id)).toBe('Sinfdosh (7-A)');
    expect(about(s.sardor.user.id)).toBe('O‘quvchi (6-B)');
    expect(about(s.teacher.user.id)).toBe('Ustoz — Matematika');
    expect(about(s.mother.user.id)).toBe('Ota-onangiz');
    expect(about(s.admin.user.id)).toBe('Ma’muriyat');
    // Another class's teacher, another child's parent, a pupil of 8–11 and a 1st-grader: not offered.
    for (const id of [s.teacher2.user.id, s.other.user.id, s.aziz.user.id, s.kamola.user.id]) expect(about(id)).toBeUndefined();

    for (const id of [s.ali.user.id, s.sardor.user.id, s.teacher.user.id, s.mother.user.id, s.admin.user.id]) expect((await start(s.vali.client, id)).statusCode).toBe(200);
    for (const id of [s.teacher2.user.id, s.other.user.id, s.aziz.user.id, s.kamola.user.id]) expect((await start(s.vali.client, id)).statusCode).toBe(403);
    // The other way round: a teacher of another class, another child's parent.
    expect((await start(s.teacher2.client, s.vali.user.id)).statusCode).toBe(403);
    expect((await start(s.other.client, s.vali.user.id)).statusCode).toBe(403);

    const { id } = json(await start(s.vali.client, s.ali.user.id));
    expect((await say(s.vali.client, id, 'Salom, Ali! Ertaga futbol?')).statusCode).toBe(200);
    expect((await thread(s.ali.client, id)).messages.map((m: Msg) => m.text)).toEqual(['Salom, Ali! Ertaga futbol?']);
    expect((await s.sardor.client.get(`/api/chat/conversations/${id}`)).statusCode).toBe(404);
    // The platform owner has no chat of a school.
    const owner = await ownerClient(app);
    expect((await owner.client.get('/api/chat/conversations')).statusCode).toBeGreaterThanOrEqual(400);
    // The old list (no all=1) still has private conversations only — older apps keep working.
    expect(json(await s.vali.client.get('/api/chat/conversations')).items.every((i: Item) => i.kind === 'direct')).toBe(true);
  });

  it('a parent reads — only reads — their child’s private chat with staff, and both sides are told so', async () => {
    const s = await school();
    const { id } = json(await start(s.teacher.client, s.vali.user.id));
    await say(s.teacher.client, id, 'Vali, uy vazifangni topshir.');
    await say(s.vali.client, id, 'Xo‘p, ustoz.');
    for (const c of [s.teacher.client, s.vali.client]) {
      expect(await thread(c, id)).toMatchObject({ watchedByParents: true, notice: 'Bu yozishmani o‘quvchining ota-onasi ko‘ra oladi.', canHide: false });
      expect(await find(c, id)).toMatchObject({ watchedByParents: true });
    }
    expect(await find(s.mother.client, id)).toMatchObject({ readOnly: true, watchedByParents: true, title: 'Aliyev Vali ↔ Rahimov Anvar' });
    const t = await thread(s.mother.client, id);
    expect(t).toMatchObject({ readOnly: true, canWrite: false });
    expect(t.messages.map((m: Msg) => [m.sender.fullName, m.text])).toEqual([
      ['Rahimov Anvar', 'Vali, uy vazifangni topshir.'],
      ['Aliyev Vali', 'Xo‘p, ustoz.'],
    ]);
    expect((await say(s.mother.client, id, 'Salom')).statusCode).toBe(403);
    expect((await s.mother.client.put(`/api/chat/messages/${t.messages[0].id}/reaction`, { emoji: '👍' })).statusCode).toBe(403);
    // Reading leaves no trace for the others.
    expect((await s.mother.client.post(`/api/chat/conversations/${id}/read`)).statusCode).toBe(200);
    // Another parent: nothing. The child's chats with other pupils: not the parents' to read.
    expect((await s.other.client.get(`/api/chat/conversations/${id}`)).statusCode).toBe(404);
    const peers = json(await start(s.vali.client, s.ali.user.id)).id as string;
    await say(s.vali.client, peers, 'Salom');
    expect((await s.mother.client.get(`/api/chat/conversations/${peers}`)).statusCode).toBe(404);
    expect(await find(s.mother.client, peers)).toBeUndefined();
    // A chat with a pupil can never be hidden.
    await linkTelegram(s.teacher.user.id, 7_700_001);
    expect((await s.teacher.client.put(`/api/chat/conversations/${id}/state`, { hidden: true })).statusCode).toBe(403);
  });

  it('groups: owner and administrators manage; teacher + one pupil is no group; the class chat follows the class', async () => {
    const s = await school();
    // A member of staff and one pupil: that is a private chat (open to the parents), not a group.
    const pair = await s.teacher.client.post('/api/chat/groups', { title: 'Maxsus', memberIds: [s.vali.user.id] });
    expect([pair.statusCode, json(pair).error.code]).toEqual([400, 'use_direct_chat']);
    // Only people the creator may write to.
    expect((await s.teacher.client.post('/api/chat/groups', { title: 'Olimpiada', memberIds: [s.vali.user.id, s.sardor.user.id] })).statusCode).toBe(403);
    const g = json(await s.teacher.client.post('/api/chat/groups', { title: 'Matematika to‘garagi', about: 'Olimpiadaga tayyorlov', memberIds: [s.vali.user.id, s.ali.user.id] }));
    expect((await say(s.vali.client, g.id, 'Qachon boshlaymiz?')).statusCode).toBe(200);
    const t = await thread(s.ali.client, g.id);
    expect(t).toMatchObject({ kind: 'group', title: 'Matematika to‘garagi', membersCount: 3, myRole: 'member', canManage: false, canHide: false });
    expect(t.messages.map((m: Msg) => [m.kind, m.text])).toEqual([
      ['system', 'Rahimov Anvar «Matematika to‘garagi» guruhini yaratdi'],
      ['text', 'Qachon boshlaymiz?'],
    ]);
    expect((await s.ali.client.patch(`/api/chat/conversations/${g.id}`, { title: 'Boshqa' })).statusCode).toBe(403);
    expect((await s.teacher.client.put(`/api/chat/conversations/${g.id}/members/${s.ali.user.id}/role`, { role: 'admin' })).statusCode).toBe(200);
    expect((await s.ali.client.patch(`/api/chat/conversations/${g.id}`, { title: 'To‘garak' })).statusCode).toBe(200);
    expect((await thread(s.vali.client, g.id)).title).toBe('To‘garak');
    // Vali leaves: only the teacher and one pupil would be left — the group stops taking messages.
    expect((await s.vali.client.del(`/api/chat/conversations/${g.id}/members/${s.vali.user.id}`)).statusCode).toBe(200);
    expect((await s.vali.client.get(`/api/chat/conversations/${g.id}`)).statusCode).toBe(404);
    const left = await thread(s.teacher.client, g.id);
    expect(left.canWrite).toBe(false);
    expect(left.cantWriteReason).toContain('shaxsiy suhbatda');
    expect((await say(s.ali.client, g.id, 'Salom')).statusCode).toBe(403);
    // Three again: messages again.
    expect((await s.ali.client.post(`/api/chat/conversations/${g.id}/members`, { userIds: [s.vali.user.id] })).statusCode).toBe(200);
    expect((await say(s.ali.client, g.id, 'Qaytib keldingmi?')).statusCode).toBe(200);

    // The class chat: the class's pupils and its teachers, made on first use and kept in step with the class.
    const cv = (await list(s.vali.client)).items.find((i) => i.kind === 'class')!;
    expect(cv).toMatchObject({ title: '7-A sinfi' });
    expect((await list(s.teacher.client)).items.find((i) => i.kind === 'class')?.id).toBe(cv.id);
    expect((await list(s.sardor.client)).items.find((i) => i.id === cv.id)).toBeUndefined();
    expect((await s.sardor.client.get(`/api/chat/conversations/${cv.id}`)).statusCode).toBe(404);
    // Sardor moves to 7-A: in its chat at once, out of 6-B's.
    await db.update(studentProfiles).set({ classId: s.a7.id }).where(eq(studentProfiles.userId, s.sardor.user.id));
    const mine = (await list(s.sardor.client)).items.filter((i) => i.kind === 'class');
    expect(mine.map((i) => i.title)).toEqual(['7-A sinfi']);
    expect((await say(s.sardor.client, cv.id, 'Salom, sinfdoshlar!')).statusCode).toBe(200);
    expect((await thread(s.ali.client, cv.id)).messages.at(-1)).toMatchObject({ text: 'Salom, sinfdoshlar!', sender: { fullName: 'Toshmatov Sardor' } });
    // The school decides who is in a class chat; it is never hidden.
    expect((await s.teacher.client.post(`/api/chat/conversations/${cv.id}/members`, { userIds: [s.ali.user.id] })).statusCode).toBe(400);
    await linkTelegram(s.teacher.user.id, 7_700_002);
    expect((await s.teacher.client.put(`/api/chat/conversations/${cv.id}/state`, { hidden: true })).statusCode).toBe(403);
  });

  it('replies, reactions, editing, deleting for me or for all, pinning, search, forwarding, ticks, archive and pin', async () => {
    const s = await school();
    const { id } = json(await start(s.vali.client, s.ali.user.id));
    const q = json(await say(s.vali.client, id, 'Matematikadan uy vazifasi qaysi?'));
    const a = json(await say(s.ali.client, id, '45-mashq, 3-bet', q.id));
    // Ticks: sent → delivered (Vali's page has it) → read.
    const status = async () => (await find(s.ali.client, id))!.lastMessage.status;
    expect(await status()).toBe('sent');
    expect((await s.vali.client.post('/api/chat/delivered')).statusCode).toBe(200);
    expect(await status()).toBe('delivered');
    expect((await s.vali.client.post(`/api/chat/conversations/${id}/read`)).statusCode).toBe(200);
    expect(await status()).toBe('read');

    // Reactions: one per person, from the fixed set.
    expect((await s.vali.client.put(`/api/chat/messages/${a.id}/reaction`, { emoji: '👍' })).statusCode).toBe(200);
    expect((await s.ali.client.put(`/api/chat/messages/${a.id}/reaction`, { emoji: '👍' })).statusCode).toBe(200);
    expect((await s.vali.client.put(`/api/chat/messages/${a.id}/reaction`, { emoji: '🍕' })).statusCode).toBe(400);
    let t = await thread(s.vali.client, id);
    expect(t.messages.find((m: Msg) => m.id === a.id)).toMatchObject({ reactions: [{ emoji: '👍', count: 2, mine: true }], replyTo: { id: q.id, text: 'Matematikadan uy vazifasi qaysi?' } });
    // The same one again takes it back.
    await s.vali.client.put(`/api/chat/messages/${a.id}/reaction`, { emoji: '👍' });
    expect((await thread(s.vali.client, id)).messages.find((m: Msg) => m.id === a.id).reactions).toEqual([{ emoji: '👍', count: 1, mine: false }]);

    // Editing: own messages, the earlier wording kept for a report's review.
    expect((await s.vali.client.patch(`/api/chat/messages/${a.id}`, { text: 'Boshqa' })).statusCode).toBe(403);
    expect((await s.ali.client.patch(`/api/chat/messages/${a.id}`, { text: '45- va 46-mashq, 3-bet' })).statusCode).toBe(200);
    t = await thread(s.vali.client, id);
    expect(t.messages.find((m: Msg) => m.id === a.id)).toMatchObject({ text: '45- va 46-mashq, 3-bet', edited: true });
    const [row] = await db.select({ h: chatMessages.editHistory }).from(chatMessages).where(eq(chatMessages.id, a.id));
    expect(row!.h?.map((x) => x.body)).toEqual(['45-mashq, 3-bet']);

    // Pinning, search.
    expect((await s.vali.client.put(`/api/chat/conversations/${id}/pin`, { messageId: a.id })).statusCode).toBe(200);
    expect((await thread(s.ali.client, id)).pinnedMessage).toMatchObject({ id: a.id, text: '45- va 46-mashq, 3-bet' });
    const found = json(await s.vali.client.get('/api/chat/search?q=mashq')).items;
    expect(found.map((x: { id: string; conversationTitle: string }) => [x.id, x.conversationTitle])).toEqual([[a.id, 'Karimov Ali']]);
    expect(json(await s.sardor.client.get('/api/chat/search?q=mashq')).items).toEqual([]);

    // Forwarding: «Karimov Ali» stays as the author.
    const g = json(await s.vali.client.post('/api/chat/groups', { title: 'Sinf do‘stlari', memberIds: [s.kamron.user.id, s.ali.user.id] }));
    expect(json(await s.vali.client.post(`/api/chat/messages/${a.id}/forward`, { conversationIds: [g.id] }))).toEqual({ sent: 1 });
    expect((await thread(s.kamron.client, g.id)).messages.at(-1)).toMatchObject({ text: '45- va 46-mashq, 3-bet', forwardedFrom: 'Karimov Ali', sender: { fullName: 'Aliyev Vali' } });

    // Deleting: for me (only my view), for all (the sender, within 15 minutes).
    expect((await s.vali.client.del(`/api/chat/messages/${a.id}?for=me`)).statusCode).toBe(200);
    expect((await thread(s.vali.client, id)).messages.some((m: Msg) => m.id === a.id)).toBe(false);
    expect((await thread(s.ali.client, id)).messages.some((m: Msg) => m.id === a.id)).toBe(true);
    expect((await s.vali.client.del(`/api/chat/messages/${q.id}?for=all`)).statusCode).toBe(200);
    expect((await thread(s.ali.client, id)).messages.find((m: Msg) => m.id === q.id)).toMatchObject({ deleted: true, text: null });

    // Archive and pin (for oneself); a new message brings an archived chat back.
    expect((await s.vali.client.put(`/api/chat/conversations/${id}/state`, { pinned: true, archived: true })).statusCode).toBe(200);
    expect(await find(s.vali.client, id)).toMatchObject({ pinned: true, archived: true });
    expect(await find(s.ali.client, id)).toMatchObject({ pinned: false, archived: false });
    await say(s.ali.client, id, 'Ertaga ko‘rishamiz');
    expect(await find(s.vali.client, id)).toMatchObject({ archived: false });
  });

  it('blocking stops messages both ways and takes the person out of the contacts; unblocking brings it back', async () => {
    const s = await school();
    const { id } = json(await start(s.vali.client, s.sardor.user.id));
    expect((await s.vali.client.put(`/api/chat/blocks/${s.sardor.user.id}`)).statusCode).toBe(200);
    expect(json(await s.vali.client.get('/api/chat/blocks')).items.map((b: { id: string }) => b.id)).toEqual([s.sardor.user.id]);
    expect((await say(s.vali.client, id, 'Salom')).statusCode).toBe(403);
    expect((await say(s.sardor.client, id, 'Salom')).statusCode).toBe(403);
    expect((await thread(s.vali.client, id)).cantWriteReason).toBe('Siz bu foydalanuvchini bloklagansiz');
    expect((await thread(s.sardor.client, id)).cantWriteReason).toBe('Bu foydalanuvchiga yozib bo‘lmaydi');
    expect(json(await s.vali.client.get('/api/chat/contacts')).items.some((c: { id: string }) => c.id === s.sardor.user.id)).toBe(false);
    // Nor can he be put into a group with Vali.
    expect((await s.sardor.client.post('/api/chat/groups', { title: 'Futbol', memberIds: [s.vali.user.id, s.ali.user.id] })).statusCode).toBe(403);
    expect((await s.vali.client.del(`/api/chat/blocks/${s.sardor.user.id}`)).statusCode).toBe(200);
    expect((await say(s.sardor.client, id, 'Kechirasan')).statusCode).toBe(200);
  });

  it('a profile: a unique @username, a short bio and a photo the school’s people see', async () => {
    const s = await school();
    expect(json(await s.vali.client.put('/api/chat/profile', { username: '@Vali_07', bio: 'Futbol va matematika' }))).toMatchObject({ username: 'vali_07', bio: 'Futbol va matematika' });
    expect(json(await s.ali.client.put('/api/chat/profile', { username: 'vali_07' })).error.code).toBe('username_taken');
    expect(json(await s.ali.client.put('/api/chat/profile', { username: 'a!' })).error.code).toBe('username_invalid');
    expect(json(await s.ali.client.get('/api/chat/contacts?q=@vali')).items.map((c: { id: string }) => c.id)).toEqual([s.vali.user.id]);
    const card = json(await s.ali.client.get(`/api/chat/users/${s.vali.user.id}`));
    expect(card).toMatchObject({ fullName: 'Aliyev Vali', username: 'vali_07', className: '7-A', canMessage: true });
    expect(json(await s.teacher2.client.get(`/api/chat/users/${s.vali.user.id}`))).toMatchObject({ canMessage: false });

    const av = await s.vali.client.upload('/api/chat/profile/avatar', {}, [{ name: 'men.png', type: 'image/png', data: PNG }]);
    expect(av.statusCode).toBe(200);
    const avatarId = json(av).avatarFileId as string;
    expect((await s.teacher2.client.get(`/api/files/${avatarId}`)).statusCode).toBe(200);
    expect(json(await s.vali.client.upload('/api/chat/profile/avatar', {}, [{ name: 'g.gif', data: GIF }])).error.code).toBe('file_type');
    // A new photo replaces the old one (the old file is gone).
    const again = json(await s.vali.client.upload('/api/chat/profile/avatar', {}, [{ name: 'men2.png', data: PNG }]));
    expect(again.avatarFileId).not.toBe(avatarId);
    expect((await s.teacher2.client.get(`/api/files/${avatarId}`)).statusCode).toBe(404);
  });

  it('pictures, GIFs, voice messages and files are checked by their content; only the conversation’s people open them', async () => {
    const s = await school();
    const { id } = json(await start(s.vali.client, s.ali.user.id));
    const up = (c: Client, kind: string, name: string, data: Buffer, extra: Record<string, string> = {}) => c.upload(`/api/chat/conversations/${id}/media`, { kind, ...extra }, [{ name, data }]);
    expect((await up(s.vali.client, 'image', 'jadval.png', PNG, { caption: 'Mana jadval' })).statusCode).toBe(200);
    expect((await up(s.vali.client, 'image', 'kulgi.gif', GIF)).statusCode).toBe(200);
    expect((await up(s.vali.client, 'voice', 'ovoz.webm', WEBM, { durationSec: '3' })).statusCode).toBe(200);
    expect((await up(s.vali.client, 'video', 'gol.mp4', MP4, { caption: 'Bugungi gol', durationSec: '12.4' })).statusCode).toBe(200);
    expect((await up(s.vali.client, 'video_note', 'men.webm', WEBM, { durationSec: '7' })).statusCode).toBe(200);
    // A round video longer than 90 seconds, a caption on a voice message: refused.
    expect((await up(s.vali.client, 'video_note', 'uzun.webm', WEBM, { durationSec: '120' })).statusCode).toBe(400);
    expect((await up(s.vali.client, 'voice', 'ovoz.webm', WEBM, { caption: 'izoh' })).statusCode).toBe(400);
    // A script dressed up as a picture, a «voice message» that is not audio: refused.
    const fake = await up(s.vali.client, 'image', 'rasm.png', Buffer.from('<script>alert(1)</script>'));
    expect([fake.statusCode, json(fake).error.code]).toEqual([400, 'file_type']);
    expect(json(await up(s.vali.client, 'voice', 'ovoz.webm', PNG)).error.code).toBe('file_type');

    const [p, g, v, vid, note] = (await thread(s.ali.client, id)).messages as Msg[];
    expect(p).toMatchObject({ kind: 'image', text: 'Mana jadval', file: { mime: 'image/png' } });
    expect(g).toMatchObject({ kind: 'image', file: { mime: 'image/gif' } });
    expect(v).toMatchObject({ kind: 'voice', durationSec: 3, file: { mime: 'audio/webm' } });
    expect(vid).toMatchObject({ kind: 'video', text: 'Bugungi gol', durationSec: 12, file: { mime: 'video/mp4' } });
    expect(note).toMatchObject({ kind: 'video_note', durationSec: 7, file: { mime: 'video/webm' } });
    expect((await find(s.ali.client, id))!.lastMessage.text).toBe('⏺ Dumaloq video');
    // Forwarding a video shares the same file (it is not copied).
    const g2 = json(await s.vali.client.post('/api/chat/groups', { title: 'Futbol', memberIds: [s.ali.user.id, s.kamron.user.id] }));
    expect(json(await s.vali.client.post(`/api/chat/messages/${vid!.id}/forward`, { conversationIds: [g2.id] }))).toEqual({ sent: 1 });
    expect((await thread(s.kamron.client, g2.id)).messages.at(-1)).toMatchObject({ kind: 'video', file: { id: vid!.file.id }, forwardedFrom: 'Aliyev Vali' });
    expect((await s.kamron.client.get(`/api/files/${vid!.file.id}`)).statusCode).toBe(200);
    // The conversation's two people open the files; nobody else (not even the administration) does.
    const res = await s.ali.client.get(`/api/files/${p!.file.id}`);
    expect([res.statusCode, res.headers['content-type']]).toEqual([200, 'image/png']);
    for (const c of [s.sardor.client, s.teacher.client, s.admin.client]) expect((await c.get(`/api/files/${p!.file.id}`)).statusCode).toBe(404);
    // A message deleted for everyone closes its file.
    expect((await s.vali.client.del(`/api/chat/messages/${p!.id}?for=all`)).statusCode).toBe(200);
    expect((await s.ali.client.get(`/api/files/${p!.file.id}`)).statusCode).toBe(404);
  });

  it('«Maxfiy papka»: its own password (made once, typed twice); hidden chats only while it is open; adults only', async () => {
    const s = await school();
    const { id } = json(await start(s.mother.client, s.teacher.user.id));
    await say(s.mother.client, id, 'Maxfiy savol (TEST-ONLY)');
    const state = async (c: Client) => json(await c.get('/api/chat/hidden'));
    expect(await state(s.mother.client)).toMatchObject({ available: true, hasPassword: false, open: false, count: null });
    // Without a password (and an open folder) nothing goes into it.
    expect(json(await s.mother.client.put(`/api/chat/conversations/${id}/state`, { hidden: true })).error.code).toBe('password_required');
    // Making the password: typed twice, not an obvious one.
    const make = (password: string, confirm = password) => s.mother.client.post('/api/chat/hidden/password', { password, confirm });
    expect(json(await make('4826', '4827')).error.code).toBe('password_mismatch');
    expect(json(await make('1234')).error.code).toBe('password_weak');
    expect(json(await make('abc')).error.code).toBe('password_invalid');
    // Digits only (4–8), and not one in a row.
    expect(json(await make('482A')).error.code).toBe('password_invalid');
    expect(json(await make('482613579')).error.code).toBe('password_invalid');
    expect(json(await make('9876')).error.code).toBe('password_weak');
    expect(json(await make('7890')).error.code).toBe('password_weak');
    expect(json(await make('4826'))).toMatchObject({ hasPassword: true, open: true, count: 0 });
    expect(json(await make('5937')).error.code).toBe('password_exists');
    // Only the hash is kept.
    const [f] = await db.select().from(chatUnlocks).where(eq(chatUnlocks.userId, s.mother.user.id));
    expect(f!.passwordHash).toMatch(/^scrypt\$/);
    expect(f!.passwordHash).not.toContain('4826');
    // Open: the chat goes into the folder.
    expect((await s.mother.client.put(`/api/chat/conversations/${id}/state`, { hidden: true })).statusCode).toBe(200);
    expect(await find(s.mother.client, id)).toMatchObject({ hidden: true });
    expect((await state(s.mother.client)).count).toBe(1);
    // Closed: out of the list, search and the badge; the chat itself answers «locked»; the other side sees it as usual.
    expect((await s.mother.client.post('/api/chat/hidden/lock')).statusCode).toBe(200);
    expect(await state(s.mother.client)).toMatchObject({ open: false, count: null });
    expect(await find(s.mother.client, id)).toBeUndefined();
    expect(json(await s.mother.client.get('/api/chat/search?q=Maxfiy')).items).toEqual([]);
    const locked = await s.mother.client.get(`/api/chat/conversations/${id}`);
    expect([locked.statusCode, json(locked).error.code]).toEqual([423, 'chat_locked']);
    expect(await find(s.teacher.client, id)).toBeDefined();
    await db.update(chatParticipants).set({ lastReadAt: sql`now() - interval '1 hour'`, notifiedAt: null }).where(eq(chatParticipants.userId, s.mother.user.id));
    await say(s.teacher.client, id, 'Javob (TEST-ONLY)');
    expect(await db.$count(notifications, and(eq(notifications.userId, s.mother.user.id), eq(notifications.kind, 'chat.message')))).toBe(0);
    expect(json(await s.mother.client.get('/api/chat/unread')).unread).toBe(0);
    // The password opens it again.
    expect(json(await s.mother.client.post('/api/chat/hidden/unlock', { password: '4826' }))).toMatchObject({ open: true, count: 1 });
    expect((await thread(s.mother.client, id)).messages.map((m: Msg) => m.text)).toEqual(['Maxfiy savol (TEST-ONLY)', 'Javob (TEST-ONLY)']);
    // Its auto-lock is the person's setting.
    expect(json(await s.mother.client.put('/api/chat/settings', { autoLockMin: 5 }))).toMatchObject({ autoLockMin: 5 });
    expect(json(await s.mother.client.put('/api/chat/settings', { autoLockMin: 7 })).error).toBeDefined();
    await s.mother.client.post('/api/chat/hidden/lock');
    const opened = json(await s.mother.client.post('/api/chat/hidden/unlock', { password: '4826' }));
    expect(new Date(opened.until).getTime() - Date.now()).toBeLessThanOrEqual(5 * 60_000 + 2_000);
    // Open on this device only: the same parent signed in elsewhere sees it closed; opening it there closes it here.
    const phone = new Client(app);
    expect((await phone.post('/api/auth/login', { login: 'v2-mother', password: PASSWORD })).statusCode).toBe(200);
    expect(json(await phone.get('/api/chat/hidden'))).toMatchObject({ hasPassword: true, open: false });
    expect(await find(phone, id)).toBeUndefined();
    expect((await phone.get(`/api/chat/conversations/${id}`)).statusCode).toBe(423);
    expect(json(await phone.post('/api/chat/hidden/unlock', { password: '4826' }))).toMatchObject({ open: true });
    expect(await find(phone, id)).toMatchObject({ hidden: true });
    expect(json(await s.mother.client.get('/api/chat/hidden'))).toMatchObject({ open: false });
    expect((await s.mother.client.get(`/api/chat/conversations/${id}`)).statusCode).toBe(423);
    // Pupils have no folder; a chat with a pupil never goes into one; a class chat neither.
    expect(await state(s.vali.client)).toMatchObject({ available: false });
    expect((await s.vali.client.post('/api/chat/hidden/password', { password: '4826', confirm: '4826' })).statusCode).toBe(403);
    const withPupil = json(await start(s.teacher.client, s.vali.user.id)).id as string;
    await s.teacher.client.post('/api/chat/hidden/password', { password: '7391', confirm: '7391' });
    expect((await s.teacher.client.put(`/api/chat/conversations/${withPupil}/state`, { hidden: true })).statusCode).toBe(403);
    expect(await db.$count(auditLogs, eq(auditLogs.action, 'chat.privacy.password_create'))).toBe(2);
  });

  it('wrong folder passwords: counted and audited; 3 — the platform owner and the person are told; 5 — a 15-minute pause', async () => {
    const s = await school();
    const owner = await ownerClient(app);
    await linkTelegram(s.mother.user.id, 7_700_020);
    await s.mother.client.post('/api/chat/hidden/password', { password: '4826', confirm: '4826' });
    await s.mother.client.post('/api/chat/hidden/lock');
    const tryWith = (password: string) => s.mother.client.post('/api/chat/hidden/unlock', { password });
    for (const left of [4, 3]) expect(json(await tryWith('Noto‘g‘ri1')).error.message).toContain(`yana ${left} ta urinish`);
    const ownerAlerts = () =>
      asPlatform(() =>
        db
          .select()
          .from(notifications)
          .where(and(eq(notifications.userId, owner.user.id), eq(notifications.kind, 'security'))),
      );
    expect(await ownerAlerts()).toHaveLength(0);
    // The 3rd wrong one: the owner's security alert (who, which school — never the password) and the person's warning.
    expect(json(await tryWith('Noto‘g‘ri1')).error.code).toBe('password_wrong');
    const [alert] = await ownerAlerts();
    expect(alert).toMatchObject({ title: '🔐 Xavfsizlik: maxfiy papka kodi', link: '/app/security' });
    expect(alert!.body).toContain('Aliyeva Malika (ota-ona');
    expect(alert!.body).toContain('3 marta noto‘g‘ri');
    expect(alert!.body).not.toContain('Noto‘g‘ri1');
    expect(await db.$count(notifications, and(eq(notifications.userId, s.mother.user.id), eq(notifications.kind, 'security')))).toBe(1);
    // The 5th: closed for 15 minutes — even the right password waits.
    expect(json(await tryWith('Noto‘g‘ri1')).error.code).toBe('password_wrong');
    const fifth = await tryWith('Noto‘g‘ri1');
    expect([fifth.statusCode, json(fifth).error.code]).toEqual([429, 'privacy_locked']);
    expect(json(await tryWith('4826')).error.code).toBe('privacy_locked');
    expect((await json(await s.mother.client.get('/api/chat/hidden'))).lockedUntil).not.toBeNull();
    expect(await ownerAlerts()).toHaveLength(2);
    const wrongs = await db.select().from(auditLogs).where(eq(auditLogs.action, 'chat.privacy.wrong_password'));
    expect(wrongs.map((w) => (w.meta as { attempt: number }).attempt)).toEqual([1, 2, 3, 4, 5]);
    expect(JSON.stringify(wrongs)).not.toContain('Noto‘g‘ri1');
    // After the pause the right password works.
    await db.update(chatUnlocks).set({ lockedUntil: sql`now() - interval '1 minute'` }).where(eq(chatUnlocks.userId, s.mother.user.id));
    expect(json(await tryWith('4826'))).toMatchObject({ open: true });
  });

  it('a forgotten folder password: a one-time Telegram code or the account password; changing it needs the old one', async () => {
    const s = await school();
    await s.mother.client.post('/api/chat/hidden/password', { password: '4826', confirm: '4826' });
    await s.mother.client.post('/api/chat/hidden/lock');
    // No Telegram: the code cannot be sent — the account password can.
    expect(json(await s.mother.client.post('/api/chat/hidden/reset/code')).error.code).toBe('telegram_required');
    expect(json(await s.mother.client.post('/api/chat/hidden/reset', { accountPassword: 'notogri-parol', password: '5072', confirm: '5072' })).error.code).toBe('password_wrong');
    expect(json(await s.mother.client.post('/api/chat/hidden/reset', { accountPassword: PASSWORD, password: '5072', confirm: '5072' }))).toMatchObject({ open: true });
    await s.mother.client.post('/api/chat/hidden/lock');
    expect(json(await s.mother.client.post('/api/chat/hidden/unlock', { password: '4826' })).error.code).toBe('password_wrong');
    expect(json(await s.mother.client.post('/api/chat/hidden/unlock', { password: '5072' }))).toMatchObject({ open: true });
    // With Telegram: a 6-digit code to the account bot, once.
    await linkTelegram(s.mother.user.id, 7_700_030);
    expect(json(await s.mother.client.post('/api/chat/hidden/reset/code'))).toMatchObject({ sent: true, expiresInSec: 300 });
    const [msg] = await db.select().from(telegramOutbox).where(eq(telegramOutbox.chatId, 7_700_030)).orderBy(desc(telegramOutbox.id)).limit(1);
    expect(msg!.bot).toBe('account');
    const code = /<b>(\d{6})<\/b>/.exec(msg!.text)![1]!;
    const wrongCode = code === '000000' ? '111111' : '000000';
    expect(json(await s.mother.client.post('/api/chat/hidden/reset', { code: wrongCode, password: '6183', confirm: '6183' })).error.code).toBe('code_wrong');
    expect(json(await s.mother.client.post('/api/chat/hidden/reset', { code, password: '6183', confirm: '6183' }))).toMatchObject({ open: true });
    expect(json(await s.mother.client.post('/api/chat/hidden/reset', { code, password: '9264', confirm: '9264' })).error.code).toBe('code_expired');
    // Changing: the current password first.
    expect(json(await s.mother.client.post('/api/chat/hidden/password/change', { current: '5072', password: '3857', confirm: '3857' })).error.code).toBe('password_wrong');
    expect((await s.mother.client.post('/api/chat/hidden/password/change', { current: '6183', password: '3857', confirm: '3857' })).statusCode).toBe(200);
    expect(await db.$count(auditLogs, eq(auditLogs.action, 'chat.privacy.reset'))).toBe(2);
    expect(await db.$count(auditLogs, eq(auditLogs.action, 'chat.privacy.password_change'))).toBe(1);
  });

  it('ages kept apart: 2–7 and 8–11 do not mix; a 1st-grader has no pupils’ chats and no class chat', async () => {
    const s = await school();
    // Vali (7) and Sardor (6): one age group. Aziz (9): another. Kamola (1st grade): none.
    expect((await start(s.vali.client, s.sardor.user.id)).statusCode).toBe(200);
    expect((await start(s.aziz.client, s.vali.user.id)).statusCode).toBe(403);
    expect((await start(s.kamola.client, s.vali.user.id)).statusCode).toBe(403);
    expect(json(await s.kamola.client.get('/api/chat/contacts')).items.filter((c: { role: string }) => c.role === 'student')).toEqual([]);
    expect(json(await s.aziz.client.get('/api/chat/contacts')).items.filter((c: { role: string }) => c.role === 'student')).toEqual([]);
    // Class chats: 2–11 only.
    expect((await list(s.vali.client)).items.some((i) => i.kind === 'class')).toBe(true);
    expect((await list(s.aziz.client)).items.some((i) => i.kind === 'class')).toBe(true);
    expect((await list(s.kamola.client)).items.some((i) => i.kind === 'class')).toBe(false);
    // A teacher's group with pupils of two age groups: refused; one age group: made (the teacher is the permission).
    const [both] = await db
      .insert(teachingAssignments)
      .values({ teacherId: s.teacher.user.id, classId: s.v9.id, subjectId: (await db.select().from(subjects))[0]!.id })
      .returning();
    expect(both).toBeDefined();
    const mixed = await s.teacher.client.post('/api/chat/groups', { title: 'Aralash', memberIds: [s.vali.user.id, s.aziz.user.id] });
    // Both age groups: only with the administration's permission (a request — chat-31b.test.ts).
    expect([mixed.statusCode, json(mixed).error.code]).toEqual([409, 'needs_permission']);
    await db.insert(teachingAssignments).values({ teacherId: s.teacher.user.id, classId: s.b9.id, subjectId: (await db.select().from(subjects))[0]!.id });
    expect((await s.teacher.client.post('/api/chat/groups', { title: 'Olimpiada', memberIds: [s.vali.user.id, s.sardor.user.id] })).statusCode).toBe(200);
  });

  it('a pupil’s group with another class: only with the administration’s permission — request, approve or turn down', async () => {
    const s = await school();
    // Classmates: made at once. Another class: needs permission.
    expect((await s.vali.client.post('/api/chat/groups', { title: 'Sinfdoshlar', memberIds: [s.ali.user.id, s.kamron.user.id] })).statusCode).toBe(200);
    const cross = await s.vali.client.post('/api/chat/groups', { title: 'Futbol jamoasi', memberIds: [s.ali.user.id, s.sardor.user.id] });
    expect([cross.statusCode, json(cross).error.code]).toEqual([409, 'needs_permission']);
    // A request is only for what needs permission; two age groups never.
    expect(json(await s.vali.client.post('/api/chat/group-requests', { title: 'Sinfdoshlar 2', memberIds: [s.ali.user.id] })).error.code).toBe('no_permission_needed');
    expect((await s.vali.client.post('/api/chat/group-requests', { title: 'Aralash', memberIds: [s.ali.user.id, s.aziz.user.id] })).statusCode).toBe(403);
    // A teacher asks only for what needs it (both age groups); the administration never asks.
    expect(json(await s.teacher.client.post('/api/chat/group-requests', { title: 'X', memberIds: [s.vali.user.id, s.ali.user.id] })).error.code).toBe('no_permission_needed');
    expect((await s.admin.client.post('/api/chat/group-requests', { title: 'X', memberIds: [s.vali.user.id, s.ali.user.id] })).statusCode).toBe(403);
    const req = json(await s.vali.client.post('/api/chat/group-requests', { title: 'Futbol jamoasi', memberIds: [s.ali.user.id, s.sardor.user.id] }));
    expect(req).toMatchObject({ status: 'pending' });
    // The administration is told and sees the members with their classes.
    const [bell] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, s.admin.user.id), eq(notifications.kind, 'chat.group_request')));
    expect(bell?.link).toBe('/app/chat-reports?tab=requests');
    const pending = json(await s.admin.client.get('/api/admin/chat/group-requests'));
    expect(pending.pendingCount).toBe(1);
    expect(pending.items[0]).toMatchObject({ title: 'Futbol jamoasi', requesterName: 'Aliyev Vali', requesterClass: '7-A' });
    expect(pending.items[0].members.map((m: { fullName: string; className: string }) => `${m.fullName} (${m.className})`).sort()).toEqual(['Karimov Ali (7-A)', 'Toshmatov Sardor (6-B)']);
    for (const c of [s.teacher.client, s.vali.client]) expect((await c.get('/api/admin/chat/group-requests')).statusCode).toBe(403);
    // Approved: the group is made with Vali as its owner and a note who allowed it.
    const ok = json(await s.admin.client.post(`/api/admin/chat/group-requests/${req.id}/decide`, { approve: true }));
    const t = await thread(s.sardor.client, ok.conversationId);
    expect(t).toMatchObject({ kind: 'group', title: 'Futbol jamoasi', membersCount: 3 });
    expect(t.messages.map((m: Msg) => m.text)).toEqual(['Aliyev Vali «Futbol jamoasi» guruhini yaratdi', 'Maktab ma’muriyati ruxsati bilan (Karimova Dilnoza)']);
    expect(json(await s.vali.client.get('/api/chat/group-requests')).items[0]).toMatchObject({ status: 'approved', conversationId: ok.conversationId });
    expect((await s.admin.client.post(`/api/admin/chat/group-requests/${req.id}/decide`, { approve: true })).statusCode).toBe(400);
    // Turned down: with a reason, the pupil is told. Another one taken back by the pupil.
    const r2 = json(await s.vali.client.post('/api/chat/group-requests', { title: 'Shaxmat', memberIds: [s.sardor.user.id, s.kamron.user.id] }));
    expect((await s.admin.client.post(`/api/admin/chat/group-requests/${r2.id}/decide`, { approve: false, reason: 'Avval sinf rahbari bilan gaplashing' })).statusCode).toBe(200);
    const told = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, s.vali.user.id), eq(notifications.kind, 'chat.group_request')));
    expect(told.map((n) => n.body)).toContain('«Shaxmat»: Avval sinf rahbari bilan gaplashing.');
    const r3 = json(await s.vali.client.post('/api/chat/group-requests', { title: 'Kitob', memberIds: [s.sardor.user.id, s.ali.user.id] }));
    expect((await s.vali.client.del(`/api/chat/group-requests/${r3.id}`)).statusCode).toBe(200);
    expect((await s.ali.client.del(`/api/chat/group-requests/${r3.id}`)).statusCode).toBe(404);
    // A pupil adding another class's pupil to their own group: also needs permission.
    const own = json(await s.vali.client.post('/api/chat/groups', { title: 'Uchovlon', memberIds: [s.ali.user.id, s.kamron.user.id] }));
    expect(json(await s.vali.client.post(`/api/chat/conversations/${own.id}/members`, { userIds: [s.sardor.user.id] })).error.code).toBe('needs_permission');
    expect(await db.$count(auditLogs, eq(auditLogs.action, 'chat.group_request.approve'))).toBe(1);
    expect(await db.$count(auditLogs, eq(auditLogs.action, 'chat.group_request.reject'))).toBe(1);
  });

  it('privacy setting: «onlayn / oxirgi marta» hidden from everybody when the person chooses «Hech kim»', async () => {
    const s = await school();
    const { id } = json(await start(s.vali.client, s.ali.user.id));
    await db
      .update(users)
      .set({ lastSeenAt: new Date('2026-12-16T10:00:00Z') })
      .where(eq(users.id, s.ali.user.id));
    expect((await thread(s.vali.client, id)).other.lastSeenAt).not.toBeNull();
    expect(json(await s.ali.client.put('/api/chat/settings', { lastSeen: 'nobody' }))).toMatchObject({ lastSeen: 'nobody' });
    expect((await thread(s.vali.client, id)).other).toMatchObject({ online: false, lastSeenAt: null });
    expect((await find(s.vali.client, id))!.other).toMatchObject({ online: false, lastSeenAt: null });
    expect(json(await s.vali.client.get(`/api/chat/users/${s.ali.user.id}`))).toMatchObject({ online: false, lastSeenAt: null });
    expect(json(await s.ali.client.get('/api/chat/profile')).settings).toMatchObject({ lastSeen: 'nobody', autoLockMin: 15 });
  });

  it('reports go to the school’s administration and to the platform owner: delete, a writing ban or dismiss — audited', async () => {
    const s = await school();
    const owner = await ownerClient(app);
    const { id } = json(await start(s.vali.client, s.sardor.user.id));
    const bad = json(await say(s.sardor.client, id, 'Haqoratli gap (TEST-ONLY)'));
    const fine = json(await say(s.sardor.client, id, 'Oddiy gap'));
    expect((await s.vali.client.post(`/api/chat/messages/${bad.id}/report`, { reason: 'Haqorat' })).statusCode).toBe(200);
    expect((await s.vali.client.post(`/api/chat/messages/${fine.id}/report`, {})).statusCode).toBe(200);
    // Bells: the school's administration and the platform owner, each with a link to their page.
    const [bell] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, s.admin.user.id), eq(notifications.kind, 'chat.report')))
      .limit(1);
    expect(bell?.link).toBe('/app/chat-reports');
    const ownerBells = await asPlatform(() => db.select().from(notifications).where(eq(notifications.userId, owner.user.id)));
    expect(ownerBells.map((n) => n.link)).toContain('/app/chat-moderation');

    const open = json(await s.admin.client.get('/api/admin/chat/reports'));
    expect(open.openCount).toBe(2);
    const r = open.items.find((x: { messageId: string }) => x.messageId === bad.id);
    expect(r).toMatchObject({
      text: 'Haqoratli gap (TEST-ONLY)',
      senderName: 'Toshmatov Sardor',
      senderRole: 'student',
      reporterName: 'Aliyev Vali',
      reason: 'Haqorat',
      conversationKind: 'direct',
      status: 'open',
    });
    for (const c of [s.teacher.client, s.vali.client]) expect((await c.get('/api/admin/chat/reports')).statusCode).toBe(403);
    expect((await s.admin.client.get('/api/platform/chat/reports')).statusCode).toBe(403);

    // The administration deletes it for everyone and stops Sardor writing for 3 days.
    expect((await s.admin.client.post(`/api/admin/chat/reports/${r.id}/resolve`, { action: 'ban', days: 3, note: 'Ogohlantirildi' })).statusCode).toBe(200);
    expect((await thread(s.vali.client, id)).messages.find((m: Msg) => m.id === bad.id)).toMatchObject({ deleted: true, text: null });
    expect((await say(s.sardor.client, id, 'Yana')).statusCode).toBe(403);
    expect((await thread(s.sardor.client, id)).cantWriteReason).toContain('cheklangan');
    expect(await db.$count(chatBans, eq(chatBans.userId, s.sardor.user.id))).toBe(1);
    // The reviewers still see what was written (the text is kept for the review only).
    expect(json(await s.admin.client.get('/api/admin/chat/reports?status=resolved')).items[0]).toMatchObject({ text: 'Haqoratli gap (TEST-ONLY)', action: 'banned', resolverName: 'Karimova Dilnoza' });

    // The platform owner sees every school's reports, with the school's name, and decides too.
    const all = json(await owner.client.get('/api/platform/chat/reports?status=all'));
    expect(all.items.map((x: { schoolName: string }) => x.schoolName)).toEqual(['28-Global maktab', '28-Global maktab']);
    const second = all.items.find((x: { messageId: string }) => x.messageId === fine.id);
    expect((await owner.client.post(`/api/platform/chat/reports/${second.id}/resolve`, { action: 'dismiss' })).statusCode).toBe(200);
    expect(json(await s.admin.client.get('/api/admin/chat/reports')).openCount).toBe(0);
    expect((await thread(s.vali.client, id)).messages.find((m: Msg) => m.id === fine.id)).toMatchObject({ deleted: false, text: 'Oddiy gap' });
    expect(await db.$count(auditLogs, eq(auditLogs.action, 'chat.report.resolve'))).toBe(2);
  });

  it('a reported picture: its reviewers open that one file (logged), never the conversation', async () => {
    const s = await school();
    const owner = await ownerClient(app);
    const { id } = json(await start(s.vali.client, s.sardor.user.id));
    expect((await s.sardor.client.upload(`/api/chat/conversations/${id}/media`, { kind: 'image' }, [{ name: 'rasm.png', data: PNG }])).statusCode).toBe(200);
    const msg = (await thread(s.vali.client, id)).messages[0] as Msg;
    expect((await s.vali.client.post(`/api/chat/messages/${msg.id}/report`, { reason: 'Nojo‘ya rasm' })).statusCode).toBe(200);
    const report = json(await s.admin.client.get('/api/admin/chat/reports')).items[0];
    expect(report.file).toMatchObject({ id: msg.file.id, mime: 'image/png' });
    // Not through the conversation…
    expect((await s.admin.client.get(`/api/files/${msg.file.id}`)).statusCode).toBe(404);
    expect((await s.admin.client.get(`/api/chat/conversations/${id}`)).statusCode).toBe(404);
    // …but the reported file, for its review.
    const res = await s.admin.client.get(`/api/admin/chat/reports/${report.id}/file`);
    expect([res.statusCode, res.headers['content-type']]).toEqual([200, 'image/png']);
    expect((await owner.client.get(`/api/platform/chat/reports/${report.id}/file`)).statusCode).toBe(200);
    for (const c of [s.teacher.client, s.vali.client]) expect((await c.get(`/api/admin/chat/reports/${report.id}/file`)).statusCode).toBe(403);
    expect(await db.$count(auditLogs, eq(auditLogs.action, 'chat.report.file'))).toBe(2);
  });
});
