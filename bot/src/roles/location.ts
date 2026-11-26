/**
 * Live location in Telegram. The student answers a parent's request and shares with Telegram's own
 * «live location» (Telegram itself shows the person that they are sharing and lets them stop it);
 * every update moves the point. The parent sees the latest point as a map in the chat — only for
 * their own child, with the child's consent and Premium. Same rules as the website and the app
 * (core services/location.ts).
 */
import { InlineKeyboard } from 'grammy';
import type { InlineKeyboardButton } from 'grammy/types';
import { AppError } from '@m28/core/lib/errors.js';
import {
  answerLocationRequest,
  answerZoneExitAsParent,
  LOCATION_CONSENT_TEXT,
  LOCATION_REQUEST_TITLE,
  parentLocationView,
  recordPosition,
  requestLocation,
  revokeLocationAsStudent,
  stopLocationAsParent,
  studentLocationStatus,
} from '@m28/core/services/location.js';
import type { BotContext, BotKit } from '../handlers.js';
import { esc } from '../format.js';
import { CID, cid, fmtDateTime as time } from '../ui.js';
import { idFrom, me } from './shared.js';

// ---------------------------------------------------------------- the school's area

type ZoneExit = { id: string; exitedAt: Date; status: string; answeredByName: string | null; returnedAt: Date | null };
const clock = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' }).format(d);

/** «11:05 — maktab hududidan chiqdi: ruxsat berildi (Aliyeva Malika)» — the last day's exits. */
function zoneLines(zone: { radiusM: number; hours: string } | null, exits: ZoneExit[], self: boolean): string[] {
  if (!zone) return [];
  const out = ['', `🏫 Maktab hududi: radius ${zone.radiusM} m (${esc(zone.hours)}). Undan chiqilsa, ota-onadan ruxsat so‘raladi.`];
  for (const x of exits) {
    const answer =
      x.status === 'allowed'
        ? `ruxsat berildi${x.answeredByName ? ` (${esc(x.answeredByName)})` : ''}`
        : x.status === 'denied'
          ? `ruxsat berilmadi${x.answeredByName ? ` (${esc(x.answeredByName)})` : ''}`
          : x.status === 'returned'
            ? `qaytdi${x.returnedAt ? ` ${clock(x.returnedAt)}` : ''}`
            : 'javob kutilmoqda';
    out.push(`• ${clock(x.exitedAt)} — ${self ? 'hududdan chiqdingiz' : 'hududdan chiqdi'}: ${answer}`);
  }
  return out;
}

// ---------------------------------------------------------------- student

export async function sendStudentLocation(ctx: BotContext) {
  const s = await studentLocationStatus(me(ctx).id);
  const lines = ['📍 <b>Joylashuv</b>'];
  const kb = new InlineKeyboard();
  if (s.requests.length === 0 && s.active.length === 0) lines.push('Hech kim joylashuvingizni ko‘rmaydi. Ota-onangiz so‘rov yuborsa, shu yerda ko‘rinadi.');
  for (const r of s.requests) {
    lines.push('', `🔔 <b>${esc(r.parentName)}</b> joylashuvingizni ko‘rishni so‘radi.`, `«${LOCATION_REQUEST_TITLE}»`);
    kb.text(`✅ Roziman — ${r.parentName}`.slice(0, 60), `lc:a:${cid(r.id)}`)
      .text('✖️ Rad etish', `lc:d:${cid(r.id)}`)
      .row();
  }
  if (s.requests.length) lines.push('', `<i>${esc(LOCATION_CONSENT_TEXT)}</i>`);
  if (s.active.length) {
    lines.push('', 'Rozilik berilgan:');
    for (const a of s.active) {
      lines.push(`• ${esc(a.parentName)} — ${a.canSee ? 'ko‘ra oladi' : 'hozir ko‘ra olmaydi (Premium yo‘q)'}`);
      kb.text(`⏹ To‘xtatish — ${a.parentName}`.slice(0, 60), `lc:r:${cid(a.id)}`).row();
    }
    lines.push(
      '',
      s.sharing ? `Oxirgi yuborilgan joylashuv: ${time(s.sharing.recordedAt)}${s.sharing.live ? ' (jonli)' : ''}.` : 'Hozircha joylashuv yuborilmagan.',
      'Ulashish: 📎 → «Joylashuv» → «Jonli joylashuvni ulashish». To‘xtatish: Telegram’dagi «Ulashishni to‘xtatish».',
      ...zoneLines(s.zone, s.zoneExits, true),
    );
    kb.text('⏹ Hammasini to‘xtatish va o‘chirish', 'lc:x').row();
  }
  await ctx.reply(lines.join('\n'), { parse_mode: 'HTML', reply_markup: kb.inline_keyboard.length ? kb : undefined });
}

export function registerStudentLocation(kit: BotKit) {
  const { bot } = kit;
  bot.callbackQuery(new RegExp(`^lc:(a|d|r):(${CID})$`), async (ctx) => {
    const [, action, compact] = ctx.match as RegExpMatchArray;
    const id = idFrom(compact);
    if (action === 'r') await revokeLocationAsStudent(me(ctx), id);
    else await answerLocationRequest(me(ctx), id, action === 'a');
    await ctx.answerCallbackQuery({ text: action === 'a' ? 'Rozilik berildi' : action === 'd' ? 'Rad etildi' : 'To‘xtatildi' });
    await ctx.editMessageReplyMarkup().catch(() => undefined);
    await sendStudentLocation(ctx);
  });
  bot.callbackQuery('lc:x', async (ctx) => {
    await revokeLocationAsStudent(me(ctx), null);
    await ctx.answerCallbackQuery({ text: 'Hammasi to‘xtatildi' });
    await ctx.editMessageReplyMarkup().catch(() => undefined);
    await sendStudentLocation(ctx);
  });

  // Telegram location: a one-off point, or a live location and its updates (edited messages).
  bot.on(['message:location', 'edited_message:location'], async (ctx) => {
    const msg = ctx.msg!;
    const loc = msg.location!;
    const edit = Boolean(ctx.editedMessage);
    const at = new Date(((edit ? msg.edit_date : undefined) ?? msg.date) * 1000);
    try {
      await recordPosition(me(ctx).id, {
        lat: loc.latitude,
        lng: loc.longitude,
        accuracyM: loc.horizontal_accuracy ?? null,
        source: 'telegram',
        at,
        // First message of a live location: until when it is shared. Its updates keep that; a one-off point has none.
        livePeriodSec: edit ? undefined : (loc.live_period ?? null),
      });
      if (!edit) {
        await ctx.reply(
          loc.live_period
            ? '📍 Jonli joylashuv qabul qilindi — ota-onangiz ko‘ra oladi. To‘xtatish: Telegram’dagi «Ulashishni to‘xtatish» yoki «📍 Joylashuv» bo‘limi.'
            : '📍 Joylashuv qabul qilindi. Doimiy ko‘rsatish uchun «Jonli joylashuvni ulashish» ni tanlang.',
        );
      }
    } catch (err) {
      // Updates of a live location that is no longer allowed are dropped quietly (no spam).
      if (edit && err instanceof AppError) return;
      throw err;
    }
  });
}

// ---------------------------------------------------------------- parent

/** Under «Maktab hududidan chiqdi — ruxsat berasizmi?» (the chosen answer is ticked). */
export function zoneExitButtons(exitId: string, chosen: 'allowed' | 'denied' | null = null): InlineKeyboardButton[] {
  return [
    { text: `✅ Ruxsat beraman${chosen === 'allowed' ? ' ✔️' : ''}`, callback_data: `zx:a:${cid(exitId)}` },
    { text: `🚫 Ruxsat bermayman${chosen === 'denied' ? ' ✔️' : ''}`, callback_data: `zx:d:${cid(exitId)}` },
  ];
}

export async function sendParentLocation(ctx: BotContext, kid: { id: string; fullName: string }) {
  const v = await parentLocationView(me(ctx), kid.id);
  const r = v.requirements;
  const c = cid(kid.id);
  const kb = new InlineKeyboard();
  const head = `📍 <b>${esc(kid.fullName)} — jonli lokatsiya</b>`;
  if (!r.parentVerified) return void (await ctx.reply(`${head}\nAvval akkauntingizni SMS kod bilan tasdiqlang: saytda yoki ilovada Profil → «Akkauntni tasdiqlash».`, { parse_mode: 'HTML' }));
  if (!r.childVerified) return void (await ctx.reply(`${head}\nFarzandingiz akkaunti hali tasdiqlanmagan — u o‘z profilida SMS kod bilan tasdiqlasin.`, { parse_mode: 'HTML' }));
  if (!r.premium) return void (await ctx.reply(`${head}\nJonli lokatsiya Premium obunada ishlaydi. Tariflar: saytda yoki ilovada «Premium» bo‘limi.`, { parse_mode: 'HTML' }));
  const st = v.consent?.status;
  if (st === 'active') {
    // The newest exit still open: «Ruxsat beraman» / «Ruxsat bermayman» right here.
    const open = v.zoneExits.find((x) => x.status !== 'returned');
    if (open) kb.row(...zoneExitButtons(open.id, open.status === 'allowed' || open.status === 'denied' ? open.status : null)).row();
    const zone = zoneLines(v.zone, v.zoneExits, false).join('\n');
    const shared = v.share?.persistent ? '\nUlashish: doimiy — farzandingiz o‘zi to‘xtatmaguncha.' : '';
    if (v.position) {
      await ctx.replyWithLocation(v.position.lat, v.position.lng, v.position.accuracyM ? { horizontal_accuracy: Math.min(1500, Math.round(v.position.accuracyM)) } : {});
      kb.text('🔄 Yangilash', `pl:u:${c}`).text('⏹ To‘xtatish', `pl:s:${c}`);
      return void (await ctx.reply(
        `${head}\nOxirgi yangilanish: ${time(v.position.recordedAt)} · ${v.position.source === 'telegram' ? 'Telegram' : v.position.source === 'web' ? 'sayt' : 'mobil ilova'}${v.position.live ? ' · jonli' : ' · hozir ulashilmayapti'}${shared}${zone}`,
        { parse_mode: 'HTML', reply_markup: kb },
      ));
    }
    kb.text('🔄 Yangilash', `pl:u:${c}`).text('⏹ To‘xtatish', `pl:s:${c}`);
    return void (await ctx.reply(
      `${head}\nFarzandingiz rozilik bergan, lekin hozir ulashmayapti. U Telegram’da «jonli joylashuv» yuborganda yoki ilovada «Joylashuv» ekranini ochganda ko‘rinadi.${zone}`,
      {
        parse_mode: 'HTML',
        reply_markup: kb,
      },
    ));
  }
  if (st === 'requested') {
    kb.text('✖️ So‘rovni bekor qilish', `pl:s:${c}`);
    return void (await ctx.reply(`${head}\nSo‘rov yuborilgan (${time(v.consent!.requestedAt)}). Farzandingiz o‘z akkauntida rozilik berishi kerak.`, { parse_mode: 'HTML', reply_markup: kb }));
  }
  kb.text('📨 Rozilik so‘rash', `pl:q:${c}`);
  await ctx.reply(`${head}\n${st === 'declined' ? 'Oldingi so‘rov rad etilgan.\n' : st === 'revoked' ? 'Ulashish to‘xtatilgan.\n' : ''}<i>${esc(LOCATION_CONSENT_TEXT)}</i>`, {
    parse_mode: 'HTML',
    reply_markup: kb,
  });
}

export function registerParentLocation(kit: BotKit, myChild: (ctx: BotContext, childId: string) => Promise<{ id: string; fullName: string }>) {
  const { bot } = kit;
  // The child left the school's area: the answer is the same as on the website and in the app (a later one replaces it).
  bot.callbackQuery(new RegExp(`^zx:(a|d):(${CID})$`), async (ctx) => {
    const [, action, compact] = ctx.match as RegExpMatchArray;
    const exitId = idFrom(compact);
    const r = await answerZoneExitAsParent(me(ctx), exitId, action === 'a');
    await ctx.answerCallbackQuery({ text: r.status === 'allowed' ? 'Ruxsat berildi — farzandingizga xabar yuborildi' : 'Ruxsat berilmadi — farzandingizga xabar yuborildi' });
    await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard().row(...zoneExitButtons(exitId, r.status === 'allowed' ? 'allowed' : 'denied')) }).catch(() => undefined);
  });
  bot.callbackQuery(new RegExp(`^pl:(q|s|u):(${CID})$`), async (ctx) => {
    const [, action, compact] = ctx.match as RegExpMatchArray;
    const kid = await myChild(ctx, idFrom(compact));
    if (action === 'q') await requestLocation(me(ctx), kid.id);
    if (action === 's') await stopLocationAsParent(me(ctx), kid.id);
    await ctx.answerCallbackQuery(action === 'q' ? { text: 'So‘rov yuborildi' } : action === 's' ? { text: 'To‘xtatildi' } : undefined);
    await ctx.editMessageReplyMarkup().catch(() => undefined);
    await sendParentLocation(ctx, kid);
  });
}
