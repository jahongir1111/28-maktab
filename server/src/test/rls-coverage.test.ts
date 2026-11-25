import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '@m28/core/db/index.js';
import { makeApp } from './helpers.js';

/**
 * Every school-owned table (one with a `school_id`) is under row level security with a policy, so a school can
 * never read another school's rows — including tables added later (chat, …). `school_applications` is the
 * platform's own list: security on and no school policy, i.e. closed to every school.
 */
afterAll(async () => {
  await pool.end();
});

describe('row level security coverage', () => {
  it('each table with school_id has RLS enabled and a tenant policy', async () => {
    const app = await makeApp(); // runs the migrations
    await app.close();
    const { rows } = await pool.query<{ table: string; rls: boolean; policies: number }>(
      `select c.relname as table, c.relrowsecurity as rls,
              (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
         from pg_class c
         join pg_attribute a on a.attrelid = c.oid and a.attname = 'school_id' and not a.attisdropped
        where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace
        order by 1`,
    );
    expect(rows.length).toBeGreaterThan(50);
    expect(rows.filter((r) => !r.rls).map((r) => r.table)).toEqual([]);
    expect(rows.filter((r) => r.policies === 0).map((r) => r.table)).toEqual(['school_applications']);
    for (const t of ['chat_conversations', 'chat_participants', 'chat_messages', 'ai_policies', 'ai_student_grants', 'ai_feedback'])
      expect(rows.find((r) => r.table === t)).toMatchObject({ rls: true, policies: 1 });
  });
});
