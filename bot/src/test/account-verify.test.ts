import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Update, UserFromGetMe } from 'grammy/types';
import { eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { ROLES, telegramOutbox, users } from '@m28/core/db/schema.js';
import { confirmTelegramVerification, startTelegramVerification } from '@m28/core/services/telegram-identity.js';
import { resetData } from '@m28/core/testing/db.js';
import { flushOutbox } from '../outbox.js';
import { buildSharedFront, sharedRoleBots } from '../registry.js';
import { FakeTelegram } from './fake-telegram.js';
import { account } from './school.js';

/**
 * The account bot (TELEGRAM_BOT_TOKEN, @user28_cod_bot): linking a person's own Telegram, with the real
 * handlers, the real database and the local stand-in for api.telegram.org. TEST-ONLY token, ids, phones.
 */
const tg = new FakeTelegram();
const TOKEN = '7300:TEST-account';
const info = {
  id: 7300,
  is_bot: true,
  first_name: '28-Global maktab',
  username: 'test_only_cod_bot',
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
} as UserFromGetMe;
let mark = 0;

beforeAll(async () => {
  await tg.start();
  tg.registerBot(TOKEN, { id: 7300, username: 'test_only_cod_bot', first_name: '28-Global maktab' });
});
afterAll(async () => {
  await tg.close();
  await pool.end();
});
beforeEach(async () => {
  await resetData();
  mark = tg.mark();
});
afterEach(() => {
  const rejected = tg.since(mark).filter((c) => c.error && !c.forced);
  expect(rejected.map((c) => `${c.method}: ${c.error}`)).toEqual([]);
});

function bot() {
  const front = buildSharedFront(TOKEN, [...ROLES], sharedRoleBots(TOKEN, [...ROLES], info, tg.apiRoot), { botInfo: info, apiRoot: tg.apiRoot });
  const send = (u: unknown) => front.handleUpdate(u as Update);
  const calls = (chat: number) => tg.since(mark, TOKEN, ['sendMessage']).filter((c) => !c.error && Number(c.payload.chat_id) === chat);
  return {
    front,
    say: (user: number, text: string) => send(tg.textUpdate(user, text)),
    contact: (user: number, phone: string, ownerId: number) => {
      const u = tg.textUpdate(user, 'x') as { message: Record<string, unknown> };
      delete u.message.text;
      u.message.contact = { phone_number: phone, first_name: 'Test', user_id: ownerId };
      return send(u);
    },
    out: (chat: number) => calls(chat).map((c) => String(c.payload.text ?? '')),
    lastMarkup: (chat: number) => calls(chat).at(-1)?.payload.reply_markup as Record<string, unknown> | undefined,
  };
}

const codeIn = (texts: string[]) => {
  const m = /Tasdiqlash kodingiz: <code>(\d{6})<\/code>/.exec(texts.join('\n'));
  return m?.[1] ?? null;
};

describe('account bot: linking a person’s own Telegram', () => {
  it('deep link → asks for login or phone (never the password) → code → confirmed on the site → «linked»', async () => {
    const b = bot();
    const parent = await account('parent', 'parent1', { fullName: 'Valiyeva Malika Akramovna' });
    const { payload } = await startTelegramVerification(parent.user.id);
    const CHAT = 7_101;

    await b.say(CHAT, `/start ${payload}`);
    const ask = b.out(CHAT).at(-1) ?? '';
    expect(ask).toContain('28-Global maktab akkauntini tasdiqlash');
    expect(ask).toContain('Parolingizni hech qachon yubormang');
    expect(JSON.stringify(b.lastMarkup(CHAT))).toContain('"request_contact":true');

    await b.say(CHAT, 'no.such.login');
    expect(b.out(CHAT).at(-1)).toContain('topilmadi');
    expect(codeIn(b.out(CHAT))).toBeNull();

    await b.say(CHAT, 'parent1');
    const code = codeIn(b.out(CHAT));
    expect(code).toMatch(/^\d{6}$/);
    expect(b.out(CHAT).join('\n')).toContain('28-Global maktab saytiga yoki mobil ilovaga qayting va ushbu kodni tasdiqlash maydoniga kiriting.');

    await confirmTelegramVerification(parent.user.id, code!);
    expect(await flushOutbox('account', b.front.api)).toBe(1);
    expect(b.out(CHAT).at(-1)).toContain('Tasdiqlash muvaffaqiyatli yakunlandi');
    expect(b.out(CHAT).at(-1)).toContain('Valiyeva Malika Akramovna');
    const [row] = await db.select().from(telegramOutbox);
    expect(row!.sentAt).not.toBeNull();
    // Sent once: a second sweep has nothing to do.
    expect(await flushOutbox('account', b.front.api)).toBe(0);

    // Outside an attempt everything goes to the school menus as before.
    const before = b.out(CHAT).length;
    await b.say(CHAT, '/menu');
    expect(b.out(CHAT).length).toBeGreaterThan(before);
    expect(codeIn(b.out(CHAT).slice(before))).toBeNull();
  });

  it('the person’s own shared contact with the registered phone identifies the account; someone else’s does not', async () => {
    const b = bot();
    const student = await account('student', 'student1');
    await db.update(users).set({ phone: '+998 91 222 33 44' }).where(eq(users.id, student.user.id));
    const { payload } = await startTelegramVerification(student.user.id);
    const CHAT = 7_102;
    await b.say(CHAT, `/start ${payload}`);
    await b.contact(CHAT, '998912223344', 99_999);
    expect(b.out(CHAT).at(-1)).toContain('o‘zingizning raqamingizni');
    await b.contact(CHAT, '+998912223344', CHAT);
    expect(codeIn(b.out(CHAT))).toMatch(/^\d{6}$/);
  });

  it('a stale or foreign deep link is refused with a clear message', async () => {
    const b = bot();
    const parent = await account('parent', 'parent1');
    const { payload } = await startTelegramVerification(parent.user.id);
    await b.say(7_103, `/start ${payload}`);
    await b.say(7_104, `/start ${payload}`);
    expect(b.out(7_104).at(-1)).toContain('boshqa Telegram akkauntida ochilgan');
    await b.say(7_105, '/start v_thisTokenDoesNotExist12345678');
    expect(b.out(7_105).at(-1)).toContain('Havola noto‘g‘ri');
  });
});
