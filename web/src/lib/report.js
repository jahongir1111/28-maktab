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

/**
 * An error of someone else's script — a browser translator (translate.googleapis.com), an extension — is not this
 * site's error: the director's monitoring and the owner's Doctor would show a problem nobody here can fix.
 */
function foreign(err, filename) {
  const origin = window.location.origin;
  if (filename && !filename.startsWith(origin)) return true;
  const stack = typeof err?.stack === 'string' ? err.stack : '';
  const urls = stack.match(/(?:https?|chrome-extension|moz-extension|safari-web-extension):\/\/[^\s)]+/g) ?? [];
  return urls.length > 0 && urls.every((u) => !u.startsWith(origin));
}

export function installErrorReporting() {
  window.addEventListener('error', (e) => {
    // Failed images/scripts have no error object; only real script errors are reported.
    if (e.error && !foreign(e.error, e.filename)) reportError(e.error);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    // Expected API refusals (ApiError) are shown to the person, not «errors» of the page.
    if (r && typeof r === 'object' && 'status' in r && 'code' in r) return;
    if (foreign(r)) return;
    reportError(r);
  });
}

/**
 * «Xato yoki kamchilik?» — where people write about a problem: the platform maker's Telegram (from
 * «Sayt yaratuvchisi», /api/public/info → credit), with the page and the time in the first message.
 * Nothing is sent by itself; the person's own Telegram opens and they decide what to write.
 */
export function reportLink(credit, where = '') {
  if (!credit?.telegram) return credit?.phone ? `tel:${credit.phone}` : null;
  const page = where || (typeof window !== 'undefined' ? window.location.pathname : '');
  const text = `Salom! 28-Global maktab saytida xato yoki kamchilik topdim.\nSahifa: ${page}\nVaqt: ${new Date().toLocaleString('uz-UZ')}\n\nNima bo‘ldi: `;
  return `https://t.me/${credit.telegram}?text=${encodeURIComponent(text)}`;
}
