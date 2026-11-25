import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { auditLogs, notifications, users } from '@m28/core/db/schema.js';
import { base32Encode, totpCode, totpStep, verifyTotp } from '@m28/core/lib/totp.js';
import { Client, json, makeApp, PASSWORD, resetData, userClient } from './helpers.js';

/**
 * Two-step sign-in (TOTP): RFC 6238 codes, turning it on with the first code, sign-in that makes the session only
 * after the code, a code working once, recovery codes working once, the tries limit, turning it off with the
 * password, and the administrator switching it off for someone of their school. TEST-ONLY accounts.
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

/** A teacher with their own password (the helper's TEST-ONLY one; no temporary-password step). */
const teacher = (login: string) => userClient(app, 'teacher', login);

async function turnOn(c: Client) {
  const setup = json(await c.post('/api/me/2fa/setup', {}));
  expect(setup.uri).toMatch(/^otpauth:\/\/totp\/28-Global%20maktab%3A/);
  const step = totpStep();
  const enabled = await c.post('/api/me/2fa/enable', { code: totpCode(setup.secret, step) });
  expect(enabled.statusCode).toBe(200);
  return { secret: setup.secret as string, step, recovery: json(enabled).recoveryCodes as string[] };
}

describe('TOTP codes', () => {
  it('match RFC 6238 (SHA-1) and refuse replays and wrong formats', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    expect(totpCode(secret, Math.floor(59 / 30))).toBe('287082');
    expect(totpCode(secret, Math.floor(1111111109 / 30))).toBe('081804');
    expect(totpCode(secret, Math.floor(1234567890 / 30))).toBe('005924');
    const now = 1_234_567_890_000;
    const step = Math.floor(now / 30_000);
    expect(verifyTotp(secret, '005924', null, now)).toBe(step);
    expect(verifyTotp(secret, '005924', step, now)).toBeNull(); // used once
    expect(verifyTotp(secret, totpCode(secret, step - 1), null, now)).toBe(step - 1); // the phone is 30 s behind
    expect(verifyTotp(secret, totpCode(secret, step - 2), null, now)).toBeNull();
    expect(verifyTotp(secret, '12345', null, now)).toBeNull();
  });
});

describe('two-step sign-in', () => {
  it('turns on with the first code; the key is stored encrypted; sign-in waits for the code', async () => {
    const t = await teacher('tf-teacher');
    expect(json(await t.client.get('/api/me/2fa'))).toMatchObject({ enabled: false });
    const setup = json(await t.client.post('/api/me/2fa/setup', {}));
    expect((await t.client.post('/api/me/2fa/enable', { code: '000000' })).statusCode).toBe(400);
    const step = totpStep();
    const on = json(await t.client.post('/api/me/2fa/enable', { code: totpCode(setup.secret, step) }));
    expect(on.recoveryCodes).toHaveLength(10);
    expect(new Set(on.recoveryCodes).size).toBe(10);
    expect(json(await t.client.get('/api/me/2fa'))).toMatchObject({ enabled: true, recoveryLeft: 10 });
    const [row] = await asPlatform(() => db.select({ secret: users.totpSecret, codes: users.recoveryCodes }).from(users).where(eq(users.id, t.user.id)));
    expect(row?.secret?.startsWith('sb1:')).toBe(true);
    expect(row?.secret).not.toContain(setup.secret);
    expect(row?.codes?.some((c) => on.recoveryCodes.includes(c))).toBe(false); // only hashes

    // Sign-in: the password alone gives no session.
    const c = new Client(app);
    const first = await c.post('/api/auth/login', { login: 'tf-teacher', password: PASSWORD });
    expect(first.statusCode).toBe(200);
    const body = json(first);
    expect(body).toMatchObject({ twoFactor: true });
    expect(body.user).toBeUndefined();
    expect(c.cookie).toBe('');
    expect((await c.get('/api/auth/me')).statusCode).toBe(401);
    // The code that turned it on is spent; a wrong one is refused; the next one opens.
    expect((await c.post('/api/auth/2fa', { challenge: body.challenge, code: totpCode(setup.secret, step) })).statusCode).toBe(401);
    expect(json(await c.post('/api/auth/2fa', { challenge: body.challenge, code: '123456' })).error.code).toBe('bad_code');
    const ok = await c.post('/api/auth/2fa', { challenge: body.challenge, code: totpCode(setup.secret, step + 1) });
    expect(ok.statusCode).toBe(200);
    expect(json(ok).user.login).toBe('tf-teacher');
    expect((await c.get('/api/auth/me')).statusCode).toBe(200);
    // The challenge is single use.
    expect((await new Client(app).post('/api/auth/2fa', { challenge: body.challenge, code: totpCode(setup.secret, step + 1) })).statusCode).toBe(401);
    // The app (bearer token) gets its token only after the code too.
    const m = json(await new Client(app).post('/api/auth/login', { login: 'tf-teacher', password: PASSWORD, client: 'mobile' }));
    expect(m.token).toBeUndefined();
    expect(m.twoFactor).toBe(true);
  });

  it('a recovery code opens once; five wrong codes end the challenge; the administrator can switch it off', async () => {
    const t = await teacher('tf-teacher2');
    const { recovery } = await turnOn(t.client);
    const c = new Client(app);
    const ch = json(await c.post('/api/auth/login', { login: 'tf-teacher2', password: PASSWORD })).challenge;
    expect((await c.post('/api/auth/2fa', { challenge: ch, code: recovery[0]?.toUpperCase() })).statusCode).toBe(200);
    expect(json(await t.client.get('/api/me/2fa')).recoveryLeft).toBe(9);
    const c2 = new Client(app);
    const ch2 = json(await c2.post('/api/auth/login', { login: 'tf-teacher2', password: PASSWORD })).challenge;
    expect((await c2.post('/api/auth/2fa', { challenge: ch2, code: recovery[0] })).statusCode).toBe(401);
    for (let i = 0; i < 4; i++) await c2.post('/api/auth/2fa', { challenge: ch2, code: '111111' });
    expect(json(await c2.post('/api/auth/2fa', { challenge: ch2, code: recovery[1] })).error.code).toBe('challenge_expired');

    // Someone else cannot switch it off; the school's administrator can (audited, the person is told).
    const other = await userClient(app, 'teacher', 'tf-other');
    expect((await other.client.post(`/api/admin/users/${t.user.id}/2fa/reset`, {})).statusCode).toBe(403);
    const admin = await userClient(app, 'admin', 'tf-admin');
    expect((await admin.client.post(`/api/admin/users/${t.user.id}/2fa/reset`, {})).statusCode).toBe(200);
    expect(json(await t.client.get('/api/me/2fa')).enabled).toBe(false);
    const told = await asPlatform(() => db.select().from(notifications).where(eq(notifications.userId, t.user.id)));
    expect(told.some((n) => n.kind === 'security.2fa_reset')).toBe(true);
    const audited = await asPlatform(() => db.select({ action: auditLogs.action }).from(auditLogs).where(sql`${auditLogs.action} like 'auth.2fa%'`));
    expect(audited.map((a) => a.action)).toEqual(expect.arrayContaining(['auth.2fa_enabled', 'auth.2fa_recovery_used', 'auth.2fa_failed', 'auth.2fa_reset']));
    expect(json(await new Client(app).post('/api/auth/login', { login: 'tf-teacher2', password: PASSWORD })).user.login).toBe('tf-teacher2');
  });

  it('turning it off needs the password and a code', async () => {
    const t = await teacher('tf-teacher3');
    const { secret, step } = await turnOn(t.client);
    expect(json(await t.client.post('/api/me/2fa/disable', { password: 'wrong-password', code: totpCode(secret, step + 1) })).error.code).toBe('bad_password');
    expect((await t.client.post('/api/me/2fa/disable', { password: PASSWORD, code: '000000' })).statusCode).toBe(400);
    const off = await t.client.post('/api/me/2fa/disable', { password: PASSWORD, code: totpCode(secret, step + 1) });
    expect(off.statusCode).toBe(200);
    expect(json(off).enabled).toBe(false);
    expect(json(await new Client(app).post('/api/auth/login', { login: 'tf-teacher3', password: PASSWORD })).user.login).toBe('tf-teacher3');
  });
});
