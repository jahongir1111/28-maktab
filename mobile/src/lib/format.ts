import { terms } from '@m28/tokens';
import type { AttendanceStatus, PaymentMethod, PaymentStatus, Role } from './types';

export const ROLE_LABEL: Record<Role, string> = { ...terms.roles, super_admin: terms.platformOwner };
export const WEEKDAYS = ['', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba'];
export const WEEKDAYS_SHORT = ['', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];
export const STATUS_LABEL: Record<AttendanceStatus, string> = { present: 'Keldi', absent: 'Kelmadi', late: 'Kechikdi', excused: 'Sababli', left_early: 'Erta ketdi' };

const TZ = 'Asia/Tashkent';
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

/** Today in the school time zone, YYYY-MM-DD (Intl is available in Hermes). */
export function todayIso(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function schoolWeekday(now = new Date()): number {
  const n = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(now);
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(n) + 1;
}

export function schoolHour(now = new Date()): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(now));
}

export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "2026-10-14" → "14-oktabr" (+ year when not the current one) */
export function fmtDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return iso;
  const thisYear = Number(todayIso().slice(0, 4));
  return `${d}-${MONTHS[m - 1]}${y !== thisYear ? `, ${y}` : ''}`;
}

export function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(d);
  return `${fmtDate(todayIso(d))}, ${time}`;
}

export function daysUntil(iso: string): number {
  return Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${todayIso()}T00:00:00Z`)) / 86_400_000);
}

export type Tone = 'neutral' | 'blue' | 'gold' | 'green' | 'red' | 'orange' | 'cyan';

export function dueLabel(iso: string): { text: string; tone: Tone } {
  const d = daysUntil(iso);
  if (d < 0) return { text: 'Muddati o‘tgan', tone: 'red' };
  if (d === 0) return { text: 'Bugun', tone: 'orange' };
  if (d === 1) return { text: 'Ertaga', tone: 'gold' };
  return { text: `${d} kun qoldi`, tone: 'blue' };
}

export function gradeTone(v: number): Tone {
  return v >= 5 ? 'green' : v === 4 ? 'blue' : v === 3 ? 'orange' : 'red';
}

export const STATUS_TONE: Record<AttendanceStatus, Tone> = { present: 'green', absent: 'red', late: 'orange', excused: 'blue', left_early: 'gold' };

export function greeting(now = new Date()): string {
  const h = schoolHour(now);
  if (h >= 5 && h < 11) return 'Xayrli tong';
  if (h >= 11 && h < 17) return 'Xayrli kun';
  if (h >= 17 && h < 22) return 'Xayrli kech';
  return 'Xayrli tun';
}

/** Uzbek full names are usually "Familiya Ism Otasining ismi" → the given name is the 2nd word. */
export function givenName(fullName: string | undefined): string {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  return parts[1] ?? parts[0] ?? '';
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

/** A timestamp's day in the school time zone. */
export const fmtDay = (ts: string): string => fmtDate(todayIso(new Date(ts)));

/** «7-A» or «7-A · 1-guruh» when the lesson, homework or assignment is for one group of the class. */
export const classLabel = (a: { className?: string | null; groupName?: string | null } | null | undefined): string => (a?.groupName ? `${a.className ?? ''} · ${a.groupName}` : (a?.className ?? ''));

/** 1140000 → "1 140 000 so‘m" (non-breaking spaces). */
export const fmtSom = (n: number): string => `${Math.round(n).toLocaleString('ru-RU').replace(/\s/g, ' ')} so‘m`;
export const PAYMENT_STATUS: Record<PaymentStatus, { label: string; tone: Tone }> = {
  created: { label: 'To‘lanmagan', tone: 'orange' },
  pending: { label: 'Tasdiq kutilmoqda', tone: 'blue' },
  paid: { label: 'To‘langan', tone: 'green' },
  cancelled: { label: 'Bekor qilingan', tone: 'red' },
  refunded: { label: 'Qaytarilgan', tone: 'gold' },
  expired: { label: 'Muddati o‘tgan', tone: 'neutral' },
};
/** New payments are only card transfers approved in @super_adminuz_bot; the rest name older payments. */
export const METHOD_LABEL: Record<PaymentMethod, string> = { card: 'Karta o‘tkazmasi', payme: 'Payme (eski)', click: 'Click (eski)', uzcard: 'Uzcard (eski)', humo: 'Humo (eski)' };
