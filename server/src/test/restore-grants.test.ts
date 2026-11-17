import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { asPlatform, pool, tenantIsolation } from '@m28/core/db/index.js';
import { runMigrations } from '@m28/core/db/migrate.js';
import { json, makeApp, resetData, userClient } from './helpers.js';

/**
 * A database restored from a backup (`pg_dump --no-owner --no-privileges`, our backup format) or moved to
 * another server (deploy/kochirish.sh) has every table but none of the application role's rights. The next
 * start gives them back (db/migrate.ts APP_ROLE_SQL) — otherwise the site would be refused its own tables.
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

const REVOKE = `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM m28_app;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM m28_app;
REVOKE USAGE ON SCHEMA public FROM m28_app`;
const GRANT_BACK = `GRANT USAGE ON SCHEMA public TO m28_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO m28_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO m28_app`;
const can = async (table: string, privilege: string) =>
  (await asPlatform(() => pool.query<{ ok: boolean }>('select has_table_privilege($1, $2, $3) as ok', ['m28_app', `public.${table}`, privilege]))).rows[0]?.ok;

describe('the application role after a restore', () => {
  it('gets its rights back on the next start, and the site works again', async (ctx) => {
    if ((await tenantIsolation()) !== 'rls') ctx.skip();
    const { client: admin } = await userClient(app, 'admin', 'admin1');
    await asPlatform(() => pool.query(REVOKE));
    try {
      expect(await can('users', 'SELECT')).toBe(false);
      expect(await can('school_settings', 'UPDATE')).toBe(false);

      await runMigrations();

      for (const table of ['users', 'school_settings', 'audit_logs', 'sessions', 'location_shares'])
        for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) expect(await can(table, privilege), `${table} ${privilege}`).toBe(true);
      const res = await admin.get('/api/admin/users?limit=5');
      expect(res.statusCode, res.body).toBe(200);
      expect(json(res).total).toBeGreaterThanOrEqual(1);
      // A start with everything in place changes nothing (and does not fail).
      await runMigrations();
      expect(await can('users', 'SELECT')).toBe(true);
    } finally {
      await asPlatform(() => pool.query(GRANT_BACK));
    }
  });
});
