import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { auditLogs, notifications, users } from '@m28/core/db/schema.js';
import { schoolToday } from '@m28/core/lib/time.js';
import { Client, json, makeApp, markVerified, resetData, userClient } from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(resetData);

/** Admin builds a minimal school structure through the real API. */
async function setupSchool() {
  const admin = await userClient(app, 'admin', 'admin1');
  const cls = json(await admin.client.post('/api/admin/classes', { name: '7-a', gradeLevel: 7, room: '204' })).item;
  const other = json(await admin.client.post('/api/admin/classes', { name: '8-b', gradeLevel: 8 })).item;
  const subj = json(await admin.client.post('/api/admin/subjects', { name: 'Matematika' })).item;
  const teacher = await userClient(app, 'teacher', 'teacher1');
  const teacher2 = await userClient(app, 'teacher', 'teacher2');
  const student = await userClient(app, 'student', 'student1', { classId: cls.id });
  const student2 = await userClient(app, 'student', 'student2', { classId: other.id });
  const parent = await userClient(app, 'parent', 'parent1');
  const ta = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id })).item;
  const ta2 = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher2.user.id, classId: other.id, subjectId: subj.id })).item;
  return { admin, cls, other, subj, teacher, teacher2, student, student2, parent, ta, ta2 };
}

describe('auth', () => {
  it('rejects bad credentials with a generic message and accepts good ones', async () => {
    await userClient(app, 'admin', 'boss');
    const c = new Client(app);
    const bad = await c.post('/api/auth/login', { login: 'boss', password: 'wrong-pass1' });
    expect(bad.statusCode).toBe(401);
    const unknown = await c.post('/api/auth/login', { login: 'nobody', password: 'wrong-pass1' });
    expect(json(unknown).error.message).toBe(json(bad).error.message);
    const ok = await c.post('/api/auth/login', { login: 'BOSS', password: 'Sinov1234' });
    expect(ok.statusCode).toBe(200);
    // The session cookie and the «known browser» cookie (auth/device.ts): both httpOnly and SameSite=Strict.
    const cookies = [ok.headers['set-cookie']].flat() as string[];
    expect(cookies.map((c) => c.split('=')[0])).toEqual(expect.arrayContaining(['m28_sid', 'm28_dev']));
    for (const cookie of cookies) {
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
    }
    expect(json(await c.get('/api/auth/me')).user.login).toBe('boss');
  });

  it('requires the CSRF header on mutating requests', async () => {
    const c = new Client(app);
    const res = await c.req('POST', '/api/auth/login', { login: 'x', password: 'y' }, { csrf: false });
    expect(res.statusCode).toBe(403);
    expect(json(res).error.code).toBe('csrf');
  });

  it('forces a temporary password to be changed before anything else', async () => {
    const admin = await userClient(app, 'admin', 'admin1');
    const created = json(await admin.client.post('/api/admin/users', { role: 'teacher', login: 'newteacher', fullName: 'Yangi O‘qituvchi' }));
    expect(created.temporaryPassword).toMatch(/^[a-z]{6}\d{4}$/);
    // The temp password must never be persisted in plain text.
    const row = await db.query.users.findFirst({ where: eq(users.login, 'newteacher') });
    expect(row!.passwordHash).not.toContain(created.temporaryPassword);

    const t = new Client(app);
    expect((await t.post('/api/auth/login', { login: 'newteacher', password: created.temporaryPassword })).statusCode).toBe(200);
    const blocked = await t.get('/api/teacher/assignments');
    expect(blocked.statusCode).toBe(403);
    expect(json(blocked).error.code).toBe('must_change_password');

    expect((await t.post('/api/auth/change-password', { currentPassword: created.temporaryPassword, newPassword: 'short' })).statusCode).toBe(400);
    expect((await t.post('/api/auth/change-password', { currentPassword: created.temporaryPassword, newPassword: 'Yangiparol2026' })).statusCode).toBe(200);
    expect((await t.get('/api/teacher/assignments')).statusCode).toBe(200);
  });

  it('password change: the current password is checked first; a password made of the login is refused with the reason', async () => {
    const admin = await userClient(app, 'admin', 'admin2');
    const created = json(await admin.client.post('/api/admin/users', { role: 'teacher', login: 'rustamov.jahongir', fullName: 'Rustamov Jahongir' }));
    const t = new Client(app);
    expect((await t.post('/api/auth/login', { login: 'rustamov.jahongir', password: created.temporaryPassword })).statusCode).toBe(200);

    // A mistyped temporary password is named as such — not reported as a problem of the new one.
    const wrong = await t.post('/api/auth/change-password', { currentPassword: 'notthetemp1234', newPassword: 'Jahongir2026' });
    expect([wrong.statusCode, json(wrong).error.code]).toEqual([400, 'invalid_credentials']);
    expect(json(wrong).error.message).toMatch(/^Vaqtinchalik parol noto‘g‘ri/);

    // The login with digits: refused, and the message names the part of the login.
    const like = await t.post('/api/auth/change-password', { currentPassword: created.temporaryPassword, newPassword: 'Jahongir2026' });
    expect([like.statusCode, json(like).error.code]).toEqual([400, 'weak_password']);
    expect(json(like).error.message).toContain('«jahongir»');

    // The login beside a word of its own is accepted.
    const ok = await t.post('/api/auth/change-password', { currentPassword: created.temporaryPassword, newPassword: 'Jahongir-Quyosh-77' });
    expect(ok.statusCode, ok.body).toBe(200);
    expect((await t.get('/api/teacher/assignments')).statusCode).toBe(200);
  });

  it('deactivation revokes existing sessions immediately', async () => {
    const { admin, teacher } = await setupSchool();
    expect((await teacher.client.get('/api/teacher/assignments')).statusCode).toBe(200);
    await admin.client.patch(`/api/admin/users/${teacher.user.id}`, { isActive: false });
    expect((await teacher.client.get('/api/teacher/assignments')).statusCode).toBe(401);
    const relog = await new Client(app).post('/api/auth/login', { login: 'teacher1', password: 'Sinov1234' });
    expect(relog.statusCode).toBe(401);
  });

  it('locks a login after repeated failures without affecting other logins', async () => {
    await userClient(app, 'teacher', 'victim');
    await userClient(app, 'teacher', 'neighbour');
    const c = new Client(app);
    for (let i = 0; i < 8; i++) expect((await c.post('/api/auth/login', { login: 'victim', password: `wrong${i}pass` })).statusCode).toBe(401);
    const locked = await c.post('/api/auth/login', { login: 'victim', password: 'Sinov1234' });
    expect(locked.statusCode).toBe(429);
    // Another user behind the same IP (e.g. school NAT) is unaffected.
    expect((await new Client(app).post('/api/auth/login', { login: 'neighbour', password: 'Sinov1234' })).statusCode).toBe(200);
  });

  it('logout clears the session', async () => {
    const { client } = await userClient(app, 'student', 'student9');
    expect((await client.post('/api/auth/logout')).statusCode).toBe(200);
    expect((await client.get('/api/auth/me')).statusCode).toBe(401);
    const probe = await client.get('/api/auth/session');
    expect(probe.statusCode).toBe(200);
    expect(json(probe).user).toBeNull();
  });
});

describe('role-based access', () => {
  it('blocks non-admins from admin endpoints', async () => {
    const { teacher, student, parent } = await setupSchool();
    for (const c of [teacher.client, student.client, parent.client]) {
      expect((await c.get('/api/admin/users')).statusCode).toBe(403);
      expect((await c.post('/api/admin/classes', { name: '9-a', gradeLevel: 9 })).statusCode).toBe(403);
    }
    expect((await new Client(app).get('/api/admin/users')).statusCode).toBe(401);
  });

  it('prevents a teacher from touching another teacher’s class', async () => {
    const s = await setupSchool();
    const res = await s.teacher.client.post('/api/teacher/grades', { assignmentId: s.ta2.id, gradedOn: schoolToday(), entries: [{ studentId: s.student2.user.id, value: 5 }] });
    expect(res.statusCode).toBe(403);
    expect((await s.teacher.client.get(`/api/teacher/classes/${s.other.id}/students`)).statusCode).toBe(403);
    // and cannot grade a student from another class through their own assignment
    const sneaky = await s.teacher.client.post('/api/teacher/grades', { assignmentId: s.ta.id, gradedOn: schoolToday(), entries: [{ studentId: s.student2.user.id, value: 5 }] });
    expect(sneaky.statusCode).toBe(400);
  });

  it('students only see their own records', async () => {
    const s = await setupSchool();
    expect((await s.student.client.get(`/api/students/${s.student.user.id}/overview`)).statusCode).toBe(200);
    expect((await s.student.client.get(`/api/students/${s.student2.user.id}/overview`)).statusCode).toBe(403);
    expect((await s.student.client.get(`/api/schedule?classId=${s.other.id}`)).statusCode).toBe(403);
  });
});

describe('parent ⇄ child verification', () => {
  it('links only verified accounts: the parent first, then the child; the code survives the wait', async () => {
    const s = await setupSchool();
    const issued = json(await s.admin.client.post(`/api/admin/students/${s.student.user.id}/parent-code`));
    const notVerified = await s.parent.client.post('/api/parent/link', { code: issued.code });
    expect(notVerified.statusCode).toBe(403);
    expect(json(notVerified).error.code).toBe('verification_required');
    await markVerified(s.parent.user.id);
    const childNotVerified = await s.parent.client.post('/api/parent/link', { code: issued.code });
    expect(childNotVerified.statusCode).toBe(403);
    expect(json(childNotVerified).error.code).toBe('child_not_verified');
    await markVerified(s.student.user.id);
    expect((await s.parent.client.post('/api/parent/link', { code: issued.code })).statusCode).toBe(200);
  });

  it('links only with a valid one-time code', async () => {
    const s = await setupSchool();
    await markVerified(s.parent.user.id, s.student.user.id);
    expect((await s.parent.client.get(`/api/students/${s.student.user.id}/overview`)).statusCode).toBe(403);
    expect((await s.parent.client.post('/api/parent/link', { code: 'AAAA-BBBB-CCCC' })).statusCode).toBe(400);

    const issued = json(await s.admin.client.post(`/api/admin/students/${s.student.user.id}/parent-code`));
    expect(issued.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const linked = await s.parent.client.post('/api/parent/link', { code: issued.code.toLowerCase().replace(/-/g, ' ') });
    expect(linked.statusCode).toBe(200);
    expect(json(linked).child.id).toBe(s.student.user.id);

    expect((await s.parent.client.get(`/api/students/${s.student.user.id}/overview`)).statusCode).toBe(200);
    expect((await s.parent.client.get(`/api/students/${s.student2.user.id}/overview`)).statusCode).toBe(403);

    // single-use
    const parent2 = await userClient(app, 'parent', 'parent2');
    await markVerified(parent2.user.id);
    expect((await parent2.client.post('/api/parent/link', { code: issued.code })).statusCode).toBe(400);
  });

  it('issuing a new code invalidates the previous one', async () => {
    const s = await setupSchool();
    await markVerified(s.parent.user.id, s.student.user.id);
    const first = json(await s.admin.client.post(`/api/admin/students/${s.student.user.id}/parent-code`)).code;
    const second = json(await s.admin.client.post(`/api/admin/students/${s.student.user.id}/parent-code`)).code;
    expect((await s.parent.client.post('/api/parent/link', { code: first })).statusCode).toBe(400);
    expect((await s.parent.client.post('/api/parent/link', { code: second })).statusCode).toBe(200);
  });
});

describe('school workflow and notifications', () => {
  it('homework, grades and attendance reach the student and linked parent exactly once', async () => {
    const s = await setupSchool();
    await markVerified(s.parent.user.id, s.student.user.id);
    const code = json(await s.admin.client.post(`/api/admin/students/${s.student.user.id}/parent-code`)).code;
    await s.parent.client.post('/api/parent/link', { code });

    const due = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const hw = await s.teacher.client.post('/api/teacher/homework', { assignmentId: s.ta.id, title: '12-mashq', description: 'Darslik 45-bet', dueDate: due });
    expect(hw.statusCode).toBe(201);
    expect((await s.teacher.client.post('/api/teacher/homework', { assignmentId: s.ta.id, title: 'Eski', dueDate: '2020-01-01' })).statusCode).toBe(400);

    const g = await s.teacher.client.post('/api/teacher/grades', { assignmentId: s.ta.id, gradedOn: schoolToday(), entries: [{ studentId: s.student.user.id, value: 5, comment: 'A’lo' }] });
    expect(g.statusCode).toBe(201);
    expect((await s.teacher.client.post('/api/teacher/grades', { assignmentId: s.ta.id, gradedOn: schoolToday(), entries: [{ studentId: s.student.user.id, value: 7 }] })).statusCode).toBe(400);

    const att = { assignmentId: s.ta.id, date: schoolToday(), entries: [{ studentId: s.student.user.id, status: 'absent' }] };
    expect((await s.teacher.client.put('/api/teacher/attendance', att)).statusCode).toBe(200);
    expect((await s.teacher.client.put('/api/teacher/attendance', att)).statusCode).toBe(200); // saved twice → one parent alert

    const studentN = json(await s.student.client.get('/api/notifications'));
    expect(studentN.items.map((n: { kind: string }) => n.kind).sort()).toEqual(['grade.new', 'homework.new']);
    const parentN = json(await s.parent.client.get('/api/notifications'));
    expect(parentN.items.map((n: { kind: string }) => n.kind).sort()).toEqual(['attendance', 'grade.new', 'homework.new']);
    expect(parentN.unread).toBe(3);

    // Other class received nothing
    expect(json(await s.student2.client.get('/api/notifications')).items).toHaveLength(0);

    // Overview reflects real data
    const ov = json(await s.parent.client.get(`/api/students/${s.student.user.id}/overview`));
    expect(ov.grades).toHaveLength(1);
    expect(ov.averages[0]).toMatchObject({ subject: 'Matematika', average: 5, count: 1 });
    expect(ov.attendance.summary.absent).toBe(1);
    expect(ov.homework[0].title).toBe('12-mashq');

    // mark read
    await s.parent.client.post('/api/notifications/read', { ids: 'all' });
    expect(json(await s.parent.client.get('/api/notifications')).unread).toBe(0);
  });

  it('grade corrections are audited with the previous value', async () => {
    const s = await setupSchool();
    const [grade] = json(await s.teacher.client.post('/api/teacher/grades', { assignmentId: s.ta.id, gradedOn: schoolToday(), entries: [{ studentId: s.student.user.id, value: 3 }] })).items;
    expect((await s.teacher.client.patch(`/api/teacher/grades/${grade.id}`, { value: 4 })).statusCode).toBe(200);
    const log = await db.query.auditLogs.findFirst({ where: and(eq(auditLogs.action, 'grade.update'), eq(auditLogs.entityId, grade.id)) });
    expect(log?.meta).toMatchObject({ from: 3, to: 4 });
    expect((await s.teacher2.client.patch(`/api/teacher/grades/${grade.id}`, { value: 2 })).statusCode).toBe(403);
  });

  it('schedule rejects a teacher double-booking and notifies the class', async () => {
    const s = await setupSchool();
    const ta3 = json(await s.admin.client.post('/api/admin/assignments', { teacherId: s.teacher.user.id, classId: s.other.id, subjectId: s.subj.id })).item;
    expect((await s.admin.client.put('/api/admin/schedule', { assignmentId: s.ta.id, weekday: 1, lessonNumber: 1, room: '204' })).statusCode).toBe(200);
    const clash = await s.admin.client.put('/api/admin/schedule', { assignmentId: ta3.id, weekday: 1, lessonNumber: 1 });
    expect(clash.statusCode).toBe(409);
    const sched = json(await s.student.client.get(`/api/schedule?classId=${s.cls.id}`)).items;
    expect(sched).toHaveLength(1);
    const n = await db.select().from(notifications).where(eq(notifications.userId, s.student.user.id));
    expect(n.some((x) => x.kind === 'schedule')).toBe(true);
  });

  it('teachers can only announce to their own classes', async () => {
    const s = await setupSchool();
    expect((await s.teacher.client.post('/api/announcements', { title: 'Hammaga', body: 'Salom', audience: 'all' })).statusCode).toBe(403);
    expect((await s.teacher.client.post('/api/announcements', { title: 'Sinfga', body: 'Ertaga test', audience: 'class', classId: s.other.id })).statusCode).toBe(403);
    expect((await s.teacher.client.post('/api/announcements', { title: 'Sinfga', body: 'Ertaga test', audience: 'class', classId: s.cls.id })).statusCode).toBe(201);
    expect(json(await s.student.client.get('/api/announcements')).items).toHaveLength(1);
    expect(json(await s.student2.client.get('/api/announcements')).items).toHaveLength(0);
  });

  it('validates input and reports conflicts cleanly', async () => {
    const s = await setupSchool();
    expect((await s.admin.client.post('/api/admin/classes', { name: '7-A', gradeLevel: 7 })).statusCode).toBe(409);
    expect((await s.admin.client.post('/api/admin/classes', { name: '12-A', gradeLevel: 12 })).statusCode).toBe(400);
    expect((await s.admin.client.post('/api/admin/users', { role: 'student', login: 'bad login!', fullName: 'X Y Z' })).statusCode).toBe(400);
    expect((await s.admin.client.post('/api/admin/users', { role: 'teacher', login: 'student1', fullName: 'Takror' })).statusCode).toBe(409);
    expect((await s.admin.client.get('/api/admin/users/not-a-uuid')).statusCode).toBe(404);
    expect((await s.admin.client.del(`/api/admin/classes/${s.cls.id}`)).statusCode).toBe(409); // has students
  });

  it('stats are real counts', async () => {
    const s = await setupSchool();
    const stats = json(await s.admin.client.get('/api/admin/stats'));
    expect(stats.users).toEqual({ admin: 1, teacher: 2, student: 2, parent: 1 });
    expect(stats.classes).toBe(2);
    expect(stats.grades).toBe(0);
  });
});
