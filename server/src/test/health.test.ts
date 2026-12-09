import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { auditLogs, users } from '@m28/core/db/schema.js';
import { AiProviderError } from '@m28/core/ai/errors.js';
import { clearAiSettingsCache, recordAiAttempt } from '@m28/core/services/ai-monitor.js';
import { saveBotStatus, telegramHealth } from '@m28/core/services/bots.js';
import { missingConfiguration } from '@m28/core/services/health.js';
import type { AiProviderName } from '@m28/core/lib/env-files.js';
import { Client, json, makeApp, PASSWORD, resetData, userClient } from './helpers.js';

/**
 * The public health check (/health, /api/health), robots.txt / sitemap.xml and the sign-in audit.
 * Health states come from real results only: a key or token being set never reads as "ok".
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
  clearAiSettingsCache();
});

/** Waits (up to 3 s) for something written in the background. */
async function until(check: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('timed out');
}

const health = async (url = '/health') => {
  const res = await app.inject({ method: 'GET', url });
  return { res, body: res.json() };
};
const attempt = (provider: AiProviderName, ok: boolean) =>
  recordAiAttempt({
    provider,
    model: 'test-model',
    meta: { channel: 'web' },
    ok,
    error: ok ? undefined : new AiProviderError('unavailable', 'test', 503, 'server', 'TEST-ONLY outage'),
    latencyMs: 5,
    fallback: false,
  });
const bot = (role: 'admin' | 'teacher' | 'student' | 'parent', configured: boolean, state: 'running' | 'error' | 'stopped') => ({
  role,
  configured,
  state,
  mode: configured ? 'polling' : 'off',
  username: configured ? `t_${role}_bot` : null,
  error: state === 'error' ? 'test failure' : null,
});

describe('security headers', () => {
  it('every answer: CSP (no framing, no inline scripts), nosniff, only the origin as referrer, powerful features only for the site', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    // Other sites get the site's origin only — never a path (OpenStreetMap refuses map tiles without a Referer).
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['permissions-policy']).toBe('camera=(self), microphone=(self), geolocation=(self), display-capture=(self), fullscreen=(self), payment=()');
  });
});

describe('health check', () => {
  it('answers on /health and /api/health with coarse states, no-store, and never a setting’s value', async () => {
    const a = await health('/health');
    const b = await health('/api/health');
    for (const { res, body } of [a, b]) {
      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(body).toMatchObject({
        ok: true,
        status: 'ok',
        db: 'up',
        // TEST-ONLY AI keys are set, but nothing was asked yet: "unknown", not "ok". No bot process has reported.
        checks: { backend: 'ok', database: 'ok', ai: 'unknown', telegram: 'unknown', config: 'ok' },
        missingConfig: [],
      });
      expect(typeof body.uptimeSec).toBe('number');
    }
    const text = a.res.body + b.res.body;
    for (const name of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'GROQ_API_KEY', 'DATABASE_URL', 'M28_SETUP_CODE']) {
      const value = process.env[name];
      expect(value, name).toBeTruthy();
      expect(text).not.toContain(value!);
    }
    expect(text).not.toMatch(/postgres:\/\//);
  });

  it('AI is "ok" only after a real answer, "degraded" when every provider’s latest result failed; the site stays up', async () => {
    for (const p of ['anthropic', 'openai', 'gemini', 'groq'] as const) await attempt(p, false);
    let { res, body } = await health();
    expect(res.statusCode).toBe(200);
    expect(body).toMatchObject({ ok: true, status: 'degraded', checks: { ai: 'degraded' } });
    expect(res.body).not.toContain('TEST-ONLY outage');
    // One provider of the chain answers again: answers work through the fallback.
    await attempt('groq', true);
    ({ body } = await health());
    expect(body).toMatchObject({ status: 'ok', checks: { ai: 'ok' } });
    // Only the newest result counts.
    await attempt('groq', false);
    ({ body } = await health());
    expect(body.checks.ai).toBe('degraded');
  });

  it('Telegram comes from the bot process heartbeat: ok, degraded, down (stopped reporting), not configured', async () => {
    await saveBotStatus([bot('student', true, 'running'), bot('parent', true, 'running'), bot('admin', false, 'stopped'), bot('teacher', false, 'stopped')]);
    expect((await health()).body.checks.telegram).toBe('ok');
    await saveBotStatus([bot('parent', true, 'error')]);
    const { body } = await health();
    expect(body).toMatchObject({ ok: true, status: 'degraded', checks: { telegram: 'degraded' } });
    // The bot process has not reported for a long time: every bot counts as stopped.
    expect(await telegramHealth(Date.now() + 60 * 60_000)).toBe('down');
    await saveBotStatus([bot('student', false, 'stopped'), bot('parent', false, 'stopped')]);
    expect((await health()).body.checks.telegram).toBe('not_configured');
  });

  it('names a missing website address in production — names only', () => {
    expect(missingConfiguration({}, true)).toEqual(['PUBLIC_ORIGIN']);
    expect(missingConfiguration({ PUBLIC_ORIGIN: 'https://maktab.example.test' }, true)).toEqual([]);
    // Development uses http://localhost:5173 by design.
    expect(missingConfiguration({}, false)).toEqual([]);
  });
});

describe('robots.txt and sitemap.xml', () => {
  it('list only public pages, with absolute addresses from PUBLIC_ORIGIN; signed-in areas are not indexed', async () => {
    const robots = await app.inject({ method: 'GET', url: '/robots.txt' });
    expect(robots.statusCode).toBe(200);
    expect(robots.headers['content-type']).toMatch(/^text\/plain/);
    for (const line of ['User-agent: *', 'Disallow: /app/', 'Disallow: /api/', 'Disallow: /setup', 'Sitemap: http://localhost:5173/sitemap.xml']) expect(robots.body).toContain(line);
    const map = await app.inject({ method: 'GET', url: '/sitemap.xml' });
    expect(map.statusCode).toBe(200);
    expect(map.headers['content-type']).toMatch(/^application\/xml/);
    expect(map.body).toContain('<loc>http://localhost:5173/</loc>');
    expect(map.body).toContain('<loc>http://localhost:5173/login</loc>');
    for (const page of ['/about', '/pricing', '/faq', '/apply', '/privacy', '/terms']) expect(map.body).toContain(`<loc>http://localhost:5173${page}</loc>`);
    // The signed-in area (/app and everything under it) is never listed; /apply is a public page.
    expect(map.body).not.toMatch(/\/app(\/|<)/);
    expect(map.body).not.toContain('/api/');
  });
});

describe('sign-in audit', () => {
  it('records sign-ins and failed attempts on real accounts — never unknown logins or what was typed', async () => {
    const { user, client } = await userClient(app, 'teacher', 'oqituvchi1');
    const signedIn = await db.select().from(auditLogs).where(eq(auditLogs.action, 'auth.login'));
    expect(signedIn).toHaveLength(1);
    expect(signedIn[0]).toMatchObject({ actorId: user.id, entity: 'user', entityId: user.id, meta: { client: 'web' } });

    const anon = new Client(app);
    const wrong = 'TEST-ONLY-wrong-password-1';
    expect((await anon.post('/api/auth/login', { login: 'oqituvchi1', password: wrong })).statusCode).toBe(401);
    // Someone typed a password into the login field: not stored anywhere.
    const typed = 'TEST-ONLY-Typed-As-Login-9';
    expect((await anon.post('/api/auth/login', { login: typed, password: wrong })).statusCode).toBe(401);
    // The failed attempt is written after the answer (so response times do not tell real accounts apart).
    const failedRows = () => db.select().from(auditLogs).where(eq(auditLogs.action, 'auth.login_failed'));
    await until(async () => (await failedRows()).length >= 1);
    const failed = await failedRows();
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ actorId: null, entityId: user.id, meta: { login: 'oqituvchi1', reason: 'password', ip: expect.any(String) } });

    // A switched-off account, even with the right password.
    await db.update(users).set({ isActive: false }).where(eq(users.id, user.id));
    expect((await anon.post('/api/auth/login', { login: 'oqituvchi1', password: PASSWORD })).statusCode).toBe(401);
    await until(async () => (await failedRows()).length >= 2);
    const [inactive] = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'auth.login_failed'), eq(auditLogs.entityId, user.id)))
      .orderBy(auditLogs.id)
      .offset(1);
    expect(inactive?.meta).toMatchObject({ reason: 'inactive' });

    const all = JSON.stringify(await db.select().from(auditLogs));
    for (const secret of [wrong, typed.toLowerCase(), typed, PASSWORD]) expect(all).not.toContain(secret);

    // The app's sign-in is marked as such; the user sees their own sign-ins; the director can filter them.
    const { user: student } = await userClient(app, 'student', 'oquvchi1');
    const mobile = await new Client(app).post('/api/auth/login', { login: 'oquvchi1', password: PASSWORD, client: 'mobile' });
    expect(mobile.statusCode).toBe(200);
    const [app1] = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'auth.login'), eq(auditLogs.actorId, student.id)))
      .orderBy(auditLogs.id)
      .offset(1);
    expect(app1?.meta).toMatchObject({ client: 'mobile' });
    await db.update(users).set({ isActive: true }).where(eq(users.id, user.id));
    const mine = json(await client.get('/api/me/activity')).items;
    expect(mine.some((i: { action: string; label: string }) => i.action === 'auth.login' && i.label === 'Tizimga kirildi')).toBe(true);
    const { client: admin } = await userClient(app, 'admin', 'direktor1');
    const list = json(await admin.get('/api/admin/audit?group=auth'));
    expect(list.items.length).toBeGreaterThanOrEqual(5);
    expect(list.items.every((i: { action: string }) => i.action.startsWith('auth.'))).toBe(true);
  });
});
