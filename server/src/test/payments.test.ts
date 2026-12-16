import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, inArray, sql } from 'drizzle-orm';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { auditLogs, notifications, paymentRequests, payments, premiumEvents, subscriptions, telegramAccounts, telegramIdentities, telegramOutbox, users } from '@m28/core/db/schema.js';
import { addDays, addMonths, schoolToday } from '@m28/core/lib/time.js';
import {
  approvePaymentRequest,
  approverChats,
  createBotOrder,
  expireStalePaymentRequests,
  premiumApprover,
  premiumBotUser,
  rejectPaymentRequest,
  statusCode,
  submitBotReceipt,
  updateManualPaymentSettings,
  type PremiumBotUser,
} from '@m28/core/services/payment-requests.js';
import { hasPremium, sendSubscriptionReminders } from '@m28/core/services/subscriptions.js';
import { saveBotProfile } from '@m28/core/services/telegram-identity.js';
import { json, makeApp, markVerified, resetData, TEST_JPEG, TEST_PDF, userClient, ownerClient } from './helpers.js';

/**
 * Premium: four tariffs, bought only in the Premium bot (@super_adminuz_bot) by card transfer and
 * approved by an administrator; no payment gateways. The bot's side through the same core calls the bot
 * makes. TEST-ONLY card number, Telegram ids and files.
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

const CARD = '8600123412341234'; // TEST-ONLY
const OWNER_CHAT = 9_000_001;
let tg = 7_300_000;

async function adminWithCard() {
  const admin = await userClient(app, 'admin', 'admin1');
  await updateManualPaymentSettings(admin.user.id, { enabled: true, cardNumber: CARD, cardHolder: 'TEST ONLY', cardBank: 'TEST bank' });
  return admin;
}
/** A person whose Telegram is linked through the account bot (as telegram-identity.ts leaves it). */
async function linked(role: 'student' | 'parent' | 'teacher' | 'admin', login: string, extra: { classId?: string } = {}) {
  const u = await userClient(app, role, login, extra);
  const id = ++tg;
  await db.insert(telegramIdentities).values({ userId: u.user.id, telegramUserId: id, chatId: id, telegramUsername: `test_${login}` });
  await db.update(users).set({ telegramVerifiedAt: new Date() }).where(eq(users.id, u.user.id));
  const who: PremiumBotUser = { id: u.user.id, role, fullName: u.user.fullName, chatId: id };
  return { ...u, tg: id, who };
}
/** Order → receipt → an administrator approves: Premium as the bot sells it. */
async function buyPremium(adminId: string, who: PremiumBotUser, tgId: number, planId = '1m') {
  const o = await createBotOrder(who, tgId, planId);
  await submitBotReceipt(who, { buffer: TEST_JPEG, originalName: 'chek.jpg' });
  await approvePaymentRequest(adminId, o.id);
  return o;
}

describe('tariffs: the four, bought only in the Premium bot', () => {
  it('lists the four tariffs at the exact prices, also publicly; there are no payment gateways', async () => {
    const { client } = await userClient(app, 'student', 'student1');
    const plans = json(await client.get('/api/plans'));
    expect(plans.items.map((p: { id: string; priceSom: number; months: number }) => [p.id, p.months, p.priceSom])).toEqual([
      ['1m', 1, 25_000],
      ['2m', 2, 45_000],
      ['1y', 12, 240_000],
      ['3y', 36, 600_000],
    ]);
    expect(plans.purchase).toEqual({ via: 'premium_bot', cardPaymentsOn: false });
    const pub = json(await app.inject({ method: 'GET', url: '/api/public/plans' }));
    expect(pub.items).toHaveLength(4);
    expect(JSON.stringify(pub)).not.toMatch(/\bpayme\b|\bclick\b|uzcard|humo/i);
    // The old gateway endpoints are gone — and no longer skip the CSRF check either.
    for (const url of ['/api/payments/callback/payme', '/api/payments/callback/click/prepare', '/api/payments/callback/click/complete']) {
      expect((await app.inject({ method: 'POST', url, payload: {} })).statusCode, url).toBe(403);
      expect((await app.inject({ method: 'POST', url, payload: {}, headers: { 'x-m28-csrf': '1' } })).statusCode, url).toBe(404);
    }
    expect((await client.post('/api/me/subscription/orders', { planId: '1m', method: 'payme' })).statusCode).toBe(404);
    expect((await client.post('/api/me/payment-requests', {})).statusCode).toBe(404);
  });

  it('administrators (and teachers) have Premium free, checked on the server', async () => {
    const admin = await userClient(app, 'admin', 'admin1');
    const teacher = await userClient(app, 'teacher', 'teacher1');
    const student = await userClient(app, 'student', 'student1');
    expect(await hasPremium(admin.user.id)).toBe(true);
    expect(await hasPremium(teacher.user.id)).toBe(true);
    expect(await hasPremium(student.user.id)).toBe(false);
  });
});

describe('from the website to the Premium bot', () => {
  it('needs the Telegram linked through the account bot; the one-time link works once and only for that Telegram', async () => {
    await saveBotProfile('premium', 'test_only_premium_bot');
    const plain = await userClient(app, 'student', 'student0');
    const notLinked = await plain.client.post('/api/me/premium/bot-link', {});
    expect([notLinked.statusCode, json(notLinked).error.code]).toEqual([409, 'telegram_not_linked']);
    const teacher = await linked('teacher', 'teacher1');
    expect((await teacher.client.post('/api/me/premium/bot-link', {})).statusCode).toBe(403);

    const s = await linked('student', 'student1');
    const link = json(await s.client.post('/api/me/premium/bot-link', { planId: '1y' }));
    expect(link.deepLink).toMatch(/^https:\/\/t\.me\/test_only_premium_bot\?start=p_[A-Za-z0-9_-]{32}$/);
    const token = link.payload.slice(2);
    // Opened from another Telegram account: refused.
    const other = await linked('parent', 'parent9');
    expect(await premiumBotUser(other.tg, token)).toEqual({ ok: false, reason: 'link_other_telegram' });
    const again = json(await s.client.post('/api/me/premium/bot-link', { planId: '1y' })).payload.slice(2);
    expect(await premiumBotUser(s.tg, again)).toMatchObject({ ok: true, user: { id: s.user.id }, planId: '1y' });
    expect(await premiumBotUser(s.tg, again)).toEqual({ ok: false, reason: 'link_invalid' });
    // Without a link the linked Telegram ID alone identifies the person; an unknown one is not.
    expect(await premiumBotUser(s.tg)).toMatchObject({ ok: true, user: { id: s.user.id } });
    expect(await premiumBotUser(123_456)).toEqual({ ok: false, reason: 'not_linked' });
  });
});

describe('an order in the Premium bot', () => {
  it('order → card → receipt → administrator approves once: Premium starts; statuses are the same everywhere', async () => {
    const admin = await adminWithCard();
    const s = await linked('student', 'student1');
    const o = await createBotOrder(s.who, s.tg, '1y');
    expect(o).toMatchObject({ number: 5001, amountText: expect.stringMatching(/^240\s000 so‘m$/), plan: { id: '1y', months: 12 }, card: { number: '8600 1234 1234 1234', holder: 'TEST ONLY' } });
    let [row] = await db.select().from(paymentRequests);
    expect(row).toMatchObject({ status: 'waiting_for_receipt', source: 'bot', telegramUserId: s.tg, amountTiyin: 24_000_000 });
    // The website shows the order — never the card.
    let mine = json(await s.client.get('/api/me/payment-requests'));
    expect(mine.requests[0]).toMatchObject({ number: 5001, statusCode: 'WAITING_FOR_RECEIPT', statusLabel: 'Chek kutilmoqda' });
    expect(JSON.stringify(mine)).not.toContain(CARD.slice(4, 12));
    expect((await approvePaymentRequest(admin.user.id, o.id).catch((e: Error) => e)) as Error).toHaveProperty('message', 'Bu buyurtmaga hali chek yuborilmagan');

    const owner = await ownerClient(app);
    const after = await submitBotReceipt(s.who, { buffer: TEST_PDF, originalName: 'chek.pdf' });
    expect(after).toMatchObject({ statusCode: 'RECEIPT_SUBMITTED', statusLabel: 'Chek yuborildi', receipt: { mime: 'application/pdf' } });
    // The platform owner is told (a platform notice); the school's director is not — they no longer decide.
    expect(await asPlatform(() => db.select({ k: notifications.kind }).from(notifications).where(eq(notifications.userId, owner.user.id)))).toEqual([{ k: 'payment_request.new' }]);
    expect(await db.select({ k: notifications.kind }).from(notifications).where(eq(notifications.userId, admin.user.id))).toEqual([]);
    // A second receipt for the same order is refused.
    await expect(submitBotReceipt(s.who, { buffer: TEST_JPEG, originalName: 'chek.jpg' })).rejects.toThrow(/Ochiq buyurtma yo‘q/);

    await approvePaymentRequest(admin.user.id, o.id);
    await expect(approvePaymentRequest(admin.user.id, o.id)).rejects.toThrow(/allaqachon ko‘rib chiqilgan/);
    expect(await hasPremium(s.user.id)).toBe(true);
    expect(await db.select().from(payments)).toHaveLength(1);
    expect(await db.select().from(subscriptions)).toHaveLength(1);
    [row] = await db.select().from(paymentRequests);
    expect(row!.status).toBe('approved');
    mine = json(await s.client.get('/api/me/payment-requests'));
    expect(mine.status).toMatchObject({ active: true, plan: { id: '1y' } });
    expect(mine.requests[0]).toMatchObject({ statusCode: 'APPROVED', statusLabel: 'Tasdiqlandi' });
    // The payer is told in the Premium bot.
    const out = await db.select().from(telegramOutbox).where(eq(telegramOutbox.bot, 'premium'));
    expect(out.map((r) => [r.chatId, r.text.split('\n')[0]])).toEqual([[s.tg, '✅ <b>To‘lov tasdiqlandi.</b>']]);
    const actions = (await db.select({ a: auditLogs.action }).from(auditLogs)).map((r) => r.a);
    expect(actions).toEqual(expect.arrayContaining(['payment_request.create', 'payment_request.receipt', 'payment_request.approve']));
  });

  it('the owner gives a card transfer back: Premium ends at once and the payer is told; once, only approved orders, only the owner', async () => {
    const admin = await adminWithCard();
    const owner = await ownerClient(app);
    const s = await linked('student', 'student1');
    const o = await buyPremium(admin.user.id, s.who, s.tg, '1m');
    expect(await hasPremium(s.user.id)).toBe(true);
    const url = `/api/platform/payment-requests/${o.id}/refund`;
    // Only the platform owner: the school's director and the payer are refused; a reason is required.
    expect((await admin.client.post(url, { note: 'Xato to‘lov' })).statusCode).toBe(403);
    expect((await s.client.post(url, { note: 'Xato to‘lov' })).statusCode).toBe(403);
    expect((await owner.client.post(url, { note: ' ' })).statusCode).toBe(400);
    expect((await owner.client.post(url, { note: 'Ikki marta to‘langan' })).statusCode).toBe(200);
    expect(await hasPremium(s.user.id)).toBe(false);
    expect(await db.select({ status: payments.status, reason: payments.cancelReason }).from(payments)).toEqual([{ status: 'refunded', reason: 'Ikki marta to‘langan' }]);
    expect((await db.select().from(subscriptions))[0]!.cancelledAt).not.toBeNull();
    // «Pul qaytarilgan» for the payer and in the owner's list (the order itself stays approved).
    const mine = json(await s.client.get('/api/me/payment-requests'));
    expect(mine.status.active).toBe(false);
    expect(mine.requests[0]).toMatchObject({ status: 'approved', refunded: true, statusLabel: 'Pul qaytarilgan' });
    const list = json(await owner.client.get('/api/platform/payment-requests?status=approved'));
    expect(list.items.map((r: { id: string; refunded: boolean }) => [r.id, r.refunded])).toEqual([[o.id, true]]);
    // Told on the website and by the Premium bot; in the Premium history and the audit log — as the owner's doing.
    expect((await db.select({ k: notifications.kind }).from(notifications).where(eq(notifications.userId, s.user.id))).map((n) => n.k)).toContain('premium.refunded');
    const out = await db.select().from(telegramOutbox).where(eq(telegramOutbox.bot, 'premium'));
    expect(out.map((r) => [r.chatId, r.text.split('\n')[0]])).toContainEqual([s.tg, '↩️ <b>To‘lov qaytarildi.</b>']);
    const [ev] = await db.select().from(premiumEvents).where(eq(premiumEvents.action, 'REFUNDED'));
    expect(ev).toMatchObject({ userId: s.user.id, actorId: owner.user.id, paymentRequestId: o.id, paid: true, newUntil: null, reason: 'Ikki marta to‘langan' });
    expect(ev!.prevUntil).not.toBeNull();
    const audits = await db
      .select({ a: auditLogs.action, actor: auditLogs.actorId })
      .from(auditLogs)
      .where(inArray(auditLogs.action, ['payment.refunded', 'payment_request.refund']));
    expect(audits).toHaveLength(2);
    expect(audits.every((r) => r.actor === owner.user.id)).toBe(true);
    // Only once; an order that was not approved cannot be given back.
    expect(json(await owner.client.post(url, { note: 'Yana bir bor' }))).toMatchObject({ error: { code: 'already_refunded' } });
    const p = await linked('parent', 'parent1');
    const open = await createBotOrder(p.who, p.tg, '1m');
    expect(json(await owner.client.post(`/api/platform/payment-requests/${open.id}/refund`, { note: 'Xato to‘lov' }))).toMatchObject({ error: { code: 'not_approved' } });
  });

  it('a new plan replaces an order without a receipt; an order under review blocks a new one; rejection needs a reason', async () => {
    const admin = await adminWithCard();
    const s = await linked('parent', 'parent1');
    const first = await createBotOrder(s.who, s.tg, '1m');
    const second = await createBotOrder(s.who, s.tg, '2m');
    const statuses = Object.fromEntries((await db.select().from(paymentRequests)).map((r) => [r.id, r.status]));
    expect(statuses).toEqual({ [first.id]: 'cancelled', [second.id]: 'waiting_for_receipt' });
    await submitBotReceipt(s.who, { buffer: TEST_JPEG, originalName: 'chek.jpg' });
    await expect(createBotOrder(s.who, s.tg, '3y')).rejects.toThrow(/tekshirilmoqda/);
    await expect(rejectPaymentRequest(admin.user.id, second.id, ' ')).rejects.toThrow(/sababini/);
    await rejectPaymentRequest(admin.user.id, second.id, 'Summa kartaga tushmagan');
    const [r] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, second.id));
    expect(r).toMatchObject({ status: 'rejected', reviewNote: 'Summa kartaga tushmagan' });
    expect(await hasPremium(s.user.id)).toBe(false);
    const out = await db.select().from(telegramOutbox).where(eq(telegramOutbox.bot, 'premium'));
    expect(out[0]!.text).toContain('Summa kartaga tushmagan');
    // After a rejection a new order can be made.
    expect((await createBotOrder(s.who, s.tg, '1m')).number).toBeGreaterThan(second.number!);
  });

  it('only students and parents buy; a card must be set up; unknown files are refused', async () => {
    const admin = await userClient(app, 'admin', 'admin1');
    const s = await linked('student', 'student1');
    await expect(createBotOrder(s.who, s.tg, '1m')).rejects.toThrow(/Karta orqali to‘lov hozircha yoqilmagan/);
    await updateManualPaymentSettings(admin.user.id, { enabled: true, cardNumber: CARD });
    const t = await linked('teacher', 'teacher1');
    await expect(createBotOrder(t.who, t.tg, '1m')).rejects.toThrow(/o‘quvchi va ota-ona uchun/);
    await createBotOrder(s.who, s.tg, '1m');
    await expect(submitBotReceipt(s.who, { buffer: Buffer.from('MZ not a receipt'), originalName: 'chek.exe' })).rejects.toThrow();
    const [r] = await db.select().from(paymentRequests);
    expect(r!.status).toBe('waiting_for_receipt');
  });

  it('an order left without a receipt expires (EXPIRED) and the person is told', async () => {
    await adminWithCard();
    const s = await linked('student', 'student1');
    const o = await createBotOrder(s.who, s.tg, '1m');
    expect(await expireStalePaymentRequests()).toBe(0);
    await db.update(paymentRequests).set({ expiresAt: new Date(Date.now() - 1000) });
    expect(await expireStalePaymentRequests()).toBe(1);
    const [r] = await db.select().from(paymentRequests);
    expect([r!.status, statusCode(r!.status)]).toEqual(['expired', 'EXPIRED']);
    expect((await db.select().from(telegramOutbox))[0]!.text).toContain(`№${o.number}`);
    await expect(submitBotReceipt(s.who, { buffer: TEST_JPEG, originalName: 'chek.jpg' })).rejects.toThrow(/Ochiq buyurtma yo‘q/);
  });
});

describe('who decides on payments in the Premium bot', () => {
  it('only the platform owner in the owner chat — not a school administrator (2026-12-15), nobody else', async () => {
    const admin = await linked('admin', 'admin1');
    const teacher = await linked('teacher', 'teacher1');
    // A school's director with linked Telegram no longer decides on Premium payments.
    expect(await premiumApprover(admin.tg, admin.tg, OWNER_CHAT)).toBeNull();
    expect(await premiumApprover(teacher.tg, teacher.tg, OWNER_CHAT)).toBeNull();
    expect(await premiumApprover(555, 555, OWNER_CHAT)).toBeNull();
    // The platform owner comes from its settings and belongs to no school (its Telegram link neither).
    const owner = await applyPlatformOwner({ login: 'platforma', password: 'TestOnly-Owner-2026', fullName: 'Platforma egasi' });
    if (owner.status !== 'created') throw new Error(owner.status);
    await asPlatform(() => db.insert(telegramAccounts).values({ schoolId: null, userId: owner.userId, bot: 'super_admin', telegramUserId: 9_100_001, chatId: OWNER_CHAT }));
    expect(await premiumApprover(9_100_001, OWNER_CHAT, OWNER_CHAT)).toMatchObject({ role: 'super_admin' });
    // The owner's account outside the owner chat decides nothing.
    expect(await premiumApprover(9_100_001, 9_100_001, OWNER_CHAT)).toBeNull();
    // A new receipt is announced only in the owner chat (no owner chat configured: nowhere).
    expect(await approverChats(OWNER_CHAT)).toEqual([OWNER_CHAT]);
    expect(await approverChats(null)).toEqual([]);
    // A deactivated owner loses it at once.
    await asPlatform(() => db.update(users).set({ isActive: false }).where(eq(users.id, owner.userId)));
    expect(await premiumApprover(9_100_001, OWNER_CHAT, OWNER_CHAT)).toBeNull();
  });

  it('the website shows the platform owner only the last 4 digits of the card; schools cannot see or change it', async () => {
    await adminWithCard();
    const admin = await ownerClient(app);
    const s = json(await admin.client.get('/api/platform/payment-settings'));
    expect(s).toMatchObject({ enabled: true, cardNumberSet: true, cardLast4: '1234', cardHolder: 'TEST ONLY' });
    expect(JSON.stringify(s)).not.toContain(CARD);
    // Saving without a card number keeps the saved card; the answer is masked too.
    const saved = await admin.client.req('PUT', '/api/platform/payment-settings', { enabled: true, cardHolder: 'TEST ONLY 2' });
    expect(saved.statusCode).toBe(200);
    expect(json(saved)).toMatchObject({ cardNumberSet: true, cardLast4: '1234' });
    expect(saved.body).not.toContain(CARD.replace(/\s/g, '').slice(0, 12));
    expect(json(await admin.client.get('/api/platform/payment-settings'))).toMatchObject({ cardLast4: '1234', cardHolder: 'TEST ONLY 2' });
    const student = await userClient(app, 'student', 'student1');
    const director = await userClient(app, 'admin', 'admin2');
    for (const c of [student.client, director.client]) {
      expect((await c.get('/api/platform/payment-settings')).statusCode).toBe(403);
      expect((await c.put('/api/platform/payment-settings', { enabled: false })).statusCode).toBe(403);
    }
    // The old school-level route is gone.
    expect((await director.client.get('/api/admin/payment-settings')).statusCode).toBe(404);
  });
});

describe('premium periods', () => {
  it('ends by itself; warns 3 days and 1 day before (once) and says when it ended; a following period stops the warning', async () => {
    const admin = await adminWithCard();
    const s = await linked('student', 'student1');
    await buyPremium(admin.user.id, s.who, s.tg);
    // TEST-ONLY: the period ends in 2 days.
    await db.execute(sql`update subscriptions set starts_at = now() - interval '28 days', ends_at = now() + interval '2 days' where user_id = ${s.user.id}`);
    expect(await sendSubscriptionReminders()).toBe(1);
    expect(await sendSubscriptionReminders()).toBe(0);
    await db.execute(sql`update subscriptions set ends_at = now() + interval '20 hours' where user_id = ${s.user.id}`);
    expect(await sendSubscriptionReminders()).toBe(1);
    await db.execute(sql`update subscriptions set ends_at = now() - interval '1 minute' where user_id = ${s.user.id}`);
    expect(await hasPremium(s.user.id)).toBe(false);
    expect(json(await s.client.get('/api/me/subscription')).premium).toMatchObject({ active: false, daysLeft: 0 });
    expect(await sendSubscriptionReminders()).toBe(1);
    const kinds = (await db.select().from(notifications).where(eq(notifications.userId, s.user.id))).map((n) => `${n.kind}:${n.title}`);
    expect(kinds.sort()).toEqual(
      ['premium.ended:Premium muddati tugadi', 'premium.ending:Premium 3 kundan so‘ng tugaydi', 'premium.ending:Premium ertaga tugaydi', 'premium.paid:Premium faollashtirildi'].sort(),
    );

    // Someone who already bought the next period gets no warning; periods stack.
    const other = await linked('parent', 'parent2');
    await buyPremium(admin.user.id, other.who, other.tg);
    await buyPremium(admin.user.id, other.who, other.tg);
    const subs = await db.select().from(subscriptions).where(eq(subscriptions.userId, other.user.id));
    expect(subs).toHaveLength(2);
    await db.execute(sql`update subscriptions set starts_at = starts_at - interval '28 days', ends_at = ends_at - interval '28 days' where user_id = ${other.user.id}`);
    expect(await sendSubscriptionReminders()).toBe(0);
  });
});

describe('history: the last 3 days free, up to 3 months with Premium', () => {
  async function school() {
    const admin = await adminWithCard();
    const cls = json(await admin.client.post('/api/admin/classes', { name: '7-a', gradeLevel: 7 })).item;
    const subj = json(await admin.client.post('/api/admin/subjects', { name: 'Matematika' })).item;
    const teacher = await userClient(app, 'teacher', 'teacher1');
    const student = await linked('student', 'student1', { classId: cls.id });
    const ta = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id })).item;
    const today = schoolToday();
    for (const [day, value] of [
      [today, 5],
      [addDays(today, -2), 4],
      [addDays(today, -3), 3],
      [addDays(today, -10), 2],
      [addDays(addMonths(today, -1), -5), 5],
      [addDays(addMonths(today, -2), -5), 4],
      [addDays(addMonths(today, -3), -5), 3],
    ] as const) {
      const g = await teacher.client.post('/api/teacher/grades', { assignmentId: ta.id, gradedOn: day, entries: [{ studentId: student.user.id, value }] });
      expect(g.statusCode, g.body).toBe(201);
    }
    return { admin, teacher, student, today };
  }
  const values = (o: { grades: { value: number }[] }) => o.grades.map((g) => g.value);

  it('without Premium: the last 3 days; longer periods explain that they are a Premium feature; nothing is deleted', async () => {
    const { student, teacher } = await school();
    expect(values(json(await student.client.get('/api/me/overview')))).toEqual([5, 4]);
    const more = await student.client.get('/api/me/overview?period=3m');
    expect([more.statusCode, json(more).error.code]).toEqual([402, 'premium_required']);
    expect(values(json(await teacher.client.get(`/api/students/${student.user.id}/overview`)))).toEqual([5, 4, 3, 2, 5, 4, 3]);
  });

  it('with Premium (approved in the bot): 3 months; the viewer’s own Premium decides', async () => {
    const { student, admin, today } = await school();
    await buyPremium(admin.user.id, student.who, student.tg);
    const full = json(await student.client.get('/api/me/overview'));
    expect(values(full)).toEqual([5, 4, 3, 2, 5, 4]);
    expect(full.history).toMatchObject({ key: '3m', premium: true, from: addMonths(today, -3) });
    const parent = await userClient(app, 'parent', 'parent1');
    await markVerified(parent.user.id);
    const code = json(await admin.client.post(`/api/admin/students/${student.user.id}/parent-code`)).code;
    expect((await parent.client.post('/api/parent/link', { code })).statusCode).toBe(200);
    expect(values(json(await parent.client.get(`/api/students/${student.user.id}/overview`)))).toEqual([5, 4]);
  });
});

describe('the platform owner: tariffs, payments, subscriptions', () => {
  it('edits a tariff (audited); sees payments and subscriptions; cannot mark anything paid by hand', async () => {
    const school = await adminWithCard();
    const admin = await ownerClient(app);
    const s = await linked('student', 'student1');
    // A school's director has none of this any more.
    for (const url of ['/api/platform/plans', '/api/platform/payments', '/api/platform/subscriptions', '/api/platform/integrations']) expect((await school.client.get(url)).statusCode, url).toBe(403);
    const changed = await admin.client.patch('/api/platform/plans/1m', { priceSom: 30_000 });
    expect(json(changed).plan).toMatchObject({ id: '1m', priceSom: 30_000 });
    expect((await admin.client.patch('/api/platform/plans/1m', { priceSom: 10 })).statusCode).toBe(400);
    expect((await s.client.patch('/api/platform/plans/1m', { priceSom: 1 })).statusCode).toBe(403);
    const [log] = await asPlatform(() => db.select().from(auditLogs).where(eq(auditLogs.action, 'plan.update')));
    expect(log?.meta).toEqual({ from: 25_000, to: 30_000 });
    const o = await buyPremium(admin.user.id, s.who, s.tg, '1m');
    expect(o.amountText).toMatch(/^30\s000 so‘m$/);
    const list = json(await admin.client.get('/api/platform/payments?status=paid'));
    expect(list.items).toEqual([expect.objectContaining({ userLogin: 'student1', status: 'paid', amountSom: 30_000 })]);
    expect(json(await admin.client.get('/api/platform/subscriptions?active=true'))).toMatchObject({ total: 1, activeUsers: 1 });
    await admin.client.patch('/api/platform/plans/2m', { isActive: false });
    expect(json(await s.client.get('/api/plans')).items.map((p: { id: string }) => p.id)).toEqual(['1m', '1y', '3y']);
    await expect(createBotOrder(s.who, s.tg, '2m')).rejects.toThrow(/Tarif topilmadi/);
    for (const [method, url] of [
      ['POST', `/api/platform/payments/${o.id}`],
      ['PATCH', `/api/platform/payments/${o.id}`],
      ['POST', `/api/platform/payments/${o.id}/paid`],
      ['POST', '/api/platform/subscriptions'],
    ] as const) {
      expect((await admin.client.req(method, url, {})).statusCode, `${method} ${url}`).toBe(404);
    }
    // Integrations: the two bots and SMS (account verification); nothing about payment gateways.
    const integ = json(await admin.client.get('/api/platform/integrations'));
    expect(Object.keys(integ)).toEqual(['bots', 'sms']);
    expect(JSON.stringify(integ)).not.toMatch(/\bpayme\b|\bclick\b|uzcard|humo|merchant/i);
    // No bot process has reported yet: nothing pretends to run.
    expect(integ.bots).toEqual({ account: { username: null, startedAt: null, state: 'unknown' }, premium: { username: null, startedAt: null, state: 'unknown' } });
    await saveBotProfile('premium', 'test_only_premium_bot');
    const after = json(await admin.client.get('/api/platform/integrations'));
    // Its username is known (it once started), but without a heartbeat it is "stopped", not "running".
    expect(after.bots.premium).toMatchObject({ username: 'test_only_premium_bot', state: 'stopped' });
    // An account bot whose name was forgotten (it had been the Premium bot's own token): not running, no start time.
    await saveBotProfile('account', null);
    expect(json(await admin.client.get('/api/platform/integrations')).bots.account).toEqual({ username: null, startedAt: null, state: 'unknown' });
    await saveBotProfile('account', 'test_only_cod_bot');
    expect(json(await admin.client.get('/api/platform/integrations')).bots.account).toMatchObject({ username: 'test_only_cod_bot', state: 'stopped' });
  });
});
