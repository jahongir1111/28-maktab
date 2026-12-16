/**
 * Shared browser end-to-end harness: starts server/dist (PRODUCTION build) on a THROWAWAY
 * database it drops and recreates (the name must contain "e2e"), creates a test director, and
 * gives page helpers — sign-in, layout checks with screenshots, imports, JSON probes.
 *
 * Everything it creates is invented test data; the password is TEST-ONLY and lives only in the
 * throwaway database.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { cancelledLoad, loadBrowser } from './browser.mjs';
import { startHttpsFront } from './https-front.mjs';
import { trackRequests, waitForQuiet } from './settle.mjs';

/** Which script wrote a console message (file and line), to tell the app's own errors from the browser's. */
const where = (m) => {
  const { url, lineNumber } = m.location();
  return url ? ` (${url.split('/').pop()}:${lineNumber})` : '';
};

export const VIEWPORTS = {
  phone320: { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  tablet: { viewport: { width: 768, height: 1024 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  desktop: { viewport: { width: 1366, height: 860 } },
  wide: { viewport: { width: 1920, height: 1080 } },
};

export async function createHarness({ root, db, out, adminLogin = 'direktor', adminName = 'Rahimova Dilnoza', adminPassword, newPassword, extraEnv = {} }) {
  const kit = await loadBrowser();
  mkdirSync(out, { recursive: true });
  const passed = [];
  const problems = [];
  const check = (ok, label, detail = '') => {
    if (ok) passed.push(label);
    else problems.push(`${label}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ${ok ? '✓' : '✗'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
    return ok;
  };

  const work = mkdtempSync(join(tmpdir(), 'm28-e2e-files-'));
  const file = (name, data) => {
    const p = join(work, name);
    writeFileSync(p, data);
    return p;
  };
  const csv = (rows) => rows.map((r) => r.join(';')).join('\n');

  // ---------------- server ----------------
  const freePort = () =>
    new Promise((res) => {
      const s = createServer();
      s.listen(0, '127.0.0.1', () => {
        const { port: p } = s.address();
        s.close(() => res(p));
      });
    });
  const port = await freePort();
  // The browser uses "localhost" (a secure context, so the production cookie flags work over http in
  // Chromium); WebKit goes through HTTPS, as on the school's server (https-front.mjs).
  const frontPort = kit.https ? await freePort() : null;
  const BASE = frontPort ? `https://localhost:${frontPort}` : `http://localhost:${port}`;
  let front = null;
  const uploads = mkdtempSync(join(tmpdir(), 'm28-e2e-uploads-'));
  // The platform owner (SUPER_ADMIN), created by the server at start (protected settings) — Premium, the card,
  // receipts, tariffs and AI providers are the owner's (2026-12-15). TEST-ONLY password.
  const owner = { login: 'qa-egasi', password: 'TEST-ONLY-Owner-Harness1', name: 'Platforma Egasi' };
  const env = {
    SUPER_ADMIN_LOGIN: owner.login,
    SUPER_ADMIN_PASSWORD: owner.password,
    SUPER_ADMIN_NAME: owner.name,
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    ...(process.env.TZ ? { TZ: process.env.TZ } : {}),
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: String(port),
    DATABASE_URL: db,
    PUBLIC_ORIGIN: BASE,
    UPLOAD_DIR: uploads,
    BACKUP_HOUR: 'off',
    BACKUP_DIR: join(uploads, '..', `${uploads.split('/').pop()}-backups`),
    ANTHROPIC_API_KEY: '',
    AI_ENABLED: 'off',
    // A test may point the AI providers at a local stand-in (TEST-ONLY keys).
    ...extraEnv,
  };
  let serverLog = '';
  let server;
  let browser;
  const contexts = [];

  async function resetDatabase() {
    const name = new URL(db).pathname.slice(1);
    if (!/e2e/.test(name)) throw new Error(`Refusing to reset "${name}": the database name must contain "e2e"`);
    const adminUrl = new URL(db);
    adminUrl.pathname = '/postgres';
    const c = new pg.Client({ connectionString: adminUrl.toString() });
    await c.connect();
    await c.query(`drop database if exists "${name}" with (force)`);
    await c.query(`create database "${name}"`);
    await c.end();
  }

  async function startServer() {
    server = spawn(process.execPath, ['server/dist/index.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    server.stdout.on('data', (d) => (serverLog += d));
    server.stderr.on('data', (d) => (serverLog += d));
    const deadline = Date.now() + 30_000;
    for (;;) {
      try {
        if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return;
      } catch {
        // not listening yet
      }
      if (server.exitCode !== null || Date.now() > deadline) throw new Error(`server did not start:\n${serverLog.slice(-2000)}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  async function createAdmin() {
    const p = spawn(process.execPath, ['packages/core/dist/scripts/create-admin.js', '--login', adminLogin, '--name', adminName], {
      cwd: root,
      env: { ...env, ADMIN_PASSWORD: adminPassword },
    });
    let o = '';
    p.stdout.on('data', (d) => (o += d));
    p.stderr.on('data', (d) => (o += d));
    const code = await new Promise((r) => p.on('exit', r));
    if (code !== 0) throw new Error(`create-admin failed: ${o}`);
  }

  async function start() {
    await resetDatabase();
    await startServer();
    if (frontPort) front = await startHttpsFront(port, frontPort);
    await createAdmin();
    browser = await kit.launch();
  }

  // ---------------- browser helpers ----------------
  async function newPage(kind = 'desktop', theme = 'light') {
    const ctx = await browser.newContext({ ...kit.contextFor(VIEWPORTS[kind]), locale: 'uz-UZ', acceptDownloads: true });
    contexts.push(ctx);
    await ctx.addInitScript((t) => {
      try {
        if (!sessionStorage.getItem('e2e-theme-set')) {
          localStorage.setItem('m28-theme', t);
          sessionStorage.setItem('e2e-theme-set', '1');
        }
      } catch {}
    }, theme);
    const page = await ctx.newPage();
    await trackRequests(page);
    page.on('console', (m) => {
      // Failed HTTP loads are judged by the response listener (which knows deliberate probes).
      if (m.type() !== 'error' || m.text().startsWith('Failed to load resource') || cancelledLoad({ message: m.text() }, BASE)) return;
      problems.push(`[console ${kind}/${theme}] ${m.text().slice(0, 200)} @ ${page.url()}${where(m)}`);
    });
    page.on('pageerror', (e) => {
      if (!cancelledLoad(e, BASE)) problems.push(`[pageerror ${kind}/${theme}] ${e.message.slice(0, 200)} @ ${page.url()}`);
    });
    page.on('response', (r) => {
      const h = r.request().headers();
      const expected = h['x-e2e-probe'] === '1' || page.__expectedStatus?.has(r.status());
      if (r.status() >= 500 || (r.status() >= 400 && !expected))
        problems.push(`[${r.status()} ${kind}/${theme}] ${r.request().method()} ${r.url().replace(BASE, '')} @ ${page.url().replace(BASE, '')}`);
    });
    return page;
  }

  /** Run `fn` while the given HTTP error statuses are expected (a refusal the test provokes on purpose). */
  async function expecting(page, statuses, fn) {
    page.__expectedStatus = new Set(statuses);
    try {
      return await fn();
    } finally {
      await waitForQuiet(page).catch(() => undefined);
      page.__expectedStatus = undefined;
    }
  }

  /** GET through the signed-in page (same cookies and origin as the app). */
  async function fetchInfo(page, url, asText = false) {
    return page.evaluate(
      async ({ url: u, asText: t }) => {
        const r = await fetch(u, { headers: { 'x-e2e-probe': '1' } });
        const buf = new Uint8Array(await r.arrayBuffer());
        return {
          status: r.status,
          type: r.headers.get('content-type') ?? '',
          disposition: r.headers.get('content-disposition') ?? '',
          head: String.fromCharCode(...buf.slice(0, 5)),
          size: buf.length,
          text: t ? new TextDecoder().decode(buf) : null,
        };
      },
      { url, asText },
    );
  }
  const getJson = (page, url) => page.evaluate(async (u) => (await fetch(u, { headers: { 'x-e2e-probe': '1' } })).json(), url);

  async function login(page, user, password) {
    await page.goto(`${BASE}/login`);
    await page.fill('#login', user);
    await page.fill('#password', password);
    await page.click('form button[type=submit]');
    await page.waitForURL(/\/(app|change-password)/, { timeout: 15_000 });
    // The app finishes loading before the next step: navigating at once cancels its half-loaded code, which
    // Safari reports as «Importing a module script failed» (a test artefact, not something a person meets).
    await settle(page);
  }

  async function firstLogin(page, user, temp) {
    await login(page, user, temp);
    check(page.url().includes('change-password'), `${user}: a temporary password must be changed first`);
    await page.fill('#cur', temp);
    await page.fill('#new', newPassword);
    await page.fill('#rep', newPassword);
    await page.click('form button[type=submit]');
    await page.waitForURL(/\/app$/, { timeout: 15_000 });
    await settle(page);
  }

  async function settle(page) {
    await waitForQuiet(page);
    await page.waitForFunction(() => !document.querySelector('.skeleton, .spinner'), null, { timeout: 15_000 }).catch(() => undefined);
  }

  /** Layout check (no element wider than the viewport outside a scroller) + full-page screenshot. */
  async function inspect(page, name) {
    await settle(page);
    await page.waitForTimeout(400);
    const offenders = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const res = [];
      for (const el of document.body.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || r.right <= vw + 1) continue;
        if (getComputedStyle(el).position === 'fixed' && el.closest('[aria-hidden="true"], [inert]')) continue;
        let a = el.parentElement;
        let contained = false;
        while (a && a !== document.body && a !== document.documentElement) {
          if (getComputedStyle(a).overflowX !== 'visible' && a.getBoundingClientRect().right <= vw + 1) {
            contained = true;
            break;
          }
          a = a.parentElement;
        }
        if (!contained) res.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} right=${Math.round(r.right)}`);
      }
      return { vw, out: res.slice(0, 4) };
    });
    check(offenders.out.length === 0, `${name}: nothing wider than the viewport`, `vw=${offenders.vw}: ${offenders.out.join(', ')}`);
    await page.screenshot({ path: join(out, `${name}.png`), fullPage: true });
  }

  async function visible(locator, timeout = 10_000) {
    return locator
      .first()
      .waitFor({ timeout })
      .then(() => true)
      .catch(() => false);
  }

  async function visit(page, path, name, expectText) {
    await page.goto(`${BASE}${path}`);
    await settle(page);
    if (expectText) check(await visible(page.getByText(expectText, { exact: false })), `${name}: shows "${expectText}"`);
    await inspect(page, name);
  }

  const btn = (page, name, exact = true) => page.getByRole('button', { name, exact });

  /** Upload a file on the Import page and check the preview totals; `commit` saves it. Returns the job id. */
  async function importFile(page, kindLabel, path, expect, { commit = true } = {}) {
    await page.goto(`${BASE}/app/import`);
    await settle(page);
    await page.locator('button.kind', { hasText: kindLabel }).click();
    await page.locator('input[type=file]').first().setInputFiles(path);
    await btn(page, 'Tekshirish').click();
    await page
      .locator('.totals')
      .first()
      .waitFor({ timeout: 20_000 })
      .catch(async (e) => {
        const shown = await page.locator('.alert-error, [role=alert]').allInnerTexts();
        throw new Error(`no preview for ${path.split('/').pop()}: ${shown.join(' | ') || e.message}`);
      });
    const totals = (await page.locator('.totals').first().innerText()).replace(/\s+/g, ' ');
    check(
      expect.every((e) => totals.includes(e)),
      `import ${kindLabel} (${path.split('/').pop()}): preview ${expect.join(', ')}`,
      totals,
    );
    const { items } = await getJson(page, '/api/admin/imports?limit=1');
    if (!commit) return items[0].id;
    await btn(page, 'Tasdiqlash va saqlash').click();
    await page
      .getByText(/^Saqlandi/)
      .first()
      .waitFor({ timeout: 30_000 });
    const after = (await getJson(page, '/api/admin/imports?limit=1')).items;
    check(after[0]?.status === 'committed', `import ${kindLabel}: committed`, after[0]?.status);
    return after[0].id;
  }

  /** Temporary passwords of accounts created by imports (downloadable for one hour after commit). */
  async function importCredentials(page, jobIds) {
    const creds = new Map();
    for (const id of jobIds) {
      const r = await fetchInfo(page, `/api/admin/imports/${id}/credentials.csv`, true);
      check(r.status === 200 && r.type.startsWith('text/csv'), `credentials CSV of import ${id.slice(0, 8)} downloads`, `${r.status} ${r.type}`);
      for (const line of (r.text ?? '').replace(/^﻿/, '').split(/\r?\n/).slice(1).filter(Boolean)) {
        const [fullName, , , loginName, password] = line.split(';');
        creds.set(fullName, { login: loginName, password });
      }
    }
    return creds;
  }

  async function finish(title) {
    for (const c of contexts) await c.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
    await front?.close().catch(() => undefined);
    server?.kill('SIGTERM');
    rmSync(work, { recursive: true, force: true });
    rmSync(uploads, { recursive: true, force: true });
    rmSync(env.BACKUP_DIR, { recursive: true, force: true });
    const errors = serverLog.split('\n').filter((l) => /"level":(50|60)/.test(l));
    if (errors.length) problems.push(`server logged ${errors.length} error(s): ${errors[0].slice(0, 300)}`);
    writeFileSync(join(out, 'results.json'), JSON.stringify({ passed, problems }, null, 2));
    console.log(`\n${title}: ${passed.length} passed, ${problems.length} problems`);
    if (problems.length) {
      console.log(problems.map((x) => `  - ${x}`).join('\n'));
      process.exitCode = 1;
    }
  }

  return {
    BASE,
    out,
    /** The server's upload folder — a test that calls core services in-process must use the same one. */
    uploads,
    check,
    problems,
    passed,
    file,
    csv,
    start,
    finish,
    newPage,
    expecting,
    fetchInfo,
    getJson,
    login,
    firstLogin,
    owner,
    /** Signs the platform owner in on this page. */
    ownerLogin: (page) => login(page, owner.login, owner.password),
    settle,
    inspect,
    visible,
    visit,
    btn,
    importFile,
    importCredentials,
  };
}
