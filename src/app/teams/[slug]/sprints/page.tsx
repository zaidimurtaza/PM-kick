"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import { LoadingState, AccessDenied, Button } from "@/components/ui";
import { CreateDialog, DialogTitleInput, PropertyDate } from "@/components/create-dialog";
import { RichEditor } from "@/components/rich-editor";
import { CalendarDays, CalendarCheck, Zap, Target, CheckCircle2, TrendingUp } from "lucide-react";
import { teamBasePath } from "@/lib/team-utils";
import { cn } from "@/lib/utils";
import type { SprintStatus } from "@/lib/types";
import {
  ListCard, ListSection, ListEmpty, ProgressBar, SprintStatusBadge,
  StatChip, excerptText, stripMarkdown, formatDateRange, daysBetween, CardExcerpt,
} from "@/components/pm-list-cards";

interface SprintRow {
  id: string; name: string; status: string; goal: string; startDate: string; endDate: string;
  taskCount: number; doneCount: number; points: number; donePoints: number;
}

const STATUS_ORDER: SprintStatus[] = ["active", "planned", "completed"];
const STATUS_META: Record<SprintStatus, { title: string; description: string }> = {
  active: { title: "Active", description: "Sprints in progress right now" },
  planned: { title: "Planned", description: "Upcoming time boxes" },
  completed: { title: "Completed", description: "Past sprints and their delivery" },
};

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
  const [canCreate, setCanCreate] = useState(false);

  const load = useCallback(() => {
    fetch(`/api/teams/${slug}/sprints`)
      .then(r => { if (r.status === 403) { setForbidden(true); throw new Error(); } return r.json(); })
      .then(d => { setTeam(d.team); setSprints(d.sprints || []); setCanCreate(!!d.permissions?.canManage); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(() => { load(); }, [load]);

  const stats = useMemo(() => {
    const active = sprints.filter(s => s.status === "active");
    const tasks = sprints.reduce((a, s) => a + s.taskCount, 0);
    const done = sprints.reduce((a, s) => a + s.doneCount, 0);
    const pts = sprints.reduce((a, s) => a + s.points, 0);
    const donePts = sprints.reduce((a, s) => a + s.donePoints, 0);
    return { active: active.length, tasks, done, pts, donePts, completed: sprints.filter(s => s.status === "completed").length };
  }, [sprints]);

  const grouped = useMemo(() => {
    const map = new Map<SprintStatus, SprintRow[]>();
    for (const st of STATUS_ORDER) map.set(st, []);
    for (const s of sprints) {
      const key = (STATUS_ORDER.includes(s.status as SprintStatus) ? s.status : "planned") as SprintStatus;
      map.get(key)!.push(s);
    }
    return map;
  }, [sprints]);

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
        subtitle: `${team?.name} — time-boxed delivery`,
        guide: "Sprints are fixed time boxes with a clear goal. Pull tasks from the backlog, track velocity, and close the sprint when done.",
        steps: ["Create a sprint with dates and a goal", "Start it when work begins", "Complete it to carry unfinished tasks forward"],
      }}
      kpis={[
        { label: "Active", value: stats.active, hint: "In progress", color: stats.active > 0 ? "text-blue-600 dark:text-blue-400" : undefined },
        { label: "Tasks", value: `${stats.done}/${stats.tasks}`, hint: "Done / total" },
        { label: "Points", value: `${stats.donePts}/${stats.pts}`, hint: "Delivered / planned" },
        { label: "Completed", value: stats.completed, hint: "Past sprints" },
      ]}
      actions={canCreate ? <Button size="sm" onClick={() => setShowNew(true)}>+ New sprint</Button> : undefined}
      contentClassName="!px-6"
    >
      <div className="mx-auto max-w-6xl py-6">
        {sprints.length === 0 ? (
          <ListEmpty
            title="No sprints yet"
            hint={canCreate ? "Create your first sprint to time-box delivery and track velocity." : "Sprints will appear here once your team lead creates one."}
          />
        ) : (
          <div className="space-y-8">
            {STATUS_ORDER.map(status => {
              const items = grouped.get(status)!;
              if (items.length === 0) return null;
              const meta = STATUS_META[status];
              return (
                <section key={status}>
                  <ListSection
                    title={meta.title}
                    count={items.length}
                    icon={status === "active" ? Zap : status === "completed" ? CheckCircle2 : Target}
                    description={meta.description}
                  />
                  <div className={cn(
                    "grid gap-3",
                    items.length === 1 ? "max-w-xl grid-cols-1" : "sm:grid-cols-2 xl:grid-cols-3",
                  )}>
                    {items.map(s => (
                      <SprintCard key={s.id} slug={slug} sprint={s} />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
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

function SprintCard({ slug, sprint: s }: { slug: string; sprint: SprintRow }) {
  const pct = s.taskCount > 0 ? s.doneCount / s.taskCount : 0;
  const days = daysBetween(s.startDate, s.endDate);
  const goalFull = stripMarkdown(s.goal || "");
  const goalPreview = excerptText(s.goal || "", 160);
  const today = new Date().toISOString().slice(0, 10);
  const inProgress = s.status === "active";
  const daysLeft = inProgress && s.endDate >= today
    ? Math.max(0, Math.ceil((new Date(s.endDate).getTime() - Date.now()) / 86_400_000))
    : null;

  return (
    <ListCard href={`${teamBasePath(slug)}/sprints/${s.id}`}>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground group-hover:text-accent">{s.name}</h3>
          <SprintStatusBadge status={s.status} />
        </div>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
          <CalendarDays size={12} className="shrink-0" />
          <span>{formatDateRange(s.startDate, s.endDate)}</span>
          <span aria-hidden>·</span>
          <span>{days}d</span>
          {daysLeft != null && (
            <>
              <span aria-hidden>·</span>
              <span className="font-medium text-[hsl(var(--amber))]">{daysLeft}d left</span>
            </>
          )}
        </p>

        {goalPreview ? (
          <CardExcerpt text={goalPreview} title={goalFull || undefined} />
        ) : (
          <p className="mt-2.5 text-xs italic text-muted-foreground/70">No sprint goal yet</p>
        )}
      </div>

      <div className="mt-auto pt-3">
        <div className="mb-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
          <span>Delivery</span>
          <span className="tabular-nums">{s.doneCount}/{s.taskCount} tasks · {s.donePoints}/{s.points} pts</span>
        </div>
        <ProgressBar value={s.doneCount} max={Math.max(s.taskCount, 1)} tone={pct >= 1 ? "emerald" : inProgress ? "accent" : "emerald"} />
        {s.taskCount > 0 && (
          <div className="mt-3 flex flex-wrap gap-3 border-t border-border/60 pt-3">
            <StatChip icon={Target} label="tasks" value={s.taskCount} />
            {s.points > 0 && <StatChip icon={TrendingUp} label="pts" value={s.points} />}
            {s.status === "completed" && s.donePoints > 0 && (
              <StatChip icon={CheckCircle2} label="velocity" value={s.donePoints} />
            )}
          </div>
        )}
      </div>
    </ListCard>
  );
}
