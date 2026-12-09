/**
 * Parents' meetings, held live on the platform (docs/LIVE.md).
 *
 * The school's administrator or the class's homeroom teacher («sinf rahbari») sets a class, the day, the
 * start and the topic. Every parent linked (verified) to a student of that class is invited — on the
 * website, in the app and by their Telegram bot — and answers «Qatnashaman» or «Bandman» (both are kept).
 * When the host starts it, the room opens for them and the parents are told; parents' pages that are open
 * switch to the room by themselves. Only parents of the class's students (and the school's staff hosting
 * it) may enter.
 *
 * Recording happens only when it was announced with the invitation (`recordingPlanned`); a parent who
 * joins agrees to it to speak, or listens without a microphone. After the meeting, every invited parent
 * who did not attend gets the recording's link, then one reminder a day (daytime, school clock) until they
 * have really watched it — then the reminders stop. The recording is open to the class's parents without
 * Premium, and kept for the school's set number of days.
 */
import { and, asc, count, desc, eq, gt, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { db, requireSchoolId, type Tx } from '../db/index.js';
import { classes, liveAttendance, liveRecordings, parentLinks, parentMeetingInvites, parentMeetings, studentProfiles, users } from '../db/schema.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { fmtUzDay, schoolClock, schoolDateTime } from '../lib/time.js';
import type { Actor } from './access.js';
import { audit } from './audit.js';
import { publishToUsers } from './events.js';
import { attendanceOf, closeRoom, joinToken, markPresence } from './live.js';
import { openRecording, presentRecording, type Recording, recordingSizes, recordingsOf, viewsOf, watchedEnough } from './live-recordings.js';
import { createNotifications, dispatchNotifications, type NotificationInput } from './notifications.js';

type Meeting = typeof parentMeetings.$inferSelect;
type Who = Actor & { fullName?: string };

export const MEETING_EARLY_MIN = 30;
export const MEETING_GRACE_MIN = 60;
export const RSVP_LABEL = { pending: 'Javob bermagan', going: 'Qatnashaman', busy: 'Bandman' } as const;
export const MEETING_STATUS_LABEL = { scheduled: 'Rejalashtirilgan', live: 'Jonli efirda', ended: 'Tugagan', cancelled: 'Bekor qilingan' } as const;

/** The notice that goes with an invitation when the meeting will be recorded (and is shown in the room). */
export function recordingNotice(days: number) {
  return `Majlis yozib olinadi. Yozuv faqat shu sinf ota-onalari va maktab ma’muriyatiga ochiq, ${days} kun saqlanadi, keyin o‘chiriladi. Gapirish (mikrofon, kamera) uchun majlisga kirishda rozilik so‘raladi; rozilik bermasangiz, majlisni faqat tinglaysiz.`;
}

export type MeetingInput = { classId: string; date: string; time: string; durationMin?: number; topic: string; agenda?: string | null; recordingPlanned?: boolean };

const meetingPath = (id: string) => `/app/meetings/${id}`;

// ---------------------------------------------------------------- who

async function classOf(classId: string) {
  const c = await db.query.classes.findFirst({ where: eq(classes.id, classId), columns: { id: true, name: true, homeroomTeacherId: true } });
  if (!c) throw notFound('Sinf topilmadi');
  return c;
}

/** The administrator, or the class's homeroom teacher. */
async function mayHostClass(actor: Actor, classId: string): Promise<boolean> {
  if (actor.role === 'admin') return true;
  if (actor.role !== 'teacher') return false;
  const c = await classOf(classId);
  return c.homeroomTeacherId === actor.id;
}

const hosts = (actor: Actor, m: Meeting, homeroomId: string | null) => actor.role === 'admin' || (actor.role === 'teacher' && (m.hostId === actor.id || homeroomId === actor.id));

/** Parents of the class's active students (verified links), with their children in it. */
async function classParents(classId: string, tx: Tx = db) {
  const rows = await tx
    .select({ parentId: parentLinks.parentId, studentId: parentLinks.studentId, studentName: users.fullName })
    .from(parentLinks)
    .innerJoin(studentProfiles, eq(studentProfiles.userId, parentLinks.studentId))
    .innerJoin(users, eq(users.id, parentLinks.studentId))
    .where(and(eq(studentProfiles.classId, classId), eq(users.isActive, true)));
  const active = rows.length
    ? new Set(
        (
          await tx
            .select({ id: users.id })
            .from(users)
            .where(and(inArray(users.id, [...new Set(rows.map((r) => r.parentId))]), eq(users.isActive, true)))
        ).map((u) => u.id),
      )
    : new Set<string>();
  const byParent = new Map<string, string[]>();
  for (const r of rows) if (active.has(r.parentId)) byParent.set(r.parentId, [...(byParent.get(r.parentId) ?? []), r.studentName]);
  return byParent;
}

/** Is this parent a parent of a student of the class now? (Checked on every entry, not only at invitation.) */
async function parentOfClass(parentId: string, classId: string): Promise<string[]> {
  const rows = await db
    .select({ name: users.fullName })
    .from(parentLinks)
    .innerJoin(studentProfiles, eq(studentProfiles.userId, parentLinks.studentId))
    .innerJoin(users, eq(users.id, parentLinks.studentId))
    .where(and(eq(parentLinks.parentId, parentId), eq(studentProfiles.classId, classId), eq(users.isActive, true)));
  return rows.map((r) => r.name);
}

async function load(id: string) {
  const [row] = await db
    .select({ m: parentMeetings, className: classes.name, homeroomId: classes.homeroomTeacherId, hostName: users.fullName })
    .from(parentMeetings)
    .innerJoin(classes, eq(classes.id, parentMeetings.classId))
    .leftJoin(users, eq(users.id, parentMeetings.hostId))
    .where(eq(parentMeetings.id, id))
    .limit(1);
  if (!row) throw notFound('Majlis topilmadi');
  return row;
}

async function hosted(actor: Actor, id: string) {
  const row = await load(id);
  if (!hosts(actor, row.m, row.homeroomId)) throw forbidden();
  return row;
}

/**
 * The classes this person may hold a meeting for (the «Ota-onalar majlisi» form): every class for the
 * administrator, their homeroom classes for a teacher — with how many parents would be invited.
 */
export async function hostableClasses(actor: Actor) {
  if (actor.role !== 'admin' && actor.role !== 'teacher') return { items: [] };
  const rows = await db
    .select({ id: classes.id, name: classes.name })
    .from(classes)
    .where(actor.role === 'teacher' ? eq(classes.homeroomTeacherId, actor.id) : undefined)
    .orderBy(asc(classes.gradeLevel), asc(classes.name));
  const items = [];
  for (const c of rows) items.push({ ...c, parents: (await classParents(c.id)).size });
  return { items };
}

// ---------------------------------------------------------------- input

function check(input: Omit<MeetingInput, 'classId'>) {
  const startsAt = schoolDateTime(input.date ?? '', input.time ?? '');
  if (!startsAt) throw badRequest('Majlis kuni (YYYY-MM-DD) va boshlanish vaqti (SS:DD) noto‘g‘ri');
  const durationMin = input.durationMin ?? 45;
  if (!Number.isInteger(durationMin) || durationMin < 15 || durationMin > 240) throw badRequest('Davomiyligi 15–240 daqiqa');
  const topic = (input.topic ?? '').trim().replace(/\s+/g, ' ');
  if (topic.length < 3 || topic.length > 200) throw badRequest('Mavzu 3–200 belgi');
  const agenda = input.agenda?.trim().slice(0, 2000) || null;
  return { startsAt, durationMin, topic, agenda, recordingPlanned: Boolean(input.recordingPlanned) };
}

async function retentionDays(): Promise<number> {
  const s = await db.query.schoolSettings.findFirst({ columns: { meetingRecordingDays: true } });
  return s?.meetingRecordingDays ?? 60;
}

function lines(m: { startsAt: Date; durationMin: number; topic: string; recordingPlanned: boolean }, className: string, notice: string | null) {
  const { time } = schoolClock(m.startsAt);
  return [
    `Sinf: ${className}`,
    `Sana: ${fmtUzDay(m.startsAt)}`,
    `Boshlanish vaqti: ${time}`,
    `Davomiyligi: ${m.durationMin} daqiqa`,
    `Mavzu: ${m.topic}`,
    ...(m.recordingPlanned && notice ? ['', `⏺ ${notice}`] : []),
  ].join('\n');
}

// ---------------------------------------------------------------- writing

/** The class's parents are invited (website, app, Telegram with «Qatnashaman» / «Bandman»). */
export async function createMeeting(actor: Who, input: MeetingInput) {
  if (!(await mayHostClass(actor, input.classId))) throw forbidden('Majlisni maktab ma’muriyati yoki shu sinf rahbari o‘tkazadi');
  const c = await classOf(input.classId);
  const v = check(input);
  if (v.startsAt.getTime() < Date.now() - 3_600_000) throw badRequest('O‘tib ketgan vaqtga majlis qo‘yib bo‘lmaydi');
  const notice = v.recordingPlanned ? recordingNotice(await retentionDays()) : null;
  const { id, ids, invited } = await db.transaction(async (tx) => {
    const [m] = await tx
      .insert(parentMeetings)
      .values({ classId: c.id, hostId: actor.id, ...v })
      .returning();
    const parents = await classParents(c.id, tx);
    if (parents.size)
      await tx
        .insert(parentMeetingInvites)
        .values([...parents.keys()].map((parentId) => ({ meetingId: m!.id, parentId })))
        .onConflictDoNothing();
    const items: NotificationInput[] = [...parents.entries()].map(([parentId, kids]) => ({
      userId: parentId,
      kind: 'meeting.invite',
      title: 'Ota-onalar majlisi',
      body: `${lines(m!, c.name, notice)}\n\nFarzandingiz: ${kids.join(', ')}\nJavob bering: «Qatnashaman» yoki «Bandman».`,
      link: meetingPath(m!.id),
      dedupeKey: `meeting-inv:${m!.id}:${parentId}`,
    }));
    const ids = await createNotifications(tx, items);
    await audit(tx, actor.id, 'meeting.create', 'parent_meeting', m!.id, { classId: c.id, startsAt: v.startsAt.toISOString(), recordingPlanned: v.recordingPlanned, invited: parents.size });
    return { id: m!.id, ids, invited: parents.size };
  });
  dispatchNotifications(ids);
  return { id, invited };
}

/** A new time or topic is told to the invited parents; recording can be announced only before the start. */
export async function updateMeeting(actor: Who, id: string, input: Omit<MeetingInput, 'classId'>) {
  const row = await hosted(actor, id);
  if (row.m.status !== 'scheduled') throw conflict('Faqat rejalashtirilgan majlisni o‘zgartirish mumkin');
  const v = check(input);
  const moved = v.startsAt.getTime() !== row.m.startsAt.getTime() || v.durationMin !== row.m.durationMin;
  if (moved && v.startsAt.getTime() < Date.now() - 3_600_000) throw badRequest('O‘tib ketgan vaqtga majlis qo‘yib bo‘lmaydi');
  const changed = moved || v.topic !== row.m.topic || v.recordingPlanned !== row.m.recordingPlanned;
  const notice = v.recordingPlanned ? recordingNotice(await retentionDays()) : null;
  const ids = await db.transaction(async (tx) => {
    await tx
      .update(parentMeetings)
      .set({ ...v, updatedAt: new Date() })
      .where(eq(parentMeetings.id, id));
    await audit(tx, actor.id, 'meeting.update', 'parent_meeting', id, { startsAt: v.startsAt.toISOString(), recordingPlanned: v.recordingPlanned });
    if (!changed) return [];
    const invites = await tx.select({ parentId: parentMeetingInvites.parentId }).from(parentMeetingInvites).where(eq(parentMeetingInvites.meetingId, id));
    return createNotifications(
      tx,
      invites.map((i) => ({
        userId: i.parentId,
        kind: 'meeting.changed',
        title: 'Ota-onalar majlisi o‘zgardi',
        body: lines({ ...row.m, ...v }, row.className, notice),
        link: meetingPath(id),
        dedupeKey: `meeting-chg:${id}:${i.parentId}:${v.startsAt.getTime()}:${v.durationMin}:${v.recordingPlanned}:${v.topic.length}`,
      })),
    );
  });
  dispatchNotifications(ids);
}

export async function cancelMeeting(actor: Who, id: string, reason?: string | null) {
  const row = await hosted(actor, id);
  if (row.m.status === 'ended' || row.m.status === 'cancelled') throw conflict('Majlis tugagan yoki bekor qilingan');
  const why = reason?.trim().slice(0, 300) || null;
  const ids = await db.transaction(async (tx) => {
    await tx
      .update(parentMeetings)
      .set({ status: 'cancelled', cancelReason: why, liveEndedAt: row.m.liveStartedAt ? new Date() : null, updatedAt: new Date() })
      .where(eq(parentMeetings.id, id));
    await audit(tx, actor.id, 'meeting.cancel', 'parent_meeting', id, { reason: why });
    const invites = await tx.select({ parentId: parentMeetingInvites.parentId }).from(parentMeetingInvites).where(eq(parentMeetingInvites.meetingId, id));
    return createNotifications(
      tx,
      invites.map((i) => ({
        userId: i.parentId,
        kind: 'meeting.cancelled',
        title: 'Ota-onalar majlisi bekor qilindi',
        body: `${row.className} · ${fmtUzDay(row.m.startsAt)} ${schoolClock(row.m.startsAt).time} · ${row.m.topic}${why ? `\nSabab: ${why}` : ''}`,
        link: meetingPath(id),
        dedupeKey: `meeting-x:${id}:${i.parentId}`,
      })),
    );
  });
  dispatchNotifications(ids);
  if (row.m.liveStartedAt) await closeRoom(requireSchoolId(), 'meeting', id);
}

/** «Qatnashaman» or «Bandman» — from the website, the app or the Telegram button. */
export async function rsvpMeeting(parent: Actor, id: string, rsvp: 'going' | 'busy') {
  if (parent.role !== 'parent') throw forbidden();
  const row = await load(id);
  const kids = await parentOfClass(parent.id, row.m.classId);
  if (!kids.length) throw notFound('Majlis topilmadi');
  if (row.m.status === 'ended' || row.m.status === 'cancelled') throw conflict('Majlis tugagan yoki bekor qilingan');
  const now = new Date();
  await db
    .insert(parentMeetingInvites)
    .values({ meetingId: id, parentId: parent.id, rsvp, rsvpAt: now })
    .onConflictDoUpdate({ target: [parentMeetingInvites.meetingId, parentMeetingInvites.parentId], set: { rsvp, rsvpAt: now } });
  await audit(db, parent.id, `meeting.rsvp_${rsvp}`, 'parent_meeting', id);
  if (row.m.hostId) await publishToUsers([row.m.hostId], 'meeting', { id, rsvp });
  return { rsvp, label: RSVP_LABEL[rsvp] };
}

// ---------------------------------------------------------------- live

async function invitedParents(id: string): Promise<string[]> {
  const rows = await db.select({ parentId: parentMeetingInvites.parentId }).from(parentMeetingInvites).where(eq(parentMeetingInvites.meetingId, id));
  return rows.map((r) => r.parentId);
}

/** The host opens the meeting: from 30 minutes before the start until its planned end. */
export async function startMeeting(actor: Who & { fullName: string }, id: string, now = new Date()) {
  const row = await hosted(actor, id);
  const m = row.m;
  if (m.status === 'ended' || m.status === 'cancelled') throw conflict('Majlis tugagan yoki bekor qilingan');
  const start = m.startsAt.getTime();
  const end = start + m.durationMin * 60_000;
  if (now.getTime() < start - MEETING_EARLY_MIN * 60_000) throw badRequest(`Majlisni boshlanishidan ko‘pi bilan ${MEETING_EARLY_MIN} daqiqa oldin ochish mumkin`, 'too_early');
  if (now.getTime() > end) throw badRequest('Majlis vaqti o‘tib ketgan — yangi majlis belgilang', 'too_late');
  // Parents linked since the invitation are invited now too.
  const parents = await classParents(m.classId);
  const ids = await db.transaction(async (tx) => {
    const [ok] = await tx
      .update(parentMeetings)
      .set({ status: 'live', liveStartedAt: m.liveStartedAt ?? now, updatedAt: now })
      .where(and(eq(parentMeetings.id, id), inArray(parentMeetings.status, ['scheduled', 'live'])))
      .returning({ id: parentMeetings.id });
    if (!ok) throw conflict('Majlisni ochib bo‘lmadi');
    if (parents.size)
      await tx
        .insert(parentMeetingInvites)
        .values([...parents.keys()].map((parentId) => ({ meetingId: id, parentId })))
        .onConflictDoNothing();
    await audit(tx, actor.id, 'meeting.start', 'parent_meeting', id);
    return createNotifications(
      tx,
      [...parents.keys()].map((parentId) => ({
        userId: parentId,
        kind: 'meeting.started',
        title: 'Ota-onalar majlisi boshlandi',
        body: `${row.className} · ${m.topic}\nMajlisga qo‘shiling.${m.recordingPlanned ? '\n⏺ Majlis yozib olinmoqda (kirishda rozilik so‘raladi).' : ''}`,
        link: meetingPath(id),
        dedupeKey: `meeting-live:${id}:${parentId}`,
      })),
    );
  });
  dispatchNotifications(ids);
  await publishToUsers([...parents.keys(), ...(m.hostId ? [m.hostId] : [])], 'live', { kind: 'meeting', id, state: 'started' });
  return joinMeeting(actor, id, { consentRecording: true }, now);
}

/** The host ends it: the room closes; absent parents get the recording when it is ready. */
export async function endMeeting(actor: Who, id: string, now = new Date()) {
  const row = await hosted(actor, id);
  if (row.m.status === 'ended') return;
  if (row.m.status !== 'live') throw conflict('Majlis ochilmagan');
  await db.transaction(async (tx) => {
    await tx.update(parentMeetings).set({ status: 'ended', liveEndedAt: now, updatedAt: now }).where(eq(parentMeetings.id, id));
    await audit(tx, actor.id, 'meeting.end', 'parent_meeting', id);
  });
  await closeRoom(requireSchoolId(), 'meeting', id);
  await publishToUsers([...(await invitedParents(id)), ...(row.m.hostId ? [row.m.hostId] : [])], 'live', { kind: 'meeting', id, state: 'ended' });
}

/**
 * Entering the room: the host (administrator, homeroom teacher, the teacher who set it) hosts; a parent
 * of a student of the class joins — to speak only after agreeing to an announced recording, otherwise
 * listening only. Only while it is open.
 */
export async function joinMeeting(actor: Who & { fullName: string }, id: string, input: { consentRecording?: boolean }, now = new Date()) {
  const row = await load(id);
  const m = row.m;
  const host = hosts(actor, m, row.homeroomId);
  let kids: string[] = [];
  if (!host) {
    if (actor.role !== 'parent') throw forbidden('Majlisga faqat shu sinf ota-onalari kiradi');
    kids = await parentOfClass(actor.id, m.classId);
    if (!kids.length) throw notFound('Majlis topilmadi');
  }
  if (m.status !== 'live')
    throw conflict(m.status === 'ended' ? 'Majlis tugagan' : m.status === 'cancelled' ? 'Majlis bekor qilingan' : 'Majlis hali boshlanmadi', m.status === 'ended' ? 'live_ended' : 'live_not_started');
  let consent = false;
  if (!host) {
    consent = !m.recordingPlanned || Boolean(input.consentRecording);
    await db
      .insert(parentMeetingInvites)
      .values({ meetingId: id, parentId: actor.id, recordingConsentAt: m.recordingPlanned && input.consentRecording ? now : null })
      .onConflictDoUpdate({
        target: [parentMeetingInvites.meetingId, parentMeetingInvites.parentId],
        set: m.recordingPlanned && input.consentRecording ? { recordingConsentAt: now } : { parentId: actor.id },
      });
  }
  const info = await joinToken({ schoolId: requireSchoolId(), kind: 'meeting', refId: id, user: actor, liveRole: host ? 'host' : consent ? 'speaker' : 'viewer', consent: host || consent });
  await markPresence('meeting', id, actor.id, now);
  return {
    ...info,
    topic: m.topic,
    className: row.className,
    recordingPlanned: m.recordingPlanned,
    notice: m.recordingPlanned ? recordingNotice(await retentionDays()) : null,
    consent,
    children: kids,
    startedAt: m.liveStartedAt,
    recordingNow: Boolean(await openRecording('meeting', id)),
  };
}

export async function meetingPresence(actor: Actor, id: string, now = new Date()) {
  const row = await load(id);
  if (!hosts(actor, row.m, row.homeroomId) && !(actor.role === 'parent' && (await parentOfClass(actor.id, row.m.classId)).length)) throw notFound('Majlis topilmadi');
  if (row.m.status !== 'live') return { live: false };
  await markPresence('meeting', id, actor.id, now);
  return { live: true };
}

/** The meeting's stream through the website (live-relay.ts): only a host sends it, only while it is open. */
export async function assertMeetingHostOnAir(actor: Actor, id: string) {
  const row = await hosted(actor, id);
  if (row.m.status !== 'live') throw conflict('Majlis ochilmagan', 'not_on_air');
}

/** May this person watch the meeting's stream (hosts, parents of the class)? Returns whether it is open; writes nothing. */
export async function canWatchMeeting(actor: Actor, id: string): Promise<boolean> {
  const row = await load(id);
  if (!hosts(actor, row.m, row.homeroomId) && !(actor.role === 'parent' && (await parentOfClass(actor.id, row.m.classId)).length)) throw notFound('Majlis topilmadi');
  return row.m.status === 'live';
}

/** Only a host records, only an open meeting, and only when recording was announced in advance. */
export async function assertCanRecordMeeting(actor: Actor, id: string) {
  const row = await hosted(actor, id);
  if (row.m.status !== 'live') throw conflict('Majlis ochilmagan', 'not_on_air');
  if (!row.m.recordingPlanned) throw forbidden('Bu majlis yozib olinishi oldindan e’lon qilinmagan — yozib bo‘lmaydi', 'recording_not_announced');
  return { notice: recordingNotice(await retentionDays()) };
}

// ---------------------------------------------------------------- reading

function present(m: Meeting, className: string, hostName: string | null) {
  const { date, time } = schoolClock(m.startsAt);
  return {
    id: m.id,
    classId: m.classId,
    className,
    hostName,
    topic: m.topic,
    agenda: m.agenda,
    startsAt: m.startsAt,
    date,
    time,
    durationMin: m.durationMin,
    status: m.status,
    statusLabel: MEETING_STATUS_LABEL[m.status],
    recordingPlanned: m.recordingPlanned,
    liveStartedAt: m.liveStartedAt,
    liveEndedAt: m.liveEndedAt,
    cancelReason: m.cancelReason,
  };
}

/** Meetings this person sees: the administrator all; a teacher those of their homeroom class or set by them; a parent their children's classes'. */
export async function listMeetings(actor: Actor, opts: { scope?: 'upcoming' | 'past' | 'all'; limit?: number } = {}) {
  const now = new Date();
  const conds = [];
  if (actor.role === 'teacher') conds.push(or(eq(parentMeetings.hostId, actor.id), eq(classes.homeroomTeacherId, actor.id))!);
  else if (actor.role === 'parent') {
    const mine = db
      .select({ classId: studentProfiles.classId })
      .from(parentLinks)
      .innerJoin(studentProfiles, eq(studentProfiles.userId, parentLinks.studentId))
      .where(eq(parentLinks.parentId, actor.id));
    conds.push(inArray(parentMeetings.classId, mine));
  } else if (actor.role !== 'admin') return { items: [] };
  if (opts.scope === 'upcoming')
    conds.push(
      or(inArray(parentMeetings.status, ['scheduled', 'live']), gt(sql`${parentMeetings.startsAt} + make_interval(mins => ${parentMeetings.durationMin}::int)`, now))!,
      sql`${parentMeetings.status} <> 'cancelled'`,
    );
  if (opts.scope === 'past')
    conds.push(or(inArray(parentMeetings.status, ['ended', 'cancelled']), lt(sql`${parentMeetings.startsAt} + make_interval(mins => ${parentMeetings.durationMin}::int)`, now))!);
  const rows = await db
    .select({ m: parentMeetings, className: classes.name, hostName: users.fullName, rsvp: parentMeetingInvites.rsvp, viewed: parentMeetingInvites.recordingViewedAt })
    .from(parentMeetings)
    .innerJoin(classes, eq(classes.id, parentMeetings.classId))
    .leftJoin(users, eq(users.id, parentMeetings.hostId))
    .leftJoin(parentMeetingInvites, and(eq(parentMeetingInvites.meetingId, parentMeetings.id), eq(parentMeetingInvites.parentId, actor.id)))
    .where(and(...conds))
    .orderBy(opts.scope === 'past' ? desc(parentMeetings.startsAt) : asc(parentMeetings.startsAt))
    .limit(Math.min(Math.max(opts.limit ?? 50, 1), 100));
  const counts =
    actor.role === 'parent' || !rows.length
      ? []
      : await db
          .select({ meetingId: parentMeetingInvites.meetingId, rsvp: parentMeetingInvites.rsvp, n: count() })
          .from(parentMeetingInvites)
          .where(
            inArray(
              parentMeetingInvites.meetingId,
              rows.map((r) => r.m.id),
            ),
          )
          .groupBy(parentMeetingInvites.meetingId, parentMeetingInvites.rsvp);
  return {
    items: rows.map((r) => ({
      ...present(r.m, r.className, r.hostName),
      myRsvp: actor.role === 'parent' ? (r.rsvp ?? 'pending') : null,
      recordingViewed: actor.role === 'parent' ? Boolean(r.viewed) : null,
      rsvpCounts: actor.role === 'parent' ? null : Object.fromEntries((['pending', 'going', 'busy'] as const).map((k) => [k, counts.find((c) => c.meetingId === r.m.id && c.rsvp === k)?.n ?? 0])),
      canHost: actor.role === 'admin' || (actor.role === 'teacher' && r.m.hostId === actor.id),
    })),
  };
}

/** One meeting: for a parent their answer and children; for the host every invited parent's answer, attendance and viewing. */
export async function getMeeting(actor: Actor, id: string) {
  const row = await load(id);
  const host = hosts(actor, row.m, row.homeroomId);
  const base = present(row.m, row.className, row.hostName);
  const list = await recordingsOf('meeting', id);
  const sizes = await recordingSizes(list);
  const recordings = list.map((r) => presentRecording(r, sizes.get(r.id)));
  const notice = row.m.recordingPlanned ? recordingNotice(await retentionDays()) : null;
  if (!host) {
    if (actor.role !== 'parent') throw notFound('Majlis topilmadi');
    const kids = await parentOfClass(actor.id, row.m.classId);
    if (!kids.length) throw notFound('Majlis topilmadi');
    const invite = await db.query.parentMeetingInvites.findFirst({ where: and(eq(parentMeetingInvites.meetingId, id), eq(parentMeetingInvites.parentId, actor.id)) });
    return {
      ...base,
      role: 'parent' as const,
      children: kids,
      myRsvp: invite?.rsvp ?? 'pending',
      consentGiven: Boolean(invite?.recordingConsentAt),
      recordingViewed: Boolean(invite?.recordingViewedAt),
      notice,
      recordings: recordings.filter((r) => r.status === 'ready'),
      // Live video always runs: through LiveKit when it is set up, otherwise through the website (live-relay.ts).
      liveConfigured: true,
    };
  }
  const [invites, seen] = await Promise.all([
    db
      .select({
        parentId: parentMeetingInvites.parentId,
        fullName: users.fullName,
        rsvp: parentMeetingInvites.rsvp,
        rsvpAt: parentMeetingInvites.rsvpAt,
        consentAt: parentMeetingInvites.recordingConsentAt,
        recordingSentAt: parentMeetingInvites.recordingSentAt,
        remindersSent: parentMeetingInvites.remindersSent,
        viewedAt: parentMeetingInvites.recordingViewedAt,
      })
      .from(parentMeetingInvites)
      .innerJoin(users, eq(users.id, parentMeetingInvites.parentId))
      .where(eq(parentMeetingInvites.meetingId, id))
      .orderBy(asc(users.fullName)),
    attendanceOf('meeting', id),
  ]);
  const byUser = new Map(seen.map((s) => [s.userId, s]));
  const kids = await classParents(row.m.classId);
  const ready = recordings.find((r) => r.status === 'ready');
  const views = ready ? new Map((await viewsOf(ready.id)).map((v) => [v.userId, v])) : new Map();
  return {
    ...base,
    role: 'host' as const,
    notice,
    recordings,
    // Live video always runs: through LiveKit when it is set up, otherwise through the website (live-relay.ts).
    liveConfigured: true,
    invites: invites.map((i) => ({
      ...i,
      rsvpLabel: RSVP_LABEL[i.rsvp],
      children: kids.get(i.parentId) ?? [],
      attendedSeconds: byUser.get(i.parentId)?.seconds ?? 0,
      joinedAt: byUser.get(i.parentId)?.firstJoinedAt ?? null,
      watchedSec: views.get(i.parentId)?.watchedSec ?? 0,
      lastWatchedAt: views.get(i.parentId)?.lastAt ?? null,
    })),
  };
}

/** For services/recording-access.ts: may this person watch this meeting's recording (no Premium needed)? */
export async function meetingForRecording(actor: Actor, id: string): Promise<{ staff: boolean } | null> {
  const row = await load(id).catch(() => null);
  if (!row) return null;
  if (hosts(actor, row.m, row.homeroomId)) return { staff: true };
  if (actor.role === 'parent' && (await parentOfClass(actor.id, row.m.classId)).length) return { staff: false };
  return null;
}

/** A parent really watched the recording: their daily reminders stop. */
export async function markMeetingRecordingViewed(parentId: string, rec: Recording, totals: { watchedSec: number; completed: boolean }) {
  if (rec.kind !== 'meeting' || !watchedEnough(rec, totals.watchedSec, totals.completed)) return false;
  const res = await db
    .update(parentMeetingInvites)
    .set({ recordingViewedAt: new Date() })
    .where(and(eq(parentMeetingInvites.meetingId, rec.refId), eq(parentMeetingInvites.parentId, parentId), isNull(parentMeetingInvites.recordingViewedAt)))
    .returning({ id: parentMeetingInvites.parentId });
  return res.length > 0;
}

// ---------------------------------------------------------------- after the meeting

/** Attended: at least 10 minutes, or half of a shorter meeting. */
function attended(seconds: number, m: Meeting): boolean {
  const live = m.liveStartedAt && m.liveEndedAt ? (m.liveEndedAt.getTime() - m.liveStartedAt.getTime()) / 1000 : m.durationMin * 60;
  return seconds >= Math.min(600, Math.max(60, live / 2));
}

const schoolHour = (d: Date) => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: process.env.TZ_SCHOOL || 'Asia/Tashkent' }).format(d));

/** How long before a meeting its parents and its host are reminded («Majlis 15 daqiqadan keyin»). */
export const MEETING_SOON_MIN = 15;
/** A meeting set this recently is not reminded about: the invitation went out minutes ago. */
const SOON_FRESH_MS = 10 * 60_000;

/**
 * Background job (each school, every minute): a scheduled meeting starting within MEETING_SOON_MIN minutes
 * reminds its invited parents — except those who answered «Bandman» — and its host, once each (dedupe
 * keys), only before the start and not for a meeting set minutes ago.
 */
export async function sendMeetingsStartingSoon(now = new Date()): Promise<number> {
  const rows = await db
    .select({ m: parentMeetings, className: classes.name })
    .from(parentMeetings)
    .innerJoin(classes, eq(classes.id, parentMeetings.classId))
    .where(
      and(
        eq(parentMeetings.status, 'scheduled'),
        gt(parentMeetings.startsAt, now),
        lte(parentMeetings.startsAt, new Date(now.getTime() + MEETING_SOON_MIN * 60_000)),
        lt(parentMeetings.createdAt, new Date(now.getTime() - SOON_FRESH_MS)),
      ),
    );
  let sent = 0;
  for (const { m, className } of rows) {
    const invites = await db.select({ parentId: parentMeetingInvites.parentId, rsvp: parentMeetingInvites.rsvp }).from(parentMeetingInvites).where(eq(parentMeetingInvites.meetingId, m.id));
    const minutes = Math.max(1, Math.round((m.startsAt.getTime() - now.getTime()) / 60_000));
    const title = `Majlis ${minutes} daqiqadan keyin`;
    const notice = m.recordingPlanned ? recordingNotice(await retentionDays()) : null;
    const text = lines(m, className, notice);
    const items: NotificationInput[] = invites
      .filter((i) => i.rsvp !== 'busy')
      .map((i) => ({
        userId: i.parentId,
        kind: 'meeting.soon',
        title,
        body: `${text}\n\nMajlis boshlanganda sahifa o‘zi ochiladi — «Majlisga qo‘shilish».`,
        link: meetingPath(m.id),
        dedupeKey: `meeting-soon:${m.id}:${i.parentId}`,
      }));
    if (m.hostId)
      items.push({
        userId: m.hostId,
        kind: 'meeting.soon',
        title,
        body: `${text}\n\nMajlisni sahifasidagi «Majlisni boshlash» tugmasi bilan boshlaysiz.`,
        link: meetingPath(m.id),
        dedupeKey: `meeting-soon:${m.id}:${m.hostId}`,
      });
    const ids = await createNotifications(db, items);
    dispatchNotifications(ids);
    sent += ids.length;
  }
  return sent;
}

/**
 * Background job (each school): open meetings far past their end are closed; invited parents who did
 * not attend get the recording's link when it is ready, then one reminder a day (09:00–20:00 school
 * time) until they have watched it or the recording is deleted.
 */
export async function runMeetingJobs(now = new Date()): Promise<{ closed: number; sent: number }> {
  const closed = await db
    .update(parentMeetings)
    .set({ status: 'ended', liveEndedAt: now, updatedAt: now })
    .where(and(eq(parentMeetings.status, 'live'), lt(sql`${parentMeetings.startsAt} + make_interval(mins => ${parentMeetings.durationMin}::int + ${MEETING_GRACE_MIN})`, now)))
    .returning({ id: parentMeetings.id });
  for (const c of closed) await closeRoom(requireSchoolId(), 'meeting', c.id);

  const ready = await db
    .select({ rec: liveRecordings, m: parentMeetings, className: classes.name })
    .from(liveRecordings)
    .innerJoin(parentMeetings, eq(parentMeetings.id, liveRecordings.refId))
    .innerJoin(classes, eq(classes.id, parentMeetings.classId))
    .where(and(eq(liveRecordings.kind, 'meeting'), eq(liveRecordings.status, 'ready'), eq(parentMeetings.status, 'ended'), gt(liveRecordings.retainUntil, now)));
  const daytime = schoolHour(now) >= 9 && schoolHour(now) < 20;
  const items: NotificationInput[] = [];
  for (const { rec, m, className } of ready) {
    const invites = await db
      .select()
      .from(parentMeetingInvites)
      .where(and(eq(parentMeetingInvites.meetingId, m.id), isNull(parentMeetingInvites.recordingViewedAt)));
    if (!invites.length) continue;
    const seen = new Map(
      (
        await db
          .select()
          .from(liveAttendance)
          .where(and(eq(liveAttendance.kind, 'meeting'), eq(liveAttendance.refId, m.id)))
      ).map((a) => [a.userId, a.seconds]),
    );
    const current = await classParents(m.classId);
    for (const inv of invites) {
      if (attended(seen.get(inv.parentId) ?? 0, m) || !current.has(inv.parentId)) continue;
      const first = !inv.recordingSentAt;
      const due = first || (daytime && (!inv.lastReminderAt || now.getTime() - inv.lastReminderAt.getTime() >= 23 * 3_600_000));
      if (!due) continue;
      const n = inv.remindersSent + 1;
      const until = rec.retainUntil ? `${fmtUzDay(rec.retainUntil)} gacha` : '';
      items.push({
        userId: inv.parentId,
        kind: first ? 'meeting.recording' : 'meeting.reminder',
        title: first ? 'Ota-onalar majlisi yozuvi' : 'Eslatma: majlis yozuvini ko‘ring',
        body: `${className} · ${fmtUzDay(m.startsAt)} · ${m.topic}\nSiz majlisda qatnasha olmadingiz — yozuvni ko‘ring${until ? ` (${until} ochiq)` : ''}.`,
        link: meetingPath(m.id),
        dedupeKey: `meeting-rec:${rec.id}:${inv.parentId}:${n}`,
      });
      await db
        .update(parentMeetingInvites)
        .set({ recordingSentAt: inv.recordingSentAt ?? now, lastReminderAt: now, remindersSent: n })
        .where(and(eq(parentMeetingInvites.meetingId, m.id), eq(parentMeetingInvites.parentId, inv.parentId)));
    }
  }
  const ids = await createNotifications(db, items);
  dispatchNotifications(ids);
  return { closed: closed.length, sent: ids.length };
}
