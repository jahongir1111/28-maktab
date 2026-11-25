/**
 * What each person wants to be told on Telegram. Everything is on by default (no row). A muted
 * category still appears in the website/app list (nothing is hidden from the person) — it is just not
 * sent to Telegram. Platform alerts and security messages cannot be muted.
 */
import { eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.js';
import { notificationPreferences } from '../db/schema.js';
import { badRequest } from '../lib/errors.js';

export const NOTIFICATION_CATEGORIES = [
  { key: 'grade', label: 'Baholar', prefixes: ['grade.'] },
  { key: 'attendance', label: 'Davomat', prefixes: ['attendance'] },
  { key: 'homework', label: 'Uy vazifalari va javoblar', prefixes: ['homework.', 'submission.'] },
  { key: 'schedule', label: 'Dars jadvali', prefixes: ['schedule.'] },
  { key: 'exam', label: 'Testlar va imtihonlar', prefixes: ['exam.'] },
  { key: 'lesson', label: 'Onlayn darslar', prefixes: ['lesson.'] },
  { key: 'announcement', label: 'E’lonlar', prefixes: ['announcement'] },
  { key: 'material', label: 'Materiallar va kutubxona', prefixes: ['material.', 'library.'] },
  { key: 'certificate', label: 'Sertifikatlar', prefixes: ['certificate.'] },
  { key: 'payment', label: 'To‘lov va Premium', prefixes: ['premium.', 'payment_request.'] },
  { key: 'chat', label: 'Chat xabarlari', prefixes: ['chat.message'] },
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number]['key'];
const KEYS = NOTIFICATION_CATEGORIES.map((c) => c.key) as string[];

/** The category of a notification kind; null for what cannot be muted (platform, location, links…). */
export function categoryOf(kind: string): NotificationCategory | null {
  return NOTIFICATION_CATEGORIES.find((c) => c.prefixes.some((p) => kind === p || kind.startsWith(p)))?.key ?? null;
}

export async function getPreferences(userId: string) {
  const row = await db.query.notificationPreferences.findFirst({ where: eq(notificationPreferences.userId, userId) });
  const muted = new Set(row?.muted ?? []);
  return { telegram: row?.telegram ?? true, categories: NOTIFICATION_CATEGORIES.map((c) => ({ key: c.key, label: c.label, telegram: !muted.has(c.key) })) };
}

export async function setPreferences(userId: string, input: { telegram?: boolean; muted?: string[] }) {
  const muted = input.muted ?? [];
  if (muted.some((m) => !KEYS.includes(m))) throw badRequest('Noma’lum bildirishnoma turi');
  const values = { telegram: input.telegram ?? true, muted: [...new Set(muted)], updatedAt: new Date() };
  await db
    .insert(notificationPreferences)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: notificationPreferences.userId, set: values });
  return getPreferences(userId);
}

/** For Telegram delivery: may this user be sent a notification of this kind? (bot/src/registry.ts) */
export async function telegramAllowed(pairs: { userId: string; kind: string }[]): Promise<Set<string>> {
  const ids = [...new Set(pairs.map((p) => p.userId))];
  const rows = ids.length ? await db.select().from(notificationPreferences).where(inArray(notificationPreferences.userId, ids)) : [];
  const byUser = new Map(rows.map((r) => [r.userId, r]));
  const ok = new Set<string>();
  for (const p of pairs) {
    const pref = byUser.get(p.userId);
    const cat = categoryOf(p.kind);
    if (!pref || cat === null || (pref.telegram && !pref.muted.includes(cat))) ok.add(`${p.userId}|${p.kind}`);
  }
  return ok;
}
