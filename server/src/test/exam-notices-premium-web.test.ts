import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { auditLogs, exams, notifications, payments, premiumEvents } from '@m28/core/db/schema.js';
import { schoolClock } from '@m28/core/lib/time.js';
import { closingLeadMs, sendExamNotices } from '@m28/core/services/exams.js';
import { json, makeApp, resetData, userClient, ownerClient } from './helpers.js';

/**
 * 1-bosqich of the ULTIMATE prompt: the administrator's standard test length, «Test boshlandi» and the
 * reminder before a test closes (only its class, each person once, not to those who handed it in), and
 * Premium managed by the school's administration on the website (find, give, extend, change, cancel).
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
});

async function school() {
  const admin = await userClient(app, 'admin', 'admin1');
  const cls = json(await admin.client.post('/api/admin/classes', { name: '7-A', gradeLevel: 7 })).item;
  const other = json(await admin.client.post('/api/admin/classes', { name: '8-B', gradeLevel: 8 })).item;
  const subj = json(await admin.client.post('/api/admin/subjects', { name: 'Matematika' })).item;
  const teacher = await userClient(app, 'teacher', 'teacher1');
  const student = await userClient(app, 'student', 'student1', { classId: cls.id, fullName: 'Aliyev Vali' });
  const classmate = await userClient(app, 'student', 'student2', { classId: cls.id, fullName: 'Karimova Nodira' });
  const stranger = await userClient(app, 'student', 'student3', { classId: other.id });
  const parent = await userClient(app, 'parent', 'parent1', { fullName: 'Aliyeva Malika' });
  const ta = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id })).item;
  return { admin, teacher, student, classmate, stranger, parent, ta };
}
const QUESTIONS = [{ type: 'single', text: '2 + 2 = ?', options: ['3', '4', '5'], correct: [1], imageId: null }];
const noticesOf = (userId: string, kind: string) =>
  db
    .select({ title: notifications.title, body: notifications.body, link: notifications.link })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.kind, kind)));

describe('the administrator’s standard test length', () => {
  it('is set by the administrator only and used when the teacher gives no length', async () => {
    const s = await school();
    expect(json(await s.admin.client.get('/api/admin/settings/exams'))).toEqual({ examDefaultMinutes: 30 });
    expect((await s.teacher.client.get('/api/admin/settings/exams')).statusCode).toBe(403);
    expect((await s.teacher.client.put('/api/admin/settings/exams', { examDefaultMinutes: 45 })).statusCode).toBe(403);
    expect((await s.admin.client.put('/api/admin/settings/exams', { examDefaultMinutes: 4 })).statusCode).toBe(400);
    expect((await s.admin.client.put('/api/admin/settings/exams', { examDefaultMinutes: 301 })).statusCode).toBe(400);
    expect(json(await s.admin.client.put('/api/admin/settings/exams', { examDefaultMinutes: 45 }))).toEqual({ examDefaultMinutes: 45 });
    const [entry] = await db.select({ meta: auditLogs.meta }).from(auditLogs).where(eq(auditLogs.action, 'school.exam_defaults'));
    expect(entry?.meta).toEqual({ from: 30, to: 45 });

    // A file without a length: the teacher sees the standard as the default.
    const read = json(await s.teacher.client.upload('/api/exams/import', {}, [{ name: 'test.txt', data: Buffer.from('1. 2 + 2 = ?\nA) 3\n*B) 4\nC) 5\n', 'utf8') }]));
    expect(read).toMatchObject({ timeLimitMin: null, defaultTimeLimitMin: 45 });

    // Scheduled without a length: 45 minutes.
    const day = schoolClock(new Date(Date.now() + 86_400_000)).date;
    const res = await s.teacher.client.post('/api/exams/schedule', { assignmentId: s.ta.id, title: 'Nazorat', date: day, time: '09:00', questions: QUESTIONS });
    expect(res.statusCode).toBe(201);
    const exam = json(res).exam;
    expect(exam.timeLimitMin).toBe(45);
    expect(new Date(exam.closesAt).getTime() - new Date(exam.opensAt).getTime()).toBe(45 * 60_000);
  });
});

describe('«Test boshlandi» and the reminder before a test closes', () => {
  it('a test scheduled in advance: its class is told once when it opens', async () => {
    const s = await school();
    const day = schoolClock(new Date(Date.now() + 86_400_000)).date;
    const exam = json(await s.teacher.client.post('/api/exams/schedule', { assignmentId: s.ta.id, title: 'Chorak nazorati', date: day, time: '10:00', timeLimitMin: 30, questions: QUESTIONS })).exam;
    const opens = new Date(exam.opensAt).getTime();
    expect(await sendExamNotices(new Date(opens - 60_000))).toBe(0);
    expect(await sendExamNotices(new Date(opens + 30_000))).toBe(2);
    expect(await sendExamNotices(new Date(opens + 90_000))).toBe(0); // each person once
    for (const who of [s.student, s.classmate]) {
      const [n] = await noticesOf(who.user.id, 'exam.opened');
      expect(n).toMatchObject({ title: 'Test boshlandi', link: `/app/exams/${exam.id}` });
      expect(n!.body).toContain('«Chorak nazorati»');
      expect(n!.body).toContain('Davomiyligi: 30 daqiqa');
    }
    expect(await noticesOf(s.stranger.user.id, 'exam.opened')).toHaveLength(0);
    expect(await noticesOf(s.teacher.user.id, 'exam.opened')).toHaveLength(0);
    // Long after it opened (the server was down for hours): no stale «Test boshlandi».
    await db
      .update(exams)
      .set({ closesAt: new Date(opens + 5 * 3_600_000) })
      .where(eq(exams.id, exam.id));
    await db.delete(notifications).where(eq(notifications.kind, 'exam.opened'));
    expect(await sendExamNotices(new Date(opens + 3 * 3_600_000))).toBe(0);
  });

  it('before it closes, only those who have not handed it in are reminded', async () => {
    const s = await school();
    // Opened 5 minutes ago, 30 minutes long: published already open — no «Test boshlandi».
    const start = schoolClock(new Date(Date.now() - 5 * 60_000));
    const exam = json(
      await s.teacher.client.post('/api/exams/schedule', {
        assignmentId: s.ta.id,
        title: 'Tezkor test',
        date: start.date,
        time: start.time,
        timeLimitMin: 30,
        questions: QUESTIONS,
      }),
    ).exam;
    const closes = new Date(exam.closesAt).getTime();
    expect(await sendExamNotices(new Date())).toBe(0);
    const started = json(await s.student.client.post(`/api/exams/${exam.id}/start`));
    expect((await s.student.client.post(`/api/exam-attempts/${started.attempt.id}/submit`, { answers: {} })).statusCode).toBe(200);

    expect(closingLeadMs({ opensAt: new Date(exam.opensAt), publishedAt: null, closesAt: new Date(closes) })).toBe(10 * 60_000);
    expect(await sendExamNotices(new Date(closes - 12 * 60_000))).toBe(0); // not yet
    expect(await sendExamNotices(new Date(closes - 6 * 60_000))).toBe(1);
    expect(await sendExamNotices(new Date(closes - 5 * 60_000))).toBe(0); // once
    const [n] = await noticesOf(s.classmate.user.id, 'exam.closing');
    expect(n).toMatchObject({ title: 'Testning tugashiga 6 daqiqa qoldi', link: `/app/exams/${exam.id}` });
    expect(n!.body).toContain('hali topshirmadingiz');
    expect(await noticesOf(s.student.user.id, 'exam.closing')).toHaveLength(0);
    expect(await noticesOf(s.stranger.user.id, 'exam.closing')).toHaveLength(0);
  });
});

describe('Premium managed on the website by the platform owner only', () => {
  it('find → card → give → extend (once) → change the end → cancel, with history and audit', async () => {
    const s = await school();
    const key = (k: string) => `test-${k}-0001`;
    const owner = await ownerClient(app);
    // The school's own director no longer manages Premium (2026-12-15) — nor do a teacher or a pupil.
    for (const c of [s.admin.client, s.teacher.client, s.student.client]) expect((await c.get('/api/platform/premium/search?q=Aliyev')).statusCode).toBe(403);

    const found = json(await owner.client.get('/api/platform/premium/search?q=Aliyev'));
    expect(found.foundBy).toBe('name');
    expect(found.users.map((u: { fullName: string }) => u.fullName).sort()).toEqual(['Aliyev Vali', 'Aliyeva Malika']);
    const byId = json(await owner.client.get(`/api/platform/premium/search?q=${s.student.user.id}`));
    expect(byId).toMatchObject({ foundBy: 'user_id', users: [{ id: s.student.user.id }] });
    expect(json(await owner.client.get('/api/platform/premium/search?q=teacher1')).users).toHaveLength(0); // teachers have Premium by role

    const card = json(await owner.client.get(`/api/platform/premium/users/${s.student.user.id}`));
    expect(card.user).toMatchObject({ fullName: 'Aliyev Vali', role: 'student', eligible: true, premium: { active: false } });

    const url = (a: string) => `/api/platform/premium/users/${s.student.user.id}/${a}`;
    expect((await owner.client.post(url('grant'), { duration: { months: 1 }, reason: 'x', opKey: key('g') })).statusCode).toBe(400); // reason too short
    expect((await s.teacher.client.post(url('grant'), { duration: { months: 1 }, reason: 'Faol o‘quvchi', opKey: key('g') })).statusCode).toBe(403);
    const granted = json(await owner.client.post(url('grant'), { duration: { months: 1 }, reason: 'Faol o‘quvchi', opKey: key('g') }));
    expect(granted.result).toMatchObject({ already: false, action: 'ADMIN_GRANTED' });
    expect(granted.user.premium).toMatchObject({ active: true, source: 'free' });
    const again = json(await owner.client.post(url('grant'), { duration: { months: 1 }, reason: 'Faol o‘quvchi', opKey: key('g') }));
    expect(again.result.already).toBe(true);

    const extended = json(await owner.client.post(url('extend'), { duration: { days: 10 }, reason: 'Olimpiada g‘olibi', opKey: key('e') }));
    expect(new Date(extended.result.newUntil).getTime() - new Date(extended.result.prevUntil).getTime()).toBe(10 * 86_400_000);
    const twice = json(await owner.client.post(url('extend'), { duration: { days: 10 }, reason: 'Olimpiada g‘olibi', opKey: key('e') }));
    expect(twice.result.already).toBe(true);
    expect(twice.user.premium.until).toBe(extended.user.premium.until);

    const soon = schoolClock(new Date(Date.now() + 5 * 86_400_000)).date;
    const changed = json(await owner.client.post(url('change'), { until: soon, reason: 'Xato kiritilgan muddat', opKey: key('c') }));
    expect(changed.result).toMatchObject({ action: 'CHANGED', shortened: true });
    expect(schoolClock(new Date(changed.user.premium.until)).date).toBe(soon);

    const cancelled = json(await owner.client.post(url('cancel'), { reason: 'Ota-ona iltimosi', opKey: key('x') }));
    expect(cancelled.result.action).toBe('CANCELLED');
    expect(cancelled.user.premium.active).toBe(false);
    expect(json(await s.student.client.get('/api/me/subscription')).premium.active).toBe(false);

    const events = await db
      .select({ action: premiumEvents.action, foundBy: premiumEvents.foundBy, actorId: premiumEvents.actorId })
      .from(premiumEvents)
      .where(eq(premiumEvents.userId, s.student.user.id));
    expect(events.map((e) => e.action).sort()).toEqual(['ADMIN_GRANTED', 'CANCELLED', 'CHANGED', 'EXTENDED']);
    expect(events.every((e) => e.foundBy === 'name' && e.actorId === owner.user.id)).toBe(true);
    expect(await db.select().from(payments)).toHaveLength(0); // a free Premium is not a payment
    const history = json(await owner.client.get(`/api/platform/premium/users/${s.student.user.id}`)).history;
    expect(history.events[0]).toMatchObject({ label: 'Bekor qilindi', reason: 'Ota-ona iltimosi' });
    expect(await noticesOf(s.student.user.id, 'premium.granted')).toHaveLength(1);

    // A teacher's Premium comes with the role: it cannot be given or taken here.
    const t = json(await owner.client.post(`/api/platform/premium/users/${s.teacher.user.id}/grant`, { duration: { months: 1 }, reason: 'Sinov uchun', opKey: key('t') }));
    expect(t.error.code).toBe('not_premium_role');
  });
});
