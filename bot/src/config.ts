import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { env as core, isProd, optionalString, parseEnvOrExit } from '@m28/core/config.js';

/** Settings of the Telegram bot process on top of the shared ones in @m28/core. */
const BotEnv = z.object({
  /**
   * One bot for every role, from @BotFather (also read from BOT_TOKEN / TELEGRAM_TOKEN). Each user
   * gets their own role's menu after linking. A role with its own token below uses that bot instead.
   */
  TELEGRAM_BOT_TOKEN: optionalString,
  /** One bot per role, from @BotFather. Empty = that role uses TELEGRAM_BOT_TOKEN, or is off. */
  BOT_ADMIN_TOKEN: optionalString,
  BOT_TEACHER_TOKEN: optionalString,
  BOT_STUDENT_TOKEN: optionalString,
  BOT_PARENT_TOKEN: optionalString,
  /**
   * The platform owner's own bot (SUPER_ADMIN) — separate from the school's role bots. It answers only in
   * TELEGRAM_ADMIN_CHAT_ID and only to a Telegram account linked to the SUPER_ADMIN (platform-bot.ts).
   */
  TELEGRAM_ADMIN_BOT_TOKEN: optionalString,
  TELEGRAM_ADMIN_CHAT_ID: z
    .string()
    .trim()
    .regex(/^-?\d{1,20}$/, 'Telegram chat id — faqat raqamlar (guruh uchun minus bilan)')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  /** "polling" for local/dev or a single server, "webhook" for production behind HTTPS, "off" to disable. */
  TELEGRAM_MODE: z.enum(['polling', 'webhook', 'off']).default('polling'),
  /** Random secret Telegram echoes in X-Telegram-Bot-Api-Secret-Token. Required in webhook mode. */
  TELEGRAM_WEBHOOK_SECRET: optionalString,
  /** Public HTTPS base URL that reaches this bot process, e.g. https://28maktab.uz (webhook mode). */
  TELEGRAM_WEBHOOK_BASE_URL: optionalString,
  /** Telegram Bot API server. Change only for a self-hosted Bot API server or local testing. */
  TELEGRAM_API_ROOT: z.string().url().default('https://api.telegram.org'),
  /** Small HTTP server of the bot process: /health always, /api/telegram/webhook/<role> in webhook mode. */
  BOT_HOST: z.string().default('0.0.0.0'),
  /**
   * Port of the bot's HTTP server. Default 4100. Under a process manager that assigns the port itself
   * (cPanel/Passenger «Setup Node.js App» sets process.env.PORT, and keeps the process alive only when
   * it listens on that port), BOT_PORT is left unset so this falls back to PORT — then polling runs inside
   * the Passenger-managed process. BOT_PORT, when set, always wins.
   */
  BOT_PORT: z.coerce
    .number()
    .int()
    .positive()
    .default(Number(process.env.PORT) || 4100),
});

function load() {
  const env = { ...core, ...parseEnvOrExit(BotEnv) };
  // Webhook settings matter only once at least one token is configured.
  const anyBot = Boolean(env.TELEGRAM_BOT_TOKEN || env.BOT_ADMIN_TOKEN || env.BOT_TEACHER_TOKEN || env.BOT_STUDENT_TOKEN || env.BOT_PARENT_TOKEN);
  if (env.TELEGRAM_MODE === 'webhook') {
    // On a hosting panel the bots usually share the website's HTTPS address (cPanel: a sub-URI app).
    if (!env.TELEGRAM_WEBHOOK_BASE_URL && env.PUBLIC_ORIGIN.startsWith('https://')) env.TELEGRAM_WEBHOOK_BASE_URL = env.PUBLIC_ORIGIN.replace(/\/+$/, '');
    // No TELEGRAM_WEBHOOK_SECRET: one derived from the bot tokens — only someone who already holds a token could
    // compute it. Hex, so it fits Telegram's [A-Za-z0-9_-] rule. An explicit value still wins.
    const tokens = [env.TELEGRAM_BOT_TOKEN, env.BOT_ADMIN_TOKEN, env.BOT_TEACHER_TOKEN, env.BOT_STUDENT_TOKEN, env.BOT_PARENT_TOKEN, env.TELEGRAM_ADMIN_BOT_TOKEN].filter(Boolean);
    if (!env.TELEGRAM_WEBHOOK_SECRET && tokens.length) env.TELEGRAM_WEBHOOK_SECRET = createHmac('sha256', tokens.join('\n')).update('m28-telegram-webhook').digest('hex');
  }
  if (env.TELEGRAM_MODE === 'webhook' && anyBot && (!env.TELEGRAM_WEBHOOK_SECRET || !env.TELEGRAM_WEBHOOK_BASE_URL)) {
    throw new Error('TELEGRAM_MODE=webhook requires TELEGRAM_WEBHOOK_SECRET and TELEGRAM_WEBHOOK_BASE_URL');
  }
  return env;
}

export const env = load();
export type Env = typeof env;
export { isProd };
