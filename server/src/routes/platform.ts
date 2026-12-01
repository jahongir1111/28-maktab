import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { schoolApplicationStatusEnum } from '@m28/core/db/schema.js';
import { idParam, paging, parse } from '@m28/core/lib/validate.js';
import { aiOverview } from '@m28/core/services/ai-monitor.js';
import { backupStatus } from '@m28/core/services/backup.js';
import { readBotStatus } from '@m28/core/services/bots.js';
import { serviceHealth } from '@m28/core/services/health.js';
import { healthSnapshot, listErrors, resolveError } from '@m28/core/services/monitoring.js';
import * as platform from '@m28/core/services/platform.js';
import { getSiteCredit, saveSiteCredit } from '@m28/core/services/site-credit.js';
import { activateSchool, getSchool, listSchools, rejectSchool, resumeSchool, suspendSchool } from '@m28/core/services/schools.js';
import { jobsStatus } from '@m28/core/services/reminders.js';
import { requireRole } from '../auth/session.js';
import { audit } from '@m28/core/services/audit.js';
import { db, tenantIsolation } from '@m28/core/db/index.js';

/**
 * The platform owner's API (SUPER_ADMIN): platform totals, school applications, security, errors and
 * service health — never a school's private records. Plus the public school application form.
 */
export async function platformRoutes(app: FastifyInstance) {
  // A school asking to join (public, rate limited, a hidden field catches simple bots).
  app.post('/api/public/school-applications', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (request, reply) => {
    const body = parse(
      z.object({
        schoolName: z.string().max(200),
        region: z.string().max(100),
        district: z.string().max(100).nullable().optional(),
        address: z.string().max(300).nullable().optional(),
        contactName: z.string().max(120),
        contactPhone: z.string().max(30),
        contactEmail: z.string().max(160).nullable().optional(),
        studentsCount: z.number().int().min(1).max(20000).nullable().optional(),
        message: z.string().max(1000).nullable().optional(),
        website: z.string().max(0).optional(),
      }),
      request.body,
    );
    const { website: _honeypot, ...input } = body;
    reply.code(201);
    return await platform.createSchoolApplication(input);
  });

  // «Sayt yaratuvchisi» — who made the platform, at the bottom of every public page (only the owner sets it).
  app.get('/api/platform/credit', async (request) => {
    requireRole(request, 'super_admin');
    return getSiteCredit();
  });
  app.put('/api/platform/credit', async (request) => {
    const me = requireRole(request, 'super_admin');
    const opt = z.string().trim().max(200).nullable().optional();
    const body = parse(z.object({ enabled: z.boolean(), name: z.string().max(120), telegram: opt, instagram: opt, phone: opt, website: opt }), request.body);
    return saveSiteCredit(me.id, body);
  });

  app.get('/api/platform/overview', async (request) => {
    requireRole(request, 'super_admin');
    return platform.platformOverview();
  });

  app.get('/api/platform/applications', async (request) => {
    requireRole(request, 'super_admin');
    const q = parse(paging.extend({ status: z.enum(schoolApplicationStatusEnum.enumValues).optional() }), request.query);
    return platform.listSchoolApplications(q);
  });
  app.get('/api/platform/applications/:id', async (request) => {
    requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    return { item: await platform.getSchoolApplication(id) };
  });
  app.post('/api/platform/applications/:id/review', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ status: z.enum(['under_review', 'approved', 'rejected']), note: z.string().max(1000).nullable().optional() }), request.body);
    return { item: await platform.reviewSchoolApplication(me.id, id, body.status, body.note) };
  });

  // Schools (docs/MULTI_SCHOOL.md): status and totals only; activation, suspension, resumption.
  app.get('/api/platform/schools', async (request) => {
    requireRole(request, 'super_admin');
    return { items: await listSchools() };
  });
  app.get('/api/platform/schools/:id', async (request) => {
    requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    return { item: await getSchool(id) };
  });
  app.post('/api/platform/schools/:id/activate', { config: { rateLimit: { max: 20, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ adminFullName: z.string().max(120), adminLogin: z.string().max(60).nullable().optional() }), request.body);
    // The temporary password is in this answer only: never cached by the browser or a proxy.
    reply.header('cache-control', 'no-store');
    return await activateSchool(me.id, id, body);
  });
  app.post('/api/platform/schools/:id/suspend', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ reason: z.string().max(500) }), request.body);
    return { item: await suspendSchool(me.id, id, body.reason) };
  });
  app.post('/api/platform/schools/:id/resume', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    return { item: await resumeSchool(me.id, id) };
  });
  app.post('/api/platform/schools/:id/reject', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ reason: z.string().max(500) }), request.body);
    return { item: await rejectSchool(me.id, id, body.reason) };
  });

  app.get('/api/platform/security', async (request) => {
    requireRole(request, 'super_admin');
    return platform.securityOverview();
  });

  app.get('/api/platform/errors', async (request) => {
    requireRole(request, 'super_admin');
    return { items: await listErrors({ limit: 100 }) };
  });
  app.post('/api/platform/errors/:id/resolve', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    await resolveError(id);
    await audit(db, me.id, 'platform.error_resolved', 'error_event', id);
    return { ok: true };
  });

  /** Service health for the owner: states and times only — no keys, tokens or addresses. */
  app.get('/api/platform/health', async (request) => {
    requireRole(request, 'super_admin');
    const [health, snapshot, ai, bots, backups, isolation] = await Promise.all([serviceHealth(), healthSnapshot(), aiOverview(), readBotStatus(), backupStatus(), tenantIsolation()]);
    return {
      health,
      // How schools are kept apart: 'rls' (by the database) or 'single-school' (docs/MULTI_SCHOOL.md).
      tenant: { isolation },
      server: snapshot,
      jobs: jobsStatus(),
      ai: {
        enabled: ai.enabled,
        providers: ai.providers.map((p) => ({
          name: p.name,
          label: p.label,
          enabled: p.enabled,
          configured: p.configured,
          role: p.role,
          model: p.model,
          status: p.status ? { lastOkAt: p.status.lastOkAt, lastErrorAt: p.status.lastErrorAt, lastErrorKind: p.status.lastErrorKind, lastErrorHint: p.status.lastErrorHint } : null,
          today: p.today,
        })),
      },
      bots: bots.map((b) => ({ role: b.role, configured: b.configured, state: b.state, mode: b.mode, username: b.username, lastSeenAt: b.lastSeenAt })),
      backups: {
        lastBackup: backups.lastBackup ? { status: backups.lastBackup.status, finishedAt: backups.lastBackup.finishedAt } : null,
        lastRestoreTest: backups.lastRestoreTest ? { status: backups.lastRestoreTest.status, finishedAt: backups.lastRestoreTest.finishedAt } : null,
        tools: { pgDump: backups.tools.pgDump, pgRestore: backups.tools.pgRestore },
      },
    };
  });
}
