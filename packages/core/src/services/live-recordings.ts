/**
 * Recordings of live lessons and parents' meetings (docs/LIVE.md).
 *
 * The host's browser records what it sends (camera or screen, microphone; for meetings also the voices
 * of the parents who agreed) and uploads it in pieces while on air, so a closed tab loses at most the
 * last few seconds. When the host saves it, the server makes it playable: a seekable MP4 in high quality
 * and a standard-quality copy (360p) for viewers without Premium — with ffmpeg; without ffmpeg the file
 * is kept as the browser made it (one quality). Recordings are kept for the school's retention period
 * (school settings) and then deleted with their files. Who may watch which quality is decided by the
 * lesson's or the meeting's rules (services/recording-access.ts); every viewing is recorded.
 *
 * The kind-specific checks (is this person the host, is recording allowed) are made by the caller.
 */
import { spawn } from 'node:child_process';
import { appendFile, mkdir, rm, stat, truncate } from 'node:fs/promises';
import { join } from 'node:path';
import { and, asc, eq, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import { env } from '../config.js';
import { asPlatform, db, withSchool } from '../db/index.js';
import { files, liveRecordings, recordingViews, users } from '../db/schema.js';
import { AppError, badRequest, conflict, forbidden, isUniqueViolation, notFound } from '../lib/errors.js';
import { adoptFile, deleteStored, RECORDING_WORK_DIR } from '../lib/storage.js';
import { audit } from './audit.js';
import type { LiveKind } from './live.js';

export type Recording = typeof liveRecordings.$inferSelect;

/** One uploaded piece (about 5 seconds of video) at most this big. */
export const CHUNK_MAX_BYTES = 16 * 1024 * 1024;
/**
 * A recording nobody added to for this long (a piece arrives every few seconds): the host's page was closed
 * or lost its connection for good. What was uploaded is kept and made playable; nothing at all — deleted.
 */
export const STALE_RECORDING_MS = 30 * 60_000;
/** The standard-quality copy: this many lines (and never more than the original). */
export const SD_HEIGHT = 360;

const MIMES = ['video/webm', 'video/mp4'] as const;
export type RecordingMime = (typeof MIMES)[number];
export function recordingMime(raw: string): RecordingMime | null {
  const base = raw.split(';')[0]!.trim().toLowerCase();
  return (MIMES as readonly string[]).includes(base) ? (base as RecordingMime) : null;
}

const workPath = (id: string) => join(RECORDING_WORK_DIR, `${id}.part`);
const maxBytes = () => env.RECORDING_MAX_MB * 1024 * 1024;

/** The open recording of a lesson or meeting, if any (one at a time). */
export async function openRecording(kind: LiveKind, refId: string): Promise<Recording | null> {
  const row = await db.query.liveRecordings.findFirst({ where: and(eq(liveRecordings.kind, kind), eq(liveRecordings.refId, refId), eq(liveRecordings.status, 'recording')) });
  return row ?? null;
}

/** The host starts recording (the caller checked they host it and that recording is allowed). */
export async function startRecording(actorId: string, kind: LiveKind, refId: string, mimeRaw: string, notice: string | null): Promise<Recording> {
  const mime = recordingMime(mimeRaw);
  if (!mime) throw badRequest('Yozuv formati qo‘llab-quvvatlanmaydi (WebM yoki MP4)', 'bad_mime');
  const open = await openRecording(kind, refId);
  if (open) {
    if (open.createdBy !== actorId) throw conflict('Bu efir allaqachon yozib olinmoqda', 'already_recording');
    // The same host's page came back (or restarted its recorder). A new recorder makes a new file (a WebM
    // stream cannot be continued), so what was uploaded so far is kept as its own part.
    await finishRecording(actorId, open.id, { keep: true, durationSec: null });
  }
  await mkdir(RECORDING_WORK_DIR, { recursive: true });
  const row = await db
    .transaction(async (tx) => {
      const [r] = await tx.insert(liveRecordings).values({ kind, refId, createdBy: actorId, mime, notice }).returning();
      await audit(tx, actorId, 'recording.start', `${kind}`, refId, { recordingId: r!.id });
      return r!;
    })
    .catch((err: unknown) => {
      // Another host started at the same moment (one recording at a time, a unique index).
      if (isUniqueViolation(err)) throw conflict('Bu efir allaqachon yozib olinmoqda', 'already_recording');
      throw err;
    });
  await appendFile(workPath(row.id), Buffer.alloc(0));
  return row;
}

// One append at a time per recording (pieces arrive in order; a retried piece must not be written twice).
const locks = new Map<string, Promise<unknown>>();
function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  locks.set(key, next);
  return next.finally(() => {
    if (locks.get(key) === next) locks.delete(key);
  });
}

async function ownOpen(actorId: string, id: string): Promise<Recording> {
  const r = await db.query.liveRecordings.findFirst({ where: eq(liveRecordings.id, id) });
  if (!r) throw notFound('Yozuv topilmadi');
  if (r.createdBy !== actorId) throw forbidden();
  return r;
}

/**
 * Piece number `seq` (0, 1, 2…). A piece already received is acknowledged again (a retry after a lost
 * answer); a piece out of order is refused with the number expected, so the browser resends from there.
 */
export function appendChunk(actorId: string, id: string, seq: number, body: Buffer): Promise<{ nextSeq: number; bytes: number }> {
  return serial(id, async () => {
    const r = await ownOpen(actorId, id);
    if (r.status !== 'recording') throw conflict('Yozuv yakunlangan', 'recording_closed');
    if (!Number.isSafeInteger(seq) || seq < 0) throw badRequest('Bo‘lak raqami noto‘g‘ri');
    if (seq < r.chunks) return { nextSeq: r.chunks, bytes: r.bytes };
    if (seq > r.chunks) throw new AppError(409, 'chunk_out_of_order', `Kutilgan bo‘lak: ${r.chunks}`, { nextSeq: r.chunks });
    if (body.length === 0) throw badRequest('Bo‘lak bo‘sh');
    if (body.length > CHUNK_MAX_BYTES) throw new AppError(413, 'chunk_too_large', 'Bo‘lak juda katta');
    if (r.bytes + body.length > maxBytes())
      throw new AppError(413, 'recording_too_large', `Yozuv juda katta (eng ko‘pi ${env.RECORDING_MAX_MB} MB). Yozib olish to‘xtatildi — saqlangan qismini saqlashingiz mumkin.`);
    // Only what the database counts is kept: bytes of an earlier try whose save failed are cut first.
    await truncate(workPath(id), r.bytes);
    await appendFile(workPath(id), body);
    const [u] = await db
      .update(liveRecordings)
      .set({ chunks: seq + 1, bytes: sql`${liveRecordings.bytes} + ${body.length}`, updatedAt: new Date() })
      .where(and(eq(liveRecordings.id, id), eq(liveRecordings.chunks, seq)))
      .returning({ chunks: liveRecordings.chunks, bytes: liveRecordings.bytes });
    return { nextSeq: u?.chunks ?? seq + 1, bytes: u?.bytes ?? r.bytes + body.length };
  });
}

/**
 * The host stops: keep → the recording is made playable in the background; discard → deleted now.
 * Returns the recording (status 'processing' or 'deleted').
 */
export function finishRecording(actorId: string, id: string, input: { keep: boolean; durationSec?: number | null; width?: number | null; height?: number | null }): Promise<Recording> {
  return serial(id, async () => {
    const r = await ownOpen(actorId, id);
    if (r.status !== 'recording') return r;
    const now = new Date();
    if (!input.keep || r.bytes === 0) {
      await rm(workPath(id), { force: true });
      const [d] = await db.update(liveRecordings).set({ status: 'deleted', endedAt: now, updatedAt: now }).where(eq(liveRecordings.id, id)).returning();
      await audit(db, actorId, 'recording.discard', r.kind, r.refId, { recordingId: id });
      return d!;
    }
    // The length the browser measured; without it (a part closed by the server when the host came back on
    // another page) the time from the start to the last piece received. Replaced by ffprobe's where ffmpeg runs.
    const told = input.durationSec && Number.isFinite(input.durationSec) ? input.durationSec : (r.updatedAt.getTime() - r.startedAt.getTime()) / 1000;
    const duration = told > 0 ? Math.max(1, Math.min(Math.round(told), 24 * 3600)) : null;
    // The picture's size as recorded (shown as the quality where the server cannot probe the file).
    const dim = (x: number | null | undefined) => (x && Number.isFinite(x) && x >= 16 && x <= 8192 ? Math.round(x) : null);
    const [d] = await db
      .update(liveRecordings)
      .set({ status: 'processing', endedAt: now, durationSec: duration, width: dim(input.width), height: dim(input.height), updatedAt: now })
      .where(eq(liveRecordings.id, id))
      .returning();
    await audit(db, actorId, 'recording.save', r.kind, r.refId, { recordingId: id, bytes: r.bytes });
    return d!;
  });
}

// ---------------------------------------------------------------- making it playable

/** Whether ffmpeg and ffprobe run — checked once per program path (FFMPEG_PATH, or the one on PATH). */
const ffmpegChecked = new Map<string, Promise<boolean>>();
const ffmpegBin = () => env.FFMPEG_PATH || 'ffmpeg';
const ffprobeBin = () => (env.FFMPEG_PATH ? env.FFMPEG_PATH.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1') : 'ffprobe');

function run(bin: string, args: string[], timeoutMs: number): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      resolve({ code: -1, out: '', err: String(e) });
      return;
    }
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout?.on('data', (d: Buffer) => {
      if (out.length < 200_000) out += d.toString();
    });
    child.stderr?.on('data', (d: Buffer) => {
      err = (err + d.toString()).slice(-4000);
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, out, err: String(e) });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, out, err });
    });
  });
}

/** Whether ffmpeg (and ffprobe) can be run here — checked once. */
export function ffmpegAvailable(): Promise<boolean> {
  const bin = ffmpegBin();
  let checked = ffmpegChecked.get(bin);
  if (!checked) {
    checked = Promise.all([run(bin, ['-version'], 10_000), run(ffprobeBin(), ['-version'], 10_000)]).then(([a, b]) => a.code === 0 && b.code === 0);
    ffmpegChecked.set(bin, checked);
  }
  return checked;
}

type Probe = { durationSec: number | null; width: number | null; height: number | null; vcodec: string | null; acodec: string | null };

async function probe(path: string): Promise<Probe> {
  const r = await run(ffprobeBin(), ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height', '-of', 'json', path], 60_000);
  if (r.code !== 0) return { durationSec: null, width: null, height: null, vcodec: null, acodec: null };
  const j = JSON.parse(r.out || '{}') as { format?: { duration?: string }; streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number }[] };
  const v = j.streams?.find((s) => s.codec_type === 'video');
  const a = j.streams?.find((s) => s.codec_type === 'audio');
  const d = Number(j.format?.duration);
  return { durationSec: Number.isFinite(d) && d > 0 ? Math.round(d) : null, width: v?.width ?? null, height: v?.height ?? null, vcodec: v?.codec_name ?? null, acodec: a?.codec_name ?? null };
}

/** Hours of video take minutes to convert; the limit only stops a stuck run. */
const CONVERT_TIMEOUT_MS = 3 * 3_600_000;

async function makePlayable(src: string, id: string): Promise<{ hq: string; hqMime: string; sd: string | null; probe: Probe }> {
  const p = await probe(src);
  const hq = join(RECORDING_WORK_DIR, `${id}.hq.mp4`);
  // H.264 from the browser is only re-packed (fast); VP8/VP9 is converted so every phone can play it.
  const copyVideo = p.vcodec === 'h264';
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-fflags', '+genpts', '-i', src];
  if (copyVideo) args.push('-c:v', 'copy');
  else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-maxrate', '4M', '-bufsize', '8M', '-pix_fmt', 'yuv420p');
  args.push(...(p.acodec ? ['-c:a', 'aac', '-b:a', '128k'] : ['-an']), '-movflags', '+faststart', hq);
  const a = await run(ffmpegBin(), args, CONVERT_TIMEOUT_MS);
  if (a.code !== 0) throw new Error(`ffmpeg (yuqori sifat): ${a.err.slice(-300)}`);
  const out = await probe(hq);
  let sd: string | null = null;
  if ((out.height ?? 0) > SD_HEIGHT) {
    sd = join(RECORDING_WORK_DIR, `${id}.sd.mp4`);
    const b = await run(
      ffmpegBin(),
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        hq,
        '-vf',
        `scale=-2:${SD_HEIGHT}`,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '28',
        '-pix_fmt',
        'yuv420p',
        ...(out.acodec ? ['-c:a', 'aac', '-b:a', '64k'] : ['-an']),
        '-movflags',
        '+faststart',
        sd,
      ],
      CONVERT_TIMEOUT_MS,
    );
    if (b.code !== 0) {
      console.error('[recordings] standard copy not made:', b.err.slice(-200));
      await rm(sd, { force: true });
      sd = null;
    }
  }
  return { hq, hqMime: 'video/mp4', sd, probe: { ...out, durationSec: out.durationSec ?? p.durationSec } };
}

async function retentionDays(kind: LiveKind): Promise<number> {
  const s = await db.query.schoolSettings.findFirst({ columns: { lessonRecordingDays: true, meetingRecordingDays: true } });
  // A broadcast of the administration is kept like a lesson's recording.
  return kind === 'meeting' ? (s?.meetingRecordingDays ?? 60) : (s?.lessonRecordingDays ?? 90);
}

type ReadyHook = (r: Recording) => Promise<void>;
const readyHooks: Partial<Record<LiveKind, ReadyHook>> = {};
/** The lesson and meeting modules tell their audience when a recording is ready. */
export function onRecordingReady(kind: LiveKind, hook: ReadyHook) {
  readyHooks[kind] = hook;
}

// Recordings being made playable in this process: the save request starts it at once and the background
// job picks up what is left (after a restart) — never both for the same recording (the API server is one process).
const inFlight = new Set<string>();

/** Makes one saved recording playable (in its school). Safe to call again after a restart. */
export async function processRecording(id: string): Promise<Recording | null> {
  if (inFlight.has(id)) return null;
  inFlight.add(id);
  try {
    return await processNow(id);
  } finally {
    inFlight.delete(id);
  }
}

async function processNow(id: string): Promise<Recording | null> {
  const r = await db.query.liveRecordings.findFirst({ where: eq(liveRecordings.id, id) });
  if (!r || r.status !== 'processing') return r ?? null;
  const src = workPath(id);
  const made: string[] = [];
  try {
    await stat(src);
    let hqPath = src;
    let hqMime: string = r.mime;
    let sdPath: string | null = null;
    let info: Probe = { durationSec: r.durationSec, width: null, height: null, vcodec: null, acodec: null };
    if (await ffmpegAvailable()) {
      const m = await makePlayable(src, id);
      hqPath = m.hq;
      hqMime = m.hqMime;
      sdPath = m.sd;
      info = m.probe;
      made.push(m.hq, ...(m.sd ? [m.sd] : []));
    }
    const stored = await adoptFile(hqPath);
    const storedSd = sdPath ? await adoptFile(sdPath) : null;
    const name = (q: string) => `${r.kind === 'lesson' ? 'dars' : r.kind === 'meeting' ? 'majlis' : 'efir'}-yozuvi${q}.${hqMime === 'video/mp4' ? 'mp4' : 'webm'}`;
    const days = await retentionDays(r.kind);
    const endedAt = r.endedAt ?? new Date();
    const done = await db.transaction(async (tx) => {
      const [hqFile] = await tx
        .insert(files)
        .values({ kind: 'live_recording', ownerId: r.createdBy, originalName: name(''), mime: hqMime, sizeBytes: Math.min(stored.size, 2_147_483_647), sha256: stored.sha256, storageKey: stored.key })
        .returning({ id: files.id });
      const sdFile = storedSd
        ? (
            await tx
              .insert(files)
              .values({ kind: 'live_recording', ownerId: r.createdBy, originalName: name('-360p'), mime: 'video/mp4', sizeBytes: storedSd.size, sha256: storedSd.sha256, storageKey: storedSd.key })
              .returning({ id: files.id })
          )[0]
        : null;
      const [u] = await tx
        .update(liveRecordings)
        .set({
          status: 'ready',
          fileId: hqFile!.id,
          sdFileId: sdFile?.id ?? null,
          durationSec: info.durationSec ?? r.durationSec,
          width: info.width ?? r.width,
          height: info.height ?? r.height,
          retainUntil: new Date(endedAt.getTime() + days * 86_400_000),
          error: null,
          updatedAt: new Date(),
        })
        .where(and(eq(liveRecordings.id, id), eq(liveRecordings.status, 'processing')))
        .returning();
      return u ?? null;
    });
    if (hqPath !== src) await rm(src, { force: true });
    if (done) await readyHooks[done.kind]?.(done).catch((err) => console.error('[recordings] notice failed:', err instanceof Error ? err.message : err));
    return done;
  } catch (err) {
    for (const f of made) await rm(f, { force: true }).catch(() => undefined);
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    console.error('[recordings] processing failed:', message);
    const [u] = await db.update(liveRecordings).set({ status: 'failed', error: message, updatedAt: new Date() }).where(eq(liveRecordings.id, id)).returning();
    return u ?? null;
  }
}

/**
 * Background job (every school, platform mode to find them): saved recordings waiting to be made
 * playable, recordings abandoned while uploading, and recordings past their retention — deleted.
 */
export async function runRecordingJobs(now = new Date()): Promise<{ processed: number; abandoned: number; deleted: number }> {
  const waiting = await asPlatform(() =>
    db.select({ id: liveRecordings.id, schoolId: liveRecordings.schoolId }).from(liveRecordings).where(eq(liveRecordings.status, 'processing')).orderBy(asc(liveRecordings.endedAt)).limit(3),
  );
  let processed = 0;
  for (const w of waiting) {
    if (await withSchool(w.schoolId, () => processRecording(w.id))) processed++;
  }
  const cutoff = new Date(now.getTime() - STALE_RECORDING_MS);
  const stale = await asPlatform(() =>
    db
      .update(liveRecordings)
      .set({ status: sql`case when ${liveRecordings.bytes} > 0 then 'processing' else 'deleted' end::live_recording_status`, endedAt: sql`${liveRecordings.updatedAt}`, updatedAt: now })
      .where(and(eq(liveRecordings.status, 'recording'), lt(liveRecordings.updatedAt, cutoff)))
      .returning({ id: liveRecordings.id, status: liveRecordings.status }),
  );
  for (const s of stale) if (s.status === 'deleted') await rm(workPath(s.id), { force: true });
  const expired = await asPlatform(() =>
    db
      .select({ id: liveRecordings.id, fileId: liveRecordings.fileId, sdFileId: liveRecordings.sdFileId })
      .from(liveRecordings)
      .where(and(inArray(liveRecordings.status, ['ready', 'failed']), isNotNull(liveRecordings.retainUntil), lt(liveRecordings.retainUntil, now))),
  );
  for (const e of expired) await asPlatform(() => deleteRecordingFiles(e.id, 'Saqlash muddati tugadi'));
  return { processed, abandoned: stale.length, deleted: expired.length };
}

/** Deletes a recording's files (disk and rows); the row stays as «deleted» for the history. */
async function deleteRecordingFiles(id: string, reason: string): Promise<void> {
  const r = await db.query.liveRecordings.findFirst({ where: eq(liveRecordings.id, id) });
  if (!r) return;
  const ids = [r.fileId, r.sdFileId].filter((x): x is string => Boolean(x));
  const keys = await db.transaction(async (tx) => {
    await tx.update(liveRecordings).set({ status: 'deleted', fileId: null, sdFileId: null, error: reason, updatedAt: new Date() }).where(eq(liveRecordings.id, id));
    if (!ids.length) return [];
    const rows = await tx.delete(files).where(inArray(files.id, ids)).returning({ key: files.storageKey });
    return rows.map((x) => x.key);
  });
  for (const k of keys) await deleteStored(k);
  await rm(workPath(id), { force: true });
}

/** The host (or an administrator) deletes a recording now. */
export async function deleteRecording(actorId: string, id: string): Promise<void> {
  const r = await db.query.liveRecordings.findFirst({ where: eq(liveRecordings.id, id) });
  if (!r) throw notFound('Yozuv topilmadi');
  await deleteRecordingFiles(id, 'O‘chirildi');
  await audit(db, actorId, 'recording.delete', r.kind, r.refId, { recordingId: id });
}

// ---------------------------------------------------------------- reading

export async function getRecording(id: string): Promise<Recording> {
  const r = await db.query.liveRecordings.findFirst({ where: eq(liveRecordings.id, id) });
  if (!r) throw notFound('Yozuv topilmadi');
  return r;
}

/** The newest recordings of a lesson or meeting (not deleted ones), newest first. */
export async function recordingsOf(kind: LiveKind, refId: string): Promise<Recording[]> {
  return db
    .select()
    .from(liveRecordings)
    .where(and(eq(liveRecordings.kind, kind), eq(liveRecordings.refId, refId), sql`${liveRecordings.status} <> 'deleted'`))
    .orderBy(sql`${liveRecordings.startedAt} desc`);
}

/** What the pages show about a recording (no storage details). */
export function presentRecording(r: Recording, sizes?: { hq: number | null; sd: number | null }) {
  return {
    id: r.id,
    title: r.title,
    essential: r.essential,
    status: r.status,
    /** Bytes of the playable files (high quality, the 360p copy) once ready; while recording, what was uploaded. */
    sizeBytes: sizes?.hq ?? (r.status === 'recording' || r.status === 'processing' ? r.bytes : null),
    sdSizeBytes: sizes?.sd ?? null,
    durationSec: r.durationSec,
    width: r.width,
    height: r.height,
    hasSd: Boolean(r.sdFileId),
    startedAt: r.startedAt,
    endedAt: r.endedAt,
    retainUntil: r.retainUntil,
    error: r.status === 'failed' ? r.error : null,
  };
}

/** Sizes of the recordings' playable files, in one query. */
export async function recordingSizes(list: Recording[]): Promise<Map<string, { hq: number | null; sd: number | null }>> {
  const ids = [...new Set(list.flatMap((r) => [r.fileId, r.sdFileId]).filter((x): x is string => Boolean(x)))];
  const rows = ids.length ? await db.select({ id: files.id, size: files.sizeBytes }).from(files).where(inArray(files.id, ids)) : [];
  const size = new Map(rows.map((f) => [f.id, Number(f.size)]));
  return new Map(list.map((r) => [r.id, { hq: r.fileId ? (size.get(r.fileId) ?? null) : null, sd: r.sdFileId ? (size.get(r.sdFileId) ?? null) : null }]));
}

/** The file of one quality ('sd' falls back to nothing when there is no standard copy). */
export async function recordingFile(r: Recording, quality: 'hq' | 'sd') {
  const fileId = quality === 'hq' ? r.fileId : r.sdFileId;
  if (r.status !== 'ready' || !fileId) throw notFound(quality === 'sd' ? 'Standart sifatdagi nusxa yo‘q' : 'Yozuv hali tayyor emas');
  const file = await db.query.files.findFirst({ where: eq(files.id, fileId) });
  if (!file) throw notFound('Yozuv topilmadi');
  return file;
}

// ---------------------------------------------------------------- who watched

/**
 * A player's report (about every 15 s and at the end): seconds actually played since the last report
 * (at most 30 counted per report), the furthest point, whether it ended. Returns the viewing's totals.
 */
export async function recordViewing(userId: string, r: Recording, input: { viewId?: string | null; deltaSec: number; positionSec: number; ended?: boolean; quality: 'hq' | 'sd' }) {
  const delta = Math.max(0, Math.min(30, Math.round(input.deltaSec || 0)));
  const pos = Math.max(0, Math.round(input.positionSec || 0));
  const now = new Date();
  const duration = r.durationSec ?? 0;
  let view = input.viewId
    ? await db.query.recordingViews.findFirst({ where: and(eq(recordingViews.id, input.viewId), eq(recordingViews.userId, userId), eq(recordingViews.recordingId, r.id)) })
    : undefined;
  if (!view) {
    const [v] = await db.insert(recordingViews).values({ recordingId: r.id, userId, quality: input.quality }).returning();
    view = v!;
  }
  const watched = view.watchedSec + delta;
  const completed = view.completedAt ?? (input.ended || (duration > 0 && watched >= duration * 0.9) ? now : null);
  const [u] = await db
    .update(recordingViews)
    .set({ watchedSec: watched, maxPositionSec: Math.max(view.maxPositionSec, pos), lastSeenAt: now, completedAt: completed })
    .where(eq(recordingViews.id, view.id))
    .returning();
  return { viewId: u!.id, watchedSec: u!.watchedSec, completed: Boolean(u!.completedAt) };
}

/** Viewing totals per person (the host's list). */
export async function viewsOf(recordingId: string) {
  return db
    .select({
      userId: recordingViews.userId,
      fullName: users.fullName,
      firstAt: sql<Date>`min(${recordingViews.startedAt})`,
      lastAt: sql<Date>`max(${recordingViews.lastSeenAt})`,
      watchedSec: sql<number>`sum(${recordingViews.watchedSec})::int`,
      completed: sql<boolean>`bool_or(${recordingViews.completedAt} is not null)`,
    })
    .from(recordingViews)
    .innerJoin(users, eq(users.id, recordingViews.userId))
    .where(eq(recordingViews.recordingId, recordingId))
    .groupBy(recordingViews.userId, users.fullName);
}

/** One person's viewing of one recording, all their sessions together. */
export async function viewerTotals(recordingId: string, userId: string): Promise<{ watchedSec: number; completed: boolean }> {
  const [t] = await db
    .select({ watchedSec: sql<number>`coalesce(sum(${recordingViews.watchedSec}), 0)::int`, completed: sql<boolean>`coalesce(bool_or(${recordingViews.completedAt} is not null), false)` })
    .from(recordingViews)
    .where(and(eq(recordingViews.recordingId, recordingId), eq(recordingViews.userId, userId)));
  return { watchedSec: Number(t?.watchedSec ?? 0), completed: Boolean(t?.completed) };
}

/** Has this person really watched (at least a minute, or half of a shorter recording, or to the end)? */
export function watchedEnough(r: Recording, watchedSec: number, completed: boolean): boolean {
  const need = Math.min(60, Math.max(10, Math.round((r.durationSec ?? 120) / 2)));
  return completed || watchedSec >= need;
}
