"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, HelpCircle, X, Lightbulb } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PageMeta } from "@/lib/page-meta";
import { PageHeader, PageContent } from "./ui";

interface KpiItem {
  label: string;
  value: string | number;
  hint?: string;
  color?: string;
  href?: string;
}

interface PageShellProps {
  meta: PageMeta;
  breadcrumb?: { label: string; href?: string }[];
  actions?: React.ReactNode;
  kpis?: KpiItem[];
  tabBar?: React.ReactNode;
  filterBar?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  contentClassName?: string;
  /** Edge-to-edge workspace — no header, guide, or content padding (Files, boards) */
  fullBleed?: boolean;
}

/**
 * Standard page wrapper with orientation guide, optional KPIs, and consistent layout.
 */
export function PageShell({
  meta, breadcrumb, actions, kpis, tabBar, filterBar, footer, children, contentClassName, fullBleed,
}: PageShellProps) {
  const [guideOpen, setGuideOpen] = useState(!fullBleed);

  return (
    <div className={cn(
      "flex flex-col",
      fullBleed ? "h-full min-h-0 flex-1 overflow-hidden" : "min-h-0 flex-1 overflow-y-auto",
      footer && !fullBleed && "h-full min-h-0",
    )}>
      {!fullBleed && (
      <PageHeader title={meta.title} subtitle={meta.subtitle} breadcrumb={breadcrumb}>
        <button
          onClick={() => setGuideOpen(v => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          title="How to use this page"
        >
          <HelpCircle size={14} />
          How to use
        </button>
        {actions}
      </PageHeader>
      )}

      {!fullBleed && guideOpen && (
        <div className="relative shrink-0 border-b border-border bg-gradient-to-r from-violet-500/5 via-transparent to-cyan-500/5 px-6 py-2 backdrop-blur-sm">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-violet-500/20 via-cyan-500/20 to-violet-500/20" />
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                <Lightbulb size={15} className="shrink-0 text-violet-500" />
                {meta.guide}
              </div>
              <ol className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
                {meta.steps.map((step, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-muted-foreground">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ai-gradient-bg text-[10px] font-bold text-white">
                      {i + 1}
                    </span>
                    {step}
                  </li>
                ))}
              </ol>
              {meta.hint && (
                <p className="mt-2 text-xs font-medium text-foreground">{meta.hint}</p>
              )}
            </div>
            <button
              onClick={() => setGuideOpen(false)}
              className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted"
              aria-label="Dismiss guide"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {kpis && kpis.length > 0 && (
        <div className="grid shrink-0 grid-cols-2 gap-3 border-b border-border bg-card/30 px-6 py-3 backdrop-blur-sm lg:grid-cols-4">
          {kpis.map((kpi, i) => {
            const inner = (
              <div className="kpi-glow ai-gradient-border rounded-xl px-4 py-3 transition-all hover:shadow-[var(--glow-accent)]">
                <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{kpi.label}</div>
                <div className={cn("mt-0.5 text-xl font-semibold tabular-nums", kpi.color || "ai-gradient-text")}>{kpi.value}</div>
                {kpi.hint && <div className="mt-0.5 text-[11px] text-muted-foreground">{kpi.hint}</div>}
              </div>
            );
            if (kpi.href) {
              return (
                <Link key={i} href={kpi.href} className="block no-underline">{inner}</Link>
              );
            }
            return <div key={i}>{inner}</div>;
          })}
        </div>
      )}

      {tabBar}
      {filterBar}

      <PageContent className={cn(
        footer && "flex min-h-0 flex-1 flex-col",
        fullBleed && "!p-0 flex min-h-0 flex-1 flex-col overflow-hidden",
        contentClassName
      )}>{children}</PageContent>
      {footer}
    </div>
  );
}

export function TabBar({ tabs, active, onChange, descriptions }: {
  tabs: { key: string; label: string; count?: number }[];
  active: string;
  onChange: (key: string) => void;
  descriptions?: Record<string, string>;
}) {
  return (
    <div className="border-b border-border bg-card/40 backdrop-blur-sm">
      <div className="flex gap-1 px-6 pt-2">
        {tabs.map(tab => (
          <button
            key={tab.key}
            onClick={() => onChange(tab.key)}
            className={cn(
              "flex items-center gap-2 rounded-t-lg border border-b-0 px-4 py-2.5 text-sm font-medium transition-all",
              active === tab.key
                ? "border-border bg-background text-foreground shadow-[var(--glow-accent)]"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {tab.label}
            {tab.count !== undefined && (
              <span className={cn(
                "rounded-md px-1.5 py-0.5 text-xs font-medium",
                active === tab.key ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
              )}>{tab.count}</span>
            )}
          </button>
        ))}
      </div>
      {descriptions?.[active] && (
        <div className="border-t border-border bg-background px-6 py-2 text-xs text-muted-foreground">
          {descriptions[active]}
        </div>
      )}
    </div>
  );
}

export function FilterField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

/**
 * Table row that navigates on click (Linear-style row affordance).
 */
export function TableLinkRow({ href, children }: { href: string; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <tr
      role="link"
      tabIndex={0}
      onClick={() => router.push(href)}
      onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); router.push(href); } }}
      className="group cursor-pointer border-b border-border/60 transition-colors hover:bg-accent/5"
    >
      {children}
      <td className="w-8 px-2 py-3">
        <ChevronRight size={16} className="text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
      </td>
    </tr>
  );
}

export function TableCellLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <td className={cn("px-4 py-3", className)} onClick={e => e.stopPropagation()}>
      <Link href={href} className="block text-sm font-medium text-foreground hover:text-accent">{children}</Link>
    </td>
  );
}

interface DetailShellProps {
  breadcrumb: { label: string; href?: string }[];
  title: string;
  subtitle?: string;
  hint?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  contentClassName?: string;
}

/**
 * Detail record layout with breadcrumb trail and optional context hint.
 */
export function DetailShell({
  breadcrumb, title, subtitle, hint, actions, children, contentClassName,
}: DetailShellProps) {
  return (
    // Scroll within the app surface (which is overflow-hidden) so long detail
    // pages (descriptions, epics) aren't clipped.
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <PageHeader title={title} subtitle={subtitle} breadcrumb={breadcrumb}>
        {actions}
      </PageHeader>
      {hint && (
        <div className="border-b border-border bg-muted/30 px-6 py-2.5 text-xs text-muted-foreground">
          {hint}
        </div>
      )}
      <PageContent className={contentClassName}>{children}</PageContent>
    </div>
  );
}
