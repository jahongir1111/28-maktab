/**
 * Parents' meetings in the role bots (docs/LIVE.md): the parent answers an invitation with «Qatnashaman» or
 * «Bandman» right under the message, sees the class's meetings and joins from the button (the meeting's
 * page on the platform opens the live room). Teachers and the administrator see the meetings they hold
 * with the answers so far; a meeting is set on the website or in the app («Ota-onalar majlisi»).
 * Callback data is never trusted: every answer goes through the same service and checks as the website.
 */
import { InlineKeyboard } from 'grammy';
import type { InlineKeyboardButton } from 'grammy/types';
import { fmtUzDay } from '@m28/core/lib/time.js';
import { listMeetings, RSVP_LABEL, rsvpMeeting } from '@m28/core/services/meetings.js';
import { env } from '../config.js';
import { esc } from '../format.js';
import type { BotContext, BotKit } from '../handlers.js';
import { buttonUrl, CID, cid, label, T } from '../ui.js';
import { idFrom, me } from './shared.js';

const site = (path: string) => `${env.PUBLIC_ORIGIN.replace(/\/+$/, '')}${path}`;
const RSVP_ICON = { pending: '❔', going: '✅', busy: '🚫' } as const;
const STATUS_ICON: Record<string, string> = { scheduled: '🕒', live: '🔴', ended: '⚪️', cancelled: '✖️' };

/** «✅ Qatnashaman» / «🚫 Bandman» for one meeting; the chosen one is marked. */
export function rsvpButtons(meetingId: string, chosen: 'pending' | 'going' | 'busy' = 'pending'): InlineKeyboardButton[] {
  const mark = (k: 'going' | 'busy') => (chosen === k ? ' ✔️' : '');
  return [
    { text: `✅ Qatnashaman${mark('going')}`, callback_data: `mt:g:${cid(meetingId)}` },
    { text: `🚫 Bandman${mark('busy')}`, callback_data: `mt:b:${cid(meetingId)}` },
  ];
}

async function sendMeetings(ctx: BotContext) {
  const who = me(ctx);
  const { items } = await listMeetings(who, { scope: 'upcoming', limit: 10 });
  const parent = who.role === 'parent';
  const head = '👪 <b>Ota-onalar majlisi</b>';
  if (!items.length) {
    const hint = parent
      ? 'Yaqin kunlarda majlis yo‘q. Maktab majlis belgilaganda shu yerga xabar keladi.'
      : 'Yaqin kunlarda majlis yo‘q. Majlisni sayt yoki ilovada «Ota-onalar majlisi» bo‘limida belgilang.';
    return void (await ctx.reply(`${head}\n\n${hint}`, { parse_mode: 'HTML' }));
  }
  const kb = new InlineKeyboard();
  const lines = [head, ''];
  let extra = '';
  for (const m of items) {
    const answers = m.rsvpCounts ? ` · ✅ ${m.rsvpCounts.going} · 🚫 ${m.rsvpCounts.busy} · ❔ ${m.rsvpCounts.pending}` : '';
    const mine = parent && m.myRsvp ? `\n    Javobingiz: ${RSVP_ICON[m.myRsvp]} ${RSVP_LABEL[m.myRsvp]}` : '';
    lines.push(
      `${STATUS_ICON[m.status] ?? '•'} <b>${esc(m.className)} — ${esc(m.topic)}</b>\n    ${fmtUzDay(m.startsAt)}, ${m.time} · ${m.durationMin} daqiqa · ${esc(m.statusLabel)}${answers}${mine}${m.recordingPlanned ? '\n    ⏺ Yozib olinadi (oldindan e’lon qilingan)' : ''}`,
    );
    const page = site(`/app/meetings/${m.id}`);
    const url = buttonUrl(page);
    const name = label(`${m.className}: ${m.topic}`, 30);
    if (parent && m.status === 'scheduled') kb.row(...rsvpButtons(m.id, m.myRsvp ?? 'pending'));
    if (url) kb.url(`${m.status === 'live' ? '🔴 Majlisga qo‘shilish' : '🎥 Majlis sahifasi'} — ${name}`, url).row();
    else extra += `\n${esc(name)}: ${esc(page)}`;
  }
  await ctx.reply(lines.join('\n') + extra, { parse_mode: 'HTML', reply_markup: kb.inline_keyboard.length ? kb : undefined, link_preview_options: { is_disabled: true } });
}

export function registerMeetings({ bot, role }: BotKit) {
  if (role !== 'parent' && role !== 'teacher' && role !== 'admin') return;
  bot.hears(T.meetings, sendMeetings);
  bot.command('majlis', sendMeetings);

  if (role !== 'parent') return;
  // The answer under an invitation (or in the list): recorded, then the buttons show the choice.
  bot.callbackQuery(new RegExp(`^mt:(g|b):(${CID})$`), async (ctx) => {
    const id = idFrom(ctx.match[2]);
    const choice = ctx.match[1] === 'g' ? 'going' : 'busy';
    const res = await rsvpMeeting(me(ctx), id, choice);
    await ctx.answerCallbackQuery({ text: `Javobingiz qayd etildi: ${res.label}` });
    const rows = ctx.callbackQuery.message?.reply_markup?.inline_keyboard;
    if (!rows) return;
    const marked = rows.map((row) => {
      const ours = row.some((b) => 'callback_data' in b && (b.callback_data === `mt:g:${cid(id)}` || b.callback_data === `mt:b:${cid(id)}`));
      return ours ? rsvpButtons(id, choice) : row;
    });
    await ctx.editMessageReplyMarkup({ reply_markup: { inline_keyboard: marked } }).catch(() => undefined);
  });
}
