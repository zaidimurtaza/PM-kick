"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Trash2, X, Copy, Check, Share2, Link2, GitBranch } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { LoadingState, AccessDenied, Button } from "@/components/ui";
import { TaskKeyBadge, TaskTypeBadge } from "@/components/pm-badges";
import { teamBasePath } from "@/lib/team-utils";
import { useConfirm } from "@/components/app-dialogs";
import { cn } from "@/lib/utils";
import type { TaskLinkRef, TaskFileRef, ChecklistItem, Watcher } from "@/lib/types";
import { Sidebar } from "@/components/task-detail/sidebar";
import { TaskBody } from "@/components/task-detail/body";
import { DescriptionBlock } from "@/components/task-detail/description-block";
import { Checklist } from "@/components/task-detail/checklist";
import { Attachments } from "@/components/task-detail/attachments";
import { Comments } from "@/components/task-detail/comments";
import { Watchers } from "@/components/task-detail/watchers";
import { ActivityFeed } from "@/components/task-detail/activity-feed";
import { RelatedTasks } from "@/components/task-detail/related-tasks";
import { syncDetectedTaskLinks } from "@/components/task-detail/sync-links";
import { relativeTime } from "@/components/task-detail/util";
import type {
  DetailTask, CommentItem, ActivityItem, MemberOption, EpicOption, SprintOption,
  Permissions, TaskPatch,
} from "@/components/task-detail/types";

/** How often the page re-fetches to surface teammates' changes (ms). */
const POLL_INTERVAL = 20_000;

interface Payload {
  team: { name: string };
  teamRole: "lead" | "contributor" | "viewer";
  permissions: Permissions;
  task: DetailTask;
  comments: CommentItem[];
  links: TaskLinkRef[];
  files: TaskFileRef[];
  activity: ActivityItem[];
  checklist: ChecklistItem[];
  watchers: Watcher[];
  watching: boolean;
  epics: EpicOption[];
  sprints: SprintOption[];
  members: MemberOption[];
}

export default function TaskDetailPage() {
  const { slug, id } = useParams<{ slug: string; id: string }>();
  const router = useRouter();
  const { confirm, ConfirmDialog } = useConfirm();

  const [data, setData] = useState<Payload | null>(null);
  const [task, setTask] = useState<DetailTask | null>(null);
  // Comments and files are lifted here so background polls can refresh them live
  // and so drag/paste uploads onto the body surface under Attachments.
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [files, setFiles] = useState<TaskFileRef[]>([]);
  const [links, setLinks] = useState<TaskLinkRef[]>([]);
  const [uploading, setUploading] = useState(0);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState("");
  // Loading is derived from which task the loaded data belongs to, so we never
  // call setState synchronously in the effect body just to flip a spinner.
  const [loadedKey, setLoadedKey] = useState("");
  const routeKey = `${slug}/${id}`;
  const loading = loadedKey !== routeKey;

  // Set while the description editor is open, so a poll won't swap the task row
  // (and thus the description) out from under a half-written edit. A ref keeps
  // the poll's closure current without re-subscribing the interval.
  const descEditing = useRef(false);
  const linksSynced = useRef(false);
  const onDescEditingChange = useCallback((editing: boolean) => { descEditing.current = editing; }, []);

  /** Applies a freshly-fetched payload; skips the task row while an edit is open. */
  const applyPayload = useCallback((d: Payload) => {
    setData(d);
    setComments(d.comments);
    setFiles(d.files);
    setLinks(d.links);
    if (!descEditing.current) setTask(d.task);
  }, []);

  useEffect(() => {
    let alive = true;
    fetch(`/api/teams/${slug}/tasks/${id}`)
      .then(r => { if (!r.ok) { setDenied(true); throw new Error("load"); } return r.json(); })
      .then((d: Payload) => { if (alive) { setData(d); setTask(d.task); setComments(d.comments); setFiles(d.files); setLinks(d.links); setDenied(false); } })
      .catch(() => {})
      .finally(() => { if (alive) setLoadedKey(routeKey); });
    return () => { alive = false; };
  }, [slug, id, routeKey]);

  // Live updates: re-fetch every 20s while the tab is visible. Each poll aborts
  // any in-flight request before starting; the interval pauses when the tab is
  // hidden and resumes on return. Everything is torn down on unmount — no leaks.
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    let controller: AbortController | null = null;

    async function poll() {
      if (document.visibilityState !== "visible") return;
      controller?.abort();
      const ac = new AbortController();
      controller = ac;
      try {
        const r = await fetch(`/api/teams/${slug}/tasks/${id}`, { signal: ac.signal });
        if (!r.ok) return;
        const d: Payload = await r.json();
        if (!ac.signal.aborted) applyPayload(d);
      } catch {
        // aborted or network hiccup — the next tick tries again
      }
    }

    function start() { if (timer === null) timer = setInterval(poll, POLL_INTERVAL); }
    function stop() { if (timer !== null) { clearInterval(timer); timer = null; } }

    function onVisibility() {
      if (document.visibilityState === "visible") { poll(); start(); }
      else { stop(); controller?.abort(); }
    }

    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      stop();
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [slug, id, applyPayload]);

  useEffect(() => {
    linksSynced.current = false;
  }, [routeKey]);

  // One-time sync: detect task refs already in description/comments and link them.
  useEffect(() => {
    if (loading || !data || linksSynced.current) return;
    linksSynced.current = true;
    const text = [data.task.description, ...data.comments.map(c => c.body)].filter(Boolean).join("\n");
    syncDetectedTaskLinks({ slug, taskId: id, text, existingLinks: data.links }).then(created => {
      if (created.length) setLinks(prev => [...prev, ...created]);
    });
  }, [loading, data, slug, id, routeKey]);

  /** PATCHes the task, merges the fresh row back, and surfaces any error. */
  const patch = useCallback(async (body: TaskPatch): Promise<boolean> => {
    setError("");
    try {
      const res = await fetch(`/api/teams/${slug}/tasks/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error || "Could not save changes."); return false; }
      if (d.task) setTask(prev => (prev ? { ...prev, ...d.task } : prev));
      if (typeof body.description === "string") {
        const created = await syncDetectedTaskLinks({
          slug, taskId: id, text: body.description, existingLinks: links,
        });
        if (created.length) setLinks(prev => [...prev, ...created]);
      }
      return true;
    } catch {
      setError("Network error — nothing was saved.");
      return false;
    }
  }, [slug, id, links]);

  /** Uploads media (drag/drop, paste, or ＋ Add) via the multipart endpoint. */
  const uploadFiles = useCallback(async (list: File[]) => {
    const items = Array.from(list);
    if (items.length === 0) return;
    setError("");
    setUploading(n => n + items.length);
    try {
      for (const file of items) {
        const form = new FormData();
        form.append("file", file);
        const res = await fetch(`/api/teams/${slug}/tasks/${id}/files`, { method: "POST", body: form });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) setError(d.error || "Upload failed.");
        else if (Array.isArray(d.files)) setFiles(d.files); // endpoint returns the full list
      }
    } finally {
      setUploading(n => Math.max(0, n - items.length));
    }
  }, [slug, id]);

  /** Links an existing file node (secondary "link existing" affordance). */
  const linkExistingFile = useCallback(async (fileNodeId: string) => {
    setError("");
    const res = await fetch(`/api/teams/${slug}/tasks/${id}/files`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileNodeId }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setError(d.error || "Could not attach file."); return; }
    if (d.file) setFiles(prev => prev.some(f => f.id === d.file.id) ? prev : [...prev, d.file]);
  }, [slug, id]);

  const detachFile = useCallback(async (fileId: string) => {
    setFiles(prev => prev.filter(f => f.id !== fileId));
    const res = await fetch(`/api/teams/${slug}/tasks/${id}/files/${fileId}`, { method: "DELETE" });
    if (!res.ok) setError("Could not remove attachment.");
  }, [slug, id]);

  /** Merges a just-posted comment and auto-links any detected task refs. */
  const onCommentPosted = useCallback(async (c: CommentItem) => {
    setComments(prev => (prev.some(x => x.id === c.id) ? prev : [...prev, c]));
    const created = await syncDetectedTaskLinks({
      slug, taskId: id, text: c.body, existingLinks: links,
    });
    if (created.length) setLinks(prev => [...prev, ...created]);
  }, [slug, id, links]);

  async function remove() {
    const ok = await confirm({
      title: "Delete task",
      description: "Delete this task? This cannot be undone.",
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!ok) return;
    const res = await fetch(`/api/teams/${slug}/tasks/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "Could not delete this task.");
      return;
    }
    router.push(`${teamBasePath(slug)}/tasks`);
  }

  if (loading) return <LoadingState />;
  if (denied || !data || !task) return <AccessDenied />;

  const { permissions: perms, teamRole } = data;
  const canContribute = teamRole !== "viewer";
  const reporterName = data.members.find(m => m.id === task.createdById)?.name ?? "Unknown";

  return (
    <PageShell
      meta={{
        title: task.title,
        subtitle: `${task.taskKey} · ${data.team.name}`,
        guide: "Edit properties inline — click any field in the sidebar. Cost and points roll up to the parent epic and sprint.",
        steps: [],
      }}
      breadcrumb={[
        { label: data.team.name, href: `${teamBasePath(slug)}/tasks` },
        { label: "Tasks", href: `${teamBasePath(slug)}/tasks` },
        { label: task.taskKey },
      ]}
      actions={
        <div className="flex items-center gap-2">
          <ShareButton slug={slug} id={id} />
          {perms.canDelete && (
            <Button size="sm" variant="secondary" onClick={remove}>
              <Trash2 size={14} /> Delete
            </Button>
          )}
        </div>
      }
    >
      <div className="mx-auto max-w-6xl py-6">
        {error && (
          <div className="mb-5 flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
            <span className="flex-1">{error}</span>
            <button onClick={() => setError("")} aria-label="Dismiss error"><X size={13} /></button>
          </div>
        )}

        {/* Hero: type + key + inline-editable title + action toolbar */}
        <div className="mb-8">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <TaskTypeBadge type={task.type} showLabel />
            <KeyCopy taskKey={task.taskKey} />
            <TaskActionToolbar slug={slug} taskId={id} taskKey={task.taskKey} title={task.title} />
          </div>
          <TitleEditor
            title={task.title}
            canEdit={perms.canManage}
            onSave={next => patch({ title: next })}
          />
          {task.updatedByName && (
            <p className="mt-2.5 text-xs text-muted-foreground">
              Updated by <span className="font-medium text-foreground/80">{task.updatedByName}</span>
              {task.updatedAt ? ` · ${relativeTime(task.updatedAt)}` : ""}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
          {/* Main column — one cohesive body: description → attachments → checklist → comments → activity */}
          <div className="min-w-0">
            <TaskBody canUpload={canContribute} onUpload={uploadFiles}>
              <DescriptionBlock
                description={task.description}
                canManage={perms.canManage}
                onPatch={patch}
                onEditingChange={onDescEditingChange}
              />
              <Attachments
                slug={slug}
                files={files}
                canEdit={canContribute}
                uploadingCount={uploading}
                onAdd={uploadFiles}
                onDetach={detachFile}
                onLinkExisting={linkExistingFile}
              />
              <Checklist slug={slug} taskId={id} items={data.checklist} canEdit={perms.canEdit} />
              <Comments
                slug={slug}
                taskId={id}
                comments={comments}
                members={data.members}
                onPosted={onCommentPosted}
              />
              <ActivityFeed activity={data.activity} />
            </TaskBody>
          </div>

          {/* Sidebar */}
          <div className="space-y-4 lg:sticky lg:top-4 lg:self-start">
            <Sidebar
              task={task}
              members={data.members}
              epics={data.epics}
              sprints={data.sprints}
              perms={perms}
              reporterName={reporterName}
              onPatch={patch}
            />
            <RelatedTasks
              slug={slug}
              taskId={id}
              links={links}
              canEdit={canContribute}
              onLinksChange={setLinks}
            />
            <Watchers slug={slug} taskId={id} watchers={data.watchers} watching={data.watching} />
          </div>
        </div>
      </div>

      <ConfirmDialog />
    </PageShell>
  );
}

/** Linear-style icon toolbar: copy link, copy key, copy git branch name. */
function TaskActionToolbar({ slug, taskId, taskKey, title }: {
  slug: string; taskId: string; taskKey: string; title: string;
}) {
  const [copied, setCopied] = useState<"link" | "key" | "branch" | null>(null);

  function copy(text: string, kind: "link" | "key" | "branch") {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(kind);
      setTimeout(() => setCopied(null), 1500);
    }).catch(() => {});
  }

  const branch = `${taskKey.toLowerCase()}-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48)}`;

  return (
    <div className="ml-auto flex items-center gap-1">
      <IconBtn
        title="Copy link"
        onClick={() => copy(`${window.location.origin}/teams/${slug}/tasks/${taskId}`, "link")}
        active={copied === "link"}
        icon={copied === "link" ? Check : Link2}
      />
      <IconBtn
        title="Copy task ID"
        onClick={() => copy(taskKey, "key")}
        active={copied === "key"}
        icon={copied === "key" ? Check : Copy}
        label="ID"
      />
      <IconBtn
        title="Copy git branch name"
        onClick={() => copy(branch, "branch")}
        active={copied === "branch"}
        icon={copied === "branch" ? Check : GitBranch}
      />
    </div>
  );
}

function IconBtn({ title, onClick, icon: Icon, active, label }: {
  title: string;
  onClick: () => void;
  icon: typeof Link2;
  active?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground",
        active && "border-emerald-500/40 text-emerald-600",
      )}
    >
      <Icon size={13} />
      {label && <span className="text-[10px] font-semibold">{label}</span>}
    </button>
  );
}

/** Copies the task's shareable URL to the clipboard with a brief confirmation. */
function ShareButton({ slug, id }: { slug: string; id: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="secondary"
      onClick={() => {
        const url = `${window.location.origin}/teams/${slug}/tasks/${id}`;
        navigator.clipboard?.writeText(url).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }).catch(() => {});
      }}
    >
      {copied
        ? <><Check size={14} className="text-emerald-500" /> Copied</>
        : <><Share2 size={14} /> Share</>}
    </Button>
  );
}

/** The task key with a click-to-copy affordance. */
function KeyCopy({ taskKey }: { taskKey: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(taskKey).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        }).catch(() => {});
      }}
      title="Copy key"
      className="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-muted/60"
    >
      <TaskKeyBadge taskKey={taskKey} />
      {copied
        ? <Check size={12} className="text-emerald-500" />
        : <Copy size={12} className="text-muted-foreground/60" />}
    </button>
  );
}

/**
 * Inline title: a heading that becomes a textarea on click (leads only). Saves
 * on blur or Enter, reverts on Escape.
 */
function TitleEditor({ title, canEdit, onSave }: {
  title: string; canEdit: boolean; onSave: (next: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [saving, setSaving] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing && ref.current) {
      ref.current.focus();
      ref.current.select();
    }
  }, [editing]);

  async function commit() {
    const next = draft.trim();
    if (!next || next === title) { setEditing(false); setDraft(title); return; }
    setSaving(true);
    const ok = await onSave(next);
    setSaving(false);
    if (ok) setEditing(false);
    else setDraft(title);
  }

  if (!canEdit) {
    return <h1 className="text-2xl font-semibold leading-tight tracking-tight text-foreground">{title}</h1>;
  }

  if (editing) {
    return (
      <textarea
        ref={ref}
        value={draft}
        rows={1}
        disabled={saving}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === "Enter") { e.preventDefault(); commit(); }
          if (e.key === "Escape") { setDraft(title); setEditing(false); }
        }}
        className="w-full resize-none rounded-lg border border-ring bg-transparent text-2xl font-semibold leading-tight tracking-tight text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20"
      />
    );
  }

  return (
    <h1
      onClick={() => { setDraft(title); setEditing(true); }}
      className={cn(
        "-mx-1 cursor-text rounded-lg px-1 text-2xl font-semibold leading-tight tracking-tight text-foreground hover:bg-muted/40",
      )}
      title="Click to edit"
    >
      {title}
    </h1>
  );
}
