/**
 * Generates the Telegram bot artwork from the 28-MAKTAB emblem and design tokens:
 *   bot/assets/telegram/avatar-<role>.jpg   640×640  — profile photo (set once in @BotFather → /setuserpic)
 *   bot/assets/telegram/welcome-<role>.jpg 1280×640  — banner the bot sends with its welcome message
 *
 * Run from the repository root (needs Playwright with Chromium, like the E2E test):
 *   PLAYWRIGHT_MODULE=$(npm root -g)/playwright/index.mjs node bot/scripts/telegram-assets.mjs
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, 'bot/assets/telegram');
mkdirSync(OUT, { recursive: true });
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');

// Emblem = the app icon without its tile (shield, "28", open book, graduation cap).
const iconSvg = readFileSync(join(ROOT, 'web/public/icon.svg'), 'utf8');
const defs = /<defs>[\s\S]*?<\/defs>/.exec(iconSvg)[0];
const emblem = /<g filter="url\(#shadow\)">[\s\S]*?<\/g>\s*<\/svg>/.exec(iconSvg)[0].replace(/<\/svg>$/, '');
const emblemSvg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="112 92 288 352" width="${size * (288 / 352)}" height="${size}">${defs}${emblem}</svg>`;

// Lucide icons (same set as the apps), rendered as inline SVG.
async function icon(name, size, color, stroke = 2) {
  const mod = await import(pathToFileURL(join(ROOT, `node_modules/lucide-react/dist/esm/icons/${name}.mjs`)).href);
  const nodes = mod.__iconData.node
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .filter(([k]) => k !== 'key')
          .map(([k, v]) => `${k}="${v}"`)
          .join(' ')}/>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${nodes}</svg>`;
}

// Embedded as data URLs: pages rendered from a string cannot load file:// fonts.
const font = (pkg, file) => `data:font/woff2;base64,${readFileSync(join(ROOT, `node_modules/@fontsource-variable/${pkg}/files/${file}`)).toString('base64')}`;
const FONTS = `
@font-face { font-family: 'Space Grotesk'; font-weight: 300 700; src: url('${font('space-grotesk', 'space-grotesk-latin-wght-normal.woff2')}') format('woff2'); }
@font-face { font-family: 'Space Grotesk'; font-weight: 300 700; src: url('${font('space-grotesk', 'space-grotesk-latin-ext-wght-normal.woff2')}') format('woff2'); unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1E00-1EFF, U+2C60-2C7F; }
@font-face { font-family: 'Manrope'; font-weight: 200 800; src: url('${font('manrope', 'manrope-latin-wght-normal.woff2')}') format('woff2'); }
@font-face { font-family: 'Manrope'; font-weight: 200 800; src: url('${font('manrope', 'manrope-latin-ext-wght-normal.woff2')}') format('woff2'); unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1E00-1EFF, U+2C60-2C7F; }
* { margin: 0; box-sizing: border-box; }
body { background: #06152E; }`;

// Same words as the apps (packages/tokens → terms).
const ROLES = {
  student: {
    label: 'O‘quvchi',
    bot: 'O‘quvchi boti',
    icon: 'graduation-cap',
    features: [
      ['calendar-days', 'Dars jadvali'],
      ['notebook-pen', 'Uy vazifalari'],
      ['star', 'Baholar'],
    ],
  },
  parent: {
    label: 'Ota-ona',
    bot: 'Ota-ona boti',
    icon: 'users',
    features: [
      ['star', 'Baholar'],
      ['clipboard-check', 'Davomat'],
      ['megaphone', 'E’lonlar'],
    ],
  },
  teacher: {
    label: 'O‘qituvchi',
    bot: 'O‘qituvchi boti',
    icon: 'presentation',
    features: [
      ['clipboard-check', 'Davomat'],
      ['star', 'Baholar'],
      ['notebook-pen', 'Uy vazifalari'],
    ],
  },
  admin: {
    label: 'Ma’muriyat',
    bot: 'Ma’muriyat boti',
    icon: 'shield-check',
    features: [
      ['chart-column', 'Statistika'],
      ['megaphone', 'E’lonlar'],
      ['user-search', 'Foydalanuvchilar'],
    ],
  },
};

async function avatarHtml(r) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${FONTS}
.av { width: 640px; height: 640px; position: relative; overflow: hidden;
  background: radial-gradient(circle at 32% 22%, #4a86ff 0%, #1f57e6 38%, #0f2f9c 72%, #0a2045 100%); }
.av::after { content: ''; position: absolute; inset: 0; background: radial-gradient(circle at 50% 46%, rgba(255,255,255,.16), transparent 58%); }
.emblem { position: absolute; left: 50%; top: 58px; transform: translateX(-50%); z-index: 1; filter: drop-shadow(0 18px 26px rgba(4,16,58,.45)); }
.badge { position: absolute; z-index: 2; left: 50%; top: 474px; transform: translateX(-50%); display: flex; align-items: center; gap: 12px;
  padding: 14px 30px 14px 22px; border-radius: 999px; background: linear-gradient(180deg, #FFE29A, #FFC94D); box-shadow: 0 10px 24px rgba(4,16,58,.35);
  font: 700 34px/1 'Space Grotesk', sans-serif; letter-spacing: .02em; color: #06152E; white-space: nowrap; }
</style></head><body><div class="av"><div class="emblem">${emblemSvg(400)}</div>
<div class="badge">${await icon(r.icon, 36, '#06152E', 2.4)}${r.label}</div></div></body></html>`;
}

async function welcomeHtml(r) {
  const chips = (await Promise.all(r.features.map(async ([i, t]) => `<span class="chip">${await icon(i, 30, '#35D5FF', 2.2)}${t}</span>`))).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>${FONTS}
.w { width: 1280px; height: 640px; position: relative; overflow: hidden; display: flex; align-items: center; gap: 64px; padding: 0 88px;
  background: linear-gradient(135deg, #0F2A57 0%, #0A2045 45%, #06152E 100%); }
.glow1 { position: absolute; width: 900px; height: 900px; right: -320px; top: -420px; background: radial-gradient(circle, rgba(22,139,255,.55), rgba(22,139,255,0) 62%); }
.glow2 { position: absolute; width: 640px; height: 640px; left: -240px; bottom: -380px; background: radial-gradient(circle, rgba(53,213,255,.22), rgba(53,213,255,0) 62%); }
.grid { position: absolute; inset: 0; background-image: linear-gradient(rgba(157,177,208,.07) 1px, transparent 1px), linear-gradient(90deg, rgba(157,177,208,.07) 1px, transparent 1px);
  background-size: 64px 64px; mask-image: radial-gradient(ellipse at 70% 40%, #000 20%, transparent 75%); }
.tile { position: relative; flex: none; width: 330px; height: 330px; border-radius: 76px; display: grid; place-items: center;
  background: radial-gradient(circle at 30% 18%, #4a86ff, #1f57e6 40%, #0f2f9c 100%); box-shadow: 0 40px 80px rgba(2,8,24,.55), inset 0 0 0 2px rgba(255,255,255,.16); }
.tile svg { filter: drop-shadow(0 14px 22px rgba(4,16,58,.45)); }
.txt { position: relative; display: flex; flex-direction: column; gap: 18px; }
.eyebrow { font: 700 24px/1 'Space Grotesk', sans-serif; letter-spacing: .22em; color: #FFC94D; text-transform: uppercase; }
h1 { font: 700 84px/1 'Space Grotesk', sans-serif; letter-spacing: -.01em; color: #fff; }
p { font: 500 30px/1.35 'Manrope', sans-serif; color: #C6D3EA; max-width: 720px; }
.chips { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 10px; }
.chip { display: inline-flex; align-items: center; gap: 12px; padding: 14px 22px; border-radius: 999px; background: rgba(255,255,255,.08);
  border: 1.5px solid rgba(157,177,208,.28); font: 700 26px/1 'Manrope', sans-serif; color: #EAF1FB; }
</style></head><body><div class="w"><div class="glow1"></div><div class="glow2"></div><div class="grid"></div>
<div class="tile">${emblemSvg(250)}</div>
<div class="txt"><div class="eyebrow">28-MAKTAB · Rasmiy bot</div><h1>${r.bot}</h1>
<p>Ta’lim, texnologiya va kelajak birgalikda.</p><div class="chips">${chips}</div></div></div></body></html>`;
}

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [role, r] of Object.entries(ROLES)) {
  await page.setViewportSize({ width: 640, height: 640 });
  await page.setContent(await avatarHtml(r), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  if (!(await page.evaluate(() => document.fonts.check("700 34px 'Space Grotesk'")))) throw new Error('brand font failed to load');
  await page.screenshot({ path: join(OUT, `avatar-${role}.jpg`), type: 'jpeg', quality: 92 });
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.setContent(await welcomeHtml(r), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(OUT, `welcome-${role}.jpg`), type: 'jpeg', quality: 90 });
  console.log(`✓ ${role}`);
}
await browser.close();
