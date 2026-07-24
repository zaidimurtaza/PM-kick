"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { ChevronDown } from "lucide-react";

interface Option {
  value: string;
  label: string;
}

interface InlineSelectProps {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void | Promise<void>;
  disabled?: boolean;
  className?: string;
}

/**
 * Linear-style inline property dropdown for triage fields.
 */
export function InlineSelect({ label, value, options, onChange, disabled, className }: InlineSelectProps) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const current = options.find(o => o.value === value);

  async function pick(next: string) {
    if (next === value || saving) return;
    setSaving(true);
    setOpen(false);
    try {
      await onChange(next);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={cn("relative", className)}>
      <button
        type="button"
        disabled={disabled || saving}
        onClick={() => setOpen(v => !v)}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-left text-sm transition-colors hover:border-accent/40 disabled:opacity-50"
      >
        <span>
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
          <span className="font-medium capitalize text-foreground">{current?.label || value}</span>
        </span>
        <ChevronDown size={14} className="shrink-0 text-muted-foreground" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <ul className="absolute left-0 right-0 z-50 mt-1 max-h-48 overflow-auto rounded-lg border border-border bg-card py-1 shadow-lg">
            {options.map(opt => (
              <li key={opt.value}>
                <button
                  type="button"
                  onClick={() => pick(opt.value)}
                  className={cn(
                    "w-full px-3 py-2 text-left text-sm capitalize hover:bg-muted",
                    opt.value === value && "bg-accent/10 font-semibold text-accent"
                  )}
                >
                  {opt.label}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export const ISSUE_STATUS_OPTIONS: Option[] = [
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In progress" },
  { value: "resolved", label: "Resolved" },
  { value: "closed", label: "Closed" },
];

export const ISSUE_SEVERITY_OPTIONS: Option[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "critical", label: "Critical" },
];

export const STORY_STATUS_OPTIONS: Option[] = [
  { value: "backlog", label: "Backlog" },
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
];
