import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { AI_DEFAULT_MODEL, AI_PROVIDERS, applyEnvAliases, envFileCandidates, GEMINI_FREE_SPARE_MODEL, loadEnvFile, loadEnvFiles, normalizeProvider } from './lib/env-files.js';

export { loadEnvFile };

/** Root of the project (the folder with the top-level package.json), from src/ and dist/ alike. */
export const PROJECT_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/**
 * Settings shared by the API server (server/) and the Telegram bot (bot/). Each of those adds its
 * own settings on top (see their config.ts). Values come from environment variables, then from
 * local `.env` files: the program's own folder first (server/.env, bot/.env — the npm scripts run
 * each program and its db:migrate / create-admin from that folder), then the project root's for
 * anything still missing. They are never committed. Variables already set in the environment win.
 * Common other names (TELEGRAM_BOT_TOKEN, AI_API_KEY, CLAUDE_API_KEY, GOOGLE_API_KEY…) are accepted.
 */
export const ENV_FILE_CANDIDATES = envFileCandidates(process.cwd(), PROJECT_ROOT);

/** The .env files that were read (most specific first). */
export const LOADED_ENV_FILES = loadEnvFiles(ENV_FILE_CANDIDATES);
/** The most specific .env file that was read, if any (shown in messages). */
export const LOADED_ENV_FILE = LOADED_ENV_FILES[0] ?? null;
/** Which other variable names were translated to ours (names only). */
export const ENV_ALIASES_APPLIED = applyEnvAliases(process.env);

const DATABASE_URL_EXAMPLE = 'postgres://postgres:PAROL@localhost:5432/maktab28';

/** `KEY=` (empty) in a .env file or compose means "not set": the default applies. */
const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

/** Empty string → undefined, so `KEY=` in a .env file means "not set". */
export const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : undefined));

const CoreEnv = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z
    .string({ error: `kiritilmagan — PostgreSQL manzili, masalan ${DATABASE_URL_EXAMPLE}` })
    .trim()
    .min(1, `kiritilmagan — PostgreSQL manzili, masalan ${DATABASE_URL_EXAMPLE}`)
    .refine(
      (v) => !v.includes('//USER:PASSWORD@'),
      'hali namunadagidek (USER:PASSWORD). npm run dev uchun bu qatorni o‘chiring — loyiha ichidagi PostgreSQL o‘zi ishlatiladi; o‘rnatilgan PostgreSQL bo‘lsa, o‘z login va parolingizni yozing (yoki ./sayt.sh --setup)',
    ),
  /** Public address of the website, e.g. https://28maktab.uz — links in PDFs and bot messages, CSRF checks. */
  PUBLIC_ORIGIN: z.string().url().default('http://localhost:5173'),
  TZ_SCHOOL: z.string().default('Asia/Tashkent'),

  /**
   * AI assistant «Ziyo» and reading tables from PDF/photo imports. Keys live only on the server
   * (never sent to browsers, the app or the bot). Any of the providers can be used — Gemini and Groq
   * also with a free key; the admin panel chooses the main one and the fallbacks (defaults: AI_PROVIDER,
   * AI_FALLBACK).
   */
  ANTHROPIC_API_KEY: optionalString,
  OPENAI_API_KEY: optionalString,
  GEMINI_API_KEY: optionalString,
  GROQ_API_KEY: optionalString,
  ANTHROPIC_MODEL: z.string().trim().min(1).default(AI_DEFAULT_MODEL.anthropic),
  OPENAI_MODEL: z.string().trim().min(1).default(AI_DEFAULT_MODEL.openai),
  GEMINI_MODEL: z.string().trim().min(1).default(AI_DEFAULT_MODEL.gemini),
  GROQ_MODEL: z.string().trim().min(1).default(AI_DEFAULT_MODEL.groq),
  /** Gemini free tier: a limit reached (or a model without a free tier) → the same question once to this model; "off" = never. */
  GEMINI_FALLBACK_MODEL: z.string().trim().default(GEMINI_FREE_SPARE_MODEL),
  /** OpenAI reasoning effort for chat answers ("none", "low", "medium"…; empty = the model's default). */
  OPENAI_REASONING_EFFORT: z.string().trim().default('low'),
  /** Main provider until the admin panel sets one: anthropic | openai | gemini | groq (also claude, chatgpt, google). */
  AI_PROVIDER: optionalString,
  /** Fallback providers in order, comma separated, e.g. "openai,gemini". */
  AI_FALLBACK: optionalString,
  /** Different API addresses (a company proxy, local tests). Empty = the official ones. */
  ANTHROPIC_BASE_URL: optionalString,
  OPENAI_BASE_URL: optionalString,
  GEMINI_BASE_URL: optionalString,
  GROQ_BASE_URL: optionalString,
  /** Longest wait for one AI answer before trying the next provider. */
  AI_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(600_000).default(90_000),
  /** PostgreSQL connections per process (website and bot each). */
  DB_POOL_MAX: z.preprocess(emptyToUndefined, z.coerce.number().int().min(2).max(200).default(20)),
  AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(256).max(8000).default(1500),
  /** Replies per user per day, shared by the website, the app and the bot. */
  AI_DAILY_LIMIT: z.coerce.number().int().min(1).max(1000).default(40),
  /** "off" switches the assistant off even when keys are set. */
  AI_ENABLED: z.enum(['auto', 'off']).default('auto'),
  /** On start the website server asks each configured provider one tiny question (real check). */
  AI_STARTUP_CHECK: z.enum(['auto', 'off']).default('auto'),
  /** Model used to read tables from PDF files and photos during imports (Claude). */
  AI_EXTRACT_MODEL: z.string().trim().min(1).default('claude-sonnet-5-5'),
  /** Fallback readers when Claude cannot answer: by default the chat model of that provider. */
  OPENAI_EXTRACT_MODEL: optionalString,
  /** Days a temporary password works before the school has to issue a new one. */
  TEMP_PASSWORD_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  GEMINI_EXTRACT_MODEL: optionalString,

  /**
   * Directory for uploaded files (PDF materials, homework answers, certificates). Must be persistent
   * and the SAME directory for the API server and the bot (shared volume). A relative path is
   * resolved against the project root, so both processes agree on it whatever folder they run from.
   */
  UPLOAD_DIR: z.string().trim().min(1).default('data/uploads'),
  /**
   * The key that seals secrets stored in the database — AI keys entered in the admin panel, two-step sign-in
   * secrets (lib/secret-box.ts: 64 hex or base64 characters). Unset: a key file is made in UPLOAD_DIR/.keys.
   * Keep it with the backups' owner, not in the backups: a restored database needs the same key.
   */
  SECRETS_KEY: optionalString,
  /** Largest accepted upload. Telegram bots can download at most 20 MB per file. */
  MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(50).default(20),

  /**
   * Backups (services/backup.ts): the database (pg_dump) and the uploaded files, every day at
   * BACKUP_HOUR (school time; `off` = only by hand / cron), each one checked by restoring it into a
   * throwaway database. Kept: the newest BACKUP_KEEP. PG_BIN_DIR: folder of pg_dump / pg_restore
   * when they are not on PATH (Windows: C:\Program Files\PostgreSQL\16\bin).
   * BACKUP_VIDEOS: online-lesson videos in the files archive too. Off by default — they are large and
   * every kept backup would hold all of them again (14 × VIDEO_STORAGE_GB could fill the disk).
   */
  BACKUP_DIR: z.string().trim().min(1).default('data/backups'),
  BACKUP_KEEP: z.coerce.number().int().min(1).max(365).default(14),
  BACKUP_HOUR: z.union([z.literal('off'), z.coerce.number().int().min(0).max(23)]).default(3),
  BACKUP_FILES: z.enum(['true', 'false']).default('true'),
  BACKUP_VIDEOS: z.enum(['true', 'false']).default('false'),
  PG_BIN_DIR: optionalString,

  /**
   * Live video (docs/LIVE.md): the platform's own live lessons and parents' meetings run on a LiveKit
   * server (open source WebRTC SFU). LIVEKIT_URL is what browsers connect to (wss://…); the key and the
   * secret sign the short-lived join tokens on this server and never leave it. LIVEKIT_API_URL: how this
   * server reaches LiveKit's API when it differs (default: LIVEKIT_URL with https://). Empty: live video
   * is off and the pages say so — nothing pretends to be on air.
   */
  LIVEKIT_URL: optionalString,
  LIVEKIT_API_KEY: optionalString,
  LIVEKIT_API_SECRET: optionalString,
  LIVEKIT_API_URL: optionalString,
  /**
   * Recordings of live lessons and meetings: the largest one accepted, and ffmpeg (makes them seekable
   * MP4 and a standard-quality copy; without it the recording is kept as the browser made it and only
   * one quality exists). FFMPEG_PATH: when ffmpeg is not on PATH.
   */
  RECORDING_MAX_MB: z.coerce.number().int().min(50).max(1900).default(1800),
  FFMPEG_PATH: optionalString,

  /**
   * SMS for account verification codes — Eskiz.uz (notify.eskiz.uz). Empty = verification by SMS is
   * unavailable (the website says so; nothing is ever verified without a real code).
   */
  ESKIZ_EMAIL: optionalString,
  ESKIZ_PASSWORD: optionalString,
  /** Sender name approved in the Eskiz cabinet ("4546" until one is approved). */
  ESKIZ_FROM: z.preprocess(emptyToUndefined, z.string().trim().min(1).default('4546')),
  ESKIZ_BASE_URL: optionalString,
  /** The SMS text; it must be approved (moderated) in the Eskiz cabinet. {code} is replaced by the code. */
  SMS_CODE_TEXT: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .default('28-MAKTAB: tasdiqlash kodi {code}. Kodni hech kimga bermang.')
      .refine((v) => v.includes('{code}'), 'matnda {code} bo‘lishi kerak'),
  ),
});

/** Validates environment variables against a schema; throws one readable error listing every problem. */
export function parseEnv<T extends z.ZodType>(schema: T, source: NodeJS.ProcessEnv = process.env): z.infer<T> {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    const where = LOADED_ENV_FILES.length
      ? `Sozlamalar fayli: ${LOADED_ENV_FILES.join(' + ')}`
      : `.env fayli topilmadi (qidirildi: ${ENV_FILE_CANDIDATES.join(' , ')}).\nEng oson: loyiha ildizida npm run dev — baza va sozlamalar o‘zi tayyorlanadi. O‘rnatilgan PostgreSQL bilan: ./sayt.sh (server/.env ni o‘zi yozadi).`;
    throw new Error(`Sozlamalarda xato (invalid environment configuration):\n${issues}\n${where}`);
  }
  return parsed.data;
}

/**
 * parseEnv for a program's own settings: a program started from a terminal prints the problem as
 * one readable message and exits with code 1 (no stack trace); under Vitest the error is thrown.
 */
export function parseEnvOrExit<T extends z.ZodType>(schema: T): z.infer<T> {
  try {
    return parseEnv(schema);
  } catch (err) {
    if (process.env.VITEST) throw err;
    console.error(`[config] ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
}

export type CoreEnv = z.infer<typeof CoreEnv>;
export const env: CoreEnv = parseEnvOrExit(CoreEnv);
export const isProd = env.NODE_ENV === 'production';

/** AI providers whose API key is set (in the default order). */
export const aiConfiguredProviders = () => AI_PROVIDERS.filter((p) => Boolean(aiKey(p)));
/** Keys entered in the admin panel (services/ai-keys.ts decrypts them into memory); never written anywhere else. */
const panelAiKeys = new Map<string, string>();
export function setPanelAiKey(provider: (typeof AI_PROVIDERS)[number], key: string | null): void {
  if (key) panelAiKeys.set(provider, key);
  else panelAiKeys.delete(provider);
}
const envAiKey = (provider: (typeof AI_PROVIDERS)[number]): string | undefined =>
  ({ anthropic: env.ANTHROPIC_API_KEY, openai: env.OPENAI_API_KEY, gemini: env.GEMINI_API_KEY, groq: env.GROQ_API_KEY })[provider];
/** The provider's key: the one entered in the admin panel, otherwise the server's .env. */
export function aiKey(provider: (typeof AI_PROVIDERS)[number]): string | undefined {
  return panelAiKeys.get(provider) ?? envAiKey(provider);
}
/** Where the key in use comes from (for the panel — never the key itself). */
export function aiKeySource(provider: (typeof AI_PROVIDERS)[number]): 'panel' | 'env' | null {
  if (panelAiKeys.has(provider)) return 'panel';
  return envAiKey(provider) ? 'env' : null;
}
/** Providers the server's .env names in AI_PROVIDER / AI_FALLBACK — the administrator's own choice there. */
export function aiEnvListed(): (typeof AI_PROVIDERS)[number][] {
  return [normalizeProvider(env.AI_PROVIDER), ...(env.AI_FALLBACK ?? '').split(',').map((p) => normalizeProvider(p))].filter((p): p is (typeof AI_PROVIDERS)[number] => p !== null);
}
/** Main provider and fallbacks from AI_PROVIDER / AI_FALLBACK (used until the admin panel saves a choice). */
export function aiDefaultOrder(): (typeof AI_PROVIDERS)[number][] {
  const listed = [normalizeProvider(env.AI_PROVIDER), ...(env.AI_FALLBACK ?? '').split(',').map((p) => normalizeProvider(p))].filter((p): p is (typeof AI_PROVIDERS)[number] => p !== null);
  return [...new Set([...listed, ...AI_PROVIDERS])];
}
