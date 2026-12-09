import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { auditLogs, users } from '@m28/core/db/schema.js';
import { Client, json, makeApp, PASSWORD, resetData, userClient } from './helpers.js';

/**
 * Interface languages: the school's administrator turns them on («Maktab va sozlamalar» → «Tillar»), every
 * student, teacher and parent picks one of those in their profile, and the session tells the website, the app
 * and the bots which one to speak. A language that is not translated yet cannot be turned on. TEST-ONLY data.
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

const S = '/api/admin/settings/languages';
const me = async (c: Client) => json(await c.get('/api/auth/me')).user as { language: string; languages: string[] };

describe('interface languages', () => {
  it('O‘zbekcha (lotin) by default; the administrator turns Cyrillic on, a person chooses it, turning it off falls back', async () => {
    const { client: admin } = await userClient(app, 'admin', 'lang-admin');
    const { client: student, user: s } = await userClient(app, 'student', 'lang-student');

    expect(await me(student)).toMatchObject({ language: 'uz-Latn', languages: ['uz-Latn'] });
    const before = json(await admin.get(S));
    expect(before.enabled).toEqual(['uz-Latn']);
    // The turned-on languages come with how much of each is translated (O‘zbekcha (lotin): the source).
    expect(before.languages).toEqual([expect.objectContaining({ tag: 'uz-Latn', status: 'source' })]);

    // Not offered yet: the choice is refused and nothing is stored.
    const early = await student.put('/api/me/language', { language: 'uz-Cyrl' });
    expect(early.statusCode).toBe(400);
    expect(json(early).error.code).toBe('language_off');

    const on = await admin.put(S, { languages: ['uz-Cyrl'] });
    expect(on.statusCode, on.body).toBe(200);
    // O‘zbekcha (lotin) always stays on, in a fixed order.
    expect(json(on).enabled).toEqual(['uz-Latn', 'uz-Cyrl']);
    const log = await asPlatform(() => db.select().from(auditLogs).where(eq(auditLogs.action, 'school.languages')));
    expect(log).toHaveLength(1);

    const pick = await student.put('/api/me/language', { language: 'uz-Cyrl' });
    expect(pick.statusCode, pick.body).toBe(200);
    expect(json(pick).language).toBe('uz-Cyrl');
    expect(await me(student)).toMatchObject({ language: 'uz-Cyrl', languages: ['uz-Latn', 'uz-Cyrl'] });
    // The session the app gets at login carries it too.
    const phone = new Client(app);
    const login = await phone.post('/api/auth/login', { login: 'lang-student', password: PASSWORD, client: 'mobile' });
    expect(json(login).user).toMatchObject({ language: 'uz-Cyrl', languages: ['uz-Latn', 'uz-Cyrl'] });

    // Turned off: everyone is back on O‘zbekcha (lotin); the person's choice is kept for when it returns.
    expect(json(await admin.put(S, { languages: ['uz-Latn'] })).enabled).toEqual(['uz-Latn']);
    expect(await me(student)).toMatchObject({ language: 'uz-Latn', languages: ['uz-Latn'] });
    const stored = await asPlatform(() => db.query.users.findFirst({ columns: { language: true }, where: eq(users.id, s.id) }));
    expect(stored?.language).toBe('uz-Cyrl');
    await admin.put(S, { languages: ['uz-Latn', 'uz-Cyrl'] });
    expect((await me(student)).language).toBe('uz-Cyrl');

    // Back to the default: stored as «no choice».
    expect(json(await student.put('/api/me/language', { language: 'uz-Latn' })).language).toBe('uz-Latn');
    const reset = await asPlatform(() => db.query.users.findFirst({ columns: { language: true }, where: eq(users.id, s.id) }));
    expect(reset?.language).toBeNull();
  });

  it('teachers and parents choose in their own profile; the public pages list the school’s languages', async () => {
    const { client: admin } = await userClient(app, 'admin', 'lang-admin2');
    const { client: teacher } = await userClient(app, 'teacher', 'lang-teacher');
    const { client: parent } = await userClient(app, 'parent', 'lang-parent');
    await admin.put(S, { languages: ['uz-Latn', 'uz-Cyrl'] });
    for (const c of [teacher, parent]) {
      expect(json(await c.put('/api/me/language', { language: 'uz-Cyrl' })).language).toBe('uz-Cyrl');
      expect((await me(c)).language).toBe('uz-Cyrl');
    }
    const info = json(await new Client(app).get('/api/public/info'));
    expect(info.languages).toEqual(['uz-Latn', 'uz-Cyrl']);
  });

  it('refuses unknown languages, non-administrators and requests without the CSRF header', async () => {
    const { client: admin } = await userClient(app, 'admin', 'lang-admin3');
    const { client: teacher } = await userClient(app, 'teacher', 'lang-teacher3');

    const unknown = await admin.put(S, { languages: ['xx'] });
    expect(unknown.statusCode).toBe(400);
    expect(json(unknown).error.code).toBe('unknown_language');
    expect(json(await admin.get(S)).enabled).toEqual(['uz-Latn']);

    expect((await teacher.get(S)).statusCode).toBe(403);
    expect((await teacher.put(S, { languages: ['uz-Latn', 'uz-Cyrl'] })).statusCode).toBe(403);
    expect((await teacher.put('/api/me/language', { language: 'ru' })).statusCode).toBe(400);
    expect((await teacher.req('PUT', '/api/me/language', { language: 'uz-Latn' }, { csrf: false })).statusCode).toBe(403);
    expect((await new Client(app).put('/api/me/language', { language: 'uz-Latn' })).statusCode).toBe(401);

    const none = await asPlatform(() =>
      db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.action, 'school.languages'))),
    );
    expect(none).toHaveLength(0);
  });

  it('a language not fully translated can be turned on — its status says so («to‘liq emas»)', async () => {
    const { client: admin } = await userClient(app, 'admin', 'lang-admin4');
    const { client: teacher } = await userClient(app, 'teacher', 'lang-teacher4');
    const ru = json(await admin.put(S, { languages: ['uz-Latn', 'ru'] }));
    expect(ru.enabled).toEqual(['uz-Latn', 'ru']);
    const info = ru.languages.find((l: { tag: string }) => l.tag === 'ru');
    expect(info).toMatchObject({ status: 'incomplete', autonym: 'Русский' });
    expect(info.translated).toBeLessThan(info.total);
    expect(json(await teacher.put('/api/me/language', { language: 'ru' })).language).toBe('ru');
  });
});
