import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { roleEnum, schoolApplicationStatusEnum, schoolStatusEnum } from '@m28/core/db/schema.js';
import { controlCenter, platformSearch } from '@m28/core/services/platform-insights.js';
import { acceptInvite, createInvite, inviteInfo, revokeInvite } from '@m28/core/services/school-invites.js';
import { cancelSchoolSubscription, expiringSchools, PLANS, setSchoolSubscription } from '@m28/core/services/school-subscriptions.js';
import { applyFix, diagnose, doctorAsk, errorHistory, explainCheck, FIX_KINDS, listFixes, proposeFix, rejectFix, retestFix, verifyFix, type DoctorRuntime } from '@m28/core/services/system-doctor.js';
import { pageMetrics, requestMetrics } from '../metrics.js';
import { listSignIns, signInSummary } from '@m28/core/services/platform-activity.js';
import { assistantAsk, assistantReport, draftReply, runAssistantAction } from '@m28/core/services/platform-assistant.js';
import { hub } from '../realtime.js';
import { clearPlatformLogo, LOGO_MAX_BYTES, platformBrand, setPlatformLogo, setPlatformName } from '@m28/core/services/branding.js';
import { badRequest } from '@m28/core/lib/errors.js';
import { readMultipart } from '../http/multipart.js';
import { idParam, paging, parse } from '@m28/core/lib/validate.js';
import { aiOverview } from '@m28/core/services/ai-monitor.js';
import { backupStatus } from '@m28/core/services/backup.js';
import { readBotStatus } from '@m28/core/services/bots.js';
import { serviceHealth } from '@m28/core/services/health.js';
import { healthSnapshot, listErrors, resolveError } from '@m28/core/services/monitoring.js';
import * as platform from '@m28/core/services/platform.js';
import { getSiteCredit, saveSiteCredit } from '@m28/core/services/site-credit.js';
import {
  activateSchool,
  archiveSchool,
  getSchool,
  listSchools,
  rejectSchool,
  resumeSchool,
  schoolDetail,
  setSchoolDirector,
  suspendSchool,
  unarchiveSchool,
  updateSchoolInfo,
} from '@m28/core/services/schools.js';
import { COPY_PARTS, createSchool, DEFAULT_COPY, prepareSchool } from '@m28/core/services/school-template.js';
import { jobsStatus } from '@m28/core/services/reminders.js';
import { requireRole } from '../auth/session.js';
import { audit } from '@m28/core/services/audit.js';
import { db, tenantIsolation } from '@m28/core/db/index.js';

/**
 * The platform owner's API (SUPER_ADMIN): platform totals, school applications, security, errors and
 * service health — never a school's private records. Plus the public school application form.
 */
const aiLimit = () => ({ config: { rateLimit: { max: 60, timeWindow: '1 hour' } } });

export async function platformRoutes(app: FastifyInstance) {
  // A school asking to join (public, rate limited, a hidden field catches simple bots).
  app.post('/api/public/school-applications', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (request, reply) => {
    const body = parse(
      z.object({
        schoolName: z.string().max(200),
        schoolNumber: z.string().max(20).nullable().optional(),
        country: z.string().max(60).nullable().optional(),
        // ISO 3166-1 alpha-2 from the form's list of every country (the phone numbers follow its calling code).
        countryCode: z
          .string()
          .regex(/^[A-Za-z]{2}$/)
          .nullable()
          .optional(),
        region: z.string().max(100),
        district: z.string().max(100).nullable().optional(),
        address: z.string().max(300).nullable().optional(),
        contactName: z.string().max(120),
        contactPhone: z.string().max(30),
        contactEmail: z.string().max(160).nullable().optional(),
        directorName: z.string().max(120).nullable().optional(),
        directorPhone: z.string().max(30).nullable().optional(),
        studentsCount: z.number().int().min(1).max(20000).nullable().optional(),
        teachersCount: z.number().int().min(1).max(2000).nullable().optional(),
        message: z.string().max(1000).nullable().optional(),
        website: z.string().max(0).optional(),
      }),
      request.body,
    );
    const { website: _honeypot, ...input } = body;
    reply.code(201);
    // The tracking token is in this answer only: never cached.
    reply.header('cache-control', 'no-store');
    return await platform.createSchoolApplication(input);
  });

  // The applicant's tracking page (/ariza/<token>): the state, the owner's question, the answer — by token only.
  const token = z.object({ token: z.string().min(20).max(80) });
  app.get('/api/public/applications/track/:token', { config: { rateLimit: { max: 60, timeWindow: '10 minutes' } } }, async (request, reply) => {
    const { token: t } = parse(token, request.params);
    reply.header('cache-control', 'no-store');
    return { item: await platform.trackApplication(t) };
  });
  app.post('/api/public/applications/track/:token/reply', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (request) => {
    const { token: t } = parse(token, request.params);
    const body = parse(z.object({ reply: z.string().max(2000) }), request.body);
    return { item: await platform.replyToApplication(t, body.reply) };
  });

  // The director's invite (/taklif/<token>): who it is for, and accepting it with one's own login and password.
  app.get('/api/public/invites/:token', { config: { rateLimit: { max: 60, timeWindow: '10 minutes' } } }, async (request, reply) => {
    const { token: t } = parse(token, request.params);
    reply.header('cache-control', 'no-store');
    return { item: await inviteInfo(t) };
  });
  app.post('/api/public/invites/:token/accept', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const { token: t } = parse(token, request.params);
    const body = parse(z.object({ login: z.string().max(40).nullable().optional(), password: z.string().max(128) }), request.body);
    reply.header('cache-control', 'no-store');
    return await acceptInvite(t, body);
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

  // The main site's name and logo («28-Global Maktab»): only the platform owner changes them — a school's
  // administration renames only its own school (PUT /api/admin/school), never this.
  app.get('/api/platform/branding', async (request, reply) => {
    requireRole(request, 'super_admin');
    reply.header('cache-control', 'no-store');
    return { brand: await platformBrand() };
  });
  app.put('/api/platform/branding', async (request) => {
    const me = requireRole(request, 'super_admin');
    const body = parse(z.object({ name: z.string().max(80) }), request.body);
    return { brand: await setPlatformName(me.id, body.name) };
  });
  app.post('/api/platform/branding/logo', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (request) => {
    const me = requireRole(request, 'super_admin');
    const { files } = await readMultipart(request, { maxFiles: 1, maxBytes: LOGO_MAX_BYTES });
    if (!files[0]) throw badRequest('Logotip fayli yuborilmadi', 'no_file');
    return { brand: await setPlatformLogo(me.id, files[0]) };
  });
  app.delete('/api/platform/branding/logo', async (request) => {
    const me = requireRole(request, 'super_admin');
    return { brand: await clearPlatformLogo(me.id) };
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
    const body = parse(z.object({ status: z.enum(['under_review', 'needs_info', 'approved', 'rejected']), note: z.string().max(1000).nullable().optional() }), request.body);
    return { item: await platform.reviewSchoolApplication(me.id, id, body.status, body.note) };
  });

  // Schools (docs/MULTI_SCHOOL.md): status and totals only; activation, suspension, resumption.
  app.get('/api/platform/schools', async (request) => {
    requireRole(request, 'super_admin');
    const q = parse(z.object({ q: z.string().max(80).optional(), status: z.enum(schoolStatusEnum.enumValues).optional() }), request.query);
    return { items: await listSchools({ q: q.q, status: q.status }) };
  });
  app.get('/api/platform/schools/:id/detail', async (request, reply) => {
    requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    reply.header('cache-control', 'no-store');
    return { item: await schoolDetail(id) };
  });
  app.patch('/api/platform/schools/:id', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const opt = (max: number) => z.string().max(max).nullable().optional();
    const body = parse(
      z.object({
        name: z.string().max(200).optional(),
        region: z.string().max(100).optional(),
        district: opt(100),
        address: opt(300),
        country: opt(60),
        schoolNumber: opt(20),
        contactName: opt(120),
        contactPhone: opt(30),
        contactEmail: opt(160),
        code: z.string().max(20).optional(),
      }),
      request.body,
    );
    return { item: await updateSchoolInfo(me.id, id, body) };
  });
  app.post('/api/platform/schools/:id/director', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ userId: z.string().uuid() }), request.body);
    return { item: await setSchoolDirector(me.id, id, body.userId) };
  });
  app.post('/api/platform/schools/:id/archive', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ confirmCode: z.string().max(20), reason: z.string().max(500) }), request.body);
    return { item: await archiveSchool(me.id, id, body) };
  });
  app.post('/api/platform/schools/:id/unarchive', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    return { item: await unarchiveSchool(me.id, id) };
  });
  // A one-time invite for the director (the link is in this answer only).
  app.post('/api/platform/schools/:id/invites', { config: { rateLimit: { max: 30, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const body = parse(
      z.object({
        fullName: z.string().max(120),
        phone: z.string().max(30).nullable().optional(),
        days: z.number().int().min(1).max(30).nullable().optional(),
        makeDirector: z.boolean().nullable().optional(),
        showToApplicant: z.boolean().nullable().optional(),
      }),
      request.body,
    );
    reply.header('cache-control', 'no-store');
    reply.code(201);
    return await createInvite(me.id, id, body);
  });
  app.post('/api/platform/invites/:id/revoke', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    return revokeInvite(me.id, id);
  });
  app.post('/api/platform/schools/:id/subscriptions', async (request, reply) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const body = parse(
      z.object({
        plan: z.enum(PLANS),
        months: z.number().int().min(1).max(36),
        start: z.enum(['now', 'after_current']).optional(),
        studentsLimit: z.number().int().min(1).max(100000).nullable().optional(),
        priceSom: z.number().min(0).max(10_000_000_000).nullable().optional(),
        paid: z.boolean().optional(),
        note: z.string().max(300).nullable().optional(),
      }),
      request.body,
    );
    reply.code(201);
    return { item: await setSchoolSubscription(me.id, id, body) };
  });
  app.post('/api/platform/subscriptions/:id/cancel', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    return cancelSchoolSubscription(me.id, id);
  });
  app.get('/api/platform/subscriptions/expiring', async (request) => {
    requireRole(request, 'super_admin');
    const q = parse(z.object({ days: z.coerce.number().int().min(1).max(90).default(14) }), request.query);
    return { items: await expiringSchools(q.days) };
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
  // «Maktab qo‘shish»: a school added directly, set up like an existing one (services/school-template.ts) and,
  // when the first administrator's name is given, activated at once — the temporary password only in this answer.
  const copyBody = {
    copyFrom: z.string().uuid().nullable().optional(),
    parts: z.array(z.enum(COPY_PARTS)).max(COPY_PARTS.length).optional(),
    activate: z
      .object({ adminFullName: z.string().max(120), adminLogin: z.string().max(60).nullable().optional() })
      .nullable()
      .optional(),
  };
  app.post('/api/platform/schools', { config: { rateLimit: { max: 30, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const me = requireRole(request, 'super_admin');
    const opt = (max: number) => z.string().max(max).nullable().optional();
    const body = parse(
      z.object({
        name: z.string().max(200),
        region: z.string().max(100),
        country: opt(60),
        schoolNumber: opt(20),
        district: opt(100),
        address: opt(300),
        contactName: opt(120),
        contactPhone: opt(30),
        contactEmail: opt(160),
        ...copyBody,
      }),
      request.body,
    );
    const { copyFrom, parts, activate, ...school } = body;
    const created = await createSchool(me.id, school);
    reply.header('cache-control', 'no-store');
    reply.code(201);
    return await prepareSchool(me.id, created.id, { copyFrom, parts: parts ?? DEFAULT_COPY, activate });
  });
  app.post('/api/platform/schools/:id/prepare', { config: { rateLimit: { max: 30, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const body = parse(z.object(copyBody), request.body);
    reply.header('cache-control', 'no-store');
    return await prepareSchool(me.id, id, body);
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

  // ---- Control centre: the dashboard's numbers, charts, activity and system log; the global search.
  const runtime = (): DoctorRuntime => ({ online: hub.presence().online, requests: requestMetrics.snapshot(), pages: pageMetrics.snapshot() });
  app.get('/api/platform/control-center', async (request, reply) => {
    requireRole(request, 'super_admin');
    reply.header('cache-control', 'no-store');
    const [data, snapshot] = await Promise.all([controlCenter(), healthSnapshot()]);
    const r = requestMetrics.snapshot();
    return {
      ...data,
      live: {
        online: hub.presence().online,
        server: { uptimeSec: snapshot.uptimeSec, memoryMb: snapshot.memoryMb, node: snapshot.node },
        database: snapshot.database,
        requests: { p50: r.p50, p95: r.p95, perMinute: r.perMinute, serverErrors: r.sinceStart.serverErrors, total: r.sinceStart.total },
      },
    };
  });
  app.get('/api/platform/search', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (request, reply) => {
    requireRole(request, 'super_admin');
    const q = parse(z.object({ q: z.string().max(60).default('') }), request.query);
    reply.header('cache-control', 'no-store');
    return platformSearch(q.q);
  });

  // ---- «AI System Doctor»: diagnostics (always), words from a free AI only, fixes from the catalog on the owner's press.
  app.get('/api/platform/doctor', async (request, reply) => {
    requireRole(request, 'super_admin');
    reply.header('cache-control', 'no-store');
    return diagnose(runtime());
  });
  app.post('/api/platform/doctor/ask', aiLimit(), async (request) => {
    const me = requireRole(request, 'super_admin');
    const body = parse(
      z.object({
        question: z.string().max(1000),
        history: z
          .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) }))
          .max(12)
          .optional(),
      }),
      request.body,
    );
    return doctorAsk(me.id, runtime(), body.question, body.history ?? []);
  });
  app.post('/api/platform/doctor/explain', aiLimit(), async (request) => {
    const me = requireRole(request, 'super_admin');
    const body = parse(z.object({ checkId: z.string().max(120) }), request.body);
    return explainCheck(me.id, runtime(), body.checkId);
  });
  app.get('/api/platform/doctor/errors', async (request) => {
    requireRole(request, 'super_admin');
    return { items: await errorHistory(80) };
  });
  app.get('/api/platform/doctor/fixes', async (request, reply) => {
    requireRole(request, 'super_admin');
    reply.header('cache-control', 'no-store');
    return { items: await listFixes(40) };
  });
  app.post('/api/platform/doctor/fixes', { config: { rateLimit: { max: 40, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const me = requireRole(request, 'super_admin');
    const body = parse(
      z.object({ kind: z.enum(FIX_KINDS as [string, ...string[]]), target: z.record(z.string(), z.unknown()).default({}), findingId: z.string().max(120).nullable().optional() }),
      request.body,
    );
    reply.code(201);
    return { item: await proposeFix(me.id, body.kind as (typeof FIX_KINDS)[number], body.target, body.findingId) };
  });
  app.post('/api/platform/doctor/fixes/:id/apply', { config: { rateLimit: { max: 20, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    const { fix, sessionIds } = await applyFix(me.id, id);
    // Closed sessions: their open pages and the app are signed out now, not at the next check.
    for (const sid of sessionIds) hub.closeSession(sid);
    return { item: fix };
  });
  app.post('/api/platform/doctor/fixes/:id/verify', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    return { item: await verifyFix(me.id, id) };
  });
  app.post('/api/platform/doctor/fixes/:id/retest', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    return { item: await retestFix(me.id, id) };
  });
  app.post('/api/platform/doctor/fixes/:id/reject', async (request) => {
    const me = requireRole(request, 'super_admin');
    const { id } = parse(idParam, request.params);
    return { item: await rejectFix(me.id, id) };
  });

  app.get('/api/platform/security', async (request) => {
    requireRole(request, 'super_admin');
    return platform.securityOverview();
  });

  // «AI yordamchi» (services/platform-assistant.ts): facts and rule findings always; words from a free AI only.
  const aiLimitConfig = { config: { rateLimit: { max: 40, timeWindow: '1 hour' } } };
  app.post('/api/platform/assistant/report', aiLimitConfig, async (request, reply) => {
    const me = requireRole(request, 'super_admin');
    reply.header('cache-control', 'no-store');
    return assistantReport(me.id, hub.presence().online);
  });
  app.post('/api/platform/assistant/ask', aiLimitConfig, async (request) => {
    const me = requireRole(request, 'super_admin');
    const body = parse(
      z.object({
        question: z.string().max(1000),
        history: z
          .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) }))
          .max(12)
          .optional(),
      }),
      request.body,
    );
    return assistantAsk(me.id, hub.presence().online, body.question, body.history ?? []);
  });
  app.post('/api/platform/assistant/draft', aiLimitConfig, async (request) => {
    const me = requireRole(request, 'super_admin');
    const body = parse(
      z.object({
        applicationId: z.string().uuid().nullable().optional(),
        message: z.string().max(3000).nullable().optional(),
        intent: z.enum(['approved', 'rejected', 'more_info', 'received']).nullable().optional(),
        note: z.string().max(600).nullable().optional(),
      }),
      request.body,
    );
    return draftReply(me.id, body);
  });
  // The only actions the assistant offers — each one pressed by the owner, never by the AI.
  app.post('/api/platform/assistant/action', { config: { rateLimit: { max: 30, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'super_admin');
    const body = parse(z.object({ kind: z.enum(['close_sessions', 'resolve_stale_errors']), userId: z.string().uuid().nullable().optional() }), request.body);
    const result = await runAssistantAction(me.id, body);
    // Their open pages and the app are closed now, not at the next minute's session check.
    for (const id of result.sessionIds) hub.closeSession(id);
    return { done: result.done };
  });

  // «Kirishlar»: who signed in (and the failed attempts on real accounts) across every school, from the audit log.
  app.get('/api/platform/sign-ins', async (request, reply) => {
    requireRole(request, 'super_admin');
    const q = parse(
      paging.extend({
        days: z.coerce.number().int().min(1).max(90).default(1),
        schoolId: z.union([z.string().uuid(), z.literal('platform')]).optional(),
        role: z.enum(roleEnum.enumValues).optional(),
        result: z.enum(['ok', 'failed']).optional(),
        q: z.string().max(60).optional(),
      }),
      request.query,
    );
    reply.header('cache-control', 'no-store');
    const [list, today] = await Promise.all([listSignIns(q), signInSummary()]);
    return { ...list, today };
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
      // How schools are kept apart: 'rls' (role m28_app), 'forced' (FORCEd policies, shared hosting) or 'single-school' (docs/MULTI_SCHOOL.md).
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
