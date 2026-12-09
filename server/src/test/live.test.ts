import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { and, eq, sql } from 'drizzle-orm';
import { AccessToken, TokenVerifier } from 'livekit-server-sdk';
import { env as coreEnv } from '@m28/core/config.js';
import { db, pool } from '@m28/core/db/index.js';
import {
  auditLogs,
  DEFAULT_SCHOOL_ID,
  liveAttendance,
  liveRecordings,
  locationPositions,
  locationShares,
  notifications,
  onlineLessons,
  parentMeetingInvites,
  parentMeetings,
  payments,
  subscriptions,
} from '@m28/core/db/schema.js';
import { storagePath, UPLOAD_ROOT } from '@m28/core/lib/storage.js';
import { RELAY_DIR, relaySweep } from '@m28/core/services/live-relay.js';
import { schoolClock, schoolDateTime } from '@m28/core/lib/time.js';
import { markPresence, roomName } from '@m28/core/services/live.js';
import { runRecordingJobs, STALE_RECORDING_MS } from '@m28/core/services/live-recordings.js';
import { runMeetingJobs, sendMeetingsStartingSoon } from '@m28/core/services/meetings.js';
import { sendLiveLessonsStartingSoon } from '@m28/core/services/online-lessons.js';
import { sendSubscriptionReminders } from '@m28/core/services/subscriptions.js';
import { clearFileTickets } from '../http/file-tickets.js';
import { Client, json, makeApp, markVerified, resetData, userClient } from './helpers.js';

/**
 * Live lessons, parents' meetings, recordings, the free trial and location sharing sessions — through
 * the API, with a LiveKit stand-in for its server API (room closing, health) and real signed tokens
 * (decoded and checked here). Media itself (WebRTC) needs a real LiveKit server: docs/LIVE.md.
 * Every key, secret and account here is TEST-ONLY.
 */
const KEY = 'TESTONLYKEY';
const SECRET = 'TEST-ONLY-livekit-secret-0123456789abcdef0123456789';
let app: FastifyInstance;
let lk: Server;
const lkCalls: { path: string; body: unknown; auth: string | undefined }[] = [];
let work: string;
let webm: Buffer;

beforeAll(async () => {
  // LiveKit's server API stand-in (Twirp over HTTP): records what this server asks it.
  lk = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
    });
    req.on('end', () => {
      lkCalls.push({ path: req.url ?? '', body: raw ? JSON.parse(raw) : null, auth: req.headers.authorization });
      res.setHeader('content-type', 'application/json');
      res.end(req.url?.endsWith('/ListRooms') ? '{"rooms":[]}' : '{}');
    });
  });
  await new Promise<void>((r) => lk.listen(0, '127.0.0.1', r));
  const port = (lk.address() as { port: number }).port;
  Object.assign(coreEnv, { LIVEKIT_URL: `ws://127.0.0.1:${port}`, LIVEKIT_API_URL: `http://127.0.0.1:${port}`, LIVEKIT_API_KEY: KEY, LIVEKIT_API_SECRET: SECRET });
  app = await makeApp();
  // A real recording: 4 s of 640×480 VP8 video with Opus sound (what a browser's MediaRecorder makes).
  work = mkdtempSync(join(tmpdir(), 'm28-live-test-'));
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=640x480:rate=25',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=48000',
    '-t',
    '4',
    '-c:v',
    'libvpx',
    '-b:v',
    '600k',
    '-c:a',
    'libopus',
    '-f',
    'webm',
    join(work, 'rec.webm'),
  ]);
  webm = readFileSync(join(work, 'rec.webm'));
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await new Promise<void>((r) => lk.close(() => r()));
  rmSync(work, { recursive: true, force: true });
});
beforeEach(async () => {
  await resetData();
  lkCalls.length = 0;
  clearFileTickets();
});

const verifier = new TokenVerifier(KEY, SECRET);
const tomorrow = () => schoolClock(new Date(Date.now() + 86_400_000)).date;

/** TEST-ONLY: a paid Premium period (in real use only an administrator's approval creates one). */
async function premium(userId: string) {
  const [order] = await db.insert(payments).values({ userId, planId: '1m', months: 1, amountTiyin: 2_500_000, provider: 'manual', method: 'card', status: 'paid', paidAt: new Date() }).returning();
  await db.insert(subscriptions).values({ userId, planId: '1m', paymentId: order!.id, startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 30 * 86_400_000) });
}

async function school() {
  const admin = await userClient(app, 'admin', 'admin1');
  const cls = json(await admin.client.post('/api/admin/classes', { name: '10-A', gradeLevel: 10 })).item;
  const cls2 = json(await admin.client.post('/api/admin/classes', { name: '10-B', gradeLevel: 10 })).item;
  const other = json(await admin.client.post('/api/admin/classes', { name: '9-B', gradeLevel: 9 })).item;
  const subj = json(await admin.client.post('/api/admin/subjects', { name: 'Fizika' })).item;
  const teacher = await userClient(app, 'teacher', 'teacher1', { fullName: 'Karimov Rustam' });
  const teacher2 = await userClient(app, 'teacher', 'teacher2');
  const student = await userClient(app, 'student', 'student1', { classId: cls.id, fullName: 'Aliyev Vali' });
  const student2 = await userClient(app, 'student', 'student2', { classId: cls2.id });
  const stranger = await userClient(app, 'student', 'student3', { classId: other.id });
  const parent = await userClient(app, 'parent', 'parent1', { fullName: 'Aliyeva Malika' });
  const otherParent = await userClient(app, 'parent', 'parent2');
  const ta = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher.user.id, classId: cls.id, subjectId: subj.id })).item;
  const ta2 = json(await admin.client.post('/api/admin/assignments', { teacherId: teacher.user.id, classId: cls2.id, subjectId: subj.id })).item;
  const code = json(await admin.client.post(`/api/admin/students/${student.user.id}/parent-code`)).code;
  await markVerified(parent.user.id, student.user.id);
  expect((await parent.client.post('/api/parent/link', { code })).statusCode).toBe(200);
  return { admin, cls, cls2, other, teacher, teacher2, student, student2, stranger, parent, otherParent, ta, ta2 };
}

const startIn = (id: string, minutes: number) =>
  db
    .update(onlineLessons)
    .set({ startsAt: new Date(Date.now() + minutes * 60_000) })
    .where(eq(onlineLessons.id, id));

const notes = (userId: string, kind: string) =>
  db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.kind, kind)));

/** A raw piece of a recording, as the browser sends it. */
const putChunk = (c: Client, id: string, seq: number, body: Buffer) =>
  app.inject({ method: 'PUT', url: `/api/recordings/${id}/chunks/${seq}`, payload: body, headers: { cookie: c.cookie, 'x-m28-csrf': '1', 'content-type': 'application/octet-stream' } });

/** Uploads the test recording in three pieces and saves it; waits until the server made it playable. */
async function recordAndSave(c: Client, startUrl: string) {
  const start = await c.post(startUrl, { mime: 'video/webm;codecs=vp8,opus' });
  expect(start.statusCode).toBe(200);
  const id = json(start).id as string;
  const third = Math.ceil(webm.length / 3);
  const parts = [webm.subarray(0, third), webm.subarray(third, 2 * third), webm.subarray(2 * third)];
  expect(json(await putChunk(c, id, 0, parts[0]!))).toMatchObject({ nextSeq: 1 });
  // The answer was lost and the browser sends the same piece again: acknowledged, not written twice.
  expect(json(await putChunk(c, id, 0, parts[0]!))).toMatchObject({ nextSeq: 1 });
  // A piece out of order is refused with the number expected.
  const gap = await putChunk(c, id, 2, parts[2]!);
  expect([gap.statusCode, json(gap).error.code, json(gap).error.nextSeq]).toEqual([409, 'chunk_out_of_order', 1]);
  expect(json(await putChunk(c, id, 1, parts[1]!))).toMatchObject({ nextSeq: 2 });
  expect(json(await putChunk(c, id, 2, parts[2]!))).toMatchObject({ nextSeq: 3, bytes: webm.length });
  const fin = await c.post(`/api/recordings/${id}/finish`, { keep: true, durationSec: 4 });
  expect(json(fin).status).toBe('processing');
  for (let i = 0; i < 240; i++) {
    const [r] = await db.select().from(liveRecordings).where(eq(liveRecordings.id, id));
    if (r!.status === 'ready' || r!.status === 'failed') break;
    await new Promise((res) => setTimeout(res, 250));
  }
  const [r] = await db.select().from(liveRecordings).where(eq(liveRecordings.id, id));
  return r!;
}

describe('live lessons', () => {
  it('without a LiveKit server live video goes through the website: the teacher’s pieces reach only the class', async () => {
    const saved = { url: coreEnv.LIVEKIT_URL, key: coreEnv.LIVEKIT_API_KEY };
    Object.assign(coreEnv, { LIVEKIT_URL: undefined, LIVEKIT_API_KEY: undefined });
    try {
      const { teacher, teacher2, student, stranger, parent, ta } = await school();
      expect(json(await teacher.client.get('/api/live/status'))).toMatchObject({ configured: true, mode: 'relay', message: null });
      const id = json(await teacher.client.post('/api/lessons', { assignmentId: ta.id, title: 'Optika', date: tomorrow(), time: '10:00', liveMode: 'platform' })).id;
      const base = `/api/live/relay/lesson/${id}`;
      const put = (c: { cookie: string }, seq: number, body: Buffer, mime = 'video/webm;codecs=vp8,opus', cam = 1) =>
        app.inject({
          method: 'POST',
          url: `${base}/${seq}?mime=${encodeURIComponent(mime)}&cam=${cam}`,
          payload: body,
          headers: { cookie: c.cookie, 'x-m28-csrf': '1', 'content-type': 'application/octet-stream' },
        });
      const get = (c: { cookie: string }, url: string) => app.inject({ method: 'GET', url, headers: { cookie: c.cookie } });
      // Before the stream: nothing to send, nothing to watch.
      expect((await put(teacher.client, 0, Buffer.from('early'))).statusCode).toBe(409);
      expect(json(await get(student.client, `${base}/state`))).toMatchObject({ onAir: false, state: null });
      await startIn(id, 5);
      const started = await teacher.client.post(`/api/lessons/${id}/live/start`);
      expect(started.statusCode).toBe(200);
      expect(json(started)).toMatchObject({ mode: 'relay', url: null, token: null, role: 'host' });
      expect(json(await student.client.post(`/api/lessons/${id}/live/join`))).toMatchObject({ mode: 'relay', token: null, role: 'viewer' });
      // Only the lesson's teacher sends; only a real video format.
      expect((await put(student.client, 0, Buffer.from('x'))).statusCode).toBe(403);
      expect((await put(teacher2.client, 0, Buffer.from('x'))).statusCode).toBe(403);
      expect((await put(teacher.client, 0, Buffer.from('x'), 'text/html')).statusCode).toBe(400);
      const pieces = [Buffer.from('piece-0'), Buffer.from('piece-1'), Buffer.from('piece-2')];
      for (const [i, b] of pieces.entries()) expect((await put(teacher.client, i, b, 'video/webm;codecs=vp8,opus', i === 2 ? 0 : 1)).statusCode).toBe(200);
      const st = json(await get(student.client, `${base}/state`));
      expect(st).toMatchObject({ onAir: true, stale: false, state: { seq: 2, mime: 'video/webm;codecs=vp8,opus', cam: false, paused: false } });
      // «Pauza»: the viewers are told.
      const pausedPiece = await app.inject({
        method: 'POST',
        url: `${base}/3?mime=${encodeURIComponent('video/webm;codecs=vp8,opus')}&cam=1&paused=1`,
        payload: Buffer.from('piece-3'),
        headers: { cookie: teacher.client.cookie, 'x-m28-csrf': '1', 'content-type': 'application/octet-stream' },
      });
      expect(pausedPiece.statusCode).toBe(200);
      expect(json(await get(student.client, `${base}/state`)).state).toMatchObject({ seq: 3, paused: true });
      const one = await get(student.client, `${base}/1`);
      expect([one.statusCode, one.rawPayload.toString()]).toEqual([200, 'piece-1']);
      expect(one.headers['cache-control']).toBe('no-store');
      // How old the newest piece is (the next one is due ~2 s after it): only for the newest.
      expect([one.headers['x-relay-latest'], one.headers['x-relay-age']]).toEqual(['3', '99999']);
      const newest = await get(student.client, `${base}/3`);
      expect(newest.statusCode).toBe(200);
      expect(Number(newest.headers['x-relay-age'])).toBeLessThan(5000);
      // Not the class, not a parent: nothing.
      expect((await get(stranger.client, `${base}/state`)).statusCode).toBe(404);
      expect((await get(stranger.client, `${base}/1`)).statusCode).toBe(404);
      expect((await get(parent.client, `${base}/1`)).statusCode).toBe(403);
      // The very next piece is waited for under a second, then «not yet» (204, nothing held for long).
      const t0 = Date.now();
      const next = await get(student.client, `${base}/4`);
      expect([next.statusCode, next.headers['x-relay-latest']]).toEqual([204, '3']);
      expect(Date.now() - t0).toBeGreaterThan(600);
      expect(Date.now() - t0).toBeLessThan(2500);
      // Further ahead: «not yet» at once.
      const t1 = Date.now();
      expect((await get(student.client, `${base}/9`)).statusCode).toBe(204);
      expect(Date.now() - t1).toBeLessThan(400);
      // The teacher reopened the page: numbering from 0 is a new stream, the old pieces go.
      expect((await put(teacher.client, 0, Buffer.from('again-0'))).statusCode).toBe(200);
      expect(json(await get(student.client, `${base}/state`)).state).toMatchObject({ seq: 0, cam: true });
      expect((await get(student.client, `${base}/2`)).statusCode).toBe(204);
      // A stream with its own id; another page (or device) with a new id takes over, the old page's late pieces
      // are refused, and a late piece of the current stream does not move the state back.
      const sidPut = (seq: number, sid: string, extra = '') =>
        app.inject({
          method: 'POST',
          url: `${base}/${seq}?mime=${encodeURIComponent('video/mp4;codecs=avc1.42E01E,mp4a.40.2')}&cam=1&sid=${sid}${extra}`,
          payload: Buffer.from(`${sid}-${seq}`),
          headers: { cookie: teacher.client.cookie, 'x-m28-csrf': '1', 'content-type': 'application/octet-stream' },
        });
      for (const n of [0, 1, 2]) expect((await sidPut(n, 'pagea1')).statusCode).toBe(200);
      expect((await sidPut(3, 'pagea1', '&rec=1')).statusCode).toBe(200);
      expect(json(await get(student.client, `${base}/state`)).state).toMatchObject({ seq: 3, sid: 'pagea1', rec: true, mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2' });
      expect((await sidPut(0, 'phoneb2')).statusCode).toBe(200);
      expect(json(await get(student.client, `${base}/state`)).state).toMatchObject({ seq: 0, sid: 'phoneb2', rec: false });
      expect((await get(student.client, `${base}/3`)).statusCode).toBe(204);
      const replaced = await sidPut(4, 'pagea1');
      expect([replaced.statusCode, json(replaced).error.code]).toEqual([409, 'relay_replaced']);
      for (const n of [1, 2]) expect((await sidPut(n, 'phoneb2')).statusCode).toBe(200);
      expect((await sidPut(1, 'phoneb2')).statusCode).toBe(200);
      expect(json(await get(student.client, `${base}/state`)).state).toMatchObject({ seq: 2, sid: 'phoneb2' });
      expect((await sidPut(5, 'bad id!')).statusCode).toBe(400);
      // The end: the pieces are gone and nobody reads them any more.
      expect((await teacher.client.post(`/api/lessons/${id}/live/end`)).statusCode).toBe(200);
      expect(json(await get(student.client, `${base}/state`))).toMatchObject({ onAir: false, state: null });
      expect((await get(student.client, `${base}/0`)).statusCode).toBe(409);
      expect((await put(teacher.client, 1, Buffer.from('late'))).statusCode).toBe(409);
      // Rooms nobody has sent to for hours are swept (the hourly cleanup); a fresh one stays.
      const root = join(UPLOAD_ROOT, RELAY_DIR);
      // Rooms an earlier run of this test left behind and hours old by now are swept first (not counted below).
      await relaySweep();
      mkdirSync(join(root, 'old-room'), { recursive: true });
      mkdirSync(join(root, 'fresh-room'), { recursive: true });
      writeFileSync(join(root, 'old-room', 'state.json'), '{}');
      writeFileSync(join(root, 'fresh-room', 'state.json'), '{}');
      const hoursAgo = new Date(Date.now() - 4 * 3_600_000);
      utimesSync(join(root, 'old-room', 'state.json'), hoursAgo, hoursAgo);
      expect(await relaySweep()).toBe(1);
      expect([existsSync(join(root, 'old-room')), existsSync(join(root, 'fresh-room'))]).toEqual([false, true]);
      rmSync(join(root, 'fresh-room'), { recursive: true, force: true });
    } finally {
      Object.assign(coreEnv, { LIVEKIT_URL: saved.url, LIVEKIT_API_KEY: saved.key });
    }
  });

  it('with a LiveKit server the website does not carry the video', async () => {
    const { teacher, ta } = await school();
    expect(json(await teacher.client.get('/api/live/status'))).toMatchObject({ configured: true, mode: 'livekit' });
    const id = json(await teacher.client.post('/api/lessons', { assignmentId: ta.id, title: 'Optika', date: tomorrow(), time: '10:00', liveMode: 'platform' })).id;
    await startIn(id, 5);
    expect(json(await teacher.client.post(`/api/lessons/${id}/live/start`))).toMatchObject({ mode: 'livekit' });
    const r = await app.inject({
      method: 'POST',
      url: `/api/live/relay/lesson/${id}/0?mime=video%2Fwebm`,
      payload: Buffer.from('x'),
      headers: { cookie: teacher.client.cookie, 'x-m28-csrf': '1', 'content-type': 'application/octet-stream' },
    });
    expect([r.statusCode, json(r).error.code]).toEqual([409, 'livekit_mode']);
  });

  it('the teacher goes on air for the chosen classes; only their students enter, with viewer rights', async () => {
    const { teacher, teacher2, student, student2, stranger, parent, ta, ta2 } = await school();
    // A platform lesson must not carry an outside link; another teacher's class cannot be added.
    const bad = await teacher.client.post('/api/lessons', {
      assignmentId: ta.id,
      title: 'X',
      date: tomorrow(),
      time: '10:00',
      liveMode: 'platform',
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
    });
    expect(bad.statusCode).toBe(400);
    const id = json(await teacher.client.post('/api/lessons', { assignmentId: ta.id, title: 'Optika', date: tomorrow(), time: '10:00', liveMode: 'platform', extraAssignmentIds: [ta2.id] })).id;
    const item = json(await teacher.client.get(`/api/lessons/${id}`)).item;
    expect(item).toMatchObject({ liveMode: 'platform', onAir: false, extraAssignmentIds: [ta2.id] });

    // Too early to go on air (more than an hour before); then 5 minutes before is fine.
    const early = await teacher.client.post(`/api/lessons/${id}/live/start`);
    expect([early.statusCode, json(early).error.code]).toEqual([400, 'too_early']);
    expect((await student.client.post(`/api/lessons/${id}/live/join`)).statusCode).toBe(409);
    await startIn(id, 5);
    const started = json(await teacher.client.post(`/api/lessons/${id}/live/start`));
    const room = roomName(DEFAULT_SCHOOL_ID, 'lesson', id);
    expect(started).toMatchObject({ role: 'host', room, url: coreEnv.LIVEKIT_URL });
    const host = await verifier.verify(started.token);
    expect(host.video).toMatchObject({ room, roomJoin: true, canPublish: true, canSubscribe: true, roomAdmin: true });
    expect(host.video?.canPublishSources).toEqual(expect.arrayContaining(['camera', 'microphone', 'screen_share']));
    expect(host.sub).toBe(teacher.user.id);

    // The class's student and the extra class's student watch; nobody else enters.
    for (const s of [student, student2]) {
      const j = json(await s.client.post(`/api/lessons/${id}/live/join`));
      const g = await verifier.verify(j.token);
      expect([j.role, g.video?.canPublish, g.video?.canSubscribe, Boolean(g.video?.roomAdmin), g.video?.canPublishSources]).toEqual(['viewer', false, true, false, []]);
    }
    expect((await stranger.client.post(`/api/lessons/${id}/live/join`)).statusCode).toBe(404);
    expect((await teacher2.client.post(`/api/lessons/${id}/live/join`)).statusCode).toBe(404);
    const p = await parent.client.post(`/api/lessons/${id}/live/join`);
    expect([p.statusCode, json(p).error.code]).toEqual([403, 'students_only']);

    // Students were told once (website, app, Telegram) — starting again does not repeat it.
    expect(await notes(student.user.id, 'lesson.live')).toHaveLength(1);
    expect(await notes(student2.user.id, 'lesson.live')).toHaveLength(1);
    await teacher.client.post(`/api/lessons/${id}/live/start`);
    expect(await notes(student.user.id, 'lesson.live')).toHaveLength(1);
    expect(await notes(parent.user.id, 'lesson.live')).toHaveLength(0);

    // Presence: arrivals and time are kept (only for heartbeats less than a minute apart).
    const t0 = new Date();
    await markPresence('lesson', id, student.user.id, t0);
    await markPresence('lesson', id, student.user.id, new Date(t0.getTime() + 20_000));
    await markPresence('lesson', id, student.user.id, new Date(t0.getTime() + 300_000));
    const att = json(await teacher.client.get(`/api/lessons/${id}/live/attendance`)).items;
    expect(att.find((a: { id: string }) => a.id === student.user.id)).toMatchObject({ seconds: 20 });
    expect(att.map((a: { id: string }) => a.id)).toEqual(expect.arrayContaining([student.user.id, student2.user.id]));
    expect((await student.client.get(`/api/lessons/${id}/live/attendance`)).statusCode).toBe(403);

    // The teacher ends it: the room is closed on the live-video server; nobody enters afterwards.
    expect((await student.client.post(`/api/lessons/${id}/live/end`)).statusCode).toBe(403);
    expect((await teacher.client.post(`/api/lessons/${id}/live/end`)).statusCode).toBe(200);
    const closed = lkCalls.find((c) => c.path.endsWith('/DeleteRoom'));
    expect(closed?.body).toEqual({ room });
    expect(closed?.auth).toMatch(/^Bearer /);
    const after = await student.client.post(`/api/lessons/${id}/live/join`);
    expect([after.statusCode, json(after).error.code]).toEqual([409, 'live_ended']);
    expect(json(await student.client.post(`/api/lessons/${id}/live/presence`))).toEqual({ onAir: false });
  });

  it('«Hozir jonli efir»: one press starts a lesson on the server’s clock; pressing again rejoins it; one message', async () => {
    const { admin, teacher, teacher2, student, student2, stranger, parent, ta, ta2 } = await school();
    // Only the class's own teacher: not an administrator, not another teacher.
    expect((await admin.client.post('/api/lessons/live-now', { assignmentId: ta.id })).statusCode).toBe(403);
    expect((await teacher2.client.post('/api/lessons/live-now', { assignmentId: ta.id })).statusCode).toBe(403);
    expect((await student.client.post('/api/lessons/live-now', { assignmentId: ta.id })).statusCode).toBe(403);

    const before = Date.now();
    const first = await teacher.client.post('/api/lessons/live-now', { assignmentId: ta.id, extraAssignmentIds: [ta2.id], durationMin: 60 });
    expect(first.statusCode).toBe(201);
    const started = json(first);
    const room = roomName(DEFAULT_SCHOOL_ID, 'lesson', started.id);
    expect(started).toMatchObject({ resumed: false, role: 'host', room, url: coreEnv.LIVEKIT_URL });
    const host = await verifier.verify(started.token);
    expect(host.video).toMatchObject({ room, roomJoin: true, canPublish: true });
    const [l] = await db.select().from(onlineLessons).where(eq(onlineLessons.id, started.id));
    // The default title, platform mode, on air now, the start in the current minute.
    expect(l).toMatchObject({ title: 'Fizika — jonli dars', liveMode: 'platform', status: 'live', durationMin: 60, notifyParents: false });
    expect(l!.startsAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect(l!.startsAt.getTime()).toBeGreaterThan(before - 61_000);
    expect(json(await teacher.client.get(`/api/lessons/${started.id}`)).item).toMatchObject({ onAir: true, phase: 'live' });

    // Its classes' students enter; nobody else.
    for (const s of [student, student2]) expect(json(await s.client.post(`/api/lessons/${started.id}/live/join`)).role).toBe('viewer');
    expect((await stranger.client.post(`/api/lessons/${started.id}/live/join`)).statusCode).toBe(404);

    // One message per student — «Jonli dars boshlandi» — not a schedule notice as well; parents none.
    expect(await notes(student.user.id, 'lesson.live')).toHaveLength(1);
    expect(await notes(student2.user.id, 'lesson.live')).toHaveLength(1);
    const all = await db.select().from(notifications).where(eq(notifications.userId, student.user.id));
    expect(all).toHaveLength(1);
    expect(await db.select().from(notifications).where(eq(notifications.userId, parent.user.id))).toHaveLength(0);

    // A double tap or a reopened app: the same stream, no second lesson, no second message.
    const again = await teacher.client.post('/api/lessons/live-now', { assignmentId: ta.id });
    expect(again.statusCode).toBe(200);
    expect(json(again)).toMatchObject({ id: started.id, resumed: true, role: 'host' });
    expect(await db.select().from(onlineLessons)).toHaveLength(1);
    expect(await notes(student.user.id, 'lesson.live')).toHaveLength(1);

    // After the end, a new press is a new lesson.
    expect((await teacher.client.post(`/api/lessons/${started.id}/live/end`)).statusCode).toBe(200);
    const next = await teacher.client.post('/api/lessons/live-now', { assignmentId: ta.id, title: '  Optika  ' });
    expect(next.statusCode).toBe(201);
    expect(json(next).id).not.toBe(started.id);
    const [l2] = await db
      .select()
      .from(onlineLessons)
      .where(eq(onlineLessons.id, json(next).id));
    expect(l2!.title).toBe('Optika');
  });

  it('reminds the classes and the teacher 10 minutes before a stream — once, only before it starts', async () => {
    const { teacher, student, student2, stranger, parent, ta, ta2 } = await school();
    const id = json(await teacher.client.post('/api/lessons', { assignmentId: ta.id, title: 'Optika', date: tomorrow(), time: '10:00', liveMode: 'platform', extraAssignmentIds: [ta2.id] })).id;
    // The class was told about it just now: no reminder yet, even 8 minutes before.
    await startIn(id, 8);
    expect(await sendLiveLessonsStartingSoon()).toBe(0);
    await db
      .update(onlineLessons)
      .set({ notifiedAt: new Date(Date.now() - 20 * 60_000) })
      .where(eq(onlineLessons.id, id));
    // Too far ahead: nothing; within 10 minutes: both classes' students and the teacher, once.
    await startIn(id, 30);
    expect(await sendLiveLessonsStartingSoon()).toBe(0);
    await startIn(id, 8);
    expect(await sendLiveLessonsStartingSoon()).toBe(3);
    expect(await sendLiveLessonsStartingSoon()).toBe(0);
    const [n] = await notes(student.user.id, 'lesson.soon');
    expect(n).toMatchObject({ title: 'Jonli dars 8 daqiqadan keyin', link: `/app/lessons/${id}` });
    expect(n!.body).toContain('Optika');
    expect(await notes(student2.user.id, 'lesson.soon')).toHaveLength(1);
    const [t] = await notes(teacher.user.id, 'lesson.soon');
    expect(t!.body).toContain('«Efirni boshlash»');
    // Nobody else: another class's student, a parent.
    expect(await notes(stranger.user.id, 'lesson.soon')).toHaveLength(0);
    expect(await notes(parent.user.id, 'lesson.soon')).toHaveLength(0);
    // On air or already started: never.
    const other = json(await teacher.client.post('/api/lessons', { assignmentId: ta.id, title: 'Linzalar', date: tomorrow(), time: '11:00', liveMode: 'platform' })).id;
    await db
      .update(onlineLessons)
      .set({ notifiedAt: new Date(Date.now() - 20 * 60_000), startsAt: new Date(Date.now() - 60_000) })
      .where(eq(onlineLessons.id, other));
    expect(await sendLiveLessonsStartingSoon()).toBe(0);
  });

  it('records while on air; free viewers get the standard copy for 3 days, Premium (or the trial) high quality and saving', { timeout: 120_000 }, async () => {
    const { teacher, student, stranger, parent, ta } = await school();
    const id = json(await teacher.client.post('/api/lessons', { assignmentId: ta.id, title: 'Optika', date: tomorrow(), time: '10:00', liveMode: 'platform' })).id;
    await startIn(id, 5);
    // Not on air yet: nothing to record.
    expect(json(await teacher.client.post(`/api/lessons/${id}/recordings`, { mime: 'video/webm' })).error.code).toBe('not_on_air');
    await teacher.client.post(`/api/lessons/${id}/live/start`);
    expect((await student.client.post(`/api/lessons/${id}/recordings`, { mime: 'video/webm' })).statusCode).toBe(403);
    expect(json(await teacher.client.post(`/api/lessons/${id}/recordings`, { mime: 'video/x-matroska' })).error.code).toBe('bad_mime');

    const rec = await recordAndSave(teacher.client, `/api/lessons/${id}/recordings`);
    expect(rec).toMatchObject({ status: 'ready', mime: 'video/webm', height: 480 });
    expect(rec.fileId && rec.sdFileId).toBeTruthy();
    expect(rec.durationSec).toBeGreaterThanOrEqual(3);
    expect(rec.retainUntil!.getTime()).toBeGreaterThan(Date.now() + 89 * 86_400_000);
    // The stream's audience is told once that the recording is ready. The notice is written right after the
    // «ready» commit (services/live-recordings.ts), so under load it can land a moment after the status changes.
    await vi.waitFor(async () => expect(await notes(student.user.id, 'lesson.recording')).toHaveLength(1), { timeout: 10_000, interval: 100 });

    // What the server made plays everywhere: H.264 MP4 (and the 360p copy).
    const hq = await db.query.files.findFirst({ where: (f, { eq: e }) => e(f.id, rec.fileId!) });
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,height', '-of', 'json', storagePath(hq!.storageKey)]).toString()) as {
      streams: { codec_name: string; height?: number }[];
    };
    expect(probe.streams.map((s) => s.codec_name)).toEqual(expect.arrayContaining(['h264', 'aac']));
    expect(hq!.mime).toBe('video/mp4');

    // A student without Premium: the standard copy only, no saving.
    const view = json(await student.client.get(`/api/recordings/${rec.id}`));
    expect(view.access).toMatchObject({ qualities: ['sd'], download: false, manage: false, premiumNeeded: false });
    const hqRes = await student.client.get(`/api/recordings/${rec.id}/file?q=hq`);
    expect([hqRes.statusCode, json(hqRes).error.code]).toEqual([402, 'premium_required']);
    expect(json(await student.client.get(`/api/recordings/${rec.id}/file?q=sd&download=1`)).error.code).toBe('premium_required');
    const ranged = await app.inject({ method: 'GET', url: `/api/recordings/${rec.id}/file?q=sd`, headers: { cookie: student.client.cookie, range: 'bytes=0-99' } });
    expect([ranged.statusCode, ranged.headers['content-length'], ranged.headers['content-type']]).toEqual([206, '100', 'video/mp4']);
    // Its parent too; another class's student and the other teacher's eyes: nothing.
    expect(json(await parent.client.get(`/api/recordings/${rec.id}`)).access.qualities).toEqual(['sd']);
    expect((await stranger.client.get(`/api/recordings/${rec.id}`)).statusCode).toBe(404);
    expect((await stranger.client.get(`/api/recordings/${rec.id}/file?q=sd`)).statusCode).toBe(404);

    // The app's player opens it by a ticket (no session needed); the ticket is for this recording only.
    const t = json(await student.client.post(`/api/recordings/${rec.id}/ticket`, { q: 'sd' }));
    const anon = new Client(app);
    expect((await anon.get(`/api/recordings/${rec.id}/file?q=sd&ticket=${t.ticket}`)).statusCode).toBe(200);

    // Watching is recorded (the teacher sees who watched).
    const v1 = json(await student.client.post(`/api/recordings/${rec.id}/progress`, { deltaSec: 15, positionSec: 15, quality: 'sd' }));
    expect(json(await student.client.post(`/api/recordings/${rec.id}/progress`, { viewId: v1.viewId, deltaSec: 15, positionSec: 30, quality: 'sd' }))).toMatchObject({
      viewId: v1.viewId,
      watchedSec: 30,
    });
    expect((await student.client.post(`/api/recordings/${rec.id}/progress`, { deltaSec: 5, positionSec: 5, quality: 'hq' })).statusCode).toBe(403);
    const views = json(await teacher.client.get(`/api/recordings/${rec.id}/views`)).items;
    expect(views).toEqual([expect.objectContaining({ userId: student.user.id, watchedSec: 30 })]);
    expect((await student.client.get(`/api/recordings/${rec.id}/views`)).statusCode).toBe(403);

    // The free trial opens high quality and saving.
    expect(json(await student.client.post('/api/me/premium/trial')).premium).toMatchObject({ active: true, source: 'trial' });
    expect(json(await student.client.get(`/api/recordings/${rec.id}`)).access).toMatchObject({ qualities: ['hq', 'sd'], download: true });
    const dl = await student.client.get(`/api/recordings/${rec.id}/file?q=hq&download=1`);
    expect([dl.statusCode, String(dl.headers['content-disposition']).startsWith('attachment')]).toEqual([200, true]);

    // Without Premium the free window is 3 days after the lesson.
    await db
      .update(onlineLessons)
      .set({ startsAt: new Date(Date.now() - 5 * 86_400_000) })
      .where(eq(onlineLessons.id, id));
    await db
      .update(liveRecordings)
      .set({ endedAt: new Date(Date.now() - 5 * 86_400_000) })
      .where(eq(liveRecordings.id, rec.id));
    const late = json(await parent.client.get(`/api/recordings/${rec.id}`)).access;
    expect(late).toMatchObject({ qualities: [], premiumNeeded: true });
    expect((await parent.client.get(`/api/recordings/${rec.id}/file?q=sd`)).statusCode).toBe(402);
    expect(json(await student.client.get(`/api/recordings/${rec.id}`)).access.qualities).toEqual(['hq', 'sd']);

    // The teacher deletes it: files gone, the row stays as «deleted» for the history.
    expect((await student.client.del(`/api/recordings/${rec.id}`)).statusCode).toBe(403);
    expect((await teacher.client.del(`/api/recordings/${rec.id}`)).statusCode).toBe(200);
    expect(existsSync(storagePath(hq!.storageKey))).toBe(false);
    expect((await db.select().from(liveRecordings).where(eq(liveRecordings.id, rec.id)))[0]!.status).toBe('deleted');
  });

  it('the teacher names a recording, marks it «Asosiy material» and narrows it to one class; others cannot reach it', { timeout: 120_000 }, async () => {
    const { teacher, teacher2, student, student2, stranger, parent, ta, ta2 } = await school();
    // One stream for two classes (10-A and 10-B).
    const id = json(await teacher.client.post('/api/lessons', { assignmentId: ta.id, extraAssignmentIds: [ta2.id], title: 'Optika', date: tomorrow(), time: '10:00', liveMode: 'platform' })).id;
    await startIn(id, 5);
    await teacher.client.post(`/api/lessons/${id}/live/start`);
    const rec = await recordAndSave(teacher.client, `/api/lessons/${id}/recordings`);

    // Size, quality, duration and status are shown; «Tayyor» only once the files are stored.
    const listed = json(await teacher.client.get(`/api/lessons/${id}/recordings`)).items[0];
    expect(listed).toMatchObject({ id: rec.id, status: 'ready', title: null, essential: false, height: 480, hasSd: true });
    expect(listed.sizeBytes).toBeGreaterThan(0);
    expect(listed.sdSizeBytes).toBeGreaterThan(0);

    // Only the lesson's teacher (or the administration) manages it.
    for (const c of [student.client, parent.client]) expect((await c.patch(`/api/recordings/${rec.id}`, { title: 'x' })).statusCode).toBe(403);
    expect((await teacher2.client.patch(`/api/recordings/${rec.id}`, { title: 'x' })).statusCode).toBe(404);
    expect((await teacher2.client.get(`/api/recordings/${rec.id}/audience`)).statusCode).toBe(404);

    // A name instead of the date.
    expect(json(await teacher.client.patch(`/api/recordings/${rec.id}`, { title: '  Yorug‘likning  sinishi  ' })).recording.title).toBe('Yorug‘likning sinishi');
    expect((await teacher.client.patch(`/api/recordings/${rec.id}`, { title: 'x'.repeat(121) })).statusCode).toBe(400);

    // Both classes see it at first; narrowed to 10-A, 10-B does not — not even by guessing the address.
    const options = json(await teacher.client.get(`/api/recordings/${rec.id}/audience`));
    expect(options.options.map((o: { assignmentId: string }) => o.assignmentId).sort()).toEqual([ta.id, ta2.id].sort());
    expect(options.selected).toEqual([]);
    expect((await student2.client.get(`/api/recordings/${rec.id}`)).statusCode).toBe(200);
    expect(json(await teacher.client.patch(`/api/recordings/${rec.id}`, { assignmentIds: [ta.id] })).audience).toEqual([ta.id]);
    expect((await student2.client.get(`/api/recordings/${rec.id}`)).statusCode).toBe(404);
    expect((await student2.client.get(`/api/recordings/${rec.id}/file?q=sd`)).statusCode).toBe(404);
    expect((await student2.client.post(`/api/recordings/${rec.id}/ticket`, { q: 'sd' })).statusCode).toBe(404);
    expect(json(await student2.client.get(`/api/lessons/${id}/recordings`)).items).toEqual([]);
    expect(json(await student.client.get(`/api/lessons/${id}/recordings`)).items.map((r: { id: string }) => r.id)).toEqual([rec.id]);
    expect((await parent.client.get(`/api/recordings/${rec.id}`)).statusCode).toBe(200);
    expect((await stranger.client.get(`/api/recordings/${rec.id}`)).statusCode).toBe(404);
    // Only the lesson's own classes can be chosen.
    expect((await teacher.client.patch(`/api/recordings/${rec.id}`, { assignmentIds: [crypto.randomUUID()] })).statusCode).toBe(400);
    // Choosing all of them is the same as the whole lesson.
    expect(json(await teacher.client.patch(`/api/recordings/${rec.id}`, { assignmentIds: [ta.id, ta2.id] })).audience).toEqual([]);
    expect((await student2.client.get(`/api/recordings/${rec.id}`)).statusCode).toBe(200);

    // «Asosiy material»: after the 3 free days it stays open without Premium (standard quality, no saving).
    await db
      .update(onlineLessons)
      .set({ startsAt: new Date(Date.now() - 5 * 86_400_000) })
      .where(eq(onlineLessons.id, id));
    await db
      .update(liveRecordings)
      .set({ endedAt: new Date(Date.now() - 5 * 86_400_000) })
      .where(eq(liveRecordings.id, rec.id));
    expect(json(await student.client.get(`/api/recordings/${rec.id}`)).access).toMatchObject({ qualities: [], premiumNeeded: true });
    expect(json(await teacher.client.patch(`/api/recordings/${rec.id}`, { essential: true })).recording.essential).toBe(true);
    expect(json(await student.client.get(`/api/recordings/${rec.id}`)).access).toMatchObject({ qualities: ['sd'], download: false, premiumNeeded: false, freeUntil: null });
    expect((await student.client.get(`/api/recordings/${rec.id}/file?q=sd`)).statusCode).toBe(200);
    expect(json(await student.client.get(`/api/recordings/${rec.id}/file?q=hq`)).error.code).toBe('premium_required');
    // Every change is audited.
    expect((await db.select().from(auditLogs).where(eq(auditLogs.action, 'recording.update'))).length).toBe(4);
  });

  it('without ffmpeg (shared hosting) a recording is kept as recorded: length and size from the browser, the free days play it', { timeout: 120_000 }, async () => {
    const saved = coreEnv.FFMPEG_PATH;
    coreEnv.FFMPEG_PATH = join(tmpdir(), 'm28-no-ffmpeg', 'ffmpeg');
    try {
      const { teacher, student, ta } = await school();
      const id = json(await teacher.client.post('/api/lessons', { assignmentId: ta.id, title: 'Optika', date: tomorrow(), time: '10:00', liveMode: 'platform' })).id;
      await startIn(id, 5);
      await teacher.client.post(`/api/lessons/${id}/live/start`);
      const rid = json(await teacher.client.post(`/api/lessons/${id}/recordings`, { mime: 'video/webm;codecs=vp8,opus' })).id as string;
      expect(json(await putChunk(teacher.client, rid, 0, webm))).toMatchObject({ nextSeq: 1 });
      expect((await teacher.client.post(`/api/recordings/${rid}/finish`, { keep: true, durationSec: 42, width: 1280, height: 720 })).statusCode).toBe(200);
      await vi.waitFor(async () => expect((await db.select().from(liveRecordings).where(eq(liveRecordings.id, rid)))[0]!.status).toBe('ready'), { timeout: 30_000, interval: 200 });
      const [r] = await db.select().from(liveRecordings).where(eq(liveRecordings.id, rid));
      expect(r).toMatchObject({ mime: 'video/webm', durationSec: 42, width: 1280, height: 720, sdFileId: null });
      // No 360p copy: a student without Premium watches the only file in the free days (otherwise never).
      expect(json(await student.client.get(`/api/recordings/${rid}`)).access).toMatchObject({ qualities: ['hq'], download: false, premiumNeeded: false });
      const ranged = await app.inject({ method: 'GET', url: `/api/recordings/${rid}/file`, headers: { cookie: student.client.cookie, range: 'bytes=0-99' } });
      expect([ranged.statusCode, ranged.headers['content-type']]).toEqual([206, 'video/webm']);
      expect(json(await student.client.get(`/api/lessons/${id}/recordings`)).items[0]).toMatchObject({ durationSec: 42, height: 720 });
      // A part the server closed (the teacher came back on another page, nothing measured): its length is the
      // time from its start to its last piece.
      const a = json(await teacher.client.post(`/api/lessons/${id}/recordings`, { mime: 'video/webm' })).id as string;
      await db
        .update(liveRecordings)
        .set({ startedAt: new Date(Date.now() - 65_000) })
        .where(eq(liveRecordings.id, a));
      expect(json(await putChunk(teacher.client, a, 0, webm.subarray(0, 1000)))).toMatchObject({ nextSeq: 1 });
      json(await teacher.client.post(`/api/lessons/${id}/recordings`, { mime: 'video/webm' }));
      const [closed] = await db.select().from(liveRecordings).where(eq(liveRecordings.id, a));
      expect(closed!.status).toBe('processing');
      expect(closed!.durationSec).toBeGreaterThanOrEqual(60);
      expect(closed!.durationSec).toBeLessThanOrEqual(70);
    } finally {
      coreEnv.FFMPEG_PATH = saved;
    }
  });

  it('one recording at a time; an abandoned upload is kept after a while, an empty one dropped', async () => {
    const { admin, teacher, ta } = await school();
    const id = json(await teacher.client.post('/api/lessons', { assignmentId: ta.id, title: 'Optika', date: tomorrow(), time: '10:00', liveMode: 'platform' })).id;
    await startIn(id, 5);
    await teacher.client.post(`/api/lessons/${id}/live/start`);
    const first = json(await teacher.client.post(`/api/lessons/${id}/recordings`, { mime: 'video/webm' })).id;
    expect(json(await putChunk(teacher.client, first, 0, webm.subarray(0, 1000)))).toMatchObject({ nextSeq: 1, bytes: 1000 });
    // The administrator is not the lesson's teacher: may not record it.
    expect((await admin.client.post(`/api/lessons/${id}/recordings`, { mime: 'video/webm' })).statusCode).toBe(403);
    // The same teacher's page came back: the uploaded part is kept as its own recording, a new one starts.
    const second = json(await teacher.client.post(`/api/lessons/${id}/recordings`, { mime: 'video/webm' })).id;
    expect(second).not.toBe(first);
    expect((await db.select().from(liveRecordings).where(eq(liveRecordings.id, first)))[0]!.status).toBe('processing');
    const closedPiece = await putChunk(teacher.client, first, 1, webm.subarray(1000, 2000));
    expect([closedPiece.statusCode, json(closedPiece).error.code]).toEqual([409, 'recording_closed']);

    // Nothing arrives for a long time: with bytes kept for processing, without bytes deleted.
    await db
      .update(liveRecordings)
      .set({ updatedAt: new Date(Date.now() - STALE_RECORDING_MS - 60_000) })
      .where(eq(liveRecordings.id, second));
    await runRecordingJobs();
    expect((await db.select().from(liveRecordings).where(eq(liveRecordings.id, second)))[0]!.status).toBe('deleted');
  });
});

describe('parents’ meetings', () => {
  async function meetingSchool() {
    const s = await school();
    // Only the administrator and the class's homeroom teacher hold its meeting.
    const denied = await s.teacher.client.post('/api/meetings', { classId: s.cls.id, date: tomorrow(), time: '18:00', topic: 'Chorak yakunlari' });
    expect(denied.statusCode).toBe(403);
    expect((await s.admin.client.patch(`/api/admin/classes/${s.cls.id}`, { homeroomTeacherId: s.teacher.user.id })).statusCode).toBe(200);
    expect(json(await s.teacher.client.get('/api/meetings/classes')).items).toEqual([expect.objectContaining({ id: s.cls.id, parents: 1 })]);
    return s;
  }

  it('invites the class’s linked parents; answers are kept; only they see and enter it', async () => {
    const { teacher, teacher2, parent, otherParent, student, cls } = await meetingSchool();
    const created = json(await teacher.client.post('/api/meetings', { classId: cls.id, date: tomorrow(), time: '18:00', durationMin: 45, topic: 'Chorak yakunlari', recordingPlanned: true }));
    expect(created.invited).toBe(1);
    const [invite] = await notes(parent.user.id, 'meeting.invite');
    expect(invite!.body).toContain('Sinf: 10-A');
    expect(invite!.body).toContain('Boshlanish vaqti: 18:00');
    expect(invite!.body).toContain('Mavzu: Chorak yakunlari');
    expect(invite!.body).toContain('Majlis yozib olinadi');
    expect(invite!.link).toBe(`/app/meetings/${created.id}`);
    expect(await notes(otherParent.user.id, 'meeting.invite')).toHaveLength(0);

    // «Qatnashaman», then «Bandman»: the last answer counts and its time is kept.
    expect(json(await parent.client.post(`/api/meetings/${created.id}/rsvp`, { rsvp: 'going' }))).toMatchObject({ rsvp: 'going', label: 'Qatnashaman' });
    expect(json(await parent.client.post(`/api/meetings/${created.id}/rsvp`, { rsvp: 'busy' })).rsvp).toBe('busy');
    const [inv] = await db.select().from(parentMeetingInvites).where(eq(parentMeetingInvites.meetingId, created.id));
    expect(inv).toMatchObject({ rsvp: 'busy' });
    expect(inv!.rsvpAt).toBeTruthy();
    expect((await otherParent.client.post(`/api/meetings/${created.id}/rsvp`, { rsvp: 'going' })).statusCode).toBe(404);
    expect((await student.client.post(`/api/meetings/${created.id}/rsvp`, { rsvp: 'going' })).statusCode).toBe(403);

    // Lists: the parent sees it with the answer; another parent and another teacher do not.
    expect(json(await parent.client.get('/api/meetings')).items).toEqual([expect.objectContaining({ id: created.id, myRsvp: 'busy', className: '10-A' })]);
    expect(json(await otherParent.client.get('/api/meetings')).items).toEqual([]);
    expect(json(await teacher2.client.get('/api/meetings')).items).toEqual([]);
    expect((await teacher2.client.get(`/api/meetings/${created.id}`)).statusCode).toBe(404);
    const hostView = json(await teacher.client.get(`/api/meetings/${created.id}`));
    expect(hostView).toMatchObject({ role: 'host', recordingPlanned: true });
    expect(hostView.invites).toEqual([expect.objectContaining({ parentId: parent.user.id, rsvp: 'busy', rsvpLabel: 'Bandman', children: ['Aliyev Vali'] })]);

    // Starting: not too early; then the parents are told and the parent joins.
    const early = await teacher.client.post(`/api/meetings/${created.id}/start`);
    expect(json(early).error.code).toBe('too_early');
    await db
      .update(parentMeetings)
      .set({ startsAt: new Date(Date.now() + 10 * 60_000) })
      .where(eq(parentMeetings.id, created.id));
    const host = json(await teacher.client.post(`/api/meetings/${created.id}/start`));
    const hg = await verifier.verify(host.token);
    expect([host.role, hg.video?.roomAdmin, hg.video?.room]).toEqual(['host', true, roomName(DEFAULT_SCHOOL_ID, 'meeting', created.id)]);
    expect(await notes(parent.user.id, 'meeting.started')).toHaveLength(1);

    // Recorded meeting: without consent the parent only listens; with consent may speak (no screen sharing).
    const listen = json(await parent.client.post(`/api/meetings/${created.id}/join`, {}));
    expect([listen.role, (await verifier.verify(listen.token)).video?.canPublish]).toEqual(['viewer', false]);
    const speak = json(await parent.client.post(`/api/meetings/${created.id}/join`, { consentRecording: true }));
    const sg = await verifier.verify(speak.token);
    expect([speak.role, sg.video?.canPublish, sg.video?.canPublishSources]).toEqual(['speaker', true, ['microphone', 'camera']]);
    expect((await db.select().from(parentMeetingInvites).where(eq(parentMeetingInvites.meetingId, created.id)))[0]!.recordingConsentAt).toBeTruthy();
    expect((await otherParent.client.post(`/api/meetings/${created.id}/join`, {})).statusCode).toBe(404);
    expect((await student.client.post(`/api/meetings/${created.id}/join`, {})).statusCode).toBe(403);
    expect((await teacher2.client.post(`/api/meetings/${created.id}/join`, {})).statusCode).toBe(403);
    expect((await parent.client.post(`/api/meetings/${created.id}/end`)).statusCode).toBe(403);
  });

  it('records only when announced; absent parents get the link, then a daily reminder until they watch it', { timeout: 120_000 }, async () => {
    const { teacher, parent, admin, cls } = await meetingSchool();
    // A second linked parent of the class (another child) who will attend.
    const kid = await userClient(app, 'student', 'student9', { classId: cls.id });
    const parent2 = await userClient(app, 'parent', 'parent9');
    const code = json(await admin.client.post(`/api/admin/students/${kid.user.id}/parent-code`)).code;
    await markVerified(parent2.user.id, kid.user.id);
    expect((await parent2.client.post('/api/parent/link', { code })).statusCode).toBe(200);

    const plain = json(await teacher.client.post('/api/meetings', { classId: cls.id, date: tomorrow(), time: '17:00', topic: 'Yozilmaydigan majlis' })).id;
    const id = json(await teacher.client.post('/api/meetings', { classId: cls.id, date: tomorrow(), time: '18:00', topic: 'Chorak yakunlari', recordingPlanned: true })).id;
    for (const m of [plain, id])
      await db
        .update(parentMeetings)
        .set({ startsAt: new Date(Date.now() + 5 * 60_000) })
        .where(eq(parentMeetings.id, m));
    await teacher.client.post(`/api/meetings/${plain}/start`);
    const refused = await teacher.client.post(`/api/meetings/${plain}/recordings`, { mime: 'video/webm' });
    expect([refused.statusCode, json(refused).error.code]).toEqual([403, 'recording_not_announced']);
    await teacher.client.post(`/api/meetings/${id}/start`);
    expect((await parent.client.post(`/api/meetings/${id}/recordings`, { mime: 'video/webm' })).statusCode).toBe(403);

    // parent2 attends (15 minutes of heartbeats); parent does not.
    const t0 = Date.now();
    for (let i = 0; i <= 45; i++) await markPresence('meeting', id, parent2.user.id, new Date(t0 + i * 20_000));
    const rec = await recordAndSave(teacher.client, `/api/meetings/${id}/recordings`);
    expect(rec.status).toBe('ready');
    expect((await teacher.client.post(`/api/meetings/${id}/end`)).statusCode).toBe(200);
    expect(lkCalls.some((c) => c.path.endsWith('/DeleteRoom') && (c.body as { room: string }).room === roomName(DEFAULT_SCHOOL_ID, 'meeting', id))).toBe(true);

    // The class's parents watch without Premium (no saving); the host may save and manage.
    expect(json(await parent.client.get(`/api/recordings/${rec.id}`)).access).toMatchObject({ qualities: ['hq', 'sd'], download: false, premiumNeeded: false });
    expect(json(await teacher.client.get(`/api/recordings/${rec.id}`)).access).toMatchObject({ download: true, manage: true });

    // 10:00 in Tashkent tomorrow: the absent parent gets the link once; the one who attended gets nothing.
    const morning = schoolDateTime(tomorrow(), '10:00')!;
    await runMeetingJobs(morning);
    expect(await notes(parent.user.id, 'meeting.recording')).toHaveLength(1);
    expect(await notes(parent2.user.id, 'meeting.recording')).toHaveLength(0);
    // The same day again: nothing new. A day later: one reminder.
    await runMeetingJobs(new Date(morning.getTime() + 3_600_000));
    expect(await notes(parent.user.id, 'meeting.reminder')).toHaveLength(0);
    await runMeetingJobs(new Date(morning.getTime() + 24 * 3_600_000));
    expect(await notes(parent.user.id, 'meeting.reminder')).toHaveLength(1);
    // At night no reminder is sent (school clock).
    await runMeetingJobs(schoolDateTime(schoolClock(new Date(morning.getTime() + 3 * 86_400_000)).date, '23:30')!);
    expect(await notes(parent.user.id, 'meeting.reminder')).toHaveLength(1);

    // The parent really watches: the reminders stop.
    const v = json(await parent.client.post(`/api/recordings/${rec.id}/progress`, { deltaSec: 4, positionSec: 4, ended: true, quality: 'hq' }));
    expect(v.viewedNow).toBe(true);
    await runMeetingJobs(new Date(morning.getTime() + 4 * 86_400_000));
    expect(await notes(parent.user.id, 'meeting.reminder')).toHaveLength(1);
    const hostView = json(await teacher.client.get(`/api/meetings/${id}`));
    const row = hostView.invites.find((i: { parentId: string }) => i.parentId === parent.user.id);
    expect(row.viewedAt).toBeTruthy();
    expect(hostView.invites.find((i: { parentId: string }) => i.parentId === parent2.user.id).attendedSeconds).toBeGreaterThanOrEqual(600);
  });

  it('reminds the parents (not those who are busy) and the host 15 minutes before — once', async () => {
    const { teacher, parent, otherParent, admin, cls } = await meetingSchool();
    const kid = await userClient(app, 'student', 'student8', { classId: cls.id });
    const busy = await userClient(app, 'parent', 'parent8');
    const code = json(await admin.client.post(`/api/admin/students/${kid.user.id}/parent-code`)).code;
    await markVerified(busy.user.id, kid.user.id);
    expect((await busy.client.post('/api/parent/link', { code })).statusCode).toBe(200);
    const created = json(await teacher.client.post('/api/meetings', { classId: cls.id, date: tomorrow(), time: '18:00', topic: 'Chorak yakunlari' }));
    expect(created.invited).toBe(2);
    expect((await busy.client.post(`/api/meetings/${created.id}/rsvp`, { rsvp: 'busy' })).statusCode).toBe(200);
    const startsIn = (min: number) =>
      db
        .update(parentMeetings)
        .set({ startsAt: new Date(Date.now() + min * 60_000) })
        .where(eq(parentMeetings.id, created.id));
    // Set just now: the invitation is fresh, no reminder.
    await startsIn(12);
    expect(await sendMeetingsStartingSoon()).toBe(0);
    await db
      .update(parentMeetings)
      .set({ createdAt: new Date(Date.now() - 3_600_000) })
      .where(eq(parentMeetings.id, created.id));
    await startsIn(40);
    expect(await sendMeetingsStartingSoon()).toBe(0);
    await startsIn(12);
    expect(await sendMeetingsStartingSoon()).toBe(2);
    expect(await sendMeetingsStartingSoon()).toBe(0);
    const [n] = await notes(parent.user.id, 'meeting.soon');
    expect(n).toMatchObject({ title: 'Majlis 12 daqiqadan keyin', link: `/app/meetings/${created.id}` });
    expect(n!.body).toContain('Sinf: 10-A');
    expect(n!.body).toContain('Mavzu: Chorak yakunlari');
    expect(await notes(teacher.user.id, 'meeting.soon')).toHaveLength(1);
    expect(await notes(busy.user.id, 'meeting.soon')).toHaveLength(0);
    expect(await notes(otherParent.user.id, 'meeting.soon')).toHaveLength(0);
    // A started meeting is not reminded about.
    await db.update(parentMeetings).set({ status: 'live' }).where(eq(parentMeetings.id, created.id));
    await db.delete(notifications).where(eq(notifications.kind, 'meeting.soon'));
    expect(await sendMeetingsStartingSoon()).toBe(0);
  });

  it('cancelling tells the parents; a forgotten open meeting closes by itself', async () => {
    const { teacher, parent, cls } = await meetingSchool();
    const a = json(await teacher.client.post('/api/meetings', { classId: cls.id, date: tomorrow(), time: '18:00', topic: 'Bekor qilinadigan' })).id;
    expect((await parent.client.post(`/api/meetings/${a}/cancel`, {})).statusCode).toBe(403);
    expect((await teacher.client.post(`/api/meetings/${a}/cancel`, { reason: 'Bayram' })).statusCode).toBe(200);
    const [c] = await notes(parent.user.id, 'meeting.cancelled');
    expect(c!.body).toContain('Sabab: Bayram');
    expect(json(await parent.client.post(`/api/meetings/${a}/rsvp`, { rsvp: 'going' })).error.code).toBe('conflict');

    const b = json(await teacher.client.post('/api/meetings', { classId: cls.id, date: tomorrow(), time: '18:00', topic: 'Unutilgan' })).id;
    await db
      .update(parentMeetings)
      .set({ startsAt: new Date(Date.now() + 60_000) })
      .where(eq(parentMeetings.id, b));
    await teacher.client.post(`/api/meetings/${b}/start`);
    await runMeetingJobs(new Date(Date.now() + 3 * 3_600_000));
    expect((await db.select().from(parentMeetings).where(eq(parentMeetings.id, b)))[0]!.status).toBe('ended');
  });
});

describe('the free Premium trial', () => {
  it('once per person, warned a day before the end, never renewed by itself', async () => {
    const { teacher, student } = await school();
    expect(json(await student.client.get('/api/me/subscription')).trial).toEqual({ available: true, days: 3 });
    const started = json(await student.client.post('/api/me/premium/trial')).premium;
    expect(started).toMatchObject({ active: true, source: 'trial', daysLeft: 3 });
    expect(await notes(student.user.id, 'premium.trial_started')).toHaveLength(1);
    const again = await student.client.post('/api/me/premium/trial');
    expect([again.statusCode, json(again).error.code]).toEqual([409, 'premium_active']);
    expect(json(await student.client.get('/api/me/subscription')).trial.available).toBe(false);
    const t = await teacher.client.post('/api/me/premium/trial');
    expect([t.statusCode, json(t).error.code]).toEqual([403, 'trial_not_needed']);

    const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.userId, student.user.id));
    await sendSubscriptionReminders(new Date(sub!.endsAt.getTime() - 20 * 3_600_000));
    await sendSubscriptionReminders(new Date(sub!.endsAt.getTime() - 10 * 3_600_000));
    expect(await notes(student.user.id, 'premium.trial_ending')).toHaveLength(1);
    await sendSubscriptionReminders(new Date(sub!.endsAt.getTime() + 3_600_000));
    expect(await notes(student.user.id, 'premium.trial_ended')).toHaveLength(1);

    // After it ended: no new period appeared, and the trial cannot be taken again.
    await db
      .update(subscriptions)
      .set({ endsAt: new Date(Date.now() - 60_000) })
      .where(eq(subscriptions.id, sub!.id));
    expect(await db.select().from(subscriptions).where(eq(subscriptions.userId, student.user.id))).toHaveLength(1);
    expect(json(await student.client.get('/api/me/subscription')).premium.active).toBe(false);
    const used = await student.client.post('/api/me/premium/trial');
    expect([used.statusCode, json(used).error.code]).toEqual([409, 'trial_used']);
  });
});

/** TEST-ONLY: the consent as given before 2026-12 — the child decides (accepting it started nothing). */
async function earlierConsent(studentId: string) {
  await db.execute(sql`update location_consents set consent_version = '2026-11' where student_id = ${studentId}`);
  await db.delete(locationShares).where(eq(locationShares.studentId, studentId));
}

describe('location sharing sessions', () => {
  it('accepting (2026-12) starts it; under an earlier consent only inside a session the child started; an old point is not live', async () => {
    const { student, parent } = await school();
    const url = `/api/parent/children/${student.user.id}/location`;
    const TASHKENT = { lat: 41.311081, lng: 69.240562, accuracy: 12, source: 'web' };
    // Nobody may see it yet: no session can start.
    expect(json(await student.client.post('/api/me/location/share', { minutes: 30, source: 'web' })).error.code).toBe('location_not_shared');
    await premium(parent.user.id);
    await parent.client.post(url);
    const consent = json(await student.client.get('/api/me/location')).requests[0];
    // Consent 2026-12: accepting starts a session without an end (only a parent stops it).
    expect(json(await student.client.post(`/api/me/location/consents/${consent.id}/accept`, { source: 'web' })).share).toMatchObject({ source: 'web', persistent: true });
    await earlierConsent(student.user.id);

    // Under an earlier consent a consent alone sends nothing from the website: the child starts a session (15 min – 12 h).
    expect(json(await student.client.post('/api/me/location', TASHKENT)).error.code).toBe('sharing_off');
    expect((await student.client.post('/api/me/location/share', { minutes: 5, source: 'web' })).statusCode).toBe(400);
    expect((await student.client.post('/api/me/location/share', { minutes: 800, source: 'web' })).statusCode).toBe(400);
    const s = json(await student.client.post('/api/me/location/share', { minutes: 30, source: 'web' }));
    expect(s.share).toMatchObject({ source: 'web' });
    expect(new Date(s.share.until).getTime() - Date.now()).toBeGreaterThan(29 * 60_000);
    expect(await notes(parent.user.id, 'location.sharing')).toHaveLength(1);
    expect(json(await student.client.post('/api/me/location', TASHKENT))).toMatchObject({ ok: true, viewers: 1 });
    const seen = json(await parent.client.get(url));
    expect(seen.share).toMatchObject({ source: 'web' });
    expect(seen.position).toMatchObject({ lat: TASHKENT.lat, lng: TASHKENT.lng, source: 'web', live: true });

    // An old position (no GPS or internet for a while) is shown with its time, not as live.
    await db
      .update(locationPositions)
      .set({ recordedAt: new Date(Date.now() - 15 * 60_000) })
      .where(eq(locationPositions.studentId, student.user.id));
    expect(json(await parent.client.get(url)).position.live).toBe(false);

    // The child stops: the session and the point are gone, nothing more is accepted.
    expect(json(await student.client.del('/api/me/location/share')).share).toBeNull();
    expect(json(await parent.client.get(url)).position).toBeNull();
    expect(json(await student.client.post('/api/me/location', TASHKENT)).error.code).toBe('sharing_off');
    // Teachers and the administrator have no way to it.
    expect((await parent.client.post('/api/me/location/share', { minutes: 30 })).statusCode).toBe(403);
  });

  it('closed-app sending: a token for one app session that can only send positions, until the session ends', async () => {
    const { student, parent, teacher } = await school();
    const url = `/api/parent/children/${student.user.id}/location`;
    await premium(parent.user.id);
    await parent.client.post(url);
    const consent = json(await student.client.get('/api/me/location')).requests[0];
    await student.client.post(`/api/me/location/consents/${consent.id}/accept`);
    // The child-controlled rules (switching the closed-app sending off, «To‘xtatish») are an earlier consent's.
    await earlierConsent(student.user.id);
    /** The phone in the background: no sign-in, only the session's token. */
    const push = (token: string, lat = 41.3) =>
      app.inject({
        method: 'POST',
        url: '/api/location/push',
        payload: { lat, lng: 69.24, accuracy: 20 },
        headers: { 'x-m28-csrf': '1', 'x-m28-share-token': token, 'content-type': 'application/json' },
      });

    // Only for a session started in the app (not the website), only by the child.
    expect(json(await student.client.post('/api/me/location/share/background')).error.code).toBe('sharing_off');
    await student.client.post('/api/me/location/share', { minutes: 30, source: 'web' });
    expect(json(await student.client.post('/api/me/location/share/background')).error.code).toBe('sharing_off');
    await student.client.post('/api/me/location/share', { minutes: 30, source: 'app' });
    expect((await teacher.client.post('/api/me/location/share/background')).statusCode).toBe(403);
    const issued = json(await student.client.post('/api/me/location/share/background'));
    expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Only its hash is kept.
    const [row] = await db.select().from(locationShares).where(eq(locationShares.studentId, student.user.id));
    expect(row!.pushTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row!.pushTokenHash).not.toContain(issued.token);

    // The phone sends with it: the parent sees the point from the app, live.
    expect(json(await push(issued.token, 41.299))).toMatchObject({ ok: true, viewers: 1 });
    expect(json(await parent.client.get(url)).position).toMatchObject({ lat: 41.299, source: 'app', live: true });
    // A made-up token, none, or the account's sign-in instead: refused.
    expect([(await push('x'.repeat(43))).statusCode, (await push('')).statusCode]).toEqual([401, 401]);
    expect(json(await push('x'.repeat(43))).error.code).toBe('push_token_invalid');

    // The option switched off: the token no longer works (the session goes on while the app is open).
    expect((await student.client.del('/api/me/location/share/background')).statusCode).toBe(200);
    expect((await push(issued.token)).statusCode).toBe(401);
    // A new token; the session's end stops it.
    const again = json(await student.client.post('/api/me/location/share/background')).token as string;
    expect((await push(again)).statusCode).toBe(200);
    await db
      .update(locationShares)
      .set({ until: new Date(Date.now() - 1000) })
      .where(eq(locationShares.studentId, student.user.id));
    expect(json(await push(again)).error.code).toBe('sharing_off');
    // A new session never inherits the old token; «To‘xtatish» ends it too.
    await student.client.post('/api/me/location/share', { minutes: 30, source: 'app' });
    expect((await push(again)).statusCode).toBe(401);
    const third = json(await student.client.post('/api/me/location/share/background')).token as string;
    expect((await push(third)).statusCode).toBe(200);
    await student.client.del('/api/me/location/share');
    expect((await push(third)).statusCode).toBe(401);
    expect(json(await parent.client.get(url)).position).toBeNull();
  });
});

describe('the app’s way into a room and LiveKit’s webhook', () => {
  it('a one-time ticket signs the app’s web view in, once', async () => {
    const { student } = await school();
    const id = '11111111-1111-4111-8111-111111111111';
    const t = json(await student.client.post('/api/live/ticket', { kind: 'lesson', id })).ticket;
    const view = new Client(app);
    expect((await view.post('/api/live/ticket/redeem', { ticket: t, kind: 'meeting', id })).statusCode).toBe(401);
    const t2 = json(await student.client.post('/api/live/ticket', { kind: 'lesson', id })).ticket;
    const ok = await view.post('/api/live/ticket/redeem', { ticket: t2, kind: 'lesson', id });
    expect(ok.statusCode).toBe(200);
    expect(json(await view.get('/api/auth/session')).user.id).toBe(student.user.id);
    const second = new Client(app);
    expect((await second.post('/api/live/ticket/redeem', { ticket: t2, kind: 'lesson', id })).statusCode).toBe(401);
  });

  it('«Ulanishni tekshirish»: a private, short room per check; nothing about it counts as attendance', async () => {
    const { teacher, student, ta } = await school();
    const anon = new Client(app);
    expect((await anon.post('/api/live/check', {})).statusCode).toBe(401);
    const a = json(await teacher.client.post('/api/live/check', {}));
    const b = json(await teacher.client.post('/api/live/check', {}));
    expect(a).toMatchObject({ publishMedia: true, expiresInSeconds: 600 });
    expect(a.url).toBe(coreEnv.LIVEKIT_URL);
    // Each check its own random room — no lesson's or meeting's name, no user id as the identity.
    expect(a.room).toMatch(/^m28check\.[0-9a-f]{24}$/);
    expect(a.room).not.toBe(b.room);
    const claims = await verifier.verify(a.token);
    expect(claims.sub).toBe(`check-${teacher.user.id}`);
    expect(claims.video).toMatchObject({ room: a.room, roomJoin: true, canPublish: true, canPublishData: false });
    expect(claims.video?.roomAdmin).toBeFalsy();
    expect((claims.exp ?? 0) - (claims.nbf ?? Math.floor(Date.now() / 1000))).toBeLessThanOrEqual(600);
    // A student checks receiving only (no camera or microphone test).
    expect(json(await student.client.post('/api/live/check', {})).publishMedia).toBe(false);
    // LiveKit's webhook for the check room is accepted and ignored.
    const id = json(await teacher.client.post('/api/lessons', { assignmentId: ta.id, title: 'Optika', date: tomorrow(), time: '10:00', liveMode: 'platform' })).id;
    const body = JSON.stringify({ event: 'participant_joined', room: { name: a.room }, participant: { identity: `check-${teacher.user.id}` } });
    const at = new AccessToken(KEY, SECRET);
    at.sha256 = createHash('sha256').update(body).digest('base64');
    const ok = await app.inject({ method: 'POST', url: '/hooks/livekit', payload: body, headers: { 'content-type': 'application/webhook+json', authorization: await at.toJwt() } });
    expect(ok.statusCode).toBe(200);
    expect(await db.select().from(liveAttendance).where(eq(liveAttendance.refId, id))).toEqual([]);
    expect(await db.select().from(liveAttendance)).toEqual([]);
  });

  it('accepts only signed webhooks and records who joined', async () => {
    const { teacher, student, ta } = await school();
    const id = json(await teacher.client.post('/api/lessons', { assignmentId: ta.id, title: 'Optika', date: tomorrow(), time: '10:00', liveMode: 'platform' })).id;
    const body = JSON.stringify({ event: 'participant_joined', room: { name: roomName(DEFAULT_SCHOOL_ID, 'lesson', id) }, participant: { identity: student.user.id } });
    const at = new AccessToken(KEY, SECRET);
    at.sha256 = createHash('sha256').update(body).digest('base64');
    const auth = await at.toJwt();
    const bad = await app.inject({ method: 'POST', url: '/hooks/livekit', payload: body, headers: { 'content-type': 'application/webhook+json', authorization: 'Bearer x.y.z' } });
    expect(bad.statusCode).toBe(401);
    const forged = await app.inject({ method: 'POST', url: '/hooks/livekit', payload: `${body} `, headers: { 'content-type': 'application/webhook+json', authorization: auth } });
    expect(forged.statusCode).toBe(401);
    const ok = await app.inject({ method: 'POST', url: '/hooks/livekit', payload: body, headers: { 'content-type': 'application/webhook+json', authorization: auth } });
    expect([ok.statusCode, json(ok).event]).toEqual([200, 'participant_joined']);
    const rows = await db.select().from(liveAttendance).where(eq(liveAttendance.refId, id));
    expect(rows).toEqual([expect.objectContaining({ userId: student.user.id, kind: 'lesson' })]);
  });
});
