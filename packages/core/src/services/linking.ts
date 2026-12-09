/**
 * Two verification flows:
 *  1. Parent ⇄ child: the school issues a one-time code for a student (handed to the family in person).
 *     A parent account redeems it. A typed student ID alone is never enough.
 *  2. Web account ⇄ Telegram: a signed-in user generates a short-lived code and opens the role bot
 *     with /start <code>. The bot only accepts codes belonging to a user of its own role.
 */
import { and, asc, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { asPlatform, db } from '../db/index.js';
import {
  isSchoolRole,
  classes,
  parentLinkCodes,
  parentLinks,
  schools,
  studentProfiles,
  telegramAccounts,
  telegramLinkCodes,
  users,
  type Role,
  type SchoolStatus,
  type UserRole,
} from '../db/schema.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { humanCode, normalizeCode, randomToken, sha256 } from '../lib/codes.js';
import { AppError } from '../lib/errors.js';
import { FailureThrottle } from '../lib/throttle.js';
import { audit, auditFor } from './audit.js';
import { requireVerified } from './verification.js';
import { endConsentsForLink, purgeIfNobody } from './location.js';

const PARENT_CODE_TTL_DAYS = 14;
const TELEGRAM_CODE_TTL_MIN = 15;

// ---------------- Parent ⇄ child ----------------
export async function issueParentCode(adminId: string, studentId: string) {
  const student = await db.query.users.findFirst({ where: eq(users.id, studentId), columns: { role: true, fullName: true } });
  if (!student || student.role !== 'student') throw notFound('O‘quvchi topilmadi');
  const code = humanCode(3, 4); // ~60 bits
  const expiresAt = new Date(Date.now() + PARENT_CODE_TTL_DAYS * 86_400_000);
  await db.transaction(async (tx) => {
    // Only one active code per student — issuing a new one invalidates older unused codes.
    await tx
      .update(parentLinkCodes)
      .set({ expiresAt: new Date() })
      .where(and(eq(parentLinkCodes.studentId, studentId), isNull(parentLinkCodes.usedAt), gt(parentLinkCodes.expiresAt, new Date())));
    await tx.insert(parentLinkCodes).values({ studentId, codeHash: sha256(normalizeCode(code)), expiresAt, createdBy: adminId });
    await audit(tx, adminId, 'parent_code.issue', 'user', studentId);
  });
  return { code, expiresAt, studentName: student.fullName };
}

export async function redeemParentCode(parentId: string, rawCode: string) {
  // A parent links only a verified account, and only from a verified account (SMS code).
  await requireVerified(parentId, 'Farzandni ulash');
  const normalized = normalizeCode(rawCode);
  if (normalized.length < 8 || normalized.length > 16) throw badRequest('Kod noto‘g‘ri');
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(parentLinkCodes)
      .where(eq(parentLinkCodes.codeHash, sha256(normalized)))
      .for('update');
    if (!row || row.usedAt || row.expiresAt <= new Date()) throw badRequest('Kod noto‘g‘ri yoki muddati o‘tgan', 'invalid_code');
    const student = await tx.query.users.findFirst({ where: eq(users.id, row.studentId), columns: { phoneVerifiedAt: true, telegramVerifiedAt: true } });
    if (!student?.phoneVerifiedAt && !student?.telegramVerifiedAt) {
      // The code stays valid: it can be used once the child's account is verified.
      throw new AppError(
        403,
        'child_not_verified',
        'Farzandingizning akkaunti hali tasdiqlanmagan. U saytda yoki ilovada Profil → «Telegram akkauntini bog‘lash» yoki «Akkauntni tasdiqlash» (SMS kod) orqali tasdiqlasin, so‘ng shu kodni qayta kiriting.',
      );
    }
    const existing = await tx.query.parentLinks.findFirst({ where: and(eq(parentLinks.parentId, parentId), eq(parentLinks.studentId, row.studentId)) });
    if (existing) throw conflict('Bu farzand allaqachon bog‘langan');
    await tx.insert(parentLinks).values({ parentId, studentId: row.studentId });
    await tx.update(parentLinkCodes).set({ usedAt: new Date(), usedBy: parentId }).where(eq(parentLinkCodes.id, row.id));
    await audit(tx, parentId, 'parent_link.create', 'user', row.studentId);
    const [child] = await tx.select({ id: users.id, fullName: users.fullName }).from(users).where(eq(users.id, row.studentId));
    return child!;
  });
}

// 5 wrong parent codes per account per hour, shared by web and Telegram.
const parentCodeThrottle = new FailureThrottle(5, 60 * 60_000);

/** Same as redeemParentCode but locks an account after repeated wrong codes. Used by web and bot. */
export async function redeemParentCodeThrottled(parentId: string, rawCode: string) {
  const wait = parentCodeThrottle.retryAfter(parentId);
  if (wait > 0) throw new AppError(429, 'rate_limited', `Juda ko‘p noto‘g‘ri kod. ${Math.ceil(wait / 60_000)} daqiqadan so‘ng qayta urinib ko‘ring.`);
  try {
    return await redeemParentCode(parentId, rawCode);
  } catch (err) {
    if (err instanceof AppError && (err.code === 'invalid_code' || err.code === 'bad_request')) parentCodeThrottle.fail(parentId);
    throw err;
  }
}

export async function childrenOf(parentId: string) {
  return db
    .select({ id: users.id, fullName: users.fullName, classId: studentProfiles.classId, className: classes.name })
    .from(parentLinks)
    .innerJoin(users, eq(users.id, parentLinks.studentId))
    .leftJoin(studentProfiles, eq(studentProfiles.userId, users.id))
    .leftJoin(classes, eq(classes.id, studentProfiles.classId))
    .where(eq(parentLinks.parentId, parentId))
    .orderBy(asc(users.fullName));
}

export async function parentsOf(studentId: string) {
  return db
    .select({ id: users.id, fullName: users.fullName, phone: users.phone, linkedAt: parentLinks.createdAt })
    .from(parentLinks)
    .innerJoin(users, eq(users.id, parentLinks.parentId))
    .where(eq(parentLinks.studentId, studentId));
}

export async function unlinkParent(adminId: string, parentId: string, studentId: string) {
  await db.transaction(async (tx) => {
    const res = await tx
      .delete(parentLinks)
      .where(and(eq(parentLinks.parentId, parentId), eq(parentLinks.studentId, studentId)))
      .returning();
    if (res.length === 0) throw notFound('Bog‘lanish topilmadi');
    // Without the link the parent may no longer see the child's location either.
    await endConsentsForLink(tx, parentId, studentId, adminId);
    await audit(tx, adminId, 'parent_link.delete', 'user', studentId, { parentId });
  });
  await purgeIfNobody(studentId);
}

// ---------------- Web account ⇄ Telegram ----------------
export async function issueTelegramCode(userId: string, role: UserRole) {
  const code = randomToken(12); // URL-safe, fits Telegram's 64-char /start payload limit
  await db.transaction(async (tx) => {
    await tx.delete(telegramLinkCodes).where(eq(telegramLinkCodes.userId, userId));
    // In the user's school (the owner's: in none) — never the school of whoever runs this.
    await tx.insert(telegramLinkCodes).values({
      schoolId: sql<string | null>`(select u.school_id from users u where u.id = ${userId})`,
      codeHash: sha256(code),
      userId,
      bot: role,
      expiresAt: new Date(Date.now() + TELEGRAM_CODE_TTL_MIN * 60_000),
    });
  });
  return { code, expiresInMinutes: TELEGRAM_CODE_TTL_MIN };
}

/**
 * Called by a role bot when it receives /start <code>. Platform mode: the sender's school is not known
 * until the code is found; the link is written in the account's school (the owner's: in none).
 */
export async function redeemTelegramCode(bot: UserRole, code: string, telegramUserId: number, chatId: number) {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(code)) throw badRequest('Kod noto‘g‘ri');
  return asPlatform(() => redeem(bot, code, telegramUserId, chatId));
}

async function redeem(bot: UserRole, code: string, telegramUserId: number, chatId: number) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(telegramLinkCodes)
      .where(eq(telegramLinkCodes.codeHash, sha256(code)))
      .for('update');
    if (!row || row.usedAt || row.expiresAt <= new Date()) throw badRequest('Kod noto‘g‘ri yoki muddati o‘tgan', 'invalid_code');
    if (row.bot !== bot) throw forbidden('Bu kod boshqa bot uchun berilgan');
    const user = await tx.query.users.findFirst({ where: eq(users.id, row.userId) });
    if (!user || !user.isActive || user.role !== bot) throw forbidden('Hisob faol emas yoki bu botga mos emas');

    // One Telegram identity per bot on the whole platform; re-linking moves it to this user.
    await tx.delete(telegramAccounts).where(and(eq(telegramAccounts.bot, bot), eq(telegramAccounts.telegramUserId, telegramUserId)));
    await tx
      .insert(telegramAccounts)
      .values({ schoolId: user.schoolId, userId: user.id, bot, telegramUserId, chatId })
      .onConflictDoUpdate({ target: [telegramAccounts.userId, telegramAccounts.bot], set: { telegramUserId, chatId, linkedAt: new Date() } });
    await tx.update(telegramLinkCodes).set({ usedAt: new Date() }).where(eq(telegramLinkCodes.codeHash, row.codeHash));
    await auditFor(tx, user.schoolId, user.id, 'telegram.link', 'user', user.id, { bot });
    return { userId: user.id, fullName: user.fullName, role: user.role, schoolId: user.schoolId };
  });
}

export async function telegramStatus(userId: string) {
  return db.select({ bot: telegramAccounts.bot, linkedAt: telegramAccounts.linkedAt }).from(telegramAccounts).where(eq(telegramAccounts.userId, userId));
}

export async function unlinkTelegram(userId: string, bot: UserRole) {
  await db.transaction(async (tx) => {
    await tx.delete(telegramAccounts).where(and(eq(telegramAccounts.userId, userId), eq(telegramAccounts.bot, bot)));
    await audit(tx, userId, 'telegram.unlink', 'user', userId, { bot });
  });
}

export type TelegramUser<B extends UserRole> = {
  id: string;
  role: B;
  fullName: string;
  isActive: boolean;
  schoolId: string | null;
  schoolStatus: SchoolStatus | null;
  /** The interface language the person chose (lib/languages.ts); null — O‘zbekcha (lotin). */
  language: string | null;
};

/**
 * Resolve the user behind a Telegram sender for a given bot — across all schools (platform mode), with
 * the user's school and its status: the bot then works in that school, or refuses a school that is not active.
 */
export async function userForTelegram<B extends UserRole>(bot: B, telegramUserId: number): Promise<TelegramUser<B> | null> {
  const rows = await asPlatform(() =>
    db
      .select({ id: users.id, role: users.role, fullName: users.fullName, isActive: users.isActive, schoolId: users.schoolId, schoolStatus: schools.status, language: users.language })
      .from(telegramAccounts)
      .innerJoin(users, eq(users.id, telegramAccounts.userId))
      .leftJoin(schools, eq(schools.id, users.schoolId))
      .where(and(eq(telegramAccounts.bot, bot), eq(telegramAccounts.telegramUserId, telegramUserId)))
      .limit(1),
  );
  const u = rows[0];
  if (!u || !u.isActive || u.role !== bot) return null;
  return { ...u, role: bot };
}

/**
 * One bot for every role (TELEGRAM_BOT_TOKEN): the role whose link code this is, when the code is
 * valid — so `/start <code>` goes to the right role's menu. Null for unknown, used or expired codes.
 */
export async function telegramCodeRole(code: string): Promise<Role | null> {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(code)) return null;
  const row = await asPlatform(() =>
    db.query.telegramLinkCodes.findFirst({
      where: and(eq(telegramLinkCodes.codeHash, sha256(code)), isNull(telegramLinkCodes.usedAt), gt(telegramLinkCodes.expiresAt, new Date())),
      columns: { bot: true },
    }),
  );
  // The platform owner's code is for the platform bot only, never a school role bot.
  return row && isSchoolRole(row.bot) ? row.bot : null;
}

/** One bot for every role: the roles a Telegram user has linked (most recent first), among `roles`. */
export async function telegramRolesOf(telegramUserId: number, roles: readonly Role[]): Promise<Role[]> {
  // The links may be in any school (platform mode); each role's bot then checks the account and its school.
  const rows = await asPlatform(() =>
    db
      .select({ bot: telegramAccounts.bot })
      .from(telegramAccounts)
      .innerJoin(users, eq(users.id, telegramAccounts.userId))
      .where(and(eq(telegramAccounts.telegramUserId, telegramUserId), eq(users.isActive, true)))
      .orderBy(desc(telegramAccounts.linkedAt)),
  );
  return rows.map((r) => r.bot).filter((r): r is Role => isSchoolRole(r) && roles.includes(r));
}
