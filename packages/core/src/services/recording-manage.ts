/**
 * The teacher's tools for a lesson's recordings (the administrator's too): a name instead of the date,
 * «Asosiy material» (open without Premium in standard quality for as long as it is kept) and narrowing it to
 * some of the lesson's classes or groups. Deleting stays in live-recordings.ts. Only those who manage the
 * lesson (its teacher, the administrator) may change a recording — checked here, on the server.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.js';
import { classGroupMembers, liveRecordingAudiences, liveRecordings, parentLinks, studentProfiles, teachingAssignments } from '../db/schema.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import type { Actor } from './access.js';
import { getAssignment } from './academic.js';
import { audit } from './audit.js';
import { getRecording, type Recording } from './live-recordings.js';
import { extraAudiencesOf, lessonForRecording } from './online-lessons.js';

export type AudienceOption = { assignmentId: string; label: string };

/** The classes or groups a lesson recording is narrowed to (empty — the whole lesson's audience). */
export async function recordingAudienceIds(recordingId: string): Promise<string[]> {
  const rows = await db.select({ id: liveRecordingAudiences.assignmentId }).from(liveRecordingAudiences).where(eq(liveRecordingAudiences.recordingId, recordingId));
  return rows.map((r) => r.id);
}

/** May this student (or this parent's child) watch a recording narrowed to these classes or groups? */
export async function inRecordingAudience(actor: Actor, assignmentIds: string[]): Promise<boolean> {
  if (assignmentIds.length === 0) return true;
  const students =
    actor.role === 'student'
      ? [actor.id]
      : actor.role === 'parent'
        ? (await db.select({ id: parentLinks.studentId }).from(parentLinks).where(eq(parentLinks.parentId, actor.id))).map((r) => r.id)
        : [];
  if (students.length === 0) return false;
  const targets = await db.select({ classId: teachingAssignments.classId, groupId: teachingAssignments.groupId }).from(teachingAssignments).where(inArray(teachingAssignments.id, assignmentIds));
  const profiles = await db.select({ id: studentProfiles.userId, classId: studentProfiles.classId }).from(studentProfiles).where(inArray(studentProfiles.userId, students));
  const groups = await db.select({ studentId: classGroupMembers.studentId, groupId: classGroupMembers.groupId }).from(classGroupMembers).where(inArray(classGroupMembers.studentId, students));
  return profiles.some((p) => targets.some((t) => t.classId === p.classId && (t.groupId === null || groups.some((g) => g.studentId === p.id && g.groupId === t.groupId))));
}

async function managed(actor: Actor, recordingId: string): Promise<{ r: Recording; lessonAssignmentIds: string[] }> {
  if (actor.role !== 'teacher' && actor.role !== 'admin') throw forbidden();
  const r = await getRecording(recordingId);
  if (r.kind !== 'lesson') throw badRequest('Bu amal faqat dars yozuvlari uchun');
  const { staff, lesson } = await lessonForRecording(actor, r.refId).catch(() => {
    throw notFound('Yozuv topilmadi');
  });
  if (!staff) throw forbidden('Yozuvni dars o‘qituvchisi yoki ma’muriyat boshqaradi');
  return { r, lessonAssignmentIds: [lesson.assignmentId, ...(await extraAudiencesOf(r.refId))] };
}

const labelOf = (a: NonNullable<Awaited<ReturnType<typeof getAssignment>>>) => `${a.className} — ${a.subjectName}${a.groupName ? ` (${a.groupName})` : ''}`;

/** For the edit form: the lesson's classes or groups and which ones the recording is narrowed to. */
export async function recordingAudience(actor: Actor, recordingId: string): Promise<{ options: AudienceOption[]; selected: string[] }> {
  const { r, lessonAssignmentIds } = await managed(actor, recordingId);
  const options: AudienceOption[] = [];
  for (const id of lessonAssignmentIds) {
    const a = await getAssignment(id);
    if (a) options.push({ assignmentId: id, label: labelOf(a) });
  }
  return { options, selected: await recordingAudienceIds(r.id) };
}

export async function updateRecording(actor: Actor, recordingId: string, input: { title?: string | null; essential?: boolean; assignmentIds?: string[] }) {
  const { r, lessonAssignmentIds } = await managed(actor, recordingId);
  if (r.status === 'deleted') throw notFound('Yozuv topilmadi');
  const set: Partial<typeof liveRecordings.$inferInsert> = {};
  if (input.title !== undefined) {
    const t = (input.title ?? '').trim().replace(/\s+/g, ' ');
    if (t.length > 120) throw badRequest('Nomi 120 belgidan oshmasin');
    set.title = t || null;
  }
  if (input.essential !== undefined) set.essential = input.essential;
  let audience: string[] | null = null;
  if (input.assignmentIds !== undefined) {
    audience = [...new Set(input.assignmentIds)];
    if (audience.some((id) => !lessonAssignmentIds.includes(id))) throw badRequest('Faqat shu dars mo‘ljallangan sinf yoki guruhlardan tanlang');
    // All of them is the same as none: the whole lesson's audience.
    if (audience.length === lessonAssignmentIds.length) audience = [];
  }
  await db.transaction(async (tx) => {
    if (Object.keys(set).length)
      await tx
        .update(liveRecordings)
        .set({ ...set, updatedAt: new Date() })
        .where(eq(liveRecordings.id, r.id));
    if (audience) {
      await tx.delete(liveRecordingAudiences).where(eq(liveRecordingAudiences.recordingId, r.id));
      if (audience.length) await tx.insert(liveRecordingAudiences).values(audience.map((assignmentId) => ({ recordingId: r.id, assignmentId })));
    }
    await audit(tx, actor.id, 'recording.update', 'lesson', r.refId, {
      recordingId: r.id,
      ...(set.title !== undefined ? { title: set.title } : {}),
      ...(set.essential !== undefined ? { essential: set.essential } : {}),
      ...(audience ? { assignmentIds: audience } : {}),
    });
  });
  return getRecording(r.id);
}

/** Lessons' recordings narrowed for this viewer: the ids they may not see (for lists). */
export async function hiddenByAudience(actor: Actor, list: Recording[]): Promise<Set<string>> {
  const hidden = new Set<string>();
  if (actor.role !== 'student' && actor.role !== 'parent') return hidden;
  const lessonOnes = list.filter((r) => r.kind === 'lesson').map((r) => r.id);
  if (lessonOnes.length === 0) return hidden;
  const rows = await db
    .select({ recordingId: liveRecordingAudiences.recordingId, assignmentId: liveRecordingAudiences.assignmentId })
    .from(liveRecordingAudiences)
    .where(and(inArray(liveRecordingAudiences.recordingId, lessonOnes)));
  const byRec = new Map<string, string[]>();
  for (const x of rows) byRec.set(x.recordingId, [...(byRec.get(x.recordingId) ?? []), x.assignmentId]);
  for (const [id, ids] of byRec) if (!(await inRecordingAudience(actor, ids))) hidden.add(id);
  return hidden;
}
