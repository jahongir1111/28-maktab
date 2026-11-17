import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderCss } from './css.ts';

export const CSS_OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../web/src/styles/tokens.css');

writeFileSync(CSS_OUT, renderCss());
console.log(`tokens.css written → ${CSS_OUT}`);
