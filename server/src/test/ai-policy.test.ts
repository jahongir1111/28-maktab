import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { aiKeys, aiMessages, aiPolicies, aiRequests, auditLogs, notifications, payments, subscriptions } from '@m28/core/db/schema.js';
import { setAiProviderForTests } from '@m28/core/ai/provider.js';
import { setPanelAiKey } from '@m28/core/config.js';
import { loadAiKeys } from '@m28/core/services/ai-keys.js';
import { clearAiSettingsCache } from '@m28/core/services/ai-monitor.js';
import { type FakeAi, startFakeAi } from '@m28/core/testing/fake-ai.js';
import { type Client, json, makeApp, resetData, userClient, ownerClient } from './helpers.js';

/**
 * AI keys entered in the panel, paid providers only with the administrator's «yes», a school's AI rules, the
 * one-month trial, its report (real numbers from the usage log), the decision after it and students' AI
 * permissions — through the API, against the local AI stand-in. Every key and account here is TEST-ONLY.
 */
let app: FastifyInstance;
let fake: FakeAi;
const GROQ_KEY = 'gsk_TESTONLYpanelKey0123456789abcdefWXYZ';

beforeAll(async () => {
  fake = await startFakeAi(18765);
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await fake.close();
  await pool.end();
});
beforeEach(async () => {
  await resetData();
  clearAiSettingsCache();
  setAiProviderForTests(undefined);
  for (const p of ['anthropic', 'openai', 'gemini', 'groq'] as const) setPanelAiKey(p, null);
  fake.mode = { anthropic: 'ok', openai: 'ok', gemini: 'ok', groq: 'ok' };
  fake.reply = { anthropic: 'Javob (Claude)', openai: 'Javob (ChatGPT)', gemini: 'Javob (Gemini)', groq: 'Javob (Groq)' };
  fake.freeLimit = {};
  fake.groqTpm = null;
  fake.requests = [];
});

const events = (res: LightMyRequestResponse) =>
  res.body
    .split('\n\n')
    .map((b) => b.trim())
    .filter((b) => b && !b.startsWith(':'))
    .map((block) => ({ event: /^event: (.+)$/m.exec(block)?.[1] ?? 'message', data: JSON.parse(/^data: (.+)$/m.exec(block)?.[1] ?? 'null') }));
const ask = (c: Client, content = 'Fotosintez nima?') => c.post('/api/ai/chat', { content });
const answered = (res: LightMyRequestResponse) => res.statusCode === 200 && events(res).some((e) => e.event === 'done');

const allRoles = (limit = 40) => ({
  student: { allowed: true, dailyLimit: limit },
  teacher: { allowed: true, dailyLimit: limit },
  parent: { allowed: true, dailyLimit: limit },
  admin: { allowed: true, dailyLimit: limit },
});
const policy = (over: Record<string, unknown> = {}) => ({ enabled: true, roles: allRoles(), trialStartsAt: null, trialEndsAt: null, trialUserIds: [], studentPriceTiyin: null, ...over });

describe('AI keys in the admin panel', () => {
  it('sealed in the database, never sent back; a key the provider rejects is not kept; audited without the key', async () => {
    const { client: admin, user } = await ownerClient(app);
    expect(json(await admin.put('/api/platform/ai/keys/groq', { key: 'mening parolim 12345' })).error.code).toBe('bad_key_shape');
    const ok = await admin.put('/api/platform/ai/keys/groq', { key: GROQ_KEY });
    expect(ok.statusCode).toBe(200);
    expect(json(ok)).toMatchObject({ saved: true, hint: '…WXYZ', check: { ok: true } });
    expect(ok.body).not.toContain(GROQ_KEY);
    const [row] = await db.select().from(aiKeys).where(eq(aiKeys.provider, 'groq'));
    expect(row!.sealed.startsWith('sb1:')).toBe(true);
    expect(row!.sealed).not.toContain(GROQ_KEY.slice(4, 20));
    // The panel's key is the one used now; the overview says where it comes from — never what it is.
    const view = await admin.get('/api/platform/ai');
    expect(view.body).not.toContain(GROQ_KEY);
    expect(json(view).providers.find((p: { name: string }) => p.name === 'groq')).toMatchObject({ keySource: 'panel', keyMasked: 'gsk_…WXYZ', paid: false });
    expect(json(view).keys.groq).toMatchObject({ source: 'panel', hint: '…WXYZ' });
    expect(fake.requests.some((r) => r.provider === 'groq' && r.headers.authorization === `Bearer ${GROQ_KEY}`)).toBe(true);
    // Another process (the restarted server) reads it back from the database with the server's key.
    setPanelAiKey('groq', null);
    await loadAiKeys();
    expect(json(await admin.get('/api/platform/ai')).keys.groq.source).toBe('panel');
    const logs = await asPlatform(() =>
      db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.actorId, user.id), eq(auditLogs.action, 'ai.key_set'))),
    );
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs[0]!.meta)).not.toContain(GROQ_KEY);
    // A key the provider refuses (401) is not kept.
    fake.mode.groq = 'auth';
    const bad = json(await admin.put('/api/platform/ai/keys/groq', { key: 'gsk_TESTONLYrevokedKey000000000000000000' }));
    expect(bad).toMatchObject({ saved: false, check: { ok: false, kind: 'auth' } });
    expect(await db.select().from(aiKeys)).toEqual([]);
    expect(bad.keys.groq.source).toBe('env');
    // Removing the panel's key falls back to .env.
    fake.mode.groq = 'ok';
    await admin.put('/api/platform/ai/keys/groq', { key: GROQ_KEY });
    expect(json(await admin.del('/api/platform/ai/keys/groq')).keys.groq.source).toBe('env');
    // Only the platform's owner — not a teacher, not a school's director.
    const { client: teacher } = await userClient(app, 'teacher', 'ustoz1');
    const { client: director } = await userClient(app, 'admin', 'direktor');
    for (const c of [teacher, director]) expect((await c.put('/api/platform/ai/keys/groq', { key: GROQ_KEY })).statusCode).toBe(403);
  });

  it('a paid provider is switched on only with the platform owner’s explicit «yes»', async () => {
    const { client: admin, user } = await ownerClient(app);
    const order = (anthropic: boolean) => [
      { name: 'gemini', enabled: true },
      { name: 'groq', enabled: true },
      { name: 'anthropic', enabled: anthropic },
      { name: 'openai', enabled: false },
    ];
    expect((await admin.put('/api/platform/ai/settings', { providers: order(false) })).statusCode).toBe(200);
    const refused = await admin.put('/api/platform/ai/settings', { providers: order(true) });
    expect([refused.statusCode, json(refused).error.code]).toEqual([400, 'paid_confirm_required']);
    expect(json(refused).error.message).toMatch(/pullik/);
    const yes = await admin.put('/api/platform/ai/settings', { providers: order(true), paidConfirmed: true });
    expect(json(yes).providers.find((p: { name: string }) => p.name === 'anthropic')).toMatchObject({ enabled: true, paid: true });
    const logs = await asPlatform(() =>
      db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.actorId, user.id), eq(auditLogs.action, 'ai.settings'))),
    );
    expect(logs.some((l) => JSON.stringify(l.meta).includes('paidApproved'))).toBe(true);
  });
});

describe('a school’s AI rules, the trial and the decision', () => {
  it('without rules — as before; roles and daily limits; switched off', async () => {
    const { client: admin } = await userClient(app, 'admin', 'direktor');
    const { client: student } = await userClient(app, 'student', 'oquvchi1');
    const { client: teacher } = await userClient(app, 'teacher', 'ustoz1');
    expect(answered(await ask(student))).toBe(true);
    const roles = { ...allRoles(), student: { allowed: false, dailyLimit: 10 }, teacher: { allowed: true, dailyLimit: 2 } };
    expect((await admin.put('/api/admin/ai/policy', policy({ roles }))).statusCode).toBe(200);
    const no = await ask(student);
    expect([no.statusCode, json(no).error.code]).toEqual([403, 'ai_role_off']);
    expect(json(await student.get('/api/ai/status')).access).toMatchObject({ ok: false, code: 'ai_role_off' });
    expect(answered(await ask(teacher))).toBe(true);
    expect(answered(await ask(teacher))).toBe(true);
    const third = await ask(teacher);
    expect([third.statusCode, json(third).error.code]).toEqual([429, 'ai_daily_limit']);
    expect(json(await teacher.get('/api/ai/status'))).toMatchObject({ dailyLimit: 2, usedToday: 2, access: { ok: true } });
    await admin.put('/api/admin/ai/policy', policy({ enabled: false }));
    expect(json(await ask(teacher)).error.code).toBe('ai_off');
    // Not an administrator: no rules to change.
    expect((await teacher.put('/api/admin/ai/policy', policy())).statusCode).toBe(403);
  });

  it('a trial for chosen people; decision only after it; B — students with Premium or a given permission; report and 👍/👎', async () => {
    const { client: admin } = await userClient(app, 'admin', 'direktor');
    const { client: t1, user: teacher1 } = await userClient(app, 'teacher', 'ustoz1');
    const { client: t2 } = await userClient(app, 'teacher', 'ustoz2');
    const { client: s1, user: student1 } = await userClient(app, 'student', 'oquvchi1');
    const now = Date.now();
    const day = 86_400_000;
    // A 30-day trial from today for teacher 1 and student 1 only.
    const start = new Date(now - 60_000).toISOString();
    const saved = json(await admin.put('/api/admin/ai/policy', policy({ trialStartsAt: start, trialUserIds: [teacher1.id, student1.id] })));
    expect(saved.policy).toMatchObject({ phase: 'active', configured: true });
    expect(new Date(saved.policy.trialEndsAt).getTime() - new Date(start).getTime()).toBe(30 * day);
    const r1 = await ask(t1, 'Test savollari tuzib bering');
    expect(answered(r1)).toBe(true);
    expect(json(await ask(t2)).error.code).toBe('ai_trial_only');
    expect(answered(await ask(s1))).toBe(true);
    expect(json(await s1.get('/api/ai/status')).trial).toMatchObject({ phase: 'active' });
    // 👍 / 👎 on one's own answer only.
    const answerId = events(r1).find((e) => e.event === 'done')!.data.message.id as string;
    expect((await s1.post(`/api/ai/messages/${answerId}/feedback`, { rating: 1 })).statusCode).toBe(404);
    expect((await t1.post(`/api/ai/messages/${answerId}/feedback`, { rating: -1, comment: 'Javob qisqa' })).statusCode).toBe(200);
    expect((await t1.post(`/api/ai/messages/${answerId}/feedback`, { rating: 1, comment: 'Yaxshi, foydali' })).statusCode).toBe(200);
    // One's own question is not an answer.
    const [answer] = await db.select({ conversationId: aiMessages.conversationId }).from(aiMessages).where(eq(aiMessages.id, answerId));
    const [question] = await db
      .select({ id: aiMessages.id })
      .from(aiMessages)
      .where(and(eq(aiMessages.conversationId, answer!.conversationId), eq(aiMessages.role, 'user')));
    expect((await t1.post(`/api/ai/messages/${question!.id}/feedback`, { rating: 1 })).statusCode).toBe(400);
    // No decision while the trial runs.
    const early = await admin.post('/api/admin/ai/policy/decision', { decision: 'all', confirm: true });
    expect([early.statusCode, json(early).error.code]).toEqual([409, 'trial_not_ended']);
    // The report: the real usage log of this school.
    const report = json(await admin.get('/api/admin/ai/policy')).report;
    const rows = await db.select().from(aiRequests);
    expect(report.totals.attempts).toBe(rows.filter((r) => r.channel !== 'check').length);
    expect(report.totals.ok).toBe(rows.filter((r) => r.ok && r.channel !== 'check').length);
    expect(report.totals.users).toBe(2);
    expect(report.feedback).toMatchObject({ up: 1, down: 0, comments: [expect.objectContaining({ rating: 1, comment: 'Yaxshi, foydali', role: 'teacher' })] });
    expect(report.cost.usd).toBeNull();
    // The trial ended — nothing changes by itself.
    await db.update(aiPolicies).set({ trialStartsAt: new Date(now - 31 * day), trialEndsAt: new Date(now - day) });
    expect(json(await admin.get('/api/admin/ai/policy')).policy.phase).toBe('ended');
    expect(json(await ask(t2)).error.code).toBe('ai_trial_only');
    // Without an explicit «yes» — refused.
    expect((await admin.post('/api/admin/ai/policy/decision', { decision: 'premium_students' })).statusCode).toBe(400);
    await admin.put('/api/admin/ai/policy', {
      ...policy({ trialStartsAt: new Date(now - 31 * day).toISOString(), trialEndsAt: new Date(now - day).toISOString(), trialUserIds: [teacher1.id, student1.id] }),
      studentPriceTiyin: 1_500_000,
    });
    const b = json(await admin.post('/api/admin/ai/policy/decision', { decision: 'premium_students', confirm: true }));
    expect(b.policy).toMatchObject({ phase: 'decided', decision: 'premium_students', trialUserIds: [] });
    // B: teachers keep it; a student without Premium is told the way (no charge), with the price.
    expect(answered(await ask(t2))).toBe(true);
    const paywall = await ask(s1);
    expect([paywall.statusCode, json(paywall).error.code]).toEqual([402, 'ai_premium_required']);
    expect(json(paywall).error.message).toMatch(/15 000 so‘m.*avtomatik to‘lov yo‘q/);
    // A permission given by the administration (e.g. after a payment it approved) opens it; taking it back closes it.
    expect((await t1.post('/api/admin/ai/grants', { userId: student1.id, months: 1 })).statusCode).toBe(403);
    const g = json(await admin.post('/api/admin/ai/grants', { userId: student1.id, months: 1 }));
    expect(g.grants).toEqual([expect.objectContaining({ userId: student1.id, active: true })]);
    expect(answered(await ask(s1))).toBe(true);
    expect((await admin.post('/api/admin/ai/grants', { userId: teacher1.id, months: 1 })).statusCode).toBe(400);
    await admin.del(`/api/admin/ai/grants/${student1.id}`);
    expect(json(await ask(s1)).error.code).toBe('ai_premium_required');
    // Premium opens it too.
    const [order] = await db
      .insert(payments)
      .values({ userId: student1.id, planId: '1m', months: 1, amountTiyin: 2_500_000, provider: 'manual', method: 'card', status: 'paid', paidAt: new Date() })
      .returning();
    await db.insert(subscriptions).values({ userId: student1.id, planId: '1m', paymentId: order!.id, startsAt: new Date(now - 60_000), endsAt: new Date(now + 30 * day) });
    expect(answered(await ask(s1))).toBe(true);
    // Decision A: everyone.
    expect(json(await admin.post('/api/admin/ai/policy/decision', { decision: 'all', confirm: true })).policy.decision).toBe('all');
    const audit = await db.select().from(auditLogs).where(eq(auditLogs.action, 'ai.decision'));
    expect(audit.map((a) => (a.meta as { decision: string }).decision)).toEqual(expect.arrayContaining(['premium_students', 'all']));
  });

  it('a provider’s limit runs out → the next one answers and the platform owner is told once a day', async () => {
    const { client: admin, user: adminUser } = await ownerClient(app);
    const { client: teacher } = await userClient(app, 'teacher', 'ustoz1');
    await admin.put('/api/platform/ai/settings', {
      providers: [
        { name: 'openai', enabled: true },
        { name: 'groq', enabled: true },
        { name: 'anthropic', enabled: false },
        { name: 'gemini', enabled: false },
      ],
    });
    fake.mode.openai = 'quota';
    const r = await ask(teacher);
    expect(events(r).find((e) => e.event === 'done')?.data.message.content).toBe('Javob (Groq)');
    expect(answered(await ask(teacher))).toBe(true);
    let notes: (typeof notifications.$inferSelect)[] = [];
    for (let i = 0; i < 40 && notes.length === 0; i++) {
      await new Promise((res) => setTimeout(res, 50));
      notes = await asPlatform(() =>
        db
          .select()
          .from(notifications)
          .where(and(eq(notifications.userId, adminUser.id), eq(notifications.kind, 'ai.quota'))),
      );
    }
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ title: 'AI: ChatGPT (OpenAI) limiti tugadi', link: '/app/ai-providers' });
    expect(notes[0]!.body).toMatch(/Groq/);
    // A free tier's daily limit (Gemini «…PerDay…FreeTier», its spare free model too) is told the same way.
    await admin.put('/api/platform/ai/settings', {
      providers: [
        { name: 'gemini', enabled: true },
        { name: 'groq', enabled: true },
        { name: 'openai', enabled: false },
        { name: 'anthropic', enabled: false },
      ],
    });
    fake.freeLimit = { 'gemini-3.8-flash': 'day', 'gemini-3.5-flash-lite': 'day' };
    expect(events(await ask(teacher)).find((e) => e.event === 'done')?.data.message.content).toBe('Javob (Groq)');
    let gem: (typeof notifications.$inferSelect)[] = [];
    for (let i = 0; i < 40 && gem.length === 0; i++) {
      await new Promise((res) => setTimeout(res, 50));
      gem = await asPlatform(() =>
        db
          .select()
          .from(notifications)
          .where(and(eq(notifications.userId, adminUser.id), eq(notifications.title, 'AI: Gemini (Google) limiti tugadi'))),
      );
    }
    expect(gem).toHaveLength(1);
  });
});
