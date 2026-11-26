/**
 * The school's area («Maktab hududi»): its centre and radius, set by the school's administrator — the
 * school's own place, never a person's — and the hours and weekdays it applies (school clock).
 *
 * With a child's location consent (services/location.ts) the position the child shares is compared with
 * the area: when they leave it during those hours, the parents who see their location are asked
 * «Ruxsat berasizmi?» (website, app, Telegram — «Ruxsat beraman» / «Ruxsat bermayman»), the child is told
 * that they were asked and what was answered, and when they come back the parents are told. Nobody else
 * learns any of it — not teachers, not the director, not the platform. No coordinates are kept for it:
 * only the latest position (as before) and, per exit, when it happened and the answer, deleted after a week.
 *
 * A position must be clearly outside (beyond the radius by its own accuracy, at least 25 m) to count as
 * leaving; an inaccurate fix (more than 150 m) decides nothing — GPS jitter at the fence is not an exit.
 */
import { and, desc, eq, gte, inArray, lt } from 'drizzle-orm';
import { db, requireSchoolId, type Tx } from '../db/index.js';
import { locationZoneExits, schoolSettings, users } from '../db/schema.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { schoolClock } from '../lib/time.js';
import { audit } from './audit.js';
import { publishToUsers } from './events.js';
import { createNotifications, dispatchNotifications, type NotificationInput } from './notifications.js';

export type SchoolZone = { lat: number; lng: number; radiusM: number; fromMin: number; toMin: number; days: number };
export type ZoneHours = { fromMin: number; toMin: number; days: number };
export type ZoneExitStatus = 'pending' | 'allowed' | 'denied' | 'returned';

export const ZONE_MIN_RADIUS_M = 50;
export const ZONE_MAX_RADIUS_M = 5000;
/** A fix less accurate than this decides nothing. */
export const ZONE_MAX_ACCURACY_M = 150;
/** Beyond the radius by at least this much (or by the fix's accuracy, if larger) to count as outside. */
export const ZONE_MARGIN_M = 25;
/** At most this many exits a day per child are asked about (a child pacing at the gate is not spam). */
export const ZONE_EXITS_PER_DAY = 6;
/** Exits are deleted after this long. */
export const ZONE_KEEP_MS = 7 * 86_400_000;
/** Monday–Saturday. */
export const ZONE_DEFAULT_DAYS = 63;
export const WEEKDAYS = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];

const hm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** «Du–Sh, 08:00–15:00» */
export function zoneHoursLabel(h: ZoneHours): string {
  const days = WEEKDAYS.filter((_, i) => h.days & (1 << i));
  const run = days.length > 2 && days.every((d, i) => WEEKDAYS.indexOf(d) === WEEKDAYS.indexOf(days[0]!) + i) ? `${days[0]}–${days[days.length - 1]}` : days.join(', ');
  return `${run}, ${hm(h.fromMin)}–${hm(h.toMin)}`;
}

/** The school's area and hours (null centre: no area). */
export async function getSchoolZone(): Promise<{ zone: SchoolZone | null; hours: ZoneHours }> {
  const row = await db.query.schoolSettings.findFirst({
    columns: { zoneLat: true, zoneLng: true, zoneRadiusM: true, zoneFromMin: true, zoneToMin: true, zoneDays: true },
    where: eq(schoolSettings.schoolId, requireSchoolId()),
  });
  const hours = { fromMin: row?.zoneFromMin ?? 480, toMin: row?.zoneToMin ?? 900, days: row?.zoneDays ?? ZONE_DEFAULT_DAYS };
  const zone = row && row.zoneLat !== null && row.zoneLng !== null && row.zoneRadiusM !== null ? { lat: row.zoneLat, lng: row.zoneLng, radiusM: row.zoneRadiusM, ...hours } : null;
  return { zone, hours };
}

/** The administrator sets (or, with `clear`, removes) the area; the hours are kept either way. */
export async function setSchoolZone(actorId: string, input: { lat: number | null; lng: number | null; radiusM: number | null; fromMin: number; toMin: number; days: number }) {
  const clear = input.lat === null || input.lng === null || input.radiusM === null;
  if (!clear) {
    if (!(Number.isFinite(input.lat) && Math.abs(input.lat!) <= 90 && Number.isFinite(input.lng) && Math.abs(input.lng!) <= 180)) throw badRequest('Maktab joylashuvi noto‘g‘ri', 'bad_zone');
    if (!(Number.isInteger(input.radiusM) && input.radiusM! >= ZONE_MIN_RADIUS_M && input.radiusM! <= ZONE_MAX_RADIUS_M))
      throw badRequest(`Radius ${ZONE_MIN_RADIUS_M}–${ZONE_MAX_RADIUS_M} metr bo‘lsin`, 'bad_zone');
  }
  if (!(Number.isInteger(input.fromMin) && Number.isInteger(input.toMin) && input.fromMin >= 0 && input.toMin <= 1440 && input.fromMin < input.toMin))
    throw badRequest('Vaqt oralig‘i noto‘g‘ri: boshlanishi tugashidan oldin bo‘lsin', 'bad_zone');
  if (!(Number.isInteger(input.days) && input.days >= 1 && input.days <= 127)) throw badRequest('Kamida bitta hafta kunini tanlang', 'bad_zone');
  const schoolId = requireSchoolId();
  const set = {
    zoneLat: clear ? null : Math.round(input.lat! * 1e6) / 1e6,
    zoneLng: clear ? null : Math.round(input.lng! * 1e6) / 1e6,
    zoneRadiusM: clear ? null : input.radiusM,
    zoneFromMin: input.fromMin,
    zoneToMin: input.toMin,
    zoneDays: input.days,
  };
  await db.transaction(async (tx) => {
    await tx
      .insert(schoolSettings)
      .values({ schoolId, ...set, updatedBy: actorId, updatedAt: new Date() })
      .onConflictDoUpdate({ target: schoolSettings.schoolId, set: { ...set, updatedBy: actorId, updatedAt: new Date() } });
    await audit(tx, actorId, clear ? 'school.zone_clear' : 'school.zone', 'school', schoolId, {
      radiusM: set.zoneRadiusM,
      hours: zoneHoursLabel({ fromMin: input.fromMin, toMin: input.toMin, days: input.days }),
    });
  });
  return getSchoolZone();
}

/** Metres between two points (haversine). */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, h)));
}

/** Does the area apply now (its weekdays and hours on the school's clock)? */
export function zoneActiveAt(h: ZoneHours, now: Date): boolean {
  const c = schoolClock(now);
  const [y, m, d] = c.date.split('-').map(Number) as [number, number, number];
  const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // 0 = Monday
  const [hh, mm] = c.time.split(':').map(Number) as [number, number];
  const minute = hh * 60 + mm;
  return Boolean(h.days & (1 << weekday)) && minute >= h.fromMin && minute < h.toMin;
}

/**
 * Inside (true), outside (false), or no decision (the previous state stays): inside within the radius;
 * outside only beyond it by the fix's accuracy (at least ZONE_MARGIN_M); an inaccurate fix decides nothing.
 */
export function zoneState(zone: SchoolZone, pos: { lat: number; lng: number; accuracyM?: number | null }, previous: boolean | null): boolean | null {
  const acc = pos.accuracyM && Number.isFinite(pos.accuracyM) ? pos.accuracyM : 0;
  if (acc > ZONE_MAX_ACCURACY_M) return previous;
  const d = distanceM(zone, pos);
  if (d <= zone.radiusM) return true;
  if (d > zone.radiusM + Math.max(ZONE_MARGIN_M, acc)) return false;
  return previous;
}

const nameOf = async (id: string) => (await db.query.users.findFirst({ where: eq(users.id, id), columns: { fullName: true } }))?.fullName ?? '';
const childLink = (studentId: string) => `/app/child/${studentId}?tab=location`;

/**
 * After a position is stored (services/location.ts): notices leaving and coming back. `viewers` — the
 * parents who may see the child's location now (the only people told). Returns the new state to keep.
 */
export async function trackZone(
  studentId: string,
  pos: { lat: number; lng: number; accuracyM?: number | null },
  previous: boolean | null,
  viewers: string[],
  now = new Date(),
): Promise<boolean | null> {
  const { zone } = await getSchoolZone();
  if (!zone) return null;
  const next = zoneState(zone, pos, previous);
  if (next === previous || next === null) return next;
  if (previous === true && next === false) {
    if (viewers.length && zoneActiveAt(zone, now)) await openExit(studentId, viewers, zone, now);
  } else if (previous === false && next === true) {
    await closeExits(studentId, viewers, now);
  }
  return next;
}

async function openExit(studentId: string, viewers: string[], zone: SchoolZone, now: Date) {
  const dayStart = new Date(now.getTime() - 86_400_000);
  const today = await db
    .select({ id: locationZoneExits.id })
    .from(locationZoneExits)
    .where(and(eq(locationZoneExits.studentId, studentId), gte(locationZoneExits.exitedAt, dayStart)));
  if (today.length >= ZONE_EXITS_PER_DAY) return;
  const studentName = await nameOf(studentId);
  const time = schoolClock(now).time;
  const ids = await db.transaction(async (tx) => {
    // Not written to the audit log: the school's staff read it, and when a child left the school is theirs
    // and their parents' only. This row (deleted after a week) is the record.
    const [row] = await tx.insert(locationZoneExits).values({ studentId, exitedAt: now }).returning({ id: locationZoneExits.id });
    return createNotifications(tx, [
      ...viewers.map(
        (parentId): NotificationInput => ({
          userId: parentId,
          kind: 'location.zone_exit',
          title: 'Maktab hududidan chiqdi — ruxsat berasizmi?',
          body: `${studentName} ${time} da maktab hududidan (radius ${zone.radiusM} m) chiqdi. Ruxsat berasizmi? Javob: «Ruxsat beraman» yoki «Ruxsat bermayman» — farzandingiz sahifasi → Joylashuv (sayt, ilova) yoki shu xabardagi tugmalar (Telegram).`,
          link: `${childLink(studentId)}&exit=${row!.id}`,
          dedupeKey: `zone-exit:${row!.id}:${parentId}`,
        }),
      ),
      {
        userId: studentId,
        kind: 'location.zone',
        title: 'Maktab hududidan chiqdingiz',
        body: 'Ota-onangizdan ruxsat so‘raldi. Javobi shu yerda va «Joylashuv» bo‘limida ko‘rinadi.',
        link: '/app/profile',
        dedupeKey: `zone-exit-self:${row!.id}`,
      },
    ]);
  });
  dispatchNotifications(ids);
  await publishToUsers([...viewers, studentId], 'location', { studentId });
}

async function closeExits(studentId: string, viewers: string[], now: Date) {
  const open = await db
    .update(locationZoneExits)
    .set({ status: 'returned', returnedAt: now })
    .where(and(eq(locationZoneExits.studentId, studentId), inArray(locationZoneExits.status, ['pending', 'allowed', 'denied']), gte(locationZoneExits.exitedAt, new Date(now.getTime() - 86_400_000))))
    .returning({ id: locationZoneExits.id });
  if (!open.length || !viewers.length) return;
  const studentName = await nameOf(studentId);
  const time = schoolClock(now).time;
  const ids = await db.transaction((tx) =>
    createNotifications(
      tx,
      viewers.map((parentId) => ({
        userId: parentId,
        kind: 'location.zone',
        title: 'Maktab hududiga qaytdi',
        body: `${studentName} ${time} da maktab hududiga qaytdi.`,
        link: childLink(studentId),
        dedupeKey: `zone-back:${open[0]!.id}:${parentId}`,
      })),
    ),
  );
  dispatchNotifications(ids);
  await publishToUsers([...viewers, studentId], 'location', { studentId });
}

export type ZoneExitView = { id: string; exitedAt: Date; status: ZoneExitStatus; answeredAt: Date | null; answeredByName: string | null; returnedAt: Date | null };

/** The last day's exits of one child (newest first) — for the child's parents who see the location, and the child. */
export async function recentZoneExits(studentId: string, now = new Date()): Promise<ZoneExitView[]> {
  const rows = await db
    .select({
      id: locationZoneExits.id,
      exitedAt: locationZoneExits.exitedAt,
      status: locationZoneExits.status,
      answeredAt: locationZoneExits.answeredAt,
      answeredByName: users.fullName,
      returnedAt: locationZoneExits.returnedAt,
    })
    .from(locationZoneExits)
    .leftJoin(users, eq(users.id, locationZoneExits.answeredBy))
    .where(and(eq(locationZoneExits.studentId, studentId), gte(locationZoneExits.exitedAt, new Date(now.getTime() - 86_400_000))))
    .orderBy(desc(locationZoneExits.exitedAt))
    .limit(ZONE_EXITS_PER_DAY);
  return rows.map((r) => ({ ...r, status: r.status as ZoneExitStatus, answeredByName: r.answeredByName ?? null }));
}

/**
 * A parent answers «Ruxsat beraman» / «Ruxsat bermayman». `viewers` must already be the parents who may see
 * the child's location now (checked by the caller); a later answer replaces an earlier one. The child is
 * told the answer, the other parents who see the location are told who answered what.
 */
export async function answerZoneExit(parent: { id: string; role: string }, exitId: string, allow: boolean, viewers: string[], now = new Date()) {
  if (parent.role !== 'parent') throw forbidden();
  const exit = await db.query.locationZoneExits.findFirst({ where: eq(locationZoneExits.id, exitId) });
  if (!exit || !viewers.includes(parent.id)) throw notFound('So‘rov topilmadi');
  if (exit.status === 'returned') throw conflict('Farzandingiz maktab hududiga qaytgan — javob kerak emas', 'zone_returned');
  if (now.getTime() - exit.exitedAt.getTime() > 86_400_000) throw conflict('Bu so‘rov eskirgan', 'zone_expired');
  const [parentName, studentName] = await Promise.all([nameOf(parent.id), nameOf(exit.studentId)]);
  const status: ZoneExitStatus = allow ? 'allowed' : 'denied';
  const ids = await db.transaction(async (tx: Tx) => {
    // Kept in the exit's own row only (who and when) — never in the audit log the staff read.
    await tx.update(locationZoneExits).set({ status, answeredBy: parent.id, answeredAt: now }).where(eq(locationZoneExits.id, exitId));
    return createNotifications(tx, [
      {
        userId: exit.studentId,
        kind: 'location.zone',
        title: allow ? 'Ota-onangiz ruxsat berdi' : 'Ota-onangiz ruxsat bermadi',
        body: allow ? `${parentName} maktab hududidan chiqishingizga ruxsat berdi.` : `${parentName} ruxsat bermadi — iltimos, maktabga qayting yoki ota-onangiz bilan bog‘laning.`,
        link: '/app/profile',
        dedupeKey: `zone-ans:${exitId}:${now.getTime()}`,
      },
      ...viewers
        .filter((id) => id !== parent.id)
        .map((id) => ({
          userId: id,
          kind: 'location.zone',
          title: allow ? 'Ruxsat berildi' : 'Ruxsat berilmadi',
          body: `${parentName} ${studentName}ning maktab hududidan chiqishiga ${allow ? 'ruxsat berdi' : 'ruxsat bermadi'}.`,
          link: childLink(exit.studentId),
          dedupeKey: `zone-ans:${exitId}:${now.getTime()}:${id}`,
        })),
    ]);
  });
  dispatchNotifications(ids);
  await publishToUsers([...viewers, exit.studentId], 'location', { studentId: exit.studentId });
  return { id: exitId, status, studentId: exit.studentId };
}

/** Forgets the child's exits (sharing stopped and everything deleted, consent withdrawn by everyone). */
export async function deleteZoneExits(tx: Tx | typeof db, studentId: string) {
  await tx.delete(locationZoneExits).where(eq(locationZoneExits.studentId, studentId));
}

/** Background clean-up: exits older than a week. */
export async function purgeZoneExits(now = new Date()): Promise<number> {
  const res = await db
    .delete(locationZoneExits)
    .where(lt(locationZoneExits.exitedAt, new Date(now.getTime() - ZONE_KEEP_MS)))
    .returning({ id: locationZoneExits.id });
  return res.length;
}
