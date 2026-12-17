/**
 * A pupil's request for a group with pupils of other classes («sinflararo guruh», chat ADVANCED UPDATE): only with the
 * school administration's permission. The request passes every check a group does (who may be in it, one age group —
 * chat.ts), except the class rule, which is what the permission is for. The administration approves or turns it down
 * (with a reason); on approval the group is made with the requester as its owner, checked again at that moment.
 * Teachers make groups of one age group themselves; both age groups together need the permission too (a teacher's or a
 * parent's request as well). The administration is the permission itself.
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../db/index.js';
import { chatGroupRequests, classes, studentProfiles, users } from '../db/schema.js';
import { AppError, badRequest, forbidden, notFound } from '../lib/errors.js';
import type { Actor } from './access.js';
import { audit } from './audit.js';
import { checkGroup, cleanText, createGroup, MIXED_AGES_TEXT } from './chat.js';
import { createNotifications, dispatchNotifications } from './notifications.js';

/** Open requests one pupil may have at a time. */
export const GROUP_REQUESTS_PENDING_MAX = 5;

type Status = 'pending' | 'approved' | 'rejected' | 'cancelled';
type GroupInput = { title: string; about?: string | null; memberIds: string[] };

export async function requestGroup(actor: Actor, input: GroupInput) {
  if (actor.role === 'admin') throw forbidden('Ma’muriyat guruhni o‘zi ochadi — ruxsat so‘rovi kerak emas');
  // Only what really needs the permission: a group one may make alone is made alone.
  let needsPermission = false;
  let mixedAges = false;
  try {
    await checkGroup(actor, input);
  } catch (err) {
    if (err instanceof AppError && err.code === 'needs_permission') {
      needsPermission = true;
      mixedAges = err.message === MIXED_AGES_TEXT;
    } else throw err;
  }
  if (!needsPermission) throw badRequest('Bu guruhni o‘zingiz ochishingiz mumkin — ruxsat kerak emas', 'no_permission_needed');
  const { title, about, people } = await checkGroup(actor, input, { approved: true });
  const pending = await db.$count(chatGroupRequests, and(eq(chatGroupRequests.requestedBy, actor.id), eq(chatGroupRequests.status, 'pending')));
  if (pending >= GROUP_REQUESTS_PENDING_MAX) throw new AppError(429, 'rate_limited', `Ko‘rib chiqilmagan so‘rovlaringiz ko‘p (${GROUP_REQUESTS_PENDING_MAX} ta) — javobini kuting`);
  const memberIds = people.map((p) => p.id);
  const { id, notes } = await db.transaction(async (tx) => {
    const [row] = await tx.insert(chatGroupRequests).values({ requestedBy: actor.id, title, about, memberIds }).returning({ id: chatGroupRequests.id });
    await audit(tx, actor.id, 'chat.group_request.create', 'chat_group_request', row!.id, { members: memberIds.length });
    const [me] = await tx.select({ fullName: users.fullName }).from(users).where(eq(users.id, actor.id)).limit(1);
    const admins = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'admin'), eq(users.isActive, true)));
    const notes = await createNotifications(
      tx,
      admins.map((a) => ({
        userId: a.id,
        kind: 'chat.group_request',
        title: 'Chat: guruh uchun ruxsat so‘rovi',
        body: `${me?.fullName ?? 'Foydalanuvchi'} «${title}» guruhini ${mixedAges ? 'turli yoshdagi (2–7 va 8–11-sinf) o‘quvchilar' : 'boshqa sinf o‘quvchilari'} bilan ochmoqchi (${memberIds.length + 1} kishi)`,
        link: '/app/chat-reports?tab=requests',
        dedupeKey: `chat-group-request:${row!.id}:${a.id}`,
      })),
    );
    return { id: row!.id, notes };
  });
  dispatchNotifications(notes);
  return { id, status: 'pending' as const };
}

/** The administration: every request of the school; anyone else: their own. With the members' names and classes. */
export async function listGroupRequests(actor: Actor, status: Status | 'all' = 'pending') {
  const requester = alias(users, 'requester');
  const decider = alias(users, 'decider');
  const rows = await db
    .select({
      id: chatGroupRequests.id,
      title: chatGroupRequests.title,
      about: chatGroupRequests.about,
      memberIds: chatGroupRequests.memberIds,
      status: chatGroupRequests.status,
      reason: chatGroupRequests.reason,
      createdAt: chatGroupRequests.createdAt,
      decidedAt: chatGroupRequests.decidedAt,
      conversationId: chatGroupRequests.conversationId,
      requesterId: requester.id,
      requesterName: requester.fullName,
      deciderName: decider.fullName,
    })
    .from(chatGroupRequests)
    .innerJoin(requester, eq(requester.id, chatGroupRequests.requestedBy))
    .leftJoin(decider, eq(decider.id, chatGroupRequests.decidedBy))
    .where(and(actor.role !== 'admin' ? eq(chatGroupRequests.requestedBy, actor.id) : undefined, status === 'all' ? undefined : eq(chatGroupRequests.status, status)))
    .orderBy(desc(chatGroupRequests.createdAt))
    .limit(200);
  const ids = [...new Set(rows.flatMap((r) => [r.requesterId, ...r.memberIds]))];
  const people = ids.length
    ? await db
        .select({ id: users.id, fullName: users.fullName, role: users.role, className: classes.name })
        .from(users)
        .leftJoin(studentProfiles, eq(studentProfiles.userId, users.id))
        .leftJoin(classes, eq(classes.id, studentProfiles.classId))
        .where(inArray(users.id, ids))
    : [];
  const byId = new Map(people.map((p) => [p.id, p]));
  const [counts] = await db
    .select({ n: sql<number>`count(*) filter (where ${chatGroupRequests.status} = 'pending')::int` })
    .from(chatGroupRequests)
    .where(actor.role !== 'admin' ? eq(chatGroupRequests.requestedBy, actor.id) : undefined);
  return {
    pendingCount: counts?.n ?? 0,
    items: rows.map(({ memberIds, ...r }) => ({
      ...r,
      requesterClass: byId.get(r.requesterId)?.className ?? null,
      members: memberIds.map((id) => {
        const p = byId.get(id);
        return { id, fullName: p?.fullName ?? 'O‘chirilgan foydalanuvchi', role: p?.role ?? null, className: p?.className ?? null };
      }),
    })),
  };
}

/** The administration approves (the group is made, checked again now) or turns it down with a reason. */
export async function decideGroupRequest(actor: Actor, id: string, input: { approve: boolean; reason?: string | null }) {
  if (actor.role !== 'admin') throw forbidden();
  const [r] = await db.select().from(chatGroupRequests).where(eq(chatGroupRequests.id, id)).limit(1);
  if (!r) throw notFound('So‘rov topilmadi');
  if (r.status !== 'pending') throw badRequest('Bu so‘rov allaqachon ko‘rib chiqilgan', 'already_decided');
  const reason = input.reason ? cleanText(input.reason).slice(0, 300) || null : null;
  const [me] = await db.select({ fullName: users.fullName }).from(users).where(eq(users.id, actor.id)).limit(1);
  let conversationId: string | null = null;
  if (input.approve) {
    // As the requester (owner of the new group): every rule but the class one, at this moment.
    const [who] = await db.select({ role: users.role }).from(users).where(eq(users.id, r.requestedBy)).limit(1);
    if (!who || who.role === 'super_admin') throw notFound('So‘rov egasi topilmadi');
    const made = await createGroup(
      { id: r.requestedBy, role: who.role },
      { title: r.title, about: r.about, memberIds: r.memberIds },
      { approvedBy: { id: actor.id, fullName: me?.fullName ?? 'Ma’muriyat' } },
    );
    conversationId = made.id;
  }
  const notes = await db.transaction(async (tx) => {
    await tx
      .update(chatGroupRequests)
      .set({ status: input.approve ? 'approved' : 'rejected', reason, decidedBy: actor.id, decidedAt: sql`now()`, conversationId })
      .where(eq(chatGroupRequests.id, r.id));
    await audit(tx, actor.id, input.approve ? 'chat.group_request.approve' : 'chat.group_request.reject', 'chat_group_request', r.id, { conversationId, reason });
    return createNotifications(tx, [
      {
        userId: r.requestedBy,
        kind: 'chat.group_request',
        title: input.approve ? 'Guruhingizga ruxsat berildi' : 'Guruh so‘rovi rad etildi',
        body: input.approve ? `«${r.title}» guruhi ochildi.` : `«${r.title}»: ${reason ?? 'maktab ma’muriyati ruxsat bermadi'}.`,
        link: conversationId ? `/app/chat/${conversationId}` : '/app/chat',
        dedupeKey: `chat-group-request-decided:${r.id}`,
      },
    ]);
  });
  dispatchNotifications(notes);
  return { ok: true, conversationId };
}

/** A pupil takes back their own pending request. */
export async function cancelGroupRequest(actor: Actor, id: string) {
  const [r] = await db.select({ requestedBy: chatGroupRequests.requestedBy, status: chatGroupRequests.status }).from(chatGroupRequests).where(eq(chatGroupRequests.id, id)).limit(1);
  if (!r || r.requestedBy !== actor.id) throw notFound('So‘rov topilmadi');
  if (r.status !== 'pending') throw badRequest('Bu so‘rov allaqachon ko‘rib chiqilgan', 'already_decided');
  await db.update(chatGroupRequests).set({ status: 'cancelled', decidedAt: sql`now()` }).where(eq(chatGroupRequests.id, id));
  return { ok: true };
}
