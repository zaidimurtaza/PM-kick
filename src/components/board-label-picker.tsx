"use client";

import { useEffect, useRef, useState } from "react";
import { Tag, ChevronDown, Check } from "lucide-react";
import type { Label } from "@/lib/types";
import { LabelSwatch } from "@/components/pm-badges";
import { cn } from "@/lib/utils";

/**
 * Multi-select label pill for the create composer. Renders as a property pill
 * that opens a checklist popover; selection is a list of label ids so the create
 * POST can send `labelIds` straight through.
 */
export function LabelMultiSelect({ labels, selected, onChange }: {
  labels: Label[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const sel = new Set(selected);
  const count = selected.length;

  function toggle(id: string) {
    const next = new Set(sel);
    if (next.has(id)) next.delete(id); else next.add(id);
    onChange([...next]);
  }

  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className={cn(
          "inline-flex h-7 items-center gap-1.5 rounded-full border border-border px-2.5 text-xs transition-colors hover:bg-muted/60",
          count ? "text-foreground" : "text-muted-foreground",
        )}
      >
        <Tag size={13} className={count ? "" : "text-muted-foreground"} />
        {count ? `${count} label${count > 1 ? "s" : ""}` : "Labels"}
        <ChevronDown size={11} className="opacity-50" />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 max-h-60 w-56 overflow-auto rounded-lg border border-border bg-[hsl(var(--card-solid))] p-1 shadow-xl">
          {labels.length === 0 ? (
            <p className="px-2 py-3 text-center text-xs text-muted-foreground">No labels yet</p>
          ) : (
            labels.map(l => (
              <button
                type="button"
                key={l.id}
                onClick={() => toggle(l.id)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted/60"
              >
                <LabelSwatch color={l.color} />
                <span className="min-w-0 flex-1 truncate text-foreground">{l.name}</span>
                {sel.has(l.id) && <Check size={13} className="shrink-0 text-[hsl(var(--amber))]" />}
              </button>
            ))
          )}
        </div>
      )}
    </span>
  );
}
