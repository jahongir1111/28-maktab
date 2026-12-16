import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { aiJobs, aiMessages, aiProviderStatus, aiRequests, auditLogs } from '@m28/core/db/schema.js';
import { setAiProviderForTests } from '@m28/core/ai/provider.js';
import { processAiJobs, queueAiQuestion, waitForAiJob } from '@m28/core/services/ai-jobs.js';
import { clearAiSettingsCache } from '@m28/core/services/ai-monitor.js';
import { type FakeAi, startFakeAi } from '@m28/core/testing/fake-ai.js';
import { json, makeApp, ownerClient, resetData, userClient } from './helpers.js';

/**
 * The three AI providers end to end through the API server, against a local stand-in that speaks
 * the Anthropic, OpenAI and Gemini wire formats (the test environment points the base URLs there).
 */
let app: FastifyInstance;
let fake: FakeAi;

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
  fake.mode = { anthropic: 'ok', openai: 'ok', gemini: 'ok', groq: 'ok' };
  fake.reply = { anthropic: 'Ishlayapman (Claude)', openai: 'Ishlayapman (ChatGPT)', gemini: 'Ishlayapman (Gemini)', groq: 'Ishlayapman (Groq)' };
  fake.freeLimit = {};
  fake.groqTpm = null;
  fake.requests = [];
});

function sseEvents(res: LightMyRequestResponse): { event: string; data: any }[] {
  return res.body
    .split('\n\n')
    .map((b) => b.trim())
    .filter((b) => b && !b.startsWith(':'))
    .map((block) => ({ event: /^event: (.+)$/m.exec(block)?.[1] ?? 'message', data: JSON.parse(/^data: (.+)$/m.exec(block)?.[1] ?? 'null') }));
}
const answerOf = (res: LightMyRequestResponse) => sseEvents(res).find((e) => e.event === 'done')?.data.message.content as string | undefined;

describe('AI providers (the platform owner only)', () => {
  it('shows providers with masked keys only, in the configured order; others are refused', async () => {
    const { client: admin } = await ownerClient(app);
    const res = await admin.get('/api/platform/ai');
    expect(res.statusCode).toBe(200);
    // The keys themselves never leave the server.
    for (const secret of ['sk-ant-test-only-key-0001', 'sk-test-only-key-0002', 'AIza-test-only-key-0003', 'gsk_test-only-key-0004']) expect(res.body).not.toContain(secret);
    const d = json(res);
    expect(d.providers.map((p: any) => [p.name, p.role, p.keyMasked])).toEqual([
      ['anthropic', 'primary', 'sk-ant-…0001'],
      ['openai', 'fallback', 'sk-…0002'],
      ['gemini', 'fallback', 'AIza…0003'],
      ['groq', 'fallback', 'gsk_…0004'],
    ]);
    // Where to get a key and what is free; Google's own rule about users under 18 is shown with Gemini.
    expect(d.providers.find((p: any) => p.name === 'groq')).toMatchObject({ keyPage: 'https://console.groq.com/keys', freeTier: expect.stringMatching(/gpt-oss-120b/) });
    expect(d.providers.find((p: any) => p.name === 'gemini')).toMatchObject({ keyPage: 'https://aistudio.google.com/apikey', terms: expect.stringMatching(/18 yosh/) });
    expect(d.providers.find((p: any) => p.name === 'anthropic').freeTier).toBeNull();
    // Only the platform's owner: a teacher and a school's director (even school 28's) are refused.
    for (const [role, login] of [
      ['teacher', 'oqituvchi'],
      ['admin', 'direktor'],
    ] as const) {
      const { client } = await userClient(app, role, login);
      expect((await client.get('/api/platform/ai')).statusCode).toBe(403);
      expect((await client.post('/api/platform/ai/check', {})).statusCode).toBe(403);
      expect((await client.put('/api/platform/ai/settings', { providers: [{ name: 'groq', enabled: true }] })).statusCode).toBe(403);
    }
  });

  it('saves order, switches a provider off and overrides a model (audited); bad input is refused', async () => {
    const { client: admin, user } = await ownerClient(app);
    const res = await admin.put('/api/platform/ai/settings', {
      providers: [
        { name: 'gemini', enabled: true, model: 'gemini-3.6-flash' },
        { name: 'anthropic', enabled: true, model: null },
        { name: 'openai', enabled: false, model: '' },
      ],
    });
    expect(res.statusCode).toBe(200);
    expect(json(res).providers.map((p: any) => [p.name, p.role, p.model])).toEqual([
      ['gemini', 'primary', 'gemini-3.6-flash'],
      ['anthropic', 'fallback', 'claude-haiku-5-5'],
      ['openai', 'off', 'gpt-5.6-luna'],
      // Not in the saved list (e.g. a provider added in a later version): kept, at the end.
      ['groq', 'fallback', 'openai/gpt-oss-120b'],
    ]);
    // A platform event (the owner has no school): read in platform mode.
    const audit = await asPlatform(() =>
      db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.action, 'ai.settings'), eq(auditLogs.actorId, user.id))),
    );
    expect(audit).toHaveLength(1);
    expect((await admin.put('/api/platform/ai/settings', { providers: [{ name: 'mistral', enabled: true }] })).statusCode).toBe(400);
    expect((await admin.put('/api/platform/ai/settings', { providers: [{ name: 'openai', enabled: true, model: 'bad model; drop' }] })).statusCode).toBe(400);
  });

  it('connection check sends one real request through the same code path and records the outcome', async () => {
    const { client: admin } = await ownerClient(app);
    fake.mode.openai = 'quota';
    const res = await admin.post('/api/platform/ai/check', {});
    expect(res.statusCode).toBe(200);
    const results = Object.fromEntries(json(res).results.map((r: any) => [r.provider, r]));
    expect(results.anthropic).toMatchObject({ ok: true, reply: 'Ishlayapman (Claude)', model: 'claude-haiku-5-5' });
    expect(results.gemini).toMatchObject({ ok: true, reply: 'Ishlayapman (Gemini)' });
    expect(results.groq).toMatchObject({ ok: true, reply: 'Ishlayapman (Groq)', model: 'openai/gpt-oss-120b' });
    expect(results.openai).toMatchObject({ ok: false, kind: 'quota' });
    expect(results.openai.message).toMatch(/mablag‘|limit/);
    expect(fake.requests.map((r) => r.provider).sort()).toEqual(['anthropic', 'gemini', 'groq', 'openai']);

    const status = await db.select().from(aiProviderStatus);
    expect(status.find((s) => s.provider === 'openai')).toMatchObject({ lastCheckOk: false, lastErrorKind: 'quota' });
    expect(status.find((s) => s.provider === 'anthropic')).toMatchObject({ lastCheckOk: true });
    const log = await db.select().from(aiRequests);
    expect(log.every((r) => r.channel === 'check')).toBe(true);
    // The admin page shows the cause in Uzbek.
    const overview = json(await admin.get('/api/platform/ai'));
    expect(overview.providers.find((p: any) => p.name === 'openai').status.lastErrorHint).toMatch(/mablag‘/);
  });
});

describe('answers with fallback', () => {
  it('the main provider fails before answering → the next one answers; both attempts are logged', async () => {
    fake.mode.anthropic = 'auth';
    const { client, user } = await userClient(app, 'student', 'oquvchi');
    const res = await client.post('/api/ai/chat', { content: 'Kasr nima?' });
    expect(answerOf(res)).toBe('Ishlayapman (ChatGPT)');
    const log = await db.select().from(aiRequests).orderBy(aiRequests.id);
    expect(log.map((r) => [r.provider, r.ok, r.errorKind, r.fallback, r.channel, r.userId])).toEqual([
      ['anthropic', false, 'auth', false, 'web', user.id],
      ['openai', true, null, true, 'web', user.id],
    ]);
    expect(log[1]).toMatchObject({ inputTokens: 20, outputTokens: 7 });
    // Question and answer texts are not in the log.
    expect(JSON.stringify(log)).not.toContain('Kasr');
  });

  it('the order chosen in the admin panel is followed (Gemini first)', async () => {
    const { client: admin } = await ownerClient(app);
    await admin.put('/api/platform/ai/settings', {
      providers: [
        { name: 'gemini', enabled: true },
        { name: 'openai', enabled: true },
        { name: 'anthropic', enabled: false },
      ],
    });
    const { client } = await userClient(app, 'student', 'oquvchi');
    expect(answerOf(await client.post('/api/ai/chat', { content: 'Salom' }))).toBe('Ishlayapman (Gemini)');
    expect(fake.requests.map((r) => r.provider)).toEqual(['gemini']);
  });

  it('all providers failing → an honest error, no invented answer; the daily reply is refunded', async () => {
    fake.mode = { anthropic: 'auth', openai: 'auth', gemini: 'auth', groq: 'auth' };
    const { client } = await userClient(app, 'student', 'oquvchi');
    const events = sseEvents(await client.post('/api/ai/chat', { content: 'Salom' }));
    expect(events.at(-1)!.event).toBe('error');
    expect(events.at(-1)!.data.code).toBe('misconfigured');
    expect(events.some((e) => e.event === 'delta')).toBe(false);
    expect(json(await client.get('/api/ai/status')).usedToday).toBe(0);
  });

  it('a failure after the first words is not hidden behind another provider', async () => {
    fake.mode.anthropic = 'midstream';
    const { client } = await userClient(app, 'student', 'oquvchi');
    const events = sseEvents(await client.post('/api/ai/chat', { content: 'Salom' }));
    expect(events.filter((e) => e.event === 'delta').length).toBeGreaterThan(0);
    expect(events.at(-1)!.event).toBe('error');
    expect(fake.requests.map((r) => r.provider)).toEqual(['anthropic']);
  });
});

describe('free keys only (Gemini from Google AI Studio, Groq)', () => {
  async function freeKeysOnly() {
    const { client: admin } = await ownerClient(app);
    const res = await admin.put('/api/platform/ai/settings', {
      providers: [
        { name: 'gemini', enabled: true },
        { name: 'groq', enabled: true },
        { name: 'anthropic', enabled: false },
        { name: 'openai', enabled: false },
      ],
    });
    expect(res.statusCode).toBe(200);
    return admin;
  }

  it('Gemini’s free limit used up → its spare free model answers; the log names the model that answered', async () => {
    await freeKeysOnly();
    fake.freeLimit['gemini-3.8-flash'] = 'minute';
    const { client } = await userClient(app, 'student', 'oquvchi');
    expect(answerOf(await client.post('/api/ai/chat', { content: 'Kasr nima?' }))).toBe('Ishlayapman (Gemini)');
    expect(fake.requests.map((r) => r.body.model)).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
    const log = await db.select().from(aiRequests);
    expect(log.map((r) => [r.provider, r.model, r.ok, r.fallback])).toEqual([['gemini', 'gemini-3.5-flash-lite', true, false]]);
  });

  it('both Gemini models used up for today → Groq answers (no «money ran out», no «settings problem»)', async () => {
    await freeKeysOnly();
    fake.freeLimit = { 'gemini-3.8-flash': 'day', 'gemini-3.5-flash-lite': 'day' };
    const { client } = await userClient(app, 'student', 'oquvchi');
    expect(answerOf(await client.post('/api/ai/chat', { content: 'Kasr nima?' }))).toBe('Ishlayapman (Groq)');
    const log = await db.select().from(aiRequests).orderBy(aiRequests.id);
    expect(log.map((r) => [r.provider, r.ok, r.errorKind, r.fallback])).toEqual([
      ['gemini', false, 'rate_limit', false],
      ['groq', true, null, true],
    ]);
    expect(log[0]!.errorDetail).toMatch(/^\[free tier, per day\]/);
  });

  it('every free limit used up → the user is told it works again tomorrow; the admin sees which limit', async () => {
    const admin = await freeKeysOnly();
    fake.freeLimit = { 'gemini-3.8-flash': 'day', 'gemini-3.5-flash-lite': 'day' };
    fake.mode.groq = 'free-day';
    const { client } = await userClient(app, 'student', 'oquvchi');
    const events = sseEvents(await client.post('/api/ai/chat', { content: 'Salom' }));
    expect(events.at(-1)).toMatchObject({ event: 'error', data: { code: 'rate_limited' } });
    expect(events.at(-1)!.data.message).toContain('bugungi limiti tugadi');
    expect(events.some((e) => e.event === 'delta')).toBe(false);
    // Nothing was answered, so the reply does not count against the user's daily limit.
    expect(json(await client.get('/api/ai/status')).usedToday).toBe(0);
    const overview = json(await admin.get('/api/platform/ai'));
    const errors = overview.recentErrors.map((e: any) => [e.provider, e.kind, e.hint]);
    expect(errors).toContainEqual(['groq', 'rate_limit', expect.stringMatching(/^Bepul tarif limiti \(kunlik\) tugadi/)]);
    expect(errors).toContainEqual(['gemini', 'rate_limit', expect.stringMatching(/^Bepul tarif limiti \(kunlik\) tugadi/)]);
  });

  it('connection check: the spare model’s answer is reported as such, a used-up key as a free-tier limit', async () => {
    const admin = await freeKeysOnly();
    fake.freeLimit['gemini-3.8-flash'] = 'minute';
    fake.mode.groq = 'free-day';
    const results = Object.fromEntries(json(await admin.post('/api/platform/ai/check', {})).results.map((r: any) => [r.provider, r]));
    expect(results.gemini).toMatchObject({ ok: true, reply: 'Ishlayapman (Gemini)', model: 'gemini-3.8-flash' });
    expect(results.gemini.message).toMatch(
      /^Ulandi — javob zaxira bepul modeldan keldi \(gemini-3\.5-flash-lite, [\d.]+ s\): gemini-3\.8-flash hozircha javob bermadi \(bepul limiti tugagan yoki model band\)$/,
    );
    expect(results.groq).toMatchObject({ ok: false, kind: 'rate_limit' });
    expect(results.groq.message).toMatch(/^Bepul tarif limiti \(kunlik\) tugadi — 8 daqiqadan so‘ng tiklanadi\. Ko‘proq kerak bo‘lsa/);
  });

  it('a long conversation on Groq’s free tier is still answered: the oldest turns are left out', async () => {
    const { client: admin } = await ownerClient(app);
    await admin.put('/api/platform/ai/settings', {
      providers: [
        { name: 'groq', enabled: true },
        { name: 'gemini', enabled: false },
        { name: 'anthropic', enabled: false },
        { name: 'openai', enabled: false },
      ],
    });
    fake.groqTpm = 8000;
    const long = Array(400).fill('Uzun javob').join(' ');
    fake.reply.groq = long;
    const { client } = await userClient(app, 'student', 'oquvchi');
    const first = sseEvents(await client.post('/api/ai/chat', { content: 'Birinchi savol' }));
    const conversationId = first.find((e) => e.event === 'start')!.data.conversation.id;
    for (let i = 2; i <= 6; i++) {
      const res = await client.post('/api/ai/chat', { conversationId, content: `${i}-savol` });
      expect(answerOf(res)).toBe(long);
    }
    // At least one request was too large for the free limit and was asked again with fewer old turns.
    expect(fake.requests.length).toBeGreaterThan(6);
    const last = fake.requests.at(-1)!.body.messages as { role: string; content: string }[];
    expect(last.at(-1)!.content).toBe('6-savol');
    expect(last[1]!.role).toBe('user');
  });
});

describe('«Ziyo» for the Telegram bot through the website server', () => {
  it('a queued question is answered with the same providers, stored in the user’s conversations and logged as "bot"', async () => {
    const { client, user } = await userClient(app, 'teacher', 'oqituvchi');
    const id = await queueAiQuestion(user.id, 'Dars rejasini qanday tuzaman?', null);
    expect(await processAiJobs()).toBe(1);
    const res = await waitForAiJob(id);
    expect(res).toMatchObject({ status: 'done', answer: 'Ishlayapman (Claude)' });
    // The same conversation is visible on the website and in the app.
    const list = json(await client.get('/api/ai/conversations')).items;
    expect(list.map((c: any) => c.id)).toEqual([res.conversationId]);
    const messages = await db.select().from(aiMessages).where(eq(aiMessages.conversationId, res.conversationId!));
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect((await db.select().from(aiRequests))[0]).toMatchObject({ channel: 'bot', provider: 'anthropic', ok: true, userId: user.id });
    // A follow-up continues the same conversation.
    const id2 = await queueAiQuestion(user.id, 'Misol keltiring', res.conversationId);
    await processAiJobs();
    expect((await waitForAiJob(id2)).conversationId).toBe(res.conversationId);
  });

  it('without any provider the user gets a clear message, not a fake answer', async () => {
    setAiProviderForTests(null);
    const { user } = await userClient(app, 'student', 'oquvchi');
    const id = await queueAiQuestion(user.id, 'Salom', null);
    await processAiJobs();
    expect(await waitForAiJob(id)).toMatchObject({ status: 'error', errorCode: 'ai_disabled', answer: null });
  });

  it('when the website server is not running, the question expires with an explanation', async () => {
    const { user } = await userClient(app, 'student', 'oquvchi');
    const id = await queueAiQuestion(user.id, 'Salom', null);
    const res = await waitForAiJob(id, { pickupMs: 600 });
    expect(res.status).toBe('expired');
    expect(res.errorMessage).toMatch(/sayt serveri hozir ishlamayapti/);
    const [row] = await db.select().from(aiJobs).where(eq(aiJobs.id, id));
    expect(row!.status).toBe('expired');
  });
});

describe('system status', () => {
  it('reports AI providers from real outcomes (never "connected" on its own)', async () => {
    const { client: admin } = await userClient(app, 'admin', 'direktor');
    const { client: owner } = await ownerClient(app);
    let sys = json(await admin.get('/api/admin/system'));
    expect(sys.ai.providers.map((p: any) => [p.name, p.configured, p.lastOkAt])).toEqual([
      ['anthropic', true, null],
      ['openai', true, null],
      ['gemini', true, null],
      ['groq', true, null],
    ]);
    await owner.post('/api/platform/ai/check', { provider: 'gemini' });
    sys = json(await admin.get('/api/admin/system'));
    expect(sys.ai.providers.find((p: any) => p.name === 'gemini').lastCheckOk).toBe(true);
    expect(sys.ai.providers.find((p: any) => p.name === 'openai').lastCheckOk).toBeNull();
  });
});
