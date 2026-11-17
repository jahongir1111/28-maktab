/**
 * Reports computed from real records only: a student's report card, a class+subject report for
 * the teacher, a class report and a school summary. Nothing is estimated — empty data stays empty.
 */
import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';
import { db } from '../db/index.js';
import { attendance, classes, grades, homework, homeworkSubmissions, studentProfiles, subjects, teachingAssignments, users } from '../db/schema.js';
import { forbidden, notFound } from '../lib/errors.js';
import { schoolToday } from '../lib/time.js';
import { assertAssignmentAccess, assertCanViewStudent, type Actor } from './access.js';
import { getAssignment } from './academic.js';
import { verifiedCertificates } from './certificates.js';
import { clampPeriodToHistory } from './subscriptions.js';

export type Period = { from: string; to: string };

/** Current school year: from 1 September to today. */
export function defaultPeriod(today = schoolToday()): Period {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const startYear = m >= 9 ? y : y - 1;
  return { from: `${startYear}-09-01`, to: today };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const avg = (values: number[]) => (values.length ? round2(values.reduce((a, b) => a + b, 0) / values.length) : null);
const rate = (part: number, total: number) => (total ? Math.round((part / total) * 1000) / 10 : null);

type AttendanceCounts = { present: number; absent: number; late: number; excused: number; left_early: number };
const emptyAttendance = (): AttendanceCounts => ({ present: 0, absent: 0, late: 0, excused: 0, left_early: 0 });
/** Attendance rate: lessons attended (present, late or left early) out of all recorded lessons, in %. */
const attendanceRate = (a: AttendanceCounts) => rate(a.present + a.late + a.left_early, a.present + a.absent + a.late + a.excused + a.left_early);

// ---------------- Student report card ----------------

export async function studentReport(actor: Actor, studentId: string, requested: Period = defaultPeriod()) {
  await assertCanViewStudent(actor, studentId);
  // Students and parents: the last month, or 3 months with Premium (the same as their pages).
  const period = await clampPeriodToHistory(actor, requested);
  const [student] = await db
    .select({ id: users.id, fullName: users.fullName, classId: studentProfiles.classId, className: classes.name })
    .from(users)
    .leftJoin(studentProfiles, eq(studentProfiles.userId, users.id))
    .leftJoin(classes, eq(classes.id, studentProfiles.classId))
    .where(eq(users.id, studentId));
  if (!student) throw notFound('O‘quvchi topilmadi');

  const [gradeRows, attRows, hwRows, certs] = await Promise.all([
    db
      .select({ value: grades.value, gradedOn: grades.gradedOn, subject: subjects.name })
      .from(grades)
      .innerJoin(teachingAssignments, eq(teachingAssignments.id, grades.assignmentId))
      .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
      .where(and(eq(grades.studentId, studentId), gte(grades.gradedOn, period.from), lte(grades.gradedOn, period.to)))
      .orderBy(asc(grades.gradedOn)),
    db
      .select({ status: attendance.status })
      .from(attendance)
      .where(and(eq(attendance.studentId, studentId), gte(attendance.date, period.from), lte(attendance.date, period.to))),
    student.classId
      ? db
          .select({ id: homework.id, dueDate: homework.dueDate, status: homeworkSubmissions.status, isLate: homeworkSubmissions.isLate })
          .from(homework)
          .innerJoin(teachingAssignments, eq(teachingAssignments.id, homework.assignmentId))
          .leftJoin(homeworkSubmissions, and(eq(homeworkSubmissions.homeworkId, homework.id), eq(homeworkSubmissions.studentId, studentId)))
          .where(and(eq(teachingAssignments.classId, student.classId), gte(homework.dueDate, period.from), lte(homework.dueDate, period.to)))
      : Promise.resolve([]),
    verifiedCertificates([studentId]),
  ]);

  const bySubject = new Map<string, { value: number; date: string }[]>();
  for (const g of gradeRows) bySubject.set(g.subject, [...(bySubject.get(g.subject) ?? []), { value: g.value, date: g.gradedOn }]);
  const subjectRows = [...bySubject.entries()]
    .map(([subject, list]) => ({ subject, grades: list, count: list.length, average: avg(list.map((x) => x.value)) }))
    .sort((a, b) => a.subject.localeCompare(b.subject));

  const att = emptyAttendance();
  for (const a of attRows) att[a.status]++;

  const today = schoolToday();
  const hw = { assigned: hwRows.length, submitted: 0, onTime: 0, late: 0, reviewed: 0, returned: 0, missing: 0 };
  for (const h of hwRows) {
    if (h.status) {
      hw.submitted++;
      if (h.isLate) hw.late++;
      else hw.onTime++;
      if (h.status === 'reviewed') hw.reviewed++;
      if (h.status === 'returned') hw.returned++;
    } else if (h.dueDate < today) hw.missing++;
  }

  return {
    kind: 'student' as const,
    student: { id: student.id, fullName: student.fullName, className: student.className },
    period,
    subjects: subjectRows,
    overallAverage: avg(gradeRows.map((g) => g.value)),
    attendance: { ...att, total: attRows.length, rate: attendanceRate(att) },
    homework: { ...hw, rate: rate(hw.submitted, hw.assigned) },
    certificates: certs.map((c) => ({ title: c.title, issuer: c.issuer, issuedOn: c.issuedOn })),
  };
}
export type StudentReport = Awaited<ReturnType<typeof studentReport>>;

// ---------------- Class + subject (teaching assignment) ----------------

async function classRoster(classId: string) {
  return db
    .select({ id: users.id, fullName: users.fullName })
    .from(studentProfiles)
    .innerJoin(users, eq(users.id, studentProfiles.userId))
    .where(and(eq(studentProfiles.classId, classId), eq(users.isActive, true)))
    .orderBy(asc(users.fullName));
}

async function assignmentStats(assignmentIds: string[], studentIds: string[], period: Period) {
  if (assignmentIds.length === 0 || studentIds.length === 0) return { gradeRows: [], attRows: [], hwRows: [], subRows: [] };
  const [gradeRows, attRows, hwRows] = await Promise.all([
    db
      .select({ studentId: grades.studentId, assignmentId: grades.assignmentId, value: grades.value })
      .from(grades)
      .where(and(inArray(grades.assignmentId, assignmentIds), inArray(grades.studentId, studentIds), gte(grades.gradedOn, period.from), lte(grades.gradedOn, period.to))),
    db
      .select({ studentId: attendance.studentId, status: attendance.status })
      .from(attendance)
      .where(and(inArray(attendance.assignmentId, assignmentIds), inArray(attendance.studentId, studentIds), gte(attendance.date, period.from), lte(attendance.date, period.to))),
    db
      .select({ id: homework.id })
      .from(homework)
      .where(and(inArray(homework.assignmentId, assignmentIds), gte(homework.dueDate, period.from), lte(homework.dueDate, period.to))),
  ]);
  const subRows = hwRows.length
    ? await db
        .select({ studentId: homeworkSubmissions.studentId })
        .from(homeworkSubmissions)
        .where(
          and(
            inArray(
              homeworkSubmissions.homeworkId,
              hwRows.map((h) => h.id),
            ),
            inArray(homeworkSubmissions.studentId, studentIds),
          ),
        )
    : [];
  return { gradeRows, attRows, hwRows, subRows };
}

function perStudent(roster: { id: string; fullName: string }[], s: Awaited<ReturnType<typeof assignmentStats>>) {
  return roster.map((st) => {
    const values = s.gradeRows.filter((g) => g.studentId === st.id).map((g) => g.value);
    const att = emptyAttendance();
    for (const a of s.attRows) if (a.studentId === st.id) att[a.status]++;
    const submitted = s.subRows.filter((x) => x.studentId === st.id).length;
    return {
      id: st.id,
      fullName: st.fullName,
      average: avg(values),
      gradesCount: values.length,
      ...att,
      attendanceRate: attendanceRate(att),
      homeworkSubmitted: submitted,
      homeworkTotal: s.hwRows.length,
    };
  });
}

export async function assignmentReport(actor: Actor, assignmentId: string, period: Period = defaultPeriod()) {
  const ta = await assertAssignmentAccess(actor, assignmentId);
  const info = await getAssignment(ta.id);
  const roster = await classRoster(ta.classId);
  const stats = await assignmentStats(
    [ta.id],
    roster.map((r) => r.id),
    period,
  );
  const students = perStudent(roster, stats);
  const att = emptyAttendance();
  for (const a of stats.attRows) att[a.status]++;
  return {
    kind: 'assignment' as const,
    assignment: { id: ta.id, className: info?.className ?? '', subjectName: info?.subjectName ?? '', teacherName: info?.teacherName ?? '' },
    period,
    students,
    summary: {
      students: roster.length,
      average: avg(stats.gradeRows.map((g) => g.value)),
      gradesCount: stats.gradeRows.length,
      attendanceRate: attendanceRate(att),
      homeworkCount: stats.hwRows.length,
      homeworkRate: rate(stats.subRows.length, stats.hwRows.length * roster.length),
    },
  };
}
export type AssignmentReport = Awaited<ReturnType<typeof assignmentReport>>;

// ---------------- Class (all subjects) ----------------

export async function classReport(actor: Actor, classId: string, period: Period = defaultPeriod()) {
  const cls = await db.query.classes.findFirst({ where: eq(classes.id, classId) });
  if (!cls) throw notFound('Sinf topilmadi');
  if (actor.role !== 'admin' && !(actor.role === 'teacher' && cls.homeroomTeacherId === actor.id)) throw forbidden('Sinf hisobotini ma’muriyat yoki sinf rahbari ko‘radi');
  const assignments = await db
    .select({ id: teachingAssignments.id, subjectName: subjects.name, teacherName: users.fullName })
    .from(teachingAssignments)
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .innerJoin(users, eq(users.id, teachingAssignments.teacherId))
    .where(eq(teachingAssignments.classId, classId))
    .orderBy(asc(subjects.name));
  const roster = await classRoster(classId);
  const stats = await assignmentStats(
    assignments.map((a) => a.id),
    roster.map((r) => r.id),
    period,
  );
  const subjectsOut = assignments.map((a) => {
    const values = stats.gradeRows.filter((g) => g.assignmentId === a.id).map((g) => g.value);
    return { subjectName: a.subjectName, teacherName: a.teacherName, average: avg(values), gradesCount: values.length };
  });
  const att = emptyAttendance();
  for (const a of stats.attRows) att[a.status]++;
  return {
    kind: 'class' as const,
    class: { id: cls.id, name: cls.name },
    period,
    subjects: subjectsOut,
    students: perStudent(roster, stats),
    summary: {
      students: roster.length,
      average: avg(stats.gradeRows.map((g) => g.value)),
      attendanceRate: attendanceRate(att),
      homeworkRate: rate(stats.subRows.length, stats.hwRows.length * roster.length),
    },
  };
}
export type ClassReport = Awaited<ReturnType<typeof classReport>>;

// ---------------- School summary ----------------

export async function schoolReport(actor: Actor, period: Period = defaultPeriod()) {
  if (actor.role !== 'admin') throw forbidden();
  const all = await db.select({ id: classes.id, name: classes.name }).from(classes).orderBy(asc(classes.gradeLevel), asc(classes.name));
  const rows = [];
  for (const c of all) {
    const r = await classReport(actor, c.id, period);
    rows.push({ classId: c.id, className: c.name, ...r.summary });
  }
  return { kind: 'school' as const, period, classes: rows };
}
export type SchoolReport = Awaited<ReturnType<typeof schoolReport>>;
