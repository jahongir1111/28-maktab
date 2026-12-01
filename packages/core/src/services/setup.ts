/**
 * The first administrator, created in the browser (no terminal, no hidden-password prompt needed).
 *
 * Allowed only while the database has no active administrator, and only with the one-time setup
 * code the website prints in its own console (`npm run dev` passes one in M28_SETUP_CODE and opens
 * the page with it). Whoever merely opens a freshly deployed site cannot claim it: they would also
 * need to read the server's console or logs.
 */
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db, pool } from '../db/index.js';
import { users } from '../db/schema.js';
import { badRequest, conflict } from '../lib/errors.js';
import { passwordProblem } from '../lib/password.js';
import { audit } from './audit.js';
import { createUser } from './users.js';

/** Advisory lock (also across processes): first-run setup and the director from the settings never run at the same time. */
export const SETUP_LOCK = 2_808_190_029;

export async function hasActiveAdmin(): Promise<boolean> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.isActive, true)))
    .limit(1);
  return rows.length > 0;
}

/** Eight random digits shown as "4821-7365". */
export function newSetupCode(): string {
  const digits = String(randomInt(0, 100_000_000)).padStart(8, '0');
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
}

/** Constant-time comparison; spaces and dashes do not matter ("4821 7365" = "4821-7365"). */
export function setupCodeMatches(given: string, expected: string): boolean {
  const digest = (s: string) => createHash('sha256').update(s.replace(/[\s-]/g, '')).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

export async function createFirstAdmin(input: { login: string; fullName: string; password: string }) {
  const fullName = input.fullName.trim();
  if (fullName.length < 3) throw badRequest('Familiya va ismni yozing', 'invalid_name');
  const weak = passwordProblem(input.password, input.login);
  if (weak) throw badRequest(weak, 'weak_password');
  const lock = await pool.connect();
  try {
    await lock.query('select pg_advisory_lock($1)', [SETUP_LOCK]);
    if (await hasActiveAdmin()) throw conflict('Tizim allaqachon sozlangan — administrator bor. Kirish sahifasidan kiring.', 'already_set_up');
    // The person chose this password themselves, so no forced change at the first login.
    const { user } = await createUser(null, { role: 'admin', login: input.login, fullName, password: input.password });
    await audit(db, user.id, 'setup.first_admin', 'user', user.id, { login: user.login });
    return user;
  } finally {
    await lock.query('select pg_advisory_unlock($1)', [SETUP_LOCK]).catch(() => undefined);
    lock.release();
  }
}
