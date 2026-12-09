import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

/**
 * Vitest global setup of the server and bot test suites: (re)creates the dedicated TEST database
 * chosen in their vitest.config.ts (its name must contain "test") and applies all migrations.
 */
export default async function setup() {
  const url = process.env.M28_TEST_DATABASE_URL ?? '';
  const name = new URL(url).pathname.slice(1);
  if (!/test/.test(name)) throw new Error(`Refusing to reset "${name}": a test database name must contain "test"`);
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const c = new pg.Client({ connectionString: admin.toString() });
  await c.connect();
  const exists = await c.query('select 1 from pg_database where datname = $1', [name]);
  if (exists.rowCount === 0) await c.query(`create database "${name.replace(/"/g, '')}"`);
  await c.end();

  // Platform mode for the migrations: after 0044 the tables are FORCEd and only the platform policy lets data changes through.
  const pool = new pg.Pool({ connectionString: url, options: '-c app.platform=on' });
  await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
  await migrate(drizzle(pool), { migrationsFolder: resolve(dirname(fileURLToPath(import.meta.url)), '../../drizzle') });
  await pool.end();
}
