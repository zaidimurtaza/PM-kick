"use client";

import { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Select, Button, StatusBadge, TypeBadge, Avatar, LoadingState,
  AccessDenied, EmptyState, Pagination, Input,
} from "@/components/ui";
import { CreateDialog, DialogTitleInput, PropertyPill, PropertyInput } from "@/components/create-dialog";
import { PageShell, FilterField } from "@/components/page-shell";
import { PAGE_META } from "@/lib/page-meta";
import { formatIssueKey } from "@/lib/formatters";
import { useUser } from "@/components/user-context";
import { cn } from "@/lib/utils";
import { ChevronRight, Tag, SignalHigh, UserCircle2, Layers, Boxes, Bug, Inbox, Frown, Ban } from "lucide-react";

// Issues carry their own type vocabulary (distinct from task types), so the
// colourful glyph is mapped locally rather than reusing TaskTypeIcon.
const ISSUE_TYPE_META: Record<string, { icon: typeof Bug; text: string; bg: string; label: string }> = {
  bug: { icon: Bug, text: "text-red-600 dark:text-red-400", bg: "bg-red-50 dark:bg-red-950/40", label: "Bug" },
  request: { icon: Inbox, text: "text-blue-600 dark:text-blue-400", bg: "bg-blue-50 dark:bg-blue-950/40", label: "Request" },
  complaint: { icon: Frown, text: "text-violet-600 dark:text-violet-400", bg: "bg-violet-50 dark:bg-violet-950/40", label: "Complaint" },
  blocker: { icon: Ban, text: "text-amber-600 dark:text-amber-400", bg: "bg-amber-50 dark:bg-amber-950/40", label: "Blocker" },
};

function IssueTypeIcon({ type, size = 14, className }: { type: string; size?: number; className?: string }) {
  const meta = ISSUE_TYPE_META[type] ?? ISSUE_TYPE_META.bug;
  const Icon = meta.icon;
  return (
    <span title={meta.label} className={cn("inline-flex h-5 w-5 shrink-0 items-center justify-center rounded", meta.bg, className)}>
      <Icon size={size} className={meta.text} />
    </span>
  );
}

interface IssueRow {
  id: string; type: string; title: string; severity: string; status: string;
  reporterName: string; ownerName: string; ownerInitials: string;
  linkedProjectName: string | null; createdAt: string;
}
interface Comment {
  id: string; authorName: string; authorInitials: string; body: string; createdAt: string;
}

const TYPE_HELP: Record<string, string> = {
  bug: "Engineering defect — shows severity & repro steps",
  request: "Internal or feature request — shows category",
  complaint: "Customer issue — shows customer name",
  blocker: "Blocks delivery — links to project/story",
};

function IssuesPageInner() {
  const { user, loading: userLoading } = useUser();
  const searchParams = useSearchParams();
  const filterMine = searchParams.get("filter") === "mine";
  const viewSeverity = searchParams.get("view") === "severity";
  const storyFilter = searchParams.get("story") || "";
  const ownerFilter = searchParams.get("owner") || "";

  const [issues, setIssues] = useState<IssueRow[]>([]);
  // Which request the rows on screen belong to. Comparing it to the request the
  // current filters describe derives `loading` during render, so switching a
  // filter shows the loading state immediately without a setState in the effect.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [typeFilter, setTypeFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [comments, setComments] = useState<Record<string, Comment[]>>({});
  const [commentText, setCommentText] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const pageSize = 50;

  const params = new URLSearchParams();
  if (typeFilter) params.set("type", typeFilter);
  if (severityFilter) params.set("severity", severityFilter);
  if (statusFilter) params.set("status", statusFilter);
  if (storyFilter) params.set("linkedStoryId", storyFilter);
  const ownerId = ownerFilter || (filterMine && user ? user.id : "");
  if (ownerId) params.set("ownerId", ownerId);
  params.set("page", String(page));
  params.set("pageSize", String(pageSize));
  const queryString = params.toString();
  // `null` until the user is known — nothing is fetched before that.
  const fetchKey = userLoading ? null : `${queryString}#${refreshKey}`;
  const loading = fetchKey === null || loadedKey !== fetchKey;

  useEffect(() => {
    if (fetchKey === null) return;
    const controller = new AbortController();
    fetch(`/api/issues?${queryString}`, { signal: controller.signal })
      .then(r => { if (r.status === 403) { setForbidden(true); throw new Error("forbidden"); } return r.json(); })
      .then(data => { if (data.rows) { setIssues(data.rows); setTotal(data.total); } })
      .catch(() => {})
      .finally(() => { if (!controller.signal.aborted) setLoadedKey(fetchKey); });
    return () => controller.abort();
  }, [fetchKey, queryString]);

  function toggleExpand(id: string, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (expanded === id) { setExpanded(null); return; }
    setExpanded(id);
    if (!comments[id]) {
      fetch(`/api/issues/${id}/comments`)
        .then(r => r.json())
        .then(data => { if (data.comments) setComments(prev => ({ ...prev, [id]: data.comments })); });
    }
  }

  function submitComment(issueId: string) {
    if (!commentText.trim()) return;
    fetch(`/api/issues/${issueId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: commentText }),
    })
      .then(r => r.json())
      .then(newComment => {
        setComments(prev => ({ ...prev, [issueId]: [...(prev[issueId] || []), newComment] }));
        setCommentText("");
      });
  }

  if (userLoading || loading) return <LoadingState />;
  if (forbidden) return <AccessDenied />;

  const meta = PAGE_META.issues;
  const openCount = issues.filter(i => i.status === "open").length;
  const criticalCount = issues.filter(i => i.severity === "critical").length;
  const totalPages = Math.ceil(total / pageSize);
  const severityColors: Record<string, string> = {
    low: "text-muted-foreground", medium: "text-blue-600", high: "text-amber-600", critical: "text-red-600 font-semibold",
  };

  const viewLabel = storyFilter
    ? "Linked to story"
    : ownerFilter
      ? "Assigned to member"
      : filterMine
        ? "My issues"
        : viewSeverity
          ? "By severity"
          : "All issues";

  const groupedBySeverity = viewSeverity
    ? ["critical", "high", "medium", "low"].map(sev => ({ severity: sev, items: issues.filter(i => i.severity === sev) })).filter(g => g.items.length > 0)
    : null;

  return (
    <PageShell
      meta={{ ...meta, subtitle: `${viewLabel} · ${total} total` }}
      actions={<Button onClick={() => setShowNew(true)}>+ New issue</Button>}
      kpis={[
        { label: "Total", value: total, hint: "Matching filters" },
        { label: "Open", value: openCount, color: "text-blue-600", hint: "On this page" },
        { label: "Critical", value: criticalCount, color: "text-red-600", hint: "On this page" },
        { label: "View", value: viewLabel, hint: "Current sidebar filter" },
      ]}
      filterBar={
        <div className="flex flex-wrap items-center gap-4 border-b border-border bg-card/60 px-6 py-3">
          {(storyFilter || ownerFilter) && (
            <div className="w-full rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-xs text-foreground">
              Filtered view{storyFilter ? " · linked to story" : ""}{ownerFilter ? " · assigned to team member" : ""}.
              <Link href="/issues" className="ml-2 font-medium text-accent hover:underline">Clear filters</Link>
            </div>
          )}
          <FilterField label="Type">
            <Select value={typeFilter} onChange={v => { setTypeFilter(v); setPage(1); }}>
              <option value="">All types</option>
              <option value="bug">Bug</option>
              <option value="request">Request</option>
              <option value="complaint">Complaint</option>
              <option value="blocker">Blocker</option>
            </Select>
          </FilterField>
          <FilterField label="Severity">
            <Select value={severityFilter} onChange={v => { setSeverityFilter(v); setPage(1); }}>
              <option value="">All levels</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </Select>
          </FilterField>
          <FilterField label="Status">
            <Select value={statusFilter} onChange={v => { setStatusFilter(v); setPage(1); }}>
              <option value="">All status</option>
              <option value="open">Open</option>
              <option value="in_progress">In progress</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
            </Select>
          </FilterField>
          {typeFilter && (
            <p className="text-xs text-muted-foreground">{TYPE_HELP[typeFilter]}</p>
          )}
        </div>
      }
    >
      {issues.length === 0 ? (
        <EmptyState title="No issues found" message="Adjust filters above or create a new issue with the button top-right." action={<Button onClick={() => setShowNew(true)}>Create first issue</Button>} />
      ) : viewSeverity && groupedBySeverity ? (
        <div className="space-y-6">
          {groupedBySeverity.map(group => (
            <div key={group.severity}>
              <h3 className={`mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide ${severityColors[group.severity]}`}>
                {group.severity} severity
                <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{group.items.length}</span>
              </h3>
              <div className="space-y-2">
                {group.items.map(issue => (
                  <IssueCard key={issue.id} issue={issue} severityColors={severityColors} />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="mb-3 hidden grid-cols-[auto_auto_auto_1fr_auto_auto_auto] gap-3 px-4 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground md:grid">
            <span>Key</span><span>Type</span><span>Severity</span><span>Title</span><span>Project</span><span>Owner</span><span>Status</span>
          </div>
          <div className="space-y-2">
            {issues.map(issue => (
              <div key={issue.id} className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="flex items-center gap-2 px-3 py-2.5 md:gap-3 md:px-4">
                  <Link href={`/issues/${issue.id}`} className="flex min-w-0 flex-1 items-center gap-2 md:gap-3">
                    <span className="hidden w-14 shrink-0 font-mono text-[11px] text-muted-foreground md:inline">{formatIssueKey(issue.id, issue.type)}</span>
                    <IssueTypeIcon type={issue.type} />
                    <span className="hidden sm:inline"><TypeBadge type={issue.type} /></span>
                    <span className={`hidden w-16 shrink-0 text-xs uppercase md:inline ${severityColors[issue.severity]}`}>{issue.severity}</span>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground hover:text-accent">{issue.title}</span>
                    {issue.linkedProjectName && <span className="hidden shrink-0 text-xs text-muted-foreground lg:block">{issue.linkedProjectName}</span>}
                    <Avatar initials={issue.ownerInitials} />
                    <StatusBadge status={issue.status} />
                    <ChevronRight size={16} className="shrink-0 text-muted-foreground" />
                  </Link>
                  <button onClick={e => toggleExpand(issue.id, e)} className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-muted" title="Quick comments">
                    <svg width="14" height="14" viewBox="0 0 12 12" className={`transition-transform ${expanded === issue.id ? "rotate-180" : ""}`}><path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round"/></svg>
                  </button>
                </div>
                {expanded === issue.id && (
                  <div className="border-t border-border bg-muted/20 px-4 py-3">
                    <p className="mb-2 text-xs text-muted-foreground">Reporter: {issue.reporterName} · {new Date(issue.createdAt).toLocaleDateString()}</p>
                    {(comments[issue.id] || []).map(c => (
                      <div key={c.id} className="mb-2 flex gap-2 text-sm">
                        <Avatar initials={c.authorInitials} size="sm" />
                        <div><span className="font-medium">{c.authorName}</span>: {c.body}</div>
                      </div>
                    ))}
                    <div className="flex gap-2 pt-2">
                      <Input value={commentText} onChange={setCommentText} placeholder="Quick comment..." className="flex-1" />
                      <Button size="sm" onClick={() => submitComment(issue.id)}>Post</Button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      <Pagination page={page} totalPages={totalPages} onPage={setPage} />
      {showNew && (
        <NewIssueModal
          onClose={() => setShowNew(false)}
          onCreated={keepOpen => { if (!keepOpen) setShowNew(false); setPage(1); setRefreshKey(k => k + 1); }}
        />
      )}
    </PageShell>
  );
}

function IssueCard({ issue, severityColors }: { issue: IssueRow; severityColors: Record<string, string> }) {
  return (
    <Link href={`/issues/${issue.id}`} className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 hover:border-accent/40">
      <span className="font-mono text-[11px] text-muted-foreground">{formatIssueKey(issue.id, issue.type)}</span>
      <IssueTypeIcon type={issue.type} />
      <TypeBadge type={issue.type} />
      <span className="flex-1 text-sm font-medium">{issue.title}</span>
      <span className={`text-xs uppercase ${severityColors[issue.severity]}`}>{issue.severity}</span>
      <StatusBadge status={issue.status} />
      <ChevronRight size={16} className="text-muted-foreground" />
    </Link>
  );
}

export default function IssuesPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <IssuesPageInner />
    </Suspense>
  );
}

function NewIssueModal({ onClose, onCreated }: { onClose: () => void; onCreated: (keepOpen: boolean) => void }) {
  const { user } = useUser();
  const isGtm = user?.role === "gtm";
  const [type, setType] = useState(isGtm ? "request" : "bug");
  const [title, setTitle] = useState("");
  const [severity, setSeverity] = useState("medium");
  const [stepsToReproduce, setSteps] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [category, setCategory] = useState("");
  const [linkedProjectId, setLinkedProjectId] = useState("");
  const [linkedStoryId, setLinkedStoryId] = useState("");
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [stories, setStories] = useState<{ id: string; title: string; externalTicketId: string }[]>([]);
  const [error, setError] = useState("");
  const [createMore, setCreateMore] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetch("/api/projects?page=1&pageSize=50&sort=name")
      .then(r => r.json())
      .then(data => { if (data.rows) setProjects(data.rows.map((p: { id: string; name: string }) => ({ id: p.id, name: p.name }))); });
  }, []);

  // Clearing the story list/selection lives in the project picker's onChange —
  // the only thing that can change `linkedProjectId` — not in this effect.
  useEffect(() => {
    if (!linkedProjectId) return;
    fetch(`/api/stories?projectId=${linkedProjectId}&page=1&pageSize=50`)
      .then(r => r.json())
      .then(data => {
        if (data.rows) setStories(data.rows.map((s: { id: string; title: string; externalTicketId: string }) => ({ id: s.id, title: s.title, externalTicketId: s.externalTicketId })));
      });
  }, [linkedProjectId]);

  function submit() {
    if (!title.trim()) { setError("Title is required"); return; }
    const body: Record<string, string> = { type, title, severity };
    if (type === "bug") body.stepsToReproduce = stepsToReproduce;
    if (type === "complaint") body.customerName = customerName;
    if (type === "request") body.category = category;
    if (type === "blocker") {
      if (linkedProjectId) body.linkedProjectId = linkedProjectId;
      if (linkedStoryId) body.linkedStoryId = linkedStoryId;
    }
    setSubmitting(true);
    setError("");
    fetch("/api/issues", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(r => { if (!r.ok) return r.json().then(e => { throw new Error(e.error || "Failed"); }); return r.json(); })
      .then(() => {
        // "Create more" keeps the dialog and its properties, clearing only the content.
        if (createMore) { setTitle(""); setSteps(""); }
        onCreated(createMore);
      })
      .catch(e => setError(e.message))
      .finally(() => setSubmitting(false));
  }

  const typeOptions = isGtm
    ? [{ value: "request", label: "Request" }, { value: "complaint", label: "Complaint" }]
    : [
        { value: "bug", label: "Bug" },
        { value: "request", label: "Request" },
        { value: "complaint", label: "Complaint" },
        { value: "blocker", label: "Blocker" },
      ];

  return (
    <CreateDialog
      open
      onClose={onClose}
      context={{ label: "Issues", initials: "IS" }}
      entity="New issue"
      error={error}
      createMore={createMore}
      onCreateMoreChange={setCreateMore}
      submitLabel="Create issue"
      onSubmit={submit}
      submitting={submitting}
      canSubmit={!!title.trim()}
      footerLeft={
        <span className="text-[11px] text-muted-foreground">
          {isGtm ? "GTM can file complaints and requests only." : "Type controls which properties apply."}
        </span>
      }
      properties={
        <>
          <PropertyPill value={type} onChange={setType} options={typeOptions} placeholder="Type" icon={<Tag size={13} />} />
          {type === "bug" && (
            <PropertyPill
              value={severity}
              onChange={setSeverity}
              options={[
                { value: "low", label: "Low" },
                { value: "medium", label: "Medium" },
                { value: "high", label: "High" },
                { value: "critical", label: "Critical" },
              ]}
              placeholder="Severity"
              icon={<SignalHigh size={13} />}
            />
          )}
          {type === "complaint" && (
            <PropertyInput value={customerName} onChange={setCustomerName} placeholder="Customer" icon={<UserCircle2 size={13} />} width="w-40" />
          )}
          {type === "request" && (
            <PropertyPill
              value={category}
              onChange={setCategory}
              options={[
                { value: "", label: "No category" },
                { value: "Enhancement", label: "Enhancement" },
                { value: "Integration", label: "Integration" },
                { value: "Report", label: "Report" },
                { value: "Automation", label: "Automation" },
              ]}
              placeholder="Category"
              icon={<Layers size={13} />}
            />
          )}
          {type === "blocker" && (
            <>
              <PropertyPill
                value={linkedProjectId}
                onChange={v => { setLinkedProjectId(v); setLinkedStoryId(""); setStories([]); }}
                options={[{ value: "", label: "No project" }, ...projects.map(p => ({ value: p.id, label: p.name }))]}
                placeholder="Blocked project"
                icon={<Boxes size={13} />}
              />
              {linkedProjectId && (
                <PropertyPill
                  value={linkedStoryId}
                  onChange={setLinkedStoryId}
                  options={[
                    { value: "", label: "No specific story" },
                    ...stories.map(s => ({ value: s.id, label: `${s.externalTicketId} — ${s.title}` })),
                  ]}
                  placeholder="Blocked story"
                  icon={<Layers size={13} />}
                />
              )}
            </>
          )}
        </>
      }
    >
      <DialogTitleInput value={title} onChange={setTitle} placeholder="Issue title" onSubmit={submit} />
      {type === "bug" && (
        <textarea
          value={stepsToReproduce}
          onChange={e => setSteps(e.target.value)}
          placeholder="Steps to reproduce…"
          rows={4}
          className="w-full resize-none bg-transparent py-1 text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
        />
      )}
    </CreateDialog>
  );
}
