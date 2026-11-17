/**
 * Reading .env files and the variable names people actually use — without side effects, so the
 * programs (through config.ts) and the `npm run tekshir` check read settings exactly the same way.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv as parseDotenv } from 'node:util';

export const AI_PROVIDERS = ['anthropic', 'openai', 'gemini', 'groq'] as const;
export type AiProviderName = (typeof AI_PROVIDERS)[number];

/** Variable that holds each provider's API key (after aliases). */
export const AI_KEY_VAR: Record<AiProviderName, string> = { anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', gemini: 'GEMINI_API_KEY', groq: 'GROQ_API_KEY' };
export const AI_MODEL_VAR: Record<AiProviderName, string> = { anthropic: 'ANTHROPIC_MODEL', openai: 'OPENAI_MODEL', gemini: 'GEMINI_MODEL', groq: 'GROQ_MODEL' };
export const AI_PROVIDER_LABEL: Record<AiProviderName, string> = { anthropic: 'Claude (Anthropic)', openai: 'ChatGPT (OpenAI)', gemini: 'Gemini (Google)', groq: 'Groq (GroqCloud)' };
/** Short names for messages and the bot. */
export const AI_PROVIDER_SHORT: Record<AiProviderName, string> = { anthropic: 'Claude', openai: 'ChatGPT', gemini: 'Gemini', groq: 'Groq' };
/** Models used unless ANTHROPIC_MODEL / OPENAI_MODEL / GEMINI_MODEL / GROQ_MODEL or the admin panel say otherwise. */
export const AI_DEFAULT_MODEL: Record<AiProviderName, string> = { anthropic: 'claude-haiku-5-5', openai: 'gpt-5.6-luna', gemini: 'gemini-3.8-flash', groq: 'openai/gpt-oss-120b' };
/**
 * A provider's own rule the school should know before choosing it (checked 2026-11 in the provider's
 * terms). Gemini API Additional Terms: «You must be 18 years of age or older to use the APIs» and not in a
 * service «directed towards or likely to be accessed by individuals under the age of 18»; on the free tier
 * Google may use what is sent to improve its products, and people may read it.
 */
export const AI_TERMS_NOTICE: Record<AiProviderName, string | null> = {
  anthropic: null,
  openai: null,
  gemini:
    'Google qoidasi: Gemini API faqat 18 yoshdan kattalar uchun va 18 yoshgacha bo‘lganlar foydalanadigan xizmatlarda ishlatilmasligi kerak — sinab ko‘rish uchun mos, o‘quvchilar bilan doimiy ishlatishdan oldin hisobga oling. Bepul tarifda yuborilgan matnni Google mahsulotlarini yaxshilash uchun ishlatishi va xodimlari o‘qishi mumkin.',
  groq: 'Groq so‘rovlarni odatda saqlamaydi (nosozlik va suiiste’molni tekshirish uchun 30 kungacha log bo‘lishi mumkin; «Zero Data Retention» bilan o‘chiriladi). O‘quvchilar bilan ishlatishdan oldin Groq shartlarini o‘qib chiqing.',
};

/** Services that can read PDF/photo imports (Groq answers questions only — it reads no documents). */
export const AI_DOCUMENT_READERS: readonly AiProviderName[] = ['anthropic', 'openai', 'gemini'];

/** Gemini's spare free model: a free-tier limit (or a model without a free tier) moves the question there once. */
export const GEMINI_FREE_SPARE_MODEL = 'gemini-3.5-flash-lite';

/**
 * Where a key is made, and what is free (checked 2026-11 on the providers' pages — limits change; the
 * administrator sees the real limit in the error when it is reached).
 */
export const AI_KEY_PAGE: Record<AiProviderName, { url: string; free: string | null }> = {
  anthropic: { url: 'https://platform.claude.com/', free: null },
  openai: { url: 'https://platform.openai.com/api-keys', free: null },
  gemini: { url: 'https://aistudio.google.com/apikey', free: 'Bepul tarif: gemini-3.8-flash, gemini-3.5-flash-lite (kunlik va daqiqalik limit bilan)' },
  groq: { url: 'https://console.groq.com/keys', free: 'Bepul tarif: openai/gpt-oss-120b — daqiqasiga 30, kuniga 1 000 so‘rov' },
};

/**
 * .env files a program reads, most specific first: its own folder (server/.env, bot/.env — the npm
 * scripts start each program from there), then the project root's. A value in an earlier file wins;
 * the root file fills in whatever the program's own file does not set.
 */
export function envFileCandidates(cwd: string, projectRoot: string): string[] {
  return [...new Set([resolve(cwd, '.env'), resolve(projectRoot, '.env')])];
}

/**
 * Parses a .env file with Node's own parser, also accepting what Windows editors write: a UTF-8
 * byte-order mark (Notepad "UTF-8 with BOM", PowerShell 5 `Set-Content -Encoding UTF8`) — which
 * would otherwise become part of the first variable's name — and CRLF line endings.
 */
export function readEnvFile(path: string): Record<string, string> {
  const parsed = parseDotenv(
    readFileSync(path, 'utf8')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n/g, '\n'),
  );
  return Object.fromEntries(Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === 'string'));
}

/** Loads a .env file into `target` without overriding values that are already set. */
export function loadEnvFile(path: string, target: NodeJS.ProcessEnv = process.env): void {
  for (const [key, value] of Object.entries(readEnvFile(path))) {
    if (target[key] === undefined) target[key] = value;
  }
}

/** Loads every existing candidate (most specific first) and returns the files that were read. */
export function loadEnvFiles(candidates: string[], target: NodeJS.ProcessEnv = process.env): string[] {
  const loaded = candidates.filter((file) => existsSync(file));
  for (const file of loaded) loadEnvFile(file, target);
  return loaded;
}

/** "claude", "ChatGPT", "google" … → our provider name (null when unknown). */
export function normalizeProvider(name: string | undefined | null): AiProviderName | null {
  const n = (name ?? '').trim().toLowerCase();
  if (!n) return null;
  if (['anthropic', 'claude'].includes(n)) return 'anthropic';
  if (['openai', 'chatgpt', 'gpt', 'open-ai'].includes(n)) return 'openai';
  if (['gemini', 'google', 'google-ai', 'googleai'].includes(n)) return 'gemini';
  if (['groq', 'groqcloud', 'groq-cloud'].includes(n)) return 'groq';
  return null;
}

/**
 * The provider a key belongs to, from its well-known prefix: Anthropic sk-ant-…, Google AIza… or the newer
 * Google AI Studio «auth key» AQ.…, Groq gsk_…, OpenAI sk-….
 */
export function providerOfKey(key: string | undefined | null): AiProviderName | null {
  const k = (key ?? '').trim();
  if (k.startsWith('sk-ant-')) return 'anthropic';
  if (k.startsWith('AIza') || k.startsWith('AQ.')) return 'gemini';
  if (k.startsWith('gsk_')) return 'groq';
  if (k.startsWith('sk-')) return 'openai';
  return null;
}

/** The provider a model id belongs to (claude-…, gpt-…/o…, gemini-…, Groq's «vendor/model»), or null. */
export function providerOfModel(model: string | undefined | null): AiProviderName | null {
  const m = (model ?? '').trim().toLowerCase();
  if (m.startsWith('claude')) return 'anthropic';
  if (m.startsWith('gemini')) return 'gemini';
  if (m.includes('/')) return 'groq';
  if (m.startsWith('gpt') || m.startsWith('chatgpt') || /^o\d/.test(m)) return 'openai';
  return null;
}

const filled = (v: string | undefined) => Boolean(v?.trim());

/**
 * Other names for the same settings — from guides, other projects, earlier versions — copied to
 * ours when ours is not set. Returns what was done (for the check command; never the values).
 *   CLAUDE_API_KEY → ANTHROPIC_API_KEY · CHATGPT_API_KEY → OPENAI_API_KEY
 *   GOOGLE_API_KEY / GOOGLE_AI_API_KEY / GOOGLE_GENAI_API_KEY → GEMINI_API_KEY
 *   AI_API_KEY (+ AI_PROVIDER, or the key's prefix) → that provider's key
 *   AI_MODEL → the model of AI_PROVIDER (or of the provider its name belongs to; Claude by default)
 *   BOT_TOKEN / TELEGRAM_TOKEN / TELEGRAM_USER_BOT_TOKEN → TELEGRAM_BOT_TOKEN (one bot for every role)
 *   APP_BASE_URL → PUBLIC_ORIGIN · WEBHOOK_SECRET → TELEGRAM_WEBHOOK_SECRET (names hosting guides use, e.g. Replit Secrets)
 * There is deliberately no other name for the platform owner's own bot (TELEGRAM_ADMIN_BOT_TOKEN in such
 * guides): it is not BOT_ADMIN_TOKEN, the school administration's role bot (IMPLEMENTATION_PLAN.md).
 */
export function applyEnvAliases(target: NodeJS.ProcessEnv = process.env): string[] {
  const notes: string[] = [];
  const copy = (from: string, to: string, clean: (v: string) => string = (v) => v) => {
    if (filled(target[from]) && !filled(target[to])) {
      target[to] = clean(target[from]!.trim());
      notes.push(`${from} → ${to}`);
    }
  };
  copy('CLAUDE_API_KEY', 'ANTHROPIC_API_KEY');
  copy('CHATGPT_API_KEY', 'OPENAI_API_KEY');
  for (const from of ['GOOGLE_API_KEY', 'GOOGLE_AI_API_KEY', 'GOOGLE_GENAI_API_KEY']) copy(from, 'GEMINI_API_KEY');

  const named = normalizeProvider(target.AI_PROVIDER);
  if (filled(target.AI_API_KEY)) {
    const provider = named ?? providerOfKey(target.AI_API_KEY);
    if (provider) copy('AI_API_KEY', AI_KEY_VAR[provider]);
    else notes.push('AI_API_KEY: qaysi xizmatniki ekani noma’lum — AI_PROVIDER=anthropic|openai|gemini|groq yozing');
  }
  if (filled(target.AI_MODEL)) {
    const provider = named ?? providerOfModel(target.AI_MODEL) ?? 'anthropic';
    copy('AI_MODEL', AI_MODEL_VAR[provider]);
  }
  for (const from of ['BOT_TOKEN', 'TELEGRAM_TOKEN', 'TELEGRAM_USER_BOT_TOKEN']) copy(from, 'TELEGRAM_BOT_TOKEN');
  // The website address without a trailing slash: it is compared with the browser's Origin header.
  copy('APP_BASE_URL', 'PUBLIC_ORIGIN', (v) => v.replace(/\/+$/, ''));
  copy('WEBHOOK_SECRET', 'TELEGRAM_WEBHOOK_SECRET');
  // The director (chief administrator) under the names some guides use.
  copy('ADMIN_BOOTSTRAP_PASSWORD', 'DIRECTOR_PASSWORD');
  copy('ADMIN_BOOTSTRAP_LOGIN', 'DIRECTOR_LOGIN');
  return notes;
}

/** "sk-ant-api03-…xyz" → "sk-ant-…xyz9": enough to recognise a key, useless to anyone else. */
export function maskSecret(value: string | undefined | null): string {
  const v = (value ?? '').trim();
  if (!v) return '';
  if (v.length <= 10) return '•'.repeat(v.length);
  const head = v.startsWith('sk-ant-') ? 'sk-ant-' : v.startsWith('sk-') ? 'sk-' : v.startsWith('AIza') ? 'AIza' : v.startsWith('AQ.') ? 'AQ.' : v.startsWith('gsk_') ? 'gsk_' : v.slice(0, 3);
  return `${head}…${v.slice(-4)}`;
}

/** "123456789:AA…" → "123456789:…wxyz" (the bot id is public anyway; the secret part is not). */
export function maskBotToken(token: string | undefined | null): string {
  const t = (token ?? '').trim();
  const colon = t.indexOf(':');
  if (colon <= 0) return maskSecret(t);
  return `${t.slice(0, colon)}:…${t.slice(-4)}`;
}

/** A token as @BotFather prints it: digits, a colon, 30+ URL-safe characters. */
export const BOT_TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_-]{30,}$/;

// Shapes of secrets inside free text (an error message, a URL like https://api.telegram.org/bot<token>/getMe).
const BOT_TOKEN_IN_TEXT = /(?<!\d)\d{5,15}:[A-Za-z0-9_-]{30,}/g;
const API_KEY_IN_TEXT = /(?<![A-Za-z0-9])(?:sk-ant-|sk-|AIza|AQ\.|gsk_)[A-Za-z0-9_-]{16,}/g;

/**
 * Text that is logged or shown (provider error details, network errors) with every secret masked:
 * the known values given, plus anything shaped like a bot token or an API key. Defence in depth —
 * providers normally do not echo keys, but a proxy or an unusual error might.
 */
export function redactSecrets(text: string, known: readonly (string | undefined | null)[] = []): string {
  let out = text;
  for (const k of known) {
    const v = (k ?? '').trim();
    if (v.length >= 8) out = out.split(v).join(v.includes(':') ? maskBotToken(v) : maskSecret(v));
  }
  return out.replace(BOT_TOKEN_IN_TEXT, (m) => maskBotToken(m)).replace(API_KEY_IN_TEXT, (m) => maskSecret(m));
}
