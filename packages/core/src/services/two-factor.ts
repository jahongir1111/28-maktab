/**
 * Two-step sign-in (ikki bosqichli himoya): after the password, a 6-digit code from an authenticator app on the
 * person's phone (TOTP — lib/totp.ts). Anyone can turn it on in «Profil»; administrators and the platform owner
 * are asked to. The key is kept encrypted (lib/secret-box.ts); a code works once; ten one-time recovery codes
 * (kept only as hashes) open the account when the phone is lost, and a school administrator can switch it off
 * for someone of their school (audited, the person is told).
 */
import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { users } from '../db/schema.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import { verifyPassword } from '../lib/password.js';
import { open, seal, sha256hex } from '../lib/secret-box.js';
import { newTotpSecret, totpUri, verifyTotp } from '../lib/totp.js';
import { audit } from './audit.js';
import { createNotifications, dispatchNotifications } from './notifications.js';

const PURPOSE = 'totp';
const RECOVERY_COUNT = 10;
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** «k7m2-x9qp» — 8 characters (~39 bits), single use, typed with throttling. */
function newRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_COUNT }, () => {
    const bytes = randomBytes(8);
    const s = [...bytes].map((b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]).join('');
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
}
const normalizeRecovery = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, '');
const hashRecovery = (code: string) => sha256hex(`m28-recovery:${normalizeRecovery(code)}`);

async function row(userId: string) {
  const u = await db.query.users.findFirst({
    columns: { id: true, login: true, passwordHash: true, totpSecret: true, totpPendingSecret: true, totpEnabledAt: true, totpLastStep: true, recoveryCodes: true },
    where: eq(users.id, userId),
  });
  if (!u) throw notFound('Foydalanuvchi topilmadi');
  return u;
}

export type TwoFactorStatus = { enabled: boolean; enabledAt: string | null; recoveryLeft: number };

export async function twoFactorStatus(userId: string): Promise<TwoFactorStatus> {
  const u = await row(userId);
  return { enabled: Boolean(u.totpSecret), enabledAt: u.totpEnabledAt?.toISOString() ?? null, recoveryLeft: u.recoveryCodes?.length ?? 0 };
}

/** Step 1: a new key for the authenticator app (QR code / link / typed). Not active until a code confirms it. */
export async function startTwoFactor(userId: string): Promise<{ secret: string; uri: string }> {
  const u = await row(userId);
  if (u.totpSecret) throw new AppError(409, 'two_factor_on', 'Ikki bosqichli himoya allaqachon yoqilgan');
  const secret = newTotpSecret();
  await db
    .update(users)
    .set({ totpPendingSecret: seal(secret, PURPOSE) })
    .where(eq(users.id, userId));
  return { secret, uri: totpUri(secret, u.login) };
}

/** Step 2: the first code from the app turns it on; the recovery codes are shown this once. */
export async function enableTwoFactor(userId: string, code: string): Promise<{ recoveryCodes: string[] }> {
  const u = await row(userId);
  if (u.totpSecret) throw new AppError(409, 'two_factor_on', 'Ikki bosqichli himoya allaqachon yoqilgan');
  const secret = open(u.totpPendingSecret, PURPOSE);
  if (!secret) throw badRequest('Avval «Yoqish»ni bosib, ilovaga kalitni qo‘shing', 'two_factor_not_started');
  const step = verifyTotp(secret, code);
  if (step === null) throw badRequest('Kod noto‘g‘ri. Ilovadagi yangi kodni kiriting (telefon soati to‘g‘ri bo‘lsin).', 'bad_code');
  const recoveryCodes = newRecoveryCodes();
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ totpSecret: seal(secret, PURPOSE), totpPendingSecret: null, totpEnabledAt: new Date(), totpLastStep: step, recoveryCodes: recoveryCodes.map(hashRecovery) })
      .where(eq(users.id, userId));
    await audit(tx, userId, 'auth.2fa_enabled', 'user', userId);
  });
  return { recoveryCodes };
}

/**
 * The second step at sign-in (and before turning it off): a code from the app (once each) or a recovery code
 * (removed when used). True when it opens the account.
 */
export async function checkSecondStep(userId: string, code: string): Promise<boolean> {
  const u = await row(userId);
  const secret = open(u.totpSecret, PURPOSE);
  if (!secret) return false;
  const digits = code.replace(/\s/g, '');
  if (/^\d{6}$/.test(digits)) {
    const step = verifyTotp(secret, digits, u.totpLastStep);
    if (step === null) return false;
    await db.update(users).set({ totpLastStep: step }).where(eq(users.id, userId));
    return true;
  }
  const h = hashRecovery(code);
  if (normalizeRecovery(code).length !== 8 || !u.recoveryCodes?.includes(h)) return false;
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ recoveryCodes: u.recoveryCodes?.filter((c) => c !== h) ?? [] })
      .where(eq(users.id, userId));
    await audit(tx, userId, 'auth.2fa_recovery_used', 'user', userId, { left: (u.recoveryCodes?.length ?? 1) - 1 });
  });
  return true;
}

/** Turning it off needs the password and a code (or a recovery code). */
export async function disableTwoFactor(userId: string, password: string, code: string): Promise<void> {
  const u = await row(userId);
  if (!u.totpSecret) return;
  if (!(await verifyPassword(password, u.passwordHash))) throw badRequest('Parol noto‘g‘ri', 'bad_password');
  if (!(await checkSecondStep(userId, code))) throw badRequest('Kod noto‘g‘ri', 'bad_code');
  await db.transaction(async (tx) => {
    await tx.update(users).set({ totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: null }).where(eq(users.id, userId));
    await audit(tx, userId, 'auth.2fa_disabled', 'user', userId);
  });
}

/** New recovery codes (the old ones stop working) — with a code from the app. */
export async function regenerateRecoveryCodes(userId: string, code: string): Promise<{ recoveryCodes: string[] }> {
  const u = await row(userId);
  const secret = open(u.totpSecret, PURPOSE);
  if (!secret) throw badRequest('Ikki bosqichli himoya yoqilmagan', 'two_factor_off');
  const step = verifyTotp(secret, code, u.totpLastStep);
  if (step === null) throw badRequest('Kod noto‘g‘ri', 'bad_code');
  const recoveryCodes = newRecoveryCodes();
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ totpLastStep: step, recoveryCodes: recoveryCodes.map(hashRecovery) })
      .where(eq(users.id, userId));
    await audit(tx, userId, 'auth.2fa_recovery_new', 'user', userId);
  });
  return { recoveryCodes };
}

/**
 * The school's administrator switches someone's two-step sign-in off (their phone is lost and the recovery
 * codes too). Audited; the person is told. The caller checks the role; the school is the tenant's (RLS).
 */
export async function resetTwoFactor(adminId: string, userId: string): Promise<void> {
  const u = await row(userId);
  if (!u.totpSecret && !u.totpPendingSecret) return;
  const ids = await db.transaction(async (tx) => {
    await tx.update(users).set({ totpSecret: null, totpPendingSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: null }).where(eq(users.id, userId));
    await audit(tx, adminId, 'auth.2fa_reset', 'user', userId, { login: u.login });
    return createNotifications(tx, [
      {
        userId,
        kind: 'security.2fa_reset',
        title: '🔐 Ikki bosqichli himoya o‘chirildi',
        body: 'Maktab ma’muriyati hisobingizdagi ikki bosqichli himoyani o‘chirdi. Bu siz so‘ramagan bo‘lsa, darhol parolni almashtiring va ma’muriyatga xabar bering.',
        link: '/app/profile',
      },
    ]);
  });
  await dispatchNotifications(ids);
}
