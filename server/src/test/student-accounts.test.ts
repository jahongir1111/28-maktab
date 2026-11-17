import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { asPlatform, db, pool, withSchool } from '@m28/core/db/index.js';
import { auditLogs, schoolSettings, schools, users } from '@m28/core/db/schema.js';
import { waitForJob } from '@m28/core/services/imports.js';
import { getLoginStyle, getStudentPasswordHash } from '@m28/core/services/school.js';
import { createUser } from '@m28/core/services/users.js';
import { verifyPassword } from '@m28/core/lib/password.js';
import { Client, json, makeApp, PASSWORD, resetData, userClient } from './helpers.js';

/**
 * How a school's student accounts are made (Ma’muriyat → «Maktab va sozlamalar»): the login style of new
 * accounts («familiya.ism» / «ism.familiya»), a common first password for students — kept only as a hash,
 * a temporary password that must be changed and cannot be kept — and applying both to students who have
 * not signed in yet. TEST-ONLY passwords.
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

const COMMON = 'TestOnly-Umumiy-2026';
const OWN = 'TestOnly-Shaxsiy-77';
const S = '/api/admin/settings/student-accounts';
const csv = (rows: string[][]) => Buffer.from(rows.map((r) => r.join(';')).join('\n'), 'utf8');

async function importStudents(admin: Client, rows: string[][]) {
  const up = await admin.upload('/api/admin/imports', { kind: 'students' }, [{ name: `oquvchilar-${rows.length}.csv`, data: csv(rows) }]);
  expect(up.statusCode, up.body).toBe(201);
  const id = json(up).job.id as string;
  await admin.post(`/api/admin/imports/${id}/commit`);
  await waitForJob(id);
  const lines = (await admin.get(`/api/admin/imports/${id}/credentials.csv`)).body.replace(/^﻿/, '').split(/\r?\n/).slice(1).filter(Boolean);
  return lines.map((l) => l.split(';').map((c) => c.replace(/^"|"$/g, ''))).map((c) => ({ fullName: c[0]!, login: c[3]!, password: c[4]! }));
}

async function signIn(login: string, password: string) {
  const c = new Client(app);
  const res = await c.post('/api/auth/login', { login, password });
  return { c, res };
}

describe('login style of new accounts', () => {
  it('«ism.familiya» once the administrator chooses it: the suggestion, creation by hand and imports follow; existing logins stay', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const before = await createUser(null, { role: 'student', fullName: 'Esanov Rustam Akmalovich' });
    expect(before.user.login).toBe('esanov.rustam');

    let st = json(await admin.get(S));
    expect(st).toMatchObject({ loginStyle: 'familiya.ism', example: 'esanov.rustam', commonPassword: false, waitingStudents: 1 });
    expect((await admin.put(`${S}/login-style`, { loginStyle: 'rustam.esanov' })).statusCode).toBe(400);
    st = json(await admin.put(`${S}/login-style`, { loginStyle: 'ism.familiya' }));
    expect(st).toMatchObject({ loginStyle: 'ism.familiya', example: 'rustam.esanov' });

    const suggest = async (fullName: string) => json(await admin.get(`/api/admin/users/login-suggestion?fullName=${encodeURIComponent(fullName)}`)).login;
    expect(await suggest('Esanov Rustam Akmalovich')).toBe('rustam.esanov');
    expect(await suggest('Gʻaniyev Oʻtkir')).toBe('otkir.ganiyev');
    expect(json(await admin.post('/api/admin/users', { role: 'student', fullName: 'Esanov Rustam' })).user.login).toBe('rustam.esanov');
    expect(json(await admin.post('/api/admin/users', { role: 'teacher', fullName: 'Esanov Rustam' })).user.login).toBe('rustam.esanov2');
    // A one-word name gives that word; typed logins are taken as typed.
    expect(json(await admin.post('/api/admin/users', { role: 'student', fullName: 'Madinabonu' })).user.login).toBe('madinabonu');
    expect(json(await admin.post('/api/admin/users', { role: 'student', fullName: 'Sobirov Anvar', login: 'anvar2012' })).user.login).toBe('anvar2012');

    const creds = await importStudents(admin, [
      ['F.I.Sh.', 'Sinf'],
      ['Karimova Dilnoza Bahodirovna', '7-A'],
      ['Шарипов Ислом', '7-A'],
      ['Esanova Zarina', '8-B'],
    ]);
    expect(creds.map((c) => c.login)).toEqual(['dilnoza.karimova', 'islom.sharipov', 'zarina.esanova']);
    // The account made before the change keeps its login.
    expect((await db.query.users.findFirst({ where: eq(users.id, before.user.id) }))?.login).toBe('esanov.rustam');
    expect(await db.query.auditLogs.findFirst({ where: eq(auditLogs.action, 'school.login_style') })).toMatchObject({ meta: { from: 'familiya.ism', to: 'ism.familiya' } });
  });

  it('only administrators see or change these settings', async () => {
    const { client: teacher } = await userClient(app, 'teacher', 'teacher1');
    const { client: student } = await userClient(app, 'student', 'student1');
    for (const c of [teacher, student]) {
      expect((await c.get(S)).statusCode).toBe(403);
      expect((await c.put(`${S}/login-style`, { loginStyle: 'ism.familiya' })).statusCode).toBe(403);
      expect((await c.put(`${S}/password`, { password: COMMON })).statusCode).toBe(403);
      expect((await c.del(`${S}/password`)).statusCode).toBe(403);
      expect((await c.post(`${S}/apply`, { password: false, logins: true })).statusCode).toBe(403);
    }
    expect(await getStudentPasswordHash()).toBeNull();
    expect((await new Client(app).get(S)).statusCode).toBe(401);
  });
});

describe('common first password for students', () => {
  it('is kept only as a hash, given to new students as a temporary password, must be changed and cannot be kept', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    expect(json(await admin.put(`${S}/password`, { password: 'qisqa1' })).error.code).toBe('weak_password');
    const set = await admin.put(`${S}/password`, { password: COMMON });
    expect(set.statusCode, set.body).toBe(200);
    expect(json(set)).toMatchObject({ commonPassword: true });
    expect(json(set).commonPasswordSetAt).toBeTruthy();
    // Neither the password nor its hash ever leaves the server or reaches the audit log.
    const stored = await db.query.schoolSettings.findFirst();
    expect(stored?.studentPasswordHash).toBeTruthy();
    expect(stored?.studentPasswordHash).not.toContain(COMMON);
    expect(await verifyPassword(COMMON, stored!.studentPasswordHash!)).toBe(true);
    for (const body of [set.body, (await admin.get(S)).body]) {
      expect(body).not.toContain(COMMON);
      expect(body).not.toContain(stored!.studentPasswordHash!);
    }
    const audits = JSON.stringify(await db.select().from(auditLogs));
    expect(audits).toContain('school.student_password_set');
    expect(audits).not.toContain(COMMON);
    expect(audits).not.toContain(stored!.studentPasswordHash!);

    // A student created by hand gets it (the answer says so instead of showing a password); a teacher does not.
    const made = json(await admin.post('/api/admin/users', { role: 'student', fullName: 'Esanov Rustam' }));
    expect(made).toMatchObject({ commonPassword: true });
    expect(made.temporaryPassword).toBeUndefined();
    const teacher = json(await admin.post('/api/admin/users', { role: 'teacher', fullName: 'Ustoz Bir' }));
    expect(teacher.temporaryPassword).toMatch(/\S{8,}/);
    expect(teacher.commonPassword).toBeUndefined();

    // Imported students too: their slips say «common password» instead of showing one; teachers' slips are unchanged.
    const creds = await importStudents(admin, [
      ['F.I.Sh.', 'Sinf'],
      ['Karimova Dilnoza', '7-A'],
    ]);
    expect(creds).toEqual([{ fullName: 'Karimova Dilnoza', login: 'karimova.dilnoza', password: 'maktabning umumiy boshlang‘ich paroli' }]);
    const pdf = await admin.get(`/api/admin/imports/${json(await admin.get('/api/admin/imports')).items[0].id}/credentials.pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');

    // Signing in with it works only to set one's own password — not the same one, not the common one later.
    const { c, res } = await signIn('karimova.dilnoza', COMMON);
    expect(res.statusCode, res.body).toBe(200);
    expect(json(res).user.mustChangePassword).toBe(true);
    expect((await c.get('/api/admin/users')).statusCode).toBe(403);
    expect(json(await c.get('/api/notifications')).error.code).toBe('must_change_password');
    expect((await c.post('/api/auth/change-password', { currentPassword: COMMON, newPassword: COMMON })).statusCode).toBe(400);
    const changed = await c.post('/api/auth/change-password', { currentPassword: COMMON, newPassword: OWN });
    expect(changed.statusCode, changed.body).toBe(200);
    expect((await c.get('/api/notifications')).statusCode).toBe(200);
    const back = await c.post('/api/auth/change-password', { currentPassword: OWN, newPassword: COMMON });
    expect(back.statusCode).toBe(400);
    expect(json(back).error.code).toBe('common_password');
    expect((await signIn('karimova.dilnoza', COMMON)).res.statusCode).toBe(401);
    expect((await signIn('esanov.rustam', COMMON)).res.statusCode).toBe(200);

    // Expired like any temporary password.
    await db
      .update(users)
      .set({ tempPasswordExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(users.login, 'esanov.rustam'));
    expect(json((await signIn('esanov.rustam', COMMON)).res).error.code).toBe('temp_password_expired');

    // Turned off: new students get their own random temporary password again.
    expect(json(await admin.del(`${S}/password`))).toMatchObject({ commonPassword: false, commonPasswordSetAt: null });
    expect(await getStudentPasswordHash()).toBeNull();
    expect(json(await admin.post('/api/admin/users', { role: 'student', fullName: 'Yangi Bola' })).temporaryPassword).toMatch(/\S{8,}/);
    expect(JSON.stringify(await db.select().from(auditLogs))).toContain('school.student_password_cleared');
  });
});

describe('applying to students who have not signed in yet', () => {
  it('gives them the common password and remakes automatic logins; own passwords, typed logins and other schools stay', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    // Another school's account already holds «rustam.esanov»: logins are unique on the whole platform.
    const other = '00000000-0000-4000-8000-0000000000b2';
    await asPlatform(() => db.insert(schools).values({ id: other, name: 'Boshqa maktab', status: 'active', activatedAt: new Date() }));
    const foreign = await withSchool(other, () => createUser(null, { role: 'student', fullName: 'Esanov Rustam', login: 'rustam.esanov' }));
    await withSchool(other, () => db.insert(schoolSettings).values({ schoolId: other, loginStyle: 'familiya.ism' }));

    const a = (await createUser(null, { role: 'student', fullName: 'Esanov Rustam' })).user;
    const b = (await createUser(null, { role: 'student', fullName: 'Esanov Rustam Olimovich' })).user;
    const typed = (await createUser(null, { role: 'student', fullName: 'Qodirova Malika', login: 'malika2010' })).user;
    const single = (await createUser(null, { role: 'student', fullName: 'Madinabonu' })).user;
    const { user: active } = await userClient(app, 'student', 'toirov.sardor', { fullName: 'Toirov Sardor' });
    const gone = (await createUser(null, { role: 'student', fullName: 'Ketgan Bola' })).user;
    await db.update(users).set({ isActive: false }).where(eq(users.id, gone.id));
    const teacher = (await createUser(null, { role: 'teacher', fullName: 'Ustoz Ikki' })).user;
    expect([a.login, b.login]).toEqual(['esanov.rustam', 'esanov.rustam2']);

    expect((await admin.post(`${S}/apply`, { password: false, logins: false })).statusCode).toBe(400);
    const none = await admin.post(`${S}/apply`, { password: true, logins: false });
    expect(none.statusCode).toBe(409);
    expect(json(none).error.code).toBe('no_common_password');

    await admin.put(`${S}/login-style`, { loginStyle: 'ism.familiya' });
    await admin.put(`${S}/password`, { password: COMMON });
    expect(json(await admin.get(S)).waitingStudents).toBe(4);
    const res = await admin.post(`${S}/apply`, { password: true, logins: true });
    expect(res.statusCode, res.body).toBe(200);
    const r = json(res);
    expect(r.students).toBe(4);
    expect(r.passwords).toBe(4);
    expect(r.logins.map((x: { from: string; to: string }) => `${x.from}→${x.to}`).sort()).toEqual(['esanov.rustam2→rustam.esanov3', 'esanov.rustam→rustam.esanov2']);
    expect(res.body).not.toContain(COMMON);

    const loginOf = async (id: string) => (await db.query.users.findFirst({ where: eq(users.id, id) }))!.login;
    expect(await loginOf(typed.id)).toBe('malika2010');
    expect(await loginOf(single.id)).toBe('madinabonu');
    expect(await loginOf(active.id)).toBe('toirov.sardor');
    expect(await loginOf(teacher.id)).toBe(teacher.login);
    expect(await asPlatform(async () => (await db.query.users.findFirst({ where: eq(users.id, foreign.user.id) }))!.login)).toBe('rustam.esanov');

    // The renamed students and the others waiting sign in with the common password; the old login is gone.
    for (const login of ['rustam.esanov2', 'rustam.esanov3', 'malika2010', 'madinabonu']) {
      const { res: s } = await signIn(login, COMMON);
      expect(s.statusCode, `${login}: ${s.body}`).toBe(200);
      expect(json(s).user.mustChangePassword).toBe(true);
    }
    expect((await signIn('esanov.rustam', COMMON)).res.statusCode).toBe(401);
    // Their own password and the inactive account are untouched.
    expect((await signIn('toirov.sardor', PASSWORD)).res.statusCode).toBe(200);
    expect((await signIn('toirov.sardor', COMMON)).res.statusCode).toBe(401);
    expect((await signIn(gone.login, COMMON)).res.statusCode).toBe(401);

    const changes = await db.select().from(auditLogs).where(eq(auditLogs.action, 'user.login_change'));
    expect(changes).toHaveLength(2);
    const summary = await db.query.auditLogs.findFirst({ where: and(eq(auditLogs.action, 'school.students_applied')) });
    expect(summary?.meta).toMatchObject({ students: 4, passwords: 4, logins: 2, style: 'ism.familiya' });
    expect(JSON.stringify(await db.select().from(auditLogs))).not.toContain(COMMON);

    // Applying again changes no login (they are already in the style).
    expect(json(await admin.post(`${S}/apply`, { password: false, logins: true })).logins).toEqual([]);
    // The other school keeps its own settings.
    expect(await withSchool(other, () => getLoginStyle())).toBe('familiya.ism');
    expect(await withSchool(other, () => getStudentPasswordHash())).toBeNull();
  });
});
