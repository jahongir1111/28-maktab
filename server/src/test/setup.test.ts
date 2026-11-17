import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '@m28/core/db/index.js';
import { auditLogs, users } from '@m28/core/db/schema.js';
import { Client, json, makeApp, resetData, userClient } from './helpers.js';

const CODE = process.env.M28_SETUP_CODE ?? '';
const ADMIN = { login: 'direktor', fullName: 'Rahimova Dilnoza', password: 'Yangi2026parol' };

describe('first administrator in the browser (/api/setup)', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await makeApp();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetData();
  });

  it('is needed only while there is no active administrator', async () => {
    const c = new Client(app);
    expect(json(await c.get('/api/setup'))).toEqual({ needed: true });
    const { user } = await userClient(app, 'admin', 'mavjud');
    expect(json(await c.get('/api/setup'))).toEqual({ needed: false });
    // A deactivated administrator does not count: the school could not get in otherwise.
    await db.update(users).set({ isActive: false }).where(eq(users.id, user.id));
    expect(json(await c.get('/api/setup'))).toEqual({ needed: true });
  });

  it('refuses a wrong code and a request without the CSRF header', async () => {
    const c = new Client(app);
    const wrong = await c.post('/api/setup', { ...ADMIN, code: '0000-0001' });
    expect(wrong.statusCode).toBe(403);
    expect(json(wrong).error.code).toBe('invalid_setup_code');
    const noCsrf = await c.req('POST', '/api/setup', { ...ADMIN, code: CODE }, { csrf: false });
    expect(noCsrf.statusCode).toBe(403);
    expect(json(await c.get('/api/setup')).needed).toBe(true);
  });

  it('creates the administrator with the console code, signs them in and closes for good', async () => {
    const c = new Client(app);
    const weak = await c.post('/api/setup', { ...ADMIN, password: 'qisqa', code: CODE });
    expect(weak.statusCode).toBe(400);
    // Spaces instead of the dash and an upper-case login are accepted as typed.
    const res = await c.post('/api/setup', { ...ADMIN, login: 'Direktor', code: CODE.replace('-', ' ') });
    expect(res.statusCode).toBe(200);
    expect(json(res).user).toMatchObject({ role: 'admin', login: 'direktor', fullName: 'Rahimova Dilnoza', mustChangePassword: false });
    expect(json(await c.get('/api/auth/me')).user.login).toBe('direktor');

    const again = await new Client(app).post('/api/setup', { login: 'boshqa', fullName: 'Boshqa Odam', password: 'Yangi2026parol', code: CODE });
    expect(again.statusCode).toBe(409);
    expect(json(await c.get('/api/setup')).needed).toBe(false);

    const login = await new Client(app).post('/api/auth/login', { login: 'direktor', password: ADMIN.password });
    expect(login.statusCode).toBe(200);
    expect(json(login).user.mustChangePassword).toBe(false);
    const logged = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'setup.first_admin'), eq(auditLogs.entityId, json(res).user.id)));
    expect(logged).toHaveLength(1);
  });

  it('two setups at the same moment create exactly one administrator', async () => {
    const [a, b] = await Promise.all([
      new Client(app).post('/api/setup', { ...ADMIN, login: 'birinchi', code: CODE }),
      new Client(app).post('/api/setup', { ...ADMIN, login: 'ikkinchi', code: CODE }),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    const admins = await db.select({ id: users.id }).from(users).where(eq(users.role, 'admin'));
    expect(admins).toHaveLength(1);
  });

  it('locks an address out after 10 wrong codes, even before the right one', async () => {
    const c = new Client(app);
    // One wrong attempt was made by an earlier test from the same address.
    for (let i = 0; i < 9; i++) expect((await c.post('/api/setup', { ...ADMIN, code: `1111-000${i}` })).statusCode).toBe(403);
    const locked = await c.post('/api/setup', { ...ADMIN, code: CODE });
    expect(locked.statusCode).toBe(429);
    expect(json(await c.get('/api/setup')).needed).toBe(true);
  });
});
