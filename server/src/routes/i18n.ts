import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parse } from '@m28/core/lib/validate.js';
import * as tr from '@m28/core/services/translations.js';
import { requireRole } from '../auth/session.js';

/**
 * Interface languages and translations (services/translations.ts).
 * Public: the language catalog with how much of each language is translated, and one language's texts (the
 * website, the app and the bots show the interface with them). Texts are not secret: they are the interface.
 * The platform owner («Tarjimalar»): every text with its translation, editing, «tekshirildi» marks, filling the
 * missing ones with the platform's AI (marked «avtomatik») and exporting a package to put into the code.
 */
const TAG = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$/;
const tagParam = z.object({ tag: z.string().regex(TAG, 'Noto‘g‘ri til kodi') });
const keyParam = tagParam.extend({ key: z.string().regex(/^[0-9a-z]{1,12}$/, 'Noto‘g‘ri kalit') });

export async function i18nRoutes(app: FastifyInstance) {
  app.get('/api/i18n/catalog', async (request, reply) => {
    const { tags } = parse(z.object({ tags: z.string().max(1200).optional() }), request.query);
    const wanted = tags ? new Set(tags.split(',').filter(Boolean)) : null;
    const all = await tr.languageCatalog();
    reply.header('cache-control', 'public, max-age=120');
    return { languages: wanted ? all.filter((l) => wanted.has(l.tag)) : all };
  });

  app.get('/api/i18n/messages/:tag', async (request, reply) => {
    const { tag } = parse(tagParam, request.params);
    const data = await tr.messagesFor(tag);
    const etag = `"${data.version}"`;
    reply.header('etag', etag).header('cache-control', 'public, max-age=60');
    if (request.headers['if-none-match'] === etag) return reply.code(304).send();
    return data;
  });

  // ---- the platform owner
  const owner = (request: Parameters<typeof requireRole>[0]) => requireRole(request, 'super_admin');

  app.get('/api/platform/translations', async (request) => {
    owner(request);
    const all = await tr.languageCatalog();
    // Languages with translations of their own (en-GB, which only inherits English, is not listed).
    const own = new Set(await tr.translatedLocales());
    return { languages: all.filter((l) => own.has(l.tag) || l.status === 'source'), total: all[0]?.total ?? 0 };
  });

  app.get('/api/platform/translations/:tag', async (request) => {
    owner(request);
    const { tag } = parse(tagParam, request.params);
    const q = parse(
      z.object({
        filter: z.enum(['all', 'missing', 'auto', 'reviewed']).optional(),
        q: z.string().max(100).optional(),
        area: z.enum(['web', 'mobile', 'bot', 'server', 'shared']).optional(),
        offset: z.coerce.number().int().min(0).max(100_000).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      }),
      request.query,
    );
    return tr.translationRows(tag, q);
  });

  app.put('/api/platform/translations/:tag/:key', { config: { rateLimit: { max: 600, timeWindow: '1 hour' } } }, async (request) => {
    const me = owner(request);
    const { tag, key } = parse(keyParam, request.params);
    const body = parse(z.object({ text: z.string().min(1, 'Tarjima bo‘sh').max(2000), status: z.enum(['auto', 'reviewed']) }), request.body);
    return tr.saveTranslation(me, tag, key, body);
  });

  app.delete('/api/platform/translations/:tag/:key', async (request) => {
    const me = owner(request);
    const { tag, key } = parse(keyParam, request.params);
    await tr.clearTranslation(me, tag, key);
    return { ok: true };
  });

  app.post('/api/platform/translations/:tag/ai', { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } }, async (request) => {
    const me = owner(request);
    const { tag } = parse(tagParam, request.params);
    const { limit } = parse(z.object({ limit: z.number().int().min(1).max(40).optional() }), request.body ?? {});
    return tr.aiTranslate(me, tag, limit);
  });

  app.get('/api/platform/translations/:tag/export', async (request, reply) => {
    owner(request);
    const { tag } = parse(tagParam, request.params);
    const pack = await tr.exportPack(tag);
    reply.header('content-type', 'application/json; charset=utf-8').header('content-disposition', `attachment; filename="${tag}.json"`);
    return `${JSON.stringify(pack, null, 1)}\n`;
  });
}
