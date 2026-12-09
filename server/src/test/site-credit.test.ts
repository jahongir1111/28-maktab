import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '@m28/core/db/index.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { Client, json, makeApp, resetData, userClient } from './helpers.js';

/** «Sayt yaratuvchisi»: only the platform owner sets it; the public pages show only what was filled in. TEST-ONLY data. */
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

async function owner() {
  await applyPlatformOwner({ login: 'platforma', password: 'TestOnly-Owner-2026', fullName: 'Platforma egasi' });
  const c = new Client(app);
  expect((await c.post('/api/auth/login', { login: 'platforma', password: 'TestOnly-Owner-2026' })).statusCode).toBe(200);
  return c;
}

describe('«Sayt yaratuvchisi»', () => {
  it('set by the platform owner, normalised, shown on the public pages; a school administration cannot change it', async () => {
    const anon = new Client(app);
    // Before the owner saves anything: the platform maker's own contacts.
    expect(json(await anon.get('/api/public/info')).credit).toEqual({ name: 'Jahongir Rustamov', telegram: 'Jahongir_master_developer', instagram: null, phone: '+998334508681', website: null });
    const o = await owner();
    expect(json(await o.get('/api/platform/credit'))).toMatchObject({ enabled: true, telegram: 'Jahongir_master_developer', phone: '+998334508681' });
    const { client: admin } = await userClient(app, 'admin', 'direktor');
    const body = {
      enabled: true,
      name: '  Test   Yaratuvchi ',
      telegram: 'https://t.me/Test_Yaratuvchi',
      instagram: 'https://www.instagram.com/test.yaratuvchi/',
      phone: '+998 90 000-00-00',
      website: '',
    };
    expect((await admin.put('/api/platform/credit', body)).statusCode).toBe(403);
    const saved = json(await o.put('/api/platform/credit', body));
    expect(saved).toEqual({ enabled: true, name: 'Test Yaratuvchi', telegram: 'Test_Yaratuvchi', instagram: 'test.yaratuvchi', phone: '+998900000000', website: null });
    expect(json(await anon.get('/api/public/info')).credit).toEqual({ name: 'Test Yaratuvchi', telegram: 'Test_Yaratuvchi', instagram: 'test.yaratuvchi', phone: '+998900000000', website: null });
    // Only what is filled in is shown; contacts are optional.
    await o.put('/api/platform/credit', { enabled: true, name: 'Test Yaratuvchi', telegram: '@Test_Yaratuvchi', instagram: null, phone: null, website: null });
    expect(json(await anon.get('/api/public/info')).credit).toEqual({ name: 'Test Yaratuvchi', telegram: 'Test_Yaratuvchi', instagram: null, phone: null, website: null });
    expect(json(await o.put('/api/platform/credit', { ...body, telegram: 'a b' })).error.code).toBe('bad_telegram');
    expect(json(await o.put('/api/platform/credit', { ...body, phone: '12' })).error.code).toBe('bad_phone');
    expect(json(await o.put('/api/platform/credit', { ...body, name: ' ' })).error.code).toBe('bad_name');
    // Switched off — nothing on the public pages.
    await o.put('/api/platform/credit', { ...body, enabled: false });
    expect(json(await anon.get('/api/public/info')).credit).toBeNull();
  });
});
