import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { idParam, parse } from '@m28/core/lib/validate.js';
import { db } from '@m28/core/db/index.js';
import { AppError } from '@m28/core/lib/errors.js';
import { audit } from '@m28/core/services/audit.js';
import { backupAndVerify, backupStatus } from '@m28/core/services/backup.js';
import { authHealth, healthSnapshot, listErrors, recordError, resolveError } from '@m28/core/services/monitoring.js';
import { jobsStatus } from '@m28/core/services/reminders.js';
import { requireRole } from '../auth/session.js';
import { pageMetrics, requestMetrics } from '../metrics.js';
import { aiWorkerStatus } from '../ai-worker.js';
import { hub } from '../realtime.js';

/** Error monitoring: the website and the app report their own errors; the director sees all. */
export async function monitoringRoutes(app: FastifyInstance) {
  app.post('/api/client-errors', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } }, bodyLimit: 16 * 1024 }, async (request, reply) => {
    const body = parse(
      z.object({
        source: z.enum(['web', 'mobile']),
        message: z.string().trim().min(1).max(1000),
        stack: z.string().max(4000).nullable().optional(),
        url: z.string().max(500).nullable().optional(),
      }),
      request.body,
    );
    // A signed-out visitor's report is kept but believed least: no alert to the owner, new kinds capped per hour.
    await recordError(body.source, { name: '', message: body.message, stack: body.stack ?? undefined }, { path: body.url ? safePath(body.url) : null, anonymous: !request.user });
    return reply.code(204).send();
  });

  // Page load times from people's browsers (lib/vitals.js): numbers and a path pattern only. Signed-out visitors
  // count too (the home page matters most), so the values are bounded and the paths capped (metrics.ts).
  app.post('/api/client-metrics', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, bodyLimit: 2 * 1024 }, async (request, reply) => {
    const ms = z.number().min(0).max(120_000);
    const body = parse(z.object({ path: z.string().trim().min(1).max(120), lcp: ms, load: ms, ttfb: ms }), request.body);
    const path = pagePattern(body.path);
    if (path) pageMetrics.record(path, body.lcp, body.load, body.ttfb);
    return reply.code(204).send();
  });

  app.get('/api/admin/monitoring', async (request) => {
    requireRole(request, 'admin');
    const [health, errors, auth] = await Promise.all([healthSnapshot(), listErrors({ limit: 100 }), authHealth()]);
    return {
      ...health,
      auth,
      // Background work of this server process: each job's last run and result, and the queue of the bot's «Ziyo» questions.
      jobs: jobsStatus(),
      aiWorker: aiWorkerStatus(),
      realtime: hub.stats(),
      requests: requestMetrics.snapshot(),
      recentErrors: errors,
    };
  });

  // ---- Backups: state, list and «take one now» (the file itself is never sent over the web) ----
  app.get('/api/admin/backups', async (request) => {
    requireRole(request, 'admin');
    return backupStatus();
  });

  app.post('/api/admin/backups', { config: { rateLimit: { max: 6, timeWindow: '1 hour' } } }, async (request, reply) => {
    const me = requireRole(request, 'admin');
    const status = await backupStatus();
    if (!status.tools.pgDump || !status.tools.pgRestore) {
      throw new AppError(503, 'backup_tools_missing', 'Serverda pg_dump / pg_restore topilmadi: PostgreSQL mijoz dasturlarini o‘rnating yoki PG_BIN_DIR ni sozlang.');
    }
    if (status.running) throw new AppError(409, 'backup_running', 'Zaxira nusxa olinmoqda yoki tekshirilmoqda — tugashini kuting.');
    await audit(db, me.id, 'backup.manual', 'backup', null);
    // Runs in the background; the page follows it through GET /api/admin/backups.
    void backupAndVerify('manual', me.id).catch((e: unknown) => {
      if (!(e instanceof AppError && e.code === 'backup_running')) void recordError('server', e, { path: 'POST /api/admin/backups' });
    });
    return reply.code(202).send({ started: true });
  });

  app.post('/api/admin/monitoring/errors/:id/resolve', async (request) => {
    requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    await resolveError(id);
    return { ok: true };
  });
}

/** Only the page path (no query string, no host): it may hold ids, never what was typed. */
function safePath(url: string): string {
  try {
    return new URL(url, 'http://x').pathname;
  } catch {
    return url.split('?')[0]?.slice(0, 200) ?? '';
  }
}

/** A page path as a pattern: ids, numbers and tokens become «:id», query strings go; null for odd input. */
export function pagePattern(raw: string): string | null {
  const path = safePath(raw);
  if (!path.startsWith('/') || path.length > 120) return null;
  const parts = path
    .split('/')
    .slice(1, 6)
    .map((p) => (/^[0-9a-f-]{8,}$/i.test(p) || /^\d+$/.test(p) || p.length > 24 ? ':id' : p.replace(/[^a-z0-9._-]/gi, '')));
  return `/${parts.join('/')}`;
}
