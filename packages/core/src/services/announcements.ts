import { and, desc, eq, inArray, or, type SQL } from 'drizzle-orm';
import { db } from '../db/index.js';
import { announcements, classes, parentLinks, studentProfiles, users, type Audience, type Role } from '../db/schema.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { teacherTeachesClass, type Actor } from './access.js';
import { audit } from './audit.js';
import { createNotifications, dispatchNotifications, type NotificationInput } from './notifications.js';
import { classAudience } from './records.js';

export async function createAnnouncement(actor: Actor, input: { title: string; body: string; audience: Audience; classId?: string | null; isPublic?: boolean }) {
  if (actor.role !== 'admin' && actor.role !== 'teacher') throw forbidden();
  if (input.isPublic && actor.role !== 'admin') throw forbidden('Saytga faqat ma’muriyat e’lon chiqara oladi');
  if (input.isPublic && input.audience === 'class') throw badRequest('Bitta sinf uchun e’lon saytga chiqarilmaydi');
  if (input.audience === 'class') {
    if (!input.classId) throw badRequest('Sinf tanlang');
    const cls = await db.query.classes.findFirst({ where: eq(classes.id, input.classId) });
    if (!cls) throw notFound('Sinf topilmadi');
    if (actor.role === 'teacher' && !(await teacherTeachesClass(actor.id, input.classId))) throw forbidden('Faqat o‘zingiz dars beradigan sinflarga e’lon yubora olasiz');
  } else if (actor.role === 'teacher') {
    throw forbidden('O‘qituvchi faqat sinf uchun e’lon yubora oladi');
  }

  // Resolve recipients from the database.
  let recipients: string[] = [];
  if (input.audience === 'class' && input.classId) {
    const { studentIds, parents } = await classAudience(input.classId);
    recipients = [...studentIds, ...[...parents.values()].flat()];
  } else {
    const roles: Role[] = input.audience === 'all' ? ['teacher', 'student', 'parent'] : input.audience === 'students' ? ['student'] : input.audience === 'parents' ? ['parent'] : ['teacher'];
    const rows = await db
      .select({ id: users.id })
      .from(users)
      .where(and(inArray(users.role, roles), eq(users.isActive, true)));
    recipients = rows.map((r) => r.id);
  }
  recipients = [...new Set(recipients)].filter((id) => id !== actor.id);

  const { row, ids } = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(announcements)
      .values({
        authorId: actor.id,
        title: input.title.trim(),
        body: input.body.trim(),
        audience: input.audience,
        classId: input.audience === 'class' ? input.classId! : null,
        isPublic: input.isPublic ?? false,
      })
      .returning();
    const items: NotificationInput[] = recipients.map((uid) => ({
      userId: uid,
      kind: 'announcement',
      title: `E’lon: ${row!.title}`,
      body: row!.body,
      dedupeKey: `ann:${row!.id}:${uid}`,
    }));
    const ids = await createNotifications(tx, items);
    await audit(tx, actor.id, 'announcement.create', 'announcement', row!.id, { audience: input.audience, recipients: recipients.length, isPublic: input.isPublic ?? false });
    return { row: row!, ids };
  });
  dispatchNotifications(ids);
  return { announcement: row, recipients: recipients.length };
}

/** Announcements visible to the actor. */
export async function listAnnouncements(actor: Actor, limit = 50) {
  const conds: SQL[] = [];
  if (actor.role === 'admin') {
    // admins see everything
  } else {
    const audienceForRole: Record<Exclude<Role, 'admin'>, Audience> = { teacher: 'teachers', student: 'students', parent: 'parents' };
    const base = or(eq(announcements.audience, 'all'), eq(announcements.audience, audienceForRole[actor.role]), eq(announcements.authorId, actor.id), eq(announcements.isPublic, true));
    let classIds: string[] = [];
    if (actor.role === 'student') {
      const p = await db.query.studentProfiles.findFirst({ where: eq(studentProfiles.userId, actor.id) });
      if (p?.classId) classIds = [p.classId];
    } else if (actor.role === 'parent') {
      const rows = await db
        .select({ classId: studentProfiles.classId })
        .from(parentLinks)
        .innerJoin(studentProfiles, eq(studentProfiles.userId, parentLinks.studentId))
        .where(eq(parentLinks.parentId, actor.id));
      classIds = rows.map((r) => r.classId).filter((c): c is string => Boolean(c));
    }
    const cond = classIds.length ? or(base, and(eq(announcements.audience, 'class'), inArray(announcements.classId, classIds))) : base;
    if (cond) conds.push(cond);
  }
  return db
    .select({
      id: announcements.id,
      title: announcements.title,
      body: announcements.body,
      audience: announcements.audience,
      isPublic: announcements.isPublic,
      classId: announcements.classId,
      className: classes.name,
      authorName: users.fullName,
      createdAt: announcements.createdAt,
    })
    .from(announcements)
    .leftJoin(users, eq(users.id, announcements.authorId))
    .leftJoin(classes, eq(classes.id, announcements.classId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(announcements.createdAt))
    .limit(limit);
}
