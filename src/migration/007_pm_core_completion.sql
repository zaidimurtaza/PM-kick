-- Pulse PM — completes the core PM data model.
--
-- Everything here exists because the read side was already built against columns
-- and tables that no write path ever populated. Grouped by the feature it unblocks:
--   1. backlog ordering (tasks.rank, tasks.labels)
--   2. money (rates on org + member, cost snapshots on time entries)
--   3. time tracking (time_entries.task_id/note, integrity constraints)
--   4. honest reporting (task_status_events replaces synthesized burndown/CFD/cycle time)
--   5. files (real root folder rows instead of synthetic "team-root-<uuid>" strings)

-- ---------------------------------------------------------------------------
-- 1) Backlog ordering
-- ---------------------------------------------------------------------------
-- NUMERIC (not INT) so a drag between two neighbours is a midpoint write on one
-- row instead of renumbering the whole column.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS rank NUMERIC;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS labels TEXT[] NOT NULL DEFAULT '{}';

-- Backfill: preserve the order the board currently shows (priority desc, then
-- points desc, then age) so nothing visibly jumps on first deploy.
WITH ordered AS (
  SELECT id, ROW_NUMBER() OVER (
    PARTITION BY team_id
    ORDER BY priority DESC, points DESC, created_at ASC
  ) * 1000 AS seq
  FROM tasks
  WHERE rank IS NULL
)
UPDATE tasks t SET rank = ordered.seq FROM ordered WHERE t.id = ordered.id;

ALTER TABLE tasks ALTER COLUMN rank SET DEFAULT 0;
UPDATE tasks SET rank = 0 WHERE rank IS NULL;
ALTER TABLE tasks ALTER COLUMN rank SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tasks_team_rank ON tasks(team_id, rank);

-- ---------------------------------------------------------------------------
-- 2) Rates — required for any real cost/margin number
-- ---------------------------------------------------------------------------
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'USD';
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS default_cost_rate NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS default_bill_rate NUMERIC(12,2) NOT NULL DEFAULT 0;

-- Per-person overrides. NULL means "inherit the org default" — distinct from 0,
-- which legitimately means unpaid/internal.
ALTER TABLE organization_members ADD COLUMN IF NOT EXISTS cost_rate NUMERIC(12,2);
ALTER TABLE organization_members ADD COLUMN IF NOT EXISTS bill_rate NUMERIC(12,2);
ALTER TABLE organization_members ADD COLUMN IF NOT EXISTS weekly_hours NUMERIC(6,2) NOT NULL DEFAULT 40;

-- ---------------------------------------------------------------------------
-- 3) Time tracking
-- ---------------------------------------------------------------------------
ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS task_id UUID REFERENCES tasks(id) ON DELETE SET NULL;
ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';
ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Rates are snapshotted at entry time. Without this, editing someone's rate
-- silently rewrites the cost of every hour they ever logged.
ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS cost_rate NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS bill_rate NUMERIC(12,2) NOT NULL DEFAULT 0;

DO $$ BEGIN
  ALTER TABLE time_entries ADD CONSTRAINT time_entries_hours_positive
    CHECK (hours > 0 AND hours <= 24);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_time_entries_org_date ON time_entries(organization_id, entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_time_entries_project ON time_entries(project_id);
CREATE INDEX IF NOT EXISTS idx_time_entries_task ON time_entries(task_id);
CREATE INDEX IF NOT EXISTS idx_time_entries_user_date ON time_entries(user_id, entry_date DESC);

-- ---------------------------------------------------------------------------
-- 4) Status history — the input burndown / CFD / cycle time never had
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS task_status_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  sprint_id UUID REFERENCES sprints(id) ON DELETE SET NULL,
  from_status TEXT CHECK (from_status IN ('backlog', 'todo', 'in_progress', 'done')),
  to_status TEXT NOT NULL CHECK (to_status IN ('backlog', 'todo', 'in_progress', 'done')),
  points INT NOT NULL DEFAULT 0,
  changed_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_status_events_task ON task_status_events(task_id, created_at);
CREATE INDEX IF NOT EXISTS idx_status_events_team_time ON task_status_events(team_id, created_at);
CREATE INDEX IF NOT EXISTS idx_status_events_sprint ON task_status_events(sprint_id, created_at);

-- Seed one creation event per existing task so history-based charts have a floor
-- to work from instead of an empty series.
INSERT INTO task_status_events (organization_id, team_id, task_id, sprint_id, from_status, to_status, points, created_at)
SELECT t.organization_id, t.team_id, t.id, t.sprint_id, NULL, t.status, t.points, t.created_at
FROM tasks t
WHERE NOT EXISTS (SELECT 1 FROM task_status_events e WHERE e.task_id = t.id);

-- ---------------------------------------------------------------------------
-- 5) File roots
-- ---------------------------------------------------------------------------
ALTER TABLE file_nodes ADD COLUMN IF NOT EXISTS is_root BOOLEAN NOT NULL DEFAULT false;

-- Makes "create the root folder if absent" a safe upsert under concurrency.
CREATE UNIQUE INDEX IF NOT EXISTS uq_file_root_team
  ON file_nodes(organization_id, team_id)
  WHERE is_root AND project_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_file_root_project
  ON file_nodes(organization_id, project_id)
  WHERE is_root AND project_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_file_nodes_parent ON file_nodes(parent_id);

-- ---------------------------------------------------------------------------
-- 6) Capacity bookkeeping
-- ---------------------------------------------------------------------------
ALTER TABLE capacities ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE INDEX IF NOT EXISTS idx_capacities_sprint ON capacities(sprint_id);

-- ---------------------------------------------------------------------------
-- 7) RLS for the new table (matches 003: read-only, org-scoped, authenticated)
-- ---------------------------------------------------------------------------
ALTER TABLE task_status_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON task_status_events FROM anon, authenticated;

DROP POLICY IF EXISTS status_events_select_members ON public.task_status_events;
CREATE POLICY status_events_select_members ON public.task_status_events
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));

INSERT INTO schema_migrations (id) VALUES ('007_pm_core_completion') ON CONFLICT DO NOTHING;
