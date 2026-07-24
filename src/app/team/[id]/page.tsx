"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  LoadingState, AccessDenied, EmptyState,
  StatusBadge, TypeBadge, Avatar, SectionTitle,
} from "@/components/ui";
import { DetailShell } from "@/components/page-shell";
import { DETAIL_HINTS } from "@/lib/page-meta";

interface MemberDetail {
  id: string; name: string; email: string; role: string; team: string; initials: string;
  hoursAssigned: number; hoursAvailable: number; utilization: number;
  currentSprint: string | null;
  issues: { id: string; title: string; type: string; status: string; severity: string }[];
  stories: { id: string; title: string; status: string; externalTicketId: string; points: number }[];
  sprintAssignments: { id?: string; title: string; externalTicketId?: string; status: string; points: number; projectId?: string; projectName?: string }[];
}

export default function TeamMemberPage() {
  const params = useParams();
  const id = params.id as string;
  const [member, setMember] = useState<MemberDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/team/${id}`)
      .then(r => {
        if (r.status === 403) throw new Error("forbidden");
        if (r.status === 404) throw new Error("notfound");
        return r.json();
      })
      .then(setMember)
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <LoadingState />;
  if (error === "forbidden") return <AccessDenied />;
  if (error || !member) return <EmptyState title="Team member not found" />;

  const loadColor = member.utilization > 100 ? "text-red-600" : member.utilization >= 80 ? "text-amber-600" : "text-emerald-600";
  const loadLabel = member.utilization > 100 ? "Over-allocated" : member.utilization >= 80 ? "Near capacity" : "Has room";

  return (
    <DetailShell
      breadcrumb={[
        { label: "Team", href: "/team" },
        { label: member.name },
      ]}
      title={member.name}
      subtitle={`${member.role} · ${member.team}`}
      hint={DETAIL_HINTS.team}
      actions={<Avatar initials={member.initials} size="md" />}
    >
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="card-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Contact</div>
          <div className="mt-1 text-sm font-medium">{member.email}</div>
        </div>
        <div className="card-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Sprint capacity</div>
          <div className={`mt-1 text-sm font-semibold ${loadColor}`}>
            {member.hoursAssigned}h / {member.hoursAvailable}h ({member.utilization}%)
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">{loadLabel}{member.currentSprint ? ` · ${member.currentSprint}` : ""}</div>
        </div>
        <div className="card-surface p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Open workload</div>
          <div className="mt-1 text-sm font-medium">{member.issues.length} issues · {member.stories.length} stories</div>
          <div className="mt-1 text-[11px] text-muted-foreground"><Link href="/resourcing" className="text-accent hover:underline">View resourcing grid</Link></div>
        </div>
      </div>

      <SectionTitle>Sprint assignments</SectionTitle>
      <p className="mb-3 text-xs text-muted-foreground">Stories committed to the current sprint. Click to open.</p>
      <div className="mb-6 space-y-2">
        {member.sprintAssignments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No sprint assignments — check Resourcing for upcoming sprints.</p>
        ) : member.sprintAssignments.map((s, i) => (
          <Link key={i} href={s.id ? `/stories/${s.id}` : "#"} className="card-surface-interactive flex items-center gap-4 p-3">
            <span className="font-mono text-xs text-muted-foreground">{s.externalTicketId}</span>
            <span className="flex-1 text-sm font-medium">{s.title}</span>
            <StatusBadge status={s.status} />
            <span className="text-xs text-muted-foreground">{s.points} pts</span>
          </Link>
        ))}
      </div>

      <SectionTitle action={<Link href={`/issues?filter=mine&owner=${member.id}`} className="text-xs text-accent hover:underline">View all →</Link>}>
        Assigned issues
      </SectionTitle>
      <div className="mb-6 space-y-2">
        {member.issues.length === 0 ? (
          <p className="text-sm text-muted-foreground">No open issues assigned.</p>
        ) : member.issues.map(issue => (
          <Link key={issue.id} href={`/issues/${issue.id}`} className="card-surface-interactive flex items-center gap-3 p-3">
            <TypeBadge type={issue.type} />
            <span className="flex-1 text-sm font-medium">{issue.title}</span>
            <StatusBadge status={issue.status} />
          </Link>
        ))}
      </div>

      <SectionTitle>Open stories</SectionTitle>
      <div className="space-y-2">
        {member.stories.length === 0 ? (
          <p className="text-sm text-muted-foreground">No open stories.</p>
        ) : member.stories.map(story => (
          <Link key={story.id} href={`/stories/${story.id}`} className="card-surface-interactive flex items-center gap-3 p-3">
            <span className="font-mono text-xs text-muted-foreground">{story.externalTicketId}</span>
            <span className="flex-1 text-sm font-medium">{story.title}</span>
            <StatusBadge status={story.status} />
          </Link>
        ))}
      </div>
    </DetailShell>
  );
}
