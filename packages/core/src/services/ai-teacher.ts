/**
 * Ziyo for teachers: a test (multiple choice) or an assignment for one of the teacher's own
 * classes and subjects, optionally on a topic of the yearly plan. Only the subject, the grade and
 * the topic are sent to the AI — never names or records of students. The result is a draft: the
 * teacher reviews and edits it before giving it as homework (the answer key is never put into the
 * students' text).
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { AiProviderError, getAiProvider } from '../ai/provider.js';
import { env } from '../config.js';
import { db } from '../db/index.js';
import { topics } from '../db/schema.js';
import { AppError, badRequest } from '../lib/errors.js';
import { getAssignment } from './academic.js';
import { assertAssignmentAccess, type Actor } from './access.js';
import { recordTokens, refundReply, reserveReply } from './ai.js';
import { aiAccess } from './ai-policy.js';

export type MaterialRequest = {
  assignmentId: string;
  topicId?: string | null;
  /** Free-text topic when the yearly plan has none. */
  topicText?: string | null;
  kind: 'test' | 'assignment';
  count: number;
  difficulty: 'easy' | 'medium' | 'hard';
};

const LEVEL = { easy: 'oson', medium: 'o‘rtacha', hard: 'qiyin' } as const;
const LETTERS = ['A', 'B', 'C', 'D'];

const TestShape = z.object({
  title: z.string().trim().min(2).max(160),
  questions: z
    .array(
      z.object({
        question: z.string().trim().min(3).max(800),
        options: z.array(z.string().trim().min(1).max(300)).length(4),
        answer: z.number().int().min(0).max(3),
        explanation: z.string().trim().max(800).default(''),
      }),
    )
    .min(1)
    .max(30),
});
const AssignmentShape = z.object({
  title: z.string().trim().min(2).max(160),
  tasks: z.array(z.string().trim().min(3).max(1200)).min(1).max(20),
  criteria: z.string().trim().max(1500).default(''),
});

export type GeneratedTest = z.infer<typeof TestShape> & { kind: 'test'; studentText: string; answerKey: string };
export type GeneratedAssignment = z.infer<typeof AssignmentShape> & { kind: 'assignment'; studentText: string };

/** The first JSON object in a reply (models sometimes wrap it in ``` fences or add a sentence). */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function prompts(info: { subjectName: string; gradeLevel: number }, topic: string | null, r: MaterialRequest) {
  const system = [
    `Sen — o‘qituvchiga yordam beruvchi «Ziyo». Fan: ${info.subjectName}, ${info.gradeLevel}-sinf (O‘zbekiston umumta’lim maktabi dasturi).`,
    'Mazmun faktik jihatdan to‘g‘ri, sinf darajasiga mos va o‘zbek tilida (lotin yozuvida) bo‘lsin.',
    'Javobni FAQAT bitta JSON obyekt ko‘rinishida qaytar — undan oldin ham, keyin ham hech qanday matn yozma.',
  ].join('\n');
  const about = topic ? `Mavzu: «${topic}».` : 'Mavzu: shu sinf dasturidagi mos mavzu (o‘qituvchi aniq ko‘rsatmagan).';
  const user =
    r.kind === 'test'
      ? [
          `${about} ${r.count} ta test savoli tuz, qiyinligi: ${LEVEL[r.difficulty]}.`,
          'Har bir savolda 4 ta variant bo‘lsin, faqat bittasi to‘g‘ri. To‘g‘ri javob o‘rni turlicha bo‘lsin.',
          'JSON tuzilishi: {"title": "…", "questions": [{"question": "…", "options": ["…","…","…","…"], "answer": 0, "explanation": "nega to‘g‘ri — 1 jumla"}]}',
          '"answer" — to‘g‘ri variantning tartib raqami (0 dan 3 gacha).',
        ].join('\n')
      : [
          `${about} Uy vazifasi tuz: ${r.count} ta topshiriq, qiyinligi: ${LEVEL[r.difficulty]}.`,
          'Topshiriqlar aniq, bajarsa bo‘ladigan va mavzuni mustahkamlaydigan bo‘lsin; javoblarini yozma.',
          'JSON tuzilishi: {"title": "…", "tasks": ["1-topshiriq matni", "…"], "criteria": "baholash mezonlari (qisqa)"}',
        ].join('\n');
  return { system, user };
}

/** What students see: questions and options only — the answer key stays with the teacher. */
function testText(t: z.infer<typeof TestShape>) {
  return t.questions.map((q, i) => `${i + 1}. ${q.question}\n${q.options.map((o, j) => `   ${LETTERS[j]}) ${o}`).join('\n')}`).join('\n\n');
}

export async function generateTeacherMaterial(me: Actor & { id: string }, r: MaterialRequest): Promise<GeneratedTest | GeneratedAssignment> {
  const ta = await assertAssignmentAccess(me, r.assignmentId);
  const info = await getAssignment(ta.id);
  if (!info) throw badRequest('Biriktiruv topilmadi');
  let topic = r.topicText?.trim() || null;
  if (r.topicId) {
    const t = await db.query.topics.findFirst({ where: and(eq(topics.id, r.topicId), eq(topics.subjectId, info.subjectId), eq(topics.gradeLevel, info.gradeLevel)) });
    if (!t) throw badRequest('Mavzu bu fan va sinfga tegishli emas');
    topic = t.description ? `${t.title} — ${t.description.slice(0, 600)}` : t.title;
  }
  const provider = await getAiProvider();
  if (!provider) throw new AppError(503, 'ai_disabled', 'AI yordamchi hali yoqilmagan.');
  const access = await aiAccess(me);
  if (!access.ok) throw new AppError(access.status, access.code, access.message);
  if (!(await reserveReply(me.id, access.dailyLimit))) {
    throw new AppError(429, 'ai_daily_limit', `Bugungi limit tugadi (${access.dailyLimit} ta javob). Ertaga yana foydalanishingiz mumkin.`);
  }
  const { system, user } = prompts(info, topic, r);
  let text = '';
  let usage: { inputTokens: number | null; outputTokens: number | null } = { inputTokens: null, outputTokens: null };
  try {
    const signal = AbortSignal.timeout(env.AI_TIMEOUT_MS);
    // A test needs more room than a chat answer.
    const maxTokens = Math.max(env.AI_MAX_OUTPUT_TOKENS, Math.min(8000, 400 + r.count * 220));
    for await (const ev of provider.stream({ system, messages: [{ role: 'user', content: user }], maxTokens, signal, meta: { userId: me.id, channel: 'web' } })) {
      if (ev.type === 'text') text += ev.text;
      else usage = ev;
    }
  } catch (err) {
    await refundReply(me.id).catch(() => undefined);
    if (err instanceof AiProviderError) throw new AppError(502, 'ai_failed', err.message);
    throw new AppError(502, 'ai_failed', 'Ziyo javob bermadi. Birozdan so‘ng qayta urinib ko‘ring.');
  }
  await recordTokens(me.id, usage.inputTokens, usage.outputTokens).catch(() => undefined);
  const raw = extractJson(text);
  if (r.kind === 'test') {
    const parsed = TestShape.safeParse(raw);
    if (!parsed.success) throw new AppError(502, 'ai_bad_output', 'Ziyo javobini test ko‘rinishida o‘qib bo‘lmadi. Qayta urinib ko‘ring.');
    const t = parsed.data;
    return {
      kind: 'test',
      ...t,
      studentText: testText(t),
      answerKey: t.questions.map((q, i) => `${i + 1}-${LETTERS[q.answer]}`).join(', '),
    };
  }
  const parsed = AssignmentShape.safeParse(raw);
  if (!parsed.success) throw new AppError(502, 'ai_bad_output', 'Ziyo javobini topshiriq ko‘rinishida o‘qib bo‘lmadi. Qayta urinib ko‘ring.');
  const a = parsed.data;
  return {
    kind: 'assignment',
    ...a,
    studentText: `${a.tasks.map((t, i) => `${i + 1}. ${t}`).join('\n\n')}${a.criteria ? `\n\nBaholash: ${a.criteria}` : ''}`,
  };
}
