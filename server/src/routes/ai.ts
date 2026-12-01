import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { env } from '../config.js';
import { requireRole, requireUser, type SchoolUser } from '../auth/session.js';
import { AiProviderError, aiEnabled, getAiProvider, type AiProvider } from '@m28/core/ai/provider.js';
import { buildSystemPrompt } from '@m28/core/ai/prompt.js';
import { AppError, conflict, forbidden } from '@m28/core/lib/errors.js';
import { idParam, parse, uuid } from '@m28/core/lib/validate.js';
import * as ai from '@m28/core/services/ai.js';
import { accessError, aiAccess, aiStatusFor, rateAiAnswer } from '@m28/core/services/ai-policy.js';
import { generateTeacherMaterial } from '@m28/core/services/ai-teacher.js';
import { childrenOf } from '@m28/core/services/linking.js';

/** One reply at a time per user (single-process server; see README for scaling notes). */
const activeStreams = new Set<string>();

const ChatBody = z.object({
  conversationId: uuid.nullable().optional(),
  content: z.string().trim().min(1, 'Savol bo‘sh').max(4000, 'Savol 4000 belgidan oshmasin'),
  useMyData: z.boolean().default(false),
  /** Parent: use only this linked child's records (e.g. «explain my child's results»). */
  childId: uuid.nullable().optional(),
});
const RetryBody = z.object({ useMyData: z.boolean().default(false), childId: uuid.nullable().optional() });
const MaterialBody = z.object({
  assignmentId: uuid,
  topicId: uuid.nullable().optional(),
  topicText: z.string().trim().max(300).nullable().optional(),
  kind: z.enum(['test', 'assignment']),
  count: z.number().int().min(1).max(20),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
});

/** A parent may narrow the context to one child — only their own linked child. */
async function childFor(me: SchoolUser, childId: string | null | undefined): Promise<string | null> {
  if (!childId || me.role !== 'parent') return null;
  if (!(await childrenOf(me.id)).some((k) => k.id === childId)) throw forbidden('Bu farzand sizga bog‘lanmagan.');
  return childId;
}

export async function aiRoutes(app: FastifyInstance) {
  app.get('/api/ai/status', async (request) => {
    const me = requireUser(request);
    const status = await aiStatusFor(me);
    return {
      enabled: aiEnabled(),
      dailyLimit: status.access.ok ? status.access.dailyLimit : env.AI_DAILY_LIMIT,
      usedToday: await ai.repliesToday(me.id),
      // The school's rules for this person (services/ai-policy.ts) — the server checks them again before every answer.
      access: status.access,
      trial: status.trial,
    };
  });

  /** 👍 / 👎 (and a word) on one of this person's own answers — for the trial report. */
  app.post('/api/ai/messages/:id/feedback', { config: { rateLimit: { max: 60, timeWindow: '10 minutes' } } }, async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const body = parse(z.object({ rating: z.union([z.literal(1), z.literal(-1)]), comment: z.string().max(500).nullable().optional() }), request.body);
    return rateAiAnswer(me.id, id, body.rating, body.comment ?? null);
  });

  app.get('/api/ai/conversations', async (request) => {
    const me = requireUser(request);
    return { items: await ai.listConversations(me.id) };
  });

  app.get('/api/ai/conversations/:id', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    return ai.conversationWithMessages(me.id, id);
  });

  app.delete('/api/ai/conversations/:id', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    await ai.deleteConversation(me.id, id);
    return { ok: true };
  });

  app.delete('/api/ai/conversations', async (request) => {
    const me = requireUser(request);
    return { deleted: await ai.deleteAllConversations(me.id) };
  });

  const streamLimit = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };

  /** Ask a question. Creates the conversation when `conversationId` is omitted. Streams SSE. */
  app.post('/api/ai/chat', streamLimit, async (request, reply) => {
    const me = requireUser(request);
    const body = parse(ChatBody, request.body);
    const childId = await childFor(me, body.childId);
    const { provider, dailyLimit } = await preflight(me);
    try {
      const conv = body.conversationId ? await ai.getOwnedConversation(me.id, body.conversationId) : await ai.createConversation(me.id, body.content);
      await reserveOrThrow(me, dailyLimit);
      const userMessage = await ai.addMessage(conv.id, 'user', body.content, { usedContext: body.useMyData });
      await streamReply(request, reply, { me, provider, conversation: conv, userMessage, useMyData: body.useMyData, childId });
    } finally {
      activeStreams.delete(me.id);
    }
  });

  /** Regenerate the last answer of a conversation. Streams SSE. */
  app.post('/api/ai/conversations/:id/retry', streamLimit, async (request, reply) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const body = parse(RetryBody, request.body ?? {});
    const childId = await childFor(me, body.childId);
    const { provider, dailyLimit } = await preflight(me);
    try {
      const conv = await ai.getOwnedConversation(me.id, id);
      await reserveOrThrow(me, dailyLimit);
      await ai.dropTrailingAssistant(conv.id);
      await streamReply(request, reply, { me, provider, conversation: conv, userMessage: null, useMyData: body.useMyData, childId });
    } finally {
      activeStreams.delete(me.id);
    }
  });
}

/** Ziyo for teachers: a draft test or assignment for one of their own classes (see core ai-teacher). */
export async function aiTeacherRoutes(app: FastifyInstance) {
  app.post('/api/ai/teacher/material', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const body = parse(MaterialBody, request.body);
    if (activeStreams.has(me.id)) throw conflict('Oldingi javob hali yozilmoqda. Tugashini kuting.', 'ai_busy');
    activeStreams.add(me.id);
    try {
      return await generateTeacherMaterial(me, body);
    } finally {
      activeStreams.delete(me.id);
    }
  });
}

/**
 * Checks availability and the school's rules for this person (on/off, role, trial, decision B — on the server,
 * never only in the page), then claims the user's single streaming slot (released by the caller).
 */
async function preflight(me: SchoolUser): Promise<{ provider: AiProvider; dailyLimit: number }> {
  const provider = await getAiProvider();
  if (!provider) throw new AppError(503, 'ai_disabled', 'AI yordamchi hali yoqilmagan.');
  const access = await aiAccess(me);
  if (!access.ok) throw accessError(access);
  if (activeStreams.has(me.id)) throw conflict('Oldingi javob hali yozilmoqda. Tugashini kuting yoki to‘xtating.', 'ai_busy');
  activeStreams.add(me.id);
  return { provider, dailyLimit: access.dailyLimit };
}

async function reserveOrThrow(me: SchoolUser, dailyLimit: number) {
  if (!(await ai.reserveReply(me.id, dailyLimit))) {
    throw new AppError(429, 'ai_daily_limit', `Bugungi limit tugadi (${dailyLimit} ta javob). Ertaga yana foydalanishingiz mumkin.`);
  }
}

type StreamInput = {
  me: SchoolUser;
  provider: AiProvider;
  conversation: { id: string; title: string };
  userMessage: Awaited<ReturnType<typeof ai.addMessage>> | null;
  useMyData: boolean;
  childId: string | null;
};

/**
 * Server-Sent Events: `start` → `delta`* → `done` | `error`.
 * All validation happens before this point, so failures above still return normal JSON errors.
 */
async function streamReply(request: FastifyRequest, reply: FastifyReply, input: StreamInput) {
  const { me, provider, conversation } = input;
  const controller = new AbortController();
  let finished = false;

  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, {
    ...(reply.getHeaders() as Record<string, string>),
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  const send = (event: string, data: unknown) => {
    if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  // The client closed the connection (Stop button, navigation, network loss) → stop generating.
  res.on('close', () => {
    if (!finished) controller.abort();
  });
  const heartbeat = setInterval(() => {
    if (!res.writableEnded) res.write(': ping\n\n');
  }, 15_000);

  let text = '';
  try {
    send('start', { conversation: { id: conversation.id, title: conversation.title }, userMessage: input.userMessage });
    const [system, messages] = await Promise.all([buildSystemPrompt(me, input.useMyData, { childId: input.childId }), ai.historyForProvider(conversation.id)]);
    let usage: { inputTokens: number | null; outputTokens: number | null } = { inputTokens: null, outputTokens: null };
    // Bearer token = the mobile app; cookie session = the website (only for the usage log).
    const channel = request.headers.authorization ? 'mobile' : 'web';
    for await (const ev of provider.stream({ system, messages, maxTokens: env.AI_MAX_OUTPUT_TOKENS, signal: controller.signal, meta: { userId: me.id, channel } })) {
      if (ev.type === 'text') {
        text += ev.text;
        send('delta', { text: ev.text });
      } else {
        usage = ev;
      }
    }
    const saved = await ai.addMessage(conversation.id, 'assistant', text.trim() || 'Javob bo‘sh qaytdi. Savolni boshqacha yozib ko‘ring.', usage);
    await ai.recordTokens(me.id, usage.inputTokens, usage.outputTokens);
    send('done', { message: saved });
  } catch (err) {
    if (controller.signal.aborted) {
      if (text.trim()) await ai.addMessage(conversation.id, 'assistant', text, { status: 'interrupted' }).catch(() => undefined);
      else await ai.refundReply(me.id).catch(() => undefined);
    } else {
      const e = err instanceof AiProviderError ? err : new AiProviderError('failed', 'Javob olishda xatolik yuz berdi. Qayta urinib ko‘ring.');
      // Log the category only — never the prompt, the reply or the user's records.
      request.log.warn({ aiError: e.code, status: e.status }, 'ai reply failed');
      if (!(err instanceof AiProviderError)) request.log.error({ err }, 'ai unexpected error');
      if (!text.trim()) await ai.refundReply(me.id).catch(() => undefined);
      const saved = await ai.addMessage(conversation.id, 'assistant', text, { status: 'error' }).catch(() => null);
      send('error', { code: e.code, message: e.message, messageId: saved?.id ?? null });
    }
  } finally {
    finished = true;
    clearInterval(heartbeat);
    if (!res.writableEnded) res.end();
  }
}
