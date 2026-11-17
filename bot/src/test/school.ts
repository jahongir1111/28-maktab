/**
 * TEST-ONLY school data for the bot tests, created through the same core services the website
 * uses (the website itself is tested in server/; both apps together in e2e/).
 */
import { markVerified, PASSWORD } from '@m28/core/testing/db.js';
import type { Role } from '@m28/core/db/schema.js';
import * as academic from '@m28/core/services/academic.js';
import { issueParentCode, issueTelegramCode, redeemParentCodeThrottled } from '@m28/core/services/linking.js';
import { createUser } from '@m28/core/services/users.js';

/** A TEST user with a known password (no forced password change). */
export async function account(role: Role, login: string, extra: { classId?: string; fullName?: string } = {}) {
  const { user } = await createUser(null, { role, login, fullName: extra.fullName ?? `Test ${role} ${login}`, password: PASSWORD, classId: extra.classId });
  return { user };
}
export type Account = Awaited<ReturnType<typeof account>>;

/** One-time Telegram link code, as the website's profile page issues it. */
export async function linkCode(who: Account): Promise<string> {
  return (await issueTelegramCode(who.user.id, who.user.role)).code;
}

/** Admin, class 7-A (grade 7) with a maths teacher, a student with a linked parent, and outsiders. */
export async function school() {
  const admin = await account('admin', 'admin1', { fullName: 'Rahimova Dilnoza' });
  const cls = await academic.createClass(admin.user.id, { name: '7-A', gradeLevel: 7, room: '204' });
  const other = await academic.createClass(admin.user.id, { name: '8-A', gradeLevel: 8 });
  const math = await academic.createSubject(admin.user.id, 'Matematika');
  const teacher = await account('teacher', 'teacher1', { fullName: 'Karimov Anvar' });
  const teacher2 = await account('teacher', 'teacher2', { fullName: 'Saidova Gulnora' });
  const student = await account('student', 'student1', { classId: cls.id, fullName: 'Aliyev Vali' });
  const stranger = await account('student', 'student2', { classId: other.id, fullName: 'Begona Bola' });
  const parent = await account('parent', 'parent1', { fullName: 'Aliyeva Malika' });
  const ta = await academic.createAssignment(admin.user.id, { teacherId: teacher.user.id, classId: cls.id, subjectId: math.id });
  const ta2 = await academic.createAssignment(admin.user.id, { teacherId: teacher2.user.id, classId: other.id, subjectId: math.id });
  const { code } = await issueParentCode(admin.user.id, student.user.id);
  // Linking needs verified accounts (SMS); these TEST accounts are marked verified directly.
  await markVerified(parent.user.id, student.user.id);
  await redeemParentCodeThrottled(parent.user.id, code);
  return { admin, cls, other, math, teacher, teacher2, student, stranger, parent, ta, ta2 };
}
