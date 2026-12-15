import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { asPlatform, db, pool } from '@m28/core/db/index.js';
import { schoolApplications } from '@m28/core/db/schema.js';
import { applyPlatformOwner } from '@m28/core/services/platform-owner.js';
import { Client, json, makeApp, resetData } from './helpers.js';

/**
 * «Ariza qoldirish» with every country (ISO 3166-1): the country's code and its name go into the database with the
 * application, the phone numbers follow the chosen country's calling code, a code not on the list is refused, and
 * an old form (a country written as text, Uzbek numbers) keeps working. TEST-ONLY people and numbers.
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

const base = { schoolName: 'Almaty 12-maktab', region: 'Almaty', contactName: 'Aliya Nurlanova' };
const stored = (id: string) => asPlatform(() => db.query.schoolApplications.findFirst({ where: (a, { eq }) => eq(a.id, id) }));

describe('school application — every country', () => {
  it('Kazakhstan: its code and name are stored, the numbers with +7', async () => {
    const res = await new Client(app).post('/api/public/school-applications', {
      ...base,
      countryCode: 'KZ',
      country: 'anything the page says',
      contactPhone: '+7 701 123 4567',
      directorName: 'Nurlan Abenov',
      directorPhone: '+7 777 765 4321',
    });
    expect(res.statusCode).toBe(201);
    const row = (await stored(json(res).id))!;
    expect(row).toMatchObject({ countryCode: 'KZ', country: 'Qozog‘iston', contactPhone: '77011234567', directorPhone: '77777654321', region: 'Almaty' });
    // The owner sees the code with the application.
    await applyPlatformOwner({ login: 'platforma', password: 'TestOnly-Owner-2026', fullName: 'Platforma egasi' });
    const owner = new Client(app);
    expect((await owner.post('/api/auth/login', { login: 'platforma', password: 'TestOnly-Owner-2026' })).statusCode).toBe(200);
    const listed = json(await owner.get('/api/platform/applications')).items.find((a: { id: string }) => a.id === row.id);
    expect(listed).toMatchObject({ countryCode: 'KZ', country: 'Qozog‘iston', contactPhone: '77011234567' });
  });

  it('a national number gets the chosen country’s code; a code not on the list and a bad number are refused', async () => {
    const de = await new Client(app).post('/api/public/school-applications', { ...base, schoolName: 'Berlin Schule 3', region: 'Berlin', countryCode: 'de', contactPhone: '030 123456' });
    expect(de.statusCode).toBe(201);
    expect((await stored(json(de).id))!).toMatchObject({ countryCode: 'DE', country: 'Germaniya', contactPhone: '4930123456' });
    const fake = await new Client(app).post('/api/public/school-applications', { ...base, countryCode: 'XX', contactPhone: '+7 701 123 4567' });
    expect([fake.statusCode, json(fake).error.message]).toEqual([400, 'Davlatni ro‘yxatdan tanlang']);
    const short = await new Client(app).post('/api/public/school-applications', { ...base, countryCode: 'KZ', contactPhone: '12' });
    expect(short.statusCode).toBe(400);
    expect(json(short).error.message).toContain('+7');
  });

  it('an old form (country as text, an Uzbek number) works as before and is recognised as UZ', async () => {
    const res = await new Client(app).post('/api/public/school-applications', { ...base, schoolName: '12-maktab', region: 'Toshkent', contactPhone: '90 123 45 67' });
    expect(res.statusCode).toBe(201);
    expect((await stored(json(res).id))!).toMatchObject({ countryCode: 'UZ', country: 'O‘zbekiston', contactPhone: '998901234567' });
    expect(await asPlatform(() => db.select().from(schoolApplications))).toHaveLength(1);
  });
});
