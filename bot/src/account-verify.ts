/**
 * The account bot's own job (TELEGRAM_BOT_TOKEN, @user28_cod_bot): linking a person's Telegram to
 * their 28-Global maktab account (packages/core/src/services/telegram-identity.ts).
 *
 *   site «Telegram akkauntini bog‘lash» → t.me/<bot>?start=v_<token> → the bot asks for the login or the
 *   registered phone (never the password) → a 6-digit code here → typed back on the signed-in page.
 *
 * Installed in front of everything else of the bot; whatever is not part of an open attempt passes on
 * to the school menus. Codes and what people type are never logged.
 */
import { Composer, Keyboard, type Context } from 'grammy';
import {
  activeVerificationFor,
  cancelVerificationFromBot,
  claimTelegramVerification,
  identifyForVerification,
  VERIFY_START_PREFIX,
  type IdentifyResult,
} from '@m28/core/services/telegram-identity.js';
import { esc } from './format.js';
import { knowLabels } from './language.js';

const SHARE = '📱 Raqamni yuborish';
const CANCEL = '❌ Bekor qilish';
knowLabels([SHARE, CANCEL]);
const askKeyboard = () => new Keyboard().requestContact(SHARE).row().text(CANCEL).resized().oneTime();
const removeKeyboard = { remove_keyboard: true } as const;

export const ASK_IDENTITY =
  '🔐 <b>28-Global maktab akkauntini tasdiqlash</b>\n\n' +
  'Akkauntingizni aniqlash uchun quyidagilardan birini yuboring:\n' +
  '• 28-Global maktab <b>loginingiz</b> (masalan, <code>familiya.ism</code>), yoki\n' +
  `• maktabda yozilgan <b>telefon raqamingiz</b> — pastdagi «${SHARE}» tugmasi bilan yoki yozib.\n\n` +
  '🔒 Parolingizni hech qachon yubormang — bot uni so‘ramaydi.';

const CLAIM_FAIL: Record<string, string> = {
  invalid: 'Havola noto‘g‘ri. Saytda yoki ilovada Profil → «Telegram akkauntini bog‘lash» tugmasini qayta bosing.',
  expired: 'Havolaning muddati tugagan (15 daqiqa). Saytda yoki ilovada «Telegram akkauntini bog‘lash» ni qaytadan bosing.',
  used: 'Bu havola allaqachon ishlatilgan. Kerak bo‘lsa, saytda qaytadan boshlang.',
  other_telegram: 'Bu havola boshqa Telegram akkauntida ochilgan. Saytdan yangi havola oling.',
  telegram_taken: 'Bu Telegram akkaunti boshqa 28-Global maktab akkauntiga ulangan. Avval o‘sha akkauntda Profil → «Telegram’ni uzish» ni bosing.',
};

/** Code message: the wording asked for by the school, plus how long it lives. */
export function codeMessage(code: string): string {
  return (
    `Tasdiqlash kodingiz: <code>${esc(code)}</code>\n\n` +
    '28-Global maktab saytiga yoki mobil ilovaga qayting va ushbu kodni tasdiqlash maydoniga kiriting.\n\n' +
    '⏳ Kod 5 daqiqa amal qiladi va bir marta ishlaydi. Uni hech kimga bermang.'
  );
}

function failText(r: Exclude<IdentifyResult, { ok: true }>): string {
  const left = r.attemptsLeft !== undefined ? ` (yana ${r.attemptsLeft} ta urinish)` : '';
  switch (r.reason) {
    case 'not_found':
      return `❗️ Bunday login yoki telefon raqamli akkaunt topilmadi. Tekshirib, qayta yuboring${left}.`;
    case 'mismatch':
      return `❗️ Bu ma’lumot saytda tasdiqlashni boshlagan akkauntga mos kelmadi. O‘z akkauntingizning login yoki telefonini yuboring${left}.`;
    case 'not_own_contact':
      return `Faqat o‘zingizning raqamingizni «${SHARE}» tugmasi bilan yuboring.`;
    case 'locked':
      return '⛔️ Urinishlar tugadi. Saytda yoki ilovada «Telegram akkauntini bog‘lash» ni qaytadan bosing.';
    case 'limit':
      return 'Bu tasdiqlash uchun kodlar soni tugadi. Saytda yoki ilovada qaytadan boshlang.';
    default:
      return 'Faol tasdiqlash yo‘q. Saytda yoki ilovada «Telegram akkauntini bog‘lash» ni bosing.';
  }
}

/** «+998 90 123-45-67», «901234567» → phone; anything else is taken for a login. */
const looksLikePhone = (s: string) => /^[+\d][\d\s()-]{6,20}$/.test(s) && s.replace(/\D/g, '').length >= 9;

async function answer(ctx: Context, result: IdentifyResult) {
  if (result.ok) {
    await ctx.reply(`Rahmat${result.firstName ? `, ${esc(result.firstName)}` : ''}! Akkauntingiz aniqlandi.`, { reply_markup: removeKeyboard });
    await ctx.reply(codeMessage(result.code), { parse_mode: 'HTML' });
    return;
  }
  await ctx.reply(failText(result), { parse_mode: 'HTML', ...(result.reason === 'locked' || result.reason === 'limit' ? { reply_markup: removeKeyboard } : {}) });
}

export function accountVerification(): Composer<Context> {
  const c = new Composer<Context>();

  c.command('start', async (ctx, next) => {
    const payload = typeof ctx.match === 'string' ? ctx.match.trim() : '';
    if (!payload.startsWith(VERIFY_START_PREFIX) || !ctx.from || !ctx.chat) return next();
    const res = await claimTelegramVerification(payload.slice(VERIFY_START_PREFIX.length), { id: ctx.from.id, chatId: ctx.chat.id, username: ctx.from.username ?? null });
    if (!res.ok) {
      await ctx.reply(`⚠️ ${CLAIM_FAIL[res.reason] ?? CLAIM_FAIL.invalid}`);
      return;
    }
    if (res.status === 'code_sent') {
      await ctx.reply('Kod allaqachon yuborilgan — uni saytga yoki ilovaga kiriting. Yangi kod kerak bo‘lsa, login yoki telefon raqamingizni qayta yuboring.', {
        reply_markup: askKeyboard(),
      });
      return;
    }
    await ctx.reply(ASK_IDENTITY, { parse_mode: 'HTML', reply_markup: askKeyboard() });
  });

  c.on('message:contact', async (ctx, next) => {
    if (!(await activeVerificationFor(ctx.from.id))) return next();
    const contact = ctx.message.contact;
    await answer(ctx, await identifyForVerification(ctx.from.id, { kind: 'contact', phone: contact.phone_number, contactUserId: contact.user_id }));
  });

  c.on('message:text', async (ctx, next) => {
    const text = ctx.message.text.trim();
    if (text.startsWith('/') || !(await activeVerificationFor(ctx.from.id))) return next();
    if (text === CANCEL) {
      await cancelVerificationFromBot(ctx.from.id);
      await ctx.reply('Tasdiqlash bekor qilindi. Kerak bo‘lsa, saytda qaytadan boshlang.', { reply_markup: removeKeyboard });
      return;
    }
    if (text.length > 64) {
      await ctx.reply('Faqat login yoki telefon raqamini yuboring (parol emas).');
      return;
    }
    await answer(ctx, await identifyForVerification(ctx.from.id, looksLikePhone(text) ? { kind: 'phone', value: text } : { kind: 'login', value: text }));
  });

  return c;
}
