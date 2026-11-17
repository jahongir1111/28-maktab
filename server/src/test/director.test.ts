import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { auditLogs, directorSettings, users } from '@m28/core/db/schema.js';
import { applyDirector, describeDirector } from '@m28/core/services/director.js';
import { createUser } from '@m28/core/services/users.js';
import { Client, json, makeApp, resetData } from './helpers.js';

/**
 * The director (chief administrator) from the server's settings: DIRECTOR_LOGIN / DIRECTOR_PASSWORD /
 * DIRECTOR_NAME, applied when the website starts. TEST-ONLY passwords below.
 */
const FIRST = 'TestDirektor2026a';
const SECOND = 'TestDirektor2026b';
const CHOSEN_ON_SITE = 'OzimTanladim2026';

let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(() => resetData());

async function signIn(login: string, password: string) {
  const c = new Client(app);
  const res = await c.post('/api/auth/login', { login, password });
  return { c, status: res.statusCode };
}

describe('director from the server settings', () => {
  it('nothing happens without DIRECTOR_PASSWORD: the first administrator is still created on /setup', async () => {
    expect(await applyDirector({ login: 'direktor', password: undefined })).toEqual({ status: 'off' });
    expect(await db.select().from(users)).toHaveLength(0);
    expect(json(await new Client(app).get('/api/setup'))).toEqual({ needed: true });
  });

  it('creates the director on a fresh installation; /setup is closed; the password works and is never stored or printed', async () => {
    const res = await applyDirector({ login: null, password: FIRST, fullName: 'Rahimova Dilnoza' });
    expect(res).toMatchObject({ status: 'created', login: 'direktor' });
    const [u] = await db.select().from(users);
    expect(u).toMatchObject({ role: 'admin', login: 'direktor', fullName: 'Rahimova Dilnoza', isActive: true, mustChangePassword: false });
    expect(u!.passwordHash).not.toContain(FIRST);
    expect(json(await new Client(app).get('/api/setup'))).toEqual({ needed: false });
    expect((await signIn('direktor', FIRST)).status).toBe(200);
    const line = describeDirector(res)!;
    expect(line).toContain('«direktor» hisobi yaratildi');
    expect(line).not.toContain(FIRST);
    const [stored] = await db.select().from(directorSettings);
    expect(stored!.appliedPasswordHash).not.toContain(FIRST);
    const audit = await db.select().from(auditLogs).where(eq(auditLogs.action, 'director.created'));
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain(FIRST);
  });

  it('a password the director later changes on the website is kept until DIRECTOR_PASSWORD itself changes', async () => {
    await applyDirector({ login: 'direktor', password: FIRST });
    const { c } = await signIn('direktor', FIRST);
    const changed = await c.post('/api/auth/change-password', { currentPassword: FIRST, newPassword: CHOSEN_ON_SITE });
    expect(changed.statusCode).toBe(200);

    // The website restarts with the same settings: the director's own password stays.
    expect(await applyDirector({ login: 'direktor', password: FIRST })).toMatchObject({ status: 'unchanged' });
    expect((await signIn('direktor', CHOSEN_ON_SITE)).status).toBe(200);
    expect((await signIn('direktor', FIRST)).status).toBe(401);

    // A new value in the settings (e.g. the password was forgotten) wins and closes other sign-ins.
    const before = await signIn('direktor', CHOSEN_ON_SITE);
    expect((await before.c.get('/api/auth/me')).statusCode).toBe(200);
    expect(await applyDirector({ login: 'direktor', password: SECOND })).toMatchObject({ status: 'updated' });
    expect((await signIn('direktor', SECOND)).status).toBe(200);
    expect((await signIn('direktor', CHOSEN_ON_SITE)).status).toBe(401);
    expect((await before.c.get('/api/auth/me')).statusCode).toBe(401);
    expect(await db.select().from(auditLogs).where(eq(auditLogs.action, 'director.password_set'))).toHaveLength(1);
  });

  it('sets the password of an administrator created earlier on /setup, and makes a deactivated one usable again', async () => {
    const { user } = await createUser(null, { role: 'admin', login: 'direktor', fullName: 'Avval yaratilgan', password: CHOSEN_ON_SITE });
    await db.update(users).set({ isActive: false }).where(eq(users.id, user.id));
    expect(await applyDirector({ login: 'direktor', password: FIRST })).toMatchObject({ status: 'updated', userId: user.id });
    expect((await signIn('direktor', FIRST)).status).toBe(200);
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it('a login written with capital letters is used in lowercase, as everywhere in the system', async () => {
    expect(await applyDirector({ login: 'Bosh_Direktor', password: FIRST })).toMatchObject({ status: 'created', login: 'bosh_direktor' });
    expect((await signIn('bosh_direktor', FIRST)).status).toBe(200);
  });

  it('refuses a weak password, a bad login and a login that belongs to someone else — with the reason', async () => {
    const weak = await applyDirector({ login: 'direktor', password: 'qisqa' });
    expect(weak).toMatchObject({ status: 'invalid' });
    expect(describeDirector(weak)).toMatch(/DIRECTOR_PASSWORD: Parol kamida 8 belgidan/);
    expect(await applyDirector({ login: 'bad login!', password: FIRST })).toMatchObject({ status: 'invalid' });
    await createUser(null, { role: 'teacher', login: 'direktor', fullName: 'Test O‘qituvchi', password: CHOSEN_ON_SITE });
    const taken = await applyDirector({ login: 'direktor', password: FIRST });
    expect(taken).toMatchObject({ status: 'invalid' });
    expect(describeDirector(taken)).toContain('boshqa foydalanuvchida band (o‘qituvchi)');
    // The teacher's account is untouched.
    expect((await signIn('direktor', CHOSEN_ON_SITE)).status).toBe(200);
    expect(await db.select().from(users).where(eq(users.role, 'admin'))).toHaveLength(0);
  });
});
