import { and, asc, count, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../db/index.js';
import { attendance, classes, classGroups, grades, homework, scheduleEntries, studentProfiles, subjects, teachingAssignments, users } from '../db/schema.js';
import { badRequest, conflict, isUniqueViolation, notFound } from '../lib/errors.js';
import { tidyText } from '../lib/text.js';
import { schoolToday, WEEKDAYS_UZ } from '../lib/time.js';
import { audit } from './audit.js';
import { createNotifications, dispatchNotifications } from './notifications.js';
import { assertHomeroomTeacher, homeroomNotices } from './homeroom.js';
import { assignmentRoster, assignmentVisibleTo, slotEntries } from './groups.js';
import { clashReason, daySlots, timeMap } from './timetable.js';

const homeroom = alias(users, 'homeroom');

// ---------- Classes ----------
export async function listClasses() {
  return db
    .select({
      id: classes.id,
      name: classes.name,
      gradeLevel: classes.gradeLevel,
      room: classes.room,
      shift: classes.shift,
      homeroomTeacherId: classes.homeroomTeacherId,
      homeroomTeacherName: homeroom.fullName,
      studentCount: sql<number>`(select count(*)::int from ${studentProfiles} sp where sp.class_id = ${classes.id})`,
      groupCount: sql<number>`(select count(*)::int from ${classGroups} g where g.class_id = ${classes.id})`,
    })
    .from(classes)
    .leftJoin(homeroom, eq(homeroom.id, classes.homeroomTeacherId))
    .orderBy(asc(classes.gradeLevel), asc(classes.name));
}

/** A subject's teacher (teaching assignments): a teacher account of this school. */
async function assertTeacher(id: string | null | undefined) {
  if (!id) return;
  const t = await db.query.users.findFirst({ where: eq(users.id, id), columns: { role: true } });
  if (!t || t.role !== 'teacher') throw badRequest('Fan o‘qituvchisi o‘qituvchi hisobi bo‘lishi kerak');
}

export async function createClass(actorId: string, input: { name: string; gradeLevel: number; room?: string | null; homeroomTeacherId?: string | null; shift?: 1 | 2 }) {
  let notices: string[] = [];
  try {
    const row = await db.transaction(async (tx) => {
      // The homeroom teacher («sinf rahbari»): an active teacher of this school (services/homeroom.ts).
      if (input.homeroomTeacherId) await assertHomeroomTeacher(tx, input.homeroomTeacherId);
      const [row] = await tx
        .insert(classes)
        .values({ name: input.name.trim().toUpperCase(), gradeLevel: input.gradeLevel, room: input.room?.trim() || null, homeroomTeacherId: input.homeroomTeacherId ?? null, shift: input.shift ?? 1 })
        .returning();
      await audit(tx, actorId, 'class.create', 'class', row!.id, { name: row!.name });
      notices = await homeroomNotices(tx, row!, row!.homeroomTeacherId, null);
      return row!;
    });
    dispatchNotifications(notices);
    return row;
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('Bu nomdagi sinf mavjud');
    throw err;
  }
}

export async function updateClass(actorId: string, id: string, patch: { name?: string; gradeLevel?: number; room?: string | null; homeroomTeacherId?: string | null; shift?: 1 | 2 }) {
  let notices: string[] = [];
  try {
    const row = await db.transaction(async (tx) => {
      const [before] = await tx.select({ homeroomTeacherId: classes.homeroomTeacherId }).from(classes).where(eq(classes.id, id)).for('update');
      if (!before) throw notFound('Sinf topilmadi');
      const set: Partial<typeof classes.$inferInsert> = {};
      if (patch.name !== undefined) set.name = patch.name.trim().toUpperCase();
      if (patch.gradeLevel !== undefined) set.gradeLevel = patch.gradeLevel;
      if (patch.room !== undefined) set.room = patch.room?.trim() || null;
      if (patch.homeroomTeacherId !== undefined) set.homeroomTeacherId = patch.homeroomTeacherId;
      if (patch.shift !== undefined) set.shift = patch.shift;
      if (Object.keys(set).length === 0) throw badRequest('O‘zgartirish yo‘q');
      // Only a new homeroom teacher is checked: saving the form with the same (now switched-off) one is fine.
      const homeroomChanged = patch.homeroomTeacherId !== undefined && patch.homeroomTeacherId !== before.homeroomTeacherId;
      if (homeroomChanged && patch.homeroomTeacherId) await assertHomeroomTeacher(tx, patch.homeroomTeacherId);
      const [row] = await tx.update(classes).set(set).where(eq(classes.id, id)).returning();
      if (!row) throw notFound('Sinf topilmadi');
      await audit(tx, actorId, 'class.update', 'class', id, { fields: Object.keys(set) });
      if (homeroomChanged) {
        await audit(tx, actorId, 'class.homeroom', 'class', id, { className: row.name, teacherId: row.homeroomTeacherId, previousTeacherId: before.homeroomTeacherId });
        notices = await homeroomNotices(tx, row, row.homeroomTeacherId, before.homeroomTeacherId);
      }
      return row;
    });
    dispatchNotifications(notices);
    return row;
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('Bu nomdagi sinf mavjud');
    throw err;
  }
}

export async function deleteClass(actorId: string, id: string) {
  await db.transaction(async (tx) => {
    const [students] = await tx.select({ n: count() }).from(studentProfiles).where(eq(studentProfiles.classId, id));
    if ((students?.n ?? 0) > 0) throw conflict('Sinfda o‘quvchilar bor. Avval ularni boshqa sinfga o‘tkazing');
    // Grades, attendance and homework of the class are history: a class that has them stays.
    const [history] = await tx
      .select({
        n: sql<number>`(select count(*)::int from ${grades} g join ${teachingAssignments} ta on ta.id = g.assignment_id where ta.class_id = ${id})
          + (select count(*)::int from ${attendance} a join ${teachingAssignments} ta on ta.id = a.assignment_id where ta.class_id = ${id})
          + (select count(*)::int from ${homework} h join ${teachingAssignments} ta on ta.id = h.assignment_id where ta.class_id = ${id})`,
      })
      .from(classes)
      .where(eq(classes.id, id));
    if ((history?.n ?? 0) > 0) throw conflict('Bu sinfda baholar, davomat yoki vazifalar tarixi bor — sinf o‘chirilmaydi (tarix saqlanadi).', 'class_has_history');
    const res = await tx.delete(classes).where(eq(classes.id, id)).returning({ id: classes.id, name: classes.name });
    if (res.length === 0) throw notFound('Sinf topilmadi');
    await audit(tx, actorId, 'class.delete', 'class', id, { name: res[0]!.name });
  });
}

// ---------- Subjects ----------
export const listSubjects = () => db.select().from(subjects).orderBy(asc(subjects.name));

export async function createSubject(actorId: string, name: string) {
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(subjects)
        .values({ name: tidyText(name) })
        .returning();
      await audit(tx, actorId, 'subject.create', 'subject', row!.id, { name: row!.name });
      return row!;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('Bu fan mavjud');
    throw err;
  }
}

export async function renameSubject(actorId: string, id: string, name: string) {
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .update(subjects)
        .set({ name: tidyText(name) })
        .where(eq(subjects.id, id))
        .returning();
      if (!row) throw notFound('Fan topilmadi');
      await audit(tx, actorId, 'subject.rename', 'subject', id, { name: row.name });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('Bu nomdagi fan mavjud');
    throw err;
  }
}

export async function deleteSubject(actorId: string, id: string) {
  await db.transaction(async (tx) => {
    const [used] = await tx.select({ n: count() }).from(teachingAssignments).where(eq(teachingAssignments.subjectId, id));
    if ((used?.n ?? 0) > 0) throw conflict('Fan o‘qituvchilarga biriktirilgan. Avval biriktiruvlarni olib tashlang');
    const res = await tx.delete(subjects).where(eq(subjects.id, id)).returning({ name: subjects.name });
    if (res.length === 0) throw notFound('Fan topilmadi');
    await audit(tx, actorId, 'subject.delete', 'subject', id, { name: res[0]!.name });
  });
}

// ---------- Teaching assignments ----------
const assignmentColumns = {
  id: teachingAssignments.id,
  teacherId: teachingAssignments.teacherId,
  teacherName: users.fullName,
  classId: teachingAssignments.classId,
  className: classes.name,
  gradeLevel: classes.gradeLevel,
  subjectId: teachingAssignments.subjectId,
  subjectName: subjects.name,
  /** null = the whole class; otherwise only this group's students. */
  groupId: teachingAssignments.groupId,
  groupName: classGroups.name,
  /** The group's division («Asosiy», «Texnologiya»…); null for the whole class. */
  groupDivision: classGroups.division,
};

const assignmentQuery = () =>
  db
    .select(assignmentColumns)
    .from(teachingAssignments)
    .innerJoin(users, eq(users.id, teachingAssignments.teacherId))
    .innerJoin(classes, eq(classes.id, teachingAssignments.classId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .leftJoin(classGroups, eq(classGroups.id, teachingAssignments.groupId));

export async function listAssignments(filter: { teacherId?: string; classId?: string } = {}) {
  const conds = [];
  if (filter.teacherId) conds.push(eq(teachingAssignments.teacherId, filter.teacherId));
  if (filter.classId) conds.push(eq(teachingAssignments.classId, filter.classId));
  return assignmentQuery()
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(asc(classes.gradeLevel), asc(classes.name), asc(subjects.name), asc(classGroups.position));
}

export async function getAssignment(id: string) {
  const rows = await assignmentQuery().where(eq(teachingAssignments.id, id));
  return rows[0];
}

export async function createAssignment(actorId: string, input: { teacherId: string; classId: string; subjectId: string; groupId?: string | null }) {
  await assertTeacher(input.teacherId);
  if (input.groupId) {
    const g = await db.query.classGroups.findFirst({ where: eq(classGroups.id, input.groupId) });
    if (!g || g.classId !== input.classId) throw badRequest('Guruh bu sinfga tegishli emas');
  }
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(teachingAssignments)
        .values({ ...input, groupId: input.groupId ?? null })
        .returning();
      await audit(tx, actorId, 'assignment.create', 'teaching_assignment', row!.id, { ...input, groupId: input.groupId ?? null });
      return row!;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('Bu biriktiruv allaqachon mavjud');
    throw err;
  }
}

/** Another teacher takes over (grades, homework and attendance stay with the assignment). */
export async function changeAssignmentTeacher(actorId: string, id: string, teacherId: string) {
  await assertTeacher(teacherId);
  try {
    return await db.transaction(async (tx) => {
      const ta = await tx.query.teachingAssignments.findFirst({ where: eq(teachingAssignments.id, id) });
      if (!ta) throw notFound('Biriktiruv topilmadi');
      if (ta.teacherId === teacherId) return ta;
      // The new teacher must be free at every lesson of this assignment.
      const lessons = await tx.select().from(scheduleEntries).where(eq(scheduleEntries.assignmentId, id));
      const cls = await tx.query.classes.findFirst({ where: eq(classes.id, ta.classId) });
      const group = ta.groupId ? await tx.query.classGroups.findFirst({ where: eq(classGroups.id, ta.groupId) }) : null;
      const times = await timeMap(tx);
      for (const l of lessons) {
        const reason = clashReason(
          {
            entryId: l.id,
            classId: ta.classId,
            className: cls?.name ?? '',
            groupId: ta.groupId,
            division: group?.division ?? null,
            shift: cls?.shift ?? 1,
            weekday: l.weekday,
            lessonNumber: l.lessonNumber,
            teacherId,
            room: null,
          },
          await daySlots(tx, l.weekday),
          times,
        );
        if (reason) throw conflict(reason);
      }
      const [row] = await tx.update(teachingAssignments).set({ teacherId }).where(eq(teachingAssignments.id, id)).returning();
      await audit(tx, actorId, 'assignment.teacher', 'teaching_assignment', id, { from: ta.teacherId, to: teacherId });
      return row!;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('Bu o‘qituvchida shu sinf va fan biriktiruvi allaqachon bor');
    throw err;
  }
}

/**
 * Removes an assignment only while it has no history: grades, attendance and homework are kept
 * forever, so an assignment that has them can only be given to another teacher.
 */
export async function deleteAssignment(actorId: string, id: string) {
  await db.transaction(async (tx) => {
    const [g] = await tx.select({ n: count() }).from(grades).where(eq(grades.assignmentId, id));
    const [a] = await tx.select({ n: count() }).from(attendance).where(eq(attendance.assignmentId, id));
    const [h] = await tx.select({ n: count() }).from(homework).where(eq(homework.assignmentId, id));
    if ((g?.n ?? 0) + (a?.n ?? 0) + (h?.n ?? 0) > 0) {
      throw conflict(`Bu biriktiruvda baholar (${g?.n ?? 0}), davomat (${a?.n ?? 0}) yoki vazifalar (${h?.n ?? 0}) bor — ular o‘chirilmaydi. O‘qituvchini almashtiring.`, 'assignment_has_history');
    }
    const res = await tx.delete(teachingAssignments).where(eq(teachingAssignments.id, id)).returning({ id: teachingAssignments.id });
    if (res.length === 0) throw notFound('Biriktiruv topilmadi');
    await audit(tx, actorId, 'assignment.delete', 'teaching_assignment', id);
  });
}

/** Students an assignment concerns (the class, or only its group). */
export async function assignmentStudents(ta: { classId: string; groupId: string | null }) {
  return assignmentRoster(ta);
}

// ---------- Schedule ----------
/**
 * Lessons of a class or a teacher. `visibleTo` (student ids) keeps the whole class's lessons and
 * the lessons of those students' groups — what a student or their parent is shown.
 */
export async function listSchedule(filter: { classId?: string; teacherId?: string; visibleTo?: string[] }) {
  const conds = [];
  if (filter.classId) conds.push(eq(scheduleEntries.classId, filter.classId));
  if (filter.teacherId) conds.push(eq(teachingAssignments.teacherId, filter.teacherId));
  if (conds.length === 0) throw badRequest('Sinf yoki o‘qituvchi ko‘rsatilishi kerak');
  if (filter.visibleTo) conds.push(filter.visibleTo.length ? or(...filter.visibleTo.map((id) => assignmentVisibleTo(id)))! : isNull(teachingAssignments.groupId));
  return db
    .select({
      id: scheduleEntries.id,
      weekday: scheduleEntries.weekday,
      lessonNumber: scheduleEntries.lessonNumber,
      room: scheduleEntries.room,
      assignmentId: scheduleEntries.assignmentId,
      classId: scheduleEntries.classId,
      className: classes.name,
      subjectName: subjects.name,
      teacherName: users.fullName,
      groupId: scheduleEntries.groupId,
      groupName: classGroups.name,
    })
    .from(scheduleEntries)
    .innerJoin(teachingAssignments, eq(teachingAssignments.id, scheduleEntries.assignmentId))
    .innerJoin(classes, eq(classes.id, scheduleEntries.classId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .innerJoin(users, eq(users.id, teachingAssignments.teacherId))
    .leftJoin(classGroups, eq(classGroups.id, scheduleEntries.groupId))
    .where(and(...conds))
    .orderBy(asc(scheduleEntries.weekday), asc(scheduleEntries.lessonNumber), asc(classGroups.position));
}

/**
 * Put a lesson into a class slot. A whole-class lesson replaces the whole-class lesson there; a
 * group's lesson replaces that group's lesson there. A whole-class lesson and group lessons never
 * share a slot (the director removes one first — nothing is overwritten silently).
 *
 * `replaceId` names the lesson being edited: that lesson (and only it) is replaced by the new one,
 * even when the new one is for another group or for the whole class. It must be in the same slot,
 * and the new lesson still may not overwrite a different lesson there.
 */
/**
 * Tells the people a timetable change concerns: the pupils of the class (or of the group) and the
 * teachers of the old and the new lesson. At most one message per person per lesson slot per day, so a
 * director rearranging a week does not flood anyone.
 */
async function notifyScheduleChange(change: {
  classId: string;
  groupId: string | null;
  weekday: number;
  lessonNumber: number;
  assignmentId: string | null;
  previousAssignmentId: string | null;
  removed: boolean;
}) {
  try {
    const ids = [change.assignmentId, change.previousAssignmentId].filter((x): x is string => Boolean(x));
    const tas = ids.length
      ? await db
          .select({ id: teachingAssignments.id, teacherId: teachingAssignments.teacherId, subjectName: subjects.name })
          .from(teachingAssignments)
          .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
          .where(inArray(teachingAssignments.id, ids))
      : [];
    const now = tas.find((t) => t.id === change.assignmentId);
    const before = tas.find((t) => t.id === change.previousAssignmentId);
    const cls = await db.query.classes.findFirst({ where: eq(classes.id, change.classId), columns: { name: true } });
    const pupils = await assignmentRoster({ classId: change.classId, groupId: change.groupId });
    const people = [...new Set([...pupils.map((p) => p.id), ...(now ? [now.teacherId] : []), ...(before ? [before.teacherId] : [])])];
    const slot = `${WEEKDAYS_UZ[change.weekday] ?? ''}, ${change.lessonNumber}-dars`;
    const body = change.removed
      ? `${cls?.name ?? ''}: ${slot} — ${before?.subjectName ?? 'dars'} jadvaldan olib tashlandi`
      : `${cls?.name ?? ''}: ${slot} — ${now?.subjectName ?? ''}${before && before.id !== now?.id ? ` (avval: ${before.subjectName})` : ''}`;
    const day = schoolToday();
    const created = await db.transaction((tx) =>
      createNotifications(
        tx,
        people.map((uid) => ({
          userId: uid,
          kind: 'schedule.changed',
          title: 'Dars jadvali o‘zgardi',
          body,
          dedupeKey: `sched:${change.classId}:${change.weekday}:${change.lessonNumber}:${day}:${uid}`,
        })),
      ),
    );
    dispatchNotifications(created);
  } catch {
    // A failed notice never undoes the timetable change.
  }
}

export async function setScheduleSlot(actorId: string, input: { assignmentId: string; weekday: number; lessonNumber: number; room?: string | null; replaceId?: string | null }) {
  const result = await saveScheduleSlot(actorId, input);
  void notifyScheduleChange({
    classId: result.classId,
    groupId: result.row.groupId,
    weekday: input.weekday,
    lessonNumber: input.lessonNumber,
    assignmentId: result.row.assignmentId,
    previousAssignmentId: result.previousAssignmentId,
    removed: false,
  });
  return { row: result.row, classId: result.classId };
}

async function saveScheduleSlot(actorId: string, input: { assignmentId: string; weekday: number; lessonNumber: number; room?: string | null; replaceId?: string | null }) {
  return db.transaction(async (tx) => {
    const ta = await tx.query.teachingAssignments.findFirst({ where: eq(teachingAssignments.id, input.assignmentId) });
    if (!ta) throw notFound('Biriktiruv topilmadi');
    // One class at a time: two directors editing the same class cannot both pass the checks.
    const [cls] = await tx.select().from(classes).where(eq(classes.id, ta.classId)).for('update');
    if (!cls) throw notFound('Sinf topilmadi');
    const room = input.room?.trim() || null;

    const all = await slotEntries(tx, ta.classId, input.weekday, input.lessonNumber);
    const edited = input.replaceId ? (all.find((e) => e.id === input.replaceId) ?? null) : null;
    if (input.replaceId && !edited) throw conflict('O‘zgartirilayotgan dars bu vaqtda endi yo‘q — sahifani yangilab, qaytadan urinib ko‘ring');
    const here = edited ? all.filter((e) => e.id !== edited.id) : all;
    const group = ta.groupId ? ((await tx.query.classGroups.findFirst({ where: eq(classGroups.id, ta.groupId) })) ?? null) : null;
    const sameGroup = here.find((e) => (e.groupId ?? null) === (ta.groupId ?? null)) ?? null;
    if (edited && sameGroup) throw conflict(`Bu vaqtda ${group ? `${group.name} uchun` : 'butun sinf uchun'} boshqa dars bor — avval o‘sha darsni o‘zgartiring yoki olib tashlang`);
    const replaced = edited ?? sameGroup;
    if (ta.groupId && here.some((e) => e.groupId === null)) throw conflict('Bu vaqtda butun sinf uchun dars bor — guruh darsini qo‘yish uchun avval uni olib tashlang');
    if (!ta.groupId && here.some((e) => e.groupId !== null)) throw conflict('Bu vaqtda guruh darslari bor — butun sinf darsini qo‘yish uchun avval ularni olib tashlang');
    // Groups of different divisions overlap (a student can be in «1-guruh» and in «O‘g‘il bolalar»):
    // only one division's groups have lessons at a time.
    const otherDivision = group ? here.find((e) => e.groupId && e.groupId !== group.id && e.division !== group.division) : undefined;
    if (group && otherDivision)
      throw conflict(
        `Bu vaqtda «${otherDivision.division}» bo‘linishidagi ${otherDivision.groupName} darsi bor — «${group.name}» (${group.division}) bilan bir vaqtda bo‘lmaydi: bir o‘quvchi ikkala guruhda bo‘lishi mumkin`,
      );

    // A teacher cannot be in two places at once, and a room cannot host two lessons at once —
    // also two groups of the same class (shift-aware: different shifts clash only if their
    // bell times overlap).
    const reason = clashReason(
      {
        entryId: replaced?.id ?? null,
        classId: ta.classId,
        className: cls.name,
        groupId: ta.groupId,
        division: group?.division ?? null,
        shift: cls.shift,
        weekday: input.weekday,
        lessonNumber: input.lessonNumber,
        teacherId: ta.teacherId,
        room: room ?? cls.room,
      },
      await daySlots(tx, input.weekday),
      await timeMap(tx),
    );
    if (reason) throw conflict(reason);

    let row: typeof scheduleEntries.$inferSelect;
    if (replaced) {
      [row] = (await tx.update(scheduleEntries).set({ assignmentId: ta.id, groupId: ta.groupId, room }).where(eq(scheduleEntries.id, replaced.id)).returning()) as [
        typeof scheduleEntries.$inferSelect,
      ];
    } else {
      [row] = (await tx
        .insert(scheduleEntries)
        .values({ assignmentId: ta.id, classId: ta.classId, groupId: ta.groupId, weekday: input.weekday, lessonNumber: input.lessonNumber, room })
        .returning()) as [typeof scheduleEntries.$inferSelect];
    }
    await audit(tx, actorId, 'schedule.set', 'schedule_entry', row.id, {
      classId: ta.classId,
      groupId: ta.groupId,
      weekday: input.weekday,
      lessonNumber: input.lessonNumber,
      ...(replaced ? { replaced: replaced.assignmentId } : {}),
    });
    return { row, classId: ta.classId, previousAssignmentId: replaced && replaced.assignmentId !== ta.id ? replaced.assignmentId : null };
  });
}

export async function deleteScheduleSlot(actorId: string, id: string) {
  const row = await db.transaction(async (tx) => {
    const res = await tx.delete(scheduleEntries).where(eq(scheduleEntries.id, id)).returning();
    if (res.length === 0) throw notFound('Dars topilmadi');
    await audit(tx, actorId, 'schedule.delete', 'schedule_entry', id);
    return res[0]!;
  });
  void notifyScheduleChange({
    classId: row.classId,
    groupId: row.groupId,
    weekday: row.weekday,
    lessonNumber: row.lessonNumber,
    assignmentId: null,
    previousAssignmentId: row.assignmentId,
    removed: true,
  });
  return row;
}

export async function classStudents(classId: string) {
  return db
    .select({ id: users.id, fullName: users.fullName, login: users.login, isActive: users.isActive })
    .from(studentProfiles)
    .innerJoin(users, eq(users.id, studentProfiles.userId))
    .where(and(eq(studentProfiles.classId, classId), eq(users.isActive, true)))
    .orderBy(asc(users.fullName));
}
