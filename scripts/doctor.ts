/**
 * npm run tekshir — checks on THIS computer, with real requests, everything the bot and «Ziyo» need:
 * where the tokens and keys are written, whether Telegram accepts each bot token (and whether another
 * program uses it), whether each AI provider really answers (one tiny question — a few tokens), and
 * the database. Prints only masked secrets. Exit code 1 when something must be fixed.
 *
 *   npm run tekshir
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { delimiter, join, relative } from 'node:path';
import pg from 'pg';
import { AnthropicProvider } from '../packages/core/src/ai/anthropic.js';
import { AiProviderError, adminMessage } from '../packages/core/src/ai/errors.js';
import { GeminiProvider } from '../packages/core/src/ai/gemini.js';
import { GroqProvider } from '../packages/core/src/ai/groq.js';
import { OpenAiProvider } from '../packages/core/src/ai/openai.js';
import type { AiProvider } from '../packages/core/src/ai/types.js';
import {
  AI_DEFAULT_MODEL,
  AI_KEY_VAR,
  AI_MODEL_VAR,
  AI_PROVIDER_LABEL,
  AI_PROVIDERS,
  type AiProviderName,
  applyEnvAliases,
  BOT_TOKEN_RE,
  GEMINI_FREE_SPARE_MODEL,
  maskBotToken,
  maskSecret,
  providerOfKey,
  redactSecrets,
} from '../packages/core/src/lib/env-files.js';
// Plain JavaScript helpers shared with npm run dev (the same search for tokens and keys).
import { LOGIN_RE, LOGIN_RULES } from '../packages/core/src/lib/login.js';
import { isStrongEnough, PASSWORD_RULES } from '../packages/core/src/lib/password.js';
import { EskizSms, SMS_ADMIN_HINT, SmsError } from '../packages/core/src/sms/provider.js';
import { AI_KEY_VARS, collectSecrets, computerHealth, conflictText, DIRECTOR_VARS, documentedEnvKeys, envConflicts, programEnv, ROOT, SMS_VARS, unknownEnvKeys } from './lib/common.mjs';

const COLOR = !process.env.NO_COLOR && Boolean(process.stdout.isTTY || process.env.MSYSTEM || process.env.FORCE_COLOR);
const paint = (code: number, text: string) => (COLOR ? `\x1b[${code}m${text}\x1b[0m` : text);
const OK = paint(32, '✓');
const BAD = paint(31, '✗');
const WARN = paint(33, '!');
let problems = 0;
const out = (line = '') => console.log(line);
const bad = (line: string) => {
  problems++;
  out(`   ${BAD} ${line}`);
};
const head = (n: number, title: string) => out(`\n${paint(1, `${n}. ${title}`)}`);
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

type Secrets = {
  botEnv: Record<string, string>;
  aiEnv: Record<string, string>;
  directorEnv: Record<string, string>;
  smsEnv: Record<string, string>;
  siteFrom: Record<string, string>;
  botFrom: Record<string, string>;
  aiFrom: Record<string, string>;
  directorFrom: Record<string, string>;
  files: string[];
  notes: string[];
};

function devRunning(): boolean {
  const lock = join(ROOT, 'data', 'dev.lock');
  if (!existsSync(lock)) return false;
  const pid = Number(readFileSync(lock, 'utf8').trim());
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

// ---------------------------------------------------------------- director

/** The director account from the website's settings: checked against the same rules, never shown. */
function checkDirector(secrets: Secrets) {
  const d: Record<string, string> = { ...secrets.directorEnv };
  const from: Record<string, string> = { ...secrets.directorFrom };
  for (const k of DIRECTOR_VARS as string[]) {
    if (process.env[k]?.trim()) {
      d[k] = process.env[k]!.trim();
      from[k] = 'muhit';
    }
  }
  const alias = !d.DIRECTOR_PASSWORD && Boolean(d.ADMIN_BOOTSTRAP_PASSWORD);
  const password = d.DIRECTOR_PASSWORD || d.ADMIN_BOOTSTRAP_PASSWORD;
  if (alias) from.DIRECTOR_PASSWORD = `${from.ADMIN_BOOTSTRAP_PASSWORD}, ADMIN_BOOTSTRAP_PASSWORD nomi bilan`;
  if (!password) {
    out('   — direktor paroli sozlanmagan (DIRECTOR_PASSWORD): birinchi administrator saytdagi /setup sahifasida yaratiladi');
    return;
  }
  const login = (d.DIRECTOR_LOGIN || d.ADMIN_BOOTSTRAP_LOGIN || 'direktor').toLowerCase();
  if (!LOGIN_RE.test(login)) bad(`DIRECTOR_LOGIN «${login}»: ${LOGIN_RULES}`);
  else if (!isStrongEnough(password)) bad(`DIRECTOR_PASSWORD (${from.DIRECTOR_PASSWORD}): ${PASSWORD_RULES}`);
  else out(`   ${OK} direktor: login «${login}», parol ${from.DIRECTOR_PASSWORD} da (qoidalarga mos; o‘zi ko‘rsatilmaydi) — sayt ishga tushganda o‘rnatiladi`);
}

// ---------------------------------------------------------------- Telegram

type TgAnswer = { ok: boolean; result?: unknown; error_code?: number; description?: string };

async function telegram(apiRoot: string, token: string, method: string, params = ''): Promise<{ answer: TgAnswer | null; ms: number; network?: string }> {
  const started = Date.now();
  try {
    const res = await fetch(`${apiRoot.replace(/\/+$/, '')}/bot${token}/${method}${params}`, { signal: AbortSignal.timeout(20_000) });
    return { answer: (await res.json().catch(() => null)) as TgAnswer | null, ms: Date.now() - started };
  } catch (err) {
    const cause = (err as { cause?: { code?: string } }).cause;
    return { answer: null, ms: Date.now() - started, network: cause?.code ?? (err instanceof Error ? err.name : String(err)) };
  }
}

async function checkToken(name: string, token: string, from: string, apiRoot: string, running: boolean) {
  out(`   ${name} = ${maskBotToken(token)}  (${from})`);
  if (!BOT_TOKEN_RE.test(token)) {
    bad('ko‘rinishi token emas: @BotFather bergan token «123456789:AA…» ko‘rinishida bo‘ladi — bo‘sh joy va qo‘shtirnoqsiz nusxalang');
    return;
  }
  const me = await telegram(apiRoot, token, 'getMe');
  if (!me.answer) {
    bad(`Telegram serveriga ulanib bo‘lmadi (${me.network}) — internet, VPN yoki proksini tekshiring`);
    return;
  }
  if (!me.answer.ok) {
    bad(
      me.answer.error_code === 401 || me.answer.error_code === 404
        ? `token noto‘g‘ri (${me.answer.error_code} ${me.answer.description}) — @BotFather → /mybots → bot → API Token ni qayta nusxalang`
        : `Telegram rad etdi: ${me.answer.error_code} ${me.answer.description}`,
    );
    return;
  }
  const bot = me.answer.result as { username?: string; first_name?: string };
  out(`   ${OK} Telegram tokenni qabul qildi: @${bot.username} «${bot.first_name}» (${seconds(me.ms)})`);
  const hook = await telegram(apiRoot, token, 'getWebhookInfo');
  const info = (hook.answer?.result ?? {}) as { url?: string; last_error_message?: string; pending_update_count?: number };
  if (info.url) {
    const lastError = info.last_error_message ? `; oxirgi xato: ${info.last_error_message}` : '';
    // A webhook address may contain the token itself (…/bot<token>): shown masked.
    out(redactSecrets(`   ${WARN} webhook o‘rnatilgan (${info.url}) — npm run dev uni o‘zi o‘chirib, polling’ga o‘tadi${lastError}`, [token]));
  } else out(`   ${OK} webhook yo‘q (kompyuterda polling rejimi uchun to‘g‘ri)`);
  if (info.pending_update_count) out(`   ${WARN} javob kutayotgan xabarlar: ${info.pending_update_count} ta — bot ishga tushganda ularga javob beradi`);
  if (running) {
    out(`   ${WARN} npm run dev ishlab turibdi — «boshqa nusxa» tekshiruvi o‘tkazib yuborildi (ishlayotgan botga xalaqit bermaslik uchun)`);
    return;
  }
  if (info.url) return;
  // Without an offset nothing is confirmed: waiting messages stay for the bot.
  const poll = await telegram(apiRoot, token, 'getUpdates', '?limit=1&timeout=0');
  if (poll.answer && !poll.answer.ok && poll.answer.error_code === 409) {
    bad('bu token bilan boshqa joyda bot ishlab turibdi (409 Conflict) — boshqa kompyuter, server (hosting) yoki oynadagi dasturni to‘xtating, aks holda bu yerdagi bot xabar ololmaydi');
  } else if (poll.answer?.ok) {
    out(`   ${OK} boshqa joyda shu token bilan ishlayotgan bot yo‘q`);
  }
}

// ---------------------------------------------------------------- AI

function providerFor(name: AiProviderName, key: string, env: Record<string, string>): { provider: AiProvider; model: string } {
  const model = env[AI_MODEL_VAR[name]] || AI_DEFAULT_MODEL[name];
  if (name === 'anthropic') return { provider: new AnthropicProvider(key, model, { baseUrl: env.ANTHROPIC_BASE_URL, timeoutMs: 45_000 }), model };
  if (name === 'openai') return { provider: new OpenAiProvider(key, model, { baseUrl: env.OPENAI_BASE_URL, reasoningEffort: env.OPENAI_REASONING_EFFORT ?? 'low', timeoutMs: 45_000 }), model };
  if (name === 'groq') return { provider: new GroqProvider(key, model, { baseUrl: env.GROQ_BASE_URL, timeoutMs: 45_000 }), model };
  const spare = env.GEMINI_FALLBACK_MODEL === undefined ? GEMINI_FREE_SPARE_MODEL : env.GEMINI_FALLBACK_MODEL === 'off' ? null : env.GEMINI_FALLBACK_MODEL;
  return { provider: new GeminiProvider(key, model, { baseUrl: env.GEMINI_BASE_URL, timeoutMs: 45_000, freeFallbackModel: spare }), model };
}

async function checkAi(name: AiProviderName, env: Record<string, string>, from: string | undefined) {
  const key = env[AI_KEY_VAR[name]];
  if (!key) {
    out(`   — ${AI_PROVIDER_LABEL[name]}: kalit yo‘q (${AI_KEY_VAR[name]})`);
    return false;
  }
  const { provider, model } = providerFor(name, key, env);
  out(`   ${AI_PROVIDER_LABEL[name]}: ${AI_KEY_VAR[name]} = ${maskSecret(key)}${from ? `  (${from})` : ''}, model ${model}`);
  const owner = providerOfKey(key);
  if (owner && owner !== name) out(`   ${WARN} bu kalit ${AI_PROVIDER_LABEL[owner]} kalitiga o‘xshaydi — o‘zgaruvchi nomini tekshiring`);
  const started = Date.now();
  let reply = '';
  let answeredBy = model;
  try {
    for await (const ev of provider.stream({
      system: 'Bu ulanish tekshiruvi. Juda qisqa javob bering.',
      messages: [{ role: 'user', content: 'Salom! Bir so‘z bilan javob bering: ishlayapsizmi?' }],
      maxTokens: 64,
      signal: AbortSignal.timeout(50_000),
    })) {
      if (ev.type === 'text') reply += ev.text;
      else answeredBy = ev.model ?? model;
    }
    out(`   ${OK} haqiqiy javob keldi (${seconds(Date.now() - started)}): «${reply.trim().slice(0, 60)}»`);
    // A free Gemini key whose chosen model has used up its free limit: its spare free model answered.
    if (answeredBy !== model) out(`   ${WARN} javob zaxira bepul modeldan keldi (${answeredBy}): ${model} hozircha javob bermadi (bepul limiti tugagan yoki model band)`);
    return true;
  } catch (err) {
    const e = err instanceof AiProviderError ? err : AiProviderError.of('unknown', undefined, err instanceof Error ? err.message : String(err));
    // Free-tier limits, a model without a free tier, a refused country: the precise hint, not the general one.
    bad(`${adminMessage(e)}${e.detail ? `  [${e.detail}]` : ''}`);
    return false;
  }
}

// ---------------------------------------------------------------- SMS

/** Eskiz.uz: signs in and reads the balance — a real check that sends no SMS. */
async function checkSms(secrets: Secrets) {
  const e: Record<string, string> = { ...secrets.smsEnv };
  const from: Record<string, string> = { ...secrets.siteFrom };
  for (const k of SMS_VARS as string[]) {
    if (process.env[k]?.trim()) {
      e[k] = process.env[k]!.trim();
      from[k] = 'muhit';
    }
  }
  if (!e.ESKIZ_EMAIL || !e.ESKIZ_PASSWORD) {
    out(`   ${WARN} SMS sozlanmagan (server/.env: ESKIZ_EMAIL, ESKIZ_PASSWORD) — akkauntlarni tasdiqlab bo‘lmaydi: premium, lokatsiya va farzandni kod bilan ulash yopiq`);
    return;
  }
  out(`   ESKIZ_EMAIL = ${e.ESKIZ_EMAIL}, ESKIZ_PASSWORD = ••••••••  (${from.ESKIZ_PASSWORD ?? from.ESKIZ_EMAIL ?? 'muhit'})`);
  const text = e.SMS_CODE_TEXT || '28-MAKTAB: tasdiqlash kodi {code}. Kodni hech kimga bermang.';
  if (!text.includes('{code}')) bad('SMS_CODE_TEXT da {code} yo‘q — kod qayerga qo‘yilishini yozing');
  try {
    const { balance } = await new EskizSms({ email: e.ESKIZ_EMAIL, password: e.ESKIZ_PASSWORD, from: e.ESKIZ_FROM || '4546', baseUrl: e.ESKIZ_BASE_URL, timeoutMs: 20_000 }).check();
    out(`   ${OK} Eskiz’ga kirildi (SMS yuborilmadi)${balance === null ? '' : `: balans ${balance.toLocaleString('uz-UZ')} so‘m`}`);
    out(`   ${WARN} SMS matni Eskiz kabinetida tasdiqlangan bo‘lishi kerak: «${text.replace('{code}', '123456')}»`);
  } catch (err) {
    const se = err instanceof SmsError ? err : new SmsError('unknown', err instanceof Error ? err.message : String(err));
    bad(`${SMS_ADMIN_HINT[se.kind]}  [${se.detail}]`);
  }
}

// ---------------------------------------------------------------- payments

/**
 * Premium is sold only in the Premium bot (@super_adminuz_bot) by card transfer and approved by an
 * administrator: what matters here is that the Premium bot has a token (bot/.env TELEGRAM_ADMIN_BOT_TOKEN).
 * The card itself is set on the website (it is not a setting file value).
 */
function checkPayments(secrets: Secrets) {
  const token = secrets.botEnv.TELEGRAM_ADMIN_BOT_TOKEN || process.env.TELEGRAM_ADMIN_BOT_TOKEN;
  if (token) out(`   ${OK} Premium boti (@super_adminuz_bot) tokeni bor — Premium shu bot orqali sotiladi; karta saytda «To‘lovlar» bo‘limida kiritiladi`);
  else out(`   ${WARN} Premium boti tokeni yo‘q (bot/.env: TELEGRAM_ADMIN_BOT_TOKEN) — Premium sotib olib bo‘lmaydi`);
}

// ---------------------------------------------------------------- database

async function checkDatabase(hasSite: boolean) {
  const site = programEnv(hasSite ? 'server' : 'bot') as { values: Record<string, string>; fileOf: (k: string) => string | null };
  const url = process.env.DATABASE_URL || site.values.DATABASE_URL;
  if (!url || url.includes('//USER:PASSWORD@')) {
    if (url) {
      const file = process.env.DATABASE_URL ? 'muhitdagi DATABASE_URL' : relative(ROOT, site.fileOf('DATABASE_URL') ?? '').replaceAll('\\', '/');
      out(`   ${WARN} ${file}: DATABASE_URL namunadagidek (USER:PASSWORD) — npm run dev uni e’tiborsiz qoldiradi, lekin ./sayt.sh, npm run start va db:migrate unda to‘xtaydi: bu qatorni o‘chiring`);
    }
    if (!hasSite) {
      // The bot package has no database of its own: it must use the website's.
      bad('DATABASE_URL yo‘q — bot sayt bilan BIR XIL bazaga ulanadi: bot/.env ga saytdagi DATABASE_URL ni yozing (./bot.sh uni sayt papkasidan o‘zi topadi)');
      return;
    }
    const ready = existsSync(join(ROOT, 'data', 'postgres', 'PG_VERSION'));
    out(`   ${OK} ichki PostgreSQL (data/postgres) — ${ready ? 'tayyor; npm run dev uni ishga tushiradi' : 'npm run dev birinchi marta o‘zi yaratadi'}`);
    return;
  }
  let where = 'DATABASE_URL';
  let password = '';
  try {
    const u = new URL(url);
    where = `${u.hostname}:${u.port || 5432}/${decodeURIComponent(u.pathname.slice(1))}`;
    password = decodeURIComponent(u.password);
  } catch {
    bad('DATABASE_URL noto‘g‘ri yozilgan (paroldagi @ : / # belgilarini URL-kodlang)');
    return;
  }
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 8000 });
  try {
    await client.connect();
    await client.query('select 1');
    const file = process.env.DATABASE_URL ? null : site.fileOf('DATABASE_URL');
    out(`   ${OK} ${where} ga ulandi (${file ? relative(ROOT, file).replaceAll('\\', '/') : 'muhit'})`);
  } catch (err) {
    const e = err as { code?: string; message?: string };
    const why =
      e.code === '28P01'
        ? 'parol noto‘g‘ri'
        : e.code === '3D000'
          ? 'bunday baza yo‘q — npm run dev uni o‘zi yaratadi'
          : e.code === 'ECONNREFUSED'
            ? 'PostgreSQL ishlamayapti yoki port boshqa'
            : redactSecrets(e.message ?? String(err), [password]);
    if (e.code === '3D000') out(`   ${WARN} ${where}: ${why}`);
    else bad(`${where}: ${why}`);
  } finally {
    await client.end().catch(() => undefined);
  }
}

// ---------------------------------------------------------------- backups

/** Major version of the database the site uses (the embedded one of npm run dev, or DATABASE_URL). */
async function databaseMajor(): Promise<number | null> {
  const site = programEnv('server') as { values: Record<string, string> };
  const url = process.env.DATABASE_URL || site.values.DATABASE_URL;
  if (!url || url.includes('//USER:PASSWORD@')) {
    try {
      return Number(JSON.parse(readFileSync(join(ROOT, 'node_modules/embedded-postgres/package.json'), 'utf8')).version.split('.')[0]);
    } catch {
      return null;
    }
  }
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 8000 });
  try {
    await client.connect();
    return Math.floor(Number((await client.query<{ v: string }>(`select current_setting('server_version_num') as v`)).rows[0]?.v ?? 0) / 10000) || null;
  } catch {
    return null;
  } finally {
    await client.end().catch(() => undefined);
  }
}

/** pg_dump / pg_restore (the server's daily backup and its restore test need both). */
async function checkBackups() {
  const site = programEnv('server') as { values: Record<string, string> };
  const binDir = process.env.PG_BIN_DIR || site.values.PG_BIN_DIR || '';
  const hour = process.env.BACKUP_HOUR || site.values.BACKUP_HOUR || '3';
  const exe = (n: string) => (process.platform === 'win32' ? `${n}.exe` : n);
  const dirs = [binDir, ...(process.env.PATH ?? '').split(delimiter)].filter(Boolean);
  if (process.platform === 'win32') {
    const base = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'PostgreSQL');
    try {
      for (const v of readdirSync(base)) dirs.push(join(base, v, 'bin'));
    } catch {
      // not installed there
    }
  }
  const find = (n: string) => dirs.map((d) => join(d, exe(n))).find((p) => existsSync(p)) ?? null;
  const dump = find('pg_dump');
  const restore = find('pg_restore');
  if (!dump || !restore) {
    out(`   ${WARN} pg_dump / pg_restore topilmadi — sayt zaxira nusxa ola olmaydi (Tizim monitoringi buni ko‘rsatadi).`);
    out('      PostgreSQL’ni o‘rnating (u bilan birga keladi) yoki server/.env da PG_BIN_DIR=…/PostgreSQL/16/bin deb yozing.');
    return;
  }
  const v = spawnSync(dump, ['--version'], { encoding: 'utf8', windowsHide: true }).stdout?.trim() || 'pg_dump';
  const toolMajor = Number(/(\d+)/.exec(v)?.[1] ?? 0);
  const dbMajor = await databaseMajor();
  if (dbMajor && toolMajor && toolMajor < dbMajor) {
    out(`   ${WARN} ${v} — baza esa PostgreSQL ${dbMajor}: pg_dump bazadan eski bo‘lmasligi kerak, zaxira nusxa olinmaydi.`);
    out(`      PostgreSQL ${dbMajor} mijoz dasturlarini o‘rnating va PG_BIN_DIR ni ularning papkasiga yo‘naltiring.`);
    return;
  }
  out(`   ${OK} ${v} — ${hour === 'off' ? 'avtomatik zaxira o‘chirilgan (npm run backup bilan qo‘lda)' : `har kuni soat ${String(hour).padStart(2, '0')}:00 da zaxira nusxa va tiklash sinovi`}`);
  out('      Sinab ko‘rish: npm run backup (baza + fayllar + yangi bazaga tiklab tekshirish).');
}

// ---------------------------------------------------------------- main

async function main() {
  out(paint(1, '\n28-Global maktab — tekshiruv (haqiqiy so‘rovlar bilan)'));

  head(1, 'Kompyuter');
  const [major, minor] = process.versions.node.split('.').map(Number) as [number, number];
  if (major < 22 || (major === 22 && minor < 12)) bad(`Node.js ${process.versions.node} — kamida 22.12 kerak (tavsiya — 22 yoki 24 LTS)`);
  else out(`   ${OK} Node.js ${process.versions.node} (${process.arch})`);
  // «Zone Allocation failed / out of memory»: usually the computer, not one program — say what we see.
  const health = computerHealth();
  out(`   ${health.notes.length ? WARN : OK} Xotira: jami ${health.totalGb.toFixed(1)} GB, hozir bo‘sh ${health.freeGb.toFixed(1)} GB`);
  for (const note of health.notes) out(`   ${WARN} ${note}`);
  const running = devRunning();
  out(`   ${running ? WARN : OK} npm run dev ${running ? 'ishlab turibdi' : 'hozir ishlamayapti'}`);

  head(2, 'Sozlamalar fayllari');
  const secrets = collectSecrets() as Secrets;
  out(`   ${secrets.files.length ? OK : WARN} topildi: ${secrets.files.length ? secrets.files.join(', ') : 'hech qaysi .env yo‘q'}`);
  for (const note of secrets.notes) out(`   ${WARN} ${note}`);
  // The same setting with different values in several files, and names no program reads (names only).
  for (const c of envConflicts() as { split: string | null }[]) {
    if (c.split) bad(conflictText(c));
    else out(`   ${WARN} ${conflictText(c)}`);
  }
  for (const [rel, names] of Object.entries(unknownEnvKeys(documentedEnvKeys()) as Record<string, string[]>)) {
    out(`   ${WARN} ${rel}: ${names.join(', ')} — bunday sozlama yo‘q, dasturlar o‘qimaydi (nomida xato bormi? .env.example ga qarang)`);
  }

  // Separate packages: the website ZIP has no bot, the bot ZIP has no website.
  const hasBot = existsSync(join(ROOT, 'bot', 'package.json'));
  const hasSite = existsSync(join(ROOT, 'server', 'package.json'));
  if (hasSite) checkDirector(secrets);

  head(3, 'Telegram bot');
  if (!hasBot) out('   — bu paketda bot yo‘q (alohida dastur: 28-maktab-bot; sayt va botlar birga — 28-maktab-sayt-va-bot)');
  const botEnv: Record<string, string> = { ...secrets.botEnv };
  for (const [k, v] of Object.entries(process.env)) if (v && /^(TELEGRAM_BOT_TOKEN|BOT_TOKEN|TELEGRAM_TOKEN|TELEGRAM_USER_BOT_TOKEN|BOT_[A-Z]+_TOKEN|TELEGRAM_API_ROOT)$/.test(k)) botEnv[k] = v;
  const botAliases = applyEnvAliases(botEnv);
  const apiRoot = botEnv.TELEGRAM_API_ROOT || (programEnv('bot') as { values: Record<string, string> }).values.TELEGRAM_API_ROOT || 'https://api.telegram.org';
  const tokens = ['TELEGRAM_BOT_TOKEN', 'BOT_ADMIN_TOKEN', 'BOT_TEACHER_TOKEN', 'BOT_STUDENT_TOKEN', 'BOT_PARENT_TOKEN'].filter((k) => botEnv[k]);
  if (botAliases.length) out(`   ${WARN} boshqa nom bilan yozilgan: ${botAliases.join(', ')} (qabul qilinadi)`);
  if (!hasBot) {
    // nothing to check here
  } else if (tokens.length === 0) {
    bad('bot tokeni topilmadi — bot/.env ga yozing: TELEGRAM_BOT_TOKEN=123456789:AA… (@BotFather → /newbot)');
  } else {
    const seen = new Map<string, string>();
    for (const name of tokens) {
      const token = botEnv[name]!;
      if (seen.has(token)) {
        out(`   ${name}: ${seen.get(token)} bilan bir xil token — bitta bot`);
        continue;
      }
      seen.set(token, name);
      await checkToken(name, token, secrets.botFrom[name] ?? secrets.botFrom.BOT_TOKEN ?? secrets.botFrom.TELEGRAM_TOKEN ?? secrets.botFrom.TELEGRAM_USER_BOT_TOKEN ?? 'muhit', apiRoot, running);
    }
    if (botEnv.TELEGRAM_BOT_TOKEN && ['BOT_ADMIN_TOKEN', 'BOT_TEACHER_TOKEN', 'BOT_STUDENT_TOKEN', 'BOT_PARENT_TOKEN'].every((k) => botEnv[k])) {
      out('   TELEGRAM_BOT_TOKEN — 5-bot: yordam boti (hisob, kirish, parol, Telegramni ulash; kodni kerakli rol botiga yo‘naltiradi)');
    }
    out('   Keyingi qadam: Telegram’da botni ochib /start yuboring. Hisob ulanmagan bo‘lsa, bot qanday ulashni aytadi:');
    out('   saytga kiring → «Profil va Telegram» → «Telegramni ulash» → «Telegramda ochish».');
  }

  head(4, 'AI «Ziyo» (har bir kalitga bitta kichik savol — bir necha token)');
  if (!hasSite) out('   — bu paketda sayt yo‘q: botdagi «Ziyo» savollariga sayt serveri javob beradi, kalitlar o‘sha yerda');
  const aiEnv: Record<string, string> = { ...secrets.aiEnv };
  for (const [k, v] of Object.entries(process.env)) if (v && /(_API_KEY|_MODEL|_BASE_URL|^AI_PROVIDER|^OPENAI_REASONING_EFFORT)$/.test(k) && !/TOKEN/.test(k)) aiEnv[k] = v;
  const aiAliases = applyEnvAliases(aiEnv);
  if (aiAliases.length) out(`   ${WARN} ${aiAliases.join(', ')}`);
  const from = (p: AiProviderName): string | undefined => {
    for (const v of (AI_KEY_VARS as Record<AiProviderName, string[]>)[p]) if (secrets.aiFrom[v]) return v === AI_KEY_VAR[p] ? secrets.aiFrom[v] : `${secrets.aiFrom[v]}, ${v} nomi bilan`;
    if (secrets.aiFrom.AI_API_KEY && aiEnv[AI_KEY_VAR[p]] === secrets.aiEnv.AI_API_KEY) return `${secrets.aiFrom.AI_API_KEY}, AI_API_KEY nomi bilan`;
    return undefined;
  };
  let anyAi = false;
  if (hasSite) for (const name of AI_PROVIDERS) anyAi = (await checkAi(name, aiEnv, from(name))) || anyAi;
  if (!hasSite) {
    // the website package checks the keys
  } else if (!AI_PROVIDERS.some((p) => aiEnv[AI_KEY_VAR[p]])) bad('AI kaliti topilmadi — bepul kalit: Gemini (aistudio.google.com/apikey) yoki Groq (console.groq.com/keys); kiritish: ./kalit.sh');
  else if (anyAi) out('   Asosiy va zaxira provayderni saytda tanlaysiz: Ma’muriyat → «AI sozlamalari».');

  head(5, 'SMS — akkauntni tasdiqlash (Eskiz.uz)');
  if (!hasSite) out('   — bu paketda sayt yo‘q: SMS kodlarini sayt serveri yuboradi');
  else await checkSms(secrets);

  head(6, 'Premium — @super_adminuz_bot (karta o‘tkazmasi)');
  if (!hasSite) out('   — bu paketda sayt yo‘q: Premium buyurtmalari sayt bazasida saqlanadi');
  else checkPayments(secrets);

  head(7, 'Baza');
  await checkDatabase(hasSite);

  if (hasSite) {
    head(8, 'Zaxira nusxa');
    await checkBackups();
  }

  out(`\n${problems === 0 ? `${OK} Hammasi joyida.` : `${BAD} ${problems} ta muammo — yuqoridagi ✗ qatorlarini tuzating va npm run tekshir ni qayta bering.`}\n`);
  process.exitCode = problems === 0 ? 0 : 1;
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
