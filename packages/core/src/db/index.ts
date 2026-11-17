import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { env } from '../config.js';
import * as schema from './schema.js';
import { currentTenant, type TenantContext } from './tenant.js';

export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  // Connections per process (the website and the bot each have their own pool).
  max: env.DB_POOL_MAX,
  idleTimeoutMillis: 30_000,
  // A request waits at most this long for a free connection instead of hanging under load.
  connectionTimeoutMillis: 10_000,
});

// Never let an idle-client error crash the process; log without connection details.
pool.on('error', (err) => {
  console.error('[db] idle client error:', err.message);
});

/**
 * How schools are kept apart (docs/MULTI_SCHOOL.md):
 *  - 'rls' — the database enforces it: school code runs as role m28_app under row level security;
 *  - 'single-school' — the role cannot be used here (older database, no right to create roles): every row
 *    still carries its school, but only one school may be active.
 */
export type TenantIsolation = 'rls' | 'single-school';
let isolation: Promise<TenantIsolation> | null = null;
const prepared = new WeakMap<pg.PoolClient, string>();

async function detectIsolation(client: pg.PoolClient): Promise<TenantIsolation> {
  // The real test: can this connection switch to the role (exists, granted, allowed to SET)?
  try {
    await client.query(`select set_config('role', 'm28_app', false)`);
  } catch {
    return 'single-school';
  }
  await client.query(`select set_config('role', 'none', false)`);
  return 'rls';
}

/** Prepares a connection for the given context — only when it differs from what the connection has. */
async function prepare(client: pg.PoolClient, ctx: TenantContext): Promise<void> {
  isolation ??= detectIsolation(client).catch((err) => {
    isolation = null;
    throw err;
  });
  const mode = await isolation;
  const want = ctx.platform ? 'platform' : `${mode}:${ctx.schoolId}`;
  if (prepared.get(client) === want) return;
  prepared.delete(client);
  if (ctx.platform) await client.query(`select set_config('role', 'none', false), set_config('app.school_id', '', false)`);
  else if (mode === 'rls') await client.query(`select set_config('app.school_id', $1, false), set_config('role', 'm28_app', false)`, [ctx.schoolId]);
  else await client.query(`select set_config('role', 'none', false), set_config('app.school_id', $1, false)`, [ctx.schoolId]);
  prepared.set(client, want);
}

// Every connection taken from the pool — by drizzle (queries and transactions), by pool.query and by
// code holding a client — is prepared for the school of the code that takes it (read at the call, so a
// connection handed over later by the pool still gets the caller's school).
type ConnectCallback = (err: Error | undefined, client?: pg.PoolClient, done?: (release?: unknown) => void) => void;
const rawConnect = pool.connect.bind(pool) as () => Promise<pg.PoolClient>;
(pool as { connect: unknown }).connect = (cb?: ConnectCallback) => {
  const ctx = currentTenant();
  const ready = (async () => {
    const client = await rawConnect();
    try {
      await prepare(client, ctx);
    } catch (err) {
      client.release(err as Error);
      throw err;
    }
    return client;
  })();
  if (typeof cb === 'function') {
    ready.then(
      (client) => cb(undefined, client, (release?: unknown) => client.release(release as Error | boolean | undefined)),
      (err: Error) => cb(err),
    );
    return undefined;
  }
  return ready;
};

/** How schools are kept apart in this database (monitoring; checked before a second school is activated). */
export async function tenantIsolation(): Promise<TenantIsolation> {
  if (!isolation) {
    const client = await pool.connect();
    client.release();
  }
  return (await isolation) ?? 'single-school';
}

/** After migrations (the role may have just been created): detect again on the next connection. */
export function resetTenantIsolation(): void {
  isolation = null;
}

export const db = drizzle(pool, { schema });
export type Db = typeof db;
/** Either the root db or a transaction handle. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0] | Db;
export { schema };
export { asPlatform, currentTenant, inSchoolOf, openTenantContext, requireSchoolId, setTenant, withSchool } from './tenant.js';
