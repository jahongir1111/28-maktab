import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { asPlatform, db, pool, schoolsIsolated, tenantIsolation, withSchool } from '@m28/core/db/index.js';
import { classes, DEFAULT_SCHOOL_ID, schoolApplications, schools } from '@m28/core/db/schema.js';
import { makeApp, resetData } from './helpers.js';

/**
 * Schools kept apart by the database itself, whichever way it can (docs/MULTI_SCHOOL.md):
 *  - 'rls' — school code runs as the role m28_app (a server where the application may create roles);
 *  - 'forced' — shared hosting: no role can be created, the application stays the tables' owner, and the FORCEd
 *    policies (migration 0044) bind it anyway.
 * The same promises hold in both: a school reads and writes only its own rows, platform mode sees all, the
 * platform-only tables are closed to schools. TEST_EXPECT_ISOLATION=forced runs this file (and the others)
 * against a database owned by an ordinary user to prove the shared-hosting way end to end.
 */
let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp(); // runs the migrations
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(async () => {
  await resetData();
});

const SCHOOL_B = '00000000-0000-4000-8000-0000000000b2';

async function twoSchools() {
  await asPlatform(() => db.insert(schools).values({ id: SCHOOL_B, name: 'B-maktab', status: 'active', activatedAt: new Date(), code: 'MK9002' }));
  const [a] = await withSchool(DEFAULT_SCHOOL_ID, () => db.insert(classes).values({ name: '5-A (A maktab)', gradeLevel: 5 }).returning({ id: classes.id }));
  const [b] = await withSchool(SCHOOL_B, () => db.insert(classes).values({ name: '5-A (B maktab)', gradeLevel: 5 }).returning({ id: classes.id }));
  return { a: a!.id, b: b!.id };
}

describe('schools kept apart by the database (rls or forced)', () => {
  it('the database keeps schools apart in this environment', async () => {
    const mode = await tenantIsolation();
    expect(['rls', 'forced']).toContain(mode);
    expect(await schoolsIsolated()).toBe(true);
    if (process.env.TEST_EXPECT_ISOLATION) expect(mode).toBe(process.env.TEST_EXPECT_ISOLATION);
  });

  it('a school reads and changes only its own rows; platform mode sees every school', async () => {
    const { a, b } = await twoSchools();
    const seenByA = await withSchool(DEFAULT_SCHOOL_ID, () => db.select({ id: classes.id, school: classes.schoolId }).from(classes));
    expect(seenByA).toEqual([{ id: a, school: DEFAULT_SCHOOL_ID }]);
    const seenByB = await withSchool(SCHOOL_B, () => db.select({ id: classes.id }).from(classes));
    expect(seenByB).toEqual([{ id: b }]);
    // Another school's row by its id: invisible, untouchable.
    expect(await withSchool(DEFAULT_SCHOOL_ID, () => db.select().from(classes).where(eq(classes.id, b)))).toEqual([]);
    const changed = await withSchool(DEFAULT_SCHOOL_ID, () => db.update(classes).set({ name: 'buzilgan' }).where(eq(classes.id, b)).returning({ id: classes.id }));
    expect(changed).toEqual([]);
    const removed = await withSchool(DEFAULT_SCHOOL_ID, () => db.delete(classes).where(eq(classes.id, b)).returning({ id: classes.id }));
    expect(removed).toEqual([]);
    // Writing a row into another school: refused by the policy's check.
    await expect(withSchool(DEFAULT_SCHOOL_ID, () => db.insert(classes).values({ name: '6-B', gradeLevel: 6, schoolId: SCHOOL_B }))).rejects.toThrow();
    // Platform mode: every school.
    const all = await asPlatform(() => db.select({ id: classes.id }).from(classes));
    expect(all.map((r) => r.id).sort()).toEqual([a, b].sort());
    expect((await asPlatform(() => db.select({ name: classes.name }).from(classes).where(eq(classes.id, b))))[0]?.name).toBe('5-A (B maktab)');
  });

  it('a school sees only its own row of schools and nothing of the platform-only tables', async () => {
    await twoSchools();
    await asPlatform(() =>
      db.insert(schoolApplications).values({ schoolName: 'Yangi maktab', region: 'Toshkent', contactName: 'Ariza Beruvchi', contactPhone: '998901234567' } as typeof schoolApplications.$inferInsert),
    );
    expect((await withSchool(SCHOOL_B, () => db.select({ id: schools.id }).from(schools))).map((r) => r.id)).toEqual([SCHOOL_B]);
    expect(await withSchool(DEFAULT_SCHOOL_ID, () => db.select().from(schoolApplications))).toEqual([]);
    await expect(
      withSchool(DEFAULT_SCHOOL_ID, () =>
        db.insert(schoolApplications).values({ schoolName: 'Soxta', region: 'Toshkent', contactName: 'Soxta', contactPhone: '998900000000' } as typeof schoolApplications.$inferInsert),
      ),
    ).rejects.toThrow();
    expect(await asPlatform(() => db.select({ n: sql<number>`count(*)::int` }).from(schoolApplications))).toEqual([{ n: 1 }]);
    // A school cannot change the schools list either.
    const renamed = await withSchool(SCHOOL_B, () => db.update(schools).set({ name: 'Buzilgan' }).where(eq(schools.id, DEFAULT_SCHOOL_ID)).returning({ id: schools.id }));
    expect(renamed).toEqual([]);
  });

  it('a connection that says nothing about its school sees no school rows when the policies bind the owner', async () => {
    await twoSchools();
    if ((await tenantIsolation()) !== 'forced') return; // as a superuser (local 'rls' tests) row level security never binds
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      // Fail-closed: no app.school_id and no app.platform — the FORCEd policies show nothing.
      expect(Number((await client.query('select count(*) as n from classes')).rows[0].n)).toBe(0);
      expect(Number((await client.query('select count(*) as n from school_applications')).rows[0].n)).toBe(0);
      // Pretending to be a school by its id gives that school's rows only.
      await client.query(`select set_config('app.school_id', $1, false)`, [SCHOOL_B]);
      expect(Number((await client.query('select count(*) as n from classes')).rows[0].n)).toBe(1);
    } finally {
      await client.end();
    }
  });
});
