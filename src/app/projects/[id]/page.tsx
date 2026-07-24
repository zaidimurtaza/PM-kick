"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  LoadingState, AccessDenied, EmptyState,
  HealthBadge, StatusBadge, SectionTitle, Button,
  Input, Select, Modal,
} from "@/components/ui";
import { DetailShell } from "@/components/page-shell";
import { Markdown } from "@/components/markdown";
import { RichEditor } from "@/components/rich-editor";
import { DETAIL_HINTS } from "@/lib/page-meta";
import { formatRecordKey } from "@/lib/formatters";
import { teamBasePath } from "@/lib/team-utils";
import { useUser } from "@/components/user-context";

interface EpicRow {
  id: string; title: string; lane: string; storyCount: number; doneCount: number;
  teamSlug: string; teamName: string;
}

interface ProjectDetail {
  id: string; name: string; status: string; healthColor: string;
  ownerName: string; startDate: string; targetDate: string | null;
  teamId: string; teamName: string; teamSlug: string;
  budgetTotal?: number; budgetSpent?: number; progress: number;
  description: string;
  dependencyNames: string[];
  epics: EpicRow[];
}

function formatDate(d: string, opts: Intl.DateTimeFormatOptions) {
  return new Date(d).toLocaleDateString("en-US", opts);
}

export default function ProjectDetailPage() {
  const params = useParams();
  const id = params.id as string;
  const { user } = useUser();
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "", description: "", status: "", healthColor: "", budgetTotal: "", targetDate: "",
  });

  const canEdit = user?.role === "pm" || user?.role === "admin";

  function loadProject() {
    fetch(`/api/projects/${id}`)
      .then(r => {
        if (r.status === 403) throw new Error("forbidden");
        if (r.status === 404) throw new Error("notfound");
        return r.json();
      })
      .then(setProject)
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }

  useEffect(loadProject, [id]);

  function openEdit() {
    if (!project) return;
    setForm({
      name: project.name,
      description: project.description ?? "",
      status: project.status,
      healthColor: project.healthColor,
      budgetTotal: project.budgetTotal ? String(project.budgetTotal) : "",
      targetDate: project.targetDate ?? "",
    });
    setEditing(true);
  }

  async function save() {
    setSaving(true);
    const res = await fetch(`/api/projects/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name.trim(),
        description: form.description,
        status: form.status,
        healthColor: form.healthColor,
        budgetTotal: form.budgetTotal.trim() ? Number(form.budgetTotal) : 0,
        targetDate: form.targetDate.trim() || null,
      }),
    });
    setSaving(false);
    if (res.ok) {
      // Merge the PATCH response in place — no second full GET round trip.
      // Edits here (name/desc/status/health/budget/target) don't affect the
      // epics/progress/dependencies already in state.
      const updated = await res.json().catch(() => null);
      if (updated) setProject(p => (p ? { ...p, ...updated } : p));
      setEditing(false);
    }
  }

  if (loading) return <LoadingState />;
  if (error === "forbidden") return <AccessDenied />;
  if (error || !project) return <EmptyState title="Project not found" message="This project may have been removed or you may not have access." />;

  const hasBudget = project.budgetTotal !== undefined && project.budgetTotal > 0;
  const budgetPct = hasBudget ? Math.round(((project.budgetSpent || 0) / project.budgetTotal!) * 100) : 0;
  const teamPath = project.teamSlug ? teamBasePath(project.teamSlug) : null;

  const subtitleParts = [formatRecordKey(project.id), project.teamName];
  if (project.targetDate) subtitleParts.push(`Target ${formatDate(project.targetDate, { month: "long", day: "numeric", year: "numeric" })}`);

  return (
    <DetailShell
      breadcrumb={[
        { label: project.teamName, href: teamPath ? `${teamPath}/projects` : undefined },
        { label: "Projects", href: teamPath ? `${teamPath}/projects` : undefined },
        { label: project.name },
      ]}
      title={project.name}
      subtitle={subtitleParts.join(" · ")}
      hint={DETAIL_HINTS.project}
      actions={
        <>
          <HealthBadge color={project.healthColor} />
          <StatusBadge status={project.status} />
          {canEdit && <Button size="sm" variant="secondary" onClick={openEdit}>Edit</Button>}
        </>
      }
    >
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Owner</div>
          <div className="mt-2 text-sm font-medium">{project.ownerName}</div>
          <div className="mt-1 text-[11px] text-muted-foreground">Accountable PM for delivery</div>
        </div>

        <div className="card-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Progress</div>
          <div className="mt-2 text-2xl font-semibold">{project.progress}%</div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-accent" style={{ width: `${project.progress}%` }} />
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">Tasks completed across linked epics</div>
        </div>

        {project.budgetTotal !== undefined && (
          <div className="card-surface p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Budget</div>
            {hasBudget ? (
              <>
                <div className="mt-2 text-sm font-medium">${(project.budgetSpent || 0).toLocaleString()} / ${project.budgetTotal!.toLocaleString()}</div>
                <div className="mt-1 text-[11px] text-muted-foreground">{budgetPct}% spent · <Link href="/financials" className="text-accent hover:underline">View financials</Link></div>
              </>
            ) : (
              <>
                <div className="mt-2 text-sm text-muted-foreground">No budget set</div>
                {canEdit && <button onClick={openEdit} className="mt-1 text-[11px] text-accent hover:underline">Set a budget</button>}
              </>
            )}
          </div>
        )}

        <div className="card-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Timeline</div>
          {project.targetDate ? (
            <div className="mt-2 text-sm">
              {formatDate(project.startDate, { month: "short", day: "numeric" })} → {formatDate(project.targetDate, { month: "short", day: "numeric", year: "numeric" })}
            </div>
          ) : (
            <>
              <div className="mt-2 text-sm text-muted-foreground">No target date</div>
              {canEdit && <button onClick={openEdit} className="mt-1 text-[11px] text-accent hover:underline">Set a target</button>}
            </>
          )}
        </div>
      </div>

      <div className="card-surface mb-6 p-5">
        <SectionTitle action={canEdit ? (
          <button onClick={openEdit} className="text-xs font-medium text-accent hover:underline">Edit</button>
        ) : undefined}>
          Description
        </SectionTitle>
        {project.description?.trim()
          ? <Markdown>{project.description}</Markdown>
          : <p className="text-sm text-muted-foreground">No description yet.{canEdit ? " Click Edit to add context, goals, and milestones in Markdown." : ""}</p>}
      </div>

      {teamPath && (
        <div className="card-surface mb-6 flex flex-wrap items-center justify-between gap-4 p-4">
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Owning team</div>
            <div className="mt-1 text-lg font-semibold">{project.teamName}</div>
            <p className="mt-1 text-xs text-muted-foreground">
              All delivery for this project happens under this team — epics, sprints, and tasks.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`${teamPath}/tasks`}><Button size="sm" variant="secondary">Open tasks board</Button></Link>
            <Link href={`${teamPath}/epics`}><Button size="sm" variant="secondary">View epics</Button></Link>
            <Link href={`${teamPath}/sprints`}><Button size="sm" variant="secondary">View sprints</Button></Link>
          </div>
        </div>
      )}

      {project.dependencyNames.length > 0 && (
        <div className="card-surface mb-6 p-4">
          <SectionTitle>Dependencies</SectionTitle>
          <p className="mb-2 text-xs text-muted-foreground">This project cannot finish until these dependencies are resolved.</p>
          <ul className="space-y-2">
            {project.dependencyNames.map((d, i) => (
              <li key={i} className="flex items-center gap-2 text-sm text-foreground">
                <span className="rounded-md bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive">Blocked by</span> {d}
              </li>
            ))}
          </ul>
        </div>
      )}

      <SectionTitle action={teamPath ? (
        <Link href={`${teamPath}/epics`} className="text-xs font-medium text-accent hover:underline">Manage epics in team →</Link>
      ) : undefined}>
        Linked epics
      </SectionTitle>
      <p className="mb-3 text-xs text-muted-foreground">Epics linked to this project. Create new epics under the owning team.</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {project.epics.length === 0 ? (
          <p className="text-sm text-muted-foreground">No epics linked yet. Open the team&apos;s Epics page to add one.</p>
        ) : project.epics.map(epic => (
          <Link
            key={epic.id}
            href={epic.teamSlug ? `${teamBasePath(epic.teamSlug)}/epics/${epic.id}` : "#"}
            className="card-surface block p-4 transition-colors hover:border-accent/40"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">{epic.title}</h3>
              <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-xs font-medium capitalize text-muted-foreground">{epic.lane}</span>
            </div>
            <div className="text-xs text-muted-foreground">{epic.doneCount} / {epic.storyCount} tasks done · {epic.teamName}</div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${epic.storyCount > 0 ? (epic.doneCount / epic.storyCount) * 100 : 0}%` }} />
            </div>
          </Link>
        ))}
      </div>

      <Modal open={editing} onClose={() => setEditing(false)} size="xl" title="Edit project">
        <div className="space-y-4">
          <input
            value={form.name}
            onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
            placeholder="Project name"
            className="w-full bg-transparent text-2xl font-semibold text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
          />
          <div>
            <RichEditor value={form.description} onChange={v => setForm(f => ({ ...f, description: v }))} minHeight={200} placeholder="Goals, scope, milestones…" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Status</span>
              <Select value={form.status} onChange={v => setForm(f => ({ ...f, status: v }))} className="w-full">
                <option value="planning">Planning</option>
                <option value="active">Active</option>
                <option value="on_hold">On hold</option>
                <option value="completed">Completed</option>
              </Select>
            </div>
            <div>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Health</span>
              <Select value={form.healthColor} onChange={v => setForm(f => ({ ...f, healthColor: v }))} className="w-full">
                <option value="green">On track</option>
                <option value="amber">At risk</option>
                <option value="red">Blocked</option>
              </Select>
            </div>
            <div>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Budget</span>
              <Input type="number" min={0} step={1} inputMode="decimal" value={form.budgetTotal} onChange={v => setForm(f => ({ ...f, budgetTotal: v }))} placeholder="0" />
            </div>
            <div>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Target date</span>
              <input
                type="date"
                value={form.targetDate}
                onChange={e => setForm(f => ({ ...f, targetDate: e.target.value }))}
                className="w-full rounded-lg border border-border bg-card/80 px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/20"
              />
            </div>
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving || !form.name.trim()}>{saving ? "Saving…" : "Save changes"}</Button>
        </div>
      </Modal>
    </DetailShell>
  );
}
