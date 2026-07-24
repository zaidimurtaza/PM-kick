"use client";

import { useEffect, useState } from "react";
import { Paperclip, Plus, X, ExternalLink, Folder, ChevronRight } from "lucide-react";
import { SectionTitle, Modal, LoadingState } from "@/components/ui";
import type { TaskFileRef, FileKind } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fileIconFor, formatBytes } from "./util";

interface FileNodeLite {
  id: string;
  name: string;
  kind: FileKind;
  mimeType?: string;
  sizeBytes?: number;
}
interface Listing {
  items: FileNodeLite[];
  breadcrumb: { id: string; name: string }[];
  folderId: string;
}

/**
 * Attachments panel: lists linked files (icon, name, size), each opening in a new
 * tab, with a remove control. The "attach" action opens a lightweight browser
 * over the team's file tree and links the chosen file by its node id.
 */
export function Attachments({ slug, taskId, files: initial, canEdit }: {
  slug: string; taskId: string; files: TaskFileRef[]; canEdit: boolean;
}) {
  const [files, setFiles] = useState<TaskFileRef[]>(initial);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");

  async function attach(fileNodeId: string) {
    setError("");
    const res = await fetch(`/api/teams/${slug}/tasks/${taskId}/files`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileNodeId }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setError(d.error || "Could not attach file."); return; }
    if (d.file) setFiles(prev => prev.some(f => f.id === d.file.id) ? prev : [...prev, d.file]);
    setPicking(false);
  }

  async function detach(id: string) {
    setFiles(prev => prev.filter(f => f.id !== id));
    const res = await fetch(`/api/teams/${slug}/tasks/${taskId}/files/${id}`, { method: "DELETE" });
    if (!res.ok) setError("Could not remove attachment.");
  }

  return (
    <section className="card-surface p-5">
      <SectionTitle
        action={
          canEdit
            ? (
              <button
                onClick={() => { setPicking(true); setError(""); }}
                className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                <Plus size={13} /> Attach file
              </button>
            )
            : undefined
        }
      >
        Attachments
      </SectionTitle>

      {error && <p className="mb-3 text-xs text-rose-500">{error}</p>}

      {files.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Paperclip size={15} /> No files attached.
        </div>
      ) : (
        <ul className="space-y-1.5">
          {files.map(f => {
            const Icon = fileIconFor(f.mimeType, f.name);
            return (
              <li
                key={f.id}
                className="group flex items-center gap-2.5 rounded-lg border border-border px-2.5 py-2 transition-colors hover:bg-muted/40"
              >
                <Icon size={18} className="shrink-0 text-muted-foreground" />
                <a
                  href={`/api/files/${f.fileNodeId}/content`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium text-foreground hover:text-accent"
                >
                  <span className="truncate">{f.name}</span>
                  <ExternalLink size={12} className="shrink-0 opacity-0 transition-opacity group-hover:opacity-60" />
                </a>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatBytes(f.sizeBytes)}</span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => detach(f.id)}
                    aria-label="Remove attachment"
                    className="shrink-0 rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
                  >
                    <X size={14} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {picking && <FilePickerModal slug={slug} onClose={() => setPicking(false)} onPick={attach} />}
    </section>
  );
}

/**
 * Modal file browser over the team's file tree; clicking a file attaches it.
 * Mounted only while open (the parent guards with `{picking && …}`), so the
 * fetch runs from an async effect body — no synchronous setState to flip a
 * spinner. Loading is derived, not stored.
 */
function FilePickerModal({ slug, onClose, onPick }: {
  slug: string; onClose: () => void; onPick: (fileNodeId: string) => void;
}) {
  const [teamId, setTeamId] = useState<string | null>(null);
  const [listing, setListing] = useState<Listing | null>(null);
  const [navigating, setNavigating] = useState(false);
  const [error, setError] = useState("");
  const loading = listing === null && !error;

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/files?team=${slug}`);
        if (!res.ok) throw new Error();
        const d = await res.json();
        const proj = d.projects?.[0];
        if (!proj) throw new Error("no-files");
        if (alive) setTeamId(proj.projectId);
        await loadFolder(proj.projectId, null, alive);
      } catch {
        if (alive) setError("Could not load files.");
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  async function loadFolder(tid: string, parentId: string | null, alive = true) {
    setNavigating(true);
    setError("");
    const params = new URLSearchParams({ team: slug, projectId: tid });
    if (parentId) params.set("parentId", parentId);
    try {
      const res = await fetch(`/api/files?${params}`);
      if (!res.ok) throw new Error();
      const d = await res.json();
      if (alive) setListing({ items: d.items ?? [], breadcrumb: d.breadcrumb ?? [], folderId: d.folderId });
    } catch {
      if (alive) setError("Could not load folder.");
    } finally {
      if (alive) setNavigating(false);
    }
  }

  const folders = listing?.items.filter(i => i.kind === "folder") ?? [];
  const docs = listing?.items.filter(i => i.kind === "file") ?? [];

  return (
    <Modal open onClose={onClose} title="Attach a file" size="lg">
      {/* Breadcrumb */}
      {listing && teamId && (
        <nav className="mb-3 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          {listing.breadcrumb.map((b, i) => (
            <span key={b.id} className="flex items-center gap-1">
              {i > 0 && <ChevronRight size={12} />}
              <button
                onClick={() => loadFolder(teamId, b.id)}
                className={cn("hover:text-foreground", i === listing.breadcrumb.length - 1 && "font-medium text-foreground")}
              >
                {b.name}
              </button>
            </span>
          ))}
        </nav>
      )}

      <div className="max-h-[50vh] min-h-[200px] overflow-y-auto rounded-lg border border-border">
        {loading || navigating ? (
          <div className="py-10"><LoadingState /></div>
        ) : error ? (
          <p className="p-6 text-center text-sm text-rose-500">{error}</p>
        ) : folders.length === 0 && docs.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">This folder is empty.</p>
        ) : (
          <ul className="divide-y divide-border/60">
            {folders.map(f => (
              <li key={f.id}>
                <button
                  onClick={() => teamId && loadFolder(teamId, f.id)}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-muted/50"
                >
                  <Folder size={17} className="shrink-0 text-[hsl(var(--amber))]" />
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">{f.name}</span>
                  <ChevronRight size={15} className="shrink-0 text-muted-foreground" />
                </button>
              </li>
            ))}
            {docs.map(f => {
              const Icon = fileIconFor(f.mimeType ?? "", f.name);
              return (
                <li key={f.id}>
                  <button
                    onClick={() => onPick(f.id)}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-muted/50"
                  >
                    <Icon size={17} className="shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate text-foreground">{f.name}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatBytes(f.sizeBytes ?? 0)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Click a file to attach it to this task.</p>
    </Modal>
  );
}
