/**
 * `npm run dev` (scripts/dev.mjs) passes its process id in M28_DEV_PARENT_PID. If that process is
 * gone without having stopped us (killed, its window closed abruptly), stop as well — and stop the
 * `tsx watch` that started us, which would otherwise start us again on the next file change. Without
 * this, a program left running in the background keeps its port, and a second copy of the bots
 * would fight the next one over Telegram updates.
 */
export function exitWithDevParent(stop: () => unknown): void {
  const parent = Number(process.env.M28_DEV_PARENT_PID);
  if (!parent) return;
  const timer = setInterval(() => {
    try {
      process.kill(parent, 0);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EPERM') return; // exists, owned by someone else
      clearInterval(timer);
      try {
        if (process.ppid && process.ppid !== parent) process.kill(process.ppid, 'SIGTERM');
      } catch {
        // The watcher is gone already.
      }
      void Promise.resolve(stop()).finally(() => process.exit(0));
    }
  }, 2000);
  timer.unref();
}
