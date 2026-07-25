"use client";

import { useEffect, useRef, useState } from "react";
import { Paperclip, Plus, X, Loader2, Maximize2, Download } from "lucide-react";
import { Modal, LoadingState } from "@/components/ui";
import type { TaskFileRef, FileKind } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  FilePreviewBody, PreviewFullscreenModal, useFilePreview, type FilePreviewItem,
} from "@/components/file-preview";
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

const isImage = (mime: string, name: string) =>
  mime.toLowerCase().startsWith("image/") ||
  ["png", "jpg", "jpeg", "gif", "webp", "avif", "svg"].includes(name.split(".").pop()?.toLowerCase() ?? "");

/**
 * Attachments with an image gallery (click to preview) and a compact file list.
 * Images render as large thumbnails with inline expand; other files open a preview panel.
 */
export function Attachments({
  slug, files, canEdit, uploadingCount, onAdd, onDetach, onLinkExisting,
}: {
  slug: string;
  files: TaskFileRef[];
  canEdit: boolean;
  uploadingCount: number;
  onAdd: (files: File[]) => void;
  onDetach: (id: string) => void;
  onLinkExisting: (fileNodeId: string) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const list = e.target.files ? Array.from(e.target.files) : [];
    if (list.length) onAdd(list);
    e.target.value = "";
  }

  const images = files.filter(f => isImage(f.mimeType, f.name));
  const others = files.filter(f => !isImage(f.mimeType, f.name));
  const empty = files.length === 0 && uploadingCount === 0;
  const previewFile = previewId ? files.find(f => f.fileNodeId === previewId) : null;
  const previewItem: FilePreviewItem | null = previewFile
    ? { id: previewFile.fileNodeId, kind: "file", name: previewFile.name, mimeType: previewFile.mimeType, sizeBytes: previewFile.sizeBytes }
    : null;
  const preview = useFilePreview(previewItem);

  return (
    <section className="p-5">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <Paperclip size={13} /> Attachments{files.length > 0 ? ` · ${files.length}` : ""}
        </h3>
        {canEdit && (
          <div className="flex items-center gap-3">
            <button
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              <Plus size={13} /> Add
            </button>
            <button
              onClick={() => setPicking(true)}
              className="text-xs text-muted-foreground hover:text-foreground hover:underline"
            >
              Link existing
            </button>
          </div>
        )}
      </div>

      <input ref={inputRef} type="file" multiple hidden onChange={pick} />

      {empty ? (
        <p className="text-sm text-muted-foreground">
          {canEdit ? "Drag files onto the body, paste an image, or use ＋ Add." : "No files attached."}
        </p>
      ) : (
        <div className="space-y-4">
          {images.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {images.map(f => (
                <ImageTile
                  key={f.id}
                  file={f}
                  canEdit={canEdit}
                  selected={previewId === f.fileNodeId}
                  onSelect={() => setPreviewId(f.fileNodeId)}
                  onDetach={() => onDetach(f.id)}
                />
              ))}
            </div>
          )}

          {others.length > 0 && (
            <ul className="space-y-1.5">
              {others.map(f => {
                const Icon = fileIconFor(f.mimeType, f.name);
                const active = previewId === f.fileNodeId;
                return (
                  <li key={f.id}>
                    <button
                      type="button"
                      onClick={() => setPreviewId(active ? null : f.fileNodeId)}
                      className={cn(
                        "group flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors",
                        active ? "border-ring bg-muted/50" : "border-border hover:bg-muted/40",
                      )}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-muted">
                        <Icon size={18} className="text-muted-foreground" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">{f.name}</span>
                        <span className="text-xs tabular-nums text-muted-foreground">{formatBytes(f.sizeBytes)}</span>
                      </span>
                      {canEdit && (
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={e => { e.stopPropagation(); onDetach(f.id); }}
                          onKeyDown={e => { if (e.key === "Enter") { e.stopPropagation(); onDetach(f.id); } }}
                          aria-label="Remove attachment"
                          className="shrink-0 rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
                        >
                          <X size={14} />
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {uploadingCount > 0 && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 size={16} className="animate-spin" />
              Uploading {uploadingCount} file{uploadingCount > 1 ? "s" : ""}…
            </div>
          )}

          {previewItem && (
            <div className="overflow-hidden rounded-xl border border-border bg-muted/15">
              <div className="flex items-center justify-between gap-2 border-b border-border bg-card/80 px-3 py-2">
                <p className="min-w-0 truncate text-sm font-medium">{previewItem.name}</p>
                <div className="flex shrink-0 items-center gap-1">
                  <a
                    href={`/api/files/${previewItem.id}/content?mode=download`}
                    className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    title="Download"
                  >
                    <Download size={14} />
                  </a>
                  <button
                    type="button"
                    onClick={() => setExpanded(true)}
                    className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    title="Expand"
                  >
                    <Maximize2 size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewId(null)}
                    className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    title="Close preview"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
              <div className="max-h-[420px] overflow-auto p-3">
                <FilePreviewBody item={previewItem} preview={preview} />
              </div>
            </div>
          )}
        </div>
      )}

      {previewItem && (
        <PreviewFullscreenModal
          item={previewItem}
          preview={preview}
          open={expanded}
          onClose={() => setExpanded(false)}
        />
      )}

      {picking && (
        <FilePickerModal
          slug={slug}
          onClose={() => setPicking(false)}
          onPick={id => { onLinkExisting(id); setPicking(false); }}
        />
      )}
    </section>
  );
}

function ImageTile({
  file, canEdit, selected, onSelect, onDetach,
}: {
  file: TaskFileRef;
  canEdit: boolean;
  selected: boolean;
  onSelect: () => void;
  onDetach: () => void;
}) {
  const url = `/api/files/${file.fileNodeId}/content`;
  return (
    <div
      className={cn(
        "group relative aspect-[4/3] overflow-hidden rounded-xl border bg-muted/30 transition-all",
        selected ? "border-ring ring-2 ring-ring/20" : "border-border hover:border-border/80",
      )}
    >
      <button type="button" onClick={onSelect} className="absolute inset-0 h-full w-full">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={file.name} className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]" />
        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent px-2.5 pb-2 pt-8 text-left">
          <span className="block truncate text-xs font-medium text-white">{file.name}</span>
          <span className="text-[10px] text-white/70">{formatBytes(file.sizeBytes)}</span>
        </span>
      </button>
      {canEdit && (
        <button
          type="button"
          onClick={e => { e.stopPropagation(); onDetach(); }}
          aria-label="Remove attachment"
          className="absolute right-2 top-2 rounded-full bg-black/50 p-1 text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100"
        >
          <X size={13} />
        </button>
      )}
    </div>
  );
}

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
    <Modal open onClose={onClose} title="Link a file" size="lg">
      {listing && teamId && (
        <nav className="mb-3 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          {listing.breadcrumb.map((b, i) => (
            <span key={b.id} className="flex items-center gap-1">
              {i > 0 && <span>/</span>}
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
                  <span className="truncate font-medium">{f.name}</span>
                </button>
              </li>
            ))}
            {docs.map(f => (
              <li key={f.id}>
                <button
                  onClick={() => onPick(f.id)}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-muted/50"
                >
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(f.sizeBytes ?? 0)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Click a file to attach it to this task.</p>
    </Modal>
  );
}
