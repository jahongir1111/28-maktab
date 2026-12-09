import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { env as coreEnv } from '@m28/core/config.js';
import { db, pool } from '@m28/core/db/index.js';
import { liveRecordings, notifications, schoolBroadcasts } from '@m28/core/db/schema.js';
import { closeForgottenBroadcasts } from '@m28/core/services/broadcasts.js';
import { json, makeApp, markVerified, resetData, userClient } from './helpers.js';

/**
 * «Maktab efiri» — the administration's live broadcasts (core services/broadcasts.ts), without a LiveKit
 * server (the video through the website, live-relay.ts): who may start, who is told and may watch (the
 * chosen classes and roles only), one on air at a time, the stream's pieces, the recording's audience, the end.
 * Every account here is TEST-ONLY.
 */
let app: FastifyInstance;
const saved = { url: coreEnv.LIVEKIT_URL, key: coreEnv.LIVEKIT_API_KEY, secret: coreEnv.LIVEKIT_API_SECRET };

beforeAll(async () => {
  Object.assign(coreEnv, { LIVEKIT_URL: undefined, LIVEKIT_API_KEY: undefined, LIVEKIT_API_SECRET: undefined });
  app = await makeApp();
});
afterAll(async () => {
  Object.assign(coreEnv, { LIVEKIT_URL: saved.url, LIVEKIT_API_KEY: saved.key, LIVEKIT_API_SECRET: saved.secret });
  await app.close();
  await pool.end();
});
beforeEach(async () => {
  await resetData();
});

async function school() {
  const admin = await userClient(app, 'admin', 'admin1', { fullName: 'Rahimova Dilnoza' });
  const admin2 = await userClient(app, 'admin', 'admin2');
  const a = json(await admin.client.post('/api/admin/classes', { name: '9-A', gradeLevel: 9 })).item;
  const b = json(await admin.client.post('/api/admin/classes', { name: '9-B', gradeLevel: 9 })).item;
  const subj = json(await admin.client.post('/api/admin/subjects', { name: 'Tarix' })).item;
  const teacherA = await userClient(app, 'teacher', 'teacherA');
  const teacherB = await userClient(app, 'teacher', 'teacherB');
  await admin.client.post('/api/admin/assignments', { teacherId: teacherA.user.id, classId: a.id, subjectId: subj.id });
  await admin.client.post('/api/admin/assignments', { teacherId: teacherB.user.id, classId: b.id, subjectId: subj.id });
  const studentA = await userClient(app, 'student', 'studentA', { classId: a.id, fullName: 'Aliyev Vali' });
  const studentB = await userClient(app, 'student', 'studentB', { classId: b.id });
  const parentA = await userClient(app, 'parent', 'parentA', { fullName: 'Aliyeva Malika' });
  const code = json(await admin.client.post(`/api/admin/students/${studentA.user.id}/parent-code`)).code;
  await markVerified(parentA.user.id, studentA.user.id);
  expect((await parentA.client.post('/api/parent/link', { code })).statusCode).toBe(200);
  return { admin, admin2, a, b, teacherA, teacherB, studentA, studentB, parentA };
}

const piece = (c: { cookie: string }, id: string, seq: number, sid = 'adminpage1') =>
  app.inject({
    method: 'POST',
    url: `/api/live/relay/broadcast/${id}/${seq}?mime=${encodeURIComponent('video/webm;codecs=vp8,opus')}&cam=1&sid=${sid}`,
    payload: Buffer.from(`piece-${seq}`),
    headers: { cookie: c.cookie, 'x-m28-csrf': '1', 'content-type': 'application/octet-stream' },
  });
const notes = (userId: string) =>
  db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.kind, 'broadcast.started')));

describe('the administration’s broadcasts', () => {
  it('an administrator goes on air for chosen classes and roles: only they are told and may watch', async () => {
    const { admin, admin2, a, teacherA, teacherB, studentA, studentB, parentA } = await school();
    // Only the administration starts one; something must be chosen.
    expect((await teacherA.client.post('/api/broadcasts', { title: 'Salom', scope: 'school', students: true, teachers: true, parents: false })).statusCode).toBe(403);
    expect((await admin.client.post('/api/broadcasts', { title: 'Salom', scope: 'school', students: false, teachers: false, parents: false })).statusCode).toBe(400);
    expect((await admin.client.post('/api/broadcasts', { title: 'Salom', scope: 'classes', classIds: [], students: true, teachers: false, parents: false })).statusCode).toBe(400);

    const started = json(await admin.client.post('/api/broadcasts', { title: 'Direktor murojaati', scope: 'classes', classIds: [a.id], students: true, teachers: true, parents: true }));
    expect(started).toMatchObject({ rejoined: false, audience: 3 });
    const id = started.id as string;
    // Told: 9-A's student, its teacher and the student's parent — nobody of 9-B.
    for (const u of [studentA, teacherA, parentA]) expect(await notes(u.user.id)).toHaveLength(1);
    for (const u of [studentB, teacherB]) expect(await notes(u.user.id)).toHaveLength(0);
    expect((await notes(studentA.user.id))[0]).toMatchObject({ title: 'Maktab jonli efiri boshlandi', link: `/app/broadcasts/${id}` });

    // What each one sees.
    const view = json(await studentA.client.get(`/api/broadcasts/${id}`));
    expect(view).toMatchObject({ title: 'Direktor murojaati', onAir: true, role: 'viewer', manage: false, audience: '9-A sinflari · o‘quvchilar, o‘qituvchilar, ota-onalar' });
    expect(json(await admin.client.get(`/api/broadcasts/${id}`))).toMatchObject({ role: 'host', manage: true });
    expect(json(await admin2.client.get(`/api/broadcasts/${id}`))).toMatchObject({ role: 'viewer', manage: true });
    expect((await studentB.client.get(`/api/broadcasts/${id}`)).statusCode).toBe(404);
    expect((await teacherB.client.get(`/api/broadcasts/${id}`)).statusCode).toBe(404);
    expect(json(await studentA.client.get('/api/broadcasts')).items.map((x: { id: string }) => x.id)).toEqual([id]);
    expect(json(await studentB.client.get('/api/broadcasts')).items).toEqual([]);

    // One on air at a time: the host rejoins it, another administrator must wait for its end.
    expect(json(await admin.client.post('/api/broadcasts', { title: 'Yana', scope: 'school', students: true, teachers: false, parents: false }))).toMatchObject({ id, rejoined: true });
    const busy = await admin2.client.post('/api/broadcasts', { title: 'Boshqa', scope: 'school', students: true, teachers: false, parents: false });
    expect([busy.statusCode, json(busy).error.code]).toEqual([409, 'broadcast_on_air']);

    // Entering: the host sends, the audience watches (through the website: nothing to sign).
    expect(json(await admin.client.post(`/api/broadcasts/${id}/join`))).toMatchObject({ mode: 'relay', role: 'host', token: null });
    expect(json(await parentA.client.post(`/api/broadcasts/${id}/join`))).toMatchObject({ mode: 'relay', role: 'viewer' });
    expect((await studentB.client.post(`/api/broadcasts/${id}/join`)).statusCode).toBe(404);
    // The stream's pieces: only the host's device sends; the audience reads them, nobody else.
    expect((await piece(admin2.client, id, 0)).statusCode).toBe(403);
    expect((await piece(studentA.client, id, 0)).statusCode).toBe(403);
    for (const n of [0, 1]) expect((await piece(admin.client, id, n)).statusCode).toBe(200);
    const got = await app.inject({ method: 'GET', url: `/api/live/relay/broadcast/${id}/1`, headers: { cookie: studentA.client.cookie } });
    expect([got.statusCode, got.rawPayload.toString()]).toEqual([200, 'piece-1']);
    expect((await app.inject({ method: 'GET', url: `/api/live/relay/broadcast/${id}/1`, headers: { cookie: studentB.client.cookie } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/api/live/relay/broadcast/${id}/1`, headers: { cookie: teacherB.client.cookie } })).statusCode).toBe(404);

    // Who watched (the administrators): names and roles.
    await studentA.client.post(`/api/broadcasts/${id}/presence`);
    const watched = json(await admin.client.get(`/api/broadcasts/${id}/attendance`)).items;
    expect(watched.map((w: { fullName: string }) => w.fullName)).toEqual(expect.arrayContaining(['Aliyev Vali', 'Aliyeva Malika']));
    expect((await teacherA.client.get(`/api/broadcasts/${id}/attendance`)).statusCode).toBe(403);

    // The recording: only the host's page, only on air; its audience is the broadcast's (no Premium).
    expect((await admin2.client.post(`/api/broadcasts/${id}/recordings`, { mime: 'video/webm' })).statusCode).toBe(403);
    const rec = json(await admin.client.post(`/api/broadcasts/${id}/recordings`, { mime: 'video/webm;codecs=vp8,opus' }));
    await db.update(liveRecordings).set({ status: 'ready', durationSec: 30 }).where(eq(liveRecordings.id, rec.id));
    expect(json(await studentA.client.get(`/api/recordings/${rec.id}`)).access).toMatchObject({ qualities: ['hq'], premiumNeeded: false, manage: false });
    expect(json(await parentA.client.get(`/api/recordings/${rec.id}`)).access).toMatchObject({ qualities: ['hq'], manage: false });
    expect(json(await admin2.client.get(`/api/recordings/${rec.id}`)).access).toMatchObject({ manage: true });
    expect((await studentB.client.get(`/api/recordings/${rec.id}`)).statusCode).toBe(404);
    expect(json(await studentA.client.get(`/api/broadcasts/${id}`)).recordings.map((r: { id: string }) => r.id)).toEqual([rec.id]);

    // The end: the pieces are gone, everyone is told it ended.
    expect((await teacherA.client.post(`/api/broadcasts/${id}/end`)).statusCode).toBe(403);
    expect((await admin.client.post(`/api/broadcasts/${id}/end`)).statusCode).toBe(200);
    expect(json(await studentA.client.get(`/api/broadcasts/${id}`))).toMatchObject({ onAir: false, status: 'ended' });
    const late = await app.inject({ method: 'GET', url: `/api/live/relay/broadcast/${id}/1`, headers: { cookie: studentA.client.cookie } });
    expect([late.statusCode, json(late).error.code]).toEqual([409, 'live_ended']);
    expect((await piece(admin.client, id, 2)).statusCode).toBe(409);
    const again = await studentA.client.post(`/api/broadcasts/${id}/join`);
    expect([again.statusCode, json(again).error.code]).toEqual([409, 'live_ended']);
    // Now another one may start.
    expect(json(await admin2.client.post('/api/broadcasts', { title: 'Boshqa', scope: 'school', students: false, teachers: true, parents: false }))).toMatchObject({ rejoined: false });
  });

  it('the whole school: every student and teacher; parents only when chosen; a forgotten one closes itself', async () => {
    const { admin, teacherA, teacherB, studentA, studentB, parentA } = await school();
    const { id } = json(await admin.client.post('/api/broadcasts', { title: 'Bayram tabrigi', scope: 'school', students: true, teachers: true, parents: false, record: false }));
    for (const u of [studentA, studentB, teacherA, teacherB]) expect((await u.client.get(`/api/broadcasts/${id}`)).statusCode).toBe(200);
    expect((await parentA.client.get(`/api/broadcasts/${id}`)).statusCode).toBe(404);
    expect(await notes(parentA.user.id)).toHaveLength(0);
    // Not to be recorded (chosen at the start): the host's page cannot record it.
    const refused = await admin.client.post(`/api/broadcasts/${id}/recordings`, { mime: 'video/webm' });
    expect([refused.statusCode, json(refused).error.code]).toEqual([403, 'recording_not_announced']);
    // The host's browser closed hours ago: the background job closes it.
    await db
      .update(schoolBroadcasts)
      .set({ startedAt: new Date(Date.now() - 7 * 3_600_000) })
      .where(eq(schoolBroadcasts.id, id));
    expect(await closeForgottenBroadcasts()).toBe(1);
    expect(json(await studentA.client.get(`/api/broadcasts/${id}`)).status).toBe('ended');
  });
});
