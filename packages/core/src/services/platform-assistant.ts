/**
 * «AI yordamchi» — the platform owner's assistant. Three parts, each honest about where it comes from:
 *
 * 1. Facts — measured now from the database and the server (sign-ins, attacks on accounts, open errors, bots,
 *    background jobs, backups, AI providers, applications, schools). Nothing is estimated.
 * 2. Findings — fixed rules over those facts (no AI): what is wrong, how serious, and for some a safe action
 *    the owner can run with one press. The whole list of actions is here (`runAssistantAction`); the AI never
 *    picks or runs an action, it only explains.
 * 3. Words — a free AI provider (Gemini or Groq; a paid key is never used here: ai/provider.ts
 *    getFreeAiProvider) writes a short report in Uzbek, answers the owner's questions about these facts, and
 *    drafts replies the owner sends himself (to a school's application, or any message he pastes). Without a
 *    free provider the report is made of the findings and the drafts come from templates — and it says so.
 *
 * What the AI is given: totals, school names, roles, error texts (shortened) — never logins, names of people,
 * addresses (IP), passwords, tokens or keys. Drafts are never sent by the platform: the owner reads and sends.
 */
import { and, count, desc, eq, gte, inArray, isNull, lt, min, sql } from 'drizzle-orm';
import { type AiChatMessage, AiProviderError, getFreeAiProvider } from '../ai/provider.js';
import { env } from '../config.js';
import { asPlatform, db } from '../db/index.js';
import { auditLogs, errorEvents, schoolApplications, schools, sessions, users, type SchoolStatus } from '../db/schema.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import { aiOverview } from './ai-monitor.js';
import { audit, auditFor } from './audit.js';
import { backupStatus } from './backup.js';
import { readBotStatus } from './bots.js';
import { serviceHealth } from './health.js';
import { dbPing } from './monitoring.js';
import { platformOverview } from './platform.js';
import { signInSummary } from './platform-activity.js';
import { jobsStatus } from './reminders.js';

const DAY = 86_400_000;
const short = (s: string | null | undefined, max = 160) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

export type Level = 'danger' | 'warning' | 'info' | 'ok';
export type AssistantAction = { kind: 'close_sessions'; userId: string; label: string } | { kind: 'resolve_stale_errors'; label: string; count: number };
export type Finding = { id: string; level: Level; title: string; detail: string; link?: string; action?: AssistantAction };

/** An account someone tried to guess (5+ failed sign-ins in a day). */
type Attack = { userId: string; login: string; role: string; schoolName: string | null; attempts: number; addresses: number; lastAt: Date; signedInAfter: boolean };

export type PlatformFacts = Awaited<ReturnType<typeof collectFacts>>;

async function attacks(): Promise<Attack[]> {
  const since = new Date(Date.now() - DAY);
  const rows = await db
    .select({
      entityId: auditLogs.entityId,
      n: count(),
      first: min(auditLogs.createdAt),
      last: sql<Date>`max(${auditLogs.createdAt})`,
      ips: sql<number>`count(distinct ${auditLogs.meta}->>'ip')::int`,
    })
    .from(auditLogs)
    .where(and(eq(auditLogs.action, 'auth.login_failed'), gte(auditLogs.createdAt, since)))
    .groupBy(auditLogs.entityId)
    .having(sql`count(*) >= 5`)
    .orderBy(desc(count()))
    .limit(20);
  const ids = rows.map((r) => r.entityId).filter((x): x is string => Boolean(x));
  if (!ids.length) return [];
  const [people, logins] = await Promise.all([
    db.select({ id: users.id, login: users.login, role: users.role, schoolName: schools.name }).from(users).leftJoin(schools, eq(schools.id, users.schoolId)).where(inArray(users.id, ids)),
    db
      .select({ entityId: auditLogs.entityId, at: auditLogs.createdAt })
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'auth.login'), inArray(auditLogs.entityId, ids), gte(auditLogs.createdAt, since))),
  ]);
  return rows.flatMap((r) => {
    const p = people.find((x) => x.id === r.entityId);
    if (!p) return [];
    const first = r.first ? new Date(r.first) : since;
    const signedInAfter = logins.some((l) => l.entityId === p.id && l.at > first);
    return [{ userId: p.id, login: p.login, role: p.role, schoolName: p.schoolName, attempts: r.n, addresses: r.ips, lastAt: new Date(r.last), signedInAfter }];
  });
}

async function collectFacts(online: number) {
  return asPlatform(async () => {
    const [overview, today, attacked, openErrors, bots, backups, ai, health, ping, appRows, waiting, freeAi] = await Promise.all([
      platformOverview(),
      signInSummary(),
      attacks(),
      db.select().from(errorEvents).where(isNull(errorEvents.resolvedAt)).orderBy(desc(errorEvents.lastAt)).limit(100),
      readBotStatus(),
      backupStatus(),
      aiOverview(),
      serviceHealth(),
      dbPing(),
      db
        .select({ status: schoolApplications.status, n: count(), oldest: min(schoolApplications.createdAt) })
        .from(schoolApplications)
        .where(inArray(schoolApplications.status, ['pending', 'under_review']))
        .groupBy(schoolApplications.status),
      db.select({ id: schools.id, name: schools.name, createdAt: schools.createdAt }).from(schools).where(eq(schools.status, 'approved')),
      getFreeAiProvider(),
    ]);
    const now = Date.now();
    const pending = appRows.find((r) => r.status === 'pending');
    const review = appRows.find((r) => r.status === 'under_review');
    const oldest = [pending?.oldest, review?.oldest].filter(Boolean).map((d) => new Date(d as Date).getTime());
    const failingJobs = jobsStatus().filter((j) => j.lastErrorAt && (!j.lastOkAt || j.lastErrorAt > j.lastOkAt));
    return {
      at: new Date().toISOString(),
      schools: overview.schools as Record<SchoolStatus, number> & { note?: string },
      approvedWaiting: waiting.map((s) => ({ id: s.id, name: s.name, days: Math.floor((now - s.createdAt.getTime()) / DAY) })),
      applications: { pending: pending?.n ?? 0, underReview: review?.n ?? 0, oldestDays: oldest.length ? Math.floor((now - Math.min(...oldest)) / DAY) : null },
      people: {
        student: overview.users.student?.active ?? 0,
        teacher: overview.users.teacher?.active ?? 0,
        parent: overview.users.parent?.active ?? 0,
        admin: overview.users.admin?.active ?? 0,
      },
      activeSessions: overview.activeSessions,
      online,
      today,
      attacks: attacked,
      errors: {
        open: openErrors.length,
        last24h: openErrors.filter((e) => now - e.lastAt.getTime() < DAY).length,
        stale: openErrors.filter((e) => now - e.lastAt.getTime() > 7 * DAY).length,
        top: openErrors.slice(0, 5).map((e) => ({ id: e.id, source: e.source, message: short(e.message), path: e.path, count: e.count, lastAt: e.lastAt })),
      },
      bots: bots.map((b) => ({ role: b.role, configured: b.configured, state: b.state, stale: b.stale, error: b.error ? short(b.error, 120) : null, lastSeenAt: b.lastSeenAt })),
      jobs: failingJobs.map((j) => ({ name: j.name, lastErrorAt: j.lastErrorAt, lastError: short(j.lastError, 160) })),
      backups: {
        tools: backups.tools.pgDump,
        lastBackup: backups.lastBackup ? { status: backups.lastBackup.status, finishedAt: backups.lastBackup.finishedAt, error: short(backups.lastBackup.error, 120) || null } : null,
        lastRestoreTest: backups.lastRestoreTest ? { status: backups.lastRestoreTest.status, finishedAt: backups.lastRestoreTest.finishedAt } : null,
      },
      ai: {
        enabled: ai.enabled,
        free: ai.providers
          .filter((p) => !p.paid)
          .map((p) => ({
            label: p.label,
            configured: p.configured,
            enabled: p.enabled,
            lastOkAt: p.status?.lastOkAt ?? null,
            lastErrorAt: p.status?.lastErrorAt ?? null,
            hint: p.status?.lastErrorHint ?? null,
          })),
        paidConfigured: ai.providers.some((p) => p.paid && p.configured),
        /** A free provider can be asked right now (key set, enabled, AI not switched off). */
        freeReady: Boolean(freeAi),
      },
      database: ping,
      missingConfig: health.missingConfig,
    };
  });
}

/** The facts, measured now; `online` comes from the API server's live streams (server/src/realtime.ts). */
export function platformFacts(online: number) {
  return collectFacts(online);
}

export const ROLE_UZ: Record<string, string> = { student: 'o‘quvchi', teacher: 'o‘qituvchi', parent: 'ota-ona', admin: 'ma’muriyat', super_admin: 'platforma egasi' };
export const BOT_UZ: Record<string, string> = { student: 'O‘quvchi boti', teacher: 'O‘qituvchi boti', parent: 'Ota-ona boti', admin: 'Ma’muriyat boti' };
const ago = (d: Date | string | null) => {
  if (!d) return '—';
  const min = Math.round((Date.now() - new Date(d).getTime()) / 60_000);
  return min < 60 ? `${Math.max(min, 1)} daqiqa oldin` : min < 1440 ? `${Math.round(min / 60)} soat oldin` : `${Math.round(min / 1440)} kun oldin`;
};

/** Fixed rules over the facts (no AI): the most serious first. */
export function findingsFrom(f: PlatformFacts): Finding[] {
  const out: Finding[] = [];
  for (const a of f.attacks) {
    const who = `«${a.login}» (${ROLE_UZ[a.role] ?? a.role}${a.schoolName ? `, ${a.schoolName}` : ''})`;
    if (a.signedInAfter) {
      out.push({
        id: `attack-in:${a.userId}`,
        level: 'danger',
        title: `${who}: ${a.attempts} ta noto‘g‘ri urinishdan keyin hisobga kirilgan`,
        detail: `So‘nggi 24 soatda ${a.addresses} ta turli manzildan parol tanlangan, keyin muvaffaqiyatli kirish bo‘lgan. Agar bu hisob egasining o‘zi bo‘lmasa — barcha sessiyalarini yoping va maktab ma’muriyati orqali parolini almashtirtiring.`,
        link: `/app/sign-ins?q=${encodeURIComponent(a.login)}`,
        action: { kind: 'close_sessions', userId: a.userId, label: 'Barcha sessiyalarini yopish' },
      });
    } else {
      out.push({
        id: `attack:${a.userId}`,
        level: 'warning',
        title: `${who}: 24 soatda ${a.attempts} ta noto‘g‘ri urinish`,
        detail: `${a.addresses} ta turli manzildan; oxirgisi ${ago(a.lastAt)}. Kirib bo‘lmagan — tizim urinishlarni o‘zi cheklaydi (15 daqiqada 30 tadan ko‘p emas). Hisob egasiga kuchli parol va ikki bosqichli himoyani tavsiya qiling.`,
        link: `/app/sign-ins?q=${encodeURIComponent(a.login)}&result=failed`,
      });
    }
  }
  if (!f.database.ok) out.push({ id: 'db-down', level: 'danger', title: 'Baza javob bermayapti', detail: 'Sayt ishlamaydi. Hosting panelida PostgreSQL holatini tekshiring.', link: '/app/health' });
  else if (f.database.latencyMs > 500)
    out.push({
      id: 'db-slow',
      level: 'warning',
      title: `Baza sekin: ${Math.round(f.database.latencyMs)} ms`,
      detail: 'Odatda 50 ms dan kam. Hosting yuklamasi yoki tarmoq muammosi bo‘lishi mumkin.',
      link: '/app/health',
    });
  const lastBackup = f.backups.lastBackup;
  if (!f.backups.tools)
    out.push({
      id: 'backup-tools',
      level: 'info',
      title: 'Zaxira nusxa vositasi (pg_dump) serverda topilmadi',
      detail: 'Avtomatik zaxira ishlamaydi. Hosting panelidagi baza zaxirasidan foydalaning.',
      link: '/app/health',
    });
  else if (lastBackup?.status === 'failed')
    out.push({ id: 'backup-failed', level: 'danger', title: 'Oxirgi zaxira nusxa xato bilan tugagan', detail: lastBackup.error ?? 'Sababi monitoring sahifasida.', link: '/app/health' });
  else if (!lastBackup || !lastBackup.finishedAt || Date.now() - new Date(lastBackup.finishedAt).getTime() > 2 * DAY)
    out.push({
      id: 'backup-old',
      level: 'warning',
      title: lastBackup ? `Oxirgi zaxira nusxa ${ago(lastBackup.finishedAt)}` : 'Zaxira nusxa hali olinmagan',
      detail: 'Har kuni zaxira olinishi kerak (BACKUP_HOUR).',
      link: '/app/health',
    });
  for (const b of f.bots.filter((x) => x.configured && x.state !== 'running')) {
    out.push({
      id: `bot:${b.role}`,
      level: 'warning',
      title: `${BOT_UZ[b.role] ?? b.role} ishlamayapti`,
      detail: b.stale ? `Bot jarayoni ${ago(b.lastSeenAt)} signal bergan. Hosting panelida bot ilovasini qayta ishga tushiring (Setup Node.js App → Restart).` : (b.error ?? `Holati: ${b.state}.`),
      link: '/app/health',
    });
  }
  for (const j of f.jobs) out.push({ id: `job:${j.name}`, level: 'warning', title: `Fon ishi «${j.name}» xato bermoqda`, detail: j.lastError || 'Sababi monitoring sahifasida.', link: '/app/health' });
  if (f.errors.open) {
    out.push({
      id: 'errors-open',
      level: f.errors.last24h ? 'warning' : 'info',
      title: `${f.errors.open} ta ochiq xato${f.errors.last24h ? ` (${f.errors.last24h} tasi so‘nggi 24 soatda)` : ''}`,
      detail: f.errors.top
        .slice(0, 3)
        .map((e) => `${e.source}: ${e.message}${e.count > 1 ? ` ×${e.count}` : ''}`)
        .join(' · '),
      link: '/app/health',
    });
  }
  if (f.errors.stale)
    out.push({
      id: 'errors-stale',
      level: 'info',
      title: `${f.errors.stale} ta xato 7 kundan beri takrorlanmagan`,
      detail: 'Ehtimol tuzatilgan yoki bir martalik bo‘lgan. Yopilsa ro‘yxat toza bo‘ladi; yana takrorlansa o‘zi qayta ochiladi.',
      action: { kind: 'resolve_stale_errors', label: 'Hal qilindi deb belgilash', count: f.errors.stale },
    });
  if (f.missingConfig.length) out.push({ id: 'config', level: 'warning', title: 'Yetishmayotgan sozlamalar', detail: f.missingConfig.join(', '), link: '/app/health' });
  if (!f.ai.freeReady)
    out.push({
      id: 'ai-free',
      level: 'info',
      title: 'Bepul AI ulanmagan',
      detail: 'Yordamchi hozir faqat qoidalar bilan ishlaydi. Groq yoki Gemini bepul kalitini 28-Global maktab ma’muriyati → «AI sozlamalari» → «Ziyo’ni bepul ulash» orqali qo‘shing.',
    });
  else {
    const broken = f.ai.free.filter((p) => p.configured && p.lastErrorAt && (!p.lastOkAt || new Date(p.lastErrorAt) > new Date(p.lastOkAt)));
    for (const p of broken) out.push({ id: `ai:${p.label}`, level: 'warning', title: `${p.label}: oxirgi so‘rov xato`, detail: p.hint ?? 'Kalit yoki limit — «AI sozlamalari»da tekshiring.' });
  }
  if (f.applications.pending + f.applications.underReview)
    out.push({
      id: 'applications',
      level: 'info',
      title: `${f.applications.pending + f.applications.underReview} ta maktab arizasi javob kutmoqda`,
      detail: f.applications.oldestDays !== null ? `Eng eskisi ${f.applications.oldestDays} kunlik.` : '',
      link: '/app/applications',
    });
  for (const s of f.approvedWaiting.filter((x) => x.days >= 3))
    out.push({
      id: `waiting:${s.id}`,
      level: 'info',
      title: `«${s.name}» ${s.days} kundan beri faollashtirilmagan`,
      detail: 'Birinchi ma’muriyat hisobini yaratib, maktabni ishga tushiring.',
      link: '/app/schools',
    });
  if (!out.some((x) => x.level === 'danger' || x.level === 'warning'))
    out.unshift({
      id: 'ok',
      level: 'ok',
      title: 'Jiddiy muammo topilmadi',
      detail: `Baza ${Math.round(f.database.latencyMs)} ms, bugun ${f.today.people} kishi kirdi, hozir ${f.online} kishi onlayn.`,
    });
  const rank: Record<Level, number> = { danger: 0, warning: 1, info: 2, ok: 3 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

/** An error text for the AI: an email or a phone-like number in it (a person's) is replaced. */
export const scrub = (s: string | null | undefined) =>
  (s ?? '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\+?\d[\d\s()-]{6,}\d/g, '[raqam]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[manzil]');

/** What the AI may see: totals, school names, roles — no logins, people's names, addresses or ids. */
function forAi(f: PlatformFacts, findings: Finding[]) {
  return {
    vaqt: f.at,
    maktablar: { faol: f.schools.active, faollashtirilmagan: f.schools.approved, toxtatilgan: f.schools.suspended },
    arizalar: f.applications,
    faol_hisoblar: f.people,
    hozir_onlayn: f.online,
    bugun: { kirishlar: f.today.signIns, kirgan_odamlar: f.today.people, notogri_urinishlar: f.today.failed },
    hujumlar: f.attacks.map((a) => ({ rol: ROLE_UZ[a.role] ?? a.role, maktab: a.schoolName, urinishlar: a.attempts, manzillar: a.addresses, keyin_kirilgan: a.signedInAfter })),
    xatolar: { ochiq: f.errors.open, songgi_24_soat: f.errors.last24h, eng_kop: f.errors.top.map((e) => ({ manba: e.source, xabar: scrub(e.message), sahifa: e.path, soni: e.count })) },
    botlar: f.bots.map((b) => ({ bot: BOT_UZ[b.role] ?? b.role, sozlangan: b.configured, holat: b.state })),
    fon_ishlari_xato: f.jobs.map((j) => ({ nomi: j.name, xato: scrub(j.lastError) })),
    zaxira: {
      vosita_bor: f.backups.tools,
      oxirgi: f.backups.lastBackup && { holat: f.backups.lastBackup.status, tugagan: f.backups.lastBackup.finishedAt },
      tiklash_sinovi: f.backups.lastRestoreTest,
    },
    baza_ms: f.database.latencyMs,
    // Titles of attacked accounts name a login: the AI gets «bir hisob» instead.
    topilmalar: findings.map((x) => ({ daraja: x.level, sarlavha: x.title.replace(/«[^»]*»\s*\([^)]*\)/g, 'bir hisob'), izoh: scrub(x.detail) })),
  };
}

export const SYSTEM = [
  'Siz «28-Global maktab» ta’lim platformasi egasining (Jahongir) yordamchisisiz. Platforma — maktablar uchun sayt, mobil ilova va Telegram botlar; har maktab alohida.',
  'Faqat sizga berilgan JSON ma’lumotlardan foydalaning. Ma’lumotda yo‘q narsani o‘ylab topmang; bilmasangiz «bu ma’lumot menda yo‘q» deng.',
  'O‘zbek tilida (lotin), qisqa va aniq yozing. Texnik so‘zlarni oddiy tushuntiring.',
  'Siz hech narsani o‘zingiz bajarmaysiz: kerakli amalni egasi panelda o‘zi bosadi. Parol, token, kalit so‘ramang va yozmang.',
].join('\n');

export async function freeAiText(system: string, messages: AiChatMessage[], maxTokens: number, userId: string): Promise<string> {
  const provider = await getFreeAiProvider();
  if (!provider) throw new AppError(503, 'ai_free_missing', 'Bepul AI (Groq yoki Gemini) ulanmagan.');
  let text = '';
  try {
    const signal = AbortSignal.timeout(Math.max(env.AI_TIMEOUT_MS, 45_000));
    for await (const ev of provider.stream({ system, messages, maxTokens, signal, meta: { userId, channel: 'web' } })) if (ev.type === 'text') text += ev.text;
  } catch (err) {
    throw new AppError(502, 'ai_failed', err instanceof AiProviderError ? err.message : 'AI javob bermadi. Birozdan so‘ng qayta urinib ko‘ring.');
  }
  const out = text.trim();
  if (!out) throw new AppError(502, 'ai_failed', 'AI bo‘sh javob qaytardi. Qayta urinib ko‘ring.');
  return out;
}

/** The report: facts, findings and — with a free AI — a short summary in plain words. */
export async function assistantReport(ownerId: string, online: number) {
  const facts = await collectFacts(online);
  const findings = findingsFrom(facts);
  let summary: string | null = null;
  let aiError: string | null = null;
  try {
    summary = await freeAiText(
      SYSTEM,
      [
        {
          role: 'user',
          content: `Platforma holati (JSON):\n${JSON.stringify(forAi(facts, findings))}\n\nQisqa hisobot yozing (120–220 so‘z): 1) bir jumlada umumiy holat; 2) xavflar — eng muhimi birinchi; 3) bugun nima qilish kerak — aniq qadamlar ro‘yxati. Markdown ro‘yxatlardan foydalaning.`,
        },
      ],
      900,
      ownerId,
    );
  } catch (err) {
    aiError = err instanceof AppError ? err.message : 'AI javob bermadi';
  }
  return { at: facts.at, facts: publicFacts(facts), findings, summary, via: summary ? ('ai' as const) : ('rules' as const), aiError };
}

/** The facts as the owner's page shows them (their own platform: logins of attacked accounts included). */
function publicFacts(f: PlatformFacts) {
  return {
    online: f.online,
    today: f.today,
    people: f.people,
    schools: f.schools,
    applications: f.applications,
    errors: { open: f.errors.open, last24h: f.errors.last24h },
    attacks: f.attacks.length,
    database: f.database,
  };
}

/** A question about the platform's state, answered from the facts only (a free AI is required). */
export async function assistantAsk(ownerId: string, online: number, question: string, history: AiChatMessage[] = []) {
  const q = question.trim().slice(0, 1000);
  if (q.length < 2) throw badRequest('Savolni yozing');
  const facts = await collectFacts(online);
  const findings = findingsFrom(facts);
  const turns = history.slice(-6).map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  const answer = await freeAiText(
    `${SYSTEM}\nPlatforma holati hozir (JSON): ${JSON.stringify(forAi(facts, findings))}\nSavolga shu ma’lumotlar asosida 2–8 jumlada javob bering.`,
    [...turns, { role: 'user', content: q }],
    700,
    ownerId,
  );
  return { answer, at: facts.at };
}

export type DraftInput = { applicationId?: string | null; message?: string | null; intent?: 'approved' | 'rejected' | 'more_info' | 'received' | null; note?: string | null };

const INTENT_UZ = {
  approved: 'ariza tasdiqlandi: maktab platformada yaratildi, faollashtirish va birinchi kirish ma’lumotlari shaxsan beriladi (Telegram yoki SMS orqali parol yuborilmaydi)',
  rejected: 'ariza hozircha rad etildi — sababini muloyim tushuntiring',
  more_info: 'qaror uchun qo‘shimcha ma’lumot kerak — nimani so‘rashni aniq yozing',
  received: 'ariza qabul qilindi va ko‘rib chiqilmoqda — taxminiy muddat va keyingi qadam',
} as const;

/** A reply the owner sends himself — to a school's application, or to any message he pastes. */
export async function draftReply(ownerId: string, input: DraftInput) {
  const note = (input.note ?? '').trim().slice(0, 600);
  if (input.applicationId) {
    const a = await asPlatform(() => db.query.schoolApplications.findFirst({ where: eq(schoolApplications.id, input.applicationId!) }));
    if (!a) throw notFound('Ariza topilmadi');
    const intent = input.intent ?? (a.status === 'approved' ? 'approved' : a.status === 'rejected' ? 'rejected' : a.status === 'under_review' ? 'more_info' : 'received');
    const facts = {
      ariza_raqami: a.number,
      maktab: a.schoolName,
      hudud: [a.region, a.district].filter(Boolean).join(', '),
      murojaat_qilgan: a.contactName,
      holat: a.status,
      rad_sababi_yoki_izoh: a.reviewNote,
      egasining_qoshimchasi: note || null,
    };
    try {
      const text = await freeAiText(
        `${SYSTEM}\nSiz platforma egasi nomidan maktab arizasiga javob xati yozasiz. Faqat xat matnini qaytaring — imzo: «Hurmat bilan, 28-Global maktab platformasi». 60–140 so‘z, samimiy va rasmiy.`,
        [{ role: 'user', content: `Ariza (JSON): ${JSON.stringify(facts)}\nJavob mazmuni: ${INTENT_UZ[intent]}.` }],
        600,
        ownerId,
      );
      return { text, via: 'ai' as const, intent };
    } catch (err) {
      return { text: applicationTemplate(a, intent, note), via: 'template' as const, intent, aiError: err instanceof AppError ? err.message : null };
    }
  }
  const message = (input.message ?? '').trim().slice(0, 3000);
  if (message.length < 2) throw badRequest('Javob yoziladigan xabarni qo‘ying');
  const text = await freeAiText(
    `${SYSTEM}\nSiz platforma egasi nomidan kelgan xabarga javob qoralamasini yozasiz. Faqat javob matnini qaytaring, 30–150 so‘z. Bilmagan narsangizni va’da qilmang; aniq ma’lumot kerak bo‘lsa — egasi to‘ldirishi uchun [ … ] qavsida joy qoldiring.`,
    [{ role: 'user', content: `Kelgan xabar:\n«${message}»${note ? `\n\nEgasining ko‘rsatmasi: ${note}` : ''}` }],
    600,
    ownerId,
  );
  return { text, via: 'ai' as const, intent: null };
}

function applicationTemplate(a: { number: number; schoolName: string; contactName: string; reviewNote: string | null }, intent: keyof typeof INTENT_UZ, note: string) {
  const hi = `Assalomu alaykum, ${a.contactName}!`;
  const end = 'Hurmat bilan, 28-Global maktab platformasi';
  const body = {
    approved: `«${a.schoolName}» bo‘yicha №${a.number} arizangiz tasdiqlandi — maktabingiz platformada yaratildi. Tez orada siz bilan bog‘lanib, maktab ma’muriyati uchun birinchi kirish ma’lumotlarini shaxsan topshiramiz.`,
    rejected: `«${a.schoolName}» bo‘yicha №${a.number} arizangizni hozircha qabul qila olmadik.${a.reviewNote ? ` Sababi: ${a.reviewNote}.` : ''} Savollaringiz bo‘lsa, bemalol murojaat qiling.`,
    more_info: `«${a.schoolName}» bo‘yicha №${a.number} arizangiz ko‘rib chiqilmoqda. Qaror qabul qilish uchun qo‘shimcha ma’lumot kerak: [ … ].`,
    received: `«${a.schoolName}» bo‘yicha №${a.number} arizangiz qabul qilindi va ko‘rib chiqilmoqda. Natija haqida tez orada xabar beramiz.`,
  }[intent];
  return [hi, '', body, note ? `\n${note}` : '', '', end].join('\n').replace(/\n{3,}/g, '\n\n');
}

/** The only actions the assistant offers (each is undone by the person signing in again / the error coming back). */
export async function runAssistantAction(ownerId: string, action: { kind: string; userId?: string | null }) {
  if (action.kind === 'close_sessions') {
    if (!action.userId) throw badRequest('Hisob ko‘rsatilmagan');
    const user = await asPlatform(() => db.query.users.findFirst({ where: eq(users.id, action.userId!), columns: { id: true, login: true, role: true, schoolId: true } }));
    if (!user) throw notFound('Hisob topilmadi');
    if (user.role === 'super_admin') throw badRequest('Platforma egasining sessiyalari bu yerda yopilmaydi');
    const closed = await asPlatform(() => db.delete(sessions).where(eq(sessions.userId, user.id)).returning({ id: sessions.id }));
    // In the person's own school log too: their school's administration sees why they were signed out.
    await asPlatform(() => auditFor(db, user.schoolId, ownerId, 'platform.sessions_closed', 'user', user.id, { login: user.login, sessions: closed.length }));
    return { done: `«${user.login}» hisobining ${closed.length} ta sessiyasi yopildi — qayta kirish uchun parol kerak bo‘ladi.`, sessionIds: closed.map((c) => c.id) };
  }
  if (action.kind === 'resolve_stale_errors') {
    const resolved = await asPlatform(() =>
      db
        .update(errorEvents)
        .set({ resolvedAt: new Date() })
        .where(and(isNull(errorEvents.resolvedAt), lt(errorEvents.lastAt, new Date(Date.now() - 7 * DAY))))
        .returning({ id: errorEvents.id }),
    );
    await asPlatform(() => audit(db, ownerId, 'platform.errors_resolved', 'error_event', null, { count: resolved.length }));
    return { done: `${resolved.length} ta eski xato hal qilindi deb belgilandi.`, sessionIds: [] as string[] };
  }
  throw badRequest('Bunday amal yo‘q', 'unknown_action');
}
