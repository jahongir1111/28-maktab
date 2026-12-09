/**
 * The director (the chief administrator) from the server's protected settings — DIRECTOR_LOGIN,
 * DIRECTOR_PASSWORD and DIRECTOR_NAME in server/.env — applied each time the website starts. There
 * is no built-in password: without DIRECTOR_PASSWORD nothing happens (the first administrator is then
 * created in the browser, on /setup).
 *
 *   - no account with that login → it is created as an administrator;
 *   - the account exists → its password becomes DIRECTOR_PASSWORD, but only when that value is new
 *     (not the one applied last time). A password the director later changes in the website is kept
 *     until DIRECTOR_PASSWORD itself is changed — which is also how a forgotten password is recovered
 *     or the credentials are rotated.
 *
 * The password is never logged, audited or stored in plain text — only its salted hash.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { asPlatform, db, pool, withSchool, type Tx } from '../db/index.js';
import { DEFAULT_SCHOOL_ID, directorSettings, schools, sessions, users, type UserRole } from '../db/schema.js';
import { hashPassword, isStrongEnough, PASSWORD_RULES, verifyPassword } from '../lib/password.js';
import { audit } from './audit.js';
import { SETUP_LOCK } from './setup.js';
import { LOGIN_RE, LOGIN_RULES } from '../lib/login.js';
import { createUser } from './users.js';

export const DEFAULT_DIRECTOR_LOGIN = 'direktor';
export const DEFAULT_DIRECTOR_NAME = 'Direktor';

export type DirectorInput = { login?: string | null; password?: string | null; fullName?: string | null };
export type DirectorResult = { status: 'off' } | { status: 'created' | 'updated' | 'unchanged'; login: string; userId: string } | { status: 'invalid'; login: string; message: string };

const ROLE_NAME: Record<UserRole, string> = { admin: 'administrator', teacher: 'o‘qituvchi', student: 'o‘quvchi', parent: 'ota-ona', super_admin: 'platforma egasi' };

/** The director is 28-Global maktabs (the platform's own school); a login is checked across all schools. */
export async function applyDirector(input: DirectorInput): Promise<DirectorResult> {
  const result = await withSchool(DEFAULT_SCHOOL_ID, () => apply(input));
  // That account is the school's director (schools.director_user_id) unless the platform owner named another.
  if ('userId' in result && result.userId) {
    await asPlatform(() =>
      db
        .update(schools)
        .set({ directorUserId: result.userId })
        .where(and(eq(schools.id, DEFAULT_SCHOOL_ID), isNull(schools.directorUserId))),
    );
  }
  return result;
}

async function apply(input: DirectorInput): Promise<DirectorResult> {
  const password = input.password ?? '';
  if (!password) return { status: 'off' };
  const login = (input.login?.trim() || DEFAULT_DIRECTOR_LOGIN).toLowerCase();
  const fullName = input.fullName?.trim() || DEFAULT_DIRECTOR_NAME;
  if (!LOGIN_RE.test(login)) return { status: 'invalid', login, message: `DIRECTOR_LOGIN: ${LOGIN_RULES}` };
  if (!isStrongEnough(password)) return { status: 'invalid', login, message: `DIRECTOR_PASSWORD: ${PASSWORD_RULES}` };

  // The same lock as the first-run page: never two "first administrators" at once.
  const lock = await pool.connect();
  try {
    await lock.query('select pg_advisory_lock($1)', [SETUP_LOCK]);
    const existing = await asPlatform(() => db.query.users.findFirst({ where: eq(users.login, login) }));
    if (existing && existing.schoolId !== DEFAULT_SCHOOL_ID) {
      return { status: 'invalid', login, message: `«${login}» logini boshqa maktab yoki platforma hisobida band — DIRECTOR_LOGIN ga boshqa login yozing` };
    }

    if (!existing) {
      const { user } = await createUser(null, { role: 'admin', login, fullName, password });
      const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, user.id));
      await db.transaction(async (tx) => {
        await remember(tx, user.id, row!.hash);
        await audit(tx, user.id, 'director.created', 'user', user.id, { login });
      });
      return { status: 'created', login, userId: user.id };
    }

    if (existing.role !== 'admin') {
      return { status: 'invalid', login, message: `«${login}» logini boshqa foydalanuvchida band (${ROLE_NAME[existing.role]}) — DIRECTOR_LOGIN ga boshqa login yozing` };
    }

    const applied = await db.query.directorSettings.findFirst({ where: eq(directorSettings.id, 1) });
    if (applied && applied.userId === existing.id && (await verifyPassword(password, applied.appliedPasswordHash))) {
      return { status: 'unchanged', login, userId: existing.id };
    }

    // A new value: it becomes the password, the account is usable again, other sign-ins are closed.
    const hash = await hashPassword(password);
    await db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash: hash, mustChangePassword: false, tempPasswordExpiresAt: null, isActive: true, updatedAt: new Date() }).where(eq(users.id, existing.id));
      await tx.delete(sessions).where(eq(sessions.userId, existing.id));
      await remember(tx, existing.id, hash);
      await audit(tx, existing.id, 'director.password_set', 'user', existing.id, { login });
    });
    return { status: 'updated', login, userId: existing.id };
  } finally {
    await lock.query('select pg_advisory_unlock($1)', [SETUP_LOCK]).catch(() => undefined);
    lock.release();
  }
}

async function remember(tx: Tx, userId: string, appliedPasswordHash: string) {
  const values = { userId, appliedPasswordHash, appliedAt: new Date() };
  await tx
    .insert(directorSettings)
    .values({ id: 1, ...values })
    .onConflictDoUpdate({ target: directorSettings.id, set: values });
}

/** One console line about the outcome (never the password), or null when nothing is configured. */
export function describeDirector(result: DirectorResult): string | null {
  switch (result.status) {
    case 'off':
      return null;
    case 'created':
      return `[direktor] «${result.login}» hisobi yaratildi — saytga shu login va server/.env dagi DIRECTOR_PASSWORD bilan kiring`;
    case 'updated':
      return `[direktor] «${result.login}» paroli server/.env dagi DIRECTOR_PASSWORD ga o‘rnatildi (boshqa qurilmalardagi kirishlar yopildi)`;
    case 'unchanged':
      return `[direktor] «${result.login}» tayyor (DIRECTOR_PASSWORD avval o‘rnatilgan; saytda o‘zgartirilgan parol o‘z kuchida)`;
    case 'invalid':
      return `[direktor] o‘rnatilmadi — ${result.message}`;
  }
}
