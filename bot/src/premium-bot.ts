/**
 * The Premium bot's purchase flow (@super_adminuz_bot, TELEGRAM_ADMIN_BOT_TOKEN), in front of the platform
 * owner's own menus (platform-bot.ts).
 *
 *   person (Telegram linked through @user28_cod_bot) → /start → plans → an order with a unique number →
 *   the administrator's card → the receipt (JPG/PNG/PDF) → «Chek yuborildi» → administrators get it here
 *   with «Tasdiqlash» / «Rad etish» (a reason is required) → Premium starts only after approval.
 *
 * Every press re-checks on the server who is pressing (an administrator linked through the account bot,
 * or the platform owner in the owner chat) and the order's current state. The receipt is sent protected
 * from forwarding. The card is shown only together with an order, never logged.
 */
import { Composer, InlineKeyboard, Keyboard, type Context } from 'grammy';
import { db, inSchoolOf, withSchool } from '@m28/core/db/index.js';
import { files, telegramProcessedUpdates } from '@m28/core/db/schema.js';
import { eq } from 'drizzle-orm';
import {
  approvePaymentRequest,
  approverChats,
  cancelPaymentRequest,
  inApproverSchool,
  createBotOrder,
  manualPaymentInfo,
  markPaymentRequestUnderReview,
  myOrders,
  orderDetails,
  PREMIUM_START_PREFIX,
  premiumApprover,
  premiumBotUser,
  rejectPaymentRequest,
  reviewQueue,
  submitBotReceipt,
  type Approver,
  type PremiumBotUser,
} from '@m28/core/services/payment-requests.js';
import { premiumStatus } from '@m28/core/services/subscriptions.js';
import { botUsername, verifiedUserByTelegram } from '@m28/core/services/telegram-identity.js';
import { schoolAccessProblem } from '@m28/core/services/schools.js';
import { downloadFile, incomingFile, sendStoredFile } from './files.js';
import { esc } from './format.js';
import { knowLabels } from './language.js';

type Order = NonNullable<Awaited<ReturnType<typeof orderDetails>>>;
const UUID = '[0-9a-f-]{36}';
const fmtTime = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const som = (n: number) => `${n.toLocaleString('ru-RU').replace(/,/g, ' ')} so‘m`;
const ICON: Record<string, string> = {
  CREATED: '🆕',
  WAITING_FOR_RECEIPT: '⏳',
  RECEIPT_SUBMITTED: '📨',
  UNDER_REVIEW: '🔎',
  APPROVED: '✅',
  REJECTED: '❌',
  CANCELLED: '✖️',
  EXPIRED: '⌛️',
};
/** Chats where the next text is the reason for rejecting this order. */
const awaitingReason = new Map<number, string>();

/** The order as administrators see it (bot message and receipt caption). */
export function orderCard(o: Order): string {
  return [
    `🧾 <b>Buyurtma №${o.number}</b> · ${ICON[o.statusCode] ?? ''} ${esc(o.statusLabel)}`,
    `👤 ${esc(o.payerName ?? '—')} (${esc(o.payerLogin ?? '—')})`,
    `ID: <code>${esc(o.userId ?? '—')}</code>${o.telegramUserId ? ` · Telegram ID: <code>${o.telegramUserId}</code>` : ''}`,
    `💎 ${esc(o.planTitle)} · <b>${som(o.amountSom)}</b>`,
    `🕒 Buyurtma: ${fmtTime(o.createdAt)}${o.receiptSubmittedAt ? ` · chek: ${fmtTime(o.receiptSubmittedAt)}` : ''}`,
  ].join('\n');
}

const decisionKeyboard = (id: string) => new InlineKeyboard().text('✅ To‘lovni tasdiqlash', `pp:ok:${id}`).text('❌ Rad etish', `pp:no:${id}`).row().text('ℹ️ Buyurtma ma’lumotlari', `pp:info:${id}`);

const BUY = '💎 Premium obuna olish';
const ORDERS = '📄 Buyurtmalarim';
/** Always at hand for buyers (a reply keyboard): buy and see one's orders. */
knowLabels([BUY, ORDERS]);
const buyerKeyboard = () => new Keyboard().text(BUY).text(ORDERS).resized().persistent();

async function plansKeyboard(user: PremiumBotUser) {
  const info = await manualPaymentInfo(user);
  const kb = new InlineKeyboard();
  for (const p of info.plans) kb.text(`💎 ${p.title} — ${som(p.priceSom)}`, `pb:plan:${p.id}`).row();
  kb.text(ORDERS, 'pb:orders');
  return { kb, info };
}

/** «Necha muddatga obuna olmoqchisiz?» — the tariffs with their prices. */
async function askPlan(ctx: Context, user: PremiumBotUser) {
  const { kb, info } = await plansKeyboard(user);
  if (!info.cardPaymentsOn) return void (await ctx.reply('⚠️ Karta orqali to‘lov hozircha yoqilmagan — maktab ma’muriyatiga murojaat qiling.'));
  const open = info.requests.find((r) => ['WAITING_FOR_RECEIPT', 'RECEIPT_SUBMITTED', 'UNDER_REVIEW'].includes(r.statusCode));
  const lines = ['<b>Necha muddatga obuna olmoqchisiz?</b>', ...info.plans.map((p) => `• ${esc(p.title)} — <b>${som(p.priceSom)}</b>`)];
  if (open) lines.push('', `Ochiq buyurtma №${open.number}: ${ICON[open.statusCode] ?? ''} ${esc(open.statusLabel)} — yangisi uchun avval uni yakunlang yoki bekor qiling.`);
  await ctx.reply(lines.join('\n'), { parse_mode: 'HTML', reply_markup: kb });
}

async function notLinked(ctx: Context, why: string) {
  const account = await botUsername('account');
  const kb = new InlineKeyboard();
  if (account) kb.url(`🔐 @${account} ni ochish`, `https://t.me/${account}`);
  await ctx.reply(
    `${why}\n\nPremium sotib olish uchun avval Telegram akkauntingizni 28-Global maktab akkauntingizga ${account ? `@${esc(account)}` : 'akkaunt boti'} orqali bog‘lang: saytda yoki ilovada Profil → «Telegram akkauntini bog‘lash». So‘ng shu yerda /start ni bosing.`,
    { parse_mode: 'HTML', reply_markup: kb.inline_keyboard.length ? kb : undefined },
  );
}

async function home(ctx: Context, user: PremiumBotUser, planHint?: string | null) {
  if (user.role === 'admin') {
    const queue = await reviewQueue(50);
    const kb = new InlineKeyboard().text(`📥 Tekshiriladigan to‘lovlar (${queue.length})`, 'pb:queue');
    await ctx.reply(`Assalomu alaykum, ${esc(user.fullName)}! Siz administratorsiz — Premium sizga bepul.\nYangi cheklar shu yerga keladi; tasdiqlash yoki rad etish (sabab bilan) mumkin.`, {
      parse_mode: 'HTML',
      reply_markup: kb,
    });
    return;
  }
  if (user.role !== 'student' && user.role !== 'parent') {
    await ctx.reply(`Assalomu alaykum, ${esc(user.fullName)}! Premium o‘qituvchi va ma’muriyat uchun bepul — sotib olish shart emas.`, { parse_mode: 'HTML' });
    return;
  }
  const status = await premiumStatus(user.id);
  const { kb, info } = await plansKeyboard(user);
  const lines = [`💎 <b>28-Global maktab Premium</b> — ${esc(user.fullName)}`, ''];
  lines.push(
    status.active
      ? `✅ Faol: ${esc(status.plan?.title ?? '')}, ${fmtTime(status.until)} gacha (${status.daysLeft} kun). Yangi xarid shu muddatdan keyin davom etadi.`
      : 'Hozir Premium yo‘q. Bepul: oxirgi 3 kunlik tarix; Premium bilan — 3 oylik tarix.',
  );
  const open = info.requests.find((r) => ['WAITING_FOR_RECEIPT', 'RECEIPT_SUBMITTED', 'UNDER_REVIEW'].includes(r.statusCode));
  if (open) lines.push('', `Ochiq buyurtma №${open.number}: ${ICON[open.statusCode] ?? ''} ${esc(open.statusLabel)} · ${esc(open.planTitle)} · ${som(open.amountSom)}`);
  // The person's internal ID: what they tell the administration about Premium (never a username).
  lines.push('', `Sizning ID raqamingiz: <code>${user.id}</code> — Premium bo‘yicha murojaatda shuni ayting.`);
  if (!info.cardPaymentsOn) {
    lines.push('', '⚠️ Karta orqali to‘lov hozircha yoqilmagan — maktab ma’muriyatiga murojaat qiling.');
    await ctx.reply(lines.join('\n'), { parse_mode: 'HTML', reply_markup: buyerKeyboard() });
    return;
  }
  const hint = planHint ? info.plans.find((p) => p.id === planHint) : null;
  if (hint) {
    // Chosen on the website: that tariff, ready to confirm (the others stay below).
    lines.push('', `Saytda tanlangan tarif: <b>${esc(hint.title)}</b> — ${som(hint.priceSom)}. Tasdiqlash uchun pastdan bosing:`);
    await ctx.reply(lines.join('\n'), { parse_mode: 'HTML', reply_markup: kb });
    return;
  }
  lines.push('', `Sotib olish: «${BUY}» tugmasi.`);
  await ctx.reply(lines.join('\n'), { parse_mode: 'HTML', reply_markup: buyerKeyboard() });
  await ctx.reply('Premium obuna olish uchun bosing:', { reply_markup: new InlineKeyboard().text(BUY, 'pb:buy').row().text(ORDERS, 'pb:orders') });
}

async function who(ctx: Context): Promise<PremiumBotUser | null> {
  if (!ctx.from) return null;
  const r = await premiumBotUser(ctx.from.id);
  return r.ok ? r.user : null;
}

async function failed(ctx: Context, e: unknown) {
  const msg = e instanceof Error ? e.message : 'Xatolik yuz berdi';
  if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: msg.slice(0, 190), show_alert: true }).catch(() => undefined);
  else await ctx.reply(`⚠️ ${esc(msg)}`, { parse_mode: 'HTML' });
}

/** Send one order (with its receipt, protected) to an administrator's chat. */
export async function sendOrderTo(ctx: Context, chatId: number, o: Order) {
  const kb = decisionKeyboard(o.id);
  const caption = orderCard(o);
  const file = o.receipt ? await db.query.files.findFirst({ where: eq(files.id, o.receipt.id), columns: { id: true, originalName: true, mime: true, storageKey: true } }) : null;
  if (file) await sendStoredFile(ctx.api, 'super_admin', chatId, file, { caption, replyMarkup: kb, protect: true });
  else await ctx.api.sendMessage(chatId, `${caption}\n(chek fayli yo‘q)`, { parse_mode: 'HTML', reply_markup: kb });
}

async function sendMyOrders(ctx: Context, userId: string) {
  const list = await myOrders(userId, 5);
  if (!list.length) return void (await ctx.reply('Hali buyurtma yo‘q.'));
  await ctx.reply(
    [
      '📄 <b>Buyurtmalarim</b>',
      ...list.map(
        (o) =>
          `${ICON[o.statusCode] ?? ''} №${o.number} · ${esc(o.planTitle)} · ${som(o.amountSom)} — ${esc(o.statusLabel)}${o.status === 'rejected' && o.reviewNote ? ` (sabab: ${esc(o.reviewNote)})` : ''}`,
      ),
    ].join('\n'),
    { parse_mode: 'HTML' },
  );
}

export function premiumFlow(opts: { token: string; apiRoot: string; ownerChat: () => number | null }): Composer<Context> {
  const c = new Composer<Context>();
  const isOwnerChat = (ctx: Context) => opts.ownerChat() !== null && ctx.chat?.id === opts.ownerChat();
  const approver = async (ctx: Context): Promise<Approver | null> => (ctx.from && ctx.chat ? premiumApprover(ctx.from.id, ctx.chat.id, opts.ownerChat()) : null);
  /** Each update once (Telegram may redeliver); the owner chat's other updates are deduplicated by the owner menus. */
  const once = async (ctx: Context) => {
    const fresh = await db.insert(telegramProcessedUpdates).values({ bot: 'super_admin', updateId: ctx.update.update_id }).onConflictDoNothing().returning({ id: telegramProcessedUpdates.updateId });
    return fresh.length > 0;
  };

  // ---- Administrators' decisions (any chat of an approver, the owner chat included) ----
  c.callbackQuery(new RegExp(`^pp:(ok|OK|no|info):(${UUID})$`), async (ctx) => {
    if (!(await once(ctx))) return;
    const a = await approver(ctx);
    if (!a) return void (await ctx.answerCallbackQuery({ text: 'Ruxsat yo‘q: faqat administrator (Telegram @user28_cod_bot orqali bog‘langan) tasdiqlaydi', show_alert: true }));
    const [, action, id] = ctx.match;
    try {
      // In the order's school: an administrator only their own school's orders, the owner any (docs/MULTI_SCHOOL.md).
      await inApproverSchool(a, id!, () => decide(ctx, a, action!, id!));
    } catch (e) {
      await failed(ctx, e);
    }
  });
  async function decide(ctx: Context, a: Approver, action: string, id: string) {
    if (action === 'info') {
      const o = await orderDetails(id);
      await ctx.answerCallbackQuery();
      if (!o) return void (await ctx.reply('Buyurtma topilmadi.'));
      await ctx.reply(`${orderCard(o)}${o.reviewNote ? `\nIzoh/sabab: ${esc(o.reviewNote)}` : ''}`, { parse_mode: 'HTML' });
      return;
    }
    if (action === 'ok') {
      await markPaymentRequestUnderReview(a.id, id);
      const o = await orderDetails(id);
      await ctx.answerCallbackQuery();
      await ctx.reply(`Pul kartaga tushganini bankda tekshirdingizmi?\n№${o?.number} · ${esc(o?.payerName ?? '—')} · <b>${som(o?.amountSom ?? 0)}</b>\nTasdiqlansa Premium darhol yoqiladi.`, {
        parse_mode: 'HTML',
        reply_markup: new InlineKeyboard().text('Ha, tasdiqlayman', `pp:OK:${id}`).text('Yo‘q', 'pp:x'),
      });
      return;
    }
    if (action === 'OK') {
      await approvePaymentRequest(a.id, id);
      await ctx.answerCallbackQuery({ text: 'Tasdiqlandi' });
      await ctx.editMessageText(`✅ №${(await orderDetails(id))?.number ?? ''} tasdiqlandi (${esc(a.fullName)}). Premium yoqildi, to‘lovchiga xabar yuborildi.`, { parse_mode: 'HTML' });
      return;
    }
    // «Rad etish»: the reason comes as the next message.
    await markPaymentRequestUnderReview(a.id, id);
    awaitingReason.set(ctx.chat!.id, id);
    await ctx.answerCallbackQuery();
    await ctx.reply('Rad etish sababini yozing (masalan: «summa kelmagan», «chek boshqa buyurtmaniki»). Bekor qilish: /bekor');
  }
  c.callbackQuery('pp:x', async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'Bekor qilindi' });
    await ctx.editMessageText('Bekor qilindi — buyurtma ko‘rib chiqilishda qoladi.').catch(() => undefined);
  });
  c.on('message:text', async (ctx, next) => {
    const pending = awaitingReason.get(ctx.chat.id);
    if (!pending) return next();
    if (!(await once(ctx))) return;
    awaitingReason.delete(ctx.chat.id);
    if (ctx.message.text.trim() === '/bekor') return void (await ctx.reply('Rad etish bekor qilindi.'));
    const a = await approver(ctx);
    if (!a) return void (await ctx.reply('Ruxsat yo‘q.'));
    try {
      await inApproverSchool(a, pending, async () => {
        await rejectPaymentRequest(a.id, pending, ctx.message.text);
        await ctx.reply(`❌ №${(await orderDetails(pending))?.number ?? ''} rad etildi. To‘lovchiga sababi bilan xabar yuborildi.`);
      });
    } catch (e) {
      awaitingReason.set(ctx.chat.id, pending); // e.g. a too short reason: ask again
      await failed(ctx, e);
    }
  });

  // Everything else in the owner chat goes on to the owner's own menus (platform-bot.ts); the purchase
  // flow below is for everyone else, in private chats only.
  const u = c.filter((ctx) => !isOwnerChat(ctx));
  u.use(async (ctx, next) => {
    if (ctx.chat && ctx.chat.type !== 'private') return;
    if (!(await once(ctx))) return;
    // The buyer's school (found across all schools by their verified Telegram): orders, the school's
    // card and its administrators are that school's (docs/MULTI_SCHOOL.md). Not linked: nothing to look up.
    const me = ctx.from ? await verifiedUserByTelegram(ctx.from.id) : null;
    if (me?.schoolId) {
      const problem = schoolAccessProblem(me.schoolStatus);
      if (problem) {
        if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: problem.message, show_alert: true }).catch(() => undefined);
        else await ctx.reply(`⚠️ ${problem.message}`).catch(() => undefined);
        return;
      }
      await withSchool(me.schoolId, () => next());
      return;
    }
    await next();
  });

  u.command('start', async (ctx) => {
    const payload = typeof ctx.match === 'string' ? ctx.match.trim() : '';
    const token = payload.startsWith(PREMIUM_START_PREFIX) ? payload.slice(PREMIUM_START_PREFIX.length) : null;
    const r = await premiumBotUser(ctx.from!.id, token);
    if (!r.ok) {
      if (r.reason === 'link_invalid')
        return void (await ctx.reply('Havola eskirgan yoki allaqachon ishlatilgan. Saytda yoki ilovada «Premium sotib olish» ni qayta bosing (havola 15 daqiqa amal qiladi).'));
      if (r.reason === 'link_other_telegram') return notLinked(ctx, 'Bu havola boshqa Telegram akkauntiga bog‘langan 28-Global maktab akkauntiga tegishli.');
      return notLinked(ctx, 'Bu Telegram akkaunti hali 28-Global maktab akkauntiga bog‘lanmagan.');
    }
    await home(ctx, r.user, r.planId);
  });

  // «Premium obuna olish» (the reply keyboard or the button): «Necha muddatga obuna olmoqchisiz?».
  u.callbackQuery('pb:buy', async (ctx) => {
    const user = await who(ctx);
    if (!user) return void (await ctx.answerCallbackQuery({ text: 'Avval Telegram’ni @user28_cod_bot orqali bog‘lang', show_alert: true }));
    await ctx.answerCallbackQuery();
    if (!(['student', 'parent'] as string[]).includes(user.role)) return home(ctx, user);
    await askPlan(ctx, user);
  });
  u.hears(BUY, async (ctx) => {
    const user = await who(ctx);
    if (!user) return notLinked(ctx, 'Premium sotib olish uchun avval akkauntni bog‘lang.');
    if (!(['student', 'parent'] as string[]).includes(user.role)) return home(ctx, user);
    await askPlan(ctx, user);
  });
  u.hears(ORDERS, async (ctx) => {
    const user = await who(ctx);
    if (!user) return notLinked(ctx, 'Buyurtmalarni ko‘rish uchun avval akkauntni bog‘lang.');
    await sendMyOrders(ctx, user.id);
  });

  u.callbackQuery(/^pb:plan:([a-z0-9]{1,10})$/, async (ctx) => {
    const user = await who(ctx);
    if (!user) return void (await ctx.answerCallbackQuery({ text: 'Avval Telegram’ni @user28_cod_bot orqali bog‘lang', show_alert: true }));
    try {
      const o = await createBotOrder(user, ctx.from.id, ctx.match[1]!);
      await ctx.answerCallbackQuery();
      const card = [`💳 <b>To‘lov uchun karta</b>`, `<code>${esc(o.card.number)}</code>`, o.card.holder ? `Egasi: ${esc(o.card.holder)}` : '', o.card.bank ? `Bank: ${esc(o.card.bank)}` : '']
        .filter(Boolean)
        .join('\n');
      await ctx.reply(
        [
          `🧾 <b>Buyurtma №${o.number}</b> · ⏳ Chek kutilmoqda`,
          `Tarif: ${esc(o.plan.title)} — <b>${esc(o.amountText)}</b>`,
          '',
          card,
          o.card.instructions ? `\n${esc(o.card.instructions)}` : '',
          '',
          `1) Bank ilovangizda aynan <b>${esc(o.amountText)}</b> o‘tkazing.`,
          '2) To‘lov chekini shu yerga <b>rasm (JPG/PNG)</b> yoki <b>PDF</b> qilib yuboring.',
          `⏳ Buyurtma ${fmtTime(o.expiresAt)} gacha amal qiladi.`,
          'Chek yuborilishi to‘lov tasdiqlangani emas: administrator pul tushganini tekshirgach Premium yoqiladi.',
          '🔒 Karta PIN-kodi, CVV yoki SMS kodni hech kimga bermang — bot ularni hech qachon so‘ramaydi.',
        ]
          .filter((l) => l !== '')
          .join('\n'),
        { parse_mode: 'HTML', reply_markup: new InlineKeyboard().text('❌ Buyurtmani bekor qilish', `pb:cancel:${o.id}`) },
      );
    } catch (e) {
      await failed(ctx, e);
    }
  });

  u.callbackQuery(new RegExp(`^pb:cancel:(${UUID})$`), async (ctx) => {
    const user = await who(ctx);
    if (!user) return void (await ctx.answerCallbackQuery({ text: 'Ruxsat yo‘q', show_alert: true }));
    try {
      await cancelPaymentRequest(user, ctx.match[1]!);
      await ctx.answerCallbackQuery({ text: 'Bekor qilindi' });
      await ctx.reply('Buyurtma bekor qilindi. Yangi buyurtma: /start');
    } catch (e) {
      await failed(ctx, e);
    }
  });

  u.callbackQuery('pb:orders', async (ctx) => {
    const user = await who(ctx);
    if (!user) return void (await ctx.answerCallbackQuery({ text: 'Avval Telegram’ni bog‘lang', show_alert: true }));
    await ctx.answerCallbackQuery();
    await sendMyOrders(ctx, user.id);
  });

  u.callbackQuery('pb:queue', async (ctx) => {
    const a = await approver(ctx);
    if (!a) return void (await ctx.answerCallbackQuery({ text: 'Ruxsat yo‘q', show_alert: true }));
    await ctx.answerCallbackQuery();
    await inSchoolOf(a.schoolId, async () => {
      const queue = await reviewQueue(10);
      if (!queue.length) return void (await ctx.reply('Tekshiriladigan to‘lov yo‘q.'));
      for (const o of queue) await sendOrderTo(ctx, ctx.chat!.id, o);
    });
  });

  // The receipt: a photo or a document (JPG/PNG/PDF; the content is checked, not only the name).
  u.on(['message:photo', 'message:document'], async (ctx) => {
    const user = await who(ctx);
    if (!user) return notLinked(ctx, 'Chekni qabul qilib bo‘lmadi.');
    const incoming = incomingFile(ctx);
    if (!incoming) return;
    if (!incoming.isPhoto && !/\.(jpe?g|png|pdf)$/i.test(incoming.name)) return void (await ctx.reply('Faqat JPG, JPEG, PNG yoki PDF qabul qilinadi.'));
    try {
      const upload = await downloadFile(ctx.api, opts.token, incoming, opts.apiRoot, 10 * 1024 * 1024);
      const order = await submitBotReceipt(user, upload);
      await ctx.reply(
        `✅ Chek qabul qilindi. Buyurtma №${order.number} — 📨 ${esc(order.statusLabel)}.\nAdministrator pul tushganini tekshirgach shu yerga xabar beramiz. Chek yuborilishi hali to‘lov tasdiqlangani emas.`,
        {
          parse_mode: 'HTML',
        },
      );
      // To every administrator who opened this bot, and the owner chat; a closed chat is skipped.
      const kb = decisionKeyboard(order.id);
      for (const chat of await approverChats(opts.ownerChat())) {
        const extra = { caption: orderCard(order), parse_mode: 'HTML' as const, reply_markup: kb, protect_content: true };
        try {
          if (incoming.isPhoto) await ctx.api.sendPhoto(chat, incoming.fileId, extra);
          else await ctx.api.sendDocument(chat, incoming.fileId, extra);
        } catch (err) {
          console.error(`[bot:premium] receipt to an administrator chat failed: ${err instanceof Error ? err.message.slice(0, 120) : 'error'}`);
        }
      }
    } catch (e) {
      await failed(ctx, e);
    }
  });

  u.on('message', async (ctx) => {
    const user = await who(ctx);
    if (!user) return notLinked(ctx, 'Assalomu alaykum!');
    await home(ctx, user);
  });
  return c;
}
