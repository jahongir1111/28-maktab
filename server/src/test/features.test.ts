import { crc32 } from 'node:zlib';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import writeXlsxFile from 'write-excel-file/node';
import { db, pool } from '@m28/core/db/index.js';
import { files, grades, lessonTimes, notifications, parentLinks, scheduleEntries, users } from '@m28/core/db/schema.js';
import { setTableExtractorForTests } from '@m28/core/ai/extract.js';
import { readStored } from '@m28/core/lib/storage.js';
import { addDays, schoolToday } from '@m28/core/lib/time.js';
import { waitForJob } from '@m28/core/services/imports.js';
import { Client, json, makeApp, markVerified, resetData, TEST_PDF, userClient } from './helpers.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(resetData);
afterEach(() => setTableExtractorForTests(undefined));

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

/** PNG with a text chunk carrying a fake location (TEST fixture). */
function pngWithLocation() {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');
  const text = Buffer.from('Location\0GPS 41.31N 69.24E', 'latin1');
  const chunk = Buffer.alloc(12 + text.length);
  chunk.writeUInt32BE(text.length, 0);
  chunk.write('tEXt', 4, 'latin1');
  text.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + text.length)), 8 + text.length);
  return Buffer.concat([png.subarray(0, png.length - 12), chunk, png.subarray(png.length - 12)]);
}

describe('bulk import', () => {
  it('imports students with parents from CSV: preview, duplicates, errors, commit, login slips', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const file = csv([
      ['F.I.Sh.', 'Sinf', 'Telefon', 'Ota-ona F.I.Sh.', 'Ota-ona telefoni'],
      ['ALIYEV VALI', '7-a', '90 111 22 33', 'Aliyeva Malika', '90 999 88 77'],
      ['Aliyeva Laylo', '7 A', '', 'Aliyeva Malika', '+998 90 999 88 77'], // sibling → same parent
      ["G'ulomov Shaxzod", '8-B', '', '', ''],
      ['Aliyev Vali', '7-A', '', '', ''], // duplicate of row 2
      ['Karimov Jasur', '13-A', '', '', ''], // invalid class
    ]);
    const { job, commit } = await importAndCommit(admin, { name: 'oquvchilar.csv', data: file });
    expect(job.kind).toBe('students');
    expect(job.status).toBe('ready');
    expect(job.report.totals).toMatchObject({ rows: 5, create: 3, error: 2 });
    expect(job.report.extras.newClasses.sort()).toEqual(['7-A', '8-B']);
    expect(job.report.extras.newAccounts).toEqual({ students: 3, teachers: 0, parents: 1 });
    expect(job.report.issues.map((i: { row: number }) => i.row).sort()).toEqual([5, 6]);
    // Nothing is written before confirmation.
    expect(await db.select().from(users).where(eq(users.role, 'student'))).toHaveLength(0);

    const done = await commit();
    expect(done.status).toBe('committed');
    expect(done.result.created).toMatchObject({ students: 3, parents: 1, classes: 2, links: 2 });
    expect(done.credentialsAvailable).toBe(true);

    const slips = await admin.get(`/api/admin/imports/${job.id}/credentials.pdf`);
    expect(slips.headers['content-type']).toBe('application/pdf');
    expect(slips.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    const creds = (await admin.get(`/api/admin/imports/${job.id}/credentials.csv`)).body;
    expect(creds).toContain('aliyev.vali');
    expect(creds).toContain('gulomov.shaxzod');
    const valiPassword = creds
      .split('\r\n')
      .find((l) => l.includes('aliyev.vali'))!
      .split(';')
      .at(-1)!;

    // The temporary password works once and must be changed.
    const login = await new Client(app).post('/api/auth/login', { login: 'aliyev.vali', password: valiPassword });
    expect(login.statusCode).toBe(200);
    expect(json(login).user.mustChangePassword).toBe(true);
    const vali = await db.query.users.findFirst({ where: eq(users.login, 'aliyev.vali') });
    expect(vali?.fullName).toBe('Aliyev Vali');
    expect(vali?.phone).toBe('+998901112233');
    const parent = await db.query.users.findFirst({ where: eq(users.role, 'parent') });
    const links = await db.select().from(parentLinks).where(eq(parentLinks.parentId, parent!.id));
    expect(links).toHaveLength(2);
    expect(links.every((l) => l.via === 'import')).toBe(true);

    // Same file again: recognised as already imported, every row skipped.
    const again = await importAndCommit(admin, { name: 'oquvchilar.csv', data: file });
    expect(again.job.report.duplicateOf?.id).toBe(job.id);
    expect(again.job.report.totals).toMatchObject({ create: 0, skip: 3, error: 2 });
  });

  it('imports a timetable grid: shifts, bell times, assignments, clashes and notifications', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    await userClient(app, 'teacher', 'aliyev', { fullName: 'Aliyev Vali Karimovich' });
    await userClient(app, 'teacher', 'karimova', { fullName: 'Karimova Nodira' });
    // An existing student of 5-A gets the "timetable changed" notification.
    const cls = json(await admin.post('/api/admin/classes', { name: '5-A', gradeLevel: 5 })).item;
    const { user: student } = await userClient(app, 'student', 'pupil', { classId: cls.id });
    const xlsx = await writeXlsxFile([
      ['Kun', '№', 'Vaqt', '5-A', '5-B', '9-A'],
      ['Dushanba', '1', '08:00-08:45', 'Matematika\nAliyev V.\n204', 'Ona tili\nKarimova N.\n205', null],
      [null, '2', '08:50-09:35', 'Fizika\nAliyev V.', 'Matematika\nAliyev V.', null], // Aliyev in two classes at once
      ['Seshanba', '1', '08:00-08:45', 'Ona tili\nKarimova N.\n205', null, 'Kimyo\nSaidov S.'], // unknown teacher
    ]).toBuffer();
    const { job, commit } = await importAndCommit(admin, { name: 'jadval.xlsx', data: xlsx }, 'timetable');
    expect(job.report.format).toBe('grid');
    expect(job.report.totals).toMatchObject({ create: 3, error: 3 });
    const messages = job.report.issues.map((i: { message: string }) => i.message).join('\n');
    expect(messages).toContain('bir vaqtda ikki sinfda');
    expect(messages).toContain('O‘qituvchi topilmadi');
    expect(job.report.extras.lessonTimes).toHaveLength(2);

    const done = await commit();
    expect(done.status).toBe('committed');
    expect(done.result.created).toMatchObject({ lessons: 3, subjects: 2, classes: 1 });
    expect(await db.select().from(scheduleEntries)).toHaveLength(3);
    expect(await db.select().from(lessonTimes)).toHaveLength(2);

    const tt = json(await admin.get(`/api/timetable/class/${cls.id}`));
    const monday = tt.days.find((d: { weekday: number }) => d.weekday === 1);
    expect(monday.lessons[0]).toMatchObject({ lessonNumber: 1, startsAt: '08:00', endsAt: '08:45', subjectName: 'Matematika', teacherName: 'Aliyev Vali Karimovich', room: '204' });
    const pdf = await admin.get(`/api/timetable/class/${cls.id}?format=pdf`);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const n = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, student.id), eq(notifications.kind, 'schedule')));
    expect(n).toHaveLength(1);
  });

  it('imports curriculum topics and updates them on re-import', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const first = await importAndCommit(admin, {
      name: 'mavzular.csv',
      data: csv([
        ['Fan', 'Sinf', '№', 'Mavzu', 'Chorak'],
        ['Matematika', '7', '1', 'Natural sonlar', 'I'],
        ['Matematika', '7', '2', 'Kasrlar', '1'],
        ['Matematika', '7', '2', 'Takror', '1'],
      ]),
    });
    expect(first.job.kind).toBe('topics');
    expect(first.job.report.totals).toMatchObject({ create: 2, error: 1 });
    await first.commit();
    const second = await importAndCommit(admin, {
      name: 'mavzular2.csv',
      data: csv([
        ['Fan', 'Sinf', '№', 'Mavzu'],
        ['Matematika', '7', '2', 'Oddiy kasrlar'],
        ['Matematika', '7', '1', 'Natural sonlar'],
      ]),
    });
    expect(second.job.report.totals).toMatchObject({ update: 1, skip: 1 });
  });

  it('reads tables from a PDF only through the configured AI and never without confirmation', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    setTableExtractorForTests(null);
    const off = await admin.upload('/api/admin/imports', { kind: 'students' }, [{ name: 'royxat.pdf', data: TEST_PDF }]);
    expect(off.statusCode).toBe(503);
    expect(json(off).error.code).toBe('ai_disabled');

    // TEST-ONLY extractor standing in for the Claude API.
    setTableExtractorForTests(async (input) => {
      expect(input.file.mime).toBe('application/pdf');
      expect(input.columns.map((c) => c.key)).toContain('fullName');
      return { rows: [{ fullName: 'Qodirova Zarina', className: '6-A', login: '', phone: '', parentName: '', parentPhone: '' }], notes: '', model: 'test', inputTokens: 1, outputTokens: 1 };
    });
    const up = await admin.upload('/api/admin/imports', { kind: 'students' }, [{ name: 'royxat.pdf', data: TEST_PDF }]);
    expect(up.statusCode).toBe(201);
    expect(json(up).job.status).toBe('processing');
    await waitForJob(json(up).job.id);
    const job = json(await admin.get(`/api/admin/imports/${json(up).job.id}`)).job;
    expect(job.status).toBe('ready');
    expect(job.source).toBe('pdf');
    expect(job.report.format).toBe('ai');
    expect(job.report.totals.create).toBe(1);
    expect(await db.select().from(users).where(eq(users.login, 'qodirova.zarina'))).toHaveLength(0);
    // AI-read rows are saved only after the admin confirms comparing them with the original.
    const blind = await admin.post(`/api/admin/imports/${job.id}/commit`);
    expect([blind.statusCode, json(blind).error.code]).toEqual([409, 'ai_review_required']);
    expect((await admin.post(`/api/admin/imports/${job.id}/commit`, { reviewed: true })).statusCode).toBe(202);
    await waitForJob(job.id);
    expect(await db.select().from(users).where(eq(users.login, 'qodirova.zarina'))).toHaveLength(1);
  });

  it('the preview says which AI read the file and which failed before it', async () => {
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    // TEST-ONLY: Claude failed, ChatGPT read the photo.
    setTableExtractorForTests(async () => ({
      rows: [{ fullName: 'Karimov Olim', className: '5-B', login: '', phone: '', parentName: '', parentPhone: '' }],
      notes: '',
      model: 'gpt-test-only',
      inputTokens: 1,
      outputTokens: 1,
      provider: 'openai',
      failed: [{ provider: 'anthropic', message: 'AI xizmati band' }],
    }));
    const up = await admin.upload('/api/admin/imports', { kind: 'students' }, [{ name: 'royxat.pdf', data: TEST_PDF }]);
    await waitForJob(json(up).job.id);
    const job = json(await admin.get(`/api/admin/imports/${json(up).job.id}`)).job;
    expect(job.report.ai).toEqual({ model: 'gpt-test-only', provider: 'openai', failed: [{ provider: 'anthropic', message: 'AI xizmati band' }], notes: '' });
  });

  it('asks for the kind when headers are ambiguous and restricts imports to admins', async () => {
    const { client: teacher } = await userClient(app, 'teacher', 'teach1');
    expect((await teacher.upload('/api/admin/imports', {}, [{ name: 'x.csv', data: csv([['F.I.Sh.'], ['A B']]) }])).statusCode).toBe(403);
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    const amb = await admin.upload('/api/admin/imports', {}, [
      {
        name: 'x.csv',
        data: csv([
          ['F.I.Sh.', 'Telefon'],
          ['Aliyev Vali', '901112233'],
        ]),
      },
    ]);
    expect(amb.statusCode).toBe(201); // only teachers match (no class/child column)
    expect(json(amb).job.kind).toBe('teachers');
    const bad = await admin.upload('/api/admin/imports', {}, [
      {
        name: 'x.csv',
        data: csv([
          ['Nimadir', 'Boshqa'],
          ['1', '2'],
        ]),
      },
    ]);
    expect(bad.statusCode).toBe(400);
    const tpl = await admin.get('/api/admin/import-templates/timetable');
    expect(tpl.headers['content-type']).toContain('spreadsheetml');
    expect(tpl.rawPayload.subarray(0, 2).toString()).toBe('PK');
  });
});

/** Admin, a 7th grade class with a maths teacher, a student with a linked parent, and an outsider. */
async function school() {
  const admin = await userClient(app, 'admin', 'admin1');
  const cls = json(await admin.client.post('/api/admin/classes', { name: '7-A', gradeLevel: 7 })).item;
  const other = json(await admin.client.post('/api/admin/classes', { name: '8-A', gradeLevel: 8 })).item;
  const math = json(await admin.client.post('/api/admin/subjects', { name: 'Matematika' })).item;
  const teacher = await userClient(app, 'teacher', 'teacher1');
  const teacher2 = await userClient(app, 'teacher', 'teacher2');
  const student = await userClient(app, 'student', 'student1', { classId: cls.id });
  const stranger = await userClient(app, 'student', 'student2', { classId: other.id });
  const parent = await userClient(app, 'parent', 'parent1');
  const otherParent = await userClient(app, 'parent', 'parent2');
  const ta = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: math.id })).item;
  await admin.client.post('/api/admin/assignments', { teacherId: teacher2.user.id, classId: other.id, subjectId: math.id });
  const code = json(await admin.client.post(`/api/admin/students/${student.user.id}/parent-code`)).code;
  await markVerified(parent.user.id, student.user.id);
  expect((await parent.client.post('/api/parent/link', { code })).statusCode).toBe(200);
  return { admin, cls, other, math, teacher, teacher2, student, stranger, parent, otherParent, ta };
}

describe('topics, PDF materials and homework', () => {
  it('lets the subject teacher attach PDFs that only the right students and parents can open', async () => {
    const s = await school();
    const topic = json(await s.teacher.client.post('/api/topics', { subjectId: s.math.id, gradeLevel: 7, title: "Kasrlarni qo'shish" })).item;
    expect(topic.title).toBe('Kasrlarni qo‘shish');
    expect(topic.position).toBe(1);
    // A teacher of another grade cannot edit 7th grade topics.
    expect((await s.teacher2.client.post('/api/topics', { subjectId: s.math.id, gradeLevel: 7, title: 'Begona' })).statusCode).toBe(403);

    const up = await s.teacher.client.upload(`/api/topics/${topic.id}/materials`, { title: 'Mashqlar' }, [{ name: 'mashq.pdf', type: 'application/pdf', data: TEST_PDF }]);
    expect(up.statusCode, up.body).toBe(201);
    const material = json(up).item;
    expect(material.file).toMatchObject({ mime: 'application/pdf', pageCount: 1, name: 'mashq.pdf' });
    // Not a PDF / dangerous PDF are refused.
    expect((await s.teacher.client.upload(`/api/topics/${topic.id}/materials`, {}, [{ name: 'x.pdf', data: Buffer.from('<html>') }])).statusCode).toBe(400);
    expect((await s.teacher.client.upload(`/api/topics/${topic.id}/materials`, {}, [{ name: 'x.pdf', data: Buffer.from('%PDF-1.4 <</S/JavaScript/JS(x)>>') }])).statusCode).toBe(400);

    const fileUrl = `/api/files/${material.file.id}`;
    const got = await s.student.client.get(fileUrl);
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('application/pdf');
    expect(got.headers['x-content-type-options']).toBe('nosniff');
    expect(got.rawPayload.equals(TEST_PDF)).toBe(true);
    expect((await s.parent.client.get(fileUrl)).statusCode).toBe(200);
    expect((await s.stranger.client.get(fileUrl)).statusCode).toBe(403);
    expect((await s.otherParent.client.get(fileUrl)).statusCode).toBe(403);
    expect((await s.teacher2.client.get(fileUrl)).statusCode).toBe(403);
    expect((await new Client(app).get(fileUrl)).statusCode).toBe(401);

    // The student was notified, and the topic shows up for the student's class only.
    const n = json(await s.student.client.get('/api/notifications')).items;
    expect(n.some((x: { kind: string }) => x.kind === 'material.new')).toBe(true);
    expect(json(await s.student.client.get('/api/topics/scopes')).items).toEqual([{ subjectId: s.math.id, subjectName: 'Matematika', gradeLevel: 7 }]);
    expect((await s.stranger.client.get(`/api/topics?subjectId=${s.math.id}&gradeLevel=7`)).statusCode).toBe(403);

    // Homework linked to the topic carries the materials to the student.
    const due = addDays(schoolToday(), 2);
    const hw = json(await s.teacher.client.post('/api/teacher/homework', { assignmentId: s.ta.id, title: '5-mashq', dueDate: due, topicId: topic.id })).item;
    expect(hw.topicId).toBe(topic.id);
    const list = json(await s.student.client.get(`/api/students/${s.student.user.id}/homework`)).items;
    expect(list[0]).toMatchObject({ title: '5-mashq', topicTitle: 'Kasrlarni qo‘shish', materials: 1, status: null });
    const detail = json(await s.student.client.get(`/api/homework/${hw.id}`));
    expect(detail.materials).toHaveLength(1);
    // A topic of another grade cannot be linked.
    const t8 = json(await s.admin.client.post('/api/topics', { subjectId: s.math.id, gradeLevel: 8, title: 'Tenglamalar' })).item;
    expect((await s.teacher.client.post('/api/teacher/homework', { assignmentId: s.ta.id, title: 'x', dueDate: due, topicId: t8.id })).statusCode).toBe(400);

    // Deleting the material removes the file.
    expect((await s.teacher.client.del(`/api/materials/${material.id}`)).statusCode).toBe(200);
    expect(await db.select().from(files)).toHaveLength(0);
    expect((await s.student.client.get(fileUrl)).statusCode).toBe(404);
  });
});

describe('homework submissions', () => {
  it('student submits, teacher grades with feedback, parent sees it; files stay private', async () => {
    const s = await school();
    const hw = json(await s.teacher.client.post('/api/teacher/homework', { assignmentId: s.ta.id, title: '12-mashq', dueDate: addDays(schoolToday(), 1) })).item;
    expect((await s.student.client.upload(`/api/homework/${hw.id}/submission`, { text: '' }, [])).statusCode).toBe(400);
    expect((await s.stranger.client.upload(`/api/homework/${hw.id}/submission`, { text: 'javob' }, [])).statusCode).toBe(403);

    const sent = await s.student.client.upload(`/api/homework/${hw.id}/submission`, { text: 'Javobim ilova qilindi' }, [{ name: 'daftar.png', type: 'image/png', data: pngWithLocation() }]);
    expect(sent.statusCode, sent.body).toBe(201);
    const sub = json(sent).item;
    expect(sub).toMatchObject({ status: 'submitted', version: 1, isLate: false });
    expect(sub.files).toHaveLength(1);
    // Location metadata was stripped before storing.
    const stored = await db.query.files.findFirst({ where: eq(files.id, sub.files[0].id) });
    expect((await readStored(stored!.storageKey)).includes(Buffer.from('GPS'))).toBe(false);

    const teacherN = json(await s.teacher.client.get('/api/notifications')).items;
    expect(teacherN[0].kind).toBe('submission.new');
    const pending = json(await s.teacher.client.get('/api/teacher/pending-reviews')).items;
    expect(pending[0]).toMatchObject({ homeworkId: hw.id, waiting: 1 });

    const roster = json(await s.teacher.client.get(`/api/homework/${hw.id}/submissions`));
    expect(roster.summary).toMatchObject({ students: 1, submitted: 1 });
    expect((await s.teacher2.client.get(`/api/homework/${hw.id}/submissions`)).statusCode).toBe(403);
    expect((await s.parent.client.get(`/api/files/${sub.files[0].id}`)).statusCode).toBe(200);
    expect((await s.stranger.client.get(`/api/files/${sub.files[0].id}`)).statusCode).toBe(403);
    expect((await s.teacher2.client.get(`/api/submissions/${sub.id}`)).statusCode).toBe(403);

    expect((await s.teacher.client.post(`/api/submissions/${sub.id}/review`, { action: 'return' })).statusCode).toBe(400);
    const graded = await s.teacher.client.post(`/api/submissions/${sub.id}/review`, { action: 'review', value: 5, feedback: 'Juda yaxshi!' });
    expect(graded.statusCode).toBe(200);
    expect(json(graded).item).toMatchObject({ status: 'reviewed', gradeValue: 5, feedback: 'Juda yaxshi!' });
    const g = await db.select().from(grades).where(eq(grades.studentId, s.student.user.id));
    expect(g).toHaveLength(1);
    expect(g[0]!.comment).toBe('Uy vazifasi: 12-mashq');

    // Re-grading updates the same grade instead of adding another one.
    await s.teacher.client.post(`/api/submissions/${sub.id}/review`, { action: 'review', value: 4 });
    expect(await db.select().from(grades).where(eq(grades.studentId, s.student.user.id))).toHaveLength(1);

    const studentN = json(await s.student.client.get('/api/notifications')).items.map((x: { kind: string }) => x.kind);
    expect(studentN).toContain('submission.reviewed');
    const parentView = json(await s.parent.client.get(`/api/homework/${hw.id}?studentId=${s.student.user.id}`));
    expect(parentView.submission).toMatchObject({ status: 'reviewed', gradeValue: 4 });

    // A reviewed answer is locked until the teacher returns it.
    expect((await s.student.client.upload(`/api/homework/${hw.id}/submission`, { text: 'yana' }, [])).statusCode).toBe(409);
    await s.teacher.client.post(`/api/submissions/${sub.id}/review`, { action: 'return', feedback: 'Rasmni aniqroq oling' });
    const again = await s.student.client.upload(`/api/homework/${hw.id}/submission`, { text: 'Tuzatildi' }, [{ name: 'javob.pdf', data: TEST_PDF }]);
    expect(again.statusCode).toBe(201);
    expect(json(again).item).toMatchObject({ status: 'submitted', version: 2 });
    // The replaced image was deleted.
    expect((await s.parent.client.get(`/api/files/${sub.files[0].id}`)).statusCode).toBe(404);
  });
});

describe('certificates', () => {
  it('uploads, reviews and protects certificates', async () => {
    const s = await school();
    const up = await s.student.client.upload('/api/certificates', { title: 'IELTS 7.0', issuer: 'British Council', issuedOn: '2026-05-01' }, [{ name: 'ielts.pdf', data: TEST_PDF }]);
    expect(up.statusCode, up.body).toBe(201);
    const cert = json(up).item;
    expect(cert.status).toBe('pending');
    const adminN = json(await s.admin.client.get('/api/notifications')).items;
    expect(adminN[0].kind).toBe('certificate.new');

    // Parent uploads for the linked child; not for another child.
    expect((await s.parent.client.upload('/api/certificates', { title: 'Olimpiada', ownerId: s.student.user.id }, [{ name: 'd.png', data: pngWithLocation() }])).statusCode).toBe(201);
    expect((await s.parent.client.upload('/api/certificates', { title: 'Olimpiada', ownerId: s.stranger.user.id }, [{ name: 'd.png', data: pngWithLocation() }])).statusCode).toBe(403);
    expect((await s.student.client.upload('/api/certificates', { title: 'Soxta', ownerId: s.stranger.user.id }, [{ name: 'd.pdf', data: TEST_PDF }])).statusCode).toBe(403);

    // Visibility: owner, linked parent, the class teacher, admins — nobody else.
    for (const c of [s.student.client, s.parent.client, s.teacher.client, s.admin.client]) expect((await c.get(`/api/certificates?ownerId=${s.student.user.id}`)).statusCode).toBe(200);
    for (const c of [s.stranger.client, s.otherParent.client, s.teacher2.client]) expect((await c.get(`/api/certificates?ownerId=${s.student.user.id}`)).statusCode).toBe(403);
    expect((await s.stranger.client.get(`/api/files/${cert.file.id}`)).statusCode).toBe(403);

    expect((await s.teacher.client.post(`/api/admin/certificates/${cert.id}/review`, { status: 'verified' })).statusCode).toBe(403);
    expect((await s.admin.client.post(`/api/admin/certificates/${cert.id}/review`, { status: 'rejected' })).statusCode).toBe(400);
    const ok = await s.admin.client.post(`/api/admin/certificates/${cert.id}/review`, { status: 'verified' });
    expect(json(ok).item.status).toBe('verified');
    const studentN = json(await s.student.client.get('/api/notifications')).items.map((x: { title: string }) => x.title);
    expect(studentN).toContain('Sertifikatingiz tasdiqlandi');
    expect((await s.student.client.del(`/api/certificates/${cert.id}`)).statusCode).toBe(409);

    const report = json(await s.parent.client.get(`/api/reports/student/${s.student.user.id}`));
    expect(report.certificates).toEqual([{ title: 'IELTS 7.0', issuer: 'British Council', issuedOn: '2026-05-01' }]);
  });
});

describe('reports, timetable rules and activity', () => {
  it('computes reports from real records only and guards access', async () => {
    const s = await school();
    const today = schoolToday();
    await s.teacher.client.post('/api/teacher/grades', { assignmentId: s.ta.id, gradedOn: today, entries: [{ studentId: s.student.user.id, value: 5 }] });
    await s.teacher.client.post('/api/teacher/grades', { assignmentId: s.ta.id, gradedOn: today, entries: [{ studentId: s.student.user.id, value: 4 }] });
    await s.teacher.client.put('/api/teacher/attendance', { assignmentId: s.ta.id, date: today, entries: [{ studentId: s.student.user.id, status: 'late' }] });
    expect((await s.teacher.client.post('/api/teacher/homework', { assignmentId: s.ta.id, title: 'Takrorlash', dueDate: today })).statusCode).toBe(201);

    const r = json(await s.student.client.get(`/api/reports/student/${s.student.user.id}`));
    expect(r.subjects).toEqual([
      {
        subject: 'Matematika',
        grades: [
          { value: 5, date: today },
          { value: 4, date: today },
        ],
        count: 2,
        average: 4.5,
      },
    ]);
    expect(r.attendance).toMatchObject({ late: 1, total: 1, rate: 100 });
    expect(r.homework).toMatchObject({ assigned: 1, submitted: 0 });
    expect((await s.stranger.client.get(`/api/reports/student/${s.student.user.id}`)).statusCode).toBe(403);
    const pdf = await s.parent.client.get(`/api/reports/student/${s.student.user.id}?format=pdf`);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');

    const ar = json(await s.teacher.client.get(`/api/reports/assignment/${s.ta.id}`));
    expect(ar.summary).toMatchObject({ students: 1, average: 4.5, attendanceRate: 100, homeworkCount: 1, homeworkRate: 0 });
    expect((await s.teacher2.client.get(`/api/reports/assignment/${s.ta.id}`)).statusCode).toBe(403);
    expect((await s.teacher.client.get(`/api/reports/class/${s.cls.id}`)).statusCode).toBe(403); // not homeroom
    await s.admin.client.patch(`/api/admin/classes/${s.cls.id}`, { homeroomTeacherId: s.teacher.user.id });
    expect(json(await s.teacher.client.get(`/api/reports/class/${s.cls.id}`)).summary.students).toBe(1);
    expect((await s.teacher.client.get('/api/reports/school')).statusCode).toBe(403);
    const summary = json(await s.admin.client.get('/api/reports/school'));
    expect(summary.classes.map((c: { className: string }) => c.className)).toEqual(['7-A', '8-A']);
  });

  it('checks rooms and shifts when placing lessons', async () => {
    const s = await school();
    expect(
      (
        await s.admin.client.put('/api/admin/lesson-times/1', {
          items: [
            { lessonNumber: 1, startsAt: '08:00', endsAt: '08:45' },
            { lessonNumber: 2, startsAt: '08:40', endsAt: '09:20' },
          ],
        })
      ).statusCode,
    ).toBe(400);
    await s.admin.client.put('/api/admin/lesson-times/1', { items: [{ lessonNumber: 1, startsAt: '08:00', endsAt: '08:45' }] });
    await s.admin.client.put('/api/admin/lesson-times/2', { items: [{ lessonNumber: 1, startsAt: '13:30', endsAt: '14:15' }] });
    const ta2 = json(await s.admin.client.post('/api/admin/assignments', { teacherId: s.teacher.user.id, classId: s.other.id, subjectId: s.math.id })).item;
    expect((await s.admin.client.put('/api/admin/schedule', { assignmentId: s.ta.id, weekday: 1, lessonNumber: 1, room: '204' })).statusCode).toBe(200);
    // Same teacher, same shift and lesson → clash.
    expect((await s.admin.client.put('/api/admin/schedule', { assignmentId: ta2.id, weekday: 1, lessonNumber: 1 })).statusCode).toBe(409);
    // Second shift: lesson 1 is in the afternoon → allowed.
    await s.admin.client.patch(`/api/admin/classes/${s.other.id}`, { shift: 2 });
    expect((await s.admin.client.put('/api/admin/schedule', { assignmentId: ta2.id, weekday: 1, lessonNumber: 1, room: '204' })).statusCode).toBe(200);
    // Another teacher in the same room at the same time → room clash.
    await s.admin.client.patch(`/api/admin/classes/${s.other.id}`, { shift: 1 });
    const third = json(await s.admin.client.post('/api/admin/classes', { name: '9-A', gradeLevel: 9 })).item;
    const ta3 = json(await s.admin.client.post('/api/admin/assignments', { teacherId: s.teacher2.user.id, classId: third.id, subjectId: s.math.id })).item;
    const clash = await s.admin.client.put('/api/admin/schedule', { assignmentId: ta3.id, weekday: 1, lessonNumber: 1, room: '204' });
    expect(clash.statusCode).toBe(409);
    expect(json(clash).error.message).toContain('xona');
  });

  it('shows a readable personal activity history', async () => {
    const s = await school();
    await s.teacher.client.post('/api/teacher/homework', { assignmentId: s.ta.id, title: 'Faollik', dueDate: addDays(schoolToday(), 1) });
    const items = json(await s.teacher.client.get('/api/me/activity')).items;
    expect(items[0]).toMatchObject({ action: 'homework.create', label: 'Uy vazifasi berildi' });
    const audit = json(await s.admin.client.get('/api/admin/audit?group=homework'));
    expect(audit.items.every((i: { action: string }) => i.action.startsWith('homework.'))).toBe(true);
    expect(audit.items[0].label).toBe('Uy vazifasi berildi');
  });
});
