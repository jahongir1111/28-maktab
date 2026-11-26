import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq, sql } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { auditLogs, locationConsents, locationShares, locationZoneExits, notifications, payments, subscriptions } from '@m28/core/db/schema.js';
import { distanceM, zoneActiveAt, zoneState } from '@m28/core/services/school-zone.js';
import { schoolClock } from '@m28/core/lib/time.js';
import { json, makeApp, markVerified, resetData, userClient } from './helpers.js';

/**
 * The school's area: the administrator places it; a sharing child who leaves it during its hours makes the
 * parents who see the location (and only them) answer «Ruxsat beraman» / «Ruxsat bermayman»; the child sees
 * the answer; nothing about it reaches teachers, the director or the audit log. «O‘zim to‘xtatmagunimcha»:
 * a sharing session without an end. TEST-ONLY accounts and coordinates.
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

const SCHOOL = { lat: 41.311081, lng: 69.240562 };
/** `metres` north of the school. */
const north = (metres: number, accuracy = 10) => ({ lat: SCHOOL.lat + metres / 111_320, lng: SCHOOL.lng, accuracy });
const ALL_DAY = { fromMin: 0, toMin: 1440, days: 127 };

async function premium(userId: string) {
  const [order] = await db.insert(payments).values({ userId, planId: '1m', months: 1, amountTiyin: 2_500_000, provider: 'manual', method: 'card', status: 'paid', paidAt: new Date() }).returning();
  await db.insert(subscriptions).values({ userId, planId: '1m', paymentId: order!.id, startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 30 * 86_400_000) });
}

/** A verified child and parent, linked, the parent on Premium, the consent given. */
async function family() {
  const admin = await userClient(app, 'admin', 'admin1');
  const student = await userClient(app, 'student', 'student1', { fullName: 'Aliyev Vali' });
  const parent = await userClient(app, 'parent', 'parent1', { fullName: 'Aliyeva Malika' });
  const code = json(await admin.client.post(`/api/admin/students/${student.user.id}/parent-code`)).code;
  await markVerified(parent.user.id, student.user.id);
  expect((await parent.client.post('/api/parent/link', { code })).statusCode).toBe(200);
  await premium(parent.user.id);
  const url = `/api/parent/children/${student.user.id}/location`;
  await parent.client.post(url);
  const [c] = await db.select().from(locationConsents);
  expect((await student.client.post(`/api/me/location/consents/${c!.id}/accept`)).statusCode).toBe(200);
  return { admin, student, parent, url };
}
const notesOf = async (userId: string, kind: string) =>
  db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.kind, kind)));

describe('school area', () => {
  it('the area is only decided by clear fixes: jitter at the fence and inaccurate fixes change nothing', () => {
    const zone = { ...SCHOOL, radiusM: 200, ...ALL_DAY };
    // The service reads `accuracyM` (the API body's `accuracy`).
    const at = (metres: number, accuracy = 10) => ({ ...north(metres), accuracyM: accuracy });
    // (111 320 m a degree is this test's rough step; the haversine on the 6 371 km sphere gives ~499 m.)
    expect(Math.abs(distanceM(SCHOOL, north(500)) - 500)).toBeLessThan(5);
    expect(zoneState(zone, at(50), null)).toBe(true);
    // Just past the fence (within the margin): undecided, the previous state stays.
    expect(zoneState(zone, at(215), true)).toBe(true);
    expect(zoneState(zone, at(215), false)).toBe(false);
    // An inaccurate fix decides nothing, however far.
    expect(zoneState(zone, at(900, 400), true)).toBe(true);
    // Clearly outside: beyond the radius by the accuracy (or 25 m).
    expect(zoneState(zone, at(300, 40), true)).toBe(false);
    expect(zoneState(zone, at(230, 50), true)).toBe(true);
    // Hours and weekdays on the school's clock.
    const now = new Date();
    const c = schoolClock(now);
    const [y, m, d] = c.date.split('-').map(Number) as [number, number, number];
    const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
    expect(zoneActiveAt(ALL_DAY, now)).toBe(true);
    expect(zoneActiveAt({ ...ALL_DAY, days: 127 & ~(1 << weekday) }, now)).toBe(false);
  });

  it('only the administrator places it; values are checked; the setting is audited without anyone’s position', async () => {
    const admin = await userClient(app, 'admin', 'admin1');
    const teacher = await userClient(app, 'teacher', 'teacher1');
    const parent = await userClient(app, 'parent', 'parent1');
    expect(json(await admin.client.get('/api/admin/settings/zone'))).toEqual({ zone: null, hours: { fromMin: 480, toMin: 900, days: 63 } });
    for (const c of [teacher, parent]) {
      expect((await c.client.get('/api/admin/settings/zone')).statusCode).toBe(403);
      expect((await c.client.put('/api/admin/settings/zone', { ...SCHOOL, radiusM: 200, ...ALL_DAY })).statusCode).toBe(403);
    }
    expect((await admin.client.put('/api/admin/settings/zone', { ...SCHOOL, radiusM: 20, ...ALL_DAY })).statusCode).toBe(400);
    expect((await admin.client.put('/api/admin/settings/zone', { ...SCHOOL, radiusM: 200, fromMin: 900, toMin: 600, days: 63 })).statusCode).toBe(400);
    expect((await admin.client.put('/api/admin/settings/zone', { ...SCHOOL, radiusM: 200, fromMin: 480, toMin: 900, days: 0 })).statusCode).toBe(400);
    const saved = json(await admin.client.put('/api/admin/settings/zone', { ...SCHOOL, radiusM: 250, fromMin: 480, toMin: 900, days: 63 }));
    expect(saved.zone).toEqual({ ...SCHOOL, radiusM: 250, fromMin: 480, toMin: 900, days: 63 });
    expect((await db.select().from(auditLogs)).map((a) => a.action)).toContain('school.zone');
    const cleared = json(await admin.client.put('/api/admin/settings/zone', { lat: null, lng: null, radiusM: null, fromMin: 480, toMin: 900, days: 63 }));
    expect(cleared.zone).toBeNull();
  });

  it('leaving during school hours asks the parent; the answers reach the child; coming back closes it; staff learn nothing', async () => {
    const { admin, student, parent, url } = await family();
    expect((await admin.client.put('/api/admin/settings/zone', { ...SCHOOL, radiusM: 200, ...ALL_DAY })).statusCode).toBe(200);
    expect(json(await student.client.post('/api/me/location/share', { minutes: 120, source: 'app' })).zone).toMatchObject({ radiusM: 200, hours: 'Du–Ya, 00:00–24:00' });

    // Inside, then jitter at the fence, then an inaccurate far fix: no question.
    for (const p of [north(20), north(215), north(900, 400)]) expect((await student.client.post('/api/me/location', p)).statusCode).toBe(200);
    expect(await db.select().from(locationZoneExits)).toHaveLength(0);

    // Clearly out: one question to the parent (with the exit in the link), one note to the child.
    expect((await student.client.post('/api/me/location', north(600))).statusCode).toBe(200);
    expect((await student.client.post('/api/me/location', north(650))).statusCode).toBe(200);
    const exits = await db.select().from(locationZoneExits);
    expect(exits).toHaveLength(1);
    const exit = exits[0]!;
    const [ask] = await notesOf(parent.user.id, 'location.zone_exit');
    expect(ask).toMatchObject({ title: 'Maktab hududidan chiqdi — ruxsat berasizmi?', link: `/app/child/${student.user.id}?tab=location&exit=${exit.id}` });
    expect(ask!.body).toContain('Aliyev Vali');
    expect((await notesOf(student.user.id, 'location.zone')).map((n) => n.title)).toEqual(['Maktab hududidan chiqdingiz']);
    const seen = json(await parent.client.get(url));
    expect(seen.zone).toMatchObject({ ...SCHOOL, radiusM: 200 });
    expect(seen.zoneExits).toEqual([expect.objectContaining({ id: exit.id, status: 'pending', answeredByName: null })]);
    expect(json(await student.client.get('/api/me/location')).zoneExits).toEqual([expect.objectContaining({ status: 'pending' })]);

    // Nothing of it for the staff: no audit entries, no coordinates or exits in the director's view.
    expect((await db.select().from(auditLogs)).map((a) => a.action).filter((a) => a.includes('zone_') || a.startsWith('location.zone'))).toEqual([]);
    const stats = json(await admin.client.get('/api/admin/location'));
    expect(JSON.stringify(stats)).not.toMatch(/zone|exit|41\.31/);
    const teacher = await userClient(app, 'teacher', 'teacher1');
    expect((await teacher.client.post(`${url}/exits/${exit.id}`, { allow: true })).statusCode).toBe(403);
    expect((await student.client.post(`${url}/exits/${exit.id}`, { allow: true })).statusCode).toBe(403);
    // Another parent (not linked) cannot answer.
    const other = await userClient(app, 'parent', 'parent2');
    await markVerified(other.user.id);
    await premium(other.user.id);
    expect((await other.client.post(`${url}/exits/${exit.id}`, { allow: true })).statusCode).toBe(404);

    // «Ruxsat bermayman», then «Ruxsat beraman»: the later answer stands; the child is told each time.
    const denied = json(await parent.client.post(`${url}/exits/${exit.id}`, { allow: false }));
    expect(denied.zoneExits[0]).toMatchObject({ status: 'denied', answeredByName: 'Aliyeva Malika' });
    const allowed = json(await parent.client.post(`${url}/exits/${exit.id}`, { allow: true }));
    expect(allowed.zoneExits[0]).toMatchObject({ status: 'allowed' });
    const childNotes = (await notesOf(student.user.id, 'location.zone')).map((n) => n.title);
    expect(childNotes).toEqual(expect.arrayContaining(['Ota-onangiz ruxsat bermadi', 'Ota-onangiz ruxsat berdi']));
    expect(json(await student.client.get('/api/me/location')).zoneExits[0]).toMatchObject({ status: 'allowed', answeredByName: 'Aliyeva Malika' });

    // Back inside: closed, the parent is told; answering it now is refused.
    expect((await student.client.post('/api/me/location', north(30))).statusCode).toBe(200);
    expect((await db.select().from(locationZoneExits))[0]).toMatchObject({ status: 'returned' });
    expect((await notesOf(parent.user.id, 'location.zone')).map((n) => n.title)).toContain('Maktab hududiga qaytdi');
    const late = await parent.client.post(`${url}/exits/${exit.id}`, { allow: false });
    expect([late.statusCode, json(late).error.code]).toEqual([409, 'zone_returned']);

    // «Hammasini to‘xtatish va o‘chirish»: the exits go with everything else.
    await student.client.del('/api/me/location');
    expect(await db.select().from(locationZoneExits)).toHaveLength(0);
  });

  it('outside the area’s days nothing is asked; with no viewer nothing is asked', async () => {
    const { admin, student, parent } = await family();
    const c = schoolClock(new Date());
    const [y, m, d] = c.date.split('-').map(Number) as [number, number, number];
    const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
    await admin.client.put('/api/admin/settings/zone', { ...SCHOOL, radiusM: 200, fromMin: 0, toMin: 1440, days: 127 & ~(1 << weekday) });
    await student.client.post('/api/me/location/share', { minutes: 60, source: 'app' });
    await student.client.post('/api/me/location', north(10));
    await student.client.post('/api/me/location', north(800));
    expect(await db.select().from(locationZoneExits)).toHaveLength(0);
    expect(await notesOf(parent.user.id, 'location.zone_exit')).toHaveLength(0);
  });

  it('«O‘zim to‘xtatmagunimcha»: no end while the phone sends; the parents are told when it is stopped', async () => {
    const { student, parent, url } = await family();
    const started = json(await student.client.post('/api/me/location/share', { persistent: true, source: 'app' }));
    expect(started.share).toMatchObject({ source: 'app', persistent: true });
    expect(new Date(started.share.until).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    expect((await notesOf(parent.user.id, 'location.sharing'))[0]!.body).toContain('o‘zi to‘xtatmaguncha');
    // Neither a duration nor «persistent»: refused.
    expect((await student.client.post('/api/me/location/share', { source: 'app' })).statusCode).toBe(400);

    // TEST-ONLY: the end came close — the next position moves it ahead again and tells the phone.
    await db.execute(sql`update location_shares set until = now() + interval '3 days'`);
    const sent = json(await student.client.post('/api/me/location', north(5)));
    expect(sent).toMatchObject({ ok: true, viewers: 1 });
    expect(new Date(sent.until).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    expect((await db.select().from(locationShares))[0]!.until.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    expect(json(await parent.client.get(url)).share).toMatchObject({ persistent: true });

    // Stopping it: the parents are told (they relied on it).
    await student.client.del('/api/me/location/share');
    expect((await notesOf(parent.user.id, 'location.sharing')).map((n) => n.title)).toContain('Joylashuv ulashish to‘xtatildi');

    // A timed session stopped early tells nobody (its end was known).
    await student.client.post('/api/me/location/share', { minutes: 30, source: 'app' });
    const before = (await notesOf(parent.user.id, 'location.sharing')).length;
    await student.client.del('/api/me/location/share');
    expect((await notesOf(parent.user.id, 'location.sharing')).length).toBe(before);
  });
});
