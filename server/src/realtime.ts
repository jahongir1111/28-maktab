import type { ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { inArray, and, gt, sql } from 'drizzle-orm';
import { db } from '@m28/core/db/index.js';
import { notifications, sessions } from '@m28/core/db/schema.js';
import { listenChannel, type ChannelListener } from '@m28/core/lib/pg-listen.js';
import { EVENTS_CHANNEL } from '@m28/core/services/events.js';
import { requireAnyUser } from './auth/session.js';
import { env } from './config.js';

/** At most this many open pages per person (older ones are closed). */
const MAX_PER_USER = 6;
const PING_MS = 25_000;
const SESSION_CHECK_MS = 60_000;

type Conn = { userId: string; sessionId: string | null; res: ServerResponse; ping: NodeJS.Timeout };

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

  add(userId: string, sessionId: string | null, res: ServerResponse): Conn {
    this.ensureListening();
    const list = this.byUser.get(userId) ?? new Set<Conn>();
    while (list.size >= MAX_PER_USER) {
      const oldest = list.values().next().value as Conn;
      this.close(oldest);
    }
    const conn: Conn = { userId, sessionId, res, ping: setInterval(() => res.write(': ping\n\n'), PING_MS) };
    list.add(conn);
    this.byUser.set(userId, list);
    this.conns.add(conn);
    return conn;
  }

  remove(conn: Conn) {
    clearInterval(conn.ping);
    this.conns.delete(conn);
    const list = this.byUser.get(conn.userId);
    list?.delete(conn);
    if (list && list.size === 0) this.byUser.delete(conn.userId);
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

  private async onPayload(payload: string) {
    let msg: { n?: string[]; u?: string[]; k?: string; d?: Record<string, unknown> };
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
    for (const c of [...this.conns]) this.close(c);
    await this.listener?.stop();
    this.listener = null;
  }
}

export const hub = new RealtimeHub();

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
    const conn = hub.add(me.id, request.sessionId ?? null, res);
    res.write(`event: ready\ndata: ${JSON.stringify({ at: Date.now() })}\n\n`);
    request.raw.on('close', () => hub.remove(conn));
  });
}
