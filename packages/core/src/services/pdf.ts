/**
 * PDF documents generated on the server with the brand fonts (Noto Sans covers Uzbek Latin ʻ ʼ
 * and Uzbek Cyrillic ғ қ ҳ ў; Space Grotesk is used for the 28-Global maktab wordmark only).
 */
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { env } from '../config.js';
import { WEEKDAYS_UZ } from '../lib/time.js';
import type { AssignmentReport, ClassReport, SchoolReport, StudentReport } from './reports.js';
import type { Timetable } from './timetable.js';
import { brandLogoBytes, currentBrand, PLATFORM_NAME } from './branding.js';

const FONTS = fileURLToPath(new URL('../../assets/fonts/', import.meta.url));

const C = {
  navy: '#0A2045',
  navyDeep: '#06152E',
  royal: '#115CEB',
  gold: '#FFC94D',
  ink: '#16233A',
  muted: '#55657F',
  line: '#D5DEEC',
  zebra: '#F4F7FC',
  head: '#E8EEF9',
  white: '#FFFFFF',
};

type Doc = PDFKit.PDFDocument;

export const fmtNum = (n: number | null | undefined) =>
  n === null || n === undefined
    ? '—'
    : n
        .toFixed(2)
        .replace(/\.?0+$/, '')
        .replace('.', ',');
export const fmtPct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${String(n).replace('.', ',')} %`);
export const fmtDate = (iso: string) => iso.split('-').reverse().join('.');

/** Whose document it is: the school's own name and logo (services/branding.ts) — the platform's in platform mode. */
type DocBrand = { name: string; logo: Buffer | null };
const docBrands = new WeakMap<Doc, DocBrand>();

/** A document of the running code's school: its name (and logo, PNG/JPEG) in every page's header. */
async function newDoc(title: string, opts: { landscape?: boolean } = {}): Promise<Doc> {
  const brand = await currentBrand().catch(() => ({ name: PLATFORM_NAME, logoFile: null }));
  const logo = await brandLogoBytes(brand.logoFile);
  const doc = new PDFDocument({
    size: 'A4',
    layout: opts.landscape ? 'landscape' : 'portrait',
    margins: { top: 96, bottom: 56, left: 40, right: 40 },
    bufferPages: true,
    info: { Title: title, Author: brand.name, Creator: `${PLATFORM_NAME} raqamli maktab platformasi`, CreationDate: new Date() },
  });
  docBrands.set(doc, { name: brand.name, logo });
  doc.registerFont('Body', `${FONTS}NotoSans-Regular.ttf`);
  doc.registerFont('Semi', `${FONTS}NotoSans-SemiBold.ttf`);
  doc.registerFont('Bold', `${FONTS}NotoSans-Bold.ttf`);
  doc.registerFont('Brand', `${FONTS}SpaceGrotesk-Bold.ttf`);
  doc.font('Body').fontSize(10).fillColor(C.ink);
  return doc;
}

/** The school's logo on a white tile (fitted whole, never stretched), or the built-in «28» mark. */
function brandIcon(doc: Doc, x: number, y: number, size: number) {
  const logo = docBrands.get(doc)?.logo;
  if (!logo) return brandMark(doc, x, y, size);
  doc.save();
  doc.roundedRect(x, y, size, size, size * 0.24).fill(C.white);
  try {
    const pad = size * 0.08;
    doc.image(logo, x + pad, y + pad, { fit: [size - pad * 2, size - pad * 2], align: 'center', valign: 'center' });
  } catch {
    doc.restore();
    return brandMark(doc, x, y, size);
  }
  doc.restore();
}

function brandMark(doc: Doc, x: number, y: number, size: number) {
  doc.save();
  doc.roundedRect(x, y, size, size, size * 0.24).fill(C.royal);
  doc
    .roundedRect(x + 1.5, y + 1.5, size - 3, size - 3, size * 0.22)
    .lineWidth(1.2)
    .stroke(C.gold);
  doc
    .font('Brand')
    .fontSize(size * 0.46)
    .fillColor(C.white)
    .text('28', x, y + size * 0.24, { width: size, align: 'center', lineBreak: false });
  doc.restore();
}

/** Navy header band on every page and a footer with page numbers (drawn once all pages exist). */
function decorate(doc: Doc, title: string, subtitle: string) {
  const range = doc.bufferedPageRange();
  const stamp = stampNow();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const w = doc.page.width;
    const h = doc.page.height;
    // Writing in the margins must not trigger automatic page breaks.
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.save();
    doc.rect(0, 0, w, 72).fill(C.navy);
    doc.rect(0, 72, w, 3).fill(C.gold);
    brandIcon(doc, 40, 16, 40);
    // The school's own name (Noto Sans: any Uzbek or Cyrillic letter); the platform is credited under it.
    doc
      .font('Bold')
      .fontSize(14)
      .fillColor(C.white)
      .text(docBrands.get(doc)?.name ?? PLATFORM_NAME, 90, 19, { width: w / 2 - 100, lineBreak: false, ellipsis: true });
    doc
      .font('Body')
      .fontSize(8.5)
      .fillColor('#BFD0EA')
      .text(`${PLATFORM_NAME} raqamli maktab platformasi`, 90, 42, { width: w / 2 - 100, lineBreak: false, ellipsis: true });
    doc
      .font('Semi')
      .fontSize(12)
      .fillColor(C.white)
      .text(title, w / 2, 22, { width: w / 2 - 40, align: 'right', lineBreak: false, ellipsis: true });
    doc
      .font('Body')
      .fontSize(9)
      .fillColor('#BFD0EA')
      .text(subtitle, w / 2, 42, { width: w / 2 - 40, align: 'right', lineBreak: false, ellipsis: true });
    doc
      .moveTo(40, h - 40)
      .lineTo(w - 40, h - 40)
      .lineWidth(0.5)
      .stroke(C.line);
    doc
      .font('Body')
      .fontSize(8)
      .fillColor(C.muted)
      .text(`Yaratilgan: ${stamp} · Faqat maktab ichida foydalanish uchun`, 40, h - 32, { lineBreak: false });
    doc.text(`${i - range.start + 1} / ${range.count}`, w - 140, h - 32, { width: 100, align: 'right', lineBreak: false });
    doc.restore();
    doc.page.margins.bottom = bottom;
  }
}

/** "20.10.2026 16:42" in the school's time zone. */
function stampNow(): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: env.TZ_SCHOOL, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return `${parts.day}.${parts.month}.${parts.year} ${parts.hour}:${parts.minute}`;
}

function toBuffer(doc: Doc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

function heading(doc: Doc, text: string) {
  ensureSpace(doc, 40);
  doc.moveDown(0.6);
  doc.font('Bold').fontSize(12).fillColor(C.navy).text(text, doc.page.margins.left);
  doc.moveDown(0.3);
}

function ensureSpace(doc: Doc, needed: number) {
  if (doc.y + needed > doc.page.height - doc.page.margins.bottom) doc.addPage();
}

/** Key figures as a row of boxes. */
function stats(doc: Doc, items: [string, string][]) {
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const gap = 8;
  const w = (width - gap * (items.length - 1)) / items.length;
  ensureSpace(doc, 56);
  const y = doc.y + 4;
  items.forEach(([label, value], i) => {
    const x = left + i * (w + gap);
    doc.roundedRect(x, y, w, 46, 6).fill(C.zebra);
    doc
      .font('Bold')
      .fontSize(15)
      .fillColor(C.royal)
      .text(value, x + 10, y + 7, { width: w - 20, lineBreak: false, ellipsis: true });
    doc
      .font('Body')
      .fontSize(8.5)
      .fillColor(C.muted)
      .text(label, x + 10, y + 28, { width: w - 20, lineBreak: false, ellipsis: true });
  });
  doc.x = left;
  doc.y = y + 56;
}

type Col = { header: string; width: number; align?: 'left' | 'center' | 'right' };

/** Simple table with wrapped cells, zebra rows and the header repeated on every page. */
function table(doc: Doc, cols: Col[], rows: string[][], opts: { fontSize?: number; empty?: string } = {}) {
  const left = doc.page.margins.left;
  const full = doc.page.width - left - doc.page.margins.right;
  const totalW = cols.reduce((a, c) => a + c.width, 0);
  const widths = cols.map((c) => (c.width / totalW) * full);
  const pad = 5;
  const size = opts.fontSize ?? 9;

  const drawHeader = () => {
    doc.font('Semi').fontSize(size);
    const h = Math.max(...cols.map((c, i) => doc.heightOfString(c.header, { width: widths[i]! - pad * 2 }))) + pad * 2;
    ensureSpace(doc, h + 18);
    const y = doc.y;
    doc.rect(left, y, full, h).fill(C.head);
    let x = left;
    cols.forEach((c, i) => {
      doc.fillColor(C.navy).text(c.header, x + pad, y + pad, { width: widths[i]! - pad * 2, align: c.align ?? 'left' });
      x += widths[i]!;
    });
    doc.y = y + h;
  };

  drawHeader();
  if (rows.length === 0) {
    doc
      .font('Body')
      .fontSize(size)
      .fillColor(C.muted)
      .text(opts.empty ?? 'Ma’lumot yo‘q', left + pad, doc.y + pad);
    doc.moveDown(0.5);
    return;
  }
  rows.forEach((row, r) => {
    doc.font('Body').fontSize(size);
    const h = Math.max(...row.map((cell, i) => doc.heightOfString(cell || ' ', { width: widths[i]! - pad * 2 }))) + pad * 2;
    if (doc.y + h > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
      drawHeader();
      doc.font('Body').fontSize(size);
    }
    const y = doc.y;
    if (r % 2 === 1) doc.rect(left, y, full, h).fill(C.zebra);
    let x = left;
    row.forEach((cell, i) => {
      doc.fillColor(C.ink).text(cell, x + pad, y + pad, { width: widths[i]! - pad * 2, align: cols[i]!.align ?? 'left' });
      x += widths[i]!;
    });
    doc
      .moveTo(left, y + h)
      .lineTo(left + full, y + h)
      .lineWidth(0.4)
      .stroke(C.line);
    doc.y = y + h;
  });
  doc.x = left;
}

const periodText = (p: { from: string; to: string }) => `${fmtDate(p.from)} — ${fmtDate(p.to)}`;

// ---------------- Timetable ----------------

export async function timetablePdf(t: Timetable): Promise<Buffer> {
  const subtitle = t.kind === 'class' ? `${t.class.shift}-smena${t.class.room ? ` · ${t.class.room}-xona` : ''}` : 'O‘qituvchining haftalik jadvali';
  const doc = await newDoc(`Dars jadvali — ${t.title}`, { landscape: true });
  const maxLesson = Math.max(1, ...t.days.flatMap((d) => d.lessons.map((l) => l.lessonNumber)));
  doc.font('Bold').fontSize(16).fillColor(C.navy).text(`Dars jadvali: ${t.title}`);
  doc.font('Body').fontSize(9.5).fillColor(C.muted).text(subtitle);
  doc.moveDown(0.6);

  const cols: Col[] = [{ header: 'Dars', width: 0.8, align: 'center' }, ...[1, 2, 3, 4, 5, 6].map((d) => ({ header: WEEKDAYS_UZ[d]!, width: 1.5 }))];
  const rows: string[][] = [];
  for (let n = 1; n <= maxLesson; n++) {
    const anyTime = t.days.flatMap((d) => d.lessons).find((l) => l.lessonNumber === n && l.startsAt);
    const row = [`${n}${anyTime ? `\n${anyTime.startsAt}–${anyTime.endsAt}` : ''}`];
    for (const d of t.days) {
      const cell = d.lessons
        .filter((l) => l.lessonNumber === n)
        .map((l) =>
          [t.kind === 'teacher' ? `${l.className} — ${l.subjectName}` : l.subjectName, t.kind === 'class' ? l.teacherName : null, l.room ? `${l.room}-xona` : null].filter(Boolean).join('\n'),
        )
        .join('\n');
      row.push(cell);
    }
    rows.push(row);
  }
  table(doc, cols, rows, { fontSize: 8.5, empty: 'Jadval hali kiritilmagan' });
  decorate(doc, 'Dars jadvali', t.title);
  return toBuffer(doc);
}

// ---------------- Reports ----------------

export async function studentReportPdf(r: StudentReport): Promise<Buffer> {
  const doc = await newDoc(`O‘quvchi hisoboti — ${r.student.fullName}`);
  doc.font('Bold').fontSize(16).fillColor(C.navy).text(r.student.fullName);
  doc
    .font('Body')
    .fontSize(10)
    .fillColor(C.muted)
    .text(`${r.student.className ? `${r.student.className} sinf · ` : ''}Davr: ${periodText(r.period)}`);
  doc.moveDown(0.4);
  stats(doc, [
    ['Umumiy o‘rtacha baho', fmtNum(r.overallAverage)],
    ['Davomat', fmtPct(r.attendance.rate)],
    ['Topshirilgan vazifalar', `${r.homework.submitted} / ${r.homework.assigned}`],
    ['Tasdiqlangan sertifikatlar', String(r.certificates.length)],
  ]);

  heading(doc, 'Fanlar bo‘yicha baholar');
  table(
    doc,
    [
      { header: 'Fan', width: 2.2 },
      { header: 'Baholar soni', width: 1, align: 'center' },
      { header: 'O‘rtacha', width: 1, align: 'center' },
      { header: 'Baholar', width: 4 },
    ],
    r.subjects.map((s) => [s.subject, String(s.count), fmtNum(s.average), s.grades.map((g) => g.value).join(', ')]),
    { empty: 'Bu davrda baholar yo‘q' },
  );

  heading(doc, 'Davomat');
  table(
    doc,
    [
      { header: 'Darsda', width: 1, align: 'center' },
      { header: 'Kelmadi', width: 1, align: 'center' },
      { header: 'Kechikdi', width: 1, align: 'center' },
      { header: 'Erta ketdi', width: 1, align: 'center' },
      { header: 'Sababli', width: 1, align: 'center' },
      { header: 'Jami yozuv', width: 1, align: 'center' },
    ],
    r.attendance.total ? [[r.attendance.present, r.attendance.absent, r.attendance.late, r.attendance.left_early, r.attendance.excused, r.attendance.total].map(String)] : [],
    { empty: 'Bu davrda davomat yozuvlari yo‘q' },
  );

  heading(doc, 'Uy vazifalari');
  table(
    doc,
    [
      { header: 'Berilgan', width: 1, align: 'center' },
      { header: 'Topshirildi', width: 1, align: 'center' },
      { header: 'O‘z vaqtida', width: 1, align: 'center' },
      { header: 'Kechikib', width: 1, align: 'center' },
      { header: 'Tekshirildi', width: 1, align: 'center' },
      { header: 'Topshirilmagan', width: 1.2, align: 'center' },
    ],
    r.homework.assigned ? [[r.homework.assigned, r.homework.submitted, r.homework.onTime, r.homework.late, r.homework.reviewed, r.homework.missing].map(String)] : [],
    { empty: 'Bu davrda uy vazifalari berilmagan' },
  );

  if (r.certificates.length) {
    heading(doc, 'Tasdiqlangan sertifikatlar');
    table(
      doc,
      [
        { header: 'Nomi', width: 3 },
        { header: 'Kim bergan', width: 2 },
        { header: 'Sana', width: 1 },
      ],
      r.certificates.map((c) => [c.title, c.issuer ?? '—', c.issuedOn ? fmtDate(c.issuedOn) : '—']),
    );
  }
  decorate(doc, 'O‘quvchi hisoboti', r.student.fullName);
  return toBuffer(doc);
}

const studentCols: Col[] = [
  { header: '№', width: 0.4, align: 'center' },
  { header: 'F.I.Sh.', width: 3 },
  { header: 'O‘rtacha', width: 0.9, align: 'center' },
  { header: 'Baholar', width: 0.8, align: 'center' },
  { header: 'Kelmadi', width: 0.8, align: 'center' },
  { header: 'Kechikdi', width: 0.8, align: 'center' },
  { header: 'Davomat', width: 0.9, align: 'center' },
  { header: 'Vazifalar', width: 0.9, align: 'center' },
];

const studentRow = (s: AssignmentReport['students'][number], i: number) => [
  String(i + 1),
  s.fullName,
  fmtNum(s.average),
  String(s.gradesCount),
  String(s.absent),
  String(s.late),
  fmtPct(s.attendanceRate),
  s.homeworkTotal ? `${s.homeworkSubmitted}/${s.homeworkTotal}` : '—',
];

export async function assignmentReportPdf(r: AssignmentReport): Promise<Buffer> {
  const name = `${r.assignment.className} — ${r.assignment.subjectName}`;
  const doc = await newDoc(`Hisobot — ${name}`);
  doc.font('Bold').fontSize(16).fillColor(C.navy).text(name);
  doc
    .font('Body')
    .fontSize(10)
    .fillColor(C.muted)
    .text(`O‘qituvchi: ${r.assignment.teacherName} · Davr: ${periodText(r.period)}`);
  doc.moveDown(0.4);
  stats(doc, [
    ['O‘quvchilar', String(r.summary.students)],
    ['O‘rtacha baho', fmtNum(r.summary.average)],
    ['Davomat', fmtPct(r.summary.attendanceRate)],
    ['Vazifalar bajarilishi', fmtPct(r.summary.homeworkRate)],
  ]);
  heading(doc, 'O‘quvchilar kesimida');
  table(doc, studentCols, r.students.map(studentRow), { empty: 'Sinfda o‘quvchilar yo‘q' });
  decorate(doc, 'Sinf va fan hisoboti', name);
  return toBuffer(doc);
}

export async function classReportPdf(r: ClassReport): Promise<Buffer> {
  const doc = await newDoc(`Sinf hisoboti — ${r.class.name}`);
  doc.font('Bold').fontSize(16).fillColor(C.navy).text(`${r.class.name} sinf`);
  doc
    .font('Body')
    .fontSize(10)
    .fillColor(C.muted)
    .text(`Davr: ${periodText(r.period)}`);
  doc.moveDown(0.4);
  stats(doc, [
    ['O‘quvchilar', String(r.summary.students)],
    ['O‘rtacha baho', fmtNum(r.summary.average)],
    ['Davomat', fmtPct(r.summary.attendanceRate)],
    ['Vazifalar bajarilishi', fmtPct(r.summary.homeworkRate)],
  ]);
  heading(doc, 'Fanlar');
  table(
    doc,
    [
      { header: 'Fan', width: 2 },
      { header: 'O‘qituvchi', width: 2.4 },
      { header: 'Baholar', width: 0.8, align: 'center' },
      { header: 'O‘rtacha', width: 0.8, align: 'center' },
    ],
    r.subjects.map((s) => [s.subjectName, s.teacherName, String(s.gradesCount), fmtNum(s.average)]),
    { empty: 'Sinfga fanlar biriktirilmagan' },
  );
  heading(doc, 'O‘quvchilar');
  table(doc, studentCols, r.students.map(studentRow), { empty: 'Sinfda o‘quvchilar yo‘q' });
  decorate(doc, 'Sinf hisoboti', `${r.class.name} sinf`);
  return toBuffer(doc);
}

export async function schoolReportPdf(r: SchoolReport): Promise<Buffer> {
  const doc = await newDoc('Maktab hisoboti');
  doc.font('Bold').fontSize(16).fillColor(C.navy).text('Maktab bo‘yicha umumiy hisobot');
  doc
    .font('Body')
    .fontSize(10)
    .fillColor(C.muted)
    .text(`Davr: ${periodText(r.period)}`);
  doc.moveDown(0.4);
  table(
    doc,
    [
      { header: 'Sinf', width: 1 },
      { header: 'O‘quvchilar', width: 1, align: 'center' },
      { header: 'O‘rtacha baho', width: 1.1, align: 'center' },
      { header: 'Davomat', width: 1, align: 'center' },
      { header: 'Vazifalar', width: 1, align: 'center' },
    ],
    r.classes.map((c) => [c.className, String(c.students), fmtNum(c.average), fmtPct(c.attendanceRate), fmtPct(c.homeworkRate)]),
    { empty: 'Sinflar hali kiritilmagan' },
  );
  decorate(doc, 'Maktab hisoboti', periodText(r.period));
  return toBuffer(doc);
}

// ---------------- Student list (export) ----------------

export type StudentListPdfInput = {
  schoolName: string;
  officialName: string | null;
  /** «7-A sinf · 1-guruh · qidiruv: …» */
  filterText: string;
  columns: { header: string; width: number; align?: 'left' | 'center' | 'right' }[];
  rows: string[][];
};

/** Student list for printing: school name, the selection, a numbered table repeated over pages. Never passwords. */
export async function studentListPdf(d: StudentListPdfInput): Promise<Buffer> {
  const doc = await newDoc('O‘quvchilar ro‘yxati', { landscape: d.columns.length > 5 });
  doc
    .font('Bold')
    .fontSize(15)
    .fillColor(C.navy)
    .text(d.officialName || d.schoolName);
  doc.font('Body').fontSize(10).fillColor(C.muted).text(`O‘quvchilar ro‘yxati · ${d.filterText} · ${d.rows.length} ta o‘quvchi`);
  doc.moveDown(0.7);
  table(doc, d.columns, d.rows, { fontSize: d.columns.length > 6 ? 8 : 9, empty: 'Bu tanlov bo‘yicha o‘quvchi yo‘q' });
  decorate(doc, 'O‘quvchilar ro‘yxati', d.filterText);
  return toBuffer(doc);
}

// ---------------- Login slips after an import ----------------

/** `password: null` — the school's common first password for students (the slip says so; it is not known here). */
export type CredentialRow = { fullName: string; role: 'student' | 'teacher' | 'parent'; login: string; password: string | null; className?: string | null };
const ROLE_UZ = { student: 'O‘quvchi', teacher: 'O‘qituvchi', parent: 'Ota-ona' } as const;

/** Cut-out cards (8 per A4 page) with each new account's login and temporary password. */
export async function credentialsPdf(rows: CredentialRow[], siteUrl: string): Promise<Buffer> {
  const doc = await newDoc('Kirish ma’lumotlari');
  const left = doc.page.margins.left;
  const top = doc.page.margins.top;
  const cardW = (doc.page.width - left * 2 - 12) / 2;
  const cardH = 150;
  rows.forEach((r, i) => {
    const slot = i % 8;
    if (i > 0 && slot === 0) doc.addPage();
    const x = left + (slot % 2) * (cardW + 12);
    const y = top + Math.floor(slot / 2) * (cardH + 12);
    doc.save();
    doc.roundedRect(x, y, cardW, cardH, 8).dash(4, { space: 3 }).lineWidth(0.8).stroke(C.line).undash();
    brandIcon(doc, x + 12, y + 12, 26);
    doc
      .font('Bold')
      .fontSize(10.5)
      .fillColor(C.navy)
      .text(docBrands.get(doc)?.name ?? PLATFORM_NAME, x + 46, y + 14, { width: cardW - 58, lineBreak: false, ellipsis: true });
    doc
      .font('Body')
      .fontSize(7.5)
      .fillColor(C.muted)
      .text(`${ROLE_UZ[r.role]}${r.className ? ` · ${r.className}` : ''}`, x + 46, y + 28, { lineBreak: false });
    doc
      .font('Bold')
      .fontSize(11)
      .fillColor(C.ink)
      .text(r.fullName, x + 12, y + 48, { width: cardW - 24, lineBreak: false, ellipsis: true });
    doc
      .font('Body')
      .fontSize(9)
      .fillColor(C.muted)
      .text('Login', x + 12, y + 70);
    doc
      .font('Semi')
      .fontSize(11)
      .fillColor(C.ink)
      .text(r.login, x + 80, y + 68, { lineBreak: false });
    doc
      .font('Body')
      .fontSize(9)
      .fillColor(C.muted)
      .text('Parol', x + 12, y + 88);
    if (r.password === null)
      doc
        .font('Body')
        .fontSize(9)
        .fillColor(C.ink)
        .text('maktabning umumiy boshlang‘ich paroli', x + 80, y + 88, { width: cardW - 92, lineBreak: false, ellipsis: true });
    else
      doc
        .font('Semi')
        .fontSize(11)
        .fillColor(C.ink)
        .text(r.password, x + 80, y + 86, { lineBreak: false, characterSpacing: 1 });
    doc
      .font('Body')
      .fontSize(7.5)
      .fillColor(C.muted)
      .text(`${siteUrl} — parol ${env.TEMP_PASSWORD_DAYS} kun amal qiladi, birinchi kirishda uni almashtiring. Parolni hech kimga bermang.`, x + 12, y + 110, { width: cardW - 24 });
    doc.restore();
  });
  if (rows.length === 0) doc.font('Body').fontSize(11).text('Yangi hisoblar yo‘q.');
  decorate(doc, 'Kirish ma’lumotlari', `${rows.length} ta hisob`);
  return toBuffer(doc);
}
