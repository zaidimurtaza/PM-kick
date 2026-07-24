import Link from "next/link";

import { ArrowLeftRight } from "lucide-react";



/**

 * Cross-link between Portfolio and team-scoped Projects.

 */

export function PlanContextBar({ variant, teamSlug }: { variant: "portfolio" | "projects"; teamSlug?: string }) {

  const teamProjectsHref = teamSlug ? `/teams/${teamSlug}/projects` : null;



  if (variant === "portfolio") {

    return (

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-[hsl(var(--card-solid))] px-4 py-3 text-sm shadow-[var(--card-shadow)]">

        <p className="text-muted-foreground">

          <span className="font-medium text-[hsl(var(--amber))]">Portfolio</span> = health & progress on every project.

          <span className="mx-1.5 text-border">·</span>

          Manage projects under <span className="font-medium text-foreground">Teams → [team] → Projects</span>.

        </p>

        {teamProjectsHref && (

          <Link href={teamProjectsHref} className="inline-flex shrink-0 items-center gap-1.5 font-medium text-[hsl(var(--amber))] hover:opacity-80">

            Team projects <ArrowLeftRight size={14} />

          </Link>

        )}

      </div>

    );

  }



  return (

    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-[hsl(var(--card-solid))] px-4 py-3 text-sm shadow-[var(--card-shadow)]">

      <p className="text-muted-foreground">

        <span className="font-medium text-foreground">Projects</span> = this team&apos;s initiatives.

        <span className="mx-1.5 text-border">·</span>

        For green/amber/red health across all teams, open <span className="font-medium text-[hsl(var(--amber))]">Portfolio</span>.

      </p>

      <Link href="/portfolio" className="inline-flex shrink-0 items-center gap-1.5 font-medium text-[hsl(var(--amber))] hover:opacity-80">

        See Portfolio <ArrowLeftRight size={14} />

      </Link>

    </div>

  );

}

