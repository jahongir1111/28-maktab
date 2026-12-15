import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { badRequest } from '@m28/core/lib/errors.js';
import { streamStored } from '@m28/core/lib/storage.js';
import { idParam, parse } from '@m28/core/lib/validate.js';
import * as support from '@m28/core/services/support.js';
import { requireAnyUser, requireRole, requireUser } from '../auth/session.js';
import { contentDisposition, readMultipart } from '../http/multipart.js';

const kind = z.enum(Object.keys(support.SUPPORT_KINDS) as [support.SupportKind, ...support.SupportKind[]], { message: 'Murojaat turini tanlang' });
const status = z.enum(support.SUPPORT_STATUSES);
const priority = z.enum(support.SUPPORT_PRIORITIES);
const clientId = z.string().trim().max(64).optional().nullable();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Sana YYYY-MM-DD');

/**
 * «Eng katta administrator bilan aloqa» (any school role, only their own tickets) and the platform owner's
 * Global Support Center (services/support.ts). Every rule is checked here and in the service, not by the menu.
 */
export async function supportRoutes(app: FastifyInstance) {
  // ---------------- the writer: director, teacher, student, parent ----------------
  app.get('/api/support/tickets', async (request) => ({ items: await support.listMyTickets(requireUser(request)) }));
  app.get('/api/support/unread', async (request) => support.myUnread(requireUser(request)));
  app.post('/api/support/tickets', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (request, reply) => {
    const me = requireUser(request);
    const b = parse(
      z.object({
        kind,
        subject: z.string().trim().min(3, 'Mavzuni yozing (kamida 3 harf)').max(160, 'Mavzu juda uzun'),
        body: z.string().trim().min(2, 'Muammoni yoki savolingizni yozing').max(4000, 'Xabar juda uzun (4000 belgigacha)'),
        clientId,
        onBehalfOfSchool: z.boolean().optional(),
      }),
      request.body,
    );
    reply.code(201);
    return support.createTicket(me, b);
  });
  app.get('/api/support/tickets/:id', async (request) => {
    const { id } = parse(idParam, request.params);
    return support.getMyTicket(requireUser(request), id);
  });
  app.post('/api/support/tickets/:id/messages', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const b = parse(z.object({ body: z.string().trim().min(1, 'Xabarni yozing').max(4000, 'Xabar juda uzun (4000 belgigacha)'), clientId }), request.body);
    return support.addMyMessage(me, id, b);
  });
  /** A picture, a screenshot or a document (PDF, Word, Excel, PowerPoint), with an optional caption. */
  app.post('/api/support/tickets/:id/files', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const { fields, files } = await readMultipart(request, { maxFiles: 1, maxBytes: 10 * 1024 * 1024 });
    if (!files[0]) throw badRequest('Faylni tanlang', 'file_missing');
    return support.addMyMessage(me, id, { body: (fields.caption ?? '').slice(0, 4000), clientId: fields.clientId?.slice(0, 64) || null }, files[0]);
  });
  app.post('/api/support/tickets/:id/read', async (request) => {
    const { id } = parse(idParam, request.params);
    return support.markMyRead(requireUser(request), id);
  });
  /** An attachment: the ticket's writer or the platform owner (anyone else — 404). */
  app.get('/api/support/files/:id', async (request, reply) => {
    const me = requireAnyUser(request);
    if (me.role !== 'super_admin') requireUser(request);
    const { id } = parse(idParam, request.params);
    const q = parse(z.object({ download: z.enum(['1', '0']).optional() }), request.query);
    const file = await support.supportFileFor(me, id);
    if (!file) return reply.code(404).send({ error: { code: 'not_found', message: 'Fayl topilmadi' } });
    reply.removeHeader('content-security-policy');
    return reply
      .header('Content-Type', file.mime)
      .header('Content-Length', String(file.sizeBytes))
      .header('Content-Disposition', contentDisposition(q.download === '1' ? 'attachment' : 'inline', file.originalName))
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(streamStored(file.storageKey));
  });

  // ---------------- the platform owner: Global Support Center ----------------
  const owner = (request: Parameters<typeof requireRole>[0]) => requireRole(request, 'super_admin');
  app.get('/api/platform/support/tickets', async (request, reply) => {
    owner(request);
    const q = parse(
      z.object({
        status: z.union([status, z.enum(['open', 'all'])]).optional(),
        priority: priority.optional(),
        kind: kind.optional(),
        school: z.string().uuid().optional(),
        q: z.string().trim().max(120).optional(),
        from: day.optional(),
        to: day.optional(),
        limit: z.coerce.number().int().min(1).max(200).optional(),
        offset: z.coerce.number().int().min(0).max(100_000).optional(),
      }),
      request.query,
    );
    reply.header('cache-control', 'no-store');
    return support.ownerListTickets({ ...q, schoolId: q.school });
  });
  app.get('/api/platform/support/unread', async (request) => {
    owner(request);
    return support.ownerUnread();
  });
  app.get('/api/platform/support/tickets/:id', async (request) => {
    owner(request);
    const { id } = parse(idParam, request.params);
    return support.ownerGetTicket(id);
  });
  app.post('/api/platform/support/tickets/:id/messages', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (request) => {
    const me = owner(request);
    const { id } = parse(idParam, request.params);
    const b = parse(
      z.object({ body: z.string().trim().min(1, 'Javobni yozing').max(4000, 'Javob juda uzun (4000 belgigacha)'), internal: z.boolean().optional(), clientId, status: status.optional() }),
      request.body,
    );
    return support.ownerReply(me, id, b);
  });
  app.patch('/api/platform/support/tickets/:id', async (request) => {
    const me = owner(request);
    const { id } = parse(idParam, request.params);
    const b = parse(z.object({ status: status.optional(), priority: priority.optional() }), request.body);
    return support.ownerUpdateTicket(me, id, b);
  });
  app.post('/api/platform/support/tickets/:id/read', async (request) => {
    const me = owner(request);
    const { id } = parse(idParam, request.params);
    return support.ownerMarkRead(me, id);
  });
  /** «AI tahlil»: summary, likely type and urgency, matching errors, similar tickets and a draft — nothing is sent. */
  app.post('/api/platform/support/tickets/:id/analyze', { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } }, async (request) => {
    const me = owner(request);
    const { id } = parse(idParam, request.params);
    return support.analyzeTicket(me, id);
  });
}
