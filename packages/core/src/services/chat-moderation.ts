/**
 * Chat reports and moderation. A participant reports one message (rudeness, bullying, threats, spam); the school's
 * administration and the platform owner see that message — who wrote it, who reported, the reason, its earlier
 * wordings — and only that message, never the rest of the conversation. They may delete it for everyone, stop the
 * sender writing in chat for some days, or dismiss the report; every decision is in the audit log.
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { asPlatform, db, withSchool } from '../db/index.js';
import { chatBans, chatConversations, chatMessages, chatParticipants, chatReactions, chatReports, files, schools, users } from '../db/schema.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import type { Actor } from './access.js';
import { audit } from './audit.js';
import { publishToUsers } from './events.js';
import { createNotifications, dispatchNotifications } from './notifications.js';

export type ReportStatus = 'open' | 'resolved' | 'dismissed';

/** A participant reports a message; the school's administration and the platform owner are told. */
export async function reportMessage(actor: Actor, messageId: string, reason?: string | null): Promise<void> {
  const m = await db.query.chatMessages.findFirst({ where: eq(chatMessages.id, messageId) });
  if (!m) throw notFound('Xabar topilmadi');
  const [me] = await db
    .select({ leftAt: chatParticipants.leftAt })
    .from(chatParticipants)
    .where(and(eq(chatParticipants.conversationId, m.conversationId), eq(chatParticipants.userId, actor.id)))
    .limit(1);
  if (!me || me.leftAt) throw notFound('Xabar topilmadi');
  if (m.senderId === actor.id) throw badRequest('O‘z xabaringiz ustidan shikoyat qilib bo‘lmaydi');
  if (m.kind === 'system') throw badRequest('Bu xabar ustidan shikoyat qilib bo‘lmaydi');
  if (m.deletedAt) throw badRequest('Xabar o‘chirilgan');
  const why = (reason ?? '').trim().replace(/\s+/g, ' ').slice(0, 300) || null;
  const [reporter, sender] = await Promise.all([
    db.select({ fullName: users.fullName }).from(users).where(eq(users.id, actor.id)).limit(1),
    m.senderId ? db.select({ fullName: users.fullName }).from(users).where(eq(users.id, m.senderId)).limit(1) : Promise.resolve([]),
  ]);
  const admins = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.isActive, true)));
  const preview = m.body ? `«${m.body.slice(0, 400)}»` : `[${m.kind}]`;
  const ids = await db.transaction(async (tx) => {
    const [row] = await tx.insert(chatReports).values({ messageId: m.id, reporterId: actor.id, reason: why }).onConflictDoNothing().returning({ id: chatReports.id });
    if (!row) return [] as string[];
    if (!m.reportedAt) await tx.update(chatMessages).set({ reportedAt: sql`now()` }).where(eq(chatMessages.id, m.id));
    await audit(tx, actor.id, 'chat.report', 'chat_message', m.id, { conversationId: m.conversationId, senderId: m.senderId, reason: why });
    return createNotifications(
      tx,
      admins
        .filter((a) => a.id !== m.senderId)
        .map((a) => ({
          userId: a.id,
          kind: 'chat.report',
          title: 'Chat xabari ustidan shikoyat',
          body: `${reporter[0]?.fullName ?? 'Foydalanuvchi'} → ${sender[0]?.fullName ?? 'noma’lum'}: ${preview}${why ? `\nSabab: ${why}` : ''}`,
          link: '/app/chat-reports',
          dedupeKey: `chatreport:${m.id}:${a.id}`,
        })),
    );
  });
  dispatchNotifications(ids);
  // The platform owner's queue (platform mode: owners have no school).
  const owners = await asPlatform(() =>
    db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'super_admin'), eq(users.isActive, true))),
  );
  if (owners.length && ids.length) {
    const ownerIds = await asPlatform(() =>
      db.transaction((tx) =>
        createNotifications(
          tx,
          owners.map((o) => ({
            userId: o.id,
            kind: 'chat.report',
            title: 'Chat: yangi shikoyat',
            body: `Maktab chatida xabar ustidan shikoyat${why ? `: ${why}` : ''}`,
            link: '/app/chat-moderation',
            dedupeKey: `chatreport-owner:${m.id}:${o.id}`,
          })),
        ),
      ),
    );
    dispatchNotifications(ownerIds);
  }
}

const reportColumns = () => {
  const reporter = alias(users, 'reporter');
  const sender = alias(users, 'sender');
  const resolver = alias(users, 'resolver');
  return {
    reporter,
    sender,
    resolver,
    columns: {
      id: chatReports.id,
      schoolId: chatReports.schoolId,
      status: chatReports.status,
      action: chatReports.action,
      reason: chatReports.reason,
      createdAt: chatReports.createdAt,
      resolvedAt: chatReports.resolvedAt,
      messageId: chatMessages.id,
      kind: chatMessages.kind,
      body: chatMessages.body,
      editHistory: chatMessages.editHistory,
      messageAt: chatMessages.createdAt,
      deletedAt: chatMessages.deletedAt,
      fileId: chatMessages.fileId,
      fileName: files.originalName,
      fileMime: files.mime,
      conversationKind: chatConversations.kind,
      conversationTitle: chatConversations.title,
      reporterName: reporter.fullName,
      senderId: sender.id,
      senderName: sender.fullName,
      senderRole: sender.role,
      resolverName: resolver.fullName,
      schoolName: schools.name,
    },
  };
};

async function queryReports(status: ReportStatus | 'all', limit: number) {
  const { reporter, sender, resolver, columns } = reportColumns();
  const rows = await db
    .select(columns)
    .from(chatReports)
    .innerJoin(chatMessages, eq(chatMessages.id, chatReports.messageId))
    .innerJoin(chatConversations, eq(chatConversations.id, chatMessages.conversationId))
    .leftJoin(files, eq(files.id, chatMessages.fileId))
    .leftJoin(reporter, eq(reporter.id, chatReports.reporterId))
    .leftJoin(sender, eq(sender.id, chatMessages.senderId))
    .leftJoin(resolver, eq(resolver.id, chatReports.resolvedBy))
    .leftJoin(schools, eq(schools.id, chatReports.schoolId))
    .where(status === 'all' ? undefined : eq(chatReports.status, status))
    .orderBy(desc(chatReports.createdAt))
    .limit(limit);
  const senderIds = [...new Set(rows.map((r) => r.senderId).filter((x): x is string => Boolean(x)))];
  const bans = senderIds.length ? await db.select({ userId: chatBans.userId, until: chatBans.until }).from(chatBans).where(inArray(chatBans.userId, senderIds)) : [];
  const banBy = new Map(bans.filter((b) => b.until.getTime() > Date.now()).map((b) => [b.userId, b.until]));
  const [counts] = await db.select({ open: sql<number>`count(*) filter (where ${chatReports.status} = 'open')::int` }).from(chatReports);
  return {
    openCount: counts?.open ?? 0,
    items: rows.map((r) => ({
      ...r,
      // The text as written (kept even when deleted for everyone), with its earlier wordings.
      text: r.body,
      file: r.fileId && r.fileName ? { id: r.fileId, name: r.fileName, mime: r.fileMime } : null,
      senderBannedUntil: r.senderId ? (banBy.get(r.senderId) ?? null) : null,
    })),
  };
}

/** The school's reports (the administration, in its own school). */
export async function schoolReports(status: ReportStatus | 'all' = 'open', limit = 100) {
  return queryReports(status, Math.min(Math.max(limit, 1), 200));
}

/** Every school's reports (the platform owner, platform mode). */
export async function platformReports(status: ReportStatus | 'all' = 'open', limit = 100) {
  return asPlatform(() => queryReports(status, Math.min(Math.max(limit, 1), 200)));
}

export type ResolveAction = 'hide' | 'ban' | 'dismiss';

async function resolveIn(actor: { id: string }, reportId: string, input: { action: ResolveAction; days?: number | null; note?: string | null }) {
  const r = await db.query.chatReports.findFirst({ where: eq(chatReports.id, reportId) });
  if (!r) throw notFound('Shikoyat topilmadi');
  const m = await db.query.chatMessages.findFirst({ where: eq(chatMessages.id, r.messageId) });
  if (!m) throw notFound('Xabar topilmadi');
  const note = (input.note ?? '').trim().slice(0, 300) || null;
  const days = input.action === 'ban' ? Math.round(Number(input.days ?? 0)) : 0;
  if (input.action === 'ban' && (!Number.isFinite(days) || days < 1 || days > 30)) throw badRequest('Cheklov 1–30 kun bo‘lsin');
  if (input.action === 'ban' && !m.senderId) throw badRequest('Yuboruvchi topilmadi');
  await db.transaction(async (tx) => {
    if (input.action === 'hide' || input.action === 'ban') {
      // Deleted for everyone; the text stays only for this review.
      await tx
        .update(chatMessages)
        .set({ deletedAt: m.deletedAt ?? sql`now()` })
        .where(eq(chatMessages.id, m.id));
      await tx.delete(chatReactions).where(eq(chatReactions.messageId, m.id));
      await tx
        .update(chatConversations)
        .set({ pinnedMessageId: null })
        .where(and(eq(chatConversations.id, m.conversationId), eq(chatConversations.pinnedMessageId, m.id)));
    }
    if (input.action === 'ban' && m.senderId) {
      const until = new Date(Date.now() + days * 86_400_000);
      await tx
        .insert(chatBans)
        .values({ userId: m.senderId, until, reason: note, createdBy: actor.id })
        .onConflictDoUpdate({ target: chatBans.userId, set: { until, reason: note, createdBy: actor.id, createdAt: sql`now()` } });
    }
    // Every open report about this message gets the same decision.
    await tx
      .update(chatReports)
      .set({
        status: input.action === 'dismiss' ? 'dismissed' : 'resolved',
        action: input.action === 'dismiss' ? 'none' : input.action === 'ban' ? 'banned' : 'hidden',
        resolvedBy: actor.id,
        resolvedAt: sql`now()`,
      })
      .where(and(eq(chatReports.messageId, m.id), eq(chatReports.status, 'open')));
    await audit(tx, actor.id, 'chat.report.resolve', 'chat_message', m.id, { reportId, action: input.action, days: days || null, senderId: m.senderId, note });
  });
  const people = await db.select({ userId: chatParticipants.userId }).from(chatParticipants).where(eq(chatParticipants.conversationId, m.conversationId));
  if (input.action !== 'dismiss')
    void publishToUsers(
      people.map((p) => p.userId),
      'chat',
      { c: m.conversationId },
    );
}

/** The school's administration decides on a report of its own school. */
export async function resolveSchoolReport(actor: Actor, reportId: string, input: { action: ResolveAction; days?: number | null; note?: string | null }) {
  if (actor.role !== 'admin') throw forbidden();
  return resolveIn(actor, reportId, input);
}

/** The platform owner decides on any school's report (inside that school, so its audit and data stay there). */
export async function resolvePlatformReport(actor: { id: string; role: string }, reportId: string, input: { action: ResolveAction; days?: number | null; note?: string | null }) {
  if (actor.role !== 'super_admin') throw forbidden();
  const [r] = await asPlatform(() => db.select({ schoolId: chatReports.schoolId }).from(chatReports).where(eq(chatReports.id, reportId)).limit(1));
  if (!r) throw notFound('Shikoyat topilmadi');
  return withSchool(r.schoolId, () => resolveIn(actor, reportId, input));
}

/**
 * The file of a reported message, for its review: the reviewer gets that one file (logged), never the rest of the
 * conversation. A deleted message's file stays reviewable here.
 */
async function reportFileIn(actor: { id: string }, reportId: string) {
  const [r] = await db.select({ fileId: chatMessages.fileId }).from(chatReports).innerJoin(chatMessages, eq(chatMessages.id, chatReports.messageId)).where(eq(chatReports.id, reportId)).limit(1);
  if (!r) throw notFound('Shikoyat topilmadi');
  if (!r.fileId) throw notFound('Bu xabarda fayl yo‘q');
  const file = await db.query.files.findFirst({ where: eq(files.id, r.fileId) });
  if (!file) throw notFound('Fayl topilmadi');
  await db.transaction((tx) => audit(tx, actor.id, 'chat.report.file', 'chat_report', reportId, { fileId: file.id }));
  return file;
}

export async function schoolReportFile(actor: Actor, reportId: string) {
  if (actor.role !== 'admin') throw forbidden();
  return reportFileIn(actor, reportId);
}

export async function platformReportFile(actor: { id: string; role: string }, reportId: string) {
  if (actor.role !== 'super_admin') throw forbidden();
  const [r] = await asPlatform(() => db.select({ schoolId: chatReports.schoolId }).from(chatReports).where(eq(chatReports.id, reportId)).limit(1));
  if (!r) throw notFound('Shikoyat topilmadi');
  return withSchool(r.schoolId, () => reportFileIn(actor, reportId));
}

/** Lift a chat ban early. */
export async function liftBan(actor: { id: string }, userId: string) {
  await db.transaction(async (tx) => {
    await tx.delete(chatBans).where(eq(chatBans.userId, userId));
    await audit(tx, actor.id, 'chat.ban.lift', 'user', userId, {});
  });
}
