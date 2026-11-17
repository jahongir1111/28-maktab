import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { auditLogs, classes, users } from '@m28/core/db/schema.js';
import { waitForJob } from '@m28/core/services/imports.js';
import { json, makeApp, resetData, userClient } from './helpers.js';

/** Correcting rows in the import preview: fix a cell or exclude a row, then check again (TEST-ONLY data). */
let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(resetData);

const csv = (rows: string[][]) => Buffer.from(rows.map((r) => r.join(';')).join('\n'), 'utf8');

describe('import row correction', () => {
  it('a wrong cell is fixed in the preview, a row is excluded (and shown as such), then the import is saved', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const up = await admin.upload('/api/admin/imports', { kind: 'students' }, [
      {
        name: 'oquvchilar.csv',
        data: csv([
          ['F.I.Sh.', 'Sinf'],
          ['Abdullayev Anvar', '7-A'],
          ['Botirova Barno', '15-Z'],
          ['Test Qatori', '7-A'],
        ]),
      },
    ]);
    expect(up.statusCode, up.body).toBe(201);
    const id = json(up).job.id as string;
    let job = json(await admin.get(`/api/admin/imports/${id}`)).job;
    expect(job.report.totals).toMatchObject({ create: 2, error: 1 });

    // The bad row: fetched with its columns, corrected, checked again.
    const at = json(await admin.get(`/api/admin/imports/${id}/rows?row=3`));
    expect(at.columns.map((c: { key: string }) => c.key)).toContain('className');
    expect(at.issues).toEqual([expect.objectContaining({ level: 'error', message: expect.stringContaining('15-Z') })]);
    expect(at.items).toEqual([{ index: 1, sheet: expect.any(String), row: '3', excluded: false, values: { fullName: 'Botirova Barno', className: '15-Z' } }]);
    job = json(await admin.patch(`/api/admin/imports/${id}/rows/1`, { values: { className: '7-B' } })).job;
    expect(job.report.totals).toMatchObject({ create: 3, error: 0 });
    expect(job.report.extras.newClasses).toEqual(['7-A', '7-B']);

    // A test row is excluded: still listed, as skipped; it can be brought back.
    job = json(await admin.patch(`/api/admin/imports/${id}/rows/2`, { excluded: true })).job;
    expect(job.report.totals).toMatchObject({ create: 2, skip: 1, rows: 3 });
    expect(job.report.preview.find((p: { row: number }) => p.row === 4)).toMatchObject({ action: 'skip', summary: 'Ma’muriyat bu qatorni importdan chiqarib qo‘ydi' });
    expect(json(await admin.patch(`/api/admin/imports/${id}/rows/2`, { excluded: false })).job.report.totals.create).toBe(3);
    await admin.patch(`/api/admin/imports/${id}/rows/2`, { excluded: true });

    // Unknown columns are refused; the audit log keeps which columns changed, not the values.
    expect((await admin.patch(`/api/admin/imports/${id}/rows/1`, { values: { password: 'x' } })).statusCode).toBe(400);
    expect((await admin.patch(`/api/admin/imports/${id}/rows/99`, { values: { className: '7-A' } })).statusCode).toBe(404);
    const edits = await db.select().from(auditLogs).where(eq(auditLogs.action, 'import.edit_row'));
    expect(edits[0]?.meta).toMatchObject({ row: '3', columns: ['className'] });
    expect(JSON.stringify(edits)).not.toContain('Botirova');

    // Saved as corrected: Botirova in 7-B, the excluded row not imported.
    expect((await admin.post(`/api/admin/imports/${id}/commit`)).statusCode).toBe(202);
    await waitForJob(id);
    expect(json(await admin.get(`/api/admin/imports/${id}`)).job.status).toBe('committed');
    const barno = await db.query.users.findFirst({ where: eq(users.fullName, 'Botirova Barno') });
    expect(barno).toBeTruthy();
    expect((await db.select().from(classes)).map((c) => c.name).sort()).toEqual(['7-A', '7-B']);
    expect(await db.query.users.findFirst({ where: eq(users.fullName, 'Test Qatori') })).toBeUndefined();

    // After saving, rows cannot be edited; and only the school's administrators can do it.
    expect((await admin.patch(`/api/admin/imports/${id}/rows/0`, { values: { className: '7-C' } })).statusCode).toBe(409);
    const teacher = await userClient(app, 'teacher', 'teacher1');
    expect((await teacher.client.get(`/api/admin/imports/${id}/rows?row=2`)).statusCode).toBe(403);
  });
});

describe('deleting an account', () => {
  it('only an unused account is deleted; a used one must be deactivated; admins and oneself never', async () => {
    const admin = await userClient(app, 'admin', 'admin1');
    // userClient signs the account in; an account made but never used has no sign-in.
    const unused = await userClient(app, 'student', 'student-unused', { fullName: 'Ishlatilmagan Hisob' });
    await db.update(users).set({ lastLoginAt: null }).where(eq(users.id, unused.user.id));
    const res = await admin.client.del(`/api/admin/users/${unused.user.id}`);
    expect(res.statusCode, res.body).toBe(200);
    expect(await db.query.users.findFirst({ where: eq(users.id, unused.user.id) })).toBeUndefined();
    const log = await db.select().from(auditLogs).where(eq(auditLogs.action, 'user.delete'));
    expect(log[0]?.meta).toEqual({ role: 'student', login: 'student-unused' });

    // This one signed in: it is in use.
    const used = await userClient(app, 'student', 'student-used', { fullName: 'Ishlatilgan Hisob' });
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, used.user.id));
    const refused = await admin.client.del(`/api/admin/users/${used.user.id}`);
    expect([refused.statusCode, json(refused).error.code]).toEqual([409, 'account_in_use']);
    expect(json(refused).error.message).toBe('Ishlatilgan Hisob hisobini o‘chirib bo‘lmaydi: tizimga kirgan. Tarix saqlanishi uchun hisobni faolsizlantiring.');

    const otherAdmin = await userClient(app, 'admin', 'admin2');
    expect((await admin.client.del(`/api/admin/users/${otherAdmin.user.id}`)).statusCode).toBe(409);
    expect((await admin.client.del(`/api/admin/users/${admin.user.id}`)).statusCode).toBe(400);
    const teacher = await userClient(app, 'teacher', 'teacher1');
    expect((await teacher.client.del(`/api/admin/users/${used.user.id}`)).statusCode).toBe(403);
  });
});

describe('ambiguous students in a file', () => {
  it('two namesakes in one class need the login; a namesake in another class is flagged with how to decide', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const cls = json(await admin.post('/api/admin/classes', { name: '7-A', gradeLevel: 7 })).item;
    const other = json(await admin.post('/api/admin/classes', { name: '8-B', gradeLevel: 8 })).item;
    await userClient(app, 'student', 'aliyev.vali', { fullName: 'Aliyev Vali', classId: cls.id });
    await userClient(app, 'student', 'aliyev.vali2', { fullName: 'Aliyev Vali', classId: cls.id });
    await userClient(app, 'student', 'karimov.olim', { fullName: 'Karimov Olim', classId: other.id });
    const up = await admin.upload('/api/admin/imports', { kind: 'students' }, [
      {
        name: 'oquvchilar.csv',
        data: csv([
          ['F.I.Sh.', 'Sinf', 'Guruh'],
          ['Aliyev Vali', '7-A', '1'],
          ['Karimov Olim', '7-A', ''],
        ]),
      },
    ]);
    const job = json(up).job;
    await waitForJob(job.id);
    const report = json(await admin.get(`/api/admin/imports/${job.id}`)).job.report;
    expect(report.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          level: 'error',
          message: '7-A sinfida «Aliyev Vali» ismli 2 ta o‘quvchi bor — qaysi biri ekanini aniqlab bo‘lmaydi',
          suggestion: '«Login» ustuniga loginni yozing: aliyev.vali yoki aliyev.vali2',
        }),
        expect.objectContaining({ level: 'warning', suggestion: expect.stringContaining('karimov.olim') }),
      ]),
    );
    // Nothing is decided for the director: the ambiguous row is not imported, no group is guessed.
    expect(report.totals).toMatchObject({ error: 1, create: 1 });
  });
});
