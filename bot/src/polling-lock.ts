import pg from 'pg';
import { env } from './config.js';

/**
 * One process polls a Telegram bot at a time, per database. Without this, two bot processes started
 * with the same token (`npm run dev` and `./bot.sh`, two containers…) take turns with Telegram — each
 * gets «409 Conflict» every half a minute — and people get answers from whichever process won. With
 * it the second process waits and takes over within seconds when the first one stops.
 *
 * A PostgreSQL session advisory lock per bot, on one dedicated connection of this process: PostgreSQL
 * releases it by itself when the process ends — also when it is killed. The connection asks the server
 * to notice a vanished computer within about a minute (TCP keepalive), so a lock is never held by a
 * process that no longer exists. A process on another computer with ANOTHER database is not covered
 * here: Telegram's 409 still reports it (logs, /health, the website's status panel).
 */
const NAMESPACE = 2_808_190_000_000_000_000n; // + the bot id (the public number before «:» in its token)

export const pollingLockKey = (botId: number) => (NAMESPACE + BigInt(botId)).toString();

/** The bot id of a token ("123456789:AA…" → 123456789); null for something that is not a token. */
export function botIdOf(token: string): number | null {
  const m = /^(\d{1,15}):/.exec(token.trim());
  return m ? Number(m[1]) : null;
}

let client: pg.Client | null = null;
let connecting: Promise<pg.Client> | null = null;
const held = new Set<number>();

/** The connection broke: its locks are gone with it; the next claim connects again. */
function drop(c: pg.Client) {
  if (client !== c) return;
  client = null;
  held.clear();
  c.end().catch(() => undefined);
}

async function connection(): Promise<pg.Client> {
  if (client) return client;
  connecting ??= (async () => {
    const c = new pg.Client({ connectionString: env.DATABASE_URL, application_name: 'm28-bot-polling', keepAlive: true, keepAliveInitialDelayMillis: 10_000 });
    c.on('error', () => drop(c));
    c.on('end', () => drop(c));
    await c.connect();
    // The server side: a computer that disappears (network gone, power off) frees the lock in ~1 minute.
    // Not every system supports every setting (Windows: no count) — those stay at their defaults.
    for (const setting of ['tcp_keepalives_idle = 30', 'tcp_keepalives_interval = 10', 'tcp_keepalives_count = 3']) {
      await c.query(`set ${setting}`).catch(() => undefined);
    }
    client = c;
    return c;
  })().finally(() => {
    connecting = null;
  });
  return connecting;
}

/**
 * True when this process may poll the bot: it took the lock now, or holds it and its connection is
 * alive. False when another process holds it. Throws when the database cannot be reached.
 */
export async function claimPolling(botId: number): Promise<boolean> {
  const c = await connection();
  try {
    // The session — and with it the lock — is alive while the connection answers.
    if (held.has(botId)) {
      await c.query('select 1');
      return true;
    }
    const { rows } = await c.query<{ ok: boolean }>('select pg_try_advisory_lock($1::bigint) as ok', [pollingLockKey(botId)]);
    if (rows[0]?.ok) held.add(botId);
    return held.has(botId);
  } catch (err) {
    drop(c);
    throw err;
  }
}

/** Releases every lock of this process (it stops polling). */
export async function closePollingLocks(): Promise<void> {
  const c = client;
  client = null;
  held.clear();
  await c?.end().catch(() => undefined);
}
