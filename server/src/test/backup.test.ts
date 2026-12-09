import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as tar from 'tar';
import { count, eq } from 'drizzle-orm';
import { env } from '@m28/core/config.js';
import { db, pool } from '@m28/core/db/index.js';
import { auditLogs, backupRuns, files, users } from '@m28/core/db/schema.js';
import { storagePath, UPLOAD_ROOT } from '@m28/core/lib/storage.js';
import { applyRetention, backupAndVerify, backupRoot, createBackup, listBackupFiles, readManifest, restoreTest } from '@m28/core/services/backup.js';
import { RELAY_DIR } from '@m28/core/services/live-relay.js';
import { json, makeApp, resetData, userClient } from './helpers.js';

/**
 * Backups for real: pg_dump of the TEST database and the TEST uploads folder into a temporary
 * folder, restore tests into throwaway databases (dropped afterwards), retention, a damaged file.
 */
let app: FastifyInstance;
let dir = '';
beforeAll(async () => {
  app = await makeApp();
  dir = mkdtempSync(join(tmpdir(), 'm28-backups-'));
  env.BACKUP_DIR = dir;
});
afterAll(async () => {
  rmSync(dir, { recursive: true, force: true });
  await app.close();
  await pool.end();
});
beforeEach(async () => {
  await resetData();
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  env.BACKUP_KEEP = 14;
  env.BACKUP_FILES = 'true';
  env.BACKUP_VIDEOS = 'false';
});

const leftovers = async () => (await pool.query<{ datname: string }>(`select datname from pg_database where datname like '%\\_restore\\_test\\_%'`)).rows.map((r) => r.datname);

describe('backups', () => {
  it('takes a backup of the database and the files, and proves it restores; the live data is untouched', async () => {
    const admin = await userClient(app, 'admin', 'admin1');
    await userClient(app, 'teacher', 'teacher1');
    mkdirSync(join(UPLOAD_ROOT, 'qa'), { recursive: true });
    writeFileSync(join(UPLOAD_ROOT, 'qa', 'backup-test.txt'), 'TEST-ONLY file for the backup test');
    const [before] = await db.select({ n: count() }).from(users);

    const { backup, restore } = await backupAndVerify('manual', admin.user.id);
    expect(backup.ok, JSON.stringify(backup)).toBe(true);
    if (!backup.ok) return;
    expect(backup.manifest.database.tables['public.users']).toBe(2);
    expect(backup.manifest.database.migration?.hash).toEqual(expect.any(String));
    expect(backup.manifest.files?.count).toBeGreaterThanOrEqual(1);
    expect(backup.manifest.dump.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(restore).toMatchObject({ ok: true, stamp: backup.stamp, mismatches: [] });
    expect(restore?.rows).toBe(backup.manifest.database.totalRows);

    // The throwaway database is gone; the live one is as it was.
    expect(await leftovers()).toEqual([]);
    const [after] = await db.select({ n: count() }).from(users);
    expect(after?.n).toBe(before?.n);
    const runs = await db.select().from(backupRuns).orderBy(backupRuns.startedAt);
    expect(runs.map((r) => [r.kind, r.status, r.trigger])).toEqual([
      ['backup', 'ok', 'manual'],
      ['restore_test', 'ok', 'manual'],
    ]);
    // The manifest never holds a password or the database address.
    const manifestText = readFileSync(join(backupRoot(), `maktab28-${backup.stamp}.json`), 'utf8');
    expect(manifestText).not.toContain('postgres://');

    // The director sees it as a verified backup; a teacher sees nothing.
    const status = json(await admin.client.get('/api/admin/backups'));
    expect(status).toMatchObject({ tools: { pgDump: true, pgRestore: true }, running: false, lastBackup: { status: 'ok' }, lastRestoreTest: { status: 'ok' } });
    expect(status.backups).toEqual([expect.objectContaining({ stamp: backup.stamp, verified: true })]);
    const teacher = await userClient(app, 'teacher', 'teacher2');
    expect((await teacher.client.get('/api/admin/backups')).statusCode).toBe(403);
    expect((await teacher.client.post('/api/admin/backups')).statusCode).toBe(403);
  });

  it('online-lesson videos stay out of the files archive unless BACKUP_VIDEOS=true (14 kept copies could fill the disk)', async () => {
    const stored = async (kind: 'lesson_video' | 'library', name: string) => {
      const key = `2026/11/${randomUUID()}`;
      mkdirSync(dirname(storagePath(key)), { recursive: true });
      writeFileSync(storagePath(key), `TEST-ONLY ${name}`);
      await db.insert(files).values({ kind, originalName: name, mime: kind === 'lesson_video' ? 'video/mp4' : 'application/pdf', sizeBytes: 20, sha256: 'x', storageKey: key });
      return key;
    };
    const video = await stored('lesson_video', 'dars.mp4');
    const book = await stored('library', 'kitob.pdf');
    // A live stream's passing pieces (services/live-relay.ts) are never backed up.
    mkdirSync(join(UPLOAD_ROOT, RELAY_DIR, 'room'), { recursive: true });
    writeFileSync(join(UPLOAD_ROOT, RELAY_DIR, 'room', '0.bin'), 'TEST-ONLY live piece');
    const entries = async (archive: string) => {
      const names: string[] = [];
      await tar.t({ file: join(backupRoot(), archive), onReadEntry: (e) => void names.push(e.path.replace(/^\.\//, '')) });
      return names;
    };

    const without = await createBackup('manual');
    expect(without.ok, JSON.stringify(without)).toBe(true);
    if (!without.ok) return;
    expect(without.manifest.files?.skippedVideos).toBe(1);
    const a = await entries(without.manifest.files!.file);
    expect(a).toContain(book);
    expect(a).not.toContain(video);
    expect(a.some((n) => n.startsWith(RELAY_DIR))).toBe(false);
    expect((await restoreTest(without.stamp, 'manual')).ok).toBe(true);

    env.BACKUP_VIDEOS = 'true';
    await new Promise((r) => setTimeout(r, 1100)); // a new stamp
    const withVideos = await createBackup('manual');
    expect(withVideos.ok, JSON.stringify(withVideos)).toBe(true);
    if (!withVideos.ok) return;
    expect(withVideos.manifest.files?.skippedVideos).toBe(0);
    expect(await entries(withVideos.manifest.files!.file)).toEqual(expect.arrayContaining([book, video]));
  });

  it('a damaged or different file fails the restore test (and says why)', async () => {
    await userClient(app, 'admin', 'admin1');
    const b = await createBackup('cli');
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    // The manifest says there were more users than the file holds → mismatch is reported.
    const manifestPath = join(backupRoot(), `maktab28-${b.stamp}.json`);
    const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
    m.database.tables['public.users'] = 99;
    writeFileSync(manifestPath, JSON.stringify(m));
    const mismatch = await restoreTest(b.stamp, 'cli');
    expect(mismatch.ok).toBe(false);
    expect(mismatch.mismatches).toEqual(['public.users: 1 / 99']);

    // A changed byte in the dump: caught by the checksum before anything is restored.
    const dumpPath = join(backupRoot(), `maktab28-${b.stamp}.dump`);
    const bytes = readFileSync(dumpPath);
    bytes[bytes.length - 10] = (bytes[bytes.length - 10]! + 1) % 256;
    writeFileSync(dumpPath, bytes);
    const damaged = await restoreTest(b.stamp, 'cli');
    expect(damaged).toMatchObject({ ok: false });
    expect(damaged.error).toContain('SHA-256');
    expect(await leftovers()).toEqual([]);
    const failed = await db.select().from(backupRuns).where(eq(backupRuns.kind, 'restore_test'));
    expect(failed.map((r) => r.status)).toEqual(['failed', 'failed']);
  });

  it('keeps only the newest BACKUP_KEEP backups (and touches no other file)', async () => {
    await userClient(app, 'admin', 'admin1');
    writeFileSync(join(dir, 'notes.txt'), 'not a backup');
    env.BACKUP_FILES = 'false';
    for (let i = 0; i < 3; i++) expect((await createBackup('cli')).ok).toBe(true);
    expect(listBackupFiles()).toHaveLength(3);
    env.BACKUP_KEEP = 2;
    const oldest = listBackupFiles().at(-1)!.stamp;
    const removed = applyRetention();
    expect(removed).toEqual([`maktab28-${oldest}.dump`, `maktab28-${oldest}.json`]);
    expect(listBackupFiles().map((b) => b.stamp)).not.toContain(oldest);
    expect(readFileSync(join(dir, 'notes.txt'), 'utf8')).toBe('not a backup');
    expect(readManifest(oldest)).toBeNull();
  });

  it('without pg_dump the backup fails honestly and the button says why', async () => {
    const admin = await userClient(app, 'admin', 'admin1');
    const path = process.env.PATH;
    const bin = env.PG_BIN_DIR;
    process.env.PATH = '';
    env.PG_BIN_DIR = join(dir, 'no-tools-here');
    try {
      const b = await createBackup('manual');
      expect(b).toMatchObject({ ok: false });
      if (!b.ok) expect(b.error).toContain('pg_dump / pg_restore topilmadi');
      const res = await admin.client.post('/api/admin/backups');
      expect([res.statusCode, json(res).error.code]).toEqual([503, 'backup_tools_missing']);
      expect(json(await admin.client.get('/api/admin/backups'))).toMatchObject({ tools: { pgDump: false }, lastBackup: { status: 'failed' } });
    } finally {
      process.env.PATH = path;
      env.PG_BIN_DIR = bin;
    }
  });

  it('the director starts one from the website; the page follows it to the end', async () => {
    const admin = await userClient(app, 'admin', 'admin1');
    const res = await admin.client.post('/api/admin/backups');
    expect(res.statusCode).toBe(202);
    let status = json(await admin.client.get('/api/admin/backups'));
    for (let i = 0; i < 200 && (status.running || !status.lastRestoreTest); i++) {
      await new Promise((r) => setTimeout(r, 100));
      status = json(await admin.client.get('/api/admin/backups'));
    }
    expect(status).toMatchObject({ running: false, lastBackup: { status: 'ok', trigger: 'manual' }, lastRestoreTest: { status: 'ok' } });
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.action, 'backup.manual'));
    expect(logs.map((l) => l.actorId)).toEqual([admin.user.id]);
  });
});
