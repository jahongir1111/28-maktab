import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { examAttempts, exams, files, notifications } from '@m28/core/db/schema.js';
import { schoolClock, schoolDateTime } from '@m28/core/lib/time.js';
import { cleanupExamImages } from '@m28/core/services/exam-import.js';
import { closeDueExams, examPhase, examTelegramCard } from '@m28/core/services/exams.js';
import { createGroup, setGroupMembers } from '@m28/core/services/groups.js';
import { buildDocx } from '@m28/core/testing/test-files.js';
import { json, makeApp, markVerified, resetData, userClient } from './helpers.js';

/**
 * «Fayldan test» end to end through the API: the teacher uploads a Word file, gets the questions with
 * their problems, saves the checked test with only the day and the start time (Asia/Tashkent); the
 * class gets «YANGI TEST REJALASHTIRILDI», the test stays closed until then, opens, closes itself,
 * and the results show who took it and who did not.
 */
let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(async () => {
  await resetData();
});

const lists = [
  {
    id: 1,
    levels: [
      { fmt: 'decimal' as const, text: '%1.' },
      { fmt: 'upperLetter' as const, text: '%2)' },
    ],
  },
];
const WORD = () =>
  buildDocx(
    [
      'Biologiya. 10-sinf. Nazorat testi',
      'Mavzu: 1-bob. Hujayra',
      'Vaqt: 20 daqiqa',
      { runs: ['Hujayraning energiya stansiyasi?'], list: { id: 1 } },
      { runs: ['Ribosoma'], list: { id: 1, level: 1 } },
      { runs: [{ text: 'Mitoxondriya', bold: true }], list: { id: 1, level: 1 } },
      { runs: ['Yadro'], list: { id: 1, level: 1 } },
      { runs: ['Rasmdagi organoid?'], list: { id: 1 }, picture: true },
      { runs: ['* ', 'A) Xloroplast'] },
      { runs: ['B) Golji'] },
      { runs: ['Variantlari yo‘q savol'], list: { id: 1 } },
    ],
    lists,
  );

async function school() {
  const admin = await userClient(app, 'admin', 'admin1');
  const cls = json(await admin.client.post('/api/admin/classes', { name: '10-A', gradeLevel: 10 })).item;
  const other = json(await admin.client.post('/api/admin/classes', { name: '9-B', gradeLevel: 9 })).item;
  const subj = json(await admin.client.post('/api/admin/subjects', { name: 'Biologiya' })).item;
  const teacher = await userClient(app, 'teacher', 'teacher1', { fullName: 'Dadonov Tohir Ismoilovich' });
  const teacher2 = await userClient(app, 'teacher', 'teacher2');
  const student = await userClient(app, 'student', 'student1', { classId: cls.id, fullName: 'Karimov Anvar' });
  const classmate = await userClient(app, 'student', 'student3', { classId: cls.id, fullName: 'Aliyev Bobur' });
  const stranger = await userClient(app, 'student', 'student2', { classId: other.id });
  const parent = await userClient(app, 'parent', 'parent1');
  const ta = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id })).item;
  const group = await createGroup(admin.user.id, cls.id, '1-guruh');
  await setGroupMembers(admin.user.id, group.id, [classmate.user.id]);
  const subj2 = json(await admin.client.post('/api/admin/subjects', { name: 'Ingliz tili' })).item;
  const taGroup = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj2.id, groupId: group.id })).item;
  const code = json(await admin.client.post(`/api/admin/students/${student.user.id}/parent-code`)).code;
  await markVerified(parent.user.id, student.user.id);
  expect((await parent.client.post('/api/parent/link', { code })).statusCode).toBe(200);
  return { admin, cls, subj, teacher, teacher2, student, classmate, stranger, parent, ta, taGroup };
}

const upload = (c: Awaited<ReturnType<typeof userClient>>['client'], data: Buffer, name = 'biologiya.docx') => c.upload('/api/exams/import', {}, [{ name, data }]);
const notes = (userId: string, kind = 'exam.new') =>
  db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.kind, kind)));
/** The checked questions as the website sends them (problems fixed, answers confirmed). */
const ready = (questions: { type: string; text: string; options: string[]; correct: (number | string)[]; imageId: string | null }[]) =>
  questions.map((q) => ({ type: q.type, text: q.text, options: q.options, correct: q.correct, imageId: q.imageId }));
const tomorrow = () => schoolClock(new Date(Date.now() + 86_400_000)).date;

describe('reading a test file', () => {
  it('returns the questions with their problems and stores the picture for its teacher only', async () => {
    const s = await school();
    expect((await upload(s.student.client, WORD())).statusCode).toBe(403);
    expect((await s.teacher.client.upload('/api/exams/import', {}, [])).statusCode).toBe(400);
    const res = await upload(s.teacher.client, WORD());
    expect(res.statusCode).toBe(200);
    const r = json(res);
    expect(r).toMatchObject({ format: 'docx', title: 'Biologiya. 10-sinf. Nazorat testi', topic: '1-bob. Hujayra', timeLimitMin: 20, defaultTimeLimitMin: 30 });
    expect(r.summary).toEqual({ questions: 3, errors: 1, unconfirmed: 1, images: 1 });
    expect(
      r.questions.map((q: { text: string; correct: number[]; correctFrom: string | null; needsConfirm: boolean; issues: { code: string }[] }) => [
        q.text,
        q.correct,
        q.correctFrom,
        q.needsConfirm,
        q.issues.map((i) => i.code),
      ]),
    ).toEqual([
      ['Hujayraning energiya stansiyasi?', [1], 'format', true, ['unconfirmed']],
      ['Rasmdagi organoid?', [0], 'marker', false, []],
      ['Variantlari yo‘q savol', [], null, false, ['few_options']],
    ]);
    const imageId = r.questions[1].imageId as string;
    expect(r.questions[1].imageUrl).toBe(`/api/files/${imageId}`);
    const img = await s.teacher.client.get(`/api/files/${imageId}`);
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    // Not in a test yet: nobody else sees it.
    expect((await s.teacher2.client.get(`/api/files/${imageId}`)).statusCode).toBe(404);
    expect((await s.student.client.get(`/api/files/${imageId}`)).statusCode).toBe(404);
    // Bad files: a clear reason.
    expect(json(await upload(s.teacher.client, Buffer.from('oddiy matn, savol yo‘q'), 'x.txt')).error.code).toBe('no_questions');
    expect(json(await upload(s.teacher.client, WORD().subarray(0, 300), 'yarim.docx')).error.code).toBe('file_corrupt');
    // Pictures of a file never saved as a test are removed after a day.
    await db
      .update(files)
      .set({ createdAt: new Date(Date.now() - 25 * 3_600_000) })
      .where(eq(files.id, imageId));
    expect(await cleanupExamImages()).toBe(1);
    expect((await s.teacher.client.get(`/api/files/${imageId}`)).statusCode).toBe(404);
  });
});

describe('a test with only its day and start time', () => {
  it('is published closed, announced, opens on time, closes itself; results show who did not take it', async () => {
    const s = await school();
    const r = json(await upload(s.teacher.client, WORD()));
    const questions = ready(r.questions.slice(0, 2));
    const body = { assignmentId: s.ta.id, title: r.title, topic: r.topic, date: tomorrow(), time: '10:00', timeLimitMin: r.timeLimitMin, sourceName: r.fileName, questions };
    expect((await s.teacher2.client.post('/api/exams/schedule', body)).statusCode).toBe(403);
    expect((await s.student.client.post('/api/exams/schedule', body)).statusCode).toBe(403);
    expect(json(await s.teacher.client.post('/api/exams/schedule', { ...body, date: '2026-02-30' })).error.message).toMatch(/noto‘g‘ri/);
    const yesterday = schoolClock(new Date(Date.now() - 86_400_000)).date;
    expect(json(await s.teacher.client.post('/api/exams/schedule', { ...body, date: yesterday })).error.code).toBe('time_passed');
    // Another teacher's picture cannot be put into this test.
    const foreign = json(await upload(s.teacher2.client, WORD())).questions[1].imageId;
    expect(json(await s.teacher.client.post('/api/exams/schedule', { ...body, questions: [{ ...questions[1]!, imageId: foreign }] })).error.code).toBe('exam_image_missing');

    const created = await s.teacher.client.post('/api/exams/schedule', body);
    expect(created.statusCode).toBe(201);
    const exam = json(created).exam;
    const opensAt = schoolDateTime(tomorrow(), '10:00')!;
    expect(new Date(exam.opensAt).getTime()).toBe(opensAt.getTime());
    expect(new Date(exam.closesAt).getTime()).toBe(opensAt.getTime() + 20 * 60_000);
    expect(exam).toMatchObject({
      status: 'published',
      phase: 'scheduled',
      phaseLabel: 'Rejalashtirilgan',
      time: '10:00',
      topic: '1-bob. Hujayra',
      sourceName: 'biologiya.docx',
      timeLimitMin: 20,
      maxAttempts: 1,
    });

    // «YANGI TEST REJALASHTIRILDI» to the class (not to another class), with the card and a link.
    const [n] = await notes(s.student.user.id);
    expect(n).toMatchObject({ title: 'Yangi test rejalashtirildi', link: `/app/exams/${exam.id}` });
    expect(n!.body.split('\n')).toEqual([
      'Fan: Biologiya',
      'Sinf: 10-A',
      'Mavzu: 1-bob. Hujayra',
      'O‘qituvchi: Dadonov T.I.',
      `Sana: ${exam.day}`,
      'Boshlanish vaqti: 10:00',
      'Davomiyligi: 20 daqiqa',
      'Savollar: 2 ta',
    ]);
    expect(await notes(s.classmate.user.id)).toHaveLength(1);
    expect(await notes(s.stranger.user.id)).toHaveLength(0);
    expect((await examTelegramCard(exam.id))!.heading).toBe('YANGI TEST REJALASHTIRILDI');

    // The student's card: subject, topic, teacher, class, day, time, state — and no start yet.
    const card = json(await s.student.client.get(`/api/me/exams/${exam.id}`)).item;
    expect(card).toMatchObject({
      title: r.title,
      subjectName: 'Biologiya',
      topic: '1-bob. Hujayra',
      teacherName: 'Dadonov Tohir Ismoilovich',
      className: '10-A',
      groupName: null,
      time: '10:00',
      phase: 'scheduled',
      state: 'scheduled',
      canStart: false,
    });
    expect((await s.stranger.client.get(`/api/me/exams/${exam.id}`)).statusCode).toBe(404);
    const early = await s.student.client.post(`/api/exams/${exam.id}/start`);
    expect(early.statusCode).toBe(409);
    expect(json(early).error.message).toMatch(/ochilmagan/);

    // Moved before anyone started: the class is told.
    const moved = await s.teacher.client.put(`/api/exams/${exam.id}`, {
      title: r.title,
      topic: r.topic,
      timeLimitMin: 20,
      maxAttempts: 1,
      opensAt: schoolDateTime(tomorrow(), '11:00')!.toISOString(),
      closesAt: schoolDateTime(tomorrow(), '11:20')!.toISOString(),
      showAnswers: true,
      questions,
    });
    expect(moved.statusCode).toBe(200);
    const [m] = await notes(s.student.user.id, 'exam.moved');
    expect(m).toMatchObject({ title: 'Test vaqti o‘zgardi' });
    expect(m!.body).toContain('Boshlanish vaqti: 11:00');

    // The time comes (moved here to now): it opens; the questions carry no answers; the picture is theirs now.
    await db
      .update(exams)
      .set({ opensAt: new Date(Date.now() - 60_000), closesAt: new Date(Date.now() + 19 * 60_000) })
      .where(eq(exams.id, exam.id));
    expect(json(await s.student.client.get('/api/me/exams')).items[0]).toMatchObject({ phase: 'open', state: 'available', canStart: true });
    const started = json(await s.student.client.post(`/api/exams/${exam.id}/start`));
    expect(started.questions[0]).not.toHaveProperty('correct');
    const picture = started.questions[1].imageUrl as string;
    expect(picture).toMatch(/^\/api\/files\//);
    expect((await s.student.client.get(picture)).statusCode).toBe(200);
    expect((await s.parent.client.get(picture)).statusCode).toBe(200);
    expect((await s.stranger.client.get(picture)).statusCode).toBe(404);
    const [q1, q2] = started.questions;
    const done = json(await s.student.client.post(`/api/exam-attempts/${started.attempt.id}/submit`, { answers: { [q1.id]: [1], [q2.id]: [1] } }));
    expect(done.attempt).toMatchObject({ status: 'graded', score: 1, maxScore: 2 });
    expect(done.counts).toEqual({ correct: 1, wrong: 1, empty: 0, pending: 0 });

    // The teacher: who took it (counts) and who did not.
    const res = json(await s.teacher.client.get(`/api/exams/${exam.id}`));
    expect(res.summary).toEqual({ students: 2, submitted: 1, notSubmitted: 1 });
    expect(res.roster).toEqual([
      { id: s.classmate.user.id, fullName: 'Aliyev Bobur', status: 'not_started' },
      { id: s.student.user.id, fullName: 'Karimov Anvar', status: 'submitted' },
    ]);
    expect(res.attempts[0]).toMatchObject({ studentName: 'Karimov Anvar', score: 1, counts: { correct: 1, wrong: 1, empty: 0, pending: 0 } });

    // The classmate starts and leaves it open; the time ends: the job closes the test and grades the attempt.
    const late = json(await s.classmate.client.post(`/api/exams/${exam.id}/start`));
    await s.classmate.client.put(`/api/exam-attempts/${late.attempt.id}/answers`, { answers: { [late.questions[0].id]: [1] } });
    await db
      .update(exams)
      .set({ closesAt: new Date(Date.now() - 60_000) })
      .where(eq(exams.id, exam.id));
    expect(await closeDueExams()).toBe(1);
    expect(await closeDueExams()).toBe(0);
    const closedRow = await db.query.exams.findFirst({ where: eq(exams.id, exam.id) });
    expect(closedRow!.status).toBe('closed');
    expect(examPhase(closedRow!)).toBe('ended');
    const auto = await db.query.examAttempts.findFirst({ where: eq(examAttempts.id, late.attempt.id) });
    expect(auto).toMatchObject({ status: 'graded', score: 1 });
    expect(json(await s.student.client.get(`/api/me/exams/${exam.id}`)).item).toMatchObject({ phase: 'ended', state: 'done', canStart: false });
  });

  it('a group test reaches only the group, and a test whose day is today opens at once', async () => {
    const s = await school();
    const now = schoolClock(new Date());
    const created = json(
      await s.teacher.client.post('/api/exams/schedule', {
        assignmentId: s.taGroup.id,
        title: 'Ingliz tili: so‘zlar',
        date: now.date,
        time: now.time,
        questions: [{ type: 'single', text: 'Cat?', options: ['mushuk', 'it'], correct: [0] }],
      }),
    );
    // No length in the request: the platform's standard (30 minutes).
    expect(created.exam).toMatchObject({ phase: 'open', timeLimitMin: 30 });
    expect(await notes(s.classmate.user.id)).toHaveLength(1);
    expect(await notes(s.student.user.id)).toHaveLength(0);
    expect((await s.student.client.post(`/api/exams/${created.exam.id}/start`)).statusCode).toBe(404);
    expect((await s.classmate.client.post(`/api/exams/${created.exam.id}/start`)).statusCode).toBe(200);
    const [n] = await notes(s.classmate.user.id);
    expect(n!.title).toBe('Yangi test');
    expect(n!.body).toContain('Sinf: 10-A, 1-guruh');
  });
});
