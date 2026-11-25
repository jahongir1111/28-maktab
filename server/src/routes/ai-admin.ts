import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../auth/session.js';
import { AI_PROVIDERS } from '@m28/core/lib/env-files.js';
import { idParam, parse, uuid } from '@m28/core/lib/validate.js';
import { aiOverview, checkAiProvider, saveAiSettings } from '@m28/core/services/ai-monitor.js';
import { deletePanelKey, panelKeyInfo, savePanelKey } from '@m28/core/services/ai-keys.js';
import { AI_ROLES, aiTrialReport, decideAi, getAiPolicy, grantAi, listAiGrants, revokeAi, saveAiPolicy, trialPeople } from '@m28/core/services/ai-policy.js';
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
        /** USD per million tokens — the administrator's own figures, only for the cost estimate. */
        priceIn: z.number().min(0).max(1000).nullable().optional(),
        priceOut: z.number().min(0).max(1000).nullable().optional(),
      }),
    )
    .min(1)
    .max(AI_PROVIDERS.length),
  /** «Yes, this paid service may be used» — required when a paid provider is switched on. */
  paidConfirmed: z.boolean().optional(),
});
const roleRule = z.object({ allowed: z.boolean(), dailyLimit: z.number().int().min(1).max(1000) });
const PolicyBody = z.object({
  enabled: z.boolean(),
  roles: z.object(Object.fromEntries(AI_ROLES.map((r) => [r, roleRule])) as Record<(typeof AI_ROLES)[number], typeof roleRule>),
  trialStartsAt: z.string().datetime({ offset: true }).nullable(),
  trialEndsAt: z.string().datetime({ offset: true }).nullable(),
  trialUserIds: z.array(uuid).max(500),
  studentPriceTiyin: z.number().int().min(0).max(100_000_000).nullable(),
  newTrial: z.boolean().optional(),
});

/**
 * AI settings for administrators: providers (masked key status — never the key), the order and
 * fallbacks, models, real connection checks, usage and recent errors.
 */
export async function aiAdminRoutes(app: FastifyInstance) {
  app.get('/api/admin/ai', async (request) => {
    const me = requireRole(request, 'admin');
    return { ...(await aiOverview()), keys: canManage(me) ? await panelKeyInfo() : null, canManage: canManage(me) };
  });

  app.put('/api/admin/ai/settings', async (request) => {
    const me = requireRole(request, 'admin');
    mayManage(me);
    const body = parse(SettingsBody, request.body);
    await saveAiSettings(
      me.id,
      body.providers.map((p) => ({ name: p.name, enabled: p.enabled, model: p.model ?? null, priceIn: p.priceIn ?? null, priceOut: p.priceOut ?? null })),
      body.paidConfirmed === true,
    );
    return { ...(await aiOverview()), keys: await panelKeyInfo(), canManage: true };
  });

  // ---- keys entered in the panel (sealed in the database; never sent back — only «…ab12»)
  // A new key is tried at once with one tiny real question; a key the provider rejects is not kept.
  app.put('/api/admin/ai/keys/:provider', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'admin');
    mayManage(me);
    const { provider: name } = parse(z.object({ provider }), request.params);
    const body = parse(z.object({ key: z.string().trim().min(10).max(400) }), request.body);
    const before = await panelKeyInfo();
    const saved = await savePanelKey(me.id, name, body.key);
    const check = await checkAiProvider(name, me.id);
    if (!check.ok && check.kind === 'auth') {
      // The provider said the key is wrong: forget it (the previous panel key, if any, has to be entered again).
      await deletePanelKey(me.id, name);
      return { saved: false, hint: saved.hint, check, previousRemoved: before[name].source === 'panel', ...(await aiOverview()), keys: await panelKeyInfo(), canManage: true };
    }
    return { saved: true, hint: saved.hint, check, ...(await aiOverview()), keys: await panelKeyInfo(), canManage: true };
  });
  app.delete('/api/admin/ai/keys/:provider', async (request) => {
    const me = requireRole(request, 'admin');
    mayManage(me);
    const { provider: name } = parse(z.object({ provider }), request.params);
    await deletePanelKey(me.id, name);
    return { ...(await aiOverview()), keys: await panelKeyInfo(), canManage: true };
  });

  // ---- this school's rules, the trial, its report and the decision (every school's own administration)
  const policyView = async (policy?: Awaited<ReturnType<typeof getAiPolicy>>) => {
    const p = policy ?? (await getAiPolicy());
    return { policy: p, people: await trialPeople(p.trialUserIds), report: await aiTrialReport(), grants: await listAiGrants() };
  };
  app.get('/api/admin/ai/policy', async (request) => {
    requireRole(request, 'admin');
    return policyView();
  });
  app.put('/api/admin/ai/policy', async (request) => {
    const me = requireRole(request, 'admin');
    const body = parse(PolicyBody, request.body);
    return policyView(await saveAiPolicy(me.id, body));
  });
  // Decision A («all») or B («premium_students») — after the trial, with the administrator's explicit «yes».
  app.post('/api/admin/ai/policy/decision', async (request) => {
    const me = requireRole(request, 'admin');
    const body = parse(z.object({ decision: z.enum(['all', 'premium_students']), confirm: z.literal(true) }), request.body);
    return policyView(await decideAi(me.id, body.decision));
  });
  app.post('/api/admin/ai/grants', async (request) => {
    const me = requireRole(request, 'admin');
    const body = parse(z.object({ userId: uuid, months: z.number().int().min(1).max(12) }), request.body);
    await grantAi(me.id, body.userId, body.months);
    return { grants: await listAiGrants() };
  });
  app.delete('/api/admin/ai/grants/:id', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    await revokeAi(me.id, id);
    return { grants: await listAiGrants() };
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
