/**
 * Shared by the development and launch scripts (scripts/dev.mjs, scripts/launcher.mjs, scripts/env-merge.mjs,
 * scripts/doctor.ts): the project root, .env files read and written the way the programs read them,
 * free ports, the browser, small HTTP checks. Plain Node.js (no dependencies), the same on Windows,
 * Linux and macOS.
 */
import { spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { freemem, networkInterfaces, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const GB = 1024 ** 3;
/** Free memory below which `npm run dev` (PostgreSQL, API, website and bot together) may run out of it. */
export const LOW_FREE_MEMORY_GB = 1.5;

/**
 * What on this computer makes «out of memory» (or a stuck database) likely: little free RAM, a 32-bit
 * Node.js, the project inside OneDrive (it syncs node_modules and the database files while they change).
 */
export function computerHealth() {
  const totalGb = totalmem() / GB;
  const freeGb = freemem() / GB;
  const oneDrive = /[\\/]OneDrive(?: - [^\\/]+)?[\\/]/i.test(ROOT);
  const notes = [];
  if (process.arch === 'ia32') notes.push('Node.js 32-bit: bitta dastur ~2 GB dan ortiq xotira ololmaydi — https://nodejs.org dan 64-bit (x64) LTS o‘rnating');
  if (freeGb < LOW_FREE_MEMORY_GB) notes.push(`bo‘sh xotira kam: ${freeGb.toFixed(1)} GB (jami ${totalGb.toFixed(1)} GB) — brauzer tablari va og‘ir dasturlarni yoping, keyin qayta ishga tushiring`);
  if (oneDrive)
    notes.push(
      'loyiha OneDrive papkasida: OneDrive node_modules va data/postgres (baza) fayllarini o‘zgarib turgan paytda sinxronlaydi — xotira va diskni band qiladi, fayllarni qulflaydi. To‘xtatib, loyihani OneDrive’dan tashqariga ko‘chiring (masalan C:\\28-maktab)',
    );
  return { totalGb, freeGb, oneDrive, notes };
}

/** Text of a .env file without a UTF-8 byte-order mark and with LF line endings (Windows editors). */
export const readText = (path) => readFileSync(path, 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');

export const readEnvFile = (path) => parseEnv(readText(path));

/**
 * The settings a program reads when started from its own folder: its own .env — server/.env
 * (website) or bot/.env (bots) — and the project root's .env for whatever its own file does not set
 * (the same order as packages/core/src/lib/env-files.ts). `fileOf(key)` tells where a value came from.
 */
export function programEnv(folder) {
  const files = [join(ROOT, folder, '.env'), join(ROOT, '.env')].filter((file) => existsSync(file));
  const values = {};
  const origin = {};
  for (const file of files) {
    for (const [key, value] of Object.entries(readEnvFile(file))) {
      if (values[key] === undefined) {
        values[key] = value;
        origin[key] = file;
      }
    }
  }
  return { file: files[0] ?? null, files, values, fileOf: (key) => origin[key] ?? null };
}

export function portFree(port, host = '0.0.0.0') {
  return new Promise((done) => {
    const srv = createServer();
    // No such address on this computer (IPv6 switched off): nothing else can listen there either.
    srv.once('error', (err) => done(err.code === 'EADDRNOTAVAIL' || err.code === 'EAFNOSUPPORT'));
    srv.listen({ port, host, exclusive: true }, () => srv.close(() => done(true)));
  });
}

/** Is this UDP port free (the live-video server's media port)? */
export function udpPortFree(port, host = '0.0.0.0') {
  return new Promise((done) => {
    const socket = createSocket('udp4');
    socket.once('error', () => {
      socket.close();
      done(false);
    });
    socket.bind({ port, address: host, exclusive: true }, () => socket.close(() => done(true)));
  });
}

/** The first free UDP port from `start` on. */
export async function freeUdpPort(start, host = '0.0.0.0', avoid = []) {
  for (let port = start; port < start + 200; port++) {
    if (!avoid.includes(port) && (await udpPortFree(port, host))) return port;
  }
  throw new Error(`${start}–${start + 199} oralig‘ida bo‘sh UDP port topilmadi`);
}

/**
 * The first free port from `start` on: on `host` and, for all addresses, on 127.0.0.1 and ::1 too —
 * a program on ::1 (another Vite on Windows) would get http://localhost:PORT before ours.
 */
export async function freePort(start, host = '0.0.0.0', avoid = []) {
  const hosts = host === '127.0.0.1' ? [host] : [host, '127.0.0.1', '::1'];
  for (let port = start; port < start + 200; port++) {
    if (avoid.includes(port)) continue;
    let free = true;
    for (const h of hosts) if (free) free = await portFree(port, h);
    if (free) return port;
  }
  throw new Error(`${start}–${start + 199} oralig‘ida bo‘sh port topilmadi`);
}

/** JSON of a GET request, or null (no answer, not JSON, timeout). */
export async function getJson(url, timeoutMs = 1500) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return await res.json().catch(() => null);
  } catch {
    return null;
  }
}

/** HTTP status of a GET request, or 0. */
export async function getStatus(url, timeoutMs = 1500) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    await res.body?.cancel();
    return res.status;
  } catch {
    return 0;
  }
}

export function openBrowser(url) {
  // Windows: the default browser through the URL protocol handler (no cmd.exe quoting involved).
  const [cmd, args] = process.platform === 'win32' ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true });
    child.on('error', () => undefined);
    child.unref();
  } catch {
    // No browser opener (a server without a desktop): the address is printed anyway.
  }
}

export const BOT_VARS = [
  'TELEGRAM_BOT_TOKEN',
  'BOT_TOKEN',
  'TELEGRAM_TOKEN',
  'TELEGRAM_USER_BOT_TOKEN',
  'BOT_ADMIN_TOKEN',
  'BOT_TEACHER_TOKEN',
  'BOT_STUDENT_TOKEN',
  'BOT_PARENT_TOKEN',
  // @super_adminuz_bot — Premium and the Super Admin panel (with the chat it answers in).
  'TELEGRAM_ADMIN_BOT_TOKEN',
];
/** Bot settings that are not secrets but travel with the tokens to the bot process. */
export const BOT_SETTING_VARS = ['TELEGRAM_ADMIN_CHAT_ID'];
export const AI_KEY_VARS = {
  anthropic: ['ANTHROPIC_API_KEY', 'CLAUDE_API_KEY'],
  openai: ['OPENAI_API_KEY', 'CHATGPT_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_AI_API_KEY', 'GOOGLE_GENAI_API_KEY'],
  groq: ['GROQ_API_KEY'],
};
export const AI_VARS = [
  ...Object.values(AI_KEY_VARS).flat(),
  'AI_API_KEY',
  'AI_PROVIDER',
  'AI_FALLBACK',
  'AI_MODEL',
  'ANTHROPIC_MODEL',
  'OPENAI_MODEL',
  'GEMINI_MODEL',
  'GROQ_MODEL',
  'GEMINI_FALLBACK_MODEL',
];
/** The director (chief administrator) account the website sets up from its settings. */
export const DIRECTOR_VARS = ['DIRECTOR_LOGIN', 'DIRECTOR_PASSWORD', 'DIRECTOR_NAME', 'ADMIN_BOOTSTRAP_PASSWORD', 'ADMIN_BOOTSTRAP_LOGIN'];
/** The platform owner (SUPER_ADMIN) account, applied by the website like the director. */
export const OWNER_VARS = ['SUPER_ADMIN_LOGIN', 'SUPER_ADMIN_PASSWORD', 'SUPER_ADMIN_NAME'];
/** SMS codes for account verification (Eskiz.uz). */
export const SMS_VARS = ['ESKIZ_EMAIL', 'ESKIZ_PASSWORD', 'ESKIZ_FROM', 'ESKIZ_BASE_URL', 'SMS_CODE_TEXT'];
/** Settings only the website uses (besides the AI keys), wherever they were written. */
export const SITE_VARS = [...DIRECTOR_VARS, ...OWNER_VARS, ...SMS_VARS];
/** Passwords and keys shown nowhere, not even partly. */
/** The examples shipped with the code; they are documentation, never read as settings. */
export const EXAMPLE_ENV_FILES = ['.env.example', 'server/.env.example', 'bot/.env.example'];
/** Setting names whose value is a secret (the same rule as the examples test in env-docs.test.ts). */
export const SECRET_NAME = /(_KEY|_TOKEN|PASSWORD|SECRET)$/;

export const FULLY_SECRET_VARS = ['DIRECTOR_PASSWORD', 'ADMIN_BOOTSTRAP_PASSWORD', 'ESKIZ_PASSWORD'];

/**
 * Bot tokens belong in bot/.env and AI keys in server/.env (or both in the root .env). People also
 * write them into the other program's file, or Notepad saves «.env.txt»: npm run dev finds them
 * anyway, hands each value only to the program that needs it (tokens → bots, keys → website) and
 * says where it should go.
 */
export function collectSecrets() {
  const read = (rel) => {
    const file = join(ROOT, rel);
    try {
      return existsSync(file) ? { rel, values: readEnvFile(file) } : null;
    } catch {
      return null;
    }
  };
  const files = {
    bot: [read('bot/.env'), read('bot/.env.txt')],
    server: [read('server/.env'), read('server/.env.txt')],
    root: [read('.env'), read('.env.txt')],
  };
  const notes = [];
  for (const f of Object.values(files).flat()) {
    if (f?.rel.endsWith('.txt')) notes.push(`${f.rel}: fayl nomi «.env.txt» bo‘lib qolgan (Notepad) — o‘qidim, lekin nomini «.env» qiling`);
  }
  // The examples travel with the code (ZIP, GitHub): a key or token written there is published with
  // it — and no program reads it from there. Names only, never the values.
  for (const rel of EXAMPLE_ENV_FILES) {
    const example = read(rel);
    const filled = example ? Object.entries(example.values).filter(([k, v]) => SECRET_NAME.test(k) && v?.trim()) : [];
    if (filled.length) {
      notes.push(
        `${rel}: ${filled.map(([k]) => k).join(', ')} yozilgan — bu namuna fayl, kod bilan birga GitHub’ga va ZIP’ga chiqadi, dasturlar uni o‘qimaydi. Qiymatlarni .env ga ko‘chiring (./kalit.sh), namunada bo‘sh qoldiring va o‘sha kalitlarni yangilang — eskilari oshkor bo‘lgan bo‘lishi mumkin`,
      );
    }
  }
  const pick = (vars, order) => {
    const values = {};
    const from = {};
    for (const f of order) {
      if (!f) continue;
      for (const v of vars) {
        const value = f.values[v]?.trim();
        if (value && values[v] === undefined && !process.env[v]?.trim()) {
          values[v] = value;
          from[v] = f.rel;
        }
      }
    }
    return { values, from };
  };
  const bot = pick([...BOT_VARS, ...BOT_SETTING_VARS], [...files.bot, ...files.root, ...files.server]);
  const ai = pick(AI_VARS, [...files.server, ...files.root, ...files.bot]);
  const site = pick(SITE_VARS, [...files.server, ...files.root, ...files.bot]);
  for (const [v, rel] of Object.entries(bot.from)) if (rel.startsWith('server/')) notes.push(`${v} ${rel} da yozilgan — bot tokenining joyi bot/.env (hozircha botga o‘zim uzatdim)`);
  for (const [v, rel] of Object.entries(ai.from)) if (rel.startsWith('bot/')) notes.push(`${v} ${rel} da yozilgan — AI kalitining joyi server/.env (hozircha saytga o‘zim uzatdim)`);
  for (const [v, rel] of Object.entries(site.from)) {
    if (!rel.startsWith('bot/')) continue;
    const what = DIRECTOR_VARS.includes(v) ? 'direktor sozlamasining' : 'sayt sozlamasining';
    notes.push(`${v} ${rel} da yozilgan — ${what} joyi server/.env (hozircha saytga o‘zim uzatdim)`);
  }
  const only = (obj, vars) => Object.fromEntries(Object.entries(obj).filter(([k]) => vars.includes(k)));
  const present = Object.values(files)
    .flat()
    .filter(Boolean)
    .map((f) => f.rel);
  return {
    botEnv: bot.values,
    aiEnv: ai.values,
    siteEnv: site.values,
    directorEnv: only(site.values, DIRECTOR_VARS),
    smsEnv: only(site.values, SMS_VARS),
    botFrom: bot.from,
    aiFrom: ai.from,
    siteFrom: site.from,
    directorFrom: only(site.from, DIRECTOR_VARS),
    files: present,
    notes,
  };
}

// ---------------------------------------------------------------- the phone (./ilova.sh, npm run hammasi)

/** Virtual network adapters (their address is not in the Wi-Fi a phone is in): by connection name… */
const VIRTUAL_NAME = /vethernet|virtualbox|vmware|vmnet|hyper-v|wsl|docker|vbox|tailscale|zerotier|hamachi|radmin|openvpn|wireguard|tap-windows|npcap|bluetooth|^br-|^veth|^lo/i;
/**
 * …and by hardware address, because Windows often names them just «Ethernet 2»: VirtualBox (0A-00-27, 08-00-27),
 * VMware (00-50-56, 00-0C-29, 00-05-69, 00-1C-14), Hyper-V (00-15-5D), Docker (02-42).
 */
const VIRTUAL_MAC = /^(0a:00:27|08:00:27|00:50:56|00:0c:29|00:05:69|00:1c:14|00:15:5d|02:42)/i;
/** Default networks of virtual adapters (VirtualBox host-only, docker-machine): kept, but tried last. */
const VIRTUAL_NET = /^192\.168\.(56|99)\./;
/** Wi-Fi first (English, Russian and Uzbek Windows names). */
const WIRELESS = /wi-?fi|wlan|wireless|беспровод|simsiz/i;

/**
 * This computer's addresses in the local network, best first (the phone connects to the first; the others are
 * shown in case it is not the Wi-Fi one). Pure: takes os.networkInterfaces()-shaped data (tests pass their own).
 */
export function pickLanIps(interfaces) {
  const privateRank = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  const found = [];
  for (const [name, addrs] of Object.entries(interfaces ?? {})) {
    if (VIRTUAL_NAME.test(name)) continue;
    for (const a of addrs ?? []) {
      if (!(a.family === 'IPv4' || a.family === 4) || a.internal || a.address.startsWith('169.254.')) continue;
      if (VIRTUAL_MAC.test(a.mac ?? '')) continue;
      // A host-only adapter is the «router» of its own network (x.x.x.1); a computer in a Wi-Fi rarely is.
      const score = (WIRELESS.test(name) ? 0 : 10) + privateRank(a.address) + (a.address.endsWith('.1') ? 5 : 0) + (VIRTUAL_NET.test(a.address) ? 50 : 0);
      found.push({ address: a.address, score });
    }
  }
  return [...new Set(found.sort((x, y) => x.score - y.score).map((x) => x.address))];
}

/** All local-network addresses of this computer, best first. */
export function lanIps() {
  return pickLanIps(networkInterfaces());
}

/** This computer's address in the local network (the phone connects to it); virtual adapters are skipped. */
export function lanIp() {
  return lanIps()[0] ?? null;
}

/**
 * A QR code drawn with half blocks in explicit black and white (readable on dark and light terminals).
 * The encoder (toqr) is the one Expo's own command line uses; without it the URL is shown instead.
 */
export async function printQr(text) {
  let toQR;
  try {
    ({ toQR } = await import(pathToFileURL(join(ROOT, 'mobile', 'node_modules', 'toqr', 'dist', 'toqr.mjs')).href));
  } catch {
    return 1;
  }
  const modules = toQR(text);
  const n = Math.round(Math.sqrt(modules.length));
  const quiet = 2;
  const dark = (x, y) => x >= 0 && y >= 0 && x < n && y < n && modules[y * n + x] === 1;
  const lines = [];
  for (let y = -quiet; y < n + quiet; y += 2) {
    let line = '';
    for (let x = -quiet; x < n + quiet; x++) line += `\x1b[${dark(x, y) ? 30 : 97};${dark(x, y + 1) ? 40 : 107}m▀`;
    lines.push(`  ${line}\x1b[0m`);
  }
  console.log(lines.join('\n'));
  return 0;
}

// ---------------------------------------------------------------- writing .env files

/** Sets KEY=value in .env text: replaces the existing line (also "export KEY=…") or appends one. `value` is written as given. */
export function setLine(text, key, value) {
  // Every occurrence: with a key written twice the parser keeps the last one.
  const re = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${key}[ \\t]*=.*$`, 'gm');
  const line = `${key}=${value}`;
  if (re.test(text)) return text.replace(re, () => line);
  // A commented example («# KEY=…») is filled in where it stands, under its explanation.
  const example = new RegExp(`^[ \\t]*#[ \\t]*${key}[ \\t]*=.*$`, 'm');
  if (example.test(text)) return text.replace(example, () => line);
  return `${text.replace(/\n*$/, '\n')}${line}\n`;
}

/** Whether an active line of `key` opens a quoted value that does not close on the same line. */
export function spansLines(text, key) {
  const re = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${key}[ \\t]*=[ \\t]*(["'\`])(.*)$`, 'gm');
  for (const m of text.matchAll(re)) if (!m[2].includes(m[1])) return true;
  return false;
}

/**
 * A value as it must be written after «KEY=» for node's .env parser to read exactly it back: as it is
 * when that is safe, otherwise quoted («#» starts a comment, spaces at the ends are dropped, "\n" in
 * double quotes is a line break). null when no quoting keeps it intact.
 */
export function quoteEnv(value) {
  if (/^[^\s#"'`\\]*$/.test(value)) return value;
  if (!/['\n]/.test(value)) return `'${value}'`;
  if (!/[`\n]/.test(value)) return `\`${value}\``;
  // Double quotes also hold a value of several lines; only the two characters "\n" cannot be kept there.
  if (!value.includes('"') && !value.includes('\\n')) return `"${value}"`;
  return null;
}

/** Writes a settings file in one step (a half-written .env never exists) and readable by its owner only. */
export function writeAtomically(path, text) {
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, text, { mode: 0o600 });
  renameSync(tmp, path);
}

// ---------------------------------------------------------------- consistency of the .env files

/** The three settings files of the project, as the programs find them. */
export const ENV_FILES = ['.env', 'server/.env', 'bot/.env'];

/**
 * Settings only the website reads (server/src/config.ts) and only the bots read (bot/src/config.ts),
 * with the other names they accept for them; everything else (packages/core) both read.
 * packages/core/src/test/env-docs.test.ts keeps these lists in step with the programs.
 */
export const SITE_ONLY_VARS = [
  'HOST',
  'PORT',
  'SESSION_TTL_DAYS',
  'RATE_LIMIT_PER_MIN',
  'TRUST_PROXY',
  'LOG_LEVEL',
  'M28_SETUP_CODE',
  'VIDEO_MAX_MB',
  'VIDEO_STORAGE_GB',
  ...DIRECTOR_VARS,
  ...OWNER_VARS,
];
export const BOT_ONLY_VARS = [...BOT_VARS, ...BOT_SETTING_VARS, 'TELEGRAM_MODE', 'TELEGRAM_WEBHOOK_SECRET', 'TELEGRAM_WEBHOOK_BASE_URL', 'TELEGRAM_API_ROOT', 'BOT_HOST', 'BOT_PORT'];
/** Other names accepted for settings (packages/core/src/lib/env-files.ts, applyEnvAliases). */
export const ENV_ALIASES = [
  ...AI_KEY_VARS.anthropic.slice(1),
  ...AI_KEY_VARS.openai.slice(1),
  ...AI_KEY_VARS.gemini.slice(1),
  'AI_API_KEY',
  'AI_MODEL',
  'BOT_TOKEN',
  'TELEGRAM_TOKEN',
  'TELEGRAM_USER_BOT_TOKEN',
  'APP_BASE_URL',
  'WEBHOOK_SECRET',
  'ADMIN_BOOTSTRAP_PASSWORD',
  'ADMIN_BOOTSTRAP_LOGIN',
];

/** Settings the website and the bots share that must be the same for both — and what goes wrong otherwise. */
export const MUST_MATCH_VARS = {
  DATABASE_URL: 'bot va sayt boshqa-boshqa bazaga ulanadi (bot saytdagi hisoblarni ko‘rmaydi)',
  UPLOAD_DIR: 'botga yuborilgan fayllar saytda ko‘rinmaydi',
  PUBLIC_ORIGIN: 'botdagi havolalar boshqa manzilga olib boradi',
  TZ_SCHOOL: 'bot va sayt vaqtni boshqa-boshqa mintaqada hisoblaydi (dars va eslatma vaqtlari)',
  TEMP_PASSWORD_DAYS: 'botda va saytda yaratilgan vaqtinchalik parollar muddati har xil',
};

/** The project's .env texts ({ '.env': text|null, … }), without a byte-order mark and with LF line endings. */
export function readEnvTexts(root = ROOT) {
  return Object.fromEntries(
    ENV_FILES.map((rel) => {
      const file = join(root, rel);
      try {
        return [rel, existsSync(file) ? readText(file) : null];
      } catch {
        return [rel, null];
      }
    }),
  );
}

/** Two spellings of the same value count as the same (localhost = 127.0.0.1, a trailing «/», a relative folder). */
function sameValue(key, a, b, root) {
  const norm = (v) => {
    const value = v.trim();
    if (key === 'UPLOAD_DIR') return resolve(root, value);
    if (key === 'PUBLIC_ORIGIN') return value.replace(/\/+$/, '').toLowerCase();
    if (key === 'DATABASE_URL') {
      try {
        const u = new URL(value);
        const host = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) ? 'localhost' : u.hostname.toLowerCase();
        return `${decodeURIComponent(u.username)}\n${decodeURIComponent(u.password)}\n${host}\n${u.port || '5432'}\n${decodeURIComponent(u.pathname)}\n${u.search}`;
      } catch {
        return value;
      }
    }
    return value;
  };
  return norm(a) === norm(b);
}

/**
 * Settings written with different values in more than one .env file. Names and file names only — never
 * a value. For each: which file the website (`site`) and the bots (`bot`) take it from (each program reads
 * its own file first, then the root .env), the files nobody takes it from (`unused`), and `split` with
 * the reason when the website and the bots end up with different values of a setting they must share.
 * `root`: the project folder (which programs it has, where relative folders point).
 */
export function envConflicts(texts = readEnvTexts(), root = ROOT) {
  const parsed = Object.fromEntries(Object.entries(texts).map(([rel, text]) => [rel, text === null ? null : parseEnv(text)]));
  const written = (rel, key) => {
    const v = parsed[rel]?.[key];
    return typeof v === 'string' && v.trim() !== '' ? v : undefined;
  };
  const programs = [
    ['site', 'server/.env', existsSync(join(root, 'server', 'package.json'))],
    ['bot', 'bot/.env', existsSync(join(root, 'bot', 'package.json'))],
  ];
  const keys = new Set(Object.values(parsed).flatMap((values) => (values ? Object.keys(values) : [])));
  const found = [];
  for (const key of [...keys].sort()) {
    const files = ENV_FILES.filter((rel) => written(rel, key) !== undefined);
    if (files.length < 2) continue;
    const first = written(files[0], key);
    if (files.every((rel) => sameValue(key, written(rel, key), first, root))) continue;
    const uses = {};
    for (const [name, own, present] of programs) {
      const reads = name === 'site' ? !BOT_ONLY_VARS.includes(key) : !SITE_ONLY_VARS.includes(key);
      if (!present || !reads) continue;
      const from = written(own, key) !== undefined ? own : written('.env', key) !== undefined ? '.env' : null;
      if (from) uses[name] = from;
    }
    const used = new Set(Object.values(uses));
    const split = key in MUST_MATCH_VARS && uses.site && uses.bot && !sameValue(key, written(uses.site, key), written(uses.bot, key), root) ? MUST_MATCH_VARS[key] : null;
    found.push({ key, files, site: uses.site ?? null, bot: uses.bot ?? null, unused: files.filter((rel) => !used.has(rel)), split });
  }
  return found;
}

/** One line about a difference found by envConflicts (names and files only). */
export function conflictText(c) {
  const uses = [c.site ? `sayt ${c.site} dagisini` : null, c.bot ? `bot ${c.bot} dagisini` : null].filter(Boolean).join(', ');
  if (c.split) return `${c.key}: ${uses} ishlatadi va ular har xil — ${c.split}. Ikkala faylga bir xil qiymat yozing`;
  return `${c.key}: ${c.files.join(' va ')} da har xil qiymat — ${uses ? `${uses} ishlatadi` : 'dasturlar o‘qimaydi'}${c.unused.length ? `; ${c.unused.join(', ')} dagisi ishlatilmaydi` : ''}`;
}

/** Names in the .env files that no program reads (a typo such as ANTROPIC_API_KEY), per file. `known`: the documented names. */
export function unknownEnvKeys(known, texts = readEnvTexts()) {
  const accepted = new Set([...known, ...ENV_ALIASES]);
  const found = {};
  for (const [rel, text] of Object.entries(texts)) {
    if (text === null) continue;
    const names = Object.keys(parseEnv(text)).filter((key) => !accepted.has(key));
    if (names.length) found[rel] = names;
  }
  return found;
}

/** Every setting name the .env.example files document (they document every name the programs read). */
export function documentedEnvKeys() {
  const names = new Set();
  for (const rel of ['.env.example', 'server/.env.example', 'bot/.env.example']) {
    const file = join(ROOT, rel);
    if (!existsSync(file)) continue;
    for (const m of readText(file).matchAll(/^\s*#?\s*([A-Z][A-Z0-9_]*)=/gm)) names.add(m[1]);
  }
  return names;
}
