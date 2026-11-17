/**
 * Timetable organization: bell schedule per shift, a class's or teacher's week laid out by weekday
 * and lesson with times, teachers and rooms, and clash detection (a teacher or a room in two
 * places at once). The same clash rules are used by manual edits and by the timetable import.
 */
import { and, asc, eq, isNull, ne, or } from 'drizzle-orm';
import { db, type Tx } from '../db/index.js';
import { classes, classGroups, lessonTimes, parentLinks, scheduleEntries, studentProfiles, subjects, teachingAssignments, users } from '../db/schema.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { WEEKDAYS_UZ } from '../lib/time.js';
import { matchKey } from '../lib/text.js';
import type { Actor } from './access.js';
import { audit } from './audit.js';
import { assignmentVisibleTo, DEFAULT_DIVISION } from './groups.js';

export type LessonTime = { shift: number; lessonNumber: number; startsAt: string; endsAt: string };
export type TimeMap = Map<string, { start: string; end: string }>;

const hhmm = (t: string) => t.slice(0, 5);
export const timeKey = (shift: number, lesson: number) => `${shift}:${lesson}`;

export async function listLessonTimes(tx: Tx = db): Promise<LessonTime[]> {
  const rows = await tx.select().from(lessonTimes).orderBy(asc(lessonTimes.shift), asc(lessonTimes.lessonNumber));
  return rows.map((r) => ({ shift: r.shift, lessonNumber: r.lessonNumber, startsAt: hhmm(r.startsAt), endsAt: hhmm(r.endsAt) }));
}

export async function timeMap(tx: Tx = db): Promise<TimeMap> {
  return new Map((await listLessonTimes(tx)).map((t) => [timeKey(t.shift, t.lessonNumber), { start: t.startsAt, end: t.endsAt }]));
}

/** Replace the bell schedule of one shift. Lessons must be in order and must not overlap. */
export async function setLessonTimes(actorId: string, shift: 1 | 2, items: { lessonNumber: number; startsAt: string; endsAt: string }[]) {
  const sorted = [...items].sort((a, b) => a.lessonNumber - b.lessonNumber);
  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i]!;
    if (t.startsAt >= t.endsAt) throw badRequest(`${t.lessonNumber}-dars: boshlanish vaqti tugashidan oldin bo‘lsin`);
    if (i > 0 && sorted[i - 1]!.lessonNumber === t.lessonNumber) throw badRequest(`${t.lessonNumber}-dars ikki marta yozilgan`);
    if (i > 0 && sorted[i - 1]!.endsAt > t.startsAt) throw badRequest(`${t.lessonNumber}-dars oldingi dars tugamasdan boshlanadi`);
  }
  await db.transaction(async (tx) => {
    await tx.delete(lessonTimes).where(eq(lessonTimes.shift, shift));
    if (sorted.length) await tx.insert(lessonTimes).values(sorted.map((t) => ({ shift, lessonNumber: t.lessonNumber, startsAt: t.startsAt, endsAt: t.endsAt })));
    await audit(tx, actorId, 'lesson_times.set', 'lesson_times', String(shift), { lessons: sorted.length });
  });
  return listLessonTimes();
}

// ---------------- Clashes ----------------

export type Slot = {
  /** The schedule entry itself (skipped when comparing; null for a new lesson). */
  entryId?: string | null;
  classId: string;
  className: string;
  /** null = the whole class. */
  groupId?: string | null;
  groupName?: string | null;
  /** The group's division (groups of different divisions never share a slot). */
  division?: string | null;
  shift: number;
  weekday: number;
  lessonNumber: number;
  teacherId: string;
  teacherName?: string;
  room: string | null;
};

function overlaps(a: Slot, b: Slot, times: TimeMap): boolean {
  if (a.weekday !== b.weekday) return false;
  if (a.shift === b.shift) return a.lessonNumber === b.lessonNumber;
  const ta = times.get(timeKey(a.shift, a.lessonNumber));
  const tb = times.get(timeKey(b.shift, b.lessonNumber));
  return Boolean(ta && tb && ta.start < tb.end && tb.start < ta.end);
}

export const roomKey = (room: string | null) => (room ? matchKey(room).replace(/\s+/g, '') : null);

const inClass = (o: Slot) => `${o.className} sinfida${o.groupName ? ` (${o.groupName})` : ''}`;
const toClass = (o: Slot) => `${o.className} sinfiga${o.groupName ? ` (${o.groupName})` : ''}`;

/**
 * Human-readable reason why `slot` cannot be placed next to `others`, or null. Within one class:
 * a whole-class lesson takes the whole slot, two groups may study at the same time (but not with
 * the same teacher or in the same room). Across classes: the teacher and the room must be free.
 */
export function clashReason(slot: Slot, others: Slot[], times: TimeMap): string | null {
  for (const o of others) {
    if ((slot.entryId && o.entryId === slot.entryId) || !overlaps(slot, o, times)) continue;
    if (o.classId === slot.classId) {
      // The same class and slot: allowed only for two different groups of the same division.
      if (!o.groupId || !slot.groupId) return `${o.className} sinfida bu vaqtda ${o.groupId ? 'guruh darsi' : 'butun sinf darsi'} bor`;
      if (o.groupId === slot.groupId) return `${inClass(o)} bu vaqtda boshqa dars bor`;
      if ((o.division ?? DEFAULT_DIVISION) !== (slot.division ?? DEFAULT_DIVISION))
        return `${o.className} sinfida bu vaqtda «${o.division ?? DEFAULT_DIVISION}» bo‘linishidagi ${o.groupName ?? 'guruh'} darsi bor — boshqa bo‘linish guruhi bilan bir vaqtda bo‘lmaydi`;
    }
    if (o.teacherId === slot.teacherId) return `O‘qituvchi ${o.teacherName ?? ''} bu vaqtda ${inClass(o)} dars o‘tadi`.replace('  ', ' ');
    const rk = roomKey(slot.room);
    if (rk && rk === roomKey(o.room)) return `${slot.room} xona bu vaqtda ${toClass(o)} band`;
  }
  return null;
}

/** All timetable slots of one weekday (optionally excluding one class). */
export async function daySlots(tx: Tx, weekday: number, excludeClassId?: string): Promise<Slot[]> {
  const rows = await tx
    .select({
      entryId: scheduleEntries.id,
      classId: scheduleEntries.classId,
      className: classes.name,
      groupId: scheduleEntries.groupId,
      groupName: classGroups.name,
      division: classGroups.division,
      shift: classes.shift,
      weekday: scheduleEntries.weekday,
      lessonNumber: scheduleEntries.lessonNumber,
      teacherId: teachingAssignments.teacherId,
      teacherName: users.fullName,
      room: scheduleEntries.room,
      classRoom: classes.room,
    })
    .from(scheduleEntries)
    .innerJoin(classes, eq(classes.id, scheduleEntries.classId))
    .innerJoin(teachingAssignments, eq(teachingAssignments.id, scheduleEntries.assignmentId))
    .innerJoin(users, eq(users.id, teachingAssignments.teacherId))
    .leftJoin(classGroups, eq(classGroups.id, scheduleEntries.groupId))
    .where(excludeClassId ? and(eq(scheduleEntries.weekday, weekday), ne(scheduleEntries.classId, excludeClassId)) : eq(scheduleEntries.weekday, weekday));
  // A lesson without its own room takes place in the class's room.
  return rows.map(({ classRoom, ...r }) => ({ ...r, room: r.room ?? classRoom }));
}

// ---------------- Organized timetables ----------------

export type TimetableLesson = {
  id: string;
  lessonNumber: number;
  startsAt: string | null;
  endsAt: string | null;
  subjectName: string;
  teacherName: string;
  className: string;
  /** null = the whole class. */
  groupId: string | null;
  groupName: string | null;
  room: string | null;
};
export type TimetableDay = { weekday: number; name: string; lessons: TimetableLesson[] };

function organize(rows: (Omit<TimetableLesson, 'startsAt' | 'endsAt'> & { weekday: number; shift: number })[], times: TimeMap): TimetableDay[] {
  const days: TimetableDay[] = [];
  for (let d = 1; d <= 6; d++) {
    const lessons = rows
      .filter((r) => r.weekday === d)
      .sort((a, b) => {
        const ta = times.get(timeKey(a.shift, a.lessonNumber))?.start ?? '';
        const tb = times.get(timeKey(b.shift, b.lessonNumber))?.start ?? '';
        if (ta && tb && ta !== tb) return ta.localeCompare(tb);
        return a.lessonNumber - b.lessonNumber || (a.groupName ?? '').localeCompare(b.groupName ?? '', undefined, { numeric: true });
      })
      .map(({ weekday: _w, shift, ...l }) => {
        const t = times.get(timeKey(shift, l.lessonNumber));
        return { ...l, startsAt: t?.start ?? null, endsAt: t?.end ?? null };
      });
    days.push({ weekday: d, name: WEEKDAYS_UZ[d]!, lessons });
  }
  return days;
}

const lessonQuery = () =>
  db
    .select({
      id: scheduleEntries.id,
      weekday: scheduleEntries.weekday,
      lessonNumber: scheduleEntries.lessonNumber,
      room: scheduleEntries.room,
      subjectName: subjects.name,
      teacherName: users.fullName,
      className: classes.name,
      groupId: scheduleEntries.groupId,
      groupName: classGroups.name,
      shift: classes.shift,
      classRoom: classes.room,
    })
    .from(scheduleEntries)
    .innerJoin(classes, eq(classes.id, scheduleEntries.classId))
    .innerJoin(teachingAssignments, eq(teachingAssignments.id, scheduleEntries.assignmentId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .innerJoin(users, eq(users.id, teachingAssignments.teacherId))
    .leftJoin(classGroups, eq(classGroups.id, scheduleEntries.groupId));

export async function assertCanViewClassTimetable(actor: Actor, classId: string) {
  if (actor.role === 'admin') return;
  if (actor.role === 'teacher') {
    const ta = await db.query.teachingAssignments.findFirst({ where: and(eq(teachingAssignments.teacherId, actor.id), eq(teachingAssignments.classId, classId)) });
    const cls = await db.query.classes.findFirst({ where: eq(classes.id, classId), columns: { homeroomTeacherId: true } });
    if (ta || cls?.homeroomTeacherId === actor.id) return;
  }
  if (actor.role === 'student') {
    const p = await db.query.studentProfiles.findFirst({ where: eq(studentProfiles.userId, actor.id) });
    if (p?.classId === classId) return;
  }
  if (actor.role === 'parent') {
    const rows = await db
      .select({ classId: studentProfiles.classId })
      .from(parentLinks)
      .innerJoin(studentProfiles, eq(studentProfiles.userId, parentLinks.studentId))
      .where(eq(parentLinks.parentId, actor.id));
    if (rows.some((r) => r.classId === classId)) return;
  }
  throw forbidden();
}

/**
 * A class's week. With `studentId`: that student's own week — the whole class's lessons and only
 * their group's (otherwise every group's lessons, each labelled with its group).
 */
/**
 * A class's week. `studentId` / `studentIds`: only the whole class's lessons and those of these
 * students' groups (a student, or a parent's children in the class); without them — every group.
 */
export async function classTimetable(classId: string, opts: { studentId?: string | null; studentIds?: string[] } = {}) {
  const cls = await db.query.classes.findFirst({ where: eq(classes.id, classId) });
  if (!cls) throw notFound('Sinf topilmadi');
  const ids = opts.studentIds ?? (opts.studentId ? [opts.studentId] : null);
  const where = ids
    ? and(eq(scheduleEntries.classId, classId), ids.length ? or(...ids.map((id) => assignmentVisibleTo(id))) : isNull(teachingAssignments.groupId))
    : eq(scheduleEntries.classId, classId);
  const [rows, times] = await Promise.all([lessonQuery().where(where), timeMap()]);
  return {
    kind: 'class' as const,
    title: `${cls.name} sinf`,
    class: { id: cls.id, name: cls.name, gradeLevel: cls.gradeLevel, shift: cls.shift, room: cls.room },
    days: organize(
      rows.map((r) => ({ ...r, room: r.room ?? r.classRoom })),
      times,
    ),
    lessonTimes: [...times.entries()].filter(([k]) => k.startsWith(`${cls.shift}:`)).map(([k, v]) => ({ lessonNumber: Number(k.split(':')[1]), startsAt: v.start, endsAt: v.end })),
  };
}

export async function teacherTimetable(teacherId: string) {
  const t = await db.query.users.findFirst({ where: eq(users.id, teacherId), columns: { fullName: true, role: true } });
  if (!t || t.role !== 'teacher') throw notFound('O‘qituvchi topilmadi');
  const [rows, times] = await Promise.all([lessonQuery().where(eq(teachingAssignments.teacherId, teacherId)), timeMap()]);
  return {
    kind: 'teacher' as const,
    title: t.fullName,
    days: organize(
      rows.map((r) => ({ ...r, room: r.room ?? r.classRoom })),
      times,
    ),
  };
}
export type Timetable = Awaited<ReturnType<typeof classTimetable>> | Awaited<ReturnType<typeof teacherTimetable>>;
