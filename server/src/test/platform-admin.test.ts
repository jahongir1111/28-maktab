import type { ServerResponse } from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { type AiStreamEvent, type AiStreamRequest, setAiProviderForTests } from '@m28/core/ai/provider.js';
import { asPlatform, db, pool, withSchool } from '@m28/core/db/index.js';
import { aiPolicies, classes, DEFAULT_SCHOOL_ID, errorEvents, lessonTimes, schoolSettings, sessions, subjects, users } from '@m28/core/db/schema.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { hub } from '../realtime.js';
import { Client, json, makeApp, PASSWORD, resetData, userClient } from './helpers.js';

/**
 * The platform owner's big panel (stage 19): «Maktab qo‘shish» with the setup copied from an existing school
 * (never its people), preparing a school from an application, the sign-in log and «who is online», and the
 * assistant — rule findings without AI, words only from a free AI that never sees logins or addresses, actions
 * only on the owner's press, reply drafts. TEST-ONLY accounts and data.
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

/** 28-Global maktab's own setup — and things that must never be copied (a card, a student, a trial). */
async function seedTemplate() {
  await withSchool(DEFAULT_SCHOOL_ID, async () => {
    await db.insert(subjects).values([
      { schoolId: DEFAULT_SCHOOL_ID, name: 'Matematika' },
      { schoolId: DEFAULT_SCHOOL_ID, name: 'Fizika' },
    ]);
    await db.insert(lessonTimes).values([
      { schoolId: DEFAULT_SCHOOL_ID, shift: 1, lessonNumber: 1, startsAt: '08:00', endsAt: '08:45' },
      { schoolId: DEFAULT_SCHOOL_ID, shift: 1, lessonNumber: 2, startsAt: '08:55', endsAt: '09:40' },
    ]);
    await db.insert(classes).values({ schoolId: DEFAULT_SCHOOL_ID, name: '5-A', gradeLevel: 5, shift: 1, room: '12-xona' });
    const settings = {
      examDefaultMinutes: 45,
      loginStyle: 'ism.familiya',
      languages: ['uz-Latn', 'uz-Cyrl'],
      zoneFromMin: 420,
      zoneToMin: 840,
      about: 'Bizning maktab haqida (TEST)',
      paymentCardNumber: '8600 0000 0000 0000',
      paymentCardHolder: 'TEST HOLDER',
      zoneLat: 41.3,
      zoneLng: 69.2,
      zoneRadiusM: 300,
    };
    await db
      .insert(schoolSettings)
      .values({ schoolId: DEFAULT_SCHOOL_ID, ...settings })
      .onConflictDoUpdate({ target: schoolSettings.schoolId, set: settings });
    await db.insert(aiPolicies).values({
      schoolId: DEFAULT_SCHOOL_ID,
      enabled: true,
      roles: { student: { allowed: true, dailyLimit: 5 }, teacher: { allowed: false, dailyLimit: 0 }, parent: { allowed: true, dailyLimit: 3 }, admin: { allowed: true, dailyLimit: 50 } },
      studentPriceTiyin: 1_500_000,
      trialStartsAt: new Date(Date.now() - 86_400_000),
      trialEndsAt: new Date(Date.now() + 86_400_000),
    });
  });
  await userClient(app, 'student', 'oquvchi.shablon');
}

const inSchool = <T>(id: string, fn: () => Promise<T>) => withSchool(id, fn);

describe('«Maktab qo‘shish» — a new school set up like an existing one', () => {
  it('copies only the setup (no people, card, logo, area or trial) and activates with the first administrator', async () => {
    const o = await owner();
    await seedTemplate();
    const res = await o.post('/api/platform/schools', {
      name: '15-maktab',
      region: 'Samarqand',
      district: 'Urgut',
      address: 'Urgut sh., Mustaqillik ko‘chasi 5',
      contactName: 'Olimov Sardor',
      contactPhone: '+998 93 111 22 33',
      activate: { adminFullName: 'Olimov Sardor', adminLogin: 'sardor.admin' },
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    const d = json(res);
    expect(d.school).toMatchObject({ name: '15-maktab', status: 'active', region: 'Samarqand', district: 'Urgut' });
    // Default parts: subjects, bells, settings, AI rules — classes are each school's own.
    expect(d.copied).toMatchObject({ from: { id: DEFAULT_SCHOOL_ID }, subjects: 2, bells: 2, classes: 0, settings: true, ai: true });
    expect(d.admin.login).toBe('sardor.admin');
    expect(d.admin.temporaryPassword).toMatch(/\S{8,}/);
    const id: string = d.school.id;

    const got = await inSchool(id, async () => ({
      subjects: await db.select({ name: subjects.name }).from(subjects).where(eq(subjects.schoolId, id)),
      bells: await db.select().from(lessonTimes).where(eq(lessonTimes.schoolId, id)),
      classes: await db.select().from(classes).where(eq(classes.schoolId, id)),
      settings: await db.query.schoolSettings.findFirst({ where: eq(schoolSettings.schoolId, id) }),
      ai: await db.query.aiPolicies.findFirst({ where: eq(aiPolicies.schoolId, id) }),
      people: await db.select({ login: users.login, role: users.role }).from(users).where(eq(users.schoolId, id)),
    }));
    expect(got.subjects.map((s) => s.name).sort()).toEqual(['Fizika', 'Matematika']);
    expect(got.bells.map((b) => `${b.shift}:${b.lessonNumber} ${b.startsAt}-${b.endsAt}`).sort()).toEqual(['1:1 08:00:00-08:45:00', '1:2 08:55:00-09:40:00']);
    expect(got.classes).toHaveLength(0);
    expect(got.settings).toMatchObject({
      name: '15-maktab',
      address: 'Urgut sh., Mustaqillik ko‘chasi 5',
      examDefaultMinutes: 45,
      loginStyle: 'ism.familiya',
      languages: ['uz-Latn', 'uz-Cyrl'],
      zoneFromMin: 420,
      zoneToMin: 840,
    });
    // Never copied: the card, the school's own text, the area's place; the contact person's phone stays off the public profile.
    expect(got.settings).toMatchObject({
      paymentCardNumber: null,
      paymentCardHolder: null,
      about: null,
      zoneLat: null,
      zoneLng: null,
      zoneRadiusM: null,
      phone: null,
      logoKey: null,
      studentPasswordHash: null,
    });
    expect(got.ai).toMatchObject({ enabled: true, studentPriceTiyin: 1_500_000, trialStartsAt: null, trialEndsAt: null, decision: null });
    expect(got.ai?.roles.teacher).toEqual({ allowed: false, dailyLimit: 0 });
    expect(got.people).toEqual([{ login: 'sardor.admin', role: 'admin' }]);
    // The template school itself is untouched.
    const template = await withSchool(DEFAULT_SCHOOL_ID, () => db.select().from(subjects).where(eq(subjects.schoolId, DEFAULT_SCHOOL_ID)));
    expect(template).toHaveLength(2);

    // The new administrator signs in to their own school, which already has the subjects.
    const a = new Client(app);
    expect((await a.post('/api/auth/login', { login: 'sardor.admin', password: d.admin.temporaryPassword })).statusCode).toBe(200);
    expect((await a.post('/api/auth/change-password', { currentPassword: d.admin.temporaryPassword, newPassword: 'TestOnly-Sardor-2026' })).statusCode).toBe(200);
    const subjectsSeen = json(await a.get('/api/admin/subjects')).items;
    expect(subjectsSeen.map((s: { name: string }) => s.name).sort()).toEqual(['Fizika', 'Matematika']);

    // The same school again: refused; bad input: refused; a school's administrator: no access.
    const twice = await o.post('/api/platform/schools', { name: '15-maktab', region: 'Samarqand', district: 'Urgut' });
    expect(twice.statusCode).toBe(409);
    expect(json(twice).error.code).toBe('school_exists');
    expect((await o.post('/api/platform/schools', { name: '16-maktab', region: 'Samarqand', contactPhone: '12' })).statusCode).toBe(400);
    expect((await o.post('/api/platform/schools', { name: 'ab', region: 'Samarqand' })).statusCode).toBe(400);
    expect((await a.post('/api/platform/schools', { name: '17-maktab', region: 'Samarqand' })).statusCode).toBe(403);
    // Without «activate»: created and set up, nobody can sign in yet.
    const later = json(await o.post('/api/platform/schools', { name: '18-maktab', region: 'Navoiy', parts: ['subjects'] }));
    expect(later.school.status).toBe('approved');
    expect(later.admin).toBeNull();
    expect(later.copied).toMatchObject({ subjects: 2, bells: 0, settings: false, ai: false });
  });

  it('a school from an application: copy (classes too) and activate in one step; copying again only adds', async () => {
    const o = await owner();
    await seedTemplate();
    const anon = new Client(app);
    const appRes = await anon.post('/api/public/school-applications', { schoolName: '21-maktab', region: 'Andijon', contactName: 'Qodirova Nilufar', contactPhone: '+998 94 555 66 77' });
    const item = json(await o.post(`/api/platform/applications/${json(appRes).id}/review`, { status: 'approved' })).item;
    const id: string = item.schoolId;
    const prep = await o.post(`/api/platform/schools/${id}/prepare`, { parts: ['subjects', 'classes'], activate: { adminFullName: 'Qodirova Nilufar', adminLogin: 'nilufar.admin' } });
    expect(prep.statusCode, prep.body).toBe(200);
    expect(prep.headers['cache-control']).toBe('no-store');
    const p = json(prep);
    expect(p.copied).toMatchObject({ subjects: 2, classes: 1, bells: 0 });
    expect(p.school.status).toBe('active');
    const cls = await withSchool(id, () => db.select().from(classes).where(eq(classes.schoolId, id)));
    expect(cls).toHaveLength(1);
    expect(cls[0]).toMatchObject({ name: '5-A', gradeLevel: 5, shift: 1, room: null, homeroomTeacherId: null });

    // Again, now that it is active: nothing doubled, settings left to its own administration.
    const again = json(await o.post(`/api/platform/schools/${id}/prepare`, { parts: ['subjects', 'settings', 'ai'] }));
    expect(again.copied).toMatchObject({ subjects: 0, settings: false, ai: false });
    expect(again.copied.skipped.join(' ')).toMatch(/Sozlamalar — maktab allaqachon faol/);
    expect(again.admin).toBeNull();
    // Not from itself, not from a school that is not active, not into a rejected one.
    expect((await o.post(`/api/platform/schools/${id}/prepare`, { copyFrom: id, parts: ['subjects'] })).statusCode).toBe(400);
    const waiting = json(await o.post('/api/platform/schools', { name: '22-maktab', region: 'Andijon', parts: [] })).school.id;
    expect((await o.post(`/api/platform/schools/${id}/prepare`, { copyFrom: waiting, parts: ['subjects'] })).statusCode).toBe(409);
    // The decisions are in the platform's log.
    const log = json(await o.get('/api/platform/sign-ins?days=1'));
    expect(log.items.some((r: { user: { login: string } }) => r.user.login === 'platforma')).toBe(true);
  });
});

describe('«Kirishlar» — the sign-in log and who is online', () => {
  it('lists sign-ins and failed attempts across schools with filters; owner only', async () => {
    const o = await owner();
    const t = await userClient(app, 'teacher', 'oqituvchi1', { fullName: 'Karimova Dilnoza' });
    const wrong = await new Client(app).post('/api/auth/login', { login: 'oqituvchi1', password: 'TestOnly-Wrong-1' });
    expect(wrong.statusCode).toBe(401);
    // The failed attempt is written in the background (routes/auth.ts) — wait for it.
    for (let i = 0; i < 50; i++) {
      if (json(await o.get('/api/platform/sign-ins?result=failed')).total > 0) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const all = json(await o.get('/api/platform/sign-ins'));
    const mine = all.items.filter((r: { user: { login: string } }) => r.user.login === 'oqituvchi1');
    expect(mine.map((r: { result: string }) => r.result).sort()).toEqual(['failed', 'ok']);
    const ok = mine.find((r: { result: string }) => r.result === 'ok');
    const failed = mine.find((r: { result: string }) => r.result === 'failed');
    expect(ok).toMatchObject({ client: 'web', ip: null, user: { fullName: 'Karimova Dilnoza', role: 'teacher' }, school: { id: DEFAULT_SCHOOL_ID } });
    expect(failed).toMatchObject({ reason: 'password', reasonLabel: 'Noto‘g‘ri parol' });
    // The address is shown with its last part hidden.
    expect(failed.ip).toMatch(/\.x$|:…$/);
    expect(all.today).toMatchObject({ signIns: expect.any(Number), failed: 1 });
    expect(all.today.people).toBeGreaterThanOrEqual(2);

    expect(json(await o.get('/api/platform/sign-ins?result=failed')).items.every((r: { result: string }) => r.result === 'failed')).toBe(true);
    expect(json(await o.get('/api/platform/sign-ins?q=Dilnoza')).items.every((r: { user: { login: string } }) => r.user.login === 'oqituvchi1')).toBe(true);
    expect(json(await o.get('/api/platform/sign-ins?role=student')).total).toBe(0);
    expect(json(await o.get('/api/platform/sign-ins?schoolId=platform')).items.every((r: { school: unknown }) => r.school === null)).toBe(true);
    expect((await o.get('/api/platform/sign-ins?days=500')).statusCode).toBe(400);
    expect((await t.client.get('/api/platform/sign-ins')).statusCode).toBe(403);
    expect((await t.client.get('/api/platform/online')).statusCode).toBe(403);
  });

  it('«Hozir kim onlayn»: the people the live streams count — name, role, school, website or app', async () => {
    const o = await owner();
    const s = await userClient(app, 'student', 'oquvchi1', { fullName: 'Aliyev Jasur' });
    const fake = { write: () => true, end: () => undefined, writableEnded: false } as unknown as ServerResponse;
    const conn = hub.add({ id: s.user.id, role: 'student', schoolId: DEFAULT_SCHOOL_ID }, null, 'app', fake);
    try {
      const d = json(await o.get('/api/platform/online'));
      expect(d.online).toBe(1);
      expect(d.items).toEqual([expect.objectContaining({ userId: s.user.id, fullName: 'Aliyev Jasur', login: 'oquvchi1', role: 'student', schoolId: DEFAULT_SCHOOL_ID, client: 'app' })]);
      expect(d.items[0].schoolName).toBeTruthy();
    } finally {
      hub.remove(conn);
    }
    expect(json(await o.get('/api/platform/online')).online).toBe(0);
  });
});

describe('«AI yordamchi»', () => {
  async function attackTeacher() {
    const t = await userClient(app, 'teacher', 'nishon', { fullName: 'Nishon Hisob' });
    for (let i = 0; i < 5; i++) expect((await new Client(app).post('/api/auth/login', { login: 'nishon', password: `TestOnly-Wrong-${i}` })).statusCode).toBe(401);
    // …and then someone gets in.
    const c = new Client(app);
    expect((await c.post('/api/auth/login', { login: 'nishon', password: PASSWORD })).statusCode).toBe(200);
    return { first: t.client, second: c, id: t.user.id };
  }
  const waitFor = async (fn: () => Promise<boolean>) => {
    for (let i = 0; i < 60; i++) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('timed out');
  };

  it('without a free AI: rule findings only, said honestly; actions run only on the owner’s press', async () => {
    const o = await owner();
    setAiProviderForTests(null);
    const t = await attackTeacher();
    await waitFor(async () => json(await o.get('/api/platform/sign-ins?result=failed')).total >= 5);
    // An old error nobody has seen for 10 days.
    await asPlatform(() =>
      db
        .insert(errorEvents)
        .values({ source: 'server', fingerprint: 'test-old', message: 'TEST eski xato', count: 2, firstAt: new Date(Date.now() - 12 * 86_400_000), lastAt: new Date(Date.now() - 10 * 86_400_000) }),
    );

    const r = json(await o.post('/api/platform/assistant/report'));
    expect(r.via).toBe('rules');
    expect(r.summary).toBeNull();
    expect(r.aiError).toMatch(/Bepul AI/);
    const ids = r.findings.map((f: { id: string }) => f.id);
    expect(ids).toContain(`attack-in:${t.id}`);
    expect(ids).toContain('errors-stale');
    expect(ids).toContain('ai-free');
    const attack = r.findings.find((f: { id: string }) => f.id === `attack-in:${t.id}`);
    expect(attack).toMatchObject({ level: 'danger', action: { kind: 'close_sessions', userId: t.id } });
    expect(r.findings[0].level).toBe('danger'); // the most serious first

    // Questions and free-text drafts need the AI — refused honestly; an application draft falls back to a template.
    expect((await o.post('/api/platform/assistant/ask', { question: 'Bugun nima muhim?' })).statusCode).toBe(503);
    expect((await o.post('/api/platform/assistant/draft', { message: 'Salom, ulanish qancha turadi?' })).statusCode).toBe(503);
    const anon = new Client(app);
    const appRes = json(await anon.post('/api/public/school-applications', { schoolName: '30-maktab', region: 'Xorazm', contactName: 'Rahimov Anvar', contactPhone: '+998 95 777 88 99' }));
    const tpl = json(await o.post('/api/platform/assistant/draft', { applicationId: appRes.id, intent: 'received' }));
    expect(tpl.via).toBe('template');
    expect(tpl.text).toContain('Rahimov Anvar');
    expect(tpl.text).toContain(`№${appRes.number}`);

    // The owner presses «Barcha sessiyalarini yopish»: both of the account's sessions end at once.
    const done = await o.post('/api/platform/assistant/action', { kind: 'close_sessions', userId: t.id });
    expect(done.statusCode, done.body).toBe(200);
    expect(json(done).done).toMatch(/2 ta sessiyasi yopildi/);
    expect(await asPlatform(() => db.select().from(sessions).where(eq(sessions.userId, t.id)))).toHaveLength(0);
    expect((await t.first.get('/api/auth/me')).statusCode).toBe(401);
    expect((await t.second.get('/api/auth/me')).statusCode).toBe(401);
    // Old errors: marked solved on the press.
    expect(json(await o.post('/api/platform/assistant/action', { kind: 'resolve_stale_errors' })).done).toMatch(/1 ta eski xato/);
    const [old] = await asPlatform(() => db.select().from(errorEvents).where(eq(errorEvents.fingerprint, 'test-old')));
    expect(old?.resolvedAt).toBeTruthy();
    // Nothing else can be run, and the owner's own sessions are not closed from here.
    expect((await o.post('/api/platform/assistant/action', { kind: 'delete_school' })).statusCode).toBe(400);
    const me = json(await o.get('/api/auth/me')).user;
    expect((await o.post('/api/platform/assistant/action', { kind: 'close_sessions', userId: me.id })).statusCode).toBe(400);
    // Only the owner.
    const a = await userClient(app, 'admin', 'admin1');
    for (const path of ['report', 'ask', 'draft', 'action']) expect((await a.client.post(`/api/platform/assistant/${path}`, {})).statusCode).toBe(403);
  });

  it('with a free AI: plain words from the facts — no logins, names or addresses reach the AI', async () => {
    const o = await owner();
    const t = await attackTeacher();
    await waitFor(async () => json(await o.get('/api/platform/sign-ins?result=failed')).total >= 5);
    const asked: AiStreamRequest[] = [];
    setAiProviderForTests({
      name: 'test-free',
      async *stream(request: AiStreamRequest): AsyncGenerator<AiStreamEvent> {
        asked.push(request);
        yield { type: 'text', text: '**Umumiy holat:** bitta hisobga hujum bo‘lgan.\n- Sessiyalarini yoping\n- Parolni almashtirtiring' };
        yield { type: 'done', inputTokens: 10, outputTokens: 10, stopReason: 'end_turn' };
      },
    });
    const r = json(await o.post('/api/platform/assistant/report'));
    expect(r.via).toBe('ai');
    expect(r.summary).toContain('Umumiy holat');
    expect(r.findings.some((f: { id: string }) => f.id === `attack-in:${t.id}`)).toBe(true);
    const sent = JSON.stringify(asked.map((x) => [x.system, x.messages]));
    expect(sent).not.toContain('nishon');
    expect(sent).not.toContain('Nishon Hisob');
    expect(sent).not.toMatch(/127\.0\.0|::1|::ffff/);
    expect(sent).toContain('bir hisob');
    expect(asked[0]?.meta?.userId).toBeTruthy();

    const ans = json(
      await o.post('/api/platform/assistant/ask', {
        question: 'Xavfsizlik bo‘yicha nima qilay?',
        history: [
          { role: 'user', content: 'Salom' },
          { role: 'assistant', content: 'Salom!' },
        ],
      }),
    );
    expect(ans.answer).toContain('Sessiyalarini yoping');
    expect(asked.at(-1)?.messages.at(-1)).toEqual({ role: 'user', content: 'Xavfsizlik bo‘yicha nima qilay?' });
    expect(asked.at(-1)?.messages).toHaveLength(3);

    const reply = json(await o.post('/api/platform/assistant/draft', { message: 'Assalomu alaykum, maktabimizni qanday ulaymiz?', note: 'ariza formasini taklif qil' }));
    expect(reply.via).toBe('ai');
    expect(asked.at(-1)?.messages[0]?.content).toContain('maktabimizni qanday ulaymiz');
    expect(asked.at(-1)?.messages[0]?.content).toContain('ariza formasini taklif qil');
    // The AI only words things: the action is still the owner's (no session was closed by the report).
    expect(
      (
        await asPlatform(() =>
          db
            .select()
            .from(sessions)
            .where(and(eq(sessions.userId, t.id))),
        )
      ).length,
    ).toBe(2);
  });
});
