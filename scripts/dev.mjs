/**
 * npm run dev — the whole 28-MAKTAB system for development, with one command, on Windows (Git Bash,
 * PowerShell, cmd), Linux and macOS:
 *
 *   1. database — the one in server/.env (or the root .env), or, when none is set, a private
 *      PostgreSQL inside the project (data/postgres; the binaries come with `npm install` from the
 *      embedded-postgres package, nothing else to install);
 *   2. tables — migrations (the database itself is created when missing);
 *   3. API — server/ (restarts on code changes) and the website — web/, React + Vite (instant reload);
 *   4. Telegram bots — bot/, when bot tokens are set in bot/.env or the root .env;
 *   5. live video — the live lessons' and parents' meetings' own media server (LiveKit, lib/livekit.mjs):
 *      downloaded once and checked, started with a fresh key, unless server/.env names one (LIVEKIT_URL);
 *   6. the browser — on the first-run page (/setup) while there is no administrator yet.
 *
 * Ctrl+C stops everything, the private PostgreSQL too; so does closing the window.
 *
 *   npm run dev                  everything
 *   npm run hammasi              everything AND the mobile app (Expo) for a phone on the same Wi-Fi:
 *                                the API opens to the local network, a QR code opens the app in Expo Go
 *   npm run telefon              everything, and the installed app (APK) on a phone in the same Wi-Fi uses
 *                                this computer as its server
 *   npm run dev -- --no-open     without opening the browser
 *   npm run dev -- --no-bot      without the Telegram bots
 *   npm run dev -- --no-live     without the live-video server (also: M28_LIVE=0)
 *   npm run dev -- --stop        stop an npm run dev whose window is gone (and the private PostgreSQL)
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import { appendFileSync, chmodSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Socket } from 'node:net';
import { dirname, join, relative } from 'node:path';
import { createInterface } from 'node:readline';
import {
  AI_KEY_VARS,
  BOT_VARS,
  collectSecrets,
  computerHealth,
  envConflicts,
  FULLY_SECRET_VARS,
  freePort,
  freeUdpPort,
  getJson,
  getStatus,
  lanIp,
  lanIps,
  openBrowser,
  portFree,
  printQr,
  programEnv,
  ROOT,
} from './lib/common.mjs';
import { ensureLivekit, LIVEKIT_VERSION, LivekitError, livekitApiWorks, livekitConfig, livekitLineFilter, newLivekitKeys } from './lib/livekit.mjs';

const args = new Set(process.argv.slice(2));
const OPEN = !args.has('--no-open');
const WITH_BOTS = !args.has('--no-bot');
const STOP = args.has('--stop');
/** npm run hammasi: also the mobile app (Expo), reachable from a phone on the same Wi-Fi. */
const WITH_APP = args.has('--ilova');
/**
 * npm run telefon: the installed app (APK) on a phone in the same Wi-Fi uses this computer as its server —
 * until the school has one (sign-in screen → «Server» → the address printed below).
 */
const FOR_PHONE = args.has('--telefon');
/** Live lessons and parents' meetings on this computer's own media server (off: --no-live or M28_LIVE=0). */
const WITH_LIVE = !args.has('--no-live') && !/^(0|off|false|no)$/i.test(process.env.M28_LIVE?.trim() ?? '');
const require = createRequire(join(ROOT, 'package.json'));

// ---------------------------------------------------------------- output

// Git Bash (mintty) shows colours although Node sees no terminal there.
const COLOR = !process.env.NO_COLOR && Boolean(process.stdout.isTTY || process.env.MSYSTEM || process.env.FORCE_COLOR);
const paint = (code, text) => (COLOR ? `\x1b[${code}m${text}\x1b[0m` : text);
const TAGS = { dev: ['dev ', 90], db: ['baza', 35], api: ['api ', 36], web: ['sayt', 32], bot: ['bot ', 33], app: ['ilova', 34], live: ['efir', 31] };

// The window can be closed while npm run dev runs: writing then fails (EIO, EPIPE). Stop everything
// cleanly instead of crashing halfway, which would leave the private PostgreSQL and data/dev.lock behind.
let outputGone = false;
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', () => {
    outputGone = true;
    void shutdown(0);
  });
}
function print(text) {
  if (outputGone) return;
  try {
    process.stdout.write(`${text}\n`);
  } catch {
    outputGone = true;
  }
}
function say(tag, line) {
  const [name, color] = TAGS[tag];
  print(`${paint(color, name)} ${paint(90, '│')} ${line}`);
}

/** A problem the user can fix: printed as is (no stack trace), exit code 1. */
class DevError extends Error {}

// ---------------------------------------------------------------- checks

// 22.12: Vite 8 and the PDF reader (PDF.js 6 in unpdf needs the global Iterator — none on Node 20).
function checkNode() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) {
    throw new DevError(`Node.js ${process.versions.node} juda eski: kamida 22.12 kerak (tavsiya — 22 yoki 24 LTS). Yangilang: https://nodejs.org`);
  }
}

/** The command-line entry of an installed package (from its package.json "bin"). */
function binOf(pkg, name = pkg) {
  let manifest;
  try {
    manifest = require.resolve(`${pkg}/package.json`);
  } catch {
    throw new DevError(`«${pkg}» o‘rnatilmagan. Avval loyiha papkasida: npm install`);
  }
  const { bin } = JSON.parse(readFileSync(manifest, 'utf8'));
  return join(dirname(manifest), typeof bin === 'string' ? bin : bin[name]);
}

// ---------------------------------------------------------------- one npm run dev at a time

const LOCK = join(ROOT, 'data', 'dev.lock');

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/**
 * Is `pid` an npm run dev, and not another program that later got the same process number?
 * 'yes', 'no', or 'unknown' when the system does not tell.
 */
function isDevProcess(pid) {
  if (!alive(pid)) return 'no';
  let cmdline;
  try {
    if (process.platform === 'linux') cmdline = readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ');
    else if (process.platform === 'win32') {
      const query = `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`;
      cmdline = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', query], { encoding: 'utf8', windowsHide: true, timeout: 20_000 }).stdout;
    } else cmdline = spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).stdout;
  } catch {
    return 'unknown';
  }
  if (!cmdline?.trim()) return 'unknown';
  return /scripts[\\/]dev\.mjs/.test(cmdline) ? 'yes' : 'no';
}

/** The process number written in data/dev.lock by another npm run dev (0: none). */
function lockHolder() {
  try {
    const pid = Number(readFileSync(LOCK, 'utf8').trim());
    return pid && pid !== process.pid ? pid : 0;
  } catch {
    return 0;
  }
}

function takeLock() {
  mkdirSync(dirname(LOCK), { recursive: true });
  const pid = lockHolder();
  if (pid && isDevProcess(pid) !== 'no') {
    throw new DevError(`npm run dev allaqachon ishlab turibdi (jarayon ${pid}) — o‘sha oynada Ctrl+C bosing.\n  Oyna yopilib ketgan bo‘lsa, eskisini to‘xtating: npm run dev -- --stop`);
  }
  writeFileSync(LOCK, String(process.pid));
}

function releaseLock() {
  try {
    if (Number(readFileSync(LOCK, 'utf8').trim()) === process.pid) rmSync(LOCK, { force: true });
  } catch {
    // Already gone.
  }
}

// ---------------------------------------------------------------- database

const PG_PACKAGES = {
  'win32-x64': '@embedded-postgres/windows-x64',
  'linux-x64': '@embedded-postgres/linux-x64',
  'linux-arm64': '@embedded-postgres/linux-arm64',
  'linux-arm': '@embedded-postgres/linux-arm',
  'linux-ia32': '@embedded-postgres/linux-ia32',
  'linux-ppc64': '@embedded-postgres/linux-ppc64',
  'darwin-arm64': '@embedded-postgres/darwin-arm64',
  'darwin-x64': '@embedded-postgres/darwin-x64',
};
/** Windows: a program could not start because a DLL is missing (STATUS_DLL_NOT_FOUND). */
const DLL_NOT_FOUND = 3221225781;

/**
 * Runs a PostgreSQL program and waits for it. `outputFile`: its output goes to that file instead of a
 * pipe — needed for `pg_ctl start`, because on Windows the server it leaves running (through cmd.exe)
 * inherits pg_ctl's output handles, and a pipe would keep this call waiting until the server stops.
 */
function run(cmd, cmdArgs, what, outputFile) {
  const fd = outputFile ? openSync(outputFile, 'w') : undefined;
  let r;
  try {
    r = spawnSync(cmd, cmdArgs, { encoding: 'utf8', windowsHide: true, ...(fd === undefined ? {} : { stdio: ['ignore', fd, fd] }) });
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  if (r.error) throw new DevError(`${what} ishga tushmadi: ${r.error.message}`);
  if (r.status === DLL_NOT_FOUND) {
    throw new DevError('Ichki PostgreSQL uchun «Microsoft Visual C++ Redistributable» kerak. O‘rnating (x64): https://aka.ms/vs/17/release/vc_redist.x64.exe — so‘ng npm run dev ni qayta bering.');
  }
  if (outputFile) {
    r.stdout = readFileSync(outputFile, 'utf8');
    r.stderr = '';
  }
  return r;
}

const tail = (file, lines = 12) => (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').slice(-lines).join('\n') : '');

const PG_DIR = join(ROOT, 'data', 'postgres');
const PG_PACKAGE = PG_PACKAGES[`${process.platform}-${process.arch}`];

/** initdb, pg_ctl and postgres for this computer (installed by npm install), or null. */
async function pgPrograms() {
  if (!PG_PACKAGE) return null;
  try {
    return await import(PG_PACKAGE);
  } catch {
    return null;
  }
}

/** PostgreSQL inside the project: data/postgres, password in data/dev-postgres.json, only on 127.0.0.1. */
async function embeddedDatabase() {
  if (!PG_PACKAGE) {
    throw new DevError(
      `Bu kompyuter (${process.platform}-${process.arch}) uchun ichki PostgreSQL yo‘q. PostgreSQL o‘rnating va server/.env da yozing:\n  DATABASE_URL=postgres://postgres:PAROL@localhost:5432/maktab28`,
    );
  }
  const bin = await pgPrograms();
  if (!bin) throw new DevError('Ichki PostgreSQL o‘rnatilmagan. Loyiha papkasida qaytadan: npm install');
  if (process.platform !== 'win32') {
    if (process.getuid?.() === 0) {
      throw new DevError('PostgreSQL root foydalanuvchisi nomidan ishlamaydi. npm run dev ni oddiy foydalanuvchi bilan bering yoki server/.env da o‘z bazangizni yozing (DATABASE_URL).');
    }
    for (const file of [bin.initdb, bin.pg_ctl, bin.postgres]) if (!(statSync(file).mode & 0o111)) chmodSync(file, 0o755);
  }

  const dir = PG_DIR;
  const metaFile = join(ROOT, 'data', 'dev-postgres.json');
  const saveMeta = (m) => writeFileSync(metaFile, `${JSON.stringify(m, null, 2)}\n`, { mode: 0o600 });
  let meta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, 'utf8')) : null;

  if (!existsSync(join(dir, 'PG_VERSION'))) {
    say('db', 'ichki PostgreSQL birinchi marta tayyorlanmoqda (data/postgres)...');
    mkdirSync(join(ROOT, 'data'), { recursive: true });
    meta = { password: randomBytes(24).toString('base64url'), port: null };
    const pwFile = join(ROOT, 'data', `.pg-password-${process.pid}`);
    writeFileSync(pwFile, `${meta.password}\n`, { mode: 0o600 });
    try {
      const r = run(
        bin.initdb,
        ['-D', dir, '-U', 'postgres', '--auth=scram-sha-256', `--pwfile=${pwFile}`, '--encoding=UTF8', '--locale=C', '--locale-provider=builtin', '--builtin-locale=C.UTF-8'],
        'initdb',
      );
      if (r.status !== 0) throw new DevError(`Ichki PostgreSQL tayyorlanmadi (initdb):\n${(r.stderr || r.stdout).trim()}`);
    } finally {
      rmSync(pwFile, { force: true });
    }
    appendFileSync(join(dir, 'postgresql.conf'), "\n# 28-MAKTAB npm run dev — port and addresses\ninclude_if_exists = 'm28-dev.conf'\n");
    saveMeta(meta);
  }
  if (!meta?.password) {
    throw new DevError('data/dev-postgres.json topilmadi. Ichki bazani qaytadan yaratish uchun data/postgres papkasini o‘chiring (undagi ma’lumotlar o‘chadi).');
  }

  // Still running after an earlier npm run dev that was closed abruptly: use it as it is.
  const running = run(bin.pg_ctl, ['status', '-D', dir], 'pg_ctl').status === 0;
  if (running) {
    say('db', `ichki PostgreSQL ishlab turgan ekan: 127.0.0.1:${meta.port}`);
  } else {
    const port = meta.port && (await portFree(meta.port, '127.0.0.1')) ? meta.port : await freePort(54329, '127.0.0.1');
    meta.port = port;
    saveMeta(meta);
    const conf = [`port = ${port}`, "listen_addresses = '127.0.0.1'"];
    if (process.platform !== 'win32') conf.push("unix_socket_directories = ''");
    writeFileSync(join(dir, 'm28-dev.conf'), `${conf.join('\n')}\n`);
    const log = join(dir, 'server.log');
    const r = run(bin.pg_ctl, ['start', '-D', dir, '-w', '-t', '120', '-l', log], 'pg_ctl', join(dir, 'pg_ctl.log'));
    if (r.status !== 0) throw new DevError(`Ichki PostgreSQL ishga tushmadi:\n${tail(log) || (r.stderr || r.stdout).trim()}`);
    say('db', `ichki PostgreSQL ishga tushdi: 127.0.0.1:${port} (ma’lumotlar: data/postgres)`);
  }

  return {
    url: `postgres://postgres:${encodeURIComponent(meta.password)}@127.0.0.1:${meta.port}/maktab28`,
    label: `ichki PostgreSQL (127.0.0.1:${meta.port}, data/postgres)`,
    stop: () => {
      run(bin.pg_ctl, ['stop', '-D', dir, '-m', 'fast', '-w', '-t', '60'], 'pg_ctl');
    },
  };
}

async function database() {
  const site = programEnv('server');
  const configured = process.env.DATABASE_URL || site.values.DATABASE_URL;
  if (configured && !configured.includes('//USER:PASSWORD@')) {
    let where = 'DATABASE_URL';
    try {
      const u = new URL(configured);
      where = `${u.hostname}:${u.port || 5432}/${decodeURIComponent(u.pathname.slice(1))}`;
    } catch {
      // The migration step reports an unreadable address with an explanation.
    }
    const from = process.env.DATABASE_URL ? 'muhitdagi DATABASE_URL' : relative(ROOT, site.fileOf('DATABASE_URL') ?? site.file).replaceAll('\\', '/');
    say('db', `${from} dagi baza ishlatiladi: ${where}`);
    return { url: configured, label: `${where} (${from})`, stop: () => {} };
  }
  if (configured) {
    // A line copied from .env.example: npm run dev manages without it, other commands would stop on it.
    const from = process.env.DATABASE_URL ? 'muhitdagi DATABASE_URL' : relative(ROOT, site.fileOf('DATABASE_URL') ?? site.file).replaceAll('\\', '/');
    say('db', paint(33, `${from} dagi DATABASE_URL namunadagidek (USER:PASSWORD) — e’tiborsiz qoldirildi, ichki baza ishlatiladi. Bu qatorni o‘chiring (./sayt.sh va npm run start unda to‘xtaydi).`));
  }
  return embeddedDatabase();
}

// ---------------------------------------------------------------- child processes

const children = [];
let stopping = false;

// Tokens, keys and the director's password handed to the programs: masked if a program ever prints
// one (an error quoting a URL…). Tokens and keys stay recognisable ("sk-…ab12"); a password does not.
const secretValues = new Map();
function rememberSecrets(values) {
  for (const [name, value] of Object.entries(values)) {
    const v = String(value ?? '').trim();
    if (FULLY_SECRET_VARS.includes(name) && v.length >= 6) secretValues.set(v, '••••••••');
    else if (v.length >= 12 && (BOT_VARS.includes(name) || /_API_KEY$/.test(name))) {
      const colon = v.indexOf(':');
      secretValues.set(v, `${colon > 0 ? v.slice(0, colon + 1) : v.slice(0, 3)}…${v.slice(-4)}`);
    }
  }
}
function hideSecrets(line) {
  let out = line;
  for (const [v, masked] of secretValues) if (out.includes(v)) out = out.split(v).join(masked);
  return out;
}

/** Each line of a program's output under its tag (secrets masked); `keep(line)` false leaves a line out. */
function pipeLines(stream, tag, onLine, keep) {
  createInterface({ input: stream }).on('line', (line) => {
    onLine?.(line);
    if (!keep || keep(line)) say(tag, hideSecrets(line));
  });
}

/** What a Node.js program prints when the computer (or its heap) has no memory left. */
const OUT_OF_MEMORY = /out of memory|Zone Allocation failed|Allocation failed - JavaScript heap|Reached heap limit/i;
const PROGRAM_NAME = { api: 'API server', web: 'Sayt (Vite)', bot: 'Telegram bot', app: 'Mobil ilova (Expo)', live: 'Jonli efir serveri (LiveKit)' };
let memoryExplained = false;

/** Said once, after the program's own «FATAL ERROR … out of memory» lines: the likely cause and what to do. */
function explainOutOfMemory(tag) {
  if (memoryExplained) return;
  memoryExplained = true;
  const h = computerHealth();
  print(
    [
      '',
      `${paint(31, '✗')} ${PROGRAM_NAME[tag] ?? tag}: xotira yetmadi («out of memory»). Ko‘pincha sababi — kompyuterda bo‘sh xotira qolmagani.`,
      `   Hozir: RAM jami ${h.totalGb.toFixed(1)} GB, bo‘sh ${h.freeGb.toFixed(1)} GB · Node.js ${process.versions.node} (${process.arch})`,
      ...h.notes.map((n) => `   ${paint(33, '!')} ${n}`),
      '   Qiling: brauzer tablari va og‘ir dasturlarni yoping → shu oynada Ctrl+C → npm run dev.',
      '   Windows’da virtual xotira (pagefile) «System managed size» bo‘lsin. NODE_OPTIONS bilan xotira limitini oshirish bu xatoni tuzatmaydi.',
      '   Takrorlansa: npm run tekshir natijasini va shu oynadagi xatoni yuboring.',
      '',
    ].join('\n'),
  );
}

/** Starts a program (Node.js with `cmdArgs` unless `command` names another one) whose lines go to the console under `tag`. */
function startChild(tag, cmdArgs, cwd, env, onLine, command = process.execPath, keep = undefined) {
  const child = spawn(command, cmdArgs, {
    cwd,
    env: { ...process.env, ...env, FORCE_COLOR: COLOR ? '1' : '0', M28_DEV_PARENT_PID: String(process.pid) },
    stdio: ['ignore', 'pipe', 'pipe'],
    // Same process group and console as npm run dev: Ctrl+C and closing the window reach them too.
    windowsHide: true,
  });
  const watch = (line) => {
    if (OUT_OF_MEMORY.test(line)) setTimeout(() => explainOutOfMemory(tag), 300);
    onLine?.(line);
  };
  pipeLines(child.stdout, tag, watch, keep);
  pipeLines(child.stderr, tag, watch, keep);
  child.on('exit', (code, signal) => {
    if (!stopping) say(tag, paint(31, `to‘xtadi (${signal ?? `kod ${code}`}) — yuqoridagi xabarga qarang`));
  });
  // A program that could not start at all (missing, blocked by an antivirus): said, not a crash.
  child.on('error', (err) => {
    child.startError = err;
    if (!stopping) say(tag, paint(31, `ishga tushmadi: ${err.message}`));
  });
  children.push(child);
  return child;
}

/** Stops a child and what it started (tsx watch → node): Windows needs taskkill /T for the tree. */
function killTree(child, signal) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    else child.kill(signal);
  } catch {
    // Already gone.
  }
}

const exited = (child) => (child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise((r) => child.once('exit', r)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Migrations with the same command line as `npm run db:migrate` (creates the database if missing). */
function migrate(tsx, databaseUrl) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [tsx, join(ROOT, 'packages', 'core', 'src', 'scripts', 'migrate.ts')], {
      cwd: join(ROOT, 'server'),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    pipeLines(child.stdout, 'db');
    pipeLines(child.stderr, 'db');
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new DevError('Jadvallarni tayyorlab bo‘lmadi — yuqoridagi «→» izohiga qarang.'))));
  });
}

async function waitFor(check, timeoutMs, failed) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (failed()) return false;
    if (await check()) return true;
    await sleep(400);
  }
  return false;
}

// ---------------------------------------------------------------- tokens and keys (see lib/common.mjs)

const value = (env, name) => (process.env[name] ?? env[name] ?? '').trim();

function botTokensSet(botEnv) {
  return BOT_VARS.some((k) => value(botEnv, k));
}

/** AI providers that have a key (the same names and key prefixes the server accepts). */
function aiProvidersWithKey(aiEnv) {
  const found = new Set(Object.entries(AI_KEY_VARS).flatMap(([p, vars]) => (vars.some((v) => value(aiEnv, v)) ? [p] : [])));
  const generic = value(aiEnv, 'AI_API_KEY');
  if (generic) {
    const named = value(aiEnv, 'AI_PROVIDER').toLowerCase();
    const p = /claude|anthropic/.test(named)
      ? 'anthropic'
      : /openai|chatgpt|gpt/.test(named)
        ? 'openai'
        : /gemini|google/.test(named)
          ? 'gemini'
          : /groq/.test(named)
            ? 'groq'
            : generic.startsWith('sk-ant-')
              ? 'anthropic'
              : generic.startsWith('AIza') || generic.startsWith('AQ.')
                ? 'gemini'
                : generic.startsWith('gsk_')
                  ? 'groq'
                  : generic.startsWith('sk-')
                    ? 'openai'
                    : null;
    if (p) found.add(p);
  }
  return ['anthropic', 'openai', 'gemini', 'groq'].filter((p) => found.has(p));
}

const AI_LABEL = { anthropic: 'Claude', openai: 'ChatGPT', gemini: 'Gemini', groq: 'Groq' };
const ROLE_UZ = { admin: 'Ma’muriyat', teacher: 'O‘qituvchi', student: 'O‘quvchi', parent: 'Ota-ona' };

/**
 * Lines about the bots from the bot process's /health: each bot's real state, not what the tokens
 * promise — a bot without a token is said to be off, never «ishlayapti».
 */
function botLines(health) {
  const configured = (health?.bots ?? []).filter((b) => b.configured);
  const show = (b, what) => {
    if (b.state === 'running') return `${paint(32, '✓')} @${b.username} — ${what}`;
    if (b.standby) return `… ${what}: boshqa jarayonda ishlab turibdi — bu yerda kutadi`;
    if (!b.problem || b.problem === 'ulanmoqda…') return `… ${what}: Telegram’ga ulanmoqda (natijasi yuqorida «bot» qatorlarida chiqadi)`;
    return `${paint(31, '✗')} ${what}: ${b.problem}`;
  };
  const off = (what, variable) => `${paint(90, '–')} ${what}: o‘chiq — ${variable} yo‘q`;
  const lines = [];
  // @super_adminuz_bot: Premium, receipts, the Super Admin panel.
  lines.push(health?.platform?.configured ? show(health.platform, 'Premium va Super Admin boti') : off('Premium va Super Admin boti', 'TELEGRAM_ADMIN_BOT_TOKEN'));
  // @user28_cod_bot: one-time codes, linking Telegram — and, for roles without a bot of their own, their menus.
  const shared = configured.filter((b) => b.shared);
  const codes = shared.length ? `tasdiqlash kodlari va rollar boti (${shared.map((b) => ROLE_UZ[b.role]).join(', ')})` : 'tasdiqlash kodlari boti (hisob, Telegramni ulash)';
  lines.push(health?.general?.configured ? show(health.general, codes) : off('tasdiqlash kodlari boti', 'TELEGRAM_BOT_TOKEN'));
  for (const b of configured.filter((x) => !x.shared)) lines.push(show(b, `${ROLE_UZ[b.role]} boti`));
  const missing = (health?.bots ?? []).filter((b) => !b.configured).map((b) => ROLE_UZ[b.role]);
  if (missing.length && !shared.length) lines.push(`${paint(90, '–')} rol botlari o‘chiq: ${missing.join(', ')} — BOT_<ROL>_TOKEN yo‘q`);
  return lines;
}

// ---------------------------------------------------------------- the mobile app (npm run hammasi)

const MOBILE = join(ROOT, 'mobile');
const EXPO_CLI = join(MOBILE, 'node_modules', 'expo', 'bin', 'cli');

/** The mobile app's libraries (a package of its own, not in the root npm install): installed once when missing. */
function installMobile() {
  if (existsSync(EXPO_CLI)) return true;
  say('app', 'mobil ilova kutubxonalari o‘rnatilmoqda (faqat birinchi marta, 2–5 daqiqa)...');
  const npm = process.env.npm_execpath;
  const lock = existsSync(join(MOBILE, 'package-lock.json'));
  const npmArgs = [lock ? 'ci' : 'install', '--no-audit', '--no-fund'];
  // Under npm run the same npm is used (no npm.cmd/shell differences on Windows).
  const r = npm
    ? spawnSync(process.execPath, [npm, ...npmArgs], { cwd: MOBILE, stdio: 'inherit', windowsHide: true })
    : spawnSync('npm', npmArgs, { cwd: MOBILE, stdio: 'inherit', shell: process.platform === 'win32', windowsHide: true });
  if (r.status === 0 && existsSync(EXPO_CLI)) return true;
  say('app', paint(31, '✗ kutubxonalar o‘rnatilmadi — internetni tekshiring va qayta: npm run hammasi (yoki: cd mobile && npm ci)'));
  return false;
}

/** Metro (Expo's bundler) answers «packager-status:running» on /status once it is ready. */
async function metroReady(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/status`, { signal: AbortSignal.timeout(2000) });
    return (await res.text()).includes('packager-status:running');
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- live video (lib/livekit.mjs)

/**
 * Live lessons and parents' meetings need a media server (LiveKit, docs/LIVE.md). When server/.env names
 * none, this computer runs its own: the room opens inside the website and the app — nobody goes to Zoom.
 * `lanIp`: phones in the same Wi-Fi (npm run telefon / hammasi) reach it at that address too.
 * Returns the settings for the API (LIVEKIT_*) and the summary line; never stops npm run dev.
 */
async function liveServer({ site, apiPort, lanIp: ip }) {
  const configured = (process.env.LIVEKIT_URL ?? site.LIVEKIT_URL ?? '').trim();
  if (configured) {
    let where = configured;
    try {
      where = new URL(configured).host;
    } catch {
      // Shown as written.
    }
    return { env: {}, line: `${paint(32, '✓')} server/.env dagi server: ${where}` };
  }
  if (!WITH_LIVE) return { env: {}, line: `${paint(90, '–')} o‘chiq (--no-live)` };
  const off = (why) => ({ env: {}, line: `${paint(31, '✗')} o‘chiq — ${why}`, off: true });
  let program;
  try {
    program = await ensureLivekit({ onProgress: (text) => say('live', text) });
  } catch (err) {
    say('live', paint(31, err instanceof LivekitError ? err.message : String(err)));
    return off(`${err instanceof LivekitError ? err.message : 'LiveKit tayyorlanmadi'} (qolgani ishlaydi)`);
  }
  const host = ip ? '0.0.0.0' : '127.0.0.1';
  const port = await freePort(7880, host);
  const tcpPort = await freePort(7881, host, [port]);
  const udpPort = await freeUdpPort(7882, host);
  const { key, secret } = newLivekitKeys();
  rememberSecrets({ LIVEKIT_API_KEY: key });
  secretValues.set(secret, '••••••••');
  const dir = join(ROOT, 'data', 'livekit');
  mkdirSync(dir, { recursive: true });
  const config = join(dir, 'livekit.yaml');
  writeFileSync(config, livekitConfig({ port, tcpPort, udpPort, lanIp: ip, key, secret, webhookUrl: `http://127.0.0.1:${apiPort}/hooks/livekit` }), { mode: 0o600 });
  const child = startChild('live', ['--config', config], dir, {}, undefined, program.path, livekitLineFilter());
  const gone = () => child.exitCode !== null || child.signalCode !== null || Boolean(child.startError);
  const up = await waitFor(async () => (await getStatus(`http://127.0.0.1:${port}/`)) === 200, 20_000, gone);
  // Answering is not enough: a signed request with this start's key must work, as the website's will.
  if (!up || !(await livekitApiWorks(`http://127.0.0.1:${port}`, key, secret))) {
    killTree(child, 'SIGTERM');
    return off(gone() ? 'LiveKit ishga tushmadi — yuqoridagi «efir» qatorlariga qarang' : 'LiveKit 20 soniyada javob bermadi');
  }
  const url = `ws://${ip ?? '127.0.0.1'}:${port}`;
  return {
    env: { LIVEKIT_URL: url, LIVEKIT_API_URL: `http://127.0.0.1:${port}`, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret },
    line: `${paint(32, '✓')} sayt va ilova ichida — o‘z video-serveri (LiveKit ${LIVEKIT_VERSION}, ${url}), Zoom kerak emas`,
    phone: Boolean(ip),
    ports: { port, tcpPort, udpPort },
  };
}

/** The newest change time of the files under these paths (folders walked; node_modules and dist skipped). */
function newestChange(paths) {
  let newest = 0;
  const visit = (p) => {
    let st;
    try {
      st = statSync(p);
    } catch {
      return;
    }
    if (!st.isDirectory()) {
      newest = Math.max(newest, st.mtimeMs);
      return;
    }
    for (const name of readdirSync(p)) if (name !== 'node_modules' && name !== 'dist') visit(join(p, name));
  };
  for (const p of paths) visit(p);
  return newest;
}

/**
 * The app opens two pages from this computer's API — the live room (/live/…) and «Veb-panelni ochish» —
 * and the API serves the built website (web/dist). Built here when missing or older than the code.
 */
async function ensureWebBuild(vite) {
  const index = join(ROOT, 'web', 'dist', 'index.html');
  const built = existsSync(index) ? statSync(index).mtimeMs : 0;
  const code = newestChange(['src', 'public', 'index.html', 'vite.config.js', 'package.json'].map((p) => join(ROOT, 'web', p)).concat(join(ROOT, 'packages', 'tokens', 'src')));
  if (built && built >= code) return true;
  say('web', built ? 'sayt kodi yangilangan — telefon uchun qayta yig‘ilmoqda (web/dist, ~1 daqiqa)...' : 'sayt telefon uchun yig‘ilmoqda (web/dist, faqat birinchi marta ~1 daqiqa)...');
  const child = spawn(process.execPath, [vite, 'build', '--logLevel', 'error'], {
    cwd: join(ROOT, 'web'),
    env: { ...process.env, NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  children.push(child);
  pipeLines(child.stdout, 'web');
  pipeLines(child.stderr, 'web');
  const status = await new Promise((resolve) => {
    child.on('error', () => resolve(1));
    child.on('exit', (c) => resolve(c ?? 1));
  });
  children.splice(children.indexOf(child), 1);
  if (status === 0) {
    say('web', `${paint(32, '✓')} yig‘ildi`);
    return true;
  }
  say('web', paint(33, 'yig‘ilmadi — ilovadagi jonli efir oynasi va «Veb-panel» ochilmaydi (yuqoridagi «sayt» qatorlariga qarang); qolgani ishlaydi'));
  return false;
}

// ---------------------------------------------------------------- main

let db = null;

/**
 * Git Bash (mintty) gives programs a pipe instead of a terminal, and closing its window sends them no
 * signal — the pipe just ends. So when the input is a pipe, its end means the window is gone.
 */
function stopWhenInputEnds() {
  const input = process.stdin;
  if (input.isTTY || !(input instanceof Socket)) return;
  input.on('end', () => void shutdown(0));
  input.on('error', () => void shutdown(0));
  input.resume();
}

/** npm run dev -- --stop: ends an npm run dev whose window was closed, then the private PostgreSQL. */
async function stopOther() {
  const pid = lockHolder();
  const holder = pid ? isDevProcess(pid) : 'no';
  if (holder === 'unknown') {
    throw new DevError(`Jarayon ${pid} npm run dev ekanini aniqlab bo‘lmadi. Uni o‘zingiz yoping (Windows: Vazifalar dispetcheri; Linux/macOS: kill ${pid}), so‘ng data/dev.lock faylini o‘chiring.`);
  }
  if (holder === 'yes') {
    say('dev', `npm run dev (jarayon ${pid}) to‘xtatilmoqda...`);
    // Linux/macOS: it stops its programs and the database itself; Windows has no such signal.
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
    else process.kill(pid, 'SIGTERM');
    const until = Date.now() + 30_000;
    while (alive(pid) && Date.now() < until) await sleep(250);
    if (alive(pid)) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // Ended just now.
      }
    }
    say('dev', 'to‘xtatildi');
  } else {
    say('dev', 'ishlab turgan npm run dev yo‘q');
  }
  rmSync(LOCK, { force: true });
  const bin = existsSync(join(PG_DIR, 'PG_VERSION')) ? await pgPrograms() : null;
  if (bin && run(bin.pg_ctl, ['status', '-D', PG_DIR], 'pg_ctl').status === 0) {
    run(bin.pg_ctl, ['stop', '-D', PG_DIR, '-m', 'fast', '-w', '-t', '60'], 'pg_ctl');
    say('db', 'ichki PostgreSQL to‘xtatildi');
  }
  say('dev', 'tayyor. Qayta ishga tushirish: npm run dev');
}

async function shutdown(code) {
  if (stopping) return;
  stopping = true;
  if (children.length || db) say('dev', 'to‘xtatilmoqda...');
  for (const child of children) killTree(child, 'SIGTERM');
  await Promise.race([Promise.all(children.map(exited)), sleep(6000)]);
  for (const child of children) killTree(child, 'SIGKILL');
  try {
    db?.stop();
    if (db?.label.startsWith('ichki')) say('db', 'ichki PostgreSQL to‘xtatildi');
  } catch (err) {
    say('db', err instanceof Error ? err.message : String(err));
  }
  releaseLock();
  process.exit(code);
}

async function main() {
  checkNode();
  if (STOP) return stopOther();
  const tsx = binOf('tsx');
  const vite = binOf('vite');
  takeLock();
  process.on('SIGINT', () => void shutdown(0));
  process.on('SIGTERM', () => void shutdown(0));
  process.on('SIGHUP', () => void shutdown(0));
  stopWhenInputEnds();

  print(paint(1, '\n28-Global maktab — npm run dev (ishlab chiqish rejimi)\n'));
  for (const note of computerHealth().notes) say('dev', paint(33, note));
  db = await database();
  await migrate(tsx, db.url);

  const site = programEnv('server').values;
  const apiPort = await freePort(Number(process.env.PORT || site.PORT) || 4000);
  // npm run hammasi: the phone reaches the API through this computer's address in the Wi-Fi network.
  let ip = null;
  let withApp = false;
  if (WITH_APP || FOR_PHONE) ip = process.env.M28_LAN_IP || lanIp();
  if (FOR_PHONE && !ip) say('dev', paint(33, 'kompyuter Wi-Fi/tarmoqqa ulanmagan — telefondagi ilova bu kompyuterga ulana olmaydi (sayt va botlar ishlaydi)'));
  if (WITH_APP) {
    if (!existsSync(join(MOBILE, 'package.json'))) say('app', 'bu paketda mobil ilova yo‘q — faqat sayt va botlar');
    else if (!ip) say('app', paint(33, 'kompyuter Wi-Fi/tarmoqqa ulanmagan — telefon ulana olmaydi, ilova ishga tushmaydi (sayt va botlar ishlaydi)'));
    else withApp = installMobile();
  }
  const webPort = await freePort(5173);
  const webUrl = `http://localhost:${webPort}`;
  const setupCode = String(randomInt(0, 100_000_000))
    .padStart(8, '0')
    .replace(/^(\d{4})/, '$1-');

  const secrets = collectSecrets();
  rememberSecrets(secrets.botEnv);
  rememberSecrets(secrets.aiEnv);
  rememberSecrets(secrets.siteEnv);
  for (const note of secrets.notes) say('dev', paint(33, note));
  // The same setting with different values in several .env files (names only — npm run tekshir says which file each program uses).
  const conflicts = envConflicts();
  if (conflicts.length)
    say('dev', paint(33, `${conflicts.length} ta sozlama .env fayllarida har xil qiymat bilan yozilgan: ${conflicts.map((c) => c.key).join(', ')} — qaysi biri ishlatilishini npm run tekshir aytadi`));
  const aiProviders = aiProvidersWithKey(secrets.aiEnv);

  // A phone (Expo or the installed app) in the same Wi-Fi: the API and the live-video server open to it.
  const phoneIp = withApp || (FOR_PHONE && ip) ? ip : null;
  // The app's live room and its «Veb-panelni ochish» come from this computer's API (web/dist).
  if (phoneIp) await ensureWebBuild(vite);
  const live = await liveServer({ site, apiPort, lanIp: phoneIp });

  let apiFailed = false;
  // The website's own check of every AI key ([ai] … ulandi ✓ / ishlamadi ✗ — reason): the summary repeats it.
  const aiChecks = new Map();
  startChild(
    'api',
    [tsx, 'watch', '--clear-screen=false', 'src/index.ts'],
    join(ROOT, 'server'),
    {
      ...secrets.aiEnv,
      ...secrets.siteEnv,
      ...live.env,
      DATABASE_URL: db.url,
      NODE_ENV: 'development',
      // Only for a phone (Expo or the installed app): open to the local network; otherwise this computer only.
      HOST: phoneIp ? '0.0.0.0' : '127.0.0.1',
      PORT: String(apiPort),
      PUBLIC_ORIGIN: webUrl,
      LOG_LEVEL: 'warn',
      M28_SETUP_CODE: setupCode,
    },
    (line) => {
      if (line.includes('[fatal]')) apiFailed = true;
      const check = line.match(/\[ai\] (Claude|ChatGPT|Gemini|Groq)[^:]*: (ulandi ✓|ishlamadi ✗)(?: \([^)]*\))?(?: — ([^[]+))?/);
      if (check) aiChecks.set(check[1], check[2].startsWith('ulandi') ? '✓' : `✗ ${(check[3] ?? '').split(' — ')[0].trim()}`);
    },
  );
  const web = startChild('web', [vite, '--clearScreen', 'false'], join(ROOT, 'web'), { M28_API_URL: `http://127.0.0.1:${apiPort}`, M28_WEB_PORT: String(webPort) });

  let bots = ['o‘chiq — token yo‘q: bot/.env ga TELEGRAM_BOT_TOKEN=… (@BotFather bergan token) yozib, npm run dev ni qayta bering'];
  let botPort = null;
  if (!existsSync(join(ROOT, 'bot', 'package.json'))) bots = ['bu paketda yo‘q (alohida dastur: 28-maktab-bot; sayt va botlar birga — 28-maktab-sayt-va-bot)'];
  else if (!WITH_BOTS) bots = ['o‘chiq (--no-bot)'];
  else if (botTokensSet(secrets.botEnv)) {
    botPort = await freePort(4100);
    // PDF/photo imports sent to the admin bot are read with the website's AI keys, models and
    // temporary-password lifetime (the same as on the website); «Ziyo» answers still come from the website.
    const fromSite = Object.fromEntries(['AI_EXTRACT_MODEL', 'OPENAI_EXTRACT_MODEL', 'GEMINI_EXTRACT_MODEL', 'TEMP_PASSWORD_DAYS'].map((k) => [k, value(site, k)]).filter(([, v]) => v));
    startChild('bot', [tsx, 'watch', '--clear-screen=false', 'src/index.ts'], join(ROOT, 'bot'), {
      ...secrets.aiEnv,
      ...fromSite,
      ...secrets.botEnv,
      DATABASE_URL: db.url,
      NODE_ENV: 'development',
      PUBLIC_ORIGIN: webUrl,
      TELEGRAM_MODE: 'polling',
      BOT_HOST: '127.0.0.1',
      BOT_PORT: String(botPort),
    });
  }

  let expoPort = null;
  if (withApp) {
    expoPort = await freePort(8081);
    const free = computerHealth().freeGb;
    if (free < 2) say('app', paint(33, `bo‘sh xotira ${free.toFixed(1)} GB — Expo (Metro) yana ~1 GB oladi; sekin bo‘lsa, brauzer tablarini yoping`));
    // Expo's own entry file straight with node: Ctrl+C and closing the window stop it too (also on Windows).
    startChild('app', [EXPO_CLI, 'start', '--lan', '--port', String(expoPort)], MOBILE, {
      // The address Expo puts into the app's manifest — the same one as in the QR code.
      REACT_NATIVE_PACKAGER_HOSTNAME: ip,
      // The app talks to this computer's API (shell variables win over mobile/.env).
      EXPO_PUBLIC_API_URL: `http://${ip}:${apiPort}`,
      EXPO_NO_TELEMETRY: '1',
    });
  }

  const apiReady = await waitFor(
    async () => (await getJson(`http://127.0.0.1:${apiPort}/api/health`))?.ok === true,
    120_000,
    () => apiFailed,
  );
  if (!apiReady) throw new DevError('API ishga tushmadi — yuqoridagi «api» qatorlariga qarang.');
  const webReady = await waitFor(
    async () => (await getStatus(`http://127.0.0.1:${webPort}/`)) === 200,
    60_000,
    () => web.exitCode !== null || web.signalCode !== null,
  );
  if (!webReady) throw new DevError('Sayt (Vite) ishga tushmadi — yuqoridagi «sayt» qatorlariga qarang.');

  if (botPort) {
    // Real state of each bot: wait until every configured bot has connected or reported a problem.
    let health = null;
    await waitFor(
      async () => {
        health = await getJson(`http://127.0.0.1:${botPort}/health`);
        const configured = [...(health?.bots ?? []), ...(health?.general ? [health.general] : []), ...(health?.platform ? [health.platform] : [])].filter((b) => b.configured);
        return configured.length > 0 && configured.every((b) => b.state === 'running' || b.standby || (b.problem && b.problem !== 'ulanmoqda…'));
      },
      20_000,
      () => false,
    );
    bots = health ? botLines(health) : ['bot dasturi javob bermayapti — yuqoridagi «bot» qatorlariga qarang'];
  }
  // A key that is written is not a working key: the summary shows what each service really answered
  // (the website asks each one a tiny question on start), «tekshirilmoqda» while an answer is still on its way.
  if (aiProviders.length)
    await waitFor(
      async () => aiProviders.every((p) => aiChecks.has(AI_LABEL[p])),
      20_000,
      () => apiFailed,
    );
  const aiLine = aiProviders.length
    ? aiProviders.map((p) => `${AI_LABEL[p]} ${aiChecks.get(AI_LABEL[p]) ?? '… tekshirilmoqda'}`).join(' · ')
    : 'kalit yo‘q — bepul kalit: Gemini (aistudio.google.com/apikey) yoki Groq (console.groq.com/keys); kiritish: ./kalit.sh';

  let appLines = [];
  if (WITH_APP && !withApp) appLines = ['o‘chiq — yuqoridagi «ilova» qatoriga qarang'];
  if (expoPort) {
    const ready = await waitFor(
      () => metroReady(expoPort),
      90_000,
      () => false,
    );
    appLines = ready
      ? [`${paint(32, '✓')} ${paint(1, `exp://${ip}:${expoPort}`)} — telefonda «Expo Go» bilan pastdagi QR kodni skanerlang`, `ilova shu kompyuterdagi API ga ulanadi: http://${ip}:${apiPort}`]
      : ['… Expo hali yig‘ilmoqda — «ilova» qatorlariga qarang (birinchi marta 1–2 daqiqa)'];
  }

  const setupNeeded = (await getJson(`http://127.0.0.1:${apiPort}/api/setup`))?.needed === true;
  const openUrl = setupNeeded ? `${webUrl}/setup#kod=${setupCode}` : webUrl;
  const line = paint(90, '─'.repeat(64));
  print(
    [
      '',
      line,
      paint(1, ' 28-Global maktab ishlayapti'),
      `   Sayt:    ${paint(1, webUrl)}`,
      `   API:     http://localhost:${apiPort}/api/health`,
      `   Baza:    ${db.label}`,
      `   Botlar:  ${bots[0]}`,
      ...bots.slice(1).map((l) => `            ${l}`),
      ...(bots.some((l) => l.includes('✓')) ? ['            Ulash: saytga kiring → «Profil va Telegram» → «Telegramni ulash»'] : []),
      `   AI:      ${aiLine}`,
      `   Jonli efir: ${live.line}`,
      ...(live.phone
        ? [
            '            o‘qituvchi efirni shu kompyuterdan ochsin (localhost — kamera va mikrofon ishlaydi); telefonlar Wi-Fi orqali',
            '            ko‘radi va eshitadi. Windows Firewall «livekit-server» uchun so‘rasa — «Ruxsat berish» (Private)',
          ]
        : []),
      ...(appLines.length ? [`   Ilova:   ${appLines[0]}`, ...appLines.slice(1).map((l) => `            ${l}`)] : []),
      ...(FOR_PHONE && ip
        ? [
            `   Telefon: ${paint(1, `http://${ip}:${apiPort}`)} — ilovada kirish oynasi → «Server» → shu manzil → «Tekshirish va saqlash»`,
            ...phoneAlternatives(ip, apiPort),
            '            telefon va kompyuter BITTA Wi-Fi’da bo‘lsin; Windows Firewall so‘rasa — «Ruxsat berish» (Node.js);',
            '            kompyuter o‘chsa yoki manzil o‘zgarsa, ilova ulana olmaydi (doimiy ishlash uchun — server, docs/VPS.md)',
          ]
        : []),
      ...(setupNeeded ? [`   ${paint(33, 'Birinchi kirish:')} ${openUrl}`, '            (administrator hali yo‘q — shu sahifada yaratasiz)'] : []),
      '   Kod o‘zgarsa — sayt o‘zi yangilanadi. To‘xtatish: Ctrl+C',
      line,
      '',
    ].join('\n'),
  );
  if (expoPort && appLines[0]?.includes('✓')) {
    // Expo draws its own QR code only in a terminal it owns; here it has none.
    if ((await printQr(`exp://${ip}:${expoPort}`)) !== 0) print(`   QR kod chizilmadi — Expo Go’da «Enter URL manually»: exp://${ip}:${expoPort}`);
    print(
      [
        '   Telefon: Android — Expo Go → «Scan QR code»; iPhone — Kamera. Telefon va kompyuter BITTA Wi-Fi’da bo‘lsin.',
        '   Ochilmasa: Windows’da Wi-Fi tarmog‘i «Private» bo‘lsin; Firewall so‘rasa — «Ruxsat berish» (Node.js).',
        '',
      ].join('\n'),
    );
  }
  if (OPEN) openBrowser(openUrl);
}

/**
 * If the printed address is not the Wi-Fi one (the computer has several networks), the other candidates and
 * how to find the right one (Windows: ipconfig → the «Wi-Fi» adapter's IPv4 address).
 */
function phoneAlternatives(ip, apiPort) {
  const others = process.env.M28_LAN_IP ? [] : lanIps().filter((x) => x !== ip);
  const find = 'Wi-Fi manzili: ipconfig → «Wi-Fi» (Беспроводная сеть) → IPv4';
  return others.length
    ? [`            ulanmasa — boshqa manzil: ${others.map((x) => `http://${x}:${apiPort}`).join(' yoki ')} (${find})`]
    : [`            ulanmasa — ${find}; shu manzilni :${apiPort} bilan yozing`];
}

main().catch(async (err) => {
  print(`\n${paint(31, '✗')} ${err instanceof DevError ? err.message : (err?.stack ?? String(err))}\n`);
  await shutdown(1);
});
