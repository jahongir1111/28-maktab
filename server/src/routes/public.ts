import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { aiEnabled } from '@m28/core/ai/provider.js';
import { botUsernames } from '@m28/core/services/bots.js';
import { parse } from '@m28/core/lib/validate.js';
import { getSchoolProfile, publicNews } from '@m28/core/services/school.js';
import { getLanguageSettings } from '@m28/core/services/languages.js';
import { listPlans } from '@m28/core/services/subscriptions.js';
import { manualPaymentSettings } from '@m28/core/services/payment-requests.js';
import { publicCertificate } from '@m28/core/services/certificates.js';
import { qrSvg } from '@m28/core/lib/qr.js';
import { env } from '../config.js';

/** Endpoints for the public website — no authentication, only data meant to be public. */
export async function publicRoutes(app: FastifyInstance) {
  app.get('/api/public/info', async (_request, reply) => {
    const usernames = await botUsernames();
    reply.header('cache-control', 'public, max-age=60');
    return {
      school: await getSchoolProfile(),
      // Only the bots families and teachers use; the admin bot is not advertised publicly.
      bots: { student: usernames.student ?? null, parent: usernames.parent ?? null, teacher: usernames.teacher ?? null },
      features: { ai: aiEnabled() },
      // The interface languages this school offers (the language picker on the public pages).
      languages: (await getLanguageSettings()).enabled,
    };
  });

  /**
   * Certificate verification (the QR code on a shared certificate): only what proves it — number,
   * title, issuer, dates and a short name; never the file, the class or anything else about the pupil.
   */
  const code = z.object({ code: z.string().trim().min(16).max(40) });
  app.get('/api/public/certificates/:code', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { code: c } = parse(code, request.params);
    reply.header('cache-control', 'no-store');
    const { school, ...certificate } = await publicCertificate(c);
    return { certificate, school };
  });
  app.get('/api/public/certificates/:code/qr.svg', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { code: c } = parse(code, request.params);
    await publicCertificate(c); // a QR code only for a shared, verified certificate
    return reply
      .type('image/svg+xml')
      .header('cache-control', 'no-store')
      .send(qrSvg(`${env.PUBLIC_ORIGIN.replace(/\/+$/, '')}/verify/${c}`));
  });

  /** Premium tariffs for the public pricing page (prices are public; nothing about who paid). */
  app.get('/api/public/plans', async (_request, reply) => {
    reply.header('cache-control', 'public, max-age=60');
    const card = await manualPaymentSettings();
    // Bought only in the Premium bot by card transfer, approved by the school's administrator.
    return { items: await listPlans(), purchase: { via: 'premium_bot', cardPaymentsOn: card.enabled } };
  });

  app.get('/api/public/news', async (request, reply) => {
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(24).default(6) }), request.query);
    reply.header('cache-control', 'public, max-age=60');
    return { items: await publicNews(q.limit) };
  });
}
