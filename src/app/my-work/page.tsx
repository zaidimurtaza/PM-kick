"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { PageShell } from "@/components/page-shell";
import { LoadingState, EmptyState } from "@/components/ui";
import { PAGE_META } from "@/lib/page-meta";
import { StatusIcon, PriorityIcon, MetaPill } from "@/components/board-icons";
import { TaskTypeIcon, TaskKeyBadge } from "@/components/pm-badges";
import { useUser } from "@/components/user-context";
import type { TaskType } from "@/lib/types";

interface WorkTask {
  id: string;
  taskKey: string;
  title: string;
  status: string;
  type: string;
  priority: number;
  points: number;
  dueDate: string | null;
  teamSlug: string;
  teamName: string;
}

type BucketKey = "overdue" | "today" | "week" | "later" | "none";

const BUCKET_ORDER: { key: BucketKey; label: string; accent?: string }[] = [
  { key: "overdue", label: "Overdue", accent: "bg-red-500" },
  { key: "today", label: "Today", accent: "bg-[hsl(var(--amber))]" },
  { key: "week", label: "This week" },
  { key: "later", label: "Later" },
  { key: "none", label: "No due date" },
];

/** Whole-day distance from local midnight today to a `YYYY-MM-DD` due date. */
function daysUntil(dueDate: string): number {
  const [y, m, d] = dueDate.split("-").map(Number);
  const due = new Date(y, (m ?? 1) - 1, d ?? 1).getTime();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((due - today.getTime()) / 86_400_000);
}

function bucketFor(dueDate: string | null): BucketKey {
  if (!dueDate) return "none";
  const diff = daysUntil(dueDate);
  if (diff < 0) return "overdue";
  if (diff === 0) return "today";
  if (diff <= 7) return "week";
  return "later";
}

function formatDue(dueDate: string): string {
  const [y, m, d] = dueDate.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const DUE_BADGE = {
  red: "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300",
  amber: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300",
  muted: "border-border bg-muted/40 text-muted-foreground",
};

function dueMeta(dueDate: string | null): { label: string; cls: string } | null {
  if (!dueDate) return null;
  const diff = daysUntil(dueDate);
  if (diff < 0) return { label: `Overdue · ${formatDue(dueDate)}`, cls: DUE_BADGE.red };
  if (diff === 0) return { label: "Due today", cls: DUE_BADGE.amber };
  if (diff === 1) return { label: "Due tomorrow", cls: DUE_BADGE.muted };
  return { label: `Due ${formatDue(dueDate)}`, cls: DUE_BADGE.muted };
}

function TaskRow({ task }: { task: WorkTask }) {
  const due = dueMeta(task.dueDate);
  return (
    <Link
      href={`/teams/${task.teamSlug}/tasks/${task.id}`}
      className="group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/40"
    >
      <StatusIcon status={task.status} />
      <TaskTypeIcon type={task.type as TaskType} />
      <TaskKeyBadge taskKey={task.taskKey} className="w-16 shrink-0" />
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground group-hover:text-[hsl(var(--amber))]">
        {task.title}
      </span>
      <span className="hidden shrink-0 text-xs text-muted-foreground md:block">{task.teamName}</span>
      <PriorityIcon priority={task.priority} className="shrink-0" />
      {task.points > 0 && <MetaPill className="hidden shrink-0 sm:inline-flex">{task.points} pts</MetaPill>}
      {due && (
        <span className={cn("shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium", due.cls)}>
          {due.label}
        </span>
      )}
    </Link>
  );
}

/** Fetches the caller's assigned, not-done tasks (due-date ordered), or null. */
async function fetchMyWork(): Promise<WorkTask[] | null> {
  try {
    const res = await fetch("/api/me/work");
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data.tasks) ? data.tasks : [];
  } catch {
    return null;
  }
}

export default function MyWorkPage() {
  const { user, loading: userLoading } = useUser();
  const [tasks, setTasks] = useState<WorkTask[]>([]);
  const [loaded, setLoaded] = useState(false);

  // setState lives only inside the `.then` callback, so nothing fires
  // synchronously in the effect body (react-hooks/set-state-in-effect).
  useEffect(() => {
    if (userLoading || !user) return;
    let active = true;
    fetchMyWork().then(rows => {
      if (!active) return;
      setTasks(rows ?? []);
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [userLoading, user]);

  if (userLoading || !loaded) return <LoadingState />;

  const groups: Record<BucketKey, WorkTask[]> = { overdue: [], today: [], week: [], later: [], none: [] };
  for (const t of tasks) groups[bucketFor(t.dueDate)].push(t);

  const meta = PAGE_META["my-work"];

  return (
    <PageShell
      meta={meta}
      kpis={[
        { label: "Assigned to me", value: tasks.length, hint: "Open tasks, all teams" },
        { label: "Overdue", value: groups.overdue.length, color: groups.overdue.length ? "text-red-600" : undefined, hint: "Past their due date" },
        { label: "Due today", value: groups.today.length, color: groups.today.length ? "text-amber-600" : undefined, hint: "Land these first" },
        { label: "This week", value: groups.week.length, hint: "Next 7 days" },
      ]}
    >
      {tasks.length === 0 ? (
        <EmptyState title="No assigned work — enjoy the quiet" message="Tasks assigned to you that aren't done yet will show up here, sorted by due date." />
      ) : (
        <div className="space-y-6 py-2">
          {BUCKET_ORDER.map(bucket => {
            const rows = groups[bucket.key];
            if (rows.length === 0) return null;
            return (
              <section key={bucket.key}>
                <div className="mb-2 flex items-center gap-2">
                  {bucket.accent && <span className={cn("h-2 w-2 rounded-full", bucket.accent)} />}
                  <h2 className="text-sm font-semibold text-foreground">{bucket.label}</h2>
                  <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {rows.length}
                  </span>
                </div>
                <div className="card-surface divide-y divide-border/60 overflow-hidden">
                  {rows.map(task => <TaskRow key={task.id} task={task} />)}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </PageShell>
  );
}
