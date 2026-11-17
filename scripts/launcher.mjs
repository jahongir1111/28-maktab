/**
 * Helper of the one-command launchers: ./sayt.sh (website), ./bot.sh (Telegram bots), ./ilova.sh
 * (mobile app on a phone). Bash asks the questions — only it can read a password or a token without
 * echoing it in Git Bash on Windows — and this script does the parts that must behave the same on
 * Windows, Linux and macOS: reading and writing the .env files with the programs' own parser, finding
 * the website's settings for the bots and the app, checking Telegram tokens, builds and ports, the
 * phone's QR code and opening the browser. Secrets arrive on standard input, never as arguments or
 * environment variables (Git Bash rewrites values that look like paths before Node sees them).
 *
 *   write-env site|bot           < KEY=VALUE lines     writes server/.env or bot/.env
 *   env-file site|bot            the settings file that program reads (relative path), if any
 *   defaults                     PostgreSQL user/host/port/database and site port of the website (no password)
 *   get site|bot KEY [DEFAULT]   a value from that program's settings (the environment wins, as in the programs)
 *   tokens                       roles whose bot token is set (names only, never a token)
 *   find-site [FOLDER]           the website's settings file: this folder, a sibling package, or FOLDER
 *   site-info [FOLDER]           ENV=, PORT=, HOST= of that website (for the bots and the app)
 *   check-token                  < token               @username via Telegram getMe · exit 3 rejected · 4 no connection
 *   needs-build site|bot         exit 0 + reason when the build is missing or older than the sources
 *   port site|bot PORT [HOST]    exit 0 free · 10 this program already runs there · 11 taken by another program
 *   free PORT [HOST]             exit 0 when nothing listens on PORT (Expo's 8081), 11 otherwise
 *   open-when-ready PORT         waits for the website (2 min at most), then opens http://localhost:PORT
 *   lan-ip                       this computer's address in the local network (the phone connects to it)
 *   set-host FILE HOST           sets HOST in the website's settings file (0.0.0.0 lets the phone in)
 *   mobile-env                   < URL                 writes EXPO_PUBLIC_API_URL to mobile/.env
 *   health                       < URL                 exit 0 when the website answers at URL
 *   qr TEXT                      prints a QR code in the terminal (works where Expo cannot show its own)
 *   ai-keys                      which AI services have a key, masked («Gemini: AIza…1234 (server/.env)»)
 *   check-ai-key PROVIDER        < key                 asks the service for its model list (free) · exit 3 refused · 4 not checked
 *   set-ai-key PROVIDER          < key                 writes the key in place (every file that has it, else server/.env or .env)
 *   write-tokens                 < KEY=VALUE lines     bot tokens only (bot/.env, or where they already are); «-» removes
 *   import-tokens FILE|FOLDER    the bot tokens of a .env file (or FOLDER/bot/.env): each checked with Telegram, then written
 *
 * Exit code 3 = invalid input (the launcher asks again).
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { AI_KEY_VARS, conflictText, envConflicts, getJson, lanIp, openBrowser, portFree, printQr, ROOT, readEnvTexts, readText, setLine, writeAtomically } from './lib/common.mjs';
import { applyPlan } from './lib/env-merge.mjs';
import { AI_BASE_VAR, AI_DEFAULT_MODELS, AI_KEY_FILES, AI_LABEL, AI_MODEL_VAR, aiKeyEntry, checkAiKey, keyProblem, maskKey, maskToken, planSecrets, TOKEN_RE } from './lib/keys.mjs';

const ROOT_ENV = join(ROOT, '.env');
const PART = {
  site: { env: join(ROOT, 'server', '.env'), template: join(ROOT, 'server', '.env.example'), launcher: './sayt.sh' },
  bot: { env: join(ROOT, 'bot', '.env'), template: join(ROOT, 'bot', '.env.example'), launcher: './bot.sh' },
};
const TOKEN_KEYS = { admin: 'BOT_ADMIN_TOKEN', teacher: 'BOT_TEACHER_TOKEN', student: 'BOT_STUDENT_TOKEN', parent: 'BOT_PARENT_TOKEN' };
/** One bot for every role (a role with its own token above uses that one instead). Other accepted names after it. */
const SHARED_TOKEN_KEYS = ['TELEGRAM_BOT_TOKEN', 'BOT_TOKEN', 'TELEGRAM_TOKEN', 'TELEGRAM_USER_BOT_TOKEN'];
/** Folder names of the packages with the website (separate ZIPs, also earlier names) and of the full project. */
const SITE_PACKAGES = ['28-maktab-sayt', '28-maktab-sayt-va-bot', '28-maktab-web-sayt', '28-maktab'];

class InputError extends Error {}

const show = (path) => relative(process.cwd(), path).replaceAll('\\', '/') || path;

function partOf(name) {
  if (!(name in PART)) throw new InputError(`noma’lum qism: «${name}» (site yoki bot)`);
  return PART[name];
}

/** The file a program reads when started from its own folder: server/.env or bot/.env, else the root .env. */
function envFile(name) {
  const own = partOf(name).env;
  if (existsSync(own)) return own;
  if (existsSync(ROOT_ENV)) return ROOT_ENV;
  return null;
}

function settings(name) {
  const file = envFile(name);
  return file ? parseEnv(readText(file)) : {};
}

async function stdinText() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

async function stdinValues() {
  const values = {};
  for (const line of (await stdinText()).split(/\r?\n/)) {
    const eq = line.indexOf('=');
    if (eq > 0) values[line.slice(0, eq)] = line.slice(eq + 1);
  }
  return values;
}

function port(value, what) {
  const n = Number(value);
  if (!/^\d{1,5}$/.test(String(value)) || n < 1 || n > 65535) throw new InputError(`${what} 1–65535 oralig‘idagi son bo‘lsin (kiritildi: «${value}»)`);
  return n;
}

/** DATABASE_URL from the wizard's answers; user and password are URL-encoded (any character works). */
function databaseUrl(v) {
  const user = (v.DB_USER ?? '').trim();
  const password = v.DB_PASSWORD ?? '';
  const host = (v.DB_HOST ?? '').trim();
  const dbPort = port((v.DB_PORT ?? '').trim(), 'PostgreSQL porti');
  const name = (v.DB_NAME ?? '').trim();
  if (!user) throw new InputError('PostgreSQL foydalanuvchisi bo‘sh bo‘lmasin');
  if (!/^[A-Za-z0-9.-]+$/.test(host)) throw new InputError(`PostgreSQL manzili noto‘g‘ri: «${host}» (masalan: localhost)`);
  if (!/^[A-Za-z0-9_]{1,63}$/.test(name)) throw new InputError(`Baza nomi faqat lotin harf, raqam va _ dan iborat bo‘lsin (kiritildi: «${name}»)`);
  const auth = password ? `${encodeURIComponent(user)}:${encodeURIComponent(password)}` : encodeURIComponent(user);
  return `postgres://${auth}@${host}:${dbPort}/${name}`;
}

/** First line of a fresh settings file: says who wrote it (the template's "Copy to …" hint no longer applies). */
function localHeader(text, what, launcher) {
  return text.replace(
    /^# 28-MAKTAB .*— settings\..*\n(?:# On your own computer .*\n)?/m,
    `# 28-MAKTAB ${what} — local settings written by ${launcher} (change them with ${launcher} --setup). NEVER commit this file.\n`,
  );
}

async function writeSiteEnv() {
  const v = await stdinValues();
  const url = databaseUrl(v);
  const sitePort = port((v.PORT ?? '').trim(), 'Sayt porti');
  const file = PART.site.env;
  const isNew = !existsSync(file);
  let text = isNew ? (existsSync(PART.site.template) ? readText(PART.site.template) : '') : readText(file);
  if (isNew) {
    text = localHeader(text, 'website + API', PART.site.launcher);
    text = setLine(text, 'NODE_ENV', 'production');
    // Only this computer can open the site. For phones on the same Wi-Fi (mobile app tests) use 0.0.0.0.
    text = setLine(text, 'HOST', '127.0.0.1');
  }
  text = setLine(text, 'DATABASE_URL', url);
  text = setLine(text, 'PORT', String(sitePort));
  text = setLine(text, 'PUBLIC_ORIGIN', `http://localhost:${sitePort}`);
  writeAtomically(file, text);
  console.log(`${show(file)} ${isNew ? 'yaratildi' : 'yangilandi'} (parol faylning o‘zida, ekranga chiqarilmadi)`);
}

/** Root folder of the website package that a settings file belongs to (…/server/.env or …/.env). */
function siteRootOf(envPath) {
  const dir = dirname(resolve(envPath));
  return existsSync(join(dir, 'package.json')) && existsSync(join(dir, 'src')) ? dirname(dir) : dir;
}

async function writeBotEnv() {
  const v = await stdinValues();
  const file = PART.bot.env;
  const isNew = !existsSync(file);
  let text = isNew ? (existsSync(PART.bot.template) ? readText(PART.bot.template) : '') : readText(file);
  if (isNew) {
    text = localHeader(text, 'Telegram bots', PART.bot.launcher);
    text = setLine(text, 'NODE_ENV', 'production');
    // Polling needs no public address or HTTPS: the bots work from any computer with internet.
    text = setLine(text, 'TELEGRAM_MODE', 'polling');
    text = setLine(text, 'BOT_HOST', '127.0.0.1');
  }

  if (v.SITE_ENV) {
    // Same database, same uploads folder and same public address as the website.
    const site = parseEnv(readText(v.SITE_ENV));
    if (!site.DATABASE_URL) throw new InputError(`${v.SITE_ENV} da DATABASE_URL yo‘q — avval saytni sozlang: ./sayt.sh`);
    const siteRoot = siteRootOf(v.SITE_ENV);
    const uploads = site.UPLOAD_DIR || 'data/uploads';
    const sameProject = resolve(siteRoot) === resolve(ROOT);
    text = setLine(text, 'DATABASE_URL', site.DATABASE_URL);
    text = setLine(text, 'PUBLIC_ORIGIN', site.PUBLIC_ORIGIN || 'http://localhost:4000');
    // Quoted: a folder name may contain "#" (a comment in .env) or spaces; forward slashes work on Windows too.
    const shared = (sameProject || isAbsolute(uploads) ? uploads : resolve(siteRoot, uploads)).replaceAll('\\', '/').replaceAll('"', '');
    text = setLine(text, 'UPLOAD_DIR', `"${shared}"`);
    for (const key of ['TZ_SCHOOL', 'MAX_UPLOAD_MB']) if (site[key]) text = setLine(text, key, site[key]);
    // PDF/photo imports sent to the admin bot are read with the website's AI keys (a key written for the bot
    // itself stays) and the website's models, and accounts they create get the website's temporary-password
    // lifetime — these follow the website, so the template's defaults never differ from it.
    for (const key of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'GROQ_API_KEY']) if (site[key] && !parseEnv(text)[key]) text = setLine(text, key, site[key]);
    for (const key of ['AI_EXTRACT_MODEL', 'OPENAI_EXTRACT_MODEL', 'GEMINI_EXTRACT_MODEL', 'OPENAI_MODEL', 'GEMINI_MODEL', 'GROQ_MODEL', 'TEMP_PASSWORD_DAYS'])
      if (site[key]) text = setLine(text, key, site[key]);
  } else if (v.DB_USER !== undefined) {
    text = setLine(text, 'DATABASE_URL', databaseUrl(v));
    if (isNew) text = setLine(text, 'PUBLIC_ORIGIN', 'http://localhost:4000');
  }

  // A token: given → saved; "-" → removed; empty → the current one stays.
  for (const key of [SHARED_TOKEN_KEYS[0], ...Object.values(TOKEN_KEYS)]) {
    const given = (v[key] ?? '').trim();
    if (given === '-') {
      text = setLine(text, key, '');
      // Removing the shared bot also removes it written under another accepted name.
      if (key === SHARED_TOKEN_KEYS[0]) for (const alias of SHARED_TOKEN_KEYS.slice(1)) if (parseEnv(text)[alias]) text = setLine(text, alias, '');
    } else if (given) {
      if (!TOKEN_RE.test(given)) throw new InputError(`${key}: bu Telegram tokeniga o‘xshamaydi (namuna: 123456789:AAH…)`);
      text = setLine(text, key, given);
    }
  }
  const final = parseEnv(text);
  if (!final.DATABASE_URL || final.DATABASE_URL.includes('//USER:PASSWORD@')) throw new InputError('Baza ulanishi (DATABASE_URL) kiritilmadi');
  const shared = SHARED_TOKEN_KEYS.map((k) => (final[k] ?? '').trim()).find(Boolean);
  const roleTokens = Object.values(TOKEN_KEYS)
    .map((k) => (final[k] ?? '').trim())
    .filter(Boolean);
  if (!shared && roleTokens.length === 0) throw new InputError('Kamida bitta bot tokeni kerak');
  // The same token twice would make the program's own bots take turns with Telegram (409 Conflict).
  const all = [...(shared ? [shared] : []), ...roleTokens];
  if (new Set(all).size !== all.length) throw new InputError('Bitta token ikki joyga yozilgan: bitta bot hamma rollar uchun — umumiy tokenning o‘zi yetadi; rol uchun faqat boshqa botning tokeni');
  writeAtomically(file, text);
  console.log(`${show(file)} ${isNew ? 'yaratildi' : 'yangilandi'} (tokenlar va parol faylning o‘zida, ekranga chiqarilmadi)`);
}

/** Candidate website folders: this one, then sibling packages (also the doubled folders "Extract all" makes). */
function siteRoots(extra) {
  const parent = dirname(ROOT);
  const grand = dirname(parent);
  const roots = extra ? [resolve(extra)] : [ROOT];
  if (!extra) for (const name of SITE_PACKAGES) roots.push(join(parent, name), join(parent, name, name), join(grand, name, name));
  return [...new Set(roots)];
}

function findSite(extra) {
  for (const root of siteRoots(extra)) {
    // A folder given by the user may also be its server/ folder.
    const base = existsSync(join(root, 'server', 'package.json')) ? root : existsSync(join(root, '..', 'server', 'package.json')) ? resolve(root, '..') : null;
    if (!base) continue;
    for (const candidate of [join(base, 'server', '.env'), join(base, '.env')]) {
      if (existsSync(candidate) && parseEnv(readText(candidate)).DATABASE_URL) return candidate;
    }
  }
  return null;
}

/** Asks Telegram who the bot is (getMe): { code: 0 @username · 3 refused · 4 not checked, text }. The text never holds the token. */
async function telegramGetMe(token) {
  if (!TOKEN_RE.test(token)) return { code: 3, text: 'bu Telegram tokeniga o‘xshamaydi (namuna: 123456789:AAH…; @BotFather → /mybots → API Token)' };
  const api = (process.env.TELEGRAM_API_ROOT || settings('bot').TELEGRAM_API_ROOT || 'https://api.telegram.org').replace(/\/+$/, '');
  try {
    const res = await fetch(`${api}/bot${token}/getMe`, { signal: AbortSignal.timeout(10_000) });
    const body = await res.json().catch(() => null);
    if (body?.ok && body.result?.username) return { code: 0, text: `@${body.result.username}` };
    if (res.status === 401 || res.status === 404) return { code: 3, text: 'Telegram bu tokenni tanimadi (xato yozilgan yoki @BotFather’da almashtirilgan)' };
    return { code: 4, text: `Telegram javobi: HTTP ${res.status}` };
  } catch {
    // The token is never part of the message (the URL contains it).
    return { code: 4, text: 'Telegram’ga ulanib bo‘lmadi (internet yoki Telegram to‘sib qo‘yilgan)' };
  }
}

async function checkToken() {
  const result = await telegramGetMe((await stdinText()).trim());
  console.log(result.text);
  return result.code;
}

const TOKEN_ROLE_NAME = {
  TELEGRAM_BOT_TOKEN: 'Umumiy / yordam boti',
  BOT_ADMIN_TOKEN: 'Ma’muriyat',
  BOT_TEACHER_TOKEN: 'O‘qituvchi',
  BOT_STUDENT_TOKEN: 'O‘quvchi',
  BOT_PARENT_TOKEN: 'Ota-ona',
};

/**
 * The bot tokens of a .env file someone handed over (or FOLDER/bot/.env, also one folder deeper — an
 * unpacked archive): each is checked with Telegram first; one that Telegram refuses stops everything
 * (nothing is written). Then they are written as by write-tokens: where they already are, else bot/.env.
 */
async function importTokens(path) {
  if (!path) throw new InputError('fayl yoki papka yozing: ./kalit.sh bot ../28-maktab-env');
  const candidates = [path, join(path, 'bot', '.env'), join(path, 'bot', '.env.txt')];
  if (existsSync(path) && statSync(path).isDirectory()) for (const e of readdirSync(path, { withFileTypes: true })) if (e.isDirectory()) candidates.push(join(path, e.name, 'bot', '.env'));
  const file = candidates.find((f) => existsSync(f) && statSync(f).isFile());
  if (!file) throw new InputError(`${path}: tokenlar fayli topilmadi (kutilgan: .env yoki PAPKA/bot/.env)`);
  const values = parseEnv(readText(file));
  const keys = [SHARED_TOKEN_KEYS[0], ...Object.values(TOKEN_KEYS)].filter((k) => (values[k] ?? '').trim());
  if (keys.length === 0) throw new InputError(`${relative(process.cwd(), file) || file}: ichida bot tokeni yo‘q`);
  console.log(`Fayl: ${file.replaceAll('\\', '/')} — ${keys.length} ta token. Telegram’da tekshirilmoqda...`);
  const results = await Promise.all(keys.map(async (k) => [k, await telegramGetMe(values[k].trim())]));
  for (const [k, r] of results) console.log(`  ${r.code === 0 ? '✓' : r.code === 4 ? '?' : '✗'} ${TOKEN_ROLE_NAME[k]}: ${r.text}`);
  const refused = results.filter(([, r]) => r.code === 3);
  if (refused.length) throw new InputError(`${refused.map(([k]) => k).join(', ')}: Telegram qabul qilmadi — hech narsa yozilmadi`);
  if (results.some(([, r]) => r.code === 4)) console.log('  ? — tekshirib bo‘lmadi (internet); tokenlar baribir yoziladi, bot ishga tushganda yana tekshiriladi');
  return writeTokens(Object.fromEntries(keys.map((k) => [k, values[k].trim()])));
}

function newestMtime(path) {
  if (!existsSync(path)) return 0;
  const st = statSync(path);
  if (!st.isDirectory()) return st.mtimeMs;
  let newest = 0;
  for (const entry of readdirSync(path)) {
    if (entry === 'node_modules' || entry === 'dist') continue;
    newest = Math.max(newest, newestMtime(join(path, entry)));
  }
  return newest;
}

const BUILD = {
  site: {
    outputs: ['packages/core/dist/config.js', 'server/dist/index.js', 'web/dist/index.html'],
    sources: ['packages/core/src', 'packages/tokens/src', 'server/src', 'web/src', 'web/public', 'web/index.html', 'web/vite.config.ts', 'package-lock.json'],
  },
  bot: { outputs: ['packages/core/dist/config.js', 'bot/dist/index.js'], sources: ['packages/core/src', 'bot/src', 'package-lock.json'] },
};

function needsBuild(name) {
  partOf(name);
  const outputs = BUILD[name].outputs.map((p) => join(ROOT, p));
  const missing = outputs.find((p) => !existsSync(p));
  if (missing) {
    console.log(`hali yig‘ilmagan: ${relative(ROOT, missing).replaceAll('\\', '/')} yo‘q`);
    return 0;
  }
  const builtAt = Math.min(...outputs.map((p) => statSync(p).mtimeMs));
  const changed = BUILD[name].sources.find((p) => newestMtime(join(ROOT, p)) > builtAt);
  if (changed) {
    console.log(`kod o‘zgargan: ${changed}`);
    return 0;
  }
  return 1;
}

/** Is OUR program answering on this port? The website: /api/health {ok, db}; the bots: /health {ok, mode, bots}. */
async function ours(name, p) {
  if (name === 'site') {
    const body = await getJson(`http://127.0.0.1:${p}/api/health`);
    return Boolean(body && typeof body === 'object' && 'ok' in body && 'db' in body);
  }
  const body = await getJson(`http://127.0.0.1:${p}/health`);
  return Boolean(body && typeof body === 'object' && 'mode' in body && Array.isArray(body.bots));
}

async function checkPort(name, p, host) {
  partOf(name);
  if (await ours(name, p)) return 10;
  return (await portFree(p, host)) ? 0 : 11;
}

async function openWhenReady(p) {
  const until = Date.now() + 120_000;
  while (Date.now() < until) {
    if (await ours('site', p)) {
      openBrowser(`http://localhost:${p}`);
      return 0;
    }
    await new Promise((r) => setTimeout(r, 700));
  }
  return 1;
}

/** The address a phone on the same Wi-Fi reaches this computer at (virtual adapters skipped). */
function setHost(file, host) {
  if (!['0.0.0.0', '127.0.0.1'].includes(host)) throw new InputError('HOST faqat 0.0.0.0 yoki 127.0.0.1');
  writeAtomically(file, setLine(readText(file), 'HOST', host));
  console.log(`${show(file)}: HOST=${host}`);
}

function apiUrl(raw) {
  const url = raw.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+$/.test(url)) throw new InputError(`Sayt manzili noto‘g‘ri: «${url}» (namuna: http://192.168.1.5:4000)`);
  return url;
}

async function writeMobileEnv() {
  const url = apiUrl(await stdinText());
  const file = join(ROOT, 'mobile', '.env');
  const template = join(ROOT, 'mobile', '.env.example');
  const text = existsSync(file) ? readText(file) : existsSync(template) ? readText(template) : '';
  writeAtomically(file, setLine(text, 'EXPO_PUBLIC_API_URL', url));
  console.log(`${show(file)}: EXPO_PUBLIC_API_URL=${url}`);
}

// ---------------------------------------------------------------- ./kalit.sh

const AI_PROVIDER_NAMES = Object.keys(AI_KEY_VARS);
function aiProvider(name) {
  if (!AI_PROVIDER_NAMES.includes(name)) throw new InputError(`noma’lum xizmat: «${name}» (${AI_PROVIDER_NAMES.join(', ')})`);
  return name;
}

/** Which files of the project the change touched, and the differences left between the files (names only). */
function reportWrite(planned, backup, changedVars) {
  if (backup) console.log(`  Oldingi nusxa: ${relative(ROOT, backup).replaceAll('\\', '/')}/`);
  for (const c of envConflicts(planned.after, ROOT)) if (changedVars.includes(c.key)) console.log(`  ! ${conflictText(c)}`);
}

/** Files where `name` now has `value` and did not before. */
const filesWith = (texts, after, name, value) => Object.keys(after).filter((rel) => after[rel] !== null && after[rel] !== texts[rel] && parseEnv(after[rel])[name] === value);

async function setAiKey(provider) {
  const key = (await stdinText()).trim();
  const problem = keyProblem(provider, key);
  if (problem) throw new InputError(problem);
  const texts = readEnvTexts(ROOT);
  const planned = planSecrets(texts, [aiKeyEntry(provider, key)], AI_KEY_FILES);
  const name = AI_KEY_VARS[provider][0];
  if (planned.plan.length === 0) {
    console.log(`${name} (${maskKey(key)}) allaqachon shu qiymatda — o‘zgarish yo‘q`);
    return 0;
  }
  const backup = applyPlan(ROOT, planned);
  console.log(`✓ ${name} = ${maskKey(key)} → ${filesWith(texts, planned.after, name, key).join(', ')}`);
  reportWrite(planned, backup, AI_KEY_VARS[provider]);
  return 0;
}

/** The tokens the bots will use: each from their own file first, then the root .env (as the bots read them). */
function effectiveTokens(after) {
  const read = ['bot/.env', '.env'].map((rel) => (after[rel] ? parseEnv(after[rel]) : {}));
  const pick = (keys) => keys.map((k) => read.map((r) => (r[k] ?? '').trim()).find(Boolean)).find(Boolean);
  return [pick(SHARED_TOKEN_KEYS), ...Object.values(TOKEN_KEYS).map((k) => pick([k]))].filter(Boolean);
}

async function writeTokens(given = null) {
  const v = given ?? (await stdinValues());
  const entries = [];
  for (const key of [SHARED_TOKEN_KEYS[0], ...Object.values(TOKEN_KEYS)]) {
    const given = (v[key] ?? '').trim();
    if (!given) continue;
    if (given !== '-' && !TOKEN_RE.test(given)) throw new InputError(`${key}: bu Telegram tokeniga o‘xshamaydi (namuna: 123456789:AAH…)`);
    entries.push({ vars: key === SHARED_TOKEN_KEYS[0] ? SHARED_TOKEN_KEYS : [key], value: given === '-' ? '' : given });
  }
  if (entries.length === 0) {
    console.log('Tokenlar o‘zgarmadi');
    return 0;
  }
  const texts = readEnvTexts(ROOT);
  const planned = planSecrets(texts, entries, ['bot/.env']);
  const tokens = effectiveTokens(planned.after);
  if (tokens.length === 0) throw new InputError('Kamida bitta bot tokeni kerak');
  // The same token twice would make the program's own bots take turns with Telegram (409 Conflict).
  if (new Set(tokens).size !== tokens.length)
    throw new InputError('Bitta token ikki joyga yozilgan: bitta bot hamma rollar uchun — umumiy tokenning o‘zi yetadi; rol uchun faqat boshqa botning tokeni');
  if (planned.plan.length === 0) {
    console.log('Tokenlar allaqachon shu qiymatlarda — o‘zgarish yo‘q');
    return 0;
  }
  const backup = applyPlan(ROOT, planned);
  for (const e of entries) {
    const files = filesWith(texts, planned.after, e.vars[0], e.value);
    if (files.length) console.log(e.value ? `✓ ${e.vars[0]} = ${maskToken(e.value)} → ${files.join(', ')}` : `— ${e.vars[0]} o‘chirildi (${files.join(', ')})`);
  }
  reportWrite(
    planned,
    backup,
    entries.flatMap((e) => e.vars),
  );
  return 0;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case 'write-env':
      if (args[0] === 'bot') await writeBotEnv();
      else if (args[0] === 'site') await writeSiteEnv();
      else throw new InputError('write-env site | bot');
      return 0;
    case 'env-file': {
      const file = envFile(args[0]);
      if (file) console.log(relative(ROOT, file).replaceAll('\\', '/'));
      return 0;
    }
    case 'db-missing': {
      // Exit 0 when the program would have no real database address: none written, or still the sample
      // «USER:PASSWORD» copied from .env.example (prints nothing). npm run dev needs none; the launchers do.
      const own = partOf(args[0]).env;
      const url =
        process.env.DATABASE_URL ||
        [own, ROOT_ENV]
          .filter((f) => existsSync(f))
          .map((f) => parseEnv(readText(f)).DATABASE_URL)
          .find(Boolean) ||
        '';
      return !url.trim() || url.includes('//USER:PASSWORD@') ? 0 : 1;
    }
    case 'defaults': {
      // Questions of the setup wizard start from the current settings (never the password).
      const s = settings('site');
      const d = { DB_USER: 'postgres', DB_HOST: 'localhost', DB_PORT: '5432', DB_NAME: 'maktab28', PORT: s.PORT || '4000' };
      if (s.DATABASE_URL && !s.DATABASE_URL.includes('//USER:PASSWORD@')) {
        try {
          const u = new URL(s.DATABASE_URL);
          d.DB_USER = decodeURIComponent(u.username) || d.DB_USER;
          d.DB_HOST = u.hostname || d.DB_HOST;
          d.DB_PORT = u.port || d.DB_PORT;
          d.DB_NAME = decodeURIComponent(u.pathname.slice(1)) || d.DB_NAME;
        } catch {
          // Unreadable DATABASE_URL: the wizard offers the standard values.
        }
      }
      for (const [k, v] of Object.entries(d)) console.log(`${k}=${v}`);
      return 0;
    }
    case 'get': {
      const [name, key, fallback = ''] = args;
      partOf(name);
      console.log(process.env[key] ?? settings(name)[key] ?? fallback);
      return 0;
    }
    case 'tokens': {
      const s = settings('bot');
      const has = (key) => Boolean((process.env[key] ?? s[key] ?? '').trim());
      const roles = Object.entries(TOKEN_KEYS)
        .filter(([, key]) => has(key))
        .map(([role]) => role);
      console.log([...(SHARED_TOKEN_KEYS.some(has) ? ['all'] : []), ...roles].join(' '));
      return 0;
    }
    case 'find-site': {
      const file = findSite(args[0]);
      if (file) console.log(file);
      return file ? 0 : 1;
    }
    case 'site-info': {
      const file = findSite(args[0]);
      if (!file) return 1;
      const s = parseEnv(readText(file));
      console.log(`ENV=${file}\nPORT=${s.PORT || '4000'}\nHOST=${s.HOST || '0.0.0.0'}`);
      return 0;
    }
    case 'check-token':
      return checkToken();
    case 'needs-build':
      return needsBuild(args[0]);
    case 'port':
      return checkPort(args[0], port(args[1], 'Port'), args[2] || '0.0.0.0');
    case 'free':
      return (await portFree(port(args[0], 'Port'), args[1] || '0.0.0.0')) ? 0 : 11;
    case 'open-when-ready':
      return openWhenReady(port(args[0], 'Port'));
    case 'lan-ip': {
      const ip = lanIp();
      if (ip) console.log(ip);
      return ip ? 0 : 1;
    }
    case 'set-host':
      setHost(args[0], args[1]);
      return 0;
    case 'mobile-env':
      await writeMobileEnv();
      return 0;
    case 'health': {
      const body = await getJson(`${apiUrl(await stdinText())}/api/health`);
      return body && typeof body === 'object' && 'db' in body ? 0 : 1;
    }
    case 'qr':
      return printQr(args[0] ?? '');
    case 'ai-keys': {
      const texts = readEnvTexts(ROOT);
      const lines = AI_PROVIDER_NAMES.map((p) => {
        for (const rel of ['server/.env', '.env', 'bot/.env']) {
          const values = texts[rel] ? parseEnv(texts[rel]) : {};
          const key = AI_KEY_VARS[p].map((n) => (values[n] ?? '').trim()).find(Boolean);
          if (key) return `${AI_LABEL[p]} ${maskKey(key)} (${rel})`;
        }
        return `${AI_LABEL[p]} yo‘q`;
      });
      console.log(lines.join(' · '));
      return 0;
    }
    case 'check-ai-key': {
      const provider = aiProvider(args[0]);
      const key = (await stdinText()).trim();
      const problem = keyProblem(provider, key);
      if (problem) {
        console.log(problem);
        return 3;
      }
      const s = settings('site');
      const result = await checkAiKey(provider, key, {
        base: process.env[AI_BASE_VAR[provider]] ?? s[AI_BASE_VAR[provider]] ?? '',
        model: process.env[AI_MODEL_VAR[provider]] || s[AI_MODEL_VAR[provider]] || AI_DEFAULT_MODELS[provider],
      });
      console.log(result.text);
      return result.code;
    }
    case 'set-ai-key':
      return setAiKey(aiProvider(args[0]));
    case 'write-tokens':
      return writeTokens();
    case 'import-tokens':
      return importTokens(args[0]);
    default:
      console.error('Foydalanish: node scripts/launcher.mjs <buyruq> — ro‘yxat fayl boshida');
      return 2;
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = err instanceof InputError ? 3 : 1;
  },
);
