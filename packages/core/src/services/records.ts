import { and, asc, desc, eq, exists, gte, inArray, lte, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import {
  attendance,
  classes,
  classGroupMembers,
  classGroups,
  grades,
  homework,
  scheduleEntries,
  studentProfiles,
  subjects,
  teachingAssignments,
  topics,
  users,
  type AttendanceStatus,
  type GradeKind,
} from '../db/schema.js';
import { badRequest, notFound } from '../lib/errors.js';
import { addDays, schoolToday } from '../lib/time.js';
import { assertAssignmentAccess, parentIdsOf, type Actor } from './access.js';
import { audit } from './audit.js';
import { createNotifications, dispatchNotifications, type NotificationInput } from './notifications.js';
import { getAssignment } from './academic.js';
import { assignmentRoster, assignmentVisibleTo } from './groups.js';
import { assertTopicFitsAssignment } from './topics.js';

/** Students of a class plus their linked parents (for notification fan-out). */
export async function classAudience(classId: string) {
  const students = await db
    .select({ id: users.id })
    .from(studentProfiles)
    .innerJoin(users, eq(users.id, studentProfiles.userId))
    .where(and(eq(studentProfiles.classId, classId), eq(users.isActive, true)));
  const studentIds = students.map((s) => s.id);
  const parents = await parentIdsOf(studentIds);
  return { studentIds, parents };
}

/** Students an assignment concerns (the class, or only its group) plus their parents. */
export async function assignmentAudience(ta: { classId: string; groupId: string | null }) {
  const studentIds = (await assignmentRoster(ta)).map((s) => s.id);
  return { studentIds, parents: await parentIdsOf(studentIds) };
}

// ---------------- Homework ----------------
export async function createHomework(actor: Actor, input: { assignmentId: string; title: string; description: string; dueDate: string; topicId?: string | null }) {
  const ta = await assertAssignmentAccess(actor, input.assignmentId);
  if (input.dueDate < schoolToday()) throw badRequest('Muddat o‘tgan sana bo‘lishi mumkin emas');
  const topic = input.topicId ? await assertTopicFitsAssignment(input.topicId, ta) : null;
  const info = await getAssignment(ta.id);
  const { studentIds, parents } = await assignmentAudience(ta);

  const { row, ids } = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(homework)
      .values({ assignmentId: ta.id, title: input.title.trim(), description: input.description.trim(), dueDate: input.dueDate, topicId: topic?.id ?? null, createdBy: actor.id })
      .returning();
    const items: NotificationInput[] = [];
    const body = `${info?.subjectName ?? ''}: ${row!.title}${topic ? `\nMavzu: ${topic.title}` : ''}\nMuddat: ${row!.dueDate}`;
    for (const sid of studentIds) {
      items.push({ userId: sid, kind: 'homework.new', title: 'Yangi uy vazifasi', body, dedupeKey: `hw-new:${row!.id}:${sid}` });
      for (const pid of parents.get(sid) ?? []) {
        items.push({ userId: pid, kind: 'homework.new', title: 'Farzandingizga yangi uy vazifasi', body, dedupeKey: `hw-new:${row!.id}:${pid}` });
      }
    }
    const ids = await createNotifications(tx, items);
    await audit(tx, actor.id, 'homework.create', 'homework', row!.id);
    return { row: row!, ids };
  });
  dispatchNotifications(ids);
  return row;
}

export async function updateHomework(actor: Actor, id: string, patch: { title?: string; description?: string; dueDate?: string; topicId?: string | null }) {
  const hw = await db.query.homework.findFirst({ where: eq(homework.id, id) });
  if (!hw) throw notFound('Uy vazifasi topilmadi');
  const ta = await assertAssignmentAccess(actor, hw.assignmentId);
  const set: Partial<typeof homework.$inferInsert> = { updatedAt: new Date() };
  if (patch.title !== undefined) set.title = patch.title.trim();
  if (patch.description !== undefined) set.description = patch.description.trim();
  if (patch.dueDate !== undefined) set.dueDate = patch.dueDate;
  if (patch.topicId !== undefined) set.topicId = patch.topicId ? (await assertTopicFitsAssignment(patch.topicId, ta)).id : null;
  return db.transaction(async (tx) => {
    const [row] = await tx.update(homework).set(set).where(eq(homework.id, id)).returning();
    await audit(tx, actor.id, 'homework.update', 'homework', id, { fields: Object.keys(patch) });
    return row!;
  });
}

export async function deleteHomework(actor: Actor, id: string) {
  const hw = await db.query.homework.findFirst({ where: eq(homework.id, id) });
  if (!hw) throw notFound('Uy vazifasi topilmadi');
  await assertAssignmentAccess(actor, hw.assignmentId);
  await db.transaction(async (tx) => {
    await tx.delete(homework).where(eq(homework.id, id));
    await audit(tx, actor.id, 'homework.delete', 'homework', id);
  });
}

const homeworkColumns = {
  id: homework.id,
  title: homework.title,
  description: homework.description,
  dueDate: homework.dueDate,
  createdAt: homework.createdAt,
  assignmentId: homework.assignmentId,
  topicId: homework.topicId,
  topicTitle: topics.title,
  subjectName: subjects.name,
  className: classes.name,
  /** null = the whole class; otherwise only this group got the homework. */
  groupName: classGroups.name,
  teacherName: users.fullName,
};

function homeworkQuery() {
  return db
    .select(homeworkColumns)
    .from(homework)
    .innerJoin(teachingAssignments, eq(teachingAssignments.id, homework.assignmentId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .innerJoin(classes, eq(classes.id, teachingAssignments.classId))
    .innerJoin(users, eq(users.id, teachingAssignments.teacherId))
    .leftJoin(classGroups, eq(classGroups.id, teachingAssignments.groupId))
    .leftJoin(topics, eq(topics.id, homework.topicId));
}

export async function homeworkForTeacher(teacherId: string, assignmentId?: string) {
  const conds = [eq(teachingAssignments.teacherId, teacherId)];
  if (assignmentId) conds.push(eq(homework.assignmentId, assignmentId));
  return homeworkQuery()
    .where(and(...conds))
    .orderBy(desc(homework.dueDate))
    .limit(200);
}

/** Homework a student gets (their class; of group assignments only their group's), from `fromDate` on. */
export async function homeworkForStudent(studentId: string, classId: string, fromDate = addDays(schoolToday(), -14)) {
  return homeworkQuery()
    .where(and(eq(teachingAssignments.classId, classId), assignmentVisibleTo(studentId), gte(homework.dueDate, fromDate)))
    .orderBy(asc(homework.dueDate))
    .limit(200);
}

// ---------------- Grades ----------------
/** «Chorak 2 bahosi», «Yillik baho»… — empty for an ordinary lesson grade. */
export function gradeKindLabel(kind: GradeKind, term: number): string {
  if (kind === 'term') return `${term}-chorak bahosi`;
  if (kind === 'semester') return `${term}-semestr bahosi`;
  if (kind === 'year') return 'Yillik baho';
  return '';
}

/** Term 1–4 for a term grade, 1–2 for a semester, 0 otherwise (the database checks the same). */
function checkTerm(kind: GradeKind, term: number): number {
  if (kind === 'term' && !(term >= 1 && term <= 4)) throw badRequest('Chorak raqami 1–4 bo‘lishi kerak');
  if (kind === 'semester' && !(term >= 1 && term <= 2)) throw badRequest('Semestr raqami 1 yoki 2 bo‘lishi kerak');
  return kind === 'term' || kind === 'semester' ? term : 0;
}

const isUniqueViolation = (e: unknown, constraint: string) => {
  const err = e as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } };
  const c = err.cause ?? err;
  return c.code === '23505' && c.constraint === constraint;
};

export async function addGrades(
  actor: Actor,
  input: { assignmentId: string; gradedOn: string; kind?: GradeKind; term?: number; entries: { studentId: string; value: number; comment?: string | null }[] },
) {
  const ta = await assertAssignmentAccess(actor, input.assignmentId);
  if (input.gradedOn > schoolToday()) throw badRequest('Kelajakdagi sanaga baho qo‘yib bo‘lmaydi');
  const kind = input.kind ?? 'lesson';
  const term = checkTerm(kind, input.term ?? 0);
  const kindLabel = gradeKindLabel(kind, term);
  await assertStudentsInRoster(
    input.entries.map((e) => e.studentId),
    ta,
  );
  const info = await getAssignment(ta.id);
  const parents = await parentIdsOf(input.entries.map((e) => e.studentId));

  const { rows, ids } = await db
    .transaction(async (tx) => {
      const rows = await tx
        .insert(grades)
        .values(
          input.entries.map((e) => ({ studentId: e.studentId, assignmentId: ta.id, value: e.value, comment: e.comment?.trim() || null, gradedOn: input.gradedOn, kind, term, createdBy: actor.id })),
        )
        .returning();
      const items: NotificationInput[] = [];
      for (const g of rows) {
        const body = `${info?.subjectName ?? ''}: ${g.value} baho${kindLabel ? ` — ${kindLabel.toLowerCase()}` : ''} (${g.gradedOn})${g.comment ? `\nIzoh: ${g.comment}` : ''}`;
        items.push({ userId: g.studentId, kind: 'grade.new', title: kindLabel || 'Yangi baho', body, dedupeKey: `grade:${g.id}:${g.studentId}` });
        for (const pid of parents.get(g.studentId) ?? [])
          items.push({ userId: pid, kind: 'grade.new', title: kindLabel ? `Farzandingiz: ${kindLabel.toLowerCase()}` : 'Farzandingiz baho oldi', body, dedupeKey: `grade:${g.id}:${pid}` });
      }
      const ids = await createNotifications(tx, items);
      await audit(tx, actor.id, 'grade.create', 'grade', null, { assignmentId: ta.id, count: rows.length, ...(kind !== 'lesson' ? { kind, term } : {}) });
      return { rows, ids };
    })
    .catch((e: unknown) => {
      if (isUniqueViolation(e, 'grades_final_uq')) throw badRequest(`Bu o‘quvchiga ${kindLabel.toLowerCase()} allaqachon qo‘yilgan — uni tahrirlang`, 'final_grade_exists');
      throw e;
    });
  dispatchNotifications(ids);
  return rows;
}

/**
 * Changes a grade. The reason is kept in the audit log with the old and the new value (who and
 * when come with every audit record) and is told to the student and parents with the change.
 */
export async function updateGrade(actor: Actor, id: string, patch: { value?: number; comment?: string | null; reason?: string | null }) {
  const g = await db.query.grades.findFirst({ where: eq(grades.id, id) });
  if (!g) throw notFound('Baho topilmadi');
  await assertAssignmentAccess(actor, g.assignmentId);
  const info = await getAssignment(g.assignmentId);
  const parents = await parentIdsOf([g.studentId]);
  const { row, ids } = await db.transaction(async (tx) => {
    const set: Partial<typeof grades.$inferInsert> = { updatedAt: new Date() };
    if (patch.value !== undefined) set.value = patch.value;
    if (patch.comment !== undefined) set.comment = patch.comment?.trim() || null;
    const [row] = await tx.update(grades).set(set).where(eq(grades.id, id)).returning();
    let ids: string[] = [];
    const reason = patch.reason?.trim() || null;
    if (patch.value !== undefined && patch.value !== g.value) {
      const body = `${info?.subjectName ?? ''}: ${g.value} → ${patch.value} (${g.gradedOn})${reason ? `\nSabab: ${reason}` : ''}`;
      const stamp = Date.now();
      ids = await createNotifications(tx, [
        { userId: g.studentId, kind: 'grade.changed', title: 'Baho o‘zgartirildi', body, dedupeKey: `grade-chg:${id}:${stamp}:${g.studentId}` },
        ...(parents.get(g.studentId) ?? []).map((pid) => ({ userId: pid, kind: 'grade.changed', title: 'Farzandingiz bahosi o‘zgartirildi', body, dedupeKey: `grade-chg:${id}:${stamp}:${pid}` })),
      ]);
    }
    // Audit keeps the previous value so corrections are traceable.
    await audit(tx, actor.id, 'grade.update', 'grade', id, { from: g.value, to: patch.value ?? g.value, studentId: g.studentId, reason });
    return { row: row!, ids };
  });
  dispatchNotifications(ids);
  return row;
}

export async function deleteGrade(actor: Actor, id: string, reason?: string | null) {
  const g = await db.query.grades.findFirst({ where: eq(grades.id, id) });
  if (!g) throw notFound('Baho topilmadi');
  await assertAssignmentAccess(actor, g.assignmentId);
  await db.transaction(async (tx) => {
    await tx.delete(grades).where(eq(grades.id, id));
    await audit(tx, actor.id, 'grade.delete', 'grade', id, { value: g.value, studentId: g.studentId, kind: g.kind, term: g.term, reason: reason?.trim() || null });
  });
}

export async function gradesForAssignment(actor: Actor, assignmentId: string) {
  await assertAssignmentAccess(actor, assignmentId);
  return db
    .select({ id: grades.id, studentId: grades.studentId, studentName: users.fullName, value: grades.value, comment: grades.comment, gradedOn: grades.gradedOn, kind: grades.kind, term: grades.term })
    .from(grades)
    .innerJoin(users, eq(users.id, grades.studentId))
    .where(eq(grades.assignmentId, assignmentId))
    .orderBy(desc(grades.gradedOn), asc(users.fullName))
    .limit(1000);
}

/** A student's grades, newest first; from `from` (YYYY-MM-DD) when given. */
export async function gradesForStudent(studentId: string, from?: string | null) {
  return db
    .select({ id: grades.id, value: grades.value, comment: grades.comment, gradedOn: grades.gradedOn, kind: grades.kind, term: grades.term, subjectName: subjects.name, teacherName: users.fullName })
    .from(grades)
    .innerJoin(teachingAssignments, eq(teachingAssignments.id, grades.assignmentId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .innerJoin(users, eq(users.id, teachingAssignments.teacherId))
    .where(from ? and(eq(grades.studentId, studentId), gte(grades.gradedOn, from)) : eq(grades.studentId, studentId))
    .orderBy(desc(grades.gradedOn))
    .limit(500);
}

// ---------------- Attendance ----------------
/** Every student must be one the assignment concerns: in its class, and in its group if it has one. */
async function assertStudentsInRoster(studentIds: string[], ta: { classId: string; groupId: string | null }) {
  if (studentIds.length === 0) throw badRequest('Ro‘yxat bo‘sh');
  const unique = [...new Set(studentIds)];
  if (unique.length !== studentIds.length) throw badRequest('Bir o‘quvchi ro‘yxatda ikki marta');
  const inGroup = ta.groupId
    ? exists(
        db
          .select({ one: sql`1` })
          .from(classGroupMembers)
          .where(and(eq(classGroupMembers.groupId, ta.groupId), eq(classGroupMembers.studentId, studentProfiles.userId))),
      )
    : undefined;
  const rows = await db
    .select({ id: studentProfiles.userId })
    .from(studentProfiles)
    .where(and(eq(studentProfiles.classId, ta.classId), inArray(studentProfiles.userId, unique), inGroup));
  if (rows.length !== unique.length) {
    throw badRequest(ta.groupId ? 'Ro‘yxatda bu guruhga tegishli bo‘lmagan o‘quvchi bor' : 'Ro‘yxatda bu sinfga tegishli bo‘lmagan o‘quvchi bor');
  }
}

export async function recordAttendance(actor: Actor, input: { assignmentId: string; date: string; entries: { studentId: string; status: AttendanceStatus; note?: string | null }[] }) {
  const ta = await assertAssignmentAccess(actor, input.assignmentId);
  if (input.date > schoolToday()) throw badRequest('Kelajakdagi sana uchun davomat yozib bo‘lmaydi');
  await assertStudentsInRoster(
    input.entries.map((e) => e.studentId),
    ta,
  );
  const info = await getAssignment(ta.id);
  const parents = await parentIdsOf(input.entries.map((e) => e.studentId));

  const ids = await db.transaction(async (tx) => {
    const previous = await tx
      .select({ studentId: attendance.studentId, status: attendance.status, note: attendance.note })
      .from(attendance)
      .where(and(eq(attendance.assignmentId, ta.id), eq(attendance.date, input.date)));
    const prevMap = new Map(previous.map((p) => [p.studentId, p.status]));
    const prevNote = new Map(previous.map((p) => [p.studentId, p.note]));

    for (const e of input.entries) {
      const note = e.note?.trim() || null;
      await tx
        .insert(attendance)
        .values({ studentId: e.studentId, assignmentId: ta.id, date: input.date, status: e.status, note, recordedBy: actor.id })
        .onConflictDoUpdate({
          target: [attendance.studentId, attendance.assignmentId, attendance.date],
          set: { status: e.status, note, recordedBy: actor.id, updatedAt: new Date() },
        });
    }

    // Notify parents only when a child becomes absent / late / leaves early (not on every save).
    const label: Record<AttendanceStatus, string> = { present: 'darsda', absent: 'darsga kelmadi', late: 'darsga kechikdi', excused: 'sababli qoldirdi', left_early: 'darsdan erta ketdi' };
    const items: NotificationInput[] = [];
    for (const e of input.entries) {
      if ((e.status === 'absent' || e.status === 'late' || e.status === 'left_early') && prevMap.get(e.studentId) !== e.status) {
        const body = `${info?.subjectName ?? ''} (${input.date}): farzandingiz ${label[e.status]}`;
        for (const pid of parents.get(e.studentId) ?? []) {
          items.push({ userId: pid, kind: 'attendance', title: 'Davomat', body, dedupeKey: `att:${ta.id}:${input.date}:${e.studentId}:${e.status}:${pid}` });
        }
      }
    }
    const ids = await createNotifications(tx, items);
    // Who changed what: every student whose mark or note changed, with the old and the new value.
    const changes = input.entries
      .filter((e) => prevMap.get(e.studentId) !== e.status || (prevNote.get(e.studentId) ?? null) !== (e.note?.trim() || null))
      .map((e) => ({ studentId: e.studentId, from: prevMap.get(e.studentId) ?? null, to: e.status }));
    await audit(tx, actor.id, 'attendance.record', 'teaching_assignment', ta.id, { date: input.date, count: input.entries.length, changed: changes.length, changes: changes.slice(0, 200) });
    return ids;
  });
  dispatchNotifications(ids);
}

export async function attendanceForAssignment(actor: Actor, assignmentId: string, date: string) {
  await assertAssignmentAccess(actor, assignmentId);
  return db
    .select({ studentId: attendance.studentId, status: attendance.status, note: attendance.note })
    .from(attendance)
    .where(and(eq(attendance.assignmentId, assignmentId), eq(attendance.date, date)));
}

export async function attendanceForStudent(studentId: string, from = addDays(schoolToday(), -60), to = schoolToday()) {
  const items = await db
    .select({ id: attendance.id, date: attendance.date, status: attendance.status, note: attendance.note, subjectName: subjects.name })
    .from(attendance)
    .innerJoin(teachingAssignments, eq(teachingAssignments.id, attendance.assignmentId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .where(and(eq(attendance.studentId, studentId), gte(attendance.date, from), lte(attendance.date, to)))
    .orderBy(desc(attendance.date))
    .limit(500);
  const summary: Record<AttendanceStatus, number> = { present: 0, absent: 0, late: 0, excused: 0, left_early: 0 };
  for (const i of items) summary[i.status]++;
  return { items, summary, from, to };
}

// ---------------- Student overview ----------------
/**
 * Everything a student's page shows. `history` limits grades and attendance to a period (students
 * and parents: the last 3 days free, up to 3 months with Premium — see subscriptions.resolveHistory);
 * null keeps the staff view (all grades, 60 days of attendance). Nothing outside it is deleted.
 */
export async function studentOverview(studentId: string, opts: { history?: { key: string; label: string; from: string } | null } = {}) {
  const [profile] = await db
    .select({ id: users.id, fullName: users.fullName, login: users.login, classId: studentProfiles.classId, className: classes.name })
    .from(users)
    .leftJoin(studentProfiles, eq(studentProfiles.userId, users.id))
    .leftJoin(classes, eq(classes.id, studentProfiles.classId))
    .where(eq(users.id, studentId));
  if (!profile) throw notFound('O‘quvchi topilmadi');

  const today = schoolToday();
  const period = opts.history ?? null;
  const from = period?.from ?? null;
  const [schedule, hw, gradeList, att] = await Promise.all([
    profile.classId
      ? db
          .select({
            id: scheduleEntries.id,
            weekday: scheduleEntries.weekday,
            lessonNumber: scheduleEntries.lessonNumber,
            room: scheduleEntries.room,
            subjectName: subjects.name,
            teacherName: users.fullName,
            groupName: classGroups.name,
          })
          .from(scheduleEntries)
          .innerJoin(teachingAssignments, eq(teachingAssignments.id, scheduleEntries.assignmentId))
          .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
          .innerJoin(users, eq(users.id, teachingAssignments.teacherId))
          .leftJoin(classGroups, eq(classGroups.id, teachingAssignments.groupId))
          // The whole class's lessons and only this student's group's lessons.
          .where(and(eq(scheduleEntries.classId, profile.classId), assignmentVisibleTo(studentId)))
          .orderBy(asc(scheduleEntries.weekday), asc(scheduleEntries.lessonNumber))
      : Promise.resolve([]),
    profile.classId ? homeworkForStudent(studentId, profile.classId, today) : Promise.resolve([]),
    gradesForStudent(studentId, from),
    from ? attendanceForStudent(studentId, from) : attendanceForStudent(studentId),
  ]);

  // Per-subject averages, computed from real grades only.
  const bySubject = new Map<string, { sum: number; n: number }>();
  for (const g of gradeList) {
    const s = bySubject.get(g.subjectName) ?? { sum: 0, n: 0 };
    s.sum += g.value;
    s.n++;
    bySubject.set(g.subjectName, s);
  }
  const averages = [...bySubject.entries()].map(([subject, s]) => ({ subject, average: Math.round((s.sum / s.n) * 100) / 100, count: s.n })).sort((a, b) => a.subject.localeCompare(b.subject));

  return { profile, schedule, homework: hw, grades: gradeList, averages, attendance: att, history: period ? { key: period.key, label: period.label, from: period.from } : null };
}
