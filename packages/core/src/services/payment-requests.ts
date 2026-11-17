/**
 * Premium by card transfer, sold only through the Premium bot (@super_adminuz_bot, TELEGRAM_ADMIN_BOT_TOKEN).
 *
 * The person (Telegram linked through the account bot) picks a plan in the bot; an order with a unique
 * number is made (WAITING_FOR_RECEIPT, 24 hours) and only then the bot shows the card the administrator
 * configured. The receipt (JPG/PNG/PDF) goes to the order (RECEIPT_SUBMITTED). A receipt is not a payment:
 * Premium starts only when an administrator has checked the money against the bank and approves —
 * a `manual` payment and the subscription in the same transaction as the order is closed, under a row
 * lock, so an order is approved (and Premium extended) at most once. Rejection needs a reason. Every
 * step is audited; the receipt is readable only by its payer and administrators; the card is never in
 * the website or app code, never in logs.
 */
import { and, count, desc, eq, gt, inArray, lt, sql, type SQL } from 'drizzle-orm';
import { asPlatform, db, requireSchoolId, withSchool, type Tx } from '../db/index.js';
import {
  files,
  paymentRequests,
  payments,
  premiumBotLinks,
  schoolSettings,
  schools,
  subscriptionPlans,
  telegramAccounts,
  telegramIdentities,
  users,
  type PaymentRequestStatus,
  type Role,
  type UserRole,
} from '../db/schema.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { randomToken, sha256 } from '../lib/codes.js';
import { ACCEPT, type UploadInput } from '../lib/storage.js';
import { audit, auditFor } from './audit.js';
import { publicFile, withStoredFiles } from './filestore.js';
import { createNotifications, dispatchNotifications } from './notifications.js';
import { recordPaidPremium } from './premium-admin.js';
import { activatePaidOrder, fmtSom, PREMIUM_ROLES, premiumStatus, som } from './subscriptions.js';
import { botUsername, queueBotMessage } from './telegram-identity.js';

/** The same names on the website, in the app and in both bots. */
export const PAYMENT_REQUEST_STATUS_UZ: Record<PaymentRequestStatus, string> = {
  created: 'Yaratildi',
  waiting_for_receipt: 'Chek kutilmoqda',
  receipt_submitted: 'Chek yuborildi',
  pending: 'Chek yuborildi',
  under_review: 'Tekshirilmoqda',
  approved: 'Tasdiqlandi',
  rejected: 'Rad etildi',
  cancelled: 'Bekor qilindi',
  expired: 'Muddati o‘tdi',
};
/** CREATED … EXPIRED as in the specification («pending» — older website orders — is RECEIPT_SUBMITTED). */
export const statusCode = (s: PaymentRequestStatus) => (s === 'pending' ? 'RECEIPT_SUBMITTED' : s.toUpperCase());
export const OPEN_STATUSES: PaymentRequestStatus[] = ['created', 'waiting_for_receipt', 'receipt_submitted', 'pending', 'under_review'];
/** With a receipt, waiting for an administrator. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const REVIEW_STATUSES: PaymentRequestStatus[] = ['receipt_submitted', 'pending', 'under_review'];
export const ORDER_TTL_MS = 24 * 3_600_000;
export const PREMIUM_LINK_TTL_MS = 15 * 60_000;
/** Deep link payload prefix: «/start p_<token>». */
export const PREMIUM_START_PREFIX = 'p_';
const buysPremium = (role: UserRole) => (PREMIUM_ROLES as readonly string[]).includes(role);

/** The school's card for transfers; `enabled` only when switched on and a card number is set. */
export async function manualPaymentSettings() {
  const s = await db.query.schoolSettings.findFirst({ where: eq(schoolSettings.schoolId, requireSchoolId()) });
  const cardNumber = s?.paymentCardNumber?.replace(/\s+/g, '') || null;
  return {
    enabled: Boolean(s?.manualPaymentsEnabled && cardNumber),
    cardNumber,
    cardHolder: s?.paymentCardHolder ?? null,
    cardBank: s?.paymentCardBank ?? null,
    instructions: s?.paymentInstructions ?? null,
  };
}

/** «8600 1234 5678 9012» for people. */
export const groupCard = (n: string | null) => (n ? n.replace(/(\d{4})(?=\d)/g, '$1 ') : null);

/** Administrators change the card in school settings (audited, the full number is not logged). */
export async function updateManualPaymentSettings(
  adminId: string,
  input: { enabled: boolean; cardNumber?: string | null; cardHolder?: string | null; cardBank?: string | null; instructions?: string | null },
) {
  // Not sent (undefined): the saved card stays — the website shows only its last 4 digits.
  const card = input.cardNumber === undefined ? ((await manualPaymentSettings()).cardNumber ?? null) : input.cardNumber?.replace(/[\s-]+/g, '') || null;
  if (card && !/^\d{16}$/.test(card)) throw badRequest('Karta raqami 16 ta raqamdan iborat bo‘lsin');
  if (input.enabled && !card) throw badRequest('Karta orqali to‘lovni yoqish uchun karta raqamini kiriting');
  const values = {
    manualPaymentsEnabled: input.enabled,
    paymentCardNumber: card,
    paymentCardHolder: input.cardHolder?.trim().slice(0, 120) || null,
    paymentCardBank: input.cardBank?.trim().slice(0, 120) || null,
    paymentInstructions: input.instructions?.trim().slice(0, 1000) || null,
    updatedAt: new Date(),
    updatedBy: adminId,
  };
  const schoolId = requireSchoolId();
  await db.transaction(async (tx) => {
    await tx
      .insert(schoolSettings)
      .values({ schoolId, ...values })
      .onConflictDoUpdate({ target: schoolSettings.schoolId, set: values });
    await audit(tx, adminId, 'payment_settings.update', 'school', schoolId, { enabled: input.enabled, cardLast4: card ? card.slice(-4) : null });
  });
  return manualPaymentSettings();
}

const requestColumns = {
  id: paymentRequests.id,
  number: paymentRequests.number,
  userId: paymentRequests.userId,
  planId: paymentRequests.planId,
  planTitle: subscriptionPlans.title,
  months: paymentRequests.months,
  amountTiyin: paymentRequests.amountTiyin,
  status: paymentRequests.status,
  payerNote: paymentRequests.payerNote,
  reviewNote: paymentRequests.reviewNote,
  reviewedAt: paymentRequests.reviewedAt,
  createdAt: paymentRequests.createdAt,
  receiptSubmittedAt: paymentRequests.receiptSubmittedAt,
  expiresAt: paymentRequests.expiresAt,
  source: paymentRequests.source,
  telegramUserId: paymentRequests.telegramUserId,
  paymentId: paymentRequests.paymentId,
  receiptFileId: files.id,
  receiptName: files.originalName,
  receiptMime: files.mime,
  receiptSize: files.sizeBytes,
  receiptPages: files.pageCount,
  receiptAt: files.createdAt,
  payerName: users.fullName,
  payerLogin: users.login,
  payerRole: users.role,
};

type RequestRow = Awaited<ReturnType<typeof requestQuery>>[number];

function requestQuery(where?: SQL) {
  return db
    .select(requestColumns)
    .from(paymentRequests)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, paymentRequests.planId))
    .leftJoin(files, eq(files.id, paymentRequests.receiptFileId))
    .leftJoin(users, eq(users.id, paymentRequests.userId))
    .where(where)
    .orderBy(desc(paymentRequests.createdAt));
}

function present(r: RequestRow) {
  const { receiptFileId, receiptName, receiptMime, receiptSize, receiptPages, receiptAt, ...rest } = r;
  return {
    ...rest,
    amountSom: som(rest.amountTiyin),
    statusCode: statusCode(rest.status),
    statusLabel: PAYMENT_REQUEST_STATUS_UZ[rest.status],
    receipt:
      receiptFileId && receiptName && receiptMime && receiptSize !== null && receiptAt
        ? publicFile({ id: receiptFileId, originalName: receiptName, mime: receiptMime, sizeBytes: receiptSize, pageCount: receiptPages, createdAt: receiptAt })
        : null,
  };
}

/**
 * The website / app Premium section: status, plans, this person's orders — and how to buy (only in the
 * Premium bot). The card is not here: the bot shows it once an order exists.
 */
export async function manualPaymentInfo(user: { id: string; role: UserRole }) {
  const [settings, plans, identity, bot, status] = await Promise.all([
    manualPaymentSettings(),
    db.select().from(subscriptionPlans).where(eq(subscriptionPlans.isActive, true)).orderBy(subscriptionPlans.sort),
    db.query.telegramIdentities.findFirst({ where: eq(telegramIdentities.userId, user.id), columns: { userId: true } }),
    botUsername('premium'),
    premiumStatus(user.id),
  ]);
  return {
    canBuy: buysPremium(user.role),
    freeForRole: !buysPremium(user.role),
    cardPaymentsOn: settings.enabled,
    telegramLinked: Boolean(identity),
    premiumBot: bot,
    accountBot: await botUsername('account'),
    status,
    plans: plans.map((p) => ({ id: p.id, title: p.title, months: p.months, priceSom: som(p.priceTiyin), features: p.features })),
    requests: (await requestQuery(eq(paymentRequests.userId, user.id)).limit(20)).map(present),
  };
}

/** «Premium sotib olish» on the website / app: a one-time link to the Premium bot (15 minutes). */
export async function issuePremiumBotLink(user: { id: string; role: Role }, planId?: string | null) {
  if (!PREMIUM_ROLES.includes(user.role)) throw forbidden('Premium o‘quvchi va ota-ona uchun (ma’muriyat va o‘qituvchilarga bepul)', 'premium_not_for_role');
  const identity = await db.query.telegramIdentities.findFirst({ where: eq(telegramIdentities.userId, user.id), columns: { userId: true } });
  if (!identity) throw new AppError(409, 'telegram_not_linked', 'Avval Telegram akkauntingizni @user28_cod_bot orqali bog‘lang: Profil → «Telegram akkauntini bog‘lash».');
  const bot = await botUsername('premium');
  if (!bot) throw new AppError(503, 'premium_bot_off', 'Premium boti hozircha ishlamayapti. Birozdan so‘ng urinib ko‘ring yoki ma’muriyatga murojaat qiling.');
  if (planId) {
    const plan = await db.query.subscriptionPlans.findFirst({ where: eq(subscriptionPlans.id, planId) });
    if (!plan?.isActive) throw notFound('Tarif topilmadi');
  }
  const token = randomToken(24);
  await db.insert(premiumBotLinks).values({ tokenHash: sha256(token), userId: user.id, planId: planId ?? null, expiresAt: new Date(Date.now() + PREMIUM_LINK_TTL_MS) });
  const payload = `${PREMIUM_START_PREFIX}${token}`;
  return { deepLink: `https://t.me/${bot}?start=${payload}`, botUsername: bot, payload };
}

export type PremiumBotUser = { id: string; role: UserRole; fullName: string; chatId: number };
export type PremiumBotWho = { ok: true; user: PremiumBotUser; planId: string | null } | { ok: false; reason: 'not_linked' | 'link_invalid' | 'link_other_telegram' };

/**
 * Who is writing to the Premium bot: only a Telegram account linked through the account bot counts. A
 * link from the website must also be opened by that same Telegram account (never trusted alone).
 */
export async function premiumBotUser(telegramUserId: number, startToken?: string | null): Promise<PremiumBotWho> {
  let planId: string | null = null;
  let fromLink: string | null = null;
  if (startToken) {
    if (!/^[A-Za-z0-9_-]{16,60}$/.test(startToken)) return { ok: false, reason: 'link_invalid' };
    // The link may be of any school (the sender may not be linked yet): platform mode.
    const link = await asPlatform(() =>
      db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(premiumBotLinks)
          .where(eq(premiumBotLinks.tokenHash, sha256(startToken)))
          .for('update');
        if (!row || row.usedAt || row.expiresAt <= new Date()) return null;
        await tx.update(premiumBotLinks).set({ usedAt: new Date() }).where(eq(premiumBotLinks.tokenHash, row.tokenHash));
        return row;
      }),
    );
    if (!link) return { ok: false, reason: 'link_invalid' };
    planId = link.planId;
    fromLink = link.userId;
  }
  const [row] = await db
    .select({ id: users.id, role: users.role, fullName: users.fullName, isActive: users.isActive, chatId: telegramIdentities.chatId })
    .from(telegramIdentities)
    .innerJoin(users, eq(users.id, telegramIdentities.userId))
    .where(eq(telegramIdentities.telegramUserId, telegramUserId))
    .limit(1);
  if (fromLink && (!row || row.id !== fromLink)) return { ok: false, reason: 'link_other_telegram' };
  if (!row?.isActive) return { ok: false, reason: 'not_linked' };
  return { ok: true, user: { id: row.id, role: row.role, fullName: row.fullName, chatId: row.chatId }, planId };
}

/** The person picked a plan in the bot: a new order (an older one without a receipt is replaced). */
export async function createBotOrder(user: PremiumBotUser, telegramUserId: number, planId: string) {
  if (!buysPremium(user.role)) throw forbidden('Premium o‘quvchi va ota-ona uchun (ma’muriyat va o‘qituvchilarga bepul)', 'premium_not_for_role');
  const settings = await manualPaymentSettings();
  if (!settings.enabled || !settings.cardNumber) throw new AppError(503, 'manual_payments_off', 'Karta orqali to‘lov hozircha yoqilmagan. Maktab ma’muriyatiga murojaat qiling.');
  const plan = await db.query.subscriptionPlans.findFirst({ where: eq(subscriptionPlans.id, planId) });
  if (!plan?.isActive) throw notFound('Tarif topilmadi');
  const now = new Date();
  const row = await db
    .transaction(async (tx) => {
      // One open order per person: two presses at once wait for each other here.
      await lockPayer(tx, user.id);
      const open = await tx
        .select()
        .from(paymentRequests)
        .where(and(eq(paymentRequests.userId, user.id), inArray(paymentRequests.status, OPEN_STATUSES)))
        .for('update');
      const review = open.find((o) => REVIEW_STATUSES.includes(o.status));
      if (review) throw conflict(`№${review.number} buyurtmangiz tekshirilmoqda — natijasini kuting`, 'request_open');
      for (const o of open) {
        await tx.update(paymentRequests).set({ status: 'cancelled', updatedAt: now }).where(eq(paymentRequests.id, o.id));
        await audit(tx, user.id, 'payment_request.cancel', 'payment_request', o.id, { number: o.number, replaced: true });
      }
      const [created] = await tx
        .insert(paymentRequests)
        .values({
          userId: user.id,
          planId: plan.id,
          months: plan.months,
          amountTiyin: plan.priceTiyin,
          status: 'waiting_for_receipt',
          source: 'bot',
          telegramUserId,
          expiresAt: new Date(now.getTime() + ORDER_TTL_MS),
        })
        .returning();
      await audit(tx, user.id, 'payment_request.create', 'payment_request', created!.id, { number: created!.number, plan: plan.id, amount: som(plan.priceTiyin), via: 'premium_bot' });
      return created!;
    })
    .catch((e: unknown) => {
      const err = e as { code?: string; cause?: { code?: string } };
      if ((err.cause ?? err).code === '23505') throw conflict('Sizda ochiq buyurtma bor', 'request_open');
      throw e;
    });
  return {
    id: row.id,
    number: row.number,
    plan: { id: plan.id, title: plan.title, months: plan.months },
    amountTiyin: row.amountTiyin,
    amountText: fmtSom(row.amountTiyin),
    expiresAt: row.expiresAt!,
    card: { number: groupCard(settings.cardNumber), holder: settings.cardHolder, bank: settings.cardBank, instructions: settings.instructions },
  };
}

/** Serializes one person's order changes (transaction-scoped advisory lock). */
async function lockPayer(tx: Tx, userId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`payreq:${userId}`}, 0))`);
}

/** The receipt sent to the bot (JPG/PNG/PDF, checked by its content): the order goes to the administrators. */
export async function submitBotReceipt(user: PremiumBotUser, receipt: UploadInput) {
  const now = new Date();
  const [order] = await db
    .select()
    .from(paymentRequests)
    .where(and(eq(paymentRequests.userId, user.id), eq(paymentRequests.status, 'waiting_for_receipt'), gt(paymentRequests.expiresAt, now)))
    .limit(1);
  if (!order) throw new AppError(409, 'no_open_order', 'Ochiq buyurtma yo‘q — avval tarifni tanlang (/start).');
  const admins = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.isActive, true)));
  const { ids } = await withStoredFiles(user.id, 'receipt', [receipt], ACCEPT.pdfOrImage, async (tx, [file]) => {
    const [r] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, order.id)).for('update');
    if (!r || r.status !== 'waiting_for_receipt') throw conflict('Bu buyurtmaga chek allaqachon yuborilgan yoki u yopilgan', 'request_closed');
    await tx.update(paymentRequests).set({ status: 'receipt_submitted', receiptFileId: file!.id, receiptSubmittedAt: now, updatedAt: now }).where(eq(paymentRequests.id, r.id));
    const ids = await createNotifications(
      tx,
      admins.map((a) => ({
        userId: a.id,
        kind: 'payment_request.new',
        title: 'Yangi to‘lov cheki',
        body: `№${r.number} · ${fmtSom(r.amountTiyin)} — chekni bank bilan solishtirib tasdiqlang (@super_adminuz_bot yoki sayt)`,
        dedupeKey: `payreq:${r.id}:${a.id}`,
      })),
    );
    await audit(tx, user.id, 'payment_request.receipt', 'payment_request', r.id, { number: r.number });
    return { ids };
  });
  dispatchNotifications(ids);
  return (await orderDetails(order.id))!;
}

/** Everything an administrator needs to decide (bot and website). */
export async function orderDetails(id: string) {
  const [row] = await requestQuery(eq(paymentRequests.id, id));
  if (!row) return null;
  return present(row);
}

export async function myOrders(userId: string, limit = 5) {
  return (await requestQuery(eq(paymentRequests.userId, userId)).limit(limit)).map(present);
}

/** Cancel an order that has no receipt yet (bot or website). */
export async function cancelPaymentRequest(user: { id: string }, id: string) {
  await db.transaction(async (tx) => {
    const [r] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, id)).for('update');
    if (!r || r.userId !== user.id) throw notFound('Buyurtma topilmadi');
    if (r.status !== 'waiting_for_receipt' && r.status !== 'created' && r.status !== 'pending') throw conflict('Bu buyurtmani endi bekor qilib bo‘lmaydi');
    await tx.update(paymentRequests).set({ status: 'cancelled', updatedAt: new Date() }).where(eq(paymentRequests.id, id));
    await audit(tx, user.id, 'payment_request.cancel', 'payment_request', id, { number: r.number });
  });
}

/** Orders left without a receipt past their time (bot process, every few minutes). */
export async function expireStalePaymentRequests(now = new Date()): Promise<number> {
  const rows = await db
    .update(paymentRequests)
    .set({ status: 'expired', updatedAt: now })
    .where(and(inArray(paymentRequests.status, ['created', 'waiting_for_receipt']), lt(paymentRequests.expiresAt, now)))
    .returning({ id: paymentRequests.id, number: paymentRequests.number, tg: paymentRequests.telegramUserId, schoolId: paymentRequests.schoolId });
  if (rows.length) {
    await db.transaction(async (tx) => {
      for (const r of rows) {
        // In the order's school's log (the job runs in platform mode over every school).
        await auditFor(tx, r.schoolId, null, 'payment_request.expire', 'payment_request', r.id, { number: r.number });
        if (r.tg)
          await queueBotMessage(tx, 'premium', r.tg, `⌛️ №${r.number} buyurtmaning muddati o‘tdi (chek yuborilmadi). Kerak bo‘lsa, /start orqali qaytadan tarif tanlang.`, {
            dedupeKey: `payreq-exp:${r.id}`,
          });
      }
    });
  }
  return rows.length;
}

/** A school administrator decides in their own school (`schoolId`); the platform owner in any (null). */
export type Approver = { id: string; role: 'admin' | 'super_admin'; fullName: string; schoolId: string | null };

/**
 * May this Telegram account decide on payments? A school administrator whose Telegram is linked through
 * the account bot (their school active), or the platform owner in the owner chat (TELEGRAM_ADMIN_CHAT_ID).
 * Checked on every press, across all schools (platform mode).
 */
export async function premiumApprover(telegramUserId: number, chatId: number, ownerChatId: number | null): Promise<Approver | null> {
  return asPlatform(async () => {
    const [admin] = await db
      .select({ id: users.id, role: users.role, fullName: users.fullName, isActive: users.isActive, schoolId: users.schoolId, schoolStatus: schools.status })
      .from(telegramIdentities)
      .innerJoin(users, eq(users.id, telegramIdentities.userId))
      .leftJoin(schools, eq(schools.id, users.schoolId))
      .where(eq(telegramIdentities.telegramUserId, telegramUserId))
      .limit(1);
    if (admin?.isActive && admin.role === 'admin' && admin.schoolId && admin.schoolStatus === 'active') return { id: admin.id, role: 'admin', fullName: admin.fullName, schoolId: admin.schoolId };
    if (ownerChatId !== null && chatId === ownerChatId) {
      const [owner] = await db
        .select({ id: users.id, fullName: users.fullName, isActive: users.isActive, role: users.role })
        .from(telegramAccounts)
        .innerJoin(users, eq(users.id, telegramAccounts.userId))
        .where(and(eq(telegramAccounts.bot, 'super_admin'), eq(telegramAccounts.telegramUserId, telegramUserId)))
        .limit(1);
      if (owner?.isActive && owner.role === 'super_admin') return { id: owner.id, role: 'super_admin', fullName: owner.fullName, schoolId: null };
    }
    return null;
  });
}

/**
 * Runs an approver's step on one order in the order's school: an administrator only in their own school
 * (another school's order is simply not found there), the owner in the school the order belongs to.
 */
export async function inApproverSchool<T>(a: Approver, requestId: string, fn: () => Promise<T>): Promise<T> {
  if (a.schoolId) return withSchool(a.schoolId, fn);
  const row = UUID_RE.test(requestId) ? await asPlatform(() => db.query.paymentRequests.findFirst({ where: eq(paymentRequests.id, requestId), columns: { schoolId: true } })) : undefined;
  if (!row) throw notFound('Buyurtma topilmadi');
  return withSchool(row.schoolId, fn);
}

/**
 * Where a new receipt is announced: the linked Telegram accounts of the administrators of the school
 * the receipt came from (the running code's school) — never another school's — and the owner chat.
 */
export async function approverChats(ownerChatId: number | null): Promise<number[]> {
  const schoolId = requireSchoolId();
  const rows = await db
    .select({ chatId: telegramIdentities.chatId })
    .from(telegramIdentities)
    .innerJoin(users, eq(users.id, telegramIdentities.userId))
    .where(and(eq(users.role, 'admin'), eq(users.isActive, true), eq(users.schoolId, schoolId)));
  const chats = new Set(rows.map((r) => r.chatId));
  if (ownerChatId !== null) chats.add(ownerChatId);
  return [...chats];
}

/** Orders waiting for a decision, oldest first (the bot's queue for administrators). */
export async function reviewQueue(limit = 10) {
  return (await requestQuery(inArray(paymentRequests.status, REVIEW_STATUSES)).limit(limit)).map(present).reverse();
}

export async function listPaymentRequests(opts: { status?: PaymentRequestStatus | 'review'; limit: number; offset: number }) {
  const where = opts.status === 'review' ? inArray(paymentRequests.status, REVIEW_STATUSES) : opts.status ? eq(paymentRequests.status, opts.status) : undefined;
  const [rows, totals, open] = await Promise.all([
    requestQuery(where).limit(opts.limit).offset(opts.offset),
    db.select({ n: count() }).from(paymentRequests).where(where),
    db.select({ n: count() }).from(paymentRequests).where(inArray(paymentRequests.status, REVIEW_STATUSES)),
  ]);
  return { items: rows.map(present), total: totals[0]?.n ?? 0, open: open[0]?.n ?? 0 };
}

async function lockOpen(tx: Tx, id: string) {
  const [r] = await tx.select().from(paymentRequests).where(eq(paymentRequests.id, id)).for('update');
  if (!r) throw notFound('Ariza topilmadi');
  if (!REVIEW_STATUSES.includes(r.status)) {
    throw conflict(
      r.status === 'waiting_for_receipt' || r.status === 'created'
        ? 'Bu buyurtmaga hali chek yuborilmagan'
        : `Bu buyurtma allaqachon ko‘rib chiqilgan (${PAYMENT_REQUEST_STATUS_UZ[r.status].toLowerCase()})`,
      'request_closed',
    );
  }
  return r;
}

export async function markPaymentRequestUnderReview(adminId: string, id: string) {
  await db.transaction(async (tx) => {
    const r = await lockOpen(tx, id);
    if (r.status === 'under_review') return;
    await tx.update(paymentRequests).set({ status: 'under_review', reviewedBy: adminId, updatedAt: new Date() }).where(eq(paymentRequests.id, id));
    await audit(tx, adminId, 'payment_request.review', 'payment_request', id, { number: r.number });
  });
}

/** The administrator checked the money in the bank: a `manual` payment and the subscription start. */
export async function approvePaymentRequest(adminId: string, id: string, note?: string | null) {
  const ids = await db.transaction(async (tx) => {
    const r = await lockOpen(tx, id);
    if (!r.userId) throw conflict('Ariza egasining hisobi o‘chirilgan');
    const now = new Date();
    const [payment] = await tx
      .insert(payments)
      .values({ userId: r.userId, planId: r.planId, months: r.months, amountTiyin: r.amountTiyin, provider: 'manual', method: 'card' })
      .returning({ id: payments.id });
    const activated = await activatePaidOrder(tx, payment!.id, now);
    await tx
      .update(paymentRequests)
      .set({ status: 'approved', paymentId: payment!.id, reviewedBy: adminId, reviewedAt: now, reviewNote: note?.trim().slice(0, 500) || null, updatedAt: now })
      .where(eq(paymentRequests.id, id));
    // Premium history: paid, by whose approval, the end before and after (one entry per request).
    await recordPaidPremium(tx, {
      userId: r.userId,
      actorId: adminId,
      subscriptionId: activated.subscriptionId,
      paymentRequestId: id,
      paymentId: payment!.id,
      months: r.months,
      prevUntil: activated.prevUntil,
      newUntil: activated.endsAt,
    });
    await audit(tx, adminId, 'payment_request.approve', 'payment_request', id, { number: r.number, amount: som(r.amountTiyin), plan: r.planId, paymentId: payment!.id });
    const chat = await payerChat(tx, r.userId, r.telegramUserId);
    if (chat) {
      await queueBotMessage(
        tx,
        'premium',
        chat,
        `✅ <b>To‘lov tasdiqlandi.</b>\n№${r.number} · ${fmtSom(r.amountTiyin)}\nPremium faollashtirildi. Holatini saytda yoki ilovada Premium bo‘limida ko‘rasiz.`,
        {
          dedupeKey: `payreq-ok:${id}`,
        },
      );
    }
    return activated.notificationIds;
  });
  dispatchNotifications(ids);
}

export async function rejectPaymentRequest(adminId: string, id: string, note: string) {
  const reason = note?.trim();
  if (!reason || reason.length < 3) throw badRequest('Rad etish sababini yozing (kamida 3 belgi)');
  const ids = await db.transaction(async (tx) => {
    const r = await lockOpen(tx, id);
    const now = new Date();
    await tx
      .update(paymentRequests)
      .set({ status: 'rejected', reviewedBy: adminId, reviewedAt: now, reviewNote: reason.slice(0, 500), updatedAt: now })
      .where(eq(paymentRequests.id, id));
    await audit(tx, adminId, 'payment_request.reject', 'payment_request', id, { number: r.number });
    const chat = await payerChat(tx, r.userId, r.telegramUserId);
    if (chat) {
      await queueBotMessage(
        tx,
        'premium',
        chat,
        `❌ <b>To‘lov rad etildi.</b>\n№${r.number}. Sabab: ${escHtml(reason.slice(0, 300))}\nSavol bo‘lsa, maktab ma’muriyatiga murojaat qiling. Qayta sotib olish: /start`,
        {
          dedupeKey: `payreq-no:${id}`,
        },
      );
    }
    return r.userId
      ? createNotifications(tx, [
          { userId: r.userId, kind: 'payment_request.rejected', title: 'To‘lov arizasi rad etildi', body: `№${r.number}: ${reason.slice(0, 300)}`, dedupeKey: `payreq-rej:${id}` },
        ])
      : [];
  });
  dispatchNotifications(ids);
}

const escHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The payer's chat with the Premium bot: the order's Telegram account, else their linked one. */
async function payerChat(tx: Tx, userId: string | null, telegramUserId: number | null): Promise<number | null> {
  if (telegramUserId) return telegramUserId; // private chat id = Telegram user id
  if (!userId) return null;
  const identity = await tx.query.telegramIdentities.findFirst({ where: eq(telegramIdentities.userId, userId), columns: { chatId: true } });
  return identity?.chatId ?? null;
}

/** May the actor read this receipt? Its payer and administrators only (file-access.ts). */
export async function canReadReceipt(actor: { id: string; role: string }, fileId: string): Promise<boolean | null> {
  const r = await db.query.paymentRequests.findFirst({ where: eq(paymentRequests.receiptFileId, fileId), columns: { userId: true } });
  if (!r) return null;
  return actor.role === 'admin' || r.userId === actor.id;
}
