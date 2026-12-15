import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { locationPositions, locationShares, payments, subscriptions } from '@m28/core/db/schema.js';
import { accuracyLevel, distanceM, fixTime, judgeFix } from '@m28/core/services/location.js';
import { json, makeApp, markVerified, resetData, userClient } from './helpers.js';

/**
 * Where the phone is, is where the parent's map shows it: coordinates go from the device to the database and back
 * unchanged (no rounding, no swapped latitude/longitude), with the time the fix was TAKEN (a late or cached fix
 * is never shown as now), a coarse fix never throws a precise one to another street, a browser's IP-address guess
 * and a fake-GPS app are refused, and the phone's GPS / contact state reaches the parent. TEST-ONLY people.
 */
let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(resetData);

async function premium(userId: string) {
  const [order] = await db.insert(payments).values({ userId, planId: '1m', months: 1, amountTiyin: 2_500_000, provider: 'manual', method: 'card', status: 'paid', paidAt: new Date() }).returning();
  await db.insert(subscriptions).values({ userId, planId: '1m', paymentId: order!.id, startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 30 * 86_400_000) });
}

/** A parent who sees the child's location (verified, Premium, accepted), the child sharing from the app. */
async function sharing() {
  const admin = await userClient(app, 'admin', 'admin1');
  const student = await userClient(app, 'student', 'student1', { fullName: 'Aliyev Vali' });
  const parent = await userClient(app, 'parent', 'parent1', { fullName: 'Aliyeva Malika' });
  const code = json(await admin.client.post(`/api/admin/students/${student.user.id}/parent-code`)).code;
  await markVerified(parent.user.id, student.user.id);
  expect((await parent.client.post('/api/parent/link', { code })).statusCode).toBe(200);
  await premium(parent.user.id);
  const url = `/api/parent/children/${student.user.id}/location`;
  await parent.client.post(url);
  const consent = json(await student.client.get('/api/me/location')).requests[0];
  expect((await student.client.post(`/api/me/location/consents/${consent.id}/accept`, { source: 'app' })).statusCode).toBe(200);
  const view = async () => json(await parent.client.get(url));
  const stored = async () => (await db.select().from(locationPositions).where(eq(locationPositions.studentId, student.user.id)))[0];
  return { admin, student, parent, url, view, stored };
}

/** The Amir Temur square in Tashkent, then a point 1.2 km north-east (Yunusobod direction). */
const HOME = { lat: 41.311081, lng: 69.240562 };
const AWAY = { lat: 41.320148, lng: 69.249721 };

describe('location accuracy — pure rules', () => {
  it('judgeFix: older never wins, better or truly newer wins, a coarse fix near a precise one is kept out', () => {
    const now = new Date();
    const prev = { ...HOME, accuracyM: 12, recordedAt: new Date(now.getTime() - 30_000) };
    expect(judgeFix(null, { ...HOME, accuracyM: 500, at: now }, now)).toEqual({ replace: true, reason: 'first' });
    expect(judgeFix(prev, { ...AWAY, accuracyM: 5, at: new Date(now.getTime() - 60_000) }, now)).toEqual({ replace: false, reason: 'older' });
    expect(judgeFix(prev, { ...HOME, accuracyM: 8, at: now }, now)).toEqual({ replace: true, reason: 'better' });
    // A Wi-Fi / cell fix (±600 m) 30 s later, 300 m away — the circles overlap: the precise point stays.
    const near = { lat: HOME.lat + 0.0027, lng: HOME.lng, accuracyM: 600, at: now };
    expect(distanceM(HOME, near)).toBeGreaterThan(290);
    expect(judgeFix(prev, near, now)).toEqual({ replace: false, reason: 'kept_better' });
    // The same coarse fix 3 minutes after the precise one: the old point no longer stands for now.
    expect(judgeFix({ ...prev, recordedAt: new Date(now.getTime() - 3 * 60_000) }, near, now)).toEqual({ replace: true, reason: 'newer' });
    // Far apart (the circles do not touch): the phone really moved.
    expect(judgeFix(prev, { lat: 41.4, lng: 69.4, accuracyM: 600, at: now }, now)).toEqual({ replace: true, reason: 'moved' });
    // Telegram live updates may carry no accuracy: judged by time.
    expect(judgeFix(prev, { ...AWAY, accuracyM: null, at: now }, now)).toEqual({ replace: true, reason: 'newer' });
  });

  it('fixTime uses only the device’s own difference (a wrong phone clock does not move the time); accuracy levels', () => {
    const now = new Date('2026-12-15T10:00:00Z');
    // The phone's clock is 3 hours behind, the fix is 40 s old by that clock.
    const phoneNow = now.getTime() - 3 * 3_600_000;
    expect(fixTime({ at: phoneNow - 40_000, sentAt: phoneNow }, now).toISOString()).toBe('2026-12-15T09:59:20.000Z');
    expect(fixTime({}, now)).toEqual(now);
    expect([accuracyLevel(8), accuracyLevel(100), accuracyLevel(450), accuracyLevel(1000), accuracyLevel(1500), accuracyLevel(null)]).toEqual(['good', 'good', 'fair', 'fair', 'poor', 'unknown']);
  });
});

describe('location accuracy — through the API', () => {
  it('the exact coordinates go phone → database → parent unchanged (no rounding, latitude and longitude not swapped)', async () => {
    const { student, view, stored } = await sharing();
    const precise = { lat: 41.3110812345, lng: 69.2405623456, accuracy: 7.5, at: Date.now() - 2_000, sentAt: Date.now(), source: 'app' };
    expect(json(await student.client.post('/api/me/location', precise))).toMatchObject({ ok: true, stored: true });
    const row = (await stored())!;
    expect([row.lat, row.lng, row.accuracyM]).toEqual([41.3110812345, 69.2405623456, 7.5]);
    const v = await view();
    expect([v.position.lat, v.position.lng]).toEqual([41.3110812345, 69.2405623456]);
    expect(v.position).toMatchObject({ accuracyM: 7.5, accuracyLevel: 'good', live: true, source: 'app' });
    // The fix's own time (2 s before sending), not the time it arrived.
    expect(Math.abs(new Date(v.position.recordedAt).getTime() - (Date.now() - 2_000))).toBeLessThan(1_500);
    // Southern / western hemisphere signs survive as well (a swapped pair would fail the range check or the value).
    await db.update(locationPositions).set({ recordedAt: new Date(Date.now() - 5 * 60_000) });
    expect(json(await student.client.post('/api/me/location', { lat: -33.856784, lng: -70.0, accuracy: 9, source: 'app' })).stored).toBe(true);
    expect([(await stored())!.lat, (await stored())!.lng]).toEqual([-33.856784, -70.0]);
  });

  it('a cached or delayed fix arriving late is stored with its own time — shown as not live, and never over a newer one', async () => {
    const { student, view, stored } = await sharing();
    const now = Date.now();
    expect(json(await student.client.post('/api/me/location', { ...HOME, accuracy: 10, at: now - 1_000, sentAt: now, source: 'app' })).stored).toBe(true);
    // The phone delivers a fix from 20 minutes ago (a cached position from elsewhere): not newer → not stored.
    const late = json(await student.client.post('/api/me/location', { ...AWAY, accuracy: 10, at: now - 20 * 60_000, sentAt: now, source: 'app' }));
    expect(late).toMatchObject({ ok: true, stored: false, reason: 'older' });
    expect([(await stored())!.lat, (await stored())!.lng]).toEqual([HOME.lat, HOME.lng]);
    // With nothing newer stored, an old fix is kept — with its old time: the parent sees «not live».
    await db.delete(locationPositions);
    expect(json(await student.client.post('/api/me/location', { ...AWAY, accuracy: 10, at: now - 20 * 60_000, sentAt: now, source: 'app' })).stored).toBe(true);
    const v = await view();
    expect(v.position).toMatchObject({ lat: AWAY.lat, lng: AWAY.lng, live: false });
    expect(Date.now() - new Date(v.position.recordedAt).getTime()).toBeGreaterThan(19 * 60_000);
    // More than a day old: refused.
    const ancient = await student.client.post('/api/me/location', { ...AWAY, accuracy: 10, at: now - 26 * 3_600_000, sentAt: now, source: 'app' });
    expect([ancient.statusCode, json(ancient).error.code]).toEqual([422, 'stale_fix']);
  });

  it('a coarse Wi-Fi / cell fix right after a GPS fix does not move the point; real movement does', async () => {
    const { student, stored } = await sharing();
    expect(json(await student.client.post('/api/me/location', { ...HOME, accuracy: 9, source: 'app' })).stored).toBe(true);
    const coarse = json(await student.client.post('/api/me/location', { lat: HOME.lat + 0.004, lng: HOME.lng - 0.003, accuracy: 900, source: 'app' }));
    expect(coarse).toMatchObject({ stored: false, reason: 'kept_better' });
    expect([(await stored())!.lat, (await stored())!.accuracyM]).toEqual([HOME.lat, 9]);
    // A precise fix 1.2 km away: stored at once.
    expect(json(await student.client.post('/api/me/location', { ...AWAY, accuracy: 6, source: 'app' })).stored).toBe(true);
    expect([(await stored())!.lat, (await stored())!.lng, (await stored())!.accuracyM]).toEqual([AWAY.lat, AWAY.lng, 6]);
  });

  it('a browser’s guess from the internet address (±km) and a fake-GPS app are refused; (0, 0) is no fix', async () => {
    const { student, stored } = await sharing();
    const ip = await student.client.post('/api/me/location', { ...HOME, accuracy: 18_000, source: 'web' });
    expect([ip.statusCode, json(ip).error.code]).toEqual([422, 'too_inaccurate']);
    expect(json(ip).error.message).toContain('±18.0 km');
    const noAcc = await student.client.post('/api/me/location', { ...HOME, source: 'web' });
    expect(json(noAcc).error.code).toBe('too_inaccurate');
    const fake = await student.client.post('/api/me/location', { ...HOME, accuracy: 5, mocked: true, source: 'app' });
    expect([fake.statusCode, json(fake).error.code]).toEqual([409, 'mock_location']);
    const zero = await student.client.post('/api/me/location', { lat: 0, lng: 0, accuracy: 5, source: 'app' });
    expect(json(zero).error.code).toBe('no_fix');
    expect(await stored()).toBeUndefined();
    // A good browser fix (Wi-Fi, ±40 m) is a position.
    expect(json(await student.client.post('/api/me/location', { ...HOME, accuracy: 40, source: 'web' })).stored).toBe(true);
  });

  it('the phone’s GPS state and its last contact reach only the parents who see the location', async () => {
    const { student, parent, view, url } = await sharing();
    expect((await view()).device).toMatchObject({ gps: null, lastContactAt: null });
    expect(json(await student.client.post('/api/me/location', { ...HOME, accuracy: 11, source: 'app' })).stored).toBe(true);
    let v = await view();
    expect(v.device.gps).toBe('on');
    expect(Date.now() - new Date(v.device.lastContactAt).getTime()).toBeLessThan(5_000);
    // The child switches the GPS off: the phone says so; the last point stays (and ages honestly).
    expect(json(await student.client.post('/api/me/location/status', { gps: 'off' }))).toMatchObject({ ok: true, stored: true });
    v = await view();
    expect(v.device.gps).toBe('off');
    expect(v.position).toMatchObject({ lat: HOME.lat, lng: HOME.lng });
    expect((await student.client.post('/api/me/location/status', { gps: 'teleported' })).statusCode).toBe(400);
    expect(json(await student.client.post('/api/me/location/status', { gps: 'denied' })).stored).toBe(true);
    expect((await view()).device.gps).toBe('denied');
    // The background sender's token reports the same way; a made-up token is refused.
    const bad = await app.inject({ method: 'POST', url: '/api/location/push/status', headers: { 'x-m28-share-token': 'x'.repeat(40), 'x-m28-csrf': '1' }, payload: { gps: 'off' } });
    expect(bad.statusCode).toBe(401);
    // Nobody else sees any of it.
    const other = await userClient(app, 'parent', 'parent2');
    expect((await other.client.get(url)).statusCode).toBe(404);
    const teacher = await userClient(app, 'teacher', 'teacher1');
    expect((await teacher.client.get(url)).statusCode).toBe(403);
    // A paused sharing shows nothing — no point, no device state — and forgets the device state.
    await parent.client.post(`${url}/pause`);
    v = await view();
    expect([v.position, v.device]).toEqual([null, null]);
    expect((await db.select().from(locationShares))[0]).toMatchObject({ gpsState: null, lastContactAt: null });
  });
});
