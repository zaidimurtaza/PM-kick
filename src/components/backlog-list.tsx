"use client";

import { useState } from "react";
import Link from "next/link";
import { GripVertical, Trash2, Hash, Clock } from "lucide-react";
import { Avatar, Select } from "@/components/ui";
import { StatusIcon, PriorityIcon, MetaPill, PRIORITY_LABELS } from "@/components/board-icons";
import { formatRecordKey } from "@/lib/formatters";
import { teamBasePath } from "@/lib/team-utils";
import { cn } from "@/lib/utils";

export interface BacklogTask {
  id: string;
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
  labels: string[];
  isOwn: boolean;
}

export interface BacklogSprintOption {
  id: string;
  name: string;
  status: string;
}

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
}

type DropPosition = "above" | "below";

/**
 * The ordered backlog. Rank is the product of dragging, so the row order here
 * is the plan — unlike the board, where priority buckets can only ever say
 * "roughly important" and never "do this one first".
 *
 * Reordering is optimistic in the parent; this component only reports the two
 * neighbours a dragged row landed between.
 */
export function BacklogList({
  slug, tasks, sprints, canReorder, canPlan, canDelete, onReorder, onMoveToSprint, onDelete,
}: BacklogListProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [overPos, setOverPos] = useState<DropPosition>("above");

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
      <p className="py-10 text-center text-sm text-muted-foreground">
        Nothing matches these filters.
      </p>
    );
  }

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
              className="h-3.5 w-3.5 accent-violet-500"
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
        </div>
      )}

      <ul className="divide-y divide-border/60">
        {tasks.map(task => {
          const sprint = task.sprintId ? sprintById.get(task.sprintId) : null;
          const isOver = overId === task.id && dragId !== null && dragId !== task.id;
          return (
            <li
              key={task.id}
              draggable={canReorder}
              onDragStart={e => {
                if (!canReorder) return;
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("taskId", task.id);
                setDragId(task.id);
              }}
              onDragEnd={clearDrag}
              onDragOver={e => {
                if (!canReorder || !dragId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                const rect = e.currentTarget.getBoundingClientRect();
                setOverId(task.id);
                setOverPos(e.clientY < rect.top + rect.height / 2 ? "above" : "below");
              }}
              onDragLeave={() => setOverId(id => (id === task.id ? null : id))}
              onDrop={e => {
                if (!canReorder) return;
                e.preventDefault();
                handleDrop(task.id, overPos);
              }}
              className={cn(
                "group flex items-center gap-2 px-2 py-2 transition-colors hover:bg-muted/40",
                dragId === task.id && "opacity-40",
                isOver && overPos === "above" && "border-t-2 border-t-accent",
                isOver && overPos === "below" && "border-b-2 border-b-accent",
                task.isOwn && "border-l-2 border-l-violet-500",
              )}
            >
              {canReorder && (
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
                  className="h-3.5 w-3.5 shrink-0 accent-violet-500"
                />
              )}

              <StatusIcon status={task.status} className="shrink-0" />
              <span className="w-16 shrink-0 truncate font-mono text-[11px] text-muted-foreground">
                {task.externalTicketId || formatRecordKey(task.id)}
              </span>

              <Link
                href={`${teamBasePath(slug)}/tasks/${task.id}`}
                className="min-w-0 flex-1 truncate text-sm font-medium text-foreground hover:text-accent"
              >
                {task.title}
              </Link>

              <div className="hidden shrink-0 items-center gap-1.5 md:flex">
                {task.labels.slice(0, 3).map(label => (
                  <span key={label} className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    {label}
                  </span>
                ))}
                <MetaPill title={`Epic: ${task.epicTitle}`}>{task.epicTitle}</MetaPill>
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
              <span title={task.ownerName} className="shrink-0">
                <Avatar initials={task.ownerInitials || "?"} size="sm" />
              </span>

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
        })}
      </ul>
    </div>
  );
}
