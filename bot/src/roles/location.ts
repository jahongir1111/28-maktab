/**
 * Live location in Telegram. The student answers a parent's request (accepting starts the sharing; only a
 * linked parent pauses or resumes it — consent 2026-12) and may also share with Telegram's own «live
 * location»; every update moves the point. The parent sees the latest point as a map in the chat — only for
 * their own child, with the child's consent and Premium — with the phone's own battery reading. The homeroom
 * teacher answers HA / YO‘Q under a reported exit from the school's area. Same rules as the website and the
 * app (core services/location.ts, services/school-zone.ts).
 */
import { InlineKeyboard } from 'grammy';
import type { InlineKeyboardButton } from 'grammy/types';
import { AppError } from '@m28/core/lib/errors.js';
import {
  answerLocationRequest,
  decideZoneExitAsTeacher,
  LOCATION_CONSENT_TEXT,
  LOCATION_REQUEST_TITLE,
  parentLocationView,
  pauseLocationAsParent,
  recordPosition,
  requestLocation,
  resumeLocationAsParent,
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

const EXIT_TEXT: Record<string, string> = {
  pending: 'sinf rahbari javobi kutilmoqda',
  allowed: 'ruxsat bilan — uyga qaytyapti',
  denied: 'ruxsatsiz chiqish — tekshirilmoqda',
};

/** «11:05 — maktab hududidan chiqdi: ruxsat bilan — uyga qaytyapti (Karimova N.)» — the last day's reported exits. */
function zoneLines(zone: { radiusM: number; hours: string } | null, exits: ZoneExit[], self: boolean): string[] {
  if (!zone) return [];
  const out = ['', `🏫 Maktab hududi: radius ${zone.radiusM} m (${esc(zone.hours)}). Dars vaqtida undan chiqilsa, sinf rahbariga xabar boradi.`];
  for (const x of exits) {
    const answer =
      x.status === 'returned'
        ? `maktabga qaytdi${x.returnedAt ? ` ${clock(x.returnedAt)}` : ''}`
        : `${EXIT_TEXT[x.status] ?? x.status}${x.answeredByName && (x.status === 'allowed' || x.status === 'denied') ? ` (${esc(x.answeredByName)})` : ''}`;
    out.push(`• ${clock(x.exitedAt)} — ${self ? 'hududdan chiqdingiz' : 'hududdan chiqdi'}: ${answer}`);
  }
  return out;
}

/** «🔋 76% · quvvatlanmoqda · 14:05» — only the phone's own reading; none: said so. */
function batteryLine(b: { levelPct: number; charging: boolean | null; recordedAt: Date; fresh: boolean } | null): string {
  if (!b) return '🔋 Batareya holati mavjud emas (telefon hali yubormagan).';
  const charge = b.charging === true ? ' · quvvatlanmoqda' : '';
  return b.fresh ? `🔋 Zaryad: ${b.levelPct}%${charge} (${clock(b.recordedAt)})` : `🔋 Oxirgi ma’lum qiymat — ${b.levelPct}%${charge} (${time(b.recordedAt)})`;
}

/** Under a reported exit in the homeroom teacher's chat (the chosen answer is ticked). */
export function zoneTeacherButtons(exitId: string, chosen: 'allowed' | 'denied' | null = null): InlineKeyboardButton[] {
  return [
    { text: `✅ HA — ruxsat bilan${chosen === 'allowed' ? ' ✔️' : ''}`, callback_data: `zt:a:${cid(exitId)}` },
    { text: `❌ YO‘Q — ruxsatsiz${chosen === 'denied' ? ' ✔️' : ''}`, callback_data: `zt:d:${cid(exitId)}` },
  ];
}

/** The homeroom teacher's HA / YO‘Q (the same as on the website and in the app; a later answer replaces it). */
export function registerTeacherZone(kit: BotKit) {
  kit.bot.callbackQuery(new RegExp(`^zt:(a|d):(${CID})$`), async (ctx) => {
    const [, action, compact] = ctx.match as RegExpMatchArray;
    const exitId = idFrom(compact);
    const approved = action === 'a';
    await decideZoneExitAsTeacher(me(ctx), exitId, approved);
    await ctx.answerCallbackQuery({ text: approved ? 'HA — ota-onaga «uyga qaytmoqda» xabari yuborildi' : 'YO‘Q — ota-onaga ogohlantirish yuborildi' });
    await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard().row(...zoneTeacherButtons(exitId, approved ? 'allowed' : 'denied')) }).catch(() => undefined);
  });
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
      // A consent given before 2026-12 keeps its promise: the child may stop it.
      if (!s.parentControlled) kb.text(`⏹ To‘xtatish — ${a.parentName}`.slice(0, 60), `lc:r:${cid(a.id)}`).row();
    }
    lines.push(
      '',
      s.paused
        ? `⏸ Ulashish to‘xtatilgan${s.paused.byName ? ` (${esc(s.paused.byName)})` : ''} — faqat ota-onangiz qayta yoqadi.`
        : s.share
          ? '🔴 Joylashuvingiz ota-onangizga ulashilmoqda (doimiy). Uni faqat ota-onangiz to‘xtatadi.'
          : 'Ulashish hozir yoqilmagan.',
      s.sharing ? `Oxirgi yuborilgan joylashuv: ${time(s.sharing.recordedAt)}${s.sharing.live ? ' (jonli)' : ''}.` : 'Hozircha joylashuv yuborilmagan — telefondagi 28-Global maktab ilovasini oching.',
      ...zoneLines(s.zone, s.zoneExits, true),
    );
    if (!s.parentControlled) kb.text('⏹ Hammasini to‘xtatish va o‘chirish', 'lc:x').row();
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
    // Only the phone's own live location is a position. A one-off point may be any place picked on the map, a venue
    // is a place, and a forwarded location is someone else's — none of them says where this phone is.
    if (!edit && (!loc.live_period || msg.venue || msg.forward_origin)) {
      await ctx.reply(
        '📍 Bu joylashuv saqlanmadi: xaritadan tanlangan nuqta, manzil yoki boshqa xabardan uzatilgan joylashuv telefoningiz turgan joyni ko‘rsatmaydi.\n\nOta-onangiz to‘g‘ri joyni ko‘rishi uchun: 📎 → «Joylashuv» → «Jonli joylashuvni ulashish» ni tanlang.',
      );
      return;
    }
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
          loc.live_period ? '📍 Jonli joylashuv qabul qilindi — ota-onangiz ko‘ra oladi.' : '📍 Joylashuv qabul qilindi. Doimiy ko‘rsatish uchun «Jonli joylashuvni ulashish» ni tanlang.',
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

export async function sendParentLocation(ctx: BotContext, kid: { id: string; fullName: string }) {
  const v = await parentLocationView(me(ctx), kid.id);
  const r = v.requirements;
  const c = cid(kid.id);
  const kb = new InlineKeyboard();
  const head = `📍 <b>${esc(kid.fullName)} — jonli lokatsiya</b>`;
  if (!r.parentVerified) return void (await ctx.reply(`${head}\nAvval akkauntingizni SMS kod bilan tasdiqlang: saytda yoki ilovada Profil → «Akkauntni tasdiqlash».`, { parse_mode: 'HTML' }));
  if (!r.childVerified) return void (await ctx.reply(`${head}\nFarzandingiz akkaunti hali tasdiqlanmagan — u o‘z profilida SMS kod bilan tasdiqlasin.`, { parse_mode: 'HTML' }));
  const st = v.consent?.status;
  // Pausing is never paywalled; seeing and resuming need Premium.
  if (!r.premium && !(st === 'active' && v.controls.canPause))
    return void (await ctx.reply(`${head}\nJonli lokatsiya Premium obunada ishlaydi. Tariflar: saytda yoki ilovada «Premium» bo‘limi.`, { parse_mode: 'HTML' }));
  if (st === 'active' && !r.premium) {
    kb.text('⏸ To‘xtatish', `pl:p:${c}`);
    return void (await ctx.reply(`${head}\nPremium tugagan: joylashuv va zaryad hozir sizga ko‘rinmaydi (Premium — saytda yoki ilovada). Ulashishni to‘xtatishingiz mumkin.`, {
      parse_mode: 'HTML',
      reply_markup: kb,
    }));
  }
  if (st === 'active') {
    const zone = zoneLines(v.zone, v.zoneExits, false).join('\n');
    const control = v.paused
      ? `\n⏸ Ulashish to‘xtatilgan${v.paused.byName ? ` (${esc(v.paused.byName)})` : ''} — «▶️ Qayta yoqish» bilan yoqiladi.`
      : v.share
        ? '\nUlashish doimiy — uni faqat siz (ota-ona) to‘xtatasiz yoki qayta yoqasiz.'
        : '';
    kb.text('🔄 Yangilash', `pl:u:${c}`);
    if (v.controls.canPause) kb.text('⏸ To‘xtatish', `pl:p:${c}`);
    else if (v.controls.canResume) kb.text('▶️ Qayta yoqish', `pl:r:${c}`);
    // Ending the consent itself (asking again is needed afterwards) — apart from the pause.
    kb.row().text('🗑 Kuzatishni butunlay bekor qilish', `pl:s:${c}`);
    if (v.position) {
      await ctx.replyWithLocation(v.position.lat, v.position.lng, v.position.accuracyM ? { horizontal_accuracy: Math.min(1500, Math.round(v.position.accuracyM)) } : {});
      return void (await ctx.reply(
        `${head}\nOxirgi yangilanish: ${time(v.position.recordedAt)} · ${v.position.source === 'telegram' ? 'Telegram' : v.position.source === 'web' ? 'sayt' : 'mobil ilova'}${v.position.live ? ' · jonli' : ' · hozir jonli emas'}${v.position.accuracyM ? ` · aniqlik ±${Math.round(v.position.accuracyM)} m` : ''}\n${batteryLine(v.battery)}${control}${zone}`,
        { parse_mode: 'HTML', reply_markup: kb },
      ));
    }
    return void (await ctx.reply(
      `${head}\n${v.paused ? 'Ulashish hozir to‘xtatilgan.' : 'Farzandingiz rozilik bergan — telefoni joylashuv yuborishi bilan shu yerda ko‘rinadi (ilovani ochishi kerak).'}\n${batteryLine(v.battery)}${control}${zone}`,
      { parse_mode: 'HTML', reply_markup: kb },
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
  bot.callbackQuery(new RegExp(`^pl:(q|s|u|p|r):(${CID})$`), async (ctx) => {
    const [, action, compact] = ctx.match as RegExpMatchArray;
    const kid = await myChild(ctx, idFrom(compact));
    if (action === 'q') await requestLocation(me(ctx), kid.id);
    if (action === 's') await stopLocationAsParent(me(ctx), kid.id);
    if (action === 'p') await pauseLocationAsParent(me(ctx), kid.id);
    if (action === 'r') await resumeLocationAsParent(me(ctx), kid.id);
    const toast = { q: 'So‘rov yuborildi', s: 'Bekor qilindi', p: 'Ulashish to‘xtatildi', r: 'Ulashish qayta yoqildi' }[action as 'q' | 's' | 'p' | 'r'];
    await ctx.answerCallbackQuery(toast ? { text: toast } : undefined);
    await ctx.editMessageReplyMarkup().catch(() => undefined);
    await sendParentLocation(ctx, kid);
  });
}
