-- Pulse PM — attribution: who last touched a task (for "Updated by X" on the
-- ticket). tasks.updated_at already exists; this records the actor.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES profiles(id) ON DELETE SET NULL;

-- Backfill from the creator so existing rows have a sensible attribution.
UPDATE tasks SET updated_by = created_by WHERE updated_by IS NULL;

INSERT INTO schema_migrations (id) VALUES ('010_task_updated_by') ON CONFLICT DO NOTHING;
