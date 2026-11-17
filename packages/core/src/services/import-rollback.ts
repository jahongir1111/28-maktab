/**
 * Rolling back a committed import («Importni orqaga qaytarish»).
 *
 * The commit stored an undo journal: what it created and the values it replaced. Rolling back
 * removes or restores only what is still exactly as the import left it — anything changed or used
 * since (a student with grades, a timetable edited by hand, a group that got lessons) is kept and
 * listed with the reason. History (grades, attendance, homework, submissions, certificates,
 * payments) is never deleted.
 *
 * The preview runs the very same code in a transaction that is then rolled back, so what the
 * director confirms is exactly what will happen.
 */
import { and, count, eq, inArray, ne, sql } from 'drizzle-orm';
import { db, type Tx } from '../db/index.js';
import {
  announcements,
  attendance,
  classes,
  classGroupMembers,
  classGroups,
  grades,
  homework,
  importJobs,
  lessonTimes,
  parentLinks,
  scheduleEntries,
  studentProfiles,
  subjects,
  teachingAssignments,
  topicMaterials,
  topics,
  users,
} from '../db/schema.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import type { UndoJournal } from '../import/plan.js';
import type { Actor } from './access.js';
import { accountInUse } from './account-usage.js';
import { audit } from './audit.js';
import { createNotifications, dispatchNotifications } from './notifications.js';
import { classAudience } from './records.js';

export type RollbackReport = {
  /** What is removed (rows the import created and nothing uses). */
  removed: { students: number; teachers: number; parents: number; classes: number; subjects: number; groups: number; assignments: number; links: number; topics: number; lessons: number };
  /** What gets its previous value back. */
  restored: { users: number; memberships: number; topics: number; lessonTimes: number; classShifts: number; lessons: number; timetables: string[] };
  /** What stays as it is, and why. */
  kept: { what: string; reason: string }[];
};

class DryRun extends Error {
  constructor(readonly report: RollbackReport) {
    super('dry run');
  }
}

const sameText = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);

async function exists(q: Promise<{ n: number }[]>) {
  const [r] = await q;
  return (r?.n ?? 0) > 0;
}

/** Undo one committed import inside `tx`. */
async function undoImport(tx: Tx, undo: UndoJournal): Promise<{ report: RollbackReport; timetableClassIds: string[] }> {
  const report: RollbackReport = {
    removed: { students: 0, teachers: 0, parents: 0, classes: 0, subjects: 0, groups: 0, assignments: 0, links: 0, topics: 0, lessons: 0 },
    restored: { users: 0, memberships: 0, topics: 0, lessonTimes: 0, classShifts: 0, lessons: 0, timetables: [] },
    kept: [],
  };
  const keep = (what: string, reason: string) => report.kept.push({ what, reason });
  const className = async (id: string) => (await tx.query.classes.findFirst({ where: eq(classes.id, id), columns: { name: true } }))?.name ?? 'sinf';
  const userName = async (id: string) => (await tx.query.users.findFirst({ where: eq(users.id, id), columns: { fullName: true } }))?.fullName ?? 'foydalanuvchi';
  const timetableClassIds: string[] = [];
  // Students and parents the import created that something uses now: they stay — with their groups
  // and links. (Teachers are judged at the end, after the import's own unused assignments are gone.)
  const keptUsers = new Map<string, string>();
  for (const u of undo.users) {
    if (u.role === 'teacher') continue;
    const reason = await accountInUse(tx, u.id, u.role);
    if (reason) keptUsers.set(u.id, reason);
  }
  const createdUsers = new Set(undo.users.map((u) => u.id));

  // 1. Timetables the import replaced: back to the lessons before it — only if nobody edited them since.
  for (const classId of undo.schedule.classIds) {
    const now = await tx.select({ id: scheduleEntries.id }).from(scheduleEntries).where(eq(scheduleEntries.classId, classId));
    const mine = new Set(undo.schedule.inserted.filter((e) => e.classId === classId).map((e) => e.id));
    const name = await className(classId);
    if (now.length !== mine.size || now.some((e) => !mine.has(e.id))) {
      keep(`${name} dars jadvali`, 'importdan keyin qo‘lda o‘zgartirilgan');
      continue;
    }
    if (now.length) await tx.delete(scheduleEntries).where(eq(scheduleEntries.classId, classId));
    report.removed.lessons += now.length;
    const before = undo.schedule.before.filter((e) => e.classId === classId);
    const alive = before.length
      ? new Set(
          (
            await tx
              .select({ id: teachingAssignments.id })
              .from(teachingAssignments)
              .where(
                inArray(
                  teachingAssignments.id,
                  before.map((e) => e.assignmentId),
                ),
              )
          ).map((a) => a.id),
        )
      : new Set<string>();
    const groupsAlive = new Set((await tx.select({ id: classGroups.id }).from(classGroups).where(eq(classGroups.classId, classId))).map((g) => g.id));
    const back = before.filter((e) => alive.has(e.assignmentId) && (!e.groupId || groupsAlive.has(e.groupId)));
    if (back.length) await tx.insert(scheduleEntries).values(back);
    if (back.length < before.length) keep(`${name}: ${before.length - back.length} ta eski dars`, 'fani yoki guruhi endi yo‘q — qaytarilmadi');
    report.restored.lessons += back.length;
    report.restored.timetables.push(name);
    timetableClassIds.push(classId);
  }

  // 2. Topics: new ones go unless they got materials or homework; changed ones get their old text back.
  for (const id of undo.topics) {
    const t = await tx.query.topics.findFirst({ where: eq(topics.id, id) });
    if (!t) continue;
    if (
      (await exists(tx.select({ n: count() }).from(topicMaterials).where(eq(topicMaterials.topicId, id)))) ||
      (await exists(tx.select({ n: count() }).from(homework).where(eq(homework.topicId, id))))
    ) {
      keep(`«${t.title}» mavzusi`, 'materiallari yoki vazifalari bor');
      continue;
    }
    await tx.delete(topics).where(eq(topics.id, id));
    report.removed.topics++;
  }
  for (const p of undo.topicPatches) {
    const t = await tx.query.topics.findFirst({ where: eq(topics.id, p.id) });
    if (!t) continue;
    if (!(sameText(t.title, p.after.title) && sameText(t.quarter, p.after.quarter) && sameText(t.hours, p.after.hours) && sameText(t.description, p.after.description))) {
      keep(`«${t.title}» mavzusi`, 'importdan keyin o‘zgartirilgan');
      continue;
    }
    await tx
      .update(topics)
      .set({ ...p.before, updatedAt: new Date() })
      .where(eq(topics.id, p.id));
    report.restored.topics++;
  }

  // 3. Bell times.
  for (const l of undo.lessonTimes) {
    const [cur] = await tx
      .select()
      .from(lessonTimes)
      .where(and(eq(lessonTimes.shift, l.shift), eq(lessonTimes.lessonNumber, l.lessonNumber)));
    if (!cur || cur.startsAt.slice(0, 5) !== l.after.startsAt.slice(0, 5) || cur.endsAt.slice(0, 5) !== l.after.endsAt.slice(0, 5)) {
      keep(`${l.shift}-smena ${l.lessonNumber}-dars vaqti`, 'importdan keyin o‘zgartirilgan');
      continue;
    }
    if (l.before)
      await tx
        .update(lessonTimes)
        .set({ startsAt: l.before.startsAt, endsAt: l.before.endsAt, updatedAt: new Date() })
        .where(and(eq(lessonTimes.shift, l.shift), eq(lessonTimes.lessonNumber, l.lessonNumber)));
    else await tx.delete(lessonTimes).where(and(eq(lessonTimes.shift, l.shift), eq(lessonTimes.lessonNumber, l.lessonNumber)));
    report.restored.lessonTimes++;
  }

  // 4. Group memberships the file changed for students that existed before it (a created student's
  //    memberships stay with the student, or go with the account).
  for (const m of undo.memberships) {
    if (createdUsers.has(m.studentId)) continue;
    const [cur] = await tx
      .select({ groupId: classGroupMembers.groupId })
      .from(classGroupMembers)
      .where(and(eq(classGroupMembers.studentId, m.studentId), eq(classGroupMembers.classId, m.classId), eq(classGroupMembers.division, m.division)));
    if (cur?.groupId !== m.after) {
      if (cur || m.before) keep(`${await userName(m.studentId)} guruhi`, 'importdan keyin o‘zgartirilgan');
      continue;
    }
    await tx.delete(classGroupMembers).where(and(eq(classGroupMembers.studentId, m.studentId), eq(classGroupMembers.groupId, m.after)));
    const back = m.before ? await tx.query.classGroups.findFirst({ where: eq(classGroups.id, m.before) }) : null;
    if (back) await tx.insert(classGroupMembers).values({ groupId: back.id, studentId: m.studentId, classId: back.classId, division: back.division });
    report.restored.memberships++;
  }

  // 5. Users the file updated (phone, class): back to the old values if still as the import left them.
  for (const p of undo.userPatches) {
    const [u] = await tx.select({ phone: users.phone, classId: studentProfiles.classId }).from(users).leftJoin(studentProfiles, eq(studentProfiles.userId, users.id)).where(eq(users.id, p.id));
    if (!u) continue;
    let changed = false;
    if (p.phone) {
      if (u.phone === p.phone.after) {
        await tx
          .update(users)
          .set({ phone: p.phone.before, verifiedPhone: p.phone.verifiedPhone, phoneVerifiedAt: p.phone.phoneVerifiedAt ? new Date(p.phone.phoneVerifiedAt) : null, updatedAt: new Date() })
          .where(eq(users.id, p.id));
        changed = true;
      } else keep(`${await userName(p.id)} telefoni`, 'importdan keyin o‘zgartirilgan');
    }
    if (p.classId) {
      if (u.classId === p.classId.after) {
        await tx.update(studentProfiles).set({ classId: p.classId.before }).where(eq(studentProfiles.userId, p.id));
        // Groups belong to a class: the import's class's groups go, the old class's come back.
        await tx
          .delete(classGroupMembers)
          .where(p.classId.before ? and(eq(classGroupMembers.studentId, p.id), ne(classGroupMembers.classId, p.classId.before)) : eq(classGroupMembers.studentId, p.id));
        for (const d of p.droppedMemberships ?? []) {
          const g = await tx.query.classGroups.findFirst({ where: eq(classGroups.id, d.groupId) });
          if (g && g.classId === p.classId.before) await tx.insert(classGroupMembers).values({ groupId: g.id, studentId: p.id, classId: g.classId, division: g.division }).onConflictDoNothing();
        }
        changed = true;
      } else keep(`${await userName(p.id)} sinfi`, 'importdan keyin o‘zgartirilgan');
    }
    if (changed) report.restored.users++;
  }

  // 6. Parent links the file made — kept while the parent uses the account.
  for (const l of undo.links) {
    if (createdUsers.has(l.parentId) ? keptUsers.has(l.parentId) : await accountInUse(tx, l.parentId, 'parent')) {
      if (!keptUsers.has(l.studentId) || !createdUsers.has(l.parentId)) keep(`${await userName(l.parentId)} — ${await userName(l.studentId)} bog‘lanishi`, 'ota-ona hisobidan foydalanmoqda');
      continue;
    }
    const res = await tx
      .delete(parentLinks)
      .where(and(eq(parentLinks.parentId, l.parentId), eq(parentLinks.studentId, l.studentId), eq(parentLinks.via, 'import')))
      .returning({ p: parentLinks.parentId });
    report.removed.links += res.length;
  }

  // 7. Assignments the file created: only those without lessons, homework, grades or attendance.
  for (const id of undo.assignments) {
    const ta = await tx.query.teachingAssignments.findFirst({ where: eq(teachingAssignments.id, id) });
    if (!ta) continue;
    const used =
      (await exists(tx.select({ n: count() }).from(scheduleEntries).where(eq(scheduleEntries.assignmentId, id)))) ||
      (await exists(tx.select({ n: count() }).from(homework).where(eq(homework.assignmentId, id)))) ||
      (await exists(tx.select({ n: count() }).from(grades).where(eq(grades.assignmentId, id)))) ||
      (await exists(tx.select({ n: count() }).from(attendance).where(eq(attendance.assignmentId, id))));
    if (used) {
      const subject = await tx.query.subjects.findFirst({ where: eq(subjects.id, ta.subjectId), columns: { name: true } });
      keep(`${await className(ta.classId)} · ${subject?.name ?? 'fan'} biriktiruvi`, 'darslari, vazifalari yoki baholari bor');
      continue;
    }
    await tx.delete(teachingAssignments).where(eq(teachingAssignments.id, id));
    report.removed.assignments++;
  }

  // 8. Accounts the file created: only those nobody has used.
  for (const u of undo.users) {
    const reason = keptUsers.get(u.id) ?? (u.role === 'teacher' ? await accountInUse(tx, u.id, u.role) : null);
    if (reason) {
      keep(await userName(u.id), reason);
      continue;
    }
    const res = await tx.delete(users).where(eq(users.id, u.id)).returning({ id: users.id });
    if (res.length) report.removed[u.role === 'student' ? 'students' : u.role === 'teacher' ? 'teachers' : 'parents']++;
  }

  // 9. Groups, classes and subjects the file created — only when empty and unused.
  for (const id of undo.groups) {
    const g = await tx.query.classGroups.findFirst({ where: eq(classGroups.id, id) });
    if (!g) continue;
    if (
      (await exists(tx.select({ n: count() }).from(teachingAssignments).where(eq(teachingAssignments.groupId, id)))) ||
      (await exists(tx.select({ n: count() }).from(classGroupMembers).where(eq(classGroupMembers.groupId, id))))
    ) {
      keep(`«${g.name}» guruhi`, 'a’zolari yoki fanlari bor');
      continue;
    }
    await tx.delete(classGroups).where(eq(classGroups.id, id));
    report.removed.groups++;
  }
  for (const id of undo.classes) {
    const c = await tx.query.classes.findFirst({ where: eq(classes.id, id) });
    if (!c) continue;
    const used =
      (await exists(tx.select({ n: count() }).from(studentProfiles).where(eq(studentProfiles.classId, id)))) ||
      (await exists(tx.select({ n: count() }).from(teachingAssignments).where(eq(teachingAssignments.classId, id)))) ||
      (await exists(tx.select({ n: count() }).from(classGroups).where(eq(classGroups.classId, id)))) ||
      (await exists(tx.select({ n: count() }).from(announcements).where(eq(announcements.classId, id))));
    if (used) {
      keep(`${c.name} sinfi`, 'o‘quvchilari, fanlari yoki e’lonlari bor');
      continue;
    }
    await tx.delete(classes).where(eq(classes.id, id));
    report.removed.classes++;
  }
  for (const c of undo.classShifts) {
    const cur = await tx.query.classes.findFirst({ where: eq(classes.id, c.id), columns: { shift: true, name: true } });
    if (!cur) continue;
    if (cur.shift !== c.after) {
      keep(`${cur.name} smenasi`, 'importdan keyin o‘zgartirilgan');
      continue;
    }
    await tx.update(classes).set({ shift: c.before }).where(eq(classes.id, c.id));
    report.restored.classShifts++;
  }
  for (const id of undo.subjects) {
    const s = await tx.query.subjects.findFirst({ where: eq(subjects.id, id) });
    if (!s) continue;
    if (
      (await exists(tx.select({ n: count() }).from(teachingAssignments).where(eq(teachingAssignments.subjectId, id)))) ||
      (await exists(tx.select({ n: count() }).from(topics).where(eq(topics.subjectId, id))))
    ) {
      keep(`«${s.name}» fani`, 'biriktiruvlari yoki mavzulari bor');
      continue;
    }
    await tx.delete(subjects).where(eq(subjects.id, id));
    report.removed.subjects++;
  }
  return { report, timetableClassIds };
}

async function loadJob(tx: Tx, actor: Actor, id: string) {
  if (actor.role !== 'admin') throw forbidden();
  // One import operation at a time (the same lock as commits).
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('m28-import'))`);
  const [job] = await tx.select().from(importJobs).where(eq(importJobs.id, id)).for('update');
  if (!job) throw notFound('Import topilmadi');
  if (job.status === 'rolled_back') throw conflict('Bu import allaqachon orqaga qaytarilgan');
  if (job.status !== 'committed') throw conflict('Faqat saqlangan importni orqaga qaytarish mumkin');
  if (!job.undo) throw conflict('Bu import avvalgi versiyada saqlangan — uni avtomatik orqaga qaytarib bo‘lmaydi');
  return job;
}

/** What rolling back would do — nothing is changed. */
export async function previewRollback(actor: Actor, id: string): Promise<RollbackReport> {
  try {
    await db.transaction(async (tx) => {
      const job = await loadJob(tx, actor, id);
      const { report } = await undoImport(tx, job.undo as unknown as UndoJournal);
      throw new DryRun(report);
    });
  } catch (err) {
    if (err instanceof DryRun) return err.report;
    throw err;
  }
  throw new Error('unreachable');
}

/** Rolls the import back (one transaction), records it, and tells families whose timetable changed. */
export async function rollbackImport(actor: Actor, id: string): Promise<RollbackReport> {
  const { report, notifyIds } = await db.transaction(async (tx) => {
    const job = await loadJob(tx, actor, id);
    const { report, timetableClassIds } = await undoImport(tx, job.undo as unknown as UndoJournal);
    let notifyIds: string[] = [];
    if (timetableClassIds.length) {
      const recipients = new Set<string>();
      for (const classId of timetableClassIds) {
        const { studentIds, parents } = await classAudience(classId);
        for (const s of studentIds) recipients.add(s);
        for (const p of [...parents.values()].flat()) recipients.add(p);
      }
      notifyIds = await createNotifications(
        tx,
        [...recipients].map((uid) => ({
          userId: uid,
          kind: 'schedule',
          title: 'Dars jadvali qaytarildi',
          body: 'Maktab oxirgi jadval importini bekor qildi — avvalgi jadval qaytdi. Jadvalni ko‘rib chiqing.',
          dedupeKey: `tt-rollback:${id}:${uid}`,
        })),
      );
    }
    await tx
      .update(importJobs)
      .set({
        status: 'rolled_back',
        rolledBackAt: new Date(),
        rolledBackBy: actor.id,
        undo: null,
        result: sql`coalesce(${importJobs.result}, '{}'::jsonb) || ${JSON.stringify({ rollback: report })}::jsonb`,
        updatedAt: new Date(),
      })
      .where(eq(importJobs.id, id));
    await audit(tx, actor.id, 'import.rollback', 'import', id, {
      kind: job.kind,
      removed: report.removed,
      restored: { ...report.restored, timetables: report.restored.timetables.length },
      kept: report.kept.length,
    });
    return { report, notifyIds };
  });
  dispatchNotifications(notifyIds);
  return report;
}

/** Imports that can still be rolled back (for the history list). */
export const rollbackAvailable = (job: { status: string; undo: unknown }) => job.status === 'committed' && Boolean(job.undo);
