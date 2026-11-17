import type { LogFn, Logger } from 'pino';

/**
 * pino hook: a browser that leaves while a compressed answer is still streaming is not a server
 * error, but @fastify/compress logs it as one («premature close»). Such entries go to the debug log
 * so the error log (and its alerts) only holds real failures.
 */
export function quietClientAborts(this: Logger, args: Parameters<LogFn>, method: LogFn, level: number) {
  const first = args[0] as unknown;
  const err = first && typeof first === 'object' && 'err' in first ? (first as { err: unknown }).err : first;
  if (level >= 50 && err instanceof Error && err.message === 'premature close') {
    this.debug({ clientAbort: true }, 'client closed the connection before the answer was sent');
    return;
  }
  method.apply(this, args);
}
