import { env } from '../config.js';

// Creating an Intl.DateTimeFormat is expensive (it was visible in the server's CPU profile under
// load): each formatter is made once and reused.
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: env.TZ_SCHOOL, year: 'numeric', month: '2-digit', day: '2-digit' });
const hourFormat = new Intl.DateTimeFormat('en-GB', { timeZone: env.TZ_SCHOOL, hour: '2-digit', hourCycle: 'h23' });
const weekdayFormat = new Intl.DateTimeFormat('en-US', { timeZone: env.TZ_SCHOOL, weekday: 'short' });
const clockFormat = new Intl.DateTimeFormat('en-GB', { timeZone: env.TZ_SCHOOL, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Today's date (YYYY-MM-DD) in the school's time zone. */
export function schoolToday(now = new Date()): string {
  return dayFormat.format(now);
}

/** Hour (0-23) in the school's time zone. */
export function schoolHour(now = new Date()): number {
  return Number(hourFormat.format(now));
}

/** ISO weekday 1..7 (Mon..Sun) in the school's time zone. */
export function schoolWeekday(now = new Date()): number {
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(weekdayFormat.format(now)) + 1;
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The same day `months` months earlier/later, clamped to the month's last day (2026-05-31 − 1 → 2026-04-30). */
export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

export const WEEKDAYS_UZ = ['', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba'];

export const MONTHS_UZ = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

/** The date (YYYY-MM-DD) and the time (HH:MM) of an instant on the school's wall clock. */
export function schoolClock(d: Date): { date: string; time: string } {
  return { date: dayFormat.format(d), time: clockFormat.format(d) };
}

/**
 * The instant of a date and a time on the school's wall clock (Asia/Tashkent by default). The zone's
 * offset is read, not assumed; a wall time that does not exist there gives null.
 */
export function schoolDateTime(date: string, time: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!d || !t) return null;
  const wall = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  // 30 February is not a day (Date.UTC would quietly make it 2 March).
  if (new Date(wall).toISOString().slice(0, 10) !== date) return null;
  let at = wall;
  for (let i = 0; i < 3; i++) {
    const c = schoolClock(new Date(at));
    const [y, m, day] = c.date.split('-').map(Number) as [number, number, number];
    const [hh, mm] = c.time.split(':').map(Number) as [number, number];
    const seen = Date.UTC(y, m - 1, day, hh, mm);
    if (seen === wall) return new Date(at);
    at += wall - seen;
  }
  return null;
}

/** «13-noyabr» — a day as people in the school write it. */
export function fmtUzDay(d: Date): string {
  const [, m, day] = dayFormat.format(d).split('-').map(Number) as [number, number, number];
  return `${day}-${MONTHS_UZ[m - 1]}`;
}
