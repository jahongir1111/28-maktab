/**
 * Live updates for the website and the app (Server-Sent Events, see server/src/realtime.ts). Any
 * process — the website server or the bot — announces changes on one PostgreSQL channel; the
 * website server forwards them to the open pages of the people concerned, so nobody has to reload.
 *
 * Payloads (≤ 8000 bytes each):
 *   {"n": [notificationId…]}             new notifications (the server looks up whose they are)
 *   {"u": [userId…], "k": kind, "d": {…}} an event for these people (e.g. "location", "payment")
 *   {"s": schoolId | "*", "k": kind, "d": {…}} an event for everyone of a school (or the whole platform)
 * Events carry no private data beyond ids; the page reloads what it may see through the normal API.
 */
import { pool } from '../db/index.js';

export const EVENTS_CHANNEL = 'm28_events';
const IDS_PER_EVENT = 150;

export async function publishNotificationEvent(notificationIds: string[]): Promise<void> {
  for (let i = 0; i < notificationIds.length; i += IDS_PER_EVENT) {
    await pool.query('select pg_notify($1, $2)', [EVENTS_CHANNEL, JSON.stringify({ n: notificationIds.slice(i, i + IDS_PER_EVENT) })]);
  }
}

/**
 * An event for everyone of one school who has a page or the app open ('*': everyone on the platform) — e.g. the
 * school's new name or logo. Never throws.
 */
export async function publishToSchool(schoolId: string, kind: string, data: Record<string, string | number | boolean | null> = {}): Promise<void> {
  try {
    await pool.query('select pg_notify($1, $2)', [EVENTS_CHANNEL, JSON.stringify({ s: schoolId, k: kind, d: data })]);
  } catch (err) {
    console.error('[events] publish failed:', err instanceof Error ? err.message : err);
  }
}

/** Never throws: a live update is a convenience, the data is already saved. */
export async function publishToUsers(userIds: string[], kind: string, data: Record<string, string | number | boolean | null> = {}): Promise<void> {
  const unique = [...new Set(userIds)];
  try {
    for (let i = 0; i < unique.length; i += IDS_PER_EVENT) {
      await pool.query('select pg_notify($1, $2)', [EVENTS_CHANNEL, JSON.stringify({ u: unique.slice(i, i + IDS_PER_EVENT), k: kind, d: data })]);
    }
  } catch (err) {
    console.error('[events] publish failed:', err instanceof Error ? err.message : err);
  }
}
