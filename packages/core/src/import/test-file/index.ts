/**
 * Reading a test from a teacher's file: the format is told from the bytes (not the name), the file is
 * checked (empty, too large, broken, protected, an old .doc/.xls, a picture instead of a document),
 * the questions are read and every question is checked. A scanned PDF (no text layer) is read by AI
 * only when it is configured — and then every answer waits for the teacher's confirmation.
 */
import { extractTable, extractionAvailable } from '../../ai/extract.js';
import { AppError, badRequest } from '../../lib/errors.js';
import { detectOffice } from '../../lib/filetype.js';
import { decodeText, readSpreadsheet, zipGuard } from '../tabular.js';
import { readDocx } from './docx.js';
import { readPdf } from './pdf.js';
import { questionsFromTable } from './table.js';
import { checkQuestions, parseTestLines } from './text.js';
import { type FileNote, MAX_QUESTIONS, MAX_TEST_FILE_BYTES, type ParsedQuestion, type ParsedTest, type SourceLine } from './types.js';

export * from './types.js';
export { checkQuestions } from './text.js';

/** What the reader understands — shown to the teacher when nothing was found. */
export const FORMAT_HINT =
  'Har savol raqam bilan («1.»), variantlar harf bilan («A)», «B)» …) boshlansin; to‘g‘ri javob oldiga «*» qo‘ying (masalan «*B) …») yoki oxirida «Javoblar: 1-B 2-A …» yozing. Excel’da: «Savol», «A», «B», «C», «D», «Javob» ustunlari.';

const isPdf = (b: Buffer) => b.subarray(0, 1024).includes(Buffer.from('%PDF-', 'latin1'));
const isOle = (b: Buffer) => b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));

function binaryKind(b: Buffer): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'rasm (PNG)';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'rasm (JPEG)';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'rasm (WebP)';
  if (b.toString('latin1', 0, 3) === 'GIF') return 'rasm (GIF)';
  if (b.toString('latin1', 4, 8) === 'ftyp') return 'video yoki rasm (HEIC)';
  if (b.toString('latin1', 0, 4) === 'Rar!' || (b[0] === 0x37 && b[1] === 0x7a && b[2] === 0xbc && b[3] === 0xaf)) return 'arxiv (RAR/7z)';
  if (b.toString('latin1', 0, 5) === '{\\rtf') return 'RTF';
  return null;
}

const ext = (name: string) => name.toLowerCase().match(/\.([a-z0-9]{1,5})$/)?.[1] ?? '';

/** The AI's rows (scanned PDF) → the same table reader, every answer marked for confirmation. */
async function readScannedPdf(buf: Buffer, userId: string | null): Promise<ParsedQuestion[]> {
  const columns = [
    { key: 'question', title: 'Savol matni', hint: 'exactly as printed, without its number' },
    ...['A', 'B', 'C', 'D', 'E', 'F'].map((l) => ({ key: l, title: `${l} variant`, hint: 'option text without the letter; empty if there is no such option' })),
    { key: 'answer', title: 'To‘g‘ri javob', hint: 'the letter of the visibly marked right option, or empty' },
  ];
  const result = await extractTable({ kind: 'exam_questions', columns, file: { mime: 'application/pdf', data: buf }, signal: AbortSignal.timeout(9 * 60_000), userId });
  const rows = [['Savol', 'A', 'B', 'C', 'D', 'E', 'F', 'Javob'], ...result.rows.map((r) => [r.question ?? '', r.A ?? '', r.B ?? '', r.C ?? '', r.D ?? '', r.E ?? '', r.F ?? '', r.answer ?? ''])];
  return questionsFromTable({ name: 'AI', rows }, 'ai')?.questions ?? [];
}

export type ReadOptions = { userId?: string | null };

/** Reads and checks a test file. Throws a clear 400/422/503 for a file that cannot be used. */
export async function readTestFile(buf: Buffer, fileName: string, opts: ReadOptions = {}): Promise<ParsedTest> {
  if (!buf.length) throw badRequest('Fayl bo‘sh.', 'file_empty');
  if (buf.length > MAX_TEST_FILE_BYTES) throw badRequest(`Fayl juda katta (eng ko‘pi ${MAX_TEST_FILE_BYTES / 1024 / 1024} MB).`, 'file_too_large');
  const notes: FileNote[] = [];
  let parsed: Omit<ParsedTest, 'notes' | 'images'> & { notes?: FileNote[]; images?: ParsedTest['images'] };
  const office = detectOffice(buf);
  const name = ext(fileName);

  if (isPdf(buf)) {
    const pdf = await readPdf(buf);
    const fromText = pdf.chars >= 20 ? parseTestLines(pdf.lines, { join: 'smart' }) : null;
    if (fromText?.questions.length) parsed = { format: 'pdf', ...fromText };
    else {
      // No text layer (a scan) — or text without any questions in it.
      const scanned = pdf.chars < Math.max(20, pdf.pages * 40);
      if (!scanned) throw new AppError(422, 'no_questions', `PDF’da savol topilmadi. ${FORMAT_HINT}`);
      if (!extractionAvailable())
        throw new AppError(
          422,
          'scanned_pdf',
          'PDF ichida matn yo‘q — u skaner qilingan (rasm). Uni o‘qish uchun serverda AI (Claude, ChatGPT yoki Gemini) sozlanmagan. Testni Word (.docx), matnli PDF yoki TXT ko‘rinishida yuklang.',
        );
      const questions = await readScannedPdf(buf, opts.userId ?? null);
      if (!questions.length) throw new AppError(422, 'no_questions', 'Skaner qilingan PDF’dan savol o‘qib bo‘lmadi. Testni Word (.docx) yoki TXT ko‘rinishida yuklang.');
      notes.push({ code: 'read_by_ai', level: 'warning', message: 'PDF skaner qilingan — savollarni AI o‘qidi. Har bir savol, variant va javobni asl fayl bilan solishtiring: xato bo‘lishi mumkin.' });
      parsed = { format: 'pdf', title: null, topic: null, timeLimitMin: null, questions, readByAi: true };
    }
  } else if (office === 'macro') {
    throw badRequest('Faylda makros bor — xavfsizlik uchun qabul qilinmaydi. Word’da «Saqlash → .docx (makrossiz)» qiling.', 'file_macro');
  } else if (office === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    const docx = readDocx(buf);
    const r = parseTestLines(docx.lines, { join: 'newline' });
    parsed = { format: 'docx', ...r, images: docx.images };
    for (const q of parsed.questions) {
      if (q.image && docx.unsupported.has(q.image)) {
        q.issues.push({ code: 'image_skipped', level: 'warning', message: `Savoldagi rasm saqlanmadi (${docx.unsupported.get(q.image)}) — PNG yoki JPEG qilib qo‘ying.` });
        q.image = null;
      }
    }
  } else if (office === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
    const { tables } = await readSpreadsheet(buf);
    const found = tables.map((t) => questionsFromTable(t)).find((r) => r?.questions.length);
    if (!found) throw new AppError(422, 'no_questions', `Excel faylida savol topilmadi. ${FORMAT_HINT}`);
    parsed = { format: 'xlsx', title: null, topic: null, timeLimitMin: null, questions: found.questions };
  } else if (office === 'application/vnd.openxmlformats-officedocument.presentationml.presentation') {
    throw badRequest('PowerPoint fayli test sifatida o‘qilmaydi. Savollarni Word (.docx), Excel, PDF yoki TXT ko‘rinishida yuklang.', 'file_type');
  } else if (buf[0] === 0x50 && buf[1] === 0x4b) {
    // A Word/Excel file cut short (no directory at the end) is broken; a whole ZIP of something else is not a test.
    zipGuard(buf, name === 'xlsx' ? 'Excel fayli' : name === 'docx' ? 'Word fayli' : 'Fayl');
    throw badRequest('Bu ZIP arxiv yoki tanilmagan fayl. Word (.docx), PDF, Excel (.xlsx), CSV yoki TXT yuklang.', 'file_type');
  } else if (isOle(buf)) {
    if (name === 'xls') throw badRequest('Eski .xls format qo‘llab-quvvatlanmaydi. Excel’da «Saqlash → Excel kitobi (.xlsx)» qiling.', 'file_type');
    throw badRequest('Eski Word (.doc) format qo‘llab-quvvatlanmaydi. Word’da «Saqlash → Word hujjati (.docx)» qilib qayta yuklang.', 'file_type');
  } else {
    const kind = binaryKind(buf);
    if (kind === 'RTF') throw badRequest('RTF format o‘qilmaydi. Word’da «Saqlash → Word hujjati (.docx)» qiling.', 'file_type');
    if (kind) throw badRequest(`Bu fayl — ${kind}. Test uchun Word (.docx), PDF, Excel (.xlsx), CSV yoki TXT yuklang.`, 'file_type');
    const hasNul = buf.subarray(0, 4096).includes(0) && !(buf[0] === 0xff && buf[1] === 0xfe) && !(buf[0] === 0xfe && buf[1] === 0xff);
    if (hasNul) throw badRequest('Fayl turi tanilmadi (matn emas). Word (.docx), PDF, Excel (.xlsx), CSV yoki TXT yuklang.', 'file_type');
    if (name === 'csv') {
      const { tables } = await readSpreadsheet(buf);
      const found = tables.map((t) => questionsFromTable(t)).find((r) => r?.questions.length);
      if (!found) throw new AppError(422, 'no_questions', `CSV faylida savol topilmadi. ${FORMAT_HINT}`);
      parsed = { format: 'csv', title: null, topic: null, timeLimitMin: null, questions: found.questions };
    } else {
      const lines: SourceLine[] = decodeText(buf)
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((text) => ({ text }));
      parsed = { format: 'txt', ...parseTestLines(lines, { join: 'newline' }) };
    }
  }

  if (!parsed.questions.length) throw new AppError(422, 'no_questions', `Faylda savol topilmadi. ${FORMAT_HINT}`);
  let questions = parsed.questions;
  if (questions.length > MAX_QUESTIONS) {
    notes.push({
      code: 'too_many',
      level: 'warning',
      message: `Faylda ${questions.length} ta savol bor — bitta testga eng ko‘pi ${MAX_QUESTIONS} ta. Birinchi ${MAX_QUESTIONS} tasi olindi, qolganini alohida test qiling.`,
    });
    questions = questions.slice(0, MAX_QUESTIONS);
  }
  const checked = checkQuestions(questions);
  const images = parsed.images ?? new Map();
  // Keep only the pictures that questions use.
  const used = new Set(checked.map((q) => q.image).filter(Boolean));
  for (const k of [...images.keys()]) if (!used.has(k)) images.delete(k);
  return { ...parsed, questions: checked, notes: [...(parsed.notes ?? []), ...notes], images };
}
