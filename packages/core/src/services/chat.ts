/**
 * Chat inside a school — Telegram-like: private conversations, groups and one chat per class, with replies,
 * forwarding, editing, reactions, a pinned message, pictures, files, voice messages and round videos.
 *
 * Who may write to whom (checked here on every start, every message and every member added — lists are a convenience):
 *   - staff (administration, teachers) among themselves; the administration ↔ parents and pupils;
 *   - a parent ↔ the teachers of their linked child's class; a parent ↔ their own child;
 *   - a teacher ↔ a pupil they teach (class teacher or a subject in the pupil's class);
 *   - pupils of the same school among themselves.
 * Children are protected by plain rules, not by hidden switches: a pupil's private conversation with a teacher or the
 * administration is also readable — read-only — by the pupil's linked parents (and both sides are told so); a chat
 * where a pupil and a grown-up meet is never hidden («maxfiy») by anybody — a pupil's own folder holds chats among pupils
 * only, and the platform owner sees whose they are, never the words (chat-security.ts); reported messages reach the school's administration and the platform
 * owner (chat-moderation.ts). Nobody else reads other people's conversations. Row level security keeps every school's
 * chats apart; the platform owner has no chat here.
 */
import { randomBytes } from 'node:crypto';
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db, type Tx } from '../db/index.js';
import {
  chatBans,
  chatBlocks,
  chatConversations,
  chatHiddenMessages,
  chatInvites,
  chatMessages,
  chatParticipants,
  chatReactions,
  chatUnlocks,
  classes,
  files,
  parentLinks,
  studentProfiles,
  subjects,
  teachingAssignments,
  users,
  type GroupSettings,
  type Role,
  type UserRole,
} from '../db/schema.js';
import { sha256 } from '../lib/codes.js';
import { AppError, badRequest, forbidden, notFound } from '../lib/errors.js';
import { matchAny } from '../lib/search.js';
import { type ChatUploadKind, deleteStored, prepareChatUpload, type UploadInput } from '../lib/storage.js';
import type { Actor } from './access.js';
import { audit } from './audit.js';
import { publishToUsers } from './events.js';
import { withPreparedFiles } from './filestore.js';
import { createNotifications, dispatchNotifications } from './notifications.js';

export const CHAT_MAX_LENGTH = 2000;
/** The reactions offered under a message (one per person per message). */
export const CHAT_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥', '👏', '🙏'] as const;
/** A burst of messages is fine, a flood is not. */
const SEND_LIMIT = { max: 20, windowSec: 60 };
const START_LIMIT = { max: 30, windowSec: 3600 };
const GROUP_LIMIT = { max: 10, windowSec: 3600 };
export const GROUP_MAX_MEMBERS = 200;
const PINNED_MAX = 5;
const FORWARD_MAX = 10;
/** The sender may take a message back for everyone this long (a typo, the wrong person); after that it stays. */
const DELETE_WINDOW_MS = 15 * 60_000;
/** Own texts may be corrected this long; earlier wordings are kept for a report's review. */
const EDIT_WINDOW_MS = 24 * 3_600_000;
/** One Telegram/app alert per private conversation per quiet spell, not one per message. */
const ALERT_QUIET_MS = 10 * 60_000;
/** The other person read the conversation this recently: they are looking at it. */
const WATCHING_MS = 90_000;
const CONTACTS_LIMIT = 60;
/** A class chat's members follow the class (pupils, class teacher, subject teachers): checked at most this often. */
const CLASS_SYNC_MS = 60_000;
/** «Maxfiy chat»: the one-time code lives this long, allows this many tries, and opens hidden chats for this long. */

type Person = { id: string; role: Role; fullName: string; isActive: boolean };
type Conversation = typeof chatConversations.$inferSelect;
type Participant = typeof chatParticipants.$inferSelect;
export type ChatKind = 'direct' | 'group' | 'class';
export type ChatContact = { id: string; fullName: string; role: UserRole; about: string | null; conversationId: string | null; avatarFileId: string | null; username: string | null };

// ---------------------------------------------------------------- presence (set by the server's realtime hub)

let onlineLookup: (userId: string) => boolean = () => false;
/** The server tells the chat who has a page or the app open right now (realtime.ts). */
export function setChatPresence(lookup: (userId: string) => boolean) {
  onlineLookup = lookup;
}
export const isOnline = (userId: string) => onlineLookup(userId);

// ---------------------------------------------------------------- small helpers

const pair = (x: string, y: string): [string, string] => (x < y ? [x, y] : [y, x]);
/** Line breaks kept, other control characters (and stray zero-width/bidi overrides) dropped, ends trimmed. */
export const cleanText = (s: string) =>
  [...s.replace(/\r\n?/g, '\n')]
    .filter((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return ch === '\n' || ch === '\t' || (c >= 0x20 && c !== 0x7f && !(c >= 0x202a && c <= 0x202e) && !(c >= 0x2066 && c <= 0x2069));
    })
    .join('')
    .trim();
const isStaff = (r: UserRole) => r === 'admin' || r === 'teacher';
/** «Onlayn / oxirgi marta» for others — unless the person hid it (chat privacy settings: «Hech kim»). */
const seenOf = (p: { id: string; lastSeenAt: Date | null; chatSettings?: { lastSeen?: string } | null }) =>
  p.chatSettings?.lastSeen === 'nobody' ? { online: false, lastSeenAt: null } : { online: isOnline(p.id), lastSeenAt: p.lastSeenAt };
/** Who has a private folder: the school's grown-ups and its pupils (owner, 2026-12-17) — not the platform owner. */
const hasFolder = (r: string) => r === 'admin' || r === 'teacher' || r === 'parent' || r === 'student';
/**
 * What may go into a private folder: a chat of grown-ups only into a grown-up's folder, a chat of pupils only into a
 * pupil's. A chat where a pupil and a grown-up meet never goes into anybody's folder (and a class chat neither).
 */
const folderFits = (owner: string, roles: readonly (string | undefined)[]) => hasFolder(owner) && roles.every((r) => (r === 'student') === (owner === 'student'));
const PUPIL_FOLDER_RULE = 'Maxfiy papkaga faqat o‘quvchilarning o‘zaro suhbati qo‘yiladi — o‘qituvchi yoki katta odam qatnashgan suhbat qo‘yilmaydi';
const firstName = (full: string) => full.split(' ')[1] ?? full.split(' ')[0] ?? full;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const KIND_LABEL: Record<string, string> = { image: '🖼 Rasm', file: '📎 Fayl', voice: '🎤 Ovozli xabar', video: '🎬 Video', video_note: '⏺ Dumaloq video' };

function previewOf(m: { kind: string; body: string | null; deletedAt: Date | null }) {
  if (m.deletedAt) return 'Xabar o‘chirildi';
  if (m.kind === 'text' || m.kind === 'system') return clip(m.body ?? '', 120);
  const label = KIND_LABEL[m.kind] ?? 'Fayl';
  return m.body ? `${label}: ${clip(m.body, 100)}` : label;
}

async function person(id: string): Promise<Person | null> {
  const [p] = await db.select({ id: users.id, role: users.role, fullName: users.fullName, isActive: users.isActive }).from(users).where(eq(users.id, id)).limit(1);
  if (!p || p.role === 'super_admin') return null;
  return p as Person;
}

/** The children of `parentId` whom `teacherId` teaches or is class teacher of (names, for the "about" line). */
async function sharedChildren(parentId: string, teacherId: string): Promise<{ id: string; fullName: string; className: string | null }[]> {
  return db
    .selectDistinct({ id: users.id, fullName: users.fullName, className: classes.name })
    .from(parentLinks)
    .innerJoin(users, eq(users.id, parentLinks.studentId))
    .innerJoin(studentProfiles, eq(studentProfiles.userId, parentLinks.studentId))
    .innerJoin(classes, eq(classes.id, studentProfiles.classId))
    .where(
      and(
        eq(parentLinks.parentId, parentId),
        eq(users.isActive, true),
        or(eq(classes.homeroomTeacherId, teacherId), sql`exists (select 1 from ${teachingAssignments} ta where ta.class_id = ${classes.id} and ta.teacher_id = ${teacherId})`),
      ),
    );
}

async function isParentOf(parentId: string, studentId: string): Promise<boolean> {
  const [row] = await db
    .select({ n: sql<number>`1` })
    .from(parentLinks)
    .where(and(eq(parentLinks.parentId, parentId), eq(parentLinks.studentId, studentId)))
    .limit(1);
  return Boolean(row);
}

/** Does this teacher teach the pupil (class teacher, or a subject in the pupil's class)? */
async function teachesPupil(teacherId: string, studentId: string): Promise<boolean> {
  const [row] = await db
    .select({ n: sql<number>`1` })
    .from(studentProfiles)
    .innerJoin(classes, eq(classes.id, studentProfiles.classId))
    .where(
      and(
        eq(studentProfiles.userId, studentId),
        or(eq(classes.homeroomTeacherId, teacherId), sql`exists (select 1 from ${teachingAssignments} ta where ta.class_id = ${classes.id} and ta.teacher_id = ${teacherId})`),
      ),
    )
    .limit(1);
  return Boolean(row);
}

// ---------------------------------------------------------------- pupils by age: 2–7 and 8–11 are kept apart

/**
 * Child safety: pupils of grades 2–7 and of grades 8–11 are separate age groups — a pupil writes to, and is in a group
 * with, pupils of their own age group only. 1st-graders (and pupils without a class) have no chats with other pupils
 * and no class chat: their parents, their teachers and the administration only.
 */
export type AgeBand = 'junior' | 'senior';
export const bandOf = (grade: number | null | undefined): AgeBand | null =>
  grade === null || grade === undefined ? null : grade >= 2 && grade <= 7 ? 'junior' : grade >= 8 && grade <= 11 ? 'senior' : null;
const BAND_GRADES: Record<AgeBand, [number, number]> = { junior: [2, 7], senior: [8, 11] };
/** Grades that have a class chat. */
const CLASS_CHAT_GRADES: [number, number] = [2, 11];
const classChatGrade = (grade: number | null | undefined) => grade !== null && grade !== undefined && grade >= CLASS_CHAT_GRADES[0] && grade <= CLASS_CHAT_GRADES[1];

type PupilInfo = { classId: string | null; grade: number | null; band: AgeBand | null };
async function pupilInfo(ids: string[]): Promise<Map<string, PupilInfo>> {
  if (!ids.length) return new Map();
  const rows = await db
    .select({ id: studentProfiles.userId, classId: studentProfiles.classId, grade: classes.gradeLevel })
    .from(studentProfiles)
    .leftJoin(classes, eq(classes.id, studentProfiles.classId))
    .where(inArray(studentProfiles.userId, ids));
  return new Map(rows.map((r) => [r.id, { classId: r.classId, grade: r.grade ?? null, band: bandOf(r.grade) }]));
}

/** May these two people talk? (Both active, same school — row level security — and an allowed pair of roles.) */
export async function mayChat(a: Person, b: Person): Promise<boolean> {
  if (a.id === b.id || !a.isActive || !b.isActive) return false;
  const roles = new Set([a.role, b.role]);
  const one = (r: Role) => (a.role === r ? a : b);
  const other = (r: Role) => (a.role === r ? b : a);
  if (isStaff(a.role) && isStaff(b.role)) return true;
  if (roles.has('admin')) return true; // the administration ↔ parents and pupils
  if (a.role === 'student' && b.role === 'student') {
    const info = await pupilInfo([a.id, b.id]);
    const band = info.get(a.id)?.band ?? null;
    return band !== null && band === (info.get(b.id)?.band ?? null);
  }
  if (a.role === 'parent' && b.role === 'parent') return false;
  if (roles.has('parent') && roles.has('teacher')) return (await sharedChildren(one('parent').id, one('teacher').id)).length > 0;
  if (roles.has('parent') && roles.has('student')) return isParentOf(one('parent').id, other('parent').id);
  if (roles.has('teacher') && roles.has('student')) return teachesPupil(one('teacher').id, one('student').id);
  return false;
}

async function blockedEitherWay(x: string, y: string): Promise<{ byMe: boolean; byThem: boolean }> {
  const rows = await db
    .select({ userId: chatBlocks.userId })
    .from(chatBlocks)
    .where(or(and(eq(chatBlocks.userId, x), eq(chatBlocks.blockedId, y)), and(eq(chatBlocks.userId, y), eq(chatBlocks.blockedId, x))));
  return { byMe: rows.some((r) => r.userId === x), byThem: rows.some((r) => r.userId === y) };
}

/** A moderator's ban (chat-moderation.ts): reading stays, writing waits. */
export async function activeBan(userId: string): Promise<Date | null> {
  const [b] = await db.select({ until: chatBans.until }).from(chatBans).where(eq(chatBans.userId, userId)).limit(1);
  return b && b.until.getTime() > Date.now() ? b.until : null;
}

async function rateLimit(what: 'message' | 'conversation' | 'group', actorId: string) {
  const { max, windowSec } = what === 'message' ? SEND_LIMIT : what === 'conversation' ? START_LIMIT : GROUP_LIMIT;
  const since = sql`now() - make_interval(secs => ${windowSec})`;
  const [row] =
    what === 'message'
      ? await db
          .select({ n: sql<number>`count(*)::int` })
          .from(chatMessages)
          .where(and(eq(chatMessages.senderId, actorId), gt(chatMessages.createdAt, since), ne(chatMessages.kind, 'system')))
      : await db
          .select({ n: sql<number>`count(*)::int` })
          .from(chatConversations)
          .where(and(eq(chatConversations.createdBy, actorId), eq(chatConversations.kind, what === 'conversation' ? 'direct' : 'group'), gt(chatConversations.createdAt, since)));
  if ((row?.n ?? 0) >= max) {
    const text = {
      message: 'Juda tez yozyapsiz — bir daqiqadan keyin davom eting',
      conversation: 'Bir soatda juda ko‘p yangi suhbat — keyinroq urinib ko‘ring',
      group: 'Bir soatda juda ko‘p guruh — keyinroq urinib ko‘ring',
    }[what];
    throw new AppError(429, 'rate_limited', text);
  }
}

// ---------------------------------------------------------------- class chats

const classSyncedAt = new Map<string, number>();

/** The classes whose chat the actor belongs to: a pupil's own class; a teacher's classes (class teacher or a subject). */
async function myClassIds(actor: Actor): Promise<string[]> {
  if (actor.role === 'student') {
    const [p] = await db
      .select({ classId: studentProfiles.classId, grade: classes.gradeLevel })
      .from(studentProfiles)
      .leftJoin(classes, eq(classes.id, studentProfiles.classId))
      .where(eq(studentProfiles.userId, actor.id))
      .limit(1);
    return p?.classId && classChatGrade(p.grade) ? [p.classId] : [];
  }
  if (actor.role === 'teacher') {
    const rows = await db
      .selectDistinct({ id: classes.id })
      .from(classes)
      .where(
        and(
          sql`${classes.gradeLevel} between ${CLASS_CHAT_GRADES[0]} and ${CLASS_CHAT_GRADES[1]}`,
          or(eq(classes.homeroomTeacherId, actor.id), sql`exists (select 1 from ${teachingAssignments} ta where ta.class_id = ${classes.id} and ta.teacher_id = ${actor.id})`),
        ),
      );
    return rows.map((r) => r.id);
  }
  return [];
}

/** The class chat (made on first use) with its members in step with the class right now. */
export async function ensureClassChat(classId: string, force = false): Promise<string | null> {
  const [cls] = await db.select({ id: classes.id, name: classes.name, homeroom: classes.homeroomTeacherId, grade: classes.gradeLevel }).from(classes).where(eq(classes.id, classId)).limit(1);
  if (!cls) return null;
  // Grades 2–11 only: a 1st grade has no class chat (one made earlier keeps its messages; its members are let go).
  const allowed = classChatGrade(cls.grade);
  let conv = await db.query.chatConversations.findFirst({ where: eq(chatConversations.classId, classId), columns: { id: true, title: true } });
  if (!conv && !allowed) return null;
  if (!conv) {
    await db
      .insert(chatConversations)
      .values({ kind: 'class', classId, title: clip(`${cls.name} sinfi`, 80) })
      .onConflictDoNothing();
    conv = await db.query.chatConversations.findFirst({ where: eq(chatConversations.classId, classId), columns: { id: true, title: true } });
    force = true;
  }
  if (!conv) return null;
  const last = classSyncedAt.get(classId) ?? 0;
  if (!force && Date.now() - last < CLASS_SYNC_MS) return conv.id;
  classSyncedAt.set(classId, Date.now());

  const [pupils, teachers] = allowed
    ? await Promise.all([
        db
          .select({ id: users.id })
          .from(studentProfiles)
          .innerJoin(users, eq(users.id, studentProfiles.userId))
          .where(and(eq(studentProfiles.classId, classId), eq(users.isActive, true))),
        db
          .selectDistinct({ id: users.id })
          .from(teachingAssignments)
          .innerJoin(users, eq(users.id, teachingAssignments.teacherId))
          .where(and(eq(teachingAssignments.classId, classId), eq(users.isActive, true))),
      ])
    : [[], []];
  const want = new Map<string, 'admin' | 'member'>();
  for (const p of pupils) want.set(p.id, 'member');
  for (const t of teachers) want.set(t.id, 'member');
  if (allowed && cls.homeroom) {
    const [h] = await db.select({ active: users.isActive }).from(users).where(eq(users.id, cls.homeroom)).limit(1);
    if (h?.active) want.set(cls.homeroom, 'admin');
  }
  const have = await db.select().from(chatParticipants).where(eq(chatParticipants.conversationId, conv.id));
  const haveBy = new Map(have.map((p) => [p.userId, p]));
  const now = new Date();
  await db.transaction(async (tx) => {
    const add = [...want.entries()].filter(([id]) => !haveBy.has(id));
    if (add.length) {
      await tx
        .insert(chatParticipants)
        .values(add.map(([userId, role]) => ({ conversationId: conv!.id, userId, role })))
        .onConflictDoNothing();
    }
    for (const p of have) {
      const role = want.get(p.userId);
      if (role && (p.leftAt || p.role !== role)) {
        await tx
          .update(chatParticipants)
          .set({ leftAt: null, role })
          .where(and(eq(chatParticipants.conversationId, conv!.id), eq(chatParticipants.userId, p.userId)));
      } else if (!role && !p.leftAt) {
        await tx
          .update(chatParticipants)
          .set({ leftAt: now })
          .where(and(eq(chatParticipants.conversationId, conv!.id), eq(chatParticipants.userId, p.userId)));
      }
    }
  });
  return allowed ? conv.id : null;
}

/**
 * This person's own class-chat membership is out of date (a new pupil of the class, a pupil moved to another class,
 * a teacher who no longer teaches there): bring those class chats in step at once, not after the usual pause.
 */
async function syncMyClassChats(actor: Actor, only?: string): Promise<void> {
  if (actor.role !== 'student' && actor.role !== 'teacher') return;
  const mine = new Set(await myClassIds(actor));
  const rows = await db
    .select({ classId: chatConversations.classId })
    .from(chatParticipants)
    .innerJoin(chatConversations, eq(chatConversations.id, chatParticipants.conversationId))
    .where(and(eq(chatParticipants.userId, actor.id), isNull(chatParticipants.leftAt), eq(chatConversations.kind, 'class')));
  const inChats = new Set(rows.map((r) => r.classId).filter((x): x is string => Boolean(x)));
  const jobs: Promise<unknown>[] = [];
  for (const id of mine) if (!only || id === only) jobs.push(ensureClassChat(id, !inChats.has(id)));
  for (const id of inChats) if (!mine.has(id) && (!only || id === only)) jobs.push(ensureClassChat(id, true));
  await Promise.all(jobs);
}

/** Tests: forget when class chats were last brought in step. */
export const resetClassChatSync = () => classSyncedAt.clear();

// ---------------------------------------------------------------- access

type Access = { conv: Conversation; me: Participant | null; readOnly: boolean };

/** Is `parentId` a linked parent of a pupil in this private pupil–staff conversation? (They may read it.) */
async function parentWatches(parentId: string, conv: Conversation): Promise<boolean> {
  if (conv.kind !== 'direct' || !conv.userA || !conv.userB) return false;
  const pair = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(inArray(users.id, [conv.userA, conv.userB]));
  const pupil = pair.find((p) => p.role === 'student');
  const adult = pair.find((p) => p.role === 'teacher' || p.role === 'admin');
  return Boolean(pupil && adult && (await isParentOf(parentId, pupil.id)));
}

/**
 * The private folder is open for this person right now — on this device: its password was typed within the auto-lock
 * time in this very sign-in session (services/chat-privacy.ts). Anything else (the bot, another device) — closed.
 */
async function unlocked(actor: Actor): Promise<boolean> {
  if (!actor.sessionId) return false;
  const [u] = await db.select({ until: chatUnlocks.unlockedUntil, session: chatUnlocks.unlockedSession }).from(chatUnlocks).where(eq(chatUnlocks.userId, actor.id)).limit(1);
  return Boolean(u?.until && u.until.getTime() > Date.now() && u.session === actor.sessionId);
}

async function access(actor: Actor, conversationId: string): Promise<Access> {
  const conv = await db.query.chatConversations.findFirst({ where: eq(chatConversations.id, conversationId) });
  // Not a participant: the same answer as "no such conversation" — ids are not to be probed.
  if (!conv) throw notFound('Suhbat topilmadi');
  if (conv.kind === 'class' && conv.classId) await syncMyClassChats(actor, conv.classId);
  const me = await db.query.chatParticipants.findFirst({ where: and(eq(chatParticipants.conversationId, conv.id), eq(chatParticipants.userId, actor.id)) });
  if (me && !me.leftAt) {
    if (me.hiddenAt && !(await unlocked(actor))) throw new AppError(423, 'chat_locked', 'Bu maxfiy chat — ochish uchun lupani bosib kod kiriting');
    return { conv, me, readOnly: false };
  }
  if (actor.role === 'parent' && (await parentWatches(actor.id, conv))) return { conv, me: null, readOnly: true };
  throw notFound('Suhbat topilmadi');
}

/**
 * Child safety: a «group» of one member of staff and one pupil would be a private chat that the pupil's parents
 * cannot see (a private chat between them is open to the parents). Such a group is not made, and one that shrinks
 * to those two stops taking messages.
 */
const PAIR_TEXT = 'Ustoz va bitta o‘quvchi guruhda emas, shaxsiy suhbatda yozishadi — uni o‘quvchining ota-onasi ko‘ra oladi';
const staffAndOnePupil = (roles: UserRole[]) => roles.length === 2 && roles.includes('student') && roles.some((r) => isStaff(r));

async function activeRoles(conversationId: string): Promise<UserRole[]> {
  const rows = await db
    .select({ role: users.role })
    .from(chatParticipants)
    .innerJoin(users, eq(users.id, chatParticipants.userId))
    .where(and(eq(chatParticipants.conversationId, conversationId), isNull(chatParticipants.leftAt)));
  return rows.map((r) => r.role);
}

/** May the actor write here now? The reason, if not (shown instead of the message box). */
async function writeBlock(actor: Actor, acc: Access): Promise<string | null> {
  if (acc.readOnly || !acc.me) return 'Bu farzandingizning yozishmasi — faqat ko‘rish uchun';
  const ban = await activeBan(actor.id);
  if (ban) return `Chatda yozish ${ban.toLocaleDateString('uz-UZ')} gacha cheklangan (moderator qarori)`;
  if (acc.conv.kind === 'direct') {
    const otherId = acc.conv.userA === actor.id ? acc.conv.userB! : acc.conv.userA!;
    const [me, other] = await Promise.all([person(actor.id), person(otherId)]);
    if (!me || !other || !(await mayChat(me, other))) return 'Bu suhbatga endi yozib bo‘lmaydi (bog‘lanish yoki hisob o‘zgargan)';
    const b = await blockedEitherWay(actor.id, otherId);
    if (b.byMe) return 'Siz bu foydalanuvchini bloklagansiz';
    if (b.byThem) return 'Bu foydalanuvchiga yozib bo‘lmaydi';
  }
  if (acc.conv.kind === 'group' && staffAndOnePupil(await activeRoles(acc.conv.id))) return PAIR_TEXT;
  if (acc.conv.kind === 'group' && acc.conv.settings?.onlyAdmins && acc.me?.role === 'member') return 'Bu guruhda faqat egasi va administratorlar yozadi';
  return null;
}

async function assertCanWrite(actor: Actor, acc: Access) {
  const reason = await writeBlock(actor, acc);
  if (reason) throw new AppError(acc.readOnly ? 403 : 403, acc.readOnly ? 'read_only' : 'cannot_write', reason);
}

/** The people who get this conversation's live updates (active members; a direct conversation's two people). */
async function members(conversationId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: chatParticipants.userId })
    .from(chatParticipants)
    .where(and(eq(chatParticipants.conversationId, conversationId), isNull(chatParticipants.leftAt)));
  return rows.map((r) => r.userId);
}

function publish(ids: string[], data: Record<string, string | number | boolean | null>) {
  if (ids.length) void publishToUsers(ids, 'chat', data);
}

// ---------------------------------------------------------------- contacts

/** People the actor may start a conversation with (optionally filtered by name or @username), with an "about" line. */
export async function chatContacts(actor: Actor, query?: string | null): Promise<ChatContact[]> {
  const q = (query ?? '').trim().replace(/^@/, '').slice(0, 60);
  // Name, @username or login (a pupil's «ID»: ism.familiya) — a prefix; the chat rules still decide who is listed.
  const prefix = `${q.toLowerCase().replace(/[%_\\]/g, '')}%`;
  const nameFilter = q ? or(matchAny([users.fullName], q), sql`${users.username} ilike ${prefix}`, sql`${users.login} ilike ${prefix}`) : undefined;
  const found = new Map<string, ChatContact>();
  const add = (p: { id: string; fullName: string; role: UserRole; avatarFileId?: string | null; username?: string | null }, about: string | null) => {
    if (p.id === actor.id) return;
    const prev = found.get(p.id);
    if (prev) {
      if (about && !prev.about?.includes(about)) prev.about = prev.about ? `${prev.about}; ${about}` : about;
      return;
    }
    found.set(p.id, { id: p.id, fullName: p.fullName, role: p.role, about, conversationId: null, avatarFileId: p.avatarFileId ?? null, username: p.username ?? null });
  };
  const cols = { id: users.id, fullName: users.fullName, role: users.role, avatarFileId: users.avatarFileId, username: users.username };
  const people = (roles: Role[], limit = CONTACTS_LIMIT) =>
    db
      .select(cols)
      .from(users)
      .where(and(inArray(users.role, roles), eq(users.isActive, true), ne(users.id, actor.id), nameFilter))
      .orderBy(users.fullName)
      .limit(limit);
  const kid = alias(users, 'kid');

  if (actor.role === 'parent') {
    // Their children, and the teachers of each linked child's class: the class teacher and every subject teacher there.
    const kids = await db
      .select({ ...cols, classId: studentProfiles.classId, className: classes.name, homeroom: classes.homeroomTeacherId })
      .from(parentLinks)
      .innerJoin(users, eq(users.id, parentLinks.studentId))
      .leftJoin(studentProfiles, eq(studentProfiles.userId, parentLinks.studentId))
      .leftJoin(classes, eq(classes.id, studentProfiles.classId))
      .where(and(eq(parentLinks.parentId, actor.id), eq(users.isActive, true)));
    for (const k of kids) if (!q || k.fullName.toLowerCase().includes(q.toLowerCase())) add(k, `Farzandingiz${k.className ? ` (${k.className})` : ''}`);
    const classIds = [...new Set(kids.map((k) => k.classId).filter((x): x is string => Boolean(x)))];
    const teaching = classIds.length
      ? await db
          .select({ teacherId: teachingAssignments.teacherId, classId: teachingAssignments.classId, subject: subjects.name })
          .from(teachingAssignments)
          .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
          .where(inArray(teachingAssignments.classId, classIds))
      : [];
    const teacherIds = [...new Set([...teaching.map((t) => t.teacherId), ...kids.map((k) => k.homeroom).filter((x): x is string => Boolean(x))])];
    const teachers = teacherIds.length
      ? await db
          .select(cols)
          .from(users)
          .where(and(inArray(users.id, teacherIds), eq(users.isActive, true), nameFilter))
      : [];
    const byId = new Map(teachers.map((t) => [t.id, t]));
    for (const k of kids) {
      const first = firstName(k.fullName);
      if (k.homeroom && byId.has(k.homeroom)) add(byId.get(k.homeroom)!, `${first} — sinf rahbari (${k.className})`);
      for (const t of teaching.filter((x) => x.classId === k.classId)) if (byId.has(t.teacherId)) add(byId.get(t.teacherId)!, `${first} — ${t.subject}`);
    }
    for (const p of await people(['admin'])) add(p, 'Ma’muriyat');
  } else if (actor.role === 'teacher') {
    // Pupils and parents of the classes this teacher teaches or leads; colleagues; the administration.
    const mine = sql`(${classes.homeroomTeacherId} = ${actor.id} or exists (select 1 from ${teachingAssignments} ta where ta.class_id = ${classes.id} and ta.teacher_id = ${actor.id}))`;
    const pupils = await db
      .selectDistinct({ ...cols, className: classes.name })
      .from(classes)
      .innerJoin(studentProfiles, eq(studentProfiles.classId, classes.id))
      .innerJoin(users, eq(users.id, studentProfiles.userId))
      .where(and(eq(users.isActive, true), nameFilter, mine))
      .orderBy(classes.name, users.fullName)
      .limit(CONTACTS_LIMIT * 3);
    for (const p of pupils) add(p, `O‘quvchi (${p.className})`);
    const parents = await db
      .selectDistinct({ ...cols, child: kid.fullName, className: classes.name })
      .from(classes)
      .innerJoin(studentProfiles, eq(studentProfiles.classId, classes.id))
      .innerJoin(parentLinks, eq(parentLinks.studentId, studentProfiles.userId))
      .innerJoin(users, eq(users.id, parentLinks.parentId))
      .innerJoin(kid, eq(kid.id, studentProfiles.userId))
      .where(and(eq(users.isActive, true), eq(kid.isActive, true), nameFilter, mine))
      .orderBy(classes.name, users.fullName)
      .limit(CONTACTS_LIMIT * 3);
    for (const p of parents) add(p, `${p.child} (${p.className}) ota-onasi`);
    for (const p of await people(['admin'])) add(p, 'Ma’muriyat');
    for (const p of await people(['teacher'])) add(p, 'O‘qituvchi');
  } else if (actor.role === 'student') {
    // Classmates first, then the other pupils of the same age group (2–7 or 8–11); the pupil's teachers, parents and
    // the administration. A 1st-grader has no other pupils here.
    const [me] = await db
      .select({ classId: studentProfiles.classId, grade: classes.gradeLevel })
      .from(studentProfiles)
      .leftJoin(classes, eq(classes.id, studentProfiles.classId))
      .where(eq(studentProfiles.userId, actor.id))
      .limit(1);
    const band = bandOf(me?.grade);
    const pupils = band
      ? await db
          .select({ ...cols, classId: studentProfiles.classId, className: classes.name })
          .from(users)
          .innerJoin(studentProfiles, eq(studentProfiles.userId, users.id))
          .innerJoin(classes, eq(classes.id, studentProfiles.classId))
          .where(and(eq(users.role, 'student'), eq(users.isActive, true), ne(users.id, actor.id), nameFilter, sql`${classes.gradeLevel} between ${BAND_GRADES[band][0]} and ${BAND_GRADES[band][1]}`))
          .orderBy(sql`(${studentProfiles.classId} is not distinct from ${me?.classId ?? null}) desc`, classes.name, users.fullName)
          .limit(CONTACTS_LIMIT * 2)
      : [];
    for (const p of pupils) add(p, p.classId && p.classId === me?.classId ? `Sinfdosh (${p.className})` : `O‘quvchi${p.className ? ` (${p.className})` : ''}`);
    if (me?.classId) {
      const [cls] = await db.select({ homeroom: classes.homeroomTeacherId }).from(classes).where(eq(classes.id, me.classId)).limit(1);
      const teaching = await db
        .select({ teacherId: teachingAssignments.teacherId, subject: subjects.name })
        .from(teachingAssignments)
        .innerJoin(subjects, eq(subjects.id, teachingAssignments.subjectId))
        .where(eq(teachingAssignments.classId, me.classId));
      const ids = [...new Set([...teaching.map((t) => t.teacherId), ...(cls?.homeroom ? [cls.homeroom] : [])])];
      const teachers = ids.length
        ? await db
            .select(cols)
            .from(users)
            .where(and(inArray(users.id, ids), eq(users.isActive, true), nameFilter))
        : [];
      for (const t of teachers) {
        if (t.id === cls?.homeroom) add(t, 'Sinf rahbari');
        for (const s of teaching.filter((x) => x.teacherId === t.id)) add(t, `Ustoz — ${s.subject}`);
      }
    }
    const parents = await db
      .select(cols)
      .from(parentLinks)
      .innerJoin(users, eq(users.id, parentLinks.parentId))
      .where(and(eq(parentLinks.studentId, actor.id), eq(users.isActive, true), nameFilter));
    for (const p of parents) add(p, 'Ota-onangiz');
    for (const p of await people(['admin'])) add(p, 'Ma’muriyat');
  } else {
    for (const p of await people(['admin', 'teacher', 'parent', 'student'], CONTACTS_LIMIT * 2)) {
      add(p, { admin: 'Ma’muriyat', teacher: 'O‘qituvchi', parent: 'Ota-ona', student: 'O‘quvchi', super_admin: '' }[p.role] || null);
    }
  }

  const blocked = await db.select({ id: chatBlocks.blockedId }).from(chatBlocks).where(eq(chatBlocks.userId, actor.id));
  const blockedIds = new Set(blocked.map((b) => b.id));
  const list = [...found.values()].filter((c) => !blockedIds.has(c.id)).slice(0, CONTACTS_LIMIT * 2);
  if (list.length) {
    const existing = await db
      .select({ id: chatConversations.id, a: chatConversations.userA, b: chatConversations.userB })
      .from(chatConversations)
      .where(
        or(
          and(
            eq(chatConversations.userA, actor.id),
            inArray(
              chatConversations.userB,
              list.map((c) => c.id),
            ),
          ),
          and(
            eq(chatConversations.userB, actor.id),
            inArray(
              chatConversations.userA,
              list.map((c) => c.id),
            ),
          ),
        ),
      );
    for (const c of existing) {
      const other = c.a === actor.id ? c.b : c.a;
      const contact = list.find((x) => x.id === other);
      if (contact) contact.conversationId = c.id;
    }
  }
  return list;
}

// ---------------------------------------------------------------- private conversations and groups

/** Open (or create) the private conversation with `otherId`. */
export async function startConversation(actor: Actor, otherId: string): Promise<{ id: string; created: boolean }> {
  const [me, other] = await Promise.all([person(actor.id), person(otherId)]);
  if (!me || !other) throw notFound('Foydalanuvchi topilmadi');
  if (!(await mayChat(me, other))) throw forbidden('Bu foydalanuvchiga yozish mumkin emas');
  const [userA, userB] = pair(me.id, other.id);
  const existing = await db.query.chatConversations.findFirst({ where: and(eq(chatConversations.userA, userA), eq(chatConversations.userB, userB)) });
  if (existing) {
    // A person who had hidden it and has no code open does not get it back silently: it simply opens.
    return { id: existing.id, created: false };
  }
  const b = await blockedEitherWay(me.id, other.id);
  if (b.byMe || b.byThem) throw forbidden(b.byMe ? 'Siz bu foydalanuvchini bloklagansiz' : 'Bu foydalanuvchiga yozish mumkin emas');
  await rateLimit('conversation', actor.id);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(chatConversations).values({ kind: 'direct', userA, userB, createdBy: actor.id }).onConflictDoNothing().returning({ id: chatConversations.id });
    const id = row?.id ?? (await tx.query.chatConversations.findFirst({ where: and(eq(chatConversations.userA, userA), eq(chatConversations.userB, userB)) }))!.id;
    await tx
      .insert(chatParticipants)
      .values([
        { conversationId: id, userId: userA },
        { conversationId: id, userId: userB },
      ])
      .onConflictDoNothing();
    return { id, created: Boolean(row) };
  });
}

async function systemMessage(tx: Tx, conversationId: string, text: string) {
  const [m] = await tx
    .insert(chatMessages)
    .values({ conversationId, senderId: null, kind: 'system', body: clip(text, CHAT_MAX_LENGTH) })
    .returning({ createdAt: chatMessages.createdAt });
  await tx.update(chatConversations).set({ lastMessageAt: m!.createdAt }).where(eq(chatConversations.id, conversationId));
}

/** Everyone `actor` may add to a group: each must be someone they may write to, and nobody who blocked them. */
async function checkNewMembers(actor: Person, ids: string[]): Promise<Person[]> {
  const unique = [...new Set(ids)].filter((id) => id !== actor.id);
  const out: Person[] = [];
  for (const id of unique) {
    const p = await person(id);
    if (!p || !(await mayChat(actor, p))) throw forbidden(`${p?.fullName ?? 'Bu foydalanuvchi'}ni guruhga qo‘shib bo‘lmaydi`);
    const b = await blockedEitherWay(actor.id, p.id);
    if (b.byThem) throw forbidden(`${p.fullName}ni guruhga qo‘shib bo‘lmaydi`);
    out.push(p);
  }
  return out;
}

export const NEEDS_PERMISSION_TEXT = 'Boshqa sinf o‘quvchilari bilan guruh faqat ruxsat bilan ochiladi — «Ruxsat so‘rash» bilan so‘rov yuboring, maktab ma’muriyati ko‘rib chiqadi';
export const MIXED_AGES_TEXT = 'Turli yoshdagi (2–7 va 8–11-sinf) o‘quvchilar bilan guruh faqat maktab ma’muriyati ruxsati bilan ochiladi — «Ruxsat so‘rash» bilan so‘rov yuboring';

/**
 * Pupils in a group (child safety): never a 1st-grader (or a pupil with no class) with other pupils; the two age groups
 * (2–7 and 8–11) together only with the school administration's permission — an approved request, a group made (or
 * approved) by the administration, or the administration itself adding them. A pupil adding pupils — classmates only;
 * pupils of other classes need the permission too (a group request). Staff adding pupils of several classes of one age
 * group is the permission itself.
 */
async function checkGroupPupils(actor: Person, newIds: string[], existingIds: string[] = [], opts: { approved?: boolean; mixedAgesOk?: boolean } = {}): Promise<{ mixedAges: boolean }> {
  const ids = [...new Set([actor.id, ...newIds, ...existingIds])];
  const roles = await db.select({ id: users.id, role: users.role }).from(users).where(inArray(users.id, ids));
  const pupilIds = roles.filter((r) => r.role === 'student').map((r) => r.id);
  if (!pupilIds.length) return { mixedAges: false };
  const info = await pupilInfo(pupilIds);
  let mixedAges = false;
  if (pupilIds.length >= 2) {
    const bands = new Set(pupilIds.map((id) => info.get(id)?.band ?? null));
    if (bands.has(null)) throw forbidden('1-sinf (yoki sinfi yo‘q) o‘quvchi boshqa o‘quvchilar bilan guruhga qo‘shilmaydi');
    mixedAges = bands.size > 1;
    if (mixedAges && !opts.approved && !opts.mixedAgesOk && actor.role !== 'admin') throw new AppError(409, 'needs_permission', MIXED_AGES_TEXT);
  }
  if (actor.role === 'student' && !opts.approved) {
    const mine = info.get(actor.id)?.classId ?? null;
    const fresh = new Set(newIds);
    if (pupilIds.some((id) => fresh.has(id) && id !== actor.id && info.get(id)?.classId !== mine)) throw new AppError(409, 'needs_permission', NEEDS_PERMISSION_TEXT);
  }
  return { mixedAges };
}

type GroupInput = { title: string; memberIds: string[]; about?: string | null };

/** Title and about checked the same way for a group and a group request. */
export function groupText(input: GroupInput) {
  const title = cleanText(input.title ?? '').replace(/\s+/g, ' ');
  if (title.length < 1 || title.length > 80) throw badRequest('Guruh nomi 1–80 belgi bo‘lsin');
  const about = input.about ? cleanText(input.about).slice(0, 300) || null : null;
  if (!input.memberIds?.length) throw badRequest('Kamida bitta ishtirokchi tanlang');
  if (input.memberIds.length + 1 > GROUP_MAX_MEMBERS) throw badRequest(`Guruhda eng ko‘pi ${GROUP_MAX_MEMBERS} kishi bo‘ladi`);
  return { title, about };
}

/** Everything a new group must pass (also re-checked when an approved request turns into a group). */
export async function checkGroup(actor: Actor, input: GroupInput, opts: { approved?: boolean } = {}) {
  const { title, about } = groupText(input);
  const me = await person(actor.id);
  if (!me) throw notFound('Foydalanuvchi topilmadi');
  const people = await checkNewMembers(me, input.memberIds);
  if (!people.length) throw badRequest('Kamida bitta ishtirokchi tanlang');
  if (staffAndOnePupil([me.role, ...people.map((p) => p.role)])) throw badRequest(PAIR_TEXT, 'use_direct_chat');
  const { mixedAges } = await checkGroupPupils(
    me,
    people.map((p) => p.id),
    [],
    opts,
  );
  return { me, people, title, about, mixedAges };
}

export async function createGroup(actor: Actor, input: GroupInput, opts: { approvedBy?: { id: string; fullName: string } } = {}) {
  if ((await activeBan(actor.id)) !== null) throw forbidden('Chatda yozish vaqtincha cheklangan');
  const { me, people, title, about, mixedAges } = await checkGroup(actor, input, { approved: Boolean(opts.approvedBy) });
  if (!opts.approvedBy) await rateLimit('group', actor.id);
  // Made with the administration's permission (or by it, with both age groups): later additions keep that permission.
  const approvedBy = opts.approvedBy?.id ?? (mixedAges && me.role === 'admin' ? me.id : null);
  const settings: GroupSettings = approvedBy ? { approved: { by: approvedBy, at: new Date().toISOString() } } : {};
  const id = await db.transaction(async (tx) => {
    const [row] = await tx.insert(chatConversations).values({ kind: 'group', title, about, createdBy: actor.id, settings }).returning({ id: chatConversations.id });
    await tx
      .insert(chatParticipants)
      .values([{ conversationId: row!.id, userId: actor.id, role: 'owner' }, ...people.map((p) => ({ conversationId: row!.id, userId: p.id, role: 'member' as const }))]);
    await systemMessage(tx, row!.id, `${me.fullName} «${title}» guruhini yaratdi`);
    if (opts.approvedBy) await systemMessage(tx, row!.id, `Maktab ma’muriyati ruxsati bilan (${opts.approvedBy.fullName})`);
    await audit(tx, actor.id, 'chat.group.create', 'chat_conversation', row!.id, { members: people.length + 1, approvedBy: opts.approvedBy?.id ?? null });
    return row!.id;
  });
  publish([actor.id, ...people.map((p) => p.id)], { c: id });
  return { id };
}

async function groupAdmin(actor: Actor, conversationId: string): Promise<Access> {
  const acc = await access(actor, conversationId);
  if (acc.conv.kind !== 'group') throw badRequest(acc.conv.kind === 'class' ? 'Sinf chatining a’zolarini maktab boshqaradi' : 'Bu guruh emas');
  if (!acc.me || (acc.me.role !== 'owner' && acc.me.role !== 'admin')) throw forbidden('Buni faqat guruh egasi yoki administratori qila oladi');
  return acc;
}

export async function updateGroup(actor: Actor, conversationId: string, input: { title?: string; about?: string | null; onlyAdmins?: boolean; membersAdd?: boolean }) {
  const acc = await groupAdmin(actor, conversationId);
  const set: Partial<Conversation> = {};
  const rules: string[] = [];
  if (input.onlyAdmins !== undefined || input.membersAdd !== undefined) {
    const next: GroupSettings = { ...(acc.conv.settings ?? {}) };
    if (input.onlyAdmins !== undefined && Boolean(next.onlyAdmins) !== input.onlyAdmins) {
      next.onlyAdmins = input.onlyAdmins;
      rules.push(input.onlyAdmins ? 'endi guruhda faqat egasi va administratorlar yozadi' : 'endi guruhda hamma a’zolar yozadi');
    }
    if (input.membersAdd !== undefined && Boolean(next.membersAdd) !== input.membersAdd) {
      next.membersAdd = input.membersAdd;
      rules.push(input.membersAdd ? 'a’zolar ham odam qo‘sha oladi' : 'odamni faqat egasi va administratorlar qo‘shadi');
    }
    if (rules.length) set.settings = next;
  }
  if (input.title !== undefined) {
    const title = cleanText(input.title).replace(/\s+/g, ' ');
    if (title.length < 1 || title.length > 80) throw badRequest('Guruh nomi 1–80 belgi bo‘lsin');
    set.title = title;
  }
  if (input.about !== undefined) set.about = input.about ? cleanText(input.about).slice(0, 300) || null : null;
  if (!Object.keys(set).length) return;
  const me = await person(actor.id);
  await db.transaction(async (tx) => {
    await tx.update(chatConversations).set(set).where(eq(chatConversations.id, acc.conv.id));
    if (set.title && set.title !== acc.conv.title) await systemMessage(tx, acc.conv.id, `${me?.fullName ?? 'Administrator'} guruh nomini «${set.title}» deb o‘zgartirdi`);
    if (rules.length) await systemMessage(tx, acc.conv.id, `${me?.fullName ?? 'Administrator'}: ${rules.join('; ')}`);
  });
  publish(await members(acc.conv.id), { c: acc.conv.id });
}

export async function addMembers(actor: Actor, conversationId: string, userIds: string[]) {
  const acc = await access(actor, conversationId);
  if (acc.conv.kind !== 'group') throw badRequest(acc.conv.kind === 'class' ? 'Sinf chatining a’zolarini maktab boshqaradi' : 'Bu guruh emas');
  const runsIt = acc.me?.role === 'owner' || acc.me?.role === 'admin';
  if (!acc.me || (!runsIt && !acc.conv.settings?.membersAdd)) throw forbidden('Bu guruhga faqat egasi yoki administratorlar odam qo‘sha oladi');
  const me = await person(actor.id);
  if (!me) throw notFound('Foydalanuvchi topilmadi');
  return addPeople(acc.conv, me, userIds);
}

/**
 * People join a group as `by` adds them (a member, or the maker of an invite link): each must be someone `by` may write
 * to, nobody who blocked `by`, and the group's pupils must pass the age and class rules (a group made with the
 * administration's permission keeps it for both age groups). A pupil in the group: nobody may keep it hidden.
 */
async function addPeople(conv: Conversation, by: Person, userIds: string[], via: 'add' | 'invite' = 'add') {
  const people = await checkNewMembers(by, userIds);
  const current = await members(conv.id);
  const fresh = people.filter((p) => !current.includes(p.id));
  if (!fresh.length) return { added: 0 };
  await checkGroupPupils(
    by,
    fresh.map((p) => p.id),
    current,
    { mixedAgesOk: Boolean(conv.settings?.approved) },
  );
  if (current.length + fresh.length > GROUP_MAX_MEMBERS) throw badRequest(`Guruhda eng ko‘pi ${GROUP_MAX_MEMBERS} kishi bo‘ladi`);
  const names = fresh.map((p) => p.fullName).join(', ');
  await db.transaction(async (tx) => {
    for (const p of fresh) {
      await tx
        .insert(chatParticipants)
        .values({ conversationId: conv.id, userId: p.id, role: 'member' })
        .onConflictDoUpdate({ target: [chatParticipants.conversationId, chatParticipants.userId], set: { leftAt: null, role: 'member', joinedAt: sql`now()`, hiddenAt: null } });
    }
    // Pupils and grown-ups together now: nobody may keep it in a private folder any more.
    const [mix] = await tx
      .select({ pupils: sql<number>`count(*) filter (where ${users.role} = 'student')::int`, others: sql<number>`count(*) filter (where ${users.role} <> 'student')::int` })
      .from(chatParticipants)
      .innerJoin(users, eq(users.id, chatParticipants.userId))
      .where(and(eq(chatParticipants.conversationId, conv.id), isNull(chatParticipants.leftAt)));
    if ((mix?.pupils ?? 0) > 0 && (mix?.others ?? 0) > 0) await tx.update(chatParticipants).set({ hiddenAt: null }).where(eq(chatParticipants.conversationId, conv.id));
    await systemMessage(tx, conv.id, via === 'invite' ? `${names} havola orqali guruhga qo‘shildi` : `${by.fullName} guruhga qo‘shdi: ${names}`);
  });
  publish([...current, ...fresh.map((p) => p.id)], { c: conv.id });
  return { added: fresh.length };
}

// ---------------------------------------------------------------- a group's photo and invite links

/** A group's photo: the owner and administrators (JPG, PNG or WEBP checked by content; place and camera data removed). */
export async function setGroupPhoto(actor: Actor, conversationId: string, upload: UploadInput | null) {
  const acc = await groupAdmin(actor, conversationId);
  const [old] = acc.conv.photoFileId ? await db.select({ id: files.id, key: files.storageKey }).from(files).where(eq(files.id, acc.conv.photoFileId)).limit(1) : [];
  const who = (await person(actor.id))?.fullName ?? 'Administrator';
  if (upload) {
    const prepared = prepareChatUpload(upload, 'image');
    if (prepared.mime === 'image/gif') throw badRequest('Guruh rasmi uchun JPG, PNG yoki WEBP yuboring', 'file_type');
    await withPreparedFiles(actor.id, 'avatar', [prepared], async (tx, rows) => {
      await tx.update(chatConversations).set({ photoFileId: rows[0]!.id }).where(eq(chatConversations.id, acc.conv.id));
      if (old) await tx.delete(files).where(eq(files.id, old.id));
      await systemMessage(tx, acc.conv.id, `${who} guruh rasmini yangiladi`);
    });
  } else {
    if (!old) return { photoFileId: null };
    await db.transaction(async (tx) => {
      await tx.update(chatConversations).set({ photoFileId: null }).where(eq(chatConversations.id, acc.conv.id));
      await tx.delete(files).where(eq(files.id, old.id));
      await systemMessage(tx, acc.conv.id, `${who} guruh rasmini olib tashladi`);
    });
  }
  if (old?.key) await deleteStored(old.key).catch(() => undefined);
  publish(await members(acc.conv.id), { c: acc.conv.id });
  const [now] = await db.select({ photoFileId: chatConversations.photoFileId }).from(chatConversations).where(eq(chatConversations.id, acc.conv.id)).limit(1);
  return { photoFileId: now?.photoFileId ?? null };
}

/** A group's photo is for the group's people (null — the file is no group's photo). */
export async function canReadGroupPhoto(actor: Actor, fileId: string): Promise<boolean | null> {
  const [c] = await db.select({ id: chatConversations.id }).from(chatConversations).where(eq(chatConversations.photoFileId, fileId)).limit(1);
  if (!c) return null;
  try {
    await access(actor, c.id);
    return true;
  } catch {
    return false;
  }
}

export const INVITE_DAYS = [1, 7, 30] as const;
const INVITES_ACTIVE_MAX = 10;
const NO_INVITE = 'Havola noto‘g‘ri, muddati o‘tgan yoki bekor qilingan';
const inviteHash = (token: string) => sha256(`chat-invite:${token}`);

/** A new invite link (owner and administrators): shown once — only its hash is kept. */
export async function createInvite(actor: Actor, conversationId: string, days: number) {
  const acc = await groupAdmin(actor, conversationId);
  if (!(INVITE_DAYS as readonly number[]).includes(days)) throw badRequest(`Muddat: ${INVITE_DAYS.join(', ')} kun`);
  const active = await db.$count(chatInvites, and(eq(chatInvites.conversationId, acc.conv.id), isNull(chatInvites.revokedAt), gt(chatInvites.expiresAt, new Date())));
  if (active >= INVITES_ACTIVE_MAX) throw badRequest(`Faol havolalar ko‘p (${INVITES_ACTIVE_MAX} ta) — keraksizini bekor qiling`);
  const token = randomBytes(18).toString('base64url');
  const expiresAt = new Date(Date.now() + days * 86_400_000);
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(chatInvites)
      .values({ conversationId: acc.conv.id, tokenHash: inviteHash(token), createdBy: actor.id, expiresAt })
      .returning({ id: chatInvites.id });
    await audit(tx, actor.id, 'chat.invite.create', 'chat_conversation', acc.conv.id, { days });
    return row!.id;
  });
  return { id, token, expiresAt };
}

/** The group's links (owner and administrators) — never the token itself. */
export async function listInvites(actor: Actor, conversationId: string) {
  const acc = await groupAdmin(actor, conversationId);
  const rows = await db
    .select({ id: chatInvites.id, createdAt: chatInvites.createdAt, expiresAt: chatInvites.expiresAt, uses: chatInvites.uses, revokedAt: chatInvites.revokedAt, madeBy: users.fullName })
    .from(chatInvites)
    .innerJoin(users, eq(users.id, chatInvites.createdBy))
    .where(eq(chatInvites.conversationId, acc.conv.id))
    .orderBy(desc(chatInvites.createdAt))
    .limit(30);
  const now = Date.now();
  return { items: rows.map((r) => ({ ...r, active: !r.revokedAt && r.expiresAt.getTime() > now })) };
}

export async function revokeInvite(actor: Actor, conversationId: string, inviteId: string) {
  const acc = await groupAdmin(actor, conversationId);
  const done = await db.transaction(async (tx) => {
    const rows = await tx
      .update(chatInvites)
      .set({ revokedAt: new Date() })
      .where(and(eq(chatInvites.id, inviteId), eq(chatInvites.conversationId, acc.conv.id), isNull(chatInvites.revokedAt)))
      .returning({ id: chatInvites.id });
    if (rows.length) await audit(tx, actor.id, 'chat.invite.revoke', 'chat_conversation', acc.conv.id, { inviteId });
    return rows.length > 0;
  });
  if (!done) throw notFound('Havola topilmadi yoki allaqachon bekor qilingan');
}

/** A usable link: not revoked, not expired, a group's, and its maker still runs the group. */
async function inviteByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) throw notFound(NO_INVITE);
  const [inv] = await db
    .select()
    .from(chatInvites)
    .where(eq(chatInvites.tokenHash, inviteHash(token)))
    .limit(1);
  if (!inv || inv.revokedAt || inv.expiresAt.getTime() <= Date.now()) throw notFound(NO_INVITE);
  const conv = await db.query.chatConversations.findFirst({ where: eq(chatConversations.id, inv.conversationId) });
  const maker = await db.query.chatParticipants.findFirst({ where: and(eq(chatParticipants.conversationId, inv.conversationId), eq(chatParticipants.userId, inv.createdBy)) });
  if (!conv || conv.kind !== 'group' || !maker || maker.leftAt || (maker.role !== 'owner' && maker.role !== 'admin')) throw notFound(NO_INVITE);
  return { inv, conv };
}

/** What a link leads to — before joining: the group's name, description and size. */
export async function previewInvite(actor: Actor, token: string) {
  const { conv } = await inviteByToken(token);
  const ids = await members(conv.id);
  const joined = ids.includes(actor.id);
  return { title: conv.title ?? 'Guruh', about: conv.about, membersCount: ids.length, joined, conversationId: joined ? conv.id : null };
}

/** Join by a link: as if its maker added this person — every chat rule applies (who with whom, ages, classes). */
export async function joinByInvite(actor: Actor, token: string) {
  const { inv, conv } = await inviteByToken(token);
  if ((await activeBan(actor.id)) !== null) throw forbidden('Chatda yozish vaqtincha cheklangan');
  if ((await members(conv.id)).includes(actor.id)) return { id: conv.id, joined: false };
  const [maker, me] = await Promise.all([person(inv.createdBy), person(actor.id)]);
  if (!maker || !me || !(await mayChat(maker, me))) throw forbidden('Bu guruhga qo‘shila olmaysiz — maktab chat qoidalari bunga ruxsat bermaydi');
  try {
    await addPeople(conv, maker, [actor.id], 'invite');
  } catch (err) {
    if (err instanceof AppError && err.code === 'needs_permission') throw new AppError(409, 'needs_permission', 'Bu guruhga qo‘shilish uchun maktab ma’muriyati ruxsati kerak');
    throw err;
  }
  await db.transaction(async (tx) => {
    await tx
      .update(chatInvites)
      .set({ uses: sql`${chatInvites.uses} + 1` })
      .where(eq(chatInvites.id, inv.id));
    await audit(tx, actor.id, 'chat.invite.join', 'chat_conversation', conv.id, { inviteId: inv.id });
  });
  return { id: conv.id, joined: true };
}

/** Remove a member (owner/admins), or leave the group yourself. The last owner leaving hands the group on. */
export async function removeMember(actor: Actor, conversationId: string, userId: string) {
  const self = userId === actor.id;
  const acc = self ? await access(actor, conversationId) : await groupAdmin(actor, conversationId);
  if (acc.conv.kind !== 'group') throw badRequest(acc.conv.kind === 'class' ? 'Sinf chatidan chiqib bo‘lmaydi — u sinf bilan birga' : 'Bu guruh emas');
  if (!acc.me) throw notFound('Suhbat topilmadi');
  const target = await db.query.chatParticipants.findFirst({ where: and(eq(chatParticipants.conversationId, acc.conv.id), eq(chatParticipants.userId, userId)) });
  if (!target || target.leftAt) throw notFound('Bu kishi guruhda emas');
  if (!self && (target.role === 'owner' || (target.role === 'admin' && acc.me.role !== 'owner'))) throw forbidden('Guruh egasini yoki boshqa administratorni faqat egasi chiqara oladi');
  const [me, who] = await Promise.all([person(actor.id), person(userId)]);
  const before = await members(acc.conv.id);
  await db.transaction(async (tx) => {
    await tx
      .update(chatParticipants)
      .set({ leftAt: sql`now()`, role: 'member', pinnedAt: null, hiddenAt: null })
      .where(and(eq(chatParticipants.conversationId, acc.conv.id), eq(chatParticipants.userId, userId)));
    if (target.role === 'owner') {
      // Hand the group on: an administrator first, else the longest-standing member.
      const [next] = await tx
        .select({ userId: chatParticipants.userId })
        .from(chatParticipants)
        .where(and(eq(chatParticipants.conversationId, acc.conv.id), isNull(chatParticipants.leftAt)))
        .orderBy(sql`(${chatParticipants.role} = 'admin') desc`, chatParticipants.joinedAt)
        .limit(1);
      if (next) {
        await tx
          .update(chatParticipants)
          .set({ role: 'owner' })
          .where(and(eq(chatParticipants.conversationId, acc.conv.id), eq(chatParticipants.userId, next.userId)));
      }
    }
    await systemMessage(tx, acc.conv.id, self ? `${who?.fullName ?? 'Foydalanuvchi'} guruhdan chiqdi` : `${me?.fullName ?? 'Administrator'} ${who?.fullName ?? 'foydalanuvchi'}ni guruhdan chiqardi`);
  });
  publish(before, { c: acc.conv.id });
}

export async function setMemberRole(actor: Actor, conversationId: string, userId: string, role: 'admin' | 'member') {
  const acc = await groupAdmin(actor, conversationId);
  if (acc.me?.role !== 'owner') throw forbidden('Administratorlarni faqat guruh egasi tayinlaydi');
  if (userId === actor.id) throw badRequest('O‘z rolingizni o‘zgartirib bo‘lmaydi');
  const target = await db.query.chatParticipants.findFirst({ where: and(eq(chatParticipants.conversationId, acc.conv.id), eq(chatParticipants.userId, userId)) });
  if (!target || target.leftAt) throw notFound('Bu kishi guruhda emas');
  await db
    .update(chatParticipants)
    .set({ role })
    .where(and(eq(chatParticipants.conversationId, acc.conv.id), eq(chatParticipants.userId, userId)));
  publish(await members(acc.conv.id), { c: acc.conv.id });
}

/** A group's or class chat's members (for the info panel), administrators first. */
export async function listMembers(actor: Actor, conversationId: string) {
  const acc = await access(actor, conversationId);
  if (acc.conv.kind === 'direct') throw badRequest('Bu shaxsiy suhbat');
  const rows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      role: users.role,
      avatarFileId: users.avatarFileId,
      username: users.username,
      chatRole: chatParticipants.role,
      lastSeenAt: users.lastSeenAt,
      chatSettings: users.chatSettings,
    })
    .from(chatParticipants)
    .innerJoin(users, eq(users.id, chatParticipants.userId))
    .where(and(eq(chatParticipants.conversationId, acc.conv.id), isNull(chatParticipants.leftAt)))
    .orderBy(sql`case ${chatParticipants.role} when 'owner' then 0 when 'admin' then 1 else 2 end`, users.fullName)
    .limit(GROUP_MAX_MEMBERS + 50);
  return { items: rows.map(({ chatSettings: _s, ...r }) => ({ ...r, ...seenOf({ ...r, chatSettings: _s }) })), myRole: acc.me?.role ?? null };
}

// ---------------------------------------------------------------- the list

type ListOptions = { all?: boolean };

/**
 * The actor's conversations, the latest first. `all` — every kind (groups, class chats, a parent's read-only view of
 * their child's conversations with staff); without it, private conversations only (as older apps expect).
 */
export async function listConversations(actor: Actor, opts: ListOptions = {}) {
  if (opts.all) await syncMyClassChats(actor);
  const open = await unlocked(actor);
  const rows = await db
    .select({
      id: chatConversations.id,
      kind: chatConversations.kind,
      title: chatConversations.title,
      photoFileId: chatConversations.photoFileId,
      classId: chatConversations.classId,
      userA: chatConversations.userA,
      userB: chatConversations.userB,
      lastMessageAt: chatConversations.lastMessageAt,
      createdAt: chatConversations.createdAt,
      muted: chatParticipants.muted,
      lastReadAt: chatParticipants.lastReadAt,
      role: chatParticipants.role,
      pinnedAt: chatParticipants.pinnedAt,
      archivedAt: chatParticipants.archivedAt,
      hiddenAt: chatParticipants.hiddenAt,
    })
    .from(chatParticipants)
    .innerJoin(chatConversations, eq(chatConversations.id, chatParticipants.conversationId))
    .where(
      and(eq(chatParticipants.userId, actor.id), isNull(chatParticipants.leftAt), opts.all ? undefined : eq(chatConversations.kind, 'direct'), open ? undefined : isNull(chatParticipants.hiddenAt)),
    )
    .orderBy(desc(sql`coalesce(${chatConversations.lastMessageAt}, ${chatConversations.createdAt})`))
    .limit(300);

  // A parent also reads their children's private conversations with staff (read-only).
  type Watched = { id: string; userA: string | null; userB: string | null; lastMessageAt: Date | null; createdAt: Date };
  let watched: Watched[] = [];
  if (opts.all && actor.role === 'parent') {
    const kids = await db.select({ id: parentLinks.studentId }).from(parentLinks).where(eq(parentLinks.parentId, actor.id));
    const kidIds = kids.map((k) => k.id);
    if (kidIds.length) {
      const staff = alias(users, 'staff');
      const candidates = await db
        .select({ id: chatConversations.id, userA: chatConversations.userA, userB: chatConversations.userB, lastMessageAt: chatConversations.lastMessageAt, createdAt: chatConversations.createdAt })
        .from(chatConversations)
        .innerJoin(staff, or(eq(staff.id, chatConversations.userA), eq(staff.id, chatConversations.userB)))
        .where(
          and(
            eq(chatConversations.kind, 'direct'),
            or(inArray(chatConversations.userA, kidIds), inArray(chatConversations.userB, kidIds)),
            inArray(staff.role, ['teacher', 'admin']),
            isNotNull(chatConversations.lastMessageAt),
          ),
        )
        .limit(100);
      const mineIds = new Set(rows.map((r) => r.id));
      watched = candidates.filter((c) => !mineIds.has(c.id));
    }
  }

  const ids = [...rows.map((r) => r.id), ...watched.map((w) => w.id)];
  if (ids.length === 0) return { items: [], unread: 0 };
  const directIds = [...rows, ...watched].flatMap((r) => [r.userA, r.userB]).filter((x): x is string => Boolean(x) && x !== actor.id);
  const sender = alias(users, 'sender');
  const [people, last, unread, others, counts] = await Promise.all([
    directIds.length
      ? db
          .select({
            id: users.id,
            fullName: users.fullName,
            role: users.role,
            isActive: users.isActive,
            username: users.username,
            avatarFileId: users.avatarFileId,
            lastSeenAt: users.lastSeenAt,
            chatSettings: users.chatSettings,
          })
          .from(users)
          .where(inArray(users.id, directIds))
      : [],
    db
      .selectDistinctOn([chatMessages.conversationId], {
        conversationId: chatMessages.conversationId,
        id: chatMessages.id,
        senderId: chatMessages.senderId,
        senderName: sender.fullName,
        kind: chatMessages.kind,
        body: chatMessages.body,
        deletedAt: chatMessages.deletedAt,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .leftJoin(sender, eq(sender.id, chatMessages.senderId))
      .where(inArray(chatMessages.conversationId, ids))
      .orderBy(chatMessages.conversationId, desc(chatMessages.createdAt)),
    db
      .select({ conversationId: chatMessages.conversationId, n: sql<number>`count(*)::int` })
      .from(chatMessages)
      .innerJoin(chatParticipants, and(eq(chatParticipants.conversationId, chatMessages.conversationId), eq(chatParticipants.userId, actor.id)))
      .where(
        and(
          inArray(chatMessages.conversationId, ids),
          ne(chatMessages.kind, 'system'),
          or(isNull(chatMessages.senderId), ne(chatMessages.senderId, actor.id)),
          isNull(chatMessages.deletedAt),
          or(isNull(chatParticipants.lastReadAt), gt(chatMessages.createdAt, chatParticipants.lastReadAt)),
        ),
      )
      .groupBy(chatMessages.conversationId),
    db
      .select({
        conversationId: chatParticipants.conversationId,
        readAt: sql<string | null>`max(${chatParticipants.lastReadAt})::text`,
        deliveredAt: sql<string | null>`max(greatest(${chatParticipants.lastDeliveredAt}, ${chatParticipants.lastReadAt}))::text`,
      })
      .from(chatParticipants)
      .where(and(inArray(chatParticipants.conversationId, ids), ne(chatParticipants.userId, actor.id), isNull(chatParticipants.leftAt)))
      .groupBy(chatParticipants.conversationId),
    db
      .select({ conversationId: chatParticipants.conversationId, n: sql<number>`count(*)::int` })
      .from(chatParticipants)
      .where(and(inArray(chatParticipants.conversationId, ids), isNull(chatParticipants.leftAt)))
      .groupBy(chatParticipants.conversationId),
  ]);
  const pById = new Map(people.map((p) => [p.id, p]));
  const lastBy = new Map(last.map((m) => [m.conversationId, m]));
  const unreadBy = new Map(unread.map((u) => [u.conversationId, u.n]));
  const othersBy = new Map(others.map((o) => [o.conversationId, o]));
  const countBy = new Map(counts.map((c) => [c.conversationId, c.n]));
  const status = (convId: string, at: Date) => {
    const o = othersBy.get(convId);
    if (o?.readAt && new Date(o.readAt) >= at) return 'read';
    if (o?.deliveredAt && new Date(o.deliveredAt) >= at) return 'delivered';
    return 'sent';
  };
  const lastOf = (convId: string, kind: string) => {
    const m = lastBy.get(convId);
    if (!m) return null;
    const mine = m.senderId === actor.id;
    return {
      id: m.id,
      mine,
      kind: m.kind,
      senderName: kind !== 'direct' && m.senderName && !mine && m.kind !== 'system' ? firstName(m.senderName) : null,
      text: previewOf(m),
      at: m.createdAt,
      status: mine ? status(convId, m.createdAt) : null,
    };
  };
  const personOut = (id: string | null) => {
    const p = id ? pById.get(id) : null;
    return p ? { id: p.id, fullName: p.fullName, role: p.role, isActive: p.isActive, username: p.username, avatarFileId: p.avatarFileId, ...seenOf(p) } : null;
  };

  const items = rows.map((r) => {
    const other = r.kind === 'direct' ? personOut(r.userA === actor.id ? r.userB : r.userA) : null;
    return {
      id: r.id,
      kind: r.kind as ChatKind,
      title: r.kind === 'direct' ? (other?.fullName ?? 'O‘chirilgan foydalanuvchi') : (r.title ?? 'Guruh'),
      classId: r.classId,
      photoFileId: r.kind === 'group' ? r.photoFileId : null,
      other,
      membersCount: r.kind === 'direct' ? 2 : (countBy.get(r.id) ?? 0),
      myRole: r.role,
      lastMessage: lastOf(r.id, r.kind),
      lastMessageAt: r.lastMessageAt ?? r.createdAt,
      unread: unreadBy.get(r.id) ?? 0,
      muted: r.muted,
      pinned: Boolean(r.pinnedAt),
      pinnedAt: r.pinnedAt,
      archived: Boolean(r.archivedAt),
      hidden: Boolean(r.hiddenAt),
      readOnly: false,
      watchedByParents: r.kind === 'direct' && Boolean(other) && (other!.role === 'student' ? isStaff(actor.role) : actor.role === 'student' && isStaff(other!.role)),
    };
  });
  for (const w of watched) {
    const a = personOut(w.userA);
    const b = personOut(w.userB);
    const pupil = a?.role === 'student' ? a : b;
    const adult = a?.role === 'student' ? b : a;
    items.push({
      id: w.id,
      kind: 'direct',
      title: `${pupil?.fullName ?? 'Farzandingiz'} ↔ ${adult?.fullName ?? 'xodim'}`,
      photoFileId: null,
      classId: null,
      other: adult,
      membersCount: 2,
      myRole: 'member',
      lastMessage: lastOf(w.id, 'group'),
      lastMessageAt: w.lastMessageAt ?? w.createdAt,
      unread: 0,
      muted: true,
      pinned: false,
      pinnedAt: null,
      archived: false,
      hidden: false,
      readOnly: true,
      watchedByParents: true,
    });
  }
  items.sort((x, y) => new Date(y.lastMessageAt).getTime() - new Date(x.lastMessageAt).getTime());
  return { items, unread: items.reduce((s, i) => s + (i.muted || i.archived || i.readOnly ? 0 : i.unread), 0), hiddenOpen: open };
}

/** Unread messages in the actor's conversations (muted, archived and hidden ones excluded) — for the menu badge. */
export async function unreadCount(actor: Actor): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(chatMessages)
    .innerJoin(chatParticipants, and(eq(chatParticipants.conversationId, chatMessages.conversationId), eq(chatParticipants.userId, actor.id)))
    .where(
      and(
        isNull(chatParticipants.leftAt),
        eq(chatParticipants.muted, false),
        isNull(chatParticipants.archivedAt),
        isNull(chatParticipants.hiddenAt),
        ne(chatMessages.kind, 'system'),
        or(isNull(chatMessages.senderId), ne(chatMessages.senderId, actor.id)),
        isNull(chatMessages.deletedAt),
        or(isNull(chatParticipants.lastReadAt), gt(chatMessages.createdAt, chatParticipants.lastReadAt)),
      ),
    );
  void markDelivered(actor).catch(() => undefined);
  return row?.n ?? 0;
}

/** The actor's page or app has received everything so far (the second tick for the senders). */
export async function markDelivered(actor: Actor): Promise<void> {
  const res = await db.execute<{ conversation_id: string; kind: string; user_a: string | null; user_b: string | null }>(sql`
    update chat_participants p set last_delivered_at = now()
      from chat_conversations c
     where c.id = p.conversation_id and p.user_id = ${actor.id} and p.left_at is null
       and c.last_message_at is not null and (p.last_delivered_at is null or p.last_delivered_at < c.last_message_at)
    returning p.conversation_id, c.kind, c.user_a, c.user_b`);
  for (const r of res.rows) {
    if (r.kind !== 'direct') continue;
    const other = r.user_a === actor.id ? r.user_b : r.user_a;
    if (other) publish([other], { c: r.conversation_id, d: 1 });
  }
}

// ---------------------------------------------------------------- one conversation

const messageColumns = {
  id: chatMessages.id,
  conversationId: chatMessages.conversationId,
  senderId: chatMessages.senderId,
  kind: chatMessages.kind,
  body: chatMessages.body,
  fileId: chatMessages.fileId,
  durationSec: chatMessages.durationSec,
  replyToId: chatMessages.replyToId,
  forwardedFrom: chatMessages.forwardedFrom,
  editedAt: chatMessages.editedAt,
  createdAt: chatMessages.createdAt,
  deletedAt: chatMessages.deletedAt,
  reportedAt: chatMessages.reportedAt,
  fileName: files.originalName,
  fileMime: files.mime,
  fileSize: files.sizeBytes,
};

/** One conversation: who is in it, whether one may write, the pinned message and a page of messages (newest last). */
export async function getConversation(actor: Actor, conversationId: string, opts: { before?: string | null; limit?: number } = {}) {
  const acc = await access(actor, conversationId);
  const c = acc.conv;
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const before = opts.before ? new Date(opts.before) : null;
  if (before && Number.isNaN(before.getTime())) throw badRequest('Noto‘g‘ri sana');
  const rows = await db
    .select(messageColumns)
    .from(chatMessages)
    .leftJoin(files, eq(files.id, chatMessages.fileId))
    .where(
      and(
        eq(chatMessages.conversationId, c.id),
        before ? lt(chatMessages.createdAt, before) : undefined,
        sql`not exists (select 1 from ${chatHiddenMessages} h where h.message_id = ${chatMessages.id} and h.user_id = ${actor.id})`,
      ),
    )
    .orderBy(desc(chatMessages.createdAt))
    .limit(limit + 1);
  const page = rows.slice(0, limit).reverse();
  const ids = page.map((m) => m.id);
  const replyIds = [...new Set(page.map((m) => m.replyToId).filter((x): x is string => Boolean(x)))];
  const parts = await db.select().from(chatParticipants).where(eq(chatParticipants.conversationId, c.id));
  const active = parts.filter((p) => !p.leftAt);
  const senderIds = [...new Set([...page.map((m) => m.senderId), ...parts.map((p) => p.userId)].filter((x): x is string => Boolean(x)))];
  const [senders, replies, reactions, pinned] = await Promise.all([
    senderIds.length
      ? db
          .select({
            id: users.id,
            fullName: users.fullName,
            role: users.role,
            isActive: users.isActive,
            avatarFileId: users.avatarFileId,
            username: users.username,
            lastSeenAt: users.lastSeenAt,
            chatSettings: users.chatSettings,
          })
          .from(users)
          .where(inArray(users.id, senderIds))
      : [],
    replyIds.length
      ? db
          .select({ id: chatMessages.id, senderId: chatMessages.senderId, kind: chatMessages.kind, body: chatMessages.body, deletedAt: chatMessages.deletedAt })
          .from(chatMessages)
          .where(inArray(chatMessages.id, replyIds))
      : [],
    ids.length
      ? db
          .select({ messageId: chatReactions.messageId, emoji: chatReactions.emoji, n: sql<number>`count(*)::int`, mine: sql<boolean>`bool_or(${chatReactions.userId} = ${actor.id})` })
          .from(chatReactions)
          .where(inArray(chatReactions.messageId, ids))
          .groupBy(chatReactions.messageId, chatReactions.emoji)
      : [],
    c.pinnedMessageId
      ? db
          .select({ id: chatMessages.id, senderId: chatMessages.senderId, kind: chatMessages.kind, body: chatMessages.body, deletedAt: chatMessages.deletedAt })
          .from(chatMessages)
          .where(eq(chatMessages.id, c.pinnedMessageId))
          .limit(1)
      : [],
  ]);
  const sBy = new Map(senders.map((s) => [s.id, s]));
  const rBy = new Map(replies.map((r) => [r.id, r]));
  const reactBy = new Map<string, { emoji: string; count: number; mine: boolean }[]>();
  for (const r of reactions) {
    const list = reactBy.get(r.messageId) ?? [];
    list.push({ emoji: r.emoji, count: r.n, mine: r.mine });
    reactBy.set(r.messageId, list);
  }
  const otherId = c.kind === 'direct' ? (acc.readOnly ? null : c.userA === actor.id ? c.userB : c.userA) : null;
  const other = otherId ? sBy.get(otherId) : null;
  const pupil = c.kind === 'direct' ? [c.userA, c.userB].map((id) => (id ? sBy.get(id) : null)).find((p) => p?.role === 'student') : null;
  const adult = c.kind === 'direct' ? [c.userA, c.userB].map((id) => (id ? sBy.get(id) : null)).find((p) => p && isStaff(p.role)) : null;
  const watchedByParents = Boolean(pupil && adult);
  const theirs = otherId ? parts.find((p) => p.userId === otherId) : null;
  const othersRead = active.filter((p) => p.userId !== actor.id).map((p) => p.lastReadAt?.getTime() ?? 0);
  const othersDelivered = active.filter((p) => p.userId !== actor.id).map((p) => Math.max(p.lastDeliveredAt?.getTime() ?? 0, p.lastReadAt?.getTime() ?? 0));
  const max = (xs: number[]) => (xs.length && Math.max(...xs) > 0 ? new Date(Math.max(...xs)) : null);
  const reason = await writeBlock(actor, acc);
  const now = Date.now();
  const myRole = acc.me?.role ?? null;
  const moderator = c.kind !== 'direct' && (myRole === 'owner' || myRole === 'admin');
  const about =
    c.kind === 'direct' && other && !acc.readOnly
      ? actor.role === 'parent' && other.role === 'teacher'
        ? (await sharedChildren(actor.id, other.id)).map((k) => `${k.fullName} (${k.className})`).join(', ') || null
        : actor.role === 'teacher' && other.role === 'parent'
          ? (await sharedChildren(other.id, actor.id)).map((k) => `${k.fullName} (${k.className})`).join(', ') || null
          : null
      : c.about;
  const senderOut = (id: string | null) => {
    const s = id ? sBy.get(id) : null;
    return s ? { id: s.id, fullName: s.fullName, role: s.role, avatarFileId: s.avatarFileId } : null;
  };
  return {
    id: c.id,
    kind: c.kind as ChatKind,
    title: c.kind === 'direct' ? (acc.readOnly ? `${pupil?.fullName ?? 'Farzandingiz'} ↔ ${adult?.fullName ?? 'xodim'}` : (other?.fullName ?? 'O‘chirilgan foydalanuvchi')) : (c.title ?? 'Guruh'),
    other: other
      ? {
          id: other.id,
          fullName: other.fullName,
          role: other.role,
          isActive: other.isActive,
          username: other.username,
          avatarFileId: other.avatarFileId,
          ...seenOf(other),
        }
      : null,
    about,
    classId: c.classId,
    photoFileId: c.kind === 'group' ? (c.photoFileId ?? null) : null,
    settings: c.kind === 'group' ? { onlyAdmins: Boolean(c.settings?.onlyAdmins), membersAdd: Boolean(c.settings?.membersAdd), approved: Boolean(c.settings?.approved) } : null,
    canAdd: c.kind === 'group' && Boolean(acc.me) && (myRole === 'owner' || myRole === 'admin' || Boolean(c.settings?.membersAdd)),
    membersCount: c.kind === 'direct' ? 2 : active.length,
    onlineCount: c.kind === 'direct' ? null : active.filter((p) => isOnline(p.userId)).length,
    myRole,
    readOnly: acc.readOnly,
    watchedByParents,
    notice: watchedByParents ? 'Bu yozishmani o‘quvchining ota-onasi ko‘ra oladi.' : null,
    canWrite: reason === null,
    cantWriteReason: reason,
    canManage: c.kind === 'group' && (myRole === 'owner' || myRole === 'admin'),
    canHide:
      !acc.readOnly &&
      c.kind !== 'class' &&
      folderFits(
        actor.role,
        active.map((p) => sBy.get(p.userId)?.role),
      ),
    muted: acc.me?.muted ?? false,
    pinned: Boolean(acc.me?.pinnedAt),
    archived: Boolean(acc.me?.archivedAt),
    hidden: Boolean(acc.me?.hiddenAt),
    pinnedMessage: pinned[0] && !pinned[0].deletedAt ? { id: pinned[0].id, kind: pinned[0].kind, text: previewOf(pinned[0]), senderName: senderOut(pinned[0].senderId)?.fullName ?? null } : null,
    /** Until when the other person has read: the sender's messages up to it show as read (older apps). */
    otherReadAt: theirs?.lastReadAt ?? null,
    othersReadAt: max(othersRead),
    othersDeliveredAt: max(othersDelivered),
    hasMore: rows.length > limit,
    reactions: CHAT_REACTIONS,
    messages: page.map((m) => {
      const deleted = Boolean(m.deletedAt);
      const mine = m.senderId === actor.id;
      const reply = m.replyToId ? rBy.get(m.replyToId) : null;
      const age = now - m.createdAt.getTime();
      return {
        id: m.id,
        mine,
        kind: m.kind,
        sender: c.kind === 'direct' && !acc.readOnly ? null : senderOut(m.senderId),
        text: deleted ? null : m.body,
        file: !deleted && m.fileId && m.fileName ? { id: m.fileId, name: m.fileName, mime: m.fileMime, size: m.fileSize } : null,
        durationSec: m.durationSec,
        replyTo: reply ? { id: reply.id, senderName: senderOut(reply.senderId)?.fullName ?? null, kind: reply.kind, text: previewOf(reply) } : null,
        forwardedFrom: deleted ? null : m.forwardedFrom,
        edited: Boolean(m.editedAt) && !deleted,
        deleted,
        createdAt: m.createdAt,
        reactions: deleted ? [] : (reactBy.get(m.id) ?? []),
        canDelete: !acc.readOnly && !deleted && m.kind !== 'system' && ((mine && age < DELETE_WINDOW_MS) || moderator),
        canEdit: !acc.readOnly && mine && !deleted && m.kind !== 'system' && (m.kind === 'text' || m.body !== null) && age < EDIT_WINDOW_MS,
        canReport: !acc.readOnly && !mine && !deleted && !m.reportedAt && m.kind !== 'system',
        reported: Boolean(m.reportedAt),
      };
    }),
  };
}

/** The actor has seen the conversation up to now. */
export async function markRead(actor: Actor, conversationId: string): Promise<void> {
  const acc = await access(actor, conversationId);
  if (!acc.me) return; // a parent's read-only view leaves no trace
  // Only when there is something new to read. A repeated «read» changes nothing and tells nobody: two people with the
  // same conversation open would otherwise keep telling each other, without end (seen in the chat E2E — 429s).
  const res = await db.execute<{ user_id: string }>(sql`
    update chat_participants p set last_read_at = now(), last_delivered_at = now()
      from chat_conversations c
     where c.id = p.conversation_id and p.conversation_id = ${acc.conv.id} and p.user_id = ${actor.id}
       and c.last_message_at is not null and (p.last_read_at is null or p.last_read_at < c.last_message_at)
    returning p.user_id`);
  if (!res.rows.length) return;
  // The senders' ticks turn "read" while their pages are open.
  publish(await members(acc.conv.id), { c: acc.conv.id, r: 1 });
}

/** «… yozmoqda» for the others (nothing is stored). */
export async function typing(actor: Actor, conversationId: string): Promise<void> {
  const acc = await access(actor, conversationId);
  if (!acc.me || acc.readOnly) return;
  const [me] = await db.select({ fullName: users.fullName }).from(users).where(eq(users.id, actor.id)).limit(1);
  const others = (await members(acc.conv.id)).filter((id) => id !== actor.id);
  publish(others, { c: acc.conv.id, t: actor.id, n: firstName(me?.fullName ?? '') });
}

// ---------------------------------------------------------------- sending

type SentMessage = { id: string; createdAt: Date };

type Written = { message: typeof chatMessages.$inferSelect; notificationIds: string[] };

/** The message and its alert rows, inside the caller's transaction (nothing leaves before the commit). */
async function writeMessage(actor: Actor, acc: Access, values: Omit<typeof chatMessages.$inferInsert, 'conversationId' | 'senderId'>, t: Tx, fileRows?: { id: string }[]): Promise<Written> {
  const c = acc.conv;
  const me = await person(actor.id);
  const [message] = await t
    .insert(chatMessages)
    .values({ ...values, fileId: fileRows?.[0]?.id ?? values.fileId ?? null, conversationId: c.id, senderId: actor.id })
    .returning();
  await t.update(chatConversations).set({ lastMessageAt: message!.createdAt }).where(eq(chatConversations.id, c.id));
  await t
    .update(chatParticipants)
    .set({ lastReadAt: message!.createdAt, lastDeliveredAt: message!.createdAt })
    .where(and(eq(chatParticipants.conversationId, c.id), eq(chatParticipants.userId, actor.id)));
  // A new message brings an archived conversation back for the others — unless they muted it.
  await t
    .update(chatParticipants)
    .set({ archivedAt: null })
    .where(and(eq(chatParticipants.conversationId, c.id), ne(chatParticipants.userId, actor.id), isNotNull(chatParticipants.archivedAt), eq(chatParticipants.muted, false)));
  let notificationIds: string[] = [];
  if (c.kind === 'direct') {
    // Alert the other person (Telegram + the bell) once per quiet spell — not if muted, hidden or watching.
    const otherId = c.userA === actor.id ? c.userB! : c.userA!;
    const [theirs] = await t
      .select()
      .from(chatParticipants)
      .where(and(eq(chatParticipants.conversationId, c.id), eq(chatParticipants.userId, otherId)))
      .limit(1);
    const now = Date.now();
    const lastAlert = theirs?.notifiedAt?.getTime() ?? 0;
    const readSinceAlert = !theirs?.notifiedAt || (theirs.lastReadAt !== null && theirs.lastReadAt >= theirs.notifiedAt);
    const watching = theirs?.lastReadAt ? now - theirs.lastReadAt.getTime() < WATCHING_MS : false;
    if (theirs && !theirs.muted && !theirs.hiddenAt && !watching && (readSinceAlert || now - lastAlert > ALERT_QUIET_MS)) {
      const preview = previewOf({ kind: message!.kind, body: message!.body, deletedAt: null });
      notificationIds = await createNotifications(t, [
        {
          userId: otherId,
          kind: 'chat.message',
          title: `💬 ${me?.fullName ?? 'Yangi xabar'}`,
          body: preview.length > 300 ? `${preview.slice(0, 297)}…` : preview,
          link: `/app/chat/${c.id}`,
          dedupeKey: `chat:${message!.id}:${otherId}`,
        },
      ]);
      await t
        .update(chatParticipants)
        .set({ notifiedAt: message!.createdAt })
        .where(and(eq(chatParticipants.conversationId, c.id), eq(chatParticipants.userId, otherId)));
    }
  }
  return { message: message!, notificationIds };
}

/** After the commit: the alerts go out and everyone's pages refresh (earlier, a page could reload too soon). */
async function announce(conversationId: string, written: Written): Promise<SentMessage> {
  dispatchNotifications(written.notificationIds);
  publish(await members(conversationId), { c: conversationId });
  return { id: written.message.id, createdAt: written.message.createdAt };
}

async function deliver(actor: Actor, acc: Access, values: Omit<typeof chatMessages.$inferInsert, 'conversationId' | 'senderId'>): Promise<SentMessage> {
  return announce(acc.conv.id, await db.transaction((t) => writeMessage(actor, acc, values, t)));
}

async function checkReply(conversationId: string, replyToId?: string | null): Promise<string | null> {
  if (!replyToId) return null;
  const [r] = await db.select({ id: chatMessages.id, conversationId: chatMessages.conversationId }).from(chatMessages).where(eq(chatMessages.id, replyToId)).limit(1);
  if (!r || r.conversationId !== conversationId) throw badRequest('Javob berilayotgan xabar bu suhbatda emas');
  return r.id;
}

export async function sendMessage(actor: Actor, conversationId: string, text: string, opts: { replyToId?: string | null } = {}) {
  const body = cleanText(text ?? '');
  if (!body) throw badRequest('Xabar bo‘sh');
  if (body.length > CHAT_MAX_LENGTH) throw badRequest(`Xabar ${CHAT_MAX_LENGTH} belgidan oshmasin`);
  const acc = await access(actor, conversationId);
  await assertCanWrite(actor, acc);
  await rateLimit('message', actor.id);
  const replyToId = await checkReply(acc.conv.id, opts.replyToId);
  return deliver(actor, acc, { kind: 'text', body, replyToId });
}

/** A picture, file, voice message, video or round video (checked by its content), with an optional caption. */
export async function sendMedia(
  actor: Actor,
  conversationId: string,
  upload: UploadInput,
  input: { kind: ChatUploadKind; caption?: string | null; replyToId?: string | null; durationSec?: number | null },
) {
  const acc = await access(actor, conversationId);
  await assertCanWrite(actor, acc);
  await rateLimit('message', actor.id);
  const caption = input.caption ? cleanText(input.caption) : '';
  if (caption.length > CHAT_MAX_LENGTH) throw badRequest(`Izoh ${CHAT_MAX_LENGTH} belgidan oshmasin`);
  if ((input.kind === 'voice' || input.kind === 'video_note') && caption) throw badRequest('Ovozli xabar va dumaloq videoga izoh yozilmaydi');
  const replyToId = await checkReply(acc.conv.id, input.replyToId);
  const prepared = prepareChatUpload(upload, input.kind);
  const duration = input.durationSec !== null && input.durationSec !== undefined && Number.isFinite(input.durationSec) ? Math.max(0, Math.min(3600, Math.round(input.durationSec))) : null;
  if (input.kind === 'video_note' && duration !== null && duration > 90) throw badRequest('Dumaloq video 90 soniyadan oshmasin');
  const written = await withPreparedFiles(actor.id, 'chat', [prepared], (tx, rows) =>
    writeMessage(actor, acc, { kind: input.kind, body: caption || null, replyToId, durationSec: duration }, tx, rows),
  );
  return announce(acc.conv.id, written);
}

/** Forward a message to up to ten conversations (the file is shared, not copied; the original sender is named). */
export async function forwardMessage(actor: Actor, messageId: string, conversationIds: string[]) {
  const targets = [...new Set(conversationIds)];
  if (!targets.length) throw badRequest('Qaysi suhbatga yuborishni tanlang');
  if (targets.length > FORWARD_MAX) throw badRequest(`Bir martada eng ko‘pi ${FORWARD_MAX} ta suhbatga`);
  const m = await db.query.chatMessages.findFirst({ where: eq(chatMessages.id, messageId) });
  if (!m) throw notFound('Xabar topilmadi');
  const source = await access(actor, m.conversationId);
  if (source.readOnly) throw forbidden('Farzandingiz yozishmasidagi xabarni uzatib bo‘lmaydi');
  if (m.deletedAt || m.kind === 'system') throw badRequest('Bu xabarni uzatib bo‘lmaydi');
  const [orig] = m.senderId ? await db.select({ fullName: users.fullName }).from(users).where(eq(users.id, m.senderId)).limit(1) : [];
  const from = clip(m.forwardedFrom ?? orig?.fullName ?? 'Noma’lum', 120);
  const sent: string[] = [];
  for (const id of targets) {
    const acc = await access(actor, id);
    await assertCanWrite(actor, acc);
    await rateLimit('message', actor.id);
    const r = await deliver(actor, acc, { kind: m.kind, body: m.body, fileId: m.fileId, durationSec: m.durationSec, forwardedFrom: from });
    sent.push(r.id);
  }
  return { sent: sent.length };
}

/** Correct an own text (or a caption) within a day; the earlier wording is kept for a report's review. */
export async function editMessage(actor: Actor, messageId: string, text: string) {
  const body = cleanText(text ?? '');
  const m = await db.query.chatMessages.findFirst({ where: eq(chatMessages.id, messageId) });
  if (!m) throw notFound('Xabar topilmadi');
  const acc = await access(actor, m.conversationId);
  if (m.senderId !== actor.id) throw forbidden('Faqat o‘z xabaringizni tahrirlay olasiz');
  if (m.deletedAt || m.kind === 'system') throw badRequest('Bu xabarni tahrirlab bo‘lmaydi');
  if (m.kind === 'voice' || m.kind === 'video_note') throw badRequest('Ovozli xabar va dumaloq videoni tahrirlab bo‘lmaydi');
  if (Date.now() - m.createdAt.getTime() >= EDIT_WINDOW_MS) throw forbidden('Xabarni faqat 24 soat ichida tahrirlash mumkin');
  if (m.kind === 'text' && !body) throw badRequest('Xabar bo‘sh');
  if (body.length > CHAT_MAX_LENGTH) throw badRequest(`Xabar ${CHAT_MAX_LENGTH} belgidan oshmasin`);
  await assertCanWrite(actor, acc);
  if ((body || null) === m.body) return;
  const history = [...(m.editHistory ?? []), ...(m.body ? [{ body: m.body, at: (m.editedAt ?? m.createdAt).toISOString() }] : [])].slice(-10);
  await db
    .update(chatMessages)
    .set({ body: body || null, editedAt: sql`now()`, editHistory: history })
    .where(eq(chatMessages.id, m.id));
  publish(await members(m.conversationId), { c: m.conversationId });
}

/**
 * Delete a message. For everyone: the sender within 15 minutes, or a group's owner/administrator (a class chat's
 * class teacher) at any time; the thread shows «Xabar o‘chirildi». For me: any message I can see, only from my view.
 */
export async function deleteMessage(actor: Actor, messageId: string, opts: { forMe?: boolean } = {}): Promise<void> {
  const m = await db.query.chatMessages.findFirst({ where: eq(chatMessages.id, messageId) });
  if (!m) throw notFound('Xabar topilmadi');
  const acc = await access(actor, m.conversationId);
  if (acc.readOnly) throw forbidden('Faqat ko‘rish uchun');
  if (opts.forMe) {
    await db.insert(chatHiddenMessages).values({ messageId: m.id, userId: actor.id }).onConflictDoNothing();
    publish([actor.id], { c: m.conversationId });
    return;
  }
  if (m.deletedAt) return;
  if (m.kind === 'system') throw badRequest('Bu xabarni o‘chirib bo‘lmaydi');
  const moderator = acc.conv.kind !== 'direct' && (acc.me?.role === 'owner' || acc.me?.role === 'admin');
  if (m.senderId !== actor.id && !moderator) throw forbidden('Faqat o‘z xabaringizni o‘chira olasiz');
  if (m.senderId === actor.id && !moderator && Date.now() - m.createdAt.getTime() >= DELETE_WINDOW_MS) {
    throw forbidden('Xabarni hamma uchun faqat yuborilgandan keyin 15 daqiqa ichida o‘chirish mumkin — «Faqat men uchun» o‘chirsa bo‘ladi');
  }
  await db.transaction(async (tx) => {
    // A reported message keeps its text for the review; the thread shows it as deleted either way.
    await tx
      .update(chatMessages)
      .set({ body: m.reportedAt ? m.body : null, deletedAt: sql`now()` })
      .where(eq(chatMessages.id, m.id));
    await tx.delete(chatReactions).where(eq(chatReactions.messageId, m.id));
    if (acc.conv.pinnedMessageId === m.id) await tx.update(chatConversations).set({ pinnedMessageId: null }).where(eq(chatConversations.id, acc.conv.id));
    if (m.senderId !== actor.id) await audit(tx, actor.id, 'chat.message.delete', 'chat_message', m.id, { conversationId: m.conversationId, senderId: m.senderId });
  });
  publish(await members(m.conversationId), { c: m.conversationId });
}

/** One reaction per person per message; the same one again takes it back. */
export async function reactToMessage(actor: Actor, messageId: string, emoji: string | null) {
  if (emoji !== null && !(CHAT_REACTIONS as readonly string[]).includes(emoji)) throw badRequest('Bunday reaksiya yo‘q');
  const m = await db.query.chatMessages.findFirst({ where: eq(chatMessages.id, messageId) });
  if (!m) throw notFound('Xabar topilmadi');
  const acc = await access(actor, m.conversationId);
  if (acc.readOnly || !acc.me) throw forbidden('Faqat ko‘rish uchun');
  if (m.deletedAt || m.kind === 'system') throw badRequest('Bu xabarga reaksiya qo‘yib bo‘lmaydi');
  if ((await activeBan(actor.id)) !== null) throw forbidden('Chatda yozish vaqtincha cheklangan');
  const [had] = await db
    .select({ emoji: chatReactions.emoji })
    .from(chatReactions)
    .where(and(eq(chatReactions.messageId, m.id), eq(chatReactions.userId, actor.id)))
    .limit(1);
  if (emoji === null || had?.emoji === emoji) {
    await db.delete(chatReactions).where(and(eq(chatReactions.messageId, m.id), eq(chatReactions.userId, actor.id)));
  } else {
    await db
      .insert(chatReactions)
      .values({ messageId: m.id, userId: actor.id, emoji })
      .onConflictDoUpdate({ target: [chatReactions.messageId, chatReactions.userId], set: { emoji, createdAt: sql`now()` } });
  }
  publish(await members(m.conversationId), { c: m.conversationId });
}

/** Pin one message on top (either person in a private conversation; owner/administrators in a group or class chat). */
export async function pinMessage(actor: Actor, conversationId: string, messageId: string | null) {
  const acc = await access(actor, conversationId);
  if (acc.readOnly || !acc.me) throw forbidden('Faqat ko‘rish uchun');
  if (acc.conv.kind !== 'direct' && acc.me.role !== 'owner' && acc.me.role !== 'admin') throw forbidden('Xabarni faqat guruh administratori qadaydi');
  if (messageId) {
    const [m] = await db
      .select({ conversationId: chatMessages.conversationId, deletedAt: chatMessages.deletedAt, kind: chatMessages.kind })
      .from(chatMessages)
      .where(eq(chatMessages.id, messageId))
      .limit(1);
    if (!m || m.conversationId !== acc.conv.id) throw notFound('Xabar topilmadi');
    if (m.deletedAt || m.kind === 'system') throw badRequest('Bu xabarni qadab bo‘lmaydi');
  }
  await db.update(chatConversations).set({ pinnedMessageId: messageId }).where(eq(chatConversations.id, acc.conv.id));
  publish(await members(acc.conv.id), { c: acc.conv.id });
}

/** Mute, pin to the top, archive or hide («maxfiy», adults only, never with a pupil) for oneself. */
export async function setConversationState(actor: Actor, conversationId: string, state: { muted?: boolean; pinned?: boolean; archived?: boolean; hidden?: boolean }) {
  const acc = await access(actor, conversationId);
  if (!acc.me) throw forbidden('Faqat ko‘rish uchun');
  const set: Partial<Participant> = {};
  if (state.muted !== undefined) set.muted = state.muted;
  if (state.archived !== undefined) set.archivedAt = state.archived ? new Date() : null;
  if (state.pinned !== undefined) {
    if (state.pinned && !acc.me.pinnedAt) {
      const [row] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(chatParticipants)
        .where(and(eq(chatParticipants.userId, actor.id), isNotNull(chatParticipants.pinnedAt), isNull(chatParticipants.leftAt)));
      if ((row?.n ?? 0) >= PINNED_MAX) throw badRequest(`Eng ko‘pi ${PINNED_MAX} ta suhbatni yuqoriga qadash mumkin`);
    }
    set.pinnedAt = state.pinned ? (acc.me.pinnedAt ?? new Date()) : null;
  }
  if (state.hidden !== undefined) {
    if (state.hidden) {
      if (!hasFolder(actor.role)) throw forbidden('Maxfiy papka bu hisob uchun yo‘q');
      if (acc.conv.kind === 'class') throw forbidden('Sinf chatini yashirib bo‘lmaydi');
      const members = await db
        .select({ role: users.role })
        .from(chatParticipants)
        .innerJoin(users, eq(users.id, chatParticipants.userId))
        .where(and(eq(chatParticipants.conversationId, acc.conv.id), isNull(chatParticipants.leftAt)));
      if (
        !folderFits(
          actor.role,
          members.map((m) => m.role),
        )
      ) {
        throw forbidden(actor.role === 'student' ? PUPIL_FOLDER_RULE : 'O‘quvchi qatnashgan suhbatni yashirib bo‘lmaydi');
      }
      // Only someone who knows the folder's password moves a chat into it (the folder must be open now).
      await assertFolderOpen(actor);
      set.hiddenAt = new Date();
      set.pinnedAt = null;
    } else {
      set.hiddenAt = null;
    }
  }
  if (!Object.keys(set).length) return;
  await db
    .update(chatParticipants)
    .set(set)
    .where(and(eq(chatParticipants.conversationId, acc.conv.id), eq(chatParticipants.userId, actor.id)));
  publish([actor.id], { c: acc.conv.id });
}

/** Kept for older apps: PUT /api/chat/conversations/:id/mute. */
export const setMuted = (actor: Actor, conversationId: string, muted: boolean) => setConversationState(actor, conversationId, { muted });

/** The private folder exists and is open on this device (its password was typed here, within the auto-lock time). */
async function assertFolderOpen(actor: Actor) {
  const [f] = await db.select({ hash: chatUnlocks.passwordHash }).from(chatUnlocks).where(eq(chatUnlocks.userId, actor.id)).limit(1);
  if (!f?.hash) throw new AppError(409, 'password_required', 'Avval maxfiy papka uchun kod o‘rnating');
  if (!(await unlocked(actor))) throw new AppError(423, 'chat_locked', 'Maxfiy papka yopiq — avval uni oching');
}

/**
 * «Yangi maxfiy chat»: a private conversation started from inside the open folder goes straight into it (an existing
 * one with that person moves there). The same rules as moving a chat in: a grown-up with a grown-up, a pupil with a pupil.
 */
export async function startHiddenConversation(actor: Actor, otherId: string) {
  if (!hasFolder(actor.role)) throw forbidden('Maxfiy papka bu hisob uchun yo‘q');
  const other = await person(otherId);
  if (other && !folderFits(actor.role, [other.role])) throw forbidden(actor.role === 'student' ? PUPIL_FOLDER_RULE : 'O‘quvchi qatnashgan suhbatni yashirib bo‘lmaydi');
  await assertFolderOpen(actor);
  const res = await startConversation(actor, otherId);
  await setConversationState(actor, res.id, { hidden: true });
  return res;
}

// ---------------------------------------------------------------- search

/** Messages containing the words, in the actor's conversations (or one of them), newest first. */
export async function searchMessages(actor: Actor, query: string, conversationId?: string | null) {
  const q = cleanText(query ?? '').slice(0, 80);
  if (q.length < 2) return { items: [] };
  const like = `%${q.replace(/[%_\\]/g, (ch) => `\\${ch}`)}%`;
  let convIds: string[];
  if (conversationId) {
    const acc = await access(actor, conversationId);
    convIds = [acc.conv.id];
  } else {
    const open = await unlocked(actor);
    const mine = await db
      .select({ id: chatParticipants.conversationId })
      .from(chatParticipants)
      .where(and(eq(chatParticipants.userId, actor.id), isNull(chatParticipants.leftAt), open ? undefined : isNull(chatParticipants.hiddenAt)));
    convIds = mine.map((r) => r.id);
  }
  if (!convIds.length) return { items: [] };
  const sender = alias(users, 'sender');
  const rows = await db
    .select({
      id: chatMessages.id,
      conversationId: chatMessages.conversationId,
      kind: chatMessages.kind,
      body: chatMessages.body,
      createdAt: chatMessages.createdAt,
      senderId: chatMessages.senderId,
      senderName: sender.fullName,
      convKind: chatConversations.kind,
      convTitle: chatConversations.title,
      userA: chatConversations.userA,
      userB: chatConversations.userB,
    })
    .from(chatMessages)
    .innerJoin(chatConversations, eq(chatConversations.id, chatMessages.conversationId))
    .leftJoin(sender, eq(sender.id, chatMessages.senderId))
    .where(
      and(
        inArray(chatMessages.conversationId, convIds),
        isNull(chatMessages.deletedAt),
        ne(chatMessages.kind, 'system'),
        sql`${chatMessages.body} ilike ${like}`,
        sql`not exists (select 1 from ${chatHiddenMessages} h where h.message_id = ${chatMessages.id} and h.user_id = ${actor.id})`,
      ),
    )
    .orderBy(desc(chatMessages.createdAt))
    .limit(50);
  const otherIds = [
    ...new Set(
      rows
        .filter((r) => r.convKind === 'direct')
        .map((r) => (r.userA === actor.id ? r.userB : r.userA))
        .filter((x): x is string => Boolean(x)),
    ),
  ];
  const names = otherIds.length ? await db.select({ id: users.id, fullName: users.fullName }).from(users).where(inArray(users.id, otherIds)) : [];
  const nameBy = new Map(names.map((n) => [n.id, n.fullName]));
  return {
    items: rows.map((r) => ({
      id: r.id,
      conversationId: r.conversationId,
      conversationTitle: r.convKind === 'direct' ? (nameBy.get((r.userA === actor.id ? r.userB : r.userA) ?? '') ?? 'Suhbat') : (r.convTitle ?? 'Guruh'),
      senderName: r.senderId === actor.id ? 'Siz' : (r.senderName ?? null),
      text: clip(r.body ?? '', 200),
      createdAt: r.createdAt,
    })),
  };
}

// ---------------------------------------------------------------- blocking

export async function blockUser(actor: Actor, userId: string) {
  if (userId === actor.id) throw badRequest('O‘zingizni bloklab bo‘lmaydi');
  const p = await person(userId);
  if (!p) throw notFound('Foydalanuvchi topilmadi');
  await db.insert(chatBlocks).values({ userId: actor.id, blockedId: userId }).onConflictDoNothing();
}

export async function unblockUser(actor: Actor, userId: string) {
  await db.delete(chatBlocks).where(and(eq(chatBlocks.userId, actor.id), eq(chatBlocks.blockedId, userId)));
}

export async function listBlocked(actor: Actor) {
  const rows = await db
    .select({ id: users.id, fullName: users.fullName, role: users.role, avatarFileId: users.avatarFileId, at: chatBlocks.createdAt })
    .from(chatBlocks)
    .innerJoin(users, eq(users.id, chatBlocks.blockedId))
    .where(eq(chatBlocks.userId, actor.id))
    .orderBy(desc(chatBlocks.createdAt));
  return { items: rows };
}

// The private folder («Maxfiy papka»: password, opening, settings) — services/chat-privacy.ts.

/** May the actor read this stored chat file? (null — not a chat file; file-access.ts asks.) */
export async function canReadChatFile(actor: Actor, fileId: string): Promise<boolean | null> {
  const rows = await db.select({ conversationId: chatMessages.conversationId, deletedAt: chatMessages.deletedAt }).from(chatMessages).where(eq(chatMessages.fileId, fileId)).limit(20);
  if (!rows.length) return null;
  for (const r of rows) {
    if (r.deletedAt) continue;
    try {
      await access(actor, r.conversationId);
      return true;
    } catch {
      // not in this conversation — the file may be forwarded to another one the actor is in
    }
  }
  return false;
}

/** The pupils' class chat id for a class (or null), e.g. for a link from the class page. */
export async function classChatId(classId: string): Promise<string | null> {
  const [c] = await db.select({ id: chatConversations.id }).from(chatConversations).where(eq(chatConversations.classId, classId)).limit(1);
  return c?.id ?? null;
}
