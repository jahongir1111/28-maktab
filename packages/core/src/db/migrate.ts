import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db, pool, resetTenantIsolation } from './index.js';
import { asPlatform } from './tenant.js';

export const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), '../../drizzle');

/** Arbitrary constant: the API server and the bot both migrate on start, one at a time. */
const MIGRATION_LOCK = 2_808_190_028;

/**
 * The application role and its rights exactly as migration 0027 gives them — checked on every start and
 * given again only where missing. A database restored from a backup (our backups are `pg_dump
 * --no-owner --no-privileges`) or moved to another server has every table but none of these rights, and
 * that server may not have the role at all: the site would then switch to m28_app and be refused its own
 * tables. Without the right to create roles or to grant, nothing changes (single-school mode, as in 0027).
 */
export const APP_ROLE_SQL = `DO $$
DECLARE
  missing boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm28_app') THEN
    BEGIN
      CREATE ROLE m28_app NOLOGIN;
    EXCEPTION WHEN insufficient_privilege THEN
      RETURN;
    END;
  END IF;
  IF NOT pg_has_role(current_user, 'm28_app', 'MEMBER') THEN
    BEGIN
      EXECUTE format('GRANT m28_app TO %I', current_user);
    EXCEPTION WHEN OTHERS THEN
      RETURN;
    END;
  END IF;
  SELECT NOT has_schema_privilege('m28_app', 'public', 'USAGE')
      OR EXISTS (
        SELECT 1 FROM pg_tables WHERE schemaname = 'public'
          AND NOT (has_table_privilege('m28_app', format('%I.%I', schemaname, tablename), 'SELECT')
               AND has_table_privilege('m28_app', format('%I.%I', schemaname, tablename), 'INSERT')
               AND has_table_privilege('m28_app', format('%I.%I', schemaname, tablename), 'UPDATE')
               AND has_table_privilege('m28_app', format('%I.%I', schemaname, tablename), 'DELETE')))
      OR EXISTS (
        SELECT 1 FROM pg_sequences WHERE schemaname = 'public'
          AND NOT has_sequence_privilege('m28_app', format('%I.%I', schemaname, sequencename), 'USAGE'))
    INTO missing;
  IF missing THEN
    BEGIN
      GRANT USAGE ON SCHEMA public TO m28_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO m28_app;
      GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO m28_app;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO m28_app;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO m28_app;
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;
  END IF;
END $$`;

/**
 * Applies pending migrations, then makes sure the application role has its rights (see APP_ROLE_SQL).
 * Safe to run from several processes at once (advisory lock).
 * Runs in platform mode: as the database owner, outside any school (migrations touch every school's rows).
 * Command line: `npm run db:migrate` (src/scripts/migrate.ts).
 */
export async function runMigrations(): Promise<void> {
  await asPlatform(async () => {
    const lock = await pool.connect();
    try {
      await lock.query('select pg_advisory_lock($1)', [MIGRATION_LOCK]);
      await migrate(db, { migrationsFolder });
      await lock.query(APP_ROLE_SQL);
    } finally {
      await lock.query('select pg_advisory_unlock($1)', [MIGRATION_LOCK]).catch(() => undefined);
      lock.release();
    }
  });
  // A migration may have created the role m28_app: look again instead of keeping an older answer.
  resetTenantIsolation();
}
