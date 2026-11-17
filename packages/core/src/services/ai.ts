/**
 * Persistence for AI assistant conversations. Every function takes the owner's user id and
 * scopes queries to it — a user can never read or delete someone else's conversation.
 */
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { aiConversations, aiMessages, aiUsage } from '../db/schema.js';
import { schoolToday } from '../lib/time.js';
import { notFound } from '../lib/errors.js';
import type { AiChatMessage } from '../ai/provider.js';

export type AiMessageStatus = 'complete' | 'error' | 'interrupted';

const messageColumns = {
  id: aiMessages.id,
  role: aiMessages.role,
  content: aiMessages.content,
  status: aiMessages.status,
  usedContext: aiMessages.usedContext,
  createdAt: aiMessages.createdAt,
} as const;

export async function listConversations(userId: string, limit = 50) {
  return db
    .select({ id: aiConversations.id, title: aiConversations.title, createdAt: aiConversations.createdAt, updatedAt: aiConversations.updatedAt })
    .from(aiConversations)
    .where(eq(aiConversations.userId, userId))
    .orderBy(desc(aiConversations.updatedAt))
    .limit(limit);
}

export async function getOwnedConversation(userId: string, id: string) {
  const conv = await db.query.aiConversations.findFirst({ where: and(eq(aiConversations.id, id), eq(aiConversations.userId, userId)) });
  if (!conv) throw notFound('Suhbat topilmadi');
  return conv;
}

export async function conversationWithMessages(userId: string, id: string) {
  const conv = await getOwnedConversation(userId, id);
  const messages = await db.select(messageColumns).from(aiMessages).where(eq(aiMessages.conversationId, id)).orderBy(asc(aiMessages.createdAt));
  return { conversation: { id: conv.id, title: conv.title, createdAt: conv.createdAt, updatedAt: conv.updatedAt }, messages };
}

export async function createConversation(userId: string, firstMessage: string) {
  const title = firstMessage.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Yangi suhbat';
  const [row] = await db.insert(aiConversations).values({ userId, title }).returning();
  return row!;
}

export async function deleteConversation(userId: string, id: string) {
  const res = await db
    .delete(aiConversations)
    .where(and(eq(aiConversations.id, id), eq(aiConversations.userId, userId)))
    .returning({ id: aiConversations.id });
  if (res.length === 0) throw notFound('Suhbat topilmadi');
}

export async function deleteAllConversations(userId: string): Promise<number> {
  const res = await db.delete(aiConversations).where(eq(aiConversations.userId, userId)).returning({ id: aiConversations.id });
  return res.length;
}

export async function addMessage(
  conversationId: string,
  role: 'user' | 'assistant',
  content: string,
  opts: { status?: AiMessageStatus; usedContext?: boolean; inputTokens?: number | null; outputTokens?: number | null } = {},
) {
  const [row] = await db
    .insert(aiMessages)
    .values({
      conversationId,
      role,
      content,
      status: opts.status ?? 'complete',
      usedContext: opts.usedContext ?? false,
      inputTokens: opts.inputTokens ?? null,
      outputTokens: opts.outputTokens ?? null,
    })
    .returning(messageColumns);
  await db.update(aiConversations).set({ updatedAt: new Date() }).where(eq(aiConversations.id, conversationId));
  return row!;
}

/** Removes trailing assistant replies (used by "retry") and returns how many were removed. */
export async function dropTrailingAssistant(conversationId: string): Promise<number> {
  const rows = await db.select({ id: aiMessages.id, role: aiMessages.role }).from(aiMessages).where(eq(aiMessages.conversationId, conversationId)).orderBy(desc(aiMessages.createdAt)).limit(5);
  const trailing: string[] = [];
  for (const r of rows) {
    if (r.role !== 'assistant') break;
    trailing.push(r.id);
  }
  if (trailing.length) await db.delete(aiMessages).where(inArray(aiMessages.id, trailing));
  return trailing.length;
}

/**
 * Conversation history in the shape the provider expects: starts with a user turn,
 * alternates roles (consecutive turns are merged), skips failed replies, bounded in size.
 */
export async function historyForProvider(conversationId: string, maxMessages = 24, maxChars = 24_000): Promise<AiChatMessage[]> {
  const rows = await db
    .select({ role: aiMessages.role, content: aiMessages.content })
    .from(aiMessages)
    .where(and(eq(aiMessages.conversationId, conversationId), ne(aiMessages.status, 'error')))
    .orderBy(desc(aiMessages.createdAt))
    .limit(maxMessages);
  rows.reverse();
  const merged: AiChatMessage[] = [];
  for (const r of rows) {
    if (!r.content.trim()) continue;
    const last = merged[merged.length - 1];
    if (last && last.role === r.role) last.content += `\n\n${r.content}`;
    else merged.push({ role: r.role, content: r.content });
  }
  while (merged.length && merged[0]!.role !== 'user') merged.shift();
  // Keep the most recent turns within the character budget.
  let total = 0;
  let start = merged.length;
  while (start > 0 && total + merged[start - 1]!.content.length <= maxChars) {
    total += merged[start - 1]!.content.length;
    start--;
  }
  const out = merged.slice(start);
  while (out.length && out[0]!.role !== 'user') out.shift();
  return out;
}

/** Replies used today (school time zone). */
export async function repliesToday(userId: string): Promise<number> {
  const row = await db.query.aiUsage.findFirst({ where: and(eq(aiUsage.userId, userId), eq(aiUsage.day, schoolToday())) });
  return row?.replies ?? 0;
}

/**
 * Atomically reserves one reply from today's quota. Returns false when the limit is reached.
 * A single upsert with a guarded update means parallel requests cannot exceed the limit.
 */
export async function reserveReply(userId: string, dailyLimit: number): Promise<boolean> {
  const day = schoolToday();
  const rows = await db
    .insert(aiUsage)
    .values({ userId, day, replies: 1 })
    .onConflictDoUpdate({
      target: [aiUsage.userId, aiUsage.day],
      set: { replies: sql`${aiUsage.replies} + 1` },
      setWhere: sql`${aiUsage.replies} < ${dailyLimit}`,
    })
    .returning({ replies: aiUsage.replies });
  return rows.length > 0 && rows[0]!.replies <= dailyLimit;
}

export async function recordTokens(userId: string, inputTokens: number | null, outputTokens: number | null): Promise<void> {
  if (!inputTokens && !outputTokens) return;
  await db
    .update(aiUsage)
    .set({ inputTokens: sql`${aiUsage.inputTokens} + ${inputTokens ?? 0}`, outputTokens: sql`${aiUsage.outputTokens} + ${outputTokens ?? 0}` })
    .where(and(eq(aiUsage.userId, userId), eq(aiUsage.day, schoolToday())));
}

/** Gives a reserved reply back (the provider failed before producing anything). */
export async function refundReply(userId: string): Promise<void> {
  await db
    .update(aiUsage)
    .set({ replies: sql`greatest(${aiUsage.replies} - 1, 0)` })
    .where(and(eq(aiUsage.userId, userId), eq(aiUsage.day, schoolToday())));
}
