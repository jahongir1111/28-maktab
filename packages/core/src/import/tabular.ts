/**
 * Reads uploaded spreadsheets (XLSX, CSV) into plain string tables.
 * - XLSX: ZIP sizes are checked before unpacking (zip-bomb guard); every sheet is read.
 * - CSV: UTF-8 (with/without BOM), UTF-16 or Windows-1251 (old Excel exports); the delimiter
 *   (`;` from Uzbek/Russian Excel, `,` or tab) is detected from the first lines.
 */
import { parse as parseCsv } from 'csv-parse/sync';
import readXlsxFile from 'read-excel-file/node';
import { badRequest } from '../lib/errors.js';
import { detectSpreadsheet } from '../lib/filetype.js';

export type Table = { name: string; rows: string[][] };
export const MAX_ROWS = 5000;
const MAX_UNZIPPED = 80 * 1024 * 1024;
const MAX_ENTRIES = 3000;

/** Sums uncompressed sizes from the ZIP central directory without inflating anything. */
export function zipGuard(buf: Buffer, what = 'Excel fayli'): void {
  const min = Math.max(0, buf.length - 65_557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw badRequest(`${what} buzilgan yoki to‘liq yuklanmagan.`, 'file_corrupt');
  const entries = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (entries > MAX_ENTRIES) throw badRequest(`${what} juda murakkab.`, 'file_too_complex');
  let pos = cdOffset;
  let total = 0;
  for (let n = 0; n < entries; n++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) throw badRequest(`${what} buzilgan.`, 'file_corrupt');
    const size = buf.readUInt32LE(pos + 24);
    if (size === 0xffffffff) throw badRequest(`${what} juda katta.`, 'file_too_large');
    total += size;
    if (total > MAX_UNZIPPED) throw badRequest(`${what} ochilganda juda katta bo‘ladi.`, 'file_too_large');
    pos += 46 + buf.readUInt16LE(pos + 28) + buf.readUInt16LE(pos + 30) + buf.readUInt16LE(pos + 32);
  }
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Spreadsheet cell → trimmed text. Time-only cells become "HH:MM", dates "YYYY-MM-DD". */
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return '';
    if (v.getUTCFullYear() <= 1900) return `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}`;
    const date = `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
    return v.getUTCHours() || v.getUTCMinutes() ? `${date} ${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}` : date;
  }
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return '';
    return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6);
  }
  if (typeof v === 'boolean') return v ? 'ha' : 'yo‘q';
  return String(v).replace(/\r\n?/g, '\n').trim();
}

/** Text bytes → string: UTF-8 (with/without BOM), UTF-16, or Windows-1251 (old Uzbek/Russian files). */
export function decodeText(buf: Buffer): string {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString('utf8');
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf.subarray(2));
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1251').decode(buf);
  }
}

function detectDelimiter(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .slice(0, 10);
  let best = ',';
  let bestScore = -1;
  for (const d of [';', '\t', ',']) {
    const counts = lines.map((l) => l.split(d).length - 1);
    const nonZero = counts.filter((c) => c > 0);
    if (nonZero.length === 0) continue;
    // Prefer delimiters that appear on most lines with a consistent count.
    const consistent = nonZero.filter((c) => c === nonZero[0]).length;
    const score = nonZero.length * 10 + consistent;
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

export async function readSpreadsheet(buf: Buffer): Promise<{ source: 'xlsx' | 'csv'; tables: Table[] }> {
  const type = detectSpreadsheet(buf);
  if (type === 'xls') throw badRequest('Eski .xls format qo‘llab-quvvatlanmaydi. Faylni Excel’da «Saqlash → Excel kitobi (.xlsx)» qilib qayta saqlang.', 'xls_not_supported');
  if (type === 'xlsx') {
    zipGuard(buf);
    let sheets: { sheet: string; data: unknown[][] }[];
    try {
      sheets = (await readXlsxFile(buf)) as { sheet: string; data: unknown[][] }[];
    } catch {
      throw badRequest('Excel faylini o‘qib bo‘lmadi. U buzilgan yoki parol bilan himoyalangan bo‘lishi mumkin.', 'file_corrupt');
    }
    const tables = sheets.map((s) => ({ name: s.sheet, rows: s.data.slice(0, MAX_ROWS + 50).map((r) => r.map(cellText)) }));
    if (tables.reduce((n, t) => n + t.rows.length, 0) > MAX_ROWS + 50 * tables.length) throw badRequest(`Bir faylda ko‘pi bilan ${MAX_ROWS} qator bo‘lsin.`, 'too_many_rows');
    return { source: 'xlsx', tables };
  }
  if (buf.subarray(0, 4096).includes(0)) {
    // NUL bytes: binary file that is neither XLSX nor UTF-16 text.
    if (!(buf[0] === 0xff && buf[1] === 0xfe) && !(buf[0] === 0xfe && buf[1] === 0xff)) {
      throw badRequest('Fayl turi tanilmadi. Excel (.xlsx), CSV, PDF yoki rasm yuboring.', 'file_type');
    }
  }
  const text = decodeText(buf);
  let rows: string[][];
  try {
    rows = parseCsv(text, { delimiter: detectDelimiter(text), relax_column_count: true, relax_quotes: true, skip_empty_lines: false, bom: true, to: MAX_ROWS + 50 }) as string[][];
  } catch {
    throw badRequest('CSV faylini o‘qib bo‘lmadi. Ustunlar «;» yoki «,» bilan ajratilganini tekshiring.', 'file_corrupt');
  }
  return { source: 'csv', tables: [{ name: 'CSV', rows: rows.map((r) => r.map((c) => cellText(c))) }] };
}
