-- Pulse PM — make project target date optional
--
-- Projects created without a chosen deadline previously got a fabricated
-- "+90 days" target and a hardcoded $100k budget, so cards showed numbers the
-- user never set. Budget already defaults to 0 (handled in app code); this makes
-- "no target date" a real, representable state instead of a fake one.

ALTER TABLE projects ALTER COLUMN target_date DROP NOT NULL;

INSERT INTO schema_migrations (id) VALUES ('004_project_timeline_optional') ON CONFLICT DO NOTHING;
