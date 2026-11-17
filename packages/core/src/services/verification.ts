/**
 * Verified accounts: a person proves with an SMS code that a phone number is theirs.
 *
 *  - The code goes to the phone in the school's records; only an account without one may give its
 *    own number (it is saved once verified). Changing a recorded number is the school's job.
 *  - Six digits, valid 5 minutes, 5 attempts; only the newest code works; only its salted hash is kept.
 *  - Limits: one SMS per minute, 5 a day per account and per number, 300 a day per address; one number
 *    may verify at most 5 accounts (a family: a parent and their children).
 *  - Unverified accounts keep the school functions but cannot buy premium, share or see a location,
 *    or link a child with a code (requireVerified).
 *  - Nothing is verified without a real SMS: with no SMS provider configured verification is
 *    unavailable, and the director can only revoke, never grant it.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { and, count, desc, eq, gt, gte, isNull, ne } from 'drizzle-orm';
import { db } from '../db/index.js';
import { phoneVerifications, telegramIdentities, users } from '../db/schema.js';
import { AppError, badRequest, conflict, notFound } from '../lib/errors.js';
import { maskPhone, normalizeUzPhone } from '../lib/phone.js';
import { codeText, getSmsProvider, SmsError } from '../sms/index.js';
import { audit } from './audit.js';
import { recordServiceError, recordServiceOk } from './service-status.js';
import { removeIdentity } from './telegram-identity.js';

export const CODE_TTL_MS = 5 * 60_000;
export const RESEND_AFTER_MS = 60_000;
export const MAX_ATTEMPTS = 5;
export const MAX_SENDS_PER_DAY = 5;
/** High on purpose: a whole school may verify from one network address. Accounts and numbers have their own limits. */
export const MAX_SENDS_PER_ADDRESS_PER_DAY = 300;
export const MAX_ACCOUNTS_PER_PHONE = 5;
const DAY_MS = 86_400_000;

const hashCode = (salt: string, code: string) => createHash('sha256').update(`${salt}:${code}`).digest('hex');

/** Verified: by an SMS code to the phone, or by linking the person's own Telegram (telegram-identity.ts). */
export async function isVerified(userId: string): Promise<boolean> {
  const row = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { phoneVerifiedAt: true, telegramVerifiedAt: true } });
  return Boolean(row?.phoneVerifiedAt || row?.telegramVerifiedAt);
}

/** Throws a clear 403 when the account is not verified yet. `what`: the action, e.g. "Obuna sotib olish". */
export async function requireVerified(userId: string, what: string): Promise<void> {
  if (!(await isVerified(userId))) {
    throw new AppError(
      403,
      'verification_required',
      `${what} uchun avval akkauntingizni tasdiqlang: saytda yoki ilovada Profil → «Telegram akkauntini bog‘lash» (@user28_cod_bot) yoki «Akkauntni tasdiqlash» (SMS kod).`,
    );
  }
}

export async function verificationStatus(userId: string) {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { phone: true, phoneVerifiedAt: true, verifiedPhone: true, telegramVerifiedAt: true } });
  if (!user) throw notFound('Foydalanuvchi topilmadi');
  const onFile = normalizeUzPhone(user.phone);
  const [pending] = await db
    .select({ expiresAt: phoneVerifications.expiresAt, createdAt: phoneVerifications.createdAt, phone: phoneVerifications.phone, attempts: phoneVerifications.attempts })
    .from(phoneVerifications)
    .where(and(eq(phoneVerifications.userId, userId), isNull(phoneVerifications.consumedAt), gt(phoneVerifications.expiresAt, new Date())))
    .orderBy(desc(phoneVerifications.createdAt))
    .limit(1);
  return {
    verified: Boolean(user.phoneVerifiedAt || user.telegramVerifiedAt),
    verifiedAt: user.phoneVerifiedAt ?? user.telegramVerifiedAt,
    /** How: "sms", "telegram" (both may be true; the SMS form is offered only while not verified). */
    by: { sms: Boolean(user.phoneVerifiedAt), telegram: Boolean(user.telegramVerifiedAt) },
    /** Masked: the verified number, else the one in the school's records. */
    phone: maskPhone(user.verifiedPhone ?? onFile),
    /** The school recorded a number: the code goes there and cannot be redirected. */
    phoneOnFile: Boolean(onFile),
    smsAvailable: getSmsProvider() !== null,
    pending: pending
      ? {
          sentTo: maskPhone(pending.phone),
          expiresAt: pending.expiresAt,
          resendAt: new Date(pending.createdAt.getTime() + RESEND_AFTER_MS),
          attemptsLeft: Math.max(0, MAX_ATTEMPTS - pending.attempts),
        }
      : null,
  };
}

async function countSince(where: ReturnType<typeof and>, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(phoneVerifications)
    .where(and(where, gte(phoneVerifications.createdAt, since)));
  return row?.n ?? 0;
}

export async function sendVerificationCode(userId: string, phoneInput: string | null | undefined, address: string | null) {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { id: true, phone: true, phoneVerifiedAt: true, isActive: true } });
  if (!user || !user.isActive) throw notFound('Foydalanuvchi topilmadi');
  if (user.phoneVerifiedAt) throw conflict('Akkauntingiz allaqachon tasdiqlangan', 'already_verified');

  const provider = getSmsProvider();
  if (!provider) throw new AppError(503, 'sms_unavailable', 'SMS xizmati hali sozlanmagan — akkauntni tasdiqlash uchun maktab ma’muriyatiga murojaat qiling.');

  const onFile = normalizeUzPhone(user.phone);
  let phone: string;
  if (onFile) {
    const given = phoneInput?.trim() ? normalizeUzPhone(phoneInput) : onFile;
    if (given !== onFile) {
      throw badRequest('Bu akkauntga maktab bazasida boshqa raqam yozilgan — kod faqat o‘sha raqamga yuboriladi. Raqam o‘zgargan bo‘lsa, maktabga murojaat qiling.', 'phone_mismatch');
    }
    phone = onFile;
  } else {
    // "Send again" without a number reuses the number of the last code (sent within the day).
    let given = normalizeUzPhone(phoneInput);
    if (!given && !phoneInput?.trim()) {
      const [recent] = await db
        .select({ phone: phoneVerifications.phone })
        .from(phoneVerifications)
        .where(and(eq(phoneVerifications.userId, userId), gte(phoneVerifications.createdAt, new Date(Date.now() - DAY_MS))))
        .orderBy(desc(phoneVerifications.createdAt))
        .limit(1);
      given = recent?.phone ?? null;
    }
    if (!given) throw badRequest('Telefon raqamini to‘liq yozing, masalan +998 90 123 45 67', 'invalid_phone');
    phone = given;
  }

  const now = Date.now();
  const [last] = await db
    .select({ createdAt: phoneVerifications.createdAt })
    .from(phoneVerifications)
    .where(eq(phoneVerifications.userId, userId))
    .orderBy(desc(phoneVerifications.createdAt))
    .limit(1);
  if (last && now - last.createdAt.getTime() < RESEND_AFTER_MS) {
    const wait = Math.ceil((RESEND_AFTER_MS - (now - last.createdAt.getTime())) / 1000);
    throw new AppError(429, 'resend_too_soon', `Yangi kodni ${wait} soniyadan so‘ng so‘rash mumkin.`);
  }
  const daySince = new Date(now - DAY_MS);
  if ((await countSince(eq(phoneVerifications.userId, userId), daySince)) >= MAX_SENDS_PER_DAY || (await countSince(eq(phoneVerifications.phone, phone), daySince)) >= MAX_SENDS_PER_DAY) {
    throw new AppError(429, 'daily_limit', 'Bugun juda ko‘p kod so‘raldi. Ertaga qayta urinib ko‘ring.');
  }
  if (address && (await countSince(eq(phoneVerifications.ip, address), daySince)) >= MAX_SENDS_PER_ADDRESS_PER_DAY) {
    throw new AppError(429, 'daily_limit', 'Bu tarmoqdan bugun juda ko‘p kod so‘raldi. Ertaga qayta urinib ko‘ring.');
  }
  const [sharing] = await db
    .select({ n: count() })
    .from(users)
    .where(and(eq(users.verifiedPhone, phone), ne(users.id, userId)));
  if ((sharing?.n ?? 0) >= MAX_ACCOUNTS_PER_PHONE) {
    throw badRequest(`Bu raqam bilan ${MAX_ACCOUNTS_PER_PHONE} ta akkaunt tasdiqlangan — boshqa raqamdan foydalaning yoki maktabga murojaat qiling.`, 'phone_limit');
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const salt = randomBytes(16).toString('hex');
  const expiresAt = new Date(now + CODE_TTL_MS);
  const row = await db.transaction(async (tx) => {
    // Only the newest code works.
    await tx
      .update(phoneVerifications)
      .set({ consumedAt: new Date() })
      .where(and(eq(phoneVerifications.userId, userId), isNull(phoneVerifications.consumedAt)));
    const [inserted] = await tx
      .insert(phoneVerifications)
      .values({ userId, phone, codeHash: hashCode(salt, code), salt, expiresAt, ip: address })
      .returning({ id: phoneVerifications.id });
    return inserted!;
  });

  try {
    const sent = await provider.send(phone, codeText(code));
    await db.update(phoneVerifications).set({ providerMessageId: sent.id }).where(eq(phoneVerifications.id, row.id));
    await recordServiceOk('sms');
  } catch (err) {
    // A failed SMS does not count against the person's limits.
    await db.delete(phoneVerifications).where(eq(phoneVerifications.id, row.id));
    const e = err instanceof SmsError ? err : new SmsError('unknown', err instanceof Error ? err.message : String(err));
    await recordServiceError('sms', e.kind, e.detail);
    throw new AppError(502, 'sms_failed', e.message);
  }
  return { sentTo: maskPhone(phone), expiresAt, resendAt: new Date(now + RESEND_AFTER_MS) };
}

export async function confirmVerificationCode(userId: string, rawCode: string) {
  const code = rawCode.replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) throw badRequest('Kod 6 ta raqamdan iborat', 'invalid_code');
  return db
    .transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(phoneVerifications)
        .where(and(eq(phoneVerifications.userId, userId), isNull(phoneVerifications.consumedAt)))
        .orderBy(desc(phoneVerifications.createdAt))
        .limit(1)
        .for('update');
      if (!row || row.expiresAt <= new Date()) throw badRequest('Kodning muddati tugagan yoki kod so‘ralmagan. Yangi kod oling.', 'code_expired');
      if (row.attempts >= MAX_ATTEMPTS) throw badRequest('Urinishlar tugadi. Yangi kod oling.', 'too_many_attempts');
      const ok = timingSafeEqual(Buffer.from(hashCode(row.salt, code), 'hex'), Buffer.from(row.codeHash, 'hex'));
      if (!ok) {
        const attempts = row.attempts + 1;
        await tx.update(phoneVerifications).set({ attempts }).where(eq(phoneVerifications.id, row.id));
        const left = MAX_ATTEMPTS - attempts;
        // The wrong attempt must be saved even though an error follows: commit first, then report.
        return { ok: false as const, left };
      }
      const now = new Date();
      await tx.update(phoneVerifications).set({ consumedAt: now }).where(eq(phoneVerifications.id, row.id));
      const user = await tx.query.users.findFirst({ where: eq(users.id, userId), columns: { phone: true } });
      await tx
        .update(users)
        .set({ phoneVerifiedAt: now, verifiedPhone: row.phone, updatedAt: now, ...(normalizeUzPhone(user?.phone) ? {} : { phone: `+${row.phone}` }) })
        .where(eq(users.id, userId));
      await audit(tx, userId, 'user.phone_verified', 'user', userId, { phone: maskPhone(row.phone) });
      return { ok: true as const };
    })
    .then((res) => {
      if (!res.ok) throw badRequest(res.left > 0 ? `Kod noto‘g‘ri. Yana ${res.left} ta urinish qoldi.` : 'Kod noto‘g‘ri. Urinishlar tugadi — yangi kod oling.', 'invalid_code');
      return { verified: true };
    });
}

/**
 * The director takes verification back (lost phone, wrong person): the SMS verification and the linked
 * Telegram account both end; the person verifies again by SMS or through the account bot.
 */
export async function revokeVerification(adminId: string, userId: string) {
  await db.transaction(async (tx) => {
    const res = await tx.update(users).set({ phoneVerifiedAt: null, verifiedPhone: null, updatedAt: new Date() }).where(eq(users.id, userId)).returning({ id: users.id });
    if (res.length === 0) throw notFound('Foydalanuvchi topilmadi');
    const identity = await tx.query.telegramIdentities.findFirst({ where: eq(telegramIdentities.userId, userId) });
    if (identity) await removeIdentity(tx, userId, identity.telegramUserId);
    await tx
      .update(phoneVerifications)
      .set({ consumedAt: new Date() })
      .where(and(eq(phoneVerifications.userId, userId), isNull(phoneVerifications.consumedAt)));
    await audit(tx, adminId, 'user.verification_revoked', 'user', userId);
  });
}
