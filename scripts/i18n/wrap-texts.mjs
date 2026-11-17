// Ko‘p tillilik bosqichi (ULTIMATE prompt, 11-bosqich) uchun vosita — HALI QO‘LLANMAGAN.
// Saytning o‘zbekcha (lotin) matnlarini tr('…') ga o‘raydi: matnning o‘zi tarjima kaliti bo‘ladi, uz-Cyrl
// lug‘ati packages/core/src/i18n/cyrillic.ts bilan tayyorlanadi va o‘qib tekshiriladi.
// Ishga tushirish (loyihaga paket qo‘shmasdan, alohida papkada):
//   mkdir /tmp/i18n-tools && cd /tmp/i18n-tools && npm init -y && npm i @babel/parser@7 @babel/traverse@7 magic-string@0.30
//   cp <repo>/scripts/i18n/wrap-texts.mjs /tmp/i18n-tools/ && node /tmp/i18n-tools/wrap-texts.mjs <repo>/web/src [--dry]
// Natija: o‘ralgan fayllar, keys.json (kalitlar) va skipped.txt (qo‘lda ko‘rib chiqiladigan matnlar).
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { parse } from '@babel/parser';
import traverseMod from '@babel/traverse';
import MagicString from 'magic-string';

const traverse = traverseMod.default ?? traverseMod;
const ROOT = process.argv[2];
const DRY = process.argv.includes('--dry');
const I18N = join(ROOT, 'lib/i18n.jsx');

const TEXT_PROPS = new Set([
  'title',
  'label',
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
  'note',
  'empty',
  'loadingText',
  'aria-valuetext',
  'aria-roledescription',
  'actionLabel',
  'okText',
]);
const TEXT_KEYS = new Set([
  'label',
  'title',
  'text',
  'description',
  'hint',
  'heading',
  'subtitle',
  'message',
  'placeholder',
  'button',
  'eyebrow',
  'caption',
  'summary',
  'empty',
  'emptyText',
  'help',
  'note',
  'tip',
  'body',
  'cta',
  'question',
  'answer',
  'q',
  'a',
  'desc',
  'detail',
  'details',
  'reason',
  'lead',
  'action',
  'actionLabel',
  'confirm',
  'what',
  'why',
  'how',
  'name_uz',
  'plural',
  'unit',
  'suffix',
  'prefix',
  'long',
  'short_label',
  'alt',
  'error',
  'success',
  'warning',
  'info',
  'status',
  'statusLabel',
  'phaseLabel',
  'tagline',
  'subtitleText',
  'intro',
  'footer',
  'legend',
  'caption',
  'aria',
]);
const NON_TEXT_KEYS = new Set([
  'to',
  'href',
  'key',
  'id',
  'icon',
  'className',
  'path',
  'code',
  'value',
  'tone',
  'kind',
  'role',
  'type',
  'name',
  'variant',
  'size',
  'color',
  'url',
  'src',
  'mime',
  'ext',
  'format',
  'field',
  'column',
  'testid',
  'queryKey',
  'method',
  'route',
  'slug',
  'emoji',
  'short',
]);
const CALLS = new Set(['toast', 'alert', 'confirm', 'setError', 'setMsg', 'setMessage', 'setNotice', 'setHint', 'notify', 'announce', 'setStatusText', 'prompt']);
const SKIP_CALLEES =
  /^(console\.|api\.|fetch$|localStorage\.|sessionStorage\.|document\.|window\.|Intl\.|JSON\.|Number$|Date$|RegExp$|new Date|navigator\.|URL$|encodeURIComponent$|decodeURIComponent$|qc\.|queryClient\.|useQuery$|useMutation$|tr$|t$|require$|import$|structuredClone$|Object\.|Array\.|Math\.|String$|setTimeout$|clearTimeout$|matchMedia$|addEventListener$|removeEventListener$|querySelector|getElementById$|classList\.|setAttribute$|getAttribute$|history\.|location\.|crypto\.|URLSearchParams$|Blob$|File$|FormData$|Promise\.|.*\.(includes|startsWith|endsWith|indexOf|split|replace|replaceAll|match|test|join|padStart|padEnd|toLocaleString|localeCompare|get|set|has|delete|append|getItem|setItem|removeItem|setProperty|matches|closest)$)/;

function isProse(raw) {
  const s = raw.trim();
  if (!s || !/[A-Za-z]/.test(s)) return false;
  if (/^(https?:|mailto:|tel:|data:|\/|#|\.\/|\.\.\/|[a-z]+:\/\/)/i.test(s)) return false;
  if (/^[a-z0-9_.:/#?&=@+-]+$/.test(s)) return false; // identifiers, keys, class names, paths
  if (/^[A-Z0-9_]+$/.test(s) && s.length <= 8) return false; // PDF, OK, ADMIN
  if (
    /^[\w-]+(?:\s+[\w-]+)*$/.test(s) &&
    /\b(px|rem|em|vh|vw|ms|deg|auto|none|solid|dashed|flex|grid|inherit|center|bold|italic|inline|block|absolute|relative|fixed|hidden|visible|pointer|ease|linear|nowrap|wrap|uppercase|lowercase|sans-serif|monospace)\b/.test(
      s,
    )
  )
    return false;
  if (/var\(--|rgba?\(|#[0-9a-f]{3,8}\b|\d+(px|rem|em|%)/.test(s)) return false;
  if (/^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)+$/.test(s)) return false; // nav.users
  if (/^[A-Z][a-z]+[A-Z]/.test(s) && !/\s/.test(s)) return false; // CamelCase identifiers
  if (/\s/.test(s) && /[A-Za-z‘’]{2,}/.test(s)) return true;
  if (/[‘’ʻ]/.test(s)) return true;
  if (/^[A-ZÀ-ÿ][a-z‘’]+[.!?:…]?$/.test(s)) return true; // Saqlash, Bugun
  if (/[.!?:…]$/.test(s) && /[A-Za-z]{2,}/.test(s)) return true;
  return false;
}

/** JSX text as React renders it (lines trimmed, joined by one space). */
function jsxTextValue(raw) {
  const lines = raw.split(/\r\n|\n|\r/);
  let lastNonEmpty = 0;
  for (let i = 0; i < lines.length; i++) if (/[^ \t]/.test(lines[i])) lastNonEmpty = i;
  let str = '';
  for (let i = 0; i < lines.length; i++) {
    const isFirst = i === 0;
    const isLast = i === lines.length - 1;
    const isLastNonEmpty = i === lastNonEmpty;
    let line = lines[i].replace(/\t/g, ' ');
    if (!isFirst) line = line.replace(/^[ ]+/, '');
    if (!isLast) line = line.replace(/[ ]+$/, '');
    if (line) {
      if (!isLastNonEmpty) line += ' ';
      str += line;
    }
  }
  return str
    .replace(/&nbsp;/g, ' ')
    .replace(/&laquo;/g, '«')
    .replace(/&raquo;/g, '»')
    .replace(/&mdash;/g, '—')
    .replace(/&amp;/g, '&');
}

const keys = new Map(); // key -> files
const report = { files: 0, changed: 0, wrapped: 0, skippedProse: [] };

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(jsx|js)$/.test(name) && p !== I18N && !p.includes('/i18n/')) out.push(p);
  }
  return out;
}

function calleeName(node) {
  if (!node) return '';
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression') return `${calleeName(node.object)}.${node.property.name ?? ''}`;
  if (node.type === 'ThisExpression') return 'this';
  return '';
}

for (const file of files(ROOT)) {
  report.files++;
  const src = readFileSync(file, 'utf8');
  let ast;
  try {
    ast = parse(src, { sourceType: 'module', plugins: ['jsx'] });
  } catch (e) {
    console.error(`PARSE ${file}: ${e.message}`);
    continue;
  }
  const ms = new MagicString(src);
  const done = new Set();
  let count = 0;
  const addKey = (k) => {
    if (!keys.has(k)) keys.set(k, new Set());
    keys.get(k).add(relative(ROOT, file));
  };

  const literalCode = (node) => {
    if (node.type === 'StringLiteral') {
      addKey(node.value);
      return `tr(${JSON.stringify(node.value)})`;
    }
    // TemplateLiteral
    const names = new Map();
    let text = '';
    const params = [];
    node.quasis.forEach((q, i) => {
      text += q.value.cooked.replace(/\{/g, '{{').replace(/\}/g, '}}');
      const ex = node.expressions[i];
      if (!ex) return;
      let name = ex.type === 'Identifier' ? ex.name : ex.type === 'MemberExpression' && !ex.computed ? ex.property.name : `p${i}`;
      if (!/^\w+$/.test(name)) name = `p${i}`;
      const exSrc = src.slice(ex.start, ex.end);
      if (names.has(name) && names.get(name) !== exSrc) name = `${name}${i}`;
      names.set(name, exSrc);
      text += `{${name}}`;
    });
    // Braces in the text itself are rare; keep them out of the key format.
    if (/\{\{|\}\}/.test(text)) return null;
    for (const [n, e] of names) params.push(n === e ? n : `${n}: ${e}`);
    addKey(text);
    return `tr(${JSON.stringify(text)}${params.length ? `, { ${params.join(', ')} }` : ''})`;
  };

  /** Wraps the prose literals inside an expression in a text position. `any`: a JSX child (any letters count). */
  const wrapExpr = (node, any = false) => {
    if (!node) return;
    switch (node.type) {
      case 'StringLiteral':
        if (done.has(node.start)) return;
        if (any ? /[A-Za-z]/.test(node.value) && !/^(https?:|mailto:|\/|#)/.test(node.value.trim()) && !/^[a-z0-9_.:/#?&=@+-]+-[a-z0-9-]+$/.test(node.value.trim()) : isProse(node.value)) {
          ms.overwrite(node.start, node.end, literalCode(node));
          done.add(node.start);
          count++;
        }
        return;
      case 'TemplateLiteral': {
        if (done.has(node.start)) return;
        const textOnly = node.quasis.map((q) => q.value.cooked).join(' ');
        if (isProse(textOnly) || /[‘’]/.test(textOnly)) {
          const code = literalCode(node);
          if (code) {
            ms.overwrite(node.start, node.end, code);
            done.add(node.start);
            count++;
          }
        }
        return;
      }
      case 'ConditionalExpression':
        wrapExpr(node.consequent, any);
        wrapExpr(node.alternate, any);
        return;
      case 'LogicalExpression':
        if (node.operator === '??' || node.operator === '||') wrapExpr(node.right, any);
        if (node.operator === '&&') wrapExpr(node.right, any);
        return;
      case 'BinaryExpression':
        if (node.operator === '+') {
          wrapExpr(node.left, any);
          wrapExpr(node.right, any);
        }
        return;
      case 'ParenthesizedExpression':
        wrapExpr(node.expression, any);
        return;
      case 'ArrayExpression':
        for (const el of node.elements) wrapExpr(el, any);
        return;
      default:
    }
  };

  /** Module-level UPPER_CASE constants: their prose values. */
  const wrapConst = (node) => {
    if (!node) return;
    if (node.type === 'StringLiteral' || node.type === 'TemplateLiteral') return wrapExpr(node);
    if (node.type === 'ArrayExpression') for (const el of node.elements) wrapConst(el);
    else if (node.type === 'ObjectExpression') {
      for (const p of node.properties) {
        if (p.type !== 'ObjectProperty') continue;
        const k = p.key.type === 'Identifier' ? p.key.name : p.key.value;
        if (NON_TEXT_KEYS.has(k)) continue;
        wrapConst(p.value);
      }
    } else if (node.type === 'ConditionalExpression' || node.type === 'LogicalExpression') wrapExpr(node);
    else if (node.type === 'ArrowFunctionExpression' && node.body.type !== 'BlockStatement') wrapExpr(node.body);
  };

  traverse(ast, {
    JSXText(path) {
      const raw = path.node.extra?.raw ?? path.node.value;
      if (!/[A-Za-z]/.test(raw)) return;
      const value = jsxTextValue(raw);
      if (!/[A-Za-z]{1,}/.test(value)) return;
      // Keep the whitespace React would drop as it is (line breaks around), wrap the text itself.
      const lead = raw.match(/^\s*/)[0];
      const trail = raw.match(/\s*$/)[0];
      const leadKept = lead.includes('\n') ? lead : '';
      const trailKept = trail.includes('\n') ? trail : '';
      addKey(value);
      ms.overwrite(path.node.start, path.node.end, `${leadKept}{tr(${JSON.stringify(value)})}${trailKept}`);
      count++;
    },
    JSXAttribute(path) {
      const name = path.node.name.type === 'JSXNamespacedName' ? '' : path.node.name.name;
      const v = path.node.value;
      if (!v) return;
      if (!TEXT_PROPS.has(name)) return;
      if (v.type === 'StringLiteral') {
        if (!/[A-Za-z]{2,}/.test(v.value)) return;
        addKey(v.value);
        ms.overwrite(v.start, v.end, `{tr(${JSON.stringify(v.value)})}`);
        done.add(v.start);
        count++;
      } else if (v.type === 'JSXExpressionContainer') wrapExpr(v.expression, true);
    },
    JSXExpressionContainer(path) {
      if (path.parent.type === 'JSXAttribute') return;
      wrapExpr(path.node.expression, true);
    },
    CallExpression(path) {
      const name = calleeName(path.node.callee);
      if (SKIP_CALLEES.test(name)) return;
      const base = name.split('.').pop();
      if (CALLS.has(name) || CALLS.has(base)) wrapExpr(path.node.arguments[0]);
    },
    NewExpression(path) {
      if (calleeName(path.node.callee) === 'Error') wrapExpr(path.node.arguments[0]);
    },
    ObjectProperty(path) {
      const k = path.node.key.type === 'Identifier' ? path.node.key.name : path.node.key.type === 'StringLiteral' ? path.node.key.value : '';
      if (path.node.computed) return;
      if (TEXT_KEYS.has(k)) wrapExpr(path.node.value);
    },
    ReturnStatement(path) {
      wrapExpr(path.node.argument);
    },
    ArrowFunctionExpression(path) {
      if (path.node.body.type !== 'BlockStatement') {
        const parent = path.parent;
        // (x) => 'Matn' passed as a render/label function
        if (parent.type !== 'CallExpression' || !SKIP_CALLEES.test(calleeName(parent.callee))) wrapExpr(path.node.body);
      }
    },
    VariableDeclarator(path) {
      const id = path.node.id.type === 'Identifier' ? path.node.id.name : '';
      const top = path.parentPath.parentPath.isProgram() || path.parentPath.parentPath.isExportNamedDeclaration();
      if (top && /^[A-Z][A-Z0-9_]*$/.test(id)) wrapConst(path.node.init);
      else if (path.node.init && (path.node.init.type === 'StringLiteral' || path.node.init.type === 'TemplateLiteral' || path.node.init.type === 'ConditionalExpression')) wrapExpr(path.node.init);
    },
    AssignmentExpression(path) {
      if (path.node.operator === '=' || path.node.operator === '??=' || path.node.operator === '||=') {
        const left = path.node.left;
        if (left.type === 'MemberExpression' && ['textContent', 'innerText', 'title', 'placeholder', 'ariaLabel'].includes(left.property.name)) wrapExpr(path.node.right);
        else if (left.type === 'Identifier') wrapExpr(path.node.right);
      }
    },
  });

  // Prose left unwrapped (for review).
  traverse(ast, {
    StringLiteral(path) {
      if (done.has(path.node.start) || !isProse(path.node.value)) return;
      const p = path.parent;
      if (p.type === 'ImportDeclaration' || p.type === 'ExportNamedDeclaration' || p.type === 'ExportAllDeclaration') return;
      if (p.type === 'JSXAttribute') return;
      if (p.type === 'ObjectProperty' && p.key === path.node) return;
      if (p.type === 'BinaryExpression' && ['===', '!==', '==', '!='].includes(p.operator)) return;
      if (p.type === 'SwitchCase') return;
      if (p.type === 'CallExpression' && SKIP_CALLEES.test(calleeName(p.callee))) return;
      report.skippedProse.push(`${relative(ROOT, file)}:${path.node.loc.start.line}  ${JSON.stringify(path.node.value).slice(0, 90)}`);
    },
  });

  if (count === 0) continue;
  // import { tr } from '<relative>/lib/i18n'
  let rel = relative(dirname(file), join(ROOT, 'lib/i18n')).replace(/\\/g, '/');
  if (!rel.startsWith('.')) rel = `./${rel}`;
  const existing = ast.program.body.find((n) => n.type === 'ImportDeclaration' && /lib\/i18n$|\.\/i18n$/.test(n.source.value));
  if (existing) {
    const hasTr = existing.specifiers.some((s) => s.local?.name === 'tr');
    if (!hasTr) {
      const last = existing.specifiers.at(-1);
      if (last && last.type === 'ImportSpecifier') ms.appendRight(last.end, ', tr');
      else ms.appendLeft(existing.end, `\nimport { tr } from '${rel}';`);
    }
  } else {
    const imports = ast.program.body.filter((n) => n.type === 'ImportDeclaration');
    const after = imports.length ? imports.at(-1).end : 0;
    ms.appendLeft(after, `${after ? '\n' : ''}import { tr } from '${rel}';${after ? '' : '\n'}`);
  }
  report.changed++;
  report.wrapped += count;
  if (!DRY) writeFileSync(file, ms.toString());
}

const out = Object.fromEntries([...keys.keys()].sort().map((k) => [k, [...keys.get(k)].sort()]));
writeFileSync(new URL('./keys.json', import.meta.url), JSON.stringify(out, null, 1));
writeFileSync(new URL('./skipped.txt', import.meta.url), report.skippedProse.join('\n'));
console.log(JSON.stringify({ files: report.files, changed: report.changed, wrapped: report.wrapped, keys: keys.size, skipped: report.skippedProse.length }));
