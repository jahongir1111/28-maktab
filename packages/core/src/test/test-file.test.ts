import PDFDocument from 'pdfkit';
import { afterEach, describe, expect, it } from 'vitest';
import writeXlsxFile from 'write-excel-file/node';
import { setTableExtractorForTests } from '../ai/extract.js';
import { readTestFile } from '../import/test-file/index.js';
import { parseTestLines } from '../import/test-file/text.js';
import { buildDocx, TEST_PNG } from '../testing/test-files.js';

/**
 * «Fayldan test»: real DOCX (numbering, formatting, a picture), PDF (pdfkit), XLSX, CSV and TXT files;
 * nothing is added that the file does not say, unclear answers wait for the teacher, bad files get a
 * clear reason.
 */
afterEach(() => setTableExtractorForTests(undefined));

const txt = (s: string) => Buffer.from(s, 'utf8');
const codes = (q: { issues: { code: string }[] }) => q.issues.map((i) => i.code);

function pdf(lines: string[], opts: { image?: boolean } = {}): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4' });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((r) => doc.on('end', () => r(Buffer.concat(chunks))));
  if (opts.image) doc.image(TEST_PNG, 50, 50, { width: 400 });
  for (const l of lines) doc.fontSize(12).text(l);
  doc.end();
  return done;
}

describe('test file: text layouts', () => {
  it('numbered questions, lettered options, marks, an answer line and an answer key', async () => {
    const r = await readTestFile(
      txt(`Biologiya fanidan nazorat testi
Mavzu: Hujayra tuzilishi
Vaqt: 40 daqiqa

1. Hujayraning energiya stansiyasi qaysi organoid?
A) Ribosoma
*B) Mitoxondriya
C) Yadro    D) Lizosoma
2. O‘simlik hujayrasida bo‘ladi:
A) xloroplast (to‘g‘ri)
B) sentriola
C) C++
3. Quyidagilardan qaysilari to‘g‘ri?
1) mitoz
2) meyoz
A) 1 va 2  B) faqat 1  C) faqat 2
Javob: A
4. Poytaxt? A) Samarqand B) Toshkent
Javoblar: 4-B`),
      'test.txt',
    );
    expect(r).toMatchObject({ format: 'txt', title: 'Biologiya fanidan nazorat testi', topic: 'Hujayra tuzilishi', timeLimitMin: 40, notes: [] });
    expect(r.questions.map((q) => [q.number, q.text, q.options, q.correct, q.correctFrom, q.needsConfirm])).toEqual([
      [1, 'Hujayraning energiya stansiyasi qaysi organoid?', ['Ribosoma', 'Mitoxondriya', 'Yadro', 'Lizosoma'], [1], 'marker', false],
      [2, 'O‘simlik hujayrasida bo‘ladi:', ['xloroplast', 'sentriola', 'C++'], [0], 'marker', false],
      // «1) … 2) …» inside a question stay part of it.
      [3, 'Quyidagilardan qaysilari to‘g‘ri?\n1) mitoz\n2) meyoz', ['1 va 2', 'faqat 1', 'faqat 2'], [0], 'key', false],
      [4, 'Poytaxt?', ['Samarqand', 'Toshkent'], [1], 'key', false],
    ]);
    expect(r.questions.every((q) => q.issues.length === 0)).toBe(true);
  });

  it('Cyrillic labels, a letters-only key, numbered options, short answers and HEMIS', () => {
    const lines = (s: string) => s.split('\n').map((text) => ({ text }));
    const cyr = parseTestLines(lines('1. Столица Узбекистана?\nА) Самарканд\nБ) Бухара\nВ) Ташкент\nОтвет: В'), { join: 'newline' });
    expect(cyr.questions[0]).toMatchObject({ options: ['Самарканд', 'Бухара', 'Ташкент'], correct: [2], correctFrom: 'key' });
    const seq = parseTestLines(lines('1. Bir? A) x B) y\n2. Ikki? A) p B) q\nJavoblar: BA'), { join: 'newline' });
    expect(seq.questions.map((q) => q.correct)).toEqual([[1], [0]]);
    const numeric = parseTestLines(lines('1. Qaysi son juft?\n1) 3\n2) 4\n3) 5\nJavob: 2\n2. Qaysi son toq?\n1) 2\n2) 7\nJavob: 2'), { join: 'newline' });
    expect(numeric.questions.map((q) => [q.options, q.correct])).toEqual([
      [['3', '4', '5'], [1]],
      [['2', '7'], [1]],
    ]);
    const short = parseTestLines(lines('1. O‘zbekiston poytaxti?\nJavob: Toshkent\n2. 3·3?\nJavob: 9'), { join: 'newline' });
    expect(short.questions.map((q) => [q.type, q.correct])).toEqual([
      ['short', ['Toshkent']],
      ['short', ['9']],
    ]);
    const hemis = parseTestLines(lines('Hujayra nima?\n====\n#Hayot birligi\n====\nMolekula\n++++\nSuv formulasi?\n====\nCO2\n====\n#H2O\n++++'), { join: 'newline' });
    expect(hemis.questions.map((q) => [q.text, q.options, q.correct, q.correctFrom])).toEqual([
      ['Hujayra nima?', ['Hayot birligi', 'Molekula'], [0], 'marker'],
      ['Suv formulasi?', ['CO2', 'H2O'], [1], 'marker'],
    ]);
  });

  it('reports what is wrong: no text, few or repeated options, no answer, repeated questions, two different answers', async () => {
    const r = await readTestFile(
      txt(`1. Variantsiz savol
2. Takror?
A) bir
B) Bir
3.
A) x
B) y
4. Hujayra nima?
A) a
B) b
5. Hujayra nima?
A) a
B) b
*C) c
6. Ikki javob?
*A) p
B) q
Javoblar: 4-A 6-B 9-C`),
      'x.txt',
    );
    const byNumber = Object.fromEntries(r.questions.map((q) => [q.number, codes(q)]));
    expect(byNumber[1]).toEqual(['few_options']);
    expect(byNumber[2]).toEqual(['duplicate_options', 'no_correct']);
    expect(byNumber[3]).toEqual(['no_text', 'no_correct']);
    expect(byNumber[4]).toEqual([]);
    // Same text but different options: not a repeat. The same question twice: it is.
    expect(byNumber[5]).toEqual([]);
    expect(byNumber[6]).toEqual(['unconfirmed']);
    expect(r.questions.find((q) => q.number === 6)).toMatchObject({ correct: [0], needsConfirm: true });
    expect(r.questions.find((q) => q.number === 6)!.confirmReason).toMatch(/A \(belgi\) va B \(javoblar kaliti\)/);
    expect(r.notes.map((n) => n.code)).toEqual(['key_unmatched']);
    const dup = await readTestFile(txt('1. Suv?\nA) H2O\n*B) CO2\n2. Suv?\nA) H2O\n*B) CO2'), 'd.txt');
    expect(codes(dup.questions[1]!)).toEqual(['duplicate_question']);
  });

  it('keeps the first 100 questions of a longer file and says so', async () => {
    const big = Array.from({ length: 105 }, (_, i) => `${i + 1}. Savol ${i + 1}?\n*A) ha ${i}\nB) yo‘q ${i}`).join('\n');
    const r = await readTestFile(txt(big), 'big.txt');
    expect(r.questions).toHaveLength(100);
    expect(r.notes[0]).toMatchObject({ code: 'too_many' });
  });
});

describe('test file: Word, PDF, Excel, CSV', () => {
  const lists = [
    {
      id: 1,
      levels: [
        { fmt: 'decimal' as const, text: '%1.' },
        { fmt: 'upperLetter' as const, text: '%2)' },
      ],
    },
  ];

  it('DOCX: automatic numbering, an answer from formatting (to confirm), a mark, a picture', async () => {
    const file = buildDocx(
      [
        'Biologiya. 7-sinf. Nazorat testi',
        'Vaqt: 25 daqiqa',
        { runs: ['Hujayraning energiya stansiyasi qaysi organoid?'], list: { id: 1 } },
        { runs: ['Ribosoma'], list: { id: 1, level: 1 } },
        { runs: [{ text: 'Mitoxondriya', bold: true }], list: { id: 1, level: 1 } },
        { runs: ['Yadro'], list: { id: 1, level: 1 } },
        { runs: ['Rasmdagi organoid?'], list: { id: 1 }, picture: true },
        { runs: ['Xloroplast'], list: { id: 1, level: 1 } },
        { runs: [{ text: 'Golji apparati', highlight: 'yellow' }], list: { id: 1, level: 1 } },
        { runs: ['Hammasi qalin?'], list: { id: 1 } },
        { runs: [{ text: 'bir', bold: true }], list: { id: 1, level: 1 } },
        { runs: [{ text: 'ikki', bold: true }], list: { id: 1, level: 1 } },
        { runs: ['Belgilangan?'], list: { id: 1 } },
        { runs: ['* ', 'A) ha'] },
        { runs: ['B) yo‘q'] },
      ],
      lists,
    );
    const r = await readTestFile(file, 'biologiya.docx');
    expect(r).toMatchObject({ format: 'docx', title: 'Biologiya. 7-sinf. Nazorat testi', timeLimitMin: 25 });
    expect(r.questions.map((q) => [q.number, q.text, q.options, q.correct, q.correctFrom, q.needsConfirm, codes(q)])).toEqual([
      [1, 'Hujayraning energiya stansiyasi qaysi organoid?', ['Ribosoma', 'Mitoxondriya', 'Yadro'], [1], 'format', true, ['unconfirmed']],
      [2, 'Rasmdagi organoid?', ['Xloroplast', 'Golji apparati'], [1], 'format', true, ['unconfirmed']],
      // Every option bold says nothing about the answer.
      [3, 'Hammasi qalin?', ['bir', 'ikki'], [], null, false, ['no_correct']],
      [4, 'Belgilangan?', ['ha', 'yo‘q'], [0], 'marker', false, []],
    ]);
    expect(r.questions[1]!.image).toBe('word/media/image1.png');
    expect(r.images.get('word/media/image1.png')).toMatchObject({ mime: 'image/png' });
    // A picture Word stores as EMF cannot be shown: the teacher is told.
    const emf = Buffer.concat([Buffer.from([1, 0, 0, 0]), Buffer.alloc(60)]);
    const r2 = await readTestFile(buildDocx([{ runs: ['1. Rasm?'], picture: true }, 'A) x', '*B) y', '2. Ikkinchi?', '*A) p', 'B) q'], [], emf), 'emf.docx');
    expect(r2.questions[0]).toMatchObject({ image: null });
    expect(r2.questions[0]!.issues[0]).toMatchObject({ code: 'image_skipped', message: expect.stringContaining('EMF') });
    expect(r2.images.size).toBe(0);
  });

  it('PDF with a text layer; a scanned PDF needs AI and then every answer waits for the teacher', async () => {
    const r = await readTestFile(await pdf(['Fizika testi', '1. Tezlik birligi?', 'A) kg    *B) m/s', 'C) N    D) J', '2. Massa birligi?', 'A) kg', 'B) m', 'Javoblar: 2-A']), 'fizika.pdf');
    expect(r).toMatchObject({ format: 'pdf', title: 'Fizika testi' });
    expect(r.questions.map((q) => [q.text, q.options, q.correct])).toEqual([
      ['Tezlik birligi?', ['kg', 'm/s', 'N', 'J'], [1]],
      ['Massa birligi?', ['kg', 'm'], [0]],
    ]);

    const scan = await pdf([], { image: true });
    setTableExtractorForTests(null);
    await expect(readTestFile(scan, 'skan.pdf')).rejects.toMatchObject({ statusCode: 422, code: 'scanned_pdf' });
    setTableExtractorForTests(async (input) => {
      expect(input.kind).toBe('exam_questions');
      return {
        rows: [
          { question: 'Yer qaysi sayyora?', A: 'Birinchi', B: 'Uchinchi', C: 'Beshinchi', D: '', E: '', F: '', answer: 'B' },
          { question: 'Oy nima?', A: 'Yulduz', B: 'Yo‘ldosh', C: '', D: '', E: '', F: '', answer: '' },
        ],
        notes: '',
        model: 'fake',
        inputTokens: 1,
        outputTokens: 1,
      };
    });
    const ai = await readTestFile(scan, 'skan.pdf');
    expect(ai.readByAi).toBe(true);
    expect(ai.notes[0]).toMatchObject({ code: 'read_by_ai' });
    expect(ai.questions.map((q) => [q.text, q.options, q.correct, q.correctFrom, q.needsConfirm, codes(q)])).toEqual([
      ['Yer qaysi sayyora?', ['Birinchi', 'Uchinchi', 'Beshinchi'], [1], 'ai', true, ['unconfirmed']],
      ['Oy nima?', ['Yulduz', 'Yo‘ldosh'], [], null, false, ['no_correct']],
    ]);
  });

  it('Excel with a header (letters, numbers, texts as answers, points) and CSV without one', async () => {
    const xlsx = await writeXlsxFile(
      [
        ['Savol', 'A', 'B', 'C', 'D', 'To‘g‘ri javob', 'Ball'],
        ['2+2=?', '3', '4', '5', '', 'B', 2],
        ['Poytaxt?', 'Samarqand', 'Toshkent', 'Buxoro', 'Xiva', 'Toshkent', ''],
        ['Juft sonlar?', '2', '3', '4', '', 'A, C', ''],
        ['Javobsiz?', 'x', 'y', '', '', '', ''],
      ].map((r) => r.map((value) => ({ value }))),
      {},
    ).toBuffer();
    const r = await readTestFile(xlsx, 'test.xlsx');
    expect(r.format).toBe('xlsx');
    expect(r.questions.map((q) => [q.type, q.text, q.options, q.correct, q.points ?? 1, codes(q)])).toEqual([
      ['single', '2+2=?', ['3', '4', '5'], [1], 2, []],
      ['single', 'Poytaxt?', ['Samarqand', 'Toshkent', 'Buxoro', 'Xiva'], [1], 1, []],
      ['multiple', 'Juft sonlar?', ['2', '3', '4'], [0, 2], 1, []],
      ['single', 'Javobsiz?', ['x', 'y'], [], 1, ['no_correct']],
    ]);
    const csv = await readTestFile(txt('1;Suv formulasi?;H2O;CO2;O2;A\n2;Tuz formulasi?;NaCl;KCl;HCl;A\n'), 'kimyo.csv');
    expect(csv.questions.map((q) => [q.text, q.options, q.correct])).toEqual([
      ['Suv formulasi?', ['H2O', 'CO2', 'O2'], [0]],
      ['Tuz formulasi?', ['NaCl', 'KCl', 'HCl'], [0]],
    ]);
  });

  it('refuses unusable files with a clear reason', async () => {
    await expect(readTestFile(Buffer.alloc(0), 'a.txt')).rejects.toMatchObject({ code: 'file_empty' });
    await expect(readTestFile(Buffer.alloc(11 * 1024 * 1024, 65), 'a.txt')).rejects.toMatchObject({ code: 'file_too_large' });
    const ole = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(600)]);
    await expect(readTestFile(ole, 'eski.doc')).rejects.toThrow(/\.doc/);
    await expect(readTestFile(ole, 'eski.xls')).rejects.toThrow(/\.xls/);
    await expect(readTestFile(TEST_PNG, 'rasm.png')).rejects.toThrow(/rasm \(PNG\)/);
    await expect(readTestFile(txt('{\\rtf1 test}'), 'a.rtf')).rejects.toThrow(/RTF/);
    // A Word file cut in the middle (broken download).
    const docx = buildDocx(['1. Savol?', '*A) x', 'B) y']);
    await expect(readTestFile(docx.subarray(0, Math.floor(docx.length / 2)), 'yarim.docx')).rejects.toMatchObject({ code: 'file_corrupt' });
    await expect(readTestFile(Buffer.from('%PDF-1.7\n%garbage that is not a pdf'), 'b.pdf')).rejects.toMatchObject({ code: 'file_corrupt' });
    await expect(readTestFile(txt('Bu shunchaki matn.\nSavol ham, variant ham yo‘q.'), 'x.txt')).rejects.toMatchObject({ statusCode: 422, code: 'no_questions' });
  });
});
