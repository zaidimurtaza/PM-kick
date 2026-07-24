"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  LoadingState, EmptyState,
  StatusBadge, SectionTitle, Avatar, Button, Input,
} from "@/components/ui";
import { DetailShell } from "@/components/page-shell";
import { DETAIL_HINTS } from "@/lib/page-meta";
import { useUser } from "@/components/user-context";

interface Comment {
  id: string; authorName: string; authorInitials: string; body: string; createdAt: string;
}

import { InlineSelect, STORY_STATUS_OPTIONS } from "@/components/record-fields";
import { canEditStories, type Role } from "@/lib/permissions";
import { TaskKeyBadge, TaskTypeBadge, LabelChip, UserAvatar } from "@/components/pm-badges";
import { PriorityIcon, PRIORITY_LABELS } from "@/components/board-icons";
import { Markdown } from "@/components/markdown";
import type { Label, TaskType } from "@/lib/types";

interface StoryDetail {
  id: string; title: string; points: number; priority: number;
  status: string; ownerId: string; ownerName: string; externalTicketId: string;
  epicTitle: string; projectId: string; projectName: string;
  taskKey: string; type: TaskType; description: string; labels: Label[];
  comments: Comment[];
}

export default function StoryDetailPage() {
  const params = useParams();
  const id = params.id as string;
  const { user } = useUser();
  const [story, setStory] = useState<StoryDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [commentText, setCommentText] = useState("");
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);

  const canComment = user && user.role !== "gtm";
  const editable = user && canEditStories(user.role as Role);

  useEffect(() => {
    fetch("/api/users").then(r => r.json()).then(d => {
      if (d.users && user) setUsers(d.users.filter((u: { tenantId: string }) => u.tenantId === user.tenantId).map((u: { id: string; name: string }) => ({ id: u.id, name: u.name })));
    });
  }, [user]);

  useEffect(() => {
    fetch(`/api/stories/${id}`)
      .then(r => {
        if (r.status === 404) throw new Error("notfound");
        return r.json();
      })
      .then(setStory)
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [id]);

  function patchStory(patch: Record<string, string | number>) {
    fetch(`/api/stories/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) })
      .then(r => r.json())
      .then(data => setStory(prev => prev ? { ...prev, ...data } : prev));
  }

  function submitComment() {
    if (!commentText.trim() || !story) return;
    fetch(`/api/stories/${id}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: commentText }),
    })
      .then(r => r.json())
      .then(newComment => {
        setStory(prev => prev ? { ...prev, comments: [...prev.comments, newComment] } : prev);
        setCommentText("");
      });
  }

  if (loading) return <LoadingState />;
  if (error || !story) return <EmptyState title="Story not found" message="Open it from Projects backlog or the Sprint board." />;

  return (
    <DetailShell
      breadcrumb={[
        { label: "Projects", href: "/projects" },
        { label: story.projectName, href: `/projects/${story.projectId}` },
        { label: story.externalTicketId },
      ]}
      title={story.title}
      subtitle={`${story.taskKey || story.externalTicketId} · ${story.epicTitle}`}
      hint={DETAIL_HINTS.story}
      actions={<StatusBadge status={story.status} />}
      contentClassName="max-w-3xl"
    >
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <TaskTypeBadge type={story.type} showLabel />
        {story.taskKey && <TaskKeyBadge taskKey={story.taskKey} />}
        {story.labels?.length > 0 && (
          <span className="flex flex-wrap items-center gap-1">
            {story.labels.map(l => <LabelChip key={l.id} label={l} />)}
          </span>
        )}
      </div>

      {story.description?.trim() && (
        <div className="mb-6 card-surface p-4">
          <SectionTitle>Description</SectionTitle>
          <Markdown className="mt-1">{story.description}</Markdown>
        </div>
      )}

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <InlineSelect label="Status" value={story.status} options={STORY_STATUS_OPTIONS} onChange={v => patchStory({ status: v })} disabled={!editable} />
        <InlineSelect label="Owner" value={story.ownerId} options={users.map(u => ({ value: u.id, label: u.name }))} onChange={v => patchStory({ ownerId: v })} disabled={!editable} />
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="card-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Owner</div>
          <div className="mt-2 flex items-center gap-2">
            <UserAvatar name={story.ownerName === "Unassigned" ? null : story.ownerName} userId={story.ownerId} size="sm" />
            <span className="min-w-0 truncate text-sm font-semibold">{story.ownerName}</span>
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">Engineer responsible</div>
        </div>
        <div className="card-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Story points</div>
          <div className="mt-2 text-2xl font-semibold">{story.points}</div>
          <div className="mt-1 text-[11px] text-muted-foreground">Feeds velocity reports</div>
        </div>
        <div className="card-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Priority</div>
          <div className="mt-2 flex items-center gap-2">
            <PriorityIcon priority={story.priority} size={18} />
            <span className="text-sm font-semibold">{PRIORITY_LABELS[story.priority] ?? "No priority"}</span>
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">Higher = more urgent</div>
        </div>
        <div className="card-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Epic</div>
          <div className="mt-2 text-sm font-semibold">{story.epicTitle}</div>
        </div>
      </div>

      <div className="mt-6 card-surface p-4">
        <SectionTitle>Comments</SectionTitle>
        <p className="mb-3 text-xs text-muted-foreground">PM and engineers clarify scope, acceptance criteria, and dependencies here.</p>
        {story.comments.length === 0 ? (
          <p className="mb-3 text-sm text-muted-foreground">No comments yet.</p>
        ) : (
          <div className="mb-4 space-y-3">
            {story.comments.map(c => (
              <div key={c.id} className="flex gap-2 text-sm">
                <Avatar initials={c.authorInitials} size="sm" />
                <div>
                  <span className="font-medium">{c.authorName}</span>
                  <span className="ml-2 text-xs text-muted-foreground">{new Date(c.createdAt).toLocaleDateString()}</span>
                  <p className="mt-0.5 text-foreground">{c.body}</p>
                </div>
              </div>
            ))}
          </div>
        )}
        {canComment && (
          <div className="flex gap-2">
            <Input value={commentText} onChange={setCommentText} placeholder="Add acceptance criteria, questions, or context..." className="flex-1" />
            <Button size="sm" onClick={submitComment}>Post</Button>
          </div>
        )}
      </div>

      <div className="mt-6 card-surface p-4">
        <SectionTitle>Where to go next</SectionTitle>
        <p className="mb-3 text-xs text-muted-foreground">Jump to related views for this story.</p>
        <div className="flex flex-wrap gap-3">
          <Link href={`/projects/${story.projectId}`} className="rounded-lg border border-border px-3 py-2 text-sm font-medium transition-colors hover:bg-muted">
            Project overview →
          </Link>
          <Link href="/sprints" className="rounded-lg border border-border px-3 py-2 text-sm font-medium transition-colors hover:bg-muted">
            Sprint board →
          </Link>
          <Link href={`/issues?story=${story.id}`} className="rounded-lg border border-border px-3 py-2 text-sm font-medium transition-colors hover:bg-muted">
            Linked issues →
          </Link>
        </div>
      </div>
    </DetailShell>
  );
}
