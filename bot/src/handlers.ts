import { Bot, InlineKeyboard, InputFile, type Context, type Keyboard, type NextFunction } from 'grammy';
import type { UserFromGetMe } from 'grammy/types';
import { env } from './config.js';
import { db, withSchool } from '@m28/core/db/index.js';
import { telegramProcessedUpdates, type Role } from '@m28/core/db/schema.js';
import { AppError } from '@m28/core/lib/errors.js';
import type { UploadInput } from '@m28/core/lib/storage.js';
import { redeemTelegramCode, userForTelegram } from '@m28/core/services/linking.js';
import { queueAiQuestion, waitForAiJob } from '@m28/core/services/ai-jobs.js';
import { botTitle, givenName, ROLE_ICON, ROLE_LABEL, SECTION, SHARED_TITLE, welcomeImage } from './brand.js';
import { downloadFile, type Incoming } from './files.js';
import { ChatQueue, clearFlow, getFlow, setFlow } from './flow.js';
import { esc, markdownToPlain, markdownToTelegramHtml, splitMessage } from './format.js';
import { publicCredit } from '@m28/core/services/site-credit.js';
import { renderAnnouncements, renderNotifications } from './render.js';
import { registerAdmin } from './roles/admin.js';
import { registerMeetings } from './roles/meetings.js';
import { registerChat } from './roles/chat.js';
import { registerModules } from './roles/modules.js';
import { registerParent } from './roles/parent.js';
import { registerStudent } from './roles/student.js';
import { registerTeacher } from './roles/teacher.js';
import { menu, T, tidyMarkup, ziyoKeyboard } from './ui.js';
import { recordError } from '@m28/core/services/monitoring.js';
import { coveragePercent } from '@m28/core/i18n/translations.js';
import { effectiveLanguage, languageLabel } from '@m28/core/lib/languages.js';
import { statsFor } from '@m28/core/services/translations.js';
import { setUserLanguage } from '@m28/core/services/languages.js';
import { type Convert, converterFor, convertPayload, forgetLanguages, knowLabels, languageTransformer, rememberChat, schoolOffers, sourceLabel } from './language.js';
import { schoolAccessProblem } from '@m28/core/services/schools.js';

// Menu labels pressed in Cyrillic reach their handlers even right after a restart (language.ts).
knowLabels(Object.values(T));

export type Me = { id: string; role: Role; fullName: string };
/** `cyr`: this update is answered in «Ўзбекча (кирилл)» (language.ts). */
export type BotContext = Context & { account: Me | null; cbAnswered?: boolean; convert?: Convert | null };

/** What role modules need besides the bot itself. */
export type BotKit = {
  role: Role;
  bot: Bot<BotContext>;
  /** Downloads a file the user sent (size-limited; the token never leaves this closure). */
  download: (ctx: BotContext, file: Incoming) => Promise<UploadInput>;
  /** Asks «Ziyo» (answered by the website server); the answer replaces a «writing…» message. */
  ziyo: (ctx: BotContext, question: string, opts?: { conversationId?: string | null; contextStudentId?: string | null }) => Promise<void>;
};

const notLinkedText = (role: Role, shared = false) =>
  (shared ? `🏫 <b>${esc(SHARED_TITLE)}</b>\n\n` : `${ROLE_ICON[role]} <b>${esc(botTitle(role))}</b>\n\n`) +
  'Botdan foydalanish uchun maktab hisobingizni ulang:\n' +
  '1) 28-Global maktab ilovasi yoki saytiga login va parolingiz bilan kiring\n' +
  '2) Ilovada «Ko‘proq → Telegram bot», saytda «Profil va Telegram» → «Telegramni ulash»\n' +
  '3) «Telegramda ochish» tugmasi sizni shu botga qaytaradi — «Start» ni bosing.\n\n' +
  'Hisoblarni maktab ma’muriyati beradi.';

const welcomeText = (role: Role, fullName: string) => `${ROLE_ICON[role]} <b>Assalomu alaykum, ${esc(givenName(fullName))}!</b>\n${esc(botTitle(role))}. Kerakli bo‘limni pastdagi menyudan tanlang.`;

const HELP: Record<Role, string[]> = {
  student: [
    `📅 Bugungi darslar va 🗓 ${SECTION.schedule} — vaqt, o‘qituvchi va xona bilan`,
    `📝 ${SECTION.homework} — vazifani ochib «📤 Topshirish»: matn, rasm yoki PDF yuboring`,
    `⭐ ${SECTION.grades} va 📋 ${SECTION.attendance} — kabinetingizdagi ma’lumotlar`,
    `📚 ${SECTION.topics} — mavzular va PDF materiallar`,
    `🏅 ${SECTION.certificates} — sertifikat rasmini yoki PDF ni yuklang`,
    '📄 Hisobot — baholar, davomat va vazifalar bo‘yicha PDF',
    '🧪 Testlar — ochiq testlar va natijalar (test sayt yoki ilovada topshiriladi)',
    '🎥 Onlayn darslar — dars vaqti va «Darsga kirish» havolasi',
    '📖 Kutubxona — kitob va darsliklarni qidiring, fayl shu yerga keladi',
    '💎 Premium — obuna holati va karta orqali to‘lov arizasi',
  ],
  parent: [
    `👨‍👩‍👧 ${SECTION.children} — farzandni tanlab jadval, vazifalar (topshirilgani va izohlar), baho, davomat, mavzular, sertifikatlar va PDF hisobot`,
    '🔗 Farzandni bog‘lash — maktab bergan bir martalik kod bilan',
    '👪 Majlislar — ota-onalar majlisi: «Qatnashaman» / «Bandman», jonli majlisga qo‘shilish va yozuv',
    '🧪 Testlar va 🎥 Onlayn darslar — farzand sahifasida',
    '💎 Premium — obuna holati va to‘lov arizasi · 📖 Kutubxona',
    `📢 ${SECTION.announcements} va 🔔 ${SECTION.notifications} — maktab xabarlari`,
  ],
  teacher: [
    '✅ Davomat qilish — o‘quvchini bosib holatini o‘zgartiring, so‘ng «Saqlash»',
    '⭐ Baho qo‘yish va 📝 Vazifa berish (mavzu bilan) — o‘quvchi va ota-onalarga xabar boradi',
    `📥 ${SECTION.submissions} — kelgan javoblarni ko‘rib baho va izoh qo‘ying yoki qaytaring`,
    `📚 ${SECTION.topics} — mavzu qo‘shish va PDF material yuklash`,
    '📊 Sinf hisoboti — o‘rtacha baho, davomat, vazifalar (PDF bilan)',
    '🧪 Testlar — tuzgan testlaringiz va natijalar · 🎥 Onlayn darslar (jonli efir) · 📖 Kutubxona',
    '👪 Majlislar — siz o‘tkazadigan ota-onalar majlislari va javoblar (majlis sayt yoki ilovada belgilanadi)',
  ],
  admin: [
    `📥 ${SECTION.imports} — Excel/CSV faylni yuboring (o‘quvchilar, o‘qituvchilar, ota-onalar, dars jadvali, mavzular); PDF/rasm AI orqali o‘qiladi`,
    '🗓 Jadvallar — har bir sinf jadvali (PDF bilan)',
    `🏅 ${SECTION.certificates} — yangi sertifikatlarni tasdiqlash yoki rad etish`,
    `📈 ${SECTION.reports} — maktab va sinflar hisoboti (PDF)`,
    '💳 To‘lov arizalari — chekni ko‘rib, tasdiqlash (ikkinchi «Ha» bilan) yoki sabab bilan rad etish',
    '📊 Statistika, 📢 E’lon yuborish, 🧾 So‘nggi amallar, 🔎 Foydalanuvchi qidirish',
  ],
};

const helpText = (role: Role) =>
  [
    `${ROLE_ICON[role]} <b>${esc(botTitle(role))} — yordam</b>`,
    '',
    ...HELP[role].map((l) => `• ${esc(l)}`),
    `• ${esc('🤖 Ziyo AI — fanlar bo‘yicha savollaringizga javob beradi (sayt va ilovadagi bilan bir xil)')}`,
    '',
    '/menu — asosiy menyu · /ziyo — AI yordamchi · /til — til · /bekor — joriy amalni bekor qilish',
    'Hisobni uzish: ilovada «Ko‘proq → Telegram bot» yoki saytda «Profil va Telegram».',
  ].join('\n');

/** Telegram file_id of a bot's uploaded banner (file ids are per bot), so it is uploaded once. */
type BannerCache = { fileId: string | null };

/** Welcome message with the role's banner; falls back to plain text if the image is unavailable. */
async function replyWithBanner(ctx: BotContext, role: Role, cache: BannerCache, caption: string, reply_markup: Keyboard | { remove_keyboard: true }) {
  const cached = cache.fileId;
  const file = cached ?? welcomeImage(role);
  if (file) {
    try {
      const msg = await ctx.replyWithPhoto(cached ?? new InputFile(file), { caption, parse_mode: 'HTML', reply_markup });
      cache.fileId = msg.photo?.at(-1)?.file_id ?? cache.fileId;
      return;
    } catch (err) {
      cache.fileId = null;
      console.warn(`[bot:${role}] banner not sent:`, err instanceof Error ? err.message : err);
    }
  }
  await ctx.reply(caption, { parse_mode: 'HTML', reply_markup });
}

// ---------------- Bot factory ----------------
/** Long polling waits 30 s for updates; any other call that hangs longer than this has failed. */
export const TELEGRAM_TIMEOUT_SECONDS = 75;

/**
 * The bot of one role. With `shared` it is the role's part of the one-for-all bot
 * (TELEGRAM_BOT_TOKEN): registry.ts routes each update to the sender's role.
 */
export function buildBot(role: Role, token: string, opts: { botInfo?: UserFromGetMe; apiRoot?: string; shared?: boolean } = {}): Bot<BotContext> {
  const apiRoot = opts.apiRoot ?? env.TELEGRAM_API_ROOT;
  const shared = opts.shared === true;
  const bot = new Bot<BotContext>(token, { ...(opts.botInfo ? { botInfo: opts.botInfo } : {}), client: { apiRoot, timeoutSeconds: TELEGRAM_TIMEOUT_SECONDS } });
  const banner: BannerCache = { fileId: null };
  const queue = new ChatQueue();
  const kit: BotKit = { role, bot, download: (ctx, file) => downloadFile(ctx.api, token, file, apiRoot), ziyo: (ctx, question, opts) => askZiyo(ctx, question, opts) };
  // Keyboards are sent without empty rows (applies to ctx.api of every update as well).
  bot.api.config.use((prev, method, payload, signal) => prev(method, tidyMarkup(payload), signal));
  // …and in the person's language (language.ts): replies, notifications and the import notices alike.
  bot.api.config.use(languageTransformer);

  // 1) Private chats only — school records must never be posted into groups.
  bot.use(async (ctx, next) => {
    if (ctx.chat && ctx.chat.type !== 'private') return;
    await next();
  });

  // 2) Idempotency: Telegram may redeliver an update (webhook retries); process each update_id once.
  bot.use(async (ctx, next) => {
    const inserted = await db.insert(telegramProcessedUpdates).values({ bot: role, updateId: ctx.update.update_id }).onConflictDoNothing().returning({ id: telegramProcessedUpdates.updateId });
    if (inserted.length === 0) return;
    await next();
  });

  // 3) One update per chat at a time, so multi-step actions see a consistent state.
  bot.use((ctx, next) => queue.run(String(ctx.chat?.id ?? ctx.from?.id ?? 0), next));

  // 4) Resolve the linked school account — authorization is re-checked on every update — and work in
  //    that account's school from here on (docs/MULTI_SCHOOL.md). A school that is not active is refused.
  bot.use(async (ctx, next) => {
    const account = ctx.from ? await userForTelegram(role, ctx.from.id) : null;
    if (account) {
      const problem = schoolAccessProblem(account.schoolStatus);
      if (problem || !account.schoolId) {
        const text = problem?.message ?? 'Hisob maktabga biriktirilmagan.';
        if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text, show_alert: true }).catch(() => undefined);
        else if (!ctx.editedMessage) await ctx.reply(`⚠️ ${text}`).catch(() => undefined);
        return;
      }
      ctx.account = { id: account.id, role: account.role, fullName: account.fullName };
      // The person's language: this update's answers (pop-ups too) and their Cyrillic button presses.
      const lang = effectiveLanguage(account.language, await schoolOffers(account.schoolId));
      if (ctx.chat) rememberChat(ctx.chat.id, lang);
      ctx.convert = await converterFor(lang).catch(() => null);
      ctx.api.config.use((prev, method, payload, signal) => prev(method, ctx.convert ? convertPayload(payload, ctx.convert) : payload, signal));
      const pressed = ctx.message?.text ? await sourceLabel(ctx.message.text) : undefined;
      if (pressed && ctx.message) ctx.message.text = pressed;
      await withSchool(account.schoolId, () => next());
      return;
    }
    ctx.account = null;
    await next();
  });

  // 5) Uniform error handling: AppErrors are user-facing; anything else is logged and hidden.
  bot.use(async (ctx: BotContext, next: NextFunction) => {
    if (ctx.callbackQuery) {
      // Remember whether the button press was answered, so an error never answers it twice.
      const answer = ctx.answerCallbackQuery.bind(ctx);
      ctx.answerCallbackQuery = ((...args: Parameters<typeof answer>) => {
        ctx.cbAnswered = true;
        return answer(...args);
      }) as typeof ctx.answerCallbackQuery;
    }
    try {
      await next();
    } catch (err) {
      if (ctx.callbackQuery && !ctx.cbAnswered) await ctx.answerCallbackQuery().catch(() => undefined);
      if (err instanceof AppError) {
        await ctx.reply(`⚠️ ${esc(err.message)}`, { parse_mode: 'HTML' }).catch(() => undefined);
        return;
      }
      console.error(`[bot:${role}] error:`, err instanceof Error ? err.message : err);
      void recordError('bot', err, { path: `bot:${role}` });
      await ctx.reply('⚠️ Kutilmagan xatolik. Birozdan so‘ng qayta urinib ko‘ring.').catch(() => undefined);
    }
  });

  bot.command('start', async (ctx) => {
    const payload = ctx.match?.trim();
    if (payload) {
      const linked = await redeemTelegramCode(role, payload, ctx.from!.id, ctx.chat.id);
      ctx.account = { id: linked.userId, role, fullName: linked.fullName };
      await replyWithBanner(ctx, role, banner, `✅ <b>Hisob ulandi: ${esc(linked.fullName)}</b> (${ROLE_LABEL[role]})\nEndi bildirishnomalar shu yerga ham keladi.`, menu(role));
      return;
    }
    if (!ctx.account) return void (await replyWithBanner(ctx, role, banner, notLinkedText(role, shared), { remove_keyboard: true }));
    clearFlow(role, ctx.chat.id);
    await replyWithBanner(ctx, role, banner, welcomeText(role, ctx.account.fullName), menu(role));
  });

  bot.command('menu', async (ctx) => {
    if (!ctx.account) return void (await ctx.reply(notLinkedText(role, shared), { parse_mode: 'HTML' }));
    clearFlow(role, ctx.chat.id);
    await ctx.reply('Asosiy menyu:', { reply_markup: menu(role) });
  });

  bot.command('help', async (ctx) => {
    // «Xato yoki kamchilik?» — the platform maker's contact («Sayt yaratuvchisi»), for everyone, linked or not.
    const credit = await publicCredit().catch(() => null);
    const maker = credit?.telegram
      ? `\n\n🛠 Xato yoki kamchilik topsangiz — dasturchiga yozing: @${credit.telegram}${credit.phone ? ` · ${credit.phone}` : ''}`
      : credit?.phone
        ? `\n\n🛠 Xato yoki kamchilik topsangiz — dasturchi: ${credit.phone}`
        : '';
    if (!ctx.account) return void (await ctx.reply(`${notLinkedText(role, shared)}${esc(maker)}`, { parse_mode: 'HTML' }));
    await ctx.reply(`${helpText(role)}${esc(maker)}`, { parse_mode: 'HTML', reply_markup: menu(role) });
  });

  bot.callbackQuery('noop', (ctx) => ctx.answerCallbackQuery());

  // Interface language (the same choice as in the profile on the website and in the app).
  bot.command('til', async (ctx) => {
    if (!ctx.account) return void (await ctx.reply(notLinkedText(role, shared), { parse_mode: 'HTML' }));
    const me = await userForTelegram(role, ctx.from!.id);
    const offered = await schoolOffers(me?.schoolId ?? null);
    const current = effectiveLanguage(me?.language ?? null, offered);
    const kb = new InlineKeyboard();
    offered.forEach((code, i) => {
      kb.text(`${code === current ? '✅ ' : ''}${languageLabel(code)}`, `til:${code}`);
      if (i % 2 === 1) kb.row();
    });
    await ctx.reply(
      offered.length > 1
        ? '🌐 <b>Til</b>\nBot, sayt va ilova tanlangan tilda ishlaydi:'
        : '🌐 <b>Til</b>\nHozircha maktabingizda faqat O‘zbekcha (lotin) yoqilgan — boshqa tilni maktab ma’muriyati yoqadi.',
      { parse_mode: 'HTML', reply_markup: offered.length > 1 ? kb : undefined },
    );
  });
  bot.callbackQuery(/^til:([A-Za-z0-9-]{2,20})$/, async (ctx) => {
    if (!ctx.account) return void (await ctx.answerCallbackQuery());
    const me = await userForTelegram(role, ctx.from.id);
    const lang = await setUserLanguage({ id: ctx.account.id, schoolId: me?.schoolId ?? null }, ctx.match[1]!);
    forgetLanguages();
    if (ctx.chat) rememberChat(ctx.chat.id, lang);
    ctx.convert = await converterFor(lang).catch(() => null);
    ctx.cbAnswered = true;
    await ctx.answerCallbackQuery({ text: `${languageLabel(lang)} ✅` });
    // A language not fully translated says so (its untranslated texts stay in Uzbek) — never hidden.
    const stats = await statsFor(lang).catch(() => null);
    const note = stats?.status === 'incomplete' ? `\n⚠️ Bu tilga tarjima to‘liq emas (${coveragePercent(stats)} %) — tarjima qilinmagan matnlar o‘zbekcha (lotin) ko‘rsatiladi.` : '';
    await ctx.editMessageText(`🌐 Til: <b>${esc(languageLabel(lang))}</b>${note}`, { parse_mode: 'HTML' }).catch(() => undefined);
    await ctx.reply('Asosiy menyu:', { reply_markup: menu(role) });
  });

  // Every handler below requires a linked account of this bot's role.
  bot.use(async (ctx, next) => {
    if (!ctx.account) {
      // Updates of a live location (edited messages) from an unlinked chat: no reply each time.
      if (ctx.editedMessage) return;
      if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: 'Avval hisobingizni ulang', show_alert: true });
      else await ctx.reply(notLinkedText(role, shared), { parse_mode: 'HTML' });
      return;
    }
    await next();
  });

  // Pressing a menu button leaves any unfinished multi-step action.
  const menuLabels = new Set<string>(Object.values(T));
  bot.on('message:text', async (ctx, next) => {
    if (menuLabels.has(ctx.message.text) && ctx.message.text !== T.cancel && ctx.message.text !== T.ziyoNew) clearFlow(role, ctx.chat.id);
    await next();
  });

  // «Ziyo» — the AI assistant. The bot has no AI keys: the website server answers (same providers,
  // daily limit and conversations as the website and the app; see core services/ai-jobs.ts).
  const ziyoBusy = new Set<number>();
  async function askZiyo(ctx: BotContext, raw: string, opts: { conversationId?: string | null; contextStudentId?: string | null } = {}) {
    const chatId = ctx.chat!.id;
    if (ziyoBusy.has(chatId)) return void (await ctx.reply('⏳ Oldingi savolga javob yozilmoqda — biroz kuting.'));
    const question = raw.trim();
    if (question.length > 4000) return void (await ctx.reply('Savol 4000 belgidan oshmasin.'));
    ziyoBusy.add(chatId);
    let waiting: { message_id: number };
    let jobId: string;
    try {
      waiting = await ctx.reply('⏳ Ziyo javob yozmoqda…');
      jobId = await queueAiQuestion(ctx.account!.id, question, opts.conversationId ?? null, { contextStudentId: opts.contextStudentId ?? null });
    } catch (err) {
      ziyoBusy.delete(chatId);
      throw err;
    }
    const api = ctx.api;
    // Answers take seconds: wait in the background, so the chat stays responsive meanwhile.
    void (async () => {
      try {
        const res = await waitForAiJob(jobId);
        const current = getFlow(role, chatId);
        if (res.conversationId && current?.kind === 'ziyo') setFlow(role, chatId, { kind: 'ziyo', conversationId: res.conversationId });
        if (res.status !== 'done' || !res.answer) {
          await api.editMessageText(chatId, waiting.message_id, `⚠️ ${esc(res.errorMessage ?? 'Javob olib bo‘lmadi. Qayta urinib ko‘ring.')}`, { parse_mode: 'HTML' });
          return;
        }
        const parts = splitMessage(res.answer);
        for (const [i, part] of parts.entries()) {
          const send = async (html: boolean) => {
            const text = html ? markdownToTelegramHtml(part) : markdownToPlain(part);
            const extra = html ? ({ parse_mode: 'HTML' } as const) : {};
            if (i === 0) await api.editMessageText(chatId, waiting.message_id, text, extra);
            else await api.sendMessage(chatId, text, extra);
          };
          // Telegram rejects HTML it cannot parse: then the same text goes out without markup.
          await send(true).catch(() => send(false));
        }
      } catch (err) {
        console.error(`[bot:${role}] ziyo:`, err instanceof Error ? err.message : err);
        await api.editMessageText(chatId, waiting.message_id, '⚠️ Javob olib bo‘lmadi. Qayta urinib ko‘ring.').catch(() => undefined);
      } finally {
        ziyoBusy.delete(chatId);
      }
    })();
  }
  const openZiyo = async (ctx: BotContext) => {
    setFlow(role, ctx.chat!.id, { kind: 'ziyo', conversationId: null });
    await ctx.reply(
      '🤖 <b>Ziyo — AI yordamchi</b>\nSavolingizni yozing: fanlar, mavzular, uy vazifasini tushunish… Ziyo vazifani siz uchun bajarmaydi, balki tushuntirib beradi.\n\n«🆕 Yangi suhbat» — boshqa mavzu · «✖️ Bekor qilish» — menyuga qaytish',
      { parse_mode: 'HTML', reply_markup: ziyoKeyboard() },
    );
  };
  bot.hears(T.ziyo, openZiyo);
  bot.command('ziyo', openZiyo);
  bot.hears(T.ziyoNew, async (ctx) => {
    setFlow(role, ctx.chat.id, { kind: 'ziyo', conversationId: null });
    await ctx.reply('🆕 Yangi suhbat. Savolingizni yozing.', { reply_markup: ziyoKeyboard() });
  });
  bot.on('message:text', async (ctx, next) => {
    const flow = getFlow(role, ctx.chat.id);
    if (flow?.kind !== 'ziyo' || menuLabels.has(ctx.message.text) || ctx.message.text.startsWith('/')) return next();
    await askZiyo(ctx, ctx.message.text, { conversationId: flow.conversationId });
  });

  const cancel = async (ctx: BotContext) => {
    clearFlow(role, ctx.chat!.id);
    await ctx.reply('Bekor qilindi.', { reply_markup: menu(role) });
  };
  bot.hears(T.cancel, cancel);
  bot.command('bekor', cancel);
  bot.hears(T.ann, async (ctx) => void (await ctx.reply(await renderAnnouncements(ctx.account!), { parse_mode: 'HTML' })));
  bot.hears(T.notif, async (ctx) => void (await ctx.reply(await renderNotifications(ctx.account!), { parse_mode: 'HTML' })));

  if (role === 'student') registerStudent(kit);
  if (role === 'parent') registerParent(kit);
  if (role === 'teacher') registerTeacher(kit);
  if (role === 'admin') registerAdmin(kit);
  registerModules(kit);
  registerMeetings(kit);
  registerChat(kit);

  bot.on(['message:document', 'message:photo'], async (ctx) => {
    const hint: Record<Role, string> = {
      student: 'Faylni qayerga yuklash kerakligini tanlang: vazifani «📝 Uy vazifalari» → «📤 Topshirish», sertifikatni «🏅 Sertifikatlar» → «➕ Qo‘shish» orqali yuboring.',
      parent: 'Sertifikat yuklash uchun «👨‍👩‍👧 Farzandlarim» → farzand → «🏅 Sertifikatlar» → «➕ Qo‘shish».',
      teacher: 'PDF material yuklash uchun «📚 Mavzular» → mavzu → «📎 PDF qo‘shish»; sertifikat uchun «🏅 Sertifikatlar».',
      admin: 'Import uchun «📥 Import» tugmasini bosing.',
    };
    await ctx.reply(hint[role], { reply_markup: menu(role) });
  });
  bot.on('message', async (ctx) => {
    await ctx.reply('Menyudan bo‘lim tanlang yoki /menu yuboring.', { reply_markup: menu(role) });
  });
  bot.on('callback_query', async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'Bu tugma eskirgan. /menu yuboring.' });
  });
  return bot;
}
