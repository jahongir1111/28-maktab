import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { onlineLessonStatusEnum } from '@m28/core/db/schema.js';
import { AppError, badRequest } from '@m28/core/lib/errors.js';
import { idParam, parse, uuid } from '@m28/core/lib/validate.js';
import { assertCanViewStudent } from '@m28/core/services/access.js';
import * as lessons from '@m28/core/services/online-lessons.js';
import { requireRole, requireUser } from '../auth/session.js';
import { env } from '../config.js';
import { issueFileTicket, userFromFileTicket, VIDEO_TICKET_TTL_MS } from '../http/file-tickets.js';
import { contentDisposition, readMultipart } from '../http/multipart.js';
import { sendRanged } from '../http/send-ranged.js';
import { streamStored } from '@m28/core/lib/storage.js';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Sana YYYY-MM-DD ko‘rinishida bo‘lsin');
const lessonBody = z.object({
  title: z.string().max(200),
  topic: z.string().max(200).nullable().optional(),
  chapter: z.string().max(100).nullable().optional(),
  /** The school's clock (Asia/Tashkent): the server turns it into the instant. */
  date: day.optional(),
  time: z
    .string()
    .regex(/^\d{2}:\d{2}$/, 'Vaqt SS:DD ko‘rinishida bo‘lsin')
    .optional(),
  startsAt: z.string().datetime({ offset: true }).optional(),
  durationMin: z.number().int().min(10).max(240).optional(),
  meetingUrl: z.string().max(500).nullable().optional(),
  videoUrl: z.string().max(500).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  notifyParents: z.boolean().optional(),
  videoUpload: z.boolean().optional(),
  /** 'platform': streamed live on the platform (docs/LIVE.md). */
  liveMode: z.enum(['none', 'platform']).optional(),
  /** More classes or groups of the same teacher. */
  extraAssignmentIds: z.array(uuid).max(8).optional(),
});
const listQuery = z.object({
  scope: z.enum(['upcoming', 'library', 'all']).optional(),
  q: z.string().max(100).optional(),
  subjectId: uuid.optional(),
  classId: uuid.optional(),
  teacherId: uuid.optional(),
  from: day.optional(),
  to: day.optional(),
  phase: z.enum(['scheduled', 'open', 'live', 'ended', 'cancelled']).optional(),
  recording: z.enum(['1', '0']).optional(),
  sort: z.enum(['date_asc', 'date_desc', 'subject', 'class', 'teacher']).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).optional(),
});
const materialParams = z.object({ id: uuid, materialId: uuid });
const filters = (q: z.infer<typeof listQuery>): lessons.LessonFilters => ({ ...q, recording: q.recording === '1' });

const videoLimits = (expected?: number | null): lessons.VideoLimits => ({
  maxBytes: env.VIDEO_MAX_MB * 1024 * 1024,
  quotaBytes: env.VIDEO_STORAGE_GB * 1024 ** 3,
  expectedBytes: expected ?? null,
});
const videoSize = z.object({ size: z.number().int().min(1) });
/** 413 when the file is over the limit; the room on the server is checked by the caller. */
function sizedLimits(size: number) {
  const limits = videoLimits(size);
  if (size > limits.maxBytes) throw new AppError(413, 'file_too_large', `Video juda katta. Eng ko‘pi ${env.VIDEO_MAX_MB} MB.`);
  return limits;
}

/**
 * Online lessons: the list (with the library's search, filters and sorting), one lesson, and the
 * teacher's video and materials. Every right is checked in services/online-lessons.ts.
 */
export async function lessonRoutes(app: FastifyInstance) {
  app.get('/api/lessons', async (request) => {
    const me = requireRole(request, 'teacher', 'admin', 'student', 'parent');
    return lessons.listLessons(me, filters(parse(listQuery, request.query)));
  });
  app.get('/api/lessons/filters', async (request) => {
    const me = requireRole(request, 'teacher', 'admin', 'student', 'parent');
    return lessons.lessonFilterOptions(me);
  });
  app.get('/api/students/:id/lessons', async (request) => {
    const me = requireRole(request, 'parent', 'student', 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    await assertCanViewStudent(me, id);
    return lessons.listLessonsOfStudent(me, id, filters(parse(listQuery, request.query)));
  });
  app.get('/api/lessons/:id', async (request) => {
    const me = requireRole(request, 'teacher', 'admin', 'student', 'parent');
    const { id } = parse(idParam, request.params);
    return { item: await lessons.getLesson(me, id) };
  });

  app.post('/api/lessons', { config: { rateLimit: { max: 30, timeWindow: '10 minutes' } } }, async (request, reply) => {
    const me = requireRole(request, 'teacher', 'admin');
    const body = parse(lessonBody.extend({ assignmentId: uuid }), request.body);
    reply.code(201);
    return await lessons.createLesson(me, body);
  });
  app.put('/api/lessons/:id', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    await lessons.updateLesson(me, id, parse(lessonBody, request.body));
    return { item: await lessons.getLesson(me, id) };
  });
  app.post('/api/lessons/:id/status', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ status: z.enum(onlineLessonStatusEnum.enumValues) }), request.body);
    if (body.status === 'scheduled') throw badRequest('Holat noto‘g‘ri');
    await lessons.setLessonStatus(me, id, body.status);
    return { ok: true };
  });

  // ---------------- the video ----------------
  /** Before a new lesson is saved with a video: is there room for it? (Nothing is created if not.) */
  app.post('/api/lessons/video-check', async (request) => {
    requireRole(request, 'teacher', 'admin');
    const limits = sizedLimits(parse(videoSize, request.body).size);
    await lessons.assertVideoRoom(limits);
    return { ok: true, maxMb: env.VIDEO_MAX_MB };
  });
  /** Before a large upload: is there room, and may this person add it? (Answers before any byte is sent.) */
  app.post('/api/lessons/:id/video-check', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const limits = sizedLimits(parse(videoSize, request.body).size);
    const lesson = await lessons.getLesson(me, id);
    if (!lesson.canManage) throw new AppError(403, 'forbidden', 'Bu darsni faqat uning o‘qituvchisi yoki ma’muriyat o‘zgartiradi');
    await lessons.assertVideoRoom(limits);
    return { ok: true, maxMb: env.VIDEO_MAX_MB };
  });
  app.post('/api/lessons/:id/video', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    if (!request.isMultipart()) throw badRequest('Video yuborilmadi (multipart/form-data kutilmoqda)', 'not_multipart');
    const limits = videoLimits(Number(request.headers['content-length']) || null);
    const part = await request.file({ limits: { fileSize: limits.maxBytes, files: 1, fields: 5, parts: 6 } });
    if (!part) throw badRequest('Video faylni tanlang', 'file_missing');
    try {
      return { ok: true, ...(await lessons.attachLessonVideo(me, id, part.file, part.filename, limits)) };
    } catch (err) {
      part.file.resume(); // the rest of the upload is read and dropped, so the answer reaches the browser
      if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') throw new AppError(413, 'file_too_large', `Video juda katta. Eng ko‘pi ${env.VIDEO_MAX_MB} MB.`);
      throw err;
    }
  });
  app.delete('/api/lessons/:id/video', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    await lessons.removeLessonVideo(me, id);
    return { ok: true };
  });
  /** The video itself (website: the session; the app: a ticket), in ranges. */
  app.get('/api/lessons/:id/video', async (request, reply) => {
    const { id } = parse(idParam, request.params);
    const q = parse(z.object({ ticket: z.string().max(64).optional() }), request.query);
    const me = q.ticket ? await userFromFileTicket(q.ticket, 'lesson_video', id) : requireUser(request);
    return sendRanged(request, reply, await lessons.lessonVideoFile(me, id));
  });
  app.post('/api/lessons/:id/video-ticket', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    await lessons.lessonVideoFile(me, id);
    const { ticket, expiresInSeconds } = issueFileTicket(me.id, 'lesson_video', id, VIDEO_TICKET_TTL_MS);
    return { path: `/api/lessons/${id}/video?ticket=${ticket}`, expiresInSeconds };
  });

  // ---------------- the materials ----------------
  app.post('/api/lessons/:id/materials', { config: { rateLimit: { max: 30, timeWindow: '10 minutes' } } }, async (request, reply) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const { fields, files } = await readMultipart(request, { maxFiles: 5 });
    if (!files.length) throw badRequest('Faylni tanlang', 'file_missing');
    const titles = files.map((_f, i) => fields[`title${i}`] ?? (i === 0 ? fields.title : undefined));
    reply.code(201);
    return { ids: await lessons.addLessonMaterials(me, id, files, titles) };
  });
  app.delete('/api/lessons/:id/materials/:materialId', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id, materialId } = parse(materialParams, request.params);
    await lessons.removeLessonMaterial(me, id, materialId);
    return { ok: true };
  });
  app.post('/api/lessons/:id/materials/:materialId/ticket', async (request) => {
    const me = requireUser(request);
    const { id, materialId } = parse(materialParams, request.params);
    await lessons.lessonMaterialFile(me, id, materialId);
    const { ticket, expiresInSeconds } = issueFileTicket(me.id, 'lesson_material', materialId);
    return { path: `/api/lessons/${id}/materials/${materialId}/file?ticket=${ticket}`, expiresInSeconds };
  });
  app.get('/api/lessons/:id/materials/:materialId/file', async (request, reply) => {
    const { id, materialId } = parse(materialParams, request.params);
    const q = parse(z.object({ ticket: z.string().max(64).optional(), download: z.enum(['1', '0']).optional() }), request.query);
    const me = q.ticket ? await userFromFileTicket(q.ticket, 'lesson_material', materialId) : requireUser(request);
    const file = await lessons.lessonMaterialFile(me, id, materialId);
    reply.removeHeader('content-security-policy');
    return reply
      .header('Content-Type', file.mime)
      .header('Content-Length', String(file.sizeBytes))
      .header('Content-Disposition', contentDisposition(q.download === '1' || !/^(application\/pdf|image\/)/.test(file.mime) ? 'attachment' : 'inline', file.originalName))
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(streamStored(file.storageKey));
  });
}
