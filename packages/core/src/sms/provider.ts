/**
 * SMS for account verification codes. One provider today — Eskiz.uz (notify.eskiz.uz, the common SMS
 * gateway in Uzbekistan); the interface keeps the rest of the system independent of it. There is no
 * "fake" provider outside tests: without credentials verification is simply unavailable, and the
 * website says so.
 */
import { redactSecrets } from '../lib/env-files.js';

export type SmsFailureKind = 'auth' | 'balance' | 'template' | 'phone' | 'rate_limit' | 'network' | 'timeout' | 'server' | 'unknown';

/** For administrators: what the cause means and what to do. */
export const SMS_ADMIN_HINT: Record<SmsFailureKind, string> = {
  auth: 'Eskiz login yoki paroli noto‘g‘ri — ESKIZ_EMAIL va ESKIZ_PASSWORD ni tekshiring',
  balance: 'Eskiz hisobida mablag‘ yetarli emas — kabinetda balansni to‘ldiring',
  template: 'SMS matni Eskiz’da tasdiqlanmagan — kabinetda shablonni (SMS_CODE_TEXT) moderatsiyaga yuboring',
  phone: 'Telefon raqamini Eskiz qabul qilmadi',
  rate_limit: 'Eskiz so‘rovlar limitiga yetildi — biroz kuting',
  network: 'Eskiz serveriga ulanib bo‘lmadi — internet yoki proksini tekshiring',
  timeout: 'Eskiz javob bermadi (kutish vaqti tugadi)',
  server: 'Eskiz serverida vaqtinchalik nosozlik',
  unknown: 'Noma’lum xato — tafsilotlarga qarang',
};

/** For the person waiting for the code (no provider details). */
export const SMS_USER_MESSAGE: Record<SmsFailureKind, string> = {
  auth: 'SMS xizmati sozlamasida muammo bor. Maktab ma’muriyatiga xabar bering.',
  balance: 'SMS xizmati sozlamasida muammo bor. Maktab ma’muriyatiga xabar bering.',
  template: 'SMS xizmati sozlamasida muammo bor. Maktab ma’muriyatiga xabar bering.',
  phone: 'Bu raqamga SMS yuborib bo‘lmadi. Raqamni tekshiring.',
  rate_limit: 'SMS xizmati hozir band. Bir daqiqadan so‘ng qayta urinib ko‘ring.',
  network: 'SMS xizmati vaqtincha ishlamayapti. Birozdan so‘ng qayta urinib ko‘ring.',
  timeout: 'SMS xizmati vaqtincha ishlamayapti. Birozdan so‘ng qayta urinib ko‘ring.',
  server: 'SMS xizmati vaqtincha ishlamayapti. Birozdan so‘ng qayta urinib ko‘ring.',
  unknown: 'SMS yuborib bo‘lmadi. Birozdan so‘ng qayta urinib ko‘ring.',
};

export class SmsError extends Error {
  constructor(
    public readonly kind: SmsFailureKind,
    /** The provider's own words, for administrators (secrets masked). */
    public readonly detail: string,
  ) {
    super(SMS_USER_MESSAGE[kind]);
    this.name = 'SmsError';
  }
}

export interface SmsProvider {
  readonly name: string;
  /** Sends one SMS. `phone`: 12 digits, "998901234567". */
  send(phone: string, text: string): Promise<{ id: string | null }>;
  /** Real connection check without sending anything: signs in and reads the balance. */
  check(): Promise<{ balance: number | null }>;
}

export type EskizOptions = { email: string; password: string; from: string; baseUrl?: string; timeoutMs?: number };

/** Eskiz.uz SMS API: POST /auth/login → token; POST /message/sms/send; GET /user/get-limit. */
export class EskizSms implements SmsProvider {
  readonly name = 'eskiz';
  private token: string | null = null;
  private readonly base: string;

  constructor(private readonly opts: EskizOptions) {
    this.base = (opts.baseUrl ?? 'https://notify.eskiz.uz/api').replace(/\/+$/, '');
  }

  async send(phone: string, text: string): Promise<{ id: string | null }> {
    const body = await this.call('POST', '/message/sms/send', { mobile_phone: phone, message: text, from: this.opts.from });
    const id = (body as { id?: unknown } | null)?.id;
    return { id: id === undefined || id === null ? null : String(id) };
  }

  async check(): Promise<{ balance: number | null }> {
    const body = (await this.call('GET', '/user/get-limit')) as { data?: { balance?: unknown } } | null;
    const balance = Number(body?.data?.balance);
    return { balance: Number.isFinite(balance) ? balance : null };
  }

  private secrets() {
    return [this.opts.password, this.token];
  }

  private async login(): Promise<string> {
    const res = await this.fetch('POST', '/auth/login', { email: this.opts.email, password: this.opts.password });
    const text = await res.text();
    if (!res.ok) throw this.classify(res.status, text, true);
    const token = (safeJson(text) as { data?: { token?: unknown } } | null)?.data?.token;
    if (typeof token !== 'string' || !token) throw new SmsError('unknown', 'login: javobda token yo‘q');
    this.token = token;
    return token;
  }

  private async call(method: 'GET' | 'POST', path: string, form?: Record<string, string>, retried = false): Promise<unknown> {
    const token = this.token ?? (await this.login());
    const res = await this.fetch(method, path, form, token);
    const text = await res.text();
    if (res.status === 401 && !retried) {
      // The token lives 30 days: sign in again once.
      this.token = null;
      return this.call(method, path, form, true);
    }
    if (!res.ok) throw this.classify(res.status, text, false);
    return safeJson(text);
  }

  private async fetch(method: 'GET' | 'POST', path: string, form?: Record<string, string>, token?: string): Promise<Response> {
    const timeout = AbortSignal.timeout(this.opts.timeoutMs ?? 15_000);
    try {
      return await fetch(`${this.base}${path}`, {
        method,
        headers: { accept: 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
        body: form ? new URLSearchParams(form).toString() : undefined,
        signal: timeout,
      });
    } catch (err) {
      if (timeout.aborted) throw new SmsError('timeout', 'javob kutish vaqti tugadi');
      const cause = (err as { cause?: { code?: string } }).cause;
      throw new SmsError('network', `ulanib bo‘lmadi: ${cause?.code ?? (err instanceof Error ? err.message : String(err))}`);
    }
  }

  private classify(status: number, text: string, login: boolean): SmsError {
    const body = safeJson(text) as { message?: unknown; status?: unknown } | null;
    const said = typeof body?.message === 'string' ? body.message : text.slice(0, 200);
    const detail = redactSecrets(`${status}: ${said || 'xato'}`, this.secrets());
    const all = said.toLowerCase();
    if (status === 401 || status === 403 || (login && status >= 400 && status < 500)) return new SmsError('auth', detail);
    if (/moderat|модерац|шаблон|template|shablon/.test(all)) return new SmsError('template', detail);
    if (/balance|баланс|insufficient|недостат|mablag/.test(all)) return new SmsError('balance', detail);
    if (status === 429) return new SmsError('rate_limit', detail);
    if (/mobile_phone|phone|номер|raqam/.test(all)) return new SmsError('phone', detail);
    if (status >= 500) return new SmsError('server', detail);
    return new SmsError('unknown', detail);
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
