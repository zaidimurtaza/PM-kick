-- Pulse PM — collaboration + planning layer that a production, multi-company PM
-- tool needs: due dates, checklists, watchers, @mentions and in-app
-- notifications. Additive and idempotent.

-- ---------------------------------------------------------------------------
-- 1) Due dates
-- ---------------------------------------------------------------------------
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS due_date DATE;
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(organization_id, due_date) WHERE due_date IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2) Checklists (acceptance criteria / subtask-lite)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS task_checklist_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  done BOOLEAN NOT NULL DEFAULT false,
  position NUMERIC NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_checklist_task ON task_checklist_items(task_id, position);

-- ---------------------------------------------------------------------------
-- 3) Watchers (task subscriptions)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS task_watchers (
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (task_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_watchers_user ON task_watchers(user_id);

-- ---------------------------------------------------------------------------
-- 4) Notifications (in-app)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  type TEXT NOT NULL CHECK (type IN ('assigned', 'mentioned', 'commented', 'status_changed', 'linked')),
  task_id UUID REFERENCES tasks(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT '',
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- The hot path is "my unread, newest first".
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(user_id) WHERE read_at IS NULL;

-- ---------------------------------------------------------------------------
-- 5) RLS — read-only, org/user-scoped, authenticated (mirrors 003)
--    Notifications additionally restrict to the owning user.
-- ---------------------------------------------------------------------------
DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['task_checklist_items','task_watchers','notifications'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', tbl);
  END LOOP;
END $$;

DROP POLICY IF EXISTS checklist_select_members ON public.task_checklist_items;
CREATE POLICY checklist_select_members ON public.task_checklist_items
  FOR SELECT TO authenticated USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS watchers_select_members ON public.task_watchers;
CREATE POLICY watchers_select_members ON public.task_watchers
  FOR SELECT TO authenticated USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT TO authenticated USING (user_id = auth.uid());

INSERT INTO schema_migrations (id) VALUES ('009_collaboration') ON CONFLICT DO NOTHING;
