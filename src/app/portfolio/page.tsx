"use client";

import { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Select, HealthBadge, Avatar, LoadingState, AccessDenied, EmptyState, Pagination, Button } from "@/components/ui";
import { PageShell, FilterField } from "@/components/page-shell";
import { PlanContextBar } from "@/components/plan-context-bar";
import { PAGE_META } from "@/lib/page-meta";
import { useUser } from "@/components/user-context";
import { X } from "lucide-react";

interface ProjectRow {
  id: string; name: string; status: string; healthColor: string;
  ownerName: string; ownerInitials: string; targetDate: string | null; startDate?: string;
  description?: string; teamName: string; teamSlug: string;
  epicCount: number; progress: number; dependencyNames: string[];
}

function PortfolioPageInner() {
  const searchParams = useSearchParams();
  const { user, loading: userLoading } = useUser();
  const healthParam = searchParams.get("health") || "";
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [healthFilter, setHealthFilter] = useState(healthParam);
  const [ownerFilter, setOwnerFilter] = useState("");
  const [owners, setOwners] = useState<{id: string; name: string}[]>([]);
  const [healthSummary, setHealthSummary] = useState({ onTrack: 0, atRisk: 0, blocked: 0, total: 0 });
  const [drawer, setDrawer] = useState<ProjectRow | null>(null);
  // Which request the rows on screen belong to; compared against the request the
  // current filters describe to derive `loading` during render.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const pageSize = 12;

  // The KPI tiles link to /portfolio?health=…; adopt the param when it changes
  // (React's "adjust state while rendering" pattern) instead of syncing in an
  // effect. The Select can still override it without touching the URL.
  const [appliedHealthParam, setAppliedHealthParam] = useState(healthParam);
  if (healthParam && healthParam !== appliedHealthParam) {
    setAppliedHealthParam(healthParam);
    setHealthFilter(healthParam);
  }

  useEffect(() => {
    if (userLoading) return;
    fetch("/api/users")
      .then(r => r.json())
      .then(data => {
        if (data.users) {
          const tenantUsers = data.users.filter((u: { tenantId: string; role: string }) => u.tenantId === user?.tenantId && (u.role === "pm" || u.role === "admin"));
          setOwners(tenantUsers.map((u: { id: string; name: string }) => ({ id: u.id, name: u.name })));
        }
      });
  }, [userLoading, user]);

  const params = new URLSearchParams();
  if (healthFilter) params.set("health", healthFilter);
  if (ownerFilter) params.set("ownerId", ownerFilter);
  params.set("page", String(page));
  params.set("pageSize", String(pageSize));
  const queryString = params.toString();
  // `null` until there is a signed-in user — nothing is fetched before that.
  const fetchKey = userLoading || !user ? null : queryString;
  const loading = fetchKey === null || loadedKey !== fetchKey;

  useEffect(() => {
    if (fetchKey === null) return;
    const controller = new AbortController();
    fetch(`/api/portfolio?${queryString}`, { signal: controller.signal })
      .then(r => { if (r.status === 403) throw new Error("forbidden"); return r.json(); })
      .then(data => {
        setError(null);
        if (data.rows) { setProjects(data.rows); setTotal(data.total); }
        if (data.healthSummary) setHealthSummary(data.healthSummary);
      })
      .catch(e => { if (e.message === "forbidden") setError("forbidden"); })
      .finally(() => { if (!controller.signal.aborted) setLoadedKey(fetchKey); });
    return () => controller.abort();
  }, [fetchKey, queryString]);

  if (userLoading || loading) return <LoadingState />;
  if (error === "forbidden") return <AccessDenied />;

  const meta = PAGE_META.portfolio;
  const totalPages = Math.ceil(total / pageSize);

  return (
    <PageShell
      meta={meta}
      kpis={[
        { label: "Total projects", value: healthSummary.total, hint: "Active in portfolio" },
        { label: "On track", value: healthSummary.onTrack, color: "text-emerald-600", hint: "Green health", href: "/portfolio?health=green" },
        { label: "At risk", value: healthSummary.atRisk, color: "text-amber-600", hint: "Needs attention", href: "/portfolio?health=amber" },
        { label: "Blocked", value: healthSummary.blocked, color: "text-red-600", hint: "Has blockers", href: "/portfolio?health=red" },
      ]}
      filterBar={
        <div className="flex flex-wrap items-center gap-4 border-b border-border bg-card/60 px-6 py-3">
          <FilterField label="Health">
            <Select value={healthFilter} onChange={v => { setHealthFilter(v); setPage(1); }}>
              <option value="">All projects</option>
              <option value="green">On track</option>
              <option value="amber">At risk</option>
              <option value="red">Blocked</option>
            </Select>
          </FilterField>
          <FilterField label="Owner">
            <Select value={ownerFilter} onChange={v => { setOwnerFilter(v); setPage(1); }}>
              <option value="">All owners</option>
              {owners.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            </Select>
          </FilterField>
        </div>
      }
    >
      <PlanContextBar variant="portfolio" teamSlug={user?.team?.toLowerCase()} />
      {projects.length === 0 ? (
        <EmptyState title="No projects match" message="Try clearing filters or check that projects exist in this workspace." />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {projects.map(p => (
              <button
                key={p.id}
                type="button"
                onClick={() => setDrawer(p)}
                className="card-surface-interactive group block w-full p-5 text-left"
              >
                <div className="mb-3 flex items-start justify-between gap-2">
                  <h3 className="text-[15px] font-semibold leading-snug text-foreground group-hover:ai-gradient-text">{p.name}</h3>
                  <HealthBadge color={p.healthColor} />
                </div>
                <div className="mb-3 flex items-center gap-2">
                  <Avatar initials={p.ownerInitials} />
                  <div>
                    <div className="text-xs font-medium text-foreground">{p.ownerName}</div>
                    <div className="text-[11px] text-muted-foreground">Owner</div>
                  </div>
                </div>
                <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
                  <span>{p.teamName}</span>
                  <span>{p.epicCount} epics</span>
                  <span>{p.targetDate ? `Due ${new Date(p.targetDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}` : "No target"}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted/60">
                  <div
                    className={`h-full rounded-full transition-all ${p.progress >= 75 ? "bg-gradient-to-r from-emerald-400 to-emerald-600" : p.progress >= 40 ? "bg-gradient-to-r from-amber-400 to-amber-600" : "bg-gradient-to-r from-violet-400/50 to-cyan-400/50"}`}
                    style={{ width: `${p.progress}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">{p.progress}% stories done</span>
                  <span className="font-medium ai-gradient-text opacity-0 transition-opacity group-hover:opacity-100">View details</span>
                </div>
                {p.dependencyNames.length > 0 && (
                  <div className="mt-2 text-[11px] text-red-600">Blocked by {p.dependencyNames.length} project{p.dependencyNames.length > 1 ? "s" : ""}</div>
                )}
              </button>
            ))}
          </div>
          <Pagination page={page} totalPages={totalPages} onPage={setPage} />
        </>
      )}

      {drawer && (
        <>
          <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm" onClick={() => setDrawer(null)} />
          <aside className="fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col glass-panel shadow-[var(--glow-accent)]">
            <div className="flex items-start justify-between border-b border-border px-5 py-4">
              <div>
                <h2 className="text-lg font-semibold text-foreground">{drawer.name}</h2>
                <div className="mt-1 flex items-center gap-2">
                  <HealthBadge color={drawer.healthColor} />
                  <span className="text-xs capitalize text-muted-foreground">{drawer.status.replace("_", " ")}</span>
                </div>
              </div>
              <button onClick={() => setDrawer(null)} className="rounded-md p-1 text-muted-foreground hover:bg-muted" aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">
              <div className="mb-4 flex items-center gap-2">
                <Avatar initials={drawer.ownerInitials} />
                <div>
                  <div className="text-sm font-medium">{drawer.ownerName}</div>
                  <div className="text-xs text-muted-foreground">Project owner</div>
                </div>
              </div>
              <div className="mb-4 grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg border border-border p-3">
                  <div className="text-[11px] uppercase text-muted-foreground">Team</div>
                  <div className="mt-1 font-medium">{drawer.teamName}</div>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <div className="text-[11px] uppercase text-muted-foreground">Progress</div>
                  <div className="mt-1 font-medium">{drawer.progress}% done</div>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <div className="text-[11px] uppercase text-muted-foreground">Target date</div>
                  <div className="mt-1 font-medium">{drawer.targetDate ? new Date(drawer.targetDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "Not set"}</div>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <div className="text-[11px] uppercase text-muted-foreground">Epics</div>
                  <div className="mt-1 font-medium">{drawer.epicCount}</div>
                </div>
              </div>
              {drawer.description && (
                <p className="mb-4 text-sm text-muted-foreground">{drawer.description}</p>
              )}
              {drawer.dependencyNames.length > 0 && (
                <div className="mb-4">
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Dependencies</h3>
                  <ul className="space-y-1">
                    {drawer.dependencyNames.map(name => (
                      <li key={name} className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                        Blocked by: {name}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <div className="flex gap-2 border-t border-border px-5 py-4">
              <Link href={`/projects/${drawer.id}`} className="flex-1">
                <Button className="w-full">Open full project</Button>
              </Link>
              {drawer.teamSlug && (
                <Link href={`/teams/${drawer.teamSlug}/tasks`} className="flex-1">
                  <Button variant="secondary" className="w-full">Team tasks</Button>
                </Link>
              )}
            </div>
          </aside>
        </>
      )}
    </PageShell>
  );
}

export default function PortfolioPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <PortfolioPageInner />
    </Suspense>
  );
}
