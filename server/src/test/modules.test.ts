import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { auditLogs, notifications, payments, subscriptions, telegramIdentities, users } from '@m28/core/db/schema.js';
import { createBotOrder, premiumBotUser, submitBotReceipt } from '@m28/core/services/payment-requests.js';
import { hasPremium } from '@m28/core/services/subscriptions.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { telegramAllowed } from '@m28/core/services/preferences.js';
import { Client, json, makeApp, markVerified, PASSWORD, resetData, TEST_JPEG, TEST_PDF, userClient, ownerClient } from './helpers.js';

/**
 * The modules of the ULTIMATE prompt end to end through the API: exams, library, card payments checked
 * by the administrator, parent link requests, the platform owner (SUPER_ADMIN), grade kinds and change
 * reasons, attendance notes, timetable notices, online lessons, notification settings.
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
  const other = json(await admin.client.post('/api/admin/classes', { name: '8-A', gradeLevel: 8 })).item;
  const math = json(await admin.client.post('/api/admin/subjects', { name: 'Matematika' })).item;
  const teacher = await userClient(app, 'teacher', 'teacher1');
  const teacher2 = await userClient(app, 'teacher', 'teacher2');
  const student = await userClient(app, 'student', 'student1', { classId: cls.id, fullName: 'Karimov Anvar' });
  const stranger = await userClient(app, 'student', 'student2', { classId: other.id });
  const parent = await userClient(app, 'parent', 'parent1');
  const ta = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: math.id })).item;
  const ta2 = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher2.user.id, classId: other.id, subjectId: math.id })).item;
  const code = json(await admin.client.post(`/api/admin/students/${student.user.id}/parent-code`)).code;
  await markVerified(parent.user.id, student.user.id);
  expect((await parent.client.post('/api/parent/link', { code })).statusCode).toBe(200);
  return { admin, cls, other, math, teacher, teacher2, student, stranger, parent, ta, ta2 };
}

// Platform mode: the test looks at everyone's notifications, the platform owner's (no school) too.
const notes = (userId: string, kind: string) =>
  asPlatform(() =>
    db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.kind, kind))),
  );
/** Notices written after the answer (alerts, timetable): waits up to 2 s for them. */
async function eventually(userId: string, kind: string, n = 1) {
  for (let i = 0; i < 40 && (await notes(userId, kind)).length < n; i++) await new Promise((r) => setTimeout(r, 50));
  return notes(userId, kind);
}

describe('exams and tests', () => {
  it('teacher builds and publishes; the student takes it without seeing answers; the server grades once', async () => {
    const s = await school();
    const body = {
      assignmentId: s.ta.id,
      title: 'Kasrlar — nazorat',
      timeLimitMin: 20,
      maxAttempts: 1,
      questions: [
        { type: 'single', text: '1/2 + 1/2 = ?', options: ['1', '2', '1/4'], correct: [0], points: 2 },
        { type: 'multiple', text: 'Juft sonlar', options: ['2', '3', '4'], correct: [0, 2], points: 2 },
        { type: 'true_false', text: '0,5 = 1/2', correct: [0] },
        { type: 'short', text: '3 ning kvadrati', correct: ['9', 'to‘qqiz'] },
        { type: 'short', text: 'Kasr nima? (o‘z so‘zingiz bilan)', correct: [] },
      ],
    };
    // Validation and permissions.
    expect((await s.teacher.client.post('/api/exams', { ...body, questions: [{ type: 'single', text: 'x', options: ['a'], correct: [0] }] })).statusCode).toBe(400);
    expect((await s.teacher2.client.post('/api/exams', body)).statusCode).toBe(403);
    expect((await s.student.client.post('/api/exams', body)).statusCode).toBe(403);
    const created = await s.teacher.client.post('/api/exams', body);
    expect(created.statusCode, created.body).toBe(201);
    const examId = json(created).exam.id;

    // A draft is invisible to students.
    expect(json(await s.student.client.get('/api/me/exams')).items).toHaveLength(0);
    expect((await s.teacher.client.post(`/api/exams/${examId}/publish`)).statusCode).toBe(200);
    expect(await notes(s.student.user.id, 'exam.new')).toHaveLength(1);
    expect((await s.teacher.client.post(`/api/exams/${examId}/publish`)).statusCode).toBe(409);

    const list = json(await s.student.client.get('/api/me/exams')).items;
    expect(list[0]).toMatchObject({ id: examId, canStart: true, attemptsUsed: 0 });
    // Another class's student does not even see that it exists.
    expect((await s.stranger.client.post(`/api/exams/${examId}/start`)).statusCode).toBe(404);

    const started = json(await s.student.client.post(`/api/exams/${examId}/start`));
    expect(JSON.stringify(started.questions)).not.toContain('correct');
    expect(started.questions).toHaveLength(5);
    // Starting again continues the same attempt.
    expect(json(await s.student.client.post(`/api/exams/${examId}/start`)).attempt.id).toBe(started.attempt.id);
    const q = Object.fromEntries(started.questions.map((x: { position: number; id: string }) => [x.position, x.id]));
    const answers = { [q[1]]: [0], [q[2]]: [2, 0], [q[3]]: [0], [q[4]]: ' TO’QQIZ ', [q[5]]: 'Butunning bo‘lagi' };
    expect((await s.student.client.put(`/api/exam-attempts/${started.attempt.id}/answers`, { answers })).statusCode).toBe(200);
    expect((await s.student.client.put(`/api/exam-attempts/${started.attempt.id}/answers`, { answers: { [q[1]]: [0, 1] } })).statusCode).toBe(400);

    const submitted = json(await s.student.client.post(`/api/exam-attempts/${started.attempt.id}/submit`, {}));
    // 2 + 2 + 1 + 1 = 6 of 7; the free-text answer waits for the teacher.
    expect(submitted.attempt).toMatchObject({ status: 'submitted', score: 6, maxScore: 7, pendingManual: 1 });
    const again = json(await s.student.client.post(`/api/exam-attempts/${started.attempt.id}/submit`, {}));
    expect(again.already).toBe(true);
    expect(await db.select().from(auditLogs).where(eq(auditLogs.action, 'exam.submit'))).toHaveLength(1);
    // One attempt only.
    expect((await s.student.client.post(`/api/exams/${examId}/start`)).statusCode).toBe(409);

    // The teacher grades the free answer; the student and the parent are told the result.
    expect((await s.teacher.client.post(`/api/exam-attempts/${started.attempt.id}/grade`, { points: { [q[5]]: 9 } })).statusCode).toBe(400);
    const graded = json(await s.teacher.client.post(`/api/exam-attempts/${started.attempt.id}/grade`, { points: { [q[5]]: 1 } }));
    expect(graded.attempt).toMatchObject({ status: 'graded', score: 7 });
    const [resultNote] = await notes(s.student.user.id, 'exam.result');
    expect(resultNote?.link).toBe(`/app/exam-attempts/${started.attempt.id}`);
    expect(await notes(s.parent.user.id, 'exam.result')).toHaveLength(1);
    expect(await notes(s.student.user.id, 'exam.result')).toHaveLength(1);
    const forParent = json(await s.parent.client.get(`/api/students/${s.student.user.id}/exams`)).items;
    expect(forParent[0]).toMatchObject({ bestScore: 7, attemptsUsed: 1 });
    expect((await s.parent.client.get(`/api/exam-attempts/${started.attempt.id}`)).statusCode).toBe(200);
    expect((await s.stranger.client.get(`/api/exam-attempts/${started.attempt.id}`)).statusCode).toBe(403);

    // Questions are frozen once someone started; deleting is refused, closing works.
    const edit = json(await s.teacher.client.put(`/api/exams/${examId}`, { ...body, title: 'Yangi nom', questions: [body.questions[0]] }));
    expect(edit.exam.title).toBe('Yangi nom');
    expect(edit.questions).toHaveLength(5);
    expect((await s.teacher.client.del(`/api/exams/${examId}`)).statusCode).toBe(409);
    expect(json(await s.teacher.client.post(`/api/exams/${examId}/close`)).exam.status).toBe('closed');
  });
});

describe('library', () => {
  it('shows each item only to its audience; files after the same check; https links only', async () => {
    const s = await school();
    const up = await s.admin.client.upload('/api/library', { title: 'Algebra 7', kind: 'textbook', audience: 'class', classId: s.cls.id, subjectId: s.math.id }, [
      { name: 'algebra.pdf', type: 'application/pdf', data: TEST_PDF },
    ]);
    expect(up.statusCode, up.body).toBe(201);
    const item = json(up).item;
    expect(await notes(s.student.user.id, 'library.new')).toHaveLength(1);
    expect((await s.admin.client.upload('/api/library', { title: 'Havola', kind: 'book', audience: 'all', url: 'http://example.test/x' }, [])).statusCode).toBe(400);
    const link = await s.teacher.client.upload('/api/library', { title: 'Ochiq kitob', kind: 'book', audience: 'all', url: 'https://example.test/book' }, []);
    expect(link.statusCode, link.body).toBe(201);
    // The teacher cannot add for a class they do not teach.
    expect((await s.teacher.client.upload('/api/library', { title: 'Begona sinf', kind: 'file', audience: 'class', classId: s.other.id, url: 'https://example.test/x' }, [])).statusCode).toBe(403);

    expect(json(await s.student.client.get('/api/library')).total).toBe(2);
    expect(json(await s.stranger.client.get('/api/library')).total).toBe(1);
    expect(json(await s.parent.client.get('/api/library?q=algebra')).total).toBe(1);
    expect((await s.stranger.client.get(`/api/library/${item.id}`)).statusCode).toBe(404);
    expect((await s.stranger.client.get(`/api/files/${item.file.id}`)).statusCode).toBe(404);
    const file = await s.student.client.get(`/api/library/${item.id}/file`);
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(json(await s.admin.client.get(`/api/library/${item.id}`)).item.downloads).toBe(1);
    // A teacher changes only their own items.
    expect((await s.teacher.client.patch(`/api/library/${item.id}`, { title: 'Boshqa' })).statusCode).toBe(403);
    expect((await s.admin.client.del(`/api/library/${item.id}`)).statusCode).toBe(200);
  });

  it('mobile app: a 2-minute file link for one person and one item, checked again when used', async () => {
    const s = await school();
    const up = await s.admin.client.upload('/api/library', { title: 'Algebra 7', kind: 'textbook', audience: 'class', classId: s.cls.id }, [
      { name: 'algebra.pdf', type: 'application/pdf', data: TEST_PDF },
    ]);
    const item = json(up).item;
    const other = json(await s.admin.client.upload('/api/library', { title: 'Geometriya', kind: 'textbook', audience: 'all' }, [{ name: 'g.pdf', type: 'application/pdf', data: TEST_PDF }])).item;
    const anon = new Client(app);

    // Someone without the right gets no link (and no hint that the item exists).
    expect((await s.stranger.client.post(`/api/library/${item.id}/ticket`)).statusCode).toBe(404);
    const t = await s.student.client.post(`/api/library/${item.id}/ticket`);
    expect(t.statusCode, t.body).toBe(200);
    const { path, expiresInSeconds } = json(t);
    expect(expiresInSeconds).toBe(120);
    expect(path).toMatch(new RegExp(`^/api/library/${item.id}/file\\?ticket=[A-Za-z0-9_-]{32}$`));

    // Opened without the app's token (a phone's PDF viewer): the file, more than once (range requests).
    for (let i = 0; i < 2; i++) {
      const f = await anon.get(path);
      expect(f.statusCode).toBe(200);
      expect(f.headers['content-type']).toBe('application/pdf');
    }
    // Only for this item; a made-up ticket is refused.
    const ticket = path.split('ticket=')[1];
    expect((await anon.get(`/api/library/${other.id}/file?ticket=${ticket}`)).statusCode).toBe(401);
    expect((await anon.get(`/api/library/${item.id}/file?ticket=${'A'.repeat(32)}`)).statusCode).toBe(401);
    // A deactivated account's link stops working at once.
    expect((await s.admin.client.patch(`/api/admin/users/${s.student.user.id}`, { isActive: false })).statusCode).toBe(200);
    expect((await anon.get(path)).statusCode).toBe(401);
  });
});

describe('Premium by card transfer, checked by the platform owner', () => {
  it('bought only in the Premium bot: a receipt is not a payment, approval works once, a rejection is told why', async () => {
    const s = await school();
    // The Premium bot knows people only by their linked Telegram account (TEST-ONLY ids).
    for (const [u, id] of [
      [s.student, 7_400_001],
      [s.parent, 7_400_002],
    ] as const)
      await db.insert(telegramIdentities).values({ userId: u.user.id, telegramUserId: id, chatId: id, telegramUsername: `test_only_${id}` });
    const stu = await premiumBotUser(7_400_001);
    const par = await premiumBotUser(7_400_002);
    if (!stu.ok || !par.ok) throw new Error('the bot did not recognise the linked accounts');
    // Card payments are off until the platform owner saves the card: the bot takes no order.
    await expect(createBotOrder(stu.user, 7_400_001, '1m')).rejects.toMatchObject({ statusCode: 503 });
    const owner = await ownerClient(app);
    // A school's director no longer sets a card (one card for the platform, the owner's).
    expect((await s.admin.client.put('/api/platform/payment-settings', { enabled: true, cardNumber: '8600 1234 5678 9012' })).statusCode).toBe(403);
    expect((await owner.client.put('/api/platform/payment-settings', { enabled: true, cardNumber: '8600 12' })).statusCode).toBe(400);
    const set = json(await owner.client.put('/api/platform/payment-settings', { enabled: true, cardNumber: '8600 1234 5678 9012', cardHolder: 'MAKTAB 28', cardBank: 'Test bank' }));
    expect(set).toMatchObject({ enabled: true, cardNumberSet: true, cardLast4: '9012' });
    const info = json(await s.student.client.get('/api/me/payment-requests'));
    expect(info).toMatchObject({ canBuy: true, cardPaymentsOn: true, telegramLinked: true });
    expect(JSON.stringify(info)).not.toMatch(/8600/);
    expect(info.plans.map((p: { priceSom: number }) => p.priceSom)).toEqual([25000, 45000, 240000, 600000]);
    // Teachers and administrators do not buy Premium — it is free for them (checked on the server).
    expect((await s.teacher.client.get('/api/me/payment-requests')).statusCode).toBe(403);
    expect((await s.teacher.client.post('/api/me/premium/bot-link', {})).statusCode).toBe(403);
    expect(await hasPremium(s.teacher.user.id)).toBe(true);

    // The order is made in the bot; the card is shown only there.
    const order = await createBotOrder(stu.user, 7_400_001, '1m');
    expect(order.card.number).toBe('8600 1234 5678 9012');
    const sent = await submitBotReceipt(stu.user, { buffer: TEST_JPEG, originalName: 'chek.jpg' });
    expect(sent).toMatchObject({ status: 'receipt_submitted', statusCode: 'RECEIPT_SUBMITTED', amountSom: 25000 });
    // The owner is told (with the school's name and the page); the school's director is not — they do not decide.
    const told = await notes(owner.user.id, 'payment_request.new');
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ link: '/app/payment-requests' });
    expect(await notes(s.admin.user.id, 'payment_request.new')).toHaveLength(0);
    // One open order at a time.
    await expect(createBotOrder(stu.user, 7_400_001, '2m')).rejects.toMatchObject({ statusCode: 409 });
    // The receipt: its payer and the platform owner only (the owner through the order, not the school's files).
    expect((await s.admin.client.get('/api/platform/payment-requests?status=review')).statusCode).toBe(403);
    const req = json(await owner.client.get('/api/platform/payment-requests?status=review')).items[0];
    expect(req).toMatchObject({ id: sent.id, source: 'bot', schoolName: expect.any(String) });
    const receipt = await owner.client.get(`/api/platform/payment-requests/${req.id}/receipt`);
    expect([receipt.statusCode, receipt.headers['content-type']]).toEqual([200, 'image/jpeg']);
    expect((await s.student.client.get(`/api/files/${req.receipt.id}`)).statusCode).toBe(200);
    expect((await s.admin.client.get(`/api/files/${req.receipt.id}`)).statusCode).toBe(404);
    expect((await s.stranger.client.get(`/api/files/${req.receipt.id}`)).statusCode).toBe(404);
    expect(await db.select().from(subscriptions)).toHaveLength(0);

    for (const c of [s.student.client, s.admin.client]) expect((await c.post(`/api/platform/payment-requests/${req.id}/approve`)).statusCode).toBe(403);
    expect((await owner.client.post(`/api/platform/payment-requests/${req.id}/review`)).statusCode).toBe(200);
    expect((await owner.client.post(`/api/platform/payment-requests/${req.id}/approve`, { note: 'Bankda tekshirildi' })).statusCode).toBe(200);
    // Approving twice is refused (one payment, one subscription).
    expect((await owner.client.post(`/api/platform/payment-requests/${req.id}/approve`)).statusCode).toBe(409);
    const pays = await db.select().from(payments).where(eq(payments.userId, s.student.user.id));
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ provider: 'manual', method: 'card', status: 'paid', amountTiyin: 2_500_000 });
    expect(await db.select().from(subscriptions).where(eq(subscriptions.userId, s.student.user.id))).toHaveLength(1);
    expect(json(await s.student.client.get('/api/me/subscription')).premium.active).toBe(true);
    expect(await notes(s.student.user.id, 'premium.paid')).toHaveLength(1);

    // Rejection needs a reason, which the payer gets.
    await createBotOrder(par.user, 7_400_002, '1y');
    const parentReq = await submitBotReceipt(par.user, { buffer: TEST_PDF, originalName: 'c.pdf' });
    expect((await owner.client.post(`/api/platform/payment-requests/${parentReq.id}/reject`, { note: '' })).statusCode).toBe(400);
    expect((await owner.client.post(`/api/platform/payment-requests/${parentReq.id}/reject`, { note: 'Bankda bunday o‘tkazma topilmadi' })).statusCode).toBe(200);
    expect((await notes(s.parent.user.id, 'payment_request.rejected'))[0]?.body).toContain('topilmadi');
    expect(
      json(await owner.client.get('/api/platform/payment-requests'))
        .items.map((r: { status: string }) => r.status)
        .sort(),
    ).toEqual(['approved', 'rejected']);
    const logged = await asPlatform(() => db.select().from(auditLogs).where(eq(auditLogs.action, 'payment_settings.update')));
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged)).not.toContain('8600123456789012');
  });
});

describe('a parent asking to be linked', () => {
  it('suggests matching pupils but links only when an administrator picks one', async () => {
    const s = await school();
    const mom = await userClient(app, 'parent', 'parent9');
    expect((await mom.client.post('/api/parent/link-requests', { childFirstName: 'A', childLastName: 'Karimov', parentName: 'Dilnoza' })).statusCode).toBe(400);
    const r = await mom.client.post('/api/parent/link-requests', { childFirstName: 'Anvar', childLastName: 'Karimov', classHint: '7-A', parentName: 'Dilnoza' });
    expect(r.statusCode, r.body).toBe(201);
    expect(json(await mom.client.get('/api/parent/children')).items).toHaveLength(0);
    const list = json(await s.admin.client.get('/api/admin/link-requests?status=pending')).items;
    expect(list[0].suggestions.map((x: { id: string }) => x.id)).toEqual([s.student.user.id]);
    expect((await s.teacher.client.post(`/api/admin/link-requests/${list[0].id}/approve`, { studentId: s.student.user.id })).statusCode).toBe(403);
    expect((await s.admin.client.post(`/api/admin/link-requests/${list[0].id}/approve`, { studentId: s.student.user.id })).statusCode).toBe(200);
    expect(json(await mom.client.get('/api/parent/children')).items.map((c: { id: string }) => c.id)).toEqual([s.student.user.id]);
    expect((await s.admin.client.post(`/api/admin/link-requests/${list[0].id}/approve`, { studentId: s.student.user.id })).statusCode).toBe(409);
    expect(await notes(mom.user.id, 'link_request.approved')).toHaveLength(1);
  });
});

describe('the platform owner (SUPER_ADMIN)', () => {
  it('manages the platform, never the school’s records; the school never sees or manages the owner', async () => {
    const s = await school();
    expect((await applyPlatformOwner({ login: 'platforma', password: 'weak' })).status).toBe('invalid');
    expect((await applyPlatformOwner({ login: 'admin1', password: 'TestOnly-Owner-2026' })).status).toBe('invalid');
    const applied = await applyPlatformOwner({ login: 'platforma', password: 'TestOnly-Owner-2026', fullName: 'Platforma egasi' });
    expect(applied.status).toBe('created');
    expect((await applyPlatformOwner({ login: 'platforma', password: 'TestOnly-Owner-2026' })).status).toBe('unchanged');
    const owner = new Client(app);
    expect((await owner.post('/api/auth/login', { login: 'platforma', password: 'TestOnly-Owner-2026' })).statusCode).toBe(200);
    expect(json(await owner.get('/api/auth/me')).user.role).toBe('super_admin');

    const overview = json(await owner.get('/api/platform/overview'));
    expect(overview.users.student.active).toBe(2);
    expect(overview.schools.active).toBe(1);
    // School records stay closed to the owner.
    for (const url of ['/api/admin/users', '/api/admin/stats', `/api/students/${s.student.user.id}/overview`, '/api/library', '/api/announcements', '/api/ai/conversations']) {
      expect((await owner.get(url)).statusCode, url).toBe(403);
    }
    expect((await owner.get('/api/notifications')).statusCode).toBe(200);
    // …and the platform stays closed to the school.
    expect((await s.admin.client.get('/api/platform/overview')).statusCode).toBe(403);
    const listed = json(await s.admin.client.get('/api/admin/users?limit=100')).items.map((u: { login: string }) => u.login);
    expect(listed).not.toContain('platforma');
    // The owner's account belongs to no school: a school connection cannot even see it.
    expect(await db.query.users.findFirst({ where: eq(users.login, 'platforma') })).toBeUndefined();
    const ownerRow = await asPlatform(() => db.query.users.findFirst({ where: eq(users.login, 'platforma') }));
    expect((await s.admin.client.post(`/api/admin/users/${ownerRow!.id}/reset-password`)).statusCode).toBe(404);
    expect((await s.admin.client.patch(`/api/admin/users/${ownerRow!.id}`, { isActive: false })).statusCode).toBe(404);

    // A school applies (public); the owner is alerted and reviews; a rejection needs a reason.
    const anon = new Client(app);
    expect((await anon.post('/api/public/school-applications', { schoolName: 'Test', region: 'X', contactName: 'Ali', contactPhone: '123' })).statusCode).toBe(400);
    expect(
      (await anon.post('/api/public/school-applications', { schoolName: '12-maktab', region: 'Toshkent', contactName: 'Ali Valiyev', contactPhone: '+998 90 123 45 67', website: 'bot' })).statusCode,
    ).toBe(400);
    const app1 = await anon.post('/api/public/school-applications', { schoolName: '12-maktab', region: 'Toshkent', contactName: 'Ali Valiyev', contactPhone: '+998 90 123 45 67', studentsCount: 900 });
    expect(app1.statusCode, app1.body).toBe(201);
    expect(await eventually(ownerRow!.id, 'platform.application')).toHaveLength(1);
    const id = json(app1).id;
    expect((await owner.post(`/api/platform/applications/${id}/review`, { status: 'rejected', note: '' })).statusCode).toBe(400);
    expect(json(await owner.post(`/api/platform/applications/${id}/review`, { status: 'under_review' })).item.status).toBe('under_review');
    expect(json(await owner.post(`/api/platform/applications/${id}/review`, { status: 'approved' })).item.status).toBe('approved');
    expect((await owner.post(`/api/platform/applications/${id}/review`, { status: 'rejected', note: 'kech' })).statusCode).toBe(409);
    expect((await owner.get('/api/platform/security')).statusCode).toBe(200);
    const health = await owner.get('/api/platform/health');
    expect(health.statusCode).toBe(200);
    expect(health.body).not.toContain(process.env.GEMINI_API_KEY!);
    // Five failed sign-ins on one account within 15 minutes alert the owner.
    for (let i = 0; i < 5; i++) await new Client(app).post('/api/auth/login', { login: 'teacher1', password: `TEST-ONLY-wrong-${i}` });
    expect(await eventually(ownerRow!.id, 'platform.security')).toHaveLength(1);
    expect(PASSWORD).toBeTruthy();
  });
});

describe('grades, attendance, timetable, online lessons, notification settings', () => {
  it('records final grades once, keeps reasons, notes and every changed pupil; tells people about timetable changes', async () => {
    const s = await school();
    const today = new Date().toISOString().slice(0, 10);
    const term = { assignmentId: s.ta.id, gradedOn: today, kind: 'term', term: 2, entries: [{ studentId: s.student.user.id, value: 5 }] };
    expect((await s.teacher.client.post('/api/teacher/grades', { ...term, term: 5 })).statusCode).toBe(400);
    const g = json(await s.teacher.client.post('/api/teacher/grades', term)).items[0];
    expect(g).toMatchObject({ kind: 'term', term: 2 });
    const twice = await s.teacher.client.post('/api/teacher/grades', term);
    expect(twice.statusCode).toBe(400);
    expect(json(twice).error.code).toBe('final_grade_exists');
    expect((await s.teacher.client.patch(`/api/teacher/grades/${g.id}`, { value: 4, reason: 'Nazorat ishi qayta tekshirildi' })).statusCode).toBe(200);
    const [upd] = await db.select().from(auditLogs).where(eq(auditLogs.action, 'grade.update'));
    expect(upd?.meta).toMatchObject({ from: 5, to: 4, reason: 'Nazorat ishi qayta tekshirildi' });
    expect((await notes(s.parent.user.id, 'grade.changed'))[0]?.body).toContain('Sabab: Nazorat ishi qayta tekshirildi');

    const put = (status: string, note?: string) => s.teacher.client.put('/api/teacher/attendance', { assignmentId: s.ta.id, date: today, entries: [{ studentId: s.student.user.id, status, note }] });
    expect((await put('present')).statusCode).toBe(200);
    expect((await put('left_early', 'Shifokorga ketdi')).statusCode).toBe(200);
    const att = json(await s.teacher.client.get(`/api/teacher/attendance?assignmentId=${s.ta.id}&date=${today}`)).items[0];
    expect(att).toMatchObject({ status: 'left_early', note: 'Shifokorga ketdi' });
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.action, 'attendance.record'));
    expect(logs.at(-1)?.meta).toMatchObject({ changed: 1, changes: [{ studentId: s.student.user.id, from: 'present', to: 'left_early' }] });
    expect(await notes(s.parent.user.id, 'attendance')).toHaveLength(1);

    // A timetable change reaches the class's pupils and the teacher (once per slot per day).
    expect((await s.admin.client.put('/api/admin/schedule', { assignmentId: s.ta.id, weekday: 1, lessonNumber: 2 })).statusCode).toBe(200);
    expect(await eventually(s.student.user.id, 'schedule.changed')).toHaveLength(1);
    expect(await notes(s.teacher.user.id, 'schedule.changed')).toHaveLength(1);
    expect(await notes(s.stranger.user.id, 'schedule.changed')).toHaveLength(0);

    // Online lesson: https link only, the pupils see it, a cancellation is told.
    const at = new Date(Date.now() + 86_400_000).toISOString();
    expect((await s.teacher.client.post('/api/lessons', { assignmentId: s.ta.id, title: 'Kasrlar', startsAt: at, meetingUrl: 'http://zoom.us/j/1' })).statusCode).toBe(400);
    const lesson = json(await s.teacher.client.post('/api/lessons', { assignmentId: s.ta.id, title: 'Kasrlar', startsAt: at, meetingUrl: 'https://meet.google.com/abc-defg-hij' }));
    const seen = json(await s.student.client.get('/api/lessons')).items;
    expect(seen[0]).toMatchObject({ title: 'Kasrlar', provider: 'Google Meet' });
    expect(json(await s.stranger.client.get('/api/lessons')).items).toHaveLength(0);
    expect((await s.teacher2.client.post(`/api/lessons/${lesson.id}/status`, { status: 'cancelled' })).statusCode).toBe(403);
    expect((await s.teacher.client.post(`/api/lessons/${lesson.id}/status`, { status: 'cancelled' })).statusCode).toBe(200);
    expect(await notes(s.parent.user.id, 'lesson.online')).toHaveLength(2);

    // Notification settings: a muted category is not sent to Telegram (it stays in the app list).
    expect((await s.parent.client.put('/api/me/notification-settings', { telegram: true, muted: ['grade', 'nope'] })).statusCode).toBe(400);
    const prefs = json(await s.parent.client.put('/api/me/notification-settings', { telegram: true, muted: ['grade'] }));
    expect(prefs.categories.find((c: { key: string }) => c.key === 'grade').telegram).toBe(false);
    const ok = await telegramAllowed([
      { userId: s.parent.user.id, kind: 'grade.new' },
      { userId: s.parent.user.id, kind: 'attendance' },
      { userId: s.parent.user.id, kind: 'location.request' },
    ]);
    expect([...ok].sort()).toEqual([`${s.parent.user.id}|attendance`, `${s.parent.user.id}|location.request`]);
  });
});

describe('certificate verification (QR), tariffs, exports', () => {
  it('a verified certificate is shared for public checking by its owner, a linked parent or the administration — and can be stopped', async () => {
    const s = await school();
    const up = await s.student.client.upload('/api/certificates', { title: 'Matematika olimpiadasi — 1-o‘rin', issuer: 'Viloyat XTB', issuedOn: '2026-05-20' }, [
      { name: 'diplom.jpg', type: 'image/jpeg', data: TEST_JPEG },
    ]);
    expect(up.statusCode, up.body).toBe(201);
    const cert = json(up).item;
    expect(cert.number).toBeGreaterThanOrEqual(1001);
    expect(cert.verifyCode).toBeNull();
    // Not verified by the school yet → nothing to share.
    expect((await s.student.client.post(`/api/certificates/${cert.id}/share`)).statusCode).toBe(409);
    expect((await s.admin.client.post(`/api/admin/certificates/${cert.id}/review`, { status: 'verified' })).statusCode).toBe(200);
    // Teachers and other pupils never publish someone's certificate.
    expect((await s.teacher.client.post(`/api/certificates/${cert.id}/share`)).statusCode).not.toBe(200);
    expect((await s.stranger.client.post(`/api/certificates/${cert.id}/share`)).statusCode).not.toBe(200);
    const shared = json(await s.parent.client.post(`/api/certificates/${cert.id}/share`));
    expect(shared.code).toMatch(/^[A-Za-z0-9_-]{20}$/);
    expect(shared.url).toBe(`http://localhost:5173/verify/${shared.code}`);
    expect(json(await s.student.client.post(`/api/certificates/${cert.id}/share`)).code).toBe(shared.code); // same code again

    const anon = new Client(app);
    const pub = await anon.get(`/api/public/certificates/${shared.code}`);
    expect(pub.statusCode).toBe(200);
    expect(json(pub).certificate).toEqual({
      number: cert.number,
      title: 'Matematika olimpiadasi — 1-o‘rin',
      issuer: 'Viloyat XTB',
      issuedOn: '2026-05-20',
      verifiedAt: expect.any(String),
      holder: 'Anvar K.',
    });
    expect(pub.body).not.toContain('Karimov'); // a short name, never the pupil's full name
    expect(pub.body).not.toMatch(/fileId|storageKey|ownerId|classId|login/);
    const qr = await anon.get(`/api/public/certificates/${shared.code}/qr.svg`);
    expect(qr.statusCode).toBe(200);
    expect(qr.headers['content-type']).toContain('image/svg+xml');
    expect(qr.body.startsWith('<svg')).toBe(true);
    expect(await db.select().from(auditLogs).where(eq(auditLogs.action, 'certificate.share'))).toHaveLength(1);

    // Stopped → the old link and its QR code stop working at once.
    expect((await s.student.client.del(`/api/certificates/${cert.id}/share`)).statusCode).toBe(200);
    expect((await anon.get(`/api/public/certificates/${shared.code}`)).statusCode).toBe(404);
    expect((await anon.get(`/api/public/certificates/${shared.code}/qr.svg`)).statusCode).toBe(404);
    expect((await anon.get(`/api/public/certificates/${'A'.repeat(20)}`)).statusCode).toBe(404);
    expect((await anon.get('/robots.txt')).body).toContain('Disallow: /verify/');
  });

  it('the platform owner edits a tariff’s title, length and features; checked on the server; others cannot', async () => {
    const s = await school();
    const owner = await ownerClient(app);
    // Tariffs are the platform's: a teacher and a school's director are refused.
    for (const c of [s.teacher.client, s.admin.client]) expect((await c.patch('/api/platform/plans/1m', { months: 2 })).statusCode).toBe(403);
    expect((await owner.client.patch('/api/platform/plans/1m', { months: 0 })).statusCode).toBe(400);
    expect((await owner.client.patch('/api/platform/plans/1m', { title: 'x' })).statusCode).toBe(400);
    expect((await owner.client.patch('/api/platform/plans/1m', { features: Array.from({ length: 9 }, (_, i) => `Imkoniyat ${i + 1}`) })).statusCode).toBe(400);
    const ok = await owner.client.patch('/api/platform/plans/1m', { title: 'Oylik', months: 1, features: ['3 oylik baho va davomat tarixi', '  Ziyo AI   ko‘proq  ', ''] });
    expect(ok.statusCode, ok.body).toBe(200);
    const pub = json(await new Client(app).get('/api/public/plans'));
    expect(pub.items[0]).toMatchObject({ id: '1m', title: 'Oylik', months: 1, priceSom: 25_000, features: ['3 oylik baho va davomat tarixi', 'Ziyo AI ko‘proq'] });
    const [log] = await asPlatform(() => db.select().from(auditLogs).where(eq(auditLogs.action, 'plan.update')));
    expect(log?.meta).toMatchObject({ title: { from: '1 oy', to: 'Oylik' }, features: 2 });
  });

  it('exports: accounts (administration only, never a password) and a journal’s grades/attendance (its own teacher) as XLSX/CSV, audited', async () => {
    const s = await school();
    await applyPlatformOwner({ login: 'platforma', password: 'TestOnly-Owner-2026', fullName: 'Platforma egasi' });
    const day = '2026-11-10';
    expect(
      (await s.teacher.client.post('/api/teacher/grades', { assignmentId: s.ta.id, gradedOn: day, entries: [{ studentId: s.student.user.id, value: 5, comment: '=HYPERLINK("http://x")' }] }))
        .statusCode,
    ).toBe(201);
    expect(
      (await s.teacher.client.put('/api/teacher/attendance', { assignmentId: s.ta.id, date: day, entries: [{ studentId: s.student.user.id, status: 'left_early', note: '3-darsdan keyin' }] }))
        .statusCode,
    ).toBe(200);

    // Accounts: only the administration; no password, hash or temporary password; never the platform owner.
    expect((await s.teacher.client.get('/api/admin/export/users?format=csv')).statusCode).toBe(403);
    const csv = await s.admin.client.get('/api/admin/export/users?format=csv');
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toMatch(/attachment; .*foydalanuvchilar-\d{4}-\d{2}-\d{2}\.csv/);
    expect(csv.body.startsWith('﻿F.I.Sh.;Rol;Login;Sinf;Telefon;Holat;Oxirgi kirish;Yaratilgan')).toBe(true);
    expect(csv.body).toContain('Karimov Anvar;O‘quvchi;student1;7-A');
    expect(csv.body).not.toContain(PASSWORD);
    expect(csv.body).not.toMatch(/\$argon2|\$scrypt|password|parol/i);
    expect(csv.body).not.toContain('platforma');
    const xlsx = await s.admin.client.get('/api/admin/export/users?format=xlsx&role=student');
    expect(xlsx.statusCode).toBe(200);
    expect(xlsx.rawPayload.subarray(0, 2).toString('latin1')).toBe('PK');

    // A journal: its teacher or the administration — not another teacher, a pupil or a parent.
    const grades = await s.teacher.client.get(`/api/export/grades?assignmentId=${s.ta.id}&from=2026-11-01&to=2026-11-30&format=csv`);
    expect(grades.statusCode).toBe(200);
    expect(grades.body).toContain('2026-11-10;Karimov Anvar;5;Dars;');
    // A comment that looks like a formula is written as text, never run by a spreadsheet.
    expect(grades.body).toContain(`"'=HYPERLINK(""http://x"")"`);
    for (const who of [s.teacher2, s.student, s.parent]) expect((await who.client.get(`/api/export/grades?assignmentId=${s.ta.id}&format=csv`)).statusCode).toBe(403);
    const att = await s.admin.client.get(`/api/export/attendance?assignmentId=${s.ta.id}&from=2026-11-01&to=2026-11-30&format=csv`);
    expect(att.body).toContain('2026-11-10;Karimov Anvar;Erta ketdi;3-darsdan keyin');
    expect((await s.teacher.client.get(`/api/export/attendance?assignmentId=${s.ta.id}&from=2026-11-30&to=2026-11-01`)).statusCode).toBe(400);

    const logged = (await db.select().from(auditLogs)).filter((l) => l.action.startsWith('export.')).map((l) => l.action);
    expect(logged.sort()).toEqual(['export.attendance', 'export.grades', 'export.users', 'export.users']);
  });
});
