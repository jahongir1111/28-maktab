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
 * How schools are kept apart (docs/MULTI_SCHOOL.md). Every school table has row level security with a policy
 * `school_id = app.school_id`, is FORCEd (the policies bind the tables' owner too) and lets platform mode in
 * through its own policy (`app.platform = 'on'`, migration 0044):
 *  - 'rls' — school code also switches to the role m28_app (a role without the owner's rights);
 *  - 'forced' — the role cannot be used (shared hosting: no right to create roles), so school code runs as the
 *    owner — and the FORCEd policies still show and accept only that school's rows;
 *  - 'single-school' — neither (an older database whose tables are not yet FORCEd, or a user that bypasses row
 *    level security): every row still carries its school, but only one school may be active.
 */
export type TenantIsolation = 'rls' | 'forced' | 'single-school';
let isolation: Promise<TenantIsolation> | null = null;
const prepared = new WeakMap<pg.PoolClient, string>();

async function detectIsolation(client: pg.PoolClient): Promise<TenantIsolation> {
  // The real test: can this connection switch to the role (exists, granted, allowed to SET)?
  try {
    await client.query(`select set_config('role', 'm28_app', false)`);
    await client.query(`select set_config('role', 'none', false)`);
    return 'rls';
  } catch {
    // no role here: are the policies binding on this user anyway?
  }
  const { rows } = await client.query<{ bypass: boolean | null; tables: string; unforced: string; open: string }>(
    `select (select rolsuper or rolbypassrls from pg_roles where rolname = current_user) as bypass,
            count(*) filter (where c.relrowsecurity) as tables,
            count(*) filter (where c.relrowsecurity and not c.relforcerowsecurity) as unforced,
            count(*) filter (where c.relrowsecurity and not exists (
              select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = c.relname || '_platform')) as open
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'`,
  );
  const r = rows[0];
  return r && r.bypass === false && Number(r.tables) > 0 && Number(r.unforced) === 0 && Number(r.open) === 0 ? 'forced' : 'single-school';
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
  // The role first (back to the owner), then the school, then the platform switch the policies read.
  if (ctx.platform) await client.query(`select set_config('role', 'none', false), set_config('app.school_id', '', false), set_config('app.platform', 'on', false)`);
  else if (mode === 'rls')
    await client.query(`select set_config('role', 'none', false), set_config('app.platform', '', false), set_config('app.school_id', $1, false), set_config('role', 'm28_app', false)`, [ctx.schoolId]);
  else await client.query(`select set_config('role', 'none', false), set_config('app.platform', '', false), set_config('app.school_id', $1, false)`, [ctx.schoolId]);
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

/** True when the database keeps schools apart ('rls' or 'forced'): more than one school may be active. */
export async function schoolsIsolated(): Promise<boolean> {
  return (await tenantIsolation()) !== 'single-school';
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
