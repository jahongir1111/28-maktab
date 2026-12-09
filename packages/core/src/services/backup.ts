/**
 * Backups of the database and the uploaded files, and the proof that they can be restored.
 *
 *  1. pg_dump (custom format) inside an exported snapshot, and in the SAME snapshot the number of
 *     rows of every table — so the counts describe exactly what is in the file.
 *  2. The uploads folder as a .tar.gz (file count and bytes recorded). Online-lesson videos stay out
 *     unless BACKUP_VIDEOS=true (their number is recorded in the manifest).
 *  3. A manifest (.json) with sizes, SHA-256 sums, row counts and the last applied migration.
 *  4. Check: `pg_restore --list` reads the whole archive; the sums match.
 *  5. Restore test: the file is restored into a NEW throwaway database (its name always contains
 *     `_restore_test_`), every table's row count and the migration level are compared with the
 *     manifest, the files archive is read through to the end — then that database is dropped.
 *     Only a backup whose restore test passed is shown as usable.
 *
 * Nothing here ever writes to the live database or the live uploads folder: a real restore goes
 * into a new database (scripts/backup.ts restore), and the operator switches DATABASE_URL to it.
 * Backups contain personal data and password hashes: they stay on the server (never downloadable
 * through the website); copying them off the server is the operator's step (README).
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { delimiter, join, relative, resolve, sep } from 'node:path';
import { and, desc, eq, lt } from 'drizzle-orm';
import pg from 'pg';
import * as tar from 'tar';
import { env, PROJECT_ROOT } from '../config.js';
import { asPlatform, db, pool } from '../db/index.js';
import { backupRuns } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { UPLOAD_ROOT } from '../lib/storage.js';
import { RELAY_DIR } from './live-relay.js';
import { schoolHour } from '../lib/time.js';
import { cleanText } from './monitoring.js';
import { alertPlatformOwners } from './platform-alerts.js';

/** Where backups are kept (read at call time: tests point it at a temporary folder). */
export const backupRoot = () => resolve(PROJECT_ROOT, env.BACKUP_DIR);
const STAMP_RE = /^maktab28-(\d{8}-\d{6})\.dump$/;
const LOCK_KEY = 2_028_028_001;
const TOOL_TIMEOUT_MS = 60 * 60_000;

export type Trigger = 'scheduled' | 'manual' | 'cli';
export type Manifest = {
  version: 1;
  stamp: string;
  createdAt: string;
  database: { name: string; serverMajor: number; tables: Record<string, number>; totalRows: number; migration: { id: number; hash: string } | null };
  dump: { file: string; bytes: number; sha256: string; tool: string };
  files: { file: string; bytes: number; sha256: string; count: number; contentBytes: number; skippedVideos?: number } | null;
};

// ---------------------------------------------------------------- tools

function candidates(name: string): string[] {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const dirs: string[] = [];
  if (env.PG_BIN_DIR) dirs.push(env.PG_BIN_DIR);
  dirs.push(...(process.env.PATH ?? '').split(delimiter).filter(Boolean));
  if (process.platform === 'win32') {
    const base = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'PostgreSQL');
    try {
      for (const v of readdirSync(base).sort((a, b) => Number(b) - Number(a))) dirs.push(join(base, v, 'bin'));
    } catch {
      // not installed there
    }
  }
  return dirs.map((d) => join(d, exe));
}

/** pg_dump / pg_restore: PG_BIN_DIR, then PATH, then the usual Windows install folders. */
export function findPgTool(name: 'pg_dump' | 'pg_restore'): string | null {
  return candidates(name).find((p) => existsSync(p)) ?? null;
}

type RunResult = { code: number | null; stdout: string; stderr: string };

function run(cmd: string, args: string[], extraEnv: NodeJS.ProcessEnv = {}, timeoutMs = TOOL_TIMEOUT_MS): Promise<RunResult> {
  return new Promise((done, fail) => {
    const child = spawn(cmd, args, { env: { ...process.env, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => {
      if (stdout.length < 4_000_000) stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d: Buffer) => {
      if (stderr.length < 100_000) stderr += d.toString('utf8');
    });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      fail(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      done({ code, stdout, stderr });
    });
  });
}

async function toolVersion(path: string): Promise<{ text: string; major: number } | null> {
  try {
    const r = await run(path, ['--version'], {}, 15_000);
    const m = /(\d+)(?:\.(\d+))?/.exec(r.stdout);
    return m ? { text: r.stdout.trim(), major: Number(m[1]) } : null;
  } catch {
    return null;
  }
}

/**
 * The database for the tools: the address without the password (a command line is visible to
 * other programs on the machine) and the password in PGPASSWORD.
 */
/** Connection options for platform mode outside the pool (pg_dump, restore checks): every table's platform policy applies. */
export const PLATFORM_PGOPTIONS = '-c app.platform=on';

function connection(url: string, database?: string): { dbUrl: string; env: NodeJS.ProcessEnv; name: string } {
  const u = new URL(url);
  const password = decodeURIComponent(u.password);
  u.password = '';
  if (database) u.pathname = `/${database}`;
  return { dbUrl: u.toString(), env: password ? { PGPASSWORD: password } : {}, name: decodeURIComponent(u.pathname.replace(/^\//, '')) };
}

const toolError = (what: string, r: RunResult) => new Error(`${what}: ${cleanText(r.stderr.trim().split('\n').slice(-3).join(' ') || `exit ${r.code}`, 400)}`);

// ---------------------------------------------------------------- files

function sha256File(path: string): Promise<string> {
  return new Promise((done, fail) => {
    const h = createHash('sha256');
    createReadStream(path)
      .on('data', (d) => h.update(d))
      .on('error', fail)
      .on('end', () => done(h.digest('hex')));
  });
}

/** Storage keys are written with «/»; on Windows the walked paths use «\». */
const keyOf = (root: string, path: string) => relative(root, path).split(sep).join('/');

/**
 * Passing data that is never backed up: a live stream's few-second pieces (services/live-relay.ts) come and
 * go while the archive is made — counting them would fail the completeness check, and they are worthless later.
 */
const TRANSIENT = new RegExp(`^${RELAY_DIR}(/|$)`);

/** Files under `dir` (the ones whose storage key is in `skip` not counted, nor passing data). */
function walk(dir: string, skip: ReadonlySet<string> = new Set(), root = dir): { count: number; bytes: number } {
  let count = 0;
  let bytes = 0;
  if (!existsSync(dir)) return { count, bytes };
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (TRANSIENT.test(keyOf(root, p))) continue;
    if (e.isDirectory()) {
      const sub = walk(p, skip, root);
      count += sub.count;
      bytes += sub.bytes;
    } else if (e.isFile() && !skip.has(keyOf(root, p))) {
      count++;
      bytes += statSync(p).size;
    }
  }
  return { count, bytes };
}

/** Reads a files archive to the end: how many files and bytes it really holds. */
async function readArchive(path: string): Promise<{ count: number; bytes: number }> {
  let count = 0;
  let bytes = 0;
  await tar.t({
    file: path,
    onReadEntry: (entry) => {
      if (entry.type === 'File') {
        count++;
        bytes += entry.size ?? 0;
      }
      entry.resume();
    },
  });
  return { count, bytes };
}

const stampOf = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const names = (stamp: string) => ({ dump: `maktab28-${stamp}.dump`, files: `maktab28-${stamp}.files.tgz`, manifest: `maktab28-${stamp}.json` });

export function readManifest(stamp: string): Manifest | null {
  try {
    return JSON.parse(readFileSync(join(backupRoot(), names(stamp).manifest), 'utf8')) as Manifest;
  } catch {
    return null;
  }
}

/** Backups on disk, newest first (only files this module wrote). */
export function listBackupFiles(): { stamp: string; at: string; dumpBytes: number; filesBytes: number | null }[] {
  if (!existsSync(backupRoot())) return [];
  return readdirSync(backupRoot())
    .map((f) => STAMP_RE.exec(f)?.[1])
    .filter((s): s is string => Boolean(s))
    .sort()
    .reverse()
    .map((stamp) => {
      const n = names(stamp);
      const files = join(backupRoot(), n.files);
      return {
        stamp,
        at: `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(9, 11)}:${stamp.slice(11, 13)}:${stamp.slice(13, 15)}Z`,
        dumpBytes: statSync(join(backupRoot(), n.dump)).size,
        filesBytes: existsSync(files) ? statSync(files).size : null,
      };
    });
}

/** Keeps the newest BACKUP_KEEP backups; removes only files with this module's names. */
export function applyRetention(keep = env.BACKUP_KEEP): string[] {
  const removed: string[] = [];
  for (const b of listBackupFiles().slice(keep)) {
    for (const f of Object.values(names(b.stamp))) {
      const p = join(backupRoot(), f);
      if (existsSync(p)) {
        rmSync(p);
        removed.push(f);
      }
    }
  }
  return removed;
}

// ---------------------------------------------------------------- runs

/**
 * One run at a time, in platform mode: a backup covers every school, so its snapshot, row counts and
 * migration check run as the database owner, outside any school (docs/MULTI_SCHOOL.md).
 */
async function withLock<T>(fn: () => Promise<T>): Promise<T> {
  return asPlatform(async () => {
    const client = await pool.connect();
    try {
      const { rows } = await client.query<{ ok: boolean }>('select pg_try_advisory_lock($1) as ok', [LOCK_KEY]);
      if (!rows[0]?.ok) throw new AppError(409, 'backup_running', 'Zaxira nusxa olinmoqda yoki tekshirilmoqda — tugashini kuting.');
      try {
        return await fn();
      } finally {
        await client.query('select pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => undefined);
      }
    } finally {
      client.release();
    }
  });
}

async function startRun(kind: 'backup' | 'restore_test', trigger: Trigger, startedBy: string | null, file: string | null = null) {
  // A run left "running" by a stopped process is closed first.
  await db
    .update(backupRuns)
    .set({ status: 'failed', error: 'Jarayon to‘xtab qolgan (server qayta ishga tushgan bo‘lishi mumkin)', finishedAt: new Date() })
    .where(and(eq(backupRuns.status, 'running'), lt(backupRuns.startedAt, new Date(Date.now() - 6 * 3_600_000))));
  const [row] = await db.insert(backupRuns).values({ kind, status: 'running', trigger, startedBy, file }).returning({ id: backupRuns.id });
  return row!.id;
}

async function finishRun(id: string, set: Partial<typeof backupRuns.$inferInsert>) {
  await db
    .update(backupRuns)
    .set({ ...set, finishedAt: new Date() })
    .where(eq(backupRuns.id, id));
}

// ---------------------------------------------------------------- backup

export type BackupResult = { ok: true; stamp: string; manifest: Manifest; removed: string[] } | { ok: false; error: string };

/** Takes a backup (database + files), checks the archive and applies retention. Never throws for a failed backup: it is recorded. */
export async function createBackup(trigger: Trigger, startedBy: string | null = null): Promise<BackupResult> {
  return withLock(async () => {
    const id = await startRun('backup', trigger, startedBy);
    // One backup per second at most: never overwrite one taken a moment ago.
    let stamp = stampOf(new Date());
    while (existsSync(join(backupRoot(), names(stamp).dump))) {
      await new Promise((r) => setTimeout(r, 250));
      stamp = stampOf(new Date());
    }
    const n = names(stamp);
    const tmp = { dump: join(backupRoot(), `.${n.dump}.part`), files: join(backupRoot(), `.${n.files}.part`) };
    const snap = await pool.connect();
    try {
      const pgDump = findPgTool('pg_dump');
      const pgRestore = findPgTool('pg_restore');
      if (!pgDump || !pgRestore) {
        throw new Error('pg_dump / pg_restore topilmadi. PostgreSQL mijoz dasturlarini o‘rnating yoki PG_BIN_DIR ni ularning papkasiga yo‘naltiring.');
      }
      const version = await toolVersion(pgDump);
      const serverMajor = Number((await snap.query<{ v: string }>(`select current_setting('server_version_num') as v`)).rows[0]?.v ?? 0) / 10000;
      if (version && version.major < Math.floor(serverMajor)) {
        throw new Error(`pg_dump ${version.major}-versiya, baza esa ${Math.floor(serverMajor)}-versiya: pg_dump baza versiyasidan eski bo‘lmasligi kerak.`);
      }
      mkdirSync(backupRoot(), { recursive: true });

      // One snapshot for the dump and for the row counts.
      await snap.query('begin isolation level repeatable read read only');
      const snapshotId = (await snap.query<{ id: string }>('select pg_export_snapshot() as id')).rows[0]!.id;
      const tables = (
        await snap.query<{ name: string }>(
          `select quote_ident(table_schema) || '.' || quote_ident(table_name) as name from information_schema.tables
           where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema') order by 1`,
        )
      ).rows.map((r) => r.name);
      const counts: Record<string, number> = {};
      for (const t of tables) counts[t] = Number((await snap.query<{ n: string }>(`select count(*) as n from ${t}`)).rows[0]?.n ?? 0);
      const migration = await snap
        .query<{ id: number; hash: string }>('select id, hash from drizzle.__drizzle_migrations order by id desc limit 1')
        .then((r) => r.rows[0] ?? null)
        .catch(() => null);

      const conn = connection(env.DATABASE_URL);
      // The tables are FORCEd (migration 0044): their policies bind the owner too. pg_dump reads them under row
      // level security in platform mode, which every table's platform policy lets see all rows (the counts above).
      const dump = await run(
        pgDump,
        ['--format=custom', '--compress=6', '--no-owner', '--no-privileges', '--enable-row-security', `--snapshot=${snapshotId}`, `--file=${tmp.dump}`, `--dbname=${conn.dbUrl}`],
        { ...conn.env, PGOPTIONS: PLATFORM_PGOPTIONS },
      );
      await snap.query('commit');
      if (dump.code !== 0) throw toolError('pg_dump', dump);

      // The archive must be readable from start to end.
      const list = await run(pgRestore, ['--list', tmp.dump], {}, 10 * 60_000);
      if (list.code !== 0 || !/TABLE DATA/.test(list.stdout)) throw toolError('pg_restore --list', list);

      let files: Manifest['files'] = null;
      if (env.BACKUP_FILES === 'true') {
        // Lesson videos (large) only when asked for; read from the same snapshot as the dump.
        const videos = env.BACKUP_VIDEOS === 'true' ? null : await snap.query<{ key: string }>(`select storage_key as key from files where kind::text = 'lesson_video'`);
        const skip = new Set((videos?.rows ?? []).map((r) => r.key));
        const content = walk(UPLOAD_ROOT, skip);
        mkdirSync(UPLOAD_ROOT, { recursive: true });
        await tar.c(
          {
            gzip: true,
            file: tmp.files,
            cwd: UPLOAD_ROOT,
            portable: true,
            filter: (p) => {
              const key = p.replace(/^\.\//, '');
              return !skip.has(key) && !TRANSIENT.test(key);
            },
          },
          ['.'],
        );
        const read = await readArchive(tmp.files);
        if (read.count < content.count) throw new Error(`Fayllar arxivi to‘liq emas: ${read.count} / ${content.count}`);
        const skippedVideos = [...skip].filter((k) => existsSync(join(UPLOAD_ROOT, k))).length;
        files = { file: n.files, bytes: statSync(tmp.files).size, sha256: await sha256File(tmp.files), count: read.count, contentBytes: read.bytes, skippedVideos };
      }

      const manifest: Manifest = {
        version: 1,
        stamp,
        createdAt: new Date().toISOString(),
        database: {
          name: conn.name,
          serverMajor: Math.floor(serverMajor),
          tables: counts,
          totalRows: Object.values(counts).reduce((a, b) => a + b, 0),
          migration: migration ? { id: Number(migration.id), hash: migration.hash } : null,
        },
        dump: { file: n.dump, bytes: statSync(tmp.dump).size, sha256: await sha256File(tmp.dump), tool: version?.text ?? 'pg_dump' },
        files,
      };
      renameSync(tmp.dump, join(backupRoot(), n.dump));
      if (files) renameSync(tmp.files, join(backupRoot(), n.files));
      writeFileSync(join(backupRoot(), n.manifest), JSON.stringify(manifest, null, 2));
      const removed = applyRetention();
      await finishRun(id, {
        status: 'ok',
        file: n.dump,
        sizeBytes: manifest.dump.bytes + (files?.bytes ?? 0),
        sha256: manifest.dump.sha256,
        details: { tables: tables.length, rows: manifest.database.totalRows, files: files?.count ?? null, filesBytes: files?.contentBytes ?? null, removed: removed.length },
      });
      return { ok: true as const, stamp, manifest, removed };
    } catch (e) {
      await snap.query('rollback').catch(() => undefined);
      for (const p of Object.values(tmp)) rmSync(p, { force: true });
      const error = cleanText(e instanceof Error ? e.message : String(e), 500);
      await finishRun(id, { status: 'failed', error });
      void alertPlatformOwners({ kind: 'platform.backup', title: 'Zaxira nusxa olinmadi', body: error, key: `backup:${id}` });
      return { ok: false as const, error };
    } finally {
      snap.release();
    }
  });
}

// ---------------------------------------------------------------- restore test

export type RestoreTestResult = { ok: boolean; stamp: string; error?: string; tables?: number; rows?: number; files?: number | null; mismatches?: string[]; ms?: number };

/**
 * Restores a backup into a new throwaway database, compares it with the manifest, reads the files
 * archive through, then drops that database. Never touches the live database.
 */
export async function restoreTest(stamp: string | null, trigger: Trigger, startedBy: string | null = null): Promise<RestoreTestResult> {
  return withLock(async () => {
    const chosen = stamp ?? listBackupFiles()[0]?.stamp ?? null;
    const n = chosen ? names(chosen) : null;
    const id = await startRun('restore_test', trigger, startedBy, n?.dump ?? null);
    const started = Date.now();
    const conn = connection(env.DATABASE_URL);
    const target = `${conn.name}_restore_test_${stampOf(new Date()).replace('-', '_')}`
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .slice(-63);
    let created = false;
    try {
      if (!chosen || !n) throw new Error('Tekshiriladigan zaxira nusxa yo‘q.');
      const manifest = readManifest(chosen);
      if (!manifest) throw new Error(`${n.manifest} topilmadi yoki o‘qilmadi.`);
      const pgRestore = findPgTool('pg_restore');
      if (!pgRestore) throw new Error('pg_restore topilmadi (PG_BIN_DIR).');
      const dumpPath = join(backupRoot(), n.dump);
      if ((await sha256File(dumpPath)) !== manifest.dump.sha256) throw new Error('Baza nusxasining SHA-256 yig‘indisi mos emas — fayl buzilgan.');

      if (!target.includes('_restore_test_')) throw new Error('internal: unsafe database name');
      await pool.query(`create database "${target}"`);
      created = true;
      const into = connection(env.DATABASE_URL, target);
      const r = await run(pgRestore, ['--no-owner', '--no-privileges', '--exit-on-error', '--single-transaction', `--dbname=${into.dbUrl}`, dumpPath], into.env);
      if (r.code !== 0) throw toolError('pg_restore', r);

      const client = new pg.Client({
        connectionString: (() => {
          const u = new URL(env.DATABASE_URL);
          u.pathname = `/${target}`;
          return u.toString();
        })(),
        // The restored tables are FORCEd too: count every school's rows (platform mode).
        options: PLATFORM_PGOPTIONS,
      });
      await client.connect();
      const mismatches: string[] = [];
      try {
        for (const [table, expected] of Object.entries(manifest.database.tables)) {
          const got = await client
            .query<{ n: string }>(`select count(*) as n from ${table}`)
            .then((x) => Number(x.rows[0]?.n ?? -1))
            .catch(() => -1);
          if (got !== expected) mismatches.push(`${table}: ${got < 0 ? 'yo‘q' : got} / ${expected}`);
        }
        if (manifest.database.migration) {
          const m = await client
            .query<{ id: number; hash: string }>('select id, hash from drizzle.__drizzle_migrations order by id desc limit 1')
            .then((x) => x.rows[0] ?? null)
            .catch(() => null);
          if (!m || m.hash !== manifest.database.migration.hash) mismatches.push('migratsiya darajasi mos emas');
        }
      } finally {
        await client.end().catch(() => undefined);
      }

      let filesCount: number | null = null;
      if (manifest.files) {
        const p = join(backupRoot(), manifest.files.file);
        if (!existsSync(p)) mismatches.push('fayllar arxivi yo‘q');
        else if ((await sha256File(p)) !== manifest.files.sha256) mismatches.push('fayllar arxivining SHA-256 yig‘indisi mos emas');
        else {
          const read = await readArchive(p);
          filesCount = read.count;
          if (read.count !== manifest.files.count || read.bytes !== manifest.files.contentBytes) mismatches.push(`fayllar: ${read.count} / ${manifest.files.count}`);
        }
      }

      const result: RestoreTestResult = {
        ok: mismatches.length === 0,
        stamp: chosen,
        tables: Object.keys(manifest.database.tables).length,
        rows: manifest.database.totalRows,
        files: filesCount,
        mismatches,
        ms: Date.now() - started,
      };
      await finishRun(id, {
        status: result.ok ? 'ok' : 'failed',
        details: { stamp: chosen, tables: result.tables, rows: result.rows, files: filesCount, mismatches, ms: result.ms },
        error: result.ok ? null : cleanText(`Tiklangan nusxa mos kelmadi: ${mismatches.slice(0, 5).join('; ')}`, 500),
      });
      return result;
    } catch (e) {
      const error = cleanText(e instanceof Error ? e.message : String(e), 500);
      await finishRun(id, { status: 'failed', error, details: { stamp: chosen, ms: Date.now() - started } });
      void alertPlatformOwners({ kind: 'platform.backup', title: 'Zaxirani tiklash sinovi muvaffaqiyatsiz', body: error, key: `restore:${id}` });
      return { ok: false, stamp: chosen ?? '', error };
    } finally {
      if (created && target.includes('_restore_test_')) {
        // WITH (FORCE) needs PostgreSQL 13+; older servers drop it the plain way.
        await pool
          .query(`drop database if exists "${target}" with (force)`)
          .catch(() => pool.query(`drop database if exists "${target}"`))
          .catch((e: unknown) => console.error('[backup] could not drop', target, e instanceof Error ? e.message : e));
      }
    }
  });
}

/** Backup + restore test of that backup (the daily job and the director's button). */
export async function backupAndVerify(trigger: Trigger, startedBy: string | null = null) {
  const backup = await createBackup(trigger, startedBy);
  if (!backup.ok) return { backup, restore: null };
  return { backup, restore: await restoreTest(backup.stamp, trigger, startedBy) };
}

/**
 * The daily job (checked every 10 minutes): at BACKUP_HOUR (school time), once — a scheduled run
 * less than 20 hours old means today's is done.
 */
export async function runScheduledBackup(now = new Date()): Promise<boolean> {
  if (env.BACKUP_HOUR === 'off' || schoolHour(now) !== env.BACKUP_HOUR) return false;
  const [last] = await db
    .select({ at: backupRuns.startedAt })
    .from(backupRuns)
    .where(and(eq(backupRuns.kind, 'backup'), eq(backupRuns.trigger, 'scheduled')))
    .orderBy(desc(backupRuns.startedAt))
    .limit(1);
  if (last && now.getTime() - last.at.getTime() < 20 * 3_600_000) return false;
  await backupAndVerify('scheduled');
  return true;
}

// ---------------------------------------------------------------- status

export async function backupStatus() {
  const [pgDump, pgRestore] = [findPgTool('pg_dump'), findPgTool('pg_restore')];
  const version = pgDump ? await toolVersion(pgDump) : null;
  const runs = await db.select().from(backupRuns).orderBy(desc(backupRuns.startedAt)).limit(30);
  const verified = new Set(runs.filter((r) => r.kind === 'restore_test' && r.status === 'ok').map((r) => r.file));
  const files = listBackupFiles();
  const pick = (kind: string) => runs.find((r) => r.kind === kind && r.status !== 'running') ?? null;
  const shape = (r: (typeof runs)[number] | null) =>
    r && { id: r.id, kind: r.kind, status: r.status, trigger: r.trigger, file: r.file, sizeBytes: r.sizeBytes, details: r.details, error: r.error, startedAt: r.startedAt, finishedAt: r.finishedAt };
  return {
    tools: { pgDump: Boolean(pgDump), pgRestore: Boolean(pgRestore), version: version?.text ?? null },
    config: { dir: env.BACKUP_DIR, keep: env.BACKUP_KEEP, hour: env.BACKUP_HOUR, files: env.BACKUP_FILES === 'true', videos: env.BACKUP_VIDEOS === 'true' },
    running: runs.some((r) => r.status === 'running'),
    lastBackup: shape(pick('backup')),
    lastRestoreTest: shape(pick('restore_test')),
    backups: files.slice(0, 30).map((b) => ({ ...b, verified: verified.has(names(b.stamp).dump) })),
    history: runs.slice(0, 12).map(shape),
  };
}
