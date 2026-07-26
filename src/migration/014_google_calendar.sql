-- Google Calendar integration: per-user OAuth, Pulse-managed events, attendees, notifications.

-- ---------------------------------------------------------------------------
-- 1) OAuth connections (per user, not per org)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_calendar_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'google',
  access_token TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  token_expires_at TIMESTAMPTZ,
  google_email TEXT,
  calendar_id TEXT NOT NULL DEFAULT 'primary',
  scopes TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, provider)
);
CREATE INDEX IF NOT EXISTS idx_calendar_connections_user ON user_calendar_connections(user_id);

-- ---------------------------------------------------------------------------
-- 2) Events created in Pulse (synced to organizer's Google Calendar)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS calendar_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  team_id UUID REFERENCES teams(id) ON DELETE SET NULL,
  created_by UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  google_event_id TEXT NOT NULL,
  google_calendar_id TEXT NOT NULL DEFAULT 'primary',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  all_day BOOLEAN NOT NULL DEFAULT false,
  meet_link TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_calendar_events_org ON calendar_events(organization_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_calendar_events_team ON calendar_events(team_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_calendar_events_google ON calendar_events(google_event_id, created_by);

-- ---------------------------------------------------------------------------
-- 3) Attendees (Pulse users invited to meetings)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS calendar_event_attendees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES calendar_events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  response_status TEXT NOT NULL DEFAULT 'needsAction'
    CHECK (response_status IN ('needsAction', 'accepted', 'declined', 'tentative')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_calendar_attendees_user ON calendar_event_attendees(user_id);

-- ---------------------------------------------------------------------------
-- 4) Extend notifications for calendar
-- ---------------------------------------------------------------------------
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS calendar_event_id UUID REFERENCES calendar_events(id) ON DELETE CASCADE;

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN (
    'assigned', 'mentioned', 'commented', 'status_changed', 'linked',
    'calendar_invite', 'calendar_updated', 'calendar_reminder'
  ));

INSERT INTO schema_migrations (id) VALUES ('014_google_calendar') ON CONFLICT DO NOTHING;
