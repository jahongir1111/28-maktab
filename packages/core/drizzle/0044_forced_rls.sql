-- Schools kept apart on shared hosting too (docs/MULTI_SCHOOL.md, «forced» mode).
--
-- Until now the tables' owner skipped row level security: school code had to switch to the role m28_app for the
-- policies to bind, and a database user that may not create roles (cPanel shared hosting) stayed in
-- single-school mode. From here every table with row level security is FORCEd — its policies bind the owner as
-- well — and gets one more policy that lets platform mode in (the connection says `app.platform = 'on'`;
-- packages/core/src/db/index.ts sets it for platform mode and clears it for every school). School code then sees
-- and writes only its own school's rows whether it runs as m28_app or as the owner.
--
-- Nothing else changes: the school policies (`<table>_tenant`, `schools_own_row`) stay as they are; the
-- platform-only tables (school applications, invites, the owner, System Doctor fixes) get their first policy —
-- platform mode only. A superuser still bypasses row level security (local development).
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
     ORDER BY c.relname
  LOOP
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t.relname AND p.policyname = t.relname || '_platform') THEN
        EXECUTE format(
          'CREATE POLICY %I ON %I USING (current_setting(''app.platform'', true) = ''on'') WITH CHECK (current_setting(''app.platform'', true) = ''on'')',
          t.relname || '_platform', t.relname
        );
      END IF;
      EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t.relname);
    EXCEPTION WHEN insufficient_privilege THEN
      -- A table this user does not own: left as it was. The site then stays in single-school mode (db/index.ts
      -- sees a table that is not FORCEd) instead of failing to start.
      RAISE NOTICE 'forced_rls: % skipped (not the owner)', t.relname;
    END;
  END LOOP;
END $$;
