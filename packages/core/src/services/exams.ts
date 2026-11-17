/**
 * Exams and tests. A teacher (or an administrator) builds a test for one teaching assignment — by hand
 * or from a file (services/exam-import.ts) with only the day and the start time — and the server runs
 * every attempt: the test stays closed until its time (Asia/Tashkent) and closes itself when the time
 * is over, the questions go out without the answers, the answers are kept, the time limit and the
 * number of attempts are enforced, and the server grades. Choices are graded at once; a short answer
 * is graded at once when the teacher gave accepted answers, otherwise by hand. Submitting twice never
 * grades twice (the attempt is closed atomically). Results reach the student and parents.
 */
import { and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import { db, type Tx } from '../db/index.js';
import {
  classes,
  classGroups,
  examAttempts,
  examQuestions,
  exams,
  files,
  parentLinks,
  studentProfiles,
  subjects,
  teachingAssignments,
  users,
  type ExamQuestionType,
  type ExamStatus,
} from '../db/schema.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { fmtUzDay, schoolClock, schoolDateTime } from '../lib/time.js';
import { getAssignment } from './academic.js';
import { type Actor, assertAssignmentAccess, assertCanViewStudent, parentIdsOf } from './access.js';
import { audit } from './audit.js';
import { assignmentRoster, assignmentVisibleTo } from './groups.js';
import { createNotifications, dispatchNotifications, type NotificationInput } from './notifications.js';
import { shortName } from './online-lessons.js';
import { getExamDefaultMinutes } from './school.js';

export type QuestionInput = { type: ExamQuestionType; text: string; options?: string[]; correct: (number | string)[]; points?: number; imageId?: string | null };
export type ExamInput = {
  assignmentId: string;
  title: string;
  topic?: string | null;
  description?: string | null;
  timeLimitMin?: number | null;
  maxAttempts?: number;
  opensAt?: string | null;
  closesAt?: string | null;
  showAnswers?: boolean;
  questions: QuestionInput[];
};
export type Answer = number[] | string;

/** Answers are still accepted this long after the deadline (network delays). */
const GRACE_MS = 30_000;
export const TRUE_FALSE = ['To‘g‘ri', 'Noto‘g‘ri'];
/** A test's length when the file (or the teacher) does not say — the editor's standard too. */
export const DEFAULT_TEST_MINUTES = 30;

// ---------------------------------------------------------------- the test's state (server time)

export type ExamPhase = 'draft' | 'scheduled' | 'open' | 'ended';
export const EXAM_PHASE_LABEL: Record<ExamPhase, string> = { draft: 'Qoralama', scheduled: 'Rejalashtirilgan', open: 'Ochiq', ended: 'Yakunlangan' };

/** Closed until its start, open until its end; the time is the server's, never the device's. */
export function examPhase(e: { status: ExamStatus; opensAt: Date | null; closesAt: Date | null }, now = Date.now()): ExamPhase {
  if (e.status === 'draft') return 'draft';
  if (e.status === 'closed' || (e.closesAt && e.closesAt.getTime() <= now)) return 'ended';
  if (e.opensAt && e.opensAt.getTime() > now) return 'scheduled';
  return 'open';
}

/** The day and start time on the school's clock (shown on cards; the teacher sets exactly these). */
const whenOf = (e: { opensAt: Date | null; publishedAt: Date | null; createdAt: Date }) => {
  const at = e.opensAt ?? e.publishedAt ?? e.createdAt;
  return { ...schoolClock(at), day: fmtUzDay(at) };
};

type CardSource = {
  title: string;
  topic: string | null;
  subjectName: string;
  className: string;
  groupName: string | null;
  teacherName: string;
  opensAt: Date | null;
  closesAt: Date | null;
  publishedAt?: Date | null;
  timeLimitMin: number | null;
  questions: number;
};

/** «YANGI TEST REJALASHTIRILDI» card: Fan, Sinf, Mavzu, O‘qituvchi, Sana, Boshlanish vaqti, Davomiyligi, Savollar. */
export function examCardLines(e: CardSource): (readonly [string, string])[] {
  const at = e.opensAt ?? e.publishedAt ?? new Date();
  const length = e.timeLimitMin ? `${e.timeLimitMin} daqiqa` : e.closesAt ? `${fmtUzDay(e.closesAt)}, ${schoolClock(e.closesAt).time} gacha` : 'cheklanmagan';
  return [
    ['Fan', e.subjectName],
    ['Sinf', e.groupName ? `${e.className}, ${e.groupName}` : e.className],
    ['Mavzu', e.topic || e.title],
    ['O‘qituvchi', shortName(e.teacherName)],
    ['Sana', fmtUzDay(at)],
    ['Boshlanish vaqti', schoolClock(at).time],
    ['Davomiyligi', length],
    ['Savollar', `${e.questions} ta`],
  ] as const;
}

const examPath = (id: string) => `/app/exams/${id}`;
/** Question pictures are served by the common file route, behind canReadExamImage (file-access.ts). */
const imageUrl = (fileId: string | null) => (fileId ? `/api/files/${fileId}` : null);

/** «O‘zbek» apostrophes, case and spaces do not decide a short answer. */
export function normalizeAnswer(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ʻʼ‘’`´']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function checkQuestion(q: QuestionInput, i: number) {
  const n = i + 1;
  const text = (q.text ?? '').trim();
  if (text.length < 1 || text.length > 2000) throw badRequest(`${n}-savol matni 1–2000 belgi bo‘lsin`);
  const points = q.points ?? 1;
  if (!Number.isInteger(points) || points < 1 || points > 100) throw badRequest(`${n}-savol balli 1–100`);
  const idx = (v: unknown, len: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < len;
  if (q.type === 'single' || q.type === 'multiple') {
    const options = (q.options ?? []).map((o) => String(o).trim());
    if (options.length < 2 || options.length > 8) throw badRequest(`${n}-savol: 2–8 ta javob varianti bo‘lsin`);
    if (options.some((o) => o.length < 1 || o.length > 300)) throw badRequest(`${n}-savol: har bir variant 1–300 belgi`);
    if (new Set(options.map(normalizeAnswer)).size !== options.length) throw badRequest(`${n}-savol: variantlar takrorlanmasin`);
    const correct = [...new Set(q.correct)].map(Number);
    if (!correct.every((c) => idx(c, options.length))) throw badRequest(`${n}-savol: to‘g‘ri javob variantlardan biri bo‘lsin`);
    if (q.type === 'single' && correct.length !== 1) throw badRequest(`${n}-savol: bitta to‘g‘ri javobni belgilang`);
    if (q.type === 'multiple' && correct.length < 1) throw badRequest(`${n}-savol: kamida bitta to‘g‘ri javobni belgilang`);
    return { type: q.type, text, options, correct: correct.sort((a, b) => a - b), points, imageFileId: q.imageId ?? null };
  }
  if (q.type === 'true_false') {
    const c = Number(q.correct[0]);
    if (q.correct.length !== 1 || !idx(c, 2)) throw badRequest(`${n}-savol: «To‘g‘ri» yoki «Noto‘g‘ri» ni tanlang`);
    return { type: q.type, text, options: [] as string[], correct: [c], points, imageFileId: q.imageId ?? null };
  }
  if (q.type === 'short') {
    const accepted = [...new Set(q.correct.map((c) => String(c).trim()).filter(Boolean))];
    if (accepted.length > 10 || accepted.some((a) => a.length > 200)) throw badRequest(`${n}-savol: ko‘pi bilan 10 ta qabul qilinadigan javob, har biri 200 belgigacha`);
    return { type: q.type, text, options: [] as string[], correct: accepted, points, imageFileId: q.imageId ?? null };
  }
  throw badRequest(`${n}-savol turi noto‘g‘ri`);
}

function checkExam(input: Omit<ExamInput, 'assignmentId'>) {
  const title = (input.title ?? '').trim();
  if (title.length < 2 || title.length > 200) throw badRequest('Test nomi 2–200 belgi bo‘lsin');
  const description = input.description?.trim().slice(0, 2000) || null;
  const topic = input.topic?.trim().slice(0, 200) || null;
  const timeLimitMin = input.timeLimitMin ?? null;
  if (timeLimitMin !== null && !(Number.isInteger(timeLimitMin) && timeLimitMin >= 1 && timeLimitMin <= 300)) throw badRequest('Vaqt 1–300 daqiqa');
  const maxAttempts = input.maxAttempts ?? 1;
  if (!(Number.isInteger(maxAttempts) && maxAttempts >= 1 && maxAttempts <= 10)) throw badRequest('Urinishlar soni 1–10');
  const opensAt = input.opensAt ? new Date(input.opensAt) : null;
  const closesAt = input.closesAt ? new Date(input.closesAt) : null;
  if ((opensAt && Number.isNaN(opensAt.getTime())) || (closesAt && Number.isNaN(closesAt.getTime()))) throw badRequest('Sana noto‘g‘ri');
  if (opensAt && closesAt && opensAt >= closesAt) throw badRequest('Yopilish vaqti ochilishdan keyin bo‘lsin');
  if (!Array.isArray(input.questions) || input.questions.length < 1 || input.questions.length > 100) throw badRequest('Testda 1–100 ta savol bo‘lsin');
  return { title, description, topic, timeLimitMin, maxAttempts, opensAt, closesAt, showAnswers: input.showAnswers ?? true, questions: input.questions.map(checkQuestion) };
}

/**
 * Question pictures: a picture the teacher uploaded with a file (theirs, not yet in another test) or
 * one already in this test. Anything else is refused — a test cannot borrow another test's pictures.
 */
async function checkImages(tx: Tx, actor: Actor, examId: string | null, questions: { imageFileId: string | null }[]) {
  const ids = [...new Set(questions.map((q) => q.imageFileId).filter((x): x is string => Boolean(x)))];
  if (!ids.length) return;
  const rows = await tx.select({ id: files.id, kind: files.kind, ownerId: files.ownerId }).from(files).where(inArray(files.id, ids));
  const used = await tx.select({ fileId: examQuestions.imageFileId, examId: examQuestions.examId }).from(examQuestions).where(inArray(examQuestions.imageFileId, ids));
  for (const id of ids) {
    const f = rows.find((r) => r.id === id);
    const inThis = used.some((u) => u.fileId === id && u.examId === examId);
    const inOther = used.some((u) => u.fileId === id && u.examId !== examId);
    const ok = f?.kind === 'exam_image' && !inOther && (inThis || f.ownerId === actor.id);
    if (!ok) throw badRequest('Savol rasmi topilmadi — faylni qayta yuklang', 'exam_image_missing');
  }
}

/** The test's people and words: its class/group, subject, teacher. */
async function examInfo(assignmentId: string) {
  const info = await getAssignment(assignmentId);
  if (!info) throw notFound('Dars biriktiruvi topilmadi');
  return info;
}

/** «YANGI TEST REJALASHTIRILDI» (or «Test vaqti o‘zgardi») to the class/group, on the site, the app and Telegram. */
async function announceExam(
  tx: Tx,
  exam: { id: string; title: string; topic: string | null; opensAt: Date | null; closesAt: Date | null; timeLimitMin: number | null; publishedAt: Date | null },
  info: NonNullable<Awaited<ReturnType<typeof getAssignment>>>,
  questions: number,
  kind: 'new' | 'moved',
) {
  const roster = await assignmentRoster({ classId: info.classId, groupId: info.groupId }, tx);
  const body = examCardLines({ ...exam, subjectName: info.subjectName, className: info.className, groupName: info.groupName, teacherName: info.teacherName, questions })
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  const future = exam.opensAt !== null && exam.opensAt.getTime() > Date.now();
  const title = kind === 'moved' ? 'Test vaqti o‘zgardi' : future ? 'Yangi test rejalashtirildi' : 'Yangi test';
  const stamp = exam.opensAt?.getTime() ?? 0;
  return createNotifications(
    tx,
    roster.map((s) => ({
      userId: s.id,
      kind: kind === 'moved' ? 'exam.moved' : 'exam.new',
      title,
      body,
      link: examPath(exam.id),
      dedupeKey: kind === 'moved' ? `exam-move:${exam.id}:${stamp}:${s.id}` : `exam:${exam.id}:${s.id}`,
    })),
  );
}

async function examRow(id: string) {
  const exam = await db.query.exams.findFirst({ where: eq(exams.id, id) });
  if (!exam) throw notFound('Test topilmadi');
  return exam;
}

async function manageable(actor: Actor, id: string) {
  const exam = await examRow(id);
  await assertAssignmentAccess(actor, exam.assignmentId);
  return exam;
}

async function attemptCount(examId: string) {
  const [r] = await db.select({ n: count() }).from(examAttempts).where(eq(examAttempts.examId, examId));
  return r?.n ?? 0;
}

const questionsOf = (examId: string, tx: Tx | typeof db = db) => tx.select().from(examQuestions).where(eq(examQuestions.examId, examId)).orderBy(asc(examQuestions.position));

// ---------------------------------------------------------------- teacher / administrator

export async function createExam(actor: Actor, input: ExamInput) {
  await assertAssignmentAccess(actor, input.assignmentId);
  const v = checkExam(input);
  const id = await db.transaction(async (tx) => {
    await checkImages(tx, actor, null, v.questions);
    const [exam] = await tx
      .insert(exams)
      .values({
        assignmentId: input.assignmentId,
        title: v.title,
        description: v.description,
        topic: v.topic,
        timeLimitMin: v.timeLimitMin,
        maxAttempts: v.maxAttempts,
        opensAt: v.opensAt,
        closesAt: v.closesAt,
        showAnswers: v.showAnswers,
        createdBy: actor.id,
      })
      .returning({ id: exams.id });
    await tx.insert(examQuestions).values(v.questions.map((q, i) => ({ examId: exam!.id, position: i + 1, ...q })));
    await audit(tx, actor.id, 'exam.create', 'exam', exam!.id, { title: v.title, questions: v.questions.length });
    return exam!.id;
  });
  return getExamForTeacher(actor, id);
}

/**
 * Questions can be changed only while nobody has started the test; the rest (title, window…) any time.
 * A published test moved before anyone started it: the class is told the new day and time.
 */
export async function updateExam(actor: Actor, id: string, input: Omit<ExamInput, 'assignmentId'>) {
  const exam = await manageable(actor, id);
  const v = checkExam(input);
  const started = (await attemptCount(id)) > 0;
  const moved = exam.status === 'published' && !started && (exam.opensAt?.getTime() ?? null) !== (v.opensAt?.getTime() ?? null);
  const info = moved ? await examInfo(exam.assignmentId) : null;
  const ids = await db.transaction(async (tx) => {
    if (!started) await checkImages(tx, actor, id, v.questions);
    await tx
      .update(exams)
      .set({
        title: v.title,
        description: v.description,
        topic: v.topic,
        opensAt: v.opensAt,
        closesAt: v.closesAt,
        showAnswers: v.showAnswers,
        updatedAt: new Date(),
        ...(started ? {} : { timeLimitMin: v.timeLimitMin, maxAttempts: v.maxAttempts }),
      })
      .where(eq(exams.id, id));
    if (!started) {
      await tx.delete(examQuestions).where(eq(examQuestions.examId, id));
      await tx.insert(examQuestions).values(v.questions.map((q, i) => ({ examId: id, position: i + 1, ...q })));
    }
    await audit(tx, actor.id, moved ? 'exam.reschedule' : 'exam.update', 'exam', id, { title: v.title, questionsChanged: !started, ...(moved ? { from: exam.opensAt, to: v.opensAt } : {}) });
    return moved && info ? announceExam(tx, { ...exam, ...v, id }, info, v.questions.length, 'moved') : [];
  });
  dispatchNotifications(ids);
  if (started && exam.status !== 'draft') return { ...(await getExamForTeacher(actor, id)), note: 'Test boshlangan: savollar, vaqt va urinishlar o‘zgartirilmadi' };
  return getExamForTeacher(actor, id);
}

export type ScheduleInput = {
  assignmentId: string;
  title: string;
  topic?: string | null;
  description?: string | null;
  /** The school's day and start time («2026-11-14», «10:00», Asia/Tashkent). */
  date: string;
  time: string;
  /** Minutes; the file's or the platform's standard when not given. */
  timeLimitMin?: number | null;
  questions: QuestionInput[];
  sourceName?: string | null;
};

/**
 * A ready test with only its day and start time: it is published at once, stays closed until then,
 * closes itself after its length, and the class gets «YANGI TEST REJALASHTIRILDI».
 */
export async function scheduleExam(actor: Actor, input: ScheduleInput) {
  await assertAssignmentAccess(actor, input.assignmentId);
  const opensAt = schoolDateTime(input.date, input.time);
  if (!opensAt) throw badRequest('Test kuni yoki boshlanish vaqti noto‘g‘ri');
  const minutes = input.timeLimitMin ?? (await getExamDefaultMinutes());
  const closesAt = new Date(opensAt.getTime() + minutes * 60_000);
  if (closesAt.getTime() <= Date.now()) throw badRequest('Bu vaqt o‘tib ketgan — boshqa kun yoki vaqt tanlang', 'time_passed');
  if (opensAt.getTime() > Date.now() + 366 * 86_400_000) throw badRequest('Test bir yildan uzoq oldinga qo‘yilmaydi');
  const v = checkExam({ ...input, timeLimitMin: minutes, maxAttempts: 1, opensAt: opensAt.toISOString(), closesAt: closesAt.toISOString(), showAnswers: true });
  const info = await examInfo(input.assignmentId);
  const sourceName = input.sourceName?.trim().slice(0, 200) || null;
  const { id, ids } = await db.transaction(async (tx) => {
    await checkImages(tx, actor, null, v.questions);
    const now = new Date();
    const [exam] = await tx
      .insert(exams)
      .values({
        assignmentId: input.assignmentId,
        title: v.title,
        description: v.description,
        topic: v.topic,
        sourceName,
        status: 'published',
        timeLimitMin: minutes,
        maxAttempts: 1,
        opensAt,
        closesAt,
        showAnswers: true,
        createdBy: actor.id,
        publishedAt: now,
      })
      .returning();
    await tx.insert(examQuestions).values(v.questions.map((q, i) => ({ examId: exam!.id, position: i + 1, ...q })));
    await audit(tx, actor.id, 'exam.schedule', 'exam', exam!.id, { title: v.title, questions: v.questions.length, opensAt, minutes, source: sourceName });
    return { id: exam!.id, ids: await announceExam(tx, exam!, info, v.questions.length, 'new') };
  });
  dispatchNotifications(ids);
  return getExamForTeacher(actor, id);
}

export async function setExamStatus(actor: Actor, id: string, status: Exclude<ExamStatus, 'draft'>) {
  const exam = await manageable(actor, id);
  if (status === 'published' && exam.status !== 'draft') throw conflict('Test allaqachon e’lon qilingan');
  if (status === 'closed' && exam.status !== 'published') throw conflict('Faqat e’lon qilingan test yopiladi');
  const info = await examInfo(exam.assignmentId);
  const questions = status === 'published' ? (await questionsOf(id)).length : 0;
  const ids = await db.transaction(async (tx) => {
    const publishedAt = new Date();
    await tx
      .update(exams)
      .set({ status, updatedAt: new Date(), ...(status === 'published' ? { publishedAt } : {}) })
      .where(eq(exams.id, id));
    const ids = status === 'published' ? await announceExam(tx, { ...exam, publishedAt }, info, questions, 'new') : [];
    await audit(tx, actor.id, status === 'published' ? 'exam.publish' : 'exam.close', 'exam', id, { title: exam.title, recipients: ids.length });
    return ids;
  });
  dispatchNotifications(ids);
  // Attempts still open when the test closes are graded with what was saved.
  if (status === 'closed') await finalizeExpired(id, true);
  return getExamForTeacher(actor, id);
}

/** A draft or a test nobody started can be deleted; otherwise it is closed (results are history). */
export async function deleteExam(actor: Actor, id: string) {
  const exam = await manageable(actor, id);
  if ((await attemptCount(id)) > 0) throw conflict('Bu testni topshirganlar bor — o‘chirib bo‘lmaydi, yoping', 'exam_has_attempts');
  await db.transaction(async (tx) => {
    await tx.delete(exams).where(eq(exams.id, id));
    await audit(tx, actor.id, 'exam.delete', 'exam', id, { title: exam.title });
  });
}

const examColumns = {
  id: exams.id,
  assignmentId: exams.assignmentId,
  title: exams.title,
  description: exams.description,
  topic: exams.topic,
  sourceName: exams.sourceName,
  status: exams.status,
  timeLimitMin: exams.timeLimitMin,
  maxAttempts: exams.maxAttempts,
  opensAt: exams.opensAt,
  closesAt: exams.closesAt,
  showAnswers: exams.showAnswers,
  publishedAt: exams.publishedAt,
  createdAt: exams.createdAt,
  subjectName: subjects.name,
};

export async function listExamsForTeacher(actor: Actor, assignmentId?: string) {
  if (assignmentId) await assertAssignmentAccess(actor, assignmentId);
  const conds = [];
  if (assignmentId) conds.push(eq(exams.assignmentId, assignmentId));
  if (actor.role === 'teacher') conds.push(eq(teachingAssignments.teacherId, actor.id));
  else if (actor.role !== 'admin') throw forbidden();
  const rows = await db
    .select({
      ...examColumns,
      className: classes.name,
      groupName: classGroups.name,
      questions: sql<number>`(select count(*)::int from ${examQuestions} q where q.exam_id = ${exams.id})`,
      submitted: sql<number>`(select count(*)::int from ${examAttempts} a where a.exam_id = ${exams.id} and a.status <> 'in_progress')`,
      students: sql<number>`(select count(distinct a.student_id)::int from ${examAttempts} a where a.exam_id = ${exams.id} and a.status <> 'in_progress')`,
      waiting: sql<number>`(select count(*)::int from ${examAttempts} a where a.exam_id = ${exams.id} and a.status = 'submitted')`,
      average: sql<number | null>`(select round(avg(a.score / nullif(a.max_score, 0)) * 100)::int from ${examAttempts} a where a.exam_id = ${exams.id} and a.status = 'graded')`,
    })
    .from(exams)
    .innerJoin(teachingAssignments, eq(teachingAssignments.id, exams.assignmentId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .innerJoin(classes, eq(classes.id, teachingAssignments.classId))
    .leftJoin(classGroups, eq(classGroups.id, teachingAssignments.groupId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(exams.createdAt))
    .limit(200);
  const now = Date.now();
  return rows.map((r) => {
    const phase = examPhase(r, now);
    return { ...r, phase, phaseLabel: EXAM_PHASE_LABEL[phase], ...whenOf(r) };
  });
}

/** Per question of an attempt: right, wrong, left empty, or waiting for the teacher (short answers). */
function answerCounts(questions: (typeof examQuestions.$inferSelect)[], a: { status: string; answers: Record<string, unknown>; points: Record<string, number> }) {
  let correct = 0;
  let wrong = 0;
  let empty = 0;
  let pending = 0;
  if (a.status === 'in_progress') return null;
  for (const q of questions) {
    const ans = a.answers[q.id];
    const given = Array.isArray(ans) ? ans.length > 0 : typeof ans === 'string' && ans.trim() !== '';
    const p = a.points[q.id];
    if (p === undefined) pending++;
    else if (p >= q.points) correct++;
    else if (given) wrong++;
    else empty++;
  }
  return { correct, wrong, empty, pending };
}

/**
 * One test for its teacher: the questions with their answers, every attempt with the right / wrong /
 * empty counts, and the class or group roster — who took it and who did not.
 */
export async function getExamForTeacher(actor: Actor, id: string) {
  const exam = await manageable(actor, id);
  await finalizeExpired(id);
  const info = await getAssignment(exam.assignmentId);
  const [questions, attempts, roster] = await Promise.all([
    questionsOf(id),
    db
      .select({
        id: examAttempts.id,
        studentId: examAttempts.studentId,
        studentName: users.fullName,
        attemptNo: examAttempts.attemptNo,
        status: examAttempts.status,
        startedAt: examAttempts.startedAt,
        submittedAt: examAttempts.submittedAt,
        score: examAttempts.score,
        maxScore: examAttempts.maxScore,
        pendingManual: examAttempts.pendingManual,
        answers: examAttempts.answers,
        points: examAttempts.points,
      })
      .from(examAttempts)
      .innerJoin(users, eq(users.id, examAttempts.studentId))
      .where(eq(examAttempts.examId, id))
      .orderBy(asc(users.fullName), asc(examAttempts.attemptNo)),
    info ? assignmentRoster({ classId: info.classId, groupId: info.groupId }) : Promise.resolve([]),
  ]);
  const phase = examPhase(exam);
  const took = new Set(attempts.filter((a) => a.status !== 'in_progress').map((a) => a.studentId));
  const started = new Set(attempts.map((a) => a.studentId));
  return {
    exam: {
      ...exam,
      subjectName: info?.subjectName ?? null,
      className: info?.className ?? null,
      groupName: info?.groupName ?? null,
      teacherName: info?.teacherName ?? null,
      phase,
      phaseLabel: EXAM_PHASE_LABEL[phase],
      ...whenOf(exam),
    },
    questions: questions.map((q) => ({
      id: q.id,
      position: q.position,
      type: q.type,
      text: q.text,
      options: q.type === 'true_false' ? TRUE_FALSE : q.options,
      correct: q.correct,
      points: q.points,
      imageId: q.imageFileId,
      imageUrl: imageUrl(q.imageFileId),
    })),
    attempts: attempts.map(({ answers, points, ...a }) => ({ ...a, counts: answerCounts(questions, { status: a.status, answers, points }) })),
    roster: roster.map((s) => ({ id: s.id, fullName: s.fullName, status: took.has(s.id) ? ('submitted' as const) : started.has(s.id) ? ('in_progress' as const) : ('not_started' as const) })),
    summary: { students: roster.length, submitted: roster.filter((s) => took.has(s.id)).length, notSubmitted: roster.filter((s) => !took.has(s.id)).length },
  };
}

/** One attempt with the answers (teacher of the assignment, administrator, the student, a linked parent). */
export async function getAttempt(actor: Actor, attemptId: string) {
  const attempt = await db.query.examAttempts.findFirst({ where: eq(examAttempts.id, attemptId) });
  if (!attempt) throw notFound('Urinish topilmadi');
  const exam = await examRow(attempt.examId);
  const staff = actor.role === 'admin' || actor.role === 'teacher';
  if (staff) await assertAssignmentAccess(actor, exam.assignmentId);
  else await assertCanViewStudent(actor, attempt.studentId);
  if (!staff && attempt.status === 'in_progress') throw forbidden('Urinish hali tugamagan');
  const questions = await questionsOf(exam.id);
  const reveal = staff || exam.showAnswers;
  const student = await db.query.users.findFirst({ where: eq(users.id, attempt.studentId), columns: { fullName: true } });
  return {
    attempt: { ...attempt, studentName: student?.fullName ?? null },
    exam: { id: exam.id, title: exam.title, showAnswers: exam.showAnswers },
    questions: questions.map((q) => ({
      id: q.id,
      position: q.position,
      type: q.type,
      text: q.text,
      options: q.type === 'true_false' ? TRUE_FALSE : q.options,
      points: q.points,
      imageUrl: imageUrl(q.imageFileId),
      answer: attempt.answers[q.id] ?? null,
      earned: attempt.points[q.id] ?? null,
      correct: reveal ? q.correct : null,
    })),
    counts: answerCounts(questions, attempt),
  };
}

/** Points for answers graded by hand (short answers without accepted texts — or a teacher's correction). */
export async function gradeAttempt(actor: Actor, attemptId: string, given: Record<string, number>) {
  const attempt = await db.query.examAttempts.findFirst({ where: eq(examAttempts.id, attemptId) });
  if (!attempt) throw notFound('Urinish topilmadi');
  const exam = await examRow(attempt.examId);
  await assertAssignmentAccess(actor, exam.assignmentId);
  if (attempt.status === 'in_progress') throw conflict('O‘quvchi hali topshirmagan');
  const questions = await questionsOf(exam.id);
  const points = { ...attempt.points };
  for (const [qid, p] of Object.entries(given)) {
    const q = questions.find((x) => x.id === qid);
    if (!q) throw badRequest('Savol bu testga tegishli emas');
    if (!(Number.isFinite(p) && p >= 0 && p <= q.points)) throw badRequest(`Ball 0–${q.points} oralig‘ida`);
    points[qid] = Math.round(p * 10) / 10;
  }
  const pending = questions.filter((q) => points[q.id] === undefined).length;
  const score = Object.values(points).reduce((a, b) => a + b, 0);
  const info = await getAssignment(exam.assignmentId);
  const parents = await parentIdsOf([attempt.studentId]);
  const ids = await db.transaction(async (tx) => {
    await tx
      .update(examAttempts)
      .set({ points, score, pendingManual: pending, status: pending ? 'submitted' : 'graded', gradedBy: actor.id, gradedAt: new Date() })
      .where(eq(examAttempts.id, attemptId));
    await audit(tx, actor.id, 'exam.grade', 'exam_attempt', attemptId, { examId: exam.id, studentId: attempt.studentId, from: attempt.score, to: score });
    return pending ? [] : resultNotices(tx, exam, info?.subjectName ?? '', attempt.studentId, score, attempt.maxScore, parents.get(attempt.studentId) ?? [], attemptId, `${attemptId}:${Date.now()}`);
  });
  dispatchNotifications(ids);
  return getAttempt(actor, attemptId);
}

/** «Test natijasi» to the student and their parents; it opens the attempt's result page. */
function resultNotices(tx: Tx, exam: { id: string; title: string }, subjectName: string, studentId: string, score: number, max: number, parentIds: string[], attemptId: string, key = attemptId) {
  const pct = max ? Math.round((score / max) * 100) : 0;
  const body = `${subjectName}: «${exam.title}» — ${fmtScore(score)} / ${fmtScore(max)} ball (${pct}%)`;
  const link = `/app/exam-attempts/${attemptId}`;
  const items: NotificationInput[] = [
    { userId: studentId, kind: 'exam.result', title: 'Test natijasi', body, link, dedupeKey: `exam-res:${key}:${studentId}` },
    ...parentIds.map((pid) => ({ userId: pid, kind: 'exam.result', title: 'Farzandingizning test natijasi', body, link, dedupeKey: `exam-res:${key}:${pid}` })),
  ];
  return createNotifications(tx, items);
}

const fmtScore = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

// ---------------------------------------------------------------- student

/** What the student sees on a test's card (and what decides «Testni boshlash»). */
export type StudentExamState = 'scheduled' | 'available' | 'in_progress' | 'done' | 'missed';

/**
 * Tests a student gets (published or closed, of their class or group), with their own attempts. The
 * card carries the subject, topic, teacher, class and group, the day and start time and the state —
 * computed here, from the server's clock.
 */
export async function listExamsForStudent(studentId: string) {
  const profile = await db.query.studentProfiles.findFirst({ where: eq(studentProfiles.userId, studentId), columns: { classId: true } });
  if (!profile?.classId) return [];
  await finalizeExpiredForStudent(studentId);
  const rows = await db
    .select({
      ...examColumns,
      className: classes.name,
      groupName: classGroups.name,
      teacherName: users.fullName,
      questions: sql<number>`(select count(*)::int from ${examQuestions} q where q.exam_id = ${exams.id})`,
    })
    .from(exams)
    .innerJoin(teachingAssignments, eq(teachingAssignments.id, exams.assignmentId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .innerJoin(classes, eq(classes.id, teachingAssignments.classId))
    .innerJoin(users, eq(users.id, teachingAssignments.teacherId))
    .leftJoin(classGroups, eq(classGroups.id, teachingAssignments.groupId))
    .where(and(eq(teachingAssignments.classId, profile.classId), assignmentVisibleTo(studentId), inArray(exams.status, ['published', 'closed'])))
    .orderBy(desc(sql`coalesce(${exams.opensAt}, ${exams.publishedAt})`))
    .limit(200);
  if (!rows.length) return [];
  const attempts = await db
    .select()
    .from(examAttempts)
    .where(
      and(
        eq(examAttempts.studentId, studentId),
        inArray(
          examAttempts.examId,
          rows.map((r) => r.id),
        ),
      ),
    )
    .orderBy(asc(examAttempts.attemptNo));
  const now = Date.now();
  return rows.map((r) => {
    const mine = attempts.filter((a) => a.examId === r.id);
    const phase = examPhase(r, now);
    const open = phase === 'open';
    const graded = mine.filter((a) => a.status === 'graded');
    const best = graded.reduce<number | null>((b, a) => (a.score !== null && (b === null || a.score > b) ? a.score : b), null);
    const inProgress = mine.find((a) => a.status === 'in_progress') ?? null;
    const canStart = open && (inProgress !== null || mine.length < r.maxAttempts);
    const state: StudentExamState = inProgress && open ? 'in_progress' : canStart ? 'available' : phase === 'scheduled' ? 'scheduled' : mine.length ? 'done' : 'missed';
    return {
      ...r,
      phase,
      phaseLabel: EXAM_PHASE_LABEL[phase],
      state,
      ...whenOf(r),
      attemptsUsed: mine.length,
      canStart,
      inProgressId: inProgress?.id ?? null,
      bestScore: best,
      maxScore: mine[0]?.maxScore ?? null,
      waitingManual: mine.some((a) => a.status === 'submitted'),
      attempts: mine.map((a) => ({ id: a.id, attemptNo: a.attemptNo, status: a.status, score: a.score, maxScore: a.maxScore, submittedAt: a.submittedAt })),
    };
  });
}

async function examForStudent(studentId: string, examId: string) {
  const [row] = await db
    .select({ exam: exams, classId: teachingAssignments.classId, subjectName: subjects.name })
    .from(exams)
    .innerJoin(teachingAssignments, eq(teachingAssignments.id, exams.assignmentId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .innerJoin(studentProfiles, and(eq(studentProfiles.userId, studentId), eq(studentProfiles.classId, teachingAssignments.classId)))
    .where(and(eq(exams.id, examId), assignmentVisibleTo(studentId), inArray(exams.status, ['published', 'closed'])));
  // Another class's test and a missing test look the same.
  if (!row) throw notFound('Test topilmadi');
  return row;
}

/** One test's card for the student (the page a notification opens). Another class's test is «not found». */
export async function getExamForStudent(studentId: string, examId: string) {
  const item = (await listExamsForStudent(studentId)).find((e) => e.id === examId);
  if (!item) throw notFound('Test topilmadi');
  return item;
}

/** Questions for the student: never the right answers. */
const forStudent = (q: typeof examQuestions.$inferSelect) => ({
  id: q.id,
  position: q.position,
  type: q.type,
  text: q.text,
  options: q.type === 'true_false' ? TRUE_FALSE : q.options,
  points: q.points,
  imageUrl: imageUrl(q.imageFileId),
});

/** Starts an attempt, or continues the one already running (starting twice is the same attempt). */
export async function startAttempt(actor: Actor, examId: string) {
  if (actor.role !== 'student') throw forbidden('Testni faqat o‘quvchi topshiradi');
  await finalizeExpiredForStudent(actor.id);
  const { exam } = await examForStudent(actor.id, examId);
  const now = new Date();
  const questions = await questionsOf(examId);
  const attempt = await db.transaction(async (tx) => {
    // One student at a time per test: two tabs pressing «Boshlash» together get the same attempt.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`exam:${examId}:${actor.id}`}))`);
    const mine = await tx
      .select()
      .from(examAttempts)
      .where(and(eq(examAttempts.examId, examId), eq(examAttempts.studentId, actor.id)))
      .orderBy(asc(examAttempts.attemptNo));
    const running = mine.find((a) => a.status === 'in_progress');
    if (running) return running;
    if (exam.status !== 'published') throw conflict('Test yopilgan');
    if (exam.opensAt && exam.opensAt > now) throw conflict('Test hali ochilmagan');
    if (exam.closesAt && exam.closesAt <= now) throw conflict('Test muddati tugagan');
    if (mine.length >= exam.maxAttempts) throw conflict('Urinishlar tugagan', 'no_attempts_left');
    const limit = exam.timeLimitMin ? new Date(now.getTime() + exam.timeLimitMin * 60_000) : null;
    const deadline = limit && exam.closesAt ? (limit < exam.closesAt ? limit : exam.closesAt) : (limit ?? exam.closesAt);
    const [created] = await tx
      .insert(examAttempts)
      .values({ examId, studentId: actor.id, attemptNo: mine.length + 1, deadlineAt: deadline, maxScore: questions.reduce((a, q) => a + q.points, 0) })
      .returning();
    await audit(tx, actor.id, 'exam.start', 'exam_attempt', created!.id, { examId, attemptNo: created!.attemptNo });
    return created!;
  });
  return {
    attempt: { id: attempt.id, attemptNo: attempt.attemptNo, startedAt: attempt.startedAt, deadlineAt: attempt.deadlineAt, answers: attempt.answers },
    exam: { id: exam.id, title: exam.title, description: exam.description, timeLimitMin: exam.timeLimitMin },
    questions: questions.map(forStudent),
  };
}

function cleanAnswers(questions: (typeof examQuestions.$inferSelect)[], answers: Record<string, unknown>): Record<string, Answer> {
  const out: Record<string, Answer> = {};
  for (const [qid, a] of Object.entries(answers ?? {})) {
    const q = questions.find((x) => x.id === qid);
    if (!q || a === null || a === undefined) continue;
    if (q.type === 'short') {
      if (typeof a !== 'string') throw badRequest('Qisqa javob matn bo‘lsin');
      if (a.length > 1000) throw badRequest('Javob juda uzun');
      if (a.trim()) out[qid] = a.trim();
      continue;
    }
    const len = q.type === 'true_false' ? 2 : q.options.length;
    const list = Array.isArray(a) ? a : [a];
    const picked = [...new Set(list.map(Number))].filter((n) => Number.isInteger(n) && n >= 0 && n < len).sort((x, y) => x - y);
    if (picked.length !== list.length) throw badRequest('Javob varianti noto‘g‘ri');
    if (q.type !== 'multiple' && picked.length > 1) throw badRequest('Bu savolga bitta javob tanlanadi');
    if (picked.length) out[qid] = picked;
  }
  return out;
}

async function ownRunningAttempt(actor: Actor, attemptId: string, tx: Tx) {
  const [attempt] = await tx.select().from(examAttempts).where(eq(examAttempts.id, attemptId)).for('update');
  if (!attempt || attempt.studentId !== actor.id) throw notFound('Urinish topilmadi');
  return attempt;
}

/** Saves answers while the attempt runs (each change, so nothing is lost if the page closes). */
export async function saveAnswers(actor: Actor, attemptId: string, answers: Record<string, unknown>) {
  return db.transaction(async (tx) => {
    const attempt = await ownRunningAttempt(actor, attemptId, tx);
    if (attempt.status !== 'in_progress') throw conflict('Urinish yakunlangan', 'attempt_closed');
    if (attempt.deadlineAt && Date.now() > attempt.deadlineAt.getTime() + GRACE_MS) throw conflict('Vaqt tugagan', 'time_over');
    const questions = await questionsOf(attempt.examId, tx);
    const clean = cleanAnswers(questions, answers);
    await tx.update(examAttempts).set({ answers: clean }).where(eq(examAttempts.id, attemptId));
    return { saved: Object.keys(clean).length };
  });
}

/** Grades the given answers; returns points per question and how many wait for the teacher. */
export function gradeAnswers(questions: (typeof examQuestions.$inferSelect)[], answers: Record<string, Answer>) {
  const points: Record<string, number> = {};
  let pending = 0;
  for (const q of questions) {
    const a = answers[q.id];
    if (q.type === 'short') {
      const accepted = (q.correct as string[]).map((c) => normalizeAnswer(String(c)));
      if (!accepted.length) {
        if (typeof a === 'string' && a.trim()) pending++;
        else points[q.id] = 0;
        continue;
      }
      points[q.id] = typeof a === 'string' && accepted.includes(normalizeAnswer(a)) ? q.points : 0;
      continue;
    }
    const want = [...(q.correct as number[])].sort((x, y) => x - y).join(',');
    const got = Array.isArray(a) ? [...a].sort((x, y) => x - y).join(',') : '';
    points[q.id] = got !== '' && got === want ? q.points : 0;
  }
  return { points, pending, score: Object.values(points).reduce((x, y) => x + y, 0) };
}

/**
 * Submits and grades. Atomic: the attempt is closed once, so a second «Topshirish» (double click,
 * a retry after a network error) returns the same result and never grades twice. Answers sent after
 * the deadline are not taken — the ones saved in time count.
 */
export async function submitAttempt(actor: Actor, attemptId: string, answers?: Record<string, unknown>) {
  const result = await db.transaction(async (tx) => {
    const attempt = await ownRunningAttempt(actor, attemptId, tx);
    if (attempt.status !== 'in_progress') return { attempt, ids: [] as string[], already: true };
    const questions = await questionsOf(attempt.examId, tx);
    const inTime = !attempt.deadlineAt || Date.now() <= attempt.deadlineAt.getTime() + GRACE_MS;
    const final = answers && inTime ? cleanAnswers(questions, answers) : attempt.answers;
    const ids = await closeAttempt(tx, attempt, questions, final, 'exam.submit', actor.id);
    return { attempt, ids, already: false };
  });
  dispatchNotifications(result.ids);
  return { ...(await getAttempt(actor, attemptId)), already: result.already };
}

async function closeAttempt(
  tx: Tx,
  attempt: typeof examAttempts.$inferSelect,
  questions: (typeof examQuestions.$inferSelect)[],
  answers: Record<string, Answer>,
  action: string,
  actorId: string | null,
) {
  const g = gradeAnswers(questions, answers);
  const [closed] = await tx
    .update(examAttempts)
    .set({ answers, points: g.points, score: g.score, pendingManual: g.pending, status: g.pending ? 'submitted' : 'graded', submittedAt: new Date(), gradedAt: g.pending ? null : new Date() })
    .where(and(eq(examAttempts.id, attempt.id), eq(examAttempts.status, 'in_progress')))
    .returning({ id: examAttempts.id });
  if (!closed) return [];
  await audit(tx, actorId, action, 'exam_attempt', attempt.id, { examId: attempt.examId, score: g.score, max: attempt.maxScore, pending: g.pending });
  if (g.pending) return [];
  const exam = await tx.query.exams.findFirst({ where: eq(exams.id, attempt.examId) });
  const info = exam ? await getAssignment(exam.assignmentId) : null;
  const parents = await parentIdsOf([attempt.studentId]);
  return exam ? resultNotices(tx, exam, info?.subjectName ?? '', attempt.studentId, g.score, attempt.maxScore, parents.get(attempt.studentId) ?? [], attempt.id) : [];
}

/** Attempts whose time ran out (or whose test closed) are graded with the answers saved in time. */
async function finalizeExpired(examId: string, closing = false) {
  const now = Date.now();
  const running = await db
    .select()
    .from(examAttempts)
    .where(and(eq(examAttempts.examId, examId), eq(examAttempts.status, 'in_progress')));
  const due = running.filter((a) => closing || (a.deadlineAt && now > a.deadlineAt.getTime() + GRACE_MS));
  if (!due.length) return;
  const questions = await questionsOf(examId);
  const ids: string[] = [];
  for (const a of due) ids.push(...(await db.transaction((tx) => closeAttempt(tx, a, questions, a.answers, 'exam.auto_submit', null))));
  dispatchNotifications(ids);
}

async function finalizeExpiredForStudent(studentId: string) {
  const rows = await db
    .selectDistinct({ examId: examAttempts.examId })
    .from(examAttempts)
    .where(and(eq(examAttempts.studentId, studentId), eq(examAttempts.status, 'in_progress'), sql`${examAttempts.deadlineAt} < now() - interval '30 seconds'`));
  for (const r of rows) await finalizeExpired(r.examId);
}

/** A parent's (or the student's own) view: tests and results of one student. */
export async function examsOfStudent(actor: Actor, studentId: string) {
  await assertCanViewStudent(actor, studentId);
  return listExamsForStudent(studentId);
}

/**
 * Tests whose time is over are closed (every 1 minute, jobs.ts): still-running attempts are graded with
 * what was saved, results reach the students and parents. Returns how many tests were closed.
 */
export async function closeDueExams(now = new Date()): Promise<number> {
  const due = await db
    .select({ id: exams.id, title: exams.title })
    .from(exams)
    .where(and(eq(exams.status, 'published'), isNotNull(exams.closesAt), lt(exams.closesAt, new Date(now.getTime() - GRACE_MS))))
    .limit(100);
  let closed = 0;
  for (const e of due) {
    const done = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(exams)
        .set({ status: 'closed', updatedAt: new Date() })
        .where(and(eq(exams.id, e.id), eq(exams.status, 'published')))
        .returning({ id: exams.id });
      if (row) await audit(tx, null, 'exam.auto_close', 'exam', e.id, { title: e.title });
      return Boolean(row);
    });
    if (!done) continue;
    closed++;
    await finalizeExpired(e.id, true);
  }
  return closed;
}

/** How long before a test closes the class is reminded: a third of its length, 5–60 minutes. */
export function closingLeadMs(e: { opensAt: Date | null; publishedAt: Date | null; closesAt: Date }): number {
  const from = (e.opensAt ?? e.publishedAt ?? e.closesAt).getTime();
  const third = Math.round((e.closesAt.getTime() - from) / 3 / 60_000);
  return Math.min(60, Math.max(5, third)) * 60_000;
}

/** «Test boshlandi» is not sent for a test that opened longer ago than this (the server was down). */
const OPEN_NOTICE_WINDOW_MS = 2 * 3_600_000;

/**
 * «Test boshlandi» when a test scheduled in advance opens, and «Testning tugashiga N daqiqa qoldi» to
 * those who have not handed it in — only the test's class or group, each person once (dedupe keys),
 * on the website, in the app and in Telegram. Runs every minute; returns how many notices it created.
 */
export async function sendExamNotices(now = new Date()): Promise<number> {
  const t = now.getTime();
  const cols = {
    id: exams.id,
    title: exams.title,
    assignmentId: exams.assignmentId,
    opensAt: exams.opensAt,
    closesAt: exams.closesAt,
    publishedAt: exams.publishedAt,
    timeLimitMin: exams.timeLimitMin,
  };
  const opening = await db
    .select(cols)
    .from(exams)
    .where(
      and(
        eq(exams.status, 'published'),
        isNotNull(exams.opensAt),
        isNotNull(exams.publishedAt),
        lte(exams.opensAt, now),
        gt(exams.opensAt, new Date(t - OPEN_NOTICE_WINDOW_MS)),
        sql`${exams.opensAt} > ${exams.publishedAt} + interval '1 minute'`,
        or(isNull(exams.closesAt), gt(exams.closesAt, new Date(t + 60_000))),
      ),
    )
    .limit(100);
  const closing = await db
    .select(cols)
    .from(exams)
    .where(and(eq(exams.status, 'published'), isNotNull(exams.closesAt), gt(exams.closesAt, now), lte(exams.closesAt, new Date(t + 60 * 60_000)), or(isNull(exams.opensAt), lte(exams.opensAt, now))))
    .limit(100);

  const items: NotificationInput[] = [];
  const where = (info: NonNullable<Awaited<ReturnType<typeof getAssignment>>>) => `${info.subjectName} · ${info.className}${info.groupName ? ` (${info.groupName})` : ''}`;
  for (const e of opening) {
    const info = await getAssignment(e.assignmentId);
    if (!info) continue;
    const roster = await assignmentRoster({ classId: info.classId, groupId: info.groupId });
    const until = e.closesAt ? `Tugaydi: ${schoolClock(e.closesAt).time}` : 'Muddati cheklanmagan';
    const body = [`«${e.title}»`, where(info), e.timeLimitMin ? `Davomiyligi: ${e.timeLimitMin} daqiqa · ${until}` : until].join('\n');
    for (const s of roster) items.push({ userId: s.id, kind: 'exam.opened', title: 'Test boshlandi', body, link: examPath(e.id), dedupeKey: `exam-open:${e.id}:${s.id}` });
  }
  for (const e of closing) {
    const closesAt = e.closesAt as Date;
    if (closesAt.getTime() - t > closingLeadMs({ ...e, closesAt })) continue;
    const info = await getAssignment(e.assignmentId);
    if (!info) continue;
    const roster = await assignmentRoster({ classId: info.classId, groupId: info.groupId });
    const handedIn = new Set(
      (
        await db
          .selectDistinct({ studentId: examAttempts.studentId })
          .from(examAttempts)
          .where(and(eq(examAttempts.examId, e.id), ne(examAttempts.status, 'in_progress')))
      ).map((r) => r.studentId),
    );
    const left = Math.max(1, Math.round((closesAt.getTime() - t) / 60_000));
    const body = [`«${e.title}»`, where(info), `Siz bu testni hali topshirmadingiz — ${schoolClock(closesAt).time} da yopiladi.`].join('\n');
    for (const s of roster)
      if (!handedIn.has(s.id))
        items.push({ userId: s.id, kind: 'exam.closing', title: `Testning tugashiga ${left} daqiqa qoldi`, body, link: examPath(e.id), dedupeKey: `exam-closing:${e.id}:${s.id}` });
  }
  if (items.length === 0) return 0;
  const ids = await db.transaction((tx) => createNotifications(tx, items));
  dispatchNotifications(ids);
  return ids.length;
}

/** The Telegram card of a test, read when it is sent (so a moved time is shown as it is now). */
export async function examTelegramCard(examId: string) {
  const exam = await db.query.exams.findFirst({ where: eq(exams.id, examId) });
  if (!exam || exam.status === 'draft') return null;
  const info = await getAssignment(exam.assignmentId);
  if (!info) return null;
  const questions = (await questionsOf(examId)).length;
  const phase = examPhase(exam);
  return {
    heading: phase === 'scheduled' ? 'YANGI TEST REJALASHTIRILDI' : 'YANGI TEST',
    lines: examCardLines({ ...exam, subjectName: info.subjectName, className: info.className, groupName: info.groupName, teacherName: info.teacherName, questions }),
    path: examPath(examId),
    phase,
  };
}

/**
 * A question picture: its teacher and administrators; a student who has (or had) an attempt of that
 * test; a linked parent of such a student. A picture not yet in a test: only the teacher who uploaded
 * it (the file's preview). `null` — not a question picture.
 */
export async function canReadExamImage(actor: Actor, fileId: string): Promise<boolean | null> {
  const file = await db.query.files.findFirst({ where: eq(files.id, fileId), columns: { kind: true, ownerId: true } });
  if (!file || file.kind !== 'exam_image') return null;
  const uses = await db.select({ examId: examQuestions.examId }).from(examQuestions).where(eq(examQuestions.imageFileId, fileId));
  if (!uses.length) return file.ownerId === actor.id;
  for (const { examId } of uses) {
    const exam = await db.query.exams.findFirst({ where: eq(exams.id, examId), columns: { assignmentId: true } });
    if (!exam) continue;
    if (actor.role === 'admin' || actor.role === 'teacher') {
      try {
        await assertAssignmentAccess(actor, exam.assignmentId);
        return true;
      } catch {
        continue;
      }
    }
    const students =
      actor.role === 'student'
        ? [actor.id]
        : actor.role === 'parent'
          ? (await db.select({ id: parentLinks.studentId }).from(parentLinks).where(eq(parentLinks.parentId, actor.id))).map((r) => r.id)
          : [];
    if (!students.length) continue;
    const [a] = await db
      .select({ id: examAttempts.id })
      .from(examAttempts)
      .where(and(eq(examAttempts.examId, examId), inArray(examAttempts.studentId, students)))
      .limit(1);
    if (a) return true;
  }
  return false;
}

/** Counts for dashboards. */
export async function upcomingExamCount(studentId: string): Promise<number> {
  const list = await listExamsForStudent(studentId);
  return list.filter((e) => e.canStart).length;
}
