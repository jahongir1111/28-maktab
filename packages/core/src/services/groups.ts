/**
 * Class groups («1-guruh», «2-guruh»…): parts of a class taught separately. Groups belong to a
 * division of the class («Asosiy» — language groups; «Texnologiya» — boys/girls…): a student is in
 * at most one group per division, and lessons of groups of different divisions never share a time
 * slot (a student could be in both). A group's assignment (teacher + subject + group) concerns only
 * its members: its lessons in their timetable, its homework in their list, its grades and
 * attendance only for them. Nothing is merged or moved silently: moving a student from one group
 * to another is an explicit request, and a group with lessons or records cannot be deleted.
 */
import { and, asc, count, eq, exists, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { db, type Tx } from '../db/index.js';
import { classes, classGroupMembers, classGroups, scheduleEntries, studentProfiles, teachingAssignments, users } from '../db/schema.js';
import { badRequest, conflict, isUniqueViolation, notFound } from '../lib/errors.js';
import { matchKey, tidyText } from '../lib/text.js';
import { WEEKDAYS_UZ } from '../lib/time.js';
import { audit } from './audit.js';

const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6 };
const WORD = '(?:guruhi|guruh|gr|группа|гр|гуруҳи|гуруҳ|гурухи|гурух|group|grp)';
const NUM = '(\\d{1,2}|iii|ii|iv|vi|i|v)';
const NUM_FIRST = new RegExp(`^${NUM}\\s*-?\\s*${WORD}?$`);
const WORD_FIRST = new RegExp(`^${WORD}\\s*-?\\s*${NUM}$`);

/**
 * «1», «1-guruh», «1 guruh», «guruh 1», «I guruh», «1-gr.», «группа 1», «1-гуруҳ», «group 2» →
 * «1-guruh»; any other text is kept as the group's name (tidied). Empty → null.
 */
export function normalizeGroupName(raw: string | null | undefined): string | null {
  const text = tidyText(raw ?? '');
  if (!text) return null;
  const k = matchKey(text).replace(/[.]/g, '').replace(/\s+/g, ' ');
  const num = NUM_FIRST.exec(k)?.[1] ?? WORD_FIRST.exec(k)?.[1];
  if (num) {
    const n = /^\d+$/.test(num) ? Number(num) : ROMAN[num];
    if (n && n >= 1 && n <= 20) return `${n}-guruh`;
  }
  return text.slice(0, 60);
}

/** The division every class starts with (groups created without naming one go here). */
export const DEFAULT_DIVISION = 'Asosiy';

/** «  texnologiya » → «Texnologiya»; empty → null. */
export function normalizeDivision(raw: string | null | undefined): string | null {
  const text = tidyText(raw ?? '').slice(0, 40);
  return text ? text.charAt(0).toLocaleUpperCase('uz') + text.slice(1) : null;
}

/** The class's existing spelling of a division (case-insensitive), or the new name. */
async function resolveDivision(tx: Tx, classId: string, raw: string | null | undefined): Promise<string> {
  const wanted = normalizeDivision(raw) ?? DEFAULT_DIVISION;
  const rows = await tx.selectDistinct({ division: classGroups.division }).from(classGroups).where(eq(classGroups.classId, classId));
  return rows.find((r) => matchKey(r.division) === matchKey(wanted))?.division ?? wanted;
}

export type GroupRow = { id: string; classId: string; name: string; division: string; position: number; memberCount: number; assignmentCount: number };

export async function listGroups(classId: string, tx: Tx = db): Promise<GroupRow[]> {
  return tx
    .select({
      id: classGroups.id,
      classId: classGroups.classId,
      name: classGroups.name,
      division: classGroups.division,
      position: classGroups.position,
      memberCount: sql<number>`(select count(*)::int from ${classGroupMembers} m join ${studentProfiles} sp on sp.user_id = m.student_id and sp.class_id = m.class_id where m.group_id = ${classGroups.id})`,
      assignmentCount: sql<number>`(select count(*)::int from ${teachingAssignments} ta where ta.group_id = ${classGroups.id})`,
    })
    .from(classGroups)
    .where(eq(classGroups.classId, classId))
    .orderBy(asc(classGroups.position), asc(classGroups.name));
}

/** Divisions of a class in the order their first group was created. */
export function divisionsOf(groups: Pick<GroupRow, 'division'>[]): string[] {
  return [...new Set(groups.map((g) => g.division))];
}

export type RosterStudent = { id: string; fullName: string; login: string; groups: { id: string; name: string; division: string }[] };

/** Active students of a class with their groups (at most one per division). */
export async function classRoster(classId: string): Promise<RosterStudent[]> {
  const [students, members] = await Promise.all([
    db
      .select({ id: users.id, fullName: users.fullName, login: users.login })
      .from(studentProfiles)
      .innerJoin(users, eq(users.id, studentProfiles.userId))
      .where(and(eq(studentProfiles.classId, classId), eq(users.isActive, true)))
      .orderBy(asc(users.fullName)),
    db
      .select({ studentId: classGroupMembers.studentId, id: classGroups.id, name: classGroups.name, division: classGroups.division })
      .from(classGroupMembers)
      .innerJoin(classGroups, eq(classGroups.id, classGroupMembers.groupId))
      .where(eq(classGroupMembers.classId, classId))
      .orderBy(asc(classGroups.position)),
  ]);
  const byStudent = new Map<string, RosterStudent['groups']>();
  for (const m of members) byStudent.set(m.studentId, [...(byStudent.get(m.studentId) ?? []), { id: m.id, name: m.name, division: m.division }]);
  return students.map((s) => ({ ...s, groups: byStudent.get(s.id) ?? [] }));
}

async function lockClass(tx: Tx, classId: string) {
  const [cls] = await tx.select({ id: classes.id, name: classes.name }).from(classes).where(eq(classes.id, classId)).for('update');
  if (!cls) throw notFound('Sinf topilmadi');
  return cls;
}

export async function createGroup(actorId: string, classId: string, rawName: string, rawDivision?: string | null) {
  const name = normalizeGroupName(rawName);
  if (!name) throw badRequest('Guruh nomini kiriting (masalan: 1-guruh)');
  try {
    return await db.transaction(async (tx) => {
      const cls = await lockClass(tx, classId);
      const division = await resolveDivision(tx, classId, rawDivision);
      const [{ n } = { n: 0 }] = await tx.select({ n: count() }).from(classGroups).where(eq(classGroups.classId, classId));
      const [row] = await tx
        .insert(classGroups)
        .values({ classId, name, division, position: n + 1 })
        .returning();
      await audit(tx, actorId, 'group.create', 'class_group', row!.id, { className: cls.name, name, division });
      return row!;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict(`«${name}» bu sinfda allaqachon bor`);
    throw err;
  }
}

export async function renameGroup(actorId: string, groupId: string, rawName: string) {
  const name = normalizeGroupName(rawName);
  if (!name) throw badRequest('Guruh nomini kiriting');
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx.update(classGroups).set({ name }).where(eq(classGroups.id, groupId)).returning();
      if (!row) throw notFound('Guruh topilmadi');
      await audit(tx, actorId, 'group.rename', 'class_group', groupId, { name });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict(`«${name}» bu sinfda allaqachon bor`);
    throw err;
  }
}

/**
 * Moves a group to another division of its class. Refused when a member is already in a group of
 * that division, or when one of its lessons shares a slot with lessons of another division there.
 */
export async function moveGroupToDivision(actorId: string, groupId: string, rawDivision: string) {
  return db.transaction(async (tx) => {
    const group = await tx.query.classGroups.findFirst({ where: eq(classGroups.id, groupId) });
    if (!group) throw notFound('Guruh topilmadi');
    await lockClass(tx, group.classId);
    const division = await resolveDivision(tx, group.classId, rawDivision);
    if (division === group.division) return group;
    const twice = await tx
      .select({ fullName: users.fullName, other: classGroups.name })
      .from(classGroupMembers)
      .innerJoin(classGroups, eq(classGroups.id, classGroupMembers.groupId))
      .innerJoin(users, eq(users.id, classGroupMembers.studentId))
      .where(
        and(
          eq(classGroupMembers.classId, group.classId),
          eq(classGroupMembers.division, division),
          inArray(classGroupMembers.studentId, tx.select({ id: classGroupMembers.studentId }).from(classGroupMembers).where(eq(classGroupMembers.groupId, groupId))),
        ),
      )
      .orderBy(asc(users.fullName));
    if (twice.length) throw conflict(`«${division}» bo‘linishida bu o‘quvchilar boshqa guruhda: ${twice.map((t) => `${t.fullName} (${t.other})`).join(', ')}. Avval ularni bitta guruhda qoldiring.`);
    const own = await tx.select().from(scheduleEntries).where(eq(scheduleEntries.groupId, groupId));
    for (const e of own) {
      const others = (await slotEntries(tx, group.classId, e.weekday, e.lessonNumber)).filter((o) => o.groupId && o.groupId !== groupId && o.division !== division);
      if (others[0])
        throw conflict(
          `${WEEKDAYS_UZ[e.weekday]}, ${e.lessonNumber}-dars: «${group.name}» darsi «${others[0].groupName}» (${others[0].division}) darsi bilan bir vaqtda — «${division}» bo‘linishiga o‘tkazib bo‘lmaydi`,
        );
    }
    const [row] = await tx.update(classGroups).set({ division }).where(eq(classGroups.id, groupId)).returning();
    await audit(tx, actorId, 'group.division', 'class_group', groupId, { name: group.name, from: group.division, to: division });
    return row!;
  });
}

/** Renames a division of a class (all its groups). Merging two divisions is refused. */
export async function renameDivision(actorId: string, classId: string, rawFrom: string, rawTo: string) {
  const to = normalizeDivision(rawTo);
  if (!to) throw badRequest('Bo‘linish nomini kiriting');
  return db.transaction(async (tx) => {
    const cls = await lockClass(tx, classId);
    const divisions = (await tx.selectDistinct({ division: classGroups.division }).from(classGroups).where(eq(classGroups.classId, classId))).map((r) => r.division);
    const from = divisions.find((d) => matchKey(d) === matchKey(normalizeDivision(rawFrom) ?? ''));
    if (!from) throw notFound('Bo‘linish topilmadi');
    const other = divisions.find((d) => d !== from && matchKey(d) === matchKey(to));
    if (other) throw conflict(`«${other}» bo‘linishi bu sinfda allaqachon bor — ikkita bo‘linish birlashtirilmaydi`);
    // The members' division follows through the foreign key (ON UPDATE CASCADE).
    await tx
      .update(classGroups)
      .set({ division: to })
      .where(and(eq(classGroups.classId, classId), eq(classGroups.division, from)));
    await audit(tx, actorId, 'group.division_rename', 'class', classId, { className: cls.name, from, to });
    return { from, to };
  });
}

/** Only an unused group can be deleted (its lessons, homework, grades and attendance are history). */
export async function deleteGroup(actorId: string, groupId: string) {
  await db.transaction(async (tx) => {
    const group = await tx.query.classGroups.findFirst({ where: eq(classGroups.id, groupId) });
    if (!group) throw notFound('Guruh topilmadi');
    const [used] = await tx.select({ n: count() }).from(teachingAssignments).where(eq(teachingAssignments.groupId, groupId));
    if ((used?.n ?? 0) > 0) throw conflict('Bu guruhga fan biriktirilgan (dars, baho, vazifalar bor) — avval biriktiruvni o‘zgartiring. Guruh o‘chirilmadi.');
    await tx.delete(classGroups).where(eq(classGroups.id, groupId));
    await audit(tx, actorId, 'group.delete', 'class_group', groupId, { name: group.name });
  });
}

export type MembershipChange = { added: string[]; moved: { studentId: string; from: string }[]; removed: string[] };

/**
 * Sets the members of a group. Students must be in the group's class. A student who is in another
 * group of the same division is moved only with `move: true` (otherwise 409 lists them) — never
 * silently. Groups of other divisions are not touched.
 */
export async function setGroupMembers(actorId: string, groupId: string, studentIds: string[], opts: { move?: boolean } = {}): Promise<MembershipChange> {
  const wanted = [...new Set(studentIds)];
  return db.transaction(async (tx) => {
    const group = await tx.query.classGroups.findFirst({ where: eq(classGroups.id, groupId) });
    if (!group) throw notFound('Guruh topilmadi');
    await lockClass(tx, group.classId);
    if (wanted.length) {
      const inClass = await tx
        .select({ id: studentProfiles.userId })
        .from(studentProfiles)
        .where(and(eq(studentProfiles.classId, group.classId), inArray(studentProfiles.userId, wanted)));
      if (inClass.length !== wanted.length) throw badRequest('Ro‘yxatda bu sinfga tegishli bo‘lmagan o‘quvchi bor');
    }
    const current = await tx
      .select({ studentId: classGroupMembers.studentId, groupId: classGroupMembers.groupId, groupName: classGroups.name })
      .from(classGroupMembers)
      .innerJoin(classGroups, eq(classGroups.id, classGroupMembers.groupId))
      .where(and(eq(classGroupMembers.classId, group.classId), eq(classGroupMembers.division, group.division)));
    const inThis = new Set(current.filter((c) => c.groupId === groupId).map((c) => c.studentId));
    const elsewhere = new Map(current.filter((c) => c.groupId !== groupId).map((c) => [c.studentId, c.groupName]));
    const moving = wanted.filter((id) => elsewhere.has(id));
    if (moving.length && !opts.move) {
      const names = await tx.select({ id: users.id, fullName: users.fullName }).from(users).where(inArray(users.id, moving));
      throw conflict(`Boshqa guruhda turgan o‘quvchilar: ${names.map((n) => `${n.fullName} (${elsewhere.get(n.id)})`).join(', ')}. Ularni bu guruhga o‘tkazishni tasdiqlang.`, 'group_move_required');
    }
    const removed = [...inThis].filter((id) => !wanted.includes(id));
    if (removed.length) await tx.delete(classGroupMembers).where(and(eq(classGroupMembers.groupId, groupId), inArray(classGroupMembers.studentId, removed)));
    if (moving.length)
      await tx.delete(classGroupMembers).where(and(eq(classGroupMembers.classId, group.classId), eq(classGroupMembers.division, group.division), inArray(classGroupMembers.studentId, moving)));
    const added = wanted.filter((id) => !inThis.has(id));
    if (added.length) await tx.insert(classGroupMembers).values(added.map((studentId) => ({ groupId, studentId, classId: group.classId, division: group.division, addedBy: actorId })));
    const change: MembershipChange = { added: added.filter((id) => !elsewhere.has(id)), moved: moving.map((studentId) => ({ studentId, from: elsewhere.get(studentId)! })), removed };
    if (added.length || removed.length) {
      await audit(tx, actorId, 'group.members', 'class_group', groupId, { name: group.name, added: change.added.length, moved: change.moved.length, removed: removed.length });
    }
    return change;
  });
}

/**
 * Splits a class into N groups of one division by the alphabetical list (a starting point: the
 * director then adjusts it). Refuses a division that already has groups.
 */
export async function splitClass(actorId: string, classId: string, parts: number, rawDivision?: string | null) {
  if (!Number.isInteger(parts) || parts < 2 || parts > 4) throw badRequest('Sinfni 2–4 guruhga bo‘lish mumkin');
  return db.transaction(async (tx) => {
    const cls = await lockClass(tx, classId);
    const division = await resolveDivision(tx, classId, rawDivision);
    const existing = await tx.select({ name: classGroups.name, division: classGroups.division }).from(classGroups).where(eq(classGroups.classId, classId));
    if (existing.some((g) => g.division === division)) throw conflict(`«${division}» bo‘linishida guruhlar allaqachon bor — o‘quvchilarni guruhlar orasida o‘zingiz almashtiring`);
    // «1-guruh»…; when those names are taken by another division: «Texnologiya 1»…
    const taken = new Set(existing.map((g) => matchKey(g.name)));
    const names = Array.from({ length: parts }, (_, i) => `${i + 1}-guruh`);
    const finalNames = names.some((nm) => taken.has(matchKey(nm))) ? names.map((_, i) => `${division} ${i + 1}`) : names;
    if (finalNames.some((nm) => taken.has(matchKey(nm)))) throw conflict('Guruh nomlari band — guruhlarni nomini yozib, o‘zingiz yarating');
    const students = await tx
      .select({ id: users.id })
      .from(studentProfiles)
      .innerJoin(users, eq(users.id, studentProfiles.userId))
      .where(and(eq(studentProfiles.classId, classId), eq(users.isActive, true)))
      .orderBy(asc(users.fullName));
    const groups = await tx
      .insert(classGroups)
      .values(finalNames.map((name, i) => ({ classId, name, division, position: existing.length + i + 1 })))
      .returning();
    const size = Math.ceil(students.length / parts);
    const rows = students.map((s, i) => ({ groupId: groups[Math.min(parts - 1, Math.floor(i / Math.max(1, size)))]!.id, studentId: s.id, classId, division, addedBy: actorId }));
    if (rows.length) await tx.insert(classGroupMembers).values(rows);
    await audit(tx, actorId, 'group.split', 'class', classId, { className: cls.name, division, parts, students: rows.length });
    return (await listGroups(classId, tx)).filter((g) => g.division === division);
  });
}

/** A student left the class (moved to another class): their groups of other classes no longer apply. */
export async function dropStaleMemberships(tx: Tx, studentId: string, classId: string | null) {
  await tx.delete(classGroupMembers).where(classId ? and(eq(classGroupMembers.studentId, studentId), ne(classGroupMembers.classId, classId)) : eq(classGroupMembers.studentId, studentId));
}

// ---------------- Query helpers ----------------

/**
 * SQL condition: the assignment (teachingAssignments row in the query) concerns this student —
 * a whole-class assignment, or one of a group the student is in.
 */
export function assignmentVisibleTo(studentId: string | SQL | AnyPgColumn): SQL {
  return or(
    isNull(teachingAssignments.groupId),
    exists(
      db
        .select({ one: sql`1` })
        .from(classGroupMembers)
        .where(and(eq(classGroupMembers.groupId, teachingAssignments.groupId), sql`${classGroupMembers.studentId} = ${studentId}`)),
    ),
  )!;
}

/** Active students an assignment concerns: the class, or only the group's members. */
export async function assignmentRoster(ta: { classId: string; groupId: string | null }, tx: Tx = db) {
  const q = tx.select({ id: users.id, fullName: users.fullName, login: users.login, isActive: users.isActive }).from(studentProfiles).innerJoin(users, eq(users.id, studentProfiles.userId));
  const base = and(eq(studentProfiles.classId, ta.classId), eq(users.isActive, true));
  const rows = ta.groupId
    ? await q
        .innerJoin(classGroupMembers, and(eq(classGroupMembers.studentId, users.id), eq(classGroupMembers.groupId, ta.groupId), eq(classGroupMembers.classId, ta.classId)))
        .where(base)
        .orderBy(asc(users.fullName))
    : await q.where(base).orderBy(asc(users.fullName));
  return rows;
}

/** «7-A» / «7-A · 1-guruh». */
export const assignmentLabel = (className: string, groupName: string | null | undefined) => (groupName ? `${className} · ${groupName}` : className);

/** Lessons already in a slot of one class (whole class and groups, with their division), for slot rules. */
export async function slotEntries(tx: Tx, classId: string, weekday: number, lessonNumber: number) {
  return tx
    .select({
      id: scheduleEntries.id,
      groupId: scheduleEntries.groupId,
      groupName: classGroups.name,
      division: classGroups.division,
      assignmentId: scheduleEntries.assignmentId,
    })
    .from(scheduleEntries)
    .leftJoin(classGroups, eq(classGroups.id, scheduleEntries.groupId))
    .where(and(eq(scheduleEntries.classId, classId), eq(scheduleEntries.weekday, weekday), eq(scheduleEntries.lessonNumber, lessonNumber)));
}
