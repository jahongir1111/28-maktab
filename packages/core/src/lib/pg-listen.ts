import pg from 'pg';

export type ChannelListener = {
  /** True while the LISTEN connection is up. */
  readonly listening: boolean;
  stop(): Promise<void>;
};

/**
 * LISTEN on a PostgreSQL channel with its own connection (not one from the pool), reconnecting with
 * backoff. `onListening` runs every time listening (re)starts, so anything announced while nobody
 * was listening is picked up by a sweep.
 */
export function listenChannel(databaseUrl: string, channel: string, onPayload: (payload: string) => void, onListening: () => Promise<void> = async () => undefined, tag = '[listen]'): ChannelListener {
  if (!/^[a-z_][a-z0-9_]*$/.test(channel)) throw new Error(`bad channel name: ${channel}`);
  let stopped = false;
  let listening = false;
  let current: pg.Client | null = null;
  let wakeUp: (() => void) | null = null;
  const report = (what: string, err: unknown) => console.error(`${tag} ${what}:`, err instanceof Error ? err.message : err);

  const loop = async () => {
    let attempt = 0;
    while (!stopped) {
      const client = new pg.Client({ connectionString: databaseUrl });
      // Keep an 'error' handler for the client's whole life: an unhandled 'error' event would crash the process.
      const closed = new Promise<void>((resolve) => {
        client.on('end', () => resolve());
        client.on('error', (err) => {
          if (!stopped) report('connection lost', err);
          resolve();
        });
      });
      client.on('notification', (msg) => {
        if (msg.channel === channel) onPayload(msg.payload ?? '');
      });
      try {
        await client.connect();
        await client.query(`LISTEN ${channel}`);
        current = client;
        listening = true;
        attempt = 0;
        await onListening().catch((err: unknown) => report('catch-up sweep failed', err));
        await closed;
      } catch (err) {
        if (!stopped) report(`cannot listen on ${channel}`, err);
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
