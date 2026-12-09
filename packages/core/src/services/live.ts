/**
 * Live video rooms (docs/LIVE.md). The platform's own live lessons and parents' meetings run on a
 * LiveKit server — an open-source WebRTC SFU: each viewer receives the quality their connection carries
 * (simulcast), it works in phone and computer browsers, and its TURN relay gets through school networks.
 *
 * This module decides on the server who may enter which room and with which rights, and signs the
 * short-lived token the browser joins with; the key and the secret never leave the server. It also keeps
 * who was in a room (heartbeats from the open room and, when LiveKit's webhook is set up, its events).
 * Without a LiveKit server (LIVEKIT_* empty) live video still works, through this website itself
 * (live-relay.ts): the host's camera, a few seconds' delay, one-way — `liveMode()` says which one runs.
 */
import { randomBytes } from 'node:crypto';
import { AccessToken, RoomServiceClient, TrackSource, WebhookReceiver } from 'livekit-server-sdk';
import { and, eq, sql } from 'drizzle-orm';
import { env } from '../config.js';
import { db, withSchool } from '../db/index.js';
import { liveAttendance } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { relayClear } from './live-relay.js';

export type LiveKind = 'lesson' | 'meeting' | 'broadcast';
/** host — speaks, shows the camera or the screen, records; speaker — microphone and camera; viewer — watches and listens. */
export type LiveRole = 'host' | 'speaker' | 'viewer';

export function liveConfigured(): boolean {
  return Boolean(env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET);
}

/** livekit — the LiveKit server (two-way, the room's own chat); relay — through this website (live-relay.ts). */
export type LiveMode = 'livekit' | 'relay';
export function liveMode(): LiveMode {
  return liveConfigured() ? 'livekit' : 'relay';
}

export const LIVE_OFF_MESSAGE = 'Jonli efir serveri hali sozlanmagan (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET). Maktab ma’muriyatiga xabar bering.';

function assertConfigured() {
  if (!liveConfigured()) throw new AppError(503, 'live_not_configured', LIVE_OFF_MESSAGE);
}

/** One room per lesson or meeting; the name carries the school so the webhook knows where to write. */
export function roomName(schoolId: string, kind: LiveKind, refId: string): string {
  return `m28.${schoolId}.${kind}.${refId}`;
}

const ROOM_RE = /^m28\.([0-9a-f-]{36})\.(lesson|meeting|broadcast)\.([0-9a-f-]{36})$/;
export function parseRoomName(name: string): { schoolId: string; kind: LiveKind; refId: string } | null {
  const m = ROOM_RE.exec(name);
  return m ? { schoolId: m[1]!, kind: m[2] as LiveKind, refId: m[3]! } : null;
}

const SOURCES: Record<LiveRole, TrackSource[]> = {
  host: [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO],
  speaker: [TrackSource.MICROPHONE, TrackSource.CAMERA],
  viewer: [],
};

export type JoinInfo = { mode: LiveMode; url: string | null; token: string | null; room: string; identity: string; role: LiveRole; expiresInSeconds: number };

/**
 * The token one person joins one room with — only after the caller checked they may (services
 * online-lessons.ts / meetings.ts). Valid for 2 hours (LiveKit renews it inside an open session).
 */
export async function joinToken(input: {
  schoolId: string;
  kind: LiveKind;
  refId: string;
  user: { id: string; fullName: string; role: string };
  liveRole: LiveRole;
  /** Meetings: the person agreed to the announced recording. */
  consent?: boolean;
}): Promise<JoinInfo> {
  const room = roomName(input.schoolId, input.kind, input.refId);
  const ttl = 2 * 3600;
  // Through the website (no LiveKit): nothing to sign — the relay routes check the same rights on every piece.
  if (!liveConfigured()) return { mode: 'relay', url: null, token: null, room, identity: input.user.id, role: input.liveRole, expiresInSeconds: ttl };
  const at = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    identity: input.user.id,
    name: input.user.fullName,
    ttl,
    metadata: JSON.stringify({ role: input.user.role, liveRole: input.liveRole, consent: Boolean(input.consent) }),
  });
  at.addGrant({
    room,
    roomJoin: true,
    canSubscribe: true,
    // The chat (questions to the teacher) travels as room data messages.
    canPublishData: true,
    canPublish: input.liveRole !== 'viewer',
    canPublishSources: SOURCES[input.liveRole],
    canUpdateOwnMetadata: false,
    roomAdmin: input.liveRole === 'host',
  });
  return { mode: 'livekit', url: env.LIVEKIT_URL!, token: await at.toJwt(), room, identity: input.user.id, role: input.liveRole, expiresInSeconds: ttl };
}

export type CheckJoinInfo = { url: string; token: string; room: string; publishMedia: boolean; expiresInSeconds: number };

/** How long a connection check may take (it runs about a minute). */
export const CHECK_TTL_SECONDS = 10 * 60;

/**
 * «Ulanishni tekshirish» (docs/LIVE.md): a token for a room of this person alone — a random name that no
 * lesson, meeting or webhook knows (`parseRoomName` → null; the identity is not a user id), so nobody else
 * can enter it and nothing is recorded as attendance. LiveKit's own connection test runs in it from the
 * browser: signalling, WebRTC, the TURN relay, UDP and TCP, reconnecting; for people who may speak
 * somewhere (`publishMedia`) also sending the microphone and the camera. Ten minutes, then useless.
 */
export async function checkToken(user: { id: string; fullName: string }, publishMedia: boolean): Promise<CheckJoinInfo> {
  assertConfigured();
  const room = `m28check.${randomBytes(12).toString('hex')}`;
  const at = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    identity: `check-${user.id}`,
    name: user.fullName,
    ttl: CHECK_TTL_SECONDS,
    metadata: JSON.stringify({ liveRole: 'check' }),
  });
  // The UDP/TCP test sends a generated picture (no camera): publishing is needed even for those who only watch.
  at.addGrant({ room, roomJoin: true, canSubscribe: true, canPublish: true, canPublishData: false, canUpdateOwnMetadata: false });
  return { url: env.LIVEKIT_URL!, token: await at.toJwt(), room, publishMedia, expiresInSeconds: CHECK_TTL_SECONDS };
}

function apiUrl(): string {
  if (env.LIVEKIT_API_URL) return env.LIVEKIT_API_URL;
  return env.LIVEKIT_URL!.replace(/^ws(s?):\/\//, 'http$1://');
}

const service = () => new RoomServiceClient(apiUrl(), env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);

/** Ends a room for everyone in it (the lesson or the meeting ended). A room that is not open is fine. */
export async function closeRoom(schoolId: string, kind: LiveKind, refId: string): Promise<void> {
  await relayClear(schoolId, kind, refId).catch(() => undefined);
  if (!liveConfigured()) return;
  try {
    await service().deleteRoom(roomName(schoolId, kind, refId));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/not.?found|404/i.test(msg)) console.error('[live] room not closed:', msg.slice(0, 200));
  }
}

/**
 * Monitoring: 'relay' (no LiveKit: live video goes through this website, nothing to check), 'ok' (LiveKit
 * answered with the configured keys), 'error' — a real call, never assumed.
 */
export async function liveHealth(timeoutMs = 5000): Promise<{ state: 'relay' | 'ok' | 'error'; detail?: string }> {
  if (!liveConfigured()) return { state: 'relay' };
  try {
    await Promise.race([service().listRooms(), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs))]);
    return { state: 'ok' };
  } catch (err) {
    return { state: 'error', detail: (err instanceof Error ? err.message : String(err)).slice(0, 160) };
  }
}

// ---------------------------------------------------------------- who was there

/**
 * A heartbeat from an open room (about every 20 s): the first one records the arrival; time counts only
 * between heartbeats less than a minute apart (a closed tab stops counting).
 */
export async function markPresence(kind: LiveKind, refId: string, userId: string, now = new Date()): Promise<void> {
  await db
    .insert(liveAttendance)
    .values({ kind, refId, userId, firstJoinedAt: now, lastSeenAt: now, seconds: 0 })
    .onConflictDoUpdate({
      target: [liveAttendance.kind, liveAttendance.refId, liveAttendance.userId],
      set: {
        seconds: sql`${liveAttendance.seconds} + case when ${now}::timestamptz - ${liveAttendance.lastSeenAt} <= interval '60 seconds' then greatest(0, extract(epoch from (${now}::timestamptz - ${liveAttendance.lastSeenAt}))::int) else 0 end`,
        lastSeenAt: now,
      },
    });
}

export async function attendanceOf(kind: LiveKind, refId: string) {
  return db
    .select({ userId: liveAttendance.userId, firstJoinedAt: liveAttendance.firstJoinedAt, lastSeenAt: liveAttendance.lastSeenAt, seconds: liveAttendance.seconds })
    .from(liveAttendance)
    .where(and(eq(liveAttendance.kind, kind), eq(liveAttendance.refId, refId)));
}

/**
 * LiveKit's webhook (optional; set its URL to /api/live/webhook): the signature is checked with the API
 * secret; participants joining are recorded in the room's school.
 */
export async function handleLiveWebhook(body: string, authorization: string | undefined): Promise<{ ok: true; event: string | null }> {
  assertConfigured();
  let event: Awaited<ReturnType<WebhookReceiver['receive']>>;
  try {
    event = await new WebhookReceiver(env.LIVEKIT_API_KEY!, env.LIVEKIT_API_SECRET!).receive(body, authorization);
  } catch {
    throw new AppError(401, 'bad_signature', 'Imzo noto‘g‘ri');
  }
  const room = event.room?.name ? parseRoomName(event.room.name) : null;
  const who = event.participant?.identity;
  if (room && who && /^[0-9a-f-]{36}$/.test(who) && (event.event === 'participant_joined' || event.event === 'participant_left')) {
    await withSchool(room.schoolId, () => markPresence(room.kind, room.refId, who));
  }
  return { ok: true, event: event.event ?? null };
}
