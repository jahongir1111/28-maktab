/**
 * Word (.docx) → lines for the test reader: the text of every paragraph (tables and text boxes
 * included), the labels of automatic numbering («1.», «A)» that Word draws itself), the formatting
 * of each character (bold, underline, highlight, colour — a common way to mark the right answer) and
 * the pictures in the paragraphs. Deleted tracked changes and field codes are left out.
 */
import { strFromU8, unzipSync } from 'fflate';
import { badRequest } from '../../lib/errors.js';
import { zipGuard } from '../tabular.js';
import { BOLD, COLORED, type ImageData, MARKED, type SourceLine, UNDERLINE } from './types.js';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    }
    return ENTITY[e.toLowerCase()] ?? '';
  });
const attr = (rest: string, name: string) => {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(rest);
  return m ? decodeXml(m[1]!) : null;
};
const off = (v: string | null) => v !== null && /^(0|false|off|none)$/i.test(v);

// ------------------------------------------------------------------ automatic numbering

type Level = { fmt: string; text: string; start: number };
type Numbering = { levels: Map<string, Level[]>; nums: Map<string, { abstractId: string; starts: Map<number, number> }> };

function readNumbering(xml: string | null): Numbering {
  const levels = new Map<string, Level[]>();
  const nums = new Map<string, { abstractId: string; starts: Map<number, number> }>();
  if (!xml) return { levels, nums };
  for (const a of xml.matchAll(/<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g)) {
    const list: Level[] = [];
    for (const l of a[2]!.matchAll(/<w:lvl\b[^>]*w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g)) {
      const body = l[2]!;
      list[Number(l[1])] = {
        fmt: /<w:numFmt\b[^>]*w:val="([^"]*)"/.exec(body)?.[1] ?? 'decimal',
        text: decodeXml(/<w:lvlText\b[^>]*w:val="([^"]*)"/.exec(body)?.[1] ?? ''),
        start: Number(/<w:start\b[^>]*w:val="(\d+)"/.exec(body)?.[1] ?? 1),
      };
    }
    levels.set(a[1]!, list);
  }
  for (const n of xml.matchAll(/<w:num\b[^>]*w:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g)) {
    const abstractId = /<w:abstractNumId\b[^>]*w:val="(\d+)"/.exec(n[2]!)?.[1];
    if (!abstractId) continue;
    const starts = new Map<number, number>();
    for (const o of n[2]!.matchAll(/<w:lvlOverride\b[^>]*w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvlOverride>/g)) {
      const s = /<w:startOverride\b[^>]*w:val="(\d+)"/.exec(o[2]!)?.[1];
      if (s) starts.set(Number(o[1]), Number(s));
    }
    nums.set(n[1]!, { abstractId, starts });
  }
  return { levels, nums };
}

const RU = 'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЭЮЯ';
function letters(n: number, alphabet: string) {
  let out = '';
  let k = n;
  while (k > 0) {
    k -= 1;
    out = alphabet[k % alphabet.length] + out;
    k = Math.floor(k / alphabet.length);
  }
  return out;
}
function roman(n: number) {
  const map: [number, string][] = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let out = '';
  let k = n;
  for (const [v, s] of map)
    while (k >= v) {
      out += s;
      k -= v;
    }
  return out;
}
function formatNumber(n: number, fmt: string): string | null {
  switch (fmt) {
    case 'bullet':
      return null;
    case 'none':
      return '';
    case 'upperLetter':
      return letters(n, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    case 'lowerLetter':
      return letters(n, 'abcdefghijklmnopqrstuvwxyz');
    case 'upperRoman':
      return roman(n);
    case 'lowerRoman':
      return roman(n).toLowerCase();
    case 'russianUpper':
      return letters(n, RU);
    case 'russianLower':
      return letters(n, RU.toLowerCase());
    case 'decimalZero':
      return String(n).padStart(2, '0');
    default:
      return String(n);
  }
}

/** Word's counters: one set per list; a level counting on resets the deeper ones. */
function numberer(def: Numbering) {
  const counters = new Map<string, number[]>();
  return (numId: string, ilvl: number): string | null => {
    const num = def.nums.get(numId);
    const levels = num ? def.levels.get(num.abstractId) : undefined;
    const level = levels?.[ilvl];
    if (!num || !levels || !level) return null;
    const c = counters.get(numId) ?? [];
    c[ilvl] = c[ilvl] === undefined ? (num.starts.get(ilvl) ?? level.start) : c[ilvl]! + 1;
    c.length = ilvl + 1;
    counters.set(numId, c);
    if (level.fmt === 'bullet') return null;
    let ok = true;
    const label = level.text.replace(/%([1-9])/g, (_m, d: string) => {
      const k = Number(d) - 1;
      const lv = levels[k];
      const value = c[k] ?? lv?.start ?? 1;
      const s = formatNumber(value, lv?.fmt ?? 'decimal');
      if (s === null) ok = false;
      return s ?? '';
    });
    return ok ? label.trim() : null;
  };
}

// ------------------------------------------------------------------ pictures

function sniffImage(data: Uint8Array): ImageData['mime'] | string {
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'image/png';
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data[0] === 0x52 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x46 && data[8] === 0x57 && data[9] === 0x45 && data[10] === 0x42 && data[11] === 0x50) return 'image/webp';
  if (data[0] === 0x47 && data[1] === 0x49 && data[2] === 0x46) return 'GIF';
  if (data[0] === 0x01 && data[1] === 0x00 && data[2] === 0x00 && data[3] === 0x00) return 'EMF';
  if (data[0] === 0xd7 && data[1] === 0xcd && data[2] === 0xc6 && data[3] === 0x9a) return 'WMF';
  return 'noma’lum';
}

// ------------------------------------------------------------------ document

/** Wingdings/Symbol characters teachers use as ticks next to the right answer. */
const TICKS = new Set(['F0FC', 'F0FE', 'F0D6', 'F0A8', 'F052']);

const SKIP = new Set(['w:del', 'w:delText', 'w:instrText', 'mc:Fallback', 'w:fldData', 'w:moveFrom', 'w:footnoteReference', 'w:commentReference']);

export type DocxContent = {
  lines: SourceLine[];
  images: Map<string, ImageData>;
  /** Pictures that cannot be shown (EMF, WMF, GIF, too large): path → reason. */
  unsupported: Map<string, string>;
};

export function readDocx(buf: Buffer): DocxContent {
  zipGuard(buf, 'Word fayli');
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), {
      filter: (f) =>
        f.name === 'word/document.xml' || f.name === 'word/numbering.xml' || f.name === 'word/_rels/document.xml.rels' || (f.name.startsWith('word/media/') && f.originalSize <= MAX_IMAGE_BYTES),
    });
  } catch {
    throw badRequest('Word fayli buzilgan yoki to‘liq yuklanmagan — ochib bo‘lmadi.', 'file_corrupt');
  }
  const doc = files['word/document.xml'];
  if (!doc) throw badRequest('Word fayli buzilgan: ichida hujjat matni yo‘q.', 'file_corrupt');
  const xml = strFromU8(doc);
  const rels = new Map<string, string>();
  const relsXml = files['word/_rels/document.xml.rels'];
  if (relsXml) {
    for (const m of strFromU8(relsXml).matchAll(/<Relationship\b([^>]*)\/?>/g)) {
      const id = attr(m[1]!, 'Id');
      const target = attr(m[1]!, 'Target');
      if (id && target && !/TargetMode="External"/.test(m[1]!)) rels.set(id, target.replace(/^\.?\//, '').replace(/^\.\.\//, ''));
    }
  }
  const num = numberer(readNumbering(files['word/numbering.xml'] ? strFromU8(files['word/numbering.xml']) : null));

  type Para = { chars: string[]; fmt: number[]; images: string[]; numId: string | null; ilvl: number };
  const lines: SourceLine[] = [];
  const stack: Para[] = [];
  let para: Para | null = null;
  let inPPr = false;
  let inRun = false;
  let inRPr = false;
  let inT = false;
  let runFmt = 0;
  let skip = 0;
  const add = (s: string) => {
    if (!para || skip) return;
    for (const ch of s) {
      para.chars.push(ch);
      para.fmt.push(runFmt);
    }
  };
  const finish = (p: Para) => {
    const label = p.numId && p.numId !== '0' ? num(p.numId, p.ilvl) : null;
    const chars = label ? [...`${label} `, ...p.chars] : p.chars;
    const fmt = label ? [...new Array<number>(label.length + 1).fill(0), ...p.fmt] : p.fmt;
    // A line break inside a paragraph (Shift+Enter) makes separate lines.
    let start = 0;
    let first = true;
    for (let i = 0; i <= chars.length; i++) {
      if (i < chars.length && chars[i] !== '\n') continue;
      lines.push({ text: chars.slice(start, i).join(''), fmt: Uint8Array.from(fmt.slice(start, i)), images: first ? p.images : [] });
      first = false;
      start = i + 1;
    }
  };

  const TAG = /<(\/?)([A-Za-z][\w.-]*:[A-Za-z][\w.-]*|[A-Za-z][\w.-]*)([^>]*?)(\/?)>|([^<]+)/g;
  for (let m = TAG.exec(xml); m; m = TAG.exec(xml)) {
    if (m[5] !== undefined) {
      if (inT) add(decodeXml(m[5]));
      continue;
    }
    const closing = m[1] === '/';
    const name = m[2]!;
    const rest = m[3] ?? '';
    const selfClosing = m[4] === '/';
    if (SKIP.has(name)) {
      if (!selfClosing) skip += closing ? -1 : 1;
      if (skip < 0) skip = 0;
      continue;
    }
    switch (name) {
      case 'w:p':
        if (selfClosing) lines.push({ text: '' });
        else if (!closing) {
          if (para) stack.push(para);
          para = { chars: [], fmt: [], images: [], numId: null, ilvl: 0 };
        } else if (para) {
          finish(para);
          para = stack.pop() ?? null;
        }
        break;
      case 'w:pPr':
        if (!selfClosing) inPPr = !closing;
        break;
      case 'w:numId':
        if (inPPr && para) para.numId = attr(rest, 'w:val');
        break;
      case 'w:ilvl':
        if (inPPr && para) para.ilvl = Number(attr(rest, 'w:val') ?? 0) || 0;
        break;
      case 'w:r':
        if (!selfClosing) {
          inRun = !closing;
          if (!closing) runFmt = 0;
        }
        break;
      case 'w:rPr':
        if (!selfClosing && inRun && !inPPr) inRPr = !closing;
        break;
      case 'w:b':
        if (inRPr && !closing && !off(attr(rest, 'w:val'))) runFmt |= BOLD;
        break;
      case 'w:u':
        if (inRPr && !closing && !off(attr(rest, 'w:val'))) runFmt |= UNDERLINE;
        break;
      case 'w:highlight':
        if (inRPr && !closing && !off(attr(rest, 'w:val'))) runFmt |= MARKED;
        break;
      case 'w:shd': {
        const fill = attr(rest, 'w:fill');
        if (inRPr && !closing && fill && !/^(auto|ffffff|none)$/i.test(fill)) runFmt |= MARKED;
        break;
      }
      case 'w:color': {
        const v = attr(rest, 'w:val');
        if (inRPr && !closing && v && !/^(auto|000000)$/i.test(v)) runFmt |= COLORED;
        break;
      }
      case 'w:t':
        if (!selfClosing) inT = !closing;
        break;
      case 'w:tab':
        if (inRun && !inPPr && !closing) add(' ');
        break;
      case 'w:br':
      case 'w:cr':
        if (inRun && !inPPr && !closing) add('\n');
        break;
      case 'w:noBreakHyphen':
        if (inRun && !closing) add('-');
        break;
      case 'w:sym': {
        const ch = (attr(rest, 'w:char') ?? '').toUpperCase();
        if (inRun && !closing && TICKS.has(ch)) add('✓');
        break;
      }
      case 'a:blip': {
        const id = attr(rest, 'r:embed');
        if (para && !skip && id && rels.has(id)) para.images.push(`word/${rels.get(id)}`);
        break;
      }
      case 'v:imagedata': {
        const id = attr(rest, 'r:id');
        if (para && !skip && id && rels.has(id)) para.images.push(`word/${rels.get(id)}`);
        break;
      }
      default:
        break;
    }
  }
  if (para) finish(para);

  const images = new Map<string, ImageData>();
  const unsupported = new Map<string, string>();
  for (const l of lines)
    for (const path of l.images ?? []) {
      if (images.has(path) || unsupported.has(path)) continue;
      const data = files[path];
      if (!data) {
        unsupported.set(path, 'juda katta yoki topilmadi');
        continue;
      }
      const mime = sniffImage(data);
      if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp') images.set(path, { mime, data: Buffer.from(data) });
      else unsupported.set(path, mime);
    }
  return { lines, images, unsupported };
}
