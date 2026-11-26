/**
 * Builds the deliverables of 28-MAKTAB from this repository (the names the school uses):
 *   28-maktab-hammasi.zip      — EVERYTHING: the whole repository (folder 28-maktab/) — ./hammasi.sh, ./sayt-bot.sh …
 *   28-maktab-sayt-va-bot.zip  — website + API + Telegram bots together (no mobile app) — ./sayt-bot.sh
 *   28-maktab-sayt.zip         — server/ + web/ + packages/core + packages/tokens + Docker/Caddy for the site + ./sayt.sh + ./kalit.sh
 *   28-maktab-bot.zip          — bot/ + packages/core (+ packages/tokens for one test) + ./bot.sh + ./kalit.sh
 *   28-maktab-ilova.zip        — mobile/ + packages/tokens + packages/core/src/i18n/{cyrillic,keys}.ts (Uzbek Cyrillic
 *                                spelling, translation keys) + ./ilova.sh + .github/workflows/ilova-build.yml (GitHub Actions)
 * Each launcher (sayt.sh, bot.sh, ilova.sh) comes with scripts/launcher.{sh,mjs}; the bot and app launchers find
 * the website's settings in a sibling folder when the packages are unpacked next to each other.
 * Only files tracked by git are copied (no .env, node_modules, dist, uploads or backups). Each Node.js
 * package gets its own root package.json and a package-lock.json pruned from the repository's lock.
 *
 *   node scripts/package-apps.mjs [outDir]        (default: ./dist-packages)
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(process.argv[2] ?? join(ROOT, 'dist-packages'));
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
const rootPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const biome = rootPkg.devDependencies['@biomejs/biome'];

const COMMON = ['tsconfig.node.json', 'biome.jsonc', '.gitignore', '.gitattributes', '.dockerignore'];
/** The one-command launchers' shared files (bash library + Node helper and the modules it imports). */
const LAUNCHER = ['scripts/launcher.sh', 'scripts/launcher.mjs', 'scripts/lib/common.mjs', 'scripts/lib/keys.mjs', 'scripts/lib/env-merge.mjs'];
/** npm run env:yangila — brings settings from another copy of the .env files into the package's own files. */
const ENV_TOOLS = ['scripts/env-merge.mjs', 'scripts/lib/env-merge.mjs'];
/** npm run dev / telefon and the live-video server it runs on the computer (LiveKit, scripts/lib/livekit.mjs). */
const DEV = ['scripts/dev.mjs', 'scripts/lib/livekit.mjs'];

/** Every tracked file (the whole repository). */
const ALL = [''];

function copyTracked(dest, prefixes) {
  let n = 0;
  for (const f of tracked) {
    if (!prefixes.some((p) => p === '' || f === p || f.startsWith(p.endsWith('/') ? p : `${p}/`))) continue;
    mkdirSync(dirname(join(dest, f)), { recursive: true });
    cpSync(join(ROOT, f), join(dest, f));
    n++;
  }
  return n;
}

/** Throws when a file the package needs is not tracked by git (it would silently be left out). */
function requireTracked(...files) {
  const missing = files.filter((f) => !tracked.includes(f));
  if (missing.length) throw new Error(`not tracked by git (git add them first): ${missing.join(', ')}`);
}

const json = (v) => `${JSON.stringify(v, null, 2)}\n`;

function nodePackage(dest, pkg) {
  writeFileSync(join(dest, 'package.json'), json(pkg));
  // Start from the repository's lock without the workspaces this package does not contain, then let
  // npm prune it to this subset (every version that stays is the one already locked and tested).
  const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8'));
  for (const [key, entry] of Object.entries(lock.packages)) {
    const workspaceDir = !key.startsWith('node_modules/') && key !== '' ? key : entry.link ? entry.resolved : null;
    if (workspaceDir && !existsSync(join(dest, workspaceDir, 'package.json'))) delete lock.packages[key];
  }
  lock.name = pkg.name;
  lock.packages[''] = { ...lock.packages[''], name: pkg.name, workspaces: pkg.workspaces, devDependencies: pkg.devDependencies };
  writeFileSync(join(dest, 'package-lock.json'), json(lock));
  execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: dest, stdio: 'inherit' });
}

/** OUT/<folder> → OUT/<name>.zip with <folder>/ inside (the folder name people unpack). */
function zip(folder, name = folder) {
  const file = join(OUT, `${name}.zip`);
  rmSync(file, { force: true });
  execFileSync('zip', ['-qr', '-X', file, folder], { cwd: OUT });
  return file;
}

const SITE_COMPOSE = `# 28-MAKTAB website + API on one server: PostgreSQL + site + Caddy (automatic HTTPS).
# The Telegram bots are a separate deliverable (28-maktab-bot); 28-maktab-sayt-va-bot and the full repository's
# docker-compose.yml runs both together.
#   cp deploy/production.env.example .env   # DOMAIN, POSTGRES_PASSWORD…
#   docker compose up -d --build
services:
  db:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: maktab28
      POSTGRES_USER: maktab28
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD in .env}
    volumes:
      - db-data:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U maktab28 -d maktab28']
      interval: 10s
      timeout: 5s
      retries: 10

  site:
    build: .
    restart: unless-stopped
    environment:
      NODE_ENV: production
      DATABASE_URL: postgres://maktab28:\${POSTGRES_PASSWORD}@db:5432/maktab28
      PUBLIC_ORIGIN: https://\${DOMAIN:?Set DOMAIN in .env}
      TZ_SCHOOL: \${TZ_SCHOOL:-Asia/Tashkent}
      SESSION_TTL_DAYS: \${SESSION_TTL_DAYS:-14}
      RATE_LIMIT_PER_MIN: \${RATE_LIMIT_PER_MIN:-600}
      TRUST_PROXY: 1
      MAX_UPLOAD_MB: \${MAX_UPLOAD_MB:-20}
      ANTHROPIC_API_KEY: \${ANTHROPIC_API_KEY:-}
      OPENAI_API_KEY: \${OPENAI_API_KEY:-}
      GEMINI_API_KEY: \${GEMINI_API_KEY:-}
      GROQ_API_KEY: \${GROQ_API_KEY:-}
      AI_PROVIDER: \${AI_PROVIDER:-anthropic}
      AI_FALLBACK: \${AI_FALLBACK:-openai,gemini,groq}
      ANTHROPIC_MODEL: \${ANTHROPIC_MODEL:-\${AI_MODEL:-claude-haiku-5-5}}
      OPENAI_MODEL: \${OPENAI_MODEL:-gpt-5.6-luna}
      GEMINI_MODEL: \${GEMINI_MODEL:-gemini-3.8-flash}
      GROQ_MODEL: \${GROQ_MODEL:-openai/gpt-oss-120b}
      GEMINI_FALLBACK_MODEL: \${GEMINI_FALLBACK_MODEL:-gemini-3.5-flash-lite}
      AI_ENABLED: \${AI_ENABLED:-auto}
      AI_EXTRACT_MODEL: \${AI_EXTRACT_MODEL:-claude-sonnet-5-5}
      AI_MAX_OUTPUT_TOKENS: \${AI_MAX_OUTPUT_TOKENS:-1500}
      AI_DAILY_LIMIT: \${AI_DAILY_LIMIT:-40}
      DIRECTOR_LOGIN: \${DIRECTOR_LOGIN:-}
      DIRECTOR_PASSWORD: \${DIRECTOR_PASSWORD:-}
      DIRECTOR_NAME: \${DIRECTOR_NAME:-}
      ESKIZ_EMAIL: \${ESKIZ_EMAIL:-}
      ESKIZ_PASSWORD: \${ESKIZ_PASSWORD:-}
      ESKIZ_FROM: \${ESKIZ_FROM:-}
      SMS_CODE_TEXT: \${SMS_CODE_TEXT:-}
      # Live lessons and meetings: a LiveKit server of the school's own or LiveKit Cloud (docs/LIVE.md).
      LIVEKIT_URL: \${LIVEKIT_URL:-}
      LIVEKIT_API_KEY: \${LIVEKIT_API_KEY:-}
      LIVEKIT_API_SECRET: \${LIVEKIT_API_SECRET:-}
      LIVEKIT_API_URL: \${LIVEKIT_API_URL:-}
    volumes:
      - uploads:/app/data/uploads
    depends_on:
      db:
        condition: service_healthy
    expose:
      - '4000'

  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    environment:
      DOMAIN: \${DOMAIN}
    ports:
      - '80:80'
      - '443:443'
      - '443:443/udp'
    volumes:
      - ./deploy/Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
      - caddy-config:/config
    depends_on:
      - site

volumes:
  db-data:
  uploads:
  caddy-data:
  caddy-config:
`;

const SITE_CADDY = `# HTTPS certificate is issued automatically for $DOMAIN (its DNS A record must point to this server).
{$DOMAIN} {
	encode zstd gzip
	# If the Telegram bot runs on this server in webhook mode, send its webhooks to it, e.g.:
	#   handle /api/telegram/webhook/* {
	#   	reverse_proxy 127.0.0.1:4100
	#   }
	reverse_proxy site:4000 {
		# Streaming AI replies (Server-Sent Events) must not be buffered.
		flush_interval -1
	}
}
`;

const SITE_ENV = `# 28-MAKTAB website — production settings for \`docker compose\`. Copy to \`.env\`. NEVER commit it.
DOMAIN=28maktab.uz
# Generate: openssl rand -hex 24
POSTGRES_PASSWORD=
TZ_SCHOOL=Asia/Tashkent
MAX_UPLOAD_MB=20
SESSION_TTL_DAYS=14
RATE_LIMIT_PER_MIN=600
# Optional AI («Ziyo» on the website, app and bot + reading PDF/photo imports). Set the keys you have.
ANTHROPIC_API_KEY=
OPENAI_API_KEY=
GEMINI_API_KEY=
GROQ_API_KEY=
# Free tiers first; paid services (anthropic, openai) only when named here or approved in the admin panel.
AI_PROVIDER=gemini
AI_FALLBACK=groq
ANTHROPIC_MODEL=claude-haiku-5-5
OPENAI_MODEL=gpt-5.6-luna
GEMINI_MODEL=gemini-3.8-flash
GROQ_MODEL=openai/gpt-oss-120b
GEMINI_FALLBACK_MODEL=gemini-3.5-flash-lite
AI_ENABLED=auto
AI_EXTRACT_MODEL=claude-sonnet-5-5
AI_MAX_OUTPUT_TOKENS=1500
AI_DAILY_LIMIT=40
# Director (chief administrator) — optional. With DIRECTOR_PASSWORD set, the website creates this account
# when it starts (or sets its password when this value is new); without it the first administrator is
# created in the browser on /setup. A password the director changes on the website is kept until this
# value changes — changing it is also how a forgotten password is recovered. Never stored in plain text.
DIRECTOR_LOGIN=direktor
DIRECTOR_PASSWORD=
DIRECTOR_NAME=
# Account verification by SMS code — Eskiz.uz (notify.eskiz.uz). Empty = no SMS codes; accounts are then
# verified through the account bot (@user28_cod_bot). The text must be approved (moderated) in the Eskiz
# cabinet; {code} is replaced by the 6-digit code.
ESKIZ_EMAIL=
ESKIZ_PASSWORD=
ESKIZ_FROM=4546
SMS_CODE_TEXT=28-MAKTAB: tasdiqlash kodi {code}. Kodni hech kimga bermang.
# Premium is sold only in the Premium bot (@super_adminuz_bot, TELEGRAM_ADMIN_BOT_TOKEN in the bot's
# settings) by card transfer: a receipt and an administrator's approval. There are no payment gateways
# and no payment keys here; the receiving card is entered on the website («Karta to‘lovlari»).
`;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const made = [];

// ---------------- Everything: website + bots + mobile app ----------------
{
  // The folder keeps the project's own name, so a new version can be unpacked over the old folder
  // (no .env, data/ or node_modules inside: settings, database and uploads stay).
  const folder = '28-maktab';
  requireTracked('hammasi.sh', 'sayt-bot.sh', 'sayt.sh', 'bot.sh', 'ilova.sh', 'kalit.sh', ...DEV, ...LAUNCHER, ...ENV_TOOLS);
  const n = copyTracked(join(OUT, folder), ALL);
  made.push({ file: zip(folder, '28-maktab-hammasi'), files: n });
}

// ---------------- Website + Telegram bots together ----------------
{
  const name = '28-maktab-sayt-va-bot';
  const dest = join(OUT, name);
  requireTracked('sayt-bot.sh', 'sayt.sh', 'bot.sh', 'kalit.sh', ...DEV, 'scripts/doctor.ts', 'scripts/check-pdf.ts', ...LAUNCHER, ...ENV_TOOLS);
  const n = copyTracked(dest, [
    'server/',
    'web/',
    'bot/',
    'packages/core/',
    'packages/tokens/',
    'e2e/',
    'deploy/',
    'sayt-bot.sh',
    'sayt.sh',
    'bot.sh',
    'kalit.sh',
    ...LAUNCHER,
    ...ENV_TOOLS,
    ...DEV,
    'scripts/doctor.ts',
    'scripts/check-pdf.ts',
    '.env.example',
    'Dockerfile',
    'docker-compose.yml',
    'docker-compose.local.yml',
    'CHANGELOG.md',
    ...COMMON,
  ]);
  const { hammasi: _app, 'package:apps': _pack, ...scripts } = rootPkg.scripts;
  nodePackage(dest, {
    name,
    version: rootPkg.version,
    private: true,
    description: '28-Global maktab website (web/), its API (server/) and the Telegram bots (bot/) — started together with ./sayt-bot.sh',
    workspaces: rootPkg.workspaces,
    engines: rootPkg.engines,
    scripts,
    devDependencies: rootPkg.devDependencies,
  });
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const note = [
    '> **Bu paket: SAYT + TELEGRAM BOTLAR** (mobil ilovasiz). Ishga tushirish — bitta buyruq, bitta oyna:',
    '> `./sayt-bot.sh` (yoki `npm install`, so‘ng `npm run dev`). PostgreSQL o‘rnatish shart emas.',
    '> Kalit va tokenlar: `./kalit.sh`. Mobil ilova — alohida `28-maktab-ilova` paketi; hammasi birga — `28-maktab-hammasi`.',
    '',
  ].join('\n');
  writeFileSync(join(dest, 'README.md'), readme.replace(/\n/, `\n\n${note}`));
  made.push({ file: zip(name), files: n });
}

// ---------------- Telegram bot ----------------
{
  const name = '28-maktab-bot';
  const dest = join(OUT, name);
  requireTracked('bot.sh', 'kalit.sh', 'scripts/doctor.ts', 'scripts/check-pdf.ts', ...LAUNCHER, ...ENV_TOOLS);
  const n = copyTracked(dest, ['bot/', 'packages/core/', 'packages/tokens/', 'bot.sh', 'kalit.sh', ...LAUNCHER, ...ENV_TOOLS, 'scripts/doctor.ts', 'scripts/check-pdf.ts', ...COMMON]);
  nodePackage(dest, {
    name,
    version: rootPkg.version,
    private: true,
    description: '28-Global maktab Telegram bots (admin, teacher, student, parent) — a separate program that shares the database with the website',
    workspaces: ['packages/*', 'bot'],
    engines: rootPkg.engines,
    scripts: {
      dev: 'npm run dev -w bot',
      'dev:bot': 'npm run dev -w bot',
      build: 'npm run build:bot',
      'build:bot': 'npm run build -w @m28/core && npm run build -w bot',
      start: 'npm run start -w bot',
      'start:bot': 'npm run start -w bot',
      typecheck: 'npm run typecheck -w @m28/tokens && npm run typecheck -w @m28/core && npm run typecheck -w bot',
      test: 'npm run test -w @m28/core && npm run test -w bot',
      lint: 'biome check .',
      format: 'biome format --write .',
      'db:migrate': 'npm run db:migrate -w bot',
      'create-admin': 'npm run create-admin -w bot --',
      tekshir: 'tsx scripts/doctor.ts',
      'tekshir:pdf': 'tsx scripts/check-pdf.ts',
      'env:yangila': 'node scripts/env-merge.mjs',
      doctor: 'tsx scripts/doctor.ts',
    },
    devDependencies: { '@biomejs/biome': biome },
  });
  cpSync(join(ROOT, 'bot/README.md'), join(dest, 'README.md'));
  made.push({ file: zip(name), files: n });
}

// ---------------- Website + API ----------------
{
  const name = '28-maktab-sayt';
  const dest = join(OUT, name);
  requireTracked('sayt.sh', 'kalit.sh', ...DEV, 'scripts/doctor.ts', 'scripts/check-pdf.ts', ...LAUNCHER, ...ENV_TOOLS);
  const n = copyTracked(dest, [
    'server/',
    'web/',
    'packages/core/',
    'packages/tokens/',
    'sayt.sh',
    'kalit.sh',
    ...LAUNCHER,
    ...ENV_TOOLS,
    ...DEV,
    'scripts/doctor.ts',
    'scripts/check-pdf.ts',
    'deploy/backup.sh',
    'Dockerfile',
    'docker-compose.local.yml',
    'e2e/features.mjs',
    'e2e/smoke.mjs',
    ...COMMON,
  ]);
  nodePackage(dest, {
    name,
    version: rootPkg.version,
    private: true,
    description: '28-Global maktab website (web/) and its API (server/) — also used by the mobile app',
    workspaces: ['packages/*', 'server', 'web'],
    engines: rootPkg.engines,
    scripts: {
      dev: 'node scripts/dev.mjs',
      // The installed app on a phone in the same Wi-Fi uses this computer as its server (until the school has one).
      telefon: 'node scripts/dev.mjs --telefon',
      tekshir: 'tsx scripts/doctor.ts',
      'tekshir:pdf': 'tsx scripts/check-pdf.ts',
      'env:yangila': 'node scripts/env-merge.mjs',
      doctor: 'tsx scripts/doctor.ts',
      'dev:server': 'npm run dev -w server',
      'dev:web': 'npm run dev -w web',
      build: 'npm run build:site',
      'build:site': 'npm run tokens:check && npm run build -w @m28/core && npm run build -w server && npm run build -w web',
      start: 'npm run start -w server',
      'start:site': 'npm run start -w server',
      typecheck: 'npm run typecheck -w @m28/tokens && npm run typecheck -w @m28/core && npm run typecheck -w server',
      test: 'npm run test -w @m28/core && npm run test -w server',
      lint: 'biome check .',
      format: 'biome format --write .',
      'db:migrate': 'npm run db:migrate -w server',
      'create-admin': 'npm run create-admin -w server --',
      'tokens:build': 'npm run build:css -w @m28/tokens',
      'tokens:check': 'npm run check -w @m28/tokens',
      'e2e:web': 'node e2e/features.mjs',
    },
    // embedded-postgres: the private PostgreSQL of `npm run dev` when no database is configured.
    devDependencies: { '@biomejs/biome': biome, 'embedded-postgres': rootPkg.devDependencies['embedded-postgres'] },
  });
  writeFileSync(join(dest, 'docker-compose.yml'), SITE_COMPOSE);
  mkdirSync(join(dest, 'deploy'), { recursive: true });
  writeFileSync(join(dest, 'deploy/Caddyfile'), SITE_CADDY);
  writeFileSync(join(dest, 'deploy/production.env.example'), SITE_ENV);
  cpSync(join(ROOT, 'server/README.md'), join(dest, 'README.md'));
  made.push({ file: zip(name), files: n });
}

// ---------------- Mobile app ----------------
{
  const name = '28-maktab-ilova';
  const dest = join(OUT, name);
  const WORKFLOW = '.github/workflows/ilova-build.yml';
  const CYRILLIC = 'packages/core/src/i18n/cyrillic.ts';
  const KEYS = 'packages/core/src/i18n/keys.ts';
  requireTracked('ilova.sh', WORKFLOW, CYRILLIC, KEYS, ...LAUNCHER);
  // The package can be its own GitHub repository: the app is built there by GitHub Actions (mobile/README.md).
  // The app shows «Ўзбекча (кирилл)» with the same spelling rules as the website and the bots, and other languages
  // with the same translation keys (mobile/src/lib/language.ts) — two dependency-free files of core.
  const n = copyTracked(dest, ['mobile/', 'packages/tokens/', CYRILLIC, KEYS, 'ilova.sh', WORKFLOW, ...LAUNCHER, '.gitattributes']);
  cpSync(join(ROOT, 'mobile/README.md'), join(dest, 'README.md'));
  if (!existsSync(join(dest, 'mobile/package-lock.json'))) throw new Error('mobile/package-lock.json is missing');
  made.push({ file: zip(name), files: n });
}

for (const m of made) console.log(`${m.file}  (${m.files} files)`);
