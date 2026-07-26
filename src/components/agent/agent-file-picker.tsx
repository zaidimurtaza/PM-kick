"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check, Folder, FileText, FileSpreadsheet, Presentation, File,
} from "lucide-react";
import { Modal, LoadingState } from "@/components/ui";
import { FileThumbnail, isImageFile } from "./file-thumbnail";
import { cn } from "@/lib/utils";

interface FileItem {
  id: string;
  name: string;
  kind: "file" | "folder";
  sizeBytes?: number;
  mimeType?: string;
}

interface BreadcrumbItem { id: string; name: string }

interface Listing {
  items: FileItem[];
  breadcrumb: BreadcrumbItem[];
  folderId: string;
}

export interface PickedFile {
  fileId: string;
  name: string;
  mimeType?: string;
}

function formatSize(bytes?: number): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function docIcon(item: FileItem) {
  const m = item.mimeType ?? "";
  if (m.includes("spreadsheet") || m.includes("excel")) return FileSpreadsheet;
  if (m.includes("presentation") || m.includes("powerpoint")) return Presentation;
  if (m.startsWith("text/") || m === "application/pdf") return FileText;
  return File;
}

/**
 * Browse team Files and pick up to N existing files for agent context.
 * Images render as thumbnails; documents as a compact list.
 */
export function AgentFilePicker({
  teamSlug,
  teams,
  maxPick,
  alreadySelected,
  onConfirm,
  onClose,
}: {
  teamSlug: string;
  teams: { slug: string; name: string }[];
  maxPick: number;
  alreadySelected: string[];
  onConfirm: (files: PickedFile[]) => void;
  onClose: () => void;
}) {
  const [slug, setSlug] = useState(teamSlug);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [listing, setListing] = useState<Listing | null>(null);
  const [navigating, setNavigating] = useState(false);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<Map<string, PickedFile>>(new Map());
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
        await loadFolder(slug, proj.projectId, null, alive);
      } catch {
        if (alive) setError("Could not load team files.");
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  async function loadFolder(team: string, tid: string, parentId: string | null, alive = true) {
    setNavigating(true);
    setError("");
    const params = new URLSearchParams({ team, projectId: tid });
    if (parentId) params.set("parentId", parentId);
    try {
      const res = await fetch(`/api/files?${params}`);
      if (!res.ok) throw new Error();
      const d = await res.json();
      if (alive) {
        setListing({
          items: d.items ?? [],
          breadcrumb: d.breadcrumb ?? [],
          folderId: d.folderId,
        });
      }
    } catch {
      if (alive) setError("Could not load folder.");
    } finally {
      if (alive) setNavigating(false);
    }
  }

  function toggleFile(item: FileItem) {
    if (item.kind !== "file") return;
    if (alreadySelected.includes(item.id)) return;

    setPicked(prev => {
      const next = new Map(prev);
      if (next.has(item.id)) {
        next.delete(item.id);
        return next;
      }
      if (next.size + alreadySelected.length >= maxPick) return prev;
      next.set(item.id, { fileId: item.id, name: item.name, mimeType: item.mimeType });
      return next;
    });
  }

  const folders = listing?.items.filter(i => i.kind === "folder") ?? [];
  const files = listing?.items.filter(i => i.kind === "file") ?? [];
  const { images, documents } = useMemo(() => {
    const imgs: FileItem[] = [];
    const docs: FileItem[] = [];
    for (const f of files) {
      if (isImageFile(f.mimeType, f.name)) imgs.push(f);
      else docs.push(f);
    }
    return { images: imgs, documents: docs };
  }, [files]);

  const pickedList = [...picked.values()];
  const slotsLeft = maxPick - alreadySelected.length;
  const atCap = picked.size + alreadySelected.length >= maxPick;

  function isSelected(id: string) {
    return picked.has(id) || alreadySelected.includes(id);
  }

  return (
    <Modal open onClose={onClose} title="Choose files from team" size="xl">
      {teams.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {teams.map(t => (
            <button
              key={t.slug}
              type="button"
              onClick={() => { setSlug(t.slug); setListing(null); setPicked(new Map()); }}
              className={cn(
                "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                slug === t.slug
                  ? "bg-[hsl(var(--amber)/0.15)] text-[hsl(var(--amber))]"
                  : "bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              {t.name}
            </button>
          ))}
        </div>
      )}

      {listing && teamId && (
        <nav className="mb-3 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          {listing.breadcrumb.map((b, i) => (
            <span key={b.id} className="flex items-center gap-1">
              {i > 0 && <span>/</span>}
              <button
                type="button"
                onClick={() => loadFolder(slug, teamId, b.id)}
                className={cn("hover:text-foreground", i === listing.breadcrumb.length - 1 && "font-medium text-foreground")}
              >
                {b.name}
              </button>
            </span>
          ))}
        </nav>
      )}

      <p className="mb-3 text-xs text-muted-foreground">
        Select up to {slotsLeft} file{slotsLeft === 1 ? "" : "s"} — the agent will read them and can link them to tasks.
      </p>

      <div className="max-h-[55vh] min-h-[220px] overflow-y-auto rounded-xl border border-border bg-muted/20">
        {loading || navigating ? (
          <div className="py-12"><LoadingState /></div>
        ) : error ? (
          <p className="p-8 text-center text-sm text-rose-500">{error}</p>
        ) : folders.length === 0 && files.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">This folder is empty.</p>
        ) : (
          <div className="p-3 space-y-4">
            {folders.length > 0 && (
              <ul className="divide-y divide-border/60 overflow-hidden rounded-lg border border-border bg-[hsl(var(--card-solid))]">
                {folders.map(f => (
                  <li key={f.id}>
                    <button
                      type="button"
                      onClick={() => teamId && loadFolder(slug, teamId, f.id)}
                      className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm hover:bg-muted/50"
                    >
                      <Folder size={16} className="shrink-0 text-amber-500" />
                      <span className="truncate font-medium">{f.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {images.length > 0 && (
              <section>
                <h3 className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Images
                </h3>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                  {images.map(f => {
                    const selected = isSelected(f.id);
                    const disabled = !selected && atCap;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => toggleFile(f)}
                        className={cn(
                          "group relative overflow-hidden rounded-xl border text-left transition-all",
                          selected
                            ? "border-[hsl(var(--amber))] ring-2 ring-[hsl(var(--amber)/0.35)]"
                            : "border-border bg-[hsl(var(--card-solid))] hover:border-[hsl(var(--amber)/0.4)]",
                          disabled && !selected && "opacity-40",
                        )}
                      >
                        <div className="relative aspect-[4/3] w-full bg-muted">
                          <FileThumbnail
                            fileId={f.id}
                            name={f.name}
                            className="h-full w-full"
                          />
                          <span className={cn(
                            "absolute left-2 top-2 flex h-5 w-5 items-center justify-center rounded-full border-2 shadow-sm transition-colors",
                            selected
                              ? "border-[hsl(var(--amber))] bg-[hsl(var(--amber))] text-[hsl(var(--amber-foreground))]"
                              : "border-white/90 bg-black/40 text-transparent group-hover:border-white",
                          )}>
                            <Check size={11} strokeWidth={3} />
                          </span>
                        </div>
                        <div className="border-t border-border/60 px-2 py-1.5">
                          <p className="truncate text-[11px] font-medium text-foreground">{f.name}</p>
                          {f.sizeBytes != null && (
                            <p className="text-[10px] text-muted-foreground">{formatSize(f.sizeBytes)}</p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {documents.length > 0 && (
              <section>
                <h3 className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Documents
                </h3>
                <ul className="divide-y divide-border/60 overflow-hidden rounded-lg border border-border bg-[hsl(var(--card-solid))]">
                  {documents.map(f => {
                    const selected = isSelected(f.id);
                    const disabled = !selected && atCap;
                    const Icon = docIcon(f);
                    return (
                      <li key={f.id}>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => toggleFile(f)}
                          className={cn(
                            "flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm transition-colors",
                            selected ? "bg-[hsl(var(--amber)/0.08)]" : "hover:bg-muted/50",
                            disabled && !selected && "opacity-40",
                          )}
                        >
                          <span className={cn(
                            "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                            selected ? "border-[hsl(var(--amber))] bg-[hsl(var(--amber))] text-[hsl(var(--amber-foreground))]" : "border-border",
                          )}>
                            {selected && <Check size={10} />}
                          </span>
                          <Icon size={16} className="shrink-0 text-muted-foreground" />
                          <span className="min-w-0 flex-1 truncate">{f.name}</span>
                          {f.sizeBytes != null && (
                            <span className="shrink-0 text-xs text-muted-foreground">{formatSize(f.sizeBytes)}</span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>

      {pickedList.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-[hsl(var(--amber)/0.25)] bg-[hsl(var(--amber)/0.06)] px-3 py-2">
          <span className="text-[11px] font-medium text-muted-foreground">Selected:</span>
          {pickedList.map(f => (
            <span
              key={f.fileId}
              className="inline-flex items-center gap-1.5 rounded-full bg-[hsl(var(--card-solid))] py-0.5 pl-0.5 pr-2.5 text-xs shadow-sm ring-1 ring-border/60"
            >
              {isImageFile(f.mimeType, f.name) ? (
                <FileThumbnail fileId={f.fileId} name={f.name} className="h-6 w-6 rounded-full" />
              ) : (
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted">
                  <FileText size={12} className="text-muted-foreground" />
                </span>
              )}
              <span className="max-w-[120px] truncate">{f.name}</span>
            </span>
          ))}
        </div>
      )}

      <div className="mt-4 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={pickedList.length === 0}
          onClick={() => onConfirm(pickedList)}
          className="rounded-lg bg-foreground px-4 py-1.5 text-sm font-medium text-background disabled:opacity-40"
        >
          Attach {pickedList.length > 0 ? pickedList.length : ""} file{pickedList.length === 1 ? "" : "s"}
        </button>
      </div>
    </Modal>
  );
}
