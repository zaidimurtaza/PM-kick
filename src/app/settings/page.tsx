"use client";

import { useState, useEffect } from "react";
import { LoadingState, AccessDenied, Button, Select, Label, SectionTitle, Input, Modal } from "@/components/ui";
import { PageShell } from "@/components/page-shell";
import { PAGE_META } from "@/lib/page-meta";
import { useUser } from "@/components/user-context";
import { RatesPanel } from "@/components/rates-panel";
import { LabelsPanel } from "@/components/labels-panel";
import { CalendarSettingsPanel } from "@/components/calendar/calendar-app";
import { EmailPreferencesLink } from "@/components/email-preferences";

interface Tenant { id: string; name: string; plan: string; }
interface UserRow {
  id: string; name: string; email: string;
  /** Persisted organization role — the only thing this screen can change. */
  orgRole: string;
  /** Effective app role derived from org role + team memberships (read-only). */
  role: string;
  team: string;
  pending?: boolean;
}
interface Integration { id: string; provider: string; webhookUrl: string; syncStatus: string; }

/**
 * Organization roles are the only roles stored at the workspace level. The
 * dropdown used to offer PM/Engineer/GTM as if they were assignable here; they
 * are not — PM/Engineer/Viewer are *derived* from each person's team role
 * (lead/contributor/viewer), which is set on the team, not in Settings.
 */
const ORG_ROLE_LABEL: Record<string, string> = {
  org_admin: "Org admin",
  member: "Member",
};

const ORG_ROLE_DESC: Record<string, string> = {
  org_admin: "Everything, everywhere — plus Settings, billing, and user management",
  member: "Access follows their team roles: lead → PM, contributor → Engineer, viewer → read-only",
};

const EFFECTIVE_ROLE_DESC: Record<string, string> = {
  admin: "Org admin — full access across every team",
  pm: "Lead on at least one team — can edit projects, backlog, issues, resourcing",
  engineer: "Contributor — sprint board and own issues; cannot edit project settings",
  viewer: "Read-only — no team membership above viewer",
};

export default function SettingsPage() {
  const { loading: userLoading } = useUser();
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [editingRole, setEditingRole] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [tenantName, setTenantName] = useState("");
  const [tenantPlan, setTenantPlan] = useState("");
  const [showInvite, setShowInvite] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("member");

  useEffect(() => {
    if (userLoading) return;
    fetch("/api/settings")
      .then(r => { if (r.status === 403) { setForbidden(true); throw new Error("forbidden"); } return r.json(); })
      .then(data => {
        if (data.tenant) { setTenant(data.tenant); setTenantName(data.tenant.name); setTenantPlan(data.tenant.plan); }
        if (data.users) setUsers(data.users);
        if (data.integrations) setIntegrations(data.integrations);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [userLoading]);

  function saveTenant() {
    fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tenantName, plan: tenantPlan }) })
      .then(r => { if (!r.ok) throw new Error(); return r.json(); })
      .then(t => { setTenant(t); setError(""); })
      .catch(() => setError("Failed to update workspace"));
  }

  function inviteUser() {
    if (!inviteName.trim() || !inviteEmail.trim()) { setError("Name and email required"); return; }
    fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: inviteName, email: inviteEmail, orgRole: inviteRole }) })
      .then(r => { if (!r.ok) return r.json().then(e => { throw new Error(e.error); }); return r.json(); })
      .then(u => { setUsers(prev => [...prev, u]); setShowInvite(false); setInviteName(""); setInviteEmail(""); setError(""); })
      .catch(e => setError(e.message));
  }

  /** Persists the organization role and adopts the server's recomputed row. */
  function updateOrgRole(userId: string, orgRole: string) {
    fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId, orgRole }) })
      .then(r => { if (!r.ok) return r.json().then(e => { throw new Error(e.error || "Failed to update role"); }); return r.json(); })
      .then((updated: UserRow) => {
        setUsers(prev => prev.map(u => (u.id === userId ? { ...u, ...updated } : u)));
        setEditingRole(null);
        setError("");
      })
      .catch(e => setError(e instanceof Error ? e.message : "Failed to update role"));
  }

  if (userLoading || loading) return <LoadingState />;
  if (forbidden) return <AccessDenied />;

  return (
    <PageShell meta={PAGE_META.settings} contentClassName="max-w-3xl">
      {error && <div className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      <section className="mb-8">
        <SectionTitle>Workspace</SectionTitle>
        <div className="rounded-xl border border-border bg-card p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div><Label>Name</Label><Input value={tenantName} onChange={setTenantName} /></div>
            <div><Label>Plan</Label><Select value={tenantPlan} onChange={setTenantPlan}><option value="Starter">Starter</option><option value="Growth">Growth</option><option value="Enterprise">Enterprise</option></Select></div>
            <div className="col-span-full"><Label>Workspace ID</Label><p className="font-mono text-sm text-muted-foreground">{tenant?.id}</p></div>
          </div>
          <Button className="mt-4" size="sm" onClick={saveTenant}>Save workspace</Button>
        </div>
      </section>

      <RatesPanel />

      <LabelsPanel />

      <section className="mb-8">
        <SectionTitle>Calendar</SectionTitle>
        <CalendarSettingsPanel />
      </section>

      <EmailPreferencesLink />

      <section className="mb-8">
        <SectionTitle action={<Button size="sm" onClick={() => setShowInvite(true)}>+ Invite user</Button>}>Users & roles</SectionTitle>
        <p className="mb-3 text-xs text-muted-foreground">
          Click an org role to change it. Org role is the only role stored here —
          PM / Engineer / Viewer are derived from each person&apos;s team role and are changed on the team.
        </p>
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <table className="w-full">
            <thead>
              <tr className="border-b border-border bg-muted/30 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Teams</th>
                <th className="px-4 py-3">Org role</th>
                <th className="px-4 py-3">Effective access</th>
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id} className="border-b border-border/60">
                  <td className="px-4 py-3 text-sm font-medium">
                    {u.name}
                    {u.pending && <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">Invited</span>}
                  </td>
                  <td className="px-4 py-3 text-sm text-muted-foreground">{u.email}</td>
                  <td className="px-4 py-3 text-sm text-muted-foreground">{u.team || "—"}</td>
                  <td className="px-4 py-3">
                    {editingRole === u.id && !u.pending ? (
                      <Select value={u.orgRole} onChange={orgRole => updateOrgRole(u.id, orgRole)}>
                        <option value="member">Member</option>
                        <option value="org_admin">Org admin</option>
                      </Select>
                    ) : (
                      <button
                        onClick={() => { if (!u.pending) setEditingRole(u.id); }}
                        disabled={u.pending}
                        className="rounded-md bg-muted px-2 py-1 text-xs font-medium text-foreground hover:bg-muted/80 disabled:opacity-50"
                        title={ORG_ROLE_DESC[u.orgRole]}
                      >
                        {ORG_ROLE_LABEL[u.orgRole] ?? u.orgRole}
                      </button>
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm capitalize text-muted-foreground" title={EFFECTIVE_ROLE_DESC[u.role]}>
                    {u.role}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 space-y-1">
          {Object.entries(ORG_ROLE_DESC).map(([role, desc]) => (
            <p key={role} className="text-[11px] text-muted-foreground">
              <span className="font-semibold text-foreground">{ORG_ROLE_LABEL[role]}:</span> {desc}
            </p>
          ))}
        </div>
      </section>

      {showInvite && (
        <Modal open title="Invite teammate" onClose={() => setShowInvite(false)}>
          <div className="space-y-4">
            <div><Label>Name</Label><Input value={inviteName} onChange={setInviteName} placeholder="Full name" /></div>
            <div><Label>Email</Label><Input type="email" name="invite-email" autoComplete="off" value={inviteEmail} onChange={setInviteEmail} placeholder="name@company.com" /></div>
            <div>
              <Label>Org role</Label>
              <Select value={inviteRole} onChange={setInviteRole}>
                <option value="member">Member</option>
                <option value="org_admin">Org admin</option>
              </Select>
              <p className="mt-1 text-[11px] text-muted-foreground">Add them to a team from People to give PM or Engineer access.</p>
            </div>
            <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setShowInvite(false)}>Cancel</Button><Button onClick={inviteUser}>Send invite</Button></div>
          </div>
        </Modal>
      )}

      {integrations.length > 0 && (
        <section>
          <SectionTitle>Integrations</SectionTitle>
          {/* No sync engine exists: nothing reads or writes these providers. The
              toggle used to flip a stored string and call it "connected", which
              read as a working integration. Show the configured endpoints, but
              state plainly that they are inactive. */}
          <p className="mb-3 text-xs text-muted-foreground">
            Not available yet. These endpoints are recorded for a future release — Pulse does not sync
            with Jira, Linear or GitHub today, and nothing here sends or receives data.
          </p>
          <div className="space-y-3">
            {integrations.map(i => (
              <div key={i.id} className="flex items-center justify-between rounded-xl border border-border bg-card p-4 opacity-70">
                <div>
                  <h3 className="text-sm font-semibold">{i.provider}</h3>
                  <p className="mt-0.5 font-mono text-xs text-muted-foreground">{i.webhookUrl}</p>
                </div>
                <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                  Unavailable
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </PageShell>
  );
}
