/**
 * Live video without a media server («relay»). When LiveKit is not set up (LIVEKIT_* empty), the host's
 * browser records its own camera and microphone in short self-contained pieces (MediaRecorder, about two
 * seconds each, every piece starting with a key frame) and uploads them; viewers download them in order and
 * play them back to back (MediaSource). One encoder on the host's phone or computer, any number of viewers,
 * and it passes every network that opens the website — plain HTTPS, no ports, no outside service — at the
 * cost of a few seconds' delay and one-way video: the host is seen and heard, the others watch and listen.
 *
 * Pieces are files under UPLOAD_ROOT/live-relay/<school>-<kind>-<id>/ (every server process sees them);
 * only the newest RELAY_KEEP stay, and the folder goes when the room closes (live.ts → closeRoom).
 */
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { badRequest, conflict } from '../lib/errors.js';
import { UPLOAD_ROOT } from '../lib/storage.js';
import type { LiveKind } from './live.js';

/** The folder (under UPLOAD_ROOT) of all rooms' pieces — passing data, never part of a backup (services/backup.ts). */
export const RELAY_DIR = 'live-relay';
/** Pieces kept on disk (about a minute): a viewer who fell further behind jumps to the newest. */
export const RELAY_KEEP = 30;
/** One piece: two seconds of 720p video stays far below this. */
export const RELAY_MAX_BYTES = 8 * 1024 * 1024;
/** No piece for this long: the host's connection dropped (or the page closed) — viewers are told. */
export const RELAY_STALE_MS = 15_000;

const MIME_RE = /^video\/(webm|mp4)(;\s*codecs="?[a-z0-9.,\s]+"?)?$/i;
const ID_RE = /^[0-9a-f-]{36}$/;
/** A stream's own id: made by the host's page when it starts sending (a reload or another device makes a new one). */
const SID_RE = /^[a-z0-9]{6,32}$/i;
/** Ids of the streams this one replaced: their late pieces are refused (the newest page wins). */
const RETIRED_KEEP = 5;

export type RelayState = {
  /** The newest piece. */
  seq: number;
  /** What the host's browser records — viewers open their player with it. */
  mime: string;
  /** The camera is on (off: the pieces show a dark picture, the sound goes on). */
  cam: boolean;
  /** «Pauza»: the host stopped for a moment — the pieces show a still card, no sound. */
  paused: boolean;
  /** The host's page is recording the stream (viewers see «Yozib olinmoqda»). */
  rec?: boolean;
  /** This stream's id (the host's page); a different one starts a new stream. */
  sid?: string | null;
  /** The streams this one replaced. */
  retired?: string[];
  /** When the newest piece arrived (server clock, ms). */
  at: number;
  /** When this stream's first piece arrived. */
  startedAt: number;
};

function dirOf(schoolId: string, kind: LiveKind, refId: string): string {
  if (!ID_RE.test(schoolId) || !ID_RE.test(refId)) throw badRequest('Efir topilmadi');
  return join(UPLOAD_ROOT, RELAY_DIR, `${schoolId}-${kind}-${refId}`);
}

async function writeAtomic(file: string, data: Buffer | string): Promise<void> {
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, file);
}

export async function relayState(schoolId: string, kind: LiveKind, refId: string): Promise<RelayState | null> {
  try {
    return JSON.parse(await readFile(join(dirOf(schoolId, kind, refId), 'state.json'), 'utf8')) as RelayState;
  } catch {
    return null;
  }
}

/**
 * The host's next piece. A piece from a new stream (the host reopened the page, or went on air from another
 * device: a new `sid`; without one, numbering that starts again from 0) begins it afresh — the old pieces
 * would play in the middle of it — and the replaced stream's late pieces are refused, so two open pages
 * never take turns. A piece that arrives a little late (uploads can overtake each other) is stored without
 * touching the state.
 */
export function relayPut(
  schoolId: string,
  kind: LiveKind,
  refId: string,
  piece: { seq: number; mime: string; cam: boolean; paused?: boolean; rec?: boolean; sid?: string | null; bytes: Buffer },
  now = Date.now(),
): Promise<RelayState> {
  // One room's pieces are stored one at a time (two uploads at once would write the state out of order).
  return serial(dirOf(schoolId, kind, refId), () => putPiece(schoolId, kind, refId, piece, now));
}

const queues = new Map<string, Promise<unknown>>();
function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => undefined);
  queues.set(key, tail);
  void tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  return run;
}

async function putPiece(
  schoolId: string,
  kind: LiveKind,
  refId: string,
  piece: { seq: number; mime: string; cam: boolean; paused?: boolean; rec?: boolean; sid?: string | null; bytes: Buffer },
  now: number,
): Promise<RelayState> {
  const { seq, mime, cam, bytes } = piece;
  const sid = piece.sid ?? null;
  if (!Number.isInteger(seq) || seq < 0 || seq > 10_000_000) throw badRequest('Bo‘lak raqami noto‘g‘ri');
  if (!MIME_RE.test(mime)) throw badRequest('Video turi noto‘g‘ri');
  if (sid !== null && !SID_RE.test(sid)) throw badRequest('Efir raqami noto‘g‘ri');
  if (!bytes.length) throw badRequest('Video bo‘lagi bo‘sh');
  if (bytes.length > RELAY_MAX_BYTES) throw badRequest('Video bo‘lagi juda katta');
  const dir = dirOf(schoolId, kind, refId);
  let prev = await relayState(schoolId, kind, refId);
  let retired = prev?.retired ?? [];
  if (sid && retired.includes(sid)) throw conflict('Efir boshqa oynada yoki qurilmada davom etmoqda', 'relay_replaced');
  const newStream = prev ? (sid && prev.sid ? sid !== prev.sid : (seq === 0 && prev.seq > 0) || seq < prev.seq - RELAY_KEEP) : false;
  if (prev && newStream) {
    await rm(dir, { recursive: true, force: true });
    if (prev.sid) retired = [prev.sid, ...retired.filter((x) => x !== prev?.sid)].slice(0, RETIRED_KEEP);
    prev = null;
  }
  await mkdir(dir, { recursive: true });
  if (prev && seq < prev.seq) {
    // Late (an upload overtaken by the next one): kept for viewers still behind, the state stays the newest's.
    if (seq > prev.seq - RELAY_KEEP) await writeAtomic(join(dir, `${seq}.bin`), bytes);
    return prev;
  }
  await writeAtomic(join(dir, `${seq}.bin`), bytes);
  const state: RelayState = {
    seq,
    mime,
    cam,
    paused: Boolean(piece.paused),
    rec: Boolean(piece.rec),
    sid,
    retired,
    at: now,
    startedAt: prev?.startedAt ?? now,
  };
  await writeAtomic(join(dir, 'state.json'), JSON.stringify(state));
  if (seq >= RELAY_KEEP) await rm(join(dir, `${seq - RELAY_KEEP}.bin`), { force: true });
  return state;
}

export async function relayPiece(schoolId: string, kind: LiveKind, refId: string, seq: number): Promise<Buffer | null> {
  if (!Number.isInteger(seq) || seq < 0) return null;
  try {
    return await readFile(join(dirOf(schoolId, kind, refId), `${seq}.bin`));
  } catch {
    return null;
  }
}

/** The room closed: its pieces go (and nobody's «may watch» is reused any more). */
export async function relayClear(schoolId: string, kind: LiveKind, refId: string): Promise<void> {
  const room = `|${kind}|${refId}`;
  for (const key of rights.keys()) if (key.endsWith(room)) rights.delete(key);
  await rm(dirOf(schoolId, kind, refId), { recursive: true, force: true });
}

/** How long a viewer's «may watch, on air» is reused for the pieces (each one would ask the database again). */
export const RELAY_RIGHTS_MS = 5000;
const rights = new Map<string, number>();

/**
 * A viewer asks for a piece every second or two: `check` (the same rights as entering the room) runs at most
 * every few seconds per person and room. Only a «yes» is reused — the end of the room is seen at once here
 * (relayClear), within a few seconds in another server process.
 */
export async function relayMayWatch(userId: string, kind: LiveKind, refId: string, check: () => Promise<boolean>, now = Date.now()): Promise<boolean> {
  const key = `${userId}|${kind}|${refId}`;
  if ((rights.get(key) ?? 0) > now) return true;
  const onAir = await check();
  if (onAir) {
    if (rights.size > 5000) rights.clear();
    rights.set(key, now + RELAY_RIGHTS_MS);
  } else rights.delete(key);
  return onAir;
}

/**
 * Rooms nobody has sent to for hours (a lesson left open past its time, a closed browser, a server restart in
 * the middle): their pieces go. Run by the hourly cleanup job.
 */
/** How many rooms the sweep would remove now (read only: the AI System Doctor's dry run). */
export async function relayStaleCount(maxIdleMs = 3 * 3_600_000, now = Date.now()): Promise<number> {
  const root = join(UPLOAD_ROOT, RELAY_DIR);
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return 0;
  }
  let stale = 0;
  for (const name of names) {
    const dir = join(root, name);
    const st = await stat(join(dir, 'state.json'))
      .catch(() => stat(dir))
      .catch(() => null);
    if (st && now - st.mtimeMs > maxIdleMs) stale++;
  }
  return stale;
}

export async function relaySweep(maxIdleMs = 3 * 3_600_000, now = Date.now()): Promise<number> {
  const root = join(UPLOAD_ROOT, RELAY_DIR);
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    const dir = join(root, name);
    try {
      const st = await stat(join(dir, 'state.json')).catch(() => stat(dir));
      if (now - st.mtimeMs > maxIdleMs) {
        await rm(dir, { recursive: true, force: true });
        removed++;
      }
    } catch {
      // removed meanwhile
    }
  }
  return removed;
}
