/**
 * Renders the 3D crest (icon-3d.html, Three.js) in headless Chromium and saves it as a transparent PNG (2048²).
 *   node scripts/brand/render-icon.mjs <out.png> [rotateY] [rotateX]
 * Needs: Playwright with Chromium (PLAYWRIGHT_MODULE, as for the E2E tests), opentype.js
 * (OPENTYPE=…/opentype.js/dist/opentype.module.js) and a bold font for the «28» (FONT=…/Poppins-Bold.ttf).
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const [, , out = 'crest.png', ry = '-0.30', rx = '0.07'] = process.argv;
const OPENTYPE = process.env.OPENTYPE;
const FONT = process.env.FONT ?? '/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf';
if (!OPENTYPE) throw new Error('OPENTYPE=…/opentype.js/dist/opentype.module.js (npm i --no-save opentype.js@1)');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.ttf': 'font/ttf' };
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x').pathname;
  let file = null;
  if (url === '/index.html') file = join(ROOT, 'scripts/brand/icon-3d.html');
  else if (url === '/font.ttf') file = FONT;
  else if (url === '/opentype/opentype.module.js') file = OPENTYPE;
  else if (url.startsWith('/three/') && !url.includes('..')) file = join(ROOT, 'node_modules/three', url.slice('/three/'.length));
  try {
    const body = readFileSync(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
  await page.goto(`http://127.0.0.1:${port}/index.html?ry=${ry}&rx=${rx}`);
  await page.waitForFunction(() => window.__done === true, null, { timeout: 180_000 });
  const err = await page.evaluate(() => window.__error);
  if (err) throw new Error(err);
  writeFileSync(out, Buffer.from((await page.evaluate(() => window.__png)).split(',')[1], 'base64'));
  console.log(`saved ${out}`);
} finally {
  await browser.close();
  server.close();
}
