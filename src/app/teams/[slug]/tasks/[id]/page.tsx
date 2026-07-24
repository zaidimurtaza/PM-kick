"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import {
  LoadingState, AccessDenied, SectionTitle, StatusBadge,
  Button, Input, Select, Modal,
} from "@/components/ui";
import { Markdown } from "@/components/markdown";
import { RichEditor } from "@/components/rich-editor";
import { X } from "lucide-react";
import { teamBasePath } from "@/lib/team-utils";

interface TaskData {
  id: string; title: string; description: string; status: string; points: number; priority: number;
  actualHours: number; actualCost: number; labels: string[];
  ownerId: string; epicId: string; sprintId: string | null;
  ownerName: string; epicTitle: string; sprintName: string | null; externalTicketId: string;
}
interface Option { id: string; name: string }

const PRIORITY_LABELS = ["No priority", "Low", "Medium", "High", "Urgent"];

export default function TaskDetailPage() {
  const { slug, id } = useParams<{ slug: string; id: string }>();
  const router = useRouter();
  const [task, setTask] = useState<TaskData | null>(null);
  const [epics, setEpics] = useState<Option[]>([]);
  const [sprints, setSprints] = useState<Option[]>([]);
  const [members, setMembers] = useState<Option[]>([]);
  const [perms, setPerms] = useState({ canEdit: false, canManage: false, canDelete: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    title: "", description: "", status: "", priority: 0, points: "",
    ownerId: "", epicId: "", sprintId: "", labels: "",
  });

  const load = useCallback(() => {
    fetch(`/api/teams/${slug}/tasks/${id}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!d) return;
        setTask(d.task);
        setEpics((d.epics || []).map((e: { id: string; title: string }) => ({ id: e.id, name: e.title })));
        setSprints(d.sprints || []);
        setMembers(d.members || []);
        setPerms(d.permissions ?? { canEdit: false, canManage: false, canDelete: false });
      })
      .finally(() => setLoading(false));
  }, [slug, id]);

  useEffect(() => { load(); }, [load]);

  function openEdit() {
    if (!task) return;
    setForm({
      title: task.title,
      description: task.description ?? "",
      status: task.status,
      priority: task.priority ?? 0,
      points: String(task.points ?? 0),
      ownerId: task.ownerId ?? "",
      epicId: task.epicId ?? "",
      sprintId: task.sprintId ?? "",
      labels: (task.labels ?? []).join(", "),
    });
    setError("");
    setEditing(true);
  }

  async function save() {
    setSaving(true);
    setError("");
    // A contributor may only push their own card along; re-planning it (owner,
    // epic, sprint, title, labels) is a lead action, so those keys are only sent
    // when the server said they would be accepted.
    const body: Record<string, unknown> = {
      status: form.status,
      priority: form.priority,
      points: form.points.trim() ? Number(form.points) : 0,
    };
    if (perms.canManage) {
      body.title = form.title.trim();
      body.description = form.description;
      body.ownerId = form.ownerId;
      body.epicId = form.epicId;
      // Empty string means "no sprint" — an explicit null sends it to the backlog.
      body.sprintId = form.sprintId || null;
      body.labels = form.labels.split(",").map(l => l.trim()).filter(Boolean);
    }

    const res = await fetch(`/api/teams/${slug}/tasks/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setSaving(false);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setError(d.error || "Could not save this task."); return; }
    if (d?.task) setTask(t => (t ? { ...t, ...d.task } : t));
    setEditing(false);
  }

  async function remove() {
    if (!window.confirm("Delete this task? This cannot be undone.")) return;
    setError("");
    const res = await fetch(`/api/teams/${slug}/tasks/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "Could not delete this task.");
      return;
    }
    router.push(`${teamBasePath(slug)}/tasks`);
  }

  if (loading) return <LoadingState />;
  if (!task) return <AccessDenied />;

  return (
    <PageShell
      meta={{ title: task.title, subtitle: task.externalTicketId || "Task", guide: "Task detail — cost rolls up to the parent epic.", steps: [] }}
      breadcrumb={[
        { label: "Tasks", href: `${teamBasePath(slug)}/tasks` },
        { label: task.title },
      ]}
      actions={perms.canEdit ? <Button size="sm" variant="secondary" onClick={openEdit}>Edit</Button> : undefined}
    >
      <div className="space-y-6 py-4">
        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
            <span className="flex-1">{error}</span>
            <button onClick={() => setError("")} aria-label="Dismiss error"><X size={13} /></button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={task.status} />
          <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{PRIORITY_LABELS[task.priority] ?? "No priority"}</span>
          <span className="text-xs text-muted-foreground">{task.points} pts</span>
          {(task.labels ?? []).map(label => (
            <span key={label} className="rounded-md border border-border px-2 py-0.5 text-xs text-muted-foreground">{label}</span>
          ))}
        </div>

        <div className="card-surface p-5">
          <SectionTitle action={perms.canEdit ? <button onClick={openEdit} className="text-xs font-medium text-accent hover:underline">Edit</button> : undefined}>
            Description
          </SectionTitle>
          {task.description?.trim()
            ? <Markdown>{task.description}</Markdown>
            : <p className="text-sm text-muted-foreground">No description yet.{perms.canManage ? " Click Edit to add one." : ""}</p>}
        </div>

        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <div><dt className="text-muted-foreground">Assignee</dt><dd className="font-medium">{task.ownerName}</dd></div>
          <div><dt className="text-muted-foreground">Epic</dt><dd>{task.epicTitle}</dd></div>
          <div><dt className="text-muted-foreground">Sprint</dt><dd>{task.sprintName ?? "Backlog"}</dd></div>
          <div><dt className="text-muted-foreground">Logged</dt><dd>{task.actualHours}h · ${task.actualCost.toLocaleString()}</dd></div>
        </dl>

        {perms.canDelete && (
          <div className="border-t border-border pt-4">
            <button onClick={remove} className="text-xs font-medium text-rose-500 hover:underline">Delete task</button>
          </div>
        )}
      </div>

      <Modal open={editing} onClose={() => setEditing(false)} size="xl" title="Edit task">
        <div className="space-y-3">
          <input
            value={form.title}
            onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
            placeholder="Task title"
            disabled={!perms.canManage}
            className="w-full bg-transparent text-2xl font-semibold text-foreground placeholder:text-muted-foreground/60 focus:outline-none disabled:opacity-70"
          />
          {perms.canManage
            ? <RichEditor value={form.description} onChange={v => setForm(f => ({ ...f, description: v }))} minHeight={160} placeholder="Add description…" />
            : <p className="text-xs text-muted-foreground">Only a team lead can change the description, assignee, epic or sprint.</p>}

          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <Select value={form.status} onChange={v => setForm(f => ({ ...f, status: v }))}>
              <option value="backlog">Backlog</option>
              <option value="todo">To do</option>
              <option value="in_progress">In progress</option>
              <option value="done">Done</option>
            </Select>
            <Select value={String(form.priority)} onChange={v => setForm(f => ({ ...f, priority: Number(v) }))}>
              {PRIORITY_LABELS.map((label, i) => <option key={i} value={i}>{label}</option>)}
            </Select>
            <div className="w-20"><Input value={form.points} onChange={v => setForm(f => ({ ...f, points: v.replace(/[^0-9]/g, "") }))} placeholder="Pts" /></div>
          </div>

          {perms.canManage && (
            <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-3">
              <div>
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Assignee</span>
                <Select value={form.ownerId} onChange={v => setForm(f => ({ ...f, ownerId: v }))} className="w-full">
                  {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </Select>
              </div>
              <div>
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Epic</span>
                <Select value={form.epicId} onChange={v => setForm(f => ({ ...f, epicId: v }))} className="w-full">
                  {epics.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
                </Select>
              </div>
              <div>
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Sprint</span>
                <Select value={form.sprintId} onChange={v => setForm(f => ({ ...f, sprintId: v }))} className="w-full">
                  <option value="">Backlog (no sprint)</option>
                  {sprints.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </div>
              <div className="sm:col-span-3">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Labels (comma separated)</span>
                <Input value={form.labels} onChange={v => setForm(f => ({ ...f, labels: v }))} placeholder="regression, needs-design" />
              </div>
            </div>
          )}
        </div>
        <div className="mt-4 flex items-center justify-end gap-2 border-t border-border pt-4">
          {error && <span className="mr-auto text-xs text-rose-500">{error}</span>}
          <Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving || !form.title.trim()}>{saving ? "Saving…" : "Save changes"}</Button>
        </div>
      </Modal>
    </PageShell>
  );
}
