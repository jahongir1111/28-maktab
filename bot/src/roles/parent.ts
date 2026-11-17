/**
 * Parent bot: children verified with the school's one-time code, and for each child the
 * timetable, homework with submission status and teacher feedback, grades, attendance, topics and
 * materials, certificates and a PDF report. The parent–child link is re-checked on every request.
 */
import { InlineKeyboard } from 'grammy';
import { forbidden } from '@m28/core/lib/errors.js';
import { childrenOf, redeemParentCodeThrottled } from '@m28/core/services/linking.js';
import * as records from '@m28/core/services/records.js';
import { resolveHistory } from '@m28/core/services/subscriptions.js';
import type { BotContext, BotKit } from '../handlers.js';
import { clearFlow, getFlow, setFlow } from '../flow.js';
import { esc } from '../format.js';
import { renderAttendance, renderGrades } from '../render.js';
import { registerParentLocation, sendParentLocation } from './location.js';
import { cancelKeyboard, CID, cid, label, menu, T } from '../ui.js';
import { chatOf, idFrom, me, registerShared, sendCertificates, sendHomeworkDetail, sendHomeworkList, sendStudentReport, sendToday, sendTopicScopes, sendWeek } from './shared.js';

type Child = Awaited<ReturnType<typeof childrenOf>>[number];

/** The linked child, or a refusal — callback data is never trusted. */
async function myChild(ctx: BotContext, childId: string): Promise<Child> {
  const kid = (await childrenOf(me(ctx).id)).find((k) => k.id === childId);
  if (!kid) throw forbidden('Bu farzand sizga bog‘lanmagan.');
  return kid;
}

function childMenu(childId: string) {
  const c = cid(childId);
  return new InlineKeyboard()
    .text('📅 Bugun', `pc:td:${c}`)
    .text('🗓 Dars jadvali', `pc:wk:${c}`)
    .row()
    .text('📝 Vazifalar', `pc:hw:${c}`)
    .text('⭐ Baholar', `pc:gr:${c}`)
    .row()
    .text('📋 Davomat', `pc:at:${c}`)
    .text('📚 Mavzular', `pc:tp:${c}`)
    .row()
    .text('🏅 Sertifikatlar', `pc:ct:${c}`)
    .text('📄 Hisobot (PDF)', `pc:rp:${c}`)
    .row()
    .text('🧪 Testlar', `px:ex:${c}`)
    .text('🎥 Onlayn darslar', `px:ol:${c}`)
    .row()
    .text('📍 Jonli lokatsiya', `pc:lc:${c}`)
    .text('🤖 Natijalarni tushuntirish', `pc:ai:${c}`);
}

async function showChild(ctx: BotContext, kid: Child) {
  await ctx.reply(`👤 <b>${esc(kid.fullName)}</b>${kid.className ? ` — ${esc(kid.className)} sinf` : ''}\nBo‘limni tanlang:`, { parse_mode: 'HTML', reply_markup: childMenu(kid.id) });
}

export function registerParent(kit: BotKit) {
  const { bot } = kit;
  registerParentLocation(kit, myChild);

  bot.hears(T.children, async (ctx) => {
    const kids = await childrenOf(me(ctx).id);
    if (kids.length === 0) return void (await ctx.reply('Hali farzand bog‘lanmagan. «🔗 Farzandni bog‘lash» tugmasini bosing va maktab bergan kodni yuboring.'));
    if (kids.length === 1) return showChild(ctx, kids[0]!);
    const kb = new InlineKeyboard();
    for (const k of kids) kb.text(label(`${k.fullName}${k.className ? ` (${k.className})` : ''}`), `pk:${cid(k.id)}`).row();
    await ctx.reply('Farzandni tanlang:', { reply_markup: kb });
  });

  bot.callbackQuery(new RegExp(`^pk:(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    await showChild(ctx, await myChild(ctx, idFrom(ctx.match[1])));
  });

  bot.callbackQuery(new RegExp(`^pc:(td|wk|hw|gr|at|tp|ct|rp|lc|ai):(${CID})$`), async (ctx) => {
    const action = ctx.match[1];
    await ctx.answerCallbackQuery(action === 'rp' ? { text: 'Hisobot tayyorlanmoqda…' } : undefined);
    const kid = await myChild(ctx, idFrom(ctx.match[2]));
    const who = `👤 ${esc(kid.fullName)}\n\n`;
    switch (action) {
      case 'td':
        return sendToday(ctx, kid.classId, kid.fullName, kid.id);
      case 'wk':
        return sendWeek(ctx, kid.classId, kid.id);
      case 'hw':
        return sendHomeworkList(ctx, kid.id, { who: kid.fullName, asParent: true });
      case 'gr':
        return void (await ctx.reply(who + renderGrades(await records.studentOverview(kid.id, { history: await resolveHistory(me(ctx)) })), { parse_mode: 'HTML' }));
      case 'at':
        return void (await ctx.reply(who + renderAttendance(await records.studentOverview(kid.id, { history: await resolveHistory(me(ctx)) })), { parse_mode: 'HTML' }));
      case 'tp':
        return sendTopicScopes(ctx, kid.id);
      case 'ct':
        return sendCertificates(ctx, kid.id, { who: kid.fullName, canAdd: true });
      case 'lc':
        return sendParentLocation(ctx, kid);
      case 'ai':
        // Ziyo sees only this child's records (the window the parent may see), not other children's.
        return kit.ziyo(
          ctx,
          `Farzandimning (${kid.className ?? 'sinfi'}) oxirgi natijalarini sodda tilda tushuntirib bering: qaysi fanlarda yaxshi, qayerda yordam kerak, davomat qanday va uyda qanday yordam bera olaman?`,
          { contextStudentId: kid.id },
        );
      default:
        return sendStudentReport(ctx, kid.id);
    }
  });

  // Homework detail of a child (read-only: answers are submitted by the student).
  bot.callbackQuery(new RegExp(`^ph:o:(${CID}):(${CID})$`), async (ctx) => {
    await ctx.answerCallbackQuery();
    const kid = await myChild(ctx, idFrom(ctx.match[1]));
    await sendHomeworkDetail(ctx, kid.id, idFrom(ctx.match[2]), true);
  });

  // --- Linking a child with the one-time code the school handed out ---
  bot.hears(T.linkChild, async (ctx) => {
    setFlow('parent', chatOf(ctx), { kind: 'parent_link' });
    await ctx.reply('Maktab ma’muriyati bergan bog‘lash kodini yuboring (masalan: K7QM-2XRP-H4TN).\nKod bir martalik; o‘quvchi ID raqami yetarli emas.', {
      reply_markup: cancelKeyboard(),
    });
  });

  bot.on('message:text', async (ctx, next) => {
    const flow = getFlow('parent', chatOf(ctx));
    if (flow?.kind !== 'parent_link') return next();
    // A wrong code keeps the step open (attempts are limited per account).
    const child = await redeemParentCodeThrottled(me(ctx).id, ctx.message.text);
    clearFlow('parent', chatOf(ctx));
    await ctx.reply(`✅ Farzand bog‘landi: <b>${esc(child.fullName)}</b>\n«${T.children}» bo‘limida uning ma’lumotlari ko‘rinadi.`, { parse_mode: 'HTML', reply_markup: menu('parent') });
  });

  registerShared(kit);
}
