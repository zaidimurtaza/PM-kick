"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import {
  LoadingState, AccessDenied, StatusBadge, SectionTitle,
  Button, Select, Modal,
} from "@/components/ui";
import { Markdown } from "@/components/markdown";
import { RichEditor } from "@/components/rich-editor";
import { SprintBacklogPicker } from "@/components/sprint-backlog-picker";
import { StatusIcon, PriorityIcon, PRIORITY_LABELS } from "@/components/board-icons";
import { TaskKeyBadge, TaskTypeIcon, UserAvatar } from "@/components/pm-badges";
import { DueDateBadge } from "@/components/board-card";
import { X } from "lucide-react";
import { teamBasePath } from "@/lib/team-utils";
import { useConfirm } from "@/components/app-dialogs";
import type { TaskType } from "@/lib/types";

interface SprintData {
  id: string; name: string; goal: string; status: string; startDate: string; endDate: string;
}
interface SprintTask {
  id: string; title: string; status: string; points: number; ownerName: string; ownerId: string;
  epicTitle: string; taskKey: string; type: TaskType; priority: number; dueDate: string | null;
}
interface SprintOption { id: string; name: string; status: string }

interface SprintPayload {
  sprint: SprintData;
  tasks: SprintTask[];
  otherSprints: SprintOption[];
  velocity: number;
  permissions: { canManage: boolean; canWrite: boolean };
}

export default function SprintDetailPage() {
  const { slug, id } = useParams<{ slug: string; id: string }>();
  const router = useRouter();
  const { confirm, ConfirmDialog } = useConfirm();
  const [data, setData] = useState<SprintPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", goal: "", status: "", startDate: "", endDate: "" });

  const [picking, setPicking] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [carryTarget, setCarryTarget] = useState("backlog");

  const load = useCallback(() => {
    fetch(`/api/teams/${slug}/sprints/${id}`)
      .then(r => (r.ok ? r.json() : null))
      .then(setData)
      .finally(() => setLoading(false));
  }, [slug, id]);

  useEffect(() => { load(); }, [load]);

  function openEdit() {
    if (!data) return;
    setForm({
      name: data.sprint.name,
      goal: data.sprint.goal ?? "",
      status: data.sprint.status,
      startDate: data.sprint.startDate,
      endDate: data.sprint.endDate,
    });
    setEditing(true);
  }

  async function save() {
    setSaving(true);
    const res = await fetch(`/api/teams/${slug}/sprints/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name.trim(),
        goal: form.goal,
        status: form.status,
        startDate: form.startDate,
        endDate: form.endDate,
      }),
    });
    setSaving(false);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error || "Could not save the sprint."); return; }
    setData(d => (d ? { ...d, sprint: { ...d.sprint, ...body.sprint } } : d));
    setEditing(false);
  }

  /** Flips the sprint's lifecycle state (planned → active). */
  async function setStatus(status: string) {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/teams/${slug}/sprints/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(body.error || "Could not update the sprint.");
      return;
    }
    load();
  }

  /** Closes the sprint and sends unfinished work where the user chose. */
  async function complete() {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/teams/${slug}/sprints/${id}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetSprintId: carryTarget === "backlog" ? null : carryTarget }),
    });
    setBusy(false);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error || "Could not complete the sprint."); return; }
    setCompleting(false);
    load();
  }

  async function removeFromSprint(taskId: string) {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/teams/${slug}/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sprintId: null }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(body.error || "Could not move that task back to the backlog.");
      return;
    }
    load();
  }

  async function removeSprint() {
    const ok = await confirm({
      title: "Delete sprint",
      description: "Delete this sprint? Its tasks return to the backlog.",
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    const res = await fetch(`/api/teams/${slug}/sprints/${id}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(body.error || "Could not delete the sprint.");
      return;
    }
    router.push(`${teamBasePath(slug)}/sprints`);
  }

  if (loading) return <LoadingState />;
  if (!data) return <AccessDenied />;

  const { sprint, tasks, velocity, otherSprints } = data;
  const canManage = data.permissions?.canManage ?? false;
  const unfinished = tasks.filter(t => t.status !== "done");

  return (
    <PageShell
      meta={{
        title: sprint.name,
        subtitle: "Sprint",
        guide: "A time-boxed set of tasks with one goal. Plan it from the backlog, start it, then complete it and decide where unfinished work goes.",
        steps: canManage
          ? ["Add work from the backlog", "Start the sprint when the team commits", "Complete it and carry unfinished work forward"]
          : [],
      }}
      breadcrumb={[
        { label: "Sprints", href: `${teamBasePath(slug)}/sprints` },
        { label: sprint.name },
      ]}
      actions={canManage ? (
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setPicking(true)}>Add from backlog</Button>
          {sprint.status === "planned" && (
            <Button size="sm" onClick={() => setStatus("active")} disabled={busy}>Start sprint</Button>
          )}
          {sprint.status === "active" && (
            <Button size="sm" onClick={() => { setCarryTarget("backlog"); setCompleting(true); }} disabled={busy}>
              Complete sprint
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={openEdit}>Edit</Button>
        </div>
      ) : undefined}
    >
      <div className="space-y-6 py-4">
        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
            <span className="flex-1">{error}</span>
            <button onClick={() => setError("")} aria-label="Dismiss error"><X size={13} /></button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge status={sprint.status} />
          <p className="text-sm text-muted-foreground">
            {new Date(sprint.startDate).toLocaleDateString()} – {new Date(sprint.endDate).toLocaleDateString()}
          </p>
          <p className="text-sm">Velocity: <span className="font-medium">{velocity} pts done</span></p>
          {unfinished.length > 0 && (
            <p className="text-sm text-muted-foreground">{unfinished.length} unfinished</p>
          )}
        </div>

        <div className="card-surface p-5">
          <SectionTitle action={canManage ? <button onClick={openEdit} className="text-xs font-medium text-accent hover:underline">Edit</button> : undefined}>
            Sprint goal
          </SectionTitle>
          {sprint.goal?.trim()
            ? <Markdown>{sprint.goal}</Markdown>
            : <p className="text-sm text-muted-foreground">No goal set.{canManage ? " Click Edit to describe the sprint's objective in Markdown." : ""}</p>}
        </div>

        <div>
          <h3 className="mb-2 text-sm font-medium">Tasks in this sprint ({tasks.length})</h3>
          <ul className="divide-y divide-border">
            {tasks.length === 0 && (
              <li className="py-3 text-sm text-muted-foreground">
                No work planned yet.{" "}
                {canManage
                  ? <button onClick={() => setPicking(true)} className="font-medium text-accent hover:underline">Add from the backlog</button>
                  : <>A team lead can pull work in from the <Link href={`${teamBasePath(slug)}/tasks`} className="font-medium text-accent hover:underline">backlog</Link>.</>}
              </li>
            )}
            {tasks.map(t => (
              <li key={t.id} className="group flex items-center gap-2.5 py-2">
                <StatusIcon status={t.status} />
                <TaskTypeIcon type={t.type} />
                <TaskKeyBadge taskKey={t.taskKey} />
                <div className="min-w-0 flex-1">
                  <Link href={`${teamBasePath(slug)}/tasks/${t.id}`} className="text-sm font-medium hover:text-primary">{t.title}</Link>
                  <p className="truncate text-xs text-muted-foreground">{t.epicTitle}</p>
                </div>
                <DueDateBadge dueDate={t.dueDate} status={t.status} className="hidden shrink-0 sm:inline-flex" />
                <span className="shrink-0" title={`${PRIORITY_LABELS[t.priority] ?? "No priority"} priority`}>
                  <PriorityIcon priority={t.priority} />
                </span>
                {t.points > 0 && (
                  <span className="hidden shrink-0 rounded-md border border-border px-1.5 text-[11px] tabular-nums text-muted-foreground sm:inline">{t.points} pts</span>
                )}
                <UserAvatar name={t.ownerName === "Unassigned" ? null : t.ownerName} userId={t.ownerId} size="xs" />
                {canManage && (
                  <button
                    onClick={() => removeFromSprint(t.id)}
                    disabled={busy}
                    className="shrink-0 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground opacity-0 hover:bg-muted hover:text-foreground focus:opacity-100 group-hover:opacity-100"
                  >
                    Remove from sprint
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>

        {canManage && (
          <div className="border-t border-border pt-4">
            <button onClick={removeSprint} disabled={busy} className="text-xs font-medium text-rose-500 hover:underline">
              Delete sprint
            </button>
            <p className="mt-1 text-xs text-muted-foreground">Tasks are kept — they return to the backlog.</p>
          </div>
        )}
      </div>

      {picking && (
        <SprintBacklogPicker
          onClose={() => setPicking(false)}
          slug={slug}
          sprintId={id}
          sprintName={sprint.name}
          onAdded={load}
        />
      )}

      <Modal open={completing} onClose={() => setCompleting(false)} title="Complete sprint">
        <div className="space-y-3 text-sm">
          <p>
            {unfinished.length === 0
              ? "Everything in this sprint is done."
              : `${unfinished.length} task${unfinished.length === 1 ? "" : "s"} ${unfinished.length === 1 ? "is" : "are"} still unfinished. Where should ${unfinished.length === 1 ? "it" : "they"} go?`}
          </p>
          {unfinished.length > 0 && (
            <Select value={carryTarget} onChange={setCarryTarget} className="w-full">
              <option value="backlog">Back to the backlog</option>
              {otherSprints.map(s => (
                <option key={s.id} value={s.id}>Carry into {s.name}</option>
              ))}
            </Select>
          )}
          <p className="text-xs text-muted-foreground">
            Completed work stays in this sprint so velocity keeps its history.
          </p>
        </div>
        <div className="mt-4 flex justify-end gap-2 border-t border-border pt-4">
          <Button variant="secondary" onClick={() => setCompleting(false)}>Cancel</Button>
          <Button onClick={complete} disabled={busy}>{busy ? "Completing…" : "Complete sprint"}</Button>
        </div>
      </Modal>

      <Modal open={editing} onClose={() => setEditing(false)} size="xl" title="Edit sprint">
        <div className="space-y-4">
          <input
            value={form.name}
            onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
            placeholder="Sprint name"
            className="w-full bg-transparent text-2xl font-semibold text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
          />
          <div>
            <RichEditor value={form.goal} onChange={v => setForm(f => ({ ...f, goal: v }))} minHeight={160} placeholder="The one outcome that matters this sprint…" />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Status</span>
              <Select value={form.status} onChange={v => setForm(f => ({ ...f, status: v }))} className="w-full">
                <option value="planned">Planned</option>
                <option value="active">Active</option>
                <option value="completed">Completed</option>
              </Select>
            </div>
            <div>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Start</span>
              <input type="date" value={form.startDate} onChange={e => setForm(f => ({ ...f, startDate: e.target.value }))}
                className="w-full rounded-lg border border-border bg-card/80 px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/20" />
            </div>
            <div>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">End</span>
              <input type="date" value={form.endDate} onChange={e => setForm(f => ({ ...f, endDate: e.target.value }))}
                className="w-full rounded-lg border border-border bg-card/80 px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/20" />
            </div>
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving || !form.name.trim()}>{saving ? "Saving…" : "Save changes"}</Button>
        </div>
      </Modal>
      <ConfirmDialog />
    </PageShell>
  );
}
