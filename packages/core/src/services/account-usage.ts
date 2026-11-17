/** Is an account used — may it be deleted without losing history? (Shared by user deletion and import rollback.) */
import { count, eq, or } from 'drizzle-orm';
import type { Tx } from '../db/index.js';
import { attendance, certificates, grades, homeworkSubmissions, locationConsents, payments, subscriptions, teachingAssignments, telegramAccounts, users } from '../db/schema.js';

async function exists(q: Promise<{ n: number }[]>) {
  const [r] = await q;
  return (r?.n ?? 0) > 0;
}

/**
 * Why an account must stay (null = nothing uses it and it can be deleted): it signed in, or it has
 * history — grades, attendance, submissions, certificates, payments, a subscription, a linked
 * Telegram, a location consent, or (a teacher) subjects to teach. Deleting such an account would
 * cascade into that history, so it is deactivated instead.
 */
export async function accountInUse(tx: Tx, id: string, role: string): Promise<string | null> {
  const [u] = await tx.select({ lastLoginAt: users.lastLoginAt }).from(users).where(eq(users.id, id));
  if (!u) return null;
  if (u.lastLoginAt) return 'tizimga kirgan';
  if (role === 'student') {
    for (const [table, col, label] of [
      [grades, grades.studentId, 'baholari bor'],
      [attendance, attendance.studentId, 'davomati bor'],
      [homeworkSubmissions, homeworkSubmissions.studentId, 'topshirgan vazifalari bor'],
      [certificates, certificates.ownerId, 'sertifikatlari bor'],
    ] as const)
      if (await exists(tx.select({ n: count() }).from(table).where(eq(col, id)))) return label;
  }
  if (role === 'teacher' && (await exists(tx.select({ n: count() }).from(teachingAssignments).where(eq(teachingAssignments.teacherId, id))))) return 'fan biriktiruvlari bor';
  if (await exists(tx.select({ n: count() }).from(payments).where(eq(payments.userId, id)))) return 'to‘lovlari bor';
  if (await exists(tx.select({ n: count() }).from(subscriptions).where(eq(subscriptions.userId, id)))) return 'obunasi bor';
  if (await exists(tx.select({ n: count() }).from(telegramAccounts).where(eq(telegramAccounts.userId, id)))) return 'Telegram ulangan';
  if (
    await exists(
      tx
        .select({ n: count() })
        .from(locationConsents)
        .where(or(eq(locationConsents.studentId, id), eq(locationConsents.parentId, id))!),
    )
  )
    return 'joylashuv ruxsati bor';
  return null;
}
