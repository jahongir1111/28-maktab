import { asc, eq, sql } from 'drizzle-orm';
import { db, type Tx } from '../db/index.js';
import { classes, studentProfiles, users } from '../db/schema.js';
import { AppError, badRequest, conflict, notFound } from '../lib/errors.js';
import { audit } from './audit.js';
import { createNotifications, dispatchNotifications } from './notifications.js';

/**
 * «Sinf rahbari» — a class's homeroom teacher (`classes.homeroom_teacher_id`). The administrator sets it
 * from the class form («Sinflar») or from the teacher's own card («Foydalanuvchilar» → the teacher →
 * «Sinf rahbari», website and app). Either way the teacher must be an active teacher of this school, the
 * change is audited, and both the new and the previous homeroom teacher are told (website, app, Telegram).
 * A class has at most one homeroom teacher; a teacher may lead more than one class. Taking over a class
 * that already has one is never silent: without `replace` the answer is 409 `homeroom_taken` naming them.
 *
 * Being the homeroom teacher opens the class report (services/reports.ts), the class's parents' meetings
 * (meetings.ts) and the HA / YO‘Q answers about the school's area (school-zone.ts).
 */

export type HomeroomClass = { id: string; name: string; gradeLevel: number; studentCount: number };

/** What becoming (or no longer being) the homeroom teacher opens or closes — in the notice. */
const OPENS = 'Sinf hisoboti, ota-onalar majlisi va «Hududdan chiqishlar» (HA / YO‘Q) endi sizga ochiq.';

/** The teacher card: who the teacher is and the classes they lead. Another school's teacher is not found (RLS). */
export async function teacherHomeroom(teacherId: string): Promise<{ teacher: { id: string; fullName: string; isActive: boolean }; classes: HomeroomClass[] }> {
  const t = await db.query.users.findFirst({ where: eq(users.id, teacherId), columns: { id: true, role: true, fullName: true, isActive: true } });
  if (!t || t.role !== 'teacher') throw notFound('O‘qituvchi topilmadi');
  return { teacher: { id: t.id, fullName: t.fullName, isActive: t.isActive }, classes: await ledClasses(db, teacherId) };
}

async function ledClasses(ex: Tx, teacherId: string): Promise<HomeroomClass[]> {
  return ex
    .select({
      id: classes.id,
      name: classes.name,
      gradeLevel: classes.gradeLevel,
      studentCount: sql<number>`(select count(*)::int from ${studentProfiles} sp where sp.class_id = ${classes.id})`,
    })
    .from(classes)
    .where(eq(classes.homeroomTeacherId, teacherId))
    .orderBy(asc(classes.gradeLevel), asc(classes.name));
}

/**
 * Only an active teacher of this school may become a homeroom teacher (an administrator, a student or a
 * switched-off account may not; another school's account is simply not found under row level security).
 */
export async function assertHomeroomTeacher(ex: Tx, teacherId: string): Promise<{ id: string; fullName: string }> {
  const t = await ex.query.users.findFirst({ where: eq(users.id, teacherId), columns: { id: true, role: true, fullName: true, isActive: true } });
  if (!t) throw notFound('O‘qituvchi topilmadi');
  if (t.role !== 'teacher') throw badRequest('Sinf rahbari o‘qituvchi bo‘lishi kerak');
  if (!t.isActive) throw badRequest(`${t.fullName} hisobi faol emas — avval hisobni faollashtiring`, 'teacher_inactive');
  return { id: t.id, fullName: t.fullName };
}

/**
 * Notices about a change of a class's homeroom teacher, inside the change's transaction — the caller
 * dispatches the returned ids after the commit. Nothing when nothing changed.
 */
export async function homeroomNotices(tx: Tx, cls: { id: string; name: string }, next: string | null, previous: string | null): Promise<string[]> {
  if (next === previous) return [];
  const items: Parameters<typeof createNotifications>[1] = [];
  if (next) {
    items.push({
      userId: next,
      kind: 'homeroom.assigned',
      title: `Siz ${cls.name} sinfining sinf rahbarisiz`,
      body: `Maktab ma’muriyati sizni ${cls.name} sinfiga sinf rahbari etib tayinladi. ${OPENS}`,
      link: '/app/reports',
    });
  }
  if (previous) {
    items.push({
      userId: previous,
      kind: 'homeroom.removed',
      title: `${cls.name} sinfi rahbarligi o‘zgardi`,
      body: next ? `Maktab ma’muriyati ${cls.name} sinfiga boshqa sinf rahbarini tayinladi.` : `Maktab ma’muriyati sizni ${cls.name} sinfi rahbarligidan ozod qildi.`,
      link: '/app',
    });
  }
  return createNotifications(tx, items);
}

export type AssignResult = { changed: boolean; class: { id: string; name: string }; previous: { id: string; fullName: string } | null };

/**
 * Makes the teacher the homeroom teacher of the class. Already theirs: nothing changes (`changed: false`,
 * nobody is told again). The class has another homeroom teacher: 409 `homeroom_taken` (with who it is)
 * unless `replace` — then the previous one is told too.
 */
export async function assignHomeroom(actorId: string, teacherId: string, classId: string, opts: { replace?: boolean } = {}): Promise<AssignResult> {
  let ids: string[] = [];
  const result = await db.transaction(async (tx) => {
    await assertHomeroomTeacher(tx, teacherId);
    // The row is locked: two administrators choosing at the same moment do not both «win».
    const [cls] = await tx.select({ id: classes.id, name: classes.name, homeroomTeacherId: classes.homeroomTeacherId }).from(classes).where(eq(classes.id, classId)).for('update');
    if (!cls) throw notFound('Sinf topilmadi');
    if (cls.homeroomTeacherId === teacherId) return { changed: false, class: { id: cls.id, name: cls.name }, previous: null };
    let previous: AssignResult['previous'] = null;
    if (cls.homeroomTeacherId) {
      const p = await tx.query.users.findFirst({ where: eq(users.id, cls.homeroomTeacherId), columns: { id: true, fullName: true } });
      previous = p ? { id: p.id, fullName: p.fullName } : null;
      if (!opts.replace) {
        throw new AppError(409, 'homeroom_taken', `${cls.name} sinfining sinf rahbari — ${p?.fullName ?? 'boshqa o‘qituvchi'}. Almashtirish uchun tasdiqlang.`, {
          classId: cls.id,
          className: cls.name,
          previousTeacherId: p?.id ?? null,
          previousTeacherName: p?.fullName ?? null,
        });
      }
    }
    await tx.update(classes).set({ homeroomTeacherId: teacherId }).where(eq(classes.id, cls.id));
    await audit(tx, actorId, 'class.homeroom', 'class', cls.id, { className: cls.name, teacherId, previousTeacherId: cls.homeroomTeacherId ?? null });
    ids = await homeroomNotices(tx, cls, teacherId, cls.homeroomTeacherId);
    return { changed: true, class: { id: cls.id, name: cls.name }, previous };
  });
  dispatchNotifications(ids);
  return result;
}

/** The teacher stops being the class's homeroom teacher (409 `not_homeroom` when they are not it). */
export async function unassignHomeroom(actorId: string, teacherId: string, classId: string): Promise<{ class: { id: string; name: string } }> {
  let ids: string[] = [];
  const result = await db.transaction(async (tx) => {
    const [cls] = await tx.select({ id: classes.id, name: classes.name, homeroomTeacherId: classes.homeroomTeacherId }).from(classes).where(eq(classes.id, classId)).for('update');
    if (!cls) throw notFound('Sinf topilmadi');
    if (cls.homeroomTeacherId !== teacherId) throw conflict('Bu o‘qituvchi shu sinfning sinf rahbari emas', 'not_homeroom');
    await tx.update(classes).set({ homeroomTeacherId: null }).where(eq(classes.id, cls.id));
    await audit(tx, actorId, 'class.homeroom', 'class', cls.id, { className: cls.name, teacherId: null, previousTeacherId: teacherId });
    ids = await homeroomNotices(tx, cls, null, teacherId);
    return { class: { id: cls.id, name: cls.name } };
  });
  dispatchNotifications(ids);
  return result;
}
