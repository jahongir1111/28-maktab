/**
 * Topics and PDF materials, file downloads, homework submissions and certificates.
 * Every route authorizes on the server through the services (object-level checks).
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { badRequest } from '@m28/core/lib/errors.js';
import { readMultipart, contentDisposition } from '../http/multipart.js';
import { streamStored } from '@m28/core/lib/storage.js';
import { idParam, isoDate, parse, text, uuid } from '@m28/core/lib/validate.js';
import { env } from '../config.js';
import { requireRole, requireUser } from '../auth/session.js';
import { assertCanViewStudent } from '@m28/core/services/access.js';
import * as certs from '@m28/core/services/certificates.js';
import { readableFile } from '@m28/core/services/file-access.js';
import * as subs from '@m28/core/services/submissions.js';
import * as topics from '@m28/core/services/topics.js';

const grade = z.coerce.number().int().min(1).max(11);
const optionalInt = (min: number, max: number) => z.coerce.number().int().min(min).max(max).nullable().optional();

export async function contentRoutes(app: FastifyInstance) {
  // ---------------- Topics ----------------
  app.get('/api/topics/scopes', async (request) => {
    const me = requireUser(request);
    const q = parse(z.object({ studentId: uuid.optional() }), request.query);
    return { items: await topics.topicScopesFor(me, q) };
  });

  app.get('/api/topics', async (request) => {
    const me = requireUser(request);
    const q = parse(z.object({ subjectId: uuid, gradeLevel: grade }), request.query);
    return { items: await topics.listTopics(me, q) };
  });

  app.get('/api/topics/:id', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    return topics.getTopic(me, id);
  });

  const topicBody = z.object({
    title: text(2, 300),
    description: z.string().trim().max(2000).optional(),
    quarter: optionalInt(1, 4),
    hours: optionalInt(1, 200),
    position: z.coerce.number().int().min(1).max(999).optional(),
  });
  app.post('/api/topics', async (request, reply) => {
    const me = requireRole(request, 'teacher', 'admin');
    const body = parse(topicBody.extend({ subjectId: uuid, gradeLevel: grade }), request.body);
    reply.code(201);
    return { item: await topics.createTopic(me, { subjectId: body.subjectId, gradeLevel: body.gradeLevel }, body) };
  });
  app.patch('/api/topics/:id', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    return { item: await topics.updateTopic(me, id, parse(topicBody.partial(), request.body)) };
  });
  app.delete('/api/topics/:id', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    await topics.deleteTopic(me, id);
    return { ok: true };
  });

  app.post('/api/topics/:id/materials', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const { fields, files } = await readMultipart(request, { maxFiles: 1 });
    if (!files[0]) throw badRequest('PDF faylni tanlang', 'file_missing');
    const title = fields.title?.trim().slice(0, 160);
    reply.code(201);
    return { item: await topics.addMaterial(me, id, files[0], title) };
  });
  app.delete('/api/materials/:id', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    await topics.deleteMaterial(me, id);
    return { ok: true };
  });

  // ---------------- Files (authorized through the record that references them) ----------------
  app.get('/api/files/:id', async (request, reply) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const q = parse(z.object({ download: z.enum(['1', '0']).optional() }), request.query);
    const file = await readableFile(me, id);
    // Uploaded content is never HTML/script (validated by signature); the page CSP is not needed and
    // would stop the browser's own PDF viewer.
    reply.removeHeader('content-security-policy');
    return reply
      .header('Content-Type', file.mime)
      .header('Content-Length', String(file.sizeBytes))
      .header('Content-Disposition', contentDisposition(q.download === '1' ? 'attachment' : 'inline', file.originalName))
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(streamStored(file.storageKey));
  });

  // ---------------- Homework submissions ----------------
  /** Homework list of a student with submission status (student, linked parents, class teachers, admin). */
  app.get('/api/students/:id/homework', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    await assertCanViewStudent(me, id);
    return { items: await subs.homeworkWithStatus(id) };
  });

  /** One homework with the student's submission; students read their own, parents pass studentId. */
  app.get('/api/homework/:id', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const q = parse(z.object({ studentId: uuid.optional() }), request.query);
    const studentId = me.role === 'student' ? me.id : q.studentId;
    if (!studentId) {
      // Teachers/admins: the homework itself plus everyone's submissions.
      return subs.submissionsForHomework(me, id);
    }
    const { homework, submission } = await subs.submissionFor(me, id, studentId);
    const topic = homework.topicId ? await topics.getTopic(me, homework.topicId).catch(() => null) : null;
    return { homework, submission, materials: topic?.materials ?? [] };
  });

  app.post('/api/homework/:id/submission', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireRole(request, 'student');
    const { id } = parse(idParam, request.params);
    const { fields, files } = await readMultipart(request, { maxFiles: subs.MAX_SUBMISSION_FILES });
    reply.code(201);
    return { item: await subs.submitHomework(me, id, { text: fields.text ?? '', files }) };
  });

  app.get('/api/homework/:id/submissions', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    return subs.submissionsForHomework(me, id);
  });

  app.get('/api/submissions/:id', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    return { item: await subs.getSubmission(me, id) };
  });

  app.post('/api/submissions/:id/review', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(
      z.object({ action: z.enum(['review', 'return']), value: z.number().int().min(1).max(5).nullable().optional(), feedback: z.string().trim().max(2000).nullable().optional() }),
      request.body,
    );
    return { item: await subs.reviewSubmission(me, id, body) };
  });

  app.get('/api/teacher/pending-reviews', async (request) => {
    const me = requireRole(request, 'teacher');
    return { items: await subs.pendingReviewFor(me.id) };
  });

  // ---------------- Certificates ----------------
  app.get('/api/certificates', async (request) => {
    const me = requireUser(request);
    const q = parse(z.object({ ownerId: uuid.optional() }), request.query);
    return { items: await certs.listCertificates(me, q.ownerId ?? me.id) };
  });

  app.post('/api/certificates', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireUser(request);
    const { fields, files } = await readMultipart(request, { maxFiles: 1 });
    const body = parse(
      z.object({
        title: text(2, 160),
        issuer: z.string().trim().max(160).optional(),
        issuedOn: z.union([isoDate, z.literal('')]).optional(),
        ownerId: z.union([uuid, z.literal('')]).optional(),
      }),
      fields,
    );
    if (!files[0]) throw badRequest('Sertifikat faylini (rasm yoki PDF) tanlang', 'file_missing');
    reply.code(201);
    return {
      item: await certs.uploadCertificate(me, { ownerId: body.ownerId || null, title: body.title, issuer: body.issuer || null, issuedOn: body.issuedOn || null, file: files[0] }),
    };
  });

  app.get('/api/certificates/:id', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    return { item: await certs.getCertificate(me, id) };
  });

  app.delete('/api/certificates/:id', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    await certs.deleteCertificate(me, id);
    return { ok: true };
  });

  // Public verification (QR): turned on and off by the owner, a linked parent or the administration.
  app.post('/api/certificates/:id/share', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const { code, number } = await certs.shareCertificate(me, id);
    return { code, number, url: `${env.PUBLIC_ORIGIN.replace(/\/+$/, '')}/verify/${code}` };
  });
  app.delete('/api/certificates/:id/share', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    await certs.unshareCertificate(me, id);
    return { ok: true };
  });

  app.get('/api/admin/certificates', async (request) => {
    requireRole(request, 'admin');
    const q = parse(z.object({ status: z.enum(['pending', 'verified', 'rejected']).default('pending') }), request.query);
    return { items: await certs.certificatesByStatus(q.status, 100) };
  });

  app.post('/api/admin/certificates/:id/review', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ status: z.enum(['verified', 'rejected']), note: z.string().trim().max(500).nullable().optional() }), request.body);
    return { item: await certs.reviewCertificate(me, id, body) };
  });
}
