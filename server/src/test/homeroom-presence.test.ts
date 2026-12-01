import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AddressInfo } from 'node:net';
import { and, eq } from 'drizzle-orm';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { auditLogs, classes, notifications } from '@m28/core/db/schema.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { Client, json, makeApp, PASSWORD, resetData, userClient } from './helpers.js';

/**
 * «Sinf rahbari» from the teacher's card (services/homeroom.ts) and «Hozir onlayn» (realtime.ts).
 * TEST-ONLY accounts; the server listens on a random local port for the live streams.
 */
let app: FastifyInstance;
let base = '';
beforeAll(async () => {
  app = await makeApp();
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(resetData);

const notices = (userId: string, kind: string) =>
  asPlatform(() =>
    db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.kind, kind))),
  );
const homeroomOf = async (classId: string) => (await asPlatform(() => db.select({ t: classes.homeroomTeacherId }).from(classes).where(eq(classes.id, classId))))[0]?.t ?? null;

describe('homeroom teacher from the teacher’s card', () => {
  it('assigns, never takes a class over silently, releases; audited and both teachers told', async () => {
    const admin = await userClient(app, 'admin', 'hr-admin');
    const a = json(await admin.client.post('/api/admin/classes', { name: '7-a', gradeLevel: 7 })).item;
    const b = json(await admin.client.post('/api/admin/classes', { name: '8-b', gradeLevel: 8 })).item;
    const t1 = await userClient(app, 'teacher', 'hr-teacher1', { fullName: 'Karimova Dilnoza' });
    const t2 = await userClient(app, 'teacher', 'hr-teacher2', { fullName: 'Aliyev Sardor' });
    const student = await userClient(app, 'student', 'hr-student', { classId: a.id });

    // Nothing yet.
    expect(json(await admin.client.get(`/api/admin/teachers/${t1.user.id}/homeroom`))).toMatchObject({ teacher: { id: t1.user.id, fullName: 'Karimova Dilnoza', isActive: true }, classes: [] });

    // The teacher becomes the homeroom teacher of 7-A.
    const r1 = await admin.client.post(`/api/admin/teachers/${t1.user.id}/homeroom`, { classId: a.id });
    expect(r1.statusCode, r1.body).toBe(200);
    expect(json(r1)).toMatchObject({ changed: true, class: { id: a.id, name: '7-A' }, previous: null });
    expect(await homeroomOf(a.id)).toBe(t1.user.id);
    expect(json(await admin.client.get(`/api/admin/teachers/${t1.user.id}/homeroom`)).classes).toEqual([{ id: a.id, name: '7-A', gradeLevel: 7, studentCount: 1 }]);
    // The accounts list shows it; the class list too.
    const teachers = json(await admin.client.get('/api/admin/users?role=teacher')).items;
    expect(teachers.find((u: { id: string }) => u.id === t1.user.id).homeroomClasses).toEqual(['7-A']);
    expect(teachers.find((u: { id: string }) => u.id === t2.user.id).homeroomClasses).toEqual([]);
    expect(json(await admin.client.get('/api/admin/users?role=student')).items[0].homeroomClasses).toEqual([]);
    expect(json(await admin.client.get('/api/admin/classes')).items.find((c: { id: string }) => c.id === a.id)).toMatchObject({
      homeroomTeacherId: t1.user.id,
      homeroomTeacherName: 'Karimova Dilnoza',
    });
    // The teacher is told and what it opens works at once: their class's report.
    const told = await notices(t1.user.id, 'homeroom.assigned');
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ title: 'Siz 7-A sinfining sinf rahbarisiz', link: '/app/reports' });
    expect(json(await t1.client.get('/api/teacher/homeroom')).items).toEqual([{ id: a.id, name: '7-A' }]);
    expect((await t1.client.get(`/api/reports/class/${a.id}`)).statusCode).toBe(200);
    expect((await t2.client.get(`/api/reports/class/${a.id}`)).statusCode).toBe(403);

    // The same again: nothing changes, nobody is told twice.
    expect(json(await admin.client.post(`/api/admin/teachers/${t1.user.id}/homeroom`, { classId: a.id }))).toMatchObject({ changed: false });
    expect(await notices(t1.user.id, 'homeroom.assigned')).toHaveLength(1);

    // Another teacher for 7-A: refused until confirmed, and the answer says who leads it now.
    const taken = await admin.client.post(`/api/admin/teachers/${t2.user.id}/homeroom`, { classId: a.id });
    expect(taken.statusCode).toBe(409);
    expect(json(taken).error).toMatchObject({ code: 'homeroom_taken', className: '7-A', previousTeacherId: t1.user.id, previousTeacherName: 'Karimova Dilnoza' });
    expect(await homeroomOf(a.id)).toBe(t1.user.id);
    const replaced = await admin.client.post(`/api/admin/teachers/${t2.user.id}/homeroom`, { classId: a.id, replace: true });
    expect(replaced.statusCode, replaced.body).toBe(200);
    expect(json(replaced)).toMatchObject({ changed: true, previous: { id: t1.user.id, fullName: 'Karimova Dilnoza' } });
    expect(await homeroomOf(a.id)).toBe(t2.user.id);
    expect(await notices(t1.user.id, 'homeroom.removed')).toHaveLength(1);
    expect(await notices(t2.user.id, 'homeroom.assigned')).toHaveLength(1);
    expect((await t1.client.get(`/api/reports/class/${a.id}`)).statusCode).toBe(403);

    // A teacher may lead two classes.
    expect((await admin.client.post(`/api/admin/teachers/${t2.user.id}/homeroom`, { classId: b.id })).statusCode).toBe(200);
    expect(json(await admin.client.get(`/api/admin/teachers/${t2.user.id}/homeroom`)).classes.map((c: { name: string }) => c.name)).toEqual(['7-A', '8-B']);

    // Releasing: only the class's own homeroom teacher can be released from it.
    const wrong = await admin.client.del(`/api/admin/teachers/${t1.user.id}/homeroom/${a.id}`);
    expect(wrong.statusCode).toBe(409);
    expect(json(wrong).error.code).toBe('not_homeroom');
    expect((await admin.client.del(`/api/admin/teachers/${t2.user.id}/homeroom/${a.id}`)).statusCode).toBe(200);
    expect(await homeroomOf(a.id)).toBeNull();
    expect(await homeroomOf(b.id)).toBe(t2.user.id);
    expect((await notices(t2.user.id, 'homeroom.removed'))[0]?.body).toContain('7-A sinfi rahbarligidan ozod qildi');

    // Every change is in the audit log, with who was before.
    const log = await asPlatform(() => db.select().from(auditLogs).where(eq(auditLogs.action, 'class.homeroom')));
    expect(log).toHaveLength(4);
    expect(log.map((l) => l.meta)).toContainEqual({ className: '7-A', teacherId: t2.user.id, previousTeacherId: t1.user.id });
    expect(log.every((l) => l.actorId === admin.user.id)).toBe(true);

    // Only the administrator; only an active teacher; only a class of this school.
    expect((await t1.client.post(`/api/admin/teachers/${t1.user.id}/homeroom`, { classId: a.id })).statusCode).toBe(403);
    expect((await student.client.get(`/api/admin/teachers/${t1.user.id}/homeroom`)).statusCode).toBe(403);
    expect((await admin.client.post(`/api/admin/teachers/${student.user.id}/homeroom`, { classId: a.id })).statusCode).toBe(400);
    expect((await admin.client.get(`/api/admin/teachers/${student.user.id}/homeroom`)).statusCode).toBe(404);
    expect((await admin.client.post(`/api/admin/teachers/${t1.user.id}/homeroom`, { classId: '00000000-0000-4000-8000-000000000000' })).statusCode).toBe(404);
    expect((await admin.client.patch(`/api/admin/users/${t1.user.id}`, { isActive: false })).statusCode).toBe(200);
    const off = await admin.client.post(`/api/admin/teachers/${t1.user.id}/homeroom`, { classId: a.id });
    expect(off.statusCode).toBe(400);
    expect(json(off).error.code).toBe('teacher_inactive');
  });

  it('the class form does the same: an active teacher only, and the teachers are told', async () => {
    const admin = await userClient(app, 'admin', 'hr-admin2');
    const t1 = await userClient(app, 'teacher', 'hr-t1');
    const t2 = await userClient(app, 'teacher', 'hr-t2');
    const created = await admin.client.post('/api/admin/classes', { name: '5-v', gradeLevel: 5, homeroomTeacherId: t1.user.id });
    expect(created.statusCode, created.body).toBe(201);
    const cls = json(created).item;
    expect(await notices(t1.user.id, 'homeroom.assigned')).toHaveLength(1);
    // Saving the form again (another field, the same teacher) tells nobody.
    expect((await admin.client.patch(`/api/admin/classes/${cls.id}`, { room: '12', homeroomTeacherId: t1.user.id })).statusCode).toBe(200);
    expect(await notices(t1.user.id, 'homeroom.assigned')).toHaveLength(1);
    // Another teacher from the form: both told, audited.
    expect((await admin.client.patch(`/api/admin/classes/${cls.id}`, { homeroomTeacherId: t2.user.id })).statusCode).toBe(200);
    expect(await notices(t1.user.id, 'homeroom.removed')).toHaveLength(1);
    expect(await notices(t2.user.id, 'homeroom.assigned')).toHaveLength(1);
    expect(await asPlatform(() => db.select().from(auditLogs).where(eq(auditLogs.action, 'class.homeroom')))).toHaveLength(1);
    // A switched-off teacher cannot be chosen — but a form that keeps them (saving the room) still saves.
    expect((await admin.client.patch(`/api/admin/users/${t2.user.id}`, { isActive: false })).statusCode).toBe(200);
    expect((await admin.client.patch(`/api/admin/classes/${cls.id}`, { room: '14', homeroomTeacherId: t2.user.id })).statusCode).toBe(200);
    expect((await admin.client.patch(`/api/admin/classes/${cls.id}`, { homeroomTeacherId: null })).statusCode).toBe(200);
    expect((await admin.client.patch(`/api/admin/classes/${cls.id}`, { homeroomTeacherId: t2.user.id })).statusCode).toBe(400);
    expect((await admin.client.post('/api/admin/classes', { name: '6-a', gradeLevel: 6, homeroomTeacherId: t2.user.id })).statusCode).toBe(400);
  });
});

// ---------------------------------------------------------------- «Hozir onlayn»

type Stream = { events: { event: string; data: any }[]; status: number; close: () => void };

/** Opens /api/events (website: the session cookie; app: a bearer token) and collects the events. */
async function openStream(auth: { cookie?: string; token?: string }): Promise<Stream> {
  const ctrl = new AbortController();
  const headers: Record<string, string> = { accept: 'text/event-stream' };
  if (auth.cookie) headers.cookie = auth.cookie;
  if (auth.token) headers.authorization = `Bearer ${auth.token}`;
  const res = await fetch(`${base}/api/events`, { headers, signal: ctrl.signal });
  const events: Stream['events'] = [];
  const stream: Stream = { events, status: res.status, close: () => ctrl.abort() };
  if (!res.body) return stream;
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buf += dec.decode(value, { stream: true });
        for (let cut = buf.indexOf('\n\n'); cut >= 0; cut = buf.indexOf('\n\n')) {
          const block = buf.slice(0, cut);
          buf = buf.slice(cut + 2);
          const event = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.+)$/m.exec(block)?.[1];
          if (event && data) events.push({ event, data: JSON.parse(data) });
        }
      }
    } catch {
      // aborted
    }
  })();
  return stream;
}

async function until<T>(get: () => T | undefined | false | Promise<T | undefined | false>, ms = 10_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await get();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 60));
  }
}

const lastPresence = (s: Stream) => [...s.events].reverse().find((e) => e.event === 'presence')?.data;

const OWNER_PASSWORD = 'TestOnly-Owner-2026';

describe('«Hozir onlayn» — people with the website or the app open', () => {
  it('counts people (not tabs) per school, website and app; only administrators see the breakdown; open pages are told', async () => {
    const admin = await userClient(app, 'admin', 'on-admin');
    const teacher = await userClient(app, 'teacher', 'on-teacher');
    const student = await userClient(app, 'student', 'on-student');
    const parent = await userClient(app, 'parent', 'on-parent');
    const appLogin = json(await new Client(app).post('/api/auth/login', { login: 'on-student', password: PASSWORD, client: 'mobile' }));
    expect(appLogin.token).toBeTruthy();

    // Nobody has a page open yet (a plain request is not «online»).
    expect(json(await admin.client.get('/api/presence'))).toMatchObject({ scope: 'school', online: 0, byRole: { student: 0, teacher: 0, parent: 0, admin: 0 }, byClient: { web: 0, app: 0 } });
    expect((await fetch(`${base}/api/presence`)).status).toBe(401);
    const anon = await fetch(`${base}/api/public/online`);
    expect(anon.status).toBe(200);
    expect(anon.headers.get('cache-control')).toBe('no-store');
    expect(await anon.json()).toMatchObject({ online: 0 });

    const streams: Stream[] = [];
    try {
      // The student: two website tabs and the app — one person, counted as using the app.
      streams.push(await openStream({ cookie: student.client.cookie }));
      streams.push(await openStream({ cookie: student.client.cookie }));
      streams.push(await openStream({ token: appLogin.token }));
      const t = await openStream({ cookie: teacher.client.cookie });
      streams.push(t);
      const p = await openStream({ cookie: parent.client.cookie });
      streams.push(p);
      expect(streams.every((s) => s.status === 200)).toBe(true);

      const p1 = await until(async () => {
        const d = json(await admin.client.get('/api/presence'));
        return d.online === 3 && d;
      });
      expect(p1).toMatchObject({ byRole: { student: 1, teacher: 1, parent: 1, admin: 0 }, byClient: { web: 2, app: 1 } });
      // Everyone else: the number only.
      const asParent = json(await parent.client.get('/api/presence'));
      expect(asParent).toEqual({ scope: 'school', online: 3, at: expect.any(String) });
      expect(await (await fetch(`${base}/api/public/online`)).json()).toMatchObject({ online: 3 });

      // The administrator opens a page: everyone's open page is told the new number; the administrator the breakdown.
      const a = await openStream({ cookie: admin.client.cookie });
      streams.push(a);
      await until(() => lastPresence(p)?.online === 4);
      expect(lastPresence(p)).toEqual({ online: 4 });
      const detailed = await until(() => lastPresence(a)?.online === 4 && lastPresence(a));
      expect(detailed).toMatchObject({ byRole: { student: 1, teacher: 1, parent: 1, admin: 1 }, byClient: { web: 3, app: 1 } });

      // The teacher closes the page: the others see 3.
      t.close();
      await until(() => lastPresence(p)?.online === 3);
      await until(() => lastPresence(a)?.byRole?.teacher === 0);

      // Signing out ends that person's streams: the parent is no longer counted.
      await parent.client.post('/api/auth/logout');
      await until(async () => json(await admin.client.get('/api/presence')).online === 2);
    } finally {
      for (const s of streams) s.close();
    }
    await until(async () => json(await admin.client.get('/api/presence')).online === 0);
  });

  it('a school sees only its own people; the platform owner sees every school’s', async () => {
    await applyPlatformOwner({ login: 'on-owner', password: OWNER_PASSWORD, fullName: 'Platforma egasi' });
    const owner = new Client(app);
    expect((await owner.post('/api/auth/login', { login: 'on-owner', password: OWNER_PASSWORD })).statusCode).toBe(200);
    // A second school, activated by the owner, with its administrator.
    const appRes = await new Client(app).post('/api/public/school-applications', { schoolName: '12-maktab', region: 'Toshkent', contactName: 'Ali Valiyev', contactPhone: '+998 90 123 45 67' });
    expect(appRes.statusCode, appRes.body).toBe(201);
    const schoolId = json(await owner.post(`/api/platform/applications/${json(appRes).id}/review`, { status: 'approved' })).item.schoolId;
    const act = json(await owner.post(`/api/platform/schools/${schoolId}/activate`, { adminFullName: 'Karimov Bek', adminLogin: 'on-bek' }));
    const bAdmin = new Client(app);
    expect((await bAdmin.post('/api/auth/login', { login: 'on-bek', password: act.admin.temporaryPassword })).statusCode).toBe(200);
    expect((await bAdmin.post('/api/auth/change-password', { currentPassword: act.admin.temporaryPassword, newPassword: 'TestOnly-NewChief-2026' })).statusCode).toBe(200);

    const aStudent = await userClient(app, 'student', 'on-a-student');
    const aTeacher = await userClient(app, 'teacher', 'on-a-teacher');
    const streams = [
      await openStream({ cookie: aStudent.client.cookie }),
      await openStream({ cookie: aTeacher.client.cookie }),
      await openStream({ cookie: bAdmin.cookie }),
      await openStream({ cookie: owner.cookie }),
    ];
    try {
      const mine = await until(async () => {
        const d = json(await aStudent.client.get('/api/presence'));
        return d.online === 2 && d;
      });
      expect(mine.online).toBe(2);
      expect(json(await bAdmin.get('/api/presence'))).toMatchObject({ online: 1, byRole: { admin: 1, student: 0, teacher: 0, parent: 0 } });
      // The owner: the platform (school people only — the owner is not counted) and each school by name.
      const all = json(await owner.get('/api/presence'));
      expect(all).toMatchObject({ scope: 'platform', online: 3, byRole: { student: 1, teacher: 1, admin: 1, parent: 0 } });
      expect(all.schools).toEqual(expect.arrayContaining([expect.objectContaining({ name: '28-Global maktab', online: 2 }), expect.objectContaining({ schoolId, name: '12-maktab', online: 1 })]));
      expect(await (await fetch(`${base}/api/public/online`)).json()).toMatchObject({ online: 3 });
    } finally {
      for (const s of streams) s.close();
    }
  });
});
