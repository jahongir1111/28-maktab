/**
 * Online lessons. A teacher (or an administrator) puts a lesson for a teaching assignment — its class,
 * or only its group — with a date and a start time on the school's clock (Asia/Tashkent), a duration,
 * the topic and the chapter, and what is watched: a video uploaded to the platform, a YouTube video, a
 * direct https video link and/or a live meeting link (Zoom, Google Meet, Teams, Jitsi…). Materials
 * (PDF, pictures, Word, PowerPoint, Excel) are attached. A lesson without a video shows none: nothing
 * is made up.
 *
 * A lesson can also be streamed live on the platform itself (`liveMode: 'platform'`, docs/LIVE.md): the
 * teacher goes on air from the lesson page (camera or screen, microphone), only the students of the
 * lesson's audiences may watch — its class or group, and any more classes or groups of the same teacher
 * chosen for it (`online_lesson_audiences`) — and the stream can be recorded and kept as the lesson's
 * recording (services/live-recordings.ts).
 *
 * The state of the «Darsga kirish» button is computed here from the time (`lessonPhase`), never taken
 * from a client. Students see their class's lessons (group lessons only of their own group), parents
 * their linked children's, teachers the lessons of their assignments and those they made,
 * administrators all; the files — the video too — are served only to them, and the video and the live
 * link only from shortly before the start. The class (and, unless the teacher says otherwise, the
 * parents) are told in the app and on Telegram: one message per lesson and person (`dedupeKey`), the
 * bot retries what failed and logs the errors (bot/src/registry.ts).
 */
import { and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import type { Readable } from 'node:stream';
import { db, requireSchoolId, type Tx } from '../db/index.js';
import {
  classes,
  classGroupMembers,
  classGroups,
  files,
  onlineLessonAudiences,
  onlineLessonMaterials,
  onlineLessons,
  parentLinks,
  studentProfiles,
  subjects,
  teachingAssignments,
  users,
  type OnlineLessonStatus,
} from '../db/schema.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { freeUploadBytes, storeVideoStream, type UploadInput, ACCEPT } from '../lib/storage.js';
import { fmtUzDay, schoolClock, schoolDateTime } from '../lib/time.js';
import { getAssignment } from './academic.js';
import { type Actor, assertAssignmentAccess } from './access.js';
import { audit } from './audit.js';
import { deleteFileRows, fileColumns, publicFile, removeFromDisk, withStoredFiles } from './filestore.js';
import { assignmentRoster, assignmentVisibleTo } from './groups.js';
import { publishToUsers } from './events.js';
import { closeRoom, joinToken, markPresence, attendanceOf } from './live.js';
import { onRecordingReady, openRecording, presentRecording, recordingsOf } from './live-recordings.js';
import { createNotifications, dispatchNotifications, type NotificationInput } from './notifications.js';
import { matchAny } from '../lib/search.js';

/** The «Darsga kirish» button opens this many minutes before the start. */
export const JOIN_EARLY_MIN = 10;
/** A lesson whose teacher said a video is coming is announced when it arrives — or after this long anyway. */
export const ANNOUNCE_AFTER_MIN = 15;
/** Largest video the Bot API lets a bot upload (sendVideo); bigger ones go as a link to the lesson page. */
export const TELEGRAM_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const MAX_MATERIALS = 10;

export type LessonInput = {
  assignmentId: string;
  title: string;
  topic?: string | null;
  chapter?: string | null;
  /** The day and the start on the school's clock (Asia/Tashkent)… */
  date?: string;
  time?: string;
  /** …or an exact instant (older clients). */
  startsAt?: string;
  durationMin?: number;
  meetingUrl?: string | null;
  videoUrl?: string | null;
  notes?: string | null;
  notifyParents?: boolean;
  /** The teacher uploads a video right after saving: the class is told once it has arrived. */
  videoUpload?: boolean;
  /** 'platform': streamed live on the platform (no outside link). */
  liveMode?: 'none' | 'platform';
  /** More audiences: other teaching assignments of the same teacher (other classes, groups). */
  extraAssignmentIds?: string[];
};

/** At most this many more audiences per lesson. */
export const MAX_EXTRA_AUDIENCES = 8;
/** A platform live lesson may be started this early and stays on air this long past its planned end. */
export const LIVE_START_EARLY_MIN = 60;
export const LIVE_GRACE_MIN = 60;

// ---------------------------------------------------------------- links

/** Known meeting services get a name; any other https address is allowed too. */
export function meetingProvider(url: string): string {
  const h = new URL(url).hostname.toLowerCase();
  if (h.endsWith('zoom.us')) return 'Zoom';
  if (h === 'meet.google.com') return 'Google Meet';
  if (h.endsWith('teams.microsoft.com') || h.endsWith('teams.live.com')) return 'Microsoft Teams';
  if (h.includes('jitsi') || h === 'meet.jit.si') return 'Jitsi';
  return h;
}

/** The 11-character id of a YouTube video link (watch, youtu.be, shorts, live, embed), or null. */
export function youtubeId(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else id = /^\/(?:embed|shorts|live|v)\/([^/?#]+)/.exec(u.pathname)?.[1] ?? null;
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

export type VideoLink = { kind: 'youtube'; id: string } | { kind: 'link'; url: string };

/** A video link the platform can play itself: YouTube (embedded) or a direct https .mp4/.m4v/.webm file. */
export function videoLink(raw: string): VideoLink | null {
  const yt = youtubeId(raw);
  if (yt) return { kind: 'youtube', id: yt };
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || !/\.(mp4|m4v|webm)$/i.test(u.pathname)) return null;
  return { kind: 'link', url: u.toString() };
}

/** «Dadonov T.I.» from «Dadonov Tohir Ismoilovich». */
export function shortName(full: string): string {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0]} ${parts
    .slice(1, 3)
    .map((p) => `${p[0]!.toUpperCase()}.`)
    .join('')}`;
}

// ---------------------------------------------------------------- the button's state

export type LessonPhase = 'scheduled' | 'open' | 'live' | 'ended' | 'cancelled';
export type LessonAction = { label: string; enabled: boolean; target: 'none' | 'lesson' | 'meeting' | 'recording' | 'live' };
type PhaseInput = {
  status: OnlineLessonStatus;
  startsAt: Date;
  durationMin: number;
  meetingUrl: string | null;
  videoUrl: string | null;
  videoFileId: string | null;
  liveMode?: string | null;
  liveStartedAt?: Date | null;
  liveEndedAt?: Date | null;
  /** A saved recording of the live stream exists (ready). */
  liveRecording?: boolean;
};

/** A platform live lesson is on air: the teacher started it and has not ended it. */
export const onAir = (l: Pick<PhaseInput, 'liveMode' | 'liveStartedAt' | 'liveEndedAt' | 'status'>) => l.liveMode === 'platform' && Boolean(l.liveStartedAt) && !l.liveEndedAt && l.status === 'live';

export const PHASE_LABEL: Record<LessonPhase, string> = { scheduled: 'Rejalashtirilgan', open: 'Boshlanmoqda', live: 'Jonli', ended: 'Tugagan', cancelled: 'Bekor qilingan' };

/**
 * What the lesson is now and what its button says — from the server's clock:
 * before the start «Rejalashtirilgan»; from 10 minutes before «Darsga kirish»; during the lesson
 * «Jonli darsga kirish» (live link) or «Darsga kirish» (video); afterwards «Yozuvni ko‘rish» when a
 * recording exists, otherwise «Dars tugagan». A teacher may start a live lesson early or end it.
 */
export function lessonPhase(l: PhaseInput, now = Date.now()): { phase: LessonPhase; statusLabel: string; action: LessonAction; endsAt: Date } {
  const start = l.startsAt.getTime();
  const end = start + l.durationMin * 60_000;
  const recording = Boolean(l.videoFileId || l.videoUrl || l.liveRecording);
  const platform = l.liveMode === 'platform';
  const air = onAir(l);
  let phase: LessonPhase;
  if (l.status === 'cancelled') phase = 'cancelled';
  // On the platform the stream decides: on air until the teacher ends it (at most an hour past the plan).
  else if (air && now < end + LIVE_GRACE_MIN * 60_000) phase = 'live';
  else if (l.status === 'ended' || now >= end) phase = 'ended';
  else if ((!platform && l.status === 'live') || now >= start) phase = 'live';
  else if (now >= start - JOIN_EARLY_MIN * 60_000) phase = 'open';
  else phase = 'scheduled';
  const action: LessonAction =
    phase === 'cancelled'
      ? { label: 'Bekor qilingan', enabled: false, target: 'none' }
      : phase === 'scheduled'
        ? { label: 'Rejalashtirilgan', enabled: false, target: 'none' }
        : platform && (phase === 'open' || phase === 'live')
          ? air
            ? { label: 'Jonli darsga kirish', enabled: true, target: 'live' }
            : { label: 'Efir boshlanishini kuting', enabled: true, target: 'lesson' }
          : phase === 'open'
            ? { label: 'Darsga kirish', enabled: true, target: l.meetingUrl ? 'meeting' : 'lesson' }
            : phase === 'live'
              ? l.meetingUrl
                ? { label: 'Jonli darsga kirish', enabled: true, target: 'meeting' }
                : { label: 'Darsga kirish', enabled: true, target: 'lesson' }
              : recording
                ? { label: 'Yozuvni ko‘rish', enabled: true, target: 'recording' }
                : { label: 'Dars tugagan', enabled: false, target: 'none' };
  return { phase, statusLabel: phase === 'live' && platform && air ? 'Jonli efirda' : PHASE_LABEL[phase], action, endsAt: new Date(end) };
}

/** May this viewer watch the video / open the live link now? Staff always; others from «Darsga kirish». */
const watchable = (phase: LessonPhase, staff: boolean) => staff || phase === 'open' || phase === 'live' || phase === 'ended';

// ---------------------------------------------------------------- input

function clean(v: string | null | undefined, max: number) {
  const s = (v ?? '').trim().replace(/\s+/g, ' ');
  return s ? s.slice(0, max) : null;
}

function check(input: Omit<LessonInput, 'assignmentId'>) {
  const title = (input.title ?? '').trim();
  if (title.length < 2 || title.length > 200) throw badRequest('Dars nomi 2–200 belgi');
  let startsAt: Date | null;
  if (input.date !== undefined || input.time !== undefined) {
    startsAt = schoolDateTime(input.date ?? '', input.time ?? '');
    if (!startsAt) throw badRequest('Dars kuni (YYYY-MM-DD) va boshlanish vaqti (SS:DD) noto‘g‘ri');
  } else {
    startsAt = input.startsAt ? new Date(input.startsAt) : null;
    if (!startsAt || Number.isNaN(startsAt.getTime())) throw badRequest('Boshlanish vaqti noto‘g‘ri');
  }
  const durationMin = input.durationMin ?? 45;
  if (!(Number.isInteger(durationMin) && durationMin >= 10 && durationMin <= 240)) throw badRequest('Davomiyligi 10–240 daqiqa');
  let meetingUrl: string | null = null;
  if (input.meetingUrl?.trim()) {
    let url: URL;
    try {
      url = new URL(input.meetingUrl.trim());
    } catch {
      throw badRequest('Jonli dars havolasi noto‘g‘ri — https:// bilan to‘liq manzil yozing');
    }
    if (url.protocol !== 'https:') throw badRequest('Jonli dars havolasi faqat https:// bo‘lsin');
    meetingUrl = url.toString();
  }
  const liveMode = input.liveMode === 'platform' ? 'platform' : 'none';
  if (liveMode === 'platform' && meetingUrl) throw badRequest('Platformadagi jonli efir tanlangan — tashqi havola (Zoom, Meet…) kerak emas');
  let videoUrl: string | null = null;
  if (input.videoUrl?.trim()) {
    const v = videoLink(input.videoUrl);
    if (!v) throw badRequest('Video havolasi: YouTube havolasi yoki https:// bilan .mp4 / .webm video fayl manzili bo‘lsin');
    videoUrl = v.kind === 'youtube' ? `https://www.youtube.com/watch?v=${v.id}` : v.url;
  }
  return {
    title,
    topic: clean(input.topic, 200),
    chapter: clean(input.chapter, 100),
    startsAt,
    durationMin,
    meetingUrl,
    videoUrl,
    notes: input.notes?.trim().slice(0, 1000) || null,
    notifyParents: input.notifyParents ?? true,
    liveMode,
  };
}

/**
 * The extra audiences chosen for a lesson: each another assignment of the same teacher, which the actor
 * manages; duplicates and the lesson's own assignment are dropped.
 */
async function checkExtraAudiences(actor: Actor, mainAssignmentId: string, teacherId: string, raw: string[] | undefined): Promise<string[]> {
  const ids = [...new Set((raw ?? []).filter((x) => x && x !== mainAssignmentId))];
  if (ids.length > MAX_EXTRA_AUDIENCES) throw badRequest(`Ko‘pi bilan ${MAX_EXTRA_AUDIENCES + 1} ta sinf yoki guruh`);
  for (const id of ids) {
    const ta = await assertAssignmentAccess(actor, id);
    if (ta.teacherId !== teacherId) throw badRequest('Qo‘shimcha sinf yoki guruh shu o‘qituvchining darslaridan bo‘lsin');
  }
  return ids;
}

export async function extraAudiencesOf(lessonId: string): Promise<string[]> {
  const rows = await db.select({ id: onlineLessonAudiences.assignmentId }).from(onlineLessonAudiences).where(eq(onlineLessonAudiences.lessonId, lessonId));
  return rows.map((r) => r.id);
}

// ---------------------------------------------------------------- who is told

async function audience(assignmentId: string, withParents: boolean, extra: string[] = []) {
  const info = await getAssignment(assignmentId);
  if (!info) throw notFound('Dars biriktiruvi topilmadi');
  const people: string[] = [];
  for (const id of [assignmentId, ...extra]) {
    const a = id === assignmentId ? info : await getAssignment(id);
    if (!a) continue;
    const roster = await assignmentRoster({ classId: a.classId, groupId: a.groupId });
    people.push(...roster.map((s) => s.id));
  }
  if (withParents && people.length) {
    const links = await db.select({ parentId: parentLinks.parentId }).from(parentLinks).where(inArray(parentLinks.studentId, people));
    people.push(...links.map((l) => l.parentId));
  }
  return { info, people: [...new Set(people)] };
}

type CardSource = {
  title: string;
  topic: string | null;
  chapter: string | null;
  startsAt: Date;
  durationMin: number;
  subjectName: string;
  className: string;
  groupName: string | null;
  teacherName: string;
};

/** The lines of the «ONLAYN DARS» message (Telegram and the app's notification list). */
export function lessonCardLines(l: CardSource & PhaseInput, now = Date.now()) {
  const { time } = schoolClock(l.startsAt);
  const topic = [l.topic, l.chapter].filter(Boolean).join(', ') || l.title;
  const video = l.videoFileId
    ? 'platformaga yuklangan video'
    : l.videoUrl
      ? youtubeId(l.videoUrl)
        ? 'YouTube video (platformada ochiladi)'
        : 'video havola'
      : l.meetingUrl
        ? `jonli dars (${meetingProvider(l.meetingUrl)})`
        : l.liveMode === 'platform'
          ? l.liveRecording
            ? 'jonli efir yozuvi (platformada)'
            : 'jonli efir (platformada)'
          : 'hali qo‘shilmagan';
  return [
    ['Fan', l.subjectName],
    ['Sinf', l.groupName ? `${l.className}, ${l.groupName}` : l.className],
    ['Mavzu', topic],
    ['O‘qituvchi', shortName(l.teacherName)],
    ['Sana', fmtUzDay(l.startsAt)],
    ['Boshlanish vaqti', time],
    ['Davomiyligi', `${l.durationMin} daqiqa`],
    ['Holati', lessonPhase(l, now).statusLabel],
    ['Video dars', video],
  ] as const;
}

const lessonPath = (id: string) => `/app/lessons/${id}`;

async function announce(tx: Tx, lessonId: string, opts: { title: string; dedupe: string; withParents: boolean; assignmentId: string; card: CardSource & PhaseInput; extra?: string[]; kind?: string }) {
  const { people } = await audience(opts.assignmentId, opts.withParents, opts.extra ?? (await extraAudiencesOf(lessonId)));
  const body = lessonCardLines(opts.card)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  const items: NotificationInput[] = people.map((uid) => ({
    userId: uid,
    kind: opts.kind ?? 'lesson.online',
    title: opts.title,
    body,
    link: lessonPath(lessonId),
    dedupeKey: `${opts.dedupe}:${uid}`,
  }));
  return createNotifications(tx, items);
}

// ---------------------------------------------------------------- reading

const listColumns = {
  id: onlineLessons.id,
  assignmentId: onlineLessons.assignmentId,
  title: onlineLessons.title,
  topic: onlineLessons.topic,
  chapter: onlineLessons.chapter,
  startsAt: onlineLessons.startsAt,
  durationMin: onlineLessons.durationMin,
  meetingUrl: onlineLessons.meetingUrl,
  videoUrl: onlineLessons.videoUrl,
  videoFileId: onlineLessons.videoFileId,
  liveMode: onlineLessons.liveMode,
  liveStartedAt: onlineLessons.liveStartedAt,
  liveEndedAt: onlineLessons.liveEndedAt,
  liveRecording: sql<boolean>`exists (select 1 from live_recordings r where r.kind = 'lesson' and r.ref_id = ${onlineLessons.id} and r.status = 'ready')`,
  extraAudience: sql<
    string | null
  >`(select string_agg(c2.name || coalesce(' · ' || g2.name, ''), ', ' order by c2.grade_level, c2.name) from online_lesson_audiences a join teaching_assignments t2 on t2.id = a.assignment_id join classes c2 on c2.id = t2.class_id left join class_groups g2 on g2.id = t2.group_id where a.lesson_id = ${onlineLessons.id})`,
  status: onlineLessons.status,
  notes: onlineLessons.notes,
  notifyParents: onlineLessons.notifyParents,
  notifiedAt: onlineLessons.notifiedAt,
  createdBy: onlineLessons.createdBy,
  subjectId: teachingAssignments.subjectId,
  subjectName: subjects.name,
  classId: teachingAssignments.classId,
  className: classes.name,
  groupId: teachingAssignments.groupId,
  groupName: classGroups.name,
  teacherId: teachingAssignments.teacherId,
  teacherName: users.fullName,
  materialsCount: sql<number>`(select count(*)::int from ${onlineLessonMaterials} m where m.lesson_id = ${onlineLessons.id})`,
};
const lessonQuery = () =>
  db
    .select(listColumns)
    .from(onlineLessons)
    .innerJoin(teachingAssignments, eq(teachingAssignments.id, onlineLessons.assignmentId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .innerJoin(classes, eq(classes.id, teachingAssignments.classId))
    .innerJoin(users, eq(users.id, teachingAssignments.teacherId))
    .leftJoin(classGroups, eq(classGroups.id, teachingAssignments.groupId));

type LessonRow = Awaited<ReturnType<typeof lessonQuery>>[number];

const isStaff = (a: Actor) => a.role === 'admin' || a.role === 'teacher';
const manages = (a: Actor, l: { teacherId: string; createdBy: string | null }) => a.role === 'admin' || (a.role === 'teacher' && (l.teacherId === a.id || l.createdBy === a.id));

/** What a viewer gets for one lesson: the computed state, and the links only when they may use them. */
function present(r: LessonRow, viewer: Actor, now = Date.now()) {
  const staff = isStaff(viewer);
  const p = lessonPhase(r, now);
  const open = watchable(p.phase, staff) && p.phase !== 'cancelled';
  const clock = schoolClock(r.startsAt);
  const yt = r.videoUrl ? youtubeId(r.videoUrl) : null;
  return {
    id: r.id,
    assignmentId: r.assignmentId,
    title: r.title,
    topic: r.topic,
    chapter: r.chapter,
    startsAt: r.startsAt,
    endsAt: p.endsAt,
    date: clock.date,
    time: clock.time,
    durationMin: r.durationMin,
    status: r.status,
    phase: p.phase,
    statusLabel: p.statusLabel,
    action: p.action,
    subjectId: r.subjectId,
    subjectName: r.subjectName,
    classId: r.classId,
    className: r.className,
    groupName: r.groupName,
    teacherId: r.teacherId,
    teacherName: r.teacherName,
    notes: r.notes,
    notifyParents: r.notifyParents,
    materialsCount: Number(r.materialsCount),
    /** What kind of video the lesson has (shown even before it can be watched). */
    videoKind: r.videoFileId ? ('file' as const) : yt ? ('youtube' as const) : r.videoUrl ? ('link' as const) : null,
    hasRecording: Boolean(r.videoFileId || r.videoUrl || r.liveRecording),
    /** Streamed live on the platform; on air now; more classes or groups it is for. */
    liveMode: r.liveMode as 'none' | 'platform',
    onAir: onAir(r),
    liveStartedAt: r.liveStartedAt,
    liveEndedAt: r.liveEndedAt,
    liveRecording: Boolean(r.liveRecording),
    extraAudience: r.extraAudience,
    provider: r.meetingUrl ? meetingProvider(r.meetingUrl) : null,
    /** The live link only from «Darsga kirish» on (teachers always). */
    meetingUrl: open || staff ? r.meetingUrl : null,
    canManage: manages(viewer, r),
  };
}
export type LessonListItem = ReturnType<typeof present>;

export type LessonFilters = {
  scope?: 'upcoming' | 'library' | 'all';
  q?: string;
  subjectId?: string;
  classId?: string;
  teacherId?: string;
  from?: string;
  to?: string;
  phase?: LessonPhase;
  recording?: boolean;
  sort?: 'date_asc' | 'date_desc' | 'subject' | 'class' | 'teacher';
  limit?: number;
  offset?: number;
};

const endExpr = sql`${onlineLessons.startsAt} + make_interval(mins => ${onlineLessons.durationMin}::int)`;

/** The phase as SQL (the same rule as `lessonPhase`), for filters. */
function phaseCond(phase: LessonPhase, now: Date): SQL {
  const early = new Date(now.getTime() + JOIN_EARLY_MIN * 60_000);
  const notCancelled = sql`${onlineLessons.status} <> 'cancelled'`;
  const ended = or(eq(onlineLessons.status, 'ended'), sql`${endExpr} <= ${now}`)!;
  switch (phase) {
    case 'cancelled':
      return eq(onlineLessons.status, 'cancelled');
    case 'ended':
      return and(notCancelled, ended)!;
    case 'live':
      return and(notCancelled, sql`not (${ended})`, or(eq(onlineLessons.status, 'live'), lte(onlineLessons.startsAt, now)))!;
    case 'open':
      return and(eq(onlineLessons.status, 'scheduled'), gt(onlineLessons.startsAt, now), lte(onlineLessons.startsAt, early))!;
    default:
      return and(eq(onlineLessons.status, 'scheduled'), gt(onlineLessons.startsAt, early))!;
  }
}

function filterConds(f: LessonFilters, now: Date): SQL[] {
  const c: SQL[] = [];
  if (f.scope === 'upcoming') c.push(sql`${endExpr} > ${now}`, sql`${onlineLessons.status} <> 'ended'`);
  if (f.scope === 'library') c.push(phaseCond('ended', now));
  if (f.phase) c.push(phaseCond(f.phase, now));
  if (f.recording) c.push(or(isNotNull(onlineLessons.videoFileId), isNotNull(onlineLessons.videoUrl))!);
  if (f.subjectId) c.push(eq(teachingAssignments.subjectId, f.subjectId));
  if (f.classId) c.push(eq(teachingAssignments.classId, f.classId));
  if (f.teacherId) c.push(eq(teachingAssignments.teacherId, f.teacherId));
  const from = f.from ? schoolDateTime(f.from, '00:00') : null;
  const to = f.to ? schoolDateTime(f.to, '00:00') : null;
  if (from) c.push(sql`${onlineLessons.startsAt} >= ${from}`);
  if (to) c.push(lt(onlineLessons.startsAt, new Date(to.getTime() + 86_400_000)));
  const q = f.q?.trim();
  if (q) {
    const cond = matchAny([onlineLessons.title, onlineLessons.topic, onlineLessons.chapter, subjects.name, users.fullName], q);
    if (cond) c.push(cond);
  }
  return c;
}

function orderOf(f: LessonFilters) {
  switch (f.sort) {
    case 'date_asc':
      return [asc(onlineLessons.startsAt)];
    case 'subject':
      return [asc(subjects.name), desc(onlineLessons.startsAt)];
    case 'class':
      return [asc(classes.gradeLevel), asc(classes.name), desc(onlineLessons.startsAt)];
    case 'teacher':
      return [asc(users.fullName), desc(onlineLessons.startsAt)];
    case 'date_desc':
      return [desc(onlineLessons.startsAt)];
    default:
      // Coming lessons in order; the library newest first.
      return f.scope === 'upcoming' ? [asc(onlineLessons.startsAt)] : [desc(onlineLessons.startsAt)];
  }
}

/** Who may see which lessons, as a condition (null = nothing; an empty array = everything). */
async function visibility(actor: Actor): Promise<SQL[] | null> {
  if (actor.role === 'admin') return [];
  if (actor.role === 'teacher') return [or(eq(teachingAssignments.teacherId, actor.id), eq(onlineLessons.createdBy, actor.id))!];
  if (actor.role === 'student') return studentVisibility(actor.id);
  if (actor.role === 'parent') {
    const kids = await db.select({ id: parentLinks.studentId }).from(parentLinks).where(eq(parentLinks.parentId, actor.id));
    const parts = (await Promise.all(kids.map((k) => studentVisibility(k.id)))).filter((p): p is SQL[] => p !== null).map((p) => and(...p)!);
    return parts.length ? [or(...parts)!] : null;
  }
  return null;
}

/** A student's class lessons; group lessons only of their own group. */
async function studentVisibility(studentId: string): Promise<SQL[] | null> {
  const p = await db.query.studentProfiles.findFirst({ where: eq(studentProfiles.userId, studentId), columns: { classId: true } });
  if (!p?.classId) return null;
  // The lesson's own class (its group only for members) — or one of its extra audiences.
  const extra = sql`exists (select 1 from ${onlineLessonAudiences} a join ${teachingAssignments} t2 on t2.id = a.assignment_id
    where a.lesson_id = ${onlineLessons.id} and t2.class_id = ${p.classId}
      and (t2.group_id is null or exists (select 1 from ${classGroupMembers} m where m.group_id = t2.group_id and m.student_id = ${studentId})))`;
  return [or(and(eq(teachingAssignments.classId, p.classId), assignmentVisibleTo(studentId)), extra)!];
}

/** The lessons the actor may see, filtered, sorted and paged. */
export async function listLessons(actor: Actor, f: LessonFilters = {}, now = new Date()) {
  const vis = await visibility(actor);
  if (vis === null) return { items: [] as LessonListItem[], total: 0 };
  const where = and(...vis, ...filterConds(f, now));
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 100);
  const [rows, [t]] = await Promise.all([
    lessonQuery()
      .where(where)
      .orderBy(...orderOf(f))
      .limit(limit)
      .offset(Math.max(f.offset ?? 0, 0)),
    db
      .select({ n: count() })
      .from(onlineLessons)
      .innerJoin(teachingAssignments, eq(teachingAssignments.id, onlineLessons.assignmentId))
      .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
      .innerJoin(classes, eq(classes.id, teachingAssignments.classId))
      .innerJoin(users, eq(users.id, teachingAssignments.teacherId))
      .where(where),
  ]);
  const items = rows.map((r) => present(r, actor, now.getTime()));
  if (actor.role === 'parent') await addChildNames(actor.id, items);
  return { items, total: t?.n ?? 0 };
}

/** One student's lessons (their class; group lessons of their group) — the caller has checked the right to see the student. */
export async function listLessonsOfStudent(actor: Actor, studentId: string, f: LessonFilters = {}, now = new Date()) {
  const vis = await studentVisibility(studentId);
  if (vis === null) return { items: [] as LessonListItem[], total: 0 };
  const rows = await lessonQuery()
    .where(and(...vis, ...filterConds(f, now)))
    .orderBy(...orderOf(f))
    .limit(Math.min(Math.max(f.limit ?? 50, 1), 100))
    .offset(Math.max(f.offset ?? 0, 0));
  const items = rows.map((r) => present(r, actor, now.getTime()));
  return { items, total: items.length };
}

/** For a parent: whose lesson it is («Karimov Anvar»). */
async function addChildNames(parentId: string, items: (LessonListItem & { childNames?: string[] })[]) {
  if (!items.length) return;
  const kids = await db
    .select({ id: users.id, fullName: users.fullName, classId: studentProfiles.classId })
    .from(parentLinks)
    .innerJoin(users, eq(users.id, parentLinks.studentId))
    .innerJoin(studentProfiles, eq(studentProfiles.userId, users.id))
    .where(eq(parentLinks.parentId, parentId));
  const groups = kids.length
    ? await db
        .select({ studentId: classGroupMembers.studentId, groupId: classGroupMembers.groupId })
        .from(classGroupMembers)
        .where(
          inArray(
            classGroupMembers.studentId,
            kids.map((k) => k.id),
          ),
        )
    : [];
  const ta = await db
    .select({ id: teachingAssignments.id, groupId: teachingAssignments.groupId })
    .from(teachingAssignments)
    .where(
      inArray(
        teachingAssignments.id,
        items.map((i) => i.assignmentId),
      ),
    );
  const groupOf = new Map(ta.map((t) => [t.id, t.groupId]));
  for (const it of items) {
    const g = groupOf.get(it.assignmentId) ?? null;
    it.childNames = kids.filter((k) => k.classId === it.classId && (!g || groups.some((m) => m.studentId === k.id && m.groupId === g))).map((k) => k.fullName);
  }
}

/** Subjects, classes and teachers of the lessons the actor sees — the library's filters. */
export async function lessonFilterOptions(actor: Actor) {
  const vis = await visibility(actor);
  if (vis === null) return { subjects: [], classes: [], teachers: [] };
  const rows = await db
    .selectDistinct({
      subjectId: subjects.id,
      subjectName: subjects.name,
      classId: classes.id,
      className: classes.name,
      gradeLevel: classes.gradeLevel,
      teacherId: users.id,
      teacherName: users.fullName,
    })
    .from(onlineLessons)
    .innerJoin(teachingAssignments, eq(teachingAssignments.id, onlineLessons.assignmentId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .innerJoin(classes, eq(classes.id, teachingAssignments.classId))
    .innerJoin(users, eq(users.id, teachingAssignments.teacherId))
    .where(vis.length ? and(...vis) : undefined);
  const uniq = <T extends { id: string; name: string }>(xs: T[]) => [...new Map(xs.map((x) => [x.id, x])).values()].sort((a, b) => a.name.localeCompare(b.name, 'uz'));
  return {
    subjects: uniq(rows.map((r) => ({ id: r.subjectId, name: r.subjectName }))),
    classes: uniq(rows.map((r) => ({ id: r.classId, name: r.className }))),
    teachers: uniq(rows.map((r) => ({ id: r.teacherId, name: r.teacherName }))),
  };
}

/** One lesson the actor may see (404 for anyone else — its existence is not revealed). */
async function visibleLesson(actor: Actor, id: string): Promise<LessonRow> {
  const vis = await visibility(actor);
  if (vis === null) throw notFound('Dars topilmadi');
  const [row] = await lessonQuery()
    .where(and(eq(onlineLessons.id, id), ...vis))
    .limit(1);
  if (!row) throw notFound('Dars topilmadi');
  return row;
}

/** A lesson with its materials and what can be watched now (the lesson page). */
export async function getLesson(actor: Actor, id: string, now = Date.now()) {
  const r = await visibleLesson(actor, id);
  const base = present(r, actor, now);
  const staff = isStaff(actor);
  const canWatch = watchable(base.phase, staff) && base.phase !== 'cancelled';
  const mats = await db
    .select({ id: onlineLessonMaterials.id, title: onlineLessonMaterials.title, file: fileColumns })
    .from(onlineLessonMaterials)
    .innerJoin(files, eq(files.id, onlineLessonMaterials.fileId))
    .where(eq(onlineLessonMaterials.lessonId, id))
    .orderBy(asc(onlineLessonMaterials.createdAt));
  const videoFile = r.videoFileId ? await db.query.files.findFirst({ where: eq(files.id, r.videoFileId), columns: { id: true, mime: true, sizeBytes: true, originalName: true } }) : null;
  const yt = r.videoUrl ? youtubeId(r.videoUrl) : null;
  let video: { kind: 'file'; mime: string; size: number; name: string } | { kind: 'youtube'; youtubeId: string; embedUrl: string } | { kind: 'link'; url: string } | null = null;
  if (canWatch) {
    if (videoFile) video = { kind: 'file', mime: videoFile.mime, size: videoFile.sizeBytes, name: videoFile.originalName };
    else if (yt) video = { kind: 'youtube', youtubeId: yt, embedUrl: `https://www.youtube-nocookie.com/embed/${yt}?rel=0&modestbranding=1&playsinline=1` };
    else if (r.videoUrl) video = { kind: 'link', url: r.videoUrl };
  }
  return {
    ...base,
    canWatch,
    video,
    /** For the teacher's form: the saved link as written. */
    videoUrl: staff ? r.videoUrl : canWatch ? r.videoUrl : null,
    materials: base.phase === 'cancelled' && !staff ? [] : mats.map((m) => ({ id: m.id, title: m.title, file: publicFile(m.file) })),
    /** For the teacher's form: the other classes or groups the lesson is for. */
    extraAssignmentIds: base.canManage ? await extraAudiencesOf(id) : [],
    /** A platform stream being recorded now (everyone in the room is told). */
    recordingNow: r.liveMode === 'platform' && onAir(r) ? Boolean(await openRecording('lesson', id)) : false,
  };
}

/** The uploaded video's file for streaming — only to those who may watch it now. */
export async function lessonVideoFile(actor: Actor, id: string, now = Date.now()) {
  const r = await visibleLesson(actor, id);
  const p = lessonPhase(r, now);
  if (!r.videoFileId) throw notFound('Bu darsga video yuklanmagan');
  if (p.phase === 'cancelled' && !isStaff(actor)) throw notFound('Dars topilmadi');
  if (!watchable(p.phase, isStaff(actor))) throw forbidden('Video dars boshlanishiga 10 daqiqa qolganda ochiladi', 'lesson_not_started');
  const file = await db.query.files.findFirst({ where: eq(files.id, r.videoFileId) });
  if (!file) throw notFound('Video topilmadi');
  return file;
}

/** For /api/files/:id: a lesson's material or video is read by those who see the lesson (null = not a lesson file). */
export async function canReadLessonFile(actor: Actor, fileId: string): Promise<boolean | null> {
  const [m] = await db.select({ lessonId: onlineLessonMaterials.lessonId }).from(onlineLessonMaterials).where(eq(onlineLessonMaterials.fileId, fileId)).limit(1);
  const [v] = m ? [] : await db.select({ lessonId: onlineLessons.id }).from(onlineLessons).where(eq(onlineLessons.videoFileId, fileId)).limit(1);
  const lessonId = m?.lessonId ?? v?.lessonId;
  if (!lessonId) return null;
  try {
    if (v) await lessonVideoFile(actor, lessonId);
    else await visibleLesson(actor, lessonId);
    return true;
  } catch {
    return false;
  }
}

/** A material of a visible lesson (the app's short file link). */
export async function lessonMaterialFile(actor: Actor, lessonId: string, materialId: string) {
  const lesson = await getLesson(actor, lessonId);
  const m = lesson.materials.find((x) => x.id === materialId);
  if (!m) throw notFound('Material topilmadi');
  const file = await db.query.files.findFirst({ where: eq(files.id, m.file.id) });
  if (!file) throw notFound('Material topilmadi');
  return file;
}

// ---------------------------------------------------------------- writing

async function own(actor: Actor, id: string) {
  const [r] = await lessonQuery().where(eq(onlineLessons.id, id)).limit(1);
  if (!r) throw notFound('Dars topilmadi');
  if (!manages(actor, r)) throw forbidden();
  return r;
}

export async function createLesson(actor: Actor, input: LessonInput) {
  await assertAssignmentAccess(actor, input.assignmentId);
  const v = check(input);
  if (v.startsAt.getTime() < Date.now() - 3_600_000) throw badRequest('O‘tib ketgan vaqtga dars qo‘yib bo‘lmaydi');
  const info = await getAssignment(input.assignmentId);
  if (!info) throw notFound('Dars biriktiruvi topilmadi');
  const extra = await checkExtraAudiences(actor, input.assignmentId, info.teacherId, input.extraAssignmentIds);
  // Waiting for an upload: the class is told when the video has arrived (or after 15 minutes anyway).
  const later = Boolean(input.videoUpload);
  const { id, ids } = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(onlineLessons)
      .values({ assignmentId: input.assignmentId, ...v, createdBy: actor.id, notifiedAt: later ? null : new Date() })
      .returning({ id: onlineLessons.id });
    if (extra.length) await tx.insert(onlineLessonAudiences).values(extra.map((assignmentId) => ({ lessonId: row!.id, assignmentId })));
    const ids = later
      ? []
      : await announce(tx, row!.id, {
          title: v.liveMode === 'platform' ? 'Jonli dars (onlayn efir)' : 'Onlayn dars',
          dedupe: `olesson:${row!.id}`,
          withParents: v.notifyParents,
          assignmentId: input.assignmentId,
          extra,
          card: { ...v, status: 'scheduled', videoFileId: null, subjectName: info.subjectName, className: info.className, groupName: info.groupName, teacherName: info.teacherName },
        });
    await audit(tx, actor.id, 'lesson.create', 'online_lesson', row!.id, { title: v.title, startsAt: v.startsAt.toISOString(), liveMode: v.liveMode, extraAudiences: extra.length });
    return { id: row!.id, ids };
  });
  dispatchNotifications(ids);
  return { id };
}

/** Tells the class about a lesson that waited for its video (once — `notified_at`). True when it did now. */
export async function announceLesson(id: string): Promise<boolean> {
  const done = await db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(onlineLessons)
      .set({ notifiedAt: new Date() })
      .where(and(eq(onlineLessons.id, id), isNull(onlineLessons.notifiedAt), sql`${onlineLessons.status} <> 'cancelled'`))
      .returning({ id: onlineLessons.id });
    if (!claimed) return null;
    const [r] = await lessonQuery().where(eq(onlineLessons.id, id)).limit(1);
    if (!r) return null;
    return announce(tx, id, { title: 'Onlayn dars', dedupe: `olesson:${id}`, withParents: r.notifyParents, assignmentId: r.assignmentId, card: r });
  });
  if (done) dispatchNotifications(done);
  return done !== null;
}

/** Lessons whose video never arrived are announced anyway after a while (a background job). */
export async function announceOverdueLessons(now = new Date()) {
  const rows = await db
    .select({ id: onlineLessons.id })
    .from(onlineLessons)
    .where(and(isNull(onlineLessons.notifiedAt), sql`${onlineLessons.status} <> 'cancelled'`, lt(onlineLessons.createdAt, new Date(now.getTime() - ANNOUNCE_AFTER_MIN * 60_000))))
    .limit(50);
  let n = 0;
  for (const r of rows) if (await announceLesson(r.id)) n++;
  return n;
}

export async function updateLesson(actor: Actor, id: string, input: Omit<LessonInput, 'assignmentId'>) {
  const l = await own(actor, id);
  if (l.status === 'cancelled') throw conflict('Bekor qilingan darsni o‘zgartirib bo‘lmaydi');
  const v = check(input);
  if (onAir(l) && v.liveMode !== 'platform') throw conflict('Efir davom etmoqda — avval efirni tugating');
  const moved = v.startsAt.getTime() !== l.startsAt.getTime() || v.durationMin !== l.durationMin;
  if (moved && v.startsAt.getTime() < Date.now() - 3_600_000) throw badRequest('O‘tib ketgan vaqtga dars qo‘yib bo‘lmaydi');
  const extra = input.extraAssignmentIds === undefined ? null : await checkExtraAudiences(actor, l.assignmentId, l.teacherId, input.extraAssignmentIds);
  const ids = await db.transaction(async (tx) => {
    await tx
      .update(onlineLessons)
      .set({ ...v, updatedAt: new Date() })
      .where(eq(onlineLessons.id, id));
    if (extra) {
      await tx.delete(onlineLessonAudiences).where(eq(onlineLessonAudiences.lessonId, id));
      if (extra.length) await tx.insert(onlineLessonAudiences).values(extra.map((assignmentId) => ({ lessonId: id, assignmentId })));
    }
    await audit(tx, actor.id, 'lesson.update', 'online_lesson', id, { title: v.title, startsAt: v.startsAt.toISOString() });
    // A new time is told to everyone who was told about the lesson.
    if (!moved || !l.notifiedAt) return [];
    return announce(tx, id, {
      title: 'Onlayn dars vaqti o‘zgardi',
      dedupe: `olesson-t:${id}:${v.startsAt.getTime()}:${v.durationMin}`,
      withParents: v.notifyParents,
      assignmentId: l.assignmentId,
      extra: extra ?? undefined,
      card: { ...l, ...v },
    });
  });
  dispatchNotifications(ids);
  // It was waiting for its video and is saved without an upload to come: the class is told now.
  if (!l.notifiedAt && !input.videoUpload) await announceLesson(id);
}

const NEXT: Record<OnlineLessonStatus, OnlineLessonStatus[]> = { scheduled: ['live', 'cancelled'], live: ['ended', 'cancelled'], ended: [], cancelled: [] };

/** Cancel (the class is told), or start a live lesson early / end it. */
export async function setLessonStatus(actor: Actor, id: string, status: OnlineLessonStatus) {
  const l = await own(actor, id);
  if (!NEXT[l.status].includes(status)) throw conflict('Bu holatga o‘tkazib bo‘lmaydi');
  if (status === 'live' && l.liveMode === 'platform') throw badRequest('Platformadagi efir «Efirni boshlash» bilan boshlanadi');
  if (status === 'live' && !l.meetingUrl) throw badRequest('«Hozir boshlash» faqat jonli dars havolasi bor darsda');
  const ids = await db.transaction(async (tx) => {
    await tx.update(onlineLessons).set({ status, updatedAt: new Date() }).where(eq(onlineLessons.id, id));
    await audit(tx, actor.id, `lesson.${status}`, 'online_lesson', id, { title: l.title });
    if (status === 'ended' && l.liveMode === 'platform')
      await tx
        .update(onlineLessons)
        .set({ liveEndedAt: new Date() })
        .where(and(eq(onlineLessons.id, id), isNull(onlineLessons.liveEndedAt)));
    if (status !== 'cancelled' || !l.notifiedAt) return [];
    return announce(tx, id, { title: 'Onlayn dars bekor qilindi', dedupe: `olesson-x:${id}`, withParents: l.notifyParents, assignmentId: l.assignmentId, card: { ...l, status } });
  });
  if (l.liveMode === 'platform' && status !== 'live') await closeRoom(requireSchoolId(), 'lesson', id);
  dispatchNotifications(ids);
}

// ---------------------------------------------------------------- live on the platform

/** Who is told the stream started or ended (pages switch at once): its students, extra audiences included, and its teacher. */
async function liveAudience(l: LessonRow): Promise<string[]> {
  const { people } = await audience(l.assignmentId, false, await extraAudiencesOf(l.id));
  return [...new Set([...people, l.teacherId])];
}

async function ownPlatform(actor: Actor, id: string) {
  const l = await own(actor, id);
  if (l.liveMode !== 'platform') throw badRequest('Bu dars platformadagi jonli efir emas');
  return l;
}

/**
 * The teacher goes on air: from an hour before the start until the planned end. The class is told once
 * («Jonli dars boshlandi», app and Telegram); open lesson pages switch to the stream at once.
 */
export async function startLiveLesson(actor: Actor & { fullName: string }, id: string, now = new Date()) {
  const l = await ownPlatform(actor, id);
  if (l.status === 'cancelled' || l.status === 'ended') throw conflict('Dars tugagan yoki bekor qilingan');
  const start = l.startsAt.getTime();
  const end = start + l.durationMin * 60_000;
  if (now.getTime() < start - LIVE_START_EARLY_MIN * 60_000) throw badRequest(`Efirni dars boshlanishidan ko‘pi bilan ${LIVE_START_EARLY_MIN} daqiqa oldin boshlash mumkin`, 'too_early');
  if (now.getTime() > end) throw badRequest('Dars vaqti o‘tib ketgan — yangi dars qo‘ying', 'too_late');
  const ids = await db.transaction(async (tx) => {
    const [started] = await tx
      .update(onlineLessons)
      .set({ status: 'live', liveStartedAt: now, liveEndedAt: null, updatedAt: now })
      .where(and(eq(onlineLessons.id, id), sql`${onlineLessons.status} in ('scheduled', 'live')`))
      .returning({ id: onlineLessons.id });
    if (!started) throw conflict('Darsni boshlab bo‘lmadi');
    await audit(tx, actor.id, 'lesson.live_start', 'online_lesson', id, { title: l.title });
    return announce(tx, id, {
      title: 'Jonli dars boshlandi',
      dedupe: `olesson-live:${id}`,
      withParents: false,
      assignmentId: l.assignmentId,
      kind: 'lesson.live',
      card: { ...l, status: 'live', liveStartedAt: now, liveEndedAt: null },
    });
  });
  dispatchNotifications(ids);
  await publishToUsers(await liveAudience(l), 'live', { kind: 'lesson', id, state: 'started' });
  return joinLiveLesson(actor, id, now);
}

export type InstantLiveInput = {
  assignmentId: string;
  /** Empty: «<fan> — jonli dars». */
  title?: string | null;
  durationMin?: number;
  extraAssignmentIds?: string[];
};

/**
 * «Hozir jonli efir» — one press: a platform live lesson that starts now on the server's clock (a phone
 * with a wrong clock cannot make it «too early» or «too late») and goes on air at once. Nothing is saved
 * when live video is not set up. The class gets one message, «Jonli dars boshlandi» — not a schedule
 * notice followed by a start notice a second later. Pressed again while that stream is on air (a closed
 * app, a double tap), it rejoins the same stream instead of making a second lesson.
 */
export async function startInstantLiveLesson(actor: Actor & { fullName: string }, input: InstantLiveInput, now = new Date()) {
  if (actor.role !== 'teacher') throw forbidden('Jonli efirni dars o‘qituvchisi boshlaydi', 'teacher_only');
  await assertAssignmentAccess(actor, input.assignmentId);
  const info = await getAssignment(input.assignmentId);
  if (!info) throw notFound('Dars biriktiruvi topilmadi');
  const [running] = await lessonQuery()
    .where(
      and(
        eq(onlineLessons.assignmentId, input.assignmentId),
        eq(onlineLessons.liveMode, 'platform'),
        eq(onlineLessons.status, 'live'),
        isNull(onlineLessons.liveEndedAt),
        isNotNull(onlineLessons.liveStartedAt),
      ),
    )
    .orderBy(desc(onlineLessons.liveStartedAt))
    .limit(1);
  if (running && manages(actor, running) && lessonPhase(running, now.getTime()).phase === 'live') return { id: running.id, resumed: true, ...(await joinLiveLesson(actor, running.id, now)) };
  const v = check({
    title: input.title?.trim() || `${info.subjectName} — jonli dars`,
    // The current minute: the lesson card shows the time it really started.
    startsAt: new Date(Math.floor(now.getTime() / 60_000) * 60_000).toISOString(),
    durationMin: input.durationMin ?? 45,
    liveMode: 'platform',
    notifyParents: false,
  });
  const extra = await checkExtraAudiences(actor, input.assignmentId, info.teacherId, input.extraAssignmentIds);
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(onlineLessons)
      .values({ assignmentId: input.assignmentId, ...v, createdBy: actor.id, notifiedAt: now })
      .returning({ id: onlineLessons.id });
    if (extra.length) await tx.insert(onlineLessonAudiences).values(extra.map((assignmentId) => ({ lessonId: row!.id, assignmentId })));
    await audit(tx, actor.id, 'lesson.create', 'online_lesson', row!.id, { title: v.title, startsAt: v.startsAt.toISOString(), liveMode: v.liveMode, extraAudiences: extra.length, instant: true });
    return row!.id;
  });
  return { id, resumed: false, ...(await startLiveLesson(actor, id, now)) };
}

/** How long before a platform stream its students and teacher are reminded («Jonli dars 10 daqiqadan keyin»). */
export const LIVE_SOON_MIN = 10;
/** A lesson planned this recently is not reminded about: its class was just told. */
const SOON_FRESH_MS = 10 * 60_000;

/**
 * Background job (each school, every minute): a platform live lesson starting within LIVE_SOON_MIN minutes
 * reminds its students (every class and group it is for) and its teacher — once each (dedupe keys), only
 * before the start, not while on air, and not for a lesson the class was told about minutes ago.
 */
export async function sendLiveLessonsStartingSoon(now = new Date()): Promise<number> {
  const rows = await lessonQuery().where(
    and(
      eq(onlineLessons.liveMode, 'platform'),
      eq(onlineLessons.status, 'scheduled'),
      isNull(onlineLessons.liveStartedAt),
      isNotNull(onlineLessons.notifiedAt),
      gt(onlineLessons.startsAt, now),
      lte(onlineLessons.startsAt, new Date(now.getTime() + LIVE_SOON_MIN * 60_000)),
      lt(onlineLessons.notifiedAt, new Date(now.getTime() - SOON_FRESH_MS)),
    ),
  );
  let sent = 0;
  for (const l of rows) {
    const minutes = Math.max(1, Math.round((l.startsAt.getTime() - now.getTime()) / 60_000));
    const title = `Jonli dars ${minutes} daqiqadan keyin`;
    const ids = await db.transaction(async (tx) => {
      const students = await announce(tx, l.id, { title, dedupe: `olesson-soon:${l.id}`, withParents: false, assignmentId: l.assignmentId, kind: 'lesson.soon', card: l });
      const lines = lessonCardLines(l, now.getTime())
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n');
      const teacher = await createNotifications(tx, [
        {
          userId: l.teacherId,
          kind: 'lesson.soon',
          title,
          body: `${lines}\n\nEfirni dars sahifasidagi «Efirni boshlash» tugmasi bilan boshlaysiz.`,
          link: lessonPath(l.id),
          dedupeKey: `olesson-soon:${l.id}:${l.teacherId}`,
        },
      ]);
      return [...students, ...teacher];
    });
    dispatchNotifications(ids);
    sent += ids.length;
  }
  return sent;
}

/** The teacher ends the stream: the room closes for everyone; the lesson is over. */
export async function endLiveLesson(actor: Actor, id: string, now = new Date()) {
  const l = await ownPlatform(actor, id);
  if (l.status === 'ended' && l.liveEndedAt) return;
  await db.transaction(async (tx) => {
    await tx.update(onlineLessons).set({ status: 'ended', liveEndedAt: now, updatedAt: now }).where(eq(onlineLessons.id, id));
    await audit(tx, actor.id, 'lesson.live_end', 'online_lesson', id, { title: l.title });
  });
  await closeRoom(requireSchoolId(), 'lesson', id);
  await publishToUsers(await liveAudience(l), 'live', { kind: 'lesson', id, state: 'ended' });
}

/**
 * Entering the stream. The teacher of the lesson hosts it; its students (its class or group and the
 * extra audiences) watch; an administrator may watch it too. Parents do not enter a class's live lesson.
 * Students enter only while it is on air.
 */
export async function joinLiveLesson(actor: Actor & { fullName: string }, id: string, now = new Date()) {
  const r = await visibleLesson(actor, id);
  if (r.liveMode !== 'platform') throw badRequest('Bu dars platformadagi jonli efir emas');
  if (r.status === 'cancelled') throw notFound('Dars topilmadi');
  if (actor.role === 'parent') throw forbidden('Jonli darsni faqat shu dars o‘quvchilari ko‘ra oladi', 'students_only');
  const host = actor.role === 'teacher' && manages(actor, r);
  if (!onAir(r) || lessonPhase(r, now.getTime()).phase !== 'live') {
    throw conflict(r.liveEndedAt || r.status === 'ended' ? 'Efir tugagan' : 'Ustoz hali efirni boshlamadi', r.liveEndedAt ? 'live_ended' : 'live_not_started');
  }
  const info = await joinToken({ schoolId: requireSchoolId(), kind: 'lesson', refId: id, user: actor, liveRole: host ? 'host' : 'viewer' });
  await markPresence('lesson', id, actor.id, now);
  return {
    ...info,
    title: r.title,
    subject: r.subjectName,
    className: r.className,
    teacherName: r.teacherName,
    startedAt: r.liveStartedAt,
    recordingNow: Boolean(await openRecording('lesson', id)),
  };
}

/**
 * May this person watch the lesson's stream (through the website: live-relay.ts)? The same rule as joining:
 * those who see the lesson, never parents. Returns whether it is on air; writes nothing.
 */
export async function canWatchLiveLesson(actor: Actor, id: string): Promise<boolean> {
  const r = await visibleLesson(actor, id);
  if (r.liveMode !== 'platform' || r.status === 'cancelled') throw notFound('Dars topilmadi');
  if (actor.role === 'parent') throw forbidden('Jonli darsni faqat shu dars o‘quvchilari ko‘ra oladi', 'students_only');
  return onAir(r);
}

/** A heartbeat from an open stream page (who watched and how long). */
export async function liveLessonPresence(actor: Actor, id: string, now = new Date()) {
  const r = await visibleLesson(actor, id);
  if (!onAir(r)) return { onAir: false };
  await markPresence('lesson', id, actor.id, now);
  return { onAir: true };
}

/** Only the lesson's teacher records its stream, and only while on air. */
export async function assertCanRecordLesson(actor: Actor, id: string) {
  const l = await ownPlatform(actor, id);
  if (!onAir(l)) throw conflict('Efir boshlanmagan yoki tugagan', 'not_on_air');
  if (actor.role !== 'teacher') throw forbidden('Yozuvni dars o‘qituvchisi oladi');
  return l;
}

/** For the teacher: who of the lesson's students was in the stream, and for how long. */
export async function liveLessonAttendance(actor: Actor, id: string) {
  const l = await ownPlatform(actor, id);
  const extra = await extraAudiencesOf(id);
  const students: { id: string; fullName: string }[] = [];
  for (const aid of [l.assignmentId, ...extra]) {
    const a = await getAssignment(aid);
    if (a) students.push(...(await assignmentRoster({ classId: a.classId, groupId: a.groupId })));
  }
  const seen = new Map((await attendanceOf('lesson', id)).map((x) => [x.userId, x]));
  const unique = [...new Map(students.map((s) => [s.id, s])).values()];
  return unique.map((s) => ({ id: s.id, fullName: s.fullName, joinedAt: seen.get(s.id)?.firstJoinedAt ?? null, seconds: seen.get(s.id)?.seconds ?? 0 }));
}

/** The lesson's saved stream recordings (the page shows them with what this viewer may watch). */
export async function lessonRecordings(actor: Actor, id: string) {
  await visibleLesson(actor, id);
  return (await recordingsOf('lesson', id)).map((r) => presentRecording(r));
}

/** For services/recording-access.ts: the lesson as this viewer sees it (or not found). */
export async function lessonForRecording(actor: Actor, id: string) {
  const r = await visibleLesson(actor, id);
  return { lesson: r, staff: isStaff(actor) && (actor.role === 'admin' || manages(actor, r)), endsAt: lessonPhase(r).endsAt };
}

// A saved stream recording is told to the lesson's students once («Dars yozuvi tayyor»).
onRecordingReady('lesson', async (rec) => {
  const [l] = await lessonQuery().where(eq(onlineLessons.id, rec.refId)).limit(1);
  if (!l || l.status === 'cancelled') return;
  const ids = await db.transaction((tx) =>
    announce(tx, l.id, {
      title: 'Dars yozuvi tayyor',
      dedupe: `olesson-rec:${rec.id}`,
      withParents: l.notifyParents,
      assignmentId: l.assignmentId,
      kind: 'lesson.recording',
      card: { ...l, liveRecording: true },
    }),
  );
  dispatchNotifications(ids);
});

// ---------------------------------------------------------------- the video and the materials

/** Bytes used by uploaded lesson videos (for the storage limit). */
export async function videoStorageUsed(): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`coalesce(sum(${files.sizeBytes}), 0)::bigint` })
    .from(files)
    .where(eq(files.kind, 'lesson_video'));
  return Number(r?.n ?? 0);
}

export type VideoLimits = { maxBytes: number; quotaBytes: number; expectedBytes?: number | null; reserveBytes?: number };

/** Refuses an upload that would pass the video storage limit or nearly fill the disk (before any byte is written). */
export async function assertVideoRoom(limits: VideoLimits, incoming = limits.expectedBytes ?? 0) {
  const used = await videoStorageUsed();
  const gb = (n: number) => (n / 1024 ** 3).toFixed(1);
  if (used + incoming > limits.quotaBytes)
    throw new AppError(
      507,
      'video_storage_full',
      `Video darslar uchun ajratilgan joy to‘lgan (${gb(used)} / ${gb(limits.quotaBytes)} GB). Eski videolarni o‘chiring yoki administrator VIDEO_STORAGE_GB ni oshirsin.`,
    );
  const free = await freeUploadBytes();
  if (free !== null && free - incoming < (limits.reserveBytes ?? 1024 ** 3)) throw new AppError(507, 'disk_full', 'Serverda bo‘sh joy kam — video qabul qilinmadi. Administratorga xabar bering.');
}

/** Streams the teacher's video to disk and attaches it (an older one is replaced and removed). */
export async function attachLessonVideo(actor: Actor, id: string, stream: Readable, originalName: string, limits: VideoLimits) {
  const l = await own(actor, id);
  if (l.status === 'cancelled') throw conflict('Bekor qilingan darsga video qo‘shib bo‘lmaydi');
  await assertVideoRoom(limits);
  const stored = await storeVideoStream(stream, limits.maxBytes);
  let oldKeys: string[] = [];
  try {
    // The limit is checked again with the real size (two uploads at once cannot both pass it).
    await assertVideoRoom({ ...limits, reserveBytes: 0 }, 0);
    const name = (originalName || 'video').replace(/[\\/\0]/g, '_').slice(0, 150);
    oldKeys = await db.transaction(async (tx) => {
      const [f] = await tx
        .insert(files)
        .values({ kind: 'lesson_video', ownerId: actor.id, originalName: name, mime: stored.mime, sizeBytes: stored.size, sha256: stored.sha256, storageKey: stored.key })
        .returning({ id: files.id });
      await tx.update(onlineLessons).set({ videoFileId: f!.id, updatedAt: new Date() }).where(eq(onlineLessons.id, id));
      await audit(tx, actor.id, 'lesson.video', 'online_lesson', id, { size: stored.size, mime: stored.mime });
      return l.videoFileId ? deleteFileRows(tx, [l.videoFileId]) : [];
    });
  } catch (err) {
    await removeFromDisk([stored.key]);
    throw err;
  }
  await removeFromDisk(oldKeys);
  if (!l.notifiedAt) await announceLesson(id);
  return { size: stored.size, mime: stored.mime };
}

export async function removeLessonVideo(actor: Actor, id: string) {
  const l = await own(actor, id);
  if (!l.videoFileId) return;
  const keys = await db.transaction(async (tx) => {
    await tx.update(onlineLessons).set({ videoFileId: null, updatedAt: new Date() }).where(eq(onlineLessons.id, id));
    await audit(tx, actor.id, 'lesson.video_remove', 'online_lesson', id, {});
    return deleteFileRows(tx, [l.videoFileId!]);
  });
  await removeFromDisk(keys);
}

export async function addLessonMaterials(actor: Actor, id: string, uploads: UploadInput[], titles: (string | undefined)[] = []) {
  const l = await own(actor, id);
  if (l.status === 'cancelled') throw conflict('Bekor qilingan darsga material qo‘shib bo‘lmaydi');
  if (!uploads.length) throw badRequest('Faylni tanlang', 'file_missing');
  if (Number(l.materialsCount) + uploads.length > MAX_MATERIALS) throw badRequest(`Bitta darsga ko‘pi bilan ${MAX_MATERIALS} ta material`);
  return withStoredFiles(actor.id, 'lesson_material', uploads, ACCEPT.lessonMaterial, async (tx, rows) => {
    const made = await tx
      .insert(onlineLessonMaterials)
      .values(rows.map((f, i) => ({ lessonId: id, fileId: f.id, title: (titles[i]?.trim() || f.originalName).slice(0, 160), createdBy: actor.id })))
      .returning({ id: onlineLessonMaterials.id });
    await audit(tx, actor.id, 'lesson.material_add', 'online_lesson', id, { count: rows.length });
    return made.map((m) => m.id);
  });
}

export async function removeLessonMaterial(actor: Actor, id: string, materialId: string) {
  await own(actor, id);
  const keys = await db.transaction(async (tx) => {
    const [m] = await tx
      .delete(onlineLessonMaterials)
      .where(and(eq(onlineLessonMaterials.id, materialId), eq(onlineLessonMaterials.lessonId, id)))
      .returning({ fileId: onlineLessonMaterials.fileId });
    if (!m) throw notFound('Material topilmadi');
    await audit(tx, actor.id, 'lesson.material_remove', 'online_lesson', id, {});
    return deleteFileRows(tx, [m.fileId]);
  });
  await removeFromDisk(keys);
}

// ---------------------------------------------------------------- the bot's message

/**
 * The «ONLAYN DARS» message as the bot sends it now (the state at sending time), the link to the
 * lesson page, and the video file when the Bot API can take it (MP4 up to 50 MB; otherwise the link).
 */
export async function lessonTelegramCard(id: string, now = Date.now()) {
  const [r] = await lessonQuery().where(eq(onlineLessons.id, id)).limit(1);
  if (!r) return null;
  const row = r;
  const lines = lessonCardLines(row, now);
  const p = lessonPhase(row, now);
  let video: { storageKey: string; size: number; name: string } | null = null;
  if (row.videoFileId && p.phase !== 'cancelled') {
    const f = await db.query.files.findFirst({ where: eq(files.id, row.videoFileId), columns: { storageKey: true, sizeBytes: true, mime: true, originalName: true } });
    if (f && f.mime === 'video/mp4' && f.sizeBytes <= TELEGRAM_VIDEO_MAX_BYTES) video = { storageKey: f.storageKey, size: f.sizeBytes, name: f.originalName };
  }
  return { lines, title: row.title, path: lessonPath(id), phase: p.phase, video };
}
