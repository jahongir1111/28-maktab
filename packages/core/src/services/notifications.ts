import { and, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db, pool, type Tx } from '../db/index.js';
import { notifications } from '../db/schema.js';
import { publishNotificationEvent } from './events.js';

/**
 * PostgreSQL channel on which new notification ids are announced. The Telegram bot runs as a
 * separate process (bot/): it LISTENs here and delivers right away; it also sweeps undelivered
 * notifications periodically, so nothing is lost while it is down or reconnecting.
 */
export const NOTIFY_CHANNEL = 'm28_notifications';
/** ids per NOTIFY payload (Postgres limits a payload to 8000 bytes; a uuid is 36 characters). */
const IDS_PER_NOTIFY = 150;

export type NotificationInput = {
  userId: string;
  kind: string;
  title: string;
  body: string;
  /** Optional unique key; a second notification with the same key is silently skipped. */
  dedupeKey?: string;
  /** The page it is about, inside the app ("/app/lessons/<id>"). */
  link?: string;
};

type Dispatcher = (notificationIds: string[]) => Promise<void>;
let dispatcher: Dispatcher | null = null;

/**
 * The bot process registers its Telegram delivery here, so notifications it creates itself are
 * sent without a round trip; services stay free of bot imports.
 */
export function setNotificationDispatcher(fn: Dispatcher | null) {
  dispatcher = fn;
}

/**
 * Insert notifications (deduplicated) and return created ids.
 * Call `dispatchNotifications(ids)` AFTER the surrounding transaction commits.
 */
export async function createNotifications(tx: Tx, items: NotificationInput[]): Promise<string[]> {
  if (items.length === 0) return [];
  const unique = new Map<string, NotificationInput>();
  for (const it of items) unique.set(it.dedupeKey ?? `${it.userId}:${it.kind}:${unique.size}`, it);
  const rows = await tx
    .insert(notifications)
    .values(
      [...unique.values()].map((n) => ({
        // The recipient's school (empty for the platform owner) — never the school of whoever triggered it.
        schoolId: sql<string | null>`(select u.school_id from users u where u.id = ${n.userId})`,
        userId: n.userId,
        kind: n.kind,
        title: n.title.slice(0, 200),
        body: n.body.slice(0, 2000),
        dedupeKey: n.dedupeKey ?? null,
        link: n.link?.startsWith('/app/') ? n.link.slice(0, 200) : null,
      })),
    )
    .onConflictDoNothing({ target: notifications.dedupeKey })
    .returning({ id: notifications.id });
  return rows.map((r) => r.id);
}

/**
 * Fire-and-forget delivery to Telegram. In-app delivery is the DB row itself. Inside the bot process
 * the registered dispatcher sends directly; anywhere else (the API server) the ids are announced on
 * NOTIFY_CHANNEL for the bot process.
 */
export function dispatchNotifications(ids: string[]): void {
  if (ids.length === 0) return;
  const run = dispatcher ? dispatcher(ids) : announceNotifications(ids);
  run.catch((err: unknown) => {
    console.error('[notify] dispatch failed:', err instanceof Error ? err.message : err);
  });
  // Open pages of the website and the app refresh at once (from whichever process created them).
  publishNotificationEvent(ids).catch((err: unknown) => {
    console.error('[notify] live event failed:', err instanceof Error ? err.message : err);
  });
}

/** Announces committed notification ids to the bot process (pg_notify; delivered on commit). */
export async function announceNotifications(ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += IDS_PER_NOTIFY) {
    await pool.query('select pg_notify($1, $2)', [NOTIFY_CHANNEL, ids.slice(i, i + IDS_PER_NOTIFY).join(',')]);
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ids from a NOTIFY payload (anything that is not a uuid is ignored). */
export function parseAnnouncedIds(payload: string | undefined): string[] {
  return (payload ?? '').split(',').filter((x) => UUID_RE.test(x));
}

export async function listNotifications(userId: string, limit: number, offset: number) {
  const [items, unread] = await Promise.all([
    db
      .select({
        id: notifications.id,
        kind: notifications.kind,
        title: notifications.title,
        body: notifications.body,
        link: notifications.link,
        readAt: notifications.readAt,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ n: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt))),
  ]);
  return { items, unread: unread[0]?.n ?? 0 };
}

export async function markRead(userId: string, ids: string[] | 'all'): Promise<void> {
  const base = and(eq(notifications.userId, userId), isNull(notifications.readAt));
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(ids === 'all' ? base : and(base, inArray(notifications.id, ids)));
}
