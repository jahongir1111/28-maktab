/**
 * «The page has finished loading» for the browser tests. Playwright's 'networkidle' never comes on
 * signed-in pages any more: the live-updates stream (/api/events) stays open by design. Instead:
 * the load event, then no other request in flight for `quietMs`.
 *
 * Requests are followed through the Chrome DevTools Protocol, because only it says which document
 * sent each request (its loader). When a new document replaces the old one, the browser cancels
 * whatever the old document still had in flight — and Chromium 153 reports those cancelled
 * requests neither as finished nor as failed, on the protocol or in Playwright. Worse, the old
 * document keeps sending requests (seen: /api/setup, /api/admin/stats and two script chunks of a
 * page that was still starting after the sign-in) until the new document commits. So when the main
 * frame commits a new document, every request that the new document did not send is dropped.
 * Same-document navigations (history.pushState) change nothing: the document stays.
 */
const trackers = new WeakMap();

/** Not a «page is loading» request: the live-updates stream stays open on purpose. */
// /api/chat/delivered: a background acknowledgment (the chat's second tick). The tracker was seen keeping one «open»
// that the server had answered in a few ms on a connection the browser then reused (chat E2E, TEST_REPORT 49).
const ignored = (url) => url.includes('/api/events') || url.includes('/api/chat/delivered') || url.startsWith('data:') || url.startsWith('blob:');

/**
 * Other engines (WebKit — Safari): no DevTools Protocol, so Playwright's own request events. The
 * request that loads a new document in the main frame is numbered; when that document commits,
 * whatever was sent before it (by the old document) is dropped, as above. Same-document navigations
 * send no document request, so they drop nothing.
 */
function trackWithEvents(page, open) {
  let seq = 0;
  let documentRequest = 0;
  page.on('request', (r) => {
    seq += 1;
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) documentRequest = seq;
    if (!ignored(r.url())) open.set(r, { url: r.url(), seq });
  });
  const done = (r) => open.delete(r);
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return;
    for (const [r, info] of open) if (info.seq < documentRequest) open.delete(r);
  });
}

/** Call once right after creating the page, before its first navigation — and await it. */
export async function trackRequests(page) {
  const open = new Map(); // DevTools request id (Chromium) or Playwright request (other engines) → { url, … }
  trackers.set(page, open);
  if (page.context().browser()?.browserType().name() !== 'chromium') {
    trackWithEvents(page, open);
    return page;
  }
  const cdp = await page.context().newCDPSession(page);
  cdp.on('Network.requestWillBeSent', (e) => {
    // A redirect reuses the request id: the request is still the same one, still in flight.
    if (!ignored(e.request.url)) open.set(e.requestId, { url: e.request.url, loaderId: e.loaderId });
  });
  const done = (e) => open.delete(e.requestId);
  cdp.on('Network.loadingFinished', done);
  cdp.on('Network.loadingFailed', done);
  cdp.on('Page.frameNavigated', (e) => {
    if (e.frame.parentId) return; // an iframe: the page's document stays
    // A new document in the main frame (same-document navigations come as navigatedWithinDocument).
    // Only its own requests — the document request itself so far — are still alive.
    for (const [id, r] of open) if (r.loaderId !== e.frame.loaderId) open.delete(id);
  });
  await Promise.all([cdp.send('Network.enable'), cdp.send('Page.enable')]);
  return page;
}

export async function waitForQuiet(page, { quietMs = 500, timeout = 30_000 } = {}) {
  await page.waitForLoadState('load', { timeout });
  const open = trackers.get(page);
  if (!open) throw new Error('waitForQuiet: trackRequests(page) was not awaited for this page');
  const end = Date.now() + timeout;
  let quietSince = Date.now();
  for (;;) {
    if (open.size > 0) quietSince = Date.now();
    else if (Date.now() - quietSince >= quietMs) return;
    if (Date.now() > end)
      throw new Error(
        `waitForQuiet: still loading ${[...open.values()]
          .slice(0, 3)
          .map((r) => r.url)
          .join(', ')}`,
      );
    await page.waitForTimeout(50);
  }
}
