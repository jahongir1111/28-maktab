import { listenChannel } from '@m28/core/lib/pg-listen.js';
import { AI_JOBS_CHANNEL, answerAiJob, claimAiJobs, releaseStuckAiJobs } from '@m28/core/services/ai-jobs.js';

/** Questions answered at the same time (each waits on a provider for seconds). */
const MAX_ACTIVE = 4;

let status: () => { running: boolean; listening: boolean; active: number } = () => ({ running: false, listening: false, active: 0 });
/** For the monitoring page: is the queue of the bot's «Ziyo» questions being served right now? */
export const aiWorkerStatus = () => status();

/**
 * Answers «Ziyo» questions queued by the Telegram bot (see core services/ai-jobs.ts): woken up by
 * PostgreSQL NOTIFY, with a sweep every few seconds in case a notification was missed.
 */
export function startAiWorker(databaseUrl: string): () => Promise<void> {
  let active = 0;
  let claiming = false;
  let again = false;

  const pump = async (): Promise<void> => {
    if (claiming) {
      again = true;
      return;
    }
    claiming = true;
    try {
      do {
        again = false;
        const jobs = await claimAiJobs(MAX_ACTIVE - active);
        for (const job of jobs) {
          active++;
          void answerAiJob(job).finally(() => {
            active--;
            void pump();
          });
        }
      } while (again && active < MAX_ACTIVE);
    } catch (err) {
      console.error('[ai] question queue:', err instanceof Error ? err.message : err);
    } finally {
      claiming = false;
    }
  };

  const listener = listenChannel(databaseUrl, AI_JOBS_CHANNEL, () => void pump(), pump, '[ai]');
  status = () => ({ running: true, listening: listener.listening, active });
  const sweep = setInterval(() => void pump(), 5_000);
  const stuck = setInterval(() => void releaseStuckAiJobs().catch(() => undefined), 60_000);
  sweep.unref();
  stuck.unref();
  return async () => {
    clearInterval(sweep);
    clearInterval(stuck);
    status = () => ({ running: false, listening: false, active: 0 });
    await listener.stop();
  };
}
