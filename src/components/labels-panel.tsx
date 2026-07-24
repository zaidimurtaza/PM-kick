"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Input, SectionTitle } from "@/components/ui";
import { LabelChip, LabelSwatch, LABEL_COLOR_OPTIONS } from "@/components/pm-badges";
import { useUser } from "@/components/user-context";
import { useConfirm } from "@/components/app-dialogs";
import { cn } from "@/lib/utils";
import type { LabelColor } from "@/lib/types";
import { Pencil, Trash2, Check, X, Tag } from "lucide-react";

interface LabelRow {
  id: string;
  name: string;
  color: LabelColor;
  usageCount: number;
}

/** A compact swatch grid for choosing a label colour. */
function ColorPicker({ value, onChange }: { value: LabelColor; onChange: (c: LabelColor) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {LABEL_COLOR_OPTIONS.map(c => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          aria-label={c}
          aria-pressed={value === c}
          className={cn(
            "flex h-6 w-6 items-center justify-center rounded-full border transition-colors",
            value === c
              ? "border-[hsl(var(--amber))] ring-2 ring-[hsl(var(--amber)/0.3)]"
              : "border-border hover:border-muted-foreground",
          )}
        >
          <LabelSwatch color={c} />
        </button>
      ))}
    </div>
  );
}

/**
 * Workspace label taxonomy. Anyone can read; renaming, recolouring and deleting
 * are PM/admin-only (a shared taxonomy shouldn't be reshaped by one contributor),
 * so those controls are hidden for everyone else. Usage counts come from the API
 * so it's clear how many tasks a delete would touch.
 */
export function LabelsPanel() {
  const { user } = useUser();
  const canManage = user?.role === "pm" || user?.role === "admin";
  const { confirm, ConfirmDialog } = useConfirm();

  const [labels, setLabels] = useState<LabelRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState<LabelColor>("amber");
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState<LabelColor>("amber");
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/labels")
      .then(r => (r.ok ? r.json() : { labels: [] }))
      .then((d: { labels?: LabelRow[] }) => setLabels(d.labels || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  async function createLabel() {
    const name = newName.trim();
    if (!name || creating) return;
    setCreating(true);
    setError("");
    try {
      const res = await fetch("/api/labels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, color: newColor }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not create the label.");
      setNewName("");
      setNewColor("amber");
      // The API upserts by name and drives ordering + usage counts, so reload
      // rather than guessing where the new row lands.
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the label.");
    } finally {
      setCreating(false);
    }
  }

  function startEdit(l: LabelRow) {
    setEditingId(l.id);
    setEditName(l.name);
    setEditColor(l.color);
    setError("");
  }

  async function saveEdit(id: string) {
    const name = editName.trim();
    if (!name || savingId) return;
    setSavingId(id);
    setError("");
    try {
      const res = await fetch(`/api/labels/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, color: editColor }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not update the label.");
      setLabels(prev => prev.map(l => (l.id === id
        ? { ...l, name: body.label?.name ?? name, color: body.label?.color ?? editColor }
        : l)));
      setEditingId(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update the label.");
    } finally {
      setSavingId(null);
    }
  }

  async function removeLabel(l: LabelRow) {
    const ok = await confirm({
      title: "Delete label",
      description: l.usageCount > 0
        ? `"${l.name}" is on ${l.usageCount} task${l.usageCount === 1 ? "" : "s"}. Deleting it removes the label from ${l.usageCount === 1 ? "that task" : "those tasks"}.`
        : `Delete "${l.name}"? This can't be undone.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!ok) return;
    setError("");
    try {
      const res = await fetch(`/api/labels/${l.id}`, { method: "DELETE" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Could not delete the label.");
      }
      setLabels(prev => prev.filter(x => x.id !== l.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the label.");
    }
  }

  return (
    <section className="mb-8">
      <SectionTitle>Labels</SectionTitle>
      <p className="mb-3 text-xs text-muted-foreground">
        Labels are shared across the workspace and appear on tasks. {canManage
          ? "Rename, recolour or remove them here — changes apply everywhere they're used."
          : "Only a lead or admin can rename, recolour or delete them."}
      </p>

      {error && (
        <div className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">{error}</div>
      )}

      {canManage && (
        <div className="mb-4 rounded-xl border border-border bg-card p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted-foreground">New label</span>
              <Input
                value={newName}
                onChange={setNewName}
                placeholder="e.g. tech-debt"
                onKeyDown={e => { if (e.key === "Enter") createLabel(); }}
              />
            </div>
            <div>
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted-foreground">Colour</span>
              <ColorPicker value={newColor} onChange={setNewColor} />
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">
              Preview: <LabelChip label={{ name: newName.trim() || "label", color: newColor }} className="align-middle" />
            </span>
            <Button size="sm" onClick={createLabel} disabled={!newName.trim() || creating}>
              {creating ? "Adding…" : "Add label"}
            </Button>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {loading ? (
          <div className="p-5 text-sm text-muted-foreground">Loading labels…</div>
        ) : labels.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Tag size={18} />
            </span>
            <p className="text-sm font-medium text-foreground">No labels yet</p>
            <p className="text-xs text-muted-foreground">
              {canManage ? "Create one above to start tagging tasks." : "A lead or admin can create labels for the workspace."}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {labels.map(l => {
              const editing = editingId === l.id;
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  {editing ? (
                    <>
                      <div className="min-w-[10rem] flex-1">
                        <Input
                          value={editName}
                          onChange={setEditName}
                          autoFocus
                          onKeyDown={e => {
                            if (e.key === "Enter") saveEdit(l.id);
                            if (e.key === "Escape") setEditingId(null);
                          }}
                        />
                      </div>
                      <ColorPicker value={editColor} onChange={setEditColor} />
                      <div className="ml-auto flex items-center gap-1">
                        <Button size="sm" onClick={() => saveEdit(l.id)} disabled={!editName.trim() || savingId === l.id}>
                          <Check size={14} /> {savingId === l.id ? "Saving…" : "Save"}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditingId(null)} disabled={savingId === l.id}>
                          <X size={14} />
                        </Button>
                      </div>
                    </>
                  ) : (
                    <>
                      <LabelChip label={l} />
                      <span className="text-xs text-muted-foreground">
                        {l.usageCount} {l.usageCount === 1 ? "task" : "tasks"}
                      </span>
                      {canManage && (
                        <div className="ml-auto flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEdit(l)}
                            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                            aria-label={`Edit ${l.name}`}
                            title="Rename / recolour"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeLabel(l)}
                            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                            aria-label={`Delete ${l.name}`}
                            title="Delete"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <ConfirmDialog />
    </section>
  );
}
