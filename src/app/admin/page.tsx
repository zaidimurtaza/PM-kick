"use client";

import { useCallback, useEffect, useState } from "react";
import { Shield, Building2, Layers, Loader2, Save } from "lucide-react";
import { useUser } from "@/components/user-context";
import { AccessDenied, LoadingState, Button, Input, Select, Label } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { BillingStatus, PlanTier, PlatformOrgSummary } from "@/lib/billing/types";

type Tab = "orgs" | "plans";

function fmtLimit(n: number | null): string {
  return n == null ? "∞" : n.toLocaleString();
}

function usagePct(used: number, max: number | null): number | null {
  if (max == null || max === 0) return null;
  return Math.min(100, Math.round((used / max) * 100));
}

function UsageBar({ used, max, label }: { used: number; max: number | null; label: string }) {
  const pct = usagePct(used, max);
  const hot = pct != null && pct >= 90;
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-[11px] text-muted-foreground">
        <span>{label}</span>
        <span className="tabular-nums">{used.toLocaleString()} / {fmtLimit(max)}</span>
      </div>
      {pct != null && (
        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className={cn("h-full rounded-full transition-all", hot ? "bg-red-500" : "bg-[hsl(var(--amber))]")}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
  );
}

function StatusPill({ status, paid }: { status: BillingStatus; paid: boolean }) {
  const tone = status === "suspended" ? "bg-red-500/10 text-red-700 ring-red-500/20"
    : paid ? "bg-emerald-500/10 text-emerald-800 ring-emerald-500/25"
      : status === "trial" ? "bg-blue-500/10 text-blue-800 ring-blue-500/20"
        : "bg-muted text-muted-foreground ring-border";
  return (
    <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1", tone)}>
      {paid ? "Paid" : status}
    </span>
  );
}

/**
 * Platform super-admin console — org billing, overrides, and plan tier catalog.
 * Gated by PLATFORM_ADMIN_EMAILS on the server; UI hidden unless /api/me says so.
 */
export default function PlatformAdminPage() {
  const { user, loading: userLoading } = useUser();
  const [tab, setTab] = useState<Tab>("orgs");
  const [orgs, setOrgs] = useState<PlatformOrgSummary[]>([]);
  const [tiers, setTiers] = useState<PlanTier[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [selectedOrg, setSelectedOrg] = useState<PlatformOrgSummary | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [oRes, pRes] = await Promise.all([
        fetch("/api/platform-admin/orgs"),
        fetch("/api/platform-admin/plans"),
      ]);
      if (oRes.status === 403 || pRes.status === 403) {
        setForbidden(true);
        return;
      }
      const oData = await oRes.json();
      const pData = await pRes.json();
      setOrgs(oData.orgs ?? []);
      setTiers(pData.tiers ?? []);
    } catch {
      setError("Failed to load platform data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (userLoading) return;
    if (user?.isPlatformAdmin) void load();
    else setLoading(false);
  }, [userLoading, user?.isPlatformAdmin, load]);

  async function saveOrg() {
    if (!selectedOrg) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/platform-admin/orgs/${selectedOrg.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planTierId: selectedOrg.billing.planTierId,
          billingStatus: selectedOrg.billing.billingStatus,
          isPaid: selectedOrg.billing.isPaid,
          allowOverages: selectedOrg.billing.allowOverages,
          overrideMaxMembers: selectedOrg.billing.overrideMaxMembers,
          overrideMaxTeams: selectedOrg.billing.overrideMaxTeams,
          overrideMaxProjects: selectedOrg.billing.overrideMaxProjects,
          overrideMaxAgentTokensMonthly: selectedOrg.billing.overrideMaxAgentTokensMonthly,
          overrideAgentEnabled: selectedOrg.billing.overrideAgentEnabled,
          adminNotes: selectedOrg.billing.adminNotes,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Save failed");
      const data = await res.json();
      setOrgs(prev => prev.map(o => (o.id === data.org.id ? data.org : o)));
      setSelectedOrg(data.org);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function saveTier(tier: PlanTier) {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/platform-admin/plans/${tier.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(tier),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Save failed");
      const data = await res.json();
      setTiers(prev => prev.map(t => (t.id === data.tier.id ? data.tier : t)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  if (userLoading || loading) return <LoadingState />;
  if (!user?.isPlatformAdmin || forbidden) return <AccessDenied />;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="shrink-0 border-b border-border bg-[hsl(var(--card-solid))] px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-violet-500/10 ring-1 ring-violet-500/25">
            <Shield size={20} className="text-violet-600" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-foreground">Platform Admin</h1>
            <p className="text-sm text-muted-foreground">
              Manage plans, org billing, limits, and overage overrides across all workspaces.
            </p>
          </div>
        </div>
        <div className="mt-4 flex gap-1 rounded-lg bg-muted/60 p-1 w-fit">
          {([
            { id: "orgs" as Tab, label: "Organizations", icon: Building2 },
            { id: "plans" as Tab, label: "Plan tiers", icon: Layers },
          ]).map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                tab === t.id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <t.icon size={14} /> {t.label}
            </button>
          ))}
        </div>
      </header>

      {error && (
        <div className="shrink-0 border-b border-red-200 bg-red-50 px-6 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        {tab === "orgs" && (
          <div className="mx-auto grid max-w-7xl gap-6 lg:grid-cols-[1fr_380px]">
            <div className="overflow-hidden rounded-xl border border-border bg-[hsl(var(--card-solid))] shadow-sm">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/40 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Workspace</th>
                    <th className="px-4 py-3">Plan</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Members</th>
                    <th className="px-4 py-3">Agent tokens</th>
                    <th className="px-4 py-3">Overages</th>
                  </tr>
                </thead>
                <tbody>
                  {orgs.map(org => (
                    <tr
                      key={org.id}
                      onClick={() => setSelectedOrg(org)}
                      className={cn(
                        "cursor-pointer border-b border-border/60 transition-colors hover:bg-muted/40",
                        selectedOrg?.id === org.id && "bg-[hsl(var(--amber)/0.06)]",
                      )}
                    >
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{org.name}</p>
                        <p className="text-[11px] text-muted-foreground">{org.slug}</p>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{org.limits.planTierName}</td>
                      <td className="px-4 py-3">
                        <StatusPill status={org.billing.billingStatus} paid={org.billing.isPaid} />
                      </td>
                      <td className="px-4 py-3 tabular-nums text-muted-foreground">
                        {org.usage.memberCount} / {fmtLimit(org.limits.maxMembers)}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-muted-foreground">
                        {org.usage.agentTokensThisMonth.toLocaleString()} / {fmtLimit(org.limits.maxAgentTokensMonthly)}
                      </td>
                      <td className="px-4 py-3">
                        {org.billing.allowOverages
                          ? <span className="text-[11px] font-medium text-emerald-700">Allowed</span>
                          : <span className="text-[11px] text-muted-foreground">Hard cap</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-border bg-[hsl(var(--card-solid))] p-4 shadow-sm">
              {!selectedOrg ? (
                <p className="text-sm text-muted-foreground">Select a workspace to edit billing and overrides.</p>
              ) : (
                <div className="space-y-4">
                  <div>
                    <h2 className="font-semibold text-foreground">{selectedOrg.name}</h2>
                    <p className="text-xs text-muted-foreground">{selectedOrg.id}</p>
                  </div>

                  <UsageBar used={selectedOrg.usage.memberCount} max={selectedOrg.limits.maxMembers} label="Members" />
                  <UsageBar used={selectedOrg.usage.teamCount} max={selectedOrg.limits.maxTeams} label="Teams" />
                  <UsageBar used={selectedOrg.usage.projectCount} max={selectedOrg.limits.maxProjects} label="Projects" />
                  <UsageBar used={selectedOrg.usage.agentTokensThisMonth} max={selectedOrg.limits.maxAgentTokensMonthly} label="Agent tokens (month)" />

                  <div className="space-y-3 border-t border-border pt-4">
                    <div>
                      <Label>Plan tier</Label>
                      <Select
                        value={selectedOrg.billing.planTierId}
                        onChange={v => setSelectedOrg({
                          ...selectedOrg,
                          billing: { ...selectedOrg.billing, planTierId: v },
                        })}
                      >
                        {tiers.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </Select>
                    </div>
                    <div>
                      <Label>Billing status</Label>
                      <Select
                        value={selectedOrg.billing.billingStatus}
                        onChange={v => setSelectedOrg({
                          ...selectedOrg,
                          billing: { ...selectedOrg.billing, billingStatus: v as BillingStatus },
                        })}
                      >
                        {(["free", "trial", "paid", "suspended"] as BillingStatus[]).map(s => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </Select>
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={selectedOrg.billing.isPaid}
                        onChange={e => setSelectedOrg({
                          ...selectedOrg,
                          billing: { ...selectedOrg.billing, isPaid: e.target.checked },
                        })}
                      />
                      Mark as paid customer
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={selectedOrg.billing.allowOverages}
                        onChange={e => setSelectedOrg({
                          ...selectedOrg,
                          billing: { ...selectedOrg.billing, allowOverages: e.target.checked },
                        })}
                      />
                      Allow overages (soft limits — no hard block)
                    </label>
                  </div>

                  <div className="space-y-2 border-t border-border pt-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Limit overrides</p>
                    <p className="text-[11px] text-muted-foreground">Leave blank to inherit from plan tier. Use to grant extra headroom.</p>
                    {([
                      ["overrideMaxMembers", "Max members"],
                      ["overrideMaxTeams", "Max teams"],
                      ["overrideMaxProjects", "Max projects"],
                      ["overrideMaxAgentTokensMonthly", "Agent tokens / month"],
                    ] as const).map(([key, label]) => (
                      <div key={key}>
                        <Label>{label}</Label>
                        <Input
                          type="number"
                          placeholder="Plan default"
                          value={selectedOrg.billing[key] == null ? "" : String(selectedOrg.billing[key])}
                          onChange={v => setSelectedOrg({
                            ...selectedOrg,
                            billing: {
                              ...selectedOrg.billing,
                              [key]: v === "" ? null : Number(v),
                            },
                          })}
                        />
                      </div>
                    ))}
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={selectedOrg.billing.overrideAgentEnabled ?? selectedOrg.limits.agentEnabled}
                        onChange={e => setSelectedOrg({
                          ...selectedOrg,
                          billing: { ...selectedOrg.billing, overrideAgentEnabled: e.target.checked },
                        })}
                      />
                      Agent enabled (override)
                    </label>
                    <div>
                      <Label>Admin notes</Label>
                      <textarea
                        className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                        rows={3}
                        value={selectedOrg.billing.adminNotes}
                        onChange={e => setSelectedOrg({
                          ...selectedOrg,
                          billing: { ...selectedOrg.billing, adminNotes: e.target.value },
                        })}
                      />
                    </div>
                  </div>

                  <Button onClick={saveOrg} disabled={saving} className="w-full">
                    {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                    Save workspace billing
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "plans" && (
          <div className="mx-auto grid max-w-5xl gap-4">
            {tiers.map(tier => (
              <div key={tier.id} className="rounded-xl border border-border bg-[hsl(var(--card-solid))] p-5 shadow-sm">
                <div className="mb-4 flex items-start justify-between gap-4">
                  <div>
                    <h2 className="font-semibold text-foreground">{tier.name}</h2>
                    <p className="text-sm text-muted-foreground">{tier.description}</p>
                    <p className="mt-1 font-mono text-[11px] text-muted-foreground">id: {tier.id}</p>
                  </div>
                  <Button size="sm" onClick={() => saveTier(tier)} disabled={saving}>
                    {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                    Save tier
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {([
                    ["maxMembers", "Max members"],
                    ["maxTeams", "Max teams"],
                    ["maxProjects", "Max projects"],
                    ["maxAgentTokensMonthly", "Agent tokens / mo"],
                  ] as const).map(([key, label]) => (
                    <div key={key}>
                      <Label>{label}</Label>
                      <Input
                        type="number"
                        placeholder="Unlimited"
                        value={tier[key] == null ? "" : String(tier[key])}
                        onChange={v => setTiers(prev => prev.map(t => t.id === tier.id
                          ? { ...t, [key]: v === "" ? null : Number(v) }
                          : t))}
                      />
                    </div>
                  ))}
                </div>
                <label className="mt-3 flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={tier.agentEnabled}
                    onChange={e => setTiers(prev => prev.map(t => t.id === tier.id
                      ? { ...t, agentEnabled: e.target.checked } : t))}
                  />
                  Agent enabled on this tier
                </label>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
