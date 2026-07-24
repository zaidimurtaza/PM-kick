"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, Hash, Calendar, X } from "lucide-react";
import {
  TaskTypeIcon, TaskTypeBadge, TASK_TYPES, taskTypeLabel, UserAvatar,
} from "@/components/pm-badges";
import { StatusIcon, PriorityIcon, PRIORITY_LABELS } from "@/components/board-icons";
import type { StoryStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Popover, MenuItem } from "./popover";
import { LabelPicker } from "./label-picker";
import { statusLabel } from "./util";
import type {
  DetailTask, MemberOption, EpicOption, SprintOption, Permissions, PatchFn,
} from "./types";

const STATUSES: StoryStatus[] = ["backlog", "todo", "in_progress", "done"];

/** A labelled row in the properties panel. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[76px_1fr] items-start gap-2 py-1.5">
      <span className="pt-1 text-xs font-medium text-muted-foreground">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Shared look for an editor's trigger pill. */
function pill(interactive: boolean) {
  return cn(
    "inline-flex h-7 max-w-full items-center gap-1.5 rounded-md px-1.5 text-sm text-foreground",
    interactive && "cursor-pointer",
  );
}

/** Chevron shown only on interactive triggers. */
function Caret({ show }: { show: boolean }) {
  return show ? <ChevronDown size={12} className="ml-0.5 shrink-0 text-muted-foreground/70" /> : null;
}

export function Sidebar({
  task, members, epics, sprints, perms, reporterName, onPatch,
}: {
  task: DetailTask;
  members: MemberOption[];
  epics: EpicOption[];
  sprints: SprintOption[];
  perms: Permissions;
  reporterName: string;
  onPatch: PatchFn;
}) {
  return (
    <aside className="card-surface divide-y divide-border/70 p-4">
      <div className="pb-1">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Properties</h2>
      </div>

      <div className="py-1.5">
        {/* Status — any editor (lead or owning contributor) */}
        <Row label="Status">
          <Popover
            disabled={!perms.canEdit}
            trigger={
              <span className={pill(perms.canEdit)}>
                <StatusIcon status={task.status} />
                <span className="truncate">{statusLabel(task.status)}</span>
                <Caret show={perms.canEdit} />
              </span>
            }
          >
            {close => STATUSES.map(s => (
              <MenuItem key={s} selected={s === task.status} onClick={() => { close(); onPatch({ status: s }); }}>
                <StatusIcon status={s} /> {statusLabel(s)}
              </MenuItem>
            ))}
          </Popover>
        </Row>

        {/* Assignee — reassignment is a lead action */}
        <Row label="Assignee">
          <Popover
            disabled={!perms.canManage}
            panelClassName="max-h-72 overflow-y-auto"
            trigger={
              <span className={pill(perms.canManage)}>
                <UserAvatar name={task.ownerName === "Unassigned" ? null : task.ownerName} userId={task.ownerId} size="xs" />
                <span className="truncate">{task.ownerName}</span>
                <Caret show={perms.canManage} />
              </span>
            }
          >
            {close => members.map(m => (
              <MenuItem key={m.id} selected={m.id === task.ownerId} onClick={() => { close(); onPatch({ ownerId: m.id }); }}>
                <UserAvatar name={m.name} userId={m.id} size="xs" /> <span className="truncate">{m.name}</span>
              </MenuItem>
            ))}
          </Popover>
        </Row>

        {/* Type — lead only */}
        <Row label="Type">
          <Popover
            disabled={!perms.canManage}
            trigger={
              <span className={pill(perms.canManage)}>
                <TaskTypeBadge type={task.type} showLabel />
                <Caret show={perms.canManage} />
              </span>
            }
          >
            {close => TASK_TYPES.map(t => (
              <MenuItem key={t} selected={t === task.type} onClick={() => { close(); onPatch({ type: t }); }}>
                <TaskTypeIcon type={t} /> {taskTypeLabel(t)}
              </MenuItem>
            ))}
          </Popover>
        </Row>

        {/* Priority — owning contributor may set */}
        <Row label="Priority">
          <Popover
            disabled={!perms.canEdit}
            trigger={
              <span className={pill(perms.canEdit)}>
                <PriorityIcon priority={task.priority} />
                <span className="truncate">{PRIORITY_LABELS[task.priority] ?? "No priority"}</span>
                <Caret show={perms.canEdit} />
              </span>
            }
          >
            {close => PRIORITY_LABELS.map((label, i) => (
              <MenuItem key={i} selected={i === task.priority} onClick={() => { close(); onPatch({ priority: i }); }}>
                <PriorityIcon priority={i} /> {label}
              </MenuItem>
            ))}
          </Popover>
        </Row>

        {/* Points — owning contributor may set */}
        <Row label="Points">
          <PointsEditor value={task.points} canEdit={perms.canEdit} onPatch={onPatch} />
        </Row>

        {/* Due date — owning contributor may set; overdue reads red, due-today amber */}
        <Row label="Due date">
          <DueDateEditor value={task.dueDate} status={task.status} canEdit={perms.canEdit} onPatch={onPatch} />
        </Row>
      </div>

      <div className="py-1.5">
        {/* Epic — lead only */}
        <Row label="Epic">
          <Popover
            disabled={!perms.canManage}
            panelClassName="max-h-72 overflow-y-auto"
            trigger={
              <span className={pill(perms.canManage)}>
                <span className="truncate">{task.epicTitle}</span>
                <Caret show={perms.canManage} />
              </span>
            }
          >
            {close => epics.map(e => (
              <MenuItem key={e.id} selected={e.id === task.epicId} onClick={() => { close(); onPatch({ epicId: e.id }); }}>
                <span className="truncate">{e.title}</span>
              </MenuItem>
            ))}
          </Popover>
        </Row>

        {/* Sprint — lead only; empty value returns work to the backlog */}
        <Row label="Sprint">
          <Popover
            disabled={!perms.canManage}
            panelClassName="max-h-72 overflow-y-auto"
            trigger={
              <span className={pill(perms.canManage)}>
                <span className={cn("truncate", !task.sprintId && "text-muted-foreground")}>
                  {task.sprintName ?? "Backlog"}
                </span>
                <Caret show={perms.canManage} />
              </span>
            }
          >
            {close => (
              <>
                <MenuItem selected={!task.sprintId} onClick={() => { close(); onPatch({ sprintId: null }); }}>
                  <span className="text-muted-foreground">Backlog (no sprint)</span>
                </MenuItem>
                {sprints.map(s => (
                  <MenuItem key={s.id} selected={s.id === task.sprintId} onClick={() => { close(); onPatch({ sprintId: s.id }); }}>
                    <span className="truncate">{s.name}</span>
                  </MenuItem>
                ))}
              </>
            )}
          </Popover>
        </Row>
      </div>

      {/* Labels — lead only */}
      <div className="py-2.5">
        <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Labels</span>
        <LabelPicker labels={task.labels} canManage={perms.canManage} onPatch={onPatch} />
      </div>

      {/* Read-only facts */}
      <div className="py-2.5">
        <Row label="Reporter">
          <span className="inline-flex h-7 items-center gap-1.5 px-1.5 text-sm text-foreground">
            <UserAvatar name={reporterName === "Unknown" ? null : reporterName} userId={task.createdById} size="xs" />
            <span className="truncate">{reporterName}</span>
          </span>
        </Row>
        <Row label="Logged">
          <span className="inline-flex h-7 items-center gap-1.5 px-1.5 text-sm text-foreground">
            {task.actualHours}h
            <span className="text-muted-foreground">·</span>
            ${task.actualCost.toLocaleString()}
          </span>
        </Row>
      </div>
    </aside>
  );
}

/** Story-point editor: a popover with a numeric field that commits on save/Enter. */
function PointsEditor({ value, canEdit, onPatch }: {
  value: number; canEdit: boolean; onPatch: PatchFn;
}) {
  return (
    <Popover
      disabled={!canEdit}
      panelClassName="w-40 p-2"
      trigger={
        <span className={pill(canEdit)}>
          <Hash size={13} className="text-muted-foreground" />
          <span className="truncate">{value > 0 ? `${value} pts` : "None"}</span>
          <Caret show={canEdit} />
        </span>
      }
    >
      {/* Re-mounted each open, so the field always seeds from the current value. */}
      {close => <PointsPanel value={value} close={close} onPatch={onPatch} />}
    </Popover>
  );
}

/** Local YYYY-MM-DD for "today" so date-string comparisons stay in local time. */
function todayStr(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Formats a YYYY-MM-DD without a timezone shift ("Mar 4, 2026"). */
function formatDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/**
 * Due-date property: a native date input for editors (clear with the ×), a
 * read-only pill otherwise. Overdue (past and not done) reads red; due-today amber.
 */
function DueDateEditor({ value, status, canEdit, onPatch }: {
  value: string | null; status: StoryStatus; canEdit: boolean; onPatch: PatchFn;
}) {
  const today = todayStr();
  const overdue = !!value && value < today && status !== "done";
  const dueToday = value === today;
  const tone = overdue
    ? "text-rose-600 dark:text-rose-400"
    : dueToday
      ? "text-[hsl(var(--amber))]"
      : "text-foreground";

  if (!canEdit) {
    return (
      <span className="inline-flex h-7 items-center gap-1.5 px-1.5 text-sm">
        <Calendar size={13} className={value ? tone : "text-muted-foreground"} />
        {value
          ? <span className={tone}>{formatDay(value)}{overdue ? " · overdue" : ""}</span>
          : <span className="text-muted-foreground">No due date</span>}
      </span>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <input
        type="date"
        value={value ?? ""}
        onChange={e => onPatch({ dueDate: e.target.value ? e.target.value : null })}
        className={cn(
          "h-7 min-w-0 rounded-md border border-border bg-transparent px-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring/40",
          value ? tone : "text-muted-foreground",
        )}
      />
      {value && (
        <button
          type="button"
          onClick={() => onPatch({ dueDate: null })}
          aria-label="Clear due date"
          className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
        >
          <X size={13} />
        </button>
      )}
    </div>
  );
}

function PointsPanel({ value, close, onPatch }: {
  value: number; close: () => void; onPatch: PatchFn;
}) {
  const [draft, setDraft] = useState(String(value));
  const commit = () => {
    const n = Math.max(0, Math.min(1000, Number(draft) || 0));
    close();
    if (n !== value) onPatch({ points: n });
  };
  return (
    <div className="flex items-center gap-1.5">
      <input
        autoFocus
        inputMode="numeric"
        value={draft}
        onChange={e => setDraft(e.target.value.replace(/[^0-9]/g, ""))}
        onKeyDown={e => { if (e.key === "Enter") commit(); }}
        className="w-full rounded-md border border-border bg-transparent px-2 py-1 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring/40"
      />
      <button
        type="button"
        onClick={commit}
        className="rounded-md bg-primary px-2 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
      >
        Set
      </button>
    </div>
  );
}
