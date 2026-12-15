/**
 * The platform owner's view (SUPER_ADMIN): platform statistics, school applications, security alerts,
 * errors and service health. Only totals and platform records — never a school's private records
 * (grades, messages, locations, payer names). Every decision is audited.
 *
 * School applications: a school asks to join; the owner reviews (pending → under_review ⇄ needs_info →
 * approved / rejected). «Qo‘shimcha ma’lumot kutilmoqda» (needs_info): the owner's question appears on the
 * applicant's tracking page (/ariza/<token>, the link is shown once, at sending) and the applicant answers
 * there. Approving creates the school (status «approved»: no one can sign in yet); the owner then activates it
 * — with a one-time invite for its director (services/school-invites.ts) or a temporary password
 * (services/schools.ts, docs/MULTI_SCHOOL.md). Everything here runs in platform mode.
 */
import { randomBytes } from 'node:crypto';
import { and, count, desc, eq, gte, inArray, isNull, sql, sum } from 'drizzle-orm';
import { asPlatform, db, tenantIsolation } from '../db/index.js';
import {
  auditLogs,
  exams,
  libraryItems,
  parentLinkRequests,
  paymentRequests,
  payments,
  schoolApplications,
  schoolInvites,
  schools,
  sessions,
  subscriptions,
  users,
  type SchoolApplicationStatus,
} from '../db/schema.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { COUNTRY_BY_CODE, countryFromName } from '../i18n/country.js';
import { normalizeIntlPhone } from '../lib/phone.js';
import { open as openSealed, sha256hex } from '../lib/secret-box.js';
import { audit } from './audit.js';
import { alertPlatformOwners } from './platform-alerts.js';
import { schoolCounts } from './schools.js';
import { som } from './subscriptions.js';

export const APPLICATION_STATUS_UZ: Record<SchoolApplicationStatus, string> = {
  pending: 'Yangi',
  under_review: 'Ko‘rib chiqilmoqda',
  needs_info: 'Qo‘shimcha ma’lumot kutilmoqda',
  approved: 'Tasdiqlandi',
  rejected: 'Rad etildi',
};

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
        isolation === 'single-school' ? 'Baza maktablarni ajratmayapti: faqat bitta maktab ishlaydi — docs/MULTI_SCHOOL.md.' : 'Har maktab ma’lumoti baza darajasida ajratilgan (Row Level Security).',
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
  schoolNumber?: string | null;
  country?: string | null;
  /** ISO 3166-1 alpha-2 from the form's list; the stored name is then the list's own (Uzbek) name. */
  countryCode?: string | null;
  region: string;
  district?: string | null;
  address?: string | null;
  contactName: string;
  contactPhone: string;
  contactEmail?: string | null;
  directorName?: string | null;
  directorPhone?: string | null;
  studentsCount?: number | null;
  teachersCount?: number | null;
  message?: string | null;
};

const t = (s: string | null | undefined, max: number) => (s ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const count1 = (n: number | null | undefined, max: number, what: string) => {
  const v = n ?? null;
  if (v !== null && !(Number.isInteger(v) && v >= 1 && v <= max)) throw badRequest(`${what} 1–${max.toLocaleString('uz-UZ')}`);
  return v;
};

/** The applicant's tracking link token (/ariza/<token>): only its SHA-256 is stored. */
export const trackHash = (token: string) => sha256hex(`track:${token}`);

export async function createSchoolApplication(input: ApplicationInput) {
  const schoolName = t(input.schoolName, 200);
  const region = t(input.region, 100);
  const contactName = t(input.contactName, 120);
  if (schoolName.length < 3) throw badRequest('Maktab nomini to‘liq yozing');
  if (region.length < 2) throw badRequest('Viloyat yoki shaharni yozing');
  if (contactName.length < 3) throw badRequest('Mas’ul shaxsning ism-familiyasini yozing');
  // The country from the list (any of the world's); an old form sends only a name — recognised when it is one.
  const listed = input.countryCode ? COUNTRY_BY_CODE.get(input.countryCode.toUpperCase()) : null;
  if (input.countryCode && !listed) throw badRequest('Davlatni ro‘yxatdan tanlang');
  const known = listed ?? countryFromName(t(input.country, 60) || 'O‘zbekiston');
  const dial = known?.dial ?? '998';
  const example = known?.example ?? '+998 90 123 45 67';
  const phone = normalizeIntlPhone(input.contactPhone, dial);
  if (!phone) throw badRequest(`Telefon raqami noto‘g‘ri (masalan, ${example})`);
  const email = t(input.contactEmail, 160) || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Email noto‘g‘ri');
  const studentsCount = count1(input.studentsCount, 20000, 'O‘quvchilar soni');
  const teachersCount = count1(input.teachersCount, 2000, 'O‘qituvchilar soni');
  const directorName = t(input.directorName, 120) || null;
  if (directorName !== null && directorName.length < 3) throw badRequest('Direktorning ism-familiyasini to‘liq yozing');
  const rawDirectorPhone = t(input.directorPhone, 30);
  const directorPhone = rawDirectorPhone ? normalizeIntlPhone(rawDirectorPhone, dial) : null;
  if (rawDirectorPhone && !directorPhone) throw badRequest(`Direktor telefon raqami noto‘g‘ri (masalan, ${example})`);
  const schoolNumber = t(input.schoolNumber, 20) || null;
  const country = listed ? listed.uz : t(input.country, 60) || 'O‘zbekiston';
  const countryCode = known?.code ?? null;
  const token = randomBytes(24).toString('base64url');
  // A platform record (not any school's): platform mode, so its audit entry belongs to no school.
  const row = await asPlatform(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .insert(schoolApplications)
        .values({
          schoolName,
          schoolNumber,
          country,
          countryCode,
          region,
          district: t(input.district, 100) || null,
          address: t(input.address, 300) || null,
          contactName,
          contactPhone: phone,
          contactEmail: email,
          directorName,
          directorPhone,
          studentsCount,
          teachersCount,
          message: t(input.message, 1000) || null,
          trackHash: trackHash(token),
        })
        .returning({ id: schoolApplications.id, number: schoolApplications.number });
      await audit(tx, null, 'school_application.create', 'school_application', row!.id, { number: row!.number, school: schoolName, region });
      return row!;
    }),
  );
  void alertPlatformOwners({ kind: 'platform.application', title: 'Yangi maktab arizasi', body: `№${row.number} · ${schoolName} (${region}) · ${contactName}`, key: `app:${row.id}` });
  // The tracking token is in this answer only (the form shows the link to keep); the database has its hash.
  return { id: row.id, number: row.number, trackToken: token };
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

const NEXT: Record<SchoolApplicationStatus, SchoolApplicationStatus[]> = {
  pending: ['under_review', 'needs_info', 'approved', 'rejected'],
  under_review: ['needs_info', 'approved', 'rejected'],
  needs_info: ['under_review', 'approved', 'rejected'],
  approved: [],
  rejected: [],
};

export async function reviewSchoolApplication(ownerId: string, id: string, status: Exclude<SchoolApplicationStatus, 'pending'>, note?: string | null) {
  const reason = t(note, 1000) || null;
  if (status === 'rejected' && (!reason || reason.length < 3)) throw badRequest('Rad etish sababini yozing');
  if (status === 'needs_info' && (!reason || reason.length < 5)) throw badRequest('Qanday ma’lumot kerakligini yozing — ariza beruvchi uni kuzatish sahifasida ko‘radi');
  await asPlatform(() =>
    db.transaction(async (tx) => {
      const [a] = await tx.select().from(schoolApplications).where(eq(schoolApplications.id, id)).for('update');
      if (!a) throw notFound('Ariza topilmadi');
      if (!NEXT[a.status].includes(status)) throw conflict(`Ariza «${APPLICATION_STATUS_UZ[a.status]}» holatida — bu o‘zgarishni qilib bo‘lmaydi`);
      const now = new Date();
      // Approved: the school is created — not active; the owner activates it (an invite or the first administrator).
      let schoolId = a.schoolId;
      if (status === 'approved' && !schoolId) {
        const [school] = await tx
          .insert(schools)
          .values({
            name: a.schoolName,
            region: a.region,
            district: a.district,
            address: a.address,
            country: a.country,
            schoolNumber: a.schoolNumber,
            // The school's contact is its director when the form named one.
            contactName: a.directorName ?? a.contactName,
            contactPhone: a.directorPhone ?? a.contactPhone,
            contactEmail: a.contactEmail,
            status: 'approved',
            applicationId: a.id,
          })
          .returning({ id: schools.id });
        schoolId = school!.id;
      }
      const ask = status === 'needs_info';
      await tx
        .update(schoolApplications)
        .set({
          status,
          schoolId,
          // The question stays separate from the decision's note (a rejection's reason, an approval's remark).
          reviewNote: ask ? a.reviewNote : (reason ?? a.reviewNote),
          ...(ask ? { infoRequest: reason, infoRequestedAt: now, infoReply: null, infoRepliedAt: null } : {}),
          reviewedBy: ownerId,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(eq(schoolApplications.id, id));
      await audit(tx, ownerId, `school_application.${status}`, 'school_application', id, { number: a.number, school: a.schoolName, schoolId });
    }),
  );
  return getSchoolApplication(id);
}

/** The applicant's view of the application (/ariza/<token>): its state and the owner's words — nothing else. */
export async function trackApplication(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw notFound('Ariza topilmadi');
  return asPlatform(async () => {
    const a = await db.query.schoolApplications.findFirst({ where: eq(schoolApplications.trackHash, trackHash(token)) });
    if (!a) throw notFound('Ariza topilmadi');
    // The director's invite, when the owner chose to show it here (still valid and unused).
    let invite: { url: string; fullName: string; expiresAt: Date } | null = null;
    if (a.status === 'approved' && a.schoolId) {
      const [inv] = await db
        .select()
        .from(schoolInvites)
        .where(and(eq(schoolInvites.applicationId, a.id), isNull(schoolInvites.usedAt), isNull(schoolInvites.revokedAt), gte(schoolInvites.expiresAt, new Date())))
        .orderBy(desc(schoolInvites.createdAt))
        .limit(1);
      const raw = inv ? openSealed(inv.tokenSealed, 'school-invite') : null;
      if (inv && raw) invite = { url: `/taklif/${raw}`, fullName: inv.fullName, expiresAt: inv.expiresAt };
    }
    return {
      number: a.number,
      schoolName: a.schoolName,
      region: a.region,
      status: a.status,
      statusLabel: APPLICATION_STATUS_UZ[a.status],
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
      infoRequest: a.status === 'needs_info' || a.infoReply ? a.infoRequest : null,
      infoRequestedAt: a.infoRequestedAt,
      infoReply: a.infoReply,
      infoRepliedAt: a.infoRepliedAt,
      // A rejection's reason, or the owner's remark on an approval.
      decisionNote: a.status === 'rejected' || a.status === 'approved' ? a.reviewNote : null,
      invite,
    };
  });
}

/** The applicant answers the owner's question: the application goes back to «Ko‘rib chiqilmoqda». */
export async function replyToApplication(token: string, text: string) {
  const reply = t(text, 2000);
  if (reply.length < 5) throw badRequest('Javobni to‘liqroq yozing');
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw notFound('Ariza topilmadi');
  const a = await asPlatform(() =>
    db.transaction(async (tx) => {
      const [a] = await tx
        .select()
        .from(schoolApplications)
        .where(eq(schoolApplications.trackHash, trackHash(token)))
        .for('update');
      if (!a) throw notFound('Ariza topilmadi');
      if (a.status !== 'needs_info') throw conflict('Bu ariza bo‘yicha hozir savol yo‘q', 'no_info_request');
      const now = new Date();
      await tx.update(schoolApplications).set({ status: 'under_review', infoReply: reply, infoRepliedAt: now, updatedAt: now }).where(eq(schoolApplications.id, a.id));
      await audit(tx, null, 'school_application.info_reply', 'school_application', a.id, { number: a.number });
      return a;
    }),
  );
  void alertPlatformOwners({ kind: 'platform.application', title: 'Arizaga javob keldi', body: `№${a.number} · ${a.schoolName}: ${reply.slice(0, 300)}`, key: `app-reply:${a.id}:${Date.now()}` });
  return trackApplication(token);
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
