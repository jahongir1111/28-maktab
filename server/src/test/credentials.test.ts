import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { parentLinks, users } from '@m28/core/db/schema.js';
import { waitForJob } from '@m28/core/services/imports.js';
import { type Client as ApiClient, Client, json, makeApp, resetData, userClient } from './helpers.js';

/** Logins and temporary passwords: unique, random, hashed, one-time, expiring, never shown to others (TEST-ONLY data). */
let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(resetData);

const csv = (rows: string[][]) => Buffer.from(rows.map((r) => r.join(';')).join('\n'), 'utf8');

async function importStudents(admin: ApiClient, rows: string[][]) {
  const up = await admin.upload('/api/admin/imports', { kind: 'students' }, [{ name: `oquvchilar-${rows.length}.csv`, data: csv(rows) }]);
  expect(up.statusCode, up.body).toBe(201);
  const id = json(up).job.id as string;
  await admin.post(`/api/admin/imports/${id}/commit`);
  await waitForJob(id);
  const lines = (await admin.get(`/api/admin/imports/${id}/credentials.csv`)).body.replace(/^﻿/, '').split(/\r?\n/).slice(1).filter(Boolean);
  // fullName;role;class;login;password
  return { id, creds: lines.map((l) => l.split(';')).map((c) => ({ fullName: c[0]!, login: c[3]!, password: c[4]! })) };
}

describe('logins', () => {
  it('never repeat: namesakes in different classes get «familiya.ism», «familiya.ism2»…; an existing login cannot be taken', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const rows = [['F.I.Sh.', 'Sinf']];
    for (let i = 0; i < 12; i++) rows.push(['Aliyev Vali Karimovich', `${5 + (i % 6)}-${'ABCDEF'[i % 6]}`]);
    rows.push(['O‘tkirova Gʻuncha', '7-A'], ['Шарипов Ислом', '7-A']);
    const { creds } = await importStudents(admin, rows);
    const logins = creds.map((c) => c.login);
    expect(new Set(logins).size).toBe(logins.length);
    expect(logins.slice(0, 3)).toEqual(['aliyev.vali', 'aliyev.vali2', 'aliyev.vali3']);
    // Apostrophes and Cyrillic are transliterated to plain Latin.
    expect(logins).toEqual(expect.arrayContaining([expect.stringMatching(/^otkirova\.guncha$/), expect.stringMatching(/^[a-z.]+$/)]));
    for (const l of logins) expect(l).toMatch(/^[a-z0-9._-]{3,40}$/);
    const taken = await admin.post('/api/admin/users', { role: 'teacher', fullName: 'Boshqa Odam', login: 'aliyev.vali' });
    expect(taken.statusCode).toBe(409);
    // A second import of the same people creates no new accounts (they are found, not duplicated).
    const again = await admin.upload('/api/admin/imports', { kind: 'students' }, [{ name: 'qayta.csv', data: csv(rows) }]);
    await waitForJob(json(again).job.id);
    expect(json(await admin.get(`/api/admin/imports/${json(again).job.id}`)).job.report.totals.create).toBe(0);
  });

  it('an account created by hand without a login gets the next free «familiya.ism» — shown before saving', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const suggest = async (fullName: string) => json(await admin.get(`/api/admin/users/login-suggestion?fullName=${encodeURIComponent(fullName)}`)).login;
    expect(await suggest('Gʻaniyev Oʻtkir Rustamovich')).toBe('ganiyev.otkir');
    const first = json(await admin.post('/api/admin/users', { role: 'student', fullName: 'Gʻaniyev Oʻtkir Rustamovich' }));
    expect(first.user.login).toBe('ganiyev.otkir');
    expect(first.temporaryPassword).toMatch(/^[a-z]{6}[2-9]{4}$/);
    // The namesake gets «…2»; a login that only starts the same way («ganiyev.otkirbek») does not count.
    expect(json(await admin.post('/api/admin/users', { role: 'teacher', fullName: 'Ganiyev Otkirbek', login: 'ganiyev.otkirbek' })).user.login).toBe('ganiyev.otkirbek');
    expect(await suggest('Ganiyev Otkir')).toBe('ganiyev.otkir2');
    expect(json(await admin.post('/api/admin/users', { role: 'student', fullName: 'Ganiyev Otkir', login: '' })).user.login).toBe('ganiyev.otkir2');
    // Typed logins are checked as before; an existing account is never reused.
    expect((await admin.post('/api/admin/users', { role: 'student', fullName: 'Boshqa Bola', login: 'ganiyev.otkir' })).statusCode).toBe(409);
    expect((await admin.post('/api/admin/users', { role: 'student', fullName: 'Boshqa Bola', login: 'Yomon Login!' })).statusCode).toBe(400);
    // Several created at the same moment still get different logins.
    const many = await Promise.all(Array.from({ length: 5 }, () => admin.post('/api/admin/users', { role: 'student', fullName: 'Nazarov Bek' })));
    expect(many.map((r) => r.statusCode)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(many.map((r) => json(r).user.login)).size).toBe(5);
    // Only administrators may ask.
    const teacher = await userClient(app, 'teacher', 'teacher1');
    expect((await teacher.client.get('/api/admin/users/login-suggestion?fullName=Nazarov%20Bek')).statusCode).toBe(403);
  });
});

describe('temporary passwords', () => {
  it('are random, stored only as a scrypt hash, nowhere in plain text, and must be changed at first sign-in', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const { id, creds } = await importStudents(admin, [
      ['F.I.Sh.', 'Sinf'],
      ['Rahimov Rustam', '8-A'],
      ['Saidova Sevara', '8-A'],
    ]);
    const [a, b] = creds as [(typeof creds)[0], (typeof creds)[0]];
    expect(a.password).toMatch(/^[a-z]{6}[2-9]{4}$/);
    expect(a.password).not.toBe(b.password);
    const row = await db.query.users.findFirst({ where: eq(users.login, a.login) });
    expect(row!.passwordHash).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(row!.passwordHash).not.toContain(a.password);
    expect(row!.tempPasswordExpiresAt!.getTime() - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
    // Not in the import job, the audit log or any other table's text.
    const dump = await db.execute(sql`select string_agg(t::text, ' ') as all from (
      select import_jobs::text as t from import_jobs union all select audit_logs::text from audit_logs union all select users::text from users) x`);
    expect(String((dump.rows[0] as { all: string }).all)).not.toContain(a.password);
    expect(json(await admin.get(`/api/admin/imports/${id}`)).job).not.toHaveProperty('undo');

    const c = new Client(app);
    const first = await c.post('/api/auth/login', { login: a.login, password: a.password });
    expect(json(first).user.mustChangePassword).toBe(true);
    expect((await c.post('/api/auth/change-password', { currentPassword: a.password, newPassword: 'OzimningParolim2026' })).statusCode).toBe(200);
    const after = await db.query.users.findFirst({ where: eq(users.login, a.login) });
    expect([after!.mustChangePassword, after!.tempPasswordExpiresAt]).toEqual([false, null]);
    expect((await new Client(app).post('/api/auth/login', { login: a.login, password: a.password })).statusCode).toBe(401);
  });

  it('stop working after the set days — and only someone who knows the password learns that', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const { creds } = await importStudents(admin, [
      ['F.I.Sh.', 'Sinf'],
      ['Toshmatov Sardor', '9-B'],
    ]);
    const s = creds[0]!;
    await db
      .update(users)
      .set({ tempPasswordExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(users.login, s.login));
    const wrong = await new Client(app).post('/api/auth/login', { login: s.login, password: 'notogri1234' });
    expect([wrong.statusCode, json(wrong).error.code]).toEqual([401, 'invalid_credentials']);
    const expired = await new Client(app).post('/api/auth/login', { login: s.login, password: s.password });
    expect([expired.statusCode, json(expired).error.code]).toEqual([403, 'temp_password_expired']);
    expect(json(expired).error.message).toBe('Vaqtinchalik parolning muddati tugagan. Maktab ma’muriyatidan yangi parol so‘rang.');
    // The administrator issues a new one: shown once, old sessions ended, valid again for the set days.
    const user = await db.query.users.findFirst({ where: eq(users.login, s.login) });
    const reset = json(await admin.post(`/api/admin/users/${user!.id}/reset-password`));
    expect(reset.temporaryPassword).toMatch(/^[a-z]{6}[2-9]{4}$/);
    expect((await new Client(app).post('/api/auth/login', { login: s.login, password: reset.temporaryPassword })).statusCode).toBe(200);
    // The user list never carries a password or its hash.
    const listed = JSON.stringify(json(await admin.get('/api/admin/users?role=student&limit=50')));
    expect(listed).not.toMatch(/passwordHash|scrypt\$|temporaryPassword/);
  });

  it('a parent sees the verified child’s login, never a password; cannot reset it or read login slips', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const { id, creds } = await importStudents(admin, [
      ['F.I.Sh.', 'Sinf'],
      ['Qodirova Zarina', '6-A'],
    ]);
    const child = await db.query.users.findFirst({ where: eq(users.login, creds[0]!.login) });
    const parent = await userClient(app, 'parent', 'parent-z');
    await db.insert(parentLinks).values({ parentId: parent.user.id, studentId: child!.id, via: 'import' });
    const kids = JSON.stringify(json(await parent.client.get('/api/parent/children')));
    const overview = JSON.stringify(json(await parent.client.get(`/api/students/${child!.id}/overview`)));
    expect(overview).toContain(creds[0]!.login);
    for (const text of [kids, overview]) {
      expect(text).not.toContain(creds[0]!.password);
      expect(text).not.toMatch(/passwordHash|scrypt\$|temporaryPassword|"password"/);
    }
    expect((await parent.client.post(`/api/admin/users/${child!.id}/reset-password`)).statusCode).toBe(403);
    expect((await parent.client.get(`/api/admin/imports/${id}/credentials.csv`)).statusCode).toBe(403);
    // Another family's child: nothing at all.
    const other = await userClient(app, 'student', 'boshqa-bola');
    expect([403, 404]).toContain((await parent.client.get(`/api/students/${other.user.id}/overview`)).statusCode);
  });
});
