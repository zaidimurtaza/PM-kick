"use client";

import { useState } from "react";
import { GitBranch, Plus, X } from "lucide-react";
import { SectionTitle } from "@/components/ui";
import { TaskRefChip } from "@/components/task-ref-chip";
import type { TaskLinkRef, TaskLinkType } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Relation type the current task can create (it is always the link's source). */
const ADD_RELATIONS: { value: TaskLinkType; label: string }[] = [
  { value: "blocks", label: "Blocks" },
  { value: "relates_to", label: "Relates to" },
  { value: "duplicates", label: "Duplicates" },
];

/** Human heading for each (type, direction) pair, in display order. */
const GROUPS: { key: string; label: string; match: (l: TaskLinkRef) => boolean }[] = [
  { key: "blocks", label: "Blocks", match: l => l.type === "blocks" && l.direction === "outward" },
  { key: "blocked_by", label: "Blocked by", match: l => l.type === "blocks" && l.direction === "inward" },
  { key: "relates_to", label: "Relates to", match: l => l.type === "relates_to" },
  { key: "duplicates", label: "Duplicates", match: l => l.type === "duplicates" && l.direction === "outward" },
  { key: "duplicated_by", label: "Duplicated by", match: l => l.type === "duplicates" && l.direction === "inward" },
];

/**
 * Linked-tasks panel: relations grouped under human headings, each row an
 * interactive task chip with a remove control. The add form links the current
 * task to another by key (ENG-12) and surfaces "key not found" errors inline.
 */
export function LinkedTasks({ slug, taskId, links: initial, canEdit }: {
  slug: string; taskId: string; links: TaskLinkRef[]; canEdit: boolean;
}) {
  const [links, setLinks] = useState<TaskLinkRef[]>(initial);
  const [adding, setAdding] = useState(false);
  const [relation, setRelation] = useState<TaskLinkType>("blocks");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function refresh() {
    const res = await fetch(`/api/teams/${slug}/tasks/${taskId}/links`);
    if (res.ok) { const d = await res.json(); setLinks(d.links ?? []); }
  }

  async function add() {
    const targetKey = key.trim().toUpperCase();
    if (!targetKey || busy) return;
    setBusy(true);
    setError("");
    const res = await fetch(`/api/teams/${slug}/tasks/${taskId}/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: relation, targetKey }),
    });
    setBusy(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "Could not create link.");
      return;
    }
    setKey("");
    setAdding(false);
    await refresh();
  }

  async function remove(linkId: string) {
    setLinks(prev => prev.filter(l => l.linkId !== linkId));
    const res = await fetch(`/api/teams/${slug}/tasks/${taskId}/links/${linkId}`, { method: "DELETE" });
    if (!res.ok) await refresh();
  }

  return (
    <section className="card-surface p-5">
      <SectionTitle
        action={
          canEdit
            ? (
              <button
                onClick={() => { setAdding(a => !a); setError(""); }}
                className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                <Plus size={13} /> Add link
              </button>
            )
            : undefined
        }
      >
        Linked tasks
      </SectionTitle>

      {adding && (
        <div className="mb-4 rounded-lg border border-border bg-muted/30 p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={relation}
              onChange={e => setRelation(e.target.value as TaskLinkType)}
              className="rounded-lg border border-border bg-card px-2 py-1.5 text-sm text-foreground focus:outline-none"
            >
              {ADD_RELATIONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
            <input
              value={key}
              onChange={e => setKey(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") add(); }}
              placeholder="Task key, e.g. ENG-12"
              className="min-w-0 flex-1 rounded-lg border border-border bg-card px-2 py-1.5 font-mono-ui text-sm uppercase text-foreground placeholder:font-sans placeholder:normal-case placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring/40"
            />
            <button
              type="button"
              onClick={add}
              disabled={!key.trim() || busy}
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40"
            >
              {busy ? "Linking…" : "Link"}
            </button>
          </div>
          {error && <p className="mt-2 text-xs text-rose-500">{error}</p>}
        </div>
      )}

      {links.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <GitBranch size={15} /> No linked tasks.
        </div>
      ) : (
        <div className="space-y-3">
          {GROUPS.map(group => {
            const rows = links.filter(group.match);
            if (rows.length === 0) return null;
            return (
              <div key={group.key}>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{group.label}</p>
                <ul className="space-y-1">
                  {rows.map(l => (
                    <li
                      key={l.linkId}
                      className={cn(
                        "group flex items-center gap-2 rounded-md border border-transparent px-1.5 py-1 hover:border-border hover:bg-muted/40",
                      )}
                    >
                      <TaskRefChip refData={l.task} />
                      <span className="min-w-0 flex-1 truncate text-sm text-foreground">{l.task.title}</span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => remove(l.linkId)}
                          aria-label="Remove link"
                          className="shrink-0 rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
