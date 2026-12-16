import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq, sql } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { auditLogs, chatMessages, chatParticipants, classes, notifications, parentLinks, subjects, teachingAssignments } from '@m28/core/db/schema.js';
import { type Client, json, makeApp, resetData, userClient } from './helpers.js';

/**
 * Chat (the original rules, still in force): a parent writes to their child, the teachers of the child's class and
 * the administration; teachers to the parents of their pupils; staff among themselves. Nobody else reads a
 * conversation. Pupils, groups, class chats, media and moderation: chat-v2.test.ts. TEST-ONLY accounts.
 */
let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(resetData);

async function school() {
  const admin = await userClient(app, 'admin', 'chat-admin', { fullName: 'Karimova Dilnoza' });
  const teacher = await userClient(app, 'teacher', 'chat-teacher', { fullName: 'Rahimov Anvar' });
  const stranger = await userClient(app, 'teacher', 'chat-teacher2', { fullName: 'Soliyev Bekzod' });
  const [cls] = await db.insert(classes).values({ name: '7-A', gradeLevel: 7 }).returning();
  const [other] = await db.insert(classes).values({ name: '9-B', gradeLevel: 9 }).returning();
  const [math] = await db.insert(subjects).values({ name: 'Matematika' }).returning();
  await db.insert(teachingAssignments).values({ teacherId: teacher.user.id, classId: cls!.id, subjectId: math!.id });
  await db.insert(teachingAssignments).values({ teacherId: stranger.user.id, classId: other!.id, subjectId: math!.id });
  const student = await userClient(app, 'student', 'chat-student', { fullName: 'Aliyev Vali', classId: cls!.id });
  const parent = await userClient(app, 'parent', 'chat-parent', { fullName: 'Aliyeva Malika' });
  const parent2 = await userClient(app, 'parent', 'chat-parent2', { fullName: 'Sobirova Nodira' });
  await db.insert(parentLinks).values({ parentId: parent.user.id, studentId: student.user.id, via: 'import' });
  return { admin, teacher, stranger, student, parent, parent2, cls: cls!, other: other! };
}

const start = (c: Client, userId: string) => c.post('/api/chat/conversations', { userId });

describe('chat', () => {
  it('a parent sees and reaches their child, the child’s teachers and the administration — nobody else', async () => {
    const { admin, teacher, stranger, student, parent, parent2 } = await school();
    const contacts = json(await parent.client.get('/api/chat/contacts')).items as { id: string; about: string }[];
    expect(contacts.map((c) => c.id).sort()).toEqual([admin.user.id, teacher.user.id, student.user.id].sort());
    expect(contacts.find((c) => c.id === teacher.user.id)?.about).toContain('Matematika');
    expect(contacts.find((c) => c.id === student.user.id)?.about).toBe('Farzandingiz (7-A)');
    expect((await start(parent.client, teacher.user.id)).statusCode).toBe(200);
    expect((await start(parent.client, student.user.id)).statusCode).toBe(200);
    // A teacher of another class, another parent: refused.
    expect((await start(parent.client, stranger.user.id)).statusCode).toBe(403);
    expect((await start(parent.client, parent2.user.id)).statusCode).toBe(403);
    // Pupils have chat since 2026-12-16 (their rules: chat-v2.test.ts).
    for (const url of ['/api/chat/conversations', '/api/chat/contacts', '/api/chat/unread']) expect((await student.client.get(url)).statusCode).toBe(200);
    // The teacher's own list: the parent (with the child's name), the pupil and the administration.
    const tc = json(await teacher.client.get('/api/chat/contacts')).items as { id: string; about: string }[];
    expect(tc.find((c) => c.id === parent.user.id)?.about).toContain('Aliyev Vali (7-A)');
    expect(tc.find((c) => c.id === student.user.id)?.about).toBe('O‘quvchi (7-A)');
    expect(json(await stranger.client.get('/api/chat/contacts')).items.some((c: { id: string }) => c.id === parent.user.id)).toBe(false);
    // Searching by name.
    expect(json(await admin.client.get('/api/chat/contacts?q=Sobir')).items.map((c: { fullName: string }) => c.fullName)).toEqual(['Sobirova Nodira']);
  });

  it('messages, unread counts, read receipts and one alert per quiet spell', async () => {
    const { teacher, parent } = await school();
    const { id } = json(await start(parent.client, teacher.user.id));
    // Starting again returns the same conversation.
    expect(json(await start(teacher.client, parent.user.id)).id).toBe(id);
    const send = (c: typeof parent.client, text: string) => c.post(`/api/chat/conversations/${id}/messages`, { text });
    expect((await send(parent.client, 'Assalomu alaykum! Vali bugun kasal, darsga kela olmaydi.')).statusCode).toBe(200);
    expect((await send(parent.client, 'Uy vazifasini qayerdan olsak bo‘ladi?')).statusCode).toBe(200);

    expect(json(await teacher.client.get('/api/chat/unread')).unread).toBe(2);
    const list = json(await teacher.client.get('/api/chat/conversations'));
    expect(list.items[0]).toMatchObject({ id, unread: 2, other: { fullName: 'Aliyeva Malika', role: 'parent' }, lastMessage: { mine: false, text: 'Uy vazifasini qayerdan olsak bo‘ladi?' } });
    // One Telegram/app alert for the two messages, linking to the conversation.
    const alerts = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, teacher.user.id), eq(notifications.kind, 'chat.message')));
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ title: '💬 Aliyeva Malika', link: `/app/chat/${id}` });

    const thread = json(await teacher.client.get(`/api/chat/conversations/${id}`));
    expect(thread).toMatchObject({ canWrite: true, about: 'Aliyev Vali (7-A)', other: { fullName: 'Aliyeva Malika' } });
    expect(thread.messages.map((m: { text: string; mine: boolean }) => [m.mine, m.text])).toEqual([
      [false, 'Assalomu alaykum! Vali bugun kasal, darsga kela olmaydi.'],
      [false, 'Uy vazifasini qayerdan olsak bo‘ladi?'],
    ]);
    expect((await teacher.client.post(`/api/chat/conversations/${id}/read`)).statusCode).toBe(200);
    expect(json(await teacher.client.get('/api/chat/unread')).unread).toBe(0);
    // The parent's messages now show as read.
    const mine = json(await parent.client.get(`/api/chat/conversations/${id}`));
    expect(new Date(mine.otherReadAt).getTime()).toBeGreaterThanOrEqual(new Date(mine.messages[1].createdAt).getTime());

    // An hour later the teacher answers; the parent (no longer on the page) gets an alert.
    // While someone is reading the conversation (read a moment ago) no alert is sent.
    await send(teacher.client, 'Hozir qarayman.');
    expect(
      await db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, parent.user.id), eq(notifications.kind, 'chat.message'))),
    ).toHaveLength(0);
    await db.update(chatParticipants).set({ lastReadAt: sql`now() - interval '1 hour'` }).where(eq(chatParticipants.userId, parent.user.id));
    await send(teacher.client, 'Vaalaykum assalom. Vazifa saytda, «Uy vazifalari» bo‘limida.');
    expect(
      await db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, parent.user.id), eq(notifications.kind, 'chat.message'))),
    ).toHaveLength(1);
    expect((await parent.client.put(`/api/chat/conversations/${id}/mute`, { muted: true })).statusCode).toBe(200);
    await db.update(chatParticipants).set({ lastReadAt: sql`now() - interval '1 hour'`, notifiedAt: null }).where(eq(chatParticipants.userId, parent.user.id));
    await send(teacher.client, 'Ertaga test bor.');
    expect(
      await db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, parent.user.id), eq(notifications.kind, 'chat.message'))),
    ).toHaveLength(1);
    expect(json(await parent.client.get('/api/chat/conversations')).items[0]).toMatchObject({ muted: true, unread: 3 });
    // Muted conversations do not count in the menu badge.
    expect(json(await parent.client.get('/api/chat/unread')).unread).toBe(0);
  });

  it('nobody else can read or write a conversation, whatever id they try', async () => {
    const { admin, teacher, stranger, parent, parent2 } = await school();
    const { id } = json(await start(parent.client, teacher.user.id));
    const msg = json(await parent.client.post(`/api/chat/conversations/${id}/messages`, { text: 'Maxfiy savol' }));
    for (const c of [admin.client, stranger.client, parent2.client]) {
      expect((await c.get(`/api/chat/conversations/${id}`)).statusCode).toBe(404);
      expect((await c.post(`/api/chat/conversations/${id}/messages`, { text: 'salom' })).statusCode).toBe(404);
      expect((await c.post(`/api/chat/conversations/${id}/read`)).statusCode).toBe(404);
      expect((await c.del(`/api/chat/messages/${msg.id}`)).statusCode).toBe(404);
      expect((await c.post(`/api/chat/messages/${msg.id}/report`, {})).statusCode).toBe(404);
    }
    expect((await parent.client.get('/api/chat/conversations/00000000-0000-4000-8000-000000000000')).statusCode).toBe(404);
    expect((await parent.client.get('/api/chat/conversations/not-a-uuid')).statusCode).toBe(400);
  });

  it('delete within 15 minutes, report to the administration, validation and rate limit', async () => {
    const { admin, teacher, parent } = await school();
    const { id } = json(await start(parent.client, teacher.user.id));
    const send = (c: typeof parent.client, text: string) => c.post(`/api/chat/conversations/${id}/messages`, { text });
    expect(json(await send(parent.client, '   ')).error.message).toBe('Xabar bo‘sh');
    expect((await send(parent.client, 'x'.repeat(2001))).statusCode).toBe(400);

    const rude = json(await send(teacher.client, 'Qo‘pol gap (TEST-ONLY)'));
    // Only the sender deletes, and only for 15 minutes.
    expect((await parent.client.del(`/api/chat/messages/${rude.id}`)).statusCode).toBe(403);
    const typo = json(await send(parent.client, 'Xato yozildi'));
    expect((await parent.client.del(`/api/chat/messages/${typo.id}`)).statusCode).toBe(200);
    const late = json(await send(parent.client, 'Eski xabar'));
    await db.update(chatMessages).set({ createdAt: sql`now() - interval '16 minutes'` }).where(eq(chatMessages.id, late.id));
    expect((await parent.client.del(`/api/chat/messages/${late.id}`)).statusCode).toBe(403);
    const t = json(await teacher.client.get(`/api/chat/conversations/${id}`));
    expect(t.messages.find((m: { id: string }) => m.id === typo.id)).toMatchObject({ deleted: true, text: null });

    // The parent reports the teacher's message: the administration gets that message (not the conversation).
    expect((await teacher.client.post(`/api/chat/messages/${rude.id}/report`, {})).statusCode).toBe(400);
    expect((await parent.client.post(`/api/chat/messages/${rude.id}/report`, { reason: 'Hurmatsizlik' })).statusCode).toBe(200);
    const [report] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, admin.user.id), eq(notifications.kind, 'chat.report')));
    expect(report?.body).toContain('Aliyeva Malika → Rahimov Anvar: «Qo‘pol gap (TEST-ONLY)»');
    expect(report?.body).toContain('Sabab: Hurmatsizlik');
    expect(report?.body).not.toContain('Xato yozildi');
    expect(await db.select().from(auditLogs).where(eq(auditLogs.action, 'chat.report'))).toHaveLength(1);
    expect(json(await parent.client.get(`/api/chat/conversations/${id}`)).messages.find((m: { id: string }) => m.id === rude.id)).toMatchObject({ reported: true, canReport: false });

    // A flood is stopped: 20 messages a minute.
    const recent = () => db.$count(chatMessages, and(eq(chatMessages.senderId, parent.user.id), sql`${chatMessages.createdAt} > now() - interval '60 seconds'`));
    for (let i = await recent(); i < 20; i++) expect((await send(parent.client, `xabar ${i}`)).statusCode).toBe(200);
    expect(await recent()).toBe(20);
    const flood = await send(parent.client, 'yana');
    expect([flood.statusCode, json(flood).error.code]).toEqual([429, 'rate_limited']);
  });

  it('when the link to the child is removed the history stays readable but closed for writing', async () => {
    const { teacher, parent } = await school();
    const { id } = json(await start(parent.client, teacher.user.id));
    await parent.client.post(`/api/chat/conversations/${id}/messages`, { text: 'Salom' });
    await db.delete(parentLinks).where(eq(parentLinks.parentId, parent.user.id));
    const t = json(await parent.client.get(`/api/chat/conversations/${id}`));
    expect(t).toMatchObject({ canWrite: false, messages: [{ text: 'Salom' }] });
    expect((await parent.client.post(`/api/chat/conversations/${id}/messages`, { text: 'Yana' })).statusCode).toBe(403);
    expect((await start(teacher.client, parent.user.id)).statusCode).toBe(403);
  });
});
