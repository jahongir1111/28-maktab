/**
 * PDF → lines for the test reader, from the text layer (PDF.js through `unpdf`, no native parts).
 * Page numbers and lines repeated on most pages (headers, footers) are dropped. A PDF without a text
 * layer (a scan) is reported as such — reading it needs AI (see index.ts), never guessing.
 */
import { badRequest } from '../../lib/errors.js';
import type { SourceLine } from './types.js';

export const MAX_PDF_PAGES = 80;

// PDF.js uses Promise.withResolvers (Node ≥ 22); the project also runs on Node 20.
const P = Promise as unknown as { withResolvers?: () => unknown };
if (typeof P.withResolvers !== 'function') {
  P.withResolvers = () => {
    let resolve!: (v: unknown) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };
}

export type PdfText = { lines: SourceLine[]; pages: number; chars: number };

export async function readPdf(buf: Buffer): Promise<PdfText> {
  const { getDocumentProxy, extractText } = await import('unpdf');
  let doc: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    doc = await getDocumentProxy(new Uint8Array(buf), { isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  } catch (err) {
    const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
    if (name === 'PasswordException') throw badRequest('PDF parol bilan himoyalangan — parolsiz nusxasini yuklang.', 'file_protected');
    throw badRequest('PDF fayli buzilgan yoki o‘qib bo‘lmadi.', 'file_corrupt');
  }
  try {
    if (doc.numPages > MAX_PDF_PAGES) throw badRequest(`PDF juda katta: ${doc.numPages} bet (eng ko‘pi ${MAX_PDF_PAGES}). Testni bir nechta faylga bo‘ling.`, 'file_too_large');
    let pages: string[];
    try {
      pages = (await extractText(doc, { mergePages: false })).text as string[];
    } catch {
      throw badRequest('PDF fayli buzilgan yoki o‘qib bo‘lmadi.', 'file_corrupt');
    }
    const pageLines = pages.map((p) => p.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()));
    // Lines on most pages (school name, «Variant 1») are headers or footers.
    const count = new Map<string, number>();
    for (const ls of pageLines) for (const l of new Set(ls)) if (l) count.set(l, (count.get(l) ?? 0) + 1);
    const repeated = pageLines.length >= 3 ? new Set([...count].filter(([l, n]) => n >= Math.ceil(pageLines.length * 0.6) && l.length < 80).map(([l]) => l)) : new Set<string>();
    const lines: SourceLine[] = [];
    let chars = 0;
    const PAGE_NUMBER = /^(?:-\s*)?\d{1,3}(?:\s*-)?$|^\d{1,3}\s*\/\s*\d{1,3}$|^(?:sahifa|bet|стр\.?|страница|page)\s*\d{1,3}$/iu;
    for (const ls of pageLines) {
      const filled = ls.filter(Boolean);
      const edge = new Set([filled[0], filled[filled.length - 1]]);
      for (const l of ls) {
        chars += l.replace(/\s/g, '').length;
        if (repeated.has(l)) continue;
        // A bare number at the top or bottom of a page is its page number.
        if (edge.has(l) && PAGE_NUMBER.test(l)) continue;
        lines.push({ text: l });
      }
    }
    return { lines, pages: pageLines.length, chars };
  } finally {
    await doc.destroy().catch(() => undefined);
  }
}
