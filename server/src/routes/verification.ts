import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole, requireUser } from '../auth/session.js';
import { idParam, parse } from '@m28/core/lib/validate.js';
import { confirmVerificationCode, revokeVerification, sendVerificationCode, verificationStatus } from '@m28/core/services/verification.js';

/**
 * Account verification by SMS code (website and mobile app). The director can take a verification
 * back (lost phone), never grant one: only a real code verifies an account.
 */
export async function verificationRoutes(app: FastifyInstance) {
  app.get('/api/me/verification', async (request) => {
    const me = requireUser(request);
    return verificationStatus(me.id);
  });

  app.post('/api/me/verification/send', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireUser(request);
    const body = parse(z.object({ phone: z.string().trim().max(30).nullable().optional() }), request.body ?? {});
    const sent = await sendVerificationCode(me.id, body.phone ?? null, request.ip);
    return { ...sent, status: await verificationStatus(me.id) };
  });

  app.post('/api/me/verification/confirm', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireUser(request);
    const body = parse(z.object({ code: z.string().trim().min(1).max(12) }), request.body);
    await confirmVerificationCode(me.id, body.code);
    return verificationStatus(me.id);
  });

  app.post('/api/admin/users/:id/unverify', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    await revokeVerification(me.id, id);
    return { ok: true };
  });
}
