-- Pulse PM — add a Markdown "goal" body to sprints
--
-- Epics already have a `description`; sprints had only name/dates. This gives
-- sprints a goal/body so the whole hierarchy (project → epic → sprint) supports
-- rich context. Defaults to empty (no fabricated content).

ALTER TABLE sprints ADD COLUMN IF NOT EXISTS goal TEXT NOT NULL DEFAULT '';

INSERT INTO schema_migrations (id) VALUES ('005_sprint_goal') ON CONFLICT DO NOTHING;
