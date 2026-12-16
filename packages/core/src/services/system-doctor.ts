/**
 * «AI System Doctor» — the platform owner's technical health centre. Everything it shows is measured now from
 * the database, this server process and the files on disk; nothing is invented.
 *
 * 1. Diagnostics (`diagnose`): fixed checks by area — server and API errors, slow and failing endpoints, slow
 *    pages (the website reports its own load times), the database (latency, long queries, connections,
 *    migrations), sign-in problems, Telegram bots, separation of schools (row level security on every table
 *    with a school, records pointing across schools), configuration and backups — each with its cause and the
 *    steps that fix it. Plus the schools that need attention (`schoolIssues`).
 * 2. Fixes (`proposeFix` → `applyFix` → `verifyFix`): only from the catalog below — never code written by an AI.
 *    A fix is first tested: a dry run inside a transaction that is rolled back (or a read-only check of its
 *    preconditions). Then the owner approves it; a fix that touches security or the schema first needs a fresh
 *    verified backup. After applying, the same check runs again. Every step is audited; user data is never
 *    deleted by a fix (sessions and error records are not people's data).
 * 3. Words: a free AI (ai/provider.ts getFreeAiProvider — a paid key is never used here) explains a problem
 *    and answers the owner's questions from these facts; without one, answers come from the rules and say so.
 *    The AI never sees logins, names, addresses or tokens.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { AiChatMessage } from '../ai/provider.js';
import { getFreeAiProvider } from '../ai/provider.js';
import { env, isProd } from '../config.js';
import { asPlatform, db, pool, tenantIsolation } from '../db/index.js';
import { migrationsFolder } from '../db/migrate.js';
import { auditLogs, backupRuns, doctorFixes, errorEvents, schools, sessions, telegramOutbox, users } from '../db/schema.js';
import { AppError, badRequest, conflict, notFound } from '../lib/errors.js';
import { secretKeySource } from '../lib/secret-box.js';
import { audit } from './audit.js';
import { backupAndVerify, backupStatus } from './backup.js';
import { readBotStatus } from './bots.js';
import { relayStaleCount, relaySweep } from './live-relay.js';
import { dbPing } from './monitoring.js';
import { BOT_UZ, freeAiText, runAssistantAction, scrub, SYSTEM } from './platform-assistant.js';
import { jobsStatus, runJobNow } from './reminders.js';
import { currentSubscriptions } from './schools.js';

const DAY = 86_400_000;
const HOUR = 3_600_000;

export type Area = 'server' | 'api' | 'database' | 'frontend' | 'performance' | 'auth' | 'bots' | 'tenant' | 'config' | 'backups';
export type Status = 'ok' | 'info' | 'warning' | 'danger';
export type FixKind = 'close_sessions' | 'resolve_stale_errors' | 'purge_expired_sessions' | 'sweep_relay_rooms' | 'retry_job' | 'run_backup' | 'enable_tenant_rls';

export type Check = {
  id: string;
  area: Area;
  status: Status;
  title: string;
  detail: string;
  /** Why it happens (rules: what the numbers point at). */
  cause?: string;
  /** What to do, step by step. */
  steps?: string[];
  evidence?: Record<string, unknown>;
  fix?: { kind: FixKind; target: Record<string, unknown>; label: string };
  link?: string;
};

export const AREA_UZ: Record<Area, string> = {
  server: 'Server',
  api: 'API',
  database: 'Ma’lumotlar bazasi',
  frontend: 'Sayt va ilova (frontend)',
  performance: 'Tezlik',
  auth: 'Kirish va xavfsizlik',
  bots: 'Telegram botlar',
  tenant: 'Maktablar ajratilishi',
  config: 'Sozlamalar',
  backups: 'Zaxira nusxalar',
};

/** What the server process knows about itself (server/src/metrics.ts, realtime.ts) — passed in by the route. */
export type DoctorRuntime = {
  online: number;
  requests?: {
    sample: number;
    p50: number;
    p95: number;
    p99: number;
    perMinute: number;
    sinceStart: { total: number; serverErrors: number; since: string };
    slowest: { route: string; count: number; p50: number; p95: number }[];
    failing?: { route: string; count: number; errors: number; rate: number }[];
  };
  pages?: { sample: number; slowest: { path: string; count: number; lcp75: number; load75: number; ttfb75: number }[] } | null;
};

const rank: Record<Status, number> = { danger: 0, warning: 1, info: 2, ok: 3 };
const worst = (list: Status[]): Status => list.reduce<Status>((a, b) => (rank[b] < rank[a] ? b : a), 'ok');
const short = (s: string | null | undefined, max = 160) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** Tables with a school_id that are the platform's own (row level security on, deliberately no policy). */
const PLATFORM_ONLY = new Set(['school_applications', 'school_invites']);

// ------------------------------------------------------------------------------------------- checks

async function serverChecks(runtime: DoctorRuntime): Promise<Check[]> {
  const out: Check[] = [];
  const open = await db
    .select({
      source: errorEvents.source,
      n: count(),
      recent: sql<number>`count(*) filter (where ${errorEvents.lastAt} > now() - interval '24 hours')::int`,
      fresh: sql<number>`count(*) filter (where ${errorEvents.firstAt} > now() - interval '1 hour')::int`,
    })
    .from(errorEvents)
    .where(isNull(errorEvents.resolvedAt))
    .groupBy(errorEvents.source);
  const server = open.find((r) => r.source === 'server');
  const top = await db
    .select()
    .from(errorEvents)
    .where(and(isNull(errorEvents.resolvedAt), eq(errorEvents.source, 'server')))
    .orderBy(desc(errorEvents.lastAt))
    .limit(3);
  if (server && server.recent > 0) {
    out.push({
      id: 'server-errors',
      area: 'server',
      status: server.fresh > 0 ? 'danger' : 'warning',
      title: `Serverda ${server.recent} xil xato (24 soat)`,
      detail: top.map((e) => `${e.path ? `${e.path}: ` : ''}${short(e.message, 110)} ×${e.count}`).join(' · '),
      cause: 'Kod kutilmagan holatga duch kelgan (masalan, ma’lumot yo‘q yoki tashqi xizmat javob bermagan). Har xato turi bir marta yoziladi, takrorlari sanaladi.',
      steps: ['«Xatolar tarixi»da xato matni va sahifasini oching', 'Takrorlanayotgan bo‘lsa — dasturchiga yuboring (sahifa va vaqt bilan)', 'Hal bo‘lgach «Hal qilindi» deb belgilang'],
      evidence: { open: server.n, last24h: server.recent, lastHour: server.fresh },
      link: '/app/health',
    });
  } else out.push({ id: 'server-errors', area: 'server', status: 'ok', title: 'Server xatolarsiz ishlayapti', detail: 'So‘nggi 24 soatda server xatosi yozilmagan.' });

  const stale = await db
    .select({ n: count() })
    .from(errorEvents)
    .where(and(isNull(errorEvents.resolvedAt), lt(errorEvents.lastAt, new Date(Date.now() - 7 * DAY))));
  if ((stale[0]?.n ?? 0) > 0)
    out.push({
      id: 'stale-errors',
      area: 'server',
      status: 'info',
      title: `${stale[0]!.n} ta eski xato ochiq turibdi`,
      detail: 'Bir haftadan beri takrorlanmagan — ehtimol tuzatilgan.',
      steps: ['Ro‘yxatni ko‘rib chiqing', '«Hal qilindi» deb belgilang (xato qaytsa, o‘zi qayta ochiladi)'],
      fix: { kind: 'resolve_stale_errors', target: {}, label: 'Eski xatolarni yopish' },
    });

  for (const j of jobsStatus().filter((j) => j.lastErrorAt && (!j.lastOkAt || j.lastErrorAt > j.lastOkAt)))
    out.push({
      id: `job-${j.name}`,
      area: 'server',
      status: 'warning',
      title: `Fon ishi xato bilan tugagan: ${j.name}`,
      detail: short(j.lastError, 200),
      cause: 'Davriy ish (eslatmalar, tozalash, zaxira…) oxirgi marta xato bilan tugadi; keyingi navbatda yana urinadi.',
      steps: ['Xato matnini o‘qing', 'Sababi tashqi (tarmoq, kalit) bo‘lsa — uni tuzating', 'Ishni hozir qayta ishga tushiring'],
      evidence: { lastErrorAt: j.lastErrorAt, lastOkAt: j.lastOkAt },
      fix: { kind: 'retry_job', target: { name: j.name }, label: 'Hozir qayta ishga tushirish' },
    });

  const snapshot = process.memoryUsage();
  const rss = Math.round(snapshot.rss / 1048576);
  out.push({
    id: 'process',
    area: 'server',
    status: rss > 900 ? 'warning' : 'ok',
    title: rss > 900 ? `Server ko‘p xotira ishlatyapti (${rss} MB)` : `Server jarayoni ishlayapti (${rss} MB xotira)`,
    detail: `Ishlash vaqti: ${Math.round(process.uptime() / 60)} daqiqa · Node ${process.versions.node}${runtime.requests ? ` · ishga tushgandan beri ${runtime.requests.sinceStart.total} so‘rov` : ''}`,
    ...(rss > 900
      ? {
          cause: 'Hostingda xotira chegarasi bor — oshib ketsa jarayon qayta ishga tushadi.',
          steps: ['Katta eksport yoki import ishlayotgan bo‘lsa — tugashini kuting', 'Doimiy bo‘lsa — saytni qayta ishga tushiring (cPanel → Node.js ilova → Restart)'],
        }
      : {}),
    evidence: { rssMb: rss, uptimeMin: Math.round(process.uptime() / 60) },
  });
  return out;
}

function apiChecks(runtime: DoctorRuntime): Check[] {
  const r = runtime.requests;
  if (!r || r.sample < 5)
    return [{ id: 'api', area: 'api', status: 'info', title: 'API so‘rovlari hali kam', detail: 'Server yaqinda ishga tushgan — tezlik va xatolar bo‘yicha xulosa uchun so‘rovlar yig‘ilmoqda.' }];
  const out: Check[] = [];
  const failing = (r.failing ?? []).filter((f) => f.errors > 0);
  if (failing.length) {
    const bad = failing.filter((f) => f.count >= 5 && f.rate >= 0.05);
    out.push({
      id: 'api-failing',
      area: 'api',
      status: bad.length ? 'danger' : 'warning',
      title: `${failing.length} ta API manzili xato qaytaryapti (5xx)`,
      detail: failing
        .slice(0, 5)
        .map((f) => `${f.route}: ${f.errors}/${f.count}`)
        .join(' · '),
      cause: 'Server so‘rovni bajara olmagan (kutilmagan xato, baza yoki tashqi xizmat). Foydalanuvchi bu joyda tugma «ishlamayapti» deb ko‘radi.',
      steps: ['«Xatolar tarixi»dan shu manzil bo‘yicha xatoni toping', 'Baza va tashqi xizmatlar holatini tekshiring', 'Dasturchiga manzil va xato matnini yuboring'],
      evidence: { routes: failing.slice(0, 10) },
    });
  } else out.push({ id: 'api-failing', area: 'api', status: 'ok', title: 'API xatolarsiz javob beryapti', detail: `So‘nggi ${r.sample} so‘rovda 5xx xato yo‘q.` });
  const slow = r.slowest.filter((s) => s.count >= 5 && s.p95 >= 1000);
  if (slow.length)
    out.push({
      id: 'api-slow',
      area: 'api',
      status: slow.some((s) => s.p95 >= 3000) ? 'danger' : 'warning',
      title: `Sekin API so‘rovlari: ${slow.length} ta`,
      detail: slow.map((s) => `${s.route}: p95 ${Math.round(s.p95)} ms`).join(' · '),
      cause: 'Ko‘p ma’lumot o‘qilyapti yoki baza sekin javob beryapti; yuklama ko‘payganda sahifa sekinlashadi.',
      steps: ['Baza kechikishini (pastda) tekshiring', 'Ro‘yxat sahifalarida filtr va sahifalashdan foydalaning', 'Doimiy bo‘lsa — dasturchiga manzil va p95 vaqtini yuboring'],
      evidence: { routes: slow },
    });
  out.push({
    id: 'api-latency',
    area: 'api',
    status: r.p95 > 1500 ? 'warning' : 'ok',
    title: `Javob vaqti: p50 ${Math.round(r.p50)} ms · p95 ${Math.round(r.p95)} ms`,
    detail: `Daqiqasiga ${r.perMinute} so‘rov · ishga tushgandan beri 5xx: ${r.sinceStart.serverErrors}`,
    evidence: { p50: r.p50, p95: r.p95, p99: r.p99, perMinute: r.perMinute },
  });
  return out;
}

async function databaseChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const ping = await dbPing();
  if (!ping.ok)
    return [
      {
        id: 'db-down',
        area: 'database',
        status: 'danger',
        title: 'Baza javob bermayapti',
        detail: 'Sayt ishlamaydi.',
        steps: ['Hosting panelida PostgreSQL holatini tekshiring', 'DATABASE_URL to‘g‘riligini tekshiring'],
      },
    ];
  out.push({
    id: 'db-latency',
    area: 'database',
    status: ping.latencyMs > 300 ? 'danger' : ping.latencyMs > 100 ? 'warning' : 'ok',
    title: `Baza javobi: ${ping.latencyMs} ms`,
    detail: ping.latencyMs > 100 ? 'Odatdagidan sekin — barcha sahifalar sekinlashadi.' : 'Baza tez javob beryapti.',
    ...(ping.latencyMs > 100
      ? {
          cause: 'Server yoki baza band (og‘ir so‘rov, zaxira olinayotgan payt) yoki hosting resursi tugagan.',
          steps: ['Uzoq so‘rovlar bor-yo‘qligini (pastda) tekshiring', 'Zaxira olinayotgan bo‘lsa — tugashini kuting', 'Doimiy bo‘lsa — hosting resurslarini (CPU, RAM) tekshiring'],
        }
      : {}),
    evidence: { latencyMs: ping.latencyMs },
  });
  try {
    const { rows } = await pool.query(`select
        (select count(*)::int from pg_stat_activity where datname = current_database()) as conns,
        current_setting('max_connections')::int as max_conns,
        (select count(*)::int from pg_stat_activity where datname = current_database() and state = 'active' and pid <> pg_backend_pid() and now() - query_start > interval '30 seconds') as long_active,
        (select coalesce(max(extract(epoch from now() - query_start)), 0)::int from pg_stat_activity where datname = current_database() and state = 'active' and pid <> pg_backend_pid()) as longest_s,
        (select count(*)::int from pg_stat_activity where datname = current_database() and state like 'idle in transaction%' and now() - state_change > interval '5 minutes') as idle_tx,
        pg_database_size(current_database())::bigint as size`);
    const s = rows[0] as { conns: number; max_conns: number; long_active: number; longest_s: number; idle_tx: number; size: string };
    const sizeMb = Math.round(Number(s.size) / 1048576);
    if (s.long_active > 0 || s.idle_tx > 0)
      out.push({
        id: 'db-long',
        area: 'database',
        status: 'warning',
        title: `Uzoq davom etayotgan so‘rovlar: ${s.long_active}${s.idle_tx ? ` · tugallanmagan tranzaksiyalar: ${s.idle_tx}` : ''}`,
        detail: `Eng uzuni ${s.longest_s} soniya.`,
        cause: 'Og‘ir hisobot, import yoki uzilib qolgan ulanish bazani band qilmoqda.',
        steps: ['Import yoki eksport ketayotgan bo‘lsa — tugashini kuting', 'Doimiy bo‘lsa — saytni qayta ishga tushiring (ulanishlar yopiladi)'],
        evidence: { longActive: s.long_active, longestSec: s.longest_s, idleInTransaction: s.idle_tx },
      });
    const share = s.max_conns ? s.conns / s.max_conns : 0;
    out.push({
      id: 'db-connections',
      area: 'database',
      status: share > 0.85 ? 'danger' : share > 0.7 ? 'warning' : 'ok',
      title: `Ulanishlar: ${s.conns} / ${s.max_conns}`,
      detail: `Baza hajmi: ${sizeMb.toLocaleString('uz-UZ')} MB`,
      ...(share > 0.7
        ? { cause: 'Ulanishlar chegaraga yaqin — yangi so‘rovlar kutib qoladi.', steps: ['Saytni qayta ishga tushiring', 'Bir nechta nusxa ishlayotgan bo‘lsa — ortiqchasini to‘xtating'] }
        : {}),
      evidence: { connections: s.conns, max: s.max_conns, sizeMb },
    });
  } catch {
    // statistics views may be closed for this role — the checks above still stand
  }
  try {
    const journal = JSON.parse(readFileSync(join(migrationsFolder, 'meta', '_journal.json'), 'utf8')) as { entries: unknown[] };
    const { rows } = await pool.query('select count(*)::int as n from drizzle.__drizzle_migrations');
    const applied = (rows[0] as { n: number }).n;
    const expected = journal.entries.length;
    out.push({
      id: 'db-migrations',
      area: 'database',
      status: applied < expected ? 'danger' : 'ok',
      title: applied < expected ? `Migratsiyalar qo‘llanmagan: ${expected - applied} ta` : `Baza tuzilmasi yangi (${applied} migratsiya)`,
      detail: applied < expected ? 'Kod bazadagi jadvallardan yangiroq — ba’zi sahifalar xato beradi.' : 'Kod va baza tuzilmasi mos.',
      ...(applied < expected
        ? {
            cause: 'Yangi versiya qo‘yilgan, lekin migratsiya ishlamagan (server ishga tushishda xato).',
            steps: ['Saytni qayta ishga tushiring — migratsiyalar avtomatik qo‘llanadi', 'Server jurnalida migratsiya xatosini tekshiring'],
          }
        : {}),
      evidence: { applied, expected },
    });
  } catch {
    // no journal next to a bundled build — nothing to compare
  }
  return out;
}

async function frontendChecks(runtime: DoctorRuntime): Promise<Check[]> {
  const out: Check[] = [];
  const rows = await db
    .select()
    .from(errorEvents)
    .where(and(isNull(errorEvents.resolvedAt), inArray(errorEvents.source, ['web', 'mobile']), gte(errorEvents.lastAt, new Date(Date.now() - 3 * DAY))))
    .orderBy(desc(errorEvents.count))
    .limit(10);
  if (rows.length) {
    const pages = [...new Set(rows.map((r) => r.path).filter(Boolean))];
    out.push({
      id: 'frontend-errors',
      area: 'frontend',
      status: rows.some((r) => r.count >= 10) ? 'danger' : 'warning',
      title: `Sayt/ilovada ${rows.length} xil xato (3 kun)`,
      detail: rows
        .slice(0, 4)
        .map((r) => `${r.source === 'mobile' ? 'ilova' : 'sayt'} ${r.path ?? ''}: ${short(r.message, 90)} ×${r.count}`)
        .join(' · '),
      cause: `Brauzer yoki ilovada kod xatosi — bu sahifalardagi tugma yoki funksiya ishlamay qolishi mumkin${pages.length ? `: ${pages.slice(0, 4).join(', ')}` : ''}.`,
      steps: ['Sahifani o‘zingiz ochib, xatoni takrorlab ko‘ring', 'Xato matni va sahifani dasturchiga yuboring', 'Tuzatilgach «Hal qilindi» deb belgilang'],
      evidence: { kinds: rows.length, pages: pages.slice(0, 10) },
      link: '/app/health',
    });
  } else out.push({ id: 'frontend-errors', area: 'frontend', status: 'ok', title: 'Sayt va ilova xatolarsiz', detail: 'So‘nggi 3 kunda brauzer/ilova xatosi kelmagan.' });

  const pages = runtime.pages;
  if (pages && pages.sample >= 5) {
    const slow = pages.slowest.filter((p) => p.count >= 3 && (p.lcp75 > 2500 || p.load75 > 4000));
    out.push({
      id: 'slow-pages',
      area: 'performance',
      status: slow.length ? (slow.some((p) => p.lcp75 > 4000) ? 'danger' : 'warning') : 'ok',
      title: slow.length ? `Sekin ochilayotgan sahifalar: ${slow.length} ta` : 'Sahifalar tez ochilyapti',
      detail: slow.length
        ? slow.map((p) => `${p.path}: ${(p.lcp75 / 1000).toFixed(1)} s`).join(' · ')
        : `Foydalanuvchilar brauzerida o‘lchangan ${pages.sample} ta ochilish — asosiy mazmun 2,5 soniyadan tez chiqdi.`,
      ...(slow.length
        ? {
            cause: 'Katta rasm yoki skript, sekin internet yoki serverning sekin javobi (TTFB).',
            steps: ['Sahifadagi rasmlarni kichraytiring', 'Server javob vaqtini (API) tekshiring', 'Mobil internetda o‘zingiz sinab ko‘ring'],
          }
        : {}),
      evidence: { pages: pages.slowest.slice(0, 8) },
    });
  } else
    out.push({ id: 'slow-pages', area: 'performance', status: 'info', title: 'Sahifa tezligi hali o‘lchanmoqda', detail: 'Foydalanuvchilar sahifalarni ochgani sari brauzer o‘lchovlari yig‘iladi.' });
  return out;
}

async function authChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const since = new Date(Date.now() - DAY);
  const [[stats], attacked, expiredTemp, ownersNo2fa, expiredSessions] = await Promise.all([
    db
      .select({
        ok: sql<number>`count(*) filter (where ${auditLogs.action} = 'auth.login')::int`,
        failed: sql<number>`count(*) filter (where ${auditLogs.action} = 'auth.login_failed')::int`,
        twofa: sql<number>`count(*) filter (where ${auditLogs.action} = 'auth.2fa_failed')::int`,
      })
      .from(auditLogs)
      .where(and(inArray(auditLogs.action, ['auth.login', 'auth.login_failed', 'auth.2fa_failed']), gte(auditLogs.createdAt, since))),
    db
      .select({ userId: auditLogs.entityId, n: count(), login: users.login, role: users.role, schoolName: schools.name })
      .from(auditLogs)
      .innerJoin(users, sql`${users.id}::text = ${auditLogs.entityId}`)
      .leftJoin(schools, eq(schools.id, users.schoolId))
      .where(and(eq(auditLogs.action, 'auth.login_failed'), gte(auditLogs.createdAt, since)))
      .groupBy(auditLogs.entityId, users.login, users.role, schools.name)
      .having(sql`count(*) >= 5`)
      .orderBy(desc(count()))
      .limit(10),
    db
      .select({ n: count() })
      .from(users)
      .where(and(eq(users.isActive, true), eq(users.mustChangePassword, true), isNotNull(users.tempPasswordExpiresAt), lt(users.tempPasswordExpiresAt, new Date()))),
    db
      .select({ n: count() })
      .from(users)
      .where(and(eq(users.role, 'super_admin'), eq(users.isActive, true), isNull(users.totpEnabledAt))),
    db.select({ n: count() }).from(sessions).where(lt(sessions.expiresAt, new Date())),
  ]);
  const ok = stats?.ok ?? 0;
  const failed = stats?.failed ?? 0;
  const ratio = ok + failed ? failed / (ok + failed) : 0;
  if (attacked.length) {
    for (const a of attacked.slice(0, 5)) {
      const after = await db
        .select({ n: count() })
        .from(auditLogs)
        .where(and(eq(auditLogs.action, 'auth.login'), eq(auditLogs.entityId, a.userId!), gte(auditLogs.createdAt, since)));
      const signedIn = (after[0]?.n ?? 0) > 0;
      out.push({
        id: `attack-${a.userId}`,
        area: 'auth',
        status: signedIn ? 'danger' : 'warning',
        title: `«${a.login}» hisobiga ${a.n} marta noto‘g‘ri kirish${signedIn ? ' — keyin kirilgan' : ''}`,
        detail: `${a.schoolName ?? 'platforma'} · 24 soat`,
        cause: signedIn ? 'Parol taxmin qilingan bo‘lishi mumkin: ko‘p urinishdan keyin hisobga kirildi.' : 'Kimdir parolni taxmin qilishga urinmoqda (cheklov ishlayapti).',
        steps: signedIn
          ? ['Hisobning barcha sessiyalarini yoping', 'Egasiga parolni almashtirtiring', 'Ikki bosqichli himoyani yoqing']
          : ['Hisob egasini ogohlantiring', 'Kuchli parol va ikki bosqichli himoyani tavsiya qiling'],
        evidence: { attempts: a.n, signedInAfter: signedIn },
        fix: signedIn ? { kind: 'close_sessions', target: { userId: a.userId }, label: 'Barcha sessiyalarini yopish' } : undefined,
      });
    }
  }
  out.push({
    id: 'auth-ratio',
    area: 'auth',
    status: failed >= 50 && ratio > 0.3 ? 'warning' : 'ok',
    title: `Kirishlar (24 soat): ${ok} muvaffaqiyatli · ${failed} noto‘g‘ri`,
    detail: (stats?.twofa ?? 0) ? `Ikki bosqichli tekshiruvdan o‘tolmaganlar: ${stats!.twofa}` : 'Kirish tizimi ishlayapti.',
    ...(failed >= 50 && ratio > 0.3
      ? {
          cause: 'Noto‘g‘ri urinishlar ulushi yuqori — parol taxmin qilish hujumi yoki unutilgan parollar.',
          steps: ['«Kirishlar» sahifasida qaysi hisoblar ekanini ko‘ring', 'Ko‘p unutilayotgan bo‘lsa — maktab ma’muriyatiga parol tiklashni eslating'],
        }
      : {}),
    evidence: { ok, failed, ratio: Math.round(ratio * 100) / 100 },
    link: '/app/sign-ins',
  });
  if ((expiredTemp[0]?.n ?? 0) > 0)
    out.push({
      id: 'auth-temp-expired',
      area: 'auth',
      status: 'info',
      title: `${expiredTemp[0]!.n} ta hisobning vaqtinchalik paroli eskirgan`,
      detail: 'Bu odamlar kira olmaydi — maktab ma’muriyati parolini qayta tiklashi kerak.',
      steps: ['Maktab ADMINi «Foydalanuvchilar»da parolni tiklaydi', 'Yangi vaqtinchalik parolni egasiga beradi'],
    });
  if ((ownersNo2fa[0]?.n ?? 0) > 0)
    out.push({
      id: 'owner-2fa',
      area: 'auth',
      status: 'warning',
      title: 'Platforma egasi uchun ikki bosqichli himoya yoqilmagan',
      detail: 'SUPER_ADMIN hisobi butun platformani boshqaradi — faqat parol bilan himoyalangan.',
      steps: ['Profil → «Ikki bosqichli himoya»ni oching', 'Authenticator ilovasida QR kodni skanerlang', 'Zaxira kodlarni xavfsiz joyda saqlang'],
      link: '/app/profile',
    });
  if ((expiredSessions[0]?.n ?? 0) > 0)
    out.push({
      id: 'expired-sessions',
      area: 'auth',
      status: 'info',
      title: `Muddati o‘tgan ${expiredSessions[0]!.n} ta sessiya bazada turibdi`,
      detail: 'Ular bilan kirib bo‘lmaydi — faqat joy egallaydi.',
      fix: { kind: 'purge_expired_sessions', target: {}, label: 'Eskirgan sessiyalarni tozalash' },
    });
  return out;
}

async function botChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const [bots, failedOutbox] = await Promise.all([
    readBotStatus(),
    db
      .select({ n: count() })
      .from(telegramOutbox)
      .where(gte(telegramOutbox.failedAt, new Date(Date.now() - DAY))),
  ]);
  for (const b of bots) {
    if (!b.configured) continue;
    const bad = b.state === 'error' || b.stale;
    out.push({
      id: `bot-${b.role}`,
      area: 'bots',
      status: b.state === 'error' ? 'danger' : b.stale ? 'warning' : 'ok',
      title: `${BOT_UZ[b.role] ?? b.role}: ${b.state === 'error' ? 'xato' : b.stale ? 'javob bermayapti' : 'ishlayapti'}`,
      detail: b.error ? short(b.error, 160) : b.lastSeenAt ? `Oxirgi faollik: ${new Date(b.lastSeenAt).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' })}` : 'Hali ishga tushmagan',
      ...(bad
        ? {
            cause: b.state === 'error' ? 'Telegram so‘rovi rad etildi (token noto‘g‘ri yoki bot bloklangan) yoki tarmoq uzildi.' : 'Bot jarayoni to‘xtagan yoki serverda qayta ishga tushmagan.',
            steps: ['cPanel → Node.js ilovalar: bot ilovasini qayta ishga tushiring', 'Bot tokenini BotFather’da tekshiring', 'Server jurnalida bot xatosini o‘qing'],
          }
        : {}),
    });
  }
  if (!out.length) out.push({ id: 'bots', area: 'bots', status: 'info', title: 'Telegram botlar sozlanmagan', detail: 'Bot tokenlari kiritilmagan — botlar ishlamaydi (sayt va ilova ishlayveradi).' });
  if ((failedOutbox[0]?.n ?? 0) > 0)
    out.push({
      id: 'bot-outbox',
      area: 'bots',
      status: 'warning',
      title: `Telegram xabarlaridan ${failedOutbox[0]!.n} tasi yetkazilmadi (24 soat)`,
      detail: 'Odamlar botni bloklagan yoki bot ishlamay qolgan.',
      steps: ['Bot holatini tekshiring', 'Ko‘p bo‘lsa — botlar jurnalini ko‘ring'],
    });
  return out;
}

/** rls — row level security on; forced — it binds the owner too; policies — school policies; platform — platform mode's policy. */
export type TableRls = { table: string; rls: boolean; forced: boolean; policies: number; platform: boolean };

/** Every table that has a school: is row level security on, does a policy keep schools apart? */
export async function tenantTables(): Promise<TableRls[]> {
  const { rows } = await pool.query(`select c.relname as "table", c.relrowsecurity as rls, c.relforcerowsecurity as forced,
      (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.policyname <> c.relname || '_platform') as policies,
      exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = c.relname || '_platform') as platform
    from pg_class c join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
    where c.relkind = 'r' and exists (select 1 from information_schema.columns col where col.table_schema = 'public' and col.table_name = c.relname and col.column_name = 'school_id')
    order by 1`);
  return rows as TableRls[];
}

export const unprotected = (tables: TableRls[]) => tables.filter((t) => !t.rls || !t.forced || !t.platform || (t.policies === 0 && !PLATFORM_ONLY.has(t.table)));

/** Records whose links cross schools (a group member, parent link or teaching assignment of another school). */
async function crossSchoolLinks(): Promise<{ name: string; n: number }[]> {
  const checks: [string, string][] = [
    [
      'Sinf guruhi a’zosi boshqa maktabda',
      `select count(*)::int as n from class_group_members m join class_groups g on g.id = m.group_id join users u on u.id = m.student_id where u.school_id <> g.school_id`,
    ],
    [
      'Ota-ona bog‘lanishi boshqa maktab o‘quvchisiga',
      `select count(*)::int as n from parent_links l join users p on p.id = l.parent_id join users s on s.id = l.student_id where p.school_id <> s.school_id`,
    ],
    [
      'O‘qituvchi biriktiruvi boshqa maktab sinfiga',
      `select count(*)::int as n from teaching_assignments a join users t on t.id = a.teacher_id join classes c on c.id = a.class_id where t.school_id <> c.school_id`,
    ],
  ];
  const out: { name: string; n: number }[] = [];
  for (const [name, q] of checks) {
    try {
      const { rows } = await pool.query(q);
      out.push({ name, n: (rows[0] as { n: number }).n });
    } catch {
      // a column renamed in a later version — skipped, not reported as a leak
    }
  }
  return out;
}

async function tenantChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const [isolation, [active]] = await Promise.all([tenantIsolation(), db.select({ n: count() }).from(schools).where(eq(schools.status, 'active'))]);
  if (isolation === 'single-school')
    out.push({
      id: 'tenant-mode',
      area: 'tenant',
      status: (active?.n ?? 0) > 1 ? 'danger' : 'info',
      title: 'Baza maktablarni ajratmayapti (bitta maktab rejimi)',
      detail: 'Jadvallar FORCE qilinmagan yoki baza foydalanuvchisi RLS’ni chetlab o‘tadi — ikkinchi maktabni faollashtirib bo‘lmaydi.',
      steps: ['Saytni qayta ishga tushiring — 0044 migratsiyasi jadvallarni FORCE qiladi', 'Baza foydalanuvchisi superuser yoki BYPASSRLS bo‘lmasin', 'docs/MULTI_SCHOOL.md'],
    });
  else
    out.push({
      id: 'tenant-mode',
      area: 'tenant',
      status: 'ok',
      title: isolation === 'rls' ? 'Maktablar baza darajasida ajratilgan (m28_app roli)' : 'Maktablar baza darajasida ajratilgan (FORCE RLS)',
      detail:
        isolation === 'rls'
          ? 'Maktab so‘rovlari m28_app roli bilan bajariladi; siyosatlar faqat o‘sha maktab qatorlarini ko‘rsatadi.'
          : 'Umumiy hosting: rol yaratib bo‘lmaydi, lekin siyosatlar jadval egasini ham bog‘laydi — har maktab faqat o‘z qatorlarini ko‘radi.',
    });
  const tables = await tenantTables();
  const bad = unprotected(tables);
  if (bad.length)
    out.push({
      id: 'tenant-rls',
      area: 'tenant',
      status: 'danger',
      title: `Maktablar ajratilmagan jadvallar: ${bad.length} ta`,
      detail: bad.map((t) => `${t.table}${!t.rls ? ' (RLS o‘chiq)' : !t.forced ? ' (FORCE yo‘q)' : !t.platform ? ' (platforma siyosati yo‘q)' : ' (siyosat yo‘q)'}`).join(', '),
      cause: 'Bu jadvallarda bir maktab boshqa maktab yozuvlarini ko‘rishi yoki o‘zgartirishi mumkin (baza darajasidagi himoya yo‘q).',
      steps: ['Zaxira nusxa oling', 'Har jadvalga Row Level Security va maktab siyosatini qo‘ying (tuzatish tayyor)', 'Tekshiruvni qayta ishga tushiring'],
      evidence: { tables: bad },
      fix: { kind: 'enable_tenant_rls', target: { tables: bad.map((t) => t.table) }, label: 'Himoyani yoqish' },
    });
  else
    out.push({
      id: 'tenant-rls',
      area: 'tenant',
      status: 'ok',
      title: `${tables.length} ta jadvalning hammasi maktab bo‘yicha himoyalangan`,
      detail: 'Har jadvalda Row Level Security (FORCE), maktab siyosati va platforma rejimi siyosati bor.',
    });
  const links = (await crossSchoolLinks()).filter((l) => l.n > 0);
  if (links.length)
    out.push({
      id: 'tenant-cross',
      area: 'tenant',
      status: 'danger',
      title: 'Maktablararo noto‘g‘ri bog‘lanishlar topildi',
      detail: links.map((l) => `${l.name}: ${l.n}`).join(' · '),
      cause: 'Yozuv bir maktabniki, bog‘langan odam boshqa maktabniki — ma’lumot boshqa maktabga ko‘rinib qolishi mumkin.',
      steps: [
        'Bu yozuvlarni o‘zingiz o‘chirmang (avtomatik tuzatish yo‘q — ma’lumot yo‘qolishi mumkin)',
        'Zaxira nusxa oling',
        'Dasturchiga shu ro‘yxatni yuboring: qaysi maktabga tegishli ekanini aniqlab tuzatadi',
      ],
      evidence: { links },
    });
  return out;
}

async function configChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const missing: string[] = [];
  if (isProd && !env.PUBLIC_ORIGIN.startsWith('https://')) missing.push('PUBLIC_ORIGIN https emas');
  if (isProd && !process.env.PUBLIC_ORIGIN?.trim()) missing.push('PUBLIC_ORIGIN yo‘q');
  if (missing.length)
    out.push({
      id: 'config-origin',
      area: 'config',
      status: 'warning',
      title: 'Sayt manzili sozlamasi noto‘g‘ri',
      detail: missing.join(' · '),
      cause: 'PDF va bot xabarlaridagi havolalar, CSRF tekshiruvi shu manzilga tayanadi.',
      steps: ['server/.env da PUBLIC_ORIGIN=https://… yozing', 'Saytni qayta ishga tushiring'],
    });
  const free = await getFreeAiProvider();
  out.push({
    id: 'config-ai',
    area: 'config',
    status: free ? 'ok' : 'info',
    title: free ? 'Bepul AI ulangan — AI tushuntirishlar yoqilgan' : 'Bepul AI ulanmagan',
    detail: free ? 'Groq yoki Gemini bepul kaliti ishlayapti.' : 'AI System Doctor qoidalar asosida ishlaydi; matnli tushuntirish uchun «AI provayderlari»da Groq yoki Gemini bepul kalitini qo‘shing.',
    link: '/app/ai-providers',
  });
  if (secretKeySource() === 'file')
    out.push({
      id: 'config-secrets',
      area: 'config',
      status: 'info',
      title: 'Shifrlash kaliti fayldan olinmoqda',
      detail: 'SECRETS_KEY .env da emas — server papkasidagi faylda. Ko‘chirishda shu fayl ham kerak bo‘ladi.',
      steps: ['Faylni zaxira nusxaga qo‘shing yoki SECRETS_KEY ni .env ga yozing'],
    });
  if (!out.some((c) => c.status !== 'ok' && c.status !== 'info'))
    out.unshift({ id: 'config', area: 'config', status: 'ok', title: 'Asosiy sozlamalar joyida', detail: 'Sayt manzili va xavfsizlik sozlamalari to‘g‘ri.' });
  return out;
}

async function backupChecks(): Promise<Check[]> {
  const b = await backupStatus();
  if (!b.tools.pgDump || !b.tools.pgRestore)
    return [
      {
        id: 'backup-tools',
        area: 'backups',
        status: 'warning',
        title: 'Serverda zaxira nusxa vositasi yo‘q (pg_dump)',
        detail: 'Avtomatik zaxira olinmaydi. Muhim tuzatishlar (zaxira talab qiladiganlar) ham bajarilmaydi.',
        steps: ['Hosting panelidan bazani qo‘lda eksport qiling (phpPgAdmin / Backup)', 'Yoki PG_BIN_DIR sozlamasini PostgreSQL mijoz dasturlariga yo‘naltiring'],
      },
    ];
  const last = b.lastBackup;
  if (!last)
    return [
      {
        id: 'backup-none',
        area: 'backups',
        status: 'warning',
        title: 'Hali zaxira nusxa olinmagan',
        detail: 'Birinchi zaxirani hozir oling.',
        fix: { kind: 'run_backup', target: {}, label: 'Zaxira nusxa olish' },
      },
    ];
  if (last.status === 'failed')
    return [
      {
        id: 'backup-failed',
        area: 'backups',
        status: 'danger',
        title: 'Oxirgi zaxira nusxa xato bilan tugagan',
        detail: short(last.error, 200),
        steps: ['Xato matnini o‘qing (disk joyi, ruxsat)', 'Qayta urinib ko‘ring'],
        fix: { kind: 'run_backup', target: {}, label: 'Qayta zaxira olish' },
      },
    ];
  const age = last.finishedAt ? Date.now() - new Date(last.finishedAt).getTime() : Number.POSITIVE_INFINITY;
  if (age > 2 * DAY)
    return [
      {
        id: 'backup-old',
        area: 'backups',
        status: 'warning',
        title: `Oxirgi zaxira ${Math.floor(age / DAY)} kun oldin`,
        detail: 'Har kuni zaxira olinishi kerak.',
        fix: { kind: 'run_backup', target: {}, label: 'Hozir zaxira olish' },
      },
    ];
  return [
    {
      id: 'backup-ok',
      area: 'backups',
      status: 'ok',
      title: 'Zaxira nusxa yangi',
      detail: `Oxirgisi ${Math.max(1, Math.round(age / HOUR))} soat oldin${b.lastRestoreTest?.status === 'ok' ? ', tiklash sinovidan o‘tgan' : ''}.`,
    },
  ];
}

// ------------------------------------------------------------------------------------------- schools

export type SchoolIssue = { id: string; name: string; code: string; status: string; problems: { level: Status; text: string }[] };

/** «Qaysi maktabda muammo bor?» — per school, from its status, administrators, sign-ins and subscription. */
export async function schoolIssues(): Promise<SchoolIssue[]> {
  return asPlatform(async () => {
    const since = new Date(Date.now() - DAY);
    const [list, admins, failed, seen, subs] = await Promise.all([
      db.select({ id: schools.id, name: schools.name, code: schools.code, status: schools.status, createdAt: schools.createdAt, directorUserId: schools.directorUserId }).from(schools),
      db
        .select({ schoolId: users.schoolId, n: count() })
        .from(users)
        .where(and(eq(users.role, 'admin'), eq(users.isActive, true)))
        .groupBy(users.schoolId),
      db
        .select({ schoolId: auditLogs.schoolId, n: count() })
        .from(auditLogs)
        .where(and(eq(auditLogs.action, 'auth.login_failed'), gte(auditLogs.createdAt, since)))
        .groupBy(auditLogs.schoolId),
      db
        .select({ schoolId: users.schoolId, at: sql<Date>`max(${sessions.createdAt})` })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .groupBy(users.schoolId),
      currentSubscriptions(),
    ]);
    const now = Date.now();
    const out: SchoolIssue[] = [];
    for (const s of list) {
      if (s.status === 'archived' || s.status === 'rejected') continue;
      const p: { level: Status; text: string }[] = [];
      const adminCount = admins.find((a) => a.schoolId === s.id)?.n ?? 0;
      if (s.status === 'approved')
        p.push({ level: now - s.createdAt.getTime() > 3 * DAY ? 'warning' : 'info', text: 'Tasdiqlangan, lekin faollashtirilmagan (direktor taklifi yoki birinchi ADMIN kerak)' });
      if (s.status === 'suspended') p.push({ level: 'warning', text: 'Faoliyati to‘xtatilgan' });
      if (s.status === 'active' && adminCount === 0) p.push({ level: 'danger', text: 'Faol ADMIN hisobi yo‘q — maktabni hech kim boshqara olmaydi' });
      if (s.status === 'active' && !s.directorUserId) p.push({ level: 'info', text: 'Direktor belgilanmagan' });
      const f = failed.find((x) => x.schoolId === s.id)?.n ?? 0;
      if (f >= 20) p.push({ level: 'warning', text: `24 soatda ${f} ta noto‘g‘ri kirish urinishi` });
      const last = seen.find((x) => x.schoolId === s.id)?.at;
      if (s.status === 'active' && adminCount > 0 && (!last || now - new Date(last).getTime() > 14 * DAY)) p.push({ level: 'info', text: '14 kundan beri hech kim kirmagan' });
      const sub = subs.get(s.id);
      if (sub?.state === 'expired') p.push({ level: 'warning', text: `Obuna muddati tugagan (${sub.planLabel})` });
      else if (sub?.state === 'expiring') p.push({ level: 'info', text: `Obuna ${sub.daysLeft} kunda tugaydi (${sub.planLabel})` });
      if (p.length) out.push({ id: s.id, name: s.name, code: s.code, status: s.status, problems: p.sort((a, b) => rank[a.level] - rank[b.level]) });
    }
    return out.sort((a, b) => rank[a.problems[0]!.level] - rank[b.problems[0]!.level]);
  });
}

// ------------------------------------------------------------------------------------------- diagnose

export type Diagnosis = Awaited<ReturnType<typeof diagnose>>;

export async function diagnose(runtime: DoctorRuntime) {
  return asPlatform(async () => {
    const settled = await Promise.allSettled([serverChecks(runtime), databaseChecks(), frontendChecks(runtime), authChecks(), botChecks(), tenantChecks(), configChecks(), backupChecks()]);
    const checks: Check[] = apiChecks(runtime);
    const names = ['server', 'database', 'frontend', 'auth', 'bots', 'tenant', 'config', 'backups'] as const;
    settled.forEach((r, i) => {
      if (r.status === 'fulfilled') checks.push(...r.value);
      else
        checks.push({
          id: `check-${names[i]}`,
          area: names[i] as Area,
          status: 'warning',
          title: `Tekshiruv bajarilmadi: ${AREA_UZ[names[i] as Area]}`,
          detail: short(r.reason instanceof Error ? r.reason.message : String(r.reason), 200),
        });
    });
    checks.sort((a, b) => rank[a.status] - rank[b.status]);
    const [issues, counts, fixes] = await Promise.all([
      schoolIssues(),
      db
        .select({
          open: sql<number>`count(*) filter (where ${errorEvents.resolvedAt} is null)::int`,
          new24h: sql<number>`count(*) filter (where ${errorEvents.firstAt} > now() - interval '24 hours')::int`,
          resolved7d: sql<number>`count(*) filter (where ${errorEvents.resolvedAt} > now() - interval '7 days')::int`,
        })
        .from(errorEvents),
      db
        .select({ status: doctorFixes.status, n: count() })
        .from(doctorFixes)
        .where(gte(doctorFixes.createdAt, new Date(Date.now() - 30 * DAY)))
        .groupBy(doctorFixes.status),
    ]);
    const dangers = checks.filter((c) => c.status === 'danger').length;
    const warnings = checks.filter((c) => c.status === 'warning').length;
    const score = Math.max(5, 100 - Math.min(60, dangers * 20) - Math.min(30, warnings * 6));
    const areas = (Object.keys(AREA_UZ) as Area[]).map((a) => {
      const list = checks.filter((c) => c.area === a);
      return { area: a, label: AREA_UZ[a], status: list.length ? worst(list.map((c) => c.status)) : ('ok' as Status), checks: list.length };
    });
    const fixCount = (s: string) => fixes.find((f) => f.status === s)?.n ?? 0;
    return {
      at: new Date().toISOString(),
      score,
      grade: score >= 85 ? 'Yaxshi' : score >= 60 ? 'E’tibor kerak' : 'Xavfli',
      areas,
      counters: {
        openErrors: counts[0]?.open ?? 0,
        newErrors24h: counts[0]?.new24h ?? 0,
        // Fixed: errors marked resolved this week plus fixes applied and verified this month.
        fixed: (counts[0]?.resolved7d ?? 0) + fixCount('verified'),
        pendingApprovals: fixCount('tested'),
        dangers,
        warnings,
      },
      checks,
      schools: issues,
      online: runtime.online,
    };
  });
}

// ------------------------------------------------------------------------------------------- fixes

type FixResult = { ok: boolean; summary: string; affected?: number; details?: Record<string, unknown> };
type FixSpec = {
  risk: 'low' | 'medium' | 'high';
  needsBackup: boolean;
  title: (t: Record<string, unknown>) => string;
  plan: (t: Record<string, unknown>) => string[];
  validate: (t: Record<string, unknown>) => Promise<Record<string, unknown>>;
  test: (t: Record<string, unknown>) => Promise<FixResult>;
  apply: (ownerId: string, t: Record<string, unknown>) => Promise<FixResult & { sessionIds?: string[] }>;
  verify: (t: Record<string, unknown>, appliedAt: Date) => Promise<FixResult & { pending?: boolean }>;
};

const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;
/** A rolled-back transaction: the statements are executed for real, then undone (the dry run). */
class DryRun extends Error {
  constructor(readonly result: FixResult) {
    super('dry-run');
  }
}

async function rlsStatements(tables: string[]): Promise<string[]> {
  const known = new Map((await tenantTables()).map((t) => [t.table, t]));
  const out: string[] = [];
  for (const name of tables) {
    const t = known.get(name);
    if (!t || !IDENT.test(name)) continue;
    if (!t.rls) out.push(`ALTER TABLE "${name}" ENABLE ROW LEVEL SECURITY`);
    if (t.policies === 0 && !PLATFORM_ONLY.has(name))
      out.push(
        `CREATE POLICY "${name}_tenant" ON "${name}" USING ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid) WITH CHECK ("school_id" = (nullif(current_setting('app.school_id', true), ''))::uuid)`,
      );
    if (!t.platform) out.push(`CREATE POLICY "${name}_platform" ON "${name}" USING (current_setting('app.platform', true) = 'on') WITH CHECK (current_setting('app.platform', true) = 'on')`);
    if (!t.forced) out.push(`ALTER TABLE "${name}" FORCE ROW LEVEL SECURITY`);
  }
  return out;
}

const CATALOG: Record<FixKind, FixSpec> = {
  close_sessions: {
    risk: 'medium',
    needsBackup: false,
    title: (t) => `«${t.login ?? 'hisob'}» hisobining barcha sessiyalarini yopish`,
    plan: () => [
      'Hisobning ochiq sessiyalarini sanash (sinov)',
      'Barcha qurilmalardagi sessiyalarni o‘chirish — sayt, ilova, botdagi kirish yopiladi',
      'Hisob egasi qayta kirishi uchun parol kerak bo‘ladi',
      'Tekshirish: ochiq sessiya qolmaganini sanash',
    ],
    validate: async (t) => {
      const id = String(t.userId ?? '');
      const u = await db.query.users.findFirst({ where: eq(users.id, id), columns: { id: true, login: true, role: true } });
      if (!u) throw notFound('Hisob topilmadi');
      if (u.role === 'super_admin') throw badRequest('Platforma egasining sessiyalari bu yerda yopilmaydi');
      return { userId: u.id, login: u.login };
    },
    test: async (t) => {
      const [r] = await db
        .select({ n: count() })
        .from(sessions)
        .where(eq(sessions.userId, String(t.userId)));
      return { ok: true, summary: `${r?.n ?? 0} ta ochiq sessiya topildi — ular yopiladi.`, affected: r?.n ?? 0 };
    },
    apply: async (ownerId, t) => {
      const r = await runAssistantAction(ownerId, { kind: 'close_sessions', userId: String(t.userId) });
      return { ok: true, summary: r.done, affected: r.sessionIds.length, sessionIds: r.sessionIds };
    },
    verify: async (t) => {
      const [r] = await db
        .select({ n: count() })
        .from(sessions)
        .where(eq(sessions.userId, String(t.userId)));
      return (r?.n ?? 0) === 0 ? { ok: true, summary: 'Ochiq sessiya qolmadi.' } : { ok: false, summary: `${r!.n} ta sessiya hali ochiq (egasi qayta kirgan bo‘lishi mumkin).` };
    },
  },
  resolve_stale_errors: {
    risk: 'low',
    needsBackup: false,
    title: () => 'Bir haftadan beri takrorlanmagan xatolarni yopish',
    plan: () => [
      '7 kundan beri takrorlanmagan ochiq xatolarni sanash (sinov)',
      'Ularni «hal qilindi» deb belgilash (yozuvlar o‘chirilmaydi; xato qaytsa o‘zi qayta ochiladi)',
      'Tekshirish: shunday xato qolmaganini sanash',
    ],
    validate: async () => ({}),
    test: async () => {
      const [r] = await db
        .select({ n: count() })
        .from(errorEvents)
        .where(and(isNull(errorEvents.resolvedAt), lt(errorEvents.lastAt, new Date(Date.now() - 7 * DAY))));
      return { ok: true, summary: `${r?.n ?? 0} ta eski xato yopiladi.`, affected: r?.n ?? 0 };
    },
    apply: async (ownerId) => {
      const r = await runAssistantAction(ownerId, { kind: 'resolve_stale_errors' });
      return { ok: true, summary: r.done };
    },
    verify: async () => {
      const [r] = await db
        .select({ n: count() })
        .from(errorEvents)
        .where(and(isNull(errorEvents.resolvedAt), lt(errorEvents.lastAt, new Date(Date.now() - 7 * DAY))));
      return (r?.n ?? 0) === 0 ? { ok: true, summary: 'Eski ochiq xato qolmadi.' } : { ok: false, summary: `${r!.n} ta eski xato hali ochiq.` };
    },
  },
  purge_expired_sessions: {
    risk: 'low',
    needsBackup: false,
    title: () => 'Muddati o‘tgan sessiyalarni tozalash',
    plan: () => [
      'Muddati o‘tgan sessiyalarni sanash va o‘chirishni tranzaksiyada sinab ko‘rish (bekor qilinadi)',
      'O‘chirish — ular bilan baribir kirib bo‘lmaydi, odamlar chiqib ketmaydi',
      'Tekshirish: muddati o‘tgan sessiya qolmaganini sanash',
    ],
    validate: async () => ({}),
    test: async () => {
      try {
        await db.transaction(async (tx) => {
          const gone = await tx.delete(sessions).where(lt(sessions.expiresAt, new Date())).returning({ id: sessions.id });
          throw new DryRun({ ok: true, summary: `Sinov: ${gone.length} ta sessiya o‘chiriladi (tranzaksiya bekor qilindi).`, affected: gone.length });
        });
      } catch (e) {
        if (e instanceof DryRun) return e.result;
        throw e;
      }
      return { ok: false, summary: 'Sinov natijasi olinmadi' };
    },
    apply: async (ownerId) => {
      const gone = await db.delete(sessions).where(lt(sessions.expiresAt, new Date())).returning({ id: sessions.id });
      await audit(db, ownerId, 'platform.sessions_purged', 'session', null, { count: gone.length });
      return { ok: true, summary: `${gone.length} ta eskirgan sessiya o‘chirildi.`, affected: gone.length };
    },
    verify: async () => {
      const [r] = await db.select({ n: count() }).from(sessions).where(lt(sessions.expiresAt, new Date()));
      return (r?.n ?? 0) === 0 ? { ok: true, summary: 'Eskirgan sessiya qolmadi.' } : { ok: false, summary: `${r!.n} ta eskirgan sessiya bor.` };
    },
  },
  sweep_relay_rooms: {
    risk: 'low',
    needsBackup: false,
    title: () => 'Tashlab ketilgan jonli efir xonalarini tozalash',
    plan: () => [
      '3 soatdan beri hech kim efir yubormagan xonalarni sanash (sinov, faqat o‘qish)',
      'Ularning vaqtinchalik bo‘laklarini diskdan o‘chirish (yozuvlar va darslar o‘chmaydi)',
      'Tekshirish: shunday xona qolmaganini sanash',
    ],
    validate: async () => ({}),
    test: async () => {
      const n = await relayStaleCount();
      return { ok: true, summary: `${n} ta eski efir xonasi tozalanadi.`, affected: n };
    },
    apply: async (ownerId) => {
      const n = await relaySweep();
      await audit(db, ownerId, 'platform.relay_swept', 'live', null, { count: n });
      return { ok: true, summary: `${n} ta eski efir xonasi tozalandi.`, affected: n };
    },
    verify: async () => {
      const n = await relayStaleCount();
      return n === 0 ? { ok: true, summary: 'Eski efir xonasi qolmadi.' } : { ok: false, summary: `${n} ta eski xona qoldi.` };
    },
  },
  retry_job: {
    risk: 'low',
    needsBackup: false,
    title: (t) => `«${t.name}» fon ishini qayta ishga tushirish`,
    plan: (t) => [`«${t.name}» bu server jarayonida borligini va hozir ishlamayotganini tekshirish (sinov)`, 'Ishni bir marta hozir ishga tushirish', 'Tekshirish: ish xatosiz tugaganini ko‘rish'],
    validate: async (t) => {
      const name = String(t.name ?? '');
      if (!jobsStatus().some((j) => j.name === name)) throw notFound('Bunday fon ishi bu serverda yo‘q');
      return { name };
    },
    test: async (t) => {
      const j = jobsStatus().find((x) => x.name === t.name);
      if (!j) return { ok: false, summary: 'Fon ishi topilmadi.' };
      return { ok: true, summary: j.running ? 'Ish hozir ishlayapti — tugashi kutiladi.' : `Ish tayyor (oxirgi xato: ${short(j.lastError, 120) || 'yo‘q'}).` };
    },
    apply: async (ownerId, t) => {
      const run = runJobNow(String(t.name));
      if (!run) return { ok: false, summary: 'Fon ishi topilmadi.' };
      const timeout = new Promise<{ ok: boolean; error: string | null }>((r) => setTimeout(() => r({ ok: false, error: '2 daqiqada tugamadi — fonda davom etmoqda' }), 120_000));
      const res = await Promise.race([run, timeout]);
      await audit(db, ownerId, 'platform.job_retried', 'job', String(t.name), { ok: res.ok });
      return { ok: res.ok, summary: res.ok ? 'Ish xatosiz tugadi.' : `Ish yana xato berdi: ${short(res.error, 200)}` };
    },
    verify: async (t, appliedAt) => {
      const j = jobsStatus().find((x) => x.name === t.name);
      if (!j) return { ok: false, summary: 'Fon ishi topilmadi.' };
      const okAfter = j.lastOkAt && new Date(j.lastOkAt) >= new Date(appliedAt.getTime() - 1000) && (!j.lastErrorAt || j.lastOkAt > j.lastErrorAt);
      return okAfter ? { ok: true, summary: 'Ish oxirgi marta xatosiz tugagan.' } : { ok: false, summary: `Ish hali xato bilan: ${short(j.lastError, 160)}` };
    },
  },
  run_backup: {
    risk: 'low',
    needsBackup: false,
    title: () => 'Zaxira nusxa olish va tiklash sinovi',
    plan: () => [
      'pg_dump/pg_restore borligini va boshqa zaxira ketmayotganini tekshirish (sinov)',
      'Zaxira nusxa olish va uni vaqtinchalik bazaga tiklab solishtirish (fonda)',
      'Tekshirish: yangi zaxira «tasdiqlangan» bo‘lganini ko‘rish',
    ],
    validate: async () => ({}),
    test: async () => {
      const b = await backupStatus();
      if (!b.tools.pgDump || !b.tools.pgRestore) return { ok: false, summary: 'Serverda pg_dump / pg_restore yo‘q — zaxira olib bo‘lmaydi.' };
      if (b.running) return { ok: false, summary: 'Hozir zaxira olinmoqda — tugashini kuting.' };
      return { ok: true, summary: 'Vositalar bor, zaxira olish mumkin.' };
    },
    apply: async (ownerId) => {
      await audit(db, ownerId, 'backup.manual', 'backup', null, { by: 'doctor' });
      void backupAndVerify('manual', ownerId).catch(() => undefined);
      return { ok: true, summary: 'Zaxira olish boshlandi (fonda). Bir necha daqiqadan so‘ng «Qayta tekshirish»ni bosing.' };
    },
    verify: async (_t, appliedAt) => {
      const b = await backupStatus();
      const last = b.lastBackup;
      if (b.running || !last || !last.finishedAt || new Date(last.finishedAt) < appliedAt) return { ok: false, pending: true, summary: 'Zaxira hali tugamadi.' };
      return last.status === 'ok' ? { ok: true, summary: 'Yangi zaxira olindi va tekshirildi.' } : { ok: false, summary: `Zaxira xato bilan tugadi: ${short(last.error, 160)}` };
    },
  },
  enable_tenant_rls: {
    risk: 'high',
    needsBackup: true,
    title: (t) => `Maktablar ajratilishini yoqish: ${(t.tables as string[]).join(', ')}`,
    plan: (t) => [
      `Jadvallar: ${(t.tables as string[]).join(', ')} — hozirgi himoyasini o‘qish`,
      'ALTER TABLE … ENABLE/FORCE ROW LEVEL SECURITY, maktab va platforma siyosatlarini tranzaksiyada sinash (bekor qilinadi)',
      'Yangi tasdiqlangan zaxira nusxa borligini talab qilish',
      'Egasining tasdig‘idan keyin bir tranzaksiyada qo‘llash',
      'Tekshirish: shu jadvallar himoyalanganini qayta o‘qish',
    ],
    validate: async (t) => {
      const tables = Array.isArray(t.tables) ? (t.tables as unknown[]).map(String).filter((x) => IDENT.test(x)) : [];
      const bad = new Set(unprotected(await tenantTables()).map((x) => x.table));
      const list = tables.filter((x) => bad.has(x));
      if (!list.length) throw conflict('Bu jadvallar allaqachon himoyalangan', 'nothing_to_fix');
      return { tables: list };
    },
    test: async (t) => {
      const statements = await rlsStatements(t.tables as string[]);
      try {
        await db.transaction(async (tx) => {
          for (const s of statements) await tx.execute(sql.raw(s));
          throw new DryRun({ ok: true, summary: `Sinov: ${statements.length} ta buyruq xatosiz bajarildi (tranzaksiya bekor qilindi).`, affected: statements.length, details: { statements } });
        });
      } catch (e) {
        if (e instanceof DryRun) return e.result;
        return { ok: false, summary: `Sinovda xato: ${short(e instanceof Error ? e.message : String(e), 200)}` };
      }
      return { ok: false, summary: 'Sinov natijasi olinmadi' };
    },
    apply: async (ownerId, t) => {
      const statements = await rlsStatements(t.tables as string[]);
      await db.transaction(async (tx) => {
        for (const s of statements) await tx.execute(sql.raw(s));
        await audit(tx, ownerId, 'platform.tenant_rls', 'table', null, { tables: t.tables, statements: statements.length });
      });
      return { ok: true, summary: `${statements.length} ta buyruq qo‘llandi.`, affected: statements.length };
    },
    verify: async (t) => {
      const bad = unprotected(await tenantTables()).filter((x) => (t.tables as string[]).includes(x.table));
      return bad.length ? { ok: false, summary: `Hali himoyasiz: ${bad.map((x) => x.table).join(', ')}` } : { ok: true, summary: 'Barcha ko‘rsatilgan jadvallar himoyalangan.' };
    },
  },
};

export const FIX_KINDS = Object.keys(CATALOG) as FixKind[];

/** A fix that matters (security, schema) needs a backup verified by a restore test within the last hour. */
async function freshBackup(): Promise<{ id: string } | null> {
  const [row] = await db
    .select({ id: backupRuns.id, finishedAt: backupRuns.finishedAt })
    .from(backupRuns)
    .where(and(eq(backupRuns.kind, 'backup'), eq(backupRuns.status, 'ok'), gte(backupRuns.finishedAt, new Date(Date.now() - HOUR))))
    .orderBy(desc(backupRuns.finishedAt))
    .limit(1);
  return row ? { id: row.id } : null;
}

const view = (f: typeof doctorFixes.$inferSelect) => ({ ...f, spec: { risk: CATALOG[f.kind as FixKind]?.risk ?? f.risk } });

/** Proposes a fix from the catalog and tests it at once (dry run). An open proposal for the same thing is reused. */
export async function proposeFix(ownerId: string, kind: FixKind, rawTarget: Record<string, unknown>, findingId?: string | null) {
  const spec = CATALOG[kind];
  if (!spec) throw badRequest('Bunday tuzatish yo‘q', 'unknown_fix');
  return asPlatform(async () => {
    const target = await spec.validate(rawTarget ?? {});
    const open = await db
      .select()
      .from(doctorFixes)
      .where(and(eq(doctorFixes.kind, kind), inArray(doctorFixes.status, ['proposed', 'tested', 'test_failed']), sql`${doctorFixes.target} = ${JSON.stringify(target)}::jsonb`))
      .orderBy(desc(doctorFixes.createdAt))
      .limit(1);
    let row = open[0];
    if (!row) {
      [row] = await db
        .insert(doctorFixes)
        .values({ kind, target, findingId: findingId ?? null, title: spec.title(target), plan: spec.plan(target), risk: spec.risk, needsBackup: spec.needsBackup, createdBy: ownerId })
        .returning();
      await audit(db, ownerId, 'platform.fix_proposed', 'doctor_fix', row!.id, { kind, number: row!.number });
    }
    // The test (a dry run, or a read-only check of what would change).
    let test: FixResult;
    try {
      test = await spec.test(target);
    } catch (e) {
      test = { ok: false, summary: `Sinovda xato: ${short(e instanceof Error ? e.message : String(e), 200)}` };
    }
    const [tested] = await db
      .update(doctorFixes)
      .set({ status: test.ok ? 'tested' : 'test_failed', testResult: test, testedAt: new Date() })
      .where(eq(doctorFixes.id, row!.id))
      .returning();
    await audit(db, ownerId, 'platform.fix_tested', 'doctor_fix', row!.id, { kind, ok: test.ok });
    return view(tested!);
  });
}

/**
 * The owner's approval: applies a tested fix (a fix that matters first needs a fresh verified backup), then
 * checks again. `sessionIds`: sessions the route must close in the live hub now.
 */
export async function applyFix(ownerId: string, fixId: string) {
  return asPlatform(async () => {
    const row = await db.query.doctorFixes.findFirst({ where: eq(doctorFixes.id, fixId) });
    if (!row) throw notFound('Tuzatish topilmadi');
    if (row.status !== 'tested')
      throw conflict(row.status === 'test_failed' ? 'Sinovdan o‘tmagan tuzatishni qo‘llab bo‘lmaydi — avval qayta sinang' : `Tuzatish «${row.status}» holatida`, 'not_tested');
    const spec = CATALOG[row.kind as FixKind];
    if (!spec) throw badRequest('Bunday tuzatish yo‘q', 'unknown_fix');
    let backupRunId: string | null = null;
    if (spec.needsBackup) {
      const fresh = await freshBackup();
      if (!fresh) throw new AppError(409, 'backup_required', 'Bu tuzatishdan oldin so‘nggi bir soat ichida olingan va tekshirilgan zaxira nusxa kerak. Avval «Zaxira nusxa olish»ni bajaring.');
      backupRunId = fresh.id;
    }
    // Claimed: a second press finds it «applied».
    const claimed = await db
      .update(doctorFixes)
      .set({ status: 'applied', approvedBy: ownerId, approvedAt: new Date(), backupRunId })
      .where(and(eq(doctorFixes.id, fixId), eq(doctorFixes.status, 'tested')))
      .returning({ id: doctorFixes.id });
    if (!claimed.length) throw conflict('Tuzatish allaqachon qo‘llanmoqda', 'already_applied');
    let applied: FixResult & { sessionIds?: string[] };
    try {
      applied = await spec.apply(ownerId, row.target);
    } catch (e) {
      applied = { ok: false, summary: `Qo‘llashda xato: ${short(e instanceof Error ? e.message : String(e), 200)}` };
    }
    const appliedAt = new Date();
    const { sessionIds = [], ...applyResult } = applied;
    await db
      .update(doctorFixes)
      .set({ applyResult, appliedAt, status: applied.ok ? 'applied' : 'failed' })
      .where(eq(doctorFixes.id, fixId));
    await audit(db, ownerId, applied.ok ? 'platform.fix_applied' : 'platform.fix_failed', 'doctor_fix', fixId, { kind: row.kind, number: row.number });
    const result = applied.ok ? await verifyFix(ownerId, fixId) : view((await db.query.doctorFixes.findFirst({ where: eq(doctorFixes.id, fixId) }))!);
    return { fix: result, sessionIds };
  });
}

/** Checks an applied fix again (a backup that ran in the background is verified this way later). */
export async function verifyFix(ownerId: string, fixId: string) {
  return asPlatform(async () => {
    const row = await db.query.doctorFixes.findFirst({ where: eq(doctorFixes.id, fixId) });
    if (!row) throw notFound('Tuzatish topilmadi');
    if (!['applied', 'verified', 'failed'].includes(row.status) || !row.appliedAt) throw conflict('Avval tuzatish qo‘llanishi kerak', 'not_applied');
    const spec = CATALOG[row.kind as FixKind];
    let v: FixResult & { pending?: boolean };
    try {
      v = await spec.verify(row.target, row.appliedAt);
    } catch (e) {
      v = { ok: false, summary: `Tekshiruvda xato: ${short(e instanceof Error ? e.message : String(e), 200)}` };
    }
    const status = v.ok ? 'verified' : v.pending ? 'applied' : 'failed';
    const [updated] = await db
      .update(doctorFixes)
      .set({ verifyResult: v, verifiedAt: v.ok ? new Date() : null, status })
      .where(eq(doctorFixes.id, fixId))
      .returning();
    if (!v.pending) await audit(db, ownerId, v.ok ? 'platform.fix_verified' : 'platform.fix_failed', 'doctor_fix', fixId, { kind: row.kind, number: row.number });
    return view(updated!);
  });
}

export async function retestFix(ownerId: string, fixId: string) {
  const row = await asPlatform(() => db.query.doctorFixes.findFirst({ where: eq(doctorFixes.id, fixId) }));
  if (!row) throw notFound('Tuzatish topilmadi');
  if (!['proposed', 'tested', 'test_failed'].includes(row.status)) throw conflict('Bu tuzatish allaqachon qo‘llangan yoki rad etilgan', 'closed');
  return proposeFix(ownerId, row.kind as FixKind, row.target, row.findingId);
}

export async function rejectFix(ownerId: string, fixId: string) {
  return asPlatform(async () => {
    const [row] = await db
      .update(doctorFixes)
      .set({ status: 'rejected', rejectedAt: new Date() })
      .where(and(eq(doctorFixes.id, fixId), inArray(doctorFixes.status, ['proposed', 'tested', 'test_failed'])))
      .returning();
    if (!row) throw conflict('Bu tuzatishni rad etib bo‘lmaydi', 'closed');
    await audit(db, ownerId, 'platform.fix_rejected', 'doctor_fix', fixId, { kind: row.kind, number: row.number });
    return view(row);
  });
}

export async function listFixes(limit = 30) {
  const rows = await asPlatform(() => db.select().from(doctorFixes).orderBy(desc(doctorFixes.createdAt)).limit(limit));
  return rows.map(view);
}

/** The error history: errors of the last 30 days, open and resolved. */
export async function errorHistory(limit = 60) {
  return asPlatform(() =>
    db
      .select()
      .from(errorEvents)
      .where(gte(errorEvents.lastAt, new Date(Date.now() - 30 * DAY)))
      .orderBy(desc(errorEvents.lastAt))
      .limit(limit),
  );
}

// ------------------------------------------------------------------------------------------- words

/** What the AI may see: statuses, numbers, routes, error texts (scrubbed) — no logins, names, addresses, ids. */
function forAi(d: Diagnosis) {
  return {
    vaqt: d.at,
    salomatlik: { ball: d.score, baho: d.grade },
    hisoblagichlar: d.counters,
    sohalar: d.areas.map((a) => ({ soha: a.label, holat: a.status })),
    tekshiruvlar: d.checks
      .filter((c) => c.status !== 'ok')
      .map((c) => ({
        soha: AREA_UZ[c.area],
        holat: c.status,
        sarlavha: scrub(c.title.replace(/«[^»]*»/g, '«hisob»')),
        izoh: scrub(c.detail),
        sabab: c.cause ? scrub(c.cause) : undefined,
        qadamlar: c.steps,
        tuzatish_bor: Boolean(c.fix),
      })),
    maktablar: d.schools.slice(0, 15).map((s) => ({ maktab: s.name, muammolar: s.problems.map((p) => p.text) })),
    hozir_onlayn: d.online,
  };
}

const DOCTOR_SYSTEM = `${SYSTEM}\nSiz «AI System Doctor» rejimidasiz: platformaning texnik holatini tahlil qilasiz. Har javobda aniq sabab va bajariladigan qadamlarni yozing. Tuzatishlarni faqat egasi tasdiqlaydi — o‘zingiz hech narsani o‘zgartirmaysiz.`;

/** The rules' own answer to the owner's standard questions (when no free AI is connected). */
function rulesAnswer(question: string, d: Diagnosis): string {
  const q = question.toLowerCase();
  const bad = d.checks.filter((c) => c.status === 'danger' || c.status === 'warning');
  const lines = (list: Check[]) => (list.length ? list.map((c) => `- ${c.title}${c.detail ? ` — ${c.detail}` : ''}`).join('\n') : '- Muammo topilmadi.');
  if (/maktab/.test(q))
    return d.schools.length
      ? `Muammosi bor maktablar:\n${d.schools.map((s) => `- ${s.name} (${s.code}): ${s.problems.map((p) => p.text).join('; ')}`).join('\n')}`
      : 'Hamma maktablar joyida: muammo topilmadi.';
  if (/sekin|tez|slow/.test(q)) return `Tezlik bo‘yicha:\n${lines(d.checks.filter((c) => ['api-slow', 'api-latency', 'slow-pages', 'db-latency', 'db-long', 'db-connections'].includes(c.id)))}`;
  if (/api|ishlamay|tugma/.test(q)) return `API va funksiyalar:\n${lines(d.checks.filter((c) => c.area === 'api' || c.id === 'frontend-errors'))}`;
  if (/reja|tuzat|plan/.test(q))
    return bad.length
      ? `Tuzatish rejasi (muhimi birinchi):\n${bad.map((c, i) => `${i + 1}. ${c.title}\n${(c.steps ?? []).map((s) => `   - ${s}`).join('\n')}${c.fix ? `\n   - Tayyor tuzatish: «${c.fix.label}» (sinovdan keyin tasdiqlaysiz)` : ''}`).join('\n')}`
      : 'Hozir tuzatadigan muammo yo‘q.';
  if (/24|bugun|kecha|so‘nggi|songgi/.test(q))
    return `So‘nggi 24 soat: yangi xato turlari — ${d.counters.newErrors24h}, ochiq xatolar — ${d.counters.openErrors}.\n${lines(d.checks.filter((c) => ['server-errors', 'frontend-errors', 'api-failing', 'auth-ratio'].includes(c.id) || c.id.startsWith('attack-') || c.id.startsWith('job-')))}`;
  if (/xato|error/.test(q)) return `Xatolar:\n${lines(d.checks.filter((c) => ['server', 'frontend', 'api'].includes(c.area) && c.status !== 'ok'))}`;
  return `Platforma salomatligi: ${d.score}/100 (${d.grade}).\n${lines(bad.slice(0, 6))}`;
}

/** The owner's question, answered from the diagnostics — by a free AI, or by the rules (and it says which). */
export async function doctorAsk(ownerId: string, runtime: DoctorRuntime, question: string, history: AiChatMessage[] = []) {
  const q = question.trim().slice(0, 1000);
  if (q.length < 2) throw badRequest('Savolni yozing');
  const d = await diagnose(runtime);
  if (await getFreeAiProvider()) {
    try {
      const turns = history.slice(-6).map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
      const answer = await freeAiText(
        `${DOCTOR_SYSTEM}\nPlatforma diagnostikasi hozir (JSON): ${JSON.stringify(forAi(d))}\nSavolga shu ma’lumotlar asosida 2–10 jumlada javob bering.`,
        [...turns, { role: 'user', content: q }],
        800,
        ownerId,
      );
      return { answer, via: 'ai' as const, at: d.at };
    } catch (err) {
      return { answer: rulesAnswer(q, d), via: 'rules' as const, at: d.at, aiError: err instanceof AppError ? err.message : 'AI javob bermadi' };
    }
  }
  return { answer: rulesAnswer(q, d), via: 'rules' as const, at: d.at };
}

/** One problem explained in plain words with a fix plan (a free AI), or the rules' cause and steps. */
export async function explainCheck(ownerId: string, runtime: DoctorRuntime, checkId: string) {
  const d = await diagnose(runtime);
  const c = d.checks.find((x) => x.id === checkId);
  if (!c) throw notFound('Bu muammo hozir yo‘q (hal bo‘lgan bo‘lishi mumkin)');
  const rules = [c.cause ? `Sabab: ${c.cause}` : null, c.steps?.length ? `Qadamlar:\n${c.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}` : null].filter(Boolean).join('\n\n') || c.detail;
  if (!(await getFreeAiProvider())) return { text: rules, via: 'rules' as const };
  try {
    const item = forAi({ ...d, checks: [c] }).tekshiruvlar[0];
    const text = await freeAiText(
      DOCTOR_SYSTEM,
      [
        {
          role: 'user',
          content: `Muammo (JSON): ${JSON.stringify(item)}\nUni oddiy so‘zlar bilan tushuntiring: 1) nima bo‘lyapti; 2) ehtimoliy sabab; 3) tuzatish rejasi — aniq qadamlar; 4) qanday tekshirish. 80–200 so‘z.`,
        },
      ],
      700,
      ownerId,
    );
    return { text, via: 'ai' as const };
  } catch (err) {
    return { text: rules, via: 'rules' as const, aiError: err instanceof AppError ? err.message : 'AI javob bermadi' };
  }
}
