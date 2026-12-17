/**
 * Authorization helpers. Every function answers "may this actor touch that record?"
 * using the database as the source of truth — never client-supplied claims.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { LanguageCode } from '../lib/languages.js';
import { db } from '../db/index.js';
import { parentLinks, studentProfiles, teachingAssignments, users, type Role, type UserRole } from '../db/schema.js';
import { forbidden, notFound } from '../lib/errors.js';

/** Someone acting inside the school (the platform owner never is). */
export type Actor = {
  id: string;
  role: Role;
  /** The sign-in session (web/app requests): the chat's private folder is open on one device only. */
  sessionId?: string | null;
  /** The device of the request (browser, address) — recorded for the private folder's security events only. */
  ua?: string | null;
  ip?: string | null;
};

/** A signed-in user as the web API sees it (set by the server's session middleware). */
export type SessionUser = {
  id: string;
  role: UserRole;
  login: string;
  fullName: string;
  mustChangePassword: boolean;
  /** Verified by an SMS code (services/verification.ts). */
  verified: boolean;
  /** The user's school (docs/MULTI_SCHOOL.md); null for the platform owner. */
  schoolId: string | null;
  /** The school's own name and logo (its administration sets them; services/branding.ts); null for the owner. */
  schoolName: string | null;
  schoolLogoUrl: string | null;
  /** The school's cabinet colour (branding.ts SCHOOL_COLORS) or null — the standard. */
  schoolColor?: string | null;
  /** The interface language in use (lib/languages.ts) and the ones the school offers to choose from. */
  language: LanguageCode;
  languages: LanguageCode[];
};

/** A signed-in school user (admin, teacher, student, parent) — what school routes work with. */
export type SchoolUser = SessionUser & { role: Role };

/** Returns the teaching assignment if the actor may manage it (owner teacher, or admin). */
export async function assertAssignmentAccess(actor: Actor, assignmentId: string) {
  const ta = await db.query.teachingAssignments.findFirst({ where: eq(teachingAssignments.id, assignmentId) });
  if (!ta) throw notFound('Dars biriktiruvi topilmadi');
  if (actor.role === 'admin') return ta;
  if (actor.role === 'teacher' && ta.teacherId === actor.id) return ta;
  throw forbidden();
}

/** True if the teacher has at least one assignment in the class. */
export async function teacherTeachesClass(teacherId: string, classId: string): Promise<boolean> {
  const row = await db.query.teachingAssignments.findFirst({
    where: and(eq(teachingAssignments.teacherId, teacherId), eq(teachingAssignments.classId, classId)),
    columns: { id: true },
  });
  return Boolean(row);
}

/** Resolve the student whose records the actor wants to read, enforcing ownership/links. */
export async function assertCanViewStudent(actor: Actor, studentId: string): Promise<{ classId: string | null }> {
  const student = await db
    .select({ id: users.id, role: users.role, classId: studentProfiles.classId })
    .from(users)
    .leftJoin(studentProfiles, eq(studentProfiles.userId, users.id))
    .where(eq(users.id, studentId))
    .limit(1);
  const s = student[0];
  if (!s || s.role !== 'student') throw notFound('O‘quvchi topilmadi');

  if (actor.role === 'admin') return { classId: s.classId };
  if (actor.role === 'student' && actor.id === studentId) return { classId: s.classId };
  if (actor.role === 'parent') {
    const link = await db.query.parentLinks.findFirst({
      where: and(eq(parentLinks.parentId, actor.id), eq(parentLinks.studentId, studentId)),
    });
    if (link) return { classId: s.classId };
  }
  if (actor.role === 'teacher' && s.classId && (await teacherTeachesClass(actor.id, s.classId))) {
    return { classId: s.classId };
  }
  throw forbidden();
}

export async function studentClassId(studentId: string): Promise<string | null> {
  const p = await db.query.studentProfiles.findFirst({ where: eq(studentProfiles.userId, studentId) });
  return p?.classId ?? null;
}

export async function parentIdsOf(studentIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (studentIds.length === 0) return map;
  const rows = await db.query.parentLinks.findMany({ where: inArray(parentLinks.studentId, studentIds) });
  for (const r of rows) {
    map.set(r.studentId, [...(map.get(r.studentId) ?? []), r.parentId]);
  }
  return map;
}
