/**
 * The platform owner's own Telegram bot (SUPER_ADMIN) — a separate bot (TELEGRAM_ADMIN_BOT_TOKEN), not one
 * of the school's role bots. It answers only in TELEGRAM_ADMIN_CHAT_ID, and only to a Telegram account
 * linked to an active SUPER_ADMIN on the website (Platforma → Telegram → one-time code). Every update is
 * re-checked on the server side; decisions (approving or rejecting a school application, resolving an
 * error) need a second «Ha» and are audited under the owner's account. It also delivers the owner's
 * alerts (new applications, new error kinds, failed backups, repeated failed sign-ins).
 */
import { Bot, type Context, InlineKeyboard, Keyboard, webhookCallback } from 'grammy';
import type { FastifyInstance } from 'fastify';
import { asPlatform, db } from '@m28/core/db/index.js';
import { telegramProcessedUpdates } from '@m28/core/db/schema.js';
import { redactSecrets } from '@m28/core/lib/env-files.js';
import { audit } from '@m28/core/services/audit.js';
import { saveBotStatus, type BotState } from '@m28/core/services/bots.js';
import { premiumStats } from '@m28/core/services/premium-admin.js';
import { serviceHealth } from '@m28/core/services/health.js';
import { redeemTelegramCode, userForTelegram } from '@m28/core/services/linking.js';
import { listErrors, resolveError } from '@m28/core/services/monitoring.js';
import * as platform from '@m28/core/services/platform.js';
import { env } from './config.js';
import { esc } from './format.js';
import { botIdOf, claimPolling } from './polling-lock.js';
import { botSummary, generalSummary, setPlatformSender } from './registry.js';
import { dropPremiumWait, registerPremiumAdmin, sendAudit, sendCard, sendManageMenu, sendPlans, sendRequestsMenu, sendSubscriptions, sendWaitingReceipts } from './premium-admin-bot.js';
import { tidyMarkup } from './ui.js';
import { premiumFlow } from './premium-bot.js';
import { flushOutbox } from './outbox.js';
import { botUsername, saveBotProfile } from '@m28/core/services/telegram-identity.js';
import { knowLabels, languageTransformer, sourceLabel } from './language.js';

export const PLATFORM_WEBHOOK_PATH = '/api/telegram/webhook/platform';
/** The owner's menu (Super Admin panel). */
const T = {
  manage: '🔎 ID orqali boshqarish',
  subs: '💎 Obunalar',
  requests: '🗂 To‘lov arizalari',
  receipts: '📥 Kutilayotgan cheklar',
  status: '📊 Statistika',
  bots: '🤖 Botlar holati',
  plans: '🏷 Tariflar',
  card: '💳 Karta',
  audit: '🧾 Audit tarixi',
  apps: '🏫 Arizalar',
  security: '🛡 Xavfsizlik',
  errors: '⚠️ Xatolar',
  help: '❓ Yordam',
} as const;
/** Buttons of the earlier menu, still answered (an older keyboard may stay in the chat). */
const OLD = { status: '📊 Holat', payments: '💳 To‘lovlar', server: '🖥 Server' } as const;
const MENU_TEXTS = new Set<string>([...Object.values(T), ...Object.values(OLD)]);
const menu = () =>
  new Keyboard()
    .text(T.manage)
    .text(T.subs)
    .row()
    .text(T.requests)
    .text(T.receipts)
    .row()
    .text(T.status)
    .text(T.bots)
    .row()
    .text(T.plans)
    .text(T.card)
    .row()
    .text(T.audit)
    .text(T.apps)
    .row()
    .text(T.security)
    .text(T.errors)
    .row()
    .text(T.help)
    .resized()
    .persistent();

type Owner = { id: string; fullName: string };
type Ctx = Context & { owner?: Owner };

const state: { bot: Bot<Ctx> | null; state: BotState; username: string | null; error: string | null; stopped: boolean } = { bot: null, state: 'stopped', username: null, error: null, stopped: false };
/** Chats waiting for a rejection reason: chat id → application id. */
const awaitingReason = new Map<number, string>();

export function platformBotSummary() {
  return { configured: Boolean(env.TELEGRAM_ADMIN_BOT_TOKEN), state: state.state, username: state.username, error: state.error };
}

const allowedChat = () => (env.TELEGRAM_ADMIN_CHAT_ID ? Number(env.TELEGRAM_ADMIN_CHAT_ID) : null);
const fmtTime = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
const mark = (s: string) => (s === 'ok' ? '🟢' : s === 'degraded' || s === 'unknown' ? '🟡' : s === 'not_configured' || s === 'off' ? '⚪️' : '🔴');

knowLabels(Object.values(T));

export function buildPlatformBot(token: string, opts: { apiRoot?: string } = {}): Bot<Ctx> {
  const bot = new Bot<Ctx>(token, { client: { apiRoot: opts.apiRoot ?? env.TELEGRAM_API_ROOT, timeoutSeconds: 75 } });
  // Keyboards without empty rows (Telegram rejects them), as in the school bots.
  bot.api.config.use((prev, method, payload, signal) => prev(method, tidyMarkup(payload), signal));
  // The person's language (language.ts): what is sent, and Cyrillic button presses back to their labels.
  bot.api.config.use(languageTransformer);
  bot.use(async (ctx, next) => {
    const pressed = ctx.message?.text ? await sourceLabel(ctx.message.text) : undefined;
    if (pressed && ctx.message) ctx.message.text = pressed;
    await next();
  });

  // 0) Premium: people buy it here (private chats), administrators decide here (premium-bot.ts).
  bot.use(premiumFlow({ token, apiRoot: opts.apiRoot ?? env.TELEGRAM_API_ROOT, ownerChat: allowedChat }));
  // 1) The owner's menus: only the configured chat (private chat or the owner's group). A button of the
  // owner's menus pressed anywhere else (forged) is refused, never carried out.
  bot.use(async (ctx, next) => {
    const chat = allowedChat();
    if (!chat || ctx.chat?.id !== chat) {
      if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: 'Ruxsat yo‘q' }).catch(() => undefined);
      return;
    }
    await next();
  });
  // 2) Each update once (Telegram may redeliver).
  bot.use(async (ctx, next) => {
    const fresh = await db.insert(telegramProcessedUpdates).values({ bot: 'super_admin', updateId: ctx.update.update_id }).onConflictDoNothing().returning({ id: telegramProcessedUpdates.updateId });
    if (fresh.length) await next();
  });
  // 3) /start <code> links the owner's Telegram account (code from the website, one-time, 10 minutes).
  bot.command('start', async (ctx, next) => {
    const code = ctx.match?.trim();
    if (!code) return next();
    try {
      const linked = await redeemTelegramCode('super_admin', code, ctx.from!.id, ctx.chat.id);
      await ctx.reply(`✅ Ulandi: ${esc(linked.fullName)} (platforma egasi). Ogohlantirishlar shu yerga keladi.`, { parse_mode: 'HTML', reply_markup: menu() });
    } catch (e) {
      await ctx.reply(`Kod qabul qilinmadi: ${esc(e instanceof Error ? e.message : 'xato')}. Saytda Platforma → Telegram bo‘limidan yangi kod oling.`, { parse_mode: 'HTML' });
    }
  });
  // 4) Everything else: a linked, active SUPER_ADMIN — checked on every update, never cached.
  bot.use(async (ctx, next) => {
    const owner = ctx.from ? await userForTelegram('super_admin', ctx.from.id) : null;
    if (!owner) {
      if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: 'Ruxsat yo‘q' });
      else await ctx.reply('Bu bot faqat platforma egasi uchun. Saytda SUPER_ADMIN hisobiga kiring → Platforma → Telegram → kod oling va shu yerga «/start KOD» yuboring.');
      return;
    }
    ctx.owner = { id: owner.id, fullName: owner.fullName };
    // The owner works in platform mode (all schools' totals; a change is made in the school it concerns).
    await asPlatform(() => next());
  });

  // A menu button pressed in the middle of a step drops the step (its own answer follows).
  bot.on('message:text', async (ctx, next) => {
    if (MENU_TEXTS.has(ctx.message.text) || /^\/(start|menu)\b/.test(ctx.message.text)) {
      dropPremiumWait(ctx.chat.id);
      awaitingReason.delete(ctx.chat.id);
    }
    await next();
  });
  bot.command(['start', 'menu'], (ctx) =>
    ctx.reply(`Assalomu alaykum, ${esc(ctx.owner!.fullName)}! Super Admin paneli — Premium, to‘lovlar va platforma boshqaruvi:`, { parse_mode: 'HTML', reply_markup: menu() }),
  );
  bot.command(['boshqarish', 'id'], sendManageMenu);
  bot.hears(T.manage, sendManageMenu);
  bot.command(['obunalar'], (ctx) => sendSubscriptions(ctx));
  bot.hears(T.subs, (ctx) => sendSubscriptions(ctx));
  bot.command(['arizalar_tolov'], sendRequestsMenu);
  bot.hears(T.requests, sendRequestsMenu);
  bot.command(['cheklar'], sendWaitingReceipts);
  bot.hears(T.receipts, sendWaitingReceipts);
  bot.command(['holat', 'statistika'], sendStatus);
  bot.hears([T.status, OLD.status], sendStatus);
  bot.command(['botlar', 'server'], sendServer);
  bot.hears([T.bots, OLD.server], sendServer);
  bot.command(['tariflar'], sendPlans);
  bot.hears(T.plans, sendPlans);
  bot.command(['karta'], sendCard);
  bot.hears(T.card, sendCard);
  bot.command(['audit'], sendAudit);
  bot.hears(T.audit, sendAudit);
  bot.command(['arizalar'], sendApplications);
  bot.hears(T.apps, sendApplications);
  bot.command(['xavfsizlik'], sendSecurity);
  bot.hears(T.security, sendSecurity);
  bot.command(['xatolar'], sendErrors);
  bot.hears(T.errors, sendErrors);
  bot.command(['tolovlar'], sendPayments);
  bot.hears(OLD.payments, sendPayments);
  bot.command(['yordam', 'help'], sendHelp);
  bot.hears(T.help, sendHelp);
  // Premium by a person's ID, lists, the card and the tariffs (premium-admin-bot.ts).
  registerPremiumAdmin(bot, { onWait: (chatId) => awaitingReason.delete(chatId) });

  // Applications: «Ko‘rib chiqish» at once; «Tasdiqlash» / «Rad etish» ask for a second «Ha».
  bot.callbackQuery(/^pa:(review|approve|reject):([0-9a-f-]{36})$/, async (ctx) => {
    const [, action, id] = ctx.match;
    if (action === 'review') {
      await safely(ctx, () => platform.reviewSchoolApplication(ctx.owner!.id, id!, 'under_review'));
      return;
    }
    const a = await platform.getSchoolApplication(id!).catch(() => null);
    if (!a) return void (await ctx.answerCallbackQuery({ text: 'Ariza topilmadi' }));
    await ctx.answerCallbackQuery();
    const kb = new InlineKeyboard().text('Ha', `pa:${action}!:${id}`).text('Yo‘q', 'pa:x');
    await ctx.reply(`${action === 'approve' ? 'Tasdiqlaysizmi' : 'Rad etasizmi'}: №${a.number} «${esc(a.schoolName)}»?`, { parse_mode: 'HTML', reply_markup: kb });
  });
  // A button press is answered exactly once (Telegram refuses a second answer): `safely` answers for
  // the approval, so a refusal («already decided») reaches the owner as an alert.
  bot.callbackQuery(/^pa:(approve|reject)!:([0-9a-f-]{36})$/, async (ctx) => {
    const [, action, id] = ctx.match;
    if (action === 'approve') {
      await safely(ctx, async () => {
        const a = await platform.reviewSchoolApplication(ctx.owner!.id, id!, 'approved');
        await ctx.editMessageText(`✅ №${a.number} «${esc(a.schoolName)}» tasdiqlandi. Eslatma: alohida maktab bo‘limi (tenant) hali yaratilmaydi — IMPLEMENTATION_PLAN.md.`, { parse_mode: 'HTML' });
      });
      return;
    }
    // Rejection: ask for the reason only while the application can still be rejected.
    const a = await platform.getSchoolApplication(id!).catch(() => null);
    if (!a) return void (await ctx.answerCallbackQuery({ text: 'Ariza topilmadi' }));
    if (a.status === 'approved' || a.status === 'rejected') {
      return void (await ctx.answerCallbackQuery({ text: `Ariza «${a.statusLabel}» holatida — bu o‘zgarishni qilib bo‘lmaydi`, show_alert: true }));
    }
    await ctx.answerCallbackQuery();
    dropPremiumWait(ctx.chat!.id);
    awaitingReason.set(ctx.chat!.id, id!);
    await ctx.editMessageText('Rad etish sababini bitta xabarda yozing (maktabga aytiladigan matn).');
  });
  bot.callbackQuery('pa:x', async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'Bekor qilindi' });
    await ctx.editMessageText('Bekor qilindi.');
  });
  bot.callbackQuery(/^pe:resolve:([0-9a-f-]{36})$/, async (ctx) => {
    const id = ctx.match[1]!;
    await safely(ctx, async () => {
      await resolveError(id);
      await audit(db, ctx.owner!.id, 'platform.error_resolved', 'error_event', id, { via: 'telegram' });
      await ctx.editMessageText('✅ Hal qilindi deb belgilandi.');
    });
  });

  bot.on('message:text', async (ctx) => {
    const appId = awaitingReason.get(ctx.chat.id);
    if (!appId) return void (await ctx.reply('Menyudan tanlang (foydalanuvchini topish: «🔎 ID orqali boshqarish»).', { reply_markup: menu() }));
    awaitingReason.delete(ctx.chat.id);
    await safely(ctx, async () => {
      const a = await platform.reviewSchoolApplication(ctx.owner!.id, appId, 'rejected', ctx.message.text.slice(0, 1000));
      await ctx.reply(`❌ №${a.number} «${esc(a.schoolName)}» rad etildi.`, { parse_mode: 'HTML', reply_markup: menu() });
    });
  });

  bot.catch((err) => console.error('[bot:platform] handler error:', err.error instanceof Error ? redactSecrets(err.error.message, [token]) : 'error'));
  return bot;
}

async function safely(ctx: Ctx, fn: () => Promise<unknown>) {
  try {
    await fn();
    if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: 'Bajarildi' }).catch(() => undefined);
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'xato';
    if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: msg.slice(0, 190), show_alert: true }).catch(() => undefined);
    else await ctx.reply(`⚠️ ${esc(msg)}`, { parse_mode: 'HTML' });
  }
}

async function sendStatus(ctx: Ctx) {
  const [o, p] = await Promise.all([platform.platformOverview(), premiumStats()]);
  const role = (r: string) => o.users[r]?.active ?? 0;
  const money = (n: number) => n.toLocaleString('ru-RU').replace(/,/g, ' ');
  const lines = [
    '<b>📊 Platforma holati va statistika</b>',
    `Maktablar: ${o.schools.active} faol`,
    `Foydalanuvchilar: o‘quvchi ${role('student')}, ota-ona ${role('parent')}, o‘qituvchi ${role('teacher')}, ma’muriyat ${role('admin')}`,
    `Faol sessiyalar: ${o.activeSessions}`,
    `Premium hozir: ${p.active.people} kishi — to‘lovli ${p.active.paid}, bepul ${p.active.free}`,
    `To‘lovlar: bugun ${o.premium.paidToday.count} ta (${money(o.premium.paidToday.som)} so‘m) · 30 kunda ${p.last30.paid.count} ta (${money(p.last30.paid.som)} so‘m)`,
    `Cheklar (30 kun): tasdiqlangan ${p.last30.approved}, rad etilgan ${p.last30.rejected} · kutilmoqda ${p.waitingReceipts}`,
    `Super Admin amallari (30 kun): bepul berildi ${p.last30.granted}, uzaytirildi ${p.last30.extended}, o‘zgartirildi ${p.last30.changed}, bekor ${p.last30.cancelled}`,
    `Maktab arizalari: yangi ${o.applications.pending ?? 0}, ko‘rilmoqda ${o.applications.under_review ?? 0} · bog‘lash arizalari: ${o.openLinkRequests}`,
    `Testlar: ${o.exams} · kutubxona: ${o.libraryItems}`,
    `24 soatda noto‘g‘ri kirish: ${o.failedSignIns24h}`,
  ];
  await ctx.reply(lines.join('\n'), { parse_mode: 'HTML', reply_markup: menu() });
}

async function sendApplications(ctx: Ctx) {
  const [p, r] = await Promise.all([platform.listSchoolApplications({ status: 'pending', limit: 10, offset: 0 }), platform.listSchoolApplications({ status: 'under_review', limit: 10, offset: 0 })]);
  const items = [...p.items, ...r.items];
  if (!items.length) return void (await ctx.reply('Ko‘rib chiqiladigan maktab arizasi yo‘q.', { reply_markup: menu() }));
  for (const a of items) {
    const kb = new InlineKeyboard();
    if (a.status === 'pending') kb.text('🔎 Ko‘rib chiqish', `pa:review:${a.id}`).row();
    kb.text('✅ Tasdiqlash', `pa:approve:${a.id}`).text('❌ Rad etish', `pa:reject:${a.id}`);
    const text = [
      `<b>№${a.number} · ${esc(a.schoolName)}</b> — ${esc(a.statusLabel)}`,
      `${esc(a.region)}${a.district ? `, ${esc(a.district)}` : ''}`,
      `Mas’ul: ${esc(a.contactName)} · ${esc(a.contactPhone)}${a.contactEmail ? ` · ${esc(a.contactEmail)}` : ''}`,
      a.studentsCount ? `O‘quvchilar: ${a.studentsCount}` : '',
      a.message ? `Izoh: ${esc(a.message)}` : '',
      `Yuborilgan: ${fmtTime(a.createdAt)}`,
    ]
      .filter(Boolean)
      .join('\n');
    await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
  }
}

async function sendSecurity(ctx: Ctx) {
  const s = await platform.securityOverview();
  const lines = [
    '<b>🛡 Xavfsizlik (24 soat)</b>',
    `Parol tiklashlar: ${s.passwordResets24h} · o‘chirilgan hisoblar: ${s.deactivations24h}`,
    `Imtiyozli hisob o‘zgarishlari (30 kun): ${s.privilegedChanges30d}`,
  ];
  if (!s.failedSignIns.length) lines.push('Noto‘g‘ri kirish urinishlari yo‘q.');
  for (const f of s.failedSignIns.slice(0, 10)) lines.push(`${f.alert ? '🔴' : '🟡'} ${esc(f.login ?? '—')}: ${f.attempts} marta, ${f.addresses} manzildan · oxirgi ${fmtTime(f.lastAt)}`);
  await ctx.reply(lines.join('\n'), { parse_mode: 'HTML', reply_markup: menu() });
}

async function sendErrors(ctx: Ctx) {
  const items = (await listErrors({ limit: 10 })).filter((e) => !e.resolvedAt);
  if (!items.length) return void (await ctx.reply('Ochiq xatolar yo‘q. 🟢', { reply_markup: menu() }));
  for (const e of items) {
    await ctx.reply(`<b>${esc(e.source)}</b> · ${e.count} marta · oxirgi ${fmtTime(e.lastAt)}\n${esc(e.path ?? '')}\n<code>${esc(e.message.slice(0, 600))}</code>`, {
      parse_mode: 'HTML',
      reply_markup: new InlineKeyboard().text('✅ Hal qilindi', `pe:resolve:${e.id}`),
    });
  }
}

async function sendPayments(ctx: Ctx) {
  const o = await platform.platformOverview();
  await ctx.reply(
    [
      '<b>💳 Obunalar va to‘lovlar</b> (jami ko‘rsatkichlar)',
      `Faol Premium obunalar: ${o.premium.activeSubscriptions}`,
      `Bugun tasdiqlangan to‘lovlar: ${o.premium.paidToday.count} · ${o.premium.paidToday.som.toLocaleString('ru-RU')} so‘m`,
      `30 kunda: ${o.premium.paid30Days.count} · ${o.premium.paid30Days.som.toLocaleString('ru-RU')} so‘m`,
      `Tekshirilishi kerak bo‘lgan cheklar: ${o.premium.openPaymentRequests}`,
      `<i>Ism-familiyalar bilan ro‘yxat: «${T.requests}», «${T.receipts}», «${T.subs}».</i>`,
    ].join('\n'),
    { parse_mode: 'HTML', reply_markup: menu() },
  );
}

const ROLE_BOT: Record<string, string> = { admin: 'Ma’muriyat boti', teacher: 'O‘qituvchi boti', student: 'O‘quvchi boti', parent: 'Ota-ona boti' };

/** One line per bot of this process — its real state, not what its token promises; no token, no «ishlayapti». */
function botLine(b: { configured: boolean; state: string; username: string | null; error: string | null; standby?: boolean }, what: string, tokenVar: string) {
  if (!b.configured) return `⚪️ ${what}: o‘chiq — ${tokenVar} yo‘q`;
  if (b.state === 'running') return `🟢 ${what}: @${esc(b.username ?? '—')} — ishlayapti`;
  if (b.standby) return `🟡 ${what}: boshqa jarayonda ishlab turibdi (kutmoqda)`;
  return `🔴 ${what}: ${esc(b.error ?? 'ishlamayapti')}`;
}

async function sendServer(ctx: Ctx) {
  const h = await serviceHealth();
  const roles = botSummary();
  const shared = roles.filter((b) => b.configured && b.shared);
  const lines = [
    `<b>🤖 Botlar holati</b> · Server: ${h.status === 'ok' ? '🟢 hammasi joyida' : h.status === 'degraded' ? '🟡 qisman' : '🔴 ishlamayapti'}`,
    botLine({ ...platformBotSummary(), standby: false }, 'Premium va Super Admin boti', 'TELEGRAM_ADMIN_BOT_TOKEN'),
    // @user28_cod_bot: the codes bot — and, when roles have no bots of their own, the bot for those roles too.
    botLine(
      { ...generalSummary(), error: generalSummary().problem },
      shared.length ? `Tasdiqlash kodlari va rollar boti (${shared.map((b) => ROLE_BOT[b.role]?.replace(' boti', '')).join(', ')})` : 'Tasdiqlash kodlari boti',
      'TELEGRAM_BOT_TOKEN',
    ),
    ...roles.filter((b) => !b.shared).map((b) => botLine(b, ROLE_BOT[b.role] ?? b.role, `BOT_${b.role.toUpperCase()}_TOKEN`)),
    `${mark(h.checks.database === 'ok' ? 'ok' : 'down')} Baza · ${mark(h.checks.ai)} AI: ${h.checks.ai}`,
    `Ishlash vaqti: ${Math.round(h.uptimeSec / 60)} daqiqa`,
    h.missingConfig.length ? `Yetishmayotgan sozlamalar: ${h.missingConfig.join(', ')}` : '',
  ].filter(Boolean);
  await ctx.reply(lines.join('\n'), { parse_mode: 'HTML', reply_markup: menu() });
}

async function sendHelp(ctx: Ctx) {
  await ctx.reply(
    [
      '<b>Super Admin paneli</b> — faqat platforma egasi uchun (shu chat va saytda bog‘langan Telegram akkaunt).',
      `${T.manage} — foydalanuvchini ichki ID yoki Telegram ID bo‘yicha topish; bepul Premium berish, uzaytirish, muddatini o‘zgartirish, bekor qilish (sabab va tasdiq bilan), obuna tarixi`,
      `${T.subs} — Premiumi bor foydalanuvchilar`,
      `${T.requests} — kutilayotgan, tasdiqlangan, rad etilgan to‘lov arizalari; ${T.receipts} — chekni tasdiqlash yoki rad etish`,
      `${T.status} — foydalanuvchilar, Premium (to‘lovli / bepul), to‘lovlar; ${T.bots} — har bir botning haqiqiy holati`,
      `${T.plans} — tarif narxlari; ${T.card} — to‘lov kartasi; ${T.audit} — kim, qachon, nima qildi`,
      `${T.apps} — yangi maktablar; ${T.security} — noto‘g‘ri kirishlar; ${T.errors} — server xatolari`,
      'Ogohlantirishlar (yangi chek, yangi ariza, yangi xato, zaxira xatosi, ko‘p noto‘g‘ri kirish) o‘zi keladi.',
    ].join('\n'),
    { parse_mode: 'HTML', reply_markup: menu() },
  );
}

async function publish(error: string | null = state.error) {
  state.error = error;
  await saveBotStatus([{ role: 'super_admin', configured: Boolean(env.TELEGRAM_ADMIN_BOT_TOKEN), state: state.state, mode: env.TELEGRAM_MODE, username: state.username, error }]).catch(
    () => undefined,
  );
}

/** Starts the platform bot when configured (polling or webhook); never blocks or breaks the role bots. */
export async function startPlatformBot(http: FastifyInstance): Promise<void> {
  const token = env.TELEGRAM_ADMIN_BOT_TOKEN;
  if (!token || env.TELEGRAM_MODE === 'off') return;
  // Without the owner chat the bot still sells Premium and takes administrators' decisions.
  if (!allowedChat()) console.warn('[bot:platform] TELEGRAM_ADMIN_CHAT_ID yozilmagan — platforma egasi menyusi o‘chiq; Premium savdosi ishlaydi');
  const bot = buildPlatformBot(token);
  state.bot = bot;
  setPlatformSender(async (chatId, html) => void (await bot.api.sendMessage(chatId, html, { parse_mode: 'HTML' })));
  const connect = async () => {
    for (let attempt = 0; !state.stopped; attempt++) {
      try {
        const me = await bot.api.getMe();
        bot.botInfo = me;
        state.username = me.username;
        void saveBotProfile('premium', me.username).catch(() => undefined);
        // The account bot's name pointing at this very bot (TELEGRAM_BOT_TOKEN once held this bot's token too)
        // would send people's «Telegram akkauntini bog‘lash» links here, where nothing answers them: forget it,
        // so the site says the account bot is not running until a real one reports itself.
        void botUsername('account')
          .then((account) => (account === me.username ? saveBotProfile('account', null) : undefined))
          .catch(() => undefined);
        if (env.TELEGRAM_MODE === 'webhook') {
          await bot.api.setWebhook(`${env.TELEGRAM_WEBHOOK_BASE_URL}${PLATFORM_WEBHOOK_PATH}`, { secret_token: env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ['message', 'callback_query'] });
          state.state = 'running';
          await publish(null);
          console.log(`[bot:platform] @${me.username} ready (webhook)`);
          return;
        }
        const id = botIdOf(token);
        if (id !== null && !(await claimPolling(id))) {
          await publish('bu bot shu bazaga ulangan boshqa jarayonda ishlab turibdi');
          return;
        }
        await bot.api.deleteWebhook();
        await bot.start({
          allowed_updates: ['message', 'callback_query'],
          onStart: () => {
            state.state = 'running';
            void publish(null);
            console.log(`[bot:platform] @${me.username} ready (polling)`);
          },
        });
        return;
      } catch (err) {
        if (state.stopped) return;
        state.state = 'error';
        const msg = redactSecrets(err instanceof Error ? err.message : String(err), [token]);
        console.error(`[bot:platform] ${msg}`);
        await publish(msg.slice(0, 300));
        if (/401|Unauthorized|Not Found/i.test(msg)) return;
        await new Promise((r) => setTimeout(r, Math.min(60_000, 2_000 * 2 ** Math.min(attempt, 5))));
      }
    }
  };
  if (env.TELEGRAM_MODE === 'webhook') http.post(PLATFORM_WEBHOOK_PATH, webhookCallback(bot, 'fastify', { secretToken: env.TELEGRAM_WEBHOOK_SECRET, onTimeout: 'return', timeoutMilliseconds: 9_000 }));
  void connect();
}

export async function stopPlatformBot(): Promise<void> {
  state.stopped = true;
  setPlatformSender(null);
  if (state.bot?.isRunning()) await state.bot.stop().catch(() => undefined);
  state.state = 'stopped';
  await publish();
}

/** The Premium bot sends what is queued for it (order results, expired orders). */
export async function flushPremiumOutbox(): Promise<void> {
  if (state.bot && state.state === 'running') await flushOutbox('premium', state.bot.api);
}
