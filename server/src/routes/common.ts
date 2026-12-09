import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audienceEnum, type Role } from '@m28/core/db/schema.js';
import { forbidden } from '@m28/core/lib/errors.js';
import { idParam, paging, parse, text, uuid } from '@m28/core/lib/validate.js';
import { requireAnyUser, requireRole, requireUser } from '../auth/session.js';
import { platformBotStatus } from '@m28/core/services/bots.js';
import type { UserRole } from '@m28/core/db/schema.js';

/** The bot a person links: their role's bot, or the platform bot for the platform owner. */
async function botFor(role: UserRole): Promise<string | null> {
  if (role === 'super_admin') return (await platformBotStatus()).username;
  return (await botUsernames())[role] ?? null;
}
import { listSchedule } from '@m28/core/services/academic.js';
import { assertCanViewStudent, teacherTeachesClass } from '@m28/core/services/access.js';
import { createAnnouncement, listAnnouncements } from '@m28/core/services/announcements.js';
import { childrenOf, issueTelegramCode, redeemParentCodeThrottled, telegramStatus, unlinkTelegram } from '@m28/core/services/linking.js';
import { listNotifications, markRead } from '@m28/core/services/notifications.js';
import { cancelTelegramVerification, confirmTelegramVerification, startTelegramVerification, telegramIdentityStatus, unlinkTelegramIdentity } from '@m28/core/services/telegram-identity.js';
import { myActivity } from '@m28/core/services/audit.js';
import { setUserLanguage } from '@m28/core/services/languages.js';
import { FREE_HISTORY_DAYS, HISTORY_PERIODS, PREMIUM_HISTORY_MONTHS, resolveHistory, type HistoryPeriod } from '@m28/core/services/subscriptions.js';
import * as records from '@m28/core/services/records.js';
import { botUsernames } from '@m28/core/services/bots.js';
import { db } from '@m28/core/db/index.js';
import { studentProfiles } from '@m28/core/db/schema.js';
import { eq } from 'drizzle-orm';

export async function commonRoutes(app: FastifyInstance) {
  // ---- Schedule (authorized per role) ----
  app.get('/api/schedule', async (request) => {
    const me = requireUser(request);
    const q = parse(z.object({ classId: uuid }), request.query);
    if (me.role === 'teacher' && !(await teacherTeachesClass(me.id, q.classId))) throw forbidden();
    // Students and parents: the whole class's lessons and their own (children's) groups' lessons.
    let visibleTo: string[] | undefined;
    if (me.role === 'student') {
      const p = await db.query.studentProfiles.findFirst({ where: eq(studentProfiles.userId, me.id) });
      if (p?.classId !== q.classId) throw forbidden();
      visibleTo = [me.id];
    }
    if (me.role === 'parent') {
      const kids = (await childrenOf(me.id)).filter((k) => k.classId === q.classId);
      if (kids.length === 0) throw forbidden();
      visibleTo = kids.map((k) => k.id);
    }
    return { items: await listSchedule({ classId: q.classId, visibleTo }) };
  });

  // ---- Student views (self, linked parent, teacher of class, admin) ----
  // Students and parents see the last month of grades and attendance; 2–3 months with Premium
  // (?months=2|3 without it → 402 premium_required). Staff see everything.
  // ?period=3d|1m|2m|3m (the older app sends ?months=1..3). Without it: the longest allowed.
  const historyQuery = z.object({
    period: z.enum(HISTORY_PERIODS.map((p) => p.key) as [HistoryPeriod, ...HistoryPeriod[]]).optional(),
    months: z.coerce.number().int().min(1).max(PREMIUM_HISTORY_MONTHS).optional(),
  });
  const overviewFor = async (me: { id: string; role: Role }, studentId: string, q: z.infer<typeof historyQuery>) => {
    const requested = q.period ?? (q.months ? (`${q.months}m` as HistoryPeriod) : null);
    const history = await resolveHistory(me, requested);
    const o = await records.studentOverview(studentId, { history });
    return {
      ...o,
      history:
        o.history && history
          ? {
              ...o.history,
              premium: history.premium,
              freeDays: FREE_HISTORY_DAYS,
              maxMonths: PREMIUM_HISTORY_MONTHS,
              options: HISTORY_PERIODS.map((p) => ({ key: p.key, label: p.label, locked: p.premium && !history.premium })),
            }
          : null,
    };
  };

  app.get('/api/students/:id/overview', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const q = parse(historyQuery, request.query);
    await assertCanViewStudent(me, id);
    return overviewFor(me, id, q);
  });

  app.get('/api/me/overview', async (request) => {
    const me = requireRole(request, 'student');
    const q = parse(historyQuery, request.query);
    return overviewFor(me, me.id, q);
  });

  // ---- Parent ----
  app.get('/api/parent/children', async (request) => {
    const me = requireRole(request, 'parent');
    return { items: await childrenOf(me.id) };
  });
  app.post('/api/parent/link', { config: { rateLimit: { max: 30, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'parent');
    const body = parse(z.object({ code: z.string().trim().min(4).max(30) }), request.body);
    return { child: await redeemParentCodeThrottled(me.id, body.code) };
  });

  // ---- Announcements ----
  app.get('/api/announcements', async (request) => {
    const me = requireUser(request);
    return { items: await listAnnouncements(me) };
  });
  app.post('/api/announcements', async (request, reply) => {
    const me = requireRole(request, 'admin', 'teacher');
    const body = parse(
      z.object({
        title: text(3, 160),
        body: text(3, 4000),
        audience: z.enum(audienceEnum.enumValues),
        classId: uuid.nullable().optional(),
        /** Also publish on the public website (admins only). */
        isPublic: z.boolean().default(false),
      }),
      request.body,
    );
    reply.code(201);
    return createAnnouncement(me, body);
  });

  // ---- Notifications ----
  app.get('/api/notifications', async (request) => {
    const me = requireAnyUser(request);
    const q = parse(paging, request.query);
    return listNotifications(me.id, q.limit, q.offset);
  });
  app.post('/api/notifications/read', async (request) => {
    const me = requireAnyUser(request);
    const body = parse(z.object({ ids: z.union([z.literal('all'), z.array(uuid).min(1).max(100)]) }), request.body);
    await markRead(me.id, body.ids);
    return { ok: true };
  });

  // ---- My activity history ----
  app.get('/api/me/activity', async (request) => {
    const me = requireAnyUser(request);
    const q = parse(paging, request.query);
    return { items: await myActivity(me.id, q.limit, q.offset) };
  });

  // ---- Telegram account linking ----
  app.get('/api/telegram/status', async (request) => {
    const me = requireAnyUser(request);
    return { linked: await telegramStatus(me.id), botUsername: await botFor(me.role) };
  });
  app.post('/api/telegram/link-code', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireAnyUser(request);
    const username = await botFor(me.role);
    const { code, expiresInMinutes } = await issueTelegramCode(me.id, me.role);
    return { code, expiresInMinutes, deepLink: username ? `https://t.me/${username}?start=${code}` : null, botUsername: username ?? null };
  });
  app.delete('/api/telegram/link', async (request) => {
    const me = requireAnyUser(request);
    await unlinkTelegram(me.id, me.role);
    return { ok: true };
  });

  // ---- The person's own Telegram account, proved through the account bot (@user28_cod_bot) ----
  const password = z.object({ password: z.string().max(200).optional() });
  app.get('/api/me/telegram-identity', async (request) => {
    const me = requireUser(request);
    return telegramIdentityStatus(me.id);
  });
  /** Own interface language, from those the school offers. The answer is the language now in use. */
  app.put('/api/me/language', async (request) => {
    const me = requireAnyUser(request);
    const body = parse(z.object({ language: z.string().max(16) }), request.body);
    return { language: await setUserLanguage(me, body.language) };
  });

  app.post('/api/me/telegram-identity/start', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireUser(request);
    const body = parse(password, request.body ?? {});
    return startTelegramVerification(me.id, { password: body.password });
  });
  app.post('/api/me/telegram-identity/confirm', { config: { rateLimit: { max: 20, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireUser(request);
    const body = parse(z.object({ code: z.string().trim().min(1).max(20) }), request.body);
    return { linked: await confirmTelegramVerification(me.id, body.code) };
  });
  app.post('/api/me/telegram-identity/cancel', async (request) => {
    const me = requireUser(request);
    await cancelTelegramVerification(me.id);
    return { ok: true };
  });
  app.post('/api/me/telegram-identity/unlink', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireUser(request);
    const body = parse(password, request.body ?? {});
    await unlinkTelegramIdentity(me.id, body.password);
    return { ok: true };
  });
}
