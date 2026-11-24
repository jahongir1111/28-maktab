import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../auth/session.js';
import { AI_PROVIDERS } from '@m28/core/lib/env-files.js';
import { parse } from '@m28/core/lib/validate.js';
import { aiOverview, checkAiProvider, saveAiSettings } from '@m28/core/services/ai-monitor.js';
import { aiKey } from '@m28/core/config.js';
import { DEFAULT_SCHOOL_ID } from '@m28/core/db/schema.js';
import { forbidden } from '@m28/core/lib/errors.js';
import type { SessionUser } from '@m28/core/services/access.js';

/**
 * The providers, their order and the connection checks are shared by every school (the keys are the
 * platform's): changed only by 28-Global maktabs administration, the platform's own school — another school's
 * administrator sees the state and their own school's usage (docs/MULTI_SCHOOL.md).
 */
const canManage = (me: SessionUser) => me.schoolId === DEFAULT_SCHOOL_ID;
const mayManage = (me: SessionUser) => {
  if (!canManage(me)) throw forbidden('AI xizmatlari butun platforma uchun umumiy — ularni platforma (28-Global maktab ma’muriyati) sozlaydi');
};

const provider = z.enum(AI_PROVIDERS);
const SettingsBody = z.object({
  providers: z
    .array(
      z.object({
        name: provider,
        enabled: z.boolean(),
        model: z.string().trim().max(100).nullable().optional(),
      }),
    )
    .min(1)
    .max(AI_PROVIDERS.length),
});

/**
 * AI settings for administrators: providers (masked key status — never the key), the order and
 * fallbacks, models, real connection checks, usage and recent errors.
 */
export async function aiAdminRoutes(app: FastifyInstance) {
  app.get('/api/admin/ai', async (request) => {
    const me = requireRole(request, 'admin');
    return { ...(await aiOverview()), canManage: canManage(me) };
  });

  app.put('/api/admin/ai/settings', async (request) => {
    const me = requireRole(request, 'admin');
    mayManage(me);
    const body = parse(SettingsBody, request.body);
    await saveAiSettings(
      me.id,
      body.providers.map((p) => ({ name: p.name, enabled: p.enabled, model: p.model ?? null })),
    );
    return { ...(await aiOverview()), canManage: true };
  });

  // Each check costs a few tokens: a handful per minute is plenty.
  app.post('/api/admin/ai/check', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireRole(request, 'admin');
    mayManage(me);
    const body = parse(z.object({ provider: provider.optional() }), request.body ?? {});
    const names = body.provider ? [body.provider] : AI_PROVIDERS.filter((p) => aiKey(p));
    const results = await Promise.all(names.map((name) => checkAiProvider(name, me.id)));
    return { results };
  });
}
