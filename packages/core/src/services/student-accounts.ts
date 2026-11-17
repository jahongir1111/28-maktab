/**
 * How a school's accounts are made — Ma’muriyat → «Maktab va sozlamalar» → «O‘quvchilar: login va parol»:
 *
 *  - the login style of new accounts: «familiya.ism» (esanov.rustam) or «ism.familiya» (rustam.esanov);
 *  - a common first password for students. It is a temporary password like any other: changed at the first
 *    sign-in (the server lets nothing else happen before), valid TEMP_PASSWORD_DAYS days, and it cannot be
 *    kept as one's own password. Only its hash is stored — never the password, never in a log or the audit;
 *  - applying both to students who have not signed in yet. A student who already set their own password
 *    keeps it, and a login the administrator typed by hand is never renamed.
 */
import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import { env } from '../config.js';
import { asPlatform, db, requireSchoolId } from '../db/index.js';
import { schoolSettings, sessions, users } from '../db/schema.js';
import { badRequest, conflict, isUniqueViolation } from '../lib/errors.js';
import { hashPassword, isStrongEnough, PASSWORD_RULES, verifyPassword } from '../lib/password.js';
import { isLoginStyle, loginFromName, type LoginStyle } from '../lib/text.js';
import { audit } from './audit.js';
import { getStudentPasswordHash } from './school.js';
import { tempPasswordExpiry } from './users.js';

export type StudentAccountSettings = {
  loginStyle: LoginStyle;
  /** «Esanov Rustam» in this style — shown next to the choice. */
  example: string;
  /** Whether a common first password is set (never the password or its hash). */
  commonPassword: boolean;
  commonPasswordSetAt: string | null;
  /** Active students still on a temporary password: never signed in and set their own. */
  waitingStudents: number;
  /** How long a temporary password works (TEMP_PASSWORD_DAYS). */
  validDays: number;
};

const EXAMPLE_NAME = 'Esanov Rustam';

/**
 * The school's students who have not set their own password yet — only their accounts are ever changed here.
 * The school is named explicitly too (row level security does the same where the database enforces it).
 */
const waiting = (schoolId: string) => and(eq(users.schoolId, schoolId), eq(users.role, 'student'), eq(users.isActive, true), eq(users.mustChangePassword, true));

export async function getStudentAccountSettings(): Promise<StudentAccountSettings> {
  const schoolId = requireSchoolId();
  const row = await db.query.schoolSettings.findFirst({
    columns: { loginStyle: true, studentPasswordHash: true, studentPasswordSetAt: true },
    where: eq(schoolSettings.schoolId, schoolId),
  });
  const style = row?.loginStyle;
  const loginStyle: LoginStyle = isLoginStyle(style) ? style : 'familiya.ism';
  const [n] = await db.select({ n: count() }).from(users).where(waiting(schoolId));
  return {
    loginStyle,
    example: loginFromName(EXAMPLE_NAME, loginStyle),
    commonPassword: Boolean(row?.studentPasswordHash),
    commonPasswordSetAt: row?.studentPasswordHash && row.studentPasswordSetAt ? row.studentPasswordSetAt.toISOString() : null,
    waitingStudents: Number(n?.n ?? 0),
    validDays: env.TEMP_PASSWORD_DAYS,
  };
}

/** The rule for new logins from now on. Existing logins stay as they are (see {@link applyToWaitingStudents}). */
export async function setLoginStyle(actorId: string, style: LoginStyle): Promise<StudentAccountSettings> {
  const schoolId = requireSchoolId();
  await db.transaction(async (tx) => {
    const before = await tx.query.schoolSettings.findFirst({ columns: { loginStyle: true }, where: eq(schoolSettings.schoolId, schoolId) });
    await tx
      .insert(schoolSettings)
      .values({ schoolId, loginStyle: style, updatedBy: actorId, updatedAt: new Date() })
      .onConflictDoUpdate({ target: schoolSettings.schoolId, set: { loginStyle: style, updatedBy: actorId, updatedAt: sql`now()` } });
    await audit(tx, actorId, 'school.login_style', 'school', schoolId, { from: before?.loginStyle ?? 'familiya.ism', to: style });
  });
  return getStudentAccountSettings();
}

/**
 * The common first password for new students (and, through {@link applyToWaitingStudents}, for those who
 * have not signed in yet). Stored as a hash; the audit records only that it was set.
 */
export async function setStudentPassword(actorId: string, password: string): Promise<StudentAccountSettings> {
  if (!isStrongEnough(password)) throw badRequest(PASSWORD_RULES, 'weak_password');
  const schoolId = requireSchoolId();
  const hash = await hashPassword(password);
  await db.transaction(async (tx) => {
    await tx
      .insert(schoolSettings)
      .values({ schoolId, studentPasswordHash: hash, studentPasswordSetAt: new Date(), updatedBy: actorId, updatedAt: new Date() })
      .onConflictDoUpdate({ target: schoolSettings.schoolId, set: { studentPasswordHash: hash, studentPasswordSetAt: sql`now()`, updatedBy: actorId, updatedAt: sql`now()` } });
    await audit(tx, actorId, 'school.student_password_set', 'school', schoolId);
  });
  return getStudentAccountSettings();
}

/**
 * New students get their own random temporary passwords again. Students already given the common
 * password keep it until it expires or they change it (a new one: «Parolni tiklash» on the user's page).
 */
export async function clearStudentPassword(actorId: string): Promise<StudentAccountSettings> {
  const schoolId = requireSchoolId();
  await db.transaction(async (tx) => {
    await tx.update(schoolSettings).set({ studentPasswordHash: null, studentPasswordSetAt: null, updatedBy: actorId, updatedAt: sql`now()` }).where(eq(schoolSettings.schoolId, schoolId));
    await audit(tx, actorId, 'school.student_password_cleared', 'school', schoolId);
  });
  return getStudentAccountSettings();
}

/** Whether a password someone wants as their own is the school's common first password (it may not be). */
export async function isCommonStudentPassword(password: string): Promise<boolean> {
  const hash = await getStudentPasswordHash();
  return hash !== null && (await verifyPassword(password, hash));
}

/** A login made by the import / creation rule, cleaned the same way (lower case, a–z 0–9 . _ -, ≤ 36). */
function cleanBase(fullName: string, style: LoginStyle): string {
  return (
    loginFromName(fullName, style)
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 36) || 'user'
  );
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** `login` is `base`, `base2`, `base3`… — i.e. it was made automatically from that base. */
const madeFrom = (login: string, base: string) => new RegExp(`^${escapeRe(base)}\\d*$`).test(login);

export type AppliedLogin = { userId: string; fullName: string; from: string; to: string };
export type ApplyResult = { students: number; passwords: number; logins: AppliedLogin[] };

/**
 * For active students who have not signed in and set their own password yet:
 *  - `password`: the common first password (must be set), valid TEMP_PASSWORD_DAYS days from now;
 *  - `logins`: logins made automatically by the other style are remade in the school's style
 *    (esanov.rustam → rustam.esanov; a taken one gets 2, 3…). Logins typed by hand stay.
 * Everything in one transaction; the audit gets the counts and each login change, never a password.
 */
export async function applyToWaitingStudents(actorId: string, opts: { password: boolean; logins: boolean }): Promise<ApplyResult> {
  if (!opts.password && !opts.logins) throw badRequest('Parol yoki loginni tanlang');
  const schoolId = requireSchoolId();
  const settings = await db.query.schoolSettings.findFirst({ columns: { loginStyle: true, studentPasswordHash: true }, where: eq(schoolSettings.schoolId, schoolId) });
  const common = settings?.studentPasswordHash ?? null;
  if (opts.password && !common) throw conflict('Avval umumiy boshlang‘ich parolni saqlang', 'no_common_password');
  const styleRaw = settings?.loginStyle;
  const style: LoginStyle = isLoginStyle(styleRaw) ? styleRaw : 'familiya.ism';
  const other: LoginStyle = style === 'familiya.ism' ? 'ism.familiya' : 'familiya.ism';

  const students = await db
    .select({ id: users.id, fullName: users.fullName, login: users.login })
    .from(users)
    .where(waiting(schoolId))
    .orderBy(asc(users.fullName), asc(users.createdAt));
  if (students.length === 0) return { students: 0, passwords: 0, logins: [] };

  // Logins are unique on the whole platform: every school's accounts count.
  const taken = opts.logins ? new Set((await asPlatform(() => db.select({ login: users.login }).from(users))).map((r) => r.login)) : new Set<string>();
  const renames: AppliedLogin[] = [];
  if (opts.logins) {
    for (const s of students) {
      const target = cleanBase(s.fullName, style);
      const old = cleanBase(s.fullName, other);
      if (target === old || madeFrom(s.login, target) || !madeFrom(s.login, old)) continue;
      let next: string | null = null;
      for (let i = 1; i < 100_000 && next === null; i++) {
        const candidate = i === 1 ? target : `${target}${i}`;
        if (candidate.length >= 3 && !taken.has(candidate)) next = candidate;
      }
      if (next === null) continue;
      taken.add(next);
      taken.delete(s.login);
      renames.push({ userId: s.id, fullName: s.fullName, from: s.login, to: next });
    }
  }

  const ids = students.map((s) => s.id);
  try {
    await db.transaction(async (tx) => {
      // In the order they were chosen: a login freed by one student is taken only by a later one.
      for (const r of renames) {
        await tx.update(users).set({ login: r.to, updatedAt: new Date() }).where(eq(users.id, r.userId));
        await audit(tx, actorId, 'user.login_change', 'user', r.userId, { from: r.from, to: r.to });
      }
      if (opts.password && common) {
        await tx
          .update(users)
          .set({ passwordHash: common, tempPasswordExpiresAt: tempPasswordExpiry(), updatedAt: new Date() })
          .where(and(inArray(users.id, ids), waiting(schoolId)));
        // A session opened with the previous temporary password ends with it.
        await tx.delete(sessions).where(inArray(sessions.userId, ids));
      }
      await audit(tx, actorId, 'school.students_applied', 'school', schoolId, { students: students.length, passwords: opts.password ? students.length : 0, logins: renames.length, style });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('Shu payt boshqa hisob ham yaratildi va login band bo‘lib qoldi — qayta bosing');
    throw err;
  }
  return { students: students.length, passwords: opts.password ? students.length : 0, logins: renames };
}
