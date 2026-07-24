"use client";

import { useCallback, useEffect, useState } from "react";
import { Maximize2, Minimize2, X, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Linear-style creation dialog.
 *
 * Layout mirrors Linear's "New issue" composer: a breadcrumb chip header instead
 * of a heavy modal title, a borderless title field that reads as the document
 * heading, a description below it, a row of property pills, then a footer with
 * "Create more" and the primary action.
 */
export function CreateDialog({
  open, onClose, context, entity, children, properties, error,
  createMore, onCreateMoreChange, submitLabel, onSubmit, submitting, canSubmit = true, footerLeft,
}: {
  open: boolean;
  onClose: () => void;
  /** Breadcrumb chip — the team/workspace this record lands in. */
  context?: { label: string; initials?: string };
  /** e.g. "New task" — the breadcrumb leaf. */
  entity: string;
  children: React.ReactNode;
  /** Pill row rendered under the content. */
  properties?: React.ReactNode;
  error?: string;
  createMore?: boolean;
  onCreateMoreChange?: (v: boolean) => void;
  submitLabel: string;
  onSubmit: () => void;
  submitting?: boolean;
  canSubmit?: boolean;
  footerLeft?: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);

  // Closing resets the expanded state — callers keep this component mounted
  // across opens, so it can't be reset on mount.
  const close = useCallback(() => { setExpanded(false); onClose(); }, [onClose]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && canSubmit && !submitting) onSubmit();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, canSubmit, submitting, close, onSubmit]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="fixed inset-0 bg-black/40 backdrop-blur-[2px]" onClick={close} />
      <div className="pointer-events-none relative flex min-h-full items-start justify-center p-4 sm:p-8 md:pt-[12vh]">
        <div
          className={cn(
            "pointer-events-auto relative w-full rounded-xl border border-border bg-[hsl(var(--card-solid))] shadow-2xl transition-[max-width]",
            expanded ? "max-w-4xl" : "max-w-2xl",
          )}
        >
          {/* Breadcrumb header */}
          <div className="flex items-center gap-2 px-4 pt-3.5 pb-1">
            {context && (
              <>
                <span className="flex items-center gap-1.5 rounded-md border border-border px-1.5 py-0.5 text-xs font-medium text-foreground">
                  <span className="flex h-3.5 w-3.5 items-center justify-center rounded-[3px] bg-primary text-[8px] font-bold text-primary-foreground">
                    {(context.initials ?? context.label.slice(0, 2)).toUpperCase()}
                  </span>
                  {context.label}
                </span>
                <span className="text-xs text-muted-foreground">›</span>
              </>
            )}
            <span className="text-xs font-medium text-muted-foreground">{entity}</span>
            <div className="ml-auto flex items-center gap-0.5">
              <button
                onClick={() => setExpanded(v => !v)}
                title={expanded ? "Collapse" : "Expand"}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
              <button onClick={close} title="Close" className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="px-4 pb-2 pt-1">{children}</div>

          {properties && <div className="flex flex-wrap items-center gap-1.5 px-4 pb-3">{properties}</div>}

          {error && <p className="px-4 pb-2 text-sm text-destructive">{error}</p>}

          <div className="flex items-center gap-3 border-t border-border px-4 py-3">
            <div className="flex items-center gap-2">{footerLeft}</div>
            <div className="ml-auto flex items-center gap-3">
              {onCreateMoreChange && (
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <Toggle checked={!!createMore} onChange={onCreateMoreChange} />
                  Create more
                </label>
              )}
              <button
                onClick={onSubmit}
                disabled={!canSubmit || submitting}
                className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-40"
              >
                {submitting ? "Creating…" : submitLabel}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-4 w-7 shrink-0 rounded-full transition-colors",
        checked ? "bg-primary" : "bg-muted-foreground/30",
      )}
    >
      <span className={cn("absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all", checked ? "left-3.5" : "left-0.5")} />
    </button>
  );
}

/** Borderless heading-sized title field. */
export function DialogTitleInput({ value, onChange, placeholder, onSubmit }: {
  value: string; onChange: (v: string) => void; placeholder: string; onSubmit?: () => void;
}) {
  return (
    <input
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder}
      autoFocus
      onKeyDown={e => { if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) { e.preventDefault(); onSubmit?.(); } }}
      className="w-full bg-transparent py-1 text-lg font-medium text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
    />
  );
}

/**
 * Property pill: a native <select> laid transparently over a styled chip, so the
 * chip can show an icon and the selected label while keyboard/native behaviour
 * is preserved.
 */
export function PropertyPill({ value, onChange, options, icon, placeholder, required, className }: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  icon?: React.ReactNode;
  /** Shown when value is empty. */
  placeholder: string;
  required?: boolean;
  className?: string;
}) {
  const selected = options.find(o => o.value === value);
  const empty = !selected || selected.value === "";
  const missing = required && empty;
  return (
    <span
      className={cn(
        "relative inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors",
        missing ? "border-amber-400/70 text-amber-600" : "border-border text-foreground hover:bg-muted/60",
        className,
      )}
    >
      {icon && <span className={cn("flex items-center", empty && "text-muted-foreground")}>{icon}</span>}
      <span className={cn("max-w-[160px] truncate", empty && !missing && "text-muted-foreground")}>
        {empty ? placeholder : selected.label}
      </span>
      <ChevronDown size={11} className="opacity-50" />
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        aria-label={placeholder}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </span>
  );
}

/** Date pill. Shows the placeholder as a prefix so the field reads as a property. */
export function PropertyDate({ value, onChange, label, icon, required }: {
  value: string; onChange: (v: string) => void; label: string; icon?: React.ReactNode; required?: boolean;
}) {
  const missing = required && !value;
  return (
    <span
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs",
        missing ? "border-amber-400/70 text-amber-600" : "border-border text-foreground",
      )}
    >
      {icon && <span className={cn("flex items-center", !value && "text-muted-foreground")}>{icon}</span>}
      <span className={cn(!value && "text-muted-foreground")}>{label}</span>
      <input
        type="date"
        value={value}
        onChange={e => onChange(e.target.value)}
        aria-label={label}
        className="bg-transparent text-xs text-foreground focus:outline-none"
      />
    </span>
  );
}

/** Free-text pill, for short values like story points. */
export function PropertyInput({ value, onChange, placeholder, icon, width = "w-24" }: {
  value: string; onChange: (v: string) => void; placeholder: string; icon?: React.ReactNode; width?: string;
}) {
  return (
    <span className={cn("inline-flex h-7 items-center gap-1.5 rounded-full border border-border px-2.5 text-xs", width)}>
      {icon && <span className="flex shrink-0 items-center text-muted-foreground">{icon}</span>}
      <input
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full min-w-0 bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
      />
    </span>
  );
}
