/**
 * Messages the two purpose bots send on their own (telegram_outbox): «linked» from the account bot,
 * order updates from the Premium bot. Oldest first, a few per sweep; a failure is retried on the next
 * sweep, up to 5 times — a blocked bot or an unknown chat is not retried.
 */
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Api } from 'grammy';
import { db } from '@m28/core/db/index.js';
import { telegramOutbox } from '@m28/core/db/schema.js';
import type { BotPurpose } from '@m28/core/services/telegram-identity.js';

export const OUTBOX_MAX_ATTEMPTS = 5;
const busy = new Set<BotPurpose>();

export async function flushOutbox(purpose: BotPurpose, api: Api): Promise<number> {
  if (busy.has(purpose)) return 0; // the previous sweep is still sending
  busy.add(purpose);
  try {
    const rows = await db
      .select()
      .from(telegramOutbox)
      .where(and(eq(telegramOutbox.bot, purpose), isNull(telegramOutbox.sentAt), isNull(telegramOutbox.failedAt)))
      .orderBy(asc(telegramOutbox.createdAt))
      .limit(25);
    let sent = 0;
    for (const row of rows) {
      try {
        await api.sendMessage(row.chatId, row.text, { parse_mode: 'HTML', ...(row.replyMarkup ? { reply_markup: row.replyMarkup as never } : {}) });
        await db
          .update(telegramOutbox)
          .set({ sentAt: new Date(), attempts: row.attempts + 1, lastError: null })
          .where(eq(telegramOutbox.id, row.id));
        sent++;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const permanent = /\b(403|400)\b|blocked|chat not found|deactivated/i.test(message);
        const attempts = row.attempts + 1;
        await db
          .update(telegramOutbox)
          .set({ attempts, lastError: message.slice(0, 300), ...(permanent || attempts >= OUTBOX_MAX_ATTEMPTS ? { failedAt: new Date() } : {}) })
          .where(eq(telegramOutbox.id, row.id));
        console.error(`[bot:outbox] ${purpose} #${row.id}: ${message.slice(0, 200)}`);
      }
    }
    return sent;
  } finally {
    busy.delete(purpose);
  }
}
