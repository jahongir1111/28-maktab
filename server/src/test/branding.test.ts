import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { deflateSync } from 'node:zlib';
import type { ServerResponse } from 'node:http';
import { eq } from 'drizzle-orm';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { auditLogs, DEFAULT_SCHOOL_ID } from '@m28/core/db/schema.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { hub } from '../realtime.js';
import { Client, json, makeApp, resetData, userClient } from './helpers.js';

/**
 * Two levels of names and logos (services/branding.ts): the main site's — «28-Global Maktab», changed only by the
 * platform owner — and each school's own, set by that school's administration (the director) and shown to
 * everyone of that school (pages, the app, documents), never to another school. Only real, reasonably sized
 * images are kept. TEST-ONLY accounts and pictures.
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

/** A real w×h PNG (one colour) — TEST-ONLY picture. */
function png(w: number, h: number, rgb: [number, number, number] = [17, 92, 235]): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const info = async (c: Client = new Client(app)) => json(await c.get('/api/public/info')) as { school: { name: string; logoUrl: string | null }; platform: { name: string; logoUrl: string | null } };
const OWNER_PASSWORD = 'TestOnly-Owner-2026';

async function owner() {
  expect((await applyPlatformOwner({ login: 'platforma', password: OWNER_PASSWORD, fullName: 'Platforma egasi' })).status).toBe('created');
  const c = new Client(app);
  expect((await c.post('/api/auth/login', { login: 'platforma', password: OWNER_PASSWORD })).statusCode).toBe(200);
  return c;
}

describe('the platform’s name and a school’s own name and logo', () => {
  it('the main site is «28-Global Maktab»; the director renames only their own school, which everyone of it sees', async () => {
    const { client: admin } = await userClient(app, 'admin', 'brand-admin');
    const { client: teacher } = await userClient(app, 'teacher', 'brand-teacher0');
    const visitor0 = await info();
    expect(visitor0.platform).toEqual({ name: '28-Global Maktab', logoUrl: null });
    expect(visitor0.school).toMatchObject({ name: '28-Global Maktab', logoUrl: null });
    expect((await new Client(app).get('/api/public/platform-logo')).statusCode).toBe(404);

    const renamed = await admin.put('/api/admin/school', { name: 'Chinoz 28-umumta’lim maktabi' });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect(json(renamed).school.name).toBe('Chinoz 28-umumta’lim maktabi');
    // The main site keeps the platform's name — for visitors and in the «platform» part for everyone.
    expect((await info()).school.name).toBe('28-Global Maktab');
    for (const c of [admin, teacher]) {
      const seen = await c.get('/api/public/info');
      // A person's own school: never kept by a shared cache, never reused for another cookie.
      expect(seen.headers['cache-control']).toBe('private, no-store');
      expect(String(seen.headers.vary)).toMatch(/Cookie/);
      expect(json(seen).school.name).toBe('Chinoz 28-umumta’lim maktabi');
      expect(json(seen).platform.name).toBe('28-Global Maktab');
      expect(json(await c.get('/api/auth/me')).user.schoolName).toBe('Chinoz 28-umumta’lim maktabi');
    }
    const anon = await new Client(app).get('/api/public/info');
    expect(anon.headers['cache-control']).toBe('public, no-cache');
    // Asked again every time: a cheap 304 while nothing changed, the new name at once when it did.
    expect((await app.inject({ method: 'GET', url: '/api/public/info', headers: { 'if-none-match': String(anon.headers.etag) } })).statusCode).toBe(304);
    // The rest of the school profile is saved without touching the name; a teacher cannot rename.
    await admin.put('/api/admin/school', { address: 'Toshkent, Chilonzor' });
    expect((await info(admin)).school.name).toBe('Chinoz 28-umumta’lim maktabi');
    expect((await teacher.put('/api/admin/school', { name: 'Boshqa nom' })).statusCode).toBe(403);
    expect((await admin.put('/api/admin/school', { name: 'x' })).statusCode).toBe(400);

    const picture = png(128, 128);
    const up = await admin.upload('/api/admin/school/logo', {}, [{ name: 'logo.png', type: 'image/png', data: picture }]);
    expect(up.statusCode, up.body).toBe(200);
    const url = json(up).logoUrl as string;
    // The school's own address: a cached logo of one school can never show for another.
    expect(url).toMatch(new RegExp(`^/api/public/schools/${DEFAULT_SCHOOL_ID}/logo\\?v=\\d+$`));
    expect((await info(admin)).school.logoUrl).toBe(url);
    expect((await info(teacher)).school.logoUrl).toBe(url);
    expect(json(await teacher.get('/api/auth/me')).user.schoolLogoUrl).toBe(url);
    // Visitors still see the platform's crest.
    expect((await info()).school.logoUrl).toBeNull();

    const visitor = new Client(app);
    const got = await visitor.get(url);
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('image/png');
    expect(got.headers['x-content-type-options']).toBe('nosniff');
    expect(got.rawPayload.subarray(0, 8)).toEqual(picture.subarray(0, 8));
    const etag = String(got.headers.etag);
    const again = await app.inject({ method: 'GET', url, headers: { 'if-none-match': etag } });
    expect(again.statusCode).toBe(304);
    // Older app versions ask /api/public/logo: their own school's logo when signed in, the platform's otherwise.
    expect((await admin.get('/api/public/logo')).statusCode).toBe(200);
    expect((await visitor.get('/api/public/logo')).statusCode).toBe(404);

    // A new logo gets a new address; going back to the crest removes it.
    await new Promise((r) => setTimeout(r, 5));
    const second = json(await admin.upload('/api/admin/school/logo', {}, [{ name: 'logo.png', type: 'image/png', data: png(256, 200, [242, 196, 90]) }])).logoUrl;
    expect(second).not.toBe(url);
    const back = await admin.del('/api/admin/school/logo');
    expect(json(back).logoUrl).toBeNull();
    expect((await info(admin)).school.logoUrl).toBeNull();
    expect((await visitor.get(`/api/public/schools/${DEFAULT_SCHOOL_ID}/logo`)).statusCode).toBe(404);

    const actions = (await asPlatform(() => db.select({ a: auditLogs.action, meta: auditLogs.meta }).from(auditLogs))).map((r) => r.a);
    expect(actions.filter((a) => a === 'school.logo')).toHaveLength(2);
    expect(actions).toContain('school.logo_removed');
  });

  it('only the platform owner changes the main site’s name and logo — no school, no director, no teacher', async () => {
    const o = await owner();
    const { client: admin } = await userClient(app, 'admin', 'brand-director');
    const { client: student } = await userClient(app, 'student', 'brand-student');
    await admin.put('/api/admin/school', { name: 'Chinoz 28-maktab' });
    expect(json(await o.get('/api/platform/branding')).brand).toEqual({ name: '28-Global Maktab', logoUrl: null });
    for (const c of [admin, student]) {
      expect((await c.get('/api/platform/branding')).statusCode).toBe(403);
      expect((await c.put('/api/platform/branding', { name: 'Mening saytim' })).statusCode).toBe(403);
      expect((await c.upload('/api/platform/branding/logo', {}, [{ name: 'logo.png', type: 'image/png', data: png(128, 128) }])).statusCode).toBe(403);
      expect((await c.del('/api/platform/branding/logo')).statusCode).toBe(403);
    }
    expect((await new Client(app).req('PUT', '/api/platform/branding', { name: 'Hack' }, { csrf: false })).statusCode).toBeGreaterThanOrEqual(401);
    expect((await info()).platform.name).toBe('28-Global Maktab');

    expect((await o.put('/api/platform/branding', { name: 'a' })).statusCode).toBe(400);
    const named = await o.put('/api/platform/branding', { name: '28-Global Maktab Platformasi' });
    expect(named.statusCode, named.body).toBe(200);
    expect((await info()).school.name).toBe('28-Global Maktab Platformasi');
    // A school's own people: the new platform name in «platform», their school stays theirs.
    const mine = await info(student);
    expect(mine.platform.name).toBe('28-Global Maktab Platformasi');
    expect(mine.school.name).toBe('Chinoz 28-maktab');
    // The platform owner's own pages show the platform's brand.
    expect((await info(o)).school.name).toBe('28-Global Maktab Platformasi');

    const logo = png(200, 200, [10, 120, 60]);
    const up = await o.upload('/api/platform/branding/logo', {}, [{ name: 'logo.png', type: 'image/png', data: logo }]);
    expect(up.statusCode, up.body).toBe(200);
    const url = json(up).brand.logoUrl as string;
    expect(url).toMatch(/^\/api\/public\/platform-logo\?v=\d+$/);
    expect((await info()).school.logoUrl).toBe(url);
    expect((await info(student)).school.logoUrl).toBeNull(); // the school has no logo of its own
    const got = await new Client(app).get(url);
    expect(got.statusCode).toBe(200);
    expect(got.rawPayload.subarray(0, 8)).toEqual(logo.subarray(0, 8));
    expect((await new Client(app).get('/api/public/logo')).statusCode).toBe(200);
    expect(json(await o.del('/api/platform/branding/logo')).brand.logoUrl).toBeNull();
    expect((await new Client(app).get('/api/public/platform-logo')).statusCode).toBe(404);
    const actions = (await asPlatform(() => db.select({ a: auditLogs.action, school: auditLogs.schoolId }).from(auditLogs))).filter((r) => r.a.startsWith('platform.brand'));
    expect(actions.map((r) => r.a).sort()).toEqual(['platform.brand_logo', 'platform.brand_logo_removed', 'platform.brand_name']);
    expect(actions.every((r) => r.school === null)).toBe(true); // the platform's log, not a school's
  });

  it('two schools never mix: each one’s name, logo, documents and live update stay its own', async () => {
    const o = await owner();
    const { client: adminA } = await userClient(app, 'admin', 'brand-admin-a');
    const created = json(await o.post('/api/platform/schools', { name: 'Yangiyo‘l 5-maktab', region: 'Toshkent', parts: [], activate: { adminFullName: 'Bekov Bek', adminLogin: 'bek.brand' } }));
    const schoolB: string = created.school.id;
    const adminB = new Client(app);
    expect((await adminB.post('/api/auth/login', { login: 'bek.brand', password: created.admin.temporaryPassword })).statusCode).toBe(200);
    expect((await adminB.post('/api/auth/change-password', { currentPassword: created.admin.temporaryPassword, newPassword: 'TestOnly-BekBrand-2026' })).statusCode).toBe(200);
    // School B's own name from the start (not the platform's, not school A's).
    expect((await info(adminB)).school.name).toBe('Yangiyo‘l 5-maktab');
    const tB = json(await adminB.post('/api/admin/users', { role: 'teacher', fullName: 'Qodirov Anvar', login: 'anvar.brand' }));
    const teacherB = new Client(app);
    expect((await teacherB.post('/api/auth/login', { login: 'anvar.brand', password: tB.temporaryPassword })).statusCode).toBe(200);
    expect((await teacherB.post('/api/auth/change-password', { currentPassword: tB.temporaryPassword, newPassword: 'TestOnly-AnvarBrand-2026' })).statusCode).toBe(200);

    // Live: an open page of each school (the hub's streams).
    const frames: Record<'a' | 'b', string[]> = { a: [], b: [] };
    const fakeRes = (k: 'a' | 'b') => ({ write: (f: string) => frames[k].push(f), end: () => undefined, writableEnded: false }) as unknown as ServerResponse;
    const meA = json(await adminA.get('/api/auth/me')).user;
    const meB = json(await teacherB.get('/api/auth/me')).user;
    const connA = hub.add({ id: meA.id, role: 'admin', schoolId: DEFAULT_SCHOOL_ID }, null, 'web', fakeRes('a'));
    const connB = hub.add({ id: meB.id, role: 'teacher', schoolId: schoolB }, null, 'app', fakeRes('b'));
    try {
      expect((await adminB.put('/api/admin/school', { name: 'Yangiyo‘l tumani 5-umumta’lim maktabi' })).statusCode).toBe(200);
      const logoB = png(160, 160, [200, 30, 30]);
      const upB = json(await adminB.upload('/api/admin/school/logo', {}, [{ name: 'logo.png', type: 'image/png', data: logoB }])).logoUrl as string;
      expect(upB).toContain(`/api/public/schools/${schoolB}/logo`);
      for (let i = 0; i < 60 && frames.b.filter((f) => f.startsWith('event: brand')).length < 2; i++) await new Promise((r) => setTimeout(r, 50));
      expect(frames.b.filter((f) => f.startsWith('event: brand')).length).toBeGreaterThanOrEqual(2);
      expect(frames.a.some((f) => f.startsWith('event: brand'))).toBe(false); // school A is not told
      // School B's people see B; school A, visitors and the platform stay as they were.
      expect(json(await teacherB.get('/api/auth/me')).user).toMatchObject({ schoolName: 'Yangiyo‘l tumani 5-umumta’lim maktabi', schoolLogoUrl: upB });
      expect((await info(teacherB)).school).toMatchObject({ name: 'Yangiyo‘l tumani 5-umumta’lim maktabi', logoUrl: upB });
      expect((await info(adminA)).school).toMatchObject({ name: '28-Global maktab', logoUrl: null });
      expect((await info()).school).toMatchObject({ name: '28-Global Maktab', logoUrl: null });
      const listed = json(await o.get('/api/platform/schools')).items.find((s: { id: string }) => s.id === schoolB);
      expect(listed.name).toBe('Yangiyo‘l tumani 5-umumta’lim maktabi');
      // Each logo answers at its own address with its own picture.
      expect((await new Client(app).get(upB)).rawPayload.subarray(0, 8)).toEqual(logoB.subarray(0, 8));
      expect((await new Client(app).get(`/api/public/schools/${DEFAULT_SCHOOL_ID}/logo`)).statusCode).toBe(404);
      // School A's director cannot touch school B (the school always comes from the session).
      await adminA.put('/api/admin/school', { name: 'A maktabi' });
      expect((await info(teacherB)).school.name).toBe('Yangiyo‘l tumani 5-umumta’lim maktabi');
      // Documents carry their own school's name (the PDF's author; the header is drawn with the same name).
      const author = (pdf: Buffer) => {
        const raw = pdf.toString('latin1');
        const ref = /\/Author (\d+) 0 R/.exec(raw);
        const body = ref ? new RegExp(`\\n${ref[1]} 0 obj\\n\\(([\\s\\S]*?)\\)\\nendobj`).exec(raw)?.[1] : undefined;
        if (!body) return null;
        const bytes = Buffer.from(body.replace(/\\([()\\])/g, '$1'), 'latin1');
        return bytes[0] === 0xfe && bytes[1] === 0xff ? Buffer.from(bytes.subarray(2)).swap16().toString('utf16le') : bytes.toString('latin1');
      };
      const pdfB = (await adminB.get('/api/reports/school?format=pdf')).rawPayload;
      const pdfA = (await adminA.get('/api/reports/school?format=pdf')).rawPayload;
      expect(author(pdfB)).toBe('Yangiyo‘l tumani 5-umumta’lim maktabi');
      expect(author(pdfA)).toBe('A maktabi');
    } finally {
      hub.remove(connA);
      hub.remove(connB);
    }
  });

  it('a school’s own colour: its director picks one of the offered colours, and only that school’s people get it', async () => {
    const o = await owner();
    const { client: adminA } = await userClient(app, 'admin', 'color-admin-a');
    const { client: teacherA } = await userClient(app, 'teacher', 'color-teacher-a');
    const created = json(await o.post('/api/platform/schools', { name: 'Rangli maktab', region: 'Toshkent', parts: [], activate: { adminFullName: 'Rangov Rang', adminLogin: 'rang.color' } }));
    const adminB = new Client(app);
    expect((await adminB.post('/api/auth/login', { login: 'rang.color', password: created.admin.temporaryPassword })).statusCode).toBe(200);
    expect((await adminB.post('/api/auth/change-password', { currentPassword: created.admin.temporaryPassword, newPassword: 'TestOnly-RangColor-2026' })).statusCode).toBe(200);

    const offered = json(await adminA.get('/api/admin/school/colors')).items as { value: string; name: string }[];
    expect(offered.length).toBeGreaterThanOrEqual(6);
    expect(offered.every((c) => /^#[0-9A-F]{6}$/.test(c.value))).toBe(true);
    // Not offered, not a colour, not the school's administration → refused.
    expect((await adminA.put('/api/admin/school/color', { color: '#FFFFFF' })).statusCode).toBe(400);
    expect(json(await adminA.put('/api/admin/school/color', { color: 'red' })).error.code).toBe('bad_color');
    expect((await teacherA.put('/api/admin/school/color', { color: offered[1]!.value })).statusCode).toBe(403);
    expect((await o.put('/api/admin/school/color', { color: offered[1]!.value })).statusCode).toBe(403);
    expect(json(await teacherA.get('/api/auth/me')).user.schoolColor).toBeNull();

    const green = offered.find((c) => c.name === 'Yashil')!.value;
    expect(json(await adminA.put('/api/admin/school/color', { color: green.toLowerCase() }))).toEqual({ color: green });
    expect(json(await adminA.get('/api/admin/school')).school.color).toBe(green);
    expect(json(await teacherA.get('/api/auth/me')).user.schoolColor).toBe(green);
    // Another school and the platform owner are untouched.
    expect(json(await adminB.get('/api/auth/me')).user.schoolColor).toBeNull();
    expect(json(await adminB.get('/api/admin/school')).school.color).toBeNull();
    expect(json(await o.get('/api/auth/me')).user.schoolColor ?? null).toBeNull();
    // The same colour again changes nothing (no second audit line); the standard comes back with null.
    await adminA.put('/api/admin/school/color', { color: green });
    const logged = await asPlatform(() => db.select({ meta: auditLogs.meta, school: auditLogs.schoolId }).from(auditLogs).where(eq(auditLogs.action, 'school.color')));
    expect(logged).toEqual([{ meta: { from: null, to: green }, school: DEFAULT_SCHOOL_ID }]);
    expect(json(await adminA.put('/api/admin/school/color', { color: null }))).toEqual({ color: null });
    expect(json(await teacherA.get('/api/auth/me')).user.schoolColor).toBeNull();
  });

  it('keeps out what is not a proper image, too small or too big, and anyone but the administrator', async () => {
    const { client: admin } = await userClient(app, 'admin', 'brand-admin2');
    const { client: teacher } = await userClient(app, 'teacher', 'brand-teacher');
    const fake = await admin.upload('/api/admin/school/logo', {}, [{ name: 'logo.png', type: 'image/png', data: Buffer.from('<svg onload="alert(1)"></svg>') }]);
    expect(fake.statusCode).toBe(400);
    const tiny = await admin.upload('/api/admin/school/logo', {}, [{ name: 'logo.png', type: 'image/png', data: png(16, 16) }]);
    expect(tiny.statusCode).toBe(400);
    expect(json(tiny).error.code).toBe('logo_size');
    const huge = await admin.upload('/api/admin/school/logo', {}, [{ name: 'logo.png', type: 'image/png', data: Buffer.concat([png(64, 64), Buffer.alloc(1024 * 1024 + 10)]) }]);
    expect([400, 413]).toContain(huge.statusCode);
    expect((await teacher.upload('/api/admin/school/logo', {}, [{ name: 'logo.png', type: 'image/png', data: png(128, 128) }])).statusCode).toBe(403);
    expect((await teacher.del('/api/admin/school/logo')).statusCode).toBe(403);
    expect((await new Client(app).req('DELETE', '/api/admin/school/logo', undefined, { csrf: false })).statusCode).toBeGreaterThanOrEqual(401);
    expect((await info()).school.logoUrl).toBeNull();
    const none = await asPlatform(() => db.select().from(auditLogs).where(eq(auditLogs.action, 'school.logo')));
    expect(none).toHaveLength(0);
  });
});
