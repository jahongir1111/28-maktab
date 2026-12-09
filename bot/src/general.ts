import { Bot, InlineKeyboard, type Context } from 'grammy';
import type { UserFromGetMe } from 'grammy/types';
import type { Role } from '@m28/core/db/schema.js';
import { botUsernames } from '@m28/core/services/bots.js';
import { telegramCodeRole } from '@m28/core/services/linking.js';
import { getSchoolProfile } from '@m28/core/services/school.js';
import { platformBrand } from '@m28/core/services/branding.js';
import { BRAND, GENERAL_TITLE, ROLE_ICON, ROLE_LABEL } from './brand.js';
import { env } from './config.js';
import { esc } from './format.js';
import { TELEGRAM_TIMEOUT_SECONDS } from './handlers.js';
import { buttonUrl, tidyMarkup } from './ui.js';
import { accountVerification } from './account-verify.js';
import { languageTransformer, sourceLabel } from './language.js';

export { buttonUrl };

/**
 * The fifth bot (§29 «General support bot»): TELEGRAM_BOT_TOKEN while every role has a bot of its own.
 * It answers anyone — help, how accounts are opened, signing in, passwords, linking Telegram — and
 * sends a person on to their role's bot: a link code from the website («Telegramni ulash») becomes a
 * button that opens the right bot with that code. It shows no school records, asks for nothing
 * personal and links no account itself (the role bot does, so its notifications can reach the person).
 */

/** Role bots in the order most people need them. */
const ORDER: Role[] = ['student', 'parent', 'teacher', 'admin'];
/** A link code as the website issues it (services/linking.ts). */
const CODE = /^[A-Za-z0-9_-]{8,64}$/;

type Usernames = () => Promise<Partial<Record<Role, string>>>;
export type GeneralOptions = { botInfo?: UserFromGetMe; apiRoot?: string; usernames?: Usernames; origin?: string };

export function buildGeneralBot(token: string, opts: GeneralOptions = {}): Bot<Context> {
  const usernames = opts.usernames ?? botUsernames;
  const origin = (opts.origin ?? env.PUBLIC_ORIGIN).replace(/\/+$/, '');
  const bot = new Bot<Context>(token, { ...(opts.botInfo ? { botInfo: opts.botInfo } : {}), client: { apiRoot: opts.apiRoot ?? env.TELEGRAM_API_ROOT, timeoutSeconds: TELEGRAM_TIMEOUT_SECONDS } });
  // Keyboards without empty rows (Telegram rejects them), as in the role bots.
  bot.api.config.use((prev, method, payload, signal) => prev(method, tidyMarkup(payload), signal));
  // The person's language (language.ts): what is sent, and Cyrillic button presses back to their labels.
  bot.api.config.use(languageTransformer);
  bot.use(async (ctx, next) => {
    const pressed = ctx.message?.text ? await sourceLabel(ctx.message.text) : undefined;
    if (pressed && ctx.message) ctx.message.text = pressed;
    await next();
  });
  bot.use(async (ctx, next) => {
    // Private chats only: nothing about the school goes into groups.
    if (ctx.chat && ctx.chat.type !== 'private') return;
    await next();
  });
  // Linking a person's own Telegram (deep link «v_…», login/phone, code) — this bot's own job.
  bot.use(accountVerification());

  const site = buttonUrl(origin);
  const siteLine = site ? '' : `\nSayt manzili: ${esc(origin)}`;
  const back = () => new InlineKeyboard().text('⬅️ Menyu', 'g:menu');

  const menu = () => {
    const kb = new InlineKeyboard()
      .text('🔗 Telegramni ulash', 'g:link')
      .text('🤖 Rol botlari', 'g:bots')
      .row()
      .text('📝 Hisob qanday ochiladi', 'g:account')
      .row()
      .text('🔑 Kirish va parol', 'g:access')
      .text('☎️ Aloqa', 'g:contact');
    if (site) kb.row().url('🌐 Saytni ochish', site);
    return kb;
  };
  const welcome = async () => {
    // The platform's own name («28-Global Maktab», changed only by its owner) — never one school's name.
    const platform = await platformBrand().catch(() => null);
    return (
      `🏫 <b>${esc(GENERAL_TITLE)}</b>\n` +
      `${esc(platform?.name || BRAND)} raqamli maktab platformasining yordam boti.\n\n` +
      'Bu yerda: hisob qanday ochilishi, saytga va ilovaga kirish, parolni tiklash va Telegramni ulash. ' +
      'Dars jadvali, baholar, vazifalar va xabarlar — o‘z rolingiz botida («🤖 Rol botlari»).\n\n' +
      'Saytdagi «Telegramni ulash» kodini shu yerga yuborsangiz, sizni kerakli botga yo‘naltiraman.'
    );
  };

  const botsText = async () => {
    const names = await usernames().catch(() => ({}) as Partial<Record<Role, string>>);
    const lines = ORDER.map((role) => `${ROLE_ICON[role]} ${esc(ROLE_LABEL[role])}: ${names[role] ? `@${esc(names[role])}` : 'hozir ishlamayapti'}`);
    const kb = new InlineKeyboard();
    for (const role of ORDER) if (names[role]) kb.url(`${ROLE_ICON[role]} ${ROLE_LABEL[role]} boti`, `https://t.me/${names[role]}`).row();
    kb.text('⬅️ Menyu', 'g:menu');
    return {
      text: `🤖 <b>Rol botlari</b>\n${lines.join('\n')}\n\nHar bir bot faqat o‘z rolidagi hisob ulanganda ishlaydi — avval «🔗 Telegramni ulash».`,
      kb,
    };
  };

  const PAGES: Record<string, () => Promise<string> | string> = {
    link: () =>
      '🔗 <b>Telegramni ulash</b>\n' +
      '1) Saytga (yoki ilovaga) login va parolingiz bilan kiring\n' +
      '2) Saytda «Profil va Telegram» → «Telegramni ulash» (ilovada «Ko‘proq → Telegram bot»)\n' +
      '3) «Telegramda ochish» tugmasi sizni o‘z rolingiz botiga olib boradi — «Start» ni bosing.\n\n' +
      'Kodni shu yerga yuborsangiz ham bo‘ladi: qaysi bot uchunligini aniqlab, tugma bilan o‘sha botga yo‘naltiraman. ' +
      'Kod 15 daqiqa va bir marta amal qiladi; uni boshqalarga bermang.' +
      siteLine,
    account: () =>
      '📝 <b>Hisob qanday ochiladi</b>\n' +
      'Hisoblarni maktab ma’muriyati ochadi — o‘zingiz ro‘yxatdan o‘tmaysiz:\n' +
      '• O‘quvchi va o‘qituvchi — login va vaqtinchalik parolni sinf rahbari yoki ma’muriyatdan olasiz (login varaqasi).\n' +
      '• Ota-ona — hisobni ma’muriyat ochadi; farzandingizni bog‘lash uchun ma’muriyat bir martalik kod beradi ' +
      '(saytda «Farzandlarim» → kod bilan bog‘lash).\n\n' +
      'Birinchi kirishda parolni o‘zingiz almashtirasiz. Shundan so‘ng «🔗 Telegramni ulash».',
    access: () =>
      '🔑 <b>Kirish va parol</b>\n' +
      `• Saytga kirish: ${site ? 'pastdagi «🌐 Saytni ochish»' : esc(`${origin}/login`)} — login va parol bilan.\n` +
      '• Parolni unutsangiz — sinf rahbari yoki maktab ma’muriyatiga ayting: ular tiklashni boshlaydi va yangi vaqtinchalik parol beradi. ' +
      'Parolingizni hech kim, hatto ma’muriyat ham ko‘ra olmaydi.\n' +
      '• Parol, SMS kod yoki ulash kodini hech kimga (shu jumladan botlarga yozishmada) aytmang — maktab xodimlari ularni so‘ramaydi.',
    contact: async () => {
      const s = await getSchoolProfile().catch(() => null);
      const rows = [
        s?.phone ? `📞 Telefon: ${esc(s.phone)}` : null,
        s?.email ? `✉️ Email: ${esc(s.email)}` : null,
        s?.address ? `📍 Manzil: ${esc(s.address)}` : null,
        s?.workingHours ? `🕘 Ish vaqti: ${esc(s.workingHours)}` : null,
        s?.telegramChannel ? `📢 Kanal: ${esc(s.telegramChannel)}` : null,
      ].filter(Boolean);
      return `☎️ <b>Aloqa — ${esc(s?.name || BRAND)}</b>\n${rows.length ? rows.join('\n') : 'Aloqa ma’lumotlari hali kiritilmagan — maktab ma’muriyatiga murojaat qiling.'}`;
    },
  };

  const showMenu = async (ctx: Context) => {
    await ctx.reply(await welcome(), { parse_mode: 'HTML', reply_markup: menu() });
  };

  /**
   * A link code: the button opens the bot of the code's role with the same code. False when it is no
   * valid code and `quiet` (an ordinary word that only looks like one): the caller shows the menu.
   */
  const routeCode = async (ctx: Context, code: string, quiet = false): Promise<boolean> => {
    const role = await telegramCodeRole(code);
    if (!role) {
      if (quiet) return false;
      await ctx.reply('Bu kod noto‘g‘ri yoki muddati o‘tgan (kod 15 daqiqa va bir marta amal qiladi). Saytda «Profil va Telegram» → «Telegramni ulash» dan yangi kod oling.', {
        reply_markup: back(),
      });
      return true;
    }
    const username = (await usernames().catch(() => ({}) as Partial<Record<Role, string>>))[role];
    if (!username) {
      await ctx.reply(`Bu kod ${ROLE_ICON[role]} ${ROLE_LABEL[role]} boti uchun, lekin u hozir ishlamayapti. Birozdan so‘ng qayta urinib ko‘ring yoki maktab ma’muriyatiga ayting.`, {
        reply_markup: back(),
      });
      return true;
    }
    await ctx.reply(`Bu kod ${ROLE_ICON[role]} <b>${esc(ROLE_LABEL[role])}</b> boti uchun. Tugmani bosing — bot ochiladi, «Start» dan so‘ng hisobingiz ulanadi.`, {
      parse_mode: 'HTML',
      reply_markup: new InlineKeyboard().url(`${ROLE_ICON[role]} ${ROLE_LABEL[role]} botini ochish`, `https://t.me/${username}?start=${code}`),
    });
    return true;
  };

  bot.command('start', async (ctx) => {
    const payload = ctx.match.trim();
    if (payload && CODE.test(payload)) {
      await routeCode(ctx, payload);
      return;
    }
    await showMenu(ctx);
  });
  bot.command(['menu', 'help', 'yordam'], showMenu);
  bot.command('botlar', async (ctx) => {
    const { text, kb } = await botsText();
    await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
  });
  bot.callbackQuery(/^g:(menu|link|bots|account|access|contact)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const page = ctx.match[1]!;
    if (page === 'menu') return showMenu(ctx);
    if (page === 'bots') {
      const { text, kb } = await botsText();
      await ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
      return;
    }
    await ctx.reply(await PAGES[page]!(), { parse_mode: 'HTML', reply_markup: back() });
  });
  // Any other button (an old message, forged data): answered, nothing else happens.
  bot.on('callback_query:data', (ctx) => ctx.answerCallbackQuery({ text: 'Bu tugma eskirgan — /start' }));
  bot.on('message:text', async (ctx) => {
    const text = ctx.message.text.trim();
    // A pasted code is explained even when wrong; a plain word that merely looks like one gets the menu.
    const codeLike = /[\d_-]/.test(text) || (/[a-z]/.test(text) && /[A-Z]/.test(text.slice(1)));
    if (CODE.test(text) && (await routeCode(ctx, text, !codeLike))) return;
    await showMenu(ctx);
  });
  // Photos, files, stickers…: the menu (nothing is stored).
  bot.on('message', showMenu);
  return bot;
}
