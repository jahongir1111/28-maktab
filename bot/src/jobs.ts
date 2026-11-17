import { lt } from 'drizzle-orm';
import { asPlatform, db } from '@m28/core/db/index.js';
import { forEachSchool } from '@m28/core/services/schools.js';
import { telegramProcessedUpdates } from '@m28/core/db/schema.js';
import { BOT_HEARTBEAT_MS, touchBotStatus } from '@m28/core/services/bots.js';
import { every, sendDeadlineReminders } from '@m28/core/services/reminders.js';
import { flushAccountOutbox, retryPendingTelegram } from './registry.js';
import { flushPremiumOutbox } from './platform-bot.js';
import { expireStalePaymentRequests } from '@m28/core/services/payment-requests.js';

/** Background jobs of the bot process. */
export function startBotJobs(): () => void {
  const stops = [
    // Catches anything the LISTEN channel missed (bot restarted, connection dropped) and retries failures.
    every('telegram-sweep', 30_000, retryPendingTelegram),
    // «Linked» / «unlinked» from the account bot (telegram_outbox).
    every('account-outbox', 5_000, flushAccountOutbox),
    // Order results from the Premium bot; orders left without a receipt for a day expire.
    every('premium-outbox', 5_000, flushPremiumOutbox),
    // Every school's orders (only an update by age): platform mode.
    every('premium-expiry', 10 * 60_000, () => asPlatform(() => expireStalePaymentRequests()), { now: true }),
    // Lets the website's admin panel see that this process is alive.
    every('heartbeat', BOT_HEARTBEAT_MS, touchBotStatus),
    // Also scheduled by the API server; dedupe keys make running it twice harmless.
    every('deadline', 30 * 60_000, () => forEachSchool(() => sendDeadlineReminders())),
    every('cleanup', 3_600_000, () => db.delete(telegramProcessedUpdates).where(lt(telegramProcessedUpdates.processedAt, new Date(Date.now() - 7 * 86_400_000))), { now: true }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
