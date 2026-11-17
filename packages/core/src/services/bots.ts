/**
 * Telegram bot state shared between the two processes: the bot process (bot/) writes it, the API
 * server reads it for the admin panel and for "link Telegram" deep links. No tokens are stored.
 */
import { sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { eq } from 'drizzle-orm';
import { botStatus, isSchoolRole, ROLES, type Role, type UserRole } from '../db/schema.js';

export type BotState = 'running' | 'error' | 'stopped';
/** `super_admin` — the platform owner's bot (bot/src/platform-bot.ts). */
export type BotStatusInput = { role: UserRole; configured: boolean; state: BotState; mode: string; username: string | null; error: string | null };

/** The bot process refreshes its rows every minute; older rows mean it is not running. */
export const BOT_HEARTBEAT_MS = 60_000;
const STALE_AFTER_MS = 3 * BOT_HEARTBEAT_MS;

/** Upsert the state of the given bots (bot process). */
export async function saveBotStatus(items: BotStatusInput[], startedAt?: Date): Promise<void> {
  if (items.length === 0) return;
  await db
    .insert(botStatus)
    .values(
      items.map((i) => ({
        bot: i.role,
        configured: i.configured,
        state: i.state,
        mode: i.mode,
        username: i.username,
        error: i.error?.slice(0, 500) ?? null,
        startedAt: startedAt ?? null,
        updatedAt: new Date(),
      })),
    )
    .onConflictDoUpdate({
      target: botStatus.bot,
      set: {
        configured: sql`excluded.configured`,
        state: sql`excluded.state`,
        mode: sql`excluded.mode`,
        username: sql`excluded.username`,
        error: sql`excluded.error`,
        ...(startedAt ? { startedAt: sql`excluded.started_at` } : {}),
        updatedAt: sql`excluded.updated_at`,
      },
    });
  usernamesCache = null;
}

/** Heartbeat of a running bot process. */
export async function touchBotStatus(): Promise<void> {
  await db.update(botStatus).set({ updatedAt: new Date() });
}

export type BotStatusRow = {
  role: Role;
  configured: boolean;
  /** "stopped" also when the bot process stopped sending heartbeats. */
  state: BotState;
  mode: string;
  username: string | null;
  error: string | null;
  lastSeenAt: string | null;
  /** True when the bot process has not reported for a while (not running, or cannot reach the database). */
  stale: boolean;
};

/** Status of all four role bots for the admin panel (API server). */
export async function readBotStatus(now = Date.now()): Promise<BotStatusRow[]> {
  const rows = await db.select().from(botStatus);
  return ROLES.map((role) => {
    const r = rows.find((x) => x.bot === role);
    if (!r) return { role, configured: false, state: 'stopped', mode: 'off', username: null, error: null, lastSeenAt: null, stale: true };
    const stale = now - r.updatedAt.getTime() > STALE_AFTER_MS;
    return {
      role,
      configured: r.configured,
      state: stale ? 'stopped' : (r.state as BotState),
      mode: r.mode,
      username: r.username,
      error: r.error,
      lastSeenAt: r.updatedAt.toISOString(),
      stale,
    };
  });
}

export type TelegramHealthState = 'ok' | 'degraded' | 'down' | 'not_configured' | 'unknown';

/**
 * Coarse state of the role bots for /health, from what the bot process itself reports (its heartbeat
 * here): "unknown" when no bot process has ever reported to this database, "not_configured" when it
 * runs without tokens, "ok" when every configured bot is running, "degraded" when only some are,
 * "down" when none is (or the process stopped reporting). A token being set alone is never "ok".
 */
export async function telegramHealth(now = Date.now()): Promise<TelegramHealthState> {
  const bots = await readBotStatus(now);
  if (bots.every((b) => b.lastSeenAt === null)) return 'unknown';
  const configured = bots.filter((b) => b.configured);
  if (!configured.length) return 'not_configured';
  const running = configured.filter((b) => b.state === 'running').length;
  return running === configured.length ? 'ok' : running > 0 ? 'degraded' : 'down';
}

/** The platform owner's bot: its state and username (for the owner's «link Telegram»). */
export async function platformBotStatus(now = Date.now()) {
  const r = await db.query.botStatus.findFirst({ where: eq(botStatus.bot, 'super_admin') });
  if (!r) return { configured: false, state: 'stopped' as BotState, username: null as string | null, lastSeenAt: null as string | null };
  const stale = now - r.updatedAt.getTime() > STALE_AFTER_MS;
  return { configured: r.configured, state: (stale ? 'stopped' : r.state) as BotState, username: r.username, lastSeenAt: r.updatedAt.toISOString() };
}

let usernamesCache: { at: number; value: Partial<Record<Role, string>> } | null = null;

/**
 * Usernames of the configured bots (for t.me deep links), cached for 10 s. A bot that is
 * temporarily stopped keeps its username: links stay valid and Telegram queues the messages.
 */
export async function botUsernames(): Promise<Partial<Record<Role, string>>> {
  if (usernamesCache && Date.now() - usernamesCache.at < 10_000) return usernamesCache.value;
  const rows = await db.select({ bot: botStatus.bot, username: botStatus.username, configured: botStatus.configured }).from(botStatus);
  const value: Partial<Record<Role, string>> = {};
  for (const r of rows) if (r.configured && r.username && isSchoolRole(r.bot)) value[r.bot] = r.username;
  usernamesCache = { at: Date.now(), value };
  return value;
}
