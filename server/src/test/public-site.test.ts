import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { pool } from '@m28/core/db/index.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { Client, json, makeApp, resetData, userClient } from './helpers.js';

/**
 * The public site's data (/api/public/news, /api/public/plans) belongs to the platform's own school: visitors
 * and the signed-in platform owner — whose requests run in platform mode, without a school — get that school's;
 * a school's signed-in user gets their own school's. Before, the owner's request answered 500 (school settings
 * read without a school) and would have listed every school's public news.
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
const CHIEF_PASSWORD = 'TestOnly-NewChief-2026';

async function ownerClient() {
  const applied = await applyPlatformOwner({ login: 'platforma', password: OWNER_PASSWORD, fullName: 'Platforma egasi' });
  if (applied.status !== 'created') throw new Error(applied.status);
  const c = new Client(app);
  const res = await c.post('/api/auth/login', { login: 'platforma', password: OWNER_PASSWORD });
  if (res.statusCode !== 200) throw new Error(res.body);
  return c;
}

/** A second, active school (application → approval → activation) and its administrator, signed in. */
async function secondSchoolAdmin(owner: Client) {
  const applied = await new Client(app).post('/api/public/school-applications', { schoolName: '12-maktab', region: 'Toshkent', contactName: 'Ali Valiyev', contactPhone: '+998 90 123 45 67' });
  expect(applied.statusCode, applied.body).toBe(201);
  const { schoolId } = json(await owner.post(`/api/platform/applications/${json(applied).id}/review`, { status: 'approved' })).item;
  const act = await owner.post(`/api/platform/schools/${schoolId}/activate`, { adminFullName: 'Karimov Bek', adminLogin: 'bek.admin' });
  expect(act.statusCode, act.body).toBe(200);
  const c = new Client(app);
  const temporaryPassword = json(act).admin.temporaryPassword;
  expect((await c.post('/api/auth/login', { login: 'bek.admin', password: temporaryPassword })).statusCode).toBe(200);
  expect((await c.post('/api/auth/change-password', { currentPassword: temporaryPassword, newPassword: CHIEF_PASSWORD })).statusCode).toBe(200);
  return c;
}

const titles = (res: LightMyRequestResponse) => json<{ items: { title: string }[] }>(res).items.map((x) => x.title);

describe('the public site', () => {
  it('shows the platform’s own school to visitors and to the signed-in owner; a school’s user sees theirs', async () => {
    const owner = await ownerClient();
    const own = await userClient(app, 'admin', 'admin1');
    const other = await secondSchoolAdmin(owner);
    expect((await own.client.post('/api/announcements', { title: 'Asosiy maktab yangiligi', body: 'Saytda ko‘rinadi', audience: 'all', isPublic: true })).statusCode).toBe(201);
    expect((await other.post('/api/announcements', { title: '12-maktab yangiligi', body: 'Faqat o‘z saytida', audience: 'all', isPublic: true })).statusCode).toBe(201);

    // Visitors: the platform's own school; a shared cache may keep this answer.
    const anon = new Client(app);
    const anonNews = await anon.get('/api/public/news');
    expect(titles(anonNews)).toEqual(['Asosiy maktab yangiligi']);
    expect(anonNews.headers['cache-control']).toBe('public, max-age=60');
    const anonPlans = await anon.get('/api/public/plans');
    expect(anonPlans.statusCode, anonPlans.body).toBe(200);
    expect(json(anonPlans).items.map((p: { id: string }) => p.id)).toEqual(['1m', '2m', '1y', '3y']);
    expect(anonPlans.headers['cache-control']).toBe('public, max-age=60');

    // The platform owner reading the public site: the same school — not a 500, and not every school's rows.
    const ownerPlans = await owner.get('/api/public/plans');
    expect(ownerPlans.statusCode, ownerPlans.body).toBe(200);
    expect(json(ownerPlans)).toEqual(json(anonPlans));
    expect(ownerPlans.headers['cache-control']).toBe('private, no-store');
    expect(ownerPlans.headers.vary).toMatch(/Cookie/);
    const ownerNews = await owner.get('/api/public/news');
    expect(ownerNews.statusCode, ownerNews.body).toBe(200);
    expect(titles(ownerNews)).toEqual(['Asosiy maktab yangiligi']);
    expect(ownerNews.headers['cache-control']).toBe('private, no-store');

    // A signed-in user of another school: their school's public news.
    expect(titles(await other.get('/api/public/news'))).toEqual(['12-maktab yangiligi']);
    expect((await other.get('/api/public/plans')).statusCode).toBe(200);
  });
});
