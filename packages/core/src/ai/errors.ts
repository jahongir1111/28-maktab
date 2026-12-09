/**
 * AI provider failures: a safe message for users plus a finer cause for the admin panel and the
 * `npm run tekshir` check. Pure module (no settings, no database), shared by every provider.
 */
import { AI_DEFAULT_MODEL, GEMINI_FREE_SPARE_MODEL, redactSecrets } from '../lib/env-files.js';

/** What users see (kept stable: the website and the app react to these codes). */
export type AiErrorCode = 'unavailable' | 'rate_limited' | 'misconfigured' | 'bad_request' | 'failed';

/** The cause, for administrators and monitoring. */
export type AiFailureKind = 'auth' | 'quota' | 'rate_limit' | 'model' | 'network' | 'timeout' | 'server' | 'bad_request' | 'blocked' | 'empty' | 'unknown';

const USER_MESSAGE: Record<AiFailureKind, [AiErrorCode, string]> = {
  auth: ['misconfigured', 'AI xizmati sozlamasida muammo bor. Maktab ma’muriyatiga xabar bering.'],
  quota: ['misconfigured', 'AI xizmatining limiti tugadi. Ma’muriyatga xabar berildi — birozdan so‘ng yoki ertaga qayta urinib ko‘ring.'],
  model: ['misconfigured', 'AI xizmati sozlamasida muammo bor. Maktab ma’muriyatiga xabar bering.'],
  rate_limit: ['rate_limited', 'AI xizmati hozir band. Bir daqiqadan so‘ng qayta urinib ko‘ring.'],
  network: ['unavailable', 'AI xizmati vaqtincha ishlamayapti. Birozdan so‘ng qayta urinib ko‘ring.'],
  timeout: ['unavailable', 'AI xizmati vaqtincha ishlamayapti. Birozdan so‘ng qayta urinib ko‘ring.'],
  server: ['unavailable', 'AI xizmati vaqtincha ishlamayapti. Birozdan so‘ng qayta urinib ko‘ring.'],
  bad_request: ['bad_request', 'Bu so‘rovni qayta ishlab bo‘lmadi. Savolni qisqartirib qayta yuboring.'],
  blocked: ['bad_request', 'Bu savolga javob berib bo‘lmaydi. Savolni boshqacha yozib ko‘ring.'],
  empty: ['failed', 'Javob bo‘sh qaytdi. Savolni boshqacha yozib ko‘ring.'],
  unknown: ['failed', 'Javob olishda xatolik yuz berdi. Qayta urinib ko‘ring.'],
};

/** For administrators: what the cause means and what to do. */
export const ADMIN_HINT: Record<AiFailureKind, string> = {
  auth: 'API kaliti noto‘g‘ri yoki bekor qilingan — provayder sahifasida yangi kalit yarating va serverdagi .env ga yozing',
  quota: 'Hisobda mablag‘ yoki oylik limit tugagan — provayder sahifasida to‘lov va limitlarni tekshiring',
  model: 'Model topilmadi yoki bu kalitga ruxsat berilmagan — model nomini tekshiring (AI sozlamalari yoki .env)',
  rate_limit: 'So‘rovlar limiti oshdi — biroz kuting yoki provayderda limitni oshiring',
  network: 'Provayder serveriga ulanib bo‘lmadi — internet, VPN yoki proksini tekshiring',
  timeout: 'Javob kutish vaqti tugadi — internet sekin yoki provayder band',
  server: 'Provayder serverida vaqtinchalik nosozlik (5xx) — keyinroq qayta urinib ko‘ring',
  bad_request: 'Provayder so‘rovni rad etdi (400) — tafsilotlarga qarang',
  blocked: 'Provayderning xavfsizlik filtri javobni to‘xtatdi',
  empty: 'Provayder bo‘sh javob qaytardi',
  unknown: 'Noma’lum xato — tafsilotlarga qarang',
};

/** A request limit, as far as the provider told it: free tier or not, per minute or per day, when it resets. */
export type AiLimit = { freeTier: boolean; scope: 'minute' | 'day' | null; retryAfterSec: number | null };

export class AiProviderError extends Error {
  readonly code: AiErrorCode;
  /** For rate limits: free tier, per minute / per day, seconds until it resets (when the provider says). */
  limit?: AiLimit;
  /** The model has no free tier («limit: 0» on a free key): another, free model may answer. */
  noFreeTier?: boolean;
  constructor(
    code: AiErrorCode,
    message: string,
    public readonly status?: number,
    public readonly kind: AiFailureKind = 'unknown',
    /** Provider's own words, for administrators only (never contains the key). */
    public readonly detail?: string,
  ) {
    super(message);
    this.code = code;
    this.name = 'AiProviderError';
  }

  static of(kind: AiFailureKind, status?: number, detail?: string): AiProviderError {
    const [code, message] = USER_MESSAGE[kind];
    return new AiProviderError(code, message, status, kind, detail === undefined ? undefined : redactSecrets(detail).slice(0, 400));
  }

  /** A rate limit with what the provider said about it: the message tells people when to try again. */
  static rateLimit(status: number | undefined, detail: string, limit: AiLimit): AiProviderError {
    // The facts go first, so they survive the length cut and `hintFor` can read them back from the log.
    const tags = [limit.freeTier ? 'free tier' : null, limit.scope ? `per ${limit.scope}` : null].filter(Boolean).join(', ');
    const text = tags ? `[${tags}] ${detail}` : detail;
    const err = new AiProviderError('rate_limited', limitMessage(limit), status, 'rate_limit', redactSecrets(text).slice(0, 400));
    err.limit = limit;
    return err;
  }
}

/** «in 41s», «in 2 daqiqa» — rounded up, in words people use. */
function waitWords(sec: number): string {
  if (sec < 90) return `${Math.max(1, Math.ceil(sec))} soniya`;
  if (sec < 90 * 60) return `${Math.ceil(sec / 60)} daqiqa`;
  return `${Math.ceil(sec / 3600)} soat`;
}

function limitMessage(limit: AiLimit): string {
  if (limit.scope === 'day') return 'AI xizmatining bugungi limiti tugadi — ertaga yana ishlaydi. Shoshilinch bo‘lsa, maktab ma’muriyatiga ayting.';
  if (limit.retryAfterSec !== null && limit.retryAfterSec <= 600) return `AI xizmati hozir band. Taxminan ${waitWords(limit.retryAfterSec)}dan so‘ng qayta urinib ko‘ring.`;
  return USER_MESSAGE.rate_limit[1];
}

/**
 * The administrator's hint for a stored failure (kind + the provider's words): a rate limit says
 * whether it is the free tier and per minute or per day; everything else is the usual hint.
 */
export function hintFor(kind: AiFailureKind, detail: string | null | undefined): string {
  if (kind === 'model' && detail?.startsWith(NO_FREE_TIER)) return NO_FREE_TIER_HINT;
  if (detail?.startsWith(LOCATION)) return LOCATION_HINT;
  if (kind === 'rate_limit' && detail) {
    const freeTier = FREE_TIER.test(detail);
    const scope = scopeOf(detail);
    if (freeTier || scope) return limitHint({ freeTier, scope, retryAfterSec: null });
  }
  return ADMIN_HINT[kind];
}

/**
 * A free tier's DAILY limit ran out (Gemini «…PerDay…FreeTier», Groq «(RPD) … Upgrade to Dev Tier»): it comes
 * back only the next day, so the administration is told (services/ai-monitor.ts), like an account out of money.
 */
export function isDailyFreeLimit(kind: AiFailureKind | null, detail: string | null | undefined): boolean {
  return kind === 'rate_limit' && Boolean(detail) && FREE_TIER.test(detail as string) && scopeOf(detail as string) === 'day';
}

/** Google says «free_tier» / «FreeTier»; Groq's free plan says «Upgrade to Dev Tier». */
const FREE_TIER = /free[_ -]?tier|upgrade to dev tier/i;
const scopeOf = (text: string): AiLimit['scope'] => (/perday|per day|\((?:rpd|tpd)\)|daily/i.test(text) ? 'day' : /perminute|per minute|\((?:rpm|tpm)\)/i.test(text) ? 'minute' : null);

const FREE_MODELS = `${AI_DEFAULT_MODEL.gemini} yoki ${GEMINI_FREE_SPARE_MODEL}`;
/** Starts the stored detail of a «no free tier» failure (first, so the length cut never removes it). */
const NO_FREE_TIER = 'bu model bepul tarifda yo‘q';
const NO_FREE_TIER_HINT = `Bu model bepul tarifda yo‘q — bepul modelni tanlang (masalan ${FREE_MODELS}) yoki pullik tarifni yoqing`;
/** Starts the stored detail when the service refuses the country (or network) the server is in. */
const LOCATION = 'xizmat bu mamlakatdan ishlamaydi';
const LOCATION_HINT = 'Bu xizmat server turgan mamlakatdan (yoki tarmoqdan) ishlamaydi — boshqa xizmat kalitini qo‘shing (masalan Groq yoki Gemini)';

/** What an administrator reads about a rate limit (the monitor and the connection check show it). */
export function limitHint(limit: AiLimit): string {
  const when = limit.retryAfterSec !== null ? ` — ${waitWords(limit.retryAfterSec)}dan so‘ng tiklanadi` : '';
  const free = limit.freeTier ? 'Bepul tarif limiti' : 'So‘rovlar limiti';
  const scope = limit.scope === 'day' ? ' (kunlik)' : limit.scope === 'minute' ? ' (daqiqalik)' : '';
  const more = limit.freeTier
    ? '. Ko‘proq kerak bo‘lsa: yana bir bepul xizmat qo‘shing (masalan Groq yoki Gemini — biri tugasa, ikkinchisi javob beradi) yoki pullik tarifga o‘ting'
    : '. Biroz kuting yoki provayderda limitni oshiring';
  return `${free}${scope} tugadi${when}${more}`;
}

/**
 * The text for an administrator (imports are run by administrators only): the cause and what to do
 * instead of the general «tell the school administration» line; specific messages are kept.
 */
export function adminMessage(err: AiProviderError): string {
  if (err.limit) return limitHint(err.limit);
  if (err.noFreeTier) return NO_FREE_TIER_HINT;
  if (err.detail?.startsWith(LOCATION)) return LOCATION_HINT;
  return err.message === USER_MESSAGE[err.kind][1] ? ADMIN_HINT[err.kind] : err.message;
}

/** Whether another provider may succeed where this one failed. */
export function worthFallback(err: AiProviderError): boolean {
  return err.kind !== 'blocked';
}

/** «41.2s», «7m12.5s», «1h2m», «120ms», «34s» → seconds (null when it is not a duration). */
export function parseDuration(text: string): number | null {
  const m = /^\s*(?:(\d+(?:\.\d+)?)h)?\s*(?:(\d+(?:\.\d+)?)m(?!s))?\s*(?:(\d+(?:\.\d+)?)s)?\s*(?:(\d+(?:\.\d+)?)ms)?\s*$/.exec(text);
  if (!m || !m.slice(1).some(Boolean)) return null;
  const [h, min, sec, ms] = m.slice(1).map((v) => (v ? Number(v) : 0)) as [number, number, number, number];
  return h * 3600 + min * 60 + sec + ms / 1000;
}

type ErrorDetail = { reason?: string; '@type'?: string; retryDelay?: string; violations?: { quotaId?: string; quotaMetric?: string; quotaValue?: string }[] };

/**
 * What a rate-limit answer says about the limit. Google (Gemini): QuotaFailure.violations[].quotaId
 * («GenerateRequestsPerDayPerProjectPerModel-FreeTier»), quotaMetric («…/generate_content_free_tier_requests»),
 * RetryInfo.retryDelay («41s») and «Please retry in 41.2s.». Groq / OpenAI: «… on requests per day (RPD) …
 * Please try again in 7m12.5s.» and the retry-after header.
 */
function readLimit(message: string, details: ErrorDetail[], retryAfterHeader: string | null): AiLimit {
  const ids = details.flatMap((d) => (d.violations ?? []).map((v) => `${v.quotaId ?? ''} ${v.quotaMetric ?? ''}`)).join(' ');
  const text = `${message} ${ids}`;
  const freeTier = FREE_TIER.test(text);
  const scope = scopeOf(text);
  let retryAfterSec: number | null = null;
  const delay = details.find((d) => typeof d.retryDelay === 'string')?.retryDelay;
  if (delay) retryAfterSec = parseDuration(delay);
  if (retryAfterSec === null) {
    const said = /(?:retry|try again) in ([0-9hms. ]+?)(?:\.(?:\s|$)|\s|$)/i.exec(message);
    if (said?.[1]) retryAfterSec = parseDuration(said[1].replace(/\s+/g, ''));
  }
  if (retryAfterSec === null && retryAfterHeader && /^\d+(\.\d+)?$/.test(retryAfterHeader.trim())) retryAfterSec = Number(retryAfterHeader.trim());
  return { freeTier, scope, retryAfterSec: retryAfterSec === null ? null : Math.round(retryAfterSec * 10) / 10 };
}

/**
 * Classifies an HTTP error answer of OpenAI, Gemini or an OpenAI-compatible service (Groq). Bodies look like
 * OpenAI {"error":{"message","type","code","param"}} · Gemini {"error":{"code","message","status","details":[{"reason"}, QuotaFailure, RetryInfo]}}.
 * `retryAfter`: the Retry-After header, when the caller has it.
 */
export function classifyHttp(status: number, bodyText: string, retryAfter: string | null = null): AiProviderError {
  let message = '';
  let code = '';
  let statusName = '';
  let reasons = '';
  let details: ErrorDetail[] = [];
  try {
    const body = JSON.parse(bodyText) as { error?: { message?: string; code?: string | number; type?: string; status?: string; details?: ErrorDetail[] } };
    message = String(body.error?.message ?? '');
    code = String(body.error?.code ?? body.error?.type ?? '');
    statusName = String(body.error?.status ?? '');
    details = Array.isArray(body.error?.details) ? body.error.details : [];
    reasons = details.map((d) => d?.reason ?? '').join(' ');
  } catch {
    message = bodyText.slice(0, 300);
  }
  const all = `${message} ${code} ${statusName} ${reasons}`.toLowerCase();
  const detail = `${status}${code && !/^\d+$/.test(code) ? ` ${code}` : ''}: ${message || statusName || 'xato'}`;
  // Google «User location is not supported for the API use», OpenAI «unsupported_country_region_territory».
  if (/user location is not supported|unsupported_country|country, region,? or territory not supported/.test(all)) return AiProviderError.of('auth', status, `${LOCATION} — ${detail}`);
  if (status === 401 || all.includes('api_key_invalid') || all.includes('api key not valid') || all.includes('invalid_api_key') || all.includes('incorrect api key')) {
    return AiProviderError.of('auth', status, detail);
  }
  if (status === 403) return AiProviderError.of(all.includes('quota') || all.includes('billing') ? 'quota' : 'auth', status, detail);
  if (status === 429 || statusName === 'RESOURCE_EXHAUSTED') {
    const limit = readLimit(message, details, retryAfter);
    // Google answers a free-tier limit with «You exceeded your current quota, please check your plan and billing
    // details … free_tier … limit: 10»: a limit that resets, not money. «limit: 0» = the model has no free tier.
    if (limit.freeTier && /limit:\s*0(?!\d)/.test(message)) {
      const err = AiProviderError.of('model', status, `${NO_FREE_TIER} (bepul model: ${FREE_MODELS}) — ${detail}`);
      err.noFreeTier = true;
      return err;
    }
    if (limit.freeTier || limit.scope || code === 'rate_limit_exceeded' || /rate limit/i.test(message)) return AiProviderError.rateLimit(status, detail, limit);
    const quota = all.includes('insufficient_quota') || all.includes('billing') || all.includes('exceeded your current quota') || all.includes('credit');
    return quota ? AiProviderError.of('quota', status, detail) : AiProviderError.rateLimit(status, detail, limit);
  }
  if (status === 404 || all.includes('model_not_found') || (all.includes('model') && (all.includes('not found') || all.includes('does not exist') || all.includes('not supported')))) {
    return AiProviderError.of('model', status, detail);
  }
  if (status === 402 || all.includes('credit balance')) return AiProviderError.of('quota', status, detail);
  if (status === 408) return AiProviderError.of('timeout', status, detail);
  if (status >= 500) return AiProviderError.of('server', status, detail);
  return AiProviderError.of('bad_request', status, detail);
}

/**
 * The HTTP status an error sent inside a stream stands for. OpenAI's Responses API (and OpenAI-compatible
 * services) may answer «200 OK» and then send the failure as an event — «no credits» there must still read as
 * no money, a limit as a limit, not as a server fault.
 */
export function streamErrorStatus(e: { code?: string | null; type?: string | null } | null | undefined): number {
  const what = `${e?.code ?? ''} ${e?.type ?? ''}`.toLowerCase();
  if (/insufficient_quota|credit|billing|quota|rate_limit/.test(what)) return 429;
  if (/invalid_api_key|authentication|unauthorized|permission/.test(what)) return 401;
  if (/model_not_found|not_found/.test(what)) return 404;
  if (/invalid_request|invalid_prompt|bad_request|context_length|unsupported|invalid_value/.test(what)) return 400;
  return 500;
}

/** A failed fetch (no HTTP answer): timeout, or the network. */
export function classifyFetchFailure(err: unknown, timedOut: boolean): AiProviderError {
  if (timedOut) return AiProviderError.of('timeout', undefined, 'javob kutish vaqti tugadi');
  const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
  const why = cause?.code ?? cause?.message ?? (err instanceof Error ? err.message : String(err));
  return AiProviderError.of('network', undefined, `ulanib bo‘lmadi: ${why}`);
}
