"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import {
  LoadingState, AccessDenied, StatusBadge, SectionTitle,
  Button, Input, Select, Modal,
} from "@/components/ui";
import { Markdown } from "@/components/markdown";
import { RichEditor } from "@/components/rich-editor";
import { teamBasePath } from "@/lib/team-utils";

interface EpicData {
  title: string; description: string; status: string; lane: string;
  budgetAllocated: number | null; actualSpend: number; remaining: number | null; approvedByName: string | null;
}

export default function EpicDetailPage() {
  const { slug, id } = useParams<{ slug: string; id: string }>();
  const router = useRouter();
  const [data, setData] = useState<{
    epic: EpicData;
    tasks: { id: string; title: string; status: string; ownerName: string }[];
    sprints: { id: string; name: string }[];
    permissions?: { canManage: boolean };
  } | null>(null);
  const [budget, setBudget] = useState("");
  const [loading, setLoading] = useState(true);

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ title: "", description: "", status: "", lane: "" });

  const [error, setError] = useState("");

  const load = useCallback(() => {
    fetch(`/api/teams/${slug}/epics/${id}`)
      .then(r => (r.ok ? r.json() : null))
      .then(setData)
      .finally(() => setLoading(false));
  }, [slug, id]);

  useEffect(() => { load(); }, [load]);

  /**
   * Deletes the epic. A non-empty epic comes back as a 409 rather than silently
   * taking its tasks with it, so the confirmation to cascade is a second,
   * explicit decision.
   */
  async function remove(cascade = false) {
    if (!cascade && !window.confirm("Delete this epic?")) return;
    setError("");
    const res = await fetch(`/api/teams/${slug}/epics/${id}?cascade=${cascade}`, { method: "DELETE" });
    if (res.ok) { router.push(`${teamBasePath(slug)}/epics`); return; }
    const body = await res.json().catch(() => ({}));
    if (res.status === 409 && !cascade) {
      if (window.confirm(`${body.error}

Delete the epic AND its tasks?`)) await remove(true);
      return;
    }
    setError(body.error || "Could not delete this epic.");
  }

  async function approveBudget() {
    await fetch(`/api/teams/${slug}/epics/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ budgetAllocated: Number(budget) }),
    });
    setBudget("");
    load();
  }

  function openEdit() {
    if (!data) return;
    setForm({
      title: data.epic.title,
      description: data.epic.description ?? "",
      status: data.epic.status,
      lane: data.epic.lane,
    });
    setEditing(true);
  }

  async function save() {
    setSaving(true);
    const res = await fetch(`/api/teams/${slug}/epics/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: form.title.trim(),
        description: form.description,
        status: form.status,
        lane: form.lane,
      }),
    });
    setSaving(false);
    if (res.ok) {
      const updated = await res.json().catch(() => null);
      if (updated?.epic) setData(d => (d ? { ...d, epic: { ...d.epic, ...updated.epic } } : d));
      setEditing(false);
    }
  }

  if (loading) return <LoadingState />;
  if (!data) return <AccessDenied />;

  const { epic, tasks, sprints } = data;
  const canEdit = data.permissions?.canManage ?? false;

  return (
    <PageShell
      meta={{ title: epic.title, subtitle: "Epic", guide: "Group of related tasks with its own budget.", steps: [] }}
      breadcrumb={[
        { label: "Epics", href: `${teamBasePath(slug)}/epics` },
        { label: epic.title },
      ]}
      actions={canEdit ? <Button size="sm" variant="secondary" onClick={openEdit}>Edit</Button> : undefined}
    >
      <div className="space-y-6 py-4">
        {error && (
          <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">{error}</p>
        )}

        <div className="flex items-center gap-2">
          <StatusBadge status={epic.status} />
          <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium capitalize text-muted-foreground">{epic.lane}</span>
          {epic.approvedByName && <span className="text-xs text-muted-foreground">Approved by {epic.approvedByName}</span>}
        </div>

        <div className="card-surface p-5">
          <SectionTitle action={canEdit ? <button onClick={openEdit} className="text-xs font-medium text-accent hover:underline">Edit</button> : undefined}>
            Description
          </SectionTitle>
          {epic.description?.trim()
            ? <Markdown>{epic.description}</Markdown>
            : <p className="text-sm text-muted-foreground">No description yet.{canEdit ? " Click Edit to add scope and outcomes in Markdown." : ""}</p>}
        </div>

        <div className="rounded-lg border border-border p-4 text-sm">
          <p className="text-muted-foreground">Budget vs actual</p>
          <p className="mt-1 text-lg font-semibold">
            ${epic.actualSpend.toLocaleString()}
            {epic.budgetAllocated != null && ` / $${epic.budgetAllocated.toLocaleString()}`}
          </p>
          {epic.remaining != null && <p className="text-xs text-muted-foreground">${epic.remaining.toLocaleString()} remaining</p>}
          {!epic.budgetAllocated && <p className="mt-1 text-xs text-muted-foreground">No budget assigned yet.</p>}
          {canEdit && (
            <div className="mt-3 flex gap-2">
              <Input value={budget} onChange={setBudget} placeholder="Budget amount" />
              <Button size="sm" onClick={approveBudget} disabled={!budget.trim()}>Assign budget</Button>
            </div>
          )}
        </div>

        <div>
          <h3 className="mb-2 text-sm font-medium">Linked sprints</h3>
          <ul className="text-sm text-muted-foreground">
            {sprints.length ? sprints.map(s => (
              <li key={s.id}><Link href={`${teamBasePath(slug)}/sprints/${s.id}`} className="hover:text-foreground">{s.name}</Link></li>
            )) : <li>None yet</li>}
          </ul>
        </div>

        <div>
          <h3 className="mb-2 text-sm font-medium">Tasks ({tasks.length})</h3>
          <ul className="divide-y divide-border">
            {tasks.map(t => (
              <li key={t.id} className="py-2">
                <Link href={`${teamBasePath(slug)}/tasks/${t.id}`} className="text-sm font-medium hover:text-primary">{t.title}</Link>
                <p className="text-xs text-muted-foreground">{t.status} · {t.ownerName}</p>
              </li>
            ))}
          </ul>
        </div>

        {canEdit && (
          <div className="border-t border-border pt-4">
            <button onClick={() => remove()} className="text-xs font-medium text-rose-500 hover:underline">Delete epic</button>
            <p className="mt-1 text-xs text-muted-foreground">
              An epic holding tasks can only be deleted once they are moved — or together with them.
            </p>
          </div>
        )}
      </div>

      <Modal open={editing} onClose={() => setEditing(false)} size="xl" title="Edit epic">
        <div className="space-y-4">
          <input
            value={form.title}
            onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
            placeholder="Epic title"
            className="w-full bg-transparent text-2xl font-semibold text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
          />
          <div>
            <RichEditor value={form.description} onChange={v => setForm(f => ({ ...f, description: v }))} minHeight={200} placeholder="Scope, outcomes, context…" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Status</span>
              <Select value={form.status} onChange={v => setForm(f => ({ ...f, status: v }))} className="w-full">
                <option value="planned">Planned</option>
                <option value="active">Active</option>
                <option value="done">Done</option>
              </Select>
            </div>
            <div>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Lane</span>
              <Select value={form.lane} onChange={v => setForm(f => ({ ...f, lane: v }))} className="w-full">
                <option value="now">Now</option>
                <option value="next">Next</option>
                <option value="later">Later</option>
              </Select>
            </div>
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving || !form.title.trim()}>{saving ? "Saving…" : "Save changes"}</Button>
        </div>
      </Modal>
    </PageShell>
  );
}
