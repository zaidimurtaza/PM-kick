-- Platform billing: universal plan tiers, per-org billing overrides, usage-ready schema.

CREATE TABLE IF NOT EXISTS plan_tiers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  max_members INT,
  max_teams INT,
  max_projects INT,
  max_agent_tokens_monthly BIGINT,
  agent_enabled BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS org_billing (
  organization_id UUID PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  plan_tier_id TEXT NOT NULL REFERENCES plan_tiers(id) DEFAULT 'free',
  billing_status TEXT NOT NULL DEFAULT 'free'
    CHECK (billing_status IN ('free', 'trial', 'paid', 'suspended')),
  is_paid BOOLEAN NOT NULL DEFAULT false,
  allow_overages BOOLEAN NOT NULL DEFAULT false,
  override_max_members INT,
  override_max_teams INT,
  override_max_projects INT,
  override_max_agent_tokens_monthly BIGINT,
  override_agent_enabled BOOLEAN,
  admin_notes TEXT NOT NULL DEFAULT '',
  updated_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO plan_tiers (id, name, description, max_members, max_teams, max_projects, max_agent_tokens_monthly, agent_enabled, sort_order)
VALUES
  ('free', 'Free', 'Small teams getting started', 5, 2, 3, 100000, true, 0),
  ('starter', 'Starter', 'Growing teams with more headroom', 15, 5, 10, 500000, true, 1),
  ('growth', 'Growth', 'Multiple teams and heavier agent use', 50, 20, 50, 2000000, true, 2),
  ('enterprise', 'Enterprise', 'Custom limits — configure per org', NULL, NULL, NULL, NULL, true, 3)
ON CONFLICT (id) DO NOTHING;

-- One billing row per existing org; map legacy organizations.plan text loosely.
INSERT INTO org_billing (organization_id, plan_tier_id, billing_status, is_paid)
SELECT
  o.id,
  CASE
    WHEN LOWER(TRIM(o.plan)) IN ('starter') THEN 'starter'
    WHEN LOWER(TRIM(o.plan)) IN ('growth') THEN 'growth'
    WHEN LOWER(TRIM(o.plan)) IN ('enterprise') THEN 'enterprise'
    ELSE 'free'
  END,
  CASE
    WHEN LOWER(TRIM(o.plan)) IN ('starter', 'growth', 'enterprise') THEN 'paid'
    ELSE 'free'
  END,
  LOWER(TRIM(o.plan)) IN ('starter', 'growth', 'enterprise')
FROM organizations o
ON CONFLICT (organization_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_org_billing_tier ON org_billing(plan_tier_id);
CREATE INDEX IF NOT EXISTS idx_org_billing_status ON org_billing(billing_status);

INSERT INTO schema_migrations (id) VALUES ('013_platform_billing') ON CONFLICT DO NOTHING;
