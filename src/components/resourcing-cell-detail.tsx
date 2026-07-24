"use client";

import { useState } from "react";
import Link from "next/link";
import { StatusBadge, Button, Input, Label } from "@/components/ui";

export interface ResourcingAssignment {
  storyId: string;
  title: string;
  points: number;
  status: string;
  hours: number;
  /** Done work still shows in the list but never counts toward load. */
  counted: boolean;
}

export interface ResourcingCell {
  sprintId: string;
  sprintName: string;
  hoursAvailable: number;
  hoursAssigned: number;
  utilization: number;
  /** True when available hours were computed from weekly hours, not set. */
  isDefault: boolean;
  taskCount: number;
  points: number;
  assignments: ResourcingAssignment[];
}

export interface ResourcingSprintColumn {
  sprintId: string;
  sprintName: string;
  teamId: string;
  teamName: string;
  startDate: string;
  endDate: string;
  status: string;
  weeks: number;
}

export interface ResourcingRow {
  userId: string;
  userName: string;
  email: string;
  role: string;
  team: string;
  teams: string[];
  weeklyHours: number;
  initials: string;
  sprints: ResourcingCell[];
}

/** Traffic-light styling for a utilization percentage. */
export function utilizationStyle(util: number) {
  if (util > 100) {
    return {
      bg: "bg-red-50 dark:bg-red-950/40", text: "text-red-700 dark:text-red-300",
      border: "border-red-200 dark:border-red-900", label: "Over-allocated",
    };
  }
  if (util >= 80) {
    return {
      bg: "bg-amber-50 dark:bg-amber-950/40", text: "text-amber-700 dark:text-amber-300",
      border: "border-amber-200 dark:border-amber-900", label: "Near capacity",
    };
  }
  return {
    bg: "bg-emerald-50 dark:bg-emerald-950/40", text: "text-emerald-700 dark:text-emerald-300",
    border: "border-emerald-200 dark:border-emerald-900", label: "Has room",
  };
}

interface Props {
  row: ResourcingRow;
  column: ResourcingSprintColumn;
  cell: ResourcingCell;
  canEdit: boolean;
  hoursPerPoint: number;
  onClose: () => void;
  onSaved: (cell: ResourcingCell) => void;
}

/**
 * Drill-down for one person in one sprint: where the assigned hours come from,
 * whether the available hours are a real setting or a default, and — for
 * admins and PMs — an inline editor for that setting.
 */
export function ResourcingCellDetail({ row, column, cell, canEdit, hoursPerPoint, onClose, onSaved }: Props) {
  const [draft, setDraft] = useState(String(cell.hoursAvailable));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const style = utilizationStyle(cell.utilization);

  async function save() {
    const hours = Number(draft);
    if (!Number.isFinite(hours) || hours < 0) {
      setError("Enter available hours as a number");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/capacity", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: row.userId, sprintId: column.sprintId, hoursAvailable: hours }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not save capacity");
        return;
      }
      onSaved({ ...cell, ...data, sprintId: column.sprintId, sprintName: column.sprintName });
    } catch {
      setError("Could not save capacity");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/20" onClick={onClose} />
      <div className="fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-full max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-border bg-card p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold">{row.userName}</h3>
            <p className="text-xs text-muted-foreground">
              {column.sprintName} · {column.teamName} · {column.startDate} → {column.endDate}
            </p>
          </div>
          <button onClick={onClose} className="shrink-0 rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close">
            <svg width="18" height="18" viewBox="0 0 20 20"><path d="M6 6l8 8M14 6l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          </button>
        </div>

        <div className="mt-4 space-y-3 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Assigned</span>
            <span className="font-semibold tabular-nums">{cell.hoursAssigned}h / {cell.hoursAvailable}h</span>
          </div>
          <div className={`rounded-lg px-3 py-2 text-xs font-medium ${style.bg} ${style.text}`}>
            {style.label} ({cell.utilization}%)
          </div>

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {cell.isDefault ? (
              <>
                Available hours are a <span className="font-medium text-foreground">default</span> — {row.weeklyHours}h/week
                × {column.weeks} week{column.weeks === 1 ? "" : "s"} of this sprint. Nobody has set a capacity for this person.
              </>
            ) : (
              <>Available hours are an <span className="font-medium text-foreground">explicit setting</span> for this sprint.</>
            )}
            {" "}Assigned hours are derived from the sprint tasks they own — logged time where it exists, otherwise{" "}
            {hoursPerPoint}h per story point. Per-task figures below are the points estimate only, so they can read
            lower than the total when someone has logged more time than they estimated.
          </p>

          {canEdit && (
            <div className="rounded-lg border border-border p-3">
              <Label>Available hours for this sprint</Label>
              <div className="flex items-center gap-2">
                <Input
                  value={draft}
                  onChange={setDraft}
                  disabled={saving}
                  placeholder={String(cell.hoursAvailable)}
                  className="max-w-[120px]"
                  onKeyDown={e => { if (e.key === "Enter") void save(); }}
                />
                <Button size="sm" onClick={() => void save()} disabled={saving || draft === String(cell.hoursAvailable)}>
                  {saving ? "Saving…" : "Save"}
                </Button>
              </div>
              {error && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sprint work</span>
              <span className="text-[11px] text-muted-foreground">{cell.taskCount} open · {cell.points} pts</span>
            </div>
            {cell.assignments.length === 0 ? (
              <p className="text-xs text-muted-foreground">No open sprint tasks are assigned to this person.</p>
            ) : (
              <ul className="max-h-48 space-y-2 overflow-y-auto">
                {cell.assignments.map(a => (
                  <li key={a.storyId}>
                    <Link
                      href={`/stories/${a.storyId}`}
                      className={`flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 hover:border-accent/40 ${a.counted ? "" : "opacity-60"}`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{a.title}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {a.points} pts · {a.counted ? `~${a.hours}h est.` : "done — not counted"}
                        </div>
                      </div>
                      <StatusBadge status={a.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Link href={`/team/${row.userId}`} className="block text-center text-sm font-medium text-accent hover:underline">
            View full profile →
          </Link>
        </div>
      </div>
    </>
  );
}
