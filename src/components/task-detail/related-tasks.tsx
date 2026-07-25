"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, X } from "lucide-react";
import { StatusIcon } from "@/components/board-icons";
import { TaskTypeIcon } from "@/components/pm-badges";
import type { TaskLinkRef, TaskLinkType } from "@/lib/types";
import { cn } from "@/lib/utils";

const LINK_LABELS: Record<TaskLinkType, string> = {
  relates_to: "Related",
  blocks: "Blocks",
  duplicates: "Duplicate of",
};

/**
 * Sidebar "Related" panel — structured task links plus quick add.
 * Renders like Linear: compact rows with status icon and truncated title.
 */
export function RelatedTasks({
  slug,
  taskId,
  links,
  canEdit,
  onLinksChange,
}: {
  slug: string;
  taskId: string;
  links: TaskLinkRef[];
  canEdit: boolean;
  onLinksChange: (links: TaskLinkRef[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const relates = links.filter(l => l.type === "relates_to");
  const blocks = links.filter(l => l.type === "blocks");
  const duplicates = links.filter(l => l.type === "duplicates");

  async function addLink() {
    const target = query.trim();
    if (!target || saving) return;
    setSaving(true);
    setError("");
    const body = /^[0-9a-f-]{36}$/i.test(target)
      ? { targetTaskId: target, type: "relates_to" as TaskLinkType }
      : { targetKey: target.toUpperCase(), type: "relates_to" as TaskLinkType };
    const res = await fetch(`/api/teams/${slug}/tasks/${taskId}/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const d = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError(d.error || "Could not link task.");
      return;
    }
    if (d.link) {
      onLinksChange([...links, d.link]);
      setQuery("");
      setAdding(false);
    }
  }

  async function removeLink(linkId: string) {
    const prev = links;
    onLinksChange(links.filter(l => l.linkId !== linkId));
    const res = await fetch(`/api/teams/${slug}/tasks/${taskId}/links/${linkId}`, { method: "DELETE" });
    if (!res.ok) onLinksChange(prev);
  }

  if (links.length === 0 && !canEdit) return null;

  return (
    <aside className="card-surface p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Related</h2>
        {canEdit && (
          <button
            type="button"
            onClick={() => setAdding(v => !v)}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
          >
            <Plus size={13} /> Add
          </button>
        )}
      </div>

      {adding && (
        <div className="mb-3 space-y-2">
          <input
            autoFocus
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") addLink(); if (e.key === "Escape") setAdding(false); }}
            placeholder="ENG-142 or paste task URL"
            className="w-full rounded-md border border-border bg-transparent px-2.5 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring/40"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAdding(false)} className="text-xs text-muted-foreground hover:text-foreground">Cancel</button>
            <button
              type="button"
              onClick={addLink}
              disabled={!query.trim() || saving}
              className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground disabled:opacity-40"
            >
              {saving ? "Linking…" : "Link"}
            </button>
          </div>
          {error && <p className="text-xs text-rose-500">{error}</p>}
        </div>
      )}

      {relates.length === 0 && blocks.length === 0 && duplicates.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {canEdit ? "Paste a task link in the description or comments — it appears here automatically." : "No related tasks."}
        </p>
      ) : (
        <div className="space-y-4">
          {relates.length > 0 && (
            <LinkGroup links={relates} canEdit={canEdit} onRemove={removeLink} />
          )}
          {blocks.length > 0 && (
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {LINK_LABELS.blocks}
              </p>
              <LinkGroup links={blocks} canEdit={canEdit} onRemove={removeLink} />
            </div>
          )}
          {duplicates.length > 0 && (
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {LINK_LABELS.duplicates}
              </p>
              <LinkGroup links={duplicates} canEdit={canEdit} onRemove={removeLink} />
            </div>
          )}
        </div>
      )}
    </aside>
  );
}

function LinkGroup({
  links,
  canEdit,
  onRemove,
}: {
  links: TaskLinkRef[];
  canEdit: boolean;
  onRemove: (linkId: string) => void;
}) {
  return (
    <ul className="space-y-0.5">
      {links.map(l => (
        <li key={l.linkId} className="group flex items-center gap-1">
          <Link
            href={`/teams/${l.task.teamSlug}/tasks/${l.task.id}`}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1.5 text-sm transition-colors hover:bg-muted/50"
          >
            <StatusIcon status={l.task.status} size={14} />
            <span className="min-w-0 truncate text-foreground">{l.task.title}</span>
          </Link>
          {canEdit && (
            <button
              type="button"
              onClick={() => onRemove(l.linkId)}
              aria-label="Remove link"
              className="shrink-0 rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
            >
              <X size={13} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Compact related row for inline lists (optional export). */
export function RelatedTaskRow({ link }: { link: TaskLinkRef }) {
  return (
    <Link
      href={`/teams/${link.task.teamSlug}/tasks/${link.task.id}`}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-md border border-border/70 bg-muted/30 px-2 py-1 text-[13px] no-underline transition-colors hover:bg-muted/60",
      )}
    >
      <TaskTypeIcon type={link.task.type} size={12} />
      <span className="font-mono-ui text-[11px] text-muted-foreground">{link.task.taskKey}</span>
      <span className="truncate text-foreground">{link.task.title}</span>
    </Link>
  );
}
