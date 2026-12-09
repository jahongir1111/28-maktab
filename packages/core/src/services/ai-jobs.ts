/**
 * «Ziyo» for the Telegram bot through the one backend. The bot process has no AI keys: it queues a
 * question (ai_jobs + NOTIFY), the website server answers it with exactly the website's providers,
 * order, daily limit and conversation history (the chat shows up on the website and in the app too),
 * and the bot picks the answer up. If the website server is not running, the question expires with
 * a clear message instead of waiting forever.
 */
import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import { env } from '../config.js';
import { asPlatform, db, withSchool } from '../db/index.js';
import { aiJobs, isSchoolRole, users } from '../db/schema.js';
import { AiProviderError, getAiProvider } from '../ai/provider.js';
import { buildSystemPrompt } from '../ai/prompt.js';
import { AppError } from '../lib/errors.js';
import { addMessage, createConversation, getOwnedConversation, historyForProvider, recordTokens, refundReply, reserveReply } from './ai.js';
import { aiAccess } from './ai-policy.js';
import { languageChoice } from './languages.js';

export const AI_JOBS_CHANNEL = 'm28_ai_jobs';
/** A question nobody picked up within this time expires (the website server is not running). */
const PICKUP_MS = 45_000;
/** Longest an answer may take (all fallback providers included). */
const ANSWER_MS = 4 * 60_000;

export type AiJobResult = {
  status: 'done' | 'error' | 'expired';
  answer: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  conversationId: string | null;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- bot side

/** Queues a question of `userId`; returns the job id. */
export async function queueAiQuestion(userId: string, question: string, conversationId: string | null, opts: { contextStudentId?: string | null } = {}): Promise<string> {
  const text = question.trim();
  if (!text) throw new AppError(400, 'bad_request', 'Savol bo‘sh');
  if (text.length > 4000) throw new AppError(400, 'bad_request', 'Savol 4000 belgidan oshmasin');
  const [row] = await db
    .insert(aiJobs)
    .values({ userId, question: text, conversationId, contextStudentId: opts.contextStudentId ?? null })
    .returning({ id: aiJobs.id });
  await db.execute(sql`select pg_notify(${AI_JOBS_CHANNEL}, ${row!.id})`);
  return row!.id;
}

/** Waits for the website server's answer (polling the job row). Times can be shortened for tests. */
export async function waitForAiJob(id: string, limits: { pickupMs?: number; answerMs?: number } = {}): Promise<AiJobResult> {
  const pickupMs = limits.pickupMs ?? PICKUP_MS;
  const answerMs = limits.answerMs ?? ANSWER_MS;
  const started = Date.now();
  let delay = 400;
  for (;;) {
    const job = await db.query.aiJobs.findFirst({ where: eq(aiJobs.id, id) });
    if (!job) return { status: 'error', answer: null, errorCode: 'not_found', errorMessage: 'Savol topilmadi.', conversationId: null };
    if (job.status === 'done' || job.status === 'error' || job.status === 'expired') {
      return { status: job.status, answer: job.answer, errorCode: job.errorCode, errorMessage: job.errorMessage, conversationId: job.conversationId };
    }
    const waited = Date.now() - started;
    if ((job.status === 'pending' && waited > pickupMs) || waited > answerMs) {
      const message =
        job.status === 'pending'
          ? 'AI javob bera olmadi: sayt serveri hozir ishlamayapti (savollar u orqali javoblanadi). Birozdan so‘ng qayta urinib ko‘ring.'
          : 'Javob juda kechikdi. Birozdan so‘ng qayta urinib ko‘ring.';
      const expired = await db
        .update(aiJobs)
        .set({ status: 'expired', errorCode: 'expired', errorMessage: message, finishedAt: new Date() })
        .where(and(eq(aiJobs.id, id), eq(aiJobs.status, job.status)))
        .returning({ id: aiJobs.id });
      if (expired.length) return { status: 'expired', answer: null, errorCode: 'expired', errorMessage: message, conversationId: job.conversationId };
      continue; // finished in the meantime
    }
    await sleep(delay);
    delay = Math.min(1500, Math.round(delay * 1.3));
  }
}

// ---------------------------------------------------------------- website server side

async function finish(id: string, set: Partial<typeof aiJobs.$inferInsert>) {
  await db
    .update(aiJobs)
    .set({ ...set, finishedAt: new Date() })
    .where(and(eq(aiJobs.id, id), eq(aiJobs.status, 'working')));
}

export type AiJob = typeof aiJobs.$inferSelect;

/** Answers one claimed question; never throws (failures are written to the job). */
export function answerAiJob(job: AiJob): Promise<void> {
  // In the asker's school: their records, their school's AI usage (docs/MULTI_SCHOOL.md).
  return withSchool(job.schoolId, async () => {
    try {
      await answer(job);
    } catch (err) {
      console.error('[ai] bot question failed:', err instanceof Error ? err.message : err);
      await finish(job.id, { status: 'error', errorCode: 'failed', errorMessage: 'Javob olishda xatolik yuz berdi. Qayta urinib ko‘ring.' }).catch(() => undefined);
    }
  });
}

async function answer(job: AiJob): Promise<void> {
  const user = await db.query.users.findFirst({ where: eq(users.id, job.userId) });
  if (!user?.isActive) return finish(job.id, { status: 'error', errorCode: 'forbidden', errorMessage: 'Hisob faol emas.' });
  const provider = await getAiProvider();
  if (!provider) {
    return finish(job.id, {
      status: 'error',
      errorCode: 'ai_disabled',
      errorMessage: 'Ziyo hozircha yoqilmagan: ma’muriyat saytdagi «AI sozlamalari» bo‘limida AI kalitini ulashi kerak (bepul kalit — 3 qadam).',
    });
  }
  // The school's rules (on/off, role, trial, decision B) — the same check as the website's.
  const access = await aiAccess(user);
  if (!access.ok) return finish(job.id, { status: 'error', errorCode: access.code, errorMessage: access.message });
  if (!(await reserveReply(user.id, access.dailyLimit))) {
    return finish(job.id, { status: 'error', errorCode: 'ai_daily_limit', errorMessage: `Bugungi limit tugadi (${access.dailyLimit} ta javob). Ertaga yana foydalanishingiz mumkin.` });
  }
  const conv = (job.conversationId ? await getOwnedConversation(user.id, job.conversationId).catch(() => null) : null) ?? (await createConversation(user.id, job.question));
  await addMessage(conv.id, 'user', job.question);
  // «Ziyo» is for the school's people only (the platform owner has no school data to ask about).
  const role = user.role;
  if (!isSchoolRole(role)) return finish(job.id, { status: 'error', errorCode: 'ai_forbidden', errorMessage: 'Ziyo faqat maktab foydalanuvchilari uchun.' });
  const me = {
    id: user.id,
    role,
    login: user.login,
    fullName: user.fullName,
    mustChangePassword: user.mustChangePassword,
    verified: Boolean(user.phoneVerifiedAt || user.telegramVerifiedAt),
    schoolId: user.schoolId,
    schoolName: null,
    schoolLogoUrl: null,
    ...(await languageChoice(user.language, user.schoolId)),
  };
  // Records only when asked for one student — the student themself or a parent's linked child
  // (checked again here: the link may have been removed since the question was asked).
  const withData = Boolean(job.contextStudentId) && (user.role === 'parent' || (user.role === 'student' && job.contextStudentId === user.id));
  const prompt = withData ? buildSystemPrompt(me, true, { childId: user.role === 'parent' ? job.contextStudentId : null }) : buildSystemPrompt(me, false);
  const [system, messages] = await Promise.all([prompt, historyForProvider(conv.id)]);
  let text = '';
  let usage: { inputTokens: number | null; outputTokens: number | null; provider?: string } = { inputTokens: null, outputTokens: null };
  try {
    for await (const ev of provider.stream({ system, messages, maxTokens: env.AI_MAX_OUTPUT_TOKENS, signal: AbortSignal.timeout(ANSWER_MS - 10_000), meta: { userId: user.id, channel: 'bot' } })) {
      if (ev.type === 'text') text += ev.text;
      else usage = ev;
    }
    const reply = text.trim() || 'Javob bo‘sh qaytdi. Savolni boshqacha yozib ko‘ring.';
    await addMessage(conv.id, 'assistant', reply, usage);
    await recordTokens(user.id, usage.inputTokens, usage.outputTokens);
    await finish(job.id, { status: 'done', answer: reply, conversationId: conv.id, provider: usage.provider ?? provider.name });
  } catch (err) {
    const e = err instanceof AiProviderError ? err : AiProviderError.of('unknown', undefined, err instanceof Error ? err.message : String(err));
    if (!text.trim()) await refundReply(user.id).catch(() => undefined);
    await addMessage(conv.id, 'assistant', text, { status: 'error' }).catch(() => undefined);
    await finish(job.id, { status: 'error', errorCode: e.code, errorMessage: e.message, conversationId: conv.id });
  }
}

/**
 * Claims up to `limit` waiting questions (several servers never take the same one) — of every school,
 * in platform mode; each is then answered in its own school ({@link answerAiJob}).
 */
export function claimAiJobs(limit: number): Promise<AiJob[]> {
  return asPlatform(() => claimJobs(limit));
}

async function claimJobs(limit: number): Promise<AiJob[]> {
  if (limit <= 0) return [];
  // Questions nobody took in time: the bot has already told the user.
  await db
    .update(aiJobs)
    .set({ status: 'expired', errorCode: 'expired', finishedAt: new Date() })
    .where(and(eq(aiJobs.status, 'pending'), lt(aiJobs.createdAt, new Date(Date.now() - PICKUP_MS * 2))));
  return db.transaction(async (tx) => {
    const ids = await tx.select({ id: aiJobs.id }).from(aiJobs).where(eq(aiJobs.status, 'pending')).orderBy(aiJobs.createdAt).limit(limit).for('update', { skipLocked: true });
    if (ids.length === 0) return [];
    return tx
      .update(aiJobs)
      .set({ status: 'working', startedAt: new Date() })
      .where(
        inArray(
          aiJobs.id,
          ids.map((r) => r.id),
        ),
      )
      .returning();
  });
}

/** Claims and answers waiting questions, waiting for the answers (tests, one-off runs). */
export async function processAiJobs(limit = 4): Promise<number> {
  const claimed = await claimAiJobs(limit);
  await Promise.all(claimed.map((job) => answerAiJob(job)));
  return claimed.length;
}

/** A question left "working" by a server that stopped mid-answer is released after a while. */
export async function releaseStuckAiJobs(): Promise<void> {
  await asPlatform(() =>
    db
      .update(aiJobs)
      .set({ status: 'error', errorCode: 'interrupted', errorMessage: 'Javob yozilayotganda server qayta ishga tushdi. Savolni qayta yuboring.', finishedAt: new Date() })
      .where(and(eq(aiJobs.status, 'working'), lt(aiJobs.startedAt, new Date(Date.now() - ANSWER_MS - 60_000)))),
  );
}
