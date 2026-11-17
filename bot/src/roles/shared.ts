/**
 * Screens used by several role bots: timetables by weekday, homework with submission status,
 * topics and PDF materials, certificates, the student report and PDFs. Every callback re-checks
 * authorization through the services — callback data is user-controlled.
 */
import { InlineKeyboard } from 'grammy';
import { eq } from 'drizzle-orm';
import { db } from '@m28/core/db/index.js';
import { files, users } from '@m28/core/db/schema.js';
import { badRequest, notFound } from '@m28/core/lib/errors.js';
import { safeFileName } from '@m28/core/lib/text.js';
import { schoolWeekday, WEEKDAYS_UZ } from '@m28/core/lib/time.js';
import { assertCanViewStudent } from '@m28/core/services/access.js';
import { deleteCertificate, getCertificate, listCertificates, uploadCertificate } from '@m28/core/services/certificates.js';
import { readableFile } from '@m28/core/services/file-access.js';
import { studentReport } from '@m28/core/services/reports.js';
import { studentReportPdf, timetablePdf } from '@m28/core/services/pdf.js';
import { getSubmission, homeworkWithStatus, submissionFor } from '@m28/core/services/submissions.js';
import { assertCanViewClassTimetable, classTimetable, type TimetableDay } from '@m28/core/services/timetable.js';
import { canEditTopicScope, getTopic, listTopics, topicScopesFor } from '@m28/core/services/topics.js';
import type { BotContext, BotKit, Me } from '../handlers.js';
import { incomingFile, sendBuffer, sendStoredFile } from '../files.js';
import { clearFlow, getFlow, setFlow } from '../flow.js';
import { clip, esc } from '../format.js';
import { renderCertificates, renderDay, renderHomeworkDetail, renderHomeworkList, renderStudentReport, renderWeek } from '../render.js';
import { cancelKeyboard, CERT_ICON, CID, cid, fmtDate, label, menu, pagedKeyboard, SUBMISSION_ICON, uid } from '../ui.js';

export const me = (ctx: BotContext): Me => ctx.account!;
export const chatOf = (ctx: BotContext) => ctx.chat!.id;

/** Throws a user-facing error for malformed compact ids in callbacks. */
export function idFrom(compact: string | undefined): string {
  const id = compact ? uid(compact) : null;
  if (!id) throw badRequest('Tugma eskirgan. /menu yuboring.');
  return id;
}

/** Download name for a generated PDF, e.g. "hisobot-Aliyev-Vali.pdf". */
export const pdfName = (prefix: string, name: string) => safeFileName(`${prefix}-${name}`.replace(/\s+/g, '-'), 'pdf');

/** Accepted upload names (photos arrive without a name and are always JPEG). */
export const PDF_OR_IMAGE = /\.(pdf|jpe?g|png|webp)$/i;

// ---------------- Timetable ----------------

export async function studentClassId(studentId: string) {
  const p = await db.query.studentProfiles.findFirst({ where: (t, { eq: e }) => e(t.userId, studentId) });
  return p?.classId ?? null;
}

/** Weekday buttons (days that have lessons) and the PDF of a class timetable. */
export function classWeekKeyboard(classId: string, days: TimetableDay[]): InlineKeyboard | undefined {
  const filled = days.filter((d) => d.lessons.length);
  if (filled.length === 0) return undefined;
  const kb = new InlineKeyboard();
  filled.forEach((d, i) => {
    kb.text(d.name, `tcd:${cid(classId)}:${d.weekday}`);
    if (i % 3 === 2) kb.row();
  });
  return kb.row().text('📄 PDF', `tt:c:${cid(classId)}`);
}

/** Today's lessons of a class; with `studentId` only the whole class's and that student's group's. */
export async function sendToday(ctx: BotContext, classId: string | null, who?: string, studentId?: string) {
  const wd = schoolWeekday();
  if (wd === 7) return void (await ctx.reply('Bugun yakshanba — darslar yo‘q.'));
  if (!classId) return void (await ctx.reply('Sinf biriktirilmagan. Ma’muriyatga murojaat qiling.'));
  const t = await classTimetable(classId, { studentId });
  await ctx.reply(
    renderDay(
      t.days.find((d) => d.weekday === wd),
      `${who ? `${who}: ` : ''}${WEEKDAYS_UZ[wd]} — bugungi darslar`,
      'class',
    ),
    { parse_mode: 'HTML' },
  );
}

export async function sendWeek(ctx: BotContext, classId: string | null, studentId?: string) {
  if (!classId) return void (await ctx.reply('Sinf biriktirilmagan. Ma’muriyatga murojaat qiling.'));
  await assertCanViewClassTimetable(me(ctx), classId);
  const t = await classTimetable(classId, { studentId });
  const kb = classWeekKeyboard(classId, t.days);
  await ctx.reply(
    `🗓 <b>${esc(t.class.name)} — dars jadvali</b>${t.class.shift === 2 ? ' (2-smena)' : ''}\n\n${renderWeek(t.days, 'class')}${kb ? '\n\nKun bo‘yicha batafsil (o‘qituvchi va xona bilan) — tugmani bosing.' : ''}`,
    {
      parse_mode: 'HTML',
      reply_markup: kb,
    },
  );
}

// ---------------- Homework ----------------

export async function sendHomeworkList(ctx: BotContext, studentId: string, opts: { who?: string; asParent?: boolean } = {}) {
  await assertCanViewStudent(me(ctx), studentId);
  const items = await homeworkWithStatus(studentId);
  const kb = new InlineKeyboard();
  for (const h of items.slice(-12)) {
    const icon = h.status ? SUBMISSION_ICON[h.status] : h.overdue ? '⚠️' : '⏳';
    kb.text(label(`${icon} ${h.subjectName}: ${h.title}`), opts.asParent ? `ph:o:${cid(studentId)}:${cid(h.id)}` : `hw:o:${cid(h.id)}`).row();
  }
  await ctx.reply(renderHomeworkList(items, opts.who), { parse_mode: 'HTML', reply_markup: items.length ? kb : undefined });
}

export async function sendHomeworkDetail(ctx: BotContext, studentId: string, homeworkId: string, asParent: boolean) {
  const viewer = me(ctx);
  const { homework, submission } = await submissionFor(viewer, homeworkId, studentId);
  const topic = homework.topicId ? await getTopic(viewer, homework.topicId).catch(() => null) : null;
  const materials = topic?.materials ?? [];
  const kb = new InlineKeyboard();
  if (!asParent && submission?.status !== 'reviewed') kb.text(submission ? '📤 Qayta topshirish' : '📤 Topshirish', `hw:s:${cid(homeworkId)}`).row();
  for (const m of materials.slice(0, 8)) kb.text(label(`📎 ${m.title}`), `mt:${cid(m.file.id)}`).row();
  if (submission?.files.length) kb.text(`📂 Yuborilgan fayllar (${submission.files.length})`, `sf:${cid(submission.id)}`).row();
  await ctx.reply(renderHomeworkDetail(homework, submission, materials.length), { parse_mode: 'HTML', reply_markup: kb.inline_keyboard.length ? kb : undefined });
}

// ---------------- Topics ----------------

export async function sendTopicScopes(ctx: BotContext, studentId?: string) {
  const scopes = await topicScopesFor(me(ctx), { studentId });
  if (scopes.length === 0) return void (await ctx.reply('Hozircha fanlar biriktirilmagan.'));
  const kb = new InlineKeyboard();
  scopes.forEach((s, i) => {
    kb.text(label(`${s.subjectName} · ${s.gradeLevel}-sinf`, 30), `tp:s:${cid(s.subjectId)}:${s.gradeLevel}:0`);
    if (i % 2 === 1) kb.row();
  });
  await ctx.reply('📚 Fanni tanlang:', { reply_markup: kb });
}

async function topicList(ctx: BotContext, subjectId: string, gradeLevel: number, page: number, edit: boolean) {
  const viewer = me(ctx);
  const items = await listTopics(viewer, { subjectId, gradeLevel });
  const canEdit = await canEditTopicScope(viewer, { subjectId, gradeLevel });
  const kb = pagedKeyboard(
    items,
    page,
    8,
    (t) => [label(`${t.position}. ${t.title}${t.materialsCount ? ` 📎${t.materialsCount}` : ''}`), `tp:o:${cid(t.id)}`],
    (p) => `tp:s:${cid(subjectId)}:${gradeLevel}:${p}`,
  );
  if (canEdit) kb.row().text('➕ Mavzu qo‘shish', `ta:${cid(subjectId)}:${gradeLevel}`);
  const subject = items[0]?.subjectName ?? (await db.query.subjects.findFirst({ where: (t, { eq: e }) => e(t.id, subjectId) }))?.name ?? '';
  const text = items.length
    ? `📚 <b>${esc(subject)} · ${gradeLevel}-sinf</b> — ${items.length} ta mavzu\nMavzuni bosing: materiallar (PDF) va vazifalar ochiladi.`
    : `📚 <b>${esc(subject)} · ${gradeLevel}-sinf</b>\nMavzular hali kiritilmagan.`;
  if (edit) await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb });
  else await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
}

export async function sendTopicDetail(ctx: BotContext, topicId: string) {
  const t = await getTopic(me(ctx), topicId);
  const kb = new InlineKeyboard();
  for (const m of t.materials.slice(0, 10)) {
    kb.text(label(`📎 ${m.title}`, 40), `mt:${cid(m.file.id)}`);
    if (t.canEdit) kb.text('🗑', `md:${cid(m.id)}`);
    kb.row();
  }
  if (t.canEdit) kb.text('📎 PDF qo‘shish', `tu:${cid(topicId)}`);
  const lines = [
    `📚 <b>${t.topic.position}. ${esc(t.topic.title)}</b>`,
    `${esc(t.topic.subjectName)} · ${t.topic.gradeLevel}-sinf${t.topic.quarter ? ` · ${t.topic.quarter}-chorak` : ''}${t.topic.hours ? ` · ${t.topic.hours} soat` : ''}`,
  ];
  if (t.topic.description) lines.push('', esc(t.topic.description));
  lines.push('', t.materials.length ? `Materiallar: ${t.materials.length} ta (bosing — PDF keladi)` : 'Materiallar hali yuklanmagan.');
  if (t.homework.length) lines.push('', '<b>Shu mavzu bo‘yicha vazifalar:</b>', ...t.homework.slice(0, 5).map((h) => `• ${esc(h.className)}: ${esc(h.title)} (${fmtDate(h.dueDate)})`));
  await ctx.reply(clip(lines.join('\n')), { parse_mode: 'HTML', reply_markup: kb.inline_keyboard.length ? kb : undefined });
}

// ---------------- Certificates ----------------

export async function sendCertificates(ctx: BotContext, ownerId: string, opts: { who?: string; canAdd: boolean }) {
  const items = await listCertificates(me(ctx), ownerId);
  const kb = new InlineKeyboard();
  for (const c of items.slice(0, 10)) kb.text(label(`${CERT_ICON[c.status]} ${c.title}`), `ct:o:${cid(c.id)}`).row();
  if (opts.canAdd) kb.text('➕ Sertifikat qo‘shish', `ct:a:${cid(ownerId)}`);
  await ctx.reply(renderCertificates(items, opts.who), { parse_mode: 'HTML', reply_markup: kb.inline_keyboard.length ? kb : undefined });
}

// ---------------- Report ----------------

export async function sendStudentReport(ctx: BotContext, studentId: string) {
  const r = await studentReport(me(ctx), studentId);
  await ctx.reply(renderStudentReport(r), { parse_mode: 'HTML' });
  await ctx.api.sendChatAction(chatOf(ctx), 'upload_document').catch(() => undefined);
  await sendBuffer(ctx.api, chatOf(ctx), await studentReportPdf(r), pdfName('hisobot', r.student.fullName), { caption: '📄 PDF hisobot' });
}

// ---------------- Handlers shared by all role bots ----------------

export function registerShared(kit: BotKit) {
  const { bot, role } = kit;

  // Class timetable: PDF and one weekday in detail.
  bot.callbackQuery(new RegExp(`^tt:c:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'PDF tayyorlanmoqda…' });
    const classId = idFrom(ctx.match[1]);
    await assertCanViewClassTimetable(me(ctx), classId);
    const t = await classTimetable(classId);
    await sendBuffer(ctx.api, chatOf(ctx), await timetablePdf(t), pdfName('dars-jadvali', t.class.name), { caption: `🗓 ${esc(t.class.name)} — dars jadvali` });
  });

  bot.callbackQuery(new RegExp(`^tcd:(${CID}):([1-6])$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const classId = idFrom(ctx.match[1]);
    await assertCanViewClassTimetable(me(ctx), classId);
    const t = await classTimetable(classId);
    const wd = Number(ctx.match[2]);
    await ctx.reply(
      renderDay(
        t.days.find((d) => d.weekday === wd),
        `${t.class.name} — ${WEEKDAYS_UZ[wd]}`,
        'class',
      ),
      { parse_mode: 'HTML' },
    );
  });

  bot.callbackQuery(new RegExp(`^tp:s:(${CID}):(\\d{1,2}):(\\d{1,3})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const page = Number(ctx.match[3]);
    await topicList(ctx, idFrom(ctx.match[1]), Number(ctx.match[2]), page, page > 0 || Boolean(ctx.callbackQuery.message?.text?.startsWith('📚 ') && ctx.callbackQuery.message.text.includes('mavzu')));
  });

  bot.callbackQuery(new RegExp(`^tp:o:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    await sendTopicDetail(ctx, idFrom(ctx.match[1]));
  });

  // A material or any other readable stored file → sent as a document (or photo).
  bot.callbackQuery(new RegExp(`^mt:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'Fayl yuborilmoqda…' });
    const file = await readableFile(me(ctx), idFrom(ctx.match[1]));
    await sendStoredFile(ctx.api, role, chatOf(ctx), file);
  });

  // Files of a submission (the student, linked parents, the teacher, admins).
  bot.callbackQuery(new RegExp(`^sf:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'Fayllar yuborilmoqda…' });
    const sub = await getSubmission(me(ctx), idFrom(ctx.match[1]));
    if (sub.files.length === 0) return void (await ctx.reply('Bu javobda fayl yo‘q.'));
    for (const f of sub.files) {
      const row = await db.query.files.findFirst({ where: eq(files.id, f.id) });
      if (row) await sendStoredFile(ctx.api, role, chatOf(ctx), row);
    }
  });

  bot.callbackQuery(new RegExp(`^ct:o:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const viewer = me(ctx);
    const c = await getCertificate(viewer, idFrom(ctx.match[1]));
    const row = await db.query.files.findFirst({ where: eq(files.id, c.file.id) });
    if (!row) throw notFound('Fayl topilmadi');
    const canDelete = viewer.role !== 'admin' && c.status !== 'verified' && (c.ownerId === viewer.id || c.uploadedBy === viewer.id);
    await sendStoredFile(ctx.api, role, chatOf(ctx), row, {
      caption: `${CERT_ICON[c.status]} <b>${esc(c.title)}</b>${c.issuer ? `\n${esc(c.issuer)}` : ''}\n${esc(c.ownerName)}${c.reviewNote ? `\nIzoh: ${esc(c.reviewNote)}` : ''}`,
      replyMarkup: canDelete ? new InlineKeyboard().text('🗑 O‘chirish', `ct:d:${cid(c.id)}`) : undefined,
    });
  });

  bot.callbackQuery(new RegExp(`^ct:d:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const c = await getCertificate(me(ctx), idFrom(ctx.match[1]));
    await ctx.reply(`«${esc(c.title)}» sertifikati o‘chirilsinmi?`, {
      parse_mode: 'HTML',
      reply_markup: new InlineKeyboard().text('🗑 Ha, o‘chirish', `ct:dy:${cid(c.id)}`).text('Yo‘q', 'dismiss'),
    });
  });

  bot.callbackQuery(new RegExp(`^ct:dy:(${CID})$`), async (ctx) => {
    await deleteCertificate(me(ctx), idFrom(ctx.match[1]));
    await ctx.answerCallbackQuery({ text: 'O‘chirildi' });
    await ctx.editMessageText('🗑 Sertifikat o‘chirildi.').catch(() => undefined);
  });

  bot.callbackQuery('dismiss', async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.deleteMessage().catch(() => undefined);
  });

  bot.callbackQuery(new RegExp(`^ct:a:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const ownerId = idFrom(ctx.match[1]);
    if (role === 'parent') await assertCanViewStudent(me(ctx), ownerId);
    else if (ownerId !== me(ctx).id) throw badRequest('Faqat o‘zingizning sertifikatingizni qo‘sha olasiz.');
    setFlow(role, chatOf(ctx), { kind: 'cert_add', step: 'file', ownerId });
    await ctx.reply('🏅 Sertifikat rasmini yoki PDF faylini yuboring:', { reply_markup: cancelKeyboard() });
  });

  // Certificate flow: file → title → issuer.
  bot.on(['message:document', 'message:photo'], async (ctx, next) => {
    const flow = getFlow(role, chatOf(ctx));
    if (flow?.kind !== 'cert_add' || flow.step !== 'file') return next();
    const incoming = incomingFile(ctx)!;
    if (!incoming.isPhoto && !PDF_OR_IMAGE.test(incoming.name)) return void (await ctx.reply('Faqat rasm (JPG, PNG, WEBP) yoki PDF yuboring.'));
    setFlow(role, chatOf(ctx), { ...flow, step: 'title', file: incoming });
    await ctx.reply('Sertifikat nomini yozing (masalan: «IELTS 7.0» yoki «Matematika olimpiadasi, 1-o‘rin»):');
  });

  bot.on('message:text', async (ctx, next) => {
    const flow = getFlow(role, chatOf(ctx));
    if (flow?.kind !== 'cert_add') return next();
    const text = ctx.message.text.trim();
    if (flow.step === 'file') return void (await ctx.reply('Avval sertifikat rasmini yoki PDF faylini yuboring (yoki «✖️ Bekor qilish»).'));
    if (flow.step === 'title') {
      if (text.length < 2 || text.length > 160) return void (await ctx.reply('Nomi 2–160 belgi bo‘lsin.'));
      setFlow(role, chatOf(ctx), { ...flow, step: 'issuer', title: text });
      return void (await ctx.reply('Kim tomonidan berilgan? (tashkilot nomi yoki «-»)'));
    }
    await ctx.api.sendChatAction(chatOf(ctx), 'upload_document').catch(() => undefined);
    const file = await kit.download(ctx, flow.file!);
    const cert = await uploadCertificate(me(ctx), { ownerId: flow.ownerId, title: flow.title!, issuer: text === '-' ? null : text.slice(0, 160), file });
    clearFlow(role, chatOf(ctx));
    await ctx.reply(`✅ Sertifikat yuklandi: <b>${esc(cert.title)}</b>\nHolat: ${cert.status === 'verified' ? 'tasdiqlangan' : 'ma’muriyat tekshiruvida'}.`, {
      parse_mode: 'HTML',
      reply_markup: menu(role),
    });
  });
}

/** Display name of a user (for headings). */
export async function nameOf(userId: string) {
  const u = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { fullName: true } });
  return u?.fullName ?? '';
}
