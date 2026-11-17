import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { badRequest, forbidden } from '@m28/core/lib/errors.js';
import { assertCanViewStudent } from '@m28/core/services/access.js';
import { childrenOf } from '@m28/core/services/linking.js';
import { sendDownload } from '../http/multipart.js';
import { idParam, isoDate, parse, uuid } from '@m28/core/lib/validate.js';
import { requireRole, requireUser } from '../auth/session.js';
import { defaultPeriod, assignmentReport, classReport, schoolReport, studentReport, type Period } from '@m28/core/services/reports.js';
import { assignmentReportPdf, classReportPdf, schoolReportPdf, studentReportPdf, timetablePdf } from '@m28/core/services/pdf.js';
import { assertCanViewClassTimetable, classTimetable, listLessonTimes, setLessonTimes, teacherTimetable } from '@m28/core/services/timetable.js';
import { exportAttendance, exportGrades, exportUsers } from '@m28/core/services/exports.js';
import { ROLES } from '@m28/core/db/schema.js';

const periodQuery = z.object({ from: isoDate.optional(), to: isoDate.optional(), format: z.enum(['json', 'pdf']).default('json') });
const period = (q: { from?: string; to?: string }): Period => {
  const d = defaultPeriod();
  const p = { from: q.from ?? d.from, to: q.to ?? d.to };
  return p.from <= p.to ? p : { from: p.to, to: p.from };
};
const PDF = 'application/pdf';
const slug = (s: string) =>
  s
    .replace(/[^\p{L}\p{N}-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'hisobot';
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Vaqt HH:MM ko‘rinishida bo‘lsin');

const exportFormat = z.enum(['xlsx', 'csv']).default('xlsx');

export async function reportRoutes(app: FastifyInstance) {
  // ---------------- Exports: XLSX / CSV (never passwords; every export is audited) ----------------
  app.get('/api/admin/export/users', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireRole(request, 'admin');
    const q = parse(z.object({ role: z.enum(ROLES).optional(), classId: uuid.optional(), format: exportFormat }), request.query);
    const f = await exportUsers(me, q);
    return sendDownload(reply, f.buffer, f.mime, f.fileName);
  });
  app.get('/api/export/grades', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireRole(request, 'admin', 'teacher');
    const q = parse(z.object({ assignmentId: uuid, from: isoDate.optional(), to: isoDate.optional(), format: exportFormat }), request.query);
    const f = await exportGrades(me, q);
    return sendDownload(reply, f.buffer, f.mime, f.fileName);
  });
  app.get('/api/export/attendance', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireRole(request, 'admin', 'teacher');
    const q = parse(z.object({ assignmentId: uuid, from: isoDate.optional(), to: isoDate.optional(), format: exportFormat }), request.query);
    const f = await exportAttendance(me, q);
    return sendDownload(reply, f.buffer, f.mime, f.fileName);
  });

  // ---------------- Timetables ----------------
  app.get('/api/lesson-times', async (request) => {
    requireUser(request);
    return { items: await listLessonTimes() };
  });

  app.put('/api/admin/lesson-times/:shift', async (request) => {
    const me = requireRole(request, 'admin');
    const p = parse(z.object({ shift: z.coerce.number().int().min(1).max(2) }), request.params);
    const body = parse(z.object({ items: z.array(z.object({ lessonNumber: z.number().int().min(1).max(10), startsAt: time, endsAt: time })).max(10) }), request.body);
    return { items: await setLessonTimes(me.id, p.shift as 1 | 2, body.items) };
  });

  /** A class's week; a student sees their own (whole class + their group), a parent passes ?student=. */
  app.get('/api/timetable/class/:id', async (request, reply) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const q = parse(z.object({ format: z.enum(['json', 'pdf']).default('json'), student: uuid.optional() }), request.query);
    await assertCanViewClassTimetable(me, id);
    // Students and parents see the whole class's lessons and only their own (children's) groups' lessons.
    let studentIds: string[] | undefined;
    if (me.role === 'student') studentIds = [me.id];
    else if (q.student) {
      const s = await assertCanViewStudent(me, q.student);
      if (s.classId !== id) throw badRequest('O‘quvchi bu sinfda o‘qimaydi');
      studentIds = [q.student];
    } else if (me.role === 'parent') studentIds = (await childrenOf(me.id)).filter((k) => k.classId === id).map((k) => k.id);
    const t = await classTimetable(id, { studentIds });
    if (q.format === 'pdf') return sendDownload(reply, await timetablePdf(t), PDF, `dars-jadvali-${slug(t.class.name)}.pdf`, 'inline');
    return t;
  });

  app.get('/api/timetable/teacher/:id', async (request, reply) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const q = parse(z.object({ format: z.enum(['json', 'pdf']).default('json') }), request.query);
    if (!(me.role === 'admin' || (me.role === 'teacher' && me.id === id))) throw forbidden();
    const t = await teacherTimetable(id);
    if (q.format === 'pdf') return sendDownload(reply, await timetablePdf(t), PDF, `dars-jadvali-${slug(t.title)}.pdf`, 'inline');
    return t;
  });

  // ---------------- Reports ----------------
  app.get('/api/reports/student/:id', async (request, reply) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const q = parse(periodQuery, request.query);
    const r = await studentReport(me, id, period(q));
    if (q.format === 'pdf') return sendDownload(reply, await studentReportPdf(r), PDF, `hisobot-${slug(r.student.fullName)}.pdf`, 'inline');
    return r;
  });

  app.get('/api/reports/assignment/:id', async (request, reply) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const q = parse(periodQuery, request.query);
    const r = await assignmentReport(me, id, period(q));
    if (q.format === 'pdf') return sendDownload(reply, await assignmentReportPdf(r), PDF, `hisobot-${slug(`${r.assignment.className}-${r.assignment.subjectName}`)}.pdf`, 'inline');
    return r;
  });

  app.get('/api/reports/class/:id', async (request, reply) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const q = parse(periodQuery, request.query);
    const r = await classReport(me, id, period(q));
    if (q.format === 'pdf') return sendDownload(reply, await classReportPdf(r), PDF, `sinf-hisoboti-${slug(r.class.name)}.pdf`, 'inline');
    return r;
  });

  app.get('/api/reports/school', async (request, reply) => {
    const me = requireRole(request, 'admin');
    const q = parse(periodQuery, request.query);
    const r = await schoolReport(me, period(q));
    if (q.format === 'pdf') return sendDownload(reply, await schoolReportPdf(r), PDF, 'maktab-hisoboti.pdf', 'inline');
    return r;
  });
}
