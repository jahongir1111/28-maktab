/**
 * Premium managed by the platform owner (SUPER_ADMIN) by a person's ID — in @super_adminuz_bot.
 *
 *  - A person is found only by an exact identifier: the internal user id (the main one) or their
 *    Telegram id. A Telegram username changes, so it is never used to find anyone. The card shows only
 *    what is needed to be sure it is the right person: name, login, role, school, account state, the
 *    linked Telegram id / username and Premium — never a password, phone, grades or locations.
 *  - Premium given here is free: `ADMIN_GRANTED` periods with who gave it and why, never counted as
 *    income; paid Premium (approved card transfers) is recorded apart (payments).
 *  - Extending adds to the current end (or starts now when Premium has ended) — it never shortens.
 *    Changing the end date may shorten it on purpose (the bot says so before the confirmation).
 *    Cancelling ends every current and later period; payments are never touched.
 *  - Every change is one transaction under a lock on the person, written to `premium_events` (before
 *    and after, the reason, how the person was found) and the audit log; one confirmation takes effect
 *    once (`op_key`). The person gets a notification (website, app) and a message from the Premium bot.
 */
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, like, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { currentTenant, db, inSchoolOf, type Tx } from '../db/index.js';
import { auditLogs, paymentRequests, payments, premiumEvents, schools, subscriptionPlans, subscriptions, telegramAccounts, telegramIdentities, users, type UserRole } from '../db/schema.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { schoolDateTime } from '../lib/time.js';
import { ACTION_LABELS, actorName, audit } from './audit.js';
import { createNotifications, dispatchNotifications } from './notifications.js';
import { PREMIUM_ROLES, periodTitle, premiumStatus, som } from './subscriptions.js';
import { queueBotMessage } from './telegram-identity.js';
import { matchAny } from '../lib/search.js';

export const PREMIUM_ACTION_LABEL = {
  PAID: 'To‘lov orqali (chek tasdiqlandi)',
  ADMIN_GRANTED: 'Bepul berildi (ADMIN_GRANTED)',
  EXTENDED: 'Uzaytirildi',
  CHANGED: 'Tugash sanasi o‘zgartirildi',
  CANCELLED: 'Bekor qilindi',
  REFUNDED: 'To‘lov qaytarildi (Premium to‘xtatildi)',
} as const;
export type PremiumAction = keyof typeof PREMIUM_ACTION_LABEL;
export type FoundBy = 'user_id' | 'telegram_id' | 'name';
export const FOUND_BY_LABEL: Record<FoundBy, string> = { user_id: 'ichki ID', telegram_id: 'Telegram ID', name: 'saytda ism yoki login orqali' };
export type Duration = { months: number; days?: undefined } | { days: number; months?: undefined };

/** The choices in the bot: 1 month, 2 months, 1 year, 3 years (a custom length is typed). */
export const GRANT_PRESETS: readonly { key: string; label: string; duration: Duration }[] = [
  { key: '1m', label: '1 oy', duration: { months: 1 } },
  { key: '2m', label: '2 oy', duration: { months: 2 } },
  { key: '1y', label: '1 yil', duration: { months: 12 } },
  { key: '3y', label: '3 yil', duration: { months: 36 } },
];
export const MAX_GRANT_MONTHS = 36;
export const MAX_GRANT_DAYS = 1100;

export const ROLE_UZ: Record<UserRole, string> = { admin: 'Ma’muriyat (ADMIN)', teacher: 'O‘qituvchi', student: 'O‘quvchi', parent: 'Ota-ona', super_admin: 'Platforma egasi' };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric' });
/** «31.12.2026» in school time. */
export const fmtDate = (d: Date | string | null | undefined) => (d ? dateFmt.format(new Date(d)).replace(/\//g, '.') : '—');
export const durationText = (d: { months?: number | null; days?: number | null }) => (d.months ? (d.months % 12 === 0 ? `${d.months / 12} yil` : `${d.months} oy`) : d.days ? `${d.days} kun` : '—');

// ---------------------------------------------------------------- input

/** What was typed: an internal user id, or a Telegram id. A username is refused with the reason. */
export function parseLookup(raw: string): { foundBy: FoundBy; value: string } {
  const q = String(raw ?? '')
    .trim()
    .replace(/\s+/g, '');
  if (UUID_RE.test(q)) return { foundBy: 'user_id', value: q.toLowerCase() };
  // Telegram user ids are positive integers (older accounts have short ones).
  if (/^[1-9]\d{0,14}$/.test(q)) return { foundBy: 'telegram_id', value: q };
  if (/^@?[A-Za-z][A-Za-z0-9_]{3,31}$/.test(q))
    throw badRequest(
      'Telegram username o‘zgarishi mumkin — u bilan qidirilmaydi. Foydalanuvchining ichki ID raqamini (36 belgili, masalan 3f2a9c1e-…) yoki Telegram ID raqamini (faqat raqamlar) yuboring.',
      'username_not_id',
    );
  throw badRequest('ID tanilmadi. Ichki foydalanuvchi ID (36 belgili, masalan 3f2a9c1e-…) yoki Telegram ID (faqat raqamlar) yuboring.', 'bad_id');
}

/** «10 kun», «3 oy», «1 yil» → a duration; the unit is required (a bare number is ambiguous). */
export function parseCustomDuration(raw: string): Duration {
  const m = /^(\d{1,4})\s*(kun|kunlik|k|oy|oylik|yil|yillik)$/i.exec(String(raw ?? '').trim());
  if (!m) throw badRequest('Muddatni son va birligi bilan yozing: masalan «10 kun», «3 oy» yoki «1 yil».', 'bad_duration');
  const n = Number(m[1]);
  const unit = m[2]!.toLowerCase();
  return checkDuration(unit.startsWith('k') ? { days: n } : unit.startsWith('o') ? { months: n } : { months: n * 12 });
}

export function checkDuration(d: Duration): Duration {
  if (d.months !== undefined) {
    if (!Number.isInteger(d.months) || d.months < 1 || d.months > MAX_GRANT_MONTHS) throw badRequest(`Muddat 1 oydan ${MAX_GRANT_MONTHS} oygacha (3 yil) bo‘lsin`, 'bad_duration');
    return { months: d.months };
  }
  if (!Number.isInteger(d.days) || d.days < 1 || d.days > MAX_GRANT_DAYS) throw badRequest(`Muddat 1 kundan ${MAX_GRANT_DAYS} kungacha bo‘lsin`, 'bad_duration');
  return { days: d.days };
}

function checkReason(raw: string): string {
  const t = String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (t.length < 3) throw badRequest('Sababini yozing (kamida 3 belgi)', 'reason_required');
  return t.slice(0, 300);
}

/** «31.12.2026» or «2026-12-31» → the end of that day in school time (Premium works the whole day). */
export function parseEndDate(raw: string): { date: string; endsAt: Date } {
  const s = String(raw ?? '').trim();
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const date = dmy ? `${dmy[3]}-${dmy[2]!.padStart(2, '0')}-${dmy[1]!.padStart(2, '0')}` : iso ? s : null;
  const start = date ? schoolDateTime(date, '23:59') : null;
  // 23:59 in Tashkent (UTC+5) is the same calendar day in UTC; 31.02 or 13.13 would roll over.
  if (!date || !start || Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== date) throw badRequest('Sanani KK.OO.YYYY ko‘rinishida yozing, masalan 31.12.2026', 'bad_date');
  return { date, endsAt: new Date(start.getTime() + 59_000) };
}

// ---------------------------------------------------------------- the person

export type PremiumUserCard = NonNullable<Awaited<ReturnType<typeof premiumUserCard>>>;

/** What the platform owner sees to be sure it is the right person (nothing private beyond it). */
export async function premiumUserCard(userId: string, now = new Date()) {
  if (!UUID_RE.test(userId)) return null;
  const [u] = await db
    .select({ id: users.id, fullName: users.fullName, login: users.login, role: users.role, isActive: users.isActive, schoolId: users.schoolId })
    .from(users)
    .where(eq(users.id, userId));
  if (!u) return null;
  const [identity, roleLink, school, status] = await Promise.all([
    db.query.telegramIdentities.findFirst({ where: eq(telegramIdentities.userId, userId), columns: { telegramUserId: true, telegramUsername: true } }),
    db.query.telegramAccounts.findFirst({ where: and(eq(telegramAccounts.userId, userId), ne(telegramAccounts.bot, 'super_admin')), columns: { telegramUserId: true } }),
    // The person's school (a school connection reads only its own row; the owner reads any).
    u.schoolId ? db.query.schools.findFirst({ where: eq(schools.id, u.schoolId), columns: { name: true } }) : Promise.resolve(undefined),
    premiumStatus(userId, now),
  ]);
  const byRole = u.role === 'teacher' || u.role === 'admin';
  const eligible = u.isActive && (PREMIUM_ROLES as readonly string[]).includes(u.role);
  const notEligible = !u.isActive
    ? 'Akkaunt o‘chirilgan (faol emas) — Premium berib bo‘lmaydi.'
    : byRole
      ? 'O‘qituvchi va ma’muriyat uchun Premium doim bepul — berish shart emas.'
      : u.role === 'super_admin'
        ? 'Platforma egasi — Premium unga tegishli emas.'
        : null;
  return {
    id: u.id,
    fullName: u.fullName,
    login: u.login,
    role: u.role,
    roleLabel: ROLE_UZ[u.role],
    isActive: u.isActive,
    statusLabel: u.isActive ? 'Faol' : 'O‘chirilgan (faol emas)',
    school: school?.name ?? '28-Global maktab',
    telegram: identity ? { id: identity.telegramUserId, username: identity.telegramUsername } : roleLink ? { id: roleLink.telegramUserId, username: null } : null,
    eligible,
    notEligible,
    premium: {
      active: status.active || (byRole && u.isActive),
      byRole: byRole && u.isActive,
      source: status.source,
      title: status.plan?.title ?? null,
      startsAt: status.startsAt,
      until: status.until,
      daysLeft: status.daysLeft,
    },
  };
}

/**
 * Finds people by an exact internal user id or Telegram id. A Telegram id may belong to more than one
 * account (a parent and a child on one phone): all are returned and the owner picks the right one.
 */
export async function findPremiumUsers(raw: string) {
  const { foundBy, value } = parseLookup(raw);
  let ids: string[];
  if (foundBy === 'user_id') ids = [value];
  else {
    const tg = Number(value);
    const [verified, linked] = await Promise.all([
      db.select({ userId: telegramIdentities.userId }).from(telegramIdentities).where(eq(telegramIdentities.telegramUserId, tg)),
      db
        .select({ userId: telegramAccounts.userId })
        .from(telegramAccounts)
        .where(and(eq(telegramAccounts.telegramUserId, tg), ne(telegramAccounts.bot, 'super_admin'))),
    ]);
    ids = [...new Set([...verified, ...linked].map((r) => r.userId))];
  }
  const cards = (await Promise.all(ids.map((id) => premiumUserCard(id)))).filter((c): c is PremiumUserCard => c !== null);
  return { foundBy, lookup: value, users: cards };
}

/**
 * The website's search for the school's administration: an exact internal ID or Telegram ID as in the
 * bot, otherwise a part of the name or the login (only students and parents — the roles with Premium).
 * The change itself always goes by the chosen person's internal ID.
 */
export async function searchPremiumUsers(raw: string, limit = 10) {
  const q = raw.trim().replace(/^@/, '');
  if (q.length < 2) return { foundBy: 'name' as FoundBy, lookup: q, users: [] as PremiumUserCard[] };
  try {
    const exact = await findPremiumUsers(q);
    if (exact.users.length) return exact;
  } catch {
    // not an ID: a name or a login
  }
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(inArray(users.role, [...PREMIUM_ROLES]), matchAny([users.fullName, users.login], q)))
    .orderBy(asc(users.fullName))
    .limit(limit);
  const cards = (await Promise.all(rows.map((r) => premiumUserCard(r.id)))).filter((c): c is PremiumUserCard => c !== null);
  return { foundBy: 'name' as FoundBy, lookup: q, users: cards };
}

// ---------------------------------------------------------------- changes

/**
 * A change is made in the person's school (docs/MULTI_SCHOOL.md): the platform owner works in platform
 * mode and is moved into that school; a school's administrator already works only in their own.
 */
async function inPersonSchool<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  if (!currentTenant().platform) return fn();
  if (!UUID_RE.test(userId)) throw notFound('Foydalanuvchi topilmadi');
  const [u] = await db.select({ schoolId: users.schoolId }).from(users).where(eq(users.id, userId));
  if (!u) throw notFound('Foydalanuvchi topilmadi');
  return inSchoolOf(u.schoolId, fn);
}

export type PremiumOp = { userId: string; reason: string; foundBy?: FoundBy | null; lookup?: string | null; opKey: string };
export type PremiumResult = { already: boolean; eventId: string; action: PremiumAction; prevUntil: Date | null; newUntil: Date | null };

async function lockPerson(tx: Tx, userId: string) {
  if (!UUID_RE.test(userId)) throw notFound('Foydalanuvchi topilmadi');
  const [u] = await tx.select({ id: users.id, fullName: users.fullName, role: users.role, isActive: users.isActive }).from(users).where(eq(users.id, userId)).for('update');
  if (!u) throw notFound('Foydalanuvchi topilmadi');
  return u;
}

function mustBeEligible(u: { role: UserRole; isActive: boolean }) {
  if (!u.isActive) throw conflict('Akkaunt o‘chirilgan (faol emas) — Premium o‘zgartirilmaydi', 'account_inactive');
  if (!(PREMIUM_ROLES as readonly string[]).includes(u.role))
    throw conflict(u.role === 'super_admin' ? 'Platforma egasiga Premium berilmaydi' : 'O‘qituvchi va ma’muriyat uchun Premium doim bepul — berish shart emas', 'not_premium_role');
}

/** One confirmation, once: the change it already made. */
async function done(tx: Tx, opKey: string): Promise<PremiumResult | null> {
  const [e] = await tx.select().from(premiumEvents).where(eq(premiumEvents.opKey, opKey));
  return e ? { already: true, eventId: e.id, action: e.action as PremiumAction, prevUntil: e.prevUntil, newUntil: e.newUntil } : null;
}

/** The end of the person's current chain of periods (paid or free), exact to the microsecond. */
async function chainEnd(tx: Tx, userId: string, now: Date) {
  const [r] = await tx
    .select({ text: sql<string | null>`max(${subscriptions.endsAt})::text`, at: sql<Date | null>`max(${subscriptions.endsAt})` })
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, userId), isNull(subscriptions.cancelledAt), gt(subscriptions.endsAt, now)));
  return r?.text ? { text: r.text, at: new Date(r.at!) } : null;
}

/** The end of the person's Premium now (null: none) — before and after a refund. */
export async function premiumChainEnd(tx: Tx, userId: string): Promise<Date | null> {
  return (await chainEnd(tx, userId, new Date()))?.at ?? null;
}

/** A card payment the platform owner gave back: one history entry (who, why, the end before and after). */
export async function recordRefundedPremium(tx: Tx, e: { userId: string; actorId: string; paymentRequestId: string; paymentId: string; months: number; reason: string; prevUntil: Date | null }) {
  await tx
    .insert(premiumEvents)
    .values({
      userId: e.userId,
      action: 'REFUNDED',
      paid: true,
      actorId: e.actorId,
      paymentRequestId: e.paymentRequestId,
      paymentId: e.paymentId,
      months: e.months,
      prevUntil: e.prevUntil,
      newUntil: await premiumChainEnd(tx, e.userId),
      reason: e.reason,
      opKey: `refund:${e.paymentRequestId}`,
    })
    .onConflictDoNothing();
}

/** Notification (website, app) and a message from the Premium bot to the person's linked Telegram. */
async function tellPerson(tx: Tx, userId: string, eventId: string, n: { kind: string; title: string; body: string; telegram: string }) {
  const ids = await createNotifications(tx, [{ userId, kind: n.kind, title: n.title, body: n.body, link: '/app/premium', dedupeKey: `premium-ev:${eventId}` }]);
  const identity = await tx.query.telegramIdentities.findFirst({ where: eq(telegramIdentities.userId, userId), columns: { chatId: true } });
  if (identity) await queueBotMessage(tx, 'premium', identity.chatId, n.telegram, { dedupeKey: `premium-ev:${eventId}` });
  return ids;
}

const escHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Free Premium (`ADMIN_GRANTED`) or an extension (`EXTENDED`): a new free period after the current end
 * — or from now when there is no Premium — so nothing is ever shortened. Needs a reason.
 */
export function adminGrantPremium(actorId: string, input: PremiumOp & { duration: Duration; kind: 'grant' | 'extend' }): Promise<PremiumResult> {
  return inPersonSchool(input.userId, () => adminGrantPremiumIn(actorId, input));
}

async function adminGrantPremiumIn(actorId: string, input: PremiumOp & { duration: Duration; kind: 'grant' | 'extend' }): Promise<PremiumResult> {
  const d = checkDuration(input.duration);
  const reason = checkReason(input.reason);
  let notes: string[] = [];
  const result = await db.transaction(async (tx) => {
    const u = await lockPerson(tx, input.userId);
    const before = await done(tx, input.opKey);
    if (before) return before;
    mustBeEligible(u);
    const now = new Date();
    const end = await chainEnd(tx, u.id, now);
    const start = end ? sql`${end.text}::timestamptz` : sql`${now.toISOString()}::timestamptz`;
    const interval = d.months !== undefined ? sql`make_interval(months => ${d.months})` : sql`make_interval(days => ${d.days})`;
    // The tariff of the same length, when there is one («1 oy (bepul)»); a custom length has none.
    const plan = d.months !== undefined ? await tx.query.subscriptionPlans.findFirst({ where: eq(subscriptionPlans.months, d.months), columns: { id: true } }) : undefined;
    const [sub] = await tx
      .insert(subscriptions)
      .values({ userId: u.id, planId: plan?.id ?? null, paymentId: null, source: 'admin_grant', grantedBy: actorId, grantReason: reason, startsAt: start, endsAt: sql`${start} + ${interval}` })
      .returning({ id: subscriptions.id, endsAt: subscriptions.endsAt });
    const action: PremiumAction = input.kind === 'grant' ? 'ADMIN_GRANTED' : 'EXTENDED';
    const [ev] = await tx
      .insert(premiumEvents)
      .values({
        userId: u.id,
        action,
        paid: false,
        actorId,
        foundBy: input.foundBy ?? null,
        lookup: input.lookup ?? null,
        subscriptionId: sub!.id,
        months: d.months ?? null,
        days: d.days ?? null,
        prevUntil: end?.at ?? null,
        newUntil: sub!.endsAt,
        reason,
        opKey: input.opKey,
      })
      .returning({ id: premiumEvents.id });
    await audit(tx, actorId, input.kind === 'grant' ? 'premium.grant' : 'premium.extend', 'user', u.id, {
      eventId: ev!.id,
      duration: durationText(d),
      prevUntil: end?.at.toISOString() ?? null,
      newUntil: sub!.endsAt.toISOString(),
      foundBy: input.foundBy ?? null,
      free: true,
    });
    const until = fmtDate(sub!.endsAt);
    notes = await tellPerson(tx, u.id, ev!.id, {
      kind: input.kind === 'grant' ? 'premium.granted' : 'premium.extended',
      title: input.kind === 'grant' ? 'Sizga Premium berildi' : 'Premium uzaytirildi',
      body: `${durationText(d)} — Premium ${until} gacha faol (bepul, platforma ma’muriyati tomonidan).`,
      telegram: `💎 <b>${input.kind === 'grant' ? 'Sizga Premium berildi' : 'Premium uzaytirildi'}</b>\n${escHtml(durationText(d))} · <b>${until}</b> gacha faol (bepul).\nHolatini saytda yoki ilovada Premium bo‘limida ko‘rasiz.`,
    });
    return { already: false, eventId: ev!.id, action, prevUntil: end?.at ?? null, newUntil: sub!.endsAt };
  });
  dispatchNotifications(notes);
  return result;
}

/**
 * Sets the end of the current Premium to the end of a given day: later — a free period up to it; earlier
 * — the periods after it are cancelled and the one it falls in ends there (payments stay as they are).
 */
export function adminChangePremiumEnd(actorId: string, input: PremiumOp & { until: string }): Promise<PremiumResult & { shortened: boolean }> {
  return inPersonSchool(input.userId, () => adminChangePremiumEndIn(actorId, input));
}

async function adminChangePremiumEndIn(actorId: string, input: PremiumOp & { until: string }): Promise<PremiumResult & { shortened: boolean }> {
  const reason = checkReason(input.reason);
  const { endsAt } = parseEndDate(input.until);
  let notes: string[] = [];
  const result = await db.transaction(async (tx) => {
    const u = await lockPerson(tx, input.userId);
    const before = await done(tx, input.opKey);
    if (before) return { ...before, shortened: before.newUntil !== null && before.prevUntil !== null && before.newUntil < before.prevUntil };
    mustBeEligible(u);
    const now = new Date();
    if (endsAt.getTime() <= now.getTime()) throw badRequest('Yangi sana kelajakda bo‘lsin. Premiumni hoziroq to‘xtatish uchun «Bekor qilish».', 'date_past');
    const chain = await tx
      .select()
      .from(subscriptions)
      .where(and(eq(subscriptions.userId, u.id), isNull(subscriptions.cancelledAt), gt(subscriptions.endsAt, now)))
      .orderBy(asc(subscriptions.startsAt))
      .for('update');
    if (!chain.some((s) => s.startsAt.getTime() <= now.getTime())) throw conflict('Faol Premium yo‘q — avval «Premium berish» bilan bering', 'no_active_premium');
    const end = await chainEnd(tx, u.id, now);
    const prev = end!.at;
    if (Math.abs(endsAt.getTime() - prev.getTime()) < 60_000) throw badRequest('Bu sana hozirgi tugash sanasi bilan bir xil', 'same_date');
    const shortened = endsAt.getTime() < prev.getTime();
    let subscriptionId: string | null = null;
    if (!shortened) {
      const [sub] = await tx
        .insert(subscriptions)
        .values({ userId: u.id, planId: null, paymentId: null, source: 'admin_grant', grantedBy: actorId, grantReason: reason, startsAt: sql`${end!.text}::timestamptz`, endsAt })
        .returning({ id: subscriptions.id });
      subscriptionId = sub!.id;
    } else {
      for (const s of chain) {
        if (s.startsAt.getTime() >= endsAt.getTime()) {
          await tx
            .update(subscriptions)
            .set({ cancelledAt: now, cancelReason: `Tugash sanasi o‘zgartirildi: ${reason}`.slice(0, 300), cancelledBy: actorId })
            .where(eq(subscriptions.id, s.id));
        } else if (s.endsAt.getTime() > endsAt.getTime()) {
          await tx.update(subscriptions).set({ endsAt }).where(eq(subscriptions.id, s.id));
          subscriptionId = s.id;
        }
      }
    }
    const [ev] = await tx
      .insert(premiumEvents)
      .values({
        userId: u.id,
        action: 'CHANGED',
        paid: false,
        actorId,
        foundBy: input.foundBy ?? null,
        lookup: input.lookup ?? null,
        subscriptionId,
        prevUntil: prev,
        newUntil: endsAt,
        reason,
        opKey: input.opKey,
      })
      .returning({ id: premiumEvents.id });
    await audit(tx, actorId, 'premium.change', 'user', u.id, { eventId: ev!.id, prevUntil: prev.toISOString(), newUntil: endsAt.toISOString(), shortened, foundBy: input.foundBy ?? null });
    const until = fmtDate(endsAt);
    notes = await tellPerson(tx, u.id, ev!.id, {
      kind: 'premium.changed',
      title: 'Premium muddati o‘zgartirildi',
      body: `Premium endi ${until} gacha faol.`,
      telegram: `💎 <b>Premium muddati o‘zgartirildi</b>\nEndi <b>${until}</b> gacha faol.`,
    });
    return { already: false, eventId: ev!.id, action: 'CHANGED' as const, prevUntil: prev, newUntil: endsAt, shortened };
  });
  dispatchNotifications(notes);
  return result;
}

/** Ends every current and later period of the person now, with the reason; payments are kept. */
export function adminCancelPremium(actorId: string, input: PremiumOp): Promise<PremiumResult> {
  return inPersonSchool(input.userId, () => adminCancelPremiumIn(actorId, input));
}

async function adminCancelPremiumIn(actorId: string, input: PremiumOp): Promise<PremiumResult> {
  const reason = checkReason(input.reason);
  let notes: string[] = [];
  const result = await db.transaction(async (tx) => {
    const u = await lockPerson(tx, input.userId);
    const before = await done(tx, input.opKey);
    if (before) return before;
    const now = new Date();
    const rows = await tx
      .select({ id: subscriptions.id, endsAt: subscriptions.endsAt, paymentId: subscriptions.paymentId })
      .from(subscriptions)
      .where(and(eq(subscriptions.userId, u.id), isNull(subscriptions.cancelledAt), gt(subscriptions.endsAt, now)))
      .for('update');
    if (!rows.length) throw conflict('Bu foydalanuvchida bekor qilinadigan Premium yo‘q', 'no_active_premium');
    const prev = new Date(Math.max(...rows.map((r) => r.endsAt.getTime())));
    await tx
      .update(subscriptions)
      .set({ cancelledAt: now, cancelReason: reason, cancelledBy: actorId })
      .where(
        inArray(
          subscriptions.id,
          rows.map((r) => r.id),
        ),
      );
    const [ev] = await tx
      .insert(premiumEvents)
      .values({ userId: u.id, action: 'CANCELLED', paid: false, actorId, foundBy: input.foundBy ?? null, lookup: input.lookup ?? null, prevUntil: prev, newUntil: null, reason, opKey: input.opKey })
      .returning({ id: premiumEvents.id });
    await audit(tx, actorId, 'premium.cancel', 'user', u.id, {
      eventId: ev!.id,
      prevUntil: prev.toISOString(),
      periods: rows.length,
      paidPeriods: rows.filter((r) => r.paymentId).length,
      foundBy: input.foundBy ?? null,
    });
    notes = await tellPerson(tx, u.id, ev!.id, {
      kind: 'premium.cancelled',
      title: 'Premium bekor qilindi',
      body: `Sabab: ${reason}`,
      telegram: `⛔️ <b>Premium bekor qilindi.</b>\nSabab: ${escHtml(reason)}\nSavol bo‘lsa, maktab ma’muriyatiga murojaat qiling.`,
    });
    return { already: false, eventId: ev!.id, action: 'CANCELLED' as const, prevUntil: prev, newUntil: null };
  });
  dispatchNotifications(notes);
  return result;
}

/** The history entry of an approved receipt (payment-requests.ts calls it inside its transaction). */
export async function recordPaidPremium(
  tx: Tx,
  e: { userId: string; actorId: string; subscriptionId: string; paymentRequestId: string; paymentId: string; months: number; prevUntil: Date | null; newUntil: Date | null },
) {
  await tx
    .insert(premiumEvents)
    .values({
      userId: e.userId,
      action: 'PAID',
      paid: true,
      actorId: e.actorId,
      subscriptionId: e.subscriptionId,
      paymentRequestId: e.paymentRequestId,
      paymentId: e.paymentId,
      months: e.months,
      prevUntil: e.prevUntil,
      newUntil: e.newUntil,
      opKey: `payreq:${e.paymentRequestId}`,
    })
    .onConflictDoNothing();
}

// ---------------------------------------------------------------- what the owner reads

/** A person's Premium history: every change (who, how found, before → after, reason) and every period. */
export async function premiumHistory(userId: string, limit = 15) {
  const actor = alias(users, 'actor');
  const [events, periods] = await Promise.all([
    db
      .select({
        id: premiumEvents.id,
        action: premiumEvents.action,
        paid: premiumEvents.paid,
        foundBy: premiumEvents.foundBy,
        months: premiumEvents.months,
        days: premiumEvents.days,
        prevUntil: premiumEvents.prevUntil,
        newUntil: premiumEvents.newUntil,
        reason: premiumEvents.reason,
        createdAt: premiumEvents.createdAt,
        actorName: actorName(premiumEvents.actorId, actor.fullName),
        requestNumber: paymentRequests.number,
      })
      .from(premiumEvents)
      .leftJoin(actor, eq(actor.id, premiumEvents.actorId))
      .leftJoin(paymentRequests, eq(paymentRequests.id, premiumEvents.paymentRequestId))
      .where(eq(premiumEvents.userId, userId))
      .orderBy(desc(premiumEvents.createdAt))
      .limit(limit),
    db
      .select({
        id: subscriptions.id,
        source: subscriptions.source,
        planTitle: subscriptionPlans.title,
        startsAt: subscriptions.startsAt,
        endsAt: subscriptions.endsAt,
        cancelledAt: subscriptions.cancelledAt,
        cancelReason: subscriptions.cancelReason,
        amountTiyin: payments.amountTiyin,
        paymentNumber: payments.number,
      })
      .from(subscriptions)
      .leftJoin(subscriptionPlans, eq(subscriptionPlans.id, subscriptions.planId))
      .leftJoin(payments, eq(payments.id, subscriptions.paymentId))
      .where(eq(subscriptions.userId, userId))
      .orderBy(desc(subscriptions.startsAt))
      .limit(limit),
  ]);
  return {
    events: events.map((e) => ({ ...e, label: PREMIUM_ACTION_LABEL[e.action as PremiumAction] ?? e.action })),
    periods: periods.map((p) => ({ ...p, title: periodTitle(p), free: p.source === 'admin_grant', amountSom: p.amountTiyin !== null ? som(p.amountTiyin) : null })),
  };
}

/** People with Premium now (paid or free), the soonest end first. */
export async function activePremiumList(limit = 15, offset = 0, now = new Date()) {
  const liveNow = and(isNull(subscriptions.cancelledAt), gt(subscriptions.endsAt, now));
  const base = db
    .select({
      userId: subscriptions.userId,
      fullName: users.fullName,
      role: users.role,
      until: sql<Date>`max(${subscriptions.endsAt})`.as('until'),
      freeNow: sql<boolean>`bool_or(${subscriptions.source} = 'admin_grant' and ${subscriptions.startsAt} <= ${now.toISOString()}::timestamptz)`.as('free_now'),
    })
    .from(subscriptions)
    .innerJoin(users, eq(users.id, subscriptions.userId))
    .where(liveNow)
    .groupBy(subscriptions.userId, users.fullName, users.role)
    .having(sql`bool_or(${subscriptions.startsAt} <= ${now.toISOString()}::timestamptz)`);
  const rows = await base.orderBy(sql`until asc`).limit(limit).offset(offset);
  const [total] = await db.select({ n: count() }).from(base.as('active_people'));
  return { items: rows.map((r) => ({ ...r, until: new Date(r.until), roleLabel: ROLE_UZ[r.role] })), total: total?.n ?? 0 };
}

/** Figures for the owner's menu: Premium (paid / free), payments, receipts waiting, people by role. */
export async function premiumStats(now = new Date()) {
  const monthAgo = new Date(now.getTime() - 30 * 86_400_000);
  const nowSql = sql`${now.toISOString()}::timestamptz`;
  const [active, grants, paid, decided, waiting, people] = await Promise.all([
    db
      .select({ source: subscriptions.source, n: sql<number>`count(distinct ${subscriptions.userId})::int` })
      .from(subscriptions)
      .where(and(isNull(subscriptions.cancelledAt), sql`${subscriptions.startsAt} <= ${nowSql}`, sql`${subscriptions.endsAt} > ${nowSql}`))
      .groupBy(subscriptions.source),
    db
      .select({ action: premiumEvents.action, n: count() })
      .from(premiumEvents)
      .where(and(gte(premiumEvents.createdAt, monthAgo), inArray(premiumEvents.action, ['ADMIN_GRANTED', 'EXTENDED', 'CHANGED', 'CANCELLED'])))
      .groupBy(premiumEvents.action),
    db
      .select({ n: count(), tiyin: sql<number>`coalesce(sum(${payments.amountTiyin}), 0)::bigint` })
      .from(payments)
      .where(and(eq(payments.status, 'paid'), gte(payments.paidAt, monthAgo))),
    db
      .select({ status: paymentRequests.status, n: count() })
      .from(paymentRequests)
      .where(and(inArray(paymentRequests.status, ['approved', 'rejected']), gte(paymentRequests.reviewedAt, monthAgo)))
      .groupBy(paymentRequests.status),
    db
      .select({ n: count() })
      .from(paymentRequests)
      .where(inArray(paymentRequests.status, ['receipt_submitted', 'pending', 'under_review'])),
    db.select({ role: users.role, n: count() }).from(users).where(eq(users.isActive, true)).groupBy(users.role),
  ]);
  const activeBy = (s: string) => active.find((a) => a.source === s)?.n ?? 0;
  const [allActive] = await db
    .select({ n: sql<number>`count(distinct ${subscriptions.userId})::int` })
    .from(subscriptions)
    .where(and(isNull(subscriptions.cancelledAt), sql`${subscriptions.startsAt} <= ${nowSql}`, sql`${subscriptions.endsAt} > ${nowSql}`));
  return {
    active: { people: allActive?.n ?? 0, paid: activeBy('payment'), free: activeBy('admin_grant') },
    last30: {
      paid: { count: paid[0]?.n ?? 0, som: som(Number(paid[0]?.tiyin ?? 0)) },
      approved: decided.find((d) => d.status === 'approved')?.n ?? 0,
      rejected: decided.find((d) => d.status === 'rejected')?.n ?? 0,
      granted: grants.find((g) => g.action === 'ADMIN_GRANTED')?.n ?? 0,
      extended: grants.find((g) => g.action === 'EXTENDED')?.n ?? 0,
      changed: grants.find((g) => g.action === 'CHANGED')?.n ?? 0,
      cancelled: grants.find((g) => g.action === 'CANCELLED')?.n ?? 0,
    },
    waitingReceipts: waiting[0]?.n ?? 0,
    people: Object.fromEntries(people.map((p) => [p.role, p.n])) as Partial<Record<UserRole, number>>,
  };
}

/** Recent Premium, payment, tariff and card actions with who did them (the owner's audit view). */
export async function premiumAuditLog(limit = 15) {
  const actor = alias(users, 'actor');
  const target = alias(users, 'target');
  const rows = await db
    .select({
      action: auditLogs.action,
      entity: auditLogs.entity,
      entityId: auditLogs.entityId,
      meta: auditLogs.meta,
      createdAt: auditLogs.createdAt,
      actorName: actorName(auditLogs.actorId, actor.fullName),
      targetName: target.fullName,
    })
    .from(auditLogs)
    .leftJoin(actor, eq(actor.id, auditLogs.actorId))
    .leftJoin(target, and(eq(auditLogs.entity, 'user'), eq(sql`${target.id}::text`, auditLogs.entityId)))
    .where(or(like(auditLogs.action, 'premium.%'), like(auditLogs.action, 'payment_request.%'), inArray(auditLogs.action, ['plan.update', 'payment_settings.update'])))
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, label: ACTION_LABELS[r.action] ?? r.action }));
}

/** Recent payment requests by state, for the owner's lists (a compact line per request). */
export async function paymentRequestLines(status: 'review' | 'approved' | 'rejected' | 'all', limit = 10) {
  const where =
    status === 'review'
      ? inArray(paymentRequests.status, ['receipt_submitted', 'pending', 'under_review'])
      : status === 'all'
        ? ne(paymentRequests.status, 'expired')
        : eq(paymentRequests.status, status);
  const rows = await db
    .select({
      id: paymentRequests.id,
      number: paymentRequests.number,
      status: paymentRequests.status,
      amountTiyin: paymentRequests.amountTiyin,
      planTitle: subscriptionPlans.title,
      reviewNote: paymentRequests.reviewNote,
      createdAt: paymentRequests.createdAt,
      reviewedAt: paymentRequests.reviewedAt,
      payerName: users.fullName,
      userId: paymentRequests.userId,
    })
    .from(paymentRequests)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, paymentRequests.planId))
    .leftJoin(users, eq(users.id, paymentRequests.userId))
    .where(where)
    .orderBy(desc(sql`coalesce(${paymentRequests.reviewedAt}, ${paymentRequests.createdAt})`))
    .limit(limit);
  const [total] = await db.select({ n: count() }).from(paymentRequests).where(where);
  return { items: rows.map((r) => ({ ...r, amountSom: som(r.amountTiyin) })), total: total?.n ?? 0 };
}
