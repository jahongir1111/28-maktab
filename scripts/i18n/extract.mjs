// Tarjima manbasi: sayt, ilova, botlar va server yozadigan o‘zbekcha (lotin) matnlarni koddan yig‘adi va
// packages/core/src/i18n/source.json ga yozadi — kalit (i18n/keys.ts: matnning normal shakli xeshi) → matn va qayerda
// ishlatilgani. Tarjima paketlari (i18n/packs/<til>.json) va «Tarjimalar» sahifasi shu ro‘yxatga qarab qamrovni
// (necha foiz tarjima qilingan) hisoblaydi. Ko‘p qatorli matnlar (bot xabarlari) qatorma-qator olinadi.
//
// Ishga tushirish (Babel loyihaga qo‘shilmaydi — alohida papkada turadi):
//   mkdir -p /tmp/i18n-tools && cd /tmp/i18n-tools && npm init -y && npm i @babel/parser@7 @babel/traverse@7
//   node scripts/i18n/extract.mjs            (I18N_TOOLS=/boshqa/papka bilan boshqa joydan)
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TOOLS = process.env.I18N_TOOLS ?? '/tmp/i18n-tools';
const require = createRequire(join(TOOLS, 'package.json'));
const { parse } = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const { normalizeLine } = await import('../../packages/core/src/i18n/keys.ts');
const OUT = join(ROOT, 'packages/core/src/i18n/source.json');

const SOURCES = [
  { area: 'web', dir: 'web/src', mode: 'ui' },
  { area: 'mobile', dir: 'mobile/src', mode: 'ui' },
  { area: 'bot', dir: 'bot/src', mode: 'ui' },
  { area: 'shared', dir: 'packages/tokens/src', mode: 'ui' },
  { area: 'server', dir: 'server/src', mode: 'server' },
  { area: 'server', dir: 'packages/core/src', mode: 'server' },
];
const SKIP_FILE = /(\.test\.|\.d\.ts$|\/test\/|\/testing\/|\/scripts\/|i18n\/cyrillic\.ts$|db\/schema\.ts$|\/drizzle\/)/;
const TEXT_PROPS = new Set([
  'title',
  'label',
  'currentLabel',
  'placeholder',
  'aria-label',
  'alt',
  'hint',
  'subtitle',
  'eyebrow',
  'description',
  'text',
  'caption',
  'heading',
  'emptyText',
  'confirmText',
  'cancelText',
  'tooltip',
  'summary',
  'message',
  'aria-description',
  'error',
  'helper',
  'question',
  'body',
  'note',
  'accessibilityLabel',
  'accessibilityHint',
  'headerTitle',
  'tabBarLabel',
]);
const DISPLAY_CALLS = new Set([
  'toast',
  'tr',
  'cyr',
  'badRequest',
  'notFound',
  'forbidden',
  'conflict',
  'unauthorized',
  'tooMany',
  'AppError',
  'setError',
  'setMsg',
  'setMessage',
  'confirm',
  'alert',
  'reply',
  'replyWithHTML',
  'editMessageText',
  'answerCallbackQuery',
  'sendMessage',
  'say',
  'Alert',
]);
// msg('…'): the code only stores the text (shown later) — always a text, even one lowercase word.
const FORCE_CALLS = new Set(['msg']);
const SKIP_CALLS = new Set([
  'require',
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'del',
  'querySelector',
  'querySelectorAll',
  'closest',
  'matches',
  'getItem',
  'setItem',
  'removeItem',
  'addEventListener',
  'removeEventListener',
  'setAttribute',
  'getAttribute',
  'includes',
  'startsWith',
  'endsWith',
  'split',
  'replace',
  'replaceAll',
  'test',
  'match',
  'indexOf',
  'has',
  'log',
  'info',
  'warn',
  'debug',
  'error',
  'trace',
  'fatal',
  'invalidateQueries',
  'useQuery',
  'on',
  'command',
  'callbackQuery',
  'hears',
  'emit',
  'createElement',
  'navigate',
  'push',
  'URL',
  'URLSearchParams',
  'Date',
  'RegExp',
  'json',
  'header',
  'cookie',
  'redirect',
]);
const STOP_WORDS = new Set([
  'Enter',
  'Escape',
  'Tab',
  'Backspace',
  'Delete',
  'Space',
  'Shift',
  'Control',
  'Meta',
  'Alt',
  'Home',
  'End',
  'Manrope',
  'Inter',
  'Arial',
  'Helvetica',
  'Roboto',
  'Error',
  'Bearer',
  'Basic',
  'Accept',
  'Authorization',
  'Chrome',
  'Safari',
  'Firefox',
  'Android',
  'Windows',
  'Linux',
  'Promise',
  'Content',
  'Unknown',
  'None',
  'True',
  'False',
  'Null',
  'Telegram',
  'Google',
  'Apple',
]);

const letters = (t) => /\p{L}/u.test(t);
function weak(s) {
  const t = s.trim();
  if (t.length < 2 || t.length > 600 || !letters(t)) return false;
  if (/:\/\/|^[/#.@$&%]|^--|\bvar\(--|^[\w-]+\(|=>|<\/?[a-z]|^\{|^\[/.test(t)) return false;
  if (/^[a-z][a-z0-9]*([._:-][a-z0-9]+)+$/.test(t)) return false; // kinds, CSS classes: chat.message, badge-green
  if (/^[a-z]+[A-Z][\w]*$/.test(t)) return false; // camelCase
  if (/^[A-Z0-9_]{2,}$/.test(t)) return false; // CONSTANTS
  if (/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})+$/.test(t)) return false; // locale tags
  if (/^\S+\/\S+$/.test(t)) return false; // paths, mime types, time zones
  if (/^[a-z_]+$/.test(t)) return false; // one lowercase word, snake_case
  return true;
}
function strong(s) {
  if (!weak(s)) return false;
  const t = s.trim();
  if (/\s/.test(t)) {
    if (/\d+(px|rem|em|ms|vh|vw|deg)\b|\bsolid\b|rgba?\(|translate|cubic-bezier|!important|\bfunction\b|\breturn\b|;\s*$|\bselect\b.*\bfrom\b/i.test(t)) return false;
    return (t.match(/\p{L}{2,}/gu)?.length ?? 0) >= 2;
  }
  return /^\p{Lu}[\p{Ll}‘’'-]{2,}$/u.test(t) && !STOP_WORDS.has(t);
}

const entries = new Map();
function add(raw, area, file) {
  // A value put into the text (`${n}`, tr('{n} kun')) is most often a number: on the screen it reads «5 kun»,
  // whose normal form is «{0} kun» — so it is given as a number here and numbered with the others.
  for (const line of raw.replace(/\{\w+\}/g, '0').split('\n')) {
    const n = normalizeLine(line);
    if (!n || n.text.length < 2 || !/\p{L}{2,}/u.test(n.text)) continue;
    let e = entries.get(n.key);
    if (!e) {
      e = { text: n.text, areas: new Set(), files: new Set() };
      entries.set(n.key, e);
    } else if (e.text !== n.text) throw new Error(`Kalit to‘qnashuvi: «${e.text}» va «${n.text}»`);
    e.areas.add(area);
    e.files.add(file);
  }
}

const calleeName = (c) => (c?.type === 'Identifier' ? c.name : c?.type === 'MemberExpression' && !c.computed ? c.property.name : null);
/** Where a string sits: 'display' (shown for sure), 'skip' (code) or 'other'. */
function placeOf(path) {
  let p = path;
  for (let depth = 0; depth < 6 && p.parentPath; depth++) {
    const parent = p.parent;
    switch (parent.type) {
      case 'ImportDeclaration':
      case 'ExportNamedDeclaration':
      case 'ExportAllDeclaration':
      case 'ImportExpression':
      case 'TSLiteralType':
      case 'TSEnumMember':
      case 'SwitchCase':
      case 'TaggedTemplateExpression':
      case 'TSPropertySignature':
        return 'skip';
      case 'BinaryExpression':
        return ['===', '!==', '==', '!=', 'in', 'instanceof'].includes(parent.operator) ? 'skip' : 'other';
      case 'MemberExpression':
        return parent.computed && parent.property === p.node ? 'skip' : 'other';
      case 'ObjectProperty':
      case 'ObjectMethod':
        if (parent.key === p.node) return 'skip';
        return TEXT_PROPS.has(parent.key?.name ?? parent.key?.value) ? 'display' : 'other';
      case 'JSXAttribute': {
        const name = typeof parent.name.name === 'string' ? parent.name.name : parent.name.name?.name;
        return TEXT_PROPS.has(name) ? 'display' : 'skip';
      }
      case 'JSXExpressionContainer':
        return parent === p.parent && p.parentPath.parent?.type === 'JSXAttribute' ? placeOf(p.parentPath) : 'display';
      case 'CallExpression':
      case 'NewExpression': {
        if (parent.callee === p.node) return 'skip';
        const name = calleeName(parent.callee);
        if (FORCE_CALLS.has(name)) return 'force';
        if (DISPLAY_CALLS.has(name)) return 'display';
        if (SKIP_CALLS.has(name)) return 'skip';
        return 'other';
      }
      case 'ConditionalExpression':
      case 'LogicalExpression':
      case 'TemplateLiteral':
      case 'ParenthesizedExpression':
      case 'TSAsExpression':
      case 'TSSatisfiesExpression':
        p = p.parentPath;
        continue;
      default:
        return 'other';
    }
  }
  return 'other';
}

function templateText(node) {
  let s = '';
  node.quasis.forEach((q, i) => {
    s += q.value.cooked ?? q.value.raw;
    if (i < node.expressions.length) s += `{${i}}`; // add() turns it into a number
  });
  return s;
}

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== 'node_modules' && name !== 'dist') out.push(...files(p));
    } else if (/\.(jsx?|tsx?|mjs|mts)$/.test(name)) out.push(p);
  }
  return out;
}

let fileCount = 0;
for (const src of SOURCES) {
  for (const file of files(join(ROOT, src.dir))) {
    const rel = relative(ROOT, file);
    if (SKIP_FILE.test(rel)) continue;
    fileCount++;
    const code = readFileSync(file, 'utf8');
    const ast = parse(code, { sourceType: 'module', plugins: ['jsx', 'typescript', 'importAttributes'], errorRecovery: true });
    const take = (path, text) => {
      if (/^\s*$/.test(text)) return;
      const place = placeOf(path);
      if (place === 'skip') return;
      if (place === 'force' ? letters(text) : place === 'display' ? weak(text) : src.mode === 'ui' && strong(text)) add(text, src.area, rel);
    };
    traverse(ast, {
      JSXText(path) {
        if (src.mode === 'ui' && letters(path.node.value)) add(path.node.value.replace(/\s+/g, ' '), src.area, rel);
      },
      StringLiteral(path) {
        take(path, path.node.value);
      },
      TemplateLiteral(path) {
        if (path.parent.type === 'TaggedTemplateExpression') return;
        take(path, templateText(path.node));
      },
    });
  }
}

const out = {};
for (const [key, e] of [...entries].sort((a, b) => (a[1].text < b[1].text ? -1 : 1))) out[key] = { text: e.text, areas: [...e.areas].sort() };
writeFileSync(OUT, `${JSON.stringify(out, null, 0).replace(/\},"/g, '},\n"')}\n`);
// --files: where each text is used (for translators picking what to translate first), outside the repository.
if (process.argv.includes('--files')) writeFileSync('/tmp/i18n-files.json', JSON.stringify(Object.fromEntries([...entries].map(([k, e]) => [k, { text: e.text, files: [...e.files] }]))));
const byArea = {};
for (const e of Object.values(out)) for (const a of e.areas) byArea[a] = (byArea[a] ?? 0) + 1;
console.log(`${fileCount} ta fayl → ${Object.keys(out).length} ta matn (${JSON.stringify(byArea)}) → ${relative(ROOT, OUT)}`);
