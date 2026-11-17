import type { FastifyInstance } from 'fastify';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@m28/core/db/index.js';
import { attendanceStatusEnum, classes, gradeKindEnum } from '@m28/core/db/schema.js';
import { forbidden } from '@m28/core/lib/errors.js';
import { idParam, isoDate, parse, text, uuid } from '@m28/core/lib/validate.js';
import { requireRole } from '../auth/session.js';
import * as academic from '@m28/core/services/academic.js';
import { assertAssignmentAccess, teacherTeachesClass } from '@m28/core/services/access.js';
import * as records from '@m28/core/services/records.js';

export async function teacherRoutes(app: FastifyInstance) {
  app.get('/api/teacher/assignments', async (request) => {
    const me = requireRole(request, 'teacher');
    return { items: await academic.listAssignments({ teacherId: me.id }) };
  });

  app.get('/api/teacher/schedule', async (request) => {
    const me = requireRole(request, 'teacher');
    return { items: await academic.listSchedule({ teacherId: me.id }) };
  });

  app.get('/api/teacher/classes/:id/students', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    if (me.role === 'teacher' && !(await teacherTeachesClass(me.id, id))) throw forbidden();
    return { items: await academic.classStudents(id) };
  });

  /** Classes where the teacher is the homeroom teacher ("sinf rahbari") — they may see the class report. */
  app.get('/api/teacher/homeroom', async (request) => {
    const me = requireRole(request, 'teacher');
    const rows = await db.select({ id: classes.id, name: classes.name }).from(classes).where(eq(classes.homeroomTeacherId, me.id)).orderBy(asc(classes.gradeLevel), asc(classes.name));
    return { items: rows };
  });

  // ---- Homework ----
  app.get('/api/teacher/homework', async (request) => {
    const me = requireRole(request, 'teacher');
    const q = parse(z.object({ assignmentId: uuid.optional() }), request.query);
    return { items: await records.homeworkForTeacher(me.id, q.assignmentId) };
  });
  const hwBody = z.object({
    assignmentId: uuid,
    title: text(2, 160),
    description: z.string().trim().max(4000).default(''),
    dueDate: isoDate,
    /** Optional curriculum topic (same subject and grade); its PDF materials are shown with the homework. */
    topicId: uuid.nullable().optional(),
  });
  app.post('/api/teacher/homework', async (request, reply) => {
    const me = requireRole(request, 'teacher', 'admin');
    reply.code(201);
    return { item: await records.createHomework(me, parse(hwBody, request.body)) };
  });
  app.patch('/api/teacher/homework/:id', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    return { item: await records.updateHomework(me, id, parse(hwBody.omit({ assignmentId: true }).partial(), request.body)) };
  });
  app.delete('/api/teacher/homework/:id', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    await records.deleteHomework(me, id);
    return { ok: true };
  });

  // ---- Grades ----
  app.get('/api/teacher/grades', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const q = parse(z.object({ assignmentId: uuid }), request.query);
    return { items: await records.gradesForAssignment(me, q.assignmentId) };
  });
  app.post('/api/teacher/grades', async (request, reply) => {
    const me = requireRole(request, 'teacher', 'admin');
    const body = parse(
      z.object({
        assignmentId: uuid,
        gradedOn: isoDate,
        /** lesson (default) — or a final grade for a term (1–4), semester (1–2) or the year. */
        kind: z.enum(gradeKindEnum.enumValues).optional(),
        term: z.number().int().min(0).max(4).optional(),
        entries: z
          .array(z.object({ studentId: uuid, value: z.number().int().min(1).max(5), comment: z.string().trim().max(300).nullable().optional() }))
          .min(1)
          .max(60),
      }),
      request.body,
    );
    reply.code(201);
    return { items: await records.addGrades(me, body) };
  });
  app.patch('/api/teacher/grades/:id', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    // The reason goes to the audit log (with the old and the new value) and to the student and parents.
    const body = parse(
      z.object({ value: z.number().int().min(1).max(5).optional(), comment: z.string().trim().max(300).nullable().optional(), reason: z.string().trim().max(300).nullable().optional() }),
      request.body,
    );
    return { item: await records.updateGrade(me, id, body) };
  });
  app.delete('/api/teacher/grades/:id', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const q = parse(z.object({ reason: z.string().trim().max(300).optional() }), request.query);
    await records.deleteGrade(me, id, q.reason);
    return { ok: true };
  });

  // ---- Attendance ----
  app.get('/api/teacher/attendance', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const q = parse(z.object({ assignmentId: uuid, date: isoDate }), request.query);
    return { items: await records.attendanceForAssignment(me, q.assignmentId, q.date) };
  });
  app.put('/api/teacher/attendance', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const body = parse(
      z.object({
        assignmentId: uuid,
        date: isoDate,
        entries: z
          .array(z.object({ studentId: uuid, status: z.enum(attendanceStatusEnum.enumValues), note: z.string().trim().max(200).nullable().optional() }))
          .min(1)
          .max(60),
      }),
      request.body,
    );
    await records.recordAttendance(me, body);
    return { ok: true };
  });

  // Students of one of my assignments (the class, or only its group) for grade/attendance forms
  app.get('/api/teacher/assignments/:id/students', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const ta = await assertAssignmentAccess(me, id);
    return { items: await academic.assignmentStudents(ta) };
  });
}
