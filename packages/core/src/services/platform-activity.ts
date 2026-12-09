/**
 * «Kirishlar» — the platform owner's sign-in log across every school: who signed in (website or app), when,
 * and the failed attempts on real accounts (wrong password, switched-off account, wrong second-step code).
 * Read from the audit log, where sign-in writes them anyway (routes/auth.ts) — nothing new is collected.
 *
 * What is shown: the person's name, login, role and school, the time, website / app, and for a failed attempt
 * the address it came from with its last part hidden (enough to see «many places», not to locate anyone).
 * Passwords and codes are never stored, so they are never shown. Unknown logins are not stored either.
 */
import { and, count, countDistinct, desc, eq, gte, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { asPlatform, db } from '../db/index.js';
import { auditLogs, schools, users, type UserRole } from '../db/schema.js';

const OK = ['auth.login'];
const FAILED = ['auth.login_failed', 'auth.2fa_failed'];

export type SignInQuery = {
  days: number;
  schoolId?: string | null;
  role?: UserRole | null;
  result?: 'ok' | 'failed' | null;
  q?: string | null;
  limit: number;
  offset: number;
};

/** «213.230.84.17» → «213.230.84.x»; an IPv6 address keeps its first three groups. */
export function maskIp(ip: unknown): string | null {
  if (typeof ip !== 'string' || !ip) return null;
  const v4 = /^(?:::ffff:)?(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/.exec(ip);
  if (v4) return `${v4[1]}.x`;
  if (ip.includes(':')) return `${ip.split(':').slice(0, 3).join(':')}:…`;
  return null;
}

const REASON_UZ: Record<string, string> = { password: 'Noto‘g‘ri parol', inactive: 'Hisob o‘chirilgan', '2fa': 'Ikki bosqichli kod noto‘g‘ri' };

export function listSignIns(query: SignInQuery) {
  return asPlatform(() => signIns(query));
}

async function signIns(query: SignInQuery) {
  const days = Math.min(Math.max(Math.round(query.days) || 1, 1), 90);
  const from = new Date(Date.now() - days * 86_400_000);
  const actions = query.result === 'ok' ? OK : query.result === 'failed' ? FAILED : [...OK, ...FAILED];
  const person = sql`${users.id}::text = ${auditLogs.entityId}`;
  const conds: (SQL | undefined)[] = [inArray(auditLogs.action, actions), gte(auditLogs.createdAt, from), eq(auditLogs.entity, 'user')];
  if (query.schoolId === 'platform') conds.push(isNull(auditLogs.schoolId));
  else if (query.schoolId) conds.push(eq(auditLogs.schoolId, query.schoolId));
  if (query.role) conds.push(eq(users.role, query.role));
  const q = (query.q ?? '').trim().slice(0, 60);
  if (q) conds.push(or(ilike(users.fullName, `%${q.replace(/[%_\\]/g, '\\$&')}%`), ilike(users.login, `%${q.replace(/[%_\\]/g, '\\$&')}%`)));
  const where = and(...conds);
  const [rows, total] = await Promise.all([
    db
      .select({
        id: auditLogs.id,
        at: auditLogs.createdAt,
        action: auditLogs.action,
        meta: auditLogs.meta,
        schoolId: auditLogs.schoolId,
        userId: users.id,
        fullName: users.fullName,
        login: users.login,
        role: users.role,
        schoolName: schools.name,
      })
      .from(auditLogs)
      .innerJoin(users, person)
      .leftJoin(schools, eq(schools.id, auditLogs.schoolId))
      .where(where)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(Math.min(Math.max(query.limit, 1), 200))
      .offset(Math.max(query.offset, 0)),
    db.select({ n: count() }).from(auditLogs).innerJoin(users, person).where(where),
  ]);
  return {
    items: rows.map((r) => {
      const meta = (r.meta ?? {}) as Record<string, unknown>;
      const ok = r.action === 'auth.login';
      const reason = ok ? null : r.action === 'auth.2fa_failed' ? '2fa' : String(meta.reason ?? 'password');
      return {
        id: r.id,
        at: r.at,
        result: ok ? ('ok' as const) : ('failed' as const),
        reason,
        reasonLabel: reason ? (REASON_UZ[reason] ?? reason) : null,
        client: meta.client === 'mobile' ? ('app' as const) : meta.client === 'web' ? ('web' as const) : null,
        ip: ok ? null : maskIp(meta.ip),
        user: { id: r.userId, fullName: r.fullName, login: r.login, role: r.role },
        school: r.schoolId ? { id: r.schoolId, name: r.schoolName ?? '—' } : null,
      };
    }),
    total: total[0]?.n ?? 0,
    days,
  };
}

/** Today's totals (Tashkent day): sign-ins, different people, failed attempts; by role. */
export function signInSummary() {
  return asPlatform(async () => {
    const dayStart = new Date(`${new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10)}T00:00:00+05:00`);
    const person = sql`${users.id}::text = ${auditLogs.entityId}`;
    const [ok, failed, byRole] = await Promise.all([
      db
        .select({ n: count(), people: countDistinct(auditLogs.entityId) })
        .from(auditLogs)
        .where(and(eq(auditLogs.action, 'auth.login'), gte(auditLogs.createdAt, dayStart))),
      db
        .select({ n: count(), accounts: countDistinct(auditLogs.entityId) })
        .from(auditLogs)
        .where(and(inArray(auditLogs.action, FAILED), gte(auditLogs.createdAt, dayStart))),
      db
        .select({ role: users.role, people: countDistinct(auditLogs.entityId) })
        .from(auditLogs)
        .innerJoin(users, person)
        .where(and(eq(auditLogs.action, 'auth.login'), gte(auditLogs.createdAt, dayStart)))
        .groupBy(users.role),
    ]);
    return {
      since: dayStart,
      signIns: ok[0]?.n ?? 0,
      people: ok[0]?.people ?? 0,
      failed: failed[0]?.n ?? 0,
      failedAccounts: failed[0]?.accounts ?? 0,
      byRole: Object.fromEntries(byRole.map((r) => [r.role, r.people])) as Partial<Record<UserRole, number>>,
    };
  });
}
