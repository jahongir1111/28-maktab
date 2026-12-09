/**
 * Frames of the app's intro (the 3D crest turning once) → one sprite sheet for mobile/assets/intro.
 *   node scripts/brand/render-intro.mjs <out-dir> [frames=24]
 * Same needs as render-icon.mjs (PLAYWRIGHT_MODULE, OPENTYPE, FONT); DPR (default 1 → 1024 px frames) sets the size.
 * Then compose-intro.py builds the sheet.
 */
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const [, , outDir = 'intro-frames', n = '24'] = process.argv;
const OPENTYPE = process.env.OPENTYPE;
const FONT = process.env.FONT ?? '/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf';
const DPR = Number(process.env.DPR ?? 1);
if (!OPENTYPE) throw new Error('OPENTYPE=…/opentype.js/dist/opentype.module.js (npm i --no-save opentype.js@1)');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf' };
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
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html?frames=${n}&dpr=${DPR}`);
  await page.waitForFunction(() => window.__done === true, null, { timeout: 600_000 });
  const err = await page.evaluate(() => window.__error);
  if (err) throw new Error(err);
  const frames = await page.evaluate(() => window.__frames);
  mkdirSync(outDir, { recursive: true });
  for (const [i, d] of frames.entries()) writeFileSync(join(outDir, `f${String(i).padStart(2, '0')}.png`), Buffer.from(d.split(',')[1], 'base64'));
  console.log(`saved ${frames.length} frames to ${outDir}`);
} finally {
  await browser.close();
  server.close();
}
