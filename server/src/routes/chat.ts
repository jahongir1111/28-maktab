import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { idParam, parse } from '@m28/core/lib/validate.js';
import * as chat from '@m28/core/services/chat.js';
import { requireRole } from '../auth/session.js';

/**
 * Chat (services/chat.ts): a parent and the teachers of their child's class, the administration, staff.
 * Who may write to whom is decided by the service on every request; pupils and the platform owner have no chat.
 */
export async function chatRoutes(app: FastifyInstance) {
  const member = (request: Parameters<typeof requireRole>[0]) => requireRole(request, 'admin', 'teacher', 'parent');

  app.get('/api/chat/conversations', async (request) => chat.listConversations(member(request)));
  app.get('/api/chat/unread', async (request) => ({ unread: await chat.unreadCount(member(request)) }));
  app.get('/api/chat/contacts', async (request) => {
    const me = member(request);
    const { q } = parse(z.object({ q: z.string().max(60).optional() }), request.query);
    return { items: await chat.chatContacts(me, q ?? null) };
  });
  app.post('/api/chat/conversations', { config: { rateLimit: { max: 60, timeWindow: '1 hour' } } }, async (request) => {
    const me = member(request);
    const { userId } = parse(z.object({ userId: z.string().uuid('Noto‘g‘ri identifikator') }), request.body);
    return chat.startConversation(me, userId);
  });
  app.get('/api/chat/conversations/:id', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const q = parse(z.object({ before: z.string().datetime({ offset: true }).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }), request.query);
    return chat.getConversation(me, id, { before: q.before ?? null, limit: q.limit });
  });
  app.post('/api/chat/conversations/:id/read', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    await chat.markRead(me, id);
    return { ok: true };
  });
  app.post('/api/chat/conversations/:id/messages', { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const { text } = parse(
      z.object({
        text: z
          .string()
          .min(1, 'Xabar bo‘sh')
          .max(chat.CHAT_MAX_LENGTH + 200),
      }),
      request.body,
    );
    return chat.sendMessage(me, id, text);
  });
  app.put('/api/chat/conversations/:id/mute', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const { muted } = parse(z.object({ muted: z.boolean() }), request.body);
    await chat.setMuted(me, id, muted);
    return { ok: true };
  });
  app.delete('/api/chat/messages/:id', async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    await chat.deleteMessage(me, id);
    return { ok: true };
  });
  app.post('/api/chat/messages/:id/report', { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (request) => {
    const me = member(request);
    const { id } = parse(idParam, request.params);
    const { reason } = parse(z.object({ reason: z.string().max(300).optional() }), request.body ?? {});
    await chat.reportMessage(me, id, reason ?? null);
    return { ok: true };
  });
}
