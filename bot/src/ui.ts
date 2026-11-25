/**
 * Telegram UI building blocks: menu labels (shared wording with the apps), reply keyboards per
 * role, compact ids for callback data (Telegram allows 64 bytes) and small helpers.
 */
import { InlineKeyboard, Keyboard } from 'grammy';
import { env } from './config.js';
import type { Role } from '@m28/core/db/schema.js';
import { SECTION } from './brand.js';

export const T = {
  // student & parent
  today: '📅 Bugungi darslar',
  week: `🗓 ${SECTION.schedule}`,
  hw: `📝 ${SECTION.homework}`,
  grades: `⭐ ${SECTION.grades}`,
  att: `📋 ${SECTION.attendance}`,
  topics: `📚 ${SECTION.topics}`,
  certs: `🏅 ${SECTION.certificates}`,
  report: '📄 Hisobot (PDF)',
  location: '📍 Joylashuv',
  ann: `📢 ${SECTION.announcements}`,
  notif: `🔔 ${SECTION.notifications}`,
  children: `👨‍👩‍👧 ${SECTION.children}`,
  linkChild: '🔗 Farzandni bog‘lash',
  exams: '🧪 Testlar',
  lessons: '🎥 Onlayn darslar',
  library: '📖 Kutubxona',
  premium: '💎 Premium',
  meetings: '👪 Majlislar',
  chat: '💬 Chat',
  // teacher
  tToday: '📅 Bugungi darslarim',
  tGiveHw: '📝 Vazifa berish',
  tReview: `📥 ${SECTION.submissions}`,
  tAtt: '✅ Davomat qilish',
  tGrade: '⭐ Baho qo‘yish',
  tReport: '📊 Sinf hisoboti',
  // admin
  aStats: '📊 Statistika',
  aImport: `📥 ${SECTION.imports}`,
  aTimetables: '🗓 Jadvallar',
  aCerts: `🏅 ${SECTION.certificates}`,
  aReports: `📈 ${SECTION.reports}`,
  aAnnounce: '📢 E’lon yuborish',
  aAudit: '🧾 So‘nggi amallar',
  aSearch: '🔎 Foydalanuvchi qidirish',
  aPayReq: '💳 To‘lov arizalari',
  // everyone
  ziyo: '🤖 Ziyo AI',
  ziyoNew: '🆕 Yangi suhbat',
  cancel: '✖️ Bekor qilish',
} as const;

export function menu(role: Role): Keyboard {
  const k = new Keyboard().resized().persistent().placeholder('Bo‘limni tanlang');
  if (role === 'student')
    k.text(T.today)
      .text(T.week)
      .row()
      .text(T.hw)
      .text(T.grades)
      .row()
      .text(T.exams)
      .text(T.lessons)
      .row()
      .text(T.topics)
      .text(T.att)
      .row()
      .text(T.library)
      .text(T.certs)
      .row()
      .text(T.report)
      .text(T.premium)
      .row()
      .text(T.ann)
      .text(T.notif)
      .row()
      .text(T.location);
  if (role === 'parent') k.text(T.children).text(T.linkChild).row().text(T.premium).text(T.library).row().text(T.meetings).text(T.ann).row().text(T.notif);
  if (role === 'teacher')
    k.text(T.tToday)
      .text(T.week)
      .row()
      .text(T.tGiveHw)
      .text(T.tReview)
      .row()
      .text(T.tAtt)
      .text(T.tGrade)
      .row()
      .text(T.exams)
      .text(T.lessons)
      .row()
      .text(T.topics)
      .text(T.tReport)
      .row()
      .text(T.library)
      .text(T.certs)
      .row()
      .text(T.meetings)
      .text(T.ann)
      .row()
      .text(T.notif);
  if (role === 'admin')
    k.text(T.aStats)
      .text(T.aImport)
      .row()
      .text(T.aTimetables)
      .text(T.aReports)
      .row()
      .text(T.aCerts)
      .text(T.aPayReq)
      .row()
      .text(T.aAnnounce)
      .text(T.aAudit)
      .row()
      .text(T.aSearch)
      .text(T.meetings)
      .row()
      .text(T.ann)
      .text(T.notif);
  // Chat (parents, teachers, the administration) sits next to Ziyo on the last row.
  return role === 'student' ? k.row().text(T.ziyo) : k.row().text(T.chat).text(T.ziyo);
}

/** While talking to «Ziyo»: start over, or leave. */
export const ziyoKeyboard = () => new Keyboard().text(T.ziyoNew).text(T.cancel).resized().persistent().placeholder('Savolingizni yozing');

export const cancelKeyboard = () => new Keyboard().text(T.cancel).resized();

/** UUID ⇄ 22-char base64url so two ids fit into one callback payload. */
export function cid(uuid: string): string {
  return Buffer.from(uuid.replace(/-/g, ''), 'hex').toString('base64url');
}
export function uid(compact: string): string | null {
  if (!/^[A-Za-z0-9_-]{22}$/.test(compact)) return null;
  const hex = Buffer.from(compact, 'base64url').toString('hex');
  if (hex.length !== 32) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export const CID = '[A-Za-z0-9_-]{22}';

/** Paged inline list: `items` → buttons, with ⬅️/➡️ when needed. */
export function pagedKeyboard<T>(items: T[], page: number, perPage: number, button: (item: T) => [string, string], pageData: (p: number) => string): InlineKeyboard {
  const kb = new InlineKeyboard();
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  const p = Math.min(Math.max(0, page), pages - 1);
  for (const item of items.slice(p * perPage, p * perPage + perPage)) {
    const [text, data] = button(item);
    kb.text(text, data).row();
  }
  if (pages > 1) {
    if (p > 0) kb.text('⬅️', pageData(p - 1));
    kb.text(`${p + 1} / ${pages}`, 'noop');
    if (p < pages - 1) kb.text('➡️', pageData(p + 1));
  }
  return kb;
}

/** Buttons in a grid (`cols` per row), paged with ⬅️/➡️. */
export function gridKeyboard<T>(items: T[], page: number, perPage: number, cols: number, button: (item: T) => [string, string], pageData: (p: number) => string): InlineKeyboard {
  const kb = new InlineKeyboard();
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  const p = Math.min(Math.max(0, page), pages - 1);
  items.slice(p * perPage, p * perPage + perPage).forEach((item, i) => {
    if (i > 0 && i % cols === 0) kb.row();
    const [text, data] = button(item);
    kb.text(text, data);
  });
  if (pages > 1) {
    kb.row();
    if (p > 0) kb.text('⬅️', pageData(p - 1));
    kb.text(`${p + 1} / ${pages}`, 'noop');
    if (p < pages - 1) kb.text('➡️', pageData(p + 1));
  }
  return kb;
}

type Markup = { inline_keyboard?: unknown[][]; keyboard?: unknown[][] };
/**
 * Removes empty rows (left by builder calls such as `.row()` after the last button) from a
 * payload's keyboard before it is sent to Telegram.
 */
export function tidyMarkup<P>(payload: P): P {
  const rm = (payload as { reply_markup?: Markup } | undefined)?.reply_markup;
  if (!rm || typeof rm !== 'object') return payload;
  if (Array.isArray(rm.inline_keyboard)) return { ...payload, reply_markup: { ...rm, inline_keyboard: rm.inline_keyboard.filter((r) => r.length > 0) } };
  if (Array.isArray(rm.keyboard)) return { ...payload, reply_markup: { ...rm, keyboard: rm.keyboard.filter((r) => r.length > 0) } };
  return payload;
}

/** Short button label (Telegram shows long labels truncated). */
export const label = (s: string, max = 48) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export const SUBMISSION_ICON: Record<string, string> = { submitted: '📤', reviewed: '✅', returned: '↩️' };
export const SUBMISSION_UZ: Record<string, string> = { submitted: 'topshirildi, tekshirilmoqda', reviewed: 'tekshirildi', returned: 'qayta ishlashga qaytarildi' };
export const CERT_ICON: Record<string, string> = { pending: '⏳', verified: '✅', rejected: '❌' };
export const CERT_UZ: Record<string, string> = { pending: 'tekshiruvda', verified: 'tasdiqlangan', rejected: 'rad etilgan' };

export const fmtDate = (iso: string) => iso.split('-').reverse().join('.');

const dtFormat = new Intl.DateTimeFormat('en-GB', { timeZone: env.TZ_SCHOOL, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** "20.10.2026 14:05" in the school time zone. */
export function fmtDateTime(d: Date | string): string {
  const parts = Object.fromEntries(dtFormat.formatToParts(new Date(d)).map((p) => [p.type, p.value]));
  return `${parts.day}.${parts.month}.${parts.year} ${parts.hour}:${parts.minute}`;
}

/** Inline keyboard of the given rows of [text, data] pairs. */
export function rows(...lines: [string, string][][]): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const line of lines) {
    for (const [text, data] of line) kb.text(text, data);
    kb.row();
  }
  return kb;
}

/**
 * An address Telegram accepts on a URL button: http(s) with a real domain name. Telegram refuses
 * «localhost» and bare IP addresses (BUTTON_URL_INVALID), so those are written in the text instead.
 */
export function buttonUrl(address: string | null | undefined): string | null {
  if (!address) return null;
  try {
    const u = new URL(address);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.toLowerCase();
    if (!host.includes('.') || host.endsWith('.localhost') || host.endsWith('.local') || /^[\d.]+$/.test(host) || host.startsWith('[')) return null;
    return u.toString();
  } catch {
    return null;
  }
}
