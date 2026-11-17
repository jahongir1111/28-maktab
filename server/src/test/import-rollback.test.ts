import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { auditLogs, classes, classGroupMembers, grades, importJobs, parentLinks, scheduleEntries, studentProfiles, users } from '@m28/core/db/schema.js';
import { waitForJob } from '@m28/core/services/imports.js';
import { schoolToday } from '@m28/core/lib/time.js';
import { type Client, json, makeApp, resetData, userClient } from './helpers.js';

/** Rolling back a committed import: only what is still as the import left it; history is kept (TEST-ONLY data). */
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

async function importAndCommit(admin: Client, name: string, rows: string[][], kind?: string) {
  const up = await admin.upload('/api/admin/imports', kind ? { kind } : {}, [{ name, data: csv(rows) }]);
  expect(up.statusCode, up.body).toBe(201);
  const id = json(up).job.id as string;
  await waitForJob(id);
  const c = await admin.post(`/api/admin/imports/${id}/commit`);
  expect(c.statusCode, c.body).toBe(202);
  await waitForJob(id);
  const job = json(await admin.get(`/api/admin/imports/${id}`)).job;
  expect(job.status).toBe('committed');
  return job;
}

const STUDENTS = [
  ['F.I.Sh.', 'Sinf', 'Guruh', 'Ota-ona F.I.Sh.', 'Ota-ona telefoni'],
  ['Abdullayev Anvar', '9-V', '1', 'Abdullayeva Malika', '90 111 22 33'],
  ['Botirova Barno', '9-V', '2', '', ''],
  ['Valiyev Vali', '9-V', '1', '', ''],
];

describe('import rollback', () => {
  it('removes what the import created; the preview is exactly what happens; twice is refused; audited', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const job = await importAndCommit(admin, 'oquvchilar.csv', STUDENTS);
    expect(job.canRollback).toBe(true);
    expect(JSON.stringify(job)).not.toContain('"undo"');

    const preview = json(await admin.get(`/api/admin/imports/${job.id}/rollback`)).preview;
    expect(preview.removed).toMatchObject({ students: 3, parents: 1, classes: 1, groups: 2, links: 1 });
    expect(preview.kept).toEqual([]);
    // The preview changed nothing.
    expect(await db.select().from(studentProfiles)).toHaveLength(3);

    const done = json(await admin.post(`/api/admin/imports/${job.id}/rollback`));
    expect(done.report).toEqual(preview);
    expect(done.job).toMatchObject({ status: 'rolled_back', canRollback: false });
    expect(await db.select().from(users).where(eq(users.role, 'student'))).toHaveLength(0);
    expect(await db.select().from(classes)).toHaveLength(0);
    expect(await db.select().from(parentLinks)).toHaveLength(0);
    // The journal is dropped once used; a second rollback is refused.
    expect((await db.query.importJobs.findFirst({ where: eq(importJobs.id, job.id) }))?.undo).toBeNull();
    const again = await admin.post(`/api/admin/imports/${job.id}/rollback`);
    expect([again.statusCode, json(again).error.message]).toEqual([409, 'Bu import allaqachon orqaga qaytarilgan']);
    const log = await db.select().from(auditLogs).where(eq(auditLogs.action, 'import.rollback'));
    expect(log).toHaveLength(1);

    // Only the school's administrators.
    const teacher = await userClient(app, 'teacher', 'teacher1');
    expect((await teacher.client.get(`/api/admin/imports/${job.id}/rollback`)).statusCode).toBe(403);
  });

  it('keeps everything used since: students with grades or who signed in, their class, a group with members', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const job = await importAndCommit(admin, 'oquvchilar.csv', STUDENTS);
    const [anvar, vali] = await Promise.all(['Abdullayev Anvar', 'Valiyev Vali'].map((n) => db.query.users.findFirst({ where: eq(users.fullName, n) })));
    // Anvar got a grade; Vali signed in.
    const cls = json(await admin.get('/api/admin/classes')).items[0];
    const subject = json(await admin.post('/api/admin/subjects', { name: 'Fizika' })).item;
    const t = await userClient(app, 'teacher', 'teacher1');
    const ta = json(await admin.post('/api/admin/assignments', { teacherId: t.user.id, classId: cls.id, subjectId: subject.id })).item;
    await db.insert(grades).values({ studentId: anvar!.id, assignmentId: ta.id, value: 5, gradedOn: schoolToday(), createdBy: t.user.id });
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, vali!.id));

    const report = json(await admin.post(`/api/admin/imports/${job.id}/rollback`)).report;
    expect(report.removed).toMatchObject({ students: 1, parents: 1, links: 1, classes: 0 });
    expect(report.kept).toEqual(
      expect.arrayContaining([
        { what: 'Abdullayev Anvar', reason: 'baholari bor' },
        { what: 'Valiyev Vali', reason: 'tizimga kirgan' },
        { what: '«1-guruh» guruhi', reason: 'a’zolari yoki fanlari bor' },
        { what: '9-V sinfi', reason: 'o‘quvchilari, fanlari yoki e’lonlari bor' },
      ]),
    );
    // The grade and the two students are still there; Botirova (unused) is gone.
    expect(await db.select().from(grades)).toHaveLength(1);
    expect((await db.select({ n: users.fullName }).from(users).where(eq(users.role, 'student'))).map((r) => r.n).sort()).toEqual(['Abdullayev Anvar', 'Valiyev Vali']);
    // «2-guruh» lost its only member and was removed; «1-guruh» keeps Anvar and Vali.
    expect((await db.select().from(classGroupMembers)).length).toBe(2);
  });

  it('restores the values an import replaced — unless they were changed afterwards', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    await importAndCommit(admin, 'oquvchilar.csv', STUDENTS);
    // A second file: Anvar moves to 9-G and 2-guruh there; Botirova gets a new phone.
    // Existing students are found by their login (never by name alone).
    const second = await importAndCommit(admin, 'yangilash.csv', [
      ['F.I.Sh.', 'Login', 'Sinf', 'Guruh', 'Telefon'],
      ['Abdullayev Anvar', 'abdullayev.anvar', '9-G', '2', ''],
      ['Botirova Barno', 'botirova.barno', '9-V', '', '93 555 66 77'],
    ]);
    const [anvar, barno] = await Promise.all(['Abdullayev Anvar', 'Botirova Barno'].map((n) => db.query.users.findFirst({ where: eq(users.fullName, n) })));
    expect(barno?.phone).toBe('+998935556677');
    // The director then changes Botirova's phone by hand: that one is kept.
    await db.update(users).set({ phone: '+998901234567' }).where(eq(users.id, barno!.id));

    const preview = json(await admin.get(`/api/admin/imports/${second.id}/rollback`)).preview;
    expect(preview.kept).toEqual([{ what: 'Botirova Barno telefoni', reason: 'importdan keyin o‘zgartirilgan' }]);
    const report = json(await admin.post(`/api/admin/imports/${second.id}/rollback`)).report;
    expect(report.restored.users).toBe(1);
    expect(report.removed).toMatchObject({ classes: 1, groups: 1 });
    // Anvar is back in 9-V and in his old 1-guruh there.
    const profile = await db.query.studentProfiles.findFirst({ where: eq(studentProfiles.userId, anvar!.id) });
    const v = await db.query.classes.findFirst({ where: eq(classes.name, '9-V') });
    expect(profile?.classId).toBe(v?.id);
    const groups = json(await admin.get(`/api/admin/classes/${v!.id}/groups`)).students.find((s: { id: string }) => s.id === anvar!.id).groups;
    expect(groups.map((g: { name: string }) => g.name)).toEqual(['1-guruh']);
    expect((await db.query.users.findFirst({ where: eq(users.id, barno!.id) }))?.phone).toBe('+998901234567');
  });

  it('a timetable import is undone only for classes nobody edited since; the old lessons come back', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    await userClient(app, 'teacher', 'karimova', { fullName: 'Karimova Nodira' });
    await userClient(app, 'teacher', 'sodiqov', { fullName: 'Sodiqov Murod' });
    const first = await importAndCommit(
      admin,
      'jadval-1.csv',
      [
        ['Sinf', 'Kun', 'Dars', 'Fan', 'O‘qituvchi'],
        ['7-A', 'Dushanba', '1', 'Matematika', 'Sodiqov M.'],
        ['7-B', 'Dushanba', '1', 'Ona tili', 'Karimova N.'],
      ],
      'timetable',
    );
    expect(first.status).toBe('committed');
    const before = await db.select().from(scheduleEntries);
    const second = await importAndCommit(
      admin,
      'jadval-2.csv',
      [
        ['Sinf', 'Kun', 'Dars', 'Fan', 'O‘qituvchi'],
        ['7-A', 'Dushanba', '2', 'Fizika', 'Sodiqov M.'],
        ['7-B', 'Dushanba', '2', 'Adabiyot', 'Karimova N.'],
      ],
      'timetable',
    );
    // 7-B is then edited by hand (its lesson removed).
    const b = await db.query.classes.findFirst({ where: eq(classes.name, '7-B') });
    await db.delete(scheduleEntries).where(eq(scheduleEntries.classId, b!.id));

    const report = json(await admin.post(`/api/admin/imports/${second.id}/rollback`)).report;
    expect(report.restored.timetables).toEqual(['7-A']);
    // 7-B stays as edited; its «Adabiyot» assignment and subject were used by nothing else and go.
    expect(report.kept).toEqual([{ what: '7-B dars jadvali', reason: 'importdan keyin qo‘lda o‘zgartirilgan' }]);
    expect(report.removed).toMatchObject({ assignments: 2, subjects: 2 });
    const a = await db.query.classes.findFirst({ where: eq(classes.name, '7-A') });
    const now = await db.select().from(scheduleEntries).where(eq(scheduleEntries.classId, a!.id));
    // Exactly the lesson 7-A had before the second file (same row id).
    expect(now.map((e) => e.id)).toEqual(before.filter((e) => e.classId === a!.id).map((e) => e.id));
    expect(now[0]?.lessonNumber).toBe(1);
    // Families of 7-A were told.
    expect(report.removed.lessons).toBe(1);
  });

  it('imports saved before rollback existed cannot be rolled back automatically', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const job = await importAndCommit(admin, 'oquvchilar.csv', STUDENTS);
    await db.update(importJobs).set({ undo: null }).where(eq(importJobs.id, job.id));
    const res = await admin.get(`/api/admin/imports/${job.id}/rollback`);
    expect([res.statusCode, json(res).error.message]).toEqual([409, 'Bu import avvalgi versiyada saqlangan — uni avtomatik orqaga qaytarib bo‘lmaydi']);
    expect(json(await admin.get(`/api/admin/imports/${job.id}`)).job.canRollback).toBe(false);
  });
});

describe('import rollback of teachers', () => {
  it('teachers the file created go with the subjects it assigned them; a teacher with a lesson in use stays', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const job = await importAndCommit(admin, 'oqituvchilar.csv', [
      ['F.I.Sh.', 'Telefon', 'Fan', 'Sinflar'],
      ['Karimov Anvar', '90 123 45 67', 'Matematika', '7-A, 7-B'],
      ['Saidova Gulnora', '91 222 33 44', 'Ona tili', '7-A'],
    ]);
    // Saidova's 7-A Ona tili gets a grade: that assignment, the teacher, the subject and 7-A stay.
    const saidova = await db.query.users.findFirst({ where: eq(users.fullName, 'Saidova Gulnora') });
    const student = await userClient(app, 'student', 'student1');
    const ta = json(await admin.get('/api/admin/assignments')).items.find((a: { teacherName: string }) => a.teacherName === 'Saidova Gulnora');
    await db.update(studentProfiles).set({ classId: ta.classId }).where(eq(studentProfiles.userId, student.user.id));
    await db.insert(grades).values({ studentId: student.user.id, assignmentId: ta.id, value: 4, gradedOn: schoolToday(), createdBy: saidova!.id });

    const report = json(await admin.post(`/api/admin/imports/${job.id}/rollback`)).report;
    expect(report.removed).toMatchObject({ teachers: 1, assignments: 2, subjects: 1, classes: 1 });
    expect(report.kept).toEqual(
      expect.arrayContaining([
        { what: '7-A · Ona tili biriktiruvi', reason: 'darslari, vazifalari yoki baholari bor' },
        { what: 'Saidova Gulnora', reason: 'fan biriktiruvlari bor' },
      ]),
    );
    expect((await db.select({ n: users.fullName }).from(users).where(eq(users.role, 'teacher'))).map((r) => r.n)).toEqual(['Saidova Gulnora']);
    expect(await db.select().from(grades)).toHaveLength(1);
  });
});
