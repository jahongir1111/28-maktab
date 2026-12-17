/**
 * «Xavfsizlik markazi» — the private folder's security events for the platform owner (chat ULTIMATE §2, §8): wrong
 * passwords, the 15-minute lock, resets; who (name, login, account ID, role), which school, when, which device.
 *
 * The camera (TECHNICAL_DECISIONS D-15): after the 3rd wrong password the person at the device is asked openly — may one
 * front-camera photo be sent to the platform's security center? Only after «Ruxsat beraman» does the page open the
 * camera, with the picture and a 3-2-1 count on the screen, and send one photo. «Yo‘q» (or no camera) changes nothing
 * else: the alerts and the lock work without it. The photo is the platform owner's only — each view audited — and is
 * deleted after 30 days. Never a hidden photo; directors and school administrators see none of this.
 */
import { and, desc, eq, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { asPlatform, db } from '../db/index.js';
import { chatSecurityEvents, files, schools, users } from '../db/schema.js';
import { AppError, badRequest, forbidden, notFound } from '../lib/errors.js';
import { prepareChatUpload, type UploadInput } from '../lib/storage.js';
import type { Actor } from './access.js';
import { audit } from './audit.js';
import { pendingPhotoEvent } from './chat-privacy.js';
import { deleteFileRows, removeFromDisk, withPreparedFiles } from './filestore.js';

export const SECURITY_PHOTO_DAYS = 30;
const photoCutoff = () => new Date(Date.now() - SECURITY_PHOTO_DAYS * 86_400_000);
/** The platform owner (requireRole 'super_admin'). */
type Owner = { id: string; role: string };
const ownerOnly = (actor: Owner) => {
  if (actor.role !== 'super_admin') throw forbidden();
};

/** «Ruxsat beraman»: the one photo, for the question asked on this device. */
export async function saveSecurityPhoto(actor: Actor, upload: UploadInput) {
  const e = await pendingPhotoEvent(actor);
  if (!e) throw new AppError(409, 'no_question', 'Surat so‘ralmagan yoki vaqti o‘tgan');
  const prepared = prepareChatUpload(upload, 'image');
  if (prepared.mime === 'image/gif') throw badRequest('Surat JPG, PNG yoki WEBP bo‘lsin', 'file_type');
  await withPreparedFiles(actor.id, 'security_photo', [prepared], async (tx, rows) => {
    await tx.update(chatSecurityEvents).set({ photoFileId: rows[0]!.id, photoTakenAt: new Date() }).where(eq(chatSecurityEvents.id, e.id));
    await audit(tx, actor.id, 'chat.security.photo', 'chat_security_event', e.id, {});
  });
  return { ok: true };
}

/** «Yo‘q»: not asked again for this series of attempts; nothing else changes. */
export async function declineSecurityPhoto(actor: Actor) {
  const e = await pendingPhotoEvent(actor);
  if (!e) return { ok: true };
  await db.transaction(async (tx) => {
    await tx.update(chatSecurityEvents).set({ photoDeclinedAt: new Date() }).where(eq(chatSecurityEvents.id, e.id));
    await audit(tx, actor.id, 'chat.security.photo_declined', 'chat_security_event', e.id, {});
  });
  return { ok: true };
}

/** The platform owner's list, newest first: the unreviewed ones, or all. A photo only within its 30 days. */
export async function listSecurityEvents(actor: Owner, status: 'open' | 'all' = 'open') {
  ownerOnly(actor);
  return asPlatform(async () => {
    const rows = await db
      .select({
        id: chatSecurityEvents.id,
        kind: chatSecurityEvents.kind,
        attempt: chatSecurityEvents.attempt,
        createdAt: chatSecurityEvents.createdAt,
        userAgent: chatSecurityEvents.userAgent,
        ip: chatSecurityEvents.ip,
        photoFileId: chatSecurityEvents.photoFileId,
        photoTakenAt: chatSecurityEvents.photoTakenAt,
        photoDeclinedAt: chatSecurityEvents.photoDeclinedAt,
        reviewedAt: chatSecurityEvents.reviewedAt,
        userId: users.id,
        fullName: users.fullName,
        login: users.login,
        role: users.role,
        school: schools.name,
      })
      .from(chatSecurityEvents)
      .innerJoin(users, eq(users.id, chatSecurityEvents.userId))
      .leftJoin(schools, eq(schools.id, chatSecurityEvents.schoolId))
      .where(status === 'open' ? isNull(chatSecurityEvents.reviewedAt) : undefined)
      .orderBy(desc(chatSecurityEvents.createdAt))
      .limit(200);
    const open = await db.$count(chatSecurityEvents, isNull(chatSecurityEvents.reviewedAt));
    const cutoff = photoCutoff().getTime();
    return {
      open,
      items: rows.map(({ photoFileId, ...r }) => ({ ...r, hasPhoto: Boolean(photoFileId && r.photoTakenAt && r.photoTakenAt.getTime() > cutoff) })),
    };
  });
}

/** One photo for the platform owner — each view written to the audit log. */
export async function securityPhotoFile(actor: Owner, eventId: string) {
  ownerOnly(actor);
  return asPlatform(async () => {
    const [r] = await db
      .select({ takenAt: chatSecurityEvents.photoTakenAt, mime: files.mime, sizeBytes: files.sizeBytes, storageKey: files.storageKey })
      .from(chatSecurityEvents)
      .innerJoin(files, eq(files.id, chatSecurityEvents.photoFileId))
      .where(eq(chatSecurityEvents.id, eventId))
      .limit(1);
    if (!r?.takenAt || r.takenAt.getTime() <= photoCutoff().getTime()) throw notFound('Surat yo‘q yoki 30 kun o‘tib o‘chirilgan');
    await db.transaction((tx) => audit(tx, actor.id, 'chat.security.photo_view', 'chat_security_event', eventId, {}));
    return { mime: r.mime, sizeBytes: r.sizeBytes, originalName: 'xavfsizlik-surati', storageKey: r.storageKey };
  });
}

/** «Ko‘rib chiqildi» — the platform owner has looked into it. */
export async function reviewSecurityEvent(actor: Owner, eventId: string) {
  ownerOnly(actor);
  return asPlatform(async () => {
    const done = await db.transaction(async (tx) => {
      const rows = await tx
        .update(chatSecurityEvents)
        .set({ reviewedAt: new Date(), reviewedBy: actor.id })
        .where(and(eq(chatSecurityEvents.id, eventId), isNull(chatSecurityEvents.reviewedAt)))
        .returning({ id: chatSecurityEvents.id });
      if (rows.length) await audit(tx, actor.id, 'chat.security.review', 'chat_security_event', eventId, {});
      return rows.length > 0;
    });
    if (!done) throw notFound('Hodisa topilmadi yoki allaqachon ko‘rib chiqilgan');
    return { ok: true };
  });
}

/** Photos older than 30 days are deleted — the file row and the stored copy; the event itself stays. */
export async function purgeSecurityPhotos(): Promise<number> {
  return asPlatform(async () => {
    const old = await db
      .select({ fileId: chatSecurityEvents.photoFileId })
      .from(chatSecurityEvents)
      .where(and(isNotNull(chatSecurityEvents.photoFileId), lt(chatSecurityEvents.photoTakenAt, photoCutoff())));
    const ids = old.map((o) => o.fileId).filter((id): id is string => Boolean(id));
    if (!ids.length) return 0;
    const keys = await db.transaction((tx) => deleteFileRows(tx, ids));
    await removeFromDisk(keys);
    return ids.length;
  });
}

/**
 * Pupils' private folders, for the platform owner only (owner, 2026-12-17: «faqat katta adminda ko‘rinishi kerak»): whose
 * chats with whom are in them — names, school and class, never a message. Only chats among pupils can be there
 * (chat.ts). Every look is written to the audit log.
 */
export async function listPupilFolders(actor: Owner) {
  ownerOnly(actor);
  return asPlatform(async () => {
    const res = await db.execute<{
      conversationId: string;
      hiddenAt: Date;
      kind: string;
      title: string | null;
      pupilId: string;
      pupilName: string;
      login: string | null;
      school: string | null;
      className: string | null;
      others: string;
    }>(sql`
      select p.conversation_id as "conversationId", p.hidden_at as "hiddenAt", c.kind, c.title,
             u.id as "pupilId", u.full_name as "pupilName", u.login, s.name as school, k.name as "className",
             coalesce((select string_agg(o.full_name, ', ' order by o.full_name)
                         from chat_participants op join users o on o.id = op.user_id
                        where op.conversation_id = p.conversation_id and op.left_at is null and op.user_id <> p.user_id), '') as others
        from chat_participants p
        join users u on u.id = p.user_id and u.role = 'student'
        join chat_conversations c on c.id = p.conversation_id
        left join schools s on s.id = u.school_id
        left join student_profiles sp on sp.user_id = u.id
        left join classes k on k.id = sp.class_id
       where p.hidden_at is not null and p.left_at is null
       order by p.hidden_at desc
       limit 300`);
    await db.transaction((tx) => audit(tx, actor.id, 'chat.privacy.pupil_folders_view', 'user', actor.id, { rows: res.rows.length }));
    return { items: res.rows };
  });
}
