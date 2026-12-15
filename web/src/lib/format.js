import { terms } from '@m28/tokens';
import { isUzbek, LANG } from './locale';

/** Canonical role names shared with the mobile app and bots (see packages/tokens). */
export const ROLE_LABEL = { ...terms.roles, super_admin: terms.platformOwner };
export const WEEKDAYS = ['', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba'];
export const WEEKDAYS_SHORT = ['', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];
export const STATUS_LABEL = { present: 'Keldi', absent: 'Kelmadi', late: 'Kechikdi', left_early: 'Erta ketdi', excused: 'Sababli' };
export const STATUS_BADGE = { present: 'badge-green', absent: 'badge-red', late: 'badge-orange', left_early: 'badge-gold', excused: 'badge-blue' };
/** «2-chorak», «1-semestr», «Yillik» — final grades; empty for a lesson grade. */
export const gradeKindLabel = (kind, term) => (kind === 'term' ? `${term}-chorak` : kind === 'semester' ? `${term}-semestr` : kind === 'year' ? 'Yillik' : '');

const TZ = 'Asia/Tashkent';
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

/**
 * Dates and numbers in the page's language: Uzbek as the school writes it («14-oktabr», «1 140 000 so‘m»);
 * another language by its own rules (Intl: «October 14», «14 октября», «١٤ أكتوبر», «UZS 1,140,000»).
 */
const intlDate = (opts) => new Intl.DateTimeFormat(LANG, opts);
const intlNumber = (opts) => new Intl.NumberFormat(LANG, opts);

/** "2026-10-14" → "14-oktabr" (+ year when not current) */
export function fmtDate(iso) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return iso;
  const thisYear = Number(todayIso().slice(0, 4));
  if (!isUzbek) return intlDate({ day: 'numeric', month: 'long', ...(y !== thisYear ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(Date.UTC(y, m - 1, d));
  return `${d}-${MONTHS[m - 1]}${y !== thisYear ? `, ${y}` : ''}`;
}

export function fmtDateTime(iso) {
  const d = new Date(iso);
  const time = new Intl.DateTimeFormat(isUzbek ? 'en-GB' : LANG, { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(d);
  return `${fmtDate(todayIso(d))}, ${time}`;
}

/** Today in the school time zone, YYYY-MM-DD. */
export function todayIso(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function schoolWeekday(now = new Date()) {
  const n = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(now);
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(n) + 1;
}

export function daysUntil(iso) {
  const a = Date.parse(`${todayIso()}T00:00:00Z`);
  const b = Date.parse(`${iso}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export function dueLabel(iso) {
  const d = daysUntil(iso);
  if (d < 0) return { text: 'Muddati o‘tgan', tone: 'badge-red' };
  if (d === 0) return { text: 'Bugun', tone: 'badge-orange' };
  if (d === 1) return { text: 'Ertaga', tone: 'badge-gold' };
  return { text: `${d} kun qoldi`, tone: 'badge-blue' };
}

export function gradeTone(v) {
  return v >= 5 ? 'badge-green' : v === 4 ? 'badge-blue' : v === 3 ? 'badge-orange' : 'badge-red';
}

export function initials(name) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

/** 1536 → "1,5 KB" */
export function fmtSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (!isUzbek) return kb < 1024 ? `${intlNumber({ maximumFractionDigits: kb < 10 ? 1 : 0 }).format(kb)} KB` : `${intlNumber({ maximumFractionDigits: 1 }).format(kb / 1024)} MB`;
  if (kb < 1024) return `${kb.toFixed(kb < 10 ? 1 : 0).replace('.', ',')} KB`;
  return `${(kb / 1024).toFixed(1).replace('.', ',')} MB`;
}

/** 4.5 → "4,5"; null → "—" */
export const fmtNum = (n) => (n === null || n === undefined ? '—' : isUzbek ? String(Math.round(n * 100) / 100).replace('.', ',') : intlNumber({ maximumFractionDigits: 2 }).format(n));
export const fmtPct = (n) => (n === null || n === undefined ? '—' : isUzbek ? `${String(n).replace('.', ',')} %` : intlNumber({ style: 'percent', maximumFractionDigits: 1 }).format(n / 100));

export const SUBMISSION_LABEL = { submitted: 'Tekshirilmoqda', reviewed: 'Tekshirildi', returned: 'Qaytarildi' };
export const SUBMISSION_BADGE = { submitted: 'badge-blue', reviewed: 'badge-green', returned: 'badge-orange' };
export const CERT_LABEL = { pending: 'Tekshiruvda', verified: 'Tasdiqlangan', rejected: 'Rad etilgan' };
export const CERT_BADGE = { pending: 'badge-gold', verified: 'badge-green', rejected: 'badge-red' };

/** A timestamp's day in the school time zone: "14-oktabr". */
export const fmtDay = (ts) => fmtDate(todayIso(new Date(ts)));
/** 1140000 → "1 140 000" (non-breaking spaces) */
export const fmtInt = (n) => (isUzbek ? Math.round(n).toLocaleString('ru-RU').replace(/\s/g, '\u00a0') : intlNumber({ maximumFractionDigits: 0 }).format(n));
/** 1140000 → "1 140 000 so‘m" (non-breaking spaces); another language: its own currency format of UZS. */
export const fmtSom = (n) => (isUzbek ? `${fmtInt(n)}\u00a0so‘m` : intlNumber({ style: 'currency', currency: 'UZS', maximumFractionDigits: 0 }).format(n));
export const PAYMENT_STATUS = {
  created: { label: 'To‘lanmagan', badge: 'badge-orange' },
  pending: { label: 'Tasdiq kutilmoqda', badge: 'badge-blue' },
  paid: { label: 'To‘langan', badge: 'badge-green' },
  cancelled: { label: 'Bekor qilingan', badge: 'badge-red' },
  refunded: { label: 'Qaytarilgan', badge: 'badge-gold' },
  expired: { label: 'Muddati o‘tgan', badge: '' },
};
/**
 * How a payment was made. New Premium payments are only `manual` card transfers approved in
 * @super_adminuz_bot; the other names stay so that payments recorded before the switch still read right.
 */
export const METHOD_LABEL = { manual: 'Karta o‘tkazmasi', card: 'Karta o‘tkazmasi', payme: 'Payme (eski)', click: 'Click (eski)', uzcard: 'Uzcard (eski)', humo: 'Humo (eski)' };

/** «7-A» or «7-A · 1-guruh»: a group's assignment concerns only that group. */
export const classLabel = (a) => (a?.groupName ? `${a.className} · ${a.groupName}` : (a?.className ?? ''));

/**
 * A phone number as people write it: 998901234567 → «+998 90 123 45 67»; another country's number stored as
 * digits with its calling code (77011234567) → «+77011234567»; anything else unchanged.
 */
export function fmtPhone(raw) {
  if (!raw) return '';
  const d = String(raw).replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('998')) return `+998 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}`;
  if (/^\d{8,15}$/.test(String(raw))) return `+${raw}`;
  return String(raw);
}

/** 'UZ' → 🇺🇿 (drawn with the site's flag font where the system has none — class `flag-emoji`). */
export const flagEmoji = (code) => (typeof code === 'string' && /^[A-Za-z]{2}$/.test(code) ? String.fromCodePoint(...[...code.toUpperCase()].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65)) : '');
