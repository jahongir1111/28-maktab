/**
 * Creates the tables (applies pending migrations):   npm run db:migrate
 *
 * If the database named in DATABASE_URL does not exist yet, it is created first — a fresh
 * PostgreSQL install (Windows installer, Docker, Homebrew) then needs no manual `createdb`. That
 * needs the CREATEDB right, which the default "postgres" user has. The website and the bots also
 * apply migrations on start, but they never create a database: a typo there must fail loudly.
 */
import pg from 'pg';
import { env, LOADED_ENV_FILE } from '../config.js';
import { pool } from '../db/index.js';
import { runMigrations } from '../db/migrate.js';
import { errorCode, reportStartupError } from '../lib/startup.js';

/** Database names this script may create: plain identifiers only (quoted below). */
const DB_NAME_RE = /^[A-Za-z0-9_]{1,63}$/;

async function databaseExists(): Promise<boolean> {
  try {
    const client = await pool.connect();
    client.release();
    return true;
  } catch (err) {
    if (errorCode(err) === '3D000') return false;
    throw err;
  }
}

async function createDatabase(): Promise<void> {
  const url = new URL(env.DATABASE_URL);
  const name = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!DB_NAME_RE.test(name)) throw new Error(`Baza nomi «${name}» faqat lotin harf, raqam va _ dan iborat bo‘lsin (DATABASE_URL oxiri)`);
  let lastError: unknown;
  // Connect to a maintenance database with the same credentials to run CREATE DATABASE.
  for (const maintenance of ['postgres', 'template1']) {
    url.pathname = `/${maintenance}`;
    const admin = new pg.Client({ connectionString: url.toString() });
    try {
      await admin.connect();
    } catch (err) {
      lastError = err;
      await admin.end().catch(() => undefined);
      if (errorCode(err) === '3D000') continue;
      throw err;
    }
    try {
      await admin.query(`create database "${name}"`);
      console.log(`[db] baza yaratildi: ${name}`);
    } catch (err) {
      // Created meanwhile by another process: fine.
      if (errorCode(err) !== '42P04') throw err;
    } finally {
      await admin.end().catch(() => undefined);
    }
    return;
  }
  throw lastError;
}

async function main() {
  if (LOADED_ENV_FILE) console.log(`[db] sozlamalar: ${LOADED_ENV_FILE}`);
  if (!(await databaseExists())) await createDatabase();
  await runMigrations();
  console.log('[db] migrations applied — jadvallar tayyor');
}

main()
  .then(() => pool.end())
  .catch(async (err: unknown) => {
    reportStartupError('db', err, { databaseUrl: env.DATABASE_URL });
    await pool.end().catch(() => undefined);
    process.exit(1);
  });
