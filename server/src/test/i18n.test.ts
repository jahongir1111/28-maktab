import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { type AiStreamEvent, type AiStreamRequest, setAiProviderForTests } from '@m28/core/ai/provider.js';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { auditLogs, translations, users } from '@m28/core/db/schema.js';
import { toLatinText } from '@m28/core/i18n/cyrillic.js';
import { normalizeLine, translateText } from '@m28/core/i18n/keys.js';
import { SOURCE } from '@m28/core/i18n/translations.js';
import { fallbackChain, schoolLanguages } from '@m28/core/lib/languages.js';
import { searchVariants } from '@m28/core/lib/search.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { forgetTranslations } from '@m28/core/services/translations.js';
import { Client, json, makeApp, resetData, userClient } from './helpers.js';

/**
 * World languages: the BCP 47 catalog, translation packages with honest statuses («to‘liq emas» while anything is
 * missing), the texts the website, the app and the bots load, the school's choice of any catalog language, and
 * the platform owner's translation tools (edit, «tekshirildi», AI fill marked «avtomatik»). TEST-ONLY accounts.
 */
let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(async () => {
  await resetData();
  forgetTranslations();
});
afterEach(() => setAiProviderForTests(undefined));

const keyOf = (text: string) => normalizeLine(text)?.key ?? '';
const HOME = keyOf('Bosh sahifa');

async function owner() {
  await applyPlatformOwner({ login: 'platforma', password: 'TestOnly-Owner-2026', fullName: 'Platforma egasi' });
  const c = new Client(app);
  expect((await c.post('/api/auth/login', { login: 'platforma', password: 'TestOnly-Owner-2026' })).statusCode).toBe(200);
  return c;
}

describe('language catalog and packages', () => {
  it('lists the world’s languages with script and regional variants, direction and honest statuses', async () => {
    const res = await new Client(app).get('/api/i18n/catalog');
    expect(res.statusCode).toBe(200);
    const langs = json(res).languages as { tag: string; dir: string; status: string; translated: number; total: number; coverage: number; autonym: string | null }[];
    expect(langs.length).toBeGreaterThan(250);
    const by = new Map(langs.map((l) => [l.tag, l]));
    for (const t of ['uz-Latn', 'uz-Cyrl', 'uz-Arab', 'kaa', 'kaa-Cyrl', 'ru', 'en', 'ar', 'fa-AF', 'pt-BR', 'pt-PT', 'zh-Hans', 'zh-Hant', 'sr-Latn', 'sr-Cyrl']) expect(by.has(t), t).toBe(true);
    expect(by.get('ar')?.dir).toBe('rtl');
    expect(by.get('uz-Arab')?.dir).toBe('rtl');
    expect(by.get('ru')?.dir).toBe('ltr');
    expect(by.get('ru')?.autonym).toBe('Русский');
    expect(by.get('uz-Latn')).toMatchObject({ status: 'source', coverage: 1 });
    expect(by.get('uz-Cyrl')).toMatchObject({ status: 'auto', coverage: 1 });
    // English has a package, but not every text: «to‘liq emas», never shown as complete.
    const en = by.get('en');
    expect(en?.status).toBe('incomplete');
    expect(en?.translated).toBeGreaterThan(100);
    expect(en!.translated).toBeLessThan(en!.total);
    expect(by.get('de')).toMatchObject({ status: 'incomplete', translated: 0 });
    // Only some: ?tags=
    expect((json(await new Client(app).get('/api/i18n/catalog?tags=en,ar')).languages as { tag: string }[]).map((l) => l.tag).sort()).toEqual(['ar', 'en']);
    // A regional variant falls back to its language, never across scripts.
    expect(fallbackChain('pt-BR')).toEqual(['pt-BR', 'pt']);
    expect(fallbackChain('zh-Hant-TW')).toEqual(['zh-Hant-TW', 'zh-Hant']);
    expect(fallbackChain('sr-Latn')).toEqual(['sr-Latn']);
    expect(schoolLanguages(['ru', 'bogus', 'ru', 'ar'])).toEqual(['uz-Latn', 'ru', 'ar']);
  });

  it('gives one language’s texts by key with a version (304 when unchanged); a regional variant inherits', async () => {
    const c = new Client(app);
    const res = await c.get('/api/i18n/messages/en');
    expect(res.statusCode).toBe(200);
    const d = json(res);
    expect(d).toMatchObject({ tag: 'en', dir: 'ltr' });
    expect(d.messages[HOME]).toBe('Home');
    expect(d.stats.status).toBe('incomplete');
    const again = await app.inject({ method: 'GET', url: '/api/i18n/messages/en', headers: { 'if-none-match': res.headers.etag as string } });
    expect(again.statusCode).toBe(304);
    // en-GB has no package of its own: English texts.
    expect(json(await c.get('/api/i18n/messages/en-GB')).messages[HOME]).toBe('Home');
    expect(json(await c.get('/api/i18n/messages/ar')).dir).toBe('rtl');
    // The Uzbek interfaces need no texts; a tag not in the catalog / not a tag at all.
    expect(json(await c.get('/api/i18n/messages/uz-Cyrl')).messages).toEqual({});
    expect((await c.get('/api/i18n/messages/tlh')).statusCode).toBe(404);
    expect((await c.get('/api/i18n/messages/not a tag')).statusCode).toBe(400);
  });
});

describe('keys, fallback lines and search in both scripts', () => {
  it('translates line by line with numbers kept, keeps untranslated lines, and an icon does not hide a label', () => {
    const messages: Record<string, string> = { [keyOf('5 kun qoldi')]: '{0} days left', [HOME]: 'Home' };
    const look = (k: string) => messages[k];
    const missed: string[] = [];
    expect(translateText('  12 kun qoldi\nAli Valiyev', look, (l) => missed.push(l.text))).toBe('  12 days left\nAli Valiyev');
    expect(missed).toEqual(['Ali Valiyev']);
    expect(translateText('🏠 Bosh sahifa', look)).toBe('🏠 Home');
    expect(translateText('Bosh sahifalar', look)).toBe('Bosh sahifalar');
  });

  it('a search typed in Cyrillic finds what is stored in Latin (and back)', async () => {
    expect(toLatinText('Шаҳзода Ўринова')).toBe('Shahzoda O‘rinova');
    expect(toLatinText('Ер юзи, ШАҲАР')).toBe('Yer yuzi, SHAHAR');
    expect(searchVariants('Иванов')).toEqual(['Иванов', 'Ivanov']);
    expect(searchVariants('  ')).toEqual([]);
    const admin = await userClient(app, 'admin', 'search-admin');
    const st = await userClient(app, 'student', 'search-student');
    await asPlatform(() => db.update(users).set({ fullName: 'Shahzoda O‘rinova' }).where(eq(users.id, st.user.id)));
    const found = json(await admin.client.get(`/api/admin/users?q=${encodeURIComponent('Шаҳзода')}`));
    expect(found.items.map((u: { id: string }) => u.id)).toContain(st.user.id);
  });
});

describe('a school turns on any catalog language; people pick it', () => {
  it('saves languages beyond the four old ones, refuses unknown ones and keeps the database check', async () => {
    const admin = await userClient(app, 'admin', 'lang-admin');
    const student = await userClient(app, 'student', 'lang-student');
    const bad = await admin.client.put('/api/admin/settings/languages', { languages: ['ar', 'xx-Fake'] });
    expect(bad.statusCode).toBe(400);
    expect(json(bad).error.code).toBe('unknown_language');
    const ok = json(await admin.client.put('/api/admin/settings/languages', { languages: ['uz-Cyrl', 'ar', 'pt-BR', 'kaa'] }));
    expect(ok.enabled).toEqual(['uz-Latn', 'uz-Cyrl', 'ar', 'pt-BR', 'kaa']);
    expect(ok.languages.find((l: { tag: string }) => l.tag === 'ar')).toMatchObject({ dir: 'rtl', status: 'incomplete' });
    // A language the school did not turn on is refused; one it did is saved and comes back in the session.
    expect((await student.client.put('/api/me/language', { language: 'de' })).statusCode).toBe(400);
    expect(json(await student.client.put('/api/me/language', { language: 'ar' })).language).toBe('ar');
    const me = json(await student.client.get('/api/auth/me')).user;
    expect(me.language).toBe('ar');
    expect(me.languages).toContain('pt-BR');
    // The database itself accepts only BCP 47 tags.
    await expect(asPlatform(() => db.execute(sql`update users set language = 'not a tag' where id = ${student.user.id}`))).rejects.toThrow();
    const [row] = await asPlatform(() => db.select({ language: users.language }).from(users).where(eq(users.id, student.user.id)));
    expect(row?.language).toBe('ar');
    // Turned off again: the person sees O‘zbekcha (lotin).
    await admin.client.put('/api/admin/settings/languages', { languages: ['uz-Cyrl'] });
    expect(json(await student.client.get('/api/auth/me')).user.language).toBe('uz-Latn');
  });
});

describe('the platform owner’s translations', () => {
  it('only the owner edits; a translation keeps the {0} places; edits show at once and are audited', async () => {
    const admin = await userClient(app, 'admin', 'tr-admin');
    expect((await admin.client.get('/api/platform/translations')).statusCode).toBe(403);
    expect((await admin.client.put(`/api/platform/translations/de/${HOME}`, { text: 'Startseite', status: 'reviewed' })).statusCode).toBe(403);
    const o = await owner();
    const list = json(await o.get('/api/platform/translations')).languages as { tag: string }[];
    expect(list.map((l) => l.tag)).toEqual(expect.arrayContaining(['en', 'ru', 'ar']));

    const saved = await o.put(`/api/platform/translations/de/${HOME}`, { text: '  Startseite ', status: 'reviewed' });
    expect(saved.statusCode).toBe(200);
    expect(json(saved)).toMatchObject({ text: 'Startseite', status: 'reviewed', origin: 'db' });
    const de = json(await new Client(app).get('/api/i18n/messages/de'));
    expect(de.messages[HOME]).toBe('Startseite');
    expect(de.stats).toMatchObject({ translated: 1, reviewed: 1, status: 'incomplete' });

    // «{0} kun qoldi» must keep {0}.
    const days = keyOf('5 kun qoldi');
    expect(SOURCE[days]?.text).toBe('{0} kun qoldi');
    const lost = await o.put(`/api/platform/translations/de/${days}`, { text: 'Tage übrig', status: 'auto' });
    expect(lost.statusCode).toBe(400);
    expect(json(lost).error.code).toBe('placeholders');
    expect((await o.put(`/api/platform/translations/de/${days}`, { text: 'Noch {0} Tage', status: 'auto' })).statusCode).toBe(200);
    // Not a text of the catalog, the source language, a bad key.
    expect((await o.put('/api/platform/translations/de/zzzzzzzz', { text: 'x', status: 'auto' })).statusCode).toBe(404);
    expect((await o.put(`/api/platform/translations/uz-Latn/${HOME}`, { text: 'x', status: 'auto' })).statusCode).toBe(400);
    expect((await o.put('/api/platform/translations/de/BAD-KEY', { text: 'x', status: 'auto' })).statusCode).toBe(400);

    // Filters: missing / reviewed; paging.
    const reviewed = json(await o.get('/api/platform/translations/de?filter=reviewed'));
    expect(reviewed.rows.map((r: { key: string }) => r.key)).toEqual([HOME]);
    const missing = json(await o.get('/api/platform/translations/de?filter=missing&limit=10'));
    expect(missing.rows).toHaveLength(10);
    expect(missing.total).toBe(de.stats.total - 2);

    // The owner's edit over the package: removed, the package's translation comes back.
    expect((await o.put(`/api/platform/translations/en/${HOME}`, { text: 'Main page', status: 'reviewed' })).statusCode).toBe(200);
    expect(json(await new Client(app).get('/api/i18n/messages/en')).messages[HOME]).toBe('Main page');
    expect((await o.del(`/api/platform/translations/en/${HOME}`)).statusCode).toBe(200);
    expect(json(await new Client(app).get('/api/i18n/messages/en')).messages[HOME]).toBe('Home');

    const pack = json(await o.get('/api/platform/translations/de/export'));
    expect(pack.locale).toBe('de');
    expect(pack.messages[HOME]).toEqual({ source: 'Bosh sahifa', text: 'Startseite', status: 'reviewed' });
    const audited = await asPlatform(() => db.select({ action: auditLogs.action }).from(auditLogs).where(sql`${auditLogs.action} like 'translation.%'`));
    expect(audited.map((a) => a.action).sort()).toEqual(['translation.clear', 'translation.update', 'translation.update', 'translation.update']);
  });

  it('fills missing texts with the platform AI as «avtomatik», keeps a person’s edit, and says when AI is off', async () => {
    const o = await owner();
    setAiProviderForTests(null);
    const off = await o.post('/api/platform/translations/de/ai', {});
    expect(off.statusCode).toBe(503);
    expect(json(off).error.code).toBe('ai_disabled');

    let asked: Record<string, string> = {};
    setAiProviderForTests({
      name: 'test',
      async *stream(request: AiStreamRequest): AsyncGenerator<AiStreamEvent> {
        asked = JSON.parse(String(request.messages[0]?.content));
        const out: Record<string, string> = {};
        // One answer drops its {0}: it is left out.
        for (const [k, v] of Object.entries(asked)) out[k] = v.includes('{0}') ? 'ohne Zahl' : `DE: ${v}`;
        yield { type: 'text', text: `\`\`\`json\n${JSON.stringify(out)}\n\`\`\`` };
        yield { type: 'done', inputTokens: 10, outputTokens: 10, stopReason: 'end_turn' };
      },
    });
    expect((await o.put(`/api/platform/translations/de/${HOME}`, { text: 'Startseite', status: 'reviewed' })).statusCode).toBe(200);
    const r = json(await o.post('/api/platform/translations/de/ai', {}));
    expect(Object.keys(asked)).toHaveLength(40);
    expect(asked[HOME]).toBeUndefined(); // already translated
    const withNumber = Object.values(asked).filter((v) => v.includes('{0}')).length;
    expect(r.added).toBe(40 - withNumber);
    const rows = await asPlatform(() => db.select().from(translations).where(eq(translations.locale, 'de')));
    expect(rows.find((x) => x.key === HOME)).toMatchObject({ text: 'Startseite', status: 'reviewed' });
    expect(rows.filter((x) => x.status === 'auto')).toHaveLength(r.added);
    const stats = json(await new Client(app).get('/api/i18n/messages/de')).stats;
    expect(stats).toMatchObject({ status: 'incomplete', translated: r.added + 1, reviewed: 1 });
  });
});
