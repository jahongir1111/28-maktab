/**
 * The platform owner's control centre (SUPER_ADMIN): the numbers of the dashboard, the series behind its charts,
 * the activity feed and the system log — all read now from the database (nothing estimated, no demo values) —
 * and the global search across schools, applications and accounts. Platform mode: every school's totals.
 * Still never a school's private records (grades, messages, locations, payments by person).
 */
import { and, count, desc, eq, gte, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { asPlatform, db } from '../db/index.js';
import { auditLogs, errorEvents, payments, schoolApplications, schools, users } from '../db/schema.js';
import { ACTION_LABELS } from './audit.js';
import { platformOverview } from './platform.js';
import { signInSummary } from './platform-activity.js';
import { jobsStatus } from './reminders.js';
import { subscriptionStats } from './school-subscriptions.js';
import { SCHOOL_STATUS_UZ } from './schools.js';

const DAY = 86_400_000;
const TZ = 'Asia/Tashkent';

/** The last `n` days in Tashkent, oldest first ('YYYY-MM-DD'). */
export function lastDays(n: number, now = Date.now()): string[] {
  const out: string[] = [];
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  for (let i = n - 1; i >= 0; i--) out.push(fmt.format(new Date(now - i * DAY)));
  return out;
}

const dayKey = (col: unknown) => sql<string>`to_char(${col} at time zone ${TZ}, 'YYYY-MM-DD')`;
const fill = (days: string[], rows: { day: string; n: number }[]) => days.map((d) => Number(rows.find((r) => r.day === d)?.n ?? 0));

/** Actions shown in the activity feed: the decisions and events an owner follows (not every sign-in). */
export const FEED_ACTIONS = [
  'school.create',
  'school.activate',
  'school.suspend',
  'school.resume',
  'school.reject',
  'school.archive',
  'school.unarchive',
  'school.update',
  'school.director',
  'school.invite',
  'school.invite_accepted',
  'school.subscription',
  'school.copy_setup',
  'school_application.create',
  'school_application.under_review',
  'school_application.needs_info',
  'school_application.info_reply',
  'school_application.approved',
  'school_application.rejected',
  'platform.brand_name',
  'platform.brand_logo',
  'platform.sessions_closed',
  'platform.errors_resolved',
  'platform.fix_applied',
  'platform.fix_verified',
  'platform.fix_failed',
  'backup.manual',
];

export async function controlCenter() {
  return asPlatform(async () => {
    const days = lastDays(14);
    const since = new Date(Date.now() - 14 * DAY);
    const [overview, today, subs, directorsRow, premiumExpiring, signIns, newUsers, apps, newErrors, paid, feed, log, statusRows] = await Promise.all([
      platformOverview(),
      signInSummary(),
      subscriptionStats(),
      db
        .select({ n: count() })
        .from(schools)
        .innerJoin(users, eq(users.id, schools.directorUserId))
        .where(and(eq(users.isActive, true), inArray(schools.status, ['active', 'approved', 'suspended']))),
      // Premium ending within 7 days and not renewed (a later subscription of the same person).
      db.execute(sql`select count(distinct s.user_id)::int as n from subscriptions s
        where s.cancelled_at is null and s.starts_at <= now() and s.ends_at > now() and s.ends_at <= now() + interval '7 days'
          and not exists (select 1 from subscriptions s2 where s2.user_id = s.user_id and s2.cancelled_at is null and s2.ends_at > s.ends_at)`),
      db
        .select({
          day: dayKey(auditLogs.createdAt),
          ok: sql<number>`count(*) filter (where ${auditLogs.action} = 'auth.login')::int`,
          failed: sql<number>`count(*) filter (where ${auditLogs.action} = 'auth.login_failed')::int`,
        })
        .from(auditLogs)
        .where(and(inArray(auditLogs.action, ['auth.login', 'auth.login_failed']), gte(auditLogs.createdAt, since)))
        .groupBy(sql`1`),
      db
        .select({ day: dayKey(users.createdAt), n: count() })
        .from(users)
        .where(gte(users.createdAt, since))
        .groupBy(sql`1`),
      db
        .select({ day: dayKey(schoolApplications.createdAt), n: count() })
        .from(schoolApplications)
        .where(gte(schoolApplications.createdAt, since))
        .groupBy(sql`1`),
      db
        .select({ day: dayKey(errorEvents.firstAt), n: count() })
        .from(errorEvents)
        .where(gte(errorEvents.firstAt, since))
        .groupBy(sql`1`),
      db
        .select({ day: dayKey(payments.paidAt), n: sql<number>`coalesce(sum(${payments.amountTiyin}), 0)::bigint` })
        .from(payments)
        .where(and(eq(payments.status, 'paid'), gte(payments.paidAt, since)))
        .groupBy(sql`1`),
      db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          at: auditLogs.createdAt,
          entity: auditLogs.entity,
          entityId: auditLogs.entityId,
          meta: auditLogs.meta,
          schoolId: auditLogs.schoolId,
          actorRole: users.role,
        })
        .from(auditLogs)
        .leftJoin(users, eq(users.id, auditLogs.actorId))
        .where(inArray(auditLogs.action, FEED_ACTIONS))
        .orderBy(desc(auditLogs.createdAt))
        .limit(20),
      db.select().from(errorEvents).orderBy(desc(errorEvents.lastAt)).limit(8),
      db.select({ status: schools.status, n: count() }).from(schools).groupBy(schools.status),
    ]);
    // School names for the feed (entity «school» or the event's school).
    const ids = [...new Set(feed.flatMap((f) => [f.entity === 'school' ? f.entityId : null, f.schoolId]).filter((x): x is string => Boolean(x)))];
    const names = ids.length ? await db.select({ id: schools.id, name: schools.name }).from(schools).where(inArray(schools.id, ids)) : [];
    const nameOf = (id: string | null) => (id ? (names.find((n) => n.id === id)?.name ?? null) : null);
    const roles = overview.users;
    const premiumRow = (premiumExpiring.rows[0] as { n?: number } | undefined)?.n ?? 0;
    const totalSchools = statusRows.reduce((a, r) => a + r.n, 0);
    return {
      at: new Date().toISOString(),
      kpis: {
        schools: { total: totalSchools, ...Object.fromEntries(Object.keys(SCHOOL_STATUS_UZ).map((k) => [k, statusRows.find((r) => r.status === k)?.n ?? 0])) },
        applications: overview.applications,
        people: {
          directors: directorsRow[0]?.n ?? 0,
          admins: roles.admin?.active ?? 0,
          teachers: roles.teacher?.active ?? 0,
          students: roles.student?.active ?? 0,
          parents: roles.parent?.active ?? 0,
        },
        premium: { active: overview.premium.activeSubscriptions, expiring7d: premiumRow, paid30Days: overview.premium.paid30Days, openPaymentRequests: overview.premium.openPaymentRequests },
        schoolSubscriptions: subs,
        activeSessions: overview.activeSessions,
        today,
        failedSignIns24h: overview.failedSignIns24h,
        isolation: overview.schools.isolation,
      },
      series: {
        days,
        signIns: days.map((d) => signIns.find((r) => r.day === d)?.ok ?? 0),
        failedSignIns: days.map((d) => signIns.find((r) => r.day === d)?.failed ?? 0),
        newUsers: fill(days, newUsers),
        applications: fill(days, apps),
        newErrors: fill(days, newErrors),
        paymentsSom: days.map((d) => Math.round(Number(paid.find((r) => r.day === d)?.n ?? 0) / 100)),
      },
      activity: feed.map((f) => ({
        id: f.id,
        action: f.action,
        label: ACTION_LABELS[f.action] ?? f.action,
        at: f.at,
        actor: f.actorRole ?? (f.action.startsWith('school_application.') && !f.actorRole ? 'applicant' : 'system'),
        school:
          nameOf(f.entity === 'school' ? f.entityId : f.schoolId) ??
          (typeof (f.meta as Record<string, unknown> | null)?.school === 'string' ? ((f.meta as Record<string, unknown>).school as string) : null),
        number: typeof (f.meta as Record<string, unknown> | null)?.number === 'number' ? ((f.meta as Record<string, unknown>).number as number) : null,
      })),
      log: {
        errors: log.map((e) => ({ id: e.id, source: e.source, message: e.message, path: e.path, count: e.count, lastAt: e.lastAt, resolved: Boolean(e.resolvedAt) })),
        jobs: jobsStatus().map((j) => ({
          name: j.name,
          lastOkAt: j.lastOkAt,
          lastErrorAt: j.lastErrorAt,
          lastError: j.lastError,
          running: j.running,
          failing: Boolean(j.lastErrorAt && (!j.lastOkAt || j.lastErrorAt > j.lastOkAt)),
        })),
      },
    };
  });
}

const escapeLike = (s: string) => s.replace(/[%_\\]/g, (c) => `\\${c}`);

/** The global search of the control centre: schools, applications and accounts by name, code, login or number. */
export async function platformSearch(query: string) {
  const term = query.trim().replace(/\s+/g, ' ').slice(0, 60);
  if (term.length < 2) return { schools: [], applications: [], users: [] };
  const like = `%${escapeLike(term)}%`;
  const asNumber = /^\d{1,7}$/.test(term.replace(/^№/, '')) ? Number(term.replace(/^№/, '')) : null;
  return asPlatform(async () => {
    const [foundSchools, foundApps, foundUsers] = await Promise.all([
      db
        .select({ id: schools.id, name: schools.name, code: schools.code, region: schools.region, status: schools.status })
        .from(schools)
        .where(or(ilike(schools.name, like), ilike(schools.code, like), ilike(schools.region, like), ilike(schools.district, like)))
        .orderBy(schools.name)
        .limit(6),
      db
        .select({ id: schoolApplications.id, number: schoolApplications.number, schoolName: schoolApplications.schoolName, region: schoolApplications.region, status: schoolApplications.status })
        .from(schoolApplications)
        .where(or(ilike(schoolApplications.schoolName, like), ilike(schoolApplications.contactName, like), asNumber !== null ? eq(schoolApplications.number, asNumber) : undefined))
        .orderBy(desc(schoolApplications.createdAt))
        .limit(6),
      db
        .select({ id: users.id, fullName: users.fullName, login: users.login, role: users.role, isActive: users.isActive, schoolId: users.schoolId, schoolName: schools.name })
        .from(users)
        .leftJoin(schools, eq(schools.id, users.schoolId))
        .where(or(ilike(users.fullName, like), ilike(users.login, like)))
        .orderBy(users.fullName)
        .limit(8),
    ]);
    return {
      schools: foundSchools.map((s) => ({ ...s, statusLabel: SCHOOL_STATUS_UZ[s.status] })),
      applications: foundApps,
      users: foundUsers,
    };
  });
}

/** Open errors by source (the control centre's «Oxirgi xatolar» tile). */
export async function openErrorCounts() {
  const rows = await asPlatform(() => db.select({ source: errorEvents.source, n: count() }).from(errorEvents).where(isNull(errorEvents.resolvedAt)).groupBy(errorEvents.source));
  return Object.fromEntries(rows.map((r) => [r.source, r.n]));
}
