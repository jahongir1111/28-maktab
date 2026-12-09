/**
 * How fast pages open for real people. Once per full page load this sends three numbers to the platform
 * monitoring (/api/client-metrics → «AI Control Center» → «Sekin sahifalar»):
 * - the largest-contentful-paint time (first-contentful-paint where the browser has no LCP, e.g. Safari);
 * - the load time;
 * - the time to the first byte.
 * Only those numbers and the page path are sent — no identity and nothing typed. The report goes out once,
 * when the page is hidden or 10 s after it loaded, whichever comes first.
 */
const MAX_MS = 120_000;
const clamp = (n) => Math.max(0, Math.min(MAX_MS, Math.round(Number.isFinite(n) ? n : 0)));

export function installVitals() {
  if (typeof window === 'undefined' || typeof performance === 'undefined' || typeof PerformanceObserver === 'undefined') return;
  const path = window.location.pathname.slice(0, 120) || '/';
  let lcp = 0;
  let sent = false;
  let observer = null;
  try {
    observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) lcp = Math.max(lcp, entry.startTime);
    });
    observer.observe({ type: 'largest-contentful-paint', buffered: true });
  } catch {
    observer = null; // no LCP in this browser: first-contentful-paint below
  }

  const send = () => {
    if (sent) return;
    const nav = performance.getEntriesByType('navigation')[0];
    if (!nav || !nav.loadEventEnd) return; // not loaded yet — the timer after «load» tries again
    sent = true;
    observer?.disconnect();
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0;
    const paint = lcp || fcp;
    if (!paint) return; // nothing was painted (a background tab): no honest number to report
    try {
      void fetch('/api/client-metrics', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-m28-csrf': '1' },
        body: JSON.stringify({ path, lcp: clamp(paint), load: clamp(nav.loadEventEnd - nav.startTime), ttfb: clamp(nav.responseStart - nav.startTime) }),
        keepalive: true,
      }).catch(() => undefined);
    } catch {
      // never let measuring break the page
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') send();
  });
  window.addEventListener('pagehide', send);
  const later = () => window.setTimeout(send, 10_000);
  if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
}
