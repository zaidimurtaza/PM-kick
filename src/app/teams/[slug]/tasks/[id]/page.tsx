"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Trash2, X, Copy, Check } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { LoadingState, AccessDenied, Button } from "@/components/ui";
import { TaskKeyBadge, TaskTypeBadge } from "@/components/pm-badges";
import { teamBasePath } from "@/lib/team-utils";
import { useConfirm } from "@/components/app-dialogs";
import { cn } from "@/lib/utils";
import type { TaskLinkRef, TaskFileRef, ChecklistItem, Watcher } from "@/lib/types";
import { Sidebar } from "@/components/task-detail/sidebar";
import { DescriptionBlock } from "@/components/task-detail/description-block";
import { Checklist } from "@/components/task-detail/checklist";
import { LinkedTasks } from "@/components/task-detail/linked-tasks";
import { Attachments } from "@/components/task-detail/attachments";
import { Comments } from "@/components/task-detail/comments";
import { Watchers } from "@/components/task-detail/watchers";
import { ActivityFeed } from "@/components/task-detail/activity-feed";
import type {
  DetailTask, CommentItem, ActivityItem, MemberOption, EpicOption, SprintOption,
  Permissions, TaskPatch,
} from "@/components/task-detail/types";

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
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState("");
  // Loading is derived from which task the loaded data belongs to, so we never
  // call setState synchronously in the effect body just to flip a spinner.
  const [loadedKey, setLoadedKey] = useState("");
  const routeKey = `${slug}/${id}`;
  const loading = loadedKey !== routeKey;

  useEffect(() => {
    let alive = true;
    fetch(`/api/teams/${slug}/tasks/${id}`)
      .then(r => { if (!r.ok) { setDenied(true); throw new Error("load"); } return r.json(); })
      .then((d: Payload) => { if (alive) { setData(d); setTask(d.task); setDenied(false); } })
      .catch(() => {})
      .finally(() => { if (alive) setLoadedKey(routeKey); });
    return () => { alive = false; };
  }, [slug, id, routeKey]);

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
      return true;
    } catch {
      setError("Network error — nothing was saved.");
      return false;
    }
  }, [slug, id]);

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
        perms.canDelete
          ? (
            <Button size="sm" variant="secondary" onClick={remove}>
              <Trash2 size={14} /> Delete
            </Button>
          )
          : undefined
      }
    >
      <div className="py-4">
        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
            <span className="flex-1">{error}</span>
            <button onClick={() => setError("")} aria-label="Dismiss error"><X size={13} /></button>
          </div>
        )}

        {/* Hero: type + key + inline-editable title */}
        <div className="mb-6">
          <div className="mb-2 flex items-center gap-2">
            <TaskTypeBadge type={task.type} showLabel />
            <KeyCopy taskKey={task.taskKey} />
          </div>
          <TitleEditor
            title={task.title}
            canEdit={perms.canManage}
            onSave={next => patch({ title: next })}
          />
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          {/* Main column */}
          <div className="min-w-0 space-y-6">
            <DescriptionBlock description={task.description} canManage={perms.canManage} onPatch={patch} />
            <Checklist slug={slug} taskId={id} items={data.checklist} canEdit={perms.canEdit} />
            <LinkedTasks slug={slug} taskId={id} links={data.links} canEdit={canContribute} />
            <Attachments slug={slug} taskId={id} files={data.files} canEdit={canContribute} />
            <Comments slug={slug} taskId={id} comments={data.comments} members={data.members} />
            <ActivityFeed activity={data.activity} />
          </div>

          {/* Sidebar */}
          <div className="space-y-6 lg:sticky lg:top-4 lg:self-start">
            <Sidebar
              task={task}
              members={data.members}
              epics={data.epics}
              sprints={data.sprints}
              perms={perms}
              reporterName={reporterName}
              onPatch={patch}
            />
            <Watchers slug={slug} taskId={id} watchers={data.watchers} watching={data.watching} />
          </div>
        </div>
      </div>

      <ConfirmDialog />
    </PageShell>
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
