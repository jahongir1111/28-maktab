/** Student bot: timetable, homework with submission, grades, attendance, topics, certificates, report. */
import { InlineKeyboard } from 'grammy';
import * as records from '@m28/core/services/records.js';
import { resolveHistory } from '@m28/core/services/subscriptions.js';
import { submitHomework, submissionFor } from '@m28/core/services/submissions.js';
import type { BotContext, BotKit } from '../handlers.js';
import { incomingFile } from '../files.js';
import { clearFlow, getFlow, setFlow } from '../flow.js';
import { esc } from '../format.js';
import { renderAttendance, renderGrades } from '../render.js';
import { registerStudentLocation, sendStudentLocation } from './location.js';
import { cancelKeyboard, CID, menu, T } from '../ui.js';
import { idFrom, me, registerShared, sendCertificates, sendHomeworkDetail, sendHomeworkList, sendStudentReport, sendToday, sendTopicScopes, sendWeek, studentClassId } from './shared.js';

const MAX_FILES = 5;
const ALLOWED = /\.(pdf|jpe?g|png|webp)$/i;

const submitKeyboard = () => new InlineKeyboard().text('✅ Yuborish', 'sb:send').text('✖️ Bekor', 'sb:x');

export function registerStudent(kit: BotKit) {
  const { bot } = kit;
  const chat = (ctx: BotContext) => ctx.chat!.id;
  // The last 3 days; 3 months with Premium (the same as on the website and in the app).
  const ov = async (ctx: BotContext) => records.studentOverview(me(ctx).id, { history: await resolveHistory(me(ctx)) });

  bot.hears(T.today, async (ctx) => sendToday(ctx, await studentClassId(me(ctx).id), undefined, me(ctx).id));
  bot.hears(T.week, async (ctx) => sendWeek(ctx, await studentClassId(me(ctx).id), me(ctx).id));
  bot.hears(T.hw, (ctx) => sendHomeworkList(ctx, me(ctx).id));
  bot.hears(T.grades, async (ctx) => {
    const o = await ov(ctx);
    // With grades to look at, Ziyo can explain them (only this student's own records).
    const kb = o.grades.length ? new InlineKeyboard().text('🤖 Ziyo tahlil qilsin', 'ai:me') : undefined;
    await ctx.reply(renderGrades(o), { parse_mode: 'HTML', reply_markup: kb });
  });
  bot.callbackQuery('ai:me', async (ctx) => {
    await ctx.answerCallbackQuery();
    await kit.ziyo(ctx, 'Baholarim va davomatimni tahlil qilib bering: qaysi fanlarda yaxshi, qaysilarida ko‘proq ishlashim kerak va qanday reja tuzay?', { contextStudentId: me(ctx).id });
  });
  bot.hears(T.att, async (ctx) => void (await ctx.reply(renderAttendance(await ov(ctx)), { parse_mode: 'HTML' })));
  bot.hears(T.topics, (ctx) => sendTopicScopes(ctx));
  bot.hears(T.certs, (ctx) => sendCertificates(ctx, me(ctx).id, { canAdd: true }));
  bot.hears(T.report, (ctx) => sendStudentReport(ctx, me(ctx).id));
  bot.hears(T.location, (ctx) => sendStudentLocation(ctx));
  registerStudentLocation(kit);

  bot.callbackQuery(new RegExp(`^hw:o:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    await sendHomeworkDetail(ctx, me(ctx).id, idFrom(ctx.match[1]), false);
  });

  // --- Submitting an answer: text and/or up to 5 photos/PDFs, then "Yuborish" ---
  bot.callbackQuery(new RegExp(`^hw:s:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const homeworkId = idFrom(ctx.match[1]);
    const { homework, submission } = await submissionFor(me(ctx), homeworkId, me(ctx).id);
    if (submission?.status === 'reviewed') return void (await ctx.reply('Bu vazifa tekshirilgan. Qayta topshirish uchun o‘qituvchi uni qaytarishi kerak.'));
    setFlow('student', chat(ctx), { kind: 'submit', homeworkId, text: '', files: [] });
    await ctx.reply(
      `📤 <b>${esc(homework.subjectName)}: ${esc(homework.title)}</b>\n\nJavobingizni yuboring: matn yozing va/yoki rasm yoki PDF yuboring (${MAX_FILES} tagacha). Tugatgach «✅ Yuborish» ni bosing.${submission ? '\n\nℹ️ Yangi javob avvalgisining o‘rniga saqlanadi.' : ''}`,
      { parse_mode: 'HTML', reply_markup: cancelKeyboard() },
    );
    await ctx.reply('Tayyor bo‘lgach:', { reply_markup: submitKeyboard() });
  });

  bot.on(['message:document', 'message:photo'], async (ctx, next) => {
    const flow = getFlow('student', chat(ctx));
    if (flow?.kind !== 'submit') return next();
    const incoming = incomingFile(ctx)!;
    if (!incoming.isPhoto && !ALLOWED.test(incoming.name)) return void (await ctx.reply('Faqat rasm (JPG, PNG, WEBP) yoki PDF qabul qilinadi.'));
    if (flow.files.length >= MAX_FILES) return void (await ctx.reply(`Ko‘pi bilan ${MAX_FILES} ta fayl. «✅ Yuborish» ni bosing.`, { reply_markup: submitKeyboard() }));
    // Only the Telegram reference is kept; bytes are downloaded when the answer is sent.
    const caption = ctx.message.caption?.trim();
    const group = ctx.message.media_group_id;
    const quiet = Boolean(group && group === flow.lastGroup);
    setFlow('student', chat(ctx), { ...flow, files: [...flow.files, incoming], text: flow.text || caption || '', lastGroup: group });
    if (!quiet) await ctx.reply(`📎 Fayl qabul qilindi (${flow.files.length + 1}/${MAX_FILES}). Yana yuborishingiz yoki «✅ Yuborish» ni bosishingiz mumkin.`, { reply_markup: submitKeyboard() });
  });

  bot.callbackQuery('sb:send', async (ctx) => {
    const flow = getFlow('student', chat(ctx));
    if (flow?.kind !== 'submit') return void (await ctx.answerCallbackQuery({ text: 'Sessiya tugagan. Vazifani qaytadan oching.' }));
    if (!flow.text && flow.files.length === 0) return void (await ctx.answerCallbackQuery({ text: 'Avval javob matnini yozing yoki fayl yuboring.', show_alert: true }));
    await ctx.answerCallbackQuery({ text: 'Yuborilmoqda…' });
    const uploads = [];
    for (const f of flow.files) uploads.push(await kit.download(ctx, f));
    const sub = await submitHomework(me(ctx), flow.homeworkId, { text: flow.text, files: uploads });
    clearFlow('student', chat(ctx));
    await ctx.editMessageReplyMarkup().catch(() => undefined);
    await ctx.reply(`✅ Javob topshirildi${sub.isLate ? ' (muddatidan keyin)' : ''}. O‘qituvchi tekshirgach xabar keladi.`, { reply_markup: menu('student') });
  });

  bot.callbackQuery('sb:x', async (ctx) => {
    clearFlow('student', chat(ctx));
    await ctx.answerCallbackQuery();
    await ctx.editMessageText('Topshirish bekor qilindi.').catch(() => undefined);
    await ctx.reply('Asosiy menyu:', { reply_markup: menu('student') });
  });

  bot.on('message:text', async (ctx, next) => {
    const flow = getFlow('student', chat(ctx));
    if (flow?.kind !== 'submit') return next();
    const text = ctx.message.text.trim();
    if (text.length > 4000) return void (await ctx.reply('Matn 4000 belgidan oshmasin.'));
    setFlow('student', chat(ctx), { ...flow, text });
    await ctx.reply(`✍️ Javob matni saqlandi${flow.files.length ? ` (+${flow.files.length} ta fayl)` : ''}. Fayl qo‘shishingiz yoki «✅ Yuborish» ni bosishingiz mumkin.`, {
      reply_markup: submitKeyboard(),
    });
  });

  registerShared(kit);
}
