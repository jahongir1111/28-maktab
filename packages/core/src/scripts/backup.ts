/**
 * Backups from the command line (the server also takes one every day at BACKUP_HOUR).
 *
 *   npm run backup                                   database + files, check, restore test
 *   npm run backup -- --list                         backups on disk (✓ = restore test passed)
 *   npm run backup -- --test [STAMP]                 restore test of a backup (newest by default)
 *   npm run backup -- --restore STAMP --into NEW_DB [--files-into DIR]
 *        restores into a NEW database (refuses an existing one) and, if asked, the files into a NEW
 *        folder; the live database and the live uploads folder are never written. Then point
 *        DATABASE_URL (and UPLOAD_DIR) at them and restart.
 *
 * Docker: docker compose exec site node packages/core/dist/scripts/backup.js [same options]
 * Exit codes: 0 done · 1 failed (the reason is printed).
 */
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { spawn } from 'node:child_process';
import pg from 'pg';
import * as tar from 'tar';
import { env } from '../config.js';
import { asPlatform, pool } from '../db/index.js';
import { UPLOAD_ROOT } from '../lib/storage.js';
import { backupAndVerify, backupRoot, findPgTool, listBackupFiles, PLATFORM_PGOPTIONS, readManifest, restoreTest } from '../services/backup.js';

const { values, positionals } = parseArgs({
  options: {
    list: { type: 'boolean' },
    test: { type: 'boolean' },
    restore: { type: 'string' },
    into: { type: 'string' },
    'files-into': { type: 'string' },
  },
  allowPositionals: true,
  strict: true,
});

const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;

async function tableExists(): Promise<boolean> {
  const r = await pool.query<{ ok: boolean }>(`select to_regclass('public.backup_runs') is not null as ok`);
  return Boolean(r.rows[0]?.ok);
}

function waitFor(cmd: string, args: string[], extraEnv: NodeJS.ProcessEnv): Promise<{ code: number | null; stderr: string }> {
  return new Promise((done, fail) => {
    const child = spawn(cmd, args, { env: { ...process.env, ...extraEnv }, stdio: ['ignore', 'inherit', 'pipe'], windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString('utf8');
    });
    child.on('error', fail);
    child.on('close', (code) => done({ code, stderr }));
  });
}

async function restoreInto(stamp: string, into: string, filesInto: string | undefined) {
  if (!/^[a-z][a-z0-9_]{2,62}$/.test(into)) throw new Error('--into: yangi baza nomi kichik lotin harflari, raqam va _ dan iborat bo‘lsin (3–63 belgi).');
  const manifest = readManifest(stamp);
  if (!manifest) throw new Error(`Zaxira topilmadi: ${stamp} (npm run backup -- --list)`);
  const live = new URL(env.DATABASE_URL);
  if (decodeURIComponent(live.pathname.replace(/^\//, '')) === into) throw new Error('Ishlab turgan bazaning ustiga tiklanmaydi — yangi nom bering.');
  const exists = await pool.query('select 1 from pg_database where datname = $1', [into]);
  if (exists.rowCount) throw new Error(`«${into}» bazasi allaqachon bor — boshqa nom bering (mavjud baza hech qachon ustidan yozilmaydi).`);
  if (filesInto) {
    const dir = resolve(filesInto);
    if (dir === resolve(UPLOAD_ROOT)) throw new Error('--files-into ishlab turgan fayllar papkasi bo‘lmasin — yangi papka bering.');
    if (existsSync(dir) && readdirSync(dir).length > 0) throw new Error(`${dir} bo‘sh emas — yangi yoki bo‘sh papka bering.`);
  }
  const pgRestore = findPgTool('pg_restore');
  if (!pgRestore) throw new Error('pg_restore topilmadi (PG_BIN_DIR).');

  await pool.query(`create database "${into}"`);
  const target = new URL(env.DATABASE_URL);
  const password = decodeURIComponent(target.password);
  target.password = '';
  target.pathname = `/${into}`;
  console.log(`Tiklanmoqda: ${manifest.dump.file} → «${into}» …`);
  const r = await waitFor(
    pgRestore,
    ['--no-owner', '--no-privileges', '--exit-on-error', '--single-transaction', `--dbname=${target.toString()}`, join(backupRoot(), manifest.dump.file)],
    password ? { PGPASSWORD: password } : {},
  );
  if (r.code !== 0) throw new Error(`pg_restore: ${r.stderr.trim().split('\n').slice(-3).join(' ')} — «${into}» bazasi qoldi, uni o‘chirib qayta urinib ko‘ring.`);

  const check = new URL(env.DATABASE_URL);
  check.pathname = `/${into}`;
  // The restored tables are FORCEd (row level security binds the owner too): count every school's rows.
  const client = new pg.Client({ connectionString: check.toString(), options: PLATFORM_PGOPTIONS });
  await client.connect();
  const bad: string[] = [];
  try {
    for (const [table, expected] of Object.entries(manifest.database.tables)) {
      const got = Number((await client.query<{ n: string }>(`select count(*) as n from ${table}`)).rows[0]?.n ?? -1);
      if (got !== expected) bad.push(`${table}: ${got} / ${expected}`);
    }
  } finally {
    await client.end();
  }
  if (bad.length) throw new Error(`Tiklangan baza nusxaga mos emas: ${bad.slice(0, 5).join('; ')}`);
  console.log(`✓ Baza tiklandi: ${Object.keys(manifest.database.tables).length} jadval, ${manifest.database.totalRows} qator — nusxadagi bilan bir xil.`);

  if (filesInto && manifest.files) {
    const dir = resolve(filesInto);
    mkdirSync(dir, { recursive: true });
    await tar.x({ file: join(backupRoot(), manifest.files.file), cwd: dir });
    console.log(`✓ Fayllar tiklandi: ${manifest.files.count} ta → ${dir}`);
  }
  console.log('\nKeyingi qadam: sayt va botni to‘xtating, ularning sozlamasida');
  console.log(`  DATABASE_URL ni «${into}» bazasiga${filesInto ? ' va UPLOAD_DIR ni yangi papkaga' : ''} o‘zgartiring, so‘ng qayta ishga tushiring.`);
  console.log('Eski baza o‘chirilmaydi — hammasi joyida ekaniga ishonch hosil qilgach, uni o‘zingiz o‘chirasiz.');
}

async function main() {
  if (!(await tableExists())) throw new Error('backup_runs jadvali yo‘q: avval saytni bir marta ishga tushiring yoki npm run db:migrate bajaring.');
  if (values.list) {
    const items = listBackupFiles();
    if (items.length === 0) return console.log(`Zaxira nusxa yo‘q (${backupRoot()}).`);
    const verified = new Set((await pool.query<{ file: string }>(`select file from backup_runs where kind = 'restore_test' and status = 'ok'`)).rows.map((r) => r.file));
    for (const b of items) {
      const mark = verified.has(`maktab28-${b.stamp}.dump`) ? '✓ tiklash sinovidan o‘tgan' : '· tiklash sinovi yo‘q';
      console.log(`${b.stamp}  baza ${mb(b.dumpBytes)}${b.filesBytes === null ? '' : `, fayllar ${mb(b.filesBytes)}`}  ${mark}`);
    }
    return;
  }
  if (values.test) {
    const stamp = positionals[0] ?? null;
    if (stamp && !/^\d{8}-\d{6}$/.test(stamp)) throw new Error(`Zaxira belgisi YYYYMMDD-HHMMSS ko‘rinishida bo‘lsin (npm run backup -- --list): ${stamp}`);
    const res = await restoreTest(stamp, 'cli');
    if (!res.ok) throw new Error(`Tiklash sinovi o‘tmadi (${res.stamp || '—'}): ${res.error ?? res.mismatches?.join('; ')}`);
    return console.log(`✓ Tiklash sinovi o‘tdi: ${res.stamp} — ${res.tables} jadval, ${res.rows} qator${res.files === null || res.files === undefined ? '' : `, ${res.files} fayl`} (${res.ms} ms).`);
  }
  if (values.restore) {
    if (!values.into) throw new Error('--into YANGI_BAZA kerak.');
    return restoreInto(values.restore, values.into, values['files-into']);
  }
  const { backup, restore } = await backupAndVerify('cli');
  if (!backup.ok) throw new Error(`Zaxira nusxa olinmadi: ${backup.error}`);
  const m = backup.manifest;
  console.log(`✓ Zaxira nusxa: ${join(backupRoot(), m.dump.file)} (${mb(m.dump.bytes)}; ${Object.keys(m.database.tables).length} jadval, ${m.database.totalRows} qator)`);
  if (m.files) console.log(`✓ Fayllar: ${join(backupRoot(), m.files.file)} (${m.files.count} ta, ${mb(m.files.bytes)})`);
  if (backup.removed.length) console.log(`Eskilari o‘chirildi (BACKUP_KEEP=${env.BACKUP_KEEP}): ${backup.removed.length} ta fayl`);
  if (!restore?.ok) throw new Error(`Tiklash sinovi o‘tmadi: ${restore?.error ?? restore?.mismatches?.join('; ')}`);
  console.log(`✓ Tiklash sinovi o‘tdi: yangi bazaga tiklandi, ${restore.tables} jadval va ${restore.rows} qator mos keldi (${restore.ms} ms); sinov bazasi o‘chirildi.`);
}

// Platform mode (as the database owner, outside any school): creating a database and reading the backup
// records are the owner's work — under row level security a school connection runs as m28_app, which may not.
asPlatform(main)
  .then(() => pool.end())
  .catch(async (e: unknown) => {
    console.error(`✗ ${e instanceof Error ? e.message : String(e)}`);
    await pool.end().catch(() => undefined);
    process.exit(1);
  });
