import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { db, pool } from '@m28/core/db/index.js';
import { auditLogs, locationConsents, locationPositions, notifications, payments, subscriptions } from '@m28/core/db/schema.js';
import { purgeStalePositions } from '@m28/core/services/location.js';
import { json, makeApp, markVerified, resetData, userClient } from './helpers.js';

/** Live location: consent, who may see it, stopping, retention. TEST-ONLY accounts and coordinates. */
let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(resetData);

/** TEST-ONLY: a paid Premium period (in real use only an administrator's approval of a card transfer creates one). */
async function premium(userId: string, endsInMs = 30 * 86_400_000) {
  const [order] = await db.insert(payments).values({ userId, planId: '1m', months: 1, amountTiyin: 2_500_000, provider: 'manual', method: 'card', status: 'paid', paidAt: new Date() }).returning();
  await db.insert(subscriptions).values({ userId, planId: '1m', paymentId: order!.id, startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + endsInMs) });
}

async function family() {
  const admin = await userClient(app, 'admin', 'admin1');
  const student = await userClient(app, 'student', 'student1', { fullName: 'Aliyev Vali' });
  const parent = await userClient(app, 'parent', 'parent1', { fullName: 'Aliyeva Malika' });
  const code = json(await admin.client.post(`/api/admin/students/${student.user.id}/parent-code`)).code;
  await markVerified(parent.user.id, student.user.id);
  expect((await parent.client.post('/api/parent/link', { code })).statusCode).toBe(200);
  return { admin, student, parent, url: `/api/parent/children/${student.user.id}/location` };
}
const TASHKENT = { lat: 41.311081, lng: 69.240562, accuracy: 15 };

describe('live location', () => {
  it('needs a verified parent with Premium, a verified child and the link; strangers learn nothing', async () => {
    const admin = await userClient(app, 'admin', 'admin1');
    const student = await userClient(app, 'student', 'student1');
    const parent = await userClient(app, 'parent', 'parent1');
    const code = json(await admin.client.post(`/api/admin/students/${student.user.id}/parent-code`)).code;
    await markVerified(parent.user.id);
    // The child is not verified yet: the link itself waits for that.
    expect(json(await parent.client.post('/api/parent/link', { code })).error.code).toBe('child_not_verified');
    await markVerified(student.user.id);
    expect((await parent.client.post('/api/parent/link', { code })).statusCode).toBe(200);
    const url = `/api/parent/children/${student.user.id}/location`;

    expect(json(await parent.client.get(url))).toMatchObject({ requirements: { parentVerified: true, childVerified: true, premium: false }, consent: null, position: null });
    const noPremium = await parent.client.post(url);
    expect([noPremium.statusCode, json(noPremium).error.code]).toEqual([402, 'premium_required']);
    await premium(parent.user.id);
    expect((await parent.client.post(url)).statusCode).toBe(200);

    // Another parent, a teacher, the student and the director cannot use the parent route.
    const other = await userClient(app, 'parent', 'parent2');
    await markVerified(other.user.id);
    await premium(other.user.id);
    expect((await other.client.get(url)).statusCode).toBe(404);
    expect((await other.client.post(url)).statusCode).toBe(404);
    const teacher = await userClient(app, 'teacher', 'teacher1');
    expect((await teacher.client.get(url)).statusCode).toBe(403);
    expect((await student.client.get(url)).statusCode).toBe(403);
    expect((await admin.client.get(url)).statusCode).toBe(403);
  });

  it('the child accepts and the sharing starts; only that parent sees the point; the child cannot stop it, the parent can', async () => {
    const { student, parent, admin, url } = await family();
    await premium(parent.user.id);
    expect(json(await parent.client.post(url)).consent.status).toBe('requested');
    // Asking twice keeps one request.
    await parent.client.post(url);
    expect(await db.select().from(locationConsents)).toHaveLength(1);
    const [note] = await db.select().from(notifications).where(eq(notifications.userId, student.user.id));
    expect(note).toMatchObject({ kind: 'location.request', title: 'Joylashuv so‘rovi', link: '/app/profile' });
    expect(note?.body).toContain('«Ota-onam joylashuvimni ko‘rishiga ruxsat berish»');
    expect(json(await student.client.get('/api/me/location')).requestTitle).toBe('Ota-onam joylashuvimni ko‘rishiga ruxsat berish');

    // Before the child accepts nothing can be sent.
    const early = await student.client.post('/api/me/location', TASHKENT);
    expect([early.statusCode, json(early).error.code]).toEqual([409, 'location_not_shared']);

    const mine = json(await student.client.get('/api/me/location'));
    expect(mine.requests).toEqual([expect.objectContaining({ parentName: 'Aliyeva Malika', status: 'requested' })]);
    expect(mine.consentText).toContain('Shaxsga doir ma’lumotlar');
    expect(mine.consentText).toContain('faqat ota-onangiz to‘xtatadi');
    const accepted = json(await student.client.post(`/api/me/location/consents/${mine.requests[0].id}/accept`, { source: 'app' }));
    expect(accepted).toMatchObject({
      requests: [],
      active: [expect.objectContaining({ parentName: 'Aliyeva Malika', canSee: true })],
      sharingAllowed: true,
      sharing: null,
      parentControlled: true,
      paused: null,
      share: { source: 'app', persistent: true },
    });
    expect((await db.select().from(locationConsents))[0]?.consentVersion).toBe('2026-12');

    // Accepting starts the sharing (consent 2026-12): the phone's positions are accepted at once.
    expect(json(await student.client.post('/api/me/location', TASHKENT))).toMatchObject({ ok: true, viewers: 1 });
    expect((await student.client.post('/api/me/location', { lat: 123, lng: 69 })).statusCode).toBe(400);
    const seen = json(await parent.client.get(url));
    expect(seen.consent.status).toBe('active');
    expect(seen.position).toMatchObject({ lat: TASHKENT.lat, lng: TASHKENT.lng, accuracyM: 15, source: 'app', live: true });

    // The director sees consent records, never coordinates.
    const stats = json(await admin.client.get('/api/admin/location'));
    expect(stats).toEqual({ byStatus: { active: 1 }, childrenWithPosition: 1 });
    expect(JSON.stringify(stats)).not.toContain('41.31');
    const audits = (await db.select().from(auditLogs)).map((a) => a.action).filter((a) => a.startsWith('location.'));
    expect(audits.sort()).toEqual(['location.accept', 'location.request']);
    expect(JSON.stringify(await db.select().from(auditLogs))).not.toContain('41.31');

    // The child cannot switch it off: neither the session, nor one consent, nor everything.
    for (const res of [await student.client.del('/api/me/location/share'), await student.client.del(`/api/me/location/consents/${mine.requests[0].id}`), await student.client.del('/api/me/location')])
      expect([res.statusCode, json(res).error.code]).toEqual([403, 'parent_controls']);
    expect(await db.select().from(locationPositions)).toHaveLength(1);

    // The parent withdraws the consent: the stored position is deleted at once.
    expect(json(await parent.client.del(url))).toMatchObject({ consent: { status: 'revoked' }, position: null });
    expect(await db.select().from(locationPositions)).toHaveLength(0);
    expect(json(await student.client.get('/api/me/location'))).toMatchObject({ active: [], sharing: null, parentControlled: false });
  });

  it('a consent given before 2026-12 keeps its promise: the child may stop the sharing and withdraw', async () => {
    const { student, parent, url } = await family();
    await premium(parent.user.id);
    await parent.client.post(url);
    const [c] = await db.select().from(locationConsents);
    await student.client.post(`/api/me/location/consents/${c!.id}/accept`);
    // TEST-ONLY: the consent was given under the earlier text (the child decides).
    await db.execute(sql`update location_consents set consent_version = '2026-11'`);
    expect(json(await student.client.get('/api/me/location')).parentControlled).toBe(false);
    expect((await student.client.post('/api/me/location', TASHKENT)).statusCode).toBe(200);
    expect((await student.client.del('/api/me/location/share')).statusCode).toBe(200);
    expect(await db.select().from(locationPositions)).toHaveLength(0);
    // The parent cannot start an earlier-consent child's sharing (only undo a pause of their own).
    expect(json(await parent.client.get(url)).controls).toEqual({ canPause: false, canResume: false });
    const blocked = await parent.client.post(`${url}/resume`);
    expect([blocked.statusCode, json(blocked).error.code]).toEqual([409, 'child_controls']);
    const stopped = json(await student.client.del('/api/me/location'));
    expect(stopped).toMatchObject({ active: [], sharing: null });
    expect(json(await parent.client.get(url))).toMatchObject({ consent: { status: 'revoked' }, position: null });
  });

  it('when the parent’s Premium ends the point is hidden and no longer accepted; unlinking ends the consent', async () => {
    const { student, parent, admin, url } = await family();
    await premium(parent.user.id);
    await parent.client.post(url);
    const [c] = await db.select().from(locationConsents);
    await student.client.post(`/api/me/location/consents/${c!.id}/accept`);
    await student.client.post('/api/me/location/share', { minutes: 60, source: 'app' });
    expect((await student.client.post('/api/me/location', TASHKENT)).statusCode).toBe(200);

    // TEST-ONLY: the Premium period ended.
    await db.execute(sql`update subscriptions set ends_at = now() - interval '1 minute' where user_id = ${parent.user.id}`);
    expect(json(await parent.client.get(url))).toMatchObject({ requirements: { premium: false }, consent: { status: 'active' }, position: null });
    const rejected = await student.client.post('/api/me/location', TASHKENT);
    expect(json(rejected).error.code).toBe('location_not_shared');
    expect(await db.select().from(locationPositions)).toHaveLength(0);

    // Renewed: sharing works again with the same consent.
    await premium(parent.user.id);
    expect((await student.client.post('/api/me/location', TASHKENT)).statusCode).toBe(200);
    // The director removes the parent–child link: the consent ends and the position is deleted.
    expect((await admin.client.del(`/api/admin/students/${student.user.id}/parents/${parent.user.id}`)).statusCode).toBe(200);
    expect((await db.select().from(locationConsents))[0]?.status).toBe('revoked');
    expect(await db.select().from(locationPositions)).toHaveLength(0);
    expect((await parent.client.get(url)).statusCode).toBe(404);
  });

  it('the parent can withdraw; positions nobody updated for a day are deleted', async () => {
    const { student, parent, url } = await family();
    await premium(parent.user.id);
    await parent.client.post(url);
    const [c] = await db.select().from(locationConsents);
    await student.client.post(`/api/me/location/consents/${c!.id}/accept`);
    await student.client.post('/api/me/location/share', { minutes: 60, source: 'app' });
    expect((await student.client.post('/api/me/location', TASHKENT)).statusCode).toBe(200);
    await db.execute(sql`update location_positions set updated_at = now() - interval '25 hours'`);
    expect(await purgeStalePositions()).toBe(1);

    await student.client.post('/api/me/location', TASHKENT);
    expect(json(await parent.client.del(url))).toMatchObject({ consent: { status: 'revoked' }, position: null });
    expect(await db.select().from(locationPositions)).toHaveLength(0);
    const kinds = (await db.select().from(notifications).where(eq(notifications.userId, student.user.id))).map((n) => n.kind);
    expect(kinds).toContain('location.stopped');
    // A declined request can be asked again later.
    await parent.client.post(url);
    const [again] = (await db.select().from(locationConsents)).filter((x) => x.status === 'requested');
    await student.client.post(`/api/me/location/consents/${again!.id}/decline`);
    expect(json(await parent.client.get(url)).consent.status).toBe('declined');
    expect((await student.client.post(`/api/me/location/consents/${again!.id}/accept`)).statusCode).toBe(400);
  });
});
