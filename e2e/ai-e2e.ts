/**
 * End-to-end check of AI «Ziyo» with all three providers on the PRODUCTION builds:
 *   - the website/API (server/dist) with TEST-ONLY keys whose base URLs point to a local stand-in that
 *     speaks the Anthropic, OpenAI and Gemini wire formats (packages/core/src/testing/fake-ai.ts);
 *   - the Telegram bot process (bot/dist, ONE bot for every role through a Telegram stand-in) whose
 *     «Ziyo» questions are answered by the website server through the database queue;
 *   - the administrator's «AI sozlamalari» page, the dashboard and the chat in a real browser
 *     (desktop light, phone dark).
 * Provider failures (wrong key, no money, outage) are switched on in the stand-in to check fallback,
 * the honest error messages and the monitoring. A throwaway database is used (its name must contain
 * "e2e"); no real AI service, Telegram or school data is touched.
 *
 *   npm run build
 *   PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs npx tsx e2e/ai-e2e.ts
 *   env: E2E_AI_DB=postgres://postgres@localhost:5433/maktab28_ai_e2e  E2E_OUT=e2e/shots/ai
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { FakeTelegram, type Call } from '../bot/src/test/fake-telegram.ts';
import { startFakeAi, type FakeAi, type FakeAiMode } from '../packages/core/src/testing/fake-ai.ts';
import { trackRequests, waitForQuiet } from './lib/settle.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB = process.env.E2E_AI_DB ?? 'postgres://postgres@localhost:5433/maktab28_ai_e2e';
const OUT = process.env.E2E_OUT ?? join(ROOT, 'e2e/shots/ai');
const ADMIN_PASSWORD = 'AiE2eDirektor2026'; // throwaway database only
/** The platform owner — since 2026-12-15 the only one who manages AI providers and keys (TEST-ONLY). */
const OWNER = { login: 'qa-egasi', password: 'AiE2eEgasi2026', name: 'Platforma Egasi' };
// TEST-ONLY values: accepted by the local stand-ins only, worthless anywhere else.
const KEYS = { anthropic: 'sk-ant-e2e-test-only-key-0001', openai: 'sk-e2e-test-only-key-0002', gemini: 'AIza-e2e-test-only-key-0003', groq: 'gsk_e2etestonlykey0004' };
/** Pasted in the panel's «Ziyo’ni bepul ulash» (TEST-ONLY, Groq-shaped): one the provider refuses, one it accepts. */
const PANEL_KEYS = { refused: `gsk_TESTONLYrefused${'0'.repeat(16)}`, quick: 'gsk_e2etestonlyQuickStart0005' };
const BOT_TOKEN = '9301:E2E-shared-ai-test-only-token';
const BOT_USERNAME = 'maktab28_ai_e2e_bot';
const ADMIN_CHAT = 7001;

const results: { name: string; ok: boolean; detail?: string }[] = [];
const problems: string[] = [];
type Proc = { name: string; child: ChildProcess; log: string };
const procs: Proc[] = [];
let base = ''; // what the browser opens (PUBLIC_ORIGIN)
let apiBase = ''; // the same server for requests from this script
let botBase = '';
let fake: FakeAi;
const tg = new FakeTelegram();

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

const modes = (anthropic: FakeAiMode, openai: FakeAiMode, gemini: FakeAiMode, groq: FakeAiMode = 'ok') => {
  fake.mode = { anthropic, openai, gemini, groq };
};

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

async function spawnProc(name: string, args: string[], env: NodeJS.ProcessEnv, healthUrl: string | null, ready: (body: any) => boolean = () => true): Promise<Proc> {
  const p: Proc = { name, child: spawn(process.execPath, args, { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] }), log: '' };
  procs.push(p);
  p.child.stdout!.on('data', (d) => (p.log += d.toString()));
  p.child.stderr!.on('data', (d) => (p.log += d.toString()));
  if (!healthUrl) {
    const code = await new Promise((r) => p.child.on('exit', r));
    if (code !== 0) throw new Error(`${name} failed (${code}):\n${p.log.slice(-2000)}`);
    return p;
  }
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

async function stopProc(p: Proc | undefined) {
  if (!p || p.child.exitCode !== null) return;
  const exited = new Promise((r) => p.child.once('exit', r));
  p.child.kill('SIGTERM');
  await Promise.race([exited, new Promise((r) => setTimeout(r, 10_000))]);
  if (p.child.exitCode === null) p.child.kill('SIGKILL');
}

async function waitUntil(what: string, check: () => boolean | Promise<boolean>, timeoutMs = 15_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`timed out waiting for: ${what}`);
}

type ApiResult = { status: number; body: any };
async function api(method: string, path: string, opts: { token?: string; body?: unknown } = {}): Promise<ApiResult> {
  const headers: Record<string, string> = { 'x-m28-csrf': '1', origin: base };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const r = await fetch(`${apiBase}${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  const text = await r.text();
  return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? JSON.parse(text || 'null') : text };
}

// ---------------- Telegram helpers ----------------

const out = (c: Call) => String(c.payload.text ?? c.payload.caption ?? '');
// The link confirmation comes with the school banner (a photo with a caption).
const SENDS = ['sendMessage', 'sendPhoto', 'editMessageText'];
async function botSays(expected: RegExp, from: number, timeoutMs = 30_000): Promise<string> {
  const c = await tg.waitFor((x) => x.token === BOT_TOKEN && Number(x.payload.chat_id) === ADMIN_CHAT && !x.error && SENDS.includes(x.method) && expected.test(out(x)), { from, timeoutMs });
  return out(c);
}
async function tell(text: string, expected: RegExp, timeoutMs?: number): Promise<string> {
  const from = tg.mark();
  tg.push(BOT_TOKEN, tg.textUpdate(ADMIN_CHAT, text));
  return botSays(expected, from, timeoutMs);
}

// ---------------- browser helpers ----------------

let chromium: any;
let browser: any;
const VIEWPORTS = {
  desktop: { viewport: { width: 1366, height: 860 } },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};

async function newPage(kind: 'desktop' | 'mobile', theme: 'light' | 'dark') {
  const ctx = await browser.newContext({ ...VIEWPORTS[kind], locale: 'uz-UZ' });
  await ctx.addInitScript((t: string) => {
    try {
      if (!sessionStorage.getItem('e2e-theme-set')) {
        localStorage.setItem('m28-theme', t);
        sessionStorage.setItem('e2e-theme-set', '1');
      }
    } catch {}
  }, theme);
  const page = await ctx.newPage();
  await trackRequests(page);
  page.on('console', (m: any) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push(`[console ${kind}/${theme}] ${m.text().slice(0, 200)} @ ${page.url()}`);
  });
  page.on('pageerror', (e: Error) => problems.push(`[pageerror ${kind}/${theme}] ${e.message.slice(0, 200)} @ ${page.url()}`));
  page.on('response', (r: any) => {
    if (r.status() >= 400) problems.push(`[${r.status()} ${kind}/${theme}] ${r.request().method()} ${r.url().replace(base, '')}`);
  });
  return page;
}

async function login(page: any) {
  await page.goto(`${base}/login`);
  await page.fill('#login', 'direktor');
  await page.fill('#password', ADMIN_PASSWORD);
  await page.click('form button[type=submit]');
  await page.waitForURL(/\/app/, { timeout: 15_000 });
}

async function loginOwner(page: any) {
  await page.goto(`${base}/login`);
  await page.fill('#login', OWNER.login);
  await page.fill('#password', OWNER.password);
  await page.click('form button[type=submit]');
  await page.waitForURL(/\/app/, { timeout: 15_000 });
}

async function settle(page: any) {
  await waitForQuiet(page);
  await page.waitForFunction(() => !document.querySelector('.skeleton, .spinner'), null, { timeout: 15_000 }).catch(() => undefined);
}

/** Nothing wider than the viewport (outside a scroller) + a full-page screenshot. */
async function inspect(page: any, name: string) {
  await settle(page);
  await page.waitForTimeout(500);
  const offenders: { vw: number; out: string[] } = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const found: string[] = [];
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.right <= vw + 1) continue;
      if (getComputedStyle(el).position === 'fixed' && el.closest('[aria-hidden="true"], [inert]')) continue;
      let a = el.parentElement;
      let contained = false;
      while (a && a !== document.body && a !== document.documentElement) {
        if (getComputedStyle(a).overflowX !== 'visible' && a.getBoundingClientRect().right <= vw + 1) {
          contained = true;
          break;
        }
        a = a.parentElement;
      }
      if (!contained) found.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} right=${Math.round(r.right)}`);
    }
    return { vw, out: found.slice(0, 4) };
  });
  assert(offenders.out.length === 0, `${name}: wider than the viewport (vw=${offenders.vw}): ${offenders.out.join(', ')}`);
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });
}

const card = (page: any, label: string) => page.locator('article', { has: page.getByRole('heading', { name: label, exact: true }) });

/**
 * Sends a question and waits until its turn is finished: a new settled Ziyo bubble (the answer, or the
 * failed-turn marker) and no bubble still being written. Returns the text of the chat.
 */
async function ask(page: any, question: string): Promise<string> {
  const settled = '.as-msg.as-bot:not([aria-busy])';
  const before = await page.locator(settled).count();
  await page.fill('#as-input', question);
  await page.getByRole('button', { name: 'Yuborish', exact: true }).click();
  await page.waitForFunction(([sel, n]: [string, number]) => !document.querySelector('.as-msg[aria-busy="true"]') && document.querySelectorAll(sel).length > n, [settled, before], { timeout: 30_000 });
  return page.locator('.as-chat').innerText();
}

// ---------------- scenario ----------------

async function main() {
  for (const f of ['server/dist/index.js', 'bot/dist/index.js', 'packages/core/dist/scripts/create-admin.js'])
    if (!existsSync(join(ROOT, f))) throw new Error(`Build first (npm run build): ${f} is missing`);
  ({ chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright'));
  mkdirSync(OUT, { recursive: true });
  const uploads = mkdtempSync(join(tmpdir(), 'm28-ai-e2e-'));
  fake = await startFakeAi(0);
  await tg.start();
  tg.registerBot(BOT_TOKEN, { id: 9301, username: BOT_USERNAME, first_name: '28-Global maktab' });
  await resetDatabase();
  const port = await freePort();
  const botPort = await freePort();
  base = `http://localhost:${port}`;
  apiBase = `http://127.0.0.1:${port}`;
  botBase = `http://127.0.0.1:${botPort}`;

  const common: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    ...(process.env.TZ ? { TZ: process.env.TZ } : {}),
    NODE_ENV: 'production',
    DATABASE_URL: DB,
    PUBLIC_ORIGIN: base,
    UPLOAD_DIR: uploads,
  };
  // The website/API holds the AI keys; the bot process has none (and no website secrets).
  const siteEnv: NodeJS.ProcessEnv = {
    ...common,
    HOST: '127.0.0.1',
    PORT: String(port),
    ANTHROPIC_API_KEY: KEYS.anthropic,
    OPENAI_API_KEY: KEYS.openai,
    GEMINI_API_KEY: KEYS.gemini,
    ANTHROPIC_BASE_URL: `${fake.url}/anthropic`,
    OPENAI_BASE_URL: `${fake.url}/openai/v1`,
    GEMINI_BASE_URL: `${fake.url}/gemini`,
    AI_PROVIDER: 'anthropic',
    AI_FALLBACK: 'openai,gemini',
    SUPER_ADMIN_LOGIN: OWNER.login,
    SUPER_ADMIN_PASSWORD: OWNER.password,
    SUPER_ADMIN_NAME: OWNER.name,
  };
  const botEnv: NodeJS.ProcessEnv = {
    ...common,
    BOT_HOST: '127.0.0.1',
    BOT_PORT: String(botPort),
    TELEGRAM_MODE: 'polling',
    TELEGRAM_API_ROOT: tg.apiRoot,
    TELEGRAM_BOT_TOKEN: BOT_TOKEN,
    ANTHROPIC_API_KEY: '',
  };
  let token = '';
  let ownerToken = '';
  let site: Proc | undefined;

  console.log('\n1) Website/API with three providers (production build)');
  await step('on start every provider is asked one real question; the outcome is printed (OpenAI: no money)', async () => {
    modes('ok', 'quota', 'ok');
    site = await spawnProc('website/API', ['server/dist/index.js'], siteEnv, `${apiBase}/api/health`);
    await waitUntil('three [ai] lines and the order', () => (site!.log.match(/\[ai\] /g) ?? []).length >= 4);
    assert(/\[ai\] Claude \(Anthropic\): ulandi ✓ \(claude-haiku-5-5/.test(site!.log), `Claude line: ${site!.log}`);
    assert(/\[ai\] ChatGPT \(OpenAI\): ishlamadi ✗ \(gpt-5\.6-luna\) — Hisobda mablag‘/.test(site!.log), `ChatGPT line: ${site!.log}`);
    assert(/\[ai\] Gemini \(Google\): ulandi ✓/.test(site!.log), `Gemini line: ${site!.log}`);
    assert(/\[ai\] tartib: asosiy Claude \(Anthropic\) → zaxira ChatGPT \(OpenAI\) → zaxira Gemini \(Google\)/.test(site!.log), `order line: ${site!.log}`);
    assert(fake.requests.length === 3, `one check request per provider, got ${fake.requests.length}`);
  });

  await step('administrator: masked keys only; other people and anonymous requests are refused', async () => {
    await spawnProc('create-admin', ['packages/core/dist/scripts/create-admin.js', '--login', 'direktor', '--name', 'Rahimova Dilnoza'], { ...common, ADMIN_PASSWORD }, null);
    const r = await api('POST', '/api/auth/login', { body: { login: 'direktor', password: ADMIN_PASSWORD, client: 'mobile' } });
    assert(r.status === 200, `login → ${r.status}`);
    token = r.body.token;
    const o = await api('POST', '/api/auth/login', { body: { login: OWNER.login, password: OWNER.password, client: 'mobile' } });
    assert(o.status === 200, `owner login → ${o.status}`);
    ownerToken = o.body.token;
    // The providers are the platform's: a school's director is refused (403), the owner sees them.
    assert((await api('GET', '/api/platform/ai', { token })).status === 403, 'a director must not see the AI providers');
    assert((await api('GET', '/api/admin/ai', { token })).status === 404, 'the old school route is gone');
    const ai = await api('GET', '/api/platform/ai', { token: ownerToken });
    assert(ai.status === 200, `GET /api/platform/ai → ${ai.status}`);
    const raw = JSON.stringify(ai.body);
    for (const k of Object.values(KEYS)) assert(!raw.includes(k), 'a key left the server');
    assert(
      JSON.stringify(ai.body.providers.map((p: any) => [p.name, p.keyMasked, p.role])) ===
        JSON.stringify([
          ['anthropic', 'sk-ant-…0001', 'primary'],
          ['openai', 'sk-…0002', 'fallback'],
          ['gemini', 'AIza…0003', 'fallback'],
          // No key on this server: listed (where to get a free one), not used.
          ['groq', null, 'off'],
        ]),
      JSON.stringify(ai.body.providers),
    );
    const openai = ai.body.providers.find((p: any) => p.name === 'openai');
    assert(openai.status.lastCheckOk === false && openai.status.lastErrorKind === 'quota', `OpenAI status from the startup check: ${JSON.stringify(openai.status)}`);
    assert((await api('GET', '/api/platform/ai')).status === 401, 'anonymous GET /api/platform/ai must be refused');
    assert((await api('POST', '/api/platform/ai/check', { body: {} })).status === 401, 'anonymous check must be refused');
  });

  console.log('\n2) «Ziyo» in Telegram — the bot asks the website server through the database');
  let bot: Proc | undefined;
  await step('one bot for every role starts; the administrator links Telegram with the website code', async () => {
    bot = await spawnProc('bot', ['bot/dist/index.js'], botEnv, `${botBase}/health`, (h) => h.listening === true && h.bots.some((b: any) => b.configured && b.state === 'running'));
    const link = await api('POST', '/api/telegram/link-code', { token });
    assert(link.status === 200 && link.body.deepLink === `https://t.me/${BOT_USERNAME}?start=${link.body.code}`, `deep link to the shared bot: ${JSON.stringify(link.body)}`);
    await tell(`/start ${link.body.code}`, /Hisob ulandi/);
  });

  await step('a question gets the main provider’s answer (Claude); logged as "bot"', async () => {
    modes('ok', 'ok', 'ok');
    await tell('🤖 Ziyo AI', /Ziyo — AI yordamchi/);
    const before = fake.requests.length;
    const answer = await tell('Kasr nima?', /Ishlayapman \(Claude\)/);
    assert(!answer.includes('⏳'), `the waiting message is replaced by the answer: ${answer}`);
    assert(fake.requests.length === before + 1 && fake.requests.at(-1)!.provider === 'anthropic', 'exactly one Claude request');
    const [row] = await query<{ channel: string; provider: string; ok: boolean }>('select channel, provider, ok from ai_requests order by id desc limit 1');
    assert(row?.channel === 'bot' && row.provider === 'anthropic' && row.ok, `usage log: ${JSON.stringify(row)}`);
  });

  await step('Claude fails before answering (wrong key) → ChatGPT answers; both attempts are logged', async () => {
    modes('auth', 'ok', 'ok');
    await tell('Misol keltiring', /Ishlayapman \(ChatGPT\)/);
    const rows = await query<{ provider: string; ok: boolean; error_kind: string | null; fallback: boolean }>('select provider, ok, error_kind, fallback from ai_requests order by id desc limit 2');
    assert(
      JSON.stringify(rows.reverse()) ===
        JSON.stringify([
          { provider: 'anthropic', ok: false, error_kind: 'auth', fallback: false },
          { provider: 'openai', ok: true, error_kind: null, fallback: true },
        ]),
      JSON.stringify(rows),
    );
  });

  await step('every provider failing → a clear message in Telegram, no invented answer', async () => {
    modes('auth', 'quota', 'server');
    const text = await tell('Yana bir savol', /⚠️/);
    assert(/AI xizmati sozlamasida muammo bor|vaqtincha ishlamayapti/.test(text) && !text.includes('Ishlayapman'), `honest error: ${text}`);
  });

  await step('the Telegram conversation is the same one the website shows', async () => {
    const list = await api('GET', '/api/ai/conversations', { token });
    assert(list.status === 200 && list.body.items.length === 1, `one conversation: ${JSON.stringify(list.body)}`);
    const conv = await api('GET', `/api/ai/conversations/${list.body.items[0].id}`, { token });
    const contents = conv.body.messages.map((m: any) => `${m.role}:${m.content}`);
    assert(contents.includes('user:Kasr nima?') && contents.includes('assistant:Ishlayapman (Claude)') && contents.includes('assistant:Ishlayapman (ChatGPT)'), JSON.stringify(contents));
  });

  console.log('\n3) Browser: «AI sozlamalari», dashboard and the chat');
  browser = await chromium.launch();
  const page = await newPage('desktop', 'light');
  // The providers' page is the platform owner's («AI provayderlari»); the chat and the dashboard stay the school's.
  const opage = await newPage('desktop', 'light');
  await step('settings page: three providers with masked keys, roles and the real last outcome', async () => {
    modes('ok', 'quota', 'ok');
    await login(page);
    await loginOwner(opage);
    await opage.goto(`${base}/app/ai-providers`);
    await settle(opage);
    for (const label of ['Claude (Anthropic)', 'ChatGPT (OpenAI)', 'Gemini (Google)']) assert(await card(opage, label).count(), `card ${label}`);
    const html = await opage.content();
    for (const k of Object.values(KEYS)) assert(!html.includes(k), 'a key reached the browser');
    for (const masked of ['sk-ant-…0001', 'sk-…0002', 'AIza…0003']) assert(html.includes(masked), `masked key ${masked} shown`);
    assert((await opage.getByTestId('ai-order').innerText()).includes('Asosiy: Claude (Anthropic) → Zaxira 1: ChatGPT (OpenAI) → Zaxira 2: Gemini (Google)'), 'order line');
    await inspect(opage, 'ai-settings-desktop-light');
  });

  await step('«Hammasini tekshirish»: real answers from Claude and Gemini, the no-money cause for ChatGPT', async () => {
    const before = fake.requests.length;
    await opage.getByRole('button', { name: 'Hammasini tekshirish', exact: true }).click();
    await opage.getByText('ta xizmat ishlamadi', { exact: false }).first().waitFor({ timeout: 20_000 });
    assert(fake.requests.length === before + 3, `three check requests, got ${fake.requests.length - before}`);
    const claude = await card(opage, 'Claude (Anthropic)').innerText();
    const openai = await card(opage, 'ChatGPT (OpenAI)').innerText();
    const gemini = await card(opage, 'Gemini (Google)').innerText();
    assert(claude.includes('Ulandi — haqiqiy javob keldi') && claude.includes('Ishlayapman (Claude)'), claude);
    assert(gemini.includes('Ulandi — haqiqiy javob keldi') && gemini.includes('Ishlayapman (Gemini)'), gemini);
    assert(openai.includes('Hisobda mablag‘') && openai.includes('insufficient_quota'), openai);
  });

  await step('order changed in the browser (Gemini first, Claude off) is saved, audited and kept after reload', async () => {
    await opage.getByRole('button', { name: 'Gemini (Google) — yuqoriga', exact: true }).click();
    await opage.getByRole('button', { name: 'Gemini (Google) — yuqoriga', exact: true }).click();
    await card(opage, 'Claude (Anthropic)').getByRole('checkbox').uncheck();
    await opage.getByRole('button', { name: 'Saqlash', exact: true }).click();
    await opage.getByText('AI sozlamalari saqlandi').first().waitFor({ timeout: 10_000 });
    await opage.reload();
    await settle(opage);
    const order = await opage.getByTestId('ai-order').innerText();
    assert(order.includes('Asosiy: Gemini (Google) → Zaxira 1: ChatGPT (OpenAI)') && !order.includes('Claude'), `order after reload: ${order}`);
    const first = await opage.locator('article h3').first().innerText();
    assert(first === 'Gemini (Google)', `first card after reload: ${first}`);
    const audit = await query<{ n: number }>("select count(*)::int as n from audit_logs where action = 'ai.settings'");
    assert(audit[0]?.n === 1, `one audit entry, got ${audit[0]?.n}`);
  });

  await step('chat in the browser: the new main provider (Gemini) answers; then fallback to ChatGPT', async () => {
    modes('ok', 'ok', 'ok');
    await page.goto(`${base}/app/assistant`);
    await settle(page);
    let before = fake.requests.length;
    let text = await ask(page, 'Fotosintez nima?');
    assert(text.includes('Ishlayapman (Gemini)'), `Gemini answer: ${text.slice(-300)}`);
    assert(
      fake.requests
        .slice(before)
        .map((r) => r.provider)
        .join() === 'gemini',
      'only Gemini was asked',
    );
    modes('ok', 'ok', 'server');
    before = fake.requests.length;
    text = await ask(page, 'Misol bilan tushuntiring');
    assert(text.includes('Ishlayapman (ChatGPT)'), `fallback answer: ${text.slice(-300)}`);
    // A Gemini server error («high demand») is asked once more on Gemini's spare free model, then ChatGPT answers.
    const asked = fake.requests.slice(before).map((r) => `${r.provider}:${r.body.model ?? ''}`);
    assert(asked.map((a) => a.split(':')[0]).join() === 'gemini,gemini,openai' && asked[0] !== asked[1], `Gemini, its spare free model, then ChatGPT; Claude is switched off — asked: ${asked.join()}`);
    await inspect(page, 'assistant-desktop-light');
  });

  await step('chat when every enabled provider fails: an honest error; the failed turn is marked, not filled in', async () => {
    modes('ok', 'rate', 'server');
    const bubbles = await page.locator('.as-msg.as-bot').count();
    await ask(page, 'Uchinchi savol');
    await page.locator('.as-error').first().waitFor({ timeout: 30_000 });
    const err = await page.locator('.as-error').first().innerText();
    assert(/AI xizmati (hozir band|vaqtincha ishlamayapti)/.test(err), `error text: ${err}`);
    // The turn stays in the conversation as «Javob olinmadi» with an error badge and a retry button.
    const bots = page.locator('.as-msg.as-bot');
    assert((await bots.count()) === bubbles + 1, `one new (failed) turn, ${bubbles} before`);
    const last = await bots.last().innerText();
    assert(last.includes('Javob olinmadi') && last.includes('Xatolik') && !last.includes('Ishlayapman'), `failed turn: ${last}`);
    assert((await page.locator('.as-error').count()) === 1, 'the error stays visible after the reload');
  });

  await step('monitoring: recent errors with causes, usage per provider, dashboard status table', async () => {
    await opage.goto(`${base}/app/ai-providers`);
    await settle(opage);
    const errors = await opage.locator('section', { has: opage.getByRole('heading', { name: 'So‘nggi xatolar' }) }).innerText();
    assert(errors.includes('Provayder serverida vaqtinchalik nosozlik') && errors.includes('API kaliti noto‘g‘ri') && errors.includes('Telegram'), errors.slice(0, 600));
    const gemini = await card(opage, 'Gemini (Google)').innerText();
    assert(/Bugun: [1-9]\d* so‘rov · [1-9]\d* xato/.test(gemini), `usage numbers: ${gemini}`);
    const ai = await api('GET', '/api/platform/ai', { token: ownerToken });
    const today = Object.fromEntries(ai.body.providers.map((p: any) => [p.name, p.today]));
    assert(today.openai.inputTokens > 0 && today.openai.outputTokens > 0 && today.openai.fallbacks >= 2, `token totals: ${JSON.stringify(today)}`);
    await inspect(opage, 'ai-settings-after-desktop-light');
    await page.goto(`${base}/app`);
    await settle(page);
    const table = await page.locator('table', { has: page.getByText('AI xizmati («Ziyo»)') }).innerText();
    assert(table.includes('Gemini (Google)') && table.includes('asosiy') && table.includes('o‘chirilgan'), table);
  });

  const phone = await newPage('mobile', 'dark');
  await step('phone, dark theme: settings and chat fit the screen', async () => {
    modes('ok', 'ok', 'ok');
    const ophone = await newPage('mobile', 'dark');
    await loginOwner(ophone);
    await ophone.goto(`${base}/app/ai-providers`);
    await inspect(ophone, 'ai-settings-mobile-dark');
    await ophone.close();
    await login(phone);
    await phone.goto(`${base}/app/assistant`);
    await settle(phone);
    assert((await ask(phone, 'Qisqa salom yozing')).includes('Ishlayapman (Gemini)'), 'answer on the phone');
    await inspect(phone, 'assistant-mobile-dark');
  });

  await step('short laptop window (894×495 — Chrome with its side panel open): the question box and the history drawer fit', async () => {
    modes('ok', 'ok', 'ok');
    const short = await newPage('desktop', 'light');
    await short.setViewportSize({ width: 894, height: 495 });
    await login(short);
    await short.goto(`${base}/app/assistant`);
    await settle(short);
    const nav = (await short.locator('.bottomnav').isVisible()) ? await short.locator('.bottomnav').boundingBox() : null;
    const limit = nav ? nav.y : 495;
    const input = await short.locator('.as-input').boundingBox();
    assert(input && input.y >= 0 && input.y + input.height <= limit + 1, `question box ${JSON.stringify(input)} must be above ${limit}`);
    // Closed, the history drawer is entirely off screen (it used to peek out and stop short of the bottom).
    const drawer = await short.locator('.as-history').boundingBox();
    assert(!drawer || drawer.x + drawer.width <= 1, `drawer hidden: ${JSON.stringify(drawer)}`);
    await short.getByRole('button', { name: 'Suhbatlar tarixi' }).click();
    await short.waitForTimeout(500);
    const opened = await short.locator('.as-history').boundingBox();
    assert(opened && opened.x >= -1 && Math.abs(opened.height - 495) <= 2, `drawer open, whole and full height: ${JSON.stringify(opened)}`);
    await short.getByRole('button', { name: 'Tarixni yopish' }).click();
    await inspect(short, 'assistant-short-894x495');
    await short.context().close();
  });

  console.log('\n4) «Ziyo» by role: tests for teachers, results for parents (only their own child)');
  const TEST_REPLY = JSON.stringify({
    title: 'Kasrlar — test',
    questions: [
      { question: '1/2 + 1/4 = ?', options: ['3/4', '2/6', '1/6', '2/4'], answer: 0, explanation: 'Umumiy maxraj 4: 2/4 + 1/4 = 3/4.' },
      { question: 'Qaysi kasr eng katta?', options: ['1/3', '1/5', '1/2', '1/4'], answer: 2, explanation: 'Surati bir xil bo‘lsa, maxraji kichigi katta.' },
    ],
  });
  const role: Record<string, string> = {};
  const loginAs = async (pg2: any, login: string, password: string) => {
    await pg2.goto(`${base}/login`);
    await pg2.fill('#login', login);
    await pg2.fill('#password', password);
    await pg2.click('form button[type=submit]');
    await pg2.waitForURL(/\/(app|change-password)/, { timeout: 15_000 });
    if (pg2.url().includes('change-password')) {
      await pg2.fill('#cur', password);
      await pg2.fill('#new', 'QaYordamchi-Yangi-2026');
      await pg2.fill('#rep', 'QaYordamchi-Yangi-2026');
      await pg2.click('form button[type=submit]');
      await pg2.waitForURL(/\/app$/, { timeout: 15_000 });
    }
  };
  await step('teacher: Ziyo drafts a test for their own class; students get it without the answer key', async () => {
    modes('ok', 'ok', 'ok');
    fake.reply = { anthropic: TEST_REPLY, openai: TEST_REPLY, gemini: TEST_REPLY, groq: TEST_REPLY };
    const cls = await api('POST', '/api/admin/classes', { token, body: { name: '5-Z', gradeLevel: 5 } });
    const cls2 = await api('POST', '/api/admin/classes', { token, body: { name: '8-Z', gradeLevel: 8 } });
    const subj = await api('POST', '/api/admin/subjects', { token, body: { name: 'Matematika' } });
    const teacher = await api('POST', '/api/admin/users', { token, body: { role: 'teacher', login: 'ziyo-teacher', fullName: 'Ziyo Oqituvchi Sinov' } });
    const ta = await api('POST', '/api/admin/assignments', { token, body: { teacherId: teacher.body.user.id, classId: cls.body.item.id, subjectId: subj.body.item.id } });
    assert(ta.status === 201 || ta.status === 200, `assignment → ${ta.status}`);
    for (const [login, classId] of [
      ['ziyo-kid-a', cls.body.item.id],
      ['ziyo-kid-b', cls2.body.item.id],
    ]) {
      const kid = await api('POST', '/api/admin/users', { token, body: { role: 'student', login, fullName: `Ziyo ${login}`, classId } });
      role[login] = kid.body.user.id;
    }
    const parent = await api('POST', '/api/admin/users', { token, body: { role: 'parent', login: 'ziyo-parent', fullName: 'Ziyo Ota-ona Sinov' } });
    role.parent = parent.body.user.id;
    role.parentPassword = parent.body.temporaryPassword;
    role.assignment = ta.body.item.id;
    await api('POST', '/api/teacher/grades', {
      token,
      body: { assignmentId: ta.body.item.id, gradedOn: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date()), entries: [{ studentId: role['ziyo-kid-a'], value: 5 }] },
    });

    const tp = await newPage('desktop', 'light');
    await loginAs(tp, 'ziyo-teacher', teacher.body.temporaryPassword);
    await tp.goto(`${base}/app/homework`);
    await settle(tp);
    await tp.getByRole('button', { name: 'Ziyo bilan tayyorlash' }).click();
    await tp.selectOption('#zm-a', ta.body.item.id);
    await tp.fill('#zm-tt', 'Kasrlarni qo‘shish');
    await tp.fill('#zm-n', '2');
    const before = fake.requests.length;
    await tp.getByRole('button', { name: 'Tayyorlash', exact: true }).click();
    await tp.getByText('Javoblar kaliti (faqat sizga):').waitFor({ timeout: 30_000 });
    const sent = JSON.stringify(fake.requests.slice(before).map((r) => r.body));
    assert(sent.includes('Matematika, 5-sinf') && sent.includes('Kasrlarni qo‘shish'), 'subject, grade and topic were sent');
    assert(!sent.includes('Ziyo ziyo-kid') && !sent.includes('ziyo-teacher'), 'no names or logins were sent to the AI');
    assert((await tp.locator('.ziyo-test li[data-correct]').count()) === 2, 'the answer key is shown to the teacher');
    await inspect(tp, 'ziyo-teacher-draft-desktop-light');
    await tp.getByRole('button', { name: 'Vazifa sifatida berish' }).click();
    assert((await tp.inputValue('#hw-t')) === 'Kasrlar — test', 'the homework form is filled in');
    const description = await tp.inputValue('#hw-d');
    assert(description.includes('1. 1/2 + 1/4 = ?') && description.includes('A) 3/4') && !description.includes('Umumiy maxraj'), `students' text: ${description}`);
    await tp.fill('#hw-due', new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date(Date.now() + 2 * 86_400_000)));
    await tp.getByRole('button', { name: 'Berish', exact: true }).click();
    await tp.getByText('Vazifa berildi va yuborildi').waitFor({ timeout: 10_000 });
    const [hw] = await query<{ description: string }>(`select description from homework where title = 'Kasrlar — test'`);
    assert(hw && !hw.description.includes('Umumiy maxraj') && !hw.description.includes('Javoblar'), 'stored homework has no answer key');
    await tp.context().close();
  });

  await step('parent: Ziyo explains one child’s results; only that child’s records are sent', async () => {
    fake.reply = { anthropic: 'Farzandingiz matematikadan a’lo.', openai: 'Farzandingiz matematikadan a’lo.', gemini: 'Farzandingiz matematikadan a’lo.', groq: 'Farzandingiz matematikadan a’lo.' };
    // TEST-ONLY: these accounts count as SMS-verified (the SMS flow has its own end-to-end test).
    await query(`update users set phone_verified_at = now(), verified_phone = '998900000077' where id = any($1::uuid[])`, [[role.parent, role['ziyo-kid-a'], role['ziyo-kid-b']]]);
    const pp = await newPage('mobile', 'dark');
    await loginAs(pp, 'ziyo-parent', role.parentPassword!);
    for (const kid of ['ziyo-kid-a', 'ziyo-kid-b']) {
      const code = await api('POST', `/api/admin/students/${role[kid]}/parent-code`, { token });
      await pp.goto(`${base}/app`);
      await pp.fill('#pl-code', code.body.code);
      await pp.getByRole('button', { name: 'Bog‘lash' }).click();
      await pp.getByRole('link', { name: new RegExp(`Ziyo ${kid}`) }).waitFor({ timeout: 10_000 });
    }
    await pp.goto(`${base}/app/child/${role['ziyo-kid-a']}`);
    await settle(pp);
    const before = fake.requests.length;
    // A slow network and a model that thinks a little: the new conversation's first load reaches the
    // server while the answer is being written (so without it) and arrives only after the answer is
    // finished. The answer must still be shown — it used to stay missing until a reload.
    fake.delayMs = { anthropic: 700, openai: 700, gemini: 700, groq: 700 };
    await pp.route(/\/api\/ai\/conversations\/[0-9a-f-]{36}$/, async (route) => {
      const response = await route.fetch();
      await new Promise((r) => setTimeout(r, 1500));
      await route.fulfill({ response }).catch(() => undefined);
    });
    await pp.getByRole('link', { name: 'Ziyo natijalarni tushuntirsin' }).click();
    await pp.waitForURL(/\/app\/assistant/);
    await pp
      .waitForFunction(() => !document.querySelector('.as-msg[aria-busy="true"]') && document.querySelectorAll('.as-msg.as-bot:not([aria-busy])').length > 0, null, { timeout: 30_000 })
      .catch(async (err) => {
        // What the parent sees instead (address, page text), for the report.
        await pp.screenshot({ path: join(OUT, 'FAILED-parent-assistant.png'), fullPage: true }).catch(() => undefined);
        const seen = (
          await pp
            .locator('main')
            .innerText()
            .catch(() => '')
        )
          .replace(/\s+/g, ' ')
          .slice(0, 300);
        throw new Error(`no finished answer on ${pp.url()} — page: ${seen} (${err instanceof Error ? err.message.split('\n')[0] : err})`);
      });
    assert((await pp.locator('.as-chat').innerText()).includes('matematikadan a’lo'), 'the answer is shown');
    fake.delayMs = { anthropic: 0, openai: 0, gemini: 0, groq: 0 };
    const sent = JSON.stringify(fake.requests.slice(before).map((r) => r.body));
    assert(sent.includes('Sinf: 5-Z') && sent.includes('Matematika 5'), 'the child’s own records were sent');
    assert(!sent.includes('8-Z') && !sent.includes('2-farzand') && !sent.includes('ziyo-kid'), 'nothing about the other child, no names');
    await inspect(pp, 'ziyo-parent-results-mobile-dark');
    await pp.context().close();
  });

  console.log('\n5) Free keys only — Gemini (Google AI Studio) and Groq');
  await step('no key at all: «Ziyo’ni bepul ulash» — a refused key is not kept; a free Groq key is checked for real and answers', async () => {
    const mark = problems.length;
    await stopProc(site);
    modes('ok', 'ok', 'ok', 'ok');
    fake.freeLimit = {};
    fake.reply = { anthropic: 'Ishlayapman (Claude)', openai: 'Ishlayapman (ChatGPT)', gemini: 'Ishlayapman (Gemini)', groq: 'Ishlayapman (Groq)' };
    site = await spawnProc(
      'website/API (no keys)',
      ['server/dist/index.js'],
      { ...siteEnv, ANTHROPIC_API_KEY: '', OPENAI_API_KEY: '', GEMINI_API_KEY: '', GROQ_API_KEY: '', GROQ_BASE_URL: `${fake.url}/groq/openai/v1` },
      `${apiBase}/api/health`,
    );
    await new Promise((r) => setTimeout(r, 2000));
    const during = problems.splice(mark);
    problems.push(...during.filter((p) => !/ \/api\/events/.test(p)));
    await opage.goto(`${base}/app/ai-providers`);
    await settle(opage);
    const quick = opage.getByTestId('ai-free-start');
    await quick.waitFor({ timeout: 15_000 });
    const text = await quick.innerText();
    assert(text.includes('console.groq.com/keys') && text.includes('Bepul tarif: openai/gpt-oss-120b') && text.includes('Ulash va tekshirish'), `quick start: ${text}`);
    await inspect(opage, 'ai-free-quick-start');
    const input = quick.getByLabel('Groq (GroqCloud) kaliti');
    const connectBtn = quick.getByRole('button', { name: 'Ulash va tekshirish', exact: true });
    // Something that is not a Groq key (a name, a sentence): said at once, nothing is sent.
    await input.fill('wrong-e2e-test-only-key-0000');
    await quick.getByText('Bu Groq kalitiga o‘xshamaydi', { exact: false }).waitFor({ timeout: 5_000 });
    assert(await connectBtn.isDisabled(), 'a key of the wrong shape cannot be sent');
    // A Groq-shaped key the provider refuses (TEST-ONLY): said so, not kept, nothing switched on.
    modes('ok', 'ok', 'ok', 'auth');
    await input.fill(PANEL_KEYS.refused);
    await connectBtn.click();
    await opage.getByText('Provayder bu kalitni qabul qilmadi', { exact: false }).first().waitFor({ timeout: 20_000 });
    assert(await quick.isVisible(), 'the quick start stays after a refused key');
    modes('ok', 'ok', 'ok', 'ok');
    // A working Groq-shaped key (TEST-ONLY): one real question, «Ziyo ulandi», Groq becomes the main service.
    const quickKey = PANEL_KEYS.quick;
    await input.fill(quickKey);
    await connectBtn.click();
    await opage.getByText('Ziyo ulandi — haqiqiy javob keldi', { exact: false }).first().waitFor({ timeout: 20_000 });
    await opage.getByTestId('ai-order').filter({ hasText: 'Asosiy: Groq (GroqCloud)' }).waitFor({ timeout: 15_000 });
    assert(!(await opage.content()).includes(quickKey), 'the key reached the browser');
    await page.goto(`${base}/app/assistant`);
    await settle(page);
    const answer = await ask(page, 'Salom, ishlayapsanmi?');
    assert(answer.includes('Ishlayapman (Groq)'), `Groq answer: ${answer.slice(-300)}`);
    // The next steps use keys from the server's .env: the panel key is removed again.
    const removed = await opage.evaluate(() => fetch('/api/platform/ai/keys/groq', { method: 'DELETE', headers: { 'x-m28-csrf': '1' } }).then((r) => r.status));
    assert(removed === 200, `panel key removal: ${removed}`);
  });

  await step('website restarted with only the two free keys: both answer the start-up check', async () => {
    // The open page's live-updates stream is cut while the website restarts: those few failed requests
    // are this step's own doing, not page problems.
    const mark = problems.length;
    await stopProc(site);
    modes('ok', 'ok', 'ok', 'ok');
    fake.freeLimit = {};
    fake.reply = { anthropic: 'Ishlayapman (Claude)', openai: 'Ishlayapman (ChatGPT)', gemini: 'Ishlayapman (Gemini)', groq: 'Ishlayapman (Groq)' };
    site = await spawnProc(
      'website/API (free keys)',
      ['server/dist/index.js'],
      { ...siteEnv, ANTHROPIC_API_KEY: '', OPENAI_API_KEY: '', GROQ_API_KEY: KEYS.groq, GROQ_BASE_URL: `${fake.url}/groq/openai/v1` },
      `${apiBase}/api/health`,
    );
    await waitUntil('the Gemini and Groq [ai] lines', () => /\[ai\] Groq \(GroqCloud\): ulandi ✓/.test(site!.log) && /\[ai\] Gemini \(Google\): ulandi ✓/.test(site!.log));
    await new Promise((r) => setTimeout(r, 3000));
    const during = problems.splice(mark);
    problems.push(...during.filter((p) => !/ \/api\/events/.test(p)));
  });

  await step('settings page: where to get a free key, what is free, the providers’ terms; keys masked', async () => {
    await opage.goto(`${base}/app/ai-providers`);
    await settle(opage);
    const gemini = await card(opage, 'Gemini (Google)').innerText();
    const groq = await card(opage, 'Groq (GroqCloud)').innerText();
    assert(gemini.includes('Bepul tarif: gemini-3.8-flash') && gemini.includes('18 yoshdan'), `Gemini card: ${gemini}`);
    assert(groq.includes('gsk_…0004') && groq.includes('Bepul tarif: openai/gpt-oss-120b'), `Groq card: ${groq}`);
    // No key: where to get one, and the hidden-input script.
    const claude = await card(opage, 'Claude (Anthropic)').innerText();
    assert(claude.includes('./kalit.sh') && claude.includes('platform.claude.com'), `Claude card: ${claude}`);
    const html = await opage.content();
    for (const k of Object.values(KEYS)) assert(!html.includes(k), 'a key reached the browser');
    await inspect(opage, 'ai-settings-free-keys');
  });

  await step('check: Gemini’s free limit used up → its spare free model answers, and the card says so', async () => {
    fake.freeLimit = { 'gemini-3.8-flash': 'minute' };
    await opage.getByRole('button', { name: 'Hammasini tekshirish', exact: true }).click();
    await card(opage, 'Gemini (Google)').getByText('zaxira bepul modeldan', { exact: false }).waitFor({ timeout: 20_000 });
    const gemini = await card(opage, 'Gemini (Google)').innerText();
    assert(gemini.includes('gemini-3.5-flash-lite') && gemini.includes('Ishlayapman (Gemini)'), `Gemini check: ${gemini}`);
  });

  await step('chat: both Gemini models used up for today → Groq answers; then every free limit → «tomorrow», not «settings problem»', async () => {
    fake.freeLimit = { 'gemini-3.8-flash': 'day', 'gemini-3.5-flash-lite': 'day' };
    await page.goto(`${base}/app/assistant`);
    await settle(page);
    const before = fake.requests.length;
    const text = await ask(page, 'Kasrlarni qanday qo‘shamiz?');
    assert(text.includes('Ishlayapman (Groq)'), `Groq answer: ${text.slice(-300)}`);
    const asked = fake.requests.slice(before).map((r) => `${r.provider}:${r.body.model ?? ''}`);
    assert(asked.join() === 'gemini:gemini-3.8-flash,gemini:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b', `asked: ${asked.join()}`);
    modes('ok', 'ok', 'ok', 'free-day');
    await ask(page, 'Yana bitta savol');
    const limit = page.locator('.as-error', { hasText: 'bugungi limiti tugadi' }).first();
    await limit.waitFor({ timeout: 30_000 });
    const err = await limit.innerText();
    assert(err.includes('ertaga') && !/sozlama/i.test(err), `error text: ${err}`);
    await inspect(page, 'assistant-free-limits');
    modes('ok', 'ok', 'ok', 'ok');
    fake.freeLimit = {};
  });

  await step('no key or token in any log; no browser errors', async () => {
    for (const p of procs) {
      for (const secret of [...Object.values(KEYS), ...Object.values(PANEL_KEYS), BOT_TOKEN]) assert(!p.log.includes(secret), `a secret appeared in the ${p.name} log`);
    }
    // Requests the scenario itself caused to fail on purpose are not page problems.
    const real = problems.filter((p) => !/\/api\/ai\/chat|\/api\/admin\/ai\/check/.test(p));
    assert(real.length === 0, real.join('\n'));
  });

  await browser.close();
  await stopProc(bot);
  await stopProc(site);
  rmSync(uploads, { recursive: true, force: true });
}

main()
  .catch(async (err) => {
    results.push({ name: 'scenario', ok: false, detail: err instanceof Error ? err.stack : String(err) });
    console.log(`  ✗ ${err instanceof Error ? err.stack : err}`);
    await browser?.close().catch(() => undefined);
  })
  .finally(async () => {
    for (const p of procs) await stopProc(p);
    await tg.close().catch(() => undefined);
    await fake?.close().catch(() => undefined);
    const failed = results.filter((r) => !r.ok);
    console.log(`\nAI E2E: ${results.length - failed.length}/${results.length} steps passed${failed.length ? ` — FAILED: ${failed.map((f) => f.name).join('; ')}` : ''}`);
    if (failed.length) {
      for (const p of procs) console.log(`\n--- ${p.name} log (tail) ---\n${p.log.slice(-2000)}`);
      // E2E_LOGS=folder: the whole logs and the browser's failed requests (they never contain keys — checked above).
      if (process.env.E2E_LOGS) {
        mkdirSync(process.env.E2E_LOGS, { recursive: true });
        for (const p of procs) writeFileSync(join(process.env.E2E_LOGS, `${p.name.replace(/[^a-z0-9]+/gi, '-')}.log`), p.log);
        writeFileSync(join(process.env.E2E_LOGS, 'browser-problems.log'), problems.join('\n'));
      }
      process.exitCode = 1;
    }
  });
