/**
 * All six Telegram bots, Premium and the Super Admin panel end to end — on the PRODUCTION builds, as the
 * two processes they are in production (website/API: server/dist; bots: bot/dist) sharing one THROWAWAY
 * database (its name must contain "e2e"). The bot process gets TEST-ONLY tokens and TELEGRAM_API_ROOT
 * pointing to a local stand-in for api.telegram.org (bot/src/test/fake-telegram.ts); simulated people
 * talk to the bots the way Telegram delivers it (long polling). No real Telegram, no real payment.
 *
 *  1. every bot is found through the Bot API (getMe) and polls; /health shows each one's real state;
 *  2. every bot answers /start (time to answer measured);
 *  3. @user28_cod_bot sends a one-time code: a wrong code counts, the code works once, the link shows on
 *     the website and in the app;
 *  4. @super_adminuz_bot: «Premium obuna olish» → «Necha muddatga…» with the four prices → order with the
 *     card → receipt → PENDING → the Super Admin gets it → approves → Premium on (website and app) → the
 *     payer is told; approving again changes nothing;
 *  5. the Super Admin panel: a person found by internal ID and by Telegram ID (a username is refused),
 *     free Premium (ADMIN_GRANTED), extending (a double tap counts once), changing the end, cancelling
 *     with a reason; history and audit; website and app show the same state at each step;
 *  6. a receipt rejected with a reason; the bots' state in the panel; the bot process stops on SIGTERM
 *     (Ctrl+C) and starts again;
 *  7. the two-bot setup the school runs (only @user28_cod_bot and @super_adminuz_bot): the codes bot also
 *     serves every role — menus for linked people, a new verification — the panel shows each bot rightly,
 *     and a test's «YANGI TEST REJALASHTIRILDI», «TEST BOSHLANDI» and «tugashiga N daqiqa qoldi» reach only
 *     that class in Telegram.
 *
 *   npm run build
 *   E2E_ALLBOTS_DB=postgres://postgres@localhost:5432/maktab28_allbots_e2e npx tsx e2e/bots-premium-e2e.ts
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { FakeTelegram, type Call } from '../bot/src/test/fake-telegram.ts';
import { TEST_JPEG, TEST_PDF } from '../packages/core/src/testing/fixtures.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.E2E_ALLBOTS_DB ?? 'postgres://postgres@localhost:5432/maktab28_allbots_e2e';
// TEST-ONLY tokens, passwords, card and Telegram ids.
const TOKENS = {
  admin: '9401:E2E-admin',
  teacher: '9402:E2E-teacher',
  student: '9403:E2E-student',
  parent: '9404:E2E-parent',
  cod: '9405:E2E-cod',
  super: '9406:E2E-super',
} as const;
type BotKey = keyof typeof TOKENS;
const NAMES: Record<BotKey, string> = {
  admin: 'maktab28_admin_e2e_bot',
  teacher: 'maktab28_teacher_e2e_bot',
  student: 'maktab28_student_e2e_bot',
  parent: 'maktab28_parent_e2e_bot',
  cod: 'test_only_cod_e2e_bot',
  super: 'test_only_super_e2e_bot',
};
const ADMIN_PASSWORD = 'TEST-ONLY-AllBots-Direktor1';
const OWNER_PASSWORD = 'TEST-ONLY-AllBots-Owner1';
const NEW_PASSWORD = 'TEST-ONLY-AllBots-Yangi1';
const CARD = '8600123456789012';
const OWNER = 6_001;
const STUDENT_TG = 6_101;
const PARENT_TG = 6_201;
const STUDENT2_TG = 6_102;
const STRANGER = 6_999;

const tg = new FakeTelegram();
const results: { name: string; ok: boolean; detail?: string }[] = [];
type Proc = { name: string; child: ChildProcess; log: string };
const allLogs: Proc[] = [];
let site: Proc | null = null;
let botProc: Proc | null = null;
let base = '';
let botBase = '';
const latencies: number[] = [];

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
async function step(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ✓ ${name}`);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    results.push({ name, ok: false, detail });
    console.log(`  ✗ ${name}\n      ${detail.split('\n').slice(0, 8).join('\n      ')}`);
  }
}
async function freePort(): Promise<number> {
  return new Promise((res) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => res(port));
    });
  });
}
async function resetDatabase() {
  const name = new URL(DB).pathname.slice(1);
  if (!/e2e/.test(name)) throw new Error(`Refusing to reset "${name}": the database name must contain "e2e"`);
  const adminUrl = new URL(DB);
  adminUrl.pathname = '/postgres';
  const c = new pg.Client({ connectionString: adminUrl.toString() });
  await c.connect();
  await c.query(`drop database if exists "${name}" with (force)`);
  await c.query(`create database "${name}"`);
  await c.end();
}
async function query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: DB });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows as T[];
  } finally {
    await c.end();
  }
}

function commonEnv(sitePort: number, uploadDir: string): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    NODE_ENV: 'production',
    DATABASE_URL: DB,
    PUBLIC_ORIGIN: `http://127.0.0.1:${sitePort}`,
    UPLOAD_DIR: uploadDir,
    ANTHROPIC_API_KEY: '',
    AI_ENABLED: 'off',
  };
}
const siteEnv = (sitePort: number, uploadDir: string): NodeJS.ProcessEnv => ({
  ...commonEnv(sitePort, uploadDir),
  HOST: '127.0.0.1',
  PORT: String(sitePort),
  SUPER_ADMIN_LOGIN: 'platforma',
  SUPER_ADMIN_PASSWORD: OWNER_PASSWORD,
  SUPER_ADMIN_NAME: 'Platforma egasi',
});
const botEnv = (botPort: number, sitePort: number, uploadDir: string): NodeJS.ProcessEnv => ({
  ...commonEnv(sitePort, uploadDir),
  BOT_HOST: '127.0.0.1',
  BOT_PORT: String(botPort),
  TELEGRAM_MODE: 'polling',
  TELEGRAM_API_ROOT: tg.apiRoot,
  BOT_ADMIN_TOKEN: TOKENS.admin,
  BOT_TEACHER_TOKEN: TOKENS.teacher,
  BOT_STUDENT_TOKEN: TOKENS.student,
  BOT_PARENT_TOKEN: TOKENS.parent,
  TELEGRAM_BOT_TOKEN: TOKENS.cod,
  TELEGRAM_ADMIN_BOT_TOKEN: TOKENS.super,
  TELEGRAM_ADMIN_CHAT_ID: String(OWNER),
});

async function spawnProc(name: string, script: string, env: NodeJS.ProcessEnv, healthUrl: string, ready: (body: any) => boolean): Promise<Proc> {
  const p: Proc = { name, child: spawn(process.execPath, [script], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] }), log: '' };
  allLogs.push(p);
  p.child.stdout!.on('data', (d) => (p.log += d.toString()));
  p.child.stderr!.on('data', (d) => (p.log += d.toString()));
  const deadline = Date.now() + 40_000;
  for (;;) {
    if (p.child.exitCode !== null) throw new Error(`${name} exited (${p.child.exitCode}):\n${p.log.slice(-2000)}`);
    try {
      const r = await fetch(healthUrl);
      if (r.ok && ready(await r.json())) return p;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) throw new Error(`${name} did not become healthy:\n${p.log.slice(-2000)}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}
async function stopProc(p: Proc | null): Promise<number | null> {
  if (!p || p.child.exitCode !== null) return p?.child.exitCode ?? null;
  const exited = new Promise<number | null>((r) => p.child.once('exit', (code) => r(code)));
  p.child.kill('SIGTERM');
  const code = await Promise.race([exited, new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), 10_000))]);
  if (code === 'timeout') {
    p.child.kill('SIGKILL');
    return -1;
  }
  return code;
}
type Health = {
  bots: { role: string; configured: boolean; shared?: boolean; state: string; username: string | null }[];
  general: { configured: boolean; state: string; username: string | null; shared?: boolean };
  platform: { configured: boolean; state: string; username: string | null; problem: string | null };
};
const allRunning = (h: Health) =>
  h.bots.every((b) => b.configured && b.state === 'running') && h.general.configured && h.general.state === 'running' && h.platform.configured && h.platform.state === 'running';
/** `twoBots`: only TELEGRAM_BOT_TOKEN and TELEGRAM_ADMIN_BOT_TOKEN, as the school runs it. */
async function startBot(botPort: number, sitePort: number, uploadDir: string, twoBots = false) {
  botBase = `http://127.0.0.1:${botPort}`;
  const env = botEnv(botPort, sitePort, uploadDir);
  if (twoBots) for (const k of ['BOT_ADMIN_TOKEN', 'BOT_TEACHER_TOKEN', 'BOT_STUDENT_TOKEN', 'BOT_PARENT_TOKEN']) delete env[k];
  botProc = await spawnProc('bot', 'bot/dist/index.js', env, `${botBase}/health`, (h: Health & { listening: boolean }) => h.listening === true && allRunning(h));
}
/** YYYY-MM-DD of the school's day (Asia/Tashkent). */
const schoolDay = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

type ApiResult = { status: number; body: any; cookie?: string };
/** `token` — the app (Bearer); `cookie` — the website (its httpOnly session cookie). */
async function api(method: string, path: string, opts: { token?: string; cookie?: string; body?: unknown } = {}): Promise<ApiResult> {
  const headers: Record<string, string> = { 'x-m28-csrf': '1', origin: base };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.cookie) headers.cookie = opts.cookie;
  const r = await fetch(`${base}${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  const setCookie = r.headers.getSetCookie?.() ?? [];
  const text = await r.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: r.status, body, cookie: setCookie.map((c) => c.split(';')[0]).join('; ') || undefined };
}
/** Signs in as the mobile app does (a Bearer token). */
async function login(name: string, password: string) {
  const r = await api('POST', '/api/auth/login', { body: { login: name, password, client: 'mobile' } });
  assert(r.status === 200, `login ${name} → ${r.status} ${JSON.stringify(r.body)}`);
  return { token: r.body.token as string, mustChange: r.body.user.mustChangePassword as boolean };
}
/** Signs in as the website does (the session cookie): the same backend as the app. */
async function webLogin(name: string, password: string): Promise<string> {
  const r = await api('POST', '/api/auth/login', { body: { login: name, password } });
  assert(r.status === 200 && r.cookie, `website login ${name} → ${r.status} ${JSON.stringify(r.body)}`);
  return r.cookie;
}
async function firstLogin(name: string, temp: string): Promise<string> {
  const s = await login(name, temp);
  const r = await api('POST', '/api/auth/change-password', { token: s.token, body: { currentPassword: temp, newPassword: NEW_PASSWORD } });
  assert(r.status === 200, `change-password ${name} → ${r.status}`);
  return r.body.token;
}

const out = (c: Call) => String(c.payload.text ?? c.payload.caption ?? '');
const SENDS = ['sendMessage', 'sendPhoto', 'sendDocument', 'editMessageText'];
const match = (s: string, m: string | RegExp) => (typeof m === 'string' ? s.includes(m) : m.test(s));
async function waitText(bot: BotKey, chat: number, expected: string | RegExp, from: number, timeoutMs = 20_000) {
  try {
    const c = await tg.waitFor((x) => x.token === TOKENS[bot] && Number(x.payload.chat_id) === chat && !x.error && SENDS.includes(x.method) && match(out(x), expected), { from, timeoutMs });
    return out(c);
  } catch {
    const seen = tg
      .since(from, TOKENS[bot], SENDS)
      .filter((x) => Number(x.payload.chat_id) === chat)
      .slice(-4)
      .map((x) => `${x.method}${x.error ? ` [${x.error}]` : ''}: ${out(x).slice(0, 300)}`);
    throw new Error(`no «${expected}» from @${NAMES[bot]} in ${chat}; last: ${seen.join(' || ') || '(nothing)'}`);
  }
}
async function say(bot: BotKey, chat: number, text: string, expected: string | RegExp) {
  const from = tg.mark();
  tg.push(TOKENS[bot], tg.textUpdate(chat, text));
  return waitText(bot, chat, expected, from);
}
async function tap(bot: BotKey, chat: number, button: string | RegExp, expected: string | RegExp) {
  const b = tg.findButton(TOKENS[bot], chat, button);
  assert(b, `button «${button}» not shown in ${chat}; visible: ${tg.buttons(TOKENS[bot], chat).slice(0, 25).join(' | ')}`);
  const from = tg.mark();
  tg.push(TOKENS[bot], tg.callbackUpdate(chat, b.data, b.messageId));
  return { text: await waitText(bot, chat, expected, from), button: b };
}
/** A button pressed again (a double tap): the toast it gets. */
async function pressAgain(bot: BotKey, chat: number, b: { data: string; messageId: number }) {
  const from = tg.mark();
  tg.push(TOKENS[bot], tg.callbackUpdate(chat, b.data, b.messageId));
  const c = await tg.waitFor((x) => x.token === TOKENS[bot] && x.method === 'answerCallbackQuery' && !x.error, { from, timeoutMs: 10_000 });
  return String(c.payload.text ?? '');
}
async function premiumOf(token: string, cookie?: string) {
  const r = await api('GET', '/api/me/subscription', cookie ? { cookie } : { token });
  assert(r.status === 200, `subscription → ${r.status}`);
  return r.body.premium as { active: boolean; source: 'paid' | 'free' | null; until: string | null; plan: { title: string } | null; amountSom: number | null };
}
const tashkentDay = (ms: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(ms)).replace(/\//g, '.');

/** @user28_cod_bot: website start → /start v_<token> → login → the code from Telegram → website confirm. */
async function verifyTelegram(token: string, loginName: string, tgId: number, opts: { wrongFirst?: boolean } = {}) {
  const start = await api('POST', '/api/me/telegram-identity/start', { token });
  assert(start.status === 200, `telegram-identity/start → ${start.status} ${JSON.stringify(start.body)}`);
  const link = String(start.body.deepLink ?? '');
  assert(link.startsWith(`https://t.me/${NAMES.cod}?start=v_`), `the deep link opens @user28_cod_bot: ${link}`);
  await say('cod', tgId, `/start ${link.split('start=')[1]}`, '28-Global maktab akkauntini tasdiqlash');
  const msg = await say('cod', tgId, loginName, 'Tasdiqlash kodingiz');
  const code = /<code>(\d{6})<\/code>/.exec(msg)?.[1];
  assert(code, `a 6-digit code in Telegram: ${msg}`);
  if (opts.wrongFirst) {
    const wrong = await api('POST', '/api/me/telegram-identity/confirm', { token, body: { code: code === '000000' ? '111111' : '000000' } });
    assert(wrong.status === 400 && /urinish/.test(JSON.stringify(wrong.body)), `a wrong code is counted: ${wrong.status} ${JSON.stringify(wrong.body)}`);
  }
  const ok = await api('POST', '/api/me/telegram-identity/confirm', { token, body: { code } });
  assert(ok.status === 200, `confirm → ${ok.status} ${JSON.stringify(ok.body)}`);
  return code;
}

async function main() {
  for (const f of ['server/dist/index.js', 'bot/dist/index.js', 'packages/core/dist/scripts/create-admin.js'])
    if (!existsSync(join(ROOT, f))) throw new Error(`Build first (npm run build): ${f} is missing`);
  const uploadDir = mkdtempSync(join(tmpdir(), 'm28-allbots-e2e-'));
  await tg.start();
  for (const k of Object.keys(TOKENS) as BotKey[]) tg.registerBot(TOKENS[k], { id: Number(TOKENS[k].split(':')[0]), username: NAMES[k], first_name: `28-Global maktab ${k}` });
  await resetDatabase();
  const port = await freePort();
  const botPort = await freePort();
  let adminToken = '';
  let ownerCookie = '';
  let studentToken = '';
  let parentToken = '';
  let studentId = '';
  let parentId = '';
  let classId = '';

  console.log('\nAll bots: one bot process, every bot found and polling');
  await step('1. every bot is found through the Bot API (getMe) and polls; /health shows each one running', async () => {
    base = `http://127.0.0.1:${port}`;
    site = await spawnProc('website/API', 'server/dist/index.js', siteEnv(port, uploadDir), `${base}/api/health`, () => true);
    await startBot(botPort, port, uploadDir);
    for (const k of Object.keys(TOKENS) as BotKey[]) {
      await tg.waitFor((c) => c.token === TOKENS[k] && c.method === 'getMe' && !c.error, { timeoutMs: 10_000 });
      await tg.waitFor((c) => c.token === TOKENS[k] && c.method === 'getUpdates', { timeoutMs: 10_000 });
    }
    const h = (await (await fetch(`${botBase}/health`)).json()) as Health;
    assert(allRunning(h), `health: ${JSON.stringify(h)}`);
    assert(h.general.username === NAMES.cod && h.platform.username === NAMES.super, `usernames: ${JSON.stringify([h.general, h.platform])}`);
    for (const p of allLogs) for (const t of Object.values(TOKENS)) assert(!p.log.includes(t), `a bot token appears in the ${p.name} log`);
  });

  await step('2. every bot answers /start (answer time measured)', async () => {
    for (const k of Object.keys(TOKENS) as BotKey[]) {
      const from = tg.mark();
      const sent = Date.now();
      tg.push(TOKENS[k], tg.textUpdate(STRANGER, '/start'));
      const c = await tg.waitFor((x) => x.token === TOKENS[k] && Number(x.payload.chat_id) === STRANGER && !x.error && SENDS.includes(x.method), { from, timeoutMs: 15_000 });
      latencies.push(c.at - sent);
      if (k === 'super') assert(out(c).includes('Telegram akkauntingizni 28-Global maktab akkauntingizga'), `the Super Admin bot tells an unlinked person how to link: ${out(c)}`);
    }
    console.log(`      (/start → javob: ${latencies.map((ms) => `${ms} ms`).join(', ')})`);
  });

  console.log('\nThe school, the platform owner, the card');
  await step('director, a student and a parent; the platform owner (SUPER_ADMIN from settings); the card for transfers', async () => {
    const r = spawn(process.execPath, ['packages/core/dist/scripts/create-admin.js', '--login', 'direktor', '--name', 'Rahimova Dilnoza'], {
      cwd: ROOT,
      env: { ...siteEnv(port, uploadDir), ADMIN_PASSWORD },
      stdio: 'pipe',
    });
    let o = '';
    r.stdout!.on('data', (d) => (o += d));
    r.stderr!.on('data', (d) => (o += d));
    assert((await new Promise<number | null>((res) => r.on('exit', res))) === 0, `create-admin failed: ${o}`);
    adminToken = (await login('direktor', ADMIN_PASSWORD)).token;
    const cls = await api('POST', '/api/admin/classes', { token: adminToken, body: { name: '9-A', gradeLevel: 9 } });
    const s = await api('POST', '/api/admin/users', { token: adminToken, body: { role: 'student', login: 'qa.oquvchi', fullName: 'Aliyev Vali', classId: cls.body.item.id } });
    const p = await api('POST', '/api/admin/users', { token: adminToken, body: { role: 'parent', login: 'qa.otaona', fullName: 'Aliyeva Malika' } });
    assert(s.status < 300 && p.status < 300, `users: ${s.status} ${p.status}`);
    studentId = s.body.user.id;
    parentId = p.body.user.id;
    classId = cls.body.item.id;
    studentToken = await firstLogin('qa.oquvchi', s.body.temporaryPassword);
    parentToken = await firstLogin('qa.otaona', p.body.temporaryPassword);
    ownerCookie = await webLogin('platforma', OWNER_PASSWORD);
    // The card is the platform's (one for every school): only the owner sets it; a school's director is refused.
    const refused = await api('PUT', '/api/platform/payment-settings', { token: adminToken, body: { enabled: true, cardNumber: CARD } });
    assert(refused.status === 403, `a director setting the card → ${refused.status}`);
    const card = await api('PUT', '/api/platform/payment-settings', { cookie: ownerCookie, body: { enabled: true, cardNumber: CARD, cardHolder: 'TEST ONLY MAKTAB', cardBank: 'TEST bank' } });
    assert(card.status === 200, `payment settings → ${card.status}`);
  });

  console.log('\n@user28_cod_bot — one-time verification codes');
  await step('3. the code comes through @user28_cod_bot: a wrong one counts, it works once, the link shows on the website and in the app', async () => {
    const code = await verifyTelegram(studentToken, 'qa.oquvchi', STUDENT_TG, { wrongFirst: true });
    const again = await api('POST', '/api/me/telegram-identity/confirm', { token: studentToken, body: { code } });
    assert(again.status >= 400, `the same code a second time is refused: ${again.status}`);
    const webCookie = await webLogin('qa.oquvchi', NEW_PASSWORD);
    for (const auth of [{ token: studentToken }, { cookie: webCookie }]) {
      const st = await api('GET', '/api/me/telegram-identity', auth);
      assert(st.status === 200 && JSON.stringify(st.body).includes(String(STUDENT_TG)), `linked state on the website and in the app: ${JSON.stringify(st.body).slice(0, 300)}`);
    }
    await verifyTelegram(parentToken, 'qa.otaona', PARENT_TG);
  });

  await step('the platform owner links @super_adminuz_bot in the configured chat (one-time code from the website)', async () => {
    const r = await api('POST', '/api/telegram/link-code', { cookie: ownerCookie });
    assert(r.status === 200, `link-code → ${r.status} ${JSON.stringify(r.body)}`);
    await say('super', OWNER, `/start ${r.body.code}`, 'Ulandi: Platforma egasi');
    await say('super', OWNER, '/menu', 'Super Admin paneli');
  });

  console.log('\n@super_adminuz_bot — buying Premium');
  await step('4. «Premium obuna olish» → the four tariffs → order with the card → receipt (PENDING) → the Super Admin approves → Premium on everywhere; approving again changes nothing', async () => {
    const home = await say('super', STUDENT_TG, '/start', 'Premium obuna olish uchun bosing');
    void home;
    const all = tg
      .since(0, TOKENS.super, ['sendMessage'])
      .filter((c) => Number(c.payload.chat_id) === STUDENT_TG)
      .map(out)
      .join('\n');
    assert(all.includes('Hozir Premium yo‘q') && all.includes(`Sizning ID raqamingiz: <code>${studentId}</code>`), `home: status and the person’s ID: ${all.slice(-600)}`);
    const plans = (await tap('super', STUDENT_TG, '💎 Premium obuna olish', 'Necha muddatga obuna olmoqchisiz?')).text.replace(/\s/g, ' ');
    for (const p of ['1 oy — <b>25 000 so‘m</b>', '2 oy — <b>45 000 so‘m</b>', '1 yil — <b>240 000 so‘m</b>', '3 yil — <b>600 000 so‘m</b>']) assert(plans.includes(p), `tariff «${p}»: ${plans}`);
    const order = (await tap('super', STUDENT_TG, /1 oy — 25/, 'Buyurtma №')).text;
    assert(order.includes('<code>8600 1234 5678 9012</code>') && order.includes('Chek yuborilishi to‘lov tasdiqlangani emas') && order.includes('CVV'), `order: ${order}`);
    const from = tg.mark();
    tg.push(TOKENS.super, tg.photoUpdate(STUDENT_TG, TEST_JPEG));
    await waitText('super', STUDENT_TG, 'Chek qabul qilindi', from);
    const [req] = await query<{ status: string; id: string }>('select id, status from payment_requests');
    assert(req?.status === 'receipt_submitted', `the request waits (PENDING): ${JSON.stringify(req)}`);
    assert((await premiumOf(studentToken)).active === false, 'a receipt alone does not give Premium');
    await tg.waitFor((c) => c.token === TOKENS.super && c.method === 'sendPhoto' && Number(c.payload.chat_id) === OWNER && !c.error, { from, timeoutMs: 15_000 });
    await tap('super', OWNER, '✅ To‘lovni tasdiqlash', 'Pul kartaga tushganini bankda tekshirdingizmi?');
    const ok = await tap('super', OWNER, 'Ha, tasdiqlayman', 'tasdiqlandi');
    const web = await premiumOf('', await webLogin('qa.oquvchi', NEW_PASSWORD));
    const app = await premiumOf(studentToken);
    assert(web.active && app.active && web.source === 'paid' && web.amountSom === 25_000 && web.until === app.until, `website and app: ${JSON.stringify({ web, app })}`);
    await waitText('super', STUDENT_TG, 'To‘lov tasdiqlandi', from, 30_000);
    const toast = await pressAgain('super', OWNER, ok.button);
    assert(toast.includes('allaqachon ko‘rib chiqilgan'), `approving twice is refused: ${toast}`);
    const [n] = await query<{ payments: string; paid: string }>("select (select count(*) from payments) as payments, (select count(*) from premium_events where action = 'PAID') as paid");
    assert(n!.payments === '1' && n!.paid === '1', `one payment, one history entry: ${JSON.stringify(n)}`);
  });

  console.log('\nSuper Admin panel — Premium by ID');
  let grantedUntil = 0;
  await step('5a. found by internal ID (a username is refused) → card → free Premium (ADMIN_GRANTED) → website and app show it, the person is told', async () => {
    await say('super', OWNER, '🔎 ID orqali boshqarish', 'Foydalanuvchini ID orqali boshqarish');
    await tap('super', OWNER, '🎁 Premium berish', 'ID raqamini');
    await say('super', OWNER, '@test_only_parent', 'username o‘zgarishi mumkin');
    const card = await say('super', OWNER, parentId, 'Davom etish');
    for (const l of [
      '👤 <b>Aliyeva Malika</b>',
      `Ichki ID: <code>${parentId}</code>`,
      `Telegram ID: <code>${PARENT_TG}</code>`,
      'Rol: Ota-ona',
      // The person's own school (since 0042 school 28 is «28-Maktab»; «28-Global maktab» is the platform's name).
      'Maktab: 28-Maktab',
      'Akkaunt: 🟢 Faol',
      'Premium: ❌ yo‘q',
    ])
      assert(card.includes(l), `card has «${l}»: ${card}`);
    await tap('super', OWNER, '▶️ Davom etish', 'Muddatni tanlang');
    await tap('super', OWNER, /^1 oy$/, 'Sababini yozing');
    await say('super', OWNER, 'Faol ota-ona — TEST', 'Tasdiqlang');
    await tap('super', OWNER, '✅ Tasdiqlash', 'Premium berildi (bepul)');
    const web = await premiumOf('', await webLogin('qa.otaona', NEW_PASSWORD));
    const app = await premiumOf(parentToken);
    assert(web.active && web.source === 'free' && web.amountSom === null && web.plan?.title === '1 oy (bepul)' && web.until === app.until, `website and app: ${JSON.stringify({ web, app })}`);
    grantedUntil = new Date(web.until!).getTime();
    await waitText('super', PARENT_TG, 'Sizga Premium berildi', 0, 30_000);
    const [pay] = await query<{ n: string }>('select count(*) as n from payments');
    assert(pay!.n === '1', 'a free Premium is not a payment');
  });

  await step('5b. extend, found by Telegram ID: added to the current end; a double tap counts once', async () => {
    await say('super', OWNER, '🔎 ID orqali boshqarish', 'Foydalanuvchini ID orqali boshqarish');
    await tap('super', OWNER, '➕ Uzaytirish', 'ID raqamini');
    const card = await say('super', OWNER, String(PARENT_TG), 'Davom etish');
    assert(card.includes('Topildi: Telegram ID orqali') && card.includes('Premium: ✅ faol — 1 oy (bepul)'), `card: ${card}`);
    await tap('super', OWNER, '▶️ Davom etish', 'yangi muddat shunga qo‘shiladi');
    await tap('super', OWNER, /^2 oy$/, 'Sababini yozing');
    await say('super', OWNER, 'Bonus — TEST', `hozirgi Premium tugagach (${tashkentDay(grantedUntil)})`);
    const done = await tap('super', OWNER, '✅ Tasdiqlash', 'Premium uzaytirildi');
    const until = new Date((await premiumOf(parentToken)).until!).getTime();
    const expected = new Date(grantedUntil);
    expected.setUTCMonth(expected.getUTCMonth() + 2);
    assert(until === expected.getTime(), `+2 months from the old end: ${new Date(until).toISOString()} vs ${expected.toISOString()}`);
    const toast = await pressAgain('super', OWNER, done.button);
    assert(toast === 'Bu amal allaqachon bajarilgan', `double tap: ${toast}`);
    assert(new Date((await premiumOf(parentToken)).until!).getTime() === until, 'still extended once');
    grantedUntil = until;
  });

  await step('5c. change the end (shorter, said plainly) and cancel with a reason: website and app follow at once', async () => {
    const near = tashkentDay(Date.now() + 15 * 86_400_000);
    await say('super', OWNER, '🔎 ID orqali boshqarish', 'Foydalanuvchini ID orqali boshqarish');
    await tap('super', OWNER, '✏️ Muddatni o‘zgartirish', 'ID raqamini');
    await say('super', OWNER, parentId, 'Davom etish');
    await tap('super', OWNER, '▶️ Davom etish', 'Yangi tugash sanasini yuboring');
    await say('super', OWNER, near, 'Sababini yozing');
    await say('super', OWNER, 'Xato berilgan — TEST', 'Muddat QISQARADI');
    await tap('super', OWNER, '✅ Tasdiqlash', `→ <b>${near}</b>`);
    assert(tashkentDay(new Date((await premiumOf(parentToken)).until!).getTime()) === near, 'the app shows the new end');
    await say('super', OWNER, '🔎 ID orqali boshqarish', 'Foydalanuvchini ID orqali boshqarish');
    await tap('super', OWNER, '⛔️ Bekor qilish', 'ID raqamini');
    await say('super', OWNER, parentId, 'Davom etish');
    await tap('super', OWNER, '▶️ Davom etish', 'Bekor qilish sababini yozing');
    await say('super', OWNER, 'Ota-ona iltimosi — TEST', 'Premiumni bekor qilish');
    await tap('super', OWNER, '✅ Ha, bekor qilaman', 'Premium bekor qilindi');
    const web = await premiumOf('', await webLogin('qa.otaona', NEW_PASSWORD));
    const app = await premiumOf(parentToken);
    assert(!web.active && !app.active, `cancelled everywhere: ${JSON.stringify({ web, app })}`);
    await waitText('super', PARENT_TG, 'Premium bekor qilindi', 0, 30_000);
  });

  await step('5d. history and audit: every change with who, how found, before → after and the reason', async () => {
    await say('super', OWNER, '🔎 ID orqali boshqarish', 'Foydalanuvchini ID orqali boshqarish');
    await tap('super', OWNER, '📜 Obuna tarixi', 'ID raqamini');
    const h = await say('super', OWNER, parentId, 'Obuna tarixi</b>');
    for (const t of [
      'Bekor qilindi',
      'sabab: Ota-ona iltimosi — TEST',
      'Tugash sanasi o‘zgartirildi',
      'Uzaytirildi',
      'Bepul berildi (ADMIN_GRANTED)',
      'Telegram ID orqali',
      'ichki ID orqali',
      'Platforma egasi',
    ])
      assert(h.includes(t), `history has «${t}»: ${h}`);
    const a = await say('super', OWNER, '🧾 Audit tarixi', 'Audit tarixi');
    for (const t of [
      'Premium bekor qilindi → Aliyeva Malika',
      'Premium tugash sanasi o‘zgartirildi',
      'Premium muddati uzaytirildi',
      'Premium bepul berildi (ADMIN_GRANTED)',
      'To‘lov tasdiqlandi — Premium yoqildi',
    ])
      assert(a.includes(t), `audit has «${t}»: ${a}`);
    const rows = await query<{ action: string; found_by: string | null; actor: string }>(
      'select e.action, e.found_by, u.full_name as actor from premium_events e left join users u on u.id = e.actor_id where e.user_id = $1 order by e.created_at',
      [parentId],
    );
    assert(
      JSON.stringify(rows.map((r) => [r.action, r.found_by])) ===
        JSON.stringify([
          ['ADMIN_GRANTED', 'user_id'],
          ['EXTENDED', 'telegram_id'],
          ['CHANGED', 'user_id'],
          ['CANCELLED', 'user_id'],
        ]),
      `events: ${JSON.stringify(rows)}`,
    );
  });

  console.log('\nRejection, the panel, stop and start');
  await step('6a. a receipt rejected with a reason: the payer gets the reason, no Premium', async () => {
    await say('super', PARENT_TG, '💎 Premium obuna olish', 'Necha muddatga obuna olmoqchisiz?');
    await tap('super', PARENT_TG, /2 oy — 45/, 'Buyurtma №');
    const from = tg.mark();
    tg.push(TOKENS.super, tg.documentUpdate(PARENT_TG, TEST_PDF, 'chek.pdf', 'application/pdf'));
    await waitText('super', PARENT_TG, 'Chek qabul qilindi', from);
    await tg.waitFor((c) => c.token === TOKENS.super && c.method === 'sendDocument' && Number(c.payload.chat_id) === OWNER && !c.error, { from, timeoutMs: 15_000 });
    await tap('super', OWNER, '❌ Rad etish', 'Rad etish sababini yozing');
    await say('super', OWNER, 'Summa kartaga tushmagan — TEST', 'rad etildi');
    await waitText('super', PARENT_TG, 'Summa kartaga tushmagan — TEST', from, 30_000);
    assert(!(await premiumOf(parentToken)).active, 'no Premium after a rejection');
  });

  await step('6b. the panel: statistics, payment lists, each bot’s real state', async () => {
    const st = await say('super', OWNER, '📊 Statistika', 'Platforma holati va statistika');
    assert(st.includes('Premium hozir: 1 kishi — to‘lovli 1, bepul 0') && st.includes('tasdiqlangan 1, rad etilgan 1'), `statistics: ${st}`);
    await say('super', OWNER, '🗂 To‘lov arizalari', 'Qaysi ro‘yxat kerak?');
    const ok = await tap('super', OWNER, '✅ Tasdiqlangan', 'Tasdiqlangan to‘lovlar');
    assert(ok.text.includes('Aliyev Vali'), `approved list: ${ok.text}`);
    const bots = await say('super', OWNER, '🤖 Botlar holati', 'Botlar holati');
    for (const t of [
      `Premium va Super Admin boti: @${NAMES.super} — ishlayapti`,
      `Tasdiqlash kodlari boti: @${NAMES.cod} — ishlayapti`,
      `O‘quvchi boti: @${NAMES.student} — ishlayapti`,
      `Ma’muriyat boti: @${NAMES.admin} — ishlayapti`,
    ])
      assert(bots.includes(t), `bots: «${t}» in ${bots}`);
  });

  await step('6c. the bot process stops on SIGTERM (as Ctrl+C) and starts again: every bot answers again', async () => {
    const code = await stopProc(botProc);
    assert(code === 0, `the bot process exits cleanly (code ${code})`);
    assert(/SIGTERM received, shutting down/.test(botProc!.log), 'it says it is shutting down');
    let down = false;
    try {
      await fetch(`${botBase}/health`);
    } catch {
      down = true;
    }
    assert(down, 'nothing listens after the stop');
    await startBot(botPort, port, uploadDir);
    for (const k of Object.keys(TOKENS) as BotKey[]) {
      const from = tg.mark();
      tg.push(TOKENS[k], tg.textUpdate(STRANGER, '/start'));
      await tg.waitFor((x) => x.token === TOKENS[k] && Number(x.payload.chat_id) === STRANGER && !x.error && SENDS.includes(x.method), { from, timeoutMs: 15_000 });
    }
    for (const p of allLogs) for (const t of Object.values(TOKENS)) assert(!p.log.includes(t), `a bot token appears in the ${p.name} log`);
  });

  console.log('\nTwo bots only: @user28_cod_bot (codes and every role) and @super_adminuz_bot');
  await step('7a. two bots only: the codes bot serves every role, linked people get their own menu, the panel shows each bot rightly', async () => {
    await stopProc(botProc);
    const from = tg.mark();
    await startBot(botPort, port, uploadDir, true);
    const h = (await (await fetch(`${botBase}/health`)).json()) as Health;
    assert(
      h.bots.every((b) => b.configured && b.shared && b.username === NAMES.cod && b.state === 'running'),
      `every role on the codes bot: ${JSON.stringify(h.bots)}`,
    );
    assert(h.general.configured && h.general.shared && h.general.username === NAMES.cod, `the codes bot: ${JSON.stringify(h.general)}`);
    assert(h.platform.username === NAMES.super && h.platform.state === 'running', `the Super Admin bot: ${JSON.stringify(h.platform)}`);
    const roleTokens = [TOKENS.admin, TOKENS.teacher, TOKENS.student, TOKENS.parent];
    assert(!tg.since(from).some((c) => roleTokens.includes(c.token as (typeof roleTokens)[number])), 'the four role bots are not used any more');
    await say('cod', STUDENT_TG, '/start', 'Assalomu alaykum, Vali!');
    await say('cod', PARENT_TG, '/start', 'Assalomu alaykum, Malika!');
    const bots = await say('super', OWNER, '🤖 Botlar holati', 'Botlar holati');
    assert(bots.includes(`Tasdiqlash kodlari va rollar boti (`) && bots.includes(`@${NAMES.cod} — ishlayapti`), `the codes bot line: ${bots}`);
    assert(!bots.includes('TELEGRAM_BOT_TOKEN yo‘q') && !bots.includes('BOT_STUDENT_TOKEN'), `no bot shown as off or missing: ${bots}`);
  });

  let student2Token = '';
  await step('7b. a new verification on the codes bot in the two-bot setup: code, link, then the student menu', async () => {
    const s2 = await api('POST', '/api/admin/users', { token: adminToken, body: { role: 'student', login: 'qa.oquvchi2', fullName: 'Karimova Nodira', classId } });
    assert(s2.status < 300, `second student: ${s2.status}`);
    student2Token = await firstLogin('qa.oquvchi2', s2.body.temporaryPassword);
    await verifyTelegram(student2Token, 'qa.oquvchi2', STUDENT2_TG);
    await say('cod', STUDENT2_TG, '/start', 'Assalomu alaykum, Nodira!');
  });

  await step('7c. a test reaches only its class in Telegram: «YANGI TEST REJALASHTIRILDI», «TEST BOSHLANDI», «tugashiga N daqiqa qoldi»', async () => {
    const subj = await api('POST', '/api/admin/subjects', { token: adminToken, body: { name: 'Fizika' } });
    const t = await api('POST', '/api/admin/users', { token: adminToken, body: { role: 'teacher', login: 'qa.oqituvchi', fullName: 'Tursunov Akmal' } });
    assert(subj.status < 300 && t.status < 300, `subject and teacher: ${subj.status} ${t.status}`);
    const teacherToken = await firstLogin('qa.oqituvchi', t.body.temporaryPassword);
    const ta = await api('POST', '/api/admin/assignments', { token: adminToken, body: { teacherId: t.body.user.id, classId, subjectId: subj.body.item.id } });
    const from = tg.mark();
    const ex = await api('POST', '/api/exams/schedule', {
      token: teacherToken,
      body: {
        assignmentId: ta.body.item.id,
        title: 'Kinematika',
        date: schoolDay(Date.now() + 86_400_000),
        time: '10:00',
        timeLimitMin: 30,
        questions: [{ type: 'single', text: 'Tezlik birligi?', options: ['m/s', 'kg', 'N'], correct: [0], imageId: null }],
      },
    });
    assert(ex.status === 201, `scheduled: ${ex.status} ${JSON.stringify(ex.body).slice(0, 300)}`);
    for (const chat of [STUDENT_TG, STUDENT2_TG]) await waitText('cod', chat, 'YANGI TEST REJALASHTIRILDI', from, 30_000);
    const opens = new Date(ex.body.exam.opensAt).getTime();
    const closes = new Date(ex.body.exam.closesAt).getTime();
    // The every-minute job, at the opening minute and 6 minutes before the end (its own clock).
    process.env.DATABASE_URL = DB;
    const core = await import('../packages/core/dist/services/exams.js');
    const coreDb = await import('../packages/core/dist/db/index.js');
    try {
      const at = tg.mark();
      assert((await core.sendExamNotices(new Date(opens + 30_000))) === 2, 'two students told it began');
      for (const chat of [STUDENT_TG, STUDENT2_TG]) {
        const card = await waitText('cod', chat, 'TEST BOSHLANDI', at, 30_000);
        assert(card.includes('Kinematika') && card.includes('Fizika'), `the card: ${card}`);
      }
      // The card links to the test itself (an inline button needs an https site; here it is the line with the link).
      const sent = tg.since(at, TOKENS.cod, ['sendMessage']).find((c) => Number(c.payload.chat_id) === STUDENT_TG && out(c).includes('TEST BOSHLANDI'));
      assert(out(sent!).includes(`Testni boshlash: http://127.0.0.1:${port}/app/exams/${ex.body.exam.id}`), `the link to the test: ${out(sent!)}`);
      const late = tg.mark();
      assert((await core.sendExamNotices(new Date(closes - 6 * 60_000))) === 2, 'both reminded (neither handed it in)');
      const reminder = await waitText('cod', STUDENT2_TG, 'TESTNING TUGASHIGA 6 DAQIQA QOLDI', late, 30_000);
      assert(reminder.includes('hali topshirmadingiz'), `the reminder: ${reminder}`);
      await new Promise((r) => setTimeout(r, 1500));
      const toParent = tg.since(from).filter((c) => Number(c.payload.chat_id) === PARENT_TG && /TEST/.test(out(c)));
      assert(toParent.length === 0, 'nothing about the test to the parent (not in the class)');
    } finally {
      await coreDb.pool.end();
    }
  });

  await stopProc(botProc);
  await stopProc(site);
  await tg.close();
  rmSync(uploadDir, { recursive: true, force: true });
}

main()
  .catch((err) => {
    results.push({ name: 'run without an unexpected error', ok: false, detail: err instanceof Error ? err.stack : String(err) });
    console.log(`  ✗ ${err instanceof Error ? err.stack : err}`);
  })
  .finally(async () => {
    await stopProc(botProc).catch(() => undefined);
    await stopProc(site).catch(() => undefined);
    const failed = results.filter((r) => !r.ok);
    const worst = latencies.length ? Math.max(...latencies) : null;
    console.log(`\nAll bots + Premium E2E: ${results.length - failed.length} passed, ${failed.length} failed${worst !== null ? ` · /start javobi eng sekini ${worst} ms` : ''}`);
    if (failed.length) {
      for (const p of allLogs) console.log(`\n--- ${p.name} log (tail) ---\n${p.log.slice(-1500)}`);
      process.exitCode = 1;
    }
  });
