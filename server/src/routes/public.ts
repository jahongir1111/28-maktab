import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { aiEnabled } from '@m28/core/ai/provider.js';
import { botUsernames } from '@m28/core/services/bots.js';
import { parse } from '@m28/core/lib/validate.js';
import { getSchoolProfile, publicNews } from '@m28/core/services/school.js';
import { getLanguageSettings } from '@m28/core/services/languages.js';
import { platformBrand, platformLogoFile, schoolLogoFile } from '@m28/core/services/branding.js';
import { inPublicSchool } from '@m28/core/db/tenant.js';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { listPlans } from '@m28/core/services/subscriptions.js';
import { manualPaymentSettings } from '@m28/core/services/payment-requests.js';
import { publicCertificate } from '@m28/core/services/certificates.js';
import { qrSvg } from '@m28/core/lib/qr.js';
import { env } from '../config.js';
import { publicCredit } from '@m28/core/services/site-credit.js';
import { publicAndroidRelease } from '@m28/core/services/app-release.js';

/** Endpoints for the public website — no authentication, only data meant to be public. */
export async function publicRoutes(app: FastifyInstance) {
  app.get('/api/public/info', async (request, reply) => {
    const usernames = await botUsernames();
    const viewer = request.user;
    const ownSchool = viewer && viewer.role !== 'super_admin' && viewer.schoolId ? viewer.schoolId : null;
    // A signed-in person gets their own school's identity: never kept by a shared cache, and never reused for
    // another cookie (the same address answers visitors with the platform's). Visitors may keep it, but ask
    // again every time (a cheap 304 while nothing changed) — a new name or logo shows on the next page load.
    reply.header('cache-control', viewer ? 'private, no-store' : 'public, no-cache');
    reply.header('vary', 'Cookie, Authorization');
    // Signed in as the platform owner (platform mode): the platform's own school, whose site this is.
    const [platform, { school, languages }, android] = await Promise.all([
      platformBrand(),
      inPublicSchool(async () => ({ school: await getSchoolProfile(), languages: (await getLanguageSettings()).enabled })),
      publicAndroidRelease(),
    ]);
    const body = {
      // Visitors (and the platform owner): the main site — the platform's name and logo («28-Global Maktab»,
      // changed only by the platform owner) with its own school's contacts. A school's user: their school.
      school: ownSchool ? school : { ...school, name: platform.name, logoUrl: platform.logoUrl },
      platform,
      // Only the bots families and teachers use; the admin bot is not advertised publicly.
      bots: { student: usernames.student ?? null, parent: usernames.parent ?? null, teacher: usernames.teacher ?? null },
      features: { ai: aiEnabled() },
      // The interface languages this school offers (the language picker on the public pages).
      languages,
      // «Sayt yaratuvchisi» — set by the platform owner, shown on every school's public pages.
      credit: await publicCredit(),
      // The home page's «Android» card: the APK on this server, or null — asked here, not by a request answering 404.
      apps: { android },
    };
    if (viewer) return body;
    const etag = `"info-${createHash('sha1').update(JSON.stringify(body)).digest('base64url')}"`;
    reply.header('etag', etag);
    if (request.headers['if-none-match'] === etag) return reply.code(304).send();
    return body;
  });

  async function sendLogo(request: FastifyRequest, reply: FastifyReply, file: { path: string; mime: string; updatedAt: Date } | null) {
    if (!file) return reply.code(404).send({ error: { code: 'no_logo', message: 'Logotip yuklanmagan — standart 3D logotip ko‘rsatiladi' } });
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
  }
  /** The main site's logo (set only by the platform owner); 404 — the built-in 3D crest. */
  app.get('/api/public/platform-logo', async (request, reply) => sendLogo(request, reply, await platformLogoFile()));
  /** A school's own logo (set by its administration), at an address of its own — any cache keeps schools apart. */
  app.get('/api/public/schools/:id/logo', async (request, reply) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), request.params);
    return sendLogo(request, reply, await schoolLogoFile(id));
  });
  /** Older app versions' address: the signed-in person's school logo, otherwise the platform's. */
  app.get('/api/public/logo', async (request, reply) => {
    const viewer = request.user;
    const file = viewer && viewer.role !== 'super_admin' && viewer.schoolId ? await schoolLogoFile(viewer.schoolId) : await platformLogoFile();
    reply.header('vary', 'Cookie, Authorization');
    return sendLogo(request, reply, file);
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

  /**
   * Public data of the site's school (inPublicSchool): visitors and the platform owner — whose requests run in
   * platform mode, where school settings have no school and unfiltered reads would list every school's rows —
   * get the platform's own school; a school's user gets their school. So the answer depends on the cookie:
   * a shared cache may keep only the visitors' one.
   */
  function publicSchoolCache(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', request.user ? 'private, no-store' : 'public, max-age=60');
    reply.header('vary', 'Cookie, Authorization');
  }

  /** Premium tariffs for the public pricing page (prices are public; nothing about who paid). */
  app.get('/api/public/plans', async (request, reply) => {
    publicSchoolCache(request, reply);
    return inPublicSchool(async () => {
      const card = await manualPaymentSettings();
      // Bought only in the Premium bot by card transfer, approved by the school's administrator.
      return { items: await listPlans(), purchase: { via: 'premium_bot', cardPaymentsOn: card.enabled } };
    });
  });

  app.get('/api/public/news', async (request, reply) => {
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(24).default(6) }), request.query);
    publicSchoolCache(request, reply);
    return { items: await inPublicSchool(() => publicNews(q.limit)) };
  });
}
