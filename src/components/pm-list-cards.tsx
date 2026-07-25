"use client";

import Link from "next/link";
import {
  Calendar, CheckCircle2, Circle, Clock, Flag, Layers, Target,
  TrendingUp, Wallet, Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  EPIC_STATUS_TOOLTIPS, LANE_TOOLTIPS, SPRINT_STATUS_TOOLTIPS,
  statChipTooltip,
} from "@/lib/badge-tooltips";
import type { EpicStatus, Lane, SprintStatus } from "@/lib/types";

/** Plain-text preview from markdown (for card excerpts). */
export function stripMarkdown(md: string): string {
  return md
    .replace(/\\+/g, " ")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<https?:\/\/[^>\s]+>/gi, "")
    .replace(/https?:\/\/[^\s)\]>]+/gi, "")
    .replace(/[#*_`~>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Card body excerpt: clean markdown/noise, then truncate with an ellipsis.
 * @param {string} raw - Source text (markdown or plain)
 * @param {number} maxLen - Max characters before ellipsis
 * @returns {string} Single-line excerpt
 */
export function excerptText(raw: string, maxLen = 140): string {
  const text = stripMarkdown(raw);
  if (!text) return "";
  if (text.length <= maxLen) return text;
  const cut = text.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(" ");
  const base = lastSpace > maxLen * 0.55 ? cut.slice(0, lastSpace) : cut;
  return `${base.trim()}…`;
}

/** Horizontal progress bar with optional label. */
export function ProgressBar({
  value,
  max = 100,
  tone = "emerald",
  className,
}: {
  value: number;
  max?: number;
  tone?: "emerald" | "accent" | "amber" | "rose";
  className?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const fill = {
    emerald: "bg-emerald-500",
    accent: "bg-accent",
    amber: "bg-amber-400",
    rose: "bg-rose-400",
  }[tone];
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full transition-all", fill)} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">{pct}%</span>
    </div>
  );
}

const LANE_STYLES: Record<Lane, string> = {
  now: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  next: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  later: "border-border bg-muted/60 text-muted-foreground",
};

/** Roadmap lane pill — Now / Next / Later. */
export function LaneBadge({ lane }: { lane: Lane | string }) {
  const key = (lane in LANE_STYLES ? lane : "later") as Lane;
  return (
    <span title={LANE_TOOLTIPS[key]} className={cn("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide", LANE_STYLES[key])}>
      <Flag size={10} />
      {key}
    </span>
  );
}

const SPRINT_STYLES: Record<SprintStatus, { className: string; icon: typeof Zap }> = {
  active: { className: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300", icon: Zap },
  planned: { className: "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300", icon: Clock },
  completed: { className: "border-border bg-muted/50 text-muted-foreground", icon: CheckCircle2 },
};

/** Sprint lifecycle badge. */
export function SprintStatusBadge({ status }: { status: SprintStatus | string }) {
  const key = (status in SPRINT_STYLES ? status : "planned") as SprintStatus;
  const { className, icon: Icon } = SPRINT_STYLES[key];
  return (
    <span title={SPRINT_STATUS_TOOLTIPS[key]} className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium capitalize", className)}>
      <Icon size={11} />
      {key}
    </span>
  );
}

const EPIC_STATUS_STYLES: Record<EpicStatus, string> = {
  active: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  planned: "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  done: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
};

/** Epic status badge. */
export function EpicStatusBadge({ status }: { status: EpicStatus | string }) {
  const key = (status in EPIC_STATUS_STYLES ? status : "planned") as EpicStatus;
  return (
    <span title={EPIC_STATUS_TOOLTIPS[key]} className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium capitalize", EPIC_STATUS_STYLES[key])}>
      {key === "done" ? <CheckCircle2 size={11} /> : key === "active" ? <Circle size={11} className="fill-current" /> : <Clock size={11} />}
      {key}
    </span>
  );
}

/** Small stat chip inside a card footer. */
export function StatChip({ icon: Icon, label, value }: {
  icon: typeof Target;
  label: string;
  value: string | number;
}) {
  return (
    <span title={statChipTooltip(label, value)} className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
      <Icon size={12} className="shrink-0 opacity-70" />
      <span className="font-medium text-foreground tabular-nums">{value}</span>
      <span>{label}</span>
    </span>
  );
}

/** Clickable card shell for list items. */
export function ListCard({ href, children, className }: {
  href: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "group flex min-h-[168px] flex-col rounded-xl border border-border bg-card p-4 shadow-sm transition-all",
        "hover:border-border/80 hover:bg-muted/20 hover:shadow-md",
        className,
      )}
    >
      {children}
    </Link>
  );
}

/** Two-line clamped excerpt for card bodies — always ends cleanly. */
export function CardExcerpt({ text, title }: { text: string; title?: string }) {
  if (!text) return null;
  return (
    <p
      title={title ?? text}
      className="mt-2.5 line-clamp-2 min-h-[2.5rem] break-words text-xs leading-relaxed text-muted-foreground"
    >
      {text}
    </p>
  );
}

/** Section header for grouped lists. */
export function ListSection({ title, count, icon: Icon, description }: {
  title: string;
  count?: number;
  icon?: typeof Layers;
  description?: string;
}) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          {Icon && <Icon size={15} className="text-muted-foreground" />}
          {title}
          {count != null && (
            <span title={`${count} item${count === 1 ? "" : "s"} in this group`} className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
              {count}
            </span>
          )}
        </h2>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
    </div>
  );
}

/** Empty state block. */
export function ListEmpty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 px-6 py-14 text-center">
      <Layers size={28} className="mb-3 text-muted-foreground/50" />
      <p className="text-sm font-medium text-foreground">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Format currency compactly. */
export function formatBudget(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `$${(n / 1000).toFixed(1)}k`;
  return `$${n.toLocaleString()}`;
}

/** Format a date range for sprint cards. */
export function formatDateRange(start: string, end: string): string {
  const s = new Date(`${start}T00:00:00`);
  const e = new Date(`${end}T00:00:00`);
  const sameYear = s.getFullYear() === e.getFullYear();
  const opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
  const startStr = s.toLocaleDateString(undefined, sameYear ? opts : { ...opts, year: "numeric" });
  const endStr = e.toLocaleDateString(undefined, { ...opts, year: "numeric" });
  return `${startStr} – ${endStr}`;
}

/** Days between two YYYY-MM-DD strings. */
export function daysBetween(start: string, end: string): number {
  return Math.max(1, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 86_400_000));
}

/** KPI icon map for page headers (exported for pages). */
export const KpiIcons = { Calendar, CheckCircle2, Target, TrendingUp, Wallet, Zap, Layers };
