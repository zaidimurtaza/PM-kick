"use client";

import { useState, useEffect } from "react";
import { LoadingState, AccessDenied, EmptyState, FilterBar, Select } from "@/components/ui";
import { PageShell, FilterField } from "@/components/page-shell";
import { ReportChartCard, InsufficientHistory, ReportStat } from "@/components/report-chart-card";
import { PAGE_META } from "@/lib/page-meta";
import { useUser } from "@/components/user-context";
import { useTheme } from "@/components/theme-provider";
import {
  LineChart, Line, AreaChart, Area, ScatterChart, Scatter, ReferenceLine,
  XAxis, YAxis, ZAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";

interface HistoryBlock {
  insufficientHistory: boolean;
  historyStartsAt: string | null;
  reason: string | null;
}

interface BurndownBlock extends HistoryBlock {
  sprint: { id: string; name: string; team: string; startDate: string; endDate: string; status: string } | null;
  totalPoints: number;
  movesRecorded: number;
  days: { date: string; day: number; ideal: number; remaining: number | null }[];
}

interface CfdBlock extends HistoryBlock {
  days: { date: string; backlog: number; todo: number; in_progress: number; done: number }[];
}

interface CycleTimeBlock extends HistoryBlock {
  tasks: { taskId: string; title: string; points: number; cycleDays: number; startedAt: string; doneAt: string }[];
  sampleSize: number;
  p50: number | null;
  p85: number | null;
  fastest: number | null;
  slowest: number | null;
}

interface ReportData {
  scope: { teamId: string | null; teams: { id: string; name: string }[] };
  velocity: { sprint: string; startDate: string; points: number }[];
  burndown: BurndownBlock;
  cfd: CfdBlock;
  cycleTime: CycleTimeBlock;
  healthSummary: { onTrack: number; atRisk: number; blocked: number; total: number };
}

/** Trims a YYYY-MM-DD key to MM-DD for dense time axes. */
const shortDay = (value: string) => (typeof value === "string" ? value.slice(5) : value);

export default function ReportsPage() {
  const { loading: userLoading } = useUser();
  const { theme } = useTheme();
  const [data, setData] = useState<ReportData | null>(null);
  const [teamId, setTeamId] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [forbidden, setForbidden] = useState(false);

  // Refetch whenever the team filter moves. The team scope is enforced again
  // server-side, so this is a convenience filter, not the access control.
  useEffect(() => {
    if (userLoading) return;
    let active = true;
    const query = teamId ? `?teamId=${encodeURIComponent(teamId)}` : "";
    fetch(`/api/reports${query}`)
      .then(r => { if (r.status === 403) { setForbidden(true); throw new Error("forbidden"); } return r.json(); })
      .then(payload => { if (active) setData(payload); })
      .catch(() => {})
      .finally(() => { if (active) { setLoading(false); setRefreshing(false); } });
    return () => { active = false; };
  }, [userLoading, teamId]);

  // Flagged here rather than in the effect so the spinner appears on the click
  // that caused it, without a cascading render.
  const changeTeam = (next: string) => { setRefreshing(true); setTeamId(next); };

  if (userLoading || loading) return <LoadingState />;
  if (forbidden) return <AccessDenied />;
  if (!data) return <EmptyState title="No report data" message="Reports populate once sprints and tasks exist in the workspace." />;

  const tickColor = theme === "dark" ? "hsl(220 10% 58%)" : "hsl(220 9% 38%)";
  const tooltipStyle = {
    background: theme === "dark" ? "hsl(222 18% 12%)" : "hsl(0 0% 100%)",
    border: `1px solid ${theme === "dark" ? "hsl(222 12% 22%)" : "hsl(220 13% 87%)"}`,
    borderRadius: "8px",
    color: theme === "dark" ? "hsl(220 14% 93%)" : "hsl(222 47% 11%)",
  };
  const cfdColors = theme === "dark"
    ? { backlog: ["#3f3f46", "#52525b"], todo: ["#52525b", "#71717a"], in_progress: ["#78350f", "#f59e0b"], done: ["#14532d", "#22c55e"] }
    : { backlog: ["#e4e4e7", "#a1a1aa"], todo: ["#d4d4d8", "#71717a"], in_progress: ["#fef3c7", "#f59e0b"], done: ["#dcfce7", "#22c55e"] };

  const { burndown, cfd, cycleTime } = data;
  const days = (n: number | null) => (n === null ? "—" : `${n} d`);

  return (
    <PageShell
      meta={PAGE_META.reports}
      kpis={[
        { label: "On track", value: data.healthSummary.onTrack, color: "text-emerald-600", hint: "Click to filter portfolio", href: "/portfolio?health=green" },
        { label: "At risk", value: data.healthSummary.atRisk, color: "text-amber-600", hint: "Needs PM attention", href: "/portfolio?health=amber" },
        { label: "Blocked", value: data.healthSummary.blocked, color: "text-red-600", hint: "Has open blockers", href: "/portfolio?health=red" },
        { label: "Total projects", value: data.healthSummary.total, hint: "In portfolio", href: "/portfolio" },
      ]}
      filterBar={
        data.scope.teams.length > 1 ? (
          <FilterBar>
            <FilterField label="Team">
              <Select value={teamId} onChange={changeTeam}>
                <option value="">All teams</option>
                {data.scope.teams.map(team => (
                  <option key={team.id} value={team.id}>{team.name}</option>
                ))}
              </Select>
            </FilterField>
            {refreshing && <span className="text-xs text-muted-foreground">Recomputing…</span>}
          </FilterBar>
        ) : undefined
      }
    >
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <ReportChartCard
          title="Sprint velocity"
          description="Story points completed per sprint — last 8 sprints. Counted from sprint items, which every task move keeps in sync."
        >
          {data.velocity.length === 0 ? (
            <div className="flex h-[240px] items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 text-xs text-muted-foreground">
              No sprints in this scope yet.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={data.velocity}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="sprint" tick={{ fontSize: 10, fill: tickColor }} />
                <YAxis tick={{ fontSize: 11, fill: tickColor }} />
                <Tooltip contentStyle={tooltipStyle} />
                <Line type="monotone" dataKey="points" name="Points" stroke="hsl(var(--accent))" strokeWidth={2} dot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </ReportChartCard>

        <ReportChartCard
          title="Burndown"
          description="Points still open at the end of each elapsed day, replayed from the recorded status changes. Dashed line is the ideal pace; the actual line stops at today rather than guessing forward."
          meta={burndown.sprint && (
            <div className="text-[11px] text-muted-foreground">
              <div className="font-medium text-foreground">{burndown.sprint.name}</div>
              <div>{burndown.sprint.startDate} → {burndown.sprint.endDate}</div>
              <div>{burndown.totalPoints} pts · {burndown.movesRecorded} moves</div>
            </div>
          )}
        >
          {burndown.insufficientHistory ? (
            <InsufficientHistory reason={burndown.reason} historyStartsAt={burndown.historyStartsAt} />
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={burndown.days}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="date" tickFormatter={shortDay} tick={{ fontSize: 10, fill: tickColor }} />
                <YAxis tick={{ fontSize: 11, fill: tickColor }} label={{ value: "Points", angle: -90, position: "insideLeft", fontSize: 11, fill: tickColor }} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ color: tickColor }} />
                <Line type="monotone" dataKey="ideal" name="Ideal" stroke="hsl(var(--muted-foreground))" strokeDasharray="5 5" dot={false} />
                <Line type="monotone" dataKey="remaining" name="Remaining" stroke="hsl(var(--accent))" strokeWidth={2} connectNulls={false} dot={{ r: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </ReportChartCard>

        <ReportChartCard
          title="Cumulative flow"
          description="How many tasks sat in each status at the end of each day, replayed from the status log. A growing done band means real throughput."
          meta={cfd.historyStartsAt && !cfd.insufficientHistory && (
            <div className="text-[11px] text-muted-foreground">since {cfd.historyStartsAt}</div>
          )}
        >
          {cfd.insufficientHistory ? (
            <InsufficientHistory reason={cfd.reason} historyStartsAt={cfd.historyStartsAt} />
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart data={cfd.days}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="date" tickFormatter={shortDay} tick={{ fontSize: 9, fill: tickColor }} />
                <YAxis tick={{ fontSize: 11, fill: tickColor }} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ color: tickColor }} />
                <Area type="monotone" dataKey="backlog" name="Backlog" stackId="1" fill={cfdColors.backlog[0]} stroke={cfdColors.backlog[1]} />
                <Area type="monotone" dataKey="todo" name="To do" stackId="1" fill={cfdColors.todo[0]} stroke={cfdColors.todo[1]} />
                <Area type="monotone" dataKey="in_progress" name="In progress" stackId="1" fill={cfdColors.in_progress[0]} stroke={cfdColors.in_progress[1]} />
                <Area type="monotone" dataKey="done" name="Done" stackId="1" fill={cfdColors.done[0]} stroke={cfdColors.done[1]} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </ReportChartCard>

        <ReportChartCard
          title="Cycle time distribution"
          description="Every completed task plotted by size against the measured days from first in-progress to first done. Dashed lines are the p50 and p85 of that sample — not an average, so a long tail stays visible."
        >
          {cycleTime.insufficientHistory ? (
            <InsufficientHistory reason={cycleTime.reason} historyStartsAt={cycleTime.historyStartsAt} />
          ) : (
            <>
              <div className="mb-4 grid grid-cols-4 gap-2">
                <ReportStat label="p50" value={days(cycleTime.p50)} hint="half finish by" />
                <ReportStat label="p85" value={days(cycleTime.p85)} hint="most finish by" />
                <ReportStat label="Slowest" value={days(cycleTime.slowest)} />
                <ReportStat label="Sample" value={`${cycleTime.sampleSize}`} hint="tasks measured" />
              </div>
              <ResponsiveContainer width="100%" height={220}>
                <ScatterChart margin={{ top: 8, right: 12, bottom: 8, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis
                    type="number" dataKey="points" name="Story points"
                    tick={{ fontSize: 11, fill: tickColor }}
                    label={{ value: "Story points", position: "insideBottom", offset: -4, fontSize: 11, fill: tickColor }}
                  />
                  <YAxis
                    type="number" dataKey="cycleDays" name="Cycle days"
                    tick={{ fontSize: 11, fill: tickColor }}
                    label={{ value: "Days", angle: -90, position: "insideLeft", fontSize: 11, fill: tickColor }}
                  />
                  <ZAxis range={[50, 50]} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ strokeDasharray: "3 3" }} />
                  {cycleTime.p50 !== null && (
                    <ReferenceLine y={cycleTime.p50} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4"
                      label={{ value: "p50", position: "insideTopRight", fontSize: 10, fill: tickColor }} />
                  )}
                  {cycleTime.p85 !== null && (
                    <ReferenceLine y={cycleTime.p85} stroke="#f59e0b" strokeDasharray="4 4"
                      label={{ value: "p85", position: "insideTopRight", fontSize: 10, fill: tickColor }} />
                  )}
                  <Scatter name="Task" data={cycleTime.tasks} fill="hsl(var(--accent))" fillOpacity={0.7} />
                </ScatterChart>
              </ResponsiveContainer>
            </>
          )}
        </ReportChartCard>
      </div>
    </PageShell>
  );
}
