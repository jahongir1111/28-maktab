import { count, eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { announcements, certificates, classes, grades, homework, homeworkSubmissions, importJobs, ROLES, subjects, telegramAccounts, topicMaterials, topics, users } from '../db/schema.js';

/** Real counts from the database — nothing estimated or invented. */
export async function adminStats() {
  const n = (rows: { n: number }[]) => rows[0]?.n ?? 0;
  const [byRole, cls, subj, hw, gr, ann, tg, tp, mat, subs, certs, imports] = await Promise.all([
    db.select({ role: users.role, n: count() }).from(users).where(eq(users.isActive, true)).groupBy(users.role),
    db.select({ n: count() }).from(classes),
    db.select({ n: count() }).from(subjects),
    db.select({ n: count() }).from(homework),
    db.select({ n: count() }).from(grades),
    db.select({ n: count() }).from(announcements),
    db.select({ n: count() }).from(telegramAccounts),
    db.select({ n: count() }).from(topics),
    db.select({ n: count() }).from(topicMaterials),
    db.select({ n: count() }).from(homeworkSubmissions).where(eq(homeworkSubmissions.status, 'submitted')),
    db.select({ n: count() }).from(certificates).where(eq(certificates.status, 'pending')),
    db.select({ n: count() }).from(importJobs).where(eq(importJobs.status, 'committed')),
  ]);
  const roles = Object.fromEntries(ROLES.map((r) => [r, byRole.find((x) => x.role === r)?.n ?? 0])) as Record<(typeof ROLES)[number], number>;
  return {
    users: roles,
    classes: n(cls),
    subjects: n(subj),
    homework: n(hw),
    grades: n(gr),
    announcements: n(ann),
    telegramLinks: n(tg),
    topics: n(tp),
    materials: n(mat),
    submissionsPending: n(subs),
    certificatesPending: n(certs),
    importsCommitted: n(imports),
  };
}
