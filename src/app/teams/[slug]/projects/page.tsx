"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  Button, LoadingState, AccessDenied,
  HealthBadge, StatusBadge, DataTable,
} from "@/components/ui";
import { CreateDialog, DialogTitleInput, PropertyInput, PropertyDate } from "@/components/create-dialog";
import { PageShell, TableLinkRow, TableCellLink } from "@/components/page-shell";
import { RichEditor } from "@/components/rich-editor";
import { Wallet, CalendarDays } from "lucide-react";
import { useUser } from "@/components/user-context";
import { teamBasePath } from "@/lib/team-utils";

interface ProjectRow {
  id: string;
  name: string;
  status: string;
  healthColor: string;
  ownerName: string;
  targetDate: string;
  epicCount: number;
}

/**
 * Team-scoped project list — create and manage initiatives for this team.
 */
export default function TeamProjectsPage() {
  const { slug } = useParams<{ slug: string }>();
  const { loading: userLoading } = useUser();
  const [team, setTeam] = useState<{ id: string; name: string } | null>(null);
  const [rows, setRows] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [budget, setBudget] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [creating, setCreating] = useState(false);

  // Authoritative for THIS team: the workspace role says "pm" for a lead of any
  // team, which is not the same as being a lead of the team in the URL.
  const [canCreate, setCanCreate] = useState(false);

  const load = useCallback(() => {
    fetch(`/api/teams/${slug}/projects`)
      .then(r => { if (r.status === 403) { setForbidden(true); throw new Error(); } return r.json(); })
      .then(d => { setTeam(d.team); setRows(d.rows || []); setCanCreate(!!d.permissions?.canManage); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(() => {
    if (userLoading) return;
    load();
  }, [userLoading, load]);

  function resetForm() {
    setName("");
    setDescription("");
    setBudget("");
    setTargetDate("");
  }

  async function createProject() {
    if (!name.trim()) return;
    setCreating(true);
    const res = await fetch(`/api/teams/${slug}/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        description,
        budgetTotal: budget.trim() ? Number(budget) : 0,
        targetDate: targetDate || undefined,
      }),
    });
    setCreating(false);
    if (res.ok) {
      setShowNew(false);
      resetForm();
      load();
    }
  }

  if (userLoading || loading) return <LoadingState />;
  if (forbidden) return <AccessDenied />;

  return (
    <PageShell
      meta={{
        title: "Projects",
        subtitle: `${team?.name ?? "Team"} — initiatives, budget, timeline`,
        guide: "Projects for this team. Epics, sprints, and tasks for delivery are the other items under this team in the sidebar.",
        steps: [
          "+ New project registers an initiative for this team",
          "Open a row for budget, health, and linked epics",
          "Do daily work under Tasks in this same team",
        ],
        hint: "Portfolio and Financials roll up all teams’ projects",
      }}
      actions={canCreate ? (
        <Button size="sm" onClick={() => setShowNew(true)}>+ New project</Button>
      ) : undefined}
    >
      <div className="py-4">
        <DataTable
          headers={
            <>
              <th className="px-4 py-3">Project</th>
              <th className="px-4 py-3">Owner</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Health</th>
              <th className="px-4 py-3">Target</th>
              <th className="px-4 py-3">Epics</th>
            </>
          }
        >
          {rows.map(p => (
            <TableLinkRow key={p.id} href={`/projects/${p.id}`}>
              <TableCellLink href={`/projects/${p.id}`}>{p.name}</TableCellLink>
              <td className="px-4 py-3 text-sm text-muted-foreground">{p.ownerName}</td>
              <td className="px-4 py-3"><StatusBadge status={p.status} /></td>
              <td className="px-4 py-3"><HealthBadge color={p.healthColor} /></td>
              <td className="px-4 py-3 text-sm text-muted-foreground">
                {p.targetDate ? new Date(p.targetDate).toLocaleDateString() : "—"}
              </td>
              <td className="px-4 py-3 text-sm tabular-nums">{p.epicCount}</td>
            </TableLinkRow>
          ))}
        </DataTable>
        {rows.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No projects for {team?.name}.{canCreate ? " Click + New project to add one." : ""}
          </p>
        )}
      </div>

      <CreateDialog
        open={showNew}
        onClose={() => setShowNew(false)}
        context={{ label: team?.name ?? slug }}
        entity="New project"
        submitLabel="Create project"
        onSubmit={createProject}
        submitting={creating}
        canSubmit={!!name.trim()}
        footerLeft={
          <span className="text-[11px] text-muted-foreground">
            Work lives under{" "}
            <Link href={`${teamBasePath(slug)}/tasks`} className="text-accent hover:underline">Tasks</Link> and{" "}
            <Link href={`${teamBasePath(slug)}/epics`} className="text-accent hover:underline">Epics</Link>.
          </span>
        }
        properties={
          <>
            <PropertyInput value={budget} onChange={setBudget} placeholder="Budget" icon={<Wallet size={13} />} width="w-32" />
            <PropertyDate value={targetDate} onChange={setTargetDate} label="Target" icon={<CalendarDays size={13} />} />
          </>
        }
      >
        <DialogTitleInput value={name} onChange={setName} placeholder="Project name" onSubmit={createProject} />
        <RichEditor value={description} onChange={setDescription} minHeight={120} placeholder="Add a description, goals, milestones…" bare />
      </CreateDialog>
    </PageShell>
  );
}
