"use client";

import { History } from "lucide-react";

/**
 * Card chrome shared by every chart on Reports.
 */
export function ReportChartCard({ title, description, meta, children }: {
  title: string;
  description: string;
  meta?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{description}</p>
        </div>
        {meta && <div className="shrink-0 text-right">{meta}</div>}
      </div>
      <div className="mt-4">{children}</div>
    </div>
  );
}

/**
 * Shown in place of a chart when the status log cannot support one. This is the
 * honest alternative to interpolating a line: it names what is missing and when
 * real history starts, so nobody reads a fabricated trend.
 */
export function InsufficientHistory({ reason, historyStartsAt }: {
  reason: string | null;
  historyStartsAt: string | null;
}) {
  return (
    <div className="flex h-[240px] flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 px-6 text-center">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-muted">
        <History size={18} className="text-muted-foreground" />
      </div>
      <p className="text-sm font-medium text-foreground">Not enough history to chart this</p>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
        {reason || "The status log does not go back far enough to draw this series."}
      </p>
      {historyStartsAt && (
        <p className="mt-2 text-[11px] uppercase tracking-wide text-muted-foreground">
          History begins {historyStartsAt}
        </p>
      )}
    </div>
  );
}

/**
 * Compact figure row used above the cycle-time distribution.
 */
export function ReportStat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted/20 px-3 py-2">
      <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">{value}</div>
      {hint && <div className="text-[10px] text-muted-foreground">{hint}</div>}
    </div>
  );
}
