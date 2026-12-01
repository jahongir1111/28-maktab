/**
 * Error monitoring for the director: unexpected errors of the server, the bot, the website and the
 * app, grouped by place and message with a counter. Texts are cleaned of anything secret-looking
 * (keys, tokens, passwords in URLs) before they are stored; nothing about the request body is kept.
 */
import { createHash } from 'node:crypto';
import { desc, eq, isNull, lt, sql } from 'drizzle-orm';
import { env } from '../config.js';
import { db, pool } from '../db/index.js';
import { errorEvents, sessions, users } from '../db/schema.js';
import { redactSecrets } from '../lib/env-files.js';
import { alertPlatformOwners } from './platform-alerts.js';

export type ErrorSource = 'server' | 'bot' | 'web' | 'mobile';

/** The server's own secret values: masked wherever they appear, whatever their shape. */
function knownSecrets(): string[] {
  const out = [env.ANTHROPIC_API_KEY, env.OPENAI_API_KEY, env.GEMINI_API_KEY, env.GROQ_API_KEY, env.ESKIZ_PASSWORD];
  try {
    const password = new URL(env.DATABASE_URL).password;
    if (password) out.push(decodeURIComponent(password));
  } catch {
    // not a URL
  }
  return out.filter((v): v is string => Boolean(v));
}

/** Removes what must not be stored: keys, tokens, passwords in addresses, long numbers (phones, cards), e-mail addresses. */
export function cleanText(text: string, max: number): string {
  return redactSecrets(text, knownSecrets())
    .replace(/:\/\/[^:/\s@]+:[^@\s]+@/g, '://•:•@')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 ••••')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '•@•')
    .replace(/\b\d{9,}\b/g, '•••')
    .slice(0, max);
}

/** Groups "the same" error: digits and ids in the message do not make a new group. */
function fingerprint(source: ErrorSource, path: string | null, message: string, firstFrame: string) {
  const norm = message.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ':id').replace(/\d+/g, '#');
  return createHash('sha256')
    .update(`${source}|${path ?? ''}|${norm}|${firstFrame}`)
    .digest('hex')
    .slice(0, 40);
}

const HOUR_MS = 3_600_000;
/**
 * Reports of signed-out visitors (POST /api/client-errors without a session) are believed least — anyone can
 * send them. They never alert the platform owner, and only this many NEW kinds an hour get a row of their own;
 * beyond it they are counted in one «overflow» row. Penetration test, 2026-11-26: before this, every made-up
 * message from anywhere became a row and a Telegram alert to the owner (an unlimited flood).
 */
export const ANONYMOUS_NEW_KINDS_PER_HOUR = 30;
/** New-error alerts to the owner an hour; past it, one «many new errors» alert for that hour (the rest is in monitoring). */
export const ERROR_ALERTS_PER_HOUR = 10;
const anonymousNewKinds: number[] = [];
const alertsSent: number[] = [];
/** The moments in `list` within the last hour (older ones dropped): one process's count, like FailureThrottle. */
const lastHour = (list: number[], now: number) => {
  while (list.length && now - list[0]! >= HOUR_MS) list.shift();
  return list;
};

/** The owner hears of a new kind of error — at most ERROR_ALERTS_PER_HOUR an hour, then once that it goes on. */
function alertNewError(source: ErrorSource, id: string, path: string | null, message: string, now = Date.now()) {
  const sent = lastHour(alertsSent, now);
  if (sent.length < ERROR_ALERTS_PER_HOUR) {
    sent.push(now);
    void alertPlatformOwners({ kind: 'platform.error', title: `Yangi xato (${source})`, body: `${path ? `${path}: ` : ''}${message}`.slice(0, 600), key: `err:${id}` });
    return;
  }
  const hour = new Date(now).toISOString().slice(0, 13);
  void alertPlatformOwners({
    kind: 'platform.error',
    title: 'Ko‘p yangi xato',
    body: `Bir soatda ${ERROR_ALERTS_PER_HOUR} tadan ko‘p yangi xato. Qolganlari «Tizim monitoringi»da.`,
    key: `err-flood:${hour}`,
  });
}

/**
 * Never throws (monitoring must not break the thing it watches). `anonymous`: reported by a signed-out visitor
 * (no owner alert, new kinds capped per hour).
 */
export async function recordError(source: ErrorSource, err: unknown, ctx: { path?: string | null; anonymous?: boolean } = {}): Promise<void> {
  try {
    const e = err as { message?: unknown; stack?: unknown; name?: unknown } | null;
    const name = typeof e?.name === 'string' ? e.name : '';
    const text = typeof e?.message === 'string' && e.message ? (name && !e.message.startsWith(name) ? `${name}: ${e.message}` : e.message) : String(err);
    let message = cleanText(text, 500);
    let stack = typeof e?.stack === 'string' ? cleanText(e.stack.split('\n').slice(0, 8).join('\n'), 2000) : null;
    let path = ctx.path ? cleanText(ctx.path.split('?')[0] ?? '', 200) : null;
    const firstFrame = stack?.split('\n').find((l) => l.trim().startsWith('at ')) ?? '';
    let print = fingerprint(source, path, message, firstFrame);
    if (ctx.anonymous) {
      const known = await db.select({ id: errorEvents.id }).from(errorEvents).where(eq(errorEvents.fingerprint, print)).limit(1);
      if (!known.length) {
        const now = Date.now();
        const recent = lastHour(anonymousNewKinds, now);
        if (recent.length < ANONYMOUS_NEW_KINDS_PER_HOUR) recent.push(now);
        else {
          message = 'Kirmagan foydalanuvchilardan juda ko‘p turli xabar keldi — birlashtirildi';
          stack = null;
          path = null;
          print = fingerprint(source, null, 'anonymous-overflow', '');
        }
      }
    }
    const [row] = await db
      .insert(errorEvents)
      .values({ source, fingerprint: print, message, detail: stack, path })
      .onConflictDoUpdate({
        target: errorEvents.fingerprint,
        set: { count: sql`${errorEvents.count} + 1`, lastAt: new Date(), resolvedAt: null, detail: stack },
      })
      .returning({ id: errorEvents.id, count: errorEvents.count });
    // A new kind of error (not a repeat) is told to the platform owner (already cleaned of secrets) — never one
    // only a signed-out visitor reported.
    if (row?.count === 1 && !ctx.anonymous) alertNewError(source, row.id, path, message);
  } catch {
    // ignore
  }
}

export async function listErrors(opts: { includeResolved?: boolean; limit?: number } = {}) {
  return db
    .select()
    .from(errorEvents)
    .where(opts.includeResolved ? undefined : isNull(errorEvents.resolvedAt))
    .orderBy(desc(errorEvents.lastAt))
    .limit(opts.limit ?? 100);
}

export async function resolveError(id: string) {
  await db.update(errorEvents).set({ resolvedAt: new Date() }).where(eq(errorEvents.id, id));
}

/** Kept for 30 days after they were last seen. */
export async function pruneErrors(now = new Date()) {
  await db.delete(errorEvents).where(lt(errorEvents.lastAt, new Date(now.getTime() - 30 * 86_400_000)));
}

/**
 * Sign-in health: sessions and administrators are read from the database right now. No active
 * administrator means nobody can manage the school (the first one is created on /setup).
 */
export async function authHealth() {
  try {
    const res = await db.execute(
      sql`select (select count(*)::int from ${sessions} where ${sessions.expiresAt} > now()) as sessions,
                 (select count(*)::int from ${users} where ${users.role} = 'admin' and ${users.isActive}) as admins`,
    );
    const row = res.rows[0] as { sessions: number; admins: number } | undefined;
    return { ok: (row?.admins ?? 0) > 0, activeSessions: row?.sessions ?? 0, activeAdmins: row?.admins ?? 0 };
  } catch {
    return { ok: false, activeSessions: 0, activeAdmins: 0 };
  }
}

/** One round trip to the database, measured now: does it answer, and how fast (ms). */
export async function dbPing(): Promise<{ ok: boolean; latencyMs: number }> {
  const started = performance.now();
  let ok = true;
  try {
    await pool.query('select 1');
  } catch {
    ok = false;
  }
  return { ok, latencyMs: Math.round((performance.now() - started) * 10) / 10 };
}

/** Server health facts for the director's monitoring page (all measured now). */
export async function healthSnapshot() {
  const { ok: dbOk, latencyMs } = await dbPing();
  const mem = process.memoryUsage();
  const [openErrors] = await db
    .select({ n: sql<number>`count(*)::int`, last24h: sql<number>`count(*) filter (where ${errorEvents.lastAt} > now() - interval '24 hours')::int` })
    .from(errorEvents)
    .where(isNull(errorEvents.resolvedAt))
    .catch(() => [{ n: 0, last24h: 0 }]);
  return {
    uptimeSec: Math.round(process.uptime()),
    node: process.versions.node,
    memoryMb: { rss: Math.round(mem.rss / 1048576), heapUsed: Math.round(mem.heapUsed / 1048576) },
    database: { ok: dbOk, latencyMs, pool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount } },
    errors: { open: openErrors?.n ?? 0, last24h: openErrors?.last24h ?? 0 },
  };
}
