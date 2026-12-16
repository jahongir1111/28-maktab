import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { asPlatform, db, pool, tenantIsolation, withSchool } from '@m28/core/db/index.js';
import { auditLogs, classes, DEFAULT_SCHOOL_ID, notifications, schools, sessions, telegramIdentities, users } from '@m28/core/db/schema.js';
import { createBotOrder, premiumBotUser } from '@m28/core/services/payment-requests.js';
import { createUser } from '@m28/core/services/users.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { Client, json, makeApp, resetData, userClient } from './helpers.js';

/**
 * Several schools on one platform (docs/MULTI_SCHOOL.md): a school joins through an application, only the
 * platform owner activates it (with its first administrator), and from then on each school's people and
 * records are invisible and unwritable to every other school — through the API and in the database
 * itself (row level security). A suspended school's users are signed out and told why.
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

const OWNER_PASSWORD = 'TestOnly-Owner-2026';
const EXPECTED_ISOLATION = process.env.TEST_EXPECT_ISOLATION ?? 'rls';
const NEW_PASSWORD = 'TestOnly-NewChief-2026';

async function ownerClient() {
  const applied = await applyPlatformOwner({ login: 'platforma', password: OWNER_PASSWORD, fullName: 'Platforma egasi' });
  if (applied.status !== 'created') throw new Error(applied.status);
  const c = new Client(app);
  const res = await c.post('/api/auth/login', { login: 'platforma', password: OWNER_PASSWORD });
  if (res.statusCode !== 200) throw new Error(res.body);
  return { client: c, id: applied.userId };
}

/** A second school, from a public application through the owner's approval and activation. */
async function secondSchool(owner: Client) {
  const anon = new Client(app);
  const appRes = await anon.post('/api/public/school-applications', { schoolName: '12-maktab', region: 'Toshkent', contactName: 'Ali Valiyev', contactPhone: '+998 90 123 45 67' });
  expect(appRes.statusCode, appRes.body).toBe(201);
  const approved = json(await owner.post(`/api/platform/applications/${json(appRes).id}/review`, { status: 'approved' })).item;
  expect(approved.status).toBe('approved');
  expect(approved.schoolId).toBeTruthy();
  const schoolId: string = approved.schoolId;
  const listed = json(await owner.get('/api/platform/schools')).items;
  expect(listed.find((s: { id: string }) => s.id === schoolId)).toMatchObject({ name: '12-maktab', status: 'approved', isDefault: false });

  const act = await owner.post(`/api/platform/schools/${schoolId}/activate`, { adminFullName: 'Karimov Bek', adminLogin: 'bek.admin' });
  expect(act.statusCode, act.body).toBe(200);
  expect(act.headers['cache-control']).toBe('no-store');
  const { admin, school } = json(act);
  expect(school.status).toBe('active');
  expect(admin.login).toBe('bek.admin');
  expect(admin.temporaryPassword).toMatch(/\S{8,}/);

  // The administrator signs in with the temporary password and sets their own.
  const c = new Client(app);
  expect((await c.post('/api/auth/login', { login: 'bek.admin', password: admin.temporaryPassword })).statusCode).toBe(200);
  expect((await c.get('/api/admin/users')).statusCode).toBe(403); // the temporary password first
  const changed = await c.post('/api/auth/change-password', { currentPassword: admin.temporaryPassword, newPassword: NEW_PASSWORD });
  expect(changed.statusCode, changed.body).toBe(200);
  const me = json(await c.get('/api/auth/me')).user;
  expect(me).toMatchObject({ role: 'admin', schoolId, schoolName: '12-maktab' });
  return { schoolId, admin: c, adminId: me.id as string };
}

describe('several schools on one platform', () => {
  it('a school is activated only by the owner, with its first administrator — never by itself', async () => {
    const owner = await ownerClient();
    const a = await userClient(app, 'admin', 'admin1');
    const anon = new Client(app);
    const appRes = await anon.post('/api/public/school-applications', { schoolName: '7-maktab', region: 'Buxoro', contactName: 'Vali Aliyev', contactPhone: '+998 91 234 56 78' });
    const appId = json(appRes).id;
    // The school's own pages cannot see or manage schools.
    expect((await a.client.get('/api/platform/schools')).statusCode).toBe(403);
    expect((await a.client.post(`/api/platform/applications/${appId}/review`, { status: 'approved' })).statusCode).toBe(403);
    // Pending: no school yet; approved: a school that nobody can sign in to until it is activated.
    const before = json(await owner.client.get('/api/platform/schools')).items;
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({ id: DEFAULT_SCHOOL_ID, status: 'active', isDefault: true });
    const item = json(await owner.client.post(`/api/platform/applications/${appId}/review`, { status: 'approved' })).item;
    const s = json(await owner.client.get(`/api/platform/schools/${item.schoolId}`)).item;
    expect(s).toMatchObject({ status: 'approved', people: { admin: 0, teacher: 0, student: 0, parent: 0 } });
    expect((await owner.client.post(`/api/platform/schools/${item.schoolId}/suspend`, { reason: 'test' })).statusCode).toBe(409);
    expect((await a.client.post(`/api/platform/schools/${item.schoolId}/activate`, { adminFullName: 'Kimdir Kimdirov' })).statusCode).toBe(403);
    // A login taken anywhere on the platform is refused (logins are unique platform-wide).
    expect((await owner.client.post(`/api/platform/schools/${item.schoolId}/activate`, { adminFullName: 'Kimdir Kimdirov', adminLogin: 'admin1' })).statusCode).toBe(409);
    const act = json(await owner.client.post(`/api/platform/schools/${item.schoolId}/activate`, { adminFullName: 'Kimdir Kimdirov' }));
    expect(act.school.people.admin).toBe(1);
    // Activating twice is refused; the default school cannot be suspended.
    expect((await owner.client.post(`/api/platform/schools/${item.schoolId}/activate`, { adminFullName: 'Boshqa Odam' })).statusCode).toBe(409);
    expect((await owner.client.post(`/api/platform/schools/${DEFAULT_SCHOOL_ID}/suspend`, { reason: 'sinov' })).statusCode).toBe(409);
    // The owner's decisions are platform events: in no school's audit log.
    const logged = await asPlatform(() => db.select().from(auditLogs).where(eq(auditLogs.action, 'school.activate')));
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ actorId: owner.id, schoolId: null });
    // 'rls' here (a superuser test database); 'forced' on a database owned by an ordinary user (shared hosting).
    expect(json(await owner.client.get('/api/platform/overview')).schools).toMatchObject({ active: 2, isolation: EXPECTED_ISOLATION });
    expect(json(await owner.client.get('/api/platform/health')).tenant).toEqual({ isolation: EXPECTED_ISOLATION });
  });

  it('the API never shows or changes another school’s people and records', async () => {
    const owner = await ownerClient();
    const a = await userClient(app, 'admin', 'admin1');
    const aTeacher = await userClient(app, 'teacher', 'teacher1');
    const b = await secondSchool(owner.client);

    // The same class name in both schools: names are unique per school, not on the platform.
    const aClass = json(await a.client.post('/api/admin/classes', { name: '5-A', gradeLevel: 5 })).item;
    const bClass = json(await b.admin.post('/api/admin/classes', { name: '5-A', gradeLevel: 5 })).item;
    expect(bClass.id).not.toBe(aClass.id);
    expect(json(await a.client.get('/api/admin/classes')).items.map((c: { id: string }) => c.id)).toEqual([aClass.id]);
    expect(json(await b.admin.get('/api/admin/classes')).items.map((c: { id: string }) => c.id)).toEqual([bClass.id]);

    const aStudent = json(await a.client.post('/api/admin/users', { role: 'student', fullName: 'Aliyev Anvar', classId: aClass.id })).user;
    const bStudent = json(await b.admin.post('/api/admin/users', { role: 'student', fullName: 'Aliyev Anvar', classId: bClass.id })).user;
    // The automatic login is free on the whole platform, not only in the school.
    expect(bStudent.login).not.toBe(aStudent.login);
    // A login typed by one school's administrator that another school already uses is refused.
    expect((await b.admin.post('/api/admin/users', { role: 'teacher', fullName: 'Boshqa O‘qituvchi', login: 'teacher1' })).statusCode).toBe(409);

    const aLogins = json(await a.client.get('/api/admin/users?limit=100')).items.map((u: { login: string }) => u.login);
    const bLogins = json(await b.admin.get('/api/admin/users?limit=100')).items.map((u: { login: string }) => u.login);
    expect(aLogins).toContain(aStudent.login);
    expect(aLogins).not.toContain(bStudent.login);
    expect(aLogins).not.toContain('bek.admin');
    expect(bLogins.sort()).toEqual(['bek.admin', bStudent.login].sort());

    // Another school's record by its id: as if it did not exist.
    expect((await b.admin.get(`/api/students/${aStudent.id}/overview`)).statusCode).toBe(404);
    expect((await b.admin.patch(`/api/admin/users/${aStudent.id}`, { fullName: 'O‘zgartirilgan Ism' })).statusCode).toBe(404);
    expect((await b.admin.post(`/api/admin/users/${aStudent.id}/reset-password`)).statusCode).toBe(404);
    expect((await b.admin.patch(`/api/admin/classes/${aClass.id}`, { name: '5-B' })).statusCode).toBe(404);
    expect((await a.client.get(`/api/students/${bStudent.id}/overview`)).statusCode).toBe(404);

    // AI providers, Premium, tariffs and the card are the platform's: only the owner — no school's director (not even
    // 28-Global maktab's) sees or changes them (2026-12-15).
    const aiProviders = json(await owner.client.get('/api/platform/ai')).providers as { name: string }[];
    for (const director of [a.client, b.admin]) {
      expect((await director.get('/api/platform/ai')).statusCode).toBe(403);
      expect((await director.put('/api/platform/ai/settings', { providers: aiProviders.map((p) => ({ name: p.name, enabled: false })) })).statusCode).toBe(403);
      expect((await director.post('/api/platform/ai/check', {})).statusCode).toBe(403);
      expect((await director.get('/api/platform/payment-requests')).statusCode).toBe(403);
      expect((await director.get('/api/platform/premium/search?q=a')).statusCode).toBe(403);
    }

    // One card for every school: the card the owner saves is the one a pupil of the second school is shown in the bot
    // (before: each school had its own, so a card set for school 28 was missing in school B).
    expect((await owner.client.put('/api/platform/payment-settings', { enabled: true, cardNumber: '8600 0000 1111 2222', cardHolder: 'TEST ONLY' })).statusCode).toBe(200);
    const bPupil = await withSchool(b.schoolId, async () => {
      const { user } = await createUser(null, { role: 'student', login: 'b.pupil', fullName: 'B maktab o‘quvchisi', password: 'TestOnly-Pupil-2026' });
      await db.insert(telegramIdentities).values({ userId: user.id, telegramUserId: 7_600_001, chatId: 7_600_001, telegramUsername: 'test_only_b_pupil' });
      const who = await premiumBotUser(7_600_001);
      if (!who.ok) throw new Error('the bot did not recognise the pupil');
      return createBotOrder(who.user, 7_600_001, '1m');
    });
    expect(bPupil.card).toMatchObject({ number: '8600 0000 1111 2222', holder: 'TEST ONLY' });
    expect(json(await owner.client.get('/api/platform/payment-requests')).items[0]).toMatchObject({ schoolName: '12-maktab', status: 'waiting_for_receipt' });

    // An announcement for «all» reaches only its own school.
    expect((await b.admin.post('/api/announcements', { title: 'B maktab yig‘ilishi', body: 'Ertaga soat 9 da', audience: 'all' })).statusCode).toBe(201);
    expect(json(await aTeacher.client.get('/api/announcements')).items.map((x: { title: string }) => x.title)).not.toContain('B maktab yig‘ilishi');
    const told = await asPlatform(() => db.select({ userId: notifications.userId, schoolId: notifications.schoolId }).from(notifications).where(eq(notifications.kind, 'announcement')));
    expect(told.length).toBeGreaterThan(0);
    for (const n of told) expect(n.schoolId).toBe(b.schoolId);
    expect(told.map((n) => n.userId)).not.toContain(aTeacher.user.id);
  });

  it('the database itself keeps the schools apart (row level security)', async () => {
    const owner = await ownerClient();
    const a = await userClient(app, 'admin', 'admin1');
    const b = await secondSchool(owner.client);
    expect(await tenantIsolation()).toBe(EXPECTED_ISOLATION);
    const aClass = json(await a.client.post('/api/admin/classes', { name: '6-A', gradeLevel: 6 })).item;

    // Reading: school B's connection does not see school A's rows, even by id.
    expect(await withSchool(b.schoolId, () => db.select().from(classes).where(eq(classes.id, aClass.id)))).toHaveLength(0);
    expect(await withSchool(b.schoolId, () => db.select().from(users).where(eq(users.id, a.user.id)))).toHaveLength(0);
    // …and sees only its own row of the schools table.
    expect((await withSchool(b.schoolId, () => db.select({ id: schools.id }).from(schools))).map((s) => s.id)).toEqual([b.schoolId]);
    // Writing into another school is refused by the database, not only by the code.
    await expect(withSchool(b.schoolId, () => db.insert(classes).values({ schoolId: DEFAULT_SCHOOL_ID, name: '9-Z', gradeLevel: 9 }))).rejects.toThrow();
    const touched = await withSchool(b.schoolId, () => db.update(classes).set({ room: '101' }).where(eq(classes.id, aClass.id)).returning({ id: classes.id }));
    expect(touched).toHaveLength(0);
    const removed = await withSchool(b.schoolId, () => db.delete(users).where(eq(users.id, a.user.id)).returning({ id: users.id }));
    expect(removed).toHaveLength(0);
    // A school connection cannot change the platform's tables.
    await expect(withSchool(b.schoolId, () => db.update(schools).set({ status: 'suspended' }).where(eq(schools.id, b.schoolId)))).resolves.toBeDefined();
    expect((await asPlatform(() => db.query.schools.findFirst({ where: eq(schools.id, b.schoolId) })))?.status).toBe('active');
    // Without a school (platform mode), a school-owned row needs its school said explicitly.
    await expect(asPlatform(() => db.insert(classes).values({ name: '9-Z', gradeLevel: 9 }))).rejects.toThrow();
    // Rows written in a school's context carry that school.
    const [made] = await withSchool(b.schoolId, () => db.insert(classes).values({ name: '7-B', gradeLevel: 7 }).returning({ schoolId: classes.schoolId }));
    expect(made?.schoolId).toBe(b.schoolId);
    // Fail-closed: a connection that names no school (and is not in platform mode) sees nothing at all — as the role
    // m28_app ('rls'), or as the tables' owner bound by the FORCEd policies ('forced', shared hosting).
    const client = await pool.connect();
    try {
      if (EXPECTED_ISOLATION === 'rls') await client.query(`select set_config('role', 'm28_app', false), set_config('app.school_id', '', false), set_config('app.platform', '', false)`);
      else await client.query(`select set_config('role', 'none', false), set_config('app.school_id', '', false), set_config('app.platform', '', false)`);
      const { rows } = await client.query('select count(*)::int as n from users');
      expect(rows[0].n).toBe(0);
    } finally {
      client.release(true);
    }
  });

  it('a suspended school is signed out and told why; resuming lets it back in', async () => {
    const owner = await ownerClient();
    const b = await secondSchool(owner.client);
    expect((await b.admin.get('/api/admin/users')).statusCode).toBe(200);
    expect((await owner.client.post(`/api/platform/schools/${b.schoolId}/suspend`, { reason: '' })).statusCode).toBe(400);
    const suspended = json(await owner.client.post(`/api/platform/schools/${b.schoolId}/suspend`, { reason: 'Shartnoma muddati tugadi' })).item;
    expect(suspended).toMatchObject({ status: 'suspended', statusReason: 'Shartnoma muddati tugadi' });
    // Signed out at once (the sessions are gone)…
    expect(await asPlatform(() => db.select().from(sessions).where(eq(sessions.userId, b.adminId)))).toHaveLength(0);
    expect((await b.admin.get('/api/admin/users')).statusCode).toBe(401);
    // …and the reason is given only to someone who knows the password.
    const wrong = await new Client(app).post('/api/auth/login', { login: 'bek.admin', password: 'TEST-ONLY-wrong-1' });
    expect(json(wrong).error.code).toBe('invalid_credentials');
    const refused = await new Client(app).post('/api/auth/login', { login: 'bek.admin', password: NEW_PASSWORD });
    expect(refused.statusCode).toBe(403);
    expect(json(refused).error.code).toBe('school_suspended');
    // The default school is untouched.
    const a = await userClient(app, 'admin', 'admin1');
    expect((await a.client.get('/api/admin/users')).statusCode).toBe(200);

    expect(json(await owner.client.post(`/api/platform/schools/${b.schoolId}/resume`)).item.status).toBe('active');
    const back = new Client(app);
    expect((await back.post('/api/auth/login', { login: 'bek.admin', password: NEW_PASSWORD })).statusCode).toBe(200);
    expect((await back.get('/api/admin/users')).statusCode).toBe(200);
    const actions = (await asPlatform(() => db.select({ action: auditLogs.action }).from(auditLogs).where(sql`${auditLogs.action} like 'school.%'`))).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['school.activate', 'school.suspend', 'school.resume']));
  });

  it('an approved school that was never activated cannot be signed in to, and can be rejected', async () => {
    const owner = await ownerClient();
    const anon = new Client(app);
    const appId = json(await anon.post('/api/public/school-applications', { schoolName: '3-maktab', region: 'Navoiy', contactName: 'Olim Olimov', contactPhone: '+998 93 111 22 33' })).id;
    const { schoolId } = json(await owner.client.post(`/api/platform/applications/${appId}/review`, { status: 'approved' })).item;
    // Even an account placed there directly (not through activation) cannot sign in while it is not active.
    await asPlatform(() =>
      db.execute(sql`insert into users (school_id, role, login, password_hash, full_name, must_change_password)
        select ${schoolId}, 'admin', 'olim.admin', password_hash, 'Olimov Olim', false from users where login = 'platforma'`),
    );
    const res = await new Client(app).post('/api/auth/login', { login: 'olim.admin', password: OWNER_PASSWORD });
    expect(res.statusCode).toBe(403);
    expect(json(res).error.code).toBe('school_inactive');
    expect((await owner.client.post(`/api/platform/schools/${schoolId}/reject`, { reason: 'x' })).statusCode).toBe(400);
    expect(json(await owner.client.post(`/api/platform/schools/${schoolId}/reject`, { reason: 'Hujjatlar to‘liq emas' })).item.status).toBe('rejected');
    expect(json(await new Client(app).post('/api/auth/login', { login: 'olim.admin', password: OWNER_PASSWORD })).error.code).toBe('school_rejected');
  });
});
