import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Update, UserFromGetMe } from 'grammy/types';
import { and, eq, sql } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { chatMessages, chatParticipants, notifications, type Role } from '@m28/core/db/schema.js';
import { sendMessage, startConversation } from '@m28/core/services/chat.js';
import { resetData } from '@m28/core/testing/db.js';
import { env } from '../config.js';
import { buildBot } from '../handlers.js';
import { chatButtons } from '../roles/chat.js';
import { cid, T } from '../ui.js';
import { FakeTelegram } from './fake-telegram.js';
import { account, linkCode, school } from './school.js';

/**
 * Chat in the role bots: «💬 Chat» lists conversations, a conversation shows its last messages, «✍️ Javob
 * yozish» sends the next text messages as replies — real handlers, real database, the local stand-in for
 * api.telegram.org. TEST-ONLY tokens and accounts.
 */
const tg = new FakeTelegram();
const ROLES: Role[] = ['admin', 'teacher', 'student', 'parent'];
const botId = (role: Role) => 7400 + ROLES.indexOf(role);
const tokenOf = (role: Role) => `${botId(role)}:TEST-chat-${role}`;
const TG = { teacher: 8402, parent: 8404 } as const;
let mark = 0;
let savedOrigin: string;

beforeAll(async () => {
  await tg.start();
  for (const r of ROLES) tg.registerBot(tokenOf(r), { id: botId(r), username: `maktab28_${r}_chat_bot`, first_name: `${r} bot` });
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
    username: `maktab28_${role}_chat_bot`,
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

describe('chat in Telegram', () => {
  it('the alert’s buttons: reply here, or open the conversation on the website', () => {
    const id = '0f8fa3b2-5d7e-4c11-9a3b-2b8c1d0e9f10';
    const rows = chatButtons(id).inline_keyboard.flat();
    expect(rows.map((b) => b.text)).toEqual(['✍️ Javob yozish', '🌐 Saytda ochish']);
    expect(rows[0]).toMatchObject({ callback_data: `ch:r:${cid(id)}` });
    expect(rows[1]).toMatchObject({ url: `https://28maktab.test/app/chat/${id}` });
  });

  it('the parent reads the teacher’s message and answers from Telegram; strangers’ buttons do nothing', async () => {
    const s = await school();
    const conv = await startConversation({ id: s.teacher.user.id, role: 'teacher' }, s.parent.user.id);
    await sendMessage({ id: s.teacher.user.id, role: 'teacher' }, conv.id, 'Ertaga ota-onalar majlisi soat 18:00 da.');

    // The teacher wrote an hour ago and left the page (so a reply alerts them).
    await db.update(chatParticipants).set({ lastReadAt: sql`now() - interval '1 hour'` }).where(eq(chatParticipants.userId, s.teacher.user.id));
    const p = await linked('parent', s.parent, TG.parent);
    expect(p.keyboard(TG.parent)).toContain(T.chat);
    await p.say(TG.parent, T.chat);
    expect(p.last(TG.parent)).toContain('1 ta o‘qilmagan');
    await p.tap(TG.parent, /Karimov Anvar/);
    expect(p.last(TG.parent)).toContain('Ertaga ota-onalar majlisi soat 18:00 da.');
    expect(p.last(TG.parent)).toContain('Aliyev Vali (7-A)');

    await p.tap(TG.parent, '✍️ Javob yozish');
    expect(p.last(TG.parent)).toContain('uchun xabaringizni yozing');
    await p.say(TG.parent, 'Rahmat, albatta boramiz.');
    expect(p.last(TG.parent)).toBe('✅ Yuborildi.');
    await p.say(TG.parent, 'Soat nechagacha davom etadi?');
    const sent = await db.select().from(chatMessages).where(eq(chatMessages.senderId, s.parent.user.id));
    expect(sent.map((m) => m.body).sort()).toEqual(['Rahmat, albatta boramiz.', 'Soat nechagacha davom etadi?']);
    // The teacher is alerted (Telegram/app) once for the parent's messages.
    expect(
      await db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, s.teacher.user.id), eq(notifications.kind, 'chat.message'))),
    ).toHaveLength(1);

    // «Bekor qilish» leaves the reply mode: the next text is not sent.
    await p.say(TG.parent, T.cancel);
    await p.say(TG.parent, 'Bu xabar yuborilmasligi kerak');
    expect(await db.select().from(chatMessages).where(eq(chatMessages.senderId, s.parent.user.id))).toHaveLength(2);

    // Someone else's conversation: a forged button finds nothing.
    const other = await account('parent', 'parent9');
    const p2 = await linked('parent', other, TG.parent + 10);
    await p2.forge(TG.parent + 10, `ch:o:${cid(conv.id)}`);
    expect(p2.last(TG.parent + 10)).toContain('Suhbat topilmadi');
    await p2.forge(TG.parent + 10, `ch:r:${cid(conv.id)}`);
    expect(p2.last(TG.parent + 10)).toContain('Suhbat topilmadi');
    await p2.say(TG.parent + 10, 'kirib olaman');
    expect(await db.select().from(chatMessages).where(eq(chatMessages.conversationId, conv.id))).toHaveLength(3);
  });
});
