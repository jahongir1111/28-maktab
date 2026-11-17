import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq, sql } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { auditLogs, phoneVerifications, serviceStatus, users } from '@m28/core/db/schema.js';
import { EskizSms, setSmsProviderForTests } from '@m28/core/sms/index.js';
import { MAX_ACCOUNTS_PER_PHONE, MAX_ATTEMPTS } from '@m28/core/services/verification.js';
import { type FakeSms, startFakeSms } from '@m28/core/testing/fake-sms.js';
import { json, makeApp, resetData, userClient } from './helpers.js';

/** Account verification by SMS code, against a local stand-in of the Eskiz.uz API. TEST-ONLY numbers. */
let app: FastifyInstance;
let sms: FakeSms;

beforeAll(async () => {
  sms = await startFakeSms();
  app = await makeApp();
});
afterAll(async () => {
  setSmsProviderForTests(undefined);
  await app.close();
  await sms.close();
  await pool.end();
});
beforeEach(async () => {
  await resetData();
  sms.mode = 'ok';
  sms.messages = [];
  setSmsProviderForTests(new EskizSms({ email: sms.email, password: sms.password, from: '4546', baseUrl: sms.url }));
});

async function withPhone(role: 'student' | 'parent', login: string, phone: string | null) {
  const u = await userClient(app, role, login);
  await db.update(users).set({ phone }).where(eq(users.id, u.user.id));
  return u;
}

/** Lets the next code be requested now (the one-minute pause is tested separately). */
const skipPause = (userId: string) => db.execute(sql`update phone_verifications set created_at = created_at - interval '2 minutes' where user_id = ${userId}`);

describe('verification by SMS code', () => {
  it('sends the code to the number in the school records; a wrong code costs an attempt; the right one verifies', async () => {
    const { client, user } = await withPhone('parent', 'parent1', '+998 90 123 45 67');
    let status = json(await client.get('/api/me/verification'));
    expect(status).toMatchObject({ verified: false, phoneOnFile: true, smsAvailable: true, phone: '+998 90 ••• •• 67', pending: null });

    const sent = await client.post('/api/me/verification/send', {});
    expect(sent.statusCode).toBe(200);
    expect(json(sent).sentTo).toBe('+998 90 ••• •• 67');
    expect(sms.messages).toHaveLength(1);
    expect(sms.messages[0]).toMatchObject({ phone: '998901234567', from: '4546' });
    const code = sms.lastCode('998901234567')!;
    expect(sms.messages[0]!.text).toBe(`28-MAKTAB: tasdiqlash kodi ${code}. Kodni hech kimga bermang.`);
    // Only a salted hash is stored.
    const [row] = await db.select().from(phoneVerifications);
    expect(JSON.stringify(row)).not.toContain(code);

    const wrong = await client.post('/api/me/verification/confirm', { code: code === '000000' ? '111111' : '000000' });
    expect(wrong.statusCode).toBe(400);
    expect(json(wrong).error.message).toContain(`Yana ${MAX_ATTEMPTS - 1} ta urinish qoldi`);

    const ok = await client.post('/api/me/verification/confirm', { code: `${code.slice(0, 3)} ${code.slice(3)}` });
    expect(ok.statusCode).toBe(200);
    expect(json(ok)).toMatchObject({ verified: true, phone: '+998 90 ••• •• 67' });
    expect(json(await client.get('/api/auth/me')).user.verified).toBe(true);
    const audit = await db.select().from(auditLogs).where(eq(auditLogs.action, 'user.phone_verified'));
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit[0]!.meta)).not.toContain('123 45');
    // Used: the same code does not work twice; a verified account cannot ask again.
    expect((await client.post('/api/me/verification/confirm', { code })).statusCode).toBe(400);
    expect((await client.post('/api/me/verification/send', {})).statusCode).toBe(409);
    status = json(await client.get('/api/me/verification'));
    expect(status.verified).toBe(true);
    expect(user.id).toBeTruthy();
  });

  it('a recorded number cannot be redirected to another phone', async () => {
    const { client } = await withPhone('student', 'student1', '+998901234567');
    const res = await client.post('/api/me/verification/send', { phone: '+998 93 765 43 21' });
    expect(res.statusCode).toBe(400);
    expect(json(res).error.code).toBe('phone_mismatch');
    expect(sms.messages).toHaveLength(0);
    // The same number written differently is fine.
    expect((await client.post('/api/me/verification/send', { phone: '90 123-45-67' })).statusCode).toBe(200);
  });

  it('without a recorded number the person gives one; it is saved once verified', async () => {
    const { client, user } = await withPhone('student', 'student1', null);
    expect(json(await client.get('/api/me/verification')).phoneOnFile).toBe(false);
    const bad = await client.post('/api/me/verification/send', { phone: '12345' });
    expect(json(bad).error.code).toBe('invalid_phone');
    expect((await client.post('/api/me/verification/send', { phone: '93 765 43 21' })).statusCode).toBe(200);
    await client.post('/api/me/verification/confirm', { code: sms.lastCode('998937654321')! });
    const [row] = await db.select().from(users).where(eq(users.id, user.id));
    expect(row).toMatchObject({ phone: '+998937654321', verifiedPhone: '998937654321' });
    expect(row!.phoneVerifiedAt).not.toBeNull();
  });

  it('one SMS a minute; a new code replaces the old one; codes expire; attempts run out', async () => {
    const { client, user } = await withPhone('parent', 'parent1', '+998901234567');
    await client.post('/api/me/verification/send', {});
    const first = sms.lastCode('998901234567')!;
    const again = await client.post('/api/me/verification/send', {});
    expect(again.statusCode).toBe(429);
    expect(json(again).error.code).toBe('resend_too_soon');

    await skipPause(user.id);
    await client.post('/api/me/verification/send', {});
    const second = sms.lastCode('998901234567')!;
    if (first !== second) expect((await client.post('/api/me/verification/confirm', { code: first })).statusCode).toBe(400);

    // Expired.
    await db.execute(sql`update phone_verifications set expires_at = now() - interval '1 second' where user_id = ${user.id}`);
    const expired = await client.post('/api/me/verification/confirm', { code: second });
    expect(json(expired).error.code).toBe('code_expired');

    // Attempts run out: even the right code no longer works.
    await skipPause(user.id);
    await client.post('/api/me/verification/send', {});
    const third = sms.lastCode('998901234567')!;
    const wrong = third === '999999' ? '888888' : '999999';
    for (let i = 0; i < MAX_ATTEMPTS; i++) await client.post('/api/me/verification/confirm', { code: wrong });
    const blocked = await client.post('/api/me/verification/confirm', { code: third });
    expect(json(blocked).error.code).toBe('too_many_attempts');
    expect(json(await client.get('/api/me/verification')).verified).toBe(false);
  });

  it('at most 5 codes a day per account', async () => {
    const { client, user } = await withPhone('parent', 'parent1', '+998901234567');
    for (let i = 0; i < 5; i++) {
      expect((await client.post('/api/me/verification/send', {})).statusCode).toBe(200);
      await skipPause(user.id);
    }
    const sixth = await client.post('/api/me/verification/send', {});
    expect(sixth.statusCode).toBe(429);
    expect(json(sixth).error.code).toBe('daily_limit');
  });

  it('one number verifies at most a family of accounts', async () => {
    for (let i = 0; i < MAX_ACCOUNTS_PER_PHONE; i++) {
      const u = await withPhone('student', `child${i}`, '+998901112233');
      await db.update(users).set({ verifiedPhone: '998901112233', phoneVerifiedAt: new Date() }).where(eq(users.id, u.user.id));
    }
    const { client } = await withPhone('parent', 'parent1', '+998901112233');
    const res = await client.post('/api/me/verification/send', {});
    expect(json(res).error.code).toBe('phone_limit');
    expect(sms.messages).toHaveLength(0);
  });

  it('SMS problems are explained (to the person simply, to the director exactly) and do not use up the limits', async () => {
    const { client } = await withPhone('parent', 'parent1', '+998901234567');
    sms.mode = 'template';
    const res = await client.post('/api/me/verification/send', {});
    expect(res.statusCode).toBe(502);
    expect(json(res).error.message).toBe('SMS xizmati sozlamasida muammo bor. Maktab ma’muriyatiga xabar bering.');
    expect(await db.select().from(phoneVerifications)).toHaveLength(0);
    const [st] = await db.select().from(serviceStatus).where(eq(serviceStatus.service, 'sms'));
    expect(st).toMatchObject({ lastErrorKind: 'template' });
    // Fixed: the next request goes out at once (the failed one did not start the one-minute pause).
    sms.mode = 'ok';
    expect((await client.post('/api/me/verification/send', {})).statusCode).toBe(200);
  });

  it('an expired Eskiz token is renewed by signing in again', async () => {
    const { client } = await withPhone('parent', 'parent1', '+998901234567');
    await client.post('/api/me/verification/send', {});
    const before = sms.logins;
    sms.mode = 'expire-token';
    const { client: other, user } = await withPhone('parent', 'parent2', '+998907654321');
    expect((await other.post('/api/me/verification/send', {})).statusCode).toBe(200);
    expect(sms.logins).toBe(before + 1);
    expect(sms.lastCode('998907654321')).toMatch(/^\d{6}$/);
    expect(user.id).toBeTruthy();
    expect(client).toBeTruthy();
  });

  it('without an SMS service nothing can be verified, and the page says so', async () => {
    setSmsProviderForTests(null);
    const { client } = await withPhone('parent', 'parent1', '+998901234567');
    expect(json(await client.get('/api/me/verification')).smsAvailable).toBe(false);
    const res = await client.post('/api/me/verification/send', {});
    expect(res.statusCode).toBe(503);
    expect(json(res).error.code).toBe('sms_unavailable');
  });
});

describe('the director and verification', () => {
  it('can take a verification back (never grant one); a changed number also ends it', async () => {
    const { client: admin } = await userClient(app, 'admin', 'direktor');
    const { client, user } = await withPhone('parent', 'parent1', '+998901234567');
    await client.post('/api/me/verification/send', {});
    await client.post('/api/me/verification/confirm', { code: sms.lastCode('998901234567')! });

    const list = json(await admin.get('/api/admin/users?role=parent'));
    expect(list.items[0].phoneVerifiedAt).not.toBeNull();

    // The same number written differently keeps the verification…
    await admin.patch(`/api/admin/users/${user.id}`, { phone: '+998 (90) 123-45-67' });
    expect(json(await client.get('/api/me/verification')).verified).toBe(true);
    // …another number ends it.
    await admin.patch(`/api/admin/users/${user.id}`, { phone: '+998 93 000 00 00' });
    expect(json(await client.get('/api/me/verification')).verified).toBe(false);

    // Verified again with the new number, then revoked by the director.
    await db.execute(sql`update phone_verifications set created_at = created_at - interval '2 minutes' where user_id = ${user.id}`);
    await client.post('/api/me/verification/send', {});
    await client.post('/api/me/verification/confirm', { code: sms.lastCode('998930000000')! });
    expect(json(await client.get('/api/me/verification')).verified).toBe(true);
    const { client: teacher } = await userClient(app, 'teacher', 'teacher1');
    expect((await teacher.post(`/api/admin/users/${user.id}/unverify`)).statusCode).toBe(403);
    expect((await admin.post(`/api/admin/users/${user.id}/unverify`)).statusCode).toBe(200);
    expect(json(await client.get('/api/me/verification')).verified).toBe(false);
    expect(
      await db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.action, 'user.verification_revoked'), eq(auditLogs.entityId, user.id))),
    ).toHaveLength(1);
  });
});
