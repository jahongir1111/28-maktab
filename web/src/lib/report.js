/**
 * Unexpected errors of this page go to the school's monitoring (director → «Tizim monitoringi»):
 * the message, the first stack lines and the page path — never what was typed. At most a few per
 * page load, each message once.
 */
const seen = new Set();
let sent = 0;

export function reportError(err, where) {
  try {
    const message = String(err?.message ?? err ?? 'Noma’lum xato').slice(0, 900);
    if (!message || seen.has(message) || sent >= 5) return;
    seen.add(message);
    sent++;
    void fetch('/api/client-errors', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-m28-csrf': '1' },
      body: JSON.stringify({
        source: 'web',
        message: where ? `${where}: ${message}` : message,
        stack: typeof err?.stack === 'string' ? err.stack.slice(0, 3000) : null,
        url: window.location.pathname,
      }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // never let reporting break the page
  }
}

export function installErrorReporting() {
  window.addEventListener('error', (e) => {
    // Failed images/scripts have no error object; only real script errors are reported.
    if (e.error) reportError(e.error);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    // Expected API refusals (ApiError) are shown to the person, not «errors» of the page.
    if (r && typeof r === 'object' && 'status' in r && 'code' in r) return;
    reportError(r);
  });
}
