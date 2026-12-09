import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { aiMessages, aiUsage, auditLogs } from '@m28/core/db/schema.js';
import { setAiProviderForTests, type AiProvider, type AiStreamRequest } from '@m28/core/ai/provider.js';
import { reserveReply } from '@m28/core/services/ai.js';
import { createUser } from '@m28/core/services/users.js';
import { Client, json, makeApp, resetData, userClient } from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(resetData);
afterEach(() => setAiProviderForTests(undefined));

/** Parses a Server-Sent Events body into [event, data] pairs. */
function sseEvents(res: LightMyRequestResponse): { event: string; data: any }[] {
  return res.body
    .split('\n\n')
    .map((block) => block.trim())
    .filter((b) => b && !b.startsWith(':'))
    .map((block) => {
      const event = /^event: (.+)$/m.exec(block)?.[1] ?? 'message';
      const data = /^data: (.+)$/m.exec(block)?.[1];
      return { event, data: data ? JSON.parse(data) : null };
    });
}

/**
 * TEST-ONLY AI provider. It never pretends to be the real assistant in the product:
 * it is installed only inside these tests to verify streaming, persistence and privacy.
 */
class RecordingProvider implements AiProvider {
  readonly name = 'test-recording';
  requests: AiStreamRequest[] = [];
  constructor(
    private readonly chunks: string[] = ['Salom', ', bu test javobi.'],
    private readonly failWith?: Error,
  ) {}
  async *stream(request: AiStreamRequest) {
    this.requests.push(request);
    if (this.failWith) throw this.failWith;
    for (const c of this.chunks) yield { type: 'text' as const, text: c };
    yield { type: 'done' as const, inputTokens: 12, outputTokens: 7, stopReason: 'end_turn' };
  }
}

describe('public website API', () => {
  it('serves the school profile without inventing data and lets only admins edit it', async () => {
    const anon = new Client(app);
    // The AI feature flag follows whether an AI provider is really available (no keys → off).
    setAiProviderForTests(null);
    const info = json(await anon.get('/api/public/info'));
    expect(info.school.name).toBe('28-Global Maktab');
    expect(info.platform).toEqual({ name: '28-Global Maktab', logoUrl: null });
    expect(info.school.phone).toBeNull();
    expect(info.school.address).toBeNull();
    expect(info.features).toEqual({ ai: false });
    setAiProviderForTests(undefined);
    expect(json(await anon.get('/api/public/info')).features).toEqual({ ai: true });
    expect(Object.keys(info.bots)).toEqual(['student', 'parent', 'teacher']);

    const { client: teacher } = await userClient(app, 'teacher', 'teach1');
    expect((await teacher.put('/api/admin/school', { phone: '+998 71 000 00 00' })).statusCode).toBe(403);

    const { client: admin } = await userClient(app, 'admin', 'admin1');
    expect((await admin.put('/api/admin/school', { email: 'not-an-email' })).statusCode).toBe(400);
    expect((await admin.put('/api/admin/school', { website: 'javascript:alert(1)' })).statusCode).toBe(400);
    const ok = await admin.put('/api/admin/school', { address: 'Toshkent sh.', phone: '+998 71 000 00 00', telegramChannel: '@maktab28_kanal', email: '' });
    expect(ok.statusCode).toBe(200);
    expect(json(ok).school.telegramChannel).toBe('https://t.me/maktab28_kanal');
    expect(json(ok).school.email).toBeNull();

    const after = json(await anon.get('/api/public/info'));
    expect(after.school.address).toBe('Toshkent sh.');
    const logged = await db.select().from(auditLogs).where(eq(auditLogs.action, 'school.update'));
    expect(logged).toHaveLength(1);
  });

  it('publishes only announcements marked public, without author names', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const { client: teacher } = await userClient(app, 'teacher', 'teach1');
    const { client: student } = await userClient(app, 'student', 'stud1');

    expect((await admin.post('/api/announcements', { title: 'Ichki xabar', body: 'Faqat o‘qituvchilar uchun', audience: 'teachers' })).statusCode).toBe(201);
    expect((await admin.post('/api/announcements', { title: 'Ochiq yangilik', body: 'Saytda ko‘rinadi', audience: 'teachers', isPublic: true })).statusCode).toBe(201);
    expect((await teacher.post('/api/announcements', { title: 'Sinov', body: 'Saytga chiqmasin', audience: 'all', isPublic: true })).statusCode).toBe(403);

    const news = json(await new Client(app).get('/api/public/news'));
    expect(news.items.map((n: any) => n.title)).toEqual(['Ochiq yangilik']);
    expect(news.items[0]).not.toHaveProperty('authorName');

    // Public news is visible to every signed-in role, even outside the original audience.
    const seen = json(await student.get('/api/announcements')).items.map((a: any) => a.title);
    expect(seen).toContain('Ochiq yangilik');
    expect(seen).not.toContain('Ichki xabar');
  });
});

describe('mobile app (bearer token) authentication', () => {
  it('issues a token instead of a cookie and honours it on every endpoint', async () => {
    await createUser(null, { role: 'student', login: 'mobi', fullName: 'Mobil Sinov', password: 'Sinov1234' });
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-m28-csrf': '1' }, payload: { login: 'mobi', password: 'Sinov1234', client: 'mobile' } });
    expect(login.statusCode).toBe(200);
    expect(login.headers['set-cookie']).toBeUndefined();
    const token = json(login).token as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{30,}$/);

    const auth = { authorization: `Bearer ${token}` };
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth });
    expect(me.statusCode).toBe(200);
    expect(json(me).user.login).toBe('mobi');
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: 'Bearer not-a-real-token' } })).statusCode).toBe(401);

    // Password change over bearer rotates the token: the old one stops working.
    const changed = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: { ...auth, 'x-m28-csrf': '1' },
      payload: { currentPassword: 'Sinov1234', newPassword: 'Yangi12345' },
    });
    expect(changed.statusCode).toBe(200);
    const fresh = json(changed).token as string;
    expect(fresh).toBeTruthy();
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: auth })).statusCode).toBe(401);

    const logout = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { authorization: `Bearer ${fresh}`, 'x-m28-csrf': '1' }, payload: {} });
    expect(logout.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${fresh}` } })).statusCode).toBe(401);
  });
});

describe('AI assistant', () => {
  it('reports "not configured" honestly and refuses to answer without a provider', async () => {
    setAiProviderForTests(null);
    const { client } = await userClient(app, 'student', 'stud1');
    expect(json(await client.get('/api/ai/status')).enabled).toBe(false);
    const res = await client.post('/api/ai/chat', { content: 'Salom' });
    expect(res.statusCode).toBe(503);
    expect(json(res).error.code).toBe('ai_disabled');
  });

  it('streams a reply, stores the conversation privately and supports retry and deletion', async () => {
    const provider = new RecordingProvider();
    setAiProviderForTests(provider);
    const { client, user } = await userClient(app, 'student', 'stud1');
    const { client: other } = await userClient(app, 'student', 'stud2');

    const res = await client.post('/api/ai/chat', { content: 'Kasrlarni qanday qo‘shaman?' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/event-stream/);
    const events = sseEvents(res);
    expect(events.map((e) => e.event)).toEqual(['start', 'delta', 'delta', 'done']);
    const convId = events[0]!.data.conversation.id as string;
    expect(events.at(-1)!.data.message.content).toBe('Salom, bu test javobi.');

    // Role-aware system prompt; personal data NOT included without consent.
    expect(provider.requests[0]!.system).toContain('o‘quvchi');
    expect(provider.requests[0]!.system).not.toContain('kabinet_malumotlari');
    expect(provider.requests[0]!.messages).toEqual([{ role: 'user', content: 'Kasrlarni qanday qo‘shaman?' }]);

    const list = json(await client.get('/api/ai/conversations')).items;
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe('Kasrlarni qanday qo‘shaman?');
    expect((await other.get(`/api/ai/conversations/${convId}`)).statusCode).toBe(404);
    expect((await other.req('DELETE', `/api/ai/conversations/${convId}`)).statusCode).toBe(404);

    // Follow-up keeps the history in alternating order.
    await client.post('/api/ai/chat', { conversationId: convId, content: 'Misol keltir' });
    expect(provider.requests[1]!.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);

    // Retry replaces the last answer instead of adding a second one.
    const retry = await client.post(`/api/ai/conversations/${convId}/retry`, {});
    expect(sseEvents(retry).map((e) => e.event)).toContain('done');
    const full = json(await client.get(`/api/ai/conversations/${convId}`));
    expect(full.messages.map((m: any) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);

    const usage = await db.select().from(aiUsage).where(eq(aiUsage.userId, user.id));
    expect(usage[0]!.replies).toBe(3);
    expect(usage[0]!.outputTokens).toBe(21);

    expect((await client.req('DELETE', `/api/ai/conversations/${convId}`)).statusCode).toBe(200);
    expect(json(await client.get('/api/ai/conversations')).items).toHaveLength(0);
  });

  it('shares the user’s own records only on opt-in, without names or logins', async () => {
    const provider = new RecordingProvider(['OK']);
    setAiProviderForTests(provider);
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const cls = json(await admin.post('/api/admin/classes', { name: '9-v', gradeLevel: 9 })).item;
    const { client } = await userClient(app, 'student', 'maxfiy.login', { classId: cls.id });

    const res = await client.post('/api/ai/chat', { content: 'Bugun qaysi darslarim bor?', useMyData: true });
    expect(sseEvents(res).at(-1)!.event).toBe('done');
    const system = provider.requests[0]!.system;
    expect(system).toContain('<kabinet_malumotlari>');
    expect(system).toContain('9-V'); // class names are stored upper-cased
    expect(system).not.toContain('maxfiy.login');
    expect(system).not.toContain('Test student');

    const stored = await db
      .select()
      .from(aiMessages)
      .where(and(eq(aiMessages.role, 'user')));
    expect(stored[0]!.usedContext).toBe(true);
  });

  it('turns provider failures into a safe error event and refunds the quota', async () => {
    const provider = new RecordingProvider([], new Error('upstream exploded with secret details'));
    setAiProviderForTests(provider);
    const { client, user } = await userClient(app, 'teacher', 'teach1');
    const res = await client.post('/api/ai/chat', { content: 'Dars rejasi tuz' });
    const events = sseEvents(res);
    const err = events.find((e) => e.event === 'error');
    expect(err?.data.code).toBe('failed');
    expect(JSON.stringify(err)).not.toContain('secret');
    const usage = await db.select().from(aiUsage).where(eq(aiUsage.userId, user.id));
    expect(usage[0]?.replies ?? 0).toBe(0);
  });

  it('enforces the daily quota atomically', async () => {
    const { user } = await userClient(app, 'student', 'stud1');
    const results = await Promise.all(Array.from({ length: 6 }, () => reserveReply(user.id, 3)));
    expect(results.filter(Boolean)).toHaveLength(3);
    expect(await reserveReply(user.id, 3)).toBe(false);
  });

  it('requires a signed-in user who has changed the temporary password', async () => {
    setAiProviderForTests(new RecordingProvider());
    expect((await new Client(app).post('/api/ai/chat', { content: 'Salom' })).statusCode).toBe(401);
  });
});
