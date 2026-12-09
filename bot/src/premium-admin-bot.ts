/**
 * The platform owner's Premium management in @super_adminuz_bot (behind the owner check of
 * platform-bot.ts: the configured chat and a Telegram account linked to an active SUPER_ADMIN, checked on
 * every update and every button).
 *
 *   «🔎 ID orqali boshqarish» → an action → the person's ID (internal user id or Telegram id — never a
 *   username) → their card → «Davom etish» → the length (1 oy · 2 oy · 1 yil · 3 yil · maxsus) or the new
 *   end date → the reason → a summary with «Tasdiqlash» → one transaction in core (premium-admin.ts).
 *
 * Also: all subscriptions, payment requests by state, receipts waiting for a decision, statistics, the
 * bots' state, the card, the tariff prices and the audit. Every confirmation carries a one-time key, so a
 * double tap or a redelivered update changes nothing twice; nothing typed here is logged.
 */
import { randomBytes } from 'node:crypto';
import { type Bot, type Context, InlineKeyboard } from 'grammy';
import { withSchool } from '@m28/core/db/index.js';
import { DEFAULT_SCHOOL_ID } from '@m28/core/db/schema.js';
import { manualPaymentSettings as schoolCard, reviewQueue, updateManualPaymentSettings as saveSchoolCard } from '@m28/core/services/payment-requests.js';
import {
  activePremiumList,
  adminCancelPremium,
  adminChangePremiumEnd,
  adminGrantPremium,
  durationText,
  findPremiumUsers,
  fmtDate,
  FOUND_BY_LABEL,
  GRANT_PRESETS,
  parseCustomDuration,
  parseEndDate,
  paymentRequestLines,
  premiumAuditLog,
  premiumHistory,
  premiumUserCard,
  type Duration,
  type FoundBy,
  type PremiumUserCard,
} from '@m28/core/services/premium-admin.js';
import { listPlans, updatePlan } from '@m28/core/services/subscriptions.js';
import { esc } from './format.js';
import { sendOrderTo } from './premium-bot.js';

// The card in this menu is 28-Global maktabs (the platform's own school): each school keeps its own card in its
// settings, and the owner works in platform mode, so the school is named here (docs/MULTI_SCHOOL.md).
const manualPaymentSettings = () => withSchool(DEFAULT_SCHOOL_ID, () => schoolCard());
const updateManualPaymentSettings = (...args: Parameters<typeof saveSchoolCard>) => withSchool(DEFAULT_SCHOOL_ID, () => saveSchoolCard(...args));

type Owner = { id: string; fullName: string };
type Ctx = Context & { owner?: Owner };

type Intent = 'find' | 'grant' | 'extend' | 'change' | 'cancel' | 'history' | 'info';
type Target = { userId: string; foundBy: FoundBy; lookup: string };
type Wait = { at: number } & (
  | { kind: 'id'; intent: Intent }
  | { kind: 'custom'; intent: 'grant' | 'extend'; target: Target }
  | { kind: 'date'; target: Target }
  | { kind: 'reason'; intent: 'grant' | 'extend' | 'change' | 'cancel'; target: Target; duration?: Duration; until?: string; shortened?: boolean }
  | { kind: 'card-number' }
  | { kind: 'card-holder'; number: string }
  | { kind: 'price'; planId: string }
);
type Pending = { chatId: number; at: number; done?: string } & (
  | { kind: 'grant' | 'extend'; target: Target; duration: Duration; reason: string }
  | { kind: 'change'; target: Target; until: string; reason: string }
  | { kind: 'cancel'; target: Target; reason: string }
  | { kind: 'card'; number: string; holder: string | null }
  | { kind: 'card-toggle'; enabled: boolean }
  | { kind: 'price'; planId: string; priceSom: number }
);

/** Omit for each member of a union (TypeScript's Omit would keep only the common keys). */
type DistOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

const TTL_MS = 15 * 60_000;
/** What this chat is asked to type next (an ID, a length, a date, a reason, a card, a price). */
const waits = new Map<number, Wait>();
/** Confirmations shown, by their one-time key (kept after use, so a second tap is answered honestly). */
const pending = new Map<string, Pending>();
/** How each shown person was found in this chat («chat:userId»), for the history. */
const found = new Map<string, Target>();

const INTENT_CODE: Record<string, Intent> = { f: 'find', g: 'grant', e: 'extend', c: 'change', x: 'cancel', h: 'history', i: 'info' };
const CODE_OF = Object.fromEntries(Object.entries(INTENT_CODE).map(([k, v]) => [v, k])) as Record<Intent, string>;
const UUID = '[0-9a-f-]{36}';
const som = (n: number) => `${n.toLocaleString('ru-RU').replace(/,/g, ' ')} so‘m`;
const fmtTime = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const maskCard = (n: string | null) => (n ? `${n.slice(0, 4)} •••• •••• ${n.slice(-4)}` : '—');

function prune(now = Date.now()) {
  for (const [k, w] of waits) if (now - w.at > TTL_MS) waits.delete(k);
  for (const [k, p] of pending) if (now - p.at > 2 * TTL_MS) pending.delete(k);
  if (found.size > 500) found.clear();
}

let onWait: (chatId: number) => void = () => undefined;

function wait(chatId: number, w: DistOmit<Wait, 'at'>) {
  prune();
  onWait(chatId);
  waits.set(chatId, { ...w, at: Date.now() } as Wait);
}

/** A menu button pressed in the middle of a step: the step is dropped (the button's own answer follows). */
export function dropPremiumWait(chatId: number) {
  waits.delete(chatId);
}

function confirmKey(chatId: number, p: DistOmit<Pending, 'at' | 'chatId' | 'done'>): string {
  prune();
  const key = randomBytes(9).toString('base64url');
  pending.set(key, { ...p, chatId, at: Date.now() } as Pending);
  return key;
}

const targetOf = (chatId: number, userId: string): Target => found.get(`${chatId}:${userId}`) ?? { userId, foundBy: 'user_id', lookup: userId };

async function failed(ctx: Ctx, e: unknown) {
  const msg = e instanceof Error ? e.message : 'Xatolik yuz berdi';
  if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: msg.slice(0, 190), show_alert: true }).catch(() => undefined);
  else await ctx.reply(`⚠️ ${esc(msg)}`, { parse_mode: 'HTML' });
}

// ---------------------------------------------------------------- texts

function premiumLine(c: PremiumUserCard): string {
  if (c.premium.byRole) return '✅ rolga bepul (doimiy)';
  if (!c.premium.active) return '❌ yo‘q';
  return `✅ faol — ${esc(c.premium.title ?? 'Premium')}, ${fmtDate(c.premium.startsAt)} → ${fmtDate(c.premium.until)} (${c.premium.daysLeft} kun)`;
}

/** The person as the owner sees them before any change (nothing private beyond this). */
export function personCard(c: PremiumUserCard, how?: FoundBy): string {
  return [
    `👤 <b>${esc(c.fullName)}</b>`,
    `Ichki ID: <code>${c.id}</code>`,
    c.telegram ? `Telegram ID: <code>${c.telegram.id}</code>${c.telegram.username ? ` · @${esc(c.telegram.username)}` : ''}` : 'Telegram: bog‘lanmagan',
    `Rol: ${esc(c.roleLabel)} · login: <code>${esc(c.login)}</code>`,
    `Maktab: ${esc(c.school)}`,
    `Akkaunt: ${c.isActive ? '🟢' : '🔴'} ${esc(c.statusLabel)}`,
    `Premium: ${premiumLine(c)}`,
    how ? `<i>Topildi: ${FOUND_BY_LABEL[how]} orqali</i>` : '',
    c.notEligible ? `ℹ️ ${esc(c.notEligible)}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function actionsKeyboard(c: PremiumUserCard) {
  const kb = new InlineKeyboard();
  if (c.eligible) {
    kb.text('🎁 Premium berish', `pm:go:g:${c.id}`).text('➕ Uzaytirish', `pm:go:e:${c.id}`).row();
    if (c.premium.active) kb.text('✏️ Muddatni o‘zgartirish', `pm:go:c:${c.id}`).text('⛔️ Bekor qilish', `pm:go:x:${c.id}`).row();
  }
  kb.text('📜 Obuna tarixi', `pm:go:h:${c.id}`);
  return kb;
}

const ASK_ID = [
  'Foydalanuvchi <b>ID raqamini</b> yuboring:',
  '• ichki ID — 36 belgili, masalan <code>3f2a9c1e-…</code> (saytdagi Premium sahifasida va to‘lov kartochkasida bor);',
  '• yoki Telegram ID — faqat raqamlar.',
  'Telegram username qabul qilinmaydi (u o‘zgarishi mumkin). Bekor qilish: /bekor',
].join('\n');

const INTENT_TITLE: Record<Intent, string> = {
  find: '🔎 ID orqali foydalanuvchini topish',
  grant: '🎁 Premium berish (bepul)',
  extend: '➕ Premium muddatini uzaytirish',
  change: '✏️ Premium muddatini o‘zgartirish',
  cancel: '⛔️ Premiumni bekor qilish',
  history: '📜 Obuna tarixi',
  info: 'ℹ️ Foydalanuvchi ma’lumotlari',
};

// ---------------------------------------------------------------- menus the platform bot shows

export async function sendManageMenu(ctx: Ctx) {
  const kb = new InlineKeyboard()
    .text(INTENT_TITLE.find, 'pm:ask:find')
    .row()
    .text('🎁 Premium berish', 'pm:ask:grant')
    .text('➕ Uzaytirish', 'pm:ask:extend')
    .row()
    .text('✏️ Muddatni o‘zgartirish', 'pm:ask:change')
    .text('⛔️ Bekor qilish', 'pm:ask:cancel')
    .row()
    .text('📜 Obuna tarixi', 'pm:ask:history')
    .text('ℹ️ Ma’lumotlar', 'pm:ask:info');
  await ctx.reply(
    '<b>🔎 Foydalanuvchini ID orqali boshqarish</b>\nAmalni tanlang — so‘ng foydalanuvchining ichki ID yoki Telegram ID raqamini yuborasiz. Har bir o‘zgarish tasdiqlangandan keyingina bajariladi va tarixga yoziladi.',
    { parse_mode: 'HTML', reply_markup: kb },
  );
}

export async function sendSubscriptions(ctx: Ctx, offset = 0) {
  const list = await activePremiumList(10, offset);
  if (!list.total) return void (await ctx.reply('Hozir hech kimda Premium yo‘q.'));
  const lines = [`💎 <b>Premium obunalar</b> — hozir ${list.total} kishida (eng yaqin tugaydiganlari birinchi)`];
  const kb = new InlineKeyboard();
  list.items.forEach((p, i) => {
    lines.push(`${offset + i + 1}. ${esc(p.fullName)} — ${esc(p.roleLabel)} · ${fmtDate(p.until)} gacha · ${p.freeNow ? 'bepul' : 'to‘lovli'}`);
    kb.text(`👤 ${p.fullName.slice(0, 28)}`, `pm:go:i:${p.userId}`).row();
  });
  if (offset + list.items.length < list.total) kb.text('Keyingilar ▶️', `pm:subs:${offset + 10}`);
  await ctx.reply(lines.join('\n'), { parse_mode: 'HTML', reply_markup: kb });
}

const REQ_ICON: Record<string, string> = { approved: '✅', rejected: '❌', under_review: '🔎', receipt_submitted: '📨', pending: '📨', waiting_for_receipt: '⏳', created: '🆕', cancelled: '✖️' };

export async function sendRequestsMenu(ctx: Ctx) {
  const waiting = await paymentRequestLines('review', 1);
  const kb = new InlineKeyboard()
    .text(`📥 Kutilayotgan cheklar (${waiting.total})`, 'po:list:review')
    .row()
    .text('✅ Tasdiqlangan', 'po:list:approved')
    .text('❌ Rad etilgan', 'po:list:rejected')
    .row()
    .text('📋 Barcha arizalar', 'po:list:all');
  await ctx.reply('<b>🗂 To‘lov arizalari</b>\nQaysi ro‘yxat kerak?', { parse_mode: 'HTML', reply_markup: kb });
}

/** Receipts waiting for a decision: each with its receipt (protected) and «Tasdiqlash / Rad etish». */
export async function sendWaitingReceipts(ctx: Ctx) {
  const queue = await reviewQueue(10);
  if (!queue.length) return void (await ctx.reply('Tekshiriladigan chek yo‘q. 🟢'));
  for (const o of queue) await sendOrderTo(ctx, ctx.chat!.id, o);
}

async function sendRequestList(ctx: Ctx, status: 'approved' | 'rejected' | 'all') {
  const r = await paymentRequestLines(status, 15);
  const title = status === 'approved' ? '✅ Tasdiqlangan to‘lovlar' : status === 'rejected' ? '❌ Rad etilgan to‘lovlar' : '📋 Barcha to‘lov arizalari';
  if (!r.total) return void (await ctx.reply(`${title}: hali yo‘q.`));
  const lines = [`<b>${title}</b> — jami ${r.total} (oxirgi ${r.items.length} tasi)`];
  for (const x of r.items)
    lines.push(
      `${REQ_ICON[x.status] ?? '•'} №${x.number} · ${esc(x.payerName ?? '—')} · ${esc(x.planTitle)} · ${som(x.amountSom)} · ${fmtTime(x.reviewedAt ?? x.createdAt)}${x.status === 'rejected' && x.reviewNote ? `\n    sabab: ${esc(x.reviewNote)}` : ''}`,
    );
  await ctx.reply(lines.join('\n'), { parse_mode: 'HTML' });
}

export async function sendPlans(ctx: Ctx) {
  const plans = await listPlans(false);
  const kb = new InlineKeyboard();
  for (const p of plans) kb.text(`✏️ ${p.title} narxi`, `po:price:${p.id}`).row();
  await ctx.reply(
    ['<b>🏷 Tariflar</b>', ...plans.map((p) => `${p.isActive ? '🟢' : '⚪️'} ${esc(p.title)} — <b>${som(p.priceSom)}</b>`), '', 'Narx o‘zgarsa, faqat yangi buyurtmalarga ta’sir qiladi.'].join('\n'),
    { parse_mode: 'HTML', reply_markup: kb },
  );
}

export async function sendCard(ctx: Ctx) {
  const s = await manualPaymentSettings();
  const kb = new InlineKeyboard()
    .text('✏️ Kartani o‘zgartirish', 'po:card:edit')
    .row()
    .text(s.enabled ? '⏸ Karta orqali to‘lovni o‘chirish' : '▶️ Karta orqali to‘lovni yoqish', 'po:card:toggle');
  await ctx.reply(
    [
      '<b>💳 To‘lov kartasi</b> — 28-Global maktab (xaridorlarga buyurtma bilan birga ko‘rsatiladi)',
      `Karta: <code>${maskCard(s.cardNumber)}</code>`,
      `Egasi: ${esc(s.cardHolder ?? '—')}`,
      `Bank: ${esc(s.cardBank ?? '—')}`,
      `Holat: ${s.enabled ? '🟢 yoqilgan' : '⚪️ o‘chirilgan'}`,
      '<i>Bot hech qachon CVV, PIN yoki SMS kodni so‘ramaydi.</i>',
    ].join('\n'),
    { parse_mode: 'HTML', reply_markup: kb },
  );
}

export async function sendAudit(ctx: Ctx) {
  const rows = await premiumAuditLog(15);
  if (!rows.length) return void (await ctx.reply('Audit tarixi bo‘sh.'));
  const lines = ['<b>🧾 Audit tarixi</b> — Premium, to‘lovlar, tariflar, karta (oxirgi 15)'];
  for (const r of rows) {
    const meta = (r.meta ?? {}) as Record<string, unknown>;
    const extra = [typeof meta.duration === 'string' ? meta.duration : '', typeof meta.number === 'number' ? `№${meta.number}` : ''].filter(Boolean).join(' · ');
    lines.push(`• ${fmtTime(r.createdAt)} · ${esc(r.label)}${r.targetName ? ` → ${esc(r.targetName)}` : ''}${extra ? ` (${esc(extra)})` : ''} · ${esc(r.actorName ?? 'tizim')}`);
  }
  await ctx.reply(lines.join('\n'), { parse_mode: 'HTML' });
}

async function sendHistory(ctx: Ctx, userId: string) {
  const [card, h] = await Promise.all([premiumUserCard(userId), premiumHistory(userId, 12)]);
  if (!card) return void (await ctx.reply('Foydalanuvchi topilmadi.'));
  const lines = [`📜 <b>Obuna tarixi</b> — ${esc(card.fullName)} (<code>${card.id}</code>)`, `Hozir: ${premiumLine(card)}`];
  lines.push('', '<b>Amallar</b>');
  if (!h.events.length) lines.push('— hali yo‘q');
  for (const e of h.events) {
    const span = `${e.prevUntil ? fmtDate(e.prevUntil) : '—'} → ${e.newUntil ? fmtDate(e.newUntil) : 'yo‘q'}`;
    const len = e.months || e.days ? ` ${durationText(e)} ·` : '';
    lines.push(
      `• ${fmtTime(e.createdAt)} — ${esc(e.label)}:${len} ${span} · ${e.paid ? 'to‘lovli' : 'bepul'}${e.requestNumber ? ` · ariza №${e.requestNumber}` : ''} · ${esc(e.actorName ?? '—')}${e.foundBy ? ` · ${FOUND_BY_LABEL[e.foundBy as FoundBy] ?? e.foundBy} orqali` : ''}${e.reason ? `\n    sabab: ${esc(e.reason)}` : ''}`,
    );
  }
  lines.push('', '<b>Davrlar</b>');
  if (!h.periods.length) lines.push('— hali yo‘q');
  for (const p of h.periods)
    lines.push(
      `• ${esc(p.title)}${p.paymentNumber ? ` (to‘lov №${p.paymentNumber}${p.amountSom !== null ? `, ${som(p.amountSom)}` : ''})` : ''}: ${fmtDate(p.startsAt)} → ${fmtDate(p.endsAt)}${p.cancelledAt ? ` — bekor qilingan${p.cancelReason ? `: ${esc(p.cancelReason)}` : ''}` : ''}`,
    );
  await ctx.reply(lines.join('\n').slice(0, 4000), { parse_mode: 'HTML' });
}

// ---------------------------------------------------------------- the flows

async function showPerson(ctx: Ctx, card: PremiumUserCard, intent: Intent, target: Target) {
  found.set(`${ctx.chat!.id}:${card.id}`, target);
  if (intent === 'history') {
    await ctx.reply(personCard(card, target.foundBy), { parse_mode: 'HTML' });
    return sendHistory(ctx, card.id);
  }
  if (intent === 'find' || intent === 'info') return void (await ctx.reply(personCard(card, target.foundBy), { parse_mode: 'HTML', reply_markup: actionsKeyboard(card) }));
  const kb = new InlineKeyboard().text('▶️ Davom etish', `pm:go:${CODE_OF[intent]}:${card.id}`).text('✖️ Bekor', 'pm:stop');
  await ctx.reply(`${personCard(card, target.foundBy)}\n\n${INTENT_TITLE[intent]} — to‘g‘ri foydalanuvchimi? «Davom etish» ni bosing.`, { parse_mode: 'HTML', reply_markup: kb });
}

async function onId(ctx: Ctx, intent: Intent, text: string) {
  let r: Awaited<ReturnType<typeof findPremiumUsers>>;
  try {
    r = await findPremiumUsers(text);
  } catch (e) {
    return failed(ctx, e); // still waiting for an ID
  }
  if (!r.users.length) return void (await ctx.reply(`Bu ${FOUND_BY_LABEL[r.foundBy]} bo‘yicha foydalanuvchi topilmadi. Boshqa ID yuboring yoki /bekor.`));
  waits.delete(ctx.chat!.id);
  if (r.users.length === 1) return showPerson(ctx, r.users[0]!, intent, { userId: r.users[0]!.id, foundBy: r.foundBy, lookup: r.lookup });
  // One Telegram account linked to several people (a parent and a child on one phone): pick.
  const kb = new InlineKeyboard();
  for (const u of r.users) {
    found.set(`${ctx.chat!.id}:${u.id}`, { userId: u.id, foundBy: r.foundBy, lookup: r.lookup });
    kb.text(`👤 ${u.fullName.slice(0, 24)} (${u.roleLabel})`, `pm:pick:${CODE_OF[intent]}:${u.id}`).row();
  }
  await ctx.reply(`Bu Telegram ID ${r.users.length} ta akkauntga bog‘langan. Kerakli foydalanuvchini tanlang:`, { reply_markup: kb });
}

async function askReason(ctx: Ctx, w: Extract<Wait, { kind: 'reason' }>) {
  wait(ctx.chat!.id, w);
  const hint =
    w.intent === 'cancel'
      ? 'Bekor qilish sababini yozing (foydalanuvchiga ham aytiladi). To‘lov yozuvlari o‘chirilmaydi.'
      : 'Sababini yozing (masalan: «Olimpiada g‘olibi», «Ijtimoiy yordam», «Texnik nosozlik uchun kompensatsiya»). Tarixga yoziladi.';
  await ctx.reply(`${hint}\nBekor qilish: /bekor`);
}

async function confirmChange(ctx: Ctx, w: Extract<Wait, { kind: 'reason' }>, reason: string) {
  const chatId = ctx.chat!.id;
  const card = await premiumUserCard(w.target.userId);
  if (!card) return void (await ctx.reply('Foydalanuvchi topilmadi.'));
  const who = `👤 ${esc(card.fullName)} · <code>${card.id}</code>`;
  const now = `Hozir: ${premiumLine(card)}`;
  let key: string;
  let lines: string[];
  if (w.intent === 'grant' || w.intent === 'extend') {
    const d = w.duration!;
    key = confirmKey(chatId, { kind: w.intent, target: w.target, duration: d, reason });
    const from = card.premium.active && !card.premium.byRole ? `hozirgi Premium tugagach (${fmtDate(card.premium.until)})` : 'bugundan';
    lines = [
      `<b>Tasdiqlang — ${w.intent === 'grant' ? '🎁 Premium berish' : '➕ Uzaytirish'}</b> (bepul, ADMIN_GRANTED)`,
      who,
      now,
      `Muddat: <b>${durationText(d)}</b>, ${from} boshlanadi`,
      `Sabab: ${esc(reason)}`,
    ];
  } else if (w.intent === 'change') {
    key = confirmKey(chatId, { kind: 'change', target: w.target, until: w.until!, reason });
    lines = [
      '<b>Tasdiqlang — ✏️ Muddatni o‘zgartirish</b>',
      who,
      now,
      `Yangi tugash sanasi: <b>${fmtDate(parseEndDate(w.until!).endsAt)}</b> (shu kun oxirigacha)`,
      w.shortened ? '⚠️ Muddat QISQARADI — keyingi davrlar bekor qilinadi (to‘lov yozuvlari saqlanadi).' : 'Muddat uzayadi (qo‘shilgan qismi bepul).',
      `Sabab: ${esc(reason)}`,
    ];
  } else {
    key = confirmKey(chatId, { kind: 'cancel', target: w.target, reason });
    lines = ['<b>Tasdiqlang — ⛔️ Premiumni bekor qilish</b>', who, now, 'Premium hoziroq to‘xtaydi; to‘lovlar tarixi saqlanadi.', `Sabab: ${esc(reason)}`];
  }
  const kb = new InlineKeyboard().text(w.intent === 'cancel' ? '✅ Ha, bekor qilaman' : '✅ Tasdiqlash', `pm:do:${key}`).text('✖️ Yo‘q', `pm:no:${key}`);
  await ctx.reply(lines.join('\n'), { parse_mode: 'HTML', reply_markup: kb });
}

/** Text the owner types while a step waits for it; anything else goes on to the platform bot. */
async function onText(ctx: Ctx, w: Wait, text: string) {
  const chatId = ctx.chat!.id;
  switch (w.kind) {
    case 'id':
      return onId(ctx, w.intent, text);
    case 'custom': {
      let d: Duration;
      try {
        d = parseCustomDuration(text);
      } catch (e) {
        return failed(ctx, e);
      }
      return askReason(ctx, { kind: 'reason', intent: w.intent, target: w.target, duration: d, at: Date.now() });
    }
    case 'date': {
      try {
        const { endsAt } = parseEndDate(text);
        if (endsAt.getTime() <= Date.now()) throw new Error('Sana kelajakda bo‘lsin. Premiumni hoziroq to‘xtatish uchun «Bekor qilish».');
        const card = await premiumUserCard(w.target.userId);
        const shortened = Boolean(card?.premium.until && endsAt.getTime() < new Date(card.premium.until).getTime());
        return askReason(ctx, { kind: 'reason', intent: 'change', target: w.target, until: text.trim(), shortened, at: Date.now() });
      } catch (e) {
        return failed(ctx, e);
      }
    }
    case 'reason': {
      if (text.trim().length < 3) return void (await ctx.reply('Sabab kamida 3 belgi bo‘lsin. Qaytadan yozing yoki /bekor.'));
      waits.delete(chatId);
      return confirmChange(ctx, w, text.trim().replace(/\s+/g, ' ').slice(0, 300));
    }
    case 'card-number': {
      const n = text.replace(/[\s-]+/g, '');
      if (!/^\d{16}$/.test(n)) return void (await ctx.reply('Karta raqami 16 ta raqam bo‘lsin. Qaytadan yuboring yoki /bekor.'));
      wait(chatId, { kind: 'card-holder', number: n });
      // The typed number stays only in this chat; it is never logged.
      return void (await ctx.reply('Karta egasining ismini yozing (masalan «ALIYEV VALI») yoki «-» — o‘zgartirmaslik uchun.'));
    }
    case 'card-holder': {
      waits.delete(chatId);
      const holder = text.trim() === '-' ? null : text.trim().slice(0, 120);
      const key = confirmKey(chatId, { kind: 'card', number: w.number, holder });
      const kb = new InlineKeyboard().text('✅ Saqlash', `pm:do:${key}`).text('✖️ Yo‘q', `pm:no:${key}`);
      return void (await ctx.reply(`Yangi karta: <code>${maskCard(w.number)}</code>\nEgasi: ${esc(holder ?? '(o‘zgarmaydi)')}\nSaqlaymizmi? Yangi buyurtmalarda shu karta ko‘rsatiladi.`, {
        parse_mode: 'HTML',
        reply_markup: kb,
      }));
    }
    case 'price': {
      const price = Number(text.replace(/[\s,.]+/g, ''));
      if (!Number.isInteger(price) || price < 1000 || price > 100_000_000) return void (await ctx.reply('Narxni so‘mda butun son bilan yozing (1 000 dan 100 000 000 gacha), masalan 25000.'));
      waits.delete(chatId);
      const plan = (await listPlans(false)).find((p) => p.id === w.planId);
      if (!plan) return void (await ctx.reply('Tarif topilmadi.'));
      const key = confirmKey(chatId, { kind: 'price', planId: plan.id, priceSom: price });
      const kb = new InlineKeyboard().text('✅ Tasdiqlash', `pm:do:${key}`).text('✖️ Yo‘q', `pm:no:${key}`);
      return void (await ctx.reply(`${esc(plan.title)}: ${som(plan.priceSom)} → <b>${som(price)}</b>\nTasdiqlaysizmi? Avval to‘langanlar o‘zgarmaydi.`, { parse_mode: 'HTML', reply_markup: kb }));
    }
  }
}

/** Carries out one confirmed change — once (the key is the operation key in the database too). */
async function execute(ctx: Ctx, key: string, p: Pending): Promise<string> {
  const actor = ctx.owner!.id;
  const opKey = `tg:${key}`;
  switch (p.kind) {
    case 'grant':
    case 'extend': {
      const r = await adminGrantPremium(actor, { userId: p.target.userId, duration: p.duration, reason: p.reason, foundBy: p.target.foundBy, lookup: p.target.lookup, opKey, kind: p.kind });
      return `${r.already ? 'Bu amal allaqachon bajarilgan.' : `✅ ${p.kind === 'grant' ? 'Premium berildi' : 'Premium uzaytirildi'} (bepul).`} Premium endi <b>${fmtDate(r.newUntil)}</b> gacha. Foydalanuvchiga xabar yuborildi.`;
    }
    case 'change': {
      const r = await adminChangePremiumEnd(actor, { userId: p.target.userId, until: p.until, reason: p.reason, foundBy: p.target.foundBy, lookup: p.target.lookup, opKey });
      return `${r.already ? 'Bu amal allaqachon bajarilgan.' : '✅ Muddat o‘zgartirildi.'} ${fmtDate(r.prevUntil)} → <b>${fmtDate(r.newUntil)}</b>. Foydalanuvchiga xabar yuborildi.`;
    }
    case 'cancel': {
      const r = await adminCancelPremium(actor, { userId: p.target.userId, reason: p.reason, foundBy: p.target.foundBy, lookup: p.target.lookup, opKey });
      return `${r.already ? 'Bu amal allaqachon bajarilgan.' : '✅ Premium bekor qilindi.'} (Edi: ${fmtDate(r.prevUntil)} gacha.) To‘lov yozuvlari saqlandi, foydalanuvchiga sababi bilan xabar yuborildi.`;
    }
    case 'card': {
      const s = await manualPaymentSettings();
      const saved = await updateManualPaymentSettings(actor, { enabled: s.enabled, cardNumber: p.number, cardHolder: p.holder ?? s.cardHolder, cardBank: s.cardBank, instructions: s.instructions });
      return `✅ Karta saqlandi: <code>${maskCard(saved.cardNumber)}</code>${saved.cardHolder ? `, ${esc(saved.cardHolder)}` : ''}.`;
    }
    case 'card-toggle': {
      const s = await manualPaymentSettings();
      const saved = await updateManualPaymentSettings(actor, { enabled: p.enabled, cardHolder: s.cardHolder, cardBank: s.cardBank, instructions: s.instructions });
      return saved.enabled ? '✅ Karta orqali to‘lov yoqildi.' : '⏸ Karta orqali to‘lov o‘chirildi — yangi buyurtma ochilmaydi.';
    }
    case 'price': {
      const plan = await updatePlan(actor, p.planId, { priceSom: p.priceSom });
      return `✅ ${esc(plan.title)} narxi: <b>${som(plan.priceSom)}</b>.`;
    }
  }
}

/**
 * Registers the owner's Premium handlers; call after the owner check (ctx.owner is set) and after the
 * menu buttons' handlers. `opts.onWait` — a step starts asking for text in this chat (the platform bot
 * drops its own pending question then).
 */
export function registerPremiumAdmin(bot: Bot<Ctx>, opts: { onWait?: (chatId: number) => void } = {}) {
  onWait = opts.onWait ?? (() => undefined);
  bot.command('bekor', async (ctx, next) => {
    if (!waits.has(ctx.chat.id)) return next();
    waits.delete(ctx.chat.id);
    await ctx.reply('Bekor qilindi — hech narsa o‘zgarmadi.');
  });

  bot.callbackQuery(/^pm:ask:(find|grant|extend|change|cancel|history|info)$/, async (ctx) => {
    const intent = ctx.match[1] as Intent;
    wait(ctx.chat!.id, { kind: 'id', intent });
    await ctx.answerCallbackQuery();
    await ctx.reply(`<b>${INTENT_TITLE[intent]}</b>\n${ASK_ID}`, { parse_mode: 'HTML' });
  });

  bot.callbackQuery(new RegExp(`^pm:pick:([fgecxhi]):(${UUID})$`), async (ctx) => {
    const card = await premiumUserCard(ctx.match[2]!);
    await ctx.answerCallbackQuery();
    if (!card) return void (await ctx.reply('Foydalanuvchi topilmadi.'));
    await showPerson(ctx, card, INTENT_CODE[ctx.match[1]!]!, targetOf(ctx.chat!.id, card.id));
  });

  bot.callbackQuery(new RegExp(`^pm:go:([gecxhi]):(${UUID})$`), async (ctx) => {
    const chatId = ctx.chat!.id;
    const intent = INTENT_CODE[ctx.match[1]!]!;
    const card = await premiumUserCard(ctx.match[2]!);
    if (!card) return void (await ctx.answerCallbackQuery({ text: 'Foydalanuvchi topilmadi', show_alert: true }));
    const target = targetOf(chatId, card.id);
    if (intent === 'history') {
      await ctx.answerCallbackQuery();
      return sendHistory(ctx, card.id);
    }
    if (intent === 'info') {
      await ctx.answerCallbackQuery();
      return void (await ctx.reply(personCard(card, target.foundBy), { parse_mode: 'HTML', reply_markup: actionsKeyboard(card) }));
    }
    if (!card.eligible) return void (await ctx.answerCallbackQuery({ text: (card.notEligible ?? 'Bu foydalanuvchiga Premium berilmaydi').slice(0, 190), show_alert: true }));
    if (intent === 'grant' || intent === 'extend') {
      await ctx.answerCallbackQuery();
      const k = CODE_OF[intent];
      const kb = new InlineKeyboard();
      GRANT_PRESETS.forEach((p, i) => {
        kb.text(p.label, `pm:dur:${k}:${p.key}:${card.id}`);
        if (i % 2 === 1) kb.row();
      });
      kb.text('✍️ Maxsus muddat', `pm:dur:${k}:cu:${card.id}`);
      const now = card.premium.active ? `Hozirgi Premium ${fmtDate(card.premium.until)} gacha — yangi muddat shunga qo‘shiladi.` : 'Premium yo‘q — yangi muddat bugundan boshlanadi.';
      return void (await ctx.reply(`${intent === 'grant' ? '🎁 Premium berish (bepul)' : '➕ Uzaytirish'} — ${esc(card.fullName)}\n${now}\nMuddatni tanlang:`, {
        parse_mode: 'HTML',
        reply_markup: kb,
      }));
    }
    if (!card.premium.active) return void (await ctx.answerCallbackQuery({ text: 'Faol Premium yo‘q — avval «Premium berish»', show_alert: true }));
    await ctx.answerCallbackQuery();
    if (intent === 'change') {
      wait(chatId, { kind: 'date', target });
      return void (await ctx.reply(`✏️ ${esc(card.fullName)}: hozir ${fmtDate(card.premium.until)} gacha.\nYangi tugash sanasini yuboring (KK.OO.YYYY, masalan 31.12.2026). Bekor qilish: /bekor`, {
        parse_mode: 'HTML',
      }));
    }
    return askReason(ctx, { kind: 'reason', intent: 'cancel', target, at: Date.now() });
  });

  bot.callbackQuery(new RegExp(`^pm:dur:([ge]):(1m|2m|1y|3y|cu):(${UUID})$`), async (ctx) => {
    const chatId = ctx.chat!.id;
    const intent = ctx.match[1] === 'g' ? 'grant' : 'extend';
    const card = await premiumUserCard(ctx.match[3]!);
    if (!card?.eligible) return void (await ctx.answerCallbackQuery({ text: (card?.notEligible ?? 'Foydalanuvchi topilmadi').slice(0, 190), show_alert: true }));
    await ctx.answerCallbackQuery();
    const target = targetOf(chatId, card.id);
    if (ctx.match[2] === 'cu') {
      wait(chatId, { kind: 'custom', intent, target });
      return void (await ctx.reply('✍️ Maxsus muddat: son va birligini yozing — masalan «10 kun», «3 oy» yoki «1 yil». Bekor qilish: /bekor'));
    }
    const preset = GRANT_PRESETS.find((p) => p.key === ctx.match[2])!;
    await askReason(ctx, { kind: 'reason', intent, target, duration: preset.duration, at: Date.now() });
  });

  bot.callbackQuery(/^pm:do:([A-Za-z0-9_-]{12})$/, async (ctx) => {
    const key = ctx.match[1]!;
    const p = pending.get(key);
    if (!p || p.chatId !== ctx.chat?.id) return void (await ctx.answerCallbackQuery({ text: 'Bu tasdiqlash eskirgan — amalni qaytadan boshlang', show_alert: true }));
    if (p.done) return void (await ctx.answerCallbackQuery({ text: 'Bu amal allaqachon bajarilgan', show_alert: true }));
    try {
      const text = await execute(ctx, key, p);
      p.done = text;
      await ctx.answerCallbackQuery({ text: 'Bajarildi' });
      await ctx.editMessageText(text, { parse_mode: 'HTML' }).catch(async () => void (await ctx.reply(text, { parse_mode: 'HTML' })));
    } catch (e) {
      await failed(ctx, e);
    }
  });

  bot.callbackQuery(/^pm:no:([A-Za-z0-9_-]{12})$/, async (ctx) => {
    const p = pending.get(ctx.match[1]!);
    if (p && !p.done) pending.delete(ctx.match[1]!);
    await ctx.answerCallbackQuery({ text: p?.done ? 'Allaqachon bajarilgan' : 'Bekor qilindi' });
    if (!p?.done) await ctx.editMessageText('Bekor qilindi — hech narsa o‘zgarmadi.').catch(() => undefined);
  });

  bot.callbackQuery('pm:stop', async (ctx) => {
    waits.delete(ctx.chat!.id);
    await ctx.answerCallbackQuery({ text: 'Bekor qilindi' });
    await ctx.editMessageReplyMarkup().catch(() => undefined);
  });

  bot.callbackQuery(/^pm:subs:(\d{1,4})$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await sendSubscriptions(ctx, Number(ctx.match[1]));
  });

  bot.callbackQuery(/^po:list:(review|approved|rejected|all)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const s = ctx.match[1] as 'review' | 'approved' | 'rejected' | 'all';
    if (s === 'review') return sendWaitingReceipts(ctx);
    await sendRequestList(ctx, s);
  });

  bot.callbackQuery(/^po:price:([a-z0-9]{1,10})$/, async (ctx) => {
    const plan = (await listPlans(false)).find((p) => p.id === ctx.match[1]);
    if (!plan) return void (await ctx.answerCallbackQuery({ text: 'Tarif topilmadi', show_alert: true }));
    wait(ctx.chat!.id, { kind: 'price', planId: plan.id });
    await ctx.answerCallbackQuery();
    await ctx.reply(`${esc(plan.title)}: hozir ${som(plan.priceSom)}. Yangi narxni so‘mda yozing (masalan 25000). Bekor qilish: /bekor`, { parse_mode: 'HTML' });
  });

  bot.callbackQuery('po:card:edit', async (ctx) => {
    wait(ctx.chat!.id, { kind: 'card-number' });
    await ctx.answerCallbackQuery();
    await ctx.reply('Yangi karta raqamini yuboring (16 ta raqam). Bekor qilish: /bekor');
  });

  bot.callbackQuery('po:card:toggle', async (ctx) => {
    const s = await manualPaymentSettings();
    if (!s.enabled && !s.cardNumber) return void (await ctx.answerCallbackQuery({ text: 'Avval karta raqamini kiriting', show_alert: true }));
    const key = confirmKey(ctx.chat!.id, { kind: 'card-toggle', enabled: !s.enabled });
    await ctx.answerCallbackQuery();
    const kb = new InlineKeyboard().text('✅ Ha', `pm:do:${key}`).text('✖️ Yo‘q', `pm:no:${key}`);
    await ctx.reply(s.enabled ? 'Karta orqali to‘lovni o‘chirasizmi? Yangi buyurtmalar ochilmaydi (ochiq arizalar ko‘rib chiqilaveradi).' : 'Karta orqali to‘lovni yoqasizmi?', { reply_markup: kb });
  });

  bot.on('message:text', async (ctx, next) => {
    const w = waits.get(ctx.chat.id);
    if (!w || ctx.message.text.startsWith('/')) return next();
    if (Date.now() - w.at > TTL_MS) {
      waits.delete(ctx.chat.id);
      return next();
    }
    await onText(ctx, w, ctx.message.text);
  });
}

/** Tests only: forget what chats were asked (each test starts clean). */
export function resetPremiumAdminForTests() {
  waits.clear();
  pending.clear();
  found.clear();
}
