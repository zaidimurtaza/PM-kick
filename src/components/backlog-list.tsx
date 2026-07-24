"use client";

import { useState } from "react";
import Link from "next/link";
import { GripVertical, Trash2, Hash, Clock, Layers } from "lucide-react";
import { Select } from "@/components/ui";
import { StatusIcon, PriorityIcon, MetaPill, PRIORITY_LABELS } from "@/components/board-icons";
import { TaskKeyBadge, TaskTypeIcon } from "@/components/pm-badges";
import { LabelStrip, TaskAssignee, DueDateBadge, type BoardTask } from "@/components/board-card";
import { teamBasePath } from "@/lib/team-utils";
import { cn } from "@/lib/utils";

/** The backlog row shape is the shared card task shape. */
export type BacklogTask = BoardTask;

export interface BacklogSprintOption {
  id: string;
  name: string;
  status: string;
}

/** How the flat list is bucketed for reading. Rank drag is only live in "none". */
export type BacklogGroupBy = "none" | "status" | "assignee" | "epic";

interface BacklogListProps {
  slug: string;
  /** Already filtered, in backlog (rank) order. */
  tasks: BacklogTask[];
  sprints: BacklogSprintOption[];
  canReorder: boolean;
  canPlan: boolean;
  canDelete: (task: BacklogTask) => boolean;
  /** `beforeId`/`afterId` are the ids the dragged task should land between. */
  onReorder: (dragId: string, beforeId: string | null, afterId: string | null) => void;
  onMoveToSprint: (ids: string[], sprintId: string | null) => void;
  onDelete: (ids: string[]) => void;
  groupBy?: BacklogGroupBy;
}

type DropPosition = "above" | "below";

const STATUS_LABEL: Record<string, string> = {
  backlog: "Backlog", todo: "To do", in_progress: "In progress", done: "Done",
};
const STATUS_ORDER = ["in_progress", "todo", "backlog", "done"];

interface Group { key: string; label: string; icon: React.ReactNode; tasks: BacklogTask[] }

/** Buckets the (already ordered) rows into display groups, preserving rank order within each. */
function buildGroups(tasks: BacklogTask[], groupBy: BacklogGroupBy): Group[] {
  if (groupBy === "none") return [{ key: "all", label: "", icon: null, tasks }];
  const map = new Map<string, Group>();
  for (const t of tasks) {
    let key: string, label: string, icon: React.ReactNode;
    if (groupBy === "status") {
      key = t.status; label = STATUS_LABEL[t.status] ?? t.status; icon = <StatusIcon status={t.status} />;
    } else if (groupBy === "assignee") {
      key = t.ownerId || "__none";
      label = t.ownerId ? t.ownerName : "Unassigned";
      icon = <TaskAssignee task={t} size="xs" />;
    } else {
      key = t.epicId || "__none";
      label = t.epicTitle || "No epic";
      icon = <Layers size={13} className="text-muted-foreground" />;
    }
    let g = map.get(key);
    if (!g) { g = { key, label, icon, tasks: [] }; map.set(key, g); }
    g.tasks.push(t);
  }
  const groups = [...map.values()];
  if (groupBy === "status") {
    groups.sort((a, b) => STATUS_ORDER.indexOf(a.key) - STATUS_ORDER.indexOf(b.key));
  } else {
    groups.sort((a, b) => a.label.localeCompare(b.label));
  }
  return groups;
}

/**
 * The ordered backlog. Rank is the product of dragging, so the row order here
 * is the plan — unlike the board, where priority buckets can only ever say
 * "roughly important" and never "do this one first".
 *
 * Reordering is optimistic in the parent; this component only reports the two
 * neighbours a dragged row landed between. Grouping is a read-only lens: rank is
 * a single global order, so drag is disabled while the list is grouped.
 */
export function BacklogList({
  slug, tasks, sprints, canReorder, canPlan, canDelete, onReorder, onMoveToSprint, onDelete, groupBy = "none",
}: BacklogListProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [overPos, setOverPos] = useState<DropPosition>("above");

  const grouped = groupBy !== "none";
  const reorderable = canReorder && !grouped;

  const sprintById = new Map(sprints.map(s => [s.id, s]));
  const selectedIds = tasks.filter(t => selected.has(t.id)).map(t => t.id);
  const allSelected = tasks.length > 0 && selectedIds.length === tasks.length;

  function toggle(id: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(tasks.map(t => t.id)));
  }

  function clearDrag() {
    setDragId(null);
    setOverId(null);
  }

  function handleDrop(targetId: string, position: DropPosition) {
    const id = dragId;
    clearDrag();
    if (!id || id === targetId) return;

    // Neighbours are taken from the rows the user can actually see, so a drop
    // always means what it looked like it meant under the active filters.
    const without = tasks.filter(t => t.id !== id);
    const targetIndex = without.findIndex(t => t.id === targetId);
    if (targetIndex === -1) return;
    const insertAt = position === "above" ? targetIndex : targetIndex + 1;

    const beforeId = without[insertAt - 1]?.id ?? null;
    const afterId = without[insertAt]?.id ?? null;
    const currentIndex = tasks.findIndex(t => t.id === id);
    // No-op drops (dropping a row back into its own slot) shouldn't burn a request.
    if ((tasks[currentIndex - 1]?.id ?? null) === beforeId
      && (tasks[currentIndex + 1]?.id ?? null) === afterId) return;
    onReorder(id, beforeId, afterId);
  }

  function runBulk(action: () => void) {
    action();
    setSelected(new Set());
  }

  if (tasks.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-1 py-14 text-center">
        <p className="text-sm font-medium text-foreground">No tasks match these filters</p>
        <p className="text-xs text-muted-foreground">Adjust or clear the filters to see more work.</p>
      </div>
    );
  }

  function renderRow(task: BacklogTask) {
    const sprint = task.sprintId ? sprintById.get(task.sprintId) : null;
    const isOver = overId === task.id && dragId !== null && dragId !== task.id;
    return (
      <li
        key={task.id}
        draggable={reorderable}
        onDragStart={e => {
          if (!reorderable) return;
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("taskId", task.id);
          setDragId(task.id);
        }}
        onDragEnd={clearDrag}
        onDragOver={e => {
          if (!reorderable || !dragId) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          const rect = e.currentTarget.getBoundingClientRect();
          setOverId(task.id);
          setOverPos(e.clientY < rect.top + rect.height / 2 ? "above" : "below");
        }}
        onDragLeave={() => setOverId(id => (id === task.id ? null : id))}
        onDrop={e => {
          if (!reorderable) return;
          e.preventDefault();
          handleDrop(task.id, overPos);
        }}
        className={cn(
          "group flex items-center gap-2 px-2 py-2 transition-colors hover:bg-muted/40",
          dragId === task.id && "opacity-40",
          isOver && overPos === "above" && "border-t-2 border-t-accent",
          isOver && overPos === "below" && "border-b-2 border-b-accent",
          task.isOwn && "border-l-2 border-l-[hsl(var(--amber))]",
        )}
      >
        {reorderable && (
          <span className="cursor-grab text-muted-foreground/50 active:cursor-grabbing" title="Drag to reorder">
            <GripVertical size={14} />
          </span>
        )}
        {canPlan && (
          <input
            type="checkbox"
            checked={selected.has(task.id)}
            onChange={() => toggle(task.id)}
            aria-label={`Select ${task.title}`}
            className="h-3.5 w-3.5 shrink-0 accent-[hsl(var(--amber))]"
          />
        )}

        <StatusIcon status={task.status} className="shrink-0" />
        <TaskTypeIcon type={task.type} size={14} className="shrink-0" />
        <span className="w-16 shrink-0 truncate">
          <TaskKeyBadge taskKey={task.taskKey} />
        </span>

        <Link
          href={`${teamBasePath(slug)}/tasks/${task.id}`}
          className="min-w-0 flex-1 truncate text-sm font-medium text-foreground hover:text-accent"
        >
          {task.title}
        </Link>

        <div className="hidden shrink-0 items-center gap-1.5 md:flex">
          <DueDateBadge dueDate={task.dueDate} status={task.status} />
          <LabelStrip labels={task.labels} max={3} />
          <MetaPill icon={<Layers size={11} />} title={`Epic: ${task.epicTitle}`}>{task.epicTitle}</MetaPill>
          <MetaPill title={sprint ? `Sprint: ${sprint.name}` : "Not in a sprint"}>
            {sprint ? sprint.name : "Backlog"}
          </MetaPill>
          {task.points > 0 && (
            <MetaPill icon={<Hash size={11} />} title={`${task.points} points`}>{task.points}</MetaPill>
          )}
          {task.actualHours > 0 && (
            <MetaPill icon={<Clock size={11} />} title={`${task.actualHours}h logged`}>{task.actualHours}h</MetaPill>
          )}
        </div>

        <span title={PRIORITY_LABELS[task.priority] ?? "No priority"} className="shrink-0">
          <PriorityIcon priority={task.priority} />
        </span>
        <span className="shrink-0"><TaskAssignee task={task} /></span>

        {canDelete(task) && (
          <button
            onClick={() => onDelete([task.id])}
            title="Delete task"
            aria-label={`Delete ${task.title}`}
            className="shrink-0 rounded-md p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-rose-500/10 hover:text-rose-500 focus:opacity-100 group-hover:opacity-100"
          >
            <Trash2 size={14} />
          </button>
        )}
      </li>
    );
  }

  const groups = buildGroups(tasks, groupBy);

  return (
    <div className="py-2">
      {canPlan && (
        <div className="sticky top-0 z-10 mb-1 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card/95 px-3 py-2 text-xs backdrop-blur">
          <label className="flex items-center gap-2 text-muted-foreground">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={toggleAll}
              aria-label="Select all visible tasks"
              className="h-3.5 w-3.5 accent-[hsl(var(--amber))]"
            />
            {selectedIds.length > 0 ? `${selectedIds.length} selected` : "Select all"}
          </label>
          {selectedIds.length > 0 && (
            <>
              <Select
                value=""
                onChange={v => {
                  if (!v) return;
                  runBulk(() => onMoveToSprint(selectedIds, v === "backlog" ? null : v));
                }}
              >
                <option value="">Move to sprint…</option>
                <option value="backlog">Backlog (no sprint)</option>
                {sprints.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
              <button
                onClick={() => runBulk(() => onMoveToSprint(selectedIds, null))}
                className="rounded-md border border-border px-2 py-1 font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                Remove from sprint
              </button>
              <button
                onClick={() => runBulk(() => onDelete(selectedIds))}
                className="rounded-md border border-border px-2 py-1 font-medium text-rose-500 hover:bg-rose-500/10"
              >
                Delete
              </button>
              <button
                onClick={() => setSelected(new Set())}
                className="ml-auto rounded-md px-2 py-1 text-muted-foreground hover:text-foreground"
              >
                Clear
              </button>
            </>
          )}
          {grouped && selectedIds.length === 0 && (
            <span className="ml-auto text-muted-foreground/80">Grouped view — drag to rank in the ungrouped list</span>
          )}
        </div>
      )}

      {grouped ? (
        <div className="space-y-4">
          {groups.map(g => (
            <div key={g.key}>
              <div className="flex items-center gap-2 px-2 py-1.5 text-xs font-medium text-muted-foreground">
                {g.icon}
                <span className="text-foreground">{g.label}</span>
                <span className="tabular-nums">{g.tasks.length}</span>
              </div>
              <ul className="divide-y divide-border/60">
                {g.tasks.map(renderRow)}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <ul className="divide-y divide-border/60">
          {groups[0]!.tasks.map(renderRow)}
        </ul>
      )}
    </div>
  );
}
