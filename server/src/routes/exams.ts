import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { examQuestionTypeEnum } from '@m28/core/db/schema.js';
import { MAX_TEST_FILE_BYTES } from '@m28/core/import/test-file/types.js';
import { badRequest } from '@m28/core/lib/errors.js';
import { idParam, parse, uuid } from '@m28/core/lib/validate.js';
import { importTestFile } from '@m28/core/services/exam-import.js';
import * as exams from '@m28/core/services/exams.js';
import { requireRole, requireUser } from '../auth/session.js';
import { readMultipart } from '../http/multipart.js';

const question = z.object({
  type: z.enum(examQuestionTypeEnum.enumValues),
  text: z.string().max(2000),
  options: z.array(z.string().max(300)).max(8).optional(),
  correct: z.array(z.union([z.number().int(), z.string().max(200)])).max(10),
  points: z.number().int().min(1).max(100).optional(),
  imageId: uuid.nullable().optional(),
});
const examBody = z.object({
  title: z.string().max(200),
  topic: z.string().max(200).nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
  timeLimitMin: z.number().int().min(1).max(300).nullable().optional(),
  maxAttempts: z.number().int().min(1).max(10).optional(),
  opensAt: z.string().datetime({ offset: true }).nullable().optional(),
  closesAt: z.string().datetime({ offset: true }).nullable().optional(),
  showAnswers: z.boolean().optional(),
  questions: z.array(question).min(1).max(100),
});
const answers = z.record(z.string().uuid(), z.union([z.array(z.number().int().min(0).max(7)).max(8), z.string().max(1000), z.null()]));
/** A test from a file: the questions as checked by the teacher, and only the day and the start time. */
const scheduleBody = z.object({
  assignmentId: uuid,
  title: z.string().max(200),
  topic: z.string().max(200).nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  timeLimitMin: z.number().int().min(1).max(300).nullable().optional(),
  sourceName: z.string().max(200).nullable().optional(),
  questions: z.array(question).min(1).max(100),
});

/** Tests and exams: teachers and administrators build and grade, students take them, parents see results. */
export async function examRoutes(app: FastifyInstance) {
  // ---- teacher / administrator ----
  app.get('/api/exams', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const q = parse(z.object({ assignmentId: uuid.optional() }), request.query);
    return { items: await exams.listExamsForTeacher(me, q.assignmentId) };
  });
  app.post('/api/exams', async (request, reply) => {
    const me = requireRole(request, 'teacher', 'admin');
    const body = parse(examBody.extend({ assignmentId: uuid }), request.body);
    reply.code(201);
    return await exams.createExam(me, body);
  });
  /** «Fayldan test»: the file is read and checked; nothing is saved but the question pictures. */
  app.post('/api/exams/import', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { files } = await readMultipart(request, { maxFiles: 1, maxBytes: MAX_TEST_FILE_BYTES });
    const file = files[0];
    if (!file) throw badRequest('Test faylini tanlang', 'file_missing');
    return await importTestFile(me, { buffer: file.buffer, fileName: file.originalName });
  });
  /** The checked test with its day and start time: published, closed until then, the class is told. */
  app.post('/api/exams/schedule', async (request, reply) => {
    const me = requireRole(request, 'teacher', 'admin');
    const body = parse(scheduleBody, request.body);
    reply.code(201);
    return await exams.scheduleExam(me, body);
  });
  app.get('/api/exams/:id', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    return await exams.getExamForTeacher(me, id);
  });
  app.put('/api/exams/:id', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    return await exams.updateExam(me, id, parse(examBody, request.body));
  });
  app.post('/api/exams/:id/publish', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    return await exams.setExamStatus(me, id, 'published');
  });
  app.post('/api/exams/:id/close', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    return await exams.setExamStatus(me, id, 'closed');
  });
  app.delete('/api/exams/:id', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    await exams.deleteExam(me, id);
    return { ok: true };
  });
  app.post('/api/exam-attempts/:id/grade', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ points: z.record(z.string().uuid(), z.number().min(0).max(100)) }), request.body);
    return await exams.gradeAttempt(me, id, body.points);
  });

  // ---- student ----
  app.get('/api/me/exams', async (request) => {
    const me = requireRole(request, 'student');
    // `now` — the server's clock, so the page can refresh itself when a test opens.
    return { items: await exams.listExamsForStudent(me.id), now: new Date().toISOString() };
  });
  app.get('/api/me/exams/:id', async (request) => {
    const me = requireRole(request, 'student');
    const { id } = parse(idParam, request.params);
    return { item: await exams.getExamForStudent(me.id, id), now: new Date().toISOString() };
  });
  // Starting twice continues the same attempt (two tabs, a reload).
  app.post('/api/exams/:id/start', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireRole(request, 'student');
    const { id } = parse(idParam, request.params);
    return await exams.startAttempt(me, id);
  });
  app.put('/api/exam-attempts/:id/answers', async (request) => {
    const me = requireRole(request, 'student');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ answers }), request.body);
    return await exams.saveAnswers(me, id, body.answers);
  });
  app.post('/api/exam-attempts/:id/submit', async (request) => {
    const me = requireRole(request, 'student');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ answers: answers.optional() }), request.body ?? {});
    return await exams.submitAttempt(me, id, body.answers);
  });

  // ---- results: the student, a linked parent, the teacher, an administrator ----
  app.get('/api/exam-attempts/:id', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    return await exams.getAttempt(me, id);
  });
  app.get('/api/students/:id/exams', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    return { items: await exams.examsOfStudent(me, id) };
  });
}
