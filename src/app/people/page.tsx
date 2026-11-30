"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Copy, Check, Mail, Ban } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { LoadingState, AccessDenied, Button, Input, Select } from "@/components/ui";
import { PAGE_META } from "@/lib/page-meta";
import { useUser } from "@/components/user-context";
import { useConfirm } from "@/components/app-dialogs";
import { ManageMemberModal } from "@/components/manage-member";

interface PersonRow {
  id: string; name: string; role: string; team: string;
  utilization: number; issueCount: number; storyCount: number;
}
interface Invite {
  id: string; email: string; org_role: string; status: string; token: string; created_at: string;
}
interface TeamOption { id: string; name: string; slug: string }

export default function PeoplePage() {
  const { user } = useUser();
  const { confirm, ConfirmDialog } = useConfirm();
  const isAdmin = user?.orgRole === "org_admin" || user?.role === "admin";

  const [rows, setRows] = useState<PersonRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  const [invites, setInvites] = useState<Invite[]>([]);
  const [teams, setTeams] = useState<TeamOption[]>([]);
  const [email, setEmail] = useState("");
  const [orgRole, setOrgRole] = useState("member");
  const [teamId, setTeamId] = useState("");
  const [teamRole, setTeamRole] = useState("contributor");
  const [sending, setSending] = useState(false);
  const [inviteErr, setInviteErr] = useState("");
  const [inviteMsg, setInviteMsg] = useState("");
  const [copied, setCopied] = useState("");
  const [resendingId, setResendingId] = useState("");
  const [revokingId, setRevokingId] = useState("");
  const [manageId, setManageId] = useState<string | null>(null);

  const refreshRows = useCallback(() => {
    fetch("/api/team").then(r => (r.ok ? r.json() : { rows: [] })).then(d => setRows(d.rows || [])).catch(() => {});
  }, []);

  useEffect(() => {
    fetch("/api/team")
      .then(r => { if (r.status === 403) { setForbidden(true); throw new Error(); } return r.json(); })
      .then(d => setRows(d.rows || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const loadInvites = useCallback(() => {
    fetch("/api/invitations")
      .then(r => (r.ok ? r.json() : { invitations: [] }))
      .then(d => setInvites(d.invitations || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    loadInvites();
    fetch("/api/teams")
      .then(r => (r.ok ? r.json() : { teams: [] }))
      .then(d => setTeams(d.teams || []))
      .catch(() => {});
  }, [isAdmin, loadInvites]);

  const inviteUrlFor = (token: string) =>
    typeof window !== "undefined" ? `${window.location.origin}/invite/${token}` : `/invite/${token}`;

  async function copyLink(token: string) {
    try {
      await navigator.clipboard.writeText(inviteUrlFor(token));
      setCopied(token);
      setTimeout(() => setCopied(""), 1500);
    } catch { /* clipboard unavailable */ }
  }

  async function sendInvite(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setInviteErr("");
    setInviteMsg("");
    const teamRoles = teamId ? [{ teamId, role: teamRole }] : [];
    const res = await fetch("/api/invitations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.trim(), orgRole, teamRoles }),
    });
    setSending(false);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setInviteErr(d.error || "Failed to create invitation");
      return;
    }
    const inv = d.invitation ?? {};
    setInviteMsg(
      inv.emailSent
        ? `Invitation emailed to ${inv.email}.`
        : inv.emailSkipped
          ? `Invitation created for ${inv.email}. Email isn't configured — copy the link below to share it.`
          : `Invitation created for ${inv.email}, but the email failed${inv.emailError ? ` (${inv.emailError})` : ""}. Copy the link below to share it.`,
    );
    setEmail("");
    setTeamId("");
    loadInvites();
  }

  async function resendInvite(id: string) {
    setResendingId(id);
    setInviteErr("");
    setInviteMsg("");
    const res = await fetch("/api/invitations/resend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    setResendingId("");
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setInviteErr(d.error || "Failed to resend email");
      return;
    }
    setInviteMsg("Invitation email re-sent.");
  }

  /**
   * Revokes a pending invitation so its link and token stop working. There was
   * previously no way to take back an invite sent to the wrong address.
   * @param {string} id - Invitation id
   * @param {string} inviteEmail - Address, for the confirmation prompt
   */
  async function revokeInvite(id: string, inviteEmail: string) {
    const ok = await confirm({
      title: "Revoke invitation",
      description: `Revoke the invitation for ${inviteEmail}? Their link will stop working.`,
      confirmLabel: "Revoke",
      variant: "danger",
    });
    if (!ok) return;
    setRevokingId(id);
    setInviteErr("");
    setInviteMsg("");
    const res = await fetch(`/api/invitations/${id}`, { method: "DELETE" });
    setRevokingId("");
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setInviteErr(d.error || "Failed to revoke invitation");
      return;
    }
    setInviteMsg(`Invitation for ${inviteEmail} revoked.`);
    // The list only returns pending invites, so the revoked row drops out.
    setInvites(prev => prev.filter(i => i.id !== id));
  }

  if (loading) return <LoadingState />;
  if (forbidden) return <AccessDenied />;

  return (
    <>
    <PageShell meta={PAGE_META.people}>
      {isAdmin && (
        <section className="mb-6 mt-4 rounded-xl border border-border bg-card p-5">
          <div className="flex items-center gap-2">
            <Mail size={16} className="text-accent" />
            <h2 className="text-sm font-semibold text-foreground">Invite people</h2>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Create an invite, then send the person the link. They sign in with the same email to join.
          </p>

          <form onSubmit={sendInvite} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="lg:col-span-2">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Email</span>
              <Input type="email" autoComplete="off" name="invite-email" value={email} onChange={setEmail} placeholder="teammate@company.com" />
            </div>
            <div>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Org role</span>
              <Select value={orgRole} onChange={setOrgRole} className="w-full">
                <option value="member">Member</option>
                <option value="org_admin">Org admin</option>
              </Select>
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={sending || !email.trim()} className="w-full">
                {sending ? "Creating…" : "Create invite"}
              </Button>
            </div>
            <div>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Team (optional)</span>
              <Select value={teamId} onChange={setTeamId} className="w-full">
                <option value="">No team</option>
                {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </div>
            <div>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Team role</span>
              <Select value={teamRole} onChange={setTeamRole} className="w-full">
                <option value="lead">Lead</option>
                <option value="contributor">Contributor</option>
                <option value="viewer">Viewer</option>
              </Select>
            </div>
          </form>
          {inviteErr && <p className="mt-3 text-sm text-red-600">{inviteErr}</p>}
          {inviteMsg && <p className="mt-3 text-sm text-emerald-600">{inviteMsg}</p>}

          {invites.length > 0 && (
            <div className="mt-5">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Pending invitations
              </p>
              <ul className="divide-y divide-border rounded-lg border border-border">
                {invites.map(inv => (
                  <li key={inv.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{inv.email}</p>
                      <p className="text-xs capitalize text-muted-foreground">
                        {inv.org_role.replace("_", " ")} · {inv.status}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Button variant="ghost" size="sm" onClick={() => resendInvite(inv.id)} disabled={resendingId === inv.id}>
                        <Mail size={13} /> {resendingId === inv.id ? "Sending…" : "Resend"}
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => copyLink(inv.token)}>
                        {copied === inv.token ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy link</>}
                      </Button>
                      <Button variant="danger" size="sm" onClick={() => revokeInvite(inv.id, inv.email)} disabled={revokingId === inv.id}>
                        <Ban size={13} /> {revokingId === inv.id ? "Revoking…" : "Revoke"}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <div className="divide-y divide-border py-2">
        {rows.length === 0 && (
          <p className="py-6 text-sm text-muted-foreground">No team members yet. Invite people above to get started.</p>
        )}
        {rows.map(p => (
          <div key={p.id} className="flex items-center justify-between gap-3 py-3">
            <Link href={`/team/${p.id}`} className="min-w-0 flex-1 rounded-md py-0.5 hover:bg-muted/30">
              <p className="truncate text-sm font-medium">{p.name}</p>
              <p className="truncate text-xs capitalize text-muted-foreground">{p.role}{p.team ? ` · ${p.team}` : " · no team"}</p>
            </Link>
            <div className="shrink-0 text-right text-xs text-muted-foreground">
              <p>{p.utilization}% load</p>
              <p>{p.storyCount} open tasks</p>
            </div>
            {isAdmin && (
              <Button variant="secondary" size="sm" onClick={() => setManageId(p.id)}>Manage</Button>
            )}
          </div>
        ))}
      </div>
    </PageShell>
    <ConfirmDialog />
    {manageId && (
      <ManageMemberModal
        userId={manageId}
        allTeams={teams}
        canEditOrgRole={isAdmin}
        onClose={() => setManageId(null)}
        onChanged={refreshRows}
      />
    )}
    </>
  );
}
