/**
 * Premium subscription: tariffs, activation and expiry.
 *
 *  - Each person buys for themselves. Premium unlocks what is worth paying for in this school
 *    system — for students and parents: up to 3 months of history (grades, attendance, reports,
 *    Ziyo; free: the last 3 days) and, for parents, the live location of their own verified child.
 *    Teachers' and the director's work never depends on a subscription, so premium is not sold to
 *    them (they have it free). Nothing is ever deleted when premium ends: only how far back the
 *    screens look changes.
 *  - Bought only in the Premium bot (@super_adminuz_bot) by card transfer; it starts only when an
 *    administrator approves the order (payment-requests.ts). There are no payment gateways; older
 *    gateway payments stay in the history as they were.
 *  - A new purchase continues after the current period (stacked), so no paid day is lost.
 *  - Once in a lifetime each student or parent may try Premium free for 3 days (`startPremiumTrial`).
 *    It is warned about a day before its end and simply ends — it never turns into a paid subscription
 *    (nothing is charged, ever, without the person buying a tariff).
 */
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lte, ne, notExists, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db, type Tx } from '../db/index.js';
import { paymentRequests, payments, premiumEvents, subscriptionPlans, subscriptions, users, type PaymentMethod, type PaymentProvider, type Role } from '../db/schema.js';
import { AppError, badRequest, conflict, forbidden, isUniqueViolation, notFound } from '../lib/errors.js';
import { addDays, addMonths, schoolToday } from '../lib/time.js';
import { audit } from './audit.js';
import { createNotifications, dispatchNotifications } from './notifications.js';

export const PREMIUM_ROLES: readonly Role[] = ['student', 'parent'];
/** How far back students and parents see grades and attendance: 3 days free, up to 3 months with premium. */
export const FREE_HISTORY_DAYS = 3;
export const PREMIUM_HISTORY_MONTHS = 3;

export type HistoryPeriod = '3d' | '1m' | '2m' | '3m';
export const HISTORY_PERIODS: readonly { key: HistoryPeriod; label: string; premium: boolean }[] = [
  { key: '3d', label: '3 kun', premium: false },
  { key: '1m', label: '1 oy', premium: true },
  { key: '2m', label: '2 oy', premium: true },
  { key: '3m', label: '3 oy', premium: true },
];
export const isHistoryPeriod = (v: unknown): v is HistoryPeriod => HISTORY_PERIODS.some((p) => p.key === v);

/** First day of a period that ends today (school time zone). «3 kun» = today and the 2 days before. */
export function periodStart(key: HistoryPeriod, today = schoolToday()): string {
  return key === '3d' ? addDays(today, -(FREE_HISTORY_DAYS - 1)) : addMonths(today, -Number(key[0]));
}

/** How older payments were made (history); new ones are all card transfers approved by an administrator. */
/** New payments are only card transfers approved in @super_adminuz_bot; the rest name payments made before the switch. */
export const METHOD_LABEL: Record<PaymentMethod, string> = { card: 'Karta o‘tkazmasi', payme: 'Payme (eski)', click: 'Click (eski)', uzcard: 'Uzcard (eski)', humo: 'Humo (eski)' };
export const som = (tiyin: number) => Math.round(tiyin) / 100;
export const fmtSom = (tiyin: number) => `${som(tiyin).toLocaleString('ru-RU').replace(/,/g, ' ')} so‘m`;

// ---------------------------------------------------------------- plans

export async function listPlans(activeOnly = true) {
  const rows = await db
    .select()
    .from(subscriptionPlans)
    .where(activeOnly ? eq(subscriptionPlans.isActive, true) : undefined)
    .orderBy(asc(subscriptionPlans.sort));
  return rows.map((p) => ({
    id: p.id,
    title: p.title,
    months: p.months,
    priceTiyin: p.priceTiyin,
    priceSom: som(p.priceTiyin),
    perMonthSom: Math.round(som(p.priceTiyin) / p.months),
    isActive: p.isActive,
    features: p.features ?? [],
    updatedAt: p.updatedAt,
  }));
}

export type PlanInput = { priceSom?: number; isActive?: boolean; title?: string; months?: number; features?: string[] };

/**
 * The administration edits a tariff: price, title, length and the listed features (§20.1). Paid
 * orders keep the months and the price they were bought with; only new purchases use the change.
 */
export async function updatePlan(adminId: string, id: string, input: PlanInput) {
  await db.transaction(async (tx) => {
    const plan = await tx.query.subscriptionPlans.findFirst({ where: eq(subscriptionPlans.id, id) });
    if (!plan) throw notFound('Tarif topilmadi');
    const set: Partial<typeof subscriptionPlans.$inferInsert> = { updatedBy: adminId, updatedAt: new Date() };
    if (input.priceSom !== undefined) {
      if (!Number.isInteger(input.priceSom) || input.priceSom < 1000 || input.priceSom > 100_000_000) throw badRequest('Narx 1 000 dan 100 000 000 so‘mgacha butun son bo‘lsin');
      set.priceTiyin = input.priceSom * 100;
    }
    if (input.isActive !== undefined) set.isActive = input.isActive;
    if (input.title !== undefined) {
      const title = input.title.trim().replace(/\s+/g, ' ');
      if (title.length < 2 || title.length > 40) throw badRequest('Tarif nomi 2–40 belgi bo‘lsin');
      set.title = title;
    }
    if (input.months !== undefined) {
      if (!Number.isInteger(input.months) || input.months < 1 || input.months > 36) throw badRequest('Muddat 1 dan 36 oygacha bo‘lsin');
      set.months = input.months;
    }
    if (input.features !== undefined) {
      const features = input.features.map((f) => f.trim().replace(/\s+/g, ' ')).filter(Boolean);
      if (features.length > 8 || features.some((f) => f.length > 120)) throw badRequest('Ko‘pi bilan 8 ta imkoniyat, har biri 120 belgigacha');
      set.features = features;
    }
    await tx.update(subscriptionPlans).set(set).where(eq(subscriptionPlans.id, id));
    await audit(tx, adminId, 'plan.update', 'subscription_plan', id, {
      ...(input.priceSom !== undefined ? { from: som(plan.priceTiyin), to: input.priceSom } : {}),
      ...(input.isActive !== undefined ? { active: input.isActive } : {}),
      ...(set.title !== undefined && set.title !== plan.title ? { title: { from: plan.title, to: set.title } } : {}),
      ...(set.months !== undefined && set.months !== plan.months ? { months: { from: plan.months, to: set.months } } : {}),
      ...(set.features !== undefined ? { features: set.features.length } : {}),
    });
  });
  return (await listPlans(false)).find((p) => p.id === id)!;
}

// ---------------------------------------------------------------- premium state

const live = (now: Date) => and(isNull(subscriptions.cancelledAt), lte(subscriptions.startsAt, now), gt(subscriptions.endsAt, now));

/** What a period is called for people: its tariff, «… (bepul)» when the platform owner gave it. */
export function periodTitle(p: { source: string; planTitle: string | null }): string {
  if (p.source === 'trial') return 'Bepul sinov (3 kun)';
  if (p.source === 'admin_grant') return p.planTitle ? `${p.planTitle} (bepul)` : 'Maxsus muddat (bepul)';
  return p.planTitle ?? 'Premium';
}

/** The free trial's length. */
export const TRIAL_DAYS = 3;

/** May this person start the free trial now? (Students and parents, once ever, while without Premium.) */
export async function trialAvailable(userId: string, role: Role, now = new Date()): Promise<boolean> {
  if (!PREMIUM_ROLES.includes(role)) return false;
  const [used] = await db
    .select({ n: count() })
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, userId), eq(subscriptions.source, 'trial')));
  if ((used?.n ?? 0) > 0) return false;
  const [active] = await db
    .select({ n: count() })
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, userId), live(now)));
  return (active?.n ?? 0) === 0;
}

/**
 * The once-in-a-lifetime free trial: Premium for 3 days from now. Refused while Premium is active (it
 * stays available for later) and after it was used once. Recorded in the Premium history.
 */
export async function startPremiumTrial(user: { id: string; role: Role }, now = new Date()) {
  if (!PREMIUM_ROLES.includes(user.role)) throw forbidden('O‘qituvchi va ma’muriyat uchun Premium bepul — sinov kerak emas', 'trial_not_needed');
  const [active] = await db
    .select({ n: count() })
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, user.id), live(now)));
  if ((active?.n ?? 0) > 0) throw conflict('Sizda Premium faol — sinovni keyinroq (Premium tugagach) boshlashingiz mumkin', 'premium_active');
  const endsAt = new Date(now.getTime() + TRIAL_DAYS * 86_400_000);
  try {
    const id = await db.transaction(async (tx) => {
      const [sub] = await tx.insert(subscriptions).values({ userId: user.id, planId: null, source: 'trial', startsAt: now, endsAt }).returning({ id: subscriptions.id });
      await tx.insert(premiumEvents).values({
        userId: user.id,
        action: 'TRIAL_STARTED',
        paid: false,
        actorId: user.id,
        subscriptionId: sub!.id,
        days: TRIAL_DAYS,
        prevUntil: null,
        newUntil: endsAt,
        reason: 'Bepul sinov (bir marta)',
      });
      await audit(tx, user.id, 'premium.trial_start', 'user', user.id, { until: endsAt.toISOString() });
      const ids = await createNotifications(tx, [
        {
          userId: user.id,
          kind: 'premium.trial_started',
          title: 'Premium sinov boshlandi',
          body: `${TRIAL_DAYS} kunlik bepul sinov ${endsAt.toISOString().slice(0, 10)} gacha. Tugagach o‘zi to‘xtaydi — hech qanday to‘lov olinmaydi.`,
          dedupeKey: `premium-trial:${sub!.id}`,
        },
      ]);
      return { sub: sub!.id, ids };
    });
    dispatchNotifications(id.ids);
    return premiumStatus(user.id, now);
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('Bepul sinovdan avval foydalangansiz (bir marta beriladi)', 'trial_used');
    throw err;
  }
}

export async function premiumStatus(userId: string, now = new Date()) {
  const [current] = await db
    .select({
      id: subscriptions.id,
      planId: subscriptions.planId,
      source: subscriptions.source,
      startsAt: subscriptions.startsAt,
      endsAt: subscriptions.endsAt,
      title: subscriptionPlans.title,
      amountTiyin: payments.amountTiyin,
    })
    .from(subscriptions)
    .leftJoin(subscriptionPlans, eq(subscriptionPlans.id, subscriptions.planId))
    .leftJoin(payments, eq(payments.id, subscriptions.paymentId))
    .where(and(eq(subscriptions.userId, userId), live(now)))
    .orderBy(desc(subscriptions.endsAt))
    .limit(1);
  // Paid periods may follow each other: premium lasts until the end of the chain.
  const [last] = await db
    .select({ endsAt: sql<Date>`max(${subscriptions.endsAt})` })
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, userId), isNull(subscriptions.cancelledAt), gt(subscriptions.endsAt, now)));
  const until = last?.endsAt ? new Date(last.endsAt) : null;
  const free = current?.source === 'admin_grant';
  const trial = current?.source === 'trial';
  return {
    active: Boolean(current),
    plan: current ? { id: current.planId ?? (trial ? 'trial' : 'admin'), title: periodTitle({ source: current.source, planTitle: current.title }) } : null,
    /** 'paid' — bought; 'free' — given by the platform owner (no payment); 'trial' — the free 3-day trial. */
    source: current ? (trial ? ('trial' as const) : free ? ('free' as const) : ('paid' as const)) : null,
    amountSom: current && !free && !trial && current.amountTiyin !== null ? som(current.amountTiyin) : null,
    startsAt: current?.startsAt ?? null,
    endsAt: current?.endsAt ?? null,
    until: current ? until : null,
    daysLeft: current && until ? Math.max(0, Math.ceil((until.getTime() - now.getTime()) / 86_400_000)) : 0,
  };
}

/** Premium now — the school's administrators and teachers have it free (checked here, on the server). */
export async function hasPremium(userId: string): Promise<boolean> {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { role: true, isActive: true } });
  if (user?.isActive && (user.role === 'admin' || user.role === 'teacher')) return true;
  const [row] = await db
    .select({ n: count() })
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, userId), live(new Date())));
  return (row?.n ?? 0) > 0;
}

export type ResolvedHistory = { key: HistoryPeriod; label: string; from: string; premium: boolean };

/**
 * The period a student or parent sees (grades, attendance, Ziyo, the bot): the one asked for if
 * allowed — by default the longest they may see (3 days free, 3 months with premium). Asking for a
 * premium period without premium is a 402. Teachers and the director: null (the full journal).
 */
export async function resolveHistory(viewer: { id: string; role: Role }, requested?: HistoryPeriod | null): Promise<ResolvedHistory | null> {
  if (viewer.role !== 'student' && viewer.role !== 'parent') return null;
  const premium = await hasPremium(viewer.id);
  const key: HistoryPeriod = requested ?? (premium ? '3m' : '3d');
  const def = HISTORY_PERIODS.find((p) => p.key === key) ?? HISTORY_PERIODS[0]!;
  if (def.premium && !premium) {
    throw new AppError(402, 'premium_required', `${def.label}lik ma’lumotlar Premium obunada ochiladi. Bepul — oxirgi ${FREE_HISTORY_DAYS} kun.`);
  }
  return { key: def.key, label: def.label, from: periodStart(def.key), premium };
}

/** A report period for a student or parent, shortened to the history they may see. Staff: unchanged. */
export async function clampPeriodToHistory(viewer: { id: string; role: Role }, period: { from: string; to: string }) {
  const h = await resolveHistory(viewer);
  if (!h) return period;
  const from = period.from < h.from ? h.from : period.from;
  return { from, to: period.to < from ? from : period.to };
}

// ---------------------------------------------------------------- orders

type PaymentRow = typeof payments.$inferSelect;

const publicOrder = (p: PaymentRow & { planTitle?: string | null }) => ({
  id: p.id,
  number: p.number,
  planId: p.planId,
  planTitle: p.planTitle ?? null,
  months: p.months,
  amountTiyin: p.amountTiyin,
  amountSom: som(p.amountTiyin),
  provider: p.provider,
  method: p.method,
  status: p.status,
  createdAt: p.createdAt,
  paidAt: p.paidAt,
  cancelledAt: p.cancelledAt,
});

export async function subscriptionOverview(userId: string) {
  const [premium, periods, history] = await Promise.all([
    premiumStatus(userId),
    db
      .select({
        id: subscriptions.id,
        source: subscriptions.source,
        planTitle: subscriptionPlans.title,
        startsAt: subscriptions.startsAt,
        endsAt: subscriptions.endsAt,
        cancelledAt: subscriptions.cancelledAt,
      })
      .from(subscriptions)
      .leftJoin(subscriptionPlans, eq(subscriptionPlans.id, subscriptions.planId))
      .where(eq(subscriptions.userId, userId))
      .orderBy(desc(subscriptions.startsAt))
      .limit(50)
      .then((rows) => rows.map((r) => ({ ...r, planTitle: periodTitle(r), free: r.source === 'admin_grant' || r.source === 'trial', trial: r.source === 'trial' }))),
    db
      .select({ p: payments, planTitle: subscriptionPlans.title })
      .from(payments)
      .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, payments.planId))
      .where(and(eq(payments.userId, userId), ne(payments.status, 'expired')))
      .orderBy(desc(payments.createdAt))
      .limit(50),
  ]);
  return { premium, periods, payments: history.map((h) => publicOrder({ ...h.p, planTitle: h.planTitle })) };
}

// ---------------------------------------------------------------- confirmed by the payment system

/**
 * Turns a confirmed payment into a premium period. Called only by the payment-system callbacks,
 * inside their transaction, after the provider confirmed the money. Idempotent.
 */
export async function activatePaidOrder(tx: Tx, paymentId: string, paidAt: Date) {
  const [p] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for('update');
  if (!p) throw notFound('Buyurtma topilmadi');
  if (p.status === 'paid' && p.subscriptionId) return { subscriptionId: p.subscriptionId, notificationIds: [] as string[], startsAt: null, endsAt: null, prevUntil: null };
  if (!p.userId) throw new AppError(409, 'order_without_user', 'Buyurtma egasi o‘chirilgan');
  // Continue after the current (or already bought) period, so no paid day is lost.
  // (As text, so the new period starts exactly — to the microsecond — where the last one ends.)
  const [chain] = await tx
    .select({ endsAt: sql<string | null>`max(${subscriptions.endsAt})::text` })
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, p.userId), isNull(subscriptions.cancelledAt), gt(subscriptions.endsAt, paidAt)));
  const start = chain?.endsAt ?? paidAt.toISOString();
  const [sub] = await tx
    .insert(subscriptions)
    .values({ userId: p.userId, planId: p.planId, paymentId: p.id, startsAt: sql`${start}::timestamptz`, endsAt: sql`${start}::timestamptz + make_interval(months => ${p.months})` })
    .returning();
  await tx.update(payments).set({ status: 'paid', paidAt, subscriptionId: sub!.id }).where(eq(payments.id, p.id));
  await audit(tx, null, 'payment.paid', 'payment', p.id, { provider: p.provider, amount: som(p.amountTiyin), plan: p.planId });
  const plan = await tx.query.subscriptionPlans.findFirst({ where: eq(subscriptionPlans.id, p.planId) });
  const notificationIds = await createNotifications(tx, [
    {
      userId: p.userId,
      kind: 'premium.paid',
      title: 'Premium faollashtirildi',
      body: `${plan?.title ?? p.planId} · ${fmtSom(p.amountTiyin)} · ${sub!.endsAt.toISOString().slice(0, 10)} gacha. Rahmat!`,
      dedupeKey: `premium-paid:${p.id}`,
    },
  ]);
  // Premium's end before this payment (a stacked period starts exactly there) and after it.
  return { subscriptionId: sub!.id, notificationIds, startsAt: sub!.startsAt, endsAt: sub!.endsAt, prevUntil: chain?.endsAt ? sub!.startsAt : null };
}

/**
 * The money went back (the payment system, or the platform owner for a card transfer — `actorId`): the period ends
 * at once.
 */
export async function refundPaidOrder(tx: Tx, paymentId: string, reason: string, actorId: string | null = null) {
  const [p] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for('update');
  if (!p) throw notFound('Buyurtma topilmadi');
  const now = new Date();
  await tx.update(payments).set({ status: 'refunded', cancelledAt: now, cancelReason: reason }).where(eq(payments.id, paymentId));
  if (p.subscriptionId) {
    const [s] = await tx.select().from(subscriptions).where(eq(subscriptions.id, p.subscriptionId)).for('update');
    if (s && !s.cancelledAt) {
      await tx.update(subscriptions).set({ cancelledAt: now, cancelReason: reason }).where(eq(subscriptions.id, s.id));
      // Periods bought after it move earlier by its unused part, so paid time stays continuous.
      const unusedSecs = (s.endsAt.getTime() - Math.max(now.getTime(), s.startsAt.getTime())) / 1000;
      if (unusedSecs > 0) {
        await tx
          .update(subscriptions)
          .set({
            startsAt: sql`greatest(${subscriptions.startsAt} - make_interval(secs => ${unusedSecs}), ${now.toISOString()}::timestamptz)`,
            endsAt: sql`${subscriptions.endsAt} - make_interval(secs => ${unusedSecs})`,
          })
          .where(and(eq(subscriptions.userId, s.userId), isNull(subscriptions.cancelledAt), gte(subscriptions.startsAt, s.endsAt)));
      }
    }
  }
  await audit(tx, actorId, 'payment.refunded', 'payment', p.id, { provider: p.provider, amount: som(p.amountTiyin), reason });
  return p.userId
    ? createNotifications(tx, [
        {
          userId: p.userId,
          kind: 'premium.refunded',
          title: 'To‘lov qaytarildi',
          body: `${fmtSom(p.amountTiyin)} qaytarildi — shu to‘lov bo‘yicha premium to‘xtatildi.`,
          dedupeKey: `premium-refund:${p.id}`,
        },
      ])
    : Promise.resolve([] as string[]);
}

export async function cancelUnpaidOrder(tx: Tx, paymentId: string, reason: string) {
  await tx
    .update(payments)
    .set({ status: 'cancelled', cancelledAt: new Date(), cancelReason: reason })
    .where(and(eq(payments.id, paymentId), inArray(payments.status, ['created', 'pending'])));
}

// ---------------------------------------------------------------- background work

const ORDER_TTL_MS = 24 * 3_600_000;
/** Older gateway orders (before the Premium bot) nobody paid within a day are closed. */
export async function expireStaleOrders(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - ORDER_TTL_MS);
  const res = await db
    .update(payments)
    .set({ status: 'expired' })
    .where(or(and(eq(payments.status, 'created'), lte(payments.createdAt, cutoff)), and(eq(payments.status, 'pending'), eq(payments.provider, 'click'), lte(payments.clickPreparedAt, cutoff))))
    .returning({ id: payments.id });
  return res.length;
}

/**
 * Warns 3 days and 1 day before premium ends (only at the end of a chain of periods) and says when
 * it has ended. Dedupe keys make repeated runs harmless.
 */
export async function sendSubscriptionReminders(now = new Date()): Promise<number> {
  const soon = new Date(now.getTime() + 3 * 86_400_000);
  const recent = new Date(now.getTime() - 2 * 86_400_000);
  const later = alias(subscriptions, 'later');
  const rows = await db
    .select({ id: subscriptions.id, userId: subscriptions.userId, endsAt: subscriptions.endsAt, source: subscriptions.source })
    .from(subscriptions)
    .innerJoin(users, eq(users.id, subscriptions.userId))
    .where(
      and(
        isNull(subscriptions.cancelledAt),
        gt(subscriptions.endsAt, recent),
        lte(subscriptions.endsAt, soon),
        eq(users.isActive, true),
        // Only the end of a chain: a later paid period continues it (compared in SQL, at full precision).
        notExists(
          db
            .select({ one: sql`1` })
            .from(later)
            .where(and(eq(later.userId, subscriptions.userId), isNull(later.cancelledAt), gt(later.endsAt, subscriptions.endsAt))),
        ),
      ),
    );
  const items = rows.flatMap((r) => {
    const left = r.endsAt.getTime() - now.getTime();
    const date = r.endsAt.toISOString().slice(0, 10);
    // The free trial: one warning a day before its end, and when it ends — it never renews by itself.
    if (r.source === 'trial') {
      if (left <= 0)
        return [
          {
            userId: r.userId,
            kind: 'premium.trial_ended',
            title: 'Premium sinov tugadi',
            body: 'Bepul sinov tugadi, hech qanday to‘lov olinmadi. Premium’ni davom ettirish uchun tarif tanlang: Premium bo‘limi.',
            dedupeKey: `premium-trial-ended:${r.id}`,
          },
        ];
      if (left <= 86_400_000)
        return [
          {
            userId: r.userId,
            kind: 'premium.trial_ending',
            title: 'Premium sinov ertaga tugaydi',
            body: `Bepul sinov ${date} da tugaydi. U o‘zi pullik obunaga aylanmaydi — davom ettirish uchun tarif tanlang: Premium bo‘limi.`,
            dedupeKey: `premium-trial-1d:${r.id}`,
          },
        ];
      return [];
    }
    if (left <= 0) {
      return {
        userId: r.userId,
        kind: 'premium.ended',
        title: 'Premium muddati tugadi',
        body: 'Premium imkoniyatlar to‘xtatildi. Davom ettirish uchun: Premium bo‘limi.',
        dedupeKey: `premium-ended:${r.id}`,
      };
    }
    if (left <= 86_400_000) {
      return { userId: r.userId, kind: 'premium.ending', title: 'Premium ertaga tugaydi', body: `Premium ${date} da tugaydi. Uzaytirish: Premium bo‘limi.`, dedupeKey: `premium-ends-1d:${r.id}` };
    }
    return {
      userId: r.userId,
      kind: 'premium.ending',
      title: 'Premium 3 kundan so‘ng tugaydi',
      body: `Premium ${date} da tugaydi. Uzaytirish: Premium bo‘limi.`,
      dedupeKey: `premium-ends-3d:${r.id}`,
    };
  });
  const ids = await createNotifications(db, items);
  dispatchNotifications(ids);
  return ids.length;
}

// ---------------------------------------------------------------- director

export async function adminPayments(params: { status?: string; provider?: string; q?: string; limit: number; offset: number }) {
  const filters = [];
  if (params.status) filters.push(eq(payments.status, params.status as PaymentRow['status']));
  if (params.provider) filters.push(eq(payments.provider, params.provider as PaymentProvider));
  if (params.q) {
    const like = `%${params.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    filters.push(sql`(${users.fullName} ilike ${like} or ${users.login} ilike ${like} or ${payments.id}::text ilike ${like})`);
  }
  const where = filters.length ? and(...filters) : undefined;
  const [items, totals, sums, review] = await Promise.all([
    db
      .select({ p: payments, userName: users.fullName, userLogin: users.login, planTitle: subscriptionPlans.title, requestNumber: paymentRequests.number })
      .from(payments)
      .leftJoin(users, eq(users.id, payments.userId))
      .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, payments.planId))
      .leftJoin(paymentRequests, eq(paymentRequests.paymentId, payments.id))
      .where(where)
      .orderBy(desc(payments.createdAt))
      .limit(params.limit)
      .offset(params.offset),
    db.select({ n: count() }).from(payments).leftJoin(users, eq(users.id, payments.userId)).where(where),
    db
      .select({ status: payments.status, n: count(), tiyin: sql<number>`coalesce(sum(${payments.amountTiyin}), 0)::bigint` })
      .from(payments)
      .groupBy(payments.status),
    // Card-transfer orders whose receipt waits for an administrator (the bot's «Tasdiqlash / Rad etish»).
    db
      .select({ n: count() })
      .from(paymentRequests)
      .where(inArray(paymentRequests.status, ['receipt_submitted', 'pending', 'under_review'])),
  ]);
  return {
    items: items.map((r) => ({
      ...publicOrder({ ...r.p, planTitle: r.planTitle }),
      userId: r.p.userId,
      userName: r.userName,
      userLogin: r.userLogin,
      // Card transfers: the bot order number; payments from before the switch keep their old reference.
      requestNumber: r.requestNumber ?? null,
      providerTransaction: r.p.paymeTransactionId ?? (r.p.clickTransId ? String(r.p.clickTransId) : null),
      cancelReason: r.p.cancelReason,
    })),
    total: totals[0]?.n ?? 0,
    byStatus: Object.fromEntries(sums.map((s) => [s.status, { count: s.n, som: som(Number(s.tiyin)) }])),
    reviewQueue: review[0]?.n ?? 0,
  };
}

export async function adminSubscriptions(params: { active?: boolean; limit: number; offset: number }) {
  const now = new Date();
  const where = params.active ? and(live(now)) : undefined;
  const [items, totals] = await Promise.all([
    db
      .select({
        id: subscriptions.id,
        userId: subscriptions.userId,
        userName: users.fullName,
        userLogin: users.login,
        role: users.role,
        source: subscriptions.source,
        planTitle: subscriptionPlans.title,
        startsAt: subscriptions.startsAt,
        endsAt: subscriptions.endsAt,
        cancelledAt: subscriptions.cancelledAt,
      })
      .from(subscriptions)
      .innerJoin(users, eq(users.id, subscriptions.userId))
      .leftJoin(subscriptionPlans, eq(subscriptionPlans.id, subscriptions.planId))
      .where(where)
      .orderBy(desc(subscriptions.startsAt))
      .limit(params.limit)
      .offset(params.offset)
      .then((rows) => rows.map((r) => ({ ...r, planTitle: periodTitle(r), free: r.source === 'admin_grant' }))),
    db.select({ n: count() }).from(subscriptions).where(where),
  ]);
  const [activeUsers] = await db
    .select({ n: sql<number>`count(distinct ${subscriptions.userId})::int` })
    .from(subscriptions)
    .where(live(now));
  return { items, total: totals[0]?.n ?? 0, activeUsers: activeUsers?.n ?? 0 };
}
