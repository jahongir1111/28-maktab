import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Update, UserFromGetMe } from 'grammy/types';
import { Api, InputFile, type Bot } from 'grammy';
import { and, eq, sql } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import {
  announcements,
  attendance,
  classes,
  certificates,
  grades,
  homework,
  homeworkSubmissions,
  notifications,
  locationConsents,
  locationPositions,
  locationZoneExits,
  schoolSettings,
  DEFAULT_SCHOOL_ID,
  parentLinks,
  payments,
  scheduleEntries,
  submissionFiles,
  subscriptions,
  telegramAccounts,
  topicMaterials,
  topics,
  users,
  type Role,
} from '@m28/core/db/schema.js';
import { setTableExtractorForTests } from '@m28/core/ai/extract.js';
import { setAiProviderForTests, type AiStreamRequest } from '@m28/core/ai/provider.js';
import { processAiJobs } from '@m28/core/services/ai-jobs.js';
import { GrammyError, HttpError } from 'grammy';
import {
  applyBotProfile,
  COMMANDS,
  DESCRIPTION,
  GENERAL_COMMANDS,
  GENERAL_DESCRIPTION,
  GENERAL_SHORT_DESCRIPTION,
  ROLE_LABEL,
  SECTION,
  SHARED_DESCRIPTION,
  SHARED_SHORT_DESCRIPTION,
  SHORT_DESCRIPTION,
} from '../brand.js';
import { buildGeneralBot, buttonUrl } from '../general.js';
import { buildSharedFront, describeTelegramError, planRunners, sharedRoleBots } from '../registry.js';
import { markdownToTelegramHtml, splitMessage } from '../format.js';
import { checkTelegramHtml } from './fake-telegram.js';
import { buildBot, type BotContext } from '../handlers.js';
import { cid } from '../ui.js';
import { FakeTelegram } from './fake-telegram.js';
import { readStored } from '@m28/core/lib/storage.js';
import { verifyPassword } from '@m28/core/lib/password.js';
import { addDays, schoolToday, schoolWeekday } from '@m28/core/lib/time.js';
import * as academic from '@m28/core/services/academic.js';
import { issueParentCode, redeemParentCodeThrottled, telegramStatus } from '@m28/core/services/linking.js';
import * as records from '@m28/core/services/records.js';
import { setLessonTimes } from '@m28/core/services/timetable.js';
import * as topicService from '@m28/core/services/topics.js';
import { updateUser } from '@m28/core/services/users.js';
import { updateSchoolProfile } from '@m28/core/services/school.js';
import { markVerified, PASSWORD, resetData } from '@m28/core/testing/db.js';
import { TEST_JPEG, TEST_PDF } from '@m28/core/testing/fixtures.js';
import { account, linkCode, school, type Account } from './school.js';
import { setSchoolLanguages } from '@m28/core/services/languages.js';
import { forgetLanguages } from '../language.js';

/**
 * The four bots run with their real handlers and the real database. Outgoing Bot API calls go over
 * HTTP to a local stand-in for api.telegram.org (test/fake-telegram.ts) that validates them the way
 * Telegram does — so no network or real tokens are needed. Buttons are pressed only if the bot
 * actually showed them, unless a test forges callback data on purpose.
 */
const tg = new FakeTelegram();
const ROLES: Role[] = ['admin', 'teacher', 'student', 'parent'];
const botId = (role: Role) => 7000 + ROLES.indexOf(role);
const tokenOf = (role: Role) => `${botId(role)}:TEST-${role}`;

let mark = 0;

beforeAll(async () => {
  await tg.start();
  for (const r of ROLES) tg.registerBot(tokenOf(r), { id: botId(r), username: `maktab28_${r}_test_bot`, first_name: `${r} bot` });
});
afterAll(async () => {
  await tg.close();
  await pool.end();
});
beforeEach(async () => {
  await resetData();
  mark = tg.mark();
  tg.clearCallbacks();
});
afterEach(() => {
  setTableExtractorForTests(undefined);
  setAiProviderForTests(undefined);
  // Every request the bots made must be one Telegram accepts, and every button press is answered.
  const rejected = tg.since(mark).filter((c) => c.error && !c.forced);
  expect(rejected.map((c) => `${c.method}: ${c.error} ${JSON.stringify(c.payload).slice(0, 400)}`)).toEqual([]);
  expect(tg.unansweredCallbacks()).toEqual([]);
});

class TestBot {
  readonly bot: Bot<BotContext>;
  readonly token: string;
  constructor(readonly role: Role) {
    this.token = tokenOf(role);
    const botInfo = {
      id: botId(role),
      is_bot: true,
      first_name: `${role} bot`,
      username: `maktab28_${role}_test_bot`,
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
    } as UserFromGetMe;
    this.bot = buildBot(role, this.token, { botInfo, apiRoot: tg.apiRoot });
  }
  send = (u: unknown) => this.bot.handleUpdate(u as Update);
  say = (user: number, text: string, opts: { chatType?: 'private' | 'group' } = {}) => this.send(tg.textUpdate(user, text, opts));
  doc = (user: number, data: Buffer, name: string, mime = 'application/pdf', caption?: string) => this.send(tg.documentUpdate(user, data, name, mime, caption));
  photo = (user: number, data: Buffer, opts: { caption?: string; mediaGroupId?: string } = {}) => this.send(tg.photoUpdate(user, data, opts));
  /** Sends a location; returns the message id (for live-location edits). */
  async location(user: number, lat: number, lng: number, opts: { livePeriod?: number; accuracy?: number } = {}) {
    const u = tg.locationUpdate(user, lat, lng, opts);
    await this.send(u);
    return u.message.message_id;
  }
  moveLive = (user: number, messageId: number, lat: number, lng: number) => this.send(tg.liveLocationEdit(user, messageId, lat, lng));
  /** Presses a button the bot currently shows in this chat (newest message first). */
  async tap(user: number, button: string | RegExp) {
    const b = tg.findButton(this.token, user, button);
    if (!b) throw new Error(`No button «${button}» in chat ${user}. Visible: ${tg.buttons(this.token, user).slice(0, 30).join(' | ')}`);
    await this.send(tg.callbackUpdate(user, b.data, b.messageId));
    return b;
  }
  /** Sends callback data the bot never showed (forged / stale). */
  forge = (user: number, data: string) => this.send(tg.callbackUpdate(user, data));
  calls = (user: number, methods?: string[]) => tg.since(mark, this.token, methods).filter((c) => !c.error && Number(c.payload.chat_id) === user);
  /** Text or caption of everything the bot sent to `user` in this test. */
  out = (user: number) => this.calls(user, ['sendMessage', 'sendPhoto', 'sendDocument', 'editMessageText']).map((c) => String(c.payload.text ?? c.payload.caption ?? ''));
  last = (user: number) => this.out(user).at(-1) ?? '';
  /** Toast texts shown on button presses. */
  toasts = () => tg.since(mark, this.token, ['answerCallbackQuery']).map((c) => String(c.payload.text ?? ''));
  /** Documents sent to `user`, with their bytes. */
  documents = (user: number) =>
    this.calls(user, ['sendDocument']).map((c) => {
      const f = Object.values(c.files)[0];
      return {
        name: f?.name ?? '',
        data: f?.data ?? tg.fileBytes(String(c.payload.document)) ?? Buffer.alloc(0),
        caption: String(c.payload.caption ?? ''),
        protect: String(c.payload.protect_content) === 'true',
      };
    });
}

/** Links an account to its role bot via the one-time code, like a user opening the website's deep link. */
async function linked(role: Role, who: Account, tgUser: number) {
  const code = await linkCode(who);
  const b = new TestBot(role);
  await b.say(tgUser, `/start ${code}`);
  expect(b.out(tgUser).some((t) => t.includes('Hisob ulandi'))).toBe(true);
  return b;
}

describe('telegram bots: linking and safety', () => {
  it('tells unlinked users how to connect and never leaks data', async () => {
    const b = new TestBot('student');
    await b.say(111, '/start');
    await b.say(111, '⭐ Baholar');
    expect(b.out(111)[0]).toContain('Telegramni ulash');
    expect(b.out(111)[1]).toContain('Telegramni ulash');
  });

  it('links an account with a one-time code and processes duplicate updates once', async () => {
    const admin = await account('admin', 'admin1');
    const cls = await academic.createClass(admin.user.id, { name: '5-A', gradeLevel: 5 });
    const student = await account('student', 'student1', { classId: cls.id });
    const code = await linkCode(student);

    const b = new TestBot('student');
    const start = tg.textUpdate(222, `/start ${code}`);
    await b.send(start);
    await b.send(start); // Telegram redelivery of the same update
    expect(b.out(222).filter((t) => t.includes('Hisob ulandi'))).toHaveLength(1);
    const acc = await db.query.telegramAccounts.findFirst({ where: eq(telegramAccounts.userId, student.user.id) });
    expect(acc).toMatchObject({ bot: 'student', telegramUserId: 222, chatId: 222 });

    // The code is single-use.
    const b2 = new TestBot('student');
    await b2.say(333, `/start ${code}`);
    expect(b2.last(333)).toContain('noto‘g‘ri');
    expect(await telegramStatus(student.user.id)).toHaveLength(1);
  });

  it('a code issued for one role cannot be used on another role’s bot', async () => {
    const student = await account('student', 'student1');
    const code = await linkCode(student);
    const b = new TestBot('teacher');
    await b.say(444, `/start ${code}`);
    expect(b.last(444)).toContain('boshqa bot');
    expect(await db.select().from(telegramAccounts)).toHaveLength(0);
  });

  it('ignores group chats', async () => {
    const student = await account('student', 'student1');
    const b = await linked('student', student, 555);
    const before = tg.mark();
    await b.say(555, '⭐ Baholar', { chatType: 'group' });
    expect(tg.since(before, b.token)).toHaveLength(0);
  });

  it('welcomes with the role banner and shared wording, then reuses the uploaded file', async () => {
    const student = await account('student', 'student1', { fullName: 'Aliyev Vali Karimovich' });
    const b = await linked('student', student, 901);
    const first = b.calls(901, ['sendPhoto'])[0]!;
    expect(String(first.payload.caption)).toContain('Hisob ulandi');
    expect(Object.keys(first.files)).toHaveLength(1); // the banner is uploaded once…

    await b.say(901, '/start');
    const welcome = b.calls(901, ['sendPhoto']).at(-1)!;
    expect(String(welcome.payload.caption)).toContain('Assalomu alaykum, Vali');
    expect(String(welcome.payload.caption)).toContain('28-Global maktab · O‘quvchi boti');
    expect(Object.keys(welcome.files)).toHaveLength(0); // …then Telegram's file_id is reused
    expect(welcome.payload.photo).toBe((first.result as { photo: { file_id: string }[] }).photo.at(-1)!.file_id);
    const keyboard = JSON.stringify(welcome.payload.reply_markup);
    for (const label of [SECTION.schedule, SECTION.homework, SECTION.grades, SECTION.attendance, SECTION.topics, SECTION.certificates, SECTION.announcements, SECTION.notifications]) {
      expect(keyboard).toContain(label);
    }
  });

  it('has a help screen and /bekor cancels a running step', async () => {
    const parent = await account('parent', 'parent1');
    const b = await linked('parent', parent, 902);
    await b.say(902, '/help');
    expect(b.last(902)).toContain('yordam');
    expect(b.last(902)).toContain('/bekor');

    await b.say(902, '🔗 Farzandni bog‘lash');
    await b.say(902, '/bekor');
    expect(b.last(902)).toBe('Bekor qilindi.');
    await b.say(902, 'K7QM-2XRP-H4TN'); // no longer treated as a code
    expect(b.last(902)).toContain('Menyudan bo‘lim tanlang');
  });

  it('student bot shows real grades; deactivated users lose access', async () => {
    const s = await school();
    await records.addGrades(s.teacher.user, { assignmentId: s.ta.id, gradedOn: schoolToday(), entries: [{ studentId: s.student.user.id, value: 4, comment: 'Yaxshi' }] });
    const b = await linked('student', s.student, 666);
    await b.say(666, '⭐ Baholar');
    expect(b.last(666)).toContain('Matematika');
    expect(b.last(666)).toContain('<b>4</b>');
    expect(b.last(666)).toContain('Yaxshi');

    // History: the last 3 days free (a 5-day-old grade is not shown); 3 months with Premium.
    await records.addGrades(s.teacher.user, { assignmentId: s.ta.id, gradedOn: addDays(schoolToday(), -5), entries: [{ studentId: s.student.user.id, value: 2, comment: 'Eski' }] });
    await b.say(666, '⭐ Baholar');
    expect(b.last(666)).toContain('(oxirgi 3 kun)');
    expect(b.last(666)).not.toContain('Eski');
    expect(b.last(666)).toContain('Premium obunada');
    await b.say(666, '📋 Davomat');
    expect(b.last(666)).toContain('oxirgi 3 kun');
    // TEST-ONLY: a paid period (in real use only an administrator's approval of a card transfer creates one).
    const [order] = await db
      .insert(payments)
      .values({ userId: s.student.user.id, planId: '1m', months: 1, amountTiyin: 2_500_000, provider: 'manual', method: 'card', status: 'paid', paidAt: new Date() })
      .returning();
    await db.insert(subscriptions).values({ userId: s.student.user.id, planId: '1m', paymentId: order!.id, startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 30 * 86_400_000) });
    await b.say(666, '⭐ Baholar');
    expect(b.last(666)).toContain('(oxirgi 3 oy)');
    expect(b.last(666)).toContain('Eski');
    expect(b.last(666)).not.toContain('Premium obunada');

    await updateUser(s.admin.user.id, s.student.user.id, { isActive: false });
    await b.say(666, '⭐ Baholar');
    expect(b.last(666)).toContain('Telegramni ulash');
  });

  it('refuses forged and malformed button data', async () => {
    const s = await school();
    const parentBot = await linked('parent', s.parent, 700);
    // Another family's child.
    await parentBot.forge(700, `pc:gr:${cid(s.stranger.user.id)}`);
    expect(parentBot.last(700)).toContain('bog‘lanmagan');
    await parentBot.forge(700, `ph:o:${cid(s.stranger.user.id)}:${cid(s.stranger.user.id)}`);
    expect(parentBot.last(700)).toContain('bog‘lanmagan');
    // Malformed compact id and data of another role's bot.
    await parentBot.forge(700, 'pc:gr:not-an-id');
    expect(parentBot.toasts().at(-1)).toContain('eskirgan');
    await parentBot.forge(700, `cv:${cid(s.student.user.id)}`);
    expect(parentBot.toasts().at(-1)).toContain('eskirgan');

    const teacher2Bot = await linked('teacher', s.teacher2, 701);
    // A class/subject of another teacher.
    await teacher2Bot.forge(701, `gra:${cid(s.ta.id)}`);
    expect(teacher2Bot.last(701)).toContain('biriktirilmagan');
    await teacher2Bot.forge(701, `rpa:${cid(s.ta.id)}`);
    expect(teacher2Bot.last(701)).toContain('ruxsat');

    // Admin-only actions are not reachable from the student bot, even with valid ids.
    const studentBot = await linked('student', s.student, 702);
    await studentBot.forge(702, `tt:c:${cid(s.other.id)}`);
    expect(studentBot.last(702)).toContain('ruxsat');
  });
});

describe('telegram bots: timetable', () => {
  it('organizes the timetable by weekday with times, teachers and rooms, with a PDF', async () => {
    const s = await school();
    await setLessonTimes(s.admin.user.id, 1, [
      { lessonNumber: 1, startsAt: '08:30', endsAt: '09:15' },
      { lessonNumber: 2, startsAt: '09:25', endsAt: '10:10' },
    ]);
    const ona = await academic.createSubject(s.admin.user.id, 'Ona tili');
    const ta3 = await academic.createAssignment(s.admin.user.id, { teacherId: s.teacher2.user.id, classId: s.cls.id, subjectId: ona.id });
    await academic.setScheduleSlot(s.admin.user.id, { assignmentId: s.ta.id, weekday: 1, lessonNumber: 1, room: '301' });
    await academic.setScheduleSlot(s.admin.user.id, { assignmentId: ta3.id, weekday: 1, lessonNumber: 2 });
    await academic.setScheduleSlot(s.admin.user.id, { assignmentId: s.ta.id, weekday: 3, lessonNumber: 2 });

    const b = await linked('student', s.student, 801);
    await b.say(801, '🗓 Dars jadvali');
    const week = b.last(801);
    expect(week).toContain('7-A — dars jadvali');
    expect(week).toContain('<b>Dushanba</b>');
    expect(week).toContain('1. 08:30 Matematika (301)');
    expect(week).toContain('2. 09:25 Ona tili (204)'); // no own room → the class's room
    expect(week).toContain('<b>Chorshanba</b>');
    expect(week).not.toContain('Seshanba');

    await b.tap(801, 'Dushanba');
    const monday = b.last(801);
    expect(monday).toContain('7-A — Dushanba');
    expect(monday).toContain('<i>08:30–09:15</i>');
    expect(monday).toContain('Karimov Anvar');
    expect(monday).toContain('301-xona');
    expect(monday).toContain('Saidova Gulnora');

    await b.tap(801, '📄 PDF');
    const pdf = b.documents(801).at(-1)!;
    expect(pdf.data.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.name).toContain('dars-jadvali-7-A');

    // The teacher sees the same lessons from their side.
    const t = await linked('teacher', s.teacher, 802);
    await t.say(802, '🗓 Dars jadvali');
    expect(t.last(802)).toContain('7-A — Matematika');
    await t.tap(802, 'Chorshanba');
    expect(t.last(802)).toContain('Chorshanba — darslaringiz');
    expect(t.last(802)).toContain('<b>7-A — Matematika</b>');
    await t.tap(802, '📄 PDF');
    expect(t.documents(802).at(-1)!.data.subarray(0, 5).toString()).toBe('%PDF-');

    // "Today" follows the school calendar.
    await b.say(801, '📅 Bugungi darslar');
    const wd = schoolWeekday();
    expect(b.last(801)).toContain(wd === 7 ? 'yakshanba' : 'bugungi darslar');
  });
});

describe('telegram bots: topics, PDF materials and homework', () => {
  it('teacher adds a topic and PDFs; homework carries them; students submit; teacher reviews; parent sees feedback', async () => {
    const s = await school();
    const teacherBot = await linked('teacher', s.teacher, 901);
    const studentBot = await linked('student', s.student, 902);
    const parentBot = await linked('parent', s.parent, 903);

    // --- Topic + PDF material from the teacher bot ---
    await teacherBot.say(901, '📚 Mavzular');
    await teacherBot.tap(901, 'Matematika · 7-sinf');
    expect(teacherBot.last(901)).toContain('Mavzular hali kiritilmagan');
    await teacherBot.tap(901, '➕ Mavzu qo‘shish');
    await teacherBot.say(901, "Kasrlarni qo'shish");
    expect(teacherBot.out(901).at(-2)).toContain('Mavzu qo‘shildi: <b>1. Kasrlarni qo‘shish</b>');
    await teacherBot.tap(901, '📎 PDF qo‘shish');
    await teacherBot.photo(901, TEST_JPEG); // materials are PDFs only
    expect(teacherBot.last(901)).toContain('faqat PDF');
    await teacherBot.doc(901, Buffer.from('<html>not a pdf</html>'), 'soxta.pdf');
    expect(teacherBot.last(901)).toContain('Faqat PDF');
    await teacherBot.doc(901, TEST_PDF, 'darslik.pdf', 'application/pdf', 'Darslik: 3-bob');
    expect(teacherBot.last(901)).toContain('Material qo‘shildi: <b>Darslik: 3-bob</b> (1 bet)');
    await teacherBot.tap(901, '✅ Tugatish');
    expect(teacherBot.last(901)).toContain('Materiallar: 1 ta');
    const [topic] = await db.select().from(topics);
    expect(topic).toMatchObject({ title: 'Kasrlarni qo‘shish', gradeLevel: 7, position: 1 });
    expect(await db.select().from(topicMaterials)).toHaveLength(1);
    // Students of the grade were told about the new material.
    expect(
      await db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, s.student.user.id), eq(notifications.kind, 'material.new'))),
    ).toHaveLength(1);

    // --- Homework with the topic ---
    await teacherBot.say(901, '📝 Vazifa berish');
    await teacherBot.tap(901, '7-A — Matematika');
    await teacherBot.tap(901, '1. Kasrlarni qo‘shish');
    await teacherBot.say(901, '24-mashq');
    await teacherBot.tap(901, 'Ertaga');
    await teacherBot.say(901, 'Darslikdagi 24-mashqni bajaring.');
    expect(teacherBot.last(901)).toContain('Vazifa saqlandi');
    const [hw] = await db.select().from(homework);
    expect(hw).toMatchObject({ title: '24-mashq', topicId: topic!.id, dueDate: addDays(schoolToday(), 1), description: 'Darslikdagi 24-mashqni bajaring.' });

    // --- Student opens it, downloads the material and submits text + photo + PDF ---
    await studentBot.say(902, '📝 Uy vazifalari');
    expect(studentBot.last(902)).toContain('24-mashq');
    expect(studentBot.last(902)).toContain('topshirilmagan');
    await studentBot.tap(902, '24-mashq');
    expect(studentBot.last(902)).toContain('Mavzu: Kasrlarni qo‘shish (1 ta material)');
    await studentBot.tap(902, '📎 Darslik: 3-bob');
    expect(studentBot.documents(902).at(-1)!.data.equals(TEST_PDF)).toBe(true);
    await studentBot.tap(902, '📤 Topshirish');
    await studentBot.say(902, 'Javob: 3/4 + 1/4 = 1');
    await studentBot.photo(902, TEST_JPEG);
    await studentBot.doc(902, TEST_PDF, 'yechim.pdf');
    await studentBot.doc(902, Buffer.from('PK...'), 'jadval.xlsx', 'application/vnd.ms-excel');
    expect(studentBot.last(902)).toContain('Faqat rasm');
    await studentBot.tap(902, '✅ Yuborish');
    expect(studentBot.last(902)).toContain('Javob topshirildi');
    const [sub] = await db.select().from(homeworkSubmissions);
    expect(sub).toMatchObject({ studentId: s.student.user.id, text: 'Javob: 3/4 + 1/4 = 1', status: 'submitted', isLate: false, version: 1 });
    const subFiles = await db.select().from(submissionFiles).where(eq(submissionFiles.submissionId, sub!.id));
    expect(subFiles).toHaveLength(2);
    // Location metadata of the photo was removed before storing.
    const storedPhoto = await db.query.files.findFirst({ where: (f, { and: a, eq: e }) => a(e(f.id, subFiles[0]!.fileId)) });
    expect((await readStored(storedPhoto!.storageKey)).includes(Buffer.from('GPS'))).toBe(false);
    expect(
      await db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, s.teacher.user.id), eq(notifications.kind, 'submission.new'))),
    ).toHaveLength(1);

    // --- Teacher reviews: files, grade 5 and feedback ---
    await teacherBot.say(901, '📥 Topshiriqlar');
    expect(teacherBot.last(901)).toContain('Tekshirilmagan javoblar: 1 ta');
    await teacherBot.tap(901, '24-mashq (1)');
    expect(teacherBot.last(901)).toContain('Topshirdi: 1/1');
    await teacherBot.tap(901, 'Aliyev Vali');
    expect(teacherBot.last(901)).toContain('Javob: 3/4 + 1/4 = 1');
    expect(teacherBot.last(901)).toContain('Fayllar: 2 ta');
    const before = teacherBot.calls(901, ['sendPhoto', 'sendDocument']).length;
    await teacherBot.tap(901, '📂 Fayllar (2)');
    expect(teacherBot.calls(901, ['sendPhoto', 'sendDocument']).length - before).toBe(2);
    await teacherBot.tap(901, '✅ Baholash');
    await teacherBot.tap(901, /^5$/);
    await teacherBot.say(901, 'Barakalla, to‘g‘ri yechilgan!');
    expect(teacherBot.out(901).at(-2)).toContain('tekshirildi, baho: <b>5</b>');
    const reviewed = await db.query.homeworkSubmissions.findFirst({ where: eq(homeworkSubmissions.id, sub!.id) });
    expect(reviewed).toMatchObject({ status: 'reviewed', feedback: 'Barakalla, to‘g‘ri yechilgan!' });
    const g = await db.select().from(grades).where(eq(grades.studentId, s.student.user.id));
    expect(g).toHaveLength(1);
    expect(g[0]!.value).toBe(5);

    // A reviewed answer cannot be replaced from a stale button.
    await studentBot.forge(902, `hw:s:${cid(hw!.id)}`);
    expect(studentBot.last(902)).toContain('tekshirilgan');

    // --- Parent sees status, grade and the teacher's feedback ---
    await parentBot.say(903, '👨‍👩‍👧 Farzandlarim');
    expect(parentBot.last(903)).toContain('Aliyev Vali');
    await parentBot.tap(903, '📝 Vazifalar');
    expect(parentBot.last(903)).toContain('tekshirildi, baho: <b>5</b>');
    await parentBot.tap(903, '24-mashq');
    const detail = parentBot.last(903);
    expect(detail).toContain('O‘qituvchi izohi: Barakalla, to‘g‘ri yechilgan!');
    expect(detail).toContain('Baho: <b>5</b>');
    expect(
      parentBot
        .calls(903)
        .at(-1)!
        .payload.reply_markup?.inline_keyboard?.flat()
        .some((x: { text: string }) => x.text.includes('Topshirish')),
    ).toBeFalsy();
    await parentBot.tap(903, '📂 Yuborilgan fayllar (2)');
    expect(parentBot.calls(903, ['sendPhoto', 'sendDocument']).length).toBeGreaterThanOrEqual(2);

    // --- A teacher of another class cannot open or grade it ---
    const t2 = await linked('teacher', s.teacher2, 904);
    await t2.forge(904, `rv:s:${cid(sub!.id)}`);
    expect(t2.last(904)).toContain('ruxsat');
    await t2.forge(904, `rv:v:${cid(sub!.id)}:2`);
    expect(t2.last(904)).toContain('ruxsat');
    await t2.forge(904, `sf:${cid(sub!.id)}`);
    expect(t2.last(904)).toContain('ruxsat');
  });

  it('a returned answer can be submitted again; the old files are replaced', async () => {
    const s = await school();
    const hw = await records.createHomework(s.teacher.user, { assignmentId: s.ta.id, title: 'Takrorlash', description: '', dueDate: addDays(schoolToday(), 2) });
    const studentBot = await linked('student', s.student, 911);
    const teacherBot = await linked('teacher', s.teacher, 912);

    await studentBot.say(911, '📝 Uy vazifalari');
    await studentBot.tap(911, 'Takrorlash');
    await studentBot.tap(911, '📤 Topshirish');
    // An album of two photos gets one confirmation, not two.
    const beforeAlbum = studentBot.out(911).length;
    await studentBot.photo(911, TEST_JPEG, { mediaGroupId: 'album1' });
    await studentBot.photo(911, TEST_JPEG, { mediaGroupId: 'album1' });
    expect(studentBot.out(911).length - beforeAlbum).toBe(1);
    await studentBot.tap(911, '✅ Yuborish');
    const [sub] = await db.select().from(homeworkSubmissions);
    expect(await db.select().from(submissionFiles).where(eq(submissionFiles.submissionId, sub!.id))).toHaveLength(2);

    await teacherBot.say(912, '📥 Topshiriqlar');
    await teacherBot.tap(912, 'Takrorlash (1)');
    await teacherBot.tap(912, 'Aliyev Vali');
    await teacherBot.tap(912, '↩️ Qaytarish');
    await teacherBot.say(912, 'Rasmlar xira');
    expect(teacherBot.out(912).at(-2)).toContain('qaytarildi');
    expect(await db.query.homeworkSubmissions.findFirst({ where: eq(homeworkSubmissions.id, sub!.id) })).toMatchObject({ status: 'returned', feedback: 'Rasmlar xira' });

    await studentBot.say(911, '📝 Uy vazifalari');
    expect(studentBot.last(911)).toContain('qayta ishlashga qaytarildi');
    await studentBot.tap(911, 'Takrorlash');
    expect(studentBot.last(911)).toContain('Rasmlar xira');
    await studentBot.tap(911, '📤 Qayta topshirish');
    await studentBot.doc(911, TEST_PDF, 'toza.pdf');
    await studentBot.tap(911, '✅ Yuborish');
    const again = await db.query.homeworkSubmissions.findFirst({ where: eq(homeworkSubmissions.id, sub!.id) });
    expect(again).toMatchObject({ status: 'submitted', version: 2 });
    expect(await db.select().from(submissionFiles).where(eq(submissionFiles.submissionId, sub!.id))).toHaveLength(1);
    expect(hw.id).toBe(sub!.homeworkId);
  });

  it('students of another grade cannot open a topic’s PDF', async () => {
    const s = await school();
    const topic = await topicService.createTopic(s.teacher.user, { subjectId: s.math.id, gradeLevel: 7 }, { title: 'Tenglamalar' });
    const m = await topicService.addMaterial(s.teacher.user, topic.id, { buffer: TEST_PDF, originalName: 'k.pdf' }, 'Konspekt');
    const strangerBot = await linked('student', s.stranger, 921);
    await strangerBot.forge(921, `mt:${cid(m.file.id)}`);
    expect(strangerBot.last(921)).toContain('ruxsat');
    expect(strangerBot.documents(921)).toHaveLength(0);
    await strangerBot.forge(921, `tp:o:${cid(topic.id)}`);
    expect(strangerBot.last(921)).toContain('ruxsat');
  });
});

describe('telegram bots: attendance and grades', () => {
  it('teacher records attendance and grades through buttons; parents are told about absences', async () => {
    const s = await school();
    const s2 = await account('student', 'student3', { classId: s.cls.id, fullName: 'Zokirov Bek' });
    const parentBot = await linked('parent', s.parent, 931);
    const b = await linked('teacher', s.teacher, 932);

    await b.say(932, '✅ Davomat qilish');
    await b.tap(932, '7-A — Matematika');
    await b.tap(932, 'Aliyev Vali'); // ✅ → ❌
    await b.tap(932, '💾 Saqlash');
    expect(b.last(932)).toContain('kelmadi: 1');
    const rows = await db.select().from(attendance);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.studentId === s.student.user.id)?.status).toBe('absent');
    expect(rows.find((r) => r.studentId === s2.user.id)?.status).toBe('present');
    expect(
      await db
        .select()
        .from(notifications)
        .where(and(eq(notifications.kind, 'attendance'), eq(notifications.userId, s.parent.user.id))),
    ).toHaveLength(1);

    await b.say(932, '⭐ Baho qo‘yish');
    await b.tap(932, '7-A — Matematika');
    await b.tap(932, 'Zokirov Bek');
    await b.tap(932, /^4$/);
    await b.tap(932, '✅ Yakunlash');
    expect((await db.select().from(grades).where(eq(grades.studentId, s2.user.id)))[0]?.value).toBe(4);

    await parentBot.say(931, '👨‍👩‍👧 Farzandlarim');
    await parentBot.tap(931, '📋 Davomat');
    expect(parentBot.last(931)).toContain('❌ 1');
  });

  it('teacher report with PDF; homeroom teachers also get the class report', async () => {
    const s = await school();
    await records.addGrades(s.teacher.user, { assignmentId: s.ta.id, gradedOn: schoolToday(), entries: [{ studentId: s.student.user.id, value: 3 }] });
    await academic.updateClass(s.admin.user.id, s.cls.id, { homeroomTeacherId: s.teacher.user.id });
    const b = await linked('teacher', s.teacher, 941);
    await b.say(941, '📊 Sinf hisoboti');
    await b.tap(941, '7-A — Matematika');
    expect(b.out(941).some((t) => t.includes('O‘rtacha baho: <b>3</b>') && t.includes('Aliyev Vali: 3'))).toBe(true);
    expect(b.documents(941).at(-1)!.data.subarray(0, 5).toString()).toBe('%PDF-');
    await b.tap(941, '7-A — sinf rahbari hisoboti');
    expect(b.out(941).some((t) => t.includes('7-A sinf'))).toBe(true);
    expect(b.documents(941)).toHaveLength(2);
  });
});

describe('telegram bots: certificates', () => {
  it('student uploads; admin verifies or rejects with a reason; parent and class teacher can see them', async () => {
    const s = await school();
    const studentBot = await linked('student', s.student, 951);
    const adminBot = await linked('admin', s.admin, 952);
    const parentBot = await linked('parent', s.parent, 953);

    await studentBot.say(951, '🏅 Sertifikatlar');
    expect(studentBot.last(951)).toContain('hali yuklanmagan');
    await studentBot.tap(951, '➕ Sertifikat qo‘shish');
    await studentBot.say(951, 'IELTS'); // a file is expected first
    expect(studentBot.last(951)).toContain('Avval sertifikat');
    await studentBot.photo(951, TEST_JPEG);
    await studentBot.say(951, 'IELTS 7.0');
    await studentBot.say(951, 'British Council');
    expect(studentBot.last(951)).toContain('ma’muriyat tekshiruvida');
    // The parent uploads one for the child as well (a PDF).
    await parentBot.say(953, '👨‍👩‍👧 Farzandlarim');
    await parentBot.tap(953, '🏅 Sertifikatlar');
    await parentBot.tap(953, '➕ Sertifikat qo‘shish');
    await parentBot.doc(953, TEST_PDF, 'olimpiada.pdf');
    await parentBot.say(953, 'Matematika olimpiadasi, 2-o‘rin');
    await parentBot.say(953, '-');
    expect(parentBot.last(953)).toContain('Sertifikat yuklandi');
    expect(await db.select().from(certificates)).toHaveLength(2);

    await adminBot.say(952, '🏅 Sertifikatlar');
    expect(adminBot.out(952).some((t) => t.includes('Tekshiruvni kutmoqda: 2 ta'))).toBe(true);
    const cards = adminBot.calls(952, ['sendPhoto', 'sendDocument']).filter((c) => String(c.payload.caption).includes('🏅'));
    expect(cards).toHaveLength(2);
    expect(String(cards[0]!.payload.caption)).toContain('IELTS 7.0');
    expect(String(cards[0]!.payload.caption)).toContain('Aliyev Vali (7-A)');
    await adminBot.tap(952, '✅ Tasdiqlash'); // newest card first: the olympiad PDF
    await adminBot.tap(952, '❌ Rad etish'); // then the IELTS photo
    await adminBot.say(952, 'Rasm aniq emas, asl nusxasini yuklang');
    expect(adminBot.last(952)).toContain('Rad etildi');
    const all = await db.select().from(certificates);
    expect(all.find((c) => c.title === 'Matematika olimpiadasi, 2-o‘rin')?.status).toBe('verified');
    expect(all.find((c) => c.title === 'IELTS 7.0')).toMatchObject({ status: 'rejected', reviewNote: 'Rasm aniq emas, asl nusxasini yuklang' });
    const studentNotes = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, s.student.user.id), eq(notifications.kind, 'certificate.reviewed')));
    expect(studentNotes).toHaveLength(2);

    await parentBot.tap(953, '🏅 Sertifikatlar');
    const list = parentBot.last(953);
    expect(list).toContain('✅ <b>Matematika olimpiadasi, 2-o‘rin</b>');
    expect(list).toContain('❌ <b>IELTS 7.0</b>');
    expect(list).toContain('Rasm aniq emas');
    await parentBot.tap(953, 'IELTS 7.0');
    expect(parentBot.calls(953, ['sendPhoto']).length).toBeGreaterThanOrEqual(1);

    // The rejected one can be deleted by its uploader; the verified one cannot.
    await studentBot.say(951, '🏅 Sertifikatlar');
    await studentBot.tap(951, 'IELTS 7.0');
    await studentBot.tap(951, '🗑 O‘chirish');
    await studentBot.tap(951, '🗑 Ha, o‘chirish');
    expect(await db.select().from(certificates)).toHaveLength(1);
    const verified = all.find((c) => c.status === 'verified')!;
    await studentBot.forge(951, `ct:dy:${cid(verified.id)}`);
    expect(studentBot.last(951)).toContain('faqat ma’muriyat');

    // Class teacher may view; a teacher of another class may not.
    const t2 = await linked('teacher', s.teacher2, 954);
    await t2.forge(954, `ct:o:${cid(verified.id)}`);
    expect(t2.last(954)).toContain('ruxsat');
    const t1 = await linked('teacher', s.teacher, 955);
    await t1.forge(955, `ct:o:${cid(verified.id)}`);
    expect(t1.calls(955, ['sendDocument'])).toHaveLength(1);
  });
});

describe('telegram bots: admin', () => {
  it('imports students from a CSV file: preview, confirmation, saved result and protected login slips', async () => {
    const admin = await account('admin', 'admin1');
    const b = await linked('admin', admin, 961);
    const file = Buffer.from(
      [
        ['F.I.Sh.', 'Sinf', 'Telefon', 'Ota-ona F.I.Sh.', 'Ota-ona telefoni'],
        ['ALIYEV VALI', '7-a', '90 111 22 33', 'Aliyeva Malika', '90 999 88 77'],
        ['Aliyeva Laylo', '7 A', '', 'Aliyeva Malika', '+998 90 999 88 77'],
        ['Karimov Jasur', '13-A', '', '', ''],
      ]
        .map((r) => r.join(';'))
        .join('\n'),
    );
    await b.say(961, '📥 Import');
    expect(b.last(961)).toContain('Excel (.xlsx) yoki CSV');
    await b.tap(961, '🎓 O‘quvchilar');
    await b.doc(961, file, 'oquvchilar.csv', 'text/csv');
    const preview = b.last(961);
    expect(preview).toContain('O‘quvchilar</b> — oquvchilar.csv');
    expect(preview).toContain('✅ Yangi: 2');
    expect(preview).toContain('❌ Xato: 1');
    expect(preview).toContain('4-qator');
    // Nothing is saved before confirmation.
    expect(await db.select().from(users).where(eq(users.role, 'student'))).toHaveLength(0);
    await b.tap(961, '📄 Xatolar ro‘yxati (CSV)');
    expect(b.documents(961).at(-1)!.data.toString()).toContain('Fayl;Varaq;Qator;Sinf;Guruh;Fan;Ustun;Daraja;Xato;Tavsiya');

    const at = tg.mark();
    await b.tap(961, '✅ Tasdiqlash va saqlash');
    await tg.waitFor((c) => c.token === b.token && String(c.payload.text ?? '').includes('saqlandi'), { from: at });
    const done = b.last(961);
    expect(done).toContain('o‘quvchi: 2');
    expect(done).toContain('ota-ona: 1');
    expect(done).toContain('3 ta yangi hisob');
    const students = await db.select().from(users).where(eq(users.role, 'student'));
    expect(students.map((u) => u.login).sort()).toEqual(['aliyev.vali', 'aliyeva.laylo']);
    expect(students.every((u) => u.mustChangePassword)).toBe(true);
    expect(await db.select().from(parentLinks)).toHaveLength(2);

    await b.tap(961, '🔑 Login varaqalari (PDF)');
    const slips = b.documents(961).at(-1)!;
    expect(slips.data.subarray(0, 5).toString()).toBe('%PDF-');
    expect(slips.protect).toBe(true); // cannot be forwarded or saved from the chat
    expect(slips.caption).toContain('vaqtinchalik parollar');

    await b.say(961, '📥 Import');
    await b.tap(961, '📜 Import tarixi');
    expect(b.last(961)).toContain('✅');
    expect(b.last(961)).toContain('saqlangan');
    await b.tap(961, '📄 Shablonlar (Excel)');
    await b.tap(961, 'Dars jadvali');
    expect(b.documents(961).at(-1)!.data.subarray(0, 2).toString()).toBe('PK');
  });

  it('imports a timetable sent without choosing a type, and students see it', async () => {
    const s = await school();
    const b = await linked('admin', s.admin, 962);
    const csv = [
      ['Sinf', 'Kun', 'Dars', 'Vaqt', 'Fan', 'O‘qituvchi', 'Xona'],
      ['7-A', 'Dushanba', '1', '08:00-08:45', 'Matematika', 'Karimov A.', '204'],
      ['7-A', 'Seshanba', '2', '08:50-09:35', 'Matematika', 'Karimov Anvar', ''],
      ['7-A', 'Dushanba', '1', '08:00-08:45', 'Fizika', 'Saidova G.', '204'], // same slot twice
    ]
      .map((r) => r.join(';'))
      .join('\n');
    await b.doc(962, Buffer.from(csv), 'jadval.csv', 'text/csv'); // no import step opened first
    const preview = b.last(962);
    expect(preview).toContain('Dars jadvali');
    expect(preview).toContain('✅ Yangi: 2');
    expect(preview).toContain('❌ Xato: 1');
    const at = tg.mark();
    await b.tap(962, '✅ Tasdiqlash');
    await tg.waitFor((c) => c.token === b.token && String(c.payload.text ?? '').includes('saqlandi'), { from: at });
    expect(await db.select().from(scheduleEntries)).toHaveLength(2);
    // Students and parents of the class were notified that the timetable changed.
    expect(
      await db
        .select()
        .from(notifications)
        .where(and(eq(notifications.kind, 'schedule'), eq(notifications.userId, s.student.user.id))),
    ).toHaveLength(1);

    const st = await linked('student', s.student, 963);
    await st.say(963, '🗓 Dars jadvali');
    expect(st.last(963)).toContain('1. 08:00 Matematika (204)');
    expect(st.last(963)).toContain('2. 08:50 Matematika');

    await b.say(962, '🗓 Jadvallar');
    await b.tap(962, /^7-A$/);
    expect(b.last(962)).toContain('7-A — dars jadvali');
    await b.tap(962, '🔔 Qo‘ng‘iroqlar jadvali');
    expect(b.last(962)).toContain('1-dars: 08:00–08:45');
  });

  it('PDF and photo imports use AI only when configured, and still need confirmation', async () => {
    const admin = await account('admin', 'admin1');
    const b = await linked('admin', admin, 964);
    setTableExtractorForTests(null);
    await b.doc(964, TEST_PDF, 'royxat.pdf');
    await b.tap(964, 'O‘quvchilar'); // a PDF needs the type first
    expect(b.last(964)).toContain('AI sozlanmagan');

    // TEST-ONLY extractor standing in for the Claude API.
    setTableExtractorForTests(async (input) => {
      expect(input.file.mime).toBe('image/jpeg');
      return {
        rows: [{ fullName: 'Qodirova Zarina', className: '6-A', login: '', phone: '', parentName: '', parentPhone: '' }],
        notes: 'Bitta qator o‘qildi',
        model: 'test',
        inputTokens: 1,
        outputTokens: 1,
      };
    });
    await b.say(964, '📥 Import');
    await b.tap(964, '🎓 O‘quvchilar');
    const at = tg.mark();
    await b.photo(964, TEST_JPEG);
    expect(b.out(964).some((t) => t.includes('AI orqali o‘qilmoqda'))).toBe(true);
    await tg.waitFor((c) => c.token === b.token && String(c.payload.text ?? '').includes('AI orqali o‘qildi'), { from: at });
    expect(b.last(964)).toContain('Bitta qator o‘qildi');
    expect(await db.select().from(users).where(eq(users.login, 'qodirova.zarina'))).toHaveLength(0);
    await b.tap(964, '✖️ Bekor qilish');
    expect(b.last(964)).toContain('Hech narsa saqlanmadi');
  });

  it('searches accounts, issues a parent code and resets a password', async () => {
    const s = await school();
    const b = await linked('admin', s.admin, 971);
    await b.say(971, '🔎 Foydalanuvchi qidirish');
    await b.say(971, 'Begona');
    expect(b.last(971)).toContain('Begona Bola');
    await b.tap(971, '🔗 Ota-ona uchun kod');
    const codeMsg = b.calls(971, ['sendMessage']).at(-1)!;
    expect(String(codeMsg.payload.protect_content)).toBe('true');
    const code = /<code>([A-Z0-9-]+)<\/code>/.exec(String(codeMsg.payload.text))![1]!;

    // The family redeems the code in the parent bot.
    const otherParent = await account('parent', 'parent9');
    const pb = await linked('parent', otherParent, 972);
    // Unverified accounts cannot link (SMS verification first) — the bot says how.
    await pb.say(972, '🔗 Farzandni bog‘lash');
    await pb.say(972, code);
    expect(pb.last(972)).toContain('avval akkauntingizni tasdiqlang');
    await markVerified(otherParent.user.id, s.stranger.user.id);
    await pb.say(972, '🔗 Farzandni bog‘lash');
    await pb.say(972, code);
    expect(pb.last(972)).toContain('Farzand bog‘landi: <b>Begona Bola</b>');

    await b.tap(971, '🔑 Parolni tiklash');
    await b.tap(971, '🔑 Ha, tiklash');
    const pw = /<code>([^<]+)<\/code>/.exec(b.last(971))![1]!;
    // The new temporary password works (and must be changed at sign-in); the old one does not.
    const reset = (await db.query.users.findFirst({ where: eq(users.login, 'student2') }))!;
    expect(await verifyPassword(pw, reset.passwordHash)).toBe(true);
    expect(reset.mustChangePassword).toBe(true);
    expect(await verifyPassword(PASSWORD, reset.passwordHash)).toBe(false);

    await b.tap(971, '🚫 O‘chirish');
    expect((await db.query.users.findFirst({ where: eq(users.login, 'student2') }))?.isActive).toBe(false);
  });

  it('sends a class announcement, shows statistics, reports and the activity log', async () => {
    const s = await school();
    const b = await linked('admin', s.admin, 981);
    await b.say(981, '📢 E’lon yuborish');
    await b.tap(981, 'Bitta sinfga');
    await b.tap(981, /^7-A$/);
    await b.say(981, 'Ota-onalar majlisi');
    await b.say(981, 'Juma kuni soat 17:00 da 7-A sinf xonasida.');
    await b.tap(981, '✅ Yuborish');
    expect(b.out(981).some((t) => t.includes('Qabul qiluvchilar: 2'))).toBe(true);
    const [ann] = await db.select().from(announcements);
    expect(ann).toMatchObject({ audience: 'class', classId: s.cls.id, isPublic: false });
    const recipients = (await db.select().from(notifications).where(eq(notifications.kind, 'announcement'))).map((n) => n.userId).sort();
    expect(recipients).toEqual([s.student.user.id, s.parent.user.id].sort());

    await b.say(981, '📊 Statistika');
    expect(b.last(981)).toContain('O‘quvchilar: 2');
    expect(b.last(981)).toContain('Sinflar: 2');

    await b.say(981, '📈 Hisobotlar');
    await b.tap(981, '🏫 Maktab bo‘yicha');
    expect(b.out(981).some((t) => t.includes('<b>7-A</b>'))).toBe(true);
    expect(b.documents(981).at(-1)!.data.subarray(0, 5).toString()).toBe('%PDF-');

    await b.say(981, '🧾 So‘nggi amallar');
    expect(b.last(981)).toContain('E’lon yuborildi');
    await b.tap(981, 'Hisoblar');
    expect(b.last(981)).toContain('Hisoblar');
    expect(b.last(981)).not.toContain('E’lon yuborildi');
  });
});

describe('telegram: live location (parent profile only, with consent)', () => {
  /** TEST-ONLY: a paid Premium period (in real use only an administrator's approval of a card transfer creates one). */
  async function premium(userId: string) {
    const [order] = await db.insert(payments).values({ userId, planId: '1m', months: 1, amountTiyin: 2_500_000, provider: 'manual', method: 'card', status: 'paid', paidAt: new Date() }).returning();
    await db.insert(subscriptions).values({ userId, planId: '1m', paymentId: order!.id, startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 30 * 86_400_000) });
  }

  it('the parent asks, the child accepts (sharing starts), Telegram live location moves the point; only the parent pauses or ends it', async () => {
    const s = await school();
    const parentBot = await linked('parent', s.parent, 971);
    const studentBot = await linked('student', s.student, 972);
    const kid = cid(s.student.user.id);

    // Without Premium the parent is told what is needed; nothing is requested.
    await parentBot.say(971, '👨‍👩‍👧 Farzandlarim');
    await parentBot.tap(971, '📍 Jonli lokatsiya');
    expect(parentBot.last(971)).toContain('Premium obunada ishlaydi');
    // Sharing before any consent: nothing is stored, the child is told why.
    await studentBot.location(972, 41.311081, 69.240562, { livePeriod: 900, accuracy: 12 });
    expect(studentBot.last(972)).toContain('hech kim ko‘ra olmaydi');
    expect(await db.select().from(locationPositions)).toHaveLength(0);
    // A one-off point (it may be any place picked on the map) is never taken for the phone's position.
    await studentBot.location(972, 41.311081, 69.240562);
    expect(studentBot.last(972)).toContain('Bu joylashuv saqlanmadi');
    expect(studentBot.last(972)).toContain('Jonli joylashuvni ulashish');
    expect(await db.select().from(locationPositions)).toHaveLength(0);

    await premium(s.parent.user.id);
    await parentBot.tap(971, '📍 Jonli lokatsiya');
    expect(parentBot.last(971)).toContain('Shaxsga doir ma’lumotlar');
    await parentBot.tap(971, '📨 Rozilik so‘rash');
    expect(parentBot.last(971)).toContain('So‘rov yuborilgan');
    // The child is notified and answers in the bot.
    expect(
      await db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, s.student.user.id), eq(notifications.kind, 'location.request'))),
    ).toHaveLength(1);
    await studentBot.say(972, '📍 Joylashuv');
    expect(studentBot.last(972)).toContain('Aliyeva Malika</b> joylashuvingizni ko‘rishni so‘radi');
    expect(studentBot.last(972)).toContain('«Ota-onam joylashuvimni ko‘rishiga ruxsat berish»');
    await studentBot.tap(972, /^✅ Roziman/);
    expect(studentBot.last(972)).toContain('ko‘ra oladi');
    // Accepting started the sharing; only a parent stops it — the child sees that and has nothing to stop.
    expect(studentBot.last(972)).toContain('Uni faqat ota-onangiz to‘xtatadi');
    expect(tg.buttons(studentBot.token, 972).filter((b) => b.startsWith('⏹'))).toEqual([]);

    // Live location for 15 minutes, then Telegram moves it.
    const msgId = await studentBot.location(972, 41.311081, 69.240562, { livePeriod: 900, accuracy: 12 });
    expect(studentBot.last(972)).toContain('Jonli joylashuv qabul qilindi');
    await studentBot.moveLive(972, msgId, 41.3125, 69.2421);
    const replies = studentBot.out(972).length;
    await studentBot.moveLive(972, msgId, 41.3131, 69.2433);
    expect(studentBot.out(972).length).toBe(replies); // updates do not spam the chat

    await parentBot.tap(971, '📍 Jonli lokatsiya');
    const sent = parentBot.calls(971, ['sendLocation']).at(-1)!;
    expect([Number(sent.payload.latitude), Number(sent.payload.longitude)]).toEqual([41.3131, 69.2433]);
    expect(parentBot.last(971)).toContain('jonli');

    // Nobody else: another parent cannot open this child (forged button), the stranger student has no consent.
    const other = await account('parent', 'parent9', { fullName: 'Begona Ota' });
    await markVerified(other.user.id);
    await premium(other.user.id);
    const otherBot = await linked('parent', other, 973);
    await otherBot.forge(973, `pc:lc:${kid}`);
    expect(otherBot.last(973)).toContain('Bu farzand sizga bog‘lanmagan');
    await otherBot.forge(973, `pl:q:${kid}`);
    expect(otherBot.calls(973, ['sendLocation'])).toHaveLength(0);

    // A forged «stop everything» from the child is refused (parent control).
    await studentBot.forge(972, 'lc:x');
    expect(studentBot.last(972)).toContain('faqat ota-onangiz to‘xtata oladi');
    expect((await db.select().from(locationConsents))[0]?.status).toBe('active');

    // The parent pauses: the point goes (Telegram's too), Telegram updates are dropped; the child is told.
    await parentBot.tap(971, '⏸ To‘xtatish');
    expect(parentBot.toasts().at(-1)).toBe('Ulashish to‘xtatildi');
    expect(await db.select().from(locationPositions)).toHaveLength(0);
    const quiet = studentBot.out(972).length;
    await studentBot.moveLive(972, msgId, 41.3135, 69.244);
    expect(studentBot.out(972).length).toBe(quiet);
    expect(await db.select().from(locationPositions)).toHaveLength(0);
    await studentBot.location(972, 41.3135, 69.244, { livePeriod: 900, accuracy: 15 });
    expect(studentBot.last(972)).toContain('Ota-onangiz joylashuv ulashishni to‘xtatib qo‘ygan');
    await studentBot.say(972, '📍 Joylashuv');
    expect(studentBot.last(972)).toContain('Ulashish to‘xtatilgan (Aliyeva Malika) — faqat ota-onangiz qayta yoqadi');
    expect(
      await db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, s.student.user.id), eq(notifications.kind, 'location.stopped'))),
    ).toHaveLength(1);
    // Resumed: Telegram locations are accepted again.
    await parentBot.tap(971, '▶️ Qayta yoqish');
    expect(parentBot.toasts().at(-1)).toBe('Ulashish qayta yoqildi');
    await studentBot.location(972, 41.3136, 69.2441, { livePeriod: 900, accuracy: 15 });
    expect(studentBot.last(972)).toContain('Jonli joylashuv qabul qilindi');
    // A static point after that is refused and changes nothing: the live point stays.
    await studentBot.location(972, 40.0, 70.0);
    expect(studentBot.last(972)).toContain('Bu joylashuv saqlanmadi');
    expect((await db.select().from(locationPositions)).map((p) => [p.lat, p.lng])).toEqual([[41.3136, 69.2441]]);

    // The parent ends the consent: position deleted; later updates of the live location are dropped quietly.
    await parentBot.tap(971, '🗑 Kuzatishni butunlay bekor qilish');
    expect(await db.select().from(locationPositions)).toHaveLength(0);
    expect((await db.select().from(locationConsents))[0]?.status).toBe('revoked');
    const before = studentBot.out(972).length;
    await studentBot.moveLive(972, msgId, 41.32, 69.25);
    expect(studentBot.out(972).length).toBe(before);
    expect(await db.select().from(locationPositions)).toHaveLength(0);
  });

  it('the school area: two clear outside fixes ask the homeroom teacher; HA / YO‘Q in the teacher bot reach the parent', async () => {
    const s = await school();
    // TEST-ONLY: the school's area around a point, every day all day; the student's class has a homeroom teacher.
    await db
      .insert(schoolSettings)
      .values({ schoolId: DEFAULT_SCHOOL_ID, zoneLat: 41.311081, zoneLng: 69.240562, zoneRadiusM: 200, zoneFromMin: 0, zoneToMin: 1440, zoneDays: 127 })
      .onConflictDoUpdate({ target: schoolSettings.schoolId, set: { zoneLat: 41.311081, zoneLng: 69.240562, zoneRadiusM: 200, zoneFromMin: 0, zoneToMin: 1440, zoneDays: 127 } });
    await db.update(classes).set({ homeroomTeacherId: s.teacher.user.id }).where(eq(classes.id, s.cls.id));
    const parentBot = await linked('parent', s.parent, 974);
    const studentBot = await linked('student', s.student, 975);
    const teacherBot = await linked('teacher', s.teacher, 977);
    await premium(s.parent.user.id);
    await parentBot.say(974, '👨‍👩‍👧 Farzandlarim');
    await parentBot.tap(974, '📍 Jonli lokatsiya');
    await parentBot.tap(974, '📨 Rozilik so‘rash');
    await studentBot.say(975, '📍 Joylashuv');
    await studentBot.tap(975, /^✅ Roziman/);
    expect(studentBot.last(975)).toContain('Maktab hududi: radius 200 m');

    // Inside, then about 600 m away twice (Telegram's live updates, minutes apart): one reliable exit.
    const msgId = await studentBot.location(975, 41.311081, 69.240562, { livePeriod: 3600, accuracy: 10 });
    const later = () => db.execute(sql`update location_positions set recorded_at = recorded_at - interval '2 minutes'`);
    await later();
    await studentBot.moveLive(975, msgId, 41.3165, 69.240562);
    expect((await db.select().from(locationZoneExits)).map((x) => x.status)).toEqual(['uncertain']);
    await later();
    await studentBot.moveLive(975, msgId, 41.317, 69.240562);
    const exits = await db.select().from(locationZoneExits);
    expect(exits.map((x) => x.status)).toEqual(['pending']);
    const [ask] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, s.teacher.user.id), eq(notifications.kind, 'location.zone_teacher')));
    expect(ask!.link).toBe(`/app/zone-exits?exit=${exits[0]!.id}`);
    // The parent waits for the teacher (no question to the parent); the view says so.
    await parentBot.tap(974, '📍 Jonli lokatsiya');
    expect(parentBot.last(974)).toContain('hududdan chiqdi: sinf rahbari javobi kutilmoqda');

    // The homeroom teacher answers in the bot (the buttons come with the notification); YO‘Q is recorded and ticked.
    await teacherBot.forge(977, `zt:d:${cid(exits[0]!.id)}`);
    expect(teacherBot.toasts().at(-1)).toBe('YO‘Q — ota-onaga ogohlantirish yuborildi');
    expect((await db.select().from(locationZoneExits))[0]!.status).toBe('denied');
    const toParent = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, s.parent.user.id), eq(notifications.kind, 'location.zone')));
    expect(toParent.map((n) => n.title)).toEqual(['Diqqat: darsdan ruxsatsiz chiqish']);
    expect(toParent[0]!.body).toContain('Sinf rahbari bu holatni ruxsatsiz chiqish ehtimoli sifatida tekshirmoqda. Iltimos, maktab bilan bog‘laning.');
    await teacherBot.forge(977, `zt:a:${cid(exits[0]!.id)}`);
    expect((await db.select().from(locationZoneExits))[0]!.status).toBe('allowed');
    const both = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, s.parent.user.id), eq(notifications.kind, 'location.zone')));
    expect(both.map((n) => n.title)).toEqual(expect.arrayContaining(['Farzandingiz uyga qaytmoqda']));
    // Another teacher (not this class's homeroom teacher) cannot answer.
    const other = await account('teacher', 'teacher8', { fullName: 'Begona Ustoz' });
    const otherBot = await linked('teacher', other, 976);
    await otherBot.forge(976, `zt:d:${cid(exits[0]!.id)}`);
    expect(otherBot.last(976)).toContain('Hodisa topilmadi');
    expect((await db.select().from(locationZoneExits))[0]!.status).toBe('allowed');
  });
});

describe('telegram bots: branding', () => {
  it('bot profile uses the product terms and fits Telegram limits', async () => {
    const tokens = (await import('@m28/tokens' as string)) as { terms: { roles: Record<Role, string> } & Record<string, unknown> };
    expect(ROLE_LABEL).toEqual(tokens.terms.roles);
    for (const key of Object.keys(SECTION) as (keyof typeof SECTION)[]) expect(SECTION[key]).toBe(tokens.terms[key]);
    for (const role of ['admin', 'teacher', 'student', 'parent'] as Role[]) {
      expect(DESCRIPTION[role].length).toBeLessThanOrEqual(512);
      expect(SHORT_DESCRIPTION[role].length).toBeLessThanOrEqual(120);
    }
    for (const c of COMMANDS) {
      expect(c.command).toMatch(/^[a-z0-9_]{1,32}$/);
      expect(c.description.length).toBeLessThanOrEqual(256);
    }

    // Applies commands + descriptions; uploads the avatar only when the bot has no photo yet.
    for (const existingPhotos of [0, 1]) {
      const api = new Api('000000:TEST');
      const calls: string[] = [];
      let photo: unknown;
      api.config.use(async (_prev, method, payload) => {
        calls.push(method);
        if (method === 'setMyProfilePhoto') photo = (payload as { photo: { photo: unknown } }).photo.photo;
        const result = method === 'getUserProfilePhotos' ? { total_count: existingPhotos, photos: [] } : true;
        return { ok: true, result } as never;
      });
      await applyBotProfile(api, 'teacher', 42);
      expect(calls).toEqual(['setMyCommands', 'setMyDescription', 'setMyShortDescription', 'getUserProfilePhotos', ...(existingPhotos ? [] : ['setMyProfilePhoto'])]);
      if (!existingPhotos) expect(photo).toBeInstanceOf(InputFile);
    }
  });
});

// ---------------------------------------------------------------- one bot for every role

const SHARED_TOKEN = '7100:TEST-shared';
const sharedInfo = {
  id: 7100,
  is_bot: true,
  first_name: '28-Global maktab',
  username: 'maktab28_test_bot',
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
} as UserFromGetMe;

/** The bot of TELEGRAM_BOT_TOKEN: one front routing every update to the sender's role bot. */
class SharedBot {
  readonly front = buildSharedFront(SHARED_TOKEN, ROLES, sharedRoleBots(SHARED_TOKEN, ROLES, sharedInfo, tg.apiRoot), { botInfo: sharedInfo, apiRoot: tg.apiRoot });
  send = (u: unknown) => this.front.handleUpdate(u as Update);
  say = (user: number, text: string) => this.send(tg.textUpdate(user, text));
  async tap(user: number, button: string | RegExp) {
    const b = tg.findButton(SHARED_TOKEN, user, button);
    if (!b) throw new Error(`No button «${button}» in chat ${user}`);
    await this.send(tg.callbackUpdate(user, b.data, b.messageId));
  }
  out = (user: number) =>
    tg
      .since(mark, SHARED_TOKEN, ['sendMessage', 'sendPhoto', 'editMessageText'])
      .filter((c) => !c.error && Number(c.payload.chat_id) === user)
      .map((c) => String(c.payload.text ?? c.payload.caption ?? ''));
  /** Reply keyboard of the last message that had one. */
  keyboard = (user: number) => {
    const withKb = tg.since(mark, SHARED_TOKEN, ['sendMessage', 'sendPhoto']).filter((c) => !c.error && Number(c.payload.chat_id) === user && c.payload.reply_markup);
    const markup = withKb.at(-1)?.payload.reply_markup;
    const parsed = (typeof markup === 'string' ? JSON.parse(markup) : markup) as { keyboard?: { text: string }[][] } | undefined;
    return parsed?.keyboard?.flat().map((b) => (typeof b === 'string' ? b : b.text)) ?? [];
  };
}

describe('telegram: one bot for every role (TELEGRAM_BOT_TOKEN)', () => {
  beforeAll(() => tg.registerBot(SHARED_TOKEN, { id: 7100, username: 'maktab28_test_bot', first_name: '28-Global maktab' }));

  it('routes each user to their own role: link codes, menus and actions', async () => {
    const s = await school();
    const bot = new SharedBot();

    // Not linked: the shared bot's own wording, with linking instructions.
    await bot.say(500, '/start');
    expect(bot.out(500)[0]).toContain('28-Global maktab boti');
    expect(bot.out(500)[0]).toContain('Telegramni ulash');

    await bot.say(501, `/start ${await linkCode(s.teacher)}`);
    expect(bot.out(501).at(-1)).toContain('Hisob ulandi: Karimov Anvar');
    expect(bot.keyboard(501)).toContain('📝 Vazifa berish');

    await bot.say(502, `/start ${await linkCode(s.parent)}`);
    expect(bot.out(502).at(-1)).toContain('Hisob ulandi: Aliyeva Malika');
    expect(bot.keyboard(502)).toContain('👨‍👩‍👧 Farzandlarim');

    await bot.say(503, `/start ${await linkCode(s.student)}`);
    await bot.say(503, '⭐ Baholar');
    expect(bot.out(503).at(-1)).not.toContain('Telegramni ulash');

    // Another role's buttons do nothing for a parent: the parent's own bot handles the update.
    await bot.say(502, '📝 Vazifa berish');
    expect(bot.out(502).at(-1)).toMatch(/Menyudan bo‘lim tanlang|menyu/i);
    // Same accounts as the four separate bots use: one Telegram identity per role.
    expect((await telegramStatus(s.teacher.user.id)).map((t) => t.bot)).toEqual(['teacher']);
  });

  it('a person with two roles chooses with /rol', async () => {
    const s = await school();
    const bot = new SharedBot();
    await bot.say(600, `/start ${await linkCode(s.teacher)}`);
    await bot.say(600, `/start ${await linkCode(s.parent)}`);
    // The most recent link is used first.
    await bot.say(600, '/menu');
    expect(bot.keyboard(600)).toContain('👨‍👩‍👧 Farzandlarim');
    await bot.say(600, '/rol');
    await bot.tap(600, /O‘qituvchi/);
    expect(bot.out(600).at(-1)).toContain('O‘qituvchi');
    await bot.say(600, '/menu');
    expect(bot.keyboard(600)).toContain('📝 Vazifa berish');
    // Single role: nothing to choose.
    await bot.say(601, `/start ${await linkCode(s.student)}`);
    await bot.say(601, '/rol');
    expect(bot.out(601).at(-1)).toContain('bitta rol');
  });

  it('profile texts of the shared bot fit Telegram limits; no role avatar is forced on it', async () => {
    expect(SHARED_DESCRIPTION.length).toBeLessThanOrEqual(512);
    expect(SHARED_SHORT_DESCRIPTION.length).toBeLessThanOrEqual(120);
    const api = new Api('000000:TEST');
    const calls: string[] = [];
    api.config.use(async (_prev, method) => {
      calls.push(method);
      return { ok: true, result: true } as never;
    });
    await applyBotProfile(api, 'shared', 42);
    expect(calls).toEqual(['setMyCommands', 'setMyDescription', 'setMyShortDescription']);
  });
});

// ---------------------------------------------------------------- the fifth bot: help, accounts, access

const GENERAL_TOKEN = '7200:TEST-general';
const generalInfo = {
  id: 7200,
  is_bot: true,
  first_name: '28-Global maktab yordam',
  username: 'maktab28_help_test_bot',
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
} as UserFromGetMe;
const ROLE_BOTS: Partial<Record<Role, string>> = Object.fromEntries(ROLES.map((r) => [r, `maktab28_${r}_test_bot`]));

/** TELEGRAM_BOT_TOKEN while all four roles have their own bots. */
class HelpBot {
  readonly bot;
  constructor(opts: { usernames?: Partial<Record<Role, string>>; origin?: string } = {}) {
    const names = opts.usernames ?? ROLE_BOTS;
    this.bot = buildGeneralBot(GENERAL_TOKEN, { botInfo: generalInfo, apiRoot: tg.apiRoot, usernames: async () => names, origin: opts.origin ?? 'https://maktab28.uz' });
  }
  send = (u: unknown) => this.bot.handleUpdate(u as Update);
  say = (user: number, text: string, opts: { chatType?: 'private' | 'group' } = {}) => this.send(tg.textUpdate(user, text, opts));
  async tap(user: number, button: string | RegExp) {
    const b = tg.findButton(GENERAL_TOKEN, user, button);
    if (!b) throw new Error(`No button «${button}» in chat ${user}. Visible: ${tg.buttons(GENERAL_TOKEN, user).join(' | ')}`);
    await this.send(tg.callbackUpdate(user, b.data, b.messageId));
  }
  out = (user: number) =>
    tg
      .since(mark, GENERAL_TOKEN, ['sendMessage', 'editMessageText'])
      .filter((c) => !c.error && Number(c.payload.chat_id) === user)
      .map((c) => String(c.payload.text ?? ''));
  last = (user: number) => this.out(user).at(-1) ?? '';
  links = (user: number) => tg.urlButtons(GENERAL_TOKEN, user);
}

describe('telegram: the fifth bot — help, accounts and access', () => {
  beforeAll(() => tg.registerBot(GENERAL_TOKEN, { id: 7200, username: 'maktab28_help_test_bot', first_name: '28-Global maktab yordam' }));

  it('five tokens: one bot per role, and TELEGRAM_BOT_TOKEN becomes the help bot (never a sixth copy of a role bot)', () => {
    const roles = Object.fromEntries(ROLES.map((r) => [r, tokenOf(r)])) as Record<Role, string>;
    const ids = (tokens: Parameters<typeof planRunners>[0]) => planRunners(tokens).map((r) => [r.id, r.roles.join(',')]);
    expect(ids({ shared: GENERAL_TOKEN, roles })).toEqual([
      ['admin', 'admin'],
      ['teacher', 'teacher'],
      ['student', 'student'],
      ['parent', 'parent'],
      ['general', ''],
    ]);
    // Some roles without a bot: the shared token serves them (as before) — no help bot then.
    expect(ids({ shared: SHARED_TOKEN, roles: { admin: roles.admin, teacher: roles.teacher } })).toEqual([
      ['admin', 'admin'],
      ['teacher', 'teacher'],
      ['all', 'student,parent'],
    ]);
    // The shared token repeating a role's token would make one bot run twice: no help bot.
    expect(ids({ shared: roles.parent, roles }).map(([id]) => id)).toEqual(['admin', 'teacher', 'student', 'parent']);
  });

  it('the platform owner’s bot (TELEGRAM_ADMIN_BOT_TOKEN) never doubles as a school bot: that token is left out, with a warning', () => {
    const roles = Object.fromEntries(ROLES.map((r) => [r, tokenOf(r)])) as Record<Role, string>;
    const ids = (tokens: Parameters<typeof planRunners>[0]) => planRunners(tokens).map((r) => [r.id, r.roles.join(',')]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      // TELEGRAM_BOT_TOKEN = the owner's bot: no help bot (the owner's bot keeps its webhook / getUpdates).
      expect(ids({ shared: GENERAL_TOKEN, roles, platform: GENERAL_TOKEN }).map(([id]) => id)).toEqual(['admin', 'teacher', 'student', 'parent']);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('TELEGRAM_BOT_TOKEN TELEGRAM_ADMIN_BOT_TOKEN'));
      // …and with roles lacking a bot, it serves none of them either.
      expect(ids({ shared: GENERAL_TOKEN, roles: { admin: roles.admin }, platform: ` ${GENERAL_TOKEN} ` })).toEqual([['admin', 'admin']]);
      // A role token = the owner's bot: that role falls back to the shared bot, as if it had no token.
      expect(ids({ shared: GENERAL_TOKEN, roles, platform: roles.parent })).toEqual([
        ['admin', 'admin'],
        ['teacher', 'teacher'],
        ['student', 'student'],
        ['all', 'parent'],
      ]);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('BOT_PARENT_TOKEN TELEGRAM_ADMIN_BOT_TOKEN'));
      // Different tokens: nothing changes.
      warn.mockClear();
      expect(ids({ shared: GENERAL_TOKEN, roles, platform: SHARED_TOKEN }).map(([id]) => id)).toEqual(['admin', 'teacher', 'student', 'parent', 'general']);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it('greets anyone with the menu; every page answers; nothing personal is asked or shown', async () => {
    const s = await school();
    await updateSchoolProfile(s.admin.user.id, { phone: '+998 71 000-00-28', workingHours: 'Du–Sha 8:00–17:00' });
    const bot = new HelpBot();
    await bot.say(900, '/start');
    expect(bot.last(900)).toContain('Yordam boti');
    expect(tg.buttons(GENERAL_TOKEN, 900)).toEqual(['🔗 Telegramni ulash', '🤖 Rol botlari', '📝 Hisob qanday ochiladi', '🔑 Kirish va parol', '☎️ Aloqa', '🌐 Saytni ochish']);
    expect(bot.links(900)).toEqual([{ text: '🌐 Saytni ochish', url: 'https://maktab28.uz/' }]);
    await bot.tap(900, 'Telegramni ulash');
    expect(bot.last(900)).toContain('«Profil va Telegram» → «Telegramni ulash»');
    await bot.tap(900, 'Menyu');
    await bot.tap(900, 'Hisob qanday ochiladi');
    expect(bot.last(900)).toContain('Hisoblarni maktab ma’muriyati ochadi');
    await bot.tap(900, 'Menyu');
    await bot.tap(900, 'Kirish va parol');
    expect(bot.last(900)).toContain('Parolingizni hech kim, hatto ma’muriyat ham ko‘ra olmaydi');
    await bot.tap(900, 'Menyu');
    await bot.tap(900, 'Aloqa');
    expect(bot.last(900)).toContain('+998 71 000-00-28');
    expect(bot.last(900)).toContain('Du–Sha 8:00–17:00');
    await bot.tap(900, 'Menyu');
    await bot.tap(900, 'Rol botlari');
    expect(bot.last(900)).toContain('🎓 O‘quvchi: @maktab28_student_test_bot');
    expect(
      bot
        .links(900)
        .slice(0, 4)
        .map((l) => l.url),
    ).toEqual(['https://t.me/maktab28_student_test_bot', 'https://t.me/maktab28_parent_test_bot', 'https://t.me/maktab28_teacher_test_bot', 'https://t.me/maktab28_admin_test_bot']);
    // No school records anywhere in what it said.
    for (const name of ['Aliyev Vali', 'Aliyeva Malika', 'Karimov Anvar']) expect(bot.out(900).join('\n')).not.toContain(name);
    // Photos, stickers…: the menu again; a stale button is answered.
    await bot.send(tg.photoUpdate(900, TEST_JPEG));
    expect(bot.last(900)).toContain('Yordam boti');
    await bot.send(tg.callbackUpdate(900, 'g:eski'));
  });

  it('a link code goes to the right role bot — with the same code, which still works there once', async () => {
    const s = await school();
    const bot = new HelpBot();
    const code = await linkCode(s.student);
    await bot.say(901, `/start ${code}`);
    expect(bot.last(901)).toContain('O‘quvchi</b> boti uchun');
    expect(bot.links(901)[0]).toEqual({ text: '🎓 O‘quvchi botini ochish', url: `https://t.me/maktab28_student_test_bot?start=${code}` });
    // The help bot links nothing itself: the student's bot does, with that code.
    expect(await telegramStatus(s.student.user.id)).toEqual([]);
    const studentBot = new TestBot('student');
    await studentBot.say(901, `/start ${code}`);
    expect(studentBot.last(901)).toContain('Hisob ulandi');
    // Pasted as a message: the same; a used or wrong code is said to be wrong.
    const parentCode = await linkCode(s.parent);
    await bot.say(902, parentCode);
    expect(bot.links(902)[0]!.url).toBe(`https://t.me/maktab28_parent_test_bot?start=${parentCode}`);
    await bot.say(901, code);
    expect(bot.last(901)).toContain('noto‘g‘ri yoki muddati o‘tgan');
    // An ordinary word is not treated as a code.
    await bot.say(903, 'Assalomualaykum');
    expect(bot.last(903)).toContain('Yordam boti');
  });

  it('a role bot that is not running is named as such; a local address is written, not linked', async () => {
    const s = await school();
    const bot = new HelpBot({ usernames: { student: 'maktab28_student_test_bot' }, origin: 'http://localhost:5173' });
    await bot.say(904, `/start ${await linkCode(s.teacher)}`);
    expect(bot.last(904)).toContain('O‘qituvchi boti uchun, lekin u hozir ishlamayapti');
    expect(bot.links(904)).toEqual([]);
    await bot.say(904, '/start');
    expect(tg.buttons(GENERAL_TOKEN, 904)).not.toContain('🌐 Saytni ochish');
    await bot.tap(904, 'Kirish va parol');
    expect(bot.last(904)).toContain('http://localhost:5173/login');
    expect([buttonUrl('http://localhost:5173'), buttonUrl('http://192.168.1.5:4000'), buttonUrl('https://maktab28.uz'), buttonUrl('ftp://maktab28.uz')]).toEqual([
      null,
      null,
      'https://maktab28.uz/',
      null,
    ]);
  });

  it('ignores group chats; its profile fits Telegram limits and keeps the photo chosen in @BotFather', async () => {
    const bot = new HelpBot();
    await bot.say(905, '/start', { chatType: 'group' });
    expect(tg.since(mark, GENERAL_TOKEN)).toEqual([]);
    expect(GENERAL_DESCRIPTION.length).toBeLessThanOrEqual(512);
    expect(GENERAL_SHORT_DESCRIPTION.length).toBeLessThanOrEqual(120);
    expect(GENERAL_COMMANDS.every((c) => c.description.length <= 256 && /^[a-z0-9_]{1,32}$/.test(c.command))).toBe(true);
    const api = new Api('000000:TEST');
    const calls: string[] = [];
    api.config.use(async (_prev, method) => {
      calls.push(method);
      return { ok: true, result: true } as never;
    });
    await applyBotProfile(api, 'general', 42);
    expect(calls).toEqual(['setMyCommands', 'setMyDescription', 'setMyShortDescription']);
  });
});

// ---------------------------------------------------------------- «Ziyo» in the bot

/** TEST-ONLY provider: answers with fixed Markdown (the real providers are tested in core and server). */
class MarkdownProvider {
  readonly name = 'test';
  requests: AiStreamRequest[] = [];
  constructor(private readonly answer: string) {}
  async *stream(request: AiStreamRequest) {
    this.requests.push(request);
    yield { type: 'text' as const, text: this.answer };
    yield { type: 'done' as const, inputTokens: 10, outputTokens: 20, stopReason: 'end_turn' };
  }
}

async function until<T>(get: () => T | undefined | null | false, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = get();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 100));
  }
}

describe('telegram: «Ziyo» AI through the website server', () => {
  it('a question is queued, answered by the server with the same AI, and shown formatted', async () => {
    const s = await school();
    const provider = new MarkdownProvider('## Kasr\n**Kasr** — bu `a/b` ko‘rinishidagi son.\n\n- surat\n- maxraj\n\n<script>alert(1)</script> & 1 < 2');
    setAiProviderForTests(provider);
    const b = await linked('student', s.student, 700);
    await b.say(700, '🤖 Ziyo AI');
    expect(b.last(700)).toContain('Ziyo — AI yordamchi');
    await b.say(700, 'Kasr nima?');
    expect(b.last(700)).toContain('Ziyo javob yozmoqda');
    // The website server's worker answers (here: called directly).
    await until(async () => (await processAiJobs()) > 0 || undefined).catch(() => undefined);
    const edit = await until(() => b.calls(700, ['editMessageText']).at(-1));
    const html = String(edit.payload.text);
    expect(checkTelegramHtml(html)).toBeNull();
    expect(html).toContain('<b>Kasr</b>');
    expect(html).toContain('<code>a/b</code>');
    expect(html).toContain('• surat');
    // Whatever the model writes cannot become markup.
    expect(html).toContain('&lt;script&gt;');
    expect(provider.requests[0]!.messages.at(-1)).toEqual({ role: 'user', content: 'Kasr nima?' });
    expect(provider.requests[0]!.meta).toMatchObject({ channel: 'bot', userId: s.student.user.id });
  });

  it('a parent asks Ziyo about one child: only that child’s records go to the AI', async () => {
    const s = await school();
    // A second child of the same parent, in another class.
    const kid2 = await account('student', 'student3', { classId: s.other.id, fullName: 'Aliyev Sardor' });
    await markVerified(kid2.user.id);
    await redeemParentCodeThrottled(s.parent.user.id, (await issueParentCode(s.admin.user.id, kid2.user.id)).code);
    await records.addGrades(s.teacher.user, { assignmentId: s.ta.id, gradedOn: schoolToday(), entries: [{ studentId: s.student.user.id, value: 5 }] });
    const provider = new MarkdownProvider('Farzandingiz **matematikadan** a’lo o‘qiyapti.');
    setAiProviderForTests(provider);
    const b = await linked('parent', s.parent, 980);
    await b.say(980, '👨‍👩‍👧 Farzandlarim');
    await b.tap(980, /Aliyev Vali/);
    await b.tap(980, '🤖 Natijalarni tushuntirish');
    expect(b.last(980)).toContain('Ziyo javob yozmoqda');
    await until(async () => (await processAiJobs()) > 0 || undefined).catch(() => undefined);
    const edit = await until(() => b.calls(980, ['editMessageText']).at(-1));
    expect(String(edit.payload.text)).toContain('<b>matematikadan</b>');
    const system = provider.requests[0]!.system;
    expect(system).toContain('Sinf: 7-A');
    expect(system).toContain('Matematika 5');
    expect(system).not.toContain('8-A');
    expect(system).not.toContain('Aliyev');

    // A student asks Ziyo about their own grades from the grades message.
    const sb = await linked('student', s.student, 981);
    await sb.say(981, '⭐ Baholar');
    await sb.tap(981, '🤖 Ziyo tahlil qilsin');
    await until(async () => (await processAiJobs()) > 0 || undefined).catch(() => undefined);
    await until(() => sb.calls(981, ['editMessageText']).at(-1));
    expect(provider.requests[1]!.system).toContain('Matematika 5');
  });

  it('without an AI provider the student gets a clear message', async () => {
    const s = await school();
    setAiProviderForTests(null);
    const b = await linked('student', s.student, 701);
    await b.say(701, '/ziyo');
    await b.say(701, 'Salom');
    await processAiJobs();
    const edit = await until(() => b.calls(701, ['editMessageText']).at(-1));
    expect(String(edit.payload.text)).toContain('Ziyo hozircha yoqilmagan');
  });

  it('formatting helpers: valid Telegram HTML for common Markdown, long answers split', () => {
    for (const md of ['**qalin** va *kursiv*', '```js\nconst a = 1 < 2;\n```', '[havola](https://example.com/a?b=1&c=2)', '* ro‘yxat\n* yana', '__a__ `b` **c**']) {
      expect([md, checkTelegramHtml(markdownToTelegramHtml(md))]).toEqual([md, null]);
    }
    const parts = splitMessage(`${'a'.repeat(3000)}\n\n${'b'.repeat(3000)}`);
    expect(parts.map((p) => p.length)).toEqual([3000, 3000]);
  });
});

describe('telegram: problems explained in plain words', () => {
  it('wrong token, another program polling, network trouble', () => {
    const unauthorized = describeTelegramError(new GrammyError('Call to getMe failed', { ok: false, error_code: 401, description: 'Unauthorized' }, 'getMe', {}));
    expect(unauthorized.retryMs).toBeNull();
    expect(unauthorized.message).toContain('Token noto‘g‘ri');
    const conflict = describeTelegramError(
      new GrammyError('Call to getUpdates failed', { ok: false, error_code: 409, description: 'Conflict: terminated by other getUpdates request' }, 'getUpdates', {}),
    );
    expect(conflict.message).toContain('boshqa joyda bot ishlab turibdi');
    expect(conflict.retryMs).toBe(30_000);
    const network = describeTelegramError(new HttpError('Network request for getMe failed', Object.assign(new Error('fetch failed'), { code: 'ENOTFOUND' })));
    expect(network.message).toContain('Telegram serveriga ulanib bo‘lmadi (ENOTFOUND)');
    expect(network.retryMs).toBeGreaterThan(0);
    // A network error that quotes the request URL (it contains the token) never shows the token.
    const token = '7000000009:AAF-test-only-0123456789abcdefghijk';
    const quoted = describeTelegramError(new HttpError('Network request for getMe failed', new Error(`network timeout at: https://api.telegram.org/bot${token}/getMe`)));
    expect(quoted.message).not.toContain(token);
    expect(quoted.message).toContain('7000000009:…hijk');
  });
});

describe('telegram bots: the person’s language', () => {
  it('«Ўзбекча (кирилл)»: menus, answers and pop-ups in Cyrillic, Cyrillic buttons work, /til switches back', async () => {
    const s = await school();
    await records.addGrades(s.teacher.user, { assignmentId: s.ta.id, gradedOn: schoolToday(), entries: [{ studentId: s.student.user.id, value: 5, comment: 'Barakalla' }] });
    const b = await linked('student', s.student, 7701);
    const keyboardOf = (user: number) => {
      const rm = b.calls(user, ['sendMessage', 'sendPhoto']).at(-1)?.payload.reply_markup;
      const parsed = (typeof rm === 'string' ? JSON.parse(rm) : rm) as { keyboard?: ({ text: string } | string)[][] } | undefined;
      return (parsed?.keyboard ?? []).flat().map((k) => (typeof k === 'string' ? k : k.text));
    };

    // Not offered by the school yet: /til says so and nothing changes.
    await b.say(7701, '/til');
    expect(b.last(7701)).toContain('faqat O‘zbekcha (lotin) yoqilgan');

    await setSchoolLanguages(s.admin.user.id, ['uz-Latn', 'uz-Cyrl']);
    forgetLanguages();
    await b.say(7701, '/til');
    await b.tap(7701, /кирилл/);
    expect(b.toasts().at(-1)).toContain('Ўзбекча (кирилл)');
    expect(b.last(7701)).toBe('Асосий меню:');
    const keys = keyboardOf(7701);
    expect(keys).toContain('⭐ Баҳолар');

    // The person presses the Cyrillic button: the grades come, written in Cyrillic (the subject and the
    // teacher's comment too); numbers stay as they are.
    await b.say(7701, '⭐ Баҳолар');
    expect(b.last(7701)).toContain('Математика');
    expect(b.last(7701)).toContain('<b>5</b>');
    expect(b.last(7701)).toContain('Баракалла');
    expect(b.last(7701)).not.toContain('Menyudan bo‘lim tanlang');

    // Saved in the profile: the website and the app see the same choice.
    const row = await db.query.users.findFirst({ columns: { language: true }, where: eq(users.id, s.student.user.id) });
    expect(row?.language).toBe('uz-Cyrl');

    // The school turns Cyrillic off: back to O‘zbekcha (lotin) at once.
    await setSchoolLanguages(s.admin.user.id, ['uz-Latn']);
    forgetLanguages();
    await b.say(7701, '/menu');
    expect(b.last(7701)).toBe('Asosiy menyu:');
    expect(keyboardOf(7701)).toContain('⭐ Baholar');

    // On again, and the person switches back with /til.
    await setSchoolLanguages(s.admin.user.id, ['uz-Latn', 'uz-Cyrl']);
    forgetLanguages();
    await b.say(7701, '/menu');
    expect(b.last(7701)).toBe('Асосий меню:');
    await b.say(7701, '/til');
    await b.tap(7701, /lotin/);
    expect(b.last(7701)).toBe('Asosiy menyu:');
    const back = await db.query.users.findFirst({ columns: { language: true }, where: eq(users.id, s.student.user.id) });
    expect(back?.language).toBeNull();
  });
  it('another language: menus through its translations (untranslated lines stay Uzbek), translated buttons work, the gap is said', async () => {
    const s = await school();
    await records.addGrades(s.teacher.user, { assignmentId: s.ta.id, gradedOn: schoolToday(), entries: [{ studentId: s.student.user.id, value: 5, comment: 'Barakalla' }] });
    const b = await linked('student', s.student, 7702);
    const keyboardOf = (user: number) => {
      const rm = b.calls(user, ['sendMessage', 'sendPhoto']).at(-1)?.payload.reply_markup;
      const parsed = (typeof rm === 'string' ? JSON.parse(rm) : rm) as { keyboard?: ({ text: string } | string)[][] } | undefined;
      return (parsed?.keyboard ?? []).flat().map((k) => (typeof k === 'string' ? k : k.text));
    };
    await setSchoolLanguages(s.admin.user.id, ['uz-Latn', 'en']);
    forgetLanguages();
    await b.say(7702, '/til');
    await b.tap(7702, /English/);
    expect(b.toasts().at(-1)).toContain('English');
    // English is not fully translated: the bot says so, in English.
    const edits = b.calls(7702, ['editMessageText']).map((c) => String(c.payload.text));
    expect(edits.at(-1)).toContain('⚠️ This language is not fully translated (');
    expect(b.last(7702)).toBe('Main menu:');
    const keys = keyboardOf(7702);
    // «⭐ Baholar»: the label is translated once («Baholar» → «Grades») and keeps its icon.
    expect(keys).toContain('⭐ Grades');
    await b.say(7702, '⭐ Grades');
    // The grades come; what has no translation yet (the subject) stays as written.
    expect(b.last(7702)).toContain('Matematika');
    const row = await db.query.users.findFirst({ columns: { language: true }, where: eq(users.id, s.student.user.id) });
    expect(row?.language).toBe('en');
  });
});
