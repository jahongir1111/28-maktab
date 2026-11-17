/**
 * Lists the school can take away as Excel (XLSX) or CSV (§10.4): accounts, a class journal's grades
 * and attendance. Rules: a password (or its hash, or a temporary password) is never exported; each
 * export is written to the audit log with what and how many rows; teachers export only their own
 * classes, accounts only the administration. CSV is «;»-separated with a BOM (Excel in Uzbek/Russian
 * locales) and cells that a spreadsheet would run as a formula are neutralised.
 */
import { and, asc, eq, gte, lte, ne, type SQL } from 'drizzle-orm';
import writeXlsxFile from 'write-excel-file/node';
import { db } from '../db/index.js';
import { attendance, classes, grades, studentProfiles, subjects, teachingAssignments, users, type AttendanceStatus, type Role } from '../db/schema.js';
import { badRequest, forbidden } from '../lib/errors.js';
import { schoolToday, addDays } from '../lib/time.js';
import { assertAssignmentAccess, type Actor } from './access.js';
import { audit } from './audit.js';

export type ExportFormat = 'xlsx' | 'csv';
export type ExportFile = { buffer: Buffer; fileName: string; mime: string; rows: number };

const ROLE_UZ: Record<Role, string> = { admin: 'Ma’muriyat', teacher: 'O‘qituvchi', student: 'O‘quvchi', parent: 'Ota-ona' };
const STATUS_UZ: Record<AttendanceStatus, string> = { present: 'Keldi', absent: 'Kelmadi', late: 'Kechikdi', excused: 'Sababli', left_early: 'Erta ketdi' };
const KIND_UZ: Record<string, string> = { lesson: 'Dars', term: 'Chorak', semester: 'Yarim yillik', year: 'Yillik' };

type Cell = string | number | null;

/** A cell that starts like a formula (=, +, -, @, tab, CR) is written as text, never run by Excel. */
export function csvCell(v: Cell): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function build(format: ExportFormat, name: string, sheet: string, header: string[], rows: Cell[][], widths: number[]): Promise<ExportFile> {
  const date = schoolToday();
  if (format === 'csv') {
    const text = `﻿${[header, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n')}\r\n`;
    return { buffer: Buffer.from(text, 'utf8'), fileName: `${name}-${date}.csv`, mime: 'text/csv; charset=utf-8', rows: rows.length };
  }
  const head = header.map((h) => ({ value: h, fontWeight: 'bold' as const, backgroundColor: '#E8EEF9' }));
  // Formulas are never written: every value goes in as a plain string or number.
  const body = rows.map((r) => r.map((v) => (typeof v === 'number' ? { value: v, type: Number } : { value: v ?? '', type: String })));
  const buffer = await writeXlsxFile([{ data: [head, ...body], sheet: sheet.slice(0, 31), columns: widths.map((width) => ({ width })), stickyRowsCount: 1 }], {}).toBuffer();
  return { buffer, fileName: `${name}-${date}.xlsx`, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', rows: rows.length };
}

const fmtTs = (d: Date | null) => (d ? d.toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

/** School accounts (never the platform owner, never a password): administration only. */
export async function exportUsers(actor: Actor, opts: { role?: Role; classId?: string; format: ExportFormat }): Promise<ExportFile> {
  if (actor.role !== 'admin') throw forbidden();
  const filters: SQL[] = [ne(users.role, 'super_admin')];
  if (opts.role) filters.push(eq(users.role, opts.role));
  if (opts.classId) filters.push(eq(studentProfiles.classId, opts.classId));
  const rows = await db
    .select({
      fullName: users.fullName,
      role: users.role,
      login: users.login,
      className: classes.name,
      phone: users.phone,
      isActive: users.isActive,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .leftJoin(studentProfiles, eq(studentProfiles.userId, users.id))
    .leftJoin(classes, eq(classes.id, studentProfiles.classId))
    .where(and(...filters))
    .orderBy(asc(classes.name), asc(users.fullName))
    .limit(20_000);
  const file = await build(
    opts.format,
    opts.role ? `foydalanuvchilar-${opts.role}` : 'foydalanuvchilar',
    'Foydalanuvchilar',
    ['F.I.Sh.', 'Rol', 'Login', 'Sinf', 'Telefon', 'Holat', 'Oxirgi kirish', 'Yaratilgan'],
    rows.map((r) => [r.fullName, ROLE_UZ[r.role as Role] ?? r.role, r.login, r.className ?? '', r.phone ?? '', r.isActive ? 'faol' : 'o‘chirilgan', fmtTs(r.lastLoginAt), fmtTs(r.createdAt)]),
    [32, 14, 18, 8, 16, 12, 18, 18],
  );
  await audit(db, actor.id, 'export.users', 'school', null, { role: opts.role ?? null, classId: opts.classId ?? null, format: opts.format, rows: file.rows });
  return file;
}

async function assignmentLabel(assignmentId: string) {
  const [a] = await db
    .select({ className: classes.name, subjectName: subjects.name })
    .from(teachingAssignments)
    .innerJoin(classes, eq(classes.id, teachingAssignments.classId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
    .where(eq(teachingAssignments.id, assignmentId));
  return a ? `${a.className}-${a.subjectName}` : 'jurnal';
}

const range = (from?: string, to?: string) => {
  const t = to ?? schoolToday();
  const f = from ?? addDays(t, -92);
  if (f > t) throw badRequest('Sana oralig‘i noto‘g‘ri');
  return { from: f, to: t };
};

/** Grades of one class journal (its teacher or the administration). */
export async function exportGrades(actor: Actor, opts: { assignmentId: string; from?: string; to?: string; format: ExportFormat }): Promise<ExportFile> {
  await assertAssignmentAccess(actor, opts.assignmentId);
  const { from, to } = range(opts.from, opts.to);
  const rows = await db
    .select({ gradedOn: grades.gradedOn, studentName: users.fullName, value: grades.value, kind: grades.kind, term: grades.term, comment: grades.comment })
    .from(grades)
    .innerJoin(users, eq(users.id, grades.studentId))
    .where(and(eq(grades.assignmentId, opts.assignmentId), gte(grades.gradedOn, from), lte(grades.gradedOn, to)))
    .orderBy(asc(grades.gradedOn), asc(users.fullName))
    .limit(50_000);
  const label = await assignmentLabel(opts.assignmentId);
  const file = await build(
    opts.format,
    `baholar-${label}`,
    'Baholar',
    ['Sana', 'O‘quvchi', 'Baho', 'Turi', 'Izoh'],
    rows.map((r) => [r.gradedOn, r.studentName, r.value, r.kind === 'lesson' || !r.kind ? KIND_UZ.lesson! : `${KIND_UZ[r.kind] ?? r.kind}${r.term ? ` ${r.term}` : ''}`, r.comment ?? '']),
    [12, 32, 7, 14, 40],
  );
  await audit(db, actor.id, 'export.grades', 'teaching_assignment', opts.assignmentId, { from, to, format: opts.format, rows: file.rows });
  return file;
}

/** Attendance of one class journal (its teacher or the administration). */
export async function exportAttendance(actor: Actor, opts: { assignmentId: string; from?: string; to?: string; format: ExportFormat }): Promise<ExportFile> {
  await assertAssignmentAccess(actor, opts.assignmentId);
  const { from, to } = range(opts.from, opts.to);
  const rows = await db
    .select({ date: attendance.date, studentName: users.fullName, status: attendance.status, note: attendance.note })
    .from(attendance)
    .innerJoin(users, eq(users.id, attendance.studentId))
    .where(and(eq(attendance.assignmentId, opts.assignmentId), gte(attendance.date, from), lte(attendance.date, to)))
    .orderBy(asc(attendance.date), asc(users.fullName))
    .limit(50_000);
  const label = await assignmentLabel(opts.assignmentId);
  const file = await build(
    opts.format,
    `davomat-${label}`,
    'Davomat',
    ['Sana', 'O‘quvchi', 'Holat', 'Izoh'],
    rows.map((r) => [r.date, r.studentName, STATUS_UZ[r.status] ?? r.status, r.note ?? '']),
    [12, 32, 12, 40],
  );
  await audit(db, actor.id, 'export.attendance', 'teaching_assignment', opts.assignmentId, { from, to, format: opts.format, rows: file.rows });
  return file;
}
