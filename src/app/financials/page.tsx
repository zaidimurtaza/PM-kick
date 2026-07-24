"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Select, LoadingState, AccessDenied, EmptyState, Pagination, SectionTitle, DataTable,
  Button, Input, Label, Modal,
} from "@/components/ui";
import { PageShell, FilterField, TableLinkRow, TableCellLink } from "@/components/page-shell";
import { PAGE_META } from "@/lib/page-meta";
import { useUser } from "@/components/user-context";
import { useConfirm } from "@/components/app-dialogs";

interface ProjectFinancial {
  id: string; name: string; budgetTotal: number; budgetSpent: number;
  remaining: number; percentUsed: number; teamName: string; ownerName: string;
  hours: number; cost: number; billed: number; margin: number; marginPercent: number;
}
interface TimeEntryRow {
  id: string; userId: string; userName: string; projectId: string; projectName: string;
  hours: number; date: string; billable: boolean; note: string;
  cost: number; billed: number; canEdit: boolean;
}
interface Totals {
  budgetTotal: number; budgetSpent: number; hours: number; cost: number; billed: number;
  margin: number; marginPercent: number;
}
interface Person { id: string; name: string }

const ZERO_TOTALS: Totals = {
  budgetTotal: 0, budgetSpent: 0, hours: 0, cost: 0, billed: 0, margin: 0, marginPercent: 0,
};

/**
 * Currency formatter for the workspace currency, falling back to USD if the
 * stored code is not one Intl recognises.
 */
function makeFormatter(currency: string, maximumFractionDigits = 0) {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits });
  } catch {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits });
  }
}

/** Today in the viewer's own timezone — `toISOString()` would drift a day west of UTC. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Renders a YYYY-MM-DD ledger date without the UTC-parse off-by-one. */
function formatDay(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Date field — the shared `Input` has no `type`, and a raw picker is worth it here. */
function DateInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      type="date"
      value={value}
      onChange={e => onChange(e.target.value)}
      className="w-full rounded-lg border border-border bg-card/80 px-3 py-2 text-sm text-foreground input-glow focus:outline-none backdrop-blur-sm"
    />
  );
}

interface LogForm { projectId: string; userId: string; hours: string; date: string; billable: string; note: string }

const EMPTY_FORM: LogForm = { projectId: "", userId: "", hours: "", date: today(), billable: "true", note: "" };

export default function FinancialsPage() {
  const { loading: userLoading } = useUser();
  const { confirm, ConfirmDialog } = useConfirm();
  const [projects, setProjects] = useState<ProjectFinancial[]>([]);
  const [timeEntries, setTimeEntries] = useState<TimeEntryRow[]>([]);
  const [totals, setTotals] = useState<Totals>(ZERO_TOTALS);
  const [timeTotals, setTimeTotals] = useState({ hours: 0, cost: 0, billed: 0 });
  const [currency, setCurrency] = useState("USD");
  const [people, setPeople] = useState<Person[]>([]);
  const [canLogForOthers, setCanLogForOthers] = useState(false);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [projectFilter, setProjectFilter] = useState("");
  const [billableFilter, setBillableFilter] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [showLog, setShowLog] = useState(false);
  const [form, setForm] = useState<LogForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({ hours: "", date: "", billable: "true", note: "" });
  const pageSize = 25;

  const load = useCallback(() => {
    const params = new URLSearchParams();
    if (projectFilter) params.set("projectId", projectFilter);
    if (billableFilter) params.set("billable", billableFilter);
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));
    return fetch(`/api/financials?${params}`)
      .then(r => { if (r.status === 403) { setForbidden(true); throw new Error("forbidden"); } return r.json(); })
      .then(data => {
        setProjects(data.projects ?? []);
        setTimeEntries(data.timeEntries ?? []);
        setTotal(data.timeTotal ?? 0);
        setTotals(data.totals ?? ZERO_TOTALS);
        setTimeTotals(data.timeTotals ?? { hours: 0, cost: 0, billed: 0 });
        setCurrency(data.currency ?? "USD");
        setPeople(data.people ?? []);
        setCanLogForOthers(Boolean(data.canLogForOthers));
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [projectFilter, billableFilter, page]);

  useEffect(() => { if (!userLoading) load(); }, [userLoading, load]);

  function logTime() {
    if (!form.projectId) { setError("Pick a project"); return; }
    if (!form.hours.trim()) { setError("Hours are required"); return; }
    setSaving(true);
    setError("");
    fetch("/api/time-entries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: form.projectId,
        userId: form.userId || undefined,
        hours: Number(form.hours),
        date: form.date,
        billable: form.billable === "true",
        note: form.note,
      }),
    })
      .then(r => r.json().then(b => { if (!r.ok) throw new Error(b.error || "Failed to log time"); return b; }))
      .then(() => { setShowLog(false); setForm({ ...EMPTY_FORM, date: form.date }); setPage(1); return load(); })
      .catch(e => setError(e.message))
      .finally(() => setSaving(false));
  }

  function startEdit(t: TimeEntryRow) {
    setEditingId(t.id);
    setError("");
    setEditDraft({ hours: String(t.hours), date: t.date, billable: String(t.billable), note: t.note });
  }

  function saveEdit(id: string) {
    setSaving(true);
    setError("");
    fetch(`/api/time-entries/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        hours: Number(editDraft.hours),
        date: editDraft.date,
        billable: editDraft.billable === "true",
        note: editDraft.note,
      }),
    })
      .then(r => r.json().then(b => { if (!r.ok) throw new Error(b.error || "Failed to save entry"); return b; }))
      .then(() => { setEditingId(null); return load(); })
      .catch(e => setError(e.message))
      .finally(() => setSaving(false));
  }

  async function removeEntry(id: string) {
    const ok = await confirm({
      title: "Delete time entry",
      description: "Delete this time entry? The project's spend will be adjusted.",
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!ok) return;
    setError("");
    fetch(`/api/time-entries/${id}`, { method: "DELETE" })
      .then(r => r.json().then(b => { if (!r.ok) throw new Error(b.error || "Failed to delete entry"); return b; }))
      .then(() => load())
      .catch(e => setError(e.message));
  }

  if (userLoading || loading) return <LoadingState />;
  if (forbidden) return <AccessDenied />;

  const fmt = makeFormatter(currency);
  const fmtExact = makeFormatter(currency, 2);
  const filtered = Boolean(projectFilter || billableFilter);

  if (projects.length === 0 && timeEntries.length === 0 && !filtered) {
    return (
      <EmptyState
        title="No financial data yet"
        message="Create a project with a budget, then log hours against it — spend, billings and margin appear here."
        action={<Link href="/projects" className="text-sm font-medium text-accent hover:underline">Go to projects</Link>}
      />
    );
  }

  const overBudget = projects.filter(p => p.percentUsed > 90).length;
  const totalPages = Math.ceil(total / pageSize);
  // Bars are scaled against the biggest budget in the portfolio so two projects
  // can be compared by eye instead of each being drawn to its own 100%.
  const maxBudget = Math.max(1, ...projects.map(p => Math.max(p.budgetTotal, p.budgetSpent)));

  return (
    <PageShell
      meta={PAGE_META.financials}
      actions={<Button size="sm" onClick={() => { setError(""); setShowLog(true); }}>+ Log time</Button>}
      kpis={[
        { label: "Total budget", value: fmt.format(totals.budgetTotal), hint: "Across projects" },
        {
          label: "Spent (cost)",
          value: fmt.format(totals.cost),
          hint: totals.budgetTotal > 0 ? `${Math.round((totals.budgetSpent / totals.budgetTotal) * 100)}% of budget` : "No budget set",
        },
        { label: "Billed", value: fmt.format(totals.billed), hint: `${totals.hours.toLocaleString()} hours logged` },
        {
          label: "Margin",
          value: fmt.format(totals.margin),
          color: totals.margin < 0 ? "text-red-600" : undefined,
          hint: `${totals.marginPercent}% • ${overBudget} project${overBudget === 1 ? "" : "s"} over 90% budget`,
        },
      ]}
    >
      {error && <div className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">{error}</div>}

      <SectionTitle>Budget vs actual — click a project for delivery details</SectionTitle>
      <div className="mb-8 grid grid-cols-1 gap-3 lg:grid-cols-2">
        {projects.slice(0, 12).map(p => (
          <Link key={p.id} href={`/projects/${p.id}`} className="group rounded-xl border border-border bg-card p-4 hover:border-accent/40">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <span className="text-sm font-semibold group-hover:text-accent">{p.name}</span>
                <div className="text-[11px] text-muted-foreground">{p.teamName} • {p.ownerName}</div>
              </div>
              <span className={`text-xs font-bold ${p.percentUsed > 90 ? "text-red-600" : p.percentUsed > 70 ? "text-amber-600" : "text-emerald-600"}`}>
                {p.percentUsed}% used
              </span>
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-3 text-xs">
                <span className="w-12 text-muted-foreground">Budget</span>
                <div className="h-2 flex-1 rounded-full bg-muted">
                  <div className="h-full rounded-full bg-muted-foreground/25" style={{ width: `${(p.budgetTotal / maxBudget) * 100}%` }} />
                </div>
                <span className="w-16 text-right font-medium tabular-nums">{fmt.format(p.budgetTotal)}</span>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span className="w-12 text-muted-foreground">Spent</span>
                <div className="h-2 flex-1 rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full ${p.percentUsed > 90 ? "bg-red-400" : p.percentUsed > 70 ? "bg-amber-400" : "bg-emerald-400"}`}
                    style={{ width: `${Math.min((p.budgetSpent / maxBudget) * 100, 100)}%` }}
                  />
                </div>
                <span className="w-16 text-right font-medium tabular-nums">{fmt.format(p.budgetSpent)}</span>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
              <span>{fmt.format(p.remaining)} remaining</span>
              <span>{p.hours.toLocaleString()}h logged</span>
              <span>Billed {fmt.format(p.billed)}</span>
              <span className={p.margin < 0 ? "font-medium text-red-600" : "font-medium text-emerald-600"}>
                Margin {fmt.format(p.margin)} ({p.marginPercent}%)
              </span>
            </div>
          </Link>
        ))}
      </div>

      <SectionTitle>Summary table</SectionTitle>
      <DataTable
        footer="Cost and billed come from logged time at the rate each person was booked at. Margin is billed minus cost."
        headers={
          <>
            <th className="px-4 py-3">Project</th>
            <th className="px-4 py-3">Team</th>
            <th className="px-4 py-3">Budget</th>
            <th className="px-4 py-3">Hours</th>
            <th className="px-4 py-3">Cost</th>
            <th className="px-4 py-3">Billed</th>
            <th className="px-4 py-3">Margin</th>
            <th className="px-4 py-3">% used</th>
          </>
        }
      >
        {projects.map(p => (
          <TableLinkRow key={p.id} href={`/projects/${p.id}`}>
            <TableCellLink href={`/projects/${p.id}`}>{p.name}</TableCellLink>
            <td className="px-4 py-3 text-sm text-muted-foreground">{p.teamName}</td>
            <td className="px-4 py-3 text-sm tabular-nums">{fmt.format(p.budgetTotal)}</td>
            <td className="px-4 py-3 text-sm tabular-nums">{p.hours.toLocaleString()}</td>
            <td className="px-4 py-3 text-sm tabular-nums">{fmt.format(p.cost)}</td>
            <td className="px-4 py-3 text-sm tabular-nums">{fmt.format(p.billed)}</td>
            <td className={`px-4 py-3 text-sm font-medium tabular-nums ${p.margin < 0 ? "text-red-600" : "text-emerald-600"}`}>
              {fmt.format(p.margin)} <span className="text-xs font-normal text-muted-foreground">({p.marginPercent}%)</span>
            </td>
            <td className="px-4 py-3">
              <span className={`text-sm font-semibold ${p.percentUsed > 90 ? "text-red-600" : p.percentUsed > 70 ? "text-amber-600" : "text-emerald-600"}`}>{p.percentUsed}%</span>
            </td>
          </TableLinkRow>
        ))}
      </DataTable>

      <SectionTitle action={<Button size="sm" variant="secondary" onClick={() => { setError(""); setShowLog(true); }}>+ Log time</Button>}>
        Time entries log
      </SectionTitle>
      <div className="mb-4 flex flex-wrap gap-4">
        <FilterField label="Project">
          <Select value={projectFilter} onChange={v => { setProjectFilter(v); setPage(1); }}>
            <option value="">All projects</option>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </FilterField>
        <FilterField label="Billable">
          <Select value={billableFilter} onChange={v => { setBillableFilter(v); setPage(1); }}>
            <option value="">All entries</option>
            <option value="true">Billable only</option>
            <option value="false">Non-billable only</option>
          </Select>
        </FilterField>
      </div>
      {timeEntries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card/40 px-4 py-10 text-center">
          <p className="text-sm font-medium text-foreground">No time entries yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {filtered
              ? "No entries match the current filters."
              : "Logged hours will appear here once the team starts tracking time against projects."}
          </p>
          {!filtered && (
            <div className="mt-4 flex justify-center">
              <Button size="sm" onClick={() => { setError(""); setShowLog(true); }}>+ Log time</Button>
            </div>
          )}
        </div>
      ) : (
        <>
          <DataTable
            footer={`${timeTotals.hours.toLocaleString()} hours • cost ${fmtExact.format(timeTotals.cost)} • billed ${fmtExact.format(timeTotals.billed)} across ${total} entr${total === 1 ? "y" : "ies"} matching these filters`}
            headers={
              <>
                <th className="px-4 py-3">Person</th>
                <th className="px-4 py-3">Project</th>
                <th className="w-24 px-4 py-3">Hours</th>
                <th className="px-4 py-3">Cost</th>
                <th className="px-4 py-3">Billed</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Billable</th>
                <th className="w-32 px-4 py-3">Actions</th>
              </>
            }
          >
            {timeEntries.map(t => (
              editingId === t.id ? (
                <tr key={t.id} className="border-b border-border/60 bg-muted/20">
                  <td className="px-4 py-3 text-sm font-medium">{t.userName}</td>
                  <td className="px-4 py-3 text-sm">{t.projectName}</td>
                  <td className="px-4 py-3">
                    <Input value={editDraft.hours} onChange={v => setEditDraft(d => ({ ...d, hours: v }))} />
                  </td>
                  <td className="px-4 py-3 text-sm text-muted-foreground" colSpan={2}>
                    <Input value={editDraft.note} onChange={v => setEditDraft(d => ({ ...d, note: v }))} placeholder="Note" />
                  </td>
                  <td className="px-4 py-3">
                    <DateInput value={editDraft.date} onChange={v => setEditDraft(d => ({ ...d, date: v }))} />
                  </td>
                  <td className="px-4 py-3">
                    <Select value={editDraft.billable} onChange={v => setEditDraft(d => ({ ...d, billable: v }))}>
                      <option value="true">Yes</option>
                      <option value="false">No</option>
                    </Select>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1">
                      <Button size="sm" disabled={saving} onClick={() => saveEdit(t.id)}>Save</Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>Cancel</Button>
                    </div>
                  </td>
                  <td className="px-2 py-3" />
                </tr>
              ) : (
                <tr key={t.id} className="border-b border-border/60">
                  <td className="px-4 py-3 text-sm font-medium">{t.userName}</td>
                  <td className="px-4 py-3 text-sm">
                    <Link href={`/projects/${t.projectId}`} className="text-accent hover:underline">{t.projectName}</Link>
                    {t.note && <div className="mt-0.5 truncate text-[11px] text-muted-foreground" title={t.note}>{t.note}</div>}
                  </td>
                  <td className="px-4 py-3 text-sm tabular-nums">{t.hours}h</td>
                  <td className="px-4 py-3 text-sm tabular-nums">{fmtExact.format(t.cost)}</td>
                  <td className="px-4 py-3 text-sm tabular-nums">{fmtExact.format(t.billed)}</td>
                  <td className="px-4 py-3 text-sm">{formatDay(t.date)}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${t.billable ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}>
                      {t.billable ? "Yes" : "No"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {t.canEdit ? (
                      <div className="flex gap-1">
                        <Button size="sm" variant="secondary" onClick={() => startEdit(t)}>Edit</Button>
                        <Button size="sm" variant="ghost" onClick={() => removeEntry(t.id)}>Delete</Button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-2 py-3" />
                </tr>
              )
            ))}
          </DataTable>
          <Pagination page={page} totalPages={totalPages} onPage={setPage} />
        </>
      )}

      <Modal open={showLog} title="Log time" onClose={() => setShowLog(false)}>
        <div className="space-y-4">
          <div>
            <Label>Project</Label>
            <Select value={form.projectId} onChange={v => setForm(f => ({ ...f, projectId: v }))} className="w-full">
              <option value="">Select a project</option>
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </div>
          {canLogForOthers && (
            <div>
              <Label>Person</Label>
              <Select value={form.userId} onChange={v => setForm(f => ({ ...f, userId: v }))} className="w-full">
                <option value="">Me</option>
                {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Hours</Label>
              <Input value={form.hours} onChange={v => setForm(f => ({ ...f, hours: v }))} placeholder="e.g. 3.5" />
            </div>
            <div>
              <Label>Date</Label>
              <DateInput value={form.date} onChange={v => setForm(f => ({ ...f, date: v }))} />
            </div>
          </div>
          <div>
            <Label>Billable</Label>
            <Select value={form.billable} onChange={v => setForm(f => ({ ...f, billable: v }))} className="w-full">
              <option value="true">Billable</option>
              <option value="false">Non-billable</option>
            </Select>
          </div>
          <div>
            <Label>Note</Label>
            <Input value={form.note} onChange={v => setForm(f => ({ ...f, note: v }))} placeholder="What did this time go on?" />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <p className="text-xs text-muted-foreground">
            Cost and billing use the rate this person is on today; the entry keeps that rate even if it changes later.
            Admins set rates in Settings.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowLog(false)}>Cancel</Button>
            <Button disabled={saving} onClick={logTime}>{saving ? "Saving…" : "Log time"}</Button>
          </div>
        </div>
      </Modal>
      <ConfirmDialog />
    </PageShell>
  );
}
