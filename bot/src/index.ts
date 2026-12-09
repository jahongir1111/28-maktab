import Fastify from 'fastify';
import { startAiKeySync } from '@m28/core/services/ai-keys.js';
import { pool } from '@m28/core/db/index.js';
import { runMigrations } from '@m28/core/db/migrate.js';
import { exitWithDevParent } from '@m28/core/lib/dev-parent.js';
import { reportStartupError } from '@m28/core/lib/startup.js';
import { jobsStatus } from '@m28/core/services/reminders.js';
import { ensureUploadRoot, UPLOAD_ROOT } from '@m28/core/lib/storage.js';
import { aiConfiguredProviders } from '@m28/core/config.js';
import { DOCUMENT_READERS } from '@m28/core/ai/extract.js';
import { AI_PROVIDER_SHORT } from '@m28/core/lib/env-files.js';
import { env } from './config.js';
import { startBotJobs } from './jobs.js';
import { listenForNotifications, type Listener } from './notify.js';
import { botSummary, deliverToTelegram, generalSummary, retryPendingTelegram, startBots, stopBots } from './registry.js';
import { platformBotSummary, startPlatformBot, stopPlatformBot } from './platform-bot.js';

/**
 * 28-Global maktab Telegram bots — a separate process from the website/API (server/). Both use the same
 * PostgreSQL database and the same upload directory; notifications created by the website reach
 * this process through PostgreSQL LISTEN/NOTIFY.
 */
async function main() {
  await runMigrations();
  try {
    await ensureUploadRoot();
  } catch (err) {
    throw new Error(`Upload directory is not writable (${UPLOAD_ROOT}): ${err instanceof Error ? err.message : err}`);
  }

  // Small HTTP server: /health (Docker healthcheck, monitoring) and, in webhook mode, Telegram webhooks.
  const http = Fastify({ logger: false, trustProxy: true });
  let listener: Listener | null = null;
  // Problems are plain-language descriptions (never tokens): npm run dev shows them in its summary.
  http.get('/health', async () => ({
    ok: true,
    mode: env.TELEGRAM_MODE,
    listening: listener?.listening ?? false,
    bots: botSummary().map(({ error, ...b }) => ({ ...b, problem: error })),
    // The fifth bot — help, accounts and access (TELEGRAM_BOT_TOKEN while every role has its own bot).
    general: generalSummary(),
    // The Premium and Super Admin bot (@super_adminuz_bot; TELEGRAM_ADMIN_BOT_TOKEN) — state only, never the token.
    platform: (({ error, ...b }) => ({ ...b, problem: error }))(platformBotSummary()),
    // Background work of the bot process: each job's last run and result (messages cleaned of secrets).
    jobs: jobsStatus(),
  }));
  // Behind a hosting panel the bot shares the website's address under /api/telegram/webhook (cPanel/Passenger
  // sub-URI): a bare «alive» answer there for a keep-alive or uptime check. It is public, so nothing about the bots.
  http.get('/api/telegram/webhook/health', async () => ({ ok: true }));
  // AI keys entered in the admin panel (sealed in the database): the bot reads PDF/photo imports with them too.
  startAiKeySync();
  await startBots(http); // registers webhook routes, so it runs before listen()
  await startPlatformBot(http);
  await http.listen({ host: env.BOT_HOST, port: env.BOT_PORT });
  console.log(`[bot] http on ${env.BOT_HOST}:${env.BOT_PORT} (/health${env.TELEGRAM_MODE === 'webhook' ? ', /api/telegram/webhook/<role>' : ''})`);
  // Which AI services can read PDF/photo imports sent to the administration bot (names only, never keys).
  const readers = aiConfiguredProviders()
    .filter((p) => DOCUMENT_READERS.includes(p))
    .map((p) => AI_PROVIDER_SHORT[p]);
  console.log(
    `[bot] PDF/rasm importi: ${env.AI_ENABLED === 'off' ? 'o‘chiq (AI_ENABLED=off)' : readers.length ? `AI orqali o‘qiladi — kaliti bor: ${readers.join(', ')}` : 'o‘chiq — AI kaliti yo‘q (Excel/CSV ishlaydi)'}`,
  );

  if (env.TELEGRAM_MODE !== 'off') listener = listenForNotifications(deliverToTelegram, retryPendingTelegram);
  const stopJobs = startBotJobs();

  // Runs once even if the signal arrives twice (Ctrl+C twice, a process manager and the shell both).
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[bot] ${signal} received, shutting down`);
    stopJobs();
    await listener?.stop();
    await stopBots().catch(() => undefined);
    await stopPlatformBot().catch(() => undefined);
    await http.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  exitWithDevParent(() => shutdown('npm run dev ended'));
}

main().catch((err: unknown) => {
  reportStartupError('fatal', err, { databaseUrl: env.DATABASE_URL, port: env.BOT_PORT, portVar: 'BOT_PORT' });
  process.exit(1);
});
