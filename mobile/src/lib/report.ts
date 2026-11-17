import { API_CONFIGURED, API_URL } from './config';

/** At most this many reports per app run; the same message is sent once. */
const MAX_REPORTS = 5;
const sent = new Set<string>();

/**
 * Sends an unexpected app error to the director's «Tizim monitoringi» (no personal data: only the
 * message, the first lines of the stack and the screen path; the server masks secret-looking text).
 * Never throws.
 */
export function reportError(err: unknown, screen?: string): void {
  try {
    if (!API_CONFIGURED || sent.size >= MAX_REPORTS) return;
    const e = err as { message?: unknown; name?: unknown; stack?: unknown } | null;
    const name = typeof e?.name === 'string' && e.name !== 'Error' ? `${e.name}: ` : '';
    const message = (typeof e?.message === 'string' && e.message ? `${name}${e.message}` : String(err)).slice(0, 1000);
    if (!message || sent.has(message)) return;
    sent.add(message);
    const stack = typeof e?.stack === 'string' ? e.stack.split('\n').slice(0, 8).join('\n').slice(0, 4000) : null;
    void fetch(`${API_URL}/api/client-errors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-m28-csrf': '1' },
      body: JSON.stringify({ source: 'mobile', message, stack, url: screen ?? null }),
    }).catch(() => undefined);
  } catch {
    // ignore
  }
}

type GlobalHandler = (error: unknown, isFatal?: boolean) => void;
type ErrorUtilsShape = { getGlobalHandler: () => GlobalHandler; setGlobalHandler: (h: GlobalHandler) => void };

let installed = false;

/** Reports uncaught JavaScript errors too (the default handler — red screen / crash — still runs). */
export function installErrorReporting(): void {
  if (installed) return;
  installed = true;
  const utils = (globalThis as { ErrorUtils?: ErrorUtilsShape }).ErrorUtils;
  if (!utils) return;
  const previous = utils.getGlobalHandler();
  utils.setGlobalHandler((error, isFatal) => {
    reportError(error);
    previous(error, isFatal);
  });
}
