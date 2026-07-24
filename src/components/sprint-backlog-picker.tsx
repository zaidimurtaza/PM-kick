"use client";

import { useEffect, useState } from "react";
import { Button, Modal } from "@/components/ui";
import { StatusIcon } from "@/components/board-icons";
import { formatRecordKey } from "@/lib/formatters";

interface BacklogCandidate {
  id: string;
  title: string;
  status: string;
  points: number;
  externalTicketId: string;
  ownerName: string;
  epicTitle: string;
}

interface SprintBacklogPickerProps {
  onClose: () => void;
  slug: string;
  sprintId: string;
  sprintName: string;
  /** Called after tasks were successfully pulled in, so the sprint can reload. */
  onAdded: () => void;
}

/**
 * Pulls unassigned backlog work into a sprint. Sprint scope used to be fixed at
 * task-creation time, which meant a sprint could never actually be planned —
 * only guessed at while typing each task.
 *
 * Mount it only while it should be open: a fresh mount is what resets the
 * selection and re-reads the backlog.
 */
export function SprintBacklogPicker({ onClose, slug, sprintId, sprintName, onAdded }: SprintBacklogPickerProps) {
  const [candidates, setCandidates] = useState<BacklogCandidate[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");

  useEffect(() => {
    let active = true;
    // sprintId=none is the backlog: everything not yet committed to a time box.
    fetch(`/api/teams/${slug}/tasks?sprintId=none`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error("Could not load the backlog"))))
      .then(d => { if (active) setCandidates(d.tasks || []); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Could not load the backlog"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug]);

  function toggle(id: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function add() {
    const ids = [...selected];
    if (ids.length === 0) return;
    setSaving(true);
    setError("");
    const results = await Promise.all(ids.map(id =>
      fetch(`/api/teams/${slug}/tasks/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sprintId }),
      }),
    ));
    setSaving(false);
    const failed = results.find(r => !r.ok);
    if (failed) {
      const body = await failed.json().catch(() => ({}));
      setError(body.error || "Some tasks could not be moved.");
      // Still refresh: whatever did succeed is now in the sprint.
      onAdded();
      return;
    }
    onAdded();
    onClose();
  }

  const needle = filter.trim().toLowerCase();
  const visible = needle
    ? candidates.filter(c => `${c.title} ${c.externalTicketId} ${c.epicTitle}`.toLowerCase().includes(needle))
    : candidates;

  return (
    <Modal open onClose={onClose} size="xl" title={`Add backlog work to ${sprintName}`}>
      <div className="space-y-3">
        <input
          value={filter}
          onChange={e => setFilter(e.target.value)}
          placeholder="Filter backlog…"
          className="w-full rounded-lg border border-border bg-card/80 px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/20"
        />

        {error && (
          <p className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">{error}</p>
        )}

        {loading && <p className="py-6 text-center text-sm text-muted-foreground">Loading backlog…</p>}

        {!loading && visible.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nothing in the backlog. Create tasks on the Tasks page first.
          </p>
        )}

        <ul className="max-h-[45vh] divide-y divide-border/60 overflow-y-auto">
          {visible.map(c => (
            <li key={c.id}>
              <label className="flex cursor-pointer items-center gap-2 px-1 py-2 hover:bg-muted/40">
                <input
                  type="checkbox"
                  checked={selected.has(c.id)}
                  onChange={() => toggle(c.id)}
                  className="h-3.5 w-3.5 accent-[hsl(var(--amber))]"
                />
                <StatusIcon status={c.status} />
                <span className="w-16 shrink-0 truncate font-mono text-[11px] text-muted-foreground">
                  {c.externalTicketId || formatRecordKey(c.id)}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{c.epicTitle} · {c.points} pts · {c.ownerName}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-4 flex items-center justify-end gap-2 border-t border-border pt-4">
        <span className="mr-auto text-xs text-muted-foreground">{selected.size} selected</span>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={add} disabled={saving || selected.size === 0}>
          {saving ? "Adding…" : `Add ${selected.size || ""} to sprint`.trim()}
        </Button>
      </div>
    </Modal>
  );
}
