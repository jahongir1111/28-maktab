/**
 * Tests, the library, online lessons and Premium in the role bots — through the same core services
 * (and so the same access rules) as the website and the app. A test is taken on the website or in the
 * app (timer, autosave, several question types); the bot lists tests and results and opens the page.
 * Administrators review card payments here as on the website: the receipt first, then «Tasdiqlash»
 * (with a second «Ha») or «Rad etish» with a reason. Callback data is never trusted: every action
 * re-reads the record with the person's own rights.
 */
import { InlineKeyboard } from 'grammy';
import { eq } from 'drizzle-orm';
import { db } from '@m28/core/db/index.js';
import { files } from '@m28/core/db/schema.js';
import { forbidden, notFound } from '@m28/core/lib/errors.js';
import { examsOfStudent, listExamsForTeacher } from '@m28/core/services/exams.js';
import { canReadLibraryFile, countLibraryDownload, getLibraryItem, LIBRARY_KIND_UZ, listLibrary } from '@m28/core/services/library.js';
import { childrenOf } from '@m28/core/services/linking.js';
import { type LessonListItem, listLessons, listLessonsOfStudent } from '@m28/core/services/online-lessons.js';
import { fmtUzDay } from '@m28/core/lib/time.js';
import { manualPaymentInfo } from '@m28/core/services/payment-requests.js';
import { premiumStatus } from '@m28/core/services/subscriptions.js';
import { env } from '../config.js';
import { sendStoredFile } from '../files.js';
import { getFlow, setFlow } from '../flow.js';
import { esc } from '../format.js';
import type { BotContext, BotKit } from '../handlers.js';
import { buttonUrl, CID, cid, fmtDateTime, label, T } from '../ui.js';
import { chatOf, idFrom, me } from './shared.js';

const LIB_PAGE = 8;
const som = (n: number) => `${n.toLocaleString('ru-RU').replace(/ /g, ' ')} so‘m`;
const site = (path: string) => `${env.PUBLIC_ORIGIN.replace(/\/+$/, '')}${path}`;

/** A URL button when Telegram accepts the address; otherwise the address goes into the text. */
function linkOrText(kb: InlineKeyboard, text: string, path: string): string {
  const url = buttonUrl(site(path));
  if (url) {
    kb.url(text, url).row();
    return '';
  }
  return `\n${esc(text)}: ${esc(site(path))}`;
}

// ---------------------------------------------------------------- tests

type StudentExam = Awaited<ReturnType<typeof examsOfStudent>>[number];

function examLine(e: StudentExam): string {
  const icon = e.canStart ? '🟢' : e.waitingManual ? '⏳' : e.bestScore !== null ? '✅' : e.phase === 'scheduled' ? '🕒' : '⚪️';
  const result =
    e.bestScore !== null && e.maxScore ? ` — natija: <b>${e.bestScore}/${e.maxScore}</b> (${Math.round((e.bestScore / e.maxScore) * 100)}%)` : e.waitingManual ? ' — o‘qituvchi tekshirmoqda' : '';
  // The state comes from the server's clock: «Rejalashtirilgan · 14-noyabr, 10:00».
  const when = e.phase === 'scheduled' ? ` · ${e.day}, ${e.time} da ochiladi` : e.phase === 'open' && e.closesAt ? ` · ${fmtDateTime(e.closesAt)} gacha` : '';
  const limits = `${e.phaseLabel} · ${e.timeLimitMin ? `${e.timeLimitMin} daqiqa` : 'vaqt cheklanmagan'} · urinish ${e.attemptsUsed}/${e.maxAttempts}`;
  const topic = e.topic ? `\n    Mavzu: ${esc(e.topic)}` : '';
  return `${icon} <b>${esc(e.subjectName)}: ${esc(e.title)}</b>${result}${topic}\n    ${limits}${when}`;
}

async function sendExams(ctx: BotContext, studentId: string, opts: { who?: string; canTake: boolean }) {
  const list = await examsOfStudent(me(ctx), studentId);
  const head = `🧪 <b>Testlar</b>${opts.who ? ` — ${esc(opts.who)}` : ''}`;
  if (!list.length) return void (await ctx.reply(`${head}\n\nHozircha test yo‘q. O‘qituvchi test e’lon qilganda xabar keladi.`, { parse_mode: 'HTML' }));
  const kb = new InlineKeyboard();
  let extra = '';
  const open = list.filter((e) => e.canStart);
  if (opts.canTake) for (const e of open.slice(0, 5)) extra += linkOrText(kb, `▶️ ${label(e.title, 40)}`, `/app/exams/${e.id}/take`);
  const lines = [head, '', ...list.slice(0, 15).map(examLine)];
  if (list.length > 15) lines.push(`… yana ${list.length - 15} ta — saytda yoki ilovada.`);
  if (opts.canTake && open.length) lines.push('', 'Test sayt yoki ilovada topshiriladi (taymer va avtomatik saqlash bilan).');
  await ctx.reply(lines.join('\n') + extra, { parse_mode: 'HTML', reply_markup: kb.inline_keyboard.length ? kb : undefined });
}

async function sendTeacherExams(ctx: BotContext) {
  const list = await listExamsForTeacher(me(ctx));
  if (!list.length) return void (await ctx.reply('🧪 Hali test tuzilmagan. Testni saytda yoki ilovada «Imtihon va testlar» bo‘limida tuzing.'));
  const ICON: Record<string, string> = { draft: '📝', scheduled: '🕒', open: '🟢', ended: '⚪️' };
  const lines = ['🧪 <b>Testlarim</b>', ''];
  for (const e of list.slice(0, 15)) {
    const when = e.phase === 'scheduled' ? ` · ${e.day}, ${e.time}` : '';
    lines.push(
      `<b>${esc(e.subjectName)}: ${esc(e.title)}</b> — ${ICON[e.phase] ?? ''} ${e.phaseLabel.toLowerCase()}${when}\n    ${e.questions} savol · topshirgan: ${e.submitted}${e.waiting ? ` · ⏳ tekshirish kerak: ${e.waiting}` : ''}${e.average !== null ? ` · o‘rtacha ${e.average}%` : ''}`,
    );
  }
  const kb = new InlineKeyboard();
  const extra = linkOrText(kb, '🧪 Testlarni ochish', '/app/exams');
  await ctx.reply(lines.join('\n') + extra, { parse_mode: 'HTML', reply_markup: kb.inline_keyboard.length ? kb : undefined });
}

// ---------------------------------------------------------------- online lessons

const PHASE_ICON: Record<string, string> = { scheduled: '🕒', open: '🟢', live: '🔴', ended: '✅', cancelled: '❌' };

/**
 * Coming lessons (and the last week's recordings) with the button the website shows: the live link
 * from «Darsga kirish» on, otherwise the lesson page on the platform (the video plays there).
 * The state comes from the server's clock (online-lessons.ts).
 */
async function sendLessons(ctx: BotContext, upcoming: LessonListItem[], recent: LessonListItem[], opts: { who?: string; staff?: boolean }) {
  const head = `🎥 <b>Onlayn darslar</b>${opts.who ? ` — ${esc(opts.who)}` : ''}`;
  const shown = [...upcoming.slice(0, 8), ...recent.filter((l) => l.hasRecording).slice(0, 4)];
  if (!shown.length) return void (await ctx.reply(`${head}\n\nYaqin kunlarda onlayn dars yo‘q.`, { parse_mode: 'HTML' }));
  const kb = new InlineKeyboard();
  const lines = [head, ''];
  let extra = '';
  for (const l of shown) {
    const topic = [l.topic, l.chapter].filter(Boolean).join(', ');
    lines.push(
      `${PHASE_ICON[l.phase] ?? '•'} <b>${esc(l.subjectName)}: ${esc(l.title)}</b>${topic ? ` (${esc(topic)})` : ''}\n    ${fmtUzDay(l.startsAt)}, ${l.time} · ${l.durationMin} daqiqa · ${esc(l.statusLabel)}${opts.staff ? ` · ${esc(l.groupName ? `${l.className}, ${l.groupName}` : l.className)}` : ` · ${esc(l.teacherName)}`}`,
    );
    if (!l.action.enabled) continue;
    const name = label(`${l.subjectName}: ${l.title}`, 34);
    if (l.action.target === 'meeting' && l.meetingUrl) {
      const live = buttonUrl(l.meetingUrl);
      if (live) kb.url(`${l.phase === 'live' ? '🔴' : '🎥'} ${l.action.label} — ${name}`, live).row();
      else extra += `\n${esc(l.action.label)}: ${esc(l.meetingUrl)}`;
    } else extra += linkOrText(kb, `▶️ ${l.action.label} — ${name}`, `/app/lessons/${l.id}`);
  }
  await ctx.reply(lines.join('\n') + extra, { parse_mode: 'HTML', reply_markup: kb.inline_keyboard.length ? kb : undefined, link_preview_options: { is_disabled: true } });
}

const weekAgo = () => new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);

// ---------------------------------------------------------------- library

async function sendLibrary(ctx: BotContext, q: string | undefined, page = 0) {
  const { items, total } = await listLibrary(me(ctx), { q, limit: LIB_PAGE, offset: page * LIB_PAGE });
  const head = q ? `📖 «${esc(q)}» bo‘yicha: ${total} ta` : `📖 <b>Kutubxona</b> — ${total} ta material`;
  if (!items.length) {
    await ctx.reply(`${head}\n\n${q ? 'Hech narsa topilmadi. Boshqa so‘z bilan qidiring.' : 'Hozircha material yo‘q.'}`, { parse_mode: 'HTML' });
    return;
  }
  const kb = new InlineKeyboard();
  for (const it of items) kb.text(label(`${it.file ? '📄' : '🔗'} ${it.title}${it.author ? ` — ${it.author}` : ''}`), `lb:o:${cid(it.id)}`).row();
  const pages = Math.ceil(total / LIB_PAGE);
  // Paging repeats the search word only for short words (callback data is limited to 64 bytes).
  const qKey = q && Buffer.byteLength(q) <= 30 ? q : '';
  if (pages > 1 && (!q || qKey)) {
    if (page > 0) kb.text('⬅️', `lb:p:${page - 1}:${qKey}`);
    kb.text(`${page + 1} / ${pages}`, 'noop');
    if (page < pages - 1) kb.text('➡️', `lb:p:${page + 1}:${qKey}`);
  }
  await ctx.reply(`${head}\nMaterialni tanlang — fayl shu yerga yuboriladi. Qidirish uchun so‘z yozing (nomi, muallif).`, { parse_mode: 'HTML', reply_markup: kb });
}

async function openLibraryItem(ctx: BotContext, role: BotKit['role'], id: string) {
  const it = await getLibraryItem(me(ctx), id);
  const caption = [
    `📖 <b>${esc(it.title)}</b>`,
    it.author ? esc(it.author) : '',
    [LIBRARY_KIND_UZ[it.kind], it.subjectName, it.gradeLevel ? `${it.gradeLevel}-sinf` : ''].filter(Boolean).map(esc).join(' · '),
    it.description ? esc(it.description.slice(0, 500)) : '',
  ]
    .filter(Boolean)
    .join('\n');
  if (it.file) {
    const row = await db.query.files.findFirst({ where: eq(files.id, it.file.id), columns: { id: true, originalName: true, mime: true, storageKey: true } });
    if (!row || (await canReadLibraryFile(me(ctx), row.id)) !== true) throw notFound('Fayl topilmadi');
    await sendStoredFile(ctx.api, role, chatOf(ctx), row, { caption, protect: false });
    await countLibraryDownload(it.id);
    return;
  }
  const kb = new InlineKeyboard();
  const url = it.url ? buttonUrl(it.url) : null;
  if (url) kb.url('🔗 Ochish', url);
  await ctx.reply(`${caption}${it.url && !url ? `\n${esc(it.url)}` : ''}`, { parse_mode: 'HTML', reply_markup: url ? kb : undefined });
}

// ---------------------------------------------------------------- premium

/**
 * Premium is shown here, but bought only in the Premium bot (@super_adminuz_bot): this bot neither takes
 * payments nor shows the card.
 */
async function sendPremium(ctx: BotContext) {
  const user = me(ctx);
  const [status, info] = await Promise.all([premiumStatus(user.id), manualPaymentInfo(user)]);
  const lines = ['💎 <b>Premium</b>', ''];
  if (status.active) lines.push(`✅ Faol: ${esc(status.plan?.title ?? '')}${status.until ? ` — ${fmtDateTime(status.until)} gacha (${status.daysLeft} kun)` : ''}`);
  else lines.push('Premium faol emas. Bepul: oxirgi 3 kunlik baho va davomat. Premium bilan — 3 oylik tarix va Ziyo AI ko‘proq imkoniyat bilan.');
  const last = info.requests[0];
  if (last) {
    lines.push('', `Buyurtma №${last.number}: ${esc(last.statusLabel)} · ${esc(last.planTitle)} · ${som(last.amountSom)}`);
    if (last.status === 'rejected' && last.reviewNote) lines.push(`Sabab: ${esc(last.reviewNote)}`);
  }
  if (!status.active) lines.push('', 'Tariflar:', ...info.plans.map((p) => `• ${esc(p.title)} — ${som(p.priceSom)}`));
  lines.push('', info.premiumBot ? `Sotib olish — faqat @${esc(info.premiumBot)} orqali (karta o‘tkazmasi, administrator tasdig‘i).` : 'Sotib olish — Premium boti orqali (hozircha ishga tushmagan).');
  const kb = new InlineKeyboard();
  if (info.premiumBot) kb.url('💎 Premium sotib olish', `https://t.me/${info.premiumBot}`);
  await ctx.reply(lines.join('\n'), { parse_mode: 'HTML', reply_markup: kb.inline_keyboard.length ? kb : undefined });
}

/** Payments are checked in the Premium bot (and on the website), not in this bot. */
async function sendPaymentRequestsPointer(ctx: BotContext) {
  const bot = (await manualPaymentInfo(me(ctx))).premiumBot;
  const kb = new InlineKeyboard();
  if (bot) kb.url('💳 Premium botini ochish', `https://t.me/${bot}`);
  await ctx.reply(`💳 To‘lov cheklari ${bot ? `@${esc(bot)}` : 'Premium boti'} orqali (yoki saytda «To‘lovlar» bo‘limida) tekshiriladi va tasdiqlanadi.`, {
    parse_mode: 'HTML',
    reply_markup: kb.inline_keyboard.length ? kb : undefined,
  });
}

export function registerModules(kit: BotKit) {
  const { bot, role } = kit;

  if (role === 'student') {
    bot.hears(T.exams, (ctx) => sendExams(ctx, me(ctx).id, { canTake: true }));
    bot.hears(T.lessons, async (ctx) => {
      const who = me(ctx);
      const [up, rec] = await Promise.all([listLessons(who, { scope: 'upcoming', limit: 8 }), listLessons(who, { scope: 'library', recording: true, from: weekAgo(), limit: 4 })]);
      return sendLessons(ctx, up.items, rec.items, {});
    });
  }
  if (role === 'teacher') {
    bot.hears(T.exams, sendTeacherExams);
    bot.hears(T.lessons, async (ctx) => {
      const who = me(ctx);
      const [up, rec] = await Promise.all([listLessons(who, { scope: 'upcoming', limit: 8 }), listLessons(who, { scope: 'library', recording: true, from: weekAgo(), limit: 4 })]);
      return sendLessons(ctx, up.items, rec.items, { staff: true });
    });
  }
  if (role === 'student' || role === 'parent') bot.hears(T.premium, sendPremium);

  // A parent: a linked child's tests and online lessons (the link is re-checked on every press).
  if (role === 'parent') {
    bot.callbackQuery(new RegExp(`^px:(ex|ol):(${CID})$`), async (ctx) => {
      await ctx.answerCallbackQuery();
      const kid = (await childrenOf(me(ctx).id)).find((k) => k.id === idFrom(ctx.match[2]));
      if (!kid) throw forbidden('Bu farzand sizga bog‘lanmagan.');
      if (ctx.match[1] === 'ex') return sendExams(ctx, kid.id, { who: kid.fullName, canTake: false });
      const parent = me(ctx);
      const [up, rec] = await Promise.all([
        listLessonsOfStudent(parent, kid.id, { scope: 'upcoming', limit: 8 }),
        listLessonsOfStudent(parent, kid.id, { scope: 'library', recording: true, from: weekAgo(), limit: 4 }),
      ]);
      return sendLessons(ctx, up.items, rec.items, { who: kid.fullName });
    });
  }

  // The library: everyone but the administrator's bot (they manage it on the website).
  if (role !== 'admin') {
    bot.hears(T.library, async (ctx) => {
      setFlow(role, chatOf(ctx), { kind: 'library' });
      await sendLibrary(ctx, undefined);
    });
    bot.callbackQuery(new RegExp(`^lb:o:(${CID})$`), async (ctx) => {
      await ctx.answerCallbackQuery({ text: 'Yuborilmoqda…' });
      await openLibraryItem(ctx, role, idFrom(ctx.match[1]));
    });
    bot.callbackQuery(/^lb:p:(\d{1,4}):(.{0,30})$/, async (ctx) => {
      await ctx.answerCallbackQuery();
      await sendLibrary(ctx, ctx.match[2] || undefined, Number(ctx.match[1]));
    });
    bot.on('message:text', async (ctx, next) => {
      if (getFlow(role, chatOf(ctx))?.kind !== 'library' || ctx.message.text.startsWith('/')) return next();
      const q = ctx.message.text.trim().slice(0, 100);
      if (q.length < 2) return void (await ctx.reply('Kamida 2 harf yozing.'));
      await sendLibrary(ctx, q);
    });
  }

  if (role === 'admin') bot.hears(T.aPayReq, sendPaymentRequestsPointer);
}
