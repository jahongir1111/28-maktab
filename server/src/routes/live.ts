import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { requireSchoolId, withSchool } from '@m28/core/db/index.js';
import { AppError, badRequest, forbidden } from '@m28/core/lib/errors.js';
import { idParam, isoDate, parse, uuid } from '@m28/core/lib/validate.js';
import { env } from '../config.js';
import * as recs from '@m28/core/services/live-recordings.js';
import * as manage from '@m28/core/services/recording-manage.js';
import { checkToken, handleLiveWebhook, liveMode, type LiveKind } from '@m28/core/services/live.js';
import * as relay from '@m28/core/services/live-relay.js';
import * as meetings from '@m28/core/services/meetings.js';
import * as broadcasts from '@m28/core/services/broadcasts.js';
import * as lessons from '@m28/core/services/online-lessons.js';
import { recordingAccess, type Quality } from '@m28/core/services/recording-access.js';
import type { Actor } from '@m28/core/services/access.js';
import { createSession, requireRole, requireUser } from '../auth/session.js';
import { issueFileTicket, userFromFileTicket, VIDEO_TICKET_TTL_MS } from '../http/file-tickets.js';
import { sendRanged } from '../http/send-ranged.js';

/** The app's web view stays signed in for a live room this long (a lesson or a meeting and more). */
const LIVE_VIEW_SESSION_MS = 6 * 3_600_000;

const kindParam = z.enum(['lesson', 'meeting', 'broadcast']);
const mimeBody = z.object({ mime: z.string().trim().min(5).max(100) });
const meetingBody = z.object({
  date: isoDate,
  time: z.string().regex(/^\d{2}:\d{2}$/, 'Vaqt SS:DD ko‘rinishida bo‘lsin'),
  durationMin: z.number().int().min(15).max(240).optional(),
  topic: z.string().trim().min(3, 'Mavzu kamida 3 belgi').max(200),
  agenda: z.string().max(2000).nullable().optional(),
  recordingPlanned: z.boolean().optional(),
});

const instantBody = z.object({
  assignmentId: uuid,
  title: z.string().max(200).nullable().optional(),
  durationMin: z.number().int().min(10).max(240).optional(),
  extraAssignmentIds: z.array(uuid).max(8).optional(),
});

/** A lesson's or meeting's recordings with what this person may do with each (not-ready ones only for its hosts). */
async function withAccess(me: Actor, list: recs.Recording[]) {
  const items = [];
  const sizes = await recs.recordingSizes(list);
  for (const r of list) {
    // Not allowed (e.g. narrowed to another group): left out of the list.
    const access = await recordingAccess(me, r).catch(() => null);
    if (access) items.push({ ...recs.presentRecording(r, sizes.get(r.id)), access });
  }
  return items;
}

/** The quality to play: the one asked for when allowed, otherwise the best allowed — or a clear refusal. */
function pickQuality(access: Awaited<ReturnType<typeof recordingAccess>>, asked: Quality | undefined): Quality {
  if (asked && access.qualities.includes(asked)) return asked;
  if (asked === 'hq' && access.qualities.includes('sd')) {
    throw new AppError(402, 'premium_required', 'Yuqori sifat Premium obunada ochiladi. Standart sifatda (360p) ko‘rishingiz mumkin.');
  }
  const best = access.qualities[0];
  if (!best) throw new AppError(access.premiumNeeded ? 402 : 404, access.premiumNeeded ? 'premium_required' : 'not_ready', access.reason ?? 'Yozuv hali tayyor emas');
  return best;
}

/**
 * Live lessons and parents' meetings on the platform (docs/LIVE.md): going on air, entering the room
 * (a short-lived LiveKit token, signed here after the role and the class are checked), presence,
 * recordings (uploaded in order while on air, made playable here, watched with Premium rules) and the
 * app's way in (a one-time ticket that signs its web view in).
 */
export async function liveRoutes(app: FastifyInstance) {
  // Recording pieces arrive as raw bytes; LiveKit's webhook as signed JSON text.
  app.addContentTypeParser(['application/octet-stream', 'video/webm', 'video/mp4'], { parseAs: 'buffer', bodyLimit: recs.CHUNK_MAX_BYTES + 1024 }, (_req, body, done) => done(null, body));
  app.addContentTypeParser('application/webhook+json', { parseAs: 'string', bodyLimit: 1024 * 1024 }, (_req, body, done) => done(null, body));

  app.get('/api/live/status', async (request) => {
    requireUser(request);
    // Live video always runs: LiveKit when it is set up, otherwise through this website (live-relay.ts).
    return {
      configured: true,
      mode: liveMode(),
      message: null,
      recording: { maxMb: env.RECORDING_MAX_MB, converts: await recs.ffmpegAvailable() },
    };
  });

  // ---------------------------------------------------------------- live video through the website (no LiveKit)
  // The host uploads its camera in ~2-second pieces; viewers read the state and the pieces in order
  // (packages/core/src/services/live-relay.ts). Every request checks the same rights as entering the room.
  // Shared hosting counts requests being served at once, so nothing waits long here: a viewer asks for the
  // next piece about when it is due (the answer says how old the newest one is) and is told «not yet» at once.
  const relayParams = z.object({ kind: kindParam, id: uuid });
  const relayPieceParams = relayParams.extend({ seq: z.coerce.number().int().min(0).max(10_000_000) });
  const relayHost = async (me: Actor, kind: LiveKind, id: string) => {
    if (liveMode() !== 'relay') throw new AppError(409, 'livekit_mode', 'Efir LiveKit orqali ishlayapti');
    if (kind === 'lesson') await lessons.assertCanRecordLesson(me, id);
    else if (kind === 'meeting') await meetings.assertMeetingHostOnAir(me, id);
    else await broadcasts.assertBroadcastHostOnAir(me, id);
  };
  // A viewer asks every second or two: a «yes» (may watch, on air) is reused for a few seconds.
  const relayViewer = (me: Actor, kind: LiveKind, id: string): Promise<boolean> =>
    relay.relayMayWatch(me.id, kind, id, () => (kind === 'lesson' ? lessons.canWatchLiveLesson(me, id) : kind === 'meeting' ? meetings.canWatchMeeting(me, id) : broadcasts.canWatchBroadcast(me, id)));
  const relayHints = (reply: FastifyReply, st: relay.RelayState | null, seq: number) => {
    reply.header('x-relay-latest', String(st?.seq ?? -1));
    // Which stream the pieces now belong to (a new one when the host reopened the page or moved to another device).
    if (st?.sid) reply.header('x-relay-sid', st.sid);
    // How long ago the newest piece arrived (the server's clock only): the next one is due ~2 s after it.
    reply.header('x-relay-age', String(st && st.seq === seq ? Math.max(0, Date.now() - st.at) : 99_999));
  };

  app.post('/api/live/relay/:kind/:id/:seq', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireUser(request);
    const { kind, id, seq } = parse(relayPieceParams, request.params);
    await relayHost(me, kind, id);
    if (!Buffer.isBuffer(request.body)) throw badRequest('Video bo‘lagi kelmadi');
    const q = request.query as { mime?: string; cam?: string; paused?: string; rec?: string; sid?: string };
    const state = await relay.relayPut(requireSchoolId(), kind, id, {
      seq,
      mime: String(q.mime ?? ''),
      cam: q.cam !== '0',
      paused: q.paused === '1',
      rec: q.rec === '1',
      sid: q.sid ? String(q.sid) : null,
      bytes: request.body,
    });
    return { ok: true, seq: state.seq };
  });

  app.get('/api/live/relay/:kind/:id/state', async (request, reply) => {
    const me = requireUser(request);
    const { kind, id } = parse(relayParams, request.params);
    const onAir = await relayViewer(me, kind, id);
    const st = onAir ? await relay.relayState(requireSchoolId(), kind, id) : null;
    reply.header('cache-control', 'no-store');
    const state = st ? { seq: st.seq, mime: st.mime, cam: st.cam, paused: st.paused, rec: Boolean(st.rec), sid: st.sid ?? null, at: st.at, startedAt: st.startedAt } : null;
    return { onAir, state, stale: st ? Date.now() - st.at > relay.RELAY_STALE_MS : false, keep: relay.RELAY_KEEP, age: st ? Math.max(0, Date.now() - st.at) : null };
  });

  // One piece. Not there yet: «204» at once (a short wait only for the very next one, which is due any moment).
  app.get('/api/live/relay/:kind/:id/:seq', async (request, reply) => {
    const me = requireUser(request);
    const { kind, id, seq } = parse(relayPieceParams, request.params);
    if (!(await relayViewer(me, kind, id))) throw new AppError(409, 'live_ended', 'Efir tugagan');
    const schoolId = requireSchoolId();
    let piece = await relay.relayPiece(schoolId, kind, id, seq);
    let st = await relay.relayState(schoolId, kind, id);
    for (let i = 0; !piece && st && seq === st.seq + 1 && i < 4; i++) {
      await new Promise((r) => setTimeout(r, 200));
      piece = await relay.relayPiece(schoolId, kind, id, seq);
      if (!piece) st = await relay.relayState(schoolId, kind, id);
    }
    reply.header('cache-control', 'no-store');
    if (!piece) {
      relayHints(reply, st, seq);
      return reply.code(204).send();
    }
    if (seq !== st?.seq) st = await relay.relayState(schoolId, kind, id);
    relayHints(reply, st, seq);
    reply.type('application/octet-stream');
    return piece;
  });

  // ---------------------------------------------------------------- live lessons

  /** «Hozir jonli efir»: a lesson starting now on the server's clock, on air at once (or the one already on air). */
  app.post('/api/lessons/live-now', { config: { rateLimit: { max: 10, timeWindow: '5 minutes' } } }, async (request, reply) => {
    const me = requireRole(request, 'teacher');
    const body = parse(instantBody, request.body);
    const res = await lessons.startInstantLiveLesson(me, body);
    reply.code(res.resumed ? 200 : 201);
    return res;
  });
  app.post('/api/lessons/:id/live/start', { config: { rateLimit: { max: 20, timeWindow: '5 minutes' } } }, async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    return lessons.startLiveLesson(me, id);
  });
  app.post('/api/lessons/:id/live/end', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    await lessons.endLiveLesson(me, id);
    return { ok: true };
  });
  app.post('/api/lessons/:id/live/join', { config: { rateLimit: { max: 30, timeWindow: '5 minutes' } } }, async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    return lessons.joinLiveLesson(me, id);
  });
  app.post('/api/lessons/:id/live/presence', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    return lessons.liveLessonPresence(me, id);
  });
  app.get('/api/lessons/:id/live/attendance', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    return { items: await lessons.liveLessonAttendance(me, id) };
  });
  app.get('/api/lessons/:id/recordings', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    await lessons.lessonRecordings(me, id); // may this person see the lesson at all
    return { items: await withAccess(me, await recs.recordingsOf('lesson', id)) };
  });
  app.post('/api/lessons/:id/recordings', async (request) => {
    const me = requireRole(request, 'teacher');
    const { id } = parse(idParam, request.params);
    const { mime } = parse(mimeBody, request.body);
    await lessons.assertCanRecordLesson(me, id);
    const r = await recs.startRecording(me.id, 'lesson', id, mime, null);
    return { id: r.id, nextSeq: r.chunks, chunkMaxBytes: recs.CHUNK_MAX_BYTES, maxMb: env.RECORDING_MAX_MB };
  });

  // ---------------------------------------------------------------- parents' meetings

  app.get('/api/meetings', async (request) => {
    const me = requireUser(request);
    const q = parse(z.object({ scope: z.enum(['upcoming', 'past', 'all']).optional() }), request.query);
    return meetings.listMeetings(me, { scope: q.scope ?? 'upcoming' });
  });
  app.get('/api/meetings/classes', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    return meetings.hostableClasses(me);
  });
  app.post('/api/meetings', { config: { rateLimit: { max: 30, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const body = parse(meetingBody.extend({ classId: uuid }), request.body);
    return meetings.createMeeting(me, body);
  });
  app.get('/api/meetings/:id', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const m = await meetings.getMeeting(me, id);
    return {
      ...m,
      recordings: await withAccess(
        me,
        (await recs.recordingsOf('meeting', id)).filter((r) => m.role === 'host' || r.status === 'ready'),
      ),
    };
  });
  app.put('/api/meetings/:id', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    await meetings.updateMeeting(me, id, parse(meetingBody, request.body));
    return { ok: true };
  });
  app.post('/api/meetings/:id/cancel', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const { reason } = parse(z.object({ reason: z.string().max(300).nullable().optional() }), request.body ?? {});
    await meetings.cancelMeeting(me, id, reason);
    return { ok: true };
  });
  app.post('/api/meetings/:id/rsvp', { config: { rateLimit: { max: 30, timeWindow: '5 minutes' } } }, async (request) => {
    const me = requireRole(request, 'parent');
    const { id } = parse(idParam, request.params);
    const { rsvp } = parse(z.object({ rsvp: z.enum(['going', 'busy']) }), request.body);
    return meetings.rsvpMeeting(me, id, rsvp);
  });
  app.post('/api/meetings/:id/start', { config: { rateLimit: { max: 20, timeWindow: '5 minutes' } } }, async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    return meetings.startMeeting(me, id);
  });
  app.post('/api/meetings/:id/end', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    await meetings.endMeeting(me, id);
    return { ok: true };
  });
  app.post('/api/meetings/:id/join', { config: { rateLimit: { max: 30, timeWindow: '5 minutes' } } }, async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const { consentRecording } = parse(z.object({ consentRecording: z.boolean().optional() }), request.body ?? {});
    return meetings.joinMeeting(me, id, { consentRecording });
  });
  app.post('/api/meetings/:id/presence', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    return meetings.meetingPresence(me, id);
  });
  app.post('/api/meetings/:id/recordings', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const { mime } = parse(mimeBody, request.body);
    const { notice } = await meetings.assertCanRecordMeeting(me, id);
    const r = await recs.startRecording(me.id, 'meeting', id, mime, notice);
    return { id: r.id, nextSeq: r.chunks, chunkMaxBytes: recs.CHUNK_MAX_BYTES, maxMb: env.RECORDING_MAX_MB, notice };
  });

  // ---------------------------------------------------------------- the administration's broadcasts

  const broadcastBody = z.object({
    title: z.string().trim().min(3, 'Mavzu kamida 3 belgi').max(200),
    scope: z.enum(['school', 'classes']),
    classIds: z.array(uuid).max(200).optional(),
    students: z.boolean(),
    teachers: z.boolean(),
    parents: z.boolean(),
    record: z.boolean().optional(),
  });
  app.get('/api/broadcasts', async (request) => broadcasts.listBroadcasts(requireUser(request)));
  app.post('/api/broadcasts', { config: { rateLimit: { max: 20, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireRole(request, 'admin');
    return broadcasts.startBroadcast(me, parse(broadcastBody, request.body));
  });
  app.get('/api/broadcasts/:id', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const b = await broadcasts.getBroadcast(me, id);
    return {
      ...b,
      recordings: await withAccess(
        me,
        (await recs.recordingsOf('broadcast', id)).filter((r) => b.manage || r.status === 'ready'),
      ),
    };
  });
  app.post('/api/broadcasts/:id/join', { config: { rateLimit: { max: 30, timeWindow: '5 minutes' } } }, async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    return broadcasts.joinBroadcast(me, id);
  });
  app.post('/api/broadcasts/:id/presence', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    return broadcasts.broadcastPresence(me, id);
  });
  app.post('/api/broadcasts/:id/end', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    await broadcasts.endBroadcast(me, id);
    return { ok: true };
  });
  app.get('/api/broadcasts/:id/attendance', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    return { items: await broadcasts.broadcastAttendance(me, id) };
  });
  app.post('/api/broadcasts/:id/recordings', async (request) => {
    const me = requireRole(request, 'admin');
    const { id } = parse(idParam, request.params);
    const { mime } = parse(mimeBody, request.body);
    await broadcasts.assertCanRecordBroadcast(me, id);
    const r = await recs.startRecording(me.id, 'broadcast', id, mime, null);
    return { id: r.id, nextSeq: r.chunks, chunkMaxBytes: recs.CHUNK_MAX_BYTES, maxMb: env.RECORDING_MAX_MB };
  });

  // ---------------------------------------------------------------- recordings

  // One piece of the host's recording (about 5 s), in order; a retried piece is acknowledged again.
  app.put('/api/recordings/:id/chunks/:seq', { bodyLimit: recs.CHUNK_MAX_BYTES + 1024, config: { rateLimit: { max: 240, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id, seq } = parse(idParam.extend({ seq: z.coerce.number().int().min(0).max(1_000_000) }), request.params);
    if (!Buffer.isBuffer(request.body)) throw new AppError(415, 'bad_body', 'Bo‘lak application/octet-stream bo‘lib yuborilsin');
    return recs.appendChunk(me.id, id, seq, request.body);
  });
  app.post('/api/recordings/:id/finish', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(
      z.object({
        keep: z.boolean(),
        durationSec: z.number().min(0).max(86_400).nullable().optional(),
        width: z.number().int().min(16).max(8192).nullable().optional(),
        height: z.number().int().min(16).max(8192).nullable().optional(),
      }),
      request.body,
    );
    const r = await recs.finishRecording(me.id, id, body);
    // Made playable now in the background (the job picks it up after a restart).
    if (r.status === 'processing' && me.schoolId) {
      const schoolId = me.schoolId;
      void withSchool(schoolId, () => recs.processRecording(r.id)).catch((err) => console.error('[recordings] background processing:', err instanceof Error ? err.message : err));
    }
    return recs.presentRecording(r);
  });
  app.get('/api/recordings/:id', async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const r = await recs.getRecording(id);
    const access = await recordingAccess(me, r);
    const sizes = await recs.recordingSizes([r]);
    return { recording: recs.presentRecording(r, sizes.get(r.id)), kind: r.kind, refId: r.refId, notice: r.notice, access };
  });
  // The teacher's tools: a name, «Asosiy material», narrowing to some of the lesson's classes or groups.
  app.patch('/api/recordings/:id', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const body = parse(
      z.object({
        title: z.string().max(200).nullable().optional(),
        essential: z.boolean().optional(),
        assignmentIds: z.array(uuid).max(50).optional(),
      }),
      request.body,
    );
    const r = await manage.updateRecording(me, id, body);
    const sizes = await recs.recordingSizes([r]);
    return { recording: recs.presentRecording(r, sizes.get(r.id)), audience: await manage.recordingAudienceIds(r.id) };
  });
  app.get('/api/recordings/:id/audience', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    return manage.recordingAudience(me, id);
  });
  app.get('/api/recordings/:id/file', async (request, reply) => {
    const { id } = parse(idParam, request.params);
    const q = parse(z.object({ q: z.enum(['hq', 'sd']).optional(), download: z.enum(['1', '0']).optional(), ticket: z.string().max(64).optional() }), request.query);
    const me = q.ticket ? await userFromFileTicket(q.ticket, 'recording', id) : requireUser(request);
    const r = await recs.getRecording(id);
    const access = await recordingAccess(me, r);
    const quality = pickQuality(access, q.q);
    if (q.download === '1' && !access.download) {
      throw new AppError(402, 'premium_required', 'Yozuvni saqlab olish Premium obunada ochiladi.');
    }
    const file = await recs.recordingFile(r, quality);
    return sendRanged(request, reply, file, q.download === '1' ? 'attachment' : 'inline');
  });
  // The app's player opens the file by a ticket (a phone's player sends no bearer token).
  app.post('/api/recordings/:id/ticket', { config: { rateLimit: { max: 60, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const { q } = parse(z.object({ q: z.enum(['hq', 'sd']).optional() }), request.body ?? {});
    const r = await recs.getRecording(id);
    const access = await recordingAccess(me, r);
    const quality = pickQuality(access, q);
    return { ...issueFileTicket(me.id, 'recording', id, VIDEO_TICKET_TTL_MS), quality, access };
  });
  // The player's report about every 15 s and at the end: who watched and how long; meetings' reminders stop.
  app.post('/api/recordings/:id/progress', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request) => {
    const me = requireUser(request);
    const { id } = parse(idParam, request.params);
    const body = parse(
      z.object({
        viewId: uuid.nullable().optional(),
        deltaSec: z.number().min(0).max(120),
        positionSec: z.number().min(0).max(86_400),
        ended: z.boolean().optional(),
        quality: z.enum(['hq', 'sd']),
      }),
      request.body,
    );
    const r = await recs.getRecording(id);
    const access = await recordingAccess(me, r);
    if (!access.qualities.includes(body.quality)) throw forbidden('Bu sifatda ko‘rish ruxsati yo‘q');
    const view = await recs.recordViewing(me.id, r, body);
    let viewed = false;
    if (r.kind === 'meeting' && me.role === 'parent') {
      viewed = await meetings.markMeetingRecordingViewed(me.id, r, await recs.viewerTotals(r.id, me.id));
    }
    return { ...view, viewedNow: viewed };
  });
  app.get('/api/recordings/:id/views', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const r = await recs.getRecording(id);
    const access = await recordingAccess(me, r);
    if (!access.manage) throw forbidden();
    return { items: await recs.viewsOf(id) };
  });
  app.delete('/api/recordings/:id', async (request) => {
    const me = requireRole(request, 'teacher', 'admin');
    const { id } = parse(idParam, request.params);
    const r = await recs.getRecording(id);
    const access = await recordingAccess(me, r);
    if (!access.manage) throw forbidden();
    await recs.deleteRecording(me.id, id);
    return { ok: true };
  });

  // ---------------------------------------------------------------- «Ulanishni tekshirish»

  // A private test room for this person (services/live.ts checkToken): the browser runs LiveKit's connection
  // test there. The microphone and the camera are tested only for those who speak somewhere (not students).
  app.post('/api/live/check', { config: { rateLimit: { max: 6, timeWindow: '1 hour' } } }, async (request) => {
    const me = requireUser(request);
    return checkToken(me, me.role === 'teacher' || me.role === 'admin' || me.role === 'parent');
  });

  // ---------------------------------------------------------------- the app's way into a room

  // The app (bearer token) asks for a one-time ticket and opens /live/<kind>/<id>?t=… in its web view.
  app.post('/api/live/ticket', { config: { rateLimit: { max: 30, timeWindow: '15 minutes' } } }, async (request) => {
    const me = requireUser(request);
    const body = parse(z.object({ kind: kindParam, id: uuid }), request.body);
    return issueFileTicket(me.id, 'live', `${body.kind}:${body.id}`);
  });
  // The web view's page redeems it once: the web view is signed in (a short session) for that room's page.
  app.post('/api/live/ticket/redeem', { config: { rateLimit: { max: 20, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const body = parse(z.object({ ticket: z.string().max(64), kind: kindParam, id: uuid }), request.body);
    const user = await userFromFileTicket(body.ticket, 'live', `${body.kind}:${body.id}`, { once: true });
    await createSession(reply, user.id, request.headers['user-agent'], 'cookie', LIVE_VIEW_SESSION_MS);
    return { ok: true, kind: body.kind as LiveKind, id: body.id };
  });

  // LiveKit's webhook (optional — who joined and left). Outside /api: no browser session or CSRF header;
  // the request is accepted only with a valid signature made with the API secret.
  app.post('/hooks/livekit', { config: { rateLimit: { max: 1200, timeWindow: '1 minute' } } }, async (request) => {
    const body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body ?? {});
    return handleLiveWebhook(body, request.headers.authorization);
  });
}
