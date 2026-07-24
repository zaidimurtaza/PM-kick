-- Pulse PM — the primitives a senior PM tool is expected to have and this one
-- lacked: human-readable task keys, task types, colour labels, task↔task links,
-- and task↔file attachments. Additive and idempotent.

-- ---------------------------------------------------------------------------
-- 1) Task type + reporter
-- ---------------------------------------------------------------------------
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'feature';
DO $$ BEGIN
  ALTER TABLE tasks ADD CONSTRAINT tasks_type_check
    CHECK (type IN ('feature', 'bug', 'chore', 'spike', 'design', 'research'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES profiles(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- 2) Human-readable task keys — ENG-142, DES-7, …
-- Per-team prefix + monotonic counter; each task carries its own number+key.
-- ---------------------------------------------------------------------------
ALTER TABLE teams ADD COLUMN IF NOT EXISTS task_prefix TEXT;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS task_counter INT NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS task_number INT;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS task_key TEXT;

-- Assign a unique-per-org prefix to every team that lacks one.
DO $$
DECLARE
  t RECORD;
  base TEXT;
  candidate TEXT;
  n INT;
BEGIN
  FOR t IN SELECT id, organization_id, name, slug FROM teams WHERE task_prefix IS NULL LOOP
    base := UPPER(SUBSTRING(REGEXP_REPLACE(COALESCE(NULLIF(t.name, ''), t.slug), '[^A-Za-z0-9]', '', 'g') FROM 1 FOR 3));
    IF base IS NULL OR base = '' THEN base := 'TSK'; END IF;
    candidate := base;
    n := 1;
    WHILE EXISTS (
      SELECT 1 FROM teams WHERE organization_id = t.organization_id AND task_prefix = candidate
    ) LOOP
      n := n + 1;
      candidate := base || n::text;
    END LOOP;
    UPDATE teams SET task_prefix = candidate WHERE id = t.id;
  END LOOP;
END $$;

-- Number existing tasks per team by creation order and stamp their keys.
WITH numbered AS (
  SELECT id, team_id,
         ROW_NUMBER() OVER (PARTITION BY team_id ORDER BY created_at ASC, id ASC) AS seq
  FROM tasks WHERE task_number IS NULL
)
UPDATE tasks t
SET task_number = numbered.seq,
    task_key = tm.task_prefix || '-' || numbered.seq::text
FROM numbered JOIN teams tm ON tm.id = numbered.team_id
WHERE t.id = numbered.id;

-- Advance each team's counter past what we just assigned.
UPDATE teams tm
SET task_counter = GREATEST(tm.task_counter, COALESCE((
  SELECT MAX(task_number) FROM tasks WHERE team_id = tm.id
), 0));

CREATE UNIQUE INDEX IF NOT EXISTS uq_tasks_team_number ON tasks(team_id, task_number);
CREATE INDEX IF NOT EXISTS idx_tasks_key ON tasks(organization_id, task_key);

-- ---------------------------------------------------------------------------
-- 3) Colour labels (replaces the flat tasks.labels TEXT[])
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS labels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'slate',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_labels_org_name ON labels(organization_id, LOWER(name));

CREATE TABLE IF NOT EXISTS task_labels (
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  label_id UUID NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, label_id)
);
CREATE INDEX IF NOT EXISTS idx_task_labels_label ON task_labels(label_id);

-- Migrate any values from the old TEXT[] column into real label rows, assigning
-- a stable colour from a fixed palette by hashing the name.
DO $$
DECLARE
  palette TEXT[] := ARRAY['amber','blue','green','red','violet','cyan','pink','orange','teal','slate'];
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='tasks' AND column_name='labels') THEN
    INSERT INTO labels (organization_id, name, color)
    SELECT DISTINCT t.organization_id, TRIM(lbl),
           palette[1 + (get_byte(decode(md5(LOWER(TRIM(lbl))), 'hex'), 0) % array_length(palette, 1))]
    FROM tasks t
    CROSS JOIN LATERAL unnest(t.labels) AS lbl
    WHERE TRIM(lbl) <> ''
    ON CONFLICT DO NOTHING;

    INSERT INTO task_labels (task_id, label_id)
    SELECT t.id, l.id
    FROM tasks t
    CROSS JOIN LATERAL unnest(t.labels) AS lbl
    JOIN labels l ON l.organization_id = t.organization_id AND LOWER(l.name) = LOWER(TRIM(lbl))
    WHERE TRIM(lbl) <> ''
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4) Task ↔ task links
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS task_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  source_task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  target_task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  -- canonical directions; "blocked_by" is rendered as the inverse of "blocks"
  link_type TEXT NOT NULL CHECK (link_type IN ('relates_to', 'blocks', 'duplicates')),
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT task_links_no_self CHECK (source_task_id <> target_task_id),
  UNIQUE (source_task_id, target_task_id, link_type)
);
CREATE INDEX IF NOT EXISTS idx_task_links_source ON task_links(source_task_id);
CREATE INDEX IF NOT EXISTS idx_task_links_target ON task_links(target_task_id);

-- ---------------------------------------------------------------------------
-- 5) Task ↔ file attachments (links an existing file_node to a task)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS task_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  file_node_id UUID NOT NULL REFERENCES file_nodes(id) ON DELETE CASCADE,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (task_id, file_node_id)
);
CREATE INDEX IF NOT EXISTS idx_task_files_task ON task_files(task_id);
CREATE INDEX IF NOT EXISTS idx_task_files_file ON task_files(file_node_id);

-- ---------------------------------------------------------------------------
-- 6) RLS — read-only, org-scoped, authenticated (mirrors migration 003)
-- ---------------------------------------------------------------------------
DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['labels','task_labels','task_links','task_files'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', tbl);
  END LOOP;
END $$;

DROP POLICY IF EXISTS labels_select_members ON public.labels;
CREATE POLICY labels_select_members ON public.labels
  FOR SELECT TO authenticated USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS task_links_select_members ON public.task_links;
CREATE POLICY task_links_select_members ON public.task_links
  FOR SELECT TO authenticated USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS task_files_select_members ON public.task_files;
CREATE POLICY task_files_select_members ON public.task_files
  FOR SELECT TO authenticated USING (public.is_org_member(organization_id));

-- task_labels has no org column; gate via its label's org.
DROP POLICY IF EXISTS task_labels_select_members ON public.task_labels;
CREATE POLICY task_labels_select_members ON public.task_labels
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.labels l WHERE l.id = label_id AND public.is_org_member(l.organization_id)));

INSERT INTO schema_migrations (id) VALUES ('008_pm_primitives') ON CONFLICT DO NOTHING;
