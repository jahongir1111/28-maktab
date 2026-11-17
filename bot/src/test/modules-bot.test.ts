import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Update, UserFromGetMe } from 'grammy/types';
import { eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { libraryItems, onlineLessons, type Role } from '@m28/core/db/schema.js';
import * as exams from '@m28/core/services/exams.js';
import { createLibraryItem } from '@m28/core/services/library.js';
import { createLesson } from '@m28/core/services/online-lessons.js';
import { updateManualPaymentSettings } from '@m28/core/services/payment-requests.js';
import { saveBotProfile } from '@m28/core/services/telegram-identity.js';
import { hasPremium } from '@m28/core/services/subscriptions.js';
import { resetData } from '@m28/core/testing/db.js';
import { TEST_PDF } from '@m28/core/testing/fixtures.js';
import { env } from '../config.js';
import { buildBot } from '../handlers.js';
import { cid } from '../ui.js';
import { FakeTelegram } from './fake-telegram.js';
import { linkCode, school } from './school.js';

/**
 * Tests, online lessons, the library, Premium and card payments in the role bots — real handlers,
 * real database, the local stand-in for api.telegram.org. TEST-ONLY tokens, card and receipts.
 */
const tg = new FakeTelegram();
const ROLES: Role[] = ['admin', 'teacher', 'student', 'parent'];
const botId = (role: Role) => 7100 + ROLES.indexOf(role);
const tokenOf = (role: Role) => `${botId(role)}:TEST-mod-${role}`;
const TG = { admin: 8101, teacher: 8102, student: 8103, parent: 8104, stranger: 8105 } as const;

let mark = 0;
let savedOrigin: string;

beforeAll(async () => {
  await tg.start();
  for (const r of ROLES) tg.registerBot(tokenOf(r), { id: botId(r), username: `maktab28_${r}_mod_bot`, first_name: `${r} bot` });
  savedOrigin = env.PUBLIC_ORIGIN;
});
afterAll(async () => {
  env.PUBLIC_ORIGIN = savedOrigin;
  await tg.close();
  await pool.end();
});
beforeEach(async () => {
  env.PUBLIC_ORIGIN = savedOrigin;
  await resetData();
  mark = tg.mark();
  tg.clearCallbacks();
});
afterEach(() => {
  const rejected = tg.since(mark).filter((c) => c.error && !c.forced);
  expect(rejected.map((c) => `${c.method}: ${c.error} ${JSON.stringify(c.payload).slice(0, 300)}`)).toEqual([]);
  expect(tg.unansweredCallbacks()).toEqual([]);
});

function roleBot(role: Role) {
  const token = tokenOf(role);
  const botInfo = {
    id: botId(role),
    is_bot: true,
    first_name: `${role} bot`,
    username: `maktab28_${role}_mod_bot`,
    can_join_groups: false,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
  } as UserFromGetMe;
  const bot = buildBot(role, token, { botInfo, apiRoot: tg.apiRoot });
  const send = (u: unknown) => bot.handleUpdate(u as Update);
  const calls = (user: number, methods?: string[]) => tg.since(mark, token, methods).filter((c) => !c.error && Number(c.payload.chat_id) === user);
  const out = (user: number) => calls(user, ['sendMessage', 'sendPhoto', 'sendDocument', 'editMessageText']).map((c) => String(c.payload.text ?? c.payload.caption ?? ''));
  return {
    bot: bot as typeof bot & { handleUpdate: (u: Update) => Promise<void> },
    token,
    say: (user: number, text: string) => send(tg.textUpdate(user, text)),
    tap: async (user: number, button: string | RegExp) => {
      const b = tg.findButton(token, user, button);
      if (!b) throw new Error(`No button «${button}». Visible: ${tg.buttons(token, user).slice(0, 30).join(' | ')}`);
      await send(tg.callbackUpdate(user, b.data, b.messageId));
      return b;
    },
    forge: (user: number, data: string) => send(tg.callbackUpdate(user, data)),
    calls,
    out,
    last: (user: number) => out(user).at(-1) ?? '',
    toasts: () =>
      tg
        .since(mark, token, ['answerCallbackQuery'])
        .filter((c) => !c.error)
        .map((c) => String(c.payload.text ?? '')),
    /** Link buttons the bot sent to `user` in this test (newest message first). */
    urls: (user: number) =>
      calls(user, ['sendMessage', 'sendPhoto', 'sendDocument', 'editMessageText'])
        .reverse()
        .flatMap((c) => {
          const raw = c.payload.reply_markup;
          const rm = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { inline_keyboard?: { text: string; url?: string }[][] } | undefined;
          return (rm?.inline_keyboard ?? []).flat().flatMap((b) => (b.url ? [{ text: b.text, url: b.url }] : []));
        }),
    keyboard: (user: number) => {
      const withKb = calls(user, ['sendMessage', 'sendPhoto']).filter((c) => (c.payload.reply_markup as { keyboard?: unknown } | undefined)?.keyboard);
      const kb = (withKb.at(-1)?.payload.reply_markup as { keyboard: { text: string }[][] } | undefined)?.keyboard ?? [];
      return kb.flat().map((b) => (typeof b === 'string' ? b : b.text));
    },
  };
}
type RoleBot = ReturnType<typeof roleBot>;

async function linked(role: Role, who: { user: { id: string; role: Role } }, tgUser: number): Promise<RoleBot> {
  const b = roleBot(role);
  await b.say(tgUser, `/start ${await linkCode(who as never)}`);
  expect(b.last(tgUser)).toContain('Hisob ulandi');
  return b;
}

async function publishedExam(s: Awaited<ReturnType<typeof school>>, title = 'Kasrlar — nazorat') {
  const teacher = { id: s.teacher.user.id, role: 'teacher' as const };
  const { exam: e } = await exams.createExam(teacher, {
    assignmentId: s.ta.id,
    title,
    timeLimitMin: 20,
    maxAttempts: 1,
    questions: [
      { type: 'single', text: '1/2 + 1/2 = ?', options: ['1', '2'], correct: [0], points: 1 },
      { type: 'short', text: '2 · 3 = ?', correct: ['6'], points: 1 },
    ],
  });
  await exams.setExamStatus(teacher, e.id, 'published');
  return e;
}

describe('role bots: tests, online lessons, library, Premium', () => {
  it('student: new menu sections; tests with results; another class’s test is not shown', async () => {
    const s = await school();
    const e = await publishedExam(s);
    // A test of another class (8-A) never reaches 7-A.
    const { exam: other } = await exams.createExam(
      { id: s.teacher2.user.id, role: 'teacher' },
      { assignmentId: s.ta2.id, title: 'Boshqa sinf testi', questions: [{ type: 'true_false', text: 'Ha?', correct: [0] }] },
    );
    await exams.setExamStatus({ id: s.teacher2.user.id, role: 'teacher' }, other.id, 'published');

    const stu = await linked('student', s.student, TG.student);
    for (const label of ['🧪 Testlar', '🎥 Onlayn darslar', '📖 Kutubxona', '💎 Premium']) expect(stu.keyboard(TG.student)).toContain(label);

    await stu.say(TG.student, '🧪 Testlar');
    const list = stu.last(TG.student);
    expect(list).toContain('Matematika: Kasrlar — nazorat');
    expect(list).toContain('urinish 0/1');
    expect(list).not.toContain('Boshqa sinf testi');
    // No public https address in tests → the page address is written in the text, not a button.
    expect(list).toContain(`/app/exams/${e.id}/take`);

    // With a real domain the bot shows a button that opens the test page.
    env.PUBLIC_ORIGIN = 'https://28maktab.uz';
    await stu.say(TG.student, '🧪 Testlar');
    expect(stu.urls(TG.student)).toContainEqual({ text: '▶️ Kasrlar — nazorat', url: `https://28maktab.uz/app/exams/${e.id}/take` });

    // Taken on the website/app → the bot shows the server's result.
    const me = { id: s.student.user.id, role: 'student' as const };
    const started = await exams.startAttempt(me, e.id);
    const [q1, q2] = started.questions;
    await exams.submitAttempt(me, started.attempt.id, { [q1!.id]: [0], [q2!.id]: '6' });
    await stu.say(TG.student, '🧪 Testlar');
    expect(stu.last(TG.student)).toContain('natija: <b>2/2</b> (100%)');
  });

  it('online lessons: the state from the server clock; the live link only from «Darsga kirish»; the video on the lesson page', async () => {
    const s = await school();
    env.PUBLIC_ORIGIN = 'https://28maktab.example.uz';
    const teacher = { id: s.teacher.user.id, role: 'teacher' as const };
    const startsAt = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const { id } = await createLesson(teacher, { assignmentId: s.ta.id, title: 'Tenglamalar', topic: '3-mavzu', startsAt, durationMin: 45, meetingUrl: 'https://meet.google.com/abc-defg-hij' });

    const stu = await linked('student', s.student, TG.student);
    await stu.say(TG.student, '🎥 Onlayn darslar');
    expect(stu.last(TG.student)).toContain('Matematika: Tenglamalar');
    expect(stu.last(TG.student)).toContain('(3-mavzu)');
    expect(stu.last(TG.student)).toContain('Rejalashtirilgan');
    // Two hours before: no live link yet.
    expect(stu.urls(TG.student).some((u) => u.url.includes('meet.google.com'))).toBe(false);
    // Five minutes before: «Darsga kirish» opens the live link.
    await db
      .update(onlineLessons)
      .set({ startsAt: new Date(Date.now() + 5 * 60_000) })
      .where(eq(onlineLessons.id, id));
    await stu.say(TG.student, '🎥 Onlayn darslar');
    expect(stu.urls(TG.student)).toContainEqual({ text: '🎥 Darsga kirish — Matematika: Tenglamalar', url: 'https://meet.google.com/abc-defg-hij' });
    // A video lesson running now: the button opens its page on the platform (the video plays there).
    const vid = await createLesson(teacher, {
      assignmentId: s.ta.id,
      title: 'Video dars',
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      durationMin: 45,
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
    });
    await stu.say(TG.student, '🎥 Onlayn darslar');
    expect(stu.urls(TG.student)).toContainEqual({ text: '▶️ Darsga kirish — Matematika: Video dars', url: `https://28maktab.example.uz/app/lessons/${vid.id}` });

    const par = await linked('parent', s.parent, TG.parent);
    await par.say(TG.parent, '👨‍👩‍👧 Farzandlarim');
    await par.tap(TG.parent, 'Onlayn darslar');
    expect(par.last(TG.parent)).toContain('Aliyev Vali');
    expect(par.last(TG.parent)).toContain('Tenglamalar');
    // Another family's child: refused, whatever the button data says.
    await par.forge(TG.parent, `px:ol:${cid(s.stranger.user.id)}`);
    expect(par.last(TG.parent)).toContain('Bu farzand sizga bog‘lanmagan');

    const tch = await linked('teacher', s.teacher, TG.teacher);
    await tch.say(TG.teacher, '🎥 Onlayn darslar');
    expect(tch.last(TG.teacher)).toContain('7-A');
  });

  it('parent: a linked child’s tests and results; teacher: own tests with how many submitted', async () => {
    const s = await school();
    const e = await publishedExam(s);
    const me = { id: s.student.user.id, role: 'student' as const };
    const started = await exams.startAttempt(me, e.id);
    await exams.submitAttempt(me, started.attempt.id, { [started.questions[0]!.id]: [1], [started.questions[1]!.id]: '6' });

    const par = await linked('parent', s.parent, TG.parent);
    await par.say(TG.parent, '👨‍👩‍👧 Farzandlarim');
    await par.tap(TG.parent, 'Testlar');
    expect(par.last(TG.parent)).toContain('Testlar</b> — Aliyev Vali');
    expect(par.last(TG.parent)).toContain('natija: <b>1/2</b> (50%)');
    expect(par.urls(TG.parent)).toEqual([]); // parents see results; only the student takes the test
    await par.forge(TG.parent, `px:ex:${cid(s.stranger.user.id)}`);
    expect(par.last(TG.parent)).toContain('Bu farzand sizga bog‘lanmagan');

    const tch = await linked('teacher', s.teacher, TG.teacher);
    await tch.say(TG.teacher, '🧪 Testlar');
    expect(tch.last(TG.teacher)).toContain('Kasrlar — nazorat</b> — 🟢 ochiq');
    expect(tch.last(TG.teacher)).toContain('topshirgan: 1');
    expect(tch.last(TG.teacher)).toContain('o‘rtacha 50%');
  });

  it('library: list, search, the file arrives in the chat; a teachers-only item stays hidden from students', async () => {
    const s = await school();
    const admin = { id: s.admin.user.id, role: 'admin' as const };
    const book = await createLibraryItem(
      admin,
      { title: 'Algebra 7-sinf', author: 'Sh. Alimov', kind: 'textbook', audience: 'all', gradeLevel: 7 },
      { buffer: TEST_PDF, originalName: 'algebra-7.pdf' },
    );
    const secret = await createLibraryItem(admin, { title: 'O‘qituvchi uchun javoblar', kind: 'guide', audience: 'teachers' }, { buffer: TEST_PDF, originalName: 'javoblar.pdf' });

    const stu = await linked('student', s.student, TG.student);
    await stu.say(TG.student, '📖 Kutubxona');
    expect(stu.last(TG.student)).toContain('Kutubxona</b> — 1 ta material');
    expect(stu.out(TG.student).join('\n')).not.toContain('javoblar');
    await stu.tap(TG.student, 'Algebra 7-sinf');
    const doc = stu.calls(TG.student, ['sendDocument']).at(-1);
    expect(String(doc?.payload.caption)).toContain('Algebra 7-sinf');
    const row = await db.query.libraryItems.findFirst({ where: eq(libraryItems.id, book.id) });
    expect(row?.downloads).toBe(1);

    // Search by author; a word with no match says so.
    await stu.say(TG.student, 'alimov');
    expect(stu.last(TG.student)).toContain('«alimov» bo‘yicha: 1 ta');
    await stu.say(TG.student, 'fizika');
    expect(stu.last(TG.student)).toContain('Hech narsa topilmadi');

    // Forged button for the teachers-only item: nothing is sent.
    const docsBefore = stu.calls(TG.student, ['sendDocument']).length;
    await stu.forge(TG.student, `lb:o:${cid(secret.id)}`);
    expect(stu.last(TG.student)).toContain('topilmadi');
    expect(stu.calls(TG.student, ['sendDocument']).length).toBe(docsBefore);

    // The teacher sees both.
    const tch = await linked('teacher', s.teacher, TG.teacher);
    await tch.say(TG.teacher, '📖 Kutubxona');
    expect(tch.last(TG.teacher)).toContain('2 ta material');
  });

  it('Premium in the school bots: status and plans only — buying and checking payments are in the Premium bot', async () => {
    const s = await school();
    await saveBotProfile('premium', 'test_only_premium_bot');
    await updateManualPaymentSettings(s.admin.user.id, { enabled: true, cardNumber: '8600 1234 5678 9012', cardHolder: 'TEST-ONLY MAKTAB' });
    const stu = await linked('student', s.student, TG.student);
    await stu.say(TG.student, '💎 Premium');
    const text = stu.last(TG.student);
    expect(text).toContain('Premium faol emas');
    expect(text).toContain('Sotib olish — faqat @test_only_premium_bot orqali');
    // This bot never shows the card.
    expect(stu.out(TG.student).join('\n')).not.toContain('8600');
    expect(tg.urlButtons(tokenOf('student'), TG.student).map((b) => b.url)).toContain('https://t.me/test_only_premium_bot');
    expect(await hasPremium(s.student.user.id)).toBe(false);

    // The administrator's «To‘lov arizalari» points to the Premium bot.
    const adm = await linked('admin', s.admin, TG.admin);
    await adm.say(TG.admin, '💳 To‘lov arizalari');
    expect(adm.last(TG.admin)).toContain('@test_only_premium_bot');
    // The old decision buttons no longer exist in the school bots.
    await adm.forge(TG.admin, `pr:A:${cid(randomUUID())}`);
    expect(adm.toasts().at(-1)).toContain('eskirgan');
  });
});
