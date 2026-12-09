/**
 * Short-lived file links for the mobile app. The app signs in with a bearer token, which a phone's
 * PDF viewer or browser does not send, so the app asks for a ticket and opens
 * `…/file?ticket=…`. A ticket belongs to one person and one item, lasts 2 minutes (a viewer may
 * fetch the file several times, e.g. in ranges) and, when used, the person's account and their right
 * to the item are checked again — a deactivated account or a lost right refuses the file.
 *
 * Kept in this server process's memory (the website runs as one process); after a restart the app
 * simply asks for a new ticket. Only the SHA-256 of a ticket is stored.
 */
import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { asPlatform, db, setTenant } from '@m28/core/db/index.js';
import { isSchoolRole, schools, users } from '@m28/core/db/schema.js';
import { unauthorized } from '@m28/core/lib/errors.js';
import { languageChoice } from '@m28/core/services/languages.js';
import type { SchoolUser } from '../auth/session.js';

export const TICKET_TTL_MS = 2 * 60_000;
/** A video is watched for a while (pauses, seeking in ranges): its link lasts a lesson and more. */
export const VIDEO_TICKET_TTL_MS = 4 * 3_600_000;
const MAX_TICKETS = 5_000;

/**
 * `recording` — a live lesson's or meeting's recording (the app's player); `live` — the app opens a
 * lesson's or meeting's live room in its web view: used once, it signs that web view in (routes/live.ts).
 */
type Ticket = { userId: string; kind: 'library' | 'lesson_video' | 'lesson_material' | 'recording' | 'live'; refId: string; expiresAt: number };
const tickets = new Map<string, Ticket>();
const hash = (t: string) => createHash('sha256').update(t).digest('base64url');

function prune(now = Date.now()) {
  for (const [k, v] of tickets) if (v.expiresAt <= now) tickets.delete(k);
  // A flood of tickets never grows memory without bound: the oldest go first.
  while (tickets.size >= MAX_TICKETS) tickets.delete(tickets.keys().next().value!);
}

export function issueFileTicket(userId: string, kind: Ticket['kind'], refId: string, ttlMs = TICKET_TTL_MS): { ticket: string; expiresInSeconds: number } {
  prune();
  const ticket = randomBytes(24).toString('base64url');
  tickets.set(hash(ticket), { userId, kind, refId, expiresAt: Date.now() + ttlMs });
  return { ticket, expiresInSeconds: Math.round(ttlMs / 1000) };
}

/**
 * The (still active) school user a ticket was issued to, for exactly this item — and, from here on, the
 * request works in that user's school (a ticket request carries no session; docs/MULTI_SCHOOL.md).
 */
export async function userFromFileTicket(ticket: string, kind: Ticket['kind'], refId: string, opts: { once?: boolean } = {}): Promise<SchoolUser> {
  const key = /^[A-Za-z0-9_-]{32}$/.test(ticket) ? hash(ticket) : null;
  const t = key ? tickets.get(key) : undefined;
  if (!t || t.expiresAt <= Date.now() || t.kind !== kind || t.refId !== refId) throw unauthorized('Havola eskirgan — faylni ilovadan qayta oching');
  // A single-use ticket is gone at the first try, whatever its outcome.
  if (opts.once && key) tickets.delete(key);
  const [u] = await asPlatform(() =>
    db.select({ user: users, schoolName: schools.name, schoolStatus: schools.status }).from(users).leftJoin(schools, eq(schools.id, users.schoolId)).where(eq(users.id, t.userId)).limit(1),
  );
  const user = u?.user;
  if (!user || !user.isActive || !isSchoolRole(user.role) || !user.schoolId || u.schoolStatus !== 'active') throw unauthorized('Havola eskirgan — faylni ilovadan qayta oching');
  setTenant(user.schoolId);
  return {
    id: user.id,
    role: user.role,
    login: user.login,
    fullName: user.fullName,
    mustChangePassword: user.mustChangePassword,
    verified: Boolean(user.phoneVerifiedAt || user.telegramVerifiedAt),
    schoolId: user.schoolId,
    schoolName: u.schoolName,
    schoolLogoUrl: null,
    ...(await languageChoice(user.language, user.schoolId)),
  };
}

/** Tests only. */
export function clearFileTickets() {
  tickets.clear();
}
