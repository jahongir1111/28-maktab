import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq, sql } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { auditLogs, telegramAccounts, telegramIdentities, telegramOutbox, telegramVerifications, users } from '@m28/core/db/schema.js';
import { claimTelegramVerification, identifyForVerification, saveBotProfile, VERIFY_MAX_CODE_ATTEMPTS, VERIFY_MAX_IDENTIFY_ATTEMPTS } from '@m28/core/services/telegram-identity.js';
import { isVerified, revokeVerification } from '@m28/core/services/verification.js';
import { json, makeApp, PASSWORD, resetData, userClient } from './helpers.js';

/**
 * Linking a person's own Telegram through the account bot: the site side through the API, the bot side
 * through the same core calls the bot makes. TEST-ONLY Telegram ids, logins and phones.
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
  await db.execute(sql`delete from telegram_bot_profiles`);
});

const TG = { id: 7_001_001, chatId: 7_001_001, username: 'test_only_parent' };
const tokenOf = (payload: string) => payload.replace(/^v_/, '');

async function started(role: 'parent' | 'student' | 'teacher' | 'admin' = 'parent', login = 'parent1') {
  const who = await userClient(app, role, login);
  await db.update(users).set({ phone: '+998 90 555 44 33' }).where(eq(users.id, who.user.id));
  const res = await who.client.post('/api/me/telegram-identity/start', {});
  expect(res.statusCode).toBe(200);
  return { ...who, start: json(res) as { payload: string; deepLink: string | null; expiresAt: string } };
}

async function toCode(s: Awaited<ReturnType<typeof started>>, tg = TG) {
  expect(await claimTelegramVerification(tokenOf(s.start.payload), tg)).toEqual({ ok: true, status: 'identify' });
  const r = await identifyForVerification(tg.id, { kind: 'login', value: s.user.login.toUpperCase() });
  if (!r.ok) throw new Error(`identify failed: ${r.reason}`);
  return r.code;
}

describe('linking Telegram through the account bot', () => {
  it('deep link → login in the bot → code on the site: links the Telegram ID, verifies the account, tells the bot', async () => {
    await saveBotProfile('account', 'test_only_cod_bot');
    const s = await started();
    expect(s.start.payload).toMatch(/^v_[A-Za-z0-9_-]{32}$/);
    expect(s.start.deepLink).toBe(`https://t.me/test_only_cod_bot?start=${s.start.payload}`);
    // Only the hash of the deep link token is kept.
    const [row] = await db.select().from(telegramVerifications);
    expect(JSON.stringify(row)).not.toContain(tokenOf(s.start.payload));

    const code = await toCode(s);
    expect(code).toMatch(/^\d{6}$/);
    const [withCode] = await db.select().from(telegramVerifications);
    expect(withCode!.status).toBe('code_sent');
    expect(JSON.stringify(withCode)).not.toContain(code);
    expect(json(await s.client.get('/api/me/telegram-identity')).pending).toMatchObject({ status: 'code_sent', codeAttemptsLeft: VERIFY_MAX_CODE_ATTEMPTS });

    const wrong = await s.client.post('/api/me/telegram-identity/confirm', { code: code === '000000' ? '111111' : '000000' });
    expect(wrong.statusCode).toBe(400);
    expect(json(wrong).error.message).toContain(`Yana ${VERIFY_MAX_CODE_ATTEMPTS - 1} ta urinish qoldi`);

    const ok = await s.client.post('/api/me/telegram-identity/confirm', { code: `${code.slice(0, 3)} ${code.slice(3)}` });
    expect(ok.statusCode).toBe(200);
    expect(json(ok).linked).toMatchObject({ telegramUserId: TG.id, telegramUsername: TG.username });

    const status = json(await s.client.get('/api/me/telegram-identity'));
    expect(status).toMatchObject({ linked: true, telegramUserId: TG.id, telegramUsername: TG.username, pending: null, botUsername: 'test_only_cod_bot' });
    expect(await isVerified(s.user.id)).toBe(true);
    // The school bot reaches the person on this Telegram account too.
    const [acc] = await db.select().from(telegramAccounts).where(eq(telegramAccounts.userId, s.user.id));
    expect(acc).toMatchObject({ bot: 'parent', telegramUserId: TG.id, chatId: TG.chatId });
    // «Linked» goes out through the account bot, once.
    const out = await db.select().from(telegramOutbox);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ bot: 'account', chatId: TG.chatId, sentAt: null });
    expect(out[0]!.text).toContain('Tasdiqlash muvaffaqiyatli yakunlandi');
    // Used once: the same code does not work again.
    expect((await s.client.post('/api/me/telegram-identity/confirm', { code })).statusCode).toBe(400);
    const actions = (await db.select({ a: auditLogs.action }).from(auditLogs)).map((r) => r.a);
    expect(actions).toEqual(expect.arrayContaining(['telegram.verify_start', 'telegram.verify_claim', 'telegram.verify_code_issued', 'telegram.verify_code_failed', 'telegram.verify_linked']));
    // No code or token in the audit trail.
    const meta = JSON.stringify(await db.select({ m: auditLogs.meta }).from(auditLogs));
    expect(meta).not.toContain(code);
  });

  it('the bot gives no code until the login or phone is the account that started it; tries are limited', async () => {
    const s = await started();
    await userClient(app, 'parent', 'parent2');
    expect(await claimTelegramVerification(tokenOf(s.start.payload), TG)).toMatchObject({ ok: true });
    expect(await identifyForVerification(TG.id, { kind: 'login', value: 'no.such.login' })).toEqual({ ok: false, reason: 'not_found', attemptsLeft: VERIFY_MAX_IDENTIFY_ATTEMPTS - 1 });
    // Someone else's login is not enough.
    expect(await identifyForVerification(TG.id, { kind: 'login', value: 'parent2' })).toEqual({ ok: false, reason: 'mismatch', attemptsLeft: VERIFY_MAX_IDENTIFY_ATTEMPTS - 2 });
    // A shared contact must be the person's own.
    expect(await identifyForVerification(TG.id, { kind: 'contact', phone: '+998905554433', contactUserId: 123 })).toEqual({ ok: false, reason: 'not_own_contact' });
    // The registered phone, typed in any usual form, identifies the account.
    const byPhone = await identifyForVerification(TG.id, { kind: 'phone', value: '90 555-44-33' });
    expect(byPhone.ok).toBe(true);
  });

  it('locks after too many wrong logins and after too many wrong codes', async () => {
    const s = await started();
    await claimTelegramVerification(tokenOf(s.start.payload), TG);
    let last: Awaited<ReturnType<typeof identifyForVerification>> | undefined;
    for (let i = 0; i < VERIFY_MAX_IDENTIFY_ATTEMPTS; i++) last = await identifyForVerification(TG.id, { kind: 'login', value: `wrong${i}` });
    expect(last).toEqual({ ok: false, reason: 'locked' });
    expect(await identifyForVerification(TG.id, { kind: 'login', value: s.user.login })).toEqual({ ok: false, reason: 'none' });

    const again = await s.client.post('/api/me/telegram-identity/start', {});
    const code = await toCode({ ...s, start: json(again) });
    for (let i = 0; i < VERIFY_MAX_CODE_ATTEMPTS - 1; i++) expect((await s.client.post('/api/me/telegram-identity/confirm', { code: code === '999999' ? '888888' : '999999' })).statusCode).toBe(400);
    const locked = await s.client.post('/api/me/telegram-identity/confirm', { code: code === '999999' ? '888888' : '999999' });
    expect(locked.statusCode).toBe(429);
    // Even the right code no longer works.
    expect((await s.client.post('/api/me/telegram-identity/confirm', { code })).statusCode).toBe(400);
    expect(await db.select().from(telegramIdentities)).toHaveLength(0);
  });

  it('codes and deep links expire; a deep link opened from another Telegram account does not work', async () => {
    const s = await started();
    expect(await claimTelegramVerification(tokenOf(s.start.payload), TG)).toMatchObject({ ok: true });
    expect(await claimTelegramVerification(tokenOf(s.start.payload), { id: 7_001_999, chatId: 7_001_999 })).toEqual({ ok: false, reason: 'other_telegram' });
    const r = await identifyForVerification(TG.id, { kind: 'login', value: s.user.login });
    if (!r.ok) throw new Error('identify');
    await db.update(telegramVerifications).set({ codeExpiresAt: new Date(Date.now() - 1000) });
    const expired = await s.client.post('/api/me/telegram-identity/confirm', { code: r.code });
    expect(expired.statusCode).toBe(400);
    expect(json(expired).error.code).toBe('code_expired');

    const late = await s.client.post('/api/me/telegram-identity/start', {});
    await db.execute(sql`update telegram_verifications set expires_at = now() - interval '1 second' where status = 'started'`);
    expect(await claimTelegramVerification(tokenOf(json(late).payload), TG)).toEqual({ ok: false, reason: 'expired' });
    expect(await claimTelegramVerification('not-a-real-token-at-all-xx', TG)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('one Telegram account for one platform account', async () => {
    const first = await started('parent', 'parent1');
    await first.client.post('/api/me/telegram-identity/confirm', { code: await toCode(first) });
    const second = await started('teacher', 'teacher1');
    expect(await claimTelegramVerification(tokenOf(second.start.payload), TG)).toEqual({ ok: false, reason: 'telegram_taken' });
    expect(await db.select().from(telegramIdentities)).toHaveLength(1);
  });

  it('switching to another Telegram account and unlinking ask for the password again', async () => {
    const s = await started();
    await s.client.post('/api/me/telegram-identity/confirm', { code: await toCode(s) });

    const noPassword = await s.client.post('/api/me/telegram-identity/start', {});
    expect(noPassword.statusCode).toBe(403);
    expect(json(noPassword).error.code).toBe('password_required');
    expect((await s.client.post('/api/me/telegram-identity/start', { password: 'TEST-ONLY-wrong' })).statusCode).toBe(403);
    const relink = await s.client.post('/api/me/telegram-identity/start', { password: PASSWORD });
    expect(relink.statusCode).toBe(200);
    const NEW = { id: 7_001_002, chatId: 7_001_002, username: 'test_only_new' };
    const code = await toCode({ ...s, start: json(relink) }, NEW);
    expect((await s.client.post('/api/me/telegram-identity/confirm', { code })).statusCode).toBe(200);
    expect(await db.select({ tg: telegramIdentities.telegramUserId }).from(telegramIdentities)).toEqual([{ tg: NEW.id }]);
    expect(await db.select({ tg: telegramAccounts.telegramUserId }).from(telegramAccounts).where(eq(telegramAccounts.userId, s.user.id))).toEqual([{ tg: NEW.id }]);
    // The old Telegram account is told.
    expect((await db.select().from(telegramOutbox).where(eq(telegramOutbox.chatId, TG.chatId))).map((r) => r.text).join('\n')).toContain('boshqa Telegram akkauntiga o‘tkazildi');

    expect((await s.client.post('/api/me/telegram-identity/unlink', {})).statusCode).toBe(403);
    expect((await s.client.post('/api/me/telegram-identity/unlink', { password: PASSWORD })).statusCode).toBe(200);
    expect(await db.select().from(telegramIdentities)).toHaveLength(0);
    expect(await db.select().from(telegramAccounts).where(eq(telegramAccounts.userId, s.user.id))).toHaveLength(0);
    expect(await isVerified(s.user.id)).toBe(false);
    const actions = (await db.select({ a: auditLogs.action }).from(auditLogs).where(eq(auditLogs.actorId, s.user.id))).map((r) => r.a);
    expect(actions).toContain('telegram.unlink');
  });

  it('the director revoking the verification also unlinks the Telegram account', async () => {
    const admin = await userClient(app, 'admin', 'admin1');
    const s = await started();
    await s.client.post('/api/me/telegram-identity/confirm', { code: await toCode(s) });
    expect(await isVerified(s.user.id)).toBe(true);
    await revokeVerification(admin.user.id, s.user.id);
    expect(await isVerified(s.user.id)).toBe(false);
    expect(await db.select().from(telegramIdentities)).toHaveLength(0);
    const [u] = await db.select({ t: users.telegramVerifiedAt }).from(users).where(eq(users.id, s.user.id));
    expect(u!.t).toBeNull();
  });

  it('requires a school account; a cancelled attempt cannot be finished', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/me/telegram-identity' })).statusCode).toBe(401);
    const s = await started();
    await claimTelegramVerification(tokenOf(s.start.payload), TG);
    expect((await s.client.post('/api/me/telegram-identity/cancel', {})).statusCode).toBe(200);
    expect(await identifyForVerification(TG.id, { kind: 'login', value: s.user.login })).toEqual({ ok: false, reason: 'none' });
    const [v] = await db
      .select()
      .from(telegramVerifications)
      .where(and(eq(telegramVerifications.userId, s.user.id)));
    expect(v!.status).toBe('cancelled');
  });
});
