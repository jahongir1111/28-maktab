import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Update, UserFromGetMe } from 'grammy/types';
import { and, eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { classes, notifications, parentMeetingInvites, type Role } from '@m28/core/db/schema.js';
import { schoolClock } from '@m28/core/lib/time.js';
import { createMeeting } from '@m28/core/services/meetings.js';
import { createLesson } from '@m28/core/services/online-lessons.js';
import { lessonTelegramCard } from '@m28/core/services/online-lessons.js';
import { resetData } from '@m28/core/testing/db.js';
import { env } from '../config.js';
import { buildBot } from '../handlers.js';
import { meetingCard } from '../registry.js';
import { cid } from '../ui.js';
import { FakeTelegram } from './fake-telegram.js';
import { account, linkCode, school } from './school.js';

/**
 * Parents' meetings in the role bots: the invitation card («Qatnashaman» / «Bandman» under it and
 * «Majlisga qo‘shilish»), the answer recorded from the button, the «👪 Majlislar» list — real handlers, real
 * database, the local stand-in for api.telegram.org. TEST-ONLY tokens and accounts.
 */
const tg = new FakeTelegram();
const ROLES: Role[] = ['admin', 'teacher', 'student', 'parent'];
const botId = (role: Role) => 7300 + ROLES.indexOf(role);
const tokenOf = (role: Role) => `${botId(role)}:TEST-mtg-${role}`;
const TG = { teacher: 8302, parent: 8304, parent2: 8306 } as const;
let mark = 0;
let savedOrigin: string;

beforeAll(async () => {
  await tg.start();
  for (const r of ROLES) tg.registerBot(tokenOf(r), { id: botId(r), username: `maktab28_${r}_mtg_bot`, first_name: `${r} bot` });
  savedOrigin = env.PUBLIC_ORIGIN;
});
afterAll(async () => {
  env.PUBLIC_ORIGIN = savedOrigin;
  await tg.close();
  await pool.end();
});
beforeEach(async () => {
  env.PUBLIC_ORIGIN = 'https://28maktab.test';
  await resetData();
  mark = tg.mark();
  tg.clearCallbacks();
});
afterEach(() => {
  const rejected = tg.since(mark).filter((c) => c.error && !c.forced);
  expect(rejected.map((c) => `${c.method}: ${c.error}`)).toEqual([]);
  expect(tg.unansweredCallbacks()).toEqual([]);
});

function roleBot(role: Role) {
  const token = tokenOf(role);
  const botInfo = {
    id: botId(role),
    is_bot: true,
    first_name: `${role} bot`,
    username: `maktab28_${role}_mtg_bot`,
    can_join_groups: false,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
  } as UserFromGetMe;
  const bot = buildBot(role, token, { botInfo, apiRoot: tg.apiRoot });
  const send = (u: unknown) => bot.handleUpdate(u as Update);
  const calls = (user: number, methods?: string[]) => tg.since(mark, token, methods).filter((c) => !c.error && Number(c.payload.chat_id) === user);
  const out = (user: number) => calls(user, ['sendMessage', 'sendPhoto', 'editMessageText']).map((c) => String(c.payload.text ?? c.payload.caption ?? ''));
  return {
    say: (user: number, text: string) => send(tg.textUpdate(user, text)),
    tap: async (user: number, button: string | RegExp) => {
      const b = tg.findButton(token, user, button);
      if (!b) throw new Error(`No button «${button}». Visible: ${tg.buttons(token, user).slice(0, 30).join(' | ')}`);
      await send(tg.callbackUpdate(user, b.data, b.messageId));
      return b;
    },
    forge: (user: number, data: string) => send(tg.callbackUpdate(user, data)),
    last: (user: number) => out(user).at(-1) ?? '',
    toasts: () =>
      tg
        .since(mark, token, ['answerCallbackQuery'])
        .filter((c) => !c.error)
        .map((c) => String(c.payload.text ?? '')),
    edits: (user: number) => calls(user, ['editMessageReplyMarkup']),
    keyboard: (user: number) => {
      const withKb = calls(user, ['sendMessage', 'sendPhoto']).filter((c) => (c.payload.reply_markup as { keyboard?: unknown } | undefined)?.keyboard);
      const kb = (withKb.at(-1)?.payload.reply_markup as { keyboard: { text: string }[][] } | undefined)?.keyboard ?? [];
      return kb.flat().map((b) => (typeof b === 'string' ? b : b.text));
    },
  };
}

async function linked(role: Role, who: { user: { id: string; role: Role } }, tgUser: number) {
  const b = roleBot(role);
  await b.say(tgUser, `/start ${await linkCode(who as never)}`);
  expect(b.last(tgUser)).toContain('Hisob ulandi');
  return b;
}

const tomorrow = () => schoolClock(new Date(Date.now() + 86_400_000)).date;

describe('parents’ meetings in Telegram', () => {
  it('the invitation card: class, time, topic, «Qatnashaman» / «Bandman» and «Majlisga qo‘shilish»', async () => {
    const s = await school();
    await db.update(classes).set({ homeroomTeacherId: s.teacher.user.id }).where(eq(classes.id, s.cls.id));
    const m = await createMeeting({ id: s.teacher.user.id, role: 'teacher' }, { classId: s.cls.id, date: tomorrow(), time: '18:00', topic: 'Chorak yakunlari' });
    const [n] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, s.parent.user.id), eq(notifications.kind, 'meeting.invite')));
    const card = meetingCard(n!.kind, n!.title, n!.body, m.id);
    expect(card.text).toContain('Sinf: 7-A');
    expect(card.text).toContain('Boshlanish vaqti: 18:00');
    expect(card.text).toContain('Mavzu: Chorak yakunlari');
    const buttons = card.reply_markup!.inline_keyboard.flat();
    expect(buttons.map((b) => b.text)).toEqual(['✅ Qatnashaman', '🚫 Bandman', '🎥 Majlisga qo‘shilish']);
    expect(buttons[0]).toMatchObject({ callback_data: `mt:g:${cid(m.id)}` });
    expect(buttons[2]).toMatchObject({ url: `https://28maktab.test/app/meetings/${m.id}` });
    // A reminder to watch the recording has only the link; a cancelled meeting has no buttons.
    expect(
      meetingCard('meeting.reminder', 'Majlis yozuvi — eslatma', 'x', m.id)
        .reply_markup!.inline_keyboard.flat()
        .map((b) => b.text),
    ).toEqual(['▶️ Yozuvni ko‘rish']);
    expect(meetingCard('meeting.cancelled', 'Majlis bekor qilindi', 'x', m.id).reply_markup).toBeUndefined();
    // Without an https address the link stays in the text (Telegram refuses http buttons).
    env.PUBLIC_ORIGIN = 'http://localhost:4000';
    const local = meetingCard(n!.kind, n!.title, n!.body, m.id);
    expect(local.reply_markup!.inline_keyboard.flat().map((b) => b.text)).toEqual(['✅ Qatnashaman', '🚫 Bandman']);
    expect(local.text).toContain(`http://localhost:4000/app/meetings/${m.id}`);
  });

  it('the parent answers from the bot; the answer is recorded and shown; another parent cannot answer', async () => {
    const s = await school();
    await db.update(classes).set({ homeroomTeacherId: s.teacher.user.id }).where(eq(classes.id, s.cls.id));
    const m = await createMeeting({ id: s.teacher.user.id, role: 'teacher' }, { classId: s.cls.id, date: tomorrow(), time: '18:00', topic: 'Chorak yakunlari', recordingPlanned: true });
    const p = await linked('parent', s.parent, TG.parent);
    expect(p.keyboard(TG.parent)).toContain('👪 Majlislar');
    await p.say(TG.parent, '👪 Majlislar');
    expect(p.last(TG.parent)).toContain('7-A — Chorak yakunlari');
    expect(p.last(TG.parent)).toContain('Yozib olinadi');

    await p.tap(TG.parent, '✅ Qatnashaman');
    expect(p.toasts().at(-1)).toBe('Javobingiz qayd etildi: Qatnashaman');
    const [inv] = await db.select().from(parentMeetingInvites).where(eq(parentMeetingInvites.meetingId, m.id));
    expect(inv!.rsvp).toBe('going');
    // The buttons now show the choice.
    const edited = p.edits(TG.parent).at(-1)?.payload.reply_markup as { inline_keyboard: { text: string }[][] };
    expect(edited.inline_keyboard.flat().map((b) => b.text)).toContain('✅ Qatnashaman ✔️');

    await p.tap(TG.parent, /Bandman/);
    expect((await db.select().from(parentMeetingInvites).where(eq(parentMeetingInvites.meetingId, m.id)))[0]!.rsvp).toBe('busy');

    // A parent of another class forging the same button gets an error and changes nothing.
    const other = await account('parent', 'parent9');
    const p2 = await linked('parent', other, TG.parent2);
    await p2.forge(TG.parent2, `mt:g:${cid(m.id)}`);
    expect(p2.last(TG.parent2)).toContain('topilmadi');
    expect((await db.select().from(parentMeetingInvites).where(eq(parentMeetingInvites.meetingId, m.id)))[0]!.rsvp).toBe('busy');
  });

  it('the teacher sees the meetings they hold with the answers; a live lesson card says how to join', async () => {
    const s = await school();
    await db.update(classes).set({ homeroomTeacherId: s.teacher.user.id }).where(eq(classes.id, s.cls.id));
    await createMeeting({ id: s.teacher.user.id, role: 'teacher' }, { classId: s.cls.id, date: tomorrow(), time: '18:00', topic: 'Chorak yakunlari' });
    const t = await linked('teacher', s.teacher, TG.teacher);
    expect(t.keyboard(TG.teacher)).toContain('👪 Majlislar');
    await t.say(TG.teacher, '/majlis');
    expect(t.last(TG.teacher)).toContain('7-A — Chorak yakunlari');
    expect(t.last(TG.teacher)).toContain('❔ 1');

    const l = await createLesson({ id: s.teacher.user.id, role: 'teacher' }, { assignmentId: s.ta.id, title: 'Kasrlar', date: tomorrow(), time: '10:00', liveMode: 'platform' } as never);
    const card = await lessonTelegramCard(l.id);
    expect(card?.path).toBe(`/app/lessons/${l.id}`);
    expect(card?.lines.map(([k]) => k)).toEqual(expect.arrayContaining(['Fan', 'Sinf']));
  });
});
