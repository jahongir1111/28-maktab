/**
 * Linking a person's own Telegram account to their 28-Global maktab account through the account bot
 * (TELEGRAM_BOT_TOKEN, @user28_cod_bot). Ownership is proved both ways:
 *
 *  1. The signed-in page starts the attempt and gets a one-time deep link (15 minutes; only the hash of
 *     its token is kept). Whoever opens it in Telegram claims the attempt with their Telegram ID.
 *  2. The bot asks for the account's login or its registered phone — never a password — and checks it
 *     against the account that started the attempt (5 tries).
 *  3. Only then the bot gives a 6-digit code (crypto random, 5 minutes, 5 tries, one use; only a salted
 *     hash is kept and it is never logged), which has to be typed back on that signed-in page.
 *
 * Then the Telegram ID — never the username — is bound to the account (telegram_identities): one
 * Telegram account per platform account and the other way round. A linked account counts as verified
 * (like the SMS code). Unlinking and switching to another Telegram account ask for the password again.
 */
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, gt, inArray, ne, sql } from 'drizzle-orm';
import { asPlatform, db, withSchool, type Tx } from '../db/index.js';
import { isSchoolRole, schools, telegramAccounts, telegramBotProfiles, telegramIdentities, telegramOutbox, telegramVerifications, users } from '../db/schema.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { randomToken, sha256 } from '../lib/codes.js';
import { verifyPassword } from '../lib/password.js';
import { normalizeUzPhone } from '../lib/phone.js';
import { audit } from './audit.js';

export const VERIFY_WINDOW_MS = 15 * 60_000;
export const VERIFY_CODE_TTL_MS = 5 * 60_000;
export const VERIFY_MAX_IDENTIFY_ATTEMPTS = 5;
export const VERIFY_MAX_CODE_ATTEMPTS = 5;
export const VERIFY_MAX_CODES = 3;
/** Deep link payload prefix: «/start v_<token>» (Telegram allows 64 characters). */
export const VERIFY_START_PREFIX = 'v_';

const OPEN = ['started', 'identify', 'code_sent'] as const;
const hashCode = (verificationId: string, code: string) => createHash('sha256').update(`tgv:${verificationId}:${code}`).digest('hex');
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const digits = (v: string) => v.replace(/\D/g, '');

export type BotPurpose = 'account' | 'premium';

/** The bot process records the usernames of the two purpose bots after getMe (never their tokens). */
export async function saveBotProfile(purpose: BotPurpose, username: string | null): Promise<void> {
  await db
    .insert(telegramBotProfiles)
    .values({ purpose, username, updatedAt: new Date() })
    .onConflictDoUpdate({ target: telegramBotProfiles.purpose, set: { username, updatedAt: new Date() } });
}

export async function botUsername(purpose: BotPurpose): Promise<string | null> {
  const row = await db.query.telegramBotProfiles.findFirst({ where: eq(telegramBotProfiles.purpose, purpose) });
  return row?.username ?? null;
}

/** Queue a message for one of the purpose bots; the same dedupe key is sent at most once. */
export async function queueBotMessage(tx: Tx, bot: BotPurpose, chatId: number, text: string, opts: { dedupeKey?: string; replyMarkup?: Record<string, unknown> } = {}) {
  await tx
    .insert(telegramOutbox)
    .values({ bot, chatId, text, dedupeKey: opts.dedupeKey ?? null, replyMarkup: opts.replyMarkup ?? null })
    .onConflictDoNothing();
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------------------------------------------------------------- site side

export async function telegramIdentityStatus(userId: string, now = new Date()) {
  const [identity, pending, username] = await Promise.all([
    db.query.telegramIdentities.findFirst({ where: eq(telegramIdentities.userId, userId) }),
    db.query.telegramVerifications.findFirst({
      where: and(eq(telegramVerifications.userId, userId), inArray(telegramVerifications.status, [...OPEN]), gt(telegramVerifications.expiresAt, now)),
      orderBy: desc(telegramVerifications.createdAt),
    }),
    botUsername('account'),
  ]);
  return {
    linked: Boolean(identity),
    telegramUsername: identity?.telegramUsername ?? null,
    telegramUserId: identity?.telegramUserId ?? null,
    verifiedAt: identity?.verifiedAt.toISOString() ?? null,
    botUsername: username,
    pending: pending
      ? {
          status: pending.status,
          expiresAt: pending.expiresAt.toISOString(),
          codeExpiresAt: pending.status === 'code_sent' ? (pending.codeExpiresAt?.toISOString() ?? null) : null,
          codeAttemptsLeft: VERIFY_MAX_CODE_ATTEMPTS - pending.codeAttempts,
          telegramUsername: pending.telegramUsername,
        }
      : null,
  };
}

async function checkPassword(userId: string, password: string | undefined) {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { passwordHash: true } });
  if (!user) throw notFound('Foydalanuvchi topilmadi');
  if (!password) throw new AppError(403, 'password_required', 'Davom etish uchun parolingizni kiriting');
  if (!(await verifyPassword(password, user.passwordHash))) throw new AppError(403, 'wrong_password', 'Parol noto‘g‘ri');
}

/**
 * Start (or restart) linking. Switching an already linked account to another Telegram account asks for
 * the password again. Returns the deep link payload once — only its hash is stored.
 */
export async function startTelegramVerification(userId: string, opts: { password?: string } = {}) {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { id: true, isActive: true, role: true } });
  if (!user?.isActive) throw forbidden('Hisob faol emas');
  const linked = await db.query.telegramIdentities.findFirst({ where: eq(telegramIdentities.userId, userId), columns: { userId: true } });
  if (linked) await checkPassword(userId, opts.password);
  const token = randomToken(24); // 32 URL-safe characters: «v_» + token fits /start's 64 characters
  const expiresAt = new Date(Date.now() + VERIFY_WINDOW_MS);
  await db.transaction(async (tx) => {
    await tx
      .update(telegramVerifications)
      .set({ status: 'cancelled', completedAt: new Date(), codeHash: null })
      .where(and(eq(telegramVerifications.userId, userId), inArray(telegramVerifications.status, [...OPEN])));
    await tx.insert(telegramVerifications).values({ userId, startTokenHash: sha256(token), expiresAt });
    await audit(tx, userId, 'telegram.verify_start', 'user', userId, { relink: Boolean(linked) });
  });
  const username = await botUsername('account');
  const payload = `${VERIFY_START_PREFIX}${token}`;
  return { payload, expiresAt: expiresAt.toISOString(), botUsername: username, deepLink: username ? `https://t.me/${username}?start=${payload}` : null };
}

export async function cancelTelegramVerification(userId: string) {
  await db.transaction(async (tx) => {
    const rows = await tx
      .update(telegramVerifications)
      .set({ status: 'cancelled', completedAt: new Date(), codeHash: null })
      .where(and(eq(telegramVerifications.userId, userId), inArray(telegramVerifications.status, [...OPEN])))
      .returning({ id: telegramVerifications.id });
    if (rows.length) await audit(tx, userId, 'telegram.verify_cancel', 'user', userId);
  });
}

/** The code from the bot, typed on the signed-in page: binds the Telegram ID to this account. */
export async function confirmTelegramVerification(userId: string, rawCode: string) {
  const code = digits(rawCode ?? '');
  if (code.length !== 6) throw badRequest('Kod 6 ta raqamdan iborat', 'invalid_code');
  const now = new Date();
  const outcome = await db.transaction(async (tx) => {
    const [v] = await tx
      .select()
      .from(telegramVerifications)
      .where(and(eq(telegramVerifications.userId, userId), inArray(telegramVerifications.status, [...OPEN])))
      .orderBy(desc(telegramVerifications.createdAt))
      .limit(1)
      .for('update');
    if (!v || v.status !== 'code_sent' || !v.codeHash || !v.codeExpiresAt || v.telegramUserId == null || v.chatId == null) {
      return { error: badRequest('Faol kod yo‘q: avval botda login yoki telefon raqamingizni yuboring va kod oling', 'no_code') };
    }
    if (v.expiresAt <= now) {
      await tx.update(telegramVerifications).set({ status: 'expired', completedAt: now, codeHash: null }).where(eq(telegramVerifications.id, v.id));
      return { error: badRequest('Tasdiqlash muddati tugadi — «Telegram akkauntini bog‘lash» ni qaytadan bosing', 'expired') };
    }
    if (v.codeExpiresAt <= now) return { error: badRequest('Kodning muddati tugagan — botdan yangi kod oling', 'code_expired') };
    if (!sameHash(hashCode(v.id, code), v.codeHash)) {
      const attempts = v.codeAttempts + 1;
      const locked = attempts >= VERIFY_MAX_CODE_ATTEMPTS;
      await tx
        .update(telegramVerifications)
        .set({ codeAttempts: attempts, ...(locked ? { status: 'locked' as const, completedAt: now, codeHash: null } : {}) })
        .where(eq(telegramVerifications.id, v.id));
      await audit(tx, userId, locked ? 'telegram.verify_locked' : 'telegram.verify_code_failed', 'user', userId, { attempts });
      return {
        error: locked
          ? new AppError(429, 'too_many_attempts', 'Kod ko‘p marta noto‘g‘ri kiritildi. Tasdiqlashni qaytadan boshlang.')
          : badRequest(`Kod noto‘g‘ri. Yana ${VERIFY_MAX_CODE_ATTEMPTS - attempts} ta urinish qoldi.`, 'wrong_code'),
      };
    }
    const tgId = v.telegramUserId;
    // A Telegram account proves one platform account — in any school (platform mode).
    const other = await asPlatform(() => db.query.telegramIdentities.findFirst({ where: and(eq(telegramIdentities.telegramUserId, tgId), ne(telegramIdentities.userId, userId)) }));
    if (other) {
      await tx.update(telegramVerifications).set({ status: 'cancelled', completedAt: now, codeHash: null }).where(eq(telegramVerifications.id, v.id));
      return { error: conflict('Bu Telegram akkaunti boshqa 28-Global maktab akkauntiga ulangan. Avval o‘sha akkauntdan uzing.', 'telegram_taken') };
    }
    const user = await tx.query.users.findFirst({ where: eq(users.id, userId), columns: { id: true, role: true, fullName: true, isActive: true } });
    if (!user?.isActive) return { error: forbidden('Hisob faol emas') };
    const previous = await tx.query.telegramIdentities.findFirst({ where: eq(telegramIdentities.userId, userId) });
    await tx
      .insert(telegramIdentities)
      .values({ userId, telegramUserId: tgId, chatId: v.chatId, telegramUsername: v.telegramUsername, verifiedAt: now })
      .onConflictDoUpdate({ target: telegramIdentities.userId, set: { telegramUserId: tgId, chatId: v.chatId, telegramUsername: v.telegramUsername, verifiedAt: now } });
    await tx.update(users).set({ telegramVerifiedAt: now, updatedAt: now }).where(eq(users.id, userId));
    // The school bots reach this person on this Telegram account too (one bot for every role).
    if (isSchoolRole(user.role)) {
      if (previous && previous.telegramUserId !== tgId) {
        await tx.delete(telegramAccounts).where(and(eq(telegramAccounts.userId, userId), eq(telegramAccounts.telegramUserId, previous.telegramUserId)));
      }
      await tx.delete(telegramAccounts).where(and(eq(telegramAccounts.bot, user.role), eq(telegramAccounts.telegramUserId, tgId), ne(telegramAccounts.userId, userId)));
      // The same role's link of this Telegram account in another school moves here too (one per bot on the platform).
      await asPlatform(() => db.delete(telegramAccounts).where(and(eq(telegramAccounts.bot, user.role), eq(telegramAccounts.telegramUserId, tgId), ne(telegramAccounts.userId, userId))));
      await tx
        .insert(telegramAccounts)
        .values({ userId, bot: user.role, telegramUserId: tgId, chatId: v.chatId })
        .onConflictDoUpdate({ target: [telegramAccounts.userId, telegramAccounts.bot], set: { telegramUserId: tgId, chatId: v.chatId, linkedAt: now } });
    }
    await tx.update(telegramVerifications).set({ status: 'linked', completedAt: now, codeHash: null }).where(eq(telegramVerifications.id, v.id));
    await audit(tx, userId, 'telegram.verify_linked', 'user', userId, { telegramUserId: tgId, relinked: Boolean(previous && previous.telegramUserId !== tgId) });
    await queueBotMessage(
      tx,
      'account',
      v.chatId,
      `✅ <b>Tasdiqlash muvaffaqiyatli yakunlandi.</b>\nTelegram akkauntingiz 28-Global maktab akkauntiga ulandi: <b>${esc(user.fullName)}</b>.\n\nBildirishnomalar shu yerga keladi. Premium — @super_adminuz_bot orqali.`,
      { dedupeKey: `verify-linked:${v.id}` },
    );
    if (previous && previous.chatId !== v.chatId) {
      await queueBotMessage(tx, 'account', previous.chatId, 'ℹ️ 28-Global maktab akkauntingiz boshqa Telegram akkauntiga o‘tkazildi. Bu siz bo‘lmasangiz, maktab administratoriga murojaat qiling.', {
        dedupeKey: `verify-moved:${v.id}`,
      });
    }
    return { linked: { telegramUsername: v.telegramUsername, telegramUserId: tgId, verifiedAt: now.toISOString() } };
  });
  if ('error' in outcome) throw outcome.error;
  return outcome.linked;
}

/** Unlink — the password is asked again. The account stays verified only if its phone is. */
export async function unlinkTelegramIdentity(userId: string, password: string | undefined) {
  await checkPassword(userId, password);
  await db.transaction(async (tx) => {
    const identity = await tx.query.telegramIdentities.findFirst({ where: eq(telegramIdentities.userId, userId) });
    if (!identity) throw badRequest('Telegram akkaunti ulanmagan', 'not_linked');
    await removeIdentity(tx, userId, identity.telegramUserId);
    await audit(tx, userId, 'telegram.unlink', 'user', userId, { telegramUserId: identity.telegramUserId });
    await queueBotMessage(tx, 'account', identity.chatId, 'ℹ️ Telegram akkauntingiz 28-Global maktab akkauntidan uzildi.', { dedupeKey: `verify-unlinked:${userId}:${Date.now()}` });
  });
}

/** Also used when the director revokes an account's verification. */
export async function removeIdentity(tx: Tx, userId: string, telegramUserId: number) {
  await tx.delete(telegramIdentities).where(eq(telegramIdentities.userId, userId));
  await tx.delete(telegramAccounts).where(and(eq(telegramAccounts.userId, userId), eq(telegramAccounts.telegramUserId, telegramUserId)));
  await tx.update(users).set({ telegramVerifiedAt: null, updatedAt: new Date() }).where(eq(users.id, userId));
  await tx
    .update(telegramVerifications)
    .set({ status: 'cancelled', completedAt: new Date(), codeHash: null })
    .where(and(eq(telegramVerifications.userId, userId), inArray(telegramVerifications.status, [...OPEN])));
}

// ---------------------------------------------------------------- bot side

export type TelegramSender = { id: number; chatId: number; username?: string | null };
export type ClaimResult = { ok: true; status: 'identify' | 'code_sent' } | { ok: false; reason: 'invalid' | 'expired' | 'used' | 'other_telegram' | 'telegram_taken' };

/** «/start v_<token>»: the Telegram account that opened the deep link claims the attempt. */
export async function claimTelegramVerification(token: string, from: TelegramSender): Promise<ClaimResult> {
  if (!/^[A-Za-z0-9_-]{16,60}$/.test(token)) return { ok: false, reason: 'invalid' };
  // The attempt's school (platform mode), then everything in that school.
  const found = await asPlatform(() => db.query.telegramVerifications.findFirst({ where: eq(telegramVerifications.startTokenHash, sha256(token)), columns: { schoolId: true } }));
  if (!found) return { ok: false, reason: 'invalid' };
  return withSchool(found.schoolId, () => claim(token, from));
}

async function claim(token: string, from: TelegramSender): Promise<ClaimResult> {
  const now = new Date();
  return db.transaction(async (tx): Promise<ClaimResult> => {
    const [v] = await tx
      .select()
      .from(telegramVerifications)
      .where(eq(telegramVerifications.startTokenHash, sha256(token)))
      .for('update');
    if (!v) return { ok: false, reason: 'invalid' };
    if (v.telegramUserId != null && v.telegramUserId !== from.id) return { ok: false, reason: 'other_telegram' };
    if (!(OPEN as readonly string[]).includes(v.status)) return { ok: false, reason: v.status === 'linked' ? 'used' : 'expired' };
    if (v.expiresAt <= now) {
      await tx.update(telegramVerifications).set({ status: 'expired', completedAt: now, codeHash: null }).where(eq(telegramVerifications.id, v.id));
      return { ok: false, reason: 'expired' };
    }
    // Opening the same link again is fine: the attempt simply continues.
    if (v.status !== 'started') return { ok: true, status: v.status === 'code_sent' ? 'code_sent' : 'identify' };
    const taken = await asPlatform(() => db.query.telegramIdentities.findFirst({ where: and(eq(telegramIdentities.telegramUserId, from.id), ne(telegramIdentities.userId, v.userId)) }));
    if (taken) {
      await audit(tx, null, 'telegram.verify_taken', 'user', v.userId, { telegramUserId: from.id });
      return { ok: false, reason: 'telegram_taken' };
    }
    // One open attempt per Telegram account (in any school): an older one it claimed ends here.
    await asPlatform(() =>
      db
        .update(telegramVerifications)
        .set({ status: 'cancelled', completedAt: now, codeHash: null })
        .where(and(eq(telegramVerifications.telegramUserId, from.id), inArray(telegramVerifications.status, [...OPEN]), ne(telegramVerifications.id, v.id))),
    );
    await tx
      .update(telegramVerifications)
      .set({ status: 'identify', telegramUserId: from.id, chatId: from.chatId, telegramUsername: from.username ?? null })
      .where(eq(telegramVerifications.id, v.id));
    await audit(tx, null, 'telegram.verify_claim', 'user', v.userId, { telegramUserId: from.id });
    return { ok: true, status: 'identify' };
  });
}

/** The open attempt this Telegram account is in (for the bot to route its messages), if any. */
export async function activeVerificationFor(telegramUserId: number, now = new Date()) {
  const v = await asPlatform(() =>
    db.query.telegramVerifications.findFirst({
      where: and(eq(telegramVerifications.telegramUserId, telegramUserId), inArray(telegramVerifications.status, ['identify', 'code_sent']), gt(telegramVerifications.expiresAt, now)),
      orderBy: desc(telegramVerifications.createdAt),
      columns: { id: true, status: true, codeExpiresAt: true, codesIssued: true, expiresAt: true, schoolId: true },
    }),
  );
  return v ?? null;
}

export type IdentifyInput = { kind: 'login' | 'phone'; value: string } | { kind: 'contact'; phone: string; contactUserId: number | undefined };
export type IdentifyResult =
  | { ok: true; code: string; codeExpiresAt: string; firstName: string }
  | { ok: false; reason: 'none' | 'not_found' | 'mismatch' | 'not_own_contact' | 'locked' | 'limit'; attemptsLeft?: number };

/** Does any active account use this login / phone (for a clear «not found»)? */
async function accountExists(input: IdentifyInput, tx: Tx): Promise<boolean> {
  if (input.kind === 'login') {
    const row = await tx.query.users.findFirst({ where: eq(users.login, input.value.trim().toLowerCase()), columns: { id: true } });
    return Boolean(row);
  }
  const phone = normalizeUzPhone(input.kind === 'contact' ? input.phone : input.value);
  if (!phone) return false;
  const tail = phone.slice(-9);
  const [row] = await tx
    .select({ id: users.id })
    .from(users)
    .where(sql`right(regexp_replace(coalesce(${users.phone}, ''), '[^0-9]', '', 'g'), 9) = ${tail} or right(coalesce(${users.verifiedPhone}, ''), 9) = ${tail}`)
    .limit(1);
  return Boolean(row);
}

/**
 * The login or registered phone the person sent to the bot. Only when it is the account that started
 * the attempt the 6-digit code is made (and returned to the bot to send — it is never stored in clear).
 */
export async function identifyForVerification(telegramUserId: number, input: IdentifyInput): Promise<IdentifyResult> {
  const open = await activeVerificationFor(telegramUserId);
  if (!open) return { ok: false, reason: 'none' };
  return withSchool(open.schoolId, () => identify(telegramUserId, input));
}

async function identify(telegramUserId: number, input: IdentifyInput): Promise<IdentifyResult> {
  const now = new Date();
  return db.transaction(async (tx): Promise<IdentifyResult> => {
    const [v] = await tx
      .select()
      .from(telegramVerifications)
      .where(and(eq(telegramVerifications.telegramUserId, telegramUserId), inArray(telegramVerifications.status, ['identify', 'code_sent']), gt(telegramVerifications.expiresAt, now)))
      .orderBy(desc(telegramVerifications.createdAt))
      .limit(1)
      .for('update');
    if (!v) return { ok: false, reason: 'none' };
    const user = await tx.query.users.findFirst({ where: eq(users.id, v.userId), columns: { login: true, phone: true, verifiedPhone: true, fullName: true, isActive: true } });
    if (!user?.isActive) return { ok: false, reason: 'none' };
    if (input.kind === 'contact' && input.contactUserId !== telegramUserId) return { ok: false, reason: 'not_own_contact' };

    let matches = false;
    if (input.kind === 'login') matches = input.value.trim().toLowerCase() === user.login;
    else {
      const phone = normalizeUzPhone(input.kind === 'contact' ? input.phone : input.value);
      matches = Boolean(phone && (phone === normalizeUzPhone(user.phone) || phone === user.verifiedPhone));
    }
    if (!matches) {
      const attempts = v.identifyAttempts + 1;
      const locked = attempts >= VERIFY_MAX_IDENTIFY_ATTEMPTS;
      const reason = (await accountExists(input, tx)) ? 'mismatch' : 'not_found';
      await tx
        .update(telegramVerifications)
        .set({ identifyAttempts: attempts, ...(locked ? { status: 'locked' as const, completedAt: now, codeHash: null } : {}) })
        .where(eq(telegramVerifications.id, v.id));
      await audit(tx, null, locked ? 'telegram.verify_locked' : 'telegram.verify_identify_failed', 'user', v.userId, { telegramUserId, reason, kind: input.kind, attempts });
      return locked ? { ok: false, reason: 'locked' } : { ok: false, reason, attemptsLeft: VERIFY_MAX_IDENTIFY_ATTEMPTS - attempts };
    }
    if (v.codesIssued >= VERIFY_MAX_CODES) return { ok: false, reason: 'limit' };
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const codeExpiresAt = new Date(Math.min(now.getTime() + VERIFY_CODE_TTL_MS, v.expiresAt.getTime()));
    await tx
      .update(telegramVerifications)
      .set({ status: 'code_sent', codeHash: hashCode(v.id, code), codeExpiresAt, codeAttempts: 0, codesIssued: v.codesIssued + 1 })
      .where(eq(telegramVerifications.id, v.id));
    await audit(tx, null, 'telegram.verify_code_issued', 'user', v.userId, { telegramUserId, kind: input.kind, n: v.codesIssued + 1 });
    return { ok: true, code, codeExpiresAt: codeExpiresAt.toISOString(), firstName: user.fullName.split(/\s+/)[1] ?? user.fullName };
  });
}

/** The person cancels the attempt in the bot. */
export async function cancelVerificationFromBot(telegramUserId: number): Promise<boolean> {
  const rows = await asPlatform(() =>
    db
      .update(telegramVerifications)
      .set({ status: 'cancelled', completedAt: new Date(), codeHash: null })
      .where(and(eq(telegramVerifications.telegramUserId, telegramUserId), inArray(telegramVerifications.status, [...OPEN])))
      .returning({ id: telegramVerifications.id }),
  );
  return rows.length > 0;
}

/** The platform account behind a Telegram account — only a link proved through the account bot counts. */
export async function verifiedUserByTelegram(telegramUserId: number) {
  // Any school (platform mode); callers work in the returned school.
  const [row] = await asPlatform(() =>
    db
      .select({ id: users.id, role: users.role, fullName: users.fullName, isActive: users.isActive, chatId: telegramIdentities.chatId, schoolId: users.schoolId, schoolStatus: schools.status })
      .from(telegramIdentities)
      .innerJoin(users, eq(users.id, telegramIdentities.userId))
      .leftJoin(schools, eq(schools.id, users.schoolId))
      .where(eq(telegramIdentities.telegramUserId, telegramUserId))
      .limit(1),
  );
  return row?.isActive ? row : null;
}
