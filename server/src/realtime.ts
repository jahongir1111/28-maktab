import type { ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { inArray, and, gt, sql } from 'drizzle-orm';
import { asPlatform, db } from '@m28/core/db/index.js';
import { notifications, schools, sessions, users, type UserRole } from '@m28/core/db/schema.js';
import { listenChannel, type ChannelListener } from '@m28/core/lib/pg-listen.js';
import { setChatPresence } from '@m28/core/services/chat.js';
import { touchLastSeen } from '@m28/core/services/chat-profile.js';
import { EVENTS_CHANNEL } from '@m28/core/services/events.js';
import { requireAnyUser, requireRole } from './auth/session.js';
import { env } from './config.js';

/** At most this many open pages per person (older ones are closed). */
const MAX_PER_USER = 6;
const PING_MS = 25_000;
const SESSION_CHECK_MS = 60_000;
/** Open pages are told the new «online now» count at most this often (people opening and closing pages in a burst). */
const PRESENCE_FLUSH_MS = 2_000;

/** Where an open stream comes from: the website (session cookie) or the mobile app (bearer token). */
export type ClientKind = 'web' | 'app';
type Conn = { userId: string; sessionId: string | null; role: UserRole; schoolId: string | null; client: ClientKind; res: ServerResponse; ping: NodeJS.Timeout; since: number };

/** One person online (the platform owner's list): their role and school, website or app, since when. */
export type OnlinePerson = { userId: string; role: UserRole; schoolId: string | null; client: ClientKind; since: number };

/** School roles in the «online now» breakdown (the platform owner is not a school's user and is never counted). */
const COUNTED_ROLES = ['student', 'teacher', 'parent', 'admin'] as const;
type CountedRole = (typeof COUNTED_ROLES)[number];

/**
 * «Hozir onlayn»: people (not pages — one person with three tabs and the app is one) who have the website
 * or the app open right now, i.e. hold a live stream. The app closes its stream in the background, so a
 * phone in a pocket is not counted. `app` — anyone with the app open (even if a tab is open too).
 */
export type Presence = { online: number; byRole: Record<CountedRole, number>; byClient: Record<ClientKind, number> };

const emptyPresence = (): Presence => ({ online: 0, byRole: { student: 0, teacher: 0, parent: 0, admin: 0 }, byClient: { web: 0, app: 0 } });

/**
 * Live updates (Server-Sent Events): one LISTEN connection to PostgreSQL for the whole server, and
 * the open pages of every signed-in person. Changes announced by any process (this server, the bot)
 * reach the people they concern without a reload. A connection whose session ended (sign-out,
 * password change, account switched off) is closed within a minute.
 */
export class RealtimeHub {
  private conns = new Set<Conn>();
  private byUser = new Map<string, Set<Conn>>();
  private listener: ChannelListener | null = null;
  private checker: NodeJS.Timeout | null = null;
  private presenceTimer: NodeJS.Timeout | null = null;
  /** What each audience was last told («school:<id>:d» — administrators' breakdown, «…:s» — the number only). */
  private presenceSent = new Map<string, string>();
  delivered = 0;

  private ensureListening() {
    if (this.listener) return;
    this.listener = listenChannel(
      env.DATABASE_URL,
      EVENTS_CHANNEL,
      (payload) => void this.onPayload(payload),
      async () => undefined,
      '[live]',
    );
    this.checker = setInterval(() => void this.dropEndedSessions(), SESSION_CHECK_MS);
    this.checker.unref();
  }

  add(user: { id: string; role: UserRole; schoolId: string | null }, sessionId: string | null, client: ClientKind, res: ServerResponse): Conn {
    this.ensureListening();
    const list = this.byUser.get(user.id) ?? new Set<Conn>();
    while (list.size >= MAX_PER_USER) {
      const oldest = list.values().next().value as Conn;
      this.close(oldest);
    }
    const conn: Conn = { userId: user.id, sessionId, role: user.role, schoolId: user.schoolId, client, res, ping: setInterval(() => res.write(': ping\n\n'), PING_MS), since: Date.now() };
    list.add(conn);
    this.byUser.set(user.id, list);
    this.conns.add(conn);
    this.presenceChanged();
    return conn;
  }

  remove(conn: Conn) {
    if (!this.conns.has(conn)) return;
    clearInterval(conn.ping);
    this.conns.delete(conn);
    const list = this.byUser.get(conn.userId);
    list?.delete(conn);
    if (list && list.size === 0) {
      this.byUser.delete(conn.userId);
      // Their last page or app closed: the chat shows «oxirgi marta … da edi».
      void touchLastSeen(conn.userId).catch(() => undefined);
    }
    this.presenceChanged();
  }

  /** Has this person a page or the app open on this server right now? (Chat «onlayn».) */
  isOnline(userId: string): boolean {
    return this.byUser.has(userId);
  }

  close(conn: Conn) {
    this.remove(conn);
    if (!conn.res.writableEnded) conn.res.end();
  }

  /** Closes every page of one session (sign-out). */
  closeSession(sessionId: string) {
    for (const c of [...this.conns]) if (c.sessionId === sessionId) this.close(c);
  }

  send(userId: string, event: string, data: unknown) {
    const list = this.byUser.get(userId);
    if (!list) return;
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of list) {
      c.res.write(frame);
      this.delivered++;
    }
  }

  stats() {
    return { connections: this.conns.size, people: this.byUser.size, listening: this.listener?.listening ?? false, delivered: this.delivered };
  }

  /** «Online now» of one school, or of the whole platform (no argument) — from the open streams only. */
  presence(schoolId?: string | null): Presence {
    return this.countPresence().get(schoolId === undefined ? '*' : (schoolId ?? '')) ?? emptyPresence();
  }

  /**
   * Who is online now, one entry per person (the same people «Hozir onlayn» counts — the platform owner is
   * not in it): `app` if any of their streams is the app, `since` — their earliest open stream.
   */
  people(): OnlinePerson[] {
    const out: OnlinePerson[] = [];
    for (const list of this.byUser.values()) {
      const first = list.values().next().value as Conn | undefined;
      if (!first || !(COUNTED_ROLES as readonly string[]).includes(first.role)) continue;
      let app = false;
      let since = first.since;
      for (const c of list) {
        if (c.client === 'app') app = true;
        if (c.since < since) since = c.since;
      }
      out.push({ userId: first.userId, role: first.role, schoolId: first.schoolId, client: app ? 'app' : 'web', since });
    }
    return out;
  }

  /** «Online now» per school, for the platform owner (only schools with someone online). */
  presenceBySchool(): { schoolId: string; online: number }[] {
    return [...this.countPresence()]
      .filter(([k, p]) => k !== '*' && k !== '' && p.online > 0)
      .map(([schoolId, p]) => ({ schoolId, online: p.online }))
      .sort((a, b) => b.online - a.online);
  }

  /** One pass over the people online: each school's counts and the platform's ('*'). */
  private countPresence(): Map<string, Presence> {
    const out = new Map<string, Presence>([['*', emptyPresence()]]);
    for (const list of this.byUser.values()) {
      const first = list.values().next().value as Conn | undefined;
      if (!first || !(COUNTED_ROLES as readonly string[]).includes(first.role)) continue;
      const role = first.role as CountedRole;
      let app = false;
      for (const c of list) if (c.client === 'app') app = true;
      for (const key of ['*', first.schoolId ?? '']) {
        const p = out.get(key) ?? emptyPresence();
        p.online++;
        p.byRole[role]++;
        p.byClient[app ? 'app' : 'web']++;
        out.set(key, p);
      }
    }
    return out;
  }

  private presenceChanged() {
    if (this.presenceTimer) return;
    this.presenceTimer = setTimeout(() => {
      this.presenceTimer = null;
      this.flushPresence();
    }, PRESENCE_FLUSH_MS);
    this.presenceTimer.unref();
  }

  /**
   * Tells the open pages their «online now» when it changed: everyone their school's number; the school's
   * administrators also the breakdown; the platform owner the platform's. An unchanged audience is not
   * written to at all.
   */
  private flushPresence() {
    const counts = this.countPresence();
    const frames = new Map<string, string | null>();
    for (const c of this.conns) {
      const scope = c.role === 'super_admin' ? '*' : (c.schoolId ?? '');
      const detailed = c.role === 'admin' || c.role === 'super_admin';
      const key = `${scope}:${detailed ? 'd' : 's'}`;
      let frame = frames.get(key);
      if (frame === undefined) {
        const p = counts.get(scope) ?? emptyPresence();
        const data = JSON.stringify(detailed ? p : { online: p.online });
        frame = this.presenceSent.get(key) === data ? null : `event: presence\ndata: ${data}\n\n`;
        if (frame) this.presenceSent.set(key, data);
        frames.set(key, frame);
      }
      if (frame && !c.res.writableEnded) {
        c.res.write(frame);
        this.delivered++;
      }
    }
    // An audience with no open page now forgets what it was told: whoever opens one later is told afresh.
    for (const key of [...this.presenceSent.keys()]) if (!frames.has(key)) this.presenceSent.delete(key);
  }

  private async onPayload(payload: string) {
    let msg: { n?: string[]; u?: string[]; s?: string; k?: string; d?: Record<string, unknown> };
    try {
      msg = JSON.parse(payload);
    } catch {
      return;
    }
    if (Array.isArray(msg.n) && msg.n.length) {
      const ids = msg.n.filter((x) => typeof x === 'string').slice(0, 500);
      const rows = await db
        .select({ id: notifications.id, userId: notifications.userId, kind: notifications.kind, title: notifications.title })
        .from(notifications)
        .where(inArray(notifications.id, ids))
        .catch(() => []);
      for (const r of rows) if (this.byUser.has(r.userId)) this.send(r.userId, 'notification', { id: r.id, kind: r.kind, title: r.title });
    }
    if (Array.isArray(msg.u) && typeof msg.k === 'string' && /^[a-z][a-z._-]{0,40}$/.test(msg.k)) {
      for (const u of msg.u) if (typeof u === 'string') this.send(u, msg.k, msg.d ?? {});
    }
    // Everyone of one school ('*': the whole platform) — e.g. its new name or logo.
    if (typeof msg.s === 'string' && typeof msg.k === 'string' && /^[a-z][a-z._-]{0,40}$/.test(msg.k)) {
      const frame = `event: ${msg.k}\ndata: ${JSON.stringify(msg.d ?? {})}\n\n`;
      for (const c of this.conns) {
        if (c.res.writableEnded || (msg.s !== '*' && c.schoolId !== msg.s)) continue;
        c.res.write(frame);
        this.delivered++;
      }
    }
  }

  private async dropEndedSessions() {
    const sids = [...new Set([...this.conns].map((c) => c.sessionId).filter((x): x is string => Boolean(x)))];
    if (sids.length === 0) return;
    const alive = new Set(
      (
        await db
          .select({ id: sessions.id })
          .from(sessions)
          .where(and(inArray(sessions.id, sids), gt(sessions.expiresAt, sql`now()`)))
          .catch(() => sids.map((id) => ({ id })))
      ).map((r) => r.id),
    );
    for (const c of [...this.conns]) if (c.sessionId && !alive.has(c.sessionId)) this.close(c);
  }

  async stop() {
    if (this.checker) clearInterval(this.checker);
    if (this.presenceTimer) clearTimeout(this.presenceTimer);
    this.presenceTimer = null;
    for (const c of [...this.conns]) this.close(c);
    this.presenceSent.clear();
    await this.listener?.stop();
    this.listener = null;
  }
}

export const hub = new RealtimeHub();
setChatPresence((userId) => hub.isOnline(userId));

export async function realtimeRoutes(app: FastifyInstance) {
  // Open streams never finish on their own: end them before the server waits for its connections,
  // otherwise a restart (SIGTERM) would hang until every browser goes away.
  app.addHook('preClose', async () => {
    await hub.stop();
  });

  /** One long-lived stream per open page: «ready», then events; a comment line every 25 s keeps proxies open. */
  app.get('/api/events', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (request, reply) => {
    const me = requireAnyUser(request);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      ...(reply.getHeaders() as Record<string, string>),
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // nginx / Caddy: do not buffer the stream.
      'x-accel-buffering': 'no',
    });
    res.write('retry: 5000\n\n');
    // The app signs its requests with a bearer token; the website with the session cookie.
    const conn = hub.add(me, request.sessionId ?? null, request.authVia === 'bearer' ? 'app' : 'web', res);
    res.write(`event: ready\ndata: ${JSON.stringify({ at: Date.now() })}\n\n`);
    request.raw.on('close', () => hub.remove(conn));
  });

  /**
   * «Hozir onlayn» for the signed-in: their school's number (the platform's for the platform owner); a
   * school's administrators also see by role and website / app, the platform owner per school. Counted from
   * the open live streams — nothing estimated; the number updates on open pages by the «presence» event.
   */
  app.get('/api/presence', async (request, reply) => {
    const me = requireAnyUser(request);
    reply.header('cache-control', 'no-store');
    if (me.role === 'super_admin') {
      const per = hub.presenceBySchool();
      const names = per.length
        ? new Map(
            (
              await asPlatform(() =>
                db
                  .select({ id: schools.id, name: schools.name })
                  .from(schools)
                  .where(
                    inArray(
                      schools.id,
                      per.map((x) => x.schoolId),
                    ),
                  ),
              )
            ).map((r) => [r.id, r.name]),
          )
        : new Map<string, string>();
      return { scope: 'platform', ...hub.presence(), schools: per.map((x) => ({ ...x, name: names.get(x.schoolId) ?? '—' })), at: new Date().toISOString() };
    }
    const p = hub.presence(me.schoolId);
    return me.role === 'admin' ? { scope: 'school', ...p, at: new Date().toISOString() } : { scope: 'school', online: p.online, at: new Date().toISOString() };
  });

  /**
   * The platform owner's «Hozir kim onlayn»: the people the count above is made of — name, login, role,
   * school, website or app, since when. Nothing else about them (no pages, no places). Owner only.
   */
  app.get('/api/platform/online', async (request, reply) => {
    requireRole(request, 'super_admin');
    reply.header('cache-control', 'no-store');
    const people = hub.people();
    const ids = people.map((p) => p.userId);
    const schoolIds = [...new Set(people.map((p) => p.schoolId).filter((s): s is string => Boolean(s)))];
    const [userRows, schoolRows] = ids.length
      ? await asPlatform(() =>
          Promise.all([
            db.select({ id: users.id, fullName: users.fullName, login: users.login }).from(users).where(inArray(users.id, ids)),
            schoolIds.length ? db.select({ id: schools.id, name: schools.name }).from(schools).where(inArray(schools.id, schoolIds)) : [],
          ]),
        )
      : [[], []];
    const who = new Map(userRows.map((u) => [u.id, u]));
    const school = new Map(schoolRows.map((s) => [s.id, s.name]));
    const items = people
      .map((p) => ({
        userId: p.userId,
        fullName: who.get(p.userId)?.fullName ?? '—',
        login: who.get(p.userId)?.login ?? null,
        role: p.role,
        schoolId: p.schoolId,
        schoolName: p.schoolId ? (school.get(p.schoolId) ?? '—') : null,
        client: p.client,
        since: new Date(p.since).toISOString(),
      }))
      .sort((a, b) => (a.schoolName ?? '').localeCompare(b.schoolName ?? '') || a.role.localeCompare(b.role) || a.fullName.localeCompare(b.fullName))
      .slice(0, 1000);
    return { online: people.length, items, at: new Date().toISOString() };
  });

  /** Public pages: one number — the signed-in people using the platform right now (website and app). */
  app.get('/api/public/online', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (_request, reply) => {
    reply.header('cache-control', 'no-store');
    return { online: hub.presence().online, at: new Date().toISOString() };
  });
}
