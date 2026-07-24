"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Small anchored popover used by the inline property editors. Manages its own
 * open state, closes on outside-click or Escape, and passes a `close` callback
 * to its panel. When `disabled`, the trigger renders inert (no menu, no hover),
 * so read-only viewers see the value without an affordance to change it.
 */
export function Popover({
  trigger, children, align = "start", panelClassName, disabled, triggerClassName,
}: {
  trigger: ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "start" | "end";
  panelClassName?: string;
  triggerClassName?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") setOpen(false); }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (disabled) {
    return <div className={cn("inline-flex max-w-full items-center", triggerClassName)}>{trigger}</div>;
  }

  return (
    <div ref={ref} className="relative inline-flex max-w-full">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className={cn(
          "inline-flex max-w-full items-center rounded-md text-left transition-colors hover:bg-muted/60",
          triggerClassName,
        )}
      >
        {trigger}
      </button>
      {open && (
        <div
          className={cn(
            "absolute top-full z-50 mt-1 min-w-[12rem] rounded-lg border border-border bg-[hsl(var(--card-solid))] p-1 shadow-xl",
            align === "end" ? "right-0" : "left-0",
            panelClassName,
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/** A selectable row inside a popover menu, with a check for the active option. */
export function MenuItem({ selected, onClick, children }: {
  selected?: boolean; onClick: () => void; children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-muted/60",
        selected && "bg-muted/40",
      )}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
      {selected && <Check size={14} className="shrink-0 text-[hsl(var(--amber))]" />}
    </button>
  );
}
