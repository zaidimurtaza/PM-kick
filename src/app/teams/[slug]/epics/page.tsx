"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import { LoadingState, AccessDenied, Button } from "@/components/ui";
import { CreateDialog, DialogTitleInput, PropertyPill } from "@/components/create-dialog";
import { RichEditor } from "@/components/rich-editor";
import { Rows3, Boxes, Layers, Wallet, CheckCircle2, Flag } from "lucide-react";
import { teamBasePath } from "@/lib/team-utils";
import type { Lane } from "@/lib/types";
import {
  ListCard, ListSection, ListEmpty, ProgressBar, LaneBadge, EpicStatusBadge,
  StatChip, excerptText, stripMarkdown, formatBudget, CardExcerpt,
} from "@/components/pm-list-cards";
import { BUDGET_PENDING_TOOLTIP, projectLinkTooltip } from "@/lib/badge-tooltips";
import { cn } from "@/lib/utils";

interface EpicRow {
  id: string; title: string; status: string; description: string; lane: string;
  budgetAllocated: number | null; actualSpend: number; remaining: number | null;
  taskCount: number; doneCount: number; approvedByName: string | null; projectName: string | null;
}
interface ProjectOption { id: string; name: string }

const LANE_ORDER: Lane[] = ["now", "next", "later"];
const LANE_META: Record<Lane, { title: string; description: string }> = {
  now: { title: "Now", description: "Committed work — actively shaping and delivering" },
  next: { title: "Next", description: "Queued up after current priorities" },
  later: { title: "Later", description: "Exploratory or deferred initiatives" },
};

export default function TeamEpicsPage() {
  const { slug } = useParams<{ slug: string }>();
  const [team, setTeam] = useState<{ name: string } | null>(null);
  const [epics, setEpics] = useState<EpicRow[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  const [showNew, setShowNew] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [lane, setLane] = useState("now");
  const [projectId, setProjectId] = useState("");
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState("");
  const [canCreate, setCanCreate] = useState(false);

  const load = useCallback(() => {
    fetch(`/api/teams/${slug}/epics`)
      .then(r => { if (r.status === 403) { setForbidden(true); throw new Error(); } return r.json(); })
      .then(d => { setTeam(d.team); setEpics(d.epics || []); setCanCreate(!!d.permissions?.canManage); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!canCreate) return;
    fetch(`/api/teams/${slug}/projects`)
      .then(r => (r.ok ? r.json() : { rows: [] }))
      .then(d => setProjects((d.rows || []).map((p: { id: string; name: string }) => ({ id: p.id, name: p.name }))))
      .catch(() => {});
  }, [slug, canCreate]);

  const stats = useMemo(() => {
    const active = epics.filter(e => e.status === "active").length;
    const budgetTotal = epics.reduce((a, e) => a + (e.budgetAllocated ?? 0), 0);
    const spendTotal = epics.reduce((a, e) => a + e.actualSpend, 0);
    const tasks = epics.reduce((a, e) => a + e.taskCount, 0);
    const done = epics.reduce((a, e) => a + e.doneCount, 0);
    return { active, budgetTotal, spendTotal, tasks, done, count: epics.length };
  }, [epics]);

  const grouped = useMemo(() => {
    const map = new Map<Lane, EpicRow[]>();
    for (const lane of LANE_ORDER) map.set(lane, []);
    for (const e of epics) {
      const key = (LANE_ORDER.includes(e.lane as Lane) ? e.lane : "later") as Lane;
      map.get(key)!.push(e);
    }
    return map;
  }, [epics]);

  async function createEpic() {
    if (!title.trim()) return;
    setCreating(true);
    setErr("");
    const res = await fetch(`/api/teams/${slug}/epics`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: title.trim(), description, lane, projectId: projectId || null }),
    });
    setCreating(false);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d.error || "Failed to create epic"); return; }
    setShowNew(false);
    setTitle(""); setDescription(""); setLane("now"); setProjectId("");
    load();
  }

  if (loading) return <LoadingState />;
  if (forbidden) return <AccessDenied />;

  return (
    <PageShell
      meta={{
        title: "Epics",
        subtitle: `${team?.name} — roadmap & budget`,
        guide: "Epics group related tasks under a theme. Each epic can hold budget, span multiple sprints, and track delivery progress.",
        steps: ["Organize by lane: Now → Next → Later", "Assign budget inside an epic", "Tasks roll up hours and cost automatically"],
      }}
      kpis={[
        { label: "Epics", value: stats.count, hint: `${stats.active} active` },
        { label: "Tasks done", value: stats.tasks > 0 ? `${Math.round((stats.done / stats.tasks) * 100)}%` : "—", hint: `${stats.done}/${stats.tasks} complete` },
        {
          label: "Budget",
          value: stats.budgetTotal > 0 ? formatBudget(stats.spendTotal) : "—",
          hint: stats.budgetTotal > 0 ? `of ${formatBudget(stats.budgetTotal)} allocated` : "Not assigned yet",
          color: stats.budgetTotal > 0 && stats.spendTotal > stats.budgetTotal ? "text-rose-600" : undefined,
        },
        { label: "Projects", value: new Set(epics.map(e => e.projectName).filter(Boolean)).size, hint: "Linked initiatives" },
      ]}
      actions={canCreate ? <Button size="sm" onClick={() => setShowNew(true)}>+ New epic</Button> : undefined}
      contentClassName="!px-6"
    >
      <div className="mx-auto max-w-6xl py-6">
        {epics.length === 0 ? (
          <ListEmpty
            title="No epics yet"
            hint={canCreate ? "Epics group tasks and track budget. Create one to start shaping your roadmap." : "Epics will appear here once your team lead adds them."}
          />
        ) : (
          <div className="space-y-8">
            {LANE_ORDER.map(laneKey => {
              const items = grouped.get(laneKey)!;
              if (items.length === 0) return null;
              const meta = LANE_META[laneKey];
              return (
                <section key={laneKey}>
                  <ListSection
                    title={meta.title}
                    count={items.length}
                    icon={Flag}
                    description={meta.description}
                  />
                  <div className={cn(
                    "grid gap-3",
                    items.length === 1 ? "max-w-xl grid-cols-1" : "lg:grid-cols-2 xl:grid-cols-3",
                  )}>
                    {items.map(e => (
                      <EpicCard key={e.id} slug={slug} epic={e} />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {canCreate && epics.length > 0 && (
          <p className="mt-6 text-center text-xs text-muted-foreground">
            Open an epic to assign budget, link sprints, and review tasks.
          </p>
        )}
      </div>

      <CreateDialog
        open={showNew}
        onClose={() => setShowNew(false)}
        context={{ label: team?.name ?? slug }}
        entity="New epic"
        error={err}
        submitLabel="Create epic"
        onSubmit={createEpic}
        submitting={creating}
        canSubmit={!!title.trim()}
        properties={
          <>
            <PropertyPill
              value={lane}
              onChange={setLane}
              options={[
                { value: "now", label: "Now" },
                { value: "next", label: "Next" },
                { value: "later", label: "Later" },
              ]}
              placeholder="Lane"
              icon={<Rows3 size={13} />}
            />
            <PropertyPill
              value={projectId}
              onChange={setProjectId}
              options={[{ value: "", label: "No project" }, ...projects.map(p => ({ value: p.id, label: p.name }))]}
              placeholder="Project"
              icon={<Boxes size={13} />}
            />
          </>
        }
      >
        <DialogTitleInput value={title} onChange={setTitle} placeholder="Epic title" onSubmit={createEpic} />
        <RichEditor value={description} onChange={setDescription} minHeight={120} placeholder="Scope, outcomes, context…" bare />
      </CreateDialog>
    </PageShell>
  );
}

function EpicCard({ slug, epic: e }: { slug: string; epic: EpicRow }) {
  const pct = e.taskCount > 0 ? e.doneCount / e.taskCount : 0;
  const descFull = stripMarkdown(e.description || "");
  const descPreview = excerptText(e.description || "", 160);
  const budgetPct = e.budgetAllocated && e.budgetAllocated > 0
    ? Math.min(Math.round((e.actualSpend / e.budgetAllocated) * 100), 100)
    : 0;
  const overBudget = e.remaining != null && e.remaining < 0;
  const budgetTone = overBudget ? "rose" : budgetPct > 90 ? "amber" : "accent";

  return (
    <ListCard href={`${teamBasePath(slug)}/epics/${e.id}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="truncate text-sm font-semibold text-foreground group-hover:text-accent">{e.title}</h3>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <EpicStatusBadge status={e.status} />
            <LaneBadge lane={e.lane} />
            {e.projectName && (
              <span title={projectLinkTooltip(e.projectName)} className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                <Boxes size={10} />
                {e.projectName}
              </span>
            )}
          </div>
        </div>
        <div className="shrink-0 text-right">
          {e.budgetAllocated != null ? (
            <>
              <p className="text-sm font-semibold tabular-nums text-foreground">{formatBudget(e.actualSpend)}</p>
              <p className="text-[11px] tabular-nums text-muted-foreground">of {formatBudget(e.budgetAllocated)}</p>
            </>
          ) : (
            <span title={BUDGET_PENDING_TOOLTIP} className="inline-flex items-center gap-1 rounded-md border border-dashed border-border px-2 py-1 text-[10px] font-medium text-muted-foreground">
              <Wallet size={10} /> Budget pending
            </span>
          )}
        </div>
      </div>

      {descPreview ? (
        <CardExcerpt text={descPreview} title={descFull || undefined} />
      ) : null}

      <div className="mt-3 space-y-2.5">
        <div>
          <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Tasks</span>
            <span className="tabular-nums">{e.doneCount}/{e.taskCount} done</span>
          </div>
          <ProgressBar value={e.doneCount} max={Math.max(e.taskCount, 1)} tone={pct >= 1 ? "emerald" : "emerald"} />
        </div>
        {e.budgetAllocated != null && e.budgetAllocated > 0 && (
          <div>
            <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Budget used</span>
              {e.remaining != null && (
                <span className={overBudget ? "font-medium text-rose-600" : "tabular-nums"}>
                  {overBudget ? `${formatBudget(Math.abs(e.remaining))} over` : `${formatBudget(e.remaining)} left`}
                </span>
              )}
            </div>
            <ProgressBar value={e.actualSpend} max={e.budgetAllocated} tone={budgetTone} />
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-border/60 pt-3">
        <StatChip icon={Layers} label="tasks" value={e.taskCount} />
        {e.approvedByName && (
          <span className="text-[11px] text-muted-foreground">
            Approved by <span className="font-medium text-foreground">{e.approvedByName}</span>
          </span>
        )}
        {e.status === "done" && (
          <StatChip icon={CheckCircle2} label="complete" value={`${Math.round(pct * 100)}%`} />
        )}
      </div>
    </ListCard>
  );
}
