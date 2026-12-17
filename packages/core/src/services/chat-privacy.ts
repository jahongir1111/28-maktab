/**
 * The private folder («Maxfiy papka», chat ADVANCED UPDATE). Adults — the administration, teachers and parents — keep
 * chats out of their ordinary list. Nothing on the screen shows that it exists: holding the magnifier for 3 seconds
 * opens a password window. The first time, the person makes the folder's own password (only its scrypt hash is kept);
 * afterwards the password opens the folder for a few minutes (their setting), «Yopish» closes it at once.
 *
 * Wrong passwords are counted and written to the audit log (never the password itself): after 3 the platform owner
 * gets a security alert and the person a warning (bell and Telegram — it may not have been them); every 5th in a row
 * closes the folder, each time for longer (15 min, 1 h, 6 h, 24 h). The password is a code of 4–8 digits the person
 * chooses (owner, 2026-12-17: «o‘zi kod qo‘yadi, son orqali»), asked every time the folder opens. A forgotten one is reset with a one-time code sent to the person's own Telegram, or with
 * their account password. Pupils have one too, for chats among pupils only (owner,
 * 2026-12-17); a chat where a pupil and a grown-up meet never goes into anybody's folder (chat.ts), and the platform
 * owner sees whose chats are in pupils' folders, never the words (chat-security.ts). No camera question for pupils — the folder
 * hides a chat from its owner's list only; the chat itself is not deleted and reports still reach the moderators.
 */
import { randomInt } from 'node:crypto';
import { and, desc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import { asPlatform, db } from '../db/index.js';
import { chatParticipants, chatSecurityEvents, chatUnlocks, schools, telegramIdentities, users } from '../db/schema.js';
import { sha256 } from '../lib/codes.js';
import { AppError, badRequest, forbidden } from '../lib/errors.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import type { Actor } from './access.js';
import { audit } from './audit.js';
import { createNotifications, dispatchNotifications } from './notifications.js';
import { queueBotMessage } from './telegram-identity.js';

export const PRIVACY = {
  /** The folder's code: digits only. */
  minLength: 4,
  maxLength: 8,
  /** Wrong passwords in a row before the platform owner is alerted. */
  alertAfter: 3,
  /** …and before the folder closes for a while. */
  lockAfter: 5,
  /** …for this long, longer each time while the wrong codes go on (a 4-digit code must not be guessable). */
  lockMinutes: [15, 60, 6 * 60, 24 * 60] as readonly number[],
  /** A reset code by Telegram. */
  codeMs: 5 * 60_000,
  codeTries: 5,
  /** How long an opened folder stays open (minutes) — the person's choice. */
  autoLock: [1, 5, 15, 30] as readonly number[],
  defaultAutoLockMin: 15,
};

/** Chat privacy settings: who sees «onlayn / oxirgi marta», how soon an opened private folder closes by itself. */
export type ChatSettings = { lastSeen: 'all' | 'nobody'; autoLockMin: number };

const ROLE: Record<string, string> = { admin: 'ma’muriyat', teacher: 'o‘qituvchi', parent: 'ota-ona', student: 'o‘quvchi' };
const OBVIOUS = new Set(['2580', '0852', '1212', '1122', '112233', '121212', '123123', '1004', '6969']);
/** 1234, 6789, 8901, 9876, 3210… — every digit one up (or one down) from the one before. */
const inARow = (p: string) => [1, 9].some((step) => [...p].every((d, i) => i === 0 || Number(d) === (Number(p[i - 1]) + step) % 10));
const isAdult = (role: string) => role === 'admin' || role === 'teacher' || role === 'parent';
/** Who has a private folder: the school's grown-ups and its pupils — not the platform owner. */
const hasFolder = (role: string) => isAdult(role) || role === 'student';
const folderOnly = (actor: Actor) => {
  if (!hasFolder(actor.role)) throw forbidden('Maxfiy papka bu hisob uchun yo‘q');
};
const codeHash = (userId: string, code: string) => sha256(`chat-privacy-reset:${userId}:${code}`);
const minutes = (ms: number) => Math.max(1, Math.ceil(ms / 60_000));
/** «15 daqiqa», «6 soat» — for the messages. */
const span = (ms: number) => (minutes(ms) >= 60 ? `${Math.ceil(minutes(ms) / 60)} soat` : `${minutes(ms)} daqiqa`);
/** How long the n-th wrong code in a row closes the folder (n — a multiple of 5). */
const lockMsAt = (n: number) => PRIVACY.lockMinutes[Math.min(Math.ceil(n / PRIVACY.lockAfter), PRIVACY.lockMinutes.length) - 1]! * 60_000;

type Folder = typeof chatUnlocks.$inferSelect;

async function folderOf(userId: string): Promise<Folder | null> {
  const [r] = await db.select().from(chatUnlocks).where(eq(chatUnlocks.userId, userId)).limit(1);
  return r ?? null;
}

export async function chatSettings(userId: string): Promise<ChatSettings> {
  const [u] = await db.select({ s: users.chatSettings }).from(users).where(eq(users.id, userId)).limit(1);
  const s = u?.s ?? {};
  return {
    lastSeen: s.lastSeen === 'nobody' ? 'nobody' : 'all',
    autoLockMin: typeof s.autoLockMin === 'number' && PRIVACY.autoLock.includes(s.autoLockMin) ? s.autoLockMin : PRIVACY.defaultAutoLockMin,
  };
}

export async function updateChatSettings(actor: Actor, input: Partial<ChatSettings>): Promise<ChatSettings> {
  const next = await chatSettings(actor.id);
  if (input.lastSeen !== undefined) {
    if (input.lastSeen !== 'all' && input.lastSeen !== 'nobody') throw badRequest('Noto‘g‘ri qiymat');
    next.lastSeen = input.lastSeen;
  }
  if (input.autoLockMin !== undefined) {
    if (!PRIVACY.autoLock.includes(input.autoLockMin)) throw badRequest(`Avtomatik yopish: ${PRIVACY.autoLock.join(', ')} daqiqa`);
    next.autoLockMin = input.autoLockMin;
  }
  await db.update(users).set({ chatSettings: next, updatedAt: new Date() }).where(eq(users.id, actor.id));
  return next;
}

/** The folder as its owner sees it. A closed folder says nothing about what is inside (no count). */
export async function privacyState(actor: Actor) {
  if (!hasFolder(actor.role)) return { available: false, pupil: false, hasPassword: false, open: false, until: null, lockedUntil: null, count: null, photoQuestion: false };
  const f = await folderOf(actor.id);
  const now = Date.now();
  // Open on this device only (the sign-in session the password was typed in).
  const open = Boolean(f?.passwordHash && f.unlockedUntil && f.unlockedUntil.getTime() > now && actor.sessionId && f.unlockedSession === actor.sessionId);
  let count: number | null = null;
  if (open) {
    const [n] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(chatParticipants)
      .where(and(eq(chatParticipants.userId, actor.id), isNotNull(chatParticipants.hiddenAt), isNull(chatParticipants.leftAt)));
    count = n?.n ?? 0;
  }
  return {
    available: true,
    /** A pupil's folder: chats among pupils only, and the platform owner sees whose (said in the window). */
    pupil: actor.role === 'student',
    hasPassword: Boolean(f?.passwordHash),
    open,
    until: open ? f!.unlockedUntil : null,
    lockedUntil: f?.lockedUntil && f.lockedUntil.getTime() > now ? f.lockedUntil : null,
    count,
    // After the 3rd wrong password on this device: the open question about one photo (chat-security.ts).
    photoQuestion: Boolean(await pendingPhotoEvent(actor)),
  };
}

function newPassword(password: unknown, confirm: unknown): string {
  const p = String(password ?? '');
  if (!/^\d+$/.test(p) || p.length < PRIVACY.minLength || p.length > PRIVACY.maxLength) {
    throw badRequest(`Kod faqat raqamlardan bo‘lsin: ${PRIVACY.minLength}–${PRIVACY.maxLength} ta raqam`, 'password_invalid');
  }
  if (p !== String(confirm ?? '')) throw badRequest('Kodlar bir xil emas — qayta tering', 'password_mismatch');
  if (/^(.)\1+$/.test(p) || OBVIOUS.has(p) || inARow(p)) throw badRequest('Bu kod juda oson — boshqasini tanlang', 'password_weak');
  return p;
}

function assertNotLocked(f: Folder | null) {
  if (f?.lockedUntil && f.lockedUntil.getTime() > Date.now()) {
    throw new AppError(429, 'privacy_locked', `Juda ko‘p noto‘g‘ri urinish — ${span(f.lockedUntil.getTime() - Date.now())}dan keyin qayta urinib ko‘ring`);
  }
}

async function openUntil(userId: string): Promise<Date> {
  const { autoLockMin } = await chatSettings(userId);
  return new Date(Date.now() + autoLockMin * 60_000);
}

/** The person's own bell and Telegram: something happened to their private folder. */
async function tellOwner(userId: string, title: string, body: string) {
  const ids = await db.transaction((tx) => createNotifications(tx, [{ userId, kind: 'security', title, body, link: '/app/chat', dedupeKey: `privacy:${userId}:${Date.now()}` }]));
  dispatchNotifications(ids);
}

/** Too many wrong passwords: the platform owner's security alert (who and which school — never the password). */
async function alertPlatform(actor: Actor, text: string) {
  const [me] = await db.select({ fullName: users.fullName, role: users.role, schoolId: users.schoolId }).from(users).where(eq(users.id, actor.id)).limit(1);
  const school = me?.schoolId
    ? await asPlatform(async () => {
        const [s] = await db.select({ name: schools.name }).from(schools).where(eq(schools.id, me.schoolId!)).limit(1);
        return s?.name ?? null;
      })
    : null;
  const owners = await asPlatform(() =>
    db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'super_admin'), eq(users.isActive, true))),
  );
  if (!owners.length) return;
  const stamp = Date.now();
  const ids = await asPlatform(() =>
    db.transaction((tx) =>
      createNotifications(
        tx,
        owners.map((o) => ({
          userId: o.id,
          kind: 'security',
          title: '🔐 Xavfsizlik: maxfiy papka kodi',
          body: `${me?.fullName ?? 'Foydalanuvchi'} (${ROLE[me?.role ?? ''] ?? me?.role ?? ''}${school ? `, ${school}` : ''}): ${text}.`,
          link: '/app/security',
          dedupeKey: `privacy-owner:${actor.id}:${o.id}:${stamp}`,
        })),
      ),
    ),
  );
  dispatchNotifications(ids);
}

/** For the platform owner's «Xavfsizlik markazi» (chat-security.ts): what happened, when, on which device. */
async function securityEvent(actor: Actor, kind: 'wrong_password' | 'locked' | 'reset', attempt: number | null) {
  await db.insert(chatSecurityEvents).values({ userId: actor.id, kind, attempt, sessionId: actor.sessionId ?? null, userAgent: actor.ua ?? null, ip: actor.ip ?? null });
}

/** How long after the 3rd (or a later) wrong password that device is asked about the photo — once per series. */
export const PHOTO_QUESTION_MS = 10 * 60_000;

/**
 * The event the photo question is about, if one waits on this device: the latest attempt of this sign-in session (within
 * 10 minutes) is the 3rd wrong password or a later one, and there was no photo, «no» or reset in that time.
 */
export async function pendingPhotoEvent(actor: Actor): Promise<{ id: string } | null> {
  if (!actor.sessionId || !isAdult(actor.role)) return null;
  const recent = await db
    .select({ id: chatSecurityEvents.id, kind: chatSecurityEvents.kind, attempt: chatSecurityEvents.attempt, photo: chatSecurityEvents.photoFileId, declined: chatSecurityEvents.photoDeclinedAt })
    .from(chatSecurityEvents)
    .where(and(eq(chatSecurityEvents.userId, actor.id), eq(chatSecurityEvents.sessionId, actor.sessionId), gt(chatSecurityEvents.createdAt, new Date(Date.now() - PHOTO_QUESTION_MS))))
    .orderBy(desc(chatSecurityEvents.createdAt))
    .limit(20);
  const latest = recent[0];
  if (!latest || latest.kind === 'reset' || (latest.attempt ?? 0) < PRIVACY.alertAfter || recent.some((e) => e.photo || e.declined)) return null;
  return { id: latest.id };
}

/** A wrong password: counted and audited; after 3 — the alerts, after 5 — the folder closes for a while. */
async function wrongPassword(actor: Actor, f: Folder, kind: 'folder' | 'account'): Promise<never> {
  const n = f.failedCount + 1;
  // Every 5th wrong one in a row closes the folder, each time for longer; the count starts again only with the right code.
  const lock = n % PRIVACY.lockAfter === 0;
  const lockMs = lockMsAt(lock ? n : n + PRIVACY.lockAfter - (n % PRIVACY.lockAfter));
  const alert = n === PRIVACY.alertAfter || lock;
  const noun = kind === 'account' ? 'hisob paroli' : 'kod';
  await db
    .update(chatUnlocks)
    .set({
      failedCount: n,
      lockedUntil: lock ? new Date(Date.now() + lockMs) : null,
      // Somebody else may be at the device: an open folder closes too.
      unlockedUntil: null,
      unlockedSession: null,
      alertedAt: alert ? new Date() : f.alertedAt,
      updatedAt: new Date(),
    })
    .where(eq(chatUnlocks.userId, actor.id));
  await db.transaction((tx) => audit(tx, actor.id, 'chat.privacy.wrong_password', 'user', actor.id, { attempt: n, locked: lock, kind }));
  await securityEvent(actor, lock ? 'locked' : 'wrong_password', n);
  if (alert) {
    const what = `${kind === 'account' ? 'maxfiy papkani tiklashda hisob paroli' : 'maxfiy papka kodi'} ${n} marta noto‘g‘ri kiritildi${lock ? ` — papka ${span(lockMs)}ga yopildi` : ''}`;
    await tellOwner(actor.id, '🔐 Maxfiy papkangizga kirishga urinish', `${what[0]!.toUpperCase()}${what.slice(1)}. Bu siz bo‘lmasangiz — hisob parolingizni almashtiring.`);
    await alertPlatform(actor, what);
  }
  if (lock) throw new AppError(429, 'privacy_locked', `${n} marta noto‘g‘ri ${noun} — maxfiy papka ${span(lockMs)}ga yopildi`);
  const left = PRIVACY.lockAfter - (n % PRIVACY.lockAfter);
  throw badRequest(`${noun === 'kod' ? 'Kod' : 'Hisob paroli'} noto‘g‘ri — yana ${left} ta urinish, keyin papka ${span(lockMs)}ga yopiladi`, 'password_wrong');
}

/** The first time: make the folder's password (typed twice); the folder opens. */
export async function createPrivacyPassword(actor: Actor, password: string, confirm: string) {
  folderOnly(actor);
  const p = newPassword(password, confirm);
  const f = await folderOf(actor.id);
  if (f?.passwordHash) throw new AppError(409, 'password_exists', 'Kod allaqachon o‘rnatilgan — uni kiriting yoki «Kodni unutdingizmi?»');
  const hash = await hashPassword(p);
  const until = await openUntil(actor.id);
  await db.transaction(async (tx) => {
    await tx
      .insert(chatUnlocks)
      .values({ userId: actor.id, passwordHash: hash, passwordSetAt: new Date(), failedCount: 0, unlockedUntil: until, unlockedSession: actor.sessionId ?? null, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: chatUnlocks.userId,
        set: { passwordHash: hash, passwordSetAt: new Date(), failedCount: 0, lockedUntil: null, unlockedUntil: until, unlockedSession: actor.sessionId ?? null, updatedAt: new Date() },
      });
    await audit(tx, actor.id, 'chat.privacy.password_create', 'user', actor.id, {});
  });
  return privacyState(actor);
}

/** The password opens the folder for the person's auto-lock time. */
export async function openPrivacyFolder(actor: Actor, password: string) {
  folderOnly(actor);
  const f = await folderOf(actor.id);
  if (!f?.passwordHash) throw new AppError(409, 'password_required', 'Avval maxfiy papka uchun kod o‘rnating');
  assertNotLocked(f);
  if (!(await verifyPassword(String(password ?? ''), f.passwordHash))) return wrongPassword(actor, f, 'folder');
  await db
    .update(chatUnlocks)
    .set({ failedCount: 0, lockedUntil: null, unlockedUntil: await openUntil(actor.id), unlockedSession: actor.sessionId ?? null, updatedAt: new Date() })
    .where(eq(chatUnlocks.userId, actor.id));
  return privacyState(actor);
}

export async function closePrivacyFolder(actor: Actor) {
  await db.update(chatUnlocks).set({ unlockedUntil: null, unlockedSession: null, updatedAt: new Date() }).where(eq(chatUnlocks.userId, actor.id));
  return privacyState(actor);
}

export async function changePrivacyPassword(actor: Actor, current: string, password: string, confirm: string) {
  folderOnly(actor);
  const f = await folderOf(actor.id);
  if (!f?.passwordHash) throw new AppError(409, 'password_required', 'Avval maxfiy papka uchun kod o‘rnating');
  assertNotLocked(f);
  const p = newPassword(password, confirm);
  if (!(await verifyPassword(String(current ?? ''), f.passwordHash))) return wrongPassword(actor, f, 'folder');
  const hash = await hashPassword(p);
  await db.transaction(async (tx) => {
    await tx.update(chatUnlocks).set({ passwordHash: hash, passwordSetAt: new Date(), failedCount: 0, updatedAt: new Date() }).where(eq(chatUnlocks.userId, actor.id));
    await audit(tx, actor.id, 'chat.privacy.password_change', 'user', actor.id, {});
  });
  await tellOwner(actor.id, '🔐 Maxfiy papka kodi o‘zgartirildi', 'Maxfiy papka kodi o‘zgartirildi. Bu siz bo‘lmasangiz — hisob parolingizni almashtiring.');
  return privacyState(actor);
}

/** A forgotten password: a one-time 6-digit code to the person's own Telegram (account bot). */
export async function sendPrivacyResetCode(actor: Actor) {
  folderOnly(actor);
  const f = await folderOf(actor.id);
  if (!f?.passwordHash) throw new AppError(409, 'password_required', 'Maxfiy papka kodi hali o‘rnatilmagan');
  assertNotLocked(f);
  const [tg] = await db.select({ chatId: telegramIdentities.chatId }).from(telegramIdentities).where(eq(telegramIdentities.userId, actor.id)).limit(1);
  if (!tg) throw new AppError(409, 'telegram_required', 'Telegram ulanmagan — kodni hisob parolingiz bilan tiklang (yoki Profil → Telegram’ni ulang)');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await db.transaction(async (tx) => {
    await tx
      .update(chatUnlocks)
      .set({ codeHash: codeHash(actor.id, code), codeExpiresAt: new Date(Date.now() + PRIVACY.codeMs), attempts: 0, updatedAt: new Date() })
      .where(eq(chatUnlocks.userId, actor.id));
    await queueBotMessage(
      tx,
      'account',
      tg.chatId,
      `🔐 Maxfiy papkani tiklash kodi: <b>${code}</b>\n${minutes(PRIVACY.codeMs)} daqiqa ichida, bir marta ishlaydi. Siz so‘ramagan bo‘lsangiz — kodni hech kimga bermang va hisob parolingizni almashtiring.`,
    );
    await audit(tx, actor.id, 'chat.privacy.reset_code', 'user', actor.id, {});
  });
  return { sent: true, expiresInSec: Math.round(PRIVACY.codeMs / 1000) };
}

/** A new password, proved by the Telegram code or by the account password. The folder opens with it. */
export async function resetPrivacyPassword(actor: Actor, input: { code?: string | null; accountPassword?: string | null; password: string; confirm: string }) {
  folderOnly(actor);
  const f = await folderOf(actor.id);
  if (!f?.passwordHash) throw new AppError(409, 'password_required', 'Maxfiy papka kodi hali o‘rnatilmagan — yangisini o‘rnating');
  assertNotLocked(f);
  const p = newPassword(input.password, input.confirm);
  let method: 'telegram' | 'account';
  if (input.code) {
    method = 'telegram';
    const clean = String(input.code).replace(/\D/g, '');
    if (!f.codeHash || !f.codeExpiresAt || f.codeExpiresAt.getTime() < Date.now()) throw badRequest('Kod eskirgan yoki so‘ralmagan — yangi kod so‘rang', 'code_expired');
    if (f.attempts >= PRIVACY.codeTries) throw new AppError(429, 'too_many_attempts', 'Urinishlar tugadi — yangi kod so‘rang');
    if (clean.length !== 6 || codeHash(actor.id, clean) !== f.codeHash) {
      await db
        .update(chatUnlocks)
        .set({ attempts: f.attempts + 1, updatedAt: new Date() })
        .where(eq(chatUnlocks.userId, actor.id));
      await db.transaction((tx) => audit(tx, actor.id, 'chat.privacy.wrong_code', 'user', actor.id, { attempt: f.attempts + 1 }));
      throw badRequest(`Kod noto‘g‘ri (${PRIVACY.codeTries - f.attempts - 1} ta urinish qoldi)`, 'code_wrong');
    }
  } else if (input.accountPassword) {
    method = 'account';
    const [u] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, actor.id)).limit(1);
    if (!u || !(await verifyPassword(String(input.accountPassword), u.hash))) return wrongPassword(actor, f, 'account');
  } else {
    throw badRequest('Telegram kodini yoki hisob parolingizni kiriting');
  }
  const hash = await hashPassword(p);
  const until = await openUntil(actor.id);
  await db.transaction(async (tx) => {
    await tx
      .update(chatUnlocks)
      .set({
        passwordHash: hash,
        passwordSetAt: new Date(),
        failedCount: 0,
        lockedUntil: null,
        codeHash: null,
        codeExpiresAt: null,
        attempts: 0,
        unlockedUntil: until,
        unlockedSession: actor.sessionId ?? null,
        updatedAt: new Date(),
      })
      .where(eq(chatUnlocks.userId, actor.id));
    await audit(tx, actor.id, 'chat.privacy.reset', 'user', actor.id, { method });
  });
  await securityEvent(actor, 'reset', null);
  await tellOwner(actor.id, '🔐 Maxfiy papka kodi tiklandi', 'Maxfiy papka kodi tiklandi. Bu siz bo‘lmasangiz — hisob parolingizni almashtiring.');
  return privacyState(actor);
}
