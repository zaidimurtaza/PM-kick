"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X, CheckCircle2, Circle } from "lucide-react";
import { useUser } from "@/components/user-context";
import { teamBasePath } from "@/lib/team-utils";

interface TeamRow {
  id: string;
  name: string;
  slug: string;
  taskCount?: number;
  activeSprint?: string | null;
}

interface Progress {
  /** Team the step links resolve against — the workspace's first team. */
  team: TeamRow | null;
  hasProject: boolean;
  hasTask: boolean;
  hasIssue: boolean;
  hasSprint: boolean;
}

const EMPTY: Progress = { team: null, hasProject: false, hasTask: false, hasIssue: false, hasSprint: false };

/**
 * First-run checklist for PMs — dismissible, stored in localStorage.
 *
 * Links resolve against the workspace's actual first team (they used to be
 * hardcoded to `/teams/engineering/...`, which 404s for any org whose first
 * team isn't named "Engineering"), and each tick reflects real data rather than
 * whether the link happened to be clicked.
 */
export function OnboardingChecklist() {
  const pathname = usePathname();
  const { user } = useUser();
  const [dismissed, setDismissed] = useState(true);
  const [progress, setProgress] = useState<Progress>(EMPTY);

  const isPm = user?.role === "pm" || user?.role === "admin";

  // One effect: bail unless this is an undismissed PM/admin, then reveal the
  // banner and its real progress together once the data lands.
  useEffect(() => {
    if (!isPm) return;
    let stored: string | null = "1";
    try {
      stored = localStorage.getItem("pm-onboarding-dismissed");
    } catch { /* localStorage unavailable (private mode) — stay dismissed */ }
    if (stored) return;

    let active = true;
    const json = (url: string) => fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
    Promise.all([json("/api/teams"), json("/api/dashboard"), json("/api/issues?pageSize=1")])
      .then(([teamsRes, dash, issues]) => {
        if (!active) return;
        const teams: TeamRow[] = teamsRes?.teams ?? [];
        setProgress({
          team: teams[0] ?? null,
          hasProject: (dash?.projectCount ?? 0) > 0,
          hasTask: teams.some(t => (t.taskCount ?? 0) > 0),
          hasIssue: (issues?.total ?? 0) > 0,
          hasSprint: teams.some(t => Boolean(t.activeSprint)),
        });
        setDismissed(false);
      });
    return () => { active = false; };
  }, [isPm, pathname]);

  if (!user || dismissed || pathname === "/files" || !isPm) return null;

  const base = progress.team ? teamBasePath(progress.team.slug) : null;
  const steps = [
    { id: "project", label: "Create or open a project", href: base ? `${base}/projects` : "/portfolio", done: progress.hasProject },
    { id: "task", label: "Add a task on the team board", href: base ? `${base}/tasks` : "/dashboard", done: progress.hasTask },
    { id: "issue", label: "File an issue or blocker", href: "/issues", done: progress.hasIssue },
    { id: "sprint", label: "Review the sprint board", href: base ? `${base}/sprints` : "/sprints", done: progress.hasSprint },
  ];
  const completed = steps.filter(s => s.done).length;

  return (
    <div className="relative shrink-0 border-b border-violet-500/20 bg-gradient-to-r from-violet-500/8 via-cyan-500/5 to-violet-500/8 px-6 py-2 backdrop-blur-sm">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet-500/40 to-transparent" />
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">Get started — {completed}/{steps.length} done</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Real PM workflow: project → task → issue → sprint
            {progress.team ? ` · linked to ${progress.team.name}` : ""}. Steps tick themselves once the data exists.
          </p>
          <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
            {steps.map(step => (
              <li key={step.id}>
                <Link
                  href={step.href}
                  className="flex items-center gap-2 text-xs font-medium text-foreground hover:text-accent"
                >
                  {step.done
                    ? <CheckCircle2 size={14} className="text-emerald-600" />
                    : <Circle size={14} className="text-muted-foreground" />}
                  {step.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <button
          type="button"
          onClick={() => { setDismissed(true); try { localStorage.setItem("pm-onboarding-dismissed", "1"); } catch { /* ignore */ } }}
          className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted"
          aria-label="Dismiss"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
