"use client";

import { useState } from "react";
import { CheckSquare, Square, X, ListChecks } from "lucide-react";
import { SectionTitle } from "@/components/ui";
import type { ChecklistItem } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Optimistic items carry a temporary id until the server hands back the real row. */
const isTemp = (id: string) => id.startsWith("temp-");
const byPosition = (items: ChecklistItem[]) => [...items].sort((a, b) => a.position - b.position);

/**
 * Checklist panel: a progress meter, a list of toggleable items with delete
 * controls, and an "add item" field (Enter to add). Every mutation is optimistic
 * and rolls back on failure. Editable by anyone who can edit the task; viewers
 * see a read-only list.
 */
export function Checklist({ slug, taskId, items: initial, canEdit }: {
  slug: string; taskId: string; items: ChecklistItem[]; canEdit: boolean;
}) {
  const [items, setItems] = useState<ChecklistItem[]>(byPosition(initial));
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");

  const done = items.filter(i => i.done).length;
  const total = items.length;
  const pct = total ? Math.round((done / total) * 100) : 0;

  async function add() {
    const body = draft.trim();
    if (!body || adding) return;
    setAdding(true);
    setError("");
    setDraft("");
    const tempId = `temp-${Date.now()}`;
    const position = items.length ? Math.max(...items.map(i => i.position)) + 1 : 0;
    const optimistic: ChecklistItem = { id: tempId, taskId, body, done: false, position };
    setItems(prev => [...prev, optimistic]);

    const res = await fetch(`/api/teams/${slug}/tasks/${taskId}/checklist`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body }),
    });
    setAdding(false);
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.item) {
      setItems(prev => prev.filter(i => i.id !== tempId)); // rollback
      setDraft(body); // let the author retry without retyping
      setError(d.error || "Could not add item.");
      return;
    }
    setItems(prev => byPosition(prev.map(i => (i.id === tempId ? d.item : i))));
  }

  async function toggle(item: ChecklistItem) {
    if (isTemp(item.id)) return;
    const next = !item.done;
    setError("");
    setItems(prev => prev.map(i => (i.id === item.id ? { ...i, done: next } : i)));
    const res = await fetch(`/api/teams/${slug}/tasks/${taskId}/checklist/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ done: next }),
    });
    if (!res.ok) {
      setItems(prev => prev.map(i => (i.id === item.id ? { ...i, done: item.done } : i))); // rollback
      setError("Could not update item.");
    }
  }

  async function remove(item: ChecklistItem) {
    if (isTemp(item.id)) return;
    const prev = items;
    setError("");
    setItems(p => p.filter(i => i.id !== item.id));
    const res = await fetch(`/api/teams/${slug}/tasks/${taskId}/checklist/${item.id}`, { method: "DELETE" });
    if (!res.ok) { setItems(prev); setError("Could not delete item."); }
  }

  return (
    <section className="card-surface p-5">
      <SectionTitle
        action={
          total > 0
            ? <span className="text-xs font-medium tabular-nums text-muted-foreground">{done}/{total}</span>
            : undefined
        }
      >
        Checklist
      </SectionTitle>

      {total > 0 && (
        <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-[hsl(var(--amber))] transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}

      {error && <p className="mb-3 text-xs text-rose-500">{error}</p>}

      {total === 0 ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <ListChecks size={15} /> No checklist items{canEdit ? " — add one below." : " yet."}
        </div>
      ) : (
        <ul className="space-y-0.5">
          {items.map(item => (
            <li
              key={item.id}
              className="group flex items-start gap-2 rounded-md px-1.5 py-1 hover:bg-muted/40"
            >
              <button
                type="button"
                onClick={() => toggle(item)}
                disabled={!canEdit || isTemp(item.id)}
                aria-label={item.done ? "Mark not done" : "Mark done"}
                aria-pressed={item.done}
                className={cn("mt-0.5 shrink-0 rounded", canEdit && !isTemp(item.id) ? "cursor-pointer" : "cursor-default")}
              >
                {item.done
                  ? <CheckSquare size={16} className="text-[hsl(var(--amber))]" />
                  : <Square size={16} className="text-muted-foreground" />}
              </button>
              <span className={cn("min-w-0 flex-1 break-words text-sm", item.done ? "text-muted-foreground line-through" : "text-foreground")}>
                {item.body}
              </span>
              {canEdit && !isTemp(item.id) && (
                <button
                  type="button"
                  onClick={() => remove(item)}
                  aria-label="Delete item"
                  className="shrink-0 rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
                >
                  <X size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {canEdit && (
        <div className="mt-3">
          <input
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
            placeholder="Add an item…  (Enter to add)"
            className="w-full rounded-lg border border-border bg-[hsl(var(--card-solid))] px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/20"
          />
        </div>
      )}
    </section>
  );
}
