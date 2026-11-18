/**
 * Import planner. The same code computes the preview (no writes) and the commit (writes inside one
 * transaction): every row is validated against the current database and earlier rows of the file,
 * and gets an outcome — create, update, skip (duplicate / nothing to change) or error. New records
 * get their ids up front, so later rows can refer to them, and are written in bulk by `flush`.
 */
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Tx } from '../db/index.js';
import { requireSchoolId } from '../db/tenant.js';
import {
  classes,
  classGroupMembers,
  classGroups,
  lessonTimes,
  parentLinks,
  scheduleEntries,
  schoolSettings,
  studentProfiles,
  subjects,
  teachingAssignments,
  topics,
  users,
  type ImportIssue,
  type UserRole,
  type ImportKind,
  type Role,
} from '../db/schema.js';
import { temporaryPassword } from '../lib/codes.js';
import { hashPassword } from '../lib/password.js';
import {
  classKey,
  closestMatches,
  isLoginStyle,
  loginFromName,
  type LoginStyle,
  matchKey,
  normalizePhone,
  parseClassName,
  parseLessonNumber,
  parseTimeRange,
  parseWeekday,
  tidyPersonName,
  tidyRoom,
  tidyText,
} from '../lib/text.js';
import { WEEKDAYS_UZ } from '../lib/time.js';
import { normalizeUzPhone } from '../lib/phone.js';
import { LOGIN_RE, loginsElsewhere } from '../services/users.js';
import { DEFAULT_DIVISION, normalizeGroupName } from '../services/groups.js';
import { tempPasswordExpiry } from '../services/users.js';
import { clashReason, timeKey, timeMap, type Slot, type TimeMap } from '../services/timetable.js';
import { extractGroupMarker, TEMPLATE_COLUMNS, type Row } from './specs.js';

export type Outcome = { row: number; sheet: string; action: 'create' | 'update' | 'skip' | 'error'; summary: string };
/** A new account's login slip. `password: null` — the school's common first password for students (not known here). */
export type Credential = { userId: string; fullName: string; role: 'student' | 'teacher' | 'parent'; login: string; password: string | null; className: string | null };

type ClassRef = { id: string; name: string; gradeLevel: number; shift: number; room: string | null; isNew: boolean };
type GroupRef = { id: string; classId: string; name: string; division: string; position: number; isNew: boolean };
type SubjectRef = { id: string; name: string; isNew: boolean };
type UserRef = { id: string; role: UserRole; login: string; fullName: string; phone: string | null; classId: string | null; isActive: boolean; isNew: boolean };

type Membership = { groupId: string; classId: string; division: string };
const memberKey = (studentId: string, division: string) => `${studentId}|${division}`;

export type Ctx = {
  classes: Map<string, ClassRef>;
  subjects: Map<string, SubjectRef>;
  users: Map<string, UserRef>;
  byId: Map<string, UserRef>;
  links: Set<string>;
  /** `${teacherId}|${classId}|${subjectId}|${groupId or ''}` → assignment id */
  assignments: Map<string, string>;
  /** `${classId}|${lower(name)}` → group */
  groups: Map<string, GroupRef>;
  /** `${studentId}|${division}` → their group in that division (one per division of the class) */
  memberships: Map<string, Membership>;
  topics: Map<string, { id: string; title: string; quarter: number | null; hours: number | null; description: string }>;
  topicMax: Map<string, number>;
  times: TimeMap;
  slots: (Slot & { entryId: string })[];
  /** Logins taken outside this school (other schools, the platform owner) — never reused or updated. */
  foreignLogins: Set<string>;
  /** The school's rule for new logins («familiya.ism» / «ism.familiya»). */
  loginStyle: LoginStyle;
  /** The school's common first password for new students (hash only), or null: random temporary passwords. */
  studentPasswordHash: string | null;
};

export async function loadContext(tx: Tx, kind: ImportKind): Promise<Ctx> {
  // Sequential on purpose: a transaction has a single connection.
  const cls = await tx.select().from(classes);
  const subj = await tx.select().from(subjects);
  const us = await tx
    .select({ id: users.id, role: users.role, login: users.login, fullName: users.fullName, phone: users.phone, isActive: users.isActive, classId: studentProfiles.classId })
    .from(users)
    .leftJoin(studentProfiles, eq(studentProfiles.userId, users.id));
  const links = await tx.select({ p: parentLinks.parentId, s: parentLinks.studentId }).from(parentLinks);
  const tas = await tx.select().from(teachingAssignments);
  const grs = await tx.select().from(classGroups);
  const mem = await tx
    .select({ groupId: classGroupMembers.groupId, classId: classGroupMembers.classId, division: classGroupMembers.division, studentId: classGroupMembers.studentId })
    .from(classGroupMembers);
  const tps = kind === 'topics' ? await tx.select().from(topics) : [];
  const times = await timeMap(tx);
  const foreignLogins = kind === 'timetable' || kind === 'topics' ? new Set<string>() : await loginsElsewhere();
  const [settings] = await tx
    .select({ loginStyle: schoolSettings.loginStyle, studentPasswordHash: schoolSettings.studentPasswordHash })
    .from(schoolSettings)
    .where(eq(schoolSettings.schoolId, requireSchoolId()));
  const loginStyle = settings?.loginStyle;
  const ctx: Ctx = {
    classes: new Map(cls.map((c) => [classKey(c.name), { id: c.id, name: c.name, gradeLevel: c.gradeLevel, shift: c.shift, room: c.room, isNew: false }])),
    subjects: new Map(subj.map((s) => [subjectKey(s.name), { id: s.id, name: s.name, isNew: false }])),
    users: new Map(us.map((u) => [u.login, { ...u, isNew: false }])),
    byId: new Map(),
    links: new Set(links.map((l) => `${l.p}|${l.s}`)),
    assignments: new Map(tas.map((a) => [`${a.teacherId}|${a.classId}|${a.subjectId}|${a.groupId ?? ''}`, a.id])),
    groups: new Map(grs.map((g) => [groupKey(g.classId, g.name), { id: g.id, classId: g.classId, name: g.name, division: g.division, position: g.position, isNew: false }])),
    memberships: new Map(mem.map((m) => [memberKey(m.studentId, m.division), { groupId: m.groupId, classId: m.classId, division: m.division }])),
    topics: new Map(tps.map((t) => [`${t.subjectId}|${t.gradeLevel}|${t.position}`, { id: t.id, title: t.title, quarter: t.quarter, hours: t.hours, description: t.description }])),
    topicMax: new Map(),
    times,
    slots: [],
    foreignLogins,
    loginStyle: isLoginStyle(loginStyle) ? loginStyle : 'familiya.ism',
    studentPasswordHash: settings?.studentPasswordHash ?? null,
  };
  for (const u of ctx.users.values()) ctx.byId.set(u.id, u);
  for (const t of tps) {
    const k = `${t.subjectId}|${t.gradeLevel}`;
    ctx.topicMax.set(k, Math.max(ctx.topicMax.get(k) ?? 0, t.position));
  }
  if (kind === 'timetable') {
    const rows = await tx
      .select({
        entryId: scheduleEntries.id,
        classId: scheduleEntries.classId,
        className: classes.name,
        shift: classes.shift,
        weekday: scheduleEntries.weekday,
        lessonNumber: scheduleEntries.lessonNumber,
        teacherId: teachingAssignments.teacherId,
        teacherName: users.fullName,
        groupId: scheduleEntries.groupId,
        groupName: classGroups.name,
        division: classGroups.division,
        room: sql<string | null>`coalesce(${scheduleEntries.room}, ${classes.room})`,
      })
      .from(scheduleEntries)
      .innerJoin(classes, eq(classes.id, scheduleEntries.classId))
      .innerJoin(teachingAssignments, eq(teachingAssignments.id, scheduleEntries.assignmentId))
      .innerJoin(users, eq(users.id, teachingAssignments.teacherId))
      .leftJoin(classGroups, eq(classGroups.id, scheduleEntries.groupId));
    ctx.slots = rows;
  }
  return ctx;
}

const subjectKey = (name: string) => matchKey(name).replace(/[.]+$/, '');
const groupKey = (classId: string, name: string) => `${classId}|${matchKey(name)}`;
const COLUMN_TITLE: Record<string, string> = Object.fromEntries(
  Object.values(TEMPLATE_COLUMNS)
    .flat()
    .map((c) => [c.key, c.title]),
);
const NAME_PARTS = (s: string) => matchKey(s).split(' ').filter(Boolean);

/** Collects the outcome of every row plus everything that has to be written. */
export class Plan {
  outcomes: Outcome[] = [];
  issues: ImportIssue[] = [];
  credentials: Credential[] = [];
  newClasses: ClassRef[] = [];
  newSubjects: SubjectRef[] = [];
  /** `password: null` — a student given the school's common first password (ctx.studentPasswordHash). */
  newUsers: (UserRef & { password: string | null })[] = [];
  userUpdates = new Map<string, { classId?: string; phone?: string }>();
  newLinks: { parentId: string; studentId: string }[] = [];
  newAssignments: { id: string; teacherId: string; classId: string; subjectId: string; groupId: string | null }[] = [];
  newGroups: GroupRef[] = [];
  /** studentId → the group the file puts them in (replaces their other group of that class). */
  memberships = new Map<string, Membership>();
  topicInserts: (typeof topics.$inferInsert)[] = [];
  topicUpdates: { id: string; title: string; quarter: number | null; hours: number | null; description: string }[] = [];
  schedule = { replaceClassIds: new Set<string>(), entries: [] as { classId: string; groupId: string | null; assignmentId: string; weekday: number; lessonNumber: number; room: string | null }[] };
  lessonTimeUpserts: { shift: number; lessonNumber: number; startsAt: string; endsAt: string; previous: string | null }[] = [];
  classShift = new Map<string, number>();
  extras: Record<string, unknown> = {};
  private allocated = new Set<string>();

  constructor(
    readonly kind: ImportKind,
    readonly ctx: Ctx,
  ) {}

  rowNo = (r: Row) => Number(r._row);
  /** What the row was about (as written in the file), for the error report. */
  private context(r: Row): Partial<ImportIssue> {
    const pick = (v: string | undefined) => (v?.trim() ? v.trim().slice(0, 80) : undefined);
    return { sheet: r._sheet, className: pick(r.className ?? r.childClass), group: pick(r.group), subject: pick(r.subject) };
  }
  error(r: Row, column: string | null, message: string, suggestion?: string) {
    this.issues.push({ row: this.rowNo(r), column: column ? COLUMN_TITLE[column] : undefined, message, level: 'error', ...this.context(r), ...(suggestion ? { suggestion } : {}) });
    this.outcomes.push({ row: this.rowNo(r), sheet: r._sheet, action: 'error', summary: message });
  }
  warn(r: Row, column: string | null, message: string, suggestion?: string) {
    this.issues.push({ row: this.rowNo(r), column: column ? COLUMN_TITLE[column] : undefined, message, level: 'warning', ...this.context(r), ...(suggestion ? { suggestion } : {}) });
  }
  outcome(r: Row, action: Outcome['action'], summary: string) {
    this.outcomes.push({ row: this.rowNo(r), sheet: r._sheet, action, summary });
  }

  ensureClass(parsed: { name: string; grade: number }): ClassRef {
    const key = classKey(parsed.name);
    const existing = this.ctx.classes.get(key);
    if (existing) return existing;
    const ref: ClassRef = { id: randomUUID(), name: parsed.name, gradeLevel: parsed.grade, shift: 1, room: null, isNew: true };
    this.ctx.classes.set(key, ref);
    this.newClasses.push(ref);
    return ref;
  }

  /** Existing subject (exact or unambiguous abbreviation like "Matem.") or a new one. */
  ensureSubject(r: Row, raw: string): SubjectRef {
    const key = subjectKey(raw);
    const exact = this.ctx.subjects.get(key);
    if (exact) return exact;
    const stem = key.replace(/\.$/, '');
    if (stem.length >= 3) {
      const hits = [...this.ctx.subjects.entries()].filter(([k, s]) => k.startsWith(stem) && !s.isNew);
      if (hits.length === 1) {
        this.warn(r, 'subject', `«${raw}» → «${hits[0]![1].name}» deb olindi`);
        return hits[0]![1];
      }
    }
    const ref: SubjectRef = { id: randomUUID(), name: tidyText(raw).replace(/\.$/, ''), isNew: true };
    this.ctx.subjects.set(key, ref);
    this.newSubjects.push(ref);
    return ref;
  }

  allocateLogin(base: string): string {
    const clean =
      base
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '')
        .slice(0, 36) || 'user';
    for (let i = 1; i < 1000; i++) {
      const candidate = i === 1 ? clean : `${clean}${i}`;
      if (candidate.length >= 3 && !this.ctx.users.has(candidate) && !this.ctx.foreignLogins.has(candidate) && !this.allocated.has(candidate)) {
        this.allocated.add(candidate);
        return candidate;
      }
    }
    return `${clean}${randomUUID().slice(0, 6)}`;
  }

  newUser(role: 'student' | 'teacher' | 'parent', fullName: string, login: string | null, phone: string | null, classRef: ClassRef | null): UserRef {
    const finalLogin = login ?? this.allocateLogin(loginFromName(fullName, this.ctx.loginStyle));
    this.allocated.add(finalLogin);
    const password = role === 'student' && this.ctx.studentPasswordHash ? null : temporaryPassword();
    const ref: UserRef = { id: randomUUID(), role, login: finalLogin, fullName, phone, classId: classRef?.id ?? null, isActive: true, isNew: true };
    this.ctx.users.set(finalLogin, ref);
    this.ctx.byId.set(ref.id, ref);
    this.newUsers.push({ ...ref, password });
    this.credentials.push({ userId: ref.id, fullName, role, login: finalLogin, password, className: classRef?.name ?? null });
    return ref;
  }

  ensureAssignment(teacherId: string, classId: string, subjectId: string, groupId: string | null = null): string {
    const key = `${teacherId}|${classId}|${subjectId}|${groupId ?? ''}`;
    const existing = this.ctx.assignments.get(key);
    if (existing) return existing;
    const id = randomUUID();
    this.ctx.assignments.set(key, id);
    this.newAssignments.push({ id, teacherId, classId, subjectId, groupId });
    return id;
  }

  /**
   * The class's group of that name (normalized: «1 guruh» = «1-guruh»), or a new one — new groups
   * go to the «Asosiy» division (the director can move them to another division afterwards).
   */
  ensureGroup(classRef: ClassRef, rawName: string): GroupRef | null {
    const name = normalizeGroupName(rawName);
    if (!name) return null;
    const key = groupKey(classRef.id, name);
    const existing = this.ctx.groups.get(key);
    if (existing) return existing;
    const position = [...this.ctx.groups.values()].filter((g) => g.classId === classRef.id).length + 1;
    const ref: GroupRef = { id: randomUUID(), classId: classRef.id, name, division: DEFAULT_DIVISION, position, isNew: true };
    this.ctx.groups.set(key, ref);
    this.newGroups.push(ref);
    return ref;
  }

  groupName(groupId: string | null | undefined): string | null {
    if (!groupId) return null;
    return [...this.ctx.groups.values()].find((g) => g.id === groupId)?.name ?? null;
  }

  link(parentId: string, studentId: string): boolean {
    const key = `${parentId}|${studentId}`;
    if (this.ctx.links.has(key)) return false;
    this.ctx.links.add(key);
    this.newLinks.push({ parentId, studentId });
    return true;
  }

  report() {
    const totals = { rows: this.outcomes.length, create: 0, update: 0, skip: 0, error: 0, warnings: this.issues.filter((i) => i.level === 'warning').length };
    for (const o of this.outcomes) totals[o.action]++;
    return {
      totals,
      issues: this.issues.slice(0, 500),
      preview: [...this.outcomes].sort((a, b) => a.sheet.localeCompare(b.sheet) || a.row - b.row).slice(0, 400),
      extras: {
        ...this.extras,
        newClasses: this.newClasses.map((c) => c.name),
        newSubjects: this.newSubjects.map((s) => s.name),
        newAccounts: { students: this.count('student'), teachers: this.count('teacher'), parents: this.count('parent') },
        newLinks: this.newLinks.length,
        newAssignments: this.newAssignments.length,
        newGroups: this.newGroups.map((g) => `${[...this.ctx.classes.values()].find((c) => c.id === g.classId)?.name ?? ''} · ${g.name}`),
        groupMembers: this.memberships.size,
      },
    };
  }
  private count = (role: Role) => this.newUsers.filter((u) => u.role === role).length;
}

// ---------------- Shared row helpers ----------------

function personName(r: Row): string {
  const full =
    r.fullName?.trim() ||
    [r.lastName, r.firstName, r.middleName]
      .map((x) => x?.trim())
      .filter(Boolean)
      .join(' ');
  return tidyPersonName(full ?? '');
}

function readLogin(plan: Plan, r: Row, column: string): string | null | false {
  const raw = r[column]?.trim();
  if (!raw) return null;
  const login = raw.toLowerCase();
  if (!LOGIN_RE.test(login)) {
    plan.error(r, column, `Login noto‘g‘ri: «${raw}». Faqat lotin harf, raqam, «.», «_», «-» (3–40 belgi)`);
    return false;
  }
  if (plan.ctx.foreignLogins.has(login)) {
    plan.error(r, column, `«${login}» logini band (boshqa maktab yoki platforma hisobida) — boshqa login yozing yoki ustunni bo‘sh qoldiring`);
    return false;
  }
  return login;
}

function readPhone(plan: Plan, r: Row, column: string): string | null {
  const raw = r[column]?.trim();
  if (!raw) return null;
  const phone = normalizePhone(raw);
  if (!phone) plan.warn(r, column, `Telefon raqami tanilmadi: «${raw}» — saqlanmaydi`);
  return phone;
}

const findParentsByPhone = (ctx: Ctx, phone: string) => [...ctx.users.values()].filter((u) => u.role === 'parent' && u.phone === phone);

// ---------------- Students (optionally with a parent per row) ----------------

function planStudents(plan: Plan, rows: Row[]) {
  const ctx = plan.ctx;
  const seen = new Map<string, number>();
  const fileParents = new Map<string, UserRef>();
  let legacyWarned = false;
  for (const r of rows) {
    const name = personName(r);
    if (name.length < 3) {
      plan.error(r, 'fullName', 'F.I.Sh. ko‘rsatilmagan');
      continue;
    }
    // Older files wrote the class in a «Guruh» column: no «Sinf» and a class-like value («7-A»).
    let groupRaw = r.group?.trim() ?? '';
    let classRaw = r.className ?? '';
    if (!classRaw.trim() && groupRaw && parseClassName(groupRaw) && /\p{L}/u.test(groupRaw)) {
      classRaw = groupRaw;
      groupRaw = '';
      if (!legacyWarned) plan.warn(r, 'group', `«Guruh» ustunidagi «${r.group}» sinf deb olindi (faylda «Sinf» ustuni yo‘q)`);
      legacyWarned = true;
    }
    const cls = parseClassName(classRaw);
    if (!cls) {
      plan.error(
        r,
        'className',
        classRaw ? `Sinf noto‘g‘ri: «${classRaw}»` : 'Sinf ko‘rsatilmagan',
        classRaw
          ? `Masalan: 7-A. Mavjud sinflar: ${
              closestMatches(
                classRaw,
                [...ctx.classes.values()].map((c) => c.name),
              ).join(', ') ||
              [...ctx.classes.values()]
                .slice(0, 5)
                .map((c) => c.name)
                .join(', ') ||
              '—'
            }`
          : '«Sinf» ustuniga sinfni yozing (masalan: 7-A)',
      );
      continue;
    }
    const login = readLogin(plan, r, 'login');
    if (login === false) continue;
    const phone = readPhone(plan, r, 'phone');
    const fileKey = login ?? `${matchKey(name)}|${cls.name}`;
    if (seen.has(fileKey)) {
      plan.error(r, login ? 'login' : 'fullName', `Fayl ichida takrorlangan (${seen.get(fileKey)}-qator bilan bir xil)`);
      continue;
    }
    seen.set(fileKey, plan.rowNo(r));

    let student: UserRef | null = null;
    if (login && ctx.users.has(login)) {
      const u = ctx.users.get(login)!;
      if (u.role !== 'student') {
        plan.error(r, 'login', `«${login}» logini boshqa foydalanuvchiga (${u.fullName}) tegishli`);
        continue;
      }
      student = u;
      const classRef = plan.ensureClass(cls);
      const changes: string[] = [];
      const patch: { classId?: string; phone?: string } = {};
      if (u.classId !== classRef.id) {
        const from = [...ctx.classes.values()].find((c) => c.id === u.classId)?.name ?? '—';
        changes.push(`sinf ${from} → ${classRef.name}`);
        patch.classId = classRef.id;
      }
      if (phone && phone !== u.phone) {
        changes.push('telefon');
        patch.phone = phone;
      }
      if (changes.length) {
        plan.userUpdates.set(u.id, { ...plan.userUpdates.get(u.id), ...patch });
        u.classId = patch.classId ?? u.classId;
        plan.outcome(r, 'update', `${u.fullName}: ${changes.join(', ')}`);
      } else plan.outcome(r, 'skip', `${u.fullName} (${classRef.name}) — o‘zgarish yo‘q`);
    } else {
      const existingClass = ctx.classes.get(classKey(cls.name));
      const sameName = [...ctx.users.values()].filter((u) => u.role === 'student' && !u.isNew && matchKey(u.fullName) === matchKey(name));
      const twins = existingClass ? sameName.filter((u) => u.classId === existingClass.id) : [];
      // Two students of this name in the class: never guess which one the row means.
      if (twins.length > 1) {
        plan.error(
          r,
          'fullName',
          `${cls.name} sinfida «${name}» ismli ${twins.length} ta o‘quvchi bor — qaysi biri ekanini aniqlab bo‘lmaydi`,
          `«Login» ustuniga loginni yozing: ${twins.map((u) => u.login).join(' yoki ')}`,
        );
        continue;
      }
      const twin = twins[0];
      if (twin) {
        student = twin;
        plan.outcome(r, 'skip', `${name} (${cls.name}) allaqachon bor — login: ${twin.login}`);
      } else {
        if (sameName.length)
          plan.warn(
            r,
            'fullName',
            `Shu ismli o‘quvchi boshqa sinfda bor (${sameName.map((u) => [...ctx.classes.values()].find((c) => c.id === u.classId)?.name ?? '—').join(', ')}) — yangi hisob yaratiladi`,
            `Agar bu o‘sha o‘quvchi bo‘lsa, «Login» ustuniga uning loginini yozing (${sameName.map((u) => u.login).join(', ')}) — u shu sinfga o‘tkaziladi; boshqa bola bo‘lsa, shunday qoldiring`,
          );
        const classRef = plan.ensureClass(cls);
        student = plan.newUser('student', name, login, phone, classRef);
        plan.outcome(r, 'create', `${name} — ${classRef.name} (login: ${student.login})`);
      }
    }

    // Group (optional): «1-guruh»… An empty cell keeps the student's group; another group is an
    // explicit move, shown in the preview.
    if (groupRaw) {
      const classRef = plan.ensureClass(cls);
      const g = plan.ensureGroup(classRef, groupRaw);
      if (g) {
        // One group per division: a group of another division is added next to it, not instead.
        const key = memberKey(student.id, g.division);
        const cur = ctx.memberships.get(key);
        const same = cur && cur.classId === classRef.id ? cur : null;
        if (!same || same.groupId !== g.id) {
          plan.memberships.set(key, { groupId: g.id, classId: classRef.id, division: g.division });
          ctx.memberships.set(key, { groupId: g.id, classId: classRef.id, division: g.division });
          const last = plan.outcomes.at(-1)!;
          last.summary += same ? ` · guruh: ${plan.groupName(same.groupId)} → ${g.name}` : ` · ${g.name}${g.isNew ? ' (yangi guruh)' : ''}`;
          if (last.action === 'skip') last.action = 'update';
        }
      }
    }

    // Parent columns (optional): find by login or phone, or create; then link (verified by the school).
    const pName = r.parentName?.trim() ? tidyPersonName(r.parentName) : '';
    const pLoginRaw = r.parentLogin?.trim();
    const pPhone = readPhone(plan, r, 'parentPhone');
    if (!pName && !pLoginRaw && !pPhone) continue;
    let parent: UserRef | null = null;
    if (pLoginRaw) {
      const u = ctx.users.get(pLoginRaw.toLowerCase());
      if (!u || u.role !== 'parent') {
        plan.warn(r, 'parentLogin', `Ota-ona logini topilmadi yoki boshqa rolga tegishli: «${pLoginRaw}» — bog‘lanmadi`);
        continue;
      }
      parent = u;
    } else if (pPhone) {
      const existing = findParentsByPhone(ctx, pPhone);
      if (existing.length > 1) {
        plan.warn(r, 'parentPhone', `Bu telefon bir nechta ota-ona hisobida bor — bog‘lanmadi`);
        continue;
      }
      parent = existing[0] ?? fileParents.get(pPhone) ?? null;
    } else if (pName) {
      parent = fileParents.get(`name:${matchKey(pName)}`) ?? null;
    }
    if (!parent) {
      if (pName.length < 3) {
        plan.warn(r, 'parentName', 'Ota-ona F.I.Sh. ko‘rsatilmagan — ota-ona hisobi yaratilmadi');
        continue;
      }
      parent = plan.newUser('parent', pName, null, pPhone, null);
      fileParents.set(pPhone ?? `name:${matchKey(pName)}`, parent);
    }
    if (plan.link(parent.id, student.id)) {
      const last = plan.outcomes.at(-1)!;
      last.summary += ` · ota-ona: ${parent.fullName}${parent.isNew ? ' (yangi)' : ''}`;
      if (last.action === 'skip') last.action = 'update';
    }
  }
}

// ---------------- Teachers ----------------

function planTeachers(plan: Plan, rows: Row[]) {
  const ctx = plan.ctx;
  const inFile = new Map<string, UserRef>();
  for (const r of rows) {
    const name = personName(r);
    if (name.length < 3) {
      plan.error(r, 'fullName', 'F.I.Sh. ko‘rsatilmagan');
      continue;
    }
    const login = readLogin(plan, r, 'login');
    if (login === false) continue;
    const phone = readPhone(plan, r, 'phone');
    const identity = login ?? `name:${matchKey(name)}`;
    let teacher = inFile.get(identity) ?? null;
    let action: Outcome['action'] = 'skip';
    let summary = '';
    if (!teacher) {
      if (login && ctx.users.has(login)) {
        const u = ctx.users.get(login)!;
        if (u.role !== 'teacher') {
          plan.error(r, 'login', `«${login}» logini boshqa foydalanuvchiga (${u.fullName}) tegishli`);
          continue;
        }
        teacher = u;
        summary = `${u.fullName} — mavjud`;
      } else if (!login) {
        const same = [...ctx.users.values()].filter((u) => u.role === 'teacher' && !u.isNew && matchKey(u.fullName) === matchKey(name));
        if (same.length > 1) {
          plan.error(r, 'fullName', 'Bir xil ismli bir nechta o‘qituvchi bor — «Login» ustunini to‘ldiring');
          continue;
        }
        teacher = same[0] ?? null;
        if (teacher) summary = `${teacher.fullName} — mavjud (login: ${teacher.login})`;
      }
      if (!teacher) {
        teacher = plan.newUser('teacher', name, login, phone, null);
        action = 'create';
        summary = `${name} (login: ${teacher.login})`;
      } else if (phone && phone !== teacher.phone) {
        plan.userUpdates.set(teacher.id, { ...plan.userUpdates.get(teacher.id), phone });
        action = 'update';
        summary += ', telefon yangilanadi';
      }
      inFile.set(identity, teacher);
    } else summary = `${teacher.fullName} — qo‘shimcha qator`;

    // Optional subject + classes → teaching assignments.
    const subjRaw = r.subject?.trim();
    const classesRaw = r.classes?.trim();
    if (classesRaw && !subjRaw) plan.warn(r, 'classes', 'Fan ko‘rsatilmagan — sinflar biriktirilmadi');
    if (subjRaw && classesRaw) {
      const subject = plan.ensureSubject(r, subjRaw);
      const added: string[] = [];
      for (const part of classesRaw
        .split(/[,;\n]+|\s{2,}/)
        .map((p) => p.trim())
        .filter(Boolean)) {
        // «7-A (1-guruh)» / «7-A/1»: the teacher teaches one group of the class.
        const marked = extractGroupMarker(part);
        const cls = parseClassName(marked.text);
        if (!cls) {
          plan.warn(r, 'classes', `Sinf tanilmadi: «${part}»`, 'Masalan: 5-A, 5-B yoki 7-A (1-guruh)');
          continue;
        }
        const classRef = plan.ensureClass(cls);
        const group = marked.group ? plan.ensureGroup(classRef, marked.group) : null;
        const before = plan.newAssignments.length;
        plan.ensureAssignment(teacher.id, classRef.id, subject.id, group?.id ?? null);
        if (plan.newAssignments.length > before) added.push(group ? `${classRef.name} (${group.name})` : classRef.name);
      }
      if (added.length) {
        summary += ` · ${subject.name}: ${added.join(', ')}`;
        if (action === 'skip') action = 'update';
      }
    }
    plan.outcome(r, action, summary);
  }
}

// ---------------- Parents (linked to existing students) ----------------

function planParents(plan: Plan, rows: Row[]) {
  const ctx = plan.ctx;
  const inFile = new Map<string, UserRef>();
  for (const r of rows) {
    const name = personName(r);
    if (name.length < 3) {
      plan.error(r, 'fullName', 'F.I.Sh. ko‘rsatilmagan');
      continue;
    }
    const login = readLogin(plan, r, 'login');
    if (login === false) continue;
    const phone = readPhone(plan, r, 'phone');

    // The child must already exist: by login, or by full name within the class.
    let child: UserRef | null = null;
    const childLogin = r.childLogin?.trim().toLowerCase();
    if (childLogin) {
      const u = ctx.users.get(childLogin);
      if (!u || u.role !== 'student') {
        plan.error(r, 'childLogin', `Farzand logini topilmadi: «${r.childLogin}»`);
        continue;
      }
      child = u;
    } else {
      const childName = r.childName?.trim() ? tidyPersonName(r.childName) : '';
      const cls = parseClassName(r.childClass ?? '');
      if (!childName || !cls) {
        plan.error(r, childName ? 'childClass' : 'childName', 'Farzand logini yoki farzand F.I.Sh. va sinfi ko‘rsatilishi kerak');
        continue;
      }
      const classRef = ctx.classes.get(classKey(cls.name));
      const hits = classRef ? [...ctx.users.values()].filter((u) => u.role === 'student' && u.classId === classRef.id && matchKey(u.fullName) === matchKey(childName)) : [];
      if (hits.length !== 1) {
        plan.error(r, 'childName', hits.length ? 'Sinfda bu ismli bir nechta o‘quvchi bor — farzand loginini yozing' : `O‘quvchi topilmadi: ${childName} (${cls.name})`);
        continue;
      }
      child = hits[0]!;
    }

    let parent: UserRef | null = null;
    const identity = login ?? (phone ? `phone:${phone}` : `name:${matchKey(name)}`);
    parent = inFile.get(identity) ?? null;
    let created = false;
    if (!parent && login && ctx.users.has(login)) {
      const u = ctx.users.get(login)!;
      if (u.role !== 'parent') {
        plan.error(r, 'login', `«${login}» logini boshqa foydalanuvchiga (${u.fullName}) tegishli`);
        continue;
      }
      parent = u;
    }
    if (!parent && phone) {
      const byPhone = findParentsByPhone(ctx, phone);
      if (byPhone.length > 1) {
        plan.error(r, 'phone', 'Bu telefon bir nechta ota-ona hisobida bor — «Login» ustunini to‘ldiring');
        continue;
      }
      parent = byPhone[0] ?? null;
    }
    if (!parent) {
      parent = plan.newUser('parent', name, login, phone, null);
      created = true;
    }
    inFile.set(identity, parent);
    const linked = plan.link(parent.id, child.id);
    const childClass = [...ctx.classes.values()].find((c) => c.id === child.classId)?.name;
    if (created) plan.outcome(r, 'create', `${name} (login: ${parent.login}) → farzand: ${child.fullName}${childClass ? ` (${childClass})` : ''}`);
    else if (linked) plan.outcome(r, 'update', `${parent.fullName} → farzand bog‘lanadi: ${child.fullName}`);
    else plan.outcome(r, 'skip', `${parent.fullName} va ${child.fullName} allaqachon bog‘langan`);
  }
}

// ---------------- Timetable ----------------

type TeacherRef = UserRef & { parts: string[] };

/** "Aliyev Vali", "Aliyev V.", "Aliyev V.A.", "V. Aliyev" or a login → one teacher, or an error. */
export function matchTeacher(raw: string, teachers: TeacherRef[], byLogin: Map<string, UserRef>): { ok: TeacherRef } | { error: string } {
  const text = raw.trim();
  const asLogin = byLogin.get(text.toLowerCase());
  if (asLogin?.role === 'teacher') return { ok: teachers.find((t) => t.id === asLogin.id)! };
  const key = matchKey(text);
  const exact = teachers.filter((t) => matchKey(t.fullName) === key);
  if (exact.length === 1) return { ok: exact[0]! };
  const tokens = key.replace(/\./g, '. ').split(/\s+/).filter(Boolean);
  const words = tokens.filter((t) => !t.endsWith('.') && t.length > 1);
  const initials = tokens.filter((t) => t.endsWith('.') || t.length === 1).map((t) => t[0]!);
  const candidates = teachers.filter((t) => {
    if (words.length === 0) return false;
    // every full word must be one of the teacher's name parts…
    if (!words.every((w) => t.parts.includes(w))) return false;
    // …and every initial must start one of the remaining parts.
    const rest = t.parts.filter((p) => !words.includes(p));
    return initials.every((ch, i) => rest[i]?.startsWith(ch) || rest.some((p) => p.startsWith(ch)));
  });
  if (candidates.length === 1) return { ok: candidates[0]! };
  if (candidates.length > 1)
    return {
      error: `«${raw}» bir nechta o‘qituvchiga mos keladi: ${candidates
        .slice(0, 3)
        .map((c) => c.fullName)
        .join(', ')}. To‘liq ism yoki login yozing`,
    };
  return { error: `O‘qituvchi topilmadi: «${raw}». Avval o‘qituvchilarni import qiling yoki ismni tekshiring` };
}

function planTimetable(plan: Plan, rows: Row[]) {
  const ctx = plan.ctx;
  const teachers: TeacherRef[] = [...ctx.users.values()].filter((u) => u.role === 'teacher' && u.isActive).map((u) => ({ ...u, parts: NAME_PARTS(u.fullName) }));
  type Lesson = {
    r: Row;
    cls: ClassRef;
    /** null = the whole class. */
    group: GroupRef | null;
    weekday: number;
    lesson: number;
    time: { start: string; end: string } | null;
    shift: number | null;
    subject: SubjectRef;
    teacher: TeacherRef;
    room: string | null;
    dead?: boolean;
  };
  const lessons: Lesson[] = [];
  /** `${classId}|${weekday}|${lesson}` → lessons in that slot (one whole-class lesson, or one per group). */
  const slotSeen = new Map<string, Lesson[]>();
  const where = (l: Pick<Lesson, 'cls' | 'group'>) => (l.group ? `${l.cls.name} (${l.group.name})` : l.cls.name);
  const GROUP_HINT = 'Guruh darslari bo‘lsa, har birini alohida qatorga yozing va «Guruh» ustuniga 1-guruh / 2-guruh deb belgilang';

  for (const r of rows) {
    // A group can be written in its own column, after the class («7-A/1», «7-A 1-guruh») or after the subject («Ingliz tili (1-guruh)»).
    const classMarked = extractGroupMarker(r.className ?? '');
    const subjectMarked = extractGroupMarker(r.subject ?? '');
    const cls = parseClassName(classMarked.text);
    if (!cls) {
      plan.error(
        r,
        'className',
        r.className ? `Sinf noto‘g‘ri: «${r.className}»` : 'Sinf ko‘rsatilmagan',
        r.className
          ? `Masalan: 7-A. Yaqin sinflar: ${
              closestMatches(
                classMarked.text,
                [...ctx.classes.values()].map((c) => c.name),
              ).join(', ') || '—'
            }`
          : undefined,
      );
      continue;
    }
    const weekday = parseWeekday(r.weekday ?? '');
    if (!weekday) {
      plan.error(r, 'weekday', r.weekday ? `Hafta kuni tanilmadi: «${r.weekday}»` : 'Hafta kuni ko‘rsatilmagan', 'Dushanba, Seshanba, Chorshanba, Payshanba, Juma yoki Shanba');
      continue;
    }
    const lesson = parseLessonNumber(r.lesson ?? '');
    if (!lesson) {
      plan.error(r, 'lesson', `Dars raqami noto‘g‘ri: «${r.lesson ?? ''}»`, 'Dars raqami 1 dan 10 gacha');
      continue;
    }
    const subjectRaw = subjectMarked.text;
    if (!subjectRaw) {
      plan.error(r, 'subject', 'Fan ko‘rsatilmagan');
      continue;
    }
    if (r.ambiguous) {
      // Never guess which lesson of the cell is whose, and never drop one silently.
      plan.error(r, 'subject', `Katakda bir nechta dars yozilgan: «${subjectRaw} — ${r.teacher}» va «${r.ambiguous}», qaysi guruhniki ekani ko‘rsatilmagan`, GROUP_HINT);
      continue;
    }
    if (!r.teacher?.trim()) {
      plan.error(r, 'teacher', 'O‘qituvchi ko‘rsatilmagan');
      continue;
    }
    const tm = matchTeacher(r.teacher, teachers, ctx.users);
    if ('error' in tm) {
      const near = closestMatches(
        r.teacher,
        teachers.map((t) => t.fullName),
      );
      plan.error(r, 'teacher', tm.error, near.length ? `Yaqin ismlar: ${near.join(', ')}` : 'Avval o‘qituvchilarni import qiling yoki to‘liq ism / login yozing');
      continue;
    }
    let time: Lesson['time'] = null;
    if (r.time?.trim()) {
      time = parseTimeRange(r.time);
      if (!time) plan.warn(r, 'time', `Vaqt tanilmadi: «${r.time}» — e’tiborga olinmadi`, 'Masalan: 08:00-08:45');
    }
    let shift: number | null = null;
    if (r.shift?.trim()) {
      const n = Number(r.shift.trim().replace(/[^0-9]/g, ''));
      if (n !== 1 && n !== 2) {
        plan.error(r, 'shift', `Smena 1 yoki 2 bo‘lsin: «${r.shift}»`);
        continue;
      }
      shift = n;
    }
    const groupRaw = r.group?.trim() || classMarked.group || subjectMarked.group || '';
    const classRef = plan.ensureClass(cls);
    const group = groupRaw ? plan.ensureGroup(classRef, groupRaw) : null;
    const subject = plan.ensureSubject(r, subjectRaw);
    const room = r.room?.trim() ? tidyRoom(r.room) : null;
    const slot = `${classRef.id}|${weekday}|${lesson}`;
    const here = slotSeen.get(slot) ?? [];
    const label = `${classRef.name}, ${WEEKDAYS_UZ[weekday]}, ${lesson}-dars`;
    const whole = here.find((x) => !x.group);
    const same = here.find((x) => (x.group?.id ?? null) === (group?.id ?? null));
    if (same) {
      if (same.subject.id === subject.id && same.teacher.id === tm.ok.id) plan.outcome(r, 'skip', `Takroriy qator (${same.r._row}-qator bilan bir xil)`);
      else plan.error(r, 'lesson', `${label}${group ? ` (${group.name})` : ''} ikki marta yozilgan (${same.r._row}-qator)`, group ? undefined : GROUP_HINT);
      continue;
    }
    if (group && whole) {
      plan.error(
        r,
        'group',
        `${label}: butun sinf darsi (${whole.subject.name}, ${whole.r._row}-qator) bilan bir vaqtda ${group.name} darsi bo‘lmaydi`,
        'Butun sinf darsini olib tashlang yoki uni ham guruhlarga bo‘ling',
      );
      continue;
    }
    if (!group && here.length) {
      const other = here[0]!;
      plan.error(r, 'group', `${label}: shu vaqtda ${other.group ? `${other.group.name} darsi` : 'boshqa dars'} bor (${other.r._row}-qator) — guruh ko‘rsatilmagan`, GROUP_HINT);
      continue;
    }
    const l: Lesson = { r, cls: classRef, group, weekday, lesson, time, shift, subject, teacher: tm.ok, room };
    here.push(l);
    slotSeen.set(slot, here);
    lessons.push(l);
  }

  // Shift of each class: explicit column → otherwise from lesson times (first lesson after 12:00 → 2nd shift)
  // → otherwise the class keeps its current shift.
  const byClass = new Map<string, Lesson[]>();
  for (const l of lessons) byClass.set(l.cls.id, [...(byClass.get(l.cls.id) ?? []), l]);
  const shifts: { className: string; shift: number; reason: string }[] = [];
  for (const [classId, ls] of byClass) {
    const cls = ls[0]!.cls;
    const explicit = [...new Set(ls.map((l) => l.shift).filter((s): s is number => s !== null))];
    let shift = cls.shift;
    let reason = 'joriy';
    if (explicit.length > 1) {
      for (const l of ls) {
        if (l.shift === explicit[0]) continue;
        plan.error(l.r, 'shift', `${cls.name} uchun turli smenalar yozilgan`, 'Bir sinfning hamma darslari bitta smenada');
        l.dead = true;
      }
      shift = explicit[0]!;
      reason = 'fayldan';
    } else if (explicit.length === 1) {
      shift = explicit[0]!;
      reason = 'fayldan';
    } else {
      const starts = ls
        .filter((l) => l.time)
        .map((l) => l.time!.start)
        .sort();
      if (starts.length) {
        shift = starts[0]! >= '12:00' ? 2 : 1;
        reason = 'dars vaqtidan';
      }
    }
    if (shift !== cls.shift || cls.isNew) plan.classShift.set(classId, shift);
    cls.shift = shift;
    shifts.push({ className: cls.name, shift, reason });
  }

  // Bell times must agree within a shift.
  const timeSeen = new Map<string, { start: string; end: string; row: string }>();
  for (const l of lessons) {
    if (!l.time || l.dead) continue;
    const k = timeKey(l.cls.shift, l.lesson);
    const prev = timeSeen.get(k);
    if (prev && (prev.start !== l.time.start || prev.end !== l.time.end)) {
      plan.error(l.r, 'time', `${l.cls.shift}-smena ${l.lesson}-dars vaqti boshqa qatorda ${prev.start}–${prev.end} (${prev.row}-qator)`, `Shu vaqtni yozing: ${prev.start}-${prev.end}`);
      l.dead = true;
      continue;
    }
    if (!prev) timeSeen.set(k, { ...l.time, row: l.r._row });
  }
  const finalTimes: TimeMap = new Map(ctx.times);
  const timeChanges: { shift: number; lessonNumber: number; startsAt: string; endsAt: string; change: 'new' | 'changed' }[] = [];
  for (const [k, t] of timeSeen) {
    const [shift, lessonNumber] = k.split(':').map(Number) as [number, number];
    const old = ctx.times.get(k);
    if (!old || old.start !== t.start || old.end !== t.end) {
      plan.lessonTimeUpserts.push({ shift, lessonNumber, startsAt: t.start, endsAt: t.end, previous: old ? `${old.start}–${old.end}` : null });
      timeChanges.push({ shift, lessonNumber, startsAt: t.start, endsAt: t.end, change: old ? 'changed' : 'new' });
    }
    finalTimes.set(k, { start: t.start, end: t.end });
  }

  // Clashes: lessons of this file against each other and against classes that are not in the file.
  const replaced = new Set(byClass.keys());
  const keep = ctx.slots.filter((s) => !replaced.has(s.classId)).map((s) => ({ ...s, shift: [...ctx.classes.values()].find((c) => c.id === s.classId)?.shift ?? s.shift }));
  const alive = () => lessons.filter((l) => !l.dead);
  const asSlot = (l: Lesson): Slot => ({
    classId: l.cls.id,
    className: l.cls.name,
    groupId: l.group?.id ?? null,
    groupName: l.group?.name ?? null,
    division: l.group?.division ?? null,
    shift: l.cls.shift,
    weekday: l.weekday,
    lessonNumber: l.lesson,
    teacherId: l.teacher.id,
    teacherName: l.teacher.fullName,
    room: l.room ?? l.cls.room,
  });
  for (const l of alive()) {
    const reason = clashReason(asSlot(l), keep, finalTimes);
    if (reason) {
      plan.error(l.r, 'teacher', reason, 'Boshqa o‘qituvchi, xona yoki vaqtni tanlang');
      l.dead = true;
    }
  }
  const living = alive();
  const clashing = new Map<Lesson, { column: string; message: string }>();
  for (let i = 0; i < living.length; i++) {
    for (let j = i + 1; j < living.length; j++) {
      const a = living[i]!;
      const b = living[j]!;
      if (a.weekday !== b.weekday) continue;
      // Two groups of the same class at the same time are fine — unless they share a teacher or a room.
      if (!clashReason(asSlot(a), [asSlot(b)], finalTimes)) continue;
      // Groups of two divisions of one class at the same time: a student may be in both.
      if (a.cls.id === b.cls.id && a.group && b.group && a.group.division !== b.group.division) {
        const msg = (x: Lesson, y: Lesson) =>
          `${where(x)} va ${where(y)} bir vaqtda: guruhlar turli bo‘linishda («${x.group!.division}», «${y.group!.division}») — bir o‘quvchi ikkalasida bo‘lishi mumkin (${y.r._row}-qator)`;
        if (!clashing.has(a)) clashing.set(a, { column: 'group', message: msg(a, b) });
        if (!clashing.has(b)) clashing.set(b, { column: 'group', message: msg(b, a) });
        continue;
      }
      const sameTeacher = a.teacher.id === b.teacher.id;
      const what = sameTeacher ? `O‘qituvchi ${a.teacher.fullName}` : `${a.room ?? a.cls.room} xona`;
      const column = sameTeacher ? 'teacher' : 'room';
      const two = a.cls.id === b.cls.id ? 'ikki guruhda' : 'ikki sinfda';
      if (!clashing.has(a)) clashing.set(a, { column, message: `${what} bir vaqtda ${two}: ${where(a)} va ${where(b)} (${b.r._row}-qator)` });
      if (!clashing.has(b)) clashing.set(b, { column, message: `${what} bir vaqtda ${two}: ${where(b)} va ${where(a)} (${a.r._row}-qator)` });
    }
  }
  const advice: Record<string, string> = {
    teacher: 'Bir guruhga boshqa o‘qituvchi yoki boshqa vaqt qo‘ying',
    room: 'Guruhlar uchun turli xonalarni yozing',
    group: 'Bir vaqtda faqat bitta bo‘linish guruhlarini qo‘ying yoki darslardan birini boshqa vaqtga o‘tkazing',
  };
  for (const [l, e] of clashing) plan.error(l.r, e.column, e.message, advice[e.column]);
  for (const l of clashing.keys()) l.dead = true;

  // Classes that keep at least one valid lesson get their timetable replaced by the file.
  const before = new Map<string, number>();
  for (const s of ctx.slots) before.set(s.classId, (before.get(s.classId) ?? 0) + 1);
  const after = new Map<string, number>();
  for (const l of lessons.filter((x) => !x.dead)) {
    const assignmentId = plan.ensureAssignment(l.teacher.id, l.cls.id, l.subject.id, l.group?.id ?? null);
    plan.schedule.replaceClassIds.add(l.cls.id);
    plan.schedule.entries.push({ classId: l.cls.id, groupId: l.group?.id ?? null, assignmentId, weekday: l.weekday, lessonNumber: l.lesson, room: l.room });
    after.set(l.cls.id, (after.get(l.cls.id) ?? 0) + 1);
    plan.outcome(l.r, 'create', `${where(l)} · ${WEEKDAYS_UZ[l.weekday]} · ${l.lesson}-dars: ${l.subject.name} — ${l.teacher.fullName}${l.room ? ` (${l.room})` : ''}`);
  }
  // Subjects, classes and groups that only appeared on rejected rows are not created.
  const usedSubjects = new Set(lessons.filter((x) => !x.dead).map((x) => x.subject.id));
  const usedClasses = new Set(lessons.filter((x) => !x.dead).map((x) => x.cls.id));
  const usedGroups = new Set(lessons.filter((x) => !x.dead && x.group).map((x) => x.group!.id));
  plan.newSubjects = plan.newSubjects.filter((sub) => usedSubjects.has(sub.id));
  plan.newClasses = plan.newClasses.filter((c) => usedClasses.has(c.id));
  plan.newGroups = plan.newGroups.filter((g) => usedGroups.has(g.id));
  for (const id of [...plan.classShift.keys()]) if (!usedClasses.has(id)) plan.classShift.delete(id);
  // A new group has no students yet: say so once per group (its lessons reach nobody until then).
  for (const g of plan.newGroups) {
    const first = lessons.find((l) => l.group?.id === g.id && !l.dead);
    if (first)
      plan.warn(
        first.r,
        'group',
        `«${where(first)}» — yangi guruh, unda hali o‘quvchi yo‘q`,
        '«Sinflar» sahifasida o‘quvchilarni guruhga qo‘shing yoki o‘quvchilar faylidagi «Guruh» ustunini to‘ldiring',
      );
  }
  const emptyExisting = new Set<string>();
  for (const l of lessons.filter((x) => !x.dead && x.group && !x.group.isNew)) {
    if (emptyExisting.has(l.group!.id)) continue;
    const members = [...ctx.memberships.values()].filter((m) => m.groupId === l.group!.id).length;
    if (members === 0) {
      emptyExisting.add(l.group!.id);
      plan.warn(l.r, 'group', `«${where(l)}» guruhida o‘quvchi yo‘q`, '«Sinflar» sahifasida o‘quvchilarni guruhga qo‘shing');
    }
  }
  plan.extras.classesReplaced = [...after.entries()]
    .map(([id, n]) => ({ name: [...ctx.classes.values()].find((c) => c.id === id)!.name, before: before.get(id) ?? 0, after: n }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  plan.extras.shifts = shifts.sort((a, b) => a.className.localeCompare(b.className, undefined, { numeric: true }));
  plan.extras.lessonTimes = timeChanges.sort((a, b) => a.shift - b.shift || a.lessonNumber - b.lessonNumber);
}

// ---------------- Topics ----------------

function planTopics(plan: Plan, rows: Row[]) {
  const ctx = plan.ctx;
  const seen = new Map<string, string>();
  for (const r of rows) {
    const subjRaw = r.subject?.trim();
    if (!subjRaw) {
      plan.error(r, 'subject', 'Fan ko‘rsatilmagan');
      continue;
    }
    const gradeRaw = r.grade?.trim() ?? '';
    const grade = /^\d{1,2}$/.test(gradeRaw) ? Number(gradeRaw) : (parseClassName(gradeRaw)?.grade ?? NaN);
    if (!Number.isInteger(grade) || grade < 1 || grade > 11) {
      plan.error(r, 'grade', `Sinf darajasi noto‘g‘ri: «${gradeRaw}» (1–11)`);
      continue;
    }
    const title = r.title?.trim() ? tidyText(r.title).slice(0, 300) : '';
    if (title.length < 2) {
      plan.error(r, 'title', 'Mavzu nomi ko‘rsatilmagan');
      continue;
    }
    const quarterRaw = r.quarter?.trim().toUpperCase();
    const quarter = quarterRaw ? (({ I: 1, II: 2, III: 3, IV: 4 } as Record<string, number>)[quarterRaw.replace(/[^IV]/g, '')] ?? Number(quarterRaw.replace(/\D/g, ''))) : null;
    if (quarter !== null && !(quarter >= 1 && quarter <= 4)) {
      plan.error(r, 'quarter', `Chorak 1–4 bo‘lsin: «${r.quarter}»`);
      continue;
    }
    const hours = r.hours?.trim() ? Number(r.hours.replace(',', '.')) : null;
    if (hours !== null && !(Number.isInteger(hours) && hours >= 1 && hours <= 200)) {
      plan.error(r, 'hours', `Soat butun son bo‘lsin: «${r.hours}»`);
      continue;
    }
    const subject = plan.ensureSubject(r, subjRaw);
    const scope = `${subject.id}|${grade}`;
    let position: number;
    if (r.position?.trim()) {
      position = Number(r.position.trim().replace(/\.$/, ''));
      if (!Number.isInteger(position) || position < 1 || position > 999) {
        plan.error(r, 'position', `Tartib raqami noto‘g‘ri: «${r.position}»`);
        continue;
      }
    } else position = (ctx.topicMax.get(scope) ?? 0) + 1;
    ctx.topicMax.set(scope, Math.max(ctx.topicMax.get(scope) ?? 0, position));
    const key = `${scope}|${position}`;
    if (seen.has(key)) {
      plan.error(r, 'position', `${subject.name}, ${grade}-sinf, ${position}-mavzu fayl ichida takrorlangan (${seen.get(key)}-qator)`);
      continue;
    }
    seen.set(key, r._row);
    const description = r.description?.trim().slice(0, 2000) ?? '';
    const existing = ctx.topics.get(key);
    if (existing) {
      // Columns left empty in the file keep their current values.
      const next = { title, quarter: quarter ?? existing.quarter, hours: hours ?? existing.hours, description: description || existing.description };
      const same = matchKey(existing.title) === matchKey(next.title) && existing.quarter === next.quarter && existing.hours === next.hours && existing.description === next.description;
      if (same) plan.outcome(r, 'skip', `${subject.name} ${grade}-sinf, ${position}. ${title} — mavjud`);
      else {
        plan.topicUpdates.push({ id: existing.id, ...next });
        plan.outcome(r, 'update', `${subject.name} ${grade}-sinf, ${position}. «${existing.title}» → «${title}»`);
      }
      continue;
    }
    plan.topicInserts.push({ id: randomUUID(), subjectId: subject.id, gradeLevel: grade, position, title, description, quarter, hours });
    plan.outcome(r, 'create', `${subject.name} ${grade}-sinf, ${position}. ${title}`);
  }
}

export function runPlan(kind: ImportKind, allRows: Row[], ctx: Ctx): Plan {
  const plan = new Plan(kind, ctx);
  // Rows the director excluded in the preview stay visible as skipped — never dropped silently.
  for (const r of allRows) if (r._excluded) plan.outcome(r, 'skip', 'Ma’muriyat bu qatorni importdan chiqarib qo‘ydi');
  const rows = allRows.filter((r) => !r._excluded);
  if (kind === 'students') planStudents(plan, rows);
  else if (kind === 'teachers') planTeachers(plan, rows);
  else if (kind === 'parents') planParents(plan, rows);
  else if (kind === 'timetable') planTimetable(plan, rows);
  else planTopics(plan, rows);
  return plan;
}

/** Hashes many temporary passwords in parallel (scrypt runs on libuv's thread pool). */
async function hashAll(passwords: string[], concurrency = 8): Promise<string[]> {
  const out: string[] = new Array(passwords.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, passwords.length) }, async () => {
      while (next < passwords.length) {
        const i = next++;
        out[i] = await hashPassword(passwords[i]!);
      }
    }),
  );
  return out;
}

/** Writes the plan inside the caller's transaction, in foreign-key order. */
/**
 * Everything a committed import changed, with the values it replaced — so the import can be rolled
 * back later. Only rows that are still exactly as the import left them are ever undone.
 */
export type UndoJournal = {
  v: 1;
  subjects: string[];
  classes: string[];
  classShifts: { id: string; before: number; after: number }[];
  groups: string[];
  users: { id: string; role: UserRole }[];
  userPatches: {
    id: string;
    phone?: { before: string | null; after: string; verifiedPhone: string | null; phoneVerifiedAt: string | null };
    classId?: { before: string | null; after: string };
    /** Memberships in the old class that the class change removed. */
    droppedMemberships?: { groupId: string; classId: string; division: string }[];
  }[];
  memberships: { studentId: string; classId: string; division: string; before: string | null; after: string }[];
  links: { parentId: string; studentId: string }[];
  assignments: string[];
  topics: string[];
  topicPatches: { id: string; before: TopicText; after: TopicText }[];
  lessonTimes: { shift: number; lessonNumber: number; before: { startsAt: string; endsAt: string } | null; after: { startsAt: string; endsAt: string } }[];
  schedule: {
    classIds: string[];
    before: { id: string; classId: string; groupId: string | null; assignmentId: string; weekday: number; lessonNumber: number; room: string | null }[];
    inserted: { id: string; classId: string }[];
  };
};
type TopicText = { title: string; quarter: number | null; hours: number | null; description: string };

export async function flush(plan: Plan, tx: Tx, actorId: string | null) {
  const undo: UndoJournal = {
    v: 1,
    subjects: plan.newSubjects.map((x) => x.id),
    classes: plan.newClasses.map((x) => x.id),
    classShifts: [],
    groups: plan.newGroups.map((x) => x.id),
    users: plan.newUsers.map((u) => ({ id: u.id, role: u.role })),
    userPatches: [],
    memberships: [],
    links: [],
    assignments: [],
    topics: [],
    topicPatches: [],
    lessonTimes: [],
    schedule: { classIds: [...plan.schedule.replaceClassIds], before: [], inserted: [] },
  };
  // Before-images (read first, in the same transaction).
  const shiftChanged = [...plan.classShift.keys()].filter((id) => !plan.newClasses.some((c) => c.id === id));
  if (shiftChanged.length)
    for (const c of await tx.select({ id: classes.id, shift: classes.shift }).from(classes).where(inArray(classes.id, shiftChanged)))
      if (c.shift !== plan.classShift.get(c.id)) undo.classShifts.push({ id: c.id, before: c.shift, after: plan.classShift.get(c.id)! });
  for (const [userId, patch] of plan.userUpdates) {
    const [u] = await tx
      .select({ phone: users.phone, verifiedPhone: users.verifiedPhone, phoneVerifiedAt: users.phoneVerifiedAt, classId: studentProfiles.classId })
      .from(users)
      .leftJoin(studentProfiles, eq(studentProfiles.userId, users.id))
      .where(eq(users.id, userId));
    if (!u) continue;
    const entry: UndoJournal['userPatches'][number] = { id: userId };
    if (patch.phone) entry.phone = { before: u.phone, after: patch.phone, verifiedPhone: u.verifiedPhone, phoneVerifiedAt: u.phoneVerifiedAt ? new Date(u.phoneVerifiedAt).toISOString() : null };
    if (patch.classId) {
      entry.classId = { before: u.classId ?? null, after: patch.classId };
      entry.droppedMemberships = await tx
        .select({ groupId: classGroupMembers.groupId, classId: classGroupMembers.classId, division: classGroupMembers.division })
        .from(classGroupMembers)
        .where(and(eq(classGroupMembers.studentId, userId), ne(classGroupMembers.classId, patch.classId)));
    }
    undo.userPatches.push(entry);
  }
  for (const [key, m] of plan.memberships) {
    const studentId = key.slice(0, key.indexOf('|'));
    const [cur] = await tx
      .select({ groupId: classGroupMembers.groupId })
      .from(classGroupMembers)
      .where(and(eq(classGroupMembers.studentId, studentId), eq(classGroupMembers.classId, m.classId), eq(classGroupMembers.division, m.division)));
    undo.memberships.push({ studentId, classId: m.classId, division: m.division, before: cur?.groupId ?? null, after: m.groupId });
  }
  if (plan.topicUpdates.length) {
    const before = await tx
      .select()
      .from(topics)
      .where(
        inArray(
          topics.id,
          plan.topicUpdates.map((t) => t.id),
        ),
      );
    for (const t of plan.topicUpdates) {
      const b = before.find((x) => x.id === t.id);
      if (b)
        undo.topicPatches.push({
          id: t.id,
          before: { title: b.title, quarter: b.quarter, hours: b.hours, description: b.description },
          after: { title: t.title, quarter: t.quarter, hours: t.hours, description: t.description },
        });
    }
  }
  for (const t of plan.lessonTimeUpserts) {
    const [b] = await tx
      .select()
      .from(lessonTimes)
      .where(and(eq(lessonTimes.shift, t.shift), eq(lessonTimes.lessonNumber, t.lessonNumber)));
    undo.lessonTimes.push({ shift: t.shift, lessonNumber: t.lessonNumber, before: b ? { startsAt: b.startsAt, endsAt: b.endsAt } : null, after: { startsAt: t.startsAt, endsAt: t.endsAt } });
  }
  if (plan.schedule.replaceClassIds.size)
    undo.schedule.before = await tx
      .select({
        id: scheduleEntries.id,
        classId: scheduleEntries.classId,
        groupId: scheduleEntries.groupId,
        assignmentId: scheduleEntries.assignmentId,
        weekday: scheduleEntries.weekday,
        lessonNumber: scheduleEntries.lessonNumber,
        room: scheduleEntries.room,
      })
      .from(scheduleEntries)
      .where(inArray(scheduleEntries.classId, [...plan.schedule.replaceClassIds]));

  if (plan.newSubjects.length) await tx.insert(subjects).values(plan.newSubjects.map((s) => ({ id: s.id, name: s.name })));
  if (plan.newClasses.length) await tx.insert(classes).values(plan.newClasses.map((c) => ({ id: c.id, name: c.name, gradeLevel: c.gradeLevel, shift: plan.classShift.get(c.id) ?? c.shift })));
  for (const [classId, shift] of plan.classShift) if (!plan.newClasses.some((c) => c.id === classId)) await tx.update(classes).set({ shift }).where(eq(classes.id, classId));
  if (plan.newGroups.length) await tx.insert(classGroups).values(plan.newGroups.map((g) => ({ id: g.id, classId: g.classId, name: g.name, division: g.division, position: g.position })));

  if (plan.newUsers.length) {
    // Random temporary passwords are hashed here; students given the school's common first password get its hash.
    const own = plan.newUsers.filter((u) => u.password !== null);
    const hashed = await hashAll(own.map((u) => u.password as string));
    const hashOf = new Map(own.map((u, k) => [u.id, hashed[k]!]));
    const common = plan.ctx.studentPasswordHash;
    if (hashOf.size < plan.newUsers.length && !common) throw new Error('import: common student password expected');
    for (let i = 0; i < plan.newUsers.length; i += 500) {
      const chunk = plan.newUsers.slice(i, i + 500);
      const expires = tempPasswordExpiry();
      await tx.insert(users).values(
        chunk.map((u) => ({
          id: u.id,
          role: u.role,
          login: u.login,
          passwordHash: hashOf.get(u.id) ?? (common as string),
          fullName: u.fullName,
          phone: u.phone,
          mustChangePassword: true,
          tempPasswordExpiresAt: expires,
        })),
      );
    }
    const students = plan.newUsers.filter((u) => u.role === 'student');
    if (students.length) await tx.insert(studentProfiles).values(students.map((u) => ({ userId: u.id, classId: u.classId })));
  }
  for (const [userId, patch] of plan.userUpdates) {
    if (patch.phone) {
      // A verified account stays verified only while its number stays the same.
      const same = sql`${users.verifiedPhone} is not distinct from ${normalizeUzPhone(patch.phone)}`;
      await tx
        .update(users)
        .set({
          phone: patch.phone,
          updatedAt: new Date(),
          phoneVerifiedAt: sql`case when ${same} then ${users.phoneVerifiedAt} else null end`,
          verifiedPhone: sql`case when ${same} then ${users.verifiedPhone} else null end`,
        })
        .where(eq(users.id, userId));
    }
    if (patch.classId) {
      await tx
        .insert(studentProfiles)
        .values({ userId, classId: patch.classId })
        .onConflictDoUpdate({ target: studentProfiles.userId, set: { classId: patch.classId } });
      // A group belongs to its class: the old class's group no longer applies.
      await tx.delete(classGroupMembers).where(and(eq(classGroupMembers.studentId, userId), ne(classGroupMembers.classId, patch.classId)));
    }
  }
  // Group memberships from the file (one group per student per division: the file's replaces the old one there).
  for (const [key, m] of plan.memberships) {
    const studentId = key.slice(0, key.indexOf('|'));
    await tx.delete(classGroupMembers).where(and(eq(classGroupMembers.studentId, studentId), eq(classGroupMembers.classId, m.classId), eq(classGroupMembers.division, m.division)));
    await tx.insert(classGroupMembers).values({ groupId: m.groupId, studentId, classId: m.classId, division: m.division, addedBy: actorId });
  }
  if (plan.newLinks.length)
    undo.links = await tx
      .insert(parentLinks)
      .values(plan.newLinks.map((l) => ({ ...l, via: 'import' })))
      .onConflictDoNothing()
      .returning({ parentId: parentLinks.parentId, studentId: parentLinks.studentId });
  if (plan.newAssignments.length)
    undo.assignments = (await tx.insert(teachingAssignments).values(plan.newAssignments).onConflictDoNothing().returning({ id: teachingAssignments.id })).map((r) => r.id);

  if (plan.topicInserts.length)
    undo.topics = (
      await tx
        .insert(topics)
        .values(plan.topicInserts.map((t) => ({ ...t, createdBy: actorId })))
        .returning({ id: topics.id })
    ).map((r) => r.id);
  for (const t of plan.topicUpdates) await tx.update(topics).set({ title: t.title, quarter: t.quarter, hours: t.hours, description: t.description, updatedAt: new Date() }).where(eq(topics.id, t.id));

  if (plan.lessonTimeUpserts.length) {
    const schoolId = requireSchoolId();
    for (const t of plan.lessonTimeUpserts)
      await tx
        .insert(lessonTimes)
        .values({ schoolId, shift: t.shift, lessonNumber: t.lessonNumber, startsAt: t.startsAt, endsAt: t.endsAt })
        .onConflictDoUpdate({ target: [lessonTimes.schoolId, lessonTimes.shift, lessonTimes.lessonNumber], set: { startsAt: t.startsAt, endsAt: t.endsAt, updatedAt: new Date() } });
  }
  if (plan.schedule.replaceClassIds.size) {
    await tx.delete(scheduleEntries).where(inArray(scheduleEntries.classId, [...plan.schedule.replaceClassIds]));
    for (let i = 0; i < plan.schedule.entries.length; i += 500)
      undo.schedule.inserted.push(
        ...(await tx
          .insert(scheduleEntries)
          .values(plan.schedule.entries.slice(i, i + 500))
          .returning({ id: scheduleEntries.id, classId: scheduleEntries.classId })),
      );
  }

  return {
    created: {
      students: plan.newUsers.filter((u) => u.role === 'student').length,
      teachers: plan.newUsers.filter((u) => u.role === 'teacher').length,
      parents: plan.newUsers.filter((u) => u.role === 'parent').length,
      classes: plan.newClasses.length,
      subjects: plan.newSubjects.length,
      assignments: plan.newAssignments.length,
      groups: plan.newGroups.length,
      links: plan.newLinks.length,
      topics: plan.topicInserts.length,
      lessons: plan.schedule.entries.length,
    },
    updated: {
      users: plan.userUpdates.size,
      groupMembers: plan.memberships.size,
      topics: plan.topicUpdates.length,
      lessonTimes: plan.lessonTimeUpserts.length,
      classesReplaced: plan.schedule.replaceClassIds.size,
    },
    replacedClassIds: [...plan.schedule.replaceClassIds],
    createdUserIds: plan.newUsers.map((u) => u.id),
    undo,
  };
}
