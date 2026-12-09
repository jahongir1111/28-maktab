/**
 * Live broadcasts by the school's administration (docs/LIVE.md).
 *
 * An administrator (the director included) goes on air from their profile — with a phone's camera (front or
 * back) or a computer's webcam — for the whole school or for chosen classes, and chooses who is told and may
 * watch: the students, the teachers, the parents (of the chosen classes' students). Everyone in that audience
 * gets a notification (website, app, Telegram) and open pages show the stream at once; nobody else can open
 * it or its recording. The video is one-way, through the website itself (live-relay.ts) or through LiveKit
 * where one is set up. When «Yozib olish» was chosen at the start the host's page records it; the recording
 * is open to the same audience without Premium and kept for the school's lesson-recording days.
 *
 * One broadcast is on air per school at a time; one left open (a closed browser) closes itself after
 * BROADCAST_MAX_HOURS.
 */
import { and, desc, eq, gte, inArray, or, sql } from 'drizzle-orm';
import { db, requireSchoolId } from '../db/index.js';
import { classes, parentLinks, schoolBroadcasts, studentProfiles, teachingAssignments, users } from '../db/schema.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import type { Actor } from './access.js';
import { audit } from './audit.js';
import { publishToUsers } from './events.js';
import { attendanceOf, closeRoom, joinToken, markPresence } from './live.js';
import { openRecording } from './live-recordings.js';
import { createNotifications, dispatchNotifications } from './notifications.js';

type Broadcast = typeof schoolBroadcasts.$inferSelect;
type Who = Actor & { fullName?: string };

/** A broadcast nobody ended (a closed browser) closes itself after this long. */
export const BROADCAST_MAX_HOURS = 6;
/** Where a notification leads: the broadcast's page (its «Ko‘rish» opens the stream; later, its recording). */
const pagePath = (id: string) => `/app/broadcasts/${id}`;

export type BroadcastInput = {
  title: string;
  scope: 'school' | 'classes';
  classIds?: string[];
  students: boolean;
  teachers: boolean;
  parents: boolean;
  record?: boolean;
};

// ---------------------------------------------------------------- the audience

/** Everyone the broadcast is for (active accounts), the host excluded. */
async function audienceIds(b: Broadcast): Promise<string[]> {
  const ids = new Set<string>();
  const inClasses = b.scope === 'classes';
  if (inClasses && !b.classIds.length) return [];
  if (b.toStudents) {
    const rows = await db
      .select({ id: users.id })
      .from(users)
      .innerJoin(studentProfiles, eq(studentProfiles.userId, users.id))
      .where(and(eq(users.role, 'student'), eq(users.isActive, true), inClasses ? inArray(studentProfiles.classId, b.classIds) : undefined));
    for (const r of rows) ids.add(r.id);
  }
  if (b.toTeachers) {
    if (inClasses) {
      const taught = await db.selectDistinct({ id: teachingAssignments.teacherId }).from(teachingAssignments).where(inArray(teachingAssignments.classId, b.classIds));
      const homeroom = await db.select({ id: classes.homeroomTeacherId }).from(classes).where(inArray(classes.id, b.classIds));
      const candidates = [...new Set([...taught.map((r) => r.id), ...homeroom.map((r) => r.id)].filter((x): x is string => Boolean(x)))];
      if (candidates.length) {
        const active = await db
          .select({ id: users.id })
          .from(users)
          .where(and(inArray(users.id, candidates), eq(users.role, 'teacher'), eq(users.isActive, true)));
        for (const r of active) ids.add(r.id);
      }
    } else {
      const rows = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'teacher'), eq(users.isActive, true)));
      for (const r of rows) ids.add(r.id);
    }
  }
  if (b.toParents) {
    const links = await db
      .selectDistinct({ id: parentLinks.parentId })
      .from(parentLinks)
      .innerJoin(studentProfiles, eq(studentProfiles.userId, parentLinks.studentId))
      .innerJoin(users, eq(users.id, parentLinks.studentId))
      .where(and(eq(users.isActive, true), inClasses ? inArray(studentProfiles.classId, b.classIds) : undefined));
    const candidates = links.map((r) => r.id);
    if (candidates.length) {
      const active = await db
        .select({ id: users.id })
        .from(users)
        .where(and(inArray(users.id, candidates), eq(users.isActive, true)));
      for (const r of active) ids.add(r.id);
    }
  }
  if (b.hostId) ids.delete(b.hostId);
  return [...ids];
}

/** Is this person in the broadcast's audience? Administrators always are (they manage it). */
async function inAudience(actor: Actor, b: Broadcast): Promise<boolean> {
  if (actor.role === 'admin') return true;
  const inClasses = b.scope === 'classes';
  if (actor.role === 'student') {
    if (!b.toStudents) return false;
    if (!inClasses) return true;
    const p = await db.query.studentProfiles.findFirst({ where: eq(studentProfiles.userId, actor.id), columns: { classId: true } });
    return Boolean(p?.classId && b.classIds.includes(p.classId));
  }
  if (actor.role === 'teacher') {
    if (!b.toTeachers) return false;
    if (!inClasses) return true;
    if (!b.classIds.length) return false;
    const [t] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(teachingAssignments)
      .where(and(eq(teachingAssignments.teacherId, actor.id), inArray(teachingAssignments.classId, b.classIds)));
    if ((t?.n ?? 0) > 0) return true;
    const [h] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(classes)
      .where(and(eq(classes.homeroomTeacherId, actor.id), inArray(classes.id, b.classIds)));
    return (h?.n ?? 0) > 0;
  }
  if (actor.role === 'parent') {
    if (!b.toParents) return false;
    const kids = await db
      .select({ classId: studentProfiles.classId })
      .from(parentLinks)
      .innerJoin(studentProfiles, eq(studentProfiles.userId, parentLinks.studentId))
      .where(eq(parentLinks.parentId, actor.id));
    if (!kids.length) return false;
    return !inClasses || kids.some((k) => k.classId && b.classIds.includes(k.classId));
  }
  return false;
}

async function load(id: string): Promise<Broadcast> {
  const b = await db.query.schoolBroadcasts.findFirst({ where: eq(schoolBroadcasts.id, id) });
  if (!b) throw notFound('Efir topilmadi');
  return b;
}

/** The broadcast, if this person may see it (otherwise «not found» — nobody learns that it exists). */
async function visible(actor: Actor, id: string): Promise<Broadcast> {
  const b = await load(id);
  if (b.hostId !== actor.id && !(await inAudience(actor, b))) throw notFound('Efir topilmadi');
  return b;
}

async function classNames(ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const rows = await db.select({ id: classes.id, name: classes.name }).from(classes).where(inArray(classes.id, ids));
  const byId = new Map(rows.map((r) => [r.id, r.name]));
  return ids.map((i) => byId.get(i)).filter((x): x is string => Boolean(x));
}

/** «9-A, 9-B sinflari · o‘quvchilar, ota-onalar» — who the broadcast is for, in words. */
function audienceText(b: Broadcast, names: string[]): string {
  const roles = [b.toStudents && 'o‘quvchilar', b.toTeachers && 'o‘qituvchilar', b.toParents && 'ota-onalar'].filter(Boolean).join(', ');
  return `${b.scope === 'school' ? 'Butun maktab' : `${names.join(', ')} sinflari`} · ${roles}`;
}

async function present(actor: Actor, b: Broadcast) {
  const names = await classNames(b.classIds);
  const host = b.hostId ? await db.query.users.findFirst({ where: eq(users.id, b.hostId), columns: { fullName: true } }) : null;
  return {
    id: b.id,
    title: b.title,
    scope: b.scope as 'school' | 'classes',
    classIds: b.classIds,
    classNames: names,
    students: b.toStudents,
    teachers: b.toTeachers,
    parents: b.toParents,
    record: b.record,
    audience: audienceText(b, names),
    status: b.status as 'live' | 'ended',
    onAir: b.status === 'live',
    startedAt: b.startedAt,
    endedAt: b.endedAt,
    hostId: b.hostId,
    hostName: host?.fullName ?? null,
    /** host — the administrator who went on air (their device sends the video); manage — may end it, sees who watched. */
    role: b.hostId === actor.id ? ('host' as const) : ('viewer' as const),
    manage: actor.role === 'admin',
  };
}

// ---------------------------------------------------------------- going on air

/** An administrator goes on air now: the audience is told at once. */
export async function startBroadcast(actor: Who, input: BroadcastInput, now = new Date()) {
  if (actor.role !== 'admin') throw forbidden('Maktab efirini faqat ma’muriyat boshlaydi');
  const title = input.title.trim();
  if (title.length < 3) throw badRequest('Efir mavzusi kamida 3 belgi');
  if (!input.students && !input.teachers && !input.parents) throw badRequest('Kimlar ko‘rishini tanlang: o‘quvchilar, o‘qituvchilar yoki ota-onalar');
  const classIds = input.scope === 'classes' ? [...new Set(input.classIds ?? [])] : [];
  if (input.scope === 'classes') {
    if (!classIds.length) throw badRequest('Kamida bitta sinfni tanlang');
    const found = await db.select({ id: classes.id }).from(classes).where(inArray(classes.id, classIds));
    if (found.length !== classIds.length) throw badRequest('Tanlangan sinflardan biri topilmadi');
  }
  // One broadcast on air per school: the host's own one is rejoined; someone else's must end first.
  const open = await db.query.schoolBroadcasts.findFirst({ where: eq(schoolBroadcasts.status, 'live') });
  if (open) {
    if (open.hostId === actor.id) return { id: open.id, rejoined: true };
    throw conflict('Hozir boshqa ma’muriyat efiri davom etmoqda — avval u tugashi kerak', 'broadcast_on_air');
  }
  const row = await db.transaction(async (tx) => {
    const [b] = await tx
      .insert(schoolBroadcasts)
      .values({
        title,
        scope: input.scope,
        classIds,
        toStudents: input.students,
        toTeachers: input.teachers,
        toParents: input.parents,
        record: input.record ?? true,
        hostId: actor.id,
        status: 'live',
        startedAt: now,
      })
      .returning();
    await audit(tx, actor.id, 'broadcast.start', 'school_broadcast', b!.id, { scope: input.scope, classes: classIds.length });
    return b!;
  });
  const audience = await audienceIds(row);
  const names = await classNames(row.classIds);
  if (audience.length) {
    const ids = await db.transaction((tx) =>
      createNotifications(
        tx,
        audience.map((userId) => ({
          userId,
          kind: 'broadcast.started',
          title: 'Maktab jonli efiri boshlandi',
          body: `${title}\n${audienceText(row, names)}${row.record ? '\n⏺ Efir yozib olinmoqda.' : ''}`,
          link: pagePath(row.id),
          dedupeKey: `broadcast-live:${row.id}:${userId}`,
        })),
      ),
    );
    dispatchNotifications(ids);
  }
  await publishToUsers(audience, 'live', { kind: 'broadcast', id: row.id, state: 'started' });
  return { id: row.id, rejoined: false, audience: audience.length };
}

/** The administrator ends it (the host, or another administrator for a forgotten one): the room closes. */
export async function endBroadcast(actor: Who, id: string, now = new Date()) {
  if (actor.role !== 'admin') throw forbidden();
  const b = await load(id);
  if (b.status === 'ended') return;
  await db.transaction(async (tx) => {
    await tx.update(schoolBroadcasts).set({ status: 'ended', endedAt: now, updatedAt: now }).where(eq(schoolBroadcasts.id, id));
    await audit(tx, actor.id, 'broadcast.end', 'school_broadcast', id);
  });
  await closeRoom(requireSchoolId(), 'broadcast', id);
  await publishToUsers([...(await audienceIds(b)), ...(b.hostId ? [b.hostId] : [])], 'live', { kind: 'broadcast', id, state: 'ended' });
}

/** Entering: the host sends (their device's camera); everyone else of the audience watches. Only while on air. */
export async function joinBroadcast(actor: Who & { fullName: string }, id: string, now = new Date()) {
  const b = await visible(actor, id);
  if (b.status !== 'live') throw conflict('Efir tugagan', 'live_ended');
  const host = b.hostId === actor.id;
  const info = await joinToken({ schoolId: requireSchoolId(), kind: 'broadcast', refId: id, user: actor, liveRole: host ? 'host' : 'viewer' });
  await markPresence('broadcast', id, actor.id, now);
  return { ...info, title: b.title, startedAt: b.startedAt, record: b.record, recordingNow: Boolean(await openRecording('broadcast', id)) };
}

export async function broadcastPresence(actor: Actor, id: string, now = new Date()) {
  const b = await visible(actor, id);
  if (b.status !== 'live') return { live: false };
  await markPresence('broadcast', id, actor.id, now);
  return { live: true };
}

/** The stream through the website (live-relay.ts) and the recording: only the host's device, only on air. */
export async function assertBroadcastHostOnAir(actor: Actor, id: string) {
  const b = await load(id);
  if (b.hostId !== actor.id) throw forbidden('Efirni faqat uni boshlagan ma’muriyat xodimi uzatadi');
  if (b.status !== 'live') throw conflict('Efir tugagan', 'not_on_air');
  return b;
}

/** Only the host records, only on air, only when «Yozib olish» was chosen at the start. */
export async function assertCanRecordBroadcast(actor: Actor, id: string) {
  const b = await assertBroadcastHostOnAir(actor, id);
  if (!b.record) throw forbidden('Bu efir yozib olinmaydi (boshlashda tanlanmagan)', 'recording_not_announced');
}

/** May this person watch the stream? Returns whether it is on air; writes nothing. */
export async function canWatchBroadcast(actor: Actor, id: string): Promise<boolean> {
  const b = await visible(actor, id);
  return b.status === 'live';
}

/** For services/recording-access.ts: the audience may watch the recording (no Premium needed); administrators manage it. */
export async function broadcastForRecording(actor: Actor, id: string): Promise<{ staff: boolean } | null> {
  const b = await db.query.schoolBroadcasts.findFirst({ where: eq(schoolBroadcasts.id, id) });
  if (!b) return null;
  if (actor.role === 'admin') return { staff: true };
  return (await inAudience(actor, b)) ? { staff: false } : null;
}

// ---------------------------------------------------------------- reading

export async function getBroadcast(actor: Actor, id: string) {
  return present(actor, await visible(actor, id));
}

/** The broadcasts this person may see, newest first (the last 90 days): on air first. */
export async function listBroadcasts(actor: Actor, now = new Date()) {
  const since = new Date(now.getTime() - 90 * 86_400_000);
  const rows = await db
    .select()
    .from(schoolBroadcasts)
    .where(or(eq(schoolBroadcasts.status, 'live'), gte(schoolBroadcasts.startedAt, since)))
    .orderBy(desc(schoolBroadcasts.startedAt))
    .limit(100);
  const out = [];
  for (const b of rows) if (b.hostId === actor.id || (await inAudience(actor, b))) out.push(await present(actor, b));
  return { items: out.sort((a, b) => Number(b.onAir) - Number(a.onAir)) };
}

/** Who watched (an administrator): the room's heartbeats, with names and roles, longest first. */
export async function broadcastAttendance(actor: Actor, id: string) {
  if (actor.role !== 'admin') throw forbidden();
  const b = await load(id);
  // The host's own device is not a viewer.
  const rows = (await attendanceOf('broadcast', id)).filter((r) => r.userId !== b.hostId);
  if (!rows.length) return [];
  const people = await db
    .select({ id: users.id, fullName: users.fullName, role: users.role })
    .from(users)
    .where(
      inArray(
        users.id,
        rows.map((r) => r.userId),
      ),
    );
  const byId = new Map(people.map((p) => [p.id, p]));
  return rows.map((r) => ({ ...r, fullName: byId.get(r.userId)?.fullName ?? '—', role: byId.get(r.userId)?.role ?? null })).sort((a, b) => b.seconds - a.seconds);
}

/** Background job (each school): a broadcast left open for hours (the host's browser closed) is closed. */
export async function closeForgottenBroadcasts(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - BROADCAST_MAX_HOURS * 3_600_000);
  const closed = await db
    .update(schoolBroadcasts)
    .set({ status: 'ended', endedAt: now, updatedAt: now })
    .where(and(eq(schoolBroadcasts.status, 'live'), sql`${schoolBroadcasts.startedAt} < ${cutoff}`))
    .returning({ id: schoolBroadcasts.id });
  for (const c of closed) await closeRoom(requireSchoolId(), 'broadcast', c.id);
  return closed.length;
}
