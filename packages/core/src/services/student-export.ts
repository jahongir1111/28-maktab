/**
 * Student list export (PDF) for the school's administrators: everyone, a class, a group or a search,
 * with the columns the administrator picks. Passwords and other sign-in secrets are never among
 * the columns — they are not even read.
 */
import { and, asc, eq, exists, ilike, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../db/index.js';
import { classes, classGroupMembers, classGroups, parentLinks, studentProfiles, users } from '../db/schema.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import type { Actor } from './access.js';
import { audit } from './audit.js';
import { studentListPdf } from './pdf.js';
import { getSchoolProfile } from './school.js';

/** Columns an export may contain (title, relative width). */
export const EXPORT_COLUMNS = {
  fullName: { title: 'F.I.Sh.', width: 3.2 },
  lastName: { title: 'Familiya', width: 1.8 },
  firstName: { title: 'Ism', width: 1.6 },
  middleName: { title: 'Otasining ismi', width: 2 },
  className: { title: 'Sinf', width: 0.9 },
  groups: { title: 'Guruh', width: 1.9 },
  login: { title: 'Login', width: 2 },
  phone: { title: 'Telefon', width: 1.7 },
  parents: { title: 'Ota-ona', width: 3.2 },
  status: { title: 'Holat', width: 1.1 },
  verified: { title: 'Tasdiqlangan', width: 1.2 },
  lastLogin: { title: 'Oxirgi kirish', width: 1.6 },
} as const;
export type ExportColumn = keyof typeof EXPORT_COLUMNS;
export const DEFAULT_EXPORT_COLUMNS: ExportColumn[] = ['lastName', 'firstName', 'className', 'groups', 'login'];
export const isExportColumn = (c: string): c is ExportColumn => Object.hasOwn(EXPORT_COLUMNS, c);

export type StudentExportFilter = { classId?: string; groupId?: string; q?: string; includeInactive?: boolean };

/** «Familiya Ism Otasining ismi» → its parts (the school's order). */
export function splitFullName(fullName: string) {
  const [lastName = '', firstName = '', ...rest] = fullName.trim().split(/\s+/);
  return { lastName, firstName, middleName: rest.join(' ') };
}

const fmtStamp = (d: Date | null) => (d ? new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d) : '—');

/** The students of the selection, in class order, with only the fields an export can show. */
export async function studentsForExport(filter: StudentExportFilter) {
  const conds: (SQL | undefined)[] = [eq(users.role, 'student')];
  if (!filter.includeInactive) conds.push(eq(users.isActive, true));
  if (filter.classId) conds.push(eq(studentProfiles.classId, filter.classId));
  if (filter.groupId)
    conds.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(classGroupMembers)
          .where(and(eq(classGroupMembers.groupId, filter.groupId), eq(classGroupMembers.studentId, users.id))),
      ),
    );
  const q = filter.q?.trim();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    conds.push(or(ilike(users.fullName, like), ilike(users.login, like)));
  }
  return db
    .select({
      id: users.id,
      fullName: users.fullName,
      login: users.login,
      phone: users.phone,
      isActive: users.isActive,
      phoneVerifiedAt: users.phoneVerifiedAt,
      telegramVerifiedAt: users.telegramVerifiedAt,
      lastLoginAt: users.lastLoginAt,
      className: classes.name,
      groups: sql<
        string | null
      >`(select string_agg(g.name, ', ' order by g.position) from ${classGroupMembers} m join ${classGroups} g on g.id = m.group_id where m.student_id = ${users.id} and m.class_id = ${studentProfiles.classId})`,
      parents: sql<
        string | null
      >`(select string_agg(p.full_name || coalesce(' (' || p.phone || ')', ''), '; ' order by p.full_name) from ${parentLinks} l join ${users} p on p.id = l.parent_id where l.student_id = ${users.id})`,
    })
    .from(users)
    .innerJoin(studentProfiles, eq(studentProfiles.userId, users.id))
    .leftJoin(classes, eq(classes.id, studentProfiles.classId))
    .where(and(...conds))
    .orderBy(asc(classes.gradeLevel), asc(classes.name), asc(users.fullName));
}

type ExportStudent = Awaited<ReturnType<typeof studentsForExport>>[number];

function cell(s: ExportStudent, c: ExportColumn): string {
  const names = splitFullName(s.fullName);
  switch (c) {
    case 'fullName':
      return s.fullName;
    case 'lastName':
    case 'firstName':
    case 'middleName':
      return names[c] || '—';
    case 'className':
      return s.className ?? '—';
    case 'groups':
      return s.groups ?? '—';
    case 'login':
      return s.login;
    case 'phone':
      return s.phone ?? '—';
    case 'parents':
      return s.parents ?? '—';
    case 'status':
      return s.isActive ? 'faol' : 'o‘chirilgan';
    case 'verified':
      return s.phoneVerifiedAt || s.telegramVerifiedAt ? 'ha' : 'yo‘q';
    case 'lastLogin':
      return fmtStamp(s.lastLoginAt);
  }
}

/** The PDF of a selection, and the log entry (which filters and columns — no names). */
export async function exportStudentList(actor: Actor, filter: StudentExportFilter, columns: ExportColumn[]) {
  if (actor.role !== 'admin') throw forbidden();
  const cols = [...new Set(columns)];
  if (cols.length === 0) throw badRequest('Kamida bitta ustunni tanlang');
  const parts: string[] = [];
  let cls: { name: string } | undefined;
  if (filter.classId) {
    cls = await db.query.classes.findFirst({ where: eq(classes.id, filter.classId), columns: { name: true } });
    if (!cls) throw notFound('Sinf topilmadi');
    parts.push(`${cls.name} sinf`);
  }
  if (filter.groupId) {
    const g = await db.query.classGroups.findFirst({ where: eq(classGroups.id, filter.groupId), columns: { name: true, classId: true } });
    if (!g || (filter.classId && g.classId !== filter.classId)) throw notFound('Guruh topilmadi');
    parts.push(g.name);
  }
  if (!parts.length) parts.push('barcha sinflar');
  if (filter.q?.trim()) parts.push(`qidiruv: «${filter.q.trim().slice(0, 40)}»`);
  if (filter.includeInactive) parts.push('o‘chirilganlar ham');
  const students = await studentsForExport(filter);
  const school = await getSchoolProfile();
  const pdf = await studentListPdf({
    schoolName: school.name,
    officialName: school.officialName,
    filterText: parts.join(' · '),
    columns: [{ header: '№', width: 0.55, align: 'right' }, ...cols.map((c) => ({ header: EXPORT_COLUMNS[c].title, width: EXPORT_COLUMNS[c].width }))],
    rows: students.map((s, i) => [String(i + 1), ...cols.map((c) => cell(s, c))]),
  });
  await db.transaction((tx) =>
    audit(tx, actor.id, 'students.export', 'class', filter.classId ?? null, { groupId: filter.groupId ?? null, search: Boolean(filter.q?.trim()), columns: cols, count: students.length }),
  );
  const slug = (cls?.name ?? 'barchasi').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent' }).format(new Date());
  return { pdf, count: students.length, fileName: `oquvchilar-${slug}-${day}.pdf` };
}
