"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Modal, Button, Select, LoadingState } from "@/components/ui";
import { UserAvatar } from "@/components/pm-badges";

interface TeamOption { id: string; name: string; slug: string }
interface MemberData {
  userId: string; name: string; email: string; orgRole: string;
  teams: { teamId: string; teamName: string; teamSlug: string; role: string }[];
}

/**
 * Admin panel for one person: change their org role and add/remove/retitle their
 * team memberships. Closes the long-standing gap where a member invited with no
 * team could never be added to one afterward.
 */
export function ManageMemberModal({ userId, allTeams, canEditOrgRole, onClose, onChanged }: {
  userId: string;
  allTeams: TeamOption[];
  canEditOrgRole: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [data, setData] = useState<MemberData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [addTeamId, setAddTeamId] = useState("");
  const [addRole, setAddRole] = useState("contributor");

  async function load() {
    const res = await fetch(`/api/members/${userId}`);
    if (!res.ok) { setError("Could not load this member."); return; }
    const d = await res.json();
    setData(d);
    setError("");
  }

  // Inline fetch (state set only after the await, never synchronously in the
  // effect body) so the hooks linter is satisfied.
  useEffect(() => {
    let alive = true;
    (async () => {
      const res = await fetch(`/api/members/${userId}`);
      if (!alive) return;
      if (!res.ok) { setError("Could not load this member."); return; }
      const d = await res.json();
      if (alive) { setData(d); setError(""); }
    })();
    return () => { alive = false; };
  }, [userId]);

  async function run(fn: () => Promise<Response>) {
    setBusy(true); setError("");
    const res = await fn();
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "That change could not be saved.");
      setBusy(false);
      return false;
    }
    await load();
    onChanged();
    setBusy(false);
    return true;
  }

  const setOrgRole = (orgRole: string) => run(() =>
    fetch(`/api/members/${userId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orgRole }) }));

  const setTeamRole = (slug: string, role: string) => run(() =>
    fetch(`/api/teams/${slug}/members`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId, role }) }));

  const removeTeam = (slug: string) => run(() =>
    fetch(`/api/teams/${slug}/members/${userId}`, { method: "DELETE" }));

  async function addToTeam() {
    const team = allTeams.find(t => t.id === addTeamId);
    if (!team) return;
    const ok = await setTeamRole(team.slug, addRole);
    if (ok) setAddTeamId("");
  }

  const joinedIds = new Set((data?.teams ?? []).map(t => t.teamId));
  const available = allTeams.filter(t => !joinedIds.has(t.id));

  return (
    <Modal open onClose={onClose} title="Manage member" size="md">
      {!data ? (
        <LoadingState />
      ) : (
        <div className="space-y-5">
          <div className="flex items-center gap-3">
            <UserAvatar name={data.name} userId={data.userId} size="md" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{data.name}</p>
              <p className="truncate text-xs text-muted-foreground">{data.email}</p>
            </div>
          </div>

          {/* Org role */}
          <div>
            <p className="mb-1 text-xs font-medium text-muted-foreground">Organization role</p>
            {canEditOrgRole ? (
              <Select value={data.orgRole} onChange={v => setOrgRole(v)} className="w-full">
                <option value="member">Member</option>
                <option value="org_admin">Org admin</option>
              </Select>
            ) : (
              <p className="text-sm capitalize text-foreground">{data.orgRole.replace("_", " ")}</p>
            )}
          </div>

          {/* Teams */}
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Teams</p>
            {data.teams.length === 0 ? (
              <p className="mb-2 rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                Not on any team yet — add one below so they can contribute.
              </p>
            ) : (
              <ul className="mb-2 divide-y divide-border rounded-lg border border-border">
                {data.teams.map(t => (
                  <li key={t.teamId} className="flex items-center justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 flex-1 truncate text-sm text-foreground">{t.teamName}</span>
                    <Select value={t.role} onChange={v => setTeamRole(t.teamSlug, v)} className="w-32">
                      <option value="lead">Lead</option>
                      <option value="contributor">Contributor</option>
                      <option value="viewer">Viewer</option>
                    </Select>
                    <button
                      type="button"
                      onClick={() => removeTeam(t.teamSlug)}
                      disabled={busy}
                      className="rounded-md p-1 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-500 disabled:opacity-40"
                      aria-label={`Remove from ${t.teamName}`}
                    >
                      <X size={15} />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {available.length > 0 && (
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Select value={addTeamId} onChange={setAddTeamId} className="w-full">
                    <option value="">Add to team…</option>
                    {available.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </Select>
                </div>
                <Select value={addRole} onChange={setAddRole} className="w-32">
                  <option value="lead">Lead</option>
                  <option value="contributor">Contributor</option>
                  <option value="viewer">Viewer</option>
                </Select>
                <Button size="sm" onClick={addToTeam} disabled={busy || !addTeamId}>Add</Button>
              </div>
            )}
          </div>

          {error && <p className="text-sm text-rose-500">{error}</p>}
        </div>
      )}
    </Modal>
  );
}
