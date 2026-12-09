import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { type AiStreamEvent, type AiStreamRequest, setAiProviderForTests } from '@m28/core/ai/provider.js';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { auditLogs, backupRuns, DEFAULT_SCHOOL_ID, schoolInvites, schools, sessions, users } from '@m28/core/db/schema.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { Client, json, makeApp, PASSWORD, resetData, userClient } from './helpers.js';

/**
 * Stage 21 — the global control centre: applications with «Qo‘shimcha ma’lumot kutilmoqda» and the applicant's
 * tracking page, the director's one-time invite (activation by invite), school subscriptions with row level
 * security, the school card (edit, director, archive with retention), the dashboard and the global search, and
 * the AI System Doctor: real checks, fixes tested in a rolled-back transaction, applied only on the owner's
 * press (a security fix only after a fresh verified backup), verified again, audited. TEST-ONLY data.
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
afterEach(() => setAiProviderForTests(undefined));

const OWNER_PASSWORD = 'TestOnly-Owner-2026';
async function owner() {
  const applied = await applyPlatformOwner({ login: 'platforma', password: OWNER_PASSWORD, fullName: 'Platforma egasi' });
  if (applied.status !== 'created') throw new Error(applied.status);
  const c = new Client(app);
  const res = await c.post('/api/auth/login', { login: 'platforma', password: OWNER_PASSWORD });
  if (res.statusCode !== 200) throw new Error(res.body);
  return c;
}

const APPLICATION = {
  schoolName: 'Chinoz 7-umumta’lim maktabi',
  schoolNumber: '7',
  country: 'O‘zbekiston',
  region: 'Toshkent viloyati',
  district: 'Chinoz',
  address: 'Chinoz sh., Navoiy ko‘chasi 1',
  contactName: 'Karimova Dilnoza',
  contactPhone: '+998 90 111 22 33',
  contactEmail: 'maktab7@example.uz',
  directorName: 'Rasulov Akmal',
  directorPhone: '+998 91 222 33 44',
  studentsCount: 820,
  teachersCount: 64,
  message: 'TEST: platformaga ulanmoqchimiz',
};

async function apply(anon = new Client(app)) {
  const res = await anon.post('/api/public/school-applications', APPLICATION);
  expect(res.statusCode, res.body).toBe(201);
  expect(res.headers['cache-control']).toBe('no-store');
  return json<{ id: string; number: number; trackToken: string }>(res);
}

describe('applications: «Qo‘shimcha ma’lumot kutilmoqda» and the tracking page', () => {
  it('the owner asks, the applicant answers on the tracking page, then the school is created from the form', async () => {
    const o = await owner();
    const anon = new Client(app);
    const a = await apply(anon);
    expect(a.trackToken).toMatch(/^[A-Za-z0-9_-]{32}$/);
    // The token itself is never stored.
    const stored = await asPlatform(() => db.execute(sql`select track_hash from school_applications where id = ${a.id}`));
    expect(JSON.stringify(stored.rows)).not.toContain(a.trackToken);

    let track = json(await anon.get(`/api/public/applications/track/${a.trackToken}`)).item;
    expect(track).toMatchObject({ number: a.number, status: 'pending', statusLabel: 'Yangi', infoRequest: null, invite: null });
    expect(JSON.stringify(track)).not.toContain('Karimova');
    expect((await anon.get('/api/public/applications/track/not-a-real-token-1234567890')).statusCode).toBe(404);

    // The question needs words; then the applicant sees it.
    expect((await o.post(`/api/platform/applications/${a.id}/review`, { status: 'needs_info' })).statusCode).toBe(400);
    const asked = await o.post(`/api/platform/applications/${a.id}/review`, { status: 'needs_info', note: 'Maktab litsenziyasi raqamini yozing' });
    expect(asked.statusCode, asked.body).toBe(200);
    expect(json(asked).item).toMatchObject({ status: 'needs_info', statusLabel: 'Qo‘shimcha ma’lumot kutilmoqda', infoRequest: 'Maktab litsenziyasi raqamini yozing' });
    track = json(await anon.get(`/api/public/applications/track/${a.trackToken}`)).item;
    expect(track).toMatchObject({ status: 'needs_info', infoRequest: 'Maktab litsenziyasi raqamini yozing' });

    // The answer: too short refused; then back to «Ko‘rib chiqilmoqda»; a second answer has no question to answer.
    expect((await anon.post(`/api/public/applications/track/${a.trackToken}/reply`, { reply: 'ok' })).statusCode).toBe(400);
    const replied = await anon.post(`/api/public/applications/track/${a.trackToken}/reply`, { reply: 'Litsenziya № TEST-123456' });
    expect(replied.statusCode, replied.body).toBe(200);
    expect(json(replied).item).toMatchObject({ status: 'under_review', infoReply: 'Litsenziya № TEST-123456' });
    expect((await anon.post(`/api/public/applications/track/${a.trackToken}/reply`, { reply: 'Yana bir javob' })).statusCode).toBe(409);
    const seen = json(await o.get(`/api/platform/applications/${a.id}`)).item;
    expect(seen).toMatchObject({ status: 'under_review', infoReply: 'Litsenziya № TEST-123456', teachersCount: 64, directorName: 'Rasulov Akmal', schoolNumber: '7' });

    // Approved: the school carries the form's number, country and the director as its contact; it gets a code.
    const approved = json(await o.post(`/api/platform/applications/${a.id}/review`, { status: 'approved', note: 'Xush kelibsiz' })).item;
    const school = json(await o.get(`/api/platform/schools/${approved.schoolId}`)).item;
    expect(school).toMatchObject({ status: 'approved', schoolNumber: '7', country: 'O‘zbekiston', contactName: 'Rasulov Akmal', contactPhone: '998912223344' });
    expect(school.code).toMatch(/^MK\d{4,}$/);
    track = json(await anon.get(`/api/public/applications/track/${a.trackToken}`)).item;
    expect(track).toMatchObject({ status: 'approved', decisionNote: 'Xush kelibsiz' });
    // A rejection needs a reason; a decided application cannot be decided again.
    expect((await o.post(`/api/platform/applications/${a.id}/review`, { status: 'rejected', note: 'kech' })).statusCode).toBe(409);
    const b = await apply();
    expect((await o.post(`/api/platform/applications/${b.id}/review`, { status: 'rejected' })).statusCode).toBe(400);
  });
});

describe('the director’s one-time invite', () => {
  it('activates the approved school with the director’s own password, once', async () => {
    const o = await owner();
    const anon = new Client(app);
    const a = await apply(anon);
    const schoolId: string = json(await o.post(`/api/platform/applications/${a.id}/review`, { status: 'approved' })).item.schoolId;

    // A school's administrator may not make invites.
    const { client: admin } = await userClient(app, 'admin', 'admin.28');
    expect((await admin.post(`/api/platform/schools/${schoolId}/invites`, { fullName: 'Rasulov Akmal' })).statusCode).toBe(403);

    const made = await o.post(`/api/platform/schools/${schoolId}/invites`, { fullName: 'Rasulov Akmal', phone: '+998 91 222 33 44', days: 3 });
    expect(made.statusCode, made.body).toBe(201);
    expect(made.headers['cache-control']).toBe('no-store');
    const inv = json(made);
    expect(inv.path).toBe(`/taklif/${inv.token}`);
    expect(inv.shownToApplicant).toBe(true);
    const row = await asPlatform(() => db.query.schoolInvites.findFirst({ where: eq(schoolInvites.id, inv.id) }));
    expect(row!.tokenHash).not.toContain(inv.token);
    expect(row!.tokenSealed).not.toContain(inv.token);
    // The applicant's tracking page now shows the link (sealed, opened only for that page).
    const track = json(await anon.get(`/api/public/applications/track/${a.trackToken}`)).item;
    expect(track.invite).toMatchObject({ url: inv.path, fullName: 'Rasulov Akmal' });

    const info = json(await anon.get(`/api/public/invites/${inv.token}`)).item;
    expect(info).toMatchObject({ schoolName: APPLICATION.schoolName, fullName: 'Rasulov Akmal', state: 'open', director: true });
    expect((await anon.post(`/api/public/invites/${inv.token}/accept`, { login: 'akmal.direktor', password: 'qwerty' })).statusCode).toBe(400);
    const ok = await anon.post(`/api/public/invites/${inv.token}/accept`, { login: 'akmal.direktor', password: 'TestOnly-Akmal-2026' });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(json(ok)).toMatchObject({ login: 'akmal.direktor', director: true });
    // Used once only.
    const again = await anon.post(`/api/public/invites/${inv.token}/accept`, { login: 'akmal2', password: 'TestOnly-Akmal-2026' });
    expect(again.statusCode).toBe(409);
    expect(json(again).error.code).toBe('invite_used');

    // The school is active, the account is its director, and signs in with its own password at once.
    const card = json(await o.get(`/api/platform/schools/${schoolId}`)).item;
    expect(card).toMatchObject({ status: 'active', director: { login: 'akmal.direktor', fullName: 'Rasulov Akmal' } });
    const d = new Client(app);
    const login = await d.post('/api/auth/login', { login: 'akmal.direktor', password: 'TestOnly-Akmal-2026' });
    expect(login.statusCode, login.body).toBe(200);
    expect(json(login).user).toMatchObject({ role: 'admin', mustChangePassword: false, schoolId });
    const actions = await asPlatform(() => db.select({ action: auditLogs.action }).from(auditLogs).where(eq(auditLogs.entityId, schoolId)));
    expect(actions.map((x) => x.action)).toEqual(expect.arrayContaining(['school.invite', 'school.invite_accepted', 'school.activate']));
  });

  it('revoked, expired or for a closed school — refused with the reason', async () => {
    const o = await owner();
    const anon = new Client(app);
    const created = json(await o.post('/api/platform/schools', { name: '40-maktab', region: 'Jizzax', parts: [] })).school;
    const one = json(await o.post(`/api/platform/schools/${created.id}/invites`, { fullName: 'Olimov Botir' }));
    expect(one.shownToApplicant).toBe(false);
    expect((await o.post(`/api/platform/invites/${one.id}/revoke`)).statusCode).toBe(200);
    const revoked = await anon.post(`/api/public/invites/${one.token}/accept`, { password: 'TestOnly-Botir-2026' });
    expect(json(revoked).error.code).toBe('invite_revoked');

    const two = json(await o.post(`/api/platform/schools/${created.id}/invites`, { fullName: 'Olimov Botir' }));
    await asPlatform(() =>
      db
        .update(schoolInvites)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(eq(schoolInvites.id, two.id)),
    );
    expect(json(await anon.get(`/api/public/invites/${two.token}`)).item.state).toBe('expired');
    expect(json(await anon.post(`/api/public/invites/${two.token}/accept`, { password: 'TestOnly-Botir-2026' })).error.code).toBe('invite_expired');

    // A rejected school: no invite at all.
    expect((await o.post(`/api/platform/schools/${created.id}/reject`, { reason: 'TEST: takror ariza' })).statusCode).toBe(200);
    expect((await o.post(`/api/platform/schools/${created.id}/invites`, { fullName: 'Olimov Botir' })).statusCode).toBe(409);
  });
});

describe('school subscriptions, the school card, archive with retention', () => {
  it('sets, extends and cancels a tariff; a school sees only its own (row level security)', async () => {
    const o = await owner();
    const r = await o.post(`/api/platform/schools/${DEFAULT_SCHOOL_ID}/subscriptions`, {
      plan: 'standard',
      months: 1,
      studentsLimit: 900,
      priceSom: 1_200_000,
      paid: true,
      note: 'TEST: bank o‘tkazmasi',
    });
    expect(r.statusCode, r.body).toBe(201);
    let card = json(await o.get(`/api/platform/schools/${DEFAULT_SCHOOL_ID}`)).item;
    expect(card.subscription).toMatchObject({ plan: 'standard', planLabel: 'Standart', paid: true, studentsLimit: 900 });
    expect(card.subscription.daysLeft).toBeGreaterThanOrEqual(27);
    // Extending starts where the current one ends.
    const ext = json(await o.post(`/api/platform/schools/${DEFAULT_SCHOOL_ID}/subscriptions`, { plan: 'standard', months: 2, start: 'after_current' })).item;
    expect(new Date(ext.startsAt).getTime()).toBe(new Date(card.subscription.endsAt).getTime());

    // The second school, active, with its own administrator.
    const made = json(await o.post('/api/platform/schools', { name: '41-maktab', region: 'Sirdaryo', parts: [], activate: { adminFullName: 'Ergasheva Malika', adminLogin: 'malika.admin' } }));
    const b = new Client(app);
    await b.post('/api/auth/login', { login: 'malika.admin', password: made.admin.temporaryPassword });
    await b.post('/api/auth/change-password', { currentPassword: made.admin.temporaryPassword, newPassword: 'TestOnly-Malika-2026' });
    expect(json(await b.get('/api/admin/school/subscription')).subscription).toBeNull();
    const { client: admin28 } = await userClient(app, 'admin', 'admin.28');
    expect(json(await admin28.get('/api/admin/school/subscription')).subscription).toMatchObject({ plan: 'standard', planLabel: 'Standart' });

    // A subscription ending within 14 days is «expiring» and in the owner's list.
    await o.post(`/api/platform/schools/${made.school.id}/subscriptions`, { plan: 'trial', months: 1 });
    await asPlatform(() => db.execute(sql`update school_subscriptions set ends_at = now() + interval '5 days' where school_id = ${made.school.id}`));
    const expiring = json(await o.get('/api/platform/subscriptions/expiring?days=14')).items;
    expect(expiring.map((x: { name: string }) => x.name)).toContain('41-maktab');
    const cc = json(await o.get('/api/platform/control-center'));
    expect(cc.kpis.schoolSubscriptions).toMatchObject({ active: 2, expiring: 1 });

    // Cancelled: no current subscription left for that school.
    const subId = json(await o.get(`/api/platform/schools/${made.school.id}`)).item.subscription.id;
    expect((await o.post(`/api/platform/subscriptions/${subId}/cancel`)).statusCode).toBe(200);
    card = json(await o.get(`/api/platform/schools/${made.school.id}`)).item;
    expect(card.subscription).toBeNull();
    expect((await admin28.post(`/api/platform/schools/${DEFAULT_SCHOOL_ID}/subscriptions`, { plan: 'basic', months: 1 })).statusCode).toBe(403);
  });

  it('edits the card, names the director, archives only after the code is typed — and keeps everything', async () => {
    const o = await owner();
    const made = json(await o.post('/api/platform/schools', { name: '42-maktab', region: 'Namangan', parts: [], activate: { adminFullName: 'Tursunov Jamshid', adminLogin: 'jamshid.admin' } }));
    const id: string = made.school.id;
    const renamed = await o.patch(`/api/platform/schools/${id}`, { name: 'Namangan 42-maktab', schoolNumber: '42', code: 'nam-042' });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect(json(renamed).item).toMatchObject({ name: 'Namangan 42-maktab', schoolNumber: '42', code: 'NAM-042' });
    expect((await o.patch(`/api/platform/schools/${DEFAULT_SCHOOL_ID}`, { code: 'NAM-042' })).statusCode).toBe(409);
    expect((await o.patch(`/api/platform/schools/${id}`, { contactPhone: '123' })).statusCode).toBe(400);

    // The director: an administrator of that school only.
    const { user: other } = await userClient(app, 'admin', 'boshqa.admin');
    expect((await o.post(`/api/platform/schools/${id}/director`, { userId: other.id })).statusCode).toBe(400);
    const detail = json(await o.get(`/api/platform/schools/${id}/detail`)).item;
    expect(detail.admins).toHaveLength(1);
    // The first administrator (made by the owner with a temporary password) is already the director: none was set.
    expect(detail.admins[0].isDirector).toBe(true);
    expect(detail.history.map((h: { action: string }) => h.action)).toContain('school.director');
    const adminId = detail.admins[0].id;
    expect((await o.post(`/api/platform/schools/${id}/director`, { userId: adminId })).statusCode).toBe(200);
    const after = json(await o.get(`/api/platform/schools/${id}/detail`)).item;
    expect(after.admins[0].isDirector).toBe(true);
    expect(after.history.map((h: { action: string }) => h.action)).toEqual(expect.arrayContaining(['school.update', 'school.director', 'school.activate', 'school.create']));

    // Archiving: not an active school, not without the code, never the platform's own.
    expect((await o.post(`/api/platform/schools/${id}/archive`, { confirmCode: 'NAM-042', reason: 'TEST: yopildi' })).statusCode).toBe(409);
    await o.post(`/api/platform/schools/${id}/suspend`, { reason: 'TEST: to‘xtatildi' });
    const wrong = await o.post(`/api/platform/schools/${id}/archive`, { confirmCode: 'NAM-041', reason: 'TEST: yopildi' });
    expect(json(wrong).error.code).toBe('confirm_code');
    expect((await o.post(`/api/platform/schools/${DEFAULT_SCHOOL_ID}/archive`, { confirmCode: 'MK0028', reason: 'TEST' })).statusCode).toBe(409);
    const archived = await o.post(`/api/platform/schools/${id}/archive`, { confirmCode: 'nam-042', reason: 'TEST: yopildi' });
    expect(archived.statusCode, archived.body).toBe(200);
    expect(json(archived).item.status).toBe('archived');
    // Nobody signs in; every record is still there.
    const login = await new Client(app).post('/api/auth/login', { login: 'jamshid.admin', password: made.admin.temporaryPassword });
    expect(login.statusCode).toBe(403);
    expect(json(login).error.code).toBe('school_archived');
    const kept = await asPlatform(() => db.select({ id: users.id }).from(users).where(eq(users.schoolId, id)));
    expect(kept).toHaveLength(1);
    // Back: to «suspended» (it had worked before), then resumed.
    expect(json(await o.post(`/api/platform/schools/${id}/unarchive`)).item.status).toBe('suspended');
    expect(json(await o.post(`/api/platform/schools/${id}/resume`)).item.status).toBe('active');
  });
});

describe('the control centre and the global search', () => {
  it('counts only real records; the series cover 14 days; the owner only', async () => {
    const o = await owner();
    await apply();
    const { client: admin } = await userClient(app, 'admin', 'admin.28');
    await userClient(app, 'teacher', 'oqituvchi.1');
    await userClient(app, 'student', 'oquvchi.1');
    const res = await o.get('/api/platform/control-center');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const d = json(res);
    expect(d.kpis.schools).toMatchObject({ total: 1, active: 1 });
    expect(d.kpis.applications).toMatchObject({ pending: 1, needs_info: 0, rejected: 0 });
    expect(d.kpis.people).toMatchObject({ admins: 1, teachers: 1, students: 1, parents: 0 });
    for (const k of ['signIns', 'failedSignIns', 'newUsers', 'applications', 'newErrors', 'paymentsSom']) expect(d.series[k]).toHaveLength(14);
    expect(d.series.days).toHaveLength(14);
    expect(d.series.applications.at(-1)).toBe(1);
    expect(d.series.newUsers.at(-1)).toBeGreaterThanOrEqual(3);
    expect(d.activity.some((x: { action: string }) => x.action === 'school_application.create')).toBe(true);
    expect(d.live.database.ok).toBe(true);
    expect((await admin.get('/api/platform/control-center')).statusCode).toBe(403);
    expect((await new Client(app).get('/api/platform/control-center')).statusCode).toBe(401);
  });

  it('finds schools by code, applications by number, accounts by login', async () => {
    const o = await owner();
    const a = await apply();
    await userClient(app, 'teacher', 'nodira.fizika', { fullName: 'Nodira Fizikova' });
    const byCode = json(await o.get('/api/platform/search?q=MK0028'));
    expect(byCode.schools[0]).toMatchObject({ id: DEFAULT_SCHOOL_ID, code: 'MK0028' });
    const byNumber = json(await o.get(`/api/platform/search?q=${a.number}`));
    expect(byNumber.applications[0]).toMatchObject({ id: a.id });
    const byLogin = json(await o.get('/api/platform/search?q=nodira'));
    expect(byLogin.users[0]).toMatchObject({ login: 'nodira.fizika', role: 'teacher' });
    expect(json(await o.get('/api/platform/search?q=a'))).toEqual({ schools: [], applications: [], users: [] });
    // Wildcards are text, not patterns.
    expect(json(await o.get('/api/platform/search?q=%25%25')).users).toHaveLength(0);
  });
});

describe('AI System Doctor', () => {
  it('diagnoses every area from real data; a page reported slow by browsers is named', async () => {
    const o = await owner();
    for (let i = 0; i < 6; i++) await new Client(app).post('/api/client-metrics', { path: '/app/schools/2f0c8a50-0000-4000-8000-000000000001', lcp: 5200, load: 6100, ttfb: 300 });
    expect((await new Client(app).post('/api/client-metrics', { path: '/app', lcp: -5, load: 1, ttfb: 1 })).statusCode).toBe(400);
    const res = await o.get('/api/platform/doctor');
    expect(res.statusCode, res.body).toBe(200);
    const d = json(res);
    expect(d.areas.map((a: { area: string }) => a.area)).toEqual(['server', 'api', 'database', 'frontend', 'performance', 'auth', 'bots', 'tenant', 'config', 'backups']);
    expect(d.score).toBeGreaterThanOrEqual(5);
    expect(d.score).toBeLessThanOrEqual(100);
    const byId = Object.fromEntries(d.checks.map((c: { id: string }) => [c.id, c]));
    expect(byId['tenant-rls']).toMatchObject({ status: 'ok' });
    expect(byId['db-latency'].status).not.toBe('danger');
    expect(byId['slow-pages']).toMatchObject({ status: 'danger' });
    expect(byId['slow-pages'].detail).toContain('/app/schools/:id');
    // The owner has no second step yet — the doctor says so.
    expect(byId['owner-2fa']).toMatchObject({ status: 'warning' });
    const { client: admin } = await userClient(app, 'admin', 'admin.28');
    expect((await admin.get('/api/platform/doctor')).statusCode).toBe(403);
  });

  it('a fix is tested in a rolled-back transaction, applied on the owner’s press, verified and audited', async () => {
    const o = await owner();
    const { user } = await userClient(app, 'teacher', 'eski.sessiya');
    await asPlatform(() =>
      db.insert(sessions).values([
        { id: 'test-expired-1', userId: user.id, expiresAt: new Date(Date.now() - 3_600_000) },
        { id: 'test-expired-2', userId: user.id, expiresAt: new Date(Date.now() - 7_200_000) },
      ]),
    );
    const check = json(await o.get('/api/platform/doctor')).checks.find((c: { id: string }) => c.id === 'expired-sessions');
    expect(check.fix).toMatchObject({ kind: 'purge_expired_sessions' });
    const proposed = await o.post('/api/platform/doctor/fixes', { kind: 'purge_expired_sessions', target: {}, findingId: 'expired-sessions' });
    expect(proposed.statusCode, proposed.body).toBe(201);
    const fix = json(proposed).item;
    expect(fix).toMatchObject({ status: 'tested', risk: 'low', needsBackup: false });
    expect(fix.testResult).toMatchObject({ ok: true, affected: 2 });
    expect(fix.plan.length).toBeGreaterThanOrEqual(3);
    // The dry run changed nothing.
    const still = await asPlatform(() => db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, user.id)));
    expect(still.map((s) => s.id).sort()).toEqual(expect.arrayContaining(['test-expired-1', 'test-expired-2']));
    // The same proposal again is the same fix (no duplicates).
    expect(json(await o.post('/api/platform/doctor/fixes', { kind: 'purge_expired_sessions', target: {} })).item.id).toBe(fix.id);

    const applied = await o.post(`/api/platform/doctor/fixes/${fix.id}/apply`);
    expect(applied.statusCode, applied.body).toBe(200);
    expect(json(applied).item).toMatchObject({ status: 'verified', applyResult: { ok: true, affected: 2 }, verifyResult: { ok: true } });
    const left = await asPlatform(() =>
      db
        .select({ id: sessions.id })
        .from(sessions)
        .where(eq(sessions.expiresAt, new Date(0))),
    );
    expect(left).toHaveLength(0);
    expect((await o.post(`/api/platform/doctor/fixes/${fix.id}/apply`)).statusCode).toBe(409);
    const log = await asPlatform(() => db.select({ action: auditLogs.action }).from(auditLogs).where(eq(auditLogs.entityId, fix.id)));
    expect(log.map((x) => x.action)).toEqual(expect.arrayContaining(['platform.fix_proposed', 'platform.fix_tested', 'platform.fix_applied', 'platform.fix_verified']));
    // Not from the catalog: refused.
    expect((await o.post('/api/platform/doctor/fixes', { kind: 'drop_table', target: {} })).statusCode).toBe(400);
  });

  it('a table without school separation: found, dry run leaves it, applying needs a fresh verified backup', async () => {
    const o = await owner();
    await asPlatform(() => db.execute(sql`create table zz_doctor_probe (id serial primary key, school_id uuid)`));
    try {
      const d = json(await o.get('/api/platform/doctor'));
      const c = d.checks.find((x: { id: string }) => x.id === 'tenant-rls');
      expect(c).toMatchObject({ status: 'danger', fix: { kind: 'enable_tenant_rls', target: { tables: ['zz_doctor_probe'] } } });
      const fix = json(await o.post('/api/platform/doctor/fixes', { kind: 'enable_tenant_rls', target: { tables: ['zz_doctor_probe', 'users; drop table users'] } })).item;
      expect(fix).toMatchObject({ status: 'tested', risk: 'high', needsBackup: true, target: { tables: ['zz_doctor_probe'] } });
      // RLS on, the school policy, the platform policy, FORCE (it binds the owner too — shared hosting).
      expect(fix.testResult).toMatchObject({ ok: true, affected: 4 });
      const rls = async () =>
        (await asPlatform(() => db.execute(sql`select relrowsecurity as on, relforcerowsecurity as forced from pg_class where relname = 'zz_doctor_probe'`))).rows[0] as {
          on: boolean;
          forced: boolean;
        };
      expect((await rls()).on).toBe(false);
      // No backup: refused, nothing changed.
      const refused = await o.post(`/api/platform/doctor/fixes/${fix.id}/apply`);
      expect(refused.statusCode).toBe(409);
      expect(json(refused).error.code).toBe('backup_required');
      expect((await rls()).on).toBe(false);
      // With a backup verified a moment ago: applied and verified.
      await asPlatform(() =>
        db.insert(backupRuns).values({ kind: 'backup', status: 'ok', trigger: 'manual', startedAt: new Date(Date.now() - 60_000), finishedAt: new Date() } as typeof backupRuns.$inferInsert),
      );
      const ok = await o.post(`/api/platform/doctor/fixes/${fix.id}/apply`);
      expect(ok.statusCode, ok.body).toBe(200);
      expect(json(ok).item).toMatchObject({ status: 'verified' });
      expect(await rls()).toEqual({ on: true, forced: true });
      expect(json(await o.get('/api/platform/doctor')).checks.find((x: { id: string }) => x.id === 'tenant-rls').status).toBe('ok');
    } finally {
      await asPlatform(() => db.execute(sql`drop table if exists zz_doctor_probe`));
    }
  });

  it('answers the owner’s questions: by the rules without a free AI, by the free AI with no logins or addresses', async () => {
    const o = await owner();
    // A school that needs attention: approved long ago, never activated.
    const made = json(await o.post('/api/platform/schools', { name: '43-maktab', region: 'Qashqadaryo', parts: [] })).school;
    await asPlatform(() =>
      db
        .update(schools)
        .set({ createdAt: new Date(Date.now() - 5 * 86_400_000) })
        .where(eq(schools.id, made.id)),
    );
    setAiProviderForTests(null);
    const rules = json(await o.post('/api/platform/doctor/ask', { question: 'Qaysi maktabda muammo bor?' }));
    expect(rules.via).toBe('rules');
    expect(rules.answer).toContain('43-maktab');
    expect(rules.answer).toContain('faollashtirilmagan');
    const plan = json(await o.post('/api/platform/doctor/ask', { question: 'Aniqlangan xatolarni tuzatish rejasini tayyorla' }));
    expect(plan.answer).toMatch(/Tuzatish rejasi|tuzatadigan muammo yo‘q/);

    const asked: AiStreamRequest[] = [];
    setAiProviderForTests({
      name: 'test-free',
      async *stream(req: AiStreamRequest): AsyncGenerator<AiStreamEvent> {
        asked.push(req);
        yield { type: 'text', text: 'BEPUL-AI: 43-maktabni faollashtiring.' };
        yield { type: 'done', inputTokens: 10, outputTokens: 10, stopReason: 'end_turn' };
      },
    });
    await userClient(app, 'teacher', 'maxfiy.login');
    for (let i = 0; i < 5; i++) await new Client(app).post('/api/auth/login', { login: 'maxfiy.login', password: 'notogri-parol-1' });
    // The failed attempts are written in the background: wait until the doctor sees the attack.
    for (let i = 0; i < 50; i++) {
      const checks = json(await o.get('/api/platform/doctor')).checks as { id: string }[];
      if (checks.some((c) => c.id.startsWith('attack-'))) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const ai = json(await o.post('/api/platform/doctor/ask', { question: 'Platformada qanday xatolar mavjud?' }));
    expect(ai).toMatchObject({ via: 'ai', answer: 'BEPUL-AI: 43-maktabni faollashtiring.' });
    const sent = JSON.stringify(asked);
    expect(sent).not.toContain('maxfiy.login');
    expect(sent).not.toMatch(/127\.0\.0\.1/);
    expect(sent).toContain('43-maktab');
    const explained = json(await o.post('/api/platform/doctor/explain', { checkId: 'owner-2fa' }));
    expect(explained).toMatchObject({ via: 'ai' });
    expect((await o.post('/api/platform/doctor/explain', { checkId: 'yoq-narsa' })).statusCode).toBe(404);
  });
});

void PASSWORD;
