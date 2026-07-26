"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import {
  HEALTH_TOOLTIPS, ISSUE_TYPE_TOOLTIPS, statusBadgeTooltip,
} from "@/lib/badge-tooltips";

export function AccessDenied({ message }: { message?: string }) {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="card-surface max-w-md p-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <path d="M12 9v4M12 17h.01M5.07 19h13.86c1.54 0 2.5-1.67 1.73-3L13.73 4c-.77-1.33-2.69-1.33-3.46 0L3.34 16c-.77 1.33.19 3 1.73 3z" stroke="hsl(var(--destructive))" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </div>
        <h2 className="mb-2 text-base font-semibold text-foreground">Not available for your role</h2>
        <p className="text-sm text-muted-foreground">{message || "Your current role doesn't have access to this page. Switch users from the top-right to explore different roles."}</p>
      </div>
    </div>
  );
}

export function LoadingState() {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-muted border-t-[hsl(var(--amber))]" />
        Loading...
      </div>
    </div>
  );
}

export function EmptyState({ title, message, action }: { title: string; message?: string; action?: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-[280px] items-center justify-center p-8">
      <div className="card-surface max-w-md p-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <path d="M9 12h6M9 16h6M9 8h6M5 4h14v16H5z" stroke="hsl(var(--muted-foreground))" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </div>
        <h2 className="mb-1 text-base font-semibold text-foreground">{title}</h2>
        {message && <p className="mb-4 text-sm text-muted-foreground">{message}</p>}
        {action}
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, children, breadcrumb }: {
  title: string; subtitle?: string; children?: React.ReactNode; breadcrumb?: { label: string; href?: string }[];
}) {
  return (
    <div className="shrink-0 border-b border-border bg-[hsl(var(--card-solid))] px-6 py-3">
      {breadcrumb && breadcrumb.length > 0 && (
        <nav className="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          {breadcrumb.map((item, i) => (
            <span key={i} className="flex items-center gap-1.5">
              {i > 0 && <span>/</span>}
              {item.href ? (
                <Link href={item.href} className="hover:text-foreground transition-colors">{item.label}</Link>
              ) : (
                <span className="text-foreground font-medium">{item.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
      </div>
    </div>
  );
}

export function PageContent({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("px-6", className)}>{children}</div>;
}

export function Tabs({ tabs, active, onChange }: {
  tabs: { key: string; label: string; count?: number }[];
  active: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className="border-b border-border bg-card px-6">
      <div className="flex gap-1 py-2">
        {tabs.map(tab => (
          <button
            key={tab.key}
            onClick={() => onChange(tab.key)}
            className={cn(
              "flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-all",
              active === tab.key
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            )}
          >
            {tab.label}
            {tab.count !== undefined && (
              <span className={cn(
                "rounded-md px-1.5 py-0.5 text-xs font-medium",
                active === tab.key ? "bg-primary-foreground/15 text-primary-foreground" : "bg-muted text-muted-foreground"
              )}>
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

export function FilterBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border bg-[hsl(var(--card-solid))] px-6 py-3">
      {children}
    </div>
  );
}

export function Select({ value, onChange, children, className }: {
  value: string; onChange: (v: string) => void; children: React.ReactNode; className?: string;
}) {
  return (
    <select
      value={value}
      onChange={e => onChange(e.target.value)}
      className={cn(
        "rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20",
        className
      )}
    >
      {children}
    </select>
  );
}

export function Button({ children, onClick, variant = "primary", size = "md", disabled, className, type = "button" }: {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  disabled?: boolean;
  className?: string;
  type?: "button" | "submit";
}) {
  const variants = {
    primary: "bg-primary text-primary-foreground hover:bg-primary/90",
    secondary: "border border-border bg-card text-foreground hover:bg-muted/60",
    ghost: "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
    danger: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
  };
  const sizes = { sm: "px-3 py-1.5 text-xs", md: "px-4 py-2 text-sm" };
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:opacity-40",
        variants[variant], sizes[size], className
      )}
    >
      {children}
    </button>
  );
}

export function StatCard({ label, value, color }: { label: string; value: string | number; color?: string }) {
  return (
    <div className="kpi-tile p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-2xl font-semibold tabular-nums text-foreground", color)}>{value}</div>
    </div>
  );
}

export function HealthBadge({ color }: { color: string }) {
  const config: Record<string, { text: string; bg: string; dot: string }> = {
    green: { text: "text-emerald-700 dark:text-emerald-300", bg: "bg-emerald-50 dark:bg-emerald-950/50", dot: "bg-emerald-500" },
    amber: { text: "text-amber-700 dark:text-amber-300", bg: "bg-amber-50 dark:bg-amber-950/50", dot: "bg-amber-500" },
    red: { text: "text-red-700 dark:text-red-300", bg: "bg-red-50 dark:bg-red-950/50", dot: "bg-red-500" },
  };
  const label = color === "green" ? "On track" : color === "amber" ? "At risk" : "Blocked";
  const style = config[color] || config.green;
  return (
    <span title={HEALTH_TOOLTIPS[color] ?? HEALTH_TOOLTIPS.green} className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium", style.bg, style.text)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", style.dot)} />
      {label}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    active: "bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300",
    completed: "bg-muted text-muted-foreground",
    planned: "bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300",
    done: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
    on_hold: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
    planning: "bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300",
    open: "bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300",
    in_progress: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
    resolved: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
    closed: "bg-muted text-muted-foreground",
    backlog: "bg-muted text-muted-foreground",
    todo: "bg-muted text-foreground",
  };
  const label = status.replace(/_/g, " ");
  return (
    <span title={statusBadgeTooltip(status)} className={cn("inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium capitalize", styles[status] || "bg-muted text-muted-foreground")}>
      {label}
    </span>
  );
}

export function TypeBadge({ type }: { type: string }) {
  const styles: Record<string, string> = {
    bug: "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300",
    request: "bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300",
    complaint: "bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300",
    blocker: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
  };
  return (
    <span title={ISSUE_TYPE_TOOLTIPS[type] ?? `Issue type: ${type}`} className={cn("inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium capitalize", styles[type] || "bg-muted text-muted-foreground")}>
      {type}
    </span>
  );
}

export function Avatar({ initials, size = "sm", color }: { initials: string; size?: "sm" | "md" | "lg"; color?: string }) {
  const sizes = { sm: "h-7 w-7 text-[10px]", md: "h-8 w-8 text-xs", lg: "h-10 w-10 text-sm" };
  return (
    <span
      className={cn("flex shrink-0 items-center justify-center rounded-full font-semibold text-primary-foreground", sizes[size], !color && "bg-primary")}
      style={color ? { background: color } : undefined}
    >
      {initials}
    </span>
  );
}

export function Pagination({ page, totalPages, onPage }: { page: number; totalPages: number; onPage: (p: number) => void }) {
  if (totalPages <= 1) return null;
  return (
    <div className="mt-6 flex items-center justify-center gap-2">
      <Button variant="secondary" size="sm" onClick={() => onPage(Math.max(1, page - 1))} disabled={page === 1}>Previous</Button>
      <span className="text-sm text-muted-foreground">Page {page} of {totalPages}</span>
      <Button variant="secondary" size="sm" onClick={() => onPage(Math.min(totalPages, page + 1))} disabled={page === totalPages}>Next</Button>
    </div>
  );
}

export function Drawer({ open, onClose, title, children, footer }: {
  open: boolean; onClose: () => void; title: string; children: React.ReactNode; footer?: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-md flex-col glass-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="text-base font-semibold text-foreground">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
            <svg width="20" height="20" viewBox="0 0 20 20"><path d="M6 6l8 8M14 6l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
          </button>
        </div>
        <div className="flex-1 overflow-auto p-5">{children}</div>
        {footer && <div className="border-t border-border p-4">{footer}</div>}
      </div>
    </div>
  );
}

export function Modal({ open, onClose, title, children, size = "md" }: {
  open: boolean; onClose: () => void; title: string; children: React.ReactNode;
  size?: "md" | "lg" | "xl";
}) {
  if (!open) return null;
  const width = size === "xl" ? "max-w-3xl" : size === "lg" ? "max-w-2xl" : "max-w-lg";

  const modal = (
    <div className="fixed inset-0 z-[300] overflow-y-auto">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="pointer-events-none relative flex min-h-full items-center justify-center p-4 sm:p-8">
        <div className={cn("pointer-events-auto relative w-full max-h-[min(88vh,720px)] overflow-y-auto rounded-xl border border-border bg-[hsl(var(--card-solid))] p-6 shadow-xl", width)}>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">{title}</h2>
            <button onClick={onClose} className="rounded-lg p-1 text-muted-foreground hover:bg-muted">
              <svg width="20" height="20" viewBox="0 0 20 20"><path d="M6 6l8 8M14 6l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
            </button>
          </div>
          {children}
        </div>
      </div>
    </div>
  );

  if (typeof document === "undefined") return modal;
  return createPortal(modal, document.body);
}

export function DataTable({ headers, children, footer }: { headers: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="card-surface overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] table-fixed">
          <thead>
            <tr className="border-b border-border bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {headers}
              <th className="w-10 px-2 py-3" aria-hidden />
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
      {footer && <div className="border-t border-border bg-muted/20 px-4 py-2 text-xs text-muted-foreground">{footer}</div>}
    </div>
  );
}

export function ClickableRow({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <tr
      className={cn("cursor-pointer border-b border-border/60 transition-colors hover:bg-muted/30", className)}
      onClick={() => { window.location.href = href; }}
    >
      {children}
    </tr>
  );
}

export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between">
      <h2 className="text-sm font-semibold text-foreground">{children}</h2>
      {action}
    </div>
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  return <label className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted-foreground">{children}</label>;
}

/**
 * Single-line text input. `onChange` receives the value, not the event.
 * `type` defaults to "text" — pass "password" for secrets (the default masked
 * nothing, so password fields rendered in the clear) and "email"/"number" to
 * get the right keyboard and browser validation.
 * @param {string} [type] - Native input type
 * @param {string} [autoComplete] - Native autocomplete token (e.g. "current-password")
 */
export function Input({ value, onChange, placeholder, className, onKeyDown, disabled, type = "text", autoComplete, inputMode, name, min, step, autoFocus }: {
  value: string; onChange: (v: string) => void; placeholder?: string; className?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void; disabled?: boolean;
  type?: "text" | "password" | "email" | "number" | "tel" | "url" | "search";
  autoComplete?: string;
  inputMode?: "text" | "numeric" | "decimal" | "email" | "tel" | "url" | "search";
  name?: string;
  min?: number;
  step?: number;
  autoFocus?: boolean;
}) {
  return (
    <input
      type={type}
      autoComplete={autoComplete}
      inputMode={inputMode}
      name={name}
      min={min}
      step={step}
      autoFocus={autoFocus}
      value={value}
      onChange={e => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      disabled={disabled}
      placeholder={placeholder}
      className={cn(
        "w-full rounded-lg border border-border bg-[hsl(var(--card-solid))] px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/20 disabled:opacity-50",
        className
      )}
    />
  );
}

export function Textarea({ value, onChange, rows = 4, placeholder }: {
  value: string; onChange: (v: string) => void; rows?: number; placeholder?: string;
}) {
  return (
    <textarea
      value={value}
      onChange={e => onChange(e.target.value)}
      rows={rows}
      placeholder={placeholder}
      className="w-full rounded-lg border border-border bg-[hsl(var(--card-solid))] px-3 py-2 text-sm focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/20"
    />
  );
}
