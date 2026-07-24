-- Pulse PM — RLS policies (tenant isolation for the Supabase Data API)
--
-- Context: the Next.js app connects as the table OWNER (postgres) and thus
-- bypasses RLS — all app-layer RBAC lives in src/lib. These policies exist ONLY
-- to govern the anon/authenticated roles reachable through Supabase's Data API
-- (PostgREST) and to clear the "RLS enabled, no policy" advisor.
--
-- Design decisions:
--  * READ-ONLY for `authenticated`, scoped to the caller's organization via
--    auth.uid(). Writes have NO policy, so even if privileges are ever granted,
--    the Data API can never mutate data and bypass the app's RBAC/validation.
--  * `anon` gets no policy on any table => fully denied (grants are also revoked
--    in 002, so this is belt-and-suspenders).
--  * Membership checks use SECURITY DEFINER helpers so policy evaluation does not
--    recurse through the same tables' RLS.

-- ---------------------------------------------------------------------------
-- Helper functions (owner-defined, bypass RLS to avoid policy recursion)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_org_member(org uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE organization_id = org AND user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.shares_org_with(target uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organization_members a
    JOIN public.organization_members b ON a.organization_id = b.organization_id
    WHERE a.user_id = auth.uid() AND b.user_id = target
  );
$$;

CREATE OR REPLACE FUNCTION public.can_see_team(team uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.teams t
    JOIN public.organization_members m ON m.organization_id = t.organization_id
    WHERE t.id = team AND m.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.can_see_sprint(sp uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.sprints s
    JOIN public.organization_members m ON m.organization_id = s.organization_id
    WHERE s.id = sp AND m.user_id = auth.uid()
  );
$$;

-- Helpers must not be callable by anon; authenticated may execute them (used
-- inside policy predicates should privileges ever be granted).
REVOKE ALL ON FUNCTION
  public.is_org_member(uuid), public.shares_org_with(uuid),
  public.can_see_team(uuid), public.can_see_sprint(uuid)
FROM public, anon;
GRANT EXECUTE ON FUNCTION
  public.is_org_member(uuid), public.shares_org_with(uuid),
  public.can_see_team(uuid), public.can_see_sprint(uuid)
TO authenticated;

-- ---------------------------------------------------------------------------
-- SELECT policies — org-scoped, authenticated role only
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS profiles_select_members ON public.profiles;
CREATE POLICY profiles_select_members ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.shares_org_with(id));

DROP POLICY IF EXISTS organizations_select_members ON public.organizations;
CREATE POLICY organizations_select_members ON public.organizations
  FOR SELECT TO authenticated
  USING (public.is_org_member(id));

DROP POLICY IF EXISTS org_members_select_members ON public.organization_members;
CREATE POLICY org_members_select_members ON public.organization_members
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS teams_select_members ON public.teams;
CREATE POLICY teams_select_members ON public.teams
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS team_members_select_members ON public.team_members;
CREATE POLICY team_members_select_members ON public.team_members
  FOR SELECT TO authenticated
  USING (public.can_see_team(team_id));

DROP POLICY IF EXISTS invitations_select_members ON public.invitations;
CREATE POLICY invitations_select_members ON public.invitations
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS projects_select_members ON public.projects;
CREATE POLICY projects_select_members ON public.projects
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS epics_select_members ON public.epics;
CREATE POLICY epics_select_members ON public.epics
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS sprints_select_members ON public.sprints;
CREATE POLICY sprints_select_members ON public.sprints
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS tasks_select_members ON public.tasks;
CREATE POLICY tasks_select_members ON public.tasks
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS sprint_items_select_members ON public.sprint_items;
CREATE POLICY sprint_items_select_members ON public.sprint_items
  FOR SELECT TO authenticated
  USING (public.can_see_sprint(sprint_id));

DROP POLICY IF EXISTS issues_select_members ON public.issues;
CREATE POLICY issues_select_members ON public.issues
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS comments_select_members ON public.comments;
CREATE POLICY comments_select_members ON public.comments
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS time_entries_select_members ON public.time_entries;
CREATE POLICY time_entries_select_members ON public.time_entries
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS capacities_select_members ON public.capacities;
CREATE POLICY capacities_select_members ON public.capacities
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS integrations_select_members ON public.integrations;
CREATE POLICY integrations_select_members ON public.integrations
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS file_nodes_select_members ON public.file_nodes;
CREATE POLICY file_nodes_select_members ON public.file_nodes
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id));

-- schema_migrations is a system ledger — explicit deny for API roles.
DROP POLICY IF EXISTS schema_migrations_deny ON public.schema_migrations;
CREATE POLICY schema_migrations_deny ON public.schema_migrations
  FOR ALL TO authenticated, anon
  USING (false) WITH CHECK (false);

INSERT INTO schema_migrations (id) VALUES ('003_rls_policies') ON CONFLICT DO NOTHING;
