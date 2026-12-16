/**
 * AI providers as the administrator sees them: the order chosen in the admin panel (stored in
 * ai_settings — keys never), the real state of each provider from actual answers and connection
 * checks (ai_provider_status), and the usage log (ai_requests: provider, outcome, tokens, time —
 * never question or answer text). Installs itself as the router's source of order and log.
 */
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { aiDefaultOrder, aiEnvListed, aiKey, aiKeySource, env } from '../config.js';
import { db } from '../db/index.js';
import { asPlatform, currentTenant } from '../db/tenant.js';
import { aiProviderStatus, aiRequests, aiSettings, type AiProviderSetting, users } from '../db/schema.js';
import { AiProviderError, type AiFailureKind, adminMessage, hintFor, isDailyFreeLimit } from '../ai/errors.js';
import { type AiAttempt, type AiChainEntry, defaultModel, providerFor, setAiRouterHooks } from '../ai/provider.js';
import { AI_KEY_PAGE, AI_KEY_VAR, AI_PROVIDER_LABEL, AI_PROVIDERS, AI_TERMS_NOTICE, type AiProviderName, maskSecret } from '../lib/env-files.js';
import { badRequest } from '../lib/errors.js';
import { audit } from './audit.js';
import { createNotifications, dispatchNotifications } from './notifications.js';

// ---------------------------------------------------------------- settings

const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{1,99}$/;

/** Providers with no free tier: every answer is billed to the key's account. */
export const isPaidProvider = (name: AiProviderName): boolean => AI_KEY_PAGE[name].free === null;

/**
 * Before the administrator saves a choice: the free providers, and a paid one only by the administration's own
 * act — its key written into the server's .env, or its name in AI_PROVIDER / AI_FALLBACK. A paid key entered in
 * the panel is used only after the panel's «yes» (saveAiSettings). A paid service is never switched on by itself.
 */
function defaultSettings(): AiProviderSetting[] {
  const listed = aiEnvListed();
  return aiDefaultOrder().map((name) => ({
    name,
    enabled: !isPaidProvider(name) || listed.includes(name) || aiKeySource(name) === 'env',
    model: null,
    priceIn: null,
    priceOut: null,
  }));
}

const price = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1000 ? Math.round(v * 1000) / 1000 : null);

/** Completes a stored list: every provider exactly once, known names only. */
function normalize(list: AiProviderSetting[] | null | undefined): AiProviderSetting[] {
  const out: AiProviderSetting[] = [];
  for (const item of list ?? []) {
    if (AI_PROVIDERS.includes(item?.name) && !out.some((o) => o.name === item.name)) {
      out.push({
        name: item.name,
        enabled: item.enabled !== false,
        model: typeof item.model === 'string' && MODEL_RE.test(item.model) ? item.model : null,
        priceIn: price(item.priceIn),
        priceOut: price(item.priceOut),
      });
    }
  }
  for (const d of defaultSettings()) if (!out.some((o) => o.name === d.name)) out.push(d);
  return out;
}

let cache: { at: number; value: AiProviderSetting[] } | null = null;
/** Tests: forget the cached settings (the database was reset). */
export const clearAiSettingsCache = () => {
  cache = null;
};

export async function getAiSettings(): Promise<AiProviderSetting[]> {
  if (cache && Date.now() - cache.at < 10_000) return cache.value;
  const row = await db.query.aiSettings.findFirst({ where: eq(aiSettings.id, 1) });
  const value = normalize(row?.providers ?? null);
  cache = { at: Date.now(), value };
  return value;
}

export async function saveAiSettings(adminId: string, input: AiProviderSetting[], paidConfirmed = false): Promise<AiProviderSetting[]> {
  for (const item of input) {
    if (!AI_PROVIDERS.includes(item.name)) throw badRequest(`Noma’lum provayder: ${item.name}`);
    if (item.model !== null && item.model !== undefined && item.model !== '' && !MODEL_RE.test(item.model)) throw badRequest(`Model nomi noto‘g‘ri: ${item.model}`);
  }
  const providers = normalize(input.map((i) => ({ ...i, model: i.model?.trim() ? i.model.trim() : null })));
  // A paid service is switched on only with the administrator's explicit «yes» (the panel asks first).
  const before = await getAiSettings();
  const newlyPaid = providers.filter((p) => p.enabled && isPaidProvider(p.name) && !before.find((b) => b.name === p.name)?.enabled);
  if (newlyPaid.length && !paidConfirmed) {
    throw badRequest(
      `${newlyPaid.map((p) => AI_PROVIDER_LABEL[p.name]).join(', ')} — pullik xizmat: har javob uchun hisobingizdan pul yechiladi. Yoqish uchun buni tasdiqlang.`,
      'paid_confirm_required',
    );
  }
  await db.transaction(async (tx) => {
    await tx
      .insert(aiSettings)
      .values({ id: 1, providers, updatedBy: adminId, updatedAt: new Date() })
      .onConflictDoUpdate({ target: aiSettings.id, set: { providers, updatedBy: adminId, updatedAt: new Date() } });
    await audit(tx, adminId, 'ai.settings', 'ai_settings', '1', {
      order: providers.map((p) => `${p.name}${p.enabled ? '' : ' (o‘chiq)'}${p.model ? ` ${p.model}` : ''}`),
      ...(newlyPaid.length ? { paidApproved: newlyPaid.map((p) => p.name) } : {}),
    });
  });
  cache = null;
  return providers;
}

/** Providers that will be asked, in order: enabled in the panel and with a key on the server. */
export async function aiChain(): Promise<AiChainEntry[]> {
  const settings = await getAiSettings();
  return settings.filter((s) => s.enabled && aiKey(s.name)).map((s) => ({ name: s.name, model: s.model ?? defaultModel(s.name) }));
}

// ---------------------------------------------------------------- log and status

export async function recordAiAttempt(a: AiAttempt): Promise<void> {
  const now = new Date();
  const kind = a.error?.kind ?? null;
  const detail = a.error ? (a.error.detail ?? a.error.message).slice(0, 400) : null;
  // The request log is a school's (its usage, limits and costs): the platform owner's own calls — connection checks
  // and the AI Doctor in platform mode — have no school and are not logged there; the provider's state below
  // (shared by every school) is updated in either case. (Before: such an insert failed and the state was lost.)
  if (currentTenant().schoolId) await logAiRequest(a, kind, detail);
  const set = a.ok ? { model: a.model, lastOkAt: now, updatedAt: now } : { model: a.model, lastErrorAt: now, lastErrorKind: kind, lastErrorDetail: detail, updatedAt: now };
  await db
    .insert(aiProviderStatus)
    .values({ provider: a.provider, ...set })
    .onConflictDoUpdate({ target: aiProviderStatus.provider, set });
  if ((kind === 'quota' || isDailyFreeLimit(kind, detail)) && a.meta.channel !== 'check') {
    void tellQuota(a.provider as AiProviderName, now).catch((e) => console.warn('[ai] limit xabari yuborilmadi:', e instanceof Error ? e.message.slice(0, 120) : 'xato'));
  }
}

async function logAiRequest(a: AiAttempt, kind: string | null, detail: string | null): Promise<void> {
  await db.insert(aiRequests).values({
    userId: a.meta.userId ?? null,
    channel: a.meta.channel,
    provider: a.provider,
    model: a.model,
    ok: a.ok,
    errorKind: kind,
    errorDetail: detail,
    inputTokens: a.inputTokens ?? null,
    outputTokens: a.outputTokens ?? null,
    latencyMs: a.latencyMs,
    fallback: a.fallback,
  });
}

/**
 * A provider's limit ran out (a free tier's day, or a paid account's money): the platform's owner (SUPER_ADMIN —
 * the only one who manages AI providers) is told once a day per provider — which providers answer now, or that
 * none does — with the way to add another one.
 */
async function tellQuota(provider: AiProviderName, now = new Date()): Promise<void> {
  const day = now.toISOString().slice(0, 10);
  const others = (await aiChain()).filter((c) => c.name !== provider).map((c) => AI_PROVIDER_LABEL[c.name]);
  const label = AI_PROVIDER_LABEL[provider];
  const ids = await asPlatform(async () => {
    const admins = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'super_admin'), eq(users.isActive, true)))
      .limit(20);
    if (!admins.length) return [];
    return db.transaction((tx) =>
      createNotifications(
        tx,
        admins.map((a) => ({
          userId: a.id,
          kind: 'ai.quota',
          title: `AI: ${label} limiti tugadi`,
          body: others.length
            ? `Savollarga endi ${others.join(', ')} javob beryapti. ${label} limiti odatda keyingi kunda tiklanadi. Yana bir bepul provayder qo‘shish — «AI provayderlari».`
            : `Ishlaydigan boshqa provayder yo‘q — AI hozir javob bera olmaydi. «AI provayderlari»da boshqa bepul provayder (Groq yoki Gemini) kalitini kiriting.`,
          dedupeKey: `ai-quota:${provider}:${day}:${a.id}`,
          link: '/app/ai-providers',
        })),
      ),
    );
  });
  dispatchNotifications(ids);
}

export type AiHealthState = 'ok' | 'degraded' | 'off' | 'not_configured' | 'unknown';

/** The latest real result of one provider — an answer or a connection check; null if it was never asked. */
function latestResult(st: typeof aiProviderStatus.$inferSelect | undefined): boolean | null {
  if (!st) return null;
  const events: [number, boolean][] = [];
  if (st.lastOkAt) events.push([st.lastOkAt.getTime(), true]);
  if (st.lastErrorAt) events.push([st.lastErrorAt.getTime(), false]);
  if (st.lastCheckAt && st.lastCheckOk !== null) events.push([st.lastCheckAt.getTime(), st.lastCheckOk]);
  events.sort((a, b) => b[0] - a[0]);
  return events[0]?.[1] ?? null;
}

/**
 * Coarse AI state for /health, from real results only (never from a key merely being present):
 * "ok" when a provider of the chain answered — or passed its connection check — most recently,
 * "degraded" when every provider's latest result was an error, "unknown" while some were never asked.
 */
export async function aiHealth(): Promise<AiHealthState> {
  if (env.AI_ENABLED === 'off') return 'off';
  const chain = await aiChain();
  if (!chain.length) return 'not_configured';
  const rows = await db.select().from(aiProviderStatus);
  const results = chain.map((c) => latestResult(rows.find((r) => r.provider === c.name)));
  return results.includes(true) ? 'ok' : results.includes(null) ? 'unknown' : 'degraded';
}

/** Router hooks: order from the admin panel, every attempt logged. Called once by the API server. */
export function installAiMonitor(): void {
  setAiRouterHooks({ chain: aiChain, record: recordAiAttempt });
}

// ---------------------------------------------------------------- real connection check

export type AiCheckResult = {
  provider: AiProviderName;
  label: string;
  configured: boolean;
  model: string;
  ok: boolean;
  latencyMs: number | null;
  /** Short sample of the answer (proof that a real reply came back). */
  reply: string | null;
  kind: AiFailureKind | null;
  /** What happened, in Uzbek (for the administrator). */
  message: string;
  detail: string | null;
};

/**
 * Asks the provider one tiny question through exactly the code path real answers use. Costs a few
 * tokens. The outcome is stored as the provider's "last check" and in the usage log.
 */
export async function checkAiProvider(name: AiProviderName, userId: string | null = null): Promise<AiCheckResult> {
  const settings = await getAiSettings();
  const model = settings.find((s) => s.name === name)?.model ?? defaultModel(name);
  const base = { provider: name, label: AI_PROVIDER_LABEL[name], model };
  const provider = providerFor(name, model);
  if (!provider) {
    return {
      ...base,
      configured: false,
      ok: false,
      latencyMs: null,
      reply: null,
      kind: 'auth',
      message: `Kalit kiritilmagan: ./kalit.sh bilan kiriting (yoki serverdagi .env ga ${keyVar(name)}=… yozing) va saytni qayta ishga tushiring. Kalit: ${AI_KEY_PAGE[name].url}`,
      detail: null,
    };
  }
  const started = Date.now();
  let reply = '';
  let usage: { inputTokens: number | null; outputTokens: number | null } = { inputTokens: null, outputTokens: null };
  // Gemini may hand the question to its spare free model when this one's free limit is used up.
  let answeredBy = model;
  try {
    for await (const ev of provider.stream({
      system: 'Bu ulanish tekshiruvi. Juda qisqa javob bering.',
      messages: [{ role: 'user', content: 'Salom! Bir so‘z bilan javob bering: ishlayapsizmi?' }],
      maxTokens: 64,
      signal: AbortSignal.timeout(45_000),
    })) {
      if (ev.type === 'text') reply += ev.text;
      else {
        usage = { inputTokens: ev.inputTokens, outputTokens: ev.outputTokens };
        answeredBy = ev.model ?? model;
      }
    }
    const latencyMs = Date.now() - started;
    const spare = answeredBy !== model;
    await saveCheck(name, model, true, latencyMs, `javob${spare ? ` (${answeredBy})` : ''}: ${reply.trim().slice(0, 80)}`);
    await recordAiAttempt({ provider: name, model: answeredBy, meta: { userId, channel: 'check' }, ok: true, ...usage, latencyMs, fallback: false }).catch(() => undefined);
    const secs = (latencyMs / 1000).toFixed(1);
    return {
      ...base,
      configured: true,
      ok: true,
      latencyMs,
      reply: reply.trim().slice(0, 200),
      kind: null,
      message: spare
        ? `Ulandi — javob zaxira bepul modeldan keldi (${answeredBy}, ${secs} s): ${model} hozircha javob bermadi (bepul limiti tugagan yoki model band)`
        : `Ulandi — haqiqiy javob keldi (${secs} s)`,
      detail: null,
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const e = err instanceof AiProviderError ? err : AiProviderError.of('unknown', undefined, err instanceof Error ? err.message : String(err));
    await saveCheck(name, model, false, latencyMs, `${e.kind}: ${e.detail ?? e.message}`);
    await recordAiAttempt({ provider: name, model, meta: { userId, channel: 'check' }, ok: false, error: e, latencyMs, fallback: false }).catch(() => undefined);
    return { ...base, configured: true, ok: false, latencyMs, reply: null, kind: e.kind, message: adminMessage(e), detail: e.detail ?? null };
  }
}

async function saveCheck(provider: AiProviderName, model: string, ok: boolean, latencyMs: number, detail: string) {
  const now = new Date();
  const set = { model, lastCheckAt: now, lastCheckOk: ok, lastCheckLatencyMs: latencyMs, lastCheckDetail: detail.slice(0, 400), updatedAt: now };
  await db
    .insert(aiProviderStatus)
    .values({ provider, ...set })
    .onConflictDoUpdate({ target: aiProviderStatus.provider, set });
}

const keyVar = (name: AiProviderName) => AI_KEY_VAR[name];

/** On server start: checks every configured provider in the background and prints the result. */
export async function startupAiCheck(log: (line: string) => void = console.log): Promise<void> {
  if (env.AI_STARTUP_CHECK === 'off' || env.AI_ENABLED === 'off' || env.NODE_ENV === 'test') return;
  const configured = AI_PROVIDERS.filter((p) => aiKey(p));
  if (configured.length === 0) {
    log('[ai] AI kaliti yo‘q — «Ziyo» o‘chiq. Bepul kalit: Gemini (aistudio.google.com/apikey) yoki Groq (console.groq.com/keys) — kiritish: ./kalit.sh');
    return;
  }
  const results = await Promise.all(configured.map((p) => checkAiProvider(p).catch(() => null)));
  for (const r of results) {
    if (!r) continue;
    log(r.ok ? `[ai] ${r.label}: ulandi ✓ (${r.model}, ${((r.latencyMs ?? 0) / 1000).toFixed(1)} s)` : `[ai] ${r.label}: ishlamadi ✗ (${r.model}) — ${r.message}${r.detail ? ` [${r.detail}]` : ''}`);
  }
  const chain = await aiChain();
  if (chain.length) log(`[ai] tartib: ${chain.map((c, i) => `${i === 0 ? 'asosiy' : 'zaxira'} ${AI_PROVIDER_LABEL[c.name]}`).join(' → ')}`);
}

// ---------------------------------------------------------------- admin overview

type Totals = { requests: number; errors: number; inputTokens: number; outputTokens: number; fallbacks: number };

async function totalsSince(since: Date): Promise<Map<string, Totals>> {
  const rows = await db
    .select({
      provider: aiRequests.provider,
      requests: sql<number>`count(*)::int`,
      errors: sql<number>`count(*) filter (where not ${aiRequests.ok})::int`,
      inputTokens: sql<number>`coalesce(sum(${aiRequests.inputTokens}), 0)::int`,
      outputTokens: sql<number>`coalesce(sum(${aiRequests.outputTokens}), 0)::int`,
      fallbacks: sql<number>`count(*) filter (where ${aiRequests.fallback} and ${aiRequests.ok})::int`,
    })
    .from(aiRequests)
    .where(and(gte(aiRequests.createdAt, since), sql`${aiRequests.channel} <> 'check'`))
    .groupBy(aiRequests.provider);
  return new Map(rows.map((r) => [r.provider, r]));
}

export async function aiOverview() {
  const [settings, statusRows, today, week, recentErrors] = await Promise.all([
    getAiSettings(),
    db.select().from(aiProviderStatus),
    totalsSince(new Date(Date.now() - 86_400_000)),
    totalsSince(new Date(Date.now() - 7 * 86_400_000)),
    db
      .select({ at: aiRequests.createdAt, provider: aiRequests.provider, model: aiRequests.model, channel: aiRequests.channel, kind: aiRequests.errorKind, detail: aiRequests.errorDetail })
      .from(aiRequests)
      .where(eq(aiRequests.ok, false))
      .orderBy(desc(aiRequests.createdAt))
      .limit(15),
  ]);
  const empty: Totals = { requests: 0, errors: 0, inputTokens: 0, outputTokens: 0, fallbacks: 0 };
  const chain = await aiChain();
  return {
    enabled: env.AI_ENABLED !== 'off',
    dailyLimit: env.AI_DAILY_LIMIT,
    providers: settings.map((s, index) => {
      const st = statusRows.find((r) => r.provider === s.name);
      const key = aiKey(s.name);
      return {
        name: s.name,
        label: AI_PROVIDER_LABEL[s.name],
        /** Where the key is made, and what is free there (null: no free tier). */
        keyPage: AI_KEY_PAGE[s.name].url,
        freeTier: AI_KEY_PAGE[s.name].free,
        /** The provider's own rule the school should know before using it (null: none recorded). */
        terms: AI_TERMS_NOTICE[s.name],
        position: index,
        enabled: s.enabled,
        configured: Boolean(key),
        /** «panel» (encrypted in the database) or «env» (the server's .env) — never the key. */
        keySource: aiKeySource(s.name),
        paid: isPaidProvider(s.name),
        priceIn: s.priceIn ?? null,
        priceOut: s.priceOut ?? null,
        keyVar: keyVar(s.name),
        /** Recognisable but useless: "sk-ant-…ab12". */
        keyMasked: key ? maskSecret(key) : null,
        model: s.model ?? defaultModel(s.name),
        modelOverridden: Boolean(s.model),
        defaultModel: defaultModel(s.name),
        role: chain[0]?.name === s.name ? 'primary' : chain.some((c) => c.name === s.name) ? 'fallback' : 'off',
        status: st
          ? {
              lastOkAt: st.lastOkAt,
              lastErrorAt: st.lastErrorAt,
              lastErrorKind: st.lastErrorKind,
              lastErrorHint: st.lastErrorKind ? (hintFor(st.lastErrorKind as AiFailureKind, st.lastErrorDetail) ?? null) : null,
              lastErrorDetail: st.lastErrorDetail,
              lastCheckAt: st.lastCheckAt,
              lastCheckOk: st.lastCheckOk,
              lastCheckLatencyMs: st.lastCheckLatencyMs,
              lastCheckDetail: st.lastCheckDetail,
            }
          : null,
        today: today.get(s.name) ?? empty,
        week: week.get(s.name) ?? empty,
      };
    }),
    recentErrors: recentErrors.map((e) => ({ ...e, hint: e.kind ? (hintFor(e.kind as AiFailureKind, e.detail) ?? null) : null })),
  };
}

/** Usage log retention: 180 days. */
export async function pruneAiRequests(): Promise<number> {
  const res = await db
    .delete(aiRequests)
    .where(lt(aiRequests.createdAt, new Date(Date.now() - 180 * 86_400_000)))
    .returning({ id: aiRequests.id });
  return res.length;
}
