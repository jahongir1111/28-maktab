import { inflateSync } from 'node:zlib';
/**
 * File type detection by content (never by the client-supplied name or MIME type) and removal of
 * privacy-sensitive metadata (EXIF GPS position, camera serials, XMP) from uploaded images.
 */

/** PDF and pictures — what most uploads (and the AI import) accept. */
export type MediaMime = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
/** Word, PowerPoint and Excel (Office Open XML) — accepted only as online-lesson materials. */
export type OfficeMime =
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  | 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export type StoredMime = MediaMime | OfficeMime;
/** Online-lesson recordings (stored by streaming, never kept in memory: lib/storage.ts). */
export type VideoMime = 'video/mp4' | 'video/webm';
/** Chat voice messages and audio files (services/chat.ts): what browsers and phones record, plus MP3. */
export type AudioMime = 'audio/webm' | 'audio/ogg' | 'audio/mp4' | 'audio/mpeg';

export const DOCX: OfficeMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const PPTX: OfficeMime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
export const XLSX: OfficeMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const MIME_EXT: Record<StoredMime | VideoMime | AudioMime, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  [DOCX]: 'docx',
  [PPTX]: 'pptx',
  [XLSX]: 'xlsx',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
} as Record<StoredMime | VideoMime | AudioMime, string>;

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Detects PDF, JPEG, PNG and WebP by their signatures; anything else is rejected by callers. */
export function detectMime(buf: Buffer): MediaMime | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIG)) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length >= 6 && (buf.toString('latin1', 0, 6) === 'GIF87a' || buf.toString('latin1', 0, 6) === 'GIF89a')) return 'image/gif';
  // The PDF header may be preceded by a few bytes of garbage; readers accept it within 1 KB.
  const head = buf.subarray(0, 1024).toString('latin1');
  if (head.includes('%PDF-')) return 'application/pdf';
  return null;
}

export const isImage = (mime: string) => mime.startsWith('image/');

/**
 * Word / PowerPoint / Excel files are ZIP containers whose central directory names the main part
 * (the names are stored uncompressed). Macro projects are refused: a lesson material never runs code.
 */
export function detectOffice(buf: Buffer): OfficeMime | 'macro' | null {
  if (!(buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04)) return null;
  const has = (name: string) => buf.includes(Buffer.from(name, 'latin1'));
  if (!has('[Content_Types].xml')) return null;
  if (has('vbaProject.bin')) return 'macro';
  if (has('word/document.xml')) return DOCX;
  if (has('ppt/presentation.xml')) return PPTX;
  if (has('xl/workbook.xml')) return XLSX;
  return null;
}

/** ISO base media brands browsers play as MP4 (QuickTime and HEIF/AVIF still images are not videos here). */
const MP4_BRANDS = new Set(['isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ', 'M4VP', 'dash', 'mmp4', 'MSNV', 'f4v ']);

/** MP4 ("ftyp" box with a video brand) or WebM (EBML header with the "webm" document type), from the first bytes. */
export function detectVideo(head: Buffer): VideoMime | null {
  if (head.length >= 12 && head.toString('latin1', 4, 8) === 'ftyp' && MP4_BRANDS.has(head.toString('latin1', 8, 12))) return 'video/mp4';
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3 && head.subarray(0, 4096).includes(Buffer.from('webm', 'latin1'))) return 'video/webm';
  return null;
}

/** Spreadsheet sniffing for imports: XLSX is a ZIP container, legacy XLS is an OLE2 compound file. */
/** MP4 brands of audio-only files (iPhone and Safari voice recordings, M4A). */
const M4A_BRANDS = new Set(['M4A ', 'M4B ', 'mp42', 'isom', 'iso5', 'iso6', 'mp41', 'dash']);

/**
 * A voice message or audio file by its first bytes: WebM/Matroska (Chrome, Firefox, Android), Ogg (Firefox),
 * MP4/M4A (Safari, iPhone) or MP3. The container says nothing about whether it holds sound only, so a recording is
 * taken as the kind the person chose (voice) — its size and length are limited by the chat.
 */
export function detectAudio(head: Buffer): AudioMime | null {
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'audio/webm';
  if (head.length >= 4 && head.toString('latin1', 0, 4) === 'OggS') return 'audio/ogg';
  if (head.length >= 12 && head.toString('latin1', 4, 8) === 'ftyp' && M4A_BRANDS.has(head.toString('latin1', 8, 12))) return 'audio/mp4';
  if (head.length >= 3 && head.toString('latin1', 0, 3) === 'ID3') return 'audio/mpeg';
  if (head.length >= 2 && head[0] === 0xff && (head[1]! & 0xe0) === 0xe0 && (head[1]! & 0x06) !== 0) return 'audio/mpeg';
  return null;
}

export function detectSpreadsheet(buf: Buffer): 'xlsx' | 'xls' | null {
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) return 'xlsx';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) return 'xls';
  return null;
}

/**
 * Active content we refuse to store: scripts, launch actions and embedded files. The check is a
 * best-effort scan of the raw bytes (names inside compressed object streams are not visible).
 */
/** A name in a PDF may be written with #xx escapes: «/J#61vaScript» is «/JavaScript». */
const unescapeNames = (s: string) => s.replace(/#([0-9a-fA-F]{2})/g, (_m, h: string) => String.fromCharCode(Number.parseInt(h, 16)));
const PDF_RULES: [RegExp, string][] = [
  [/\/(JavaScript|JS)\b/, 'PDF ichida skript bor — xavfsizlik uchun qabul qilinmaydi.'],
  [/\/Launch\b/, 'PDF fayl dastur ishga tushirishga urinadi — qabul qilinmaydi.'],
  [/\/EmbeddedFiles?\b/, 'PDF ichiga boshqa fayl joylangan — qabul qilinmaydi.'],
  [/\/(RichMedia|XFA)\b/, 'PDF ichida faol tarkib (RichMedia yoki XFA forma) bor — qabul qilinmaydi.'],
];
function riskIn(text: string): string | null {
  const t = unescapeNames(text);
  for (const [re, message] of PDF_RULES) if (re.test(t)) return message;
  return null;
}
/** How much of a PDF's object streams is unpacked to be looked into (a «zip bomb» stops there). */
const OBJSTM_BUDGET = 64 * 1024 * 1024;

/**
 * Active content in a PDF: scripts, launching programs, embedded files, RichMedia/XFA. Looked for in the
 * file as written (names with #xx escapes decoded) and inside compressed object streams (/Type /ObjStm), where
 * whole dictionaries — a script action too — can be hidden from a plain search.
 */
export function pdfRisk(buf: Buffer): string | null {
  const s = buf.toString('latin1');
  const plain = riskIn(s);
  if (plain) return plain;
  let budget = OBJSTM_BUDGET;
  const marker = /stream\r?\n/g;
  for (let m = marker.exec(s); m; m = marker.exec(s)) {
    if (s.slice(Math.max(0, m.index - 3), m.index) === 'end') continue;
    const start = m.index + m[0].length;
    const end = s.indexOf('endstream', start);
    if (end < 0) break;
    marker.lastIndex = end + 9;
    // The stream's dictionary: from its object's start to the «stream» keyword.
    const dict = unescapeNames(s.slice(Math.max(s.lastIndexOf(' obj', m.index), m.index - 4096, 0), m.index));
    if (!/\/Type\s*\/ObjStm\b/.test(dict)) continue;
    let unpacked: Buffer;
    try {
      unpacked = inflateSync(buf.subarray(start, end), { maxOutputLength: budget });
    } catch {
      return 'PDF tuzilmasini tekshirib bo‘lmadi (siqilgan qismi o‘qilmadi yoki juda katta) — boshqa dasturda qayta saqlab yuklang.';
    }
    budget -= unpacked.length;
    const hidden = riskIn(unpacked.toString('latin1'));
    if (hidden) return hidden;
  }
  return null;
}

/** Page count from uncompressed page-tree dictionaries, or null when it cannot be read reliably. */
export function pdfPageCount(buf: Buffer): number | null {
  const s = buf.toString('latin1');
  let best: number | null = null;
  for (const m of s.matchAll(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages\b/g)) {
    const n = Number(m[1] ?? m[2]);
    if (Number.isInteger(n) && n > 0 && n < 10_000) best = Math.max(best ?? 0, n);
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Metadata stripping
// ---------------------------------------------------------------------------------------------

/** Reads the EXIF orientation (1–8) from a JPEG APP1 "Exif" payload, if present. */
function exifOrientation(app1: Buffer): number | null {
  // app1 = "Exif\0\0" + TIFF
  if (app1.length < 14 || app1.toString('latin1', 0, 6) !== 'Exif\0\0') return null;
  const tiff = app1.subarray(6);
  const le = tiff.toString('latin1', 0, 2) === 'II';
  if (!le && tiff.toString('latin1', 0, 2) !== 'MM') return null;
  const u16 = (o: number) => (le ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
  const u32 = (o: number) => (le ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));
  try {
    const ifd = u32(4);
    const entries = u16(ifd);
    for (let i = 0; i < entries; i++) {
      const e = ifd + 2 + i * 12;
      if (u16(e) === 0x0112) {
        const v = u16(e + 8);
        return v >= 1 && v <= 8 ? v : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** Minimal APP1 segment that keeps only the orientation, so phone photos still display upright. */
function orientationSegment(orientation: number): Buffer {
  const tiff = Buffer.alloc(26);
  tiff.write('MM', 0, 'latin1');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4); // IFD0 offset
  tiff.writeUInt16BE(1, 8); // one entry
  tiff.writeUInt16BE(0x0112, 10); // Orientation
  tiff.writeUInt16BE(3, 12); // SHORT
  tiff.writeUInt32BE(1, 14); // count
  tiff.writeUInt16BE(orientation, 18); // value (left-justified in the 4-byte field)
  tiff.writeUInt32BE(0, 22); // no next IFD
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const header = Buffer.from([0xff, 0xe1, 0, 0]);
  header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([header, payload]);
}

/** Drops APP1 (EXIF/XMP) and APP13 (IPTC) segments from a JPEG, keeping only the orientation. */
export function stripJpegMetadata(buf: Buffer): Buffer {
  if (!(buf[0] === 0xff && buf[1] === 0xd8)) return buf;
  const out: Buffer[] = [buf.subarray(0, 2)];
  let orientation: number | null = null;
  let pos = 2;
  while (pos + 4 <= buf.length) {
    if (buf[pos] !== 0xff) return buf; // malformed — keep the original rather than corrupt it
    const marker = buf[pos + 1]!;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(buf.subarray(pos, pos + 2));
      pos += 2;
      continue;
    }
    if (marker === 0xda) {
      // Start of scan: compressed image data follows until the end; copy verbatim.
      out.push(buf.subarray(pos));
      if (orientation && orientation !== 1) {
        // Keep a JFIF APP0 header first if there is one; the orientation segment goes right after it.
        const afterJfif = out[1]?.[0] === 0xff && out[1]?.[1] === 0xe0 ? 2 : 1;
        out.splice(afterJfif, 0, orientationSegment(orientation));
      }
      return Buffer.concat(out);
    }
    const len = buf.readUInt16BE(pos + 2);
    if (len < 2 || pos + 2 + len > buf.length) return buf;
    const segment = buf.subarray(pos, pos + 2 + len);
    if (marker === 0xe1) {
      orientation = orientation ?? exifOrientation(segment.subarray(4));
    } else if (marker !== 0xed && marker !== 0xfe) {
      // keep everything except APP1 (EXIF/XMP), APP13 (IPTC) and COM (free-text comments)
      out.push(segment);
    }
    pos += 2 + len;
  }
  return buf;
}

const PNG_DROP = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

/** Removes EXIF and text chunks (which may hold XMP, GPS or author data) from a PNG. */
export function stripPngMetadata(buf: Buffer): Buffer {
  if (!buf.subarray(0, 8).equals(PNG_SIG)) return buf;
  const out: Buffer[] = [buf.subarray(0, 8)];
  let pos = 8;
  while (pos + 12 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const end = pos + 12 + len;
    if (end > buf.length) return buf;
    if (!PNG_DROP.has(type)) out.push(buf.subarray(pos, end));
    pos = end;
    if (type === 'IEND') break;
  }
  return Buffer.concat(out);
}

/** Removes EXIF and XMP chunks from a WebP container and clears the matching VP8X flags. */
export function stripWebpMetadata(buf: Buffer): Buffer {
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') return buf;
  const chunks: Buffer[] = [];
  let pos = 12;
  while (pos + 8 <= buf.length) {
    const type = buf.toString('latin1', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const end = pos + 8 + size + (size % 2);
    if (pos + 8 + size > buf.length) return buf;
    if (type !== 'EXIF' && type !== 'XMP ') {
      const chunk = Buffer.from(buf.subarray(pos, Math.min(end, buf.length)));
      if (type === 'VP8X' && chunk.length >= 9) chunk[8] = chunk[8]! & ~0x0c; // clear EXIF (0x08) and XMP (0x04) flags
      chunks.push(chunk);
    }
    pos = end;
  }
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'latin1');
  return Buffer.concat([header, body]);
}

export function stripImageMetadata(buf: Buffer, mime: StoredMime): Buffer {
  if (mime === 'image/jpeg') return stripJpegMetadata(buf);
  if (mime === 'image/png') return stripPngMetadata(buf);
  if (mime === 'image/webp') return stripWebpMetadata(buf);
  return buf;
}
