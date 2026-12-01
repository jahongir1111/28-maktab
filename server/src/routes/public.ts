import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { aiEnabled } from '@m28/core/ai/provider.js';
import { botUsernames } from '@m28/core/services/bots.js';
import { parse } from '@m28/core/lib/validate.js';
import { getSchoolProfile, publicNews } from '@m28/core/services/school.js';
import { getLanguageSettings } from '@m28/core/services/languages.js';
import { schoolLogoFile } from '@m28/core/services/branding.js';
import { inPublicSchool } from '@m28/core/db/tenant.js';
import { readFile } from 'node:fs/promises';
import { listPlans } from '@m28/core/services/subscriptions.js';
import { manualPaymentSettings } from '@m28/core/services/payment-requests.js';
import { publicCertificate } from '@m28/core/services/certificates.js';
import { qrSvg } from '@m28/core/lib/qr.js';
import { env } from '../config.js';
import { publicCredit } from '@m28/core/services/site-credit.js';

/** Endpoints for the public website — no authentication, only data meant to be public. */
export async function publicRoutes(app: FastifyInstance) {
  app.get('/api/public/info', async (_request, reply) => {
    const usernames = await botUsernames();
    reply.header('cache-control', 'public, max-age=60');
    // Signed in as the platform owner (platform mode): the platform's own school, whose site this is.
    const { school, languages } = await inPublicSchool(async () => ({ school: await getSchoolProfile(), languages: (await getLanguageSettings()).enabled }));
    return {
      school,
      // Only the bots families and teachers use; the admin bot is not advertised publicly.
      bots: { student: usernames.student ?? null, parent: usernames.parent ?? null, teacher: usernames.teacher ?? null },
      features: { ai: aiEnabled() },
      // The interface languages this school offers (the language picker on the public pages).
      languages,
      // «Sayt yaratuvchisi» — set by the platform owner, shown on every school's public pages.
      credit: await publicCredit(),
    };
  });

  /** The school's own logo (set by its administrator); 404 — the site shows the built-in 3D crest. */
  app.get('/api/public/logo', async (request, reply) => {
    const file = await inPublicSchool(() => schoolLogoFile());
    if (!file) return reply.code(404).send({ error: { code: 'no_logo', message: 'Maktab o‘z logotipini yuklamagan' } });
    const etag = `"logo-${file.updatedAt.getTime()}"`;
    if (request.headers['if-none-match'] === etag) return reply.code(304).send();
    const body = await readFile(file.path);
    return (
      reply
        .header('content-type', file.mime)
        .header('etag', etag)
        // A new logo has a new address (?v=…); the same address may be kept a day.
        .header('cache-control', (request.query as { v?: string })?.v ? 'public, max-age=86400' : 'public, max-age=60')
        .header('content-security-policy', "default-src 'none'; sandbox")
        .send(body)
    );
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
