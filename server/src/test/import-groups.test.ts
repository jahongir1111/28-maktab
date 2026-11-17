import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import writeXlsxFile from 'write-excel-file/node';
import readXlsxFile from 'read-excel-file/node';
import { eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { classGroupMembers, classGroups, scheduleEntries, teachingAssignments } from '@m28/core/db/schema.js';
import { waitForJob } from '@m28/core/services/imports.js';
import { type Client, json, makeApp, resetData, userClient } from './helpers.js';

/** XLSX/CSV import with class groups: separation, conflicts, row-level report, safe re-import (TEST-ONLY data). */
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

async function importAndCommit(admin: Client, file: { name: string; data: Buffer }, kind?: string) {
  const up = await admin.upload('/api/admin/imports', kind ? { kind } : {}, [file]);
  expect(up.statusCode, up.body).toBe(201);
  const job = json(up).job;
  await waitForJob(job.id);
  const ready = json(await admin.get(`/api/admin/imports/${job.id}`)).job;
  return {
    job: ready,
    commit: async () => {
      const c = await admin.post(`/api/admin/imports/${job.id}/commit`);
      expect(c.statusCode, c.body).toBe(202);
      await waitForJob(job.id);
      return json(await admin.get(`/api/admin/imports/${job.id}`)).job;
    },
  };
}

describe('import with class groups', () => {
  it('students: the «Guruh» column puts each student in a group; a re-import changes nothing; a new group is an explicit move', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const file = csv([
      ['F.I.Sh.', 'Sinf', 'Guruh'],
      ['Abdullayev Anvar', '7-A', '1'],
      ['Botirova Barno', '7-A', '1-guruh'],
      ['Valiyev Vali', '7-A', 'II guruh'],
      ['Gulomova Gulnora', '7-A', ''],
      ['Davronov Doston', '7 A', 'группа 2'],
    ]);
    const first = await importAndCommit(admin, { name: 'oquvchilar-guruh.csv', data: file });
    expect(first.job.report.totals).toMatchObject({ create: 5, error: 0 });
    expect(first.job.report.extras.newGroups).toEqual(['7-A · 1-guruh', '7-A · 2-guruh']);
    const done = await first.commit();
    expect(done.result.created).toMatchObject({ students: 5, groups: 2 });
    const cls = json(await admin.get('/api/admin/classes')).items[0];
    const view = json(await admin.get(`/api/admin/classes/${cls.id}/groups`));
    expect(view.students.map((s: { fullName: string; groups: { name: string }[] }) => [s.fullName, s.groups[0]?.name ?? null])).toEqual([
      ['Abdullayev Anvar', '1-guruh'],
      ['Botirova Barno', '1-guruh'],
      ['Davronov Doston', '2-guruh'],
      ['Gulomova Gulnora', null],
      ['Valiyev Vali', '2-guruh'],
    ]);

    // The same file again: nothing to create or change.
    const again = await importAndCommit(admin, { name: 'oquvchilar-guruh-2.csv', data: file });
    expect(again.job.report.totals).toMatchObject({ create: 0, update: 0, skip: 5 });

    // Valiyev moves to 1-guruh: shown as an update in the preview; an empty cell keeps a group.
    const moved = await importAndCommit(admin, {
      name: 'oquvchilar-guruh-3.csv',
      data: csv([
        ['F.I.Sh.', 'Sinf', 'Guruh'],
        ['Valiyev Vali', '7-A', '1-guruh'],
        ['Abdullayev Anvar', '7-A', ''],
      ]),
    });
    expect(moved.job.report.totals).toMatchObject({ update: 1, skip: 1 });
    expect(moved.job.report.preview.find((p: { action: string }) => p.action === 'update').summary).toContain('guruh: 2-guruh → 1-guruh');
    await moved.commit();
    const g = await db.select({ name: classGroups.name }).from(classGroupMembers).innerJoin(classGroups, eq(classGroups.id, classGroupMembers.groupId));
    expect(g.filter((x) => x.name === '1-guruh')).toHaveLength(3);
  });

  it('students: an old file with the class in a «Guruh» column still imports', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const { job } = await importAndCommit(
      admin,
      {
        name: 'eski.csv',
        data: csv([
          ['F.I.Sh.', 'Guruh'],
          ['Abdullayev Anvar', '5-B'],
        ]),
      },
      'students',
    );
    expect(job.report.totals).toMatchObject({ create: 1, error: 0 });
    expect(job.report.issues[0]).toMatchObject({ level: 'warning', message: '«Guruh» ustunidagi «5-B» sinf deb olindi (faylda «Sinf» ustuni yo‘q)' });
  });

  it('timetable: group lessons in one cell are separated; ambiguous and clashing rows are reported with a suggestion; the report downloads as Excel', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    await userClient(app, 'teacher', 'karimova', { fullName: 'Karimova Nodira' });
    await userClient(app, 'teacher', 'aliyev', { fullName: 'Aliyev Bobur' });
    await userClient(app, 'teacher', 'sodiqov', { fullName: 'Sodiqov Murod' });
    const xlsx = await writeXlsxFile([
      ['Kun', '№', '7-A', '7-B'],
      ['Dushanba', '1', 'Ingliz tili (1-guruh) Karimova N. 204 / Ingliz tili (2-guruh) Aliyev B. 205', 'Matematika\nSodiqov M.'],
      // Same teacher for both groups at the same time → clash.
      [null, '2', 'Informatika\n1-gr: Karimova N. (301)\n2-gr: Karimova N. (302)', null],
      // Two lessons, no groups → never merged or guessed.
      [null, '3', 'Matematika / Sodiqov M. ; Fizika / Aliyev B.', null],
      ['Seshanba', '1', 'Matematika\nSodiqov M.', 'Fizika\nAliyev Bahodir'],
    ]).toBuffer();
    const { job, commit } = await importAndCommit(admin, { name: 'jadval-guruhlar.xlsx', data: xlsx }, 'timetable');
    const issues = job.report.issues as { row: number; message: string; suggestion?: string; className?: string; group?: string; subject?: string; sheet?: string; level: string }[];
    const clash = issues.find((i) => i.message.includes('ikki guruhda'));
    expect(clash).toMatchObject({ className: '7-A', group: '1-guruh', subject: 'Informatika', suggestion: expect.stringContaining('boshqa o‘qituvchi') });
    expect(clash!.message).toBe('O‘qituvchi Karimova Nodira bir vaqtda ikki guruhda: 7-A (1-guruh) va 7-A (2-guruh) (3-qator)');
    const teacher = issues.find((i) => i.message.includes('Aliyev Bahodir'));
    expect(teacher).toMatchObject({ level: 'error', suggestion: expect.stringContaining('Aliyev Bobur') });
    expect(job.report.totals).toMatchObject({ create: 4 });
    expect(job.report.extras.newGroups).toEqual(['7-A · 1-guruh', '7-A · 2-guruh']);

    // The Excel report: one line per problem with file, sheet, row, class, group, subject, error, suggestion.
    const res = await admin.get(`/api/admin/imports/${job.id}/issues.xlsx`);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    const sheet = await readXlsxFile(res.rawPayload);
    const rows = (Array.isArray(sheet[0]) ? sheet : (sheet as unknown as { data: unknown[][] }[])[0]!.data) as unknown[][];
    expect(rows[0]).toEqual(['Fayl', 'Varaq', 'Qator', 'Sinf', 'Guruh', 'Fan', 'Ustun', 'Daraja', 'Xato', 'Tavsiya']);
    const clashLine = rows.find((r) => String(r[8]).includes('ikki guruhda'));
    expect(clashLine?.slice(0, 6)).toEqual(['jadval-guruhlar.xlsx', 'Sheet1', 3, '7-A', '1-guruh', 'Informatika']);

    const done = await commit();
    expect(done.result.created).toMatchObject({ lessons: 4, groups: 2 });
    const entries = await db
      .select({ groupId: scheduleEntries.groupId, assignmentGroup: teachingAssignments.groupId })
      .from(scheduleEntries)
      .innerJoin(teachingAssignments, eq(teachingAssignments.id, scheduleEntries.assignmentId));
    expect(entries.filter((e) => e.groupId)).toHaveLength(2);
    expect(entries.every((e) => e.groupId === e.assignmentGroup)).toBe(true);

    // Importing the same timetable again: the same lessons, no duplicates.
    const again = await importAndCommit(admin, { name: 'jadval-guruhlar-2.xlsx', data: xlsx }, 'timetable');
    expect(again.job.report.extras.newGroups).toEqual([]);
    await again.commit();
    expect(await db.select().from(scheduleEntries)).toHaveLength(4);
    expect(await db.select().from(classGroups)).toHaveLength(2);
  });

  it('divisions: a group of another division is added next to the student’s group; two divisions in one slot are refused', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    await userClient(app, 'teacher', 'karimova', { fullName: 'Karimova Nodira' });
    await userClient(app, 'teacher', 'sodiqov', { fullName: 'Sodiqov Murod' });
    const first = await importAndCommit(admin, {
      name: 'oquvchilar.csv',
      data: csv([
        ['F.I.Sh.', 'Sinf', 'Guruh'],
        ['Abdullayev Anvar', '7-A', '1-guruh'],
        ['Botirova Barno', '7-A', '2-guruh'],
      ]),
    });
    await first.commit();
    const cls = json(await admin.get('/api/admin/classes')).items[0];
    await admin.post(`/api/admin/classes/${cls.id}/groups`, { name: 'O‘g‘il bolalar', division: 'Texnologiya' });
    // Anvar joins the boys' group: shown as an addition, his 1-guruh stays.
    const second = await importAndCommit(admin, {
      name: 'texnologiya.csv',
      data: csv([
        ['F.I.Sh.', 'Sinf', 'Guruh'],
        ['Abdullayev Anvar', '7-A', 'O‘g‘il bolalar'],
      ]),
    });
    expect(second.job.report.preview[0].summary).toContain('· O‘g‘il bolalar');
    expect(second.job.report.preview[0].summary).not.toContain('→');
    await second.commit();
    const anvar = json(await admin.get(`/api/admin/classes/${cls.id}/groups`)).students.find((x: { fullName: string }) => x.fullName === 'Abdullayev Anvar');
    expect(anvar.groups.map((g: { name: string; division: string }) => `${g.division}:${g.name}`)).toEqual(['Asosiy:1-guruh', 'Texnologiya:O‘g‘il bolalar']);

    // One slot with 1-guruh (Asosiy) and the boys (Texnologiya): both lessons are refused, with the reason.
    const { job } = await importAndCommit(
      admin,
      {
        name: 'jadval.csv',
        data: csv([
          ['Sinf', 'Kun', 'Dars', 'Fan', 'O‘qituvchi', 'Xona', 'Guruh'],
          ['7-A', 'Dushanba', '1', 'Ingliz tili', 'Karimova N.', '204', '1-guruh'],
          ['7-A', 'Dushanba', '1', 'Texnologiya', 'Sodiqov M.', 'Ustaxona', 'O‘g‘il bolalar'],
          ['7-A', 'Dushanba', '2', 'Ingliz tili', 'Karimova N.', '204', '1-guruh'],
        ]),
      },
      'timetable',
    );
    const division = job.report.issues.filter((i: { column: string; message: string }) => i.column === 'group' || i.message.includes('bo‘linish'));
    expect(division).toHaveLength(2);
    expect(division[0]).toMatchObject({ level: 'error', suggestion: expect.stringContaining('bitta bo‘linish') });
    expect(division[0].message).toBe('7-A (1-guruh) va 7-A (O‘g‘il bolalar) bir vaqtda: guruhlar turli bo‘linishda («Asosiy», «Texnologiya») — bir o‘quvchi ikkalasida bo‘lishi mumkin (3-qator)');
    expect(job.report.totals).toMatchObject({ create: 1, error: 2 });
  });

  it('timetable: a group lesson cannot share a slot with a whole-class lesson (flat file with a «Guruh» column)', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    await userClient(app, 'teacher', 'karimova', { fullName: 'Karimova Nodira' });
    await userClient(app, 'teacher', 'sodiqov', { fullName: 'Sodiqov Murod' });
    const { job } = await importAndCommit(
      admin,
      {
        name: 'jadval.csv',
        data: csv([
          ['Sinf', 'Kun', 'Dars', 'Fan', 'O‘qituvchi', 'Guruh'],
          ['7-A', 'Dushanba', '1', 'Matematika', 'Sodiqov M.', ''],
          ['7-A', 'Dushanba', '1', 'Ingliz tili', 'Karimova N.', '1-guruh'],
          ['7-A/2', 'Dushanba', '2', 'Ingliz tili', 'Karimova N.', ''],
        ]),
      },
      'timetable',
    );
    const msg = job.report.issues.map((i: { message: string }) => i.message);
    expect(msg).toContain('7-A, Dushanba, 1-dars: butun sinf darsi (Matematika, 2-qator) bilan bir vaqtda 1-guruh darsi bo‘lmaydi');
    expect(job.report.totals).toMatchObject({ create: 2, error: 1 });
    expect(job.report.preview.map((p: { summary: string }) => p.summary)).toContain('7-A (2-guruh) · Dushanba · 2-dars: Ingliz tili — Karimova Nodira');
  });
});
