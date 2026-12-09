import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq, sql } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { auditLogs, notifications, payments, premiumEvents, subscriptions, telegramAccounts, telegramIdentities, telegramOutbox } from '@m28/core/db/schema.js';
import { approvePaymentRequest, createBotOrder, submitBotReceipt, updateManualPaymentSettings } from '@m28/core/services/payment-requests.js';
import {
  activePremiumList,
  adminCancelPremium,
  adminChangePremiumEnd,
  adminGrantPremium,
  findPremiumUsers,
  parseCustomDuration,
  parseEndDate,
  parseLookup,
  premiumAuditLog,
  premiumHistory,
  premiumStats,
} from '@m28/core/services/premium-admin.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { hasPremium } from '@m28/core/services/subscriptions.js';
import { json, makeApp, resetData, TEST_JPEG, userClient } from './helpers.js';

/**
 * Premium by a person's ID (the platform owner in @super_adminuz_bot): found only by the internal id or
 * the Telegram id, free grants recorded apart from payments, extending never shortens, the end can be
 * changed on purpose, cancelling keeps payments, one confirmation takes effect once, every change is in
 * the history and the audit, and the website / app read the same state. TEST-ONLY ids and card.
 */
let app: FastifyInstance;
let owner = '';
let n = 0;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(async () => {
  await resetData();
  const applied = await applyPlatformOwner({ login: 'platforma', password: 'TestOnly-Owner-2026', fullName: 'Platforma egasi' });
  owner = applied.status === 'created' ? applied.userId : '';
  expect(owner).not.toBe('');
});

const DAY = 86_400_000;
const op = () => `test-op-${++n}`;
async function person(role: 'student' | 'parent' | 'teacher' | 'admin', login: string, telegram?: number) {
  const u = await userClient(app, role, login);
  if (telegram) await db.insert(telegramIdentities).values({ userId: u.user.id, telegramUserId: telegram, chatId: telegram, telegramUsername: `test_${login}` });
  return u;
}
const monthsLater = (from: Date, months: number) => {
  const d = new Date(from);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
};

describe('finding a person by ID', () => {
  it('internal user id and Telegram id only — a username is refused; the card has nothing private', async () => {
    const s = await person('student', 'student1', 7_510_001);
    expect(parseLookup(` ${s.user.id.toUpperCase()} `)).toEqual({ foundBy: 'user_id', value: s.user.id });
    expect(parseLookup('7510001')).toEqual({ foundBy: 'telegram_id', value: '7510001' });
    expect(parseLookup('6201')).toEqual({ foundBy: 'telegram_id', value: '6201' }); // an older, short Telegram id
    expect(() => parseLookup('0123')).toThrow(/ID tanilmadi/);
    expect(() => parseLookup('@test_student1')).toThrow(/username o‘zgarishi mumkin/);
    expect(() => parseLookup('student1')).toThrow(/username/);
    expect(() => parseLookup('12-34')).toThrow(/ID tanilmadi/);

    const byId = await findPremiumUsers(s.user.id);
    expect(byId.foundBy).toBe('user_id');
    expect(byId.users).toHaveLength(1);
    const card = byId.users[0]!;
    expect(card).toMatchObject({ id: s.user.id, login: 'student1', role: 'student', roleLabel: 'O‘quvchi', isActive: true, school: '28-Global maktab', eligible: true, notEligible: null });
    expect(card.telegram).toEqual({ id: 7_510_001, username: 'test_student1' });
    expect(card.premium).toMatchObject({ active: false, until: null });
    expect(Object.keys(card).join(',')).not.toMatch(/password|phone|hash/i);

    const byTg = await findPremiumUsers('7510001');
    expect(byTg).toMatchObject({ foundBy: 'telegram_id', lookup: '7510001' });
    expect(byTg.users.map((u) => u.id)).toEqual([s.user.id]);
    // A Telegram account linked to a role bot only (an older link) is found too; nobody: an empty list.
    const p = await person('parent', 'parent1');
    await db.insert(telegramAccounts).values({ userId: p.user.id, bot: 'parent', telegramUserId: 7_510_002, chatId: 7_510_002 });
    expect((await findPremiumUsers('7510002')).users.map((u) => u.login)).toEqual(['parent1']);
    expect((await findPremiumUsers('7510999')).users).toEqual([]);
    expect((await findPremiumUsers('00000000-0000-4000-8000-000000000000')).users).toEqual([]);
    // Teachers and the administration have Premium free by role: shown, not grantable.
    const t = await person('teacher', 'teacher1');
    const tc = (await findPremiumUsers(t.user.id)).users[0]!;
    expect(tc).toMatchObject({ eligible: false, premium: { active: true, byRole: true } });
    expect(tc.notEligible).toMatch(/doim bepul/);
  });

  it('parses custom lengths and end dates (school time)', () => {
    expect(parseCustomDuration('10 kun')).toEqual({ days: 10 });
    expect(parseCustomDuration('3 oy')).toEqual({ months: 3 });
    expect(parseCustomDuration('2 yil')).toEqual({ months: 24 });
    expect(() => parseCustomDuration('10')).toThrow(/birligi/);
    expect(() => parseCustomDuration('4 yil')).toThrow(/36 oygacha/);
    expect(() => parseCustomDuration('0 kun')).toThrow(/1 kundan/);
    const d = parseEndDate('31.12.2026');
    expect(d.date).toBe('2026-12-31');
    expect(d.endsAt.toISOString()).toBe('2026-12-31T18:59:59.000Z'); // 23:59:59 in Tashkent
    expect(parseEndDate('2026-12-31').endsAt.toISOString()).toBe('2026-12-31T18:59:59.000Z');
    expect(() => parseEndDate('31.02.2026')).toThrow(/KK\.OO\.YYYY/);
    expect(() => parseEndDate('ertaga')).toThrow(/KK\.OO\.YYYY/);
  });
});

describe('free Premium, extend, change, cancel', () => {
  it('ADMIN_GRANTED: from now, recorded apart from payments; the person is told on the website, app and in the Premium bot', async () => {
    const s = await person('student', 'student1', 7_520_001);
    const before = Date.now();
    const r = await adminGrantPremium(owner, { userId: s.user.id, duration: { months: 1 }, reason: 'Olimpiada g‘olibi', foundBy: 'user_id', lookup: s.user.id, opKey: op(), kind: 'grant' });
    expect(r).toMatchObject({ already: false, action: 'ADMIN_GRANTED', prevUntil: null });
    expect(Math.abs(r.newUntil!.getTime() - monthsLater(new Date(before), 1).getTime())).toBeLessThan(10_000);
    expect(await hasPremium(s.user.id)).toBe(true);

    const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.userId, s.user.id));
    expect(sub).toMatchObject({ source: 'admin_grant', paymentId: null, planId: '1m', grantedBy: owner, grantReason: 'Olimpiada g‘olibi' });
    expect(await db.select().from(payments)).toEqual([]); // never counted as income
    const [ev] = await db.select().from(premiumEvents).where(eq(premiumEvents.userId, s.user.id));
    expect(ev).toMatchObject({ action: 'ADMIN_GRANTED', paid: false, actorId: owner, foundBy: 'user_id', lookup: s.user.id, months: 1, prevUntil: null, reason: 'Olimpiada g‘olibi' });
    const audits = await db.select().from(auditLogs).where(eq(auditLogs.action, 'premium.grant'));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorId: owner, entity: 'user', entityId: s.user.id });

    // The website and the app read the same state (one backend): «1 oy (bepul)», no amount.
    const me = json(await s.client.get('/api/me/subscription'));
    expect(me.premium).toMatchObject({ active: true, source: 'free', amountSom: null, plan: { title: '1 oy (bepul)' } });
    expect(me.periods[0]).toMatchObject({ free: true, planTitle: '1 oy (bepul)' });
    const [note] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, s.user.id), eq(notifications.kind, 'premium.granted')));
    expect(note).toMatchObject({ title: 'Sizga Premium berildi', link: '/app/premium' });
    const [msg] = await db.select().from(telegramOutbox).where(eq(telegramOutbox.chatId, 7_520_001));
    expect(msg).toMatchObject({ bot: 'premium' });
    expect(msg!.text).toContain('Sizga Premium berildi');
  });

  it('extending adds to the current end (paid or free) and starts now after Premium ended; a confirmation counts once', async () => {
    const s = await person('parent', 'parent1', 7_530_001);
    const g = await adminGrantPremium(owner, { userId: s.user.id, duration: { days: 10 }, reason: 'Sinov', opKey: op(), kind: 'grant' });
    const key = op();
    const e = await adminGrantPremium(owner, { userId: s.user.id, duration: { months: 2 }, reason: 'Faol ota-ona', foundBy: 'telegram_id', lookup: '7530001', opKey: key, kind: 'extend' });
    expect(e.action).toBe('EXTENDED');
    expect(e.prevUntil!.getTime()).toBe(g.newUntil!.getTime());
    expect(e.newUntil!.getTime()).toBe(monthsLater(g.newUntil!, 2).getTime());
    // The same confirmation again (a double tap, a redelivered update): nothing more happens.
    const again = await adminGrantPremium(owner, { userId: s.user.id, duration: { months: 2 }, reason: 'Faol ota-ona', opKey: key, kind: 'extend' });
    expect(again).toMatchObject({ already: true, eventId: e.eventId });
    expect(await db.select().from(subscriptions).where(eq(subscriptions.userId, s.user.id))).toHaveLength(2);
    expect(await db.select().from(premiumEvents).where(eq(premiumEvents.userId, s.user.id))).toHaveLength(2);
    // Both at the same moment: one takes effect.
    const twin = op();
    const both = await Promise.all([1, 2].map(() => adminGrantPremium(owner, { userId: s.user.id, duration: { days: 1 }, reason: 'Bir bosish', opKey: twin, kind: 'extend' })));
    expect(both.filter((b) => !b.already)).toHaveLength(1);
    expect(await db.select().from(subscriptions).where(eq(subscriptions.userId, s.user.id))).toHaveLength(3);

    // Premium ended: the extension starts now, not at the old end.
    const old = await person('student', 'student9');
    await db.insert(subscriptions).values({ userId: old.user.id, planId: '1m', source: 'admin_grant', startsAt: new Date(Date.now() - 40 * DAY), endsAt: new Date(Date.now() - 10 * DAY) });
    const fresh = await adminGrantPremium(owner, { userId: old.user.id, duration: { days: 5 }, reason: 'Qayta', opKey: op(), kind: 'extend' });
    expect(fresh.prevUntil).toBeNull();
    expect(Math.abs(fresh.newUntil!.getTime() - (Date.now() + 5 * DAY))).toBeLessThan(10_000);
  });

  it('a paid Premium continues: extending stacks after it; the payment and its history stay', async () => {
    const admin = await person('admin', 'admin1');
    await updateManualPaymentSettings(admin.user.id, { enabled: true, cardNumber: '8600123412341234', cardHolder: 'TEST ONLY' });
    const s = await person('student', 'student1', 7_540_001);
    const who = { id: s.user.id, role: 'student' as const, fullName: s.user.fullName, chatId: 7_540_001 };
    const o = await createBotOrder(who, 7_540_001, '1m');
    await submitBotReceipt(who, { buffer: TEST_JPEG, originalName: 'chek.jpg' });
    await approvePaymentRequest(owner, o.id);
    const [paid] = await db.select().from(premiumEvents).where(eq(premiumEvents.action, 'PAID'));
    expect(paid).toMatchObject({ userId: s.user.id, paid: true, actorId: owner, paymentRequestId: o.id, months: 1, prevUntil: null });
    const e = await adminGrantPremium(owner, { userId: s.user.id, duration: { months: 1 }, reason: 'Bonus', opKey: op(), kind: 'extend' });
    expect(e.prevUntil!.getTime()).toBe(paid!.newUntil!.getTime());
    const me = json(await s.client.get('/api/me/subscription'));
    expect(me.premium).toMatchObject({ active: true, source: 'paid', amountSom: 25_000 });
    expect(new Date(me.premium.until).getTime()).toBe(e.newUntil!.getTime());
    const stats = await premiumStats();
    expect(stats.active).toEqual({ people: 1, paid: 1, free: 0 }); // the free period starts later
    expect(stats.last30.paid).toEqual({ count: 1, som: 25_000 });
    expect(stats.last30.extended).toBe(1);
  });

  it('changing the end: later adds a free period, earlier shortens (said so), the past is refused', async () => {
    const s = await person('student', 'student1', 7_550_001);
    await adminGrantPremium(owner, { userId: s.user.id, duration: { months: 1 }, reason: 'Boshlanish', opKey: op(), kind: 'grant' });
    const far = new Date(Date.now() + 70 * DAY);
    const farDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(far);
    const longer = await adminChangePremiumEnd(owner, { userId: s.user.id, until: farDay, reason: 'Uzunroq kerak', opKey: op() });
    expect(longer).toMatchObject({ action: 'CHANGED', shortened: false });
    expect(longer.newUntil!.toISOString()).toBe(parseEndDate(farDay).endsAt.toISOString());
    const near = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date(Date.now() + 7 * DAY));
    const shorter = await adminChangePremiumEnd(owner, { userId: s.user.id, until: near, reason: 'Xato berilgan edi', opKey: op() });
    expect(shorter).toMatchObject({ shortened: true });
    expect(shorter.prevUntil!.getTime()).toBe(longer.newUntil!.getTime());
    const live = await db
      .select()
      .from(subscriptions)
      .where(and(eq(subscriptions.userId, s.user.id), sql`${subscriptions.cancelledAt} is null`));
    expect(Math.max(...live.map((x) => x.endsAt.getTime()))).toBe(parseEndDate(near).endsAt.getTime());
    await expect(adminChangePremiumEnd(owner, { userId: s.user.id, until: '01.01.2020', reason: 'O‘tgan sana', opKey: op() })).rejects.toMatchObject({ code: 'date_past' });
    await expect(adminChangePremiumEnd(owner, { userId: s.user.id, until: near, reason: 'Bir xil', opKey: op() })).rejects.toMatchObject({ code: 'same_date' });
    const none = await person('parent', 'parent2');
    await expect(adminChangePremiumEnd(owner, { userId: none.user.id, until: near, reason: 'Premiumsiz', opKey: op() })).rejects.toMatchObject({ code: 'no_active_premium' });
  });

  it('cancelling ends current and later periods with the reason; payments are kept; history and audit show everything', async () => {
    const admin = await person('admin', 'admin1');
    await updateManualPaymentSettings(admin.user.id, { enabled: true, cardNumber: '8600123412341234' });
    const s = await person('parent', 'parent1', 7_560_001);
    const who = { id: s.user.id, role: 'parent' as const, fullName: s.user.fullName, chatId: 7_560_001 };
    const o = await createBotOrder(who, 7_560_001, '2m');
    await submitBotReceipt(who, { buffer: TEST_JPEG, originalName: 'chek.jpg' });
    await approvePaymentRequest(admin.user.id, o.id);
    await adminGrantPremium(owner, { userId: s.user.id, duration: { months: 12 }, reason: 'Yillik bonus', opKey: op(), kind: 'extend' });
    const c = await adminCancelPremium(owner, { userId: s.user.id, reason: 'Ota-ona so‘radi', foundBy: 'user_id', lookup: s.user.id, opKey: op() });
    expect(c).toMatchObject({ action: 'CANCELLED', newUntil: null });
    expect(await hasPremium(s.user.id)).toBe(false);
    expect((await db.select().from(subscriptions).where(eq(subscriptions.userId, s.user.id))).every((x) => x.cancelledAt && x.cancelReason === 'Ota-ona so‘radi' && x.cancelledBy === owner)).toBe(
      true,
    );
    const [payment] = await db.select().from(payments);
    expect(payment).toMatchObject({ status: 'paid', userId: s.user.id }); // the payment stays as it was
    await expect(adminCancelPremium(owner, { userId: s.user.id, reason: 'Yana', opKey: op() })).rejects.toMatchObject({ code: 'no_active_premium' });
    const me = json(await s.client.get('/api/me/subscription'));
    expect(me.premium.active).toBe(false);
    const [note] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, s.user.id), eq(notifications.kind, 'premium.cancelled')));
    expect(note!.body).toContain('Ota-ona so‘radi');

    const h = await premiumHistory(s.user.id);
    expect(h.events.map((e) => [e.action, e.paid, e.actorName])).toEqual([
      ['CANCELLED', false, 'Platforma egasi'],
      ['EXTENDED', false, 'Platforma egasi'],
      ['PAID', true, 'Test admin admin1'],
    ]);
    expect(h.events[2]!.requestNumber).toBe(o.number);
    expect(h.periods.map((p) => [p.free, p.title])).toEqual([
      [true, '1 yil (bepul)'],
      [false, '2 oy'],
    ]);
    const log = await premiumAuditLog(10);
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['premium.cancel', 'premium.extend', 'payment_request.approve']));
    expect(log.find((l) => l.action === 'premium.cancel')).toMatchObject({ actorName: 'Platforma egasi', targetName: s.user.fullName, label: 'Premium bekor qilindi' });
  });

  it('only students and parents with an active account; a reason is required; the list of people with Premium', async () => {
    const t = await person('teacher', 'teacher1');
    await expect(adminGrantPremium(owner, { userId: t.user.id, duration: { months: 1 }, reason: 'Sinov', opKey: op(), kind: 'grant' })).rejects.toMatchObject({ code: 'not_premium_role' });
    const s = await person('student', 'student1');
    await expect(adminGrantPremium(owner, { userId: s.user.id, duration: { months: 1 }, reason: ' ', opKey: op(), kind: 'grant' })).rejects.toMatchObject({ code: 'reason_required' });
    await expect(adminGrantPremium(owner, { userId: s.user.id, duration: { months: 40 }, reason: 'Ko‘p', opKey: op(), kind: 'grant' })).rejects.toMatchObject({ code: 'bad_duration' });
    await adminGrantPremium(owner, { userId: s.user.id, duration: { months: 3 }, reason: 'Ijtimoiy yordam', opKey: op(), kind: 'grant' });
    const list = await activePremiumList();
    expect(list.total).toBe(1);
    expect(list.items[0]).toMatchObject({ userId: s.user.id, fullName: s.user.fullName, role: 'student', freeNow: true, roleLabel: 'O‘quvchi' });
    const off = await person('parent', 'parent9');
    await db.execute(sql`update users set is_active = false where id = ${off.user.id}`);
    await expect(adminGrantPremium(owner, { userId: off.user.id, duration: { months: 1 }, reason: 'O‘chirilgan', opKey: op(), kind: 'grant' })).rejects.toMatchObject({ code: 'account_inactive' });
    await expect(adminGrantPremium(owner, { userId: '00000000-0000-4000-8000-000000000000', duration: { months: 1 }, reason: 'Yo‘q', opKey: op(), kind: 'grant' })).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});
