"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import {
  LoadingState, AccessDenied, StatusBadge, Button,
} from "@/components/ui";
import { CreateDialog, DialogTitleInput, PropertyDate } from "@/components/create-dialog";
import { RichEditor } from "@/components/rich-editor";
import { CalendarDays, CalendarCheck } from "lucide-react";
import { teamBasePath } from "@/lib/team-utils";

interface SprintRow {
  id: string; name: string; status: string; goal: string; startDate: string; endDate: string;
  taskCount: number; doneCount: number; points: number; donePoints: number;
}

export default function TeamSprintsPage() {
  const { slug } = useParams<{ slug: string }>();
  const [team, setTeam] = useState<{ name: string } | null>(null);
  const [sprints, setSprints] = useState<SprintRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  const [showNew, setShowNew] = useState(false);
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState("");

  // Comes from the API: leading one team does not make you a lead of this one.
  const [canCreate, setCanCreate] = useState(false);

  const load = useCallback(() => {
    fetch(`/api/teams/${slug}/sprints`)
      .then(r => { if (r.status === 403) { setForbidden(true); throw new Error(); } return r.json(); })
      .then(d => { setTeam(d.team); setSprints(d.sprints || []); setCanCreate(!!d.permissions?.canManage); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(() => { load(); }, [load]);

  async function createSprint() {
    if (!name.trim() || !startDate || !endDate) return;
    setCreating(true);
    setErr("");
    const res = await fetch(`/api/teams/${slug}/sprints`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), goal, startDate, endDate }),
    });
    setCreating(false);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d.error || "Failed to create sprint"); return; }
    setShowNew(false);
    setName(""); setGoal(""); setStartDate(""); setEndDate("");
    load();
  }

  if (loading) return <LoadingState />;
  if (forbidden) return <AccessDenied />;

  return (
    <PageShell
      meta={{
        title: "Sprints",
        subtitle: `${team?.name} — time boxes`,
        guide: "Sprints are time boxes with a goal — no budget. Tasks from multiple epics can share a sprint.",
        steps: ["Planned → Active → Completed", "Open a sprint to see pulled tasks", "Create tasks on the Tasks board"],
      }}
      actions={canCreate ? <Button size="sm" onClick={() => setShowNew(true)}>+ New sprint</Button> : undefined}
    >
      <div className="divide-y divide-border py-2">
        {sprints.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No sprints yet.{canCreate ? " Click + New sprint to add one." : ""}
          </p>
        )}
        {sprints.map(s => {
          const pct = s.taskCount > 0 ? Math.round((s.doneCount / s.taskCount) * 100) : 0;
          const days = Math.max(1, Math.round((new Date(s.endDate).getTime() - new Date(s.startDate).getTime()) / 86400000));
          return (
            <Link
              key={s.id}
              href={`${teamBasePath(slug)}/sprints/${s.id}`}
              className="block py-3 hover:bg-muted/30"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{s.name}</p>
                    <StatusBadge status={s.status} />
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {new Date(s.startDate).toLocaleDateString("en-US", { month: "short", day: "numeric" })} – {new Date(s.endDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · {days}d
                  </p>
                  {s.goal?.trim() && <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">{s.goal}</p>}
                </div>
                <div className="shrink-0 text-right text-xs text-muted-foreground">
                  <p className="tabular-nums">{s.doneCount}/{s.taskCount} tasks</p>
                  <p className="tabular-nums">{s.donePoints}/{s.points} pts</p>
                </div>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                </div>
                <span className="w-8 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">{pct}%</span>
              </div>
            </Link>
          );
        })}
      </div>

      <CreateDialog
        open={showNew}
        onClose={() => setShowNew(false)}
        context={{ label: team?.name ?? slug }}
        entity="New sprint"
        error={err}
        submitLabel="Create sprint"
        onSubmit={createSprint}
        submitting={creating}
        canSubmit={!!name.trim() && !!startDate && !!endDate}
        properties={
          <>
            <PropertyDate value={startDate} onChange={setStartDate} label="Start" icon={<CalendarDays size={13} />} required />
            <PropertyDate value={endDate} onChange={setEndDate} label="End" icon={<CalendarCheck size={13} />} required />
          </>
        }
      >
        <DialogTitleInput value={name} onChange={setName} placeholder="Sprint name" onSubmit={createSprint} />
        <RichEditor value={goal} onChange={setGoal} minHeight={96} placeholder="The one outcome that matters this sprint…" bare />
      </CreateDialog>
    </PageShell>
  );
}
