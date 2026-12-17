/**
 * Chat profile: a photo, an optional @username (lower-case, unique on the platform) and a short bio; the profile card
 * other people see (name, role, school class, online / last seen). A person's photo is readable by the people of
 * their school (file-access.ts); nobody else's data is shown here beyond what a chat partner sees anyway.
 */
import { and, eq } from 'drizzle-orm';
import { asPlatform, db } from '../db/index.js';
import { chatBlocks, chatConversations, classes, files, schools, studentProfiles, users, type Role } from '../db/schema.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import { deleteStored, prepareChatUpload, type UploadInput } from '../lib/storage.js';
import type { Actor } from './access.js';
import { cleanText, isOnline, mayChat } from './chat.js';
import { chatSettings } from './chat-privacy.js';
import { withPreparedFiles } from './filestore.js';

const USERNAME_RE = /^[a-z][a-z0-9_]{3,31}$/;
const ROLE_LABEL: Record<string, string> = { admin: 'Ma’muriyat', teacher: 'O‘qituvchi', student: 'O‘quvchi', parent: 'Ota-ona', super_admin: 'Platforma egasi' };

async function card(userId: string) {
  const [u] = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      role: users.role,
      isActive: users.isActive,
      username: users.username,
      bio: users.bio,
      avatarFileId: users.avatarFileId,
      lastSeenAt: users.lastSeenAt,
      chatSettings: users.chatSettings,
      className: classes.name,
      schoolName: schools.name,
    })
    .from(users)
    .leftJoin(studentProfiles, eq(studentProfiles.userId, users.id))
    .leftJoin(classes, eq(classes.id, studentProfiles.classId))
    .leftJoin(schools, eq(schools.id, users.schoolId))
    .where(eq(users.id, userId))
    .limit(1);
  return u ?? null;
}

export async function myChatProfile(actor: Actor) {
  const u = await card(actor.id);
  if (!u) throw notFound('Foydalanuvchi topilmadi');
  const { chatSettings: _raw, ...rest } = u;
  return { ...rest, roleLabel: ROLE_LABEL[u.role] ?? u.role, online: true, settings: await chatSettings(actor.id) };
}

/** Change the @username and/or bio (an empty value removes it). */
export async function updateChatProfile(actor: Actor, input: { username?: string | null; bio?: string | null }) {
  const set: { username?: string | null; bio?: string | null; updatedAt?: Date } = {};
  if (input.username !== undefined) {
    const raw = (input.username ?? '').trim().replace(/^@/, '').toLowerCase();
    if (raw && !USERNAME_RE.test(raw)) throw badRequest('Username 4–32 belgi: lotin harfi bilan boshlanadi, faqat a–z, 0–9 va _ bo‘ladi', 'username_invalid');
    set.username = raw || null;
  }
  if (input.bio !== undefined) {
    const bio = cleanText(input.bio ?? '').replace(/\s+/g, ' ');
    if (bio.length > 140) throw badRequest('Bio 140 belgidan oshmasin');
    set.bio = bio || null;
  }
  if (!Object.keys(set).length) return myChatProfile(actor);
  set.updatedAt = new Date();
  try {
    await db.update(users).set(set).where(eq(users.id, actor.id));
  } catch (err) {
    const e = err as { code?: string; message?: string; cause?: { code?: string; constraint?: string } };
    if (e.code === '23505' || e.cause?.code === '23505' || String(e.message).includes('users_username_uq')) {
      throw new AppError(409, 'username_taken', 'Bu username band — boshqasini tanlang');
    }
    throw err;
  }
  return myChatProfile(actor);
}

/** A new profile photo (JPG, PNG or WEBP, checked by its content; place and camera data removed). */
export async function setAvatar(actor: Actor, upload: UploadInput) {
  const prepared = prepareChatUpload(upload, 'image');
  if (prepared.mime === 'image/gif') throw badRequest('Profil rasmi uchun JPG, PNG yoki WEBP yuboring', 'file_type');
  const [old] = await db.select({ fileId: users.avatarFileId, key: files.storageKey }).from(users).leftJoin(files, eq(files.id, users.avatarFileId)).where(eq(users.id, actor.id)).limit(1);
  await withPreparedFiles(actor.id, 'avatar', [prepared], async (tx, rows) => {
    await tx.update(users).set({ avatarFileId: rows[0]!.id, updatedAt: new Date() }).where(eq(users.id, actor.id));
    if (old?.fileId) await tx.delete(files).where(eq(files.id, old.fileId));
  });
  if (old?.key) await deleteStored(old.key).catch(() => undefined);
  return myChatProfile(actor);
}

export async function removeAvatar(actor: Actor) {
  const [old] = await db.select({ fileId: users.avatarFileId, key: files.storageKey }).from(users).leftJoin(files, eq(files.id, users.avatarFileId)).where(eq(users.id, actor.id)).limit(1);
  if (!old?.fileId) return myChatProfile(actor);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ avatarFileId: null, updatedAt: new Date() }).where(eq(users.id, actor.id));
    await tx.delete(files).where(eq(files.id, old.fileId!));
  });
  if (old.key) await deleteStored(old.key).catch(() => undefined);
  return myChatProfile(actor);
}

/** Another person's card: what a chat partner sees, and whether one may write to them. */
export async function profileCard(actor: Actor, userId: string) {
  const [me, u] = await Promise.all([card(actor.id), card(userId)]);
  if (!me || !u || u.role === 'super_admin') throw notFound('Foydalanuvchi topilmadi');
  // Neither is the platform owner here (chat routes refuse the owner; the card refuses showing the owner).
  const may =
    me.role !== 'super_admin' &&
    (await mayChat({ id: me.id, role: me.role as Role, fullName: me.fullName, isActive: me.isActive }, { id: u.id, role: u.role as Role, fullName: u.fullName, isActive: u.isActive }));
  const [blocked] = await db
    .select({ id: chatBlocks.blockedId })
    .from(chatBlocks)
    .where(and(eq(chatBlocks.userId, actor.id), eq(chatBlocks.blockedId, userId)))
    .limit(1);
  const [a, b] = actor.id < userId ? [actor.id, userId] : [userId, actor.id];
  const [conv] = await db
    .select({ id: chatConversations.id })
    .from(chatConversations)
    .where(and(eq(chatConversations.userA, a), eq(chatConversations.userB, b)))
    .limit(1);
  return {
    id: u.id,
    fullName: u.fullName,
    role: u.role,
    roleLabel: ROLE_LABEL[u.role] ?? u.role,
    isActive: u.isActive,
    username: u.username,
    bio: u.bio,
    avatarFileId: u.avatarFileId,
    className: u.className,
    schoolName: u.schoolName,
    // «Onlayn / oxirgi marta» — unless the person hid it (chat privacy settings).
    online: u.chatSettings?.lastSeen === 'nobody' ? false : isOnline(u.id),
    lastSeenAt: u.chatSettings?.lastSeen === 'nobody' ? null : u.lastSeenAt,
    canMessage: may && !blocked,
    blocked: Boolean(blocked),
    conversationId: conv?.id ?? null,
  };
}

/** The person's last page or app closed (realtime.ts): «oxirgi marta … da edi». */
export async function touchLastSeen(userId: string): Promise<void> {
  await asPlatform(() => db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, userId)));
}
