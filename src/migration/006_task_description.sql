-- Pulse PM — add a Markdown description body to tasks (Linear-style issue body)
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';

INSERT INTO schema_migrations (id) VALUES ('006_task_description') ON CONFLICT DO NOTHING;
