/**
 * Live location of a child — shown ONLY in the profile of the child's own parent, with consent.
 *
 * Consent and legal basis (Law of the Republic of Uzbekistan «On personal data»): the parent — the
 * child's legal representative — asks; the child accepts on their own account, so they know. Only the
 * latest position is kept (no history) and only while someone may see it; it is deleted after 24 hours
 * without updates. Who may see it: a linked parent whose request the child accepted, with both accounts
 * verified and the parent's Premium active. Nobody else — not other parents, students, the director or
 * the platform (the director sees consent records, never coordinates).
 *
 * Who controls it (consent text 2026-12, the owner's decision of 2026-12-01): once the child accepts, sharing
 * starts by itself and has no end; only a linked parent pauses or resumes it — the child cannot switch it
 * off (they always see that it is on: the app, the website and the phone's own notification say so). A
 * consent given under the earlier text (2026-11, «you can stop at any time») keeps that promise: the child
 * may still stop it. If the phone stops sending (switched off, no internet, GPS or permission off), the
 * parents are told after 30 minutes — an old position is never shown as live.
 *
 * With each position the phone sends its battery level as the phone itself reports it (Android
 * BatteryManager, a browser's Battery API) — only the latest reading, shown to the same parents only.
 *
 * The school's area (services/school-zone.ts): a reliable exit during school hours asks the homeroom
 * teacher HA / YO‘Q — that teacher sees the exit point only, never a live position — and the parents get
 * the answer's message.
 */
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { asPlatform, db, inSchoolOf, type Tx } from '../db/index.js';
import { deviceBatterySnapshots, locationConsents, locationPositions, locationShares, locationZoneExits, parentLinks, users } from '../db/schema.js';
import { AppError, badRequest, forbidden, notFound } from '../lib/errors.js';
import { schoolClock } from '../lib/time.js';
import { audit } from './audit.js';
import { publishToUsers } from './events.js';
import { createNotifications, dispatchNotifications, type NotificationInput } from './notifications.js';
import { decideZoneExit, deleteZoneExits, getSchoolZone, notifyUnansweredExits, purgeZoneExits, recentZoneExits, teacherZoneExits, trackZone, zoneHoursLabel } from './school-zone.js';
import { hasPremium } from './subscriptions.js';
import { isVerified, requireVerified } from './verification.js';

/** Version of the consent text below; stored with each consent (the text the child accepted). */
export const LOCATION_CONSENT_VERSION = '2026-12';
/** From this version on, only a parent pauses or resumes the sharing (earlier consents: the child may stop it). */
const PARENT_CONTROL_VERSION = '2026-12';
/** What the child is asked, word for word (profile, app, Telegram). */
export const LOCATION_REQUEST_TITLE = 'Ota-onam joylashuvimni ko‘rishiga ruxsat berish';
export const LOCATION_CONSENT_TEXT =
  'Joylashuv «Shaxsga doir ma’lumotlar to‘g‘risida»gi Qonun asosida, ota-onangiz (qonuniy vakilingiz) so‘rovi va sizning roziligingiz bilan qayta ishlanadi. ' +
  'Rozilik bergach, ulashish o‘zi yoqiladi va uni faqat ota-onangiz to‘xtatadi yoki qayta yoqadi — siz o‘chira olmaysiz; ulashish yoqilganini esa har doim ko‘rib turasiz (ilovada, saytda va telefon bildirishnomasida). ' +
  'Faqat oxirgi joylashuv saqlanadi (tarix yo‘q) va uni faqat so‘rovini qabul qilgan ota-onangiz ko‘radi; telefon zaryadi foizi ham ularga ko‘rinadi. ' +
  'Dars vaqtida maktab hududidan chiqsangiz, sinf rahbaringizga faqat chiqqan vaqtingiz va o‘sha nuqta haqida xabar boradi — u joylashuvingizni doimiy ko‘rmaydi.';
/** No position for this long during a session: the parents are told (phone off, no internet, GPS or permission off). */
export const SILENT_MS = 30 * 60_000;
/** A battery reading older than this is «Oxirgi ma’lum qiymat». */
export const BATTERY_FRESH_MS = 15 * 60_000;
const PARENT_CONTROLS = 'Joylashuv ulashishni faqat ota-onangiz to‘xtata oladi yoki qayta yoqadi. Ulashish yoqilganini siz har doim ko‘rib turasiz.';

/** A position older than this is shown as "not live". */
export const STALE_MS = 10 * 60_000;
/** A sharing session from the app or the website: at least / at most. */
export const SHARE_MIN_MINUTES = 15;
export const SHARE_MAX_MINUTES = 12 * 60;
/** Deleted after this long without an update. */
export const KEEP_MS = 24 * 3_600_000;
/** «O‘zim to‘xtatmagunimcha»: the session's end moves this far ahead while positions keep coming. */
export const PERSISTENT_DAYS = 30;
const PERSISTENT_MS = PERSISTENT_DAYS * 86_400_000;

type Viewer = { id: string; role: string };
type Consent = typeof locationConsents.$inferSelect;
const OPEN: Consent['status'][] = ['requested', 'active'];

async function assertLinked(parentId: string, studentId: string) {
  const link = await db.query.parentLinks.findFirst({ where: and(eq(parentLinks.parentId, parentId), eq(parentLinks.studentId, studentId)) });
  // Same answer as for a student that does not exist: other children are not discoverable.
  if (!link) throw notFound('Farzand topilmadi');
}

async function nameOf(userId: string) {
  const u = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { fullName: true } });
  return u?.fullName ?? '';
}

const openConsent = (parentId: string, studentId: string) =>
  db.query.locationConsents.findFirst({ where: and(eq(locationConsents.parentId, parentId), eq(locationConsents.studentId, studentId), inArray(locationConsents.status, OPEN)) });

/** Parents who may see this child's position right now (active consent, verified, Premium). */
export async function eligibleViewers(studentId: string): Promise<string[]> {
  if (!(await isVerified(studentId))) return [];
  const rows = await db
    .select({ parentId: locationConsents.parentId })
    .from(locationConsents)
    .innerJoin(parentLinks, and(eq(parentLinks.parentId, locationConsents.parentId), eq(parentLinks.studentId, locationConsents.studentId)))
    .innerJoin(users, eq(users.id, locationConsents.parentId))
    .where(
      and(
        eq(locationConsents.studentId, studentId),
        eq(locationConsents.status, 'active'),
        eq(users.isActive, true),
        sql`(${users.phoneVerifiedAt} is not null or ${users.telegramVerifiedAt} is not null)`,
      ),
    );
  const out: string[] = [];
  for (const r of rows) if (await hasPremium(r.parentId)) out.push(r.parentId);
  return out;
}

/** Deletes the stored position (and the battery reading) when nobody may see it any more. */
export async function purgeIfNobody(studentId: string) {
  if ((await eligibleViewers(studentId)).length === 0) {
    await db.delete(locationPositions).where(eq(locationPositions.studentId, studentId));
    await db.delete(locationShares).where(eq(locationShares.studentId, studentId));
    await db.delete(deviceBatterySnapshots).where(eq(deviceBatterySnapshots.studentId, studentId));
    await deleteZoneExits(db, studentId);
  }
}

/** The child's current sharing session from the app or the website (null when off, paused by a parent, or over). */
export async function activeShare(studentId: string, now = new Date()) {
  const s = await db.query.locationShares.findFirst({ where: eq(locationShares.studentId, studentId) });
  return s && s.until > now && !s.pausedAt ? s : null;
}

/** Does a parent control this child's sharing (any active consent under the 2026-12 text or later)? */
async function parentControlled(studentId: string) {
  const rows = await db
    .select({ v: locationConsents.consentVersion })
    .from(locationConsents)
    .where(and(eq(locationConsents.studentId, studentId), eq(locationConsents.status, 'active')));
  return rows.some((r) => r.v >= PARENT_CONTROL_VERSION);
}

/** Starts (or restarts) a session without an end; the closed-app token of an earlier session never carries over. */
async function openSession(tx: Tx, studentId: string, source: 'app' | 'web', now: Date) {
  const until = new Date(now.getTime() + PERSISTENT_MS);
  await tx
    .insert(locationShares)
    .values({ studentId, source, startedAt: now, until, persistent: true, updatedAt: now })
    .onConflictDoUpdate({
      target: locationShares.studentId,
      set: { source, startedAt: now, until, persistent: true, pushTokenHash: null, pausedAt: null, pausedBy: null, silentNotifiedAt: null, updatedAt: now },
    });
  return until;
}

/**
 * The child (re)starts sharing from the app or the website. Under parent control (consent 2026-12) every
 * session is without an end and a session a parent paused cannot be restarted by the child. Under an
 * earlier consent: for `minutes` (15 min – 12 h) or `persistent`. Only when a parent may see it (accepted
 * request, both verified, the parent's Premium); the parents are told once.
 */
export async function startLocationSharing(student: Viewer, input: { minutes?: number; persistent?: boolean; source: 'app' | 'web' }, now = new Date()) {
  if (student.role !== 'student') throw forbidden();
  const controlled = await parentControlled(student.id);
  const existing = controlled ? await db.query.locationShares.findFirst({ where: eq(locationShares.studentId, student.id) }) : undefined;
  if (existing?.pausedAt) throw new AppError(403, 'paused_by_parent', 'Ota-onangiz joylashuv ulashishni to‘xtatib qo‘ygan — faqat ular qayta yoqadi.');
  // Under parent control a running session only moves to this device (the app takes over from the website):
  // the parents were told when it began, so they are not told again.
  const running = Boolean(existing && existing.until > now);
  const persistent = controlled || input.persistent === true;
  const minutes = persistent ? PERSISTENT_DAYS * 24 * 60 : Math.round(input.minutes ?? Number.NaN);
  if (!persistent && (!Number.isFinite(minutes) || minutes < SHARE_MIN_MINUTES || minutes > SHARE_MAX_MINUTES)) throw badRequest(`Ulashish muddati ${SHARE_MIN_MINUTES} daqiqadan 12 soatgacha`);
  await requireVerified(student.id, 'Joylashuvni ulashish');
  const viewers = await eligibleViewers(student.id);
  if (viewers.length === 0)
    throw new AppError(409, 'location_not_shared', 'Joylashuvingizni hozir hech kim ko‘ra olmaydi: avval ota-onangiz so‘rovini qabul qiling (ota-onada Premium bo‘lishi kerak).');
  const until = new Date(now.getTime() + minutes * 60_000);
  const studentName = await nameOf(student.id);
  const ids = await db.transaction(async (tx) => {
    await tx
      .insert(locationShares)
      .values({ studentId: student.id, source: input.source, startedAt: now, until, persistent, updatedAt: now })
      // A new session never inherits the last one's closed-app token. A pause is cleared only here when the child
      // may restart (an earlier consent); under parent control a paused session was refused above.
      .onConflictDoUpdate({
        target: locationShares.studentId,
        set: { source: input.source, startedAt: now, until, persistent, pushTokenHash: null, pausedAt: null, pausedBy: null, silentNotifiedAt: null, updatedAt: now },
      });
    await audit(tx, student.id, 'location.share_start', 'user', student.id, persistent ? { persistent: true, source: input.source } : { minutes, source: input.source });
    if (running) return [];
    return createNotifications(
      tx,
      viewers.map((parentId) => ({
        userId: parentId,
        kind: 'location.sharing',
        title: 'Joylashuv ulashilmoqda',
        body: persistent
          ? `${studentName} joylashuvini ulashmoqda — doimiy; uni faqat siz (ota-ona) to‘xtatasiz yoki qayta yoqasiz. Ko‘rish: farzandingiz sahifasi → Joylashuv.`
          : `${studentName} joylashuvini ulashishni boshladi (${schoolClock(until).time} gacha). Ko‘rish: farzandingiz sahifasi → Joylashuv.`,
        dedupeKey: `loc-share:${student.id}:${now.getTime()}`,
      })),
    );
  });
  dispatchNotifications(ids);
  await publishToUsers(viewers, 'location', { studentId: student.id });
  return studentLocationStatus(student.id);
}

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const PUSH_OFF = 'Ilova yopiq turganda ulashish to‘xtagan (ota-onangiz to‘xtatgan yoki rozilik tugagan) — ilovani oching.';

/**
 * «Ilova yopiq bo‘lsa ham yuborish» (the phone app): a token for the current app session only. It can do
 * one thing — send positions — and only until the session ends; a new session, «To‘xtatish», switching the
 * option off or withdrawing the consent ends it. Only its hash is stored. The phone keeps it instead of the
 * account's sign-in, so nothing that opens the account is read while the phone is locked.
 */
export async function issueSharePushToken(student: Viewer, now = new Date()) {
  if (student.role !== 'student') throw forbidden();
  const share = await activeShare(student.id, now);
  if (!share || share.source !== 'app') throw new AppError(409, 'sharing_off', 'Avval ilovada «Ulashishni boshlash» ni bosing.');
  const token = randomBytes(32).toString('base64url');
  await db.transaction(async (tx) => {
    await tx
      .update(locationShares)
      .set({ pushTokenHash: tokenHash(token), updatedAt: now })
      .where(eq(locationShares.studentId, student.id));
    await audit(tx, student.id, 'location.background_on', 'user', student.id, { until: share.until.toISOString() });
  });
  return { token, until: share.until };
}

/**
 * The child switches closed-app sending off (the session itself goes on while the app is open) — not while a
 * parent-controlled session is on (only a parent stops it); with nothing on it is a harmless no-op.
 */
export async function revokeSharePushToken(student: Viewer) {
  if (student.role !== 'student') throw forbidden();
  if ((await activeShare(student.id)) && (await parentControlled(student.id))) throw new AppError(403, 'parent_controls', PARENT_CONTROLS);
  const off = await db
    .update(locationShares)
    .set({ pushTokenHash: null })
    .where(and(eq(locationShares.studentId, student.id), sql`${locationShares.pushTokenHash} is not null`))
    .returning({ id: locationShares.studentId });
  if (off.length) await audit(db, student.id, 'location.background_off', 'user', student.id);
}

/**
 * A position sent by the phone in the background with the session's token (no sign-in). The token's
 * session tells the child and the school; every rule of an app position applies (session, consent, viewers).
 */
export async function recordPushedPosition(token: string, input: { lat: number; lng: number; accuracyM?: number | null; battery?: Battery | null }, now = new Date()) {
  if (token.length < 20 || token.length > 100) throw new AppError(401, 'push_token_invalid', PUSH_OFF);
  const hash = tokenHash(token);
  const found = await asPlatform(async () => {
    const [row] = await db
      .select({ share: locationShares, active: users.isActive })
      .from(locationShares)
      .innerJoin(users, eq(users.id, locationShares.studentId))
      .where(eq(locationShares.pushTokenHash, hash))
      .limit(1);
    return row ?? null;
  });
  if (!found || !found.active) throw new AppError(401, 'push_token_invalid', PUSH_OFF);
  if (found.share.until <= now || found.share.pausedAt) throw new AppError(409, 'sharing_off', PUSH_OFF);
  return inSchoolOf(found.share.schoolId, () => recordPosition(found.share.studentId, { ...input, source: 'app' }));
}

/**
 * The child stops sharing from the app or the website — only under a consent given before 2026-12 (that
 * text promised it); under parent control it is refused. The session and the stored position are deleted;
 * a session without an end tells the parents it was stopped — they relied on it.
 */
export async function stopLocationSharing(student: Viewer) {
  if (student.role !== 'student') throw forbidden();
  if (await parentControlled(student.id)) throw new AppError(403, 'parent_controls', PARENT_CONTROLS);
  const viewers = await eligibleViewers(student.id);
  const share = await db.query.locationShares.findFirst({ where: eq(locationShares.studentId, student.id) });
  const studentName = share?.persistent ? await nameOf(student.id) : '';
  const ids = await db.transaction(async (tx) => {
    await tx.delete(locationShares).where(eq(locationShares.studentId, student.id));
    await tx.delete(locationPositions).where(and(eq(locationPositions.studentId, student.id), inArray(locationPositions.source, ['app', 'web'])));
    await tx.delete(deviceBatterySnapshots).where(eq(deviceBatterySnapshots.studentId, student.id));
    await audit(tx, student.id, 'location.share_stop', 'user', student.id);
    if (!share?.persistent) return [];
    return createNotifications(
      tx,
      viewers.map((parentId) => ({
        userId: parentId,
        kind: 'location.sharing',
        title: 'Joylashuv ulashish to‘xtatildi',
        body: `${studentName} doimiy joylashuv ulashishni to‘xtatdi. Rozilik saqlanib qoladi — u yana yoqishi mumkin.`,
        dedupeKey: `loc-share-stop:${student.id}:${share.startedAt.getTime()}`,
      })),
    );
  });
  dispatchNotifications(ids);
  await publishToUsers(viewers, 'location', { studentId: student.id });
  return studentLocationStatus(student.id);
}

const positionView = (p: typeof locationPositions.$inferSelect, now = Date.now()) => {
  const liveUntil = p.liveUntil?.getTime() ?? null;
  const fresh = now - p.recordedAt.getTime() <= STALE_MS;
  return {
    lat: p.lat,
    lng: p.lng,
    accuracyM: p.accuracyM,
    source: p.source,
    recordedAt: p.recordedAt,
    // Telegram tells how long the person chose to share; the app sends while its screen is open.
    live: fresh && (liveUntil === null || liveUntil > now),
  };
};

// ---------------------------------------------------------------- parent

/** What the parent's «Joylashuv» section shows for one of their children. */
export async function parentLocationView(parent: Viewer, studentId: string) {
  if (parent.role !== 'parent') throw forbidden();
  await assertLinked(parent.id, studentId);
  const [parentVerified, childVerified, premium] = await Promise.all([isVerified(parent.id), isVerified(studentId), hasPremium(parent.id)]);
  const consent = await db.query.locationConsents.findFirst({
    where: and(eq(locationConsents.parentId, parent.id), eq(locationConsents.studentId, studentId)),
    orderBy: (c, { desc }) => [desc(c.requestedAt)],
  });
  const canSee = Boolean(consent?.status === 'active' && parentVerified && childVerified && premium);
  const pos = canSee ? await db.query.locationPositions.findFirst({ where: eq(locationPositions.studentId, studentId) }) : undefined;
  const share = canSee ? await activeShare(studentId) : null;
  const row = consent?.status === 'active' ? await db.query.locationShares.findFirst({ where: eq(locationShares.studentId, studentId) }) : undefined;
  const pausedBy = row?.pausedAt && row.pausedBy ? await nameOf(row.pausedBy) : null;
  const controlled = consent?.status === 'active' ? await parentControlled(studentId) : false;
  const zone = canSee ? await zoneView() : null;
  const battery = canSee ? await db.query.deviceBatterySnapshots.findFirst({ where: eq(deviceBatterySnapshots.studentId, studentId) }) : undefined;
  return {
    requirements: { parentVerified, childVerified, premium },
    /** The child's sharing session from the app or the website (null: not sharing from there now). */
    share: share ? { source: share.source, startedAt: share.startedAt, until: share.until, persistent: share.persistent } : null,
    /** A parent paused it (only a parent resumes it). */
    paused: row?.pausedAt ? { at: row.pausedAt, byName: pausedBy } : null,
    /** Under the 2026-12 consent only a parent stops or resumes the sharing (earlier consents: the child does). */
    parentControlled: controlled,
    /**
     * This parent may pause / resume: pausing needs an active consent; resuming also needs seeing (verified,
     * Premium) and either parent control or a pause to undo — a parent never starts an earlier-consent child's sharing.
     */
    controls: { canPause: consent?.status === 'active' && Boolean(row && !row.pausedAt), canResume: canSee && !share && (controlled || Boolean(row?.pausedAt)) },
    /** The phone's own battery reading — never estimated (null: the phone has not sent one). */
    battery: battery
      ? { levelPct: battery.levelPct, charging: battery.charging, source: battery.source, recordedAt: battery.recordedAt, fresh: Date.now() - battery.recordedAt.getTime() <= BATTERY_FRESH_MS }
      : null,
    /** The school's area and its hours (null: not set, or this parent may not see the location). */
    zone,
    /** The last day's exits from the area and the answers (only when this parent may see the location). */
    zoneExits: canSee && zone ? await recentZoneExits(studentId) : [],
    consent: consent ? { id: consent.id, status: consent.status, requestedAt: consent.requestedAt, answeredAt: consent.answeredAt, revokedAt: consent.revokedAt } : null,
    position: pos ? positionView(pos) : null,
    consentText: LOCATION_CONSENT_TEXT,
  };
}

export async function requestLocation(parent: Viewer, studentId: string) {
  if (parent.role !== 'parent') throw forbidden();
  await requireVerified(parent.id, 'Jonli lokatsiya');
  await assertLinked(parent.id, studentId);
  if (!(await isVerified(studentId))) throw forbidden('Farzandingiz akkaunti hali SMS kod bilan tasdiqlanmagan. Avval u o‘z akkauntini tasdiqlasin.', 'child_not_verified');
  if (!(await hasPremium(parent.id))) throw new AppError(402, 'premium_required', 'Jonli lokatsiya Premium obunada ishlaydi.');
  const existing = await openConsent(parent.id, studentId);
  if (existing) return existing;
  const parentName = await nameOf(parent.id);
  const { row, ids } = await db.transaction(async (tx) => {
    const [row] = await tx.insert(locationConsents).values({ parentId: parent.id, studentId, consentVersion: LOCATION_CONSENT_VERSION }).returning();
    await audit(tx, parent.id, 'location.request', 'user', studentId);
    const ids = await createNotifications(tx, [
      {
        userId: studentId,
        kind: 'location.request',
        title: 'Joylashuv so‘rovi',
        body: `${parentName} joylashuvingizni ko‘rishni so‘radi: «${LOCATION_REQUEST_TITLE}». Rozilik berish yoki rad etish: «Joylashuv» bo‘limi (saytda Profil, ilovada yoki Telegram botda).`,
        link: '/app/profile',
        dedupeKey: `loc-req:${row!.id}`,
      },
    ]);
    return { row: row!, ids };
  });
  dispatchNotifications(ids);
  return row;
}

/** The parent stops (or withdraws the request). */
/**
 * A linked parent pauses the sharing for everyone («To‘xtatish»): the session stays but nothing is accepted,
 * the stored position is deleted, the child's phone stops sending; the child and the other parents are told.
 * Allowed with an active consent even without Premium — stopping is never paywalled.
 */
export async function pauseLocationAsParent(parent: Viewer, studentId: string, now = new Date()) {
  if (parent.role !== 'parent') throw forbidden();
  await assertLinked(parent.id, studentId);
  const c = await openConsent(parent.id, studentId);
  if (!c || c.status !== 'active') throw new AppError(409, 'no_consent', 'Farzandingiz joylashuv so‘rovingizni hali qabul qilmagan.');
  const share = await db.query.locationShares.findFirst({ where: eq(locationShares.studentId, studentId) });
  if (!share || share.pausedAt) return parentLocationView(parent, studentId);
  const [parentName, viewers] = await Promise.all([nameOf(parent.id), eligibleViewers(studentId)]);
  const ids = await db.transaction(async (tx) => {
    await tx.update(locationShares).set({ pausedAt: now, pausedBy: parent.id, pushTokenHash: null, updatedAt: now }).where(eq(locationShares.studentId, studentId));
    // Paused means nothing is shown: the last point (from any channel, Telegram too) and the battery reading go.
    await tx.delete(locationPositions).where(eq(locationPositions.studentId, studentId));
    await tx.delete(deviceBatterySnapshots).where(eq(deviceBatterySnapshots.studentId, studentId));
    await audit(tx, parent.id, 'location.pause', 'user', studentId);
    return createNotifications(tx, [
      {
        userId: studentId,
        kind: 'location.stopped',
        title: 'Joylashuv ulashish to‘xtatildi',
        body: `${parentName} joylashuv ulashishni to‘xtatdi.`,
        dedupeKey: `loc-pause:${studentId}:${now.getTime()}`,
      },
      ...viewers
        .filter((id) => id !== parent.id)
        .map((id) => ({
          userId: id,
          kind: 'location.sharing',
          title: 'Joylashuv ulashish to‘xtatildi',
          body: `${parentName} farzandingiz joylashuvini ulashishni to‘xtatdi.`,
          dedupeKey: `loc-pause:${studentId}:${now.getTime()}:${id}`,
        })),
    ]);
  });
  dispatchNotifications(ids);
  await publishToUsers([...viewers, studentId], 'location', { studentId });
  return parentLocationView(parent, studentId);
}

/**
 * A parent who may see the location resumes the sharing («Qayta yoqish»): a session without an end again —
 * the child's phone picks it up (it is told); the other parents are told.
 */
export async function resumeLocationAsParent(parent: Viewer, studentId: string, now = new Date()) {
  if (parent.role !== 'parent') throw forbidden();
  await assertLinked(parent.id, studentId);
  const viewers = await eligibleViewers(studentId);
  if (!viewers.includes(parent.id)) throw new AppError(409, 'location_not_shared', 'Qayta yoqish uchun farzandingiz rozilik bergan, ikkalangiz tasdiqlangan va sizda Premium faol bo‘lishi kerak.');
  const prev = await db.query.locationShares.findFirst({ where: eq(locationShares.studentId, studentId) });
  if (!prev?.pausedAt && !(await parentControlled(studentId))) throw new AppError(409, 'child_controls', 'Bu rozilik oldingi shartlar bilan berilgan — ulashishni farzandingiz o‘zi yoqadi.');
  const parentName = await nameOf(parent.id);
  const ids = await db.transaction(async (tx) => {
    await openSession(tx, studentId, prev?.source === 'web' ? 'web' : 'app', now);
    await audit(tx, parent.id, 'location.resume', 'user', studentId);
    return createNotifications(tx, [
      {
        userId: studentId,
        kind: 'location.sharing',
        title: 'Joylashuv ulashish qayta yoqildi',
        body: `${parentName} joylashuv ulashishni qayta yoqdi. Telefoningizda 28-Global maktab ilovasini oching — joylashuv ota-onangizga ko‘rinadi.`,
        dedupeKey: `loc-resume:${studentId}:${now.getTime()}`,
      },
      ...viewers
        .filter((id) => id !== parent.id)
        .map((id) => ({
          userId: id,
          kind: 'location.sharing',
          title: 'Joylashuv ulashish qayta yoqildi',
          body: `${parentName} farzandingiz joylashuvini ulashishni qayta yoqdi.`,
          dedupeKey: `loc-resume:${studentId}:${now.getTime()}:${id}`,
        })),
    ]);
  });
  dispatchNotifications(ids);
  await publishToUsers([...viewers, studentId], 'location', { studentId });
  return parentLocationView(parent, studentId);
}

export async function stopLocationAsParent(parent: Viewer, studentId: string) {
  if (parent.role !== 'parent') throw forbidden();
  await assertLinked(parent.id, studentId);
  const c = await openConsent(parent.id, studentId);
  if (!c) return { ok: true };
  const parentName = await nameOf(parent.id);
  const ids = await db.transaction(async (tx) => {
    await revoke(tx, c, parent.id);
    return createNotifications(tx, [
      { userId: studentId, kind: 'location.stopped', title: 'Joylashuv ulashish to‘xtatildi', body: `${parentName} joylashuvingizni ko‘rishni to‘xtatdi.`, dedupeKey: `loc-stop:${c.id}` },
    ]);
  });
  dispatchNotifications(ids);
  await purgeIfNobody(studentId);
  return { ok: true };
}

async function revoke(tx: Tx, c: Consent, by: string) {
  await tx.update(locationConsents).set({ status: 'revoked', revokedAt: new Date(), revokedBy: by }).where(eq(locationConsents.id, c.id));
  await audit(tx, by, 'location.revoke', 'user', c.studentId, { parentId: c.parentId });
}

// ---------------------------------------------------------------- child

/** The child's «Joylashuv» section: requests to answer, who can see, what is being shared. */
export async function studentLocationStatus(studentId: string) {
  const consents = await db
    .select({
      id: locationConsents.id,
      status: locationConsents.status,
      requestedAt: locationConsents.requestedAt,
      answeredAt: locationConsents.answeredAt,
      parentName: users.fullName,
      parentId: users.id,
    })
    .from(locationConsents)
    .innerJoin(users, eq(users.id, locationConsents.parentId))
    .where(and(eq(locationConsents.studentId, studentId), inArray(locationConsents.status, OPEN)));
  const viewers = new Set(await eligibleViewers(studentId));
  const pos = await db.query.locationPositions.findFirst({ where: eq(locationPositions.studentId, studentId) });
  const share = await activeShare(studentId);
  const row = await db.query.locationShares.findFirst({ where: eq(locationShares.studentId, studentId) });
  const controlled = await parentControlled(studentId);
  const zone = consents.some((c) => c.status === 'active') ? await zoneView() : null;
  return {
    /** Sharing from the app or the website now, until when (the child always sees it while on). */
    share: share ? { source: share.source, startedAt: share.startedAt, until: share.until, persistent: share.persistent } : null,
    /** Only a parent pauses / resumes (consent 2026-12); the child sees it, cannot switch it off. */
    parentControlled: controlled,
    paused: row?.pausedAt ? { at: row.pausedAt, byName: row.pausedBy ? await nameOf(row.pausedBy) : null } : null,
    /** The school's area: a reliable exit during its hours tells the homeroom teacher (HA / YO‘Q) and then the parents. */
    zone,
    zoneExits: zone ? await recentZoneExits(studentId) : [],
    requests: consents.filter((c) => c.status === 'requested').map(({ parentId: _p, ...c }) => c),
    active: consents.filter((c) => c.status === 'active').map(({ parentId, ...c }) => ({ ...c, canSee: viewers.has(parentId) })),
    // Whether sending a position now would reach anyone.
    sharingAllowed: viewers.size > 0,
    sharing: pos ? { source: pos.source, recordedAt: pos.recordedAt, live: positionView(pos).live } : null,
    verified: await isVerified(studentId),
    requestTitle: LOCATION_REQUEST_TITLE,
    consentText: LOCATION_CONSENT_TEXT,
  };
}

async function ownConsent(studentId: string, consentId: string) {
  const c = await db.query.locationConsents.findFirst({ where: and(eq(locationConsents.id, consentId), eq(locationConsents.studentId, studentId)) });
  if (!c) throw notFound('So‘rov topilmadi');
  return c;
}

/**
 * The child answers a parent's request. Accepting stores the text the child saw (version 2026-12: only a
 * parent stops it) and starts a session without an end at once — the phone that accepted begins to send.
 */
export async function answerLocationRequest(student: Viewer, consentId: string, accept: boolean, source: 'app' | 'web' = 'app') {
  if (student.role !== 'student') throw forbidden();
  const c = await ownConsent(student.id, consentId);
  if (c.status !== 'requested') throw badRequest('Bu so‘rovga allaqachon javob berilgan', 'already_answered');
  if (accept) await requireVerified(student.id, 'Joylashuvni ulashish');
  const studentName = await nameOf(student.id);
  const now = new Date();
  const ids = await db.transaction(async (tx) => {
    await tx
      .update(locationConsents)
      .set({ status: accept ? 'active' : 'declined', answeredAt: now, ...(accept ? { consentVersion: LOCATION_CONSENT_VERSION } : {}) })
      .where(eq(locationConsents.id, c.id));
    await audit(tx, student.id, accept ? 'location.accept' : 'location.decline', 'user', student.id, { parentId: c.parentId, ...(accept ? { consentVersion: LOCATION_CONSENT_VERSION } : {}) });
    if (accept) {
      // A session a parent paused stays paused; otherwise sharing starts now (only a parent stops it).
      const existing = await tx.query.locationShares.findFirst({ where: eq(locationShares.studentId, student.id) });
      if (!existing?.pausedAt) await openSession(tx, student.id, source, now);
    }
    return createNotifications(tx, [
      accept
        ? {
            userId: c.parentId,
            kind: 'location.accepted',
            title: 'Joylashuvga rozilik berildi',
            body: `${studentName} joylashuvini ulashishga rozi bo‘ldi — ulashish yoqildi. Uni faqat siz to‘xtatasiz yoki qayta yoqasiz. Joylashuv telefoni yuborishi bilan ko‘rinadi.`,
            dedupeKey: `loc-acc:${c.id}`,
          }
        : { userId: c.parentId, kind: 'location.declined', title: 'Joylashuv so‘rovi rad etildi', body: `${studentName} joylashuvni ulashishni rad etdi.`, dedupeKey: `loc-dec:${c.id}` },
    ]);
  });
  dispatchNotifications(ids);
  if (accept) await publishToUsers([c.parentId], 'location', { studentId: student.id });
  return studentLocationStatus(student.id);
}

/**
 * The child withdraws a consent (one, or all with `consentId` null) — only consents given before 2026-12
 * (that text promised it); under parent control the child cannot switch the sharing off.
 */
export async function revokeLocationAsStudent(student: Viewer, consentId: string | null) {
  if (student.role !== 'student') throw forbidden();
  if (await parentControlled(student.id)) throw new AppError(403, 'parent_controls', PARENT_CONTROLS);
  const list = consentId
    ? [await ownConsent(student.id, consentId)].filter((c) => OPEN.includes(c.status))
    : await db.query.locationConsents.findMany({ where: and(eq(locationConsents.studentId, student.id), inArray(locationConsents.status, OPEN)) });
  const studentName = await nameOf(student.id);
  const ids = await db.transaction(async (tx) => {
    const items: NotificationInput[] = [];
    for (const c of list) {
      await revoke(tx, c, student.id);
      items.push({ userId: c.parentId, kind: 'location.stopped', title: 'Joylashuv ulashish to‘xtatildi', body: `${studentName} joylashuvini ulashishni to‘xtatdi.`, dedupeKey: `loc-stop:${c.id}` });
    }
    if (!consentId) {
      await tx.delete(locationPositions).where(eq(locationPositions.studentId, student.id));
      await tx.delete(locationShares).where(eq(locationShares.studentId, student.id));
      await tx.delete(deviceBatterySnapshots).where(eq(deviceBatterySnapshots.studentId, student.id));
      await deleteZoneExits(tx, student.id);
    }
    return createNotifications(tx, items);
  });
  dispatchNotifications(ids);
  await purgeIfNobody(student.id);
  return studentLocationStatus(student.id);
}

/**
 * A position from the child's phone (Telegram live location or the app). Accepted only while a
 * parent may see it; otherwise nothing is stored and the reason is returned.
 */
export type Battery = { levelPct: number; charging?: boolean | null };

export async function recordPosition(
  studentId: string,
  input: { lat: number; lng: number; accuracyM?: number | null; source: 'telegram' | 'app' | 'web'; at?: Date; livePeriodSec?: number | null; battery?: Battery | null },
) {
  if (!Number.isFinite(input.lat) || !Number.isFinite(input.lng) || Math.abs(input.lat) > 90 || Math.abs(input.lng) > 180) throw badRequest('Joylashuv noto‘g‘ri');
  const viewers = await eligibleViewers(studentId);
  if (viewers.length === 0) {
    await db.delete(locationPositions).where(eq(locationPositions.studentId, studentId));
    throw new AppError(409, 'location_not_shared', 'Joylashuvingizni hozir hech kim ko‘ra olmaydi: ota-onangiz so‘rovini qabul qiling (ota-onada Premium bo‘lishi kerak). Hech narsa saqlanmadi.');
  }
  // From the app or the website: only inside the sharing session the child started (its end is the position's).
  let sessionUntil: Date | null = null;
  let persistent = false;
  if (input.source === 'telegram') {
    // A parent's pause stops every channel: a Telegram location is not stored either until it is resumed.
    const row = await db.query.locationShares.findFirst({ where: eq(locationShares.studentId, studentId), columns: { pausedAt: true } });
    if (row?.pausedAt) throw new AppError(409, 'paused_by_parent', 'Ota-onangiz joylashuv ulashishni to‘xtatib qo‘ygan — joylashuv saqlanmadi.');
  } else {
    const share = await activeShare(studentId);
    if (!share) throw new AppError(409, 'sharing_off', 'Ulashish yoqilmagan, ota-onangiz to‘xtatgan yoki muddati tugagan. Hech narsa saqlanmadi.');
    sessionUntil = share.until;
    persistent = share.persistent;
    // Positions again after a silence the parents were told about: the next silence is told again.
    if (share.silentNotifiedAt) await db.update(locationShares).set({ silentNotifiedAt: null }).where(eq(locationShares.studentId, studentId));
    // «O‘zim to‘xtatmagunimcha»: while the phone keeps sending, the end moves ahead (about once a day).
    if (share.persistent && share.until.getTime() - Date.now() < PERSISTENT_MS - 86_400_000) {
      sessionUntil = new Date(Date.now() + PERSISTENT_MS);
      await db.update(locationShares).set({ until: sessionUntil, updatedAt: new Date() }).where(eq(locationShares.studentId, studentId));
    }
  }
  const at = input.at && input.at.getTime() <= Date.now() + 60_000 ? input.at : new Date();
  const liveUntil = sessionUntil ?? (input.livePeriodSec ? new Date(at.getTime() + input.livePeriodSec * 1000) : null);
  const accuracyM = input.accuracyM && Number.isFinite(input.accuracyM) ? Math.min(Math.max(input.accuracyM, 0), 100_000) : null;
  // The school's area: a reliable exit during school hours asks the homeroom teacher (services/school-zone.ts).
  const before = await db.query.locationPositions.findFirst({
    where: eq(locationPositions.studentId, studentId),
    columns: { zoneInside: true, zoneOutsideCount: true, lat: true, lng: true, recordedAt: true },
  });
  const zone = await trackZone(studentId, { lat: input.lat, lng: input.lng, accuracyM }, before, viewers, at).catch((err: unknown) => {
    console.error('[location] school area check failed:', err instanceof Error ? err.message : err);
    return { zoneInside: before?.zoneInside ?? null, zoneOutsideCount: before?.zoneOutsideCount ?? 0 };
  });
  // The phone's own battery reading (never estimated): only the latest is kept.
  if (input.battery && input.source !== 'telegram' && Number.isFinite(input.battery.levelPct)) {
    const levelPct = Math.round(Math.min(Math.max(input.battery.levelPct, 0), 100));
    const charging = typeof input.battery.charging === 'boolean' ? input.battery.charging : null;
    await db
      .insert(deviceBatterySnapshots)
      .values({ studentId, levelPct, charging, source: input.source, recordedAt: at, updatedAt: new Date() })
      .onConflictDoUpdate({ target: deviceBatterySnapshots.studentId, set: { levelPct, charging, source: input.source, recordedAt: at, updatedAt: new Date() } });
  }
  const values = {
    lat: input.lat,
    lng: input.lng,
    accuracyM,
    source: input.source,
    recordedAt: at,
    zoneInside: zone.zoneInside,
    zoneOutsideCount: zone.zoneOutsideCount,
    updatedAt: new Date(),
    ...(input.livePeriodSec !== undefined || sessionUntil ? { liveUntil } : {}),
  };
  await db
    .insert(locationPositions)
    .values({ studentId, ...values, liveUntil })
    .onConflictDoUpdate({ target: locationPositions.studentId, set: values });
  // The parents' open map moves without waiting for the next refresh.
  await publishToUsers(viewers, 'location', { studentId });
  // A session without an end tells the phone how far it now reaches (the closed-app sender follows it).
  return { ok: true, viewers: viewers.length, ...(persistent && sessionUntil ? { until: sessionUntil } : {}) };
}

/** What the child and their parents see of the school's area: where it is, how big, when it applies. */
async function zoneView() {
  const { zone } = await getSchoolZone();
  return zone ? { lat: zone.lat, lng: zone.lng, radiusM: zone.radiusM, hours: zoneHoursLabel(zone) } : null;
}

/** The homeroom teacher's HA / YO‘Q about one exit (website, app, Telegram); the parents told are those who see the location. */
export async function decideZoneExitAsTeacher(teacher: Viewer, exitId: string, approved: boolean) {
  const exit = await db.query.locationZoneExits.findFirst({ where: eq(locationZoneExits.id, exitId), columns: { studentId: true } });
  const viewers = exit ? await eligibleViewers(exit.studentId) : [];
  return decideZoneExit(teacher, exitId, approved, viewers);
}

export { teacherZoneExits };

/** Background: the homeroom teacher did not answer in 20 minutes — the parents are told the plain fact. */
export function notifyUnansweredZoneExits(now = new Date()) {
  return notifyUnansweredExits(eligibleViewers, now);
}

/**
 * Background: a session (not paused) from which nothing has come for 30 minutes — the parents who see the
 * location are told once (phone off, no internet, GPS or permission off), with the last battery reading.
 */
export async function notifySilentShares(now = new Date()): Promise<number> {
  const rows = await db
    .select({ share: locationShares, recordedAt: locationPositions.recordedAt })
    .from(locationShares)
    .leftJoin(locationPositions, eq(locationPositions.studentId, locationShares.studentId))
    .where(
      and(
        isNull(locationShares.pausedAt),
        isNull(locationShares.silentNotifiedAt),
        eq(locationShares.persistent, true),
        gt(locationShares.until, now),
        lt(locationShares.startedAt, new Date(now.getTime() - SILENT_MS)),
      ),
    );
  let sent = 0;
  for (const r of rows) {
    const last = r.recordedAt ?? null;
    if (last && now.getTime() - last.getTime() < SILENT_MS) continue;
    const studentId = r.share.studentId;
    const viewers = await eligibleViewers(studentId);
    if (!viewers.length) continue;
    const [studentName, battery] = await Promise.all([nameOf(studentId), db.query.deviceBatterySnapshots.findFirst({ where: eq(deviceBatterySnapshots.studentId, studentId) })]);
    const lastText = last ? `Oxirgi joylashuv: ${schoolClock(last).time}.` : 'Telefondan hali joylashuv kelmagan.';
    const batteryText = battery ? ` Oxirgi ma’lum zaryad: ${battery.levelPct}% (${schoolClock(battery.recordedAt).time}).` : '';
    const ids = await db.transaction(async (tx) => {
      const claimed = await tx
        .update(locationShares)
        .set({ silentNotifiedAt: now })
        .where(and(eq(locationShares.studentId, studentId), isNull(locationShares.silentNotifiedAt)))
        .returning({ id: locationShares.studentId });
      if (!claimed.length) return [];
      return createNotifications(
        tx,
        viewers.map((parentId) => ({
          userId: parentId,
          kind: 'location.silent',
          title: 'Joylashuv kelmayapti',
          body: `${studentName}ning telefonidan 30 daqiqadan beri joylashuv kelmayapti: telefon o‘chgan, internet yo‘q, GPS yoki joylashuv ruxsati o‘chirilgan bo‘lishi mumkin. ${lastText}${batteryText}`,
          link: `/app/child/${studentId}?tab=location`,
          dedupeKey: `loc-silent:${studentId}:${now.getTime()}`,
        })),
      );
    });
    dispatchNotifications(ids);
    sent += ids.length;
  }
  return sent;
}

/** Background clean-up: positions nobody updated for a day, and of accounts that were switched off. */
export async function purgeStalePositions(now = new Date()): Promise<number> {
  const inactive = db.select({ id: users.id }).from(users).where(eq(users.isActive, false));
  const res = await db
    .delete(locationPositions)
    .where(or(lt(locationPositions.updatedAt, new Date(now.getTime() - KEEP_MS)), inArray(locationPositions.studentId, inactive)))
    .returning({ id: locationPositions.studentId });
  // Sessions that ended a day ago are dropped (their last position follows the rule above).
  await db.delete(locationShares).where(lt(locationShares.until, new Date(now.getTime() - KEEP_MS)));
  // Exits from the school's area are kept a week.
  await purgeZoneExits(now);
  return res.length;
}

/** When a parent–child link is removed, their location consent ends with it. */
export async function endConsentsForLink(tx: Tx, parentId: string, studentId: string, by: string | null) {
  await tx
    .update(locationConsents)
    .set({ status: 'revoked', revokedAt: new Date(), revokedBy: by })
    .where(and(eq(locationConsents.parentId, parentId), eq(locationConsents.studentId, studentId), inArray(locationConsents.status, OPEN)));
}

/** For the director: consent records only — never coordinates. */
export async function consentStats() {
  const rows = await db.select({ status: locationConsents.status, n: sql<number>`count(*)::int` }).from(locationConsents).groupBy(locationConsents.status);
  const [shared] = await db.select({ n: sql<number>`count(*)::int` }).from(locationPositions);
  return { byStatus: Object.fromEntries(rows.map((r) => [r.status, r.n])), childrenWithPosition: shared?.n ?? 0 };
}
