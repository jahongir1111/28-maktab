/**
 * Schools of the platform (docs/MULTI_SCHOOL.md). Each school is a tenant: its people and records are
 * separated from every other school's by row level security. A school joins through an application;
 * only the platform owner (SUPER_ADMIN) reviews, activates, suspends and resumes it — a school is never
 * activated automatically. Users of a school that is not active cannot sign in (they are told why).
 *
 * Status: approved (created from an approved application, no one can sign in yet) → active (the owner
 * created its first administrator) ⇄ suspended; approved → rejected. 28-Global maktab, the platform's own
 * school (its public website), is active and cannot be suspended.
 */
import { and, asc, count, eq, inArray } from 'drizzle-orm';
import { asPlatform, db, tenantIsolation, withSchool } from '../db/index.js';
import { DEFAULT_SCHOOL_ID, schools, sessions, users, type SchoolStatus } from '../db/schema.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { LOGIN_RE, LOGIN_RULES } from '../lib/login.js';
import { audit } from './audit.js';
import { createUser, resetPassword } from './users.js';

export const SCHOOL_STATUS_UZ: Record<SchoolStatus, string> = {
  pending: 'Yangi',
  under_review: 'Ko‘rib chiqilmoqda',
  approved: 'Tasdiqlangan — faollashtirilmagan',
  active: 'Faol',
  suspended: 'To‘xtatilgan',
  rejected: 'Rad etilgan',
};

/** Why the users of a school with this status may not sign in (null: they may). */
export function schoolAccessProblem(status: SchoolStatus | null): { code: string; message: string } | null {
  switch (status) {
    case 'active':
      return null;
    case 'suspended':
      return { code: 'school_suspended', message: 'Maktabingiz faoliyati platformada vaqtincha to‘xtatilgan. Maktab ma’muriyatiga murojaat qiling.' };
    case 'rejected':
      return { code: 'school_rejected', message: 'Maktabingiz arizasi rad etilgan — tizimga kirish yopiq.' };
    default:
      return { code: 'school_inactive', message: 'Maktabingiz hali faollashtirilmagan. Platforma ma’muriyati arizani ko‘rib chiqmoqda.' };
  }
}

/** The status of a user's school (platform mode: any school). */
export async function schoolStatusOf(schoolId: string | null): Promise<SchoolStatus | null> {
  if (!schoolId) return null;
  const row = await asPlatform(() => db.query.schools.findFirst({ where: eq(schools.id, schoolId), columns: { status: true } }));
  return row?.status ?? null;
}

export async function activeSchoolIds(): Promise<string[]> {
  const rows = await asPlatform(() => db.select({ id: schools.id }).from(schools).where(eq(schools.status, 'active')).orderBy(asc(schools.createdAt)));
  return rows.map((r) => r.id);
}

/**
 * Runs `fn` once for every active school, each in its own context (background jobs). One school's
 * failure does not stop the others; the first failure is thrown afterwards so the job's monitoring sees it.
 */
export async function forEachSchool<T>(fn: (schoolId: string) => Promise<T>): Promise<T[]> {
  const results: T[] = [];
  let failure: unknown = null;
  for (const id of await activeSchoolIds()) {
    try {
      results.push(await withSchool(id, () => fn(id)));
    } catch (err) {
      failure ??= err;
    }
  }
  if (failure) throw failure;
  return results;
}

/**
 * At start-up: several active schools need the database to keep them apart (role m28_app). Without it,
 * starting would mix schools — refused, with the way out.
 */
export async function assertSchoolsIsolated(): Promise<void> {
  if ((await tenantIsolation()) === 'rls') return;
  const [row] = await asPlatform(() => db.select({ n: count() }).from(schools).where(eq(schools.status, 'active')));
  if ((row?.n ?? 0) > 1) {
    throw new Error(
      'Bir nechta faol maktab bor, lekin bazada m28_app roli ishlatib bo‘lmaydi (maktablar ajratilmaydi). Baza foydalanuvchisiga CREATEROLE bering va migratsiyani qayta ishga tushiring (docs/MULTI_SCHOOL.md).',
    );
  }
}

// ---------------------------------------------------------------- the platform owner's view

const SCHOOL_ROLES = ['admin', 'teacher', 'student', 'parent'] as const;

/** Every school with its status and the number of active accounts by role — totals only, no records. */
export async function listSchools() {
  return asPlatform(async () => {
    const [rows, counts] = await Promise.all([
      db.select().from(schools).orderBy(asc(schools.createdAt)),
      db
        .select({ schoolId: users.schoolId, role: users.role, n: count() })
        .from(users)
        .where(and(eq(users.isActive, true), inArray(users.role, [...SCHOOL_ROLES])))
        .groupBy(users.schoolId, users.role),
    ]);
    return rows.map((s) => {
      const people = Object.fromEntries(SCHOOL_ROLES.map((r) => [r, counts.find((c) => c.schoolId === s.id && c.role === r)?.n ?? 0])) as Record<(typeof SCHOOL_ROLES)[number], number>;
      return { ...s, statusLabel: SCHOOL_STATUS_UZ[s.status], isDefault: s.id === DEFAULT_SCHOOL_ID, people };
    });
  });
}

export async function getSchool(id: string) {
  const all = await listSchools();
  const s = all.find((x) => x.id === id);
  if (!s) throw notFound('Maktab topilmadi');
  return s;
}

/** Totals for the overview: schools by status. */
export async function schoolCounts(): Promise<Record<SchoolStatus, number>> {
  const rows = await asPlatform(() => db.select({ status: schools.status, n: count() }).from(schools).groupBy(schools.status));
  return Object.fromEntries((Object.keys(SCHOOL_STATUS_UZ) as SchoolStatus[]).map((k) => [k, rows.find((r) => r.status === k)?.n ?? 0])) as Record<SchoolStatus, number>;
}

/**
 * Locks the school row (platform mode, inside a transaction) and checks its status. «No key update»: the
 * school's own writes (each checks its school_id key) are never held up by the owner's decision.
 */
async function lockSchool(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], id: string, allowed: SchoolStatus[]) {
  const [s] = await tx.select().from(schools).where(eq(schools.id, id)).for('no key update');
  if (!s) throw notFound('Maktab topilmadi');
  if (!allowed.includes(s.status)) throw conflict(`Maktab «${SCHOOL_STATUS_UZ[s.status]}» holatida — bu amalni bajarib bo‘lmaydi`, 'bad_school_status');
  return s;
}

export type ActivateInput = { adminFullName: string; adminLogin?: string | null };

/**
 * Activates an approved school: creates its first administrator (a temporary password, shown once to
 * the owner, to hand over to the school — never sent by Telegram or logged) and opens sign-in. Refused
 * while the database cannot keep schools apart. Retrying after an interrupted activation resets the
 * temporary password of the administrator created then instead of making a second one.
 */
export async function activateSchool(ownerId: string, id: string, input: ActivateInput) {
  const fullName = (input.adminFullName ?? '').trim().replace(/\s+/g, ' ').slice(0, 120);
  if (fullName.length < 3) throw badRequest('Ma’muriyat (ADMIN) vakilining ism-familiyasini yozing');
  const login = input.adminLogin?.trim().toLowerCase() || null;
  if (login !== null && !LOGIN_RE.test(login)) throw badRequest(LOGIN_RULES);
  if ((await tenantIsolation()) !== 'rls') {
    throw conflict('Boshqa maktabni faollashtirish uchun baza maktablarni ajrata olishi kerak (m28_app roli). Hozir bitta maktab rejimi — docs/MULTI_SCHOOL.md.', 'tenant_isolation_off');
  }
  const school = await asPlatform(() => db.transaction((tx) => lockSchool(tx, id, ['approved'])));

  // The administrator, in the new school.
  const admin = await withSchool(id, async () => {
    const [earlier] = await db
      .select({ id: users.id, login: users.login })
      .from(users)
      .where(and(eq(users.role, 'admin'), eq(users.schoolId, id)))
      .limit(1);
    if (earlier) {
      const { temporaryPassword } = await resetPassword(ownerId, earlier.id);
      return { id: earlier.id, login: earlier.login, temporaryPassword };
    }
    const created = await createUser(ownerId, { role: 'admin', login, fullName });
    return { id: created.user.id, login: created.user.login, temporaryPassword: created.temporaryPassword! };
  });

  await asPlatform(() =>
    db.transaction(async (tx) => {
      await lockSchool(tx, id, ['approved']);
      const now = new Date();
      await tx.update(schools).set({ status: 'active', statusReason: null, activatedAt: now, suspendedAt: null, updatedAt: now }).where(eq(schools.id, id));
      await audit(tx, ownerId, 'school.activate', 'school', id, { name: school.name, adminLogin: admin.login });
    }),
  );
  return { school: await getSchool(id), admin: { login: admin.login, temporaryPassword: admin.temporaryPassword } };
}

/** Suspends an active school: its users are signed out and cannot sign in until it is resumed. */
export async function suspendSchool(ownerId: string, id: string, reason: string) {
  const why = (reason ?? '').trim().replace(/\s+/g, ' ').slice(0, 500);
  if (why.length < 3) throw badRequest('To‘xtatish sababini yozing');
  if (id === DEFAULT_SCHOOL_ID) throw conflict('28-Global maktab — platformaning asosiy maktabi (ochiq sayt shu maktabniki), uni to‘xtatib bo‘lmaydi', 'default_school');
  await asPlatform(() =>
    db.transaction(async (tx) => {
      const s = await lockSchool(tx, id, ['active']);
      const now = new Date();
      await tx.update(schools).set({ status: 'suspended', statusReason: why, suspendedAt: now, updatedAt: now }).where(eq(schools.id, id));
      // Signed out everywhere at once (website, app).
      await tx.delete(sessions).where(inArray(sessions.userId, tx.select({ id: users.id }).from(users).where(eq(users.schoolId, id))));
      await audit(tx, ownerId, 'school.suspend', 'school', id, { name: s.name, reason: why });
    }),
  );
  return getSchool(id);
}

export async function resumeSchool(ownerId: string, id: string) {
  await asPlatform(() =>
    db.transaction(async (tx) => {
      const s = await lockSchool(tx, id, ['suspended']);
      await tx.update(schools).set({ status: 'active', statusReason: null, suspendedAt: null, updatedAt: new Date() }).where(eq(schools.id, id));
      await audit(tx, ownerId, 'school.resume', 'school', id, { name: s.name });
    }),
  );
  return getSchool(id);
}

/** Rejects an approved school that was never activated (no one can sign in to it). */
export async function rejectSchool(ownerId: string, id: string, reason: string) {
  const why = (reason ?? '').trim().replace(/\s+/g, ' ').slice(0, 500);
  if (why.length < 3) throw badRequest('Rad etish sababini yozing');
  await asPlatform(() =>
    db.transaction(async (tx) => {
      const s = await lockSchool(tx, id, ['approved']);
      await tx.update(schools).set({ status: 'rejected', statusReason: why, updatedAt: new Date() }).where(eq(schools.id, id));
      await audit(tx, ownerId, 'school.reject', 'school', id, { name: s.name, reason: why });
    }),
  );
  return getSchool(id);
}
