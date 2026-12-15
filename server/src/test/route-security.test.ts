import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '@m28/core/db/index.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { ROUTES } from '../app.js';
import { Client, json, makeApp, resetData, userClient } from './helpers.js';

/**
 * Every API route, walked automatically (app.ts records them as they are registered), so a route added later
 * without a permission check fails here:
 *  - without a session every route answers 401, except the public ones listed below;
 *  - a mutating request without the CSRF header is refused before anything else;
 *  - each role stays inside its own area (an admin route never answers a teacher, a pupil or a parent; the
 *    platform's routes answer only its owner; the owner never reaches a school's records) — and the refusal
 *    comes before the request is even validated (a 400 would mean the role check comes too late);
 *  - the security headers are on every answer, and API answers are never cached.
 * TEST-ONLY accounts.
 */
let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
  await resetData();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

/** Reachable without signing in — each on purpose (its own checks: codes, tickets, signatures, limits). */
const PUBLIC = new Set([
  // The second step of signing in (the password was checked; a one-time challenge token is the proof).
  'POST /api/auth/2fa',
  // The Android app's update check and download — before signing in; the same APK anyone may install.
  'GET /api/public/app/android',
  'GET /api/public/app/android.apk',
  // The iPhone home-screen profile: only the site's address, name and icon — the same for everyone.
  'GET /api/public/app/iphone.mobileconfig',
  'GET /api/health',
  'GET /api/auth/session',
  'POST /api/auth/login',
  'POST /api/auth/logout',
  'POST /api/client-errors',
  // Page load times from browsers (numbers only, capped paths: metrics.ts PageMetrics).
  'POST /api/client-metrics',
  // The applicant's tracking page and the director's invite: by an unguessable token only.
  'GET /api/public/applications/track/:token',
  'POST /api/public/applications/track/:token/reply',
  'GET /api/public/invites/:token',
  'POST /api/public/invites/:token/accept',
  'GET /api/i18n/catalog',
  'GET /api/i18n/messages/:tag',
  'POST /api/live/ticket/redeem',
  'POST /api/location/push',
  'POST /api/location/push/status',
  'GET /api/public/certificates/:code',
  'GET /api/public/certificates/:code/qr.svg',
  'GET /api/public/info',
  'GET /api/public/logo',
  // Logos are public pictures: the main site's (set by the platform owner) and each school's own.
  'GET /api/public/platform-logo',
  'GET /api/public/schools/:id/logo',
  'GET /api/public/news',
  // «Hozir onlayn» on the public pages: one number from the open live streams, nothing about anyone.
  'GET /api/public/online',
  'GET /api/public/plans',
  'POST /api/public/school-applications',
  'GET /api/setup',
  'POST /api/setup',
]);
const ID = '00000000-0000-4000-8000-000000000000';
const fill = (url: string) =>
  url.replace(/:(\w+)/g, (_m, name: string) => (name === 'tag' ? 'en' : name === 'key' ? 'abc' : name === 'seq' ? '0' : /token|ticket|code|slug/i.test(name) ? 'x'.repeat(40) : ID));
const apiRoutes = () => (ROUTES.get(app) ?? []).filter((r) => r.url.startsWith('/api/'));
const send = (c: Client, method: string, url: string, csrf = true) => c.req(method, fill(url), method === 'GET' || method === 'DELETE' ? undefined : {}, { csrf });
/** Granted (2xx) or validated (400/409/422): the request got past the permission check. */
const gotIn = (code: number) => (code >= 200 && code < 300) || code === 400 || code === 409 || code === 422;

describe('route permissions', () => {
  it('walks a full set of routes', () => {
    expect(apiRoutes().length).toBeGreaterThan(280);
  });

  it('without a session every route answers 401, except the listed public ones', async () => {
    const open: string[] = [];
    const anonymous = new Client(app);
    for (const r of apiRoutes()) {
      const name = `${r.method} ${r.url}`;
      const res = await send(anonymous, r.method, r.url);
      if (PUBLIC.has(name)) {
        expect(res.statusCode, name).toBeLessThan(500);
        continue;
      }
      if (res.statusCode !== 401) open.push(`${res.statusCode} ${name}`);
    }
    expect(open).toEqual([]);
  }, 120_000);

  it('a mutating request without the CSRF header is refused first', async () => {
    const { client: admin } = await userClient(app, 'admin', 'sec-csrf-admin');
    const passed: string[] = [];
    for (const r of apiRoutes()) {
      if (r.method === 'GET') continue;
      const res = await send(admin, r.method, r.url, false);
      if (res.statusCode !== 403 || json(res).error?.code !== 'csrf') passed.push(`${res.statusCode} ${r.method} ${r.url}`);
    }
    expect(passed).toEqual([]);
  }, 120_000);

  it('each role stays in its own area — refused before its request is even read', async () => {
    const clients: Record<string, Client> = {};
    for (const role of ['admin', 'teacher', 'student', 'parent'] as const) clients[role] = (await userClient(app, role, `sec-${role}`)).client;
    await applyPlatformOwner({ login: 'sec-owner', password: 'TestOnly-Owner-2026', fullName: 'Platforma egasi' });
    const owner = new Client(app);
    expect((await owner.post('/api/auth/login', { login: 'sec-owner', password: 'TestOnly-Owner-2026' })).statusCode).toBe(200);
    clients.owner = owner;
    // Who may get past the permission check of each area (anything else must be 401/403/404).
    const AREAS: [RegExp, string[]][] = [
      [/^\/api\/admin\/premium\//, ['admin', 'owner']],
      [/^\/api\/admin\//, ['admin']],
      [/^\/api\/platform\//, ['owner']],
      [/^\/api\/teacher\//, ['teacher', 'admin']],
      [/^\/api\/parent\//, ['parent']],
      // A school's records: never the platform owner.
      [
        /^\/api\/(students|lessons|meetings|recordings|chat|exams|exam-attempts|library|homework|submissions|topics|certificates|timetable|schedule|reports|export|announcements|materials|files|lesson-times|live)\//,
        ['admin', 'teacher', 'student', 'parent'],
      ],
    ];
    const leaks: string[] = [];
    for (const r of apiRoutes()) {
      const area = AREAS.find(([re]) => re.test(r.url));
      if (!area || PUBLIC.has(`${r.method} ${r.url}`)) continue;
      for (const [role, c] of Object.entries(clients)) {
        if (area[1].includes(role)) continue;
        const res = await send(c, r.method, r.url);
        if (gotIn(res.statusCode)) leaks.push(`${role}: ${res.statusCode} ${r.method} ${r.url}`);
      }
    }
    expect(leaks).toEqual([]);
  }, 300_000);
});

describe('security headers', () => {
  it('on API answers and on the web page; API answers are never cached unless public on purpose', async () => {
    const { client } = await userClient(app, 'student', 'sec-headers');
    const me = await client.get('/api/auth/me');
    for (const res of [me, await new Client(app).get('/api/public/info')]) {
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(String(res.headers['content-security-policy'])).toContain("frame-ancestors 'none'");
      expect(String(res.headers['content-security-policy'])).toContain("script-src 'self'");
      expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
      // Only the site's origin goes to other sites, never a path (OpenStreetMap refuses map tiles without a Referer).
      expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
      expect(String(res.headers['permissions-policy'])).toContain('payment=()');
      expect(res.headers['x-powered-by']).toBeUndefined();
    }
    expect(me.headers['cache-control']).toBe('no-store');
    // Public data may be cached (it says so itself).
    expect(String((await new Client(app).get('/api/public/info')).headers['cache-control'])).toContain('public');
  });
});
