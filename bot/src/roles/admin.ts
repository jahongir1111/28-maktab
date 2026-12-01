/**
 * Admin bot: bulk import (Excel/CSV; PDF and photos read by AI) with a validation preview, explicit
 * confirmation, result and one-time login slips; timetables by class and weekday; certificate
 * verification; school and class reports with PDFs; announcements; the activity log; statistics;
 * account search with activation, parent codes and password resets. Admin rights are re-checked
 * by every service call.
 */
import { InlineKeyboard, type Api } from 'grammy';
import { asc, eq } from 'drizzle-orm';
import { env } from '../config.js';
import { db } from '@m28/core/db/index.js';
import { classes, files, type Audience, type ImportKind } from '@m28/core/db/schema.js';
import { extractionAvailable } from '@m28/core/ai/extract.js';
import type { Actor } from '@m28/core/services/access.js';
import { createAnnouncement } from '@m28/core/services/announcements.js';
import { listAudit } from '@m28/core/services/audit.js';
import { certificatesByStatus, classIdOfOwner, getCertificate, reviewCertificate, type CertificateView } from '@m28/core/services/certificates.js';
import {
  cancelImport,
  commitImport,
  getImport,
  importCredentials,
  importIssuesCsv,
  IMPORT_KINDS,
  KIND_LABEL,
  KindRequiredError,
  listImports,
  regenerateImportPasswords,
  startImport,
  templateXlsx,
  waitForJob,
  type PublicJob,
} from '@m28/core/services/imports.js';
import { issueParentCode } from '@m28/core/services/linking.js';
import { classReport, schoolReport } from '@m28/core/services/reports.js';
import { classReportPdf, credentialsPdf, schoolReportPdf } from '@m28/core/services/pdf.js';
import { adminStats } from '@m28/core/services/stats.js';
import { listLessonTimes } from '@m28/core/services/timetable.js';
import { listUsers, resetPassword, updateUser } from '@m28/core/services/users.js';
import type { BotContext, BotKit } from '../handlers.js';
import { ROLE_LABEL } from '../brand.js';
import { incomingFile, sendBuffer, sendStoredFile, type Incoming } from '../files.js';
import { clearFlow, getFlow, setFlow } from '../flow.js';
import { clip, esc } from '../format.js';
import { renderClassReport, renderImportReport, renderSchoolReport } from '../render.js';
import { cancelKeyboard, CID, cid, fmtDate, fmtDateTime, gridKeyboard, label, menu, T } from '../ui.js';
import { chatOf, idFrom, me, pdfName, registerShared, sendWeek } from './shared.js';

const KINDS = IMPORT_KINDS.join('|');
const STATUS_ICON: Record<string, string> = { processing: '🤖', ready: '📋', committing: '⏳', committed: '✅', failed: '❌', cancelled: '✖️', expired: '⌛', rolled_back: '↩️' };
const STATUS_UZ: Record<string, string> = {
  processing: 'AI o‘qimoqda',
  ready: 'tasdiqlash kutilmoqda',
  committing: 'saqlanmoqda',
  committed: 'saqlangan',
  failed: 'xato',
  cancelled: 'bekor qilingan',
  expired: 'muddati o‘tgan',
  rolled_back: 'orqaga qaytarilgan',
};

const CREATED_UZ: Record<string, string> = {
  students: 'o‘quvchi',
  teachers: 'o‘qituvchi',
  parents: 'ota-ona',
  classes: 'sinf',
  subjects: 'fan',
  assignments: 'o‘qituvchi biriktiruvi',
  groups: 'guruh',
  links: 'ota-ona ⇄ farzand bog‘lanishi',
  topics: 'mavzu',
  lessons: 'dars (jadval)',
};
const UPDATED_UZ: Record<string, string> = {
  users: 'foydalanuvchi',
  groupMembers: 'guruh a’zoligi',
  topics: 'mavzu',
  lessonTimes: 'qo‘ng‘iroq vaqti',
  classesReplaced: 'sinf jadvali almashtirildi',
};

function countsLine(counts: Record<string, number> | undefined, names: Record<string, string>): string {
  const parts = Object.entries(counts ?? {})
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${names[k] ?? k}: ${n}`);
  return parts.length ? parts.join(', ') : 'yo‘q';
}

const CREDENTIALS_CAPTION = '🔑 Yangi hisoblar uchun vaqtinchalik parollar.\nChop eting va egalariga shaxsan topshiring, so‘ng bu xabarni o‘chiring. Birinchi kirishda parol almashtiriladi.';

/** Renders an import job with the actions its status allows. */
async function sendJob(api: Api, chatId: number, job: PublicJob) {
  const c = cid(job.id);
  type Report = Parameters<typeof renderImportReport>[2];
  const report = job.report as unknown as Report | null;
  if (job.status === 'ready' && report) {
    const kb = new InlineKeyboard();
    // AI-read rows are saved only once the admin says they compared them with the original.
    const ai = (report as { format?: string }).format === 'ai';
    if (report.totals.create + report.totals.update > 0) kb.text(ai ? '✅ Asl hujjat bilan solishtirdim — saqlash' : '✅ Tasdiqlash va saqlash', `im:c:${c}`).row();
    if (report.issues.length) kb.text('📄 Xatolar ro‘yxati (CSV)', `im:e:${c}`).row();
    kb.text('✖️ Bekor qilish', `im:x:${c}`);
    const text = renderImportReport(job.kindLabel, job.fileName, report);
    await api.sendMessage(chatId, clip(job.error ? `⚠️ ${esc(job.error)}\n\n${text}` : text), { parse_mode: 'HTML', reply_markup: kb });
    return;
  }
  if (job.status === 'committed') {
    const res = job.result as { created?: Record<string, number>; updated?: Record<string, number>; credentials?: number } | null;
    const kb = new InlineKeyboard();
    if (job.credentialsAvailable) kb.text('🔑 Login varaqalari (PDF)', `im:pdf:${c}`);
    else if ((res?.credentials ?? 0) > 0) kb.text('🔑 Parollarni qayta yaratish', `im:rg:${c}`);
    await api.sendMessage(
      chatId,
      [
        `✅ <b>${esc(job.kindLabel)}</b> — ${esc(job.fileName)} saqlandi${job.committedAt ? ` (${fmtDateTime(job.committedAt)})` : ''}.`,
        `Yangi: ${esc(countsLine(res?.created, CREATED_UZ))}`,
        `Yangilangan: ${esc(countsLine(res?.updated, UPDATED_UZ))}`,
        res?.credentials
          ? job.credentialsAvailable
            ? `\n${res.credentials} ta yangi hisob yaratildi. Login varaqalari (vaqtinchalik parollar) 1 soat davomida yuklab olinadi.`
            : job.slipsVia === 'web' && job.slipsExpireAt && new Date(job.slipsExpireAt).getTime() > Date.now()
              ? `\n${res.credentials} ta yangi hisob yaratilgan. Login varaqalari saytdagi «Import» bo‘limida (${fmtDateTime(job.slipsExpireAt)} gacha). Yo‘qolgan bo‘lsa, shu yerda yangi parollar yarating.`
              : `\n${res.credentials} ta yangi hisob yaratilgan. Vaqtinchalik parollar muddati o‘tgan — kerak bo‘lsa qayta yarating (parolini hali almashtirmaganlar uchun).`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
      { parse_mode: 'HTML', reply_markup: kb.inline_keyboard[0]?.length ? kb : undefined },
    );
    return;
  }
  const text: Record<string, string> = {
    processing: '🤖 AI hujjatni o‘qimoqda… Natija shu yerga keladi.',
    committing: '⏳ Saqlanmoqda…',
    failed: `❌ Import bajarilmadi: ${job.error ?? 'noma’lum xato'}`,
    cancelled: '✖️ Bekor qilingan — hech narsa saqlanmagan.',
    expired: '⌛ 24 soat ichida tasdiqlanmagani uchun muddati o‘tgan. Faylni qayta yuboring.',
    rolled_back: '↩️ Saytda orqaga qaytarilgan (Import → tarix).',
  };
  await api.sendMessage(chatId, `📥 <b>${esc(job.kindLabel)}</b> — ${esc(job.fileName)}\n${esc(text[job.status] ?? job.status)}`, { parse_mode: 'HTML' });
}

/** Waits for background work (AI reading or commit) and reports the outcome in the chat. */
function followJob(api: Api, chatId: number, actor: Actor, jobId: string) {
  void (async () => {
    try {
      await waitForJob(jobId);
      await sendJob(api, chatId, await getImport(actor, jobId));
    } catch (err) {
      console.error('[bot:admin] import follow-up failed:', err instanceof Error ? err.message : err);
      await api.sendMessage(chatId, '⚠️ Import holatini olib bo‘lmadi. «📥 Import» → «📜 Import tarixi» orqali tekshiring.').catch(() => undefined);
    }
  })();
}

async function allClasses() {
  return db.select({ id: classes.id, name: classes.name }).from(classes).orderBy(asc(classes.gradeLevel), asc(classes.name));
}

const AUDIT_GROUPS: [string, string][] = [
  ['Hammasi', 'all'],
  ['Import', 'import'],
  ['Sertifikat', 'certificate'],
  ['Baho', 'grade'],
  ['Vazifa', 'submission'],
  ['Hisoblar', 'user'],
];

export function registerAdmin(kit: BotKit) {
  const { bot } = kit;
  const flowOf = (ctx: BotContext) => getFlow('admin', chatOf(ctx));

  // ---------------- Statistics ----------------
  bot.hears(T.aStats, async (ctx) => {
    const s = await adminStats();
    await ctx.reply(
      [
        '📊 <b>28-Global maktab statistikasi</b>',
        '',
        `🧑‍🏫 O‘qituvchilar: ${s.users.teacher}`,
        `🎓 O‘quvchilar: ${s.users.student}`,
        `👨‍👩‍👧 Ota-onalar: ${s.users.parent}`,
        `🛡 ${ROLE_LABEL.admin}: ${s.users.admin}`,
        `🏫 Sinflar: ${s.classes} · 📚 Fanlar: ${s.subjects}`,
        `📖 Mavzular: ${s.topics} · 📎 Materiallar: ${s.materials}`,
        `📝 Uy vazifalari: ${s.homework} · 📥 tekshirilmagan javoblar: ${s.submissionsPending}`,
        `⭐ Baholar: ${s.grades}`,
        `🏅 Tekshiruvdagi sertifikatlar: ${s.certificatesPending}`,
        `📢 E’lonlar: ${s.announcements}`,
        `📥 Saqlangan importlar: ${s.importsCommitted}`,
        `🤖 Telegram ulanishlari: ${s.telegramLinks}`,
      ].join('\n'),
      { parse_mode: 'HTML' },
    );
  });

  // ---------------- Import ----------------
  bot.hears(T.aImport, async (ctx) => {
    const kb = new InlineKeyboard()
      .text('🎓 O‘quvchilar', 'im:k:students')
      .text('🧑‍🏫 O‘qituvchilar', 'im:k:teachers')
      .row()
      .text('👨‍👩‍👧 Ota-onalar', 'im:k:parents')
      .text('🗓 Dars jadvali', 'im:k:timetable')
      .row()
      .text('📚 Mavzular', 'im:k:topics')
      .text('🔎 Avtomatik', 'im:k:auto')
      .row()
      .text('📄 Shablonlar (Excel)', 'im:t')
      .text('📜 Import tarixi', 'im:h');
    await ctx.reply(
      [
        '📥 <b>Ma’lumotlarni import qilish</b>',
        '',
        'Excel (.xlsx) yoki CSV fayl yuboring: ustunlar va ma’lumot turi avtomatik aniqlanadi, har bir qator tekshiriladi. Siz tasdiqlamaguningizcha hech narsa saqlanmaydi.',
        extractionAvailable()
          ? '📄 PDF yoki 📷 rasm (masalan, dars jadvali surati) AI orqali o‘qiladi — natijani albatta tekshirib tasdiqlang.'
          : 'ℹ️ PDF va rasmlarni o‘qish o‘chirilgan (botda Claude, ChatGPT yoki Gemini kaliti sozlanmagan) — Excel yoki CSV yuboring.',
        '',
        'Turini tanlang yoki faylni shunchaki yuboring:',
      ].join('\n'),
      { parse_mode: 'HTML', reply_markup: kb },
    );
  });

  bot.callbackQuery(new RegExp(`^im:k:(${KINDS}|auto)$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const kind = ctx.match[1] === 'auto' ? null : (ctx.match[1] as ImportKind);
    setFlow('admin', chatOf(ctx), { kind: 'import', importKind: kind });
    await ctx.reply(`${kind ? `«${KIND_LABEL[kind]}»` : 'Fayl'} — Excel (.xlsx), CSV${extractionAvailable() ? ', PDF yoki rasm' : ''} yuboring:`, { reply_markup: cancelKeyboard() });
  });

  async function runImport(ctx: BotContext, file: Incoming, kind: ImportKind | null) {
    await ctx.api.sendChatAction(chatOf(ctx), 'typing').catch(() => undefined);
    const upload = await kit.download(ctx, file);
    let job: PublicJob;
    try {
      job = await startImport(me(ctx), { buffer: upload.buffer, fileName: upload.originalName, kind });
    } catch (err) {
      if (err instanceof KindRequiredError) {
        setFlow('admin', chatOf(ctx), { kind: 'import', importKind: null, pending: file });
        const kb = new InlineKeyboard();
        err.candidates.forEach((k, i) => {
          if (i > 0 && i % 2 === 0) kb.row();
          kb.text(KIND_LABEL[k], `im:p:${k}`);
        });
        return void (await ctx.reply('Bu fayldagi ma’lumot qaysi bo‘limga import qilinadi? Turini tanlang:', { reply_markup: kb }));
      }
      throw err;
    }
    clearFlow('admin', chatOf(ctx));
    if (job.status === 'processing') {
      await ctx.reply('🤖 Fayl AI orqali o‘qilmoqda (odatda 1–3 daqiqa). Natija tayyor bo‘lgach shu yerga keladi — keyin tekshirib tasdiqlaysiz.', { reply_markup: menu('admin') });
      followJob(ctx.api, chatOf(ctx), me(ctx), job.id);
      return;
    }
    await ctx.reply('Fayl tekshirildi:', { reply_markup: menu('admin') });
    await sendJob(ctx.api, chatOf(ctx), job);
  }

  bot.callbackQuery(new RegExp(`^im:p:(${KINDS})$`), async (ctx) => {
    const flow = flowOf(ctx);
    if (flow?.kind !== 'import' || !flow.pending) return void (await ctx.answerCallbackQuery({ text: 'Sessiya tugagan. Faylni qayta yuboring.' }));
    await ctx.answerCallbackQuery();
    await ctx.editMessageReplyMarkup().catch(() => undefined);
    await runImport(ctx, flow.pending, ctx.match[1] as ImportKind);
  });

  // Any file sent to the admin bot outside another step is treated as an import.
  bot.on(['message:document', 'message:photo'], async (ctx, next) => {
    const flow = flowOf(ctx);
    if (flow && flow.kind !== 'import') return next();
    await runImport(ctx, incomingFile(ctx)!, flow?.kind === 'import' ? flow.importKind : null);
  });

  bot.callbackQuery(new RegExp(`^im:c:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'Saqlanmoqda…' });
    // The button of an AI-read import says «compared with the original» — pressing it is that confirmation.
    const job = await commitImport(me(ctx), idFrom(ctx.match[1]), 'telegram', { reviewed: true });
    await ctx.editMessageReplyMarkup().catch(() => undefined);
    await ctx.reply('⏳ Ma’lumotlar bitta tranzaksiyada saqlanmoqda. Tugagach natija shu yerga keladi.');
    followJob(ctx.api, chatOf(ctx), me(ctx), job.id);
  });

  bot.callbackQuery(new RegExp(`^im:x:(${CID})$`), async (ctx) => {
    await cancelImport(me(ctx), idFrom(ctx.match[1]));
    await ctx.answerCallbackQuery({ text: 'Bekor qilindi' });
    await ctx.editMessageReplyMarkup().catch(() => undefined);
    await ctx.reply('✖️ Import bekor qilindi. Hech narsa saqlanmadi.');
  });

  bot.callbackQuery(new RegExp(`^im:e:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const csv = await importIssuesCsv(me(ctx), idFrom(ctx.match[1]));
    await sendBuffer(ctx.api, chatOf(ctx), csv, 'import-xatolar.csv', { caption: 'Xato va ogohlantirishlar (Excel’da ochiladi). Tuzatib, faylni qayta yuboring.' });
  });

  bot.callbackQuery(new RegExp(`^im:o:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    await sendJob(ctx.api, chatOf(ctx), await getImport(me(ctx), idFrom(ctx.match[1])));
  });

  bot.callbackQuery(new RegExp(`^im:pdf:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'PDF tayyorlanmoqda…' });
    const rows = importCredentials(me(ctx), idFrom(ctx.match[1]));
    await sendBuffer(ctx.api, chatOf(ctx), await credentialsPdf(rows, env.PUBLIC_ORIGIN), 'login-varaqalari.pdf', { caption: CREDENTIALS_CAPTION, protect: true });
  });

  bot.callbackQuery(new RegExp(`^im:rg:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply('Shu import yaratgan va parolini hali almashtirmagan hisoblarga yangi vaqtinchalik parollar berilsinmi? Eski varaqalar ishlamay qoladi.', {
      reply_markup: new InlineKeyboard().text('🔑 Ha, yangi parollar', `im:rgy:${ctx.match[1]}`).text('Yo‘q', 'dismiss'),
    });
  });

  bot.callbackQuery(new RegExp(`^im:rgy:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'Yaratilmoqda…' });
    const rows = await regenerateImportPasswords(me(ctx), idFrom(ctx.match[1]), 'telegram');
    await ctx.editMessageReplyMarkup().catch(() => undefined);
    if (rows.length === 0) return void (await ctx.reply('Parolini almashtirmagan faol hisob qolmagan — hamma o‘z parolini o‘rnatgan.'));
    await sendBuffer(ctx.api, chatOf(ctx), await credentialsPdf(rows, env.PUBLIC_ORIGIN), 'login-varaqalari.pdf', { caption: CREDENTIALS_CAPTION, protect: true });
  });

  bot.callbackQuery('im:h', async (ctx) => {
    await ctx.answerCallbackQuery();
    const jobs = await listImports(me(ctx), 10);
    if (jobs.length === 0) return void (await ctx.reply('Hali import qilinmagan.'));
    const kb = new InlineKeyboard();
    for (const j of jobs) kb.text(label(`${STATUS_ICON[j.status]} ${j.kindLabel}: ${j.fileName}`), `im:o:${cid(j.id)}`).row();
    await ctx.reply(
      clip(
        '📜 <b>So‘nggi importlar</b>\n\n' +
          jobs
            .map(
              (j) =>
                `${STATUS_ICON[j.status]} ${fmtDateTime(j.createdAt)} — <b>${esc(j.kindLabel)}</b>: ${esc(j.fileName)}\n${STATUS_UZ[j.status]}${j.createdByName ? ` · ${esc(j.createdByName)}` : ''}`,
            )
            .join('\n\n'),
      ),
      { parse_mode: 'HTML', reply_markup: kb },
    );
  });

  bot.callbackQuery('im:t', async (ctx) => {
    await ctx.answerCallbackQuery();
    const kb = new InlineKeyboard();
    IMPORT_KINDS.forEach((k, i) => {
      if (i > 0 && i % 2 === 0) kb.row();
      kb.text(KIND_LABEL[k], `im:tk:${k}`);
    });
    await ctx.reply('Qaysi shablon kerak? Birinchi varaqqa ma’lumotlarni kiriting, sarlavhalarni o‘zgartirmang.', { reply_markup: kb });
  });

  bot.callbackQuery(new RegExp(`^im:tk:(${KINDS})$`), async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'Shablon yuborilmoqda…' });
    const kind = ctx.match[1] as ImportKind;
    await sendBuffer(ctx.api, chatOf(ctx), await templateXlsx(kind), `shablon-${kind}.xlsx`, { caption: `📄 «${KIND_LABEL[kind]}» shabloni. To‘ldirib, shu botga yuboring.` });
  });

  // ---------------- Timetables ----------------
  async function classGrid(ctx: BotContext, prefix: string, page: number, title: string, edit: boolean, extra?: (kb: InlineKeyboard) => void) {
    const all = await allClasses();
    if (all.length === 0) return void (await ctx.reply('Sinflar hali kiritilmagan. Ularni Excel import yoki sayt orqali qo‘shing.'));
    const kb = gridKeyboard(
      all,
      page,
      24,
      4,
      (c) => [c.name, `${prefix}:o:${cid(c.id)}`],
      (p) => `${prefix}:p:${p}`,
    );
    extra?.(kb);
    if (edit) await ctx.editMessageText(title, { reply_markup: kb });
    else await ctx.reply(title, { reply_markup: kb });
  }

  const ttExtra = (kb: InlineKeyboard) => void kb.row().text('🔔 Qo‘ng‘iroqlar jadvali', 'lt');
  bot.hears(T.aTimetables, (ctx) => classGrid(ctx, 'tc', 0, '🗓 Qaysi sinf jadvali?', false, ttExtra));
  bot.callbackQuery(/^tc:p:(\d{1,3})$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await classGrid(ctx, 'tc', Number(ctx.match[1]), '🗓 Qaysi sinf jadvali?', true, ttExtra);
  });
  bot.callbackQuery(new RegExp(`^tc:o:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    await sendWeek(ctx, idFrom(ctx.match[1]));
  });

  bot.callbackQuery('lt', async (ctx) => {
    await ctx.answerCallbackQuery();
    const times = await listLessonTimes();
    if (times.length === 0)
      return void (await ctx.reply('Qo‘ng‘iroqlar jadvali hali kiritilmagan. Uni saytda («Dars jadvali» → «Qo‘ng‘iroqlar») yoki dars jadvali bilan birga Excel orqali kiriting.'));
    const out: string[] = ['🔔 <b>Qo‘ng‘iroqlar jadvali</b>'];
    for (const shift of [1, 2]) {
      const list = times.filter((t) => t.shift === shift);
      if (list.length) out.push('', `<b>${shift}-smena</b>`, ...list.map((t) => `${t.lessonNumber}-dars: ${t.startsAt}–${t.endsAt}`));
    }
    await ctx.reply(out.join('\n'), { parse_mode: 'HTML' });
  });

  // ---------------- Reports ----------------
  bot.hears(T.aReports, async (ctx) => {
    await ctx.reply('📈 Qaysi hisobot? (o‘quv yili boshidan bugungacha)', { reply_markup: new InlineKeyboard().text('🏫 Maktab bo‘yicha', 'rp:s').text('📚 Sinf bo‘yicha', 'rp:p:0') });
  });

  bot.callbackQuery('rp:s', async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'Hisobot tayyorlanmoqda…' });
    const r = await schoolReport(me(ctx));
    await ctx.reply(renderSchoolReport(r), { parse_mode: 'HTML' });
    if (r.classes.length) await sendBuffer(ctx.api, chatOf(ctx), await schoolReportPdf(r), 'maktab-hisoboti.pdf', { caption: '📄 PDF hisobot' });
  });

  bot.callbackQuery(/^rp:p:(\d{1,3})$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const page = Number(ctx.match[1]);
    await classGrid(ctx, 'rp', page, '📚 Qaysi sinf hisoboti?', page > 0 || ctx.callbackQuery.message?.text === '📚 Qaysi sinf hisoboti?');
  });

  bot.callbackQuery(new RegExp(`^rp:o:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'Hisobot tayyorlanmoqda…' });
    const r = await classReport(me(ctx), idFrom(ctx.match[1]));
    await ctx.reply(renderClassReport(r), { parse_mode: 'HTML' });
    await sendBuffer(ctx.api, chatOf(ctx), await classReportPdf(r), pdfName('sinf-hisoboti', r.class.name), { caption: '📄 PDF hisobot' });
  });

  // ---------------- Certificate verification ----------------
  async function sendForReview(ctx: BotContext, c: CertificateView) {
    const row = await db.query.files.findFirst({ where: eq(files.id, c.file.id) });
    if (!row) return;
    const cls = c.ownerRole === 'student' ? await classIdOfOwner(c.ownerId) : null;
    const caption = [
      `🏅 <b>${esc(c.title)}</b>`,
      `${c.ownerRole === 'student' ? '🎓' : '🧑‍🏫'} ${esc(c.ownerName)}${cls?.className ? ` (${esc(cls.className)})` : ''}`,
      c.issuer ? `Bergan: ${esc(c.issuer)}` : '',
      c.issuedOn ? `Sana: ${fmtDate(c.issuedOn)}` : '',
      `Yuklangan: ${fmtDateTime(c.createdAt)}`,
    ]
      .filter(Boolean)
      .join('\n');
    await sendStoredFile(ctx.api, 'admin', chatOf(ctx), row, {
      caption,
      replyMarkup: new InlineKeyboard().text('✅ Tasdiqlash', `cv:${cid(c.id)}`).text('❌ Rad etish', `cr:${cid(c.id)}`),
    });
  }

  bot.hears(T.aCerts, async (ctx) => {
    const pending = await certificatesByStatus('pending', 50);
    if (pending.length === 0) return void (await ctx.reply('✅ Tekshiruvni kutayotgan sertifikatlar yo‘q.'));
    await ctx.reply(`🏅 Tekshiruvni kutmoqda: ${pending.length} ta${pending.length > 5 ? ' — eng eskilari 5 tadan ko‘rsatiladi, keyingilari uchun tugmani yana bosing' : ''}.`);
    for (const c of pending.slice(0, 5)) await sendForReview(ctx, c);
  });

  bot.callbackQuery(new RegExp(`^cv:(${CID})$`), async (ctx) => {
    const c = await reviewCertificate(me(ctx), idFrom(ctx.match[1]), { status: 'verified' });
    await ctx.answerCallbackQuery({ text: 'Tasdiqlandi' });
    await ctx.editMessageReplyMarkup().catch(() => undefined);
    await ctx.reply(`✅ Tasdiqlandi: <b>${esc(c.title)}</b> — ${esc(c.ownerName)}. Egasiga xabar yuborildi.`, { parse_mode: 'HTML' });
  });

  bot.callbackQuery(new RegExp(`^cr:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const c = await getCertificate(me(ctx), idFrom(ctx.match[1]));
    setFlow('admin', chatOf(ctx), { kind: 'cert_reject', certificateId: c.id });
    await ctx.reply(`❌ «${esc(c.title)}» (${esc(c.ownerName)}) — rad etish sababini yozing (egasiga ko‘rinadi):`, { parse_mode: 'HTML', reply_markup: cancelKeyboard() });
  });

  // ---------------- Announcements ----------------
  bot.hears(T.aAnnounce, async (ctx) => {
    const kb = new InlineKeyboard()
      .text('Hammaga', 'an:a:all')
      .text('O‘quvchilarga', 'an:a:students')
      .row()
      .text('Ota-onalarga', 'an:a:parents')
      .text('O‘qituvchilarga', 'an:a:teachers')
      .row()
      .text('Bitta sinfga (o‘quvchi + ota-ona)', 'an:p:0');
    await ctx.reply('📢 E’lon kimga yuboriladi?', { reply_markup: kb });
  });

  bot.callbackQuery(/^an:a:(all|students|parents|teachers)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    setFlow('admin', chatOf(ctx), { kind: 'ann', step: 'title', audience: ctx.match[1] as Audience });
    await ctx.reply('E’lon sarlavhasini yozing:', { reply_markup: cancelKeyboard() });
  });

  bot.callbackQuery(/^an:p:(\d{1,3})$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const page = Number(ctx.match[1]);
    await classGrid(ctx, 'an', page, '📢 Qaysi sinfga?', page > 0 || ctx.callbackQuery.message?.text === '📢 Qaysi sinfga?');
  });

  bot.callbackQuery(new RegExp(`^an:o:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const classId = idFrom(ctx.match[1]);
    const cls = await db.query.classes.findFirst({ where: eq(classes.id, classId), columns: { name: true } });
    if (!cls) return void (await ctx.reply('Sinf topilmadi.'));
    setFlow('admin', chatOf(ctx), { kind: 'ann', step: 'title', audience: 'class', classId });
    await ctx.reply(`📢 ${esc(cls.name)} sinfi — e’lon sarlavhasini yozing:`, { parse_mode: 'HTML', reply_markup: cancelKeyboard() });
  });

  bot.callbackQuery(/^an:(ok|okp)$/, async (ctx) => {
    const flow = flowOf(ctx);
    if (flow?.kind !== 'ann' || flow.step !== 'confirm') return void (await ctx.answerCallbackQuery({ text: 'Sessiya tugagan.' }));
    const isPublic = ctx.match[1] === 'okp' && flow.audience !== 'class';
    const res = await createAnnouncement(me(ctx), { title: flow.title!, body: flow.body!, audience: flow.audience, classId: flow.classId ?? null, isPublic });
    clearFlow('admin', chatOf(ctx));
    await ctx.answerCallbackQuery({ text: 'Yuborildi' });
    await ctx.editMessageText(`✅ E’lon yuborildi. Qabul qiluvchilar: ${res.recipients}${isPublic ? '\n🌐 Saytdagi «Yangiliklar» bo‘limida ham ko‘rinadi.' : ''}`);
    await ctx.reply('Asosiy menyu:', { reply_markup: menu('admin') });
  });

  bot.callbackQuery('an:no', async (ctx) => {
    clearFlow('admin', chatOf(ctx));
    await ctx.answerCallbackQuery();
    await ctx.editMessageText('E’lon bekor qilindi.');
    await ctx.reply('Asosiy menyu:', { reply_markup: menu('admin') });
  });

  // ---------------- Activity log ----------------
  async function sendAudit(ctx: BotContext, group: string, edit: boolean) {
    const { items, total } = await listAudit(15, 0, group === 'all' ? {} : { group });
    const kb = new InlineKeyboard();
    AUDIT_GROUPS.forEach(([name, g], i) => {
      if (i > 0 && i % 3 === 0) kb.row();
      kb.text(g === group ? `• ${name}` : name, `au:${g}`);
    });
    const title = `🧾 <b>So‘nggi amallar</b>${group === 'all' ? '' : ` — ${esc(AUDIT_GROUPS.find((x) => x[1] === group)?.[0] ?? group)}`} (${total} ta)`;
    const body = items.length ? items.map((a) => `🕓 ${fmtDateTime(a.createdAt)} — <b>${esc(a.label)}</b>\n${esc(a.actorName ?? 'tizim')}`).join('\n\n') : 'Hali amallar yo‘q.';
    const text = clip(`${title}\n\n${body}`);
    if (edit) await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb });
    else await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
  }
  bot.hears(T.aAudit, (ctx) => sendAudit(ctx, 'all', false));
  bot.callbackQuery(/^au:(all|import|certificate|grade|submission|user)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await sendAudit(ctx, ctx.match[1]!, true);
  });

  // ---------------- Account search ----------------
  bot.hears(T.aSearch, async (ctx) => {
    setFlow('admin', chatOf(ctx), { kind: 'search' });
    await ctx.reply('Ism, familiya yoki login bo‘yicha qidiruv matnini yozing:', { reply_markup: cancelKeyboard() });
  });

  const userKeyboard = (u: { id: string; role: string; isActive: boolean }, selfId: string) => {
    if (u.id === selfId) return undefined;
    const kb = new InlineKeyboard().text(u.isActive ? '🚫 O‘chirish' : '✅ Faollashtirish', `us:${u.isActive ? 'off' : 'on'}:${cid(u.id)}`);
    kb.text('🔑 Parolni tiklash', `pw:${cid(u.id)}`);
    if (u.role === 'student') kb.row().text('🔗 Ota-ona uchun kod', `pcode:${cid(u.id)}`);
    return kb;
  };

  bot.callbackQuery(new RegExp(`^us:(on|off):(${CID})$`), async (ctx) => {
    const u = await updateUser(me(ctx).id, idFrom(ctx.match[2]), { isActive: ctx.match[1] === 'on' });
    await ctx.answerCallbackQuery({ text: ctx.match[1] === 'on' ? 'Faollashtirildi' : 'O‘chirildi — barcha sessiyalar yopildi' });
    if (u) await ctx.editMessageReplyMarkup({ reply_markup: userKeyboard(u, me(ctx).id) }).catch(() => undefined);
  });

  bot.callbackQuery(new RegExp(`^pw:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply('Parol tiklansinmi? Eski parol va barcha sessiyalar bekor bo‘ladi, yangi vaqtinchalik parol shu yerda ko‘rsatiladi.', {
      reply_markup: new InlineKeyboard().text('🔑 Ha, tiklash', `pwy:${ctx.match[1]}`).text('Yo‘q', 'dismiss'),
    });
  });

  bot.callbackQuery(new RegExp(`^pwy:(${CID})$`), async (ctx) => {
    const userId = idFrom(ctx.match[1]);
    if (userId === me(ctx).id) return void (await ctx.answerCallbackQuery({ text: 'O‘z parolingizni sayt orqali almashtiring.', show_alert: true }));
    const { temporaryPassword } = await resetPassword(me(ctx).id, userId);
    await ctx.answerCallbackQuery({ text: 'Parol tiklandi' });
    await ctx.editMessageReplyMarkup().catch(() => undefined);
    await ctx.reply(`🔑 Yangi vaqtinchalik parol: <code>${esc(temporaryPassword)}</code>\nBirinchi kirishda almashtiriladi. Parolni egasiga shaxsan bering va bu xabarni o‘chiring.`, {
      parse_mode: 'HTML',
      protect_content: true,
    });
  });

  bot.callbackQuery(new RegExp(`^pcode:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const { code, expiresAt, studentName } = await issueParentCode(me(ctx).id, idFrom(ctx.match[1]));
    await ctx.reply(
      `🔗 <b>${esc(studentName)}</b> — ota-ona uchun bog‘lash kodi:\n<code>${esc(code)}</code>\nBir martalik, ${fmtDateTime(expiresAt)} gacha amal qiladi. Avvalgi ishlatilmagan kodlar bekor qilindi.\nKodni faqat ota-onaga shaxsan bering.`,
      { parse_mode: 'HTML', protect_content: true },
    );
  });

  // ---------------- Text steps ----------------
  bot.on('message:text', async (ctx, next) => {
    const flow = flowOf(ctx);
    if (!flow) return next();
    const text = ctx.message.text.trim();

    if (flow.kind === 'search') {
      clearFlow('admin', chatOf(ctx));
      if (text.length < 2) return void (await ctx.reply('Kamida 2 ta harf yozing.', { reply_markup: menu('admin') }));
      const { items, total } = await listUsers({ q: text.slice(0, 60), limit: 10, offset: 0 });
      if (items.length === 0) return void (await ctx.reply('Hech kim topilmadi.', { reply_markup: menu('admin') }));
      await ctx.reply(`Topildi: ${total}${total > 10 ? ' (birinchi 10 tasi; aniqroq yozing)' : ''}`, { reply_markup: menu('admin') });
      for (const u of items) {
        await ctx.reply(
          `<b>${esc(u.fullName)}</b>\n${ROLE_LABEL[u.role]} · ${esc(u.login)}${u.className ? ` · ${esc(u.className)}` : ''}\n${u.isActive ? '🟢 faol' : '🔴 o‘chirilgan'}${u.lastLoginAt ? ` · oxirgi kirish: ${fmtDateTime(u.lastLoginAt)}` : ' · hali kirmagan'}`,
          { parse_mode: 'HTML', reply_markup: userKeyboard(u, me(ctx).id) },
        );
      }
      return;
    }

    if (flow.kind === 'ann') {
      if (flow.step === 'title') {
        if (text.length < 3 || text.length > 160) return void (await ctx.reply('Sarlavha 3–160 belgi bo‘lsin.'));
        setFlow('admin', chatOf(ctx), { ...flow, step: 'body', title: text });
        return void (await ctx.reply('E’lon matnini yozing:'));
      }
      if (flow.step === 'body') {
        if (text.length < 3 || text.length > 4000) return void (await ctx.reply('Matn 3–4000 belgi bo‘lsin.'));
        setFlow('admin', chatOf(ctx), { ...flow, step: 'confirm', body: text });
        const kb = new InlineKeyboard().text('✅ Yuborish', 'an:ok');
        if (flow.audience !== 'class') kb.row().text('🌐 Yuborish va saytda chiqarish', 'an:okp');
        kb.row().text('✖️ Bekor', 'an:no');
        return void (await ctx.reply(clip(`<b>${esc(flow.title)}</b>\n${esc(text)}\n\nYuborilsinmi?`), { parse_mode: 'HTML', reply_markup: kb }));
      }
      return void (await ctx.reply('Yuqoridagi tugmalardan birini bosing.'));
    }

    if (flow.kind === 'cert_reject') {
      if (text.length < 3 || text.length > 500) return void (await ctx.reply('Sabab 3–500 belgi bo‘lsin.'));
      const c = await reviewCertificate(me(ctx), flow.certificateId, { status: 'rejected', note: text });
      clearFlow('admin', chatOf(ctx));
      return void (await ctx.reply(`❌ Rad etildi: <b>${esc(c.title)}</b> — ${esc(c.ownerName)}. Egasiga sabab bilan xabar yuborildi.`, { parse_mode: 'HTML', reply_markup: menu('admin') }));
    }

    if (flow.kind === 'import')
      return void (await ctx.reply(flow.pending ? 'Yuqoridagi tugmalardan fayl turini tanlang.' : 'Faylni yuboring (Excel, CSV, PDF yoki rasm) yoki «✖️ Bekor qilish» ni bosing.'));
    return next();
  });

  registerShared(kit);
}
