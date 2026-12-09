/**
 * Schools of the platform (docs/MULTI_SCHOOL.md). Each school is a tenant: its people and records are
 * separated from every other school's by row level security. A school joins through an application;
 * only the platform owner (SUPER_ADMIN) reviews, activates, suspends and resumes it — a school is never
 * activated automatically. Users of a school that is not active cannot sign in (they are told why).
 *
 * Status: approved (created from an approved application, no one can sign in yet) → active (the owner
 * created its first administrator, or its director accepted an invite) ⇄ suspended; approved → rejected;
 * suspended / approved / rejected → archived (closed for good — every record kept, the retention policy:
 * nothing is deleted from the website) → back to suspended or approved. The platform's own school (its public
 * website) is active and can be neither suspended nor archived.
 */
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { asPlatform, db, schoolsIsolated, withSchool } from '../db/index.js';
import { auditLogs, DEFAULT_SCHOOL_ID, schoolInvites, schoolSettings, schools, schoolSubscriptions, sessions, users, type SchoolStatus } from '../db/schema.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { LOGIN_RE, LOGIN_RULES } from '../lib/login.js';
import { normalizeUzPhone } from '../lib/phone.js';
import { ACTION_LABELS, audit } from './audit.js';
import { schoolLogoUrl } from './branding.js';
import { publishToSchool } from './events.js';
import { createUser, resetPassword } from './users.js';

export const SCHOOL_STATUS_UZ: Record<SchoolStatus, string> = {
  pending: 'Yangi',
  under_review: 'Ko‘rib chiqilmoqda',
  approved: 'Tasdiqlangan — faollashtirilmagan',
  active: 'Faol',
  suspended: 'To‘xtatilgan',
  rejected: 'Rad etilgan',
  archived: 'Arxivlangan',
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
    case 'archived':
      return { code: 'school_archived', message: 'Maktabingiz platformada arxivlangan — tizimga kirish yopiq. Ma’lumotlar saqlanadi; platforma ma’muriyatiga murojaat qiling.' };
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
 * At start-up: several active schools need the database to keep them apart (row level security that binds the
 * application: role m28_app or FORCEd tables, docs/MULTI_SCHOOL.md). Without it, starting would mix schools —
 * refused, with the way out.
 */
export async function assertSchoolsIsolated(): Promise<void> {
  if (await schoolsIsolated()) return;
  const [row] = await asPlatform(() => db.select({ n: count() }).from(schools).where(eq(schools.status, 'active')));
  if ((row?.n ?? 0) > 1) {
    throw new Error(
      'Bir nechta faol maktab bor, lekin baza maktablarni ajratmayapti (jadvallar FORCE qilinmagan yoki baza foydalanuvchisi RLS’ni chetlab o‘tadi). Migratsiyalarni ishga tushiring (0044) — docs/MULTI_SCHOOL.md.',
    );
  }
}

// ---------------------------------------------------------------- the platform owner's view

const SCHOOL_ROLES = ['admin', 'teacher', 'student', 'parent'] as const;

export const PLAN_UZ: Record<string, string> = { trial: 'Sinov', basic: 'Asosiy', standard: 'Standart', premium: 'Premium' };
const DAY = 86_400_000;

/**
 * The current subscription of each school, with how it stands today: the latest one that has started (it covers
 * today or has ended); an extension queued right after it (starting when it ends) counts into «days left».
 */
export async function currentSubscriptions(ids?: string[]) {
  const rows = await db
    .select()
    .from(schoolSubscriptions)
    .where(and(isNull(schoolSubscriptions.cancelledAt), ids ? inArray(schoolSubscriptions.schoolId, ids.length ? ids : ['00000000-0000-0000-0000-000000000000']) : undefined))
    .orderBy(schoolSubscriptions.schoolId, asc(schoolSubscriptions.startsAt));
  const now = Date.now();
  const bySchool = new Map<string, (typeof rows)[number][]>();
  for (const r of rows) bySchool.set(r.schoolId, [...(bySchool.get(r.schoolId) ?? []), r]);
  const out = new Map<
    string,
    {
      id: string;
      plan: string;
      planLabel: string;
      startsAt: Date;
      endsAt: Date;
      coveredUntil: Date;
      daysLeft: number;
      state: 'active' | 'expiring' | 'expired' | 'future';
      paid: boolean;
      studentsLimit: number | null;
    }
  >();
  for (const [schoolId, list] of bySchool) {
    const started = list.filter((r) => r.startsAt.getTime() <= now).sort((a, b) => b.endsAt.getTime() - a.endsAt.getTime());
    const cur = started[0] ?? list[0]!;
    // Extensions that start no later than the coverage reaches (chained periods).
    let until = cur.endsAt;
    for (const r of list) if (r.id !== cur.id && r.startsAt.getTime() <= until.getTime() && r.endsAt > until) until = r.endsAt;
    const daysLeft = Math.ceil((until.getTime() - now) / DAY);
    const state = cur.startsAt.getTime() > now ? 'future' : daysLeft <= 0 ? 'expired' : daysLeft <= 14 ? 'expiring' : 'active';
    out.set(schoolId, {
      id: cur.id,
      plan: cur.plan,
      planLabel: PLAN_UZ[cur.plan] ?? cur.plan,
      startsAt: cur.startsAt,
      endsAt: cur.endsAt,
      coveredUntil: until,
      daysLeft,
      state,
      paid: cur.paid,
      studentsLimit: cur.studentsLimit,
    });
  }
  return out;
}

export type SchoolFilter = { q?: string | null; status?: SchoolStatus | null };

/** Every school with its status and the number of active accounts by role — totals only, no records. */
export async function listSchools(filter: SchoolFilter = {}) {
  return asPlatform(async () => {
    const where: SQL[] = [];
    const q = filter.q?.trim().slice(0, 80);
    if (q) {
      const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
      where.push(or(ilike(schools.name, like), ilike(schools.code, like), ilike(schools.region, like), ilike(schools.district, like))!);
    }
    if (filter.status) where.push(eq(schools.status, filter.status));
    const [rows, counts, directors, lastSeen] = await Promise.all([
      db
        .select()
        .from(schools)
        .where(where.length ? and(...where) : undefined)
        .orderBy(asc(schools.createdAt)),
      db
        .select({ schoolId: users.schoolId, role: users.role, n: count() })
        .from(users)
        .where(and(eq(users.isActive, true), inArray(users.role, [...SCHOOL_ROLES])))
        .groupBy(users.schoolId, users.role),
      db.select({ id: users.id, fullName: users.fullName, login: users.login, phone: users.phone, isActive: users.isActive }).from(users).innerJoin(schools, eq(schools.directorUserId, users.id)),
      // The latest sign-in of each school (sessions are short-lived, so this stays cheap at any size).
      db
        .select({ schoolId: users.schoolId, at: sql<Date>`max(${sessions.createdAt})` })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .groupBy(users.schoolId),
    ]);
    const subs = await currentSubscriptions();
    return rows.map((s) => {
      const people = Object.fromEntries(SCHOOL_ROLES.map((r) => [r, counts.find((c) => c.schoolId === s.id && c.role === r)?.n ?? 0])) as Record<(typeof SCHOOL_ROLES)[number], number>;
      const d = s.directorUserId ? directors.find((x) => x.id === s.directorUserId) : undefined;
      const seen = lastSeen.find((x) => x.schoolId === s.id)?.at;
      return {
        ...s,
        statusLabel: SCHOOL_STATUS_UZ[s.status],
        isDefault: s.id === DEFAULT_SCHOOL_ID,
        people,
        director: d ? { id: d.id, fullName: d.fullName, login: d.login, phone: d.phone, isActive: d.isActive } : null,
        subscription: subs.get(s.id) ?? null,
        lastActivityAt: seen ? new Date(seen) : null,
      };
    });
  });
}

export async function getSchool(id: string) {
  const all = await listSchools();
  const s = all.find((x) => x.id === id);
  if (!s) throw notFound('Maktab topilmadi');
  return s;
}

/**
 * One school in full for the owner's page: the card above, its administrators (who may be director), invites,
 * subscription history, the last 7 days' sign-ins and the history of decisions about it (the platform's
 * audit). Still totals and platform records only — never the school's grades, messages or locations.
 */
export async function schoolDetail(id: string) {
  const school = await getSchool(id);
  return asPlatform(async () => {
    const weekAgo = new Date(Date.now() - 7 * DAY);
    const [admins, invites, subs, signIns, history, settings] = await Promise.all([
      db
        .select({ id: users.id, fullName: users.fullName, login: users.login, isActive: users.isActive, createdAt: users.createdAt })
        .from(users)
        .where(and(eq(users.schoolId, id), eq(users.role, 'admin')))
        .orderBy(asc(users.createdAt)),
      db
        .select({
          id: schoolInvites.id,
          fullName: schoolInvites.fullName,
          phone: schoolInvites.phone,
          makeDirector: schoolInvites.makeDirector,
          expiresAt: schoolInvites.expiresAt,
          usedAt: schoolInvites.usedAt,
          revokedAt: schoolInvites.revokedAt,
          createdAt: schoolInvites.createdAt,
          shownToApplicant: sql<boolean>`${schoolInvites.tokenSealed} is not null`,
        })
        .from(schoolInvites)
        .where(eq(schoolInvites.schoolId, id))
        .orderBy(desc(schoolInvites.createdAt))
        .limit(20),
      db.select().from(schoolSubscriptions).where(eq(schoolSubscriptions.schoolId, id)).orderBy(desc(schoolSubscriptions.createdAt)).limit(20),
      db
        .select({
          day: sql<string>`to_char(${auditLogs.createdAt} at time zone 'Asia/Tashkent', 'YYYY-MM-DD')`,
          ok: sql<number>`count(*) filter (where ${auditLogs.action} = 'auth.login')::int`,
          failed: sql<number>`count(*) filter (where ${auditLogs.action} = 'auth.login_failed')::int`,
        })
        .from(auditLogs)
        .where(and(eq(auditLogs.schoolId, id), inArray(auditLogs.action, ['auth.login', 'auth.login_failed']), gte(auditLogs.createdAt, weekAgo)))
        .groupBy(sql`1`)
        .orderBy(sql`1`),
      // The owner's decisions about this school (platform audit entries name it as the entity).
      db
        .select({ action: auditLogs.action, at: auditLogs.createdAt, meta: auditLogs.meta, actorId: auditLogs.actorId })
        .from(auditLogs)
        .where(
          or(
            and(eq(auditLogs.entity, 'school'), eq(auditLogs.entityId, id)),
            and(eq(auditLogs.schoolId, id), inArray(auditLogs.action, ['school.logo', 'school.logo_removed', 'school.update', 'school.copy_setup'])),
          )!,
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(40),
      db.select({ logoKey: schoolSettings.logoKey, logoUpdatedAt: schoolSettings.logoUpdatedAt }).from(schoolSettings).where(eq(schoolSettings.schoolId, id)),
    ]);
    const logo = settings[0];
    return {
      ...school,
      logoUrl: schoolLogoUrl(id, logo?.logoUpdatedAt ?? null, logo?.logoKey ?? null),
      admins: admins.map((a) => ({ ...a, isDirector: a.id === school.directorUserId })),
      invites: invites.map((i) => ({ ...i, state: i.usedAt ? 'used' : i.revokedAt ? 'revoked' : i.expiresAt.getTime() < Date.now() ? 'expired' : 'open' })),
      subscriptions: subs.map((r) => ({ ...r, planLabel: PLAN_UZ[r.plan] ?? r.plan, priceSom: r.priceTiyin == null ? null : Math.round(r.priceTiyin / 100) })),
      signIns7d: signIns,
      history: history.map((h) => ({ action: h.action, label: ACTION_LABELS[h.action] ?? h.action, at: h.at, meta: pickMeta(h.meta) })),
    };
  });
}

/** Only the harmless parts of an audit entry's details (names of things, reasons) for the history list. */
function pickMeta(meta: unknown): Record<string, unknown> {
  const m = (meta ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of ['name', 'reason', 'plan', 'endsAt', 'from', 'to', 'parts', 'adminLogin', 'fullName', 'code']) if (m[k] !== undefined) out[k] = m[k];
  return out;
}

export type SchoolInfoInput = {
  name?: string;
  region?: string;
  district?: string | null;
  address?: string | null;
  country?: string | null;
  schoolNumber?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  code?: string;
};

const clean = (v: string | null | undefined, max: number) => (v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

/** The owner corrects a school's card (its name too — the school's people see the new name at once). */
export async function updateSchoolInfo(ownerId: string, id: string, input: SchoolInfoInput) {
  const set: Partial<typeof schools.$inferInsert> = {};
  if (input.name !== undefined) {
    const name = clean(input.name, 200);
    if (name.length < 2) throw badRequest('Maktab nomini yozing');
    set.name = name;
  }
  if (input.region !== undefined) {
    const region = clean(input.region, 100);
    if (region.length < 2) throw badRequest('Viloyat yoki shaharni yozing');
    set.region = region;
  }
  for (const [k, max] of [
    ['district', 100],
    ['address', 300],
    ['country', 60],
    ['schoolNumber', 20],
    ['contactName', 120],
  ] as const)
    if (input[k] !== undefined) set[k] = clean(input[k], max) || null;
  if (input.contactPhone !== undefined) {
    const raw = clean(input.contactPhone, 30);
    const phone = raw ? normalizeUzPhone(raw) : null;
    if (raw && !phone) throw badRequest('Telefon raqami noto‘g‘ri (masalan, +998 90 123 45 67)');
    set.contactPhone = phone;
  }
  if (input.contactEmail !== undefined) {
    const email = clean(input.contactEmail, 160) || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Email noto‘g‘ri');
    set.contactEmail = email;
  }
  if (input.code !== undefined) {
    const code = clean(input.code, 20).toUpperCase();
    if (!/^[A-Z0-9-]{3,20}$/.test(code)) throw badRequest('Maktab kodi: 3–20 ta lotin harfi, raqam yoki «-»');
    set.code = code;
  }
  if (!Object.keys(set).length) return getSchool(id);
  const renamed = await asPlatform(() =>
    db.transaction(async (tx) => {
      const [s] = await tx.select().from(schools).where(eq(schools.id, id)).for('no key update');
      if (!s) throw notFound('Maktab topilmadi');
      if (set.code && set.code !== s.code) {
        const [taken] = await tx.select({ id: schools.id }).from(schools).where(eq(schools.code, set.code));
        if (taken) throw conflict(`«${set.code}» kodi boshqa maktabda bor`, 'code_taken');
      }
      await tx
        .update(schools)
        .set({ ...set, updatedAt: new Date() })
        .where(eq(schools.id, id));
      const changed = Object.keys(set).filter((k) => (s as Record<string, unknown>)[k] !== (set as Record<string, unknown>)[k]);
      await audit(tx, ownerId, 'school.update', 'school', id, { name: set.name ?? s.name, fields: changed });
      return set.name !== undefined && set.name !== s.name;
    }),
  );
  // The school's open pages and the app show the new name without a reload (the profile and the header).
  if (renamed) publishToSchool(id, 'brand', {});
  return getSchool(id);
}

/** The owner names the school's director: one of its active administrators. */
export async function setSchoolDirector(ownerId: string, schoolId: string, userId: string) {
  await asPlatform(() =>
    db.transaction(async (tx) => {
      const [s] = await tx.select().from(schools).where(eq(schools.id, schoolId)).for('no key update');
      if (!s) throw notFound('Maktab topilmadi');
      const [u] = await tx
        .select({ id: users.id, fullName: users.fullName, login: users.login, isActive: users.isActive })
        .from(users)
        .where(and(eq(users.id, userId), eq(users.schoolId, schoolId), eq(users.role, 'admin')));
      if (!u) throw badRequest('Direktor shu maktabning ma’muriyat (ADMIN) hisoblaridan biri bo‘lishi kerak', 'not_school_admin');
      if (!u.isActive) throw conflict('Bu hisob o‘chirilgan — avval faollashtiring', 'user_inactive');
      await tx.update(schools).set({ directorUserId: u.id, updatedAt: new Date() }).where(eq(schools.id, schoolId));
      await audit(tx, ownerId, 'school.director', 'school', schoolId, { name: s.name, fullName: u.fullName, adminLogin: u.login });
    }),
  );
  return getSchool(schoolId);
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
  if (!(await schoolsIsolated())) {
    throw conflict('Boshqa maktabni faollashtirish uchun baza maktablarni ajrata olishi kerak. Hozir bitta maktab rejimi — docs/MULTI_SCHOOL.md.', 'tenant_isolation_off');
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

/**
 * Archives a school (the dangerous «delete»): only one that is not running (suspended, never activated or
 * rejected), only after the owner types its code, with a reason. Nothing is deleted — every record is kept
 * (the retention policy, docs/MULTI_SCHOOL.md); its people are signed out and cannot sign in. Reversible.
 */
export async function archiveSchool(ownerId: string, id: string, input: { confirmCode: string; reason: string }) {
  const why = (input.reason ?? '').trim().replace(/\s+/g, ' ').slice(0, 500);
  if (why.length < 3) throw badRequest('Arxivlash sababini yozing');
  if (id === DEFAULT_SCHOOL_ID) throw conflict('Platformaning asosiy maktabini arxivlab bo‘lmaydi', 'default_school');
  await asPlatform(() =>
    db.transaction(async (tx) => {
      const s = await lockSchool(tx, id, ['suspended', 'approved', 'rejected']);
      if ((input.confirmCode ?? '').trim().toUpperCase() !== s.code) throw badRequest(`Tasdiqlash uchun maktab kodini aniq yozing (${s.code})`, 'confirm_code');
      const now = new Date();
      await tx.update(schools).set({ status: 'archived', statusReason: why, archivedAt: now, updatedAt: now }).where(eq(schools.id, id));
      await tx.delete(sessions).where(inArray(sessions.userId, tx.select({ id: users.id }).from(users).where(eq(users.schoolId, id))));
      await tx
        .update(schoolInvites)
        .set({ revokedAt: now })
        .where(and(eq(schoolInvites.schoolId, id), isNull(schoolInvites.usedAt), isNull(schoolInvites.revokedAt)));
      await audit(tx, ownerId, 'school.archive', 'school', id, { name: s.name, code: s.code, reason: why, from: s.status });
    }),
  );
  return getSchool(id);
}

/** Back from the archive: to «suspended» if it had ever worked (resume it next), else to «approved». */
export async function unarchiveSchool(ownerId: string, id: string) {
  await asPlatform(() =>
    db.transaction(async (tx) => {
      const s = await lockSchool(tx, id, ['archived']);
      const to: SchoolStatus = s.activatedAt ? 'suspended' : 'approved';
      await tx.update(schools).set({ status: to, archivedAt: null, updatedAt: new Date() }).where(eq(schools.id, id));
      await audit(tx, ownerId, 'school.unarchive', 'school', id, { name: s.name, to });
    }),
  );
  return getSchool(id);
}
