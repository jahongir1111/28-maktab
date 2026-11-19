/**
 * The bots in the person's language (lib/languages.ts in core): «Ўзбекча (кирилл)» writes every message,
 * caption, button and pop-up the bot sends in Cyrillic — logins, codes, links and texts that are not Uzbek
 * stay as written (core i18n/cyrillic.ts → toCyrillicText). The choice is the same as on the website and in
 * the app (the profile, PUT /api/me/language) and is changed here with /til.
 *
 * Messages are written in Uzbek Latin in the code and converted when sent, so the menu buttons the person
 * presses come back in Cyrillic: they are turned back into the Latin labels the handlers listen for.
 */
import type { Transformer } from 'grammy';
import { and, eq } from 'drizzle-orm';
import { asPlatform, db } from '@m28/core/db/index.js';
import { telegramAccounts, users } from '@m28/core/db/schema.js';
import { toCyrillicText } from '@m28/core/i18n/cyrillic.js';
import { effectiveLanguage, type LanguageCode } from '@m28/core/lib/languages.js';
import { offeredLanguages } from '@m28/core/services/languages.js';

const TTL_MS = 60_000;
const chats = new Map<number, { lang: LanguageCode; at: number }>();
const schools = new Map<string, { langs: LanguageCode[]; at: number }>();

/** The languages a school offers (cached for a minute: every message asks). */
export async function schoolOffers(schoolId: string | null): Promise<LanguageCode[]> {
  const key = schoolId ?? '';
  const hit = schools.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.langs;
  const langs = await offeredLanguages(schoolId);
  schools.set(key, { langs, at: Date.now() });
  return langs;
}

/** What the bot knows about a private chat's language (set on every update of a linked person). */
export function rememberChat(chatId: number, lang: LanguageCode) {
  if (chats.size > 50_000) chats.clear();
  chats.set(chatId, { lang, at: Date.now() });
}

/** After the person or the school changes the language, the next message asks again. */
export function forgetLanguages() {
  chats.clear();
  schools.clear();
}

/** The language of a private chat (its id is the person's Telegram id): their choice while the school offers it. */
export async function chatLanguage(chatId: number): Promise<LanguageCode> {
  const hit = chats.get(chatId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.lang;
  const [row] = await asPlatform(() =>
    db
      .select({ language: users.language, schoolId: users.schoolId })
      .from(telegramAccounts)
      .innerJoin(users, eq(users.id, telegramAccounts.userId))
      .where(and(eq(telegramAccounts.telegramUserId, chatId), eq(users.isActive, true)))
      .limit(1),
  );
  const lang = row ? effectiveLanguage(row.language, await schoolOffers(row.schoolId)) : 'uz-Latn';
  rememberChat(chatId, lang);
  return lang;
}

// ---------------------------------------------------------------- buttons pressed in Cyrillic

const latinOf = new Map<string, string>();

/** Labels of the reply-keyboard buttons, so a press in Cyrillic reaches the handler of the Latin label. */
export function knowLabels(labels: Iterable<unknown>) {
  for (const l of labels) {
    if (typeof l !== 'string') continue;
    const c = toCyrillicText(l);
    if (c !== l) latinOf.set(c, l);
  }
}

/** The Latin label of a button pressed in Cyrillic (undefined for anything else the person typed). */
export const latinLabel = (text: string): string | undefined => latinOf.get(text);

// ---------------------------------------------------------------- outgoing messages

type Button = string | { text?: unknown; callback_data?: unknown; [k: string]: unknown };
const convertButton = (b: Button, reply: boolean): Button => {
  // A language's own name stays in its own script (the /til choice).
  if (typeof b === 'object' && typeof b.callback_data === 'string' && b.callback_data.startsWith('til:')) return b;
  if (typeof b === 'string') {
    if (reply) knowLabels([b]);
    return toCyrillicText(b);
  }
  if (b && typeof b.text === 'string') {
    if (reply) knowLabels([b.text]);
    return { ...b, text: toCyrillicText(b.text) };
  }
  return b;
};

/** A Bot API payload with its visible texts in Cyrillic (text, caption, buttons, pop-up answers). */
export function cyrillicPayload<P>(payload: P): P {
  if (!payload || typeof payload !== 'object') return payload;
  const p = { ...(payload as Record<string, unknown>) };
  for (const k of ['text', 'caption', 'question'] as const) if (typeof p[k] === 'string') p[k] = toCyrillicText(p[k]);
  const rm = p.reply_markup as { inline_keyboard?: Button[][]; keyboard?: Button[][]; input_field_placeholder?: unknown } | undefined;
  if (rm && typeof rm === 'object') {
    const next: Record<string, unknown> = { ...rm };
    if (Array.isArray(rm.inline_keyboard)) next.inline_keyboard = rm.inline_keyboard.map((row) => row.map((b) => convertButton(b, false)));
    if (Array.isArray(rm.keyboard)) next.keyboard = rm.keyboard.map((row) => row.map((b) => convertButton(b, true)));
    if (typeof rm.input_field_placeholder === 'string') next.input_field_placeholder = toCyrillicText(rm.input_field_placeholder);
    p.reply_markup = next;
  }
  return p as P;
}

/** For bot.api: messages sent to a private chat (replies, notifications, the outbox) in that person's language. */
export const languageTransformer: Transformer = async (prev, method, payload, signal) => {
  const chatId = (payload as { chat_id?: unknown } | undefined)?.chat_id;
  if (typeof chatId === 'number' && chatId > 0 && (await chatLanguage(chatId).catch(() => 'uz-Latn')) === 'uz-Cyrl') return prev(method, cyrillicPayload(payload), signal);
  return prev(method, payload, signal);
};

/** For one update's ctx.api: also what has no chat (the pop-up answer to a button). */
export const cyrillicTransformer: Transformer = (prev, method, payload, signal) => prev(method, cyrillicPayload(payload), signal);
