import { and, asc, count, eq, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { env } from '../config.js';
import { asPlatform, db, requireSchoolId } from '../db/index.js';
import { classes, schools, sessions, studentProfiles, users, type Role } from '../db/schema.js';
import { badRequest, conflict, isUniqueViolation, notFound } from '../lib/errors.js';
import { temporaryPassword } from '../lib/codes.js';
import { hashPassword } from '../lib/password.js';
import { accountInUse } from './account-usage.js';
import { audit } from './audit.js';
import { dropStaleMemberships } from './groups.js';
import { LOGIN_RE, LOGIN_RULES } from '../lib/login.js';
import { normalizeUzPhone } from '../lib/phone.js';
import { loginFromName, type LoginStyle } from '../lib/text.js';
import { getLoginStyle, getStudentPasswordHash } from './school.js';
import { matchAny } from '../lib/search.js';

export const publicUserColumns = {
  id: users.id,
  role: users.role,
  login: users.login,
  fullName: users.fullName,
  phone: users.phone,
  isActive: users.isActive,
  /** Verified by an SMS code (null = not verified). */
  phoneVerifiedAt: users.phoneVerifiedAt,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
  /** When two-step sign-in was turned on (null = off) — never the key. */
  twoFactorAt: users.totpEnabledAt,
} as const;

// The rule lives in a pure module (the `npm run tekshir` check uses it too); re-exported for callers.
export { LOGIN_RE };

/**
 * The next free login for a name, by the same rule as imports — the school's login style («familiya.ism»
 * or «ism.familiya»), and when that is taken «…2», «…3»… Only a suggestion — the unique index decides at
 * insert time.
 */
export async function suggestLogin(fullName: string, style?: LoginStyle): Promise<string> {
  const base =
    loginFromName(fullName, style ?? (await getLoginStyle()))
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 36) || 'user';
  const like = `${base.replace(/[\\%_]/g, '\\$&')}%`;
  // Logins are unique on the whole platform: other schools' accounts count too (platform mode).
  const rows = await asPlatform(() => db.select({ login: users.login }).from(users).where(sql`${users.login} like ${like}`));
  const own = new RegExp(`^${base.replace(/[.]/g, '\\.')}(\\d*)$`);
  const taken = new Set(rows.map((r) => r.login).filter((l) => own.test(l)));
  for (let i = 1; i < 100_000; i++) {
    const candidate = i === 1 ? base : `${base}${i}`;
    if (candidate.length >= 3 && !taken.has(candidate)) return candidate;
  }
  throw conflict('Bu ism uchun bo‘sh login topilmadi — loginni qo‘lda kiriting');
}

/**
 * Logins of accounts outside the current school (other schools, the platform owner): an import must
 * neither reuse nor update them — they only tell which logins are taken.
 */
export async function loginsElsewhere(): Promise<Set<string>> {
  const schoolId = requireSchoolId();
  const rows = await asPlatform(() =>
    db
      .select({ login: users.login })
      .from(users)
      .where(or(isNull(users.schoolId), ne(users.schoolId, schoolId))),
  );
  return new Set(rows.map((r) => r.login));
}

/**
 * Creates an account with a one-time temporary password (returned once, stored only as a hash) — or, for
 * a student when the school set one, its common first password (`commonPassword: true`; the password is
 * not known here, only its hash). Either must be changed at the first sign-in.
 * Without a login, one is made from the name ({@link suggestLogin}); a login typed by the
 * administrator must be free, otherwise 409 — an existing account is never reused or overwritten.
 */
export async function createUser(
  actorId: string | null,
  input: { role: Role; login?: string | null; fullName: string; phone?: string | null; classId?: string | null; password?: string; notDirector?: boolean },
) {
  const typed = input.login?.trim().toLowerCase() || null;
  if (typed !== null && !LOGIN_RE.test(typed)) throw badRequest(LOGIN_RULES);
  if (input.classId && input.role !== 'student') throw badRequest('Sinf faqat o‘quvchiga biriktiriladi');

  // Temporary password is returned ONCE to the admin and must be changed at first login.
  const common = input.password === undefined && input.role === 'student' ? await getStudentPasswordHash() : null;
  const tempPassword = common ? null : (input.password ?? temporaryPassword());
  const passwordHash = common ?? (await hashPassword(tempPassword as string));

  // An automatic login may be taken by someone created at the same moment: then the next one is tried.
  for (let attempt = 0; ; attempt++) {
    const login = typed ?? (await suggestLogin(input.fullName));
    try {
      return await insertUser(actorId, input, login, passwordHash, tempPassword);
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      if (typed !== null || attempt >= 4) throw conflict('Bu login band');
    }
  }
}

async function insertUser(
  actorId: string | null,
  input: { role: Role; fullName: string; phone?: string | null; classId?: string | null; password?: string; notDirector?: boolean },
  login: string,
  passwordHash: string,
  tempPassword: string | null,
) {
  const user = await db.transaction(async (tx) => {
    if (input.classId) {
      const cls = await tx.query.classes.findFirst({ where: eq(classes.id, input.classId) });
      if (!cls) throw notFound('Sinf topilmadi');
    }
    const [created] = await tx
      .insert(users)
      .values({
        role: input.role,
        login,
        passwordHash,
        fullName: input.fullName.trim(),
        phone: input.phone?.trim() || null,
        mustChangePassword: input.password === undefined,
        tempPasswordExpiresAt: input.password === undefined ? tempPasswordExpiry() : null,
      })
      .returning(publicUserColumns);
    if (!created) throw new Error('insert failed');
    if (input.role === 'student') {
      await tx.insert(studentProfiles).values({ userId: created.id, classId: input.classId ?? null });
    }
    await audit(tx, actorId, 'user.create', 'user', created.id, { role: input.role, login });
    // School accounts only here (the platform owner comes from its own settings: services/platform-owner.ts).
    return { ...created, role: input.role };
  });
  if (input.role === 'admin' && !input.notDirector) await directorIfNone(actorId, user.id);
  if (input.password !== undefined) return { user, temporaryPassword: undefined };
  return tempPassword === null ? { user, temporaryPassword: undefined, commonPassword: true as const } : { user, temporaryPassword: tempPassword };
}

/**
 * The first administrator of a school that has no director becomes its director — the setup wizard, the
 * create-admin script, the owner's activation with a temporary password. The owner changes it on the school's
 * card («Direktorni almashtirish»); a school that already has a director keeps them.
 */
async function directorIfNone(actorId: string | null, userId: string): Promise<void> {
  await asPlatform(async () => {
    const [u] = await db.select({ schoolId: users.schoolId }).from(users).where(eq(users.id, userId)).limit(1);
    if (!u?.schoolId) return;
    await db.transaction(async (tx) => {
      const set = await tx
        .update(schools)
        .set({ directorUserId: userId, updatedAt: new Date() })
        .where(and(eq(schools.id, u.schoolId!), isNull(schools.directorUserId)))
        .returning({ id: schools.id });
      if (set.length) await audit(tx, actorId, 'school.director', 'school', u.schoolId!, { userId, by: 'first_admin' });
    });
  });
}

export async function listUsers(params: { role?: Role; q?: string; classId?: string; limit: number; offset: number }) {
  const filters: SQL[] = [];
  if (params.role) filters.push(eq(users.role, params.role));
  if (params.classId) filters.push(eq(studentProfiles.classId, params.classId));
  if (params.q) {
    const cond = matchAny([users.fullName, users.login], params.q);
    if (cond) filters.push(cond);
  }
  // The platform owner is not a school account: the school never lists or manages it.
  filters.push(ne(users.role, 'super_admin'));
  const where = and(...filters);

  const [items, totals] = await Promise.all([
    db
      .select({
        ...publicUserColumns,
        classId: studentProfiles.classId,
        className: classes.name,
        /** A teacher: the classes they lead as homeroom teacher («sinf rahbari»); others: empty. */
        homeroomClasses: sql<
          string[]
        >`case when ${users.role} = 'teacher' then coalesce((select array_agg(hc.name order by hc.grade_level, hc.name) from ${classes} hc where hc.homeroom_teacher_id = ${users.id}), '{}') else '{}' end`,
      })
      .from(users)
      .leftJoin(studentProfiles, eq(studentProfiles.userId, users.id))
      .leftJoin(classes, eq(classes.id, studentProfiles.classId))
      .where(where)
      .orderBy(asc(users.fullName))
      .limit(params.limit)
      .offset(params.offset),
    db.select({ n: count() }).from(users).leftJoin(studentProfiles, eq(studentProfiles.userId, users.id)).where(where),
  ]);
  return { items: items.map((i) => ({ ...i, role: i.role as Role })), total: totals[0]?.n ?? 0 };
}

/**
 * Deletes an account only when nothing uses it (never signed in, no grades, attendance, submissions,
 * certificates, payments…): deleting a used account would cascade into school history, so such an
 * account is deactivated instead. Independent of import rollback.
 */
export async function deleteUnusedUser(actorId: string, userId: string) {
  return db.transaction(async (tx) => {
    const u = await tx.query.users.findFirst({ where: eq(users.id, userId) });
    if (!u || u.role === 'super_admin') throw notFound('Foydalanuvchi topilmadi');
    if (u.id === actorId) throw badRequest('O‘z hisobingizni o‘chira olmaysiz');
    if (u.role === 'admin') throw conflict('Ma’muriyat hisobini o‘chirib bo‘lmaydi — kerak bo‘lsa faolsizlantiring');
    const reason = await accountInUse(tx, u.id, u.role);
    if (reason) throw conflict(`${u.fullName} hisobini o‘chirib bo‘lmaydi: ${reason}. Tarix saqlanishi uchun hisobni faolsizlantiring.`, 'account_in_use');
    await tx.delete(users).where(eq(users.id, userId));
    // The account is gone: its login and role stay in the log for traceability (no other personal data).
    await audit(tx, actorId, 'user.delete', 'user', userId, { role: u.role, login: u.login });
    return { id: userId };
  });
}

export async function updateUser(actorId: string, userId: string, patch: { fullName?: string; phone?: string | null; isActive?: boolean; classId?: string | null }) {
  return db.transaction(async (tx) => {
    const existing = await tx.query.users.findFirst({ where: eq(users.id, userId) });
    if (!existing || existing.role === 'super_admin') throw notFound('Foydalanuvchi topilmadi');
    if (patch.isActive === false && userId === actorId) throw badRequest('O‘z hisobingizni o‘chira olmaysiz');
    if (patch.classId !== undefined && existing.role !== 'student') throw badRequest('Sinf faqat o‘quvchiga biriktiriladi');

    const set: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (patch.fullName !== undefined) set.fullName = patch.fullName.trim();
    if (patch.phone !== undefined) {
      set.phone = patch.phone?.trim() || null;
      // A verified account stays verified only while its number stays the same.
      if (existing.verifiedPhone && normalizeUzPhone(set.phone) !== existing.verifiedPhone) {
        set.phoneVerifiedAt = null;
        set.verifiedPhone = null;
      }
    }
    if (patch.isActive !== undefined) set.isActive = patch.isActive;
    await tx.update(users).set(set).where(eq(users.id, userId));

    if (patch.classId !== undefined) {
      if (patch.classId) {
        const cls = await tx.query.classes.findFirst({ where: eq(classes.id, patch.classId) });
        if (!cls) throw notFound('Sinf topilmadi');
      }
      await tx
        .insert(studentProfiles)
        .values({ userId, classId: patch.classId })
        .onConflictDoUpdate({ target: studentProfiles.userId, set: { classId: patch.classId } });
      // Groups belong to a class: moving to another class leaves the old class's group.
      await dropStaleMemberships(tx, userId, patch.classId);
    }
    // Deactivation immediately revokes every session.
    if (patch.isActive === false) await tx.delete(sessions).where(eq(sessions.userId, userId));

    await audit(tx, actorId, patch.isActive === false ? 'user.deactivate' : patch.isActive === true ? 'user.activate' : 'user.update', 'user', userId, {
      fields: Object.keys(patch),
    });
    const [row] = await tx.select(publicUserColumns).from(users).where(eq(users.id, userId));
    return row;
  });
}

/** When a temporary password issued now stops working (TEMP_PASSWORD_DAYS). */
export const tempPasswordExpiry = (now = Date.now()) => new Date(now + env.TEMP_PASSWORD_DAYS * 86_400_000);

/**
 * A new temporary password: shown once to the administrator who asked (to hand over in person),
 * stored only as a hash, valid TEMP_PASSWORD_DAYS days and only until the user sets their own.
 */
export async function resetPassword(actorId: string, userId: string) {
  const temp = temporaryPassword();
  const hash = await hashPassword(temp);
  await db.transaction(async (tx) => {
    const res = await tx
      .update(users)
      .set({ passwordHash: hash, mustChangePassword: true, tempPasswordExpiresAt: tempPasswordExpiry(), updatedAt: new Date() })
      .where(and(eq(users.id, userId), ne(users.role, 'super_admin')))
      .returning({ id: users.id });
    if (res.length === 0) throw notFound('Foydalanuvchi topilmadi');
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await audit(tx, actorId, 'user.password_reset', 'user', userId);
  });
  return { temporaryPassword: temp };
}
