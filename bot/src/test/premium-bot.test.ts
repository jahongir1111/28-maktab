import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Update, UserFromGetMe } from 'grammy/types';
import { eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { paymentRequests, telegramIdentities, users } from '@m28/core/db/schema.js';
import { updateManualPaymentSettings } from '@m28/core/services/payment-requests.js';
import { hasPremium } from '@m28/core/services/subscriptions.js';
import { resetData } from '@m28/core/testing/db.js';
import { TEST_JPEG } from '@m28/core/testing/fixtures.js';
import { env } from '../config.js';
import { flushOutbox } from '../outbox.js';
import { buildPlatformBot } from '../platform-bot.js';
import { FakeTelegram } from './fake-telegram.js';
import { account } from './school.js';

/**
 * The Premium bot (@super_adminuz_bot): a person buys Premium, an administrator decides — real handlers,
 * real database, the local stand-in for api.telegram.org. TEST-ONLY token, card, Telegram ids, files.
 */
const tg = new FakeTelegram();
const TOKEN = '7400:TEST-premium';
const OWNER_CHAT = 9_401;
const STU = 7_401;
const PAR = 7_402;
const ADMIN = 7_403;
const TEACHER = 7_404;
const STRANGER = 7_405;
let mark = 0;
let savedChat: string | undefined;

beforeAll(async () => {
  await tg.start();
  tg.registerBot(TOKEN, { id: 7400, username: 'test_only_premium_bot', first_name: 'Premium' });
  savedChat = env.TELEGRAM_ADMIN_CHAT_ID;
});
afterAll(async () => {
  env.TELEGRAM_ADMIN_CHAT_ID = savedChat;
  await tg.close();
  await pool.end();
});
beforeEach(async () => {
  env.TELEGRAM_ADMIN_CHAT_ID = String(OWNER_CHAT);
  await resetData();
  mark = tg.mark();
  tg.clearCallbacks();
});
afterEach(() => {
  const rejected = tg.since(mark).filter((c) => c.error && !c.forced);
  expect(rejected.map((c) => `${c.method}: ${c.error}`)).toEqual([]);
  expect(tg.unansweredCallbacks()).toEqual([]);
});

function premiumBot() {
  const bot = buildPlatformBot(TOKEN, { apiRoot: tg.apiRoot });
  bot.botInfo = {
    id: 7400,
    is_bot: true,
    first_name: 'Premium',
    username: 'test_only_premium_bot',
    can_join_groups: true,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
  } as UserFromGetMe;
  const send = (u: unknown) => bot.handleUpdate(u as Update);
  const calls = (chat: number, methods = ['sendMessage', 'editMessageText', 'sendPhoto', 'sendDocument']) =>
    tg.since(mark, TOKEN, methods).filter((c) => !c.error && Number(c.payload.chat_id) === chat);
  return {
    bot,
    say: (user: number, text: string) => send(tg.textUpdate(user, text)),
    photo: (user: number, data: Buffer) => send(tg.photoUpdate(user, data)),
    doc: (user: number, data: Buffer, name: string, mime: string) => send(tg.documentUpdate(user, data, name, mime)),
    tap: async (user: number, button: string | RegExp) => {
      const b = tg.findButton(TOKEN, user, button);
      if (!b) throw new Error(`No button «${button}». Visible: ${tg.buttons(TOKEN, user).join(' | ')}`);
      await send(tg.callbackUpdate(user, b.data, b.messageId));
    },
    forge: (user: number, data: string) => send(tg.callbackUpdate(user, data)),
    out: (chat: number) => calls(chat).map((c) => String(c.payload.text ?? c.payload.caption ?? '')),
    last: (chat: number) => {
      const all = calls(chat).map((c) => String(c.payload.text ?? c.payload.caption ?? ''));
      return all.at(-1) ?? '';
    },
    sent: calls,
    toasts: () =>
      tg
        .since(mark, TOKEN, ['answerCallbackQuery'])
        .filter((c) => !c.error)
        .map((c) => String(c.payload.text ?? '')),
  };
}

async function linkedAccount(role: 'student' | 'parent' | 'admin' | 'teacher', login: string, telegramId: number) {
  const a = await account(role, login, { fullName: `Test ${login}` });
  await db.insert(telegramIdentities).values({ userId: a.user.id, telegramUserId: telegramId, chatId: telegramId });
  await db.update(users).set({ telegramVerifiedAt: new Date() }).where(eq(users.id, a.user.id));
  return a;
}

describe('Premium bot', () => {
  it('plan → order with the card → receipt → administrator approves after a second «Ha» → Premium on, the payer told', async () => {
    const p = premiumBot();
    const admin = await linkedAccount('admin', 'admin1', ADMIN);
    await updateManualPaymentSettings(admin.user.id, { enabled: true, cardNumber: '8600 1234 5678 9012', cardHolder: 'TEST-ONLY MAKTAB' });
    const student = await linkedAccount('student', 'student1', STU);

    await p.say(STU, '/start');
    const home = p
      .sent(STU)
      .map((c) => String(c.payload.text ?? ''))
      .join('\n');
    expect(home).toContain('Hozir Premium yo‘q');
    // The person's internal ID — what they tell the administration about Premium.
    expect(home).toContain(`Sizning ID raqamingiz: <code>${student.user.id}</code>`);
    // «Premium obuna olish» → «Necha muddatga obuna olmoqchisiz?» with the four tariffs.
    await p.tap(STU, '💎 Premium obuna olish');
    expect(p.last(STU)).toContain('Necha muddatga obuna olmoqchisiz?');
    expect(p.last(STU).replace(/\s/g, ' ')).toContain('3 yil — <b>600 000 so‘m</b>');
    expect(tg.buttons(TOKEN, STU).map((b) => b.replace(/\s/g, ' '))).toEqual(
      expect.arrayContaining(['💎 1 oy — 25 000 so‘m', '💎 2 oy — 45 000 so‘m', '💎 1 yil — 240 000 so‘m', '💎 3 yil — 600 000 so‘m', '📄 Buyurtmalarim']),
    );
    await p.tap(STU, /1 oy/);
    const order = p.last(STU);
    expect(order).toMatch(/Buyurtma №\d+/);
    expect(order).toContain('<code>8600 1234 5678 9012</code>');
    expect(order).toContain('Chek yuborilishi to‘lov tasdiqlangani emas');
    expect(order).toContain('PIN-kodi, CVV yoki SMS kodni hech kimga bermang');
    expect(await hasPremium(student.user.id)).toBe(false);

    await p.photo(STU, TEST_JPEG);
    expect(p.last(STU)).toContain('Chek qabul qilindi');
    // The administrator gets the receipt, protected from forwarding, with the decision buttons.
    const [toAdmin] = p.sent(ADMIN, ['sendPhoto']);
    expect(toAdmin?.payload.protect_content).toBe(true);
    expect(String(toAdmin?.payload.caption)).toContain('Test student1');
    // …and so does the platform owner's chat.
    expect(p.sent(OWNER_CHAT, ['sendPhoto'])).toHaveLength(1);
    expect(await hasPremium(student.user.id)).toBe(false);

    await p.tap(ADMIN, '✅ To‘lovni tasdiqlash');
    expect(p.last(ADMIN)).toContain('Pul kartaga tushganini bankda tekshirdingizmi?');
    expect(await hasPremium(student.user.id)).toBe(false);
    await p.tap(ADMIN, 'Ha, tasdiqlayman');
    expect(p.last(ADMIN)).toContain('tasdiqlandi');
    expect(await hasPremium(student.user.id)).toBe(true);
    const [row] = await db.select().from(paymentRequests);
    expect(row!.status).toBe('approved');

    // The payer is told through this bot.
    expect(await flushOutbox('premium', p.bot.api)).toBe(1);
    expect(p.last(STU)).toContain('To‘lov tasdiqlandi');
    // Pressing «Ha» again changes nothing.
    await p.forge(ADMIN, `pp:OK:${row!.id}`);
    expect(p.toasts().at(-1)).toContain('allaqachon ko‘rib chiqilgan');
  });

  it('rejection needs a reason, which the payer gets; only administrators may decide', async () => {
    const p = premiumBot();
    const admin = await linkedAccount('admin', 'admin1', ADMIN);
    await updateManualPaymentSettings(admin.user.id, { enabled: true, cardNumber: '8600123456789012' });
    await linkedAccount('parent', 'parent1', PAR);
    await linkedAccount('teacher', 'teacher1', TEACHER);
    await p.say(PAR, '/start');
    await p.tap(PAR, '💎 Premium obuna olish');
    await p.tap(PAR, /2 oy/);
    await p.doc(PAR, TEST_JPEG, 'chek.jpg', 'image/jpeg');
    const [row] = await db.select().from(paymentRequests);
    expect(row!.status).toBe('receipt_submitted');

    // A teacher (or the payer) cannot decide, whatever they send.
    await p.forge(TEACHER, `pp:OK:${row!.id}`);
    await p.forge(PAR, `pp:OK:${row!.id}`);
    expect(p.toasts().filter((t) => t.startsWith('Ruxsat yo‘q'))).toHaveLength(2);

    await p.tap(ADMIN, '❌ Rad etish');
    expect(p.last(ADMIN)).toContain('Rad etish sababini yozing');
    await p.say(ADMIN, 'ok');
    expect(p.last(ADMIN)).toContain('kamida 3 belgi');
    await p.say(ADMIN, 'Summa kartaga tushmagan');
    expect(p.last(ADMIN)).toContain('rad etildi');
    const [rejected] = await db.select().from(paymentRequests);
    expect(rejected).toMatchObject({ status: 'rejected', reviewNote: 'Summa kartaga tushmagan' });
    await flushOutbox('premium', p.bot.api);
    expect(p.last(PAR)).toContain('Summa kartaga tushmagan');
  });

  it('refuses unlinked Telegram accounts and files that are not JPG/PNG/PDF; staff are told Premium is free', async () => {
    const p = premiumBot();
    const admin = await linkedAccount('admin', 'admin1', ADMIN);
    await updateManualPaymentSettings(admin.user.id, { enabled: true, cardNumber: '8600123456789012' });
    await p.say(STRANGER, '/start');
    expect(p.last(STRANGER)).toContain('Telegram akkauntingizni 28-Global maktab akkauntingizga');
    await p.say(STRANGER, `/start p_${randomUUID().replace(/-/g, '')}`);
    expect(p.last(STRANGER)).toContain('Havola eskirgan');
    await linkedAccount('student', 'student1', STU);
    await p.say(STU, '/start');
    // The reply keyboard's «Premium obuna olish» (typed text) opens the tariffs too.
    await p.say(STU, '💎 Premium obuna olish');
    expect(p.last(STU)).toContain('Necha muddatga obuna olmoqchisiz?');
    await p.tap(STU, /1 oy/);
    await p.doc(STU, Buffer.from('MZ TEST-ONLY'), 'chek.exe', 'application/octet-stream');
    expect(p.last(STU)).toContain('Faqat JPG, JPEG, PNG yoki PDF');
    await p.say(ADMIN, '/start');
    expect(p.last(ADMIN)).toContain('Premium sizga bepul');
    await linkedAccount('teacher', 'teacher1', TEACHER);
    await p.say(TEACHER, '/start');
    expect(p.last(TEACHER)).toContain('bepul');
  });
});
