"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { PageShell, TabBar } from "@/components/page-shell";
import { Button, Input, Select, LoadingState, AccessDenied, Avatar } from "@/components/ui";
import { CreateDialog, DialogTitleInput, PropertyPill, PropertyInput } from "@/components/create-dialog";
import { StatusIcon, PriorityIcon, MetaPill, PRIORITY_LABELS } from "@/components/board-icons";
import { BacklogList, type BacklogTask } from "@/components/backlog-list";
import { RichEditor } from "@/components/rich-editor";
import { CircleDashed, SignalHigh, UserCircle2, Layers, Timer, Hash, Plus, Clock, X } from "lucide-react";
import { formatRecordKey } from "@/lib/formatters";
import { useUser } from "@/components/user-context";
import { teamBasePath } from "@/lib/team-utils";
import { cn } from "@/lib/utils";

type TaskRow = BacklogTask;

interface EpicOpt { id: string; title: string }
interface SprintOpt { id: string; name: string; status: string }
interface MemberOpt { id: string; name: string }

const PRIORITIES = [
  { value: "0", label: "No priority" },
  { value: "1", label: "Low" },
  { value: "2", label: "Medium" },
  { value: "3", label: "High" },
  { value: "4", label: "Urgent" },
];
const STATUSES = [
  { value: "backlog", label: "Backlog" },
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
];

/** Board columns, in flow order. Backlog is a real column, not a hidden bucket. */
const COLS = [
  { key: "backlog", label: "Backlog" },
  { key: "todo", label: "To do" },
  { key: "in_progress", label: "In progress" },
  { key: "done", label: "Done" },
];

/**
 * Board card. Everything that identifies the task is on the face of it — key,
 * assignee, status, priority, estimate, epic, sprint — so the board is readable
 * without opening anything.
 */
function TaskCard({ task, slug, sprintName }: { task: TaskRow; slug: string; sprintName: string | null }) {
  return (
    <li
      draggable
      onDragStart={e => e.dataTransfer.setData("taskId", task.id)}
      className={cn(
        "group cursor-grab rounded-lg border border-border bg-card shadow-sm transition-shadow hover:shadow-md active:cursor-grabbing",
        task.isOwn && "border-l-2 border-l-violet-500",
      )}
    >
      <Link href={`${teamBasePath(slug)}/tasks/${task.id}`} className="block space-y-2 p-3">
        <div className="flex items-start gap-2">
          <span className="font-mono text-[11px] text-muted-foreground">
            {task.externalTicketId || formatRecordKey(task.id)}
          </span>
          <span className="ml-auto" title={task.ownerName}>
            <Avatar initials={task.ownerInitials || "?"} size="sm" />
          </span>
        </div>

        <div className="flex items-start gap-1.5">
          <StatusIcon status={task.status} className="mt-[3px]" />
          <p className="line-clamp-2 text-sm font-medium leading-snug text-foreground group-hover:text-accent">
            {task.title}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <MetaPill icon={<PriorityIcon priority={task.priority} size={12} />} title={PRIORITY_LABELS[task.priority] ?? "No priority"}>
            {PRIORITY_LABELS[task.priority] ?? "No priority"}
          </MetaPill>
          {task.points > 0 && (
            <MetaPill icon={<Hash size={11} />} title={`${task.points} story points`}>{task.points}</MetaPill>
          )}
          {task.actualHours > 0 && (
            <MetaPill icon={<Clock size={11} />} title={`${task.actualHours}h logged`}>{task.actualHours}h</MetaPill>
          )}
          <MetaPill icon={<Layers size={11} />} title={`Epic: ${task.epicTitle}`}>{task.epicTitle}</MetaPill>
          {sprintName && (
            <MetaPill icon={<Timer size={11} />} title={`Sprint: ${sprintName}`}>{sprintName}</MetaPill>
          )}
        </div>
      </Link>
    </li>
  );
}

/**
 * Moves `dragId` between its new neighbours in a rank-ordered list. Mirrors what
 * the fractional rank on the server will do, so the optimistic list and the
 * reloaded one agree.
 * @param {TaskRow[]} list - Current order
 * @param {string} dragId - Task being moved
 * @param {string|null} beforeId - Task it should sit after
 * @param {string|null} afterId - Task it should sit before
 * @returns {TaskRow[]} Reordered copy
 */
function reorderList(list: TaskRow[], dragId: string, beforeId: string | null, afterId: string | null): TaskRow[] {
  const moved = list.find(t => t.id === dragId);
  if (!moved) return list;
  const rest = list.filter(t => t.id !== dragId);
  let at = 0;
  if (beforeId) {
    const i = rest.findIndex(t => t.id === beforeId);
    at = i === -1 ? rest.length : i + 1;
  } else if (afterId) {
    const i = rest.findIndex(t => t.id === afterId);
    at = i === -1 ? 0 : i;
  }
  rest.splice(at, 0, moved);
  return rest;
}

export default function TeamTasksPage() {
  const { slug } = useParams<{ slug: string }>();
  const { user } = useUser();
  const [team, setTeam] = useState<{ name: string } | null>(null);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [epics, setEpics] = useState<EpicOpt[]>([]);
  const [sprints, setSprints] = useState<SprintOpt[]>([]);
  const [members, setMembers] = useState<MemberOpt[]>([]);
  const [perms, setPerms] = useState({ canWrite: false, canManage: false });
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState("");

  const [view, setView] = useState<"list" | "board">("list");
  const [epicFilter, setEpicFilter] = useState("");
  const [sprintFilter, setSprintFilter] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [text, setText] = useState("");

  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [epicId, setEpicId] = useState("");
  const [sprintId, setSprintId] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [status, setStatus] = useState("todo");
  const [priority, setPriority] = useState(0);
  const [points, setPoints] = useState("");
  const [createMore, setCreateMore] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState("");
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);

  // The whole team's tasks arrive in rank order and every filter is applied
  // client-side: the backlog can only be dragged into a meaningful position if
  // the page holds the full ordered list, not a server-filtered slice of it.
  const load = useCallback(() => {
    fetch(`/api/teams/${slug}/tasks`)
      .then(r => { if (r.status === 403) { setForbidden(true); throw new Error("forbidden"); } return r.json(); })
      .then(d => {
        setTeam(d.team);
        setTasks(d.tasks || []);
        setEpics(d.epics || []);
        setSprints(d.sprints || []);
        setMembers(d.members || []);
        setPerms(d.permissions ?? { canWrite: false, canManage: false });
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(() => { load(); }, [load]);

  function openCreate(initialStatus = "todo") {
    setTitle("");
    setDescription("");
    setEpicId(epicFilter || "");
    setSprintId(sprintFilter && sprintFilter !== "none" ? sprintFilter : "");
    setOwnerId(user?.id ?? "");
    setStatus(initialStatus);
    setPriority(0);
    setPoints("");
    setCreateErr("");
    setShowCreate(true);
  }

  async function createTask() {
    if (!title.trim() || !epicId) { setCreateErr("Title and epic are required."); return; }
    setCreating(true);
    setCreateErr("");
    const res = await fetch(`/api/teams/${slug}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.trim(), description, epicId, sprintId: sprintId || null,
        ownerId: ownerId || undefined, status, priority,
        points: points.trim() ? Number(points) : 0,
      }),
    });
    setCreating(false);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setCreateErr(d.error || "Failed to create task"); return; }
    if (createMore) {
      // Keep the dialog open and the properties, reset just the content.
      setTitle("");
      setDescription("");
    } else {
      setShowCreate(false);
    }
    load();
  }

  /**
   * Applies an optimistic change, then rolls the whole list back if the server
   * disagrees. The board used to fire and forget, so a rejected move stayed on
   * screen and the user believed a lie until the next reload.
   */
  async function mutate(next: TaskRow[], run: () => Promise<Response[]>) {
    const snapshot = tasks;
    setTasks(next);
    setError("");
    let responses: Response[];
    try {
      responses = await run();
    } catch {
      setTasks(snapshot);
      setError("Network error — nothing was saved.");
      return;
    }
    const failed = responses.find(r => !r.ok);
    if (!failed) return;
    const body = await failed.json().catch(() => ({}));
    setTasks(snapshot);
    setError(body.error || "That change was rejected.");
  }

  function moveTask(id: string, nextStatus: string) {
    const next = tasks.map(t => (t.id === id ? { ...t, status: nextStatus } : t));
    return mutate(next, async () => [
      await fetch(`/api/teams/${slug}/tasks`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status: nextStatus }),
      }),
    ]);
  }

  function reorder(dragId: string, beforeId: string | null, afterId: string | null) {
    return mutate(reorderList(tasks, dragId, beforeId, afterId), async () => [
      await fetch(`/api/teams/${slug}/tasks/reorder`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: dragId, beforeId, afterId }),
      }),
    ]);
  }

  function moveToSprint(ids: string[], targetSprintId: string | null) {
    const idSet = new Set(ids);
    const next = tasks.map(t => (idSet.has(t.id) ? { ...t, sprintId: targetSprintId } : t));
    return mutate(next, () => Promise.all(ids.map(id =>
      fetch(`/api/teams/${slug}/tasks/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sprintId: targetSprintId }),
      }),
    )));
  }

  function removeTasks(ids: string[]) {
    const label = ids.length === 1 ? "this task" : `${ids.length} tasks`;
    if (!window.confirm(`Delete ${label}? This cannot be undone.`)) return;
    const idSet = new Set(ids);
    const next = tasks.filter(t => !idSet.has(t.id));
    return mutate(next, () => Promise.all(ids.map(id =>
      fetch(`/api/teams/${slug}/tasks/${id}`, { method: "DELETE" }),
    )));
  }

  if (loading) return <LoadingState />;
  if (forbidden) return <AccessDenied />;

  const needle = text.trim().toLowerCase();
  const filtered = tasks.filter(t => {
    if (epicFilter && t.epicId !== epicFilter) return false;
    if (sprintFilter === "none" && t.sprintId !== null) return false;
    if (sprintFilter && sprintFilter !== "none" && t.sprintId !== sprintFilter) return false;
    if (assigneeFilter && t.ownerId !== assigneeFilter) return false;
    if (statusFilter && t.status !== statusFilter) return false;
    if (needle && !`${t.title} ${t.externalTicketId} ${t.labels.join(" ")}`.toLowerCase().includes(needle)) return false;
    return true;
  });

  const grouped: Record<string, TaskRow[]> = { backlog: [], todo: [], in_progress: [], done: [] };
  for (const t of filtered) {
    (grouped[t.status] ?? grouped.todo).push(t);
  }
  // Board columns read in pull order: highest priority first, then biggest estimate.
  for (const list of Object.values(grouped)) {
    list.sort((a, b) => b.priority - a.priority || b.points - a.points);
  }

  const canCreate = perms.canWrite;
  const sprintName = (id: string | null) => (id ? sprints.find(s => s.id === id)?.name ?? null : null);
  const filtersOn = !!(epicFilter || sprintFilter || assigneeFilter || statusFilter || needle);

  return (
    <PageShell
      meta={{
        title: "Tasks",
        subtitle: team?.name ?? slug,
        guide: "The backlog is the ordered plan; the board is today's flow. Every task belongs to an Epic; Sprint is optional.",
        steps: [
          "Backlog: drag rows to set the order work should be picked up in",
          "Select rows to move them into a sprint or back to the backlog",
          "Board: drag cards between columns to change status",
        ],
      }}
      actions={canCreate ? <Button size="sm" onClick={() => openCreate()}>+ New task</Button> : undefined}
      tabBar={
        <TabBar
          tabs={[
            { key: "list", label: "Backlog", count: filtered.length },
            { key: "board", label: "Board" },
          ]}
          active={view}
          onChange={k => setView(k as "list" | "board")}
        />
      }
      filterBar={
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-xs">
          <div className="w-48">
            <Input value={text} onChange={setText} placeholder="Filter by title, key or label…" />
          </div>
          <Select value={epicFilter} onChange={setEpicFilter}>
            <option value="">All epics</option>
            {epics.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}
          </Select>
          <Select value={sprintFilter} onChange={setSprintFilter}>
            <option value="">All sprints</option>
            <option value="none">No sprint (backlog)</option>
            {sprints.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
          <Select value={assigneeFilter} onChange={setAssigneeFilter}>
            <option value="">Anyone</option>
            {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
          <Select value={statusFilter} onChange={setStatusFilter}>
            <option value="">Any status</option>
            {STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
          {filtersOn && (
            <button
              onClick={() => { setText(""); setEpicFilter(""); setSprintFilter(""); setAssigneeFilter(""); setStatusFilter(""); }}
              className="rounded-md px-2 py-1 font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              Clear filters
            </button>
          )}
          <span className="ml-auto tabular-nums text-muted-foreground">
            {filtered.length} of {tasks.length}
          </span>
        </div>
      }
    >
      {error && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
          <span className="flex-1">{error}</span>
          <button onClick={() => setError("")} aria-label="Dismiss error"><X size={13} /></button>
        </div>
      )}

      {view === "list" ? (
        <BacklogList
          slug={slug}
          tasks={filtered}
          sprints={sprints}
          // Ordering the backlog is a planning act; the rank drag is lead-only.
          canReorder={perms.canManage}
          canPlan={perms.canManage}
          canDelete={t => perms.canManage || (perms.canWrite && t.isOwn)}
          onReorder={reorder}
          onMoveToSprint={moveToSprint}
          onDelete={removeTasks}
        />
      ) : (
        <div className="flex gap-3 overflow-x-auto py-4">
          {COLS.map(col => (
            <div
              key={col.key}
              // Drop target is the whole column, so empty columns accept cards too.
              onDragOver={e => { e.preventDefault(); setDragOverCol(col.key); }}
              onDragLeave={() => setDragOverCol(c => (c === col.key ? null : c))}
              onDrop={e => {
                e.preventDefault();
                setDragOverCol(null);
                const id = e.dataTransfer.getData("taskId");
                if (id) moveTask(id, col.key);
              }}
              className={cn(
                "flex min-h-[420px] w-[290px] shrink-0 flex-col rounded-lg bg-muted/30 transition-colors",
                dragOverCol === col.key && "bg-accent/10 ring-1 ring-accent/40",
              )}
            >
              <div className="flex items-center gap-2 px-3 py-2.5">
                <StatusIcon status={col.key} />
                <span className="text-sm font-medium text-foreground">{col.label}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{grouped[col.key].length}</span>
                {canCreate && (
                  <button
                    onClick={() => openCreate(col.key)}
                    title={`New task in ${col.label}`}
                    className="ml-auto rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Plus size={15} />
                  </button>
                )}
              </div>

              <ul className="flex-1 space-y-2 px-2 pb-2">
                {grouped[col.key].map(t => (
                  <TaskCard key={t.id} task={t} slug={slug} sprintName={sprintName(t.sprintId)} />
                ))}
                {canCreate && (
                  <li>
                    <button
                      onClick={() => openCreate(col.key)}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-border py-2 text-xs text-muted-foreground hover:border-accent/50 hover:text-foreground"
                    >
                      <Plus size={13} /> Add task
                    </button>
                  </li>
                )}
              </ul>
            </div>
          ))}
        </div>
      )}

      <CreateDialog
        open={showCreate}
        onClose={() => setShowCreate(false)}
        context={{ label: team?.name ?? slug }}
        entity="New task"
        error={createErr}
        createMore={createMore}
        onCreateMoreChange={setCreateMore}
        submitLabel="Create task"
        onSubmit={createTask}
        submitting={creating}
        canSubmit={!!title.trim() && !!epicId}
        properties={
          <>
            <PropertyPill value={status} onChange={setStatus} options={STATUSES} placeholder="Status" icon={<CircleDashed size={13} />} />
            <PropertyPill
              value={String(priority)}
              onChange={v => setPriority(Number(v))}
              options={PRIORITIES}
              placeholder="Priority"
              icon={<SignalHigh size={13} />}
            />
            <PropertyPill
              value={ownerId}
              onChange={setOwnerId}
              options={[{ value: "", label: "Unassigned" }, ...members.map(m => ({ value: m.id, label: m.name }))]}
              placeholder="Assignee"
              icon={<UserCircle2 size={13} />}
            />
            <PropertyPill
              value={epicId}
              onChange={setEpicId}
              options={[{ value: "", label: "Epic — required" }, ...epics.map(e => ({ value: e.id, label: e.title }))]}
              placeholder="Epic"
              icon={<Layers size={13} />}
              required
            />
            <PropertyPill
              value={sprintId}
              onChange={setSprintId}
              options={[{ value: "", label: "No sprint" }, ...sprints.map(s => ({ value: s.id, label: s.name }))]}
              placeholder="Sprint"
              icon={<Timer size={13} />}
            />
            <PropertyInput
              value={points}
              onChange={v => setPoints(v.replace(/[^0-9]/g, ""))}
              placeholder="Points"
              icon={<Hash size={13} />}
              width="w-24"
            />
          </>
        }
      >
        <DialogTitleInput value={title} onChange={setTitle} placeholder="Task title" onSubmit={createTask} />
        <RichEditor value={description} onChange={setDescription} minHeight={96} placeholder="Add description…" bare />
      </CreateDialog>
    </PageShell>
  );
}
