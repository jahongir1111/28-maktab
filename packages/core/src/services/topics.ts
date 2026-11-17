/**
 * Curriculum topics (per subject and grade level) and their PDF materials.
 * Who may see a topic: admins; teachers who teach that subject at that grade; students whose class
 * (of that grade) has the subject; parents of such students. Editing: admins and those teachers.
 */
import { and, asc, count, desc, eq, inArray, max, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { classes, files, homework, parentLinks, studentProfiles, subjects, teachingAssignments, topicMaterials, topics, users } from '../db/schema.js';
import { badRequest, conflict, forbidden, isUniqueViolation, notFound } from '../lib/errors.js';
import { ACCEPT, type UploadInput } from '../lib/storage.js';
import { tidyText } from '../lib/text.js';
import type { Actor } from './access.js';
import { audit } from './audit.js';
import { deleteFileRows, fileColumns, publicFile, removeFromDisk, withStoredFiles } from './filestore.js';
import { createNotifications, dispatchNotifications, type NotificationInput } from './notifications.js';

export type TopicScope = { subjectId: string; gradeLevel: number };

export async function teacherTeachesSubjectAtGrade(teacherId: string, scope: TopicScope): Promise<boolean> {
  const rows = await db
    .select({ id: teachingAssignments.id })
    .from(teachingAssignments)
    .innerJoin(classes, eq(classes.id, teachingAssignments.classId))
    .where(and(eq(teachingAssignments.teacherId, teacherId), eq(teachingAssignments.subjectId, scope.subjectId), eq(classes.gradeLevel, scope.gradeLevel)))
    .limit(1);
  return rows.length > 0;
}

async function studentHasSubjectAtGrade(studentIds: string[], scope: TopicScope): Promise<boolean> {
  if (studentIds.length === 0) return false;
  const rows = await db
    .select({ id: teachingAssignments.id })
    .from(studentProfiles)
    .innerJoin(classes, eq(classes.id, studentProfiles.classId))
    .innerJoin(teachingAssignments, eq(teachingAssignments.classId, classes.id))
    .where(and(inArray(studentProfiles.userId, studentIds), eq(classes.gradeLevel, scope.gradeLevel), eq(teachingAssignments.subjectId, scope.subjectId)))
    .limit(1);
  return rows.length > 0;
}

export async function canViewTopicScope(actor: Actor, scope: TopicScope): Promise<boolean> {
  if (actor.role === 'admin') return true;
  if (actor.role === 'teacher') return teacherTeachesSubjectAtGrade(actor.id, scope);
  if (actor.role === 'student') return studentHasSubjectAtGrade([actor.id], scope);
  const kids = await db.select({ id: parentLinks.studentId }).from(parentLinks).where(eq(parentLinks.parentId, actor.id));
  return studentHasSubjectAtGrade(
    kids.map((k) => k.id),
    scope,
  );
}

export async function canEditTopicScope(actor: Actor, scope: TopicScope): Promise<boolean> {
  if (actor.role === 'admin') return true;
  return actor.role === 'teacher' && teacherTeachesSubjectAtGrade(actor.id, scope);
}

async function assertView(actor: Actor, scope: TopicScope) {
  if (!(await canViewTopicScope(actor, scope))) throw forbidden();
}
async function assertEdit(actor: Actor, scope: TopicScope) {
  if (!(await canEditTopicScope(actor, scope))) throw forbidden('Faqat shu fanni shu sinflarda o‘qitadigan o‘qituvchi o‘zgartira oladi');
}

/** Subject + grade pairs the user can browse, for pickers in the apps and bots. */
export async function topicScopesFor(actor: Actor, opts: { studentId?: string } = {}) {
  const base = db
    .selectDistinct({ subjectId: subjects.id, subjectName: subjects.name, gradeLevel: classes.gradeLevel })
    .from(teachingAssignments)
    .innerJoin(classes, eq(classes.id, teachingAssignments.classId))
    .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId));
  let rows: { subjectId: string; subjectName: string; gradeLevel: number }[];
  if (actor.role === 'admin') rows = await base;
  else if (actor.role === 'teacher') rows = await base.where(eq(teachingAssignments.teacherId, actor.id));
  else {
    const studentId = actor.role === 'student' ? actor.id : opts.studentId;
    if (!studentId) throw badRequest('Farzandni tanlang');
    if (actor.role === 'parent') {
      const link = await db.query.parentLinks.findFirst({ where: and(eq(parentLinks.parentId, actor.id), eq(parentLinks.studentId, studentId)) });
      if (!link) throw forbidden();
    }
    const profile = await db.query.studentProfiles.findFirst({ where: eq(studentProfiles.userId, studentId) });
    if (!profile?.classId) return [];
    rows = await base.where(eq(teachingAssignments.classId, profile.classId));
  }
  return rows.sort((a, b) => a.gradeLevel - b.gradeLevel || a.subjectName.localeCompare(b.subjectName));
}

const topicColumns = {
  id: topics.id,
  subjectId: topics.subjectId,
  subjectName: subjects.name,
  gradeLevel: topics.gradeLevel,
  position: topics.position,
  title: topics.title,
  description: topics.description,
  quarter: topics.quarter,
  hours: topics.hours,
  updatedAt: topics.updatedAt,
};

export async function listTopics(actor: Actor, scope: TopicScope) {
  await assertView(actor, scope);
  return db
    .select({
      ...topicColumns,
      materialsCount: sql<number>`(select count(*)::int from ${topicMaterials} tm where tm.topic_id = ${topics.id})`,
    })
    .from(topics)
    .innerJoin(subjects, eq(subjects.id, topics.subjectId))
    .where(and(eq(topics.subjectId, scope.subjectId), eq(topics.gradeLevel, scope.gradeLevel)))
    .orderBy(asc(topics.position));
}

export async function topicRow(id: string) {
  const [row] = await db.select(topicColumns).from(topics).innerJoin(subjects, eq(subjects.id, topics.subjectId)).where(eq(topics.id, id));
  if (!row) throw notFound('Mavzu topilmadi');
  return row;
}

export async function materialsOf(topicId: string) {
  const rows = await db
    .select({ materialId: topicMaterials.id, title: topicMaterials.title, uploadedBy: users.fullName, ...fileColumns })
    .from(topicMaterials)
    .innerJoin(files, eq(files.id, topicMaterials.fileId))
    .leftJoin(users, eq(users.id, topicMaterials.createdBy))
    .where(eq(topicMaterials.topicId, topicId))
    .orderBy(asc(topicMaterials.createdAt));
  return rows.map((r) => ({ id: r.materialId, title: r.title, uploadedBy: r.uploadedBy, file: publicFile(r) }));
}

/** Topic with its materials and the homework linked to it that the actor may see. */
export async function getTopic(actor: Actor, id: string) {
  const topic = await topicRow(id);
  await assertView(actor, topic);
  const hwConds = [eq(homework.topicId, id)];
  if (actor.role === 'teacher') hwConds.push(eq(teachingAssignments.teacherId, actor.id));
  if (actor.role === 'student' || actor.role === 'parent') {
    const studentIds = actor.role === 'student' ? [actor.id] : (await db.select({ id: parentLinks.studentId }).from(parentLinks).where(eq(parentLinks.parentId, actor.id))).map((r) => r.id);
    const classIds = studentIds.length
      ? (await db.select({ classId: studentProfiles.classId }).from(studentProfiles).where(inArray(studentProfiles.userId, studentIds))).flatMap((r) => (r.classId ? [r.classId] : []))
      : [];
    if (classIds.length === 0) hwConds.push(sql`false`);
    else hwConds.push(inArray(teachingAssignments.classId, classIds));
  }
  const [materials, hw] = await Promise.all([
    materialsOf(id),
    db
      .select({ id: homework.id, title: homework.title, dueDate: homework.dueDate, className: classes.name })
      .from(homework)
      .innerJoin(teachingAssignments, eq(teachingAssignments.id, homework.assignmentId))
      .innerJoin(classes, eq(classes.id, teachingAssignments.classId))
      .where(and(...hwConds))
      .orderBy(desc(homework.dueDate))
      .limit(50),
  ]);
  return { topic, materials, homework: hw, canEdit: await canEditTopicScope(actor, topic) };
}

type TopicInput = { title: string; description?: string; quarter?: number | null; hours?: number | null; position?: number };

export async function createTopic(actor: Actor, scope: TopicScope, input: TopicInput) {
  const subject = await db.query.subjects.findFirst({ where: eq(subjects.id, scope.subjectId) });
  if (!subject) throw notFound('Fan topilmadi');
  await assertEdit(actor, scope);
  try {
    return await db.transaction(async (tx) => {
      let position = input.position;
      if (!position) {
        const [m] = await tx
          .select({ p: max(topics.position) })
          .from(topics)
          .where(and(eq(topics.subjectId, scope.subjectId), eq(topics.gradeLevel, scope.gradeLevel)));
        position = (m?.p ?? 0) + 1;
      }
      const [row] = await tx
        .insert(topics)
        .values({
          subjectId: scope.subjectId,
          gradeLevel: scope.gradeLevel,
          position,
          title: tidyText(input.title),
          description: input.description?.trim() ?? '',
          quarter: input.quarter ?? null,
          hours: input.hours ?? null,
          createdBy: actor.id,
        })
        .returning();
      await audit(tx, actor.id, 'topic.create', 'topic', row!.id, { subjectId: scope.subjectId, gradeLevel: scope.gradeLevel, position });
      return row!;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('Bu tartib raqamidagi mavzu allaqachon bor');
    throw err;
  }
}

export async function updateTopic(actor: Actor, id: string, patch: Partial<TopicInput>) {
  const topic = await topicRow(id);
  await assertEdit(actor, topic);
  const set: Partial<typeof topics.$inferInsert> = { updatedAt: new Date() };
  if (patch.title !== undefined) set.title = tidyText(patch.title);
  if (patch.description !== undefined) set.description = patch.description.trim();
  if (patch.quarter !== undefined) set.quarter = patch.quarter;
  if (patch.hours !== undefined) set.hours = patch.hours;
  if (patch.position !== undefined) set.position = patch.position;
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx.update(topics).set(set).where(eq(topics.id, id)).returning();
      await audit(tx, actor.id, 'topic.update', 'topic', id, { fields: Object.keys(patch) });
      return row!;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('Bu tartib raqamidagi mavzu allaqachon bor');
    throw err;
  }
}

export async function deleteTopic(actor: Actor, id: string) {
  const topic = await topicRow(id);
  await assertEdit(actor, topic);
  const keys = await db.transaction(async (tx) => {
    const mats = await tx.select({ fileId: topicMaterials.fileId }).from(topicMaterials).where(eq(topicMaterials.topicId, id));
    await tx.delete(topics).where(eq(topics.id, id));
    const keys = await deleteFileRows(
      tx,
      mats.map((m) => m.fileId),
    );
    await audit(tx, actor.id, 'topic.delete', 'topic', id, { title: topic.title, materials: mats.length });
    return keys;
  });
  await removeFromDisk(keys);
}

/** Students (active) of every class of the topic's grade that has the topic's subject. */
async function topicAudience(scope: TopicScope): Promise<string[]> {
  const rows = await db
    .selectDistinct({ id: users.id })
    .from(teachingAssignments)
    .innerJoin(classes, eq(classes.id, teachingAssignments.classId))
    .innerJoin(studentProfiles, eq(studentProfiles.classId, classes.id))
    .innerJoin(users, eq(users.id, studentProfiles.userId))
    .where(and(eq(teachingAssignments.subjectId, scope.subjectId), eq(classes.gradeLevel, scope.gradeLevel), eq(users.isActive, true)));
  return rows.map((r) => r.id);
}

export async function addMaterial(actor: Actor, topicId: string, upload: UploadInput, title?: string) {
  const topic = await topicRow(topicId);
  await assertEdit(actor, topic);
  const [existing] = await db.select({ n: count() }).from(topicMaterials).where(eq(topicMaterials.topicId, topicId));
  if ((existing?.n ?? 0) >= 20) throw badRequest('Bitta mavzuga ko‘pi bilan 20 ta material biriktiriladi');
  const audience = await topicAudience(topic);
  const { material, ids } = await withStoredFiles(actor.id, 'material', [upload], ACCEPT.pdf, async (tx, [file]) => {
    const name = tidyText(title?.trim() || file!.originalName.replace(/\.pdf$/i, '')).slice(0, 160);
    const [material] = await tx.insert(topicMaterials).values({ topicId, fileId: file!.id, title: name, createdBy: actor.id }).returning();
    const items: NotificationInput[] = audience.map((uid) => ({
      userId: uid,
      kind: 'material.new',
      title: 'Yangi dars materiali',
      body: `${topic.subjectName}: «${topic.title}» — ${name}`,
      dedupeKey: `mat:${material!.id}:${uid}`,
    }));
    const ids = await createNotifications(tx, items);
    await audit(tx, actor.id, 'material.create', 'topic', topicId, { materialId: material!.id, size: file!.sizeBytes });
    return { material: { ...material!, file: publicFile(file!) }, ids };
  });
  dispatchNotifications(ids);
  return material;
}

export async function deleteMaterial(actor: Actor, materialId: string) {
  const m = await db.query.topicMaterials.findFirst({ where: eq(topicMaterials.id, materialId) });
  if (!m) throw notFound('Material topilmadi');
  const topic = await topicRow(m.topicId);
  await assertEdit(actor, topic);
  const keys = await db.transaction(async (tx) => {
    const keys = await deleteFileRows(tx, [m.fileId]); // cascades to topic_materials
    await audit(tx, actor.id, 'material.delete', 'topic', m.topicId, { materialId, title: m.title });
    return keys;
  });
  await removeFromDisk(keys);
}

/** Topics a homework may be linked to: same subject and grade as the teaching assignment. */
export async function assertTopicFitsAssignment(topicId: string, assignment: { subjectId: string; classId: string }) {
  const topic = await db.query.topics.findFirst({ where: eq(topics.id, topicId) });
  if (!topic) throw notFound('Mavzu topilmadi');
  const cls = await db.query.classes.findFirst({ where: eq(classes.id, assignment.classId) });
  if (topic.subjectId !== assignment.subjectId || topic.gradeLevel !== cls?.gradeLevel) throw badRequest('Mavzu bu sinf va fanga tegishli emas');
  return topic;
}
