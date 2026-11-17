import pg from 'pg';
import { NOTIFY_CHANNEL, parseAnnouncedIds } from '@m28/core/services/notifications.js';
import { env } from './config.js';

export type Listener = {
  /** True while the LISTEN connection is up. */
  readonly listening: boolean;
  stop(): Promise<void>;
};

/**
 * Listens on PostgreSQL for notification ids announced by the API server (a teacher posting a grade on
 * the website, a reminder, …) and hands them to `onIds` for Telegram delivery. Uses its own
 * connection (not one from the pool) and reconnects with backoff. Every time listening starts
 * (at startup and after a reconnect) `onListening` runs, so anything announced while this process
 * was not listening is delivered by a sweep.
 */
export function listenForNotifications(onIds: (ids: string[]) => Promise<void>, onListening: () => Promise<void>): Listener {
  let stopped = false;
  let listening = false;
  let current: pg.Client | null = null;
  let wakeUp: (() => void) | null = null;
  const report = (what: string, err: unknown) => console.error(`[notify] ${what}:`, err instanceof Error ? err.message : err);

  const loop = async () => {
    let attempt = 0;
    while (!stopped) {
      const client = new pg.Client({ connectionString: env.DATABASE_URL });
      // Keep an 'error' handler for the client's whole life: an unhandled 'error' event would crash the process.
      const closed = new Promise<void>((resolve) => {
        client.on('end', () => resolve());
        client.on('error', (err) => {
          if (!stopped) report('listener connection lost', err);
          resolve();
        });
      });
      client.on('notification', (msg) => {
        if (msg.channel !== NOTIFY_CHANNEL) return;
        const ids = parseAnnouncedIds(msg.payload);
        if (ids.length) onIds(ids).catch((err: unknown) => report('delivery failed', err));
      });
      try {
        await client.connect();
        await client.query(`LISTEN ${NOTIFY_CHANNEL}`);
        current = client;
        listening = true;
        attempt = 0;
        await onListening().catch((err: unknown) => report('catch-up sweep failed', err));
        await closed;
      } catch (err) {
        if (!stopped) report('cannot listen for notifications', err);
      } finally {
        listening = false;
        current = null;
        client.removeAllListeners('notification');
        await client.end().catch(() => undefined);
      }
      if (stopped) break;
      const delay = Math.min(30_000, 1_000 * 2 ** attempt++);
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, delay);
        wakeUp = () => {
          clearTimeout(t);
          resolve();
        };
      });
      wakeUp = null;
    }
  };
  const running = loop();

  return {
    get listening() {
      return listening;
    },
    async stop() {
      stopped = true;
      wakeUp?.();
      await current?.end().catch(() => undefined);
      await running;
    },
  };
}
