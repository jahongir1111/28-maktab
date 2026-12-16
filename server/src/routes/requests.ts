import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { paymentRequestStatusEnum } from '@m28/core/db/schema.js';
import { idParam, paging, parse, uuid } from '@m28/core/lib/validate.js';
import * as links from '@m28/core/services/link-requests.js';
import * as payreq from '@m28/core/services/payment-requests.js';
import * as prefs from '@m28/core/services/preferences.js';
import { streamStored } from '@m28/core/lib/storage.js';
import { requireAnyUser, requireRole } from '../auth/session.js';
import { contentDisposition } from '../http/multipart.js';

/**
 * Requests that are decided by someone else — Premium card payments (only SUPER_ADMIN, the platform's owner: the
 * card and every school's receipts are the platform's since 2026-12-15) and parent links (the school's
 * administrator) — and each person's notification settings.
 */
export async function requestRoutes(app: FastifyInstance) {
  // ---------------- Premium by card transfer ----------------
  app.get('/api/me/payment-requests', async (request) => {
    const me = requireRole(request, 'student', 'parent');
    return await payreq.manualPaymentInfo(me);
  });
  // Premium is bought only in the Premium bot (@super_adminuz_bot): a one-time link there.
  app.post('/api/me/premium/bot-link', { config: { rateLimit: { max: 20, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'student', 'parent');
    const body = parse(z.object({ planId: z.string().trim().min(1).max(10).nullable().optional() }), request.body ?? {});
    return payreq.issuePremiumBotLink(me, body.planId ?? null);
  });
  app.delete('/api/me/payment-requests/:id', async (request) => {
    const me = requireRole(request, 'student', 'parent');
    const { id } = parse(idParam, request.params);
    await payreq.cancelPaymentRequest(me, id);
    return { ok: true };
  });

  // ---- The platform owner: every school's orders (platform mode); a decision runs in the order's school.
  app.get('/api/platform/payment-requests', async (request) => {
    requireRole(request, 'super_admin');
    // «review» — every order whose receipt waits for a decision (new and older ones).
    const q = parse(paging.extend({ status: z.enum([...paymentRequestStatusEnum.enumValues, 'review']).optional() }), request.query);
    return payreq.listPaymentRequests(q);
  });
  app.post('/api/platform/payment-requests/:id/review', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    await payreq.inOrderSchool(id, () => payreq.markPaymentRequestUnderReview(me.id, id));
    return { ok: true };
  });
  app.post('/api/platform/payment-requests/:id/approve', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ note: z.string().max(500).optional() }), request.body ?? {});
    await payreq.inOrderSchool(id, () => payreq.approvePaymentRequest(me.id, id, body.note));
    return { ok: true };
  });
  app.post('/api/platform/payment-requests/:id/reject', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ note: z.string().max(500) }), request.body);
    await payreq.inOrderSchool(id, () => payreq.rejectPaymentRequest(me.id, id, body.note));
    return { ok: true };
  });
  // A card transfer's money the owner gave back himself: the Premium it bought ends (Payme / Click: their own refund).
  app.post('/api/platform/payment-requests/:id/refund', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ note: z.string().max(500) }), request.body);
    await payreq.inOrderSchool(id, () => payreq.refundPaymentRequest(me.id, id, body.note));
    return { ok: true };
  });
  // The receipt itself (the owner has no access to schools' /api/files): only through its order.
  app.get('/api/platform/payment-requests/:id/receipt', async (request, reply) => {
    requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const file = await payreq.inOrderSchool(id, () => payreq.receiptFileOf(id));
    reply.removeHeader('content-security-policy');
    return reply
      .header('Content-Type', file.mime)
      .header('Content-Length', String(file.sizeBytes))
      .header('Content-Disposition', contentDisposition('inline', file.originalName))
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(streamStored(file.storageKey));
  });
  // The full card number is never sent to a browser: the last 4 digits only (it is shown in the Premium bot).
  const masked = ({ cardNumber, ...s }: Awaited<ReturnType<typeof payreq.manualPaymentSettings>>) => ({
    ...s,
    cardNumberSet: Boolean(cardNumber),
    cardLast4: cardNumber ? cardNumber.slice(-4) : null,
  });
  app.get('/api/platform/payment-settings', async (request) => {
    requireRole(request, 'super_admin');
    return masked(await payreq.manualPaymentSettings());
  });
  app.put('/api/platform/payment-settings', async (request) => {
    const me = requireRole(request, 'super_admin');
    const body = parse(
      z.object({
        enabled: z.boolean(),
        cardNumber: z.string().max(30).nullable().optional(),
        cardHolder: z.string().max(120).nullable().optional(),
        cardBank: z.string().max(120).nullable().optional(),
        instructions: z.string().max(1000).nullable().optional(),
      }),
      request.body,
    );
    return masked(await payreq.updateManualPaymentSettings(me.id, body));
  });

  // ---------------- A parent asking to be linked to a child ----------------
  app.get('/api/parent/link-requests', async (request) => {
    const me = requireRole(request, 'parent');
    return { items: await links.myLinkRequests(me.id) };
  });
  app.post('/api/parent/link-requests', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (request, reply) => {
    const me = requireRole(request, 'parent');
    const body = parse(
      z.object({
        childFirstName: z.string().max(60),
        childLastName: z.string().max(60),
        classHint: z.string().max(20).nullable().optional(),
        parentName: z.string().max(120),
        relation: z.string().max(30).nullable().optional(),
        message: z.string().max(500).nullable().optional(),
      }),
      request.body,
    );
    reply.code(201);
    return await links.createLinkRequest(me, body);
  });
  app.delete('/api/parent/link-requests/:id', async (request) => {
    const me = requireRole(request, 'parent');
    const { id } = parse(idParam, request.params);
    await links.cancelLinkRequest(me, id);
    return { ok: true };
  });
  app.get('/api/admin/link-requests', async (request) => {
    requireRole(request, 'admin');
    const q = parse(paging.extend({ status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional() }), request.query);
    return links.listLinkRequests(q);
  });
  app.get('/api/admin/link-requests/suggest', async (request) => {
    requireRole(request, 'admin');
    const q = parse(z.object({ firstName: z.string().trim().min(2).max(60), lastName: z.string().trim().min(2).max(60) }), request.query);
    return { items: await links.suggestStudents(q.firstName, q.lastName) };
  });
  app.post('/api/admin/link-requests/:id/approve', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ studentId: uuid, note: z.string().max(500).optional() }), request.body);
    await links.approveLinkRequest(me.id, id, body.studentId, body.note);
    return { ok: true };
  });
  app.post('/api/admin/link-requests/:id/reject', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ note: z.string().max(500) }), request.body);
    await links.rejectLinkRequest(me.id, id, body.note);
    return { ok: true };
  });

  // ---------------- Notification settings (every account) ----------------
  app.get('/api/me/notification-settings', async (request) => {
    const me = requireAnyUser(request);
    return prefs.getPreferences(me.id);
  });
  app.put('/api/me/notification-settings', async (request) => {
    const me = requireAnyUser(request);
    const body = parse(z.object({ telegram: z.boolean(), muted: z.array(z.string().max(30)).max(20) }), request.body);
    return prefs.setPreferences(me.id, body);
  });
}
