/**
 * Which browser engine the browser E2E suites drive. Chromium by default; `E2E_BROWSER=webkit` runs
 * Safari's engine (WebKit) instead — the phone-sized pages then also present themselves as iPhone
 * Safari, the way the school's iPhone users open the website and add it to the home screen.
 *
 * WebKit opens the site over HTTPS (`https-front.mjs`), as the school's server serves it; `E2E_HTTPS=1`
 * does the same with Chromium, `E2E_HTTPS=0` turns it off.
 *
 * WebKit is not installed in every environment: GitHub Actions installs it (`iphone-safari.yml`).
 */
const ENGINES = ['chromium', 'webkit'];

export async function loadBrowser() {
  const pw = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
  const name = process.env.E2E_BROWSER || 'chromium';
  if (!ENGINES.includes(name)) throw new Error(`E2E_BROWSER must be one of ${ENGINES.join(', ')} (got «${name}»)`);
  const iphone = name === 'webkit' ? (pw.devices['iPhone 15'] ?? pw.devices['iPhone 13']) : null;
  const https = (process.env.E2E_HTTPS || (name === 'webkit' ? '1' : '0')) === '1';
  return {
    name,
    engine: pw[name],
    https,
    /**
     * Starts the browser. Over HTTPS Chromium is told to accept the run's certificate everywhere (the
     * service worker's script too, which `ignoreHTTPSErrors` does not cover); WebKit trusts it through
     * the system store, where CI puts the run's certificate authority (`iphone-safari.yml`).
     */
    launch() {
      return pw[name].launch(https && name === 'chromium' ? { args: ['--ignore-certificate-errors'] } : {});
    },
    /** Context options for one viewport kind; on WebKit phone-sized kinds carry the iPhone's user agent. */
    contextFor(kind) {
      const tls = https ? { ignoreHTTPSErrors: true } : {};
      return iphone && kind.isMobile && kind.viewport.width < 600 ? { ...kind, ...tls, userAgent: iphone.userAgent } : { ...kind, ...tls };
    },
  };
}
