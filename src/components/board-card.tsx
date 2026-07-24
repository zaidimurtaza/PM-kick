"use client";

import Link from "next/link";
import { Hash, Clock, Layers, Timer, CalendarClock } from "lucide-react";
import type { Label, TaskType } from "@/lib/types";
import { PriorityIcon, MetaPill, PRIORITY_LABELS } from "@/components/board-icons";
import { TaskKeyBadge, TaskTypeIcon, LabelChip, UserAvatar } from "@/components/pm-badges";
import { teamBasePath } from "@/lib/team-utils";
import { cn } from "@/lib/utils";

/**
 * The card/row task shape. Everything on the face of a card or a backlog row
 * comes from here, so the board and the list read the same data the same way.
 */
export interface BoardTask {
  id: string;
  taskKey: string;
  type: TaskType;
  title: string;
  status: string;
  points: number;
  priority: number;
  externalTicketId: string;
  actualHours: number;
  sprintId: string | null;
  ownerId: string;
  ownerName: string;
  ownerInitials: string;
  epicId: string;
  epicTitle: string;
  labels: Label[];
  dueDate: string | null;
  isOwn: boolean;
}

/**
 * Compact due-date pill. Reads the date-only `"YYYY-MM-DD"` string against the
 * client's today, so "Today"/"Tomorrow" and overdue are relative to the viewer.
 * Overdue-and-unfinished is red, due today/tomorrow is amber, everything else
 * (and anything already done) is muted — the same MetaPill shell the cards use.
 */
export function DueDateBadge({ dueDate, status, className }: {
  dueDate: string | null; status: string; className?: string;
}) {
  if (!dueDate) return null;
  const [y, m, d] = dueDate.split("-").map(Number);
  if (!y || !m || !d) return null;
  const due = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((due.getTime() - today.getTime()) / 86_400_000);

  const isDone = status === "done";
  const overdue = diffDays < 0 && !isDone;
  const soon = (diffDays === 0 || diffDays === 1) && !isDone;

  const label = diffDays === 0 ? "Today"
    : diffDays === 1 ? "Tomorrow"
    : due.toLocaleDateString(undefined, { month: "short", day: "numeric" });

  const tone = overdue
    ? "border-rose-500/40 text-rose-600"
    : soon
    ? "border-amber-400/60 text-amber-600"
    : "";

  const full = due.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  return (
    <MetaPill
      icon={<CalendarClock size={11} />}
      title={overdue ? `Overdue — was due ${full}` : `Due ${full}`}
      className={cn(tone, className)}
    >
      {label}
    </MetaPill>
  );
}

/** Up to `max` colour label chips, then a "+N" overflow pill listing the rest. */
export function LabelStrip({ labels, max = 3, className }: {
  labels: Label[]; max?: number; className?: string;
}) {
  if (!labels || labels.length === 0) return null;
  const shown = labels.slice(0, max);
  const rest = labels.slice(max);
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1", className)}>
      {shown.map(l => <LabelChip key={l.id} label={l} />)}
      {rest.length > 0 && (
        <span
          title={rest.map(l => l.name).join(", ")}
          className="inline-flex h-5 items-center rounded-full border border-border px-1.5 text-[11px] font-medium text-muted-foreground"
        >
          +{rest.length}
        </span>
      )}
    </span>
  );
}

/** Assignee avatar — falls back to the dashed "unassigned" state with no owner. */
export function TaskAssignee({ task, size = "sm" }: {
  task: Pick<BoardTask, "ownerId" | "ownerName">;
  size?: "xs" | "sm" | "md" | "lg";
}) {
  const unassigned = !task.ownerId;
  return <UserAvatar name={unassigned ? undefined : task.ownerName} userId={task.ownerId} size={size} />;
}

/**
 * Board card. The column already says the status, so the card leads with the
 * colourful type glyph and key, then title, labels, and a metadata row —
 * dense and scannable like Linear.
 */
export function BoardCard({ task, slug, sprintName }: {
  task: BoardTask; slug: string; sprintName: string | null;
}) {
  return (
    <li
      draggable
      onDragStart={e => e.dataTransfer.setData("taskId", task.id)}
      className={cn(
        "group cursor-grab rounded-lg border border-border bg-card shadow-sm transition-shadow hover:shadow-md active:cursor-grabbing",
        task.isOwn && "border-l-2 border-l-[hsl(var(--amber))]",
      )}
    >
      <Link href={`${teamBasePath(slug)}/tasks/${task.id}`} className="block space-y-2 p-3">
        <div className="flex items-center gap-1.5">
          <TaskTypeIcon type={task.type} size={14} />
          <TaskKeyBadge taskKey={task.taskKey} />
          <span className="ml-auto shrink-0" title={PRIORITY_LABELS[task.priority] ?? "No priority"}>
            <PriorityIcon priority={task.priority} size={14} />
          </span>
          <span className="shrink-0"><TaskAssignee task={task} /></span>
        </div>

        <p className="line-clamp-2 text-sm font-medium leading-snug text-foreground group-hover:text-accent">
          {task.title}
        </p>

        <LabelStrip labels={task.labels} max={3} />

        <div className="flex flex-wrap items-center gap-1.5">
          <DueDateBadge dueDate={task.dueDate} status={task.status} />
          {task.points > 0 && (
            <MetaPill icon={<Hash size={11} />} title={`${task.points} story points`}>{task.points}</MetaPill>
          )}
          {task.actualHours > 0 && (
            <MetaPill icon={<Clock size={11} />} title={`${task.actualHours}h logged`}>{task.actualHours}h</MetaPill>
          )}
          <MetaPill icon={<Layers size={11} />} title={`Epic: ${task.epicTitle}`}>{task.epicTitle}</MetaPill>
          {sprintName && (
            <MetaPill icon={<Timer size={11} />} title={`Sprint: ${sprintName}`}>{sprintName}</MetaPill>
          )}
        </div>
      </Link>
    </li>
  );
}
