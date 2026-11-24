import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { deflateSync } from 'node:zlib';
import { eq } from 'drizzle-orm';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { auditLogs } from '@m28/core/db/schema.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { Client, json, makeApp, resetData, userClient } from './helpers.js';

/**
 * The site's name and logo: the school's administrator sets them («Maktab va sozlamalar» → «Sayt nomi va logotip»);
 * the public info, every page and the app then show them. Only real, reasonably sized images are kept.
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

const info = async () => json(await new Client(app).get('/api/public/info')).school as { name: string; logoUrl: string | null };

describe('site name and logo', () => {
  it('«28-Global maktab» and the built-in crest by default; the administrator renames the site and uploads a logo', async () => {
    const { client: admin } = await userClient(app, 'admin', 'brand-admin');
    expect(await info()).toMatchObject({ name: '28-Global maktab', logoUrl: null });
    expect((await new Client(app).get('/api/public/logo')).statusCode).toBe(404);

    const renamed = await admin.put('/api/admin/school', { name: 'Yulduz maktabi' });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect((await info()).name).toBe('Yulduz maktabi');
    // People's menus show the school's name from the session: the same new name.
    expect(json(await admin.get('/api/auth/me')).user.schoolName).toBe('Yulduz maktabi');
    // The rest of the school profile is saved without touching the name.
    await admin.put('/api/admin/school', { address: 'Toshkent, Chilonzor' });
    expect((await info()).name).toBe('Yulduz maktabi');

    const picture = png(128, 128);
    const up = await admin.upload('/api/admin/school/logo', {}, [{ name: 'logo.png', type: 'image/png', data: picture }]);
    expect(up.statusCode, up.body).toBe(200);
    const url = json(up).logoUrl as string;
    expect(url).toMatch(/^\/api\/public\/logo\?v=\d+$/);
    expect((await info()).logoUrl).toBe(url);

    const visitor = new Client(app);
    const got = await visitor.get(url);
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('image/png');
    expect(got.headers['x-content-type-options']).toBe('nosniff');
    expect(got.rawPayload.subarray(0, 8)).toEqual(picture.subarray(0, 8));
    const etag = String(got.headers.etag);
    const again = await app.inject({ method: 'GET', url, headers: { 'if-none-match': etag } });
    expect(again.statusCode).toBe(304);

    // A new logo gets a new address; going back to the crest removes it.
    await new Promise((r) => setTimeout(r, 5));
    const second = json(await admin.upload('/api/admin/school/logo', {}, [{ name: 'logo.png', type: 'image/png', data: png(256, 200, [242, 196, 90]) }])).logoUrl;
    expect(second).not.toBe(url);
    const back = await admin.del('/api/admin/school/logo');
    expect(json(back).logoUrl).toBeNull();
    expect((await info()).logoUrl).toBeNull();
    expect((await visitor.get('/api/public/logo')).statusCode).toBe(404);

    const actions = (await asPlatform(() => db.select({ a: auditLogs.action }).from(auditLogs))).map((r) => r.a);
    expect(actions.filter((a) => a === 'school.logo')).toHaveLength(2);
    expect(actions).toContain('school.logo_removed');
  });

  it('the platform owner (platform mode) sees the platform school’s name and logo too', async () => {
    expect((await applyPlatformOwner({ login: 'platforma', password: 'TestOnly-Owner-2026', fullName: 'Platforma egasi' })).status).toBe('created');
    const owner = new Client(app);
    expect((await owner.post('/api/auth/login', { login: 'platforma', password: 'TestOnly-Owner-2026' })).statusCode).toBe(200);
    const r = await owner.get('/api/public/info');
    expect(r.statusCode, r.body).toBe(200);
    expect(json(r).school.name).toBe('28-Global maktab');
    expect((await owner.get('/api/public/logo')).statusCode).toBe(404);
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
    expect((await info()).logoUrl).toBeNull();
    const none = await asPlatform(() => db.select().from(auditLogs).where(eq(auditLogs.action, 'school.logo')));
    expect(none).toHaveLength(0);
  });
});
