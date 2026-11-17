import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { botIdOf, claimPolling, closePollingLocks, pollingLockKey } from '../polling-lock.js';

/**
 * One process polls a bot at a time (per database). «Another process» here is another PostgreSQL
 * session holding or asking for the same lock — exactly what a second bot process does.
 */
const url = process.env.DATABASE_URL as string;
const others: pg.Client[] = [];
async function otherProcess() {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  others.push(c);
  return c;
}
const tryLock = async (c: pg.Client, botId: number) => (await c.query<{ ok: boolean }>('select pg_try_advisory_lock($1::bigint) as ok', [pollingLockKey(botId)])).rows[0]?.ok;

afterAll(async () => {
  await closePollingLocks();
  for (const c of others) await c.end().catch(() => undefined);
});

describe('telegram: one polling process per bot (same database)', () => {
  it('the bot id comes from the token’s public part', () => {
    expect(botIdOf('123456789:AAH-secret_part')).toBe(123456789);
    expect(botIdOf(' 9101:E2E-admin ')).toBe(9101);
    expect(botIdOf('not-a-token')).toBeNull();
    // Different bots, different locks; far from the other locks of the program.
    expect(pollingLockKey(1)).not.toBe(pollingLockKey(2));
    expect(BigInt(pollingLockKey(9_999_999_999))).toBeLessThan(2n ** 63n);
  });

  it('a second process waits while the first polls, takes over when it stops, and then keeps it', async () => {
    const first = await otherProcess();
    expect(await tryLock(first, 424242)).toBe(true); // the first process polls bot 424242

    expect(await claimPolling(424242)).toBe(false); // this process must wait
    expect(await claimPolling(424243)).toBe(true); // another bot is free
    await first.end(); // the first process stops (or is killed): PostgreSQL frees its lock
    expect(await claimPolling(424242)).toBe(true);
    expect(await claimPolling(424242)).toBe(true); // asking again while holding it: still ours

    const third = await otherProcess();
    expect(await tryLock(third, 424242)).toBe(false); // now a newcomer waits
    await closePollingLocks(); // this process stops
    expect(await tryLock(third, 424242)).toBe(true);
    expect(await tryLock(third, 424243)).toBe(true);
  });

  it('a lost connection is noticed: the lock is taken again — or left to the process that has it now', async () => {
    expect(await claimPolling(515151)).toBe(true);
    // The database ends this process's lock connection (restart, network): its locks are gone.
    const admin = await otherProcess();
    await admin.query("select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'm28-bot-polling' and datname = current_database()");
    const thief = await otherProcess();
    // Until this process notices, the lock is free for another one.
    for (let i = 0; i < 50 && !(await tryLock(thief, 515151)); i++) await new Promise((r) => setTimeout(r, 100));
    // The next check (every 10 s in the bot) sees the broken connection (or has already), reconnects and
    // finds the bot taken.
    expect([false, 'connection lost']).toContain(await claimPolling(515151).catch(() => 'connection lost'));
    expect(await claimPolling(515151)).toBe(false);
    await thief.end();
    expect(await claimPolling(515151)).toBe(true);
  });
});
