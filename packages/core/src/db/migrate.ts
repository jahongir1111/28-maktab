import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db, pool, resetTenantIsolation } from './index.js';
import { asPlatform } from './tenant.js';

export const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), '../../drizzle');

/** Arbitrary constant: the API server and the bot both migrate on start, one at a time. */
const MIGRATION_LOCK = 2_808_190_028;

/**
 * Applies pending migrations. Safe to run from several processes at once (advisory lock).
 * Runs in platform mode: as the database owner, outside any school (migrations touch every school's rows).
 * Command line: `npm run db:migrate` (src/scripts/migrate.ts).
 */
export async function runMigrations(): Promise<void> {
  await asPlatform(async () => {
    const lock = await pool.connect();
    try {
      await lock.query('select pg_advisory_lock($1)', [MIGRATION_LOCK]);
      await migrate(db, { migrationsFolder });
    } finally {
      await lock.query('select pg_advisory_unlock($1)', [MIGRATION_LOCK]).catch(() => undefined);
      lock.release();
    }
  });
  // A migration may have created the role m28_app: look again instead of keeping an older answer.
  resetTenantIsolation();
}
