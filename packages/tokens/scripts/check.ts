/**
 * Fails (exit 1) when
 *  - a semantic text/background pair drops below its WCAG contrast minimum, or
 *  - web/src/styles/tokens.css is out of date with src/index.ts.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrastPairs, contrastRatio, themes, type ThemeName } from '../src/index.ts';
import { renderCss } from './css.ts';

let failed = 0;
for (const name of Object.keys(themes) as ThemeName[]) {
  const t = themes[name];
  for (const p of contrastPairs) {
    const ratio = contrastRatio(t[p.fg], t[p.bg]);
    const ok = ratio >= p.min;
    if (!ok) failed++;
    console.log(`${ok ? '✓' : '✗'} ${name.padEnd(5)} ${p.fg} on ${p.bg}: ${ratio.toFixed(2)} (min ${p.min})`);
  }
}

const cssPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../../web/src/styles/tokens.css');
// Compared without line-ending differences: a Windows checkout (git core.autocrlf=true) or editor may write CRLF.
const lf = (s: string) => s.replace(/\r\n/g, '\n');
if (!existsSync(cssPath) || lf(readFileSync(cssPath, 'utf8')) !== lf(renderCss())) {
  failed++;
  console.log('✗ web/src/styles/tokens.css is out of date — run: npm run tokens:build');
} else {
  console.log('✓ web/src/styles/tokens.css is in sync');
}

if (failed) {
  console.error(`\n${failed} token check(s) failed`);
  process.exit(1);
}
console.log('\nAll token checks passed');
