/**
 * Chat: private one-to-one conversations inside a school.
 *
 * Who may write to whom (checked here, on every start and every message — the client's list is a convenience):
 *   - a parent ↔ the teachers of their linked child's class (the class teacher or anyone teaching the class);
 *   - the administration ↔ teachers and parents; staff (administration, teachers) among themselves.
 * Pupils have no chat. The platform owner and the school's administration never read other people's
 * conversations; a participant may report a message, and only then the administration sees that message.
 * Row level security keeps every school's conversations apart.
 */
import { and, desc, eq, gt, ilike, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../db/index.js';
import { chatConversations, chatMessages, chatParticipants, classes, parentLinks, studentProfiles, subjects, teachingAssignments, users, type Role, type UserRole } from '../db/schema.js';
import { AppError, badRequest, forbidden, notFound } from '../lib/errors.js';
import type { Actor } from './access.js';
import { audit } from './audit.js';
import { publishToUsers } from './events.js';
import { createNotifications, dispatchNotifications } from './notifications.js';

export const CHAT_MAX_LENGTH = 2000;
/** A burst of messages is fine, a flood is not. */
const SEND_LIMIT = { max: 20, windowSec: 60 };
const START_LIMIT = { max: 30, windowSec: 3600 };
/** The sender may take back a message for this long (a typo, the wrong person); after that it stays. */
const DELETE_WINDOW_MS = 15 * 60_000;
/** One Telegram/app alert per conversation per quiet spell, not one per message. */
const ALERT_QUIET_MS = 10 * 60_000;
/** The other person read the conversation this recently: they are looking at it. */
const WATCHING_MS = 90_000;
const CONTACTS_LIMIT = 60;

type Person = { id: string; role: Role; fullName: string; isActive: boolean };
export type ChatContact = { id: string; fullName: string; role: UserRole; about: string | null; conversationId: string | null };

const pair = (x: string, y: string): [string, string] => (x < y ? [x, y] : [y, x]);
/** Line breaks kept, other control characters (and stray zero-width/bidi overrides) dropped, ends trimmed. */
const clean = (s: string) =>
  [...s.replace(/\r\n?/g, '\n')]
    .filter((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return ch === '\n' || ch === '\t' || (c >= 0x20 && c !== 0x7f && !(c >= 0x202a && c <= 0x202e) && !(c >= 0x2066 && c <= 0x2069));
    })
    .join('')
    .trim();
const isStaff = (r: Role) => r === 'admin' || r === 'teacher';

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

/** May these two people talk? (Both active, same school — row level security — and an allowed pair of roles.) */
export async function mayChat(a: Person, b: Person): Promise<boolean> {
  if (a.id === b.id || !a.isActive || !b.isActive) return false;
  if (a.role === 'student' || b.role === 'student') return false;
  if (isStaff(a.role) && isStaff(b.role)) return true;
  if (a.role === 'admin' || b.role === 'admin') return true; // the administration ↔ a parent
  if (a.role === 'parent' && b.role === 'parent') return false;
  const parent = a.role === 'parent' ? a : b;
  const teacher = a.role === 'teacher' ? a : b;
  return (await sharedChildren(parent.id, teacher.id)).length > 0;
}

function assertCanUseChat(actor: Actor) {
  if (actor.role === 'student') throw forbidden('Chat o‘quvchilar uchun yoqilmagan');
}

async function rateLimit(column: 'message' | 'conversation', actorId: string) {
  const { max, windowSec } = column === 'message' ? SEND_LIMIT : START_LIMIT;
  const since = sql`now() - make_interval(secs => ${windowSec})`;
  const [row] =
    column === 'message'
      ? await db
          .select({ n: sql<number>`count(*)::int` })
          .from(chatMessages)
          .where(and(eq(chatMessages.senderId, actorId), gt(chatMessages.createdAt, since)))
      : await db
          .select({ n: sql<number>`count(*)::int` })
          .from(chatConversations)
          .where(and(eq(chatConversations.createdBy, actorId), gt(chatConversations.createdAt, since)));
  if ((row?.n ?? 0) >= max) {
    throw new AppError(429, 'rate_limited', column === 'message' ? 'Juda tez yozyapsiz — bir daqiqadan keyin davom eting' : 'Bir soatda juda ko‘p yangi suhbat — keyinroq urinib ko‘ring');
  }
}

/** People the actor may start a conversation with (optionally filtered by name), with a short "about" line. */
export async function chatContacts(actor: Actor, query?: string | null): Promise<ChatContact[]> {
  assertCanUseChat(actor);
  const q = (query ?? '').trim().slice(0, 60);
  const nameFilter = q ? ilike(users.fullName, `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`) : undefined;
  const found = new Map<string, ChatContact>();
  const add = (p: { id: string; fullName: string; role: UserRole }, about: string | null) => {
    if (p.id === actor.id) return;
    const prev = found.get(p.id);
    if (prev) {
      if (about && !prev.about?.includes(about)) prev.about = prev.about ? `${prev.about}; ${about}` : about;
      return;
    }
    found.set(p.id, { id: p.id, fullName: p.fullName, role: p.role, about, conversationId: null });
  };

  const people = (roles: Role[]) =>
    db
      .select({ id: users.id, fullName: users.fullName, role: users.role })
      .from(users)
      .where(and(inArray(users.role, roles), eq(users.isActive, true), ne(users.id, actor.id), nameFilter))
      .orderBy(users.fullName)
      .limit(CONTACTS_LIMIT);

  if (actor.role === 'parent') {
    // The teachers of each linked child's class: the class teacher and everyone teaching a subject there.
    const kids = await db
      .select({ id: users.id, fullName: users.fullName, classId: studentProfiles.classId, className: classes.name, homeroom: classes.homeroomTeacherId })
      .from(parentLinks)
      .innerJoin(users, eq(users.id, parentLinks.studentId))
      .innerJoin(studentProfiles, eq(studentProfiles.userId, parentLinks.studentId))
      .innerJoin(classes, eq(classes.id, studentProfiles.classId))
      .where(and(eq(parentLinks.parentId, actor.id), eq(users.isActive, true)));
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
          .select({ id: users.id, fullName: users.fullName, role: users.role })
          .from(users)
          .where(and(inArray(users.id, teacherIds), eq(users.isActive, true), nameFilter))
      : [];
    const byId = new Map(teachers.map((t) => [t.id, t]));
    for (const k of kids) {
      const first = k.fullName.split(' ')[1] ?? k.fullName;
      if (k.homeroom && byId.has(k.homeroom)) add(byId.get(k.homeroom)!, `${first} — sinf rahbari (${k.className})`);
      for (const t of teaching.filter((x) => x.classId === k.classId)) if (byId.has(t.teacherId)) add(byId.get(t.teacherId)!, `${first} — ${t.subject}`);
    }
    for (const p of await people(['admin'])) add(p, 'Ma’muriyat');
  } else if (actor.role === 'teacher') {
    // Parents of the pupils in the classes this teacher teaches or leads.
    const kid = alias(users, 'kid');
    const parents = await db
      .selectDistinct({ id: users.id, fullName: users.fullName, role: users.role, child: kid.fullName, className: classes.name })
      .from(classes)
      .innerJoin(studentProfiles, eq(studentProfiles.classId, classes.id))
      .innerJoin(parentLinks, eq(parentLinks.studentId, studentProfiles.userId))
      .innerJoin(users, eq(users.id, parentLinks.parentId))
      .innerJoin(kid, eq(kid.id, studentProfiles.userId))
      .where(
        and(
          eq(users.isActive, true),
          eq(kid.isActive, true),
          nameFilter,
          or(eq(classes.homeroomTeacherId, actor.id), sql`exists (select 1 from ${teachingAssignments} ta where ta.class_id = ${classes.id} and ta.teacher_id = ${actor.id})`),
        ),
      )
      .orderBy(classes.name, users.fullName)
      .limit(CONTACTS_LIMIT * 3);
    for (const p of parents) add(p, `${p.child} (${p.className}) ota-onasi`);
    for (const p of await people(['admin'])) add(p, 'Ma’muriyat');
    for (const p of await people(['teacher'])) add(p, 'O‘qituvchi');
  } else {
    for (const p of await people(['admin', 'teacher', 'parent'])) add(p, p.role === 'admin' ? 'Ma’muriyat' : p.role === 'teacher' ? 'O‘qituvchi' : 'Ota-ona');
  }

  const list = [...found.values()].slice(0, CONTACTS_LIMIT * 2);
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

/** Open (or create) the conversation with `otherId`. */
export async function startConversation(actor: Actor, otherId: string): Promise<{ id: string; created: boolean }> {
  assertCanUseChat(actor);
  const [me, other] = await Promise.all([person(actor.id), person(otherId)]);
  if (!me || !other) throw notFound('Foydalanuvchi topilmadi');
  const [userA, userB] = pair(me.id, other.id);
  const existing = await db.query.chatConversations.findFirst({ where: and(eq(chatConversations.userA, userA), eq(chatConversations.userB, userB)) });
  if (existing) {
    if (!(await mayChat(me, other))) throw forbidden('Bu foydalanuvchiga yozish mumkin emas');
    return { id: existing.id, created: false };
  }
  if (!(await mayChat(me, other))) throw forbidden('Bu foydalanuvchiga yozish mumkin emas');
  await rateLimit('conversation', actor.id);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(chatConversations).values({ userA, userB, createdBy: actor.id }).onConflictDoNothing().returning({ id: chatConversations.id });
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

async function conversationFor(actor: Actor, conversationId: string) {
  const c = await db.query.chatConversations.findFirst({ where: eq(chatConversations.id, conversationId) });
  // Not a participant: the same answer as "no such conversation" — ids are not to be probed.
  if (!c || (c.userA !== actor.id && c.userB !== actor.id)) throw notFound('Suhbat topilmadi');
  return { ...c, otherId: c.userA === actor.id ? c.userB : c.userA };
}

const preview = (body: string | null, deleted: boolean) => (deleted || body === null ? 'Xabar o‘chirildi' : body.length > 120 ? `${body.slice(0, 117)}…` : body);

/** The actor's conversations, the latest first, with the other person, the last message and the unread count. */
export async function listConversations(actor: Actor) {
  assertCanUseChat(actor);
  const rows = await db
    .select({
      id: chatConversations.id,
      userA: chatConversations.userA,
      userB: chatConversations.userB,
      lastMessageAt: chatConversations.lastMessageAt,
      createdAt: chatConversations.createdAt,
      muted: chatParticipants.muted,
      lastReadAt: chatParticipants.lastReadAt,
    })
    .from(chatParticipants)
    .innerJoin(chatConversations, eq(chatConversations.id, chatParticipants.conversationId))
    .where(eq(chatParticipants.userId, actor.id))
    .orderBy(desc(sql`coalesce(${chatConversations.lastMessageAt}, ${chatConversations.createdAt})`))
    .limit(200);
  if (rows.length === 0) return { items: [], unread: 0 };
  const ids = rows.map((r) => r.id);
  const otherIds = rows.map((r) => (r.userA === actor.id ? r.userB : r.userA));
  const [people, last, unread] = await Promise.all([
    db.select({ id: users.id, fullName: users.fullName, role: users.role, isActive: users.isActive }).from(users).where(inArray(users.id, otherIds)),
    db
      .selectDistinctOn([chatMessages.conversationId], {
        conversationId: chatMessages.conversationId,
        senderId: chatMessages.senderId,
        body: chatMessages.body,
        deletedAt: chatMessages.deletedAt,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .where(inArray(chatMessages.conversationId, ids))
      .orderBy(chatMessages.conversationId, desc(chatMessages.createdAt)),
    db
      .select({ conversationId: chatMessages.conversationId, n: sql<number>`count(*)::int` })
      .from(chatMessages)
      .innerJoin(chatParticipants, and(eq(chatParticipants.conversationId, chatMessages.conversationId), eq(chatParticipants.userId, actor.id)))
      .where(
        and(
          inArray(chatMessages.conversationId, ids),
          ne(chatMessages.senderId, actor.id),
          isNull(chatMessages.deletedAt),
          or(isNull(chatParticipants.lastReadAt), gt(chatMessages.createdAt, chatParticipants.lastReadAt)),
        ),
      )
      .groupBy(chatMessages.conversationId),
  ]);
  const pById = new Map(people.map((p) => [p.id, p]));
  const lastBy = new Map(last.map((m) => [m.conversationId, m]));
  const unreadBy = new Map(unread.map((u) => [u.conversationId, u.n]));
  const items = rows.map((r) => {
    const other = pById.get(r.userA === actor.id ? r.userB : r.userA);
    const m = lastBy.get(r.id);
    return {
      id: r.id,
      other: other ? { id: other.id, fullName: other.fullName, role: other.role, isActive: other.isActive } : null,
      lastMessage: m ? { mine: m.senderId === actor.id, text: preview(m.body, Boolean(m.deletedAt)), at: m.createdAt } : null,
      lastMessageAt: r.lastMessageAt ?? r.createdAt,
      unread: unreadBy.get(r.id) ?? 0,
      muted: r.muted,
    };
  });
  return { items, unread: items.reduce((s, i) => s + (i.muted ? 0 : i.unread), 0) };
}

/** Unread messages in all of the actor's conversations (muted ones excluded) — for the menu badge. */
export async function unreadCount(actor: Actor): Promise<number> {
  if (actor.role === 'student') return 0;
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(chatMessages)
    .innerJoin(chatParticipants, and(eq(chatParticipants.conversationId, chatMessages.conversationId), eq(chatParticipants.userId, actor.id)))
    .where(
      and(
        eq(chatParticipants.muted, false),
        ne(chatMessages.senderId, actor.id),
        isNull(chatMessages.deletedAt),
        or(isNull(chatParticipants.lastReadAt), gt(chatMessages.createdAt, chatParticipants.lastReadAt)),
      ),
    );
  return row?.n ?? 0;
}

/** One conversation: the other person, whether one may still write, and a page of messages (newest last). */
export async function getConversation(actor: Actor, conversationId: string, opts: { before?: string | null; limit?: number } = {}) {
  assertCanUseChat(actor);
  const c = await conversationFor(actor, conversationId);
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const before = opts.before ? new Date(opts.before) : null;
  if (before && Number.isNaN(before.getTime())) throw badRequest('Noto‘g‘ri sana');
  const [me, other] = await Promise.all([person(actor.id), person(c.otherId)]);
  const rows = await db
    .select({
      id: chatMessages.id,
      senderId: chatMessages.senderId,
      body: chatMessages.body,
      createdAt: chatMessages.createdAt,
      deletedAt: chatMessages.deletedAt,
      reportedAt: chatMessages.reportedAt,
    })
    .from(chatMessages)
    .where(and(eq(chatMessages.conversationId, c.id), before ? lt(chatMessages.createdAt, before) : undefined))
    .orderBy(desc(chatMessages.createdAt))
    .limit(limit + 1);
  const parts = await db.select().from(chatParticipants).where(eq(chatParticipants.conversationId, c.id));
  const mine = parts.find((p) => p.userId === actor.id);
  const theirs = parts.find((p) => p.userId === c.otherId);
  const about =
    me && other && (me.role === 'parent' || other.role === 'parent') && (me.role === 'teacher' || other.role === 'teacher')
      ? (await sharedChildren(me.role === 'parent' ? me.id : other.id, me.role === 'teacher' ? me.id : other.id)).map((k) => `${k.fullName} (${k.className})`).join(', ') || null
      : null;
  const now = Date.now();
  return {
    id: c.id,
    other: other ? { id: other.id, fullName: other.fullName, role: other.role, isActive: other.isActive } : null,
    about,
    canWrite: Boolean(me && other && (await mayChat(me, other))),
    muted: mine?.muted ?? false,
    /** Until when the other person has read: the sender's messages up to it show as read. */
    otherReadAt: theirs?.lastReadAt ?? null,
    hasMore: rows.length > limit,
    messages: rows
      .slice(0, limit)
      .reverse()
      .map((m) => {
        const deleted = Boolean(m.deletedAt);
        return {
          id: m.id,
          mine: m.senderId === actor.id,
          text: deleted ? null : m.body,
          deleted,
          createdAt: m.createdAt,
          canDelete: m.senderId === actor.id && !deleted && now - m.createdAt.getTime() < DELETE_WINDOW_MS,
          canReport: m.senderId !== actor.id && !deleted && !m.reportedAt,
          reported: Boolean(m.reportedAt),
        };
      }),
  };
}

/** The actor has seen the conversation up to now. */
export async function markRead(actor: Actor, conversationId: string): Promise<void> {
  assertCanUseChat(actor);
  const c = await conversationFor(actor, conversationId);
  await db
    .update(chatParticipants)
    .set({ lastReadAt: sql`now()` })
    .where(and(eq(chatParticipants.conversationId, c.id), eq(chatParticipants.userId, actor.id)));
  // The other person's ticks turn "read" while their page is open.
  void publishToUsers([actor.id, c.otherId], 'chat', { c: c.id, r: 1 });
}

export async function sendMessage(actor: Actor, conversationId: string, text: string) {
  assertCanUseChat(actor);
  const body = clean(text);
  if (!body) throw badRequest('Xabar bo‘sh');
  if (body.length > CHAT_MAX_LENGTH) throw badRequest(`Xabar ${CHAT_MAX_LENGTH} belgidan oshmasin`);
  const c = await conversationFor(actor, conversationId);
  const [me, other] = await Promise.all([person(actor.id), person(c.otherId)]);
  if (!me || !other || !(await mayChat(me, other))) throw forbidden('Bu suhbatga endi yozib bo‘lmaydi (bog‘lanish yoki hisob o‘zgargan)');
  await rateLimit('message', actor.id);

  const { message, notificationIds } = await db.transaction(async (tx) => {
    const [message] = await tx.insert(chatMessages).values({ conversationId: c.id, senderId: actor.id, body }).returning();
    await tx.update(chatConversations).set({ lastMessageAt: message!.createdAt }).where(eq(chatConversations.id, c.id));
    await tx
      .update(chatParticipants)
      .set({ lastReadAt: message!.createdAt })
      .where(and(eq(chatParticipants.conversationId, c.id), eq(chatParticipants.userId, actor.id)));
    // Alert the other person (Telegram + the bell) once per quiet spell, unless they muted the conversation.
    const [theirs] = await tx
      .select()
      .from(chatParticipants)
      .where(and(eq(chatParticipants.conversationId, c.id), eq(chatParticipants.userId, other.id)))
      .limit(1);
    let notificationIds: string[] = [];
    const now = Date.now();
    const lastAlert = theirs?.notifiedAt?.getTime() ?? 0;
    // Never alerted, or they have read the conversation since the last alert.
    const readSinceAlert = !theirs?.notifiedAt || (theirs.lastReadAt !== null && theirs.lastReadAt >= theirs.notifiedAt);
    // Reading this conversation right now (their page marked it read a moment ago): no ping on the phone.
    const watching = theirs?.lastReadAt ? now - theirs.lastReadAt.getTime() < WATCHING_MS : false;
    if (theirs && !theirs.muted && !watching && (readSinceAlert || now - lastAlert > ALERT_QUIET_MS)) {
      notificationIds = await createNotifications(tx, [
        {
          userId: other.id,
          kind: 'chat.message',
          title: `💬 ${me.fullName}`,
          body: body.length > 300 ? `${body.slice(0, 297)}…` : body,
          link: `/app/chat/${c.id}`,
          dedupeKey: `chat:${message!.id}:${other.id}`,
        },
      ]);
      await tx
        .update(chatParticipants)
        .set({ notifiedAt: message!.createdAt })
        .where(and(eq(chatParticipants.conversationId, c.id), eq(chatParticipants.userId, other.id)));
    }
    return { message: message!, notificationIds };
  });
  dispatchNotifications(notificationIds);
  void publishToUsers([actor.id, other.id], 'chat', { c: c.id });
  return { id: message.id, createdAt: message.createdAt };
}

/** The sender takes back their own message within 15 minutes; the thread shows "message deleted". */
export async function deleteMessage(actor: Actor, messageId: string): Promise<void> {
  assertCanUseChat(actor);
  const m = await db.query.chatMessages.findFirst({ where: eq(chatMessages.id, messageId) });
  if (!m) throw notFound('Xabar topilmadi');
  const c = await conversationFor(actor, m.conversationId);
  if (m.senderId !== actor.id) throw forbidden('Faqat o‘z xabaringizni o‘chira olasiz');
  if (m.deletedAt) return;
  if (Date.now() - m.createdAt.getTime() >= DELETE_WINDOW_MS) throw forbidden('Xabarni faqat yuborilgandan keyin 15 daqiqa ichida o‘chirish mumkin');
  await db.update(chatMessages).set({ body: null, deletedAt: sql`now()` }).where(eq(chatMessages.id, m.id));
  void publishToUsers([actor.id, c.otherId], 'chat', { c: c.id });
}

/**
 * The recipient reports a message (rudeness, threats, spam): the school's administration gets it — the
 * message, who wrote it and who reported — and only that message, not the rest of the conversation.
 */
export async function reportMessage(actor: Actor, messageId: string, reason?: string | null): Promise<void> {
  assertCanUseChat(actor);
  const m = await db.query.chatMessages.findFirst({ where: eq(chatMessages.id, messageId) });
  if (!m) throw notFound('Xabar topilmadi');
  const c = await conversationFor(actor, m.conversationId);
  if (m.senderId === actor.id) throw badRequest('O‘z xabaringiz ustidan shikoyat qilib bo‘lmaydi');
  if (m.deletedAt || m.body === null) throw badRequest('Xabar o‘chirilgan');
  if (m.reportedAt) return;
  const [me, sender] = await Promise.all([person(actor.id), m.senderId ? person(m.senderId) : null]);
  const why = (reason ?? '').trim().replace(/\s+/g, ' ').slice(0, 300);
  const admins = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.isActive, true)));
  const ids = await db.transaction(async (tx) => {
    await tx.update(chatMessages).set({ reportedAt: sql`now()` }).where(eq(chatMessages.id, m.id));
    await audit(tx, actor.id, 'chat.report', 'chat_message', m.id, { conversationId: c.id, senderId: m.senderId, reason: why || null });
    return createNotifications(
      tx,
      admins
        .filter((a) => a.id !== m.senderId)
        .map((a) => ({
          userId: a.id,
          kind: 'chat.report',
          title: 'Chat xabari ustidan shikoyat',
          body: `${me?.fullName ?? 'Foydalanuvchi'} → ${sender?.fullName ?? 'noma’lum'}: «${(m.body ?? '').slice(0, 400)}»${why ? `\nSabab: ${why}` : ''}`,
          dedupeKey: `chatreport:${m.id}:${a.id}`,
        })),
    );
  });
  dispatchNotifications(ids);
}

export async function setMuted(actor: Actor, conversationId: string, muted: boolean): Promise<void> {
  assertCanUseChat(actor);
  const c = await conversationFor(actor, conversationId);
  await db
    .update(chatParticipants)
    .set({ muted })
    .where(and(eq(chatParticipants.conversationId, c.id), eq(chatParticipants.userId, actor.id)));
}
