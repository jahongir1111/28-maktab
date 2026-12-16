import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { manualPaymentSettings } from '@m28/core/services/payment-requests.js';
import { paymentProviderEnum, paymentStatusEnum } from '@m28/core/db/schema.js';
import { paging, parse } from '@m28/core/lib/validate.js';
import { checkSms, integrationsStatus } from '@m28/core/services/integrations.js';
import {
  adminPayments,
  adminSubscriptions,
  FREE_HISTORY_DAYS,
  listPlans,
  PREMIUM_HISTORY_MONTHS,
  PREMIUM_ROLES,
  startPremiumTrial,
  subscriptionOverview,
  TRIAL_DAYS,
  trialAvailable,
  updatePlan,
} from '@m28/core/services/subscriptions.js';
import { requireRole, requireUser } from '../auth/session.js';

/**
 * Premium subscription. Premium is bought only in the Premium bot (@super_adminuz_bot): a card
 * transfer, a receipt, and an administrator's approval (services/payment-requests.ts). There is no
 * payment gateway and nothing here lets anyone mark an order paid without that review.
 */
export async function paymentRoutes(app: FastifyInstance) {
  // ---- The person's own subscription ----
  app.get('/api/plans', async (request) => {
    const me = requireUser(request);
    return {
      items: await listPlans(),
      // Bought only in the Premium bot (@super_adminuz_bot) by card transfer, approved by an administrator.
      purchase: { via: 'premium_bot', cardPaymentsOn: (await manualPaymentSettings()).enabled },
      eligible: PREMIUM_ROLES.includes(me.role),
      history: { freeDays: FREE_HISTORY_DAYS, premiumMonths: PREMIUM_HISTORY_MONTHS },
    };
  });

  app.get('/api/me/subscription', async (request) => {
    const me = requireUser(request);
    return {
      ...(await subscriptionOverview(me.id)),
      eligible: PREMIUM_ROLES.includes(me.role),
      verified: me.verified,
      // The once-only free trial: never turns into a paid subscription by itself.
      trial: { available: await trialAvailable(me.id, me.role), days: TRIAL_DAYS },
    };
  });

  app.post('/api/me/premium/trial', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireUser(request);
    return { premium: await startPremiumTrial(me) };
  });

  // ---- The platform owner (SUPER_ADMIN): tariffs and every school's payments (platform mode) ----
  app.get('/api/platform/plans', async (request) => {
    requireRole(request, 'super_admin');
    return { items: await listPlans(false) };
  });

  app.patch('/api/platform/plans/:id', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(z.object({ id: z.string().trim().min(1).max(10) }), request.params);
    const body = parse(
      z
        .object({
          priceSom: z.number().int().optional(),
          isActive: z.boolean().optional(),
          title: z.string().max(60).optional(),
          months: z.number().int().optional(),
          features: z.array(z.string().max(200)).max(12).optional(),
        })
        .refine((b) => Object.values(b).some((v) => v !== undefined), 'O‘zgartirish yo‘q'),
      request.body,
    );
    return { plan: await updatePlan(me.id, id, body) };
  });

  app.get('/api/platform/payments', async (request) => {
    requireRole(request, 'super_admin');
    const q = parse(
      paging.extend({
        status: z.enum(paymentStatusEnum.enumValues).optional(),
        provider: z.enum(paymentProviderEnum.enumValues).optional(),
        q: z.string().trim().max(80).optional(),
      }),
      request.query,
    );
    return adminPayments({ ...q, q: q.q || undefined });
  });

  app.get('/api/platform/subscriptions', async (request) => {
    requireRole(request, 'super_admin');
    const q = parse(paging.extend({ active: z.enum(['true', 'false']).optional() }), request.query);
    return adminSubscriptions({ limit: q.limit, offset: q.offset, active: q.active === 'true' });
  });

  app.get('/api/platform/integrations', async (request) => {
    requireRole(request, 'super_admin');
    return integrationsStatus();
  });

  app.post('/api/platform/integrations/sms/check', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request) => {
    requireRole(request, 'super_admin');
    return checkSms();
  });
}
