import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '@m28/core/db/index.js';
import { makeApp } from './helpers.js';

/**
 * Every school-owned table (one with a `school_id`) is under row level security with a policy, so a school can
 * never read another school's rows — including tables added later (chat, …). `school_applications` (the
 * platform's list of requests) and `school_invites` (director invites, read only by the owner and by the
 * public invite page in platform mode) have security on and no school policy, i.e. closed to every school.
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
              (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.policyname <> c.relname || '_platform') as policies
         from pg_class c
         join pg_attribute a on a.attrelid = c.oid and a.attname = 'school_id' and not a.attisdropped
        where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace
        order by 1`,
    );
    expect(rows.length).toBeGreaterThan(50);
    expect(rows.filter((r) => !r.rls).map((r) => r.table)).toEqual([]);
    expect(rows.filter((r) => r.policies === 0).map((r) => r.table)).toEqual(['school_applications', 'school_invites']);
    for (const t of [
      'chat_conversations',
      'chat_participants',
      'chat_messages',
      'chat_reactions',
      'chat_hidden_messages',
      'chat_blocks',
      'chat_reports',
      'chat_bans',
      'chat_unlocks',
      'chat_group_requests',
      'ai_policies',
      'ai_student_grants',
      'ai_feedback',
      'school_subscriptions',
    ])
      expect(rows.find((r) => r.table === t)).toMatchObject({ rls: true, policies: 1 });
  });

  /*
   * Shared hosting (docs/MULTI_SCHOOL.md, «forced»): without the role m28_app the application runs as the tables'
   * owner, so every table under row level security must be FORCEd (its policies bind the owner) and must let
   * platform mode in through its own policy — otherwise the owner's pages would see nothing, or schools would mix.
   */
  it('every table under row level security is FORCEd and has the platform policy (0044)', async () => {
    const app = await makeApp();
    await app.close();
    const { rows } = await pool.query<{ table: string; forced: boolean; platform: string | null }>(
      `select c.relname as table, c.relforcerowsecurity as forced,
              (select p.qual from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = c.relname || '_platform') as platform
         from pg_class c
        where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace and c.relrowsecurity
        order by 1`,
    );
    expect(rows.length).toBeGreaterThan(60);
    expect(rows.filter((r) => !r.forced).map((r) => r.table)).toEqual([]);
    expect(rows.filter((r) => !r.platform).map((r) => r.table)).toEqual([]);
    for (const r of rows) expect(r.platform).toContain("current_setting('app.platform'::text, true) = 'on'::text");
    // The platform-only tables have nothing else: closed to every school.
    for (const t of ['school_applications', 'school_invites', 'platform_owner', 'doctor_fixes']) expect(rows.map((r) => r.table)).toContain(t);
  });
});
