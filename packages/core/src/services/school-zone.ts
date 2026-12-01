/**
 * The school's area («Maktab hududi»): its centre and radius, set by the school's administrator, and the
 * hours and weekdays it applies (school clock).
 *
 * With a child's location consent (services/location.ts) each position the child's phone sends is compared
 * with the area. One clear outside fix makes an `uncertain` exit (nobody is told); a second clear outside
 * fix in a row makes it reliable (`pending`): the homeroom teacher of the child's class is asked at once —
 * name, class, time, accuracy, last update and a map of the exit point (for that teacher only) — with two
 * answers: HA («ruxsat bilan chiqdi, uyga qaytyapti») and YO‘Q («ruxsat yo‘q, tekshirish kerak»). The
 * parents who see the child's location get the answer's message; the decision is stored and audited. A GPS
 * event alone never brands a child as truant. With no homeroom teacher, or no answer in 20 minutes, the
 * parents are told the plain fact. Coming back inside closes it. The child is told what happens (no hidden
 * tracking). Exits are deleted after a week; the latest position is kept as before (no history).
 *
 * Reliability: a fix less accurate than 150 m decides nothing; outside means beyond the radius by the fix's
 * own accuracy (at least 25 m); a jump faster than 50 m/s from the previous fix is GPS noise, not movement.
 */
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { db, requireSchoolId, type Tx } from '../db/index.js';
import { auditLogs, classes, locationZoneExits, schoolSettings, studentProfiles, users } from '../db/schema.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { schoolClock } from '../lib/time.js';
import { audit } from './audit.js';
import { publishToUsers } from './events.js';
import { createNotifications, dispatchNotifications, type NotificationInput } from './notifications.js';

export type SchoolZone = { lat: number; lng: number; radiusM: number; fromMin: number; toMin: number; days: number };
export type ZoneHours = { fromMin: number; toMin: number; days: number };
export type ZoneExitStatus = 'uncertain' | 'pending' | 'allowed' | 'denied' | 'returned';
export type Fix = { lat: number; lng: number; accuracyM?: number | null };

export const ZONE_MIN_RADIUS_M = 50;
export const ZONE_MAX_RADIUS_M = 5000;
/** A fix less accurate than this decides nothing. */
export const ZONE_MAX_ACCURACY_M = 150;
/** Beyond the radius by at least this much (or by the fix's accuracy, if larger) to count as outside. */
export const ZONE_MARGIN_M = 25;
/** Faster than this from the previous fix (180 km/h): a GPS jump, not movement. */
export const ZONE_MAX_SPEED_MS = 50;
/** Clear outside fixes in a row that make a reliable exit. */
export const ZONE_CONFIRM_FIXES = 2;
/** At most this many exits a day per child reach the homeroom teacher (a child pacing at the gate is not spam). */
export const ZONE_EXITS_PER_DAY = 6;
/** No answer from the homeroom teacher in this long: the parents are told the plain fact. */
export const ZONE_TEACHER_WAIT_MS = 20 * 60_000;
/** Exits are deleted after this long. */
export const ZONE_KEEP_MS = 7 * 86_400_000;
/** Monday–Saturday. */
export const ZONE_DEFAULT_DAYS = 63;
export const WEEKDAYS = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];
const DAY_MS = 86_400_000;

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

/**
 * The area's change history (newest first, from the audit log): who changed it, when, the radius and hours
 * — what the audit keeps (no positions of anyone).
 */
export async function zoneHistory(limit = 20) {
  const rows = await db
    .select({ at: auditLogs.createdAt, action: auditLogs.action, meta: auditLogs.meta, actorName: users.fullName })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.actorId))
    .where(and(eq(auditLogs.entity, 'school'), eq(auditLogs.entityId, requireSchoolId()), inArray(auditLogs.action, ['school.zone', 'school.zone_clear'])))
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(Math.min(Math.max(limit, 1), 100));
  return {
    items: rows.map((r) => ({
      at: r.at,
      cleared: r.action === 'school.zone_clear',
      actorName: r.actorName ?? null,
      radiusM: typeof r.meta?.radiusM === 'number' ? r.meta.radiusM : null,
      hours: typeof r.meta?.hours === 'string' ? r.meta.hours : null,
    })),
  };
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
 * One fix against the area: `in`, `out`, or `unsure` (too inaccurate, inside the margin, or a jump from the
 * previous fix) — `unsure` changes nothing.
 */
export function zoneFix(zone: SchoolZone, pos: Fix & { at: Date }, previous?: { lat: number; lng: number; at: Date } | null): 'in' | 'out' | 'unsure' {
  const acc = pos.accuracyM && Number.isFinite(pos.accuracyM) ? pos.accuracyM : 0;
  if (acc > ZONE_MAX_ACCURACY_M) return 'unsure';
  if (previous) {
    const seconds = (pos.at.getTime() - previous.at.getTime()) / 1000;
    if (seconds > 0 && distanceM(previous, pos) / seconds > ZONE_MAX_SPEED_MS) return 'unsure';
  }
  const d = distanceM(zone, pos);
  if (d <= zone.radiusM) return 'in';
  if (d > zone.radiusM + Math.max(ZONE_MARGIN_M, acc)) return 'out';
  return 'unsure';
}

export type ZoneTrack = { zoneInside: boolean | null; zoneOutsideCount: number };
type Before = { zoneInside: boolean | null; zoneOutsideCount: number; lat: number; lng: number; recordedAt: Date } | null | undefined;

const nameOf = async (id: string) => (await db.query.users.findFirst({ where: eq(users.id, id), columns: { fullName: true } }))?.fullName ?? '';
const clock = (d: Date) => schoolClock(d).time;
const childLink = (studentId: string) => `/app/child/${studentId}?tab=location`;
const teacherLink = (exitId: string) => `/app/zone-exits?exit=${exitId}`;

/** The child's class and its homeroom teacher (null: no class, or the class has none). */
async function classOf(studentId: string): Promise<{ classId: string | null; className: string | null; teacherId: string | null }> {
  const [row] = await db
    .select({ classId: classes.id, className: classes.name, teacherId: classes.homeroomTeacherId })
    .from(studentProfiles)
    .leftJoin(classes, eq(classes.id, studentProfiles.classId))
    .where(eq(studentProfiles.userId, studentId))
    .limit(1);
  return { classId: row?.classId ?? null, className: row?.className ?? null, teacherId: row?.teacherId ?? null };
}

/**
 * After a fix is stored (services/location.ts): notices leaving and coming back. `viewers` — the parents
 * who may see the child's location now. Returns the state to keep with the position.
 */
export async function trackZone(studentId: string, pos: Fix, before: Before, viewers: string[], now = new Date()): Promise<ZoneTrack> {
  const { zone } = await getSchoolZone();
  if (!zone) return { zoneInside: null, zoneOutsideCount: 0 };
  const fix = zoneFix(zone, { ...pos, at: now }, before ? { lat: before.lat, lng: before.lng, at: before.recordedAt } : null);
  const inside = before?.zoneInside ?? null;
  const count = before?.zoneOutsideCount ?? 0;
  if (fix === 'unsure') return { zoneInside: inside, zoneOutsideCount: count };
  if (fix === 'in') {
    if (inside === false || count > 0) await closeExits(studentId, viewers, now);
    return { zoneInside: true, zoneOutsideCount: 0 };
  }
  // A clear outside fix.
  if (inside === null) return { zoneInside: false, zoneOutsideCount: 0 }; // the first fix only says where the child is
  if (inside === false) return { zoneInside: false, zoneOutsideCount: Math.min(count + 1, 100) };
  const next = count + 1;
  const active = zoneActiveAt(zone, now);
  if (next < ZONE_CONFIRM_FIXES) {
    if (active) await openUncertain(studentId, pos, now);
    return { zoneInside: true, zoneOutsideCount: next };
  }
  if (active) await confirmExit(studentId, pos, viewers, now);
  return { zoneInside: false, zoneOutsideCount: next };
}

/** The child's exit still open (not back inside), from the last day. */
async function openExitOf(studentId: string, now: Date) {
  const [row] = await db
    .select()
    .from(locationZoneExits)
    .where(
      and(
        eq(locationZoneExits.studentId, studentId),
        inArray(locationZoneExits.status, ['uncertain', 'pending', 'allowed', 'denied']),
        gte(locationZoneExits.exitedAt, new Date(now.getTime() - DAY_MS)),
      ),
    )
    .orderBy(desc(locationZoneExits.exitedAt))
    .limit(1);
  return row;
}

async function openUncertain(studentId: string, pos: Fix, now: Date) {
  if (await openExitOf(studentId, now)) return;
  await db.insert(locationZoneExits).values({
    studentId,
    exitedAt: now,
    status: 'uncertain',
    exitLat: Math.round(pos.lat * 1e5) / 1e5,
    exitLng: Math.round(pos.lng * 1e5) / 1e5,
    exitAccuracyM: pos.accuracyM ?? null,
  });
}

async function confirmExit(studentId: string, pos: Fix, viewers: string[], now: Date) {
  const open = await openExitOf(studentId, now);
  if (open && open.status !== 'uncertain') return; // already reported
  const today = await db
    .select({ id: locationZoneExits.id })
    .from(locationZoneExits)
    .where(and(eq(locationZoneExits.studentId, studentId), isNotNull(locationZoneExits.confirmedAt), gte(locationZoneExits.exitedAt, new Date(now.getTime() - DAY_MS))));
  if (today.length >= ZONE_EXITS_PER_DAY) return;
  const { classId, className, teacherId } = await classOf(studentId);
  const studentName = await nameOf(studentId);
  const exitedAt = open?.exitedAt ?? now;
  const accuracy = Math.round(pos.accuracyM ?? open?.exitAccuracyM ?? 0);
  // Not written to the audit log: an automatic GPS event is not a decision (the homeroom teacher's answer is).
  const ids = await db.transaction(async (tx) => {
    let id = open?.id;
    const point = { exitLat: open?.exitLat ?? Math.round(pos.lat * 1e5) / 1e5, exitLng: open?.exitLng ?? Math.round(pos.lng * 1e5) / 1e5, exitAccuracyM: open?.exitAccuracyM ?? pos.accuracyM ?? null };
    const set = { status: 'pending', confirmedAt: now, classId, teacherId, ...point, parentsNotifiedAt: teacherId ? null : now };
    if (id) await tx.update(locationZoneExits).set(set).where(eq(locationZoneExits.id, id));
    else
      id = (
        await tx
          .insert(locationZoneExits)
          .values({ studentId, exitedAt, ...set })
          .returning({ id: locationZoneExits.id })
      )[0]!.id;
    const out: NotificationInput[] = [];
    const who = className ? `${studentName} (${className})` : studentName;
    if (teacherId)
      out.push({
        userId: teacherId,
        kind: 'location.zone_teacher',
        title: 'Maktab hududidan chiqdi — ruxsat bilanmi?',
        body: `${who} ${clock(exitedAt)} da maktab hududidan chiqdi (aniqlik ±${accuracy} m, oxirgi yangilanish ${clock(now)}). Dars tugadimi, ruxsat bilan chiqdimi? HA — ruxsat bilan, uyga qaytyapti; YO‘Q — ruxsat yo‘q, tekshirish kerak.`,
        link: teacherLink(id),
        dedupeKey: `zone-teacher:${id}`,
      });
    else
      out.push(
        ...viewers.map((parentId) => ({
          userId: parentId,
          kind: 'location.zone',
          title: 'Maktab hududidan chiqdi',
          body: `Farzandingiz ${studentName} maktab hududidan ${clock(exitedAt)} da chiqdi. Sinfiga sinf rahbari biriktirilmagan — iltimos, maktab bilan bog‘laning. Oxirgi joylashuv yangilanishi: ${clock(now)}.`,
          link: childLink(studentId),
          dedupeKey: `zone-exit:${id}:${parentId}`,
        })),
      );
    out.push({
      userId: studentId,
      kind: 'location.zone',
      title: 'Maktab hududidan chiqdingiz',
      body: teacherId ? 'Sinf rahbaringizga xabar berildi.' : 'Ota-onangizga xabar berildi.',
      link: '/app/profile',
      dedupeKey: `zone-exit-self:${id}`,
    });
    return createNotifications(tx, out);
  });
  dispatchNotifications(ids);
  await publishToUsers([...viewers, studentId, ...(teacherId ? [teacherId] : [])], 'location', { studentId });
}

async function closeExits(studentId: string, viewers: string[], now: Date) {
  const closed = await db
    .update(locationZoneExits)
    .set({ status: 'returned', returnedAt: now })
    .where(
      and(
        eq(locationZoneExits.studentId, studentId),
        inArray(locationZoneExits.status, ['uncertain', 'pending', 'allowed', 'denied']),
        gte(locationZoneExits.exitedAt, new Date(now.getTime() - DAY_MS)),
      ),
    )
    .returning();
  const told = closed.filter((x) => x.confirmedAt);
  if (!told.length) return;
  const studentName = await nameOf(studentId);
  const out: NotificationInput[] = [];
  for (const x of told) {
    // The homeroom teacher who has not answered yet: no answer is needed any more.
    if (x.teacherId && !x.answeredAt)
      out.push({
        userId: x.teacherId,
        kind: 'location.zone',
        title: 'Maktab hududiga qaytdi',
        body: `${studentName} ${clock(now)} da maktab hududiga qaytdi — javob kerak emas.`,
        link: teacherLink(x.id),
        dedupeKey: `zone-back-t:${x.id}`,
      });
    if (x.parentsNotifiedAt)
      out.push(
        ...viewers.map((parentId) => ({
          userId: parentId,
          kind: 'location.zone',
          title: 'Maktab hududiga qaytdi',
          body: `Farzandingiz ${studentName} ${clock(now)} da maktab hududiga qaytdi.`,
          link: childLink(studentId),
          dedupeKey: `zone-back:${x.id}:${parentId}`,
        })),
      );
  }
  if (!out.length) return;
  const ids = await db.transaction((tx) => createNotifications(tx, out));
  dispatchNotifications(ids);
  await publishToUsers([...viewers, studentId, ...told.flatMap((x) => (x.teacherId ? [x.teacherId] : []))], 'location', { studentId });
}

export type ZoneExitView = { id: string; exitedAt: Date; status: ZoneExitStatus; answeredAt: Date | null; answeredByName: string | null; returnedAt: Date | null };

/** The last day's reported exits of one child (newest first) — for the child's parents who see the location, and the child. */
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
    .where(and(eq(locationZoneExits.studentId, studentId), isNotNull(locationZoneExits.confirmedAt), gte(locationZoneExits.exitedAt, new Date(now.getTime() - DAY_MS))))
    .orderBy(desc(locationZoneExits.exitedAt))
    .limit(ZONE_EXITS_PER_DAY);
  return rows.map((r) => ({ ...r, status: r.status as ZoneExitStatus, answeredByName: r.answeredByName ?? null }));
}

/** Is this teacher the one to answer about this child (asked then, or the class's homeroom teacher now)? */
async function answersFor(teacherId: string, exit: { studentId: string; teacherId: string | null }) {
  if (exit.teacherId === teacherId) return true;
  return (await classOf(exit.studentId)).teacherId === teacherId;
}

/**
 * The homeroom teacher's exits: the last week's reported exits of their class's children — name, class,
 * time, accuracy, the exit point (this teacher's map of that moment only — never a live position), status.
 */
export async function teacherZoneExits(teacher: { id: string; role: string }, now = new Date()) {
  if (teacher.role !== 'teacher') throw forbidden();
  const student = users;
  const rows = await db
    .select({
      id: locationZoneExits.id,
      studentId: locationZoneExits.studentId,
      studentName: student.fullName,
      className: classes.name,
      exitedAt: locationZoneExits.exitedAt,
      confirmedAt: locationZoneExits.confirmedAt,
      status: locationZoneExits.status,
      accuracyM: locationZoneExits.exitAccuracyM,
      lat: locationZoneExits.exitLat,
      lng: locationZoneExits.exitLng,
      answeredAt: locationZoneExits.answeredAt,
      returnedAt: locationZoneExits.returnedAt,
    })
    .from(locationZoneExits)
    .innerJoin(student, eq(student.id, locationZoneExits.studentId))
    .leftJoin(studentProfiles, eq(studentProfiles.userId, locationZoneExits.studentId))
    .leftJoin(classes, eq(classes.id, studentProfiles.classId))
    .where(
      and(
        isNotNull(locationZoneExits.confirmedAt),
        gte(locationZoneExits.exitedAt, new Date(now.getTime() - ZONE_KEEP_MS)),
        or(eq(locationZoneExits.teacherId, teacher.id), eq(classes.homeroomTeacherId, teacher.id)),
      ),
    )
    .orderBy(desc(locationZoneExits.exitedAt))
    .limit(100);
  const { zone } = await getSchoolZone();
  // Which classes this teacher leads — a teacher who leads none is told why the list stays empty.
  const led = await db.select({ name: classes.name }).from(classes).where(eq(classes.homeroomTeacherId, teacher.id)).orderBy(classes.name);
  return {
    zone: zone ? { lat: zone.lat, lng: zone.lng, radiusM: zone.radiusM, hours: zoneHoursLabel(zone) } : null,
    homeroomClasses: led.map((c) => c.name),
    items: rows.map((r) => ({ ...r, status: r.status as ZoneExitStatus })),
  };
}

/**
 * The homeroom teacher answers: HA (`approved`: left with permission, going home) or YO‘Q (no permission,
 * to be checked). Stored and audited; the parents (`viewers` — those who may see the child's location) get
 * the matching message, the child is told. A later answer replaces an earlier one; none after coming back.
 */
export async function decideZoneExit(teacher: { id: string; role: string }, exitId: string, approved: boolean, viewers: string[], now = new Date()) {
  if (teacher.role !== 'teacher') throw forbidden();
  const exit = await db.query.locationZoneExits.findFirst({ where: eq(locationZoneExits.id, exitId) });
  if (!exit || !exit.confirmedAt || !(await answersFor(teacher.id, exit))) throw notFound('Hodisa topilmadi');
  if (exit.status === 'returned') throw conflict('O‘quvchi maktab hududiga qaytgan — javob kerak emas', 'zone_returned');
  if (now.getTime() - exit.exitedAt.getTime() > DAY_MS) throw conflict('Bu hodisa eskirgan', 'zone_expired');
  const studentName = await nameOf(exit.studentId);
  const status: ZoneExitStatus = approved ? 'allowed' : 'denied';
  const at = clock(exit.exitedAt);
  const ids = await db.transaction(async (tx: Tx) => {
    await tx.update(locationZoneExits).set({ status, answeredBy: teacher.id, answeredAt: now, parentsNotifiedAt: now }).where(eq(locationZoneExits.id, exitId));
    // The decision is a person's act: written to the audit log (no coordinates in it).
    await audit(tx, teacher.id, approved ? 'zone.exit_approved' : 'zone.exit_denied', 'user', exit.studentId, { exitId });
    return createNotifications(tx, [
      ...viewers.map(
        (parentId): NotificationInput =>
          approved
            ? {
                userId: parentId,
                kind: 'location.zone',
                title: 'Farzandingiz uyga qaytmoqda',
                body: `Farzandingiz ${studentName} maktab hududidan ${at} da ruxsat bilan chiqdi. Sinf rahbari uning uyga qaytayotganini tasdiqladi. Oxirgi joylashuv yangilanishi: ${clock(now)}.`,
                link: childLink(exit.studentId),
                dedupeKey: `zone-ans:${exitId}:a:${parentId}`,
              }
            : {
                userId: parentId,
                kind: 'location.zone',
                title: 'Diqqat: darsdan ruxsatsiz chiqish',
                body: `Farzandingiz ${studentName} maktab hududidan ${at} da chiqib ketgani aniqlandi. Sinf rahbari bu holatni ruxsatsiz chiqish ehtimoli sifatida tekshirmoqda. Iltimos, maktab bilan bog‘laning.`,
                link: childLink(exit.studentId),
                dedupeKey: `zone-ans:${exitId}:d:${parentId}`,
              },
      ),
      {
        userId: exit.studentId,
        kind: 'location.zone',
        title: approved ? 'Sinf rahbaringiz chiqishingizni tasdiqladi' : 'Ruxsatsiz chiqish deb belgilandi',
        body: approved ? 'Sinf rahbaringiz maktab hududidan ruxsat bilan chiqqaningizni tasdiqladi.' : 'Sinf rahbaringiz chiqishingizni ruxsatsiz deb belgiladi — ota-onangizga xabar berildi.',
        link: '/app/profile',
        dedupeKey: `zone-ans-self:${exitId}:${status}`,
      },
    ]);
  });
  dispatchNotifications(ids);
  await publishToUsers([...viewers, exit.studentId, teacher.id], 'location', { studentId: exit.studentId });
  return { id: exitId, status, studentId: exit.studentId };
}

/**
 * Background: reported exits the homeroom teacher has not answered in 20 minutes — the parents who see the
 * location are told the plain fact (once). `viewersOf` gives those parents (services/location.ts).
 */
export async function notifyUnansweredExits(viewersOf: (studentId: string) => Promise<string[]>, now = new Date()): Promise<number> {
  const due = await db
    .select()
    .from(locationZoneExits)
    .where(
      and(
        eq(locationZoneExits.status, 'pending'),
        isNull(locationZoneExits.parentsNotifiedAt),
        isNotNull(locationZoneExits.confirmedAt),
        lt(locationZoneExits.confirmedAt, new Date(now.getTime() - ZONE_TEACHER_WAIT_MS)),
      ),
    );
  let sent = 0;
  for (const x of due) {
    const viewers = await viewersOf(x.studentId);
    const studentName = await nameOf(x.studentId);
    const ids = await db.transaction(async (tx) => {
      const claimed = await tx
        .update(locationZoneExits)
        .set({ parentsNotifiedAt: now })
        .where(and(eq(locationZoneExits.id, x.id), isNull(locationZoneExits.parentsNotifiedAt)))
        .returning({ id: locationZoneExits.id });
      if (!claimed.length) return [];
      return createNotifications(
        tx,
        viewers.map((parentId) => ({
          userId: parentId,
          kind: 'location.zone',
          title: 'Maktab hududidan chiqdi',
          body: `Farzandingiz ${studentName} maktab hududidan ${clock(x.exitedAt)} da chiqdi. Sinf rahbari hali javob bermadi — kerak bo‘lsa maktab bilan bog‘laning.`,
          link: childLink(x.studentId),
          dedupeKey: `zone-wait:${x.id}:${parentId}`,
        })),
      );
    });
    dispatchNotifications(ids);
    sent += ids.length;
  }
  return sent;
}

/** Forgets the child's exits (the child's account or every parent's consent is gone). */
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
