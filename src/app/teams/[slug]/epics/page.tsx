"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import {
  LoadingState, AccessDenied, StatusBadge, Button,
} from "@/components/ui";
import { CreateDialog, DialogTitleInput, PropertyPill } from "@/components/create-dialog";
import { RichEditor } from "@/components/rich-editor";
import { Rows3, Boxes } from "lucide-react";
import { teamBasePath } from "@/lib/team-utils";

interface EpicRow {
  id: string; title: string; status: string; description: string; lane: string;
  budgetAllocated: number | null; actualSpend: number; remaining: number | null;
  taskCount: number; doneCount: number; approvedByName: string | null; projectName: string | null;
}
interface ProjectOption { id: string; name: string }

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

  // Comes from the API: leading one team does not make you a lead of this one.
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
        subtitle: `${team?.name} — roadmap`,
        guide: "Epics group tasks and hold budget. Create tasks from the Tasks board; assign budget inside an epic.",
        steps: ["Planned → Active → Done", "Budget assigned by Finance/PM", "Actuals roll up from task hours"],
      }}
      actions={canCreate ? <Button size="sm" onClick={() => setShowNew(true)}>+ New epic</Button> : undefined}
    >
      <div className="divide-y divide-border py-2">
        {epics.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No epics yet.{canCreate ? " Click + New epic to add one." : ""}
          </p>
        )}
        {epics.map(e => {
          const pct = e.taskCount > 0 ? Math.round((e.doneCount / e.taskCount) * 100) : 0;
          const budgetPct = e.budgetAllocated && e.budgetAllocated > 0
            ? Math.min(Math.round((e.actualSpend / e.budgetAllocated) * 100), 100) : 0;
          return (
            <Link
              key={e.id}
              href={`${teamBasePath(slug)}/epics/${e.id}`}
              className="block py-3 transition-colors hover:bg-muted/30"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{e.title}</p>
                    <StatusBadge status={e.status} />
                    <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium capitalize text-muted-foreground">{e.lane}</span>
                    {e.projectName && <span className="text-[11px] text-muted-foreground">· {e.projectName}</span>}
                  </div>
                  {e.description?.trim() && <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">{e.description}</p>}
                </div>
                <div className="shrink-0 text-right text-xs">
                  {e.budgetAllocated != null ? (
                    <>
                      <p className="font-medium tabular-nums">${(e.actualSpend / 1000).toFixed(1)}k / ${(e.budgetAllocated / 1000).toFixed(1)}k</p>
                      {e.remaining != null && <p className={e.remaining < 0 ? "text-red-600" : "text-muted-foreground"}>${(e.remaining / 1000).toFixed(1)}k left</p>}
                    </>
                  ) : (
                    <p className="text-muted-foreground">Budget pending</p>
                  )}
                </div>
              </div>
              <div className="mt-2 flex items-center gap-4">
                <div className="flex flex-1 items-center gap-2">
                  <span className="w-14 shrink-0 text-[11px] text-muted-foreground">{e.doneCount}/{e.taskCount} done</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="w-8 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">{pct}%</span>
                </div>
                {e.budgetAllocated != null && e.budgetAllocated > 0 && (
                  <div className="hidden flex-1 items-center gap-2 sm:flex">
                    <span className="w-12 shrink-0 text-[11px] text-muted-foreground">Budget</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <div className={`h-full rounded-full ${budgetPct > 90 ? "bg-red-400" : budgetPct > 70 ? "bg-amber-400" : "bg-accent"}`} style={{ width: `${budgetPct}%` }} />
                    </div>
                    <span className="w-8 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">{budgetPct}%</span>
                  </div>
                )}
              </div>
            </Link>
          );
        })}
      </div>
      {canCreate && (
        <p className="text-xs text-muted-foreground">Open an epic to assign or approve budget.</p>
      )}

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
