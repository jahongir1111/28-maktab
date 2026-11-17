/**
 * The platform owner's view (SUPER_ADMIN): platform statistics, school applications, security alerts,
 * errors and service health. Only totals and platform records — never a school's private records
 * (grades, messages, locations, payer names). Every decision is audited.
 *
 * School applications: a school asks to join; the owner reviews (pending → under_review → approved /
 * rejected). Approving creates the school (status «approved»: no one can sign in yet); the owner then
 * activates it with its first administrator (services/schools.ts, docs/MULTI_SCHOOL.md). Everything here
 * runs in platform mode: totals across all schools.
 */
import { and, count, desc, eq, gte, inArray, sql, sum } from 'drizzle-orm';
import { asPlatform, db, tenantIsolation } from '../db/index.js';
import {
  auditLogs,
  exams,
  libraryItems,
  parentLinkRequests,
  paymentRequests,
  payments,
  schoolApplications,
  schools,
  sessions,
  subscriptions,
  users,
  type SchoolApplicationStatus,
} from '../db/schema.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { normalizeUzPhone } from '../lib/phone.js';
import { audit } from './audit.js';
import { alertPlatformOwners } from './platform-alerts.js';
import { schoolCounts } from './schools.js';
import { som } from './subscriptions.js';

export const APPLICATION_STATUS_UZ: Record<SchoolApplicationStatus, string> = { pending: 'Yangi', under_review: 'Ko‘rib chiqilmoqda', approved: 'Tasdiqlandi', rejected: 'Rad etildi' };

export function platformOverview() {
  return asPlatform(overview);
}

async function overview() {
  const dayAgo = new Date(Date.now() - 86_400_000);
  const monthAgo = new Date(Date.now() - 30 * 86_400_000);
  const [byRole, sess, subs, paidDay, paidMonth, apps, openPayReq, openLinkReq, examCount, libCount, failed, bySchool, isolation] = await Promise.all([
    db.select({ role: users.role, active: users.isActive, n: count() }).from(users).groupBy(users.role, users.isActive),
    db.select({ n: count() }).from(sessions).where(gte(sessions.expiresAt, new Date())),
    db
      .select({ n: count() })
      .from(subscriptions)
      .where(and(sql`${subscriptions.startsAt} <= now()`, sql`${subscriptions.endsAt} > now()`, sql`${subscriptions.cancelledAt} is null`)),
    db
      .select({ n: count(), total: sum(payments.amountTiyin) })
      .from(payments)
      .where(and(eq(payments.status, 'paid'), gte(payments.paidAt, dayAgo))),
    db
      .select({ n: count(), total: sum(payments.amountTiyin) })
      .from(payments)
      .where(and(eq(payments.status, 'paid'), gte(payments.paidAt, monthAgo))),
    db.select({ status: schoolApplications.status, n: count() }).from(schoolApplications).groupBy(schoolApplications.status),
    db
      .select({ n: count() })
      .from(paymentRequests)
      // Receipts waiting for an administrator (the Premium bot's review queue).
      .where(inArray(paymentRequests.status, ['receipt_submitted', 'pending', 'under_review'])),
    db.select({ n: count() }).from(parentLinkRequests).where(eq(parentLinkRequests.status, 'pending')),
    db.select({ n: count() }).from(exams),
    db.select({ n: count() }).from(libraryItems),
    db
      .select({ n: count() })
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'auth.login_failed'), gte(auditLogs.createdAt, dayAgo))),
    schoolCounts(),
    tenantIsolation(),
  ]);
  const roles: Record<string, { active: number; inactive: number }> = {};
  for (const r of byRole) {
    roles[r.role] ??= { active: 0, inactive: 0 };
    roles[r.role]![r.active ? 'active' : 'inactive'] += r.n;
  }
  const appCounts = Object.fromEntries(Object.keys(APPLICATION_STATUS_UZ).map((s) => [s, apps.find((a) => a.status === s)?.n ?? 0]));
  return {
    schools: {
      ...bySchool,
      isolation,
      note:
        isolation === 'rls'
          ? 'Har maktab ma’lumoti baza darajasida ajratilgan (Row Level Security).'
          : 'Baza maktablarni ajrata olmaydi (m28_app roli yo‘q): faqat bitta maktab ishlaydi — docs/MULTI_SCHOOL.md.',
    },
    users: roles,
    activeSessions: sess[0]?.n ?? 0,
    premium: {
      activeSubscriptions: subs[0]?.n ?? 0,
      paidToday: { count: paidDay[0]?.n ?? 0, som: som(Number(paidDay[0]?.total ?? 0)) },
      paid30Days: { count: paidMonth[0]?.n ?? 0, som: som(Number(paidMonth[0]?.total ?? 0)) },
      openPaymentRequests: openPayReq[0]?.n ?? 0,
    },
    applications: appCounts,
    openLinkRequests: openLinkReq[0]?.n ?? 0,
    exams: examCount[0]?.n ?? 0,
    libraryItems: libCount[0]?.n ?? 0,
    failedSignIns24h: failed[0]?.n ?? 0,
  };
}

// ---------------------------------------------------------------- school applications

export type ApplicationInput = {
  schoolName: string;
  region: string;
  district?: string | null;
  address?: string | null;
  contactName: string;
  contactPhone: string;
  contactEmail?: string | null;
  studentsCount?: number | null;
  message?: string | null;
};

const t = (s: string | null | undefined, max: number) => (s ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

export async function createSchoolApplication(input: ApplicationInput) {
  const schoolName = t(input.schoolName, 200);
  const region = t(input.region, 100);
  const contactName = t(input.contactName, 120);
  if (schoolName.length < 3) throw badRequest('Maktab nomini to‘liq yozing');
  if (region.length < 2) throw badRequest('Viloyat yoki shaharni yozing');
  if (contactName.length < 3) throw badRequest('Mas’ul shaxsning ism-familiyasini yozing');
  const phone = normalizeUzPhone(input.contactPhone);
  if (!phone) throw badRequest('Telefon raqami noto‘g‘ri (masalan, +998 90 123 45 67)');
  const email = t(input.contactEmail, 160) || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Email noto‘g‘ri');
  const studentsCount = input.studentsCount ?? null;
  if (studentsCount !== null && !(Number.isInteger(studentsCount) && studentsCount >= 1 && studentsCount <= 20000)) throw badRequest('O‘quvchilar soni 1–20 000');
  // A platform record (not any school's): platform mode, so its audit entry belongs to no school.
  const row = await asPlatform(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .insert(schoolApplications)
        .values({
          schoolName,
          region,
          district: t(input.district, 100) || null,
          address: t(input.address, 300) || null,
          contactName,
          contactPhone: phone,
          contactEmail: email,
          studentsCount,
          message: t(input.message, 1000) || null,
        })
        .returning({ id: schoolApplications.id, number: schoolApplications.number });
      await audit(tx, null, 'school_application.create', 'school_application', row!.id, { number: row!.number, school: schoolName, region });
      return row!;
    }),
  );
  void alertPlatformOwners({ kind: 'platform.application', title: 'Yangi maktab arizasi', body: `№${row.number} · ${schoolName} (${region}) · ${contactName}`, key: `app:${row.id}` });
  return { id: row.id, number: row.number };
}

export function listSchoolApplications(opts: { status?: SchoolApplicationStatus; limit: number; offset: number }) {
  return asPlatform(() => listApplications(opts));
}

async function listApplications(opts: { status?: SchoolApplicationStatus; limit: number; offset: number }) {
  const where = opts.status ? eq(schoolApplications.status, opts.status) : undefined;
  const [items, total] = await Promise.all([
    db.select().from(schoolApplications).where(where).orderBy(desc(schoolApplications.createdAt)).limit(opts.limit).offset(opts.offset),
    db.select({ n: count() }).from(schoolApplications).where(where),
  ]);
  return { items: items.map((a) => ({ ...a, statusLabel: APPLICATION_STATUS_UZ[a.status] })), total: total[0]?.n ?? 0 };
}

export async function getSchoolApplication(id: string) {
  const a = await asPlatform(() => db.query.schoolApplications.findFirst({ where: eq(schoolApplications.id, id) }));
  if (!a) throw notFound('Ariza topilmadi');
  return { ...a, statusLabel: APPLICATION_STATUS_UZ[a.status] };
}

const NEXT: Record<SchoolApplicationStatus, SchoolApplicationStatus[]> = { pending: ['under_review', 'approved', 'rejected'], under_review: ['approved', 'rejected'], approved: [], rejected: [] };

export async function reviewSchoolApplication(ownerId: string, id: string, status: Exclude<SchoolApplicationStatus, 'pending'>, note?: string | null) {
  const reason = t(note, 1000) || null;
  if (status === 'rejected' && (!reason || reason.length < 3)) throw badRequest('Rad etish sababini yozing');
  await asPlatform(() =>
    db.transaction(async (tx) => {
      const [a] = await tx.select().from(schoolApplications).where(eq(schoolApplications.id, id)).for('update');
      if (!a) throw notFound('Ariza topilmadi');
      if (!NEXT[a.status].includes(status)) throw conflict(`Ariza «${APPLICATION_STATUS_UZ[a.status]}» holatida — bu o‘zgarishni qilib bo‘lmaydi`);
      const now = new Date();
      // Approved: the school is created — not active; the owner activates it with its first administrator.
      let schoolId = a.schoolId;
      if (status === 'approved' && !schoolId) {
        const [school] = await tx
          .insert(schools)
          .values({
            name: a.schoolName,
            region: a.region,
            district: a.district,
            address: a.address,
            contactName: a.contactName,
            contactPhone: a.contactPhone,
            contactEmail: a.contactEmail,
            status: 'approved',
            applicationId: a.id,
          })
          .returning({ id: schools.id });
        schoolId = school!.id;
      }
      await tx
        .update(schoolApplications)
        .set({ status, schoolId, reviewNote: reason ?? a.reviewNote, reviewedBy: ownerId, reviewedAt: now, updatedAt: now })
        .where(eq(schoolApplications.id, id));
      await audit(tx, ownerId, `school_application.${status}`, 'school_application', id, { number: a.number, school: a.schoolName, schoolId });
    }),
  );
  return getSchoolApplication(id);
}

// ---------------------------------------------------------------- security

/** Failed sign-ins of the last day, by targeted account (who tried which account, not passwords). */
export function securityOverview() {
  return asPlatform(security);
}

async function security() {
  const dayAgo = new Date(Date.now() - 86_400_000);
  const rows = await db
    .select({
      entityId: auditLogs.entityId,
      n: count(),
      last: sql<Date>`max(${auditLogs.createdAt})`,
      login: sql<string | null>`max(${auditLogs.meta}->>'login')`,
      ips: sql<number>`count(distinct ${auditLogs.meta}->>'ip')::int`,
    })
    .from(auditLogs)
    .where(and(eq(auditLogs.action, 'auth.login_failed'), gte(auditLogs.createdAt, dayAgo)))
    .groupBy(auditLogs.entityId)
    .orderBy(desc(count()))
    .limit(30);
  const [resets, deactivated, roleChanges] = await Promise.all([
    db
      .select({ n: count() })
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'user.password_reset'), gte(auditLogs.createdAt, dayAgo))),
    db
      .select({ n: count() })
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'user.deactivate'), gte(auditLogs.createdAt, dayAgo))),
    db
      .select({ n: count() })
      .from(auditLogs)
      .where(
        and(
          inArray(auditLogs.action, ['platform_owner.created', 'platform_owner.password_set', 'director.created', 'director.password_set']),
          gte(auditLogs.createdAt, new Date(Date.now() - 30 * 86_400_000)),
        ),
      ),
  ]);
  return {
    failedSignIns: rows.map((r) => ({ login: r.login, attempts: r.n, lastAt: r.last, addresses: r.ips, alert: r.n >= 5 })),
    passwordResets24h: resets[0]?.n ?? 0,
    deactivations24h: deactivated[0]?.n ?? 0,
    privilegedChanges30d: roleChanges[0]?.n ?? 0,
  };
}
