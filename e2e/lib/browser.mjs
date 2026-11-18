/**
 * Which browser engine the browser E2E suites drive. Chromium by default; `E2E_BROWSER=webkit` runs
 * Safari's engine (WebKit) instead — the phone-sized pages then also present themselves as iPhone
 * Safari, the way the school's iPhone users open the website and add it to the home screen.
 *
 * WebKit is not installed in every environment: GitHub Actions installs it (`iphone-safari.yml`).
 */
const ENGINES = ['chromium', 'webkit'];

export async function loadBrowser() {
  const pw = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
  const name = process.env.E2E_BROWSER || 'chromium';
  if (!ENGINES.includes(name)) throw new Error(`E2E_BROWSER must be one of ${ENGINES.join(', ')} (got «${name}»)`);
  const iphone = name === 'webkit' ? (pw.devices['iPhone 15'] ?? pw.devices['iPhone 13']) : null;
  return {
    name,
    engine: pw[name],
    /** Context options for one viewport kind; on WebKit phone-sized kinds carry the iPhone's user agent. */
    contextFor(kind) {
      return iphone && kind.isMobile && kind.viewport.width < 600 ? { ...kind, userAgent: iphone.userAgent } : kind;
    },
  };
}
