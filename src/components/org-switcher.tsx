"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { useUser } from "./user-context";
import { FloatingPortal, useFloatingDismiss } from "./floating-panel";

const ROLE_LABELS: Record<string, string> = {
  admin: "Org Admin",
  pm: "Team Lead",
  engineer: "Contributor",
  viewer: "Viewer",
};

interface Org { id: string; name: string; slug: string; orgRole: string; active: boolean }

/**
 * Active workspace in the top bar. For people in more than one organization it
 * opens a list to switch; everyone else sees the same static label as before.
 */
export function OrgSwitcher() {
  const { user, loading } = useUser();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useFloatingDismiss(open, () => setOpen(false), ref, panelRef);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetch("/api/me/org")
      .then(r => (r.ok ? r.json() : { organizations: [] }))
      .then(d => { if (alive) setOrgs(d.organizations ?? []); })
      .catch(() => {});
    return () => { alive = false; };
  }, [userId]);

  async function switchTo(org: Org) {
    if (org.active) { setOpen(false); return; }
    setSwitching(org.id);
    const res = await fetch("/api/me/org", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId: org.id }),
    });
    if (!res.ok) { setSwitching(""); return; }
    // Full reload: every cached list, team and task belongs to the old workspace,
    // and the current URL may point at a record that doesn't exist in the new one.
    window.location.assign("/home");
  }

  const canSwitch = orgs.length > 1;
  const label = (
    <>
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-[11px] font-bold text-primary-foreground">
        {(user?.tenantName || "T").charAt(0).toUpperCase()}
      </div>
      <div className="min-w-0 text-left">
        <div className="truncate text-sm font-semibold text-foreground">
          {user?.tenantName || (loading ? "Loading..." : "Workspace")}
        </div>
        {user && (
          <div className="truncate text-[11px] text-muted-foreground">
            Viewing as {ROLE_LABELS[user.role] || user.role}
            {user.isPlatformAdmin && (
              <span className="ml-1.5 inline-flex rounded bg-violet-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-600 ring-1 ring-violet-500/20">
                Admin
              </span>
            )}
          </div>
        )}
      </div>
    </>
  );

  if (!canSwitch) return <div className="flex min-w-0 items-center gap-2.5">{label}</div>;

  return (
    <div ref={ref} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Switch workspace"
        className="-mx-2 flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-1 transition-colors hover:bg-muted"
      >
        {label}
        <ChevronsUpDown size={14} className="shrink-0 text-muted-foreground" />
      </button>
      {open && (
        <FloatingPortal open={open} anchorRef={ref} panelRef={panelRef} width={256} align="left" zIndex={280}>
          <div className="w-64 overflow-hidden rounded-xl border border-border bg-card py-1 shadow-lg" role="listbox" aria-label="Workspaces">
            <div className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Workspaces</div>
            {orgs.map(org => (
              <button
                key={org.id}
                type="button"
                role="option"
                aria-selected={org.active}
                disabled={!!switching}
                onClick={() => switchTo(org)}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-60"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary text-[10px] font-bold text-primary-foreground">
                  {org.name.charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{org.name}</span>
                  <span className="block text-[11px] text-muted-foreground">{org.orgRole === "org_admin" ? "Admin" : "Member"}</span>
                </span>
                {switching === org.id
                  ? <span className="text-[11px] text-muted-foreground">Switching…</span>
                  : org.active && <Check size={14} className="shrink-0 text-[hsl(var(--amber))]" />}
              </button>
            ))}
          </div>
        </FloatingPortal>
      )}
    </div>
  );
}
