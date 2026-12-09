import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Update, UserFromGetMe } from 'grammy/types';
import { and, eq } from 'drizzle-orm';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { premiumEvents, subscriptionPlans, subscriptions, telegramIdentities, telegramOutbox, users } from '@m28/core/db/schema.js';
import { issueTelegramCode } from '@m28/core/services/linking.js';
import { approvePaymentRequest, createBotOrder, manualPaymentSettings, submitBotReceipt, updateManualPaymentSettings } from '@m28/core/services/payment-requests.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { premiumStatus, hasPremium } from '@m28/core/services/subscriptions.js';
import { resetData } from '@m28/core/testing/db.js';
import { TEST_JPEG } from '@m28/core/testing/fixtures.js';
import { env } from '../config.js';
import { flushOutbox } from '../outbox.js';
import { buildPlatformBot } from '../platform-bot.js';
import { resetPremiumAdminForTests } from '../premium-admin-bot.js';
import { setPlatformSender } from '../registry.js';
import { FakeTelegram } from './fake-telegram.js';
import { account } from './school.js';

/**
 * @super_adminuz_bot — the Super Admin panel: a person found by internal ID or Telegram ID (never a
 * username), free Premium, extending, changing the end, cancelling with a reason, history, audit, lists,
 * tariff prices and the card; only the linked platform owner in the configured chat; one confirmation,
 * one change. Real handlers and database, the local stand-in for api.telegram.org. TEST-ONLY ids.
 */
const tg = new FakeTelegram();
const TOKEN = '7600:TEST-superadmin';
const OWNER_CHAT = 9_601; // private chat: chat id = Telegram user id
const OUTSIDER = 9_602;
const STU_TG = 7_610_001;
const PAR_TG = 7_610_002;
let mark = 0;
let savedChat: string | undefined;

beforeAll(async () => {
  await tg.start();
  tg.registerBot(TOKEN, { id: 7600, username: 'test_only_superadmin_bot', first_name: 'Super Admin' });
  savedChat = env.TELEGRAM_ADMIN_CHAT_ID;
});
afterAll(async () => {
  env.TELEGRAM_ADMIN_CHAT_ID = savedChat;
  setPlatformSender(null);
  await tg.close();
  await pool.end();
});
beforeEach(async () => {
  env.TELEGRAM_ADMIN_CHAT_ID = String(OWNER_CHAT);
  await resetData();
  resetPremiumAdminForTests();
  mark = tg.mark();
  tg.clearCallbacks();
});
afterEach(() => {
  const rejected = tg.since(mark).filter((c) => c.error && !c.forced);
  expect(rejected.map((c) => `${c.method}: ${c.error}`)).toEqual([]);
  expect(tg.unansweredCallbacks()).toEqual([]);
});

function superBot() {
  const bot = buildPlatformBot(TOKEN, { apiRoot: tg.apiRoot });
  bot.botInfo = {
    id: 7600,
    is_bot: true,
    first_name: 'Super Admin',
    username: 'test_only_superadmin_bot',
    can_join_groups: true,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
  } as UserFromGetMe;
  const send = (u: unknown) => bot.handleUpdate(u as Update);
  const calls = (chat: number) => tg.since(mark, TOKEN, ['sendMessage', 'editMessageText']).filter((c) => !c.error && Number(c.payload.chat_id) === chat);
  const out = (chat: number) => calls(chat).map((c) => String(c.payload.text ?? ''));
  return {
    bot,
    say: (user: number, text: string) => send(tg.textUpdate(user, text)),
    tap: async (user: number, button: string | RegExp) => {
      const b = tg.findButton(TOKEN, user, button);
      if (!b) throw new Error(`No button «${button}». Visible: ${tg.buttons(TOKEN, user).slice(0, 24).join(' | ')}`);
      await send(tg.callbackUpdate(user, b.data, b.messageId));
      return b;
    },
    press: (user: number, data: string, messageId?: number) => send(tg.callbackUpdate(user, data, messageId)),
    out,
    last: (chat: number) => out(chat).at(-1) ?? '',
    /** The buttons of the last message to this chat (not the whole history). */
    lastButtons: (chat: number) => ((calls(chat).at(-1)?.payload.reply_markup as { inline_keyboard?: { text: string }[][] } | undefined)?.inline_keyboard ?? []).flat().map((b) => b.text),
    toasts: () =>
      tg
        .since(mark, TOKEN, ['answerCallbackQuery'])
        .filter((c) => !c.error)
        .map((c) => String(c.payload.text ?? '')),
  };
}

async function linkedOwner(p: ReturnType<typeof superBot>) {
  const applied = await applyPlatformOwner({ login: 'platforma', password: 'TestOnly-Owner-2026', fullName: 'Platforma egasi' });
  if (applied.status !== 'created') throw new Error(`owner not created: ${applied.status}`);
  // The owner's things belong to no school: done in platform mode, as the owner's own website session does.
  const { code } = await asPlatform(() => issueTelegramCode(applied.userId, 'super_admin'));
  await p.say(OWNER_CHAT, `/start ${code}`);
  expect(p.last(OWNER_CHAT)).toContain('Ulandi');
  return applied.userId;
}

async function linkedPerson(role: 'student' | 'parent' | 'teacher', login: string, fullName: string, telegram?: number) {
  const a = await account(role, login, { fullName });
  if (telegram) await db.insert(telegramIdentities).values({ userId: a.user.id, telegramUserId: telegram, chatId: telegram, telegramUsername: `test_${login}` });
  return a.user;
}

/** Opens «🔎 ID orqali boshqarish», picks the action and sends the ID. */
async function openPerson(p: ReturnType<typeof superBot>, action: RegExp, id: string) {
  await p.say(OWNER_CHAT, '🔎 ID orqali boshqarish');
  await p.tap(OWNER_CHAT, action);
  expect(p.last(OWNER_CHAT)).toContain('ID raqamini');
  await p.say(OWNER_CHAT, id);
}

const tashkentDay = (ms: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(ms)).replace(/\//g, '.');

describe('Super Admin panel: Premium by ID', () => {
  it('find → card → Davom etish → length → reason → confirm; extend by Telegram ID; change; cancel; history; audit', async () => {
    const p = superBot();
    const ownerId = await linkedOwner(p);
    const stu = await linkedPerson('student', 'student1', 'Aliyev Vali', STU_TG);

    // The menu has every section of the panel.
    await p.say(OWNER_CHAT, '/menu');
    const kb = tg.since(mark, TOKEN, ['sendMessage']).at(-1)?.payload.reply_markup as { keyboard: { text: string }[][] };
    expect(kb.keyboard.flat().map((b) => b.text)).toEqual(
      expect.arrayContaining([
        '🔎 ID orqali boshqarish',
        '💎 Obunalar',
        '🗂 To‘lov arizalari',
        '📥 Kutilayotgan cheklar',
        '📊 Statistika',
        '🤖 Botlar holati',
        '🏷 Tariflar',
        '💳 Karta',
        '🧾 Audit tarixi',
      ]),
    );

    // 1) Free Premium, found by the internal ID; a username is refused first.
    await p.say(OWNER_CHAT, '🔎 ID orqali boshqarish');
    expect(tg.buttons(TOKEN, OWNER_CHAT)).toEqual(
      expect.arrayContaining(['🔎 ID orqali foydalanuvchini topish', '🎁 Premium berish', '➕ Uzaytirish', '✏️ Muddatni o‘zgartirish', '⛔️ Bekor qilish', '📜 Obuna tarixi', 'ℹ️ Ma’lumotlar']),
    );
    await p.tap(OWNER_CHAT, '🎁 Premium berish');
    await p.say(OWNER_CHAT, '@test_student1');
    expect(p.last(OWNER_CHAT)).toContain('username o‘zgarishi mumkin');
    await p.say(OWNER_CHAT, stu.id);
    const card = p.last(OWNER_CHAT);
    for (const line of [
      '👤 <b>Aliyev Vali</b>',
      `Ichki ID: <code>${stu.id}</code>`,
      `Telegram ID: <code>${STU_TG}</code> · @test_student1`,
      'Rol: O‘quvchi',
      'Maktab: 28-Global maktab',
      'Akkaunt: 🟢 Faol',
      'Premium: ❌ yo‘q',
      'Topildi: ichki ID orqali',
    ])
      expect(card).toContain(line);
    await p.tap(OWNER_CHAT, '▶️ Davom etish');
    expect(tg.buttons(TOKEN, OWNER_CHAT).slice(0, 5)).toEqual(['1 oy', '2 oy', '1 yil', '3 yil', '✍️ Maxsus muddat']);
    await p.tap(OWNER_CHAT, '1 oy');
    expect(p.last(OWNER_CHAT)).toContain('Sababini yozing');
    await p.say(OWNER_CHAT, 'Olimpiada g‘olibi');
    const summary = p.last(OWNER_CHAT);
    expect(summary).toContain('Tasdiqlang — 🎁 Premium berish</b> (bepul, ADMIN_GRANTED)');
    expect(summary).toContain('Muddat: <b>1 oy</b>, bugundan boshlanadi');
    expect(await hasPremium(stu.id)).toBe(false); // nothing before the confirmation
    const confirm = await p.tap(OWNER_CHAT, '✅ Tasdiqlash');
    expect(p.last(OWNER_CHAT)).toMatch(/✅ Premium berildi \(bepul\)\. Premium endi <b>\d\d\.\d\d\.\d{4}<\/b> gacha/);
    expect(await hasPremium(stu.id)).toBe(true);
    // The same confirmation again (double tap): nothing more.
    await p.press(OWNER_CHAT, confirm.data, confirm.messageId);
    expect(p.toasts().at(-1)).toBe('Bu amal allaqachon bajarilgan');
    expect(await db.select().from(subscriptions).where(eq(subscriptions.userId, stu.id))).toHaveLength(1);
    const [granted] = await db.select().from(premiumEvents).where(eq(premiumEvents.userId, stu.id));
    expect(granted).toMatchObject({ action: 'ADMIN_GRANTED', paid: false, actorId: ownerId, foundBy: 'user_id', reason: 'Olimpiada g‘olibi', months: 1 });
    // The student is told by the Premium bot (and on the website / in the app).
    const [msg] = await db
      .select()
      .from(telegramOutbox)
      .where(and(eq(telegramOutbox.bot, 'premium'), eq(telegramOutbox.chatId, STU_TG)));
    expect(msg!.text).toContain('Sizga Premium berildi');
    expect(await flushOutbox('premium', p.bot.api)).toBe(1);

    // 2) Extend, found by the Telegram ID: added to the current end.
    const before = (await premiumStatus(stu.id)).until!;
    await openPerson(p, /^➕ Uzaytirish$/, String(STU_TG));
    expect(p.last(OWNER_CHAT)).toContain('Topildi: Telegram ID orqali');
    expect(p.last(OWNER_CHAT)).toContain('Premium: ✅ faol — 1 oy (bepul)');
    await p.tap(OWNER_CHAT, '▶️ Davom etish');
    expect(p.last(OWNER_CHAT)).toContain('yangi muddat shunga qo‘shiladi');
    await p.tap(OWNER_CHAT, '2 oy');
    await p.say(OWNER_CHAT, 'Faol o‘quvchi');
    expect(p.last(OWNER_CHAT)).toContain(`hozirgi Premium tugagach (${tashkentDay(before.getTime())})`);
    await p.tap(OWNER_CHAT, '✅ Tasdiqlash');
    expect(p.last(OWNER_CHAT)).toContain('✅ Premium uzaytirildi (bepul)');
    const after = (await premiumStatus(stu.id)).until!;
    const expected = new Date(before);
    expected.setUTCMonth(expected.getUTCMonth() + 2);
    expect(after.getTime()).toBe(expected.getTime());
    const extended = await db.select().from(premiumEvents).where(eq(premiumEvents.action, 'EXTENDED'));
    expect(extended[0]).toMatchObject({ foundBy: 'telegram_id', lookup: String(STU_TG), prevUntil: before });

    // 3) Change the end to an earlier day: said plainly before the confirmation.
    const near = tashkentDay(Date.now() + 10 * 86_400_000);
    await openPerson(p, /^✏️ Muddatni o‘zgartirish$/, stu.id);
    await p.tap(OWNER_CHAT, '▶️ Davom etish');
    expect(p.last(OWNER_CHAT)).toContain('Yangi tugash sanasini yuboring');
    await p.say(OWNER_CHAT, '31.02.2026');
    expect(p.last(OWNER_CHAT)).toContain('KK.OO.YYYY');
    await p.say(OWNER_CHAT, near);
    await p.say(OWNER_CHAT, 'Xato muddat berilgan edi');
    expect(p.last(OWNER_CHAT)).toContain('⚠️ Muddat QISQARADI');
    await p.tap(OWNER_CHAT, '✅ Tasdiqlash');
    expect(p.last(OWNER_CHAT)).toContain(`✅ Muddat o‘zgartirildi. ${tashkentDay(after.getTime())} → <b>${near}</b>`);

    // 4) Cancel with a reason (a second step), payments untouched.
    await openPerson(p, /^⛔️ Bekor qilish$/, stu.id);
    await p.tap(OWNER_CHAT, '▶️ Davom etish');
    expect(p.last(OWNER_CHAT)).toContain('Bekor qilish sababini yozing');
    await p.say(OWNER_CHAT, 'Ota-ona iltimosi');
    expect(p.last(OWNER_CHAT)).toContain('Tasdiqlang — ⛔️ Premiumni bekor qilish');
    await p.tap(OWNER_CHAT, '✅ Ha, bekor qilaman');
    expect(p.last(OWNER_CHAT)).toContain('✅ Premium bekor qilindi');
    expect(await hasPremium(stu.id)).toBe(false);

    // 5) The history and the audit tell it all.
    await openPerson(p, /^📜 Obuna tarixi$/, stu.id);
    const history = p.last(OWNER_CHAT);
    for (const t of [
      'Obuna tarixi',
      'Bekor qilindi',
      'sabab: Ota-ona iltimosi',
      'Tugash sanasi o‘zgartirildi',
      'Uzaytirildi',
      'Bepul berildi (ADMIN_GRANTED)',
      'Telegram ID orqali',
      'Platforma egasi',
      '1 oy (bepul)',
    ])
      expect(history).toContain(t);
    await p.say(OWNER_CHAT, '🧾 Audit tarixi');
    const audit = p.last(OWNER_CHAT);
    for (const t of ['Premium bekor qilindi → Aliyev Vali', 'Premium tugash sanasi o‘zgartirildi', 'Premium muddati uzaytirildi', 'Premium bepul berildi (ADMIN_GRANTED)']) expect(audit).toContain(t);
  });

  it('a custom length, a parent and a child on one Telegram account, a teacher (free by role), lists, statistics', async () => {
    const p = superBot();
    await linkedOwner(p);
    const child = await linkedPerson('student', 'student1', 'Aliyev Vali', STU_TG);
    const parent = await linkedPerson('parent', 'parent1', 'Aliyeva Malika');
    // The parent's role bot is linked with the same Telegram account as the child's verified one.
    await db.execute(`insert into telegram_accounts (user_id, bot, telegram_user_id, chat_id) values ('${parent.id}', 'parent', ${STU_TG}, ${STU_TG})`);
    await openPerson(p, /^🎁 Premium berish$/, String(STU_TG));
    expect(p.last(OWNER_CHAT)).toContain('2 ta akkauntga bog‘langan');
    await p.tap(OWNER_CHAT, /Aliyeva Malika/);
    expect(p.last(OWNER_CHAT)).toContain('Aliyeva Malika');
    await p.tap(OWNER_CHAT, '▶️ Davom etish');
    await p.tap(OWNER_CHAT, '✍️ Maxsus muddat');
    await p.say(OWNER_CHAT, '10');
    expect(p.last(OWNER_CHAT)).toContain('birligi');
    await p.say(OWNER_CHAT, '10 kun');
    await p.say(OWNER_CHAT, 'Sinov muddati');
    expect(p.last(OWNER_CHAT)).toContain('Muddat: <b>10 kun</b>');
    await p.tap(OWNER_CHAT, '✅ Tasdiqlash');
    expect(await hasPremium(parent.id)).toBe(true);
    expect(await hasPremium(child.id)).toBe(false);
    const until = (await premiumStatus(parent.id)).until!.getTime();
    expect(Math.abs(until - (Date.now() + 10 * 86_400_000))).toBeLessThan(60_000);

    // A teacher: shown, but Premium is not given (free by role); a forged button is refused too.
    const teacher = await linkedPerson('teacher', 'teacher1', 'Karimov Anvar');
    await openPerson(p, /^🔎 ID orqali foydalanuvchini topish$/, teacher.id);
    expect(p.last(OWNER_CHAT)).toContain('Premium: ✅ rolga bepul (doimiy)');
    expect(p.last(OWNER_CHAT)).toContain('doim bepul');
    expect(p.lastButtons(OWNER_CHAT)).toEqual(['📜 Obuna tarixi']);
    await p.press(OWNER_CHAT, `pm:go:g:${teacher.id}`);
    expect(p.toasts().at(-1)).toContain('doim bepul');
    // Nobody with this ID.
    await openPerson(p, /^ℹ️ Ma’lumotlar$/, '00000000-0000-4000-8000-000000000000');
    expect(p.last(OWNER_CHAT)).toContain('topilmadi');
    await p.say(OWNER_CHAT, '/bekor');
    expect(p.last(OWNER_CHAT)).toContain('Bekor qilindi');

    await p.say(OWNER_CHAT, '💎 Obunalar');
    expect(p.last(OWNER_CHAT)).toContain('hozir 1 kishida');
    expect(p.last(OWNER_CHAT)).toContain('Aliyeva Malika — Ota-ona');
    await p.say(OWNER_CHAT, '📊 Statistika');
    expect(p.last(OWNER_CHAT)).toContain('Premium hozir: 1 kishi — to‘lovli 0, bepul 1');
    expect(p.last(OWNER_CHAT)).toContain('bepul berildi 1');
    await p.say(OWNER_CHAT, '🤖 Botlar holati');
    const bots = p.last(OWNER_CHAT);
    expect(bots).toContain('Botlar holati');
    // A bot without a token is never shown as working.
    expect(bots).toContain('O‘quvchi boti: o‘chiq — BOT_STUDENT_TOKEN yo‘q');
    expect(bots).not.toMatch(/O‘quvchi boti.*ishlayapti/);
  });

  it('receipts, payment lists, tariff prices and the card from the panel', async () => {
    const p = superBot();
    const ownerId = await linkedOwner(p);
    const admin = await account('admin', 'admin1');
    await updateManualPaymentSettings(admin.user.id, { enabled: true, cardNumber: '8600123412341234', cardHolder: 'TEST ONLY' });
    const buyer = await linkedPerson('student', 'student1', 'Aliyev Vali', STU_TG);
    const who = { id: buyer.id, role: 'student' as const, fullName: 'Aliyev Vali', chatId: STU_TG };
    const o1 = await createBotOrder(who, STU_TG, '1m');
    await submitBotReceipt(who, { buffer: TEST_JPEG, originalName: 'chek.jpg' });

    await p.say(OWNER_CHAT, '📥 Kutilayotgan cheklar');
    const receipt = tg.since(mark, TOKEN, ['sendPhoto']).filter((c) => Number(c.payload.chat_id) === OWNER_CHAT);
    expect(receipt).toHaveLength(1);
    expect(String(receipt[0]!.payload.protect_content)).toBe('true'); // sent as a file upload (form fields)
    expect(String(receipt[0]!.payload.caption)).toContain(`Buyurtma №${o1.number}`);
    await p.tap(OWNER_CHAT, '✅ To‘lovni tasdiqlash');
    await p.tap(OWNER_CHAT, 'Ha, tasdiqlayman');
    expect(await hasPremium(buyer.id)).toBe(true);
    const [paid] = await db.select().from(premiumEvents).where(eq(premiumEvents.action, 'PAID'));
    expect(paid).toMatchObject({ userId: buyer.id, paid: true, actorId: ownerId });
    // Approving again changes nothing.
    await p.press(OWNER_CHAT, `pp:OK:${o1.id}`);
    expect(p.toasts().at(-1)).toContain('allaqachon ko‘rib chiqilgan');

    await p.say(OWNER_CHAT, '🗂 To‘lov arizalari');
    expect(tg.buttons(TOKEN, OWNER_CHAT)).toEqual(expect.arrayContaining(['📥 Kutilayotgan cheklar (0)', '✅ Tasdiqlangan', '❌ Rad etilgan', '📋 Barcha arizalar']));
    await p.tap(OWNER_CHAT, '✅ Tasdiqlangan');
    expect(p.last(OWNER_CHAT)).toContain(`✅ №${o1.number} · Aliyev Vali · 1 oy`);
    await p.say(OWNER_CHAT, '🗂 To‘lov arizalari');
    await p.tap(OWNER_CHAT, '❌ Rad etilgan');
    expect(p.last(OWNER_CHAT)).toContain('hali yo‘q');

    // Tariff price: shown, changed with a confirmation, audited; back to the original.
    await p.say(OWNER_CHAT, '🏷 Tariflar');
    expect(p.last(OWNER_CHAT).replace(/\s/g, ' ')).toContain('1 oy — <b>25 000 so‘m</b>');
    await p.tap(OWNER_CHAT, '✏️ 1 oy narxi');
    await p.say(OWNER_CHAT, 'arzon');
    expect(p.last(OWNER_CHAT)).toContain('butun son');
    await p.say(OWNER_CHAT, '30000');
    await p.tap(OWNER_CHAT, '✅ Tasdiqlash');
    expect(p.last(OWNER_CHAT).replace(/\s/g, ' ')).toContain('1 oy narxi: <b>30 000 so‘m</b>');
    expect((await db.query.subscriptionPlans.findFirst({ where: eq(subscriptionPlans.id, '1m') }))?.priceTiyin).toBe(3_000_000);
    await p.say(OWNER_CHAT, '🏷 Tariflar');
    await p.tap(OWNER_CHAT, '✏️ 1 oy narxi');
    await p.say(OWNER_CHAT, '25000');
    await p.tap(OWNER_CHAT, '✅ Tasdiqlash');
    expect((await db.query.subscriptionPlans.findFirst({ where: eq(subscriptionPlans.id, '1m') }))?.priceTiyin).toBe(2_500_000);

    // The card: masked in the chat, changed with a confirmation.
    await p.say(OWNER_CHAT, '💳 Karta');
    expect(p.last(OWNER_CHAT)).toContain('8600 •••• •••• 1234');
    expect(p.last(OWNER_CHAT)).not.toContain('8600123412341234');
    await p.tap(OWNER_CHAT, '✏️ Kartani o‘zgartirish');
    await p.say(OWNER_CHAT, '1234');
    expect(p.last(OWNER_CHAT)).toContain('16 ta raqam');
    await p.say(OWNER_CHAT, '9860 0000 1111 2222');
    await p.say(OWNER_CHAT, 'TEST ONLY EGASI');
    expect(p.last(OWNER_CHAT)).toContain('9860 •••• •••• 2222');
    await p.tap(OWNER_CHAT, '✅ Saqlash');
    expect((await manualPaymentSettings()).cardNumber).toBe('9860000011112222');
    expect((await manualPaymentSettings()).cardHolder).toBe('TEST ONLY EGASI');
    await p.say(OWNER_CHAT, '🧾 Audit tarixi');
    expect(p.last(OWNER_CHAT)).toContain('To‘lov kartasi ma’lumotlari o‘zgartirildi');
    expect(p.last(OWNER_CHAT)).toContain('Tarif o‘zgartirildi');
    expect(p.last(OWNER_CHAT)).toContain('To‘lov tasdiqlandi — Premium yoqildi');
  });

  it('only the linked platform owner in the configured chat; forged buttons are refused everywhere', async () => {
    const p = superBot();
    const stu = await linkedPerson('student', 'student1', 'Aliyev Vali', STU_TG);
    // Before linking, in the owner chat: refused.
    await p.say(OWNER_CHAT, '🔎 ID orqali boshqarish');
    expect(p.last(OWNER_CHAT)).toContain('faqat platforma egasi uchun');
    await p.press(OWNER_CHAT, `pm:go:g:${stu.id}`);
    expect(p.toasts().at(-1)).toBe('Ruxsat yo‘q');
    const ownerId = await linkedOwner(p);
    // Another chat (even a linked school user's): none of the panel, forged buttons refused.
    await linkedPerson('parent', 'parent1', 'Aliyeva Malika', PAR_TG);
    await p.say(PAR_TG, '🔎 ID orqali boshqarish');
    expect(p.out(PAR_TG).join('\n')).not.toContain('Foydalanuvchini ID orqali boshqarish');
    await p.press(PAR_TG, `pm:go:g:${stu.id}`);
    await p.press(OUTSIDER, `pm:dur:g:1m:${stu.id}`);
    await p.press(OUTSIDER, 'pm:do:AAAAAAAAAAAA');
    expect(p.toasts().slice(-3)).toEqual(['Ruxsat yo‘q', 'Ruxsat yo‘q', 'Ruxsat yo‘q']);
    expect(await hasPremium(stu.id)).toBe(false);
    // A confirmation key from another chat or a made-up one: refused.
    await p.press(OWNER_CHAT, 'pm:do:AAAAAAAAAAAA');
    expect(p.toasts().at(-1)).toContain('eskirgan');
    // A deactivated owner is refused at once.
    await asPlatform(() => db.update(users).set({ isActive: false }).where(eq(users.id, ownerId)));
    await p.say(OWNER_CHAT, '💎 Obunalar');
    expect(p.last(OWNER_CHAT)).toContain('faqat platforma egasi uchun');
    // Nothing the panel said contains a token.
    expect(p.out(OWNER_CHAT).join('\n')).not.toContain(TOKEN);
  });
});

// A paid order approved on the website is also in the history (approvePaymentRequest is shared).
describe('history of a paid Premium', () => {
  it('records PAID with the approver and the request', async () => {
    const admin = await account('admin', 'admin1');
    await updateManualPaymentSettings(admin.user.id, { enabled: true, cardNumber: '8600123412341234' });
    const buyer = await linkedPerson('parent', 'parent1', 'Aliyeva Malika', PAR_TG);
    const who = { id: buyer.id, role: 'parent' as const, fullName: 'Aliyeva Malika', chatId: PAR_TG };
    const o = await createBotOrder(who, PAR_TG, '1y');
    await submitBotReceipt(who, { buffer: TEST_JPEG, originalName: 'chek.jpg' });
    await approvePaymentRequest(admin.user.id, o.id);
    const [e] = await db.select().from(premiumEvents);
    expect(e).toMatchObject({ action: 'PAID', paid: true, actorId: admin.user.id, paymentRequestId: o.id, months: 12, prevUntil: null });
  });
});
