import { env } from './config.js';
import { buildApp } from './app.js';
import { pool } from '@m28/core/db/index.js';
import { runMigrations } from '@m28/core/db/migrate.js';
import { exitWithDevParent } from '@m28/core/lib/dev-parent.js';
import { reportStartupError } from '@m28/core/lib/startup.js';
import { hasActiveAdmin } from '@m28/core/services/setup.js';
import { applyDirector, describeDirector } from '@m28/core/services/director.js';
import { applyPlatformOwner, describePlatformOwner } from '@m28/core/services/platform-owner.js';
import { ensureUploadRoot, UPLOAD_ROOT } from '@m28/core/lib/storage.js';
import { startJobs } from './jobs.js';
import { startAiWorker } from './ai-worker.js';
import { startupAiCheck } from '@m28/core/services/ai-monitor.js';
import { startAiKeySync } from '@m28/core/services/ai-keys.js';
import { setupCode } from './setup.js';
import { recordError } from '@m28/core/services/monitoring.js';
import { assertSchoolsIsolated } from '@m28/core/services/schools.js';

/** API server + website. The Telegram bots run as a separate process: see bot/. */
async function main() {
  await runMigrations();
  // Several active schools need the database to keep them apart (docs/MULTI_SCHOOL.md).
  await assertSchoolsIsolated();
  // The director from server/.env (DIRECTOR_PASSWORD) — before the website answers, so the first-run
  // page is not offered when the director account is created here. A problem never stops the website.
  await applyDirector({ login: env.DIRECTOR_LOGIN, password: env.DIRECTOR_PASSWORD, fullName: env.DIRECTOR_NAME })
    .then((result) => {
      const line = describeDirector(result);
      if (line) console.log(line);
    })
    .catch((err: unknown) => console.error('[direktor] o‘rnatilmadi:', err instanceof Error ? err.message : err));
  // The platform owner (SUPER_ADMIN) from SUPER_ADMIN_* settings; a problem never stops the website.
  await applyPlatformOwner({ login: env.SUPER_ADMIN_LOGIN, password: env.SUPER_ADMIN_PASSWORD, fullName: env.SUPER_ADMIN_NAME })
    .then((result) => {
      const line = describePlatformOwner(result);
      if (line) console.log(line);
    })
    .catch((err: unknown) => console.error('[platforma] o‘rnatilmadi:', err instanceof Error ? err.message : err));
  try {
    await ensureUploadRoot();
  } catch (err) {
    throw new Error(`Upload directory is not writable (${UPLOAD_ROOT}): ${err instanceof Error ? err.message : err}`);
  }
  const app = await buildApp({ logger: true });
  // AI keys entered in the admin panel (sealed in the database) — read into memory before the first answer.
  const stopAiKeySync = startAiKeySync();
  // Errors outside a request (timers, background work) are recorded too.
  process.on('unhandledRejection', (reason) => {
    console.error('[site] unhandled rejection:', reason instanceof Error ? reason.message : reason);
    void recordError('server', reason, { path: 'background' });
  });
  await app.listen({ host: env.HOST, port: env.PORT });
  const stopJobs = startJobs();
  // «Ziyo» questions from the Telegram bot are answered here (the bot has no AI keys).
  const stopAiWorker = startAiWorker(env.DATABASE_URL);

  // Runs once even if the signal arrives twice (Ctrl+C twice, a process manager and the shell both).
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info(`${signal} received, shutting down`);
    stopJobs();
    await stopAiWorker().catch(() => undefined);
    stopAiKeySync();
    await app.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  exitWithDevParent(() => shutdown('npm run dev ended'));
  // Printed last: from here on Ctrl+C also shuts down cleanly.
  console.log(`[site] tayyor: ${env.PUBLIC_ORIGIN} (tinglayapti ${env.HOST}:${env.PORT})`);
  // No administrator yet: the first one is created in the browser with the code printed here.
  if (!(await hasActiveAdmin())) setupCode();
  // Real connection check of every configured AI provider (in the background, a few tokens each).
  void startupAiCheck().catch((err: unknown) => console.error('[ai] check failed:', err instanceof Error ? err.message : err));
}

main().catch((err: unknown) => {
  reportStartupError('fatal', err, { databaseUrl: env.DATABASE_URL, port: env.PORT, portVar: 'PORT' });
  process.exit(1);
});
