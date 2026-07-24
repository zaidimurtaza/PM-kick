"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Tag } from "lucide-react";
import {
  LabelChip, LabelSwatch, LABEL_COLOR_OPTIONS,
} from "@/components/pm-badges";
import { cn } from "@/lib/utils";
import type { Label, LabelColor } from "@/lib/types";
import { Popover } from "./popover";
import type { PatchFn } from "./types";

interface OrgLabel extends Label { usageCount?: number }

/**
 * Label editor: shows the task's colour chips and, for managers, an "add label"
 * popover that lists every org label (filterable), toggles membership, and
 * supports inline-creating a new label with a chosen colour. Each change PATCHes
 * the task's full `labelIds` set.
 */
export function LabelPicker({ labels, canManage, onPatch }: {
  labels: Label[]; canManage: boolean; onPatch: PatchFn;
}) {
  const [all, setAll] = useState<OrgLabel[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [color, setColor] = useState<LabelColor>("amber");
  const [busy, setBusy] = useState(false);

  const selectedIds = useMemo(() => new Set(labels.map(l => l.id)), [labels]);

  useEffect(() => {
    if (!canManage || loaded) return;
    let alive = true;
    fetch("/api/labels")
      .then(r => (r.ok ? r.json() : { labels: [] }))
      .then(d => { if (alive) { setAll(d.labels ?? []); setLoaded(true); } })
      .catch(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [canManage, loaded]);

  const filtered = all.filter(l => l.name.toLowerCase().includes(query.trim().toLowerCase()));
  const exactMatch = all.some(l => l.name.toLowerCase() === query.trim().toLowerCase());

  async function toggle(id: string) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    setBusy(true);
    await onPatch({ labelIds: [...next] });
    setBusy(false);
  }

  async function createAndAdd() {
    const name = query.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/labels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, color }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.label) {
        setAll(prev => [...prev, d.label]);
        setQuery("");
        await onPatch({ labelIds: [...selectedIds, d.label.id] });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {labels.map(l => (
        <LabelChip
          key={l.id}
          label={l}
          onRemove={canManage ? () => toggle(l.id) : undefined}
        />
      ))}

      {labels.length === 0 && !canManage && (
        <span className="text-xs text-muted-foreground">No labels</span>
      )}

      {canManage && (
        <Popover
          triggerClassName="rounded-md"
          panelClassName="w-64 p-0"
          trigger={
            <span className="inline-flex h-5 items-center gap-1 rounded-full border border-dashed border-border px-1.5 text-[11px] text-muted-foreground hover:text-foreground">
              <Plus size={11} /> Label
            </span>
          }
        >
          {() => (
            <div className="flex flex-col">
              <div className="border-b border-border p-2">
                <input
                  autoFocus
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Filter or create…"
                  onKeyDown={e => { if (e.key === "Enter" && query.trim() && !exactMatch) createAndAdd(); }}
                  className="w-full rounded-md border border-border bg-transparent px-2 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring/40"
                />
              </div>

              <div className="max-h-56 overflow-y-auto p-1">
                {filtered.length === 0 && !query.trim() && (
                  <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                    {loaded ? "No labels yet." : "Loading…"}
                  </p>
                )}
                {filtered.map(l => {
                  const on = selectedIds.has(l.id);
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => toggle(l.id)}
                      disabled={busy}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted/60 disabled:opacity-60",
                        on && "bg-muted/40",
                      )}
                    >
                      <span className={cn(
                        "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border",
                        on ? "border-[hsl(var(--amber))] bg-[hsl(var(--amber))]" : "border-border",
                      )}>
                        {on && <span className="text-[9px] font-bold leading-none text-white">✓</span>}
                      </span>
                      <LabelSwatch color={l.color} />
                      <span className="min-w-0 flex-1 truncate text-foreground">{l.name}</span>
                      {l.usageCount ? <span className="text-[10px] tabular-nums text-muted-foreground">{l.usageCount}</span> : null}
                    </button>
                  );
                })}
              </div>

              {query.trim() && !exactMatch && (
                <div className="border-t border-border p-2">
                  <div className="mb-1.5 flex flex-wrap gap-1">
                    {LABEL_COLOR_OPTIONS.map(c => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setColor(c)}
                        aria-label={`Colour ${c}`}
                        className={cn(
                          "flex h-5 w-5 items-center justify-center rounded-full transition-transform hover:scale-110",
                          color === c && "ring-2 ring-[hsl(var(--amber))] ring-offset-1 ring-offset-[hsl(var(--card-solid))]",
                        )}
                      >
                        <LabelSwatch color={c} className="h-3 w-3" />
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={createAndAdd}
                    disabled={busy}
                    className="flex w-full items-center gap-1.5 rounded-md bg-muted/60 px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted disabled:opacity-60"
                  >
                    <Tag size={13} className="text-muted-foreground" />
                    Create <span className="font-medium">“{query.trim()}”</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </Popover>
      )}
    </div>
  );
}
