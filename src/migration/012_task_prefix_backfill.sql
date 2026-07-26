-- Repair teams and tasks created without a task_prefix (keys showed as null-1, null-2, …).
-- Idempotent: safe to re-run.

-- 1) Assign a unique prefix to every team that still lacks one.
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

-- 2) Re-stamp broken keys that were minted while task_prefix was null.
UPDATE tasks t
SET task_key = tm.task_prefix || '-' || t.task_number::text
FROM teams tm
WHERE t.team_id = tm.id
  AND tm.task_prefix IS NOT NULL
  AND t.task_number IS NOT NULL
  AND (t.task_key IS NULL OR t.task_key LIKE 'null-%');

-- 3) Keep counters aligned with the highest issued number per team.
UPDATE teams tm
SET task_counter = GREATEST(tm.task_counter, COALESCE((
  SELECT MAX(task_number) FROM tasks WHERE team_id = tm.id
), 0));

INSERT INTO schema_migrations (id) VALUES ('012_task_prefix_backfill') ON CONFLICT DO NOTHING;
