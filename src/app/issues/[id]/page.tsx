"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  LoadingState, AccessDenied, EmptyState,
  TypeBadge, Avatar, Button, Input, SectionTitle,
} from "@/components/ui";
import { DetailShell } from "@/components/page-shell";
import { DETAIL_HINTS } from "@/lib/page-meta";
import { formatIssueKey } from "@/lib/formatters";
import { InlineSelect, ISSUE_STATUS_OPTIONS, ISSUE_SEVERITY_OPTIONS } from "@/components/record-fields";
import { useUser } from "@/components/user-context";
import { canEditIssues, type Role } from "@/lib/permissions";
import { TaskRefChip } from "@/components/task-ref-chip";
import { cn } from "@/lib/utils";
import { Bug, Inbox, Frown, Ban } from "lucide-react";

// Issue types are their own vocabulary (not task types); map to colourful
// lucide glyphs locally so the header reads at a glance.
const ISSUE_TYPE_META: Record<string, { icon: typeof Bug; text: string; bg: string; label: string }> = {
  bug: { icon: Bug, text: "text-red-600 dark:text-red-400", bg: "bg-red-50 dark:bg-red-950/40", label: "Bug" },
  request: { icon: Inbox, text: "text-blue-600 dark:text-blue-400", bg: "bg-blue-50 dark:bg-blue-950/40", label: "Request" },
  complaint: { icon: Frown, text: "text-violet-600 dark:text-violet-400", bg: "bg-violet-50 dark:bg-violet-950/40", label: "Complaint" },
  blocker: { icon: Ban, text: "text-amber-600 dark:text-amber-400", bg: "bg-amber-50 dark:bg-amber-950/40", label: "Blocker" },
};

function IssueTypeIcon({ type, size = 16 }: { type: string; size?: number }) {
  const meta = ISSUE_TYPE_META[type] ?? ISSUE_TYPE_META.bug;
  const Icon = meta.icon;
  return (
    <span title={meta.label} className={cn("inline-flex h-6 w-6 shrink-0 items-center justify-center rounded", meta.bg)}>
      <Icon size={size} className={meta.text} />
    </span>
  );
}

interface Comment {
  id: string; authorName: string; authorInitials: string; body: string; createdAt: string;
}

interface IssueDetail {
  id: string; type: string; title: string; severity: string; status: string;
  ownerId: string; reporterName: string; ownerName: string; createdAt: string;
  linkedProjectId: string | null; linkedStoryId: string | null;
  stepsToReproduce?: string; customerName?: string; category?: string;
  comments: Comment[];
}

interface UserOption { id: string; name: string; }

export default function IssueDetailPage() {
  const params = useParams();
  const id = params.id as string;
  const { user } = useUser();
  const [issue, setIssue] = useState<IssueDetail | null>(null);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [commentText, setCommentText] = useState("");
  const editable = user && canEditIssues(user.role as Role);

  useEffect(() => {
    fetch(`/api/issues/${id}`)
      .then(r => {
        if (r.status === 403) throw new Error("forbidden");
        if (r.status === 404) throw new Error("notfound");
        return r.json();
      })
      .then(setIssue)
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    if (!user) return;
    fetch("/api/users")
      .then(r => r.json())
      .then(data => {
        if (data.users) {
          setUsers(data.users
            .filter((u: UserOption & { tenantId: string }) => u.tenantId === user.tenantId)
            .map((u: UserOption) => ({ id: u.id, name: u.name })));
        }
      });
  }, [user]);

  function patchIssue(patch: Record<string, string>) {
    fetch(`/api/issues/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    })
      .then(r => r.json())
      .then(data => setIssue(prev => prev ? { ...prev, ...data, ownerName: data.ownerName || prev.ownerName } : prev));
  }

  function submitComment() {
    if (!commentText.trim() || !issue) return;
    fetch(`/api/issues/${id}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: commentText }),
    })
      .then(r => r.json())
      .then(newComment => {
        setIssue(prev => prev ? { ...prev, comments: [...prev.comments, newComment] } : prev);
        setCommentText("");
      });
  }

  if (loading) return <LoadingState />;
  if (error === "forbidden") return <AccessDenied />;
  if (error || !issue) return <EmptyState title="Issue not found" message="Check the issue ID or switch to a role with access." />;

  const assigneeOptions = users.map(u => ({ value: u.id, label: u.name }));

  return (
    <DetailShell
      breadcrumb={[
        { label: "Issues", href: "/issues" },
        { label: formatIssueKey(issue.id, issue.type) },
      ]}
      title={issue.title}
      subtitle={`${formatIssueKey(issue.id, issue.type)} · Reported by ${issue.reporterName} · ${new Date(issue.createdAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`}
      hint={DETAIL_HINTS.issue}
      actions={<span className="flex items-center gap-2"><IssueTypeIcon type={issue.type} /><TypeBadge type={issue.type} /></span>}
      contentClassName="max-w-4xl"
    >
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <InlineSelect
          label="Status"
          value={issue.status}
          options={ISSUE_STATUS_OPTIONS}
          onChange={v => patchIssue({ status: v })}
          disabled={!editable}
        />
        <InlineSelect
          label="Severity"
          value={issue.severity}
          options={ISSUE_SEVERITY_OPTIONS}
          onChange={v => patchIssue({ severity: v })}
          disabled={!editable || issue.type !== "bug"}
        />
        <InlineSelect
          label="Owner"
          value={issue.ownerId}
          options={assigneeOptions}
          onChange={v => patchIssue({ ownerId: v })}
          disabled={!editable}
        />
      </div>

      <div className="mb-6 grid grid-cols-2 gap-4">
        <div className="card-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Linked project</div>
          <div className="mt-1 text-sm font-semibold">
            {issue.linkedProjectId ? (
              <Link href={`/projects/${issue.linkedProjectId}`} className="text-accent hover:underline">Open project →</Link>
            ) : <span className="text-muted-foreground">Not linked</span>}
          </div>
        </div>
        <div className="card-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Linked task</div>
          <div className="mt-1.5 text-sm font-semibold">
            {issue.linkedStoryId ? (
              <TaskRefChip taskId={issue.linkedStoryId} />
            ) : <span className="text-muted-foreground">Not linked</span>}
          </div>
        </div>
      </div>

      {(issue.stepsToReproduce || issue.customerName || issue.category) && (
        <div className="card-surface mb-6 p-4">
          <SectionTitle>Type-specific details</SectionTitle>
          {issue.stepsToReproduce && (
            <div className="mb-3">
              <div className="text-xs font-medium text-muted-foreground">Steps to reproduce</div>
              <pre className="mt-1 whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm">{issue.stepsToReproduce}</pre>
            </div>
          )}
          {issue.customerName && <div className="text-sm"><span className="text-muted-foreground">Customer:</span> {issue.customerName}</div>}
          {issue.category && <div className="text-sm"><span className="text-muted-foreground">Category:</span> {issue.category}</div>}
        </div>
      )}

      <SectionTitle>Comments ({issue.comments.length})</SectionTitle>
      <p className="mb-3 text-xs text-muted-foreground">Thread visible to everyone with access to this issue type.</p>
      <div className="card-surface p-4">
        <div className="space-y-4">
          {issue.comments.map(c => (
            <div key={c.id} className="flex gap-3">
              <Avatar initials={c.authorInitials} />
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{c.authorName}</span>
                  <span className="text-xs text-muted-foreground">{new Date(c.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
                </div>
                <p className="mt-0.5 text-sm text-foreground/80">{c.body}</p>
              </div>
            </div>
          ))}
          {issue.comments.length === 0 && <p className="text-sm text-muted-foreground">No comments yet — add context for the team below.</p>}
        </div>
        <div className="mt-4 flex gap-2 border-t border-border pt-4">
          <Input value={commentText} onChange={setCommentText} placeholder="Add a comment for the team..." className="flex-1" />
          <Button onClick={submitComment}>Comment</Button>
        </div>
      </div>
    </DetailShell>
  );
}
