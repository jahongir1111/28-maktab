/**
 * Homework submissions: a student answers with text and/or files (PDF, photos); the teacher of the
 * class reviews it with an optional grade and feedback, or returns it for a redo.
 * Visibility: the student, their linked parents, the teacher of the assignment, admins.
 */
import { and, asc, count, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../db/index.js';
import { classes, classGroups, files, grades, homework, homeworkSubmissions, parentLinks, studentProfiles, subjects, submissionFiles, teachingAssignments, topics, users } from '../db/schema.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { ACCEPT, type UploadInput } from '../lib/storage.js';
import { addDays, schoolToday } from '../lib/time.js';
import { assertAssignmentAccess, parentIdsOf, type Actor } from './access.js';
import { audit } from './audit.js';
import { deleteFileRows, fileColumns, publicFile, removeFromDisk, withStoredFiles } from './filestore.js';
import { assignmentRoster, assignmentVisibleTo } from './groups.js';
import { createNotifications, dispatchNotifications, type NotificationInput } from './notifications.js';

export const MAX_SUBMISSION_FILES = 5;

/** Homework with its assignment, class and subject — the context every submission check needs. */
export async function homeworkContext(homeworkId: string) {
  const [row] = await db
    .select({
      id: homework.id,
      title: homework.title,
      description: homework.description,
      dueDate: homework.dueDate,
      topicId: homework.topicId,
      topicTitle: topics.title,
      assignmentId: homework.assignmentId,
      teacherId: teachingAssignments.teacherId,
      classId: teachingAssignments.classId,
      className: classes.name,
      /** null = the whole class; otherwise the homework was given to this group only. */
      groupId: teachingAssignments.groupId,
      groupName: classGroups.name,
      subjectName: subjects.name,
    })
    .from(homework)
    .innerJoin(teachingAssignments, eq(teachingAssignments.id, homework.assignmentId))
    .innerJoin(classes, eq(classes.id, teachingAssignments.classId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .leftJoin(classGroups, eq(classGroups.id, teachingAssignments.groupId))
    .leftJoin(topics, eq(topics.id, homework.topicId))
    .where(eq(homework.id, homeworkId));
  if (!row) throw notFound('Uy vazifasi topilmadi');
  return row;
}
export type HomeworkContext = Awaited<ReturnType<typeof homeworkContext>>;

async function studentClass(studentId: string) {
  const p = await db.query.studentProfiles.findFirst({ where: eq(studentProfiles.userId, studentId) });
  return p?.classId ?? null;
}

/** Student, linked parent, the class teacher of this assignment, or an admin. */
export async function assertCanViewStudentWork(actor: Actor, studentId: string, hw: Pick<HomeworkContext, 'teacherId' | 'classId'>) {
  if (actor.role === 'admin') return;
  if (actor.role === 'student' && actor.id === studentId) return;
  if (actor.role === 'teacher' && hw.teacherId === actor.id) return;
  if (actor.role === 'parent') {
    const link = await db.query.parentLinks.findFirst({ where: and(eq(parentLinks.parentId, actor.id), eq(parentLinks.studentId, studentId)) });
    if (link) return;
  }
  throw forbidden();
}

async function filesOf(submissionIds: string[]) {
  if (submissionIds.length === 0) return new Map<string, ReturnType<typeof publicFile>[]>();
  const rows = await db
    .select({ submissionId: submissionFiles.submissionId, position: submissionFiles.position, ...fileColumns })
    .from(submissionFiles)
    .innerJoin(files, eq(files.id, submissionFiles.fileId))
    .where(inArray(submissionFiles.submissionId, submissionIds))
    .orderBy(asc(submissionFiles.position));
  const map = new Map<string, ReturnType<typeof publicFile>[]>();
  for (const r of rows) map.set(r.submissionId, [...(map.get(r.submissionId) ?? []), publicFile(r)]);
  return map;
}

const submissionColumns = {
  id: homeworkSubmissions.id,
  homeworkId: homeworkSubmissions.homeworkId,
  studentId: homeworkSubmissions.studentId,
  text: homeworkSubmissions.text,
  status: homeworkSubmissions.status,
  isLate: homeworkSubmissions.isLate,
  version: homeworkSubmissions.version,
  submittedAt: homeworkSubmissions.submittedAt,
  feedback: homeworkSubmissions.feedback,
  reviewedAt: homeworkSubmissions.reviewedAt,
  gradeId: homeworkSubmissions.gradeId,
  gradeValue: grades.value,
};

async function submissionsWhere(cond: ReturnType<typeof eq>) {
  const rows = await db.select(submissionColumns).from(homeworkSubmissions).leftJoin(grades, eq(grades.id, homeworkSubmissions.gradeId)).where(cond);
  const fileMap = await filesOf(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, files: fileMap.get(r.id) ?? [] }));
}

export async function getSubmission(actor: Actor, id: string) {
  const [sub] = await submissionsWhere(eq(homeworkSubmissions.id, id));
  if (!sub) throw notFound('Topshiriq topilmadi');
  const hw = await homeworkContext(sub.homeworkId);
  await assertCanViewStudentWork(actor, sub.studentId, hw);
  const student = await db.query.users.findFirst({ where: eq(users.id, sub.studentId), columns: { fullName: true } });
  return { ...sub, studentName: student?.fullName ?? '', homework: hw };
}

/** A student's own submission for a homework (or null), visible to the same people as above. */
export async function submissionFor(actor: Actor, homeworkId: string, studentId: string) {
  const hw = await homeworkContext(homeworkId);
  await assertCanViewStudentWork(actor, studentId, hw);
  const [sub] = await submissionsWhere(and(eq(homeworkSubmissions.homeworkId, homeworkId), eq(homeworkSubmissions.studentId, studentId))!);
  // Only homework given to this student (their class, their group) — or one they already answered.
  if (!sub && !(await assignmentRoster(hw)).some((s) => s.id === studentId)) throw forbidden('Bu vazifa bu o‘quvchiga berilmagan');
  return { homework: hw, submission: sub ?? null };
}

export async function submitHomework(actor: Actor, homeworkId: string, input: { text?: string; files?: UploadInput[] }) {
  if (actor.role !== 'student') throw forbidden('Vazifani faqat o‘quvchi topshiradi');
  const hw = await homeworkContext(homeworkId);
  if ((await studentClass(actor.id)) !== hw.classId) throw forbidden('Bu vazifa sizning sinfingizga berilmagan');
  if (hw.groupId && !(await assignmentRoster(hw)).some((s) => s.id === actor.id)) throw forbidden('Bu vazifa boshqa guruhga berilgan');
  const text = (input.text ?? '').trim();
  const uploads = input.files ?? [];
  if (text.length > 4000) throw badRequest('Javob matni 4000 belgidan oshmasin');
  if (uploads.length > MAX_SUBMISSION_FILES) throw badRequest(`Ko‘pi bilan ${MAX_SUBMISSION_FILES} ta fayl biriktiriladi`);
  if (!text && uploads.length === 0) throw badRequest('Javob matnini yozing yoki fayl biriktiring');
  const isLate = schoolToday() > hw.dueDate;
  const me = await db.query.users.findFirst({ where: eq(users.id, actor.id), columns: { fullName: true } });

  const { row, ids, oldKeys } = await withStoredFiles(actor.id, 'submission', uploads, ACCEPT.pdfOrImage, async (tx, fileRows) => {
    const [existing] = await tx
      .select()
      .from(homeworkSubmissions)
      .where(and(eq(homeworkSubmissions.homeworkId, homeworkId), eq(homeworkSubmissions.studentId, actor.id)))
      .for('update');
    if (existing?.status === 'reviewed') throw conflict('Vazifa tekshirilgan. Qayta topshirish uchun o‘qituvchi uni qaytarishi kerak.');
    let row: typeof homeworkSubmissions.$inferSelect;
    let oldKeys: string[] = [];
    if (existing) {
      const old = await tx.select({ fileId: submissionFiles.fileId }).from(submissionFiles).where(eq(submissionFiles.submissionId, existing.id));
      oldKeys = await deleteFileRows(
        tx,
        old.map((o) => o.fileId),
      );
      [row] = (await tx
        .update(homeworkSubmissions)
        .set({ text, status: 'submitted', isLate, version: existing.version + 1, submittedAt: new Date(), updatedAt: new Date() })
        .where(eq(homeworkSubmissions.id, existing.id))
        .returning()) as [typeof homeworkSubmissions.$inferSelect];
    } else {
      [row] = (await tx.insert(homeworkSubmissions).values({ homeworkId, studentId: actor.id, text, isLate }).returning()) as [typeof homeworkSubmissions.$inferSelect];
    }
    if (fileRows.length) await tx.insert(submissionFiles).values(fileRows.map((f, i) => ({ submissionId: row.id, fileId: f.id, position: i })));
    const ids = await createNotifications(tx, [
      {
        userId: hw.teacherId,
        kind: 'submission.new',
        title: existing ? 'Vazifa qayta topshirildi' : 'Yangi topshiriq',
        body: `${me?.fullName ?? ''} (${hw.className}) — ${hw.subjectName}: ${hw.title}${isLate ? '\nMuddatidan keyin topshirildi' : ''}`,
        dedupeKey: `sub:${row.id}:v${row.version}`,
      },
    ]);
    await audit(tx, actor.id, existing ? 'submission.update' : 'submission.create', 'homework', homeworkId, { submissionId: row.id, files: fileRows.length, late: isLate });
    return { row, ids, oldKeys };
  });
  await removeFromDisk(oldKeys);
  dispatchNotifications(ids);
  return (await submissionFor(actor, homeworkId, actor.id)).submission ?? row;
}

export async function reviewSubmission(actor: Actor, submissionId: string, input: { action: 'review' | 'return'; value?: number | null; feedback?: string | null }) {
  const sub = await db.query.homeworkSubmissions.findFirst({ where: eq(homeworkSubmissions.id, submissionId) });
  if (!sub) throw notFound('Topshiriq topilmadi');
  const hw = await homeworkContext(sub.homeworkId);
  await assertAssignmentAccess(actor, hw.assignmentId);
  const feedback = input.feedback?.trim() ? input.feedback.trim().slice(0, 2000) : null;
  if (input.action === 'return' && !feedback) throw badRequest('Qaytarish sababini izohda yozing');
  if (input.action === 'return' && sub.status === 'returned') throw conflict('Topshiriq allaqachon qaytarilgan');
  const value = input.action === 'review' ? (input.value ?? null) : null;
  const parents = await parentIdsOf([sub.studentId]);

  const ids = await db.transaction(async (tx) => {
    let gradeId = sub.gradeId;
    if (value !== null) {
      if (gradeId) {
        const [prev] = await tx.select({ value: grades.value }).from(grades).where(eq(grades.id, gradeId));
        await tx.update(grades).set({ value, updatedAt: new Date() }).where(eq(grades.id, gradeId));
        await audit(tx, actor.id, 'grade.update', 'grade', gradeId, { from: prev?.value ?? null, to: value, via: 'submission' });
      } else {
        const [g] = await tx
          .insert(grades)
          .values({ studentId: sub.studentId, assignmentId: hw.assignmentId, value, comment: `Uy vazifasi: ${hw.title}`.slice(0, 300), gradedOn: schoolToday(), createdBy: actor.id })
          .returning({ id: grades.id });
        gradeId = g!.id;
      }
    }
    await tx
      .update(homeworkSubmissions)
      .set({ status: input.action === 'return' ? 'returned' : 'reviewed', feedback, gradeId, reviewedBy: actor.id, reviewedAt: new Date(), updatedAt: new Date() })
      .where(eq(homeworkSubmissions.id, submissionId));

    const returned = input.action === 'return';
    const body = `${hw.subjectName}: ${hw.title}${value !== null ? `\nBaho: ${value}` : ''}${feedback ? `\nIzoh: ${feedback}` : ''}`;
    const stamp = Date.now();
    const items: NotificationInput[] = [
      {
        userId: sub.studentId,
        kind: returned ? 'submission.returned' : 'submission.reviewed',
        title: returned ? 'Vazifa qayta topshirish uchun qaytarildi' : 'Vazifangiz tekshirildi',
        body,
        dedupeKey: `subrev:${submissionId}:${stamp}:${sub.studentId}`,
      },
      ...(parents.get(sub.studentId) ?? []).map((pid) => ({
        userId: pid,
        kind: returned ? 'submission.returned' : 'submission.reviewed',
        title: returned ? 'Farzandingiz vazifasi qaytarildi' : 'Farzandingiz vazifasi tekshirildi',
        body,
        dedupeKey: `subrev:${submissionId}:${stamp}:${pid}`,
      })),
    ];
    const ids = await createNotifications(tx, items);
    await audit(tx, actor.id, returned ? 'submission.return' : 'submission.review', 'homework', hw.id, { submissionId, value });
    return ids;
  });
  dispatchNotifications(ids);
  return getSubmission(actor, submissionId);
}

/** Every student the homework was given to (the class or its group) with their submission — for the teacher's review screen. */
export async function submissionsForHomework(actor: Actor, homeworkId: string) {
  const hw = await homeworkContext(homeworkId);
  await assertAssignmentAccess(actor, hw.assignmentId);
  const students = (await assignmentRoster(hw)).map((s) => ({ id: s.id, fullName: s.fullName }));
  const subs = await submissionsWhere(eq(homeworkSubmissions.homeworkId, homeworkId));
  const byStudent = new Map(subs.map((s) => [s.studentId, s]));
  // Former class members who already submitted stay visible.
  const extra = subs.filter((s) => !students.some((st) => st.id === s.studentId));
  const extraNames = extra.length
    ? await db
        .select({ id: users.id, fullName: users.fullName })
        .from(users)
        .where(
          inArray(
            users.id,
            extra.map((e) => e.studentId),
          ),
        )
    : [];
  const items = [...students, ...extraNames].map((st) => ({ student: st, submission: byStudent.get(st.id) ?? null }));
  const summary = {
    students: students.length,
    submitted: subs.filter((s) => s.status === 'submitted').length,
    reviewed: subs.filter((s) => s.status === 'reviewed').length,
    returned: subs.filter((s) => s.status === 'returned').length,
  };
  return { homework: hw, items, summary };
}

/** Teacher's homework that has answers waiting for review (newest first). */
export async function pendingReviewFor(teacherId: string) {
  return db
    .select({
      homeworkId: homework.id,
      title: homework.title,
      dueDate: homework.dueDate,
      className: classes.name,
      subjectName: subjects.name,
      waiting: count(homeworkSubmissions.id),
    })
    .from(homeworkSubmissions)
    .innerJoin(homework, eq(homework.id, homeworkSubmissions.homeworkId))
    .innerJoin(teachingAssignments, eq(teachingAssignments.id, homework.assignmentId))
    .innerJoin(classes, eq(classes.id, teachingAssignments.classId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .where(and(eq(teachingAssignments.teacherId, teacherId), eq(homeworkSubmissions.status, 'submitted')))
    .groupBy(homework.id, classes.name, subjects.name)
    .orderBy(desc(homework.dueDate))
    .limit(50);
}

const hwTeacher = alias(users, 'hw_teacher');

/**
 * Homework of a student's class (recent and upcoming) with the student's submission status —
 * what the student and their parents see in "Uy vazifalari".
 */
export async function homeworkWithStatus(studentId: string, fromDate = addDays(schoolToday(), -14)) {
  const classId = await studentClass(studentId);
  if (!classId) return [];
  const rows = await db
    .select({
      id: homework.id,
      title: homework.title,
      description: homework.description,
      dueDate: homework.dueDate,
      topicId: homework.topicId,
      topicTitle: topics.title,
      subjectName: subjects.name,
      teacherName: hwTeacher.fullName,
      submissionId: homeworkSubmissions.id,
      status: homeworkSubmissions.status,
      isLate: homeworkSubmissions.isLate,
      feedback: homeworkSubmissions.feedback,
      gradeValue: grades.value,
      materials: sql<number>`(select count(*)::int from topic_materials tm where tm.topic_id = ${homework.topicId})`,
    })
    .from(homework)
    .innerJoin(teachingAssignments, eq(teachingAssignments.id, homework.assignmentId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .innerJoin(hwTeacher, eq(hwTeacher.id, teachingAssignments.teacherId))
    .leftJoin(topics, eq(topics.id, homework.topicId))
    .leftJoin(homeworkSubmissions, and(eq(homeworkSubmissions.homeworkId, homework.id), eq(homeworkSubmissions.studentId, studentId)))
    .leftJoin(grades, eq(grades.id, homeworkSubmissions.gradeId))
    .where(and(eq(teachingAssignments.classId, classId), assignmentVisibleTo(studentId), gte(homework.dueDate, fromDate)))
    .orderBy(asc(homework.dueDate))
    .limit(100);
  const today = schoolToday();
  return rows.map((r) => ({ ...r, overdue: !r.status && r.dueDate < today }));
}
