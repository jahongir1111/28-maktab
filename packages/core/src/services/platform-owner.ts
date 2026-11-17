/**
 * The platform owner (SUPER_ADMIN) from the server's protected settings — SUPER_ADMIN_LOGIN,
 * SUPER_ADMIN_PASSWORD, SUPER_ADMIN_NAME in server/.env — applied each time the website starts, like
 * the director (services/director.ts). There is no built-in password: without SUPER_ADMIN_PASSWORD no
 * platform owner exists. The password is never logged or stored in plain text; a new value of the
 * setting resets it (that is also how it is recovered), a password changed on the website is kept until
 * then. The account cannot open any school page (server: requireUser refuses it).
 */
import { eq } from 'drizzle-orm';
import { asPlatform, db, pool, type Tx } from '../db/index.js';
import { platformOwner, sessions, users } from '../db/schema.js';
import { LOGIN_RE, LOGIN_RULES } from '../lib/login.js';
import { hashPassword, isStrongEnough, PASSWORD_RULES, verifyPassword } from '../lib/password.js';
import { audit } from './audit.js';

export const DEFAULT_OWNER_LOGIN = 'platforma';
export const DEFAULT_OWNER_NAME = 'Platforma egasi';
/** Advisory lock key: two servers starting at once never create two owners. */
const OWNER_LOCK = 0x28_5a_01;

export type OwnerInput = { login?: string | null; password?: string | null; fullName?: string | null };
export type OwnerResult = { status: 'off' } | { status: 'created' | 'updated' | 'unchanged'; login: string; userId: string } | { status: 'invalid'; login: string; message: string };

/** Platform mode throughout: the owner belongs to no school, and a login is checked across all schools. */
export function applyPlatformOwner(input: OwnerInput): Promise<OwnerResult> {
  return asPlatform(() => applyOwner(input));
}

async function applyOwner(input: OwnerInput): Promise<OwnerResult> {
  const password = input.password ?? '';
  if (!password) return { status: 'off' };
  const login = (input.login?.trim() || DEFAULT_OWNER_LOGIN).toLowerCase();
  const fullName = input.fullName?.trim() || DEFAULT_OWNER_NAME;
  if (!LOGIN_RE.test(login)) return { status: 'invalid', login, message: `SUPER_ADMIN_LOGIN: ${LOGIN_RULES}` };
  if (!isStrongEnough(password)) return { status: 'invalid', login, message: `SUPER_ADMIN_PASSWORD: ${PASSWORD_RULES}` };

  const lock = await pool.connect();
  try {
    await lock.query('select pg_advisory_lock($1)', [OWNER_LOCK]);
    const existing = await db.query.users.findFirst({ where: eq(users.login, login) });
    if (existing && existing.role !== 'super_admin') {
      return { status: 'invalid', login, message: `«${login}» logini maktab foydalanuvchisida band — SUPER_ADMIN_LOGIN ga boshqa login yozing` };
    }
    if (!existing) {
      const hash = await hashPassword(password);
      const userId = await db.transaction(async (tx) => {
        const [u] = await tx.insert(users).values({ role: 'super_admin', login, fullName, passwordHash: hash, mustChangePassword: false }).returning({ id: users.id });
        await remember(tx, u!.id, hash);
        await audit(tx, u!.id, 'platform_owner.created', 'user', u!.id, { login });
        return u!.id;
      });
      return { status: 'created', login, userId };
    }
    const applied = await db.query.platformOwner.findFirst({ where: eq(platformOwner.id, 1) });
    if (applied && applied.userId === existing.id && (await verifyPassword(password, applied.appliedPasswordHash))) {
      return { status: 'unchanged', login, userId: existing.id };
    }
    const hash = await hashPassword(password);
    await db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash: hash, mustChangePassword: false, tempPasswordExpiresAt: null, isActive: true, updatedAt: new Date() }).where(eq(users.id, existing.id));
      await tx.delete(sessions).where(eq(sessions.userId, existing.id));
      await remember(tx, existing.id, hash);
      await audit(tx, existing.id, 'platform_owner.password_set', 'user', existing.id, { login });
    });
    return { status: 'updated', login, userId: existing.id };
  } finally {
    await lock.query('select pg_advisory_unlock($1)', [OWNER_LOCK]).catch(() => undefined);
    lock.release();
  }
}

async function remember(tx: Tx, userId: string, appliedPasswordHash: string) {
  const values = { userId, appliedPasswordHash, appliedAt: new Date() };
  await tx
    .insert(platformOwner)
    .values({ id: 1, ...values })
    .onConflictDoUpdate({ target: platformOwner.id, set: values });
}

/** One console line (never the password), or null when nothing is configured. */
export function describePlatformOwner(r: OwnerResult): string | null {
  switch (r.status) {
    case 'off':
      return null;
    case 'created':
      return `[platforma] «${r.login}» (SUPER_ADMIN) yaratildi — saytga shu login va SUPER_ADMIN_PASSWORD bilan kiring`;
    case 'updated':
      return `[platforma] «${r.login}» paroli SUPER_ADMIN_PASSWORD ga o‘rnatildi (boshqa kirishlar yopildi)`;
    case 'unchanged':
      return `[platforma] «${r.login}» tayyor`;
    case 'invalid':
      return `[platforma] o‘rnatilmadi — ${r.message}`;
  }
}
