/**
 * Schools' subscriptions to the platform (their tariffs). There is no online billing for schools: the platform
 * owner sets a tariff for a period and records whether it was paid (with a note — a bank transfer, a contract).
 * Each change is a new row (the history); the current one is the latest not cancelled
 * (services/schools.ts currentSubscriptions). A school's own administration sees its current subscription;
 * row level security keeps every school to its own rows.
 */
import { and, count, desc, eq, gte, isNull, lte, sql, sum } from 'drizzle-orm';
import { asPlatform, db, requireSchoolId } from '../db/index.js';
import { schoolSubscriptions, schools } from '../db/schema.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { audit } from './audit.js';
import { currentSubscriptions, getSchool, PLAN_UZ } from './schools.js';

export const PLANS = ['trial', 'basic', 'standard', 'premium'] as const;
export type Plan = (typeof PLANS)[number];

export type SubscriptionInput = {
  plan: Plan;
  months: number;
  /** 'now' — from today; 'after_current' — from the end of the current subscription (an extension). */
  start?: 'now' | 'after_current';
  studentsLimit?: number | null;
  priceSom?: number | null;
  paid?: boolean;
  note?: string | null;
};

const addMonths = (d: Date, months: number) => {
  const r = new Date(d);
  r.setMonth(r.getMonth() + months);
  return r;
};

export async function setSchoolSubscription(ownerId: string, schoolId: string, input: SubscriptionInput) {
  if (!PLANS.includes(input.plan)) throw badRequest('Tarif noto‘g‘ri');
  if (!(Number.isInteger(input.months) && input.months >= 1 && input.months <= 36)) throw badRequest('Muddat 1–36 oy');
  const limit = input.studentsLimit ?? null;
  if (limit !== null && !(Number.isInteger(limit) && limit >= 1 && limit <= 100000)) throw badRequest('O‘quvchilar chegarasi 1–100 000');
  const price = input.priceSom ?? null;
  if (price !== null && !(Number.isFinite(price) && price >= 0 && price <= 10_000_000_000)) throw badRequest('Narx noto‘g‘ri');
  const note = (input.note ?? '').trim().replace(/\s+/g, ' ').slice(0, 300) || null;
  const school = await getSchool(schoolId);
  if (['rejected', 'archived'].includes(school.status)) throw conflict(`Maktab «${school.statusLabel}» — obuna berib bo‘lmaydi`, 'bad_school_status');
  const current = school.subscription;
  const now = new Date();
  const startsAt = input.start === 'after_current' && current && current.coveredUntil > now ? current.coveredUntil : now;
  const endsAt = addMonths(startsAt, input.months);
  const row = await asPlatform(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .insert(schoolSubscriptions)
        .values({
          schoolId,
          plan: input.plan,
          startsAt,
          endsAt,
          studentsLimit: limit,
          priceTiyin: price === null ? null : Math.round(price * 100),
          paid: Boolean(input.paid),
          note,
          createdBy: ownerId,
        })
        .returning();
      await audit(tx, ownerId, 'school.subscription', 'school', schoolId, { name: school.name, plan: input.plan, endsAt: endsAt.toISOString(), paid: Boolean(input.paid) });
      return row!;
    }),
  );
  return { ...row, planLabel: PLAN_UZ[row.plan] ?? row.plan };
}

export async function cancelSchoolSubscription(ownerId: string, subscriptionId: string) {
  await asPlatform(() =>
    db.transaction(async (tx) => {
      const [row] = await tx.select().from(schoolSubscriptions).where(eq(schoolSubscriptions.id, subscriptionId)).for('update');
      if (!row) throw notFound('Obuna topilmadi');
      if (row.cancelledAt) return;
      await tx.update(schoolSubscriptions).set({ cancelledAt: new Date(), cancelledBy: ownerId }).where(eq(schoolSubscriptions.id, subscriptionId));
      await audit(tx, ownerId, 'school.subscription_cancelled', 'school', row.schoolId, { plan: row.plan });
    }),
  );
  return { ok: true };
}

/** Totals for the control centre: subscriptions running now, ending within 14 days, ended; recorded payments. */
export async function subscriptionStats() {
  return asPlatform(async () => {
    const current = await currentSubscriptions();
    const list = [...current.values()];
    const [[paid30], [schoolsTotal]] = await Promise.all([
      db
        .select({ n: count(), total: sum(schoolSubscriptions.priceTiyin) })
        .from(schoolSubscriptions)
        .where(and(eq(schoolSubscriptions.paid, true), isNull(schoolSubscriptions.cancelledAt), gte(schoolSubscriptions.createdAt, new Date(Date.now() - 30 * 86_400_000)))),
      db.select({ n: count() }).from(schools).where(sql`${schools.status} in ('active', 'approved', 'suspended')`),
    ]);
    const byPlan = Object.fromEntries(PLANS.map((p) => [p, list.filter((s) => s.plan === p && (s.state === 'active' || s.state === 'expiring')).length]));
    return {
      active: list.filter((s) => s.state === 'active' || s.state === 'expiring').length,
      expiring: list.filter((s) => s.state === 'expiring').length,
      expired: list.filter((s) => s.state === 'expired').length,
      withoutPlan: Math.max(0, (schoolsTotal?.n ?? 0) - list.length),
      byPlan,
      paid30Days: { count: paid30?.n ?? 0, som: Math.round(Number(paid30?.total ?? 0) / 100) },
    };
  });
}

/** Schools whose subscription ends within `days` (soonest first) — the owner's reminder list. */
export async function expiringSchools(days = 14) {
  return asPlatform(async () => {
    const until = new Date(Date.now() + days * 86_400_000);
    return db
      .selectDistinctOn([schoolSubscriptions.schoolId], {
        schoolId: schoolSubscriptions.schoolId,
        name: schools.name,
        code: schools.code,
        plan: schoolSubscriptions.plan,
        endsAt: schoolSubscriptions.endsAt,
      })
      .from(schoolSubscriptions)
      .innerJoin(schools, eq(schools.id, schoolSubscriptions.schoolId))
      .where(and(isNull(schoolSubscriptions.cancelledAt), lte(schoolSubscriptions.endsAt, until), gte(schoolSubscriptions.endsAt, new Date())))
      .orderBy(schoolSubscriptions.schoolId, desc(schoolSubscriptions.endsAt));
  });
}

/** The school's own administration: its current subscription (row level security: only its rows). */
export async function mySchoolSubscription() {
  const schoolId = requireSchoolId();
  const [row] = await db
    .select()
    .from(schoolSubscriptions)
    .where(and(eq(schoolSubscriptions.schoolId, schoolId), isNull(schoolSubscriptions.cancelledAt)))
    .orderBy(desc(schoolSubscriptions.endsAt))
    .limit(1);
  if (!row) return null;
  const daysLeft = Math.ceil((row.endsAt.getTime() - Date.now()) / 86_400_000);
  return { plan: row.plan, planLabel: PLAN_UZ[row.plan] ?? row.plan, startsAt: row.startsAt, endsAt: row.endsAt, daysLeft, studentsLimit: row.studentsLimit };
}
