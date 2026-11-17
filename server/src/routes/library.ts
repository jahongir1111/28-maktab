import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { libraryKindEnum } from '@m28/core/db/schema.js';
import { notFound } from '@m28/core/lib/errors.js';
import { streamStored } from '@m28/core/lib/storage.js';
import { idParam, paging, parse, uuid } from '@m28/core/lib/validate.js';
import { readableFile } from '@m28/core/services/file-access.js';
import * as library from '@m28/core/services/library.js';
import { requireRole, requireUser } from '../auth/session.js';
import { issueFileTicket, userFromFileTicket } from '../http/file-tickets.js';
import { contentDisposition, readMultipart } from '../http/multipart.js';

const audience = z.enum(['all', 'students', 'teachers', 'class']);
const fields = z.object({
  title: z.string().max(200),
  author: z.string().max(160).optional(),
  description: z.string().max(2000).optional(),
  kind: z.enum(libraryKindEnum.enumValues),
  subjectId: z.union([uuid, z.literal('')]).optional(),
  gradeLevel: z.union([z.coerce.number().int().min(1).max(11), z.literal('')]).optional(),
  audience,
  classId: z.union([uuid, z.literal('')]).optional(),
  url: z.string().max(500).optional(),
});
const blankToNull = <T>(v: T | '' | undefined) => (v === '' || v === undefined ? null : v);

/** The school library: everyone reads what they may see; administrators and teachers manage. */
export async function libraryRoutes(app: FastifyInstance) {
  app.get('/api/library', async (request) => {
    const me = requireUser(request);
    const q = parse(
      paging.extend({
        q: z.string().trim().max(100).optional(),
        subjectId: uuid.optional(),
        kind: z.enum(libraryKindEnum.enumValues).optional(),
        gradeLevel: z.coerce.number().int().min(1).max(11).optional(),
      }),
      request.query,
    );
    return library.listLibrary(me, q);
  });
  app.get('/api/library/subjects', async (request) => {
    const me = requireUser(request);
    return { items: await library.librarySubjects(me) };
  });
  app.get('/api/library/:id', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    return { item: await library.getLibraryItem(me, id) };
  });
  /** The item's file, after the same visibility check; counts the download. */
  // The mobile app: a 2-minute link for the phone's PDF viewer, which cannot send the app's token.
  app.post('/api/library/:id/ticket', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const item = await library.getLibraryItem(me, id);
    if (!item.file) throw notFound('Bu materialda fayl yo‘q — havolasi orqali oching');
    const { ticket, expiresInSeconds } = issueFileTicket(me.id, 'library', id);
    return { path: `/api/library/${id}/file?ticket=${ticket}`, expiresInSeconds };
  });
  app.get('/api/library/:id/file', async (request, reply) => {
    const { id } = parse(idParam, request.params);
    const q = parse(z.object({ download: z.enum(['1', '0']).optional(), ticket: z.string().max(64).optional() }), request.query);
    // A ticket stands in for the session; the right to the item is checked again either way.
    const me = q.ticket ? await userFromFileTicket(q.ticket, 'library', id) : requireUser(request);
    const item = await library.getLibraryItem(me, id);
    if (!item.file) throw notFound('Bu materialda fayl yo‘q — havolasi orqali oching');
    const file = await readableFile(me, item.file.id);
    await library.countLibraryDownload(id);
    reply.removeHeader('content-security-policy');
    return reply
      .header('Content-Type', file.mime)
      .header('Content-Length', String(file.sizeBytes))
      .header('Content-Disposition', contentDisposition(q.download === '1' ? 'attachment' : 'inline', file.originalName))
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(streamStored(file.storageKey));
  });
  app.post('/api/library', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireRole(request, 'admin', 'teacher');
    const { fields: f, files } = await readMultipart(request, { maxFiles: 1 });
    const body = parse(fields, f);
    reply.code(201);
    return {
      item: await library.createLibraryItem(
        me,
        {
          ...body,
          subjectId: blankToNull(body.subjectId),
          gradeLevel: blankToNull(body.gradeLevel),
          classId: blankToNull(body.classId),
          url: body.url || null,
          author: body.author || null,
          description: body.description || null,
        },
        files[0] ?? null,
      ),
    };
  });
  app.patch('/api/library/:id', async (request) => {
    const me = requireRole(request, 'admin', 'teacher');
    const { id } = parse(idParam, request.params);
    const body = parse(
      z.object({
        title: z.string().max(200).optional(),
        author: z.string().max(160).nullable().optional(),
        description: z.string().max(2000).nullable().optional(),
        kind: z.enum(libraryKindEnum.enumValues).optional(),
        subjectId: uuid.nullable().optional(),
        gradeLevel: z.number().int().min(1).max(11).nullable().optional(),
        audience: audience.optional(),
        classId: uuid.nullable().optional(),
        url: z.string().max(500).nullable().optional(),
      }),
      request.body,
    );
    return { item: await library.updateLibraryItem(me, id, body) };
  });
  app.delete('/api/library/:id', async (request) => {
    const me = requireRole(request, 'admin', 'teacher');
    const { id } = parse(idParam, request.params);
    await library.deleteLibraryItem(me, id);
    return { ok: true };
  });
}
