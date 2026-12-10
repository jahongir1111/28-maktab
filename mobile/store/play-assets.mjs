// Google Play store graphics (docs/GOOGLE_PLAY.md): the 512×512 icon, the 1024×500 feature graphic and 1080×1920
// phone screenshots built from the app's real screens (e2e/mobile-web.mjs saves them in e2e/shots/stack-mobile).
//   PLAYWRIGHT_MODULE=… node mobile/store/play-assets.mjs [outDir]
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = resolve(process.argv[2] ?? join(ROOT, 'mobile/store/google-play'));
const SHOTS = join(ROOT, 'e2e/shots/stack-mobile');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const url = (p) => pathToFileURL(p).href;
const font = (pkg, file) => url(join(ROOT, 'node_modules/@fontsource-variable', pkg, 'files', file));

const SCREENS = [
  ['m-student-home', 'Bugungi kun — bir ekranda', 'Darslar, vazifalar va baholar har kuni tartibda'],
  ['m-exams-list', 'Onlayn testlar', 'Belgilangan kun va vaqtda o‘zi ochiladi'],
  ['m-exam-take', 'Javoblar o‘zi saqlanadi', 'Internet uzilsa ham hech narsa yo‘qolmaydi'],
  ['m-online-lessons', 'Onlayn darslar', 'Video darslar va jonli efir — bir joyda'],
  ['m-journal-left-early', 'Sinf jurnali', 'O‘qituvchi davomat va baholarni bir joyda yuritadi'],
  ['m-parent-child-exams', 'Ota-ona uchun', 'Farzandingizning natijalari va davomati'],
  ['m-meetings-parent', 'Ota-onalar majlisi', 'Qatnashishingizni bir bosishda bildiring'],
  ['m-library', 'Kutubxona', 'Darsliklar va fayllar doim qo‘l ostida'],
];

const css = `
@font-face { font-family: 'Manrope'; src: url('${font('manrope', 'manrope-latin-ext-wght-normal.woff2')}') format('woff2'); font-weight: 200 800; unicode-range: U+0100-024F, U+2018-201F; }
@font-face { font-family: 'Manrope'; src: url('${font('manrope', 'manrope-latin-wght-normal.woff2')}') format('woff2'); font-weight: 200 800; }
@font-face { font-family: 'Grotesk'; src: url('${font('space-grotesk', 'space-grotesk-latin-ext-wght-normal.woff2')}') format('woff2'); font-weight: 300 700; unicode-range: U+0100-024F, U+2018-201F; }
@font-face { font-family: 'Grotesk'; src: url('${font('space-grotesk', 'space-grotesk-latin-wght-normal.woff2')}') format('woff2'); font-weight: 300 700; }
* { box-sizing: border-box; margin: 0; }
body { width: var(--w); height: var(--h); overflow: hidden; font-family: Manrope, sans-serif; color: #fff;
  background: radial-gradient(1200px 700px at 80% -10%, rgba(64, 120, 255, 0.45), transparent 60%),
              radial-gradient(900px 600px at -10% 110%, rgba(255, 201, 77, 0.16), transparent 60%),
              linear-gradient(170deg, #0F2A57 0%, #06152E 70%); }
`;

function screenshotHtml(file, title, sub) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${css}
  body { --w: 1080px; --h: 1920px; }
  .cap { position: absolute; top: 120px; left: 90px; right: 90px; text-align: center; }
  .eyebrow { display: inline-block; padding: 10px 22px; border-radius: 999px; background: rgba(255,201,77,0.14); color: #FFC94D; font-weight: 800; font-size: 26px; letter-spacing: 0.08em; text-transform: uppercase; }
  h1 { margin-top: 28px; font-family: Grotesk, Manrope, sans-serif; font-weight: 700; font-size: 76px; line-height: 1.05; letter-spacing: -0.01em; }
  p { margin-top: 22px; font-size: 36px; line-height: 1.35; color: #C6D3EA; font-weight: 600; }
  .phone { position: absolute; left: 50%; top: 520px; transform: translateX(-50%); width: 664px; padding: 14px; border-radius: 72px;
    background: linear-gradient(160deg, #24406F, #0B1D3D); box-shadow: 0 40px 120px rgba(0,0,0,0.55), inset 0 0 0 2px rgba(255,255,255,0.10); }
  .phone img { display: block; width: 636px; height: auto; border-radius: 58px; }
  </style></head><body>
  <div class="cap"><span class="eyebrow">28-Global Maktab</span><h1>${title}</h1><p>${sub}</p></div>
  <div class="phone"><img src="${url(join(SHOTS, `${file}.png`))}"></div>
  </body></html>`;
}

const featureHtml = `<!doctype html><html><head><meta charset="utf-8"><style>${css}
  body { --w: 1024px; --h: 500px; }
  .brand { position: absolute; left: 64px; top: 50%; transform: translateY(-50%); width: 560px; }
  .row { display: flex; align-items: center; gap: 22px; }
  .row img { width: 104px; height: 104px; border-radius: 26px; box-shadow: 0 12px 40px rgba(0,0,0,0.45); }
  h1 { font-family: Grotesk, Manrope, sans-serif; font-weight: 700; font-size: 54px; line-height: 1; letter-spacing: -0.01em; }
  .tag { margin-top: 26px; font-size: 25px; line-height: 1.4; color: #C6D3EA; font-weight: 600; }
  .gold { color: #FFC94D; }
  .phone { position: absolute; right: 70px; top: 46px; width: 300px; padding: 9px; border-radius: 40px; transform: rotate(-6deg);
    background: linear-gradient(160deg, #24406F, #0B1D3D); box-shadow: 0 30px 80px rgba(0,0,0,0.55), inset 0 0 0 2px rgba(255,255,255,0.1); }
  .phone img { display: block; width: 282px; border-radius: 32px; }
  </style></head><body>
  <div class="brand"><div class="row"><img src="${url(join(ROOT, 'mobile/assets/icon.png'))}"><h1>28-Global<br>Maktab</h1></div>
  <div class="tag">Raqamli maktab: <span class="gold">baholar, davomat, testlar</span> va onlayn darslar — o‘quvchi, ota-ona va o‘qituvchi uchun.</div></div>
  <div class="phone"><img src="${url(join(SHOTS, 'm-student-home.png'))}"></div>
  </body></html>`;

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
async function render(html, name, width, height) {
  const tmp = join(OUT, `.${name}.html`);
  writeFileSync(tmp, html);
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.goto(url(tmp));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
  await page.screenshot({ path: join(OUT, `${name}.png`), type: 'png' });
  await page.close();
  rmSync(tmp, { force: true });
}
await render(featureHtml, 'feature-graphic-1024x500', 1024, 500);
let n = 0;
for (const [file, title, sub] of SCREENS) await render(screenshotHtml(file, title, sub), `phone-${String(++n).padStart(2, '0')}-${file.replace(/^m-/, '')}`, 1080, 1920);
// 512×512 icon, 32-bit PNG: the app icon drawn on a canvas (no extra libraries).
{
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
  await page.setContent(`<html><body style="margin:0"><img id="i" src="${url(join(ROOT, 'mobile/assets/icon.png'))}" style="width:512px;height:512px;display:block"></body></html>`);
  await page.goto(url(join(ROOT, 'mobile/assets/icon.png')));
  const b64 = await page.evaluate(async () => {
    const img = document.querySelector('img');
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, 512, 512);
    return c.toDataURL('image/png').split(',')[1];
  });
  writeFileSync(join(OUT, 'icon-512.png'), Buffer.from(b64, 'base64'));
  await page.close();
}
await browser.close();
console.log(`${OUT}: icon-512.png, feature-graphic-1024x500.png, ${n} phone screenshots`);
