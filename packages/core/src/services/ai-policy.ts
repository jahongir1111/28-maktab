/**
 * A school's AI rules and its one-month trial (docs/AI.md «Sinov»): who may ask «Ziyo» and how many answers a day,
 * the trial's dates (optionally only chosen people), what the trial showed (from the usage log — real numbers,
 * never invented) and the administrator's decision after it:
 *
 *   A — «all»: every role keeps AI;
 *   B — «premium_students»: teachers, parents and the administration keep it; students with Premium or an AI
 *       permission the administration gave (it names a monthly price — information only).
 *
 * Nothing is decided by itself: when the trial ends the rules stay as they were until an administrator decides,
 * and nothing is ever charged. A school with no rules saved works as before (every role, the server's limit).
 */
import { and, count, desc, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import { env } from '../config.js';
import { db } from '../db/index.js';
import { currentTenant, requireSchoolId } from '../db/tenant.js';
import { aiConversations, aiFeedback, aiMessages, aiPolicies, aiRequests, aiStudentGrants, type AiRoleRules, users } from '../db/schema.js';
import { AppError, badRequest, conflict, notFound } from '../lib/errors.js';
import { audit } from './audit.js';
import { getAiSettings } from './ai-monitor.js';
import { hasPremium } from './subscriptions.js';

export const AI_ROLES = ['student', 'teacher', 'parent', 'admin'] as const;
export type AiRole = (typeof AI_ROLES)[number];
export const TRIAL_DAYS = 30;
const MAX_TRIAL_DAYS = 92;
const DAY = 86_400_000;
export type AiDecision = 'all' | 'premium_students';
export type TrialPhase = 'none' | 'scheduled' | 'active' | 'ended' | 'decided';

const ROLE_PLURAL: Record<AiRole, string> = { student: 'o‘quvchilar', teacher: 'o‘qituvchilar', parent: 'ota-onalar', admin: 'ma’muriyat' };

export function defaultRoles(limit = env.AI_DAILY_LIMIT): AiRoleRules {
  return Object.fromEntries(AI_ROLES.map((r) => [r, { allowed: true, dailyLimit: limit }])) as AiRoleRules;
}

export type AiPolicyView = {
  /** False: nothing saved for this school — everyone, the server's daily limit (as before). */
  configured: boolean;
  enabled: boolean;
  roles: AiRoleRules;
  trialStartsAt: Date | null;
  trialEndsAt: Date | null;
  trialUserIds: string[];
  decision: AiDecision | null;
  decidedAt: Date | null;
  studentPriceTiyin: number | null;
  phase: TrialPhase;
};

export function trialPhase(p: { decision: string | null; trialStartsAt: Date | null; trialEndsAt: Date | null }, now = new Date()): TrialPhase {
  if (p.decision) return 'decided';
  if (!p.trialStartsAt) return 'none';
  if (now < p.trialStartsAt) return 'scheduled';
  if (p.trialEndsAt && now >= p.trialEndsAt) return 'ended';
  return 'active';
}

function cleanRoles(raw: unknown): AiRoleRules {
  const base = defaultRoles();
  const src = (raw ?? {}) as Partial<Record<AiRole, Partial<{ allowed: boolean; dailyLimit: number }>>>;
  for (const r of AI_ROLES) {
    const x = src[r];
    if (!x) continue;
    base[r] = {
      allowed: x.allowed !== false,
      dailyLimit: Number.isInteger(x.dailyLimit) && (x.dailyLimit as number) >= 1 && (x.dailyLimit as number) <= 1000 ? (x.dailyLimit as number) : base[r].dailyLimit,
    };
  }
  return base;
}

/** This school's rules (platform mode — the platform owner — has none: as before). */
export async function getAiPolicy(now = new Date()): Promise<AiPolicyView> {
  const ctx = currentTenant();
  const row = ctx.platform || !ctx.schoolId ? undefined : (await db.select().from(aiPolicies).where(eq(aiPolicies.schoolId, ctx.schoolId)).limit(1))[0];
  if (!row) {
    return {
      configured: false,
      enabled: true,
      roles: defaultRoles(),
      trialStartsAt: null,
      trialEndsAt: null,
      trialUserIds: [],
      decision: null,
      decidedAt: null,
      studentPriceTiyin: null,
      phase: 'none',
    };
  }
  const view = {
    configured: true,
    enabled: row.enabled,
    roles: cleanRoles(row.roles),
    trialStartsAt: row.trialStartsAt,
    trialEndsAt: row.trialEndsAt,
    trialUserIds: row.trialUserIds ?? [],
    decision: (row.decision as AiDecision | null) ?? null,
    decidedAt: row.decidedAt,
    studentPriceTiyin: row.studentPriceTiyin,
  };
  return { ...view, phase: trialPhase(view, now) };
}

export type AiAccess = { ok: true; dailyLimit: number; phase: TrialPhase } | { ok: false; status: number; code: string; message: string; phase: TrialPhase };

const fmtDay = (d: Date) => new Intl.DateTimeFormat('uz-UZ', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
const fmtSom = (tiyin: number) => `${String(Math.round(tiyin / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so‘m`;

async function activeGrant(userId: string, now: Date): Promise<boolean> {
  const [g] = await db
    .select({ until: aiStudentGrants.until })
    .from(aiStudentGrants)
    .where(and(eq(aiStudentGrants.userId, userId), gte(aiStudentGrants.until, now)))
    .limit(1);
  return Boolean(g);
}

/**
 * May this person ask Ziyo now, and how many answers a day? Checked on the server before every answer (site,
 * app, Telegram); the pages only show what this says.
 */
export async function aiAccess(user: { id: string; role: string }, now = new Date()): Promise<AiAccess> {
  if (!(AI_ROLES as readonly string[]).includes(user.role)) return { ok: true, dailyLimit: env.AI_DAILY_LIMIT, phase: 'none' };
  const role = user.role as AiRole;
  const p = await getAiPolicy(now);
  if (!p.configured) return { ok: true, dailyLimit: env.AI_DAILY_LIMIT, phase: 'none' };
  const deny = (status: number, code: string, message: string): AiAccess => ({ ok: false, status, code, message, phase: p.phase });
  if (!p.enabled) return deny(503, 'ai_off', 'AI yordamchi maktabingizda hozircha o‘chirilgan.');
  const rule = p.roles[role];
  if (!rule.allowed) return deny(403, 'ai_role_off', `AI yordamchi hozircha ${ROLE_PLURAL[role]} uchun yoqilmagan.`);
  if (role !== 'admin' && p.phase === 'scheduled' && p.trialStartsAt) return deny(403, 'ai_trial_not_started', `AI sinovi ${fmtDay(p.trialStartsAt)} kuni boshlanadi.`);
  if (role !== 'admin' && p.phase !== 'none' && p.phase !== 'decided' && p.trialUserIds.length > 0 && !p.trialUserIds.includes(user.id)) {
    return deny(403, 'ai_trial_only', 'AI hozir sinov bosqichida — faqat sinovga tanlangan foydalanuvchilar uchun ochiq.');
  }
  if (role === 'student' && p.phase === 'decided' && p.decision === 'premium_students') {
    if (!(await hasPremium(user.id)) && !(await activeGrant(user.id, now))) {
      const price = p.studentPriceTiyin ? ` yoki AI ruxsati (oyiga ${fmtSom(p.studentPriceTiyin)})` : '';
      return deny(402, 'ai_premium_required', `AI yordamchi o‘quvchilar uchun Premium obuna${price} bilan ishlaydi. Buning uchun maktab ma’muriyatiga murojaat qiling — avtomatik to‘lov yo‘q.`);
    }
  }
  return { ok: true, dailyLimit: rule.dailyLimit, phase: p.phase };
}

export type AiPolicyInput = {
  enabled: boolean;
  roles: AiRoleRules;
  trialStartsAt: string | null;
  trialEndsAt: string | null;
  trialUserIds: string[];
  studentPriceTiyin: number | null;
  /** A new trial after a decision: the decision is set aside until the administrator decides again. */
  newTrial?: boolean;
};

export async function saveAiPolicy(adminId: string, input: AiPolicyInput, now = new Date()): Promise<AiPolicyView> {
  const schoolId = requireSchoolId();
  const roles = cleanRoles(input.roles);
  const start = input.trialStartsAt ? new Date(input.trialStartsAt) : null;
  let end = input.trialEndsAt ? new Date(input.trialEndsAt) : null;
  if ((start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime()))) throw badRequest('Sana noto‘g‘ri');
  if (end && !start) throw badRequest('Sinov boshlanish sanasini ham kiriting');
  if (start && !end) end = new Date(start.getTime() + TRIAL_DAYS * DAY);
  if (start && end && end <= start) throw badRequest('Sinov tugash sanasi boshlanishidan keyin bo‘lsin');
  if (start && end && end.getTime() - start.getTime() > MAX_TRIAL_DAYS * DAY) throw badRequest(`Sinov ${MAX_TRIAL_DAYS} kundan oshmasin`);
  const ids = [...new Set(input.trialUserIds)];
  if (ids.length > 500) throw badRequest('Sinovga ko‘pi bilan 500 kishi');
  if (ids.length) {
    // Only this school's people (row level security shows no one else).
    const [found] = await db
      .select({ n: count() })
      .from(users)
      .where(and(inArray(users.id, ids), eq(users.schoolId, schoolId)));
    if (Number(found?.n ?? 0) !== ids.length) throw badRequest('Ro‘yxatda shu maktabda yo‘q odam bor');
  }
  const price = input.studentPriceTiyin;
  if (price !== null && (!Number.isInteger(price) || price < 0 || price > 100_000_000)) throw badRequest('Narx 0 dan 1 000 000 so‘mgacha');
  const [old] = await db.select().from(aiPolicies).where(eq(aiPolicies.schoolId, schoolId)).limit(1);
  const values = {
    enabled: input.enabled,
    roles,
    trialStartsAt: start,
    trialEndsAt: end,
    trialUserIds: ids,
    studentPriceTiyin: price,
    updatedBy: adminId,
    updatedAt: now,
    ...(input.newTrial ? { decision: null, decidedAt: null, decidedBy: null } : {}),
  };
  await db.transaction(async (tx) => {
    await tx
      .insert(aiPolicies)
      .values({ schoolId, ...values })
      .onConflictDoUpdate({ target: aiPolicies.schoolId, set: values });
    await audit(tx, adminId, 'ai.policy', 'ai_policies', schoolId, {
      enabled: input.enabled,
      roles: AI_ROLES.map((r) => `${r}:${roles[r].allowed ? roles[r].dailyLimit : 'yo‘q'}`),
      trial: start ? `${start.toISOString().slice(0, 10)}…${end?.toISOString().slice(0, 10)}` : null,
      trialUsers: ids.length,
      studentPriceTiyin: price,
      newTrial: Boolean(input.newTrial && old?.decision),
    });
  });
  return getAiPolicy(now);
}

/** The administrator's decision after the trial — only after it ended, only when asked, never by itself. */
export async function decideAi(adminId: string, decision: AiDecision, now = new Date()): Promise<AiPolicyView> {
  const schoolId = requireSchoolId();
  const p = await getAiPolicy(now);
  if (!p.configured || p.phase === 'none') throw conflict('Avval sinovni belgilang', 'no_trial');
  if (p.phase === 'scheduled' || p.phase === 'active') {
    throw conflict(`Qaror sinov tugagach qabul qilinadi${p.trialEndsAt ? ` (${fmtDay(p.trialEndsAt)})` : ''}`, 'trial_not_ended');
  }
  const roles = Object.fromEntries(AI_ROLES.map((r) => [r, { allowed: true, dailyLimit: p.roles[r].dailyLimit }])) as AiRoleRules;
  await db.transaction(async (tx) => {
    await tx.update(aiPolicies).set({ decision, decidedAt: now, decidedBy: adminId, roles, trialUserIds: [], updatedBy: adminId, updatedAt: now }).where(eq(aiPolicies.schoolId, schoolId));
    await audit(tx, adminId, 'ai.decision', 'ai_policies', schoolId, { decision, previous: p.decision });
  });
  return getAiPolicy(now);
}

/** Names of the people chosen for the trial (this school's only). */
export async function trialPeople(ids: string[]) {
  if (!ids.length) return [];
  return db.select({ id: users.id, fullName: users.fullName, login: users.login, role: users.role }).from(users).where(inArray(users.id, ids));
}

// ---------------------------------------------------------------- students' AI permissions (decision B)

export async function listAiGrants(now = new Date()) {
  const rows = await db
    .select({ userId: aiStudentGrants.userId, until: aiStudentGrants.until, createdAt: aiStudentGrants.createdAt, fullName: users.fullName, login: users.login })
    .from(aiStudentGrants)
    .innerJoin(users, eq(users.id, aiStudentGrants.userId))
    .orderBy(desc(aiStudentGrants.until))
    .limit(500);
  return rows.map((r) => ({ ...r, active: r.until >= now }));
}

export async function grantAi(adminId: string, studentId: string, months: number, now = new Date()) {
  if (!Number.isInteger(months) || months < 1 || months > 12) throw badRequest('1 dan 12 oygacha');
  const schoolId = requireSchoolId();
  const [u] = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(and(eq(users.id, studentId), eq(users.schoolId, schoolId)))
    .limit(1);
  if (!u) throw notFound('O‘quvchi topilmadi');
  if (u.role !== 'student') throw badRequest('AI ruxsati faqat o‘quvchilarga beriladi (qolganlar rol bo‘yicha)');
  const [old] = await db.select({ until: aiStudentGrants.until }).from(aiStudentGrants).where(eq(aiStudentGrants.userId, studentId)).limit(1);
  const from = old && old.until > now ? old.until : now;
  const until = new Date(from);
  until.setMonth(until.getMonth() + months);
  await db.transaction(async (tx) => {
    await tx
      .insert(aiStudentGrants)
      .values({ userId: studentId, until, grantedBy: adminId })
      .onConflictDoUpdate({ target: aiStudentGrants.userId, set: { until, grantedBy: adminId } });
    await audit(tx, adminId, 'ai.grant', 'users', studentId, { months, until: until.toISOString().slice(0, 10) });
  });
  return { userId: studentId, until };
}

export async function revokeAi(adminId: string, studentId: string) {
  await db.transaction(async (tx) => {
    const gone = await tx.delete(aiStudentGrants).where(eq(aiStudentGrants.userId, studentId)).returning({ id: aiStudentGrants.userId });
    if (!gone.length) throw notFound('Ruxsat topilmadi');
    await audit(tx, adminId, 'ai.grant_revoked', 'users', studentId, {});
  });
}

// ---------------------------------------------------------------- feedback on answers

/** 👍 / 👎 on one of this person's own answers (their conversation only); again — changes it. */
export async function rateAiAnswer(userId: string, messageId: string, rating: 1 | -1, comment: string | null) {
  const [m] = await db
    .select({ id: aiMessages.id, role: aiMessages.role, owner: aiConversations.userId })
    .from(aiMessages)
    .innerJoin(aiConversations, eq(aiConversations.id, aiMessages.conversationId))
    .where(eq(aiMessages.id, messageId))
    .limit(1);
  if (!m || m.owner !== userId) throw notFound('Javob topilmadi');
  if (m.role !== 'assistant') throw badRequest('Faqat AI javobiga baho beriladi');
  const text = comment?.trim() ? comment.trim().slice(0, 500) : null;
  await db
    .insert(aiFeedback)
    .values({ userId, messageId, rating, comment: text })
    .onConflictDoUpdate({ target: [aiFeedback.userId, aiFeedback.messageId], set: { rating, comment: text, createdAt: new Date() } });
  return { rating, comment: text };
}

// ---------------------------------------------------------------- the trial report

type Totals = { attempts: number; ok: number; errors: number; quotaErrors: number; fallbacks: number; inputTokens: number; outputTokens: number; avgLatencyMs: number | null; users: number };

const totalsCols = {
  attempts: sql<number>`count(*)::int`,
  ok: sql<number>`count(*) filter (where ${aiRequests.ok})::int`,
  errors: sql<number>`count(*) filter (where not ${aiRequests.ok})::int`,
  quotaErrors: sql<number>`count(*) filter (where ${aiRequests.errorKind} in ('quota', 'rate_limit'))::int`,
  fallbacks: sql<number>`count(*) filter (where ${aiRequests.fallback})::int`,
  inputTokens: sql<number>`coalesce(sum(${aiRequests.inputTokens}), 0)::int`,
  outputTokens: sql<number>`coalesce(sum(${aiRequests.outputTokens}), 0)::int`,
  avgLatencyMs: sql<number | null>`round(avg(${aiRequests.latencyMs}) filter (where ${aiRequests.ok}))::int`,
  users: sql<number>`count(distinct ${aiRequests.userId})::int`,
};

/**
 * What the trial (or, without one, the last 30 days) showed for this school: every number from the usage log
 * (one row per provider attempt — a question a fallback answered counts twice, marked «zaxira») and the
 * answers' 👍 / 👎. The cost is estimated only from prices the administrator entered — otherwise «noma’lum».
 */
export async function aiTrialReport(now = new Date()) {
  const schoolId = requireSchoolId();
  const p = await getAiPolicy(now);
  const from = p.trialStartsAt && p.trialStartsAt < now ? p.trialStartsAt : new Date(now.getTime() - TRIAL_DAYS * DAY);
  const to = p.trialEndsAt && p.trialEndsAt < now && p.trialStartsAt && p.trialStartsAt < now ? p.trialEndsAt : now;
  const where = and(eq(aiRequests.schoolId, schoolId), gte(aiRequests.createdAt, from), lt(aiRequests.createdAt, to), sql`${aiRequests.channel} <> 'check'`);
  const [totals] = await db.select(totalsCols).from(aiRequests).where(where);
  const byProviderRows = await db
    .select({ provider: aiRequests.provider, ...totalsCols })
    .from(aiRequests)
    .where(where)
    .groupBy(aiRequests.provider);
  const byRole = await db
    .select({ role: users.role, attempts: totalsCols.attempts, ok: totalsCols.ok, users: totalsCols.users })
    .from(aiRequests)
    .leftJoin(users, eq(users.id, aiRequests.userId))
    .where(where)
    .groupBy(users.role);
  const byDay = await db
    .select({ day: sql<string>`to_char(${aiRequests.createdAt} at time zone 'Asia/Tashkent', 'YYYY-MM-DD')`, attempts: totalsCols.attempts, errors: totalsCols.errors })
    .from(aiRequests)
    .where(where)
    .groupBy(sql`1`)
    .orderBy(sql`1`);
  const fbWhere = and(eq(aiFeedback.schoolId, schoolId), gte(aiFeedback.createdAt, from), lt(aiFeedback.createdAt, to));
  const [fb] = await db
    .select({ up: sql<number>`count(*) filter (where ${aiFeedback.rating} = 1)::int`, down: sql<number>`count(*) filter (where ${aiFeedback.rating} = -1)::int` })
    .from(aiFeedback)
    .where(fbWhere);
  const comments = await db
    .select({ rating: aiFeedback.rating, comment: aiFeedback.comment, role: users.role, at: aiFeedback.createdAt })
    .from(aiFeedback)
    .leftJoin(users, eq(users.id, aiFeedback.userId))
    .where(and(fbWhere, isNotNull(aiFeedback.comment)))
    .orderBy(desc(aiFeedback.createdAt))
    .limit(20);
  const settings = await getAiSettings();
  const byProvider = byProviderRows.map((r) => {
    const s = settings.find((x) => x.name === r.provider);
    const priced = s && typeof s.priceIn === 'number' && typeof s.priceOut === 'number';
    const costUsd = priced ? Math.round(((r.inputTokens / 1e6) * (s.priceIn as number) + (r.outputTokens / 1e6) * (s.priceOut as number)) * 100) / 100 : null;
    return { ...r, costUsd };
  });
  const known = byProvider.filter((r) => r.costUsd !== null);
  return {
    from,
    to,
    phase: p.phase,
    trial: { startsAt: p.trialStartsAt, endsAt: p.trialEndsAt, users: p.trialUserIds.length },
    totals: totals as Totals,
    byProvider,
    byRole: byRole.map((r) => ({ ...r, role: r.role ?? 'unknown' })),
    byDay,
    feedback: { up: fb?.up ?? 0, down: fb?.down ?? 0, comments },
    cost: { usd: known.length ? Math.round(known.reduce((a, r) => a + (r.costUsd ?? 0), 0) * 100) / 100 : null, complete: known.length === byProvider.length },
  };
}

/** For people's pages: may I use AI, and if not — why, in plain words. */
export async function aiStatusFor(user: { id: string; role: string }, now = new Date()) {
  const access = await aiAccess(user, now);
  const p = await getAiPolicy(now);
  return {
    access: access.ok ? { ok: true as const, dailyLimit: access.dailyLimit } : { ok: false as const, code: access.code, message: access.message },
    trial: p.phase === 'scheduled' || p.phase === 'active' || p.phase === 'ended' ? { phase: p.phase, startsAt: p.trialStartsAt, endsAt: p.trialEndsAt } : null,
  };
}

/** Thrown where an answer is refused by the rules (routes turn it into the HTTP answer). */
export function accessError(a: Extract<AiAccess, { ok: false }>): AppError {
  return new AppError(a.status, a.code, a.message);
}
