"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Avatar, LoadingState, AccessDenied, EmptyState } from "@/components/ui";
import { PageShell } from "@/components/page-shell";
import { PAGE_META } from "@/lib/page-meta";
import { useUser } from "@/components/user-context";
import {
  ResourcingCellDetail, utilizationStyle,
  type ResourcingCell, type ResourcingRow, type ResourcingSprintColumn,
} from "@/components/resourcing-cell-detail";

export default function ResourcingPage() {
  const { loading: userLoading } = useUser();
  const [rows, setRows] = useState<ResourcingRow[]>([]);
  const [sprints, setSprints] = useState<ResourcingSprintColumn[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [hoursPerPoint, setHoursPerPoint] = useState(6);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [popover, setPopover] = useState<{ userId: string; sprintId: string } | null>(null);

  useEffect(() => {
    if (userLoading) return;
    fetch("/api/capacity")
      .then(r => { if (r.status === 403) { setForbidden(true); throw new Error("forbidden"); } return r.json(); })
      .then(data => {
        if (!data.rows) return;
        setRows(data.rows);
        setSprints(data.sprints || []);
        setCanEdit(Boolean(data.canEdit));
        if (data.hoursPerPoint) setHoursPerPoint(data.hoursPerPoint);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [userLoading]);

  /** Replaces one cell in place after a capacity edit — no refetch of the grid. */
  function applyCell(userId: string, updated: ResourcingCell) {
    setRows(prev => prev.map(row => row.userId !== userId ? row : {
      ...row,
      sprints: row.sprints.map(cell => cell.sprintId === updated.sprintId ? { ...cell, ...updated } : cell),
    }));
  }

  if (userLoading || loading) return <LoadingState />;
  if (forbidden) return <AccessDenied />;
  if (rows.length === 0) {
    return <EmptyState title="No resourcing data" message="Capacity appears once your workspace has members." />;
  }
  if (sprints.length === 0) {
    return (
      <EmptyState
        title="No sprints to plan against"
        message="Capacity is measured per sprint. Create a sprint on a team you belong to and this grid fills in."
      />
    );
  }

  const overAllocated = rows.filter(r => r.sprints.some(s => s.utilization > 100)).length;
  const nearCapacity = rows.filter(r => r.sprints.some(s => s.utilization >= 80 && s.utilization <= 100)).length;
  const defaultCells = rows.reduce((n, r) => n + r.sprints.filter(s => s.isDefault).length, 0);

  const popoverRow = popover ? rows.find(r => r.userId === popover.userId) : null;
  const popoverCell = popoverRow?.sprints.find(s => s.sprintId === popover?.sprintId);
  const popoverColumn = sprints.find(s => s.sprintId === popover?.sprintId);

  return (
    <PageShell
      meta={PAGE_META.resourcing}
      kpis={[
        { label: "Team members", value: rows.length, hint: canEdit ? "In this workspace" : "Your row only" },
        { label: "Over-allocated", value: overAllocated, color: "text-red-600", hint: ">100% in a sprint" },
        { label: "Near capacity", value: nearCapacity, color: "text-amber-600", hint: "80–100% utilized" },
        { label: "Default capacity", value: defaultCells, hint: "Cells with no capacity set" },
      ]}
    >
      <div className="mb-4 flex flex-wrap gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-emerald-200 dark:bg-emerald-800" /> Green = under capacity</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-amber-200 dark:bg-amber-800" /> Amber = 80–100%</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-red-200 dark:bg-red-800" /> Red = over-allocated</span>
        <span className="flex items-center gap-1.5">
          <span className="border-b border-dotted border-muted-foreground px-1">40h</span> Dotted = default, not set
        </span>
        <span>Load = logged hours, else {hoursPerPoint}h per point</span>
      </div>

      <div className="card-surface overflow-x-auto">
        <table className="w-full min-w-[720px]">
          <thead>
            <tr className="border-b border-border bg-muted/30 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <th className="w-[220px] px-4 py-3">Team member</th>
              {sprints.map(sp => (
                <th key={sp.sprintId} className="px-4 py-3 text-center">
                  <div>{sp.sprintName}</div>
                  <div className="mt-0.5 text-[10px] font-normal normal-case text-muted-foreground">
                    {sp.teamName} · {sp.weeks} wk · assigned / available
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.userId} className="border-b border-border/60">
                <td className="px-4 py-3">
                  <Link href={`/team/${row.userId}`} className="group flex items-center gap-3">
                    <Avatar initials={row.initials} />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-foreground group-hover:text-accent">{row.userName}</div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        <span className="capitalize">{row.role}</span>
                        {row.team ? ` · ${row.team}` : " · No team"}
                      </div>
                      <div className="text-[10px] text-muted-foreground">{row.weeklyHours}h/week</div>
                    </div>
                  </Link>
                </td>
                {row.sprints.map(cell => {
                  const style = utilizationStyle(cell.utilization);
                  return (
                    <td key={cell.sprintId} className="px-4 py-3 text-center">
                      <button
                        onClick={() => setPopover({ userId: row.userId, sprintId: cell.sprintId })}
                        title={cell.isDefault ? "Available hours default to weekly hours × sprint length" : "Available hours set for this sprint"}
                        className={`inline-flex w-full max-w-[130px] flex-col items-center rounded-lg border px-3 py-2 transition-colors hover:opacity-90 ${style.bg} ${style.text} ${style.border}`}
                      >
                        <span className="text-sm font-bold tabular-nums">
                          {cell.hoursAssigned}h /{" "}
                          <span className={cell.isDefault ? "border-b border-dotted border-current" : ""}>
                            {cell.hoursAvailable}h
                          </span>
                        </span>
                        <span className="text-[10px] font-medium">{cell.utilization}% · {style.label}</span>
                        <span className="text-[10px] opacity-80">{cell.taskCount} task{cell.taskCount === 1 ? "" : "s"} · {cell.points} pts</span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {popover && popoverRow && popoverCell && popoverColumn && (
        <ResourcingCellDetail
          row={popoverRow}
          column={popoverColumn}
          cell={popoverCell}
          canEdit={canEdit}
          hoursPerPoint={hoursPerPoint}
          onClose={() => setPopover(null)}
          onSaved={updated => applyCell(popoverRow.userId, updated)}
        />
      )}
    </PageShell>
  );
}
