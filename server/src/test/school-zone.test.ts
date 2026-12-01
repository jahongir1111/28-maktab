import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq, sql } from 'drizzle-orm';
import { db, pool, withSchool } from '@m28/core/db/index.js';
import {
  auditLogs,
  classes,
  DEFAULT_SCHOOL_ID,
  deviceBatterySnapshots,
  locationConsents,
  locationShares,
  locationZoneExits,
  notifications,
  payments,
  studentProfiles,
  subscriptions,
} from '@m28/core/db/schema.js';
import { notifySilentShares, notifyUnansweredZoneExits } from '@m28/core/services/location.js';
import { distanceM, zoneActiveAt, zoneFix } from '@m28/core/services/school-zone.js';
import { schoolClock } from '@m28/core/lib/time.js';
import { type Client, json, makeApp, markVerified, resetData, userClient } from './helpers.js';

/**
 * The school's area and the parent-controlled sharing (consent 2026-12): accepting starts the sharing, only a
 * linked parent pauses or resumes it; two clear outside fixes during the area's hours ask the homeroom teacher
 * HA / YO‘Q (the exit point only), whose answer reaches the parents in the agreed words and is audited; no
 * teacher or no answer in 20 minutes — the parents get the plain fact; the phone's real battery reading is
 * shown only to the parents who see the location; a silent phone is reported once. TEST-ONLY accounts,
 * coordinates and battery values.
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
/** TEST-ONLY: the last fix was sent two minutes ago (real phones send every 10 s – 1 min; a test sends at once). */
const later = () => db.execute(sql`update location_positions set recorded_at = recorded_at - interval '2 minutes'`);
const inSchool = <T>(fn: () => Promise<T>) => withSchool(DEFAULT_SCHOOL_ID, fn);

async function premium(userId: string) {
  const [order] = await db.insert(payments).values({ userId, planId: '1m', months: 1, amountTiyin: 2_500_000, provider: 'manual', method: 'card', status: 'paid', paidAt: new Date() }).returning();
  await db.insert(subscriptions).values({ userId, planId: '1m', paymentId: order!.id, startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 30 * 86_400_000) });
}

/**
 * A verified child in 7-A (homeroom teacher Karimova Dilnoza unless `homeroom: false`) and a verified parent
 * on Premium, linked, the request accepted — the sharing is on and parent-controlled.
 */
async function family({ homeroom = true }: { homeroom?: boolean } = {}) {
  const admin = await userClient(app, 'admin', 'admin1');
  const teacher = await userClient(app, 'teacher', 'teacher1', { fullName: 'Karimova Dilnoza' });
  const [cls] = await db
    .insert(classes)
    .values({ name: '7-A', gradeLevel: 7, homeroomTeacherId: homeroom ? teacher.user.id : null })
    .returning();
  const student = await userClient(app, 'student', 'student1', { fullName: 'Aliyev Vali', classId: cls!.id });
  const parent = await userClient(app, 'parent', 'parent1', { fullName: 'Aliyeva Malika' });
  const code = json(await admin.client.post(`/api/admin/students/${student.user.id}/parent-code`)).code;
  await markVerified(parent.user.id, student.user.id);
  expect((await parent.client.post('/api/parent/link', { code })).statusCode).toBe(200);
  await premium(parent.user.id);
  const url = `/api/parent/children/${student.user.id}/location`;
  await parent.client.post(url);
  const [c] = await db.select().from(locationConsents);
  const accepted = await student.client.post(`/api/me/location/consents/${c!.id}/accept`, { source: 'app' });
  expect(accepted.statusCode).toBe(200);
  expect(json(accepted)).toMatchObject({ parentControlled: true, share: { source: 'app', persistent: true } });
  return { admin, teacher, student, parent, url, cls: cls! };
}
const notesOf = async (userId: string, kind?: string) =>
  db
    .select()
    .from(notifications)
    .where(kind ? and(eq(notifications.userId, userId), eq(notifications.kind, kind)) : eq(notifications.userId, userId));
const send = (c: { client: Client }, p: object) => c.client.post('/api/me/location', p);

describe('school area — reliable exits', () => {
  it('one fix decides nothing unless it is clear: inaccurate, at the fence or a GPS jump is «unsure»', () => {
    const zone = { ...SCHOOL, radiusM: 200, ...ALL_DAY };
    const now = new Date();
    const at = (metres: number, accuracy = 10, when = now) => ({ ...north(metres), accuracyM: accuracy, at: when });
    // (111 320 m a degree is this test's rough step; the haversine on the 6 371 km sphere gives ~499 m.)
    expect(Math.abs(distanceM(SCHOOL, north(500)) - 500)).toBeLessThan(5);
    expect(zoneFix(zone, at(50))).toBe('in');
    // Just past the fence (inside the 25 m margin): undecided.
    expect(zoneFix(zone, at(215))).toBe('unsure');
    // Less accurate than 150 m: undecided however far.
    expect(zoneFix(zone, at(900, 400))).toBe('unsure');
    // Clearly outside: beyond the radius by the fix's accuracy (at least 25 m).
    expect(zoneFix(zone, at(300, 40))).toBe('out');
    expect(zoneFix(zone, at(230, 50))).toBe('unsure');
    // 800 m in 2 seconds (400 m/s) is a GPS jump, not a walk; the same in 2 minutes is a clear exit.
    const prev = { ...north(20), at: new Date(now.getTime() - 2_000) };
    expect(zoneFix(zone, at(820), prev)).toBe('unsure');
    expect(zoneFix(zone, at(820), { ...prev, at: new Date(now.getTime() - 120_000) })).toBe('out');
    // Hours and weekdays on the school's clock.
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
    // The change history (from the audit log): who, when, radius and hours — newest first; only the administrator.
    const history = json(await admin.client.get('/api/admin/settings/zone/history'));
    expect(history.items.map((h: { cleared: boolean; radiusM: number | null }) => [h.cleared, h.radiusM])).toEqual([
      [true, null],
      [false, 250],
    ]);
    expect(history.items[1]).toMatchObject({ actorName: 'Test admin admin1', hours: 'Du–Sh, 08:00–15:00' });
    expect((await teacher.client.get('/api/admin/settings/zone/history')).statusCode).toBe(403);
  });

  it('two clear outside fixes ask the homeroom teacher; HA / YO‘Q reach the parents in the agreed words and are audited', async () => {
    const { admin, teacher, student, parent, url } = await family();
    expect((await admin.client.put('/api/admin/settings/zone', { ...SCHOOL, radiusM: 200, ...ALL_DAY })).statusCode).toBe(200);

    // Inside, then jitter at the fence, then an inaccurate far fix: nothing.
    for (const p of [north(20), north(215), north(900, 400)]) {
      expect((await send(student, p)).statusCode).toBe(200);
      await later();
    }
    expect(await db.select().from(locationZoneExits)).toHaveLength(0);

    // The first clear outside fix: only an «uncertain» record — nobody is told.
    expect((await send(student, north(600))).statusCode).toBe(200);
    await later();
    expect((await db.select().from(locationZoneExits)).map((x) => x.status)).toEqual(['uncertain']);
    expect(await notesOf(teacher.user.id)).toHaveLength(0);
    expect(await notesOf(parent.user.id, 'location.zone')).toHaveLength(0);
    expect(json(await parent.client.get(url)).zoneExits).toEqual([]);

    // The second in a row: reliable — the homeroom teacher is asked with name, class, time, accuracy and the answers.
    expect((await send(student, north(650, 12))).statusCode).toBe(200);
    const [exit] = await db.select().from(locationZoneExits);
    expect(exit).toMatchObject({ status: 'pending', teacherId: teacher.user.id });
    expect(exit!.confirmedAt).not.toBeNull();
    const [ask] = await notesOf(teacher.user.id, 'location.zone_teacher');
    expect(ask).toMatchObject({ title: 'Maktab hududidan chiqdi — ruxsat bilanmi?', link: `/app/zone-exits?exit=${exit!.id}` });
    expect(ask!.body).toContain('Aliyev Vali (7-A)');
    expect(ask!.body).toMatch(/aniqlik ±\d+ m, oxirgi yangilanish \d\d:\d\d/);
    expect(ask!.body).toContain('HA — ruxsat bilan, uyga qaytyapti; YO‘Q — ruxsat yo‘q, tekshirish kerak.');
    // The parents wait for the teacher's answer; the child is told who was told.
    expect(await notesOf(parent.user.id, 'location.zone')).toHaveLength(0);
    expect((await notesOf(student.user.id, 'location.zone')).map((n) => [n.title, n.body])).toEqual([['Maktab hududidan chiqdingiz', 'Sinf rahbaringizga xabar berildi.']]);

    // The teacher's list: the exit point (rounded) and the school circle — never a live position.
    const list = json(await teacher.client.get('/api/teacher/zone-exits'));
    expect(list.homeroomClasses).toEqual(['7-A']);
    expect(list.zone).toMatchObject({ ...SCHOOL, radiusM: 200 });
    expect(list.items).toEqual([expect.objectContaining({ id: exit!.id, studentName: 'Aliyev Vali', className: '7-A', status: 'pending', accuracyM: 10 })]);
    expect(list.items[0].lat).toBeCloseTo(north(600).lat, 4);
    expect(JSON.stringify(list)).not.toContain(String(north(650).lat).slice(0, 9));
    // The parent and the child see the status, not the exit point.
    const seen = json(await parent.client.get(url));
    expect(seen.zoneExits).toEqual([expect.objectContaining({ id: exit!.id, status: 'pending', answeredByName: null })]);
    expect(seen.zoneExits[0]).not.toHaveProperty('lat');

    // Nobody else answers: another teacher, the parent, the child, the director.
    const other = await userClient(app, 'teacher', 'teacher2');
    expect(json(await other.client.get('/api/teacher/zone-exits'))).toMatchObject({ homeroomClasses: [], items: [] });
    expect((await other.client.post(`/api/teacher/zone-exits/${exit!.id}`, { approved: true })).statusCode).toBe(404);
    for (const c of [parent, student, admin]) expect((await c.client.post(`/api/teacher/zone-exits/${exit!.id}`, { approved: true })).statusCode).toBe(403);
    expect((await teacher.client.post(`/api/teacher/zone-exits/${exit!.id}`, { approved: 'yes' })).statusCode).toBe(400);
    // The automatic GPS events are not decisions: nothing of them in the audit log.
    expect((await db.select().from(auditLogs)).map((a) => a.action).filter((a) => a.startsWith('zone.') || a.startsWith('location.zone'))).toEqual([]);

    // YO‘Q: the PDF's words to the parents; the child is told; audited (no coordinates).
    const denied = json(await teacher.client.post(`/api/teacher/zone-exits/${exit!.id}`, { approved: false }));
    expect(denied.items[0]).toMatchObject({ status: 'denied' });
    expect((await notesOf(parent.user.id, 'location.zone')).map((n) => n.title)).toEqual(['Diqqat: darsdan ruxsatsiz chiqish']);
    const [warn] = await notesOf(parent.user.id, 'location.zone');
    expect(warn!.body).toMatch(
      /^Farzandingiz Aliyev Vali maktab hududidan \d\d:\d\d da chiqib ketgani aniqlandi\. Sinf rahbari bu holatni ruxsatsiz chiqish ehtimoli sifatida tekshirmoqda\. Iltimos, maktab bilan bog‘laning\.$/,
    );
    expect(warn!.link).toBe(`/app/child/${student.user.id}?tab=location`);
    // HA (changed mind): the PDF's words; the later answer stands.
    json(await teacher.client.post(`/api/teacher/zone-exits/${exit!.id}`, { approved: true }));
    const home = (await notesOf(parent.user.id, 'location.zone')).find((n) => n.title === 'Farzandingiz uyga qaytmoqda');
    expect(home!.body).toMatch(
      /^Farzandingiz Aliyev Vali maktab hududidan \d\d:\d\d da ruxsat bilan chiqdi\. Sinf rahbari uning uyga qaytayotganini tasdiqladi\. Oxirgi joylashuv yangilanishi: \d\d:\d\d\.$/,
    );
    expect(json(await parent.client.get(url)).zoneExits[0]).toMatchObject({ status: 'allowed', answeredByName: 'Karimova Dilnoza' });
    expect(json(await student.client.get('/api/me/location')).zoneExits[0]).toMatchObject({ status: 'allowed' });
    expect((await notesOf(student.user.id, 'location.zone')).map((n) => n.title)).toEqual(expect.arrayContaining(['Ruxsatsiz chiqish deb belgilandi', 'Sinf rahbaringiz chiqishingizni tasdiqladi']));
    const decisions = (await db.select().from(auditLogs)).filter((a) => a.action.startsWith('zone.'));
    expect(decisions).toHaveLength(2);
    expect(decisions.map((a) => [a.action, a.actorId])).toEqual(
      expect.arrayContaining([
        ['zone.exit_denied', teacher.user.id],
        ['zone.exit_approved', teacher.user.id],
      ]),
    );
    expect(JSON.stringify(decisions)).not.toContain('41.31');
    // The director's view has no exits or coordinates.
    expect(JSON.stringify(json(await admin.client.get('/api/admin/location')))).not.toMatch(/zone|exit|41\.31/);

    // Back inside: closed; the parents (who were told) learn it; answering it now is refused.
    await later();
    expect((await send(student, north(30))).statusCode).toBe(200);
    expect((await db.select().from(locationZoneExits))[0]).toMatchObject({ status: 'returned' });
    expect((await notesOf(parent.user.id, 'location.zone')).map((n) => n.title)).toContain('Maktab hududiga qaytdi');
    const late = await teacher.client.post(`/api/teacher/zone-exits/${exit!.id}`, { approved: false });
    expect([late.statusCode, json(late).error.code]).toEqual([409, 'zone_returned']);
  });

  it('no homeroom teacher: the parents are told the plain fact at once; a silent teacher: after 20 minutes, once', async () => {
    const { admin, student, parent } = await family({ homeroom: false });
    await admin.client.put('/api/admin/settings/zone', { ...SCHOOL, radiusM: 200, ...ALL_DAY });
    for (const p of [north(10), north(700), north(720)]) {
      expect((await send(student, p)).statusCode).toBe(200);
      await later();
    }
    const [told] = await notesOf(parent.user.id, 'location.zone');
    expect(told!.title).toBe('Maktab hududidan chiqdi');
    expect(told!.body).toContain('Sinfiga sinf rahbari biriktirilmagan — iltimos, maktab bilan bog‘laning.');
    expect((await notesOf(student.user.id, 'location.zone'))[0]!.body).toBe('Ota-onangizga xabar berildi.');

    // Now a homeroom teacher who stays silent: the next exit waits 20 minutes, then the parents get the fact once.
    const teacher = await userClient(app, 'teacher', 'teacher3', { fullName: 'Sobirov Anvar' });
    const [profile] = await db.select().from(studentProfiles).where(eq(studentProfiles.userId, student.user.id));
    await db.update(classes).set({ homeroomTeacherId: teacher.user.id }).where(eq(classes.id, profile!.classId!));
    expect((await send(student, north(15))).statusCode).toBe(200);
    await later();
    for (const p of [north(700), north(720)]) {
      expect((await send(student, p)).statusCode).toBe(200);
      await later();
    }
    expect(await notesOf(teacher.user.id, 'location.zone_teacher')).toHaveLength(1);
    const waited = async () => (await notesOf(parent.user.id, 'location.zone')).filter((n) => n.body.includes('Sinf rahbari hali javob bermadi'));
    expect(await inSchool(() => notifyUnansweredZoneExits(new Date(Date.now() + 5 * 60_000)))).toBe(0);
    expect(await waited()).toHaveLength(0);
    expect(await inSchool(() => notifyUnansweredZoneExits(new Date(Date.now() + 21 * 60_000)))).toBe(1);
    expect(await inSchool(() => notifyUnansweredZoneExits(new Date(Date.now() + 40 * 60_000)))).toBe(0);
    const wait = await waited();
    expect(wait.map((n) => n.title)).toEqual(['Maktab hududidan chiqdi']);
  });

  it('outside the area’s days nothing is recorded or told', async () => {
    const { admin, student, parent, teacher } = await family();
    const c = schoolClock(new Date());
    const [y, m, d] = c.date.split('-').map(Number) as [number, number, number];
    const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
    await admin.client.put('/api/admin/settings/zone', { ...SCHOOL, radiusM: 200, fromMin: 0, toMin: 1440, days: 127 & ~(1 << weekday) });
    for (const p of [north(10), north(800), north(820)]) {
      await send(student, p);
      await later();
    }
    expect(await db.select().from(locationZoneExits)).toHaveLength(0);
    expect(await notesOf(parent.user.id, 'location.zone')).toHaveLength(0);
    expect(await notesOf(teacher.user.id)).toHaveLength(0);
  });
});

describe('parent-controlled sharing', () => {
  it('only a linked parent pauses and resumes; the child sees it and cannot restart a paused session', async () => {
    const { student, parent, url } = await family();
    expect((await send(student, north(5))).statusCode).toBe(200);
    expect(json(await parent.client.get(url))).toMatchObject({ parentControlled: true, paused: null, controls: { canPause: true, canResume: false } });

    // Strangers and the child cannot use the parent's controls.
    const other = await userClient(app, 'parent', 'parent2');
    await markVerified(other.user.id);
    await premium(other.user.id);
    expect((await other.client.post(`${url}/pause`)).statusCode).toBe(404);
    expect((await student.client.post(`${url}/pause`)).statusCode).toBe(403);

    // Paused: the phone's point and battery go; positions are refused; the child is told and sees who paused it.
    expect((await send(student, { ...north(6), battery: { levelPct: 64, charging: false } })).statusCode).toBe(200);
    const paused = json(await parent.client.post(`${url}/pause`));
    expect(paused).toMatchObject({ share: null, position: null, battery: null, paused: { byName: 'Aliyeva Malika' }, controls: { canPause: false, canResume: true } });
    expect(await db.select().from(deviceBatterySnapshots)).toHaveLength(0);
    const refused = await send(student, north(7));
    expect([refused.statusCode, json(refused).error.code]).toEqual([409, 'sharing_off']);
    const mine = json(await student.client.get('/api/me/location'));
    expect(mine).toMatchObject({ share: null, parentControlled: true, paused: { byName: 'Aliyeva Malika' } });
    const restart = await student.client.post('/api/me/location/share', { persistent: true, source: 'app' });
    expect([restart.statusCode, json(restart).error.code]).toEqual([403, 'paused_by_parent']);
    expect((await notesOf(student.user.id, 'location.stopped')).map((n) => n.body)).toEqual(['Aliyeva Malika joylashuv ulashishni to‘xtatdi.']);

    // Resumed: a session without an end again; the child is told; positions are accepted.
    const resumed = json(await parent.client.post(`${url}/resume`));
    expect(resumed).toMatchObject({ paused: null, share: { persistent: true }, controls: { canPause: true, canResume: false } });
    expect((await notesOf(student.user.id, 'location.sharing')).map((n) => n.title)).toContain('Joylashuv ulashish qayta yoqildi');
    expect((await send(student, north(8))).statusCode).toBe(200);
    const controls = (await db.select().from(auditLogs)).filter((a) => a.action === 'location.pause' || a.action === 'location.resume');
    expect(controls.map((a) => [a.action, a.actorId]).sort()).toEqual([
      ['location.pause', parent.user.id],
      ['location.resume', parent.user.id],
    ]);

    // The phone takes over a running session (e.g. from the website) without telling the parents again.
    const sharingNotes = (await notesOf(parent.user.id, 'location.sharing')).length;
    expect((await student.client.post('/api/me/location/share', { persistent: true, source: 'web' })).statusCode).toBe(200);
    expect((await student.client.post('/api/me/location/share', { minutes: 30, source: 'app' })).statusCode).toBe(200);
    expect((await db.select().from(locationShares))[0]).toMatchObject({ source: 'app', persistent: true });
    expect((await notesOf(parent.user.id, 'location.sharing')).length).toBe(sharingNotes);
  });

  it('the battery: the phone’s own reading only, shown to the parents who see the location; old readings say so', async () => {
    const { student, parent, url } = await family();
    // No reading yet: «Batareya holati mavjud emas» (null), never a guess.
    expect((await send(student, north(5))).statusCode).toBe(200);
    expect(json(await parent.client.get(url)).battery).toBeNull();
    expect((await send(student, { ...north(5), battery: { levelPct: 150 } })).statusCode).toBe(400);
    expect((await send(student, { ...north(5), battery: { levelPct: 76, charging: true } })).statusCode).toBe(200);
    expect(json(await parent.client.get(url)).battery).toMatchObject({ levelPct: 76, charging: true, source: 'app', fresh: true });
    // A position without a reading keeps the last one (with its own time).
    expect((await send(student, north(6))).statusCode).toBe(200);
    expect(json(await parent.client.get(url)).battery).toMatchObject({ levelPct: 76 });
    // TEST-ONLY: the reading is 20 minutes old — shown as «Oxirgi ma’lum qiymat», not as the current charge.
    await db.execute(sql`update device_battery_snapshots set recorded_at = now() - interval '20 minutes'`);
    expect(json(await parent.client.get(url)).battery).toMatchObject({ levelPct: 76, fresh: false });
    // The closed-app sender reports it too (its own token, only positions).
    const { token } = json(await student.client.post('/api/me/location/share/background'));
    const pushed = await app.inject({
      method: 'POST',
      url: '/api/location/push',
      headers: { 'content-type': 'application/json', 'x-m28-share-token': token, 'x-m28-csrf': '1' },
      payload: JSON.stringify({ ...north(7), battery: { levelPct: 41, charging: false } }),
    });
    expect(pushed.statusCode).toBe(200);
    expect(json(await parent.client.get(url)).battery).toMatchObject({ levelPct: 41, charging: false, fresh: true });
    // A parent who may not see the location (Premium ended) sees no battery either.
    await db.execute(sql`update subscriptions set ends_at = now() - interval '1 minute' where user_id = ${parent.user.id}`);
    expect(json(await parent.client.get(url))).toMatchObject({ battery: null, position: null });
  });

  it('a silent phone is reported to the parents once, with the last known battery; sending again re-arms it', async () => {
    const { student, parent } = await family();
    expect((await send(student, { ...north(5), battery: { levelPct: 33, charging: false } })).statusCode).toBe(200);
    // TEST-ONLY: the session began an hour ago and the last fix is 40 minutes old.
    await db.execute(sql`update location_shares set started_at = now() - interval '1 hour'`);
    await db.execute(sql`update location_positions set recorded_at = now() - interval '40 minutes'`);
    expect(await inSchool(() => notifySilentShares())).toBe(1);
    expect(await inSchool(() => notifySilentShares())).toBe(0);
    const [silent] = await notesOf(parent.user.id, 'location.silent');
    expect(silent!.title).toBe('Joylashuv kelmayapti');
    expect(silent!.body).toContain('Oxirgi ma’lum zaryad: 33%');
    expect(await notesOf(student.user.id, 'location.silent')).toHaveLength(0);
    // The phone sends again: the next silence is reported again.
    expect((await send(student, north(6))).statusCode).toBe(200);
    expect((await db.select().from(locationShares))[0]!.silentNotifiedAt).toBeNull();
    // A paused session is never «silent».
    await db.execute(sql`update location_positions set recorded_at = now() - interval '40 minutes'`);
    await db.execute(sql`update location_shares set paused_at = now()`);
    expect(await inSchool(() => notifySilentShares())).toBe(0);
  });
});
