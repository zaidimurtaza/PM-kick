-- Pulse PM — security hardening
--
-- Access model: the app talks to Postgres over a direct pooled connection as the
-- table owner (postgres.<ref>), so RLS never filters app queries — all tenant
-- isolation and RBAC is enforced in src/lib (services + rbac.ts). RLS here exists
-- to close the OTHER door: the Supabase Data API (PostgREST) reachable by anyone
-- holding the publishable/anon key. With RLS enabled and ZERO policies, that API
-- denies everything. Revoking the default grants below makes the same statement
-- at the privilege layer, so the posture holds even if RLS is toggled off on a
-- table by accident (defense in depth). Do NOT add permissive policies for anon
-- or authenticated unless the app starts querying Supabase from the browser.
--
-- IMPORTANT: never FORCE ROW LEVEL SECURITY on these tables — the app connects
-- as the table owner and relies on the owner bypass; forcing would break it.

-- Record the initial migration if it was applied via --file (ledger was empty).
INSERT INTO schema_migrations (id) VALUES ('001_initial_schema') ON CONFLICT DO NOTHING;

-- 1) Ensure RLS is enabled on every app table (idempotent; also covers fresh envs
-- where the rls_auto_enable event trigger is absent).
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;

-- 2) Strip the default Supabase grants from API roles. The app's own connection
-- (postgres) and service_role are unaffected.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;

-- 3) Make sure future tables/sequences/functions in public are not auto-granted
-- to the API roles either (covers objects created by postgres).
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;

-- 4) Private storage bucket for project files (server-side access only via
-- service role; storage.objects RLS stays policy-less so anon/authenticated
-- clients get nothing).
INSERT INTO storage.buckets (id, name, public)
VALUES ('pulse-files', 'pulse-files', false)
ON CONFLICT (id) DO UPDATE SET public = false;

INSERT INTO schema_migrations (id) VALUES ('002_security_hardening') ON CONFLICT DO NOTHING;
