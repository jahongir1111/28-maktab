import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Update, UserFromGetMe } from 'grammy/types';
import { eq } from 'drizzle-orm';
import { asPlatform, db, pool, withSchool } from '@m28/core/db/index.js';
import { schools, telegramAccounts, type Role } from '@m28/core/db/schema.js';
import { schoolToday } from '@m28/core/lib/time.js';
import * as academic from '@m28/core/services/academic.js';
import * as records from '@m28/core/services/records.js';
import { resetData } from '@m28/core/testing/db.js';
import { buildBot } from '../handlers.js';
import { FakeTelegram } from './fake-telegram.js';
import { account, linkCode } from './school.js';

/**
 * The bots on a platform of several schools (docs/MULTI_SCHOOL.md): one bot serves every school; each
 * sender's update is handled in the sender's own school (their records are visible only there), and a
 * suspended school's people are told why instead of being served.
 */
const tg = new FakeTelegram();
const TOKEN = '7300:TEST-student';
let mark = 0;

beforeAll(async () => {
  await tg.start();
  tg.registerBot(TOKEN, { id: 7300, username: 'maktab28_student_ms_test_bot', first_name: 'student bot' });
});
afterAll(async () => {
  await tg.close();
  await pool.end();
});
beforeEach(async () => {
  await resetData();
  mark = tg.mark();
});
afterEach(() => {
  const rejected = tg.since(mark).filter((c) => c.error && !c.forced);
  expect(rejected.map((c) => `${c.method}: ${c.error}`)).toEqual([]);
});

function studentBot() {
  const botInfo = {
    id: 7300,
    is_bot: true,
    first_name: 'student bot',
    username: 'maktab28_student_ms_test_bot',
    can_join_groups: false,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
  } as UserFromGetMe;
  const bot = buildBot('student' as Role, TOKEN, { botInfo, apiRoot: tg.apiRoot });
  const send = (u: unknown) => bot.handleUpdate(u as Update);
  return {
    say: (user: number, text: string) => send(tg.textUpdate(user, text)),
    out: (user: number) =>
      tg
        .since(mark, TOKEN, ['sendMessage', 'sendPhoto', 'editMessageText'])
        .filter((c) => !c.error && Number(c.payload.chat_id) === user)
        .map((c) => String(c.payload.text ?? c.payload.caption ?? '')),
  };
}

/** A class with a teacher, a subject and a graded student, in the running code's school. */
async function graded(tag: string, subject: string, value: number) {
  const admin = await account('admin', `admin.${tag}`);
  const cls = await academic.createClass(admin.user.id, { name: '5-A', gradeLevel: 5 });
  const subj = await academic.createSubject(admin.user.id, subject);
  const teacher = await account('teacher', `teacher.${tag}`);
  const student = await account('student', `student.${tag}`, { classId: cls.id });
  const ta = await academic.createAssignment(admin.user.id, { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id });
  await records.addGrades(teacher.user, { assignmentId: ta.id, gradedOn: schoolToday(), entries: [{ studentId: student.user.id, value }] });
  return { student, code: await linkCode(student) };
}

describe('bots on several schools', () => {
  it('serves each sender in their own school and refuses a suspended school', async () => {
    const a = await graded('a', 'Matematika', 5);
    const [b28] = await asPlatform(() => db.insert(schools).values({ name: '12-maktab', status: 'active', activatedAt: new Date() }).returning({ id: schools.id }));
    const bId = b28!.id;
    const b = await withSchool(bId, () => graded('b', 'Fizika', 3));

    const bot = studentBot();
    await bot.say(501, `/start ${a.code}`);
    await bot.say(502, `/start ${b.code}`);
    expect(bot.out(502).some((t) => t.includes('Hisob ulandi'))).toBe(true);
    // The link is stored in the student's school.
    const link = await asPlatform(() => db.query.telegramAccounts.findFirst({ where: eq(telegramAccounts.telegramUserId, 502) }));
    expect(link?.schoolId).toBe(bId);

    // Each sees their own school's records — school B's only exist in school B's context.
    await bot.say(501, '⭐ Baholar');
    await bot.say(502, '⭐ Baholar');
    const aText = bot.out(501).at(-1) ?? '';
    const bText = bot.out(502).at(-1) ?? '';
    expect(aText).toContain('Matematika');
    expect(aText).not.toContain('Fizika');
    expect(bText).toContain('Fizika');
    expect(bText).not.toContain('Matematika');

    // Suspended: told why, nothing served; the other school is untouched.
    await asPlatform(() => db.update(schools).set({ status: 'suspended', statusReason: 'test' }).where(eq(schools.id, bId)));
    await bot.say(502, '⭐ Baholar');
    expect(bot.out(502).at(-1)).toContain('vaqtincha to‘xtatilgan');
    expect(bot.out(502).at(-1)).not.toContain('Fizika');
    await bot.say(501, '⭐ Baholar');
    expect(bot.out(501).at(-1)).toContain('Matematika');
  });
});
