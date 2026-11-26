/**
 * Live location of a child — shown ONLY in the profile of the child's own parent, with consent.
 *
 * Consent and legal basis (Law of the Republic of Uzbekistan «On personal data»): the parent — the
 * child's legal representative — asks; the child accepts on their own account, so they know; either
 * can stop it at any time, which deletes the stored position at once. Only the latest position is
 * kept (no history) and only while someone may see it; it is deleted after 24 hours without updates.
 * Who may see it: a linked parent whose request the child accepted, with both accounts verified and
 * the parent's Premium active. Nobody else — not other parents, students, teachers or the director
 * (the director sees consent records, never coordinates).
 *
 * Sharing itself is the child's act: from the app or the website they start it for a chosen period
 * (15 minutes to 12 hours) or «o‘zim to‘xtatmagunimcha» — until they stop it (`location_shares.persistent`;
 * it then never ends by itself while the phone keeps sending, and the parents are told when it is stopped);
 * positions are accepted only inside it. From Telegram it lasts the live-location period the child chose
 * there. A position older than STALE_MS is never shown as live — the parent sees when it was last updated.
 *
 * The school's area (services/school-zone.ts): when a sharing child leaves it during school hours, the same
 * parents — and only they — are asked «Ruxsat berasizmi?»; the child sees the answer.
 */
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { asPlatform, db, inSchoolOf, type Tx } from '../db/index.js';
import { locationConsents, locationPositions, locationShares, locationZoneExits, parentLinks, users } from '../db/schema.js';
import { AppError, badRequest, forbidden, notFound } from '../lib/errors.js';
import { schoolClock } from '../lib/time.js';
import { audit } from './audit.js';
import { publishToUsers } from './events.js';
import { createNotifications, dispatchNotifications, type NotificationInput } from './notifications.js';
import { answerZoneExit, deleteZoneExits, getSchoolZone, purgeZoneExits, recentZoneExits, trackZone, zoneHoursLabel } from './school-zone.js';
import { hasPremium } from './subscriptions.js';
import { isVerified, requireVerified } from './verification.js';

/** Version of the consent text below; stored with each consent. */
export const LOCATION_CONSENT_VERSION = '2026-11';
/** What the child is asked, word for word (profile, app, Telegram). */
export const LOCATION_REQUEST_TITLE = 'Ota-onam joylashuvimni ko‘rishiga ruxsat berish';
export const LOCATION_CONSENT_TEXT =
  'Joylashuv faqat roziligingiz bilan, «Shaxsga doir ma’lumotlar to‘g‘risida»gi Qonun asosida qayta ishlanadi. ' +
  'Faqat oxirgi joylashuv saqlanadi (tarix yo‘q) va uni faqat so‘rovini qabul qilgan ota-onangiz ko‘radi — maktab xodimlari ko‘rmaydi. ' +
  'Ulashish faqat siz yoqqanda ishlaydi (Telegram’da jonli joylashuv yoki ilovadagi «Joylashuv» ekrani ochiq turganda). ' +
  'Istalgan vaqtda to‘xtatishingiz mumkin — shunda saqlangan joylashuv darhol o‘chiriladi.';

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

/** Deletes the stored position when nobody may see it any more. */
export async function purgeIfNobody(studentId: string) {
  if ((await eligibleViewers(studentId)).length === 0) {
    await db.delete(locationPositions).where(eq(locationPositions.studentId, studentId));
    await db.delete(locationShares).where(eq(locationShares.studentId, studentId));
    await deleteZoneExits(db, studentId);
  }
}

/** The child's current sharing session from the app or the website (null when off or over). */
export async function activeShare(studentId: string, now = new Date()) {
  const s = await db.query.locationShares.findFirst({ where: eq(locationShares.studentId, studentId) });
  return s && s.until > now ? s : null;
}

/**
 * The child starts sharing from the app or the website for `minutes` (15 min – 12 h), or with `persistent`
 * until they stop it. Only when a parent may see it (accepted request, both verified, the parent's Premium);
 * the parents are told once.
 */
export async function startLocationSharing(student: Viewer, input: { minutes?: number; persistent?: boolean; source: 'app' | 'web' }, now = new Date()) {
  if (student.role !== 'student') throw forbidden();
  const persistent = input.persistent === true;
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
      // A new session never inherits the last one's closed-app token.
      .onConflictDoUpdate({ target: locationShares.studentId, set: { source: input.source, startedAt: now, until, persistent, pushTokenHash: null, updatedAt: now } });
    await audit(tx, student.id, 'location.share_start', 'user', student.id, persistent ? { persistent: true, source: input.source } : { minutes, source: input.source });
    return createNotifications(
      tx,
      viewers.map((parentId) => ({
        userId: parentId,
        kind: 'location.sharing',
        title: 'Joylashuv ulashilmoqda',
        body: persistent
          ? `${studentName} joylashuvini doimiy ulashishni boshladi — o‘zi to‘xtatmaguncha. To‘xtatsa, sizga xabar keladi. Ko‘rish: farzandingiz sahifasi → Joylashuv.`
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
const PUSH_OFF = 'Ilova yopiq turganda ulashish tugagan — ilovani ochib «Ulashishni boshlash» ni bosing.';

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

/** The child switches closed-app sending off (the session itself goes on while the app is open). */
export async function revokeSharePushToken(student: Viewer) {
  if (student.role !== 'student') throw forbidden();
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
export async function recordPushedPosition(token: string, input: { lat: number; lng: number; accuracyM?: number | null }, now = new Date()) {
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
  if (found.share.until <= now) throw new AppError(409, 'sharing_off', PUSH_OFF);
  return inSchoolOf(found.share.schoolId, () => recordPosition(found.share.studentId, { ...input, source: 'app' }));
}

/**
 * The child stops sharing from the app or the website: the session and the stored position are deleted.
 * A session without an end («o‘zim to‘xtatmagunimcha») tells the parents it was stopped — they relied on it.
 */
export async function stopLocationSharing(student: Viewer) {
  if (student.role !== 'student') throw forbidden();
  const viewers = await eligibleViewers(student.id);
  const share = await db.query.locationShares.findFirst({ where: eq(locationShares.studentId, student.id) });
  const studentName = share?.persistent ? await nameOf(student.id) : '';
  const ids = await db.transaction(async (tx) => {
    await tx.delete(locationShares).where(eq(locationShares.studentId, student.id));
    await tx.delete(locationPositions).where(and(eq(locationPositions.studentId, student.id), inArray(locationPositions.source, ['app', 'web'])));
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
  const zone = canSee ? await zoneView() : null;
  return {
    requirements: { parentVerified, childVerified, premium },
    /** The child's sharing session from the app or the website (null: not sharing from there now). */
    share: share ? { source: share.source, startedAt: share.startedAt, until: share.until, persistent: share.persistent } : null,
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
  const zone = consents.some((c) => c.status === 'active') ? await zoneView() : null;
  return {
    /** Sharing from the app or the website now, until when (the child always sees it while on). */
    share: share ? { source: share.source, startedAt: share.startedAt, until: share.until, persistent: share.persistent } : null,
    /** The school's area: leaving it during its hours asks the parents (who see the location) for permission. */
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

export async function answerLocationRequest(student: Viewer, consentId: string, accept: boolean) {
  if (student.role !== 'student') throw forbidden();
  const c = await ownConsent(student.id, consentId);
  if (c.status !== 'requested') throw badRequest('Bu so‘rovga allaqachon javob berilgan', 'already_answered');
  if (accept) await requireVerified(student.id, 'Joylashuvni ulashish');
  const studentName = await nameOf(student.id);
  const ids = await db.transaction(async (tx) => {
    await tx
      .update(locationConsents)
      .set({ status: accept ? 'active' : 'declined', answeredAt: new Date() })
      .where(eq(locationConsents.id, c.id));
    await audit(tx, student.id, accept ? 'location.accept' : 'location.decline', 'user', student.id, { parentId: c.parentId });
    return createNotifications(tx, [
      accept
        ? {
            userId: c.parentId,
            kind: 'location.accepted',
            title: 'Joylashuvga rozilik berildi',
            body: `${studentName} joylashuvini ulashishga rozi bo‘ldi. U ulashishni yoqqanda joylashuv ko‘rinadi.`,
            dedupeKey: `loc-acc:${c.id}`,
          }
        : { userId: c.parentId, kind: 'location.declined', title: 'Joylashuv so‘rovi rad etildi', body: `${studentName} joylashuvni ulashishni rad etdi.`, dedupeKey: `loc-dec:${c.id}` },
    ]);
  });
  dispatchNotifications(ids);
  return studentLocationStatus(student.id);
}

/** The child stops sharing with one parent, or with everyone (`consentId` null). */
export async function revokeLocationAsStudent(student: Viewer, consentId: string | null) {
  if (student.role !== 'student') throw forbidden();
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
export async function recordPosition(studentId: string, input: { lat: number; lng: number; accuracyM?: number | null; source: 'telegram' | 'app' | 'web'; at?: Date; livePeriodSec?: number | null }) {
  if (!Number.isFinite(input.lat) || !Number.isFinite(input.lng) || Math.abs(input.lat) > 90 || Math.abs(input.lng) > 180) throw badRequest('Joylashuv noto‘g‘ri');
  const viewers = await eligibleViewers(studentId);
  if (viewers.length === 0) {
    await db.delete(locationPositions).where(eq(locationPositions.studentId, studentId));
    throw new AppError(409, 'location_not_shared', 'Joylashuvingizni hozir hech kim ko‘ra olmaydi: ota-onangiz so‘rovini qabul qiling (ota-onada Premium bo‘lishi kerak). Hech narsa saqlanmadi.');
  }
  // From the app or the website: only inside the sharing session the child started (its end is the position's).
  let sessionUntil: Date | null = null;
  let persistent = false;
  if (input.source !== 'telegram') {
    const share = await activeShare(studentId);
    if (!share) throw new AppError(409, 'sharing_off', 'Ulashish yoqilmagan yoki muddati tugagan — «Ulashishni boshlash» ni bosing. Hech narsa saqlanmadi.');
    sessionUntil = share.until;
    persistent = share.persistent;
    // «O‘zim to‘xtatmagunimcha»: while the phone keeps sending, the end moves ahead (about once a day).
    if (share.persistent && share.until.getTime() - Date.now() < PERSISTENT_MS - 86_400_000) {
      sessionUntil = new Date(Date.now() + PERSISTENT_MS);
      await db.update(locationShares).set({ until: sessionUntil, updatedAt: new Date() }).where(eq(locationShares.studentId, studentId));
    }
  }
  const at = input.at && input.at.getTime() <= Date.now() + 60_000 ? input.at : new Date();
  const liveUntil = sessionUntil ?? (input.livePeriodSec ? new Date(at.getTime() + input.livePeriodSec * 1000) : null);
  const accuracyM = input.accuracyM && Number.isFinite(input.accuracyM) ? Math.min(Math.max(input.accuracyM, 0), 100_000) : null;
  // The school's area: leaving it during school hours asks these parents (and only them) for permission.
  const before = await db.query.locationPositions.findFirst({ where: eq(locationPositions.studentId, studentId), columns: { zoneInside: true } });
  const zoneInside = await trackZone(studentId, { lat: input.lat, lng: input.lng, accuracyM }, before?.zoneInside ?? null, viewers, at).catch((err: unknown) => {
    console.error('[location] school area check failed:', err instanceof Error ? err.message : err);
    return before?.zoneInside ?? null;
  });
  const values = {
    lat: input.lat,
    lng: input.lng,
    accuracyM,
    source: input.source,
    recordedAt: at,
    zoneInside,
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

/**
 * A parent answers «Ruxsat beraman» / «Ruxsat bermayman» about one exit (website, app, Telegram) — only a
 * linked parent who may see the child's location now (accepted request, verified, Premium).
 */
export async function answerZoneExitAsParent(parent: Viewer, exitId: string, allow: boolean, studentId?: string) {
  if (parent.role !== 'parent') throw forbidden();
  const exit = await db.query.locationZoneExits.findFirst({ where: eq(locationZoneExits.id, exitId) });
  if (!exit || (studentId && exit.studentId !== studentId)) throw notFound('So‘rov topilmadi');
  await assertLinked(parent.id, exit.studentId);
  const viewers = await eligibleViewers(exit.studentId);
  if (!viewers.includes(parent.id)) throw forbidden('Javob berish uchun farzandingiz joylashuvini ko‘ra olishingiz kerak (rozilik, tasdiqlangan akkaunt, Premium).', 'location_not_shared');
  return answerZoneExit(parent, exitId, allow, viewers);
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
