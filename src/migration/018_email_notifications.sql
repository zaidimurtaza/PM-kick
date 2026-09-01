-- Email notifications: per-user delivery preferences and a transactional
-- outbox. Additive and idempotent.
--
-- Why an outbox instead of sending inline: assigning a sprint's worth of work
-- would otherwise fire dozens of provider calls inside the request that did the
-- assigning. Enqueuing is one INSERT; a drain worker sends with retries and
-- backoff, so a provider outage delays mail instead of losing it.
--
-- Numbered 018 to leave 015-017 free for the feature/ai-onboarding-v2 branch.
-- The runner tracks applied ids by filename, so the gap is harmless.

-- ---------------------------------------------------------------------------
-- 1) Per-user, per-workspace delivery preferences
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notification_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  -- Shape validated in src/lib/email/events.ts; absent keys fall back to the
  -- catalog defaults, so a missing row means "defaults" and needs no backfill.
  preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, user_id)
);

-- ---------------------------------------------------------------------------
-- 2) Outbox
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS email_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  -- Address is captured at enqueue time: the mail should go where the member
  -- was reachable when the event happened, not wherever the row points later.
  email TEXT NOT NULL,
  kind TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'instant' CHECK (mode IN ('instant', 'daily')),
  -- Everything the template needs, denormalised. Rendering a queued email must
  -- never depend on a join that a later delete could invalidate.
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  attempts INT NOT NULL DEFAULT 0,
  last_error TEXT,
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The drain's exact predicate: pending instant mail that is due.
CREATE INDEX IF NOT EXISTS idx_outbox_due
  ON email_outbox(mode, available_at) WHERE status = 'pending';
-- The daily rollup groups pending deferred mail per recipient.
CREATE INDEX IF NOT EXISTS idx_outbox_daily
  ON email_outbox(organization_id, user_id) WHERE status = 'pending' AND mode = 'daily';
-- Retention sweeps and per-workspace debugging.
CREATE INDEX IF NOT EXISTS idx_outbox_created ON email_outbox(created_at);

-- ---------------------------------------------------------------------------
-- 3) Digest bookkeeping — what was last sent to whom, so a cron that fires
--    twice (retry, clock skew, manual run) cannot double-send a digest.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS email_digest_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  -- Named `cadence`, not `window`: WINDOW is a reserved SQL keyword and would
  -- need quoting at every use site.
  cadence TEXT NOT NULL CHECK (cadence IN ('daily', 'weekly')),
  -- The period this digest covered, as a date. One digest per period per user.
  period DATE NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, user_id, cadence, period)
);

-- ---------------------------------------------------------------------------
-- 4) RLS — mirrors 003/009. The Data API never touches these tables; the app
--    reaches them over a direct Postgres connection with app-level RBAC.
--    Preferences are readable by their owner only; the outbox by nobody.
-- ---------------------------------------------------------------------------
DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['notification_preferences', 'email_outbox', 'email_digest_runs'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', tbl);
  END LOOP;
END $$;

DROP POLICY IF EXISTS notification_prefs_select_own ON public.notification_preferences;
CREATE POLICY notification_prefs_select_own ON public.notification_preferences
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND public.is_org_member(organization_id));

-- ---------------------------------------------------------------------------
-- 5) Scheduling (run once, by hand, with your real values)
--
-- These are commented out because they embed a deployment URL and a secret,
-- which do not belong in a versioned migration. Run them in the SQL editor
-- after setting CRON_SECRET and NEXT_PUBLIC_APP_URL in the app environment.
--
--   CREATE EXTENSION IF NOT EXISTS pg_cron;
--   CREATE EXTENSION IF NOT EXISTS pg_net;
--
--   -- Store the shared secret out of the job definition.
--   SELECT vault.create_secret('<CRON_SECRET>', 'pulse_cron_secret');
--
--   CREATE OR REPLACE FUNCTION public.pulse_email_job(job TEXT)
--   RETURNS BIGINT LANGUAGE plpgsql SECURITY DEFINER AS $fn$
--   DECLARE secret TEXT;
--   BEGIN
--     SELECT decrypted_secret INTO secret
--       FROM vault.decrypted_secrets WHERE name = 'pulse_cron_secret';
--     RETURN net.http_post(
--       url     := 'https://<your-app-domain>/api/cron/email?job=' || job,
--       headers := jsonb_build_object(
--                    'Content-Type',  'application/json',
--                    'Authorization', 'Bearer ' || secret),
--       timeout_milliseconds := 120000);
--   END $fn$;
--
--   -- Drain instant mail every minute.
--   SELECT cron.schedule('pulse-email-drain',  '* * * * *',   $$SELECT public.pulse_email_job('drain')$$);
--   -- "Your day", 08:00 UTC on weekdays.
--   SELECT cron.schedule('pulse-email-daily',  '0 8 * * 1-5', $$SELECT public.pulse_email_job('daily')$$);
--   -- Weekly analytics, Monday 08:15 UTC (after the daily, so they never collide).
--   SELECT cron.schedule('pulse-email-weekly', '15 8 * * 1',  $$SELECT public.pulse_email_job('weekly')$$);
--   -- Drop sent mail older than 30 days.
--   SELECT cron.schedule('pulse-email-sweep',  '30 3 * * *',
--     $$DELETE FROM email_outbox WHERE status IN ('sent','skipped') AND created_at < NOW() - INTERVAL '30 days'$$);
--
-- To inspect:  SELECT * FROM cron.job;
-- To remove:   SELECT cron.unschedule('pulse-email-drain');
-- ---------------------------------------------------------------------------

INSERT INTO schema_migrations (id) VALUES ('018_email_notifications') ON CONFLICT DO NOTHING;
