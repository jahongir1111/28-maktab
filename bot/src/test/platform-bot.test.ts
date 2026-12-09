import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Update, UserFromGetMe } from 'grammy/types';
import { and, eq } from 'drizzle-orm';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { auditLogs, errorEvents, notifications, schoolApplications, telegramAccounts, users } from '@m28/core/db/schema.js';
import { issueTelegramCode } from '@m28/core/services/linking.js';
import { recordError } from '@m28/core/services/monitoring.js';
import { createNotifications } from '@m28/core/services/notifications.js';
import * as platform from '@m28/core/services/platform.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { resetData } from '@m28/core/testing/db.js';
import { env } from '../config.js';
import { buildPlatformBot } from '../platform-bot.js';
import { deliverToTelegram, setPlatformSender } from '../registry.js';
import { FakeTelegram } from './fake-telegram.js';
import { account, linkCode } from './school.js';

/**
 * The platform owner's bot (SUPER_ADMIN) with its real handlers and the real database, against the
 * local stand-in for api.telegram.org. TEST-ONLY token, chat ids and password.
 */
const tg = new FakeTelegram();
const TOKEN = '7900:TEST-platform';
const OWNER_CHAT = 9101; // private chat: chat id = Telegram user id
const OUTSIDER = 9202;
const OWNER_PASSWORD = 'TestOnly-Owner-2026';

let mark = 0;
let savedChat: string | undefined;

beforeAll(async () => {
  await tg.start();
  tg.registerBot(TOKEN, { id: 7900, username: 'maktab28_platform_test_bot', first_name: 'Platforma' });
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
  mark = tg.mark();
  tg.clearCallbacks();
});
afterEach(() => {
  setPlatformSender(null);
  // Every request the bot made must be one Telegram accepts, and every button press is answered.
  const rejected = tg.since(mark).filter((c) => c.error && !c.forced);
  expect(rejected.map((c) => `${c.method}: ${c.error}`)).toEqual([]);
  expect(tg.unansweredCallbacks()).toEqual([]);
});

function platformBot() {
  const bot = buildPlatformBot(TOKEN, { apiRoot: tg.apiRoot });
  bot.botInfo = {
    id: 7900,
    is_bot: true,
    first_name: 'Platforma',
    username: 'maktab28_platform_test_bot',
    can_join_groups: true,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
  } as UserFromGetMe;
  const send = (u: unknown) => bot.handleUpdate(u as Update);
  const calls = (chat: number, methods = ['sendMessage', 'editMessageText']) => tg.since(mark, TOKEN, methods).filter((c) => !c.error && Number(c.payload.chat_id) === chat);
  const out = (chat: number) => calls(chat).map((c) => String(c.payload.text ?? ''));
  return {
    bot,
    say: (user: number, text: string) => send(tg.textUpdate(user, text)),
    tap: async (user: number, button: string | RegExp) => {
      const b = tg.findButton(TOKEN, user, button);
      if (!b) throw new Error(`No button «${button}». Visible: ${tg.buttons(TOKEN, user).slice(0, 20).join(' | ')}`);
      await send(tg.callbackUpdate(user, b.data, b.messageId));
      return b;
    },
    forge: (user: number, data: string) => send(tg.callbackUpdate(user, data)),
    out,
    last: (chat: number) => out(chat).at(-1) ?? '',
    toasts: () =>
      tg
        .since(mark, TOKEN, ['answerCallbackQuery'])
        .filter((c) => !c.error)
        .map((c) => String(c.payload.text ?? '')),
  };
}

async function owner() {
  const applied = await applyPlatformOwner({ login: 'platforma', password: OWNER_PASSWORD, fullName: 'Platforma egasi' });
  if (applied.status !== 'created') throw new Error(`owner not created: ${applied.status}`);
  return applied.userId;
}

async function linkedOwner(p: ReturnType<typeof platformBot>) {
  const id = await owner();
  // The owner's things belong to no school: done in platform mode, as the owner's own website session does.
  const { code } = await asPlatform(() => issueTelegramCode(id, 'super_admin'));
  await p.say(OWNER_CHAT, `/start ${code}`);
  expect(p.last(OWNER_CHAT)).toContain('Ulandi');
  return id;
}

describe('platform bot (SUPER_ADMIN)', () => {
  it('answers only in the configured chat and only to the linked, active platform owner', async () => {
    const p = platformBot();
    const ownerId = await owner();

    // Another chat never gets the owner's menus. Since the bot also sells Premium, a person who has not
    // linked their Telegram through the account bot is told how to — and nothing else.
    await p.say(OUTSIDER, '/start');
    await p.say(OUTSIDER, '📊 Holat');
    expect(p.out(OUTSIDER).length).toBeGreaterThan(0);
    for (const text of p.out(OUTSIDER)) {
      expect(text).toContain('Telegram akkauntingizni 28-Global maktab akkauntingizga');
      expect(text).not.toContain('Platforma holati');
    }

    // The configured chat, before linking: a refusal that says how to link; forged buttons do nothing.
    await p.say(OWNER_CHAT, '📊 Holat');
    expect(p.last(OWNER_CHAT)).toContain('faqat platforma egasi uchun');
    await p.forge(OWNER_CHAT, `pa:approve!:${randomUUID()}`);
    expect(p.toasts()).toContain('Ruxsat yo‘q');

    // A school administrator's code is for the school's bot, not this one.
    const admin = await account('admin', 'admin1');
    await p.say(OWNER_CHAT, `/start ${await linkCode(admin)}`);
    expect(p.last(OWNER_CHAT)).toMatch(/Kod qabul qilinmadi: .*boshqa bot uchun/);

    // The owner's one-time code from the website links this Telegram account.
    const { code } = await asPlatform(() => issueTelegramCode(ownerId, 'super_admin'));
    await p.say(OWNER_CHAT, `/start ${code}`);
    expect(p.last(OWNER_CHAT)).toContain('Ulandi: Platforma egasi');
    const link = await asPlatform(() => db.query.telegramAccounts.findFirst({ where: and(eq(telegramAccounts.userId, ownerId), eq(telegramAccounts.bot, 'super_admin')) }));
    expect(link?.telegramUserId).toBe(OWNER_CHAT);
    // …once only.
    await p.say(OWNER_CHAT, `/start ${code}`);
    expect(p.last(OWNER_CHAT)).toContain('Kod qabul qilinmadi');

    await p.say(OWNER_CHAT, '📊 Holat');
    expect(p.last(OWNER_CHAT)).toContain('Platforma holati');
    expect(p.last(OWNER_CHAT)).toContain('ma’muriyat 1'); // the one real admin account above

    // Checked on every update: a deactivated owner is refused at once.
    await asPlatform(() => db.update(users).set({ isActive: false }).where(eq(users.id, ownerId)));
    await p.say(OWNER_CHAT, '📊 Holat');
    expect(p.last(OWNER_CHAT)).toContain('faqat platforma egasi uchun');
  });

  it('school applications: review, approve after a second «Ha», reject with a reason, never decided twice', async () => {
    const p = platformBot();
    const ownerId = await linkedOwner(p);
    const a = await platform.createSchoolApplication({ schoolName: '12-maktab', region: 'Toshkent', contactName: 'Ali Valiyev', contactPhone: '+998 90 123 45 67', studentsCount: 900 });

    await p.say(OWNER_CHAT, '🏫 Arizalar');
    expect(p.last(OWNER_CHAT)).toContain(`№${a.number} · 12-maktab`);
    await p.tap(OWNER_CHAT, 'Ko‘rib chiqish');
    expect((await platform.getSchoolApplication(a.id)).status).toBe('under_review');

    // «Tasdiqlash» only asks; «Yo‘q» changes nothing.
    await p.tap(OWNER_CHAT, 'Tasdiqlash');
    expect(p.last(OWNER_CHAT)).toContain(`Tasdiqlaysizmi: №${a.number}`);
    await p.tap(OWNER_CHAT, 'Yo‘q');
    expect((await platform.getSchoolApplication(a.id)).status).toBe('under_review');

    await p.tap(OWNER_CHAT, 'Tasdiqlash');
    await p.tap(OWNER_CHAT, /^Ha$/);
    expect(p.last(OWNER_CHAT)).toContain('tasdiqlandi');
    const approved = await platform.getSchoolApplication(a.id);
    expect(approved).toMatchObject({ status: 'approved', reviewedBy: ownerId });
    // A platform event: in no school's log (platform mode to see it).
    const logged = await asPlatform(() =>
      db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.action, 'school_application.approved'), eq(auditLogs.entityId, a.id))),
    );
    expect(logged.map((l) => l.actorId)).toEqual([ownerId]);

    // A second decision on the same application is refused (stale or forged buttons).
    await p.forge(OWNER_CHAT, `pa:approve!:${a.id}`);
    expect(p.toasts().at(-1)).toContain('holatida');
    await p.forge(OWNER_CHAT, `pa:reject!:${a.id}`);
    expect(p.toasts().at(-1)).toContain('holatida');
    await p.say(OWNER_CHAT, 'Kech qoldi'); // no reason was asked for, so this is just text
    expect(p.last(OWNER_CHAT)).toContain('Menyudan tanlang');
    expect((await platform.getSchoolApplication(a.id)).status).toBe('approved');
    await p.forge(OWNER_CHAT, `pa:approve:${randomUUID()}`);
    expect(p.toasts().at(-1)).toBe('Ariza topilmadi');

    // Rejecting needs a reason, which is stored with the decision.
    const b = await platform.createSchoolApplication({ schoolName: '45-maktab', region: 'Samarqand', contactName: 'Vali Aliyev', contactPhone: '+998 91 234 56 78' });
    await p.say(OWNER_CHAT, '🏫 Arizalar');
    await p.tap(OWNER_CHAT, 'Rad etish');
    expect(p.last(OWNER_CHAT)).toContain(`Rad etasizmi: №${b.number}`);
    await p.tap(OWNER_CHAT, /^Ha$/);
    expect(p.last(OWNER_CHAT)).toContain('sababini');
    await p.say(OWNER_CHAT, 'Hujjatlar to‘liq emas');
    expect(p.last(OWNER_CHAT)).toContain(`№${b.number} «45-maktab» rad etildi`);
    const rejected = await asPlatform(() => db.query.schoolApplications.findFirst({ where: eq(schoolApplications.id, b.id) }));
    expect(rejected).toMatchObject({ status: 'rejected', reviewNote: 'Hujjatlar to‘liq emas', reviewedBy: ownerId });

    // Decided on the website while the owner was typing the reason: the late reason is refused.
    const c = await platform.createSchoolApplication({ schoolName: '7-maktab', region: 'Buxoro', contactName: 'Sardor Karimov', contactPhone: '+998 93 345 67 89' });
    await p.say(OWNER_CHAT, '🏫 Arizalar');
    await p.tap(OWNER_CHAT, 'Rad etish');
    await p.tap(OWNER_CHAT, /^Ha$/);
    await platform.reviewSchoolApplication(ownerId, c.id, 'approved');
    await p.say(OWNER_CHAT, 'Kechikkan sabab');
    expect(p.last(OWNER_CHAT)).toContain('holatida');
    expect((await platform.getSchoolApplication(c.id)).status).toBe('approved');

    await p.say(OWNER_CHAT, '🏫 Arizalar');
    expect(p.last(OWNER_CHAT)).toContain('Ko‘rib chiqiladigan maktab arizasi yo‘q');
  });

  it('errors, security, payments and server: real figures, no school names, no secrets', async () => {
    const p = platformBot();
    const ownerId = await linkedOwner(p);
    await account('student', 'student1', { fullName: 'Aliyev Vali' });

    await recordError('server', new Error('Test xato: hisobot yaratilmadi'), { path: '/api/admin/reports' });
    await p.say(OWNER_CHAT, '⚠️ Xatolar');
    expect(p.last(OWNER_CHAT)).toContain('Test xato: hisobot yaratilmadi');
    await p.tap(OWNER_CHAT, 'Hal qilindi');
    expect(p.last(OWNER_CHAT)).toContain('Hal qilindi deb belgilandi');
    const [ev] = await db.select().from(errorEvents);
    expect(ev?.resolvedAt).toBeInstanceOf(Date);
    const resolvedLog = await asPlatform(() => db.select().from(auditLogs).where(eq(auditLogs.action, 'platform.error_resolved')));
    expect(resolvedLog.map((l) => l.actorId)).toEqual([ownerId]);
    await p.say(OWNER_CHAT, '⚠️ Xatolar');
    expect(p.last(OWNER_CHAT)).toContain('Ochiq xatolar yo‘q');

    await p.say(OWNER_CHAT, '🛡 Xavfsizlik');
    expect(p.last(OWNER_CHAT)).toContain('Xavfsizlik (24 soat)');
    await p.say(OWNER_CHAT, '💳 To‘lovlar');
    expect(p.last(OWNER_CHAT)).toContain('Faol Premium obunalar: 0');
    await p.say(OWNER_CHAT, '🖥 Server');
    expect(p.last(OWNER_CHAT)).toContain('Server');
    await p.say(OWNER_CHAT, '❓ Yordam');
    expect(p.last(OWNER_CHAT)).toContain('faqat platforma egasi uchun');

    // Nothing the bot said contains a pupil's name or the bot's token.
    const all = p.out(OWNER_CHAT).join('\n');
    expect(all).not.toContain('Aliyev');
    expect(all).not.toContain(TOKEN);
  });

  it('delivers the owner’s alerts through the platform bot only while it runs', async () => {
    const p = platformBot();
    const ownerId = await linkedOwner(p);
    const create = () =>
      asPlatform(() =>
        db.transaction((tx) =>
          createNotifications(tx, [{ userId: ownerId, kind: 'platform.application', title: 'Yangi maktab arizasi', body: '№5001 · Test maktab (Toshkent)', dedupeKey: `t:${randomUUID()}` }]),
        ),
      );

    // Not running → the alert stays in the list on the website, nothing is sent.
    const [waiting] = await create();
    await deliverToTelegram([waiting!]);
    expect((await asPlatform(() => db.query.notifications.findFirst({ where: eq(notifications.id, waiting!) })))?.telegramSentAt).toBeNull();

    setPlatformSender(async (chat, html) => void (await p.bot.api.sendMessage(chat, html, { parse_mode: 'HTML' })));
    const [sent] = await create();
    await deliverToTelegram([sent!]);
    expect(p.last(OWNER_CHAT)).toContain('Yangi maktab arizasi');
    expect((await asPlatform(() => db.query.notifications.findFirst({ where: eq(notifications.id, sent!) })))?.telegramSentAt).toBeInstanceOf(Date);
  });
});
