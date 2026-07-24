"use client";

import { SectionTitle } from "@/components/ui";
import { StatusIcon } from "@/components/board-icons";
import { relativeTime, statusLabel } from "./util";
import type { ActivityItem } from "./types";

/**
 * Compact status-history feed ("{actor} moved to {status}"). Newest first.
 */
export function ActivityFeed({ activity }: { activity: ActivityItem[] }) {
  if (activity.length === 0) {
    return (
      <section className="card-surface p-5">
        <SectionTitle>Activity</SectionTitle>
        <p className="text-sm text-muted-foreground">No status changes yet.</p>
      </section>
    );
  }

  const ordered = [...activity].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  return (
    <section className="card-surface p-5">
      <SectionTitle>Activity</SectionTitle>
      <ul className="space-y-3">
        {ordered.map(a => (
          <li key={a.id} className="flex items-center gap-2 text-sm">
            <StatusIcon status={a.toStatus} />
            <span className="min-w-0 flex-1 truncate text-foreground">
              <span className="font-medium">{a.actorName}</span>
              <span className="text-muted-foreground">
                {a.fromStatus ? " moved to " : " set status to "}
              </span>
              {statusLabel(a.toStatus)}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(a.createdAt)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
