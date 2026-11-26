/**
 * End-to-end check of the Telegram bots and the website on the PRODUCTION builds, running as the two
 * separate processes they are in production: the website/API (server/dist) and the bot process
 * (bot/dist), sharing one database and one upload directory. The bot process gets fake tokens and
 * TELEGRAM_API_ROOT pointing to a local stand-in for api.telegram.org (bot/src/test/fake-telegram.ts).
 * Simulated users talk to the bots exactly like Telegram would deliver it — long polling first, then
 * webhooks with the secret header, then with bots switched off. Notifications created on the website
 * must reach Telegram through the database (LISTEN/NOTIFY), also after the bot process restarts.
 * A throwaway database is used; nothing here touches real Telegram or real school data.
 *
 *   npm run build
 *   E2E_BOTS_DB=postgres://postgres@localhost:5433/maktab28_bots_e2e npx tsx e2e/bots-e2e.ts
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

type Role = 'admin' | 'teacher' | 'student' | 'parent';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.E2E_BOTS_DB ?? 'postgres://postgres@localhost:5433/maktab28_bots_e2e';
const ADMIN_PASSWORD = 'BotsE2e-Direktor-2026'; // TEST-ONLY, throwaway database (not «login + digits»: create-admin refuses those)
const TOKENS: Record<Role, string> = { admin: '9101:E2E-admin', teacher: '9102:E2E-teacher', student: '9103:E2E-student', parent: '9104:E2E-parent' };
/** The fifth bot (TELEGRAM_BOT_TOKEN next to the four role bots): help, accounts, access. */
const GENERAL = '9105:E2E-general';
const WEBHOOK_SECRET = 'e2e-webhook-secret-0123456789abcdef';

const tg = new FakeTelegram();
const results: { name: string; ok: boolean; detail?: string }[] = [];
type Proc = { name: string; child: ChildProcess; log: string };
let site: Proc | null = null;
let botProc: Proc | null = null;
/** Logs of every process started, for the token-leak check and failure output. */
const allLogs: Proc[] = [];
let base = ''; // website + API
let botBase = ''; // bot process: /health and, in webhook mode, the webhooks

// ---------------- helpers ----------------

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
    console.log(`  ✗ ${name}\n      ${detail.split('\n').slice(0, 6).join('\n      ')}`);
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
  const url = new URL(DB);
  const name = url.pathname.slice(1);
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

type Mode = 'polling' | 'webhook' | 'off';

function commonEnv(sitePort: number, uploadDir: string): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    ...(process.env.TZ ? { TZ: process.env.TZ } : {}),
    NODE_ENV: 'production',
    DATABASE_URL: DB,
    PUBLIC_ORIGIN: `http://127.0.0.1:${sitePort}`,
    // The SAME upload directory for both processes (a shared volume in production).
    UPLOAD_DIR: uploadDir,
    ANTHROPIC_API_KEY: '',
    AI_ENABLED: 'off',
  };
}

/** Website/API process: no bot tokens at all — it never talks to Telegram. */
const siteEnv = (sitePort: number, uploadDir: string): NodeJS.ProcessEnv => ({ ...commonEnv(sitePort, uploadDir), HOST: '127.0.0.1', PORT: String(sitePort) });

/** Bot process: the five tokens, Telegram mode and its own small HTTP server. */
const botEnv = (mode: Mode, botPort: number, sitePort: number, uploadDir: string): NodeJS.ProcessEnv => ({
  ...commonEnv(sitePort, uploadDir),
  BOT_HOST: '127.0.0.1',
  BOT_PORT: String(botPort),
  TELEGRAM_MODE: mode,
  TELEGRAM_API_ROOT: tg.apiRoot,
  BOT_ADMIN_TOKEN: TOKENS.admin,
  BOT_TEACHER_TOKEN: TOKENS.teacher,
  BOT_STUDENT_TOKEN: TOKENS.student,
  BOT_PARENT_TOKEN: TOKENS.parent,
  TELEGRAM_BOT_TOKEN: GENERAL,
  TELEGRAM_WEBHOOK_SECRET: WEBHOOK_SECRET,
  TELEGRAM_WEBHOOK_BASE_URL: `http://127.0.0.1:${botPort}`,
});

async function spawnProc(name: string, script: string, env: NodeJS.ProcessEnv, healthUrl: string, ready: (body: any) => boolean): Promise<Proc> {
  const p: Proc = { name, child: spawn(process.execPath, [script], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] }), log: '' };
  allLogs.push(p);
  p.child.stdout!.on('data', (d) => (p.log += d.toString()));
  p.child.stderr!.on('data', (d) => (p.log += d.toString()));
  const deadline = Date.now() + 30_000;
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

async function stopProc(p: Proc | null) {
  if (!p || p.child.exitCode !== null) return;
  const exited = new Promise((r) => p.child.once('exit', r));
  p.child.kill('SIGTERM');
  await Promise.race([exited, new Promise((r) => setTimeout(r, 10_000))]);
  if (p.child.exitCode === null) p.child.kill('SIGKILL');
}

async function startSite(sitePort: number, uploadDir: string) {
  base = `http://127.0.0.1:${sitePort}`;
  site = await spawnProc('website/API', 'server/dist/index.js', siteEnv(sitePort, uploadDir), `${base}/api/health`, () => true);
}

/** Starts the bot process; outside "off" mode it is ready once it listens for the website's notifications. */
async function startBot(mode: Mode, botPort: number, sitePort: number, uploadDir: string) {
  botBase = `http://127.0.0.1:${botPort}`;
  // Bots connect to Telegram in the background: wait until every configured one is really running.
  botProc = await spawnProc(
    'bot',
    'bot/dist/index.js',
    botEnv(mode, botPort, sitePort, uploadDir),
    `${botBase}/health`,
    (h) => mode === 'off' || (h.listening === true && (h.bots as { configured: boolean; state: string }[]).filter((b) => b.configured).every((b) => b.state === 'running')),
  );
}

async function stopAll() {
  await stopProc(botProc);
  await stopProc(site);
}

type ApiResult = { status: number; body: any; raw: Buffer; type: string };
async function api(method: string, path: string, opts: { token?: string; body?: unknown } = {}): Promise<ApiResult> {
  const headers: Record<string, string> = { 'x-m28-csrf': '1', origin: base };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const r = await fetch(`${base}${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  const raw = Buffer.from(await r.arrayBuffer());
  const type = r.headers.get('content-type') ?? '';
  return { status: r.status, raw, type, body: type.includes('json') ? JSON.parse(raw.toString() || 'null') : raw.toString() };
}

async function login(loginName: string, password: string): Promise<{ token: string; mustChange: boolean }> {
  const r = await api('POST', '/api/auth/login', { body: { login: loginName, password, client: 'mobile' } });
  assert(r.status === 200, `login ${loginName} → ${r.status} ${JSON.stringify(r.body)}`);
  return { token: r.body.token, mustChange: r.body.user.mustChangePassword };
}

/** Temporary password → own password, as every imported user must do first. */
async function firstLogin(loginName: string, temp: string): Promise<string> {
  const s = await login(loginName, temp);
  assert(s.mustChange, `${loginName} should have to change the temporary password`);
  const r = await api('POST', '/api/auth/change-password', { token: s.token, body: { currentPassword: temp, newPassword: `Yangi${temp}9` } });
  assert(r.status === 200, `change-password ${loginName} → ${r.status}`);
  return r.body.token;
}

const out = (c: Call) => String(c.payload.text ?? c.payload.caption ?? '');
const SENDS = ['sendMessage', 'sendPhoto', 'sendDocument', 'editMessageText'];
const match = (s: string, m: string | RegExp) => (typeof m === 'string' ? s.includes(m) : m.test(s));

async function waitText(role: Role, chat: number, expected: string | RegExp, from: number, timeoutMs = 20_000): Promise<string> {
  const c = await tg.waitFor((x) => x.token === TOKENS[role] && Number(x.payload.chat_id) === chat && !x.error && SENDS.includes(x.method) && match(out(x), expected), { from, timeoutMs });
  return out(c);
}

async function say(role: Role, chat: number, text: string, expected: string | RegExp) {
  const from = tg.mark();
  tg.push(TOKENS[role], tg.textUpdate(chat, text));
  return waitText(role, chat, expected, from);
}

async function upload(role: Role, chat: number, kind: 'doc' | 'photo', data: Buffer, name: string, expected: string | RegExp, mime = 'application/pdf') {
  const from = tg.mark();
  tg.push(TOKENS[role], kind === 'doc' ? tg.documentUpdate(chat, data, name, mime) : tg.photoUpdate(chat, data));
  return waitText(role, chat, expected, from);
}

type Expect = string | RegExp | { document: true } | { photo: true } | { method: string };
async function tap(role: Role, chat: number, button: string | RegExp, expected: Expect) {
  const b = tg.findButton(TOKENS[role], chat, button);
  assert(b, `button «${button}» not shown to ${role} ${chat}; visible: ${tg.buttons(TOKENS[role], chat).slice(0, 25).join(' | ')}`);
  const from = tg.mark();
  tg.push(TOKENS[role], tg.callbackUpdate(chat, b.data, b.messageId));
  if (typeof expected === 'object' && !(expected instanceof RegExp)) {
    const method = 'document' in expected ? 'sendDocument' : 'photo' in expected ? 'sendPhoto' : expected.method;
    const c = await tg.waitFor((x) => x.token === TOKENS[role] && Number(x.payload.chat_id) === chat && x.method === method && !x.error, { from });
    return c;
  }
  return waitText(role, chat, expected, from);
}

/** A notification delivered by the role's bot to a linked chat. */
const notified = (role: Role, chat: number, text: string, from: number) => waitText(role, chat, text, from, 20_000);

function csv(rows: string[][]) {
  return Buffer.from(rows.map((r) => r.join(';')).join('\n'), 'utf8');
}

async function linkBot(role: Role, token: string, chat: number) {
  const r = await api('POST', '/api/telegram/link-code', { token });
  assert(r.status === 200, `link-code → ${r.status}`);
  assert(r.body.deepLink === `https://t.me/maktab28_${role}_e2e_bot?start=${r.body.code}`, `deep link points to the role bot: ${r.body.deepLink}`);
  await say(role, chat, `/start ${r.body.code}`, 'Hisob ulandi');
}

/**
 * Temporary passwords of the imported accounts, read on the WEBSITE. The imports were confirmed in the
 * admin bot, so the website only knows that the slips are in Telegram (they live in the bot process's
 * memory): like an admin who lost the slips, it makes new temporary passwords there.
 */
async function credentials(adminToken: string) {
  const jobs = (await api('GET', '/api/admin/imports', { token: adminToken })).body.items as {
    id: string;
    status: string;
    kind: string;
    credentialsAvailable: boolean;
    slipsVia: string | null;
    result: { credentials?: number } | null;
  }[];
  const map = new Map<string, { login: string; password: string; role: string; className: string }>();
  for (const j of jobs.filter((x) => x.status === 'committed' && (x.result?.credentials ?? 0) > 0)) {
    assert(j.slipsVia === 'telegram' && !j.credentialsAvailable, `slips of a bot import are reported as being in Telegram: ${JSON.stringify(j)}`);
    const regen = await api('POST', `/api/admin/imports/${j.id}/regenerate-passwords`, { token: adminToken, body: {} });
    assert(regen.status === 200 && regen.body.accounts > 0, `regenerate on the website → ${regen.status} ${JSON.stringify(regen.body)}`);
    const r = await api('GET', `/api/admin/imports/${j.id}/credentials.csv`, { token: adminToken });
    if (r.status !== 200) continue;
    for (const line of r.raw.toString('utf8').replace(/^﻿/, '').split(/\r?\n/).slice(1).filter(Boolean)) {
      const [fullName, role, className, loginName, password] = line.split(';');
      map.set(fullName!, { login: loginName!, password: password!, role: role!, className: className! });
    }
  }
  return map;
}

// ---------------- scenario ----------------

async function main() {
  for (const f of ['server/dist/index.js', 'bot/dist/index.js', 'packages/core/dist/scripts/create-admin.js'])
    if (!existsSync(join(ROOT, f))) throw new Error(`Build first (npm run build): ${f} is missing`);
  const uploadDir = mkdtempSync(join(tmpdir(), 'm28-bots-e2e-'));
  await tg.start();
  for (const r of Object.keys(TOKENS) as Role[]) tg.registerBot(TOKENS[r], { id: Number(TOKENS[r].split(':')[0]), username: `maktab28_${r}_e2e_bot`, first_name: `28-Global maktab ${r}` });
  tg.registerBot(GENERAL, { id: 9105, username: 'maktab28_help_e2e_bot', first_name: '28-Global maktab yordam' });
  await resetDatabase();
  const port = await freePort();
  const botPort = await freePort();

  // Users of the simulated school (Telegram user ids).
  const ADMIN = 5001;
  const TEACHER = 5101;
  const STUDENT = 5201;
  const PARENT = 5301;

  let adminToken = '';
  let teacherToken = '';
  let studentToken = '';
  let parentToken = '';

  console.log('\n1) Polling mode (production builds, website and bot as separate processes)');
  await step('website/API and the bot process start separately; the bot polls with five bots (four roles + help)', async () => {
    await startSite(port, uploadDir);
    await startBot('polling', botPort, port, uploadDir);
    for (const token of [...Object.values(TOKENS), GENERAL]) {
      await tg.waitFor((c) => c.token === token && c.method === 'getMe', { timeoutMs: 10_000 });
      await tg.waitFor((c) => c.token === token && c.method === 'deleteWebhook', { timeoutMs: 10_000 });
      await tg.waitFor((c) => c.token === token && c.method === 'getUpdates', { timeoutMs: 10_000 });
      await tg.waitFor((c) => c.token === token && c.method === 'setMyCommands', { timeoutMs: 10_000 });
    }
    for (const p of allLogs) assert(!p.log.includes(TOKENS.admin) && !p.log.includes('E2E-teacher') && !p.log.includes('E2E-general'), `bot tokens must never appear in the ${p.name} log`);
    const deadline = Date.now() + 10_000;
    let health = (await (await fetch(`${botBase}/health`)).json()) as { bots: { role: Role; state: string }[]; general: { configured: boolean; state: string; username: string | null } };
    while (health.general.state !== 'running' && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 200));
      health = (await (await fetch(`${botBase}/health`)).json()) as typeof health;
    }
    assert(
      health.bots.every((b) => b.state === 'running') && health.general.configured && health.general.state === 'running' && health.general.username === 'maktab28_help_e2e_bot',
      `bot health: ${JSON.stringify(health)}`,
    );
    assert(/maktab28_help_e2e_bot ready \(polling\) — yordam boti/.test(botProc!.log), `the help bot says what it is in the log:\n${botProc!.log.slice(-800)}`);
  });

  await step('profile: commands, descriptions and avatars are set', async () => {
    for (const role of Object.keys(TOKENS) as Role[]) {
      const desc = await tg.waitFor((c) => c.token === TOKENS[role] && c.method === 'setMyDescription', { timeoutMs: 10_000 });
      assert(String(desc.payload.description).includes('28-Global maktab'), 'description mentions the school');
      await tg.waitFor((c) => c.token === TOKENS[role] && c.method === 'setMyProfilePhoto', { timeoutMs: 10_000 });
    }
  });

  await step('first administrator is created and links the admin bot', async () => {
    const r = spawn(process.execPath, ['packages/core/dist/scripts/create-admin.js', '--login', 'direktor', '--name', 'Rahimova Dilnoza'], {
      cwd: ROOT,
      env: { ...siteEnv(port, uploadDir), ADMIN_PASSWORD },
      stdio: 'pipe',
    });
    let o = '';
    r.stdout!.on('data', (d) => (o += d));
    r.stderr!.on('data', (d) => (o += d));
    const code = await new Promise<number | null>((res) => r.on('exit', res));
    assert(code === 0, `create-admin failed: ${o}`);
    adminToken = (await login('direktor', ADMIN_PASSWORD)).token;
    // The website's admin panel shows what the separate bot process reported.
    const sys = await api('GET', '/api/admin/system', { token: adminToken });
    const bots = sys.body.bots as { role: Role; state: string; username: string; mode: string; configured: boolean }[];
    assert(
      bots.length === 4 && bots.every((b) => b.configured && b.state === 'running' && b.mode === 'polling' && b.username === `maktab28_${b.role}_e2e_bot`),
      `admin panel bot status: ${JSON.stringify(bots)}`,
    );
    // Not linked yet: the bot explains how to connect and shares nothing.
    await say('admin', ADMIN, '📊 Statistika', 'Telegramni ulash');
    await linkBot('admin', adminToken, ADMIN);
  });

  await step('admin imports teachers from CSV (preview → confirm → login slips)', async () => {
    await say('admin', ADMIN, '📥 Import', 'Excel (.xlsx) yoki CSV');
    await tap('admin', ADMIN, '🧑‍🏫 O‘qituvchilar', 'yuboring');
    const preview = await upload(
      'admin',
      ADMIN,
      'doc',
      csv([
        ['F.I.Sh.', 'Telefon', 'Fan', 'Sinflar'],
        ['Karimov Anvar Olimovich', '90 123 45 67', 'Matematika', '7-A, 7-B'],
        ['Saidova Gulnora', '91 222 33 44', 'Ona tili', '7-A'],
      ]),
      'oqituvchilar.csv',
      'O‘qituvchilar',
      'text/csv',
    );
    assert(preview.includes('✅ Yangi: 2'), `teacher preview: ${preview}`);
    await tap('admin', ADMIN, '✅ Tasdiqlash', 'saqlandi');
    const slips = await tap('admin', ADMIN, '🔑 Login varaqalari', { document: true });
    assert(String(slips.payload.protect_content) === 'true', 'login slips are protected from forwarding');
    assert(Object.values(slips.files)[0]!.data.subarray(0, 5).toString() === '%PDF-', 'login slips are a PDF');
  });

  await step('admin imports students with parents (type detected automatically)', async () => {
    const preview = await upload(
      'admin',
      ADMIN,
      'doc',
      csv([
        ['F.I.Sh.', 'Sinf', 'Ota-ona F.I.Sh.', 'Ota-ona telefoni'],
        ['Aliyev Vali', '7-A', 'Aliyeva Malika', '90 999 88 77'],
        ['Aliyeva Laylo', '7-A', 'Aliyeva Malika', '90 999 88 77'],
        ['Toshmatov Sardor', '7-B', 'Toshmatova Dilfuza', '93 111 22 33'],
        ['Noma’lum', '15-Z', '', ''],
      ]),
      'oquvchilar.csv',
      'O‘quvchilar',
      'text/csv',
    );
    assert(preview.includes('✅ Yangi: 3') && preview.includes('❌ Xato: 1'), `student preview: ${preview}`);
    await tap('admin', ADMIN, '✅ Tasdiqlash', 'saqlandi');
  });

  await step('admin imports the timetable; a clash is reported and not saved', async () => {
    const rows = [['Sinf', 'Kun', 'Dars', 'Vaqt', 'Fan', 'O‘qituvchi', 'Xona']];
    for (const day of ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba']) {
      rows.push(['7-A', day, '1', '08:00-08:45', 'Matematika', 'Karimov A.', '204']);
      rows.push(['7-A', day, '2', '08:50-09:35', 'Ona tili', 'Saidova G.', '205']);
      rows.push(['7-B', day, '2', '08:50-09:35', 'Matematika', 'Karimov A.', '204']);
    }
    // Karimov is in 7-A at that time: both clashing rows are rejected (the importer never guesses which one is right).
    rows.push(['7-B', 'Dushanba', '1', '08:00-08:45', 'Matematika', 'Karimov A.', '206']);
    await say('admin', ADMIN, '📥 Import', 'CSV');
    await tap('admin', ADMIN, '🗓 Dars jadvali', 'yuboring');
    const preview = await upload('admin', ADMIN, 'doc', csv(rows), 'jadval.csv', 'Dars jadvali', 'text/csv');
    assert(preview.includes('✅ Yangi: 17') && preview.includes('❌ Xato: 2') && preview.includes('bir vaqtda'), `timetable preview: ${preview}`);
    await tap('admin', ADMIN, '✅ Tasdiqlash', 'saqlandi');
    const n = await query<{ n: string }>('select count(*) as n from schedule_entries');
    assert(n[0]!.n === '17', `17 lessons saved, got ${n[0]!.n}`);
  });

  await step('admin imports curriculum topics', async () => {
    await upload(
      'admin',
      ADMIN,
      'doc',
      csv([
        ['Fan', 'Sinf', '№', 'Mavzu', 'Chorak'],
        ['Matematika', '7', '1', 'Natural sonlar', '1'],
        ['Matematika', '7', '2', 'Kasrlar', '1'],
      ]),
      'mavzular.csv',
      'Mavzular',
      'text/csv',
    );
    await tap('admin', ADMIN, '✅ Tasdiqlash', 'saqlandi');
  });

  await step('imported users sign in, change the temporary password and link their bots', async () => {
    const creds = await credentials(adminToken);
    const t = creds.get('Karimov Anvar Olimovich');
    const s = creds.get('Aliyev Vali');
    const p = creds.get('Aliyeva Malika');
    assert(t && s && p, `credentials for teacher/student/parent: ${[...creds.keys()].join(', ')}`);
    teacherToken = await firstLogin(t.login, t.password);
    studentToken = await firstLogin(s.login, s.password);
    parentToken = await firstLogin(p.login, p.password);
    await linkBot('teacher', teacherToken, TEACHER);
    await linkBot('student', studentToken, STUDENT);
    await linkBot('parent', parentToken, PARENT);
  });

  await step('the help bot (fifth token) answers anyone and sends a website link code to the right role bot', async () => {
    const VISITOR = 5401;
    let from = tg.mark();
    tg.push(GENERAL, tg.textUpdate(VISITOR, '/start'));
    await tg.waitFor((x) => x.token === GENERAL && Number(x.payload.chat_id) === VISITOR && x.method === 'sendMessage' && /Yordam boti/.test(out(x)), { from });
    // The parent's new link code, pasted into the help bot: a button to the PARENT bot with that code.
    const r = await api('POST', '/api/telegram/link-code', { token: parentToken });
    assert(r.status === 200, `link-code → ${r.status}`);
    from = tg.mark();
    tg.push(GENERAL, tg.textUpdate(PARENT, r.body.code));
    await tg.waitFor((x) => x.token === GENERAL && Number(x.payload.chat_id) === PARENT && x.method === 'sendMessage' && /Ota-ona<\/b> boti uchun/.test(out(x)), { from });
    const link = tg.urlButtons(GENERAL, PARENT)[0];
    assert(link?.url === `https://t.me/maktab28_parent_e2e_bot?start=${r.body.code}`, `the button opens the parent bot with the code: ${JSON.stringify(link)}`);
    // Opening it: the parent bot links with that very code (the help bot used nothing up).
    await say('parent', PARENT, `/start ${r.body.code}`, 'Hisob ulandi');
  });

  await step('student sees the timetable by weekday with times, teacher and room, and a PDF', async () => {
    const week = await say('student', STUDENT, '🗓 Dars jadvali', '7-A — dars jadvali');
    assert(week.includes('1. 08:00 Matematika (204)') && week.includes('2. 08:50 Ona tili (205)'), `week: ${week}`);
    const day = await tap('student', STUDENT, 'Payshanba', 'Payshanba');
    assert(typeof day === 'string' && day.includes('Karimov Anvar Olimovich') && day.includes('204-xona') && day.includes('08:00–08:45'), `day: ${day}`);
    const pdf = await tap('student', STUDENT, '📄 PDF', { document: true });
    assert(Object.values(pdf.files)[0]!.data.subarray(0, 5).toString() === '%PDF-', 'timetable PDF');
  });

  let from = 0;
  await step('teacher attaches a PDF to a topic; students get a Telegram notification', async () => {
    await say('teacher', TEACHER, '📚 Mavzular', 'Fanni tanlang');
    await tap('teacher', TEACHER, 'Matematika · 7-sinf', '2 ta mavzu');
    await tap('teacher', TEACHER, '2. Kasrlar', 'Kasrlar');
    await tap('teacher', TEACHER, '📎 PDF qo‘shish', 'PDF fayl yuboring');
    from = tg.mark();
    await upload('teacher', TEACHER, 'doc', TEST_PDF, 'kasrlar-darslik.pdf', 'Material qo‘shildi');
    await notified('student', STUDENT, 'Yangi dars materiali', from);
    await tap('teacher', TEACHER, '✅ Tugatish', 'Materiallar: 1 ta');
  });

  await step('teacher gives homework on the topic; student and parent are notified in Telegram', async () => {
    await say('teacher', TEACHER, '📝 Vazifa berish', 'Qaysi sinf');
    await tap('teacher', TEACHER, '7-A — Matematika', 'qaysi mavzu');
    await tap('teacher', TEACHER, '2. Kasrlar', 'sarlavhasini');
    await say('teacher', TEACHER, '15-mashq', 'muddati');
    await tap('teacher', TEACHER, 'Ertaga', 'tavsifini');
    from = tg.mark();
    await say('teacher', TEACHER, 'Darslikning 15-mashqini bajaring.', 'Vazifa saqlandi');
    await notified('student', STUDENT, 'Yangi uy vazifasi', from);
    await notified('parent', PARENT, 'Farzandingizga yangi uy vazifasi', from);
  });

  await step('student opens the homework, downloads the material and submits text + photo', async () => {
    await say('student', STUDENT, '📝 Uy vazifalari', '15-mashq');
    const detail = await tap('student', STUDENT, '15-mashq', 'Mavzu: Kasrlar (1 ta material)');
    assert(typeof detail === 'string', 'detail shown');
    const mat = await tap('student', STUDENT, '📎 kasrlar-darslik', { document: true });
    assert(Object.values(mat.files)[0]?.data.equals(TEST_PDF) ?? false, 'the material arrives unchanged');
    await tap('student', STUDENT, '📤 Topshirish', 'Tayyor bo‘lgach');
    await say('student', STUDENT, 'Javoblar: 1) 3/4  2) 5/6', 'Javob matni saqlandi');
    await upload('student', STUDENT, 'photo', TEST_JPEG, 'photo.jpg', 'Fayl qabul qilindi');
    from = tg.mark();
    await tap('student', STUDENT, '✅ Yuborish', 'Javob topshirildi');
    await notified('teacher', TEACHER, 'Yangi topshiriq', from);
  });

  await step('the photo sent to the bot is served by the website too (one shared upload folder)', async () => {
    const hw = (await query<{ id: string }>("select id from homework where title = '15-mashq'"))[0]!;
    const roster = await api('GET', `/api/homework/${hw.id}/submissions`, { token: teacherToken });
    assert(roster.status === 200, `submissions on the website → ${roster.status}`);
    const sub = (roster.body.items as { submission: { files: { id: string; mime: string }[] } | null }[]).find((i) => i.submission)?.submission;
    assert(sub && sub.files.length === 1 && sub.files[0]!.mime === 'image/jpeg', `submission on the website: ${JSON.stringify(sub)}`);
    const file = await api('GET', `/api/files/${sub.files[0]!.id}`, { token: teacherToken });
    assert(file.status === 200 && file.type === 'image/jpeg' && file.raw[0] === 0xff && file.raw[1] === 0xd8, `file on the website → ${file.status} ${file.type}`);
    assert(!file.raw.includes(Buffer.from('GPS 41.31N')), 'location metadata was removed when the bot stored it');
  });

  await step('teacher reviews: sees the photo, grades 5 with feedback; student and parent are notified', async () => {
    await say('teacher', TEACHER, '📥 Topshiriqlar', 'Tekshirilmagan javoblar: 1 ta');
    await tap('teacher', TEACHER, '15-mashq (1)', 'Topshirdi: 1/2');
    await tap('teacher', TEACHER, 'Aliyev Vali', 'Javoblar: 1) 3/4');
    const photo = await tap('teacher', TEACHER, '📂 Fayllar (1)', { photo: true });
    assert(Object.keys(photo.files).length === 1, 'photo uploaded to the teacher bot');
    await tap('teacher', TEACHER, '✅ Baholash', 'javobiga baho');
    await tap('teacher', TEACHER, /^5$/, 'Izoh yozing');
    from = tg.mark();
    await say('teacher', TEACHER, 'Barakalla, hammasi to‘g‘ri!', 'tekshirildi, baho: <b>5</b>');
    await notified('student', STUDENT, 'Vazifangiz tekshirildi', from);
    await notified('parent', PARENT, 'Farzandingiz vazifasi tekshirildi', from);
  });

  await step('parent sees both verified children, the grade, the feedback and a PDF report', async () => {
    await say('parent', PARENT, '👨‍👩‍👧 Farzandlarim', 'Farzandni tanlang');
    await tap('parent', PARENT, 'Aliyev Vali', 'Bo‘limni tanlang');
    await tap('parent', PARENT, '📝 Vazifalar', 'tekshirildi, baho: <b>5</b>');
    await tap('parent', PARENT, '15-mashq', 'Barakalla, hammasi to‘g‘ri!');
    const report = await tap('parent', PARENT, '📄 Hisobot (PDF)', { document: true });
    assert(Object.values(report.files)[0]!.data.subarray(0, 5).toString() === '%PDF-', 'report PDF');
  });

  await step('attendance: an absence reaches the parent in Telegram', async () => {
    await say('teacher', TEACHER, '✅ Davomat qilish', 'Qaysi dars');
    await tap('teacher', TEACHER, '7-A — Matematika', 'Saqlash');
    await tap('teacher', TEACHER, 'Aliyev Vali', { method: 'editMessageReplyMarkup' });
    from = tg.mark();
    await tap('teacher', TEACHER, '💾 Saqlash', 'kelmadi: 1');
    await notified('parent', PARENT, 'farzandingiz darsga kelmadi', from);
  });

  await step('certificate: student uploads, admin is notified and verifies, student is notified', async () => {
    await say('student', STUDENT, '🏅 Sertifikatlar', 'Sertifikat');
    await tap('student', STUDENT, '➕ Sertifikat qo‘shish', 'rasmini yoki PDF');
    await upload('student', STUDENT, 'photo', TEST_JPEG, 'photo.jpg', 'nomini yozing');
    await say('student', STUDENT, 'Matematika olimpiadasi, 1-o‘rin', 'Kim tomonidan');
    from = tg.mark();
    await say('student', STUDENT, 'Tuman XTB', 'tekshiruvida');
    await notified('admin', ADMIN, 'Yangi sertifikat tekshiruvga keldi', from);
    await say('admin', ADMIN, '🏅 Sertifikatlar', 'Tekshiruvni kutmoqda: 1 ta');
    from = tg.mark();
    await tap('admin', ADMIN, '✅ Tasdiqlash', 'Tasdiqlandi');
    await notified('student', STUDENT, 'Sertifikatingiz tasdiqlandi', from);
  });

  await step('admin: reports with PDF, statistics and the activity log', async () => {
    await say('admin', ADMIN, '📈 Hisobotlar', 'Qaysi hisobot');
    await tap('admin', ADMIN, '🏫 Maktab bo‘yicha', 'Maktab hisoboti');
    const stats = await say('admin', ADMIN, '📊 Statistika', 'statistikasi');
    assert(stats.includes('O‘quvchilar: 3') && stats.includes('O‘qituvchilar: 2'), `stats: ${stats}`);
    const log = await say('admin', ADMIN, '🧾 So‘nggi amallar', 'So‘nggi amallar');
    assert(log.includes('Sertifikat tasdiqlandi') && log.includes('Topshiriq tekshirildi'), `log: ${log}`);
  });

  await step('a grade posted on the WEBSITE reaches the parent in Telegram within seconds (LISTEN/NOTIFY)', async () => {
    const assignments = (await api('GET', '/api/teacher/assignments', { token: teacherToken })).body.items as { id: string; className: string; subjectName: string }[];
    const ta = assignments.find((a) => a.className === '7-A' && a.subjectName === 'Matematika');
    assert(ta, `teacher assignments: ${JSON.stringify(assignments)}`);
    const student = (await query<{ id: string }>("select id from users where login = 'aliyev.vali'"))[0]!;
    from = tg.mark();
    const started = Date.now();
    const r = await api('POST', '/api/teacher/grades', {
      token: teacherToken,
      body: { assignmentId: ta.id, gradedOn: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date()), entries: [{ studentId: student.id, value: 5, comment: 'Saytdan' }] },
    });
    assert(r.status === 201, `grade via website → ${r.status} ${JSON.stringify(r.body)}`);
    await notified('parent', PARENT, 'Farzandingiz baho oldi', from);
    await notified('student', STUDENT, 'Yangi baho', from);
    const ms = Date.now() - started;
    // The periodic sweep runs every 30 s, so a delivery this fast came through LISTEN/NOTIFY.
    assert(ms < 10_000, `delivered after ${ms} ms`);
    console.log(`      (website → Telegram in ${ms} ms)`);
    // The same notification is in the website's list (in-app), marked as sent to Telegram.
    const list = (await api('GET', '/api/notifications', { token: parentToken })).body.items as { title: string }[];
    assert(
      list.some((n) => n.title === 'Farzandingiz baho oldi'),
      'parent sees it on the website too',
    );
  });

  await step('an online lesson put on the WEBSITE reaches the class and the parent as «ONLAYN DARS» — the video itself when it fits', async () => {
    const assignments = (await api('GET', '/api/teacher/assignments', { token: teacherToken })).body.items as { id: string; className: string; subjectName: string }[];
    const ta = assignments.find((a) => a.className === '7-A' && a.subjectName === 'Matematika');
    assert(ta, 'the 7-A Matematika assignment');
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date(Date.now() + 86_400_000));
    // 1) a video uploaded to the platform (a small MP4 — TEST-ONLY bytes): sent as the video itself.
    from = tg.mark();
    const made = await api('POST', '/api/lessons', {
      token: teacherToken,
      body: { assignmentId: ta.id, title: 'Kasrlarni qo‘shish', topic: '4-mavzu', chapter: '2-bob', date: day, time: '08:00', durationMin: 45, videoUpload: true },
    });
    assert(made.status === 201, `lesson → ${made.status} ${JSON.stringify(made.body)}`);
    await new Promise((r) => setTimeout(r, 600));
    assert(tg.since(from, TOKENS.student, [...SENDS, 'sendVideo']).length === 0, 'nobody is told before the video has arrived');
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom', 'latin1'), Buffer.alloc(4), Buffer.from('isomiso2', 'latin1'), Buffer.alloc(4000, 3)]);
    const form = new FormData();
    form.append('file', new Blob([mp4], { type: 'video/mp4' }), 'kasrlar.mp4');
    const up = await fetch(`${base}/api/lessons/${made.body.id}/video`, { method: 'POST', headers: { 'x-m28-csrf': '1', origin: base, authorization: `Bearer ${teacherToken}` }, body: form });
    assert(up.status === 200, `video upload → ${up.status} ${await up.text()}`);
    const video = await tg.waitFor((c) => c.token === TOKENS.student && c.method === 'sendVideo' && Number(c.payload.chat_id) === STUDENT && !c.error, { from, timeoutMs: 20_000 });
    const caption = out(video);
    for (const line of [
      'ONLAYN DARS',
      'Fan: <b>Matematika</b>',
      'Sinf: <b>7-A</b>',
      'Mavzu: <b>4-mavzu, 2-bob</b>',
      'Boshlanish vaqti: <b>08:00</b>',
      'Davomiyligi: <b>45 daqiqa</b>',
      'Holati: <b>Rejalashtirilgan</b>',
      `/app/lessons/${made.body.id}`,
    ])
      assert(caption.includes(line), `caption has «${line}»: ${caption}`);
    await tg.waitFor((c) => c.token === TOKENS.parent && c.method === 'sendVideo' && Number(c.payload.chat_id) === PARENT && !c.error, { from, timeoutMs: 20_000 });
    // 2) a YouTube lesson: the message with the link to the lesson page (the video plays there).
    from = tg.mark();
    const yt = await api('POST', '/api/lessons', { token: teacherToken, body: { assignmentId: ta.id, title: 'Takrorlash', date: day, time: '10:00', videoUrl: 'https://youtu.be/dQw4w9WgXcQ' } });
    assert(yt.status === 201, `youtube lesson → ${yt.status}`);
    const msg = await notified('student', STUDENT, 'ONLAYN DARS', from);
    assert(msg.includes('Video dars: <b>YouTube video (platformada ochiladi)</b>') && msg.includes(`/app/lessons/${yt.body.id}`), `youtube card: ${msg}`);
    // The same notice is in the website's list with its page.
    const list = (await api('GET', '/api/notifications', { token: studentToken })).body.items as { title: string; link: string | null }[];
    assert(
      list.some((n) => n.title === 'Onlayn dars' && n.link === `/app/lessons/${yt.body.id}`),
      'the notice opens the lesson page',
    );
  });

  await step('while the bot process is down the website keeps working; missed notifications are delivered after restart', async () => {
    await stopProc(botProc);
    const sys = await api('GET', '/api/admin/system', { token: adminToken });
    assert(
      (sys.body.bots as { state: string }[]).every((b) => b.state === 'stopped'),
      `bots shown as stopped: ${JSON.stringify(sys.body.bots)}`,
    );
    from = tg.mark();
    const ann = await api('POST', '/api/announcements', { token: adminToken, body: { title: 'Ota-onalar majlisi', body: 'Juma kuni soat 17:00 da.', audience: 'students' } });
    assert(ann.status === 201, `announcement via website → ${ann.status} ${JSON.stringify(ann.body)}`);
    await new Promise((r) => setTimeout(r, 800));
    assert(tg.since(from, TOKENS.student, SENDS).length === 0, 'nothing can be sent while the bot is down');
    await startBot('polling', botPort, port, uploadDir);
    await notified('student', STUDENT, 'E’lon: Ota-onalar majlisi', from);
    const sent = await query<{ n: string }>("select count(*) as n from notifications where kind = 'announcement' and telegram_sent_at is not null");
    assert(Number(sent[0]!.n) >= 1, 'marked as delivered');
  });

  await step('a user who blocked the bot is unlinked instead of being retried forever', async () => {
    tg.failOnce((c) => c.token === TOKENS.parent && c.method === 'sendMessage' && Number(c.payload.chat_id) === PARENT, 403, 'Forbidden: bot was blocked by the user');
    from = tg.mark();
    // Any new notification for the parent: the teacher grades the child.
    await say('teacher', TEACHER, '⭐ Baho qo‘yish', 'Qaysi sinf');
    await tap('teacher', TEACHER, '7-A — Matematika', 'O‘quvchini tanlang');
    await tap('teacher', TEACHER, 'Aliyev Vali', 'uchun baho');
    await tap('teacher', TEACHER, /^4$/, 'Keyingi o‘quvchini');
    await tg.waitFor((c) => c.token === TOKENS.parent && c.forced === true, { from, timeoutMs: 15_000 });
    for (let i = 0; i < 50; i++) {
      const left = await query('select 1 from telegram_accounts where chat_id = $1', [PARENT]);
      if (left.length === 0) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('the blocked parent chat is still linked');
  });

  await step('a second bot process with the same tokens and database waits instead of polling; it takes over when the first stops', async () => {
    type Health = { bots: { role: Role; configured: boolean; state: string; standby: boolean; problem: string | null }[] };
    const secondPort = await freePort();
    const secondBase = `http://127.0.0.1:${secondPort}`;
    const second = await spawnProc('bot (second)', 'bot/dist/index.js', botEnv('polling', secondPort, port, uploadDir), `${secondBase}/health`, (h: Health) =>
      h.bots.filter((b) => b.configured).every((b) => b.standby && /boshqa jarayonda ishlab turibdi/.test(b.problem ?? '')),
    );
    assert(/boshqa jarayonda ishlab turibdi/.test(second.log), `the waiting process says why in its log:\n${second.log.slice(-800)}`);
    // The website still shows the running process's bots (the waiting one writes nothing there).
    const sys = await api('GET', '/api/admin/system', { token: adminToken });
    assert(
      (sys.body.bots as { state: string }[]).every((b) => b.state === 'running'),
      `admin panel: ${JSON.stringify(sys.body.bots)}`,
    );
    await say('student', STUDENT, '🗓 Dars jadvali', '7-A — dars jadvali'); // answered by the first process
    // The first process stops: the second one takes over by itself (it checks every 10 s).
    await stopProc(botProc);
    const deadline = Date.now() + 40_000;
    for (;;) {
      const h = (await (await fetch(`${secondBase}/health`)).json()) as Health;
      if (h.bots.filter((b) => b.configured).every((b) => b.state === 'running' && !b.standby)) break;
      if (Date.now() > deadline) throw new Error(`the second process did not take over: ${JSON.stringify(h)}`);
      await new Promise((r) => setTimeout(r, 500));
    }
    assert(/boshqa jarayon to‘xtadi — endi bu jarayon ulanmoqda/.test(second.log), 'the takeover is logged');
    botProc = second;
    botBase = secondBase;
    await say('student', STUDENT, '🗓 Dars jadvali', '7-A — dars jadvali'); // now answered by the second
  });

  await step('every Bot API request was valid (HTML, limits, keyboards) and every button press answered', async () => {
    const bad = tg.calls.filter((c) => c.error && !c.forced);
    assert(bad.length === 0, bad.map((c) => `${c.method}: ${c.error}`).join('\n'));
    assert(tg.unansweredCallbacks().length === 0, `unanswered callbacks: ${tg.unansweredCallbacks().length}`);
  });

  await stopAll();

  console.log('\n2) Webhook mode (secret header, duplicates, file upload)');
  await step('the bot process starts in webhook mode and registers each bot’s webhook with the secret', async () => {
    from = tg.mark();
    await startSite(port, uploadDir);
    await startBot('webhook', botPort, port, uploadDir);
    for (const role of Object.keys(TOKENS) as Role[]) {
      const c = await tg.waitFor((x) => x.token === TOKENS[role] && x.method === 'setWebhook', { from, timeoutMs: 10_000 });
      assert(c.payload.url === `${botBase}/api/telegram/webhook/${role}`, `webhook url: ${c.payload.url}`);
      assert(c.payload.secret_token === WEBHOOK_SECRET, 'secret token registered');
    }
    assert(tg.since(from, undefined, ['getUpdates']).length === 0, 'no polling in webhook mode');
  });

  const hook = (role: Role, update: unknown, secret?: string) =>
    fetch(`${botBase}/api/telegram/webhook/${role}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(secret ? { 'x-telegram-bot-api-secret-token': secret } : {}) },
      body: JSON.stringify(update),
    });

  await step('webhook requests without the right secret are rejected and not processed', async () => {
    from = tg.mark();
    const u = tg.textUpdate(STUDENT, '⭐ Baholar');
    const none = await hook('student', u);
    const wrong = await hook('student', u, 'wrong-secret');
    assert(none.status === 401 && wrong.status === 401, `statuses ${none.status}/${wrong.status}`);
    await new Promise((r) => setTimeout(r, 500));
    assert(tg.since(from, TOKENS.student, SENDS).length === 0, 'nothing was sent');
  });

  await step('a webhook update is processed once even if Telegram delivers it twice', async () => {
    from = tg.mark();
    const u = tg.textUpdate(STUDENT, '⭐ Baholar');
    const [a, b] = await Promise.all([hook('student', u, WEBHOOK_SECRET), hook('student', u, WEBHOOK_SECRET)]);
    assert(a.status === 200 && b.status === 200, `statuses ${a.status}/${b.status}`);
    await waitText('student', STUDENT, 'O‘rtacha baholar', from);
    await new Promise((r) => setTimeout(r, 700));
    assert(tg.since(from, TOKENS.student, ['sendMessage']).filter((c) => out(c).includes('O‘rtacha baholar')).length === 1, 'exactly one reply');
  });

  await step('uploads work over webhooks too (student certificate as PDF)', async () => {
    const send = async (update: unknown, expected: string) => {
      const f = tg.mark();
      const r = await hook('student', update, WEBHOOK_SECRET);
      assert(r.status === 200, `webhook ${r.status}`);
      return waitText('student', STUDENT, expected, f);
    };
    await send(tg.textUpdate(STUDENT, '🏅 Sertifikatlar'), 'Sertifikatlar');
    const b = tg.findButton(TOKENS.student, STUDENT, '➕ Sertifikat qo‘shish');
    assert(b, 'add button shown');
    await send(tg.callbackUpdate(STUDENT, b.data, b.messageId), 'rasmini yoki PDF');
    await send(tg.documentUpdate(STUDENT, TEST_PDF, 'ielts.pdf', 'application/pdf'), 'nomini yozing');
    await send(tg.textUpdate(STUDENT, 'IELTS 7.5'), 'Kim tomonidan');
    await send(tg.textUpdate(STUDENT, 'British Council'), 'Sertifikat yuklandi');
    const rows = await query<{ title: string; status: string }>('select title, status from certificates order by created_at');
    assert(rows.at(-1)?.title === 'IELTS 7.5' && rows.at(-1)?.status === 'pending', JSON.stringify(rows));
  });

  await step('webhook-mode requests were valid too', async () => {
    const bad = tg.calls.filter((c) => c.error && !c.forced);
    assert(bad.length === 0, bad.map((c) => `${c.method}: ${c.error}`).join('\n'));
  });

  await stopAll();

  console.log('\n3) Bots switched off');
  await step('with TELEGRAM_MODE=off nothing contacts Telegram; the website and API keep working', async () => {
    from = tg.mark();
    await startSite(port, uploadDir);
    await startBot('off', botPort, port, uploadDir);
    const me = await api('GET', '/api/admin/system', { token: adminToken });
    assert(me.status === 200, `system ${me.status}`);
    assert(
      (me.body.bots as { state: string; mode: string }[]).every((b) => b.state !== 'running' && b.mode === 'off'),
      `bots off: ${JSON.stringify(me.body.bots)}`,
    );
    await new Promise((r) => setTimeout(r, 500));
    assert(
      tg.since(from).length === 0,
      `unexpected Bot API calls: ${tg
        .since(from)
        .map((c) => c.method)
        .join(',')}`,
    );
  });
  await stopAll();

  await tg.close();
  rmSync(uploadDir, { recursive: true, force: true });
}

main()
  .catch((err) => {
    results.push({ name: 'scenario', ok: false, detail: err instanceof Error ? err.message : String(err) });
    console.error(err);
  })
  .finally(async () => {
    await stopAll();
    await tg.close().catch(() => undefined);
    const failed = results.filter((r) => !r.ok);
    console.log(`\nBots E2E: ${results.length - failed.length}/${results.length} steps passed`);
    if (failed.length) {
      for (const p of allLogs.slice(-2)) console.log(`${p.name} log (tail):\n${p.log.slice(-3000)}`);
      process.exitCode = 1;
    }
  });
