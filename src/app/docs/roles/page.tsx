import { Fragment } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import {
  Shield, Crown, Compass, Hammer, Eye, ArrowRight, Check, Minus, Building2, Users,
} from "lucide-react";
import { CopyForAgent } from "./copy-button";

export const metadata: Metadata = {
  title: "Roles & Permissions — Pulse",
  description: "How access works in Pulse: organization roles, team roles, and exactly what each role can do.",
};

/** Effective roles, in descending authority. */
const ROLES = [
  {
    key: "admin", name: "Org Admin", icon: Crown,
    accent: "text-amber-600 dark:text-amber-400", chip: "bg-amber-500/12 text-amber-700 dark:text-amber-300",
    who: "Owns the workspace.",
    summary: "Full control everywhere — every team, plus billing, people, and settings.",
    can: ["Everything a Team Lead can, on every team", "Invite people & change anyone's role", "Manage the workspace, labels & integrations", "See financials across all teams"],
  },
  {
    key: "pm", name: "Team Lead", icon: Compass,
    accent: "text-violet-600 dark:text-violet-400", chip: "bg-violet-500/12 text-violet-700 dark:text-violet-300",
    who: "Runs a team.",
    summary: "Plans and manages the work on the teams they lead.",
    can: ["Create & edit Projects, Epics, Sprints", "Plan the backlog & run sprints", "Approve epic budgets, see financials", "Manage their team's roster", "Everything a Contributor can"],
  },
  {
    key: "engineer", name: "Contributor", icon: Hammer,
    accent: "text-cyan-600 dark:text-cyan-400", chip: "bg-cyan-500/12 text-cyan-700 dark:text-cyan-300",
    who: "Does the work.",
    summary: "Creates, edits and moves any task on their team — but doesn't shape the structure.",
    can: ["Create, edit & move ANY task in their team", "Comment, @mention, watch, log time", "Upload files, manage checklists & labels", "Reassign tasks within the team"],
    cant: ["Create Projects, Epics or Sprints", "Reorder the backlog or approve budgets"],
  },
  {
    key: "viewer", name: "Viewer / Member", icon: Eye,
    accent: "text-slate-500 dark:text-slate-400", chip: "bg-slate-500/12 text-slate-600 dark:text-slate-300",
    who: "Looks, doesn't touch.",
    summary: "Read-only access to browse the whole workspace.",
    can: ["Browse boards, sprints, files & reports", "Comment and follow (watch) tasks", "See dashboards & portfolio"],
    cant: ["Create or edit any work item", "See financials or settings"],
  },
] as const;

type Cell = "yes" | "no" | "own" | "read";

/** Capability matrix rows: [capability, admin, lead, contributor, viewer]. */
const MATRIX: { group: string; rows: [string, Cell, Cell, Cell, Cell][] }[] = [
  {
    group: "Browsing",
    rows: [
      ["View boards, sprints, files, reports", "yes", "yes", "yes", "read"],
      ["Dashboards & portfolio", "yes", "yes", "yes", "read"],
      ["Comment, @mention & watch tasks", "yes", "yes", "yes", "yes"],
    ],
  },
  {
    group: "Doing the work",
    rows: [
      ["Create, edit & move any task in the team", "yes", "yes", "yes", "no"],
      ["Reassign tasks within the team", "yes", "yes", "yes", "no"],
      ["Log time", "yes", "yes", "yes", "no"],
      ["Upload files, checklists & labels", "yes", "yes", "yes", "no"],
    ],
  },
  {
    group: "Planning & structure",
    rows: [
      ["Create & edit Projects", "yes", "yes", "no", "no"],
      ["Create & edit Epics", "yes", "yes", "no", "no"],
      ["Create, start & complete Sprints", "yes", "yes", "no", "no"],
      ["Reorder the backlog", "yes", "yes", "no", "no"],
      ["Approve epic budgets", "yes", "yes", "no", "no"],
      ["Delete work items", "yes", "yes", "own", "no"],
    ],
  },
  {
    group: "Administration",
    rows: [
      ["Financials (budgets, rates)", "yes", "yes", "no", "no"],
      ["Manage a team's roster", "yes", "team", "no", "no"] as unknown as [string, Cell, Cell, Cell, Cell],
      ["Invite people & change roles", "yes", "no", "no", "no"],
      ["Workspace settings & labels", "yes", "no", "no", "no"],
    ],
  },
];

function CellMark({ v }: { v: Cell | "team" }) {
  if (v === "yes") return <Check size={16} className="mx-auto text-emerald-500" aria-label="Yes" />;
  if (v === "no") return <Minus size={16} className="mx-auto text-muted-foreground/40" aria-label="No" />;
  const label = v === "own" ? "Own only" : v === "read" ? "Read" : "Own team";
  return <span className="mx-auto block text-center text-[11px] font-medium text-amber-600 dark:text-amber-400">{label}</span>;
}

/** Renders the whole doc as plain markdown for the "Copy for agent" button. */
function buildMarkdown(): string {
  const cell = (v: Cell | "team") =>
    v === "yes" ? "Yes" : v === "no" ? "No" : v === "own" ? "Own only" : v === "read" ? "Read" : "Own team";
  const L: string[] = [];
  L.push("# Pulse — Roles & Permissions", "");
  L.push("Access is built from two parts that combine into an effective role:", "");
  L.push("- **Organization role**: Org Admin (runs the workspace) or Member.");
  L.push("- **Team role** (set per team): Lead, Contributor, or Viewer.", "");
  L.push("Effective role = ");
  L.push("- Org Admin → **Admin** (everything, every team)");
  L.push("- Member + Lead → **Team Lead** (plans & manages that team)");
  L.push("- Member + Contributor → **Contributor** (does the work)");
  L.push("- Member + Viewer / no team → **Viewer** (read-only browse)", "");
  L.push("## The roles", "");
  for (const r of ROLES) {
    L.push(`### ${r.name} — ${r.who}`);
    L.push(r.summary);
    for (const c of r.can) L.push(`- Can: ${c}`);
    if ("cant" in r && r.cant) for (const c of r.cant) L.push(`- Cannot: ${c}`);
    L.push("");
  }
  L.push("## Capability matrix", "");
  L.push("| Capability | Admin | Lead | Contributor | Viewer |");
  L.push("| --- | --- | --- | --- | --- |");
  for (const section of MATRIX) {
    L.push(`| **${section.group}** | | | | |`);
    for (const [label, a, l, c, v] of section.rows) {
      L.push(`| ${label} | ${cell(a)} | ${cell(l)} | ${cell(c)} | ${cell(v)} |`);
    }
  }
  L.push("", 'Legend: "Own only" = only items you created / are assigned; "Read" = view only; "Own team" = the teams you lead.', "");
  L.push("## Why can't a Contributor add a project?", "");
  L.push("Projects, epics and sprints define the *structure* of the work — a planning job reserved for Team Leads and Admins. Contributors work *inside* that structure (creating and moving tasks). To let someone create projects, make them a Lead on that team.", "");
  L.push("## Changing access", "");
  L.push("An Org Admin (or a team's Lead) opens People → Manage next to a person to change their org role, add them to a team, or set their team role (Lead / Contributor / Viewer).");
  return L.join("\n");
}

export default function RolesDocPage() {
  return (
    // The app shell locks body scrolling, so this standalone page owns its own
    // scroll (h-screen + overflow-y-auto) instead of min-h-screen.
    <div className="h-screen overflow-y-auto bg-background text-foreground">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-border/70 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-5 py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-[hsl(var(--amber))] text-[10px] font-bold text-[hsl(var(--amber-foreground))]">P</div>
            <span className="text-sm font-semibold tracking-tight">Pulse</span>
            <span className="text-sm text-muted-foreground">· Docs</span>
          </div>
          <div className="flex items-center gap-3">
            <CopyForAgent text={buildMarkdown()} />
            <Link href="/login" className="hidden text-sm font-medium text-accent hover:underline sm:inline">Open the app →</Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-12">
        {/* Hero */}
        <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
          <Shield size={14} className="text-[hsl(var(--amber))]" /> Roles &amp; Permissions
        </div>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Who can do what</h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground">
          Access in Pulse is built from two simple parts. Everyone can <span className="font-medium text-foreground">browse</span> the
          workspace; what you can <span className="font-medium text-foreground">change</span> depends on your role on each team.
        </p>

        {/* How access works */}
        <section className="mt-10 grid gap-4 sm:grid-cols-2">
          <div className="card-surface p-5">
            <div className="flex items-center gap-2"><Building2 size={16} className="text-[hsl(var(--amber))]" /><h2 className="text-sm font-semibold">1 · Organization role</h2></div>
            <p className="mt-2 text-sm text-muted-foreground">Your standing in the whole workspace.</p>
            <ul className="mt-3 space-y-1.5 text-sm">
              <li><span className="font-medium">Org Admin</span> — runs the workspace: people, settings, every team.</li>
              <li><span className="font-medium">Member</span> — a normal teammate; what they can do comes from their team roles.</li>
            </ul>
          </div>
          <div className="card-surface p-5">
            <div className="flex items-center gap-2"><Users size={16} className="text-[hsl(var(--amber))]" /><h2 className="text-sm font-semibold">2 · Team role</h2></div>
            <p className="mt-2 text-sm text-muted-foreground">Set per team — you can be a Lead on one and a Viewer on another.</p>
            <ul className="mt-3 space-y-1.5 text-sm">
              <li><span className="font-medium">Lead</span> — plans & manages the team.</li>
              <li><span className="font-medium">Contributor</span> — does the work.</li>
              <li><span className="font-medium">Viewer</span> — read-only.</li>
            </ul>
          </div>
        </section>

        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card/50 px-4 py-3 text-sm">
          <span className="text-muted-foreground">The two combine into your effective role:</span>
          <span className="font-medium">Org Admin → Admin</span><ArrowRight size={13} className="text-muted-foreground/50" />
          <span className="font-medium">Member + Lead → Team Lead</span><ArrowRight size={13} className="text-muted-foreground/50" />
          <span className="font-medium">Member + Contributor → Contributor</span><ArrowRight size={13} className="text-muted-foreground/50" />
          <span className="font-medium">Member + Viewer / no team → Viewer</span>
        </div>

        {/* Role cards */}
        <section className="mt-12">
          <h2 className="text-lg font-semibold">The four roles</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {ROLES.map(r => (
              <div key={r.key} className="card-surface flex flex-col p-5">
                <div className="flex items-center gap-2.5">
                  <span className={`flex h-9 w-9 items-center justify-center rounded-lg ${r.chip}`}><r.icon size={18} className={r.accent} /></span>
                  <div>
                    <h3 className="text-sm font-semibold leading-tight">{r.name}</h3>
                    <p className="text-xs text-muted-foreground">{r.who}</p>
                  </div>
                </div>
                <p className="mt-3 text-sm text-muted-foreground">{r.summary}</p>
                <ul className="mt-3 space-y-1.5 text-sm">
                  {r.can.map(c => (
                    <li key={c} className="flex items-start gap-2"><Check size={15} className="mt-0.5 shrink-0 text-emerald-500" /><span>{c}</span></li>
                  ))}
                  {"cant" in r && r.cant?.map(c => (
                    <li key={c} className="flex items-start gap-2 text-muted-foreground"><Minus size={15} className="mt-0.5 shrink-0 text-muted-foreground/50" /><span>{c}</span></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* Matrix */}
        <section className="mt-12">
          <h2 className="text-lg font-semibold">Full capability matrix</h2>
          <div className="mt-4 overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[560px] border-collapse text-sm">
              <thead>
                <tr className="bg-card/60">
                  <th className="px-4 py-2.5 text-left font-semibold">Capability</th>
                  <th className="px-3 py-2.5 text-center font-semibold">Admin</th>
                  <th className="px-3 py-2.5 text-center font-semibold">Lead</th>
                  <th className="px-3 py-2.5 text-center font-semibold">Contributor</th>
                  <th className="px-3 py-2.5 text-center font-semibold">Viewer</th>
                </tr>
              </thead>
              <tbody>
                {MATRIX.map(section => (
                  <Fragment key={section.group}>
                    <tr>
                      <td colSpan={5} className="border-t border-border bg-muted/30 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{section.group}</td>
                    </tr>
                    {section.rows.map(([label, a, l, c, v]) => (
                      <tr key={label} className="border-t border-border/60">
                        <td className="px-4 py-2.5">{label}</td>
                        <td className="px-3 py-2.5"><CellMark v={a} /></td>
                        <td className="px-3 py-2.5"><CellMark v={l} /></td>
                        <td className="px-3 py-2.5"><CellMark v={c} /></td>
                        <td className="px-3 py-2.5"><CellMark v={v} /></td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">“Own” = only items you created / are assigned. “Read” = view only. “Own team” = the teams you lead.</p>
        </section>

        {/* The common question */}
        <section className="mt-12 rounded-xl border border-amber-500/40 bg-amber-500/[0.07] p-5">
          <h2 className="text-sm font-semibold text-amber-800 dark:text-amber-300">“Why can’t a Contributor add a project?”</h2>
          <p className="mt-2 text-sm text-amber-900/80 dark:text-amber-200/80">
            Projects, epics and sprints define the <span className="font-medium">structure</span> of the work — that’s a planning
            job, reserved for <span className="font-medium">Team Leads</span> and Admins. Contributors work <span className="font-medium">inside</span> that
            structure: they create and move tasks. To let someone create projects, make them a <span className="font-medium">Lead</span> on that team.
          </p>
        </section>

        {/* Changing access */}
        <section className="mt-8 card-surface p-5">
          <h2 className="text-sm font-semibold">Changing someone’s access</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            An Org Admin (or a team’s Lead) opens <span className="font-medium text-foreground">People → Manage</span> next to a person to
            change their org role, add them to a team, or set their team role (Lead / Contributor / Viewer).
          </p>
        </section>

        <footer className="mt-14 border-t border-border pt-6 text-xs text-muted-foreground">
          Pulse — roles &amp; permissions. <Link href="/login" className="text-accent hover:underline">Back to the app</Link>.
        </footer>
      </main>
    </div>
  );
}
