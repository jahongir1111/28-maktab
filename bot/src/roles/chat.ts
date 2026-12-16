/**
 * Chat in the role bots (core services/chat.ts): «💬 Chat» lists the conversations with unread counts, a
 * conversation shows its last messages, «✍️ Javob yozish» turns the next text messages into replies. A new
 * message arrives as an alert with the same reply button (registry.ts). Starting a conversation stays on
 * the website and in the app, where the list of people one may write to is shown.
 * Callback data is never trusted: every action goes through the same service and checks as the website.
 */
import { InlineKeyboard } from 'grammy';
import { getConversation, listConversations, markRead, sendMessage } from '@m28/core/services/chat.js';
import { env } from '../config.js';
import { clearFlow, getFlow, setFlow } from '../flow.js';
import { clip, esc } from '../format.js';
import type { BotContext, BotKit } from '../handlers.js';
import { buttonUrl, CID, cid, menu, T } from '../ui.js';
import { idFrom, me } from './shared.js';

const site = (path: string) => `${env.PUBLIC_ORIGIN.replace(/\/+$/, '')}${path}`;
const TZ = 'Asia/Tashkent';
const hm = (d: Date | string) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(d));
const ROLE_NAME: Record<string, string> = { admin: 'Ma’muriyat', teacher: 'O‘qituvchi', parent: 'Ota-ona' };

/** The buttons under a chat alert or a conversation: reply here, or open it on the website. */
export function chatButtons(conversationId: string): InlineKeyboard {
  const kb = new InlineKeyboard().text('✍️ Javob yozish', `ch:r:${cid(conversationId)}`);
  const url = buttonUrl(site(`/app/chat/${conversationId}`));
  if (url) kb.url('🌐 Saytda ochish', url);
  return kb;
}

async function sendList(ctx: BotContext) {
  const { items, unread } = await listConversations(me(ctx));
  const head = `💬 <b>Chat</b>${unread ? ` — ${unread} ta o‘qilmagan` : ''}`;
  if (!items.length) {
    const url = buttonUrl(site('/app/chat'));
    return void (await ctx.reply(`${head}\n\nHali suhbat yo‘q. Yangi suhbatni sayt yoki ilovadagi «Chat» bo‘limida boshlang — bu yerda javob yozishingiz mumkin bo‘ladi.`, {
      parse_mode: 'HTML',
      reply_markup: url ? new InlineKeyboard().url('🌐 Chatni ochish', url) : undefined,
    }));
  }
  const kb = new InlineKeyboard();
  for (const c of items.slice(0, 12)) {
    const name = c.other?.fullName ?? 'O‘chirilgan foydalanuvchi';
    kb.text(`${c.unread ? `🔵 ${c.unread} · ` : ''}${clip(name, 40)}`, `ch:o:${cid(c.id)}`).row();
  }
  await ctx.reply(`${head}\n\nSuhbatni tanlang:`, { parse_mode: 'HTML', reply_markup: kb });
}

async function showConversation(ctx: BotContext, conversationId: string) {
  const who = me(ctx);
  const c = await getConversation(who, conversationId, { limit: 10 });
  const name = c.other?.fullName ?? 'O‘chirilgan foydalanuvchi';
  const lines = [`💬 <b>${esc(name)}</b> · ${ROLE_NAME[c.other?.role ?? ''] ?? ''}${c.about ? `\n<i>${esc(c.about)}</i>` : ''}`, ''];
  if (!c.messages.length) lines.push('Suhbat hozircha bo‘sh.');
  for (const m of c.messages) {
    // Pictures, files, voice messages and round videos are opened on the website or in the app; here — their kind.
    const label = { image: '🖼 Rasm', file: '📎 Fayl', voice: '🎤 Ovozli xabar', video: '🎬 Video', video_note: '⏺ Dumaloq video' }[m.kind as string];
    const text = m.deleted ? '<i>Xabar o‘chirildi</i>' : `${label ? `<i>${label}</i>${m.text ? ' ' : ''}` : ''}${esc(clip(m.text ?? '', 600))}`;
    lines.push(`${m.mine ? '🟦 <b>Siz</b>' : `⬜️ <b>${esc(name.split(' ')[1] ?? name)}</b>`} · ${hm(m.createdAt)}\n${text}`);
  }
  if (!c.canWrite) lines.push('', '🔒 Bu suhbatga endi yozib bo‘lmaydi (bog‘lanish yoki hisob holati o‘zgargan).');
  await markRead(who, c.id);
  await ctx.reply(clipHtml(lines.join('\n')), { parse_mode: 'HTML', reply_markup: c.canWrite ? chatButtons(c.id) : undefined });
}

/** Telegram's limit is 4096 characters: drop the oldest messages first. */
function clipHtml(html: string): string {
  if (html.length <= 4000) return html;
  const parts = html.split('\n');
  while (parts.join('\n').length > 4000 && parts.length > 3) parts.splice(2, 2);
  return parts.join('\n');
}

export function registerChat({ bot, role }: BotKit) {
  if (role !== 'parent' && role !== 'teacher' && role !== 'admin') return;
  bot.hears(T.chat, sendList);
  bot.command('chat', sendList);

  bot.callbackQuery(new RegExp(`^ch:o:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    await showConversation(ctx, idFrom(ctx.match[1]));
  });
  bot.callbackQuery(new RegExp(`^ch:r:(${CID})$`), async (ctx) => {
    const id = idFrom(ctx.match[1]);
    const c = await getConversation(me(ctx), id, { limit: 1 });
    if (!c.canWrite) return void (await ctx.answerCallbackQuery({ text: 'Bu suhbatga endi yozib bo‘lmaydi', show_alert: true }));
    await ctx.answerCallbackQuery();
    setFlow(role, ctx.chat!.id, { kind: 'chat', conversationId: id });
    await ctx.reply(`✍️ <b>${esc(c.other?.fullName ?? '')}</b> uchun xabaringizni yozing.\nHar bir xabar darhol yuboriladi. Tugatish — «${T.cancel}».`, {
      parse_mode: 'HTML',
      reply_markup: { keyboard: [[{ text: T.cancel }]], resize_keyboard: true },
    });
  });

  // While replying: each text message goes to the conversation (menu buttons and commands leave the mode).
  bot.on('message:text', async (ctx, next) => {
    const flow = getFlow(role, ctx.chat.id);
    if (flow?.kind !== 'chat' || ctx.message.text.startsWith('/') || Object.values(T).includes(ctx.message.text as never)) return next();
    try {
      await sendMessage(me(ctx), flow.conversationId, ctx.message.text);
      setFlow(role, ctx.chat.id, flow); // keep the reply mode alive while the conversation goes on
      await ctx.reply('✅ Yuborildi.', { reply_parameters: { message_id: ctx.message.message_id }, reply_markup: { keyboard: [[{ text: T.cancel }]], resize_keyboard: true } });
    } catch (err) {
      clearFlow(role, ctx.chat.id);
      const message = err instanceof Error ? err.message : 'Yuborib bo‘lmadi';
      await ctx.reply(`⚠️ ${message}`, { reply_markup: menu(role) });
    }
  });
}
