import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { idParam, parse, text } from '@m28/core/lib/validate.js';
import { adminCancelPremium, adminChangePremiumEnd, adminGrantPremium, checkDuration, GRANT_PRESETS, premiumHistory, premiumUserCard, searchPremiumUsers } from '@m28/core/services/premium-admin.js';
import { notFound } from '@m28/core/lib/errors.js';
import { requireRole } from '../auth/session.js';

/**
 * Premium managed on the website by the platform owner (SUPER_ADMIN) only — school administrators no longer manage it:
 * find a person, see their card and history, give Premium free, extend it, change its end or cancel
 * it — each with a reason and a one-time key (a repeated click changes nothing). The same service as
 * @super_adminuz_bot's panel: history, audit, the person's notification and Telegram message.
 */
const Duration = z.union([z.object({ months: z.number().int().min(1).max(36) }).strict(), z.object({ days: z.number().int().min(1).max(1100) }).strict()]);
const Reason = text(3, 300);
const OpKey = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,64}$/, 'Tasdiq kaliti noto‘g‘ri')
  .transform((k) => `web:${k}`);

export async function premiumManageRoutes(app: FastifyInstance) {
  const staff = (request: Parameters<typeof requireRole>[0]) => requireRole(request, 'super_admin');

  app.get('/api/platform/premium/search', async (request) => {
    staff(request);
    const { q } = parse(z.object({ q: z.string().trim().max(80).default('') }), request.query);
    const r = await searchPremiumUsers(q);
    return { foundBy: r.foundBy, users: r.users };
  });

  app.get('/api/platform/premium/presets', async (request) => {
    staff(request);
    return { presets: GRANT_PRESETS.map((p) => ({ key: p.key, label: p.label, duration: p.duration })) };
  });

  app.get('/api/platform/premium/users/:id', async (request) => {
    staff(request);
    const { id } = parse(idParam, request.params);
    const card = await premiumUserCard(id);
    if (!card) throw notFound('Foydalanuvchi topilmadi');
    return { user: card, history: await premiumHistory(id, 30) };
  });

  const Change = z.object({ reason: Reason, opKey: OpKey, foundBy: z.enum(['user_id', 'telegram_id', 'name']).default('name') });

  app.post('/api/platform/premium/users/:id/grant', async (request) => {
    const me = staff(request);
    const { id } = parse(idParam, request.params);
    const b = parse(Change.extend({ duration: Duration }), request.body);
    const r = await adminGrantPremium(me.id, { userId: id, duration: checkDuration(b.duration), reason: b.reason, opKey: b.opKey, kind: 'grant', foundBy: b.foundBy });
    return { result: r, user: await premiumUserCard(id) };
  });

  app.post('/api/platform/premium/users/:id/extend', async (request) => {
    const me = staff(request);
    const { id } = parse(idParam, request.params);
    const b = parse(Change.extend({ duration: Duration }), request.body);
    const r = await adminGrantPremium(me.id, { userId: id, duration: checkDuration(b.duration), reason: b.reason, opKey: b.opKey, kind: 'extend', foundBy: b.foundBy });
    return { result: r, user: await premiumUserCard(id) };
  });

  app.post('/api/platform/premium/users/:id/change', async (request) => {
    const me = staff(request);
    const { id } = parse(idParam, request.params);
    const b = parse(Change.extend({ until: z.string().trim().min(8).max(30) }), request.body);
    const r = await adminChangePremiumEnd(me.id, { userId: id, until: b.until, reason: b.reason, opKey: b.opKey, foundBy: b.foundBy });
    return { result: r, user: await premiumUserCard(id) };
  });

  app.post('/api/platform/premium/users/:id/cancel', async (request) => {
    const me = staff(request);
    const { id } = parse(idParam, request.params);
    const b = parse(Change, request.body);
    const r = await adminCancelPremium(me.id, { userId: id, reason: b.reason, opKey: b.opKey, foundBy: b.foundBy });
    return { result: r, user: await premiumUserCard(id) };
  });
}
