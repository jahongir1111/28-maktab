/**
 * Certificates and diplomas (image or PDF) of students and teachers.
 * Upload: a student or teacher for themselves, a parent for a linked child, an admin for anyone.
 * View: the owner, admins; for a student also linked parents and teachers of the student's class.
 * Verification (verified / rejected with a note) is done by admins.
 */
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { asPlatform, db } from '../db/index.js';
import { certificates, classes, files, parentLinks, schoolSettings, schools, studentProfiles, users, type CertificateStatus } from '../db/schema.js';
import { randomToken } from '../lib/codes.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { ACCEPT, type UploadInput } from '../lib/storage.js';
import { tidyText } from '../lib/text.js';
import { teacherTeachesClass, type Actor } from './access.js';
import { audit } from './audit.js';
import { deleteFileRows, publicFile, removeFromDisk, withStoredFiles } from './filestore.js';
import { createNotifications, dispatchNotifications, type NotificationInput } from './notifications.js';

const owner = alias(users, 'cert_owner');
const reviewer = alias(users, 'cert_reviewer');

async function ownerInfo(ownerId: string) {
  const [row] = await db
    .select({ id: users.id, role: users.role, fullName: users.fullName, classId: studentProfiles.classId })
    .from(users)
    .leftJoin(studentProfiles, eq(studentProfiles.userId, users.id))
    .where(eq(users.id, ownerId));
  if (!row) throw notFound('Foydalanuvchi topilmadi');
  return row;
}

export async function canViewCertificatesOf(actor: Actor, ownerId: string): Promise<boolean> {
  if (actor.role === 'admin' || actor.id === ownerId) return true;
  const o = await ownerInfo(ownerId);
  if (o.role !== 'student') return false;
  if (actor.role === 'parent') {
    return Boolean(await db.query.parentLinks.findFirst({ where: and(eq(parentLinks.parentId, actor.id), eq(parentLinks.studentId, ownerId)) }));
  }
  if (actor.role === 'teacher' && o.classId) return teacherTeachesClass(actor.id, o.classId);
  return false;
}

const columns = {
  id: certificates.id,
  number: certificates.number,
  verifyCode: certificates.verifyCode,
  ownerId: certificates.ownerId,
  ownerName: owner.fullName,
  ownerRole: owner.role,
  title: certificates.title,
  issuer: certificates.issuer,
  issuedOn: certificates.issuedOn,
  status: certificates.status,
  reviewNote: certificates.reviewNote,
  reviewedAt: certificates.reviewedAt,
  reviewerName: reviewer.fullName,
  createdAt: certificates.createdAt,
  uploadedBy: certificates.uploadedBy,
  fileId: files.id,
  fileName: files.originalName,
  fileMime: files.mime,
  fileSize: files.sizeBytes,
  filePages: files.pageCount,
  fileCreatedAt: files.createdAt,
};

function query() {
  return db
    .select(columns)
    .from(certificates)
    .innerJoin(owner, eq(owner.id, certificates.ownerId))
    .innerJoin(files, eq(files.id, certificates.fileId))
    .leftJoin(reviewer, eq(reviewer.id, certificates.reviewedBy));
}

type Row = Awaited<ReturnType<ReturnType<typeof query>['where']>>[number];
const shape = (r: Row) => ({
  id: r.id,
  number: r.number,
  /** Set only while the certificate is shared for public verification. */
  verifyCode: r.verifyCode,
  ownerId: r.ownerId,
  ownerName: r.ownerName,
  ownerRole: r.ownerRole,
  title: r.title,
  issuer: r.issuer,
  issuedOn: r.issuedOn,
  status: r.status,
  reviewNote: r.reviewNote,
  reviewedAt: r.reviewedAt,
  reviewerName: r.reviewerName,
  createdAt: r.createdAt,
  uploadedBy: r.uploadedBy,
  file: publicFile({ id: r.fileId, originalName: r.fileName, mime: r.fileMime, sizeBytes: r.fileSize, pageCount: r.filePages, createdAt: r.fileCreatedAt }),
});
export type CertificateView = ReturnType<typeof shape>;

export async function listCertificates(actor: Actor, ownerId: string) {
  if (!(await canViewCertificatesOf(actor, ownerId))) throw forbidden();
  const rows = await query().where(eq(certificates.ownerId, ownerId)).orderBy(desc(certificates.createdAt)).limit(200);
  return rows.map(shape);
}

export async function getCertificate(actor: Actor, id: string) {
  const [row] = await query().where(eq(certificates.id, id));
  if (!row) throw notFound('Sertifikat topilmadi');
  if (!(await canViewCertificatesOf(actor, row.ownerId))) throw forbidden();
  return shape(row);
}

/** Admin review queue (oldest first) or the whole list by status. */
export async function certificatesByStatus(status: CertificateStatus, limit = 50) {
  const rows = await query()
    .where(eq(certificates.status, status))
    .orderBy(status === 'pending' ? certificates.createdAt : desc(certificates.createdAt))
    .limit(limit);
  return rows.map(shape);
}

export async function uploadCertificate(actor: Actor, input: { ownerId?: string | null; title: string; issuer?: string | null; issuedOn?: string | null; file: UploadInput }) {
  const ownerId = input.ownerId ?? actor.id;
  const o = await ownerInfo(ownerId);
  if (o.role !== 'student' && o.role !== 'teacher') throw badRequest('Sertifikat faqat o‘quvchi yoki o‘qituvchiga biriktiriladi');
  if (actor.role === 'student' || actor.role === 'teacher') {
    if (ownerId !== actor.id) throw forbidden('Faqat o‘zingizning sertifikatingizni yuklay olasiz');
  } else if (actor.role === 'parent') {
    const link = await db.query.parentLinks.findFirst({ where: and(eq(parentLinks.parentId, actor.id), eq(parentLinks.studentId, ownerId)) });
    if (!link) throw forbidden('Faqat bog‘langan farzandingiz uchun yuklay olasiz');
  }
  const title = tidyText(input.title).slice(0, 160);
  if (title.length < 2) throw badRequest('Sertifikat nomini yozing');
  const issuer = input.issuer?.trim() ? tidyText(input.issuer).slice(0, 160) : null;
  const admins = (
    await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'admin'), eq(users.isActive, true)))
  )
    .map((a) => a.id)
    .filter((id) => id !== actor.id);

  const { cert, ids } = await withStoredFiles(actor.id, 'certificate', [input.file], ACCEPT.pdfOrImage, async (tx, [file]) => {
    const autoVerified = actor.role === 'admin';
    const [cert] = await tx
      .insert(certificates)
      .values({
        ownerId,
        title,
        issuer,
        issuedOn: input.issuedOn ?? null,
        fileId: file!.id,
        uploadedBy: actor.id,
        // Uploaded by the administration itself → already verified.
        status: autoVerified ? 'verified' : 'pending',
        reviewedBy: autoVerified ? actor.id : null,
        reviewedAt: autoVerified ? new Date() : null,
      })
      .returning();
    const items: NotificationInput[] = autoVerified
      ? []
      : admins.map((uid) => ({
          userId: uid,
          kind: 'certificate.new',
          title: 'Yangi sertifikat tekshiruvga keldi',
          body: `${o.fullName}: ${title}${issuer ? ` (${issuer})` : ''}`,
          dedupeKey: `cert-new:${cert!.id}:${uid}`,
        }));
    const ids = await createNotifications(tx, items);
    await audit(tx, actor.id, 'certificate.upload', 'user', ownerId, { certificateId: cert!.id });
    return { cert: cert!, ids };
  });
  dispatchNotifications(ids);
  return getCertificate(actor, cert.id);
}

export async function reviewCertificate(actor: Actor, id: string, input: { status: 'verified' | 'rejected'; note?: string | null }) {
  if (actor.role !== 'admin') throw forbidden();
  const cert = await db.query.certificates.findFirst({ where: eq(certificates.id, id) });
  if (!cert) throw notFound('Sertifikat topilmadi');
  const note = input.note?.trim() ? input.note.trim().slice(0, 500) : null;
  if (input.status === 'rejected' && !note) throw badRequest('Rad etish sababini yozing');
  const o = await ownerInfo(cert.ownerId);
  const parents = o.role === 'student' ? await db.select({ id: parentLinks.parentId }).from(parentLinks).where(eq(parentLinks.studentId, o.id)) : [];
  const ids = await db.transaction(async (tx) => {
    await tx.update(certificates).set({ status: input.status, reviewNote: note, reviewedBy: actor.id, reviewedAt: new Date() }).where(eq(certificates.id, id));
    const verified = input.status === 'verified';
    const body = `${cert.title}${note ? `\nIzoh: ${note}` : ''}`;
    const stamp = Date.now();
    const recipients = [o.id, ...parents.map((p) => p.id)];
    const ids = await createNotifications(
      tx,
      recipients.map((uid) => ({
        userId: uid,
        kind: 'certificate.reviewed',
        title: verified ? (uid === o.id ? 'Sertifikatingiz tasdiqlandi' : 'Farzandingiz sertifikati tasdiqlandi') : uid === o.id ? 'Sertifikat rad etildi' : 'Farzandingiz sertifikati rad etildi',
        body,
        dedupeKey: `cert-rev:${id}:${stamp}:${uid}`,
      })),
    );
    await audit(tx, actor.id, verified ? 'certificate.verify' : 'certificate.reject', 'user', cert.ownerId, { certificateId: id });
    return ids;
  });
  dispatchNotifications(ids);
  return getCertificate(actor, id);
}

export async function deleteCertificate(actor: Actor, id: string) {
  const cert = await db.query.certificates.findFirst({ where: eq(certificates.id, id) });
  if (!cert) throw notFound('Sertifikat topilmadi');
  const own = actor.id === cert.ownerId || actor.id === cert.uploadedBy;
  if (actor.role !== 'admin') {
    if (!own) throw forbidden();
    if (cert.status === 'verified') throw conflict('Tasdiqlangan sertifikatni faqat ma’muriyat o‘chira oladi');
  }
  const keys = await db.transaction(async (tx) => {
    const keys = await deleteFileRows(tx, [cert.fileId]); // cascades to the certificate
    await audit(tx, actor.id, 'certificate.delete', 'user', cert.ownerId, { certificateId: id, title: cert.title });
    return keys;
  });
  await removeFromDisk(keys);
}

/** Verified certificates of several students (for reports). */
export async function verifiedCertificates(ownerIds: string[]) {
  if (ownerIds.length === 0) return [];
  return db
    .select({ ownerId: certificates.ownerId, title: certificates.title, issuer: certificates.issuer, issuedOn: certificates.issuedOn })
    .from(certificates)
    .where(and(inArray(certificates.ownerId, ownerIds), eq(certificates.status, 'verified')))
    .orderBy(desc(certificates.createdAt));
}

export async function classIdOfOwner(ownerId: string) {
  const [row] = await db
    .select({ classId: studentProfiles.classId, className: classes.name })
    .from(studentProfiles)
    .leftJoin(classes, eq(classes.id, studentProfiles.classId))
    .where(eq(studentProfiles.userId, ownerId));
  return row ?? null;
}

// ---------------------------------------------------------------- public verification (QR)

/** Who may publish a verification link: the owner, a linked parent, the administration (not teachers). */
async function canShare(actor: Actor, ownerId: string): Promise<boolean> {
  if (actor.role === 'admin' || actor.id === ownerId) return true;
  if (actor.role !== 'parent') return false;
  return Boolean(await db.query.parentLinks.findFirst({ where: and(eq(parentLinks.parentId, actor.id), eq(parentLinks.studentId, ownerId)) }));
}

/**
 * Turns on the public verification page of a verified certificate (opt-in): a random code that the
 * QR code and the link carry. Calling again returns the same code.
 */
export async function shareCertificate(actor: Actor, id: string) {
  const cert = await getCertificate(actor, id);
  if (!(await canShare(actor, cert.ownerId))) throw forbidden('Sertifikatni egasi, ota-onasi yoki ma’muriyat ulasha oladi');
  if (cert.status !== 'verified') throw conflict('Faqat tasdiqlangan sertifikatni tekshirish uchun ulashish mumkin');
  if (cert.verifyCode) return { code: cert.verifyCode, number: cert.number };
  const code = randomToken(15); // 20 characters, unguessable
  await db.transaction(async (tx) => {
    await tx.update(certificates).set({ verifyCode: code, sharedAt: new Date() }).where(eq(certificates.id, id));
    await audit(tx, actor.id, 'certificate.share', 'user', cert.ownerId, { certificateId: id, number: cert.number });
  });
  return { code, number: cert.number };
}

/** Turns the public page off: the old link and QR code stop working at once. */
export async function unshareCertificate(actor: Actor, id: string) {
  const cert = await getCertificate(actor, id);
  if (!(await canShare(actor, cert.ownerId))) throw forbidden('Sertifikatni egasi, ota-onasi yoki ma’muriyat boshqaradi');
  if (!cert.verifyCode) return;
  await db.transaction(async (tx) => {
    await tx.update(certificates).set({ verifyCode: null, sharedAt: null }).where(eq(certificates.id, id));
    await audit(tx, actor.id, 'certificate.unshare', 'user', cert.ownerId, { certificateId: id, number: cert.number });
  });
}

/** «Vali A.» — enough to match the paper certificate, without publishing a pupil's full name. */
const shortName = (fullName: string) => {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ?? '';
  // School lists are «Familiya Ism …»: given name first, then the surname's initial.
  return `${parts[1]} ${parts[0]!.charAt(0)}.`;
};

/** What the public verification page shows: only a shared, still verified certificate. */
export async function publicCertificate(code: string) {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(code)) throw notFound('Sertifikat topilmadi yoki ulashish to‘xtatilgan');
  // A shared certificate of any school (the QR code works on the platform's one address): platform mode,
  // and the issuing school's name with it.
  const [row] = await asPlatform(() =>
    db
      .select({
        number: certificates.number,
        title: certificates.title,
        issuer: certificates.issuer,
        issuedOn: certificates.issuedOn,
        reviewedAt: certificates.reviewedAt,
        fullName: users.fullName,
        status: certificates.status,
        school: sql<string | null>`coalesce(${schoolSettings.name}, ${schools.name})`,
      })
      .from(certificates)
      .innerJoin(users, eq(users.id, certificates.ownerId))
      .leftJoin(schools, eq(schools.id, certificates.schoolId))
      .leftJoin(schoolSettings, eq(schoolSettings.schoolId, certificates.schoolId))
      .where(and(eq(certificates.verifyCode, code), isNotNull(certificates.verifyCode))),
  );
  if (!row || row.status !== 'verified') throw notFound('Sertifikat topilmadi yoki ulashish to‘xtatilgan');
  return { number: row.number, title: row.title, issuer: row.issuer, issuedOn: row.issuedOn, verifiedAt: row.reviewedAt, holder: shortName(row.fullName), school: row.school };
}
