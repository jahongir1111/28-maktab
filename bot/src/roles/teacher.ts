/**
 * Teacher bot: today's lessons and the weekly timetable, homework linked to curriculum topics,
 * review of students' answers with a grade and feedback (or return for a redo), attendance,
 * grades, topics with PDF materials, class reports with PDFs, and the teacher's certificates.
 * Every action goes through the services, which check that the class/subject is the teacher's.
 */
import { InlineKeyboard } from 'grammy';
import { eq } from 'drizzle-orm';
import { db } from '@m28/core/db/index.js';
import { classes, type AttendanceStatus } from '@m28/core/db/schema.js';
import { forbidden } from '@m28/core/lib/errors.js';
import { addDays, schoolToday, schoolWeekday, WEEKDAYS_UZ } from '@m28/core/lib/time.js';
import { assignmentStudents, listAssignments } from '@m28/core/services/academic.js';
import * as records from '@m28/core/services/records.js';
import { assignmentReport, classReport } from '@m28/core/services/reports.js';
import { assignmentReportPdf, classReportPdf, timetablePdf } from '@m28/core/services/pdf.js';
import { getSubmission, pendingReviewFor, reviewSubmission, submissionsForHomework } from '@m28/core/services/submissions.js';
import { teacherTimetable } from '@m28/core/services/timetable.js';
import { addMaterial, canEditTopicScope, createTopic, deleteMaterial, getTopic, listTopics } from '@m28/core/services/topics.js';
import type { BotContext, BotKit } from '../handlers.js';
import { incomingFile, sendBuffer } from '../files.js';
import { clearFlow, getFlow, setFlow, type Flow } from '../flow.js';
import { clip, esc, parseDateInput, STATUS_UZ } from '../format.js';
import { renderAssignmentReport, renderClassReport, renderDay, renderWeek } from '../render.js';
import { cancelKeyboard, CID, cid, fmtDate, fmtDateTime, label, menu, pagedKeyboard, SUBMISSION_ICON, SUBMISSION_UZ, T } from '../ui.js';
import { chatOf, idFrom, me, pdfName, registerShared, sendCertificates, sendTopicDetail, sendTopicScopes } from './shared.js';
import { registerTeacherZone } from './location.js';

type Assignment = Awaited<ReturnType<typeof listAssignments>>[number];
type HwFlow = Extract<Flow, { kind: 'hw' }>;

/** Tapping a pupil cycles the mark: keldi → kelmadi → kechikdi → erta ketdi → sababli → keldi. */
const NEXT_STATUS: Record<AttendanceStatus, AttendanceStatus> = { present: 'absent', absent: 'late', late: 'left_early', left_early: 'excused', excused: 'present' };

async function myAssignment(ctx: BotContext, id: string): Promise<Assignment> {
  const a = (await listAssignments({ teacherId: me(ctx).id })).find((x) => x.id === id);
  if (!a) throw forbidden('Bu sinf va fan sizga biriktirilmagan.');
  return a;
}

async function gradeOf(classId: string): Promise<number> {
  const c = await db.query.classes.findFirst({ where: eq(classes.id, classId), columns: { gradeLevel: true } });
  return c?.gradeLevel ?? 0;
}

async function pickAssignment(ctx: BotContext, prefix: string, prompt: string) {
  const items = await listAssignments({ teacherId: me(ctx).id });
  if (items.length === 0) return void (await ctx.reply('Sizga hali sinf/fan biriktirilmagan. Ma’muriyatga murojaat qiling.'));
  const kb = new InlineKeyboard();
  for (const a of items) kb.text(label(`${cls(a)} — ${a.subjectName}`), `${prefix}:${cid(a.id)}`).row();
  await ctx.reply(prompt, { reply_markup: kb });
}

function attendanceKeyboard(students: { name: string; status: AttendanceStatus }[]) {
  const kb = new InlineKeyboard();
  students.forEach((s, i) => {
    kb.text(label(`${STATUS_UZ[s.status]!.split(' ')[0]} ${s.name}`), `at:t:${i}`).row();
  });
  return kb.text('💾 Saqlash', 'at:save').text('✖️ Bekor', 'at:x');
}

const studentPicker = (students: { name: string }[]) => {
  const kb = new InlineKeyboard();
  students.forEach((s, i) => {
    kb.text(label(s.name), `gr:s:${i}`).row();
  });
  return kb.text('✅ Yakunlash', 'gr:done');
};

const dueKeyboard = () => {
  const today = schoolToday();
  const kb = new InlineKeyboard();
  for (const [n, name] of [
    [1, 'Ertaga'],
    [2, 'Indinga'],
    [7, '1 haftadan so‘ng'],
  ] as const)
    kb.text(`${name} (${fmtDate(addDays(today, n)).slice(0, 5)})`, `hwd:${n}`);
  return kb;
};

/** «7-A» or «7-A · 1-guruh» (a group's assignment concerns only its students). */
const cls = (a: { className: string; groupName?: string | null }) => (a.groupName ? `${a.className} · ${a.groupName}` : a.className);

export function registerTeacher(kit: BotKit) {
  const { bot } = kit;
  const flowOf = (ctx: BotContext) => getFlow('teacher', chatOf(ctx));
  // A reported exit from the school's area: the homeroom teacher answers HA / YO‘Q under the message.
  registerTeacherZone(kit);

  // ---------------- Timetable ----------------
  bot.hears(T.tToday, async (ctx) => {
    const wd = schoolWeekday();
    if (wd === 7) return void (await ctx.reply('Bugun yakshanba — darslar yo‘q.'));
    const t = await teacherTimetable(me(ctx).id);
    await ctx.reply(
      renderDay(
        t.days.find((d) => d.weekday === wd),
        `${WEEKDAYS_UZ[wd]} — darslaringiz`,
        'teacher',
      ),
      { parse_mode: 'HTML' },
    );
  });

  bot.hears(T.week, async (ctx) => {
    const t = await teacherTimetable(me(ctx).id);
    const filled = t.days.filter((d) => d.lessons.length);
    const kb = new InlineKeyboard();
    filled.forEach((d, i) => {
      kb.text(d.name, `twd:${d.weekday}`);
      if (i % 3 === 2) kb.row();
    });
    if (filled.length) kb.row().text('📄 PDF', 'tt:me');
    await ctx.reply(`🗓 <b>Dars jadvalingiz</b>\n\n${renderWeek(t.days, 'teacher')}`, { parse_mode: 'HTML', reply_markup: filled.length ? kb : undefined });
  });

  bot.callbackQuery(/^twd:([1-6])$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const wd = Number(ctx.match[1]);
    const t = await teacherTimetable(me(ctx).id);
    await ctx.reply(
      renderDay(
        t.days.find((d) => d.weekday === wd),
        `${WEEKDAYS_UZ[wd]} — darslaringiz`,
        'teacher',
      ),
      { parse_mode: 'HTML' },
    );
  });

  bot.callbackQuery('tt:me', async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'PDF tayyorlanmoqda…' });
    const t = await teacherTimetable(me(ctx).id);
    await sendBuffer(ctx.api, chatOf(ctx), await timetablePdf(t), pdfName('dars-jadvali', t.title), { caption: '🗓 Dars jadvalingiz' });
  });

  // ---------------- Homework (with a curriculum topic) ----------------
  bot.hears(T.tGiveHw, (ctx) => pickAssignment(ctx, 'hwa', '📝 Qaysi sinf va fanga vazifa berasiz?'));

  async function topicPicker(ctx: BotContext, flow: HwFlow, page: number) {
    const a = await myAssignment(ctx, flow.assignmentId);
    const topics = await listTopics(me(ctx), { subjectId: a.subjectId, gradeLevel: await gradeOf(a.classId) });
    return pagedKeyboard(
      topics,
      page,
      8,
      (t) => [label(`${t.position}. ${t.title}`), `hwt:${cid(t.id)}`],
      (p) => `hwp:${p}`,
    )
      .row()
      .text('➖ Mavzusiz', 'hwt:-');
  }

  bot.callbackQuery(new RegExp(`^hwa:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const a = await myAssignment(ctx, idFrom(ctx.match[1]));
    const grade = await gradeOf(a.classId);
    const topics = await listTopics(me(ctx), { subjectId: a.subjectId, gradeLevel: grade });
    if (topics.length === 0) {
      setFlow('teacher', chatOf(ctx), { kind: 'hw', step: 'title', assignmentId: a.id, topicId: null });
      return void (await ctx.reply(
        `<b>${esc(cls(a))} — ${esc(a.subjectName)}</b>\n(${grade}-sinf uchun «${esc(a.subjectName)}» mavzulari hali kiritilmagan — vazifa mavzusiz saqlanadi.)\n\nVazifa sarlavhasini yozing:`,
        {
          parse_mode: 'HTML',
          reply_markup: cancelKeyboard(),
        },
      ));
    }
    const flow: HwFlow = { kind: 'hw', step: 'topic', assignmentId: a.id };
    setFlow('teacher', chatOf(ctx), flow);
    await ctx.reply(`<b>${esc(cls(a))} — ${esc(a.subjectName)}</b>`, { parse_mode: 'HTML', reply_markup: cancelKeyboard() });
    await ctx.reply('📚 Vazifa qaysi mavzu bo‘yicha? Mavzuning PDF materiallari vazifa bilan birga ko‘rsatiladi.', { reply_markup: await topicPicker(ctx, flow, 0) });
  });

  bot.callbackQuery(/^hwp:(\d{1,3})$/, async (ctx) => {
    const flow = flowOf(ctx);
    if (flow?.kind !== 'hw' || flow.step !== 'topic') return void (await ctx.answerCallbackQuery({ text: 'Sessiya tugagan. Qaytadan boshlang.' }));
    await ctx.answerCallbackQuery();
    await ctx.editMessageReplyMarkup({ reply_markup: await topicPicker(ctx, flow, Number(ctx.match[1])) });
  });

  bot.callbackQuery(new RegExp(`^hwt:(${CID}|-)$`), async (ctx) => {
    const flow = flowOf(ctx);
    if (flow?.kind !== 'hw' || flow.step !== 'topic') return void (await ctx.answerCallbackQuery({ text: 'Sessiya tugagan. Qaytadan boshlang.' }));
    await ctx.answerCallbackQuery();
    const topicId = ctx.match[1] === '-' ? null : idFrom(ctx.match[1]);
    const topic = topicId ? await getTopic(me(ctx), topicId) : null;
    setFlow('teacher', chatOf(ctx), { ...flow, step: 'title', topicId });
    await ctx.editMessageText(topic ? `📚 Mavzu: ${topic.topic.position}. ${topic.topic.title}` : '📚 Mavzusiz').catch(() => undefined);
    await ctx.reply('Vazifa sarlavhasini yozing:');
  });

  bot.callbackQuery(/^hwd:(1|2|7)$/, async (ctx) => {
    const flow = flowOf(ctx);
    if (flow?.kind !== 'hw' || flow.step !== 'due') return void (await ctx.answerCallbackQuery({ text: 'Sessiya tugagan. Qaytadan boshlang.' }));
    await ctx.answerCallbackQuery();
    const dueDate = addDays(schoolToday(), Number(ctx.match[1]));
    setFlow('teacher', chatOf(ctx), { ...flow, step: 'desc', dueDate });
    await ctx.editMessageText(`🗓 Muddat: ${fmtDate(dueDate)}`).catch(() => undefined);
    await ctx.reply('Vazifa tavsifini yozing (nima qilish kerak):', { reply_markup: new InlineKeyboard().text('Tavsifsiz saqlash', 'hwn') });
  });

  async function finishHomework(ctx: BotContext, flow: HwFlow, description: string) {
    const hw = await records.createHomework(me(ctx), { assignmentId: flow.assignmentId, title: flow.title!, dueDate: flow.dueDate!, description, topicId: flow.topicId ?? null });
    clearFlow('teacher', chatOf(ctx));
    await ctx.reply(`✅ Vazifa saqlandi va o‘quvchilar hamda ota-onalarga yuborildi.\n«${esc(hw.title)}», muddat: ${fmtDate(hw.dueDate)}\nJavoblar «${T.tReview}» bo‘limiga keladi.`, {
      parse_mode: 'HTML',
      reply_markup: menu('teacher'),
    });
  }

  bot.callbackQuery('hwn', async (ctx) => {
    const flow = flowOf(ctx);
    if (flow?.kind !== 'hw' || flow.step !== 'desc') return void (await ctx.answerCallbackQuery({ text: 'Sessiya tugagan. Qaytadan boshlang.' }));
    await ctx.answerCallbackQuery();
    await ctx.editMessageReplyMarkup().catch(() => undefined);
    await finishHomework(ctx, flow, '');
  });

  // ---------------- Review of answers ----------------
  bot.hears(T.tReview, async (ctx) => {
    const pending = await pendingReviewFor(me(ctx).id);
    const kb = new InlineKeyboard();
    for (const p of pending.slice(0, 15)) kb.text(label(`📥 ${p.className} · ${p.subjectName}: ${p.title} (${p.waiting})`), `rv:h:${cid(p.homeworkId)}:0`).row();
    kb.text('📚 Barcha vazifalarim', 'rv:all:0');
    const total = pending.reduce((s, p) => s + Number(p.waiting), 0);
    await ctx.reply(pending.length ? `📥 <b>Tekshirilmagan javoblar: ${total} ta</b>\nVazifani tanlang:` : 'Tekshirilmagan javoblar yo‘q. ✅', { parse_mode: 'HTML', reply_markup: kb });
  });

  bot.callbackQuery(/^rv:all:(\d{1,3})$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const page = Number(ctx.match[1]);
    const items = await records.homeworkForTeacher(me(ctx).id);
    if (items.length === 0) return void (await ctx.reply('Siz hali vazifa bermagansiz.'));
    const kb = pagedKeyboard(
      items,
      page,
      8,
      (h) => [label(`${h.className} · ${h.subjectName}: ${h.title} (${fmtDate(h.dueDate).slice(0, 5)})`), `rv:h:${cid(h.id)}:0`],
      (p) => `rv:all:${p}`,
    );
    if (page > 0 || ctx.callbackQuery.message?.text?.startsWith('📚 Vazifalaringiz')) await ctx.editMessageText(`📚 Vazifalaringiz (${items.length})`, { reply_markup: kb });
    else await ctx.reply(`📚 Vazifalaringiz (${items.length})`, { reply_markup: kb });
  });

  bot.callbackQuery(new RegExp(`^rv:h:(${CID}):(\\d{1,2})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const hwId = idFrom(ctx.match[1]);
    const page = Number(ctx.match[2]);
    const { homework: hw, items, summary } = await submissionsForHomework(me(ctx), hwId);
    const submitted = items.filter((i) => i.submission);
    const lines = items.map((i) =>
      i.submission
        ? `${SUBMISSION_ICON[i.submission.status]} ${esc(i.student.fullName)}${i.submission.isLate ? ' <i>(kech)</i>' : ''}${i.submission.gradeValue ? ` — <b>${i.submission.gradeValue}</b>` : ''}`
        : `⏳ ${esc(i.student.fullName)}`,
    );
    const text = clip(
      `📝 <b>${esc(cls(hw))} · ${esc(hw.subjectName)}: ${esc(hw.title)}</b>\nMuddat: ${fmtDate(hw.dueDate)}\nTopshirdi: ${submitted.length}/${summary.students} · tekshirildi: ${summary.reviewed} · qaytarildi: ${summary.returned}\n\n${lines.join('\n') || 'Sinfda o‘quvchilar yo‘q.'}`,
    );
    const kb = pagedKeyboard(
      submitted,
      page,
      10,
      (i) => [label(`${SUBMISSION_ICON[i.submission!.status]} ${i.student.fullName}`), `rv:s:${cid(i.submission!.id)}`],
      (p) => `rv:h:${cid(hwId)}:${p}`,
    );
    const markup = submitted.length ? kb : undefined;
    if (page > 0) await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: markup });
    else await ctx.reply(text, { parse_mode: 'HTML', reply_markup: markup });
  });

  async function showSubmission(ctx: BotContext, submissionId: string) {
    const sub = await getSubmission(me(ctx), submissionId);
    const hw = sub.homework;
    const lines = [
      `📥 <b>${esc(sub.studentName)}</b> — ${esc(hw.className)}`,
      `${esc(hw.subjectName)}: ${esc(hw.title)}`,
      `Topshirildi: ${fmtDateTime(sub.submittedAt)}${sub.isLate ? ' — <b>muddatidan keyin</b>' : ''}${sub.version > 1 ? ` (${sub.version}-urinish)` : ''}`,
      `Holat: ${SUBMISSION_ICON[sub.status]} ${SUBMISSION_UZ[sub.status]}${sub.gradeValue ? ` · baho: <b>${sub.gradeValue}</b>` : ''}`,
    ];
    if (sub.text) lines.push('', esc(sub.text.length > 2500 ? `${sub.text.slice(0, 2500)}…` : sub.text));
    if (sub.files.length) lines.push('', `📎 Fayllar: ${sub.files.length} ta`);
    if (sub.feedback) lines.push('', `💬 Izohingiz: ${esc(sub.feedback)}`);
    const kb = new InlineKeyboard();
    if (sub.files.length) kb.text(`📂 Fayllar (${sub.files.length})`, `sf:${cid(sub.id)}`).row();
    kb.text(sub.status === 'reviewed' ? '✏️ Bahoni o‘zgartirish' : '✅ Baholash', `rv:a:${cid(sub.id)}`);
    if (sub.status !== 'returned') kb.text('↩️ Qaytarish', `rv:r:${cid(sub.id)}`);
    kb.row().text('⬅️ Ro‘yxatga', `rv:h:${cid(hw.id)}:0`);
    await ctx.reply(clip(lines.join('\n')), { parse_mode: 'HTML', reply_markup: kb });
  }

  bot.callbackQuery(new RegExp(`^rv:s:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    await showSubmission(ctx, idFrom(ctx.match[1]));
  });

  bot.callbackQuery(new RegExp(`^rv:a:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const sub = await getSubmission(me(ctx), idFrom(ctx.match[1]));
    const c = cid(sub.id);
    const kb = new InlineKeyboard().text('5', `rv:v:${c}:5`).text('4', `rv:v:${c}:4`).text('3', `rv:v:${c}:3`).text('2', `rv:v:${c}:2`).row().text('Bahosiz (faqat izoh)', `rv:v:${c}:0`);
    await ctx.reply(`${esc(sub.studentName)} javobiga baho:`, { parse_mode: 'HTML', reply_markup: kb });
  });

  bot.callbackQuery(new RegExp(`^rv:v:(${CID}):([0-5])$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const sub = await getSubmission(me(ctx), idFrom(ctx.match[1]));
    const value = Number(ctx.match[2]) || null;
    setFlow('teacher', chatOf(ctx), { kind: 'review', submissionId: sub.id, action: 'review', value });
    await ctx.editMessageText(`${sub.studentName}: ${value ? `baho ${value}` : 'bahosiz'}`).catch(() => undefined);
    await ctx.reply('💬 Izoh yozing (o‘quvchi va ota-onasiga ko‘rinadi) yoki «Izohsiz saqlash» ni bosing:', { reply_markup: new InlineKeyboard().text('Izohsiz saqlash', 'rv:nf') });
  });

  bot.callbackQuery(new RegExp(`^rv:r:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const sub = await getSubmission(me(ctx), idFrom(ctx.match[1]));
    setFlow('teacher', chatOf(ctx), { kind: 'review', submissionId: sub.id, action: 'return', value: null });
    await ctx.reply(`↩️ ${esc(sub.studentName)} javobini qaytarish sababini yozing (o‘quvchiga ko‘rinadi):`, { parse_mode: 'HTML', reply_markup: cancelKeyboard() });
  });

  async function finishReview(ctx: BotContext, flow: Extract<Flow, { kind: 'review' }>, feedback: string | null) {
    const sub = await reviewSubmission(me(ctx), flow.submissionId, { action: flow.action, value: flow.value, feedback });
    clearFlow('teacher', chatOf(ctx));
    const kb = new InlineKeyboard().text('⬅️ Vazifa javoblari', `rv:h:${cid(sub.homework.id)}:0`);
    await ctx.reply(
      flow.action === 'return'
        ? `↩️ ${esc(sub.studentName)} javobi qayta ishlashga qaytarildi. O‘quvchi va ota-onasiga xabar yuborildi.`
        : `✅ ${esc(sub.studentName)} javobi tekshirildi${sub.gradeValue ? `, baho: <b>${sub.gradeValue}</b>` : ''}. O‘quvchi va ota-onasiga xabar yuborildi.`,
      { parse_mode: 'HTML', reply_markup: kb },
    );
    await ctx.reply('Asosiy menyu:', { reply_markup: menu('teacher') });
  }

  bot.callbackQuery('rv:nf', async (ctx) => {
    const flow = flowOf(ctx);
    if (flow?.kind !== 'review' || flow.action !== 'review') return void (await ctx.answerCallbackQuery({ text: 'Sessiya tugagan. Qaytadan boshlang.' }));
    await ctx.answerCallbackQuery();
    await ctx.editMessageReplyMarkup().catch(() => undefined);
    await finishReview(ctx, flow, null);
  });

  // ---------------- Attendance ----------------
  bot.hears(T.tAtt, (ctx) => pickAssignment(ctx, 'ata', '✅ Qaysi dars uchun bugungi davomat?'));
  bot.callbackQuery(new RegExp(`^ata:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const a = await myAssignment(ctx, idFrom(ctx.match[1]));
    const students = await assignmentStudents(a);
    if (students.length === 0) return void (await ctx.reply('Bu sinfda o‘quvchilar yo‘q.'));
    const today = schoolToday();
    const prev = new Map((await records.attendanceForAssignment(me(ctx), a.id, today)).map((e) => [e.studentId, e.status]));
    const flow: Flow = { kind: 'att', assignmentId: a.id, students: students.map((s) => ({ id: s.id, name: s.fullName, status: prev.get(s.id) ?? 'present' })) };
    setFlow('teacher', chatOf(ctx), flow);
    await ctx.reply(`<b>${esc(cls(a))} — ${esc(a.subjectName)}</b>, ${fmtDate(today)}\nO‘quvchini bosib holatini o‘zgartiring (✅ → ❌ → ⏰ → 📄), so‘ng «Saqlash».`, {
      parse_mode: 'HTML',
      reply_markup: attendanceKeyboard(flow.students),
    });
  });

  bot.callbackQuery(/^at:t:(\d{1,3})$/, async (ctx) => {
    const flow = flowOf(ctx);
    if (flow?.kind !== 'att') return void (await ctx.answerCallbackQuery({ text: 'Sessiya tugagan. Qaytadan boshlang.' }));
    const s = flow.students[Number(ctx.match[1])];
    if (!s) return void (await ctx.answerCallbackQuery());
    s.status = NEXT_STATUS[s.status];
    setFlow('teacher', chatOf(ctx), flow);
    await ctx.answerCallbackQuery({ text: `${s.name}: ${STATUS_UZ[s.status]}` });
    await ctx.editMessageReplyMarkup({ reply_markup: attendanceKeyboard(flow.students) });
  });

  bot.callbackQuery('at:save', async (ctx) => {
    const flow = flowOf(ctx);
    if (flow?.kind !== 'att') return void (await ctx.answerCallbackQuery({ text: 'Sessiya tugagan. Qaytadan boshlang.' }));
    const today = schoolToday();
    await records.recordAttendance(me(ctx), { assignmentId: flow.assignmentId, date: today, entries: flow.students.map((s) => ({ studentId: s.id, status: s.status })) });
    clearFlow('teacher', chatOf(ctx));
    await ctx.answerCallbackQuery({ text: 'Saqlandi' });
    const c: Record<AttendanceStatus, number> = { present: 0, absent: 0, late: 0, excused: 0, left_early: 0 };
    for (const s of flow.students) c[s.status]++;
    await ctx.editMessageText(`✅ Davomat saqlandi (${fmtDate(today)})\nKeldi: ${c.present}, kelmadi: ${c.absent}, kechikdi: ${c.late}, erta ketdi: ${c.left_early}, sababli: ${c.excused}`);
  });

  bot.callbackQuery('at:x', async (ctx) => {
    clearFlow('teacher', chatOf(ctx));
    await ctx.answerCallbackQuery();
    await ctx.editMessageText('Davomat bekor qilindi.');
  });

  // ---------------- Grades ----------------
  bot.hears(T.tGrade, (ctx) => pickAssignment(ctx, 'gra', '⭐ Qaysi sinf va fan bo‘yicha baho qo‘yasiz?'));
  bot.callbackQuery(new RegExp(`^gra:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const a = await myAssignment(ctx, idFrom(ctx.match[1]));
    const students = (await assignmentStudents(a)).map((s) => ({ id: s.id, name: s.fullName }));
    if (students.length === 0) return void (await ctx.reply('Bu sinfda o‘quvchilar yo‘q.'));
    setFlow('teacher', chatOf(ctx), { kind: 'grade', assignmentId: a.id, students });
    await ctx.reply(`<b>${esc(cls(a))} — ${esc(a.subjectName)}</b>, ${fmtDate(schoolToday())}\nO‘quvchini tanlang:`, { parse_mode: 'HTML', reply_markup: studentPicker(students) });
  });

  bot.callbackQuery(/^gr:s:(\d{1,3})$/, async (ctx) => {
    const flow = flowOf(ctx);
    if (flow?.kind !== 'grade') return void (await ctx.answerCallbackQuery({ text: 'Sessiya tugagan.' }));
    const idx = Number(ctx.match[1]);
    const s = flow.students[idx];
    if (!s) return void (await ctx.answerCallbackQuery());
    setFlow('teacher', chatOf(ctx), { ...flow, studentIdx: idx });
    await ctx.answerCallbackQuery();
    const kb = new InlineKeyboard().text('5', 'gr:v:5').text('4', 'gr:v:4').text('3', 'gr:v:3').text('2', 'gr:v:2').text('1', 'gr:v:1').row().text('⬅️ Orqaga', 'gr:back');
    await ctx.editMessageText(`${s.name} uchun baho:`, { reply_markup: kb });
  });

  bot.callbackQuery(/^gr:v:([1-5])$/, async (ctx) => {
    const flow = flowOf(ctx);
    if (flow?.kind !== 'grade' || flow.studentIdx === undefined) return void (await ctx.answerCallbackQuery({ text: 'Sessiya tugagan.' }));
    const s = flow.students[flow.studentIdx]!;
    const value = Number(ctx.match[1]);
    await records.addGrades(me(ctx), { assignmentId: flow.assignmentId, gradedOn: schoolToday(), entries: [{ studentId: s.id, value }] });
    setFlow('teacher', chatOf(ctx), { ...flow, studentIdx: undefined });
    await ctx.answerCallbackQuery({ text: `${s.name}: ${value} saqlandi` });
    await ctx.editMessageText(`✅ ${s.name}: ${value}\nKeyingi o‘quvchini tanlang:`, { reply_markup: studentPicker(flow.students) });
  });

  bot.callbackQuery('gr:back', async (ctx) => {
    const flow = flowOf(ctx);
    await ctx.answerCallbackQuery();
    if (flow?.kind !== 'grade') return;
    await ctx.editMessageText('O‘quvchini tanlang:', { reply_markup: studentPicker(flow.students) });
  });

  bot.callbackQuery('gr:done', async (ctx) => {
    clearFlow('teacher', chatOf(ctx));
    await ctx.answerCallbackQuery();
    await ctx.editMessageText('Baho qo‘yish yakunlandi.');
  });

  // ---------------- Topics and PDF materials ----------------
  bot.hears(T.topics, (ctx) => sendTopicScopes(ctx));

  bot.callbackQuery(new RegExp(`^ta:(${CID}):(\\d{1,2})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const scope = { subjectId: idFrom(ctx.match[1]), gradeLevel: Number(ctx.match[2]) };
    if (!(await canEditTopicScope(me(ctx), scope))) throw forbidden('Faqat shu fanni shu sinflarda o‘qitadigan o‘qituvchi mavzu qo‘sha oladi');
    setFlow('teacher', chatOf(ctx), { kind: 'topic_add', ...scope });
    await ctx.reply('➕ Yangi mavzu nomini yozing (tartib raqami avtomatik beriladi):', { reply_markup: cancelKeyboard() });
  });

  bot.callbackQuery(new RegExp(`^tu:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const t = await getTopic(me(ctx), idFrom(ctx.match[1]));
    if (!t.canEdit) throw forbidden('Bu mavzuga material qo‘sha olmaysiz');
    setFlow('teacher', chatOf(ctx), { kind: 'material_add', topicId: t.topic.id });
    await ctx.reply(`📎 «${esc(t.topic.title)}» mavzusiga PDF fayl yuboring.\nFaylga izoh (caption) yozsangiz, u material nomi bo‘ladi. Bir nechta faylni ketma-ket yuborishingiz mumkin.`, {
      parse_mode: 'HTML',
      reply_markup: cancelKeyboard(),
    });
  });

  bot.on(['message:document', 'message:photo'], async (ctx, next) => {
    const flow = flowOf(ctx);
    if (flow?.kind !== 'material_add') return next();
    const incoming = incomingFile(ctx)!;
    const isPdf = !incoming.isPhoto && (ctx.message.document?.mime_type === 'application/pdf' || /\.pdf$/i.test(incoming.name));
    if (!isPdf) return void (await ctx.reply('Material faqat PDF ko‘rinishida qabul qilinadi. Rasm yoki boshqa faylni PDF ga aylantirib yuboring.'));
    await ctx.api.sendChatAction(chatOf(ctx), 'upload_document').catch(() => undefined);
    const upload = await kit.download(ctx, incoming);
    const m = await addMaterial(me(ctx), flow.topicId, upload, ctx.message.caption?.trim() || undefined);
    await ctx.reply(`✅ Material qo‘shildi: <b>${esc(m.title)}</b>${m.file.pageCount ? ` (${m.file.pageCount} bet)` : ''}\nO‘quvchilarga xabar yuborildi. Yana PDF yuborishingiz mumkin.`, {
      parse_mode: 'HTML',
      reply_markup: new InlineKeyboard().text('✅ Tugatish', 'mu:done'),
    });
  });

  bot.callbackQuery('mu:done', async (ctx) => {
    await ctx.answerCallbackQuery();
    const flow = flowOf(ctx);
    clearFlow('teacher', chatOf(ctx));
    await ctx.editMessageReplyMarkup().catch(() => undefined);
    await ctx.reply('Tayyor.', { reply_markup: menu('teacher') });
    if (flow?.kind === 'material_add') await sendTopicDetail(ctx, flow.topicId);
  });

  bot.callbackQuery(new RegExp(`^md:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply('Material o‘chirilsinmi? O‘quvchilar uni endi ko‘ra olmaydi.', {
      reply_markup: new InlineKeyboard().text('🗑 Ha, o‘chirish', `mdy:${ctx.match[1]}`).text('Yo‘q', 'dismiss'),
    });
  });

  bot.callbackQuery(new RegExp(`^mdy:(${CID})$`), async (ctx) => {
    await deleteMaterial(me(ctx), idFrom(ctx.match[1]));
    await ctx.answerCallbackQuery({ text: 'O‘chirildi' });
    await ctx.editMessageText('🗑 Material o‘chirildi.').catch(() => undefined);
  });

  // ---------------- Reports ----------------
  bot.hears(T.tReport, async (ctx) => {
    const items = await listAssignments({ teacherId: me(ctx).id });
    const homeroom = await db
      .select({ id: classes.id, name: classes.name })
      .from(classes)
      .where(eq(classes.homeroomTeacherId, me(ctx).id));
    if (items.length === 0 && homeroom.length === 0) return void (await ctx.reply('Sizga hali sinf/fan biriktirilmagan.'));
    const kb = new InlineKeyboard();
    for (const a of items) kb.text(label(`${cls(a)} — ${a.subjectName}`), `rpa:${cid(a.id)}`).row();
    for (const c of homeroom) kb.text(label(`🏫 ${c.name} — sinf rahbari hisoboti`), `rpc:${cid(c.id)}`).row();
    await ctx.reply('📊 Qaysi hisobot? (o‘quv yili boshidan bugungacha)', { reply_markup: kb });
  });

  bot.callbackQuery(new RegExp(`^rpa:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'Hisobot tayyorlanmoqda…' });
    const r = await assignmentReport(me(ctx), idFrom(ctx.match[1]));
    await ctx.reply(renderAssignmentReport(r), { parse_mode: 'HTML' });
    await sendBuffer(ctx.api, chatOf(ctx), await assignmentReportPdf(r), pdfName('hisobot', `${r.assignment.className}-${r.assignment.subjectName}`), { caption: '📄 PDF hisobot' });
  });

  bot.callbackQuery(new RegExp(`^rpc:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'Hisobot tayyorlanmoqda…' });
    const r = await classReport(me(ctx), idFrom(ctx.match[1]));
    await ctx.reply(renderClassReport(r), { parse_mode: 'HTML' });
    await sendBuffer(ctx.api, chatOf(ctx), await classReportPdf(r), pdfName('sinf-hisoboti', r.class.name), { caption: '📄 PDF hisobot' });
  });

  bot.hears(T.certs, (ctx) => sendCertificates(ctx, me(ctx).id, { canAdd: true }));

  // ---------------- Text steps ----------------
  bot.on('message:text', async (ctx, next) => {
    const flow = flowOf(ctx);
    if (!flow) return next();
    const text = ctx.message.text.trim();

    if (flow.kind === 'hw') {
      if (flow.step === 'topic') return void (await ctx.reply('Mavzuni yuqoridagi tugmalar orqali tanlang (yoki «➖ Mavzusiz»).'));
      if (flow.step === 'title') {
        if (text.length < 2 || text.length > 160) return void (await ctx.reply('Sarlavha 2–160 belgi bo‘lsin.'));
        setFlow('teacher', chatOf(ctx), { ...flow, step: 'due', title: text });
        return void (await ctx.reply('🗓 Topshirish muddati: tugmani bosing yoki sanani KK.OO.YYYY ko‘rinishida yozing.', { reply_markup: dueKeyboard() }));
      }
      if (flow.step === 'due') {
        const iso = parseDateInput(text);
        if (!iso) return void (await ctx.reply('Sanani KK.OO.YYYY ko‘rinishida yozing (masalan, 25.10.2026).'));
        if (iso < schoolToday()) return void (await ctx.reply('Muddat o‘tgan sana bo‘lishi mumkin emas.'));
        setFlow('teacher', chatOf(ctx), { ...flow, step: 'desc', dueDate: iso });
        return void (await ctx.reply('Vazifa tavsifini yozing (nima qilish kerak):', { reply_markup: new InlineKeyboard().text('Tavsifsiz saqlash', 'hwn') }));
      }
      if (text.length > 4000) return void (await ctx.reply('Tavsif 4000 belgidan oshmasin.'));
      return finishHomework(ctx, flow, text === '-' ? '' : text);
    }

    if (flow.kind === 'review') {
      if (text.length > 2000) return void (await ctx.reply('Izoh 2000 belgidan oshmasin.'));
      if (flow.action === 'return' && text.length < 3) return void (await ctx.reply('Qaytarish sababini yozing (kamida 3 belgi).'));
      return finishReview(ctx, flow, text === '-' ? null : text);
    }

    if (flow.kind === 'topic_add') {
      if (text.length < 2 || text.length > 200) return void (await ctx.reply('Mavzu nomi 2–200 belgi bo‘lsin.'));
      const t = await createTopic(me(ctx), { subjectId: flow.subjectId, gradeLevel: flow.gradeLevel }, { title: text });
      clearFlow('teacher', chatOf(ctx));
      await ctx.reply(`✅ Mavzu qo‘shildi: <b>${t.position}. ${esc(t.title)}</b>`, { parse_mode: 'HTML', reply_markup: menu('teacher') });
      return void (await ctx.reply('Mavzuga PDF material qo‘shasizmi?', {
        reply_markup: new InlineKeyboard().text('📎 PDF qo‘shish', `tu:${cid(t.id)}`).text('📚 Mavzuni ochish', `tp:o:${cid(t.id)}`),
      }));
    }

    if (flow.kind === 'material_add') return void (await ctx.reply('PDF faylni yuboring yoki «✖️ Bekor qilish» ni bosing.'));
    if (flow.kind === 'att' || flow.kind === 'grade') return next();
    return next();
  });

  // Unknown or unsupported uploads outside a flow.
  bot.on('message:document', async (ctx, next) => {
    if (flowOf(ctx)) return next();
    if (/\.pdf$/i.test(ctx.message.document.file_name ?? '')) {
      return void (await ctx.reply(`PDF material yuklash uchun «${T.topics}» → fan → mavzu → «📎 PDF qo‘shish» ni tanlang.`, { reply_markup: menu('teacher') }));
    }
    return next();
  });

  registerShared(kit);
}
